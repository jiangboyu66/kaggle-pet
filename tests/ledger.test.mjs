import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, MemoryStore } from '../site/js/core/ledger.js';
import { SandboxProvider, verifyEvent } from '../site/js/core/payments.js';

const SECRET = 'test-secret';
function setup() {
  let t = 1_000;
  const now = () => (t += 1);
  const store = new MemoryStore();
  return { store, ledger: new Ledger({ store, secret: SECRET, now }), provider: new SandboxProvider({ secret: SECRET, now }) };
}
async function pledgeAndPay(ledger, provider, id, amountSen = 2000) {
  await ledger.pledge({ donationId: id, amountSen, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: id, amountSen, rail: 'duitnow_qr', reference: 'bill1' });
  const cb = await provider.simulate(pay.paymentId, 'succeeded');
  return { pay, cb, result: await ledger.applyCallback(cb.rawBody, cb.signature) };
}

test('full path: pledged, paid, allocated, disbursed', async () => {
  const { ledger, provider } = setup();
  const { result } = await pledgeAndPay(ledger, provider, 'don1');
  assert.equal(result.status, 'applied');
  assert.equal(result.entry.feeSen, 30);
  await ledger.allocate('don1', 'bill1');
  await ledger.disburse('don1', { payee: 'clinic1', payoutRef: 'TRF-1' });
  assert.deepEqual(ledger.entries().map((e) => e.type), ['pledged', 'paid', 'allocated', 'disbursed']);
  assert.equal(ledger.state('don1'), 'disbursed');
  assert.deepEqual(ledger.bills().bill1, { pledgedSen: 0, receivedSen: 2000, feesSen: 30, netSen: 1970, waitingReviewSen: 0, allocatedSen: 0, disbursedSen: 1970, surplusSen: 0, refundedSen: 0, donations: 1, shares: {} });
  assert.deepEqual(await ledger.verify(), { ok: true, entries: 4 });
});

test('the same callback delivered five times, at once, is applied once', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  const results = await Promise.all(Array.from({ length: 5 }, () => ledger.applyCallback(cb.rawBody, cb.signature)));
  assert.equal(results.filter((r) => r.status === 'applied').length, 1);
  assert.equal(results.filter((r) => r.status === 'duplicate').length, 4);
  assert.equal(ledger.entries().filter((e) => e.type === 'paid').length, 1);
});

test('double click on pay: one payment, one pledge, and a retried settlement repeats the same event', async () => {
  const { ledger, provider } = setup();
  const args = { donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' };
  const [a, b] = await Promise.all([ledger.pledge(args), ledger.pledge(args)]);
  assert.ok(a && b === null);
  const [p1, p2] = await Promise.all([1, 2].map(() => provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' })));
  assert.equal(p1.paymentId, p2.paymentId);
  const c1 = await provider.simulate(p1.paymentId), c2 = await provider.simulate(p1.paymentId);
  assert.equal(c1.rawBody, c2.rawBody);
  await ledger.applyCallback(c1.rawBody, c1.signature);
  assert.equal((await ledger.applyCallback(c2.rawBody, c2.signature)).status, 'duplicate');
});

test('a callback with a bad signature, an edited body, or a missing field is rejected and writes nothing', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  await assert.rejects(ledger.applyCallback(cb.rawBody, 'deadbeef'), /signature/);
  await assert.rejects(ledger.applyCallback(cb.rawBody.replace('2000', '9000'), cb.signature), /signature/);
  await assert.rejects(ledger.applyCallback(cb.rawBody, undefined), /signature/);
  await assert.rejects(verifyEvent('{"id":"e"}', await (async () => { const { hmacHex } = await import('../site/js/core/crypto.js'); return hmacHex(SECRET, '{"id":"e"}'); })(), SECRET), /missing/);
  assert.equal(ledger.entries().length, 1);
});

test('a signed payment with no pledge, or for the wrong amount, goes to review and moves no balance', async () => {
  const { ledger, provider } = setup();
  const orphan = await provider.createPayment({ intentId: 'ghost', amountSen: 5000, rail: 'fpx' });
  const cb = await provider.simulate(orphan.paymentId);
  assert.equal((await ledger.applyCallback(cb.rawBody, cb.signature)).status, 'review');
  await ledger.pledge({ donationId: 'don2', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'fpx' });
  const wrong = await provider.createPayment({ intentId: 'don2', amountSen: 100, rail: 'fpx' });
  const cb2 = await provider.simulate(wrong.paymentId);
  assert.equal((await ledger.applyCallback(cb2.rawBody, cb2.signature)).status, 'review');
  assert.equal(ledger.state('don2'), 'pledged');
  assert.equal(ledger.bills().bill1.receivedSen, 0);
});

test('state machine refuses impossible moves', async () => {
  const { ledger, provider } = setup();
  await assert.rejects(ledger.allocate('nope', 'bill1'), /Unknown donation/);
  await ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  await assert.rejects(ledger.allocate('don1', 'bill1'), /pledged cannot become allocated/);
  await assert.rejects(async () => ledger.disburse('don1', { payee: '', payoutRef: '' }), /payee/);
  await assert.rejects(ledger.pledge({ donationId: 'x', amountSen: 0 }), /positive/);
  await assert.rejects(ledger.pledge({ donationId: 'x', amountSen: 10.5 }), /positive/);
  const { pay } = await pledgeAndPay(ledger, provider, 'don3');
  await ledger.allocate('don3', 'bill1');
  await ledger.disburse('don3', { payee: 'clinic1', payoutRef: 'TRF-2' });
  const refund = await provider.simulate(pay.paymentId, 'refunded');
  assert.equal((await ledger.applyCallback(refund.rawBody, refund.signature)).status, 'review'); // money already left
  assert.equal(ledger.state('don3'), 'disbursed');
});

test('refund before payout, and a failed payment', async () => {
  const { ledger, provider } = setup();
  const { pay } = await pledgeAndPay(ledger, provider, 'don1');
  const refund = await provider.simulate(pay.paymentId, 'refunded');
  assert.equal((await ledger.applyCallback(refund.rawBody, refund.signature)).status, 'applied');
  assert.equal(ledger.state('don1'), 'refunded');
  assert.equal(ledger.bills().bill1.receivedSen, 0);
  assert.equal(ledger.bills().bill1.refundedSen, 2000);
  await ledger.pledge({ donationId: 'don2', amountSen: 3000, donorId: 'd2', appealId: 'ap2', billId: 'bill1', rail: 'fpx' });
  const p = await provider.createPayment({ intentId: 'don2', amountSen: 3000, rail: 'fpx' });
  const failed = await provider.simulate(p.paymentId, 'failed');
  await ledger.applyCallback(failed.rawBody, failed.signature);
  assert.equal(ledger.state('don2'), 'failed');
  await assert.rejects(provider.simulate((await provider.createPayment({ intentId: 'don9', amountSen: 100, rail: 'fpx' })).paymentId, 'refunded'), /not been paid/);
});

test('editing or deleting any stored entry breaks verification', async () => {
  const { ledger, provider, store } = setup();
  await pledgeAndPay(ledger, provider, 'don1');
  await ledger.allocate('don1', 'bill1');
  assert.equal((await ledger.verify()).ok, true);
  const original = store.entries[1];
  store.entries[1] = { ...original, amountSen: 999999 };
  assert.deepEqual(await ledger.verify(), { ok: false, brokenAt: 2 });
  store.entries[1] = original;
  store.entries.splice(0, 1);
  assert.equal((await ledger.verify()).ok, false);
});

test('the provider refuses bad amounts and unknown methods', async () => {
  const { provider } = setup();
  await assert.rejects(provider.createPayment({ intentId: 'a', amountSen: -1, rail: 'fpx' }));
  await assert.rejects(provider.createPayment({ intentId: 'a', amountSen: 100, rail: 'cash' }));
  await assert.rejects(provider.simulate('pay_missing'));
});

test('a bill is never paid more than it asks for: three RM 100 gifts on a RM 180 bill', async () => {
  const { ledger, provider } = setup();
  const totals = { bill1: 18000 };
  for (const id of ['g1', 'g2', 'g3']) {
    await pledgeAndPay(ledger, provider, id, 10000); // RM 100 by DuitNow QR, fee RM 1.50, net RM 98.50
    await ledger.allocate(id, 'bill1');
  }
  let b = ledger.bills(totals).bill1;
  assert.equal(b.netSen, 29550);
  assert.equal(b.allocatedSen, 18000, 'only the bill amount is waiting to be paid out');
  assert.equal(b.surplusSen, 11550);
  assert.deepEqual(b.shares, { g1: 9850, g2: 8150, g3: 0 });

  const first = await ledger.disburse('g1', { payee: 'clinic', payoutRef: 'P1', billTotalSen: 18000 });
  const second = await ledger.disburse('g2', { payee: 'clinic', payoutRef: 'P1', billTotalSen: 18000 });
  assert.deepEqual([first.paidOutSen, first.surplusSen], [9850, 0]);
  assert.deepEqual([second.paidOutSen, second.surplusSen], [8150, 1700]);
  await assert.rejects(ledger.disburse('g3', { payee: 'clinic', payoutRef: 'P1', billTotalSen: 18000 }), /already been paid in full/);
  b = ledger.bills(totals).bill1;
  assert.equal(b.disbursedSen, 18000, 'the clinic received exactly the bill');
  assert.equal(b.allocatedSen, 0);
  assert.equal(b.surplusSen, 11550, 'the rest is still on the ledger as surplus');
  assert.equal(ledger.state('g3'), 'allocated');
  assert.equal(b.disbursedSen + b.allocatedSen + b.surplusSen, b.netSen, 'every sen is accounted for');
});

test('payouts recorded at the same moment cannot both use the same room on a bill', async () => {
  const { ledger, provider } = setup();
  for (const id of ['g1', 'g2']) { await pledgeAndPay(ledger, provider, id, 10000); await ledger.allocate(id, 'bill1'); }
  const results = await Promise.allSettled(['g1', 'g2'].map((id) => ledger.disburse(id, { payee: 'clinic', payoutRef: 'P', billTotalSen: 10000 })));
  const sent = results.filter((r) => r.status === 'fulfilled').reduce((t, r) => t + r.value.paidOutSen, 0);
  assert.equal(sent, 10000);
  assert.equal(ledger.bills({ bill1: 10000 }).bill1.disbursedSen, 10000);
});

test('a refund gives a bill its room back, and a later gift fills it', async () => {
  const { ledger, provider } = setup();
  const { pay } = await pledgeAndPay(ledger, provider, 'g1', 10000);
  await ledger.allocate('g1', 'bill1');
  await pledgeAndPay(ledger, provider, 'g2', 10000);
  await ledger.allocate('g2', 'bill1');
  assert.deepEqual(ledger.bills({ bill1: 10000 }).bill1.shares, { g1: 9850, g2: 150 });
  const refund = await provider.simulate(pay.paymentId, 'refunded');
  await ledger.applyCallback(refund.rawBody, refund.signature);
  const b = ledger.bills({ bill1: 10000 }).bill1;
  assert.deepEqual(b.shares, { g2: 9850 });
  assert.equal(b.surplusSen, 0);
  assert.equal(b.refundedSen, 10000);
});

test('disburse refuses a bill amount that is not a whole number of sen, and an unpaid donation', async () => {
  const { ledger, provider } = setup();
  await pledgeAndPay(ledger, provider, 'g1');
  await assert.rejects(async () => ledger.disburse('g1', { payee: 'c', payoutRef: 'r', billTotalSen: 10.5 }), /whole number/);
  await assert.rejects(ledger.disburse('g1', { payee: 'c', payoutRef: 'r', billTotalSen: 5000 }), /paid cannot become disbursed/);
  await assert.rejects(ledger.disburse('nope', { payee: 'c', payoutRef: 'r' }), /Unknown donation/);
});

test('review flags: a flagged gift is settled when it is assigned; a stray payment stays open until someone answers it', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'fast', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  await ledger.flag('Submitted faster than a person can read the page.', { donationId: 'fast', amountSen: 2000 });
  assert.equal(Ledger.openFlags(ledger.entries()).length, 0, 'nothing to check while no money has arrived');
  const pay = await provider.createPayment({ intentId: 'fast', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  await ledger.applyCallback(cb.rawBody, cb.signature);
  assert.equal(Ledger.openFlags(ledger.entries()).length, 1);
  await ledger.allocate('fast', 'bill1');
  assert.equal(Ledger.openFlags(ledger.entries()).length, 0, 'approving the gift settles its flag');

  const orphan = await provider.createPayment({ intentId: 'ghost', amountSen: 5000, rail: 'fpx' });
  const cb2 = await provider.simulate(orphan.paymentId);
  const { entry } = await ledger.applyCallback(cb2.rawBody, cb2.signature);
  assert.deepEqual(Ledger.openFlags(ledger.entries()).map((f) => f.seq), [entry.seq]);
  const answer = await ledger.resolve(entry.seq, 'Refunded by hand at the provider.');
  assert.equal(answer.resolvesSeq, entry.seq);
  assert.equal(Ledger.openFlags(ledger.entries()).length, 0);
  assert.equal(await ledger.resolve(entry.seq), null, 'answering twice writes nothing');
  await assert.rejects(ledger.resolve(1), /not a flag/);
  await assert.rejects(ledger.resolve(answer.seq), /not a flag/);
  assert.equal((await ledger.verify()).ok, true);
});
