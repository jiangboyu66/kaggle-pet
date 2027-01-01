// Reads a gift log from CSV text. One row per gift: who, when, how much.

export const MAX_ROWS = 200_000;
/** Rows dated before this year are treated as a typing or export mistake. */
export const EARLIEST_YEAR = 1980;

// Column names are recognised by the words in them, in English and Malay. Earlier patterns win.
const word = (list) => new RegExp(`(^|_)(${list})($|_)`);
const WHEN = [word('date|tarikh'), /(^|_)(donated|created|received|paid)_(at|on)$/, word('timestamp|time|masa')];
const AMOUNT = [word('amount|jumlah|amaun'), /^(rm|myr)$/, /^(?!.*_(id|no|ref|number)$).*(^|_)(gift|donation|derma|sumbangan|value|nilai)($|_)/];
// Who a row belongs to. A donor number, an email address or a phone number tells two people apart; a name may not, so
// a column of names is used only where the file has nothing better. A payment or receipt number is not a person, so a
// column that merely ends in "id" is the last resort.
const PERSON = word('donor|penderma|supporter|payer'), NAMED = word('name|nama');
const WHO = [/^(donor|penderma|member|supporter|customer|contact|payer)_?(id|no|number)$/, /^(donorid|id)$/, word('email|emel'), word('phone|telefon|mobile'),
  { test: (n) => PERSON.test(n) && !NAMED.test(n) }, NAMED, /(^|_)id$/];
// What to call them on the page: a name column or, where the donor column was not needed to tell people apart, that one.
const NAME = [NAMED, PERSON];
/** The longest donor id kept whole. The server takes the same length, so a link can be made for every donor a file holds. */
export const MAX_ID = 64;
const CONSENT = [word('consent|opt_?in|contact_ok|can_contact|izin|kebenaran')];
const YES = new Set(['yes', 'y', 'true', '1', 'ya', 'boleh', 'ok', 'setuju']);
const NO = new Set(['no', 'n', 'false', '0', 'tidak', 'tak', 'tidak_setuju']);
const NO_WORDS = new Set(['no', 'false', 'tidak', 'tak', 'tidak_setuju']);   // these mean no in whichever cell they stand

// English and Malay month names, by their first three letters.
const MONTHS = { jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };

/** The cells of one line, and whether the line ends inside an open quotation mark. */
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
  return { cells: out.map((s) => s.trim()), open: quoted };
}

const MAX_BREAKS = 100;   // a quoted cell with more line breaks than this is taken for a forgotten quotation mark
/**
 * One row whose quoted cells hold line breaks, read from `at`. Null where the marks do not add up (none closes, or one
 * closes in the middle of a word): such a line is read alone, so that one stray mark cannot swallow the rows below it.
 */
function splitAcross(text, at, sep) {
  const cells = [];
  let cur = '', quoted = false, closed = false, breaks = 0, i = at;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') { quoted = false; closed = true; } else {
        if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) { if (++breaks > MAX_BREAKS) return null; }
        cur += c;
      }
    } else if (c === sep) { cells.push(cur.trim()); cur = ''; closed = false; } else if (c === '\n' || c === '\r') break;
    else if (closed) { if (c.trim()) return null; } else if (c === '"' && !cur.trim()) { quoted = true; cur = ''; } else cur += c;
  }
  if (quoted) return null;
  cells.push(cur.trim());
  return { cells, end: i, breaks };
}

/** Every row of the text that is not blank: its cells, and the number of the line it starts on. */
function readRows(text, sep, most) {
  const rows = [];
  for (let at = 0, line = 1; at < text.length && rows.length <= most;) {
    let end = at;
    while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
    const alone = text.slice(at, end), one = alone.trim() ? splitLine(alone, sep) : null, across = one?.open ? splitAcross(text, at, sep) : null;
    if (one) rows.push({ line, cells: across?.cells ?? one.cells });
    if (across) { end = across.end; line += across.breaks; }
    at = end + (text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1); line += 1;
  }
  return rows;
}

/**
 * Splits a date into numbers without deciding what they mean yet.
 * @returns {{kind:'ymd', y:number, m:number, d:number} | {kind:'numeric', a:number, b:number, y:number} | null}
 *   'numeric' is a date written as two small numbers and a year (31/01/2026 or 01/31/2026); the caller decides the order.
 *   A month with no day (2026-01) comes back with `d` 0.
 */
function readDate(text) {
  const t = String(text ?? '').trim().replace(/[T\s]+\d{1,2}:\d{2}.*$/, ''); // drop a time of day
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(t);
  if (m) return { kind: 'ymd', y: +m[1], m: +m[2], d: m[3] === undefined ? 0 : +m[3] };
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  if (m) return { kind: 'numeric', a: +m[1], b: +m[2], y: m[3].length === 2 ? 2000 + +m[3] : +m[3] };
  const named = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/.exec(t);          // 5 Jan 2026, 5-Mac-2026
  if (named && MONTHS[key(named[2])]) return { kind: 'ymd', y: +named[3], m: MONTHS[key(named[2])], d: +named[1] };
  const namedUs = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);                 // Jan 5, 2026
  if (namedUs && MONTHS[key(namedUs[1])]) return { kind: 'ymd', y: +namedUs[3], m: MONTHS[key(namedUs[1])], d: +namedUs[2] };
  return null;
}

const key = (name) => name.slice(0, 3).toLowerCase();
const daysIn = (y, m) => new Date(y, m, 0).getDate();
const validDay = (y, m, d) => y >= 1000 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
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

const normalise = (h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** A short fingerprint of a text (FNV-1a, 32 bits, as 8 hex digits). Not for secrets: it only keeps two long ids apart. */
function fingerprint(text) {
  let x = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { x ^= text.charCodeAt(i); x = Math.imul(x, 0x01000193); }
  return (x >>> 0).toString(16).padStart(8, '0');
}
/** The id a donor is kept under. A longer one is cut, with a fingerprint of the whole in place of its end, so that two long ids which start alike stay two people. */
export const donorKey = (who) => (who.length <= MAX_ID ? who : `${who.slice(0, MAX_ID - 9)}~${fingerprint(who)}`);

/**
 * One person written in different ways is one donor: an email address in capitals, a phone number with spaces, dashes or
 * +60, a name with another case or a double space. Otherwise they would be asked twice, and a no on one spelling would not
 * hold for the other. The id is the plain form and not the first spelling, so next month's file gives the same one.
 * Donor numbers and codes are left as they are: there, another letter may be another person.
 * @param {string} raw  the cell  @param {'phone'|'name'|null} kind  what the column holds, as far as its header says
 */
function plainId(raw, kind) {
  if (/^[^\s@]+@[^\s@]+$/.test(raw)) return raw.toLowerCase();
  if (kind === 'phone') {
    const digits = raw.replace(/\D/g, '').replace(/^(00)?60(?=\d{8,10}$)/, '0');   // +60 12-345 6789 is 012-345 6789
    return digits.length >= 7 ? digits : raw;
  }
  if (kind === 'name' && !/\d/.test(raw)) return raw.normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
  return raw;
}
const PHONE = word('phone|telefon|mobile'), CODE = /(^|_)(id|no|number|ref|code|kod)$/;
const holds = (head) => (PHONE.test(head) ? 'phone' : !CODE.test(head) && (NAMED.test(head) || PERSON.test(head)) ? 'name' : null);

/**
 * Works out which column is which from the header row. A column is used for one thing only: "Donation Date" is the
 * date, so "Donation Amount (RM)" is left to be the amount.
 * @param {string[]} header  the cells of the first row, as written
 * @returns {{who:number, when:number, amount:number, name:number, consent:number}} column numbers, -1 where not found
 */
export function findColumns(header) {
  const names = header.map(normalise), taken = new Set();
  const take = (patterns) => {
    for (const p of patterns) {
      const i = names.findIndex((n, k) => !taken.has(k) && p.test(n));
      if (i >= 0) { taken.add(i); return i; }
    }
    return -1;
  };
  const when = take(WHEN), amount = take(AMOUNT), who = take(WHO), name = take(NAME), consent = take(CONSENT);
  return { who, when, amount, name, consent };
}

/**
 * @param {string} text
 * @param {{today?: string, columns?: {who:number, when:number, amount:number, name?:number, consent?:number}, firstRowIsData?: boolean}} [opts]
 *   rows dated after `today` (YYYY-MM-DD, where the person is) are skipped. `columns` overrides what the header row says (column numbers from 0).
 * @returns {{donors:{id:string,name:string,gifts:{month:number,amount:number,date:string}[],consent?:boolean|null}[], rows:number,
 *   skipped:{line:number,why:string}[] (first 50), skippedCount?:number, skippedBy?:Record<string,{count:number,firstLine:number}>,
 *   repeatedRows?:number, respelled?:number, held?:number, noDay?:number, refusedOnly?:string[], dateOrder?:'day/month/year'|'month/day/year', columns?:object, preview?:object, whoIsName?:boolean,
 *   error?:string, needColumns?:boolean, header?:string[], sample?:string[], guess?:object}}
 *   With needColumns the file could be read but its columns could not be told apart: ask the person, then call again
 *   with `columns`. `whoIsName` is true when people could only be told apart by a column of names: two people with
 *   the same name are then one donor, and the page says so. `respelled` counts the donors whose id was written in more
 *   than one way. `held` counts the donors who are set aside because a row about them could not be read safely; each
 *   has that row's line number in `heldBy`. `noDay` counts gifts dated to a month only. `refusedOnly` holds the ids of
 *   people who say no in this file and have no gift in it that could be read. `preview` holds the column names, the first
 *   rows as they stand in the file, and which column was read as what, for the person to look at before the file is used.
 */
export function parseGiftLog(text, opts = {}) {
  const empty = { donors: [], rows: 0, skipped: [] };
  if (typeof text !== 'string' || !text.trim()) return { ...empty, error: 'The file is empty.' };
  if (text.slice(0, 2000).includes('\u0000')) return { ...empty, error: 'This does not look like a text file. Export the sheet as CSV first.' };
  const plain = text.replace(/^\uFEFF/, ''), top = /[^\r\n]*\S[^\r\n]*/.exec(plain)[0];
  const sep = [',', ';', '\t'].map((s) => [s, top.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lines = readRows(plain, sep, MAX_ROWS + 1);
  if (lines.length > MAX_ROWS + 1) return { ...empty, error: `The file has more than ${MAX_ROWS.toLocaleString('en')} rows.` };
  const header = lines[0].cells;
  const cols = opts.columns ?? findColumns(header);
  if (!(cols.who >= 0) || !(cols.when >= 0) || !(cols.amount >= 0) || new Set([cols.who, cols.when, cols.amount]).size < 3) {
    if (header.length < 3) return { ...empty, error: 'The file needs three columns: who gave, the date, and the amount.' };
    return { ...empty, needColumns: true, header: header.map((h) => h.slice(0, 40)), sample: lines[1] ? lines[1].cells.map((c) => c.slice(0, 40)) : [], guess: cols,
      error: 'Could not tell which columns hold the donor, the date and the amount.' };
  }
  const iWho = cols.who, iWhen = cols.when, iAmount = cols.amount, iName = cols.name ?? -1, iConsent = cols.consent ?? -1;
  const now = new Date(), today = opts.today ?? iso(now.getFullYear(), now.getMonth() + 1, now.getDate());

  // First pass: read the cells, and find out whether 03/04/2026 means 3 April or March 4 in this file.
  const parsed = [];
  let dayFirstProof = 0, monthFirstProof = 0, ambiguous = 0;
  for (let n = opts.firstRowIsData ? 0 : 1; n < lines.length; n++) {
    const { cells, line } = lines[n];
    const date = readDate(cells[iWhen]);
    if (date?.kind === 'numeric') {
      if (date.a > 12 && date.b <= 12) dayFirstProof += 1;
      else if (date.b > 12 && date.a <= 12) monthFirstProof += 1;
      else ambiguous += 1;
    }
    // A row with more filled cells than the file has columns is out of step: 1,234 without quotation marks is read as two
    // cells, and everything after it stands one place too far. Empty cells at the end are only how some programs write.
    const broken = cells.length > header.length && cells.slice(header.length).some(Boolean);
    // A row that ends before the column for permission may have lost a cell on the way, and its "no" then stands elsewhere.
    const strayNo = !broken && iConsent >= cells.length && cells.some((c, k) => k !== iWho && NO_WORDS.has(normalise(c)));
    parsed.push({ line, broken, strayNo, cells: broken ? cells : null, who: cells[iWho], name: iName >= 0 ? cells[iName] : undefined, date, amount: parseAmount(cells[iAmount]),
      consent: iConsent >= 0 ? normalise(cells[iConsent] ?? '') : undefined });
  }
  // Day first is the Malaysian convention, so it wins unless the file itself shows months first.
  const monthFirst = monthFirstProof > 0 && dayFirstProof === 0;

  const kind = opts.firstRowIsData ? null : holds(normalise(header[iWho])), byDonor = new Map(), skipped = [], skippedBy = {}, seenRows = new Set();
  // What the file says about contact, apart from the gifts: the newest yes and the newest no of each person. A no is taken
  // from every row that names the person, also where its amount or its date cannot be used: it is not less of a no for
  // that. A yes is taken only from a row that could be read in full.
  const yes = new Map(), no = new Map(), held = new Map();
  const newest = (map, id, date) => { if (!(map.get(id) >= date)) map.set(id, date); };
  let rows = 0, skippedCount = 0, repeatedRows = 0, noDay = 0;
  for (const row of parsed) {
    let y, m, d;
    if (row.date?.kind === 'ymd') ({ y, m, d } = row.date);
    else if (row.date?.kind === 'numeric') { y = row.date.y; [d, m] = monthFirst ? [row.date.b, row.date.a] : [row.date.a, row.date.b]; }
    const monthOnly = d === 0, real = !!row.date && validDay(y, m, monthOnly ? 1 : d);
    // With no day given, the gift may have come on any day of its month. The last one is used, so that nobody is asked
    // again before 90 days have passed for certain. In the month that is running, that is today.
    const first = real ? iso(y, m, monthOnly ? 1 : d) : '', last = monthOnly && real ? iso(y, m, daysIn(y, m)) : first;
    const date = monthOnly && first <= today && last > today ? today : last;
    const id = row.who ? plainId(row.who, kind) : '';
    if (id && !row.broken && NO.has(row.consent)) newest(no, id, date || '9999');   // with no date to go by, nothing on file is newer than it
    if (id && row.strayNo) held.set(id, row.line);
    const why = row.broken ? 'more cells than the file has columns (an amount like 1,234 needs quotation marks around it)'
      : !row.who ? 'no donor'
      : !real ? 'date not understood (use YYYY-MM-DD or DD/MM/YYYY)'
      : first > today || date > today ? 'date is in the future'
      : y < EARLIEST_YEAR ? `date is before ${EARLIEST_YEAR}`
      : !(row.amount > 0) ? 'amount is not a positive number'
      : row.amount > 1e7 ? 'amount is implausibly large' : null;
    if (why) {
      skippedCount += 1;
      if (skipped.length < 50) skipped.push({ line: row.line, why });
      (skippedBy[why] ??= { count: 0, firstLine: row.line }).count += 1;
      // Nobody can say what such a row meant, a no included, or which of its cells names the donor. So whoever any of
      // them names is set aside until the file is corrected.
      if (row.broken) for (const cell of row.cells) if (cell) held.set(plainId(cell, kind), row.line);
      continue;
    }
    rows += 1;
    if (monthOnly) noDay += 1;
    const rowKey = `${id}|${date}|${row.amount}`;
    if (seenRows.has(rowKey)) repeatedRows += 1; else seenRows.add(rowKey);
    if (!byDonor.has(id)) byDonor.set(id, { id: donorKey(id), name: (row.name || row.who).slice(0, 80), gifts: [], written: row.who });
    const donor = byDonor.get(id);
    if (row.who !== donor.written) donor.respelled = true;
    donor.gifts.push({ month: y * 12 + m, amount: row.amount, date });
    if (YES.has(row.consent)) newest(yes, id, first);
  }
  const tell = { skipped, skippedCount, skippedBy };
  if (!rows) return { ...empty, ...tell, error: 'No usable rows were found.' + (skipped.length ? ` First problem: line ${skipped[0].line}, ${skipped[0].why}.` : '') };
  // The newest row that says anything about contact decides. Dates are read to the day, so where two rows of one day
  // disagree the no stands, in whatever order the file lists them.
  const said = (id) => (no.has(id) && !(yes.get(id) > no.get(id)) ? false : held.has(id) ? null : yes.has(id) ? true : iConsent >= 0 ? null : undefined);
  const respelled = [...byDonor.values()].filter((d) => d.respelled).length;
  // With a consent column in the file, a donor it says nothing clear about is marked null: not known to have agreed.
  const donors = [...byDonor].map(([id, { written, respelled: _, ...d }]) => {
    const consent = said(id);
    return { ...d, ...(consent === undefined ? {} : { consent }), ...(consent === null && held.has(id) ? { heldBy: held.get(id) } : {}) };
  });
  const title = (i) => (opts.firstRowIsData ? `column ${i + 1}` : header[i]);
  const out = { donors, rows, ...tell, repeatedRows, respelled, held: donors.filter((d) => d.heldBy).length, noDay, refusedOnly: [...no.keys()].filter((id) => !byDonor.has(id)).map(donorKey), columns: { who: title(iWho), when: title(iWhen), amount: title(iAmount), ...(iConsent >= 0 ? { consent: title(iConsent) } : {}) },
    preview: { header: header.map((_, i) => title(i).slice(0, 40)), rows: lines.slice(opts.firstRowIsData ? 0 : 1, 5).map(({ cells }) => cells.map((c) => c.slice(0, 40))), at: { who: iWho, when: iWhen, amount: iAmount, consent: iConsent } } };
  if (dayFirstProof + monthFirstProof + ambiguous > 0) out.dateOrder = monthFirst ? 'month/day/year' : 'day/month/year';
  // Only the header can say what a column holds. Columns a person pointed at are taken as they chose them.
  if (!opts.columns && NAMED.test(normalise(header[iWho]))) out.whoIsName = true;
  return out;
}
