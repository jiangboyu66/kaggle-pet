import { frame, h, $, fill, rm, pct, store, settings, preset, todayMonth, loadModel, withLimiter, fail, ruleTag, ledger, DEMO_SECRET } from '../app.js';
import { planAsks, modelBeatsRule, responseLevel, CHANNELS, FEE_PRESETS, RAIL_SHORT } from '../core/rules.js';
import { median } from '../core/model.js';
import { parseGiftLog } from '../core/csv.js';
import { monthIndex } from '../core/features.js';
import { assessAppeal, findDuplicateDonors } from '../core/guard.js';
import { signAppeal } from '../core/appeal.js';
import { Ledger } from '../core/ledger.js';
import { randomId } from '../core/crypto.js';
import { demoDonors, DEMO_BILLS, BILL_TOTALS } from '../demo.js';

frame('index.html');
const SHOW = 150;
let model = null, modelError = null, showAll = false, highlightId = null;
const DECISION = { ask: 'Ask', over_budget: 'Next month', not_worth_it: 'Skip', too_recent: 'Thank, don\u2019t ask', no_history: 'No history' };

const donors = () => store.get('donors', []);
const appeals = () => store.get('appeals', []);
const save = (patch) => { store.set('settings', { ...settings(), ...patch }); render(); };

function typicalGift(list) {
  const s = settings();
  if (s.typicalGift > 0) return s.typicalGift;
  const today = todayMonth();
  const avgs = list.map((d) => { const g = d.gifts.filter((x) => x.month < today); return g.length ? g.reduce((t, x) => t + x.amount, 0) / g.length : NaN; });
  return median(avgs) || 30;
}

function setDonors(list, message) {
  const ok = store.set('donors', list);
  fill($('#log-status'), h('div', { class: 'note ' + (ok ? 'ok' : 'warn') }, message, ok ? null : ' This file is too large to keep after you close the page.'));
  showAll = false;
  render();
}

// ---------- controls ----------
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
  $('#budget').oninput = (e) => { const v = Math.floor(Number(e.target.value)); save({ budget: Number.isFinite(v) && v >= 0 ? Math.min(v, 100000) : 0 }); };
  $('#typical').oninput = (e) => { const v = Number(e.target.value); save({ typicalGift: v > 0 && v <= 100000 ? v : null }); };
  $('#response').oninput = (e) => { const v = Number(e.target.value); save({ responsePer100: v > 0 && v <= 100 ? v : null }); };
  $('#load-demo').onclick = () => { highlightId = null; setDonors(demoDonors(todayMonth()), 'Loaded 120 synthetic donors. They are made up, for trying the flow.'); };
  $('#clear-donors').onclick = () => { highlightId = null; setDonors([], 'Gift log cleared.'); };
  $('#upload-btn').onclick = () => $('#upload').click();
  $('#upload').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const problem = (text) => fill($('#log-status'), h('div', { class: 'note bad', role: 'alert' }, text));
    if (file.size > 30e6) return void problem('That file is larger than 30 MB. Export a smaller date range.');
    const r = parseGiftLog(await file.text().catch(() => ''), { todayMonth: todayMonth() });
    if (r.error) return void problem(`Could not read “${file.name}”. ${r.error}`);
    const skipped = r.skippedCount ? ` Skipped ${r.skippedCount.toLocaleString('en')} row${r.skippedCount === 1 ? '' : 's'} (first: line ${r.skipped[0].line}, ${r.skipped[0].why}).` : '';
    const order = r.dateOrder ? ` Dates read as ${r.dateOrder}.` : '';
    highlightId = null;
    setDonors(r.donors, `Read ${r.rows.toLocaleString('en')} gift${r.rows === 1 ? '' : 's'} from ${r.donors.length.toLocaleString('en')} donor${r.donors.length === 1 ? '' : 's'}.${order}${skipped}`);
  };
  setupDonorDialog();
}

function giftRow(date = '', amount = '') {
  return h('div', {},
    h('input', { type: 'date', 'aria-label': 'Gift date', value: date, max: new Date().toISOString().slice(0, 10) }),
    h('input', { type: 'number', 'aria-label': 'Gift amount in RM', min: '0.01', step: '0.01', inputmode: 'decimal', placeholder: 'RM', value: amount, style: 'width:7rem' }),
    h('button', { type: 'button', 'aria-label': 'Remove this gift', onclick: (e) => { if ($('#dd-rows').children.length > 1) e.target.parentElement.remove(); } }, '×'));
}

function setupDonorDialog() {
  const dlg = $('#donor-dialog');
  const monthsAgo = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 10); };
  $('#add-donor').onclick = () => {
    $('#dd-name').value = ''; fill($('#dd-error'));
    fill($('#dd-rows'), giftRow(monthsAgo(30), 100), giftRow(monthsAgo(22), 100), giftRow(monthsAgo(14), 50));
    dlg.showModal();
  };
  $('#dd-more').onclick = () => { if ($('#dd-rows').children.length < 60) $('#dd-rows').append(giftRow()); };
  $('#dd-cancel').onclick = () => dlg.close();
  $('#donor-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#dd-name').value.trim().slice(0, 80);
    const gifts = [], problems = [];
    [...$('#dd-rows').children].forEach((row, i) => {
      const [d, a] = row.querySelectorAll('input');
      if (!d.value && !a.value) return;
      const month = monthIndex(d.value), amount = Number(a.value);
      if (Number.isNaN(month)) problems.push(`Gift ${i + 1}: pick a date.`);
      else if (month > todayMonth()) problems.push(`Gift ${i + 1}: the date is in the future.`);
      else if (!(amount > 0) || amount > 1e7) problems.push(`Gift ${i + 1}: enter an amount above zero.`);
      else gifts.push({ month, amount, date: d.value });
    });
    if (!name) problems.push('Give the donor a name or ID.');
    if (!gifts.length && !problems.length) problems.push('Add at least one gift.');
    if (problems.length) return void fill($('#dd-error'), h('div', { class: 'note bad' }, problems.join(' ')));
    const id = 'M-' + randomId('').slice(1, 7);
    dlg.close();
    highlightId = id;
    const list = [{ id, name, gifts, manual: true }, ...donors()];
    store.set('donors', list);
    const { plan } = currentPlan();
    const at = plan.findIndex((r) => r.id === id), row = plan[at];
    if (at >= SHOW) showAll = true;
    const where = `Ranked ${at + 1} of ${plan.length}: ${DECISION[row.decision]}.`;
    const hint = row.decision === 'over_budget' ? ' Raise “How many people can you ask?” to include them.' : '';
    fill($('#log-status'), h('div', { class: 'note ok' }, `Added ${name}. ${where}${hint} Their row is highlighted below.`));
    render();
    document.getElementById('row-' + id)?.scrollIntoView({ block: 'center' });
  };
}

// ---------- plan ----------
function currentPlan() {
  const list = donors(), s = settings();
  const opts = {
    todayMonth: todayMonth(), typicalGift: typicalGift(list), costPerAskSen: CHANNELS[s.channel]?.costSen ?? 0, budget: s.budget, preset: preset(), mode: s.mode,
    responseRate: s.responsePer100 ? s.responsePer100 / 100 : undefined,
  };
  return { plan: planAsks(model, list, opts), opts, list };
}

function render() {
  try {
    const { plan, opts, list } = currentPlan();
    const asked = plan.filter((r) => r.decision === 'ask');
    const skipped = plan.filter((r) => r.decision === 'not_worth_it').length;
    const usingModel = plan.length > 0 && plan[0].mode !== 'rule'; // the model's estimates are in play, alone or blended
    const sum = (f) => asked.reduce((t, r) => t + (f(r) || 0), 0);
    const expected = sum((r) => r.expectedSen), fees = sum((r) => r.expectedSen * r.rail.feeShare), sendCost = asked.length * opts.costPerAskSen;
    const auto = plan[0]?.meanModelChance;
    $('#response').placeholder = auto ? `auto: ${(100 * auto).toFixed(1)}` : 'auto';
    fill($('#summary'),
      stat(list.length.toLocaleString('en'), 'donors on file'),
      stat(asked.length.toLocaleString('en'), 'to ask this month'),
      usingModel ? stat(rm(Math.round(expected)), 'expected from these asks (model estimate)') : stat('–', 'expected gifts (needs the model)'),
      usingModel ? stat(rm(Math.round(fees + sendCost)), 'payment fees and message cost') : null,
      usingModel && skipped ? stat(skipped.toLocaleString('en'), 'skipped: a message would cost more than it brings in') : null,
      stat(rm(Math.round(opts.typicalGift * 100)), settings().typicalGift ? 'typical gift (set by you)' : 'typical gift (median of this file)'));

    const box = $('#plan');
    if (!list.length) return void fill(box, h('p', { class: 'muted' }, 'No donors yet. Load the demo file, upload a CSV, or add one donor by hand.'));
    const notes = [];
    if (modelError) notes.push(h('div', { class: 'note warn', role: 'status' }, 'The model could not be loaded, so the list is ranked by the hand rule (largest past gift first). ', h('button', { class: 'link', onclick: init }, 'Try again')));
    if (list.length && !usingModel && !modelError) notes.push(h('div', { class: 'note info' }, 'Ranked by the hand rule: largest past gift first. No expected amounts are shown because the rule does not estimate them.'));
    const dupes = findDuplicateDonors(list);
    if (dupes.length) notes.push(h('div', { class: 'note warn' }, `${dupes.length} donor${dupes.length > 1 ? 's look' : ' looks'} like a repeat of another row (same name and gifts), for example ${dupes[0].join(' and ')}. Check before asking twice.`));
    const outside = asked.filter((r) => r.outsideTestedRange).length;
    if (usingModel && outside) notes.push(h('div', { class: 'note warn' }, `${outside} of the people to ask last gave under 4 or over 27 months ago. The model was only tested on donors in between, so treat their scores with care.`));

    const rows = showAll ? plan : plan.slice(0, SHOW);
    const asksOf = new Set(appeals().map((a) => a.donorId));
    const synthetic = list.some((d) => d.synthetic);
    const cell = (name, label, ...content) => h('td', { class: 'c-' + name + (/chance|expected|last|months|ask|^n$/.test(name) ? ' num' : ''), 'data-label': label }, content);
    fill(box, notes, h('div', { class: 'table-wrap' }, h('table', { class: 'plan' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Donor', synthetic ? h('span', { class: 'rule-tag', title: 'Made-up people, for trying the flow' }, 'synthetic') : null), h('th', {}, 'Decision'),
        h('th', { class: 'num' }, 'Chance'), h('th', { class: 'num' }, 'Expected'), h('th', { class: 'num' }, 'Last gift'), h('th', { class: 'num c-months' }, 'Months ago'),
        h('th', { class: 'num' }, 'Ask for', ruleTag()), h('th', { class: 'c-rail' }, 'Pay by', ruleTag()), h('th', {}, h('span', { class: 'sr-only' }, 'Action')))),
      h('tbody', {}, rows.map((r, i) => h('tr', { id: 'row-' + r.id, class: r.id === highlightId ? 'highlight' : null },
        cell('n', null, i + 1),
        cell('donor', null, h('button', { class: 'link', onclick: () => showDetail(r) }, r.name ?? r.id)),
        cell('decision', null, h('span', { class: 'badge ' + r.decision, title: r.reason }, DECISION[r.decision]), usingModel && r.outsideTestedRange ? h('span', { title: 'Outside the range the model was tested on' }, ' ⚠') : null),
        cell('chance', 'Chance', usingModel && r.chance !== undefined ? pct(r.chance) : '–'),
        cell('expected', 'Expected', usingModel && r.expectedSen !== undefined ? rm(Math.round(r.expectedSen)) : '–'),
        cell('last', 'Last gift', r.lastGiftSen !== undefined ? rm(r.lastGiftSen) : '–'),
        cell('months', 'Months ago', r.recency ?? '–'),
        cell('ask', 'Ask for', r.ladder ? rm(r.ladder[0]) : '–'),
        cell('rail', 'Pay by', r.rail ? RAIL_SHORT[r.rail.id] : '–'),
        cell('act', null, r.decision === 'ask' ? h('button', { class: asksOf.has(r.id) ? null : 'act', onclick: () => createAppeal(r) }, asksOf.has(r.id) ? 'See appeal' : 'Create appeal') : null)))))),
      plan.length > rows.length ? h('p', {}, h('button', { onclick: () => { showAll = true; render(); } }, `Show all ${plan.length.toLocaleString('en')} donors`)) : null,
      h('p', { class: 'small muted' }, 'Chance and expected gift come from the model. The amount to ask for, the payment method and the “gave in the last 3 months” exclusion are fixed rules. ', h('a', { href: 'about.html' }, 'How this was tested')),
      selfCheck(plan));
  } catch (err) { fail(err); }
}
const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', { class: 'small muted' }, label));

/** What this group's own recorded asks say about the model: first the level of response, then the ranking. */
function selfCheck(plan) {
  const entries = ledger.entries(), paidBy = {};
  for (const e of entries.filter((x) => x.type === 'pledged')) {
    if (['paid', 'allocated', 'disbursed'].includes(Ledger.stateOf(entries, e.donationId))) paidBy[e.appealId] = (paidBy[e.appealId] ?? 0) + e.amountSen;
  }
  const asks = appeals();
  const level = responseLevel(asks.filter((a) => a.modelChance != null).map((a) => ({ modelChance: a.modelChance, gave: paidBy[a.appealId] > 0 })));
  // Only appeals made under the ranking now in use: scores from different rankings cannot be compared with each other.
  // `modelScore` is the field appeals saved by an earlier version carry; they were ranked by the model alone.
  const mode = plan[0]?.mode;
  const scoreOf = (a) => ((a.rankMode ?? (a.modelScore != null ? 'model' : null)) === mode ? a.rankScore ?? a.modelScore ?? null : null);
  const rank = modelBeatsRule(asks.filter((a) => scoreOf(a) != null).map((a) => ({ modelScore: scoreOf(a), ruleScore: a.ruleScore, gift: paidBy[a.appealId] ?? 0 })));
  const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
  const mean = plan[0]?.meanModelChance;

  const levelLine = [`Response level: ${plural(level.asks, 'ask')} and ${plural(level.gifts, 'gift')} recorded in this browser.`];
  if (level.asks) levelLine.push(` The model expected ${level.expected.toFixed(1)} gift${level.expected.toFixed(1) === '1.0' ? '' : 's'} from them.`);
  if (level.asks >= level.minAsks && mean) {
    const per100 = Math.max(0.01, Math.min(100, Math.round(1000 * level.smoothed * mean) / 10));
    levelLine.push(` That is ${pct(level.rate)} giving (95% interval ${pct(level.lo)} to ${pct(level.hi)}). `,
      h('button', { class: 'link', onclick: () => { $('#response').value = per100; save({ responsePer100: per100 }); } }, `Use my own results: ${per100} gifts per 100 asks`));
  } else {
    levelLine.push(` After ${level.minAsks} asks the app offers to set “Gifts per 100 asks” from your own results.`);
  }

  const money = (sen) => rm(Math.round(sen));
  const rankLine = mode === 'rule' ? 'Ranking check: the list is ranked by the hand rule itself, so there is nothing to compare it with.'
    : rank.verdict === 'not_enough_data'
    ? `Ranking check: compares the ranking in use with the hand rule on your own results once ${rank.needed.toLocaleString('en')} asks have an outcome. With fewer, gifts are too rare to tell two rankings apart; this check is for a platform-sized file.`
    : rank.verdict === 'model_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the top fifth under the ranking in use brought in ${money(rank.diff)} more per ask than the hand rule’s top fifth (95% interval ${money(rank.lo)} to ${money(rank.hi)}). Keep it.`
    : rank.verdict === 'rule_ahead' ? `Ranking check on ${plural(rank.asks, 'ask')}: the hand rule’s top fifth brought in ${money(-rank.diff)} more per ask than the ranking in use (95% interval ${money(-rank.hi)} to ${money(-rank.lo)}). Switch “Rank by” to the hand rule.`
    : `Ranking check on ${plural(rank.asks, 'ask')}: no clear difference between the ranking in use and the hand rule (95% interval ${money(rank.lo)} to ${money(rank.hi)} per ask).`;
  return h('div', { id: 'self-check', class: 'small ' + (rank.verdict === 'rule_ahead' ? 'note warn' : 'muted') },
    h('p', {}, h('strong', {}, 'Checks on your own results. '), levelLine), h('p', {}, rankLine));
}

function showDetail(r) {
  const f = r.features, usingModel = r.mode !== 'rule';
  fill($('#detail'),
    h('h2', { id: 'dt-title' }, r.name ?? r.id),
    h('p', {}, h('span', { class: 'badge ' + r.decision }, DECISION[r.decision]), ' ', r.reason),
    f ? h('dl', { class: 'why' },
      [...(usingModel ? [['Chance of a gift if asked now', pct(r.chance)], ['Gift size if they give', rm(Math.round(r.sizeSen))], ['Expected gift (chance × size)', rm(Math.round(r.expectedSen))],
        ['After fees and message cost', rm(Math.round(r.netSen))]] : []),
      ['Past gifts', f.n_gifts], ['Total given', rm(Math.round(f.total * 100))], ['Last gift', rm(Math.round(f.last * 100))],
      ['Largest gift', rm(Math.round(f.max * 100))], ['Months since last gift', r.recency], ['Months since first gift', f.tenure_m]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null,
    r.ladder ? h('p', {}, 'Suggested amounts: ', r.ladder.map(rm).join(', '), '. ', ruleTag(), h('br'), 'Cheapest way to pay ', rm(r.ladder[0]), ': ', r.rail.name, ' (fee ', rm(r.rail.feeSen), ', ', pct(r.rail.feeShare), '). ',
      r.rail.options.filter((o) => o.id !== r.rail.id).map((o) => `${o.name} would cost ${rm(o.feeSen)}`).join('; '), '.') : null,
    usingModel && r.responseScale !== 1 && f ? h('p', { class: 'small muted' }, `The chance is the model’s ${pct(r.modelChance)} rescaled to your setting of ${settings().responsePer100} gifts per 100 asks.`) : null,
    usingModel && r.outsideTestedRange ? h('div', { class: 'note warn' }, 'This donor’s last gift is outside the 4 to 27 month window the model was tested on.') : null,
    usingModel ? h('p', { class: 'small muted' }, r.mode === 'blend'
      ? 'The list is ordered by two things together: the model’s expected gift and the donor’s largest past gift. On real donations from two organisations this order was never clearly worse than the hand rule. The model alone was, on one of them.'
      : 'People who give often tend to give little. The model ranks by expected money, not by the chance alone.') : null,
    h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
  $('#detail-dialog').showModal();
}

function createAppeal(r) {
  try {
    const existing = appeals().find((a) => a.donorId === r.id);
    const totals = ledger.bills(BILL_TOTALS);
    const open = DEMO_BILLS.map((b) => ({ ...b, leftSen: b.totalSen - (totals[b.id]?.netSen ?? 0) })).filter((b) => b.leftSen > 0);
    const pick = h('select', { id: 'bill-pick' }, open.map((b) => h('option', { value: b.id }, `${b.animal} (${b.kind}): ${b.need}. ${rm(b.leftSen)} of ${rm(b.totalSen)} still needed`)));
    const out = h('div', {});
    const show = (a) => {
      const url = new URL('give.html#t=' + a.token, location.href).href;
      fill(out, h('div', { class: 'note ok' }, 'Appeal link ready. In a real deployment this is what you send by ', CHANNELS[settings().channel].label.toLowerCase(), '. The demo does not send anything.'),
        h('div', { class: 'linkbox mono' }, url),
        h('div', { class: 'row', style: 'margin-top:.6rem' }, h('a', { href: url, target: '_blank', rel: 'noopener' }, h('button', { class: 'primary', type: 'button' }, 'Open as the donor')),
          h('button', { onclick: (e) => navigator.clipboard?.writeText(url).then(() => { e.target.textContent = 'Copied'; }, () => {}) }, 'Copy link')));
    };
    const make = h('button', { class: 'primary', onclick: async () => {
      make.disabled = true;
      try {
        const verdict = withLimiter((lim) => assessAppeal({ donorId: r.id, fundraiserId: 'demo-fundraiser', now: Date.now() }, lim));
        if (verdict.action !== 'allow') return void fill(out, h('div', { class: 'note bad', role: 'alert' }, verdict.reasons.join(' ')));
        const a = { appealId: randomId('ap'), donorId: r.id, donorName: r.name, billId: pick.value, ladder: r.ladder, createdAt: Date.now(), rankMode: r.mode, rankScore: r.mode === 'rule' ? null : r.rank, modelChance: r.modelChance ?? null, ruleScore: r.ruleScore };
        a.token = await signAppeal({ appealId: a.appealId, donorId: a.donorId, billId: a.billId, ladder: a.ladder, expires: Date.now() + 30 * 86_400_000 }, DEMO_SECRET);
        store.set('appeals', [a, ...appeals()]);
        fill(choose);
        show(a); render();
      } catch (err) { fail(err, out); }
    } }, 'Create link');
    const choose = h('div', {}, existing ? null : open.length
      ? [h('label', { for: 'bill-pick' }, 'Which bill should this gift go to?'), pick, h('p', { class: 'small muted' }, 'The link is signed and tied to this donor and this bill. A donor is asked at most once every 30 days.'), make]
      : h('div', { class: 'note info' }, 'Every bill in the demo is fully covered. Use “Reset the demo” at the bottom of the page to start again.'));
    fill($('#detail'), h('h2', { id: 'dt-title' }, 'Appeal for ' + (r.name ?? r.id)), choose, out,
      h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:.8rem' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
    if (existing) show(existing);
    $('#detail-dialog').showModal();
  } catch (err) { fail(err); }
}

async function init() {
  try { model = await loadModel(); modelError = null; } catch (err) { model = null; modelError = err; }
  render();
}
setupControls();
render();
init();
