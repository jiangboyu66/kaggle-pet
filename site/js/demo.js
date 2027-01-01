// Fictional demo content. Every donor, animal, rescuer and clinic here is made up.
// Synthetic donors are for trying the flow; they are not evidence that the model works.

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Aina', 'Wei Ling', 'Arjun', 'Farah', 'Jia Hui', 'Kumar', 'Siti', 'Daniel', 'Mei', 'Hafiz', 'Priya', 'Jun', 'Nurul', 'Ethan', 'Lakshmi', 'Amir', 'Xin Yi', 'Ravi', 'Zara', 'Chong'];
const LAST = 'ABCDEFGHJKLMNOPRSTWY';

const DAY_MS = 86_400_000;
/**
 * 120 synthetic donors with gift dates relative to today, so the demo never goes stale.
 * A gift three months back is 65 to 120 days old, depending on the day of the month. The 90-day rule would then leave
 * alone another number of people at the start of a month than at its end. So whoever last gave one or two months ago is
 * always inside the 90 days, whoever gave before that never is, and the demo shows the same list on every day.
 * @param {number} todayMonth  year * 12 + month  @param {string} today  YYYY-MM-DD
 */
export function demoDonors(todayMonth, today, count = 120) {
  const now = Date.parse(today), daysBack = (n) => new Date(now - n * DAY_MS).toISOString().slice(0, 10);
  const steady = (date, ago) => { const old = (now - Date.parse(date)) / DAY_MS; return ago <= 2 && old >= 90 ? daysBack(89) : ago >= 3 && old < 90 ? daysBack(90) : date; };
  const r = prng(20270301), dayOf = prng(20270302), agreed = prng(20270303); // days and consent come from their own streams, so adding them changed no gift
  const pick = (list) => list[Math.floor(r() * list.length)];
  const dateIn = (month) => { const y = Math.floor((month - 1) / 12), m = month - y * 12; return `${y}-${String(m).padStart(2, '0')}-${String(1 + Math.floor(dayOf() * 28)).padStart(2, '0')}`; };
  const donors = [];
  for (let i = 0; i < count; i++) {
    const typical = pick([10, 10, 20, 20, 20, 30, 30, 50, 50, 100, 200]);
    const n = 1 + Math.floor(-Math.log(1 - r()) * 3);
    let ago = 1 + Math.floor(r() * 30);
    const gifts = [];
    for (let k = 0; k < Math.min(n, 14); k++) {
      const amount = pick([0.5, 1, 1, 1, 1, 1.5, 2]) * typical;
      gifts.push({ month: todayMonth - ago, amount, date: steady(dateIn(todayMonth - ago), ago) });
      ago += 1 + Math.floor(r() * 9);
    }
    // Like a real file with a consent column: most said yes, a few said no, and for a few the cell is empty.
    const c = agreed(), consent = c < 0.03 ? false : c < 0.05 ? null : true;
    donors.push({ id: 'D-' + String(i + 1).padStart(3, '0'), name: `${pick(FIRST)} ${pick([...LAST])}.`, gifts, synthetic: true, consent });
  }
  return donors;
}

// "Contoh" is Malay for "example". These four bills count as already checked; any other bill has to be submitted
// and verified through the ledger before it can receive a gift.
export const DEMO_BILLS = [
  { id: 'bill-milo', animal: 'Milo', kind: 'dog', need: 'Tick fever treatment and five days of boarding', totalSen: 48000, clinic: 'Klinik Haiwan Contoh Satu', invoiceNo: 'KHS-2291', rescuer: 'Rescuer A',
    story: 'Milo was found weak and feverish behind a wet market. The tick fever was caught in time, and after five days on a drip he is eating again.' },
  { id: 'bill-oyen', animal: 'Oyen', kind: 'cat', need: 'Surgery for a broken hind leg', totalSen: 125000, clinic: 'Klinik Haiwan Contoh Dua', invoiceNo: 'KHD-0417', rescuer: 'Rescuer B',
    story: 'Oyen was hit by a motorbike. The surgeon pinned her leg, and she now needs six weeks of cage rest before she can go to a home.' },
  { id: 'bill-bella', animal: 'Bella', kind: 'puppy', need: 'Spay and first vaccinations', totalSen: 32000, clinic: 'Klinik Haiwan Contoh Satu', invoiceNo: 'KHS-2305', rescuer: 'Rescuer A',
    story: 'Bella was taken off a building site with her litter. She can be put up for adoption as soon as she is spayed and vaccinated.' },
  { id: 'bill-kopi', animal: 'Kopi', kind: 'kitten', need: 'Cat flu medicine and a recheck', totalSen: 18000, clinic: 'Klinik Haiwan Contoh Tiga', invoiceNo: 'KHT-1188', rescuer: 'Shelter C',
    story: 'Kopi was handed in at eight weeks old with cat flu. The medicine is working and his eyes have cleared.' },
];
