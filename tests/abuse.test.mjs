import test from 'node:test';
import assert from 'node:assert/strict';
import { runAbuseSim } from '../scripts/abuse-sim.mjs';

// The figures quoted in the write-up and README come from this run. If the rules change, these numbers change,
// and the documents have to be updated with them.
test('abuse simulation: scripted bots are stopped and simulated honest donors are not', () => {
  const t = runAbuseSim(1);
  const row = (name) => { const r = t[name]; return [r.attempts, r.allow, r.review, r.block]; };
  assert.deepEqual(row('honest donors (simulated)'), [2276, 2276, 0, 0]);
  assert.deepEqual(row('bot: replay one link'), [300, 0, 3, 297]);
  assert.deepEqual(row('bot: one link, many devices'), [200, 0, 3, 197]);
  assert.deepEqual(row('bot: card testing'), [150, 4, 0, 146]);
  assert.deepEqual(row('bot: slow, large amounts'), [100, 0, 100, 0]);
  assert.deepEqual(row('bot: slow, ordinary amounts'), [100, 100, 0, 0], 'the known gap: a patient bot paying ordinary amounts looks like a person');
});

test('abuse simulation: the result does not hinge on one random seed', () => {
  for (const seed of [2, 3, 4, 5]) {
    const t = runAbuseSim(seed), honest = t['honest donors (simulated)'];
    assert.ok((honest.review + honest.block) / honest.attempts < 0.005, `seed ${seed}: fewer than 1 in 200 honest donors stopped`);
    assert.ok(t['bot: replay one link'].allow === 0 && t['bot: one link, many devices'].allow === 0);
    assert.ok(t['bot: card testing'].allow <= 4);
  }
});
