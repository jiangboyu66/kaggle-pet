// Turns a few animals of PetFinder.my's starter data for this competition into the list the bills page shows.
//
//   node scripts/import-starter-pets.mjs <folder with pets.csv>
//
// The folder comes from a private Kaggle notebook and stays out of this repository: the data set may be shown in a demo
// with credit, not passed on. What goes into the site is the animal's name, kind, sex, age and state, and two short
// texts we wrote from its record (scripts/animals/starter-selection.json). The rescuer's own words are not copied.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPE = { 1: 'dog', 2: 'cat' }, YOUNG = { dog: 'puppy', cat: 'kitten' }, SEX = { 1: 'male', 2: 'female' };
const years = (months) => { const n = Math.floor(months / 12); return n < 1 ? `${months} month${months === 1 ? '' : 's'} old` : `${n} year${n === 1 ? '' : 's'} old`; };

/** Comma-separated text with quoted fields, line breaks inside them included, as rows keyed by the first line. */
export function readRows(text) {
  const rows = [[]];
  let field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(field.replace(/\r$/, '')); field = ''; if (c === '\n') rows.push([]); }
    else field += c;
  }
  if (field || rows.at(-1).length) rows.at(-1).push(field); else rows.pop();
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i] ?? ''])));
}

/** One row of the starter data and one line of the selection, as the page shows them. */
export function toPet(row, pick) {
  const id = row.PetID, grown = TYPE[Number(row.Type)], sex = SEX[Number(row.Gender)], months = Number(row.Age);
  if (!/^[0-9a-f]{6,12}$/.test(id)) throw new Error(`“${id}” is not a record number of the starter data.`);
  if (!grown) throw new Error(`Animal ${id} is neither a dog nor a cat.`);
  if (!sex) throw new Error(`Animal ${id}: the record is for more than one animal, or its sex is missing.`);
  if (!Number.isInteger(months) || months < 1) throw new Error(`Animal ${id}: the age “${row.Age}” is not a number of months, or under one.`);
  if (!row.StateName) throw new Error(`Animal ${id}: no state.`);
  const name = (pick.name ?? row.Name).replace(/\s+/g, ' ').trim();
  if (!name) throw new Error(`Animal ${id} has no name in its record.`);
  return { id, name, kind: months < 12 ? YOUNG[grown] : grown, looks: `${sex}, ${years(months)} when listed`, state: row.StateName, need: pick.need, note: pick.note };
}

function main([folder]) {
  if (!folder) throw new Error('Usage: node scripts/import-starter-pets.mjs <folder with pets.csv>');
  const at = (path) => new URL('../' + path, import.meta.url);
  const byId = new Map(readRows(readFileSync(join(folder, 'pets.csv'), 'utf8')).map((r) => [r.PetID, r]));
  const pets = JSON.parse(readFileSync(at('scripts/animals/starter-selection.json'))).map((pick) => {
    if (!byId.has(pick.id)) throw new Error(`Animal ${pick.id} is not in pets.csv.`);
    if (!existsSync(at(`site/img/animals/${pick.id}.webp`))) throw new Error(`Animal ${pick.id} has no picture in site/img/animals/.`);
    return toPet(byId.get(pick.id), pick);
  });
  const line = (o) => JSON.stringify(o).replace(/"([A-Za-z]\w*)":/g, '$1: ').replace(/,(?=\w+: )/g, ', ');
  writeFileSync(at('site/js/starter-pets.js'), `// Written by scripts/import-starter-pets.mjs. Do not edit by hand.
// Real animals from the starter data PetFinder.my gave this competition (PetFinder.my Adoption Prediction), shown with
// credit as the organisers allow. The need and the note are our words. Not covered by this repository's licences.
export const STARTER = [
${pets.map((p) => '  ' + line(p) + ',').join('\n')}
];
`);
  console.log(`${pets.length} animals written.`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
