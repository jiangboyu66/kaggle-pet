// A stand-in for Cloudflare D1 on top of Node's built-in SQLite, so the server can be tested without Wrangler.
// It covers the part of the D1 API the server uses: prepare().bind().first()/all()/run(), and batch() as one transaction.
import { DatabaseSync } from 'node:sqlite';

export function makeD1(path = ':memory:') {
  const sqlite = new DatabaseSync(path);
  const plain = (row) => (row ? { ...row } : null);
  const reads = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql);
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...next) => stmt(sql, next),
    async first() { return plain(sqlite.prepare(sql).get(...args)); },
    async all() { return { results: sqlite.prepare(sql).all(...args).map(plain) }; },
    async run() { try { return { success: true, meta: { changes: sqlite.prepare(sql).run(...args).changes } }; } catch (err) { throw new Error('D1_ERROR: ' + err.message); } },
  });
  const db = {
    writes: 0, failNext: null,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      if (db.failNext) { const err = db.failNext; db.failNext = null; throw err; }
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = list.map((s) => (reads(s.sql) ? { results: sqlite.prepare(s.sql).all(...s.args).map(plain) } : { success: true, meta: { changes: sqlite.prepare(s.sql).run(...s.args).changes } }));
        sqlite.exec('COMMIT');
        db.writes += list.length;
        return out;
      } catch (err) { sqlite.exec('ROLLBACK'); throw new Error('D1_ERROR: ' + err.message); }
    },
    /** For tests only: a direct look at, or edit of, what is stored. */
    raw: sqlite,
  };
  return db;
}
