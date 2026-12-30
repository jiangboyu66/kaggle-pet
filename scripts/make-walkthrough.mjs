// Films the product as it runs. A real browser clicks through the real pages, shown inside
// scripts/walkthrough/stage.html with a caption underneath, and ffmpeg joins the pictures into a silent MP4.
// Nothing the product shows is mocked. The stage adds only the address lines (which show where each page really is),
// the caption band, the pointer, the phone outline, the bubble around the message the app wrote, two pictures
// from the notebook, the cost table and a closing card with one of the site's own photographs.
// The film opens on its result: the receipt of the simulated gift, in pictures taken when the film reaches it and
// shown first. Everything after that is in the order it happened.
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
const END_CARD_SECONDS = 5;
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
// The side column is folded to its icons, as its own button does: the film's window is small, and the words need the room.
await ctx.addInitScript(() => { try { localStorage.setItem('second-gift:side', 'small'); } catch { /* the stage itself keeps nothing */ } });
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
/**
 * A picture for the opening of the film, taken now and shown first: the film starts on its result, and this is the
 * moment that result is on the screen. The caption band is set for the picture and put back afterwards.
 */
const opening = [];
const OPENING_SCENE = '1 · The result first';
async function openingShot(text, seconds) {
  const band = ([scene, t]) => { const s = document.querySelector('#cap-scene'), c = document.querySelector('#cap-text'), was = [s.textContent, c.textContent]; s.textContent = scene; c.textContent = t; return was; };
  const was = await stage.evaluate(band, [OPENING_SCENE, text]);
  const file = join(out, 'frames', `o${String(opening.length + 1).padStart(3, '0')}.jpg`);
  await stage.screenshot({ path: file, type: 'jpeg', quality: 90 });
  opening.push({ file, dur: seconds, text });
  await stage.evaluate(band, was);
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
  assert.ok(rows.length >= 6 && rows[0].length === 4 && rows.filter((r) => /^Net, RM/.test(r[0])).length === 2, 'the write-up has its cost table, with what is left by email and by WhatsApp');
  assert.ok(/the server answers about 14,500 requests/.test(part) && /allows 100,000 of each a day/.test(part), 'the write-up carries the load of 1,000 active donors that the film quotes');
  return { title: part.split('\n')[0].replace(/^#+\s*/, ''), head: rows[0], body: rows.slice(2) };
}

// ---- the film --------------------------------------------------------------------------------------------
// Six parts, in the order a judge needs them: the result first (one simulated gift, the fee, what reaches the bill),
// with who has the problem and who pays; a new input that changes the list; one bill, one link and one payment,
// recorded once; what the app's order raised on real donations against the best hand rule, with the intervals;
// cost; limits and where to try it.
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

  await desk.frame().goto(base);
  // Which mode are the pages in? Read from the file that decides it. A few captions and one text differ.
  const withServer = await desk.frame().evaluate(async () => (await import('./config.js')).API_BASE !== '');
  console.log(withServer ? 'the pages are in server mode' : 'the pages are in browser-only mode');
  const inMode = withServer ? {
    appeal: 'The server signs her personal link. The group sends the message itself.',
    checkout: 'The bank is on the server: it signs the outcome with a key this page never sees',
    ledger: 'One pledge, one payment: new lines in the server’s ledger. Nothing is edited.',
    hosting: 'Hosting and inference cost nothing. A thousand active donors a month use a seventh of one day’s free allowance.',
    foot: 'Static files and one small server, both on free plans. The model is an 18 KB file that runs in the visitor’s browser. No paid API. A month in which 1,000 donors open their links is about 14,500 requests to the server; its free plan allows 100,000 a day.',
  } : {
    appeal: 'The app signs her personal link. The group sends the message itself.',
    checkout: 'Sandbox: there is no bank',
    ledger: 'One pledge, one payment: new lines in a ledger that is never edited.',
    hosting: 'Hosting and inference cost nothing: static files, and the model runs in the browser.',
    foot: 'Static files on free hosting. The model is an 18 KB file that runs in the visitor’s browser. No paid API.',
  };
  await cards.first().waitFor();
  assert.equal(await desk.loc.locator('#stat-asked b').innerText(), '25', 'the page opens on the made-up campaign with 25 people to ask');
  await away();
  await settle(desk);
  await place(at.x, at.y);

  // The film's first pictures are taken in part 3, when the receipt is on the screen (see openingShot). What follows
  // them is live: who has the problem, and who pays.
  scene(1, 'The result first');
  await say('The hosts say most rescuers pay vet bills from their own pocket. Second Gift asks the right past donors to pay one.');
  await point(desk, desk.loc.locator('.demo-banner'), { rest: 1.2, dx: 0.3, margin: 0 });
  await point(desk, desk.loc.getByRole('heading', { name: 'Who should you ask again this month?' }), { rest: 0.7, dx: 0.3, margin: 10 });
  await point(desk, desk.loc.locator('#h-pays'), { rest: 1.0, dx: 0.4, dy: 1, margin: 10 });

  scene(2, 'A new input changes the list');
  await say('A small model in the browser orders past donors by what one ask should bring in.');
  await reveal(desk, cards.first(), { to: 0.5, margin: 24 });
  await point(desk, cards.first().getByText('expected per ask'), { rest: 1.1, dx: 0.4, margin: 24 });
  await say('A donor it has never seen: three gifts, the last fourteen months ago.');
  await click(desk, desk.loc.locator('#chip-log'), { rest: 0.3, margin: 60 });       // the first of the four short steps
  await click(desk, desk.loc.getByRole('button', { name: 'Add a donor by hand' }), { rest: 0.35, margin: 30 });
  await type(desk, desk.loc.getByLabel('Name or ID', { exact: true }), 'Sofia T.');
  await point(desk, desk.loc.locator('#dd-rows input[type=date]').last(), { rest: 0.6 });
  await click(desk, desk.loc.getByLabel('Yes', { exact: true }), { rest: 0.3 });      // consent is asked, never assumed
  const mine = desk.loc.locator('.donor-card.marked', { hasText: 'Sofia T.' });
  await click(desk, desk.loc.getByRole('button', { name: 'Save donor' }), { after: () => mine.waitFor(), rest: 0.4 });
  assert.match(await desk.loc.locator('#log-status').innerText(), /^Added Sofia T\. Ranked \d+ of 121: Ask\./, 'a name that ends in a full stop is not given a second one');
  const cardText = flat(await mine.innerText());
  assert.match(cardText, /^Place \d+ Sofia T\. /, 'the new donor has a place on the list to ask: ' + cardText);
  assert.match(cardText, /since the last gift 14 months/, 'fourteen months after the last gift: ' + cardText);
  assert.match(cardText, /Ask for RM 50 for \w+ Create appeal/, 'and is asked for RM 50: ' + cardText);
  const changed = desk.loc.locator('#what-changed');
  assert.match(flat(await changed.locator('#now-asked').innerText()), /^Now asked: 1 Sofia T\. place \d+ of 25$/, 'the page says the new donor is now asked');
  assert.match(flat(await changed.locator('.left-list').innerText()), /^No longer asked: 1 .+ Worth asking, but beyond the number of people you set/, 'and who made room, with the reason');
  await say('She is asked, for fifty ringgit. The page says who left the list, and why.');
  await point(desk, mine.locator('.ask-for'), { rest: 1.0, margin: 40 });
  await reveal(desk, changed, { to: 0.45, margin: 60 });
  await point(desk, changed.locator('#now-asked .person').first(), { rest: 0.7, margin: 40 });
  await point(desk, changed.locator('.left-list .small').first(), { rest: 1.1, dx: 0.35, margin: 40 });
  await say('People who said no, or never said yes, are not asked.');
  const setAside = desk.loc.locator('#leave .why-no_consent');
  assert.match(flat(await setAside.locator('h4').innerText()), /^Said no to being contacted, or never said yes · [1-9]\d*$/, 'the demo file has people who did not agree to be contacted');
  await reveal(desk, setAside, { to: 0.35, margin: 40 });
  await point(desk, setAside.locator('h4'), { rest: 1.0, dx: 0.2, margin: 40 });
  await say('Beside it: what the one-line hand rule would do with the same donors.');
  const beside = desk.loc.locator('#rule-compare');
  assert.match(flat(await beside.innerText()), /The rule “largest past gift first” would ask \d+ of the same 25 people\. This list asks .+ instead of the rule’s /, 'the hand rule’s choice is shown next to the app’s, and the two differ');
  await point(desk, beside, { rest: 1.5, dx: 0.4, dy: 0.45, margin: 40 });

  scene(3, 'One bill, one link, one payment');
  await say(inMode.appeal);
  await click(desk, mine.getByRole('button', { name: 'Create appeal' }), { rest: 0.4, margin: 40 });
  await click(desk, desk.loc.locator('#bill-pick .answer', { hasText: 'Milo' }), { rest: 0.4, dx: 0.3 });
  await click(desk, desk.loc.getByRole('button', { name: 'Create link' }), { after: () => desk.loc.getByText('Appeal link ready').waitFor(), rest: 0.4 });
  assert.match(flat(await desk.loc.locator('#ask-words').innerText()), /^Suggested amount: RM 50\. Anything a donor gives above the bill is held for .+’s next checked bill, and their page says so before they pay\.$/, 'the page says what is asked and where anything above the bill goes');
  await point(desk, desk.loc.locator('#ask-words'), { rest: 0.9, dx: 0.3 });
  await point(desk, desk.loc.locator('.msgbox'), { rest: 1.2, dx: 0.3 });
  const message = (await desk.loc.locator('.msgbox').innerText()).trim();
  const link = (await desk.loc.locator('.linkbox').innerText()).trim();
  assert.match(message, /^Hello Sofia T\., thank you for your gift of RM 50 in /, 'the message greets the donor by the name on file: ' + message.slice(0, 60));

  await stage.evaluate((m) => { document.querySelector('#bubble').textContent = m; }, message.replace(link, link.replace(/(#t=.{12}).+$/, '$1…')));
  await phone.frame().goto(link);
  await phone.loc.getByRole('heading', { name: /Milo needs help with one vet bill/ }).waitFor();
  await phone.loc.locator('img.hero-photo').evaluate((img) => img.decode());
  await mode('phone');
  await place(at.x = 580, at.y = 330);
  await say('On her phone: one bill, checked with the clinic by a second person, and what is still owed.');
  hold(0.6);
  await point(phone, phone.loc.getByText(/The bill is on file as checked with the clinic/), { rest: 1.1, dx: 0.2, margin: 60 });
  await point(phone, phone.loc.getByText(/to go\./).first(), { rest: 0.8, dx: 0.2, margin: 60 });
  await say('She gives fifty ringgit. Payments are simulated, and two clicks on pay still make one payment.');
  await click(phone, phone.loc.locator('.amounts button').first(), { rest: 0.4, margin: 70 });
  await clickTwice(phone, phone.loc.getByRole('button', { name: 'Give RM 50' }), { after: () => phone.loc.getByText(inMode.checkout).waitFor(), rest: 0.9, margin: 60 });
  await clickTwice(phone, phone.loc.getByRole('button', { name: 'Simulate: payment succeeded' }), { after: () => phone.loc.getByText(/Thank you\. Milo is RM [\d.]+ closer\./).waitFor(), rest: 0.8, margin: 60 });
  await say('The receipt: the provider’s fee, and what reaches the bill.');
  const lines = phone.loc.locator('dl.why > div');
  const fee = lines.filter({ hasText: 'Provider fee' }), forBill = lines.filter({ hasText: 'For the bill' });
  assert.match((await fee.innerText()).replace(/\s+/g, ' '), /Provider fee RM 0\.75/, 'the fee on RM 50 by DuitNow QR is RM 0.75');
  assert.match((await forBill.innerText()).replace(/\s+/g, ' '), /For the bill RM 49\.25/, 'and RM 49.25 reaches the bill');
  // These two pictures are also the film's first: the same receipt, with the words that open the film.
  const RESULT = 'Simulated payment: a past donor gives RM 50 to one checked vet bill. The provider keeps 75 sen; RM 49.25 reaches the bill.';
  await point(phone, fee, { rest: 0.9, dx: 0.7, margin: 70 });
  await openingShot(RESULT, 4.8);
  await point(phone, forBill, { rest: 1.2, dx: 0.7, margin: 70 });
  await openingShot(RESULT, 5.5);

  const miloCard = desk.loc.locator('#card-bill-milo');
  await desk.frame().goto(base + 'ledger.html');
  await miloCard.waitFor();
  await mode('desk');
  await place(at.x = 900, at.y = 300);
  await say(inMode.ledger);
  const gift = desk.loc.locator('#gifts .gift').first();
  await reveal(desk, gift, { to: 0.45, margin: 40 });
  assert.match(flat(await gift.innerText()), /^RM 50 Sofia T\. for Milo Promised .+ Paid .+ Assigned .+ With the clinic next$/, 'the gift is a card with its four steps');
  await point(desk, gift.locator('.stages'), { rest: 0.8, dx: 0.6, dy: 0.3, margin: 40 });
  await click(desk, desk.loc.getByRole('button', { name: 'Line by line' }), { after: () => desk.loc.locator('#entries tbody tr').first().waitFor(), rest: 0.4, margin: 60 });
  const steps = await desk.loc.locator('#entries tbody .badge').allInnerTexts();
  assert.equal(steps.filter((t) => t === 'pledged').length, 1, 'four clicks made one pledge: ' + steps.join(', '));
  assert.equal(steps.filter((t) => t === 'paid').length, 1, 'and one payment: ' + steps.join(', '));
  await point(desk, desk.loc.locator('#entries tbody tr').nth(1), { rest: 0.8, dx: 0.22, to: 0.4, margin: 120 });
  await say('The payout goes to the clinic, never to a person or above the bill.');
  await reveal(desk, miloCard, { margin: 24, to: 0.6 });
  await click(desk, miloCard.getByRole('button', { name: /Record payout of RM 49\.25 to the clinic/ }), { after: () => desk.loc.locator('#entries .badge', { hasText: 'paid out' }).first().waitFor(), rest: 0.5, margin: 40 });
  await point(desk, miloCard.getByText('paid to the clinic', { exact: true }), { rest: 1.1, margin: 40 });

  // The numbers in these captions are read from the model file the pages use, so the film cannot say other ones.
  scene(4, 'More than a simple rule?');
  const v = JSON.parse(await readFile(join(HERE, '../site/model/model.json'), 'utf8')).validation;
  const whole = (x) => String(Math.round(Math.abs(x)));
  const fifth = (name) => v.blend.tests.find((t) => t.test.startsWith(name) && t.share === 0.2);
  const first = fifth('KDD').blend_minus_rule, second = fifth('Karlan-List').blend_minus_rule, alone = fifth('Karlan-List').model_minus_rule;
  assert.ok(first.lo > 0 && second.lo < 0 && second.hi > 0 && alone.hi < 0, 'the app’s order is clearly ahead on the first charity, not clearly on the second, and the model alone is behind there');
  await chart('second_organisation.png', 'From the notebook, section 7. Real donations: US dollars per 1,000 asks compared with the best hand rule, with 95% intervals.');
  await place(at.x = 1010, at.y = 120);
  await say('Does this order raise more than a simple rule? Real giving, same budget: ask the top fifth.');
  await spot(0.2, 0.83, 1.0);         // the hand rule, the line at zero
  await spot(0.281, 0.905, 1.2);      // top 20%
  await say(`On 96,367 unseen donors of one US charity, the app’s order raised ${whole(first.dollars)} dollars more per 1,000 asks than the best hand rule. Interval: ${whole(first.lo)} to ${whole(first.hi)}.`);
  await spot(0.289, 0.626, 2.4);      // together, first organisation, top 20% (the pointer rests beside the dot)
  await say(`On a second charity: ${whole(second.dollars)} more, but the interval runs from minus ${whole(second.lo)} to plus ${whole(second.hi)}. Not clearly ahead.`);
  await spot(0.771, 0.345, 2.4);      // together, second organisation, top 20%
  await say(`The model alone lost there, by ${whole(alone.dollars)} dollars. So the app ranks by model and rule together, a choice made after seeing both files.`);
  await spot(0.748, 0.482, 2.2);      // the model alone, second organisation, top 20%
  await spot(0.771, 0.345, 1.0);

  scene(5, 'Cost');
  const cost = await costTable();
  await stage.evaluate((c) => {
    const cell = (tag, text) => { const el = document.createElement(tag); el.textContent = text; return el; };
    const row = (cells, tag) => { const tr = document.createElement('tr'); for (const c of cells) tr.append(cell(tag, c)); return tr; };
    const table = document.querySelector('#card-table'); table.replaceChildren();
    const head = document.createElement('thead'); head.append(row(c.head, 'th'));
    const body = document.createElement('tbody');
    for (const r of c.body) { const tr = row(r, 'td'); if (/^Net, RM/.test(r[0])) tr.className = 'key'; body.append(tr); }
    table.append(head, body);
    document.querySelector('#card-src').textContent = 'From the write-up. Scenarios, not results. Where each number comes from: docs/unit-economics.md.';
    document.querySelector('#card-title').textContent = c.title;
    document.querySelector('#card-foot').textContent = c.foot;
  }, { ...cost, foot: inMode.foot });
  await mode('card');
  await place(at.x = 1040, at.y = 420);
  const cellOf = async (row, column) => stage.locator('#card-table tr.key').nth(row).locator('td').nth(column).boundingBox();
  const onto = async (box, rest) => { await moveTo(box.x + box.width - 14, box.y + box.height * 0.62); hold(rest); };   // just under the figure, which stands at the right of its cell
  await say('Cost, per 1,000 past donors with 200 asked once. These are scenarios, not results.');
  await onto(await stage.locator('#card-table thead th').nth(2).boundingBox(), 0.8);
  await say('Mid case: 106 ringgit left after fees. Sent by WhatsApp, 36, and a loss if some would have given anyway. At the floor the project fails.');
  await onto(await cellOf(0, 2), 1.6);
  await onto(await cellOf(1, 2), 1.6);
  await onto(await cellOf(1, 1), 1.4);
  await say(inMode.hosting);
  const foot = await stage.locator('#card-foot').boundingBox();
  await moveTo(foot.x + foot.width / 2, foot.y + foot.height / 2); hold(0.8);

  scene(6, 'Limits');
  await desk.frame().goto(base + 'about.html');
  const limits = desk.loc.getByRole('heading', { name: 'Limits', exact: true });
  await limits.waitFor();
  await limits.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await desk.frame().evaluate(() => scrollBy(0, -64));     // clear of the bar that stays at the top
  await mode('desk');
  await place(at.x = 940, at.y = 260);
  await say('Limits: American letters from 1997 and 2005, simulated payments, no Malaysian donor asked yet. And no file shows what the ask itself caused.');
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
// The pictures of the result, taken when the film reached it, are shown first.
if (opening.length) {
  frames.unshift(...opening.map(({ file, dur }) => ({ file, dur })));
  for (const c of captions) { c.from += opening.length; c.to += opening.length; }
  const texts = [...new Set(opening.map((o) => o.text))];
  captions.unshift(...texts.map((text) => ({ scene: OPENING_SCENE, text, from: opening.findIndex((o) => o.text === text), to: opening.findLastIndex((o) => o.text === text) + 1, min: 0, closed: true })));
}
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
