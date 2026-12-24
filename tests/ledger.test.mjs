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
  return { pay, cb, result: await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp) };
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
  assert.deepEqual(ledger.bills().bill1, { pledgedSen: 0, receivedSen: 2000, feesSen: 30, netSen: 1970, countedSen: 1970, waitingReviewSen: 0, allocatedSen: 0, disbursedSen: 1970, surplusSen: 0, refundedSen: 0, donations: 1, givers: 1, shares: {},
    heldSen: 0, carriedInSen: 0, carriedOutSen: 0, carriedUnpaidSen: 0 });
  assert.deepEqual(await ledger.verify(), { ok: true, entries: 4 });
});

test('the same callback delivered five times, at once, is applied once', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  const results = await Promise.all(Array.from({ length: 5 }, () => ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp)));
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
  await ledger.applyCallback(c1.rawBody, c1.signature, c1.timestamp);
  assert.equal((await ledger.applyCallback(c2.rawBody, c2.signature, c2.timestamp)).status, 'duplicate');
});

test('a callback with a bad signature, an edited body, or a missing field is rejected and writes nothing', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  await assert.rejects(ledger.applyCallback(cb.rawBody, 'deadbeef', cb.timestamp), /signature/);
  await assert.rejects(ledger.applyCallback(cb.rawBody.replace('2000', '9000'), cb.signature, cb.timestamp), /signature/);
  await assert.rejects(ledger.applyCallback(cb.rawBody, undefined, cb.timestamp), /signature/);
  await assert.rejects(verifyEvent('{"id":"e"}', await (async () => { const { hmacHex } = await import('../site/js/core/crypto.js'); return hmacHex(SECRET, '{"id":"e"}'); })(), SECRET), /missing/);
  assert.equal(ledger.entries().length, 1);
});

test('a signed payment with no pledge, or for the wrong amount, goes to review and moves no balance', async () => {
  const { ledger, provider } = setup();
  const orphan = await provider.createPayment({ intentId: 'ghost', amountSen: 5000, rail: 'fpx' });
  const cb = await provider.simulate(orphan.paymentId);
  assert.equal((await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp)).status, 'review');
  await ledger.pledge({ donationId: 'don2', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'fpx' });
  const wrong = await provider.createPayment({ intentId: 'don2', amountSen: 100, rail: 'fpx' });
  const cb2 = await provider.simulate(wrong.paymentId);
  assert.equal((await ledger.applyCallback(cb2.rawBody, cb2.signature, cb2.timestamp)).status, 'review');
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
  assert.equal((await ledger.applyCallback(refund.rawBody, refund.signature, refund.timestamp)).status, 'review'); // money already left
  assert.equal(ledger.state('don3'), 'disbursed');
});

test('refund before payout, and a failed payment', async () => {
  const { ledger, provider } = setup();
  const { pay } = await pledgeAndPay(ledger, provider, 'don1');
  const refund = await provider.simulate(pay.paymentId, 'refunded');
  assert.equal((await ledger.applyCallback(refund.rawBody, refund.signature, refund.timestamp)).status, 'applied');
  assert.equal(ledger.state('don1'), 'refunded');
  assert.equal(ledger.bills().bill1.receivedSen, 0);
  assert.equal(ledger.bills().bill1.refundedSen, 2000);
  await ledger.pledge({ donationId: 'don2', amountSen: 3000, donorId: 'd2', appealId: 'ap2', billId: 'bill1', rail: 'fpx' });
  const p = await provider.createPayment({ intentId: 'don2', amountSen: 3000, rail: 'fpx' });
  const failed = await provider.simulate(p.paymentId, 'failed');
  await ledger.applyCallback(failed.rawBody, failed.signature, failed.timestamp);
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
  await ledger.applyCallback(refund.rawBody, refund.signature, refund.timestamp);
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
  await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  assert.equal(Ledger.openFlags(ledger.entries()).length, 1);
  await ledger.allocate('fast', 'bill1');
  assert.equal(Ledger.openFlags(ledger.entries()).length, 0, 'approving the gift settles its flag');

  const orphan = await provider.createPayment({ intentId: 'ghost', amountSen: 5000, rail: 'fpx' });
  const cb2 = await provider.simulate(orphan.paymentId);
  const { entry } = await ledger.applyCallback(cb2.rawBody, cb2.signature, cb2.timestamp);
  assert.deepEqual(Ledger.openFlags(ledger.entries()).map((f) => f.seq), [entry.seq]);
  const answer = await ledger.resolve(entry.seq, 'Refunded by hand at the provider.');
  assert.equal(answer.resolvesSeq, entry.seq);
  assert.equal(Ledger.openFlags(ledger.entries()).length, 0);
  assert.equal(await ledger.resolve(entry.seq), null, 'answering twice writes nothing');
  await assert.rejects(ledger.resolve(1), /not a flag/);
  await assert.rejects(ledger.resolve(answer.seq), /not a flag/);
  assert.equal((await ledger.verify()).ok, true);
});

// ---------- what counts towards a bill, and when money may leave ----------

test('a gift that is waiting for a person is not counted towards its bill until it is assigned', async () => {
  const { ledger, provider } = setup();
  await pledgeAndPay(ledger, provider, 'don1');
  let b = ledger.bills({ bill1: 5000 }).bill1;
  assert.deepEqual([b.netSen, b.countedSen, b.waitingReviewSen, b.givers], [1970, 0, 1970, 0]);
  await ledger.allocate('don1', 'bill1');
  b = ledger.bills({ bill1: 5000 }).bill1;
  assert.deepEqual([b.netSen, b.countedSen, b.waitingReviewSen, b.givers], [1970, 1970, 0, 1]);
  // A second gift from the same donor is more money, not another giver.
  await pledgeAndPay(ledger, provider, 'don2');
  await ledger.allocate('don2', 'bill1');
  b = ledger.bills({ bill1: 5000 }).bill1;
  assert.deepEqual([b.countedSen, b.donations, b.givers], [3940, 2, 1]);
});

test('no payout is recorded while the stored history does not match its fingerprints', async () => {
  const { store, ledger, provider } = setup();
  await pledgeAndPay(ledger, provider, 'don1');
  await ledger.allocate('don1', 'bill1');
  const original = store.entries[0];
  store.entries[0] = { ...original, amountSen: 20000 };          // someone edits the database directly
  await assert.rejects(ledger.disburse('don1', { payee: 'clinic1', payoutRef: 'TRF-1' }), /does not match its fingerprint/);
  assert.equal(ledger.state('don1'), 'allocated');
  store.entries[0] = original;
  await ledger.disburse('don1', { payee: 'clinic1', payoutRef: 'TRF-1' });
  assert.equal(ledger.state('don1'), 'disbursed');
});

test('a tip for the platform is kept apart from the bill, and carries its own share of the fee', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 5200, tipSen: 200, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 5200, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);                       // fee: 1.5% of 5200 = 78
  assert.deepEqual(Ledger.split(ledger.entries(), 'don1'), { gift: 4925, tip: 197, fee: 78, charged: 5200 });
  await ledger.allocate('don1', 'bill1');
  const b = ledger.bills().bill1;
  assert.deepEqual([b.receivedSen, b.feesSen, b.netSen, b.countedSen], [5000, 75, 4925, 4925]);
  assert.deepEqual(Ledger.platformTips(ledger.entries()), { tipsSen: 197, donations: 1 });
  await ledger.disburse('don1', { payee: 'clinic1', payoutRef: 'TRF-1' });
  assert.equal(ledger.entries().at(-1).paidOutSen, 4925);                     // the clinic gets the gift, never the tip
  await assert.rejects(ledger.pledge({ donationId: 'don2', amountSen: 200, tipSen: 200, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' }), /tip/);
  assert.deepEqual(Ledger.giftsByDonor(ledger.entries()).get('d1').map((g) => g.amountSen), [5000]);
});

test('a refunded gift takes its tip back with it', async () => {
  const { ledger, provider } = setup();
  await ledger.pledge({ donationId: 'don1', amountSen: 5200, tipSen: 200, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 5200, rail: 'duitnow_qr' });
  let cb = await provider.simulate(pay.paymentId);
  await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  cb = await provider.simulate(pay.paymentId, 'refunded');
  await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  assert.deepEqual(Ledger.platformTips(ledger.entries()), { tipsSen: 0, donations: 0 });
  assert.equal(Ledger.giftsByDonor(ledger.entries()).size, 0);
});

test('a checkout that was opened and left is closed after the time limit, and a late payment for it goes to a person', async () => {
  let t = 0;
  const store = new MemoryStore();
  const ledger = new Ledger({ store, secret: SECRET, now: () => t });
  const provider = new SandboxProvider({ secret: SECRET, now: () => t });
  await ledger.pledge({ donationId: 'old', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  const pay = await provider.createPayment({ intentId: 'old', amountSen: 2000, rail: 'duitnow_qr' });
  t = 20 * 60_000;
  await ledger.pledge({ donationId: 'new', amountSen: 2000, donorId: 'd2', appealId: 'ap2', billId: 'bill1', rail: 'duitnow_qr' });
  t = 31 * 60_000;
  assert.equal(await ledger.expirePledges(30 * 60_000), 1);
  assert.equal(ledger.state('old'), 'failed');
  assert.equal(ledger.state('new'), 'pledged');
  assert.equal(await ledger.expirePledges(30 * 60_000), 0);                   // running it again changes nothing
  const cb = await provider.simulate(pay.paymentId);
  assert.equal((await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp)).status, 'review');
  assert.equal(ledger.bills().bill1.netSen, 0);
});

// ---------- vet bills ----------

const BILL = { billId: 'b1', animal: 'Milo', kind: 'dog', need: 'Tick fever treatment', story: 'Found by a market.', clinic: 'Klinik Satu', invoiceNo: 'INV-77', rescuer: 'Aina', totalSen: 48000 };
const CHECKS = { invoiceSeen: true, clinicConfirmed: true, amountMatches: true };
function strictSetup(bills = []) {
  let t = 1_000;
  const now = () => (t += 1);
  const ledger = new Ledger({ store: new MemoryStore(), secret: SECRET, now, bills, strictBills: true });
  return { ledger, provider: new SandboxProvider({ secret: SECRET, now }) };
}

test('a bill cannot receive a gift until someone other than its rescuer has verified it', async () => {
  const { ledger, provider } = strictSetup();
  const pledge = (id, billId = 'b1') => ledger.pledge({ donationId: id, amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId, rail: 'duitnow_qr' });
  await assert.rejects(pledge('don0', 'nope'), /not on file/);
  await ledger.submitBill(BILL);
  assert.equal(ledger.registry().get('b1').status, 'submitted');
  await assert.rejects(pledge('don1'), /has not been checked/);
  await assert.rejects(ledger.verifyBill('b1', { by: 'aina', checks: CHECKS }), /cannot be checked by the rescuer/);
  await assert.rejects(ledger.verifyBill('b1', { by: 'Officer', checks: { ...CHECKS, clinicConfirmed: false } }), /clinic confirmed/);
  await assert.rejects(ledger.verifyBill('b1', { by: ' ', checks: CHECKS }), /who checked/);
  await ledger.verifyBill('b1', { by: 'Officer', checks: CHECKS });
  await assert.rejects(ledger.verifyBill('b1', { by: 'Officer', checks: CHECKS }), /already verified/);
  const bill = ledger.registry().get('b1');
  assert.deepEqual([bill.status, bill.verifiedBy, bill.animal, bill.totalSen], ['verified', 'Officer', 'Milo', 48000]);
  await pledge('don1');
  const pay = await provider.createPayment({ intentId: 'don1', amountSen: 2000, rail: 'duitnow_qr' });
  const cb = await provider.simulate(pay.paymentId);
  await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  await ledger.allocate('don1', 'b1');
  // Money for a bill goes to the clinic named on it and to nobody else.
  await assert.rejects(ledger.disburse('don1', { payee: 'Aina', payoutRef: 'TRF-1' }), /only be paid to Klinik Satu/);
  await ledger.disburse('don1', { payee: 'Klinik Satu', payoutRef: 'TRF-1' });
  assert.equal(ledger.bills().b1.disbursedSen, 1970);
  assert.deepEqual(await ledger.verify(), { ok: true, entries: 6 });
});

test('the same invoice cannot be put on file twice, a rescuer has a limit of unpaid bills, and bad bills are refused', async () => {
  const { ledger } = strictSetup([{ id: 'seed', animal: 'Oyen', kind: 'cat', need: 'Surgery', clinic: 'Klinik Dua', invoiceNo: 'A-1', rescuer: 'Shelter C', totalSen: 10000 }]);
  assert.equal(ledger.registry().get('seed').status, 'verified');           // bills given at set-up count as checked
  await assert.rejects(ledger.submitBill({ ...BILL, billId: 'x', clinic: 'klinik dua', invoiceNo: 'a 1' }), /already on file, for Oyen/);
  await ledger.submitBill(BILL);
  await assert.rejects(ledger.submitBill(BILL), /id is already on file/);
  await assert.rejects(ledger.submitBill({ ...BILL, billId: 'b2' }), /Invoice INV-77 from Klinik Satu is already on file/);
  await ledger.submitBill({ ...BILL, billId: 'b2', invoiceNo: 'INV-78' });
  await ledger.submitBill({ ...BILL, billId: 'b3', invoiceNo: 'INV-79' });
  await assert.rejects(ledger.submitBill({ ...BILL, billId: 'b4', invoiceNo: 'INV-80' }), /already has 3 unpaid bills/);
  // What was paid on an invoice before is kept beside the bill, for the checker. The bill itself is what the clinic is still owed.
  const other = { ...BILL, billId: 'p1', rescuer: 'Rescuer P', invoiceNo: 'INV-90' };
  await assert.rejects(ledger.submitBill({ ...other, alreadyPaidSen: -1 }), /already paid to the clinic must be between/);
  await assert.rejects(ledger.submitBill({ ...other, alreadyPaidSen: 12.5 }), /already paid to the clinic must be between/);
  await ledger.submitBill({ ...other, alreadyPaidSen: 14000 });
  assert.equal(ledger.registry().get('p1').alreadyPaidSen, 14000);
  assert.equal(ledger.registry().get('p1').totalSen, BILL.totalSen, 'the amount to raise is not changed by it');
  await ledger.submitBill({ ...other, billId: 'p2', invoiceNo: 'INV-91', alreadyPaidSen: 0 });
  assert.equal('alreadyPaidSen' in ledger.entries().at(-1), false, 'nothing is written when nothing was paid, so older bills read the same');
  await ledger.rejectBill('b3', { by: 'Officer', reason: 'The clinic does not know this invoice.' });
  await ledger.submitBill({ ...BILL, billId: 'b4', invoiceNo: 'INV-80' });  // a bill that was turned down frees its place
  await ledger.submitBill({ ...BILL, billId: 'b5', invoiceNo: 'INV-79', rescuer: 'Someone else' }); // and its invoice number
  for (const [patch, why] of [[{ animal: ' ' }, /animal/], [{ invoiceNo: '' }, /invoice number/], [{ totalSen: 500 }, /between RM 10/], [{ totalSen: 12.5 }, /between RM 10/], [{ totalSen: 9e9 }, /between RM 10/]]) {
    await assert.rejects(ledger.submitBill({ ...BILL, billId: 'bad', rescuer: 'New', invoiceNo: 'Z', ...patch }), why);
  }
  await assert.rejects(ledger.rejectBill('b2', { by: 'Officer' }), /and why/);
  await assert.rejects(ledger.pledge({ donationId: 'don1', amountSen: 2000, donorId: 'd1', appealId: 'ap1', billId: 'b3', rail: 'duitnow_qr' }), /turned down/);
  await ledger.billUpdate('seed', { by: 'Shelter C', text: '  Oyen   went home today. ' });
  assert.deepEqual(ledger.registry().get('seed').updates.map((u) => u.text), ['Oyen went home today.']);
  await assert.rejects(ledger.billUpdate('nope', { by: 'x', text: 'y' }), /Unknown bill/);
  assert.equal((await ledger.verify()).ok, true);
});

test('a bill on file caps its own payouts without being told the amount', async () => {
  const { ledger, provider } = strictSetup([{ id: 'small', animal: 'Kopi', kind: 'kitten', need: 'Medicine', clinic: 'Klinik Tiga', invoiceNo: 'K-1', rescuer: 'Shelter C', totalSen: 3000 }]);
  for (const id of ['g1', 'g2']) {
    await ledger.pledge({ donationId: id, amountSen: 2000, donorId: id, appealId: 'ap-' + id, billId: 'small', rail: 'duitnow_qr' });
    const pay = await provider.createPayment({ intentId: id, amountSen: 2000, rail: 'duitnow_qr' });
    const cb = await provider.simulate(pay.paymentId);
    await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await ledger.allocate(id, 'small');
  }
  assert.deepEqual(ledger.bills().small.shares, { g1: 1970, g2: 1030 });
  await ledger.disburse('g1', { payee: 'Klinik Tiga', payoutRef: 'T1' });
  await ledger.disburse('g2', { payee: 'Klinik Tiga', payoutRef: 'T2' });
  const b = ledger.bills().small;
  assert.deepEqual([b.disbursedSen, b.surplusSen], [3000, 940]);
});

test('a donor who asks not to be contacted is recorded once', async () => {
  const { ledger } = setup();
  assert.ok(await ledger.optOut('d1', 'ap1'));
  assert.equal(await ledger.optOut('d1', 'ap2'), null);
  await assert.rejects(ledger.optOut('', 'ap1'), /Unknown donor/);
  // The donor can take it back from their own link. Both wishes stay on the record, and the latest one counts.
  assert.equal(await ledger.optIn('d2', 'ap9'), null, 'nothing to take back');
  assert.equal((await ledger.optIn('d1', 'ap1')).type, 'optin');
  assert.equal(Ledger.optedOut(ledger.entries()).has('d1'), false);
  assert.equal(await ledger.optIn('d1', 'ap1'), null);
  assert.ok(await ledger.optOut('d1', 'ap1'));
  assert.equal(Ledger.optedOut(ledger.entries()).has('d1'), true);
  assert.deepEqual(ledger.entries().filter((e) => /^opt/.test(e.type)).map((e) => e.type), ['optout', 'optin', 'optout']);
  await assert.rejects(ledger.optIn('', 'ap1'), /Unknown donor/);
  assert.deepEqual([...Ledger.optedOut(ledger.entries())], ['d1']);
  assert.equal((await ledger.verify()).ok, true);
});

test('writes from two ledgers on one store wait for each other when a lock is given', async () => {
  const store = new MemoryStore();
  let chain = Promise.resolve();
  const lock = (fn) => { const run = chain.then(fn); chain = run.catch(() => {}); return run; }; // stands in for the browser's Web Locks
  const a = new Ledger({ store, secret: SECRET, lock }), b = new Ledger({ store, secret: SECRET, lock });
  await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).pledge({ donationId: 'don' + i, amountSen: 1000 + i, donorId: 'd', appealId: 'ap', billId: 'bill1', rail: 'duitnow_qr' })));
  assert.deepEqual(await a.verify(), { ok: true, entries: 10 });
});

test('money above a bill is used for the same rescuer’s next bill, by a recorded step, once the first payout is final', async () => {
  const first = { id: 'first', animal: 'Tompok', kind: 'cat', need: 'Stitches', clinic: 'Klinik Satu', invoiceNo: 'T-1', rescuer: 'Kak Zainab', totalSen: 10000 };
  const other = { id: 'other', animal: 'Kopi', kind: 'kitten', need: 'Medicine', clinic: 'Klinik Tiga', invoiceNo: 'K-1', rescuer: 'Shelter C', totalSen: 5000 };
  const store = new MemoryStore();
  let t = 1_000;
  const now = () => (t += 1);
  const ledger = new Ledger({ store, secret: SECRET, now, bills: [first, other], strictBills: true }), provider = new SandboxProvider({ secret: SECRET, now });
  const give = async (id, billId, amountSen) => {
    await ledger.pledge({ donationId: id, amountSen, donorId: id, appealId: 'ap-' + id, billId, rail: 'duitnow_qr' });
    const pay = await provider.createPayment({ intentId: id, amountSen, rail: 'duitnow_qr' });
    const cb = await provider.simulate(pay.paymentId);
    await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await ledger.allocate(id, billId);
  };
  await give('g1', 'first', 30000);                                  // RM 300, fee RM 4.50: RM 295.50 for a RM 100 bill
  await ledger.submitBill({ ...BILL, billId: 'next', animal: 'Comot', clinic: 'Klinik Dua', invoiceNo: 'T-2', rescuer: 'kak  zainab.', totalSen: 22000 });
  await assert.rejects(ledger.carry('first', 'next', { by: 'Officer' }), /bill that has been checked/);
  await ledger.verifyBill('next', { by: 'Officer', checks: CHECKS });

  // Until the first clinic is paid the amount above the bill is not final, so it cannot be moved.
  assert.deepEqual([ledger.bills().first.surplusSen, ledger.bills().first.heldSen], [19550, 0]);
  await assert.rejects(ledger.carry('first', 'next', { by: 'Officer' }), /becomes free once the payout/);
  await ledger.disburse('g1', { payee: 'Klinik Satu', payoutRef: 'P1' });
  assert.equal(ledger.bills().first.heldSen, 19550);

  await assert.rejects(ledger.carry('first', 'first', { by: 'Officer' }), /bill it came from/);
  await assert.rejects(ledger.carry('first', 'next', { by: ' . ' }), /who is recording/);
  await assert.rejects(ledger.carry('first', 'other', { by: 'Officer' }), /only be used for another bill of Kak Zainab/);
  await assert.rejects(ledger.carry('first', 'nope', { by: 'Officer' }), /Unknown bill/);
  const kept = store.entries[0];
  store.entries[0] = { ...kept, amountSen: 1 };                       // an edited history stops the move
  await assert.rejects(ledger.carry('first', 'next', { by: 'Officer' }), /No money is reassigned/);
  store.entries[0] = kept;

  const moved = await ledger.carry('first', 'next', { by: 'Officer' });
  assert.deepEqual([moved.type, moved.amountSen, moved.fromBillId, moved.billId], ['carried', 19550, 'first', 'next']);
  let b = ledger.bills();
  assert.deepEqual([b.first.heldSen, b.first.carriedOutSen, b.first.surplusSen, b.first.disbursedSen], [0, 19550, 19550, 10000]);
  assert.deepEqual([b.next.countedSen, b.next.carriedInSen, b.next.carriedUnpaidSen, b.next.allocatedSen, b.next.disbursedSen], [19550, 19550, 19550, 19550, 0]);
  await assert.rejects(ledger.carry('first', 'next', { by: 'Officer' }), /Nothing from Tompok/); // a second click moves nothing

  // A later gift to the second bill has only the room that is left: RM 220 less the RM 195.50 carried in.
  await give('g2', 'next', 10000);                                    // RM 98.50 after the fee
  b = ledger.bills();
  assert.deepEqual(b.next.shares, { g2: 2450 });
  assert.equal(b.next.surplusSen, 7400);

  await assert.rejects(ledger.disburseCarried('next', { payee: 'Kak Zainab', payoutRef: 'P2' }), /only be paid to Klinik Dua/);
  const paid = await ledger.disburseCarried('next', { payee: 'Klinik Dua', payoutRef: 'P2' });
  assert.deepEqual([paid.type, paid.paidOutSen], ['carry-disbursed', 19550]);
  await assert.rejects(ledger.disburseCarried('next', { payee: 'Klinik Dua', payoutRef: 'P2' }), /No carried-over money/);
  const g2 = await ledger.disburse('g2', { payee: 'Klinik Dua', payoutRef: 'P3' });
  assert.deepEqual([g2.paidOutSen, g2.surplusSen], [2450, 7400]);
  b = ledger.bills();
  assert.equal(b.next.disbursedSen, 22000, 'the second clinic received exactly its bill');
  assert.deepEqual([b.next.allocatedSen, b.next.carriedUnpaidSen, b.next.heldSen], [0, 0, 7400]);
  assert.equal(b.first.disbursedSen + b.next.disbursedSen + b.next.heldSen, 29550 + 9850, 'every sen of both gifts is at a clinic or held');
  assert.equal((await ledger.verify()).ok, true);
});

test('money carried to a bill that already has gifts waiting is capped at what the bill still needs', async () => {
  const first = { id: 'first', animal: 'Tompok', kind: 'cat', need: 'Stitches', clinic: 'Klinik Satu', invoiceNo: 'T-1', rescuer: 'Kak Zainab', totalSen: 10000 };
  const next = { id: 'next', animal: 'Comot', kind: 'cat', need: 'Spay', clinic: 'Klinik Dua', invoiceNo: 'T-2', rescuer: 'Kak Zainab', totalSen: 12000 };
  const { ledger, provider } = strictSetup([first, next]);
  for (const [id, billId, amountSen] of [['g1', 'first', 30000], ['g2', 'next', 10000]]) {
    await ledger.pledge({ donationId: id, amountSen, donorId: id, appealId: 'ap-' + id, billId, rail: 'duitnow_qr' });
    const pay = await provider.createPayment({ intentId: id, amountSen, rail: 'duitnow_qr' });
    const cb = await provider.simulate(pay.paymentId);
    await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await ledger.allocate(id, billId);
  }
  await ledger.disburse('g1', { payee: 'Klinik Satu', payoutRef: 'P1' });
  const moved = await ledger.carry('first', 'next', { by: 'Officer' }); // RM 195.50 is free; the bill needs RM 120 less the RM 98.50 already given
  assert.equal(moved.amountSen, 2150);
  const b = ledger.bills();
  assert.deepEqual([b.first.heldSen, b.next.countedSen, b.next.allocatedSen, b.next.surplusSen], [17400, 12000, 12000, 0]);
  assert.deepEqual(b.next.shares, { g2: 9850 });
  await assert.rejects(ledger.carry('first', 'next', { by: 'Officer' }), /already covered/);
  await ledger.disburse('g2', { payee: 'Klinik Dua', payoutRef: 'P2' });
  await ledger.disburseCarried('next', { payee: 'Klinik Dua', payoutRef: 'P2' });
  assert.equal(ledger.bills().next.disbursedSen, 12000);
});

test('typed names are compared without case, spaces or punctuation: the checker, and the limit of unpaid bills', async () => {
  const { ledger } = strictSetup();
  await ledger.submitBill(BILL);                                      // the rescuer is "Aina"
  for (const by of ['aina', ' AINA ', 'A i n a', 'Aina.', 'Aina\u00a0', '\uff21\uff49\uff4e\uff41']) {
    await assert.rejects(ledger.verifyBill('b1', { by, checks: CHECKS }), /cannot be checked by the rescuer/, JSON.stringify(by));
  }
  await assert.rejects(ledger.verifyBill('b1', { by: '...', checks: CHECKS }), /who checked/);
  await ledger.submitBill({ ...BILL, billId: 'b2', invoiceNo: 'INV-78', rescuer: 'Aina.' });
  await ledger.submitBill({ ...BILL, billId: 'b3', invoiceNo: 'INV-79', rescuer: 'AINA' });
  await assert.rejects(ledger.submitBill({ ...BILL, billId: 'b4', invoiceNo: 'INV-80', rescuer: ' a ina ' }), /already has 3 unpaid bills/);
});

test('whoever checks an invoice that was turned down before is told what happened', async () => {
  const { ledger } = strictSetup();
  await ledger.submitBill(BILL);
  await ledger.rejectBill('b1', { by: 'Officer', reason: 'The clinic has no record of it.' });
  await ledger.submitBill({ ...BILL, billId: 'b2', invoiceNo: 'inv 77', totalSen: 480000 }); // the same invoice again, at ten times the amount
  assert.deepEqual(ledger.registry().get('b2').turnedDownBefore.map((x) => [x.by, x.why, x.totalSen]), [['Officer', 'The clinic has no record of it.', 48000]]);
  assert.equal(ledger.registry().get('b1').turnedDownBefore, undefined);
  await ledger.submitBill({ ...BILL, billId: 'b3', invoiceNo: 'INV-90' });
  assert.equal(ledger.registry().get('b3').turnedDownBefore, undefined);
});

test('“not this time” is recorded once per appeal and closes nothing else', async () => {
  const ledger = new Ledger({ store: new MemoryStore(), secret: 's' });
  const first = await ledger.skip('d1', 'ap1');
  assert.equal(first.type, 'skipped');
  assert.equal(await ledger.skip('d1', 'ap1'), null, 'a second tap adds nothing');
  await ledger.skip('d1', 'ap2');
  assert.deepEqual([...Ledger.skipped(ledger.entries())], ['ap1', 'ap2']);
  assert.equal(Ledger.optedOut(ledger.entries()).size, 0, 'skipping one appeal is not asking never to be contacted');
  await assert.rejects(() => ledger.skip('d1', ''), /Unknown appeal/);
  assert.ok((await ledger.verify()).ok);
});

// ---------- what a payment must say before it counts ----------
function payeeSetup({ payee = 'org-collection' } = {}) {
  let t = 1_700_000_000_000;
  const clock = { now: () => (t += 1), skip: (ms) => { t += ms; } };
  const store = new MemoryStore();
  const ledger = new Ledger({ store, secret: SECRET, now: clock.now, expect: { currency: 'MYR', payee: 'org-collection' }, deliveryToleranceMs: 5 * 60_000 });
  const provider = new SandboxProvider({ secret: SECRET, now: clock.now, payee });
  return { store, ledger, provider, clock };
}
async function openPledge(ledger, provider, id = 'don1', amountSen = 2000) {
  await ledger.pledge({ donationId: id, amountSen, donorId: 'd1', appealId: 'ap1', billId: 'bill1', rail: 'duitnow_qr' });
  return provider.createPayment({ intentId: id, amountSen, rail: 'duitnow_qr', reference: 'bill1' });
}
const signedEvent = async (event, at) => {
  const { hmacHex, canonical } = await import('../site/js/core/crypto.js');
  const rawBody = canonical(event);
  return { rawBody, timestamp: at, signature: await hmacHex(SECRET, `${at}.${rawBody}`) };
};

test('a delivery is bound to the time it was signed: an old one is refused, a moved time breaks the signature, a fresh retry is a duplicate', async () => {
  const { ledger, provider, clock } = payeeSetup();
  const pay = await openPledge(ledger, provider);
  const first = await provider.simulate(pay.paymentId);
  await assert.rejects(ledger.applyCallback(first.rawBody, first.signature), /signature/, 'a delivery without its signing time is not accepted');
  await assert.rejects(ledger.applyCallback(first.rawBody, first.signature, first.timestamp + 60_000), /signature/, 'the time cannot be changed without the key');
  clock.skip(6 * 60_000);
  await assert.rejects(ledger.applyCallback(first.rawBody, first.signature, first.timestamp), /too long ago/);
  assert.equal(ledger.state('don1'), 'pledged', 'nothing was applied');
  const retry = await provider.simulate(pay.paymentId); // the provider sends the same event again, signed now
  assert.equal(JSON.parse(retry.rawBody).id, JSON.parse(first.rawBody).id);
  assert.notEqual(retry.signature, first.signature);
  assert.equal((await ledger.applyCallback(retry.rawBody, retry.signature, retry.timestamp)).status, 'applied');
  const again = await provider.simulate(pay.paymentId);
  assert.equal((await ledger.applyCallback(again.rawBody, again.signature, again.timestamp)).status, 'duplicate');
  assert.equal(ledger.entries().filter((e) => e.type === 'paid').length, 1);
});

test('money in another currency or paid to another account is not counted: it goes to a person', async () => {
  for (const [change, words] of [[{ currency: 'USD' }, /is in USD, not MYR/], [{ currency: undefined }, /unnamed currency/], [{ payee: 'someone-else' }, /not the collecting organisation/]]) {
    const { ledger, provider, clock } = payeeSetup();
    const pay = await openPledge(ledger, provider);
    const good = JSON.parse((await provider.simulate(pay.paymentId)).rawBody);
    const cb = await signedEvent({ ...good, id: 'evt_changed', ...change }, clock.now());
    const r = await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    assert.equal(r.status, 'review');
    assert.match(r.entry.reason, words);
    assert.equal(ledger.state('don1'), 'pledged');
    assert.equal(ledger.bills()['bill1'].netSen, 0);
  }
  // A provider set up with the wrong account is caught the same way.
  const { ledger, provider } = payeeSetup({ payee: 'a-personal-account' });
  const pay = await openPledge(ledger, provider);
  const cb = await provider.simulate(pay.paymentId);
  assert.equal((await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp)).status, 'review');
});

test('a refund of part of a payment is not applied: the gift stays as it is and a person is told', async () => {
  const { ledger, provider, clock } = payeeSetup();
  const pay = await openPledge(ledger, provider, 'don1', 5000);
  const paid = await provider.simulate(pay.paymentId);
  await ledger.applyCallback(paid.rawBody, paid.signature, paid.timestamp);
  const full = JSON.parse((await provider.simulate(pay.paymentId, 'refunded')).rawBody);
  const part = await signedEvent({ ...full, id: 'evt_part', amountSen: 2000 }, clock.now());
  const r = await ledger.applyCallback(part.rawBody, part.signature, part.timestamp);
  assert.equal(r.status, 'review');
  assert.match(r.entry.reason, /partial refund is not applied automatically/);
  assert.equal(ledger.state('don1'), 'paid');
  assert.equal(Ledger.openFlags(ledger.entries()).length, 1, 'it waits for a person');
  const whole = await signedEvent(full, clock.now());
  assert.equal((await ledger.applyCallback(whole.rawBody, whole.signature, whole.timestamp)).status, 'applied');
  assert.equal(ledger.state('don1'), 'refunded');
});

test('events out of order never move money: success after failure, refund before payment, a second success', async () => {
  const { ledger, provider, clock } = payeeSetup();
  const pay = await openPledge(ledger, provider);
  const template = { type: 'payment.succeeded', paymentId: pay.paymentId, intentId: 'don1', amountSen: 2000, currency: 'MYR', payee: 'org-collection', rail: 'duitnow_qr', feeSen: 30, sandbox: true };
  const send = async (event) => { const cb = await signedEvent(event, clock.now()); return ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp); };
  assert.equal((await send({ ...template, id: 'e1', type: 'payment.refunded' })).status, 'review', 'a refund before any payment');
  assert.equal((await send({ ...template, id: 'e2', type: 'payment.failed', feeSen: 0 })).status, 'applied');
  const late = await send({ ...template, id: 'e3' });
  assert.equal(late.status, 'review', 'a payment for a pledge that was already closed');
  assert.match(late.entry.reason, /arrived while the donation was failed/);
  assert.equal(ledger.bills()['bill1'].netSen, 0);
  const b = payeeSetup(), pay2 = await openPledge(b.ledger, b.provider);
  const ok = await b.provider.simulate(pay2.paymentId);
  await b.ledger.applyCallback(ok.rawBody, ok.signature, ok.timestamp);
  const second = await signedEvent({ ...JSON.parse(ok.rawBody), id: 'evt_second_success' }, b.clock.now());
  assert.equal((await b.ledger.applyCallback(second.rawBody, second.signature, second.timestamp)).status, 'review', 'a different event claiming the same payment again');
  assert.equal(b.ledger.entries().filter((e) => e.type === 'paid').length, 1);
});

test('a gift its bill no longer needs is set aside whole, and all the money above the bill can be carried on', async () => {
  // The case a reviewer reported: a RM 320 bill, RM 322 by online banking (flat fee RM 1.25) and then RM 20 by QR (1.5%).
  const bella = { id: 'bella', animal: 'Bella', kind: 'dog', need: 'Surgery', clinic: 'Klinik Satu', invoiceNo: 'B-1', rescuer: 'Aina', totalSen: 32000 };
  const next = { id: 'next', animal: 'Oyen', kind: 'cat', need: 'Dental', clinic: 'Klinik Dua', invoiceNo: 'B-2', rescuer: 'Aina', totalSen: 50000 };
  const { ledger, provider } = strictSetup([bella, next]);
  const give = async (id, billId, amountSen, rail) => {
    await ledger.pledge({ donationId: id, amountSen, donorId: id, appealId: 'ap-' + id, billId, rail });
    const pay = await provider.createPayment({ intentId: id, amountSen, rail });
    const cb = await provider.simulate(pay.paymentId);
    await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await ledger.allocate(id, billId);
    return pay;
  };
  await give('g1', 'bella', 32200, 'fpx');
  const second = await give('g2', 'bella', 2000, 'duitnow_qr');
  let b = ledger.bills().bella;
  assert.deepEqual([b.netSen, b.shares.g1, b.shares.g2, b.surplusSen, b.heldSen], [34045, 32000, 0, 2045, 0]);
  assert.equal(ledger.state('g2'), 'allocated', 'until the clinic is paid the second gift could still be needed, so it waits');

  const paid = await ledger.disburse('g1', { payee: 'Klinik Satu', payoutRef: 'P1' });
  assert.deepEqual([paid.paidOutSen, paid.surplusSen], [32000, 75]);
  const lines = ledger.entries().filter((e) => e.donationId === 'g2').map((e) => e.type);
  assert.deepEqual(lines, ['pledged', 'paid', 'allocated', 'kept'], 'the payout that completes the bill sets the other gift aside in the same step');
  const kept = ledger.entries().at(-1);
  assert.deepEqual([kept.type, kept.billId, kept.amountSen, kept.surplusSen, kept.payee], ['kept', 'bella', 2000, 1970, undefined], 'no payout is written for it');
  b = ledger.bills().bella;
  assert.deepEqual([b.disbursedSen, b.allocatedSen, b.surplusSen, b.heldSen, b.shares], [32000, 0, 2045, 2045, {}]);
  assert.equal(b.disbursedSen + b.heldSen, b.netSen, 'every sen is at the clinic or free for the next bill: nothing is stranded');

  // A set-aside gift is final. It cannot be paid out, refunded by a bank event, or set aside twice.
  await assert.rejects(ledger.disburse('g2', { payee: 'Klinik Satu', payoutRef: 'P2' }), /is kept cannot become disbursed/);
  const refund = await provider.simulate(second.paymentId, 'refunded');
  assert.equal((await ledger.applyCallback(refund.rawBody, refund.signature, refund.timestamp)).status, 'review', 'a refund the bank made anyway goes to a person');
  assert.equal(ledger.state('g2'), 'kept');
  assert.match(Ledger.refundRefusal(ledger.entries(), 'g2'), /set aside for the rescuer’s next bill/);
  assert.match(Ledger.refundRefusal(ledger.entries(), 'g1'), /already been paid to the clinic/);
  assert.equal(await ledger.expirePledges(30 * 60_000), 0, 'the routine pass finds nothing more to do');

  const moved = await ledger.carry('bella', 'next', { by: 'Officer' });
  assert.equal(moved.amountSen, 2045, 'all of it moves, not only the RM 0.75 left over from the first gift');
  await assert.rejects(ledger.carry('bella', 'next', { by: 'Officer' }), /Nothing from Bella/);
  const all = ledger.bills();
  assert.deepEqual([all.bella.heldSen, all.bella.carriedOutSen, all.next.carriedInSen, all.next.countedSen], [0, 2045, 2045, 2045]);

  // A gift that is paid after the clinic has its money is set aside the moment it is assigned.
  await give('g3', 'bella', 1000, 'duitnow_qr');
  assert.equal(ledger.state('g3'), 'kept');
  assert.equal(ledger.bills().bella.heldSen, 985);
  assert.equal(Ledger.giftsByDonor(ledger.entries()).get('g3').length, 1, 'it still counts as a gift from that donor');
  assert.equal((await ledger.verify()).ok, true);
});

test('gifts are set aside only once the bill is covered by money that is final, in any order of payouts', async () => {
  const bill = { id: 'b', animal: 'Kopi', kind: 'cat', need: 'Medicine', clinic: 'Klinik Satu', invoiceNo: 'K-9', rescuer: 'Aina', totalSen: 18000 };
  const { ledger, provider } = strictSetup([bill]);
  for (const id of ['g1', 'g2', 'g3']) {
    await ledger.pledge({ donationId: id, amountSen: 10000, donorId: id, appealId: 'ap-' + id, billId: 'b', rail: 'duitnow_qr' });
    const pay = await provider.createPayment({ intentId: id, amountSen: 10000, rail: 'duitnow_qr' });
    const cb = await provider.simulate(pay.paymentId);
    await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await ledger.allocate(id, 'b');
  }
  assert.deepEqual(Ledger.spareGifts(ledger.entries(), ledger.registry()), [], 'nothing has been paid out, so nothing is spare yet');
  // The last gift is paid out first: the order of payouts is the organisation's choice.
  await ledger.disburse('g3', { payee: 'Klinik Satu', payoutRef: 'P1' });
  assert.deepEqual(['g1', 'g2', 'g3'].map((id) => ledger.state(id)), ['allocated', 'allocated', 'disbursed'], 'RM 98.50 of RM 180 is paid: the others are still needed');
  const last = await ledger.disburse('g1', { payee: 'Klinik Satu', payoutRef: 'P1' });
  assert.deepEqual([last.paidOutSen, last.surplusSen], [8150, 1700]);
  assert.deepEqual(['g1', 'g2', 'g3'].map((id) => ledger.state(id)), ['disbursed', 'kept', 'disbursed']);
  const b = ledger.bills().b;
  assert.deepEqual([b.disbursedSen, b.heldSen, b.netSen], [18000, 11550, 29550]);
  assert.equal((await ledger.verify()).ok, true);
});

test('a ledger written before gifts were set aside is repaired by the routine pass', async () => {
  const bill = { id: 'b', animal: 'Kopi', kind: 'cat', need: 'Medicine', clinic: 'Klinik Satu', invoiceNo: 'K-9', rescuer: 'Aina', totalSen: 5000 };
  // The old shape: one gift paid out in full, a second left assigned with nothing to do. The line that sets the
  // second gift aside is the last one written, so leaving it off gives what the earlier version stored.
  const { ledger: writer, provider } = strictSetup([bill]);
  for (const id of ['g1', 'g2']) {
    await writer.pledge({ donationId: id, amountSen: 6000, donorId: id, appealId: 'ap-' + id, billId: 'b', rail: 'duitnow_qr' });
    const pay = await provider.createPayment({ intentId: id, amountSen: 6000, rail: 'duitnow_qr' });
    const cb = await provider.simulate(pay.paymentId);
    await writer.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
    await writer.allocate(id, 'b');
  }
  await writer.disburse('g1', { payee: 'Klinik Satu', payoutRef: 'P1' });
  const lines = writer.entries(), before = lines.slice(0, -1);
  assert.equal(lines.at(-1).type, 'kept');
  const ledger = new Ledger({ store: new MemoryStore(before.slice()), secret: SECRET, now: () => 9_000, bills: [bill], strictBills: true });
  assert.deepEqual([ledger.state('g2'), ledger.bills().b.heldSen], ['allocated', 910], 'the second gift is stuck: RM 59.10 that nobody can use');
  assert.equal(await ledger.expirePledges(30 * 60_000), 1);
  assert.deepEqual([ledger.state('g2'), ledger.bills().b.heldSen], ['kept', 6820]);
  assert.equal(await ledger.expirePledges(30 * 60_000), 0);
  assert.equal((await ledger.verify()).ok, true);
});
