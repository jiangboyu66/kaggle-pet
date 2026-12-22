import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURES, featuresFromGiftLog, monthIndex } from '../site/js/core/features.js';
import { checkModel, scoreFeatures, scoreDonor, median } from '../site/js/core/model.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const model = checkModel(read('../site/model/model.json'));
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

test('browser scoring matches the notebook on 202 fixed donors', () => {
  const fixtures = read('./fixtures/model_fixtures.json');
  assert.equal(fixtures.length, 202);
  for (const f of fixtures) {
    const s = scoreFeatures(model, f.features);
    assert.ok(close(s.chance, f.chance), `chance ${s.chance} vs ${f.chance}`);
    assert.ok(close(s.size, f.size), `size ${s.size} vs ${f.size}`);
    assert.ok(close(s.expected, f.expected), `expected ${s.expected} vs ${f.expected}`);
  }
});

test('feature builder matches the notebook on 200 synthetic gift logs', () => {
  const fixtures = read('./fixtures/feature_fixtures.json');
  let withFeatures = 0;
  for (const f of fixtures) {
    const got = featuresFromGiftLog(f.gifts.map(([month, amount]) => ({ month, amount })), f.today_month);
    if (f.features === null) { assert.equal(got, null); continue; }
    withFeatures += 1;
    got.forEach((v, i) => assert.ok(close(v, f.features[i]), `${FEATURES[i]}: ${v} vs ${f.features[i]}`));
  }
  assert.ok(withFeatures > 150);
});

test('monthIndex reads common date formats and rejects nonsense', () => {
  assert.equal(monthIndex('2026-12-22'), 2026 * 12 + 12);
  assert.equal(monthIndex('2026/1/5'), 2026 * 12 + 1);
  assert.equal(monthIndex('2026-07'), 2026 * 12 + 7);
  for (const bad of ['', 'yesterday', '2026-13-01', '22-12-2026', '2026-00-10', null, undefined]) assert.ok(Number.isNaN(monthIndex(bad)), String(bad));
});

test('scoring never returns NaN or infinity on extreme input', () => {
  const today = 2027 * 12 + 1;
  const cases = [
    [{ month: today - 1, amount: 0.01 }],
    [{ month: today - 600, amount: 1e12 }],
    Array.from({ length: 5000 }, (_, i) => ({ month: today - 1 - (i % 400), amount: 1e6 })),
    [{ month: today - 14, amount: 20 }, { month: today - 14, amount: 20 }],
  ];
  for (const gifts of cases) {
    const s = scoreDonor(model, gifts, today, 30);
    for (const v of [s.chance, s.size, s.expected]) assert.ok(Number.isFinite(v) && v >= 0);
    assert.ok(s.chance <= 1);
  }
});

test('no usable gifts gives null, not a crash', () => {
  const today = 2027 * 12 + 1;
  assert.equal(scoreDonor(model, [], today, 30), null);
  assert.equal(scoreDonor(model, [{ month: today + 3, amount: 50 }], today, 30), null);
  assert.equal(scoreDonor(model, [{ month: today - 3, amount: -5 }, { month: NaN, amount: 5 }], today, 30), null);
});

test('rescaling keeps the ranking when every amount is multiplied by a constant', () => {
  const today = 2027 * 12 + 1;
  const gifts = [{ month: today - 30, amount: 20 }, { month: today - 20, amount: 20 }, { month: today - 14, amount: 50 }];
  const a = scoreDonor(model, gifts, today, 30);
  const b = scoreDonor(model, gifts.map((g) => ({ ...g, amount: g.amount * 100 })), today, 3000);
  assert.ok(close(a.chance, b.chance, 1e-9));
  assert.ok(close(a.expected * 100, b.expected, 1e-9));
});

test('donors outside the tested recency window are flagged', () => {
  const today = 2027 * 12 + 1;
  assert.equal(scoreDonor(model, [{ month: today - 2, amount: 30 }], today, 30).outsideTestedRange, true);
  assert.equal(scoreDonor(model, [{ month: today - 15, amount: 30 }], today, 30).outsideTestedRange, false);
  assert.equal(scoreDonor(model, [{ month: today - 40, amount: 30 }], today, 30).outsideTestedRange, true);
});

test('checkModel rejects a file with the wrong shape', () => {
  assert.throws(() => checkModel({}));
  assert.throws(() => checkModel({ ...model, features: [...FEATURES].reverse() }));
  assert.throws(() => checkModel({ ...model, chance: { ...model.chance, coef: [1, 2] } }));
});

test('median', () => {
  assert.equal(median([]), 0);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 2]), 3);
});
