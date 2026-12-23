import { frame, h, $, fill, rm, pct, store, settings, preset, today, todayMonth, localDate, loadModel, fail, ruleTag, ledger, allBills, closeStalePledges, onLedgerChange, serverMode } from '../app.js';
import { makeAppeals, withdrawAppeals, startAdminSync, APPEAL_DAYS } from '../gateway.js';
import { planAsks, shareAsks, modelBeatsRule, responseLevel, CHANNELS, FEE_PRESETS, RAIL_SHORT, TOO_RECENT_DAYS } from '../core/rules.js';
import { median } from '../core/model.js';
import { parseGiftLog, EARLIEST_YEAR } from '../core/csv.js';
import { monthIndex } from '../core/features.js';
import { findDuplicateDonors } from '../core/guard.js';
import { greetingName } from '../core/appeal.js';
import { Ledger } from '../core/ledger.js';
import { randomId } from '../core/crypto.js';
import { demoDonors } from '../demo.js';
import { shelf } from './shelf.js';

frame('index.html');
// The list opens on the people to ask and a few after them; a line under it says why the others are not asked, and shows them on request.
const FIRST_ROWS = 30, NEXT_FEW = 5, ASKS_SHOWN = 150, MORE_ROWS = 500, MAX_GIFT_ROWS = 60, DAY = 86_400_000;
let model = null, modelError = null, shown = FIRST_ROWS, highlightId = null;
const problems = {}; // what is wrong with a setting the person typed, by setting
// What the person's last change did to the list of people to ask. Kept for this visit only.
let before = null, lastAction = null, change = null;
const COMPARE_UP_TO = 20000;   // above this many donors the second ranking is not worked out on every redraw
const MODE_WORDS = { blend: 'the model and the largest gift together', model: 'the model alone', rule: 'the hand rule alone' };
const DECISION = { ask: 'Ask', over_budget: 'Later', not_worth_it: 'Skip', long_lapsed: 'Lapsed too long', too_recent: 'Thank, don\u2019t ask', opted_out: 'Do not contact', no_consent: 'No consent', no_history: 'No history' };
const REST = { ask: 'more to ask', over_budget: 'worth asking later', not_worth_it: 'not worth the message', long_lapsed: 'lapsed too long', too_recent: 'gave in the last 90 days', opted_out: 'asked not to be contacted', no_consent: 'said no, or never said yes', no_history: 'with no gift on file' };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const donors = () => store.get('donors', []);
const appeals = () => store.get('appeals', []);
const SETTING_WORDS = {
  budget: (v, old) => `You changed how many people you can ask from ${old} to ${v}.`,
  channel: (v, old) => `You changed how you reach them from ${CHANNELS[old]?.short ?? old} to ${CHANNELS[v]?.short ?? v}.`,
  preset: (v) => `You changed the payment provider prices to ${FEE_PRESETS[v]?.label ?? v}.`,
  mode: (v) => `You changed the ranking to ${MODE_WORDS[v] ?? v}.`,
  typicalGift: (v) => (v ? `You set the typical gift to RM ${v}.` : 'You cleared the typical gift, so the file’s own figure is used.'),
  responsePer100: (v) => (v ? `You set gifts per 100 asks to ${v}.` : 'You cleared gifts per 100 asks.'),
  fileConsent: (v) => (v ? 'You confirmed that everyone in the file agreed to be contacted.' : 'You took back the confirmation that everyone in the file agreed to be contacted.'),
};
const save = (patch) => {
  const old = settings();
  const words = Object.keys(patch).filter((k) => patch[k] !== old[k] && SETTING_WORDS[k]).map((k) => SETTING_WORDS[k](patch[k], old[k]));
  if (words.length) lastAction = words.join(' ');
  store.set('settings', { ...old, ...patch });
  render();
};
const plural = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const monthName = (index) => { const y = Math.floor((index - 1) / 12); return `${MONTH_NAMES[index - y * 12 - 1]} ${y}`; };

/** A donor whose row says nothing about consent: no consent column in the file. Old demo donors are made up, and count as agreed. */
const consentUnsaid = (d) => d.consent === undefined && !d.synthetic;

/**
 * The gift log, plus what the ledger knows and the file does not: gifts made through the app, and people who asked not to be contacted.
 * Where the file has no consent column, its donors are asked only once the fundraiser has confirmed, for the whole file, that they agreed.
 */
function donorsNow() {
  const entries = ledger.entries(), viaApp = Ledger.giftsByDonor(entries), gone = Ledger.optedOut(entries), fileConsent = settings().fileConsent === true;
  return donors().map((d0) => {
    const d = consentUnsaid(d0) ? { ...d0, consent: fileConsent ? true : null } : d0;
    const extra = (viaApp.get(d.id) ?? []).map((g) => { const at = new Date(g.at); return { month: monthIndex(at), amount: g.amountSen / 100, date: localDate(at), viaApp: true }; });
    return extra.length || gone.has(d.id) ? { ...d, gifts: [...d.gifts, ...extra], optedOut: d.optedOut || gone.has(d.id) } : d;
  });
}

/** The median of the donors' average gifts in the file. 0 for an empty file. */
function fileMedianGift(list) {
  const now = todayMonth();
  return median(list.map((d) => { const g = d.gifts.filter((x) => x.month < now); return g.length ? g.reduce((t, x) => t + x.amount, 0) / g.length : NaN; }));
}

/** The figure the model is rescaled by: the file's own median, unless the person set one. */
function typicalGift(list) {
  const s = settings();
  if (s.typicalGift > 0) return { value: s.typicalGift, source: 'set' };
  const fromFile = fileMedianGift(list);
  return fromFile > 0 ? { value: fromFile, source: 'file' } : { value: 30, source: 'default' };
}

function setDonors(list, message, extra) {
  before = null; lastAction = null; change = null;   // another file: there is no earlier list to compare with
  // A confirmation of consent was given for one file. It does not carry over to the next.
  if (settings().fileConsent) store.set('settings', { ...settings(), fileConsent: false });
  // People typed in by hand stay on the list when a file is loaded.
  const kept = donors().filter((d) => d.manual && list.length), ids = new Set(kept.map((d) => d.id));
  const ok = store.set('donors', [...kept, ...list.filter((d) => !ids.has(d.id))]);
  fill($('#log-status'), h('div', { class: 'note ' + (ok ? 'ok' : 'warn') }, message, kept.length ? ` Kept the ${plural(kept.length, 'donor')} you added by hand.` : null,
    ok ? null : ' This file is too large to keep after you close the page.'), extra);
  shown = FIRST_ROWS;
  render();
}

// ---------- controls ----------
function numberSetting(id, name, { min, max, whole = false, empty, label }) {
  $(id).oninput = (e) => {
    const raw = e.target.value.trim(), v = Number(raw);
    if (raw === '') { delete problems[name]; return void save({ [name]: empty }); }
    if (!Number.isFinite(v) || v < min || v > max || (whole && !Number.isInteger(v))) {
      const now = settings()[name];
      problems[name] = `${label}: enter ${whole ? 'a whole number' : 'a number'} from ${min} to ${max.toLocaleString('en')}. ${raw} was not used${now == null ? '' : `; the list still uses ${now}`}.`;
      return void render();
    }
    delete problems[name];
    save({ [name]: v });
  };
}

function setupControls() {
  const s = settings();
  fill($('#channel'), Object.entries(CHANNELS).map(([id, c]) => h('option', { value: id }, `${c.label}: ${c.costSen ? rm(c.costSen) + ' each' : 'free'}`)));
  fill($('#preset'), Object.entries(FEE_PRESETS).map(([id, p]) => h('option', { value: id }, p.label)));
  $('#channel').value = s.channel; $('#preset').value = s.preset; $('#mode').value = s.mode; $('#budget').value = s.budget;
  if (s.typicalGift) $('#typical').value = s.typicalGift;
  if (s.responsePer100) $('#response').value = s.responsePer100;
  $('#channel').onchange = (e) => save({ channel: e.target.value });
  $('#preset').onchange = (e) => save({ preset: e.target.value });
  $('#mode').onchange = (e) => save({ mode: e.target.value });
  numberSetting('#budget', 'budget', { min: 0, max: 100000, whole: true, empty: 0, label: 'How many people' });
  numberSetting('#typical', 'typicalGift', { min: 1, max: 10000, empty: null, label: 'Typical gift' });
  numberSetting('#response', 'responsePer100', { min: 0.01, max: 100, empty: null, label: 'Gifts per 100 asks' });
  $('#load-demo').onclick = () => loadDemo();
  $('#clear-donors').onclick = () => { highlightId = null; setDonors([], 'Gift log cleared.'); };
  $('#upload-btn').onclick = () => $('#upload').click();
  $('#upload').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 30e6) return void uploadProblem('That file is larger than 30 MB. Export a smaller date range.');
    readGiftLog(file.name, await file.text().catch(() => ''));
  };
  setupDonorDialog();
}

const uploadProblem = (...content) => fill($('#log-status'), h('div', { class: 'note bad', role: 'alert' }, content));

function readGiftLog(name, text, columns) {
  const r = parseGiftLog(text, { todayMonth: todayMonth(), ...columns });
  if (r.needColumns) return void askColumns(name, text, r);
  if (r.error) return void uploadProblem(`Could not read “${name}”. ${r.error}`);
  const reasons = Object.entries(r.skippedBy).map(([why, x]) => `${x.count.toLocaleString('en')} × ${why} (first on line ${x.firstLine})`).join('; ');
  const skipped = r.skippedCount ? ` Skipped ${plural(r.skippedCount, 'row')}: ${reasons}.` : '';
  const order = r.dateOrder ? ` Dates read as ${r.dateOrder}.` : '';
  const saysNo = r.donors.filter((d) => d.consent === false).length, unclear = r.donors.filter((d) => d.consent === null).length;
  const consentLine = unclear
    ? `${plural(saysNo, 'donor says', 'donors say')} no and ${plural(unclear, 'donor has', 'donors have')} no clear yes. They will not be asked.`
    : `${plural(saysNo, 'donor says', 'donors say')} no and will not be asked.`;
  const extra = [
    r.repeatedRows ? h('div', { class: 'note warn' }, `${plural(r.repeatedRows, 'row repeats', 'rows repeat')} another row exactly (same donor, date and amount). They were kept. If they are double entries, remove them from the file and load it again.`) : null,
    r.columns.consent
      ? h('div', { class: 'note info' }, `Column “${r.columns.consent}” was read as permission to contact. ${consentLine}`)
      : h('div', { class: 'note warn' }, 'This file has no column for permission to contact, so the app cannot tell who agreed. Nobody from it is asked until you confirm, under “Who to ask”, that they did. Or add a column named “consent” with yes or no and load the file again.'),
  ];
  highlightId = null;
  setDonors(r.donors, `Read ${plural(r.rows, 'gift')} from ${plural(r.donors.length, 'donor')}, using “${r.columns.who}” as the donor, “${r.columns.when}” as the date and “${r.columns.amount}” as the amount.${order}${skipped}`, extra);
}

/** The file has three or more columns, but their names say nothing: the person points at the right ones. */
function askColumns(name, text, r) {
  const select = (id, label, guess) => {
    const el = h('select', { id }, r.header.map((hd, i) => h('option', { value: i }, `${hd || 'Column ' + (i + 1)}${r.sample[i] ? ` (next row: ${r.sample[i]})` : ''}`)));
    el.value = String(guess >= 0 ? guess : 0);
    return h('div', {}, h('label', { for: id }, label), el);
  };
  const firstIsData = h('input', { type: 'checkbox', id: 'col-nohead' });
  const out = h('div', { role: 'alert' });
  fill($('#log-status'), h('div', { class: 'note warn' },
    h('p', {}, h('strong', {}, `“${name}” was read, but its column names were not recognised. `), 'Which column is which?'),
    h('div', { class: 'row' }, select('col-who', 'Who gave', r.guess.who), select('col-when', 'Date of the gift', r.guess.when >= 0 ? r.guess.when : 1), select('col-amount', 'Amount', r.guess.amount >= 0 ? r.guess.amount : 2)),
    h('p', {}, h('label', { class: 'check' }, firstIsData, ' The first row is a gift too, not column names')),
    h('button', { class: 'primary', onclick: () => {
      const columns = { who: +$('#col-who').value, when: +$('#col-when').value, amount: +$('#col-amount').value };
      if (new Set(Object.values(columns)).size < 3) return void fill(out, h('p', {}, 'Pick three different columns.'));
      readGiftLog(name, text, { columns, firstRowIsData: firstIsData.checked });
    } }, 'Read the file with these columns'), out));
}

function giftRow(date = '', amount = '') {
  return h('div', {},
    h('input', { type: 'date', 'aria-label': 'Gift date', value: date, min: `${EARLIEST_YEAR}-01-01`, max: today() }),
    h('input', { type: 'number', 'aria-label': 'Gift amount in RM', min: '0.01', step: '0.01', inputmode: 'decimal', placeholder: 'RM', value: amount, style: 'width:7rem' }),
    h('button', { type: 'button', 'aria-label': 'Remove this gift', onclick: (e) => { if ($('#dd-rows').children.length > 1) e.target.parentElement.remove(); } }, '×'));
}

function setupDonorDialog() {
  const dlg = $('#donor-dialog');
  const monthsAgo = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return localDate(d); };
  $('#add-donor').onclick = () => {
    $('#dd-name').value = ''; fill($('#dd-error'));
    for (const x of document.querySelectorAll('input[name="dd-consent"]')) x.checked = false;
    fill($('#dd-rows'), giftRow(monthsAgo(30), 100), giftRow(monthsAgo(22), 100), giftRow(monthsAgo(14), 50));
    dlg.showModal();
  };
  $('#dd-more').onclick = () => {
    if ($('#dd-rows').children.length < MAX_GIFT_ROWS) return void $('#dd-rows').append(giftRow());
    fill($('#dd-error'), h('div', { class: 'note info' }, `This form takes up to ${MAX_GIFT_ROWS} gifts. For a longer history, upload a CSV.`));
  };
  $('#dd-cancel').onclick = () => dlg.close();
  $('#donor-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#dd-name').value.trim().slice(0, 80);
    const gifts = [], issues = [];
    [...$('#dd-rows').children].forEach((row, i) => {
      const [d, a] = row.querySelectorAll('input');
      if (!d.value && !a.value) return;
      const month = monthIndex(d.value), amount = Number(a.value);
      if (Number.isNaN(month)) issues.push(`Gift ${i + 1}: pick a date.`);
      else if (Number(d.value.slice(0, 4)) < EARLIEST_YEAR) issues.push(`Gift ${i + 1}: the year is before ${EARLIEST_YEAR}. Check the date.`);
      else if (d.value > today()) issues.push(`Gift ${i + 1}: the date is in the future.`);
      else if (!(amount > 0)) issues.push(`Gift ${i + 1}: enter an amount above zero.`);
      else if (amount > 1e6) issues.push(`Gift ${i + 1}: the largest amount this form takes is RM 1,000,000.`);
      else gifts.push({ month, amount, date: d.value });
    });
    if (!name) issues.push('Give the donor a name or ID.');
    if (!gifts.length && !issues.length) issues.push('Add at least one gift.');
    const agreed = document.querySelector('input[name="dd-consent"]:checked')?.value;
    if (!agreed) issues.push('Say whether this person has agreed to hear from you.');
    if (issues.length) return void fill($('#dd-error'), h('div', { class: 'note bad' }, issues.join(' ')));
    const id = 'M-' + randomId('').slice(1, 7);
    dlg.close();
    highlightId = id;
    store.set('donors', [{ id, name, gifts, manual: true, consent: agreed === 'yes' ? true : null }, ...donors()]);
    const { plan } = currentPlan();
    const at = plan.findIndex((r) => r.id === id), row = plan[at];
    if (at >= shown) shown = at + 1;
    const where = `Ranked ${at + 1} of ${plan.length}: ${DECISION[row.decision]}.`;
    const hint = row.decision === 'over_budget' ? ' Raise “How many people can you ask?” to include them.' : row.decision === 'ask' ? '' : ' ' + row.reason;
    fill($('#log-status'), h('div', { class: 'note ok' }, `Added ${name}${name.endsWith('.') ? '' : '.'} ${where}${hint} Their row is highlighted below.`));
    lastAction = `You added ${name} by hand.`;
    render();
    document.getElementById('row-' + id)?.scrollIntoView({ block: 'center' });
  };
}

/** Puts the made-up donors on the list: on the first visit, so there is something to try at once, and from the button. */
function loadDemo(firstVisit = false) {
  highlightId = null;
  const list = demoDonors(todayMonth()), no = list.filter((d) => d.consent === false).length, unclear = list.filter((d) => d.consent === null).length;
  setDonors(list, `${firstVisit ? `This demo starts with ${list.length} made-up donors, so there is something to try straight away. Change a setting or add a donor to see who is asked.` : `Loaded ${list.length} synthetic donors. They are made up, for trying the flow.`} Like a real file with a consent column, ${plural(no, 'donor says', 'donors say')} no to being contacted and ${plural(unclear, 'has', 'have')} no clear yes: they are set aside.`);
}

// ---------- what a change did, and what the hand rule would do ----------
const namesOf = (rows, most = 6) => {
  const names = rows.slice(0, most).map((r) => r.name ?? r.id);
  return rows.length > most ? `${names.join(', ')} and ${plural(rows.length - most, 'other')}` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
};

/** Compares the plan with the one drawn before the person's last change. */
function noteChange(plan) {
  if (before && lastAction) {
    const asked = plan.filter((r) => r.decision === 'ask');
    const added = asked.filter((r) => before.get(r.id) !== 'ask');
    const removed = plan.filter((r) => r.decision !== 'ask' && before.get(r.id) === 'ask');
    change = { action: lastAction, added, removed, places: asked.length, place: new Map(asked.map((r, i) => [r.id, i + 1])) };
  }
  before = new Map(plan.map((r) => [r.id, r.decision]));
  lastAction = null;
}

function changePanel() {
  if (!change) return null;
  const { action, added, removed, places, place } = change;
  // People who left the list, grouped by why: the reason is the one their row now carries.
  const why = new Map();
  for (const r of removed) { if (!why.has(r.decision)) why.set(r.decision, []); why.get(r.decision).push(r); }
  return h('div', { class: 'note info', id: 'what-changed', role: 'status' },
    h('p', {}, h('strong', {}, 'What that changed. '), action),
    !added.length && !removed.length ? h('p', {}, 'The same people are asked as before.') : null,
    // Names can end in a full stop ("Siti E."), so the lines around them carry none of their own.
    added.length ? h('p', { id: 'now-asked' }, h('strong', {}, `Now asked (${added.length}): `), namesOf(added),
      added.length <= 3 ? h('span', { class: 'muted' }, ` (${added.map((r) => `place ${place.get(r.id)} of ${places}`).join(', ')})`) : null) : null,
    [...why.values()].map((rows) => h('p', { class: 'left-list' }, h('strong', {}, `No longer asked (${rows.length}): `), namesOf(rows), h('br'), h('span', { class: 'muted' }, 'Why: ' + rows[0].reason))));
}

/** The same donors under the hand rule alone, next to the list in use. */
function rulePanel(asked, list, opts, mode) {
  if (!model || mode === 'rule' || !asked.length || list.length > COMPARE_UP_TO) return null;
  const rule = planAsks(model, list, { ...opts, mode: 'rule' }).filter((r) => r.decision === 'ask');
  const mine = new Set(asked.map((r) => r.id)), theirs = new Set(rule.map((r) => r.id));
  const onlyMine = asked.filter((r) => !theirs.has(r.id)), onlyRule = rule.filter((r) => !mine.has(r.id));
  const same = asked.length - onlyMine.length;
  const name = (r, other) => (r ? h('td', { class: other.has(r.id) ? null : 'differs' }, r.name ?? r.id, other.has(r.id) ? null : h('span', { class: 'rule-tag' }, 'only here')) : h('td', {}, ''));
  const rows = Math.min(Math.max(asked.length, rule.length), 50);
  return h('div', { id: 'rule-compare', class: 'small' },
    h('p', {}, h('strong', {}, 'Next to the hand rule. '), `The rule “largest past gift first” would ask ${same} of the same ${plural(asked.length, 'person', 'people')}.`,
      // Names can end in a full stop, so no sentence here ends on one.
      onlyMine.length ? ` This list asks ${namesOf(onlyMine, 4)} instead of the rule’s ${namesOf(onlyRule, 4)}: ` : ' The two lists are the same people: ',
      h('a', { href: 'about.html#second' }, 'which did better in the tests')),
    onlyMine.length ? h('details', {}, h('summary', {}, 'The two lists side by side'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'side' },
        h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, `This list: ${MODE_WORDS[mode]}`), h('th', {}, 'The hand rule alone'))),
        h('tbody', {}, Array.from({ length: rows }, (_, i) => h('tr', {}, h('td', { class: 'num' }, i + 1), name(asked[i], theirs), name(rule[i], mine))))),
      Math.max(asked.length, rule.length) > rows ? h('p', { class: 'muted' }, `Showing the first ${rows} places.`) : null)) : null);
}

// ---------- plan ----------
function currentPlan() {
  const list = donorsNow(), s = settings(), typical = typicalGift(list);
  const opts = {
    todayMonth: todayMonth(), today: today(), typicalGift: typical.value, costPerAskSen: CHANNELS[s.channel]?.costSen ?? 0, budget: s.budget, preset: preset(), mode: s.mode,
    responseRate: s.responsePer100 ? s.responsePer100 / 100 : undefined,
  };
  return { plan: planAsks(model, list, opts), opts, list, typical };
}

/** Every appeal made in this browser, with what it brought in and whether its outcome is final. */
function askStates() {
  const entries = ledger.entries(), paidBy = {}, now = Date.now(), gone = Ledger.optedOut(entries), skipped = Ledger.skipped(entries);
  for (const gifts of Ledger.giftsByDonor(entries).values()) for (const g of gifts) paidBy[g.appealId] = (paidBy[g.appealId] ?? 0) + g.amountSen;
  // An ask counts as "no gift" once its link has expired, or the donor has said "not this time" or opted out. Until then it is open.
  return appeals().map((a) => ({ ...a, giftSen: paidBy[a.appealId] ?? 0, skipped: skipped.has(a.appealId),
    closed: (paidBy[a.appealId] ?? 0) > 0 || now - a.createdAt > APPEAL_DAYS * DAY || gone.has(a.donorId) || skipped.has(a.appealId) }));
}

/** Verified bills that still need money, with what is left. Gifts waiting for a person's check do not count yet. */
function openBills() {
  const totals = ledger.bills();
  return allBills().filter((b) => b.status === 'verified').map((b) => ({ ...b, leftSen: b.totalSen - (totals[b.id]?.countedSen ?? 0) })).filter((b) => b.leftSen > 0);
}

// ---------- the bills these gifts pay ----------
const updateShelf = shelf($('#need'), $('.shelf-nav'));
let needDrawn = '';
/** The open bills as photo cards, and a last card for adding one. Drawn again only when something on them changed. */
function renderNeed() {
  const bills = openBills(), now = JSON.stringify(bills.map((b) => [b.id, b.leftSen]));
  if (now === needDrawn) return;
  needDrawn = now;
  fill($('#need'), bills.map((b) => {
    const raised = b.totalSen - b.leftSen;
    return h('li', {}, h('a', { class: 'pet', href: 'ledger.html#card-' + b.id },
      h('span', { class: 'photo' }, h('img', { class: b.photo ? null : 'art', src: b.photo ?? b.art, alt: '', width: 800, height: 600 }), h('span', { class: 'kind' }, b.kind[0].toUpperCase() + b.kind.slice(1))),
      h('span', { class: 'words' }, h('b', {}, b.animal), h('span', { class: 'need' }, b.need),
        h('span', { class: 'progress', 'aria-hidden': 'true' }, h('span', { style: `width:${((100 * raised) / b.totalSen).toFixed(1)}%` })),
        h('span', { class: 'sum' }, h('span', {}, h('strong', {}, rm(raised)), ' raised'), h('span', {}, `of ${rm(b.totalSen)}`)))));
  }), h('li', {}, h('a', { class: 'pet add', href: 'ledger.html#add' }, h('b', {}, bills.length ? 'Another animal, another bill' : 'Every bill on file is covered'),
    h('p', {}, 'Put a vet bill on file. It takes gifts once someone else has checked it with the clinic.'), h('span', { class: 'pill sun go' }, 'Add a vet bill'))));
  updateShelf();
}
// The two links at the top of the page that lead further down it.
for (const a of document.querySelectorAll('.split a[href^="#"]')) {
  a.onclick = (e) => {
    const title = $(a.hash);
    e.preventDefault();
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    title.closest('section').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
}

function render() {
  try {
    renderNeed();
    const { plan, opts, list, typical } = currentPlan();
    const s = settings();
    noteChange(plan);
    const asked = plan.filter((r) => r.decision === 'ask');
    const skipped = plan.filter((r) => r.decision === 'not_worth_it').length;
    const hasModel = !!model, mode = plan[0]?.mode ?? (hasModel ? s.mode : 'rule');
    const sum = (f) => asked.reduce((t, r) => t + (f(r) || 0), 0);
    const expected = sum((r) => r.expectedSen), fees = sum((r) => r.expectedSen * r.rail.feeShare), sendCost = asked.length * opts.costPerAskSen;
    const auto = plan[0]?.meanModelChance;
    $('#response').placeholder = auto ? `auto: ${(100 * auto).toFixed(1)}` : 'auto';
    // With no figure of their own, people see a range: donors of the second test organisation answered at a fraction
    // of the level the model learned from the first, and nothing says which of the two a new group resembles.
    const lowLevel = model?.validation?.second_organisation?.level_ratio;
    const range = !s.responsePer100 && lowLevel > 0 && lowLevel < 1;
    const states = askStates(), answered = states.filter((a) => a.giftSen > 0);
    fill($('#summary'),
      stat(list.length.toLocaleString('en'), 'donors on file'),
      stat(asked.length.toLocaleString('en'), 'to ask this month'),
      !hasModel ? stat('–', 'expected gifts (needs the model)')
        : range ? stat(`${rm(Math.round(expected * lowLevel))} to ${rm(Math.round(expected))}`, 'expected from these asks. The low end is the response of the second organisation in the tests, the high end the first. Your own figure goes in “Gifts per 100 asks”.', 'expected')
        : stat(rm(Math.round(expected)), `expected from these asks, at your figure of ${s.responsePer100} gifts per 100 asks`, 'expected'),
      hasModel ? stat(range ? `${rm(Math.round(fees * lowLevel + sendCost))} to ${rm(Math.round(fees + sendCost))}` : rm(Math.round(fees + sendCost)), 'payment fees and message cost') : null,
      hasModel && skipped ? stat(skipped.toLocaleString('en'), 'skipped: a message would cost more than it brings in') : null,
      stat(rm(Math.round(typical.value * 100)), { set: 'typical gift (set by you)', file: 'typical gift (median of this file)', default: 'typical gift (a placeholder until a gift log is loaded)' }[typical.source]),
      states.length ? stat(`${answered.length} of ${states.length}`, `appeals answered with a gift so far, ${rm(answered.reduce((t, a) => t + a.giftSen, 0))} in all`) : null);

    const fileTypical = s.typicalGift > 0 ? fileMedianGift(list) : 0;
    fill($('#settings-note'),
      Object.values(problems).map((text) => h('div', { class: 'note bad', role: 'alert' }, text)),
      fileTypical > 0 && (s.typicalGift > 5 * fileTypical || s.typicalGift < fileTypical / 5)
        ? h('div', { class: 'note warn' }, `The median gift in this file is ${rm(Math.round(fileTypical * 100))}. With a typical gift of ${rm(Math.round(s.typicalGift * 100))} the model reads every donor as ${s.typicalGift > fileTypical ? 'a very small' : 'a very large'} giver. Clear the field to use the file’s own figure.`) : null,
      s.responsePer100 > 20 ? h('div', { class: 'note warn' }, `${s.responsePer100} gifts per 100 asks is far above anything in the test data (2 to 7 per 100). The money figures below assume it is true.`) : null);

    const box = $('#plan');
    if (!list.length) return void fill(box, h('p', { class: 'muted' }, 'No donors yet. Load the demo file, upload a CSV, or add one donor by hand.'));
    const notes = [];
    if (modelError) notes.push(h('div', { class: 'note warn', role: 'status' }, 'The model could not be loaded, so the list is ranked by the hand rule (largest past gift first). ', h('button', { class: 'link', onclick: init }, 'Try again')));
    if (mode === 'rule' && !modelError) notes.push(h('div', { class: 'note info' }, 'Ranked by the hand rule: largest past gift first. ',
      hasModel ? 'The model’s estimates are still shown, and still decide who is not worth a paid message.' : 'No expected amounts are shown because the rule does not estimate them.'));
    if (mode === 'model') notes.push(h('div', { class: 'note warn' }, 'Ranked by the model alone. On the donors of a second organisation this order raised clearly less at the top of the list than the hand rule did; the two together did not. ', h('a', { href: 'about.html#second' }, 'See the test')));
    const unsaid = donors().filter(consentUnsaid).length;
    if (unsaid) {
      const box = h('input', { type: 'checkbox', id: 'file-consent', checked: s.fileConsent === true, onchange: (e) => save({ fileConsent: e.target.checked }) });
      notes.push(h('div', { class: 'note ' + (s.fileConsent ? 'info' : 'warn'), id: 'consent-note' },
        s.fileConsent ? `You confirmed that the ${plural(unsaid, 'donor')} whose row says nothing about consent agreed to be contacted.`
          : h('span', {}, h('strong', {}, 'The gift log does not say who agreed to be contacted. '), `${plural(unsaid, 'donor is', 'donors are')} set aside until you confirm it.`),
        h('label', { class: 'check', for: 'file-consent' }, box, ' Everyone in this file has agreed to hear from us')));
    }
    const dupes = findDuplicateDonors(list);
    if (dupes.length) notes.push(h('div', { class: 'note warn' }, `${dupes.length} donor${dupes.length > 1 ? 's look' : ' looks'} like a repeat of another row (same name and gifts), for example ${dupes[0].join(' and ')}. Check before asking twice.`));
    const outside = asked.filter((r) => r.outsideTestedRange).length;
    if (hasModel && outside) notes.push(h('div', { class: 'note warn' }, `${outside} of the people to ask last gave under 4 or over 27 months ago. The model was only tested on donors in between, so treat their scores with care.`));
    const above = asked.filter((r) => r.aboveTestedAmounts);
    if (hasModel && above.length) notes.push(h('div', { class: 'note info' }, `${plural(above.length, 'person', 'people')} to ask ${above.length === 1 ? 'has' : 'have'} given more than ${rm(above[0].amountCapSen)} in one gift. The model was fitted on smaller gifts and counts anything larger as ${rm(above[0].amountCapSen)}, so it understates what they may give.`));

    const askOf = new Map(states.map((a) => [a.donorId, a]).reverse());
    // The top of the list, and under it everyone an appeal was made for, wherever they rank now: their answer is what the fundraiser is waiting for.
    const top = Math.max(shown, Math.min(asked.length + NEXT_FEW, ASKS_SHOWN));
    let kept = 0;
    const rows = plan.flatMap((r, i) => (i < top || (askOf.has(r.id) && ++kept <= ASKS_SHOWN) ? [[r, i + 1]] : []));
    const synthetic = list.some((d) => d.synthetic);
    const cell = (name, label, ...content) => h('td', { class: 'c-' + name + (/chance|expected|last|largest|months|ask|^n$/.test(name) ? ' num' : ''), 'data-label': label }, content);
    const ago = (r) => (r.daysAgo !== null && r.daysAgo < TOO_RECENT_DAYS ? `${r.daysAgo} d ago` : r.recency === undefined ? '–' : `${r.recency} mo ago`);
    const badge = (r) => {
      const a = askOf.get(r.id);
      if (a?.skipped && !a.giftSen && r.decision === 'ask') return h('span', { class: 'badge skipped', title: 'This donor answered the appeal with “not this time”. Nobody reminds them about it.' }, 'Said not this time');
      if (a && r.decision === 'ask') return h('span', { class: 'badge asked', title: 'An appeal link was made for this donor.' }, `Asked ${new Date(a.createdAt).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })}`);
      return h('span', { class: 'badge ' + r.decision, title: r.reason }, DECISION[r.decision]);
    };
    fill(box, changePanel(), notes, rulePanel(asked, list, opts, mode), bulkBar(asked, askOf), h('div', { class: 'table-wrap' }, h('table', { class: 'plan' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Donor', synthetic ? h('span', { class: 'rule-tag', title: 'Made-up people, for trying the flow' }, 'synthetic') : null), h('th', {}, 'Decision'),
        h('th', { class: 'num' }, 'Chance'), h('th', { class: 'num' }, 'Expected'), h('th', { class: 'num c-largest' }, 'Largest gift'), h('th', { class: 'num' }, 'Last gift'), h('th', { class: 'num c-months' }, 'Last gave'),
        h('th', { class: 'num' }, 'Ask for', ruleTag()), h('th', { class: 'c-rail' }, 'Pay by', ruleTag()), h('th', {}, h('span', { class: 'sr-only' }, 'Action')))),
      h('tbody', {}, rows.map(([r, place]) => h('tr', { id: 'row-' + r.id, class: r.id === highlightId ? 'highlight' : null },
        cell('n', null, place),
        cell('donor', null, h('div', { class: 'who' }, face(r), h('div', {}, h('button', { class: 'link', title: r.name ?? r.id, onclick: () => showDetail(r) }, r.name ?? r.id), r.name && r.name !== r.id ? h('span', { class: 'id' }, r.id) : null))),
        cell('decision', null, badge(r), hasModel && r.outsideTestedRange && r.decision === 'ask' ? h('span', { title: 'Outside the range the model was tested on' }, ' ⚠') : null),
        cell('chance', 'Chance', r.chance !== undefined ? pct(r.chance) : '–'),
        cell('expected', 'Expected', r.expectedSen !== undefined ? rm(Math.round(r.expectedSen)) : '–'),
        cell('largest', 'Largest gift', r.largestGiftSen !== undefined ? rm(r.largestGiftSen) : '–'),
        cell('last', 'Last gift', r.lastGiftSen !== undefined ? [rm(r.lastGiftSen), ' ', h('span', { class: 'when' }, ago(r))] : '–'),
        cell('months', 'Last gave', ago(r)),
        cell('ask', 'Ask for', r.ladder ? rm(r.ladder[0]) : '–'),
        cell('rail', 'Pay by', r.rail ? RAIL_SHORT[r.rail.id] : '–'),
        cell('act', null, askOf.has(r.id) ? h('button', { onclick: () => createAppeal(r) }, 'See appeal') : r.decision === 'ask' ? h('button', { class: 'act', onclick: () => createAppeal(r) }, 'Create appeal') : null)))))),
      restLine(plan, rows, top),
      h('p', { class: 'small muted' }, 'Chance and expected gift come from the model. The amount to ask for, the payment method, and the rules about who is never asked (gave in the last 90 days, silent for over 3 years, opted out) are fixed rules. ', h('a', { href: 'about.html' }, 'How this was tested')),
      selfCheck(plan, states));
  } catch (err) { fail(err); }
}
/** A round sign with a donor's initials. Decoration: the name stands beside it. */
function face(r) {
  const parts = String(r.name ?? r.id).split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)), letters = (parts.length > 1 ? parts[0][0] + parts.at(-1)[0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase();
  const tint = [...String(r.id)].reduce((t, c) => t + c.charCodeAt(0), 0) % 4;
  return h('span', { class: 'face' + ['', ' b', ' c', ' d'][tint], 'data-initials': letters, 'aria-hidden': 'true' });
}
/** Under a list that shows only its top: how many donors are left out, for which reasons, and a button that shows them. */
function restLine(plan, rows, top) {
  const inView = new Set(rows.map(([r]) => r.id)), rest = plan.slice(top).filter((r) => !inView.has(r.id));
  if (!rest.length) return null;
  const why = new Map();
  for (const r of rest) why.set(r.decision, (why.get(r.decision) ?? 0) + 1);
  const all = rest.length <= MORE_ROWS;
  return h('div', { class: 'rest', id: 'rest' },
    h('p', {}, h('strong', {}, `${plural(rest.length, 'more donor', 'more donors')}, best first. `), [...why].flatMap(([d, n]) => [h('span', { class: 'tally ' + d }, h('b', {}, n.toLocaleString('en')), ' ' + REST[d]), ' '])),
    h('button', { id: 'show-rest', onclick: () => {
      shown = top + MORE_ROWS; render();
      document.querySelectorAll('table.plan tbody tr')[top]?.querySelector('button')?.focus({ preventScroll: true });   // the button is gone: a keyboard goes on from the first donor it revealed
    } }, all ? `Show all ${plan.length.toLocaleString('en')} donors` : `Show ${MORE_ROWS} more`));
}
const stat = (value, label, id) => h('div', { class: 'stat', id: id ? 'stat-' + id : null }, h('b', {}, value), h('span', { class: 'small muted' }, label));

/** What this group's own recorded asks say about the model: first the level of response, then the ranking. */
function selfCheck(plan, states) {
  const closed = states.filter((a) => a.closed), open = states.length - closed.length;
  const level = responseLevel(closed.filter((a) => a.modelChance != null).map((a) => ({ modelChance: a.modelChance, gave: a.giftSen > 0 })));
  // Only appeals made under the ranking now in use: scores from different rankings cannot be compared with each other.
  // `modelScore` is the field appeals saved by an earlier version carry; they were ranked by the model alone.
  const mode = plan[0]?.mode;
  const scoreOf = (a) => ((a.rankMode ?? (a.modelScore != null ? 'model' : null)) === mode ? a.rankScore ?? a.modelScore ?? null : null);
  const rank = modelBeatsRule(closed.filter((a) => scoreOf(a) != null).map((a) => ({ modelScore: scoreOf(a), ruleScore: a.ruleScore, gift: a.giftSen })));
  const mean = plan[0]?.meanModelChance;

  const levelLine = [`Response level: ${plural(states.length, 'appeal')} made in this browser. `,
    states.length ? `${plural(closed.filter((a) => a.giftSen > 0).length, 'has', 'have')} ended in a gift` + (open ? `, and ${plural(open, 'is', 'are')} still open. An open appeal is not counted as “no gift” until its link expires after ${APPEAL_DAYS} days.` : '.') : null];
  if (level.asks >= level.minAsks && mean) {
    const per100 = Math.max(0.01, Math.min(100, Math.round(1000 * level.smoothed * mean) / 10));
    levelLine.push(` Of ${plural(level.asks, 'finished appeal')}, ${pct(level.rate)} brought a gift (95% interval ${pct(level.lo)} to ${pct(level.hi)}); the model expected ${level.expected.toFixed(1)} gifts and ${level.gifts} came. `,
      'The people asked first are the likeliest to give, so for the whole file that is about ',
      h('button', { class: 'link', onclick: () => { $('#response').value = per100; save({ responsePer100: per100 }); } }, `${per100} gifts per 100 asks: use this figure`), '.');
  } else {
    levelLine.push(` After ${level.minAsks} finished appeals the app offers to set “Gifts per 100 asks” from your own results.`);
  }

  const money = (sen) => rm(Math.round(sen));
  const rankLine = mode === 'rule' ? 'Ranking check: the list is ranked by the hand rule itself, so there is nothing to compare it with.'
    : rank.verdict === 'not_enough_data'
    ? `Ranking check: compares the ranking in use with the hand rule on your own results once ${rank.needed.toLocaleString('en')} appeals have finished. With fewer, gifts are too rare to tell two rankings apart. Even then it can catch a ranking that does harm more easily than confirm one that helps, and it learns little if only the top of the list was ever asked. This check is for a platform-sized file.`
    : rank.verdict === 'model_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the top fifth under the ranking in use brought in ${money(rank.diff)} more per ask than the hand rule’s top fifth (95% interval ${money(rank.lo)} to ${money(rank.hi)}). Keep it.`
    : rank.verdict === 'rule_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the hand rule’s top fifth brought in ${money(-rank.diff)} more per ask than the ranking in use (95% interval ${money(-rank.hi)} to ${money(-rank.lo)}). Switch “Rank by” to the hand rule.`
    : `Ranking check on ${plural(rank.asks, 'ask')}: no clear difference between the ranking in use and the hand rule (95% interval ${money(rank.lo)} to ${money(rank.hi)} per ask).`;
  return h('div', { id: 'self-check', class: 'small ' + (rank.verdict === 'rule_ahead' ? 'note warn' : 'muted') },
    h('p', {}, h('strong', {}, 'Checks on your own results. '), levelLine), h('p', {}, rankLine));
}

function showDetail(r) {
  const f = r.features, scored = r.chance !== undefined;
  fill($('#detail'),
    h('h2', { id: 'dt-title' }, r.name ?? r.id),
    h('p', {}, h('span', { class: 'badge ' + r.decision }, DECISION[r.decision]), ' ', r.reason),
    f ? h('dl', { class: 'why' },
      [...(scored ? [['Chance of a gift if asked now', pct(r.chance)], ['Gift size if they give', rm(Math.round(r.sizeSen))], ['Expected gift (chance × size)', rm(Math.round(r.expectedSen))],
        ['After fees and message cost', rm(Math.round(r.netSen))]] : []),
      ['Past gifts', f.n_gifts], ['Total given', rm(Math.round(f.total * 100))], ['Last gift', rm(r.lastGiftSen)],
      ['Largest gift', rm(r.largestGiftSen)], ['Last gave', `${monthName(r.lastMonth)}${r.daysAgo !== null ? ` (${plural(r.daysAgo, 'day')} ago)` : ''}`], ['Months since first gift', f.tenure_m]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null,
    r.ladder ? h('p', {}, 'Suggested amounts: ', r.ladder.map(rm).join(', '), '. ', ruleTag(), h('br'), 'Cheapest way to pay ', rm(r.ladder[0]), ': ', r.rail.name, ' (fee ', rm(r.rail.feeSen), ', ', pct(r.rail.feeShare), '). ',
      r.rail.options.filter((o) => o.id !== r.rail.id).map((o) => `${o.name} would cost ${rm(o.feeSen)}`).join('; '), '.') : null,
    scored && r.responseScale !== 1 && f ? h('p', { class: 'small muted' }, `The chance is the model’s ${pct(r.modelChance)} rescaled to your setting of ${settings().responsePer100} gifts per 100 asks.`) : null,
    scored && r.outsideTestedRange ? h('div', { class: 'note warn' }, 'This donor’s last gift is outside the 4 to 27 month window the model was tested on.') : null,
    scored && r.aboveTestedAmounts ? h('div', { class: 'note info' }, `This donor has given more than ${rm(r.amountCapSen)} in one gift. The model counts any larger gift as ${rm(r.amountCapSen)}, so the gift size above is likely too low. The suggested amounts follow the donor’s own last gift, not the model.`) : null,
    scored ? h('p', { class: 'small muted' }, r.mode === 'blend'
      ? 'The list is ordered by two things together: the model’s expected gift and the donor’s largest past gift. In the planned tests on real donations from two organisations this order was not behind the hand rule at any list size, and the model alone was, on one of them. One later cut of one file did go against it: see “How it works”.'
      : r.mode === 'model' ? 'People who give often tend to give little. The model ranks by expected money, not by the chance alone.'
      : 'The list is ordered by largest past gift. The model’s figures are shown for information.') : null,
    h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
  $('#detail-dialog').showModal();
}

// ---------- appeals ----------
const appealUrl = (a) => new URL('give.html#t=' + a.token, location.href).href;

/** The words that go with a link. The whole name is used, and only when it reads like one: the first word of a name is a title or a family name too often to be a safe greeting. */
function messageFor(r, bill, url) {
  const hello = greetingName(r.name) ? `Hello ${greetingName(r.name)},` : 'Hello,';
  return `${hello} thank you for your gift of ${rm(r.lastGiftSen)} in ${monthName(r.lastMonth)}. ${bill.animal}, a ${bill.kind} in the care of ${bill.rescuer}, has a vet bill of ${rm(bill.totalSen)}: ${bill.need.charAt(0).toLowerCase() + bill.need.slice(1)}. `
    + `If you would like to help again, this link is yours: ${url} You can follow your gift there until the clinic is paid, or ask not to hear from us again.`;
}

/** What this browser remembers about an appeal, before it has a link. How the donor was ranked is kept so the outcome can be compared with it later. */
const draftAppeal = (r, bill) => ({ appealId: randomId('ap'), donorId: r.id, donorName: r.name, billId: bill.id, ladder: r.ladder, rankMode: r.mode, rankScore: r.mode === 'rule' ? null : r.rank, modelChance: r.modelChance ?? null, ruleScore: r.ruleScore,
  lastGiftSen: r.lastGiftSen, lastMonth: r.lastMonth });

/** Makes one signed link, or throws with the reason the limits gave. */
async function makeAppeal(r, bill) {
  const [made] = await makeAppeals([draftAppeal(r, bill)]);
  if (made.error) throw new Error(made.error);
  store.set('appeals', [made.appeal, ...appeals()]);
  return made.appeal;
}

/** "What a donor sees": opens the newest link that still leads to an open bill or, when there is none, makes one for the first person on the list. */
async function openExample() {
  let a;
  try {
    const open = openBills(), first = currentPlan().plan.find((r) => r.decision === 'ask');
    a = appeals().find((x) => open.some((b) => b.id === x.billId)) ?? (first && open.length ? await makeAppeal(first, open[0]) : null);
  } catch { /* the donor page then says how a link is made */ }
  location.href = a ? appealUrl(a) : 'give.html';
}
$('#see-donor').onclick = (e) => { e.preventDefault(); openExample(); };

function createAppeal(r) {
  try {
    const existing = appeals().find((a) => a.donorId === r.id);
    const open = openBills(), bills = allBills();
    const pick = h('select', { id: 'bill-pick' }, open.map((b) => h('option', { value: b.id }, `${b.animal} (${b.kind}): ${b.need}. ${rm(b.leftSen)} of ${rm(b.totalSen)} still needed`)));
    const out = h('div', {});
    const show = (a) => {
      const url = appealUrl(a), bill = bills.find((b) => b.id === a.billId);
      const text = bill ? messageFor({ ...r, lastGiftSen: a.lastGiftSen ?? r.lastGiftSen, lastMonth: a.lastMonth ?? r.lastMonth }, bill, url) : url;
      const copy = (what, label) => h('button', { onclick: (e) => navigator.clipboard?.writeText(what).then(() => { e.target.textContent = 'Copied'; }, () => {}) }, label);
      fill(out, h('div', { class: 'note ok' }, 'Appeal link ready. This is what you would send by ', CHANNELS[settings().channel].short, '. The demo sends nothing itself.'),
        h('div', { class: 'linkbox mono' }, url),
        h('p', { class: 'small muted', style: 'margin:.4rem 0 0' }, serverMode ? 'The link works on any device. Open it on a phone, and this page shows the gift within a few seconds.'
          : 'Open it in this browser: in browser-only mode a gift made on another device stays on that device.'),
        h('p', { class: 'small muted', style: 'margin:.6rem 0 .2rem' }, 'Message to go with it:'),
        h('div', { class: 'msgbox' }, text),
        h('div', { class: 'row', style: 'margin-top:.6rem' }, h('a', { href: url, target: '_blank', rel: 'noopener' }, h('button', { class: 'primary', type: 'button' }, 'Open as the donor')), copy(url, 'Copy link'), copy(text, 'Copy message')));
    };
    const make = h('button', { class: 'primary', onclick: async () => {
      make.disabled = true;
      try {
        const a = await makeAppeal(r, open.find((b) => b.id === pick.value));
        fill(choose);
        show(a); render();
      } catch (err) { fill(out, h('div', { class: 'note bad', role: 'alert' }, err.message)); make.disabled = false; }
    } }, 'Create link');
    const choose = h('div', {}, existing ? null : open.length
      ? [h('label', { for: 'bill-pick' }, 'Which bill should this gift go to?'), pick, h('p', { class: 'small muted' }, 'The link is signed and tied to this donor and this bill. A donor is asked at most once every 30 days.'), make]
      : h('div', { class: 'note info' }, 'No verified bill needs money right now. Add one on the ', h('a', { href: 'ledger.html' }, 'Bills and ledger'), ' page, or use “Reset the demo” at the bottom of the page to start again.'));
    fill($('#detail'), h('h2', { id: 'dt-title' }, 'Appeal for ' + (r.name ?? r.id)), choose, out,
      h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:.8rem' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
    if (existing) show(existing);
    $('#detail-dialog').showModal();
  } catch (err) { fail(err); }
}

/** How a month's asks would be shared among the open bills, counting the open asks each bill already has. The rule is `shareAsks`. */
function shareOut(todo, asked, askOf, open) {
  const already = {};
  for (const r of asked) { const a = askOf.get(r.id); if (a) already[a.billId] = (already[a.billId] ?? 0) + Math.max(1, r.expectedSen ?? r.ladder[0] * 0.05); }
  return shareAsks(todo, open, already);
}
/** “11 for Oyen, 7 for Milo and 3 for Kopi”, in the order of the bills given. */
function splitWords(pairs, open) {
  const n = new Map();
  for (const [, bill] of pairs) n.set(bill.id, (n.get(bill.id) ?? 0) + 1);
  const parts = open.filter((b) => n.has(b.id)).map((b) => `${n.get(b.id)} for ${b.animal}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? '\'' : '') + t.replace(/"/g, '""')}"` : t; };

/** One button for the whole month: a link for everyone marked "Ask", and a file with the messages to send. */
function bulkBar(asked, askOf) {
  if (!asked.length) return null;
  const todo = asked.filter((r) => !askOf.has(r.id)), out = h('span', { class: 'small', role: 'status' });
  const download = () => {
    const bills = allBills();
    const rows = asked.filter((r) => askOf.has(r.id)).map((r) => {
      const a = askOf.get(r.id), bill = bills.find((b) => b.id === a.billId), url = appealUrl(a);
      return [r.id, r.name ?? '', (a.ladder[0] / 100).toFixed(2), bill?.animal ?? a.billId, url, bill ? messageFor({ ...r, lastGiftSen: a.lastGiftSen ?? r.lastGiftSen, lastMonth: a.lastMonth ?? r.lastMonth }, bill, url) : ''];
    });
    const text = [['donor_id', 'name', 'ask_for_rm', 'for', 'link', 'message'], ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const link = h('a', { href: URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv' })), download: `second-gift-appeals-${today()}.csv` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const ready = asked.length - todo.length;
  return h('div', { class: 'row bulk' },
    todo.length ? h('button', { id: 'bulk-make', onclick: () => {
      try {
        // First the plan, in words, and a second button. Links are made only from that one.
        const open = openBills();
        if (!open.length) return void fill(out, 'No verified bill needs money right now.');
        const pairs = shareOut(todo, asked, askOf, open);
        const go = h('button', { class: 'primary', id: 'bulk-confirm', onclick: async () => {
          go.disabled = true;
          try {
            const made = [];
            let refused = '';
            (await makeAppeals(pairs.map(([r, bill]) => draftAppeal(r, bill)))).forEach((x, i) => { if (x.appeal) made.push([...pairs[i], x.appeal]); else refused = x.error; });
            store.set('appeals', [...made.map(([, , a]) => a).reverse(), ...appeals()]);
            render();
            const ids = made.map(([, , a]) => a.appealId);
            const undo = h('button', { id: 'bulk-undo', onclick: async () => {
              try {
                const n = await withdrawAppeals(ids);
                render();
                fill($('#log-status'), h('div', { class: 'note info', role: 'status' }, `Took back ${plural(n, 'link')}. Those people can be asked again.`
                  + (n < ids.length ? ` ${plural(ids.length - n, 'link was', 'links were')} already opened by a donor and ${ids.length - n === 1 ? 'stays' : 'stay'}.` : '')));
              } catch (err) { fail(err); }
            } }, `Take these ${plural(ids.length, 'link')} back`);
            fill($('#log-status'), h('div', { class: 'note ' + (refused ? 'warn' : 'ok'), role: 'status' },
              made.length ? `Made ${plural(made.length, 'appeal link')}: ${splitWords(made, open)}. Each bill gets asks in proportion to what it still needs.` : 'No link was made.',
              refused ? ` ${plural(pairs.length - made.length, 'was', 'were')} refused: ${refused}` : '',
              made.length ? [' Download the list to send them. Not sending them after all? ', undo] : null));
          } catch (err) { fail(err); }
        } }, `Make the ${plural(pairs.length, 'link')}`);
        fill($('#log-status'), h('div', { class: 'note info', role: 'status', id: 'bulk-plan' },
          h('p', {}, h('strong', {}, `This would make ${plural(pairs.length, 'link')}: ${splitWords(pairs, open)}. `),
            `Asks are shared in proportion to what each of the ${plural(open.length, 'open bill')} still needs, best prospects first. Nothing is sent: you send the messages yourself. A person with a link is not asked again for ${APPEAL_DAYS} days.`),
          h('div', { class: 'row' }, go, h('button', { onclick: () => fill($('#log-status')) }, 'Cancel'))));
        $('#log-status').scrollIntoView({ block: 'nearest' });
      } catch (err) { fail(err); }
    } }, `Prepare appeals for all ${todo.length.toLocaleString('en')} people to ask`) : null,
    ready ? h('button', { id: 'bulk-download', onclick: download }, `Download ${plural(ready, 'message')} to send (CSV)`) : null,
    h('span', { class: 'small muted' }, 'The demo sends nothing. The file has one row per donor: their link and the words to go with it.'), out);
}

async function init() {
  try { model = await loadModel(); modelError = null; } catch (err) { model = null; modelError = err; }
  render();
  // In server mode the gifts and answers so far come from the server; the list above does not wait for them.
  await startAdminSync();
  if (await closeStalePledges()) render();
  // The donor page's "Open an example" leads here. The address is cleaned first, so that the Back button comes to this page and stays.
  if (location.hash === '#example') { history.replaceState(null, '', location.pathname + location.search); await openExample(); }
}
setupControls();
if (store.get('donors') === undefined) loadDemo(true); else render();
init();
// A gift paid in another tab, or on another device in server mode, changes who should be asked: redraw when the ledger changes.
onLedgerChange(() => { if (!document.querySelector('dialog[open]')) render(); });
