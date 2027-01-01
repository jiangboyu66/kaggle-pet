// How one donor looks in the list: a card for everyone who could be asked, and a small name for those to leave alone.
// The picture on a card is the animal a gift would help. The donor is the round sign with initials: there is no photo of
// a donor anywhere, and none is made up.
import { h, rm, pct } from '../app.js';
import { TOO_RECENT_DAYS } from '../core/rules.js';
import { face, facts, plural, tintOf } from './parts.js';

export const DECISION = { ask: 'Ask', over_budget: 'Later', not_worth_it: 'Skip', long_lapsed: 'Lapsed too long', too_recent: 'Thank, don’t ask', opted_out: 'Do not contact', no_consent: 'No consent', no_history: 'No history' };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (index) => { const y = Math.floor((index - 1) / 12); return `${MONTH_NAMES[index - y * 12 - 1]} ${y}`; };
export const dayOf = (at) => new Date(at).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });

/** How long ago the last gift was: in days while that is what counts, in months after that. */
const since = (r) => (r.recency === undefined ? null : r.daysAgo !== null && r.daysAgo < TOO_RECENT_DAYS ? plural(r.daysAgo, 'day') : plural(r.recency, 'month'));
const past = (r) => {
  if (r.lastGiftSen === undefined) return 'No gift on file.';
  const n = r.nGifts, last = `${rm(r.lastGiftSen)} in ${monthName(r.lastMonth).replace(/^(...)\w*/, '$1')}.`;
  // Two lines on every card, so that cards beside each other have their facts at the same height.
  return [h('span', {}, `Gave ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n.toLocaleString('en')} times`}, ${rm(r.totalSen)} in all.`), ' ', h('span', {}, `Last time ${last}`)];
};
/** Where an appeal stands, in two or three words, and how the tag that says so looks. `state` is one of those of `standing` in fundraiser.js. */
export const outcome = (a, state) => ({
  left: ['Asked to be left alone', 'quiet'],   // the last word, also from somebody who gave first
  gave: [`Gave ${rm(a.giftSen)}`, 'gave'], skipped: ['Said not this time', 'quiet'],
  sent: [`Sent ${dayOf(a.messagedAt)}`, ''], ready: [`Link made ${dayOf(a.createdAt)}`, ''],
  covered: ['Bill is covered', 'quiet'], off: ['Not to be asked now', 'quiet'],
}[state] ?? ['', 'quiet']);

/**
 * One donor as a card. `place` is their rank, `bill` the vet bill their gift would go to, `appeal` the ask already made
 * for them and `state` how far it is, `marked` puts a yellow line around the card; `onWhy` and `onAppeal` open the two dialogs.
 */
export function donorCard(r, { place, bill, appeal, state, ladder, showId, marked, onWhy, onAppeal }) {
  const name = r.name ?? r.id, [tag, look] = appeal ? outcome(appeal, state) : r.decision === 'ask' ? [`${place}`, 'place'] : [DECISION[r.decision], 'quiet'];
  const ago = since(r), tint = ['', ' b', ' c', ' d'][tintOf(r.id)];
  return h('li', { id: 'row-' + r.id, class: 'donor-card' + (marked ? ' marked' : '') },
    h('div', { class: 'cover' + (bill ? '' : ' plain' + tint) }, bill ? h('img', { class: bill.photo ? null : 'art', src: bill.photo ?? bill.art, alt: '', width: 800, height: 600, loading: 'lazy' }) : null,
      h('span', { class: 'tag ' + look }, look === 'place' ? [h('span', { class: 'sr-only' }, 'Place '), tag] : tag), face(r)),
    h('div', { class: 'words' },
      h('h4', {}, h('button', { class: 'link', title: 'Why this person is where they are', onclick: () => onWhy(r) }, name), showId ? h('small', { class: 'id' }, r.id) : null),
      h('p', { class: 'past' }, past(r)),
      r.decision === 'ask' && !appeal ? h('p', { class: 'why-ask' }, h('b', {}, 'Why: '), r.reason) : null,
      r.chance !== undefined || r.largestGiftSen !== undefined ? facts([
        r.chance !== undefined ? [pct(r.chance), 'chance of a gift now'] : null,
        r.expectedSen !== undefined ? [rm(Math.round(r.expectedSen)), 'expected per ask'] : null,
        r.largestGiftSen !== undefined ? [rm(r.largestGiftSen), 'largest gift so far'] : null,
        ago ? [ago, 'since the last gift'] : null]) : null,
      r.ladder && (r.decision === 'ask' || r.decision === 'over_budget' || appeal) ? h('div', { class: 'foot' },
        h('p', { class: 'ask-for' }, r.decision === 'ask' || appeal ? 'Ask for' : 'Would ask for', h('b', {}, rm((ladder ?? appeal?.ladder ?? r.ladder)[0])), bill ? `for ${bill.animal}` : null),
        appeal ? h('button', { onclick: () => onAppeal(r) }, 'See appeal') : r.decision === 'ask' ? h('button', { class: 'act', onclick: () => onAppeal(r) }, 'Create appeal') : null)
        : h('p', { class: 'past' }, r.reason)));
}

/** Somebody to leave alone: their name, with one short line under it. */
export const donorName = (r, onWhy, line) => h('li', {}, h('button', { type: 'button', class: 'person', title: r.reason, onclick: () => onWhy(r) }, face(r), h('span', {}, r.name ?? r.id, line ? h('small', {}, line) : null)));
export const lastGift = (r) => (since(r) ? `last gift ${since(r)} ago` : null);
