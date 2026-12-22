import { frame, h, $, rm, pct, store, preset, provider, ledger, withLimiter, deviceId, fail, ruleTag, DEMO_SECRET } from '../app.js';
import { readAppeal } from '../core/appeal.js';
import { chooseRail, RAIL_NAMES, MIN_ASK_SEN } from '../core/rules.js';
import { assessPledge, recordFailedPayment } from '../core/guard.js';
import { sha256Hex, randomId } from '../core/crypto.js';
import { DEMO_BILLS } from '../demo.js';

frame('give.html');
const app = $('#app');
const opened = Date.now();
let appeal, bill, chosen, donationId, busy = false;

function billProgress() {
  const b = ledger.bills()[bill.id] ?? { receivedSen: 0, feesSen: 0 };
  return Math.max(0, b.receivedSen - b.feesSen);
}

function header() {
  const raised = billProgress(), left = Math.max(0, bill.totalSen - raised);
  return [
    h('div', { class: 'hero', role: 'img', 'aria-label': `Illustration of ${bill.animal}, a ${bill.kind}` }, bill.emoji),
    h('h1', {}, `${bill.animal} needs help with one vet bill`),
    h('p', {}, `${bill.need}. The bill is ${rm(bill.totalSen)} at ${bill.clinic}, looked after by ${bill.rescuer}.`),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': Math.min(raised, bill.totalSen), 'aria-label': 'Raised so far' },
      h('span', { style: `width:${Math.min(100, (100 * raised) / bill.totalSen).toFixed(1)}%` })),
    h('p', { class: 'small muted' }, left > 0 ? `${rm(raised)} raised so far. ${rm(left)} to go.` : `Fully covered: ${rm(raised)} raised. Extra gifts go to the rescuer's next bill.`),
  ];
}

function chooser(message) {
  const custom = h('input', { type: 'number', id: 'custom', min: MIN_ASK_SEN / 100, max: 50000, step: 1, inputmode: 'decimal', placeholder: 'Other amount (RM)', 'aria-label': 'Other amount in RM', style: 'width:100%' });
  const info = h('p', { class: 'small muted' });
  const pay = h('button', { class: 'primary', style: 'width:100%;font-size:1.1rem', onclick: startPayment }, 'Give');
  const buttons = appeal.ladder.map((sen) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { custom.value = ''; pick(sen); } }, rm(sen)));
  function pick(sen) {
    chosen = sen;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(appeal.ladder[i] === sen)));
    const valid = Number.isInteger(sen) && sen >= MIN_ASK_SEN && sen <= 5_000_000;
    pay.disabled = !valid;
    pay.textContent = valid ? `Give ${rm(sen)}` : 'Give';
    if (!valid) return void info.replaceChildren(`Enter an amount between ${rm(MIN_ASK_SEN)} and RM 50,000.`);
    const rail = chooseRail(sen, preset());
    info.replaceChildren(`Pay by ${rail.name}. `, ruleTag(), ` The provider keeps ${rm(rail.feeSen)} (${pct(rail.feeShare)}), so ${rm(sen - rail.feeSen)} reaches the bill.`);
  }
  custom.oninput = () => pick(Math.round(Number(custom.value) * 100));
  app.replaceChildren(...header(), message ?? '', h('div', { class: 'card' },
    h('h2', {}, 'Choose an amount'), h('div', { class: 'amounts' }, buttons), custom, info, pay,
    h('p', { class: 'small muted' }, 'This is a demo checkout. No real money moves.')));
  pick(appeal.ladder[0]);
}

async function startPayment() {
  if (busy) return; // a second click while the first is in flight does nothing
  busy = true;
  try {
    donationId ??= randomId('don');
    const verdict = withLimiter((lim) => assessPledge({ deviceId: deviceId(), appealId: appeal.appealId, amountSen: chosen, ladder: appeal.ladder, secondsOnPage: (Date.now() - opened) / 1000, now: Date.now() }, lim));
    if (verdict.action === 'block') { donationId = undefined; return void chooser(h('div', { class: 'note bad', role: 'alert' }, verdict.reasons.join(' '))); }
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
      const cb = await provider().simulate(payment.paymentId, outcome);
      const result = await ledger.applyCallback(cb.rawBody, cb.signature);
      if (outcome === 'failed') {
        withLimiter((lim) => recordFailedPayment(deviceId(), lim, Date.now()));
        donationId = undefined;
        return void chooser(h('div', { class: 'note bad', role: 'alert' }, 'The payment did not go through. Nothing was taken. You can try again.'));
      }
      if (result.status === 'applied' && !held) await ledger.allocate(payment.intentId, bill.id);
      receipt(payment, cb, result, held);
    } catch (err) { fail(err, app); } finally { busy = false; }
  };
  app.replaceChildren(...header(), h('div', { class: 'card' },
    h('h2', {}, `Pay ${rm(payment.amountSen)} by ${rail.name}`),
    rail.id === 'duitnow_qr' ? await qr(payment.checkout.payload) : h('p', { class: 'muted' }, 'A real checkout would send you to your bank here.'),
    h('div', { class: 'note info' }, 'Sandbox: there is no bank on the other side. Use the buttons to play the bank’s part.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary grow', onclick: () => settle('succeeded') }, 'Simulate: payment succeeded'),
      h('button', { class: 'grow', onclick: () => settle('failed') }, 'Simulate: payment failed'))));
}

function receipt(payment, cb, result, held) {
  const entry = ledger.entries().find((e) => e.donationId === payment.intentId && e.type === 'paid');
  const again = h('div', {});
  app.replaceChildren(...header(), h('div', { class: 'card' },
    h('h2', {}, `Thank you. ${bill.animal} is ${rm(payment.amountSen - (entry?.feeSen ?? 0))} closer.`),
    held ? h('div', { class: 'note warn' }, 'This gift was flagged for a person to check before it is assigned to the bill.') : h('p', {}, `Your gift is recorded against ${bill.animal}'s bill. ${bill.rescuer} can see it now, and the clinic is paid from the ledger.`),
    h('dl', { class: 'why' }, [['Gift', rm(payment.amountSen)], ['Provider fee', rm(entry?.feeSen ?? 0)], ['Paid by', RAIL_NAMES[payment.rail]], ['Ledger entry', '#' + (entry?.seq ?? '–') + ' ' + (entry?.hash ?? '').slice(0, 10)], ['Status', result.status === 'duplicate' ? 'already recorded' : held ? 'paid, waiting for review' : 'paid and assigned to the bill'], ['Receipt', 'DEMO, not a tax receipt']].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    h('div', { class: 'row' }, h('a', { href: 'ledger.html' }, h('button', { class: 'primary', type: 'button' }, 'See it in the ledger')),
      h('button', { onclick: async () => {
        const before = ledger.entries().length;
        const r = await ledger.applyCallback(cb.rawBody, cb.signature);
        again.replaceChildren(h('div', { class: 'note ok', role: 'status' }, `Delivered the same payment callback again: ${r.status}. Ledger entries before ${before}, after ${ledger.entries().length}. Nothing was counted twice.`));
      } }, 'Test: deliver the callback again')), again));
}

function noToken(message) {
  const list = store.get('appeals', []);
  app.replaceChildren(h('h1', {}, 'Donor page'), message ? h('div', { class: 'note bad', role: 'alert' }, message) : null,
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
init().catch((err) => fail(err, app));
