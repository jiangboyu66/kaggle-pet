// Turns Taiwan's open data on animals waiting for adoption into the short list the bills page shows.
//
//   curl -o adopt.json "https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1"
//   node scripts/import-animals.mjs adopt.json
//
// Which animals, and the English of each shelter's note, are in scripts/animals/selection.json. Everything else is
// read from the official file. The script stops when a chosen animal is no longer in the file, or a word has no
// translation here, instead of guessing. Shelters' telephone numbers and addresses are left out.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const DATASET = {
  name: 'Animals for adoption', original: '動物認領養', agency: 'Ministry of Agriculture, Taiwan', agencyOriginal: '農業部',
  page: 'https://data.gov.tw/dataset/85903', licence: 'Open Government Data License, version 1.0', licencePage: 'https://data.gov.tw/license',
};
const SHELTERS = {
  新竹縣動物保護教育園區: 'Hsinchu County Animal Protection Education Park', 臺北市動物之家: 'Taipei City Animal Shelter',
  臺南市動物之家灣裡站: 'Tainan City Animal Shelter, Wanli', 基隆市寵物銀行: 'Keelung City Pet Bank',
  新北市新店區公立動物之家: 'New Taipei City Animal Shelter, Xindian', 新北市三芝區公立動物之家: 'New Taipei City Animal Shelter, Sanzhi',
  新北市板橋區公立動物之家: 'New Taipei City Animal Shelter, Banqiao', 臺中市動物之家后里園區: 'Taichung City Animal Shelter, Houli',
  南投縣公立動物收容所: 'Nantou County Animal Shelter', 苗栗縣動物保護教育園區: 'Miaoli County Animal Protection Education Park',
};
const BREEDS = { 混種犬: 'mixed breed', 混種貓: 'mixed breed', 貴賓犬: 'poodle', 約克夏: 'Yorkshire terrier', 柴犬: 'Shiba Inu', 臘腸犬: 'dachshund' };
const COLOURS = {
  狗: { 黑色: 'black', 黃色: 'tan', 黑白色: 'black and white', 黑黃色: 'black and tan', 白色: 'white', 灰色: 'grey', 棕色: 'brown', 虎斑色: 'brindle' },
  貓: { 黑色: 'black', 黃色: 'ginger', 黃白色: 'ginger and white', 黑白色: 'black and white', 白色: 'white', 虎斑色: 'tabby', 虎斑白色: 'tabby and white' },
};
const SEX = { M: 'male', F: 'female' }, AGE = { ADULT: 'adult', CHILD: 'young', '': '' }, SIZE = { SMALL: 'small', MEDIUM: 'medium-sized', BIG: 'large' };
/** Words for an illness, an injury or a treatment. Used only to count how many shelter notes mention one. */
export const CARE = /骨折|截肢|傷|治療|感冒|鼻氣管炎|腹水|皮膚病|皮膚|疥|黴|眼膿|眼疾|失明|盲|腫瘤|腫|手術|血尿|血便|FPV\(\+\)|貓瘟|犬瘟|心絲蟲|車禍|癱|跛|獸夾|口炎|腎|癲癇|神經症狀|醫療|貧血|焦蟲|艾利希|下痢|脫水|腹瀉|感染/;

const word = (map, key, what, id) => {
  if (!(key in map)) throw new Error(`Animal ${id}: no English here for the ${what} “${key}”.`);
  return map[key];
};
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** One record of the official file and one line of the selection, as the page shows them. */
export function toCard(row, pick) {
  const id = row.animal_id, young = row.animal_age === 'CHILD';
  const kind = { 狗: young ? 'puppy' : 'dog', 貓: young ? 'kitten' : 'cat' }[row.animal_kind];
  if (!kind) throw new Error(`Animal ${id} is neither a dog nor a cat.`);
  if (!tidy(row.animal_remark)) throw new Error(`Animal ${id}: the shelter's note is empty.`);
  return { id, name: pick.name ?? `${kind[0].toUpperCase()}${kind.slice(1)} ${id}`, named: !!pick.name, kind,
    looks: [word(BREEDS, tidy(row.animal_Variety), 'breed', id), word(SEX, row.animal_sex, 'sex', id), word(AGE, row.animal_age, 'age', id), word(SIZE, row.animal_bodytype, 'size', id),
      word(COLOURS[row.animal_kind], tidy(row.animal_colour), 'colour', id)].filter(Boolean).join(', '),
    need: pick.need, note: pick.note, original: tidy(row.animal_remark),
    shelter: word(SHELTERS, tidy(row.shelter_name), 'shelter', id), shelterOriginal: tidy(row.shelter_name), since: row.animal_opendate };
}

function main([file]) {
  if (!file) throw new Error('Usage: node scripts/import-animals.mjs <the official JSON file>');
  const raw = readFileSync(file), rows = JSON.parse(raw), byId = new Map(rows.map((r) => [r.animal_id, r]));
  const at = (path) => new URL('../' + path, import.meta.url);
  const picks = JSON.parse(readFileSync(at('scripts/animals/selection.json')));
  const cards = picks.map((pick) => {
    const row = byId.get(pick.id);
    if (!row) throw new Error(`Animal ${pick.id} is not in this file any more. Take it out of the selection.`);
    return toCard(row, pick);
  });
  const source = { ...DATASET, fileDate: rows.map((r) => r.cDate).sort().at(-1), sha256: createHash('sha256').update(raw).digest('hex'), bytes: raw.length,
    animals: rows.length, shelters: new Set(rows.map((r) => r.shelter_name)).size, withCareNote: rows.filter((r) => CARE.test(r.animal_remark ?? '')).length };
  writeFileSync(at('scripts/animals/records.json'), JSON.stringify({ source, records: picks.map((p) => {
    const { shelter_tel, shelter_address, ...row } = byId.get(p.id);   // contact details are not needed, so they are not kept
    return row;
  }) }, null, 1) + '\n');
  const line = (o) => JSON.stringify(o).replace(/"([A-Za-z]\w*)":/g, '$1: ').replace(/,(?=\w+: )/g, ', ');
  writeFileSync(at('site/js/animals.js'), `// Written by scripts/import-animals.mjs. Do not edit by hand.
// Real animals from ${DATASET.agency}'s open data “${DATASET.name}” (${DATASET.original}), file of ${source.fileDate}.
// ${DATASET.licence}: ${DATASET.licencePage}. Chosen, shortened and translated into English by us.
export const SOURCE = ${line(source)};
export const ANIMALS = [
${cards.map((c) => '  ' + line(c) + ',').join('\n')}
];
`);
  console.log(`${cards.length} animals from ${new Set(cards.map((c) => c.shelter)).size} shelters, out of ${source.animals} in ${source.shelters}; ${source.withCareNote} notes mention an illness, an injury or a treatment.`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
