import { frame, h, $, rm, store, ledger, provider, fail } from '../app.js';
import { Ledger } from '../core/ledger.js';
import { DEMO_BILLS } from '../demo.js';

frame('ledger.html');
let busy = false;
const guard = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (err) { fail(err); } finally { busy = false; render(); } };
const short = (s) => (s ? String(s).slice(0, 10) : '');
const when = (t) => new Date(t).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short' });

function donationsIn(state, billId) {
  const entries = ledger.entries();
  return [...new Set(entries.filter((e) => e.type === 'pledged' && (!billId || e.billId === billId)).map((e) => e.donationId))].filter((id) => Ledger.stateOf(entries, id) === state);
}

function renderBills() {
  const totals = ledger.bills();
  $('#bills').replaceChildren(...DEMO_BILLS.map((bill) => {
    const t = totals[bill.id] ?? { receivedSen: 0, feesSen: 0, allocatedSen: 0, disbursedSen: 0, pledgedSen: 0, donations: 0 };
    const net = t.receivedSen - t.feesSen;
    const waiting = donationsIn('allocated', bill.id);
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('div', { style: 'font-size:2rem', 'aria-hidden': 'true' }, bill.emoji),
        h('div', { class: 'grow' }, h('h3', {}, `${bill.animal}: ${bill.need}`), h('div', { class: 'small muted' }, `${bill.rescuer} · ${bill.clinic} · bill ${rm(bill.totalSen)}`))),
      h('div', { class: 'progress', style: 'margin:.6rem 0', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': Math.min(net, bill.totalSen), 'aria-label': `Raised for ${bill.animal}` },
        h('span', { style: `width:${Math.min(100, (100 * net) / bill.totalSen).toFixed(1)}%` })),
      h('div', { class: 'stats' },
        stat(rm(net), `received from ${t.donations} gift${t.donations === 1 ? '' : 's'}, after ${rm(t.feesSen)} fees`),
        stat(rm(t.allocatedSen), 'assigned, not yet paid to the clinic'),
        stat(rm(t.disbursedSen), 'paid to the clinic'),
        stat(rm(Math.max(0, bill.totalSen - net)), 'still needed')),
      waiting.length ? h('p', {}, h('button', { class: 'primary', onclick: guard(async () => {
        const ref = 'SIM-' + new Date().toISOString().slice(0, 10) + '-' + Math.floor(Math.random() * 9000 + 1000);
        for (const id of waiting) await ledger.disburse(id, { payee: bill.clinic, payoutRef: ref });
      }) }, `Record payout of ${rm(t.allocatedSen)} to the clinic (simulated)`)) : null);
  }));
}
const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', { class: 'small muted' }, label));

function renderReview() {
  const entries = ledger.entries();
  const held = donationsIn('paid'); // paid but not assigned: flagged pledges wait here
  const flags = entries.filter((e) => e.type === 'review');
  if (!held.length && !flags.length) return void $('#review').replaceChildren(h('p', { class: 'muted' }, 'Nothing is waiting. Unusual gifts (very large, submitted too fast, or a payment with no matching pledge) appear here instead of being assigned automatically.'));
  $('#review').replaceChildren(
    ...held.map((id) => {
      const pledged = entries.find((e) => e.donationId === id && e.type === 'pledged');
      const paid = entries.find((e) => e.donationId === id && e.type === 'paid');
      const why = flags.filter((f) => f.donationId === id).map((f) => f.reason).join(' ') || 'Paid but not yet assigned.';
      return h('div', { class: 'note warn' }, h('strong', {}, `${rm(pledged.amountSen)} for ${DEMO_BILLS.find((b) => b.id === pledged.billId)?.animal ?? pledged.billId}. `), why, ' ',
        h('button', { onclick: guard(() => ledger.allocate(id, pledged.billId)) }, 'Approve and assign'), ' ',
        h('button', { onclick: guard(async () => { const cb = await provider().simulate(paid.paymentId, 'refunded'); await ledger.applyCallback(cb.rawBody, cb.signature); }) }, 'Refund (simulated)'));
    }),
    ...flags.filter((f) => !held.includes(f.donationId)).slice(-10).map((f) => h('div', { class: 'note info' }, `Entry #${f.seq}: ${f.reason}`)));
}

function renderEntries() {
  const entries = ledger.entries();
  if (!entries.length) return void $('#entries').replaceChildren(h('p', { class: 'muted' }, 'The ledger is empty. Create an appeal from ', h('a', { href: 'index.html' }, 'Who to ask'), ' and pay it as the donor.'));
  const detail = (e) => e.type === 'pledged' ? `donor ${e.donorId}, ${e.rail}` : e.type === 'paid' ? `fee ${rm(e.feeSen)}, ${e.sandbox ? 'sandbox ' : ''}payment ${short(e.paymentId)}` : e.type === 'allocated' ? `to ${e.billId}` : e.type === 'disbursed' ? `to ${e.payee}, ref ${e.payoutRef}` : e.reason ?? '';
  $('#entries').replaceChildren(h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['#', 'When', 'Step', 'Donation'].map((t) => h('th', {}, t)), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'Detail'), h('th', {}, 'Hash'))),
    h('tbody', {}, [...entries].reverse().slice(0, 300).map((e) => h('tr', {},
      h('td', { class: 'num' }, e.seq), h('td', {}, when(e.at)), h('td', {}, h('span', { class: 'badge ' + e.type }, e.type)), h('td', { class: 'mono' }, short(e.donationId)),
      h('td', { class: 'num' }, e.amountSen ? rm(e.amountSen) : ''), h('td', { class: 'wrap' }, detail(e)), h('td', { class: 'mono' }, short(e.hash))))))),
    entries.length > 300 ? h('p', { class: 'small muted' }, `Showing the latest 300 of ${entries.length} entries.`) : null);
}

function render() { try { renderBills(); renderReview(); renderEntries(); } catch (err) { fail(err); } }

async function verify() {
  const r = await ledger.verify();
  $('#verify-out').replaceChildren(h('span', { class: 'note ' + (r.ok ? 'ok' : 'bad'), style: 'display:inline-block;margin:0' }, r.ok ? `All ${r.entries} entries check out.` : `Entry #${r.brokenAt} does not match its hash. The history was changed after it was written.`));
  return r;
}
$('#verify').onclick = () => verify().catch(fail);
$('#tamper').onclick = async () => {
  const entries = store.get('ledger', []);
  const i = entries.findIndex((e) => e.amountSen);
  if (i < 0) return void $('#verify-out').replaceChildren(h('span', { class: 'note info', style: 'display:inline-block;margin:0' }, 'Nothing to edit yet. Make a gift first.'));
  const original = entries[i];
  store.set('ledger', entries.map((e, k) => (k === i ? { ...e, amountSen: e.amountSen * 10 } : e)));
  render();
  await verify();
  store.set('ledger', entries.map((e, k) => (k === i ? original : e)));
  setTimeout(() => { render(); $('#verify-out').append(' The test edit has been undone.'); }, 2500);
};
window.addEventListener('storage', render);
render();
