// The watch on the public demo (scripts/monitor.mjs), run against copies of the site served from this machine. It must
// raise an alarm when a visitor would find something missing, and only then: this copy of the repository is often a
// version behind or ahead of the published site.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const NO_SERVER = (text) => text.replace(/^const SERVER = '[^']*';/m, "const SERVER = '';"); // the tests stay on this machine

/** Lets the monitor that stands in `copy` look at the folder `site`, served from this machine, and returns what it said. */
async function look(copy, site) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      const body = await readFile(join(site, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not here'); }
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const env = { SITE_URL: `http://127.0.0.1:${server.address().port}/` };
  for (const name of ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot']) if (process.env[name]) env[name] = process.env[name];
  try {
    return await new Promise((done) => execFile(process.execPath, [join(copy, 'scripts/monitor.mjs')], { env }, (err, stdout) => done({ code: err ? err.code : 0, said: stdout })));
  } finally { server.close(); }
}
/** Serves a copy of site/ that `change` has edited, lets the monitor of this repository look at it, and returns what it said. */
async function watch(change = async () => {}) {
  const dir = await mkdtemp(join(tmpdir(), 'second-gift-watch-'));
  await cp(join(REPO, 'site'), dir, { recursive: true });
  await edit(dir, 'config.js', NO_SERVER);
  await change(dir);
  try { return await look(REPO, dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
const edit = async (dir, name, change) => writeFile(join(dir, name), change(await readFile(join(dir, name), 'utf8')));

test('the site as it is: every file loads, and nothing is wrong', async () => {
  const { code, said } = await watch();
  assert.equal(code, 0, said);
  assert.match(said, /ok {2}all \d+ files of the site load/);
  assert.match(said, /ok {2}the model online is the file in this repository/);
  assert.match(said, /browser-only mode: there is no server to watch/);
});

test('a file of this copy that the published site no longer has and does not ask for is a difference, not an alarm', async () => {
  const { code, said } = await watch((dir) => rm(join(dir, 'css/LICENSE-lucide.txt')));
  assert.equal(code, 0, said);
  assert.match(said, /ok {2}all \d+ files of the site load/);
  assert.match(said, /warn {2}the site online is the same as site\/ here .*2 file\(s\) differ/);
});

test('a module, a photograph, a drawing, a font or the model is gone: alarm, with its name', async () => {
  // The names of a bill's photograph and of the drawings are put together in the code, not written out.
  for (const name of ['js/core/ledger.js', 'img/photos/hero-cat.webp', 'img/photos/milo.webp', 'img/rabbit.webp', 'fonts/inter-latin.woff2', 'model/model.json']) {
    const { code, said } = await watch((dir) => rm(join(dir, name)));
    assert.equal(code, 1, said);
    assert.match(said, new RegExp(`FAIL {2}all \\d+ files of the site load .*${name.replaceAll('.', '\\.')} \\(HTTP 404\\)`));
  }
});

test('the published pages are newer and ask for a file this copy has never heard of: it is checked too', async () => {
  const newer = (dir) => edit(dir, 'index.html', (text) => text.replace('</head>', '<link rel="stylesheet" href="css/next.css"></head>'));
  const broken = await watch(newer);
  assert.equal(broken.code, 1, broken.said);
  assert.match(broken.said, /FAIL .*css\/next\.css \(HTTP 404\)/);
  const whole = await watch(async (dir) => { await newer(dir); await writeFile(join(dir, 'css/next.css'), 'body { margin: 0 }'); });
  assert.equal(whole.code, 0, whole.said);
});

test('another model than the one in this repository is an alarm', async () => {
  const { code, said } = await watch((dir) => edit(dir, 'model/model.json', (text) => text + '\n'));
  assert.equal(code, 1, said);
  assert.match(said, /FAIL {2}the model online is the file in this repository/);
});

// From here on: which version of this repository the published site is. A site is published before its change is merged,
// so from the branch it will be merged into, the site is ahead for a while. scripts/publish-pages.sh writes the commit
// it published to version.json, and the monitor reads it.
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Watch test', '-c', 'user.email=watch-test@example.org', '-c', 'commit.gpgsign=false', ...args],
  { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
let hasGit = true;
try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { hasGit = false; }

/**
 * A small repository with the parts of this project that the monitor reads, and three versions of them:
 *   main   the project as it is here (with no server named)
 *   work   one commit on top of main, with another model and another About page: a change that waits to be merged
 *   pages  one commit on top of main, with another About page only
 * `copyAt` gives a folder that holds one of them, to run the monitor from. `siteAt` gives a folder with the site/ of
 * one of them, to publish, with a version.json when `names` says what it should name.
 */
let made = null;
const history = () => (made ??= (async () => {
  const top = await mkdtemp(join(tmpdir(), 'second-gift-history-')), repo = join(top, 'repo');
  await mkdir(join(repo, 'scripts'), { recursive: true });
  await writeFile(join(repo, 'README.md'), 'start\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'core.autocrlf', 'input'); // commits hold Unix line endings whatever this machine's folder holds
  git(repo, 'config', 'uploadpack.allowAnySHA1InWant', 'true'); // as GitHub does: a commit can be fetched by its name
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'start');
  await cp(join(REPO, 'site'), join(repo, 'site'), { recursive: true });
  await cp(join(REPO, 'server/src'), join(repo, 'server/src'), { recursive: true });
  await cp(join(REPO, 'scripts/monitor.mjs'), join(repo, 'scripts/monitor.mjs'));
  await edit(join(repo, 'site'), 'config.js', NO_SERVER);
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'the project');
  const ids = { main: git(repo, 'rev-parse', 'HEAD') };
  for (const [branch, changes] of Object.entries({ work: { 'model/model.json': (t) => t + '\n', 'about.html': (t) => t.replace('</body>', '<!-- next --></body>') },
    pages: { 'about.html': (t) => t.replace('</body>', '<!-- another --></body>') } })) {
    git(repo, 'checkout', '-q', '-b', branch, 'main');
    for (const [name, change] of Object.entries(changes)) await edit(join(repo, 'site'), name, change);
    git(repo, 'commit', '-q', '-am', branch);
    ids[branch] = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', 'main');
  }
  let n = 0;
  const copyAt = (ref) => { const dir = join(top, `copy-${n += 1}`); git(repo, 'worktree', 'add', '-q', '--detach', dir, ref); return dir; };
  const siteAt = async (ref, names) => {
    const dir = join(top, `site-${n += 1}`);
    await cp(join(copyAt(ref), 'site'), dir, { recursive: true });
    if (names !== undefined) await writeFile(join(dir, 'version.json'), JSON.stringify({ commit: names }) + '\n');
    return dir;
  };
  /** A clone of the repository at one branch, made with the given options. */
  const cloneAt = (branch, ...options) => { const dir = join(top, `clone-${n += 1}`); git(top, 'clone', '-q', ...options, '--branch', branch, pathToFileURL(repo).href, dir); return dir; };
  return { top, ids, copyAt, siteAt, cloneAt };
})());
after(async () => { if (made) await rm((await made).top, { recursive: true, force: true }); });
const short = (id) => id.slice(0, 7);

test('a change that is published and waits to be merged is a warning, not an alarm', { skip: !hasGit }, async () => {
  const { ids, copyAt, siteAt } = await history();
  const { code, said } = await look(copyAt('main'), await siteAt('work', ids.work));
  assert.equal(code, 0, said);
  assert.match(said, new RegExp(`ok {2}the published site is a commit of this repository .*${short(ids.work)}: all \\d+ files of its site/ are online unchanged`));
  assert.match(said, new RegExp(`ok {2}the model online is a model of this repository .*the file of commit ${short(ids.work)}`));
  assert.match(said, /warn {2}the site online is the same as site\/ here .*2 file\(s\) differ \(about\.html, model\/model\.json\).*waits to be merged/);
  assert.doesNotMatch(said, /FAIL/);
});

test('the same from a clone without history, as GitHub checks one out: the commit is fetched, and the history with it', { skip: !hasGit }, async () => {
  const { ids, siteAt, cloneAt } = await history();
  const behind = cloneAt('main', '--depth', '1');
  assert.equal(git(behind, 'rev-parse', '--is-shallow-repository'), 'true');
  assert.throws(() => git(behind, 'cat-file', '-e', ids.work), 'the clone starts without the commit that the site names');
  const waiting = await look(behind, await siteAt('work', ids.work));
  assert.equal(waiting.code, 0, waiting.said);
  assert.match(waiting.said, /ok {2}the model online is a model of this repository/);
  assert.match(waiting.said, /warn {2}the site online is the same as site\/ here .*waits to be merged/);
  // The other way round, a clone without history must not take "I cannot see that commit behind me" for "it is not behind me".
  const ahead = cloneAt('work', '--depth', '1');
  const stale = await look(ahead, await siteAt('main', ids.main));
  assert.equal(stale.code, 1, stale.said);
  assert.match(stale.said, new RegExp(`FAIL {2}the model online is the file in this repository .*commit ${short(ids.main)}, which this copy already contains.*publish again`));
});

test('this copy is ahead of the published site: a newer model here is an alarm, newer pages alone are a warning', { skip: !hasGit }, async () => {
  const { ids, copyAt, siteAt } = await history();
  const model = await look(copyAt('work'), await siteAt('main', ids.main));
  assert.equal(model.code, 1, model.said);
  assert.match(model.said, /ok {2}the published site is a commit of this repository/);
  assert.match(model.said, /FAIL {2}the model online is the file in this repository .*which this copy already contains, so the model here is the newer one: publish again/);
  assert.match(model.said, /warn {2}the site online is the same as site\/ here .*1 file\(s\) differ \(about\.html\).*has not been published/);
  const pages = await look(copyAt('pages'), await siteAt('main', ids.main));
  assert.equal(pages.code, 0, pages.said);
  assert.match(pages.said, /ok {2}the model online is the file in this repository/);
  assert.match(pages.said, /warn {2}the site online is the same as site\/ here .*1 file\(s\) differ \(about\.html\).*has not been published/);
});

test('the site names a commit and a file online is not that commit\'s: nothing is taken on trust', { skip: !hasGit }, async () => {
  const { ids, copyAt, siteAt } = await history();
  const site = await siteAt('work', ids.work);
  await edit(site, 'index.html', (text) => text.replace('</body>', '<!-- by hand --></body>'));
  const { code, said } = await look(copyAt('main'), site);
  assert.equal(code, 1, said);
  assert.match(said, new RegExp(`warn {2}the published site is the commit it names .*it names ${short(ids.work)}, and 1 file\\(s\\) online are not that commit's \\(index\\.html\\)`));
  assert.match(said, /FAIL {2}the model online is the file in this repository .*publish again/);
  // With the model untouched there is nothing a visitor would notice, and the two warnings say what is known.
  const pages = await siteAt('pages', ids.pages);
  await edit(pages, 'index.html', (text) => text.replace('</body>', '<!-- by hand --></body>'));
  const mild = await look(copyAt('main'), pages);
  assert.equal(mild.code, 0, mild.said);
  assert.match(mild.said, /warn {2}the published site is the commit it names/);
  assert.match(mild.said, /warn {2}the site online is the same as site\/ here .*2 file\(s\) differ .*different versions/);
});

test('a site that does not say which commit it is, or names one this repository does not have: another model is an alarm, as before', { skip: !hasGit }, async () => {
  const { copyAt, siteAt } = await history();
  for (const [names, why] of [[undefined, /the site carries no version\.json/], ['f'.repeat(40), /names commit fffffff, which this clone could not read/], ['main', /version\.json online names no commit/]]) {
    const { code, said } = await look(copyAt('main'), await siteAt('work', names));
    assert.equal(code, 1, said);
    assert.match(said, /FAIL {2}the model online is the file in this repository/);
    assert.match(said, why);
    assert.doesNotMatch(said, /the published site is a commit of this repository/);
  }
});

test('a clone with Windows line endings in its folder is still the same site', { skip: !hasGit }, async () => {
  const { siteAt, cloneAt } = await history();
  const windows = cloneAt('main', '-c', 'core.autocrlf=true');
  assert.match(await readFile(join(windows, 'site/index.html'), 'utf8'), /\r\n/, 'the folder of this clone has Windows line endings');
  const site = await siteAt('main');
  assert.doesNotMatch(await readFile(join(site, 'index.html'), 'utf8'), /\r\n/, 'and the published site has not');
  const { code, said } = await look(windows, site);
  assert.equal(code, 0, said);
  assert.match(said, /ok {2}the model online is the file in this repository/);
  assert.match(said, /ok {2}the site online is the same as site\/ here/);
  assert.doesNotMatch(said, /warn|FAIL/);
});
