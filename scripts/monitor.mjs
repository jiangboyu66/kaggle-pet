// The watch on the public demo: is the site up, is it the code in this repository, does its server answer, and how
// much of the day's free allowance is used. It changes nothing on the site or on the server: it reads the public files,
// and on the server it calls /api/health and nothing else. In this clone it reads the commit that is checked out, and
// when the published site says that it is another commit of this repository, it fetches that commit to compare.
//
//   node scripts/monitor.mjs
//   SITE_URL=https://example.org/copy/ node scripts/monitor.mjs      another copy of the site
//
// It ends with exit code 1 when something a visitor would notice is wrong, so a scheduler can raise an alarm
// (.github/workflows/monitor.yml is set to run it every hour). A warning is printed and does not fail the run.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVER_LIMITS, VERSION } from '../server/src/app.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../site/');
const SITE_URL = (process.env.SITE_URL ?? 'https://jiangboyu66.github.io/kaggle-pet/').replace(/\/*$/, '/');
// Cloudflare turns away programs on workers.dev that announce themselves with a library's default name.
const USER_AGENT = 'second-gift-monitor/1.0 (+https://github.com/jiangboyu66/kaggle-pet)';
const WARN_AT = 0.8; // of a daily allowance

const rows = [];
let failed = 0, warned = 0;
function note(state, what, detail = '') {
  rows.push([state, what, detail]);
  if (state === 'FAIL') failed += 1;
  if (state === 'warn') warned += 1;
  console.log(`${state.padStart(5)}  ${what}${detail ? '  → ' + detail : ''}`);
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** Git's own name for a file's content: two files are the same exactly when it is the same. */
const blobId = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const REPO = join(HERE, '..');
const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000,
  maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
/** The files of site/ in a commit of this repository, each with git's name for its content. Throws when this clone lacks the commit. */
const siteIn = (commit) => new Map(git('ls-tree', '-r', '-z', `${commit}:site`).split('\0').filter(Boolean)
  .map((line) => [line.slice(line.indexOf('\t') + 1), line.slice(0, line.indexOf('\t')).split(' ')[2]]));
const serverNamedIn = (text) => /^const SERVER = '([^']*)';/m.exec(text)?.[1] ?? null;

/** One GET that gives up after 20 seconds and tries once more, so that a single lost connection is not an alarm. */
async function get(url, headers = {}) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache', ...headers }, signal: AbortSignal.timeout(20_000) });
      return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()), headers: res.headers, ms: Date.now() - started };
    } catch (err) { last = err; await new Promise((r) => setTimeout(r, 3_000)); }
  }
  const cause = last?.cause ?? last;
  return { status: 0, bytes: Buffer.alloc(0), headers: new Headers(), ms: 0, error: cause?.code ?? cause?.name ?? String(cause) };
}
/**
 * The files of the site that a text file of the site asks for. A page or a stylesheet names them from where it stands
 * itself; code names other modules from where it stands and everything else (photographs, the model) from the site's root.
 * Names that code puts together from parts are found by `built` below.
 */
function asksFor(name, text) {
  const found = [], add = (path, from) => { const url = new URL(path, 'http://site/' + from); if (url.host === 'site') found.push(url.pathname.slice(1)); };
  if (name.endsWith('.html')) for (const m of text.matchAll(/\b(?:href|src)="([^"#?:]+\.\w+)(?:[#?][^"]*)?"/g)) add(m[1], name);
  if (name.endsWith('.css') || name.endsWith('.html')) for (const m of text.matchAll(/url\(["']?([^"')#?:]+\.\w+)["']?\)/g)) add(m[1], name);
  if (name.endsWith('.js')) {
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+\.js)['"]/g)) add(m[1], name);
    for (const m of text.matchAll(/['"`]((?:img|model|css|js|fonts)\/[\w./-]+\.\w+|\w+\.html)(?:#[^'"`]*)?['"`]/g)) add(m[1], '');
  }
  return found;
}
/** True when code writes this file's name as a pattern, `img/${kind}.webp`, and has the missing part, 'dog', between quotes. */
function built(name, code) {
  const part = name.split('/').at(-1).split('.')[0];
  return [...code.matchAll(/`((?:img|model|css|js|fonts)\/[^`\s]*\$\{[^`]*)`/g)].some(([, pattern]) => {
    const [before, after] = [pattern.slice(0, pattern.indexOf('${')), pattern.slice(pattern.lastIndexOf('}') + 1)];
    return name === before + part + after;
  }) && code.includes(`'${part}'`);
}
const walk = async (dir) => (await Promise.all((await readdir(dir, { withFileTypes: true }))
  .map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();
/**
 * What this copy holds: every file of site/ with git's name for its content. A file that has not been changed here is
 * read from the commit and not from the folder: a clone made on Windows usually has other line endings in the folder
 * than in the commit, and it is the commit that gets published. A file that is being changed here is read from the
 * folder, and so is every file of a copy that is not a clone.
 */
async function thisCopy() {
  const names = (await walk(ROOT)).map((file) => relative(ROOT, file).split('\\').join('/')).sort();
  let committed = new Map(), changed = null;
  try {
    if (git('rev-parse', '--show-prefix').trim() !== '') throw new Error('this folder is not the top of a clone');
    committed = siteIn('HEAD');
    changed = new Set([git('diff', '--name-only', '--no-renames', '-z', 'HEAD', '--', 'site'), git('ls-files', '-z', '--others', '--exclude-standard', '--', 'site')]
      .flatMap((out) => out.split('\0').filter(Boolean)).map((path) => path.slice('site/'.length)));
  } catch { /* no git here: the folder is all there is */ }
  const mine = new Map();
  for (const name of names) mine.set(name, changed && committed.has(name) && !changed.has(name) ? committed.get(name) : blobId(await readFile(join(ROOT, name))));
  return mine;
}
/**
 * Which commit of this repository the published site is, as far as the site says so: scripts/publish-pages.sh writes
 * the commit to version.json beside the site. Gives { why } when the site names no commit that this clone can read.
 * Otherwise the commit, the files online that are not that commit's (`off`), and whether this copy already contains the
 * commit. Contained: this copy is that version or a later one, and a difference is something here that has not been
 * published. Not contained: the site is ahead of this copy, as it is while a published change waits to be merged.
 */
async function publishedCommit(online, gone) {
  const stamp = await get(SITE_URL + 'version.json?watch=' + Date.now());
  if (stamp.status !== 200) return { why: 'the site carries no version.json to say which commit it is' };
  let commit = null;
  try { commit = JSON.parse(stamp.bytes.toString('utf8')).commit; } catch { /* not JSON */ }
  if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) return { why: 'version.json online names no commit' };
  let files, shallow = false;
  try {
    shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true';
    try { files = siteIn(commit); } catch { git('fetch', '--quiet', ...(shallow ? ['--depth', '1'] : []), 'origin', commit); files = siteIn(commit); }
  } catch (err) {
    const said = String(err.stderr || err.message).trim().split('\n').at(-1).slice(0, 140);
    return { why: `version.json online names commit ${commit.slice(0, 7)}, which this clone could not read: ${said}` };
  }
  const off = [];
  for (const [name, id] of files) {
    if (!online.has(name) && !gone.has(name)) {
      const there = await get(SITE_URL + name + '?watch=' + Date.now());
      if (there.status === 200) online.set(name, blobId(there.bytes));
    }
    if (online.get(name) !== id) off.push(name);
  }
  for (const name of online.keys()) if (!files.has(name)) off.push(name);
  let contained = true; // the stricter reading, unless the history shows otherwise
  try {
    if (shallow) git('fetch', '--quiet', '--unshallow', 'origin'); // a clone without history cannot tell what it contains
    try { git('merge-base', '--is-ancestor', commit, 'HEAD'); } catch (err) { if (err.status === 1) contained = false; }
  } catch { /* the history could not be completed: stay strict */ }
  return { commit, count: files.size, off, contained };
}

// 1. The site: the first page, then every file of site/ and every file the published pages themselves ask for. The two
// lists are the same until the site is published from another version than this copy, and then only the second one counts:
// a file that is gone and that nothing asks for is a difference between two versions, not something a visitor would notice.
const front = await get(SITE_URL);
if (front.status !== 200) note('FAIL', `the site answers at ${SITE_URL}`, front.error ?? `HTTP ${front.status}`);
else if (!/<title>[^<]*Second Gift/i.test(front.bytes.toString('utf8'))) note('FAIL', `the page at ${SITE_URL} is Second Gift`, 'another page is served there');
else note('ok', `the site answers at ${SITE_URL}`, `${front.ms} ms`);

let publicConfig = null;
if (front.status === 200) {
  let code = '', modelOnline = '';
  const different = [], gone = new Map(), online = new Map(), asked = new Set(['model/model.json', ...asksFor('index.html', front.bytes.toString('utf8'))]);
  const mine = await thisCopy(), seen = new Set();
  for (let next = [...mine.keys()]; next.length; next = [...asked].filter((name) => !seen.has(name))) {
    for (const name of next) {
      seen.add(name);
      const there = await get(SITE_URL + name + '?watch=' + Date.now());
      if (there.status !== 200) { gone.set(name, there.error ?? 'HTTP ' + there.status); continue; }
      online.set(name, blobId(there.bytes));
      if (name === 'config.js') publicConfig = there.bytes.toString('utf8');
      if (name === 'model/model.json') modelOnline = sha(there.bytes).slice(0, 16) + '…';
      if (name.endsWith('.js')) code += there.bytes.toString('utf8') + '\n';
      if (/\.(html|css|js)$/.test(name)) for (const other of asksFor(name, there.bytes.toString('utf8'))) asked.add(other);
      if (online.get(name) !== mine.get(name)) different.push(name);
    }
  }
  const missing = [...gone.keys()].filter((name) => asked.has(name) || built(name, code) || gone.get(name) !== 'HTTP 404');
  different.push(...[...gone.keys()].filter((name) => !missing.includes(name)));
  const loads = `all ${seen.size - gone.size + missing.length} files of the site load`;
  if (missing.length) note('FAIL', loads, missing.map((name) => `${name} (${gone.get(name)})`).join(', '));
  else note('ok', loads);
  // When the published site is not this copy, it can still be this repository: a change that is published and waits to
  // be merged looks exactly like that from the branch it will be merged into. If the site says which commit it is, every
  // file of that commit is online unchanged, and this copy does not contain the commit yet, then nothing is wrong that
  // a visitor would notice, and a model that differs is part of a warning about two versions. In every other case a
  // model that differs is an alarm, as it was before the site said which commit it is.
  const version = different.length ? await publishedCommit(online, gone) : null;
  const some = (names) => `${names.slice(0, 6).join(', ')}${names.length > 6 ? ', …' : ''}`;
  const short = version?.commit?.slice(0, 7), whole = Boolean(version?.commit) && !version.off.length, ahead = whole && !version.contained;
  if (whole) note('ok', 'the published site is a commit of this repository', `${short}: all ${version.count} files of its site/ are online unchanged`);
  else if (version?.commit) note('warn', 'the published site is the commit it names', `it names ${short}, and ${version.off.length} file(s) online are not that commit's (${some(version.off)})`);
  if (!missing.includes('model/model.json') && different.includes('model/model.json')) {
    if (ahead) note('ok', 'the model online is a model of this repository', `${modelOnline}, the file of commit ${short}, which this copy does not contain yet`);
    else note('FAIL', 'the model online is the file in this repository', 'model/model.json differs'
      + (whole ? `. The site is commit ${short}, which this copy already contains, so the model here is the newer one` : version?.why ? `, and ${version.why}` : '')
      + ': publish again (bash scripts/publish-pages.sh)');
  } else if (!missing.length) note('ok', 'the model online is the file in this repository', modelOnline);
  const others = ahead ? different : different.filter((name) => name !== 'model/model.json');
  if (others.length) note('warn', 'the site online is the same as site/ here', `${others.length} file(s) differ (${some(others)}): `
    + (ahead ? `the site was published from commit ${short}, which this copy does not contain yet. A change that is published and waits to be merged looks like this, and the warning ends with the merge`
      : whole ? `the site is commit ${short}, which this copy already contains: what was changed here since then has not been published`
        : 'this copy of the repository and the published site are different versions'));
  else if (!missing.length && !different.length) note('ok', 'the site online is the same as site/ here');
}

// 2. The server that the public pages name.
const server = publicConfig === null ? null : serverNamedIn(publicConfig);
if (publicConfig !== null && server === null) note('FAIL', 'the public config.js names its server', 'the line "const SERVER = …" was not found');
else if (server === '') note('ok', 'the public demo is in browser-only mode: there is no server to watch');
else if (server) {
  const origin = new URL(SITE_URL).origin;
  const health = await get(server.replace(/\/+$/, '') + '/api/health', { Origin: origin });
  let body = null;
  try { body = JSON.parse(health.bytes.toString('utf8')); } catch { /* not JSON */ }
  if (health.status !== 200 || !body?.ok) {
    note('FAIL', `the server answers at ${server}`, health.error ?? `HTTP ${health.status}: ${health.bytes.toString('utf8').replace(/\s+/g, ' ').slice(0, 160)}`);
  } else {
    note('ok', `the server answers at ${server}`, `${health.ms} ms, version ${body.version}`);
    if (body.database === 'ok') note('ok', 'the server reaches its database');
    else note('FAIL', 'the server reaches its database', String(body.database));
    if (body.configured) note('ok', 'the server has its signing secret');
    else note('FAIL', 'the server has its signing secret', 'set it: npx wrangler secret put SIGNING_SECRET');
    const allowed = health.headers.get('access-control-allow-origin');
    if (allowed === origin) note('ok', `the server lets pages from ${origin} call it`);
    else note('FAIL', `the server lets pages from ${origin} call it`, `it answered Access-Control-Allow-Origin: ${allowed ?? 'nothing'}; check ALLOWED_ORIGINS in server/wrangler.jsonc`);
    if (body.version === VERSION) note('ok', 'the server runs the version in this repository', VERSION);
    else note('warn', 'the server runs the version in this repository', `online ${body.version}, here ${VERSION}: deploy again (cd server, then npx wrangler deploy)`);
    for (const [what, used, limit] of [
      ['database rows written today', body.usedToday?.writes, SERVER_LIMITS.rowsWrittenPerDay],
      ['demo spaces started today', body.usedToday?.spaces, SERVER_LIMITS.spacesPerDay]]) {
      if (!Number.isFinite(used)) { note('warn', what, 'the server did not say'); continue; }
      const share = `${used.toLocaleString('en-GB')} of ${limit.toLocaleString('en-GB')}`;
      if (used >= limit) note('FAIL', what, `${share}: the server takes no more until 08:00 Malaysia time`);
      else if (used >= WARN_AT * limit) note('warn', what, `${share}: more than ${WARN_AT * 100}% of the day's allowance`);
      else note('ok', what, share);
    }
  }
}

// 3. The verdict, also as a summary on the run's page when GitHub runs this.
const verdict = failed ? `${failed} check(s) failed` : warned ? `all checks passed, ${warned} warning(s)` : 'all checks passed';
console.log(`\n${verdict} at ${new Date().toISOString()}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, [`### Second Gift monitor: ${verdict}`, '', '| | Check | Detail |', '|---|---|---|',
    ...rows.map(([state, what, detail]) => `| ${state === 'ok' ? '✅' : state === 'warn' ? '⚠️' : '❌'} | ${cell(what)} | ${cell(detail)} |`), ''].join('\n'));
}
process.exit(failed ? 1 : 0);
