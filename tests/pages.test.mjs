// The pages have no build step, so nothing bundles their modules. Each page therefore names every module it needs
// in its head (<link rel="modulepreload">): the browser then fetches them together, not one link of the import chain
// at a time, which on a slow phone connection is the difference between two round trips and four.
// These tests keep those lists true: a module added to the code and not to a page fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';

const ROOT = new URL('../site/', import.meta.url).pathname;
const PAGES = ['index.html', 'give.html', 'ledger.html', 'about.html'];
const read = (file) => readFile(join(ROOT, file), 'utf8');

/** The local modules a piece of code imports, as paths under site/. */
function importsOf(code, from) {
  const found = [...code.matchAll(/\b(?:import|export)\b[^;'"]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g), ...code.matchAll(/\bimport\s*['"](\.{1,2}\/[^'"]+)['"]/g)];
  return found.map((m) => normalize(join(dirname(from), m[1])).split('\\').join('/')).filter((file) => existsSync(join(ROOT, file)));
}
/** Every module a page ends up loading through imports, and how many links of the chain away the farthest one is. */
async function needs(page) {
  const html = await read(page), depth = new Map();
  const walk = async (file, d) => {
    if ((depth.get(file) ?? Infinity) <= d) return;
    depth.set(file, d);
    for (const dep of importsOf(await read(file), file)) await walk(dep, d + 1);
  };
  const entries = [...html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  for (const entry of entries) for (const dep of importsOf(await read(entry), entry)) await walk(dep, 1);
  for (const inline of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) for (const dep of importsOf(inline[1], page)) await walk(dep, 1);
  return { html, entries, modules: [...depth.keys()].sort(), chain: Math.max(0, ...depth.values()) };
}
const preloaded = (html) => [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);

for (const page of PAGES) {
  test(`${page} names every module it needs, and no other`, async () => {
    const { html, entries, modules } = await needs(page);
    assert.ok(modules.length >= 10, 'the import graph was read');
    const lines = modules.map((file) => `<link rel="modulepreload" href="${file}">`).join('\n');
    assert.deepEqual(preloaded(html).sort(), modules, `the head of site/${page} should hold exactly these lines:\n${lines}\n`);
    assert.ok(html.indexOf('rel="modulepreload"') < html.indexOf('</head>'), 'the links are in the head, where the browser reads them first');
    for (const entry of entries) assert.ok(!modules.includes(entry), 'the page’s own script is fetched by its script tag');
  });
}

test('the import chains are short enough to be worth flattening, and are flattened', async () => {
  for (const page of PAGES) {
    const { html, modules, chain } = await needs(page);
    assert.ok(chain >= 1 && chain <= 3, `${page}: the farthest module is ${chain} import(s) away`);
    assert.equal(preloaded(html).length, modules.length);
  }
});

// The look: one web font for headings, kept in the site itself, and one mark drawn by the stylesheet.
test('every page fetches the heading font the stylesheet names, and the font is in the site with its licence', async () => {
  const css = await read('css/style.css');
  const fonts = [...css.matchAll(/url\("\.\.\/(fonts\/[^"]+\.woff2)"\)/g)].map((m) => m[1]);
  assert.equal(fonts.length, 1, 'the stylesheet names one font file');
  const bytes = await readFile(join(ROOT, fonts[0]));
  assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', 'the file is a WOFF2 font');
  assert.ok(bytes.length < 20_000, `the font is a small subset (${bytes.length} bytes)`);
  assert.match(await read('fonts/Geist-OFL.txt'), /SIL Open Font License, Version 1\.1/, 'the licence travels with the font');
  assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(css), 'the stylesheet fetches nothing from another site');
  for (const page of PAGES) {
    const html = await read(page);
    if (page === 'give.html') {
      // The donor's page is the one opened on slow phones, and it shows no heading until its code has run. So the font is
      // asked for after that code, not before it. Measured on the public demo (slowed processor, 400 kbit/s): asked for
      // first, the font put the Give button 0.4 s later; not asked for until a heading was drawn, it was still on its
      // way when the page was already usable, so the heading would change face in front of the donor.
      assert.ok(html.includes(`<link rel="preload" href="${fonts[0]}" as="font" type="font/woff2" crossorigin>`), 'the donor page asks for the font');
      assert.ok(html.indexOf('rel="preload"') > html.lastIndexOf('rel="modulepreload"'), 'the donor page asks for the font after the code it needs to work');
      continue;
    }
    assert.ok(html.includes(`<link rel="preload" href="${fonts[0]}" as="font" type="font/woff2" crossorigin>`), `${page} preloads the font, so a heading does not change face after it is shown`);
    assert.ok(html.indexOf('rel="preload"') < html.indexOf('rel="stylesheet"'), `${page}: the font is asked for before the stylesheet`);
  }
});

test('the tab icon of every page is the mark the stylesheet draws beside the name', async () => {
  const mark = (await read('css/style.css')).match(/--mark:url\("(data:image\/svg\+xml,[^"]+)"\)/)?.[1];
  assert.ok(mark, 'the stylesheet carries the mark');
  for (const page of PAGES) assert.ok((await read(page)).includes(`<link rel="icon" type="image/svg+xml" href="${mark}">`), `${page} shows the same mark in the tab`);
  assert.ok(!/🐾 Second Gift/.test(await read('js/app.js')), 'the name is not led by an emoji any more');
});

// The donor's page on a slow phone: its opening line must not wait for the stylesheet.
test("the donor page paints its opening line from styles of its own, which are the stylesheet's values", async () => {
  const css = await read('css/style.css'), html = await read('give.html');
  const head = html.slice(0, html.indexOf('</head>')), body = html.slice(html.indexOf('<body'));
  assert.ok(!/rel="stylesheet"/.test(head), 'no stylesheet in the head: it would hold back the first words');
  const opening = body.indexOf('Opening the appeal'), sheet = body.indexOf('<link rel="stylesheet" href="css/style.css">'), script = body.indexOf('<script type="module"');
  assert.ok(opening > 0 && opening < sheet && sheet < script, 'the opening line, then the stylesheet, then the script (which waits for the stylesheet)');
  const inline = head.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(inline, 'the head carries the few styles the opening line needs');
  assert.ok(Buffer.byteLength(inline) < 1000, 'and they stay few');
  // They must never outrank the stylesheet on the page the script draws later: no ids, and classes only the opening line has.
  const selectors = inline.replace(/\{[^}]*\}/g, ',').split(',').map((s) => s.trim()).filter(Boolean);
  for (const s of selectors) assert.match(s, /^(\*|body|main|\.opening|\.skeleton( span(:nth-child\(\d\))?)?)$/, `“${s}” is a selector that only the opening line, or everything, can match`);
  assert.ok(/<p class="opening [^"]*">Opening the appeal/.test(body), 'the opening line carries the class those styles name');
  // Same values as the stylesheet, so nothing moves or changes colour when it arrives.
  const token = (name) => css.match(new RegExp(`--${name}:([^;]+);`))[1].trim();
  const squeeze = (s) => s.replace(/var\(--([a-z-]+)\)/g, (_, n) => token(n)).replace(/\s+/g, '').replace(/;}/g, '}');
  const all = squeeze(css), mine = squeeze(inline);
  for (const rule of mine.match(/\.skeleton[^{]*\{[^}]*\}/g)) assert.ok(all.includes(rule), `the stylesheet has the same rule: ${rule}`);
  assert.equal(mine.match(/\.skeleton[^{]*\{[^}]*\}/g).length, 5, 'all five skeleton rules are there');
  for (const [mineHas, sheetHas] of [
    [`background:${token('bg')}`, 'background:' + token('bg')], [`color:${token('text')}`, 'color:' + token('text')],
    [squeeze(`font:16px/1.5 ${token('sans')}`), squeeze(`font:16px/1.5 ${token('sans')}`)],
    ['max-width:520px', 'main.narrow{max-width:520px}'], ['padding:1.25rem1rem1rem', 'padding:1.25rem1rem1rem'],
    ['margin:.4em0.8em', 'p{margin:.4em0.8em}'], [`color:${token('muted')}`, `.muted{color:${token('muted')}}`], ['*{box-sizing:border-box}', '*{box-sizing:border-box}'],
  ]) { assert.ok(mine.includes(mineHas), `the page's own styles say ${mineHas}`); assert.ok(all.includes(sheetHas), `and the stylesheet says ${sheetHas}`); }
});

// The animals: drawn portraits kept in the site itself, so every device shows the same animal and nothing is fetched from elsewhere.
test('every kind of animal a bill can be has a drawn portrait in the site, and the licences travel with the files', async () => {
  const kinds = (await read('js/app.js')).match(/export const KINDS = \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  assert.ok(kinds.length >= 7 && kinds.includes('other'), 'the list of kinds was read');
  for (const kind of kinds) {
    const bytes = await readFile(join(ROOT, `img/${kind}.webp`));
    assert.equal(bytes.subarray(0, 4).toString('latin1') + bytes.subarray(8, 12).toString('latin1'), 'RIFFWEBP', `img/${kind}.webp is a WebP picture`);
    assert.ok(bytes.length < 12_000, `img/${kind}.webp stays small (${bytes.length} bytes)`);
  }
  for (const m of (await read('js/demo.js')).matchAll(/kind: '([a-z]+)'/g)) assert.ok(kinds.includes(m[1]), `the demo bill kind “${m[1]}” has a portrait`);
  for (const m of (await read('index.html')).matchAll(/<img src="(img\/[^"]+)"/g)) assert.ok(existsSync(join(ROOT, m[1])), `the first page shows ${m[1]}, which exists`);
  assert.match(await read('img/LICENSE-fluentui-emoji.txt'), /MIT License/, 'the licence of the drawings is beside them');
  assert.match(await read('css/LICENSE-lucide.txt'), /ISC License/, 'the licence of the icons is beside the stylesheet that carries them');
  assert.match(await read('css/LICENSE-pawpath.txt'), /MIT License[\s\S]+Yixuan/, 'the notice of the project whose palette the stylesheet uses is beside it');
});
