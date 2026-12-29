// The real animals on the bills page: what the site shows has to be what the shelters' records say, with the source
// named, nothing private in it, and a practice bill that the ledger's own rules accept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { CARE, DATASET, toCard } from '../scripts/import-animals.mjs';
import { ANIMALS, SOURCE } from '../site/js/animals.js';

const at = (path) => new URL('../' + path, import.meta.url);
const json = async (path) => JSON.parse(await readFile(at(path), 'utf8'));

test('the page’s list is what the import makes of the kept records and the selection', async () => {
  const { source, records } = await json('scripts/animals/records.json'), picks = await json('scripts/animals/selection.json');
  assert.deepEqual(records.map((r) => r.animal_id), picks.map((p) => p.id));
  assert.deepEqual(ANIMALS, records.map((r, i) => toCard(r, picks[i])));
  assert.deepEqual(SOURCE, source);
  assert.deepEqual([SOURCE.animals, SOURCE.shelters, SOURCE.withCareNote], [8839, 37, 363]);
  assert.match(SOURCE.sha256, /^[0-9a-f]{64}$/);
  assert.equal(DATASET.licencePage, 'https://data.gov.tw/license');
});

test('every animal is there once, with a note about its health, and fits the bill form', () => {
  assert.equal(new Set(ANIMALS.map((a) => a.id)).size, ANIMALS.length);
  assert.ok(ANIMALS.length >= 20);
  for (const a of ANIMALS) {
    assert.match(a.original, CARE, `${a.name}: the shelter's note mentions an illness, an injury or a treatment`);
    assert.ok(a.name.length <= 40 && a.need.length <= 120 && a.note.length <= 280, `${a.name} is not cut short by the ledger`);
    assert.ok(['dog', 'puppy', 'cat', 'kitten'].includes(a.kind));
    // An animal without a name in its record is called by its number: we do not invent names for real animals.
    assert.equal(a.named, !/^(Dog|Puppy|Cat|Kitten) \d+$/.test(a.name));
    assert.match(a.since, /^20\d\d-\d\d-\d\d$/);
    assert.match(`bill-tw${a.id}-ab12`, /^bill-tw(\d{4,7})-/, 'the id of its practice bill says which record it is');
  }
});

test('no telephone number, address or mail address of a shelter or a person is kept', async () => {
  for (const file of ['scripts/animals/records.json', 'scripts/animals/selection.json', 'site/js/animals.js']) {
    const text = (await readFile(at(file), 'utf8')).replace(/"album_file": "[^"]+"/g, '');
    assert.ok(!/shelter_tel|shelter_address|@|\(0\d\)|\b09\d{2}/.test(text), file);
  }
});

test('the import refuses what it cannot translate or place, instead of guessing', async () => {
  const { records } = await json('scripts/animals/records.json'), [pick] = await json('scripts/animals/selection.json'), row = records[0];
  assert.throws(() => toCard({ ...row, animal_colour: '紫色' }, pick), /no English here for the colour “紫色”/);
  assert.throws(() => toCard({ ...row, shelter_name: '別的收容所' }, pick), /no English here for the shelter/);
  assert.throws(() => toCard({ ...row, animal_kind: '其他' }, pick), /neither a dog nor a cat/);
  assert.throws(() => toCard({ ...row, animal_remark: ' ' }, pick), /note is empty/);
});

test('the photographs the page asks for are the ones in the site', async () => {
  const listed = (await readFile(at('site/js/app.js'), 'utf8')).match(/const RECORD_PHOTOS = new Set\(\[([^\]]*)\]\)/)[1].split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const dir = at('site/img/animals/'), there = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith('.webp')).map((f) => Number(f.replace('.webp', ''))) : [];
  assert.deepEqual([...listed].sort(), there.sort());
  for (const id of listed) assert.ok(ANIMALS.some((a) => a.id === id), `record ${id} is on the page`);
});
