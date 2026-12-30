// The way around the desk pages. On a wide window a column at the left names the pages, the parts of the page that is
// open and the bills that can take gifts; it can be folded to a row of signs, and stays that way on this device. On a
// narrow window one round button opens the same links as a menu. Every one of them is a plain link.
import { h, fill, PAGES, REPO, allBills, ledger, onLedgerChange, serverMode } from '../app.js';

/** The parts of each page, in the order they stand on it: [link, name]. */
const PARTS = {
  'index.html': [['#h-quiz', 'Build the list'], ['#h-list', 'This month’s list'], ['#h-need', 'Bills that need help']],
  'ledger.html': [['#h-bills', 'Vet bills'], ['#h-animals', 'Real animals'], ['#h-gifts', 'Every gift, step by step'], ['#h-verify', 'Bills to check']],
  'about.html': [['#h-minute', 'In one minute'], ['#h-path', 'The path of one gift'], ['#h-tests', 'The model and its tests'], ['#h-rules', 'Rules, not predictions'], ['#h-simulated', 'What is simulated'], ['#h-safe', 'Safeguards'], ['#h-cost', 'Cost and money raised'], ['#h-limits', 'Limits']],
};
/** What the menu of a narrow window adds: things to do, not places on a page. */
const MORE = {
  'index.html': [['index.html#add-donor', 'Add a donor by hand'], ['index.html#own-log', 'Use your own gift log'], ['index.html#example', 'What a donor sees']],
  'ledger.html': [['ledger.html#add', 'Add a vet bill']],
  'about.html': [[REPO, 'Code on GitHub']],
};
// The signs are Lucide icons (ISC, ../../css/LICENSE-lucide.txt), kept as shapes so that they can draw themselves under the pointer.
const SIGNS = {
  'index.html': ['M18 21a8 8 0 0 0-16 0', 'M15 8a5 5 0 1 1-10 0a5 5 0 1 1 10 0', 'M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3'],
  'give.html': ['M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16', 'm14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95', 'm2 15 6 6', 'm7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91'],
  'ledger.html': ['M13 22h5a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v7', 'M14 2v5a1 1 0 0 0 1 1h5', 'M3.62 18.8A2.25 2.25 0 1 1 7 15.836a2.25 2.25 0 1 1 3.38 2.966l-2.626 2.856a1 1 0 0 1-1.507 0z'],
  'about.html': ['M12 5v16', 'M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z'],
  fold: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M9 3v18'],
};
const svg = (name) => { const el = document.createElementNS('http://www.w3.org/2000/svg', name); return (attrs, ...kids) => { for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; }; };
const sign = (name) => svg('svg')({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ...SIGNS[name].map((d) => svg('path')({ d, pathLength: 1 })));

const KEPT = 'second-gift:side', root = document.documentElement;   // the head of each page reads the same key, so a folded column is folded from the first moment
let short = null;
/** Draws the bills in the column again. Pages call it after they changed the ledger. */
export function sideBills() {
  if (!short) return;
  const totals = ledger.bills(), bills = allBills().filter((b) => b.status === 'verified').slice(0, 5);
  short.previousElementSibling.hidden = short.hidden = !bills.length;
  fill(short, bills.map((b) => {
    const part = Math.min(100, Math.floor((100 * (totals[b.id]?.countedSen ?? 0)) / b.totalSen));
    return h('li', {}, h('a', { class: 'short', href: 'ledger.html#card-' + b.id, title: `${b.animal}: ${b.need}`, style: `--part:${part}%` },
      h('img', { class: b.photo ? null : 'art', src: b.photo ?? b.art, alt: '', width: 34, height: 34 }),
      h('span', {}, h('small', {}, `${part}%`, h('span', { class: 'sr-only' }, ' covered')), b.animal, h('i', { 'aria-hidden': 'true' }))));
  }));
}

/** The menu for `active`: `bar` goes into the header, `panels` right under it and `side` beside the page. */
export function deskMenu(active) {
  // ---------- a wide window: the column ----------
  const folded = () => root.classList.contains('side-small');
  const fold = h('button', { class: 'fold', type: 'button', onclick: () => { root.classList.toggle('side-small'); try { localStorage.setItem(KEPT, folded() ? 'small' : 'wide'); } catch { /* it is wide again next time */ } named(); } }, sign('fold'));
  const named = () => { const words = folded() ? 'Unfold the side column' : 'Fold the side column'; fold.setAttribute('aria-label', words); fold.title = words; fold.setAttribute('aria-expanded', String(!folded())); };
  named();
  const parts = PARTS[active] ?? [], here = parts.map(([to, words]) => h('a', { href: to }, words));
  short = h('ul', {});
  const side = h('aside', { class: 'side', 'aria-label': 'Second Gift' },
    h('div', { class: 'side-top' }, h('a', { class: 'brand', href: 'index.html', title: 'Second Gift' }, h('span', {}, 'Second Gift')), fold),
    h('div', { class: 'side-list' },
      h('nav', { 'aria-label': 'Pages' }, h('ul', {}, PAGES.map(([href, words]) => h('li', {}, h('a', { class: 'page', href, title: words, 'aria-current': href === active ? 'page' : null }, sign(href), h('span', {}, words)),
        href === active && here.length ? h('ul', { class: 'here', 'aria-label': 'On this page' }, here.map((a) => h('li', {}, a))) : null)))),
      h('p', { class: 'title' }, 'Vet bills'), short),
    h('p', { class: 'side-foot' + (serverMode ? ' live' : ''), id: 'side-mode' }, h('span', {}, serverMode ? 'Ledger kept on a server' : 'Ledger kept in this browser')));

  // The part being read is marked: the last one whose title has passed the upper third of the window.
  let due = 0;
  const mark = () => {
    due = 0;
    const seen = parts.map(([to]) => document.getElementById(to.slice(1))).map((el, i) => [el?.getBoundingClientRect().top ?? Infinity, i]).filter(([y]) => y < innerHeight / 3).sort((a, b) => a[0] - b[0]).at(-1)?.[1];
    here.forEach((a, i) => (i === seen ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  };
  if (here.length) { const soon = () => { due ||= requestAnimationFrame(mark); }; addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon); soon(); }

  // ---------- a narrow window: the menu ----------
  const all = h('div', { class: 'under', id: 'under-all', hidden: true });
  const button = h('button', { class: 'round menu', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'under-all', 'aria-label': 'Menu', onclick: () => toggle(all.hidden) });
  const line = ([href, words]) => h('li', {}, h('a', { href, rel: href.startsWith('http') ? 'noopener' : null }, words));
  function toggle(on) {
    if (all.hidden === !on) return;
    if (on) {
      fill(all, h('nav', { class: 'wrap', 'aria-label': 'Pages' }, PAGES.map(([href, words]) => h('div', {}, h('p', { class: 'title' }, h('a', { href, 'aria-current': href === active ? 'page' : null }, words)),
        PARTS[href] ? h('ul', {}, PARTS[href].map(([to, name]) => line([href + to, name])), MORE[href].map(line)) : null))));
    }
    all.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    button.setAttribute('aria-label', on ? 'Close the menu' : 'Menu');
  }
  /** Called once the menu is in the page: `head` is everything that belongs to the narrow one. */
  function ready(head) {
    sideBills();
    onLedgerChange(sideBills);
    all.addEventListener('click', (e) => { if (e.target.closest('a')) toggle(false); });
    head.addEventListener('focusout', (e) => { if (e.relatedTarget && !head.contains(e.relatedTarget)) toggle(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !all.hidden) { toggle(false); if (head.contains(document.activeElement)) button.focus(); } });
    document.addEventListener('pointerdown', (e) => { if (!head.contains(e.target)) toggle(false); });
    matchMedia('(min-width:1024px)').addEventListener('change', () => toggle(false));
  }
  return { bar: button, panels: all, side, ready };
}
