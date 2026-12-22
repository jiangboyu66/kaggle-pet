import { frame, h, $, fill, rm, pct, store, preset, provider, ledger, withLimiter, clearLimits, deviceId, fail, ruleTag, DEMO_SECRET } from '../app.js';
import { readAppeal } from '../core/appeal.js';
import { chooseRail, giftToCover, RAIL_NAMES, MIN_ASK_SEN } from '../core/rules.js';
import { assessPledge, recordFailedPayment } from '../core/guard.js';
import { Ledger } from '../core/ledger.js';
import { sha256Hex, randomId } from '../core/crypto.js';
import { DEMO_BILLS, BILL_TOTALS } from '../demo.js';

frame('give.html');
const app = $('#app');
const opened = Date.now();
const MAX_GIFT_SEN = 5_000_000;
let appeal, bill, chosen, donationId, busy = false;

const raisedFor = (b) => ledger.bills(BILL_TOTALS)[b.id]?.netSen ?? 0;
const leftFor = (b) => Math.max(0, b.totalSen - raisedFor(b));
const day = (e) => new Date(e.at).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });

function header() {
  const raised = Math.min(raisedFor(bill), bill.totalSen), left = bill.totalSen - raised;
  return [
    h('div', { class: 'hero', role: 'img', 'aria-label': `Illustration of ${bill.animal}, a ${bill.kind}` }, bill.emoji),
    h('h1', {}, left > 0 ? `${bill.animal} needs help with one vet bill` : `${bill.animal}’s vet bill is covered`),
    h('p', {}, `${bill.need}. The bill is ${rm(bill.totalSen)} at ${bill.clinic}, looked after by ${bill.rescuer}.`),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': raised, 'aria-label': 'Raised so far' },
      h('span', { style: `width:${((100 * raised) / bill.totalSen).toFixed(1)}%` })),
    h('p', { class: 'small muted' }, left > 0 ? `${rm(raised)} raised so far. ${rm(left)} to go.` : `All ${rm(bill.totalSen)} raised.`),
  ];
}

/** The steps one gift has been through, read from the ledger. Null if the gift was never paid. */
function tracker(id) {
  const entries = ledger.entries();
  const mine = entries.filter((e) => e.donationId === id && e.type !== 'review');
  const at = (type) => mine.find((e) => e.type === type);
  const paid = at('paid'), allocated = at('allocated'), disbursed = at('disbursed'), refunded = at('refunded');
  if (!paid) return null;
  const b = DEMO_BILLS.find((x) => x.id === Ledger.billOf(entries, id)) ?? bill;
  const net = paid.amountSen - paid.feeSen;
  const step = (done, title, detail) => h('li', { class: done ? 'done' : 'todo' }, h('strong', {}, title), detail ? h('span', { class: 'small muted' }, ' ' + detail) : null);
  const steps = [step(true, `You gave ${rm(paid.amountSen)}`, `${day(paid)}, by ${RAIL_NAMES[paid.rail] ?? paid.rail}. ${rm(net)} after the provider’s fee.`)];
  if (refunded) steps.push(step(true, 'Refunded to you', day(refunded)));
  else {
    steps.push(allocated ? step(true, `Assigned to ${b.animal}’s bill`, day(allocated)) : step(false, 'Waiting for a person to check it', 'Unusual gifts are checked before they are assigned to a bill.'));
    const share = ledger.bills(BILL_TOTALS)[b.id]?.shares[id];
    if (disbursed) {
      steps.push(step(true, `Paid to ${disbursed.payee}`, `${day(disbursed)}, reference ${disbursed.payoutRef}.`
        + (disbursed.surplusSen ? ` ${rm(disbursed.paidOutSen)} went to the clinic. ${rm(disbursed.surplusSen)} was above the bill and is held for ${b.rescuer}’s next bill.` : '')));
    } else if (allocated && share === 0) {
      steps.push(step(true, `Held for ${b.rescuer}’s next bill`, `${b.animal}’s bill was already covered when this gift arrived.`));
    } else {
      steps.push(step(false, `Not yet paid to ${b.clinic}`, allocated && share < net
        ? `${rm(share)} will go to the clinic. ${rm(net - share)} is above the bill and is held for ${b.rescuer}’s next bill.`
        : 'This line changes when the organisation records the payout.'));
    }
  }
  return h('ol', { class: 'tracker', 'data-donation': id }, steps);
}

/** Gifts already made through this link, newest first, each with its tracker. */
function myGifts() {
  const ids = ledger.entries().filter((e) => e.type === 'pledged' && e.appealId === appeal.appealId).map((e) => e.donationId).reverse();
  const trackers = ids.map(tracker).filter(Boolean);
  if (!trackers.length) return null;
  return h('div', { class: 'card' }, h('h2', {}, trackers.length === 1 ? 'Where your gift is now' : 'Where your gifts are now'), trackers.slice(0, 3),
    h('p', { class: 'small muted' }, trackers.length > 3 ? `Showing your latest 3 of ${trackers.length} gifts. ` : null, 'Read from the ledger. In this demo the ledger lives in this browser.'));
}

const blocked = (reasons) => h('div', { class: 'note bad', role: 'alert' }, reasons.join(' '),
  h('p', { class: 'small', style: 'margin:.4rem 0 0' }, 'Trying the demo? This is the abuse protection at work. ',
    h('button', { class: 'link', onclick: () => { clearLimits(); chooser(h('div', { class: 'note ok', role: 'status' }, 'Limits cleared for this browser. In a real deployment the counters are kept on a server, where a visitor cannot clear them.')); } }, 'Clear the limits in this browser'),
    ' to carry on.'));

function otherBills() {
  // Bills of the same rescuer come first.
  return DEMO_BILLS.filter((b) => b.id !== bill.id && leftFor(b) > 0).sort((x, y) => (y.rescuer === bill.rescuer) - (x.rescuer === bill.rescuer));
}
const billButtons = (list) => h('div', { class: 'stack' }, list.map((b) => h('button', { type: 'button', onclick: () => { bill = b; donationId = undefined; chooser(); scrollTo(0, 0); } },
  `${b.emoji} ${b.animal}: ${b.need}. ${rm(leftFor(b))} to go`)));

function covered(message) {
  const others = otherBills();
  fill(app, header(), message, myGifts(), h('div', { class: 'card' },
    h('h2', {}, 'This bill needs nothing more'),
    h('p', {}, `Thank you to everyone who gave. No more gifts are taken for ${bill.animal}.`),
    others.length ? [h('p', {}, 'These bills still need help:'), billButtons(others)] : h('p', { class: 'muted' }, 'Every bill in this demo is covered.')));
}

function chooser(message) {
  const left = leftFor(bill);
  if (left <= 0) return void covered(message);
  const top = appeal.ladder[appeal.ladder.length - 1];
  const cover = giftToCover(left, preset());
  // Offer "cover the rest" when it is within reach of what this donor is being asked for.
  const offerCover = cover <= 3 * top && !appeal.ladder.includes(cover);
  const custom = h('input', { type: 'number', id: 'custom', min: MIN_ASK_SEN / 100, max: MAX_GIFT_SEN / 100, step: 1, inputmode: 'decimal', placeholder: 'Other amount (RM)', 'aria-label': 'Other amount in RM', style: 'width:100%' });
  const info = h('p', { class: 'small muted' });
  const pay = h('button', { class: 'primary', style: 'width:100%;font-size:1.1rem', onclick: startPayment }, 'Give');
  const options = [...appeal.ladder.map((sen) => ({ sen, label: rm(sen) })), ...(offerCover ? [{ sen: cover, label: `${rm(cover)} covers the rest of the bill`, wide: true }] : [])];
  const buttons = options.map((o) => h('button', { type: 'button', class: o.wide ? 'wide' : null, 'aria-pressed': 'false', onclick: () => { custom.value = ''; pick(o.sen); } }, o.label, o.wide ? ruleTag() : null));
  function pick(sen) {
    chosen = sen;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i].sen === sen)));
    const valid = Number.isInteger(sen) && sen >= MIN_ASK_SEN && sen <= MAX_GIFT_SEN;
    pay.disabled = !valid;
    pay.textContent = valid ? `Give ${rm(sen)}` : 'Give';
    if (!valid) return void fill(info, `Enter an amount between ${rm(MIN_ASK_SEN)} and ${rm(MAX_GIFT_SEN)}.`);
    const rail = chooseRail(sen, preset()), net = sen - rail.feeSen;
    fill(info, `Pay by ${rail.name}.`, ruleTag(), ` The provider keeps ${rm(rail.feeSen)} (${pct(rail.feeShare)}). `,
      net > left ? `${rm(left)} covers the rest of ${bill.animal}’s bill. The other ${rm(net - left)} is held for ${bill.rescuer}’s next bill.`
        : `${rm(net)} goes to ${bill.animal}’s bill.${net === left ? ' That covers the rest of it.' : ''}`);
  }
  custom.oninput = () => pick(Math.round(Number(custom.value) * 100));
  fill(app, header(), message, myGifts(), h('div', { class: 'card' },
    h('h2', {}, 'Choose an amount'), h('div', { class: 'amounts' }, buttons), custom, info, pay,
    h('p', { class: 'small muted' }, 'This is a demo checkout. No real money moves.')));
  // Start on the first suggested amount, unless a smaller gift already covers the bill.
  pick(offerCover && cover < appeal.ladder[0] ? cover : appeal.ladder[0]);
}

async function startPayment() {
  if (busy) return; // a second click while the first is in flight does nothing
  busy = true;
  try {
    if (leftFor(bill) <= 0) return void chooser(); // the bill was covered while this page was open
    donationId ??= randomId('don');
    const verdict = withLimiter((lim) => assessPledge({ deviceId: deviceId(), appealId: appeal.appealId, amountSen: chosen, ladder: appeal.ladder, secondsOnPage: (Date.now() - opened) / 1000, now: Date.now() }, lim));
    if (verdict.action === 'block') { donationId = undefined; return void chooser(blocked(verdict.reasons)); }
    const rail = chooseRail(chosen, preset());
    await ledger.pledge({ donationId, amountSen: chosen, donorId: appeal.donorId, appealId: appeal.appealId, billId: bill.id, rail: rail.id });
    if (verdict.action === 'review') await ledger.flag(verdict.reasons.join(' '), { donationId, amountSen: chosen });
    const payment = await provider().createPayment({ intentId: donationId, amountSen: chosen, rail: rail.id, reference: bill.id });
    await checkout(payment, rail, verdict.action === 'review');
  } catch (err) { fail(err, app); } finally { busy = false; }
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

async function checkout(payment, rail, held) {
  const settle = async (outcome) => {
    if (busy) return;
    busy = true;
    try {
      const leftBefore = leftFor(bill);
      const cb = await provider().simulate(payment.paymentId, outcome);
      const result = await ledger.applyCallback(cb.rawBody, cb.signature);
      if (outcome === 'failed') {
        withLimiter((lim) => recordFailedPayment(deviceId(), lim, Date.now()));
        donationId = undefined;
        return void chooser(h('div', { class: 'note bad', role: 'alert' }, 'The payment did not go through. Nothing was taken. You can try again.'));
      }
      if (result.status === 'applied' && !held) await ledger.allocate(payment.intentId, bill.id);
      donationId = undefined; // the next gift from this page is a new donation
      receipt(payment, cb, result, held, leftBefore);
    } catch (err) { fail(err, app); } finally { busy = false; }
  };
  fill(app, header(), h('div', { class: 'card' },
    h('h2', {}, `Pay ${rm(payment.amountSen)} by ${rail.name}`),
    rail.id === 'duitnow_qr' ? await qr(payment.checkout.payload) : h('p', { class: 'muted' }, 'A real checkout would send you to your bank here.'),
    h('div', { class: 'note info' }, 'Sandbox: there is no bank on the other side. Use the buttons to play the bank’s part.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary grow', onclick: () => settle('succeeded') }, 'Simulate: payment succeeded'),
      h('button', { class: 'grow', onclick: () => settle('failed') }, 'Simulate: payment failed'))));
}

function receipt(payment, cb, result, held, leftBefore) {
  const entry = ledger.entries().find((e) => e.donationId === payment.intentId && e.type === 'paid');
  const net = payment.amountSen - (entry?.feeSen ?? 0);
  const closed = !held && leftBefore > 0 && net >= leftBefore;
  const again = h('div', {});
  const others = otherBills();
  fill(app, header(), h('div', { class: 'card' },
    h('h2', {}, held ? 'Thank you. Your gift is waiting for a quick check.'
      : closed ? `🎉 You covered the rest of ${bill.animal}’s bill. Thank you.`
      : `Thank you. ${bill.animal} is ${rm(Math.min(net, leftBefore))} closer.`),
    held ? h('div', { class: 'note warn' }, 'This gift was flagged for a person to look at before it is assigned to the bill.')
      : h('p', {}, `${bill.rescuer} can see your gift now. You can come back to this link to follow it until the clinic is paid.`),
    tracker(payment.intentId),
    h('dl', { class: 'why' }, [['Gift', rm(payment.amountSen)], ['Provider fee', rm(entry?.feeSen ?? 0)], ['Ledger entry', '#' + (entry?.seq ?? '–') + ' ' + (entry?.hash ?? '').slice(0, 10)],
      ['Status', result.status === 'duplicate' ? 'already recorded' : held ? 'paid, waiting for review' : 'paid and assigned to the bill'], ['Receipt', 'DEMO, not a tax receipt']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
    h('div', { class: 'row' }, h('a', { href: 'ledger.html' }, h('button', { class: 'primary', type: 'button' }, 'See it in the ledger')),
      h('button', { onclick: async () => {
        const before = ledger.entries().length;
        const r = await ledger.applyCallback(cb.rawBody, cb.signature);
        fill(again, h('div', { class: 'note ok', role: 'status' }, `Delivered the same payment callback again: ${r.status}. Ledger entries before ${before}, after ${ledger.entries().length}. Nothing was counted twice.`));
      } }, 'Test: deliver the callback again')), again),
    closed && others.length ? h('div', { class: 'card' }, h('h2', {}, 'Other bills still need help'), billButtons(others)) : null);
}

function noToken(message) {
  const list = store.get('appeals', []);
  fill(app, h('h1', {}, 'Donor page'), message ? h('div', { class: 'note bad', role: 'alert' }, message) : null,
    h('p', {}, 'A donor reaches this page through a personal link. Create one from ', h('a', { href: 'index.html' }, 'Who to ask'), ', or open one you already made:'),
    list.length ? h('ul', {}, list.slice(0, 20).map((a) => h('li', {}, h('a', { href: '#t=' + a.token, onclick: () => setTimeout(() => location.reload(), 0) }, `${a.donorName ?? a.donorId}: ${DEMO_BILLS.find((b) => b.id === a.billId)?.animal ?? a.billId}`)))) : h('p', { class: 'muted' }, 'No appeals yet in this browser.'));
}

async function init() {
  const token = new URLSearchParams(location.hash.slice(1)).get('t');
  if (!token) return noToken();
  try { appeal = await readAppeal(token, DEMO_SECRET); } catch (err) { return noToken(err.message); }
  bill = DEMO_BILLS.find((b) => b.id === appeal.billId);
  const okLadder = Array.isArray(appeal.ladder) && appeal.ladder.length && appeal.ladder.every((v) => Number.isInteger(v) && v >= MIN_ASK_SEN);
  if (!bill || !okLadder) return noToken('This link points to a bill that no longer exists.');
  chooser();
}
window.addEventListener('hashchange', () => location.reload());
// Another tab (the ledger page) may record a payout while this page is open: refresh the trackers in place.
window.addEventListener('storage', () => app.querySelectorAll('ol.tracker').forEach((el) => { const fresh = tracker(el.dataset.donation); if (fresh) el.replaceWith(fresh); }));
init().catch((err) => fail(err, app));
