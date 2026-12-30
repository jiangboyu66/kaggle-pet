// Everything the server keeps, in Cloudflare D1 (SQLite). The tables are created on first use, so there is no
// migration step for whoever deploys this.
//
// The rules that protect money are in the database itself, not only in the code that writes to it:
//   - a ledger line has the next number of its space or it is refused (PRIMARY KEY space, seq),
//   - one provider event can produce one line (entries_one_event),
//   - one pledge can be paid once (entries_one_paid) and exists once (entries_one_pledge),
//   - one pledge has one payment at the provider (payments_one_per_intent).
// A batch is one transaction: either every statement in it is stored or none is.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, admin_hash TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER NOT NULL, origin_tag TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'simulated') WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS spaces_by_origin ON spaces (origin_tag, created_at)`,
  `CREATE TABLE IF NOT EXISTS entries (space TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, donation_id TEXT, event_id TEXT, appeal_id TEXT, body TEXT NOT NULL, PRIMARY KEY (space, seq)) WITHOUT ROWID`,
  `CREATE UNIQUE INDEX IF NOT EXISTS entries_one_event ON entries (space, event_id) WHERE event_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS entries_one_paid ON entries (space, donation_id) WHERE type = 'paid'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS entries_one_pledge ON entries (space, donation_id) WHERE type = 'pledged'`,
  `CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, space TEXT NOT NULL, intent_id TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, body TEXT NOT NULL) WITHOUT ROWID`,
  `CREATE UNIQUE INDEX IF NOT EXISTS payments_one_per_intent ON payments (space, intent_id)`,
  `CREATE TABLE IF NOT EXISTS appeals (space TEXT NOT NULL, id TEXT NOT NULL, donor_id TEXT NOT NULL, bill_id TEXT NOT NULL, created_at INTEGER NOT NULL, withdrawn_at INTEGER, PRIMARY KEY (space, id)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS appeals_by_donor ON appeals (space, donor_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS hits_by_key ON hits (key, at)`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, writes INTEGER NOT NULL DEFAULT 0, spaces INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
];

const ready = new WeakMap();
/** Creates the tables once per running instance. Later calls cost nothing. */
export function ensureSchema(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err) => { ready.delete(db); throw err; }));
  return ready.get(db);
}

/**
 * True when the database refuses to work because the account's free allowance for the day is used up. Cloudflare's words:
 * "Your account has exceeded D1's free tier daily row read limit." (and "write limit"); it starts again at midnight UTC.
 */
export const isSpent = (err) => /exceeded[^.]*\b(free tier|daily)\b[^.]*limit/i.test(String(err?.message ?? err) + ' ' + String(err?.cause?.message ?? ''));

/** True when a write was refused because another write got there first, or the line already exists. */
export const isConflict = (err) => /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(String(err?.message ?? err) + String(err?.cause?.message ?? ''));

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export class Data {
  /** @param originTag the caller's network address as the server's keyed tag, so each address's use is counted apart */
  constructor(db, originTag = 'none') { this.db = db; this.originTag = originTag; }

  // ---------- spaces ----------
  space(id) { return this.db.prepare('SELECT * FROM spaces WHERE id = ?').bind(id).first(); }
  createSpace({ id, adminHash, now, originTag }) {
    return this.db.batch([
      this.db.prepare(`INSERT INTO spaces (id, admin_hash, created_at, used_at, origin_tag, provider) VALUES (?, ?, ?, ?, ?, 'simulated')`).bind(id, adminHash, now, now, originTag),
      this.usage(now, 3, 1),
    ]);
  }
  touchSpace(id, now) { return this.db.prepare('UPDATE spaces SET used_at = ? WHERE id = ?').bind(now, id); }
  setProvider(id, provider) { return this.db.prepare('UPDATE spaces SET provider = ? WHERE id = ?').bind(provider, id).run(); }
  async spacesToday(originTag, since) {
    const row = await this.db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE origin_tag = ? AND created_at > ?').bind(originTag, since).first();
    return row?.n ?? 0;
  }
  /** Removes spaces and everything in them, four statements however many there are, and counts the rows as written. */
  async deleteSpaces(ids, now) {
    if (!ids.length) return;
    const these = `(${ids.map(() => '?').join(',')})`;
    const done = await this.db.batch(['entries', 'payments', 'appeals'].map((t) => this.db.prepare(`DELETE FROM ${t} WHERE space IN ${these}`).bind(...ids))
      .concat(this.db.prepare(`DELETE FROM spaces WHERE id IN ${these}`).bind(...ids)));
    await this.usage(now, 3 * done.reduce((n, r) => n + (r?.meta?.changes ?? 0), 0)).run();   // a row and, for most, two places in an index
  }
  /** Spaces nobody has used since `before`, oldest first. It reads the whole table, so it is asked for rarely; an index on `used_at` would cost a row with every line of a ledger. */
  async staleSpaces(before, limit) {
    const { results } = await this.db.prepare('SELECT id FROM spaces WHERE used_at < ? ORDER BY used_at LIMIT ?').bind(before, limit).all();
    return results.map((r) => r.id);
  }

  // ---------- the ledger ----------
  async entries(space, since = 0) {
    const { results } = await this.db.prepare('SELECT body FROM entries WHERE space = ? AND seq > ? ORDER BY seq').bind(space, since).all();
    return results.map((r) => JSON.parse(r.body));
  }
  insertEntry(space, e) {
    return this.db.prepare('INSERT INTO entries (space, seq, type, donation_id, event_id, appeal_id, body) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(space, e.seq, e.type, e.donationId ?? null, e.eventId ?? null, e.appealId ?? null, JSON.stringify(e));
  }

  // ---------- payments at the provider ----------
  async payment(id) {
    const row = await this.db.prepare('SELECT * FROM payments WHERE id = ?').bind(id).first();
    return row ? { ...JSON.parse(row.body), space: row.space, provider: row.provider } : null;
  }
  async paymentFor(space, intentId) {
    const row = await this.db.prepare('SELECT * FROM payments WHERE space = ? AND intent_id = ?').bind(space, intentId).first();
    return row ? { ...JSON.parse(row.body), space: row.space, provider: row.provider } : null;
  }
  /** Stores a payment as the provider last described it. */
  savePayment(space, provider, p) {
    return this.db.prepare(`INSERT INTO payments (id, space, intent_id, provider, status, created_at, body) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET status = excluded.status, body = excluded.body`)
      .bind(p.paymentId, space, p.intentId, provider, p.status, p.createdAt, JSON.stringify(p));
  }

  /** Records the provider's decision on a payment, but only if nobody else has recorded one since `from`. True if this call did it. */
  async movePayment(p, from) {
    const r = await this.db.prepare('UPDATE payments SET status = ?, body = ? WHERE id = ? AND status = ?').bind(p.status, JSON.stringify(p), p.paymentId, from).run();
    return (r?.meta?.changes ?? 0) === 1;
  }

  // ---------- appeals ----------
  appeal(space, id) { return this.db.prepare('SELECT * FROM appeals WHERE space = ? AND id = ?').bind(space, id).first(); }
  async appealsSince(space, since) {
    const { results } = await this.db.prepare('SELECT id, donor_id, bill_id, created_at FROM appeals WHERE space = ? AND created_at > ? AND withdrawn_at IS NULL').bind(space, since).all();
    return results;
  }
  /**
   * Stores a link, unless its donor already has one in this space that was made after `since` and not taken back, or
   * its id is taken. The database decides that in the same step as the insert, so two requests arriving at the same
   * moment cannot both get a link for one donor. Whether the row went in is read back afterwards, not taken from here.
   */
  insertAppeal(space, a, now, since) {
    return this.db.prepare('INSERT OR IGNORE INTO appeals (space, id, donor_id, bill_id, created_at) SELECT ?, ?, ?, ?, ? '
      + 'WHERE NOT EXISTS (SELECT 1 FROM appeals WHERE space = ? AND donor_id = ? AND created_at > ? AND withdrawn_at IS NULL)')
      .bind(space, a.appealId, a.donorId, a.billId, now, space, a.donorId, since);
  }
  withdrawAppeal(space, id, now) { return this.db.prepare('UPDATE appeals SET withdrawn_at = ? WHERE space = ? AND id = ? AND withdrawn_at IS NULL').bind(now, space, id); }

  // ---------- rate limits ----------
  /** The times of recent hits for each key, in the shape RateLimiter keeps them. */
  async hits(keys, since) {
    if (!keys.length) return {};
    const { results } = await this.db.prepare(`SELECT key, at FROM hits WHERE key IN (${keys.map(() => '?').join(',')}) AND at > ? ORDER BY at`).bind(...keys, since).all();
    const state = {};
    for (const r of results) (state[r.key] ??= []).push(r.at);
    return state;
  }
  addHit(key, at) { return this.db.prepare('INSERT INTO hits (key, at) VALUES (?, ?)').bind(key, at); }
  dropLatestHit(key) { return this.db.prepare('DELETE FROM hits WHERE rowid = (SELECT rowid FROM hits WHERE key = ? ORDER BY at DESC LIMIT 1)').bind(key).run(); }
  /** Reads the whole table, like staleSpaces. */
  dropOldHits(before) { return this.db.prepare('DELETE FROM hits WHERE at < ?').bind(before).run(); }

  // ---------- how much of the day's free allowance is used ----------
  // Two rows of one table are kept up to date by one statement: the day's total for everyone ("2026-12-23"), and the
  // share of the caller's network address ("2026-12-23#" and its tag). The second is what stops one address from
  // using up the allowance of all. `writes` is the caller's own estimate; the extra 1 is the second row written here.
  usage(now, writes, spaces = 0) {
    const day = dayOf(now);
    return this.db.prepare('INSERT INTO usage (day, writes, spaces) VALUES (?, ?, ?), (?, ?, ?) ON CONFLICT (day) DO UPDATE SET writes = writes + excluded.writes, spaces = spaces + excluded.spaces')
      .bind(day, writes + 1, spaces, `${day}#${this.originTag}`, writes + 1, spaces);
  }
  /** Rows written and spaces started today by everyone, and rows written today from the caller's network address. */
  async usedToday(now) {
    const day = dayOf(now), mine = `${day}#${this.originTag}`;
    const { results } = await this.db.prepare('SELECT day, writes, spaces FROM usage WHERE day IN (?, ?)').bind(day, mine).all();
    const all = results.find((r) => r.day === day), own = results.find((r) => r.day === mine);
    return { writes: all?.writes ?? 0, spaces: all?.spaces ?? 0, thisNetwork: own?.writes ?? 0 };
  }
  /** Forgets the counts of days before `beforeDay` ('YYYY-MM-DD'). */
  dropOldUsage(beforeDay) { return this.db.prepare('DELETE FROM usage WHERE day < ?').bind(beforeDay).run(); }
}
