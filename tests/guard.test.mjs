import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter, assessPledge, assessAppeal, recordFailedPayment, releasePledge, releaseAppeal, findDuplicateDonors, LIMITS } from '../site/js/core/guard.js';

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

test('going back from the checkout gives the try on the link back, but not the try on the device', () => {
  const limiter = new RateLimiter();
  // Ten changes of mind on one link, a few minutes apart, never lock the link.
  for (let i = 0; i < 10; i++) {
    const now = base.now + i * 11 * 60_000;
    assert.equal(assessPledge({ ...base, now }, limiter).action, 'allow', `try ${i + 1}`);
    releasePledge(base.appealId, limiter);
  }
  // Tries that are not handed back still count: the fourth on one link in a day is refused.
  const fresh = new RateLimiter();
  for (let i = 0; i < LIMITS.pledgesPerAppealPerDay; i++) assert.equal(assessPledge({ ...base, now: base.now + i * 11 * 60_000 }, fresh).action, 'allow');
  assert.equal(assessPledge({ ...base, now: base.now + 5 * 11 * 60_000 }, fresh).action, 'block');
  // A script that opens and closes checkouts quickly still meets the limit per device.
  const fast = new RateLimiter();
  let blocked = 0;
  for (let i = 0; i < 30; i++) { if (assessPledge({ ...base, now: base.now + i * 1000 }, fast).action === 'block') blocked += 1; releasePledge(base.appealId, fast); }
  assert.ok(blocked >= 30 - LIMITS.pledgesPerDevicePer10Min, `blocked ${blocked} of 30`);
  releasePledge('never-used', fast); // a link with no tries on file is left alone
});

test('a link taken back before it was sent frees the donor, and only that donor', () => {
  const limiter = new RateLimiter(), ask = (donorId, now) => assessAppeal({ donorId, fundraiserId: 'f1', now }, limiter).action;
  assert.equal(ask('d1', 1000), 'allow');
  assert.equal(ask('d2', 1000), 'allow');
  assert.equal(ask('d1', 2000), 'block');
  releaseAppeal('d1', limiter);
  assert.equal(ask('d2', 3000), 'block');
  assert.equal(ask('d1', 3000), 'allow');
  releaseAppeal('nobody', limiter);
  // The count of links one fundraiser made in the hour is not handed back.
  assert.equal(limiter.count('appeal:fundraiser:f1', 3_600_000, 3000), 3);
});
