// Reads a gift log from CSV text. One row per gift: who, when, how much.

const WHO = ['donor_id', 'donor', 'donorid', 'id', 'name', 'donor_name', 'email', 'phone'];
const WHEN = ['date', 'gift_date', 'donated_at', 'donation_date', 'created_at', 'timestamp'];
const AMOUNT = ['amount', 'gift', 'gift_amount', 'value', 'rm', 'myr', 'donation'];
export const MAX_ROWS = 200_000;

// English and Malay month names, by their first three letters.
const MONTHS = { jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };

function splitLine(line, sep) {
  const out = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * Splits a date into numbers without deciding what they mean yet.
 * @returns {{kind:'ymd', y:number, m:number, d:number} | {kind:'numeric', a:number, b:number, y:number} | null}
 *   'numeric' is a date written as two small numbers and a year (31/01/2026 or 01/31/2026); the caller decides the order.
 */
function readDate(text) {
  const t = String(text ?? '').trim().replace(/[T\s]+\d{1,2}:\d{2}.*$/, ''); // drop a time of day
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(t);
  if (m) return { kind: 'ymd', y: +m[1], m: +m[2], d: m[3] === undefined ? 1 : +m[3] };
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  if (m) return { kind: 'numeric', a: +m[1], b: +m[2], y: m[3].length === 2 ? 2000 + +m[3] : +m[3] };
  const named = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/.exec(t);          // 5 Jan 2026, 5-Mac-2026
  if (named && MONTHS[key(named[2])]) return { kind: 'ymd', y: +named[3], m: MONTHS[key(named[2])], d: +named[1] };
  const namedUs = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);                 // Jan 5, 2026
  if (namedUs && MONTHS[key(namedUs[1])]) return { kind: 'ymd', y: +namedUs[3], m: MONTHS[key(namedUs[1])], d: +namedUs[2] };
  return null;
}

const key = (name) => name.slice(0, 3).toLowerCase();
const validDay = (y, m, d) => y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Reads an amount of money. Accepts 20, 20.50, "RM 20", "1,250.00" and "12,50". Anything else, including
 * negative numbers and exponent forms such as 1e9, is not an amount.
 */
export function parseAmount(raw) {
  let t = String(raw ?? '').trim().replace(/^(rm|myr|\$)\s*/i, '').replace(/\s*(rm|myr)$/i, '').replace(/\s+/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');   // thousands separators
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');            // decimal comma
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/**
 * @param {string} text
 * @param {{todayMonth?: number}} [opts]  rows dated after this month are skipped
 * @returns {{donors:{id:string,name:string,gifts:{month:number,amount:number,date:string}[]}[], rows:number,
 *   skipped:{line:number,why:string}[] (first 50), skippedCount?:number, dateOrder?:'day/month/year'|'month/day/year', error?:string}}
 */
export function parseGiftLog(text, opts = {}) {
  const empty = { donors: [], rows: 0, skipped: [] };
  if (typeof text !== 'string' || !text.trim()) return { ...empty, error: 'The file is empty.' };
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).filter((l) => l.trim());
  if (lines.length > MAX_ROWS + 1) return { ...empty, error: `The file has more than ${MAX_ROWS.toLocaleString('en')} rows.` };
  const sep = [',', ';', '\t'].map((s) => [s, lines[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const header = splitLine(lines[0], sep).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  const col = (names) => names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;
  const iWho = col(WHO), iWhen = col(WHEN), iAmount = col(AMOUNT);
  if (iWho < 0 || iWhen < 0 || iAmount < 0) {
    return { ...empty, error: 'The first row must name three columns: donor_id, date and amount.' };
  }
  const now = new Date();
  const todayMonth = opts.todayMonth ?? now.getFullYear() * 12 + now.getMonth() + 1;

  // First pass: read the cells, and find out whether 03/04/2026 means 3 April or March 4 in this file.
  const parsed = [];
  let dayFirstProof = 0, monthFirstProof = 0, ambiguous = 0;
  for (let n = 1; n < lines.length; n++) {
    const cells = splitLine(lines[n], sep);
    const date = readDate(cells[iWhen]);
    if (date?.kind === 'numeric') {
      if (date.a > 12 && date.b <= 12) dayFirstProof += 1;
      else if (date.b > 12 && date.a <= 12) monthFirstProof += 1;
      else ambiguous += 1;
    }
    parsed.push({ line: n + 1, who: cells[iWho], date, amount: parseAmount(cells[iAmount]) });
  }
  // Day first is the Malaysian convention, so it wins unless the file itself shows months first.
  const monthFirst = monthFirstProof > 0 && dayFirstProof === 0;

  const byDonor = new Map(), skipped = [];
  let rows = 0, skippedCount = 0;
  for (const row of parsed) {
    let y, m, d;
    if (row.date?.kind === 'ymd') ({ y, m, d } = row.date);
    else if (row.date?.kind === 'numeric') { y = row.date.y; [d, m] = monthFirst ? [row.date.b, row.date.a] : [row.date.a, row.date.b]; }
    const month = row.date && validDay(y, m, d) ? y * 12 + m : NaN;
    const why = !row.who ? 'no donor'
      : Number.isNaN(month) ? 'date not understood (use YYYY-MM-DD or DD/MM/YYYY)'
      : month > todayMonth ? 'date is in the future'
      : !(row.amount > 0) ? 'amount is not a positive number'
      : row.amount > 1e7 ? 'amount is implausibly large' : null;
    if (why) { skippedCount += 1; if (skipped.length < 50) skipped.push({ line: row.line, why }); continue; }
    rows += 1;
    if (!byDonor.has(row.who)) byDonor.set(row.who, { id: row.who.slice(0, 80), name: row.who.slice(0, 80), gifts: [] });
    byDonor.get(row.who).gifts.push({ month, amount: row.amount, date: iso(y, m, d) });
  }
  if (!rows) return { ...empty, skipped, error: 'No usable rows were found.' + (skipped.length ? ` First problem: line ${skipped[0].line}, ${skipped[0].why}.` : '') };
  const out = { donors: [...byDonor.values()], rows, skipped, skippedCount };
  if (dayFirstProof + monthFirstProof + ambiguous > 0) out.dateOrder = monthFirst ? 'month/day/year' : 'day/month/year';
  return out;
}
