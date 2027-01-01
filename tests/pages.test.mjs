// The pages have no build step, so nothing bundles their modules. Each page therefore names every module it needs
// in its head (<link rel="modulepreload">): the browser then fetches them together, not one link of the import chain
// at a time, which on a slow phone connection is the difference between two round trips and four.
// These tests keep those lists true: a module added to the code and not to a page fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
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

// The look: one web font for headings and one for the text of the desk pages, both kept in the site itself, and one mark drawn by the stylesheet.
test('every page fetches the fonts the stylesheet names, and the fonts are in the site with their licences', async () => {
  const css = await read('css/style.css');
  const fonts = [...css.matchAll(/url\("\.\.\/(fonts\/[^"]+\.woff2)"\)/g)].map((m) => m[1]);
  assert.deepEqual(fonts, ['fonts/literata-600-latin.woff2', 'fonts/inter-latin.woff2'], 'the heading font, then the text font');
  const [heading, text] = fonts, ask = (font) => `<link rel="preload" href="${font}" as="font" type="font/woff2" crossorigin>`;
  for (const [font, most, licence, owner] of [[heading, 18_000, 'Literata', /The Literata Project Authors/], [text, 26_000, 'Inter', /The Inter Project Authors/]]) {
    const bytes = await readFile(join(ROOT, font)), words = await read(`fonts/${licence}-OFL.txt`);
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', `${font} is a WOFF2 font`);
    assert.ok(bytes.length < most, `${font} is a small subset (${bytes.length} bytes)`);
    assert.match(words, /SIL Open Font License, Version 1\.1/, 'the licence travels with the font');
    assert.match(words, owner);
  }
  assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(css), 'the stylesheet fetches nothing from another site');
  for (const page of PAGES) {
    const html = await read(page);
    assert.ok(html.includes(ask(heading)), `${page} asks for the heading font, so a heading does not change face after it is shown`);
    if (page === 'give.html') {
      // The donor's page is the one opened on slow phones, and it shows no heading until its code has run. So the font is
      // asked for after that code, not before it. Measured on the public demo (slowed processor, 400 kbit/s): asked for
      // first, the font put the Give button 0.4 s later; not asked for until a heading was drawn, it was still on its
      // way when the page was already usable, so the heading would change face in front of the donor.
      assert.ok(html.indexOf('rel="preload"') > html.lastIndexOf('rel="modulepreload"'), 'the donor page asks for the font after the code it needs to work');
      // Its text stays in the phone's own font, so the second font is never fetched there.
      assert.ok(html.includes('<body class="donor">') && !html.includes(text), 'the donor page does not ask for the text font');
      assert.match(css, /body:not\(\.donor\) \{ --sans:"Inter"/, 'the text font is named for the other pages only');
      assert.match(css, /\n {2}--sans:system-ui,/, 'and the default is the device’s own font');
      continue;
    }
    assert.ok(html.includes(ask(text)), `${page} asks for the text font`);
    assert.ok(html.lastIndexOf('rel="preload"') < html.indexOf('rel="stylesheet"'), `${page}: the fonts are asked for before the stylesheet`);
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
    ['max-width:520px;margin:0auto;padding:1.25rem1rem1rem', 'main.narrow{max-width:520px;margin:0auto;padding:1.25rem1rem1rem;}'.replace(';}', '}')],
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
  assert.match(await read('img/LICENSE-fluentui-emoji.txt'), /MIT License/, 'the licence of the drawings is beside them');
  assert.match(await read('css/LICENSE-lucide.txt'), /ISC License/, 'the licence of the icons is beside the stylesheet that carries them');
});

/** Width and height of a WebP picture, from its first bytes (a lossy file, or one with an extended header). */
function sizeOfWebp(b) {
  const kind = b.subarray(12, 16).toString('latin1');
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  throw new Error('not a WebP file this test can read: ' + kind);
}
// The photographs: public domain (CC0) only, kept in the site itself, each traceable to the page it came from.
test('every photograph in the site is small, in use, and listed with its source, its licence and its checksum', async () => {
  const files = (await readdir(join(ROOT, 'img/photos'))).sort(), list = await readFile(new URL('../docs/third-party.md', import.meta.url), 'utf8');
  assert.ok(files.length >= 8, 'the folder was read');
  const app = await read('js/app.js'), named = new Set();
  for (const page of PAGES) {
    for (const [tag, src] of (await read(page)).matchAll(/<img [^>]*src="(img\/photos\/[^"]+)"[^>]*>/g)) {
      named.add(src.slice('img/photos/'.length));
      const [, w, hgt] = tag.match(/width="(\d+)" height="(\d+)"/) ?? [];
      assert.deepEqual([Number(w), Number(hgt)], sizeOfWebp(await readFile(join(ROOT, src))), `${page}: the size written beside ${src} is the size of the file, so nothing jumps when it arrives`);
    }
  }
  const bills = app.match(/const DEMO_PHOTOS = \{([^}]+)\}/)[1];
  for (const [, bill, photo] of bills.matchAll(/'([\w-]+)': \['(\w+)', \d+\]/g)) {
    named.add(photo + '.webp');
    assert.ok((await read('js/demo.js')).includes(`'${bill}'`), `${bill} is a bill of the demo`);
  }
  assert.deepEqual([...named].sort(), files, 'the pages and the demo bills show every photograph in the folder, and none that is missing');
  for (const file of files) {
    const bytes = await readFile(join(ROOT, 'img/photos', file)), row = list.split('\n').find((line) => line.includes(`\`${file}\``)) ?? '';
    assert.equal(bytes.subarray(0, 4).toString('latin1') + bytes.subarray(8, 12).toString('latin1'), 'RIFFWEBP', `${file} is a WebP picture`);
    assert.ok(bytes.length < 90_000, `${file} stays small (${bytes.length} bytes)`);
    assert.match(row, /https:\/\/wordpress\.org\/photos\/photo\/[0-9a-f]+\//, `docs/third-party.md names the page ${file} came from`);
    assert.ok(row.includes(createHash('sha256').update(bytes).digest('hex')), `docs/third-party.md holds the checksum of ${file}`);
  }
  assert.match(list, /CC0/, 'and the licence');
  // A photo that somebody uploads must never end up in the picture a donor can download. The browser test looks at the file itself.
  assert.match(await read('js/ui/give.js'), /pic\.src = b\.stock \? b\.photo : b\.art;/, 'the downloadable card holds one of these photographs or a drawing');
});

test('the README names the server version that is in this repository', async () => {
  const [readme, app] = await Promise.all(['README.md', 'server/src/app.js'].map((f) => readFile(new URL('../' + f, import.meta.url), 'utf8')));
  const version = /export const VERSION = '([\d.]+)'/.exec(app)[1];
  assert.ok(readme.includes(`**The server in this repository is version ${version}**`), `README.md should say that the server here is version ${version}`);
});
