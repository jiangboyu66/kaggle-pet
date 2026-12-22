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
