// Append-only ledger. Entries are never edited or removed; a correction is a new entry.
// Each entry carries the hash of the one before it, so any later change to history is detectable.
//
// A donation moves through: pledged -> paid -> allocated -> disbursed, or pledged -> failed,
// or paid/allocated -> refunded. Money is in sen.
//
// A bill never receives more than its amount. Gifts are counted towards a bill in the order they were assigned;
// whatever arrives above the bill's amount is reported as surplus and is not paid out to the clinic.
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

  /**
   * Records that the collecting organisation has paid the clinic. `payoutRef` is the bank or provider reference.
   * With `billTotalSen`, the payout is capped so the clinic is never sent more than the bill: the part of this gift
   * above the bill is written on the same entry as `surplusSen`. The cap is worked out inside the serialised write,
   * so two payouts recorded at the same moment cannot both use the same room.
   */
  disburse(donationId, { payee, payoutRef, billTotalSen } = {}) {
    if (!payee || !payoutRef) throw new Error('A payout needs a payee and a reference.');
    if (billTotalSen !== undefined && (!Number.isInteger(billTotalSen) || billTotalSen < 0)) throw new Error('The bill amount must be a whole number of sen.');
    return this.#write((entries) => {
      const current = Ledger.stateOf(entries, donationId);
      if (current === null) throw new Error('Unknown donation.');
      if (!NEXT[current].includes('disbursed')) throw new Error(`A donation that is ${current} cannot become disbursed.`);
      const billId = Ledger.billOf(entries, donationId);
      const net = Ledger.netOf(entries, donationId);
      let paidOutSen = net;
      if (billTotalSen !== undefined) {
        const already = entries.filter((e) => e.type === 'disbursed' && Ledger.billOf(entries, e.donationId) === billId)
          .reduce((sum, e) => sum + (e.paidOutSen ?? Ledger.netOf(entries, e.donationId)), 0);
        paidOutSen = Math.min(net, Math.max(0, billTotalSen - already));
        if (paidOutSen === 0) throw new Error('This bill has already been paid in full. The gift stays on the ledger as surplus.');
      }
      const first = entries.find((e) => e.donationId === donationId);
      return { type: 'disbursed', donationId, amountSen: first.amountSen, billId, payee, payoutRef, paidOutSen, surplusSen: net - paidOutSen };
    });
  }

  /** The bill a donation is currently counted towards. */
  static billOf(entries, donationId) {
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].donationId === donationId && entries[i].type !== 'review' && entries[i].billId) return entries[i].billId;
    return undefined;
  }

  /** What a paid donation is worth after the provider's fee. 0 if it has not been paid. */
  static netOf(entries, donationId) {
    const paid = entries.find((e) => e.donationId === donationId && e.type === 'paid');
    return paid ? paid.amountSen - paid.feeSen : 0;
  }

  /** Flags something for a person to look at. Does not change any donation's state. */
  flag(reason, extra = {}) { return this.#write(() => ({ type: 'review', reason, ...extra })); }

  /** Records that a person has looked at a flag. The flag itself stays in the ledger; this adds a line that answers it. */
  resolve(seq, note = 'Checked by a person.') {
    return this.#write((entries) => {
      const target = entries[seq - 1];
      if (!target || target.type !== 'review' || target.resolvesSeq) throw new Error('That entry is not a flag.');
      if (entries.some((e) => e.resolvesSeq === seq)) return null; // already answered
      return { type: 'review', reason: note, resolvesSeq: seq, donationId: target.donationId };
    });
  }

  /**
   * Flags that still need a person.
   * A flag raised when a gift was pledged is settled once that gift is assigned, refunded or failed.
   * A flag raised by a payment callback (unknown pledge, wrong amount, wrong order) stays open until someone answers it.
   */
  static openFlags(entries) {
    const answered = new Set(entries.filter((e) => e.resolvesSeq).map((e) => e.resolvesSeq));
    return entries.filter((e) => e.type === 'review' && !e.resolvesSeq && !answered.has(e.seq)
      && (e.eventId || !e.donationId ? true : Ledger.stateOf(entries, e.donationId) === 'paid'));
  }

  /**
   * Totals per bill, net of provider fees.
   * @param {Record<string, number>} totals  bill amounts in sen. Without an amount a bill has no cap.
   * @returns {Record<string, {pledgedSen:number, receivedSen:number, feesSen:number, netSen:number, waitingReviewSen:number,
   *   allocatedSen:number, disbursedSen:number, surplusSen:number, refundedSen:number, donations:number, shares:Record<string, number>}>}
   *   allocatedSen is what the bill can still use from gifts already assigned; shares says how much of each waiting gift that is.
   */
  bills(totals = {}) {
    const entries = this.entries();
    const out = {}, waiting = {};
    const blank = () => ({ pledgedSen: 0, receivedSen: 0, feesSen: 0, netSen: 0, waitingReviewSen: 0, allocatedSen: 0, disbursedSen: 0, surplusSen: 0, refundedSen: 0, donations: 0, shares: {} });
    for (const id of new Set(entries.filter((e) => e.type === 'pledged').map((e) => e.donationId))) {
      const mine = entries.filter((e) => e.donationId === id && e.type !== 'review');
      const last = mine[mine.length - 1], state = last.type;
      const billId = Ledger.billOf(entries, id) ?? 'unassigned';
      const b = (out[billId] ??= blank());
      if (state === 'pledged') b.pledgedSen += mine[0].amountSen;
      if (state === 'refunded') b.refundedSen += mine[0].amountSen;
      const paid = mine.find((e) => e.type === 'paid');
      if (!paid || state === 'refunded') continue;
      const net = paid.amountSen - paid.feeSen;
      b.receivedSen += paid.amountSen; b.feesSen += paid.feeSen; b.netSen += net; b.donations += 1;
      if (state === 'paid') b.waitingReviewSen += net;
      if (state === 'allocated') (waiting[billId] ??= []).push({ id, net, seq: last.seq });
      if (state === 'disbursed') { const sent = last.paidOutSen ?? net; b.disbursedSen += sent; b.surplusSen += net - sent; }
    }
    for (const [billId, list] of Object.entries(waiting)) {
      const b = out[billId];
      let room = Math.max(0, (totals[billId] ?? Infinity) - b.disbursedSen);
      for (const w of list.sort((x, y) => x.seq - y.seq)) {
        const share = Math.min(w.net, room);
        room -= share;
        b.allocatedSen += share; b.surplusSen += w.net - share; b.shares[w.id] = share;
      }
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
