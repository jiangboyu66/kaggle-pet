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

/** 120 synthetic donors with gift dates relative to today, so the demo never goes stale. */
export function demoDonors(todayMonth, count = 120) {
  const r = prng(20270301);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const donors = [];
  for (let i = 0; i < count; i++) {
    const typical = pick([10, 10, 20, 20, 20, 30, 30, 50, 50, 100, 200]);
    const n = 1 + Math.floor(-Math.log(1 - r()) * 3);
    let ago = 1 + Math.floor(r() * 30);
    const gifts = [];
    for (let k = 0; k < Math.min(n, 14); k++) {
      const amount = pick([0.5, 1, 1, 1, 1, 1.5, 2]) * typical;
      gifts.push({ month: todayMonth - ago, amount });
      ago += 1 + Math.floor(r() * 9);
    }
    donors.push({ id: 'D-' + String(i + 1).padStart(3, '0'), name: `${pick(FIRST)} ${pick([...LAST])}.`, gifts, synthetic: true });
  }
  return donors;
}

export const DEMO_BILLS = [
  { id: 'bill-milo', animal: 'Milo', kind: 'dog', emoji: '🐕', need: 'Tick fever treatment and five days of boarding', totalSen: 48000, clinic: 'Klinik Haiwan Contoh Satu', rescuer: 'Rescuer A' },
  { id: 'bill-oyen', animal: 'Oyen', kind: 'cat', emoji: '🐈', need: 'Surgery for a broken hind leg', totalSen: 125000, clinic: 'Klinik Haiwan Contoh Dua', rescuer: 'Rescuer B' },
  { id: 'bill-bella', animal: 'Bella', kind: 'dog', emoji: '🐶', need: 'Spay and first vaccinations', totalSen: 32000, clinic: 'Klinik Haiwan Contoh Satu', rescuer: 'Rescuer A' },
  { id: 'bill-kopi', animal: 'Kopi', kind: 'kitten', emoji: '🐱', need: 'Cat flu medicine and a recheck', totalSen: 18000, clinic: 'Klinik Haiwan Contoh Tiga', rescuer: 'Shelter C' },
];
/** Bill amounts by id, in sen. The ledger uses them so a bill is never paid more than it asks for. */
export const BILL_TOTALS = Object.fromEntries(DEMO_BILLS.map((b) => [b.id, b.totalSen]));
