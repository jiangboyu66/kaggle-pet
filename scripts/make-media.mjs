// Rebuilds the pictures in docs/media so they cannot drift from the model file or the interface.
//
//   node scripts/make-media.mjs               cover only
//   SHOTS=/tmp/shots SHOT_SCALE=2 npm run e2e
//   node scripts/make-media.mjs /tmp/shots    cover, plus product screenshots cut from that test run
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
const top20 = tests.find((t) => t.test === 'KDD holdout' && t.share === 0.2);
const random = model.validation.per_1000_asks_top20.Random.dollars;
const overRandom = Math.round((top20.blend / random - 1) * 100);
const better = tests.filter((t) => t.blend_minus_rule.lo > 0).length;
const worse = tests.filter((t) => t.blend_minus_rule.hi < 0).length;
if (worse > 0) throw new Error(`The cover says the app's ranking was never clearly below the hand rule, but it was in ${worse} tests. Rewrite the cover before publishing it.`);

const cover = `<!doctype html><meta charset="utf-8"><style>
  html, body { margin:0; }
  body { width:1280px; height:720px; background:#faf7f2; color:#1f2937; font-family:Inter,system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; display:flex; flex-direction:column; justify-content:center; padding:0 90px; box-sizing:border-box; }
  h1 { font-size:104px; line-height:1; margin:40px 0 26px; letter-spacing:-.02em; } h1 span { color:#b93a0b; }
  p.tag { font-size:36px; line-height:1.3; margin:0 0 34px; max-width:980px; }
  .tiles { display:flex; gap:22px; }
  .tile { background:#fff; border:2px solid #e4ddd2; border-radius:16px; padding:18px 26px 20px; flex:1; }
  .tile b { display:block; font-size:44px; line-height:1.15; color:#b93a0b; }
  .tile span { font-size:23px; line-height:1.3; display:block; margin-top:4px; }
  p.foot { font-size:20px; color:#5b6472; margin:40px 0 0; line-height:1.35; }
</style>
<h1>🐾 Second <span>Gift</span></h1>
<p class="tag">Ask the right past donors, and send the money to a named vet bill.</p>
<div class="tiles">
  <div class="tile"><b>+${overRandom}%</b><span>raised per ask, against asking at random</span></div>
  <div class="tile"><b>${better} of ${tests.length} tests</b><span>clearly ahead of the best hand rule, none clearly behind</span></div>
  <div class="tile"><b>RM 0</b><span>hosting and inference: it runs in the browser</span></div>
</div>
<p class="foot">Tested on real donations to two US charities, on donors the model had not seen. The first figure: first charity, top 20% asked. Every payment in the demo is simulated. An entry for PetFinder.my – AI Fur Good, not operated by PetFinder.my.</p>`;

const executablePath = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await page.setContent(cover);
  await page.evaluate(() => document.fonts.ready);
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= 720 && document.documentElement.scrollWidth <= 1280);
  if (!fits) throw new Error('The cover text no longer fits in 1280 × 720.');
  await page.screenshot({ path: join(OUT, 'cover.png') });
  console.log(`cover.png: +${overRandom}% against random, ${better} of ${tests.length} tests clearly ahead of the hand rule`);

  // Product screenshots: cut from the pictures the browser test saves, so they always show the interface as tested.
  const shots = process.argv[2];
  if (shots) {
    const files = await readdir(shots);
    const find = (suffix) => { const f = files.find((x) => x.endsWith(suffix)); if (!f) throw new Error(`No picture ending in ${suffix} in ${shots}. Run the browser test with SHOTS set first.`); return join(shots, f); };
    // [picture from the test run, file to write, width of that page in CSS pixels, height to keep from the top in CSS pixels (all of it when absent)]
    const wanted = [
      ['-donor-added.png', 'screenshot-1-who-to-ask.png', 1280, 1850],
      ['view-why.png', 'screenshot-2-why-this-donor.png', 1280],
      ['-donor-page.png', 'screenshot-3-donor-page.png', 390],
      ['-receipt.png', 'screenshot-4-receipt.png', 390],
      ['-ledger-paid-out.png', 'screenshot-5-ledger.png', 1280, 1650],
      ['about-1280.png', 'screenshot-6-validation.png', 1280, 1870],
    ];
    for (const [from, to, cssWidth, keep] of wanted) {
      const data = (await readFile(find(from))).toString('base64');
      await page.setContent(`<body style="margin:0"><img src="data:image/png;base64,${data}">`);
      const size = await page.evaluate(async () => { const i = document.images[0]; await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight }; });
      const height = Math.min(size.h, Math.round((keep ?? Infinity) * size.w / cssWidth)); // the test may have saved at 1× or 2×
      const cut = await browser.newPage({ viewport: { width: size.w, height }, deviceScaleFactor: 1 });
      await cut.setContent(`<body style="margin:0;overflow:hidden"><img style="display:block" src="data:image/png;base64,${data}">`);
      await cut.evaluate(() => document.images[0].decode());
      await cut.screenshot({ path: join(OUT, to) });
      await cut.close();
      console.log(`${to}: ${size.w} × ${height}`);
    }
  }
} finally { await browser.close(); }
