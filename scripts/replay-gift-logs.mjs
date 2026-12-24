#!/usr/bin/env node
// Replays the app's own ranking code, the JavaScript the pages run, on real gift histories whose outcome is known.
//
//   node scripts/replay-gift-logs.mjs <histories.json> [bootstrap draws, default 2000]
//
// The histories are written by the notebook when it is run with SECOND_GIFT_DUMP_LOGS=1: the 19,879 held-out donors of
// the KDD Cup 1998 file whose every gift is listed, each with what they gave to the mailing that followed. That file
// must not be published, so it is not in this repository and the notebook does not write it unless asked.
//
// What this adds to the notebook: there the comparison is made with a Python copy of the scoring. Here the list is made
// by planAsks() itself, with everything a page does on the way: who may be asked at all and the file's own typical
// gift. Every ranking gets the same number of asks.
//
// Equals. Many of these donors have the very same gift history as somebody else, so the app's order ends, for them,
// with the donor's id. An id means nothing, and which of such equals falls inside the list can move the result by
// tens of dollars per 1,000 asks. So the figure that is compared lets equals share the places left at the end of the
// list, which is what any way of numbering the donors gives on average. The list of whole people the app would make
// with the ids of this file is printed beside it, as one case of many.
import { readFile } from 'node:fs/promises';
import { planAsks } from '../site/js/core/rules.js';
import { median } from '../site/js/core/model.js';

const [path, drawsArg] = process.argv.slice(2);
if (!path) { console.error('usage: node scripts/replay-gift-logs.mjs <histories.json> [draws]'); process.exit(2); }
const DRAWS = Number(drawsArg) > 0 ? Math.floor(Number(drawsArg)) : 2000, SHARE = 0.2;

const model = JSON.parse(await readFile(new URL('../site/model/model.json', import.meta.url), 'utf8'));
const { today_month: todayMonth, donors: raw } = JSON.parse(await readFile(path, 'utf8'));
const donors = raw.map((d, i) => ({ id: 'd' + String(i).padStart(6, '0'), gifts: d.gifts.map(([month, amount]) => ({ month, amount })), consent: true }));
const gave = new Map(raw.map((d, i) => [donors[i].id, d.gift]));
// What a page would use: the median of the donors' average gifts in this file.
const fileTypical = median(donors.map((d) => d.gifts.reduce((t, g) => t + g.amount, 0) / d.gifts.length));

/** Dollars per 1,000 asks when the `k` highest scores are asked. Equal scores at the end of the list share the places left. */
function per1000(score, gift, k) {
  const order = Array.from(score.keys()).sort((a, b) => score[b] - score[a]), cut = score[order[k - 1]];
  let sum = 0, above = 0, tied = 0, tiedSum = 0;
  for (const i of order) {
    if (score[i] > cut) { sum += gift[i]; above += 1; } else if (score[i] === cut) { tied += 1; tiedSum += gift[i]; } else break;
  }
  return 1000 * (sum + tiedSum * (k - above) / tied) / k;
}
const mulberry = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const quantile = (sorted, q) => { const at = (sorted.length - 1) * q, lo = Math.floor(at); return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (at - lo); };

function replay(typicalGift, label) {
  const plan = (m, mode, budget) => planAsks(m, donors, { todayMonth, typicalGift, costPerAskSen: 0, budget, mode });
  // Everyone the app would consider: with no limit on asks and a free channel, everybody who may be asked is asked.
  const everyone = plan(model, 'blend', Infinity).filter((r) => r.decision === 'ask');
  const n = everyone.length, k = Math.max(Math.floor(n * SHARE), 1), at = new Map(everyone.map((r, i) => [r.id, i]));
  const gift = everyone.map((r) => gave.get(r.id));
  // A list in the app's own order becomes a score. Neighbours the order could separate by id alone get the same score.
  const inOrder = (m, mode) => plan(m, mode, Infinity).filter((r) => r.decision === 'ask');
  const askedBy = (m, mode) => plan(m, mode, k).filter((r) => r.decision === 'ask');
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const listed = (rows, same) => {
    const score = new Array(n).fill(-Infinity); let level = n;
    rows.forEach((r, i) => { if (i && !same(rows[i - 1], r)) level = n - i; score[at.get(r.id)] = level; });
    const cut = score[at.get(rows[k - 1].id)];
    return { score, whole: 1000 * rows.slice(0, k).reduce((t, r) => t + gave.get(r.id), 0) / k, equalsAtTheEnd: score.filter((v) => v === cut).length };
  };
  const sameForModel = (a, b) => a.rank === b.rank && (a.netSen ?? 0) === (b.netSen ?? 0), sameForRule = (a, b) => a.ruleScore === b.ruleScore && a.lastMonth === b.lastMonth;
  const before = [...everyone].sort((a, b) => b.ruleScore - a.ruleScore || b.netSen - a.netSen || byId(a, b));
  const lists = {
    'largest gift first, equals share the places (the notebook’s baseline)': { score: everyone.map((r) => r.ruleScore) },
    'largest gift first, as the app’s switch orders it now': listed(inOrder(model, 'rule'), sameForRule),
    'largest gift first, equals by the model’s estimate (the switch before 24 Dec 2026)': listed(before, (a, b) => a.ruleScore === b.ruleScore && a.netSen === b.netSen),
    'model alone': listed(inOrder(model, 'model'), sameForModel),
    'model and hand rule together (the app’s default)': listed(inOrder(model, 'blend'), sameForModel),
  };
  const scores = Object.fromEntries(Object.entries(lists).map(([name, l]) => [name, l.score]));
  const names = Object.keys(scores), DEFAULT = names[4];
  // The switch must give the same list with the model loaded and with no model at all.
  const withModel = askedBy(model, 'rule').map((r) => r.id).join(), without = askedBy(null, 'rule').map((r) => r.id).join();
  const sameAsked = new Set(askedBy(model, 'blend').map((r) => r.id));
  const value = Object.fromEntries(names.map((name) => [name, per1000(scores[name], gift, k)]));
  const next = mulberry(20261224), boot = Object.fromEntries(names.map((name) => [name, new Float64Array(DRAWS)]));
  for (let d = 0; d < DRAWS; d++) {
    const idx = Array.from({ length: n }, () => Math.floor(next() * n)), g = idx.map((i) => gift[i]);
    for (const name of names) boot[name][d] = per1000(idx.map((i) => scores[name][i]), g, k);
  }
  console.log(`\n${label}: typical gift $${typicalGift.toFixed(2)}; ${n.toLocaleString('en')} of ${donors.length.toLocaleString('en')} donors may be asked; ${k.toLocaleString('en')} asks (top ${100 * SHARE}%)`);
  console.log(`  the switch gives the same list with the model loaded and without it: ${withModel === without ? 'yes' : 'NO'}`);
  console.log(`  people on both the default list and the list of the switch as it was (whole people, this file’s ids): ${before.slice(0, k).filter((r) => sameAsked.has(r.id)).length.toLocaleString('en')}`);
  const out = {};
  for (const name of names) {
    let line = `  ${name.padEnd(86)} $${value[name].toFixed(2).padStart(8)}`;
    const l = lists[name], whole = l.whole === undefined ? {} : { whole_people_with_these_ids: l.whole, equals_at_the_end: l.equalsAtTheEnd };
    if (name !== DEFAULT) {
      const diff = Array.from(boot[DEFAULT], (v, d) => v - boot[name][d]).sort((a, b) => a - b), lo = quantile(diff, 0.025), hi = quantile(diff, 0.975);
      line += `   default minus this: ${(value[DEFAULT] - value[name] >= 0 ? '+' : '') + (value[DEFAULT] - value[name]).toFixed(2)} (95% interval ${lo.toFixed(0)} to ${hi.toFixed(0)}, ${DRAWS} draws)`;
      out[name] = { dollars: value[name], default_minus: value[DEFAULT] - value[name], lo, hi, ...whole };
    } else out[name] = { dollars: value[name], ...whole };
    console.log(line);
    if (l.whole !== undefined) console.log(`  ${''.padEnd(86)} whole people with this file’s ids: $${l.whole.toFixed(2)}; ${l.equalsAtTheEnd.toLocaleString('en')} equals where the list ends`);
  }
  return { typical_gift: typicalGift, may_be_asked: n, asks: k, rankings: out };
}

const histories = new Map();
for (const d of raw) { const key = JSON.stringify(d.gifts); histories.set(key, (histories.get(key) ?? 0) + 1); }
const twins = [...histories.values()].filter((c) => c > 1).reduce((t, c) => t + c, 0);
console.log(`model ${model.version}, ${donors.length.toLocaleString('en')} gift histories, dollars per 1,000 asks`);
console.log(`${twins.toLocaleString('en')} of these donors have the very same gift history as at least one other donor`);
const result = {
  'as a page would do it (amounts rescaled by this file’s typical gift)': replay(fileTypical, 'As a page would do it'),
  'with no rescaling (the typical gift the model was fitted on)': replay(model.reference_typical_gift, 'With no rescaling'),
};
console.log('\n' + JSON.stringify(result));
