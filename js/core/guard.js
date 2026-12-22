// Abuse checks: rate limits, per-person caps, duplicate detection, and a queue for a person to review.
// These run before a pledge or an appeal is accepted. They are rules with fixed thresholds.

export const LIMITS = {
  pledgesPerDevicePer10Min: 5,
  pledgesPerAppealPerDay: 3,
  failedPaymentsPerDevicePerHour: 4,
  appealsPerDonorPer30Days: 1,
  appealsPerFundraiserPerHour: 200,
  reviewAboveSen: 200000,        // RM 2,000: far above any gift in the demo file
  minSecondsOnPage: 0.8,         // a returning donor can tap the suggested amount in a second or two; a script acts in well under one
  pledgeExpiresAfterMin: 30,     // a checkout left open this long is closed, and no longer counts against the link
};
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** Sliding-window counter. `state` is a plain object so it can live in memory, localStorage or a database row. */
export class RateLimiter {
  constructor(state = {}) { this.state = state; }
  count(key, windowMs, now) {
    this.state[key] = (this.state[key] ?? []).filter((t) => now - t < windowMs);
    return this.state[key].length;
  }
  hit(key, now) { (this.state[key] ??= []).push(now); }
  /** Records the attempt and says whether it is within `max` per window. */
  allow(key, max, windowMs, now) {
    const ok = this.count(key, windowMs, now) < max;
    if (ok) this.hit(key, now);
    return ok;
  }
}

/**
 * Decides what to do with a pledge.
 * @param {{deviceId:string, appealId:string, amountSen:number, ladder:number[], secondsOnPage:number, now:number}} ctx
 * @param {RateLimiter} limiter
 * @returns {{action:'allow'|'review'|'block', reasons:string[]}}
 */
export function assessPledge(ctx, limiter) {
  const block = [], review = [];
  if (!Number.isInteger(ctx.amountSen) || ctx.amountSen <= 0) block.push('The amount is not valid.');
  if (!limiter.allow(`pledge:device:${ctx.deviceId}`, LIMITS.pledgesPerDevicePer10Min, 10 * MIN, ctx.now)) block.push('Too many attempts from this device. Try again in a few minutes.');
  if (!limiter.allow(`pledge:appeal:${ctx.appealId}`, LIMITS.pledgesPerAppealPerDay, DAY, ctx.now)) block.push('This link has been used too many times today.');
  if (limiter.count(`fail:device:${ctx.deviceId}`, HOUR, ctx.now) >= LIMITS.failedPaymentsPerDevicePerHour) block.push('Too many failed payments from this device.');
  if (ctx.amountSen > LIMITS.reviewAboveSen) review.push('Unusually large amount.');
  if (ctx.secondsOnPage < LIMITS.minSecondsOnPage) review.push('Submitted within a second of opening the page.');
  if (ctx.ladder && Math.max(...ctx.ladder) > 0 && ctx.amountSen > 20 * Math.max(...ctx.ladder)) review.push('Amount is far above anything suggested to this donor.');
  if (block.length) return { action: 'block', reasons: block };
  return review.length ? { action: 'review', reasons: review } : { action: 'allow', reasons: [] };
}

export function recordFailedPayment(deviceId, limiter, now) { limiter.hit(`fail:device:${deviceId}`, now); }

/**
 * A donor who went back from the checkout to change the amount gets that try on the link back.
 * The count per device stays, so a script cannot open and close checkouts without end.
 */
export function releasePledge(appealId, limiter) { limiter.state[`pledge:appeal:${appealId}`]?.pop(); }

/** One appeal per donor per 30 days, and a ceiling on how many links one fundraiser can create per hour. */
export function assessAppeal({ donorId, fundraiserId, now }, limiter) {
  if (limiter.count(`appeal:donor:${donorId}`, 30 * DAY, now) >= LIMITS.appealsPerDonorPer30Days) {
    return { action: 'block', reasons: ['This donor was already asked in the last 30 days.'] };
  }
  if (!limiter.allow(`appeal:fundraiser:${fundraiserId}`, LIMITS.appealsPerFundraiserPerHour, HOUR, now)) {
    return { action: 'block', reasons: ['Too many appeals created in the last hour.'] };
  }
  limiter.hit(`appeal:donor:${donorId}`, now);
  return { action: 'allow', reasons: [] };
}

/** A link taken back before it was sent frees the donor's place in the 30 days. The fundraiser's count per hour stays. */
export function releaseAppeal(donorId, limiter) { limiter.state[`appeal:donor:${donorId}`]?.pop(); }

/** Finds donors that look like the same person entered twice (same normalised name and same gift history). */
export function findDuplicateDonors(donors) {
  const seen = new Map(), dupes = [];
  for (const d of donors) {
    const key = String(d.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + d.gifts.map((g) => `${g.month}:${g.amount}`).sort().join(',');
    if (seen.has(key)) dupes.push([seen.get(key), d.id]); else seen.set(key, d.id);
  }
  return dupes;
}
