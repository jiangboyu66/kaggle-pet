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
  assert.deepEqual(ledger.bills().bill1, { pledgedSen: 0, receivedSen: 2000, feesSen: 30, allocatedSen: 0, disbursedSen: 1970, refundedSen: 0, donations: 1 });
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
