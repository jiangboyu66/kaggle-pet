import { frame, h, $, fill, rm, pct, store, preset, ledger, clearLimits, fail, ruleTag, allBills, exampleMode, serverMode, withoutServer, useServerAgain, onLedgerChange } from '../app.js';
import { isStarter } from '../records.js';
import { openAppeal, exampleLink, refreshDonor, startGift, settle as settlePayment, redeliver, forgeConfirmation, answer, watch, madeHere as isMadeHere } from '../gateway.js';
import { isDown } from '../remote.js';
import { greetingName } from '../core/appeal.js';
import { splitCharge, giftToCover, FEE_PRESETS, RAIL_NAMES, MIN_ASK_SEN, TIP_SEN } from '../core/rules.js';
import { Ledger } from '../core/ledger.js';
import { LIMITS } from '../core/guard.js';
import { sha256Hex, randomId } from '../core/crypto.js';

frame('give.html', { donorView: true });
const app = $('#app');
const opened = Date.now();
const MAX_GIFT_SEN = 5_000_000;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let token, appeal, bill, tipOn = false, donationId, busy = false;
/**
 * What the donor chose, kept apart from the form, because the form is drawn again after every refusal, failed payment or
 * step back, and whenever the bill changes. `kind` is 'button' for a suggested amount, 'own' for one they typed (with the
 * `text` in the box), 'cover' for the rest of the bill, and 'none' once "the rest" means another sum than the one they
 * agreed to. `left` is what the bill needed when they chose. Null until they choose: then the first suggestion stands.
 */
let draft = null;
let choosing = null; // while the form is on the page: what the bill needed when it was drawn
let looking = null; // a gift made on this page that a person has to check first, and what to show once they have decided
const madeHere = (link) => !exampleMode && isMadeHere(link);
/** The fee table this link was made with. In server mode it is part of the signed link. */
const fees = () => (Object.hasOwn(FEE_PRESETS, appeal?.fees ?? '') ? FEE_PRESETS[appeal.fees] : preset());

const findBill = (id) => allBills().find((b) => b.id === id);
const totalsFor = (b) => ledger.bills()[b.id] ?? { countedSen: 0, waitingReviewSen: 0, givers: 0, shares: {} };
// A gift a person still has to check does not count towards the bill yet, so it cannot close the bill either.
const raisedFor = (b) => totalsFor(b).countedSen;
const leftFor = (b) => Math.max(0, b.totalSen - raisedFor(b));
const day = (e) => new Date(e.at).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
const tip = () => (tipOn ? TIP_SEN : 0);
const people = (n) => (n === 1 ? '1 person' : `${n} people`);

/** Puts the page together: the animal and its bill, and under it (beside it, on a wide screen) what the donor can do. */
const show = (hello, ...rest) => {
  looking = null; choosing = null;
  fill(app, exampleMode ? h('div', { class: 'note info', id: 'example-note' }, h('strong', {}, 'This is an example. '), 'The donor is made up, no link was made for it, and nothing you do here is sent or kept. Everything works: pay, go back, or say no. Reload the page to start again. ', h('a', { href: 'index.html#h-list' }, 'Back to the list')) : null,
    h('div', { class: 'donor-cols' }, hello, header(), h('div', {}, rest)));
  // The answer to a tap (a checkout, a thank-you, a refusal) can begin above the part of the page a phone shows at that moment.
  const reply = busy && app.querySelector('.donor-cols > :last-child > *');
  if (!reply) return;
  const top = reply.getBoundingClientRect().top, edge = Math.max(0, $('.masthead').getBoundingClientRect().bottom);
  if (top < edge) scrollBy(0, top - edge - 12);
};

/** A line for the donor about their own last gift. The name and the gift travel with the link; the server keeps neither. */
function greeting() {
  const mine = appeal.greet;
  if (!mine?.lastGiftSen || !mine.lastMonth) return h('p', { class: 'greeting' }, 'Thank you for giving before.');
  const y = Math.floor((mine.lastMonth - 1) / 12);
  const name = greetingName(mine.name);
  const hello = name ? `Hello ${name}${name.endsWith('.') ? '' : '.'} ` : ''; // "Hello Aina B. Thank you", not "Aina B.. Thank you"
  return h('p', { class: 'greeting' }, `${hello}Thank you for your gift of ${rm(mine.lastGiftSen)} in ${MONTH_NAMES[mine.lastMonth - y * 12 - 1]} ${y}.`);
}

function header() {
  const t = totalsFor(bill), raised = Math.min(t.countedSen, bill.totalSen), left = bill.totalSen - raised;
  const checked = bill.builtin ? 'The bill is on file as checked with the clinic.' : `The bill was checked with the clinic by ${bill.verifiedBy} on ${day({ at: bill.verifiedAt })}.`;
  return h('div', { id: 'bill-head' },
    bill.photo ? h('img', { class: 'hero-photo', src: bill.photo, alt: `${bill.animal}, a ${bill.kind}` })
      : h('div', { class: 'hero' }, h('img', { src: bill.art, width: 256, height: 256, alt: `Illustration of ${bill.animal}, a ${bill.kind}` })),
    h('h1', {}, left > 0 ? `${bill.animal} needs help with one vet bill` : `${bill.animal}’s vet bill is covered`),
    bill.story ? h('p', {}, bill.story) : null,
    bill.record ? h('p', { class: 'small', id: 'record-note' }, h('strong', {}, 'A real animal, a made-up bill. '), isStarter(bill.record) ? `${bill.animal} comes from the starter data PetFinder.my gave this competition: record ${bill.record}, from an earlier year. The bill, the clinic and the rescuer are made up for this demo, and nobody has asked for money for ${bill.animal}. Photo and details: PetFinder.my.`
      : `${bill.animal} is in a public shelter in Taiwan: record ${bill.record} of the Ministry of Agriculture’s open data. The bill, the clinic and the rescuer are made up for this demo, and the shelter has not asked for money.`) : null,
    h('p', { class: 'small muted' }, `${bill.need}: ${rm(bill.totalSen)} at ${bill.clinic}${bill.invoiceNo ? `, invoice ${bill.invoiceNo}` : ''}. ${bill.animal} is in the care of ${bill.rescuer}. ${checked} Gifts are paid to the clinic, never to a person.`),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': raised, 'aria-label': 'Raised so far' },
      h('span', { style: `width:${((100 * raised) / bill.totalSen).toFixed(1)}%` })),
    h('p', { class: 'raised' }, left > 0 ? [h('b', {}, rm(raised)), ` raised so far${t.givers ? ` by ${people(t.givers)}` : ''}. `, h('span', {}, `${rm(left)} to go.`)] : [h('b', {}, `All ${rm(bill.totalSen)}`), ` raised${t.givers ? ` by ${people(t.givers)}` : ''}.`],
      t.waitingReviewSen ? ` Another ${rm(t.waitingReviewSen)} is waiting for a check before it counts.` : null),
    bill.updates?.length ? h('div', { class: 'note info' }, bill.updates.slice(-2).map((u) => h('p', { style: 'margin:.2rem 0' }, h('strong', {}, `${u.by}, ${day(u)}: `), u.text))) : null);
}

/** The steps one gift has been through, read from the ledger. Null if the gift was never paid. */
function tracker(id) {
  const entries = ledger.entries();
  const mine = entries.filter((e) => e.donationId === id && e.type !== 'review');
  const at = (type) => mine.find((e) => e.type === type);
  const paid = at('paid'), allocated = at('allocated'), disbursed = at('disbursed'), refunded = at('refunded'), kept = at('kept');
  if (!paid) return null;
  const b = findBill(Ledger.billOf(entries, id)) ?? bill;
  const part = Ledger.split(entries, id), net = part.gift;
  const step = (done, title, detail) => h('li', { class: done ? 'done' : 'todo' }, h('strong', {}, title), detail ? h('span', { class: 'small muted' }, ' ' + detail) : null);
  const steps = [step(true, `You gave ${rm(paid.amountSen)}`, `${day(paid)}, by ${RAIL_NAMES[paid.rail] ?? paid.rail}. ${rm(net)} for the bill after the provider’s fee`
    + (part.tip ? `, and ${rm(part.tip)} for the platform.` : '.'))];
  if (refunded) steps.push(step(true, 'Refunded to you', day(refunded)));
  else {
    steps.push(allocated ? step(true, `Assigned to ${b.animal}’s bill`, day(allocated)) : step(false, 'Waiting for a person to check it', 'Unusual gifts are checked before they are assigned to a bill.'));
    const share = ledger.bills()[b.id]?.shares[id];
    if (disbursed) {
      steps.push(step(true, `Paid to ${disbursed.payee}`, `${day(disbursed)}, reference ${disbursed.payoutRef}.`
        + (disbursed.surplusSen ? ` ${rm(disbursed.paidOutSen)} went to the clinic. ${rm(disbursed.surplusSen)} was above the bill and is held for ${b.rescuer}’s next bill.` : '')));
      const movedTo = Object.keys(Ledger.carries(entries)[b.id]?.to ?? {}).map((x) => findBill(x)?.animal ?? x);
      if (disbursed.surplusSen && movedTo.length) steps.push(step(true, `Money above ${b.animal}’s bill was used for ${movedTo.join(' and ')}’s bill`, `Both are in the care of ${b.rescuer}.`));
    } else if (kept) {
      // Final: the clinic was paid the whole bill from other gifts, so none of this one went there.
      steps.push(step(true, `Kept for ${b.rescuer}’s next bill`, `${day(kept)}. ${b.animal}’s clinic was paid in full without it, so all ${rm(net)} is held for the next checked bill in ${b.rescuer}’s care.`));
      const movedTo = Object.keys(Ledger.carries(entries)[b.id]?.to ?? {}).map((x) => findBill(x)?.animal ?? x);
      if (movedTo.length) steps.push(step(true, `Money above ${b.animal}’s bill was used for ${movedTo.join(' and ')}’s bill`, `Both are in the care of ${b.rescuer}.`));
    } else if (allocated && share === 0) {
      steps.push(step(false, `Not needed for ${b.animal}’s bill so far`, `Earlier gifts cover the bill. If that is still so when the clinic is paid, this gift is kept for ${b.rescuer}’s next bill, and this line will say so.`));
    } else {
      steps.push(step(false, `Not yet paid to ${b.clinic}`, allocated && share < net
        ? `${rm(share)} will go to the clinic. ${rm(net - share)} is above the bill and is held for ${b.rescuer}’s next bill.`
        : 'This line changes when the organisation records the payout.'));
    }
  }
  return h('ol', { class: 'tracker', 'data-donation': id }, steps);
}

/**
 * Payments made through this link that the ledger did not take as gifts and that a person has not answered yet: the
 * usual case is a payment that came in after its checkout had been closed. Newest first.
 */
function unconfirmedPayments() {
  const entries = ledger.entries(), mine = new Set(entries.filter((e) => e.type === 'pledged' && e.appealId === appeal.appealId).map((e) => e.donationId));
  return Ledger.openFlags(entries).filter((e) => e.eventId && mine.has(e.donationId) && !entries.some((x) => x.donationId === e.donationId && x.type === 'paid')).reverse();
}
const WHY_UNCONFIRMED = `A checkout left open for more than ${LIMITS.pledgeExpiresAfterMin} minutes is closed, and a payment that comes in after that is not counted by itself.`;

/** Gifts already made through this link, newest first, each with its tracker. Above them, any payment that is waiting for a person. */
function myGifts() {
  const ids = ledger.entries().filter((e) => e.type === 'pledged' && e.appealId === appeal.appealId).map((e) => e.donationId).reverse();
  const trackers = ids.map(tracker).filter(Boolean), waiting = unconfirmedPayments();
  const asked = waiting.length ? h('div', { class: 'card', id: 'payment-waiting', role: 'status' }, h('h2', {}, waiting.length === 1 ? 'One payment from this link is waiting for a person’s check' : `${waiting.length} payments from this link are waiting for a person’s check`),
    h('p', {}, `${WHY_UNCONFIRMED} Someone at the organisation will either count it for the bill or send it back. `, h('strong', {}, 'Please do not pay it again.')),
    h('ul', { class: 'small' }, waiting.slice(0, 3).map((e) => h('li', {}, `${rm(e.amountSen)}, reported on ${day(e)}. Reference `, h('span', { class: 'mono' }, e.donationId))))) : null;
  if (!trackers.length) return asked;
  return [asked, h('div', { class: 'card' }, h('h2', {}, trackers.length === 1 ? 'Where your gift is now' : 'Where your gifts are now'), trackers.slice(0, 3),
    h('p', { class: 'small muted' }, trackers.length > 3 ? `Showing your latest 3 of ${trackers.length} gifts. ` : null, serverMode ? 'Read from the ledger on the server.' : 'Read from the ledger. In this demo the ledger lives in this browser.'))];
}

const blocked = (reasons) => h('div', { class: 'note bad', role: 'alert' }, reasons.join(' '),
  h('p', { class: 'small', style: 'margin:.4rem 0 0' }, 'Trying the demo? This is the abuse protection at work. ', serverMode
    ? 'The counters are kept on the server, where a page cannot clear them. A limit on a link is lifted by a new appeal link. A limit on a device lifts by itself: within ten minutes for attempts, within an hour for failed payments.'
    : [h('button', { class: 'link', onclick: () => { clearLimits(); chooser(h('div', { class: 'note ok', role: 'status' }, 'Limits cleared for this browser. In a real deployment the counters are kept on a server, where a visitor cannot clear them.')); } }, 'Clear the limits in this browser'),
      ' to carry on.']));

function otherBills() {
  // Bills of the same rescuer come first.
  return allBills().filter((b) => b.status === 'verified' && b.id !== bill.id && leftFor(b) > 0).sort((x, y) => (y.rescuer === bill.rescuer) - (x.rescuer === bill.rescuer));
}
/** Another bill is another gift: what was chosen for the first one does not carry over. */
const billButtons = (list) => h('div', { class: 'stack' }, list.map((b) => h('button', { type: 'button', onclick: () => { bill = b; donationId = undefined; draft = null; tipOn = false; chooser(); scrollTo(0, 0); } },
  h('img', { class: b.photo ? 'thumb' : 'thumb art', src: b.photo ?? b.art, width: 64, height: 64, alt: '' }), h('span', {}, h('strong', {}, `${b.animal}: `), `${b.need}. ${rm(leftFor(b))} to go`))));

/**
 * The two ways out, each one tap and recorded on the ledger. "Not this time" closes this ask without a gift, so nobody
 * waits for an answer. "Don't ask me again" takes the donor off every future list.
 */
function optOut() {
  const box = h('div', { class: 'optout', role: 'group', 'aria-label': 'If you would rather not give' });
  const gone = () => Ledger.optedOut(ledger.entries()).has(appeal.donorId);
  const skipped = () => Ledger.skipped(ledger.entries()).has(appeal.appealId);
  // Each answer is a row of its own, large enough for a thumb, with what it does written under it.
  const tap = (label, kind, meaning) => h('button', { type: 'button', 'aria-label': label, 'aria-describedby': 'means-' + kind, onclick: async () => {
    const all = [...box.querySelectorAll('button')];
    for (const b of all) b.disabled = true;
    try { await answer({ token, appeal, kind }); draw(); box.querySelector('p')?.focus({ preventScroll: true }); } catch (err) { for (const b of all) b.disabled = false; fail(err, app); }
  } }, h('b', {}, label), h('span', { id: 'means-' + kind }, meaning));
  const said = (...words) => h('p', { tabindex: -1, role: 'status' }, words);
  const never = () => tap('Don’t ask me again', 'optout', 'Takes you off every future list. You can take it back here.');
  const draw = () => fill(box, gone() ? [said('You asked not to be contacted again, and that is on record. This link keeps working if you ever want to give.'),
    tap('You may contact me after all', 'optin', 'For a tap by mistake, or a change of mind.')]
    : skipped() ? [said('You said “not this time”, and that is on record: nobody will remind you about this bill. This link keeps working if you change your mind.'), never()]
      : [tap('Not this time', 'skip', 'Closes this request only. You may be asked again in a later month.'), never()]);
  draw();
  return box;
}

function covered(message) {
  const others = otherBills();
  show(greeting(), message, myGifts(), h('div', { class: 'card' },
    h('h2', {}, 'This bill needs nothing more'),
    h('p', {}, `Thank you to everyone who gave. No more gifts are taken for ${bill.animal}.`),
    others.length ? [h('p', {}, 'These bills still need help:'), billButtons(others)] : h('p', { class: 'muted' }, 'Every bill on file is covered.')), optOut());
}

function chooser(message) {
  const left = leftFor(bill);
  if (left <= 0) return void covered(message);
  const top = appeal.ladder[appeal.ladder.length - 1];
  const cover = giftToCover(left, fees(), tip());
  // No button asks for more than the bill still needs: an amount at or above that becomes "covers the rest of the bill".
  // A bill can fill up between the day a link is made and the day it is opened, so this is worked out here, each time.
  const under = appeal.ladder.filter((sen) => sen < cover);
  // Otherwise "cover the rest" is offered when it is within reach of what this donor is being asked for.
  const offerCover = cover <= MAX_GIFT_SEN && (under.length < appeal.ladder.length || cover <= 3 * top);
  /** The line that tells the donor what became of their choice, where the page could not simply keep it. */
  let changed = null;
  const custom = h('input', { type: 'number', id: 'custom', min: MIN_ASK_SEN / 100, max: MAX_GIFT_SEN / 100, step: 1, inputmode: 'decimal', placeholder: 'Other amount (RM)', 'aria-label': 'Other amount in RM', style: 'width:100%' });
  const info = h('p', { class: 'small muted' });
  const pay = h('button', { class: 'primary cta' }, 'Give');
  const options = [...under.map((sen) => ({ kind: 'button', sen, label: rm(sen) })), ...(offerCover ? [{ kind: 'cover', sen: cover, label: `${rm(cover)} covers the rest of the bill` }] : [])];
  const buttons = options.map((o) => h('button', { type: 'button', class: o.kind === 'cover' ? 'wide' : null, 'aria-pressed': 'false', onclick: () => { custom.value = ''; choose(o); } }, o.label, o.kind === 'cover' ? ruleTag() : null));
  const start = options[0] ?? { kind: 'none' }; // the first suggested amount, unless a smaller gift already covers the bill
  const none = { kind: 'none' };
  let lastButton = start;
  const tipBox = h('input', { type: 'checkbox', id: 'tip', checked: tipOn });
  tipBox.onchange = () => { tipOn = tipBox.checked; chooser(); $('#tip')?.focus({ preventScroll: true }); };
  /** The donor's own doing: it is written down, and holds until they change it. */
  const choose = (o, text) => { draft = { kind: o.kind, sen: o.sen, text, left }; $('#amount-note')?.remove(); pick(draft); };
  /** What to show as chosen when the form is drawn: what the donor chose before, and never another sum in its place without a word. */
  function kept() {
    if (!draft) return start;
    if (draft.kind === 'none') return none;
    if (draft.kind === 'own') { custom.value = draft.text; return draft; }
    const same = options.find((o) => o.sen === draft.sen);
    if (same) return same;
    if (draft.kind === 'cover') {
      const was = draft.sen, rest = options.find((o) => o.kind === 'cover');
      // They ticked or unticked the platform's share themselves: the rest of the bill is still what they want to cover.
      if (rest && draft.left === left) { changed = `Covering the rest of the bill takes ${rm(cover)} ${tipOn ? 'with' : 'without'} the platform’s ${rm(TIP_SEN)}, because the provider’s fee is on the whole payment. Before it was ${rm(was)}.`; draft = { ...rest, left }; return rest; }
      changed = `You chose to cover the rest of the bill with ${rm(was)}. The bill has changed since then, so that amount no longer fits. Please choose again.`;
      draft = { kind: 'none' };
      return none;
    }
    // The bill needs less than the amount they chose, so no button carries it any more. It is still their amount.
    custom.value = String(draft.sen / 100);
    changed = `Your ${rm(draft.sen)} is kept. ${bill.animal}’s bill needs less than that now, and the line below says where the rest goes.`;
    return draft;
  }
  function pick({ kind, sen }) {
    if (kind === 'button' || kind === 'cover') lastButton = { kind, sen };
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(kind !== 'none' && options[i].sen === sen)));
    if (kind === 'none') { pay.disabled = true; pay.textContent = 'Choose an amount'; return void fill(info); }
    const valid = Number.isInteger(sen) && sen >= MIN_ASK_SEN && sen <= MAX_GIFT_SEN;
    pay.disabled = !valid;
    if (!valid) { pay.textContent = 'Give'; return void fill(info, `Enter an amount between ${rm(MIN_ASK_SEN)} and ${rm(MAX_GIFT_SEN)}.`); }
    const c = splitCharge(sen, tip(), fees()), net = c.giftNetSen;
    pay.textContent = `Give ${rm(c.chargedSen)}`;
    fill(info, `Pay by ${c.rail.name}.`, ruleTag(), ` The provider keeps ${rm(c.feeSen)} (${pct(c.rail.feeShare)}). `,
      net > left ? `${rm(left)} covers the rest of ${bill.animal}’s bill. The other ${rm(net - left)} is held for ${bill.rescuer}’s next bill.`
        : `${rm(net)} goes to ${bill.animal}’s bill.${net === left ? ' That covers the rest of it.' : ''}`,
      tipOn ? ` ${rm(c.tipNetSen)} goes to the platform.` : null);
  }
  // An emptied box goes back to the amount that was selected before, so the button never stays switched off.
  custom.oninput = () => (custom.value.trim() === '' ? choose(lastButton) : choose({ kind: 'own', sen: Math.round(Number(custom.value) * 100) }, custom.value));
  const now = kept();
  show(greeting(), message, myGifts(), h('div', { class: 'card' },
    h('h2', {}, 'Choose an amount'), h('div', { class: 'amounts' }, buttons), custom,
    h('label', { class: 'check', for: 'tip' }, tipBox, ` Add ${rm(TIP_SEN)} for the platform that keeps this running`),
    changed ? h('p', { class: 'note info', id: 'amount-note', role: 'status' }, changed) : null,
    info, pay,
    h('p', { class: 'small muted' }, 'This is a demo checkout. No real money moves.')), optOut());
  pick(now);
  choosing = left;
  // What is on the button when they press it is what they chose, also when it was the page's own first suggestion.
  pay.onclick = () => { if (!draft && now.sen) draft = { ...now, left }; startPayment(); };
}

async function startPayment() {
  if (busy) return; // a second click while the first is in flight does nothing
  busy = true;
  try {
    if (leftFor(bill) <= 0 || !draft?.sen) return void chooser(); // the bill was covered while this page was open
    donationId ??= randomId('don');
    const started = await startGift({ token, appeal, bill, giftSen: draft.sen, tip: tipOn, donationId, secondsOnPage: (Date.now() - opened) / 1000, feePreset: fees() });
    if (started.blocked) { donationId = undefined; return void chooser(blocked(started.blocked)); }
    await checkout(started.payment);
  } catch (err) {
    donationId = undefined; // whatever happened to this try, the next one is a new pledge
    if (err.code === 'covered' || err.code === 'closed') { bill = findBill(bill.id) ?? bill; return void chooser(h('div', { class: 'note info', role: 'status' }, err.message + ' Nothing was taken.')); }
    if (isDown(err)) return void chooser(h('div', { class: 'note bad', role: 'alert' }, 'The server did not answer, so your gift was not started and nothing was taken. Try again in a moment.'));
    fail(err, app);
  } finally { busy = false; }
}

async function qr(text) {
  const bits = await sha256Hex(text);
  const n = 21, cells = [];
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = Math.floor(i / n);
    const corner = (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
    if (!corner && parseInt(bits[(i * 7) % 64], 16) % 2 === 1) cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
  }
  const eye = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3"/>`;
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': 'Sandbox QR code, not scannable' });
  box.innerHTML = `<svg viewBox="-1 -1 23 23" shape-rendering="crispEdges" fill="#111">${cells.join('')}${eye(0, 0)}${eye(14, 0)}${eye(0, 14)}</svg>`; // built from hex digits only
  return box;
}

async function checkout(payment, resumed) {
  // A gift that was flagged when it was pledged is not assigned to the bill until a person has looked at it.
  const held = ledger.entries().some((e) => e.type === 'review' && e.donationId === payment.intentId && !e.eventId && !e.resolvesSeq);
  const settle = async (outcome, cancelled) => {
    if (busy) return;
    busy = true;
    try {
      const leftBefore = leftFor(bill);
      await settlePayment({ token, appeal, bill, payment, outcome, cancelled, held });
      if (outcome === 'failed') {
        donationId = undefined;
        if (cancelled) return void chooser(h('div', { class: 'note info', role: 'status' }, 'That payment was cancelled. Nothing was taken.'));
        return void chooser(h('div', { class: 'note bad', role: 'alert' }, 'The payment did not go through. Nothing was taken. You can try again.'));
      }
      donationId = undefined; draft = null; tipOn = false; // the next gift from this page is a new donation
      receipt(payment, leftBefore);
    } catch (err) {
      // No answer is not a "no": the server may or may not have recorded the payment, and this page must not guess.
      if (isDown(err)) return void show(null, h('div', { class: 'note bad', role: 'alert' }, h('strong', {}, 'The server did not answer. '),
        'This page does not know whether your payment was recorded, so it shows it as neither. A payment is recorded once at most: checking again cannot charge you twice.',
        h('div', { class: 'row', style: 'margin-top:.6rem' }, h('button', { onclick: () => location.reload() }, 'Check again'))));
      fail(err, app);
    } finally { busy = false; }
  };
  const railName = RAIL_NAMES[payment.rail] ?? payment.rail;
  const started = resumed ? h('div', { class: 'note warn', role: 'status' }, `You started this payment at ${new Date(payment.createdAt).toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' })} and did not finish it. Finish it here, or go back and change it.`) : null;
  if (payment.checkout?.kind === 'billplz') {
    // The checkout is Billplz's own sandbox page. The link is remembered here so the donor finds their page again afterwards.
    store.set('return:' + payment.intentId, token);
    return void show(null, h('div', { class: 'card' },
      h('h2', {}, `Pay ${rm(payment.amountSen)} through Billplz’s sandbox`), started,
      h('div', { class: 'note info' }, 'This leaves the demo for a test page run by Billplz, a Malaysian payment provider. It is their sandbox: no real money moves there either, and you need no bank account. Choose any test bank and approve.'),
      h('div', { class: 'row' }, h('a', { href: payment.checkout.url, rel: 'noopener' }, h('button', { class: 'primary', type: 'button' }, 'Continue to Billplz’s sandbox'))),
      h('p', { class: 'small muted', style: 'margin:.8rem 0 0' }, 'When Billplz sends you back, this page shows your gift once Billplz has confirmed it to the server. A checkout left open is closed after 30 minutes.')));
  }
  show(null, h('div', { class: 'card' },
    h('h2', {}, `Pay ${rm(payment.amountSen)} by ${railName}`), started,
    payment.rail === 'duitnow_qr' ? await qr(payment.checkout.payload) : h('p', { class: 'muted' }, 'A real checkout would send you to your bank here.'),
    h('div', { class: 'note info' }, serverMode ? 'Sandbox: there is no bank on the other side. Use the buttons to tell the simulated bank what to do. The bank is on the server: it signs the outcome with a key this page never sees, and only that signed outcome is recorded.'
      : 'Sandbox: there is no bank on the other side. Use the buttons to play the bank’s part.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary grow', onclick: () => settle('succeeded') }, 'Simulate: payment succeeded'),
      h('button', { class: 'grow', onclick: () => settle('failed') }, 'Simulate: payment failed')),
    h('p', { style: 'margin:.8rem 0 0' }, h('button', { class: 'link', onclick: () => settle('failed', true) }, 'Go back and change the amount'))));
}

const DISPLAY = 'Literata, Georgia, "Times New Roman", serif'; // the headings' face; the page has loaded it by the time a card is drawn
/** Draws the brand's bow, the same shape the stylesheet carries, with its top left corner at (x, y). */
function drawMark(g, x, y, side) {
  g.save(); g.translate(x, y); g.scale(side / 32, side / 32);
  g.fillStyle = '#ffd23f'; g.beginPath(); g.roundRect?.(0, 0, 32, 32, 9); g.fill();
  g.translate(16, 16.4); g.scale(1.12, 1.12); g.translate(-16, -16.6);
  g.strokeStyle = '#0b4a30'; g.lineWidth = 2.5; g.lineCap = g.lineJoin = 'round';
  for (const d of ['M16 15.2C13 9.2 6.6 9.4 7 14c.4 4.2 6 4 9 1.2Z', 'M16 15.2c3-6 9.4-5.8 9-1.2-.4 4.2-6 4-9 1.2Z', 'M16 15.2 12.2 23.4M16 15.2l3.8 8.2']) g.stroke(new Path2D(d));
  g.fillStyle = '#0b4a30'; g.beginPath(); g.arc(16, 15.2, 2.3, 0, 2 * Math.PI); g.fill();
  g.restore();
}
/**
 * A picture the donor can keep or share. It holds one of the site's own public-domain photographs or, for a bill that
 * somebody added, the drawn animal: a photo someone uploaded is never put into a file that leaves the page.
 */
function thankYouCard(b, isCovered) {
  const size = 1080, top = 600, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), t = totalsFor(b);
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#fff0bd'; g.fillRect(0, 0, size, top);
  const save = h('button', { disabled: true, onclick: () => { const a = h('a', { href: c.toDataURL('image/png'), download: `thank-you-${b.animal.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png` }); document.body.append(a); a.click(); a.remove(); } }, 'Download the card');
  // The page has shown the same picture already, so it is at hand. The card can be saved once it is drawn, or without it if it cannot be had.
  const pic = new Image();
  pic.onload = () => {
    const w = pic.naturalWidth, hgt = pic.naturalHeight;
    if (b.stock) { const cut = Math.min(hgt, (w * top) / size); g.drawImage(pic, 0, (hgt - cut) * 0.3, w, cut, 0, 0, size, top); } else g.drawImage(pic, size / 2 - 220, 80, 440, 440);
    save.disabled = false;
  };
  pic.onerror = () => { save.disabled = false; };
  pic.src = b.stock ? b.photo : b.art;
  g.textAlign = 'center'; g.fillStyle = '#101411';
  g.font = `600 78px ${DISPLAY}`; g.fillText(isCovered ? `${b.animal}’s vet bill is paid for` : `I chipped in for ${b.animal}`, size / 2, 724, size - 140);
  g.font = '42px system-ui, sans-serif'; g.fillStyle = '#59605a';
  g.fillText(isCovered ? `${people(t.givers)} covered ${rm(b.totalSen)}. I was one of them.` : `${rm(Math.max(0, b.totalSen - t.countedSen))} of the ${rm(b.totalSen)} vet bill is still to go.`, size / 2, 800, size - 140);
  g.fillText(b.need, size / 2, 862, size - 140);
  // The brand: the bow and the name, centred as one line.
  g.font = `600 48px ${DISPLAY}`; g.fillStyle = '#101411';
  const name = 'Second Gift', mark = 60, gap = 18, x0 = (size - (mark + gap + g.measureText(name).width)) / 2;
  drawMark(g, x0, 966 - 47, mark); g.textAlign = 'left'; g.fillText(name, x0 + mark + gap, 966); g.textAlign = 'center';
  g.font = '28px system-ui, sans-serif'; g.fillStyle = '#59605a'; g.fillText(b.record ? 'Demo. The bill is fictional.' : 'Demo. The animal and the bill are fictional.', size / 2, 1026);
  c.className = 'card-art'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Thank-you card for ${b.animal}`);
  return h('div', { class: 'card' }, h('h2', {}, 'A card to keep or share'), c,
    h('div', { class: 'row', style: 'margin-top:.8rem' }, save,
      h('span', { class: 'small muted' }, `Drawn in your browser from ${b.stock ? 'a public-domain photo' : 'the illustration'} and the bill’s own figures.`)));
}

/**
 * The figures of a receipt, all read from the ledger as it is now, so a receipt that stays open follows its gift: from
 * waiting for a check to assigned, and on to the clinic, the next bill or back to the donor.
 */
function receiptFacts(id) {
  const entries = ledger.entries(), state = Ledger.stateOf(entries, id), at = (type) => entries.find((e) => e.donationId === id && e.type === type);
  const paid = at('paid'), { gift: net, tip: forPlatform } = Ledger.split(entries, id), b = findBill(Ledger.billOf(entries, id)) ?? bill, next = `Held for ${b.rescuer}’s next bill`;
  const share = Math.min(net, ledger.bills()[b.id]?.shares[id] ?? net), out = at('disbursed');
  const [status, goes] = {
    paid: ['paid, waiting for a person’s check', [['For the bill, once checked', net]]],
    allocated: ['paid and assigned to the bill, not yet paid to the clinic', [['For the bill', share], [next, net - share]]],
    disbursed: [`paid out to ${out?.payee} on ${out ? day(out) : ''}`, [['Paid to the clinic', out?.paidOutSen ?? share], [next, out?.surplusSen ?? 0]]],
    kept: ['kept for the next bill: the clinic was paid in full without it', [['For the bill', 0], [next, net]]],
    refunded: ['refunded', [['Given back to you', paid.amountSen]]],
  }[state] ?? [state, []];
  return h('dl', { class: 'why', id: 'receipt-facts', 'data-donation': id }, [['You paid', rm(paid.amountSen)], ['Provider fee', rm(paid.feeSen)],
    ...goes.filter(([words, sen], i) => i === 0 || sen > 0).map(([words, sen]) => [words, rm(sen)]),
    ...(forPlatform && state !== 'refunded' ? [['For the platform', rm(forPlatform)]] : []),
    ['Ledger entry', `#${paid.seq} ${paid.hash.slice(0, 10)}`], ['Status', status], ['Receipt', 'DEMO, not a tax receipt']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
}

/** What the donor sees after paying. It is written from the ledger, so a gift that had to be checked first shows what was decided. */
function receipt(payment, leftBefore) {
  const entries = ledger.entries(), state = Ledger.stateOf(entries, payment.intentId), held = state === 'paid', returned = state === 'refunded';
  const entry = entries.find((e) => e.donationId === payment.intentId && e.type === 'paid');
  // Only the ledger can say that a gift was received. Without its "paid" line there is no receipt and no thank-you card,
  // whatever the bank's page said: the payment is a question for a person, and the donor is told exactly that.
  if (!entry) return void unconfirmed(payment);
  const net = Ledger.split(entries, payment.intentId).gift;
  // Someone else's gift covered the bill between this donor opening the checkout and paying. Nothing of this gift is
  // needed there, and the donor is told so in plain words, not thanked for bringing the bill "RM 0 closer".
  // The ledger says so itself: the gift is assigned and the bill has no room for any of it, or it is already set aside.
  const spare = !held && !returned && (state === 'kept' || leftBefore <= 0 || (state === 'allocated' && ledger.bills()[bill.id]?.shares[payment.intentId] === 0));
  const closed = !held && !returned && !spare && leftBefore > 0 && net >= leftBefore;
  const again = h('div', {});
  const others = otherBills();
  show(null, h('div', { class: 'card' },
    h('h2', {}, returned ? 'Your gift was given back.' : held ? 'Thank you. Your gift is waiting for a quick check.'
      : closed ? `🎉 You covered the rest of ${bill.animal}’s bill. Thank you.`
      : spare ? `Thank you. ${bill.animal}’s bill was covered while you were paying.`
      : `Thank you. ${bill.animal} is ${rm(Math.min(net, leftBefore))} closer.`),
    returned ? h('div', { class: 'note info' }, 'Somebody looked at this gift and sent it back. None of it was used.')
      : held ? h('div', { class: 'note warn' }, 'This gift was flagged for a person to look at before it is assigned to the bill.')
      : spare ? h('p', { id: 'spare-gift' }, `Another gift reached ${bill.animal}’s bill first. Yours is on the ledger and is not sent to ${bill.clinic}: once that clinic has been paid, all of it is kept for the next checked bill in ${bill.rescuer}’s care. Come back to this link to see where it goes.`)
      : h('p', {}, `Your gift is on the ledger, where ${bill.rescuer} and the organisation can see it. Come back to this link to follow it until ${bill.clinic} is paid.`),
    tracker(payment.intentId),
    receiptFacts(payment.intentId),
    h('p', { class: 'small muted' }, !serverMode ? 'In this demo the ledger is kept in this browser, so the fundraiser’s pages show this gift only when opened in the same browser. A real deployment keeps it on a server.'
      : madeHere(token) ? 'The ledger is kept on the server. The fundraiser’s pages show this gift within a few seconds.'
      : 'The ledger is kept on the server. The fundraiser’s pages, on the device where this link was made, show this gift within a few seconds.'),
    madeHere(token) ? h('div', { class: 'row' }, h('a', { href: 'ledger.html' }, h('button', { class: 'primary', type: 'button' }, 'See it in the ledger'))) : null,
    payment.checkout?.kind === 'billplz' ? null : h('details', { class: 'tests' }, h('summary', {}, 'For reviewers: test the safeguards'),
      h('p', { class: 'small muted' }, 'Payment providers sometimes deliver the same confirmation twice. This has the simulated bank send it again.'),
      h('button', { id: 'test-again', onclick: async () => {
        try {
          const r = await redeliver({ token, payment });
          fill(again, h('div', { class: 'note ok', role: 'status' }, `Delivered the same payment callback again: ${r.status}. Ledger entries before ${r.before}, after ${r.after}. Nothing was counted twice.`));
        } catch (err) { fill(again, h('div', { class: 'note bad', role: 'alert' }, err.message)); }
      } }, 'Test: deliver the callback again'),
      h('p', { class: 'small muted', style: 'margin-top:.8rem' }, serverMode ? 'A page must not be able to say “I was paid” by itself. This sends the server a confirmation this page made up, for a hundred times the amount, signed with a key of its own.'
        : 'A page must not be able to say “I was paid” by itself. This hands the ledger a confirmation made up here, for a hundred times the amount, signed with the wrong key. (In browser-only mode the right key is in the page too, so this shows the check and not real protection. On a server the key never leaves it.)'),
      h('button', { id: 'test-forge', onclick: async () => {
        try {
          const r = await forgeConfirmation({ token, payment });
          fill(again, h('div', { class: 'note ' + (r.refused && r.before === r.after ? 'ok' : 'bad'), role: 'status' }, r.refused ? `Refused: “${r.refused}” Ledger entries before ${r.before}, after ${r.after}. Nothing was recorded.` : 'The made-up confirmation was accepted. That should never happen.'));
        } catch (err) { fill(again, h('div', { class: 'note bad', role: 'alert' }, err.message)); }
      } }, 'Test: send a made-up confirmation'), again)),
    held || returned ? null : thankYouCard(bill, closed),
    closed && others.length ? h('div', { class: 'card' }, h('h2', {}, 'Other bills still need help'), billButtons(others)) : null);
  if (held) looking = { id: payment.intentId, again: () => receipt(payment, leftBefore) };
}

/** For a payment the ledger did not take as a gift: what happened, what happens next, and what not to do. */
function unconfirmed(payment) {
  const flagged = unconfirmedPayments().some((e) => e.donationId === payment.intentId);
  show(null, h('div', { class: 'card', id: 'unconfirmed', role: 'alert' },
    h('h2', {}, flagged ? 'Your payment came in, but it is not counted yet.' : 'This payment is not confirmed.'),
    h('p', {}, flagged ? `${WHY_UNCONFIRMED} Yours is on the ledger as a question for a person at the organisation, who will either count it for ${bill.animal}’s bill or send it back.`
      : `The ledger has no payment for this checkout, so nothing is counted for ${bill.animal}’s bill.`),
    h('p', {}, h('strong', {}, 'Please do not pay again. '), 'If you ask the organisation about it, give this reference:'),
    h('div', { class: 'linkbox mono' }, payment.intentId),
    h('dl', { class: 'why' }, [['Amount', rm(payment.amountSen)], ['Status', flagged ? 'waiting for a person’s check, not counted' : 'not confirmed, not counted'], ['Receipt', 'none: a receipt is written only for a payment the ledger has confirmed']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
    h('div', { class: 'row' }, h('button', { onclick: () => location.reload() }, 'Check again'))));
}

function noToken(message) {
  const list = store.get('appeals', []), bills = allBills();
  fill(app, h('div', { class: 'sheet' }, h('img', { class: 'hero-photo', src: 'img/photos/oyen.webp', width: 800, height: 600, alt: '' }), h('div', {},
    h('h1', {}, 'Donor page'), message ? h('div', { class: 'note bad', role: 'alert' }, message) : null,
    message && withoutServer ? h('div', { class: 'note warn', role: 'status' }, 'This browser is set to the browser-only demo, where a link that the server signed does not work. ',
      h('button', { class: 'link', onclick: useServerAgain }, 'Try the server again')) : null,
    h('p', {}, 'A donor reaches this page through a personal link. ', list.length ? 'These are the links made in this browser so far:' : ['Create one from ', h('a', { href: 'index.html#h-list' }, 'Who to ask'), ', or open an example with a made-up donor.']),
    list.length ? h('ul', {}, list.slice(0, 20).map((a) => h('li', {}, h('a', { href: '#t=' + a.token, onclick: () => setTimeout(() => location.reload(), 0) }, `${a.donorName ?? a.donorId}: ${bills.find((b) => b.id === a.billId)?.animal ?? a.billId}`)))) : h('a', { class: 'pill', href: 'give.html#example' }, 'Open an example'))));
}

/** The donor comes back from Billplz's sandbox. The address names the gift; the link itself was kept in this browser. */
function comingBack() {
  const back = new URLSearchParams(location.search).get('return');
  if (!back) return null;
  const kept = /^don_[a-z0-9]{6,24}$/.test(back) ? store.get('return:' + back, null) : null;
  history.replaceState(null, '', location.pathname + (kept ? '#t=' + kept : ''));
  return { donationId: back, token: kept };
}

async function init() {
  const back = comingBack();
  token = back?.token ?? (exampleMode ? await exampleLink() : new URLSearchParams(location.hash.slice(1)).get('t'));
  if (!token) return noToken(back ? 'Thank you. To see your gift, open your personal link again: this browser no longer has it.' : undefined);
  let opened;
  try { opened = await openAppeal(token); } catch (err) {
    if (isDown(err)) return void fill(app, h('h1', {}, 'This page cannot reach the server right now'), h('div', { class: 'note bad', role: 'alert' },
      'The server that keeps the ledger did not answer, so this page cannot show the bill or take a gift. Nothing has been taken from you.',
      h('div', { class: 'row', style: 'margin-top:.6rem' }, h('button', { onclick: () => location.reload() }, 'Try again'))));
    return noToken(err.message);
  }
  appeal = opened.appeal;
  bill = findBill(appeal.billId);
  const okLadder = Array.isArray(appeal.ladder) && appeal.ladder.length && appeal.ladder.every((v) => Number.isInteger(v) && v >= MIN_ASK_SEN);
  if (!bill || !okLadder) return noToken(serverMode ? 'This link points to a bill that is not on file.' : 'This link points to a bill that is not on file in this browser.');
  if (bill.status !== 'verified') return noToken('This link points to a bill that is not open for gifts.');
  watch(() => refreshDonor(token));
  if (back) {
    const state = Ledger.stateOf(ledger.entries(), back.donationId);
    if (state && state !== 'pledged') {
      bill = findBill(Ledger.billOf(ledger.entries(), back.donationId)) ?? bill;
      return void chooser(h('div', { class: 'note ' + (state === 'failed' ? 'info' : 'ok'), role: 'status' }, state === 'failed' ? 'That checkout was closed without a payment. Nothing was taken.'
        : 'Thank you. Billplz’s sandbox confirmed your payment to the server, and it is on the ledger below.'));
    }
  }
  // A checkout that was opened and left: pick it up again and do not start a second pledge.
  if (opened.payment) {
    bill = findBill(Ledger.billOf(ledger.entries(), opened.payment.intentId)) ?? bill;
    donationId = opened.payment.intentId;
    // The amount and the platform's share are on the ledger, so that going back from here finds them as they were left.
    const pledged = ledger.entries().find((e) => e.donationId === donationId && e.type === 'pledged');
    if (pledged) { tipOn = !!pledged.tipSen; draft = { kind: 'button', sen: pledged.amountSen - (pledged.tipSen ?? 0), left: leftFor(bill) }; }
    if (back && opened.payment.checkout?.kind === 'billplz') {
      waitingFor = back.donationId;
      return void show(null, h('div', { class: 'card' }, h('h2', {}, 'Waiting for Billplz’s sandbox'),
        h('p', {}, 'Billplz has not confirmed a payment for this gift to the server yet. If you approved it, this page will show it within a minute. If you did not, nothing was taken.'),
        h('div', { class: 'row' }, h('a', { href: opened.payment.checkout.url, rel: 'noopener' }, h('button', { type: 'button' }, 'Back to Billplz’s sandbox')), h('button', { onclick: () => location.reload() }, 'Check again'))));
    }
    return checkout(opened.payment, true);
  }
  chooser();
}
let waitingFor = null; // a gift this page is waiting to hear about from Billplz
window.addEventListener('hashchange', () => location.reload());
// A payout, an update or a gift may be recorded elsewhere while this page is open: refresh what shows it.
onLedgerChange(() => {
  if (!appeal || !bill) return;
  if (waitingFor && Ledger.stateOf(ledger.entries(), waitingFor) !== 'pledged') return void location.reload();
  bill = findBill(bill.id) ?? bill;
  if (looking && Ledger.stateOf(ledger.entries(), looking.id) !== 'paid') return void looking.again();
  // The form rests on what the bill still needs. Somebody else's gift changes that while this donor is still choosing.
  if (choosing !== null && choosing !== leftFor(bill) && !busy) {
    const typing = document.activeElement?.id === 'custom', needs = leftFor(bill);
    chooser(h('div', { class: 'note info', id: 'bill-changed', role: 'status' }, needs > 0 ? `${bill.animal}’s bill changed while you were here: ${rm(needs)} is still needed.` : 'The rest of this bill was covered while you were here. Nothing was taken from you.'));
    if (typing) $('#custom')?.focus({ preventScroll: true });
    return;
  }
  $('#bill-head')?.replaceWith(header());
  const figures = $('#receipt-facts');
  figures?.replaceWith(receiptFacts(figures.dataset.donation));
  app.querySelectorAll('ol.tracker').forEach((el) => { const fresh = tracker(el.dataset.donation); if (fresh) el.replaceWith(fresh); });
});
init().catch((err) => fail(err, app));
