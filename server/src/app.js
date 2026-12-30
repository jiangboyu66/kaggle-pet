// The server side of Second Gift: one small HTTP API in front of the ledger.
//
// It exists for three things the browser cannot be trusted with:
//   1. Signing. Appeal links and payment events are signed with a key that never leaves the server.
//   2. Recording. A gift counts only when a signed provider event says so. A page cannot mark its own gift as paid.
//   3. Keeping. The ledger is in a database, where the unique keys make sure one payment is recorded once.
//
// The ledger rules themselves are the same code the browser-only demo runs (site/js/core). Nothing is re-implemented here.
//
// Each visitor works in a "space" of their own, so one person's demo never mixes with another's. A space has an
// admin key, held by the browser that created it. Donor pages need no key: the signed appeal link is their pass.
import { Ledger } from '../../site/js/core/ledger.js';
import { SandboxProvider, verifyEvent, DELIVERY_TOLERANCE_MS, SANDBOX_PAYEE } from '../../site/js/core/payments.js';
import { signAppeal, readAppeal, greetingName } from '../../site/js/core/appeal.js';
import { RateLimiter, assessPledge, LIMITS } from '../../site/js/core/guard.js';
import { splitCharge, feeFor, FEE_PRESETS, MIN_ASK_SEN, TIP_SEN } from '../../site/js/core/rules.js';
import { hmacHex, safeEqual, canonical, randomId } from '../../site/js/core/crypto.js';
import { DEMO_BILLS } from '../../site/js/demo.js';
import { Data, ensureSchema, isConflict, isSpent } from './db.js';
import { createBill, getBill, readBill, verifyXSignature, billplzReady } from './billplz.js';

export const VERSION = '1.0.5';
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MAX_GIFT_SEN = 5_000_000;
export const SERVER_LIMITS = {
  entriesPerSpace: 600,         // ledger lines one demo space may hold
  spacesPerOriginPerDay: 30,    // demo spaces one network address may start in a day (an office or a class shares one)
  spacesPerDay: 400,            // demo spaces everyone together may start in a day
  rowsWrittenPerDay: 70_000,    // stop before the database's free daily allowance (100,000 rows) runs out
  rowsWrittenPerOriginPerDay: 6_000, // one network address's share of that: about 30 full try-outs of the demo
  appealsPerRequest: 250,
  bodyBytes: 256 * 1024,
  spaceIdleDays: 30,            // a space nobody has used for this long is deleted
  tidyEvery: 20,                // the clean-up reads whole tables, so it rides on every 20th space of a day, the first included
  tidySpaces: 40,               // and removes up to this many old spaces: twice as many as were started since the last time
  openingMs: 60_000,            // a checkout that takes longer than this to open never will: the server stopped half way
  appealDays: 30,               // how long a link works
};

/** A refusal the caller is told about, as opposed to a fault in the server. */
export class Refusal extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const refuse = (status, message, code) => { throw new Refusal(status, message, code); };

const keyCache = new Map();
/** Separate keys for links, payment events and address tags, all derived from the one secret in the server's settings. */
function keysFor(secret) {
  if (!keyCache.has(secret)) {
    keyCache.set(secret, Promise.all(['appeal links', 'payment events', 'address tags'].map((use) => hmacHex(secret, 'second-gift/' + use)))
      .then(([token, event, origin]) => ({ token, event, origin })));
  }
  return keyCache.get(secret);
}
const configured = (env) => typeof env?.SIGNING_SECRET === 'string' && env.SIGNING_SECRET.length >= 32;

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env?.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const headers = { Vary: 'Origin' };
  if (origin && allowed.includes(origin)) {
    Object.assign(headers, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-SG-Timestamp, X-SG-Signature', 'Access-Control-Max-Age': '86400' });
  }
  return headers;
}

async function readJson(request) {
  if (Number(request.headers.get('Content-Length') ?? 0) > SERVER_LIMITS.bodyBytes) refuse(413, 'The request is too large.');
  const text = await request.text();
  if (text.length > SERVER_LIMITS.bodyBytes) refuse(413, 'The request is too large.');
  let body;
  try { body = JSON.parse(text); } catch { refuse(400, 'The request is not valid JSON.'); }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) refuse(400, 'The request must be a JSON object.');
  return body;
}

const idOf = (value, pattern, what) => (typeof value === 'string' && pattern.test(value) ? value : refuse(400, `That is not a valid ${what}.`));
const stripPayment = ({ space, provider, ...body }) => body;
/** Looks a name up in a table of our own, and never finds what every object inherits ("constructor", "__proto__"). */
const own = (table, name) => (typeof name === 'string' && Object.hasOwn(table, name) ? table[name] : undefined);
const presetOf = (name) => own(FEE_PRESETS, name) ?? FEE_PRESETS.billplz_basic;
const publicPayment = (p) => ({ paymentId: p.paymentId, intentId: p.intentId, amountSen: p.amountSen, rail: p.rail, status: p.status, createdAt: p.createdAt, checkout: p.checkout, provider: p.provider });
/** A rule of the ledger said no (a plain Error with words for a person). Anything else is a fault and is not shown. */
const isRuleRefusal = (err) => err?.constructor === Error && !/D1_|SQLITE/i.test(err.message);

/**
 * What a donor's page may see of a ledger: everything about the bills and their totals, the donor's own gifts and
 * answers, and other people's gifts without who gave them or which link they came through.
 */
export function donorView(entries, appeal, alias) {
  const mine = new Set(entries.filter((e) => e.type === 'pledged' && e.donorId === appeal.donorId).map((e) => e.donationId));
  return entries.filter((e) => (['optout', 'optin', 'skipped'].includes(e.type) ? e.donorId === appeal.donorId : e.type === 'review' ? mine.has(e.donationId) : true))
    .map((e) => (e.type === 'pledged' && e.donorId !== appeal.donorId ? { ...e, donorId: alias(e.donorId), appealId: undefined } : e));
}

/**
 * @param {{sha256:(text:string)=>string, now?:()=>number, fetch?:typeof fetch}} deps
 *   sha256: a fast fingerprint function (node:crypto on the server). fetch: how the server reaches the payment provider.
 * @returns {(request:Request, env:object)=>Promise<Response>}
 */
export function createApp({ sha256, now = Date.now, fetch: outbound = (...args) => fetch(...args) }) {
  // ---------- one request ----------
  async function context(request, env) {
    if (!env?.DB) refuse(503, 'The server has no database attached.', 'not_configured');
    if (!configured(env)) refuse(503, 'The server is not set up yet: its signing secret is missing.', 'not_configured');
    await ensureSchema(env.DB);
    const keys = await keysFor(env.SIGNING_SECRET);
    const address = request.headers.get('CF-Connecting-IP') ?? 'local', originTag = sha256(keys.origin + address).slice(0, 20);
    const payees = [SANDBOX_PAYEE, ...(billplzReady(env) ? [env.BILLPLZ_COLLECTION_ID] : [])];
    return { env, keys, now, sha256, data: new Data(env.DB, originTag), payees, originTag, self: new URL(request.url).origin,
      site: String(env.SITE_URL ?? '').replace(/\/+$/, '') };
  }

  async function roomToWrite(c) {
    const used = await c.data.usedToday(c.now());
    if (used.writes >= SERVER_LIMITS.rowsWrittenPerDay) refuse(503, 'This demo has used up its free database allowance for today. It starts again at 08:00 Malaysia time. Nothing was recorded.', 'capacity');
    // No single network address may use up what is there for everyone.
    if (used.thisNetwork >= SERVER_LIMITS.rowsWrittenPerOriginPerDay) refuse(429, 'Your network has used its share of this demo’s free database allowance for today. It starts again at 08:00 Malaysia time. Nothing was recorded.', 'capacity');
    return used;
  }

  /**
   * Runs `work` on a space's ledger and stores every line it added, all or nothing. If someone else wrote to the same
   * ledger in the meantime the database refuses the lines, and the work is done again on the new state.
   */
  async function withLedger(c, spaceId, work, alongside = () => []) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const all = await c.data.entries(spaceId), fresh = [];
      const store = { read: () => all, append: (e) => { all.push(e); fresh.push(e); } };
      const ledger = new Ledger({ store, secret: c.keys.event, now: c.now, bills: DEMO_BILLS, strictBills: true, expect: { currency: 'MYR', payee: c.payees },
        deliveryToleranceMs: DELIVERY_TOLERANCE_MS, sha256: c.sha256, maxEntries: SERVER_LIMITS.entriesPerSpace });
      const result = await work(ledger);
      const more = alongside(result, fresh);
      if (!fresh.length && !more.length) return { result, entries: all, fresh };
      try {
        await c.data.db.batch([...fresh.map((e) => c.data.insertEntry(spaceId, e)), ...more, c.data.touchSpace(spaceId, c.now()), c.data.usage(c.now(), 4 * fresh.length + 2 * more.length + 2)]);
        return { result, entries: all, fresh };
      } catch (err) { if (!isConflict(err)) throw err; }
    }
    return refuse(503, 'The ledger is busy. Nothing was recorded. Try again.', 'busy');
  }
  /** The same, with a ledger rule's "no" passed on to the caller in its own words. */
  const ruled = async (run) => { try { return await run(); } catch (err) { if (isRuleRefusal(err)) refuse(409, err.message, 'rule'); throw err; } };

  async function adminSpace(c, request, id) {
    idOf(id, /^sp_[a-z0-9]{8,24}$/, 'space');
    const space = await c.data.space(id);
    if (!space) refuse(404, 'This demo space no longer exists on the server. Spaces are removed after 30 days without use.', 'no_space');
    const key = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1] ?? '';
    if (!safeEqual(c.sha256(key), space.admin_hash)) refuse(403, 'The key for this demo space is not right.', 'forbidden');
    return space;
  }

  /** Reads a donor's link and finds its space. The link is the donor's only credential. */
  async function openAppeal(c, token) {
    let appeal;
    try { appeal = await readAppeal(token, c.keys.token, c.now()); } catch (err) { refuse(401, err.message, 'bad_link'); }
    if (appeal?.v !== 1 || typeof appeal.space !== 'string' || typeof appeal.appealId !== 'string') refuse(401, 'This link cannot be read.', 'bad_link');
    const space = await c.data.space(appeal.space);
    if (!space) refuse(404, 'This link belongs to a demo space that no longer exists.', 'no_space');
    const row = await c.data.appeal(space.id, appeal.appealId);
    if (!row) refuse(404, 'This link is not on file.', 'bad_link');
    if (row.withdrawn_at) refuse(410, 'This link was taken back by the fundraiser and is no longer in use.', 'withdrawn');
    return { appeal, space };
  }
  const viewFor = (c, space, appeal, entries) => donorView(entries, appeal, (donorId) => 'someone-' + c.sha256(c.keys.origin + space.id + donorId).slice(0, 8));

  // ---------- payments ----------
  /**
   * A provider's signed event arrives. Its signature and signing time are checked before anything is read from it,
   * then the ledger decides: applied, a repeat, or a case for a person. One event can write at most one line.
   */
  async function receive(c, delivery) {
    const event = await verifyEvent(delivery.rawBody, delivery.signature, c.keys.event, { timestamp: delivery.timestamp, now: c.now(), toleranceMs: DELIVERY_TOLERANCE_MS });
    const payment = await c.data.payment(String(event.paymentId));
    if (!payment) return { status: 'unknown-payment' };
    const { result, entries } = await withLedger(c, payment.space, async (ledger) => {
      if (payment.intentId !== event.intentId) {
        if (ledger.entries().some((e) => e.eventId === event.id)) return { status: 'duplicate' };
        await ledger.flag('The payment names a different order than the one it was opened for.', { eventId: String(event.id), amountSen: Number.isInteger(event.amountSen) ? event.amountSen : undefined });
        return { status: 'review' };
      }
      const applied = await ledger.applyCallback(delivery.rawBody, delivery.signature, delivery.timestamp);
      if (applied.status === 'applied' && applied.entry.type === 'paid') {
        const all = ledger.entries();
        // A gift that was flagged when it was pledged waits for a person. Every other gift is assigned to its bill at once.
        const held = all.some((e) => e.type === 'review' && e.donationId === event.intentId && !e.eventId && !e.resolvesSeq);
        if (!held) await ledger.allocate(event.intentId, Ledger.billOf(all, event.intentId));
      }
      return { status: applied.status };
    });
    return { ...result, space: payment.space, entries };
  }

  /** Has the simulated bank settle a payment, or send its last event again, and delivers the signed event to the ledger. */
  async function settleSimulated(c, payment, outcome) {
    if (payment.provider !== 'simulated') refuse(400, 'This payment is with Billplz’s sandbox. Its outcome comes from Billplz, not from this page.');
    const store = new Map([[payment.paymentId, stripPayment(payment)]]);
    const bank = new SandboxProvider({ secret: c.keys.event, preset: presetOf(payment.presetId), now: c.now, store });
    const delivery = await ruled(() => bank.simulate(payment.paymentId, outcome));
    // The bank decides a payment's outcome once. If two requests ask at the same moment, the database lets one of them
    // write the decision; the other reads it and delivers that same event, so there is never a second, different one.
    if (store.get(payment.paymentId).status !== payment.status && !(await c.data.movePayment(store.get(payment.paymentId), payment.status))) {
      return settleSimulated(c, await c.data.payment(payment.paymentId), outcome);
    }
    return receive(c, delivery);
  }

  /** What Billplz says about a bill becomes one signed event of our own, with an id that is the same however often Billplz says it. */
  async function recordBillplz(c, payment) {
    const bill = await getBill({ apiKey: c.env.BILLPLZ_API_KEY, id: payment.paymentId, fetch: outbound });
    if (!bill.paid || bill.state !== 'paid') return { status: 'not-paid' };
    const preset = presetOf(payment.presetId);
    const event = { id: `billplz:${bill.id}:paid`, type: 'payment.succeeded', paymentId: bill.id, intentId: payment.intentId, amountSen: bill.paidAmountSen, currency: 'MYR', payee: bill.collectionId,
      rail: payment.rail, feeSen: Number.isInteger(bill.paidAmountSen) ? feeFor(bill.paidAmountSen, preset.rails[payment.rail]) : 0, feeEstimated: true, at: bill.paidAtMs ?? c.now(), sandbox: true };
    const rawBody = canonical(event), timestamp = c.now();
    if (payment.status !== 'succeeded') await c.data.savePayment(payment.space, 'billplz', { ...stripPayment(payment), status: 'succeeded' }).run();
    return receive(c, { rawBody, timestamp, signature: await hmacHex(c.keys.event, `${timestamp}.${rawBody}`) });
  }

  /** Opens a checkout for a pledge at the space's provider. One pledge gets one payment, however often this is called. */
  async function openPayment(c, space, { donationId, amountSen, rail, billId, appeal, description }) {
    const placeholder = { paymentId: 'opening_' + donationId, intentId: donationId, amountSen, rail, status: 'opening', createdAt: c.now() };
    try { await c.data.savePayment(space.id, space.provider, placeholder).run(); } catch (err) {
      if (!isConflict(err)) throw err;
      const first = await c.data.paymentFor(space.id, donationId);
      if (!first || first.status === 'opening') refuse(409, 'This payment is being opened. Try again in a moment.', 'busy');
      return first;
    }
    let payment;
    try {
      if (space.provider === 'billplz') {
        if (!billplzReady(c.env)) refuse(503, 'Billplz’s sandbox is not set up on this server.');
        const bill = await createBill({ apiKey: c.env.BILLPLZ_API_KEY, collectionId: c.env.BILLPLZ_COLLECTION_ID, amountSen, name: greetingName(appeal.greet?.name) || 'Second Gift demo donor',
          email: 'demo-donor@example.com', description, callbackUrl: `${c.self}/api/webhooks/billplz`, redirectUrl: `${c.self}/api/billplz/return/${space.id}/${donationId}`, reference: donationId, fetch: outbound });
        payment = { paymentId: bill.id, intentId: donationId, amountSen, rail, reference: billId, status: 'pending', createdAt: c.now(), checkout: { kind: 'billplz', url: bill.url } };
      } else {
        const bank = new SandboxProvider({ secret: c.keys.event, preset: presetOf(appeal.fees), now: c.now });
        payment = { ...(await bank.createPayment({ intentId: donationId, amountSen, rail, reference: billId })) };
      }
      Object.assign(payment, { presetId: own(FEE_PRESETS, appeal.fees) ? appeal.fees : 'billplz_basic', appealId: appeal.appealId });
      await c.data.db.batch([c.data.db.prepare('DELETE FROM payments WHERE id = ?').bind(placeholder.paymentId), c.data.savePayment(space.id, space.provider, payment), c.data.usage(c.now(), 6)]);
    } catch (err) {
      await c.data.db.prepare('DELETE FROM payments WHERE id = ?').bind(placeholder.paymentId).run();
      throw err;
    }
    return { ...payment, space: space.id, provider: space.provider };
  }

  /**
   * The server stopped between "opening a checkout" and the checkout. No donor ever saw that checkout, so nothing can have
   * been paid: the promise is closed on the ledger, the try goes back on the link, and the donor is asked to start again.
   */
  async function giveUpOpening(c, space, appeal, stuck) {
    const mine = (await c.data.entries(space.id)).some((e) => e.type === 'pledged' && e.donationId === stuck.intentId && e.appealId === appeal.appealId);
    if (!mine) refuse(409, 'This payment is being opened. Try again in a moment.', 'busy');
    const { fresh } = await withLedger(c, space.id, (ledger) => ledger.closePledge(stuck.intentId, 'The checkout was never opened.'), () => [c.data.db.prepare("DELETE FROM payments WHERE id = ? AND status = 'opening'").bind(stuck.paymentId)]);
    if (fresh.length) await c.data.dropLatestHit(`pledge:appeal:${appeal.appealId}`);
    refuse(409, 'The checkout for this payment did not open. Choose the amount again.', 'closed');
  }

  /** The payment behind one of this link's own pledges, or a refusal. */
  async function ownPayment(c, space, appeal, paymentId) {
    const payment = await c.data.payment(idOf(paymentId, /^[A-Za-z0-9_]{4,64}$/, 'payment'));
    if (!payment || payment.space !== space.id || payment.appealId !== appeal.appealId) refuse(404, 'This payment does not belong to this link.');
    return payment;
  }

  // ---------- what the routes do ----------
  const routes = {
    async health(c0, request, env) {
      const out = { ok: true, service: 'second-gift', version: VERSION, configured: configured(env) && !!env?.DB, providers: ['simulated', ...(billplzReady(env) ? ['billplz-sandbox'] : [])],
        time: now(), limits: { entriesPerSpace: SERVER_LIMITS.entriesPerSpace, spaceIdleDays: SERVER_LIMITS.spaceIdleDays, appealDays: SERVER_LIMITS.appealDays } };
      if (out.configured) {
        try { const c = await context(request, env); out.usedToday = await c.data.usedToday(now()); out.database = 'ok'; } catch (err) { out.database = isSpent(err) ? 'allowance used up' : 'error'; out.ok = false; }
      }
      return [out.ok ? 200 : 503, out];
    },

    async createSpace(c) {
      const t = c.now(), used = await roomToWrite(c);
      if (used.spaces >= SERVER_LIMITS.spacesPerDay) refuse(503, 'Too many demo spaces were started today. Try again tomorrow, or use the browser-only demo.', 'capacity');
      if (await c.data.spacesToday(c.originTag, t - DAY) >= SERVER_LIMITS.spacesPerOriginPerDay) refuse(429, 'Too many demo spaces were started from this network today.', 'rate');
      const id = randomId('sp'), adminKey = randomId('key') + randomId('').slice(1) + randomId('').slice(1);
      await c.data.createSpace({ id, adminHash: c.sha256(adminKey), now: t, originTag: c.originTag });
      // Housekeeping rides along with a request that starts a space: no timer to set up or look after. The space is
      // there already, so a clean-up that fails is left for the next one and does not take it away from the visitor.
      if (used.spaces % SERVER_LIMITS.tidyEvery === 0) {
        try {
          await c.data.deleteSpaces(await c.data.staleSpaces(t - SERVER_LIMITS.spaceIdleDays * DAY, SERVER_LIMITS.tidySpaces), t);
          await c.data.dropOldHits(t - 2 * DAY);   // no limit looks back further than a day
          await c.data.dropOldUsage(new Date(t - 31 * DAY).toISOString().slice(0, 10));
        } catch (err) { console.error('second-gift: clean-up failed:', err?.message ?? err); }
      }
      return [201, { space: id, adminKey, provider: 'simulated', providers: ['simulated', ...(billplzReady(c.env) ? ['billplz-sandbox'] : [])], idleDays: SERVER_LIMITS.spaceIdleDays }];
    },

    async entries(c, request, env, [spaceId]) {
      const space = await adminSpace(c, request, spaceId);
      const since = Math.max(0, Number(new URL(request.url).searchParams.get('since')) || 0);
      return [200, { entries: await c.data.entries(space.id, since), provider: space.provider, providers: ['simulated', ...(billplzReady(c.env) ? ['billplz-sandbox'] : [])] }];
    },

    async deleteSpace(c, request, env, [spaceId]) {
      const space = await adminSpace(c, request, spaceId);
      await c.data.deleteSpaces([space.id], c.now());
      return [200, { deleted: true }];
    },

    /** Everything the organisation's side does to the ledger. Each is one method of the shared ledger code. */
    async command(c, request, env, [spaceId]) {
      const space = await adminSpace(c, request, spaceId);
      const { op, args = [], since = 0 } = await readJson(request);
      if (!Array.isArray(args) || args.length > 3) refuse(400, 'That command is not valid.');
      await roomToWrite(c);
      const [a, b, x] = args, opt = (o) => (o !== null && typeof o === 'object' && !Array.isArray(o) ? o : {});
      const onLedger = {
        submitBill: (l) => l.submitBill(opt(a)),
        verifyBill: (l) => l.verifyBill(a, { by: opt(b).by, checks: opt(opt(b).checks) }),
        rejectBill: (l) => l.rejectBill(a, { by: opt(b).by, reason: opt(b).reason }),
        billUpdate: (l) => l.billUpdate(a, { by: opt(b).by, text: opt(b).text }),
        allocate: (l) => l.allocate(a, b),
        disburse: (l) => l.disburse(a, { payee: opt(b).payee, payoutRef: opt(b).payoutRef }),
        disburseCarried: (l) => l.disburseCarried(a, { payee: opt(b).payee, payoutRef: opt(b).payoutRef }),
        carry: (l) => l.carry(a, b, { by: opt(x).by }),
        resolve: (l) => l.resolve(a),
        expirePledges: (l) => l.expirePledges(LIMITS.pledgeExpiresAfterMin * MIN),
      };
      let entries;
      if (own(onLedger, op)) ({ entries } = await ruled(() => withLedger(c, space.id, own(onLedger, op))));
      else if (op === 'refund') {
        const payment = await c.data.payment(idOf(a, /^[A-Za-z0-9_]{4,64}$/, 'payment'));
        if (!payment || payment.space !== space.id) refuse(404, 'This payment is not in this demo space.');
        if (payment.provider !== 'simulated') refuse(400, 'A Billplz payment is refunded in Billplz’s own dashboard, not from here.');
        // Asked before the bank moves anything: a gift the clinic was paid from, or one set aside for the next bill, is
        // not refunded by a click. Without this the bank would say "refunded" while the ledger says "paid out".
        const no = Ledger.refundRefusal(await c.data.entries(space.id), payment.intentId);
        if (no) refuse(409, no, 'rule');
        ({ entries } = await settleSimulated(c, payment, 'refunded'));
      } else if (op === 'setProvider') {
        if (a !== 'simulated' && !(a === 'billplz' && billplzReady(c.env))) refuse(400, 'That payment provider is not available on this server.');
        await c.data.setProvider(space.id, a);
        entries = await c.data.entries(space.id);
        return [200, { ok: true, provider: a, entries: entries.filter((e) => e.seq > since) }];
      } else refuse(400, 'That command is not known.');
      return [200, { ok: true, entries: entries.filter((e) => e.seq > since) }];
    },

    /**
     * Signs appeal links. The limits on asking live here, where a page cannot clear them.
     *
     * One donor gets one link in 30 days, and the database itself refuses a second one: two requests arriving at the
     * same moment cannot both get a link for the same donor. A link is signed only after its row is on file, and each
     * link is answered for separately, so one bad link in a request never hides what happened to the others.
     *
     * Sending a request again is safe. A link that was stored the first time comes back as the same link, with its
     * first creation time and end date, and nothing is stored twice. With `recover: true` nothing new is stored at
     * all: the page only learns which of the links it once sent are on file, after an answer was lost on the way.
     *
     * The limit per hour is counted before storing, so requests racing each other can pass it by one request's worth.
     */
    async createAppeals(c, request, env, [spaceId]) {
      const space = await adminSpace(c, request, spaceId);
      const { appeals, recover = false } = await readJson(request);
      if (!Array.isArray(appeals) || !appeals.length || appeals.length > SERVER_LIMITS.appealsPerRequest) refuse(400, `Send between 1 and ${SERVER_LIMITS.appealsPerRequest} appeals at a time.`);
      if (recover !== true) await roomToWrite(c);
      const t = c.now(), since = t - SERVER_LIMITS.appealDays * DAY, bills = Ledger.billRegistry(await c.data.entries(space.id), DEMO_BILLS);
      const onFile = async () => new Map((await c.data.appealsSince(space.id, since)).map((r) => [r.id, r]));
      const before = await onFile();
      const asked = new Set([...before.values()].map((r) => r.donor_id)), ids = new Set();
      let lastHour = [...before.values()].filter((r) => r.created_at > t - HOUR).length;
      const sign = (payload, createdAt) => signAppeal({ ...payload, expires: createdAt + SERVER_LIMITS.appealDays * DAY }, c.keys.token);
      const fresh = [], results = [];
      for (const raw of appeals) {
        const a = raw !== null && typeof raw === 'object' ? raw : {};
        try {
          const appealId = idOf(a.appealId, /^ap_[a-z0-9]{6,24}$/, 'appeal id');
          if (ids.has(appealId)) refuse(400, 'This link id appears twice in the request. Each link needs its own id.');
          ids.add(appealId);
          const donorId = typeof a.donorId === 'string' && a.donorId.length >= 1 && a.donorId.length <= 64 && !/[\u0000-\u001f]/.test(a.donorId) ? a.donorId : refuse(400, 'That is not a valid donor id.');
          if (bills.get(a.billId)?.status !== 'verified') refuse(409, 'This bill is not open for gifts.');
          const ladder = Array.isArray(a.ladder) && a.ladder.length >= 1 && a.ladder.length <= 6 && a.ladder.every((v) => Number.isInteger(v) && v >= MIN_ASK_SEN && v <= MAX_GIFT_SEN) ? a.ladder : refuse(400, 'The suggested amounts are not valid.');
          const g = a.greet !== null && typeof a.greet === 'object' ? a.greet : {};
          const greet = { ...(greetingName(g.name) ? { name: greetingName(g.name) } : {}), ...(Number.isInteger(g.lastGiftSen) && g.lastGiftSen > 0 && Number.isInteger(g.lastMonth) && g.lastMonth > 0 ? { lastGiftSen: g.lastGiftSen, lastMonth: g.lastMonth } : {}) };
          const payload = { v: 1, space: space.id, appealId, donorId, billId: a.billId, ladder, fees: own(FEE_PRESETS, a.fees) ? a.fees : 'billplz_basic', ...(Object.keys(greet).length ? { greet } : {}) };
          const same = before.get(appealId);
          if (same) {
            // This very link is on file already: the request is being sent again, and gets the link it got before.
            if (same.donor_id !== donorId || same.bill_id !== a.billId) refuse(409, 'This link id is already in use for another donor or bill.');
            results.push({ appealId, token: await sign(payload, same.created_at), createdAt: same.created_at, repeated: true });
            continue;
          }
          if (recover === true) { results.push({ appealId, missing: true, error: 'This link is not on file.' }); continue; }
          if (asked.has(donorId)) refuse(429, 'This donor was already asked in the last 30 days.');
          if (lastHour >= LIMITS.appealsPerFundraiserPerHour) refuse(429, 'Too many appeals created in the last hour.');
          results.push({ appealId, payload });
          fresh.push(payload); asked.add(donorId); lastHour += 1;
        } catch (err) {
          if (!(err instanceof Refusal)) throw err;
          results.push({ appealId: String(a.appealId ?? '').slice(0, 40), error: err.message });
        }
      }
      // Stored 40 at a time. If the database fails part of the way, what went in before stays in, and is answered for below.
      let tried = 0;
      for (; tried < fresh.length; tried += 40) {
        const part = fresh.slice(tried, tried + 40);
        try { await c.data.db.batch([...part.map((p) => c.data.insertAppeal(space.id, p, t, since)), c.data.touchSpace(space.id, t), c.data.usage(t, 2 * part.length + 2)]); } catch (err) {
          if (tried === 0) throw err; // nothing of this request is on file: the usual "nothing was recorded" is true
          break;
        }
      }
      // What is on file now decides every answer.
      const after = fresh.length ? await onFile() : before;
      const lost = new Set(fresh.slice(tried).map((p) => p.appealId)), taken = new Set([...after.values()].map((r) => r.donor_id));
      for (const r of results) {
        const p = r.payload;
        if (!p) continue;
        delete r.payload;
        const row = after.get(p.appealId);
        if (row && row.donor_id === p.donorId && row.bill_id === p.billId) Object.assign(r, { token: await sign(p, row.created_at), createdAt: row.created_at });
        else r.error = row ? 'This link id is already in use for another donor or bill.'
          : taken.has(p.donorId) ? 'This donor was already asked in the last 30 days.'
          : lost.has(p.appealId) ? 'The database stopped answering before this link was stored. It was not made. Send it again.'
          : 'This link id was used before. Make the link again to give it a new id.';
      }
      return [200, { results }];
    },

    /** Takes back links that nobody has opened a checkout from. Those donors may be asked again. */
    async withdrawAppeals(c, request, env, [spaceId]) {
      const space = await adminSpace(c, request, spaceId);
      const { appealIds } = await readJson(request);
      if (!Array.isArray(appealIds) || appealIds.length > 500) refuse(400, 'Send up to 500 appeal ids.');
      const used = new Set((await c.data.entries(space.id)).map((e) => e.appealId).filter(Boolean)), t = c.now(), gone = [];
      for (const id of new Set(appealIds)) if (typeof id === 'string' && !used.has(id) && (await c.data.appeal(space.id, id))?.withdrawn_at === null) gone.push(id);
      for (let i = 0; i < gone.length; i += 40) await c.data.db.batch([...gone.slice(i, i + 40).map((id) => c.data.withdrawAppeal(space.id, id, t)), c.data.usage(t, 40)]);
      return [200, { withdrawn: gone }];
    },

    /** What a donor's page shows: the link's own contents and the part of the ledger a donor may see. */
    async donorOpen(c, request) {
      const body = await readJson(request);
      const { appeal, space } = await openAppeal(c, body.token);
      const t = c.now(), since = Math.max(0, Number(body.since) || 0);
      if (since > 0 && !(await c.data.entries(space.id, since)).length) return [200, { unchanged: true }];
      let entries = await c.data.entries(space.id);
      const stale = t - LIMITS.pledgeExpiresAfterMin * MIN;
      // A checkout that was opened and left is closed, so it stops counting against the link.
      if (entries.some((e) => e.type === 'pledged' && e.at < stale && Ledger.stateOf(entries, e.donationId) === 'pledged')) {
        ({ entries } = await withLedger(c, space.id, (ledger) => ledger.expirePledges(LIMITS.pledgeExpiresAfterMin * MIN)));
      }
      // When this link was first opened: the pledge check uses it to tell a person from a script. It is kept for the
      // link, not for the network address that opened it, because a donor's address can change between opening the
      // link and paying (a phone that moves from Wi-Fi to mobile data, a carrier or a relay that shares addresses),
      // and an honest gift must not be held for that.
      const viewKey = `view:${appeal.appealId}`;
      if (!(await c.data.hits([viewKey], t - DAY))[viewKey]) await c.data.db.batch([c.data.addHit(viewKey, t), c.data.usage(t, 3)]);
      const open = [...entries].reverse().find((e) => e.type === 'pledged' && e.appealId === appeal.appealId && Ledger.stateOf(entries, e.donationId) === 'pledged');
      const payment = open ? await c.data.paymentFor(space.id, open.donationId) : null;
      return [200, { appeal, entries: viewFor(c, space, appeal, entries), head: entries.length, provider: space.provider, payment: payment && payment.status !== 'opening' ? publicPayment(payment) : null }];
    },

    /** A donor chooses an amount: the checks against abuse run, the pledge goes on the ledger, and a checkout is opened. */
    async donorPledge(c, request) {
      const body = await readJson(request);
      const { appeal, space } = await openAppeal(c, body.token);
      const donationId = idOf(body.donationId, /^don_[a-z0-9]{6,24}$/, 'donation id');
      const giftSen = Number.isInteger(body.giftSen) && body.giftSen >= MIN_ASK_SEN && body.giftSen <= MAX_GIFT_SEN ? body.giftSen : refuse(400, `The amount must be between RM ${MIN_ASK_SEN / 100} and RM ${(MAX_GIFT_SEN / 100).toLocaleString('en')}.`);
      const tipSen = body.tip === true ? TIP_SEN : 0, billId = typeof body.billId === 'string' ? body.billId.slice(0, 40) : appeal.billId, t = c.now();
      await roomToWrite(c);
      // The same pledge sent again (a double click, a retry after a lost answer) gets the first answer and uses up no limit.
      const before = await c.data.paymentFor(space.id, donationId);
      if (before?.status === 'opening' && t - before.createdAt > SERVER_LIMITS.openingMs) await giveUpOpening(c, space, appeal, before);
      if (before) {
        if (before.appealId !== appeal.appealId || before.status === 'opening') refuse(409, 'This payment is being opened. Try again in a moment.', 'busy');
        const entries = await c.data.entries(space.id);
        return [200, { payment: publicPayment(before), held: entries.some((e) => e.type === 'review' && e.donationId === donationId && !e.eventId && !e.resolvesSeq), entries: viewFor(c, space, appeal, entries) }];
      }
      // A "device" is a network address within one space. In a real deployment there is one space, so this is the
      // address. In the demo every visitor has a space, and people who share an address (an office, a class, a mobile
      // carrier) do not use up each other's tries. What one address may write in a day has its own ceiling above.
      const device = `${space.id}:${c.originTag}`;
      const keys = [`pledge:device:${device}`, `pledge:appeal:${appeal.appealId}`, `fail:device:${device}`], viewKey = `view:${appeal.appealId}`;
      const state = await c.data.hits([...keys, viewKey], t - DAY);
      // Time on the page is what the server saw, never more than what the page claims.
      const firstSeen = state[viewKey]?.[0], seconds = Math.min(Number(body.secondsOnPage) || 0, firstSeen ? (t - firstSeen) / 1000 : 0);
      delete state[viewKey];
      const limiter = new RateLimiter(state), added = [];
      limiter.hit = (key, at) => { added.push(c.data.addHit(key, at)); RateLimiter.prototype.hit.call(limiter, key, at); };
      const verdict = assessPledge({ deviceId: device, appealId: appeal.appealId, amountSen: giftSen, ladder: appeal.ladder, secondsOnPage: seconds, now: t }, limiter);
      if (added.length) await c.data.db.batch([...added, c.data.usage(t, 2 * added.length + 1)]);
      if (verdict.action === 'block') return [429, { blocked: verdict.reasons }];
      const charge = splitCharge(giftSen, tipSen, presetOf(appeal.fees));
      let description = 'Vet bill';
      await ruled(() => withLedger(c, space.id, async (ledger) => {
        const bill = ledger.registry().get(billId);
        if (bill?.status !== 'verified') refuse(409, 'This bill is not open for gifts.', 'closed');
        if (bill.totalSen - (ledger.bills()[billId]?.countedSen ?? 0) <= 0) refuse(409, `${bill.animal}’s bill is already covered.`, 'covered');
        description = `Vet bill for ${bill.animal}: ${bill.need} (demo)`;
        if (ledger.entries().some((e) => e.donationId === donationId)) refuse(409, 'This payment attempt is closed. Start a new one.', 'closed');
        await ledger.pledge({ donationId, amountSen: charge.chargedSen, tipSen, donorId: appeal.donorId, appealId: appeal.appealId, billId, rail: charge.rail.id });
        if (verdict.action === 'review') await ledger.flag(verdict.reasons.join(' '), { donationId, amountSen: charge.chargedSen });
      }));
      let payment;
      try { payment = await openPayment(c, space, { donationId, amountSen: charge.chargedSen, rail: charge.rail.id, billId, appeal, description }); } catch (err) {
        if (err instanceof Refusal && err.code === 'busy') throw err;
        await withLedger(c, space.id, (ledger) => ledger.closePledge(donationId, 'The payment provider did not open a checkout.'));
        await c.data.dropLatestHit(keys[1]); // the donor did nothing wrong: the try goes back on the link
        if (err instanceof Refusal) throw err;
        return refuse(502, `${isRuleRefusal(err) ? err.message : 'The payment provider could not be reached.'} Nothing was taken.`, 'provider');
      }
      return [200, { payment: publicPayment(payment), held: verdict.action === 'review', entries: viewFor(c, space, appeal, await c.data.entries(space.id)) }];
    },

    /** The page plays the bank of the simulated provider. The bank signs the outcome; the page never sees the key. */
    async donorSettle(c, request) {
      const body = await readJson(request);
      const { appeal, space } = await openAppeal(c, body.token);
      const payment = await ownPayment(c, space, appeal, body.paymentId);
      if (!['succeeded', 'failed'].includes(body.outcome)) refuse(400, 'That outcome is not known.');
      await roomToWrite(c);
      const wasPending = payment.status === 'pending';
      const { status, entries } = await settleSimulated(c, payment, body.outcome);
      if (wasPending && body.outcome === 'failed') {
        if (body.cancelled === true) await c.data.dropLatestHit(`pledge:appeal:${appeal.appealId}`); // changing one's mind does not use up the link
        else await c.data.db.batch([c.data.addHit(`fail:device:${space.id}:${c.originTag}`, c.now()), c.data.usage(c.now(), 3)]);
      }
      return [200, { status, entries: viewFor(c, space, appeal, entries) }];
    },

    /** The bank sends its last event for a payment again, as providers do when they got no answer. */
    async donorRedeliver(c, request) {
      const body = await readJson(request);
      const { appeal, space } = await openAppeal(c, body.token);
      const payment = await ownPayment(c, space, appeal, body.paymentId);
      if (!payment.lastEvent) refuse(409, 'This payment has no outcome yet, so there is nothing to send again.');
      const before = (await c.data.entries(space.id)).length;
      const { status, entries } = await settleSimulated(c, payment, payment.lastEvent.type.replace('payment.', ''));
      return [200, { status, before, after: entries.length, entries: viewFor(c, space, appeal, entries) }];
    },

    /** "Not this time", "don't ask me again", and taking the second one back. */
    async donorAnswer(c, request) {
      const body = await readJson(request);
      const { appeal, space } = await openAppeal(c, body.token);
      const act = own({ skip: (l) => l.skip(appeal.donorId, appeal.appealId), optout: (l) => l.optOut(appeal.donorId, appeal.appealId), optin: (l) => l.optIn(appeal.donorId, appeal.appealId) }, body.answer);
      if (!act) refuse(400, 'That answer is not known.');
      await roomToWrite(c);
      const { entries } = await ruled(() => withLedger(c, space.id, act));
      return [200, { entries: viewFor(c, space, appeal, entries) }];
    },

    /** Where the simulated bank's events arrive. Anyone can post here; only an event signed with the server's key changes anything. */
    async simulatedWebhook(c, request) {
      const rawBody = await request.text();
      if (rawBody.length > 8192) refuse(413, 'The request is too large.');
      const delivery = { rawBody, timestamp: request.headers.get('X-SG-Timestamp') ?? undefined, signature: request.headers.get('X-SG-Signature') ?? '' };
      try { return [200, { status: (await receive(c, delivery)).status }]; } catch (err) {
        if (isRuleRefusal(err)) refuse(/signature|signed too long ago/.test(err.message) ? 401 : 400, err.message, 'rejected');
        throw err;
      }
    },

    /** Where Billplz's sandbox reports a payment. What is recorded comes from asking Billplz itself, not from this request. */
    async billplzWebhook(c, request) {
      if (!billplzReady(c.env)) refuse(404, 'Billplz’s sandbox is not set up on this server.');
      const text = await request.text();
      if (text.length > 8192) refuse(413, 'The request is too large.');
      const form = Object.fromEntries(new URLSearchParams(text));
      if (c.env.BILLPLZ_X_SIGNATURE_KEY && !(await verifyXSignature(form, c.env.BILLPLZ_X_SIGNATURE_KEY))) refuse(401, 'Billplz callback signature is not valid.', 'rejected');
      const payment = await c.data.payment(readBill(form).id);
      if (!payment || payment.provider !== 'billplz') return [200, { status: 'unknown-payment' }];
      return [200, { status: (await recordBillplz(c, payment)).status }];
    },

    /** The donor comes back from Billplz. The server asks Billplz what happened, then sends the donor to their page. */
    async billplzReturn(c, request, env, [spaceId, donationId]) {
      idOf(spaceId, /^sp_[a-z0-9]{8,24}$/, 'space'); idOf(donationId, /^don_[a-z0-9]{6,24}$/, 'donation id');
      const payment = await c.data.paymentFor(spaceId, donationId);
      if (payment?.provider === 'billplz' && billplzReady(c.env)) { try { await recordBillplz(c, payment); } catch (err) { if (!isRuleRefusal(err) && !(err instanceof Refusal)) throw err; } }
      return [302, null, { Location: `${c.site}/give.html?return=${donationId}` }];
    },
  };

  const table = [
    ['GET', /^\/api\/health$/, 'health', false],
    ['POST', /^\/api\/spaces$/, 'createSpace'],
    ['GET', /^\/api\/spaces\/([^/]+)\/entries$/, 'entries'],
    ['POST', /^\/api\/spaces\/([^/]+)\/delete$/, 'deleteSpace'],
    ['POST', /^\/api\/spaces\/([^/]+)\/commands$/, 'command'],
    ['POST', /^\/api\/spaces\/([^/]+)\/appeals$/, 'createAppeals'],
    ['POST', /^\/api\/spaces\/([^/]+)\/appeals\/withdraw$/, 'withdrawAppeals'],
    ['POST', /^\/api\/donor\/open$/, 'donorOpen'],
    ['POST', /^\/api\/donor\/pledge$/, 'donorPledge'],
    ['POST', /^\/api\/donor\/settle$/, 'donorSettle'],
    ['POST', /^\/api\/donor\/redeliver$/, 'donorRedeliver'],
    ['POST', /^\/api\/donor\/answer$/, 'donorAnswer'],
    ['POST', /^\/api\/webhooks\/simulated$/, 'simulatedWebhook'],
    ['POST', /^\/api\/webhooks\/billplz$/, 'billplzWebhook'],
    ['GET', /^\/api\/billplz\/return\/([^/]+)\/([^/]+)$/, 'billplzReturn'],
  ];

  return async function handle(request, env) {
    const base = { ...corsHeaders(request, env), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const send = (status, body, extra = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...base, ...(body === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }), ...extra } });
    try {
      if (request.method === 'OPTIONS') return send(204, null);
      const path = new URL(request.url).pathname;
      const found = table.find(([method, pattern]) => method === request.method && pattern.test(path));
      if (!found) return send(404, { error: 'There is nothing at this address.' });
      const [, pattern, name, needsContext = true] = found;
      const c = needsContext ? await context(request, env) : null;
      const [status, body, extra] = await routes[name](c, request, env, pattern.exec(path).slice(1));
      return send(status, body, extra);
    } catch (err) {
      if (err instanceof Refusal) return send(err.status, { error: err.message, code: err.code });
      if (isSpent(err)) return send(503, { error: 'This demo has used up its free database allowance for today. It starts again at 08:00 Malaysia time. Nothing was recorded.', code: 'capacity' });
      console.error('second-gift: request failed:', err?.message ?? err); // the message only: never a body, a link or a key
      return send(500, { error: 'Something went wrong on the server. Nothing was recorded.', code: 'fault' });
    }
  };
}
