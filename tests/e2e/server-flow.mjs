// Server mode, end to end: a real browser, the real site, and the real server code running in Cloudflare's local runtime
// with a real (local) D1 database. The fundraiser and the donor are two browsers that share nothing, so everything the
// donor's page knows came through the signed link and the server.
//
// Run: npm run e2e:server
// Needs Chrome or Chromium (CHROME=/path if it is not found) and Wrangler (`npm install` in server/, or WRANGLER=/path/to/wrangler).
//
// Against a deployed server, through the public site's own pages (no Wrangler needed):
//   API=https://second-gift.YOUR-SUBDOMAIN.workers.dev SITE=https://jiangboyu66.github.io/kaggle-pet/ npm run e2e:server
// The site's config.js is answered by this test, in its own browsers only, so the public pages can be tried against the
// server before the public site is pointed at it. It starts one demo space on that server and deletes it at the end.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('../../site/', import.meta.url).pathname, SERVER = new URL('../../server/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' };
const DEPLOYED = (process.env.API ?? '').replace(/\/+$/, ''), PUBLIC_SITE = process.env.SITE ? process.env.SITE.replace(/\/?$/, '/') : '';
if (!DEPLOYED !== !PUBLIC_SITE) { console.error('API and SITE go together: a deployed server answers only the site it was set up for.'); process.exit(2); }

// ---------- the site: this checkout served from this machine, or the public one ----------
let site = null;
if (!PUBLIC_SITE) {
  site = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try { res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/html' }).end(await readFile(join(ROOT, path === '/' ? 'index.html' : path))); } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
}
const base = PUBLIC_SITE || `http://127.0.0.1:${site.address().port}/`, origin = new URL(base).origin;

// ---------- the server: the deployed one, or this checkout in Cloudflare's local runtime ----------
let worker = null, state = null, workerLog = '', api = DEPLOYED;
if (!DEPLOYED) {
  const wrangler = process.env.WRANGLER ?? [join(SERVER, 'node_modules/.bin/wrangler')].find(existsSync);
  if (!wrangler) { console.error('Wrangler was not found. Run `npm install` in server/ first, or set WRANGLER to its path.'); process.exit(2); }
  const apiPort = 8700 + Math.floor(Math.random() * 200);
  api = `http://127.0.0.1:${apiPort}`;
  state = await mkdtemp(join(tmpdir(), 'second-gift-d1-'));
  worker = spawn(wrangler, ['dev', '--local', '--port', String(apiPort), '--ip', '127.0.0.1', '--persist-to', state, '--var', 'SIGNING_SECRET:e2e-secret-0123456789abcdef0123456789abcdef', '--var', `ALLOWED_ORIGINS:${origin}`, '--var', `SITE_URL:${origin}`],
    { cwd: SERVER, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  worker.stdout.on('data', (d) => { workerLog += d; }); worker.stderr.on('data', (d) => { workerLog += d; });
}
// On a workers.dev address Cloudflare turns away programs that do not say who they are, so this one does.
const USER_AGENT = 'second-gift-e2e/1.0 (+https://github.com/jiangboyu66/kaggle-pet)';
const call = async (method, path, { key, body } = {}) => {
  const res = await fetch(api + path, { method, headers: { 'User-Agent': USER_AGENT, Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
};
let serverVersion = '';
for (let i = 0; ; i++) {
  let health = null;
  try { health = await call('GET', '/api/health'); } catch (err) { if (DEPLOYED) { console.error(`Could not reach ${api}: ${err?.cause?.code ?? err?.cause?.message ?? err}`); process.exit(2); } /* local: not up yet */ }
  if (health?.json?.ok && (!DEPLOYED || health.json.configured)) { serverVersion = String(health.json.version ?? ''); break; }
  if (DEPLOYED) { console.error(`${api} is not ready: HTTP ${health?.status}, ${JSON.stringify(health?.json)}`); process.exit(2); }
  if (i > 80) { console.error('The server did not start:\n' + workerLog.slice(-2000)); worker.kill(); process.exit(2); }
  await new Promise((r) => setTimeout(r, 500));
}

// A deployed server can be one version behind the pages for a while (the owner deploys it by hand). The pages must work
// with it all the same; a step that needs the newer server is skipped there, and the run says so.
const serverHas = (min) => { const a = serverVersion.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
const skipped = [];
const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--lang=en-GB'], env: { ...process.env, LANG: 'en_GB.UTF-8', LANGUAGE: 'en_GB', LC_ALL: 'en_GB.UTF-8' },
  ...(DEPLOYED && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {}) });
const shots = process.env.SHOTS;
let step = 0;
/** The window as it looks with one part of the page at its top: what a person sees there, for the pictures in docs/media. */
const look = async (page, name, part) => {
  if (!shots) return;
  await page.evaluate((sel) => { const el = sel && document.querySelector(sel); scrollTo(0, el ? el.getBoundingClientRect().top + scrollY - 66 : 0); }, part);
  await page.waitForTimeout(250);                                  // the pictures further down arrive, and the part is marked in the side column
  await page.waitForFunction(() => [...document.images].every((i) => { const r = i.getBoundingClientRect(); return i.complete || r.top > innerHeight || r.bottom < 0; }));
  await page.screenshot({ path: `${shots}/view-${name}.png`, animations: 'disabled' });
  await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
};
const snap = async (page, name) => {
  if (!shots) return;
  await page.evaluate(() => { scrollTo(0, 0); return document.fonts.ready; });   // from the top, where the header belongs, and with the heading font, which the donor's page asks for late
  await page.screenshot({ path: `${shots}/s${String(++step).padStart(2, '0')}-${name}.png`, fullPage: true, animations: 'disabled' });
  await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
};
const errors = [];
let answered = 0; // calls from the pages that the server answered (the browser's own permission requests before them are not seen here)
// A refusal the test provokes on purpose (401, 409, 429) is logged by the browser as a failed resource; that is the
// point of those steps. What is never expected: a script error, any other console error, or a 5xx from the server.
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (!r.url().startsWith(api)) return; answered += 1; if (r.status() >= 500) errors.push(`${r.status()} from ${r.request().method()} ${r.url()}`); });
  return page;
};
async function clean(page, where) {
  const text = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('dialog[open]')].map((d) => d.innerText).join(' '));
  const leak = /\bnull\b|\bundefined\b|\bNaN\b|\[object /.exec(text);
  assert.equal(leak, null, `${where}: the page shows “${leak?.[0]}” near “${leak ? text.slice(Math.max(0, leak.index - 40), leak.index + 40) : ''}”`);
}
// Once the public site itself names the deployed server, its own config.js is used, untouched: that is what a visitor gets.
const siteNamesServer = DEPLOYED ? await fetch(`${base}config.js?e2e=${Date.now()}`, { headers: { 'User-Agent': USER_AGENT } }).then((r) => r.text()).then((text) => text.includes(`'${DEPLOYED}'`)).catch(() => false) : false;
if (DEPLOYED) console.log(siteNamesServer ? `${base} names ${DEPLOYED} in its own config.js: the pages run as a visitor gets them` : `${base} does not name ${DEPLOYED} yet: config.js is answered by this test, in its own browsers only`);
/** A browser of its own, pointed at the server by the file a deployment changes: config.js. */
async function device(viewport) {
  const ctx = await browser.newContext({ viewport, locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur', reducedMotion: 'reduce', deviceScaleFactor: Number(process.env.SHOT_SCALE ?? 1) }); // the clock of a visitor in Malaysia
  if (!siteNamesServer) await ctx.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `export const API_BASE = '${api}';` }));
  return ctx;
}
const cut = (ctx) => ctx.route(api + '/**', (route) => route.abort());
const mend = (ctx) => ctx.unroute(api + '/**');
const POLL = 9_000; // a page asks the server for news every 5 seconds
/** The list or the ledger in one of its two forms: cards for looking, lines for checking. Each mode of the demo remembers its own choice. */
const lookAt = (page, form) => page.locator('.switch').getByRole('button', { name: form, exact: true }).click();
const flat = (text) => text.replace(/\s+/g, ' ').trim();

try {
  const desk = await device({ width: 1280, height: 900 }), page = watch(await desk.newPage());
  const pocket = await device({ width: 390, height: 844 }), phone = watch(await pocket.newPage());

  // 1. Looking costs the server nothing: the list is ranked in the browser, and no demo space exists until it is needed.
  const usedBefore = (await call('GET', '/api/health')).json.usedToday, spacesBefore = usedBefore.spaces;
  await page.goto(base);
  await page.locator('.donor-card').first().waitFor();
  await lookAt(page, 'Table');
  await page.locator('table.plan tbody tr').first().waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 25);
  await page.getByText('Server mode: links are signed and payments are recorded by a server. Your demo space is started with your first action.').waitFor();
  await page.getByText('Independent demo · Simulated payments · No money moves.').waitFor();
  assert.equal((await call('GET', '/api/health')).json.usedToday.spaces, spacesBefore, 'no space was started by opening the page');
  await clean(page, 'first visit in server mode');

  // 2. The fundraiser makes a link. The server signs it; the page has no key to sign with.
  const firstAsk = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  const donorName = (await firstAsk.getByRole('button').first().innerText()).trim();
  const row = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: donorName, exact: true }) }); // the same person, whatever the list says about them later
  await row.getByRole('button', { name: 'Create appeal' }).click();
  const animal = (await page.locator('#bill-pick label:has(input:checked)').innerText()).split(':')[0];   // the bill the month's plan gives this donor
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  await page.getByText('The link works on any device. Open it on a phone, and this page shows the gift within a few seconds.').waitFor();
  const link = (await page.locator('.linkbox').innerText()).trim();
  await clean(page, 'appeal dialog in server mode');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  const mine = await page.evaluate(() => JSON.parse(localStorage.getItem('second-gift:s1:space')));
  assert.match(mine.id, /^sp_[a-z0-9]{8,24}$/);
  await page.getByText(`Your demo space is ${mine.id}.`).waitFor();
  const payload = JSON.parse(Buffer.from(link.split('#t=')[1].split('.')[0], 'base64url').toString());
  assert.deepEqual([payload.v, payload.space, payload.greet.name], [1, mine.id, donorName]);
  assert.ok(await page.evaluate(() => Object.keys(localStorage).every((k) => k.startsWith('second-gift:s1:'))), 'server mode keeps its browser data apart from browser-only mode');

  // 3. The donor opens the link on another device. Everything on this page came through the link and the server.
  await phone.goto(link);
  await phone.getByRole('heading', { name: `${animal} needs help with one vet bill` }).waitFor();
  const greeted = `Hello ${donorName}${donorName.endsWith('.') ? '' : '.'} Thank you for your gift of RM `;          // "Hello Aina B. Thank you", one full stop
  await phone.getByText(new RegExp('^' + greeted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).waitFor();
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the donor page fits a phone');
  await clean(phone, 'donor page in server mode');
  await snap(phone, 'donor-page');
  await phone.waitForTimeout(1500); // a person needs a moment; the server measures this itself
  const give = phone.getByRole('button', { name: /^Give RM / });
  const charged = (await give.innerText()).replace('Give ', '');
  await give.dblclick();                                                   // a double click opens one checkout
  await phone.getByText('The bank is on the server: it signs the outcome with a key this page never sees').waitFor();
  await snap(phone, 'checkout');
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).dblclick(); // and a double click pays once
  await phone.getByText(new RegExp(`Thank you\\. ${animal} is RM [\\d.,]+ closer\\.|You covered the rest of ${animal}’s bill`)).waitFor();
  await phone.getByText(`Assigned to ${animal}’s bill`).waitFor();
  await phone.getByText('The ledger is kept on the server. The fundraiser’s pages, on the device where this link was made, show this gift within a few seconds.').waitFor();
  assert.equal(await phone.getByRole('button', { name: 'See it in the ledger' }).count(), 0, 'this device has no ledger page to show: the link was made elsewhere');
  await phone.getByText('Server mode: this link was signed by a server, and the server, not this page, records what is paid.').waitFor();
  let entries = (await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.entries;
  assert.deepEqual(entries.map((e) => e.type), ['pledged', 'paid', 'allocated'], 'two double clicks, one pledge, one payment');
  await clean(phone, 'receipt in server mode');
  await snap(phone, 'receipt');

  // 4. The safeguards, tried from the donor's own page.
  await phone.getByText('For reviewers: test the safeguards').click();
  await phone.getByRole('button', { name: 'Test: deliver the callback again' }).click();
  await phone.getByText('Delivered the same payment callback again: duplicate. Ledger entries before 3, after 3. Nothing was counted twice.').waitFor();
  await phone.getByRole('button', { name: 'Test: send a made-up confirmation' }).click();
  await phone.getByText('Refused: “Payment callback signature is not valid.” Ledger entries before 3, after 3. Nothing was recorded.').waitFor();
  assert.equal((await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.entries.length, 3);
  await snap(phone, 'safeguards');

  // 5. The fundraiser's open page hears of the gift from the server, with no reload: this donor is now thanked, not asked.
  await page.locator('#still-running').getByText(/^1 is still within its 30 days, with 1 gift so far\./).waitFor({ timeout: POLL });
  await row.locator('.badge.paid').getByText(`Gave ${charged}`).waitFor();

  // 6. The ledger page reads the server's ledger, checks every fingerprint in the browser, and records the payout.
  await page.goto(base + 'ledger.html');
  const gift = page.locator('#gifts .gift');
  await gift.waitFor();
  assert.match(flat(await gift.innerText()), new RegExp(`^${charged.replace('.', '\\.')} .+ for ${animal} Promised .+ Paid .+ Assigned .+ With the clinic next$`), 'the gift’s own card, with the steps the server recorded');
  await lookAt(page, 'Line by line');
  await page.locator('#entries tbody tr').nth(2).waitFor();
  assert.equal(await page.locator('#entries tbody tr').count(), 3);
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 3 entries check out.').waitFor();
  await page.getByText('For reviewers: test the safeguards').click();
  await page.getByText('This page cannot edit the ledger on the server.').waitFor();
  await page.getByRole('button', { name: 'Test: check a copy with one amount changed' }).click();
  await page.getByText(/In a copy where the amount of entry #1 was changed from RM [\d.,]+ to RM [\d.,]+, entry #1 no longer matches its fingerprint\. The ledger on the server was not touched\./).waitFor();
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 3 entries check out.').waitFor();
  await clean(page, 'ledger page in server mode');
  await snap(page, 'ledger');
  await page.getByRole('button', { name: /Record payout of RM [\d.,]+ to the clinic/ }).click();
  await page.locator('#entries .badge.disbursed').waitFor();
  assert.equal(await page.getByText('All 3 entries check out.').count(), 0, 'a check of three lines is not left standing beside four');
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 4 entries check out.').waitFor();
  await lookAt(page, 'By gift');
  assert.match(flat(await gift.innerText()), / With the clinic \d.+$/, 'the last step now has its date');
  await snap(page, 'ledger-paid-out');
  await look(page, 'gifts', '#h-gifts');
  await lookAt(page, 'Line by line');
  // The donor's page, still open on the other device, follows the payout without a reload.
  await phone.getByText(/^Paid to Klinik Haiwan Contoh/).waitFor({ timeout: POLL });

  // 7. A vet bill goes on file and is checked by someone else, through the same server. RM 90 of its invoice was paid
  //    before: the bill is the RM 160 the clinic is still owed, and the server keeps what was paid (since 1.0.3).
  await page.getByRole('button', { name: 'Add a vet bill' }).click();
  for (const [id, value] of [['animal', 'Comel'], ['need', 'Dental surgery'], ['clinic', 'Klinik Haiwan Contoh Empat'], ['invoice', 'KHE-0099'], ['amount', '250'], ['paid', '90'], ['rescuer', 'Rescuer D']]) await page.locator('#bd-' + id).fill(value);
  await page.locator('#bd-owed').getByText('Still owed to the clinic: RM 160. That is what donors are asked for, and it goes to the clinic.').waitFor();
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  const waiting = page.locator('.verify', { hasText: 'Comel' });
  await waiting.waitFor();
  assert.match(flat(await waiting.innerText()), /RM 160 still owed to the clinic \(invoice RM 250, of which RM 90 is said to be paid already\)\./);
  await waiting.getByLabel('Checked by').fill('Rescuer D');
  for (const box of await waiting.getByRole('checkbox').all()) await box.check();
  await waiting.getByRole('button', { name: 'Verify: open for gifts' }).click();
  await page.locator('#action-error').getByText('Not done. A bill cannot be checked by the rescuer who submitted it.').waitFor(); // the ledger's own rule, answered by the server
  await waiting.getByLabel('Checked by').fill('Officer Lim');
  for (const box of await waiting.getByRole('checkbox').all()) await box.check();
  await waiting.getByRole('button', { name: 'Verify: open for gifts' }).click();
  await page.locator('#entries .badge.bill-verified').waitFor();
  await page.reload();                                               // in server mode the browser keeps no ledger: after a reload the bill is read from the server
  const comel = page.locator('#bills .bill', { hasText: 'Comel' });
  await comel.getByText(/Checked by Officer Lim on /).waitFor();
  assert.match(flat(await comel.innerText()), /RM 90 of the invoice was paid before; this bill is what the clinic was still owed\./, 'what was paid before came back from the server');

  // 7b. A practice bill for a real animal from the starter data. The server knows nothing of the records: the bill's id
  //     says which one it is, so the donor's phone (step 9) can say that the animal is real and the bill is not.
  const angel = page.locator('#animal-0aa2ce4a9');
  await angel.getByRole('button', { name: 'Start a practice bill' }).click();
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  const angelWaits = page.locator('.verify', { hasText: 'Angel' });
  await angelWaits.getByLabel('Checked by').fill('Officer Lim');
  for (const box of await angelWaits.getByRole('checkbox').all()) await box.check();
  await angelWaits.getByRole('button', { name: 'Verify: open for gifts' }).click();
  await page.locator('#bills .bill', { hasText: 'Angel' }).getByText('A real animal, a made-up bill:').waitFor();

  // 8. The limits are the server's. Three tries on one link in a day; the page offers no way to clear them.
  for (const outcome of ['failed', 'failed']) {
    await phone.goto('about:blank'); await phone.goto(link);
    await phone.getByRole('button', { name: /^Give RM / }).waitFor();
    await phone.waitForTimeout(1200);
    await phone.getByRole('button', { name: /^Give RM / }).click();
    await phone.getByRole('button', { name: `Simulate: payment ${outcome}` }).click();
    await phone.getByText('The payment did not go through. Nothing was taken. You can try again.').waitFor();
  }
  await phone.getByRole('button', { name: /^Give RM / }).click();
  await phone.getByText('This link has been used too many times today.').waitFor();
  await phone.getByText('The counters are kept on the server, where a page cannot clear them.').waitFor();
  assert.equal(await phone.getByRole('button', { name: 'Clear the limits in this browser' }).count(), 0);
  await clean(phone, 'blocked by the server');

  // 9. "Not this time" on the donor's device closes the ask on the fundraiser's.
  await page.goto(base);
  await page.locator('#need .pet', { hasText: 'Angel' }).waitFor({ timeout: POLL });   // the page has read the ledger from the server: only then can the dialog offer the new bill
  const second = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  await second.getByRole('button', { name: 'Create appeal' }).click();
  await page.locator('#bill-pick .answer', { hasText: 'Angel' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const link2 = (await page.locator('.linkbox').innerText()).trim();
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await phone.goto('about:blank'); await phone.goto(link2);
  await phone.locator('#record-note').getByText(/^A real animal, a made-up bill\. Angel comes from the starter data PetFinder\.my gave this competition: record 0aa2ce4a9,/).waitFor();
  await phone.getByRole('button', { name: 'Not this time' }).click();
  await phone.getByText('You said “not this time”, and that is on record').waitFor();
  await page.locator('.badge.skipped').waitFor({ timeout: POLL });

  // 9b. The server stores a new link and its answer is lost on the way back. The page does not guess: it says that it
  //     does not know, keeps the link written down, and finds it on the server the next time it is opened. One link, once.
  if (serverHas('1.0.4')) {
    const lose = async (route) => { if (route.request().method() !== 'POST') return route.fallback(); await route.fetch(); await route.abort(); };
    await desk.route(api + '/api/spaces/*/appeals', lose);
    const unlucky = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
    const unluckyRow = '#' + await unlucky.getAttribute('id');
    await unlucky.getByRole('button', { name: 'Create appeal' }).click();
    await page.getByRole('button', { name: 'Create link' }).click();
    await page.locator('#detail').getByText('The server did not answer, so it is not known yet whether this link was made. Nothing is lost: it is looked for the next time this page is opened or links are made.').waitFor();
    assert.equal(await page.getByText('Appeal link ready').count(), 0, 'no link is shown that the page has no answer for');
    await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
    await desk.unroute(api + '/api/spaces/*/appeals', lose);
    await page.reload();
    await page.locator(unluckyRow).getByRole('button', { name: 'See appeal' }).waitFor({ timeout: POLL });
    await page.locator(unluckyRow).getByRole('button', { name: 'See appeal' }).click();
    const found = (await page.locator('.linkbox').innerText()).trim();
    await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
    await phone.goto('about:blank'); await phone.goto(found);
    await phone.getByRole('button', { name: /^Give RM / }).waitFor();        // the link the server stored is the one this page now has
    const twice = await call('POST', `/api/spaces/${mine.id}/appeals`, { key: mine.adminKey, body: { appeals: [{ appealId: 'ap_secondtry01', donorId: unluckyRow.slice(5), billId: 'bill-oyen', ladder: [1000] }] } });
    assert.equal(twice.json?.results?.[0]?.error, 'This donor was already asked in the last 30 days.', 'the server holds one link for this person, and makes no second one: ' + JSON.stringify(twice.json));
  } else skipped.push(`step 9b (a link whose answer was lost is found again): the server is ${serverVersion}, and this needs 1.0.4`);

  // 10. The server stops answering. Pages say so, keep what runs in the browser, and show nothing as recorded.
  await cut(desk); await cut(pocket);
  await phone.goto('about:blank'); await phone.goto(link2);
  await phone.getByRole('heading', { name: 'This page cannot reach the server right now' }).waitFor();
  await phone.getByText('Nothing has been taken from you.').waitFor();
  assert.equal(await phone.getByRole('button', { name: /Give/ }).count(), 0, 'no way to give while nothing can be recorded');
  await snap(phone, 'server-down-donor');
  await page.reload();
  await page.locator('#server-down').getByText('Not connected.').waitFor();
  assert.equal(await page.locator('.badge.ask').count() > 0, true, 'the ranking still works: the model runs in the browser');
  const third = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  await third.getByRole('button', { name: 'Create appeal' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  // No answer is not a "no": the page cannot tell a request that never arrived from one whose answer was lost.
  await page.locator('#detail').getByText('The server did not answer, so it is not known yet whether this link was made.').waitFor();
  assert.equal(await page.getByText('Appeal link ready').count(), 0);
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await snap(page, 'server-down-fundraiser');
  await page.goto(base + 'ledger.html');
  await page.locator('#server-down').getByText('Not connected.').waitFor();
  await page.getByText('The ledger could not be loaded from the server, so nothing is shown here.').waitFor();
  await clean(page, 'ledger page with the server away');

  // 10b. With the server away the visitor may carry on in the browser-only demo. It is offered, not done for them;
  //      it is another ledger, kept in this browser; every page says so; and one click goes back to the server.
  await page.goto(base + 'index.html');
  assert.equal(await page.locator('#without-server').count(), 0, 'nothing switches by itself');
  await page.locator('#server-down').getByRole('button', { name: 'use the browser-only demo for now' }).click();
  await page.locator('#without-server').getByText('Browser-only demo.').waitFor();
  await page.locator('#mode-line').getByText(/^Browser-only mode, chosen on this device until \d\d:\d\d because the server did not answer/).waitFor();
  await page.getByText('This demo keeps its data in your browser only.').waitFor();
  assert.equal(await page.locator('#server-down').count(), 0);
  await lookAt(page, 'Table');
  assert.equal(await page.locator('.badge.ask').count(), 25, 'the demo campaign is there, ranked by the same model');
  const aside = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  await aside.getByRole('button', { name: 'Create appeal' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const asideLink = (await page.locator('.linkbox').innerText()).trim();
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await snap(page, 'without-server');
  const tab = watch(await desk.newPage());                                // the same browser: that is where this ledger is
  await tab.goto(asideLink);
  await tab.getByRole('button', { name: /^Give RM / }).waitFor();
  await tab.waitForTimeout(1200);
  await tab.getByRole('button', { name: /^Give RM / }).click();
  await tab.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await tab.getByText(/^Assigned to .*’s bill/).waitFor();
  await tab.getByText('In this demo the ledger is kept in this browser', { exact: false }).waitFor();
  await clean(tab, 'donor page of the browser-only demo, with a server configured');
  // A link the server signed does not open here, and the page says why and how to get back.
  await tab.goto('about:blank'); await tab.goto(link2);
  await tab.getByText('This browser is set to the browser-only demo, where a link that the server signed does not work.').waitFor();
  await tab.close();
  await page.goto(base + 'ledger.html');
  await page.locator('#without-server').waitFor();
  await lookAt(page, 'Line by line');
  await page.locator('#entries .badge.paid').first().waitFor();
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('second-gift:v1:'))), 'the browser-only demo keeps its own data, apart from the server’s');
  const held = (await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.entries.length;
  await clean(page, 'ledger page of the browser-only demo, with a server configured');

  await mend(desk); await mend(pocket);
  await page.locator('#without-server').getByRole('button', { name: 'Try the server again' }).click();
  await page.locator('#entries .badge.skipped').waitFor();
  assert.equal(await page.locator('#server-down').count(), 0, 'and all is back when the server is');
  assert.equal(await page.locator('#without-server').count(), 0);
  assert.equal((await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.entries.length, held, 'what was done in the browser-only demo never reached the server’s ledger');

  // 11. The connection drops in the middle of a payment, before the bank heard of it: the page claims nothing,
  //     and "Check again" finds the checkout still open.
  await phone.goto('about:blank'); await phone.goto(link2);
  await phone.getByRole('button', { name: /^Give RM / }).waitFor();
  await phone.waitForTimeout(1200);
  await phone.getByRole('button', { name: /^Give RM / }).click();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).waitFor();
  await cut(pocket);
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByText('This page does not know whether your payment was recorded, so it shows it as neither.').waitFor();
  assert.equal(await phone.getByText(/Thank you\./).count(), 0, 'no thank-you without the server’s word');
  await snap(phone, 'no-answer');
  await mend(pocket);
  await phone.getByRole('button', { name: 'Check again' }).click();
  await phone.getByText(/You started this payment at .* and did not finish it/).waitFor();
  // 12. This time the server records the payment but its answer is lost on the way back. Again the page claims
  //     nothing; "Check again" finds the gift on the ledger, once.
  await pocket.route(api + '/api/donor/settle', async (route) => { await route.fetch(); await route.abort(); });
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByText('This page does not know whether your payment was recorded, so it shows it as neither.').waitFor();
  await pocket.unroute(api + '/api/donor/settle');
  await phone.getByRole('button', { name: 'Check again' }).click();
  await phone.getByRole('heading', { name: 'Where your gift is now' }).waitFor();
  await phone.getByText(/^Assigned to .*’s bill/).waitFor();
  entries = (await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.entries;
  assert.equal(entries.filter((e) => e.type === 'paid').length, 2, 'two gifts in all, each recorded once');
  const check = await page.evaluate(async () => { const { ledger, syncLedger } = await import('./js/app.js'); await syncLedger(); return ledger.verify(); });
  assert.equal(check.ok, true, 'the whole chain still checks out in the browser');
  await clean(phone, 'after a lost answer');

  // 12b. A gift log that tells people apart by e-mail address. The address stays in this browser: the server and the link
  //      get a random number for it, the page says so before the link is made, and the answer still finds its person.
  const sent = [], note = (r) => { if (r.url().startsWith(api) && r.method() === 'POST') sent.push(r.postData() ?? ''); };
  page.on('request', note);
  await page.goto(base);
  await page.locator('#upload').setInputFiles({ name: 'by-email.csv', mimeType: 'text/csv', buffer: Buffer.from('email,name,date,amount,consent\naina.test@example.org,Aina Test,2026-05-01,50,yes\nben.test@example.org,Ben Test,2026-04-01,30,yes\n') });
  await page.locator('#use-file').click();
  await lookAt(page, 'Table');
  const aina = page.locator('table.plan tbody tr', { hasText: 'Aina Test' });
  await aina.getByRole('button', { name: 'Create appeal' }).click();
  await page.locator('#what-is-sent').getByText(/^What is sent to the demo’s server: a random number in place of the donor’s ID, which stays in this browser, the name to greet them by \(Aina Test\), their last gift \(RM 50 in May 2026\), the bill, the suggested amounts and which price list applies\./).waitFor();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const link3 = (await page.locator('.linkbox').innerText()).trim();
  assert.ok(sent.some((body) => /"donorId":"d_[a-z0-9]+"/.test(body)), 'the link was asked for under a random number: ' + sent.join(' | ').slice(0, 300));
  assert.ok(!sent.some((body) => /example\.org|@/.test(body)) && !/example\.org|@/.test(Buffer.from(link3.split('#t=')[1].split('.')[0], 'base64url').toString()), 'no e-mail address goes to the server or into the link');
  await clean(page, 'the appeal for somebody known by an e-mail address');
  await phone.goto('about:blank'); await phone.goto(link3);
  await phone.getByText(/^Hello Aina Test\. Thank you for your gift of RM 50 in May 2026\.$/).waitFor();
  await phone.getByRole('button', { name: 'Not this time' }).click();
  await phone.getByText('You said “not this time”, and that is on record').waitFor();
  // The words to send were still on the fundraiser's screen. They go away by themselves, and the request can only be read.
  await page.locator('#ask-closed').getByText('This person said “not this time”.').waitFor({ timeout: POLL });
  assert.equal(await page.locator('#detail').getByRole('button', { name: /^Copy/ }).count(), 0);
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await aina.locator('.badge.skipped').waitFor();
  await page.goto(base + 'ledger.html');
  await page.locator('#entries tbody tr', { hasText: 'Aina' }).first().waitFor({ timeout: POLL });
  assert.equal(await page.getByText(/\bd_[a-z0-9]{6,}/).count(), 0, 'the ledger page names people as the gift log does, not by the number made for the server');

  // 12c. The example is made up and stays on the page: the server hears nothing of it.
  const quiet = watch(await desk.newPage()), heard = [];
  quiet.on('request', (r) => { if (r.url().startsWith(api)) heard.push(r.method() + ' ' + r.url()); });
  await quiet.goto(base + 'give.html#example');
  await quiet.getByText('Hello Aina Example').first().waitFor();
  await quiet.waitForTimeout(1200);
  await quiet.getByRole('button', { name: /^Give RM / }).click();
  await quiet.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await quiet.locator('#receipt-facts').getByText('assigned to the bill').waitFor();
  assert.deepEqual(heard, [], 'the example makes no request to the server');
  await clean(quiet, 'the example, with a server configured');
  await quiet.close();

  // The page that explains the demo says which mode it is in, and what a server does and does not protect.
  await page.goto(base + 'about.html');
  await page.getByText('This page is running in server mode: the ledger is kept in a database on a server').waitFor();
  await page.getByText('What the server protects, and what it does not.').waitFor();
  await clean(page, 'about page in server mode');

  // 13. "Reset the demo" removes the space from the server as well as from the browser.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset the demo' }).click();
  await page.getByText('Your demo space is started with your first action.').waitFor();
  assert.equal((await call('GET', `/api/spaces/${mine.id}/entries`, { key: mine.adminKey })).json.code, 'no_space');
  await phone.goto('about:blank'); await phone.goto(link);
  await phone.getByRole('alert').getByText('This link belongs to a demo space that no longer exists.').waitFor();

  assert.deepEqual(errors, [], 'no script errors on any page');
  const usedAfter = (await call('GET', '/api/health')).json.usedToday;
  console.log(`the pages made ${answered} calls that the server answered; by the server’s own count this run wrote ${usedAfter.writes - usedBefore.writes} database rows and started ${usedAfter.spaces - usedBefore.spaces} demo space(s)`);
  for (const s of skipped) console.log('SKIPPED ' + s);
  console.log(skipped.length ? `e2e (server mode): every step that server ${serverVersion} can take passed; ${skipped.length} skipped` : 'e2e (server mode): all steps passed');
} catch (err) {
  if (errors.length) console.error('Errors the pages reported:\n  ' + errors.join('\n  '));
  if (shots) for (const ctx of browser.contexts()) for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: `${shots}/failed-${ctx.pages().length}-${i}.png`, fullPage: true, animations: 'disabled' }).catch(() => {});
  throw err;
} finally {
  await browser.close();
  site?.close();
  worker?.kill();
  if (state) await rm(state, { recursive: true, force: true }).catch(() => {});
}
