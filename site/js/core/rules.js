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
  email: { label: 'Email', costSen: 0 },
  whatsapp: { label: 'WhatsApp (paid template)', costSen: 35 },
};

export const TOO_RECENT_MONTHS = 3;
export const MIN_ASK_SEN = 1000;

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

/** Smallest whole-ringgit gift that still leaves `needSen` for the bill after the cheapest rail's fee. */
export function giftToCover(needSen, preset = FEE_PRESETS.billplz_basic) {
  let sen = Math.max(MIN_ASK_SEN, Math.ceil(needSen / 100) * 100);
  for (let tries = 0; tries < 500 && sen - chooseRail(sen, preset).feeSen < needSen; tries++) sen += 100;
  return sen;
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
 * @param {object} model   parsed model.json, or null to use the hand rule
 * @param {{id:string, gifts:{month:number, amount:number}[]}[]} donors  amounts in ringgit
 * @param {{todayMonth:number, typicalGift:number, costPerAskSen:number, budget:number, preset?:object,
 *   mode?:'blend'|'model'|'rule', responseRate?:number}} opts
 *   mode: 'blend' (default) ranks by the model's estimate and the largest past gift together; 'model' by the model's
 *   estimate after fees and message cost; 'rule' by the largest past gift alone. Without a model the mode is 'rule'.
 *   In every mode with a model, a donor whose expected gift does not cover the message is skipped.
 *   responseRate: the share of past donors who give when asked, for this group and this channel (0.02 = 2 in 100).
 *   The model's chances are rescaled so that their average over the file equals it. Leave it out to keep the level
 *   the model learned from the test data. Rescaling does not change the order of donors, only who is worth a paid message.
 * @returns {object[]} one row per donor, best first
 */
export function planAsks(model, donors, opts) {
  const preset = opts.preset ?? FEE_PRESETS.billplz_basic;
  const mode = !model || opts.mode === 'rule' ? 'rule' : opts.mode === 'model' ? 'model' : 'blend';
  const rows = donors.map((donor) => {
    const past = donor.gifts.filter((g) => Number.isFinite(g.month) && g.amount > 0 && g.month <= opts.todayMonth);
    const lastAgo = past.length ? opts.todayMonth - Math.max(...past.map((g) => g.month)) : null;
    const rule = ruleScore(donor.gifts, opts.todayMonth);
    if (rule === null) {
      // The model only looks at gifts from before this month. A donor whose only gift is from this month has just given.
      return lastAgo === null
        ? { id: donor.id, name: donor.name, decision: 'no_history', reason: 'No past gift on record.', settled: true }
        : { id: donor.id, name: donor.name, decision: 'too_recent', reason: 'Gave this month. Thank them instead.', recency: lastAgo, settled: true };
    }
    const s = model ? scoreDonor(model, donor.gifts, opts.todayMonth, opts.typicalGift) : null;
    const lastGift = s ? s.features.last : donor.gifts.filter((g) => g.month < opts.todayMonth).sort((a, b) => a.month - b.month).pop().amount;
    const ladder = askLadder(Math.round(lastGift * 100));
    const row = { id: donor.id, name: donor.name, ladder, rail: chooseRail(ladder[0], preset), ruleScore: rule, recency: lastAgo, lastGiftSen: Math.round(lastGift * 100) };
    if (s) Object.assign(row, { modelChance: s.chance, sizeSen: s.size * 100, features: s.features, outsideTestedRange: s.outsideTestedRange });
    return row;
  });

  const scored = rows.filter((r) => r.modelChance !== undefined);
  const meanChance = scored.length ? scored.reduce((t, r) => t + r.modelChance, 0) / scored.length : 0;
  const scale = opts.responseRate > 0 && meanChance > 0 ? opts.responseRate / meanChance : 1;
  for (const row of scored) {
    row.chance = Math.min(1, row.modelChance * scale);
    row.expectedSen = row.chance * row.sizeSen;
    row.netSen = row.expectedSen * (1 - row.rail.feeShare) - opts.costPerAskSen;
  }

  let asked = 0;
  const open = rows.filter((r) => !r.settled);
  const blended = mode === 'blend' ? blendScores(open.map((r) => r.expectedSen), open.map((r) => r.ruleScore), model.blend_weight ?? 0.5) : null;
  const ranked = open.map((r, i) => ({ ...r, rank: mode === 'blend' ? blended[i] : mode === 'model' ? r.netSen : r.ruleScore }))
    .sort((a, b) => b.rank - a.rank || (b.netSen ?? 0) - (a.netSen ?? 0));
  for (const row of ranked) {
    if (row.recency < TOO_RECENT_MONTHS) {
      row.decision = 'too_recent';
      row.reason = `Gave within the last ${TOO_RECENT_MONTHS} months. Thank them instead.`;
    } else if (mode !== 'rule' && row.netSen <= 0) {
      row.decision = 'not_worth_it';
      row.reason = 'The expected gift after fees is below what this message costs to send.';
    } else if (asked >= opts.budget) {
      row.decision = 'over_budget';
      row.reason = 'Worth asking, but outside this month\'s number of asks.';
    } else {
      row.decision = 'ask';
      row.reason = mode === 'blend' ? 'High on the model\'s estimate and on largest past gift together.'
        : mode === 'model' ? 'Expected gift after fees is above the cost of asking.' : 'Ranked by largest past gift (hand rule).';
      asked += 1;
    }
  }
  // People to ask come first, then the rest grouped by reason. Within a group the best stay on top.
  const group = { ask: 0, over_budget: 1, not_worth_it: 2, too_recent: 3, no_history: 4 };
  return [...ranked, ...rows.filter((r) => r.settled)]
    .map((r, i) => ({ ...r, mode, order: i, responseScale: scale, meanModelChance: meanChance }))
    .sort((x, y) => group[x.decision] - group[y.decision] || x.order - y.order);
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
  const z = 1.96, p = gifts / n, denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { ...base, rate: p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half), ratio: expected > 0 ? gifts / expected : null };
}
