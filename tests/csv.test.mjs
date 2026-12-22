import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGiftLog } from '../site/js/core/csv.js';

test('reads a plain gift log and groups rows by donor', () => {
  const r = parseGiftLog('donor_id,date,amount\nA,2025-03-01,20\nB,2025-04-11,50\nA,2025-09-30,RM 30.50\n');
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
    const r = parseGiftLog(bad);
    assert.ok(typeof r.error === 'string' && r.error.length > 5, String(bad));
    assert.deepEqual(r.donors, []);
  }
});

test('text that looks like markup or a formula is kept as plain text', () => {
  const r = parseGiftLog('donor,date,amount\n<img src=x onerror=alert(1)>,2025-03-01,20\n=HYPERLINK("x"),2025-03-01,20\n');
  assert.equal(r.donors[0].name, '<img src=x onerror=alert(1)>');
  assert.equal(r.donors.length, 2);
});
