import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askLadder, chooseRail, feeFor, giftToCover, splitCharge, daysBetween, planAsks, modelBeatsRule, responseLevel, ownResponse, fitLadder, causedByAsks, scenario, FEE_PRESETS, MIN_ASK_SEN, LEVEL_MIN_ASKS, LEVEL_PRIOR_GIFTS, TIP_SEN, shareAsks } from '../site/js/core/rules.js';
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

test('own results: nothing typed, a figure that cannot be one, and an answer that may be zero are three different things', () => {
  assert.deepEqual(ownResponse('', ''), { state: 'none' });
  assert.deepEqual(ownResponse(null, undefined), { state: 'none' });
  for (const [rate, asks] of [['-1', ''], ['101', ''], ['abc', ''], ['2', '0'], ['2', '1.5'], ['2', '-4'], ['', '50'], ['Infinity', '']]) assert.equal(ownResponse(rate, asks).state, 'invalid', `${rate} of ${asks}`);
  assert.match(ownResponse('-1', '').problem, /enter a number from 0 to 100\. “-1” cannot be used/);
  const typed = ownResponse('2', '');
  assert.deepEqual([typed.state, typed.per100, typed.asks, typed.assumedAsks], ['ok', 2, null, false]);
  const zero = ownResponse('0', '');
  assert.deepEqual([zero.state, zero.per100, zero.asks, zero.assumedAsks, zero.lo], ['ok', 0, LEVEL_MIN_ASKS, true, 0], 'zero with no number of asks is read as none of 100');
  assert.ok(zero.hi > 0.03 && zero.hi < 0.04, 'and 100 asks cannot rule out a few per 100');
  const known = ownResponse(' 1.5 ', '400');
  assert.deepEqual([known.state, known.asks, known.assumedAsks, known.gifts], ['ok', 400, false, 6]);
});

test('plan: "nobody gave" lowers every chance and makes none of them zero; an unusable figure changes nothing', () => {
  const donors = [donor('a', [14, 50], [26, 20]), donor('b', [18, 20]), donor('c', [15, 200], [30, 150]), donor('d', [20, 10])];
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 10 };
  const base = planAsks(model, donors, opts), mean = base[0].meanModelChance;
  assert.equal(base[0].levelUsed, null);
  const none = planAsks(model, donors, { ...opts, responseRate: 0, responseAsks: 100 });
  const expected = LEVEL_PRIOR_GIFTS / (100 + LEVEL_PRIOR_GIFTS / mean);
  assert.ok(Math.abs(none[0].levelUsed - expected) < 1e-12, 'half a gift over 100 asks, pulled towards the model’s level');
  assert.ok(none.every((r) => r.chance > 0 && r.chance < base.find((b) => b.id === r.id).chance), 'every chance is lower, none is zero');
  assert.deepEqual(none.map((r) => r.id), base.map((r) => r.id), 'and with a free message the same people are asked, in the same order');
  // The more asks the figure rests on, the less the pull: 2 per 100 from 100,000 asks is used as it stands.
  const big = planAsks(model, donors, { ...opts, responseRate: 0.02, responseAsks: 100000 }), small = planAsks(model, donors, { ...opts, responseRate: 0.02, responseAsks: 50 });
  assert.ok(Math.abs(big[0].levelUsed - 0.02) < 1e-4);
  assert.ok(small[0].levelUsed > Math.min(0.02, mean) && small[0].levelUsed < Math.max(0.02, mean), 'a small sample lands between its own figure and the model’s');
  // With a paid message and nobody giving in 1,000 asks, nobody is worth a message. That is an answer, with a reason on every row.
  const paid = planAsks(model, donors, { ...opts, costPerAskSen: 35, responseRate: 0, responseAsks: 1000 });
  assert.ok(paid.every((r) => r.decision === 'not_worth_it' && /below what this message costs/.test(r.reason)), JSON.stringify(paid.map((r) => [r.decision, r.reason])));
  for (const bad of [-0.5, NaN, undefined, null, 'x']) assert.equal(planAsks(model, donors, { ...opts, responseRate: bad, responseAsks: 100 })[0].levelUsed, null);
});

test('suggested amounts never go above what the bill still needs', () => {
  // Bella still needs RM 320. A donor whose last gift was RM 400 is asked for the gift that covers it after the fee, not for RM 400.
  assert.deepEqual(fitLadder([40000, 50000, 60000], 32000), { ladder: [32200], coverSen: 32200, fitted: true });
  assert.equal(splitCharge(32200).giftNetSen >= 32000 && splitCharge(32100).giftNetSen < 32000, true, 'RM 322 is the smallest gift that covers RM 320');
  assert.deepEqual(fitLadder([5000, 7500, 10000], 32000), { ladder: [5000, 7500, 10000], coverSen: 32200, fitted: false }, 'a small donor’s amounts are left alone');
  assert.deepEqual(fitLadder([5000, 7500, 10000], 6000).ladder, [5000, 6100], 'amounts above the need become the one that covers it');
  assert.deepEqual(fitLadder([5000, 7500], 0), { ladder: [5000, 7500], coverSen: 0, fitted: false }, 'a bill that needs nothing is not this rule’s business');
  for (const need of [1000, 4999, 18000, 125000]) for (const ladder of [[1000, 1500, 2000], [20000, 25000, 30000], [200000]]) {
    const fit = fitLadder(ladder, need);
    assert.ok(fit.ladder.length >= 1 && fit.ladder.every((a, i) => a <= fit.coverSen && (i === 0 || a > fit.ladder[i - 1]) && Number.isInteger(a / 100)), `${ladder} for ${need}: ${fit.ladder}`);
    assert.ok(splitCharge(fit.coverSen).giftNetSen - need < 200, 'and the covering gift leaves less than two ringgit over');
  }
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

// ---------- who is never asked ----------

test('plan: the pause after a gift is counted in days when the log gives the day', () => {
  // Both gave in September; today is 22 December. Three calendar months have passed for both, 90 days for only one.
  const dec = 2026 * 12 + 12, sep = 2026 * 12 + 9;
  const withDay = (id, date) => ({ id, name: id, gifts: [{ month: sep, amount: 50, date }, { month: sep - 12, amount: 50 }] });
  const donors = [withDay('day-88', '2026-09-25'), withDay('day-112', '2026-09-01'), { id: 'no-day', name: 'no-day', gifts: [{ month: sep, amount: 50 }, { month: sep - 12, amount: 50 }] }];
  for (const m of [model, null]) {
    const by = Object.fromEntries(planAsks(m, donors, { todayMonth: dec, today: '2026-12-22', typicalGift: 50, costPerAskSen: 0, budget: 9 }).map((r) => [r.id, r]));
    assert.equal(by['day-88'].decision, 'too_recent');
    assert.match(by['day-88'].reason, /88 days ago/);
    assert.equal(by['day-112'].decision, 'ask');
    assert.equal(by['day-112'].daysAgo, 112);
    assert.equal(by['no-day'].decision, 'ask');                // no day on record: three calendar months is the rule
    assert.equal(by['no-day'].daysAgo, null);
  }
  assert.equal(daysBetween('2026-09-25', '2026-12-22'), 88);
  assert.ok(Number.isNaN(daysBetween('25/09/2026', '2026-12-22')));
});

test('plan: a gift made today moves the donor to "thank", whatever their history', () => {
  const dec = 2026 * 12 + 12;
  const loyal = { id: 'loyal', name: 'loyal', gifts: [{ month: dec - 14, amount: 100 }, { month: dec - 26, amount: 100 }, { month: dec, amount: 100, date: '2026-12-22' }] };
  const first = { id: 'first', name: 'first', gifts: [{ month: dec, amount: 20, date: '2026-12-22' }] };
  const by = Object.fromEntries(planAsks(model, [loyal, first], { todayMonth: dec, today: '2026-12-22', typicalGift: 50, costPerAskSen: 0, budget: 9 }).map((r) => [r.id, r]));
  assert.equal(by.loyal.decision, 'too_recent');
  assert.match(by.loyal.reason, /Gave today/);
  assert.equal(by.loyal.lastGiftSen, 10000);
  assert.equal(by.first.decision, 'too_recent');
  assert.match(by.first.reason, /today, for the first time/);
});

test('plan: donors silent for over three years, opted out, or without consent are never asked', () => {
  const donors = [donor('fresh', [14, 50]), donor('edge', [36, 50]), donor('old', [37, 500]), donor('ancient', [240, 500]),
    { ...donor('gone', [14, 500]), optedOut: true }, { ...donor('no', [14, 500]), consent: false }, { ...donor('unclear', [14, 500]), consent: null }, { ...donor('yes', [14, 40]), consent: true }];
  for (const mode of ['blend', 'model', 'rule']) {
    for (const m of [model, null]) {
      const by = Object.fromEntries(planAsks(m, donors, { todayMonth: today, typicalGift: 50, costPerAskSen: 0, budget: 99, mode }).map((r) => [r.id, r.decision]));
      assert.deepEqual(by, { fresh: 'ask', edge: 'ask', yes: 'ask', old: 'long_lapsed', ancient: 'long_lapsed', gone: 'opted_out', no: 'no_consent', unclear: 'no_consent' }, `${mode}, model ${!!m}`);
    }
  }
  // They also take no place in this month's number of asks.
  const tight = planAsks(model, donors, { todayMonth: today, typicalGift: 50, costPerAskSen: 0, budget: 3 });
  assert.deepEqual(tight.filter((r) => r.decision === 'ask').map((r) => r.id).sort(), ['edge', 'fresh', 'yes']);
});

test('plan: with the model loaded, the hand-rule ranking still skips people a paid message would lose money on', () => {
  const donors = [donor('big', [14, 300], [26, 300]), donor('tiny', [14, 5], [26, 5])];
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 35, budget: 9, mode: 'rule', responseRate: 0.003 };
  const by = Object.fromEntries(planAsks(model, donors, opts).map((r) => [r.id, r]));
  assert.equal(by.tiny.decision, 'not_worth_it');
  assert.ok(by.tiny.netSen < 0 && by.tiny.expectedSen > 0);
  assert.equal(by.big.mode, 'rule');
  // Without the model there is no estimate, so nobody can be skipped on it.
  assert.equal(planAsks(null, donors, opts).filter((r) => r.decision === 'ask').length, 2);
});

test('plan: a gift larger than anything the model was fitted on is flagged, and the cap is given in the group\'s currency', () => {
  const plan = planAsks(model, [donor('whale', [14, 5000]), donor('usual', [14, 30])], { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 9 });
  const by = Object.fromEntries(plan.map((r) => [r.id, r]));
  assert.equal(by.whale.aboveTestedAmounts, true);
  assert.equal(by.usual.aboveTestedAmounts, false);
  assert.ok(by.whale.amountCapSen > 20000 && by.whale.amountCapSen < 30000, `cap ${by.whale.amountCapSen}`); // 100 dollars at 11.64 typical, in a file whose typical gift is RM 30
  assert.equal(by.whale.largestGiftSen, 500000);
});

test('one charge for a gift and a tip: cheapest rail for the total, fee shared in proportion', () => {
  assert.deepEqual(splitCharge(5000, 0), { chargedSen: 5000, rail: chooseRail(5000), feeSen: 75, giftNetSen: 4925, tipNetSen: 0 });
  const c = splitCharge(5000, TIP_SEN);
  assert.deepEqual([c.chargedSen, c.feeSen, c.giftNetSen, c.tipNetSen, c.rail.id], [5200, 78, 4925, 197, 'duitnow_qr']);
  assert.equal(c.giftNetSen + c.tipNetSen + c.feeSen, c.chargedSen);
  const big = splitCharge(30000, TIP_SEN);                    // above the point where the flat bank transfer is cheaper
  assert.deepEqual([big.rail.id, big.feeSen, big.giftNetSen, big.tipNetSen], ['fpx', 125, 29876, 199]);
  for (const need of [1500, 4925, 18000, 43075, 125000]) {
    const gift = giftToCover(need, FEE_PRESETS.billplz_basic, TIP_SEN);
    assert.ok(splitCharge(gift, TIP_SEN).giftNetSen >= need, `covers ${need} with a tip`);
    assert.ok(gift === MIN_ASK_SEN || splitCharge(gift - 100, TIP_SEN).giftNetSen < need, `nothing smaller covers ${need}`);
  }
});

test('a month of asks is shared among the open bills in proportion to what each still needs', () => {
  const bills = [{ id: 'big', leftSen: 100_000 }, { id: 'mid', leftSen: 50_000 }, { id: 'small', leftSen: 10_000 }, { id: 'done', leftSen: 0 }];
  const asked = Array.from({ length: 32 }, (_, i) => ({ id: 'd' + i, expectedSen: 300, ladder: [5000] }));
  const count = (pairs) => pairs.reduce((n, [, b]) => ({ ...n, [b.id]: (n[b.id] ?? 0) + 1 }), {});
  // 100 : 50 : 10 of 32 asks is 20 : 10 : 2. A covered bill gets none. The old rule sent all 32 to the largest bill.
  assert.deepEqual(count(shareAsks(asked, bills)), { big: 20, mid: 10, small: 2 });
  // Every bill gets an ask before any bill gets a second one, and the best prospect goes to the largest need.
  assert.deepEqual(shareAsks(asked.slice(0, 3), bills).map(([r, b]) => [r.id, b.id]), [['d0', 'big'], ['d1', 'mid'], ['d2', 'small']]);
  // Asks a bill already has count: here the largest bill is ahead by what 20 asks are expected to bring.
  assert.deepEqual(count(shareAsks(asked.slice(0, 12), bills, { big: 6000 })), { mid: 10, small: 2 });
  // A donor expected to bring more moves a bill further: one RM 30 prospect is worth ten RM 3 ones.
  const mixed = [{ id: 'star', expectedSen: 3000, ladder: [20000] }, ...asked.slice(0, 10)];
  const two = [{ id: 'a', leftSen: 50_000 }, { id: 'b', leftSen: 50_000 }];
  assert.deepEqual(count(shareAsks(mixed, two)), { a: 1, b: 10 });
  // Without a model score the first amount of the ladder stands in, and nothing is shared when no bill is open.
  assert.equal(shareAsks([{ id: 'x', ladder: [5000] }], two).length, 1);
  assert.deepEqual(shareAsks(asked, [{ id: 'done', leftSen: 0 }]), []);
  assert.deepEqual(shareAsks(asked, []), []);
  assert.deepEqual(shareAsks([], bills), []);
});

test('the list does not depend on the order of the rows in the file, even where donors are tied', () => {
  // Three donors with the very same history are tied under every ranking; one place is left for them.
  const twin = (id) => ({ id, gifts: [{ month: today - 8, amount: 40 }, { month: today - 20, amount: 40 }] });
  const file = [twin('B'), twin('C'), twin('A'), { id: 'big', gifts: [{ month: today - 6, amount: 500 }] }];
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 2 };
  for (const mode of ['blend', 'model', 'rule']) {
    const asked = (list) => planAsks(model, list, { ...opts, mode }).filter((r) => r.decision === 'ask').map((r) => r.id);
    assert.deepEqual(asked(file), ['big', 'A'], `${mode}: the tie goes to the first id`);
    assert.deepEqual(asked([...file].reverse()), asked(file), `${mode}: the same list from the file read backwards`);
  }
  // Without a model there is no expected gift to break ties with: the id still does.
  assert.deepEqual(planAsks(null, file, opts).filter((r) => r.decision === 'ask').map((r) => r.id), ['big', 'A']);
});

test('one donor, a budget of nought and a budget above the file are all answered', () => {
  const one = [{ id: 'only', gifts: [{ month: today - 8, amount: 40 }] }];
  const base = { todayMonth: today, typicalGift: 30, costPerAskSen: 0 };
  assert.deepEqual(planAsks(model, one, { ...base, budget: 1 }).map((r) => r.decision), ['ask']);
  assert.deepEqual(planAsks(model, one, { ...base, budget: 0 }).map((r) => r.decision), ['over_budget'], 'nobody is asked, and the row says why');
  assert.deepEqual(planAsks(model, one, { ...base, budget: 1000 }).map((r) => r.decision), ['ask'], 'more places than people asks the people there are');
  // Everyone has said no: an empty list to ask, with each row saying so.
  const none = planAsks(model, [{ ...one[0], optedOut: true }, { id: 'x', gifts: one[0].gifts, consent: false }], { ...base, budget: 5 });
  assert.deepEqual(none.map((r) => r.decision).sort(), ['no_consent', 'opted_out']);
  assert.ok(none.every((r) => r.reason && r.expectedSen === undefined), 'people who may not be asked get a reason and no score');
});

test('what asking adds: the gifts that would have come anyway are taken out, and never more than a person was expected to give', () => {
  const rail = { feeShare: 0.015 }, alike = Array.from({ length: 200 }, () => ({ chance: 0.018, sizeSen: 3000, rail }));
  // People who are all alike: the same sum as the cost table of the write-up, with no refunds.
  for (const [naturalShare, costPerAskSen] of [[0, 0], [0.008, 35], [0.008, 0.04], [0.05, 35]]) {
    const here = causedByAsks(alike, { anywayShare: naturalShare, costPerAskSen }), there = scenario({ asked: 200, openShare: 0.15, payShare: 0.12, giftSen: 3000, refundShare: 0, costPerAskSen, naturalShare });
    assert.ok(Math.abs(here.netSen - there.extraNetSen) < 1e-6, `${naturalShare} ${costPerAskSen}: ${here.netSen} against ${there.extraNetSen}`);
    assert.ok(Math.abs(here.breakEvenShare - (there.breakEvenResponse ?? 0)) < 1e-12);
    assert.ok(Math.abs(here.expectedSen - there.grossSen) < 1e-6);
  }
  // The evaluation's sum, with the write-up's 2% for fees and refunds, comes to a loss of RM 11.20. Here, with fees only, RM 10.90.
  assert.equal(Math.round(causedByAsks(alike, { anywayShare: 0.008, costPerAskSen: 35 }).netSen), -1090);
  // Unlike people: someone below the share adds nothing, and is not counted as taking money away.
  const mixed = [{ chance: 0.10, sizeSen: 5000, rail }, { chance: 0.004, sizeSen: 20000, rail }];
  const c = causedByAsks(mixed, { anywayShare: 0.01, costPerAskSen: 35 });
  assert.equal(Math.round(c.expectedSen), 580);
  assert.equal(Math.round(c.extraSen), 450);            // (0.10 − 0.01) × 5,000, and nothing from the second person
  assert.equal(Math.round(c.anywaySen), 130);           // 0.01 × 5,000 and all of 0.004 × 20,000
  assert.equal(Math.round(c.netSen), Math.round(450 * 0.985 - 70));
  // The low end of a range moves every chance before the share is taken out.
  assert.equal(Math.round(causedByAsks(mixed, { anywayShare: 0.01, scale: 0.5 }).extraSen), 200);   // (0.05 − 0.01) × 5,000
  // A share above everybody's chance: nothing is added, and the messages are still paid for.
  assert.deepEqual([causedByAsks(mixed, { anywayShare: 0.6 }).netSen, causedByAsks(mixed, { anywayShare: 0.6, costPerAskSen: 35 }).netSen], [0, -70]);
  // Nobody to ask, and a free route: no sums that divide by nothing.
  assert.deepEqual(causedByAsks([], { anywayShare: 0.01, costPerAskSen: 35 }), { expectedSen: 0, anywaySen: 0, extraSen: 0, sendSen: 0, netSen: 0, breakEvenShare: 0 });
  assert.equal(causedByAsks(mixed).breakEvenShare, 0);
});

// ---------- who may be asked is settled first ----------

test('a donor who cannot be asked changes nothing for anybody else', () => {
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 1 };
  const two = [donor('A', [6, 20]), donor('B', [9, 25])];
  const picked = (list, o = opts) => planAsks(model, list, o).filter((r) => r.decision === 'ask').map((r) => r.id);
  const first = picked(two);
  assert.equal(first.length, 1);
  // Somebody who gave last month, somebody silent for four years, somebody who said no and somebody who opted out.
  const cannot = [donor('C', [1, 20]), donor('D', [49, 500]), { ...donor('E', [8, 300]), consent: false }, { ...donor('F', [8, 300]), optedOut: true }, { ...donor('G', [8, 300]), consent: null }];
  for (const extra of [[cannot[0]], cannot]) {
    for (const mode of ['blend', 'model', 'rule']) {
      const alone = planAsks(model, two, { ...opts, mode }), withThem = planAsks(model, [...extra, ...two], { ...opts, mode });
      const row = (plan, id) => { const r = plan.find((x) => x.id === id); return [r.decision, r.chance, r.expectedSen, r.netSen, r.rank]; };
      for (const id of ['A', 'B']) assert.deepEqual(row(withThem, id), row(alone, id), `${id} under ${mode}`);
    }
    assert.deepEqual(picked([...extra, ...two]), first);
  }
  // The level a group gives is spread over the people who can be asked, not over the whole file.
  const level = (list) => planAsks(model, list, { ...opts, responseRate: 0.03, budget: 9 });
  assert.deepEqual(level([...cannot, ...two]).filter((r) => r.decision === 'ask').map((r) => r.chance), level(two).filter((r) => r.decision === 'ask').map((r) => r.chance));
  const mean = (plan) => { const asked = plan.filter((r) => r.decision === 'ask'); return asked.reduce((t, r) => t + r.chance, 0) / asked.length; };
  assert.ok(Math.abs(mean(level([...cannot, ...two])) - 0.03) < 1e-12);
  // The people who cannot be asked are still listed, each with their reason.
  assert.deepEqual(Object.fromEntries(planAsks(model, [...cannot, ...two], opts).filter((r) => 'CDEFG'.includes(r.id)).map((r) => [r.id, r.decision])), { C: 'too_recent', D: 'long_lapsed', E: 'no_consent', F: 'opted_out', G: 'no_consent' });
});

test('the hand rule gives the same order with the model loaded and without it', () => {
  const opts = { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 1, mode: 'rule' };
  // Two donors with the same largest gift: the more recent giver comes first, model or no model.
  const tied = [donor('A', [16, 30]), donor('B', [8, 30])];
  const first = (m, list) => planAsks(m, list, opts).find((r) => r.decision === 'ask').id;
  assert.deepEqual([first(model, tied), first(null, tied), first(model, [...tied].reverse())], ['B', 'B', 'B']);
  // Same gift and same month: the id decides, in any file order.
  const same = [donor('Zed', [8, 30]), donor('Amy', [8, 30])];
  assert.deepEqual([first(model, same), first(null, [...same].reverse())], ['Amy', 'Amy']);
  // A longer list, with ties all through it: the two orders are the same from top to bottom.
  const many = Array.from({ length: 40 }, (_, i) => donor('D' + String(i).padStart(2, '0'), [4 + (i * 7) % 20, [10, 20, 20, 50][i % 4]], [30, 10]));
  const order = (m) => planAsks(m, many, { ...opts, budget: 40 }).filter((r) => r.decision === 'ask').map((r) => r.id);
  assert.deepEqual(order(model), order(null));
  assert.equal(order(model).length, 40);
});

test('a paid message goes only where it is expected to add more than it costs, once the group says how many give anyway', () => {
  // The case from the review: 200 donors alike, 1.8 in 100 answer an ask, 0.8 in 100 give with no ask, RM 0.35 a message.
  const alike = Array.from({ length: 200 }, (_, i) => donor('R' + i, [12, 30]));
  const opts = { todayMonth: today, typicalGift: 30, budget: 200, responseRate: 0.018 };
  const asked = (o) => planAsks(model, alike, { ...opts, ...o }).filter((r) => r.decision === 'ask');
  const paid = asked({ costPerAskSen: 35 });
  assert.equal(paid.length, 200, 'counting every gift, the messages look worth sending');
  const all = causedByAsks(paid, { anywayShare: 0.008, costPerAskSen: 35 });
  assert.ok(paid.reduce((t, r) => t + r.netSen, 0) > 0 && all.netSen < 0, 'but what they add does not cover them');
  // With the figure given, nobody is sent a paid message, and each row says why.
  const plan = planAsks(model, alike, { ...opts, costPerAskSen: 35, anywayShare: 0.008 });
  assert.equal(plan.filter((r) => r.decision === 'ask').length, 0);
  assert.ok(plan.every((r) => r.decision === 'not_worth_it' && r.addsTooLittle && /give with no ask/.test(r.reason)));
  assert.ok(Math.abs(plan.reduce((t, r) => t + r.addedNetSen, 0) - all.netSen) < 1e-6, 'the list and the page’s “added by asking” figure are one sum');
  // By email the same figure changes nothing: an ask that costs nothing cannot lose money.
  assert.equal(asked({ costPerAskSen: 0, anywayShare: 0.008 }).length, 200);
  // A higher answer rate makes the paid message worth it again.
  assert.equal(planAsks(model, alike, { ...opts, responseRate: 0.03, costPerAskSen: 35, anywayShare: 0.008 }).filter((r) => r.decision === 'ask').length, 200);
  // In a mixed list, whoever is still asked adds more than their message costs, so the list as a whole cannot be a loss.
  const mixed = Array.from({ length: 60 }, (_, i) => donor('M' + i, [4 + (i % 20), [10, 30, 80, 200][i % 4]], [30, 15]));
  const kept = planAsks(model, mixed, { todayMonth: today, typicalGift: 30, budget: 60, responseRate: 0.02, costPerAskSen: 35, anywayShare: 0.012 }).filter((r) => r.decision === 'ask');
  assert.ok(kept.length > 0 && kept.length < 60);
  assert.ok(kept.every((r) => r.addedNetSen > 0));
  assert.ok(causedByAsks(kept, { anywayShare: 0.012, costPerAskSen: 35 }).netSen > 0);
});

// ---------- what an acceptance test of 2 January 2027 found ----------
const dated = (id, ...gifts) => ({ id, gifts: gifts.map(([date, amount]) => ({ date, amount, month: Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) })) });

test('two gifts on one day give the same row in whatever order the file lists them', () => {
  const opts = { todayMonth: 2026 * 12 + 9, today: '2026-09-03', typicalGift: 30, costPerAskSen: 0, budget: 5 };
  const a = planAsks(model, [dated('A', ['2026-01-10', 200], ['2026-01-10', 20])], opts)[0], b = planAsks(model, [dated('A', ['2026-01-10', 20], ['2026-01-10', 200])], opts)[0];
  assert.deepEqual(a, b);
  assert.deepEqual([a.lastGiftSen, a.ladder], [20000, [20000, 25000, 30000]]);
  // A later day of the same month is newer, whatever the amounts are.
  assert.equal(planAsks(model, [dated('A', ['2026-01-10', 200], ['2026-01-20', 20])], opts)[0].lastGiftSen, 2000);
});

test('a donor with 150,000 gifts is scored like any other', () => {
  const gifts = Array.from({ length: 150_000 }, (_, i) => ({ month: 2025 * 12 + 1 + (i % 12), amount: 1 + (i % 50), date: `2025-${String(1 + (i % 12)).padStart(2, '0')}-05` }));
  const [row] = planAsks(model, [{ id: 'A', gifts }], { todayMonth: 2026 * 12 + 9, today: '2026-09-03', typicalGift: 30, costPerAskSen: 0, budget: 1 });
  assert.deepEqual([row.decision, row.largestGiftSen, row.nGifts, row.firstMonth], ['ask', 5000, 150_000, 2025 * 12 + 1]);
});

test('the totals of a donor go up to today, while the model reads only the months before this one', () => {
  const [row] = planAsks(model, [dated('A', ['2025-03-01', 30], ['2026-01-10', 50], ['2026-09-02', 70])], { todayMonth: 2026 * 12 + 9, today: '2026-09-03', typicalGift: 30, costPerAskSen: 0, budget: 1 });
  assert.deepEqual([row.nGifts, row.totalSen, row.lastGiftSen, row.features.n_gifts, row.features.total], [3, 15000, 7000, 2, 80]);
});

test('a donor set aside for a row that could not be read is told apart from one who never said yes', () => {
  const base = dated('A', ['2026-01-10', 50]), opts = { todayMonth: 2026 * 12 + 9, today: '2026-09-03', typicalGift: 30, costPerAskSen: 0, budget: 1 };
  const [row] = planAsks(model, [{ ...base, consent: null, heldBy: 7 }], opts);
  assert.equal(row.decision, 'no_consent');
  assert.match(row.reason, /^Line 7 of the file/);
});

test('a link uses one of the places until it runs out: nobody moves up when somebody answers, and people without a link come first', () => {
  const list = [500, 400, 300, 200, 100].map((v, i) => dated('D' + i, ['2026-01-10', v])), opts = { todayMonth: 2026 * 12 + 9, today: '2026-09-03', typicalGift: 300, costPerAskSen: 0, budget: 3, mode: 'rule' };
  const ids = (rows, want) => rows.filter(want).map((r) => r.id);
  const start = planAsks(null, list, opts);
  assert.deepEqual(ids(start, (r) => r.decision === 'ask'), ['D0', 'D1', 'D2']);
  const made = planAsks(null, list, { ...opts, already: new Set(['D0']) });
  assert.deepEqual([ids(made, (r) => r.decision === 'ask' && !r.already), ids(made, (r) => r.already), made[0].id], [['D1', 'D2'], ['D0'], 'D1']);
  // D0 gives. They leave the people to ask, and still hold the place.
  const gave = list.map((d) => (d.id === 'D0' ? { ...d, gifts: [...d.gifts, { date: '2026-09-02', amount: 50, month: 2026 * 12 + 9 }] } : d));
  const after = planAsks(null, gave, { ...opts, already: new Set(['D0']) });
  assert.deepEqual([ids(after, (r) => r.decision === 'ask'), after.find((r) => r.id === 'D0').decision], [['D1', 'D2'], 'too_recent']);
  // More links than places: nobody new is asked, and the reason says so.
  const full = planAsks(null, list, { ...opts, budget: 1, already: new Set(['D3', 'D4']) });
  assert.deepEqual(ids(full, (r) => r.decision === 'ask' && !r.already), []);
  assert.match(full.find((r) => r.id === 'D0').reason, /taken by somebody who has a link/);
  // A link made for somebody who is not in this file takes no place from it.
  assert.deepEqual(ids(planAsks(null, list, { ...opts, already: new Set(['elsewhere']) }), (r) => r.decision === 'ask'), ['D0', 'D1', 'D2']);
});
