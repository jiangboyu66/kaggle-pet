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
  for (const width of [1920, 1440, 1439, 1280, 1101, 1100, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await inView(page, page.getByRole('button', { name: 'Create appeal' }).first(), 'the first “Create appeal” button');
    assert.ok(await page.evaluate(() => { const w = document.querySelector('.table-wrap'); return w.scrollWidth <= w.clientWidth; }), `the list fits without sideways scrolling at ${width}px`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the page itself does not scroll sideways at ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'who to ask');
  // With no figure of their own, people see a range between the two test organisations, not the most favourable level.
  assert.match(await page.locator('#stat-expected').innerText(), /^RM [\d.,]+ to RM [\d.,]+\n/);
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
  await page.getByText(/Ranking check: compares the ranking in use with the hand rule .* once 10,000 appeals/).waitFor();
  await page.getByText('Ranked by the model alone.').waitFor();        // with the caution from the second-organisation test
  await clean(page, 'model alone');
  await page.getByLabel('Rank by').selectOption('blend');
  await page.getByLabel('How many people can you ask?').fill('');   // empty input must not break the page
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 0);
  await clean(page, 'empty budget');
  // A setting that cannot be used is refused out loud, and the list keeps the last good value.
  await page.getByLabel('How many people can you ask?').fill('-3');
  await page.getByText(/How many people: enter a whole number from 0 to 100,000\. -3 was not used/).waitFor();
  await page.getByLabel('How many people can you ask?').fill('25');
  await row.locator('.badge.ask').waitFor();
  assert.equal(await page.locator('#settings-note .note').count(), 0, 'the complaint goes away with a good value');
  await page.getByLabel('Typical gift (RM)').fill('9000');
  await page.getByText(/The median gift in this file is RM [\d.]+\. With a typical gift of RM 9,000 the model reads every donor as a very small giver/).waitFor();
  await page.getByLabel('Typical gift (RM)').fill('');
  await page.getByLabel('Gifts per 100 asks').fill('2');
  assert.match(await page.locator('#stat-expected').innerText(), /^RM [\d.,]+\nexpected from these asks, at your figure of 2 gifts per 100 asks/);
  await page.getByLabel('Gifts per 100 asks').fill('');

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
  await phone.getByText(/^Hi Judge\. Thank you for your gift of RM 50 in /).waitFor();   // the donor is met as someone who gave before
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
  await phone.getByText(/Thank you\. Milo is RM 49\.25 closer\./).waitFor();
  await phone.getByText('Assigned to Milo’s bill').waitFor();
  await phone.getByText(/Not yet paid to Klinik Haiwan Contoh Satu/).waitFor();
  await phone.getByText('RM 49.25 raised so far by 1 person.').waitFor();
  await phone.getByRole('img', { name: 'Thank-you card for Milo' }).waitFor();
  await phone.getByText('For reviewers: test the safeguards').click();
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

  // 8. The gift reaches the fundraiser's own list: the donor is now thanked, not asked, and the appeal counts as answered.
  await page.reload();
  await row.locator('.badge.too_recent').waitFor();
  await row.getByRole('button', { name: 'Judge Test Donor' }).click();
  await page.locator('#detail').getByText(/Gave today\. Nobody is asked again within 90 days of a gift/).waitFor();
  await clean(page, 'why dialog after a gift');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByText('appeals answered with a gift so far, RM 50 in all').waitFor();
  await page.getByText('Response level: 1 appeal made in this browser. 1 has ended in a gift.').waitFor();

  // 9. Bills and ledger. One cancelled checkout, then one pledge, one payment and one allocation despite the double clicks.
  await page.goto(base + 'ledger.html');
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
  // Now the payout goes through, and the donor's open page follows it without a reload.
  await page.getByRole('button', { name: /Record payout of RM 49.25 to the clinic/ }).click();
  await page.locator('#entries .badge.disbursed').waitFor();
  await phone.getByText('Paid to Klinik Haiwan Contoh Satu').waitFor();
  await page.getByLabel('Update for Milo’s donors').fill('Milo went home today.');
  await page.getByRole('button', { name: 'Post update' }).first().click();
  await phone.getByText('Milo went home today.').waitFor();           // and so does a word from the rescuer
  await clean(phone, 'donor page after payout and update');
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

  // 11. The limits stop a link that is used again and again, and the message says how a tester carries on.
  await fresh(phone, link);
  await payAs(phone, 'Give RM 50');                                   // third pledge on this link today (one was cancelled): still allowed
  await fresh(phone, link);
  await phone.waitForTimeout(1000);
  await phone.getByRole('button', { name: 'Give RM 50' }).click();
  await phone.getByText('This link has been used too many times today.').waitFor();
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
  await page.reload();
  await page.locator('#review').getByText('Unusually large amount.').waitFor();
  await page.locator('#card-bill-milo').getByText('paid but waiting for a person’s check; not counted yet').waitFor();
  await page.getByRole('button', { name: 'Approve and assign' }).click();
  await page.getByText('Nothing is waiting. Unusual gifts').waitFor();
  await page.locator('#card-bill-milo').getByText(/arrived above the bill\. It is not sent to the clinic/).waitFor();
  await clean(page, 'review queue after approval');

  // 13. Upload a CSV with day-first dates and one bad amount, then a file that is not a gift log.
  await page.goto(base);
  await page.locator('#upload').setInputFiles({ name: 'gifts.csv', mimeType: 'text/csv', buffer: Buffer.from('donor_id,date,amount\nX1,01/06/2025,40\nX1,25/11/2025,RM 40.00\nX2,15/12/2024,15\nX3,not-a-date,9\nX4,01/02/2025,1e9\n') });
  await page.getByText(/Read 3 gifts from 2 donors, using “donor_id” as the donor, “date” as the date and “amount” as the amount\. Dates read as day\/month\/year\. Skipped 2 rows: 1 × date not understood .* \(first on line 5\); 1 × amount is not a positive number \(first on line 6\)\. Kept the 1 donor you added by hand\./).waitFor();
  await page.locator('#upload').setInputFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]) });
  await page.getByText(/Could not read “cat.jpg”\. This does not look like a text file/).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 3, 'a bad file leaves the current list untouched: two donors from the file and the one typed by hand');
  await clean(page, 'after uploads');
  // Column names as a Malaysian spreadsheet might have them, a consent column, and an exact repeat.
  await page.locator('#upload').setInputFiles({ name: 'derma.csv', mimeType: 'text/csv', buffer: Buffer.from('Nama Penderma,Tarikh Derma,Jumlah (RM),Izin\nAli,05/03/2025,40,ya\nAli,05/03/2025,40,ya\nSiti,11/04/2025,25,tidak\nMei,02/02/2025,60,\n') });
  await page.getByText(/Read 4 gifts from 3 donors, using “Nama Penderma” as the donor, “Tarikh Derma” as the date and “Jumlah \(RM\)” as the amount/).waitFor();
  await page.getByText('1 row repeats another row exactly').waitFor();
  await page.getByText('Column “Izin” was read as permission to contact. 1 donor says no and will not be asked.').waitFor();
  await page.locator('tbody tr', { hasText: 'Siti' }).locator('.badge.no_consent').waitFor();
  // Column names nobody could guess: the page asks, and reads the file with the answer.
  await page.locator('#upload').setInputFiles({ name: 'export.csv', mimeType: 'text/csv', buffer: Buffer.from('c1,c2,c3\nZed,2025-03-05,40\nYan,2025-04-01,15\n') });
  await page.getByText('“export.csv” was read, but its column names were not recognised.').waitFor();
  await clean(page, 'column picker');
  await page.getByLabel('Who gave').selectOption('0');
  await page.getByLabel('Date of the gift').selectOption('1');
  await page.getByLabel('Amount', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Read the file with these columns' }).click();
  await page.getByText(/Read 2 gifts from 2 donors, using “c1” as the donor/).waitFor();
  await clean(page, 'after the column picker');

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
    await page.getByLabel('Amount on the invoice (RM)').fill('260');
    await page.getByLabel('Rescuer or shelter').fill('Rescuer D');
  };
  await fillBill();
  // A drawn picture stands in for a photo: the public demo shows no real animal.
  const drawn = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 420;
    const g = c.getContext('2d'); g.fillStyle = '#f3dcc0'; g.fillRect(0, 0, 640, 420);
    g.font = '230px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🐈', 320, 235);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#bd-photo').setInputFiles({ name: 'comel.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') });
  await view(page, 'bill-form');
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  await page.getByText('The bill is on file. It is listed under “Bills waiting to be checked” and cannot receive gifts yet.').waitFor();
  const waiting = page.locator('.verify', { hasText: 'Comel' });
  await waiting.getByText('Submitted by Rescuer D').waitFor();
  assert.equal(await page.locator('#bills .card', { hasText: 'Comel' }).count(), 0, 'an unchecked bill is not listed with the open bills');
  await clean(page, 'bill waiting to be checked');
  await snap(page, 'bill-waiting');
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
  const comelCard = page.locator('#bills .card', { hasText: 'Comel' });
  await comelCard.getByText(/checked by Officer Lim on /).waitFor();
  await page.getByText('Nothing is waiting. A bill a rescuer adds appears here first.').waitFor();
  await fillBill();                                                   // the same invoice a second time
  await page.getByRole('button', { name: 'Put the bill on file' }).click();
  await page.locator('#bd-error').getByText('Invoice KHE-0099 from Klinik Haiwan Contoh Empat is already on file, for Comel. One invoice can be funded once.').waitFor();
  await page.locator('#bill-dialog').getByRole('button', { name: 'Cancel' }).click();
  await clean(page, 'bills after verification');

  // 15. An appeal for the new bill: the donor sees the story, the photo and who checked it, adds a tip, and keeps a card.
  await page.goto(base);
  await page.getByRole('button', { name: 'Load demo donor file' }).click();
  await page.getByText('Kept the 1 donor you added by hand.').waitFor();
  const third = page.locator('tbody tr', { has: page.getByRole('button', { name: 'Create appeal' }) }).first();
  const thirdRow = '#' + await third.getAttribute('id');
  await third.getByRole('button', { name: 'Create appeal' }).click();
  const comelId = await page.locator('#bill-pick option', { hasText: 'Comel' }).getAttribute('value');
  await page.locator('#bill-pick').selectOption(comelId);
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
  await page.reload();
  await page.locator(thirdRow).locator('.badge.opted_out').waitFor();
  await page.goto(base + 'ledger.html');
  await page.getByText(/RM 1\.9\d has come in for the platform, from 1 gift where the donor chose to add it/).waitFor();
  await page.locator('#entries .badge.optout').waitFor();
  await page.locator('#entries .badge.bill-verified').waitFor();
  await clean(page, 'ledger with a bill, a tip and an opt-out');
  await snap(page, 'ledger-with-bill');

  // 17. The whole month at once: a link for everyone to ask, shared among the open bills, and a file of messages to send.
  await page.goto(base);
  await page.getByRole('button', { name: /Prepare appeals for all \d+ people to ask/ }).click();
  await page.getByText(/Made \d+ appeal links, shared among 3 open bills by how much each still needs\./).waitFor();
  const [list] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download \d+ messages to send \(CSV\)/ }).click()]);
  const sendList = (await readFile(await list.path(), 'utf8')).replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(sendList[0], 'donor_id,name,ask_for_rm,for,link,message');
  assert.ok(sendList.length >= 20, `${sendList.length - 1} messages in the file`);
  assert.ok(sendList.slice(1).every((line) => /^D-\d{3},[^,]+,\d+\.00,(Oyen|Bella|Comel),http[^,]+give\.html#t=[^,]+,/.test(line)), 'every row has a donor, an amount, an open bill and a link');
  assert.equal(await page.locator('.badge.ask').count(), 0, 'everyone to ask now shows as asked');
  await clean(page, 'after preparing the month');
  await snap(page, 'month-prepared');

  // 18. About page shows the validation table from the model file.
  await page.goto(base + 'about.html');
  await page.getByText(/ours, the model in this app/).waitFor();
  // Test 2: the second charity, with the model alone clearly behind the hand rule and the app's ranking not behind.
  const secondTest = page.locator('#second');
  await secondTest.getByText('Model and hand rule together (this app)').waitFor();
  assert.equal(await secondTest.locator('tbody tr').count(), 4);
  assert.match(await secondTest.locator('tbody tr').first().innerText(), /top 10%[\s\S]*▼ clearly lower[\s\S]*≈ no clear difference/);
  await secondTest.getByText(/never clearly worse than the rule, on either charity/).waitFor();
  await page.getByText(/answered at \d+% of the rate the model expected/).waitFor();
  // The outside check against the 1998 competition, and the cut that is less kind to the app's ranking.
  assert.match(await page.locator('#cup').innerText(), /21 entries[\s\S]*\$14,712[\s\S]*the model in this app keeps \$14,675/);
  assert.match(await page.locator('#window-cut').innerText(), /not a planned test[\s\S]*4 to 27 months old/);
  assert.equal(await page.locator('main ol li').count(), 7, 'the path of one gift has seven steps');
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `the about page does not scroll sideways at ${width}px`);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('main .table-wrap')].every((w) => w.scrollWidth <= w.clientWidth)), `every table on the about page fits at ${width}px`);
    if (shots) await page.screenshot({ path: `${shots}/about-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await clean(page, 'about');
  await snap(page, 'about');

  // 19. The model file fails to load: the page falls back to the hand rule instead of breaking.
  const offline = await browser.newContext();
  const p2 = watch(await offline.newPage());
  await p2.route('**/model.json', (r) => r.abort());
  await p2.goto(base);
  await p2.getByRole('button', { name: 'Load demo donor file' }).click();
  await p2.getByText('The model could not be loaded').waitFor();
  assert.equal(await p2.locator('.badge.ask').count(), 25);
  await clean(p2, 'no model');
  await offline.close();

  // 20. Dates follow the clock where the person is. At 07:30 in Kuala Lumpur it is still yesterday in UTC.
  const kl = await browser.newContext({ timezoneId: 'Asia/Kuala_Lumpur' });
  const p3 = watch(await kl.newPage());
  await p3.clock.setFixedTime(new Date('2026-12-22T23:30:00Z'));
  await p3.goto(base);
  await p3.getByRole('button', { name: 'Add a donor by hand' }).click();
  const dateBoxes = p3.locator('#dd-rows input[type=date]');
  assert.equal(await dateBoxes.first().getAttribute('max'), '2026-12-23', 'today is the 23rd in Kuala Lumpur');
  assert.deepEqual(await dateBoxes.evaluateAll((els) => els.map((e) => e.value)), ['2024-06-01', '2025-02-01', '2025-10-01'], 'the starting gifts are 30, 22 and 14 months back, to the month');
  await p3.getByLabel('Name or ID').fill('Early Bird');
  await p3.getByRole('button', { name: 'Save donor' }).click();
  await p3.locator('tbody tr', { hasText: 'Early Bird' }).getByText('14 mo ago').first().waitFor();
  await p3.getByRole('button', { name: 'Add a donor by hand' }).click();
  await p3.getByLabel('Name or ID').fill('Gave Today');
  await dateBoxes.first().fill('2026-12-23');                         // a gift dated today is not "in the future"
  await p3.getByRole('button', { name: 'Save donor' }).click();
  await p3.getByText(/Added Gave Today\. Ranked 2 of 2: Thank, don’t ask\. Gave today\./).waitFor();
  await clean(p3, 'dates in Kuala Lumpur before 08:00');
  await kl.close();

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
