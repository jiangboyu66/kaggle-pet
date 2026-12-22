import { frame, h, $, fill, rm, store, ledger, provider, fail } from '../app.js';
import { Ledger } from '../core/ledger.js';
import { DEMO_BILLS, BILL_TOTALS } from '../demo.js';

frame('ledger.html');
const TAMPER = 'tamper-test';
let busy = false;
const guard = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (err) { fail(err); } finally { busy = false; render(); } };
const short = (s) => (s ? String(s).slice(0, 10) : '');
const when = (t) => new Date(t).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short' });
const animal = (billId) => DEMO_BILLS.find((b) => b.id === billId)?.animal ?? billId;

function donationsIn(state, billId) {
  const entries = ledger.entries();
  return [...new Set(entries.filter((e) => e.type === 'pledged').map((e) => e.donationId))]
    .filter((id) => Ledger.stateOf(entries, id) === state && (!billId || Ledger.billOf(entries, id) === billId));
}

function renderBills() {
  const totals = ledger.bills(BILL_TOTALS);
  fill($('#bills'), DEMO_BILLS.map((bill) => {
    const t = totals[bill.id] ?? { netSen: 0, feesSen: 0, allocatedSen: 0, disbursedSen: 0, surplusSen: 0, donations: 0, shares: {} };
    const counted = Math.min(t.netSen, bill.totalSen), paidInFull = t.disbursedSen >= bill.totalSen;
    const ready = donationsIn('allocated', bill.id).filter((id) => t.shares[id] > 0);
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('div', { style: 'font-size:2rem', 'aria-hidden': 'true' }, bill.emoji),
        h('div', { class: 'grow' }, h('h3', {}, `${bill.animal}: ${bill.need}`, paidInFull ? h('span', { class: 'badge disbursed', style: 'margin-left:.5rem' }, 'clinic paid in full') : null),
          h('div', { class: 'small muted' }, `${bill.rescuer} · ${bill.clinic} · bill ${rm(bill.totalSen)}`))),
      h('div', { class: 'progress', style: 'margin:.6rem 0', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': counted, 'aria-label': `Raised for ${bill.animal}` },
        h('span', { style: `width:${((100 * counted) / bill.totalSen).toFixed(1)}%` })),
      h('div', { class: 'stats' },
        stat(rm(t.netSen), `received from ${t.donations} gift${t.donations === 1 ? '' : 's'}, after ${rm(t.feesSen)} fees`),
        stat(rm(t.allocatedSen), 'assigned, not yet paid to the clinic'),
        stat(rm(t.disbursedSen), 'paid to the clinic'),
        stat(rm(bill.totalSen - counted), 'still needed')),
      t.surplusSen > 0 ? h('div', { class: 'note info' }, `${rm(t.surplusSen)} arrived above the bill. It is not sent to the clinic. It is held for ${bill.rescuer}’s next bill.`) : null,
      ready.length ? h('p', {}, h('button', { class: 'primary', onclick: guard(async () => {
        const ref = 'SIM-' + new Date().toISOString().slice(0, 10) + '-' + Math.floor(Math.random() * 9000 + 1000);
        for (const id of ready) await ledger.disburse(id, { payee: bill.clinic, payoutRef: ref, billTotalSen: bill.totalSen });
      }) }, `Record payout of ${rm(t.allocatedSen)} to the clinic (simulated)`)) : null);
  }));
}
const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', { class: 'small muted' }, label));

function renderReview() {
  const entries = ledger.entries();
  const held = donationsIn('paid'); // paid but not assigned: flagged gifts wait here
  const open = Ledger.openFlags(entries);
  const loose = open.filter((f) => !held.includes(f.donationId)); // flags that are not about a gift waiting here
  if (!held.length && !loose.length) return void fill($('#review'), h('p', { class: 'muted' }, 'Nothing is waiting. Unusual gifts (very large, submitted too fast, or a payment with no matching pledge) appear here instead of being assigned automatically.'));
  fill($('#review'),
    held.map((id) => {
      const pledged = entries.find((e) => e.donationId === id && e.type === 'pledged');
      const paid = entries.find((e) => e.donationId === id && e.type === 'paid');
      const why = open.filter((f) => f.donationId === id).map((f) => f.reason).join(' ') || 'Paid but not yet assigned.';
      return h('div', { class: 'note warn' }, h('strong', {}, `${rm(pledged.amountSen)} for ${animal(pledged.billId)}. `), why, ' ',
        h('button', { onclick: guard(() => ledger.allocate(id, pledged.billId)) }, 'Approve and assign'), ' ',
        h('button', { onclick: guard(async () => { const cb = await provider().simulate(paid.paymentId, 'refunded'); await ledger.applyCallback(cb.rawBody, cb.signature); }) }, 'Refund (simulated)'));
    }),
    loose.map((f) => h('div', { class: 'note warn' }, h('strong', {}, `Entry #${f.seq}${f.amountSen ? ', ' + rm(f.amountSen) : ''}. `), f.reason, ' ',
      h('button', { onclick: guard(() => ledger.resolve(f.seq)) }, 'Mark as checked'))));
}

function renderEntries() {
  const entries = ledger.entries();
  if (!entries.length) return void fill($('#entries'), h('p', { class: 'muted' }, 'The ledger is empty. Create an appeal from ', h('a', { href: 'index.html' }, 'Who to ask'), ' and pay it as the donor.'));
  const detail = (e) => e.type === 'pledged' ? `donor ${e.donorId}, for ${animal(e.billId)}, ${e.rail}`
    : e.type === 'paid' ? `fee ${rm(e.feeSen)}, ${e.sandbox ? 'sandbox ' : ''}payment ${short(e.paymentId)}`
    : e.type === 'allocated' ? `to ${animal(e.billId)}’s bill`
    : e.type === 'disbursed' ? `${rm(e.paidOutSen ?? e.amountSen)} to ${e.payee}, ref ${e.payoutRef}` + (e.surplusSen ? `. ${rm(e.surplusSen)} above the bill is held back` : '')
    : e.resolvesSeq ? `answers entry #${e.resolvesSeq}: ${e.reason}` : e.reason ?? '';
  fill($('#entries'), h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['#', 'When', 'Step', 'Donation'].map((t) => h('th', {}, t)), h('th', { class: 'num' }, 'Gift'), h('th', {}, 'Detail'), h('th', {}, 'Hash'))),
    h('tbody', {}, [...entries].reverse().slice(0, 300).map((e) => h('tr', {},
      h('td', { class: 'num' }, e.seq), h('td', {}, when(e.at)), h('td', {}, h('span', { class: 'badge ' + e.type }, e.resolvesSeq ? 'checked' : e.type)), h('td', { class: 'mono' }, short(e.donationId)),
      h('td', { class: 'num' }, e.amountSen ? rm(e.amountSen) : ''), h('td', { class: 'wrap' }, detail(e)), h('td', { class: 'mono' }, short(e.hash))))))),
    entries.length > 300 ? h('p', { class: 'small muted' }, `Showing the latest 300 of ${entries.length} entries.`) : null);
}

// ---------- the tamper test ----------
// Changes one stored amount behind the ledger's back, and leaves it changed until the person undoes it,
// so that "Verify the chain" and the table always agree about what is stored.
function renderTamper() {
  const t = store.get(TAMPER);
  $('#tamper').disabled = !!t;
  fill($('#tamper-note'), t ? h('div', { class: 'note warn', role: 'status' },
    `Test edit in place: the stored amount of entry #${t.original.seq} was changed from ${rm(t.original.amountSen)} to ${rm(t.original.amountSen * 10)} without going through the ledger. “Verify the chain” reports it. `,
    h('button', { onclick: undoTamper }, 'Undo the test edit')) : null);
}
async function tamper() {
  const entries = store.get('ledger', []);
  const i = entries.findIndex((e) => e.amountSen);
  if (i < 0) return void fill($('#verify-out'), h('span', { class: 'note info', style: 'display:inline-block;margin:0' }, 'Nothing to edit yet. Make a gift first.'));
  store.set(TAMPER, { index: i, original: entries[i] });
  store.set('ledger', entries.map((e, k) => (k === i ? { ...e, amountSen: e.amountSen * 10 } : e)));
  render();
  await verify();
}
async function undoTamper() {
  const t = store.get(TAMPER);
  if (t) store.set('ledger', store.get('ledger', []).map((e, k) => (k === t.index && e.seq === t.original.seq ? t.original : e)));
  store.remove(TAMPER);
  render();
  await verify();
}

function render() { try { renderBills(); renderReview(); renderEntries(); renderTamper(); } catch (err) { fail(err); } }

async function verify() {
  const r = await ledger.verify();
  fill($('#verify-out'), h('span', { class: 'note ' + (r.ok ? 'ok' : 'bad'), style: 'display:inline-block;margin:0' }, r.ok ? `All ${r.entries} entries check out.` : `Entry #${r.brokenAt} does not match its hash. The history was changed after it was written.`));
  return r;
}
$('#verify').onclick = () => verify().catch(fail);
$('#tamper').onclick = () => tamper().catch(fail);
window.addEventListener('storage', render);
render();
