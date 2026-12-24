// The self-check that an owner runs after every deployment (scripts/check-server.mjs), run here against this
// repository's own server code, over HTTP, with a real clock. If it passes here and fails against a deployed server,
// the difference is the deployment and not the script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './helpers/d1-sqlite.mjs';
import { createApp, VERSION } from '../server/src/app.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://demo.example';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Serves the server's handler on this machine, runs the self-check against it, and returns what the script said. */
async function selfCheck(change = async (request, answer) => answer(request)) {
  const app = createApp({ sha256, now: () => Date.now() });
  const env = { DB: makeD1(), SIGNING_SECRET: 'a-long-secret-that-only-the-server-knows-0002', ALLOWED_ORIGINS: ORIGIN, SITE_URL: ORIGIN + '/site/' };
  const server = createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: { ...req.headers, 'CF-Connecting-IP': '203.0.113.7' },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(parts) });
    const answer = await change(request, (r) => app(r, env));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const run = { PATH: process.env.PATH ?? '' };
  for (const name of ['HOME', 'USERPROFILE', 'SystemRoot']) if (process.env[name]) run[name] = process.env[name];
  try {
    return await new Promise((done) => execFile(process.execPath, [join(REPO, 'scripts/check-server.mjs'), `http://127.0.0.1:${server.address().port}`, '--origin', ORIGIN], { env: run },
      (err, stdout, stderr) => done({ code: err ? err.code : 0, said: stdout + stderr })));
  } finally { server.close(); server.closeAllConnections?.(); }
}
const lines = (said, mark) => said.split('\n').filter((l) => l.startsWith(mark));

test('the self-check passes, line by line, against this repository’s own server', async () => {
  const { code, said } = await selfCheck();
  assert.deepEqual([code, lines(said, ' FAIL ').length, lines(said, '  ok  ').length, /\nAll checks passed\.\n/.test(said)], [0, 0, 32, true], said);
  // The rules of version 1.0.4 are among them, and the figures of the over-funded bill are printed for a person to read.
  for (const rule of ['a gift the clinic was paid from cannot be refunded by a click', 'two requests for one donor at the same moment make one link between them',
    'the same request sent again gets the same link back', 'the payout that covers the bill sets the other gift aside in the same step', 'a gift that was set aside cannot be refunded by a click either']) {
    assert.ok(lines(said, '  ok  ').some((l) => l.includes(rule)), `missing: ${rule}\n${said}`);
  }
  assert.match(said, /bill RM 180\.00 · arrived after fees RM 277\.55 · paid to the clinic RM 180\.00 · set aside RM 97\.55/);
  assert.doesNotMatch(said, /This server says it is version/);
});

test('a server one version behind fails the newer checks, and the owner is told to deploy again', async () => {
  // Stands in for a server deployed before 1.0.4: it says so, and it still lets a refund through after the clinic was paid.
  const paidOut = new Set();
  const { code, said } = await selfCheck(async (request, answer) => {
    const path = new URL(request.url).pathname, body = request.method === 'POST' ? await request.clone().json().catch(() => null) : null;
    if (path === '/api/health') {
      const real = await answer(request);
      return Response.json({ ...(await real.json()), version: '1.0.3' }, { status: real.status, headers: real.headers });
    }
    if (/\/commands$/.test(path) && body?.op === 'refund' && paidOut.size) return Response.json({ ok: true, entries: [] });
    const real = await answer(request);
    if (/\/commands$/.test(path) && body?.op === 'disburse' && real.status === 200) paidOut.add(body.args?.[0]);
    return real;
  });
  assert.equal(code, 1, said);
  assert.ok(lines(said, ' FAIL ').some((l) => l.includes('a gift the clinic was paid from cannot be refunded by a click')), said);
  assert.match(said, /This server says it is version 1\.0\.3\. The checks after “the payout to the clinic is recorded” need 1\.0\.4 or later:\nin the folder server\/, run `npx wrangler deploy`, then run this again\./);
  assert.notEqual(VERSION, '1.0.3', 'this repository’s server is newer than the stand-in');
});

test('a failed check on a server that is up to date is not blamed on its version', async () => {
  const { code, said } = await selfCheck(async (request, answer) => {
    const path = new URL(request.url).pathname;
    return /\/entries$/.test(path) && request.headers.get('authorization') === 'Bearer not-the-key' ? Response.json({ entries: [] }) : answer(request);
  });
  assert.deepEqual([code, lines(said, ' FAIL ').map((l) => l.trim())], [1, ['FAIL  the ledger cannot be read without the space’s key']], said);
  assert.doesNotMatch(said, /This server says it is version/);
});
