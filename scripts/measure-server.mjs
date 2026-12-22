// Measures what the server uses for one donor visit and one fundraiser session: requests, database statements,
// and the rows Cloudflare D1 counts as read and written (the two things its free plan limits per day).
//
// The server's own handler runs here against a real local D1 database (Wrangler's local runtime), with a meter
// around the database. Nothing is deployed and nothing leaves this machine.
//
//   node scripts/measure-server.mjs            needs Wrangler: `npm install` in server/, or WRANGLER_DIR=/path/with/node_modules
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp, SERVER_LIMITS } from '../server/src/app.js';

const serverDir = new URL('../server/', import.meta.url).pathname;
const require = createRequire(join(process.env.WRANGLER_DIR ?? serverDir, 'package.json'));
let getPlatformProxy;
try { ({ getPlatformProxy } = await import(pathToFileURL(require.resolve('wrangler')).href)); } catch {
  console.error('Wrangler was not found. Run `npm install` in server/ first, or set WRANGLER_DIR to a folder whose node_modules has it.'); process.exit(2);
}

const state = await mkdtemp(join(tmpdir(), 'second-gift-measure-'));
const platform = await getPlatformProxy({ configPath: join(serverDir, 'wrangler.jsonc'), persist: { path: state } });

// ---------- a meter around the database ----------
const used = { statements: 0, read: 0, written: 0 };
const count = (r) => { used.statements += 1; used.read += r?.meta?.rows_read ?? 0; used.written += r?.meta?.rows_written ?? 0; return r; };
const metered = (db) => {
  const wrap = (stmt) => ({
    inner: stmt,
    bind: (...args) => wrap(stmt.bind(...args)),
    all: async () => count(await stmt.all()),
    run: async () => count(await stmt.run()),
    first: async () => count(await stmt.all()).results[0] ?? null,   // the same query; all() also reports what it read
  });
  return { prepare: (sql) => wrap(db.prepare(sql)), batch: async (list) => (await db.batch(list.map((s) => s.inner))).map(count) };
};

let requests = 0;
const app = createApp({ sha256: (text) => createHash('sha256').update(text).digest('hex') });
const env = { DB: metered(platform.env.DB), SIGNING_SECRET: 'measure-secret-0123456789abcdef0123456789abcdef', ALLOWED_ORIGINS: 'https://demo.example', SITE_URL: 'https://demo.example' };
async function call(method, path, { body, key, ip = '203.0.113.7' } = {}) {
  requests += 1;
  const res = await app(new Request('https://api.example' + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}), 'CF-Connecting-IP': ip, Origin: 'https://demo.example' } }), env);
  const json = await res.json().catch(() => null);
  if (res.status >= 400) throw new Error(`${method} ${path} answered ${res.status}: ${JSON.stringify(json)}`);
  return json;
}
/** Runs `steps` and returns what they used. */
async function measure(steps) {
  const before = { requests, ...used };
  await steps();
  return { requests: requests - before.requests, statements: used.statements - before.statements, rowsRead: used.read - before.read, rowsWritten: used.written - before.written };
}
const rand = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await call('GET', '/api/health'); // creates the tables; not part of any visit
  const rows = [];
  const note = (what, m, per = 1) => rows.push({ what, requests: +(m.requests / per).toFixed(1), 'database statements': +(m.statements / per).toFixed(1), 'rows read': +(m.rowsRead / per).toFixed(1), 'rows written': +(m.rowsWritten / per).toFixed(1) });

  // A fundraiser's session: a demo space, 25 appeal links made in one go (the month's list), and one look at the ledger.
  let space, key, tokens;
  note('Fundraiser: start a demo space', await measure(async () => { ({ space, adminKey: key } = await call('POST', '/api/spaces')); }));
  const DONORS = 25;
  note(`Fundraiser: sign ${DONORS} appeal links in one request`, await measure(async () => {
    const r = await call('POST', `/api/spaces/${space}/appeals`, { key, body: { appeals: Array.from({ length: DONORS }, (_, i) => ({ appealId: 'ap_' + rand(), donorId: 'D-' + i, billId: ['bill-kopi', 'bill-oyen', 'bill-milo', 'bill-bella'][i % 4], ladder: [2000, 3000, 5000], fees: 'billplz_basic' })) } });
    tokens = r.results.map((x) => x.token);
  }));

  // Donor visits. The page asks the server once when it opens, then looks for news every 5 seconds for the first
  // three minutes. A visit of one minute is 1 opening and 12 looks.
  const LOOKS = 12, givers = tokens.slice(0, 10), lookers = tokens.slice(10, 20);
  const heads = new Map();
  const ip = (token) => `198.51.100.${tokens.indexOf(token) + 1}`;   // each donor is on a network address of their own
  const open = async (token) => { const r = await call('POST', '/api/donor/open', { ip: ip(token), body: { token, since: heads.get(token) ?? 0 } }); if (r.head !== undefined) heads.set(token, r.head); };
  note('Donor: opens the link, reads for a minute, leaves', await measure(async () => {
    for (const token of lookers) { await open(token); for (let i = 0; i < LOOKS; i++) await open(token); }
  }), lookers.length);
  note('Donor: opens the link, gives, watches the receipt for a minute', await measure(async () => {
    for (const token of givers) {
      await open(token);
      for (let i = 0; i < 3; i++) await open(token);
      await sleep(1100); // a gift that comes within a second of the link being opened is held for a person to look at
      const donationId = 'don_' + rand();
      const pledged = await call('POST', '/api/donor/pledge', { ip: ip(token), body: { token, donationId, giftSen: 3000, secondsOnPage: 15 } });
      await call('POST', '/api/donor/settle', { ip: ip(token), body: { token, paymentId: pledged.payment.paymentId, outcome: 'succeeded' } });
      for (let i = 0; i < LOOKS - 3; i++) await open(token);
    }
  }), givers.length);

  // The fundraiser keeps "Bills and ledger" open for ten minutes: 36 looks at 5-second steps, then 21 at 20-second steps.
  let head = 0;
  note('Fundraiser: ledger page open for ten minutes (57 looks)', await measure(async () => {
    for (let i = 0; i < 57; i++) { const r = await call('GET', `/api/spaces/${space}/entries?since=${head}`, { key }); head = r.entries.length ? r.entries[r.entries.length - 1].seq : head; }
  }));
  const entries = (await call('GET', `/api/spaces/${space}/entries`, { key })).entries;
  const paid = entries.filter((e) => e.type === 'allocated' && e.billId === 'bill-kopi').map((e) => e.donationId);
  note('Fundraiser: record one payout to the clinic', await measure(async () => {
    await call('POST', `/api/spaces/${space}/commands`, { key, body: { op: 'disburse', args: [paid[0], { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'MEASURE-1' }] } });
  }));
  console.table(rows);

  // What that means against the free plan's daily allowances.
  const by = Object.fromEntries(rows.map((r) => [r.what, r]));
  const looker = by['Donor: opens the link, reads for a minute, leaves'], giver = by['Donor: opens the link, gives, watches the receipt for a minute'];
  const FREE = { requests: 100_000, 'rows read': 5_000_000, 'rows written': 100_000 };
  console.log('\nCloudflare free plan, per day: 100,000 requests, 5,000,000 rows read, 100,000 rows written. The server stops itself at %s rows written.', SERVER_LIMITS.rowsWrittenPerDay.toLocaleString('en'));
  for (const [label, share] of [['1 visitor in 50 gives', 0.02], ['1 in 10 gives', 0.1], ['everyone gives', 1]]) {
    const per = (k) => share * giver[k] + (1 - share) * looker[k];
    const limits = Object.entries(FREE).map(([k, allowance]) => [k, Math.floor((k === 'rows written' ? Math.min(allowance, SERVER_LIMITS.rowsWrittenPerDay) : allowance) / per(k))]);
    const [first, visits] = limits.sort((a, b) => a[1] - b[1])[0];
    console.log(`  If ${label}: about ${visits.toLocaleString('en')} donor visits a day fit; the first limit reached is ${first}.`);
  }
  console.log('\nledger lines in the measured space:', entries.length, '· stored size of its lines:', Math.round(JSON.stringify(entries).length / 1024), 'KB');
} finally {
  await platform.dispose();
  await rm(state, { recursive: true, force: true }).catch(() => {});
}
