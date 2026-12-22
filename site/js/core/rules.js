// Hand-written rules. None of these is a model, and the interface says so wherever they are shown.
// Money is in sen (1 ringgit = 100 sen) so sums never pick up rounding errors.
import { scoreDonor, ruleScore } from './model.js';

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
 * @param {{todayMonth:number, typicalGift:number, costPerAskSen:number, budget:number, preset?:object, mode?:'model'|'rule'}} opts
 * @returns {object[]} one row per donor, best first
 */
export function planAsks(model, donors, opts) {
  const preset = opts.preset ?? FEE_PRESETS.billplz_basic;
  const mode = model && opts.mode !== 'rule' ? 'model' : 'rule';
  const rows = donors.map((donor) => {
    const s = model ? scoreDonor(model, donor.gifts, opts.todayMonth, opts.typicalGift) : null;
    const rule = ruleScore(donor.gifts, opts.todayMonth);
    if (rule === null) return { id: donor.id, name: donor.name, decision: 'no_history', reason: 'No past gift on record.', rank: -Infinity };
    const lastGift = s ? s.features.last : donor.gifts.filter((g) => g.month < opts.todayMonth).sort((a, b) => a.month - b.month).pop().amount;
    const ladder = askLadder(Math.round(lastGift * 100));
    const rail = chooseRail(ladder[0], preset);
    const row = { id: donor.id, name: donor.name, ladder, rail, ruleScore: rule };
    if (s) {
      const expectedSen = s.expected * 100;
      Object.assign(row, {
        chance: s.chance, sizeSen: s.size * 100, expectedSen,
        netSen: expectedSen * (1 - rail.feeShare) - opts.costPerAskSen,
        recency: s.features.recency_m, features: s.features, outsideTestedRange: s.outsideTestedRange,
      });
    }
    row.rank = mode === 'model' ? row.netSen : rule;
    return row;
  });

  let asked = 0;
  const ranked = rows.filter((r) => r.decision !== 'no_history').sort((a, b) => b.rank - a.rank);
  for (const row of ranked) {
    if (row.recency !== undefined && row.recency < TOO_RECENT_MONTHS) {
      row.decision = 'too_recent';
      row.reason = `Gave within the last ${TOO_RECENT_MONTHS} months. Thank them instead.`;
    } else if (mode === 'model' && row.netSen <= 0) {
      row.decision = 'not_worth_it';
      row.reason = 'The expected gift after fees is below what this message costs to send.';
    } else if (asked >= opts.budget) {
      row.decision = 'over_budget';
      row.reason = 'Worth asking, but outside this month\'s number of asks.';
    } else {
      row.decision = 'ask';
      row.reason = mode === 'model' ? 'Expected gift after fees is above the cost of asking.' : 'Ranked by largest past gift (hand rule).';
      asked += 1;
    }
  }
  // People to ask come first, then the rest grouped by reason. Within a group the best stay on top.
  const group = { ask: 0, over_budget: 1, not_worth_it: 2, too_recent: 3, no_history: 4 };
  return [...ranked, ...rows.filter((r) => r.decision === 'no_history')]
    .map((r, i) => ({ ...r, mode, order: i }))
    .sort((x, y) => group[x.decision] - group[y.decision] || x.order - y.order);
}

/**
 * Compares the model with the hand rule on a group's own past asks.
 * Each outcome: { modelScore, ruleScore, gift } where gift is what the ask brought in (0 if nothing).
 * The model is kept only if its bootstrap interval for the difference sits above zero.
 * minAsks is 5,000 because, in the notebook, a model fitted on fewer asked donors did not reliably beat the rule.
 */
export function modelBeatsRule(outcomes, { share = 0.2, draws = 300, minAsks = 5000, random = Math.random } = {}) {
  if (outcomes.length < minAsks) return { verdict: 'not_enough_data', asks: outcomes.length, needed: minAsks };
  const perAsk = (rows, key) => {
    const k = Math.max(1, Math.floor(rows.length * share));
    return [...rows].sort((a, b) => b[key] - a[key]).slice(0, k).reduce((s, r) => s + r.gift, 0) / k;
  };
  const diffs = [];
  for (let d = 0; d < draws; d++) {
    const sample = Array.from({ length: outcomes.length }, () => outcomes[Math.floor(random() * outcomes.length)]);
    diffs.push(perAsk(sample, 'modelScore') - perAsk(sample, 'ruleScore'));
  }
  diffs.sort((a, b) => a - b);
  const lo = diffs[Math.floor(draws * 0.025)], hi = diffs[Math.min(draws - 1, Math.floor(draws * 0.975))];
  return { verdict: lo > 0 ? 'keep_model' : 'use_rule', asks: outcomes.length, lo, hi, model: perAsk(outcomes, 'modelScore'), rule: perAsk(outcomes, 'ruleScore') };
}
