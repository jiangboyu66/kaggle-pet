// The server, tested as a whole: every request goes through the same handler a deployed Worker runs, against a real
// SQLite database (Node's built-in one standing in for Cloudflare D1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeD1 } from './helpers/d1-sqlite.mjs';
import { createApp, SERVER_LIMITS } from '../server/src/app.js';
import { hmacHex, canonical } from '../site/js/core/crypto.js';
import { xSignature, BILLPLZ_SANDBOX } from '../server/src/billplz.js';
import { Ledger, MemoryStore } from '../site/js/core/ledger.js';
import { DEMO_BILLS } from '../site/js/demo.js';

const SECRET = 'a-long-secret-that-only-the-server-knows-0001';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const MIN = 60_000, DAY = 86_400_000;

function setup({ env = {}, fetch } = {}) {
  let t = Date.UTC(2026, 11, 22, 4, 0, 0);
  const clock = { now: () => (t += 3), skip: (ms) => { t += ms; } };
  const db = makeD1();
  const app = createApp({ sha256, now: clock.now, fetch });
  const full = { DB: db, SIGNING_SECRET: SECRET, ALLOWED_ORIGINS: 'https://demo.example', SITE_URL: 'https://demo.example/site/', ...env };
  const call = async (method, path, { body, key, headers = {}, ip = '203.0.113.7', raw } = {}) => {
    const res = await app(new Request('https://api.example' + path, { method, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}), 'CF-Connecting-IP': ip, Origin: 'https://demo.example', ...headers } }), full);
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  };
  return { db, clock, call, env: full };
}
let counter = 0;
const id = (prefix) => `${prefix}_${(++counter).toString(36).padStart(8, '0')}`;

/** A space with one appeal for Kopi's bill (RM 180), as a fundraiser's browser would set it up. */
async function spaceWithAppeal(s, { donorId = 'D-001', billId = 'bill-kopi', ladder = [2000, 3000, 5000], ip } = {}) {
  const made = (await s.call('POST', '/api/spaces', { ip })).json;
  const appealId = id('ap');
  const r = await s.call('POST', `/api/spaces/${made.space}/appeals`, { key: made.adminKey, body: { appeals: [{ appealId, donorId, billId, ladder, fees: 'billplz_basic', greet: { name: 'Aina B.', lastGiftSen: 2000, lastMonth: 24310 } }] } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return { ...made, key: made.adminKey, appealId, token: r.json.results[0].token };
}
/** One more appeal in a space that exists, for another donor. */
async function addAppeal(s, sp, { donorId, billId = 'bill-kopi', ladder = [2000, 3000, 5000] }) {
  const appealId = id('ap');
  const r = await s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.key, body: { appeals: [{ appealId, donorId, billId, ladder, fees: 'billplz_basic', greet: { name: 'Aina B.', lastGiftSen: 2000, lastMonth: 24310 } }] } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return { ...sp, appealId, token: r.json.results[0].token };
}
const openLink = (s, token, extra = {}) => s.call('POST', '/api/donor/open', { body: { token }, ...extra });
async function pledge(s, token, { giftSen = 2000, donationId = id('don'), wait = 5000, ...rest } = {}, extra = {}) {
  await openLink(s, token, extra);
  s.clock.skip(wait);
  const r = await s.call('POST', '/api/donor/pledge', { body: { token, donationId, giftSen, secondsOnPage: wait / 1000, ...rest }, ...extra });
  return { ...r, donationId };
}
const settle = (s, token, paymentId, outcome = 'succeeded', more = {}) => s.call('POST', '/api/donor/settle', { body: { token, paymentId, outcome, ...more } });
const ledgerOf = async (s, sp) => (await s.call('GET', `/api/spaces/${sp.space}/entries`, { key: sp.key })).json.entries;
const types = (entries) => entries.map((e) => e.type);
const command = (s, sp, op, args, extra = {}) => s.call('POST', `/api/spaces/${sp.space}/commands`, { key: sp.key, body: { op, args }, ...extra });
/** Signs an event the way the simulated bank does. Only someone holding the server's secret can do this. */
async function signedDelivery(event, at) {
  const key = await hmacHex(SECRET, 'second-gift/payment events'), rawBody = canonical(event);
  return { raw: rawBody, headers: { 'X-SG-Timestamp': String(at), 'X-SG-Signature': await hmacHex(key, `${at}.${rawBody}`), 'Content-Type': 'application/json' } };
}

test('health says whether the server is set up, and nothing works until it has its secret', async () => {
  const ok = setup();
  const h = await ok.call('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.deepEqual([h.json.ok, h.json.configured, h.json.database, h.json.providers], [true, true, 'ok', ['simulated']]);
  const bare = setup({ env: { SIGNING_SECRET: 'short' } });
  assert.equal((await bare.call('GET', '/api/health')).json.configured, false);
  const refused = await bare.call('POST', '/api/spaces');
  assert.deepEqual([refused.status, refused.json.code], [503, 'not_configured']);
  assert.equal((await ok.call('GET', '/api/nothing')).status, 404);
  assert.equal(JSON.stringify(h.json).includes(SECRET), false);
});

test('only the demo site may call from a browser', async () => {
  const s = setup();
  const mine = await s.call('GET', '/api/health');
  assert.equal(mine.headers.get('Access-Control-Allow-Origin'), 'https://demo.example');
  const other = await s.call('GET', '/api/health', { headers: { Origin: 'https://elsewhere.example' } });
  assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
  const pre = await s.call('OPTIONS', '/api/donor/pledge');
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal(mine.headers.get('Cache-Control'), 'no-store');
});

test('a demo space belongs to the browser that started it', async () => {
  const s = setup();
  const a = await spaceWithAppeal(s), b = await spaceWithAppeal(s);
  assert.match(a.space, /^sp_[a-z0-9]{8,24}$/);
  assert.ok(a.key.length >= 40, 'the key is long');
  assert.equal(s.db.raw.prepare('SELECT admin_hash FROM spaces WHERE id = ?').get(a.space).admin_hash, sha256(a.key), 'only a fingerprint of the key is stored');
  assert.equal((await s.call('GET', `/api/spaces/${a.space}/entries`, { key: b.key })).status, 403, 'another space’s key opens nothing');
  assert.equal((await s.call('GET', `/api/spaces/${a.space}/entries`)).status, 403);
  assert.equal((await s.call('GET', '/api/spaces/sp_doesnotexist1/entries', { key: a.key })).json.code, 'no_space');
  assert.equal((await command(s, { space: a.space, key: b.key }, 'submitBill', [{}])).status, 403);
  // One address cannot start spaces without end.
  for (let i = 2; i < SERVER_LIMITS.spacesPerOriginPerDay; i++) assert.equal((await s.call('POST', '/api/spaces')).status, 201);
  assert.equal((await s.call('POST', '/api/spaces')).status, 429);
  assert.equal((await s.call('POST', '/api/spaces', { ip: '198.51.100.9' })).status, 201, 'someone else still can');
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM spaces WHERE origin_tag LIKE ?').get('%203.0.113%').n, 0, 'no address is stored, only a tag made with the server’s key');
});

test('appeal links are signed by the server, and the limits on asking cannot be cleared by a page', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const make = (list) => s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.key, body: { appeals: list } });
  const good = { donorId: 'D-002', billId: 'bill-milo', ladder: [1000, 2000] };
  const r = await make([
    { ...good, appealId: id('ap') },
    { ...good, appealId: id('ap'), donorId: 'D-001' },                    // asked a moment ago, when the space was set up
    { ...good, appealId: id('ap'), donorId: 'D-003', billId: 'no-such-bill' },
    { ...good, appealId: id('ap'), donorId: 'D-004', ladder: [500] },      // below the smallest ask
    { ...good, appealId: 'not an id', donorId: 'D-005' },
    { ...good, appealId: id('ap'), donorId: 'D-002' },                    // the same donor twice in one request
  ]);
  assert.deepEqual(r.json.results.map((x) => x.error ?? 'signed'), ['signed', 'This donor was already asked in the last 30 days.', 'This bill is not open for gifts.',
    'The suggested amounts are not valid.', 'That is not a valid appeal id.', 'This donor was already asked in the last 30 days.']);
  const token = r.json.results[0].token;
  const seen = (await openLink(s, token)).json;
  assert.deepEqual([seen.appeal.space, seen.appeal.donorId, seen.appeal.billId, seen.appeal.ladder, seen.appeal.fees], [sp.space, 'D-002', 'bill-milo', [1000, 2000], 'billplz_basic']);
  assert.equal(seen.appeal.expires - s.clock.now() > 29 * DAY, true);
  // A link edited by hand, or signed with the browser demo's public key, is not accepted.
  const [body, sig] = token.split('.');
  const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), billId: 'bill-oyen' })).toString('base64url');
  assert.deepEqual([(await openLink(s, `${edited}.${sig}`)).status, (await openLink(s, `${body}.${await hmacHex('second-gift-public-demo-key', body)}`)).status, (await openLink(s, 'x')).status], [401, 401, 401]);
  // After 30 days the same donor may be asked again, and an old link has expired.
  s.clock.skip(30 * DAY + MIN);
  assert.equal((await make([{ ...good, appealId: id('ap') }])).json.results[0].error, undefined);
  assert.match((await openLink(s, token)).json.error, /expired/);
});

test('no more than 200 appeals an hour from one space', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json;
  const batch = (from, n) => s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.adminKey, body: { appeals: Array.from({ length: n }, (_, i) => ({ appealId: id('ap'), donorId: `D-${from + i}`, billId: 'bill-oyen', ladder: [2000] })) } });
  const first = await batch(0, 150), second = await batch(150, 60);
  assert.equal(first.json.results.filter((x) => x.token).length, 150);
  assert.equal(second.json.results.filter((x) => x.token).length, 50);
  assert.equal(second.json.results.at(-1).error, 'Too many appeals created in the last hour.');
  assert.equal((await batch(900, 251)).status, 400);
  s.clock.skip(61 * MIN);
  assert.equal((await batch(300, 5)).json.results.filter((x) => x.token).length, 5);
});

test('the whole path on the server: link, pledge, signed payment, assigned, paid out to the clinic', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token, { giftSen: 3000 });
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.deepEqual([p.json.payment.amountSen, p.json.payment.rail, p.json.payment.status, p.json.payment.provider, p.json.held], [3000, 'duitnow_qr', 'pending', 'simulated', false]);
  assert.equal('lastEvent' in p.json.payment, false);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged']);
  const done = await settle(s, sp.token, p.json.payment.paymentId);
  assert.deepEqual([done.status, done.json.status], [200, 'applied']);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'paid', 'allocated']);
  const paid = entries[1];
  assert.deepEqual([paid.amountSen, paid.feeSen, paid.sandbox, paid.rail], [3000, 45, true, 'duitnow_qr']);
  // The chain the server wrote checks out when recomputed from scratch with the browser's own code.
  const copy = new Ledger({ store: new MemoryStore(entries), secret: 'unused', bills: DEMO_BILLS });
  assert.deepEqual(await copy.verify(), { ok: true, entries: 3 });
  assert.equal(copy.bills()['bill-kopi'].countedSen, 2955);
  // The organisation records the payout. The ledger's own rules answer through the API in their own words.
  const wrong = await command(s, sp, 'disburse', [p.donationId, { payee: 'Rescuer A', payoutRef: 'TT-1' }]);
  assert.deepEqual([wrong.status, wrong.json.error], [409, 'Money for this bill can only be paid to Klinik Haiwan Contoh Tiga.']);
  assert.equal((await command(s, sp, 'disburse', [p.donationId, { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'TT-1' }])).status, 200);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated', 'disbursed']);
  // The donor's page shows the same gift, and the admin's polling asks only for what is new.
  const donor = (await openLink(s, sp.token)).json;
  assert.deepEqual(types(donor.entries), ['pledged', 'paid', 'allocated', 'disbursed']);
  assert.equal((await s.call('GET', `/api/spaces/${sp.space}/entries?since=3`, { key: sp.key })).json.entries.length, 1);
  assert.equal((await s.call('POST', '/api/donor/open', { body: { token: sp.token, since: 4 } })).json.unchanged, true);
});

test('a pledge sent twice opens one payment, and a payment settled twice is recorded once', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const first = await pledge(s, sp.token);
  const again = await s.call('POST', '/api/donor/pledge', { body: { token: sp.token, donationId: first.donationId, giftSen: 2000, secondsOnPage: 9 } });
  assert.equal(again.json.payment.paymentId, first.json.payment.paymentId);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged']);
  assert.equal(s.db.raw.prepare(`SELECT COUNT(*) AS n FROM hits WHERE key LIKE 'pledge:appeal:%'`).get().n, 1, 'the second click used up no limit');
  const id1 = first.json.payment.paymentId;
  const results = await Promise.all(Array.from({ length: 6 }, () => settle(s, sp.token, id1)));
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
  assert.equal(results.filter((r) => r.json.status === 'applied').length, 1, 'six clicks at once: one is applied');
  assert.equal(results.filter((r) => r.json.status === 'duplicate').length, 5);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
  const retry = await s.call('POST', '/api/donor/redeliver', { body: { token: sp.token, paymentId: id1 } });
  assert.deepEqual([retry.json.status, retry.json.before, retry.json.after], ['duplicate', 3, 3]);
  const late = await settle(s, sp.token, id1, 'failed');
  assert.equal(late.json.status, 'duplicate', 'a payment that succeeded cannot be failed afterwards: the bank repeats what it said');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
});

test('the database itself refuses a second line for one payment, whatever the code above it does', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token);
  await settle(s, sp.token, p.json.payment.paymentId);
  const paid = (await ledgerOf(s, sp))[1];
  const insert = (seq, changes) => s.db.raw.prepare('INSERT INTO entries (space, seq, type, donation_id, event_id, appeal_id, body) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sp.space, seq, changes.type ?? 'paid', changes.donationId ?? paid.donationId, changes.eventId ?? null, null, '{}');
  assert.throws(() => insert(2, {}), /UNIQUE/, 'a line number is used once');
  assert.throws(() => insert(9, { eventId: paid.eventId, type: 'review', donationId: 'other' }), /UNIQUE/, 'a provider event produces one line');
  assert.throws(() => insert(9, { eventId: 'evt_other' }), /UNIQUE/, 'a pledge is paid once');
  assert.throws(() => insert(9, { type: 'pledged' }), /UNIQUE/, 'a pledge exists once');
  assert.throws(() => s.db.raw.prepare('INSERT INTO payments (id, space, intent_id, provider, status, created_at, body) VALUES (?, ?, ?, ?, ?, ?, ?)').run('pay_other', sp.space, paid.donationId, 'simulated', 'pending', 1, '{}'), /UNIQUE/, 'a pledge has one payment');
});

test('a page cannot confirm its own payment: only an event signed with the server’s key is recorded', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token);
  const event = { id: 'evt_forged', type: 'payment.succeeded', paymentId: p.json.payment.paymentId, intentId: p.donationId, amountSen: 2000, currency: 'MYR', payee: 'sandbox-collection', rail: 'duitnow_qr', feeSen: 0, sandbox: true };
  const post = (d) => s.call('POST', '/api/webhooks/simulated', { raw: d.raw, headers: d.headers });
  const at = s.clock.now();
  const good = await signedDelivery(event, at);
  const guesses = [
    { raw: good.raw, headers: { 'Content-Type': 'application/json' } },                                                             // no signature
    { raw: good.raw, headers: { ...good.headers, 'X-SG-Signature': 'f'.repeat(64) } },                                              // a made-up one
    { raw: good.raw, headers: { ...good.headers, 'X-SG-Signature': await hmacHex('second-gift-public-demo-key', `${at}.${good.raw}`) } }, // signed with the browser demo's public key
    { raw: good.raw.replace('2000', '2001'), headers: good.headers },                                                               // body changed after signing
    { raw: good.raw, headers: { ...good.headers, 'X-SG-Timestamp': String(at + 1000) } },                                           // time changed after signing
  ];
  for (const g of guesses) assert.deepEqual([(await post(g)).status, types(await ledgerOf(s, sp))], [401, ['pledged']]);
  for (const op of ['applyCallback', 'pledge', 'pay', 'flag', 'closePledge']) assert.equal((await command(s, sp, op, [p.donationId])).status, 400, `the organisation’s side has no “${op}” either`);
  // Signed long ago: refused, even though the signature is right.
  const stale = await signedDelivery(event, at - 6 * MIN);
  assert.match((await post(stale)).json.error, /signed too long ago/);
  // The real thing, delivered over HTTP as a provider would: applied once, then a repeat.
  assert.equal((await post(good)).json.status, 'applied');
  assert.equal((await post(await signedDelivery(event, s.clock.now()))).json.status, 'duplicate');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
  assert.equal((await post(await signedDelivery({ ...event, id: 'evt_x', paymentId: 'pay_unknown' }, s.clock.now()))).json.status, 'unknown-payment');
});

test('a signed event that does not fit is kept for a person and moves no money', async () => {
  const s = setup();
  const cases = [
    [{ amountSen: 1500 }, /Paid amount differs/],
    [{ currency: 'SGD' }, /is in SGD, not MYR/],
    [{ payee: 'someone-elses-account' }, /not the collecting organisation/],
    [{ intentId: 'don_someoneelse' }, /names a different order/],
    [{ type: 'payment.refunded' }, /arrived while the donation was pledged/],
  ];
  for (const [change, words] of cases) {
    const sp = await spaceWithAppeal(s, { ip: '198.51.100.' + (++counter % 250) });
    const p = await pledge(s, sp.token);
    const event = { id: id('evt'), type: 'payment.succeeded', paymentId: p.json.payment.paymentId, intentId: p.donationId, amountSen: 2000, currency: 'MYR', payee: 'sandbox-collection', rail: 'duitnow_qr', feeSen: 30, sandbox: true, ...change };
    const d = await signedDelivery(event, s.clock.now());
    const r = await s.call('POST', '/api/webhooks/simulated', { raw: d.raw, headers: d.headers });
    assert.deepEqual([r.status, r.json.status], [200, 'review'], JSON.stringify(change));
    const entries = await ledgerOf(s, sp);
    assert.deepEqual(types(entries), ['pledged', 'review']);
    assert.match(entries[1].reason, words);
    const again = await signedDelivery(event, s.clock.now());
    assert.equal((await s.call('POST', '/api/webhooks/simulated', { raw: again.raw, headers: again.headers })).json.status, 'duplicate', 'the same odd event is flagged once');
    assert.equal((await ledgerOf(s, sp)).length, 2);
  }
});

test('refunds: a full refund is recorded once, and only before the money has left', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token);
  await settle(s, sp.token, p.json.payment.paymentId);
  assert.equal((await command(s, sp, 'refund', [p.json.payment.paymentId])).status, 200);
  assert.equal((await command(s, sp, 'refund', [p.json.payment.paymentId])).status, 200, 'asking twice is harmless');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated', 'refunded']);
  const other = await spaceWithAppeal(s, { ip: '198.51.100.77' });
  assert.equal((await command(s, other, 'refund', [p.json.payment.paymentId])).status, 404, 'not from another space');
  const q = await pledge(s, other.token, {}, { ip: '198.51.100.77' });
  assert.match((await command(s, other, 'refund', [q.json.payment.paymentId])).json.error, /has not been paid/);

  // Once the clinic has been paid from a gift, a refund is not a click any more. The bank is not told to refund, so
  // it and the ledger keep saying the same thing: before this check the bank said "refunded" and the ledger "paid out".
  await settle(s, other.token, q.json.payment.paymentId);
  assert.equal((await command(s, other, 'disburse', [q.donationId, { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'TT-9' }])).status, 200);
  const late = await command(s, other, 'refund', [q.json.payment.paymentId]);
  assert.deepEqual([late.status, late.json.code], [409, 'rule']);
  assert.match(late.json.error, /already been paid to the clinic, so it cannot be refunded from here/);
  assert.deepEqual(types(await ledgerOf(s, other)), ['pledged', 'paid', 'allocated', 'disbursed'], 'no flag, no refund line');
  assert.equal(s.db.raw.prepare('SELECT body FROM payments WHERE id = ?').all(q.json.payment.paymentId).map((r) => JSON.parse(r.body).status)[0], 'succeeded', 'the bank still holds the payment as paid');
});

test('a gift its bill turns out not to need is set aside on the server, and cannot be refunded by a click', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s, { ladder: [5000, 10000, 20000] });         // Kopi's bill is RM 180
  const two = await addAppeal(s, sp, { donorId: 'D-002' });
  // Two donors open their checkouts while the bill still needs money, and both pay. A third finds the bill covered.
  const first = await pledge(s, sp.token, { giftSen: 20000 }), second = await pledge(s, two.token, { giftSen: 2000 });
  await settle(s, sp.token, first.json.payment.paymentId);
  await settle(s, two.token, second.json.payment.paymentId);
  const three = await addAppeal(s, sp, { donorId: 'D-003' });
  assert.deepEqual([(await pledge(s, three.token)).json.code, types(await ledgerOf(s, sp))], ['covered', ['pledged', 'pledged', 'paid', 'allocated', 'paid', 'allocated']]);
  assert.equal((await command(s, sp, 'disburse', [first.donationId, { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'TT-1' }])).status, 200);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries).slice(-2), ['disbursed', 'kept'], 'the payout and the set-aside line are stored together');
  const copy = new Ledger({ store: new MemoryStore(entries), secret: 'unused', bills: DEMO_BILLS });
  const b = copy.bills()['bill-kopi'];
  assert.deepEqual([b.disbursedSen, b.heldSen, b.disbursedSen + b.heldSen === b.netSen], [18000, 19875 - 18000 + 1970, true], 'RM 200 by online banking is RM 198.75 after the fee, RM 20 by QR is RM 19.70');
  assert.equal((await copy.verify()).ok, true);
  const no = await command(s, sp, 'refund', [second.json.payment.paymentId]);
  assert.deepEqual([no.status, /set aside for the rescuer’s next bill/.test(no.json.error)], [409, true]);
  // The donor's own page is told the same.
  assert.deepEqual(types((await openLink(s, two.token)).json.entries.filter((e) => e.donationId === second.donationId)), ['pledged', 'paid', 'allocated', 'kept']);
});

test('one donor, one link: requests at the same moment, a request sent again, and a database that stops half way', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json;
  const make = (list, more = {}) => s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.adminKey, body: { appeals: list, ...more } });
  const link = (donorId, appealId = id('ap')) => ({ appealId, donorId, billId: 'bill-oyen', ladder: [2000] });
  const rows = () => s.db.raw.prepare('SELECT id, donor_id FROM appeals WHERE space = ? AND withdrawn_at IS NULL').all(sp.space);

  // Two requests for the same donor arrive together, each with its own link id. Both read "not asked yet"; the database lets one in.
  const [x, y] = await Promise.all([make([link('D-1')]), make([link('D-1')])]);
  const answers = [x.json.results[0], y.json.results[0]];
  assert.deepEqual([x.status, y.status, answers.filter((r) => r.token).length], [200, 200, 1]);
  assert.equal(answers.find((r) => !r.token).error, 'This donor was already asked in the last 30 days.');
  assert.equal(rows().length, 1);
  assert.equal((await openLink(s, answers.find((r) => r.token).token)).status, 200, 'the link that was signed is the one on file');

  // The same request sent again (the answer was lost on the way) gives the same links and stores nothing.
  const batch = Array.from({ length: 3 }, (_, i) => link(`D-1${i}`));
  const once = await make(batch);
  s.clock.skip(5 * MIN);
  const again = await make(batch);
  assert.deepEqual(again.json.results.map((r) => [r.appealId, r.createdAt, r.repeated, !!r.token]), once.json.results.map((r) => [r.appealId, r.createdAt, true, true]));
  assert.equal(rows().length, 4);
  const read = (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url'));
  assert.equal(read(again.json.results[0].token).expires, read(once.json.results[0].token).expires, 'a repeated link does not live longer');
  // Asking which links are on file stores nothing, whatever is sent.
  const known = await make([batch[0], link('D-77')], { recover: true });
  assert.deepEqual(known.json.results.map((r) => [!!r.token, r.missing ?? false]), [[true, false], [false, true]]);
  assert.equal(rows().length, 4);
  // A link id cannot be moved to another donor, and cannot be used twice in one request.
  assert.equal((await make([{ ...batch[0], donorId: 'D-88' }])).json.results[0].error, 'This link id is already in use for another donor or bill.');
  const twice = await make([link('D-20', 'ap_sameid01'), link('D-21', 'ap_sameid01')]);
  assert.deepEqual(twice.json.results.map((r) => r.error ?? 'signed'), ['signed', 'This link id appears twice in the request. Each link needs its own id.']);

  // 41 links whose last id repeats the first: the other 40 are made and each is answered for. Before, the answer was
  // "Nothing new was created" although 40 had been stored.
  const many = Array.from({ length: 40 }, (_, i) => link(`D-3${String(i).padStart(2, '0')}`));
  const r41 = await make([...many, { ...link('D-399'), appealId: many[0].appealId }]);
  assert.deepEqual([r41.status, r41.json.results.filter((r) => r.token).length, r41.json.results.at(-1).error], [200, 40, 'This link id appears twice in the request. Each link needs its own id.']);
  assert.equal(rows().length, 45);

  // The database stops answering after the first 40 of 60 are stored. The answer says which 40 exist; sending the
  // same request again makes the other 20 and nothing twice.
  s.clock.skip(61 * MIN);
  const sixty = Array.from({ length: 60 }, (_, i) => link(`D-5${String(i).padStart(2, '0')}`));
  const real = s.db.batch;
  let chunks = 0;
  s.db.batch = async (list) => { if (list.some((q) => /INTO appeals/.test(q.sql)) && ++chunks === 2) throw new Error('D1_ERROR: the database is not answering'); return real(list); };
  const half = await make(sixty);
  s.db.batch = real;
  assert.deepEqual([half.status, half.json.results.filter((r) => r.token).length, half.json.results.filter((r) => /stopped answering before this link was stored/.test(r.error ?? '')).length], [200, 40, 20]);
  assert.equal(rows().length, 85);
  const rest = await make(sixty);
  assert.deepEqual([rest.json.results.filter((r) => r.token).length, rest.json.results.filter((r) => r.repeated).length], [60, 40]);
  assert.equal(rows().length, 105);
  assert.equal(new Set(rows().map((r) => r.donor_id)).size, 105, 'no donor has two links');

  // A link that was taken back cannot come back under its old id.
  const gone = sixty[0].appealId;
  assert.deepEqual((await s.call('POST', `/api/spaces/${sp.space}/appeals/withdraw`, { key: sp.adminKey, body: { appealIds: [gone] } })).json.withdrawn, [gone]);
  assert.equal((await make([sixty[0]])).json.results[0].error, 'This link id was used before. Make the link again to give it a new id.');
  assert.equal((await make([link(sixty[0].donorId)])).json.results[0].error, undefined, 'under a new id the donor can be asked again');
});

test('limits are counted on the server: per network address within a space, per link, and after failed payments', async () => {
  const s = setup();
  const a = await spaceWithAppeal(s, { donorId: 'D-100', ip: '198.51.100.20' });
  const links = [a, await addAppeal(s, a, { donorId: 'D-101' }), await addAppeal(s, a, { donorId: 'D-102' })];
  // Three tries on one link in a day, then the link is closed for the day.
  for (let i = 0; i < 3; i++) assert.equal((await pledge(s, a.token)).status, 200);
  const fourth = await pledge(s, a.token);
  assert.deepEqual([fourth.status, fourth.json.blocked], [429, ['This link has been used too many times today.']]);
  // Five pledges in ten minutes from one address, whichever link of the space they use.
  assert.equal((await pledge(s, links[1].token)).status, 200);
  const sixth = await pledge(s, links[1].token);
  assert.deepEqual([sixth.status, sixth.json.blocked], [429, ['Too many attempts from this device. Try again in a few minutes.']]);
  assert.equal((await pledge(s, links[2].token, {}, { ip: '198.51.100.21' })).status, 200, 'another address is not affected');
  // Someone else on the same address (an office, a class, a mobile carrier) has a space of their own and is not affected.
  const neighbour = await spaceWithAppeal(s, { donorId: 'D-100', ip: '198.51.100.20' });
  assert.equal((await pledge(s, neighbour.token)).status, 200, 'another space on the same address is not affected');
  // Nothing a page sends can clear the counters: there is no route for it.
  assert.equal((await s.call('POST', '/api/limits/clear')).status, 404);
  s.clock.skip(11 * MIN);
  assert.equal((await pledge(s, links[1].token)).status, 200, 'the ten minutes pass');
  // Four failed payments in an hour from one address in one space: no fifth try.
  const t = setup(), first = await spaceWithAppeal(t, { donorId: 'D-200', ip: '198.51.100.30' }), fails = [first];
  for (let i = 1; i < 5; i++) fails.push(await addAppeal(t, first, { donorId: 'D-20' + i }));
  for (let i = 0; i < 4; i++) {
    const p = await pledge(t, fails[i].token);
    assert.equal((await settle(t, fails[i].token, p.json.payment.paymentId, 'failed')).json.status, 'applied');
    t.clock.skip(3 * MIN);
  }
  const fifth = await pledge(t, fails[4].token);
  assert.deepEqual([fifth.status, fifth.json.blocked], [429, ['Too many failed payments from this device.']]);
  const nextDoor = await spaceWithAppeal(t, { donorId: 'D-200', ip: '198.51.100.30' });
  assert.equal((await pledge(t, nextDoor.token)).status, 200, 'and their failures do not close another space on the same address');
  // Going back to change the amount is not a failure, and gives the try back to the link.
  const u = setup(), sp = await spaceWithAppeal(u);
  for (let i = 0; i < 4; i++) {
    const p = await pledge(u, sp.token);
    assert.equal(p.status, 200, 'try ' + i);
    await settle(u, sp.token, p.json.payment.paymentId, 'failed', { cancelled: true });
    u.clock.skip(3 * MIN);
  }
});

test('one network address cannot use up the day’s allowance for everyone', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);                                    // from the address every call here uses unless it names another
  const mine = (await s.call('GET', '/api/health')).json.usedToday, theirs = (await s.call('GET', '/api/health', { ip: '198.51.100.41' })).json.usedToday;
  assert.ok(mine.thisNetwork > 0 && mine.thisNetwork <= mine.writes, JSON.stringify(mine));
  assert.deepEqual([theirs.thisNetwork, theirs.writes], [0, mine.writes], 'each address sees the total and its own share');
  // The share of the address that started the space is used up; the total is far from it.
  const day = new Date(s.clock.now()).toISOString().slice(0, 10);
  const shares = s.db.raw.prepare('SELECT day FROM usage WHERE day LIKE ?').all(day + '#%');
  assert.equal(shares.length, 1, 'one row for the one address that has written');
  s.db.raw.prepare('UPDATE usage SET writes = ? WHERE day = ?').run(SERVER_LIMITS.rowsWrittenPerOriginPerDay, shares[0].day);
  const capped = await command(s, sp, 'submitBill', [{}]);
  assert.deepEqual([capped.status, capped.json.code], [429, 'capacity'], JSON.stringify(capped.json));
  assert.match(capped.json.error, /^Your network has used its share/);
  assert.equal((await s.call('POST', '/api/spaces')).json.code, 'capacity', 'nor a new space from there');
  assert.equal((await s.call('GET', `/api/spaces/${sp.space}/entries`, { key: sp.key })).status, 200, 'reading still works');
  // Everyone else carries on, in that space too: a donor on another network can still give.
  const p = await pledge(s, sp.token, {}, { ip: '198.51.100.41' });
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.equal((await s.call('POST', '/api/spaces', { ip: '198.51.100.41' })).status, 201);
  s.clock.skip(DAY);
  assert.equal((await s.call('POST', '/api/spaces')).status, 201, 'the next day starts from zero');
  // Old counts are cleared away with the housekeeping that rides on a new space.
  s.clock.skip(40 * DAY);
  assert.equal((await s.call('POST', '/api/spaces', { ip: '198.51.100.42' })).status, 201);
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM usage WHERE day < ?').get(day + '~').n, 0, 'counts older than a month are gone');
});

test('a donor whose network address changes between opening the link and paying is not held for it', async () => {
  // Seen on the first deployment: the test machine's requests left from a different address each time, and every gift
  // was held as "submitted within a second of opening the page". Phones that change network do the same.
  const s = setup();
  const sp = await spaceWithAppeal(s);
  assert.equal((await openLink(s, sp.token, { ip: '203.0.113.5' })).status, 200);
  s.clock.skip(5000);
  const p = await s.call('POST', '/api/donor/pledge', { ip: '198.51.100.77', body: { token: sp.token, donationId: id('don'), giftSen: 2000, secondsOnPage: 5 } });
  assert.deepEqual([p.status, p.json.held], [200, false], JSON.stringify(p.json));
  assert.equal((await s.call('POST', '/api/donor/settle', { ip: '192.0.2.9', body: { token: sp.token, paymentId: p.json.payment.paymentId, outcome: 'succeeded' } })).json.status, 'applied');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
});

test('a gift made faster than a person could is held for a check, whatever the page claims', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  // A script goes straight to the pledge and claims a minute on the page. The server never saw the link opened.
  const direct = await s.call('POST', '/api/donor/pledge', { body: { token: sp.token, donationId: id('don'), giftSen: 2000, secondsOnPage: 60 } });
  assert.deepEqual([direct.status, direct.json.held], [200, true]);
  const done = await settle(s, sp.token, direct.json.payment.paymentId);
  assert.equal(done.json.status, 'applied');
  let entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'review', 'paid'], 'paid, and not assigned to the bill');
  assert.match(entries[1].reason, /within a second of opening the page/);
  assert.equal(new Ledger({ store: new MemoryStore(entries), secret: 'x', bills: DEMO_BILLS }).bills()['bill-kopi'].countedSen, 0, 'it does not count towards the bill yet');
  assert.equal((await command(s, sp, 'allocate', [entries[0].donationId, 'bill-kopi'])).status, 200);
  entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'review', 'paid', 'allocated']);
  // An amount far above anything suggested is held too.
  const big = await pledge(s, sp.token, { giftSen: 300_000 });
  assert.equal(big.json.held, true);
  // Amounts a person cannot have meant are refused outright.
  for (const giftSen of [0, -5, 999, 2000.5, '2000', 5_000_001, null]) assert.equal((await s.call('POST', '/api/donor/pledge', { body: { token: sp.token, donationId: id('don'), giftSen } })).status, 400, String(giftSen));
});

test('a donor’s page sees the bill’s totals and its own gifts, never who else gave', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json;
  const mk = async (donorId) => (await s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.adminKey, body: { appeals: [{ appealId: id('ap'), donorId, billId: 'bill-kopi', ladder: [2000] }] } })).json.results[0];
  const a = await mk('D-AAA'), b = await mk('D-BBB');
  const pa = await pledge(s, a.token), pb = await pledge(s, b.token, { giftSen: 2500 });
  await settle(s, a.token, pa.json.payment.paymentId);
  await settle(s, b.token, pb.json.payment.paymentId);
  await s.call('POST', '/api/donor/answer', { body: { token: b.token, answer: 'optout' } });
  const seen = (await openLink(s, a.token)).json.entries;
  assert.equal(JSON.stringify(seen).includes('D-BBB'), false, 'the other donor’s id is not there');
  assert.equal(JSON.stringify(seen).includes(b.appealId), false, 'nor their link');
  assert.equal(seen.some((e) => e.type === 'optout'), false, 'nor that they opted out');
  const totals = new Ledger({ store: new MemoryStore(seen), secret: 'x', bills: DEMO_BILLS }).bills()['bill-kopi'];
  assert.deepEqual([totals.donations, totals.givers, totals.countedSen], [2, 2, 1970 + 2462], 'the totals are still right');
  assert.equal(seen.filter((e) => e.donorId === 'D-AAA').length, 1);
  // One donor's link cannot touch another donor's payment.
  assert.equal((await settle(s, a.token, pb.json.payment.paymentId)).status, 404);
  assert.equal((await s.call('POST', '/api/donor/redeliver', { body: { token: a.token, paymentId: pb.json.payment.paymentId } })).status, 404);
  // The organisation sees everything, including the opt-out.
  const all = (await s.call('GET', `/api/spaces/${sp.space}/entries`, { key: sp.adminKey })).json.entries;
  assert.equal(all.filter((e) => e.type === 'optout' && e.donorId === 'D-BBB').length, 1);
});

test('“not this time”, “don’t ask me again” and taking a link back', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const answer = (a, token = sp.token) => s.call('POST', '/api/donor/answer', { body: { token, answer: a } });
  assert.equal((await answer('skip')).status, 200);
  assert.equal((await answer('skip')).status, 200, 'said twice, recorded once');
  await answer('optout'); await answer('optout'); await answer('optin');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['skipped', 'optout', 'optin']);
  assert.equal((await answer('shout')).status, 400);
  // A link nobody used can be taken back, and then opens nothing. A link with an answer on the ledger stays.
  const extra = (await s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.key, body: { appeals: [{ appealId: id('ap'), donorId: 'D-777', billId: 'bill-kopi', ladder: [2000] }] } })).json.results[0];
  const back = await s.call('POST', `/api/spaces/${sp.space}/appeals/withdraw`, { key: sp.key, body: { appealIds: [extra.appealId, sp.appealId, 'ap_unknown000'] } });
  assert.deepEqual(back.json.withdrawn, [extra.appealId]);
  assert.deepEqual([(await openLink(s, extra.token)).status, (await openLink(s, extra.token)).json.code], [410, 'withdrawn']);
  assert.equal((await pledge(s, extra.token)).status, 410);
  assert.equal((await openLink(s, sp.token)).status, 200);
  // The donor whose link was taken back may be asked again straight away.
  const anew = await s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.key, body: { appeals: [{ appealId: id('ap'), donorId: 'D-777', billId: 'bill-kopi', ladder: [2000] }] } });
  assert.equal(anew.json.results[0].error, undefined);
});

test('bills are submitted, checked by someone else, and only then open for gifts, all through the API', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json; sp.key = sp.adminKey;
  const bill = { billId: 'bill-new1', animal: 'Tompok', kind: 'cat', need: 'Dental surgery', clinic: 'Klinik Contoh Empat', invoiceNo: 'KCE-1', rescuer: 'Rescuer D', totalSen: 40000 };
  assert.equal((await command(s, sp, 'submitBill', [bill])).status, 200);
  const twin = await command(s, sp, 'submitBill', [{ ...bill, billId: 'bill-new2' }]);
  assert.deepEqual([twin.status, /already on file/.test(twin.json.error)], [409, true]);
  const ask = (billId) => s.call('POST', `/api/spaces/${sp.space}/appeals`, { key: sp.key, body: { appeals: [{ appealId: id('ap'), donorId: 'D-' + id('x'), billId, ladder: [2000] }] } });
  assert.equal((await ask('bill-new1')).json.results[0].error, 'This bill is not open for gifts.');
  const self = await command(s, sp, 'verifyBill', ['bill-new1', { by: 'rescuer d', checks: { invoiceSeen: true, clinicConfirmed: true, amountMatches: true } }]);
  assert.match(self.json.error, /cannot be checked by the rescuer/);
  assert.match((await command(s, sp, 'verifyBill', ['bill-new1', { by: 'Farah', checks: { invoiceSeen: true } }])).json.error, /Not checked yet/);
  assert.equal((await command(s, sp, 'verifyBill', ['bill-new1', { by: 'Farah', checks: { invoiceSeen: true, clinicConfirmed: true, amountMatches: true } }])).status, 200);
  const link = (await ask('bill-new1')).json.results[0];
  assert.ok(link.token);
  const p = await pledge(s, link.token);
  assert.equal(p.status, 200);
  // Malformed commands are refused, not run.
  for (const body of [{ op: 'submitBill', args: 'x' }, { op: 'submitBill', args: [1, 2, 3, 4] }, { op: 'nope' }, { op: 'constructor' }, { op: '__proto__' }]) assert.equal((await s.call('POST', `/api/spaces/${sp.space}/commands`, { key: sp.key, body })).status, 400);
  assert.equal((await s.call('POST', `/api/spaces/${sp.space}/commands`, { key: sp.key, raw: '{not json', headers: { 'Content-Type': 'application/json' } })).status, 400);
  assert.equal((await command(s, sp, 'submitBill', [null])).status, 409);
});

test('two writes at the same moment both land, in order, on an unbroken chain', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json; sp.key = sp.adminKey;
  const bills = Array.from({ length: 3 }, (_, i) => ({ billId: 'bill-c' + i, animal: 'Cat ' + i, kind: 'cat', need: 'Check-up', clinic: 'Klinik ' + i, invoiceNo: 'INV-' + i, rescuer: 'Rescuer ' + i, totalSen: 20000 }));
  const results = await Promise.all(bills.map((b) => command(s, sp, 'submitBill', [b])));
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(entries.map((e) => e.seq), [1, 2, 3]);
  assert.deepEqual(await new Ledger({ store: new MemoryStore(entries), secret: 'x' }).verify(), { ok: true, entries: 3 });
});

test('a checkout that was opened and left is closed after 30 minutes and frees the link', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token);
  const back = (await openLink(s, sp.token)).json;
  assert.equal(back.payment.paymentId, p.json.payment.paymentId, 'coming back within the half hour picks the checkout up again');
  s.clock.skip(31 * MIN);
  const later = (await openLink(s, sp.token)).json;
  assert.equal(later.payment, null);
  assert.deepEqual(types(later.entries), ['pledged', 'failed']);
  // A payment that arrives for the closed pledge is not counted. It waits for a person.
  const lateSuccess = await settle(s, sp.token, p.json.payment.paymentId);
  assert.equal(lateSuccess.json.status, 'review');
});

test('one visitor cannot fill the database: a space holds a fixed number of lines, and the day has a ceiling', async () => {
  const s = setup();
  const sp = (await s.call('POST', '/api/spaces')).json; sp.key = sp.adminKey;
  const keep = SERVER_LIMITS.entriesPerSpace;
  SERVER_LIMITS.entriesPerSpace = 2;
  try {
    const bill = (i) => ({ billId: 'bill-f' + i, animal: 'Dog ' + i, kind: 'dog', need: 'Check-up', clinic: 'Klinik ' + i, invoiceNo: 'INV-' + i, rescuer: 'Rescuer ' + i, totalSen: 20000 });
    assert.equal((await command(s, sp, 'submitBill', [bill(1)])).status, 200);
    assert.equal((await command(s, sp, 'submitBill', [bill(2)])).status, 200);
    const full = await command(s, sp, 'submitBill', [bill(3)]);
    assert.deepEqual([full.status, /This ledger is full/.test(full.json.error)], [409, true]);
  } finally { SERVER_LIMITS.entriesPerSpace = keep; }
  s.db.raw.prepare('UPDATE usage SET writes = ?').run(SERVER_LIMITS.rowsWrittenPerDay);
  const capped = await command(s, sp, 'submitBill', [{}]);
  assert.deepEqual([capped.status, capped.json.code], [503, 'capacity']);
  assert.equal((await s.call('POST', '/api/spaces', { ip: '198.51.100.1' })).json.code, 'capacity');
  assert.equal((await s.call('GET', `/api/spaces/${sp.space}/entries`, { key: sp.key })).status, 200, 'reading still works');
  s.clock.skip(DAY);
  assert.equal((await s.call('POST', '/api/spaces', { ip: '198.51.100.1' })).status, 201, 'the next day starts from zero');
});

test('spaces nobody uses are removed after 30 days, and a space can be deleted by its owner', async () => {
  const s = setup();
  const old = await spaceWithAppeal(s), kept = await spaceWithAppeal(s, { ip: '198.51.100.3' });
  await pledge(s, old.token);
  s.clock.skip(29 * DAY);
  await command(s, kept, 'expirePledges', []);                      // reading is not "use"; a write is
  await command(s, kept, 'submitBill', [{ billId: 'bill-k1', animal: 'Kiki', kind: 'cat', need: 'Check-up', clinic: 'Klinik K', invoiceNo: 'K-1', rescuer: 'Rescuer K', totalSen: 20000 }]);
  s.clock.skip(2 * DAY);
  await s.call('POST', '/api/spaces', { ip: '198.51.100.4' });      // housekeeping rides along with this
  assert.equal((await s.call('GET', `/api/spaces/${old.space}/entries`, { key: old.key })).json.code, 'no_space');
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM entries WHERE space = ?').get(old.space).n, 0);
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM payments WHERE space = ?').get(old.space).n, 0);
  assert.equal((await openLink(s, old.token)).status >= 400, true);
  assert.equal((await s.call('GET', `/api/spaces/${kept.space}/entries`, { key: kept.key })).status, 200);
  assert.equal((await s.call('POST', `/api/spaces/${kept.space}/delete`, { key: 'wrong' })).status, 403);
  assert.equal((await s.call('POST', `/api/spaces/${kept.space}/delete`, { key: kept.key })).json.deleted, true);
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM appeals WHERE space = ?').get(kept.space).n, 0);
});

test('starting a demo stays cheap however many there are: the clean-up reads whole tables, so it runs once in twenty', async () => {
  const s = setup(), { tidyEvery } = SERVER_LIMITS;
  const statements = [], prepare = s.db.prepare;
  s.db.prepare = (sql) => { statements.push(sql); return prepare(sql); };
  const cleanups = () => statements.splice(0).filter((q) => /used_at < \?|DELETE FROM hits WHERE at/.test(q)).length;
  const start = async (n) => { const r = await s.call('POST', '/api/spaces', { ip: `198.51.100.${n}` }); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json; };
  const old = await start(1);
  assert.equal(cleanups(), 2, 'the first demo of a day cleans up');
  for (let n = 2; n <= tidyEvery; n++) await start(n);
  assert.equal(cleanups(), 0, 'the next nineteen do not');
  await start(tidyEvery + 1);
  assert.equal(cleanups(), 2);
  // Counting an address's demos goes through an index, so it does not read everybody else's.
  const plan = s.db.raw.prepare('EXPLAIN QUERY PLAN SELECT COUNT(*) AS n FROM spaces WHERE origin_tag = ? AND created_at > ?').all('x', 1).map((r) => r.detail).join(' ');
  assert.match(plan, /SEARCH spaces USING .*INDEX spaces_by_origin/);
  // More old demos than one clean-up removes: the oldest go first, in four statements, and none is left after the next.
  s.clock.skip(31 * DAY);
  const add = s.db.raw.prepare("INSERT INTO spaces (id, admin_hash, created_at, used_at, origin_tag) VALUES (?, 'x', ?, ?, 'x')");
  for (let n = 0; n < 40; n++) add.run('sp_left' + String(n).padStart(4, '0'), 1, 1 + n);
  const left = () => s.db.raw.prepare('SELECT COUNT(*) AS n FROM spaces WHERE used_at < ?').get(s.clock.now() - 30 * DAY).n;
  assert.equal(left(), 61);
  await start(50);
  assert.equal(statements.filter((q) => /^DELETE FROM (entries|payments|appeals|spaces)/.test(q)).length, 4);
  assert.equal(left(), 21);
  assert.equal((await s.call('GET', `/api/spaces/${old.space}/entries`, { key: old.adminKey })).status, 200, 'the newest of the old ones is still there');
  for (let n = 51; n <= 50 + tidyEvery; n++) await start(n);
  assert.equal(left(), 0);
  // A clean-up that fails is left for the next one. The visitor still gets the demo that was started.
  s.clock.skip(DAY);
  s.db.prepare = (sql) => { if (/used_at < \?/.test(sql)) throw new Error('D1_ERROR: storage is unavailable'); return prepare(sql); };
  const said = console.error; console.error = () => {};
  try { await start(90); } finally { console.error = said; }
});

test('a checkout the server never finished opening does not block the donor for good', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  // The server stops after it has noted that a checkout is being opened: the promise is on the ledger, the checkout is not there.
  const donationId = id('don'), { batch, prepare } = s.db, stopped = () => { throw new Error('D1_ERROR: stopped half way'); };
  s.db.batch = async (list) => { if (list.some((q) => /DELETE FROM payments WHERE id/.test(q.sql))) s.db.batch = s.db.prepare = stopped; return s.db.batch === stopped ? stopped() : batch(list); };
  const said = console.error; console.error = () => {};
  const cut = await pledge(s, sp.token, { donationId }).finally(() => { console.error = said; });
  assert.equal(cut.status, 500);
  Object.assign(s.db, { batch, prepare });
  const again = () => s.call('POST', '/api/donor/pledge', { body: { token: sp.token, donationId, giftSen: 2000, secondsOnPage: 5 } });
  const early = await again();
  assert.deepEqual([early.status, early.json.code], [409, 'busy'], 'for a minute it may still be on its way');
  s.clock.skip(MIN);
  const late = await again();
  assert.deepEqual([late.status, late.json.code], [409, 'closed']);
  assert.match(late.json.error, /did not open\. Choose the amount again\.$/);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'failed']);
  assert.equal(entries[1].reason, 'The checkout was never opened.');
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM payments').get().n, 0);
  assert.equal((await again()).json.code, 'closed', 'and it stays closed');
  // The donor starts again and pays.
  const p = await pledge(s, sp.token);
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.equal((await settle(s, sp.token, p.json.payment.paymentId)).json.status, 'applied');
});

test('when Cloudflare’s free allowance for the day is used up, the answer says so and when it ends', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  for (const kind of ['read', 'write']) {
    s.db.failNext = new Error(`D1_ERROR: Your account has exceeded D1's free tier daily row ${kind} limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.`);
    const r = await command(s, sp, 'expirePledges', []);
    if (r.status === 200) { const w = await s.call('POST', '/api/spaces', { ip: '198.51.100.9' }); assert.deepEqual([w.status, w.json.code], [503, 'capacity']); assert.match(w.json.error, /free database allowance for today\. It starts again at 08:00 Malaysia time\. Nothing was recorded\.$/); }
    else assert.deepEqual([r.status, r.json.code], [503, 'capacity']);
  }
});

test('when the database fails, the answer says nothing was recorded, and nothing was', async () => {
  const s = setup();
  const sp = await spaceWithAppeal(s);
  const p = await pledge(s, sp.token);
  s.db.failNext = new Error('D1_ERROR: storage is unavailable');
  const r = await settle(s, sp.token, p.json.payment.paymentId);
  assert.deepEqual([r.status, r.json], [500, { error: 'Something went wrong on the server. Nothing was recorded.', code: 'fault' }]);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged']);
  // The bank still holds its event, and sends it again: the payment is recorded then, once.
  assert.equal((await settle(s, sp.token, p.json.payment.paymentId)).json.status, 'applied');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
});

// ---------- Billplz's sandbox, played by a stand-in that follows Billplz's published API ----------
function billplzStandIn() {
  const bills = new Map(), calls = [];
  let down = false, n = 0;
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.Authorization });
    if (!url.startsWith(BILLPLZ_SANDBOX + '/api/v3/bills')) throw new Error('unexpected host: ' + url);
    if (down) return new Response('upstream error', { status: 502 });
    if (init.headers?.Authorization !== 'Basic ' + btoa('sandbox-api-key:')) return new Response(JSON.stringify({ error: { type: 'Unauthorized', message: 'Access denied' } }), { status: 401 });
    if (init.method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams(init.body)), billId = 'bz' + (++n).toString(36).padStart(6, '0');
      const bill = { id: billId, collection_id: f.collection_id, paid: false, state: 'due', amount: Number(f.amount), paid_amount: 0, due_at: '2026-12-22', email: f.email, mobile: null, name: f.name.toUpperCase(),
        url: `${BILLPLZ_SANDBOX}/bills/${billId}`, reference_1_label: f.reference_1_label, reference_1: f.reference_1, callback_url: f.callback_url, redirect_url: f.redirect_url, description: f.description };
      bills.set(billId, bill);
      return new Response(JSON.stringify(bill), { status: 200 });
    }
    const bill = bills.get(url.split('/').pop());
    return bill ? new Response(JSON.stringify(bill), { status: 200 }) : new Response(JSON.stringify({ error: { type: 'RecordNotFound', message: 'Not found' } }), { status: 404 });
  };
  /** The payer pays in Billplz's sandbox; this returns the callback Billplz would then send, signed with the X Signature key. */
  const pay = async (billId, change = {}) => {
    const bill = Object.assign(bills.get(billId), { paid: true, state: 'paid', paid_amount: bills.get(billId).amount, paid_at: '2026-12-22 12:30:00 +0800', ...change });
    const form = { id: bill.id, collection_id: bill.collection_id, paid: String(bill.paid), state: bill.state, amount: String(bill.amount), paid_amount: String(bill.paid_amount), due_at: bill.due_at, email: bill.email, mobile: '', name: bill.name, url: bill.url, paid_at: bill.paid_at };
    return new URLSearchParams({ ...form, x_signature: await xSignature(form, 'sandbox-x-signature-key') }).toString();
  };
  return { fetch, bills, calls, pay, setDown: (v) => { down = v; } };
}
const BILLPLZ_ENV = { BILLPLZ_API_KEY: 'sandbox-api-key', BILLPLZ_COLLECTION_ID: 'col_demo1', BILLPLZ_X_SIGNATURE_KEY: 'sandbox-x-signature-key' };
const callback = (s, form) => s.call('POST', '/api/webhooks/billplz', { raw: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });

test('with Billplz’s sandbox: the checkout is Billplz’s, and a payment is recorded from what Billplz itself says, once', async () => {
  const bz = billplzStandIn();
  const s = setup({ env: BILLPLZ_ENV, fetch: bz.fetch });
  assert.deepEqual((await s.call('GET', '/api/health')).json.providers, ['simulated', 'billplz-sandbox']);
  const sp = await spaceWithAppeal(s);
  assert.equal((await command(s, sp, 'setProvider', ['billplz'])).json.provider, 'billplz');
  const p = await pledge(s, sp.token, { giftSen: 3000 });
  assert.equal(p.status, 200, JSON.stringify(p.json));
  const billId = p.json.payment.paymentId, bill = bz.bills.get(billId);
  assert.deepEqual([p.json.payment.provider, p.json.payment.checkout], ['billplz', { kind: 'billplz', url: `https://www.billplz-sandbox.com/bills/${billId}` }]);
  assert.deepEqual([bill.amount, bill.collection_id, bill.reference_1, bill.callback_url, bill.redirect_url, bill.email],
    [3000, 'col_demo1', p.donationId, 'https://api.example/api/webhooks/billplz', `https://api.example/api/billplz/return/${sp.space}/${p.donationId}`, 'demo-donor@example.com']);
  assert.match(bill.description, /^Vet bill for Kopi: .* \(demo\)$/);
  // The page cannot settle a Billplz payment by pretending to be the bank.
  assert.equal((await settle(s, sp.token, billId)).status, 400);
  // A callback before anything was paid changes nothing, even with a valid signature.
  const early = await xSignature({ id: billId, paid: 'false', state: 'due' }, 'sandbox-x-signature-key');
  assert.equal((await callback(s, new URLSearchParams({ id: billId, paid: 'false', state: 'due', x_signature: early }).toString())).json.status, 'not-paid');
  // A forged "paid" callback: wrong signature is refused before anything else happens.
  const form = await bz.pay(billId);
  assert.equal((await callback(s, form.replace(/x_signature=[0-9a-f]+/, 'x_signature=' + '0'.repeat(64)))).status, 401);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged']);
  // The real callback, then Billplz's retries of it, then the donor's browser coming back.
  assert.equal((await callback(s, form)).json.status, 'applied');
  assert.equal((await callback(s, form)).json.status, 'duplicate');
  assert.equal((await callback(s, form)).json.status, 'duplicate');
  const back = await s.call('GET', `/api/billplz/return/${sp.space}/${p.donationId}?billplz%5Bid%5D=${billId}&billplz%5Bpaid%5D=true`);
  assert.deepEqual([back.status, back.headers.get('Location')], [302, `https://demo.example/site/give.html?return=${p.donationId}`]);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'paid', 'allocated']);
  assert.deepEqual([entries[1].eventId, entries[1].amountSen, entries[1].paymentId, entries[1].feeEstimated, entries[1].sandbox], [`billplz:${billId}:paid`, 3000, billId, true, true]);
  assert.equal(entries[1].at < Date.UTC(2026, 11, 23), true);
});

test('with Billplz’s sandbox: the browser coming back is enough, a lie in a callback is not, and odd payments wait for a person', async () => {
  const bz = billplzStandIn();
  // No X Signature key on this server: callbacks are then only a hint to go and ask Billplz.
  const s = setup({ env: { ...BILLPLZ_ENV, BILLPLZ_X_SIGNATURE_KEY: undefined }, fetch: bz.fetch });
  const sp = await spaceWithAppeal(s);
  await command(s, sp, 'setProvider', ['billplz']);
  const p = await pledge(s, sp.token);
  const billId = p.json.payment.paymentId;
  const lie = new URLSearchParams({ id: billId, collection_id: 'col_demo1', paid: 'true', state: 'paid', amount: '2000', paid_amount: '2000', paid_at: '2026-12-22 12:30:00 +0800' }).toString();
  assert.equal((await callback(s, lie)).json.status, 'not-paid', 'Billplz says the bill is still due, so nothing is recorded');
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged']);
  assert.equal((await callback(s, new URLSearchParams({ id: 'bz_unknown', paid: 'true', state: 'paid' }).toString())).json.status, 'unknown-payment');
  // The donor pays; no callback ever arrives; their browser comes back and the server asks Billplz.
  await bz.pay(billId);
  assert.equal((await s.call('GET', `/api/billplz/return/${sp.space}/${p.donationId}`)).status, 302);
  assert.deepEqual(types(await ledgerOf(s, sp)), ['pledged', 'paid', 'allocated']);
  assert.equal((await callback(s, lie)).json.status, 'duplicate', 'and the late callback adds nothing');
  // Paid less than the bill was opened for, or into another collection: kept for a person.
  for (const [change, words] of [[{ paid_amount: 500 }, /Paid amount differs/], [{ collection_id: 'col_other' }, /not the collecting organisation/]]) {
    const other = await spaceWithAppeal(s, { ip: '198.51.100.' + (++counter % 250) });
    await command(s, other, 'setProvider', ['billplz']);
    const q = await pledge(s, other.token, {}, { ip: '198.51.100.99' });
    await bz.pay(q.json.payment.paymentId, change);
    await s.call('GET', `/api/billplz/return/${other.space}/${q.donationId}`);
    const entries = await ledgerOf(s, other);
    assert.deepEqual(types(entries), ['pledged', 'review']);
    assert.match(entries[1].reason, words);
  }
  // The return address with ids that are not ids is refused, and an unknown one just sends the donor back.
  assert.equal((await s.call('GET', `/api/billplz/return/${sp.space}/not-an-id`)).status, 400);
  assert.equal((await s.call('GET', `/api/billplz/return/${sp.space}/don_unknown0001`)).status, 302);
});

test('with Billplz’s sandbox down or not set up, the donor is told and the pledge is closed', async () => {
  const bz = billplzStandIn();
  const s = setup({ env: BILLPLZ_ENV, fetch: bz.fetch });
  const sp = await spaceWithAppeal(s);
  await command(s, sp, 'setProvider', ['billplz']);
  bz.setDown(true);
  const p = await pledge(s, sp.token);
  assert.deepEqual([p.status, p.json.code], [502, 'provider']);
  assert.match(p.json.error, /Billplz’s sandbox did not open a bill \(HTTP 502\)\. Nothing was taken\./);
  const entries = await ledgerOf(s, sp);
  assert.deepEqual(types(entries), ['pledged', 'failed']);
  assert.equal(entries[1].reason, 'The payment provider did not open a checkout.');
  assert.equal(s.db.raw.prepare('SELECT COUNT(*) AS n FROM payments').get().n, 0, 'no half-opened payment is left behind');
  bz.setDown(false);
  assert.equal((await pledge(s, sp.token)).status, 200, 'the failed try did not use up the link');
  // A server without Billplz's keys does not offer it, and its callback address answers 404.
  const plain = setup();
  const sp2 = await spaceWithAppeal(plain);
  assert.equal((await command(plain, sp2, 'setProvider', ['billplz'])).status, 400);
  assert.equal((await callback(plain, 'id=x')).status, 404);
  assert.equal((await callback(s, 'id=' + 'x'.repeat(9000))).status, 413, 'nobody can make it read a long one');
  assert.ok(bz.calls.every((c) => c.url.startsWith('https://www.billplz-sandbox.com/')), 'every call went to the sandbox host');
});
