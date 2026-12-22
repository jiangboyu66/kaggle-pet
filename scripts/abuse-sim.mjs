// Runs scripted bots and simulated honest donors through the abuse checks and reports what was stopped.
// The "people" here are simulated from stated assumptions. This is a stress test of the rules, not field evidence.
// Run: node scripts/abuse-sim.mjs
import { RateLimiter, assessPledge, recordFailedPayment } from '../site/js/core/guard.js';

function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MIN = 60_000;

export function runAbuseSim(seed = 1) {
  const r = prng(seed), limiter = new RateLimiter();
  const tally = {};
  const record = (who, action) => { const t = (tally[who] ??= { attempts: 0, allow: 0, review: 0, block: 0 }); t.attempts += 1; t[action] += 1; };
  const ladder = [2000, 2500, 3000];
  const events = [];

  // Honest donors over one day. Assumptions: a person spends 4 to 120 seconds on the page (median about 25);
  // 85% pick a suggested amount, the rest type one between RM 10 and RM 200; 8% see a failed payment and retry
  // once; 5% of households open two different appeals on one shared device.
  for (let i = 0; i < 2000; i++) {
    const t0 = r() * 24 * 60 * MIN;
    const device = 'human-' + i;
    const visits = r() < 0.05 ? 2 : 1;
    for (let v = 0; v < visits; v++) {
      const amountSen = r() < 0.85 ? ladder[Math.floor(r() * 3)] : Math.round(10 + r() * 190) * 100;
      const seconds = Math.max(4, Math.exp(Math.log(25) + (r() + r() + r() - 1.5) * 1.1));
      const e = { who: 'honest donors (simulated)', deviceId: device, appealId: `ap-${i}-${v}`, amountSen, ladder, secondsOnPage: seconds, now: t0 + v * 5 * MIN };
      events.push(e);
      if (r() < 0.08) events.push({ ...e, now: e.now + 40_000, failedOnce: true }); // the retry after one failed payment
    }
  }
  // Bot 1: replays one stolen link from one device, 300 times in ten minutes.
  for (let k = 0; k < 300; k++) events.push({ who: 'bot: replay one link', deviceId: 'bot-replay', appealId: 'ap-stolen', amountSen: 2000, ladder, secondsOnPage: 0.3, now: 3 * 60 * MIN + k * 2000 });
  // Bot 2: one link, 200 fresh devices (rotating identities), submits instantly.
  for (let k = 0; k < 200; k++) events.push({ who: 'bot: one link, many devices', deviceId: 'bot-farm-' + k, appealId: 'ap-farmed', amountSen: 2000, ladder, secondsOnPage: 0.2, now: 5 * 60 * MIN + k * 500 });
  // Bot 3: card testing. One device walks through many links with failing payments.
  for (let k = 0; k < 150; k++) events.push({ who: 'bot: card testing', deviceId: 'bot-cards', appealId: 'ap-ct-' + k, amountSen: 1000, ladder, secondsOnPage: 3, now: 8 * 60 * MIN + k * 20_000, alwaysFails: true });
  // Bot 4: patient bot. One pledge per fresh device and link, waits like a person, pays a huge amount (laundering).
  for (let k = 0; k < 100; k++) events.push({ who: 'bot: slow, large amounts', deviceId: 'bot-slow-' + k, appealId: 'ap-slow-' + k, amountSen: 800_000, ladder, secondsOnPage: 30, now: 10 * 60 * MIN + k * 60_000 });
  // Bot 5: patient bot with ordinary amounts. Nothing here separates it from a person; listed so the gap is visible.
  for (let k = 0; k < 100; k++) events.push({ who: 'bot: slow, ordinary amounts', deviceId: 'bot-quiet-' + k, appealId: 'ap-quiet-' + k, amountSen: 2000, ladder, secondsOnPage: 30, now: 12 * 60 * MIN + k * 60_000 });

  events.sort((a, b) => a.now - b.now);
  for (const e of events) {
    if (e.failedOnce) recordFailedPayment(e.deviceId, limiter, e.now - 1000);
    const { action } = assessPledge(e, limiter);
    record(e.who, action);
    if (action !== 'block' && e.alwaysFails) recordFailedPayment(e.deviceId, limiter, e.now);
  }
  return tally;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t = runAbuseSim();
  console.log('group'.padEnd(34), 'attempts  allowed  to review  blocked');
  for (const [who, v] of Object.entries(t)) console.log(who.padEnd(34), String(v.attempts).padStart(8), String(v.allow).padStart(8), String(v.review).padStart(10), String(v.block).padStart(8));
  const h = t['honest donors (simulated)'];
  console.log(`\nhonest donors stopped or sent to review: ${h.review + h.block} of ${h.attempts} (${(100 * (h.review + h.block) / h.attempts).toFixed(2)}%)`);
}
