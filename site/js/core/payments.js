// Payment layer. The app talks to a provider only through this interface, so the sandbox can be swapped for a
// real provider without touching the ledger.
//
//   createPayment({ intentId, amountSen, rail, reference }) -> { paymentId, status, checkout }
//   The provider later calls back with a signed, timestamped event; verifyEvent() checks the signature and the time.
//
// SandboxProvider moves no money. It exists so the whole path can be exercised end to end.
import { hmacHex, safeEqual, canonical, randomId } from './crypto.js';
import { feeFor, FEE_PRESETS } from './rules.js';

/** How far a delivery's signing time may be from the receiver's clock. An older delivery is refused: the provider sends a fresh one. */
export const DELIVERY_TOLERANCE_MS = 5 * 60_000;

/**
 * Checks a provider's delivery and returns the event inside it.
 * With a `timestamp` the provider signed "<timestamp>.<body>", so a captured delivery cannot be sent again later
 * under a new time. With `toleranceMs` the timestamp is required and must be that close to `now`.
 * The signature is checked before anything in the body is read.
 */
export async function verifyEvent(rawBody, signature, secret, { timestamp, now = Date.now(), toleranceMs } = {}) {
  const timed = timestamp !== undefined || toleranceMs !== undefined, t = Number(timestamp);
  const signed = timed ? `${t}.${rawBody}` : rawBody;
  if (typeof rawBody !== 'string' || (timed && !Number.isFinite(t)) || !safeEqual(String(signature ?? ''), await hmacHex(secret, signed))) {
    throw new Error('Payment callback signature is not valid.');
  }
  if (toleranceMs !== undefined && Math.abs(now - t) > toleranceMs) throw new Error('Payment callback was signed too long ago to be accepted. The provider sends a fresh one.');
  let event;
  try { event = JSON.parse(rawBody); } catch { throw new Error('Payment callback cannot be read.'); }
  if (event === null || typeof event !== 'object') throw new Error('Payment callback cannot be read.');
  for (const key of ['id', 'type', 'paymentId', 'intentId', 'amountSen']) if (event[key] === undefined) throw new Error(`Payment callback is missing ${key}.`);
  return event;
}

/** The made-up account the sandbox pays into. */
export const SANDBOX_PAYEE = 'sandbox-collection';

export class SandboxProvider {
  /**
   * @param {{secret:string, preset?:object, now?:()=>number, store?:Map, payee?:string, currency?:string}} opts
   *   payee: the collecting organisation's account at the provider. Every event names it, and the ledger refuses
   *   money that went anywhere else.
   */
  constructor({ secret, preset = FEE_PRESETS.billplz_basic, now = Date.now, store = new Map(), payee = SANDBOX_PAYEE, currency = 'MYR' }) {
    Object.assign(this, { secret, preset, now, payments: store, payee, currency });
    this.name = 'sandbox';
  }

  /** Creating a payment twice for the same intent returns the first one. */
  async createPayment({ intentId, amountSen, rail, reference }) {
    if (!Number.isInteger(amountSen) || amountSen <= 0) throw new Error('Amount must be a positive whole number of sen.');
    if (!this.preset.rails[rail]) throw new Error('Unknown payment method.');
    const existing = [...this.payments.values()].find((p) => p.intentId === intentId);
    if (existing) return existing;
    const payment = {
      paymentId: randomId('pay'), intentId, amountSen, rail, reference, status: 'pending', createdAt: this.now(),
      checkout: { kind: rail === 'duitnow_qr' ? 'qr' : 'redirect', payload: `SANDBOX-${rail.toUpperCase()}-${intentId}` },
    };
    this.payments.set(payment.paymentId, payment);
    return payment;
  }

  /** Plays the provider's part: settles a payment and returns the signed callback the provider would send. */
  async simulate(paymentId, outcome = 'succeeded') {
    const p = this.payments.get(paymentId);
    if (!p) throw new Error('Unknown payment.');
    if (!['succeeded', 'failed', 'refunded'].includes(outcome)) throw new Error('Unknown outcome.');
    if (outcome === 'refunded' ? p.status !== 'succeeded' : p.status !== 'pending') {
      if (!p.lastEvent) throw new Error('This payment has not been paid, so it cannot be refunded.');
      return this.#sign(p.lastEvent); // a retry delivers the same event again, as real providers do
    }
    p.status = outcome;
    p.lastEvent = {
      id: randomId('evt'), type: `payment.${outcome}`, paymentId, intentId: p.intentId, amountSen: p.amountSen, currency: this.currency, payee: this.payee, rail: p.rail,
      feeSen: outcome === 'succeeded' ? feeFor(p.amountSen, this.preset.rails[p.rail]) : 0, at: this.now(), sandbox: true,
    };
    this.payments.set(paymentId, p);
    return this.#sign(p.lastEvent);
  }

  /** Every delivery is signed with the time it was sent, so a retry of the same event carries a new signature. */
  async #sign(event) {
    const rawBody = canonical(event), timestamp = this.now();
    return { rawBody, timestamp, signature: await hmacHex(this.secret, `${timestamp}.${rawBody}`) };
  }
}
