// Payment layer. The app talks to a provider only through this interface, so the sandbox can be swapped for a
// real provider without touching the ledger.
//
//   createPayment({ intentId, amountSen, rail, reference }) -> { paymentId, status, checkout }
//   The provider later calls back with a signed event; verifyEvent() checks the signature.
//
// SandboxProvider moves no money. It exists so the whole path can be exercised end to end.
import { hmacHex, safeEqual, canonical, randomId } from './crypto.js';
import { feeFor, FEE_PRESETS } from './rules.js';

export async function verifyEvent(rawBody, signature, secret) {
  if (typeof rawBody !== 'string' || !safeEqual(String(signature ?? ''), await hmacHex(secret, rawBody))) {
    throw new Error('Payment callback signature is not valid.');
  }
  const event = JSON.parse(rawBody);
  for (const key of ['id', 'type', 'paymentId', 'intentId', 'amountSen']) if (event[key] === undefined) throw new Error(`Payment callback is missing ${key}.`);
  return event;
}

export class SandboxProvider {
  /** @param {{secret:string, preset?:object, now?:()=>number, store?:Map}} opts */
  constructor({ secret, preset = FEE_PRESETS.billplz_basic, now = Date.now, store = new Map() }) {
    Object.assign(this, { secret, preset, now, payments: store });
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
      id: randomId('evt'), type: `payment.${outcome}`, paymentId, intentId: p.intentId, amountSen: p.amountSen, rail: p.rail,
      feeSen: outcome === 'succeeded' ? feeFor(p.amountSen, this.preset.rails[p.rail]) : 0, at: this.now(), sandbox: true,
    };
    this.payments.set(paymentId, p);
    return this.#sign(p.lastEvent);
  }

  async #sign(event) {
    const rawBody = canonical(event);
    return { rawBody, signature: await hmacHex(this.secret, rawBody) };
  }
}
