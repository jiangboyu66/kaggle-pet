// Small pieces the desk pages share: a row of round signs whose figures count up, facts with the figure first, a donor's
// round initials, and a switch between ways of looking at one list.
import { h, fill } from '../app.js';

/** True for people who asked their device for less motion. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const plural = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** Moves the figures in `el` from one set to another in a little over half a second. `words` turns the figures into text. */
function roll(el, from, to, words) {
  cancelAnimationFrame(el.frame);
  const last = words(...to);
  let start;   // the time of the first frame: it can lie before performance.now(), and a figure must not start below its old value
  const draw = (now) => {
    start ??= now;
    const t = Math.min(1, (now - start) / 650), ease = 1 - (1 - t) ** 3;
    el.textContent = t < 1 ? words(...to.map((v, i) => Math.round((from[i] ?? 0) + (v - (from[i] ?? 0)) * ease))) : last;
    if (t < 1) el.frame = requestAnimationFrame(draw);
  };
  el.frame = requestAnimationFrame(draw);
}

/**
 * A row of round signs, each with a large figure and a few words under it. `items` holds
 * { id, icon, values, words, label }: `values` are whole numbers and `words(...values)` writes them out.
 * The figures count up from zero when the row first comes into view, and from the old figure to the new one when a
 * setting changes. For people who asked for less motion they are simply there.
 */
export function circles(box, items) {
  const shown = (box.shown ??= new Map()), kept = new Map();
  for (const it of items.filter(Boolean)) {
    let sign = shown.get(it.id);
    if (!sign) {
      const figure = h('b', {}), label = h('span', { class: 'label' });
      sign = { li: h('li', { id: 'stat-' + it.id }, h('span', { class: 'disc', style: `--i:var(--i-${it.icon})`, 'aria-hidden': 'true' }), figure, label), figure, label, values: null, seen: false };
    }
    const old = sign.values, same = old && old.length === it.values.length && old.every((v, i) => v === it.values[i]);
    Object.assign(sign, { values: it.values, words: it.words });
    fill(sign.label, it.label);
    if (!old || calm() || !sign.seen || document.hidden) { cancelAnimationFrame(sign.figure.frame); sign.figure.textContent = it.words(...it.values); } else if (!same) roll(sign.figure, old, it.values, it.words);
    kept.set(it.id, sign);
  }
  box.shown = kept;
  if (box.children.length !== kept.size || [...kept.values()].some((s, i) => box.children[i] !== s.li)) fill(box, [...kept.values()].map((s) => s.li));
  if (calm() || !globalThis.IntersectionObserver) return;
  box.eye ??= new IntersectionObserver((seen) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    box.eye.disconnect();
    for (const s of box.shown.values()) { s.seen = true; roll(s.figure, [], s.values, s.words); }
  }, { threshold: 0.4 });
  if (![...kept.values()].some((s) => s.seen)) box.eye.observe(box); else for (const s of kept.values()) s.seen = true;
}

/** Facts the way they are read at a glance: the figure, then what it is. Each entry is [figure, what it is] or nothing. */
export const facts = (list) => h('dl', { class: 'facts' }, list.filter(Boolean).map(([figure, what]) => h('div', {}, h('dt', {}, what), h('dd', {}, figure))));

/** Which of four soft colours a donor gets. It follows from the id, so a person keeps theirs. */
export const tintOf = (id) => [...String(id)].reduce((t, c) => t + c.charCodeAt(0), 0) % 4;
/** A round sign with a donor's initials. Decoration: the name stands beside it. */
export function face(r) {
  const parts = String(r.name ?? r.id).split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)), letters = (parts.length > 1 ? parts[0][0] + parts.at(-1)[0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase();
  return h('span', { class: 'face' + ['', ' b', ' c', ' d'][tintOf(r.id)], 'data-initials': letters, 'aria-hidden': 'true' });
}

/** Two or more ways of looking at the same list. `ways` holds [name, words, icon]; `pick` is called with the one chosen. */
export const switcher = (label, ways, now, pick) => h('div', { class: 'switch', role: 'group', 'aria-label': label },
  ways.map(([name, words, icon]) => h('button', { type: 'button', 'aria-pressed': String(name === now), style: `--i:var(--i-${icon})`, onclick: () => pick(name) }, words)));
