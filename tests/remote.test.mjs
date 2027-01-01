// The browser's client for the server: what it makes of an answer that is refused, broken or never finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Api, isDown } from '../site/js/remote.js';

const answer = (status, json) => ({ ok: status < 400, status, json });
const api = (fetch, timeoutMs = 1000) => new Api('https://server.test', { fetch, timeoutMs });

test('an answer is passed on, and a refusal carries the server’s own words', async () => {
  assert.deepEqual(await api(async () => answer(200, async () => ({ ok: true }))).call('GET', '/x'), { ok: true });
  await assert.rejects(api(async () => answer(409, async () => ({ error: 'This bill is covered.', code: 'covered' }))).call('POST', '/x', { body: {} }),
    (err) => err.message === 'This bill is covered.' && err.code === 'covered' && !isDown(err));
});

test('no answer, and an answer that is not ours, both read as a server that is down', async () => {
  await assert.rejects(api(async () => { throw new TypeError('offline'); }).call('GET', '/x'), isDown);
  await assert.rejects(api(async () => answer(200, async () => { throw new SyntaxError('<html>'); })).call('GET', '/x'), isDown);
});

test('the time limit covers the body too: an answer that stalls half-way does not hang the page', async () => {
  const stalls = async (url, { signal }) => answer(200, () => new Promise((ok, no) => signal.addEventListener('abort', () => no(signal.reason))));
  const started = Date.now();
  await assert.rejects(api(stalls, 50).call('GET', '/x'), isDown);
  assert.ok(Date.now() - started < 1000);
});
