// The gifts on the bills page: one card per gift with the four steps it goes through. Everything is read from the ledger's lines.
import { h, rm, store, allBills, insideIds } from '../app.js';
import { Ledger } from '../core/ledger.js';
import { face } from './parts.js';

const dayAndTime = (t) => new Date(t).toLocaleString('en-MY', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STEPS = [['pledged', 'Promised'], ['paid', 'Paid'], ['allocated', 'Assigned'], ['disbursed', 'With the clinic']];
/** The groups the gifts can be looked at by, in the order of the buttons. */
export const GROUPS = [['moving', 'On the way'], ['held', 'To check'], ['clinic', 'With the clinic'], ['kept', 'Kept for a next bill'], ['stopped', 'Not paid or refunded']];

/** Every gift on the ledger, newest first: who, how much, for which bill, when each step was written down, and which group it is in. */
export function giftsOf(entries) {
  const inside = insideIds(), names = new Map(store.get('donors', []).map((d) => [d.id, d.name])), flagged = new Set(Ledger.openFlags(entries).map((f) => f.donationId)), gifts = new Map();
  for (const e of entries) {
    if (!e.donationId || e.type === 'review') continue;
    const g = gifts.get(e.donationId) ?? { id: e.donationId, at: {} };
    if (e.type === 'pledged') Object.assign(g, { donorId: inside(e.donorId), name: names.get(inside(e.donorId)) ?? inside(e.donorId), billId: e.billId, amountSen: e.amountSen });
    g.at[e.type] = e.at; g.state = e.type;
    if (e.type === 'allocated') g.billId = e.billId;
    gifts.set(e.donationId, g);
  }
  return [...gifts.values()].filter((g) => g.donorId).reverse().map((g) => ({ ...g, group: g.state === 'disbursed' ? 'clinic' : g.state === 'kept' ? 'kept' : g.state === 'failed' || g.state === 'refunded' ? 'stopped' : g.state === 'paid' && flagged.has(g.id) ? 'held' : 'moving' }));
}

/** The four steps as a line of signs. The first one not reached says why, when the ledger knows. */
function line(g) {
  const reached = STEPS.filter(([type]) => g.at[type]).length;
  return h('ol', { class: 'stages' }, STEPS.map(([type, words], i) => {
    if (g.at[type]) return h('li', { class: 'done' }, h('b', {}, words), h('small', {}, dayAndTime(g.at[type])));
    // The bill was covered without this gift: its last step is being kept, whole, for the same rescuer's next bill.
    if (g.state === 'kept' && i === reached) return h('li', { class: 'done' }, h('b', {}, 'Kept for the next bill'), h('small', {}, dayAndTime(g.at.kept)));
    if (i !== reached) return h('li', {}, h('b', {}, words));
    if (g.state === 'refunded') return h('li', { class: 'bad' }, h('b', {}, 'Refunded'), h('small', {}, dayAndTime(g.at.refunded)));
    if (g.state === 'failed') return h('li', { class: 'bad' }, h('b', {}, 'Not paid'), h('small', {}, dayAndTime(g.at.failed)));
    return h('li', { class: 'next' }, h('b', {}, words), h('small', {}, g.group === 'held' ? 'a person checks it first' : 'next'));
  }));
}

export function giftCard(g) {
  const bill = allBills().find((b) => b.id === g.billId);
  return h('li', { class: 'gift', 'data-donation': g.id },
    h('div', { class: 'gift-head' }, face({ id: g.donorId, name: g.name }),
      h('div', {}, h('h3', {}, rm(g.amountSen)), h('p', {}, h('strong', {}, g.name), ` for ${bill?.animal ?? g.billId}`)),
      bill ? h('img', { class: bill.photo ? null : 'art', src: bill.photo ?? bill.art, alt: '', width: 72, height: 72, loading: 'lazy' }) : null),
    line(g));
}
