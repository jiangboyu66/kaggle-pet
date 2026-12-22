import { frame, h, $, rm, pct, store, settings, preset, todayMonth, loadModel, withLimiter, fail, ruleTag, ledger, DEMO_SECRET } from '../app.js';
import { planAsks, modelBeatsRule, CHANNELS, FEE_PRESETS } from '../core/rules.js';
import { median } from '../core/model.js';
import { parseGiftLog } from '../core/csv.js';
import { monthIndex } from '../core/features.js';
import { assessAppeal, findDuplicateDonors } from '../core/guard.js';
import { signAppeal } from '../core/appeal.js';
import { randomId } from '../core/crypto.js';
import { demoDonors, DEMO_BILLS } from '../demo.js';

frame('index.html');
const SHOW = 150;
let model = null, modelError = null, showAll = false;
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
  $('#log-status').replaceChildren(h('div', { class: 'note ' + (ok ? 'ok' : 'warn') }, message + (ok ? '' : ' This file is too large to keep after you close the page.')));
  showAll = false;
  render();
}

// ---------- controls ----------
function setupControls() {
  const s = settings();
  $('#channel').replaceChildren(...Object.entries(CHANNELS).map(([id, c]) => h('option', { value: id }, `${c.label}: ${c.costSen ? rm(c.costSen) + ' each' : 'free'}`)));
  $('#preset').replaceChildren(...Object.entries(FEE_PRESETS).map(([id, p]) => h('option', { value: id }, p.label)));
  $('#channel').value = s.channel; $('#preset').value = s.preset; $('#mode').value = s.mode; $('#budget').value = s.budget;
  if (s.typicalGift) $('#typical').value = s.typicalGift;
  $('#channel').onchange = (e) => save({ channel: e.target.value });
  $('#preset').onchange = (e) => save({ preset: e.target.value });
  $('#mode').onchange = (e) => save({ mode: e.target.value });
  $('#budget').oninput = (e) => { const v = Math.floor(Number(e.target.value)); save({ budget: Number.isFinite(v) && v >= 0 ? Math.min(v, 100000) : 0 }); };
  $('#typical').oninput = (e) => { const v = Number(e.target.value); save({ typicalGift: v > 0 && v <= 100000 ? v : null }); };
  $('#load-demo').onclick = () => setDonors(demoDonors(todayMonth()), 'Loaded 120 synthetic donors. They are made up, for trying the flow.');
  $('#clear-donors').onclick = () => setDonors([], 'Gift log cleared.');
  $('#upload-btn').onclick = () => $('#upload').click();
  $('#upload').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 30e6) return void $('#log-status').replaceChildren(h('div', { class: 'note bad', role: 'alert' }, 'That file is larger than 30 MB. Export a smaller date range.'));
    const r = parseGiftLog(await file.text().catch(() => ''));
    if (r.error) return void $('#log-status').replaceChildren(h('div', { class: 'note bad', role: 'alert' }, `Could not read “${file.name}”. ${r.error}`));
    const skipped = r.skipped.length ? ` Skipped ${r.skipped.length}${r.skipped.length === 50 ? '+' : ''} rows (first: line ${r.skipped[0].line}, ${r.skipped[0].why}).` : '';
    setDonors(r.donors, `Read ${r.rows.toLocaleString('en')} gifts from ${r.donors.length.toLocaleString('en')} donors.${skipped}`);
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
    $('#dd-name').value = ''; $('#dd-error').replaceChildren();
    $('#dd-rows').replaceChildren(giftRow(monthsAgo(30), 20), giftRow(monthsAgo(22), 20), giftRow(monthsAgo(14), 50));
    dlg.showModal();
  };
  $('#dd-more').onclick = () => { if ($('#dd-rows').children.length < 60) $('#dd-rows').append(giftRow()); };
  $('#dd-cancel').onclick = () => dlg.close();
  $('#donor-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#dd-name').value.trim();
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
    if (problems.length) return void $('#dd-error').replaceChildren(h('div', { class: 'note bad' }, problems.join(' ')));
    const id = 'M-' + randomId('').slice(1, 7);
    dlg.close();
    setDonors([{ id, name: name.slice(0, 80), gifts, manual: true }, ...donors()], `Added ${name.slice(0, 80)}. Their row is highlighted in the list below.`);
    if (!document.getElementById('row-' + id)) { showAll = true; render(); }
    const row = document.getElementById('row-' + id);
    if (row) { row.scrollIntoView({ block: 'center' }); row.style.background = '#ffedd5'; }
  };
}

// ---------- plan ----------
function currentPlan() {
  const list = donors(), s = settings();
  const opts = { todayMonth: todayMonth(), typicalGift: typicalGift(list), costPerAskSen: CHANNELS[s.channel]?.costSen ?? 0, budget: s.budget, preset: preset(), mode: s.mode };
  return { plan: planAsks(model, list, opts), opts, list };
}

function render() {
  try {
    const { plan, opts, list } = currentPlan();
    const asked = plan.filter((r) => r.decision === 'ask');
    const usingModel = plan[0]?.mode === 'model';
    const sum = (f) => asked.reduce((t, r) => t + (f(r) || 0), 0);
    const expected = sum((r) => r.expectedSen), fees = sum((r) => r.expectedSen * r.rail.feeShare), sendCost = asked.length * opts.costPerAskSen;
    $('#summary').replaceChildren(
      stat(list.length.toLocaleString('en'), 'donors on file'),
      stat(asked.length.toLocaleString('en'), 'to ask this month'),
      usingModel ? stat(rm(Math.round(expected)), 'expected gifts (model estimate)') : stat('–', 'expected gifts (needs the model)'),
      usingModel ? stat(rm(Math.round(fees + sendCost)), 'payment fees and message cost') : null,
      stat(rm(Math.round(opts.typicalGift * 100)), settings().typicalGift ? 'typical gift (set by you)' : 'typical gift (median of this file)'));

    const box = $('#plan');
    if (!list.length) return void box.replaceChildren(h('p', { class: 'muted' }, 'No donors yet. Load the demo file, upload a CSV, or add one donor by hand.'));
    const notes = [];
    if (modelError) notes.push(h('div', { class: 'note warn', role: 'status' }, 'The model could not be loaded, so the list is ranked by the hand rule (largest past gift first). ', h('button', { class: 'link', onclick: init }, 'Try again')));
    if (!usingModel && !modelError) notes.push(h('div', { class: 'note info' }, 'Ranked by the hand rule: largest past gift first. No expected amounts are shown because the rule does not estimate them.'));
    const dupes = findDuplicateDonors(list);
    if (dupes.length) notes.push(h('div', { class: 'note warn' }, `${dupes.length} donor${dupes.length > 1 ? 's look' : ' looks'} like a repeat of another row (same name and gifts), for example ${dupes[0].join(' and ')}. Check before asking twice.`));
    const outside = asked.filter((r) => r.outsideTestedRange).length;
    if (outside) notes.push(h('div', { class: 'note warn' }, `${outside} of the people to ask last gave under 4 or over 27 months ago. The model was only tested on donors in between, so treat their scores with care.`));

    const rows = showAll ? plan : plan.slice(0, SHOW);
    const asksOf = new Set(appeals().map((a) => a.donorId));
    box.replaceChildren(...notes, h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['#', 'Donor', 'Decision'].map((t) => h('th', {}, t)),
        h('th', { class: 'num' }, 'Chance'), h('th', { class: 'num' }, 'Expected gift'), h('th', { class: 'num' }, 'Last gift'), h('th', { class: 'num hide-sm' }, 'Months ago'),
        h('th', {}, 'Suggest ', ruleTag()), h('th', { class: 'hide-sm' }, 'Pay by ', ruleTag()), h('th', {}, ''))),
      h('tbody', {}, rows.map((r, i) => h('tr', { id: 'row-' + r.id },
        h('td', { class: 'num' }, i + 1),
        h('td', {}, h('button', { class: 'link', onclick: () => showDetail(r) }, r.name ?? r.id)),
        h('td', {}, h('span', { class: 'badge ' + r.decision, title: r.reason }, DECISION[r.decision]), r.outsideTestedRange ? ' ⚠' : ''),
        h('td', { class: 'num' }, r.chance === undefined ? '–' : pct(r.chance)),
        h('td', { class: 'num' }, r.expectedSen === undefined ? '–' : rm(Math.round(r.expectedSen))),
        h('td', { class: 'num' }, r.features ? rm(Math.round(r.features.last * 100)) : '–'),
        h('td', { class: 'num hide-sm' }, r.recency ?? '–'),
        h('td', {}, r.ladder ? rm(r.ladder[0]) : '–'),
        h('td', { class: 'hide-sm' }, r.rail ? r.rail.name : '–'),
        h('td', {}, r.decision === 'ask' ? h('button', { onclick: () => createAppeal(r) }, asksOf.has(r.id) ? 'Appeal created' : 'Create appeal') : '')))))),
      plan.length > rows.length ? h('p', {}, h('button', { onclick: () => { showAll = true; render(); } }, `Show all ${plan.length.toLocaleString('en')} donors`)) : null,
      selfCheck(),
      h('p', { class: 'small muted' }, 'Chance and expected gift come from the model. Suggested amount, payment method and the “gave in the last 3 months” exclusion are fixed rules. ', h('a', { href: 'about.html' }, 'How this was tested')));
  } catch (err) { fail(err); }
}
const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', { class: 'small muted' }, label));

/** Compares the model with the hand rule on the asks and gifts recorded in this ledger. */
function selfCheck() {
  const paid = {};
  const entries = ledger.entries();
  for (const e of entries.filter((x) => x.type === 'pledged')) {
    const steps = entries.filter((x) => x.donationId === e.donationId && x.type !== 'review').map((x) => x.type);
    if (steps.includes('paid') && !steps.includes('refunded')) paid[e.appealId] = (paid[e.appealId] ?? 0) + e.amountSen;
  }
  const outcomes = appeals().filter((a) => a.modelScore != null).map((a) => ({ modelScore: a.modelScore, ruleScore: a.ruleScore, gift: paid[a.appealId] ?? 0 }));
  const v = modelBeatsRule(outcomes);
  const gifts = outcomes.filter((o) => o.gift > 0).length;
  const text = v.verdict === 'not_enough_data'
    ? `Self-check: ${v.asks} ask${v.asks === 1 ? '' : 's'} and ${gifts} gift${gifts === 1 ? '' : 's'} recorded here. Once ${v.needed.toLocaleString('en')} asks have outcomes, the app compares the model with the hand rule on your own results and tells you to switch if the model is not clearly ahead.`
    : v.verdict === 'keep_model' ? `Self-check on ${v.asks.toLocaleString('en')} of your own asks: the model is ahead of the hand rule. Keep it.`
    : `Self-check on ${v.asks.toLocaleString('en')} of your own asks: the model is not clearly ahead of the hand rule. Switch “Rank by” to the hand rule.`;
  return h('p', { class: 'small ' + (v.verdict === 'use_rule' ? 'note warn' : 'muted'), id: 'self-check' }, text);
}

function showDetail(r) {
  const f = r.features;
  $('#detail').replaceChildren(
    h('h2', { id: 'dt-title' }, r.name ?? r.id),
    h('p', {}, h('span', { class: 'badge ' + r.decision }, DECISION[r.decision]), ' ', r.reason),
    f ? h('dl', { class: 'why' },
      [['Chance of a gift if asked now', pct(r.chance)], ['Gift size if they give', rm(Math.round(r.sizeSen))], ['Expected gift (chance × size)', rm(Math.round(r.expectedSen))],
        ['After fees and message cost', rm(Math.round(r.netSen))], ['Past gifts', f.n_gifts], ['Total given', rm(Math.round(f.total * 100))], ['Last gift', rm(Math.round(f.last * 100))],
        ['Largest gift', rm(Math.round(f.max * 100))], ['Months since last gift', f.recency_m], ['Months since first gift', f.tenure_m]].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
    r.ladder ? h('p', {}, 'Suggested amounts: ', r.ladder.map(rm).join(', '), '. ', ruleTag(), h('br'), 'Cheapest way to pay ', rm(r.ladder[0]), ': ', r.rail.name, ' (fee ', rm(r.rail.feeSen), ', ', pct(r.rail.feeShare), '). ',
      r.rail.options.filter((o) => o.id !== r.rail.id).map((o) => `${o.name} would cost ${rm(o.feeSen)}`).join('; '), '.') : null,
    r.outsideTestedRange ? h('div', { class: 'note warn' }, 'This donor’s last gift is outside the 4 to 27 month window the model was tested on.') : null,
    h('p', { class: 'small muted' }, 'People who give often tend to give little. The model ranks by expected money, not by the chance alone.'),
    h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
  $('#detail-dialog').showModal();
}

async function createAppeal(r) {
  try {
    const existing = appeals().find((a) => a.donorId === r.id);
    const pick = h('select', { id: 'bill-pick' }, DEMO_BILLS.map((b) => h('option', { value: b.id }, `${b.animal} (${b.kind}): ${b.need}, ${rm(b.totalSen)}`)));
    const out = h('div', {});
    const show = (a) => {
      const url = new URL('give.html#t=' + a.token, location.href).href;
      out.replaceChildren(h('div', { class: 'note ok' }, 'Appeal link ready. In a real deployment this is what you send by ', CHANNELS[settings().channel].label.toLowerCase(), '.'),
        h('div', { class: 'linkbox mono' }, url),
        h('div', { class: 'row', style: 'margin-top:.6rem' }, h('a', { href: url, target: '_blank', rel: 'noopener' }, h('button', { class: 'primary', type: 'button' }, 'Open as the donor')),
          h('button', { onclick: (e) => navigator.clipboard?.writeText(url).then(() => { e.target.textContent = 'Copied'; }, () => {}) }, 'Copy link')));
    };
    const make = h('button', { class: 'primary', onclick: async () => {
      make.disabled = true;
      const verdict = withLimiter((lim) => assessAppeal({ donorId: r.id, fundraiserId: 'demo-fundraiser', now: Date.now() }, lim));
      if (verdict.action !== 'allow') return void out.replaceChildren(h('div', { class: 'note bad', role: 'alert' }, verdict.reasons.join(' ')));
      const a = { appealId: randomId('ap'), donorId: r.id, donorName: r.name, billId: pick.value, ladder: r.ladder, createdAt: Date.now(), modelScore: r.expectedSen ?? null, ruleScore: r.ruleScore };
      a.token = await signAppeal({ appealId: a.appealId, donorId: a.donorId, billId: a.billId, ladder: a.ladder, expires: Date.now() + 30 * 86_400_000 }, DEMO_SECRET);
      store.set('appeals', [a, ...appeals()]);
      show(a); render();
    } }, 'Create link');
    $('#detail').replaceChildren(h('h2', { id: 'dt-title' }, 'Appeal for ' + (r.name ?? r.id)),
      existing ? null : h('div', {}, h('label', { for: 'bill-pick' }, 'Which bill should this gift go to?'), pick, h('p', { class: 'small muted' }, 'The link is signed and tied to this donor and this bill. A donor is asked at most once every 30 days.'), make),
      out, h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:.8rem' }, h('button', { onclick: () => $('#detail-dialog').close() }, 'Close')));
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
