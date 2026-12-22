import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askLadder, chooseRail, feeFor, giftToCover, planAsks, modelBeatsRule, responseLevel, FEE_PRESETS, MIN_ASK_SEN, LEVEL_PRIOR_GIFTS } from '../site/js/core/rules.js';
import { signAppeal, readAppeal } from '../site/js/core/appeal.js';
import { blendScores, shareRanks } from '../site/js/core/model.js';

const model = JSON.parse(readFileSync(new URL('../site/model/model.json', import.meta.url)));
const today = 2027 * 12 + 1;
const donor = (id, ...gifts) => ({ id, name: id, gifts: gifts.map(([ago, amount]) => ({ month: today - ago, amount })) });

test('small gifts go to DuitNow QR, where a flat bank-transfer fee would take a large share', () => {
  const small = chooseRail(2000);
  assert.equal(small.id, 'duitnow_qr');
  assert.equal(small.feeSen, 30);
  assert.equal(feeFor(2000, FEE_PRESETS.billplz_basic.rails.fpx), 125);
  assert.equal(feeFor(2000, FEE_PRESETS.hitpay.rails.fpx), 250);
});

test('large gifts go to the flat-fee rail once it is cheaper', () => {
  assert.equal(chooseRail(50000).id, 'fpx');
  assert.equal(chooseRail(50000, FEE_PRESETS.hitpay).id, 'fpx');
  assert.equal(chooseRail(10000, FEE_PRESETS.hitpay).id, 'duitnow_qr');
});

test('ask ladder is ascending, distinct, rounded, and never below the minimum', () => {
  for (const last of [0, -5, NaN, 1, 300, 1999, 2000, 3300, 12000, 99900, 1e9]) {
    const l = askLadder(last);
    assert.equal(l.length, 3, `ladder for ${last}`);
    assert.ok(l[0] >= MIN_ASK_SEN && l[0] < l[1] && l[1] < l[2]);
    l.forEach((v) => assert.equal(v % 500, 0));
  }
  assert.deepEqual(askLadder(2000), [2000, 2500, 3000]);
  assert.deepEqual(askLadder(5000), [5000, 6000, 8000]);
});

test('plan: recent donors are thanked, not asked; the budget is respected; rows are sorted', () => {
  const donors = [donor('recent', [1, 50]), donor('a', [14, 50], [26, 20]), donor('b', [18, 20]), donor('c', [15, 200], [30, 150]), donor('none')];
  const plan = planAsks(model, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 2, mode: 'model' });
  const by = Object.fromEntries(plan.map((r) => [r.id, r]));
  assert.equal(by.recent.decision, 'too_recent');
  assert.equal(by.none.decision, 'no_history');
  assert.equal(plan.filter((r) => r.decision === 'ask').length, 2);
  assert.equal(plan.filter((r) => r.decision === 'over_budget').length, 1);
  assert.equal(plan[plan.length - 1].id, 'none');
  assert.deepEqual(plan.map((r) => r.decision), ['ask', 'ask', 'over_budget', 'too_recent', 'no_history']);
  const asked = plan.filter((r) => r.decision === 'ask').map((r) => r.netSen);
  assert.deepEqual(asked, [...asked].sort((x, y) => y - x));
});

test('plan: a high cost per ask removes donors whose expected gift does not cover it', () => {
  const donors = [donor('small', [18, 5]), donor('big', [15, 500], [20, 500])];
  const free = planAsks(model, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 10 });
  const costly = planAsks(model, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 300, budget: 10 });
  assert.equal(free.filter((r) => r.decision === 'ask').length, 2);
  assert.equal(costly.find((r) => r.id === 'small').decision, 'not_worth_it');
  assert.equal(costly.find((r) => r.id === 'big').decision, 'ask');
});

test('plan: the default ranking blends the model with the largest past gift', () => {
  // "big-once" has the largest gift but the model rates "steady" higher. Each tops one ranking.
  const donors = [donor('steady', [13, 60], [19, 60], [25, 60], [31, 60]), donor('big-once', [26, 400]), donor('small', [20, 10]), donor('mid', [16, 30], [28, 30])];
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 10 };
  const blend = planAsks(model, donors, opts), byModel = planAsks(model, donors, { ...opts, mode: 'model' }), byRule = planAsks(model, donors, { ...opts, mode: 'rule' });
  assert.deepEqual([blend[0].mode, byModel[0].mode, byRule[0].mode], ['blend', 'model', 'rule']);
  assert.equal(byRule[0].id, 'big-once');
  assert.equal(blend.at(-1).id, 'small', 'last on both rankings, so last in the blend');
  const expected = blendScores(blend.map((r) => r.expectedSen), blend.map((r) => r.ruleScore), model.blend_weight ?? 0.5);
  blend.forEach((r, i) => assert.ok(Math.abs(r.rank - expected[i]) < 1e-12));
  assert.deepEqual(blend.map((r) => r.rank), [...blend.map((r) => r.rank)].sort((x, y) => y - x));
  // The amounts shown do not depend on how the list is ordered.
  for (const r of blend) assert.equal(r.expectedSen, byModel.find((m) => m.id === r.id).expectedSen);
});

test('share ranks: ties share a position, and the blend follows the notebook definition', () => {
  assert.deepEqual(shareRanks([10, 30, 20]), [1 / 3, 1, 2 / 3]);
  assert.deepEqual(shareRanks([5, 5, 5, 9]), [0.5, 0.5, 0.5, 1]);
  assert.deepEqual(shareRanks([]), []);
  assert.deepEqual(blendScores([1, 2], [2, 1], 0.5), [0.75, 0.75]);
  assert.deepEqual(blendScores([1, 2], [2, 1], 1), [0.5, 1]);
  assert.deepEqual(blendScores([1, 2], [2, 1], 0), [1, 0.5]);
});

test('plan: rule mode ranks by largest past gift and works without a model', () => {
  const donors = [donor('a', [14, 50]), donor('b', [18, 500]), donor('c', [15, 20])];
  const plan = planAsks(null, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 1 });
  assert.equal(plan[0].id, 'b');
  assert.equal(plan[0].decision, 'ask');
  assert.equal(plan[0].mode, 'rule');
});

test('plan: an empty donor list gives an empty plan', () => {
  assert.deepEqual(planAsks(model, [], { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 5 }), []);
});

test('plan: someone who gave this month is thanked, even when an older gift would rank them high, and with or without the model', () => {
  const donors = [donor('this-month', [0, 500]), donor('this-month-and-before', [0, 50], [15, 500]), donor('old', [15, 20])];
  for (const m of [model, null]) {
    const by = Object.fromEntries(planAsks(m, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 10 }).map((r) => [r.id, r.decision]));
    assert.deepEqual(by, { 'this-month': 'too_recent', 'this-month-and-before': 'too_recent', old: 'ask' });
  }
});

test('plan: a lower response level keeps the order of donors but drops the ones a paid message would lose money on', () => {
  const donors = [donor('a', [14, 50], [26, 20]), donor('b', [18, 20]), donor('c', [15, 200], [30, 150]), donor('d', [20, 10])];
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 35, budget: 10 };
  const base = planAsks(model, donors, opts);
  const low = planAsks(model, donors, { ...opts, responseRate: 0.004 });
  assert.equal(base[0].responseScale, 1);
  const order = (plan) => [...plan].sort((x, y) => y.expectedSen - x.expectedSen).map((r) => r.id);
  assert.deepEqual(order(low), order(base));
  const mean = low.reduce((t, r) => t + r.chance, 0) / low.length;
  assert.ok(Math.abs(mean - 0.004) < 1e-9, 'average chance equals the level asked for');
  low.forEach((r) => assert.equal(r.modelChance, base.find((b) => b.id === r.id).modelChance, 'the raw model output is kept'));
  assert.equal(base.filter((r) => r.decision === 'not_worth_it').length, 0);
  assert.ok(low.filter((r) => r.decision === 'not_worth_it').length >= 1);
  assert.equal(low.find((r) => r.id === 'c').decision, 'ask');
  for (const bad of [0, -1, NaN, undefined, null]) assert.equal(planAsks(model, donors, { ...opts, responseRate: bad })[0].responseScale, 1);
});

test('the smallest gift that covers what a bill still needs, after the fee', () => {
  for (const need of [1, 500, 2955, 3000, 8150, 12345, 48000, 125000]) {
    for (const preset of Object.values(FEE_PRESETS)) {
      const gift = giftToCover(need, preset);
      assert.equal(gift % 100, 0);
      assert.ok(gift >= MIN_ASK_SEN);
      assert.ok(gift - chooseRail(gift, preset).feeSen >= need, `RM ${gift / 100} covers ${need} sen`);
      if (gift > MIN_ASK_SEN) assert.ok(gift - 100 - chooseRail(gift - 100, preset).feeSen < need, 'and one ringgit less would not');
    }
  }
});

test('model-versus-rule check: waits for enough asks, then says which is ahead, or that it cannot tell', () => {
  let seed = 3;
  const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  assert.equal(modelBeatsRule([]).verdict, 'not_enough_data');
  assert.equal(modelBeatsRule(Array.from({ length: 9999 }, () => ({ modelScore: 1, ruleScore: 1, gift: 0 }))).needed, 10000);
  const make = (n, score) => Array.from({ length: n }, () => { const m = random(), r = random(); return { modelScore: m, ruleScore: r, gift: score(m, r) > 0.8 ? 5000 : 0 }; });
  const modelGood = modelBeatsRule(make(12000, (m) => m));
  assert.equal(modelGood.verdict, 'model_ahead');
  assert.ok(modelGood.lo > 0 && modelGood.model > modelGood.rule);
  const ruleGood = modelBeatsRule(make(12000, (m, r) => r));
  assert.equal(ruleGood.verdict, 'rule_ahead');
  assert.ok(ruleGood.hi < 0);
  const noise = modelBeatsRule(Array.from({ length: 12000 }, () => ({ modelScore: random(), ruleScore: random(), gift: random() > 0.95 ? 5000 : 0 })));
  assert.equal(noise.verdict, 'no_clear_difference');
  assert.ok(noise.lo <= 0 && noise.hi >= 0);
  // Two rankings that pick the same people cannot differ.
  const same = modelBeatsRule(Array.from({ length: 3000 }, (_, i) => ({ modelScore: i, ruleScore: i, gift: i % 7 === 0 ? 2000 : 0 })), { minAsks: 2000 });
  assert.deepEqual([same.verdict, same.diff, same.lo, same.hi], ['no_clear_difference', 0, 0, 0]);
});

test('response level: counts, a Wilson interval, and a ratio pulled towards 1 while gifts are few', () => {
  const none = responseLevel([]);
  assert.deepEqual([none.asks, none.gifts, none.rate, none.ratio, none.smoothed], [0, 0, null, null, 1]);
  const asks = (n, gifts, chance) => Array.from({ length: n }, (_, i) => ({ modelChance: chance, gave: i < gifts }));
  const few = responseLevel(asks(40, 0, 0.05));          // expected 2 gifts, saw none
  assert.equal(few.ratio, 0);
  assert.ok(Math.abs(few.smoothed - LEVEL_PRIOR_GIFTS / (2 + LEVEL_PRIOR_GIFTS)) < 1e-12, 'not zero: too few asks to say nobody gives');
  const many = responseLevel(asks(4000, 80, 0.05));      // expected 200, saw 80
  assert.ok(Math.abs(many.ratio - 0.4) < 1e-12);
  assert.ok(Math.abs(many.smoothed - 0.4) < 0.01, 'with plenty of gifts the pull is negligible');
  assert.ok(Math.abs(many.rate - 0.02) < 1e-12 && many.lo < 0.02 && many.hi > 0.02 && many.lo > 0.015 && many.hi < 0.026);
  const all = responseLevel(asks(10, 10, 0.05));
  assert.ok(all.hi === 1 && all.lo > 0.6);
});

test('appeal links: round trip, tamper, wrong key, expiry, junk', async () => {
  const payload = { appealId: 'ap_1', donorId: 'd1', billId: 'b1', ladder: [2000, 2500, 3000], expires: 2000 };
  const token = await signAppeal(payload, 'k1');
  assert.deepEqual(await readAppeal(token, 'k1', 1000), payload);
  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...payload, billId: 'b2' })).toString('base64url') + '.' + sig;
  await assert.rejects(readAppeal(forged, 'k1', 1000), /changed/);
  await assert.rejects(readAppeal(token, 'other', 1000), /changed/);
  await assert.rejects(readAppeal(token, 'k1', 3000), /expired/);
  for (const junk of ['', null, 'abc', 'a.b.c', body + '.']) await assert.rejects(readAppeal(junk, 'k1', 1000));
});
