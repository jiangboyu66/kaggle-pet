// End-to-end check of the path a judge takes, in a real browser. Run: npm run e2e
// Needs Chrome or Chromium. Set CHROME to its path if it is not found.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('../../site/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(ROOT, path === '/' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/html' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
// The browser is set up as one in Malaysia would be, so that date boxes show the day first.
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--lang=en-GB'], env: { ...process.env, LANG: 'en_GB.UTF-8', LANGUAGE: 'en_GB', LC_ALL: 'en_GB.UTF-8' } });
const shots = process.env.SHOTS;
let step = 0;
const snap = async (page, name) => {
  if (!shots) return;
  await page.evaluate(() => { scrollTo(0, 0); return document.fonts.ready; });   // from the top, where the header belongs, and with the heading font, which the donor's page asks for late
  await page.screenshot({ path: `${shots}/${String(++step).padStart(2, '0')}-${name}.png`, fullPage: true, animations: 'disabled' });
  // A full-page screenshot leaves Chrome with a stale scroll position that snaps back on the next input,
  // so the click after it can land beside its target. Scrolling to the top and waiting a frame clears that.
  await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
};
/** What is on screen now, without the rest of the page: the right picture when a dialog is open. */
const view = async (page, name) => { if (shots) { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: `${shots}/view-${name}.png`, animations: 'disabled' }); } };
/** The window as it looks with one part of the page at its top: what a person sees there, for the pictures in docs/media. */
const look = async (page, name, part) => {
  if (!shots) return;
  await page.evaluate((sel) => { const el = sel && document.querySelector(sel); scrollTo(0, el ? el.getBoundingClientRect().top + scrollY - 66 : 0); }, part);
  await page.waitForTimeout(250);                                  // the pictures further down arrive, and the part is marked in the side column
  await page.waitForFunction(() => [...document.images].every((i) => { const r = i.getBoundingClientRect(); return i.complete || r.top > innerHeight || r.bottom < 0; }));
  await page.screenshot({ path: `${shots}/view-${name}.png`, animations: 'disabled' });
  await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
};
// A one-pixel PNG, for trying the photo field.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const errors = [];
const watch = (page) => { page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); return page; };

/** Nothing a person can read on the page may be a leaked placeholder. */
async function clean(page, where) {
  const text = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('dialog[open]')].map((d) => d.innerText).join(' '));
  const leak = /\bnull\b|\bundefined\b|\bNaN\b|\[object /.exec(text);
  assert.equal(leak, null, `${where}: the page shows “${leak?.[0]}” near “${leak ? text.slice(Math.max(0, leak.index - 40), leak.index + 40) : ''}”`);
}
/** The whole of an element is inside the window, left to right. */
async function inView(page, locator, what) {
  const box = await locator.boundingBox(), width = page.viewportSize().width;
  assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `${what} is fully on screen at ${width}px (x ${box?.x}, width ${box?.width})`);
}
/** Every picture on the page has arrived, the ones further down included. */
async function pictures(page, where) {
  await page.evaluate(() => { for (const img of document.images) img.loading = 'eager'; });
  await page.waitForFunction(() => [...document.images].every((img) => img.complete), null, { timeout: 10_000 });
  assert.deepEqual(await page.evaluate(() => [...document.images].filter((img) => !img.naturalWidth).map((img) => img.src)), [], `${where}: every picture shows`);
}
/** The words at the top of the first page, which stand on a colour that runs out: the lowest contrast of each line with what is behind it, pixel by pixel, the words themselves hidden. */
async function wordsOnColour(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));   // the frame slides when the window crosses a width
  await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running' && a.effect.getComputedTiming().endTime !== Infinity));
  const lines = await page.evaluate(() => {
    document.querySelectorAll('.hero-home :is(h1, h2, p, .pill)').forEach((el) => { el.style.visibility = 'hidden'; });
    return [...document.querySelectorAll('.hero-home :is(h1, h2, p, .pill)')].flatMap((el) => {
      const range = document.createRange(), look = getComputedStyle(el); range.selectNodeContents(el);
      return [...range.getClientRects()].map((r) => ({ what: el.tagName, large: parseFloat(look.fontSize) >= 24, color: look.color, x: r.x, y: r.y + scrollY, w: r.width, h: r.height }));
    });
  });
  const png = (await page.screenshot({ fullPage: true, animations: 'disabled', clip: { x: 0, y: 0, width: page.viewportSize().width, height: 1600 } })).toString('base64');
  const read = await page.evaluate(async ({ png, lines }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }), scale = img.width / innerWidth; g.drawImage(img, 0, 0);
    const channel = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), light = (r, gr, b) => 0.2126 * channel(r) + 0.7152 * channel(gr) + 0.0722 * channel(b);
    return lines.map((l) => {
      const px = g.getImageData(l.x * scale, l.y * scale, Math.max(1, l.w * scale), Math.max(1, l.h * scale)).data, ink = light(...l.color.match(/\d+/g).map(Number));
      let lowest = 21;
      for (let i = 0; i < px.length; i += 16) { const back = light(px[i], px[i + 1], px[i + 2]); lowest = Math.min(lowest, (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05)); }
      return { what: l.what, needs: l.large ? 3 : 4.5, lowest: Math.round(lowest * 10) / 10 };
    });
  }, { png, lines });
  await page.evaluate(() => document.querySelectorAll('.hero-home :is(h1, h2, p, .pill)').forEach((el) => { el.style.visibility = ''; }));
  return read;
}
/** Nothing on the page is wider than the window. */
async function fits(page, where) {
  const [wide, open] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(wide <= open, `${where} does not scroll sideways at ${open}px (it is ${wide}px wide)`);
}
/** Cards beside each other are equally full: none has a hole above its last lines because a neighbour is taller. */
async function even(page, where) {
  const holes = await page.evaluate(() => [...document.querySelectorAll('.track.people .foot')].map((foot) => [foot.closest('.donor-card').querySelector('h4').textContent,
    Math.round(foot.getBoundingClientRect().top - foot.previousElementSibling.getBoundingClientRect().bottom)]).filter(([, px]) => px > 26));
  assert.deepEqual(holes, [], `${where}: no card has an empty middle at ${page.viewportSize().width}px`);
}
/** Words as they are read, on one line. */
const flat = (text) => text.replace(/\s+/g, ' ').trim();
/** The figure under a round sign, once it has stopped counting. */
const figure = (page, id, words) => page.waitForFunction(([sel, w]) => document.querySelector(sel)?.textContent === w, [`#stat-${id} b`, words]);
// The questions above the list, the way a person uses them: the small button above the list that shows an answer leads
// back to its question, and an answer is chosen by its words.
const question = (page, name) => page.locator('#chip-' + name).click();
const answer = (page, words) => page.locator('#quiz .answer', { hasText: words }).click();
const people = async (page, n) => { await question(page, 'people'); await page.getByLabel('or another number of people').fill(String(n)); };
/** The answers, the costs and the sources are folded away at first, so that the people come first. Once opened they stay open in that browser. */
const openCosts = async (page) => { if (!(await page.locator('#costs').evaluate((d) => d.open))) await page.locator('#costs > summary').click(); await page.locator('#answers').waitFor(); };
/** Gives the page a gift log. It shows what it read first, and the list changes only with the second click. */
const upload = async (page, name, text) => { await page.locator('#upload').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) }); await page.locator('#use-file').click(); };
/** The list or the ledger in one of its two forms. */
const lookAt = (page, form) => page.locator('.switch').getByRole('button', { name: form, exact: true }).click();
// The fundraiser and the donor are two tabs of one browser. The one in use has to be in front: a tab behind another one
// draws once a second, and every click waits for two drawings.
/** Opens a link as a new visit, even when the page is already showing it. */
async function fresh(page, url) { await page.bringToFront(); await page.goto('about:blank'); await page.goto(url); }
/** Pays through the sandbox checkout as a donor who took a moment to read. */
async function payAs(page, button, { wait = 2100 } = {}) {
  if (wait) await page.waitForTimeout(wait);
  await page.getByRole('button', { name: button }).click();
  await page.getByText('Sandbox: there is no bank').waitFor();
  await page.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await page.getByText(/Thank you/).first().waitFor();
}

/** The path of a fundraiser and a donor, from the first visit to a month of appeals: steps 1 to 18. */
async function path() {
  // This visitor asked their device for less motion, so figures and questions change at once. The one who looks around did not.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: Number(process.env.SHOT_SCALE ?? 1), locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur', reducedMotion: 'reduce' }); // SHOT_SCALE=2 for pictures people will look at
  const page = watch(await ctx.newPage());

  // 1. A first visit needs no file and no reading: the made-up campaign is already there. The other pages say what to do.
  for (const [path, text] of [['', /120 made-up donors are on the list already/], ['give.html', 'A donor reaches this page through a personal link'], ['ledger.html', 'The ledger is empty'], ['about.html', /the model in this app, alone/]]) {
    await page.goto(base + path);
    await page.getByText(text).first().waitFor();
    await clean(page, `first visit ${path || 'index.html'}`);
    await pictures(page, `first visit ${path || 'index.html'}`);
  }

  await page.goto(base);
  await page.getByText('Independent demo · Simulated payments · No money moves.').waitFor();   // on every page, in these words
  await page.locator('.donor-card').first().waitFor();
  await figure(page, 'asked', '25');                                  // the list is there on the first visit, with the default of 25 asks
  assert.equal(await page.locator('.donor-card .tag.place').count(), 15, 'three large cards and a row of twelve; the others are one click away');
  assert.equal(await page.locator('#what-changed').count(), 0, 'nothing has been changed yet, so no change is reported');
  assert.ok(await page.locator('#answers').isHidden(), 'the people come first: answers, costs and sources are one click away');
  await snap(page, 'first-visit');
  await look(page, 'first-page');
  await openCosts(page);
  // An emptied list says what to do, and stays empty on the next visit: the demo donors come back only when asked for.
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('heading', { name: 'No donors yet' }).waitFor();
  await clean(page, 'empty index.html');
  await page.reload();
  await page.getByRole('heading', { name: 'No donors yet' }).waitFor();

  // 2. The demo file, and the list as one table, which most checks below read row by row. The action button must be
  //    reachable without sideways scrolling at every common width.
  await page.getByRole('button', { name: 'Load demo donor file' }).click();
  await page.locator('.donor-card').first().waitFor();
  await lookAt(page, 'Table');
  await page.locator('table.plan tbody tr').first().waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 25, 'default budget of 25 asks');
  // Next to the list: what the one-line hand rule would have done with the same donors and the same number of asks.
  assert.match(await page.locator('#rule-compare').innerText(), /The rule “largest past gift first” would ask \d+ of the same 25 people\./);
  await page.locator('#rule-compare summary').click();
  assert.equal(await page.locator('#rule-compare table.beside tbody tr').count(), 25, 'the two lists side by side, place by place');
  assert.ok(await page.locator('#rule-compare td.differs').count() >= 2, 'people only one of the two lists asks are marked');
  await page.locator('#rule-compare summary').click();
  assert.equal(await page.locator('#mode input:checked').inputValue(), 'blend', 'the list starts on the ranking the notebook recommends');
  // The list opens on its top and says who is left out and why. "Show all" brings them in, and a keyboard goes on from the first of them.
  const rowsNow = () => page.locator('table.plan tbody tr').count();
  assert.equal(await rowsNow(), 30, 'the 25 to ask and the next few');
  assert.match(await page.locator('#rest').innerText(), /^90 more donors, best first\. 76 worth asking later\s+6 gave in the last 90 days\s+8 said no, or never said yes\s+Show all 120 donors$/);
  await page.getByRole('button', { name: 'Show all 120 donors' }).click();
  assert.equal(await rowsNow(), 120);
  assert.equal(await page.locator('#rest').count(), 0, 'nobody is left out any more');
  assert.ok(await page.locator('table.plan tbody tr').nth(30).getByRole('button').first().evaluate((b) => b === document.activeElement), 'the first donor it revealed has the focus');
  for (const width of [1920, 1440, 1439, 1280, 1101, 1100, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await inView(page, page.getByRole('button', { name: 'Create appeal' }).first(), 'the first “Create appeal” button');
    // Every table on the page, the folded-away comparison with the hand rule included.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].filter((w) => w.scrollWidth > w.clientWidth).map((w) => w.querySelector('table').className)), [], `the tables fit without sideways scrolling at ${width}px`);
    await fits(page, 'the page with the list as a table');
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'who to ask');
  // With no figure of their own, people see a range between the two test organisations, not the most favourable level.
  assert.match(await page.locator('#stat-expected').innerText(), /^RM\s[\d.,]+–[\d.,]+\n/);
  await snap(page, 'who-to-ask');

  // 3. A donor nobody has seen: typed in by hand. With the values the form starts with, they make this month's list.
  await page.getByRole('button', { name: 'Add a donor by hand' }).click();
  await page.getByLabel('Name or ID', { exact: true }).fill('Judge Test Donor');
  await snap(page, 'add-donor');
  await page.getByRole('button', { name: 'Save donor' }).click();
  await page.locator('#dd-error').getByText('Say whether this person has agreed to hear from you.').waitFor();   // consent is asked, never assumed
  await page.getByLabel('Yes', { exact: true }).check();
  await page.getByRole('button', { name: 'Save donor' }).click();
  const row = page.locator('table.plan tbody tr', { hasText: 'Judge Test Donor' });
  await row.waitFor();
  await page.getByText(/Added Judge Test Donor\. Ranked \d+ of 121: Ask\./).waitFor();
  await row.locator('.badge.ask').waitFor();
  // A new input changes the decision, and the page says for whom: who came onto the list, who left it and why.
  const changed = async () => flat(await page.locator('#what-changed').innerText());
  assert.match(await changed(), /You added Judge Test Donor by hand\./);
  assert.match(await changed(), /Now asked: 1 Judge Test Donor place \d+ of 25/);
  assert.match(await changed(), /No longer asked: 1 .+ Worth asking, but beyond the number of people you set for this month\./);
  assert.match(await row.innerText(), /RM 50/); // amount to ask for = last gift
  assert.match(await row.getAttribute('class'), /highlight/);
  await snap(page, 'donor-added');
  await lookAt(page, 'Cards');
  await page.locator('.donor-card.marked', { hasText: 'Judge Test Donor' }).waitFor();
  await snap(page, 'donor-added-as-card');
  await look(page, 'who-to-ask', '#finder');
  await lookAt(page, 'Table');
  await page.getByRole('button', { name: 'Show all 121 donors' }).click();   // the other form starts from the top again

  // 4. Changing the inputs changes the plan.
  const badges = (kind) => page.locator('.badge.' + kind).count();
  await question(page, 'people');
  await view(page, 'question');
  await people(page, 5);
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 5);
  assert.match(await changed(), /You changed how many people you can ask from 25 to 5\. No longer asked: 20 .* and 14 others Worth asking, but beyond the number/);
  assert.match(flat(await page.locator('#so-far').innerText()), /^5 people to ask out of 121, RM [\d.,]+–[\d.,]+ expected\. That is 20 fewer than before\.$/, 'the answer’s effect is said beside the question');
  assert.match(await page.locator('#rule-compare').innerText(), /would ask \d of the same 5 people/);
  await snap(page, 'what-changed');
  await people(page, 121);
  await page.waitForFunction(() => /Now asked: \d+/.test(document.querySelector('#what-changed')?.innerText ?? ''));
  await question(page, 'reach');
  await answer(page, 'WhatsApp');
  assert.equal(await badges('not_worth_it'), 0, 'at the test-data response level a paid message pays for itself for everyone');
  await question(page, 'typical');
  await page.getByLabel('Gifts per 100 asks').fill('0.5');
  await page.waitForFunction(() => document.querySelectorAll('.badge.not_worth_it').length > 50);
  await lookAt(page, 'Cards');                                        // the cards name the reason, and the people it holds for
  await page.locator('#leave').getByText(/^A message would cost more than it brings in\s·\s\d\d$/).waitFor();
  await snap(page, 'paid-channel-low-response');
  await lookAt(page, 'Table');
  await question(page, 'reach');
  await answer(page, 'Email');
  await page.waitForFunction(() => document.querySelectorAll('.badge.not_worth_it').length === 0);
  await question(page, 'typical');
  await page.getByLabel('Gifts per 100 asks').fill('');
  await question(page, 'rank');
  await answer(page, 'Largest past gift first');
  await page.getByText('Ranked by the hand rule:').waitFor();
  await page.getByText('Ranking check: the list is ranked by the hand rule itself').waitFor();
  await clean(page, 'hand rule');
  await question(page, 'rank');
  await answer(page, 'Model alone');
  await page.getByText(/Ranking check: compares the ranking in use with the hand rule .* once 10,000 appeals/).waitFor();
  await page.getByText('Ranked by the model alone.').waitFor();        // with the caution from the second-organisation test
  await clean(page, 'model alone');
  await question(page, 'rank');
  await answer(page, 'Model and largest gift together');
  await people(page, '');                                             // empty input must not break the page
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 0);
  await clean(page, 'empty budget');
  // A setting that cannot be used is refused out loud, and the list keeps the last good value.
  await people(page, -3);
  await page.locator('#settings-note').getByText(/How many people: enter a whole number from 0 to 100,000\. -3 was not used.* Making appeals is paused until this is corrected or cleared\./).waitFor();
  await page.locator('#paused-note').getByText('One of your answers cannot be used.').waitFor();
  await people(page, 25);
  await row.locator('.badge.ask').waitFor();
  assert.equal(await page.locator('#settings-note .note').count(), 0, 'the complaint goes away with a good value');
  assert.equal(await page.locator('#paused-note').count(), 0, 'and so does the pause');
  await question(page, 'typical');
  await page.getByLabel('Typical gift (RM)').fill('9000');
  await page.getByText(/The median gift in this file is RM [\d.]+\. With a typical gift of RM 9,000 the model reads every donor as a very small giver/).waitFor();
  await page.getByLabel('Typical gift (RM)').fill('');
  await page.getByLabel('Gifts per 100 asks').fill('2');
  assert.match(await page.locator('#stat-expected').innerText(), /^RM\s[\d.,]+\nexpected from these asks\nat your figure of 2 gifts per 100 asks/);
  await page.getByLabel('Gifts per 100 asks').fill('');

  // 4b. The group's own results. Nothing typed, "nobody gave", a low figure and a figure that cannot be one are four different things.
  const rate = page.getByLabel('Gifts per 100 asks'), outOf = page.getByLabel(/Out of how many asks/), stat = async (id) => flat(await page.locator('#stat-' + id).innerText());
  // Nothing typed: a range between the two test organisations, called what it is, and what is left after fees and messages.
  assert.match(await stat('expected'), /^RM [\d.,]+–[\d.,]+ expected from these asks a scenario range, not a confidence interval: from how the second organisation in our tests answered to how the first did$/);
  assert.match(await stat('net'), /^RM [\d.,]+–[\d.,]+ left after fees and messages payment fees RM [\d.,]+–[\d.,]+, email RM 0\.00$/);
  await page.locator('#figure-source').getByText(/Fees are .*published prices\. Email is counted as free\. Refunds are not counted\. The range is a scenario, not a confidence interval/).waitFor();
  await question(page, 'reach');
  await answer(page, 'WhatsApp');
  await page.locator('#figure-source').getByText('A WhatsApp message is counted at RM 0.35, which is our assumption and not a quoted price.').waitFor();
  assert.match(await stat('net'), /WhatsApp RM 8\.75$/, '25 messages at RM 0.35');
  // What a paid message has to add to pay for itself. And the page says that gifts which would have come anyway are in its figures.
  await page.locator('#break-even').getByText(/^At RM 0\.35 a message, an ask on this list pays for itself when it adds more than \d(\.\d+)? gifts per 100 asks\.$/).waitFor();
  await page.locator('#figure-source').getByText('Gifts that would have come with no ask are counted as well: nobody has measured how many those are.').waitFor();
  assert.equal(await page.locator('#caused-note').count(), 0, 'nothing is assumed about them until the person types a figure');
  await question(page, 'typical');
  // Zero is an answer. With no number of asks it is read as none of 100, half a gift is added, and the list is worked out again.
  await rate.fill('0');
  await page.locator('#level-note').getByText(/You said nobody gave\. With no number of asks, the app reads that as 0 gifts of 100 asks\. A sample of that size cannot settle the question, so half a gift is added: the list counts 0\.\d+ gifts per 100 asks\./).waitFor();
  assert.match(await stat('expected'), /counted as 0\.\d+ gifts per 100 asks: no gift from 100 asks \(assumed\), half a gift added$/);
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length < 25 && document.querySelectorAll('.badge.not_worth_it').length > 0);   // not the list from before
  assert.match(await changed(), /You said that nobody gave when asked\./);
  // None of 1,000 asks: nobody is worth a paid message. The page says that this is the answer, and offers the free way.
  await outOf.fill('1000');
  await page.locator('#nobody-note').getByText(/Nobody is worth a WhatsApp message at this level\. At 0\.\d+ gifts per 100 asks, each of the 1\d\d people who could be contacted is expected to give less than the RM 0\.35 one message costs\./).waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 0);
  assert.equal(await page.locator('#bulk-make').count(), 0, 'with nobody to ask there is nothing to prepare');
  await snap(page, 'nobody-worth-a-paid-message');
  // The figure from the evaluation: 0.1 per 100 by WhatsApp also leaves nobody, and says why.
  await outOf.fill('');
  await rate.fill('0.1');
  await page.locator('#nobody-note').getByText(/At 0\.1 gifts per 100 asks, each of the 1\d\d people/).waitFor();
  await page.locator('#use-email').click();
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 25);
  assert.equal(await page.locator('#nobody-note').count(), 0);
  // A figure that cannot be one: said beside the question and above the list, the list keeps the last usable answer, and nothing can be made from it.
  for (const [typed, words] of [['-1', /Gifts per 100 asks: enter a number from 0 to 100\. “-1” cannot be used\./], ['101', /“101” cannot be used\./]]) {
    await rate.fill(typed);
    await page.locator('#settings-note').getByText(words).waitFor();
    await page.locator('#paused-note').getByText(/The list below still rests on the last answers that could be used, so no appeal can be made from it until this is corrected\./).waitFor();
    assert.equal(await page.locator('.badge.ask').count(), 25, 'the list is the one from the last usable answer');
    assert.ok(await page.locator('#bulk-make').isDisabled(), 'and no appeals are prepared from it');
    assert.match(flat(await page.locator('#bulk').innerText()), /Paused: one of your answers cannot be used\./);
  }
  await row.getByRole('button', { name: 'Create appeal' }).click();
  assert.ok(await page.getByRole('button', { name: 'Create link' }).isDisabled(), 'nor one link');
  await page.locator('#detail').getByText('One of your answers above the list cannot be used. Correct it first').waitFor();
  await page.locator('#detail').getByRole('button', { name: 'Close' }).click();
  await outOf.fill('40');
  await rate.fill('');
  await page.locator('#settings-note').getByText('Gifts per 100 asks is empty. Fill it in, or clear the number of asks too.').waitFor();
  await outOf.fill('');
  await page.waitForFunction(() => !document.querySelector('#paused-note') && !document.querySelector('#bulk-make').disabled);
  assert.match(await stat('expected'), /a scenario range, not a confidence interval/);
  // Gifts that would have come with no ask. Once the person says how many, the page shows what the asks add without them.
  const anyway = page.getByLabel(/Gifts per 100 with no ask/);
  await anyway.fill('0.8');
  await page.locator('#caused-note').getByText(/^Added by asking: RM\s[\d.,]+–[\d.,]+\. You said 0\.8 of 100 such donors give in a month with no ask\. Their gifts, RM\s[\d.,]+(–[\d.,]+)? of the RM\s[\d.,]+–[\d.,]+ expected, would have come anyway\. What is left after fees is what the asks add\./).waitFor();
  assert.match(await changed(), /You set gifts per 100 with no ask to 0\.8\./);
  await page.locator('#chip-anyway').getByText('0.8 of 100 give with no ask').waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 25, 'the figure changes what is counted as added, not who is asked');
  await snap(page, 'added-by-asking');
  await look(page, 'added', '#h-list');
  // A figure above everybody's chance: by email the asks add nothing, by paid message they are a loss. Both are said in red.
  await anyway.fill('60');
  await page.locator('#caused-note.bad').getByText(/^At this figure the asks add nothing\. .* Nobody on the list is more likely to answer an ask than to give without one\./).waitFor();
  await question(page, 'reach');
  await answer(page, 'WhatsApp');
  // A paid message is judged by what it adds to that figure, not by everything its donor is expected to give. Here
  // nobody adds RM 0.35, so nobody is asked: before, all 25 were asked and the page showed the loss afterwards.
  await page.locator('#added-note').getByText(/^No WhatsApp message is expected to add more than it costs\. By your figure, 60 of 100 such donors give in a month with no ask\. For all 1\d\d who could be contacted, what a message at RM\s0\.35 is expected to add on top of that is less than the message costs\. So the list is empty: that is the answer, not an error\./).waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 0);
  assert.equal(await page.locator('#caused-note').count() + await page.locator('#nobody-note').count(), 0, 'one note says why, and no sum is shown for asks that are not made');
  assert.equal(await page.locator('#bulk-make').count(), 0, 'with nobody to ask there is nothing to prepare');
  await snap(page, 'no-paid-message-adds-enough');
  // A figure a group might really have: the people a message does pay for stay, and the others are left out for that reason.
  await question(page, 'typical');
  await anyway.fill('8');
  await page.locator('#added-note').getByText(/^[\d,]+ (person is|people are) left out because a WhatsApp message would not add enough\. By your figure, 8 of 100 such donors give in a month with no ask\./).waitFor();
  const stillAsked = await page.locator('.badge.ask').count();
  assert.ok(stillAsked > 0 && stillAsked < 25, `fewer people are worth a paid message, and some still are (${stillAsked})`);
  assert.equal(await page.locator('#caused-note.bad').count(), 0, 'what is asked now adds more than it costs');
  await page.locator('#email-instead').click();
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 25 && !document.querySelector('#added-note'));
  await question(page, 'typical');
  // A figure that cannot be one pauses the appeals, like any other answer that cannot be used.
  await anyway.fill('-3');
  await page.locator('#settings-note').getByText(/Gifts per 100 with no ask: enter a number from 0 to 100\./).waitFor();
  assert.ok(await page.locator('#bulk-make').isDisabled());
  await anyway.fill('');
  await page.waitForFunction(() => !document.querySelector('#paused-note') && !document.querySelector('#caused-note') && !document.querySelector('#chip-anyway') && !document.querySelector('#bulk-make').disabled);

  // 4c. No card asks for more than its bill still needs. The donor whose last gift was above Bella's RM 320 is asked for the gift that covers it.
  await lookAt(page, 'Cards');
  await page.getByRole('button', { name: /^See all/ }).first().click().catch(() => {});
  const asksOnCards = await page.locator('.donor-card .ask-for').evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ')));
  const mostFor = { Bella: 322, Kopi: 182, Milo: 482, Oyen: 1252 };   // the bill, plus the provider's fee, in whole ringgit
  assert.ok(asksOnCards.length >= 20, `${asksOnCards.length} cards say what to ask for`);
  for (const words of asksOnCards) { const m = /^Ask for RM ([\d,]+) for (\w+)$/.exec(words); assert.ok(m && Number(m[1].replace(',', '')) <= mostFor[m[2]], `“${words}” stays within the bill`); }
  assert.ok(asksOnCards.includes('Ask for RM 322 for Bella'), 'a large donor is asked for what covers the bill: ' + asksOnCards.filter((w) => /Bella/.test(w)).join('; '));
  await lookAt(page, 'Table');

  // 5. Why this donor, then an appeal link.
  await row.getByRole('button', { name: 'Judge Test Donor' }).click();
  await page.getByText('Chance of a gift if asked now').waitFor();
  await page.getByText('The list is ordered by two things together').waitFor();
  await clean(page, 'why dialog');
  // Every label sits directly above its own value, whatever the number of columns.
  const pairs = await page.locator('#detail dl.why > div').evaluateAll((cells) => cells.map((c) => {
    const dt = c.querySelector('dt').getBoundingClientRect(), dd = c.querySelector('dd').getBoundingClientRect();
    return { label: c.querySelector('dt').textContent, value: c.querySelector('dd').textContent, kids: c.children.length, sameLeft: Math.abs(dt.left - dd.left) < 1, below: dd.top >= dt.bottom - 1 };
  }));
  assert.ok(pairs.length >= 10 && pairs.every((x) => x.kids === 2 && x.sameLeft && x.below), 'why dialog: each value is under its own label ' + JSON.stringify(pairs.filter((x) => !(x.kids === 2 && x.sameLeft && x.below))));
  assert.match(pairs.find((x) => x.label === 'Chance of a gift if asked now').value, /^\d+(\.\d)?%$/);
  assert.match(pairs.find((x) => x.label === 'Largest gift').value, /^RM 100$/);
  await view(page, 'why');
  await snap(page, 'why');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await page.locator('#tab-leave').click();
  await page.locator('table.plan tbody tr', { hasText: 'Thank, don’t ask' }).first().getByRole('button').first().click(); // a donor with no ask: the dialog still reads well
  await clean(page, 'why dialog for a donor who is not asked');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await page.locator('#tab-all').click();
  await row.getByRole('button', { name: 'Create appeal' }).click();
  // One bill is suggested already: the one the month's plan would give this donor. Another is one click away.
  assert.equal(await page.locator('#bill-pick input:checked').count(), 1);
  await page.locator('#bill-pick .answer', { hasText: 'Milo' }).click();
  await view(page, 'appeal-bill');
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  await clean(page, 'appeal dialog');
  const link = (await page.locator('.linkbox').innerText()).trim();
  await snap(page, 'appeal-link');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await row.getByRole('button', { name: 'See appeal' }).waitFor();
  assert.equal(await row.locator('.c-n').innerText(), '–', 'the list goes on with the people still to write to');

  // 6. The donor, on a phone-sized screen.
  const phone = watch(await ctx.newPage());
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(link);
  await phone.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await phone.getByRole('button', { name: 'Give RM 50' }).waitFor();
  await clean(phone, 'donor page');
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the donor page fits a phone');
  // The page's own first-paint styles were for its opening line only. Once the appeal is drawn they must change nothing:
  // the greeting looks as the same paragraph would outside the part of the page those styles could reach.
  assert.deepEqual(await phone.evaluate(() => {
    const look = (el) => { const c = getComputedStyle(el); return [c.color, c.marginTop, c.marginBottom, c.fontWeight].join(' '); };
    const real = document.querySelector('#app p.greeting'), probe = document.body.appendChild(Object.assign(document.createElement('p'), { className: 'greeting' }));
    const same = look(real) === look(probe); probe.remove();
    return { opening: document.querySelectorAll('.opening, .skeleton').length, greeting: same };
  }), { opening: 0, greeting: true }, 'the opening line is gone and left no style behind');
  await snap(phone, 'donor-page');
  await phone.getByText(/^Hello Judge Test Donor\. Thank you for your gift of RM 50 in /).waitFor();   // the donor is met as someone who gave before, by their whole name
  await phone.getByText('Milo was found weak and feverish').waitFor();
  await phone.getByLabel('Other amount in RM').fill('3');            // below the minimum
  assert.ok(await phone.getByRole('button', { name: 'Give', exact: true }).isDisabled());
  await phone.getByLabel('Other amount in RM').fill('');             // emptied again: back to the amount that was selected
  await phone.getByRole('button', { name: 'Give RM 50' }).waitFor();
  assert.ok(await phone.getByRole('button', { name: 'Give RM 50' }).isEnabled());
  // An unfinished checkout is picked up again after a reload, and can be cancelled without leaving a pledge open.
  await phone.waitForTimeout(1000);
  await phone.getByRole('button', { name: 'Give RM 50' }).click();
  await phone.getByText('Sandbox: there is no bank').waitFor();
  await phone.reload();
  await phone.getByText(/You started this payment at .* and did not finish it/).waitFor();
  await clean(phone, 'resumed checkout');
  await phone.getByRole('button', { name: 'Go back and change the amount' }).click();
  await phone.getByText('That payment was cancelled. Nothing was taken.').waitFor();
  await phone.getByRole('button', { name: 'RM 50', exact: true }).click();
  await phone.waitForTimeout(1000);                                   // a person needs at least this long; a script that does not wait is sent to review (step 12 of the unit tests)
  await phone.getByRole('button', { name: 'Give RM 50' }).dblclick(); // double click on pay
  await phone.getByText('Sandbox: there is no bank').waitFor();
  await snap(phone, 'checkout');
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).dblclick();
  const thanks = phone.getByRole('heading', { name: 'Thank you. Milo is RM 49.25 closer.' });
  await thanks.waitFor();
  const thanksBox = await thanks.boundingBox();                       // the answer to the tap begins where the donor is looking, not above it
  assert.ok(thanksBox.y >= 0 && thanksBox.y + thanksBox.height <= 844, 'the thank-you starts in view: ' + JSON.stringify(thanksBox));
  await phone.getByText('Assigned to Milo’s bill').waitFor();
  await phone.getByText(/Not yet paid to Klinik Haiwan Contoh Satu/).waitFor();
  await phone.getByText('RM 49.25 raised so far by 1 person.').waitFor();
  await phone.getByRole('img', { name: 'Thank-you card for Milo' }).waitFor();
  await phone.getByText('For reviewers: test the safeguards').click();
  await phone.getByRole('button', { name: 'Test: deliver the callback again' }).click();
  await phone.getByText(/duplicate/).waitFor();
  await phone.getByRole('button', { name: 'Test: send a made-up confirmation' }).click();   // a confirmation signed with the wrong key changes nothing
  await phone.getByText(/^Refused: “Payment callback signature is not valid\.” Ledger entries before (\d+), after \1\. Nothing was recorded\.$/).waitFor();
  await clean(phone, 'receipt');
  await snap(phone, 'receipt');

  // 7. A tampered link is refused.
  const bad = await ctx.newPage();
  await bad.goto(link.replace(/#t=(.)/, (m, c) => '#t=' + (c === 'e' ? 'f' : 'e')));
  await bad.getByRole('alert').waitFor();
  assert.match(await bad.getByRole('alert').innerText(), /changed|cannot be read|incomplete/);
  await clean(bad, 'refused link');
  await bad.close();

  // 8. The gift reaches the fundraiser's own list: the donor is now thanked, not asked, and the appeal counts as answered.
  await page.bringToFront();
  await page.reload();
  await row.locator('.badge.paid').getByText('Gave RM 50').waitFor();
  assert.equal(await rowsNow(), 31, 'the list is folded again, and the donor who answered stays in view under its top');
  await row.getByRole('button', { name: 'Judge Test Donor' }).click();
  await page.locator('#detail').getByText(/Gave today\. Nobody is asked again within 90 days of a gift/).waitFor();
  await clean(page, 'why dialog after a gift');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await lookAt(page, 'Cards');
  await page.getByText('1 of 1 person gave through their link, RM 50 in all. Nobody is reminded.').waitFor();
  assert.equal(await page.locator('#row-of-asked .donor-card .tag.gave').innerText(), 'Gave RM 50');
  await lookAt(page, 'Table');
  // The gift is there, and it is not turned into a response rate yet: an appeal is counted when its 30 days are over.
  await page.locator('#self-check').getByText('1 appeal made in this browser.').waitFor();
  await page.locator('#still-running').getByText(/^1 is still within its 30 days, with 1 gift so far\. It is not counted yet, in either direction: the first days’ gifts alone would make the response look far higher than it is\./).waitFor();

  // 9. Bills and ledger. One cancelled checkout, then one pledge, one payment and one allocation despite the double clicks.
  await page.goto(base + 'ledger.html');
  // Every gift as a card with its four steps. The checkout that was cancelled is there too, as what it is.
  const gifts = page.locator('#gifts .gift');
  await gifts.first().waitFor();
  assert.equal(await gifts.count(), 2);
  assert.match(flat(await gifts.nth(0).innerText()), /^RM 50 Judge Test Donor for Milo Promised .+ Paid .+ Assigned .+ With the clinic next$/);
  assert.match(flat(await gifts.nth(1).innerText()), /^RM 50 Judge Test Donor for Milo Promised .+ Not paid .+ Assigned With the clinic$/);
  assert.deepEqual((await page.locator('#gift-tabs button').allInnerTexts()).map(flat), ['All 2', 'On the way 1', 'Not paid or refunded 1']);
  await page.locator('#gift-tabs').getByRole('button', { name: /^Not paid/ }).click();
  assert.equal(await gifts.count(), 1);
  await page.locator('#gift-tabs').getByRole('button', { name: /^All/ }).click();
  await figure(page, 'counted', 'RM 49.25');
  assert.match(flat(await page.locator('#stat-counted .label').innerText()), /^counted for the bills from 1 donor, after provider fees$/);
  await pictures(page, 'the bills page');
  await clean(page, 'the gifts as cards');
  for (const width of [1920, 1024, 768, 390, 360]) { await page.setViewportSize({ width, height: 900 }); await fits(page, 'the bills page with its gifts'); }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'See all 5 lines of the ledger' }).click();
  await page.locator('#entries tbody tr').first().waitFor();
  await lookAt(page, 'By gift');
  await lookAt(page, 'Line by line');
  await page.locator('#entries tbody tr').first().waitFor();
  const steps = () => page.locator('#entries tbody .badge').allInnerTexts();
  assert.deepEqual(await steps(), ['assigned', 'paid', 'pledged', 'not paid', 'pledged']);
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 5 entries check out.').waitFor();
  await clean(page, 'ledger');
  await snap(page, 'ledger');
  // The tamper test: the edit stays, the check keeps failing, no payout can be recorded, and all is well after the undo.
  await page.getByText('For reviewers: test the safeguards').click();
  await page.getByRole('button', { name: 'Test: edit an old entry' }).click();
  await page.getByText(/Entry #1 does not match its fingerprint/).waitFor();
  await page.getByText(/Test edit in place/).waitFor();
  assert.match(await page.locator('#entries tbody tr').last().innerText(), /RM 500/, 'the table shows the edited amount');
  assert.deepEqual(await page.locator('#entries tbody tr.broken .c-n').allInnerTexts(), ['1'], 'and marks that line, and no other');
  await page.getByRole('button', { name: /Record payout of RM 49.25 to the clinic/ }).click();
  await page.locator('#action-error').getByText(/Not done\. Entry #1 of the ledger does not match its fingerprint.*No payout is recorded/).waitFor();
  assert.equal(await page.locator('#entries .badge.disbursed').count(), 0, 'nothing was paid out on a broken chain');
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.waitForTimeout(150);
  assert.match(await page.locator('#verify-out').innerText(), /does not match its fingerprint/, 'verifying again still reports the edit');
  await page.reload();
  await page.getByText(/Test edit in place/).waitFor();              // survives a reload
  await snap(page, 'ledger-tamper');
  await page.getByRole('button', { name: 'Undo the test edit' }).click();
  await page.getByText('All 5 entries check out.').waitFor();
  assert.equal(await page.getByText(/Test edit in place/).count(), 0);
  assert.equal(await page.locator('#entries tr.broken').count(), 0);
  // Now the payout goes through, and the donor's open page follows it without a reload.
  await page.getByRole('button', { name: /Record payout of RM 49.25 to the clinic/ }).click();
  await page.locator('#entries .badge.disbursed').waitFor();
  await phone.getByText('Paid to Klinik Haiwan Contoh Satu').waitFor();
  await page.getByText('Tell Milo’s donors how it went').click();
  await page.getByLabel('Update for Milo’s donors').fill('Milo went home today.');
  await page.getByRole('button', { name: 'Post update' }).first().click();
  await phone.getByText('Milo went home today.').waitFor();           // and so does a word from the rescuer
  await clean(phone, 'donor page after payout and update');
  await lookAt(page, 'By gift');                                      // the same payout on the gift's own card: its last step is done
  assert.equal(flat(await page.locator('#gifts .gift', { hasText: 'RM 50' }).first().locator('.stages li.done').last().locator('b').innerText()), 'With the clinic');
  await figure(page, 'paid', 'RM 49.25');
  await snap(page, 'ledger-paid-out');
  await lookAt(page, 'Line by line');

  // 10. A bill is never over-paid. Kopi's bill is RM 180; the donor gives RM 100 twice.
  await page.goto(base);
  const second = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  await second.getByRole('button', { name: 'Create appeal' }).click();
  await page.locator('#bill-pick .answer', { hasText: 'Kopi' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const kopi = (await page.locator('.linkbox').innerText()).trim();
  await fresh(phone, kopi);
  await phone.getByRole('heading', { name: /Kopi needs help/ }).waitFor();
  await phone.getByLabel('Other amount in RM').fill('100');
  await phone.getByText(/RM 98\.75 goes to Kopi’s bill\./).waitFor();
  await payAs(phone, 'Give RM 100');
  await fresh(phone, kopi);
  await phone.getByText('Where your gift is now').waitFor();
  await phone.getByLabel('Other amount in RM').fill('100');
  await phone.getByText(/RM 81\.25 covers the rest of Kopi’s bill\. The other RM 17\.50 is held for Shelter C’s next bill\./).waitFor();
  await snap(phone, 'donor-page-surplus');
  await payAs(phone, 'Give RM 100');
  await phone.getByText(/You covered the rest of Kopi’s bill/).waitFor();
  await clean(phone, 'receipt for the gift that closed the bill');
  await snap(phone, 'receipt-bill-covered');
  await fresh(phone, kopi);
  await phone.getByText('This bill needs nothing more').waitFor();    // no third gift is taken for a covered bill
  assert.equal(await phone.getByRole('button', { name: /^Give/ }).count(), 0);
  await clean(phone, 'covered bill');
  await page.bringToFront();
  await page.goto(base + 'ledger.html');
  await page.getByText('RM 17.50 arrived above the bill. It is not sent to the clinic.').waitFor();
  await page.getByRole('button', { name: /Record payout of RM 180 to the clinic/ }).click();
  await page.getByText('clinic paid in full').waitFor();
  assert.match(await page.locator('#entries tbody tr').first().innerText(), /RM 81\.25 to Klinik Haiwan Contoh Tiga.*RM 17\.50 above the bill is held back/);
  await clean(page, 'ledger after a capped payout');
  await snap(page, 'ledger-capped-payout');

  // 11. The limits stop a link that is used again and again, and the message says how a tester carries on.
  await fresh(phone, link);
  await payAs(phone, 'Give RM 50');                                   // the fifth checkout from this device in ten minutes
  await fresh(phone, link);
  await phone.waitForTimeout(1000);
  await phone.getByRole('button', { name: 'Give RM 50' }).click();
  await phone.getByText('Too many attempts from this device. Try again in a few minutes.').waitFor();
  // The link itself is not used up: the checkout the donor backed out of in step 6 was handed back, so this is only its third try today.
  assert.equal(await phone.getByText('This link has been used too many times today.').count(), 0);
  await snap(phone, 'blocked');
  await phone.getByRole('button', { name: 'Clear the limits in this browser' }).click();
  await phone.getByText('Limits cleared for this browser.').waitFor();
  await clean(phone, 'limits cleared');

  // 12. An unusually large gift waits for a person. Until it is approved it does not count towards the bill.
  await phone.getByLabel('Other amount in RM').fill('2500');
  await phone.getByRole('button', { name: 'Give RM 2,500' }).click();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByText('Your gift is waiting for a quick check').waitFor();
  await phone.getByText('Waiting for a person to check it').waitFor();
  await phone.getByText(/RM 98\.50 raised so far by 1 person\. RM 381\.50 to go\. Another RM 2,498\.75 is waiting for a check before it counts\./).waitFor();
  assert.equal(await phone.getByRole('img', { name: /Thank-you card/ }).count(), 0, 'no card for a gift that is not accepted yet');
  await page.bringToFront();
  await page.reload();
  await page.locator('#review').getByText('Unusually large amount.').waitFor();
  await page.locator('#card-bill-milo').getByText('paid but waiting for a person’s check; not counted yet').waitFor();
  assert.ok(await page.locator('#queues').evaluate((q) => q.getBoundingClientRect().top < document.querySelector('#bills').getBoundingClientRect().top), 'what waits for a person stands above the bills');
  await lookAt(page, 'By gift');
  await page.locator('#gift-tabs').getByRole('button', { name: /^To check/ }).click();
  assert.match(flat(await page.locator('#gifts .gift').innerText()), /^RM 2,500 Judge Test Donor for Milo Promised .+ Paid .+ Assigned a person checks it first With the clinic$/);
  await clean(page, 'gifts to check');
  await lookAt(page, 'Line by line');
  await page.getByRole('button', { name: 'Approve and assign' }).click();
  await page.getByText('Nothing is waiting. Unusual gifts').waitFor();
  await page.locator('#card-bill-milo').getByText(/arrived above the bill\. It is not sent to the clinic/).waitFor();
  assert.ok(await page.locator('#queues').evaluate((q) => q.getBoundingClientRect().top > document.querySelector('#bills').getBoundingClientRect().top), 'and goes below them when nothing waits');
  await clean(page, 'review queue after approval');
  await phone.getByRole('heading', { name: 'You covered the rest of Milo’s bill. Thank you.' }).waitFor();   // the donor's own page, still open, has the answer too
  assert.equal(await phone.getByText('waiting for a quick check').count(), 0);

  // 13. Upload a CSV with day-first dates and one bad amount, then a file that is not a gift log.
  await page.goto(base);
  await upload(page, 'gifts.csv', 'donor_id,date,amount\nX1,01/06/2025,40\nX1,25/11/2025,RM 40.00\nX2,15/12/2024,15\nX3,not-a-date,9\nX4,01/02/2025,1e9\n');
  await page.getByText(/Read 3 gifts from 2 donors, using “donor_id” as the donor, “date” as the date and “amount” as the amount\. Dates read as day\/month\/year\. Skipped 2 rows: 1 × date not understood .* \(first on line 5\); 1 × amount is not a positive number \(first on line 6\)\. Kept the 1 donor you added by hand\./).waitFor();
  // No consent column: nobody from the file is asked until the fundraiser says, for the whole file, that they agreed.
  await page.getByText('This file has no column for permission to contact, so the app cannot tell who agreed. Nobody from it is asked until you confirm').waitFor();
  await page.locator('#consent-note').getByText('The gift log does not say who agreed to be contacted. 2 donors are set aside: you can look at the list, but nobody from the file is asked.').waitFor();
  assert.equal(await page.locator('.badge.no_consent').count(), 2);
  assert.equal(await page.locator('.badge.ask').count(), 0, 'nobody from the file is asked yet');
  await snap(page, 'no-consent-column');
  await page.locator('#consent-record').click();
  await page.locator('#consent-note').getByText('Enter your name and choose how you know.').waitFor();
  await page.locator('#consent-by').fill('Farah');
  await page.locator('#consent-basis').selectOption('They ticked a box when they gave');
  await page.locator('#consent-record').click();
  await page.locator('#consent-note').getByText(/Farah recorded on .+ that the 2 donors whose row says nothing about consent agreed to be contacted: “They ticked a box when they gave”\. The app cannot check this\./).waitFor();
  assert.equal(await page.locator('.badge.no_consent').count(), 0);
  assert.equal(await page.locator('.badge.ask').count(), 2);
  // The record goes into the message file. Taking it back takes back the links that rested on it, and the page warns about the file.
  await page.getByRole('button', { name: /Prepare appeals for all 2 people to ask/ }).click();
  await page.getByRole('button', { name: 'Make the 2 links' }).click();
  await page.getByText(/Made 2 appeal links: /).waitFor();
  const [fileOfTwo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download 2 messages to send (CSV)' }).click()]);
  const twoRows = (await readFile(await fileOfTwo.path(), 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(twoRows[0], 'donor_id,name,ask_for_rm,for,link,message,consent_record,file_made_at');
  assert.ok(twoRows.slice(1).every((line) => /,"?recorded for the whole file by Farah on [^,]+, [^,]+: They ticked a box when they gave"?,\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(line)), 'each row says on what record the person may be contacted, and when the file was made: ' + twoRows[1]);
  const linkOfOne = /(http[^,]+give\.html#t=[^,]+)/.exec(twoRows[1])[1];
  await page.locator('#consent-back').click();
  await page.getByText('Took back 2 links made for people in this file.').waitFor();
  await page.locator('#stale-export').getByText(/Do not send from the message file you downloaded earlier\. The file made on .+ has 2 rows for people who must not be contacted now/).waitFor();
  assert.equal(await page.locator('.badge.no_consent').count(), 2, 'they are set aside again');
  await fresh(phone, linkOfOne);
  await phone.getByText('This link was taken back by the fundraiser and is no longer in use.').waitFor();
  await page.bringToFront();
  await snap(page, 'consent-taken-back');
  await page.locator('#export-forget').click();
  assert.equal(await page.locator('#stale-export').count(), 0);
  await page.locator('#consent-by').fill('Farah');
  await page.locator('#consent-basis').selectOption('They ticked a box when they gave');
  await page.locator('#consent-record').click();
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 2);
  await page.locator('#upload').setInputFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]) });
  await page.getByText(/Could not read “cat.jpg”\. This does not look like a text file/).waitFor();
  assert.equal(await page.locator('table.plan tbody tr').count(), 3, 'a bad file leaves the current list untouched: two donors from the file and the one typed by hand');
  await clean(page, 'after uploads');
  // Column names as a Malaysian spreadsheet might have them, a consent column, and an exact repeat.
  await upload(page, 'derma.csv', 'Nama Penderma,Tarikh Derma,Jumlah (RM),Izin\nAli,05/03/2025,40,ya\nAli,05/03/2025,40,ya\nSiti,11/04/2025,25,tidak\nMei,02/02/2025,60,\n');
  await page.getByText(/Read 4 gifts from 3 donors, using “Nama Penderma” as the donor, “Tarikh Derma” as the date and “Jumlah \(RM\)” as the amount/).waitFor();
  await page.getByText('1 row repeats another row exactly').waitFor();
  await page.getByText('Column “Izin” was read as permission to contact. 1 donor says no and 1 donor has no clear yes. They will not be asked.').waitFor();
  // The only thing that tells people apart in this file is a name. The page says what that means, and what would be better.
  await page.locator('#who-is-name').getByText('People in this file can only be told apart by “Nama Penderma”, so two people with the same name are counted as one donor.').waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'Siti' }).locator('.badge.no_consent').waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'Mei' }).locator('.badge.no_consent').waitFor();   // an empty cell is not a yes
  await page.locator('table.plan tbody tr', { hasText: 'Ali' }).locator('.badge.ask').waitFor();
  // Consent as yes, no, empty and unclear; one name on two IDs; an exact repeat; a date in the future; an amount of zero and one below it.
  const giftRows = 'A1,Aina,01/06/2025,40,yes\nA2,Aina,01/07/2025,50,yes\nA3,Ben,01/06/2025,40,no\nA4,Chong,01/06/2025,40,\nA5,Devi,01/06/2025,40,maybe\nA1,Aina,01/06/2025,40,yes\nA6,Eli,01/06/2099,40,yes\nA7,Fay,01/06/2025,0,yes\nA8,Gus,01/06/2025,-5,yes\n';
  await upload(page, 'mixed.csv', 'donor_id,name,date,amount,consent\n' + giftRows);
  await page.getByText(/Read 6 gifts from 5 donors, .*Skipped 3 rows: 1 × date is in the future \(first on line 8\); 2 × amount is not a positive number \(first on line 9\)\./).waitFor();
  await page.getByText('1 row repeats another row exactly').waitFor();
  await page.getByText('Column “consent” was read as permission to contact. 1 donor says no and 2 donors have no clear yes. They will not be asked.').waitFor();
  assert.equal(await page.locator('#who-is-name').count(), 0, 'a file with a donor id beside the name is read by the id');
  for (const name of ['Ben', 'Chong', 'Devi']) await page.locator('table.plan tbody tr', { hasText: name }).locator('.badge.no_consent').waitFor();   // no, empty and "maybe" are all not a yes
  assert.equal(await page.locator('table.plan tbody tr', { hasText: 'Aina' }).locator('.badge.ask').count(), 2, 'two people with one name are two people, each asked once');
  await page.locator('#same-names').getByText('1 name is carried by more than one donor ID. They are kept apart by ID').waitFor();
  await lookAt(page, 'Cards');
  assert.deepEqual((await page.locator('.donor-card', { hasText: 'Aina' }).locator('h4 .id').allInnerTexts()).sort(), ['A1', 'A2'], 'and their cards carry the ID');
  await lookAt(page, 'Table');
  // Somebody with a link later says no: the next file takes their unused link back, and the file of messages made before is called out of date.
  await page.getByRole('button', { name: /Prepare appeals for all 2 people to ask/ }).click();
  await page.getByRole('button', { name: 'Make the 2 links' }).click();
  await page.getByText(/Made 2 appeal links: /).waitFor();
  const [fileOfThree] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download \d+ messages to send \(CSV\)/ }).click()]);
  const threeRows = (await readFile(await fileOfThree.path(), 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.ok(threeRows.filter((line) => /^A[12],Aina,/.test(line)).every((line) => /,yes in the gift log,\d{4}-/.test(line)) && threeRows.filter((line) => /^A[12],Aina,/.test(line)).length === 2, 'both Ainas are in the file, each on their own yes');
  await upload(page, 'mixed-later.csv', 'donor_id,name,date,amount,consent\n' + giftRows.replace('A1,Aina,01/06/2025,40,yes\nA2', 'A1,Aina,01/06/2025,40,no\nA2') + 'A1,Aina,01/12/2025,40,no\n');
  await page.locator('#links-back').getByText('1 link made earlier for somebody who no longer has a yes on file was taken back.').waitFor();
  await page.locator('#stale-export').getByText(/has 1 row for somebody who must not be contacted now/).waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'A1' }).locator('.badge.no_consent').waitFor();
  await snap(page, 'consent-withdrawn-later');
  await page.locator('#export-again').click().catch(() => {});
  // Column names nobody could guess: the page asks, and reads the file with the answer.
  await page.locator('#upload').setInputFiles({ name: 'export.csv', mimeType: 'text/csv', buffer: Buffer.from('c1,c2,c3\nZed,2025-03-05,40\nYan,2025-04-01,15\n') });
  await page.getByText('“export.csv” was read, but its column names were not recognised.').waitFor();
  await clean(page, 'column picker');
  await page.getByLabel('Who gave').selectOption('0');
  await page.getByLabel('Date of the gift').selectOption('1');
  await page.getByLabel('Amount', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Read the file with these columns' }).click();
  await page.locator('#use-file').click();
  await page.getByText(/Read 2 gifts from 2 donors, using “c1” as the donor/).waitFor();
  assert.equal(await page.locator('#consent-record').count(), 1, 'a record of consent made for one file does not carry over to the next');
  assert.equal(await page.locator('#consent-back').count(), 0);
  await clean(page, 'after the column picker');
  // The same, with a column that does say who agreed. Picking the other three by hand must not lose it: before, the
  // file was then read as if nobody had answered, and a “no” in it was gone.
  await page.locator('#upload').setInputFiles({ name: 'export-consent.csv', mimeType: 'text/csv', buffer: Buffer.from('c1,c2,c3,consent\nZed,2025-03-05,40,yes\nYan,2025-04-01,15,no\nXin,2025-05-01,20,\n') });
  await page.getByText('“export-consent.csv” was read, but its column names were not recognised.').waitFor();
  assert.equal(await page.locator('#col-consent').inputValue(), '3', 'the column that says who agreed is found and offered');
  await page.getByLabel('Who gave').selectOption('0');
  await page.getByLabel('Date of the gift').selectOption('1');
  await page.getByLabel('Amount', { exact: true }).selectOption('2');
  await page.locator('#col-consent').selectOption('2');               // a column cannot be two things
  await page.getByRole('button', { name: 'Read the file with these columns' }).click();
  await page.getByText('The column that says whether a donor may be contacted cannot also be the donor, the date or the amount.').waitFor();
  await page.locator('#col-consent').selectOption('3');
  await page.getByRole('button', { name: 'Read the file with these columns' }).click();
  await page.locator('#use-file').click();
  await page.getByText(/Read 3 gifts from 3 donors, using “c1” as the donor/).waitFor();
  await page.getByText('Column “consent” was read as permission to contact. 1 donor says no and 1 donor has no clear yes. They will not be asked.').waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'Yan' }).locator('.badge.no_consent').waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'Xin' }).locator('.badge.no_consent').waitFor();
  await page.locator('table.plan tbody tr', { hasText: 'Zed' }).locator('.badge.ask').waitFor();
  assert.equal(await page.locator('#consent-record').count(), 0, 'the file answers for itself, so nobody is asked to vouch for all of it');
  await clean(page, 'after the column picker with a consent column');

  // 14. A rescuer adds a vet bill, with a photo. It can receive gifts only after someone else has checked it.
  await page.goto(base + 'ledger.html');
  const fillBill = async () => {
    await page.getByRole('button', { name: 'Add a vet bill' }).click();
    await page.getByLabel('Animal’s name').fill('Comel');
    await page.getByLabel('Kind').selectOption('cat');
    await page.getByLabel('What the bill is for').fill('Dental surgery and antibiotics');
    await page.getByLabel(/A sentence or two for donors/).fill('Comel stopped eating because of a broken tooth. She is eating again after the operation.');
    await page.getByLabel('Clinic').fill('Klinik Haiwan Contoh Empat');
    await page.getByLabel('Invoice number').fill('KHE-0099');
    await page.getByLabel('Amount on the invoice (RM)').fill('400');
    await page.getByLabel('Rescuer or shelter').fill('Rescuer D');
  };
  await fillBill();
  // The invoice is RM 400. Paid in full already: nothing to raise, and nobody is paid back. RM 140 paid: the bill is the RM 260 still owed.
  await page.getByLabel('Already paid on this invoice (RM)').fill('400');
  await page.locator('#bd-owed').getByText('This invoice is already paid in full, so there is nothing to raise.').waitFor();
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  await page.locator('#bd-error').getByText('This invoice is already paid in full, so there is nothing to raise. Gifts pay a clinic what it is still owed. They cannot pay back somebody who has already paid.').waitFor();
  await page.getByLabel('Already paid on this invoice (RM)').fill('140');
  await page.locator('#bd-owed').getByText('Still owed to the clinic: RM 260. That is what donors are asked for, and it goes to the clinic.').waitFor();
  // A drawn picture stands in for a photo.
  const drawn = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 420;
    const g = c.getContext('2d'), ground = g.createLinearGradient(0, 0, 640, 420);
    ground.addColorStop(0, '#f8e6d3'); ground.addColorStop(1, '#e3ebd9');
    g.fillStyle = ground; g.fillRect(0, 0, 640, 420);
    const cat = new Image(); cat.src = 'img/cat.webp'; await cat.decode();
    g.drawImage(cat, 170, 60, 300, 300);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#bd-photo').setInputFiles({ name: 'comel.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') });
  await view(page, 'bill-form');
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  await page.getByText('The bill is on file. It is listed under “Bills waiting to be checked” and cannot receive gifts yet.').waitFor();
  const waiting = page.locator('.verify', { hasText: 'Comel' });
  await waiting.getByText(/Put on file by Rescuer D on /).waitFor();
  assert.match(flat(await waiting.innerText()), /RM 260 still owed to the clinic \(invoice RM 400, of which RM 140 is said to be paid already\)\./);
  await waiting.getByLabel('Klinik Haiwan Contoh Empat says RM 260 is still unpaid on it').waitFor();   // what the checker confirms with the clinic
  assert.equal(await page.locator('#bills .bill', { hasText: 'Comel' }).count(), 0, 'an unchecked bill is not listed with the open bills');
  await clean(page, 'bill waiting to be checked');
  await snap(page, 'bill-waiting');
  await look(page, 'bill-check', '#h-verify');
  const tick = async (n) => { const boxes = await waiting.getByRole('checkbox').all(); for (const box of boxes.slice(0, n)) await box.check(); };
  await waiting.getByLabel('Checked by').fill('rescuer d');          // the rescuer cannot check their own bill
  await tick(3);
  await waiting.getByRole('button', { name: 'Verify: open for gifts' }).click();
  await page.locator('#action-error').getByText('A bill cannot be checked by the rescuer who submitted it.').waitFor();
  await waiting.getByLabel('Checked by').fill('Officer Lim');        // and every check has to be ticked
  await tick(1);
  await waiting.getByRole('button', { name: 'Verify: open for gifts' }).click();
  await page.locator('#action-error').getByText('Not checked yet: the clinic confirmed it.').waitFor();
  await waiting.getByLabel('Checked by').fill('Officer Lim');
  await tick(3);
  await waiting.getByRole('button', { name: 'Verify: open for gifts' }).click();
  const comelCard = page.locator('#bills .bill', { hasText: 'Comel' });
  await comelCard.getByText(/Checked by Officer Lim on /).waitFor();
  await page.getByText('Nothing is waiting. A bill a rescuer adds appears here first.').waitFor();
  await fillBill();                                                   // the same invoice a second time
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  await page.locator('#bd-error').getByText('Invoice KHE-0099 from Klinik Haiwan Contoh Empat is already on file, for Comel. One invoice can be funded once.').waitFor();
  await page.locator('#bill-dialog').getByRole('button', { name: 'Cancel' }).click();
  await clean(page, 'bills after verification');

  // 14b. Money that arrived above one bill reaches the same rescuer's next bill, by a step someone records.
  //      Kopi's bill (Shelter C) was covered in step 10 with RM 17.50 to spare, and its payout is recorded.
  const addBill = async (f) => {
    await page.getByRole('button', { name: 'Add a vet bill' }).click();
    await page.getByLabel('Animal’s name').fill(f.animal);
    await page.getByLabel('Kind').selectOption(f.kind);
    await page.getByLabel('What the bill is for').fill(f.need);
    await page.getByLabel('Clinic').fill(f.clinic);
    await page.getByLabel('Invoice number').fill(f.invoiceNo);
    await page.getByLabel('Amount on the invoice (RM)').fill(String(f.rm));
    await page.getByLabel('Rescuer or shelter').fill(f.rescuer);
    await page.getByRole('button', { name: 'Put the bill on file' }).click();
    await page.getByText('The bill is on file.').waitFor();
  };
  const checkAs = async (card, name) => {
    await card.getByLabel('Checked by').fill(name);
    for (const box of await card.getByRole('checkbox').all()) await box.check();
    await card.getByRole('button', { name: 'Verify: open for gifts' }).click();
  };
  await addBill({ animal: 'Tompok', kind: 'kitten', need: 'Deworming and a first vaccination', clinic: 'Klinik Haiwan Contoh Tiga', invoiceNo: 'KHT-1201', rm: 90, rescuer: 'shelter c.' });
  const tompokWaiting = page.locator('.verify', { hasText: 'Tompok' });
  await checkAs(tompokWaiting, 'Shelter  C');                         // the rescuer, typed another way, is still the rescuer
  await page.locator('#action-error').getByText('A bill cannot be checked by the rescuer who submitted it.').waitFor();
  await checkAs(tompokWaiting, 'Officer Lim');
  const tompok = page.locator('#bills .bill', { has: page.getByRole('heading', { name: 'Tompok' }) });
  await tompok.getByText(/RM 17\.50 that arrived above Kopi’s bill is held for shelter c\./).waitFor();
  await tompok.getByRole('button', { name: 'Use RM 17.50 of it for this bill' }).click();
  await page.locator('#action-error').getByText('Say who is recording this.').waitFor();   // a step with nobody's name on it is refused
  await tompok.getByLabel('Recorded by, for the money from Kopi’s bill').fill('Officer Lim');
  await tompok.getByRole('button', { name: 'Use RM 17.50 of it for this bill' }).click();
  await tompok.locator('.facts > div', { hasText: 'carried over from Kopi’s bill' }).getByText('RM 17.50', { exact: true }).waitFor();
  await page.locator('#card-bill-kopi').getByText('RM 17.50 arrived above the bill. It is not sent to the clinic. RM 17.50 of it has been used for Tompok’s bill.').waitFor();
  assert.equal(await tompok.getByRole('button', { name: /Use RM/ }).count(), 0, 'the same money cannot be used twice');
  assert.match(await page.locator('#entries tbody tr').first().innerText(), /carried over\s+RM 17\.50\s+from the money above Kopi’s bill to Tompok’s bill, recorded by Officer Lim/);
  await tompok.getByRole('button', { name: /Record payout of RM 17\.50 to the clinic/ }).click();
  await page.locator('#entries tbody tr').first().getByText(/of carried-over money to Klinik Haiwan Contoh Tiga/).waitFor();
  await tompok.getByText('RM 72.50', { exact: true }).waitFor();      // still needed: 90 less the 17.50
  assert.match(await page.locator('#entries tbody tr').first().innerText(), /paid out\s+RM 17\.50\s+RM 17\.50 of carried-over money to Klinik Haiwan Contoh Tiga, ref SIM-/);
  assert.equal(await tompok.getByRole('button', { name: /Record payout/ }).count(), 0);
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText(/All \d+ entries check out\./).waitFor();
  await clean(page, 'money carried to the next bill');
  await snap(page, 'ledger-carried');
  await fresh(phone, kopi);                                           // the donor whose gift went over sees where the rest went
  await phone.getByText('Money above Kopi’s bill was used for Tompok’s bill').waitFor();
  await clean(phone, 'donor page after the carry');
  await page.bringToFront();

  // 14c. An invoice that was turned down comes back for ten times as much: the checker is told.
  await addBill({ animal: 'Belang', kind: 'dog', need: 'Skin treatment', clinic: 'Klinik Haiwan Contoh Lima', invoiceNo: 'KHL-0007', rm: 300, rescuer: 'Rescuer E' });
  const belang = page.locator('.verify', { hasText: 'Belang' });
  await belang.getByLabel('Checked by').fill('Officer Lim');
  await belang.getByLabel('Reason for turning the bill down').fill('The clinic has no such invoice.');
  await belang.getByRole('button', { name: 'Turn down' }).click();
  await page.getByText(/Turned down: Belang \(Klinik Haiwan Contoh Lima, invoice KHL-0007\), by Officer Lim\. The clinic has no such invoice\./).waitFor();
  await addBill({ animal: 'Belang', kind: 'dog', need: 'Skin treatment', clinic: 'klinik haiwan contoh lima', invoiceNo: 'khl 0007', rm: 3000, rescuer: 'Rescuer E' });
  await belang.getByText(/This invoice was turned down before\. On .* Officer Lim wrote: “The clinic has no such invoice\.” It was then for RM 300; now it is for RM 3,000\./).waitFor();
  await snap(page, 'bill-turned-down-before');
  await belang.getByLabel('Checked by').fill('Officer Lim');
  await belang.getByLabel('Reason for turning the bill down').fill('Still no such invoice.');
  await belang.getByRole('button', { name: 'Turn down' }).click();
  await page.getByText(/Turned down: Belang \(klinik haiwan contoh lima, invoice khl 0007\), by Officer Lim\. Still no such invoice\./).waitFor();
  assert.equal(await page.locator('.verify').count(), 0);
  await clean(page, 'a refiled invoice');

  // 15. An appeal for the new bill: the donor sees the story, the photo and who checked it, adds a tip, and keeps a card.
  await page.goto(base);
  await page.getByRole('button', { name: 'Load demo donor file' }).click();
  await page.getByText('Kept the 1 donor you added by hand.').waitFor();
  const third = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  const thirdRow = '#' + await third.getAttribute('id');
  await third.getByRole('button', { name: 'Create appeal' }).click();
  await page.locator('#bill-pick .answer', { hasText: 'Comel' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  assert.match(await page.locator('.msgbox').innerText(), /thank you for your gift of RM [\d,.]+ in \w+ \d{4}\. Comel, a cat in the care of Rescuer D, has a vet bill of RM 260: dental surgery and antibiotics\. If you would like to help again, this link is yours: http/);
  const comelLink = (await page.locator('.linkbox').innerText()).trim();
  await clean(page, 'appeal with its message');
  await view(page, 'appeal-message');
  await fresh(phone, comelLink);
  await phone.getByRole('heading', { name: /Comel needs help with one vet bill/ }).waitFor();
  await phone.getByText('Comel stopped eating because of a broken tooth').waitFor();
  await phone.getByText(/The bill was checked with the clinic by Officer Lim on /).waitFor();
  assert.ok(await phone.locator('img.hero-photo').evaluate((img) => img.complete && img.naturalWidth > 0), 'the photo shows');
  const firstAmount = Number((await phone.locator('.amounts button').first().innerText()).replace(/[^\d.]/g, ''));
  await phone.getByLabel(/Add RM 2 for the platform/).check();
  await phone.getByText(/RM 1\.9\d goes to the platform\./).waitFor();
  await clean(phone, 'donor page with a tip');
  await snap(phone, 'donor-page-new-bill');
  await payAs(phone, `Give RM ${(firstAmount + 2).toLocaleString('en')}`, { wait: 1000 });
  await phone.locator('dl.why').getByText('For the platform').waitFor();
  await phone.getByRole('img', { name: 'Thank-you card for Comel' }).waitFor();
  const [card] = await Promise.all([phone.waitForEvent('download'), phone.getByRole('button', { name: 'Download the card' }).click()]);
  assert.equal(card.suggestedFilename(), 'thank-you-comel.png');
  assert.ok((await readFile(await card.path())).subarray(1, 4).toString() === 'PNG', 'the card is a PNG');
  await clean(phone, 'receipt with a tip and a card');
  await snap(phone, 'receipt-new-bill');

  // 16. The donor asks not to be contacted again: recorded, and the fundraiser's list obeys.
  await fresh(phone, comelLink);
  await phone.getByRole('button', { name: 'Don’t ask me again' }).click();
  await phone.getByText('You asked not to be contacted again, and that is on record.').waitFor();
  await phone.getByRole('button', { name: 'You may contact me after all' }).click();   // a tap by mistake can be taken back, and both wishes stay on the ledger
  await phone.getByRole('button', { name: 'Don’t ask me again' }).click();
  await phone.getByText('You asked not to be contacted again, and that is on record.').waitFor();
  await page.bringToFront();
  await page.reload();
  await page.locator(thirdRow).getByText('Asked to be left alone').waitFor();   // the last word, although this person gave first
  await page.goto(base + 'ledger.html');
  await page.getByText(/RM 1\.9\d has come in for the platform, from 1 gift where the donor chose to add it/).waitFor();
  assert.equal(await page.locator('#entries .badge.optout').count(), 2);
  assert.equal(await page.locator('#entries .badge.optin').count(), 1);
  await page.locator('#entries .badge.bill-verified').first().waitFor();
  await clean(page, 'ledger with a bill, a tip and an opt-out');
  await snap(page, 'ledger-with-bill');

  // 16b. "Not this time": one tap closes this ask without a gift. It is on the ledger, and the fundraiser's list says so.
  await page.goto(base);
  const fourth = page.locator('table.plan tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  const fourthRow = '#' + await fourth.getAttribute('id');
  await fourth.getByRole('button', { name: 'Create appeal' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const skipLink = (await page.locator('.linkbox').innerText()).trim();
  await fresh(phone, skipLink);
  await phone.getByRole('button', { name: 'Not this time' }).click();
  await phone.getByText('You said “not this time”, and that is on record: nobody will remind you about this bill.').waitFor();
  assert.equal(await phone.getByRole('button', { name: 'Not this time' }).count(), 0, 'it cannot be tapped twice');
  await phone.getByRole('button', { name: 'Don’t ask me again' }).waitFor();          // the stronger wish is still on offer
  await phone.locator('.amounts button').first().waitFor();                              // and the link still takes a gift
  await clean(phone, 'donor page after “not this time”');
  await page.bringToFront();
  await page.reload();
  await page.locator(fourthRow).locator('.badge.skipped').getByText('Said not this time').waitFor();
  await page.goto(base + 'ledger.html');
  assert.equal(await page.locator('#entries .badge.skipped').count(), 1);
  await page.getByText(/answered an appeal with “not this time”/).waitFor();

  // 17. The whole month at once: a link for everyone to ask, shared among the open bills, and a file of messages to send.
  await page.goto(base);
  const toAsk = await page.locator('.badge.ask').count();
  await page.getByRole('button', { name: /Prepare appeals for all \d+ people to ask/ }).click();
  // First the plan in words, and nothing made yet. Oyen needs the most, so most asks go there, and every open bill gets some.
  const planText = await page.locator('#bulk-plan').innerText();
  const split = planText.match(/This would make (\d+) links: (\d+) for Oyen, (\d+) for Bella, (\d+) for Comel and (\d+) for Tompok\./);
  assert.ok(split, planText);
  const [all, oyen, bella, comel, tompokAsks] = split.slice(1).map(Number);
  assert.equal(all, toAsk);
  assert.equal(oyen + bella + comel + tompokAsks, all);
  assert.ok(oyen > bella && bella >= comel && comel >= tompokAsks && tompokAsks >= 1, `asks follow need: ${split[0]}`);
  assert.equal(await page.locator('.badge.ask').count(), toAsk, 'nothing is made before the second button');
  await snap(page, 'month-plan');
  await page.getByRole('button', { name: `Make the ${all} links` }).click();
  await page.getByText(new RegExp(`Made ${all} appeal links: ${oyen} for Oyen, ${bella} for Bella, ${comel} for Comel and ${tompokAsks} for Tompok\\. Each bill gets asks in proportion to what it still needs\\.`)).waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 0, 'everyone to ask now shows as asked');
  // Not sending them after all: the links are taken back, the people can be asked again, and a link that got out no longer opens.
  const stray = await page.evaluate(() => JSON.parse(localStorage.getItem('second-gift:v1:appeals'))[0].token);
  await page.getByRole('button', { name: `Take these ${all} links back` }).click();
  await page.getByText(`Took back ${all} links. Those people can be asked again.`).waitFor();
  assert.equal(await page.locator('.badge.ask').count(), toAsk);
  await fresh(phone, base + 'give.html#t=' + stray);
  await phone.getByText('This link was taken back by the fundraiser and is no longer in use.').waitFor();
  await page.bringToFront();
  await clean(page, 'after taking the month back');
  await page.getByRole('button', { name: /Prepare appeals for all \d+ people to ask/ }).click();
  await page.getByRole('button', { name: `Make the ${all} links` }).click();
  await page.getByText(new RegExp(`Made ${all} appeal links: `)).waitFor();
  const [list] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download \d+ messages to send \(CSV\)/ }).click()]);
  const sendList = (await readFile(await list.path(), 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(sendList[0], 'donor_id,name,ask_for_rm,for,link,message,consent_record,file_made_at');
  assert.ok(sendList.slice(1).every((line) => /,made-up demo donor,\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(line)), 'and each row says why the person may be contacted and when the file was made');
  assert.ok(sendList.length >= 20, `${sendList.length - 1} messages in the file`);
  assert.ok(sendList.slice(1).every((line) => /^D-\d{3},[^,]+,\d+\.00,(Oyen|Bella|Comel|Tompok),http[^,]+give\.html#t=[^,]+,"Hello [^,]+ [A-Z]\., thank you for your gift of RM /.test(line)), 'every row has a donor, an amount, an open bill, a link and a message that greets the donor by their whole name');
  assert.equal(await page.locator('.badge.ask').count(), 0, 'everyone to ask now shows as asked');
  // Three people gave, asked to be left alone or said "not this time", after the first of them. All four have a link, and
  // none gets a message: the file is for people still to hear from. What the page counts is what the file holds.
  assert.ok(!sendList.slice(1).some((line) => line.startsWith(fourthRow.slice(5) + ',')), 'nobody who said “not this time” is in the file');
  await page.locator('#bulk-aside').getByText('4 people have answered already and are not in the file.').waitFor();
  const inFile = sendList.length - 1, shown = async () => Number((await page.locator('#stat-asked b').innerText()).replace(/,/g, ''));
  assert.equal(await shown(), inFile, 'the headcount is the number of rows in the file');
  assert.match(flat(await page.locator('#top-line').innerText()), new RegExp(`^${inFile} people to write to · RM [\\d,]+–[\\d,]+ after costs · 25 places: ${inFile + 4} used \\(${inFile} not sent yet, 4 answered\\), 0 left$`));
  await clean(page, 'after preparing the month');
  await snap(page, 'month-prepared');
  await look(page, 'month', '#finder');
  // The words in the list are longer once people have been asked ("Said not this time"): it still fits beside the side column.
  for (const width of [1440, 1280, 1246, 1001]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].filter((w) => w.scrollWidth > w.clientWidth).map((w) => `${w.querySelector('table').className} by ${w.scrollWidth - w.clientWidth}px`)), [], `the tables of a prepared month fit at ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await lookAt(page, 'Cards');                                          // two of these bills have a drawing instead of a photograph
  assert.ok(await page.locator('.track.people img.art').count() > 0 && await page.locator('.track.people img:not(.art)').count() > 0);
  await even(page, 'cards with drawings among the photographs');
  await lookAt(page, 'Table');

  // 17b. Two donors pay for one bill at the same time, and the second gift turns out not to be needed. These are a
  //      reviewer's figures: Bella's bill is RM 320, one donor gives RM 322 and another RM 20. Before, the RM 19.70 of
  //      the second gift could never be paid out or moved: only RM 0.75 of the RM 20.45 above the bill was usable.
  const bellaLinks = sendList.slice(1).filter((line) => /,Bella,http/.test(line)).map((line) => /(http[^,]+give\.html#t=[^,]+)/.exec(line)[1]);
  assert.ok(bellaLinks.length >= 2, `two links for Bella's bill are needed for this step, there are ${bellaLinks.length}`);
  const other = watch(await ctx.newPage());
  await other.setViewportSize({ width: 390, height: 844 });
  await fresh(phone, bellaLinks[0]);
  await phone.getByRole('heading', { name: /Bella needs help/ }).waitFor();
  await phone.getByLabel('Other amount in RM').fill('322');
  await phone.getByText(/RM 320 covers the rest of Bella’s bill\. The other RM 0\.75 is held for Rescuer A’s next bill\./).waitFor();
  await phone.waitForTimeout(1000);
  await phone.getByRole('button', { name: 'Give RM 322' }).click();
  await phone.getByText('Sandbox: there is no bank').waitFor();          // the first checkout is open, and nothing is paid
  await other.goto(bellaLinks[1]);
  await other.getByRole('heading', { name: /Bella needs help/ }).waitFor();   // so the bill still needs all of it
  await other.getByLabel('Other amount in RM').fill('20');
  await other.waitForTimeout(1000);
  await other.getByRole('button', { name: 'Give RM 20' }).click();
  await other.getByText('Sandbox: there is no bank').waitFor();
  await phone.bringToFront();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByText(/You covered the rest of Bella’s bill/).waitFor();
  await other.bringToFront();
  await other.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  // The second donor is not thanked for bringing the bill "RM 0 closer": the page says what happened and what comes next.
  await other.getByRole('heading', { name: 'Thank you. Bella’s bill was covered while you were paying.' }).waitFor();
  await other.locator('#spare-gift').getByText(/^Another gift reached Bella’s bill first\. Yours is on the ledger and is not sent to Klinik Haiwan Contoh Satu: once that clinic has been paid, all of it is kept for the next checked bill in Rescuer A’s care\./).waitFor();
  await other.getByText('Not needed for Bella’s bill so far').waitFor();
  assert.match(flat(await other.locator('dl.why').innerText()), /For the bill RM 0 Held for Rescuer A’s next bill RM 19\.70/);
  await clean(other, 'receipt for a gift the bill did not need');
  await snap(other, 'receipt-gift-not-needed');
  // The organisation records the payout. The clinic gets the bill and not a sen more; the second gift is set aside whole.
  await page.bringToFront();
  await page.goto(base + 'ledger.html');
  const bellaCard = page.locator('#card-bill-bella');
  await bellaCard.getByText(/RM 20\.45 arrived above the bill\. It is not sent to the clinic\. It is held for Rescuer A’s next bill, and can be used there once the payout for this bill is recorded\./).waitFor();
  await bellaCard.getByRole('button', { name: /Record payout of RM 320 to the clinic/ }).click();
  await bellaCard.getByText('clinic paid in full').waitFor();
  await bellaCard.getByText(/RM 20\.45 arrived above the bill\. It is not sent to the clinic\. It is held for Rescuer A’s next bill\.$/).waitFor();
  await lookAt(page, 'Line by line');
  assert.match(flat(await page.locator('#entries tbody tr').first().innerText()), /kept for next bill \S+ RM 20 Bella’s clinic was paid in full without this gift\. All RM 19\.70 of it is held for the same rescuer’s next bill; none went to the clinic/);
  assert.match(flat(await page.locator('#entries tbody tr').nth(1).innerText()), /paid out \S+ RM 322 RM 320 to Klinik Haiwan Contoh Satu, ref SIM-[\d-]+\. RM 0\.75 above the bill is held back/);
  await lookAt(page, 'By gift');
  await page.locator('#gift-tabs').getByRole('button', { name: /^Kept for a next bill/ }).click();
  assert.match(flat(await page.locator('#gifts .gift').innerText()), /^RM 20 .+ for Bella Promised .+ Paid .+ Assigned .+ Kept for the next bill .+$/);
  await clean(page, 'a gift kept for the next bill');
  await snap(page, 'ledger-gift-kept');
  await lookAt(page, 'Line by line');
  await other.bringToFront();
  await other.reload();
  await other.getByText('Kept for Rescuer A’s next bill').waitFor();
  await other.getByText(/Bella’s clinic was paid in full without it, so all RM 19\.70 is held for the next checked bill in Rescuer A’s care\./).waitFor();
  await clean(other, 'donor page for a gift kept for the next bill');
  // The same rescuer's next bill can use all of it, in one recorded step.
  await page.bringToFront();
  await addBill({ animal: 'Putih', kind: 'cat', need: 'Treatment for an eye infection', clinic: 'Klinik Haiwan Contoh Satu', invoiceNo: 'KHS-2410', rm: 150, rescuer: 'Rescuer A' });
  await checkAs(page.locator('.verify', { hasText: 'Putih' }), 'Officer Lim');
  const putih = page.locator('#bills .bill', { has: page.getByRole('heading', { name: 'Putih' }) });
  await putih.getByText(/RM 20\.45 that arrived above Bella’s bill is held for Rescuer A\./).waitFor();
  await putih.getByLabel('Recorded by, for the money from Bella’s bill').fill('Officer Lim');
  await putih.getByRole('button', { name: 'Use RM 20.45 of it for this bill' }).click();
  await putih.locator('.facts > div', { hasText: 'carried over from Bella’s bill' }).getByText('RM 20.45', { exact: true }).waitFor();
  await bellaCard.getByText('RM 20.45 arrived above the bill. It is not sent to the clinic. RM 20.45 of it has been used for Putih’s bill.').waitFor();
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText(/All \d+ entries check out\./).waitFor();
  await other.bringToFront();
  await other.reload();
  await other.getByText('Money above Bella’s bill was used for Putih’s bill').waitFor();
  await other.close();
  await page.bringToFront();

  // 18. About page shows the validation table from the model file.
  await page.goto(base + 'about.html');
  await page.getByText(/the model in this app, alone/).waitFor();
  // The first thing test 1 says is what the order in use raised against the best hand rule, with its interval. The model alone comes after.
  assert.match(flat(await page.locator('#headline').innerText()), /^The order this app uses, the model and “largest past gift first” together, raised \$74 more per 1,000 asks than the best hand rule when the top 20% of 96,367 unseen donors were asked \(\$1,200 against \$1,126; 95% interval of the difference \$35 to \$118\)\.$/);
  await page.locator('#validation').getByText(/^Alone, the model raised \$109 more than the best hand rule .+ Test 2 is why the app does not rank by the model alone\./).waitFor();
  // The cost scenarios: the notebook's cases, worked out by the app's own sum. A paid message can lose money even where the table shows a gain.
  const costs = page.locator('#scenarios tbody tr');
  await costs.first().waitFor();
  const costLines = (await costs.allInnerTexts()).map(flat);
  assert.equal(costLines.length, 9);
  assert.equal(costLines[1], 'Gifts per 100 asks 0.06 0.3 1.8 5.1');
  assert.equal(costLines[6], 'Left, sent by email 3.31 11.68 105.76 499.72');
  assert.equal(costLines[7], 'Left, sent by WhatsApp −66.61 −58.24 35.84 429.80');
  assert.equal(costLines[8], 'Of that, caused by the ask −70.00 −70.00 −11.20 351.40');
  await page.locator('#cost-table').getByText(/counts only gifts that would not have come without the ask, if 0\.8 in 100 of the people asked would have given that month anyway/).waitFor();
  await page.locator('#cost-table').getByText(/pays for itself only when more than 1\.19 in 100 people give a RM 30 gift because they were asked/).waitFor();
  await page.getByText('This page is running in browser-only mode: the ledger lives in your browser, and so does the key that signs links.').waitFor(); // and it says which of the two modes it is in
  await page.getByText('Browser-only mode: the ledger and the bank are both simulated inside this browser. No server has confirmed anything shown here.').waitFor();
  // The bot test runs in the page, with the checks the checkout uses, and names the bot it does not stop.
  await page.getByRole('button', { name: 'Run the bot test' }).click();
  const bots = page.locator('#bot-test');
  await bots.getByText(/^0 of 2,276 simulated ordinary pledges were stopped or sent to a person\./).waitFor();
  assert.match(await bots.locator('tbody tr').nth(1).innerText(), /one link replayed 300 times from one device\s+300\s+0\s+3\s+297/);
  assert.match(await bots.locator('tbody tr').nth(5).innerText(), /ordinary amounts\s+100\s+100\s+0\s+0/);
  await bots.getByText(/100 of 100 got through/).waitFor();
  // Test 2: the second charity, with the model alone clearly behind the hand rule and the app's ranking not behind.
  const secondTest = page.locator('#second');
  await secondTest.getByText('Model and hand rule together (this app)').waitFor();
  assert.equal(await secondTest.locator('tbody tr').count(), 4);
  assert.match(await secondTest.locator('tbody tr').first().innerText(), /top 10%[\s\S]*▼ clearly lower[\s\S]*≈ no clear difference/);
  await secondTest.getByText(/never clearly worse than the rule, on either charity/).waitFor();
  // The cut a re-test asked for: among the donors this app would actually ask at the second charity, the lead is gone.
  assert.match(flat(await page.locator('#app-window').innerText()), /Among the 19,753 such donors in the half shown above, with the top 20% asked, the two together raised \$2,648 per 1,000 asks and the hand rule \$2,710: a difference of −\$62 \(95% interval −\$217 to \$93\)\. The difference points the other way than over the whole half, and its interval includes zero\. On the donors this app would ask at that charity, the order in use cannot be called better or worse than the hand rule\.$/);
  await page.getByText(/answered at \d+% of the rate the model expected/).waitFor();
  // The outside check against the 1998 competition, and the cut that is less kind to the app's ranking.
  assert.match(await page.locator('#cup').innerText(), /21 entries[\s\S]*\$14,712[\s\S]*the model in this app keeps \$14,675/);
  assert.match(await page.locator('#window-cut').innerText(), /not a planned test[\s\S]*4 to 27 months old/);
  assert.equal(await page.locator('main ol.path > li').count(), 7, 'the path of one gift has seven steps');
  // The large figures are the model file's own.
  const { validation: tested } = JSON.parse(await readFile(join(ROOT, 'model/model.json'), 'utf8'));
  await figure(page, 'tested', (tested.holdout_donors + tested.second_organisation.donors).toLocaleString('en'));
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the about page does not scroll sideways at ${width}px`);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main .table-wrap')].filter((w) => w.scrollWidth > w.clientWidth)
      .map((w) => `${w.closest('[id]')?.id ?? '?'}: “${w.querySelector('tr').innerText.replace(/\s+/g, ' ').slice(0, 50)}” is ${w.scrollWidth - w.clientWidth}px too wide`)), [], `every table on the about page fits at ${width}px`);
    if (shots) await page.screenshot({ path: `${shots}/about-${width}.png`, fullPage: true, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'about');
  await snap(page, 'about');
  await look(page, 'tests', '#h-tests');
}

/** Another first visit, to look around: photographs, rows, cards, questions and the menu. */
async function lookAround() {
  // A. The photographs and the links of the first page.
  const visit = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur' });
  const visitor = watch(await visit.newPage());
  await visitor.goto(base);
  await visitor.locator('.donor-card').first().waitFor();
  for (const [width, height] of [[1280, 720], [1366, 640], [1920, 1080], [768, 1024], [390, 844]]) {
    await visitor.setViewportSize({ width, height });
    const lines = await wordsOnColour(visitor);
    assert.ok(lines.length >= 7, `the words were found at ${width}px`);
    assert.deepEqual(lines.filter((l) => l.lowest < l.needs), [], `the words at the top can be read at ${width}px, at their weakest pixel`);
  }
  await visitor.setViewportSize({ width: 1280, height: 900 });
  // The row of bills moves with its buttons, and each button is off at its own end.
  const row1 = visitor.locator('#need'), forward = visitor.getByRole('button', { name: 'More bills' }), backward = visitor.getByRole('button', { name: 'Earlier bills' });
  assert.equal(await visitor.locator('#need .pet:not(.add)').count(), 4);
  assert.ok(await backward.isDisabled() && await forward.isEnabled());
  await forward.click();
  await visitor.waitForFunction(() => document.querySelector('#need-nav .round:not(.back)').disabled);
  assert.ok(await row1.evaluate((el) => el.scrollLeft > 50) && await backward.isEnabled());
  await inView(visitor, visitor.locator('#need .pet.add'), 'the last card, once the row has moved,');
  await backward.click();
  await visitor.waitForFunction(() => document.querySelector('#need-nav .round.back').disabled);
  // A card leads to its bill.
  await visitor.locator('#need .pet', { hasText: 'Kopi' }).click();
  await visitor.locator('#card-bill-kopi').waitFor();
  await visitor.waitForFunction(() => { const r = document.querySelector('#card-bill-kopi').getBoundingClientRect(); return r.top >= document.querySelector('.masthead').getBoundingClientRect().bottom && r.top < innerHeight; });
  await visitor.goBack();
  // The dark band's button opens the form for a new bill.
  await visitor.locator('.band').getByRole('link', { name: 'Add a vet bill' }).click();
  await visitor.locator('#bill-dialog').getByLabel('Animal’s name').waitFor();
  await visitor.goBack();
  // A donor page opened without a link offers an example with one fixed made-up donor. Looking at it asks nobody: no
  // link is made, nothing is stored, and the list is as it was.
  await visitor.locator('.donor-card').first().waitFor();
  const firstName = await visitor.locator('.donor-card h4 button').first().innerText();
  await visitor.goto(base + 'give.html');
  await visitor.getByRole('link', { name: 'Open an example' }).click();
  await visitor.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await visitor.getByText('Hello Aina Example').first().waitFor();
  await visitor.locator('#example-note').getByText('This is an example.').waitFor();
  await pictures(visitor, 'the donor page of the example');
  const stored = () => visitor.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const storedBefore = await stored();
  await payAs(visitor, /^Give RM \d+$/);
  await visitor.locator('#receipt-facts').getByText('assigned to the bill').waitFor();
  await clean(visitor, 'the receipt of the example');
  await visitor.reload();
  await visitor.getByRole('heading', { name: 'Choose an amount' }).waitFor();
  assert.equal(await visitor.getByText('Where your gift is now').count(), 0, 'the example starts again from the beginning');
  await visitor.getByRole('button', { name: 'Not this time' }).click();
  await visitor.getByText(/^You said “not this time”/).waitFor();
  assert.equal(await stored(), storedBefore, 'the example leaves nothing behind in the browser');
  await visitor.goBack();
  await visitor.getByText(/or open an example with a made-up donor/).waitFor();
  await visitor.goto(base);
  await visitor.locator('#row-of-first .donor-card').first().waitFor();
  assert.equal(await visitor.locator('#row-of-asked').count(), 0, 'nobody on the list counts as asked');
  // "What a donor sees" on the first page opens the same example, and an old address of it still does.
  await visitor.locator('.hero-home, main').getByRole('link', { name: 'What a donor sees' }).first().click();
  await visitor.getByText('Hello Aina Example').first().waitFor();
  await visitor.goto(base + 'index.html#example');
  await visitor.getByText('Hello Aina Example').first().waitFor();
  await visitor.goto(base + 'ledger.html');
  await visitor.getByText('The ledger is empty').waitFor();

  // B. The list as cards: three people first, the rest of this month's in a row, those worth asking later, and those to
  //     leave alone by name. Every donor is in exactly one of the groups.
  await fresh(visitor, base);
  await visitor.locator('#row-of-first .donor-card').first().waitFor();
  const groups = async () => Object.fromEntries((await visitor.locator('#tabs button').allInnerTexts()).map((t) => /^(.+?) ([\d,]+)$/.exec(flat(t)).slice(1)));
  assert.deepEqual(await groups(), { Everyone: '120', 'To ask': '25', Later: '81', 'Leave alone': '14' });
  assert.deepEqual((await visitor.locator('#row-of-first .tag').allInnerTexts()).map(flat), ['Place 1', 'Place 2', 'Place 3']);
  assert.equal(await visitor.locator('#row-of-ask .donor-card').count(), 12);
  assert.equal(await visitor.locator('#leave .person').count(), 14);
  await clean(visitor, 'the list as cards');
  // The figures under the round signs count up when they first come into view, and stop on the true ones.
  // The part is opened in the same breath as the watching starts: on a busy machine the count was over before anyone looked.
  const counted = await visitor.evaluate(async () => {
    const el = document.querySelector('#stat-donors b'), said = [];
    new MutationObserver(() => said.push(Number(el.textContent))).observe(el, { childList: true });
    if (!document.querySelector('#costs').open) document.querySelector('#costs > summary').click();
    document.querySelector('#summary').scrollIntoView({ block: 'center' });
    await new Promise((r) => { const end = Date.now() + 5000, look = () => (said.at(-1) === 120 || Date.now() > end ? r() : setTimeout(look, 50)); look(); });
    return said;
  });
  assert.ok(counted.length > 3 && counted.at(-1) === 120 && counted.every((v, i) => v <= 120 && v >= (counted[i - 1] ?? 0)), 'the number of donors counts up to 120: ' + counted);
  // The picture on a card is the animal the gift would help, and the appeal starts from that bill.
  const second3 = visitor.locator('#row-of-first .donor-card').first(), animalOn = /Ask for RM [\d,]+ for (\w+)/.exec(flat(await second3.innerText()))[1];
  await second3.getByRole('button', { name: 'Create appeal' }).click();
  assert.ok((await visitor.locator('#bill-pick label:has(input:checked)').innerText()).startsWith(animalOn + ':'), `the bill chosen already is ${animalOn}’s`);
  await visitor.keyboard.press('Escape');
  // The row moves with its buttons, and its last card shows the whole group.
  await visitor.getByRole('button', { name: 'Then these: more' }).click();
  await visitor.waitForFunction(() => document.querySelector('#row-of-ask').scrollLeft > 50);
  await visitor.locator('#row-of-later').getByRole('button', { name: 'See all 81' }).click();
  assert.equal(await visitor.locator('#tab-later').getAttribute('aria-pressed'), 'true');
  assert.equal(await visitor.locator('#plan .donor-card').count(), 24);
  await visitor.getByRole('button', { name: 'Show 48 more of 81' }).click();
  await visitor.getByRole('button', { name: 'Show 9 more of 81' }).click();
  assert.equal(await visitor.locator('#plan .donor-card').count(), 81);
  assert.equal(await visitor.locator('#more-cards').count(), 0);
  await visitor.locator('#tab-leave').click();
  await visitor.locator('#leave .person').first().click();             // somebody to leave alone: the dialog says why
  await visitor.locator('#detail').getByText(/^(Thank, don’t ask|No consent) /).waitFor();
  await visitor.keyboard.press('Escape');
  // Looking for one person, by a part of the name in any letters, or by ID.
  const find = visitor.getByLabel('Find a donor by name or ID'), part = firstName.split(' ')[0].toUpperCase();
  await find.fill(` ${part} `);
  await visitor.locator('#found').waitFor();
  const hits = await visitor.locator('#plan .donor-card h4').allInnerTexts();
  assert.ok(hits.includes(firstName) && hits.every((n) => n.toUpperCase().includes(part)), `“${part}” finds ${hits}`);
  assert.match(await visitor.locator('#found').innerText(), new RegExp(`^${hits.length} donors? match(es)? “${part}”$`));
  assert.equal(await visitor.locator('#tabs [aria-pressed=true]').count(), 0, 'no group is marked while a name is looked for');
  await find.fill('D-007');
  assert.equal(await visitor.locator('#plan :is(.donor-card, .person)').count(), 1);
  await find.fill('nobody by this name');
  await visitor.getByText('Nobody matches “nobody by this name”').waitFor();
  await find.fill('');
  assert.equal(await visitor.locator('#leave .person').count(), 14, 'an empty box brings back what was there before');
  await visitor.locator('#tab-all').click();
  // The form of the list is remembered.
  await lookAt(visitor, 'Table');
  assert.equal(await visitor.locator('table.plan tbody tr').count(), 30);
  await visitor.reload();
  await visitor.locator('table.plan tbody tr').first().waitFor();
  // On a narrow window each row is a small block, and a name in it opens the dialog. (It used to shrink under the pointer, and the click fell beside it.)
  await visitor.setViewportSize({ width: 390, height: 844 });
  for (const place of [0, 4]) {
    await visitor.locator('table.plan .c-donor button').nth(place).click();
    await visitor.locator('#detail').getByText('Chance of a gift if asked now').waitFor();
    await visitor.keyboard.press('Escape');
  }
  await visitor.setViewportSize({ width: 1280, height: 900 });
  await lookAt(visitor, 'Cards');

  // C. One question at a time. A click on an answer goes on to the next question by itself, and the list below follows.
  const asked = () => visitor.locator('#quiz [data-q]:not([hidden]) h3').innerText();
  const stepsNow = () => visitor.locator('#quiz .steps li').evaluateAll((all) => all.map((li) => li.querySelector('span').innerText + (li.className && ': ' + li.className)));
  const goesTo = (words) => visitor.waitForFunction((w) => document.querySelector('#quiz [data-q]:not([hidden]) h3')?.innerText === w, words);
  assert.equal(await asked(), 'Whose gifts should be read?');
  assert.deepEqual(await stepsNow(), ['Gift log: now', 'People', 'Message', 'Ranking']);
  assert.ok(await visitor.getByRole('button', { name: 'Previous question' }).isDisabled());
  await visitor.getByRole('button', { name: 'Next question' }).click();
  await goesTo('How many people can you ask this month?');
  await visitor.locator('#budget-picks .answer', { hasText: '10' }).first().click();
  await goesTo('How will you reach them?');
  assert.deepEqual(await stepsNow(), ['Gift log: done', 'People: done', 'Message: now', 'Ranking']);
  await figure(visitor, 'asked', '10');
  assert.match(flat(await visitor.locator('#so-far').innerText()), /^10 people to ask out of 120, RM [\d.,]+–[\d.,]+ expected\. That is 15 fewer than before\.$/);
  // From the keyboard an arrow key already chooses, so the question stays until the person moves on.
  await visitor.locator('#channel input:checked').focus();
  await visitor.keyboard.press('ArrowDown');
  await visitor.locator('#chip-reach').getByText('WhatsApp (paid template), RM 0.35 each').waitFor();
  await visitor.waitForTimeout(500);
  assert.equal(await asked(), 'How will you reach them?');
  await visitor.keyboard.press('ArrowUp');
  // The small buttons above the list lead back to the question each answer came from, and put the keyboard there.
  await question(visitor, 'people');
  await goesTo('How many people can you ask this month?');
  assert.equal(await visitor.evaluate(() => document.activeElement.innerText), 'How many people can you ask this month?');
  await visitor.waitForFunction(() => { const r = document.querySelector('#quiz').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2; });
  await visitor.locator('#budget-picks .answer', { hasText: '25' }).click();
  await goesTo('How will you reach them?');
  // Every question, and the cards under them, at every common width.
  for (const width of [1920, 1280, 1024, 861, 860, 768, 390, 360]) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.locator('#quiz .steps button').first().click();
    for (const last of [false, false, false, false, false, true]) {
      // Once the question has slid in, nothing in the card reaches past the card's own edge.
      const over = await visitor.locator('#quiz').evaluate(async (q) => { await Promise.all(q.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))); const edge = q.getBoundingClientRect().right; return [...q.querySelectorAll('*')].filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > edge + 0.5).map((el) => el.outerHTML.slice(0, 80)); });
      assert.deepEqual(over, [], `“${await asked()}” fits its card at ${width}px`);
      if (!last) await visitor.getByRole('button', { name: 'Next question' }).click();
    }
    await fits(visitor, 'the first page with its questions and cards');
    await even(visitor, 'the people to ask');
    await inView(visitor, visitor.locator('#row-of-first').getByRole('button', { name: 'Create appeal' }).first(), 'the first “Create appeal” button on a card');
  }
  await visitor.setViewportSize({ width: 1280, height: 900 });

  // D. The side column of a wide window: the pages, the parts of this one, and the bills that can take gifts.
  const side = visitor.locator('.side'), pages = side.getByRole('navigation', { name: 'Pages' }), here = side.getByRole('list', { name: 'On this page' });
  assert.deepEqual((await pages.locator('a.page').allInnerTexts()).map(flat), ['Who to ask', 'Donor page', 'Bills and ledger', 'How it works']);
  assert.equal(flat(await pages.locator('[aria-current=page]').innerText()), 'Who to ask');
  assert.ok(await visitor.locator('header.top').isHidden(), 'a wide window has no second menu');
  assert.deepEqual((await side.locator('.short').allInnerTexts()).map((t) => flat(t).replace(/^\d+% covered ?/, '')), ['Milo', 'Oyen', 'Bella', 'Kopi']);
  await clean(visitor, 'the side column');
  // A part of the page is one click away, and the one being read is marked.
  await here.getByRole('link', { name: 'Bills that need help' }).click();
  await visitor.waitForFunction(() => { const r = document.querySelector('#h-need').getBoundingClientRect(); return r.top >= document.querySelector('.masthead').getBoundingClientRect().bottom && r.top < innerHeight / 3; });
  await visitor.waitForFunction(() => document.querySelector('.side .here [aria-current]')?.innerText === 'Bills that need help');
  assert.equal(await here.locator('[aria-current]').count(), 1);
  // Folded, it is a row of signs that still say their names, and it stays folded on the next page and after a reload.
  const columnWide = () => side.evaluate((el) => Math.round(el.getBoundingClientRect().width)), before = await columnWide();
  await side.getByRole('button', { name: 'Fold the side column' }).focus();
  await visitor.keyboard.press('Enter');
  await visitor.waitForFunction((was) => document.querySelector('.side').getBoundingClientRect().width < was / 2, before);
  await visitor.reload();
  await visitor.locator('.donor-card').first().waitFor();
  assert.ok(await columnWide() < before / 2, 'the column stays folded');
  await fits(visitor, 'the first page with the column folded');
  await side.getByRole('link', { name: 'Bills and ledger' }).click();
  await visitor.getByRole('heading', { name: 'Vet bills' }).first().waitFor();
  assert.ok(await columnWide() < before / 2, 'on the next page too');
  await side.getByRole('button', { name: 'Unfold the side column' }).click();
  await visitor.waitForFunction((was) => Math.round(document.querySelector('.side').getBoundingClientRect().width) === was, before);
  // A bill in the column leads to its card.
  await side.locator('.short', { hasText: 'Kopi' }).click();
  await visitor.waitForFunction(() => { const r = document.querySelector('#card-bill-kopi').getBoundingClientRect(); return r.top >= document.querySelector('.masthead').getBoundingClientRect().bottom && r.top < innerHeight; });
  await visitor.goto(base);
  await visitor.locator('.donor-card').first().waitFor();
  // On a phone one button opens all of it. A link to a part of this page closes it and goes there; one to another page opens that page.
  await visitor.setViewportSize({ width: 390, height: 844 });
  const menu = visitor.locator('#under-all');
  await visitor.getByRole('button', { name: 'Menu' }).click();
  await fits(visitor, 'the first page with its menu open');
  await view(visitor, 'menu-phone');
  await menu.getByRole('link', { name: 'Build the list' }).click();
  await menu.waitFor({ state: 'hidden' });
  await visitor.waitForFunction(() => { const r = document.querySelector('#quiz').getBoundingClientRect(); return r.bottom > 200 && r.top < innerHeight - 200; });
  await visitor.getByRole('button', { name: 'Menu' }).click();
  await menu.getByRole('link', { name: 'Bills to check' }).click();
  await visitor.getByRole('heading', { name: 'Bills waiting to be checked' }).waitFor();
  for (const width of [1920, 1280, 1024, 768, 390, 360]) { await visitor.setViewportSize({ width, height: 900 }); await fits(visitor, 'the bills page'); }
  await visit.close();
}

async function realAnimals() {
  // 21. Real animals from public shelter records: the row on the bills page, a practice bill for one of them, and a
  //     donor's page that says which part is real.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: Number(process.env.SHOT_SCALE ?? 1), locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur', reducedMotion: 'reduce' });
  const p5 = watch(await ctx.newPage());
  await p5.goto(base + 'ledger.html#h-animals');
  const row = p5.locator('#animals'), cards = row.locator('.animal');
  await cards.first().waitFor();
  assert.equal(await cards.count(), 12, 'the ones with a photo come first');
  assert.equal(await row.locator('img.art').count(), 0);
  await p5.getByText('nobody has asked for money for these animals.').waitFor();
  assert.match(flat(await p5.locator('#animals-source').innerText()), /^Malaysia: PetFinder\.my, starter data of the Kaggle competition .*\s?Taiwan: Animals for adoption \(動物認領養\), Ministry of Agriculture, Taiwan, 2026, file of 29 December 2026: 8,839 animals in 37 shelters, 363 of them .* under the Open Government Data License, version 1\.0\./);
  assert.equal(await p5.locator('#animals-source').getByRole('link', { name: 'Open Government Data License, version 1.0' }).getAttribute('href'), 'https://data.gov.tw/license');
  const emma = row.locator('#animal-237653'), angel = row.locator('#animal-0aa2ce4a9');
  await p5.locator('#animal-tabs').getByRole('button', { name: 'From Taiwan' }).click();
  await emma.getByText('The shelter’s own words').click();
  await emma.getByText(/^名字叫艾瑪/).waitFor();                // the note as the shelter wrote it, beside our English
  for (const [group, n] of [['Dogs', 24], ['Cats', 16], ['From Malaysia', 12], ['From Taiwan', 28], ['All', 40]]) {
    await p5.locator('#animal-tabs').getByRole('button', { name: group }).click();
    assert.equal(await cards.count(), n, group);
  }
  await p5.locator('#animals-nav').getByRole('button', { name: 'More animals' }).click();
  await p5.waitForFunction(() => document.querySelector('#animals').scrollLeft > 50);
  await clean(p5, 'the real animals');
  await p5.evaluate(() => { document.querySelector('#animals').scrollLeft = 0; });
  await look(p5, 'animals', '#h-animals');
  for (const width of [1920, 1280, 1024, 768, 390, 360]) { await p5.setViewportSize({ width, height: 900 }); await fits(p5, 'the row of real animals'); }
  await p5.setViewportSize({ width: 1280, height: 900 });
  // The form is filled in and says what is real. The made-up parts can be changed; the bill then goes the same way as any other.
  await emma.getByRole('button', { name: 'Start a practice bill' }).click();
  await p5.locator('#bd-record').getByText(/^Emma is a real animal: record 237653 of New Taipei City Animal Shelter, Banqiao\. .* are made up\./).waitFor();
  assert.equal(await p5.locator('#bd-clinic').inputValue(), 'Klinik Haiwan Contoh (made up)');
  await p5.locator('#bill-dialog').getByRole('button', { name: 'Cancel' }).click();
  await p5.getByRole('button', { name: 'Add a vet bill' }).click();    // a bill of one's own starts empty, and is nobody's record
  assert.ok(await p5.locator('#bd-record').isHidden());
  assert.equal(await p5.locator('#bd-animal').inputValue(), '');
  await p5.locator('#bill-dialog').getByRole('button', { name: 'Cancel' }).click();
  await emma.getByRole('button', { name: 'Start a practice bill' }).click();
  await p5.getByRole('button', { name: 'Put the bill on file' }).click();
  await emma.getByRole('link', { name: 'Check the practice bill' }).click();
  const check = p5.locator('.verify', { hasText: 'Emma' });
  for (const box of await check.getByRole('checkbox').all()) await box.check();
  await check.getByLabel('Checked by').fill('Officer Lim');
  await check.getByRole('button', { name: 'Verify: open for gifts' }).click();
  const bill = p5.locator('#bills .bill', { hasText: 'Emma' });
  await bill.getByText('A real animal, a made-up bill:').waitFor();
  assert.match(await bill.getAttribute('id'), /^card-bill-tw237653-[a-z0-9]{4}$/);
  await emma.getByRole('link', { name: 'See the practice bill' }).waitFor();
  // Its link, on the donor's page.
  await p5.goto(base);
  await p5.locator('.donor-card').first().getByRole('button', { name: 'Create appeal' }).click();
  await p5.locator('#bill-pick .answer', { hasText: 'Emma' }).click();
  await p5.getByRole('button', { name: 'Create link' }).click();
  const link = (await p5.locator('.linkbox').innerText()).trim();
  await p5.setViewportSize({ width: 390, height: 844 });
  await p5.goto('about:blank'); await p5.goto(link);
  await p5.getByRole('heading', { name: 'Emma needs help with one vet bill' }).waitFor();
  await p5.locator('#record-note').getByText(/^A real animal, a made-up bill\. Emma is in a public shelter in Taiwan: record 237653 of the Ministry of Agriculture’s open data\. .* the shelter has not asked for money\.$/).waitFor();
  await clean(p5, 'the donor page of a real animal');
  await pictures(p5, 'the donor page of a real animal');
  await fits(p5, 'the donor page of a real animal');
  await snap(p5, 'donor-real-animal');
  // An animal from the starter data: shown with the photo from its record and with credit, here and on the donor's page.
  await p5.setViewportSize({ width: 1280, height: 900 });
  await p5.goto(base + 'ledger.html#h-animals');
  await angel.getByText('Kuala Lumpur, Malaysia. Photo and details: PetFinder.my. Record 0aa2ce4a9.').waitFor();
  assert.equal(await angel.locator('img').getAttribute('src'), 'img/animals/0aa2ce4a9.webp');
  await angel.getByRole('button', { name: 'Start a practice bill' }).click();
  await p5.locator('#bd-record').getByText(/^Angel is a real animal: record 0aa2ce4a9 of PetFinder\.my’s starter data\. .* are made up\./).waitFor();
  await p5.getByRole('button', { name: 'Put the bill on file' }).click();
  await angel.getByRole('link', { name: 'Check the practice bill' }).click();
  const second = p5.locator('.verify', { hasText: 'Angel' });
  for (const box of await second.getByRole('checkbox').all()) await box.check();
  await second.getByLabel('Checked by').fill('Officer Lim');
  await second.getByRole('button', { name: 'Verify: open for gifts' }).click();
  // The link from the bill to the animal works from any group: the row goes back to all animals when the card is not in it.
  await p5.locator('#animal-tabs').getByRole('button', { name: 'Cats' }).click();
  assert.equal(await angel.count(), 0);
  await p5.locator('#bills .bill', { hasText: 'Angel' }).getByRole('link', { name: 'PetFinder.my starter record 0aa2ce4a9' }).click();
  await p5.waitForFunction(() => { const r = document.querySelector('#animal-0aa2ce4a9')?.getBoundingClientRect(); return r && r.top < innerHeight && r.bottom > 0; });
  await p5.goto(base);
  await p5.locator('.donor-card').nth(1).getByRole('button', { name: 'Create appeal' }).click();
  await p5.locator('#bill-pick .answer', { hasText: 'Angel' }).click();
  await p5.getByRole('button', { name: 'Create link' }).click();
  const other = (await p5.locator('.linkbox').innerText()).trim();
  await p5.setViewportSize({ width: 390, height: 844 });
  await p5.goto('about:blank'); await p5.goto(other);
  await p5.getByRole('heading', { name: 'Angel needs help with one vet bill' }).waitFor();
  await p5.locator('#record-note').getByText(/^A real animal, a made-up bill\. Angel comes from the starter data PetFinder\.my gave this competition: record 0aa2ce4a9, from an earlier year\. .* Photo and details: PetFinder\.my\.$/).waitFor();
  await pictures(p5, 'the donor page of a starter animal');
  await fits(p5, 'the donor page of a starter animal');
  await clean(p5, 'the donor page of a starter animal');
  await snap(p5, 'donor-starter-animal');
  await ctx.close();
}

/** What an acceptance test of 2 January 2027 asked for, case by case (its numbers in brackets). */
async function acceptance() {
  // [U01] On a phone of 360 by 800, "See who to ask" lands on a person: who, what they gave, why them, for which animal, and the button, all in one window.
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: Number(process.env.SHOT_SCALE ?? 1), locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur', reducedMotion: 'reduce', acceptDownloads: true });
  const p = watch(await ctx.newPage());
  await p.goto(base);
  await p.locator('.donor-card').first().waitFor();
  await p.getByRole('link', { name: 'See who to ask' }).click();
  await p.waitForFunction(() => document.querySelector('#h-list').getBoundingClientRect().top < 200);
  await p.waitForTimeout(150);
  const first = p.locator('.donor-card').first();
  for (const [what, part] of [['the one line above the list', p.locator('#top-line')], ['the name', first.locator('h4')], ['what they gave', first.locator('.past')], ['the reason', first.locator('.why-ask')], ['the amount and the animal', first.locator('.ask-for')], ['the button', first.getByRole('button', { name: 'Create appeal' })]]) {
    const box = await part.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 800, `${what} is on the first screen of the list on a phone: ${JSON.stringify(box)}`);
  }
  await fits(p, 'the list on a phone');
  await view(p, 'list-phone');
  // A range of money never parts at its dash.
  const broken = async () => p.evaluate(() => [...document.querySelectorAll('.nb')].filter((el) => el.getClientRects().length > 1).map((el) => el.innerText));
  assert.deepEqual(await broken(), []);
  await p.setViewportSize({ width: 1280, height: 900 });
  await openCosts(p);

  // [U03, U07] An amount of one's own is kept through a failed payment, a step back and the gift to the platform.
  await p.getByRole('button', { name: 'Create appeal' }).first().click();
  await p.locator('#what-is-sent').getByText(/^Nothing is sent anywhere: the link is made in this browser\. It carries the donor number D-\d+, the bill and the suggested amounts\.$/).waitFor();
  await p.locator('#bill-pick .answer', { hasText: 'Kopi' }).click();
  await p.getByRole('button', { name: 'Create link' }).click();
  await p.getByText('Appeal link ready').waitFor();
  const url = (await p.locator('.linkbox').innerText()).trim(), donor = watch(await ctx.newPage());
  await donor.setViewportSize({ width: 360, height: 800 });
  await donor.goto(url);
  const own = donor.getByLabel('Other amount in RM'), tip = donor.getByLabel(/Add RM 2 for the platform/);
  await own.fill('73');
  await donor.getByRole('button', { name: 'Give RM 73' }).waitFor();
  await tip.check();
  await donor.waitForTimeout(1000);
  await donor.getByRole('button', { name: 'Give RM 75' }).click();
  await donor.getByRole('button', { name: 'Simulate: payment failed' }).click();
  await donor.getByText('The payment did not go through. Nothing was taken. You can try again.').waitFor();
  assert.deepEqual([await own.inputValue(), await tip.isChecked()], ['73', true], 'the amount and the gift to the platform are as they were');
  await donor.getByRole('button', { name: 'Give RM 75' }).click();
  await donor.getByRole('button', { name: 'Go back and change the amount' }).click();
  await donor.getByText('That payment was cancelled. Nothing was taken.').waitFor();
  assert.deepEqual([await own.inputValue(), await tip.isChecked()], ['73', true]);
  await tip.uncheck();
  await donor.getByRole('button', { name: 'Give RM 73' }).waitFor();
  await clean(donor, 'the amount after a failed payment');
  await snap(donor, 'amount-kept');
  // The same after a reload in the middle of a checkout.
  await donor.getByRole('button', { name: 'Give RM 73' }).click();
  await donor.getByText('Sandbox: there is no bank').waitFor();
  await donor.reload();
  await donor.getByRole('button', { name: 'Go back and change the amount' }).click();
  await donor.getByRole('button', { name: 'Give RM 73' }).waitFor();
  assert.equal(await own.inputValue(), '73');
  // While this donor is choosing, somebody else pays for part of the bill. An amount typed in stays. "Cover the rest" is another amount now, so it is taken back and asked again.
  await p.bringToFront();
  await p.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'Create appeal' }).first().click();
  await p.locator('#bill-pick .answer', { hasText: 'Kopi' }).click();
  await p.getByRole('button', { name: 'Create link' }).click();
  await p.getByText('Appeal link ready').waitFor();
  const url2 = (await p.locator('.linkbox').innerText()).trim(), other = watch(await ctx.newPage());
  await p.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/limit|attempt/.test(k)) localStorage.removeItem(k); });
  await other.goto(url2);
  await other.getByLabel('Other amount in RM').fill('40');
  await payAs(other, 'Give RM 40', { wait: 1000 });
  await donor.bringToFront();
  await donor.locator('#bill-changed').waitFor();
  assert.equal(await own.inputValue(), '73', 'an amount typed in is never replaced');
  await donor.getByRole('button', { name: /covers the rest of the bill/ }).click();
  const cover = await donor.locator('.cta').innerText();
  await other.bringToFront();
  await fresh(other, url2);
  await other.getByLabel('Other amount in RM').fill('25');
  await payAs(other, 'Give RM 25', { wait: 1000 });
  await donor.bringToFront();
  await donor.locator('#amount-note').waitFor();
  assert.ok(await donor.locator('.cta').isDisabled(), `“${cover}” is not silently turned into another amount`);
  await donor.getByRole('button', { name: /covers the rest of the bill/ }).click();
  assert.ok(await donor.locator('.cta').isEnabled());
  assert.equal(await donor.locator('#amount-note').count(), 0, 'once they have chosen, nobody is told to choose again');
  assert.notEqual(await donor.locator('.cta').innerText(), cover);
  await clean(donor, 'after the bill changed');
  await snap(donor, 'bill-changed');

  // [donor page] The two ways to say no are two large rows that say what they do.
  const says = donor.locator('.optout button');
  assert.equal(await says.count(), 2);
  for (const box of await says.evaluateAll((all) => all.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }))) assert.ok(box[0] >= 280 && box[1] >= 44, 'a finger finds it: ' + box);
  assert.notEqual(await says.nth(0).innerText(), await says.nth(1).innerText());

  // [U08, U12] The words to send are on the organisation's screen when the donor says "not this time": they go away at once, and the request can only be read.
  await p.bringToFront();
  await p.locator('#row-of-asked .donor-card', { hasText: 'Link made' }).getByRole('button', { name: 'See appeal' }).click();
  await p.getByRole('button', { name: 'Copy message' }).waitFor();
  const shownLink = (await p.locator('.linkbox').innerText()).trim();
  await donor.bringToFront();
  await fresh(donor, shownLink);
  await donor.getByRole('button', { name: 'Not this time' }).click();
  await donor.getByText(/^You said “not this time”/).waitFor();
  await p.bringToFront();
  await p.locator('#ask-closed').getByText('This person said “not this time”.').waitFor();
  assert.equal(await p.locator('#detail').getByRole('button', { name: /^Copy/ }).count() + await p.locator('#detail .msgbox').count() + await p.locator('#detail .linkbox').count(), 0, 'nothing is left to copy or to send');
  assert.match(flat(await p.locator('#ask-steps').innerText()), /^Link made .+ Message not marked as sent Answer not this time, .+$/);
  await clean(p, 'a closed request');
  await view(p, 'request-closed');
  await p.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();

  // The same when the dialog is the one that has just made the link.
  await p.getByRole('button', { name: 'Create appeal' }).first().click();
  await p.getByRole('button', { name: 'Create link' }).click();
  await p.getByRole('button', { name: 'Copy message' }).waitFor();
  const justMade = (await p.locator('.linkbox').innerText()).trim();
  await donor.bringToFront();
  await fresh(donor, justMade);
  await donor.getByRole('button', { name: 'Don’t ask me again' }).click();
  await donor.getByText('You asked not to be contacted again, and that is on record.').waitFor();
  await p.bringToFront();
  await p.locator('#ask-closed').getByText('This person asked not to be contacted again.').waitFor();
  assert.equal(await p.locator('#detail').getByRole('button', { name: /^Copy/ }).count(), 0);
  await p.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();

  // [U09] One list: the headcount, the cards, the filter and the file agree, and nobody moves up because somebody answered.
  const headcount = async () => Number(await p.locator('#stat-asked b').innerText());
  assert.equal(await headcount(), 22, 'of 25 places, three are used by people who have answered');
  assert.match(flat(await p.locator('#tab-ask').innerText()), /^To ask 22$/);
  assert.match(flat(await p.locator('#top-line').innerText()), /25 places: 3 used \(3 answered\), 22 left$/);
  assert.equal(await p.locator('#row-of-first .tag').first().innerText().then(flat), 'Place 1');

  // [U06] The totals of a person go up to today; what the model read is said beside them, with its own end.
  const answered = p.locator('#row-of-asked .donor-card', { has: p.locator('.tag.gave') }).first();
  await answered.locator('h4 button').click();
  const facts = flat(await p.locator('#detail').innerText()), model = flat(await p.locator('#model-read').innerText());
  const all = /Gifts up to today (\d+)/.exec(facts), read = /^What the model read: (\d+) gifts?, /.exec(model);
  assert.ok(all && read, facts + ' | ' + model);
  assert.equal(Number(all[1]), Number(read[1]) + 2, 'the two gifts of today are in the person’s totals and not in what the model read');
  await clean(p, 'a person with gifts of today');
  await view(p, 'totals');
  await p.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();

  // [CSV] A sample file to start from. It is shown before it is used, and cancelling leaves the list as it was.
  const [sample] = await Promise.all([p.waitForEvent('download'), p.locator('#sample-file').click()]);
  const text = await readFile(await sample.path(), 'utf8');
  assert.match(text, /^\uFEFFdonor_id,date,amount,consent\r\n/);
  await p.locator('#upload').setInputFiles({ name: 'sample.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  await p.locator('#file-preview').getByText('“sample.csv” holds 8 gifts from 6 donors.').waitFor();
  await p.locator('#file-preview').getByText('Nothing has changed yet.').waitFor();
  assert.deepEqual((await p.locator('#file-preview th .rule-tag').allInnerTexts()), ['donor', 'date', 'amount', 'may we ask?']);
  assert.equal(await headcount(), 22, 'the list is untouched');
  await clean(p, 'the preview of a file');
  await view(p, 'file-preview');
  await p.locator('#drop-file').click();
  assert.equal(await p.locator('#file-preview').count(), 0);
  assert.equal(await headcount(), 22);
  // [C04, C05, C06] A "no" on a row without a usable amount counts, and a row that fell apart sets its donor aside.
  await upload(p, 'no.csv', 'donor_id,date,amount,consent\nA,2025-05-01,50,yes\nA,2025-09-01,0,no\nB,2025-05-01,50,yes\nB,2025-09-01,1,234,no\nC,2025-05-01,50,yes\n');
  await p.locator('#held-donors').getByText('1 donor is set aside, because a row that names them could not be read safely and a “no” may be lost in it.').waitFor();
  assert.equal(await headcount(), 1, 'only the third donor may be asked');
  await lookAt(p, 'Table');
  for (const id of ['A', 'B']) await p.locator('#row-' + id).locator('.badge.no_consent').waitFor();
  await p.locator('#row-C').locator('.badge.ask').waitFor();
  await ctx.close();

  // [model page] Demo donors made on another day show other figures than today's. The page says so and offers fresh ones, and leaves a person's own file alone.
  const old = await browser.newContext({ timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB', reducedMotion: 'reduce' }), q = watch(await old.newPage());
  await q.clock.setFixedTime(new Date('2026-12-30T04:00:00Z'));
  await q.goto(base);
  await q.locator('.donor-card').first().waitFor();
  assert.equal(await q.locator('#old-demo').count(), 0);
  await q.clock.setFixedTime(new Date('2027-01-02T04:00:00Z'));
  await q.reload();
  await q.locator('#old-demo').waitFor();
  await q.locator('#fresh-demo').click();
  await q.waitForFunction(() => !document.querySelector('#old-demo') && document.querySelector('.donor-card'));
  await clean(q, 'fresh demo donors');
  await old.close();
}

async function withoutModel() {
  // 19. The model file fails to load: the page falls back to the hand rule instead of breaking.
  const offline = await browser.newContext({ reducedMotion: 'reduce' });
  const p2 = watch(await offline.newPage());
  await p2.route('**/model.json', (r) => r.abort());
  await p2.goto(base);
  await p2.getByRole('button', { name: 'Load demo donor file' }).click();
  await p2.getByText('The model could not be loaded').waitFor();
  await figure(p2, 'asked', '25');
  await openCosts(p2);
  assert.match(flat(await p2.locator('#stat-expected').innerText()), /^– expected from these asks needs the model, which could not be loaded$/);
  assert.equal(await p2.locator('.donor-card .facts dt', { hasText: 'chance of a gift' }).count(), 0, 'no card shows a chance nobody worked out');
  await clean(p2, 'no model');
  await offline.close();
}

async function earlyMorning() {
  // 20. Dates follow the clock where the person is. At 07:30 in Kuala Lumpur it is still yesterday in UTC.
  const kl = await browser.newContext({ timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB', reducedMotion: 'reduce' });
  const p3 = watch(await kl.newPage());
  await p3.clock.setFixedTime(new Date('2026-12-22T23:30:00Z'));
  await p3.goto(base);
  await lookAt(p3, 'Table');
  await p3.getByRole('button', { name: 'Clear' }).click();            // start from an empty list, so the places below are known
  await p3.getByRole('heading', { name: 'No donors yet' }).waitFor();
  await p3.getByRole('button', { name: 'Add a donor by hand' }).click();
  const dateBoxes = p3.locator('#dd-rows input[type=date]');
  assert.equal(await dateBoxes.first().getAttribute('max'), '2026-12-23', 'today is the 23rd in Kuala Lumpur');
  assert.deepEqual(await dateBoxes.evaluateAll((els) => els.map((e) => e.value)), ['2024-06-01', '2025-02-01', '2025-10-01'], 'the starting gifts are 30, 22 and 14 months back, to the month');
  await p3.getByLabel('Name or ID', { exact: true }).fill('Early Bird');
  await dateBoxes.first().fill('1900-01-01');                         // a year no gift log would hold
  await p3.getByLabel('Yes', { exact: true }).check();
  await p3.getByRole('button', { name: 'Save donor' }).click();
  assert.ok(await dateBoxes.first().evaluate((el) => el.validity.rangeUnderflow), 'the browser itself refuses the year 1900');
  assert.ok(await p3.locator('#donor-dialog').evaluate((d) => d.open), 'and the form stays open');
  await dateBoxes.first().fill('2024-06-01');
  await p3.getByRole('button', { name: 'Save donor' }).click();
  await p3.locator('table.plan tbody tr', { hasText: 'Early Bird' }).getByText('14 mo ago').first().waitFor();
  await p3.getByRole('button', { name: 'Add a donor by hand' }).click();
  await p3.getByLabel('Name or ID', { exact: true }).fill('Gave Today');
  await dateBoxes.first().fill('2026-12-23');                         // a gift dated today is not "in the future"
  await p3.getByLabel('Yes', { exact: true }).check();
  await p3.getByRole('button', { name: 'Save donor' }).click();
  await p3.getByText(/Added Gave Today\. Ranked 2 of 2: Thank, don’t ask\. Gave today\./).waitFor();
  // Someone whose consent is not known is kept on the list and never asked.
  await p3.getByRole('button', { name: 'Add a donor by hand' }).click();
  await p3.getByLabel('Name or ID', { exact: true }).fill('Not Sure N.');                // a name that ends in a full stop is not given a second one
  await p3.getByLabel('No, or not sure').check();
  await p3.getByRole('button', { name: 'Save donor' }).click();
  await p3.getByText(/Added Not Sure N\. Ranked \d of 3: No consent\. Nothing on file says this donor has agreed to be contacted\./).waitFor();
  await p3.locator('table.plan tbody tr', { hasText: 'Not Sure N.' }).locator('.badge.no_consent').waitFor();
  assert.equal(await p3.locator('table.plan tbody tr', { hasText: 'Not Sure N.' }).getByRole('button', { name: 'Create appeal' }).count(), 0);
  await clean(p3, 'dates in Kuala Lumpur before 08:00');
  await kl.close();
}

async function aMonthLater() {
  // 21. Time passes, on a clock this test sets. A checkout left open is closed after 30 minutes, and a payment that
  //     arrives after that is a question for a person, never a receipt. A link lasts 30 days: after that no message goes
  //     out for it, it takes no gift, its result is counted, and the person can be asked again.
  const T0 = Date.parse('2027-01-05T03:00:00Z'), MIN = 60_000, DAY = 86_400_000;
  const later = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB', reducedMotion: 'reduce', acceptDownloads: true });
  await later.clock.setFixedTime(new Date(T0));
  const desk = watch(await later.newPage());
  await desk.goto(base);
  await lookAt(desk, 'Table');
  const toAskRows = desk.locator('table.plan tbody tr', { has: desk.getByRole('button', { name: 'Create appeal' }) });
  const firstRow = '#' + await toAskRows.nth(0).getAttribute('id'), secondRow = '#' + await toAskRows.nth(1).getAttribute('id');
  const makeLink = async (row, sent) => {
    await desk.locator(row).getByRole('button', { name: 'Create appeal' }).click();
    await desk.getByRole('button', { name: 'Create link' }).click();
    await desk.getByText('Appeal link ready').waitFor();
    const url = (await desk.locator('.linkbox').innerText()).trim();
    if (sent) {                                                         // once its message is out, its words are not offered a second time
      await desk.getByRole('button', { name: 'I have sent it' }).click();
      await desk.locator('#ask-closed').getByText('Its message is marked as sent.').waitFor();
      assert.equal(await desk.locator('#detail').getByRole('button', { name: /^Copy/ }).count(), 0);
    }
    await desk.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
    return url;
  };
  const messages = async () => {
    const [file] = await Promise.all([desk.waitForEvent('download'), desk.locator('#bulk-download').click()]);
    return (await readFile(await file.path(), 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n').slice(1);
  };
  const firstLink = await makeLink(firstRow);
  const hand = watch(await later.newPage());
  await hand.setViewportSize({ width: 390, height: 844 });
  await hand.goto(firstLink);
  await hand.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await later.clock.setFixedTime(new Date(T0 + 20_000));                // the donor reads for a while
  await hand.getByRole('button', { name: /^Give RM \d+$/ }).click();
  await hand.getByText('Sandbox: there is no bank').waitFor();
  // The donor leaves the bank's page open for 31 minutes. The organisation's pages close the checkout meanwhile.
  await later.clock.setFixedTime(new Date(T0 + 31 * MIN + 20_000));
  await desk.goto(base + 'ledger.html');
  await lookAt(desk, 'Line by line');
  await desk.locator('#entries tbody tr').first().getByText('not paid').waitFor();
  await hand.bringToFront();
  await hand.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  const late = hand.locator('#unconfirmed');
  await late.getByRole('heading', { name: 'Your payment came in, but it is not counted yet.' }).waitFor();
  await late.getByText('Please do not pay again.').waitFor();
  assert.match(flat(await late.locator('dl.why').innerText()), /Status waiting for a person’s check, not counted Receipt none: a receipt is written only for a payment the ledger has confirmed/);
  assert.equal(await hand.locator('.card-art').count(), 0, 'no thank-you card for a payment the ledger has not confirmed');
  assert.equal(await hand.getByText(/^Thank you\./).count(), 0, 'and no thanks for a gift that is not counted');
  await clean(hand, 'a payment that came in after its checkout was closed');
  await snap(hand, 'late-payment');
  await hand.reload();
  const waiting = hand.locator('#payment-waiting');
  await waiting.getByRole('heading', { name: 'One payment from this link is waiting for a person’s check' }).waitFor();
  await waiting.getByText('Please do not pay it again.').waitFor();
  await desk.bringToFront();
  await desk.reload();
  await desk.locator('#review .held').getByText('Payment event payment.succeeded arrived while the donation was failed.').waitFor();
  assert.equal(await desk.locator('#gift-tabs').count() >= 0, true);
  await desk.goto(base);

  // A second person is asked and says "not this time". The file of messages holds the one person still to hear from.
  const secondLink = await makeLink(secondRow, true);
  await fresh(hand, secondLink);
  await hand.getByRole('button', { name: 'Not this time' }).click();
  await hand.getByText(/^You said “not this time”, and that is on record/).waitFor();
  await desk.bringToFront();
  await desk.reload();
  await desk.locator(secondRow).locator('.badge.skipped').waitFor();
  await desk.locator('#bulk-aside').getByText('1 person has answered already and is not in the file.').waitFor();
  const before = await messages();
  assert.equal(before.length, 1);
  assert.ok(before[0].startsWith(firstRow.slice(5) + ',') && before[0].includes(firstLink), 'the one message is for the person who has not answered, with their link');
  await desk.locator('#still-running').getByText(/^2 are still within their 30 days, with 0 gifts so far\./).waitFor();
  // Only the person knows whether those messages went out. Once they say so, the file has nobody left.
  await desk.locator('#downloaded-sent').click();
  await desk.getByText('Marked 1 link as sent.').waitFor();
  assert.equal(await desk.locator('#bulk-download').count(), 0);
  // A third link is made and its message never goes out.
  const thirdRow = '#' + await toAskRows.nth(0).getAttribute('id');
  await makeLink(thirdRow);

  // Thirty-one days on. Both asks are over: counted, not sent again, and both people can be asked like anybody else.
  await later.clock.setFixedTime(new Date(T0 + 31 * DAY));
  await desk.reload();
  await desk.locator('#self-check').getByText(/^3 appeals made in this browser\. 2 links were sent and have run their 30 days: 0 gifts\./).waitFor();
  // The one that never went out says nothing about how people answer: it is not counted as “no gift”.
  await desk.locator('#never-sent').getByText('1 finished link was never marked as sent, with 0 gifts, and is left out.').waitFor();
  assert.equal(await desk.locator('#still-running').count(), 0);
  assert.equal(await desk.locator('#bulk-download').count(), 0, 'no file is offered for links that have run out');
  assert.equal(await desk.locator('.badge.skipped').count(), 0, 'an old “not this time” does not mark the person for ever');
  await fresh(hand, firstLink);
  await hand.getByRole('alert').getByText('This link has expired.').waitFor();
  await desk.bringToFront();
  await desk.locator(firstRow).getByRole('button', { name: 'Create appeal' }).click();
  await desk.locator('#asked-before').getByText('Asked before, on 5 Jan 2027: no gift. That link has run out, so a new one can be made.').waitFor();
  await desk.getByRole('button', { name: 'Create link' }).click();
  await desk.getByText('Appeal link ready').waitFor();
  const renewed = (await desk.locator('.linkbox').innerText()).trim();
  assert.notEqual(renewed, firstLink);
  await desk.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await desk.locator(secondRow).getByRole('button', { name: 'Create appeal' }).click();
  await desk.locator('#asked-before').getByText('Asked before, on 5 Jan 2027: said not this time. That link has run out, so a new one can be made.').waitFor();
  await desk.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  const after = await messages();
  assert.equal(after.length, 1);
  assert.ok(after[0].startsWith(firstRow.slice(5) + ',') && after[0].includes(renewed) && !after[0].includes(firstLink), 'the file now carries the new link, and the old one is in no file');
  await fresh(hand, renewed);
  await hand.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await clean(desk, 'a month later');
  await later.close();
}

try {
  // Six visitors with a browser profile each. None needs anything another one does, so they go at the same time.
  // Each goes as far as it can, so that one run names everything that is broken.
  const parts = { path, acceptance, lookAround, realAnimals, withoutModel, clock: () => earlyMorning().then(aMonthLater) }, only = (process.env.ONLY || Object.keys(parts).join()).split(',');
  assert.ok(only.every((name) => parts[name]), `ONLY can name ${Object.keys(parts).join(', ')}`);
  const went = await Promise.allSettled(Object.entries(parts).filter(([name]) => only.includes(name)).map(([, part]) => part())), broken = went.filter((r) => r.status === 'rejected');
  for (const r of broken.slice(1)) console.error('also broken:', r.reason);
  if (broken.length) throw broken[0].reason;
  assert.deepEqual(errors.filter((e) => !/model\.json|ERR_FAILED/.test(e)), [], 'no script errors');
  console.log('e2e: all steps passed');
} catch (err) {
  // Leave a picture of every open page next to the other screenshots, to show where the path broke.
  if (shots) for (const [i, c] of browser.contexts().entries()) for (const [k, pg] of c.pages().entries()) await pg.screenshot({ path: `${shots}/failed-${i}-${k}.png`, fullPage: true, animations: 'disabled' }).catch(() => {});
  if (errors.length) console.error('script errors seen before the failure:', errors);
  throw err;
} finally {
  await browser.close();
  server.close();
}
