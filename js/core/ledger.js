// Append-only ledger. Entries are never edited or removed; a correction is a new entry.
// Each entry carries the hash of the one before it, so any later change to history is detectable.
//
// A donation moves through: pledged -> paid -> allocated -> disbursed, or pledged -> failed,
// or paid/allocated -> refunded. Money is in sen.
import { sha256Hex, canonical } from './crypto.js';
import { verifyEvent } from './payments.js';

const NEXT = {
  pledged: ['paid', 'failed'],
  paid: ['allocated', 'refunded'],
  allocated: ['disbursed', 'refunded'],
  disbursed: [], refunded: [], failed: [],
};
export const GENESIS = '0'.repeat(64);

export class MemoryStore {
  constructor(entries = []) { this.entries = entries; }
  read() { return this.entries; }
  append(entry) { this.entries.push(entry); }
}

export class Ledger {
  /** @param {{store:{read:()=>object[], append:(e:object)=>void}, secret:string, now?:()=>number}} opts */
  constructor({ store, secret, now = Date.now }) {
    Object.assign(this, { store, secret, now });
    this.queue = Promise.resolve();
  }

  entries() { return this.store.read(); }

  // Writes are serialised so two callbacks arriving together cannot both read the same "last entry".
  #write(build) {
    const run = this.queue.then(async () => {
      const draft = await build(this.store.read());
      if (!draft) return null;
      const all = this.store.read();
      const prev = all.length ? all[all.length - 1].hash : GENESIS;
      const entry = { seq: all.length + 1, at: this.now(), ...draft, prev };
      entry.hash = await sha256Hex(prev + canonical(entry));
      this.store.append(Object.freeze(entry));
      return entry;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  static stateOf(entries, donationId) {
    const mine = entries.filter((e) => e.donationId === donationId && e.type !== 'review');
    return mine.length ? mine[mine.length - 1].type : null;
  }

  state(donationId) { return Ledger.stateOf(this.entries(), donationId); }

  #move(donationId, type, extra) {
    return this.#write((entries) => {
      const current = Ledger.stateOf(entries, donationId);
      if (current === null) throw new Error('Unknown donation.');
      if (!NEXT[current].includes(type)) throw new Error(`A donation that is ${current} cannot become ${type}.`);
      const first = entries.find((e) => e.donationId === donationId);
      return { type, donationId, amountSen: first.amountSen, ...extra };
    });
  }

  /** A donor has chosen an amount. No money has moved yet. */
  pledge({ donationId, amountSen, donorId, appealId, billId, rail }) {
    return this.#write((entries) => {
      if (!Number.isInteger(amountSen) || amountSen <= 0) throw new Error('Amount must be a positive whole number of sen.');
      if (entries.some((e) => e.donationId === donationId)) return null; // same pledge sent twice
      return { type: 'pledged', donationId, amountSen, donorId, appealId, billId, rail };
    });
  }

  /**
   * Applies a provider callback. The signature is checked first; a repeated event changes nothing.
   * @returns {Promise<{status:'applied'|'duplicate'|'review', entry?:object}>}
   */
  async applyCallback(rawBody, signature) {
    const event = await verifyEvent(rawBody, signature, this.secret);
    let status = 'applied';
    const entry = await this.#write((entries) => {
      if (entries.some((e) => e.eventId === event.id)) { status = 'duplicate'; return null; }
      const donationId = event.intentId;
      const pledged = entries.find((e) => e.donationId === donationId && e.type === 'pledged');
      const current = Ledger.stateOf(entries, donationId);
      const type = { 'payment.succeeded': 'paid', 'payment.failed': 'failed', 'payment.refunded': 'refunded' }[event.type];
      const problem = !pledged ? 'No pledge matches this payment.'
        : !type ? `Unknown event type ${event.type}.`
        : pledged.amountSen !== event.amountSen ? 'Paid amount differs from the pledged amount.'
        : !NEXT[current].includes(type) ? `Payment event ${event.type} arrived while the donation was ${current}.`
        : null;
      if (problem) {
        status = 'review';
        return { type: 'review', donationId, amountSen: event.amountSen, eventId: event.id, reason: problem };
      }
      return { type, donationId, amountSen: pledged.amountSen, eventId: event.id, paymentId: event.paymentId, feeSen: event.feeSen ?? 0, rail: event.rail, sandbox: event.sandbox === true };
    });
    return { status, entry };
  }

  /** Assigns a paid donation to a bill. */
  allocate(donationId, billId) { return this.#move(donationId, 'allocated', { billId }); }

  /** Records that the collecting organisation has paid the clinic. `payoutRef` is the bank or provider reference. */
  disburse(donationId, { payee, payoutRef }) {
    if (!payee || !payoutRef) throw new Error('A payout needs a payee and a reference.');
    return this.#move(donationId, 'disbursed', { payee, payoutRef });
  }

  /** Flags something for a person to look at. Does not change any donation's state. */
  flag(reason, extra = {}) { return this.#write(() => ({ type: 'review', reason, ...extra })); }

  /** Totals per bill, net of provider fees. */
  bills() {
    const entries = this.entries();
    const out = {};
    for (const id of new Set(entries.filter((e) => e.type === 'pledged').map((e) => e.donationId))) {
      const mine = entries.filter((e) => e.donationId === id && e.type !== 'review');
      const state = mine[mine.length - 1].type;
      const billId = [...mine].reverse().find((e) => e.billId)?.billId ?? 'unassigned';
      const paid = mine.find((e) => e.type === 'paid');
      const b = (out[billId] ??= { pledgedSen: 0, receivedSen: 0, feesSen: 0, allocatedSen: 0, disbursedSen: 0, refundedSen: 0, donations: 0 });
      if (state === 'pledged') b.pledgedSen += mine[0].amountSen;
      if (paid && state !== 'refunded') { b.receivedSen += paid.amountSen; b.feesSen += paid.feeSen; b.donations += 1; }
      if (state === 'allocated') b.allocatedSen += paid.amountSen - paid.feeSen;
      if (state === 'disbursed') b.disbursedSen += paid.amountSen - paid.feeSen;
      if (state === 'refunded') b.refundedSen += mine[0].amountSen;
    }
    return out;
  }

  /** Recomputes every hash. Returns the first broken entry, if any. */
  async verify() {
    let prev = GENESIS;
    for (const [i, entry] of this.entries().entries()) {
      const { hash, ...rest } = entry;
      if (entry.seq !== i + 1 || entry.prev !== prev || hash !== (await sha256Hex(prev + canonical(rest)))) return { ok: false, brokenAt: i + 1 };
      prev = hash;
    }
    return { ok: true, entries: this.entries().length };
  }
}
