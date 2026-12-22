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
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${String(++step).padStart(2, '0')}-${name}.png`, fullPage: true }); };

try {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // 1. Empty state, then the demo file.
  await page.goto(base);
  await page.getByText('No donors yet').waitFor();
  await page.getByRole('button', { name: 'Load demo donor file' }).click();
  await page.locator('tbody tr').first().waitFor();
  assert.equal(await page.locator('.badge.ask').count(), 25, 'default budget of 25 asks');
  await snap(page, 'who-to-ask');

  // 2. A donor nobody has seen: typed in by hand.
  await page.getByRole('button', { name: 'Add a donor by hand' }).click();
  await page.getByLabel('Name or ID').fill('Judge Test Donor');
  await snap(page, 'add-donor');
  await page.getByRole('button', { name: 'Save donor' }).click();
  const row = page.locator('tbody tr', { hasText: 'Judge Test Donor' });
  await row.waitFor();
  assert.match(await row.innerText(), /RM 50/); // suggested amount = last gift
  await page.getByLabel('How many people can you ask?').fill('121');
  await row.locator('.badge.ask').waitFor();

  // 3. Changing the inputs changes the plan.
  await page.getByLabel('How many people can you ask?').fill('5');
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 5);
  await page.getByLabel('How will you reach them?').selectOption('whatsapp');
  await page.getByLabel('Rank by').selectOption('rule');
  await page.getByText('Ranked by the hand rule').waitFor();
  await page.getByLabel('Rank by').selectOption('model');
  await page.getByLabel('How will you reach them?').selectOption('email');
  await page.getByLabel('How many people can you ask?').fill('');   // empty input must not break the page
  await page.waitForFunction(() => document.querySelectorAll('.badge.ask').length === 0);
  await page.getByLabel('How many people can you ask?').fill('121');

  // 4. Why this donor, then an appeal link.
  await row.getByRole('button', { name: 'Judge Test Donor' }).click();
  await page.getByText('Chance of a gift if asked now').waitFor();
  await snap(page, 'why');
  await page.locator('#detail-dialog').getByRole('button', { name: 'Close' }).click();
  await row.getByRole('button', { name: 'Create appeal' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.getByText('Appeal link ready').waitFor();
  const link = (await page.locator('.linkbox').innerText()).trim();
  await snap(page, 'appeal-link');

  // 5. The donor, on a phone-sized screen.
  const phone = await ctx.newPage();
  phone.on('pageerror', (e) => errors.push(String(e)));
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(link);
  await phone.getByRole('heading', { name: /needs help with one vet bill/ }).waitFor();
  await phone.getByRole('button', { name: 'Give RM 50' }).waitFor();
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
  await phone.getByText(/Thank you/).waitFor();
  await phone.getByRole('button', { name: 'Test: deliver the callback again' }).click();
  await phone.getByText(/duplicate/).waitFor();
  await snap(phone, 'receipt');

  // 6. A tampered link is refused.
  const bad = await ctx.newPage();
  await bad.goto(link.replace(/#t=(.)/, (m, c) => '#t=' + (c === 'e' ? 'f' : 'e')));
  await bad.getByRole('alert').waitFor();
  assert.match(await bad.getByRole('alert').innerText(), /changed|cannot be read|incomplete/);
  await bad.close();

  // 7. Ledger and rescuer view.
  await page.goto(base + 'ledger.html');
  await page.locator('#entries tbody tr').first().waitFor();
  const steps = await page.locator('#entries tbody .badge').allInnerTexts();
  assert.deepEqual(steps, ['allocated', 'paid', 'pledged'], 'one pledge, one payment, one allocation despite double clicks');
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 3 entries check out.').waitFor();
  await snap(page, 'ledger');
  await page.getByRole('button', { name: /Record payout of RM 49.25 to the clinic/ }).click();
  await page.locator('#entries .badge.disbursed').waitFor();
  await page.getByRole('button', { name: 'Test: edit an old entry' }).click();
  await page.getByText(/does not match its hash/).waitFor();
  await page.getByText('The test edit has been undone.').waitFor();
  await page.getByRole('button', { name: 'Verify the chain' }).click();
  await page.getByText('All 4 entries check out.').waitFor();
  await snap(page, 'ledger-paid-out');

  // 8. Upload a CSV, and a file that is not a gift log.
  await page.goto(base);
  await page.locator('#upload').setInputFiles({ name: 'gifts.csv', mimeType: 'text/csv', buffer: Buffer.from('donor_id,date,amount\nX1,2025-06-01,40\nX1,2025-11-01,40\nX2,2024-12-15,15\nX3,not-a-date,9\n') });
  await page.getByText('Read 3 gifts from 2 donors').waitFor();
  await page.locator('#upload').setInputFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]) });
  await page.getByText(/Could not read “cat.jpg”/).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 2, 'a bad file leaves the current list untouched');

  await page.getByText(/Self-check: 1 ask and 1 gift recorded here/).waitFor();

  // 9. About page shows the validation table from the model file.
  await page.goto(base + 'about.html');
  await page.getByText(/ours, the one in this app/).waitFor();
  await snap(page, 'about');

  // 10. The model file fails to load: the page falls back to the hand rule instead of breaking.
  const offline = await browser.newContext();
  const p2 = await offline.newPage();
  await p2.route('**/model.json', (r) => r.abort());
  await p2.goto(base);
  await p2.getByRole('button', { name: 'Load demo donor file' }).click();
  await p2.getByText('The model could not be loaded').waitFor();
  assert.equal(await p2.locator('.badge.ask').count(), 25);
  await offline.close();

  assert.deepEqual(errors.filter((e) => !/model\.json|ERR_FAILED/.test(e)), [], 'no script errors');
  console.log('e2e: all steps passed');
} finally {
  await browser.close();
  server.close();
}
