// Append-only ledger. Entries are never edited or removed; a correction is a new entry.
// Each entry carries the hash of the one before it, so any later change to history is detectable.
//
// A donation moves through: pledged -> paid -> allocated -> disbursed, or pledged -> failed,
// or paid/allocated -> refunded, or allocated -> kept when its bill turns out not to need it. Money is in sen.
//
// A bill never receives more than its amount. Gifts are counted towards a bill in the order they were assigned;
// whatever arrives above the bill's amount is reported as surplus and is not paid out to the clinic.
//
// The same chain also records things that are not donations but must not be editable afterwards:
// a vet bill being submitted, checked or turned down, an update for its donors, a donor answering "not this time",
// and a donor asking not to be contacted again. Those entries carry no donationId.
//
// Money above a bill can be carried to another bill of the same rescuer once the first bill's payout has been
// recorded, so the amount is final. "carried" assigns it; "carry-disbursed" records its payout to the second clinic.
import { sha256Hex, canonical } from './crypto.js';
import { verifyEvent } from './payments.js';

// A gift assigned to a bill that turns out not to need it (the clinic has been paid the whole bill) is "kept": set
// aside, whole, for the same rescuer's next checked bill. No payout is written for it, because none of it went to a
// clinic, and from there its money moves with "carried" like any other money above a bill.
const NEXT = {
  pledged: ['paid', 'failed'],
  paid: ['allocated', 'refunded'],
  allocated: ['disbursed', 'refunded', 'kept'],
  disbursed: [], kept: [], refunded: [], failed: [],
};
/** The states in which a gift's money has been received and not given back. */
export const RECEIVED = ['paid', 'allocated', 'disbursed', 'kept'];
export const GENESIS = '0'.repeat(64);

/** A typed name without case, spaces, punctuation or letter variants, for telling whether two names are the same. */
export const nameKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const invoiceKey = (b) => `${nameKey(b.clinic)}|${nameKey(b.invoiceNo)}`;

export class MemoryStore {
  constructor(entries = []) { this.entries = entries; }
  read() { return this.entries; }
  append(entry) { this.entries.push(entry); }
}

export class Ledger {
  /**
   * @param {{store:{read:()=>object[], append:(e:object)=>void}, secret:string, now?:()=>number,
   *   lock?:(fn:()=>Promise<any>)=>Promise<any>, bills?:object[], strictBills?:boolean}} opts
   *   lock: runs a write while nobody else is writing to the same store (another tab, another server process).
   *   bills: bills that were checked before this ledger existed. They count as verified from the start.
   *   strictBills: accept gifts and payouts only for bills that are on file and verified.
   *   expect: what every payment must say. `currency` and `payee` (one account, or a list of them) are compared with
   *     the provider's event; money in another currency or paid to another account is not counted and goes to a person.
   *   deliveryToleranceMs: with this set, a payment callback must carry its signing time and be this fresh.
   *   sha256: the function that fingerprints an entry. The browser's own is used unless a server passes a faster one;
   *     both give the same fingerprints.
   *   maxEntries: the ledger refuses new lines beyond this many. A public demo uses it so one visitor cannot fill the database.
   */
  constructor({ store, secret, now = Date.now, lock = (fn) => fn(), bills = [], strictBills = false, expect = {}, deliveryToleranceMs, sha256 = sha256Hex, maxEntries = Infinity }) {
    Object.assign(this, { store, secret, now, lock, builtinBills: bills, strictBills, expect, deliveryToleranceMs, sha256, maxEntries });
    this.queue = Promise.resolve();
  }

  entries() { return this.store.read(); }

  // Writes are serialised so two callbacks arriving together cannot both read the same "last entry".
  #write(build) {
    const run = this.queue.then(() => this.lock(async () => {
      const draft = await build(this.store.read());
      if (!draft) return null;
      const all = this.store.read();
      if (all.length >= this.maxEntries) throw new Error(`This ledger is full: it holds ${all.length} lines, the most a demo space may have. Start a new demo to carry on.`);
      const prev = all.length ? all[all.length - 1].hash : GENESIS;
      const entry = { seq: all.length + 1, at: this.now(), ...draft, prev };
      entry.hash = await this.sha256(prev + canonical(entry));
      this.store.append(Object.freeze(entry));
      return entry;
    }));
    this.queue = run.catch(() => {});
    return run;
  }

  /** Every bill on file, with its status. */
  registry(entries = this.entries()) { return Ledger.billRegistry(entries, this.builtinBills); }

  /** Throws unless gifts may go to this bill. Only checked when the ledger was set up with strictBills. */
  #openBill(entries, billId) {
    const bill = this.registry(entries).get(billId);
    if (!this.strictBills) return bill;
    if (!bill) throw new Error('This bill is not on file.');
    if (bill.status !== 'verified') throw new Error(bill.status === 'rejected' ? 'This bill was turned down and cannot receive gifts.' : 'This bill has not been checked yet, so it cannot receive gifts.');
    return bill;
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

  /**
   * A donor has chosen an amount. No money has moved yet.
   * `amountSen` is everything the donor will be charged. `tipSen`, if any, is the part of it the donor added for the
   * platform's running costs; it never counts towards the bill.
   */
  pledge({ donationId, amountSen, donorId, appealId, billId, rail, tipSen = 0 }) {
    return this.#write((entries) => {
      if (!Number.isInteger(amountSen) || amountSen <= 0) throw new Error('Amount must be a positive whole number of sen.');
      if (!Number.isInteger(tipSen) || tipSen < 0 || tipSen >= amountSen) throw new Error('The tip must be a whole number of sen and smaller than the amount.');
      if (entries.some((e) => e.donationId === donationId)) return null; // same pledge sent twice
      this.#openBill(entries, billId);
      return { type: 'pledged', donationId, amountSen, donorId, appealId, billId, rail, ...(tipSen ? { tipSen } : {}) };
    });
  }

  /**
   * Applies a provider callback. The signature is checked first; a repeated event changes nothing.
   * An event that does not fit (no such pledge, another amount, another currency, another account, the wrong moment)
   * is never applied: it becomes a flag for a person. That includes a refund of part of a payment.
   * @returns {Promise<{status:'applied'|'duplicate'|'review', entry?:object}>}
   */
  async applyCallback(rawBody, signature, timestamp) {
    const event = await verifyEvent(rawBody, signature, this.secret, { timestamp, now: this.now(), toleranceMs: this.deliveryToleranceMs });
    let status = 'applied';
    const entry = await this.#write((entries) => {
      if (entries.some((e) => e.eventId === event.id)) { status = 'duplicate'; return null; }
      const donationId = event.intentId;
      const pledged = entries.find((e) => e.donationId === donationId && e.type === 'pledged');
      const current = Ledger.stateOf(entries, donationId);
      const type = { 'payment.succeeded': 'paid', 'payment.failed': 'failed', 'payment.refunded': 'refunded' }[event.type];
      const problem = !pledged ? 'No pledge matches this payment.'
        : !type ? `Unknown event type ${event.type}.`
        : this.expect.currency && event.currency !== this.expect.currency ? `The payment is in ${event.currency ? String(event.currency).slice(0, 8) : 'an unnamed currency'}, not ${this.expect.currency}.`
        : this.expect.payee && ![].concat(this.expect.payee).includes(event.payee) ? 'The payment went to an account that is not the collecting organisation’s.'
        : pledged.amountSen !== event.amountSen ? (type === 'refunded' ? 'The refund is for a different amount than was paid. A partial refund is not applied automatically.' : 'Paid amount differs from the pledged amount.')
        : !NEXT[current].includes(type) ? `Payment event ${event.type} arrived while the donation was ${current}.`
        : null;
      if (problem) {
        status = 'review';
        return { type: 'review', donationId, amountSen: event.amountSen, eventId: event.id, reason: problem };
      }
      return { type, donationId, amountSen: pledged.amountSen, eventId: event.id, paymentId: event.paymentId, feeSen: event.feeSen ?? 0, rail: event.rail, sandbox: event.sandbox === true, ...(event.feeEstimated === true ? { feeEstimated: true } : {}) };
    });
    return { status, entry };
  }

  /** Assigns a paid donation to a bill. If that bill's clinic has been paid in full already, the gift is set aside at once. */
  async allocate(donationId, billId) {
    this.#openBill(this.entries(), billId);
    const entry = await this.#move(donationId, 'allocated', { billId });
    await this.#keepSpare();
    return entry;
  }

  /**
   * The gifts their bills can no longer use, in the order they were pledged. A bill on file is done with gifts once
   * money that is final covers it: what its clinic has been paid from gifts, and what was carried over to it from
   * another bill (that money keeps its place, paid out or not). A gift still assigned to such a bill can never be
   * paid out, so its amount would never become final.
   * @param {Map<string, {totalSen:number}>} bills  the bills on file, by id
   * @returns {string[]} donation ids
   */
  static spareGifts(entries, bills) {
    const state = new Map(), billOf = new Map(), paidOut = new Map();
    for (const e of entries) {
      if (!e.donationId || e.type === 'review') continue;
      state.set(e.donationId, e.type);
      if (e.billId) billOf.set(e.donationId, e.billId);
      if (e.type === 'disbursed') paidOut.set(e.billId, (paidOut.get(e.billId) ?? 0) + (e.paidOutSen ?? Ledger.netOf(entries, e.donationId)));
    }
    const carried = Ledger.carries(entries);
    return [...state].filter(([id, type]) => {
      const bill = type === 'allocated' ? bills.get(billOf.get(id)) : null;
      return bill ? (paidOut.get(bill.id) ?? 0) + (carried[bill.id]?.inSen ?? 0) >= bill.totalSen : false;
    }).map(([id]) => id);
  }

  /**
   * Sets aside every gift its bill can no longer use, one "kept" line each: all of the gift is above the bill, none
   * of it is paid out, and the same rescuer's next checked bill can use it. Resolves to how many lines were written.
   */
  async #keepSpare() {
    for (let kept = 0; ; kept++) {
      const entry = await this.#write((entries) => {
        const [id] = Ledger.spareGifts(entries, this.registry(entries));
        if (!id) return null;
        return { type: 'kept', donationId: id, amountSen: entries.find((e) => e.donationId === id).amountSen, billId: Ledger.billOf(entries, id), surplusSen: Ledger.netOf(entries, id) };
      });
      if (!entry) return kept;
    }
  }

  /**
   * Records that the collecting organisation has paid the clinic. `payoutRef` is the bank or provider reference.
   * The payout is capped so the clinic is never sent more than the bill: the part of this gift above the bill is
   * written on the same entry as `surplusSen`. The cap is worked out inside the serialised write, so two payouts
   * recorded at the same moment cannot both use the same room. The bill's amount comes from the bill on file, or
   * from `billTotalSen` for a bill that is not on file; without either there is no cap.
   * For a bill on file the payee must be the clinic named on it: money raised for a bill is never paid to a person.
   */
  disburse(donationId, { payee, payoutRef, billTotalSen } = {}) {
    if (!payee || !payoutRef) throw new Error('A payout needs a payee and a reference.');
    if (billTotalSen !== undefined && (!Number.isInteger(billTotalSen) || billTotalSen < 0)) throw new Error('The bill amount must be a whole number of sen.');
    return this.#write(async (entries) => {
      // Money is about to leave: the whole history must still match its hashes.
      const check = await this.verify();
      if (!check.ok) throw new Error(`Entry #${check.brokenAt} of the ledger does not match its fingerprint, so the history was changed after it was written. No payout is recorded until that is resolved.`);
      const current = Ledger.stateOf(entries, donationId);
      if (current === null) throw new Error('Unknown donation.');
      if (!NEXT[current].includes('disbursed')) throw new Error(`A donation that is ${current} cannot become disbursed.`);
      const billId = Ledger.billOf(entries, donationId);
      const bill = this.#openBill(entries, billId);
      if (bill && payee !== bill.clinic) throw new Error(`Money for this bill can only be paid to ${bill.clinic}.`);
      billTotalSen ??= bill?.totalSen;
      const net = Ledger.netOf(entries, donationId);
      let paidOutSen = net;
      if (billTotalSen !== undefined) {
        const already = entries.filter((e) => e.type === 'disbursed' && Ledger.billOf(entries, e.donationId) === billId)
          .reduce((sum, e) => sum + (e.paidOutSen ?? Ledger.netOf(entries, e.donationId)), 0);
        // Money carried over from another bill came first and keeps its place, paid out or not.
        paidOutSen = Math.min(net, Math.max(0, billTotalSen - already - (Ledger.carries(entries)[billId]?.inSen ?? 0)));
        if (paidOutSen === 0) throw new Error('This bill has already been paid in full. The gift stays on the ledger as surplus.');
      }
      const first = entries.find((e) => e.donationId === donationId);
      return { type: 'disbursed', donationId, amountSen: first.amountSen, billId, payee, payoutRef, paidOutSen, surplusSen: net - paidOutSen };
    }).then(async (entry) => { await this.#keepSpare(); return entry; });
  }

  /** Per bill: money carried in from other bills, carried out to other bills, and how much of what came in has reached the clinic. */
  static carries(entries) {
    const out = {}, of = (id) => (out[id] ??= { inSen: 0, outSen: 0, paidSen: 0, to: {}, from: {} });
    for (const e of entries) {
      if (e.type === 'carried') {
        of(e.billId).inSen += e.amountSen; of(e.fromBillId).outSen += e.amountSen;
        of(e.billId).from[e.fromBillId] = (of(e.billId).from[e.fromBillId] ?? 0) + e.amountSen;
        of(e.fromBillId).to[e.billId] = (of(e.fromBillId).to[e.billId] ?? 0) + e.amountSen;
      } else if (e.type === 'carry-disbursed') of(e.billId).paidSen += e.paidOutSen;
    }
    return out;
  }

  /**
   * Uses money that arrived above one bill for another bill of the same rescuer. A person at the collecting
   * organisation records this; nothing moves by itself. Only money whose amount is final can be carried: what was
   * left over when the first bill's payout was recorded. The amount is all of that, up to what the second bill still needs.
   */
  carry(fromBillId, toBillId, { by } = {}) {
    return this.#write(async (entries) => {
      const check = await this.verify();
      if (!check.ok) throw new Error(`Entry #${check.brokenAt} of the ledger does not match its fingerprint, so the history was changed after it was written. No money is reassigned until that is resolved.`);
      const bills = this.registry(entries), from = bills.get(fromBillId), to = bills.get(toBillId);
      if (!from || !to) throw new Error('Unknown bill.');
      if (fromBillId === toBillId) throw new Error('Money cannot be carried to the bill it came from.');
      if (to.status !== 'verified') throw new Error('Money can only be carried to a bill that has been checked.');
      if (nameKey(from.rescuer) !== nameKey(to.rescuer)) throw new Error(`Money held for ${from.rescuer} can only be used for another bill of ${from.rescuer}.`);
      const who = String(by ?? '').trim().slice(0, 60);
      if (!nameKey(who)) throw new Error('Say who is recording this.');
      const totals = this.bills();
      const heldSen = totals[fromBillId]?.heldSen ?? 0;
      if (heldSen <= 0) throw new Error(`Nothing from ${from.animal}’s bill is free to be used elsewhere. Money above a bill becomes free once the payout for that bill is recorded.`);
      const roomSen = to.totalSen - Math.min(to.totalSen, totals[toBillId]?.countedSen ?? 0);
      if (roomSen <= 0) throw new Error(`${to.animal}’s bill is already covered.`);
      return { type: 'carried', billId: toBillId, fromBillId, amountSen: Math.min(heldSen, roomSen), by: who };
    });
  }

  /** Records that carried-over money has been paid to the clinic of the bill it was carried to. Never more than the bill. */
  disburseCarried(billId, { payee, payoutRef } = {}) {
    if (!payee || !payoutRef) throw new Error('A payout needs a payee and a reference.');
    return this.#write(async (entries) => {
      const check = await this.verify();
      if (!check.ok) throw new Error(`Entry #${check.brokenAt} of the ledger does not match its fingerprint, so the history was changed after it was written. No payout is recorded until that is resolved.`);
      const bill = this.registry(entries).get(billId);
      if (!bill) throw new Error('Unknown bill.');
      if (bill.status !== 'verified') throw new Error('This bill has not been checked, so nothing can be paid for it.');
      if (payee !== bill.clinic) throw new Error(`Money for this bill can only be paid to ${bill.clinic}.`);
      const c = Ledger.carries(entries)[billId] ?? { inSen: 0, paidSen: 0 };
      const fromGifts = entries.filter((e) => e.type === 'disbursed' && Ledger.billOf(entries, e.donationId) === billId).reduce((sum, e) => sum + (e.paidOutSen ?? 0), 0);
      const paidOutSen = Math.min(c.inSen - c.paidSen, Math.max(0, bill.totalSen - fromGifts - c.paidSen));
      if (paidOutSen <= 0) throw new Error('No carried-over money is waiting to be paid for this bill.');
      return { type: 'carry-disbursed', billId, payee, payoutRef, paidOutSen };
    }).then(async (entry) => { await this.#keepSpare(); return entry; });
  }

  /**
   * Why a gift cannot be given back from here, or null if it can. Asked before the bank is told to refund anything:
   * once the clinic has been paid from a gift, or the gift has been set aside for the next bill, the ledger no longer
   * holds that money as this donor's, and a refund would leave the bank and the ledger saying different things.
   */
  static refundRefusal(entries, donationId) {
    const state = Ledger.stateOf(entries, donationId);
    return state === 'disbursed' ? 'This gift has already been paid to the clinic, so it cannot be refunded from here. Getting it back is between the organisation and the clinic, and is written down as a new line.'
      : state === 'kept' ? 'This gift has been set aside for the rescuer’s next bill, so it cannot be refunded from here. Returning it is a decision for a person at the organisation, written down as a new line.'
      : null;
  }

  /** The bill a donation is currently counted towards. */
  static billOf(entries, donationId) {
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].donationId === donationId && entries[i].type !== 'review' && entries[i].billId) return entries[i].billId;
    return undefined;
  }

  /**
   * How one paid donation divides up, in sen: `gift` goes towards the bill and `tip` to the platform, each after its
   * own share of the provider's fee (the fee is split in proportion to the two amounts). All zero if it has not been paid.
   */
  static split(entries, donationId) {
    const paid = entries.find((e) => e.donationId === donationId && e.type === 'paid');
    if (!paid) return { gift: 0, tip: 0, fee: 0, charged: 0 };
    const tipGross = entries.find((e) => e.donationId === donationId && e.type === 'pledged')?.tipSen ?? 0;
    const tipFee = Math.round((paid.feeSen * tipGross) / paid.amountSen);
    return { gift: paid.amountSen - tipGross - (paid.feeSen - tipFee), tip: tipGross - tipFee, fee: paid.feeSen, charged: paid.amountSen };
  }

  /** What a paid donation brings to its bill after the provider's fee and any tip. 0 if it has not been paid. */
  static netOf(entries, donationId) { return Ledger.split(entries, donationId).gift; }

  /** Tips received for the platform, after their share of fees, from donations that were paid and not refunded. */
  static platformTips(entries) {
    let sum = 0, count = 0;
    for (const e of entries) {
      if (e.type !== 'pledged' || !e.tipSen || !RECEIVED.includes(Ledger.stateOf(entries, e.donationId))) continue;
      sum += Ledger.split(entries, e.donationId).tip; count += 1;
    }
    return { tipsSen: sum, donations: count };
  }

  /**
   * The routine pass a page asks for when it opens. It closes pledges whose checkout was never completed (a late
   * payment for a closed pledge goes to the review queue), and sets aside gifts that a bill paid in full can no longer
   * use, which also repairs a ledger written before such gifts were set aside.
   * @returns {Promise<number>} how many lines were written
   */
  async expirePledges(maxAgeMs) {
    const now = this.now(), entries = this.entries();
    const stale = entries.filter((e) => e.type === 'pledged' && now - e.at > maxAgeMs && Ledger.stateOf(entries, e.donationId) === 'pledged');
    let closed = 0;
    for (const e of stale) {
      const done = await this.#write((all) => (Ledger.stateOf(all, e.donationId) === 'pledged'
        ? { type: 'failed', donationId: e.donationId, amountSen: e.amountSen, reason: 'Checkout was not completed.' } : null));
      if (done) closed += 1;
    }
    return closed + await this.#keepSpare();
  }

  /**
   * Closes one pledge that will not be paid, for example because the payment provider refused to open a checkout.
   * Does nothing if the pledge has already moved on.
   */
  closePledge(donationId, reason = 'Checkout could not be opened.') {
    return this.#write((entries) => {
      if (Ledger.stateOf(entries, donationId) !== 'pledged') return null;
      const first = entries.find((e) => e.donationId === donationId);
      return { type: 'failed', donationId, amountSen: first.amountSen, reason: String(reason).slice(0, 200) };
    });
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
   * @param {Record<string, number>} totals  bill amounts in sen, for bills that are not on file. Without an amount a bill has no cap.
   * @returns {Record<string, {pledgedSen:number, receivedSen:number, feesSen:number, netSen:number, countedSen:number, waitingReviewSen:number,
   *   allocatedSen:number, disbursedSen:number, surplusSen:number, refundedSen:number, donations:number, givers:number, shares:Record<string, number>,
   *   heldSen:number, carriedInSen:number, carriedOutSen:number, carriedUnpaidSen:number}>}
   *   netSen is everything paid in for the bill after fees and tips; countedSen leaves out gifts still waiting for a
   *   person's check, and is what the bill's progress shows. givers is how many different donors the counted gifts came from. allocatedSen is what the bill can still use from gifts
   *   already assigned; shares says how much of each waiting gift that is. surplusSen is everything that arrived above
   *   the bill; heldSen is the part of it that is final (the payout was recorded) and has not been carried to another
   *   bill. Money carried in counts towards the bill like a gift: carriedInSen, of which carriedUnpaidSen has not reached the clinic.
   */
  bills(totals = {}) {
    const entries = this.entries();
    const out = {}, waiting = {}, people = {};
    totals = { ...totals, ...Object.fromEntries([...this.registry(entries).values()].map((b) => [b.id, b.totalSen])) };
    const blank = () => ({ pledgedSen: 0, receivedSen: 0, feesSen: 0, netSen: 0, countedSen: 0, waitingReviewSen: 0, allocatedSen: 0, disbursedSen: 0, surplusSen: 0, refundedSen: 0, donations: 0, givers: 0, shares: {},
      heldSen: 0, carriedInSen: 0, carriedOutSen: 0, carriedUnpaidSen: 0 });
    const carried = Ledger.carries(entries), settled = {};
    for (const id of new Set(entries.filter((e) => e.type === 'pledged').map((e) => e.donationId))) {
      const mine = entries.filter((e) => e.donationId === id && e.type !== 'review');
      const last = mine[mine.length - 1], state = last.type;
      const billId = Ledger.billOf(entries, id) ?? 'unassigned';
      const b = (out[billId] ??= blank());
      if (state === 'pledged') b.pledgedSen += mine[0].amountSen;
      if (state === 'refunded') b.refundedSen += mine[0].amountSen;
      const paid = mine.find((e) => e.type === 'paid');
      if (!paid || state === 'refunded') continue;
      const part = Ledger.split(entries, id), net = part.gift;
      b.receivedSen += paid.amountSen - (mine[0].tipSen ?? 0); b.feesSen += part.fee - ((mine[0].tipSen ?? 0) - part.tip); b.netSen += net; b.donations += 1;
      // A gift a person still has to look at is not counted towards the bill yet.
      if (state === 'paid') b.waitingReviewSen += net;
      else { b.countedSen += net; (people[billId] ??= new Set()).add(mine[0].donorId ?? id); b.givers = people[billId].size; }
      if (state === 'allocated') (waiting[billId] ??= []).push({ id, net, seq: last.seq });
      if (state === 'disbursed') { const sent = last.paidOutSen ?? net; b.disbursedSen += sent; b.surplusSen += net - sent; settled[billId] = (settled[billId] ?? 0) + net - sent; }
      // Set aside whole: nothing of it went to the clinic, and all of it is final.
      if (state === 'kept') { b.surplusSen += net; settled[billId] = (settled[billId] ?? 0) + net; }
    }
    for (const [billId, list] of Object.entries(waiting)) {
      const b = out[billId];
      let room = Math.max(0, (totals[billId] ?? Infinity) - b.disbursedSen - (carried[billId]?.inSen ?? 0));
      for (const w of list.sort((x, y) => x.seq - y.seq)) {
        const share = Math.min(w.net, room);
        room -= share;
        b.allocatedSen += share; b.surplusSen += w.net - share; b.shares[w.id] = share;
      }
    }
    for (const [billId, c] of Object.entries(carried)) {
      const b = (out[billId] ??= blank());
      Object.assign(b, { carriedInSen: c.inSen, carriedOutSen: c.outSen, carriedUnpaidSen: c.inSen - c.paidSen });
      b.netSen += c.inSen; b.countedSen += c.inSen; b.allocatedSen += c.inSen - c.paidSen; b.disbursedSen += c.paidSen;
    }
    for (const [billId, b] of Object.entries(out)) b.heldSen = Math.max(0, (settled[billId] ?? 0) - b.carriedOutSen);
    return out;
  }

  // ---------- vet bills ----------

  /**
   * A rescuer puts a vet bill on file. It cannot receive gifts until someone else has checked it.
   * Refused when the same clinic and invoice number are already on file, or the rescuer has too many bills open.
   */
  submitBill(bill, { maxOpenPerRescuer = 3 } = {}) {
    const text = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
    const b = { billId: text(bill.billId, 40), animal: text(bill.animal, 40), kind: text(bill.kind, 12) || 'other', need: text(bill.need, 120), story: text(bill.story, 280),
      clinic: text(bill.clinic, 80), invoiceNo: text(bill.invoiceNo, 40), rescuer: text(bill.rescuer, 60), totalSen: bill.totalSen };
    return this.#write((entries) => {
      for (const [field, label] of [['billId', 'an id'], ['animal', 'the animal\'s name'], ['need', 'what the bill is for'], ['clinic', 'the clinic'], ['invoiceNo', 'the invoice number'], ['rescuer', 'the rescuer']]) {
        if (!b[field]) throw new Error(`The bill needs ${label}.`);
      }
      if (!Number.isInteger(b.totalSen) || b.totalSen < 1000 || b.totalSen > 5_000_000) throw new Error('The bill amount must be between RM 10 and RM 50,000.');
      // The amount of a bill is what the clinic is still owed. What was paid on the invoice before is kept beside it, for the
      // person who checks the bill with the clinic. Nobody is paid back from gifts: money leaves only to the clinic.
      const paid = bill.alreadyPaidSen ?? 0;
      if (!Number.isInteger(paid) || paid < 0 || paid > 5_000_000) throw new Error('The amount already paid to the clinic must be between RM 0 and RM 50,000.');
      if (paid > 0) b.alreadyPaidSen = paid;
      const known = this.registry(entries);
      if (known.has(b.billId)) throw new Error('A bill with this id is already on file.');
      const twin = [...known.values()].find((x) => x.status !== 'rejected' && x.invoiceNo && invoiceKey(x) === invoiceKey(b));
      if (twin) throw new Error(`Invoice ${b.invoiceNo} from ${b.clinic} is already on file, for ${twin.animal}. One invoice can be funded once.`);
      // A bill stops counting against its rescuer once the clinic has been paid in full.
      const paidOut = (id) => entries.filter((e) => (e.type === 'disbursed' || e.type === 'carry-disbursed') && e.billId === id).reduce((t, e) => t + (e.paidOutSen ?? 0), 0);
      const openOfRescuer = [...known.values()].filter((x) => x.status !== 'rejected' && nameKey(x.rescuer) === nameKey(b.rescuer) && paidOut(x.id) < x.totalSen).length;
      if (openOfRescuer >= maxOpenPerRescuer) throw new Error(`${b.rescuer} already has ${openOfRescuer} unpaid bills on file. A rescuer can have ${maxOpenPerRescuer} at a time.`);
      return { type: 'bill', event: 'submitted', ...b };
    });
  }

  /**
   * Someone at the collecting organisation confirms a bill with the clinic. All three checks must be ticked, and the
   * person checking cannot be the rescuer who submitted it.
   */
  verifyBill(billId, { by, checks = {} } = {}) {
    return this.#write((entries) => {
      const bill = this.registry(entries).get(billId);
      if (!bill) throw new Error('Unknown bill.');
      if (bill.status !== 'submitted') throw new Error(`This bill is already ${bill.status}.`);
      const who = String(by ?? '').trim().slice(0, 60);
      if (!nameKey(who)) throw new Error('Say who checked the bill.');
      if (nameKey(who) === nameKey(bill.rescuer)) throw new Error('A bill cannot be checked by the rescuer who submitted it.');
      for (const [name, label] of [['invoiceSeen', 'the invoice was seen'], ['clinicConfirmed', 'the clinic confirmed it'], ['amountMatches', 'the amount matches the invoice']]) {
        if (checks[name] !== true) throw new Error(`Not checked yet: ${label}.`);
      }
      return { type: 'bill', event: 'verified', billId, by: who };
    });
  }

  /** Turns a submitted bill down. It stays on the ledger and can never receive gifts. */
  rejectBill(billId, { by, reason } = {}) {
    return this.#write((entries) => {
      const bill = this.registry(entries).get(billId);
      if (!bill) throw new Error('Unknown bill.');
      if (bill.status !== 'submitted') throw new Error(`This bill is already ${bill.status}.`);
      const who = String(by ?? '').trim().slice(0, 60), why = String(reason ?? '').trim().slice(0, 200);
      if (!nameKey(who) || !why) throw new Error('Say who turned the bill down, and why.');
      return { type: 'bill', event: 'rejected', billId, by: who, reason: why };
    });
  }

  /** A short update for the people who gave to a bill, for example after the animal has gone home. */
  billUpdate(billId, { by, text } = {}) {
    return this.#write((entries) => {
      if (!this.registry(entries).has(billId)) throw new Error('Unknown bill.');
      const who = String(by ?? '').trim().slice(0, 60), words = String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, 280);
      if (!who || !words) throw new Error('An update needs a name and a few words.');
      return { type: 'bill', event: 'update', billId, by: who, text: words };
    });
  }

  /**
   * Every bill on file with its current status: submitted, verified or rejected.
   * `builtin` bills were checked before the ledger existed and start out verified.
   */
  static billRegistry(entries, builtin = []) {
    const bills = new Map(builtin.map((b) => [b.id, { ...b, billId: b.id, status: 'verified', builtin: true, updates: [] }]));
    for (const e of entries) {
      if (e.type !== 'bill') continue;
      if (e.event === 'submitted') {
        const { type, event, seq, at, prev, hash, ...data } = e;
        bills.set(e.billId, { ...data, id: e.billId, status: 'submitted', submittedAt: at, updates: [] });
        continue;
      }
      const bill = bills.get(e.billId);
      if (!bill) continue;
      if (e.event === 'verified') Object.assign(bill, { status: 'verified', verifiedBy: e.by, verifiedAt: e.at });
      else if (e.event === 'rejected') Object.assign(bill, { status: 'rejected', rejectedBy: e.by, rejectedWhy: e.reason, rejectedAt: e.at });
      else if (e.event === 'update') bill.updates.push({ by: e.by, text: e.text, at: e.at });
    }
    // A turned-down invoice may be put on file again, corrected. Whoever checks it next is told what happened before.
    for (const bill of bills.values()) {
      if (!bill.invoiceNo || bill.builtin) continue;
      const before = [...bills.values()].filter((x) => x !== bill && x.status === 'rejected' && x.invoiceNo && x.rejectedAt <= bill.submittedAt && invoiceKey(x) === invoiceKey(bill));
      if (before.length) bill.turnedDownBefore = before.map((x) => ({ by: x.rejectedBy, why: x.rejectedWhy, totalSen: x.totalSen, at: x.rejectedAt }));
    }
    return bills;
  }

  // ---------- contact wishes ----------

  /** A donor asks not to be contacted again. Recorded once while it stands. */
  optOut(donorId, appealId) {
    return this.#write((entries) => {
      if (!donorId) throw new Error('Unknown donor.');
      if (Ledger.optedOut(entries).has(donorId)) return null;
      return { type: 'optout', donorId, appealId };
    });
  }

  /** The donor takes that back, from their own link. A new entry: the earlier wish stays on the record. */
  optIn(donorId, appealId) {
    return this.#write((entries) => {
      if (!donorId) throw new Error('Unknown donor.');
      if (!Ledger.optedOut(entries).has(donorId)) return null;
      return { type: 'optin', donorId, appealId };
    });
  }

  /** A donor answers one appeal with "not this time". Recorded once per appeal: that ask is closed without a gift. */
  skip(donorId, appealId) {
    return this.#write((entries) => {
      if (!donorId || !appealId) throw new Error('Unknown appeal.');
      if (entries.some((e) => e.type === 'skipped' && e.appealId === appealId)) return null;
      return { type: 'skipped', donorId, appealId };
    });
  }

  /** Ids of the appeals whose donors answered "not this time". */
  static skipped(entries) { return new Set(entries.filter((e) => e.type === 'skipped').map((e) => e.appealId)); }

  /** Ids of donors whose latest word is not to be contacted again. */
  static optedOut(entries) {
    const out = new Set();
    for (const e of entries) { if (e.type === 'optout') out.add(e.donorId); else if (e.type === 'optin') out.delete(e.donorId); }
    return out;
  }

  /**
   * Gifts that were paid through the app and not refunded, by donor: what the gift log does not know yet.
   * `amountSen` is what the donor gave towards the bill, before fees and without any tip.
   * @returns {Map<string, {at:number, amountSen:number, appealId:string, donationId:string}[]>}
   */
  static giftsByDonor(entries) {
    const out = new Map();
    for (const e of entries) {
      if (e.type !== 'pledged' || !e.donorId || !RECEIVED.includes(Ledger.stateOf(entries, e.donationId))) continue;
      const paid = entries.find((x) => x.donationId === e.donationId && x.type === 'paid');
      if (!out.has(e.donorId)) out.set(e.donorId, []);
      out.get(e.donorId).push({ at: paid.at, amountSen: e.amountSen - (e.tipSen ?? 0), appealId: e.appealId, donationId: e.donationId });
    }
    return out;
  }

  /** Recomputes every hash. Returns the first broken entry, if any. */
  async verify() {
    let prev = GENESIS;
    for (const [i, entry] of this.entries().entries()) {
      const { hash, ...rest } = entry;
      if (entry.seq !== i + 1 || entry.prev !== prev || hash !== (await this.sha256(prev + canonical(rest)))) return { ok: false, brokenAt: i + 1 };
      prev = hash;
    }
    return { ok: true, entries: this.entries().length };
  }
}
