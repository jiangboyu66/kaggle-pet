import test from 'node:test';
import assert from 'node:assert/strict';
import { signatureSource, xSignature, verifyXSignature, readBill, paidAtMs, createBill, getBill, BILLPLZ_SANDBOX } from '../server/src/billplz.js';

// The three worked examples in Billplz's API documentation ("X Signature" section), as published.
test('the signature matches Billplz’s documented example for creating a bill', async () => {
  const params = { collection_id: 'inbmmepb', description: 'testing', email: 'api@billplz.com', name: 'Michael', amount: '200', callback_url: 'https://example.com/webhook' };
  assert.equal(signatureSource(params), 'amount200|callback_urlhttps://example.com/webhook|collection_idinbmmepb|descriptiontesting|emailapi@billplz.com|nameMichael');
  assert.equal(await xSignature(params, 'abc123cde456'), 'ef5e54a22af0925cba88fab467119742e90262e3646eea1dee3949938daf3a38');
});

const CALLBACK = { id: 'zq0tm2wc', collection_id: 'yhx5t1pp', paid: 'true', state: 'paid', amount: '100', paid_amount: '100', due_at: '2018-9-27', email: 'tester@test.com', mobile: '', name: 'TESTER',
  url: 'http://www.billplz-sandbox.com/bills/zq0tm2wc', paid_at: '2018-09-27 15:15:09 +0800' };
const KEY = 'S-s7b4yWpp9h7rrkNM1i3Z_g';

test('the signature matches Billplz’s documented example for a payment callback', async () => {
  assert.equal(signatureSource(CALLBACK), 'amount100|collection_idyhx5t1pp|due_at2018-9-27|emailtester@test.com|idzq0tm2wc|mobile|nameTESTER|paid_amount100|paid_at2018-09-27 15:15:09 +0800|paidtrue|statepaid|urlhttp://www.billplz-sandbox.com/bills/zq0tm2wc');
  const signature = '0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e';
  assert.equal(await xSignature(CALLBACK, KEY), signature);
  assert.equal(await verifyXSignature({ ...CALLBACK, x_signature: signature }, KEY), true);
  assert.equal(await verifyXSignature({ ...CALLBACK, paid_amount: '10000', x_signature: signature }, KEY), false, 'a changed amount breaks the signature');
  assert.equal(await verifyXSignature({ ...CALLBACK, x_signature: signature }, 'another-key'), false);
  assert.equal(await verifyXSignature(CALLBACK, KEY), false, 'no signature at all');
});

test('the signature matches Billplz’s documented example for the redirect back to the site', async () => {
  const params = { billplzid: 'zq0tm2wc', billplzpaid_at: '2018-09-27 15:15:09 +0800', billplzpaid: 'true' };
  assert.equal(signatureSource(params), 'billplzidzq0tm2wc|billplzpaid_at2018-09-27 15:15:09 +0800|billplzpaidtrue');
  assert.equal(await xSignature(params, KEY), '4aab095fe5a39b1d534500988f9a0cb085cd1b6d5bbb55dd4e02ea6fa102b47b');
});

test('a bill reads the same from a callback form and from the API’s JSON', () => {
  const fromForm = readBill(CALLBACK);
  assert.deepEqual(fromForm, { id: 'zq0tm2wc', collectionId: 'yhx5t1pp', paid: true, state: 'paid', amountSen: 100, paidAmountSen: 100, url: CALLBACK.url, paidAtMs: Date.parse('2018-09-27T15:15:09+08:00') });
  assert.deepEqual(readBill({ ...CALLBACK, paid: true, amount: 100, paid_amount: 100 }), fromForm);
  assert.equal(readBill({ id: 'x', paid: 'false', state: 'due', amount: '100', paid_amount: '0' }).paid, false);
  assert.ok(Number.isNaN(readBill({ id: 'x', amount: '1e3', paid_amount: '-5' }).amountSen), 'an amount that is not a plain whole number is not a number');
  assert.equal(paidAtMs(''), undefined);
  assert.equal(paidAtMs('2026-12-22 09:00:00 +0800'), Date.parse('2026-12-22T01:00:00Z'));
});

test('opening and reading a bill goes to the sandbox host only, with the key as the user name', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (init.method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams(init.body));
      if (!/@/.test(f.email)) return new Response(JSON.stringify({ error: { type: 'RecordInvalid', message: ['Email is invalid'] } }), { status: 422 });
      return new Response(JSON.stringify({ id: 'abc123', collection_id: f.collection_id, paid: false, state: 'due', amount: Number(f.amount), paid_amount: 0, url: BILLPLZ_SANDBOX + '/bills/abc123' }), { status: 200 });
    }
    return url.endsWith('/abc123') ? new Response(JSON.stringify({ id: 'abc123', collection_id: 'col1', paid: true, state: 'paid', amount: 2500, paid_amount: 2500, paid_at: '2026-12-22 09:00:00 +0800' }), { status: 200 })
      : new Response(JSON.stringify({ error: { type: 'RecordNotFound', message: 'Not found' } }), { status: 404 });
  };
  const input = { apiKey: 'sandbox-key', collectionId: 'col1', amountSen: 2500, name: 'Demo donor', email: 'donor@example.com', description: 'Vet bill', callbackUrl: 'https://api.example/cb', redirectUrl: 'https://api.example/back', reference: 'don_1', fetch };
  const bill = await createBill(input);
  assert.equal(bill.id, 'abc123');
  assert.equal(bill.url, 'https://www.billplz-sandbox.com/bills/abc123');
  assert.equal(calls[0].url, 'https://www.billplz-sandbox.com/api/v3/bills');
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + btoa('sandbox-key:'));
  const sent = Object.fromEntries(new URLSearchParams(calls[0].init.body));
  assert.deepEqual(sent, { collection_id: 'col1', email: 'donor@example.com', name: 'Demo donor', amount: '2500', callback_url: 'https://api.example/cb', description: 'Vet bill', redirect_url: 'https://api.example/back', reference_1_label: 'Donation', reference_1: 'don_1' });
  await assert.rejects(createBill({ ...input, email: 'nobody' }), /did not open a bill \(HTTP 422: Email is invalid\)/);
  assert.equal((await getBill({ apiKey: 'sandbox-key', id: 'abc123', fetch })).paid, true);
  await assert.rejects(getBill({ apiKey: 'sandbox-key', id: 'nope', fetch }), /did not return the bill \(HTTP 404: Not found\)/);
  assert.ok(calls.every((c) => c.url.startsWith('https://www.billplz-sandbox.com/')), 'nothing goes to the live host');
});
