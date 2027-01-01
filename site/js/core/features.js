// Turns a gift log into the 20 numbers the model uses.
// Mirrors features_from_gift_log() in notebook/second_gift_model.py; tests/model.test.mjs checks that both agree.

export const FEATURES = [
  'recency_m', 'tenure_m', 'n_gifts', 'total', 'avg', 'last', 'max', 'min', 'last_vs_avg',
  'n_12_18', 'amt_12_18', 'n_18_24', 'amt_18_24', 'n_24_36', 'amt_24_36',
  'n_same_season', 'gifts_per_year', 'last_vs_max', 'gap_m', 'recency_vs_gap',
];
const WINDOWS = [[12, 18], [18, 24], [24, 36]];

/** Month number of a date: year * 12 + month. Accepts a Date or 'YYYY-MM-DD' / 'YYYY-MM'. Returns NaN if unreadable. */
export function monthIndex(date) {
  if (date instanceof Date) return date.getFullYear() * 12 + date.getMonth() + 1;
  const m = /^\s*(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\s*$/.exec(String(date));
  if (!m) return NaN;
  const year = Number(m[1]), month = Number(m[2]), day = m[3] === undefined ? 1 : Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return NaN;
  return year * 12 + month;
}

const mod12 = (v) => ((v % 12) + 12) % 12;

/**
 * @param {{month:number, amount:number}[]} gifts  month = year*12+month
 * @param {number} todayMonth
 * @returns {number[]|null} features in FEATURES order, or null when there is no usable past gift
 */
export function featuresFromGiftLog(gifts, todayMonth) {
  const g = gifts
    .filter((x) => Number.isFinite(x.month) && Number.isFinite(x.amount) && x.month < todayMonth && x.amount > 0)
    .sort((a, b) => a.month - b.month || a.amount - b.amount);
  if (!g.length) return null;
  const ago = g.map((x) => todayMonth - x.month);
  const amounts = g.map((x) => x.amount);
  const total = amounts.reduce((s, v) => s + v, 0);
  // Counted one by one and not with Math.max(...amounts): a file may hold 200,000 gifts under one id, more than one call can take.
  const top = amounts.reduce((m, v) => Math.max(m, v), 0), low = amounts.reduce((m, v) => Math.min(m, v), Infinity);
  const x = {
    recency_m: ago[ago.length - 1], tenure_m: ago[0], n_gifts: g.length, total,
    avg: total / g.length, last: amounts[amounts.length - 1], max: top, min: low,
  };
  for (const [lo, hi] of WINDOWS) {
    let count = 0, sum = 0;
    ago.forEach((a, i) => { if (a > lo && a <= hi) { count += 1; sum += amounts[i]; } });
    x[`n_${lo}_${hi}`] = count;
    x[`amt_${lo}_${hi}`] = sum;
  }
  const season = [-1, 0, 1].map((k) => mod12(todayMonth + k));
  x.n_same_season = g.filter((gift, i) => season.includes(mod12(gift.month)) && ago[i] <= 45).length;
  x.last_vs_avg = x.last / Math.max(x.avg, 0.5);
  x.gifts_per_year = x.n_gifts / (Math.max(x.tenure_m, 1) / 12);
  x.last_vs_max = x.last / Math.max(x.max, 0.5);
  x.gap_m = (x.tenure_m - x.recency_m) / Math.max(x.n_gifts - 1, 1);
  x.recency_vs_gap = x.recency_m / Math.max(x.gap_m, 1);
  return FEATURES.map((name) => x[name]);
}
