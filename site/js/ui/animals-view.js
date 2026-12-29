// Real animals as a row of cards on the bills page: a few from PetFinder.my's starter data for this competition, then the
// ones from Taiwan's public shelter records. What a card says about the animal comes from its record; the bill a visitor starts from it is made up, and every page that shows such a bill says so.
import { h, fill, $, artOf, recordPhoto } from '../app.js';
import { isStarter, recordOf } from '../records.js';
import { ANIMALS, SOURCE } from '../animals.js';
import { STARTER } from '../starter-pets.js';
import { shelf } from './shelf.js';

const day = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-MY', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const GROUPS = [['all', 'All', () => true], ['dogs', 'Dogs', (a) => a.kind === 'dog' || a.kind === 'puppy'], ['cats', 'Cats', (a) => a.kind === 'cat' || a.kind === 'kitten']];
if (STARTER.length) GROUPS.unshift(['my', 'From Malaysia', (a) => isStarter(a.id)], ['tw', 'From Taiwan', (a) => !isStarter(a.id)]);
const ROW = [...STARTER, ...ANIMALS], INVOICED = [...ANIMALS, ...STARTER];
let group = STARTER.length ? 'my' : 'all', drawn = '', last = null;   // the animals with a photo first

/**
 * A made-up bill for this animal, to fill the form with. A rescuer may have three unpaid bills at a time, so the
 * made-up rescuers look after three animals each.
 */
export function practiceBill(animal) {
  const at = INVOICED.indexOf(animal);
  return { animal: animal.name, kind: animal.kind, need: animal.need, story: animal.note, clinic: 'Klinik Haiwan Contoh (made up)', invoiceNo: `EX-${animal.id}`,
    amount: [240, 350, 480, 620, 900][at % 5], rescuer: `Rescuer ${String.fromCharCode(69 + Math.floor(at / 3))} (made up)` };
}

function card(animal, bill, start) {
  const photo = recordPhoto(animal.id);
  return h('li', {}, h('article', { class: 'bill animal', id: 'animal-' + animal.id, 'aria-label': animal.name },
    h('div', { class: 'photo' }, h('img', { class: photo ? null : 'art', src: photo ?? artOf(animal.kind), alt: '', loading: 'lazy' }), h('span', { class: 'kind' }, animal.kind[0].toUpperCase() + animal.kind.slice(1)),
      bill ? h('span', { class: 'kind state' }, bill.status === 'verified' ? 'on file' : bill.status === 'submitted' ? 'waiting for a check' : 'turned down') : null),
    h('div', { class: 'words' }, h('h3', {}, animal.name), h('p', { class: 'looks' }, animal.looks[0].toUpperCase() + animal.looks.slice(1)), h('p', { class: 'note-text' }, animal.note),
      isStarter(animal.id) ? h('p', { class: 'paper' }, `${animal.state}, Malaysia. Photo and details: PetFinder.my. Record ${animal.id}.`)
        : [h('details', { class: 'tell' }, h('summary', {}, 'The shelter’s own words'), h('p', { lang: 'zh-Hant', class: 'small' }, animal.original)),
          h('p', { class: 'paper' }, `${animal.shelter} (`, h('span', { lang: 'zh-Hant' }, animal.shelterOriginal), `). Up for adoption since ${day(animal.since)}. Record ${animal.id}.`)],
      bill?.status === 'verified' ? h('a', { class: 'pill', href: '#card-' + bill.id }, 'See the practice bill') : bill?.status === 'submitted' ? h('a', { class: 'pill', href: '#verify-' + bill.id }, 'Check the practice bill')
        : h('button', { class: 'dark', onclick: () => start(animal) }, 'Start a practice bill'))));
}

/** Draws the row. `bills` is every bill on file; `start(animal)` opens the bill form for one animal. */
export function renderAnimals(bills, start) {
  last = [bills, start];
  const byRecord = new Map(bills.filter((b) => recordOf(b.id)).map((b) => [recordOf(b.id), b]));
  const now = JSON.stringify([group, [...byRecord].map(([id, b]) => [id, b.id, b.status])]);
  if (now === drawn) return;   // drawn again only when something on it changed, so the row keeps its place
  drawn = now;
  fill($('#animal-tabs'), GROUPS.map(([id, words, fits]) => h('button', { type: 'button', 'aria-pressed': String(id === group), onclick: () => { group = id; $('#animals').scrollLeft = 0; renderAnimals(bills, start); } }, words, ' ', h('span', {}, String(ROW.filter(fits).length)))));
  fill($('#animals'), ROW.filter(GROUPS.find(([id]) => id === group)[2]).map((a) => card(a, byRecord.get(a.id), start)));
  refresh();
}
/** Makes sure the card of this record is in the row, whatever group is showing, so a link to it has somewhere to go. */
export function showAnimal(id) {
  if (!last || $('#animal-' + CSS.escape(id))) return;
  group = 'all';
  renderAnimals(...last);
}
const refresh = shelf($('#animals'), $('#animals-nav'));
const shelters = new Set(ANIMALS.map((a) => a.shelter)).size;
fill($('#animals-about'), STARTER.length ? `${STARTER.length} animals from Malaysia come from the starter data PetFinder.my gave this competition. Their records are from an earlier year, so they may have had a home for a long time. The other ${ANIMALS.length} are waiting for a home in ${shelters} public shelters in Taiwan. Start a practice bill for one and take it through the whole flow. The bill, the clinic and the amount are made up: nobody has asked for money for these animals.${ANIMALS.some((a) => recordPhoto(a.id)) ? '' : ' The pictures of the animals in Taiwan are drawings.'}`
  : `These ${ANIMALS.length} are waiting for a home in ${shelters} public shelters in Taiwan, and their records mention an illness or an injury. Start a practice bill for one and take it through the whole flow. The bill, the clinic and the amount are made up: no shelter has asked for money here.`
  + (ANIMALS.some((a) => recordPhoto(a.id)) ? '' : ' The pictures are drawings, not the animals.'));
const link = (href, words, attrs) => h('a', { href, rel: 'noopener', ...attrs }, words);
fill($('#animals-source'), STARTER.length ? 'Malaysia: PetFinder.my, starter data of the Kaggle competition “PetFinder.my - AI Fur Good” (Adoption Prediction). Photos and details belong to PetFinder.my and the people who listed the animals, and are shown for this demo only. We wrote the short texts.' : null, STARTER.length ? h('br') : null, STARTER.length ? 'Taiwan: ' : 'Source: ', link(SOURCE.page, [`${SOURCE.name} (`, h('span', { lang: 'zh-Hant' }, SOURCE.original), ')']), `, ${SOURCE.agency}, ${SOURCE.fileDate.slice(0, 4)}, file of ${day(SOURCE.fileDate)}: ${SOURCE.animals.toLocaleString('en')} animals in ${SOURCE.shelters} shelters, ${SOURCE.withCareNote} of them with a word for an illness, an injury or a treatment in the shelter’s note. `
  + 'The data is made available to the public under the ', link(SOURCE.licencePage, SOURCE.licence), '. We chose the animals, left out the shelters’ contact details and translated the notes. An animal may have found a home since.');
