// Hand-written rules. None of these is a model, and the interface says so wherever they are shown.
// Money is in sen (1 ringgit = 100 sen) so sums never pick up rounding errors.
import { scoreDonor, ruleScore, blendScores } from './model.js';

/**
 * Published prices, read from each provider's own pricing page on 2026-12-21. Check them before going live.
 * pct is a share of the amount, flat is in sen.
 */
export const FEE_PRESETS = {
  billplz_basic: {
    label: 'Billplz (free plan)', source: 'https://www.billplz.com/pricing',
    rails: { duitnow_qr: { pct: 0.015, flat: 0 }, fpx: { pct: 0, flat: 125 }, card: { pct: 0.018, flat: 0 } },
  },
  hitpay: {
    label: 'HitPay', source: 'https://www.hitpayapp.com/my/pricing',
    rails: { duitnow_qr: { pct: 0.012, flat: 0 }, fpx: { pct: 0, flat: 250 }, card: { pct: 0.012, flat: 100 } },
  },
};
export const RAIL_NAMES = { duitnow_qr: 'DuitNow QR', fpx: 'FPX online banking', card: 'Card' };
export const RAIL_SHORT = { duitnow_qr: 'DuitNow QR', fpx: 'FPX', card: 'Card' };

/** What an ask costs to send, in sen. WhatsApp figure: Meta marketing template rate for Malaysia as reported by a reseller, unverified. */
export const CHANNELS = {
  email: { label: 'Email', short: 'email', costSen: 0 },
  whatsapp: { label: 'WhatsApp (paid template)', short: 'WhatsApp', costSen: 35 },
};

export const TOO_RECENT_MONTHS = 3;
/** The same pause counted in days, used when the gift log gives the day of each gift. */
export const TOO_RECENT_DAYS = 90;
/** Donors silent for longer than this are listed apart and not asked: the model was tested on last gifts 4 to 27 months old. */
export const LONG_LAPSED_MONTHS = 36;
export const MIN_ASK_SEN = 1000;

/** Whole days between two 'YYYY-MM-DD' dates, or NaN if either cannot be read. */
export function daysBetween(fromIso, toIso) {
  const read = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t ?? '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  return Math.round((read(toIso) - read(fromIso)) / 86_400_000);
}

export function feeFor(amountSen, rail) {
  return Math.round(amountSen * rail.pct) + rail.flat;
}

/** Cheapest rail for an amount. Ties go to DuitNow QR. */
export function chooseRail(amountSen, preset = FEE_PRESETS.billplz_basic) {
  const options = Object.entries(preset.rails).map(([id, rail]) => ({ id, name: RAIL_NAMES[id], feeSen: feeFor(amountSen, rail) }));
  options.sort((a, b) => a.feeSen - b.feeSen || (a.id === 'duitnow_qr' ? -1 : 1));
  const best = options[0];
  return { ...best, feeShare: amountSen > 0 ? best.feeSen / amountSen : 0, options };
}

/** The optional amount a donor can add for the platform's running costs. A fixed figure, not a prediction. */
export const TIP_SEN = 200;

/**
 * What one charge divides into before it is paid: the donor is charged the gift plus any tip in one payment, on the
 * cheapest rail for that total, and the provider's fee is shared between the two in proportion.
 * Ledger.split() does the same sum afterwards from the fee the provider actually reported.
 */
export function splitCharge(giftSen, tipSen = 0, preset = FEE_PRESETS.billplz_basic) {
  const chargedSen = giftSen + tipSen;
  const rail = chooseRail(chargedSen, preset);
  const tipFee = chargedSen > 0 ? Math.round((rail.feeSen * tipSen) / chargedSen) : 0;
  return { chargedSen, rail, feeSen: rail.feeSen, giftNetSen: giftSen - (rail.feeSen - tipFee), tipNetSen: tipSen - tipFee };
}

/** Smallest whole-ringgit gift that still leaves `needSen` for the bill after the cheapest rail's fee. */
export function giftToCover(needSen, preset = FEE_PRESETS.billplz_basic, tipSen = 0) {
  let sen = Math.max(MIN_ASK_SEN, Math.ceil(needSen / 100) * 100);
  for (let tries = 0; tries < 500 && splitCharge(sen, tipSen, preset).giftNetSen < needSen; tries++) sen += 100;
  return sen;
}

/**
 * The amounts to offer for one bill: the donor's own, but none above what the bill still needs. Where one was above it,
 * the last amount becomes the gift that covers the rest of the bill after the provider's fee. A fixed rule, not a model.
 * @returns {{ladder:number[], coverSen:number, fitted:boolean}} `fitted` is true when an amount was lowered
 */
export function fitLadder(ladder, needSen, preset = FEE_PRESETS.billplz_basic) {
  if (!(needSen > 0)) return { ladder: [...ladder], coverSen: 0, fitted: false };
  const coverSen = giftToCover(needSen, preset), under = ladder.filter((a) => a < coverSen);
  const fitted = under.length < ladder.length && ladder.some((a) => a > coverSen);
  return { ladder: under.length < ladder.length ? [...under, coverSen] : [...ladder], coverSen, fitted };
}

function niceSen(sen) {
  const rm = sen / 100;
  const step = rm < 50 ? 5 : rm < 200 ? 10 : 50;
  return Math.max(MIN_ASK_SEN, Math.round(rm / step) * step * 100);
}

/**
 * Three suggested amounts built around the donor's last gift.
 * Why the last gift: among holdout donors who gave, the median gift equalled their previous one.
 * Why not higher: Karlan and List (2007) randomised the suggested amount and found no significant effect.
 */
export function askLadder(lastGiftSen) {
  const anchor = niceSen(Number.isFinite(lastGiftSen) && lastGiftSen > 0 ? Math.min(lastGiftSen, 500000) : MIN_ASK_SEN);
  const out = [anchor];
  for (const mult of [1.25, 1.5, 2, 3]) {
    const next = niceSen(anchor * mult);
    if (next > out[out.length - 1]) out.push(next);
    if (out.length === 3) break;
  }
  return out;
}

/**
 * Decides who to ask.
 *
 * @param {object} model   parsed model.json, or null when it could not be loaded
 * @param {{id:string, gifts:{month:number, amount:number, date?:string}[], optedOut?:boolean, consent?:boolean|null}[]} donors
 *   amounts in ringgit; date is 'YYYY-MM-DD' when the log gives the day
 * @param {{todayMonth:number, today?:string, typicalGift:number, costPerAskSen:number, budget:number, preset?:object,
 *   mode?:'blend'|'model'|'rule', responseRate?:number, responseAsks?:number, anywayShare?:number, already?:Set<string>}} opts
 *   mode: 'blend' (default) ranks by the model's estimate and the largest past gift together; 'model' by the model's
 *   estimate after fees and message cost; 'rule' by the largest past gift alone. Without a model the mode is 'rule'.
 *   The hand rule's order never uses the model: equal largest gifts go to the more recent giver, then to the id, so the
 *   rule gives the same order with the model loaded and without it. Pass no model to get the hand rule with nothing
 *   from the model at all; that is what the page sets its list against.
 *   Whenever the model is loaded, in every mode, a donor whose expected gift does not cover the message is skipped.
 *   responseRate: the share of past donors who give when asked, for this group and this channel (0.02 = 2 in 100).
 *   responseAsks: how many asks that share rests on, when known. With it, zero is an answer ("nobody gave") and not "no figure".
 *   The model's chances are rescaled so that their average over the people who can be asked equals it. Leave it out to
 *   keep the level the model learned from the test data. Rescaling does not change the order of donors, only who is
 *   worth a paid message.
 *   anywayShare: the share of such donors who give in a month with no ask, where the group has said so (0.008 = 0.8 in
 *   100). With it, a paid message goes only to a donor for whom what the ask adds, the gift less that share of it, is
 *   expected to cover the message. It changes nothing on a free channel.
 *   already: the ids of donors who have a link that is still current. Each of them uses one of the `budget` places,
 *   also after they answered, so nobody moves up when somebody gives. Their rows carry `already`, and come after the
 *   people who can still be given a link.
 *
 * Who may be asked is settled before anything is compared. A donor who cannot be asked (no consent, opted out, gave too
 * recently, silent for too long) therefore changes nothing for anybody else: adding such a donor to the file moves no
 * one's place and no one's figures.
 * @returns {object[]} one row per donor, best first
 */
export function planAsks(model, donors, opts) {
  const preset = opts.preset ?? FEE_PRESETS.billplz_basic;
  const mode = !model || opts.mode === 'rule' ? 'rule' : opts.mode === 'model' ? 'model' : 'blend';
  const rows = donors.map((donor) => {
    const past = donor.gifts.filter((g) => Number.isFinite(g.month) && g.amount > 0 && g.month <= opts.todayMonth);
    const base = { id: donor.id, name: donor.name, ...(opts.already?.has(donor.id) ? { already: true } : {}) };
    if (!past.length) return { ...base, decision: 'no_history', reason: 'No past gift on record.', settled: true };
    // The newest gift. Of two on one day it is the larger one, as in the model's inputs, in whatever order the file lists them.
    const day = (g) => String(g.date ?? '');
    const newest = past.reduce((a, g) => ((g.month - a.month || (day(g) > day(a) ? 1 : day(g) < day(a) ? -1 : g.amount - a.amount)) > 0 ? g : a));
    const lastAgo = opts.todayMonth - newest.month;
    const days = opts.today && newest.date ? daysBetween(newest.date, opts.today) : NaN;
    Object.assign(base, { recency: lastAgo, lastMonth: newest.month, lastGiftSen: Math.round(newest.amount * 100), largestGiftSen: Math.round(past.reduce((m, g) => Math.max(m, g.amount), 0) * 100),
      // Everything on file up to today. The model reads only what came before this month.
      nGifts: past.length, totalSen: Math.round(past.reduce((t, g) => t + g.amount, 0) * 100), firstMonth: past.reduce((m, g) => Math.min(m, g.month), Infinity),
      daysAgo: Number.isFinite(days) ? days : null });
    // People who must not be asked, whatever their score.
    if (donor.optedOut) return { ...base, decision: 'opted_out', reason: 'Asked not to be contacted again.', settled: true };
    if (donor.consent === false) return { ...base, decision: 'no_consent', reason: 'The gift log says this donor has not agreed to be contacted.', settled: true };
    if (donor.consent === null && donor.heldBy) return { ...base, decision: 'no_consent', reason: `Line ${donor.heldBy} of the file is about this donor and could not be read, so a no may be lost in it. Correct that line and load the file again.`, settled: true };
    if (donor.consent === null) return { ...base, decision: 'no_consent', reason: 'Nothing on file says this donor has agreed to be contacted. Ask only after they say yes.', settled: true };
    const tooRecent = Number.isFinite(days) ? days < TOO_RECENT_DAYS : lastAgo < TOO_RECENT_MONTHS;
    const rule = ruleScore(donor.gifts, opts.todayMonth);
    if (rule === null) return { ...base, decision: 'too_recent', reason: `Gave ${base.daysAgo === 0 ? 'today' : 'this month'}, for the first time. Thank them instead.`, settled: true }; // the only gifts are from this month
    const s = model ? scoreDonor(model, donor.gifts, opts.todayMonth, opts.typicalGift) : null;
    const ladder = askLadder(base.lastGiftSen);
    const row = { ...base, ladder, rail: chooseRail(ladder[0], preset), ruleScore: rule, tooRecent };
    if (s) Object.assign(row, { modelChance: s.chance, sizeSen: s.size * 100, features: s.features, outsideTestedRange: s.outsideTestedRange, aboveTestedAmounts: s.aboveTestedAmounts, amountCapSen: Math.round(s.amountCap * 100) });
    return row;
  });

  const unsettled = rows.filter((r) => !r.settled);
  const open = unsettled.filter((r) => !r.tooRecent && !(r.recency > LONG_LAPSED_MONTHS)), resting = unsettled.filter((r) => r.tooRecent || r.recency > LONG_LAPSED_MONTHS);
  const scored = open.filter((r) => r.modelChance !== undefined);
  const meanChance = scored.length ? scored.reduce((t, r) => t + r.modelChance, 0) / scored.length : 0;
  // The group's own level, where they gave one. A figure that rests on a known number of asks is pulled towards the
  // model's level by half a gift, as in `responseLevel`: "0 gifts of 100 asks" lowers every chance and makes none of them zero.
  const typed = Number.isFinite(opts.responseRate) && opts.responseRate >= 0 ? Math.min(1, opts.responseRate) : null;
  const sample = opts.responseAsks > 0 ? opts.responseAsks : 0;
  const level = typed === null || !(meanChance > 0) || !(typed > 0 || sample > 0) ? null
    : sample ? (typed * sample + LEVEL_PRIOR_GIFTS) / (sample + LEVEL_PRIOR_GIFTS / meanChance) : typed;
  const scale = level === null ? 1 : level / meanChance;
  const anyway = opts.costPerAskSen > 0 && Number.isFinite(opts.anywayShare) && opts.anywayShare > 0 ? Math.min(1, opts.anywayShare) : 0;
  for (const row of unsettled) {
    if (row.modelChance === undefined) continue;
    row.chance = Math.min(1, row.modelChance * scale);
    row.expectedSen = row.chance * row.sizeSen;
    row.netSen = row.expectedSen * (1 - row.rail.feeShare) - opts.costPerAskSen;
    // What the ask itself is expected to add: the gift, less the part of it that would have come with no ask, less the message.
    if (anyway) row.addedNetSen = Math.max(0, row.chance - anyway) * row.sizeSen * (1 - row.rail.feeShare) - opts.costPerAskSen;
  }

  const taken = rows.filter((r) => r.already).length, places = Math.max(0, opts.budget - taken);
  let asked = 0;
  const byId = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
  // The hand rule's own order: largest past gift, then the more recent giver, then the id. Nothing in it is the model's.
  const byRule = (a, b) => b.ruleScore - a.ruleScore || b.lastMonth - a.lastMonth || byId(a, b);
  const blended = mode === 'blend' ? blendScores(open.map((r) => r.expectedSen), open.map((r) => r.ruleScore), model.blend_weight ?? 0.5) : null;
  const ranked = open.map((r, i) => ({ ...r, rank: mode === 'blend' ? blended[i] : mode === 'model' ? r.netSen : r.ruleScore }))
    // Ties under the model's rankings go to the larger expected gift, then to the id. Either way the same donors give
    // the same list in any file order.
    .sort(mode === 'rule' ? byRule : (a, b) => b.rank - a.rank || (b.netSen ?? 0) - (a.netSen ?? 0) || byId(a, b));
  for (const row of resting) {
    if (row.tooRecent) {
      row.decision = 'too_recent';
      row.reason = row.daysAgo !== null ? `Gave ${row.daysAgo === 0 ? 'today' : row.daysAgo === 1 ? 'yesterday' : row.daysAgo + ' days ago'}. Nobody is asked again within ${TOO_RECENT_DAYS} days of a gift. Thank them instead.`
        : `Gave within the last ${TOO_RECENT_MONTHS} months. Thank them instead.`;
    } else {
      row.decision = 'long_lapsed';
      row.reason = `Last gave more than ${LONG_LAPSED_MONTHS / 12} years ago. The model was tested on last gifts 4 to 27 months old, so it has nothing to say about this donor.`;
    }
  }
  for (const row of ranked) {
    if (row.netSen !== undefined && row.netSen <= 0) {
      row.decision = 'not_worth_it';
      row.reason = 'The expected gift after fees is below what this message costs to send.';
    } else if (row.addedNetSen !== undefined && row.addedNetSen <= 0) {
      row.decision = 'not_worth_it'; row.addsTooLittle = true;
      row.reason = 'Some donors like this one give with no ask, by the figure you entered. What a paid message is expected to add on top of that is below what it costs to send.';
    } else if (row.already) {
      row.decision = 'ask';
      row.reason = 'A link was made for this person. They keep their place until it runs out or is taken back.';
    } else if (asked >= places) {
      row.decision = 'over_budget';
      row.reason = taken && !places ? 'Worth asking, but every place you set for this month is taken by somebody who has a link.' : 'Worth asking, but beyond the number of people you set for this month.';
    } else {
      row.decision = 'ask';
      row.reason = mode === 'blend' ? 'High on the model\'s estimate and on largest past gift together.'
        : mode === 'model' ? 'Expected gift after fees is above the cost of asking.' : 'Ranked by largest past gift (hand rule).';
      asked += 1;
    }
  }
  // People to ask come first, then the rest grouped by reason. Within a group the best stay on top.
  const group = { ask: 0, over_budget: 1, not_worth_it: 2, long_lapsed: 3, too_recent: 4, opted_out: 5, no_consent: 6, no_history: 7 };
  return [...ranked, ...resting.sort(byRule), ...rows.filter((r) => r.settled)]
    .map((r, i) => ({ ...r, mode, hasModel: !!model, order: i, responseScale: scale, meanModelChance: meanChance, levelUsed: level }))
    .sort((x, y) => group[x.decision] - group[y.decision] || (x.decision === 'ask' ? !!x.already - !!y.already : 0) || x.order - y.order);
}

/** Below this many asks with a known outcome the ranking check stays silent. Chosen in the notebook (section 8). */
export const RANKING_MIN_ASKS = 10000;

/**
 * 1 for the k highest scores and 0 for the rest. Scores tied at the cut-off share the places that are left, which is
 * what breaking ties at random gives on average. Mirrors top_weights() in the notebook.
 */
export function topWeights(scores, k) {
  const cut = [...scores].sort((a, b) => b - a)[k - 1];
  let above = 0, tied = 0;
  for (const v of scores) { if (v > cut) above += 1; else if (v === cut) tied += 1; }
  const part = (k - above) / tied;
  return scores.map((v) => (v > cut ? 1 : v === cut ? part : 0));
}

/**
 * Compares the ranking in use with the hand rule's on a group's own past asks.
 * Each outcome: { modelScore, ruleScore, gift } where modelScore is the score the list was ordered by when the ask
 * was made, ruleScore the hand rule's score, and gift what the ask brought in (0 if nothing).
 *
 * Takes the top `share` of the asks under each ranking and looks at the difference in money per ask, with a 95%
 * interval (paired difference, normal approximation). An ask picked by both rankings cancels out, so only the asks
 * on which the two disagree move the result.
 *
 * Verdicts: not_enough_data below `minAsks`; then model_ahead, rule_ahead or no_clear_difference.
 * The notebook measures how often each verdict comes up at different numbers of asks (section 8); that is where
 * the default for minAsks comes from. Mirrors ranking_check() in the notebook.
 */
export function modelBeatsRule(outcomes, { share = 0.2, minAsks = RANKING_MIN_ASKS } = {}) {
  const n = outcomes.length;
  if (n < minAsks || n === 0) return { verdict: 'not_enough_data', asks: n, needed: minAsks };
  const k = Math.max(1, Math.floor(n * share));
  const byModel = topWeights(outcomes.map((o) => o.modelScore), k), byRule = topWeights(outcomes.map((o) => o.ruleScore), k);
  let sum = 0, sumSq = 0, model = 0, rule = 0;
  outcomes.forEach((o, i) => {
    const d = o.gift * (byModel[i] - byRule[i]);
    sum += d; sumSq += d * d; model += o.gift * byModel[i]; rule += o.gift * byRule[i];
  });
  const mean = sum / n;
  const half = (1.96 * Math.sqrt(Math.max(0, sumSq / n - mean * mean)) * Math.sqrt(n)) / k;
  const diff = sum / k, lo = diff - half, hi = diff + half;
  return { verdict: lo > 0 ? 'model_ahead' : hi < 0 ? 'rule_ahead' : 'no_clear_difference', asks: n, diff, lo, hi, model: model / k, rule: rule / k };
}

/**
 * The cost table of the write-up, as one sum. Of `asked` people a share open the link and a share of those pay, each
 * giving `giftSen` on average. The provider keeps `feeShare` of the gifts, `refundShare` is given back, and each message
 * costs `costPerAskSen`. `naturalShare` is the part of the people asked who would have given that month without being
 * asked: only what comes on top of them is money the ask brought in (`extraNetSen`). Where fewer give than that share,
 * all of the giving counts as giving that would have happened anyway, and the ask brought in only its own cost.
 * The notebook works out the same cases (section 12), and a test holds the two to within one sen.
 */
export function scenario({ asked, openShare, payShare, giftSen, feeShare = 0.015, refundShare = 0.005, costPerAskSen = 0, naturalShare = 0 }) {
  const response = openShare * payShare, gifts = asked * response, grossSen = gifts * giftSen, keep = 1 - feeShare - refundShare, messagesSen = asked * costPerAskSen;
  return { response, gifts, grossSen, feesSen: grossSen * feeShare, refundsSen: grossSen * refundShare, messagesSen, netSen: grossSen * keep - messagesSen,
    extraNetSen: asked * Math.max(0, response - naturalShare) * giftSen * keep - messagesSen, breakEvenResponse: giftSen > 0 ? costPerAskSen / (giftSen * keep) : null };
}

/**
 * What a list of asks adds to what would have come anyway. `anywayShare` is the share of such donors who give in the
 * same month with no ask at all. Nobody knows it for a group until some of its donors were left unasked on purpose, so
 * it is a figure the person types and never a default. A person's chance of an extra gift is their chance less that
 * share, and never below zero: where fewer answer than give anyway, the ask added nothing and still cost its message.
 * `scale` moves every chance, for the low end of a scenario range. For people who are all alike this is `scenario`
 * above with no refunds, and a test holds the two together. `breakEvenShare` is the extra answer rate at which the
 * average ask on the list pays for its own message.
 */
export function causedByAsks(rows, { anywayShare = 0, costPerAskSen = 0, scale = 1 } = {}) {
  let expectedSen = 0, extraSen = 0, extraKeptSen = 0, keptPerGiftSen = 0;
  for (const r of rows) {
    const chance = Math.min(1, r.chance * scale), keep = 1 - (r.rail?.feeShare ?? 0), extra = Math.max(0, chance - anywayShare) * r.sizeSen;
    expectedSen += chance * r.sizeSen; extraSen += extra; extraKeptSen += extra * keep; keptPerGiftSen += r.sizeSen * keep;
  }
  const sendSen = rows.length * costPerAskSen;
  return { expectedSen, anywaySen: expectedSen - extraSen, extraSen, sendSen, netSen: extraKeptSen - sendSen,
    breakEvenShare: costPerAskSen > 0 && keptPerGiftSen > 0 ? (costPerAskSen * rows.length) / keptPerGiftSen : 0 };
}

/** A 95% Wilson interval for `gifts` out of `n`. */
function wilson(gifts, n) {
  const z = 1.96, p = gifts / n, denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/**
 * Reads what a fundraiser typed about their own results: gifts per 100 asks and, if they know it, how many asks that
 * rests on. Three things are kept apart: nothing typed (`none`), something that cannot be a figure (`invalid`), and an
 * answer (`ok`), which may be zero. Zero with no number of asks is read as "0 gifts of 100 asks": the cautious reading,
 * and said on the page. What the plan then uses is in `planAsks` (opts.responseRate, opts.responseAsks).
 * @param {string|number|null} rawRate  gifts per 100 asks
 * @param {string|number|null} rawAsks  how many asks, optional
 */
export function ownResponse(rawRate, rawAsks) {
  const text = (v) => (v === null || v === undefined ? '' : String(v).trim()), r = text(rawRate), a = text(rawAsks);
  if (r === '' && a === '') return { state: 'none' };
  if (r === '') return { state: 'invalid', problem: 'Gifts per 100 asks is empty. Fill it in, or clear the number of asks too.' };
  const per100 = Number(r);
  if (!Number.isFinite(per100) || per100 < 0 || per100 > 100) return { state: 'invalid', problem: `Gifts per 100 asks: enter a number from 0 to 100. “${r}” cannot be used.` };
  let asks = null;
  if (a !== '') {
    asks = Number(a);
    if (!Number.isInteger(asks) || asks < 1 || asks > 10_000_000) return { state: 'invalid', problem: `Number of asks: enter a whole number from 1 to 10,000,000. “${a}” cannot be used.` };
  }
  const assumedAsks = asks === null && per100 === 0, n = asks ?? (assumedAsks ? LEVEL_MIN_ASKS : null);
  const gifts = n === null ? null : (per100 / 100) * n;
  return { state: 'ok', per100, asks: n, assumedAsks, gifts, ...(n === null ? { lo: null, hi: null } : wilson(gifts, n)) };
}

/** A group's own response level is offered as a setting once this many asks have an outcome. */
export const LEVEL_MIN_ASKS = 100;
/** Strength of the pull towards the test-data level, in gifts. Chosen in the notebook (section 8). */
export const LEVEL_PRIOR_GIFTS = 0.5;

/**
 * How a group's own results compare with what the model expected, as a level.
 * Each outcome: { modelChance, gave } for one ask. Returns the observed share who gave with a 95% Wilson interval,
 * `ratio` (gifts received divided by gifts the model expected) and `smoothed`, the same ratio pulled towards 1 while
 * there are few gifts: (gifts + prior) / (expected + prior). A smoothed ratio of 0.4 means these donors respond at
 * about four tenths of the level in the test data.
 */
export function responseLevel(outcomes) {
  const n = outcomes.length, gifts = outcomes.filter((o) => o.gave).length;
  const expected = outcomes.reduce((t, o) => t + (o.modelChance ?? 0), 0);
  const base = { asks: n, gifts, expected, minAsks: LEVEL_MIN_ASKS, smoothed: (gifts + LEVEL_PRIOR_GIFTS) / (expected + LEVEL_PRIOR_GIFTS) };
  if (!n) return { ...base, rate: null, lo: null, hi: null, ratio: null };
  return { ...base, rate: gifts / n, ...wilson(gifts, n), ratio: expected > 0 ? gifts / expected : null };
}

/**
 * Shares a month's asks among the open bills. Each donor, best first, goes to the bill whose asks so far are expected
 * to cover the smallest part of what it still needs. So every bill gets an ask before any bill gets a second one,
 * and over a month the expected money is in proportion to each bill's need. A fixed rule, not a model.
 * @param {{id:string, expectedSen?:number, ladder:number[]}[]} asked  in the order they will be asked
 * @param {{id:string, leftSen:number}[]} open  verified bills that still need money
 * @param {Record<string, number>} [alreadySen]  what the asks each bill already has are expected to bring
 * @returns {[object, object][]} pairs of donor and bill
 */
export function shareAsks(asked, open, alreadySen = {}) {
  const bills = open.filter((b) => b.leftSen > 0);
  if (!bills.length) return [];
  const got = new Map(bills.map((b) => [b.id, Math.max(0, alreadySen[b.id] ?? 0)]));
  const part = (b) => got.get(b.id) / b.leftSen;
  return asked.map((r) => {
    const bill = bills.reduce((best, b) => (part(b) < part(best) || (part(b) === part(best) && b.leftSen > best.leftSen) ? b : best));
    got.set(bill.id, got.get(bill.id) + Math.max(1, r.expectedSen ?? r.ladder[0] * 0.05));
    return [r, bill];
  });
}
