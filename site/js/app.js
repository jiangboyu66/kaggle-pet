// Shared state and page chrome for the demo. Everything is kept in this browser's localStorage.
import { checkModel } from './core/model.js';
import { Ledger } from './core/ledger.js';
import { SandboxProvider } from './core/payments.js';
import { RateLimiter } from './core/guard.js';
import { FEE_PRESETS } from './core/rules.js';
import { monthIndex } from './core/features.js';
import { randomId } from './core/crypto.js';

// The demo signs links and payment callbacks in the browser, so this key is public by design.
// A real deployment keeps the key on a server and never ships it to the page.
export const DEMO_SECRET = 'second-gift-public-demo-key';
const NS = 'second-gift:v1:';

const memory = new Map();
let persistent = true;
try { localStorage.setItem(NS + 'probe', '1'); localStorage.removeItem(NS + 'probe'); } catch { persistent = false; }

export const store = {
  persistent: () => persistent,
  get(key, fallback) {
    try {
      const raw = persistent ? localStorage.getItem(NS + key) : memory.get(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    const raw = JSON.stringify(value);
    try { if (persistent) localStorage.setItem(NS + key, raw); else memory.set(key, raw); return true; }
    catch { memory.set(key, raw); persistent = false; return false; } // storage full or blocked: carry on in memory
  },
  remove(key) {
    memory.delete(key);
    try { localStorage.removeItem(NS + key); } catch { /* nothing to remove */ }
  },
  clearAll() {
    memory.clear();
    try { Object.keys(localStorage).filter((k) => k.startsWith(NS)).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing to clear */ }
  },
};

export const todayMonth = () => monthIndex(new Date());
export const deviceId = () => { let id = store.get('device'); if (!id) { id = randomId('dev'); store.set('device', id); } return id; };
export const settings = () => ({ channel: 'email', budget: 25, preset: 'billplz_basic', mode: 'blend', typicalGift: null, responsePer100: null, ...store.get('settings', {}) });
export const preset = () => FEE_PRESETS[settings().preset] ?? FEE_PRESETS.billplz_basic;

const ledgerStore = { read: () => store.get('ledger', []), append(entry) { store.set('ledger', [...store.get('ledger', []), entry]); } };
export const ledger = new Ledger({ store: ledgerStore, secret: DEMO_SECRET });

const paymentStore = {
  all: () => store.get('payments', {}),
  get(id) { return this.all()[id]; },
  set(id, p) { store.set('payments', { ...this.all(), [id]: p }); },
  values() { return Object.values(this.all()); },
};
export const provider = () => new SandboxProvider({ secret: DEMO_SECRET, preset: preset(), store: paymentStore });

/** For people trying the demo: forgets the rate-limit counters kept in this browser. A server would not offer this. */
export const clearLimits = () => store.set('limiter', {});

export function withLimiter(fn) {
  const limiter = new RateLimiter(store.get('limiter', {}));
  const out = fn(limiter);
  store.set('limiter', limiter.state);
  return out;
}

let modelPromise;
export function loadModel() {
  modelPromise ??= fetch(new URL('../model/model.json', import.meta.url)).then((r) => {
    if (!r.ok) throw new Error('The model file could not be loaded.');
    return r.json();
  }).then(checkModel).catch((err) => { modelPromise = undefined; throw err; });
  return modelPromise;
}

/** Ringgit from sen: RM 20, RM 20.50, RM 1,250. */
export function rm(sen) {
  if (!Number.isFinite(sen)) return 'RM –';
  const v = sen / 100;
  return 'RM ' + v.toLocaleString('en-MY', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}
export const pct = (x, digits = 1) => (Number.isFinite(x) ? (100 * x).toFixed(digits) + '%' : '–');

/** Tiny DOM builder. Text always goes in as text, never as HTML. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
/** Replaces an element's children. Unlike replaceChildren(), nothing is printed for null, undefined or false. */
export function fill(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false).map((c) => (c.nodeType ? c : document.createTextNode(String(c)))));
  return el;
}
export const $ = (sel) => document.querySelector(sel);
export const ruleTag = () => h('span', { class: 'rule-tag', title: 'A fixed rule, not a model prediction' }, 'rule');

const PAGES = [['index.html', 'Who to ask'], ['give.html', 'Donor page'], ['ledger.html', 'Ledger and rescuer view'], ['about.html', 'How it works']];

/** Adds the demo banner, navigation and footer around <main>. */
export function frame(active) {
  document.body.prepend(
    h('div', { class: 'demo-banner', role: 'note' }, h('strong', {}, 'Demo. '), 'No real money moves. Payments are simulated; every donor, animal and clinic is fictional. Not affiliated with or operated by PetFinder.my.'),
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: 'index.html' }, '🐾 Second Gift'),
      h('nav', { 'aria-label': 'Pages' }, PAGES.map(([href, label]) => h('a', { href, 'aria-current': href === active ? 'page' : null }, label)))),
  );
  document.body.append(h('footer', {},
    h('p', {}, 'Second Gift is an entry for the Kaggle hackathon “PetFinder.my - AI Fur Good”. Code: MIT. Text: CC BY 4.0. ',
      store.persistent() ? 'This demo keeps its data in your browser only.' : 'Your browser is blocking storage, so this demo will forget everything when you leave the page.'),
    h('p', {}, h('button', { class: 'link', onclick: () => { if (confirm('Clear all demo data in this browser?')) { store.clearAll(); location.href = 'index.html'; } } }, 'Reset the demo'))));
  window.addEventListener('offline', showOffline);
  if (navigator.onLine === false) showOffline();
}
function showOffline() {
  if (!$('#offline')) $('main').prepend(h('div', { id: 'offline', class: 'note warn', role: 'status' }, 'You are offline. Pages already open keep working because the model runs in your browser.'));
}

/** Shows a problem to the person instead of failing silently. */
export function fail(err, where = $('main')) {
  console.error(err);
  where.prepend(h('div', { class: 'note bad', role: 'alert' }, 'Something went wrong: ' + (err?.message ?? err) + ' ', h('button', { class: 'link', onclick: () => location.reload() }, 'Reload the page')));
}
