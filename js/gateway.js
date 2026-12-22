// One set of actions for the pages, with two ways of carrying them out.
//
// Browser-only mode: the page itself runs the checks, signs with the public demo key and plays the bank.
// Server mode: the page asks the server, which holds the key, runs the same checks and keeps the record.
// The pages call the functions below and do not need to know which mode they are in.
import { store, ledger, api, serverMode, space, provider, withLimiter, deviceId, settings, closeStalePledges, adminCall, syncLedger, ledgerChanged, serverDown, DEMO_SECRET } from './app.js';
import { isDown } from './remote.js';
import { signAppeal, readAppeal } from './core/appeal.js';
import { assessAppeal, releaseAppeal, assessPledge, recordFailedPayment, releasePledge } from './core/guard.js';
import { splitCharge, TIP_SEN } from './core/rules.js';
import { Ledger } from './core/ledger.js';
import { hmacHex, canonical, randomId, b64url } from './core/crypto.js';

export const APPEAL_DAYS = 30;
const DAY = 86_400_000;

// ---------- appeals (the fundraiser's side) ----------
/**
 * Makes signed links. `items` are appeals without a token; the answer has one entry per item, in order:
 * `{ appeal }` with the token and creation time filled in, or `{ error }` with the reason the limits gave.
 */
export async function makeAppeals(items) {
  if (!serverMode) {
    const out = [];
    for (const a of items) {
      const verdict = withLimiter((lim) => assessAppeal({ donorId: a.donorId, fundraiserId: 'demo-fundraiser', now: Date.now() }, lim));
      if (verdict.action !== 'allow') { out.push({ error: verdict.reasons.join(' ') }); continue; }
      const createdAt = Date.now();
      out.push({ appeal: { ...a, createdAt, token: await signAppeal({ appealId: a.appealId, donorId: a.donorId, billId: a.billId, ladder: a.ladder, expires: createdAt + APPEAL_DAYS * DAY }, DEMO_SECRET) } });
    }
    return out;
  }
  const out = [];
  for (let i = 0; i < items.length; i += 200) {
    const part = items.slice(i, i + 200);
    const { results } = await adminCall('POST', '/appeals', { appeals: part.map((a) => ({ appealId: a.appealId, donorId: a.donorId, billId: a.billId, ladder: a.ladder, fees: settings().preset,
      greet: { name: a.donorName, lastGiftSen: a.lastGiftSen, lastMonth: a.lastMonth } })) });
    const byId = new Map(results.map((r) => [r.appealId, r]));
    for (const a of part) { const r = byId.get(a.appealId); out.push(r?.token ? { appeal: { ...a, createdAt: r.createdAt, token: r.token } } : { error: r?.error ?? 'The server did not sign this link.' }); }
  }
  return out;
}

/** Takes back links that nobody has opened a checkout from, and frees those donors to be asked. Resolves to how many. */
export async function withdrawAppeals(ids) {
  const list = store.get('appeals', []);
  let gone;
  if (!serverMode) {
    const used = new Set(ledger.entries().map((e) => e.appealId).filter(Boolean));
    gone = list.filter((a) => ids.includes(a.appealId) && !used.has(a.appealId));
    store.set('withdrawn', [...store.get('withdrawn', []), ...gone.map((a) => a.appealId)].slice(-5000));
    withLimiter((lim) => { for (const a of gone) releaseAppeal(a.donorId, lim); });
  } else {
    const { withdrawn } = await adminCall('POST', '/appeals/withdraw', { appealIds: ids });
    gone = list.filter((a) => withdrawn.includes(a.appealId));
  }
  const dropped = new Set(gone.map((a) => a.appealId));
  store.set('appeals', list.filter((a) => !dropped.has(a.appealId)));
  return gone.length;
}

/** Refunds a paid gift through the simulated bank. */
export async function refund(paymentId) {
  if (serverMode) return ledger.command('refund', [paymentId]);
  const cb = await provider().simulate(paymentId, 'refunded');
  return ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
}

// ---------- the donor's side ----------
let donorHead = 0; // how far this donor page has read the server's ledger

/**
 * True when this browser also holds the fundraiser's side of the link, so that its “Bills and ledger” page shows the
 * ledger this gift is on. On a donor's own device that page would show another, empty demo. The link's contents are
 * read here without checking them: this only decides which sentence to show, and the server decides everything else.
 */
export function madeHere(token) {
  if (!serverMode) return true;
  try { return JSON.parse(b64url.decode(token.split('.')[0])).space === space()?.id; } catch { return false; }
}

/**
 * Opens a donor's link. Resolves to the link's contents, the fee table it was made with, and a checkout that was
 * started from it and not finished, if there is one. Throws with words for the donor when the link is no good.
 */
export async function openAppeal(token) {
  if (serverMode) {
    const r = await api.call('POST', '/api/donor/open', { body: { token } });
    ledger.replace(r.entries); donorHead = r.head ?? 0;
    return { appeal: r.appeal, payment: r.payment, provider: r.provider };
  }
  const appeal = await readAppeal(token, DEMO_SECRET);
  // A link the fundraiser took back before sending it. In this mode the list lives in this browser.
  if (store.get('withdrawn', []).includes(appeal.appealId)) throw new Error('This link was taken back by the fundraiser and is no longer in use.');
  const mine = store.get('appeals', []).find((a) => a.appealId === appeal.appealId);
  await closeStalePledges();
  const entries = ledger.entries();
  const open = [...entries].reverse().find((e) => e.type === 'pledged' && e.appealId === appeal.appealId && Ledger.stateOf(entries, e.donationId) === 'pledged');
  const payment = open ? await provider().createPayment({ intentId: open.donationId, amountSen: open.amountSen, rail: open.rail, reference: open.billId }) : null;
  return { appeal: { ...appeal, fees: settings().preset, ...(mine ? { greet: { name: mine.donorName, lastGiftSen: mine.lastGiftSen, lastMonth: mine.lastMonth } } : {}) }, payment, provider: 'simulated' };
}

/** Looks for news on the server for an open donor page. True if what the page shows may have changed. */
export async function refreshDonor(token) {
  if (!serverMode) return false;
  const r = await api.call('POST', '/api/donor/open', { body: { token, since: donorHead } });
  if (r.unchanged) return false;
  donorHead = r.head ?? donorHead;
  return ledger.replace(r.entries);
}

/**
 * A donor has chosen an amount. Resolves to `{ blocked: [reasons] }` when the limits say no, otherwise to the
 * checkout that was opened: `{ payment }`.
 */
export async function startGift({ token, appeal, bill, giftSen, tip, donationId, secondsOnPage, feePreset }) {
  if (serverMode) {
    const r = await api.call('POST', '/api/donor/pledge', { body: { token, donationId, giftSen, tip, billId: bill.id, secondsOnPage }, allow: [429] });
    if (r.blocked) return { blocked: r.blocked };
    ledger.replace(r.entries);
    return { payment: r.payment };
  }
  const verdict = withLimiter((lim) => assessPledge({ deviceId: deviceId(), appealId: appeal.appealId, amountSen: giftSen, ladder: appeal.ladder, secondsOnPage, now: Date.now() }, lim));
  if (verdict.action === 'block') return { blocked: verdict.reasons };
  const tipSen = tip ? TIP_SEN : 0, c = splitCharge(giftSen, tipSen, feePreset);
  await ledger.pledge({ donationId, amountSen: c.chargedSen, tipSen, donorId: appeal.donorId, appealId: appeal.appealId, billId: bill.id, rail: c.rail.id });
  if (verdict.action === 'review') await ledger.flag(verdict.reasons.join(' '), { donationId, amountSen: c.chargedSen });
  return { payment: await provider().createPayment({ intentId: donationId, amountSen: c.chargedSen, rail: c.rail.id, reference: bill.id }) };
}

/**
 * The simulated bank settles a payment and its signed event reaches the ledger. `held` is true for a gift that was
 * flagged when it was pledged: such a gift is recorded as paid and waits for a person before it is assigned.
 * Resolves to `{ status }`: applied, duplicate, or review.
 */
export async function settle({ token, appeal, bill, payment, outcome, cancelled = false, held = false }) {
  if (serverMode) {
    const r = await api.call('POST', '/api/donor/settle', { body: { token, paymentId: payment.paymentId, outcome, cancelled } });
    ledger.replace(r.entries);
    return { status: r.status };
  }
  const cb = await provider().simulate(payment.paymentId, outcome);
  const result = await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  if (outcome === 'failed') {
    if (cancelled) withLimiter((lim) => releasePledge(appeal.appealId, lim)); // changing one's mind does not use up the link
    else withLimiter((lim) => recordFailedPayment(deviceId(), lim, Date.now()));
  } else if (result.status === 'applied' && !held) await ledger.allocate(payment.intentId, bill.id);
  return { status: result.status };
}

/** The bank sends its confirmation for a payment once more, as providers do. Resolves to what the ledger made of it. */
export async function redeliver({ token, payment }) {
  if (serverMode) {
    const r = await api.call('POST', '/api/donor/redeliver', { body: { token, paymentId: payment.paymentId } });
    ledger.replace(r.entries);
    return { status: r.status, before: r.before, after: r.after };
  }
  const before = ledger.entries().length;
  const cb = await provider().simulate(payment.paymentId, 'succeeded');
  const r = await ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
  return { status: r.status, before, after: ledger.entries().length };
}

/**
 * Sends a payment confirmation that the page made up itself, for a hundred times the amount, signed with a key the
 * bank never had. Resolves to what happened to it: `refused` with the reason, and the ledger's length before and after.
 */
export async function forgeConfirmation({ token, payment }) {
  const before = ledger.entries().length, timestamp = Date.now();
  const rawBody = canonical({ id: randomId('evt'), type: 'payment.succeeded', paymentId: payment.paymentId, intentId: payment.intentId, amountSen: payment.amountSen * 100, currency: 'MYR', payee: 'sandbox-collection', rail: payment.rail, feeSen: 0, sandbox: true });
  const signature = await hmacHex('a key this page made up', `${timestamp}.${rawBody}`);
  let refused = null;
  try {
    if (serverMode) await api.call('POST', '/api/webhooks/simulated', { raw: rawBody, headers: { 'X-SG-Timestamp': String(timestamp), 'X-SG-Signature': signature } });
    else await ledger.applyCallback(rawBody, signature, timestamp);
  } catch (err) { if (isDown(err)) throw err; refused = err.message; }
  if (serverMode) await refreshDonor(token);
  return { refused, before, after: ledger.entries().length };
}

/** The donor's own word on being asked: 'skip' (not this time), 'optout' (don't ask me again) or 'optin' (take that back). */
export async function answer({ token, appeal, kind }) {
  if (serverMode) {
    const r = await api.call('POST', '/api/donor/answer', { body: { token, answer: kind } });
    ledger.replace(r.entries);
    return;
  }
  await { skip: () => ledger.skip(appeal.donorId, appeal.appealId), optout: () => ledger.optOut(appeal.donorId, appeal.appealId), optin: () => ledger.optIn(appeal.donorId, appeal.appealId) }[kind]();
}

// ---------- keeping an open page up to date (server mode) ----------
/**
 * Asks the server for news while the page is open and in view: every 5 seconds for the first few minutes after the
 * person last did something, then every 20, then not at all until they come back. A forgotten tab costs the server nothing.
 */
export function watch(look) {
  if (!serverMode) return;
  let active = Date.now(), timer = null, busy = false;
  const due = () => { const idle = Date.now() - active; return idle < 3 * 60_000 ? 5_000 : idle < 15 * 60_000 ? 20_000 : null; };
  const plan = () => { clearTimeout(timer); const wait = due(); timer = wait && document.visibilityState === 'visible' ? setTimeout(tick, wait) : null; };
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { if (await look()) ledgerChanged(); } catch (err) { if (isDown(err)) serverDown(err); } finally { busy = false; plan(); }
  };
  const wake = () => { active = Date.now(); if (!timer && !busy) tick(); };
  for (const name of ['pointerdown', 'keydown', 'focus']) window.addEventListener(name, wake, { passive: true });
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? wake() : clearTimeout(timer)));
  plan();
}
/** For the fundraiser's pages: loads the ledger of this browser's space once, then keeps it up to date. */
export async function startAdminSync() {
  if (!serverMode) return;
  try { if (await syncLedger()) ledgerChanged(); } catch (err) { if (!isDown(err) && err.code !== 'no_space') throw err; }
  watch(syncLedger);
}
