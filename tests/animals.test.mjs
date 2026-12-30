// The real animals on the bills page: what the site shows has to be what the shelters' records say, with the source
// named, nothing private in it, and a practice bill that the ledger's own rules accept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { CARE, DATASET, toCard } from '../scripts/import-animals.mjs';
import { readRows, toPet } from '../scripts/import-starter-pets.mjs';
import { isStarter, practiceId, recordOf } from '../site/js/records.js';
import { ANIMALS, SOURCE } from '../site/js/animals.js';
import { STARTER } from '../site/js/starter-pets.js';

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
  const listed = (await readFile(at('site/js/app.js'), 'utf8')).match(/const RECORD_PHOTOS = new Set\(\[([^\]]*)\]\)/)[1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
  const dir = at('site/img/animals/'), there = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith('.webp')).map((f) => f.replace('.webp', '')) : [];
  assert.deepEqual([...listed].sort(), there.sort());
  for (const id of listed) assert.ok([...ANIMALS, ...STARTER].some((a) => String(a.id) === id), `record ${id} is on the page`);
  for (const a of STARTER) assert.ok(listed.includes(a.id), `${a.name} is shown with the photo from the record`);
});

test('the starter animals are twelve, fit the bill form, and carry only what the page needs', async () => {
  const picks = await json('scripts/animals/starter-selection.json');
  assert.equal(STARTER.length, 12);
  assert.deepEqual(STARTER.map((a) => [a.id, a.need, a.note]), picks.map((p) => [p.id, p.need, p.note]));
  for (const a of STARTER) {
    assert.deepEqual(Object.keys(a), ['id', 'name', 'kind', 'looks', 'state', 'need', 'note'], 'no rescuer, no original text');
    assert.ok(a.name.length <= 40 && a.need.length <= 120 && a.note.length <= 280, `${a.name} is not cut short by the ledger`);
    assert.match(a.looks, /^(fe)?male, \d+ (month|year)s? old when listed$/);
    assert.ok(!/@|https?:|\d{5,}/.test(a.need + a.note), `${a.name}: no address or telephone number`);
    const id = practiceId(a.id, 'ab12');
    assert.ok(id.length <= 40 && recordOf(id) === a.id && isStarter(recordOf(id)), 'the id of its practice bill says which record it is');
  }
  assert.equal(recordOf(practiceId(ANIMALS[0].id, 'ab12')), ANIMALS[0].id);
  assert.ok(!isStarter(ANIMALS[0].id));
  for (const other of ['bill-milo', 'bill-my-ab12', 'bill-tw12-ab12', 'bill-ab12cd34']) assert.equal(recordOf(other), null, other);
});

test('the import of starter animals reads quoted text and refuses what it cannot place', () => {
  const row = { PetID: 'ab12cd34e', Name: ' Oyen  Two ', Type: '2', Gender: '1', Age: '12', StateName: 'Perak' }, pick = { id: 'ab12cd34e', need: 'x', note: 'y' };
  assert.deepEqual(readRows('PetID,Description\r\na1,"one, ""two""\nthree"\nb2,\n'), [{ PetID: 'a1', Description: 'one, "two"\nthree' }, { PetID: 'b2', Description: '' }]);
  assert.deepEqual(toPet(row, pick), { id: 'ab12cd34e', name: 'Oyen Two', kind: 'cat', looks: 'male, 1 year old when listed', state: 'Perak', need: 'x', note: 'y' });
  assert.equal(toPet({ ...row, Type: '1', Age: '1' }, pick).kind, 'puppy');
  assert.throws(() => toPet({ ...row, Gender: '3' }, pick), /more than one animal/);
  assert.throws(() => toPet({ ...row, PetID: '../x' }, pick), /not a record number/);
  assert.throws(() => toPet({ ...row, Type: '9' }, pick), /neither a dog nor a cat/);
  assert.throws(() => toPet({ ...row, Age: '' }, pick), /not a number of months/);
});
