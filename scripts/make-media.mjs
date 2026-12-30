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
// The cover is set like the pages: their two fonts, the mark the stylesheet draws, and one of the site's own photographs.
const inline = async (path, type) => `data:${type};base64,${(await readFile(here(path))).toString('base64')}`;
const display = await inline('../site/fonts/literata-600-latin.woff2', 'font/woff2'), text = await inline('../site/fonts/inter-latin.woff2', 'font/woff2');
const photo = await inline('../site/img/photos/hero-dog.webp', 'image/webp');
const mark = (await readFile(here('../site/css/style.css'), 'utf8')).match(/--mark:url\("(data:image\/svg\+xml,[^"]+)"\)/)?.[1];
if (!mark) throw new Error('The stylesheet no longer carries the mark the cover shows.');

/** The cover. `phone` is a data URL of the donor page as the browser test saw it, or null. */
const PHONE_SKIP = 150; // CSS pixels of the donor page (at the phone's 282px inner width) hidden above the frame: the demo notice and the page's top bar
const cover = (phone) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family:"Literata"; font-weight:600; src:url(${display}) format("woff2"); }
  @font-face { font-family:"Inter"; font-weight:400 700; src:url(${text}) format("woff2"); }
  html, body { margin:0; }
  body { width:1280px; height:720px; background:#0b5d3b; color:#fff; font-family:"Inter",system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; overflow:hidden; position:relative; }
  .text { position:absolute; left:60px; top:0; bottom:0; width:640px; display:flex; flex-direction:column; justify-content:center; }
  h1 { font:600 88px/1 "Literata",Georgia,serif; margin:0 0 24px; letter-spacing:-.035em; display:flex; align-items:center; gap:22px; white-space:nowrap; }
  h1 img { width:86px; height:86px; flex:none; }
  p.tag { font:600 32px/1.22 "Literata",Georgia,serif; letter-spacing:-.02em; margin:0 0 30px; color:#ffd23f; }
  .fact { border-top:1.5px solid rgba(255,255,255,.28); padding:15px 0 17px; }
  .fact b { font-size:23px; line-height:1.25; font-weight:650; display:block; }
  .fact span { font-size:18.5px; line-height:1.36; display:block; margin-top:3px; color:#d9ebdf; }
  p.foot { font-size:15px; color:#d9ebdf; margin:0; padding-top:16px; line-height:1.4; border-top:1.5px solid rgba(255,255,255,.28); }
  .photo { position:absolute; left:760px; top:0; width:520px; height:720px; object-fit:cover; object-position:56% 0; }
  .phone { position:absolute; left:872px; top:374px; width:300px; height:370px; border:9px solid #0c110e; border-bottom:0; border-radius:38px 38px 0 0; overflow:hidden; background:#fff; box-shadow:0 18px 50px rgba(12,17,14,.5); }
  .phone img { width:100%; display:block; margin-top:-${PHONE_SKIP}px; }
</style>
<div class="text">
  <h1><img alt="" src="${mark}">Second Gift</h1>
  <p class="tag">Ask the right past donors.<br>Pay a vet bill that someone has checked.</p>
  <div class="fact"><b>Every bill is checked by a second person</b><span>before it can take a gift. The money goes to the clinic, never to a person.</span></div>
  <div class="fact"><b>Tested on ${donors.toLocaleString('en')} real donors of two charities</b><span>whom the model had not seen. Ahead of the best hand rule in ${ahead} of ${tests.length} comparisons${onlyJust ? ` (${onlyJust} only just)` : ''}, behind in none.</span></div>
  <div class="fact"><b>RM 0 hosting and inference</b><span>The model runs in the browser; site and server are on free plans. Fees and paid messages are the real costs.</span></div>
  <p class="foot">Demo with simulated payments, synthetic donors and fictional bills; the photographs are public domain. Both test charities are American. An entry for PetFinder.my - AI Fur Good; not affiliated with or operated by PetFinder.my.</p>
</div>
<img class="photo" alt="" src="${photo}">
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
  const fits = await page.evaluate(() => { const t = document.querySelector('.text'), inside = [...t.children].map((e) => e.getBoundingClientRect()); return inside[0].top >= 24 && inside.at(-1).bottom <= 696 && t.scrollWidth <= t.clientWidth && document.documentElement.scrollWidth <= 1280; });
  if (!fits) throw new Error('The cover text no longer fits in 1280 × 720.');
  await page.screenshot({ path: join(OUT, 'cover.png') });
  console.log(`cover.png: ${donors.toLocaleString('en')} donors, ahead of the hand rule in ${ahead} of ${tests.length} comparisons, behind in ${behind}`);

  // Product screenshots: cut from the pictures the browser test saves, so they always show the interface as tested.
  if (shots) {
    // [picture from the test run, file to write, width of that page in CSS pixels, height to keep in CSS pixels (all of it when absent), CSS pixels to skip at the top]
    const wanted = [
      ['-first-visit.png', 'screenshot-1-first-page.jpg', 1280, 1348],
      ['-donor-added-as-card.png', 'screenshot-2-who-to-ask.jpg', 1280, 2456, 2236],
      ['view-why.png', 'screenshot-3-why-this-donor.jpg', 1280],
      ['-bill-waiting.png', 'screenshot-4-bill-being-checked.jpg', 1280, 1490],
      ['-donor-page.png', 'screenshot-5-donor-page.jpg', 390, 1545],
      ['-receipt.png', 'screenshot-6-receipt.jpg', 390, 2310],
      ['-ledger-paid-out.png', 'screenshot-7-ledger.jpg', 1280, 2680],
      ['-month-prepared.png', 'screenshot-8-month-of-appeals.jpg', 1280, 1560, 2150],
      ['-about.png', 'screenshot-9-validation.jpg', 1280, 1800, 1650],
      ['view-question.png', 'screenshot-10-four-short-steps.jpg', 1280],
      ['-added-by-asking.png', 'screenshot-11-what-asking-adds.jpg', 1280, 1640, 1370],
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
      await cut.screenshot({ path: join(OUT, to), type: 'jpeg', quality: 90 });   // photographs: as PNG files they would be several megabytes each
      await cut.close();
      console.log(`${to}: ${size.w} × ${height}, from ${find(from)}`);
    }
  }
} finally { await browser.close(); }
