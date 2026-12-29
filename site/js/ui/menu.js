// The desk pages' menu. On a wide screen the name of a page opens a white panel under the header with large links to its
// parts: when the mouse rests on it, or with a button that shows itself to the keyboard. On a narrow screen one round
// button opens all of it at once. The names themselves are plain links and work without any of this.
import { h, fill, PAGES, REPO, allBills } from '../app.js';

const bills = () => allBills().filter((b) => b.status === 'verified').slice(0, 5).map((b) => ['ledger.html#card-' + b.id, b.animal, b]);
/** What is under each page: columns with a small title, large links and one button. Drawn anew each time it opens, because bills come and go. */
const UNDER = {
  'index.html': () => [
    { title: 'This month', links: [['index.html#h-list', 'Who to ask'], ['index.html#h-quiz', 'Build the list'], ['index.html#h-need', 'Bills that need help']], pill: ['index.html#h-list', 'See this month’s list'] },
    { title: 'Try it yourself', links: [['index.html#add-donor', 'Add a donor by hand'], ['index.html#own-log', 'Use your own gift log'], ['about.html#h-path', 'Follow one gift']], pill: ['index.html#example', 'What a donor sees'] },
  ],
  'ledger.html': () => [
    { title: 'Vet bills', links: [...bills(), ['ledger.html#h-animals', 'Real animals in shelters']], pill: ['ledger.html#add', 'Add a vet bill'] },
    { title: 'Where the money went', links: [['ledger.html#h-gifts', 'Every gift, step by step'], ['ledger.html#h-verify', 'Bills to check'], ['ledger.html#h-review', 'Gifts to check']], pill: ['ledger.html#h-gifts', 'Open the ledger'] },
  ],
  'about.html': () => [
    { title: 'The idea', links: [['about.html#h-minute', 'In one minute'], ['about.html#h-path', 'The path of one gift'], ['about.html#h-simulated', 'What is simulated']], pill: ['about.html', 'How it works'] },
    { title: 'The evidence', links: [['about.html#h-tests', 'How the model was tested'], ['about.html#second-test', 'A different charity'], ['about.html#h-safe', 'Bots and other abuse'], ['about.html#h-limits', 'Limits']], pill: [REPO, 'Code on GitHub'] },
  ],
};
const link = ([href, words, bill], attrs) => h('a', { href, rel: href.startsWith('http') ? 'noopener' : null, ...attrs },
  bill ? h('img', { class: bill.photo ? null : 'art', src: bill.photo ?? bill.art, alt: '', width: 80, height: 60, loading: 'lazy' }) : null, words);
const columns = (href) => UNDER[href]().map((c) => h('div', {}, h('p', { class: 'title' }, c.title), h('ul', {}, c.links.map((l) => h('li', {}, link(l)))), link(c.pill, { class: 'pill' })));

/** The menu for `active`: `bar` goes into the header and `panels` right under it. */
export function deskMenu(active) {
  let open = null, timer = 0;
  const items = PAGES.map(([href, words]) => {
    const under = !!UNDER[href], id = 'under-' + href.replace('.html', '');
    const more = under ? h('button', { class: 'more', type: 'button', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': `Show what is under “${words}”`, onclick: () => set(open === href ? null : href) }) : null;
    const item = h('span', { class: href === active ? 'item now' : 'item' }, h('a', { href, 'aria-current': href === active ? 'page' : null }, words), more);
    const panel = under ? h('div', { class: 'under', id, hidden: true }) : null;
    // A finger that taps a name wants the page: only a mouse opens the panel by resting on it.
    item.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !narrow()) later(under ? href : null, open ? 60 : 130); });
    return { href, item, more, panel };
  });
  const narrow = () => getComputedStyle(button).display !== 'none';
  const later = (href, ms) => { clearTimeout(timer); timer = setTimeout(() => set(href), ms); };
  function set(href) {
    clearTimeout(timer);
    if (href === open) return;
    open = href;
    for (const it of items) {
      const on = it.href === href;
      if (it.panel) { if (on) fill(it.panel, h('div', { class: 'wrap' }, columns(it.href))); it.panel.hidden = !on; it.more.setAttribute('aria-expanded', String(on)); }
      it.item.classList.toggle('open', on);
    }
    if (href) toggle(false);
  }
  // The narrow menu: every page with what is under it, one below the other.
  const all = h('div', { class: 'under all', id: 'under-all', hidden: true });
  const button = h('button', { class: 'round menu', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'under-all', 'aria-label': 'Menu', onclick: () => toggle(all.hidden) });
  function toggle(on) {
    if (all.hidden === !on) return;
    if (on) {
      set(null);
      fill(all, h('div', { class: 'wrap' }, PAGES.map(([href, words]) => h('div', {}, h('p', { class: 'title' }, h('a', { href, 'aria-current': href === active ? 'page' : null }, words)),
        UNDER[href] ? h('ul', {}, UNDER[href]().flatMap((c) => [...c.links.filter(([to]) => !to.includes('#card-')), ...(c.pill[0].includes('#') ? [c.pill] : [])]).filter(([to], i, list) => list.findIndex(([x]) => x === to) === i).map((l) => h('li', {}, link(l)))) : null))));
    }
    all.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    button.setAttribute('aria-label', on ? 'Close the menu' : 'Menu');
  }
  const bar = [h('nav', { 'aria-label': 'Pages' }, items.map((it) => it.item)), button], panels = [...items.map((it) => it.panel).filter(Boolean), all];
  const shut = () => { set(null); toggle(false); };
  /** Called once the menu is in the page: `head` is everything that belongs to it. */
  function ready(head) {
    head.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && open) later(null, 220); });
    for (const p of panels) { p.addEventListener('pointerenter', () => clearTimeout(timer)); p.addEventListener('click', (e) => { if (e.target.closest('a')) shut(); }); }
    head.addEventListener('focusout', (e) => { if (e.relatedTarget && !head.contains(e.relatedTarget)) shut(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (open || !all.hidden)) { const back = open ? items.find((it) => it.href === open).more : button; shut(); if (head.contains(document.activeElement)) back.focus(); } });
    document.addEventListener('pointerdown', (e) => { if (!head.contains(e.target)) shut(); });
    matchMedia('(max-width:860px)').addEventListener('change', shut);
  }
  return { bar, panels, ready };
}
