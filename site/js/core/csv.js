// Reads a gift log from CSV text. One row per gift: who, when, how much.
import { monthIndex } from './features.js';

const WHO = ['donor_id', 'donor', 'donorid', 'id', 'name', 'donor_name', 'email', 'phone'];
const WHEN = ['date', 'gift_date', 'donated_at', 'donation_date', 'created_at', 'timestamp'];
const AMOUNT = ['amount', 'gift', 'gift_amount', 'value', 'rm', 'myr', 'donation'];
export const MAX_ROWS = 200_000;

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
 * @returns {{donors:{id:string,name:string,gifts:{month:number,amount:number,date:string}[]}[], rows:number, skipped:{line:number,why:string}[], error?:string}}
 */
export function parseGiftLog(text) {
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
  const byDonor = new Map(), skipped = [];
  let rows = 0;
  for (let n = 1; n < lines.length; n++) {
    const cells = splitLine(lines[n], sep);
    const who = cells[iWho], month = monthIndex((cells[iWhen] ?? '').slice(0, 10));
    const amount = Number(String(cells[iAmount] ?? '').replace(/[^0-9.\-]/g, ''));
    const why = !who ? 'no donor' : Number.isNaN(month) ? 'date not in YYYY-MM-DD form' : !(amount > 0) || !Number.isFinite(amount) ? 'amount is not a positive number' : amount > 1e7 ? 'amount is implausibly large' : null;
    if (why) { if (skipped.length < 50) skipped.push({ line: n + 1, why }); continue; }
    rows += 1;
    if (!byDonor.has(who)) byDonor.set(who, { id: who.slice(0, 80), name: who.slice(0, 80), gifts: [] });
    byDonor.get(who).gifts.push({ month, amount, date: cells[iWhen].slice(0, 10) });
  }
  if (!rows) return { ...empty, skipped, error: 'No usable rows were found.' };
  return { donors: [...byDonor.values()], rows, skipped };
}
