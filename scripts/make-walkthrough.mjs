// Films the product as it runs. A real browser clicks through the real pages, shown inside
// scripts/walkthrough/stage.html with a caption underneath, and ffmpeg joins the pictures into a silent MP4.
// Nothing the product shows is mocked. The stage adds only the address lines (which show where each page really is),
// the caption band, the pointer, the phone outline, the bubble around the message the app wrote, two pictures
// from the notebook, the cost table and a closing card with one of the site's own photographs. One thing happens before the film starts and is not shown:
// a vet bill is put on file through the product's own form. The film shows the second person checking it.
//
// Run:  node scripts/make-walkthrough.mjs <out-dir>        needs Chrome (or CHROME=path) and ffmpeg
//       BASE=https://jiangboyu66.github.io/kaggle-pet/ node scripts/make-walkthrough.mjs <out-dir>
// With BASE the pages are the public demo's own, fetched over the network, after a check that every file there
// is the same as in site/. Without it they are served from site/ on this machine, and the film says so.
// The film follows the mode the pages are in (site/config.js): browser-only, or with the server in server/.
// To film this checkout in server mode against a server on this machine, give the server's address and the port
// this script should serve the pages on (the server must allow that origin):
//       API=http://127.0.0.1:8787 PORT=8080 node scripts/make-walkthrough.mjs <out-dir>
// Makes <out-dir>/walkthrough.mp4, walkthrough.srt and narration.md (each caption with its time).
// STILLS=1 keeps the pictures and skips the film; UNTIL=<scene number> stops early. Both are for checking.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const out = resolve(process.argv[2] ?? 'walkthrough-out');
const HERE = new URL('.', import.meta.url).pathname;
const WORDS_PER_SECOND = 2.25;        // a calm reading pace: each caption stays up at least this long
const LIMIT_SECONDS = 178;           // the competition allows three minutes
const END_CARD_SECONDS = 6;
const W = 1152, H = 648, VIEW_H = 560, ADDRESS_H = 26;
const PUBLIC = process.env.BASE ? new URL(process.env.BASE.replace(/\/?$/, '/')) : null;
const LOCAL_API = PUBLIC ? '' : (process.env.API ?? '').replace(/\/+$/, '');

// ---- a small local server: the product, the stage, and the notebook's pictures -------------------------
const ROOTS = [['/_stage/', join(HERE, 'walkthrough/')], ['/_media/', join(HERE, '../docs/media/')], ['/_font/', join(HERE, '../site/fonts/')], ['/_photo/', join(HERE, '../site/img/photos/')], ['/', join(HERE, '../site/')]];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const [prefix, root] = ROOTS.find(([p]) => path.startsWith(p));
  const rest = path.slice(prefix.length) || 'index.html';
  if (LOCAL_API && path === '/config.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(`export const API_BASE = ${JSON.stringify(LOCAL_API)};\n`);
  try {
    const body = await readFile(join(root, rest));
    res.writeHead(200, { 'content-type': TYPES[extname(rest)] ?? 'text/html' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}/`;
// The product's pages: the public demo, or this machine. The stage and the notebook's pictures are always local files.
const base = PUBLIC ? PUBLIC.href : local;
const stageUrl = (PUBLIC ? PUBLIC.origin + '/' : local) + '_stage/stage.html';

await rm(join(out, 'frames'), { recursive: true, force: true });
await mkdir(join(out, 'frames'), { recursive: true });
const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
// The browser is set up as one in Malaysia would be: day-first dates, Kuala Lumpur time.
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--lang=en-GB'], env: { ...process.env, LANG: 'en_GB.UTF-8', LANGUAGE: 'en_GB', LC_ALL: 'en_GB.UTF-8' },
  ...(PUBLIC && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {}) });
// Reduced motion: the pages' short entrance movement is switched off, so that no picture is taken halfway through it.
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1920 / W, timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB', reducedMotion: 'reduce' });
if (PUBLIC) {
  // The film must show the code in this repository: every file of site/ has to be the same at the public address.
  const walk = async (dir) => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();
  const root = join(HERE, '../site/'), sha = (b) => createHash('sha256').update(b).digest('hex'), different = [];
  const files = await walk(root);
  for (const file of files) {
    const there = await ctx.request.get(PUBLIC.href + relative(root, file).split('\\').join('/') + '?film=' + Date.now());
    if (!there.ok() || sha(await there.body()) !== sha(await readFile(file))) different.push(relative(root, file));
  }
  assert.deepEqual(different, [], `the public demo differs from site/ in these files; publish first (bash scripts/publish-pages.sh) and wait for the new version`);
  console.log(`the public demo at ${PUBLIC.href} serves the same ${files.length} files as site/`);
  // The stage and the pictures are answered from local files, under the public origin, so that the pages inside it are first-party.
  await ctx.route((url) => url.origin === PUBLIC.origin && /^\/_(stage|media|font|photo)\//.test(url.pathname), async (route) => {
    const path = new URL(route.request().url()).pathname, [prefix, dir] = ROOTS.find(([q]) => path.startsWith(q));
    try { await route.fulfill({ status: 200, contentType: TYPES[extname(path)] ?? 'text/html', body: await readFile(join(dir, path.slice(prefix.length))) }); }
    catch { await route.fulfill({ status: 404, body: 'not found' }); }
  });
}
const stage = await ctx.newPage();
const problems = [];
stage.on('pageerror', (e) => problems.push(String(e)));

// ---- pictures, captions and the pointer ------------------------------------------------------------------
const frames = [];                    // { file, dur } in order
const captions = [];                  // { scene, text, from and to (its first picture, and the first one after it), min (seconds) }
let sceneName = '';
const shortAddress = (url, keep) => (url === 'about:blank' ? '' : url.replace(/(#t=).+$/, '$1…').replace(keep ? /^$/ : /^https?:\/\//, ''));
async function shot(dur) {
  // The address lines are read from the pages themselves, each time.
  const moved = await stage.evaluate(([d, p]) => {
    document.querySelector('#desk-addr').textContent = d; document.querySelector('#phone-addr').textContent = p;
    return scrollX + scrollY + document.querySelector('#view').scrollTop + document.querySelector('#view').scrollLeft;
  }, [shortAddress(stage.frame({ name: 'desk' })?.url() ?? '', true), shortAddress(stage.frame({ name: 'phone' })?.url() ?? '', false)]);
  assert.equal(moved, 0, 'the stage itself has not scrolled');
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
// Two frames for the page to draw, then any font it has just asked for (the donor's page fetches its heading font late, on purpose).
const settle = async (view) => { await view.frame().evaluate(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); await document.fonts.ready; }); await stage.waitForTimeout(90); };

// The two windows onto the product. "top" and "bottom" are where each one sits on the stage.
const desk = { frame: () => stage.frame({ name: 'desk' }), loc: stage.frameLocator('#desk'), top: ADDRESS_H, bottom: VIEW_H };
const phone = { frame: () => stage.frame({ name: 'phone' }), loc: stage.frameLocator('#phone'), top: 50, bottom: VIEW_H };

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
  await away();
  if (after) await after();
  await settle(view);
  await shot(rest);
}
/** The browser's own mouse waits on the caption band, outside the pages: otherwise it would open the menu it happens to rest on. */
const away = () => stage.mouse.move(W / 2, H - 20);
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
  assert.ok(rows.length >= 6 && rows[0].length === 4 && rows.some((r) => /^Hosting/.test(r[0])), 'the write-up has its cost table');
  return { title: part.split('\n')[0].replace(/^#+\s*/, ''), head: rows[0], body: rows.slice(2) };
}

// ---- the film --------------------------------------------------------------------------------------------
// Five parts, in the order a judge needs them: the problem and who pays; a new input that changes the decision;
// one simulated payment followed to the clinic; what the tests on real donations showed, with where the model
// loses; cost, limits and where to try it.
let failed = null;
/** Two clicks in quick succession, as an impatient person makes them. */
async function clickTwice(view, locator, { rest = 0.6, after, ...how } = {}) {
  await point(view, locator, { rest: 0.1, ...how });
  for (let i = 0; i < 2; i++) {
    await stage.evaluate(() => { document.body.dataset.ring = '1'; }); await shot(0.12);
    await stage.evaluate(() => { delete document.body.dataset.ring; }); await shot(0.08);
  }
  await locator.dblclick();
  await away();
  if (after) await after();
  await settle(view);
  await shot(rest);
}
try {
  await stage.goto(stageUrl);
  // The closing card carries the product's own mark, read from the stylesheet so that there is one drawing of it.
  const mark = (await readFile(join(HERE, '../site/css/style.css'), 'utf8')).match(/--mark:url\("([^"]+)"\)/)?.[1];
  assert.ok(mark, 'the stylesheet carries the mark');
  await stage.evaluate((src) => { document.querySelector('#end-mark').src = src; }, mark);
  await stage.evaluate(() => document.fonts.ready);
  await stage.evaluate((how) => { document.querySelector('#end-how').textContent = how; },
    PUBLIC ? `This recording was made by a script that clicks through the public demo at the address above, as it was on ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })}.`
      : 'This recording was made by a script that clicks through the real pages, served from a local copy of the files behind the live demo.');
  const cards = desk.loc.locator('.donor-card'), flat = (text) => text.replace(/\s+/g, ' ').trim();

  // Before the film starts, and not shown: a rescuer puts one vet bill on file, through the same form a visitor uses.
  // The film then shows the part that protects donors, a second person checking it.
  await desk.frame().goto(base + 'ledger.html');
  // Which mode are the pages in? Read from the file that decides it. A few captions and one text differ.
  const withServer = await desk.frame().evaluate(async () => (await import('./config.js')).API_BASE !== '');
  console.log(withServer ? 'the pages are in server mode' : 'the pages are in browser-only mode');
  const inMode = withServer ? {
    appeal: 'The server signs her personal link; the app writes a short message. The group sends it itself.',
    checkout: 'The bank is on the server: it signs the outcome with a key this page never sees',
    twice: 'The server counts a repeated confirmation once and refuses a made-up one.',
    ledger: 'Every step is a new line in the server’s ledger. Nothing is edited.',
    hosting: 'Hosting and inference cost nothing: static files, a free-plan server, a model in the browser.',
    foot: 'Static files and one small server, both on free plans. The model is an 18 KB file that runs in the visitor’s browser. No paid API.',
  } : {
    appeal: 'The app writes her appeal: a signed personal link and a short message. The group sends it itself.',
    checkout: 'Sandbox: there is no bank',
    twice: 'The same confirmation delivered twice counts once. A made-up one is refused.',
    ledger: 'Every step is a new line in a ledger that is never edited.',
    hosting: 'Hosting and inference cost nothing: static files, and the model runs in the browser.',
    foot: 'Static files on free hosting. The model is an 18 KB file that runs in the visitor’s browser. No paid API.',
  };
  await desk.loc.getByRole('button', { name: 'Add a vet bill' }).click();
  await desk.loc.getByLabel('Animal’s name').fill('Comel');
  await desk.loc.getByLabel('Kind').selectOption('cat');
  await desk.loc.getByLabel('What the bill is for').fill('Dental surgery and antibiotics');
  await desk.loc.getByLabel(/A sentence or two for donors/).fill('Comel stopped eating because of a broken tooth. She is eating again after the operation.');
  await desk.loc.getByLabel('Clinic').fill('Klinik Haiwan Contoh Empat');
  await desk.loc.getByLabel('Invoice number').fill('KHE-0099');
  await desk.loc.getByLabel('Amount on the invoice (RM)').fill('260');
  await desk.loc.getByLabel('Rescuer or shelter').fill('Rescuer D');
  // No photo is added. A photo somebody uploads stays in their own browser, so a donor on another device sees the drawing; the film shows the same.
  await desk.loc.getByRole('button', { name: 'Put the bill on file' }).click();
  await desk.loc.getByText('The bill is on file.').waitFor();
  await desk.frame().goto(base);
  await cards.first().waitFor();
  assert.equal(await desk.loc.locator('#stat-asked b').innerText(), '25', 'the page opens on the made-up campaign with 25 people to ask');
  await away();
  await settle(desk);
  await place(at.x, at.y);

  scene(1, 'The problem, and who pays');
  await say('The hosts say most rescuers pay vet bills from their own pocket.');
  await point(desk, desk.loc.locator('.demo-banner'), { rest: 0.9, dx: 0.3, margin: 0 });
  await say('Second Gift asks the right past donors to pay one vet bill.');
  await point(desk, desk.loc.getByRole('heading', { name: 'Each gift pays one checked vet bill' }), { rest: 0.5, dx: 0.3, margin: 20 });
  await reveal(desk, desk.loc.locator('#need .pet').first(), { to: 0.5, margin: 20 });
  await point(desk, desk.loc.locator('#need .pet').nth(1), { rest: 0.5, dy: 0.7, margin: 10 });
  await say('A second person checks each bill with the clinic before it can take gifts.');
  await click(desk, desk.loc.getByRole('link', { name: 'All bills' }), { after: () => desk.loc.locator('.verify', { hasText: 'Comel' }).waitFor(), rest: 0.3, margin: 20 });
  const waiting = desk.loc.locator('.verify', { hasText: 'Comel' });
  await reveal(desk, waiting, { margin: 40 });
  for (const box of await waiting.locator('label:has(input[type=checkbox])').all()) await click(desk, box, { rest: 0.12, dx: 0.08 });
  await type(desk, waiting.getByLabel('Checked by'), 'Officer Lim');
  const comelCard = desk.loc.locator('#bills .bill', { hasText: 'Comel' });
  await click(desk, waiting.getByRole('button', { name: 'Verify: open for gifts' }), { after: () => comelCard.getByText(/Checked by Officer Lim on /).waitFor(), rest: 0.4 });
  await say('The money goes to the clinic, never to a person.');
  await point(desk, comelCard.getByText(/Checked by Officer Lim on /), { rest: 0.8, dx: 0.3 });
  await point(desk, desk.loc.locator('.page-head').getByText(/The money is paid to the clinic, never to a person\./), { rest: 1.2, dx: 0.55, dy: 0.8, margin: 30 });

  scene(2, 'A new input changes the decision');
  await click(desk, desk.loc.locator('header.top').getByRole('link', { name: 'Who to ask' }), { after: () => cards.first().waitFor(), rest: 0.2, margin: 20 });
  await say('From a gift log, a small model in the browser orders past donors by what one ask should bring in.');
  await reveal(desk, cards.first(), { to: 0.5, margin: 24 });
  await point(desk, cards.first().getByText('expected per ask'), { rest: 1.3, dx: 0.4, margin: 24 });
  await say('Here is a donor it has never seen: three gifts, the last fourteen months ago.');
  await click(desk, desk.loc.locator('#chip-log'), { rest: 0.35, margin: 60 });       // the first of the four short steps
  await click(desk, desk.loc.getByRole('button', { name: 'Add a donor by hand' }), { rest: 0.4, margin: 30 });
  await type(desk, desk.loc.getByLabel('Name or ID', { exact: true }), 'Sofia T.');
  await point(desk, desk.loc.locator('#dd-rows input[type=date]').last(), { rest: 0.8 });
  await click(desk, desk.loc.getByLabel('Yes', { exact: true }), { rest: 0.35 });      // consent is asked, never assumed
  const mine = desk.loc.locator('.donor-card.marked', { hasText: 'Sofia T.' });
  await click(desk, desk.loc.getByRole('button', { name: 'Save donor' }), { after: () => mine.waitFor(), rest: 0.4 });
  assert.match(await desk.loc.locator('#log-status').innerText(), /^Added Sofia T\. Ranked \d+ of 121: Ask\./, 'a name that ends in a full stop is not given a second one');
  const cardText = flat(await mine.innerText());
  assert.match(cardText, /^Place \d+ Sofia T\. /, 'the new donor has a place on the list to ask: ' + cardText);
  assert.match(cardText, /since the last gift 14 months/, 'fourteen months after the last gift: ' + cardText);
  assert.match(cardText, /Ask for RM 50 for \w+’s bill Create appeal/, 'and is asked for RM 50: ' + cardText);
  const changed = desk.loc.locator('#what-changed');
  assert.match(flat(await changed.locator('#now-asked').innerText()), /^Now asked: 1 Sofia T\. place \d+ of 25$/, 'the page says the new donor is now asked');
  assert.match(flat(await changed.locator('.left-list').innerText()), /^No longer asked: 1 .+ Worth asking, but beyond the number of people you set/, 'and who made room, with the reason');
  await say('She is asked, for fifty ringgit. The page says who left the list, and why.');
  await point(desk, mine.locator('.ask-for'), { rest: 1.1, margin: 40 });
  await reveal(desk, changed, { to: 0.45, margin: 60 });
  await point(desk, changed.locator('#now-asked .person').first(), { rest: 0.8, margin: 40 });
  await point(desk, changed.locator('.left-list .small').first(), { rest: 1.2, dx: 0.35, margin: 40 });
  await say('People who said no, or never said yes, are set aside.');
  const setAside = desk.loc.locator('#leave .why-no_consent');
  assert.match(flat(await setAside.locator('h4').innerText()), /^Said no to being contacted, or never said yes · [1-9]\d*$/, 'the demo file has people who did not agree to be contacted');
  await reveal(desk, setAside, { to: 0.35, margin: 40 });
  await point(desk, setAside.locator('h4'), { rest: 1.1, dx: 0.2, margin: 40 });
  await say('Below them: what the one-line hand rule would do with the same donors.');
  const beside = desk.loc.locator('#rule-compare');
  assert.match(flat(await beside.innerText()), /The rule “largest past gift first” would ask \d+ of the same 25 people\. This list asks .+ instead of the rule’s /, 'the hand rule’s choice is shown next to the app’s, and the two differ');
  await point(desk, beside, { rest: 1.7, dx: 0.4, dy: 0.45, margin: 40 });
  await say('Change how many people you can ask, and it says who is no longer asked.');
  const budget = desk.loc.locator('#budget');
  await click(desk, desk.loc.locator('#chip-people'), { after: () => budget.waitFor(), rest: 0.3, margin: 60 });
  await point(desk, budget, { rest: 0.2, margin: 40 });
  await budget.click();
  await budget.fill('15');           // one change, so the page compares 25 people with 15
  await away();
  await settle(desk); await shot(0.5);
  assert.match(flat(await desk.loc.locator('#so-far').innerText()), /^15 people to ask out of 121, .+ That is 10 fewer than before\.$/, 'the effect is said beside the question');
  await click(desk, desk.loc.getByRole('link', { name: 'See the list' }), { rest: 0.2, margin: 20 });
  assert.match(flat(await changed.innerText()), /from 25 to 15\. No longer asked: 10 /, 'ten people leave the list when 25 asks become 15');
  assert.ok(await mine.getByRole('button', { name: 'Create appeal' }).count(), 'and the new donor is still asked');
  await reveal(desk, changed, { to: 0.45, margin: 60 });
  await point(desk, changed.locator('.left-list .person').nth(2), { rest: 1.2, margin: 40 });

  scene(3, 'A simulated payment, recorded once');
  await say(inMode.appeal);
  await click(desk, mine.getByRole('button', { name: 'Create appeal' }), { rest: 0.4, margin: 40 });
  await click(desk, desk.loc.locator('#bill-pick .answer', { hasText: 'Milo' }), { rest: 0.4, dx: 0.3 });
  await click(desk, desk.loc.getByRole('button', { name: 'Create link' }), { after: () => desk.loc.getByText('Appeal link ready').waitFor(), rest: 0.5 });
  await point(desk, desk.loc.locator('.msgbox'), { rest: 1.4, dx: 0.3 });
  const message = (await desk.loc.locator('.msgbox').innerText()).trim();
  const link = (await desk.loc.locator('.linkbox').innerText()).trim();
  assert.match(message, /^Hello Sofia T\., thank you for your gift of RM 50 in /, 'the message greets the donor by the name on file: ' + message.slice(0, 60));

  await stage.evaluate((m) => { document.querySelector('#bubble').textContent = m; }, message.replace(link, link.replace(/(#t=.{12}).+$/, '$1…')));
  await phone.frame().goto(link);
  await phone.loc.getByRole('heading', { name: /Milo needs help with one vet bill/ }).waitFor();
  await phone.loc.locator('img.hero-photo').evaluate((img) => img.decode());
  await mode('phone');
  await place(at.x = 580, at.y = 330);
  await say('On her phone: one animal, one checked bill, and what is still missing.');
  hold(0.8);
  await point(phone, phone.loc.getByText(/The bill is on file as checked with the clinic/), { rest: 1.2, dx: 0.2, margin: 60 });
  await point(phone, phone.loc.getByText(/to go\./).first(), { rest: 0.8, dx: 0.2, margin: 60 });
  await say('She gives fifty ringgit. Payments are simulated: no money moves.');
  await click(phone, phone.loc.locator('.amounts button').first(), { rest: 0.4, margin: 70 });
  await clickTwice(phone, phone.loc.getByRole('button', { name: 'Give RM 50' }), { after: () => phone.loc.getByText(inMode.checkout).waitFor(), rest: 1.0, margin: 60 });
  await say('Two clicks on pay still make one payment.');
  await clickTwice(phone, phone.loc.getByRole('button', { name: 'Simulate: payment succeeded' }), { after: () => phone.loc.getByText(/Thank you\. Milo is RM [\d.]+ closer\./).waitFor(), rest: 0.9, margin: 60 });
  await say('The receipt shows the provider’s fee and what reaches the bill.');
  const lines = phone.loc.locator('dl.why > div');
  const fee = lines.filter({ hasText: 'Provider fee' }), forBill = lines.filter({ hasText: 'For the bill' });
  assert.match((await fee.innerText()).replace(/\s+/g, ' '), /Provider fee RM 0\.75/, 'the fee on RM 50 by DuitNow QR is RM 0.75');
  assert.match((await forBill.innerText()).replace(/\s+/g, ' '), /For the bill RM 49\.25/, 'and RM 49.25 reaches the bill');
  await point(phone, fee, { rest: 1.0, dx: 0.7, margin: 70 });
  await point(phone, forBill, { rest: 1.4, dx: 0.7, margin: 70 });
  await say(inMode.twice);
  await click(phone, phone.loc.getByText('For reviewers: test the safeguards'), { rest: 0.3, margin: 70 });
  await click(phone, phone.loc.locator('#test-again'), { after: () => phone.loc.getByText(/Delivered the same payment callback again: duplicate\. Ledger entries before (\d+), after \1\./).waitFor(), rest: 1.3, margin: 70 });
  await click(phone, phone.loc.getByRole('button', { name: 'Test: send a made-up confirmation' }), { after: () => phone.loc.getByText(/Refused: .+ Nothing was recorded\./).waitFor(), rest: 1.5, margin: 70 });

  const miloCard = desk.loc.locator('#card-bill-milo');
  await desk.frame().goto(base + 'ledger.html');
  await miloCard.waitFor();
  await mode('desk');
  await place(at.x = 900, at.y = 300);
  await say(inMode.ledger);
  const gift = desk.loc.locator('#gifts .gift').first();
  await reveal(desk, gift, { to: 0.45, margin: 40 });
  assert.match(flat(await gift.innerText()), /^RM 50 Sofia T\. for Milo Promised .+ Paid .+ Assigned .+ With the clinic next$/, 'the gift is a card with its four steps');
  await point(desk, gift.locator('.stages'), { rest: 0.9, dx: 0.6, dy: 0.3, margin: 40 });
  await click(desk, desk.loc.getByRole('button', { name: 'Line by line' }), { after: () => desk.loc.locator('#entries tbody tr').first().waitFor(), rest: 0.5, margin: 60 });
  const steps = await desk.loc.locator('#entries tbody .badge').allInnerTexts();
  assert.equal(steps.filter((t) => t === 'pledged').length, 1, 'four clicks made one pledge: ' + steps.join(', '));
  assert.equal(steps.filter((t) => t === 'paid').length, 1, 'and one payment: ' + steps.join(', '));
  await point(desk, desk.loc.locator('#entries tbody tr').nth(1), { rest: 0.7, dx: 0.22, to: 0.4, margin: 120 });
  await click(desk, desk.loc.getByRole('button', { name: 'Verify the chain' }), { after: () => desk.loc.getByText(/All \d+ entries check out\./).waitFor(), rest: 0.9, margin: 60 });
  await say('The payout goes to the clinic, never above the bill.');
  await reveal(desk, miloCard, { margin: 24, to: 0.6 });
  await click(desk, miloCard.getByRole('button', { name: /Record payout of RM 49\.25 to the clinic/ }), { after: () => desk.loc.locator('#entries .badge', { hasText: 'paid out' }).first().waitFor(), rest: 0.5, margin: 40 });
  await point(desk, miloCard.getByText('paid to the clinic', { exact: true }), { rest: 1.2, margin: 40 });

  scene(4, 'Does the model help?');
  await chart('value_per_1000_asks.png', 'From the Kaggle notebook, section 4. Real donations: 96,367 lapsed donors the model had not seen.');
  await place(at.x = 1010, at.y = 120);
  await say('Does the model help? On ninety-six thousand unseen donors of a US charity, asking the likeliest givers was no better than random.');
  await spot(0.67, 0.15, 1.2);        // random
  await spot(0.655, 0.535, 1.6);      // classifier only
  await say('Our model raised about ten percent more than the best hand rule.');
  await spot(0.86, 0.455, 1.2);       // the best hand rule
  await spot(0.905, 0.685, 1.6);      // ours
  await chart('every_list_size.png', 'From the Kaggle notebook, section 7. Money per 1,000 asks compared with the hand rule, at every list size, with 95% intervals.');
  await place(at.x = 560, at.y = 150);
  await say('On a second charity the model alone lost to that rule at the top of the list, by more than a third.');
  await spot(0.641, 0.715, 2.4);      // model alone, second organisation, where it is furthest behind
  await say('So the app ranks by model and rule together: never clearly behind the rule at any list size,');
  await spot(0.2, 0.43, 1.6);         // together, first organisation
  await spot(0.75, 0.535, 1.6);       // together, second organisation
  await say('and not clearly ahead of it at the top of the second list. One later cut went against it.');
  await spot(0.672, 0.553, 2.2);      // together, top of the second organisation’s list

  scene(5, 'Cost and limits');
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
    document.querySelector('#card-foot').textContent = c.foot;
  }, { ...cost, foot: inMode.foot });
  await mode('card');
  await place(at.x = 1040, at.y = 420);
  await say(inMode.hosting);
  const zero = await stage.locator('#card-table tr.zero td').first().boundingBox();
  await moveTo(zero.x + 120, zero.y + zero.height / 2); hold(0.8);
  await say('The real costs are payment fees and paid messages. In the floor case the project fails.');
  const last = await stage.locator('#card-table tbody tr').last().locator('td').nth(1).boundingBox();
  await moveTo(last.x + last.width / 2, last.y + last.height / 2); hold(0.8);
  await desk.frame().goto(base + 'about.html');
  const limits = desk.loc.getByRole('heading', { name: 'Limits', exact: true });
  await limits.waitFor();
  await limits.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await desk.frame().evaluate(() => scrollBy(0, -24));
  await mode('desk');
  await place(at.x = 940, at.y = 260);
  await say('Limits: American test data, simulated payments, and no Malaysian donor asked yet.');
  closeCaption();
  await mode('end');
  await stage.evaluate(() => { document.querySelector('#cap-scene').textContent = ''; document.querySelector('#cap-text').textContent = 'Second Gift: ask the right past donors, pay a vet bill that someone has checked.'; });
  await shot(END_CARD_SECONDS);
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
