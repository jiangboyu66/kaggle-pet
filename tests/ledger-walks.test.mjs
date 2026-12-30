// Random walks through the ledger: gifts paid, refused, paid late, refunded, approved, paid out and carried on in any order.
// After every step each sen received must be at a clinic, promised, waiting or left over, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Ledger, MemoryStore, RECEIVED } from '../site/js/core/ledger.js';
import { SandboxProvider } from '../site/js/core/payments.js';

const sha256 = (t) => createHash('sha256').update(t).digest('hex'), SECRET = 's'.repeat(32);

test('whatever happens in whatever order, no sen is lost, invented or paid out twice', async () => {
  let seed = 20261230;                                                // the same walks on every machine
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32), int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = (a) => a[Math.floor(rnd() * a.length)];
  const seen = new Set();
  for (let walk = 0; walk < 150; walk++) {
    let t = 1.8e12, n = 0;
    const now = () => (t += int(1, 60_000)), pays = [];
    const bills = ['a', 'b', 'c'].map((id, i) => ({ id, animal: id, clinic: 'K' + (i % 2), invoiceNo: 'i' + id, rescuer: i < 2 ? 'R1' : pick(['R1', 'R2']), totalSen: int(1000, 40_000) }));
    const ledger = new Ledger({ store: new MemoryStore(), secret: SECRET, now, bills, strictBills: true, expect: { currency: 'MYR', payee: 'sandbox-collection' }, sha256 });
    const bank = new SandboxProvider({ secret: SECRET, now });
    const deliver = async (pay, outcome) => { const d = await bank.simulate(pay.paymentId, outcome); return ledger.applyCallback(d.rawBody, d.signature, d.timestamp); };
    const steps = {
      async pledge() {
        const donationId = 'd' + ++n, amountSen = int(500, 30_000), rail = pick(Object.keys(bank.preset.rails));
        await ledger.pledge({ donationId, amountSen, tipSen: rnd() < 0.3 ? int(1, 400) : 0, donorId: 'p' + int(1, 5), appealId: 'x' + n, billId: pick(bills).id, rail });
        pays.push({ donationId, pay: await bank.createPayment({ intentId: donationId, amountSen, rail, reference: '' }) });
      },
      async settle({ donationId, pay }) {
        const r = await deliver(pay, rnd() < 0.75 ? 'succeeded' : 'failed');
        if (r.status === 'applied' && r.entry.type === 'paid' && rnd() < 0.85) await ledger.allocate(donationId, Ledger.billOf(ledger.entries(), donationId));
      },
      async late({ donationId, pay }) { await ledger.closePledge(donationId); await deliver(pay, 'succeeded'); },
      async refund({ donationId, pay }) { if (!Ledger.refundRefusal(ledger.entries(), donationId)) await deliver(pay, 'refunded'); },
      async approve({ donationId }) { await ledger.allocate(donationId, rnd() < 0.8 ? Ledger.billOf(ledger.entries(), donationId) : pick(bills).id); },
      async payOut({ donationId }) { await ledger.disburse(donationId, { payee: bills.find((b) => b.id === Ledger.billOf(ledger.entries(), donationId)).clinic, payoutRef: 'r' }); },
      async carry() { await ledger.carry(pick(bills).id, pick(bills).id, { by: 'Officer' }); },
      async payCarried() { const b = pick(bills); await ledger.disburseCarried(b.id, { payee: b.clinic, payoutRef: 'r' }); },
      async expire() { await ledger.expirePledges(int(1, 3) * 600_000); },
    };
    for (let i = int(10, 45); i > 0; i--) {
      const name = pick(['pledge', 'pledge', 'settle', 'settle', 'settle', 'late', 'refund', 'approve', 'payOut', 'payOut', 'carry', 'payCarried', 'expire']), one = pick(pays);
      if (!one && ['settle', 'late', 'refund', 'approve', 'payOut'].includes(name)) continue;
      try { await steps[name](one); } catch (err) { if (err.name !== 'Error') throw err; }   // the ledger may say no; it may not break
      const entries = ledger.entries(), totals = ledger.bills(), where = `walk ${walk}, after ${name}:\n${entries.map((e) => `${e.seq} ${e.type} ${e.donationId ?? ''} ${e.billId ?? ''} ${e.amountSen ?? ''}`).join('\n')}`;
      const received = entries.filter((e) => e.type === 'pledged' && RECEIVED.includes(Ledger.stateOf(entries, e.donationId))).reduce((sum, e) => sum + Ledger.netOf(entries, e.donationId), 0);
      let placed = 0, moved = 0;
      for (const b of bills) {
        const x = totals[b.id];
        if (!x) continue;
        for (const [k, v] of Object.entries(x)) if (typeof v === 'number') assert.ok(Number.isInteger(v) && v >= 0, `${k} is ${v} in ${where}`);
        assert.ok(x.disbursedSen + x.allocatedSen <= b.totalSen, `a clinic is promised more than its bill in ${where}`);
        assert.ok(x.carriedOutSen <= x.surplusSen, `more is carried on than was left over in ${where}`);
        placed += x.disbursedSen + x.allocatedSen + x.waitingReviewSen + x.surplusSen - x.carriedOutSen;
        moved += x.carriedInSen - x.carriedOutSen;
      }
      assert.equal(moved, 0, `what left one bill reached another, in ${where}`);
      assert.equal(received, placed, `every sen received is in one place, in ${where}`);
    }
    for (const e of ledger.entries()) seen.add(e.type);
    assert.equal((await ledger.verify()).ok, true);
  }
  for (const type of ['pledged', 'paid', 'failed', 'refunded', 'allocated', 'disbursed', 'carried', 'review']) assert.ok(seen.has(type), `the walks came across “${type}”; they saw ${[...seen]}`);
});
