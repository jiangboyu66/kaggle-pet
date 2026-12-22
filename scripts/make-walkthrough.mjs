// Films the product as it runs. A real browser clicks through the real pages in site/, shown inside
// scripts/walkthrough/stage.html with a caption underneath, and ffmpeg joins the pictures into a silent MP4.
// Nothing the product shows is mocked. The stage adds only the caption band, the pointer, the phone outline,
// the bubble around the message the app wrote, two pictures from the notebook, the cost table and a closing card.
//
// Run:  node scripts/make-walkthrough.mjs <out-dir>        needs Chrome (or CHROME=path) and ffmpeg
// Makes <out-dir>/walkthrough.mp4, walkthrough.srt and narration.md (each caption with its time).
// STILLS=1 keeps the pictures and skips the film; UNTIL=<scene number> stops early. Both are for checking.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const out = resolve(process.argv[2] ?? 'walkthrough-out');
const HERE = new URL('.', import.meta.url).pathname;
const WORDS_PER_SECOND = 2.15;        // a calm reading pace: each caption stays up at least this long
const LIMIT_SECONDS = 178;           // the competition allows three minutes
const W = 1152, H = 648, VIEW_H = 560;

// ---- a small local server: the product, the stage, and the notebook's pictures -------------------------
const ROOTS = [['/_stage/', join(HERE, 'walkthrough/')], ['/_media/', join(HERE, '../docs/media/')], ['/', join(HERE, '../site/')]];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const [prefix, root] = ROOTS.find(([p]) => path.startsWith(p));
  const rest = path.slice(prefix.length) || 'index.html';
  try {
    const body = await readFile(join(root, rest));
    res.writeHead(200, { 'content-type': TYPES[extname(rest)] ?? 'text/html' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

await rm(join(out, 'frames'), { recursive: true, force: true });
await mkdir(join(out, 'frames'), { recursive: true });
const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1920 / W, timezoneId: 'Asia/Kuala_Lumpur' });
const stage = await ctx.newPage();
const problems = [];
stage.on('pageerror', (e) => problems.push(String(e)));

// ---- pictures, captions and the pointer ------------------------------------------------------------------
const frames = [];                    // { file, dur } in order
const captions = [];                  // { scene, text, from and to (its first picture, and the first one after it), min (seconds) }
let sceneName = '';
async function shot(dur) {
  const file = join(out, 'frames', `f${String(frames.length + 1).padStart(5, '0')}.jpg`);
  await stage.screenshot({ path: file, type: 'jpeg', quality: 90 });
  frames.push({ file, dur });
}
const hold = (seconds) => { frames.at(-1).dur += seconds; };
const words = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
function closeCaption() {
  const c = captions.at(-1);
  if (!c || c.closed) return;
  const spent = frames.slice(c.from).reduce((s, f) => s + f.dur, 0);
  if (spent < c.min) hold(c.min - spent);
  c.to = frames.length;
  c.closed = true;
}
async function say(text) {
  closeCaption();
  await stage.evaluate(([scene, t]) => { document.querySelector('#cap-scene').textContent = scene; document.querySelector('#cap-text').textContent = t; }, [sceneName, text]);
  captions.push({ scene: sceneName, text, from: frames.length, min: Math.max(1.6, words(text) / WORDS_PER_SECOND) });
  await shot(0.3);
}
const until = Number(process.env.UNTIL ?? 99);
class Stop extends Error {}
function scene(number, title) { closeCaption(); if (number > until) throw new Stop(); sceneName = `${number} · ${title}`; }

const mode = (m) => stage.evaluate((m) => { document.body.dataset.mode = m; }, m);
let at = { x: 980, y: 300 };
const place = (x, y) => stage.evaluate(([x, y]) => {
  document.querySelector('#cursor').style.transform = `translate(${x - 4}px, ${y - 2}px)`;
  document.querySelector('#ring').style.transform = `translate(${x + 3}px, ${y + 3}px)`;
}, [x, y]);
const ease = (t) => t * t * (3 - 2 * t);
async function moveTo(x, y) {
  const far = Math.hypot(x - at.x, y - at.y);
  if (far < 3) return;
  const steps = far > 400 ? 7 : 5;
  for (let i = 1; i <= steps; i++) { await place(at.x + (x - at.x) * ease(i / steps), at.y + (y - at.y) * ease(i / steps)); await shot(0.05); }
  at = { x, y };
}
const settle = async (view) => { await view.frame().evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await stage.waitForTimeout(90); };

// The two windows onto the product. "top" and "bottom" are where each one sits on the stage.
const desk = { frame: () => stage.frame({ name: 'desk' }), loc: stage.frameLocator('#desk'), top: 0, bottom: VIEW_H };
const phone = { frame: () => stage.frame({ name: 'phone' }), loc: stage.frameLocator('#phone'), top: 28, bottom: VIEW_H };

/** Brings an element into the comfortable middle of its window, scrolling as a person would, and returns where it is. */
async function reveal(view, locator, { margin = 84, to = 0.5 } = {}) {
  await locator.waitFor();
  let box = await locator.boundingBox();
  const lo = view.top + margin, hi = view.bottom - margin;
  if (box.y >= lo && box.y + box.height <= hi) return box;
  if (await locator.evaluate((el) => Boolean(el.closest('dialog[open]')))) {            // a dialog scrolls by itself
    await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settle(view); await shot(0.15);
    return locator.boundingBox();
  }
  const move = (box.y + Math.min(box.height, hi - lo) / 2) - (lo + (hi - lo) * to);
  const frame = view.frame(), start = await frame.evaluate(() => scrollY);
  for (let i = 1; i <= 6; i++) { await frame.evaluate((y) => scrollTo(0, y), start + move * ease(i / 6)); await shot(0.06); }
  return locator.boundingBox();
}
async function scrollBy(view, dy, { steps = 8, each = 0.07 } = {}) {
  const frame = view.frame(), start = await frame.evaluate(() => scrollY);
  for (let i = 1; i <= steps; i++) { await frame.evaluate((y) => scrollTo(0, y), start + dy * ease(i / steps)); await shot(each); }
}
async function point(view, locator, { rest = 0.5, dx = 0.5, dy = 0.5, ...how } = {}) {
  const box = await reveal(view, locator, how);
  await moveTo(box.x + box.width * dx, box.y + box.height * dy);
  hold(rest);
  return box;
}
async function click(view, locator, { rest = 0.6, after, ...how } = {}) {
  await point(view, locator, { rest: 0.1, ...how });
  await stage.evaluate(() => { document.body.dataset.ring = '1'; }); await shot(0.14);
  await stage.evaluate(() => { delete document.body.dataset.ring; });
  await locator.click();
  if (after) await after();
  await settle(view);
  await shot(rest);
}
async function type(view, locator, text) {
  const box = await reveal(view, locator);
  await moveTo(box.x + Math.min(box.width - 16, 70), box.y + box.height / 2);
  await locator.click();
  const parts = Math.max(2, Math.min(5, Math.ceil(text.length / 16)));
  for (let i = 1; i <= parts; i++) { await locator.fill(text.slice(0, Math.round(text.length * i / parts))); await shot(0.13); }
}
/** Points at a place on a picture, given as fractions of its width and height. */
async function spot(fx, fy, rest = 0.9) {
  const box = await stage.locator('#chart').boundingBox();
  await moveTo(box.x + box.width * fx, box.y + box.height * fy);
  hold(rest);
}
async function chart(file, source) {
  await stage.evaluate(([src, text]) => new Promise((done) => {
    const img = document.querySelector('#chart');
    img.onload = done; img.src = src; document.querySelector('#chart-src').textContent = text;
  }), ['/_media/' + file, source]);
  await mode('chart');
}

// The cost table is read from the write-up, so the film cannot show other numbers than the text does.
async function costTable() {
  const writeup = await readFile(join(HERE, '../docs/writeup.md'), 'utf8');
  const part = writeup.slice(writeup.indexOf('## Cost and funds'));
  const rows = part.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  assert.ok(rows.length >= 6 && rows[0].length === 4, 'the write-up has its cost table');
  return { title: part.split('\n')[0].replace(/^#+\s*/, ''), head: rows[0], body: rows.slice(2) };
}

// ---- the film --------------------------------------------------------------------------------------------
let failed = null;
try {
  await stage.goto(base + '_stage/stage.html');
  // Before the first picture: the demo gift log is loaded, as a fundraiser finds the page in daily use.
  await desk.frame().goto(base);
  await desk.loc.getByRole('button', { name: 'Load demo donor file' }).click();
  await desk.loc.locator('tbody tr').first().waitFor();
  await desk.frame().evaluate(() => scrollTo(0, 0));
  await place(at.x, at.y);
  const rows = desk.loc.locator('table.plan tbody tr');

  scene(1, 'The problem');
  await say('The hosts say most rescuers pay vet bills from their own pocket.');
  await say('Every rescue group has people who gave once and were never asked again.');
  await reveal(desk, rows.nth(3), { to: 0.62 });
  await say('Second Gift picks which past donors to ask, and how much.');
  await point(desk, rows.first().locator('.badge').first(), { rest: 0.9 });
  await point(desk, rows.nth(1).locator('.badge').first(), { rest: 0.6 });
  await say('They pay for one checked vet bill. The money goes to the clinic.');
  await click(desk, desk.loc.getByRole('link', { name: 'Bills and ledger' }), { after: () => desk.loc.locator('#bills .card').first().waitFor(), margin: 20 });
  await point(desk, desk.loc.locator('#bills .card').first().locator('strong, h3, b').first(), { rest: 0.8 });

  scene(2, 'A bill is added and checked');
  await say('A rescuer adds a vet bill: animal, clinic, invoice number, amount.');
  await click(desk, desk.loc.getByRole('button', { name: 'Add a vet bill' }), { rest: 0.4, margin: 20 });
  await type(desk, desk.loc.getByLabel('Animal’s name'), 'Comel');
  await desk.loc.getByLabel('Kind').selectOption('cat');
  await type(desk, desk.loc.getByLabel('What the bill is for'), 'Dental surgery and antibiotics');
  await type(desk, desk.loc.getByLabel(/A sentence or two for donors/), 'Comel stopped eating because of a broken tooth. She is eating again after the operation.');
  await type(desk, desk.loc.getByLabel('Clinic'), 'Klinik Haiwan Contoh Empat');
  await type(desk, desk.loc.getByLabel('Invoice number'), 'KHE-0099');
  await type(desk, desk.loc.getByLabel('Amount on the invoice (RM)'), '260');
  await type(desk, desk.loc.getByLabel('Rescuer or shelter'), 'Rescuer D');
  // A drawn picture stands in for a photo: the public demo shows no real animal.
  const drawn = await desk.frame().evaluate(() => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 420;
    const g = c.getContext('2d'); g.fillStyle = '#f3dcc0'; g.fillRect(0, 0, 640, 420);
    g.font = '230px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🐈', 320, 235);
    return c.toDataURL('image/png').split(',')[1];
  });
  await desk.loc.locator('#bd-photo').setInputFiles({ name: 'comel.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') });
  await click(desk, desk.loc.getByRole('button', { name: 'Put the bill on file' }), { after: () => desk.loc.getByText('The bill is on file.').waitFor(), rest: 0.5 });
  await say('It takes no gifts until a second person has checked the invoice with the clinic.');
  const waiting = desk.loc.locator('.verify', { hasText: 'Comel' });
  await reveal(desk, waiting, { margin: 40 });
  for (const box of await waiting.getByRole('checkbox').all()) await click(desk, box, { rest: 0.15 });
  await type(desk, waiting.getByLabel('Checked by'), 'Officer Lim');
  await click(desk, waiting.getByRole('button', { name: 'Verify: open for gifts' }), { after: () => desk.loc.locator('#bills .card', { hasText: 'Comel' }).getByText(/checked by Officer Lim on /).waitFor(), rest: 0.4 });
  await say('Now the bill is open, and it shows who checked it.');
  await point(desk, desk.loc.locator('#bills .card', { hasText: 'Comel' }).getByText(/checked by Officer Lim on /), { rest: 0.9, dx: 0.3 });

  scene(3, 'Who to ask');
  await say('The fundraiser loads the group’s gift log: donor, date, amount.');
  await click(desk, desk.loc.getByRole('link', { name: 'Who to ask' }), { after: () => rows.first().waitFor(), rest: 0.2, margin: 20 });
  await point(desk, desk.loc.getByRole('button', { name: 'Load demo donor file' }), { rest: 0.9, margin: 30 });
  await say('A small model in the browser orders past donors by what one ask should bring in.');
  await reveal(desk, rows.nth(2), { to: 0.6 });
  await point(desk, desk.loc.locator('table.plan thead th', { hasText: /Expected/ }).first(), { rest: 1.2, margin: 30 });
  await say('Here is a donor it has never seen: three gifts, the last fourteen months ago.');
  await click(desk, desk.loc.getByRole('button', { name: 'Add a donor by hand' }), { rest: 0.4, margin: 30 });
  await type(desk, desk.loc.getByLabel('Name or ID'), 'Sofia T.');
  await point(desk, desk.loc.locator('#dd-rows input[type=date]').last(), { rest: 1.3 });
  const mine = desk.loc.locator('table.plan tbody tr', { hasText: 'Sofia T.' });
  await click(desk, desk.loc.getByRole('button', { name: 'Save donor' }), { after: () => mine.waitFor(), rest: 0.5 });
  const rowText = (await mine.innerText()).replace(/\s+/g, ' ');
  assert.match(rowText, /Ask/, 'the new donor is on the list to ask: ' + rowText);
  assert.match(rowText, /RM 50\b/, 'and is asked for RM 50: ' + rowText);
  assert.match(rowText, /14 mo ago/, 'fourteen months after the last gift: ' + rowText);
  await say('Ask, for fifty ringgit, by DuitNow QR.');
  await point(desk, mine.locator('.badge.ask'), { rest: 0.7 });
  await click(desk, mine.getByRole('button', { name: 'Sofia T.' }), { rest: 0.6 });
  const cheapest = desk.loc.locator('#detail p', { hasText: 'Cheapest way to pay' });
  assert.match(await cheapest.innerText(), /Cheapest way to pay RM 50: DuitNow QR/, 'the app sends this gift by DuitNow QR');
  await point(desk, cheapest, { rest: 2.0, dx: 0.25, dy: 0.75 });
  await click(desk, desk.loc.locator('#detail-dialog').getByRole('button', { name: 'Close' }), { rest: 0.2 });
  await say('Recent givers and people who opted out are set aside.');
  await point(desk, rows.locator('.badge.too_recent').first(), { rest: 1.0 });
  if (await rows.locator('.badge.opted_out').count()) await point(desk, rows.locator('.badge.opted_out').first(), { rest: 0.9 });

  scene(4, 'The appeal');
  await say('The app writes the appeal: a signed personal link and a short message.');
  await click(desk, mine.getByRole('button', { name: 'Create appeal' }), { rest: 0.5 });
  const comel = await desk.loc.locator('#bill-pick option', { hasText: 'Comel' }).getAttribute('value');
  await point(desk, desk.loc.locator('#bill-pick'), { rest: 0.3 });
  await desk.loc.locator('#bill-pick').selectOption(comel);
  await shot(0.7);
  await click(desk, desk.loc.getByRole('button', { name: 'Create link' }), { after: () => desk.loc.getByText('Appeal link ready').waitFor(), rest: 0.6 });
  await say('The group sends it with its own tool. The app sends nothing.');
  await point(desk, desk.loc.locator('.msgbox'), { rest: 1.6, dx: 0.3 });
  const message = (await desk.loc.locator('.msgbox').innerText()).trim();
  const link = (await desk.loc.locator('.linkbox').innerText()).trim();

  scene(5, 'The donor');
  await stage.evaluate((m) => { document.querySelector('#bubble').textContent = m; }, message.replace(link, link.slice(0, 44) + '…'));
  await phone.frame().goto(link);
  await phone.loc.getByRole('heading', { name: /Comel needs help with one vet bill/ }).waitFor();
  await mode('phone');
  await place(at.x = 580, at.y = 330);
  await say('On a phone, the donor sees one animal, one checked bill, and what is still missing.');
  hold(1.2);
  await point(phone, phone.loc.getByText(/The bill was checked with the clinic by Officer Lim on /), { rest: 1.4, dx: 0.2, margin: 60 });
  await point(phone, phone.loc.getByText(/to go\./).first(), { rest: 0.9, dx: 0.2, margin: 60 });
  await say('They pick an amount and pay. It is a sandbox: no real money moves.');
  await click(phone, phone.loc.locator('.amounts button').first(), { rest: 0.5, margin: 70 });
  await click(phone, phone.loc.getByRole('button', { name: 'Give RM 50' }), { after: () => phone.loc.getByText('Sandbox: there is no bank').waitFor(), rest: 1.5, margin: 60 });
  await click(phone, phone.loc.getByRole('button', { name: 'Simulate: payment succeeded' }), { after: () => phone.loc.getByText(/Thank you\. Comel is RM [\d.]+ closer\./).waitFor(), rest: 1.0, margin: 60 });
  await say('The receipt follows the gift, and there is a card to keep.');
  await point(phone, phone.loc.getByText('Assigned to Comel’s bill'), { rest: 1.6, dx: 0.2, margin: 70 });
  await point(phone, phone.loc.getByRole('img', { name: 'Thank-you card for Comel' }), { rest: 1.8, dx: 0.8, dy: 0.85, margin: 40 });

  scene(6, 'The ledger');
  await desk.frame().goto(base + 'ledger.html');
  const card = desk.loc.locator('#bills .card', { hasText: 'Comel' });
  await card.waitFor();
  await mode('desk');
  await place(at.x = 900, at.y = 300);
  await say('Every step is a new line in a ledger that is never edited.');
  await reveal(desk, desk.loc.locator('#entries tbody tr').first(), { to: 0.55 });
  hold(0.8);
  await click(desk, desk.loc.getByRole('button', { name: 'Verify the chain' }), { after: () => desk.loc.getByText(/All \d+ entries check out\./).waitFor(), rest: 1.2 });
  await say('The payout goes to the clinic, never to a person, never above the bill.');
  await reveal(desk, card, { margin: 40 });
  await click(desk, card.getByRole('button', { name: /Record payout of RM [\d.,]+ to the clinic/ }), { after: () => desk.loc.locator('#entries .badge', { hasText: 'paid out' }).first().waitFor(), rest: 0.6 });
  await point(desk, card.getByText('paid to the clinic', { exact: true }), { rest: 1.4 });

  scene(7, 'Does the model help?');
  await chart('value_per_1000_asks.png', 'From the Kaggle notebook, section 4. Real donations: 96,367 lapsed donors the model had not seen.');
  await place(at.x = 1010, at.y = 120);
  await say('Does the model help? We tested on real donations.');
  await say('Ninety-six thousand lapsed donors of a US charity, unseen in training.');
  await say('Asking the likeliest givers was no better than random. Our model beat the best hand rule by about ten percent.');
  await spot(0.655, 0.535, 1.3);      // classifier only
  await spot(0.67, 0.15, 1.2);        // random
  await spot(0.86, 0.455, 1.6);       // the best hand rule
  await spot(0.905, 0.685, 2.2);      // ours

  scene(8, 'A second charity');
  await chart('second_organisation.png', 'From the Kaggle notebook, section 7. Money per 1,000 asks compared with the hand rule, with 95% intervals.');
  await place(at.x = 560, at.y = 150);
  await say('On a second charity the model alone raised more than a third less than a one-line rule.');
  await spot(0.655, 0.68, 2.6);       // model alone, top 10%, second organisation
  await say('So the app ranks by model and rule together: ahead of the rule in six of eight comparisons, behind in none.');
  await spot(0.678, 0.305, 1.6);      // together, second organisation
  await spot(0.196, 0.61, 1.8);       // together, first organisation
  await say('One later cut went against it. The write-up shows it.');

  scene(9, 'Cost and limits');
  const cost = await costTable();
  await stage.evaluate((c) => {
    const cell = (tag, text) => { const el = document.createElement(tag); el.textContent = text; return el; };
    const row = (cells, tag) => { const tr = document.createElement('tr'); for (const c of cells) tr.append(cell(tag, c)); return tr; };
    const table = document.querySelector('#card-table'); table.replaceChildren();
    const head = document.createElement('thead'); head.append(row(c.head, 'th'));
    const body = document.createElement('tbody');
    for (const r of c.body) { const tr = row(r, 'td'); if (/^Hosting/.test(r[0])) tr.className = 'zero'; body.append(tr); }
    table.append(head, body);
    document.querySelector('#card-src').textContent = 'From the write-up. Where each number comes from: docs/unit-economics.md.';
    document.querySelector('#card-title').textContent = c.title;
    document.querySelector('#card-foot').textContent = 'Static files on free hosting. The model is 42 numbers and runs in the visitor’s browser. No paid API.';
  }, cost);
  await mode('card');
  await place(at.x = 1040, at.y = 420);
  await say('Hosting and inference cost nothing: static files and a forty-two-number model.');
  const zero = await stage.locator('#card-table tr.zero td').first().boundingBox();
  await moveTo(zero.x + 120, zero.y + zero.height / 2); hold(1.0);
  await say('The real costs are payment fees and paid messages.');
  const last = await stage.locator('#card-table tbody tr').last().locator('td').first().boundingBox();
  await moveTo(last.x + 150, last.y + last.height / 2); hold(1.0);
  await desk.frame().goto(base + 'about.html');
  const limits = desk.loc.getByRole('heading', { name: 'Limits' });
  await limits.waitFor();
  await limits.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await desk.frame().evaluate(() => scrollBy(0, -24));
  await mode('desk');
  await place(at.x = 940, at.y = 260);
  await say('Limits: American test data, simulated payments, and no Malaysian donor asked yet.');
  closeCaption();
  await mode('end');
  await stage.evaluate(() => { document.querySelector('#cap-scene').textContent = ''; document.querySelector('#cap-text').textContent = 'Second Gift: ask the right past donors, pay a vet bill that someone has checked.'; });
  await shot(3.5);
} catch (err) {
  if (!(err instanceof Stop)) { failed = err; await stage.screenshot({ path: join(out, 'failed.png') }).catch(() => {}); }
} finally {
  closeCaption();
  await browser.close();
  server.close();
}
if (failed) throw failed;
assert.deepEqual(problems, [], 'no script errors on the stage');

// ---- times, subtitles, and the film --------------------------------------------------------------------
const startOf = []; let t = 0;
for (const f of frames) { startOf.push(t); t += f.dur; }
const total = t;
const stamp = (s, sep = ',') => { const ms = Math.round(s * 1000); const p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`; };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const timed = captions.map((c) => ({ ...c, start: startOf[c.from], end: startOf[c.to] ?? total }));
await writeFile(join(out, 'walkthrough.srt'), timed.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n'));
const spoken = timed.reduce((s, c) => s + words(c.text), 0);
await writeFile(join(out, 'narration.md'), ['| Time | Scene | Words to say |', '|---|---|---|', ...timed.map((c) => `| ${clock(c.start)}–${clock(c.end)} | ${c.scene} | ${c.text} |`), '', `${spoken} words, ${clock(total)} in all.`, ''].join('\n'));
console.log(`${frames.length} pictures, ${captions.length} captions, ${spoken} words, ${total.toFixed(1)} seconds`);
for (const name of [...new Set(timed.map((c) => c.scene))]) { const mine = timed.filter((c) => c.scene === name); console.log(`  ${clock(mine[0].start)}  ${name}`); }
if (process.env.STILLS) {                 // which picture closes each caption, for looking at them
  console.log(timed.map((c) => c.to).join(' '));
  process.exit(0);
}
assert.ok(total <= LIMIT_SECONDS, `the film is ${total.toFixed(1)} seconds, over the ${LIMIT_SECONDS} allowed`);
const list = frames.map((f) => `file '${f.file}'\nduration ${f.dur.toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1).file}'\n`;
await writeFile(join(out, 'frames.txt'), list);
const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(out, 'frames.txt'), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
  '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '48k', '-shortest', '-movflags', '+faststart',
  join(out, 'walkthrough.mp4')], { stdio: 'inherit' });
assert.equal(made.status, 0, 'ffmpeg made the film');
if (!process.env.KEEP) await rm(join(out, 'frames'), { recursive: true, force: true });
console.log('wrote ' + join(out, 'walkthrough.mp4'));
