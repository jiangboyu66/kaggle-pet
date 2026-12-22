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
