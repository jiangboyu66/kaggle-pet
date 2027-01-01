// The browser's side of server mode: a small client for the API in server/, and a ledger whose lines come from it.
// Nothing here knows about pages; app.js and gateway.js decide when to call what.
import { Ledger } from './core/ledger.js';

const DOWN = 'The server that keeps the ledger cannot be reached. Nothing was recorded.';

/** The server said no, or could not be reached. `code` tells the two apart: 'unreachable' means we do not know what it holds. */
export class ServerError extends Error {
  constructor(message, { status = 0, code = 'unreachable' } = {}) { super(message); this.name = 'ServerError'; this.status = status; this.code = code; }
}
/** True when the server gave no usable answer, as opposed to refusing something. */
export const isDown = (err) => err instanceof ServerError && ['unreachable', 'fault', 'not_configured', 'capacity', 'busy'].includes(err.code);

export class Api {
  constructor(base, { fetch = (...args) => globalThis.fetch(...args), timeoutMs = 15_000 } = {}) { Object.assign(this, { base, fetch, timeoutMs }); }

  /**
   * One request. Answers with the server's JSON, or throws a ServerError carrying the server's own words.
   * `raw` sends a body as it is; `allow` lists HTTP statuses whose JSON is an answer for the page, not an error.
   */
  async call(method, path, { body, raw, key, headers = {}, allow = [] } = {}) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), this.timeoutMs);
    let res, data = null;
    // The time limit covers the whole answer, its body included: a connection that stalls half-way is a server that is down.
    try {
      res = await this.fetch(this.base + path, { method, cache: 'no-store', signal: stop.signal, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        headers: { ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers } });
      try { data = await res.json(); } catch { /* an answer that is not JSON did not come from our server */ }
    } catch { throw new ServerError(DOWN); } finally { clearTimeout(timer); }
    if (data !== null && typeof data === 'object' && (res.ok || allow.includes(res.status))) return data;
    if (typeof data?.error === 'string') throw new ServerError(data.error, { status: res.status, code: data.code ?? 'refused' });
    throw new ServerError(DOWN, { status: res.status });
  }
}

/**
 * A ledger this page can read and reason about with the usual code, but cannot write to. Its lines are copies of
 * what the server holds. Every change goes to the server as a command, and comes back as new lines.
 */
export class RemoteLedger extends Ledger {
  /** @param {{bills:object[], command:(op:string, args:any[])=>Promise<any>}} opts */
  constructor({ bills, command }) {
    const lines = [];
    super({ store: { read: () => lines, append() { throw new Error('In server mode only the server writes to the ledger.'); } }, secret: 'held by the server', bills, strictBills: true });
    this.lines = lines;
    this.command = command;
  }
  /** The number of the last line held here. */
  get head() { return this.lines.length ? this.lines[this.lines.length - 1].seq : 0; }
  /** Adds lines the server sent that are newer than what is here. True if any were. */
  merge(entries = []) {
    let added = false;
    for (const e of entries) if (e.seq > this.head) { this.lines.push(Object.freeze(e)); added = true; }
    return added;
  }
  /** Takes a whole new copy from the server. True if it differs from what was here. */
  replace(entries = []) {
    const same = entries.length === this.lines.length && entries.every((e, i) => e.hash === this.lines[i].hash);
    if (!same) this.lines.splice(0, this.lines.length, ...entries.map((e) => Object.freeze(e)));
    return !same;
  }

  // What the organisation's side may do, each as one command to the server.
  submitBill(bill) { return this.command('submitBill', [bill]); }
  verifyBill(billId, o) { return this.command('verifyBill', [billId, o]); }
  rejectBill(billId, o) { return this.command('rejectBill', [billId, o]); }
  billUpdate(billId, o) { return this.command('billUpdate', [billId, o]); }
  allocate(donationId, billId) { return this.command('allocate', [donationId, billId]); }
  disburse(donationId, o = {}) { return this.command('disburse', [donationId, { payee: o.payee, payoutRef: o.payoutRef }]); }
  disburseCarried(billId, o) { return this.command('disburseCarried', [billId, o]); }
  carry(fromBillId, toBillId, o) { return this.command('carry', [fromBillId, toBillId, o]); }
  resolve(seq) { return this.command('resolve', [seq]); }
  async expirePledges() { const before = this.lines.length; await this.command('expirePledges', []); return this.lines.length - before; }
}
// A page has no way to pledge, confirm a payment or flag on its own in server mode: those happen on the server.
for (const name of ['pledge', 'applyCallback', 'closePledge', 'flag', 'skip', 'optOut', 'optIn']) {
  RemoteLedger.prototype[name] = () => Promise.reject(new Error('In server mode this is done by the server, not by the page.'));
}
