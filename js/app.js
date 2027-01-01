// Shared state and page chrome for the demo.
// In browser-only mode everything, the ledger included, is kept in this browser's localStorage.
// In server mode (config.js names a server) the ledger is the server's; donor lists and settings still stay here.
// A visitor whom the server does not answer can choose the browser-only demo for a while. Nothing switches by itself.
import { API_BASE } from '../config.js';
import { Api, RemoteLedger, isDown } from './remote.js';
import { checkModel } from './core/model.js';
import { Ledger } from './core/ledger.js';
import { SandboxProvider, SANDBOX_PAYEE, DELIVERY_TOLERANCE_MS } from './core/payments.js';
import { RateLimiter, LIMITS } from './core/guard.js';
import { FEE_PRESETS } from './core/rules.js';
import { monthIndex } from './core/features.js';
import { randomId } from './core/crypto.js';
import { makeStore } from './core/store.js';
import { DEMO_BILLS } from './demo.js';
import { recordOf } from './records.js';

const hasServer = typeof API_BASE === 'string' && /^https?:\/\/[^/]+/.test(API_BASE);
// The visitor's own choice to do without the server for now, made with a button on the "Not connected" note.
// It is kept on this device, ends by itself after 12 hours, and is said at the top and in the footer of every page.
const CHOICE = 'second-gift:browser-only-until', CHOICE_HOURS = 12;
const choiceUntil = () => { try { return Number(localStorage.getItem(CHOICE)) || 0; } catch { return 0; } };
/**
 * True on the example of a donor page (give.html#example). The example runs on its own: its donor is made up, everything
 * it does is held in the memory of that one page, and no request is sent. So looking at it makes no link, uses up
 * nobody's place on the list and adds nothing to any record.
 */
export const exampleMode = /\/give(\.html)?$/.test(location.pathname) && location.hash === '#example';
/** True when this site has a server and the visitor chose the browser-only demo instead, for now. */
export const withoutServer = hasServer && !exampleMode && choiceUntil() > Date.now();
/** True when this copy of the site keeps its ledger on a server. */
export const serverMode = hasServer && !withoutServer && !exampleMode;
function useBrowserOnly() {
  try { localStorage.setItem(CHOICE, String(Date.now() + CHOICE_HOURS * 3_600_000)); } catch { return; }
  location.reload();
}
/** Ends that choice. What was done in the browser-only demo stays in this browser, apart from the server's ledger. */
export function useServerAgain() {
  try { localStorage.removeItem(CHOICE); } catch { /* nothing was kept */ }
  location.reload();
}
export const api = serverMode ? new Api(API_BASE.replace(/\/+$/, '')) : null;

// In browser-only mode links and payment callbacks are signed in the browser, so this key is public by design:
// it shows the checks working, it does not protect anything. In server mode the key is on the server and this one is unused.
export const DEMO_SECRET = 'second-gift-public-demo-key';
// The two modes keep their data apart, so switching a site from one to the other never mixes them.
const NS = serverMode ? 'second-gift:s1:' : 'second-gift:v1:';

let usable = true;
try { localStorage.setItem(NS + 'probe', '1'); localStorage.removeItem(NS + 'probe'); } catch { usable = false; }

export const store = makeStore(usable && !exampleMode ? localStorage : null, NS);

/**
 * A date where the person is, as 'YYYY-MM-DD'. Date.toISOString() gives the date in UTC instead, which is still
 * yesterday until 08:00 in Malaysia.
 */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const today = () => localDate();
export const todayMonth = () => monthIndex(new Date());
export const deviceId = () => { let id = store.get('device'); if (!id) { id = randomId('dev'); store.set('device', id); } return id; };
export const settings = () => ({ channel: 'email', budget: 25, preset: 'billplz_basic', mode: 'blend', typicalGift: null, responsePer100: null, fileConsent: false, ...store.get('settings', {}) });
export const preset = () => FEE_PRESETS[settings().preset] ?? FEE_PRESETS.billplz_basic;

// ---------- who a donor is, outside this browser ----------
// A gift log may tell people apart by an email address, a phone number or a name. Such an id stays in this browser. In a
// link, on the server and on the ledger the donor goes by a number made up here, and only this browser can lead it back.
// A plain donor number (D-017, 1023) says nothing about anybody and is used as it is.
const PLAIN_NUMBER = /^[A-Za-z]{0,4}[-_#]?\d{1,6}$|^M-[0-9a-z]{6}$/;
/** Makes the numbers still missing for `ids`, and gives back the way from a donor's own id to the one used outside. */
export function outsideIds(ids) {
  const known = new Map(store.get('numbers', [])), before = known.size;
  for (const id of ids) if (!PLAIN_NUMBER.test(id) && !known.has(id)) known.set(id, randomId('d'));
  if (known.size > before) store.set('numbers', [...known]);
  return (id) => known.get(id) ?? id;
}
/** The way back: from the id on the ledger to the donor's own id in this browser's gift log. */
export function insideIds() {
  const back = new Map(store.get('numbers', []).map(([id, number]) => [number, id]));
  return (id) => back.get(id) ?? id;
}

// ---------- telling pages that the ledger changed ----------
const listeners = new Set();
/** Calls `fn` whenever the ledger may have changed without this page doing it: another tab, or news from the server. */
export const onLedgerChange = (fn) => { listeners.add(fn); };
export const ledgerChanged = () => listeners.forEach((fn) => { try { fn(); } catch (err) { console.error(err); } });
if (!serverMode) window.addEventListener('storage', ledgerChanged);

// ---------- server mode: this browser's demo space ----------
/** The demo space this browser started on the server, with its key, or null. */
export const space = () => (serverMode ? store.get('space', null) : null);
let starting = null;
/**
 * One request about this browser's space, as its owner. The space is started on first need, so a visitor who only
 * looks never takes up room on the server. With `create: false` nothing is started and the answer is null.
 */
export async function adminCall(method, path, body, { create = true } = {}) {
  let sp = space();
  try {
    if (!sp) {
      if (!create) return null;
      starting ??= api.call('POST', '/api/spaces').then((made) => { const fresh = { id: made.space, adminKey: made.adminKey, createdAt: Date.now() }; store.set('space', fresh); return fresh; }).finally(() => { starting = null; });
      sp = await starting;
    }
    const answer = await api.call(method, `/api/spaces/${sp.id}${path}`, { key: sp.adminKey, body });
    serverUp();
    return answer;
  } catch (err) {
    if (err.code === 'no_space') { // removed after 30 days without use: forget it, and what pointed into it
      store.remove('space'); store.remove('appeals'); store.remove('appeals-unanswered');
      ledger.replace([]); ledgerChanged();
    }
    // No answer, or no room for one more demo space today: either way this visitor has nowhere to record anything.
    if (isDown(err) || (!sp && err.code === 'rate')) serverDown(err);
    throw err;
  }
}
async function command(op, args) {
  const answer = await adminCall('POST', '/commands', { op, args, since: ledger.head });
  if (ledger.merge(answer.entries)) ledgerChanged();
  return answer;
}
/** Fetches what is new on the server for this browser's space. True if anything was. Never starts a space. */
export async function syncLedger() {
  if (!serverMode || !space()) return false;
  const answer = await adminCall('GET', `/entries?since=${ledger.head}`, undefined, { create: false });
  Object.assign(serverInfo, { provider: answer.provider, providers: answer.providers });
  return ledger.merge(answer.entries);
}
/** What the server last said about itself. */
export const serverInfo = { down: false, provider: 'simulated', providers: ['simulated'] };

const ledgerStore = { read: () => store.get('ledger', []), append(entry) { store.set('ledger', [...store.get('ledger', []), entry]); } };
// Two tabs of this browser share one ledger. Where the browser offers Web Locks, a write in one tab waits for the other.
const lock = (fn) => (globalThis.navigator?.locks ? navigator.locks.request(NS + 'ledger', fn) : fn());
// The four demo bills count as checked from the start. Any other bill has to be submitted and verified on the ledger.
export const ledger = serverMode ? new RemoteLedger({ bills: DEMO_BILLS, command })
  : new Ledger({ store: ledgerStore, secret: DEMO_SECRET, lock, bills: DEMO_BILLS, strictBills: true, expect: { currency: 'MYR', payee: SANDBOX_PAYEE }, deliveryToleranceMs: DELIVERY_TOLERANCE_MS });

// The four demo bills show a public-domain photograph (CC0, from the WordPress Photo Directory; docs/third-party.md lists each one).
// The animals in the pictures are strangers to the stories, which are made up.
// The number says where the face is, from left (0) to right (100): that part stays in view when a page cuts the photo to a tall shape.
const DEMO_PHOTOS = { 'bill-milo': ['milo', 48], 'bill-oyen': ['oyen', 46], 'bill-bella': ['bella', 36], 'bill-kopi': ['kopi', 38] };
/** The kinds of animal a bill can be for. Each has a drawn portrait in img/ (Fluent Emoji by Microsoft, MIT licence), which stands in when a bill has no photo. */
export const KINDS = ['dog', 'puppy', 'cat', 'kitten', 'rabbit', 'bird', 'other'];
export const artOf = (kind) => `img/${KINDS.includes(kind) ? kind : 'other'}.webp`;
/** The records whose photograph is in img/animals/. The others are shown with a drawing. */
const RECORD_PHOTOS = new Set(['0aa2ce4a9', '164462023', '1c7619fdc', '27ec72a29', '5071e525c', '5c5f306fa', '5d808057a', '619dcb4e6', '6704c5fd7', '96792a909', 'ad90d4962', 'c8d27db32']);
export const recordPhoto = (id) => (RECORD_PHOTOS.has(id) ? `img/animals/${id}.webp` : null);
/**
 * Every bill on file, newest first after the demo bills. A photo someone added is kept in this browser only. `stock` is
 * true for the site's own public-domain photographs, the only ones that may go into a picture that leaves the page.
 */
export function allBills() {
  return [...ledger.registry().values()].map((b) => {
    const stock = b.builtin && DEMO_PHOTOS[b.id], record = b.builtin ? null : recordOf(b.id);
    return { ...b, record, art: artOf(b.kind), stock: !!stock, photo: stock ? `img/photos/${stock[0]}.webp` : store.get('photo:' + b.id, null) ?? recordPhoto(record), face: stock ? stock[1] : 50 };
  });
}
/**
 * The routine pass: closes checkouts that were opened and never finished, so they stop counting against a link, and
 * sets aside gifts that a bill paid in full can no longer use. Resolves to how many lines the ledger gained.
 */
export function closeStalePledges() {
  const maxAge = LIMITS.pledgeExpiresAfterMin * 60_000;
  if (!serverMode) return ledger.expirePledges(maxAge).catch(() => 0);
  // Ask the server only when this page can see something the pass would change.
  const entries = ledger.entries(), cutoff = Date.now() - maxAge;
  const due = entries.some((e) => e.type === 'pledged' && e.at < cutoff && Ledger.stateOf(entries, e.donationId) === 'pledged') || Ledger.spareGifts(entries, ledger.registry(entries)).length > 0;
  if (!space() || !due) return Promise.resolve(0);
  return ledger.expirePledges().catch(() => 0);
}

const paymentStore = {
  all: () => store.get('payments', {}),
  get(id) { return this.all()[id]; },
  set(id, p) { store.set('payments', { ...this.all(), [id]: p }); },
  values() { return Object.values(this.all()); },
};
/** The simulated bank of browser-only mode. In server mode the bank is on the server and this is not used. */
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

export const PAGES = [['index.html', 'Who to ask'], ['give.html', 'Donor page'], ['ledger.html', 'Bills and ledger'], ['about.html', 'How it works']];
export const REPO = 'https://github.com/jiangboyu66/kaggle-pet';

let donorPage = false; // true on the page a donor sees from a personal link

/**
 * Adds the demo notice, the way around the pages and the footer around <main>.
 * With `donorView` the page is what a donor sees from a personal link: no fundraiser menu, only a way back for
 * people trying the demo. The other pages pass `menu`, from ui/menu.js, which the donor's page has no use for.
 */
export function frame(active, { donorView = false, menu = null } = {}) {
  donorPage = donorView;
  const head = h('div', { class: 'masthead' },
    h('div', { class: 'demo-banner', role: 'region', 'aria-label': 'About this demo' }, h('strong', {}, 'Independent demo · Simulated payments · No money moves. '), 'Every donor, bill and clinic is fictional. Not affiliated with or operated by PetFinder.my.'),
    h('header', { class: 'top' },
      donorView ? h('span', { class: 'brand' }, 'Second Gift') : h('a', { class: 'brand', href: 'index.html' }, 'Second Gift'),
      donorView ? h('span', { class: 'small muted' }, exampleMode ? 'An example of what a donor sees. ' : 'You are seeing what a donor sees. ', h('a', { href: 'index.html' }, 'Back to the fundraiser’s pages'))
        : menu.bar), menu?.panels);
  document.body.prepend(...[head, menu?.side].filter(Boolean));
  menu?.ready(head);
  const line = (href, label) => h('li', {}, h('a', { href, rel: href.startsWith('http') ? 'noopener' : null }, label));
  document.body.append(h('footer', {}, h('div', { class: 'wrap' },
    h('div', { class: 'cols' },
      h('div', {}, h('p', { class: 'name' }, 'Second Gift'), h('p', {}, 'Ask the right past donors. Pay one checked vet bill.'),
        h('p', {}, 'An entry for the Kaggle hackathon “PetFinder.my - AI Fur Good”.')),
      donorView ? null : h('div', {}, h('h2', {}, 'Pages'), h('ul', {}, PAGES.map(([href, label]) => line(href, label)))),
      h('div', {}, h('h2', {}, 'The project'), h('ul', {}, line(REPO, 'Code on GitHub'), line(REPO + '/blob/main/docs/third-party.md', 'Photo and font credits'), donorView ? null : line('about.html#h-tests', 'How it was tested'))),
      h('button', { class: 'round up', type: 'button', 'aria-label': 'Back to the top', onclick: () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) })),
    h('div', { class: 'fine' },
      h('p', {}, 'Code: MIT. Text: CC BY 4.0. The photographs are public-domain stock pictures (CC0) with made-up stories, except those in the row of real animals: they come from PetFinder.my’s starter data for this competition, and no licence is given on them here. The bills of the real animals are made up. ',
        exampleMode ? 'This example keeps nothing.' : !store.persistent() ? 'Your browser is blocking storage, so this demo will forget everything when you leave the page.'
          : serverMode ? 'The ledger of this demo is kept on a server. Donor lists and settings stay in your browser.' : 'This demo keeps its data in your browser only.'),
      h('p', { id: 'mode-line', class: serverMode && !withoutServer ? 'live' : null }, modeLine(), withoutServer ? [' ', h('button', { class: 'link', onclick: useServerAgain }, 'Try the server again')] : null),
      h('p', {}, h('button', { class: 'link', onclick: resetDemo }, 'Reset the demo'))))));
  if (withoutServer && !donorView) {
    $('main').prepend(h('div', { id: 'without-server', class: 'note warn', role: 'status' }, h('strong', {}, 'Browser-only demo. '),
      'You chose this on this device because the server did not answer. The ledger and the bank are simulated inside this browser, and nothing here is on the server. ',
      h('button', { class: 'link', onclick: useServerAgain }, 'Try the server again')));
  }
  window.addEventListener('offline', showOffline);
  if (navigator.onLine === false) showOffline();
}
function showOffline() {
  if (!$('#offline')) $('main').prepend(h('div', { id: 'offline', class: 'note warn', role: 'status' }, serverMode
    ? 'You are offline. The ranking keeps working because the model runs in your browser, but nothing can be recorded until you are back online.'
    : 'You are offline. Pages already open keep working because the model runs in your browser.'));
}
/** One line that says which of the two modes this page is in, and what that means for what it shows. */
function modeLine() {
  if (exampleMode) return 'An example: the donor is made up, and the ledger and the bank are simulated in the memory of this page. Nothing is sent, nothing is kept, and no server has confirmed anything shown here.';
  if (withoutServer) return `Browser-only mode, chosen on this device until ${new Date(choiceUntil()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} because the server did not answer: the ledger and the bank are both simulated inside this browser. No server has confirmed anything shown here.`;
  if (!serverMode) return 'Browser-only mode: the ledger and the bank are both simulated inside this browser. No server has confirmed anything shown here.';
  if (donorPage) return 'Server mode: this link was signed by a server, and the server, not this page, records what is paid.';
  const sp = space();
  return 'Server mode: links are signed and payments are recorded by a server. ' + (sp ? `Your demo space is ${sp.id}. It is removed after 30 days without use.` : 'Your demo space is started with your first action.');
}
/** The same in a few words at the foot of the side column. */
function sideMode(state, words) { const el = $('#side-mode'); if (el) { el.className = 'side-foot ' + state; el.firstChild.textContent = words; } }
async function resetDemo() {
  if (!confirm(serverMode ? 'Clear all demo data in this browser, and delete your demo space on the server?' : 'Clear all demo data in this browser?')) return;
  if (space()) await adminCall('POST', '/delete', undefined, { create: false }).catch(() => {}); // if the server is away, it removes the space itself after 30 days
  store.clearAll();
  location.href = 'index.html';
}

/** Says at the top of the page that the server gave no answer, and what that means. Nothing is shown as recorded meanwhile. */
export function serverDown(err) {
  serverInfo.down = true;
  sideMode('down', 'The server does not answer');
  const words = err?.code === 'capacity' ? err.message
    : err?.code === 'rate' ? err.message + ' The server will not start another one for you now.'
    : err?.code === 'not_configured' ? 'The server behind this demo is not set up yet, so nothing can be recorded.'
    : 'The server that keeps the ledger cannot be reached right now. Nothing can be recorded until it answers again, and nothing will be shown as recorded.';
  // The way on without the server is offered, never taken for the visitor: it is another ledger, kept in this browser.
  const aside = store.persistent() && !donorPage ? [', or ', h('button', { class: 'link', id: 'use-browser-only', onclick: useBrowserOnly }, 'use the browser-only demo for now'),
    `: it keeps a ledger of its own in this browser for the next ${CHOICE_HOURS} hours, says so on every page, and leaves the server’s ledger as it is.`] : null;
  const note = h('div', { id: 'server-down', class: 'note bad', role: 'alert' }, h('strong', {}, 'Not connected. '), words,
    ' The ranking on “Who to ask” still works, because the model runs in your browser. ', h('button', { class: 'link', onclick: () => location.reload() }, 'Try again'), aside);
  if ($('#server-down')) $('#server-down').replaceWith(note); else $('main').prepend(note);
}
function serverUp() {
  serverInfo.down = false;
  $('#server-down')?.remove();
  sideMode('live', 'Ledger kept on a server');
  if ($('#mode-line')) $('#mode-line').textContent = modeLine();
}

/** Shows a problem to the person instead of failing silently. */
export function fail(err, where = $('main')) {
  console.error(err);
  where.prepend(h('div', { class: 'note bad', role: 'alert' }, 'Something went wrong: ' + (err?.message ?? err) + ' ', h('button', { class: 'link', onclick: () => location.reload() }, 'Reload the page')));
}
