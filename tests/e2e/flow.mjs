// End-to-end check of the path a judge takes, in a real browser. Run: npm run e2e
// Needs Chrome or Chromium. Set CHROME to its path if it is not found.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('../../site/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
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
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const shots = process.env.SHOTS;
let step = 0;
const snap = async (page, name) => {
  if (!shots) return;
  await page.screenshot({ path: `${shots}/${String(++step).padStart(2, '0')}-${name}.png`, fullPage: true });
  // A full-page screenshot leaves Chrome with a stale scroll position that snaps back on the next input,
  // so the click after it can land beside its target. Scrolling to the top and waiting a frame clears that.
  await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
};
/** What is on screen now, without the rest of the page: the right picture when a dialog is open. */
const view = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/view-${name}.png` }); };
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
/** Opens a link as a new visit, even when the page is already showing it. */
async function fresh(page, url) { await page.goto('about:blank'); await page.goto(url); }
/** Pays through the sandbox checkout as a donor who took a moment to read. */
async function payAs(page, button, { wait = 2100 } = {}) {
  if (wait) await page.waitForTimeout(wait);
  await page.getByRole('button', { name: button }).click();
  await page.getByText('Sandbox: there is no bank').waitFor();
  await page.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await page.getByText(/Thank you/).first().waitFor();
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: Number(process.env.SHOT_SCALE ?? 1) }); // SHOT_SCALE=2 for pictures people will look at
  const page = watch(await ctx.newPage());

  // 1. Empty pages say what to do and show no placeholders.
  for (const [path, text] of [['', 'No donors yet'], ['give.html', 'A donor reaches this page through a personal link'], ['ledger.html', 'The ledger is empty'], ['about.html', /ours, the model in this app/]]) {
    await page.goto(base + path);
    await page.getByText(text).first().waitFor();
    await clean(page, `empty ${path || 'index.html'}`);
  }

  // 2. The demo file. The action button must be reachable without sideways scrolling at every common width.
  await page.goto(base);
  await page.getByRole('button', { name: 'Load demo donor file' }).click();
  await page.locator('tbody tr').first().waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 25, 'default budget of 25 asks');
  assert.equal(await page.getByLabel('Rank by').inputValue(), 'blend', 'the list starts on the ranking the notebook recommends');
  for (const width of [1920, 1440, 1280, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await inView(page, page.getByRole('button', { name: 'Create appeal' }).first(), 'the first “Create appeal” button');
    assert.ok(await page.evaluate(() => { const w = document.querySelector('.table-wrap'); return w.scrollWidth <= w.clientWidth; }), `the list fits without sideways scrolling at ${width}px`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the page itself does not scroll sideways at ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'who to ask');
  await snap(page, 'who-to-ask');

  // 3. A donor nobody has seen: typed in by hand. With the values the form starts with, they make this month's list.
  await page.getByRole('button', { name: 'Add a donor by hand' }).click();
  await page.getByLabel('Name or ID').fill('Judge Test Donor');
  await snap(page, 'add-donor');
  await page.getByRole('button', { name: 'Save donor' }).click();
  const row = page.locator('tbody tr', { hasText: 'Judge Test Donor' });
  await row.waitFor();
  await page.getByText(/Added Judge Test Donor\. Ranked \d+ of 121: Ask\./).waitFor();
  await row.locator('.badge.ask').waitFor();
  assert.match(await row.innerText(), /RM 50/); // amount to ask for = last gift
  assert.match(await row.getAttribute('class'), /highlight/);
  await snap(page, 'donor-added');

  // 4. Changing the inputs changes the plan.
  const badges = (kind) => page.locator('.badge.' + kind).count();
  await page.getByLabel('How many people can you ask?').fill('5');
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 5);
  await page.getByLabel('How many people can you ask?').fill('121');
  await page.getByLabel('How will you reach them?').selectOption('whatsapp');
  assert.equal(await badges('not_worth_it'), 0, 'at the test-data response level a paid message pays for itself for everyone');
  await page.getByLabel('Gifts per 100 asks').fill('0.5');
  await page.waitForFunction(() => document.querySelectorAll('.badge.not_worth_it').length > 50);
  await page.getByText('skipped: a message would cost more than it brings in').waitFor();
  await snap(page, 'paid-channel-low-response');
  await page.getByLabel('How will you reach them?').selectOption('email');
  await page.waitForFunction(() => document.querySelectorAll('.badge.not_worth_it').length === 0);
  await page.getByLabel('Gifts per 100 asks').fill('');
  await page.getByLabel('Rank by').selectOption('rule');
  await page.getByText('Ranked by the hand rule:').waitFor();
  await page.getByText('Ranking check: the list is ranked by the hand rule itself').waitFor();
  await clean(page, 'hand rule');
  await page.getByLabel('Rank by').selectOption('model');
  await page.getByText(/Ranking check: compares the ranking in use with the hand rule .* once 10,000 asks/).waitFor();
  await clean(page, 'model alone');
  await page.getByLabel('Rank by').selectOption('blend');
  await page.getByLabel('How many people can you ask?').fill('');   // empty input must not break the page
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 0);
  await clean(page, 'empty budget');
  await page.getByLabel('How many people can you ask?').fill('25');
  await row.locator('.badge.ask').waitFor();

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
  await page.locator('tbody tr', { hasText: 'Thank, don’t ask' }).first().getByRole('button').first().click(); // a donor with no ask: the dialog still reads well
  await clean(page, 'why dialog for a donor who is not asked');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await row.getByRole('button', { name: 'Create appeal' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  await clean(page, 'appeal dialog');
  const link = (await page.locator('.linkbox').innerText()).trim();
  await snap(page, 'appeal-link');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await row.getByRole('button', { name: 'See appeal' }).waitFor();

  // 6. The donor, on a phone-sized screen.
  const phone = watch(await ctx.newPage());
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(link);
  await phone.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await phone.getByRole('button', { name: 'Give RM 50' }).waitFor();
  await clean(phone, 'donor page');
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the donor page fits a phone');
  await snap(phone, 'donor-page');
  await phone.getByLabel('Other amount in RM').fill('3');            // below the minimum
  assert.ok(await phone.getByRole('button', { name: 'Give', exact: true }).isDisabled());
  await phone.getByLabel('Other amount in RM').fill('');
  await phone.getByRole('button', { name: 'RM 50', exact: true }).click();
  await phone.waitForTimeout(2100);                                   // a person takes a moment to read
  await phone.getByRole('button', { name: 'Give RM 50' }).dblclick(); // double click on pay
  await phone.getByText('Sandbox: there is no bank').waitFor();
  await snap(phone, 'checkout');
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).dblclick();
  await phone.getByText(/Thank you\. Milo is RM 49\.25 closer\./).waitFor();
  await phone.getByText('Assigned to Milo’s bill').waitFor();
  await phone.getByText(/Not yet paid to Klinik Haiwan Contoh Satu/).waitFor();
  await phone.getByRole('button', { name: 'Test: deliver the callback again' }).click();
  await phone.getByText(/duplicate/).waitFor();
  await clean(phone, 'receipt');
  await snap(phone, 'receipt');

  // 7. A tampered link is refused.
  const bad = await ctx.newPage();
  await bad.goto(link.replace(/#t=(.)/, (m, c) => '#t=' + (c === 'e' ? 'f' : 'e')));
  await bad.getByRole('alert').waitFor();
  assert.match(await bad.getByRole('alert').innerText(), /changed|cannot be read|incomplete/);
  await clean(bad, 'refused link');
  await bad.close();

  // 8. Ledger and rescuer view. The donor's open page follows the payout.
  await page.goto(base + 'ledger.html');
  await page.locator('#entries tbody tr').first().waitFor();
  const steps = () => page.locator('#entries tbody .badge').allInnerTexts();
  assert.deepEqual(await steps(), ['allocated', 'paid', 'pledged'], 'one pledge, one payment, one allocation despite double clicks');
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 3 entries check out.').waitFor();
  await clean(page, 'ledger');
  await snap(page, 'ledger');
  await page.getByRole('button', { name: /Record payout of RM 49.25 to the clinic/ }).click();
  await page.locator('#entries .badge.disbursed').waitFor();
  await phone.getByText('Paid to Klinik Haiwan Contoh Satu').waitFor(); // the other tab updates by itself

  // 9. The tamper test: the edit stays, the check keeps failing, and it passes again only after the undo.
  await page.getByRole('button', { name: 'Test: edit an old entry' }).click();
  await page.getByText(/Entry #1 does not match its hash/).waitFor();
  await page.getByText(/Test edit in place/).waitFor();
  assert.match(await page.locator('#entries tbody tr').last().innerText(), /RM 500/, 'the table shows the edited amount');
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.waitForTimeout(150);
  assert.match(await page.locator('#verify-out').innerText(), /does not match its hash/, 'verifying again still reports the edit');
  await page.reload();
  await page.getByText(/Test edit in place/).waitFor();              // survives a reload
  await snap(page, 'ledger-tamper');
  await page.getByRole('button', { name: 'Undo the test edit' }).click();
  await page.getByText('All 4 entries check out.').waitFor();
  assert.equal(await page.getByText(/Test edit in place/).count(), 0);
  await snap(page, 'ledger-paid-out');

  // 10. A bill is never over-paid. Kopi's bill is RM 180; the donor gives RM 100 twice.
  await page.goto(base);
  const second = page.locator('tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  await second.getByRole('button', { name: 'Create appeal' }).click();
  await page.locator('#bill-pick').selectOption('bill-kopi');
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
  await page.goto(base + 'ledger.html');
  await page.getByText('RM 17.50 arrived above the bill. It is not sent to the clinic.').waitFor();
  await page.getByRole('button', { name: /Record payout of RM 180 to the clinic/ }).click();
  await page.getByText('clinic paid in full').waitFor();
  assert.match(await page.locator('#entries tbody tr').first().innerText(), /RM 81\.25 to Klinik Haiwan Contoh Tiga.*RM 17\.50 above the bill is held back/);
  await clean(page, 'ledger after a capped payout');
  await snap(page, 'ledger-capped-payout');

  // 11. A gift submitted faster than a person can read waits for review, and leaves the queue once approved.
  await fresh(phone, link);
  await phone.getByRole('button', { name: 'Give RM 50' }).click();
  await phone.getByRole('button', { name: 'Simulate: payment succeeded' }).click();
  await phone.getByText('Your gift is waiting for a quick check').waitFor();
  await phone.getByText('Waiting for a person to check it').waitFor();
  await page.reload();
  await page.locator('#review').getByText('Submitted faster than a person can read the page.').waitFor();
  await page.getByRole('button', { name: 'Approve and assign' }).click();
  await page.getByText('Nothing is waiting.').waitFor();
  await clean(page, 'review queue after approval');

  // 12. The limits stop a link that is used again and again, and the message says how a tester carries on.
  await fresh(phone, link);
  await payAs(phone, 'Give RM 50');                                   // third pledge on this link today: still allowed
  await fresh(phone, link);
  await phone.waitForTimeout(2100);
  await phone.getByRole('button', { name: 'Give RM 50' }).click();
  await phone.getByText('This link has been used too many times today.').waitFor();
  await snap(phone, 'blocked');
  await phone.getByRole('button', { name: 'Clear the limits in this browser' }).click();
  await phone.getByText('Limits cleared for this browser.').waitFor();
  await clean(phone, 'limits cleared');

  // 13. Upload a CSV with day-first dates and one bad amount, then a file that is not a gift log.
  await page.goto(base);
  await page.locator('#upload').setInputFiles({ name: 'gifts.csv', mimeType: 'text/csv', buffer: Buffer.from('donor_id,date,amount\nX1,01/06/2025,40\nX1,25/11/2025,RM 40.00\nX2,15/12/2024,15\nX3,not-a-date,9\nX4,01/02/2025,1e9\n') });
  await page.getByText('Read 3 gifts from 2 donors. Dates read as day/month/year. Skipped 2 rows').waitFor();
  await page.locator('#upload').setInputFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]) });
  await page.getByText(/Could not read “cat.jpg”/).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 2, 'a bad file leaves the current list untouched');
  await page.getByText(/Response level: 2 asks and 2 gifts recorded in this browser/).waitFor();
  await clean(page, 'after uploads');

  // 14. About page shows the validation table from the model file.
  await page.goto(base + 'about.html');
  await page.getByText(/ours, the model in this app/).waitFor();
  // Test 2: the second charity, with the model alone clearly behind the hand rule and the app's ranking not behind.
  const secondTest = page.locator('#second');
  await secondTest.getByText('Model and hand rule together (this app)').waitFor();
  assert.equal(await secondTest.locator('tbody tr').count(), 4);
  assert.match(await secondTest.locator('tbody tr').first().innerText(), /top 10%[\s\S]*▼ clearly lower[\s\S]*≈ no clear difference/);
  await secondTest.getByText(/never clearly worse than the rule, on either charity/).waitFor();
  await page.getByText(/answered at \d+% of the rate the model expected/).waitFor();
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the about page does not scroll sideways at ${width}px`);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('main .table-wrap')].every((w) => w.scrollWidth <= w.clientWidth)), `every table on the about page fits at ${width}px`);
    if (shots) await page.screenshot({ path: `${shots}/about-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'about');
  await snap(page, 'about');

  // 15. The model file fails to load: the page falls back to the hand rule instead of breaking.
  const offline = await browser.newContext();
  const p2 = watch(await offline.newPage());
  await p2.route('**/model.json', (r) => r.abort());
  await p2.goto(base);
  await p2.getByRole('button', { name: 'Load demo donor file' }).click();
  await p2.getByText('The model could not be loaded').waitFor();
  assert.equal(await p2.locator('.badge.ask').count(), 25);
  await clean(p2, 'no model');
  await offline.close();

  assert.deepEqual(errors.filter((e) => !/model\.json|ERR_FAILED/.test(e)), [], 'no script errors');
  console.log('e2e: all steps passed');
} catch (err) {
  // Leave a picture of every open page next to the other screenshots, to show where the path broke.
  if (shots) for (const [i, c] of browser.contexts().entries()) for (const [k, pg] of c.pages().entries()) await pg.screenshot({ path: `${shots}/failed-${i}-${k}.png`, fullPage: true }).catch(() => {});
  if (errors.length) console.error('script errors seen before the failure:', errors);
  throw err;
} finally {
  await browser.close();
  server.close();
}
