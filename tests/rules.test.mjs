import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askLadder, chooseRail, feeFor, planAsks, modelBeatsRule, FEE_PRESETS, MIN_ASK_SEN } from '../site/js/core/rules.js';
import { signAppeal, readAppeal } from '../site/js/core/appeal.js';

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
  const plan = planAsks(model, donors, { todayMonth: today, typicalGift: 30, costPerAskSen: 0, budget: 2 });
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

test('model-versus-rule check waits for enough data, then keeps the model only when it clearly wins', () => {
  let seed = 3;
  const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  assert.equal(modelBeatsRule([], { random }).verdict, 'not_enough_data');
  assert.equal(modelBeatsRule(Array.from({ length: 4999 }, () => ({ modelScore: 1, ruleScore: 1, gift: 0 })), { random }).needed, 5000);
  const good = Array.from({ length: 6000 }, () => { const m = random(); return { modelScore: m, ruleScore: random(), gift: m > 0.8 ? 50 : 0 }; });
  assert.equal(modelBeatsRule(good, { random }).verdict, 'keep_model');
  const noise = Array.from({ length: 6000 }, () => ({ modelScore: random(), ruleScore: random(), gift: random() > 0.95 ? 50 : 0 }));
  assert.equal(modelBeatsRule(noise, { random }).verdict, 'use_rule');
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
