// One set of actions for the pages, with two ways of carrying them out.
//
// Browser-only mode: the page itself runs the checks, signs with the public demo key and plays the bank.
// Server mode: the page asks the server, which holds the key, runs the same checks and keeps the record.
// The pages call the functions below and do not need to know which mode they are in.
import { store, ledger, api, serverMode, space, provider, withLimiter, deviceId, settings, closeStalePledges, adminCall, syncLedger, ledgerChanged, serverDown, outsideIds, todayMonth, DEMO_SECRET } from './app.js';
import { isDown } from './remote.js';
import { poller } from './core/poll.js';
import { signAppeal, readAppeal } from './core/appeal.js';
import { assessAppeal, releaseAppeal, assessPledge, recordFailedPayment, releasePledge } from './core/guard.js';
import { askLadder, splitCharge, TIP_SEN } from './core/rules.js';
import { Ledger } from './core/ledger.js';
import { hmacHex, canonical, randomId, b64url } from './core/crypto.js';

export const APPEAL_DAYS = 30;
const DAY = 86_400_000;

// ---------- appeals (the fundraiser's side) ----------
// In server mode a link is stored on the server before its answer travels back. If that answer is lost (the network
// drops, the tab is closed), its donor would be held for 30 days by a link that nobody has. So every link is written
// down here, under the id it is sent with, before it is sent, and taken off again once the server has answered for it.
// What stays written down is asked about later, and the server answers with the link itself if it holds it.
const UNANSWERED = 'appeals-unanswered';
const NO_ANSWER = 'The server did not answer, so it is not known yet whether this link was made. Nothing is lost: it is looked for the next time this page is opened or links are made.';
const unanswered = () => store.get(UNANSWERED, []).filter((a) => a.sentAt > Date.now() - APPEAL_DAYS * DAY);
function forget(drafts) {
  const gone = new Set(drafts.map((a) => a.appealId)), left = unanswered().filter((a) => !gone.has(a.appealId));
  if (left.length) store.set(UNANSWERED, left); else store.remove(UNANSWERED);
}
/** What the server is told about one link, and all of it: the page says so, in these words, before a link is made. */
const wire = (a, number) => ({ appealId: a.appealId, donorId: number(a.donorId), billId: a.billId, ladder: a.ladder, fees: a.fees, greet: { name: a.donorName, lastGiftSen: a.lastGiftSen, lastMonth: a.lastMonth } });

/** Adds links to this browser's list, newest first, and never the same link twice. Returns how many were new. */
export function keepAppeals(list) {
  const have = store.get('appeals', []), known = new Set(have.map((a) => a.appealId));
  const added = list.filter((a) => !known.has(a.appealId));
  if (added.length) store.set('appeals', [...added, ...have]);
  return added.length;
}

/**
 * Sends drafts to the server, 200 at a time, and gives one answer per draft, in order: `{ appeal }`, `{ error }`, or
 * `{ error, unknown: true }` when no answer came and the server may or may not hold the link. With `recover` the
 * server stores nothing and only says which of the links it holds. A draft that was answered for is forgotten.
 */
async function askServer(drafts, recover = false) {
  const out = [], number = outsideIds(drafts.map((a) => a.donorId));
  for (let i = 0; i < drafts.length; i += 200) {
    const part = drafts.slice(i, i + 200);
    let answer;
    try { answer = await adminCall('POST', '/appeals', { appeals: part.map((a) => wire(a, number)), ...(recover ? { recover: true } : {}) }, { create: !recover }); } catch (err) {
      // A refusal is an answer: nothing of this request was stored. Silence is not: these stay written down.
      if (!isDown(err)) { forget(drafts.slice(i)); throw err; }
      forget(drafts.slice(i + 200)); // those were never sent
      return [...out, ...part.map(() => ({ error: NO_ANSWER, unknown: true })), ...drafts.slice(i + 200).map(() => ({ error: 'The server stopped answering before this link was sent, so it was not made.' }))];
    }
    const byId = new Map((answer?.results ?? []).map((r) => [r.appealId, r]));
    for (const a of part) {
      const r = byId.get(a.appealId), { sentAt, fees, ...appeal } = a;
      out.push(r?.token ? { appeal: { ...appeal, createdAt: r.createdAt, token: r.token } } : { error: r?.error ?? 'The server did not sign this link.' });
    }
    forget(part);
  }
  return out;
}

/** Asks about every link that was sent and never answered for. Found links join the list. `waiting` is how many are still unknown. */
async function settleUnanswered() {
  const drafts = unanswered();
  if (!drafts.length) return { found: [], waiting: 0 };
  const answers = await askServer(drafts, true), found = answers.filter((x) => x.appeal).map((x) => x.appeal);
  keepAppeals(found);
  return { found, waiting: answers.filter((x) => x.unknown).length };
}

/**
 * Looks on the server for links this browser sent and got no answer for. Those the server holds join the list here;
 * the others are forgotten, and their donors can be asked. Resolves to the links that were found. Never throws.
 */
export async function recoverAppeals() {
  if (!serverMode) return [];
  try { return (await settleUnanswered()).found; } catch { return []; }
}

/**
 * Makes signed links. `items` are appeals without a token; the answer has one entry per item, in order:
 * `{ appeal }` with the token and creation time filled in, or `{ error }` with the reason the limits gave.
 * In server mode `{ appeal, recovered: true }` is a link the server had stored in an earlier try, found again now,
 * and `{ error, unknown: true }` means no answer came: that link is looked for again later.
 */
export async function makeAppeals(items) {
  if (!serverMode) {
    const out = [], number = outsideIds(items.map((a) => a.donorId));
    for (const a of items) {
      const verdict = withLimiter((lim) => assessAppeal({ donorId: a.donorId, fundraiserId: 'demo-fundraiser', now: Date.now() }, lim));
      if (verdict.action !== 'allow') { out.push({ error: verdict.reasons.join(' ') }); continue; }
      const createdAt = Date.now();
      out.push({ appeal: { ...a, createdAt, token: await signAppeal({ appealId: a.appealId, donorId: number(a.donorId), billId: a.billId, ladder: a.ladder, expires: createdAt + APPEAL_DAYS * DAY }, DEMO_SECRET) } });
    }
    return out;
  }
  // First settle what an earlier try left open. While the server still gives no answer, nothing new is sent.
  const { found, waiting } = await settleUnanswered();
  if (waiting) return items.map(() => ({ error: NO_ANSWER, unknown: true }));
  const again = new Map(found.map((a) => [a.donorId, a])), out = new Array(items.length), fresh = [];
  items.forEach((a, i) => { if (again.has(a.donorId)) out[i] = { appeal: again.get(a.donorId), recovered: true }; else fresh.push([i, { ...a, fees: settings().preset, sentAt: Date.now() }]); });
  if (fresh.length) {
    store.set(UNANSWERED, [...unanswered(), ...fresh.map(([, a]) => a)]);
    (await askServer(fresh.map(([, a]) => a))).forEach((x, k) => { out[fresh[k][0]] = x; });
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
  // The ledger is asked first: a gift the clinic was paid from is not refunded by a click, here or on the server.
  const gift = ledger.entries().find((e) => e.type === 'paid' && e.paymentId === paymentId);
  const no = gift && Ledger.refundRefusal(ledger.entries(), gift.donationId);
  if (no) throw new Error(no);
  const cb = await provider().simulate(paymentId, 'refunded');
  return ledger.applyCallback(cb.rawBody, cb.signature, cb.timestamp);
}

/** Notes that the message with each of these links was sent, or with `at` null that it was not after all. Only the person who sends them knows. */
export function markSent(ids, at = Date.now()) {
  const these = new Set(ids);
  store.set('appeals', store.get('appeals', []).map((a) => { if (!these.has(a.appealId)) return a; const { messagedAt, ...rest } = a; return at ? { ...rest, messagedAt: at } : rest; }));
}

// ---------- the donor's side ----------
/** The link of the example page: a made-up donor and one of the demo's own bills, signed in this page and kept in its memory. */
export async function exampleLink() {
  const appealId = 'ap_example', lastGiftSen = 5000;
  store.set('appeals', [{ appealId, donorName: 'Aina Example', lastGiftSen, lastMonth: todayMonth() - 7 }]);
  return signAppeal({ appealId, donorId: 'EXAMPLE', billId: 'bill-milo', ladder: askLadder(lastGiftSen), expires: Date.now() + DAY }, DEMO_SECRET);
}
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
  return poller(look, { onNews: ledgerChanged, onError: (err) => { if (isDown(err)) serverDown(err); } });
}
/** For the fundraiser's pages: loads the ledger of this browser's space once, then keeps it up to date. */
export async function startAdminSync() {
  if (!serverMode) return;
  try { if (await syncLedger()) ledgerChanged(); } catch (err) { if (!isDown(err) && err.code !== 'no_space') throw err; }
  watch(syncLedger);
}
