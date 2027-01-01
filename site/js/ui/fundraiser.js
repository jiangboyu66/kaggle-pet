import { frame, h, $, fill, rm, pct, store, settings, preset, today, todayMonth, localDate, loadModel, fail, ruleTag, ledger, allBills, closeStalePledges, onLedgerChange, outsideIds, serverMode, syncLedger } from '../app.js';
import { isDown } from '../remote.js';
import { makeAppeals, withdrawAppeals, startAdminSync, keepAppeals, markSent, recoverAppeals, APPEAL_DAYS } from '../gateway.js';
import { planAsks, shareAsks, modelBeatsRule, responseLevel, ownResponse, fitLadder, causedByAsks, CHANNELS, FEE_PRESETS, RAIL_SHORT, TOO_RECENT_DAYS, LEVEL_MIN_ASKS } from '../core/rules.js';
import { median } from '../core/model.js';
import { parseGiftLog, EARLIEST_YEAR } from '../core/csv.js';
import { monthIndex } from '../core/features.js';
import { findDuplicateDonors } from '../core/guard.js';
import { greetingName } from '../core/appeal.js';
import { Ledger } from '../core/ledger.js';
import { randomId } from '../core/crypto.js';
import { demoDonors } from '../demo.js';
import { deskMenu } from './menu.js';
import { shelf } from './shelf.js';
import { calm, circles, face, plural, switcher } from './parts.js';
import { answers, quiz, tick } from './quiz.js';
import { DECISION, donorCard, donorName, lastGift, monthName, outcome } from './donor-cards.js';

frame('index.html', { menu: deskMenu('index.html') });
// How much of a long list is drawn at once: cards in a row, cards or names after "See all", and lines of the table. More come on request.
const IN_ROW = 12, MORE_CARDS = 24, FIRST_ROWS = 30, NEXT_FEW = 5, ASKS_SHOWN = 150, MORE_ROWS = 500, MAX_GIFT_ROWS = 60, DAY = 86_400_000;
let model = null, modelError = null, highlightId = null;
let tab = 'all', query = '', cardsShown = MORE_CARDS, rowsShown = FIRST_ROWS;   // which donors are shown, and how many of them
let seen = null;   // the plan now on the page, and what is drawn from it
const problems = {}; // what is wrong with a setting the person typed, by setting
// What the person's last change did to the list of people to ask. Kept for this visit only.
let before = null, lastAction = null, change = null;
const COMPARE_UP_TO = 20000;   // above this many donors the second ranking is not worked out on every redraw
const MODE_WORDS = { blend: 'the model and the largest gift together', model: 'the model alone', rule: 'the hand rule alone' };
const PEOPLE = [10, 25, 50, 100];   // quick answers to "How many people can you ask this month?"

const donors = () => store.get('donors', []);
const appeals = () => store.get('appeals', []);
const SETTING_WORDS = {
  budget: (v, old) => `You changed how many people you can ask from ${old} to ${v}.`,
  channel: (v, old) => `You changed how you reach them from ${CHANNELS[old]?.short ?? old} to ${CHANNELS[v]?.short ?? v}.`,
  preset: (v) => `You changed the payment provider prices to ${FEE_PRESETS[v]?.label ?? v}.`,
  mode: (v) => `You changed the ranking to ${MODE_WORDS[v] ?? v}.`,
  typicalGift: (v) => (v ? `You set the typical gift to RM ${v}.` : 'You cleared the typical gift, so the file’s own figure is used.'),
  responsePer100: (v) => (v === 0 ? 'You said that nobody gave when asked.' : v ? `You set gifts per 100 asks to ${v}.` : 'You cleared gifts per 100 asks.'),
  responseAsks: (v) => (v ? `You said that figure rests on ${v.toLocaleString('en')} asks.` : null),
  anywayPer100: (v) => (v == null ? 'You cleared gifts per 100 with no ask.' : `You set gifts per 100 with no ask to ${v}.`),
  fileConsent: (v) => (v ? `${v.by} recorded that everyone in the file agreed to be contacted.` : 'The record that everyone in the file agreed to be contacted was taken back.'),
};
const save = (patch) => {
  const old = settings();
  const words = Object.keys(patch).filter((k) => patch[k] !== old[k] && SETTING_WORDS[k]).map((k) => SETTING_WORDS[k](patch[k], old[k])).filter(Boolean);
  if (words.length) lastAction = words.join(' ');
  store.set('settings', { ...old, ...patch });
  render();
};
/** A donor whose row says nothing about consent: no consent column in the file. Old demo donors are made up, and count as agreed. */
const consentUnsaid = (d) => d.consent === undefined && !d.synthetic;

/**
 * The gift log, plus what the ledger knows and the file does not: gifts made through the app, and people who asked not to be contacted.
 * Where the file has no consent column, its donors are asked only once the fundraiser has confirmed, for the whole file, that they agreed.
 */
function donorsNow() {
  const entries = ledger.entries(), viaApp = Ledger.giftsByDonor(entries), gone = Ledger.optedOut(entries), fileConsent = !!settings().fileConsent, outside = outsideIds([]);
  return donors().map((d0) => {
    const d = consentUnsaid(d0) ? { ...d0, consent: fileConsent ? true : null } : d0;
    // The ledger knows a donor by the number used outside this browser. Links from before there was one carry the id itself.
    const number = outside(d.id), optedOut = gone.has(number) || gone.has(d.id);
    const extra = [...(viaApp.get(number) ?? []), ...(number === d.id ? [] : viaApp.get(d.id) ?? [])].map((g) => { const at = new Date(g.at); return { month: monthIndex(at), amount: g.amountSen / 100, date: localDate(at), viaApp: true }; });
    return extra.length || optedOut ? { ...d, gifts: [...d.gifts, ...extra], optedOut: d.optedOut || optedOut } : d;
  });
}

/**
 * The median of the donors' average gifts, over the people who may be contacted: what somebody gave who must be left
 * alone moves no figure for anybody else. Where the file says of nobody that they may be, it is the median of them all.
 * 0 for an empty file.
 */
function fileMedianGift(list) {
  const now = todayMonth(), may = list.filter((d) => d.consent !== false && d.consent !== null && !d.optedOut);
  return median((may.length ? may : list).map((d) => { const g = d.gifts.filter((x) => x.month < now); return g.length ? g.reduce((t, x) => t + x.amount, 0) / g.length : NaN; }));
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
  tab = 'all'; query = $('#find').value = ''; cardsShown = MORE_CARDS; rowsShown = FIRST_ROWS;
  fill(bulkStatus);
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

/**
 * The two fields about a group's own results are read together. Three states are kept apart: nothing typed, something
 * that cannot be a figure (the list then keeps its last usable answers and making appeals is paused), and an answer, which may be zero.
 */
function responseSetting() {
  const rate = $('#response'), asks = $('#response-asks');
  rate.oninput = asks.oninput = () => {
    const own = rate.validity.badInput || asks.validity.badInput ? { state: 'invalid', problem: 'Your own results: enter numbers only.' } : ownResponse(rate.value, asks.value);
    if (own.state === 'invalid') { problems.response = own.problem; return void render(); }
    delete problems.response;
    save({ responsePer100: own.state === 'ok' ? own.per100 : null, responseAsks: own.state === 'ok' && !own.assumedAsks ? own.asks : null });
  };
}

const asking = quiz($('#quiz'));
/** What a provider takes for each way to pay, in one line. */
const feeWords = (rails) => Object.entries(rails).map(([id, r]) => `${RAIL_SHORT[id]} ${[r.pct ? pct(r.pct) : null, r.flat ? rm(r.flat) : null].filter(Boolean).join(' + ')}`).join(', ');

function setupControls() {
  const s = settings();
  answers($('#budget-picks'), 'budget-pick', PEOPLE.map((n) => [n, n]), s.budget, (n) => { delete problems.budget; $('#budget').value = n; save({ budget: n }); });
  answers($('#channel'), 'channel', Object.entries(CHANNELS).map(([id, c]) => [id, c.label, c.costSen ? `${rm(c.costSen)} for each message` : 'free']), s.channel, (v) => save({ channel: v }));
  answers($('#preset'), 'preset', Object.entries(FEE_PRESETS).map(([id, p]) => [id, p.label, feeWords(p.rails)]), s.preset, (v) => save({ preset: v }));
  answers($('#mode'), 'mode', [['blend', 'Model and largest gift together', 'recommended'], ['model', 'Model alone', 'expected gift'], ['rule', 'Largest past gift first', 'a hand rule, no model']], s.mode, (v) => save({ mode: v }));
  $('#budget').value = s.budget;
  if (s.typicalGift) $('#typical').value = s.typicalGift;
  if (s.responsePer100 != null) $('#response').value = s.responsePer100;
  if (s.responseAsks) $('#response-asks').value = s.responseAsks;
  if (s.anywayPer100 != null) $('#anyway').value = s.anywayPer100;
  numberSetting('#budget', 'budget', { min: 0, max: 100000, whole: true, empty: 0, label: 'How many people' });
  numberSetting('#typical', 'typicalGift', { min: 1, max: 10000, empty: null, label: 'Typical gift' });
  numberSetting('#anyway', 'anywayPer100', { min: 0, max: 100, empty: null, label: 'Gifts per 100 with no ask' });
  responseSetting();
  $('#change-answers').onclick = () => openQuestion('people');
  $('#find').oninput = (e) => { query = e.target.value.trim(); cardsShown = MORE_CARDS; rowsShown = FIRST_ROWS; drawPeople(true); };
  $('#load-demo').onclick = () => loadDemo();
  $('#clear-donors').onclick = () => { highlightId = null; setDonors([], 'Gift log cleared.'); };
  $('#upload-btn').onclick = () => $('#upload').click();
  $('#sample-file').onclick = () => saveFile('second-gift-sample.csv', sampleFile());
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

/** A small gift log with made-up rows: every column the app reads, both ways of writing a date, a no and an empty cell for consent. */
function sampleFile() {
  const ago = (days) => localDate(new Date(Date.now() - days * DAY)), turned = (date) => date.split('-').reverse().join('/');
  const rows = [['T-001', 400, '50.00', 'yes'], ['T-001', 215, '50.00', 'yes'], ['T-002', 310, '"1,200.00"', 'yes'], ['T-003', 260, '20.00', 'no'], ['T-004', 190, '30.00', ''], ['T-005', 520, '100.00', 'yes'], ['T-005', 150, '80.00', 'yes'], ['T-006', 30, '25.00', 'yes']];
  return ['donor_id,date,amount,consent', ...rows.map(([id, days, amount, yes], i) => [id, i % 2 ? turned(ago(days)) : ago(days), amount, yes].join(','))].join('\r\n') + '\r\n';
}
/** Hands the person a file made on this page. */
function saveFile(name, text) {
  const link = h('a', { href: URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv' })), download: name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Reads a file and shows what the app makes of it. The list stays as it is until the person says to use the file. */
function readGiftLog(name, text, columns) {
  const r = parseGiftLog(text, { today: today(), ...columns });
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
    r.whoIsName ? h('div', { class: 'note warn', id: 'who-is-name' }, `People in this file can only be told apart by “${r.columns.who}”, so two people with the same name are counted as one donor. If your records have a donor number, an email address or a phone number, add that column and load the file again.`) : null,
    r.respelled ? h('div', { class: 'note info', id: 'respelled' }, `${plural(r.respelled, 'donor is', 'donors are')} written in more than one way in “${r.columns.who}” (capitals, spaces or +60). ${r.respelled === 1 ? 'Their gifts were put together, so they are' : 'Their gifts were put together, so each of them is'} asked once at most, and a no in one place holds for all.`) : null,
    r.held ? h('div', { class: 'note warn', id: 'held-donors' }, `${plural(r.held, 'donor is', 'donors are')} set aside, because a row that names ${r.held === 1 ? 'them' : 'one of them'} could not be read safely and a “no” may be lost in it. Most often an amount like 1,234 stands there without quotation marks. Correct the row and load the file again; until then ${r.held === 1 ? 'this person is' : 'these people are'} not asked.`) : null,
    r.noDay ? h('div', { class: 'note info', id: 'no-day' }, `${plural(r.noDay, 'gift has', 'gifts have')} a month and no day. ${r.noDay === 1 ? 'It is' : 'Each is'} counted as given on the last day of that month, so that nobody is asked again before ${TOO_RECENT_DAYS} days have passed for certain.`) : null,
    r.repeatedRows ? h('div', { class: 'note warn' }, `${plural(r.repeatedRows, 'row repeats', 'rows repeat')} another row exactly (same donor, date and amount). They were kept. If they are double entries, remove them from the file and load it again.`) : null,
    r.columns.consent
      ? h('div', { class: 'note info' }, `Column “${r.columns.consent}” was read as permission to contact. ${consentLine}`)
      : h('div', { class: 'note warn' }, 'This file has no column for permission to contact, so the app cannot tell who agreed. Nobody from it is asked until you confirm, above the list, that they did. Or add a column named “consent” with yes or no and load the file again.'),
  ];
  const used = `using “${r.columns.who}” as the donor, “${r.columns.when}” as the date and “${r.columns.amount}” as the amount.${order}${skipped}`;
  const { header, rows, at } = r.preview, role = { [at.who]: 'donor', [at.when]: 'date', [at.amount]: 'amount', [at.consent]: 'may we ask?' };
  const use = h('button', { class: 'primary', id: 'use-file', type: 'button', onclick: () => useGiftLog(r, `Read ${plural(r.rows, 'gift')} from ${plural(r.donors.length, 'donor')}, ${used}`, extra) }, 'Use this file');
  fill($('#log-status'), h('div', { class: 'note info', id: 'file-preview' },
    h('p', {}, h('strong', {}, `“${name}” holds ${plural(r.rows, 'gift')} from ${plural(r.donors.length, 'donor')}. `), 'Nothing has changed yet. ', `It would be read ${used}`),
    h('div', { class: 'table-wrap', tabindex: 0, role: 'group', 'aria-label': 'The first rows of the file' }, h('table', { class: 'beside' },
      h('thead', {}, h('tr', {}, header.map((title, i) => h('th', {}, title || '(no name)', role[i] ? h('span', { class: 'rule-tag' }, role[i]) : null)))),
      h('tbody', {}, rows.map((cells) => h('tr', {}, header.map((_, i) => h('td', {}, cells[i] ?? ''))))))),
    h('div', { class: 'row', style: 'margin-top:.8rem' }, use, h('button', { type: 'button', id: 'drop-file', onclick: () => { fill($('#log-status')); $('#upload-btn').focus(); } }, 'Cancel'), donors().length ? h('span', { class: 'small muted' }, 'It takes the place of the list you see now. Donors you typed in by hand stay.') : null)), extra);
  use.focus({ preventScroll: true });
}

function useGiftLog(r, message, extra) {
  highlightId = null;
  setDonors(r.donors, message, extra);
  // Somebody who had a link and no longer has a yes on file: the link is taken back, unless they have used it. A message file made before is then out of date, and the list says so.
  const noLonger = new Set([...r.donors.filter((d) => d.consent === false || d.consent === null).map((d) => d.id), ...(r.refusedOnly ?? [])]), ids = appeals().filter((a) => noLonger.has(a.donorId)).map((a) => a.appealId);
  if (ids.length) withdrawAppeals(ids).then((n) => {
    render();
    if (n) $('#log-status').append(h('div', { class: 'note info', id: 'links-back' }, `${plural(n, 'link')} made earlier for ${n === 1 ? 'somebody' : 'people'} who no longer ${n === 1 ? 'has' : 'have'} a yes on file ${n === 1 ? 'was' : 'were'} taken back.`));
  }, fail);
}

/** The file has three or more columns, but their names say nothing: the person points at the right ones. */
function askColumns(name, text, r) {
  const select = (id, label, guess, none) => {
    const el = h('select', { id }, none ? h('option', { value: -1 }, none) : null, r.header.map((hd, i) => h('option', { value: i }, `${hd || 'Column ' + (i + 1)}${r.sample[i] ? ` (next row: ${r.sample[i]})` : ''}`)));
    el.value = String(guess >= 0 ? guess : none ? -1 : 0);
    return h('div', {}, h('label', { for: id }, label), el);
  };
  const firstIsData = h('input', { type: 'checkbox', id: 'col-nohead' });
  const out = h('div', { role: 'alert' });
  fill($('#log-status'), h('div', { class: 'note warn' },
    h('p', {}, h('strong', {}, `“${name}” was read, but its column names were not recognised. `), 'Which column is which?'),
    h('div', { class: 'row' }, select('col-who', 'Who gave', r.guess.who), select('col-when', 'Date of the gift', r.guess.when >= 0 ? r.guess.when : 1), select('col-amount', 'Amount', r.guess.amount >= 0 ? r.guess.amount : 2),
      // A column the app did recognise as permission to contact stays in use, and one it did not can be pointed at here.
      select('col-consent', 'May we contact them? (yes or no)', r.guess.consent, 'No such column')),
    h('p', {}, h('label', { class: 'check' }, firstIsData, ' The first row is a gift too, not column names')),
    h('button', { class: 'primary', onclick: () => {
      const columns = { who: +$('#col-who').value, when: +$('#col-when').value, amount: +$('#col-amount').value }, permission = +$('#col-consent').value;
      if (new Set(Object.values(columns)).size < 3) return void fill(out, h('p', {}, 'Pick three different columns.'));
      if (permission >= 0 && Object.values(columns).includes(permission)) return void fill(out, h('p', {}, 'The column that says whether a donor may be contacted cannot also be the donor, the date or the amount.'));
      if (permission >= 0) columns.consent = permission;
      // A name column that was recognised is still what people are called by.
      if (r.guess.name >= 0 && ![...Object.values(columns)].includes(r.guess.name)) columns.name = r.guess.name;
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
    tab = 'all'; query = $('#find').value = ''; rowsShown = Math.max(rowsShown, at + 1);
    const where = `Ranked ${at + 1} of ${plan.length}: ${DECISION[row.decision]}.`;
    const hint = row.decision === 'over_budget' ? ' Raise “How many people can you ask this month?” to include them.' : row.decision === 'ask' ? '' : ' ' + row.reason;
    fill($('#log-status'), h('div', { class: 'note ok' }, `Added ${name}${name.endsWith('.') ? '' : '.'} ${where}${hint} Their place in the list is marked in yellow.`));
    lastAction = `You added ${name} by hand.`;
    render();
    document.getElementById('row-' + id)?.scrollIntoView({ block: 'center', inline: 'center' });
  };
}

/** Puts the made-up donors on the list: on the first visit, so there is something to try at once, and from the button. */
function loadDemo(firstVisit = false) {
  highlightId = null;
  const list = demoDonors(todayMonth(), today()), no = list.filter((d) => d.consent === false).length, unclear = list.filter((d) => d.consent === null).length;
  store.set('demo-loaded', today());
  setDonors(list, `${firstVisit ? `${list.length} made-up donors are on the list already, so there is something to try straight away.` : `Loaded ${list.length} synthetic donors. They are made up, for trying the flow.`} As in a real file, ${plural(no, 'donor says', 'donors say')} no to being contacted and ${plural(unclear, 'has', 'have')} no clear yes: they are left alone.`);
}

// ---------- what a change did, and what the hand rule would do ----------
const namesOf = (rows, most = 6) => {
  const names = rows.slice(0, most).map((r) => r.name ?? r.id);
  return rows.length > most ? `${names.join(', ')} and ${plural(rows.length - most, 'other')}` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
};

/** Compares the plan with the one drawn before the person's last change. */
function noteChange(plan) {
  if (before && lastAction) {
    const asked = plan.filter((r) => r.decision === 'ask' && !r.already);
    const added = asked.filter((r) => before.get(r.id) !== 'ask');
    const removed = plan.filter((r) => (r.decision !== 'ask' || r.already) && before.get(r.id) === 'ask');
    change = { action: lastAction, added, removed, places: asked.length, place: new Map(asked.map((r, i) => [r.id, i + 1])) };
  }
  before = new Map(plan.map((r) => [r.id, r.already ? 'linked' : r.decision]));
  lastAction = null;
}

/** A few people as names with their round signs, and how many more there are. */
const nameList = (rows, most = 6) => h('ul', { class: 'names' }, rows.slice(0, most).map((r) => donorName(r, showDetail)), rows.length > most ? h('li', { class: 'person more' }, `and ${plural(rows.length - most, 'other')}`) : null);

function changePanel() {
  if (!change) return null;
  const { action, added, removed, places, place } = change;
  // People who left the list, grouped by why: the reason is the one their row now carries.
  const why = new Map();
  for (const r of removed) { if (!why.has(r.decision)) why.set(r.decision, []); why.get(r.decision).push(r); }
  return h('div', { class: 'note info', id: 'what-changed', role: 'status' },
    h('p', {}, h('strong', {}, 'What that changed. '), action, !added.length && !removed.length ? ' The same people are asked as before.' : null),
    added.length || removed.length ? h('div', { class: 'moves' },
      added.length ? h('div', { id: 'now-asked' }, h('p', {}, h('strong', {}, `Now asked: ${added.length}`)), nameList(added),
        added.length <= 3 ? h('p', { class: 'small' }, added.map((r) => `place ${place.get(r.id)} of ${places}`).join(', ')) : null) : null,
      [...why.values()].map((rows) => h('div', { class: 'left-list' }, h('p', {}, h('strong', {}, `No longer asked: ${rows.length}`)), nameList(rows), h('p', { class: 'small' }, rows[0].reason)))) : null);
}

/** The same donors under the hand rule alone, next to the list in use. `asked` are the people without a link: both lists fill the same places that are still free. */
function rulePanel(asked, list, opts, mode) {
  if (!model || mode === 'rule' || !asked.length || list.length > COMPARE_UP_TO) return null;
  // The rule with nothing from the model in it: no estimate breaks its ties and none screens its list. That is the
  // baseline of the tests, and it costs no model run.
  const rule = planAsks(null, list, { ...opts, mode: 'rule' }).filter((r) => r.decision === 'ask' && !r.already);
  const mine = new Set(asked.map((r) => r.id)), theirs = new Set(rule.map((r) => r.id));
  const onlyMine = asked.filter((r) => !theirs.has(r.id)), onlyRule = rule.filter((r) => !mine.has(r.id));
  const same = asked.length - onlyMine.length;
  const name = (r, other) => (r ? h('td', { class: other.has(r.id) ? null : 'differs' }, r.name ?? r.id, other.has(r.id) ? null : h('span', { class: 'rule-tag' }, 'only here')) : h('td', {}, ''));
  const rows = Math.min(Math.max(asked.length, rule.length), 50);
  return h('div', { class: 'card', id: 'rule-compare' }, h('h3', {}, 'Next to the hand rule'),
    h('p', {}, `The rule “largest past gift first” would ask ${same} of the same ${plural(asked.length, 'person', 'people')}.`,
      // Names can end in a full stop, so no sentence here ends on one.
      onlyMine.length ? ` This list asks ${namesOf(onlyMine, 4)}${onlyRule.length ? ` instead of the rule’s ${namesOf(onlyRule, 4)}` : ', whom the rule would not'}: ` : ' The two lists are the same people: ',
      h('a', { href: 'about.html#second' }, 'which did better in the tests')),
    h('p', { class: 'small muted' }, 'Whichever ranking you choose, the money figures on this page come from the same model estimates. A difference between them here is not evidence that one ranking is better. The evidence is the two tests on real donations.'),
    onlyMine.length ? h('details', {}, h('summary', {}, 'The two lists side by side'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'beside' },
        h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, `This list: ${MODE_WORDS[mode]}`), h('th', {}, 'The hand rule alone'))),
        h('tbody', {}, Array.from({ length: rows }, (_, i) => h('tr', {}, h('td', { class: 'num' }, i + 1), name(asked[i], theirs), name(rule[i], mine))))),
      Math.max(asked.length, rule.length) > rows ? h('p', { class: 'muted' }, `Showing the first ${rows} places.`) : null)) : null);
}

// ---------- plan ----------
/** @param {Set<string>} [already]  the donors who have a link that is still current. Each of them uses one of this month's places. */
function currentPlan(already = new Set(currentLinks(askStates()).keys())) {
  const list = donorsNow(), s = settings(), typical = typicalGift(list);
  const opts = {
    todayMonth: todayMonth(), today: today(), typicalGift: typical.value, costPerAskSen: CHANNELS[s.channel]?.costSen ?? 0, budget: s.budget, preset: preset(), mode: s.mode,
    responseRate: s.responsePer100 == null ? undefined : s.responsePer100 / 100,
    // Zero with no number of asks is read as "0 gifts of 100 asks", the cautious reading. The page says so.
    responseAsks: s.responsePer100 == null ? undefined : s.responseAsks ?? (s.responsePer100 === 0 ? LEVEL_MIN_ASKS : undefined),
    // Where the group has said how many such donors give with no ask, a paid message goes only where it adds more than it costs.
    anywayShare: s.anywayPer100 == null ? undefined : s.anywayPer100 / 100, already,
  };
  return { plan: planAsks(model, list, opts), opts, list, typical };
}

/**
 * Every appeal made in this browser, with what it brought in. Two things are kept apart. `closed`: the ask has its
 * answer, or can get none any more (a gift, "not this time", an opt-out, or the link has run out), so no message goes
 * out for it. `expired`: its 30 days are over. Only then is its outcome final, and only then is it counted in the
 * checks on the group's own results: an ask that was answered early says nothing about the asks still open beside it.
 * `createdAt` is when the link was made, `messagedAt` when the person said its message went out, and `closedAt` when the
 * ask got its answer or ran out.
 */
function askStates() {
  const entries = ledger.entries(), paidBy = {}, paidAt = {}, skippedAt = {}, goneAt = {}, now = Date.now(), outside = outsideIds([]);
  for (const gifts of Ledger.giftsByDonor(entries).values()) for (const g of gifts) { paidBy[g.appealId] = (paidBy[g.appealId] ?? 0) + g.amountSen; paidAt[g.appealId] = Math.min(paidAt[g.appealId] ?? g.at, g.at); }
  for (const e of entries) { if (e.type === 'skipped') skippedAt[e.appealId] ??= e.at; else if (e.type === 'optout') goneAt[e.donorId] = e.at; else if (e.type === 'optin') delete goneAt[e.donorId]; }
  return appeals().map((a) => {
    const giftSen = paidBy[a.appealId] ?? 0, ends = a.createdAt + APPEAL_DAYS * DAY, expired = now > ends;
    const answers = [paidAt[a.appealId], skippedAt[a.appealId], goneAt[outside(a.donorId)] ?? goneAt[a.donorId], expired ? ends : undefined].filter((t) => t !== undefined);
    return { ...a, giftSen, skipped: skippedAt[a.appealId] !== undefined, expired, closed: answers.length > 0, closedAt: answers.length ? Math.min(...answers) : null };
  });
}
/** The newest link of each donor, for as long as it is current: 30 days from the day it was made. After that the ask is over, the link takes no gift, and the donor can be asked again like anybody else. */
const currentLinks = (states) => new Map(states.filter((a) => !a.expired).map((a) => [a.donorId, a]).reverse());

/**
 * Where the ask of a donor with a link stands, in one word. Only 'ready' may still be sent: its message and link can be
 * copied, it is in the file of messages, and it is counted in what there is to do and to pay for. All the others are
 * there to be read: 'sent' waits for an answer; 'gave', 'skipped' and 'left' have theirs; 'covered' is for a bill that
 * needs no more money; 'off' is for somebody whom the list no longer says to ask.
 */
function standing(r, a, needs) {
  if (r.decision === 'opted_out') return 'left';
  if (a.giftSen > 0) return 'gave';
  if (a.skipped) return 'skipped';
  if (r.decision !== 'ask') return 'off';
  return a.messagedAt ? 'sent' : needs.has(a.billId) ? 'ready' : 'covered';
}

/** Verified bills that still need money, with what is left. Gifts waiting for a person's check do not count yet. */
function openBills() {
  const totals = ledger.bills();
  return allBills().filter((b) => b.status === 'verified').map((b) => ({ ...b, leftSen: b.totalSen - (totals[b.id]?.countedSen ?? 0) })).filter((b) => b.leftSen > 0);
}

// ---------- the bills these gifts pay ----------
const updateShelf = shelf($('#need'), $('#need-nav'));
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

// ---------- who to ask: everything under the questions ----------
/** Which part of the list a donor belongs to. Somebody with a link is "asked", wherever they rank now: their answer is what the fundraiser waits for. */
const groupOf = (r) => (seen.askOf.has(r.id) ? 'asked' : r.decision === 'ask' ? 'ask' : r.decision === 'over_budget' ? 'later' : 'leave');
const TABS = [['all', 'Everyone'], ['ask', 'To ask'], ['asked', 'Have a link'], ['later', 'Later'], ['leave', 'Leave alone']];
const LEAVE = [['not_worth_it', 'A message would cost more than it brings in'], ['too_recent', 'Gave in the last 90 days: thank them'], ['no_consent', 'Said no to being contacted, or never said yes'], ['opted_out', 'Asked not to be contacted again'], ['long_lapsed', 'Silent for more than three years'], ['no_history', 'No gift on file']];
const COUNT = ['', 'this person', 'these two', 'these three'];

function render() {
  try {
    renderNeed();
    const states = askStates(), askOf = currentLinks(states), { plan, opts, list, typical } = currentPlan(new Set(askOf.keys())), s = settings();
    noteChange(plan);
    const open = openBills(), bills = allBills(), needs = new Set(open.map((b) => b.id));
    // One list for everything on the page. `todo` are the people to make a link for, `linked` those who have one, and
    // `stands` says how far each of those is. Who can be written to now is `todo` and the links that are 'ready', and the
    // headcount, the money, the fees and the file of messages all count exactly these.
    const todo = plan.filter((r) => r.decision === 'ask' && !r.already), linked = plan.filter((r) => r.already);
    const stands = new Map(linked.map((r) => [r.id, standing(r, askOf.get(r.id), needs)])), at = (...which) => linked.filter((r) => which.includes(stands.get(r.id)));
    const toSend = at('ready'), asked = [...todo, ...toSend];
    // The bill each person's gift would go to: the one of their link or, before there is one, the one the split below would give them.
    const billOf = new Map([...(open.length ? shareOut(todo, at('ready', 'sent'), askOf, open) : []).map(([r, b]) => [r.id, b]), ...[...askOf].map(([id, a]) => [id, bills.find((b) => b.id === a.billId)])]);
    seen = { plan, opts, list, typical, s, asked, states, askOf, todo, linked, stands, toSend, sent: at('sent'), billCovered: at('covered'), answered: at('gave', 'skipped', 'left'), open, billOf, hasModel: !!model, mode: plan[0]?.mode ?? (model ? s.mode : 'rule') };
    // An answer that cannot be used leaves the list on the last usable answers. Nothing is made from such a list.
    seen.paused = Object.keys(problems).length > 0;
    seen.level = levelNow();
    seen.money = moneyNow();
    const nameCount = new Map();
    for (const d of list) if (d.name) nameCount.set(nameKey(d.name), (nameCount.get(nameKey(d.name)) ?? 0) + 1);
    seen.sharedNames = new Set([...nameCount].filter(([, n]) => n > 1).map(([k]) => k));
    drawFigures(); drawTopLine(); drawAnswers(); drawSettingsNotes(); drawNotes(); drawBulk(); drawPeople(); drawChecks();
  } catch (err) { fail(err); }
}

/** An amount of money, or a range, short enough for a large figure: whole ringgit, with sen only while the sum is small. The space does not break, so a long range parts at its dash. */
function money(...sen) {
  const small = Math.max(...sen.map(Math.abs)) < 1000, one = (v) => (v < 0 ? '−' : '') + (small ? (Math.abs(v) / 100).toFixed(2) : Math.round(Math.abs(v) / 100).toLocaleString('en-MY'));
  const words = [...new Set(sen.map(one))];
  return 'RM\u00a0' + words.join(words.some((w) => w.startsWith('−')) ? ' to ' : '–');
}
const nameKey = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
/** A share as "gifts per 100 asks": one decimal, two where it is below one. */
const per100 = (share) => String(Number((100 * share).toFixed(100 * share < 1 ? 2 : 1)));
/** The response level the money figures rest on, and where it comes from: the two test charities, or the group's own results. */
function levelNow() {
  const { plan, s } = seen, used = plan[0]?.levelUsed ?? null, mean = plan[0]?.meanModelChance ?? null;
  if (s.responsePer100 == null || used === null) return { source: 'tests', mean };
  const own = ownResponse(s.responsePer100, s.responseAsks);
  return { source: 'own', per100: s.responsePer100, asks: own.asks, assumedAsks: own.assumedAsks, used, lo: own.lo, hi: own.hi, mean };
}
/** The same, in a few words. */
function levelWords() {
  const l = seen.level;
  if (l.source === 'tests') return 'a scenario range, not a confidence interval: from how the second organisation in our tests answered to how the first did';
  if (l.asks == null) return `at your figure of ${l.per100} gifts per 100 asks`;
  return `counted as ${per100(l.used)} gifts per 100 asks: ${l.per100 === 0 ? 'no gift' : `${l.per100} per 100`} from ${l.asks.toLocaleString('en')} asks${l.assumedAsks ? ' (assumed)' : ''}, half a gift added`;
}
/** What the asks are expected to bring in and to cost, in sen: one figure, or the low and the high end. */
function moneyNow() {
  const { asked, opts, s } = seen;
  if (!seen.hasModel) return null;
  const sum = (f) => asked.reduce((t, r) => t + (f(r) || 0), 0), expected = sum((r) => r.expectedSen), fees = sum((r) => r.expectedSen * r.rail.feeShare), send = asked.length * opts.costPerAskSen;
  // With no figure of their own, people see a range: donors of the second test organisation answered at a fraction
  // of the level the model learned from the first, and nothing says which of the two a new group resembles.
  const low = model.validation?.second_organisation?.level_ratio, range = s.responsePer100 == null && low > 0 && low < 1, ends = range ? [low, 1] : [1];
  // Net: what the gifts are expected to bring, less the provider's fees on them, less the messages. Refunds are not counted.
  // Caused: the same, less the gifts that would have come with no ask. Only where the person typed how many those are.
  const anyway = s.anywayPer100 == null ? null : s.anywayPer100 / 100, caused = anyway === null ? null : ends.map((k) => causedByAsks(asked, { anywayShare: anyway, costPerAskSen: opts.costPerAskSen, scale: k }));
  return { range, send, expected: ends.map((k) => Math.round(expected * k)), fees: ends.map((k) => Math.round(fees * k)), net: ends.map((k) => Math.round((expected - fees) * k - send)),
    breakEven: causedByAsks(asked, { costPerAskSen: opts.costPerAskSen }).breakEvenShare,
    caused: caused && { net: caused.map((c) => Math.round(c.netSen)), anyway: caused.map((c) => Math.round(c.anywaySen)) } };
}

function drawFigures() {
  const { list, asked, s, money: m, plan } = seen, count = (n) => n.toLocaleString('en');
  circles($('#summary'), [
    { id: 'donors', icon: 'people', values: [list.length], words: count, label: 'donors on file' },
    { id: 'asked', icon: 'ask', values: [asked.length], words: count, label: ['to write to this month', h('small', {}, placesWords())] },
    { id: 'expected', icon: 'coins', values: m ? m.expected : [0], words: m ? money : () => '–', label: ['expected from these asks', h('small', {}, !m ? 'needs the model, which could not be loaded'
      : levelWords())] },
    m ? { id: 'net', icon: 'fees', values: m.net, words: money, label: ['left after fees and messages', h('small', {}, `payment fees ${money(...m.fees)}, ${CHANNELS[s.channel]?.short ?? s.channel} ${money(m.send)}`)] } : null,
  ]);
  const channel = CHANNELS[s.channel], { typical } = seen;
  drawCaused();
  fill($('#figure-source'), !list.length || !m ? null : [
    `The people to write to are those on the list without a link, and those whose link is not marked as sent. Everything in this box counts exactly them. Model version ${model.version}. `,
    typical.source === 'file' ? `The typical gift, ${rm(Math.round(typical.value * 100))}, is the median over the people in the file who may be contacted. ` : null,
    `Where these figures come from: the gifts are the model’s estimates for the people to ask. Fees are ${FEE_PRESETS[s.preset]?.label ?? s.preset}’s published prices. `,
    channel?.costSen ? `A ${channel.short} message is counted at ${rm(channel.costSen)}, which is our assumption and not a quoted price. ` : 'Email is counted as free. ',
    'Refunds are not counted. ', m.range ? 'The range is a scenario, not a confidence interval: nobody has measured how donors in Malaysia answer. ' : null,
    s.anywayPer100 == null && asked.length ? ['Gifts that would have come with no ask are counted as well: nobody has measured how many those are. ',
      h('button', { class: 'link', id: 'try-anyway', onclick: () => { openQuestion('figures'); $('#anyway').focus({ preventScroll: true }); } }, 'Try a figure'), '. '] : null,
    h('a', { href: 'about.html#h-tests' }, 'How the model was tested')]);
  const auto = plan[0]?.meanModelChance;
  $('#response').placeholder = auto ? `auto: ${(100 * auto).toFixed(1)}` : 'auto';
  $('#typical').placeholder = `auto: ${Math.round(typicalFromFile())}`;
  tick($('#budget-picks'), s.budget); tick($('#channel'), s.channel); tick($('#preset'), s.preset); tick($('#mode'), s.mode);
  const more = change ? change.added.length - change.removed.length : 0;
  fill($('#now'), h('b', {}, 'This month'), !list.length ? 'No donors on file yet.' : [h('strong', {}, plural(asked.length, 'person', 'people')), ` to ask out of ${count(list.length)}`, m ? [', ', h('strong', { class: 'nb' }, money(...m.expected)), ' expected'] : null]);
  fill($('#so-far'), !list.length ? 'No donors yet.' : [h('strong', {}, plural(asked.length, 'person', 'people')), ` to ask out of ${count(list.length)}`, m ? [', ', h('strong', { class: 'nb' }, money(...m.expected)), ' expected'] : null, '. ',
    more ? `That is ${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than before.` : change && change.added.length ? `${plural(change.added.length, 'name')} changed.` : null]);
}
/** How this month's places are used: the answer to "how many people can you ask", and where it stands. */
function placesWords() {
  const { s, linked, toSend, sent, answered, billCovered, todo } = seen, rest = linked.length - toSend.length - sent.length - answered.length - billCovered.length;
  if (!s.budget) return 'no places set for this month';
  if (!linked.length) return todo.length < s.budget ? `of ${plural(s.budget, 'place')}: nobody else can be asked` : `${plural(s.budget, 'place')}, none used yet`;
  const parts = [[toSend, 'not sent yet'], [sent, 'sent'], [answered, 'answered'], [billCovered, 'for a covered bill']].filter(([list]) => list.length).map(([list, words]) => `${list.length.toLocaleString('en')} ${words}`);
  if (rest) parts.push(`${rest} no longer to be asked`);
  return `${plural(s.budget, 'place')}: ${linked.length.toLocaleString('en')} used (${parts.join(', ')}), ${Math.max(0, s.budget - linked.length).toLocaleString('en')} left`;
}
/** The one line above the list: how many people to write to, what is left after costs, and the places. Everything behind it can be opened under it. */
function drawTopLine() {
  const { list, asked, money: m } = seen, nb = (words) => h('strong', { class: 'nb' }, words);
  fill($('#top-line'), !list.length ? 'No donors on file yet.' : [nb(plural(asked.length, 'person', 'people')), ' to write to', m && asked.length ? [' · ', h('strong', { class: 'nb' + (m.net.at(-1) < 0 ? ' loss' : '') }, money(...m.net)), ' after costs'] : null, ' · ', placesWords().replace(/^of /, '')]);
}
const typicalFromFile = () => fileMedianGift(seen.list) || 30;

/**
 * Under the figures: what the asks add once the gifts that would have come anyway are taken out, where the person said
 * how many those are; when an ask pays for its message; and a warning where the asks cost more than they bring in.
 */
function drawCaused() {
  const { asked, s, money: m } = seen, channel = CHANNELS[s.channel], notes = [];
  if (m && asked.length) {
    const even = m.breakEven > 0 ? `At ${rm(channel.costSen)} a message, an ask on this list pays for itself when it adds more than ${per100(m.breakEven)} gifts per 100 asks.` : null;
    if (m.caused) {
      const lost = m.caused.net.at(-1) <= 0, lowLost = !lost && m.caused.net[0] <= 0, paid = m.caused.net.at(-1) < 0;
      notes.push(h('div', { class: 'note ' + (lost ? 'bad' : lowLost ? 'warn' : 'info'), id: 'caused-note', role: lost || lowLost ? 'alert' : null },
        h('strong', {}, !lost ? `Added by asking: ${money(...m.caused.net)}. ` : paid ? 'At this figure the asks cost more than they add. ' : 'At this figure the asks add nothing. '),
        `You said ${s.anywayPer100} of 100 such donors give in a month with no ask. Their gifts, ${money(...m.caused.anyway)} of the ${money(...m.expected)} expected, would have come anyway. `,
        !lost ? `What is left after fees${m.send ? ' and messages' : ''} is what the asks add${!lowLost ? '' : m.caused.net[0] < 0 ? ', and at the low end of the range that is a loss' : ', and at the low end of the range that is nothing'}. `
          : paid ? `What is left does not cover the fees${m.send ? ' and the messages' : ''}: ${money(...m.caused.net)}. Ask fewer people, ask by a cheaper route, or do not ask this month. `
            : 'Nobody on the list is more likely to answer an ask than to give without one. ',
        even, ' Your figure is an assumption until some donors are left unasked on purpose. ', h('a', { href: 'about.html#h-cost' }, 'How this is worked out')));
    } else {
      if (m.net[0] < 0) notes.push(h('div', { class: 'note warn', id: 'loss-note', role: 'alert' }, h('strong', {}, m.net.at(-1) < 0 ? 'These asks are expected to cost more than they bring in. ' : 'At the low end of the range these asks cost more than they bring in. '),
        `Fees and messages come to more than the gifts expected${m.net.at(-1) < 0 ? '' : ' there'}: ${money(...m.net)} is left.`));
      if (even) notes.push(h('p', { class: 'small muted', id: 'break-even' }, even));
    }
  }
  fill($('#caused'), notes);
}

/** What the list rests on, as small chips. Each leads back to its question. */
function drawAnswers() {
  const { list, s, typical } = seen, channel = CHANNELS[s.channel];
  const chip = (id, question, words) => h('button', { type: 'button', id: 'chip-' + id, onclick: () => openQuestion(question) }, words);
  redraw($('#answers'),
    chip('log', 'log', `${plural(list.length, 'donor')}${list.length && list.every((d) => d.synthetic) ? ', all made up' : ''}`),
    chip('people', 'people', `Up to ${plural(s.budget, 'person', 'people')}`),
    chip('reach', 'reach', channel ? `${channel.label}, ${channel.costSen ? rm(channel.costSen) + ' each' : 'free'}` : s.channel),
    chip('prices', 'prices', FEE_PRESETS[s.preset]?.label ?? s.preset),
    chip('rank', 'rank', { blend: 'Model and largest gift', model: 'Model alone', rule: 'Largest past gift first' }[s.mode] ?? s.mode),
    s.responsePer100 != null ? chip('figures', 'figures', s.responsePer100 === 0 ? 'No gifts so far' : `${s.responsePer100} gifts per 100 asks`) : null,
    s.anywayPer100 != null ? chip('anyway', 'figures', `${s.anywayPer100} of 100 give with no ask`) : null,
    chip('typical', 'figures', `Typical gift ${rm(Math.round(typical.value * 100))}${{ set: ', set by you', file: '', default: ', a placeholder' }[typical.source]}`));
}

function drawSettingsNotes() {
  const { s, list, level: l } = seen, fileTypical = s.typicalGift > 0 ? fileMedianGift(list) : 0;
  fill($('#settings-note'),
    Object.values(problems).map((text) => h('div', { class: 'note bad', role: 'alert' }, text, ' Making appeals is paused until this is corrected or cleared.')),
    l.source === 'own' && l.asks != null ? h('div', { class: 'note info', id: 'level-note' },
      l.per100 === 0 ? `You said nobody gave${l.assumedAsks ? `. With no number of asks, the app reads that as 0 gifts of ${LEVEL_MIN_ASKS} asks` : ` out of ${l.asks.toLocaleString('en')} asks`}. ` : `${l.per100} gifts per 100 asks, from ${l.asks.toLocaleString('en')} asks. `,
      `A sample of that size cannot settle the question, so half a gift is added: the list counts ${per100(l.used)} gifts per 100 asks. `,
      `The 95% interval for your own figure is ${per100(l.lo)} to ${per100(l.hi)} per 100. The model’s own level for this file is ${per100(l.mean)}.`) : null,
    fileTypical > 0 && (s.typicalGift > 5 * fileTypical || s.typicalGift < fileTypical / 5)
      ? h('div', { class: 'note warn' }, `The median gift in this file is ${rm(Math.round(fileTypical * 100))}. With a typical gift of ${rm(Math.round(s.typicalGift * 100))} the model reads every donor as ${s.typicalGift > fileTypical ? 'a very small' : 'a very large'} giver. Clear the field to use the file’s own figure.`) : null,
    s.responsePer100 > 20 ? h('div', { class: 'note warn' }, `${s.responsePer100} gifts per 100 asks is far above anything in the test data (2 to 7 per 100). The money figures assume it is true.`) : null);
}

function drawNotes() {
  const { list, asked, hasModel, mode, s, linked } = seen, notes = [];
  if (list.length) {
    if (modelError) notes.push(h('div', { class: 'note warn', role: 'status' }, 'The model could not be loaded, so the list is ranked by the hand rule (largest past gift first). ', h('button', { class: 'link', onclick: init }, 'Try again')));
    if (mode === 'rule' && !modelError) notes.push(h('div', { class: 'note info' }, 'Ranked by the hand rule: largest past gift first. ',
      hasModel ? 'The model’s estimates are still shown, and still decide who is not worth a paid message.' : 'No expected amounts are shown because the rule does not estimate them.'));
    if (mode === 'model') notes.push(h('div', { class: 'note warn' }, 'Ranked by the model alone. On the donors of a second organisation this order raised clearly less at the top of the list than the hand rule did; the two together did not. ', h('a', { href: 'about.html#second' }, 'See the test')));
    if (seen.paused) notes.push(h('div', { class: 'note bad', id: 'paused-note', role: 'alert' }, h('strong', {}, 'One of your answers cannot be used. '), Object.values(problems).join(' '),
      ' The list below still rests on the last answers that could be used, so no appeal can be made from it until this is corrected. ', h('button', { class: 'link', onclick: () => openQuestion(problems.budget ? 'people' : 'figures') }, 'Go to the question')));
    const costly = seen.plan.filter((r) => r.decision === 'not_worth_it' && !r.addsTooLittle).length, little = seen.plan.filter((r) => r.addsTooLittle).length, channel = CHANNELS[s.channel];
    if (hasModel && channel?.costSen && costly && !little && !asked.length) notes.push(h('div', { class: 'note warn', id: 'nobody-note' },
      h('strong', {}, `Nobody is worth a ${channel.short} message at this level. `),
      `${seen.level.source === 'own' ? `At ${per100(seen.level.used)} gifts per 100 asks` : 'At this level'}, each of the ${plural(costly, 'person', 'people')} who could be contacted is expected to give less than the ${rm(channel.costSen)} one message costs. So the list is empty: that is the answer, not an error. `,
      h('button', { class: 'link', id: 'use-email', onclick: () => save({ channel: 'email' }) }, 'Ask by email, which is free')));
    if (little && channel?.costSen) notes.push(h('div', { class: 'note ' + (asked.length ? 'info' : 'warn'), id: 'added-note' },
      h('strong', {}, asked.length ? `${plural(little, 'person is', 'people are')} left out because a ${channel.short} message would not add enough. ` : `No ${channel.short} message is expected to add more than it costs. `),
      `By your figure, ${s.anywayPer100} of 100 such donors give in a month with no ask. For ${asked.length ? (little === 1 ? 'this person' : 'these people') : `all ${(little + costly).toLocaleString('en')} who could be contacted`}, what a message at ${rm(channel.costSen)} is expected to add on top of that is less than the message costs. `,
      asked.length ? null : 'So the list is empty: that is the answer, not an error. You can wait a month, or ',
      h('button', { class: 'link', id: 'email-instead', onclick: () => save({ channel: 'email' }) }, asked.length ? 'Ask by email, which is free, to include them' : 'ask by email, which is free'), '.'));
    const unsaid = donors().filter(consentUnsaid).length, rec = s.fileConsent;
    if (unsaid && rec) notes.push(h('div', { class: 'note info', id: 'consent-note' },
      `${rec.by} recorded on ${dayTime(rec.at)} that the ${plural(unsaid, 'donor')} whose row says nothing about consent agreed to be contacted: “${rec.basis}”. The app cannot check this. It is written into every message file made from this list. `,
      h('button', { class: 'link', id: 'consent-back', onclick: takeBackConsent }, 'Take it back')));
    else if (unsaid) {
      // Whatever was typed so far is kept apart from the page, because the list is drawn again whenever the ledger changes.
      const by = h('input', { id: 'consent-by', type: 'text', maxlength: 60, placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'off', value: consentDraft.by, oninput: (e) => { consentDraft.by = e.target.value; } });
      const basis = h('select', { id: 'consent-basis', 'aria-label': 'How you know they agreed', onchange: (e) => { consentDraft.basis = e.target.value; } },
        h('option', { value: '' }, 'How do you know they agreed?'), CONSENT_BASES.map((b) => h('option', { selected: b === consentDraft.basis }, b)));
      const problem = h('span', { class: 'small', role: 'alert' });
      const go = h('button', { id: 'consent-record', type: 'button', onclick: () => {
        if (!by.value.trim() || !basis.value) return void fill(problem, 'Enter your name and choose how you know.');
        const record = { by: by.value.trim(), basis: basis.value, at: Date.now() };
        consentDraft = { by: '', basis: '' };
        save({ fileConsent: record });
      } }, 'Record it');
      notes.push(h('div', { class: 'note warn', id: 'consent-note' },
        h('p', { style: 'margin:0 0 .6rem' }, h('strong', {}, 'The gift log does not say who agreed to be contacted. '),
          `${plural(unsaid, 'donor is', 'donors are')} set aside: you can look at the list, but nobody from the file is asked. Load the file again with a “consent” column, or record here, under your name, that everyone in it agreed.`),
        h('div', { class: 'row' }, by, basis, go, problem)));
    }
    const last = store.get('lastExport', null);
    if (last) {
      const byId = new Map(seen.plan.map((r) => [r.id, r]));
      const gone = last.ids.filter((id) => { const r = byId.get(id); return !r || r.decision === 'opted_out' || r.decision === 'no_consent' || !seen.askOf.has(id); });
      if (gone.length) notes.push(h('div', { class: 'note bad', id: 'stale-export', role: 'alert' }, h('strong', {}, 'Do not send from the message file you downloaded earlier. '),
        `The file made on ${dayTime(last.at)} has ${plural(gone.length, 'row')} for ${gone.length === 1 ? 'somebody' : 'people'} who must not be contacted now: they asked not to be, the record of their consent changed, or their link was taken back or has run out after ${APPEAL_DAYS} days. Their links no longer take a gift. `,
        seen.toSend.length ? h('button', { class: 'link', id: 'export-again', onclick: downloadMessages }, 'Download the current file') : h('button', { class: 'link', id: 'export-forget', onclick: () => { store.set('lastExport', null); render(); } }, 'I have deleted it')));
    }
    if (list.some((d) => !d.synthetic && d.name && seen.sharedNames.has(nameKey(d.name)))) notes.push(h('div', { class: 'note info', id: 'same-names' }, `${plural(seen.sharedNames.size, 'name is', 'names are')} carried by more than one donor ID. They are kept apart by ID, which is shown beside the name, and each is asked once at most.`));
    if (list.some((d) => d.synthetic) && list.every((d) => d.synthetic || d.manual) && store.get('demo-loaded', null) !== today()) notes.push(h('div', { class: 'note info', id: 'old-demo' },
      `These made-up donors were loaded ${store.get('demo-loaded', null) ? `on ${new Date(store.get('demo-loaded') + 'T12:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'on an earlier day'}. Their gifts grow older every day, so the figures here drift away from those in our pictures and film. `,
      h('button', { class: 'link', id: 'fresh-demo', onclick: () => loadDemo() }, 'Load fresh demo donors'), ' Donors you typed in and links you made stay.'));
    if (linked.length >= s.budget && s.budget && seen.plan.some((r) => r.decision === 'over_budget')) notes.push(h('div', { class: 'note info', id: 'places-used' }, linked.length > s.budget ? `${plural(linked.length, 'link is', 'links are')} out, more than the ${plural(s.budget, 'place')} you set. ` : `All ${plural(s.budget, 'place')} of this month are used. `,
      `A place does not come free when somebody answers, so that you never ask more people than you planned. It does when a link is taken back, and ${APPEAL_DAYS} days after the link was made.`));
    const dupes = findDuplicateDonors(list);
    if (dupes.length) notes.push(h('div', { class: 'note warn' }, `${dupes.length} donor${dupes.length > 1 ? 's look' : ' looks'} like a repeat of another row (same name and gifts), for example ${dupes[0].join(' and ')}. Check before asking twice.`));
  }
  redraw($('#notes'), list.length ? changePanel() : null, notes);
}

const CONSENT_BASES = ['They ticked a box when they gave', 'They signed up for our updates', 'They agreed in writing or by message', 'Another record we hold'];
let consentDraft = { by: '', basis: '' };
const dayTime = (at) => new Date(at).toLocaleString('en-MY', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Taking the record back also takes back the links that rested on it, where the donor has not used them: an old message file then leads nowhere. */
async function takeBackConsent() {
  const rested = new Set(donors().filter(consentUnsaid).map((d) => d.id)), ids = appeals().filter((a) => rested.has(a.donorId)).map((a) => a.appealId);
  save({ fileConsent: null });
  if (!ids.length) return;
  try {
    const n = await withdrawAppeals(ids);
    render();
    fill(bulkStatus, h('div', { class: 'note info' }, `Took back ${plural(n, 'link')} made for people in this file.` + (n < ids.length ? ` ${plural(ids.length - n, 'link was', 'links were')} already used by a donor and ${ids.length - n === 1 ? 'stays' : 'stay'} on the ledger.` : '')));
  } catch (err) { fail(err); }
}

/** Draws a box again and leaves the keyboard's place, and how far each row was moved, as they were. */
function redraw(box, ...content) {
  const focus = box.contains(document.activeElement) ? document.activeElement.id : '', moved = [...box.querySelectorAll('.track')].map((t) => [t.id, t.scrollLeft]);
  fill(box, ...content);
  for (const t of box.querySelectorAll('.track')) shelf(t, t.nextElementSibling);
  for (const [id, x] of moved) if (x) document.getElementById(id)?.scrollTo({ left: x });
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
function pickTab(name) {
  tab = name; cardsShown = MORE_CARDS; rowsShown = FIRST_ROWS;
  if (query) query = $('#find').value = '';
  drawPeople(true);
  const bar = $('#finder').getBoundingClientRect();
  if (bar.top < 0 || bar.top > innerHeight * 0.6) $('#finder').scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
}
function pickView(name) { store.set('view', name); cardsShown = MORE_CARDS; rowsShown = FIRST_ROWS; drawPeople(true); }

/** The amounts to suggest to one donor for one bill: their own, but none above what the bill still needs. */
const askFor = (r, bill) => (r.ladder && bill?.leftSen > 0 ? fitLadder(r.ladder, bill.leftSen, preset()).ladder : r.ladder);
const ladderNow = (r) => seen.askOf.get(r.id)?.ladder ?? askFor(r, seen.billOf.get(r.id));
const card = ([r, place]) => donorCard(r, { place, bill: seen.billOf.get(r.id), appeal: seen.askOf.get(r.id), state: seen.stands.get(r.id), ladder: ladderNow(r), showId: !!r.name && seen.sharedNames.has(nameKey(r.name)), marked: r.id === highlightId, onWhy: showDetail, onAppeal: createAppeal });
const bulk = h('div', { id: 'bulk' }), bulkStatus = h('div', { id: 'bulk-status', role: 'status' });

/** The people themselves: as cards in groups, as cards that match a filter or a name, or as one table. `fresh` lets new cards arrive with a small movement. */
function drawPeople(fresh = false) {
  const { plan, list, askOf, toSend } = seen, view = store.get('view', 'cards'), box = $('#plan'), of = { all: plan.length, ask: 0, asked: 0, later: 0, leave: 0 };
  $('#finder').hidden = !list.length;
  if (!list.length) return void redraw(box, h('div', { class: 'empty' }, h('h3', {}, 'No donors yet'), h('p', {}, 'Load the demo file, upload a CSV, or add one donor by hand.'), h('button', { class: 'primary', onclick: () => openQuestion('log') }, 'Go to the gift log')));
  for (const r of plan) of[groupOf(r)] += 1;
  if (!of[tab]) tab = 'all';
  redraw($('#tabs'), TABS.filter(([id]) => of[id]).map(([id, words]) => h('button', { type: 'button', id: 'tab-' + id, 'aria-pressed': String(id === tab && !query), onclick: () => pickTab(id) }, words, ' ', h('span', {}, of[id].toLocaleString('en')))));
  redraw($('#views'), switcher('How to show them', [['cards', 'Cards', 'cards'], ['table', 'Table', 'rows']], view, pickView));

  let n = 0;
  const places = plan.map((r) => [r, askOf.has(r.id) ? null : ++n]), q = query.toLocaleLowerCase('en');
  const found = q ? places.filter(([r]) => String(r.name ?? '').toLocaleLowerCase('en').includes(q) || String(r.id).toLocaleLowerCase('en').includes(q)) : tab === 'all' ? places : places.filter(([r]) => groupOf(r) === tab);
  const said = q ? h('div', { class: 'group-head' }, h('h3', { id: 'found' }, found.length ? `${plural(found.length, 'donor matches', 'donors match')} “${query}”` : `Nobody matches “${query}”`), h('p', {}, found.length ? null : 'Try a part of the name, or the donor’s ID.')) : null;
  const withBulk = !q && (tab === 'all' || tab === 'ask' || tab === 'asked') ? [bulk, bulkStatus] : null;
  if (view === 'table') return void redraw(box, said, withBulk, found.length ? table(found, !q && tab === 'all') : null);
  if (q || tab !== 'all') {
    if (tab === 'leave' && !q) return void redraw(box, leaveAlone(found, cardsShown));
    const shown = found.slice(0, cardsShown);
    return void redraw(box, said, withBulk, h('ul', { class: 'people grid' + (fresh ? ' fresh' : ''), id: 'found-cards' }, shown.map(card)), moreCards(found.length));
  }

  const part = (name) => found.filter(([r]) => groupOf(r) === name), ask = part('ask'), first = ask.slice(0, 3), then = ask.slice(3), asked = part('asked'), later = part('later'), leave = part('leave');
  const gave = [...askOf.values()].filter((a) => a.giftSen > 0);
  redraw(box,
    first.length ? rowOf('first', `Ask ${COUNT[first.length]} first`, 'The picture is the animal their gift would help.', first, { top: true }) : null,
    bulk, bulkStatus,
    asked.length ? rowOf('asked', 'People with a link', [toSend.length ? `${plural(toSend.length, 'link is', 'links are')} not marked as sent. ` : null, `${gave.length} of ${plural(asked.length, 'person', 'people')} gave through their link${gave.length ? `, ${rm(gave.reduce((t, a) => t + a.giftSen, 0))} in all` : ''}. Nobody is reminded.`], asked) : null,
    then.length ? rowOf('ask', 'Then these', 'Best prospects first. Each month’s money comes mostly from the top of the list.', then) : null,
    later.length ? rowOf('later', 'Worth asking later', 'Next in line if you can write to more people, or when next month comes.', later) : null,
    leave.length ? leaveAlone(leave, IN_ROW) : null);
}
/** A titled row of cards that scrolls sideways, with a last card that shows the whole group. */
function rowOf(name, title, words, people, { top = false } = {}) {
  const shown = people.slice(0, IN_ROW), marked = people.slice(IN_ROW).find(([r]) => r.id === highlightId);
  if (marked) shown.push(marked);
  return h('section', { class: 'group', 'aria-labelledby': 'g-' + name }, h('div', { class: 'group-head' }, h('h3', { id: 'g-' + name }, title), h('p', {}, words)),
    h('ul', { class: 'track people' + (top ? ' top' : ''), id: 'row-of-' + name }, shown.map(card),
      people.length > shown.length ? h('li', {}, h('button', { class: 'see-all', type: 'button', onclick: () => pickTab(name) }, `See all ${seen.plan.filter((r) => groupOf(r) === name).length.toLocaleString('en')}`)) : null),
    h('div', { class: 'shelf-nav', hidden: true }, h('button', { class: 'round back', type: 'button', id: `back-${name}`, 'aria-label': `${title}: back` }), h('button', { class: 'round', type: 'button', id: `on-${name}`, 'aria-label': `${title}: more` })));
}
/** Everybody who is better left alone this month, by reason. They are names, not cards: there is nothing to do about them. */
function leaveAlone(people, most) {
  const line = { too_recent: lastGift, long_lapsed: lastGift };
  return h('section', { class: 'group', id: 'leave', 'aria-labelledby': 'g-leave' }, h('div', { class: 'group-head' }, h('h3', { id: 'g-leave' }, 'Leave alone'), h('p', {}, 'Fixed rules, not the model, keep these people off the list.')),
    h('div', { class: 'leave' }, LEAVE.map(([why, words]) => {
      const rows = people.filter(([r]) => r.decision === why), left = rows.length - most;
      return rows.length ? h('div', { class: 'why-' + why }, h('h4', {}, words, h('span', {}, `\u00a0·\u00a0${rows.length.toLocaleString('en')}`)), h('ul', { class: 'names' }, rows.slice(0, most).map(([r]) => donorName(r, showDetail, line[why]?.(r))),
        left > 0 ? h('li', {}, h('button', { class: 'person more', type: 'button', onclick: () => { if (tab !== 'leave') pickTab('leave'); else { cardsShown += 200; drawPeople(); } } }, `and ${plural(left, 'other')}`)) : null)) : null;
    })));
}
const moreCards = (all) => (all > cardsShown ? h('p', { class: 'more-line' }, h('button', { id: 'more-cards', type: 'button', onclick: () => { cardsShown += 2 * MORE_CARDS; drawPeople(); } }, `Show ${Math.min(all - cardsShown, 2 * MORE_CARDS)} more of ${all.toLocaleString('en')}`)) : null);

/** The same people as one table. For the whole file it opens on the people to ask and a few after them; a line under it says why the others are not asked. */
function table(people, whole) {
  const { todo, askOf, stands, hasModel, list } = seen;
  // Under the top of the list stands everyone an appeal was made for, wherever they rank now.
  const top = whole ? Math.max(rowsShown, Math.min(todo.length + NEXT_FEW, ASKS_SHOWN)) : Math.max(rowsShown, ASKS_SHOWN);
  let kept = 0;
  const rows = people.filter(([r], i) => i < top || (whole && askOf.has(r.id) && ++kept <= ASKS_SHOWN));
  const synthetic = list.some((d) => d.synthetic);
  const cell = (name, label, ...content) => h('td', { class: 'c-' + name + (/chance|expected|last|largest|months|ask|^n$/.test(name) ? ' num' : ''), 'data-label': label }, content);
  const ago = (r) => (r.daysAgo !== null && r.daysAgo < TOO_RECENT_DAYS ? `${r.daysAgo} d ago` : r.recency === undefined ? '–' : `${r.recency} mo ago`);
  const badge = (r) => {
    const a = askOf.get(r.id), [words, look] = a ? outcome(a, stands.get(r.id)) : [];
    return a ? h('span', { class: 'badge ' + (look === 'gave' ? 'paid' : look === 'quiet' ? 'skipped' : 'asked'), title: 'An appeal link was made for this donor.' }, words) : h('span', { class: 'badge ' + r.decision, title: r.reason }, DECISION[r.decision]);
  };
  return [h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'plan' },
    h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Donor', synthetic ? h('span', { class: 'rule-tag', title: 'Made-up people, for trying the flow' }, 'synthetic') : null), h('th', {}, 'Decision'),
      h('th', { class: 'num' }, 'Chance'), h('th', { class: 'num' }, 'Expected'), h('th', { class: 'num c-largest' }, 'Largest gift'), h('th', { class: 'num' }, 'Last gift'), h('th', { class: 'num c-months' }, 'Last gave'),
      h('th', { class: 'num' }, 'Ask for', ruleTag()), h('th', { class: 'c-rail' }, 'Pay by', ruleTag()), h('th', {}, h('span', { class: 'sr-only' }, 'Action')))),
    h('tbody', {}, rows.map(([r, place]) => h('tr', { id: 'row-' + r.id, class: r.id === highlightId ? 'highlight' : null },
      cell('n', null, place ?? h('span', { title: 'Has a link, and keeps a place until it runs out' }, '–')),
      cell('donor', null, h('div', { class: 'who' }, face(r), h('div', {}, h('button', { class: 'link', title: r.name ?? r.id, onclick: () => showDetail(r) }, r.name ?? r.id), r.name && r.name !== r.id ? h('span', { class: 'id' }, r.id) : null))),
      cell('decision', null, badge(r), hasModel && r.outsideTestedRange && r.decision === 'ask' ? h('span', { title: 'Outside the range the model was tested on' }, ' ⚠') : null),
      cell('chance', 'Chance', r.chance !== undefined ? pct(r.chance) : '–'),
      cell('expected', 'Expected', r.expectedSen !== undefined ? rm(Math.round(r.expectedSen)) : '–'),
      cell('largest', 'Largest gift', r.largestGiftSen !== undefined ? rm(r.largestGiftSen) : '–'),
      cell('last', 'Last gift', r.lastGiftSen !== undefined ? [rm(r.lastGiftSen), ' ', h('span', { class: 'when' }, ago(r))] : '–'),
      cell('months', 'Last gave', ago(r)),
      cell('ask', 'Ask for', r.ladder ? rm(ladderNow(r)[0]) : '–'),
      cell('rail', 'Pay by', r.rail ? RAIL_SHORT[r.rail.id] : '–'),
      cell('act', null, askOf.has(r.id) ? h('button', { onclick: () => createAppeal(r) }, 'See appeal') : r.decision === 'ask' ? h('button', { class: 'act', onclick: () => createAppeal(r) }, 'Create appeal') : null)))))),
  restLine(people.map(([r]) => r), rows, top)),
  h('p', { class: 'small muted', style: 'margin:0 0 2rem' }, 'Chance and expected gift come from the model. The amount to ask for, the payment method, and the rules about who is never asked (gave in the last 90 days, silent for over 3 years, opted out) are fixed rules. ', h('a', { href: 'about.html' }, 'How this was tested'))];
}
const REST = { ask: 'more to ask', over_budget: 'worth asking later', not_worth_it: 'not worth the message', long_lapsed: 'lapsed too long', too_recent: 'gave in the last 90 days', opted_out: 'asked not to be contacted', no_consent: 'said no, or never said yes', no_history: 'with no gift on file' };
/** Under a table that shows only its top: how many donors are left out, for which reasons, and a button that shows them. */
function restLine(plan, rows, top) {
  const inView = new Set(rows.map(([r]) => r.id)), rest = plan.slice(top).filter((r) => !inView.has(r.id));
  if (!rest.length) return null;
  const why = new Map();
  for (const r of rest) why.set(r.decision, (why.get(r.decision) ?? 0) + 1);
  const all = rest.length <= MORE_ROWS;
  return h('div', { class: 'rest', id: 'rest' },
    h('p', {}, h('strong', {}, `${plural(rest.length, 'more donor', 'more donors')}, best first. `), [...why].flatMap(([d, n]) => [h('span', { class: 'tally ' + d }, h('b', {}, n.toLocaleString('en')), ' ' + REST[d]), ' '])),
    h('button', { id: 'show-rest', onclick: () => {
      rowsShown = top + MORE_ROWS; drawPeople();
      document.querySelectorAll('table.plan tbody tr')[top]?.querySelector('button')?.focus({ preventScroll: true });   // the button is gone: a keyboard goes on from the first donor it revealed
    } }, all ? `Show all ${plan.length.toLocaleString('en')} donors` : `Show ${MORE_ROWS} more`));
}
/** People whose scores deserve a second look: the tests say less about them. */
function carePanel(asked) {
  const outside = asked.filter((r) => r.outsideTestedRange), above = asked.filter((r) => r.aboveTestedAmounts);
  if (!seen.hasModel || (!outside.length && !above.length)) return null;
  return h('div', { class: 'card', id: 'take-care' }, h('h3', {}, 'Scores to take with care'),
    outside.length ? [h('p', {}, `${plural(outside.length, 'person', 'people')} to ask last gave under 4 or over 27 months ago. The model was only tested on donors in between.`), nameList(outside, 4)] : null,
    above.length ? [h('p', outside.length ? { style: 'margin-top:1rem' } : {}, `${plural(above.length, 'person', 'people')} to ask ${above.length === 1 ? 'has' : 'have'} given more than ${rm(above[0].amountCapSen)} in one gift. The model was fitted on smaller gifts and counts anything larger as that, so it understates what they may give.`), nameList(above, 4)] : null);
}
function drawChecks() {
  const { asked, todo, list, opts, mode, plan, states } = seen;
  redraw($('#checks'), list.length ? [rulePanel(todo, list, opts, mode), carePanel(asked), selfCheck(plan, states)] : null);
}
/** What this group's own recorded asks say about the model: first the level of response, then the ranking. */
function selfCheck(plan, states) {
  // An appeal is counted once its 30 days are over, and not before, whatever has happened to it. Counting the gifts of
  // the first days while the people who have not answered yet are left out would make the response look many times
  // higher than it is: 100 early gifts from 2,000 asks are 5 in 100, not 100 in 100.
  // A link that was never marked as sent says nothing about how people answer a message, so it is left out as well.
  const over = states.filter((a) => a.expired), closed = over.filter((a) => a.messagedAt), unsent = over.filter((a) => !a.messagedAt), running = states.filter((a) => !a.expired);
  const level = responseLevel(closed.filter((a) => a.modelChance != null).map((a) => ({ modelChance: a.modelChance, gave: a.giftSen > 0 })));
  // Only appeals made under the ranking now in use: scores from different rankings cannot be compared with each other.
  // `modelScore` is the field appeals saved by an earlier version carry; they were ranked by the model alone.
  const mode = plan[0]?.mode;
  const scoreOf = (a) => ((a.rankMode ?? (a.modelScore != null ? 'model' : null)) === mode ? a.rankScore ?? a.modelScore ?? null : null);
  const rank = modelBeatsRule(closed.filter((a) => scoreOf(a) != null).map((a) => ({ modelScore: scoreOf(a), ruleScore: a.ruleScore, gift: a.giftSen })));
  const mean = plan[0]?.meanModelChance;

  const gifts = (list) => list.filter((a) => a.giftSen > 0).length;
  const levelLine = [`${plural(states.length, 'appeal')} made in this browser. `,
    closed.length ? `${plural(closed.length, 'link was', 'links were')} sent and ${closed.length === 1 ? 'has' : 'have'} run ${closed.length === 1 ? 'its' : 'their'} ${APPEAL_DAYS} days: ${plural(gifts(closed), 'gift')}. ` : null,
    running.length ? h('span', { id: 'still-running' }, `${plural(running.length, 'is', 'are')} still within ${running.length === 1 ? 'its' : 'their'} ${APPEAL_DAYS} days, with ${plural(gifts(running), 'gift')} so far. ${running.length === 1 ? 'It is' : 'They are'} not counted yet, in either direction: the first days’ gifts alone would make the response look far higher than it is. `) : null,
    unsent.length ? h('span', { id: 'never-sent' }, `${plural(unsent.length, 'finished link was', 'finished links were')} never marked as sent, with ${plural(gifts(unsent), 'gift')}, and ${unsent.length === 1 ? 'is' : 'are'} left out. `, h('button', { class: 'link', id: 'were-sent', onclick: () => { markSent(unsent.map((a) => a.appealId)); render(); } }, unsent.length === 1 ? 'It was sent' : 'They were sent'), '. ') : null];
  if (level.asks >= level.minAsks && mean) {
    const per100 = Math.max(0.01, Math.min(100, Math.round(1000 * level.smoothed * mean) / 10));
    levelLine.push(` Of ${plural(level.asks, 'finished appeal')}, ${pct(level.rate)} brought a gift (95% interval ${pct(level.lo)} to ${pct(level.hi)}); the model expected ${level.expected.toFixed(1)} gifts and ${level.gifts} came. `,
      'The people asked first are the likeliest to give, so for the whole file that is about ',
      h('button', { class: 'link', onclick: () => { $('#response').value = per100; $('#response-asks').value = ''; delete problems.response; save({ responsePer100: per100, responseAsks: null }); } }, `${per100} gifts per 100 asks: use this figure`), '.');
  } else {
    levelLine.push(` After ${level.minAsks} finished appeals the app offers to set “Gifts per 100 asks” from your own results.`);
  }

  const money = (sen) => rm(Math.round(sen));
  const rankLine = mode === 'rule' ? 'Ranking check: the list is ranked by the hand rule itself, so there is nothing to compare it with.'
    : rank.verdict === 'not_enough_data'
    ? `Ranking check: compares the ranking in use with the hand rule on your own results once ${rank.needed.toLocaleString('en')} appeals have finished. With fewer, gifts are too rare to tell two rankings apart. Even then it can catch a ranking that does harm more easily than confirm one that helps, and it learns little if only the top of the list was ever asked. This check is for a platform-sized file.`
    : rank.verdict === 'model_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the top fifth under the ranking in use brought in ${money(rank.diff)} more per ask than the hand rule’s top fifth (95% interval ${money(rank.lo)} to ${money(rank.hi)}). Keep it.`
    : rank.verdict === 'rule_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the hand rule’s top fifth brought in ${money(-rank.diff)} more per ask than the ranking in use (95% interval ${money(-rank.hi)} to ${money(-rank.lo)}). Under “Who should come first?”, choose the largest past gift.`
    : `Ranking check on ${plural(rank.asks, 'ask')}: no clear difference between the ranking in use and the hand rule (95% interval ${money(rank.lo)} to ${money(rank.hi)} per ask).`;
  return h('div', { id: 'self-check', class: 'card' }, h('h3', {}, 'Checks on your own results'),
    h('p', {}, levelLine), h('p', { class: rank.verdict === 'rule_ahead' ? 'note warn' : null }, rankLine));
}

function showDetail(r) {
  const f = r.features, scored = r.chance !== undefined;
  fill($('#detail'),
    h('div', { class: 'detail-head' }, face(r), h('h2', { id: 'dt-title' }, r.name ?? r.id)),
    h('p', {}, h('span', { class: 'badge ' + r.decision }, DECISION[r.decision]), ' ', r.reason),
    f ? h('dl', { class: 'why' },
      [...(scored ? [['Chance of a gift if asked now', pct(r.chance)], ['Gift size if they give', rm(Math.round(r.sizeSen))], ['Expected gift (chance × size)', rm(Math.round(r.expectedSen))],
        ['After fees and message cost', rm(Math.round(r.netSen))]] : []),
      ['Gifts up to today', r.nGifts], ['Given up to today', rm(r.totalSen)], ['Last gift', rm(r.lastGiftSen)],
      ['Largest gift', rm(r.largestGiftSen)], ['Last gave', `${monthName(r.lastMonth)}${r.daysAgo !== null ? ` (${plural(r.daysAgo, 'day')} ago)` : ''}`], ['First gave', monthName(r.firstMonth)]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null,
    f ? h('p', { class: 'small muted', id: 'model-read' }, `What the model read: ${plural(f.n_gifts, 'gift')}, ${rm(Math.round(f.total * 100))} in all, up to the end of ${monthName(todayMonth() - 1)}. It never reads the month that is running, as in the tests. `,
      `It takes the largest gift of a donor’s latest month as their last one: ${rm(Math.round(f.last * 100))}.`) : null,
    r.ladder ? h('p', {}, 'Suggested amounts: ', r.ladder.map(rm).join(', '), '. ', ruleTag(), h('br'), 'Cheapest way to pay ', rm(r.ladder[0]), ': ', r.rail.name, ' (fee ', rm(r.rail.feeSen), ', ', pct(r.rail.feeShare), '). ',
      r.rail.options.filter((o) => o.id !== r.rail.id).map((o) => `${o.name} would cost ${rm(o.feeSen)}`).join('; '), '.') : null,
    scored && r.responseScale !== 1 && f ? h('p', { class: 'small muted' }, `The chance is the model’s ${pct(r.modelChance)} rescaled to your own results: ${levelWords().replace(/^(at|counted as) /, '')}.`) : null,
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
const draftAppeal = (r, bill) => ({ appealId: randomId('ap'), donorId: r.id, donorName: r.name, billId: bill.id, ladder: askFor(r, bill), rankMode: r.mode, rankScore: r.mode === 'rule' ? null : r.rank, modelChance: r.modelChance ?? null, ruleScore: r.ruleScore,
  lastGiftSen: r.lastGiftSen, lastMonth: r.lastMonth });

/** Makes one signed link, or throws with the reason the limits gave. */
async function makeAppeal(r, bill) {
  const [made] = await makeAppeals([draftAppeal(r, bill)]);
  if (made.error) throw new Error(made.error);
  keepAppeals([made.appeal]);
  return made.appeal;
}

/** Everything that leaves this browser when links are made, said before they are. `who` is one donor, or nothing for several. */
function sharedWords(who) {
  const number = who ? outsideIds([])(who.id) : null, plain = who && /^[\w#-]{1,12}$/.test(who.id) && number === who.id, name = who ? greetingName(who.name) : '';
  const id = !who ? 'a donor number' : plain ? `the donor number ${who.id}` : 'a random number in place of the donor’s ID, which stays in this browser';
  const last = who ? `their last gift (${rm(who.lastGiftSen)} in ${monthName(who.lastMonth)})` : 'the last gift';
  return h('p', { class: 'small muted', id: 'what-is-sent' }, serverMode
    ? `What is sent to the demo’s server${who ? '' : ' for each person'}: ${id}, ${who ? (name ? `the name to greet them by (${name})` : 'no name') : 'the name to greet them by'}, ${last}, the bill, the suggested amounts and which price list applies. The server signs this and keeps only the number and the bill; the name and the last gift travel inside the link. The gift log itself stays in this browser.`
    : `Nothing is sent anywhere: the link is made in this browser. It carries ${id}, the bill and the suggested amounts.`);
}
/** Why a link is not to be sent, for each state of `standing` but 'ready'. */
const CLOSED_WORDS = {
  sent: ['Its message is marked as sent. ', 'This person is waiting to answer, and nobody is reminded.'],
  gave: ['This person gave. ', 'The request is closed. Thank them: nobody is asked again within 90 days of a gift.'],
  skipped: ['This person said “not this time”. ', 'The request is closed, and they are not reminded about it.'],
  left: ['This person asked not to be contacted again. ', 'The request is closed. Please do not write to them.'],
  covered: ['The bill of this link needs no more money. ', 'So its message is not to be sent. Take the link back to make one for another bill.'],
  off: ['This person is no longer among the people to ask. ', 'So this message is not to be sent.'],
};

/** The request to one donor: makes its link, shows what to send while it may be sent, and after that only what became of it. */
function createAppeal(donor) {
  const box = $('#detail'), out = h('div', {});
  let shown;
  const draw = (focus) => {
    shown = seen.stands.get(donor.id);
    const r = seen.plan.find((x) => x.id === donor.id) ?? donor, a = seen.askOf.get(r.id), who = r.name ?? r.id;
    fill(out);
    fill(box, h('div', { class: 'detail-head' }, face(r), h('h2', { id: 'dt-title', tabindex: -1 }, 'Appeal for ' + who)), a ? made(r, a) : choose(r), out,
      h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:.8rem' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
    if (focus) $('#dt-title').focus({ preventScroll: true });
  };
  const failed = (err) => fill(out, h('div', { class: 'note bad', role: 'alert' }, err.message));

  /** Before there is a link: which bill, what will be sent where, and the button. */
  function choose(r) {
    const before = seen.states.find((a) => a.donorId === r.id), open = seen.open;
    if (!open.length) return h('div', { class: 'note info' }, 'No verified bill needs money right now. Add one on the ', h('a', { href: 'ledger.html' }, 'Bills and ledger'), ' page, or use “Reset the demo” at the bottom of the page to start again.');
    // The bill suggested on the donor's card is chosen already; another one is one click away.
    let chosen = (seen.billOf.get(r.id) ?? open[0]).id;
    const pick = h('div', { class: 'answers', id: 'bill-pick', role: 'radiogroup', 'aria-labelledby': 'bill-pick-words' });
    answers(pick, 'bill', open.map((b) => [b.id, `${b.animal}: ${b.need}`, `${rm(b.leftSen)} still needed`, h('img', { class: b.photo ? null : 'art', src: b.photo ?? b.art, alt: '', width: 80, height: 80 })]), chosen, (v) => { chosen = v; });
    const may = r.decision === 'ask' && !seen.paused;
    const make = h('button', { class: 'primary', disabled: !may, onclick: async () => {
      make.disabled = true;
      try { await makeAppeal(r, open.find((b) => b.id === chosen)); render(); draw(true); } catch (err) { failed(err); make.disabled = false; }
    } }, 'Create link');
    return [before ? h('p', { class: 'small muted', id: 'asked-before', style: 'margin:0 0 .6rem' }, `Asked before, on ${new Date(before.createdAt).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' })}: ${before.giftSen ? 'gave ' + rm(before.giftSen) : before.skipped ? 'said not this time' : 'no gift'}. That link has run out, so a new one can be made.`) : null,
      h('p', { id: 'bill-pick-words', style: 'margin:0 0 .5rem' }, h('strong', {}, 'Which bill should this gift go to?')), pick,
      h('p', { class: 'small muted' }, 'The link is signed and tied to this donor and this bill. A donor is asked at most once every 30 days. No amount above what the bill still needs is suggested.'), sharedWords(r),
      seen.paused ? h('div', { class: 'note bad', role: 'alert' }, 'One of your answers above the list cannot be used. Correct it first: no link is made from a list that rests on older answers.')
        : !may ? h('div', { class: 'note info' }, r.reason) : null, make];
  }

  /** With a link: the words to send while they may go out, and otherwise a record that can only be read. */
  function made(r, a) {
    const url = appealUrl(a), bill = allBills().find((b) => b.id === a.billId), state = seen.stands.get(r.id), ready = state === 'ready';
    const steps = [['Link made', dayTime(a.createdAt)], ['Message', a.messagedAt ? `marked as sent ${dayTime(a.messagedAt)}` : 'not marked as sent'],
      ['Answer', a.closedAt ? `${a.giftSen ? `gave ${rm(a.giftSen)}` : a.skipped ? 'not this time' : 'asked not to be contacted'}, ${dayTime(a.closedAt)}` : 'none so far']];
    const history = h('dl', { class: 'why', id: 'ask-steps' }, steps.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
    const mark = (at, words, id) => h('button', { id, type: 'button', onclick: () => { markSent([a.appealId], at); render(); draw(true); } }, words);
    const see = (words, main) => h('a', { href: url, target: '_blank', rel: 'noopener' }, h('button', { class: main ? 'primary' : null, type: 'button' }, words));
    if (!ready) return [h('div', { class: 'note info', id: 'ask-closed' }, h('strong', {}, CLOSED_WORDS[state][0]), CLOSED_WORDS[state][1]), history,
      h('div', { class: 'row', style: 'margin-top:.8rem' }, see('See the donor’s page'),
        state === 'sent' ? mark(null, 'It was not sent after all', 'not-sent') : null,
        state === 'covered' ? h('button', { type: 'button', id: 'renew-one', disabled: seen.paused, onclick: async () => { await renewLinks([a.appealId]); draw(true); } }, 'Take the link back') : null)];
    const text = bill ? messageFor({ ...r, lastGiftSen: a.lastGiftSen ?? r.lastGiftSen, lastMonth: a.lastMonth ?? r.lastMonth }, bill, url) : url;
    const copy = (what, label) => h('button', { type: 'button', onclick: (e) => navigator.clipboard?.writeText(what).then(() => { e.target.textContent = 'Copied'; }, () => {}) }, label);
    if (seen.paused) return [h('div', { class: 'note bad', role: 'alert' }, 'One of your answers above the list cannot be used. Correct it first: until then no message goes out from this list.'), history];
    return [h('div', { class: 'note ok' }, 'Appeal link ready. This is what you would send by ', CHANNELS[settings().channel].short, '. The demo sends nothing itself.'),
      h('p', { class: 'small', id: 'ask-words', style: 'margin:.5rem 0 0' }, `Suggested amount: ${rm(a.ladder[0])}`, bill && r.ladder && a.ladder[0] < r.ladder[0] ? `, the gift that covers the rest of ${bill.animal}’s bill after the provider’s fee. This donor’s last gift was larger than what the bill still needs.` : '.',
        ` Anything a donor gives above the bill is held for ${bill?.rescuer ?? 'the same rescuer'}’s next checked bill, and their page says so before they pay.`),
      h('div', { class: 'linkbox mono', tabindex: 0, role: 'group', 'aria-label': 'The link' }, url),
      h('p', { class: 'small muted', style: 'margin:.4rem 0 0' }, serverMode ? 'The link works on any device. Open it on a phone, and this page shows the gift within a few seconds.'
        : 'Open it in this browser: in browser-only mode a gift made on another device stays on that device.'),
      h('p', { class: 'small muted', style: 'margin:.6rem 0 .2rem' }, 'Message to go with it:'),
      h('div', { class: 'msgbox' }, text),
      h('div', { class: 'row', style: 'margin:.6rem 0 1rem' }, see('Open as the donor', true), copy(url, 'Copy link'), copy(text, 'Copy message'), mark(Date.now(), 'I have sent it', 'mark-sent')), history];
  }
  try {
    draw();
    $('#detail-dialog').showModal();
    // An answer can come in while the words to send are on screen, also right after the link was made. They are then taken away at once.
    onAnswer = () => { if (shown && seen.stands.get(donor.id) !== shown) draw(); };
  } catch (err) { fail(err); }
}
let onAnswer = null;
$('#detail-dialog').addEventListener('close', () => { onAnswer = null; render(); });

/** How a month's asks would be shared among the open bills, counting the open asks each bill already has. The rule is `shareAsks`. */
function shareOut(todo, waiting, askOf, open) {
  const already = {};
  // `waiting` are the links that can still bring money: to be sent, or sent and not answered.
  for (const r of waiting) { const a = askOf.get(r.id); already[a.billId] = (already[a.billId] ?? 0) + Math.max(1, r.expectedSen ?? r.ladder[0] * 0.05); }
  return shareAsks(todo, open, already);
}
/** “11 for Oyen, 7 for Milo and 3 for Kopi”, in the order of the bills given. */
function splitWords(pairs, open) {
  const n = new Map();
  for (const [, bill] of pairs) n.set(bill.id, (n.get(bill.id) ?? 0) + 1);
  const parts = open.filter((b) => n.has(b.id)).map((b) => `${n.get(b.id)} for ${b.animal}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) || /^[=+\-@\t]/.test(t) ? `"${(/^[=+\-@\t]/.test(t) ? '\'' : '') + t.replace(/"/g, '""')}"` : t; };

/** The green bar: what is left to do for everyone on the list, with one button for all links and one for the file with the messages. */
function drawBulk() {
  const { linked, todo, toSend, sent, answered, billCovered, askOf, paused } = seen, n = (x) => x.toLocaleString('en');
  if (!todo.length && !linked.length) return void fill(bulk);
  const aside = [toSend.length ? [`${plural(toSend.length, 'link is', 'links are')} not marked as sent. `, h('button', { class: 'link', id: 'bulk-sent', disabled: paused, onclick: () => noteSent(toSend.map((r) => askOf.get(r.id).appealId)) }, toSend.length === 1 ? 'Mark it as sent' : `Mark these ${n(toSend.length)} as sent`), '.'] : null,
    sent.length ? `${plural(sent.length, 'is', 'are')} sent and waiting for an answer.` : null,
    answered.length ? `${plural(answered.length, 'person has', 'people have')} answered already and ${answered.length === 1 ? 'is' : 'are'} not in the file.` : null,
    billCovered.length ? [`${plural(billCovered.length, 'link is', 'links are')} for a bill that is covered now, so ${billCovered.length === 1 ? 'its message is' : 'their messages are'} left out. `,
      h('button', { class: 'link', id: 'bulk-renew', disabled: paused, onclick: () => renewLinks(billCovered.map((r) => askOf.get(r.id).appealId)) }, billCovered.length === 1 ? 'Take it back to make a new one' : 'Take them back to make new ones'), '.'] : null];
  redraw(bulk, h('div', { class: 'bulk' },
    h('span', { class: 'faces', 'aria-hidden': 'true' }, (todo.length ? todo : linked).slice(0, 5).map(face)),
    h('div', {}, h('strong', {}, !linked.length ? `${plural(todo.length, 'person', 'people')} to ask, one personal link each` : todo.length ? `${plural(linked.length, 'link')} made, ${n(todo.length)} still to make` : linked.length === 1 ? 'The link is made' : `All ${n(linked.length)} links are made`),
      h('p', {}, paused ? 'Paused: one of your answers cannot be used. Correct it, and these buttons work again.'
        : todo.length ? 'Each link comes with the words to send. The demo sends nothing: you send the messages yourself.'
        : toSend.length ? 'The file has one row per donor still to be written to: their link and the words to go with it. The demo sends nothing.' : 'Nobody is left to write to.'),
      aside.some(Boolean) ? h('p', { class: 'small', id: 'bulk-aside' }, aside.filter(Boolean).flatMap((x) => [x, ' '])) : null),
    h('div', { class: 'acts' }, toSend.length ? h('button', { id: 'bulk-download', class: todo.length ? null : 'sun', disabled: paused, onclick: downloadMessages }, `Download ${plural(toSend.length, 'message')} to send (CSV)`) : null,
      todo.length ? h('button', { id: 'bulk-make', class: 'sun', disabled: paused, onclick: planBulk }, `Prepare appeals for all ${n(todo.length)} people to ask`) : null)));
}
/** Only the person knows whether a message went out. What they say here is what the list, the costs and the checks on their own results go by. */
function noteSent(ids) {
  markSent(ids);
  render();
  fill(bulkStatus, h('div', { class: 'note act ok' }, h('span', {}, `Marked ${plural(ids.length, 'link')} as sent. ${ids.length === 1 ? 'It is' : 'They are'} no longer in the file or in the costs, and ${ids.length === 1 ? 'counts' : 'count'} in the checks on your own results once ${ids.length === 1 ? 'its' : 'their'} ${APPEAL_DAYS} days are over.`),
    h('button', { id: 'bulk-unsent', onclick: () => { markSent(ids, null); render(); fill(bulkStatus); } }, 'Not sent after all')));
}
/** Takes back links whose bill needs no more money, where their donor has not opened a checkout, so that new ones can be made for a bill that does. */
async function renewLinks(ids) {
  try {
    const n = await withdrawAppeals(ids);
    render();
    fill(bulkStatus, h('div', { class: 'note info', role: 'status' }, `Took back ${plural(n, 'link')}. ${n === 1 ? 'That person is' : 'Those people are'} back among the people to ask.`
      + (n < ids.length ? ` ${plural(ids.length - n, 'link was', 'links were')} already opened by a donor and ${ids.length - n === 1 ? 'stays' : 'stay'}: on that page the donor is shown the bills that still need help.` : '')));
  } catch (err) { fail(err); }
}
/**
 * The file of messages to send. It is made from the list as it stands at that moment: the server's ledger is read
 * first, so that a gift, a "not this time" or an opt-out from a minute ago is in it. A row is written only for a person
 * the plan still says to ask, whose link has no answer yet and has not run out, for a bill that still needs money.
 */
async function downloadMessages() {
  if (seen.paused) return;
  if (serverMode) {
    try { await syncLedger(); } catch (err) {
      if (!isDown(err)) return void fail(err);
      return void fill(bulkStatus, h('div', { class: 'note bad', role: 'alert' }, 'The server did not answer, so the list may be out of date: somebody may have given or opted out since. No file was made. Try again in a moment.'));
    }
    render();
    if (seen.paused) return;
  }
  const { toSend, askOf, s } = seen, bills = allBills(), onFile = new Map(donors().map((d) => [d.id, d])), now = Date.now(), rec = s.fileConsent;
  if (!toSend.length) return void fill(bulkStatus, h('div', { class: 'note info', role: 'status' }, 'Nobody is left to write to: every link is marked as sent, has its answer, or is for a bill that is covered.'));
  // Why each person may be contacted, as far as the app was told. The file says when it was made: it is out of date as soon as somebody in it opts out.
  const consentOf = (d) => (!d ? '' : d.synthetic ? 'made-up demo donor' : consentUnsaid(d) ? (rec ? `recorded for the whole file by ${rec.by} on ${dayTime(rec.at)}: ${rec.basis}` : '') : d.manual ? 'yes, entered by hand' : 'yes in the gift log');
  const rows = toSend.map((r) => {
    const a = askOf.get(r.id), bill = bills.find((b) => b.id === a.billId), url = appealUrl(a);
    return [r.id, r.name ?? '', (a.ladder[0] / 100).toFixed(2), bill?.animal ?? a.billId, url, bill ? messageFor({ ...r, lastGiftSen: a.lastGiftSen ?? r.lastGiftSen, lastMonth: a.lastMonth ?? r.lastMonth }, bill, url) : '', consentOf(onFile.get(r.id)), new Date(now).toISOString()];
  });
  store.set('lastExport', { at: now, ids: rows.map((row) => row[0]) });
  const text = [['donor_id', 'name', 'ask_for_rm', 'for', 'link', 'message', 'consent_record', 'file_made_at'], ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  saveFile(`second-gift-appeals-${today()}.csv`, text);
  const ids = toSend.map((r) => askOf.get(r.id).appealId);
  render();
  fill(bulkStatus, h('div', { class: 'note act info', id: 'after-download' }, h('span', {}, `The file has ${plural(ids.length, 'message')}. Once ${ids.length === 1 ? 'it has' : 'they have'} gone out, say so here: nobody is then written to twice, and a link that never went out is not counted as “no gift”.`),
    h('button', { id: 'downloaded-sent', onclick: () => noteSent(ids) }, ids.length === 1 ? 'Mark it as sent' : `Mark these ${ids.length.toLocaleString('en')} as sent`)));
}
/** First the plan, in words, and a second button. Links are made only from that one. */
function planBulk() {
  try {
    const { todo, toSend, sent, askOf, paused } = seen, open = openBills();
    if (paused) return;
    if (!open.length) return void fill(bulkStatus, h('div', { class: 'note info' }, 'No verified bill needs money right now.'));
    const pairs = shareOut(todo, [...toSend, ...sent], askOf, open);
    const go = h('button', { class: 'primary', id: 'bulk-confirm', onclick: async () => {
      go.disabled = true;
      try { await makeLinks(pairs, open); } catch (err) { fail(err); }
    } }, `Make the ${plural(pairs.length, 'link')}`);
    fill(bulkStatus, h('div', { class: 'note info', id: 'bulk-plan' },
      h('p', {}, h('strong', {}, `This would make ${plural(pairs.length, 'link')}: ${splitWords(pairs, open)}. `),
        `Asks are shared in proportion to what each of the ${plural(open.length, 'open bill')} still needs, best prospects first. Nothing is sent: you send the messages yourself. A person with a link is not asked again for ${APPEAL_DAYS} days.`), sharedWords(),
      h('div', { class: 'row' }, go, h('button', { onclick: () => fill(bulkStatus) }, 'Cancel'))));
    go.focus({ preventScroll: true });
    bulkStatus.scrollIntoView({ block: 'nearest' });
  } catch (err) { fail(err); }
}
async function makeLinks(pairs, open) {
  const made = [];
  let refused = '', unknown = 0, again = 0;
  (await makeAppeals(pairs.map(([r, bill]) => draftAppeal(r, bill)))).forEach((x, i) => {
    // A link found again from an earlier try is for the bill it was made for then, which may not be today's.
    if (x.appeal) { made.push([pairs[i][0], open.find((b) => b.id === x.appeal.billId) ?? pairs[i][1], x.appeal]); again += x.recovered ? 1 : 0; }
    else { refused = x.error; unknown += x.unknown ? 1 : 0; }
  });
  keepAppeals(made.map(([, , a]) => a).reverse());
  render();
  const ids = made.map(([, , a]) => a.appealId);
  const undo = h('button', { id: 'bulk-undo', onclick: async () => {
    try {
      const n = await withdrawAppeals(ids);
      render();
      fill(bulkStatus, h('div', { class: 'note info' }, `Took back ${plural(n, 'link')}. Those people can be asked again.`
        + (n < ids.length ? ` ${plural(ids.length - n, 'link was', 'links were')} already opened by a donor and ${ids.length - n === 1 ? 'stays' : 'stay'}.` : '')));
    } catch (err) { fail(err); }
  } }, `Take these ${plural(ids.length, 'link')} back`);
  fill(bulkStatus, h('div', { class: 'note act ' + (refused ? 'warn' : 'ok') }, h('span', {},
    made.length ? `Made ${plural(made.length, 'appeal link')}: ${splitWords(made, open)}. Each bill gets asks in proportion to what it still needs.` : 'No link was made.',
    again ? ` ${plural(again, 'of them was', 'of them were')} stored by the server in an earlier try and found again now.` : '',
    refused ? ` ${plural(pairs.length - made.length, 'was', 'were')} ${unknown === pairs.length - made.length ? 'not confirmed' : 'refused'}: ${refused}` : '',
    made.length ? ' Download the list to send them. Not sending them after all?' : null), made.length ? undo : null));
}

// ---------- ways into this page ----------
function openQuestion(name) {
  asking.go(name, { focus: true });
  $('#quiz').scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
}
/** Links that lead to one part of this page: from its top, from the menu and from the other pages. Says whether there was such a part. */
function goTo(hash) {
  const special = { '#example': () => location.replace('give.html#example'), '#own-log': () => openQuestion('log'), '#h-quiz': () => openQuestion('log'), '#add-donor': () => { openQuestion('log'); $('#add-donor').click(); } }[hash];
  if (special) { special(); return true; }
  const title = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
  if (!title) return false;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
  title.closest('section').scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  return true;
}
const samePage = (path) => path.replace(/index\.html$/, '') === location.pathname.replace(/index\.html$/, '');
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href*="#"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin || !samePage(a.pathname)) return;
  if (goTo(a.hash)) e.preventDefault();
});

async function init() {
  try { model = await loadModel(); modelError = null; } catch (err) { model = null; modelError = err; }
  render();
  // In server mode the gifts and answers so far come from the server; the list above does not wait for them.
  await startAdminSync();
  // Links the server stored in an earlier visit, whose answer never reached this browser, come back into the list.
  if ((await recoverAppeals()).length) render();
  if (await closeStalePledges()) render();
  // Another page led to one part of this one. The address is cleaned first, so that the Back button comes to this page and stays.
  if (location.hash) { const { hash } = location; history.replaceState(null, '', location.pathname + location.search); goTo(hash); }
}
// The people come first. What the one line above them rests on opens with a click, and stays open for whoever opened it.
$('#costs').open = store.get('costs-open', false);
$('#costs').ontoggle = (e) => store.set('costs-open', e.target.open);
setupControls();
if (store.get('donors') === undefined) loadDemo(true); else render();
init();
// A gift paid in another tab, or on another device in server mode, changes who should be asked: redraw when the ledger changes.
onLedgerChange(() => { if (!document.querySelector('dialog[open]')) render(); else if (onAnswer) { render(); onAnswer(); } });
