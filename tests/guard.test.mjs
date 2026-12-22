import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter, assessPledge, assessAppeal, recordFailedPayment, findDuplicateDonors, LIMITS } from '../site/js/core/guard.js';

const base = { deviceId: 'dev1', appealId: 'ap1', amountSen: 2000, ladder: [2000, 2500, 3000], secondsOnPage: 20, now: 1_000_000 };

test('a normal pledge is allowed', () => {
  assert.deepEqual(assessPledge(base, new RateLimiter()), { action: 'allow', reasons: [] });
});

test('one device is limited, and the limit clears after the window', () => {
  const limiter = new RateLimiter();
  const run = (i, now) => assessPledge({ ...base, appealId: 'ap' + i, now }, limiter).action;
  const first = Array.from({ length: LIMITS.pledgesPerDevicePer10Min + 2 }, (_, i) => run(i, base.now + i));
  assert.equal(first.filter((a) => a === 'allow').length, LIMITS.pledgesPerDevicePer10Min);
  assert.equal(first.at(-1), 'block');
  assert.equal(run(99, base.now + 11 * 60_000), 'allow');
});

test('one link cannot be paid over and over from many devices', () => {
  const limiter = new RateLimiter();
  const actions = Array.from({ length: 6 }, (_, i) => assessPledge({ ...base, deviceId: 'dev' + i }, limiter).action);
  assert.equal(actions.filter((a) => a === 'allow').length, LIMITS.pledgesPerAppealPerDay);
});

test('odd pledges go to a person: huge amounts, instant submits, amounts far above the ask', () => {
  assert.equal(assessPledge({ ...base, amountSen: 500000 }, new RateLimiter()).action, 'review');
  assert.equal(assessPledge({ ...base, secondsOnPage: 0.2 }, new RateLimiter()).action, 'review');
  assert.equal(assessPledge({ ...base, amountSen: 100000 }, new RateLimiter()).action, 'review');
  assert.equal(assessPledge({ ...base, amountSen: 0 }, new RateLimiter()).action, 'block');
  assert.equal(assessPledge({ ...base, amountSen: 12.5 }, new RateLimiter()).action, 'block');
});

test('repeated failed payments from a device (card testing) block further pledges', () => {
  const limiter = new RateLimiter();
  for (let i = 0; i < LIMITS.failedPaymentsPerDevicePerHour; i++) recordFailedPayment('dev1', limiter, base.now);
  assert.equal(assessPledge(base, limiter).action, 'block');
  assert.equal(assessPledge({ ...base, deviceId: 'dev2' }, limiter).action, 'allow');
});

test('a donor is asked at most once in 30 days', () => {
  const limiter = new RateLimiter();
  const ask = (now) => assessAppeal({ donorId: 'd1', fundraiserId: 'f1', now }, limiter).action;
  assert.equal(ask(0), 'allow');
  assert.equal(ask(10 * 86_400_000), 'block');
  assert.equal(ask(31 * 86_400_000), 'allow');
});

test('duplicate donor rows are found', () => {
  const g = [{ month: 24300, amount: 20 }];
  assert.deepEqual(findDuplicateDonors([{ id: 'a', name: 'Aina R.', gifts: g }, { id: 'b', name: 'aina r', gifts: g }, { id: 'c', name: 'Ben', gifts: g }]), [['a', 'b']]);
});
