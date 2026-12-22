import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURES, featuresFromGiftLog, monthIndex } from '../site/js/core/features.js';
import { checkModel, scoreFeatures, scoreDonor, median, blendScores } from '../site/js/core/model.js';
import { modelBeatsRule, LEVEL_PRIOR_GIFTS, LEVEL_MIN_ASKS, RANKING_MIN_ASKS } from '../site/js/core/rules.js';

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

test('whole-donor scoring matches the notebook on 200 gift logs in a group\'s own currency, very large gifts included', () => {
  const fixtures = read('./fixtures/donor_fixtures.json');
  assert.equal(fixtures.length, 200);
  let scored = 0, capped = 0;
  for (const f of fixtures) {
    const got = scoreDonor(model, f.gifts.map(([month, amount]) => ({ month, amount })), f.today_month, f.typical_gift);
    if (f.out === null) { assert.equal(got, null); continue; }
    scored += 1;
    if (got.aboveTestedAmounts) capped += 1;
    for (const key of ['chance', 'size', 'expected']) assert.ok(close(got[key], f.out[key]), `${key}: ${got[key]} vs ${f.out[key]}`);
  }
  assert.ok(scored > 150, 'most fixtures have a usable past gift');
  assert.ok(capped > 30, 'the fixtures exercise the cap on very large gifts');
});

test('blended ranking and ranking check match the notebook on samples of real outcomes', () => {
  const fixtures = read('./fixtures/ranking_fixtures.json');
  assert.ok(fixtures.length >= 4);
  const verdicts = { ahead: 'model_ahead', behind: 'rule_ahead', unclear: 'no_clear_difference' };
  for (const f of fixtures) {
    const blended = blendScores(f.model, f.rule, f.weight);
    blended.forEach((v, i) => assert.ok(close(v, f.blended[i], 1e-12), `blend ${v} vs ${f.blended[i]}`));
    const got = modelBeatsRule(f.in_use.map((score, i) => ({ modelScore: score, ruleScore: f.rule[i], gift: f.gift[i] })), { minAsks: 0 });
    assert.equal(got.verdict, verdicts[f.check.verdict]);
    for (const key of ['diff', 'lo', 'hi']) assert.ok(close(got[key], f.check[key]), `${key}: ${got[key]} vs ${f.check[key]}`);
  }
});

test('the model file comes from a full notebook run, not a quick one', () => {
  assert.ok(model.validation.bootstrap_draws >= 500, `intervals from ${model.validation.bootstrap_draws} draws: run the notebook without SECOND_GIFT_FAST`);
  assert.ok(model.validation.blend.bootstrap_draws >= 2000, 'the comparison with the hand rule needs its full number of draws');
});

test('the app uses the blend weight and the self-check settings the notebook chose', () => {
  assert.ok(model.blend_weight > 0 && model.blend_weight < 1, 'the notebook chose a real blend, not one ranking alone');
  assert.deepEqual({ level_prior_gifts: LEVEL_PRIOR_GIFTS, level_min_asks: LEVEL_MIN_ASKS, ranking_min_asks: RANKING_MIN_ASKS }, model.self_check);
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

test('a gift above anything the model was fitted on is counted at that size, so a larger gift never lowers the prediction', () => {
  const now = 2027 * 12 + 1, typical = 30;
  const sizes = [30, 100, 200, 300, 500, 1000, 5000, 100000].map((amount) => scoreDonor(model, [{ month: now - 14, amount }], now, typical));
  const cap = sizes[0].amountCap;
  assert.ok(close(cap, (model.clip_hi[FEATURES.indexOf('max')] * typical) / model.reference_typical_gift));
  assert.deepEqual(sizes.map((s) => s.aboveTestedAmounts), [false, false, false, true, true, true, true, true]);
  // Past the cap every gift is the same donor to the model.
  for (const s of sizes.slice(4)) { assert.ok(close(s.size, sizes[3].size)); assert.ok(close(s.chance, sizes[3].chance)); }
  // Up to the cap, a larger single gift means a larger expected gift.
  assert.ok(sizes[0].expected < sizes[1].expected && sizes[1].expected < sizes[2].expected);
  // The donor's own figures are reported uncapped.
  assert.equal(sizes[7].features.max, 100000);
  // A long history of very large gifts cannot push "total given" past the other amount features either.
  const many = scoreDonor(model, Array.from({ length: 12 }, (_, i) => ({ month: now - 6 - 3 * i, amount: 5000 })), now, typical);
  const manyAtCap = scoreDonor(model, Array.from({ length: 12 }, (_, i) => ({ month: now - 6 - 3 * i, amount: cap })), now, typical);
  assert.ok(close(many.size, manyAtCap.size) && close(many.chance, manyAtCap.chance));
});
