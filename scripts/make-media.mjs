// Rebuilds the pictures in docs/media so they cannot drift from the model file or the interface.
//
//   node scripts/make-media.mjs               cover only, without the picture of the donor page
//   SHOTS=/tmp/shots SHOT_SCALE=2 npm run e2e
//   node scripts/make-media.mjs /tmp/shots    cover, plus product screenshots cut from that test run
//
// The public demo runs in server mode, so the donor's page, the receipt and the ledger should be shown as that mode
// shows them. Give a second folder, saved by the server-mode test, and those three are taken from it:
//   SHOTS=/tmp/server-shots SHOT_SCALE=2 npm run e2e:server      (with API= and SITE=, against the deployed pair)
//   node scripts/make-media.mjs /tmp/shots /tmp/server-shots
//
// The cover's figures are read from site/model/model.json, which the notebook writes.
// Needs Chrome or Chromium. Set CHROME to its path if it is not found.
import { chromium } from 'playwright-core';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const here = (p) => new URL(p, import.meta.url).pathname;
const OUT = here('../docs/media/');
const model = JSON.parse(await readFile(here('../site/model/model.json'), 'utf8'));
const tests = model.validation.blend.tests;
const verdict = (d) => d.verdict ?? (d.hi < 0 ? 'behind' : d.lo > 0 ? 'ahead' : 'no clear difference');
const ahead = tests.filter((t) => verdict(t.blend_minus_rule).startsWith('ahead')).length;
const behind = tests.filter((t) => verdict(t.blend_minus_rule).startsWith('behind')).length;
const onlyJust = tests.filter((t) => verdict(t.blend_minus_rule) === 'ahead, only just').length;
if (behind > 0) throw new Error(`The cover says the app's ranking was never behind the hand rule, but it was in ${behind} tests. Rewrite the cover before publishing it.`);
const donors = model.validation.holdout_donors + model.validation.second_organisation.donors;
// The cover is set like the pages: the heading font from site/fonts, and the mark the stylesheet draws.
const serif = (await readFile(here('../site/fonts/dm-serif-display-latin.woff2'))).toString('base64');
const mark = (await readFile(here('../site/css/style.css'), 'utf8')).match(/--mark:url\("(data:image\/svg\+xml,[^"]+)"\)/)?.[1];
if (!mark) throw new Error('The stylesheet no longer carries the mark the cover shows.');

/** The cover. `phone` is a data URL of the donor page as the browser test saw it, or null. */
const PHONE_SKIP = 144; // CSS pixels of the donor page (at the phone's 310px inner width) hidden above the frame: the demo notice and the page's top bar
const cover = (phone) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family:"DM Serif Display"; src:url(data:font/woff2;base64,${serif}) format("woff2"); }
  html, body { margin:0; }
  body { width:1280px; height:720px; background:#fcfbf9; color:#262626; font-family:Inter,system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; display:flex; align-items:center; box-sizing:border-box; padding:0 64px; gap:56px; overflow:hidden; position:relative; }
  body::before { content:""; position:absolute; inset:0; background:repeating-linear-gradient(90deg,transparent 0 39px,#efe9e2 39px 40px),repeating-linear-gradient(0deg,transparent 0 39px,#efe9e2 39px 40px); -webkit-mask-image:radial-gradient(ellipse 70% 80% at 30% 0%,rgba(0,0,0,.9),transparent 75%); }
  .text { flex:1; min-width:0; position:relative; }
  h1 { font:400 88px/1 "DM Serif Display",Georgia,serif; margin:0 0 22px; letter-spacing:-.01em; color:#282828; display:flex; align-items:center; gap:22px; }
  h1 img { width:84px; height:84px; flex:none; }
  p.tag { font-size:33px; line-height:1.28; margin:0 0 28px; color:#282828; }
  .tiles { display:flex; flex-direction:column; gap:12px; }
  .tile { background:#fff; border:1.5px solid #e9e1d8; border-radius:16px; padding:12px 20px 14px; }
  .tile b { font-size:24px; line-height:1.25; color:#282828; font-weight:650; display:block; }
  .tile span { font-size:19px; line-height:1.3; display:block; margin-top:2px; color:#595959; }
  p.foot { font-size:16px; color:#595959; margin:20px 0 0; line-height:1.35; }
  .phone { flex:none; position:relative; width:330px; height:640px; border:10px solid #282828; border-radius:38px; overflow:hidden; background:#fcfbf9; box-shadow:0 18px 44px rgba(40,34,28,.26); }
  .phone img { width:100%; display:block; margin-top:-${PHONE_SKIP}px; }
</style>
<div class="text">
  <h1><img alt="" src="${mark}">Second Gift</h1>
  <p class="tag">Ask the right past donors.<br>Pay a vet bill that someone has checked.</p>
  <div class="tiles">
    <div class="tile"><b>Every bill is checked by a second person</b><span>before it can take a gift. The money goes to the clinic, never to a person.</span></div>
    <div class="tile"><b>Tested on ${donors.toLocaleString('en')} real donors of two charities</b><span>whom the model had not seen. Ahead of the best hand rule in ${ahead} of ${tests.length} comparisons${onlyJust ? ` (${onlyJust} only just)` : ''}, behind in none.</span></div>
    <div class="tile"><b>RM 0 hosting and inference</b><span>The model runs in the browser; site and server are on free plans. Fees and paid messages are the real costs.</span></div>
  </div>
  <p class="foot">Demo with simulated payments, synthetic donors and fictional animals. Both test charities are American. An entry for PetFinder.my - AI Fur Good; not affiliated with or operated by PetFinder.my.</p>
</div>
${phone ? `<div class="phone"><img alt="" src="${phone}"></div>` : ''}`;

const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const shots = process.argv[2], serverShots = process.argv[3];
  const files = shots ? (await readdir(shots)).sort() : [], serverFiles = serverShots ? (await readdir(serverShots)).sort() : [];
  /** The picture whose name ends in `suffix`: from the server-mode run when there is one and it has it, else from the first folder. */
  const find = (suffix) => {
    const s = serverFiles.find((x) => x.endsWith(suffix));
    if (s) return join(serverShots, s);
    const f = files.find((x) => x.endsWith(suffix));
    if (!f) throw new Error(`No picture ending in ${suffix} in ${shots}. Run the browser test with SHOTS set first.`);
    return join(shots, f);
  };
  const phone = shots ? 'data:image/png;base64,' + (await readFile(find('-donor-page.png'))).toString('base64') : null;
  if (!phone) console.log('No folder of test pictures given: the cover is drawn without the picture of the donor page.');
  await page.setContent(cover(phone));
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
  const fits = await page.evaluate(() => document.querySelector('.text').scrollHeight <= 720 && document.documentElement.scrollWidth <= 1280);
  if (!fits) throw new Error('The cover text no longer fits in 1280 × 720.');
  await page.screenshot({ path: join(OUT, 'cover.png') });
  console.log(`cover.png: ${donors.toLocaleString('en')} donors, ahead of the hand rule in ${ahead} of ${tests.length} comparisons, behind in ${behind}`);

  // Product screenshots: cut from the pictures the browser test saves, so they always show the interface as tested.
  if (shots) {
    // [picture from the test run, file to write, width of that page in CSS pixels, height to keep in CSS pixels (all of it when absent), CSS pixels to skip at the top]
    const wanted = [
      ['-donor-added.png', 'screenshot-1-who-to-ask.png', 1280, 1500],
      ['view-why.png', 'screenshot-2-why-this-donor.png', 1280],
      ['-bill-waiting.png', 'screenshot-3-bill-being-checked.png', 1280, 1250],
      ['-donor-page.png', 'screenshot-4-donor-page.png', 390],
      ['-receipt.png', 'screenshot-5-receipt.png', 390],
      ['-ledger-paid-out.png', 'screenshot-6-ledger.png', 1280],
      ['-month-prepared.png', 'screenshot-7-month-of-appeals.png', 1280, 900],
      ['about-1280.png', 'screenshot-8-validation.png', 1280, 1760, 1030],
    ];
    for (const [from, to, cssWidth, keep, skip = 0] of wanted) {
      const data = (await readFile(find(from))).toString('base64');
      await page.setContent(`<body style="margin:0"><img src="data:image/png;base64,${data}">`);
      const size = await page.evaluate(async () => { const i = document.images[0]; await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight }; });
      const scale = size.w / cssWidth;                                        // the test may have saved at 1× or 2×
      const top = Math.round(skip * scale), height = Math.min(size.h - top, Math.round((keep ?? Infinity) * scale));
      const cut = await browser.newPage({ viewport: { width: size.w, height }, deviceScaleFactor: 1 });
      await cut.setContent(`<body style="margin:0;overflow:hidden"><img style="display:block;margin-top:-${top}px" src="data:image/png;base64,${data}">`);
      await cut.evaluate(() => document.images[0].decode());
      await cut.screenshot({ path: join(OUT, to) });
      await cut.close();
      console.log(`${to}: ${size.w} × ${height}, from ${find(from)}`);
    }
  }
} finally { await browser.close(); }
