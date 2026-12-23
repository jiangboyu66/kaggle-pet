// How long the donor's page takes on a slow phone, emulated: desktop Chrome with its processor slowed down and its
// network held back, loading the page with an empty cache. This is not a real phone; it says so wherever it is quoted.
//
//   node scripts/measure-phone.mjs                                         this checkout, browser-only mode
//   SITE_URL=https://jiangboyu66.github.io/kaggle-pet/ node scripts/measure-phone.mjs      the public demo
//
// It makes one appeal link as a fundraiser, loads the donor's page three times under three conditions, gives once
// under the slowest, and resets the demo. Needs Chrome or Chromium (set CHROME to its path if it is not found).
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('../site/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' };
const PUBLIC = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/*$/, '/') : '';
let site = null;
if (!PUBLIC) {
  site = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try { res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/html' }).end(await readFile(join(ROOT, path === '/' ? 'index.html' : path))); }
    catch { res.writeHead(404).end('not found'); }
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
}
const base = PUBLIC || `http://127.0.0.1:${site.address().port}/`;

// Latency is added to every request; the speeds are in kilobits a second.
const CONDITIONS = [
  { name: 'this machine, unthrottled', cpu: 1, down: 0, up: 0, latency: 0 },
  { name: 'processor 4× slower, 1,500 kbit/s down, 560 ms a request', cpu: 4, down: 1500, up: 700, latency: 560 },
  { name: 'processor 6× slower, 400 kbit/s down, 2,000 ms a request', cpu: 6, down: 400, up: 400, latency: 2000 },
];

const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--lang=en-GB'],
  ...(PUBLIC && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB' });
const seconds = (ms) => (ms / 1000).toFixed(1) + ' s';
let failed = false;
try {
  // The fundraiser makes one link, at full speed.
  const desk = await ctx.newPage();
  await desk.goto(base);
  await desk.locator('table.plan tbody tr').first().waitFor();
  const mode = await desk.locator('#mode-line').innerText();
  await desk.locator('table.plan tbody tr', { has: desk.getByRole('button', { name: 'Create appeal' }) }).first().getByRole('button', { name: 'Create appeal' }).click();
  await desk.getByRole('button', { name: 'Create link' }).click();
  await desk.getByText('Appeal link ready').waitFor();
  const link = (await desk.locator('.linkbox').innerText()).trim();
  await desk.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  console.log(`${base}\n${/^Server mode/.test(mode) ? 'server mode' : 'browser-only mode'}; Chrome ${browser.version()}; viewport 360 × 740; empty cache for every load\n`);

  // The donor's page, loaded cold under each condition.
  let phone = null, last = null;
  for (const c of CONDITIONS) {
    if (phone) await phone.close();
    phone = await ctx.newPage();
    await phone.setViewportSize({ width: 360, height: 740 });
    const cdp = await ctx.newCDPSession(phone);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (c.down) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: c.latency, downloadThroughput: c.down * 1000 / 8, uploadThroughput: c.up * 1000 / 8 });
    if (c.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: c.cpu });
    await phone.goto(link, { waitUntil: 'commit', timeout: 120_000 });
    const give = phone.getByRole('button', { name: /^Give RM / });
    await give.waitFor({ timeout: 120_000 });
    const m = await phone.evaluate(() => {
      const files = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
      return { ready: performance.now(), painted: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
        requests: files.length, bytes: files.reduce((sum, f) => sum + (f.transferSize || 0), 0), unsized: files.filter((f) => !f.transferSize).length };
    });
    console.log(`${c.name}\n  first text on screen ${m.painted === null ? 'not reported' : seconds(m.painted)}; the Give button usable after ${seconds(m.ready)}; ${m.requests} requests, ${(m.bytes / 1024).toFixed(0)} KB over the wire`
      + (m.unsized ? ` (${m.unsized} request(s) to another origin are not sized)` : ''));
    last = { c, give };
  }

  // One gift under the slowest condition: from the tap to the receipt.
  const t0 = Date.now();
  await last.give.click();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).waitFor({ timeout: 120_000 });
  const t1 = Date.now();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByRole('heading', { name: /^Thank you\.|^You covered the rest of/ }).waitFor({ timeout: 120_000 }); // a large gift is held for a person: that is a receipt too
  const t2 = Date.now();
  console.log(`  one gift under that condition: checkout on screen ${seconds(t1 - t0)} after the tap on Give, receipt ${seconds(t2 - t1)} after the tap on pay`);

  // Leave nothing behind: in server mode this also removes the demo space from the server.
  desk.on('dialog', (d) => d.accept());
  await desk.getByRole('button', { name: 'Reset the demo' }).click();
  await desk.locator('table.plan tbody tr').first().waitFor();
} catch (err) {
  failed = true;
  console.error(String(err?.message ?? err).split('\n').slice(0, 6).join('\n'));
  if (process.env.SHOT) for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: `${process.env.SHOT}-${i}.png`, fullPage: true }).catch(() => {});
}
await browser.close();
site?.close();
process.exit(failed ? 1 : 0);
