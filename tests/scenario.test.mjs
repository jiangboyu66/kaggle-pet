// The cost table of the write-up is one sum, written twice: in the notebook (section 12) and in the app
// (`scenario` in site/js/core/rules.js). The notebook writes its cases and results to model/scenarios.json; the page
// "How it works" draws its table from that file with the app's function. These tests hold the two to within one sen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scenario } from '../site/js/core/rules.js';

const file = JSON.parse(readFileSync(new URL('../site/model/scenarios.json', import.meta.url), 'utf8'));
const run = (a) => scenario({ asked: a.asked, openShare: a.open_share, payShare: a.pay_share, giftSen: 100 * a.gift_rm, costPerAskSen: 100 * a.message_rm, naturalShare: a.natural_share });
const of = (name, channel) => run(file.cases.find((c) => c.case === name && c.channel === channel).args);
const rm = (sen) => (Math.round(sen) / 100).toFixed(2);

test('cost scenarios: the app and the notebook agree to within one sen in every case', () => {
  assert.equal(file.cases.length, 12);
  for (const c of file.cases) {
    const mine = run(c.args);
    for (const [sen, ringgit] of [['grossSen', 'gross_rm'], ['feesSen', 'fees_rm'], ['refundsSen', 'refunds_rm'], ['messagesSen', 'messages_rm'], ['netSen', 'net_rm'], ['extraNetSen', 'extra_net_rm']]) {
      assert.ok(Math.abs(mine[sen] - 100 * c.result[ringgit]) <= 1, `${c.case} by ${c.channel}: ${sen} is ${mine[sen]}, the notebook has RM ${c.result[ringgit]}`);
    }
    assert.ok(Math.abs(mine.response - c.result.response) < 1e-12 && Math.abs(mine.gifts - c.result.gifts) < 1e-9, `${c.case} by ${c.channel}: gifts`);
  }
});

test('cost scenarios: the figures the write-up quotes', () => {
  assert.deepEqual(['Floor', 'Low', 'Mid', 'High'].map((n) => rm(of(n, 'no message cost').netSen)), ['3.39', '11.76', '105.84', '499.80']);
  assert.deepEqual(['Floor', 'Low', 'Mid', 'High'].map((n) => rm(of(n, 'email').netSen)), ['3.31', '11.68', '105.76', '499.72']);
  assert.deepEqual(['Floor', 'Low', 'Mid', 'High'].map((n) => rm(of(n, 'WhatsApp').netSen)), ['-66.61', '-58.24', '35.84', '429.80']);
  // What the asking itself brought in, if 0.8 in 100 would have given anyway: a loss by WhatsApp even in the Mid case.
  assert.equal(rm(of('Mid', 'WhatsApp').extraNetSen), '-11.20');
  assert.equal(rm(of('Mid', 'email').extraNetSen), '58.72');
  assert.equal((100 * of('Mid', 'WhatsApp').breakEvenResponse).toFixed(2), '1.19');
});

test('cost scenarios: nobody can have given "anyway" who did not give', () => {
  // In the Floor case 0.06 in 100 give, fewer than the 0.8 assumed to give anyway: the ask brought in nothing but its cost.
  assert.equal(rm(of('Floor', 'WhatsApp').extraNetSen), '-70.00');
  assert.equal(rm(of('Low', 'email').extraNetSen), '-0.08');
  const none = scenario({ asked: 200, openShare: 0, payShare: 0.12, giftSen: 3000 });
  assert.deepEqual([none.gifts, none.grossSen, none.netSen, none.extraNetSen], [0, 0, 0, 0]);
  assert.equal(scenario({ asked: 200, openShare: 0.15, payShare: 0.12, giftSen: 0 }).breakEvenResponse, null);
});
