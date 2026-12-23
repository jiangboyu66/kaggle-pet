// The watch on the public demo (scripts/monitor.mjs), run against copies of the site served from this machine. It must
// raise an alarm when a visitor would find something missing, and only then: this copy of the repository is often a
// version behind or ahead of the published site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/** Serves a copy of site/ that `change` has edited, lets the monitor look at it, and returns what it said. */
async function watch(change = async () => {}) {
  const dir = await mkdtemp(join(tmpdir(), 'second-gift-watch-'));
  await cp(join(REPO, 'site'), dir, { recursive: true });
  // No server: the test must not reach outside this machine.
  await edit(dir, 'config.js', (text) => text.replace(/^const SERVER = '[^']*';/m, "const SERVER = '';"));
  await change(dir);
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      const body = await readFile(join(dir, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not here'); }
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  try {
    return await new Promise((done) => execFile(process.execPath, [join(REPO, 'scripts/monitor.mjs')],
      { env: { PATH: process.env.PATH, SITE_URL: `http://127.0.0.1:${server.address().port}/` } }, (err, stdout) => done({ code: err ? err.code : 0, said: stdout })));
  } finally { server.close(); await rm(dir, { recursive: true, force: true }); }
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
