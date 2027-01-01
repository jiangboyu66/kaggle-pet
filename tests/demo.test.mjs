// The made-up donors: the demo has to show the same list whatever the day, because the film, the pictures and the
// write-up quote its numbers, and because a visitor on the 1st should see what a visitor on the 30th sees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { demoDonors } from '../site/js/demo.js';
import { planAsks } from '../site/js/core/rules.js';

const model = JSON.parse(await readFile(new URL('../site/model/model.json', import.meta.url), 'utf8'));
const tally = (day) => {
  const [y, m] = day.split('-').map(Number), todayMonth = y * 12 + m, n = {};
  for (const r of planAsks(model, demoDonors(todayMonth, day), { todayMonth, today: day, budget: 25 })) n[r.decision] = (n[r.decision] ?? 0) + 1;
  return n;
};

test('the demo list has the same people to ask and to leave alone on every day of two years', () => {
  const usual = tally('2026-12-30');
  assert.deepEqual(usual, { ask: 25, over_budget: 81, too_recent: 6, no_consent: 8 });
  for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2029, 0, 1); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    assert.deepEqual(tally(day), usual, day);
  }
});
