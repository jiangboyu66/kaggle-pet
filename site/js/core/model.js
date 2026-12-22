// Scores a donor with the model exported by the notebook (site/model/model.json).
import { FEATURES, featuresFromGiftLog } from './features.js';

/** Throws a readable error if the file is not the model this code expects. */
export function checkModel(model) {
  const n = FEATURES.length;
  const sameNames = Array.isArray(model?.features) && model.features.length === n && model.features.every((f, i) => f === FEATURES[i]);
  if (!sameNames) throw new Error('Model file does not list the expected features.');
  for (const key of ['clip_lo', 'clip_hi']) if (model[key]?.length !== n) throw new Error(`Model file is missing ${key}.`);
  for (const part of ['chance', 'size']) {
    for (const key of ['coef', 'mean', 'scale']) if (model[part]?.[key]?.length !== n) throw new Error(`Model file is missing ${part}.${key}.`);
    if (!Number.isFinite(model[part].intercept)) throw new Error(`Model file is missing ${part}.intercept.`);
  }
  if (!Number.isFinite(model.size.sigma2) || !(model.reference_typical_gift > 0)) throw new Error('Model file is incomplete.');
  if (model.blend_weight !== undefined && !(model.blend_weight >= 0 && model.blend_weight <= 1)) throw new Error('Model file has a blend weight outside 0 to 1.');
  return model;
}

function linear(part, logged) {
  let sum = part.intercept;
  for (let i = 0; i < logged.length; i++) sum += part.coef[i] * ((logged[i] - part.mean[i]) / part.scale[i]);
  return sum;
}

/**
 * @param {object} model   parsed model.json
 * @param {number[]} features  in FEATURES order, amounts in the model's own currency
 * @returns {{chance:number, size:number, expected:number, clipped:string[]}}
 */
export function scoreFeatures(model, features) {
  const clipped = [];
  const logged = features.map((v, i) => {
    const safe = Number.isFinite(v) ? v : 0;
    const c = Math.min(Math.max(safe, model.clip_lo[i]), model.clip_hi[i]);
    if (c !== safe) clipped.push(FEATURES[i]);
    return Math.log1p(c);
  });
  const chance = 1 / (1 + Math.exp(-linear(model.chance, logged)));
  const size = Math.expm1(linear(model.size, logged) + model.size.sigma2 / 2);
  return { chance, size, expected: chance * size, clipped };
}

/**
 * Scores a donor from their gift log, in the group's own currency.
 * The model was trained in 1997 US dollars. We rescale so the group's typical gift lines up with the typical gift
 * in the training data, score, and convert the expected gift back. This is an assumption, stated in the write-up.
 *
 * A gift larger than the largest the model was fitted on (the upper clip of "max") is counted at that size before
 * the features are computed. Without this, one very large gift pushes "total given" far past the other amount
 * features, a combination the training data never contains, and the predicted gift size falls as the gift grows.
 * Mirrors score_donor() in the notebook; tests/model.test.mjs checks that both agree.
 *
 * @param {object} model
 * @param {{month:number, amount:number}[]} gifts
 * @param {number} todayMonth
 * @param {number} typicalGift  the group's median gift, in its own currency
 */
export function scoreDonor(model, gifts, todayMonth, typicalGift) {
  const k = model.reference_typical_gift / (typicalGift > 0 ? typicalGift : model.reference_typical_gift);
  const cap = model.clip_hi[FEATURES.indexOf('max')];
  const scaled = gifts.map((g) => ({ month: g.month, amount: Math.min(g.amount * k, cap) }));
  const features = featuresFromGiftLog(scaled, todayMonth);
  if (!features) return null;
  const s = scoreFeatures(model, features);
  const own = featuresFromGiftLog(gifts, todayMonth);
  const recency = own[0];
  const [lo, hi] = model.tested_recency_months;
  return {
    chance: s.chance, size: s.size / k, expected: s.expected / k, clipped: s.clipped,
    features: Object.fromEntries(FEATURES.map((name, i) => [name, own[i]])),
    outsideTestedRange: recency < lo || recency > hi,
    // Largest gift the model can tell apart, in the group's currency, and whether this donor has given more than that.
    amountCap: cap / k,
    aboveTestedAmounts: own[FEATURES.indexOf('max')] * k > cap,
  };
}

/** The best hand rule from the notebook: largest ever gift first. Used as the fallback and the comparison. */
export function ruleScore(gifts, todayMonth) {
  const f = featuresFromGiftLog(gifts, todayMonth);
  return f ? f[FEATURES.indexOf('max')] : null;
}

/**
 * Position of each value in the list as a share of the list: the smallest gets 1/n, the largest 1. Equal values share
 * the average of their positions. Same as scipy.stats.rankdata(values, "average") / n in the notebook.
 */
export function shareRanks(values) {
  const n = values.length, order = values.map((v, i) => i).sort((a, b) => values[a] - values[b]), out = new Array(n);
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && values[order[j + 1]] === values[order[i]]) j += 1;
    for (let k = i; k <= j; k++) out[order[k]] = ((i + j) / 2 + 1) / n;
    i = j + 1;
  }
  return out;
}

/**
 * The ranking the app uses by default: the model's expected gift and the hand rule's score, each turned into a
 * position in the file, then averaged with `weight` on the model. On a second organisation's donors the model alone
 * lost to the hand rule; this blend did not (notebook, section 7). Mirrors blend() in the notebook.
 */
export function blendScores(modelScores, ruleScores, weight = 0.5) {
  const m = shareRanks(modelScores), r = shareRanks(ruleScores);
  return m.map((v, i) => weight * v + (1 - weight) * r[i]);
}

/** Median of a list; 0 for an empty list. */
export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
