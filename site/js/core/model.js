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
 * @param {object} model
 * @param {{month:number, amount:number}[]} gifts
 * @param {number} todayMonth
 * @param {number} typicalGift  the group's median gift, in its own currency
 */
export function scoreDonor(model, gifts, todayMonth, typicalGift) {
  const k = model.reference_typical_gift / (typicalGift > 0 ? typicalGift : model.reference_typical_gift);
  const scaled = gifts.map((g) => ({ month: g.month, amount: g.amount * k }));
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
  };
}

/** The best hand rule from the notebook: largest ever gift first. Used as the fallback and the comparison. */
export function ruleScore(gifts, todayMonth) {
  const f = featuresFromGiftLog(gifts, todayMonth);
  return f ? f[FEATURES.indexOf('max')] : null;
}

/** Median of a list; 0 for an empty list. */
export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
