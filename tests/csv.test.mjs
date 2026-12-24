import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGiftLog, parseAmount } from '../site/js/core/csv.js';

const T = { todayMonth: 2027 * 12 + 1 };

test('reads a plain gift log and groups rows by donor', () => {
  const r = parseGiftLog('donor_id,date,amount\nA,2025-03-01,20\nB,2025-04-11,50\nA,2025-09-30,RM 30.50\n', T);
  assert.equal(r.error, undefined);
  assert.equal(r.rows, 3);
  assert.equal(r.donors.length, 2);
  assert.deepEqual(r.donors[0].gifts.map((g) => g.amount), [20, 30.5]);
  assert.equal(r.donors[0].gifts[0].month, 2025 * 12 + 3);
});

test('accepts other header names, semicolons, quotes, a byte-order mark and Windows line ends', () => {
  const r = parseGiftLog('\uFEFF"Donor Name";"Gift Date";"Amount"\r\n"Tan, Mei";"2025-01-02";"1,200.00"\r\n');
  assert.equal(r.error, undefined);
  assert.equal(r.donors[0].name, 'Tan, Mei');
  assert.equal(r.donors[0].gifts[0].amount, 1200);
});

test('bad rows are skipped and reported, good rows are kept', () => {
  const r = parseGiftLog('donor,date,amount\nA,2025-03-01,20\n,2025-03-01,20\nB,yesterday,20\nC,2025-03-01,-5\nD,2025-03-01,abc\nE,2025-03-01,99999999999\n');
  assert.equal(r.rows, 1);
  assert.deepEqual(r.skipped.map((s) => s.line), [3, 4, 5, 6, 7]);
});

test('unusable files give a readable error instead of throwing', () => {
  for (const bad of ['', '   \n ', null, undefined, 42, 'hello world', 'a,b,c\n1,2,3', 'donor,date,amount\n', 'donor,date,amount\nA,nope,nope', '\x00\x01\x02 binary']) {
    const r = parseGiftLog(bad, T);
    assert.ok(typeof r.error === 'string' && r.error.length > 5, String(bad));
    assert.deepEqual(r.donors, []);
  }
});

test('text that looks like markup or a formula is kept as plain text', () => {
  const r = parseGiftLog('donor,date,amount\n<img src=x onerror=alert(1)>,2025-03-01,20\n=HYPERLINK("x"),2025-03-01,20\n');
  assert.equal(r.donors[0].name, '<img src=x onerror=alert(1)>');
  assert.equal(r.donors.length, 2);
});

test('dates: day first by default, month names in English and Malay, times of day, impossible days', () => {
  const r = parseGiftLog('donor,date,amount\nA,31/01/2026,20\nB,03/04/2026,30\nC,5 Jan 2026,10\nD,"Jan 5, 2026",12\nE,5-Mac-2026,15\nF,2026-02-30,10\nG,2026/03/04 13:45,9\nH,2026-03-04T10:00:00Z,8\nI,1/2/26,7\nJ,12 Disember 2025,11\n', T);
  assert.equal(r.dateOrder, 'day/month/year');
  assert.deepEqual(r.donors.flatMap((d) => d.gifts.map((g) => g.date)), ['2026-01-31', '2026-04-03', '2026-01-05', '2026-01-05', '2026-03-05', '2026-03-04', '2026-03-04', '2026-02-01', '2025-12-12']);
  assert.deepEqual(r.skipped.map((s) => s.line), [7], '30 February does not exist');
});

test('dates: a file that can only be month first is read month first', () => {
  const r = parseGiftLog('donor,date,amount\nA,01/31/2026,20\nB,03/04/2026,30\n', T);
  assert.equal(r.dateOrder, 'month/day/year');
  assert.deepEqual(r.donors.flatMap((d) => d.gifts.map((g) => g.date)), ['2026-01-31', '2026-03-04']);
});

test('dates in the future are skipped, with the reason', () => {
  const r = parseGiftLog('donor,date,amount\nA,2027-01-15,20\nB,2027-02-01,20\nC,2031-05-05,20\n', T);
  assert.equal(r.rows, 1);
  assert.equal(r.skippedCount, 2);
  assert.match(r.skipped[0].why, /future/);
});

test('amounts: plain numbers, currency marks and separators are read; exponents, negatives and junk are not', () => {
  for (const [text, value] of [['20', 20], ['20.50', 20.5], ['RM 20', 20], ['rm20', 20], ['MYR 1,250.00', 1250], ['1,250', 1250], ['12,50', 12.5], ['1 250', 1250], ['20 RM', 20]]) assert.equal(parseAmount(text), value, text);
  for (const text of ['1e9', '-5', '(5)', 'abc', '', '12.5.3', 'Infinity', '0x10', '.5', null, undefined]) assert.ok(Number.isNaN(parseAmount(text)), String(text));
  const r = parseGiftLog('donor,date,amount\nA,2026-01-01,1e9\nB,2026-01-01,20\n', T);
  assert.equal(r.rows, 1);
  assert.equal(r.donors[0].id, 'B');
});

// ---------- column names as people really write them ----------

test('column names: English and Malay words, in any order, with a column used for one thing only', () => {
  const cols = (line) => { const r = parseGiftLog(line + '\nAli,05/03/2025,40,x,yes\n', T); return r.error ? r.error : [r.columns.who, r.columns.when, r.columns.amount].join('|'); };
  assert.equal(cols('Name,Donation Date,Donation Amount (RM)'), 'Name|Donation Date|Donation Amount (RM)');
  assert.equal(cols('nama,tarikh,jumlah'), 'nama|tarikh|jumlah');
  const malay = parseGiftLog('Jumlah (RM),Nama Penderma,Tarikh Derma\n40,Ali,05/03/2025\n', T);
  assert.deepEqual([malay.columns.who, malay.columns.when, malay.columns.amount, malay.donors[0].gifts[0].date], ['Nama Penderma', 'Tarikh Derma', 'Jumlah (RM)', '2025-03-05']);
  assert.equal(cols('email,donated_at,value'), 'email|donated_at|value');
  assert.equal(cols('id,gift_date,gift_amount'), 'id|gift_date|gift_amount');
  // A payment or donation number is not the donor, and is not the amount.
  const r = parseGiftLog('Date,Name,Amount,Payment ID\n05/03/2025,Ali,40,P-1\n06/03/2025,Ali,40,P-2\n', T);
  assert.deepEqual([r.donors.length, r.donors[0].gifts.length, r.columns.who], [1, 2, 'Name']);
  const d = parseGiftLog('donation_id,donor,date,rm\n77,Ali,2025-03-05,40\n', T);
  assert.deepEqual([d.columns.who, d.columns.amount, d.donors[0].gifts[0].amount], ['donor', 'rm', 40]);
});

test('column names: a separate name column is shown, the id column identifies', () => {
  const r = parseGiftLog('donor_id,name,date,amount\n7,Ali bin Abu,2025-03-05,40\n7,Ali bin Abu,2025-06-05,40\n8,Ali bin Abu,2025-03-05,10\n', T);
  assert.deepEqual(r.donors.map((d) => [d.id, d.name, d.gifts.length]), [['7', 'Ali bin Abu', 2], ['8', 'Ali bin Abu', 1]]);
});

test('column names nobody could guess: the file is not refused, the person is asked, and their answer is used', () => {
  const text = 'a,b,c\nAli,2025-03-05,40\nSiti,2025-04-01,15\n';
  const first = parseGiftLog(text, T);
  assert.equal(first.needColumns, true);
  assert.deepEqual([first.header, first.sample, first.donors.length], [['a', 'b', 'c'], ['Ali', '2025-03-05', '40'], 0]);
  const second = parseGiftLog(text, { ...T, columns: { who: 0, when: 1, amount: 2 } });
  assert.deepEqual([second.error, second.rows, second.donors.length], [undefined, 2, 2]);
  // A file with no header row at all: the first row is a gift too.
  const bare = parseGiftLog('Ali,2025-03-05,40\nSiti,2025-04-01,15\n', { ...T, columns: { who: 0, when: 1, amount: 2 }, firstRowIsData: true });
  assert.deepEqual([bare.rows, bare.donors.map((d) => d.id)], [2, ['Ali', 'Siti']]);
  // Two roles on one column is not an answer.
  assert.equal(parseGiftLog(text, { ...T, columns: { who: 0, when: 1, amount: 1 } }).needColumns, true);
  assert.match(parseGiftLog('only,two\n1,2\n', T).error, /three columns/);
});

test('a consent column keeps the newest answer per donor; a donor with no clear answer is marked as not known to have agreed', () => {
  const r = parseGiftLog('donor_id,date,amount,Consent\nA,2025-01-05,20,yes\nA,2025-06-05,20,No\nB,2025-01-05,20,\nC,2025-06-05,20,tidak\nC,2025-01-05,20,ya\nD,2025-01-05,20,Ya\n', T);
  assert.deepEqual(Object.fromEntries(r.donors.map((d) => [d.id, d.consent])), { A: false, B: null, C: false, D: true });
  assert.equal(r.columns.consent, 'Consent');
  // An answer the reader does not know is no answer, and no column at all leaves the field out: the page then says it cannot tell.
  const odd = parseGiftLog('donor_id,date,amount,Consent\nA,2025-01-05,20,maybe\nB,2025-01-05,20,yes\n', T);
  assert.deepEqual(Object.fromEntries(odd.donors.map((d) => [d.id, d.consent])), { A: null, B: true });
  const none = parseGiftLog('donor_id,date,amount\nA,2025-01-05,20\n', T);
  assert.equal('consent' in none.donors[0], false);
  assert.equal(none.columns.consent, undefined);
  assert.ok(r.donors.every((d) => !('consentDate' in d)));
});

test('every reason for skipping a row is counted, exact repeats are reported, and dates before 1980 are treated as mistakes', () => {
  const r = parseGiftLog('donor_id,date,amount\nA,2025-01-05,20\nA,2025-01-05,20\nB,1900-01-01,20\nC,nope,20\nD,also-nope,20\nE,2025-02-01,-4\nF,2025-02-01,20\n', T);
  assert.deepEqual([r.rows, r.skippedCount, r.repeatedRows], [3, 4, 1]);
  assert.deepEqual(r.skippedBy, {
    'date is before 1980': { count: 1, firstLine: 4 },
    'date not understood (use YYYY-MM-DD or DD/MM/YYYY)': { count: 2, firstLine: 5 },
    'amount is not a positive number': { count: 1, firstLine: 7 },
  });
});

test('a file that is not text is refused with a reason', () => {
  assert.match(parseGiftLog('\u00ff\u00d8\u00ff\u00e0\u0000\u0001\u0002\u0003', T).error, /not look like a text file/);
  assert.match(parseGiftLog('PK\u0003\u0004\u0000\u0000,a,b\n1,2,3\n', T).error, /not look like a text file/);
});

test('two answers about contact on one day: the no stands, whichever row comes first', () => {
  const rows = ['A,2026-05-04,20,yes', 'A,2026-05-04,20,no'];
  for (const order of [rows, [...rows].reverse()]) {
    const r = parseGiftLog(`donor_id,date,amount,consent\n${order.join('\n')}\n`, T);
    assert.equal(r.donors[0].consent, false);
  }
  // A yes on a later day is a new answer and counts, also when the file lists the newest row first.
  for (const order of [[...rows, 'A,2026-06-01,20,yes'], ['A,2026-06-01,20,yes', ...rows]]) {
    assert.equal(parseGiftLog(`donor_id,date,amount,consent\n${order.join('\n')}\n`, T).donors[0].consent, true);
  }
  // And a later no ends an earlier yes.
  assert.equal(parseGiftLog('donor_id,date,amount,consent\nA,2026-06-01,20,no\nA,2026-05-04,20,yes\n', T).donors[0].consent, false);
});

test('who is who: an email or a number tells people apart before a name does', () => {
  // Two people called Tan Mei Ling with different addresses are two donors, shown by their name.
  const r = parseGiftLog('Donor Name,Email,Date,Amount\nTan Mei Ling,mei@example.org,2026-03-01,30\nTan Mei Ling,tan.ml@example.org,2026-04-01,50\n', T);
  assert.deepEqual([r.columns.who, r.whoIsName], ['Email', undefined]);
  assert.deepEqual(r.donors.map((d) => [d.id, d.name, d.gifts.length]), [['mei@example.org', 'Tan Mei Ling', 1], ['tan.ml@example.org', 'Tan Mei Ling', 1]]);
  // With nothing but names, the names are used, and the result says that people could only be told apart by name.
  const named = parseGiftLog('Donor Name,Date,Amount\nTan Mei Ling,2026-03-01,30\nTan Mei Ling,2026-04-01,50\n', T);
  assert.deepEqual([named.columns.who, named.whoIsName, named.donors.length], ['Donor Name', true, 1]);
  // A column called "donor" that is not a name still identifies, and an id column still wins over everything.
  assert.equal(parseGiftLog('donor,date,amount\nD-1,2026-03-01,30\n', T).whoIsName, undefined);
  assert.equal(parseGiftLog('name,email,donor_id,date,amount\nAli,a@example.org,7,2026-03-01,30\n', T).columns.who, 'donor_id');
});

test('a donor id is never longer than the server takes, and two long ids that start alike stay two people', () => {
  const a = 'x'.repeat(80) + '-first', b = 'x'.repeat(80) + '-second';
  const r = parseGiftLog(`donor_id,date,amount\n${a},2026-03-01,30\n${b},2026-03-02,40\n${a},2026-04-01,10\nshort,2026-03-01,5\n`, T);
  assert.deepEqual(r.donors.map((d) => d.gifts.length), [2, 1, 1]);
  assert.ok(r.donors.every((d) => d.id.length <= 64));
  assert.equal(new Set(r.donors.map((d) => d.id)).size, 3);
  assert.equal(r.donors[2].id, 'short');
});
