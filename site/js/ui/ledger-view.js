import { frame, h, $, fill, rm, store, ledger, fail, today, allBills, closeStalePledges, KINDS, serverMode, serverInfo, space, onLedgerChange } from '../app.js';
import { refund, startAdminSync } from '../gateway.js';
import { Ledger, MemoryStore, nameKey } from '../core/ledger.js';
import { randomId } from '../core/crypto.js';

frame('ledger.html');
const TAMPER = 'tamper-test', PHOTO_EDGE = 640;
let busy = false;
/** Runs one action at a time. A refusal from the ledger is shown as what it is, not as a crash. */
const guard = (fn) => async () => {
  if (busy) return;
  busy = true;
  fill($('#action-error'));
  try { await fn(); } catch (err) { fill($('#action-error'), h('div', { class: 'note bad' }, h('strong', {}, 'Not done. '), err?.message ?? String(err))); $('#action-error').scrollIntoView({ block: 'center' }); } finally { busy = false; render(); }
};
const short = (s) => (s ? String(s).slice(0, 10) : '');
const when = (t) => new Date(t).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short' });
const dayOf = (t) => new Date(t).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
const animal = (billId) => ledger.registry().get(billId)?.animal ?? billId;
const listOf = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] ?? '');
const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, value), h('span', { class: 'small muted' }, label));

function donationsIn(state, billId) {
  const entries = ledger.entries();
  return [...new Set(entries.filter((e) => e.type === 'pledged').map((e) => e.donationId))]
    .filter((id) => Ledger.stateOf(entries, id) === state && (!billId || Ledger.billOf(entries, id) === billId));
}

// ---------- bills ----------
function renderBills() {
  const totals = ledger.bills(), tips = Ledger.platformTips(ledger.entries()), carries = Ledger.carries(ledger.entries());
  const bills = allBills().filter((b) => b.status === 'verified');
  fill($('#bills'), bills.map((bill) => {
    const t = { netSen: 0, countedSen: 0, waitingReviewSen: 0, feesSen: 0, allocatedSen: 0, disbursedSen: 0, surplusSen: 0, donations: 0, givers: 0, shares: {}, heldSen: 0, carriedInSen: 0, carriedOutSen: 0, carriedUnpaidSen: 0, ...totals[bill.id] };
    const counted = Math.min(t.countedSen, bill.totalSen), paidInFull = t.disbursedSen >= bill.totalSen;
    const ready = donationsIn('allocated', bill.id).filter((id) => t.shares[id] > 0);
    // Money above another bill of the same rescuer can be used here, by a step someone records.
    const siblings = bills.filter((x) => x.id !== bill.id && nameKey(x.rescuer) === nameKey(bill.rescuer));
    const free = counted < bill.totalSen ? siblings.filter((x) => totals[x.id]?.heldSen > 0) : [];
    const notYet = counted < bill.totalSen ? siblings.filter((x) => (totals[x.id]?.surplusSen ?? 0) - (totals[x.id]?.carriedOutSen ?? 0) > (totals[x.id]?.heldSen ?? 0)) : [];
    const carriedFrom = Object.keys(carries[bill.id]?.from ?? {}).map(animal), carriedTo = Object.keys(carries[bill.id]?.to ?? {}).map(animal);
    const stillAbove = t.surplusSen - t.carriedOutSen;
    const note = h('input', { type: 'text', maxlength: 280, placeholder: `A line for ${bill.animal}’s donors, for example “went home today”`, 'aria-label': `Update for ${bill.animal}’s donors`, class: 'grow' });
    return h('div', { class: 'card', id: 'card-' + bill.id }, h('div', { class: 'bill' },
      h('div', { class: 'side' }, h('img', { class: bill.photo ? null : 'art', src: bill.photo ?? bill.art, alt: '', style: `object-position:${bill.face}% 50%` }), h('span', { class: 'kind' }, bill.kind[0].toUpperCase() + bill.kind.slice(1))),
      h('div', { class: 'main' }, h('h3', {}, bill.animal, paidInFull ? h('span', { class: 'badge disbursed' }, 'clinic paid in full') : null), h('p', {}, bill.need),
      h('p', { class: 'small muted' }, `${bill.rescuer} · ${bill.clinic}${bill.invoiceNo ? ' · invoice ' + bill.invoiceNo : ''} · bill ${rm(bill.totalSen)} · `,
        bill.builtin ? 'demo bill, on file as checked' : `checked by ${bill.verifiedBy} on ${dayOf(bill.verifiedAt)}`),
      h('div', { class: 'progress', style: 'margin:.8rem 0', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': bill.totalSen, 'aria-valuenow': counted, 'aria-label': `Raised for ${bill.animal}` },
        h('span', { style: `width:${((100 * counted) / bill.totalSen).toFixed(1)}%` })),
      h('div', { class: 'stats' },
        stat(rm(counted), `counted for the bill, from ${t.givers} donor${t.givers === 1 ? '' : 's'}, after provider fees` + (t.carriedInSen ? `; ${rm(t.carriedInSen)} of it carried over from ${listOf(carriedFrom)}’s bill` : '')),
        t.waitingReviewSen ? stat(rm(t.waitingReviewSen), 'paid but waiting for a person’s check; not counted yet') : null,
        stat(rm(t.allocatedSen), 'assigned, not yet paid to the clinic'),
        stat(rm(t.disbursedSen), 'paid to the clinic'),
        stat(rm(bill.totalSen - counted), 'still needed')),
      t.surplusSen > 0 ? h('div', { class: 'note info' }, `${rm(t.surplusSen)} arrived above the bill. It is not sent to the clinic. `,
        t.carriedOutSen ? `${rm(t.carriedOutSen)} of it has been used for ${listOf(carriedTo)}’s bill. ` : '',
        stillAbove > 0 ? `${t.carriedOutSen ? 'The other ' + rm(stillAbove) : 'It'} is held for ${bill.rescuer}’s next bill` + (stillAbove > t.heldSen ? ', and can be used there once the payout for this bill is recorded.' : '.') : '') : null,
      free.map((x) => {
        const use = Math.min(totals[x.id].heldSen, bill.totalSen - counted);
        const by = h('input', { type: 'text', maxlength: 60, placeholder: 'Your name', 'aria-label': `Recorded by, for the money from ${x.animal}’s bill` });
        return h('div', { class: 'note info carry' }, `${rm(totals[x.id].heldSen)} that arrived above ${x.animal}’s bill is held for ${bill.rescuer}. `,
          h('div', { class: 'row', style: 'margin-top:.4rem' }, by, h('button', { onclick: guard(async () => { await ledger.carry(x.id, bill.id, { by: by.value }); }) }, `Use ${rm(use)} of it for this bill`)));
      }),
      !free.length && notYet.length ? h('p', { class: 'small muted' }, `Money above ${listOf(notYet.map((x) => x.animal))}’s bill is held for ${bill.rescuer} and can be used here once that payout is recorded.`) : null,
      ready.length || t.carriedUnpaidSen > 0 ? h('p', {}, h('button', { class: 'primary', onclick: guard(async () => {
        const ref = 'SIM-' + today() + '-' + Math.floor(Math.random() * 9000 + 1000);
        for (const id of ready) await ledger.disburse(id, { payee: bill.clinic, payoutRef: ref });
        if (t.carriedUnpaidSen > 0) await ledger.disburseCarried(bill.id, { payee: bill.clinic, payoutRef: ref });
      }) }, `Record payout of ${rm(t.allocatedSen)} to the clinic (simulated)`)) : null,
      bill.updates.length ? h('ul', { class: 'small updates' }, bill.updates.map((u) => h('li', {}, h('strong', {}, `${u.by}, ${dayOf(u.at)}: `), u.text))) : null,
      t.givers ? h('div', { class: 'row', style: 'margin-top:.4rem' }, note, h('button', { onclick: guard(async () => { await ledger.billUpdate(bill.id, { by: bill.rescuer, text: note.value }); }) }, 'Post update')) : null)));
  }), tips.donations ? h('div', { class: 'note info' }, `${rm(tips.tipsSen)} has come in for the platform, from ${tips.donations} gift${tips.donations === 1 ? '' : 's'} where the donor chose to add it. It is kept apart from every bill.`) : null);
}

function renderToVerify() {
  const waiting = allBills().filter((b) => b.status === 'submitted'), rejected = allBills().filter((b) => b.status === 'rejected');
  if (!waiting.length && !rejected.length) {
    return void fill($('#to-verify'), h('p', { class: 'muted' }, 'Nothing is waiting. A bill a rescuer adds appears here first. It can receive gifts only after someone other than the rescuer has seen the invoice and confirmed it with the clinic.'));
  }
  fill($('#to-verify'), waiting.map((bill) => {
    const boxes = [['invoiceSeen', 'I have seen the invoice'], ['clinicConfirmed', `${bill.clinic} confirmed invoice ${bill.invoiceNo} and the patient`], ['amountMatches', `The invoice says ${rm(bill.totalSen)}`]]
      .map(([name, label]) => [name, h('input', { type: 'checkbox' }), label]);
    const by = h('input', { type: 'text', maxlength: 60, placeholder: 'Your name', 'aria-label': 'Checked by' });
    const reason = h('input', { type: 'text', maxlength: 200, placeholder: 'Why it is turned down', 'aria-label': 'Reason for turning the bill down', class: 'grow' });
    return h('div', { class: 'note warn verify', id: 'verify-' + bill.id },
      h('div', { class: 'row', style: 'align-items:center' }, h('img', { class: bill.photo ? 'thumb' : 'thumb art', src: bill.photo ?? bill.art, width: 56, height: 56, alt: '' }),
        h('div', { class: 'grow' }, h('strong', {}, `${bill.animal}: ${bill.need}. ${rm(bill.totalSen)}`), h('div', { class: 'small' }, `Submitted by ${bill.rescuer} on ${dayOf(bill.submittedAt)}. ${bill.clinic}, invoice ${bill.invoiceNo}.`))),
      bill.story ? h('p', { class: 'small', style: 'margin:.4rem 0' }, `“${bill.story}”`) : null,
      (bill.turnedDownBefore ?? []).map((x) => h('div', { class: 'note bad', role: 'alert' }, h('strong', {}, 'This invoice was turned down before. '),
        `On ${dayOf(x.at)} ${x.by} wrote: “${x.why}” It was then for ${rm(x.totalSen)}` + (x.totalSen !== bill.totalSen ? `; now it is for ${rm(bill.totalSen)}.` : '.'))),
      boxes.map(([, box, label]) => h('label', { class: 'check' }, box, ' ' + label)),
      h('div', { class: 'row', style: 'margin-top:.5rem' }, by, h('button', { class: 'primary', onclick: guard(async () => {
        await ledger.verifyBill(bill.id, { by: by.value, checks: Object.fromEntries(boxes.map(([name, box]) => [name, box.checked])) });
      }) }, 'Verify: open for gifts')),
      h('div', { class: 'row', style: 'margin-top:.5rem' }, reason, h('button', { onclick: guard(async () => { await ledger.rejectBill(bill.id, { by: by.value, reason: reason.value }); }) }, 'Turn down')));
  }), rejected.map((bill) => h('p', { class: 'small muted' }, `Turned down: ${bill.animal} (${bill.clinic}, invoice ${bill.invoiceNo}), by ${bill.rejectedBy}. ${bill.rejectedWhy}`)));
}

/** Reads a picture, shrinks it so it fits in the browser's storage, and returns it as a JPEG data URL. */
async function shrinkPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('The photo must be a picture file.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This browser could not read that picture.')); i.src = url; });
    const scale = Math.min(1, PHOTO_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally { URL.revokeObjectURL(url); }
}

function setupBillDialog() {
  const dlg = $('#bill-dialog');
  fill($('#bd-kind'), KINDS.map((kind) => h('option', { value: kind }, kind[0].toUpperCase() + kind.slice(1))));
  $('#add-bill').onclick = () => { $('#bill-form').reset(); fill($('#bd-error')); dlg.showModal(); };
  $('#bd-cancel').onclick = () => dlg.close();
  $('#bill-form').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const billId = 'bill-' + randomId('').slice(1, 9);
      const file = $('#bd-photo').files[0];
      const photo = file ? await shrinkPhoto(file) : null; // read first: a bad picture stops the bill before anything is written
      await ledger.submitBill({ billId, animal: $('#bd-animal').value, kind: $('#bd-kind').value, need: $('#bd-need').value, story: $('#bd-story').value, clinic: $('#bd-clinic').value,
        invoiceNo: $('#bd-invoice').value, rescuer: $('#bd-rescuer').value, totalSen: Math.round(Number($('#bd-amount').value) * 100) });
      const kept = photo ? store.set('photo:' + billId, photo) : true;
      dlg.close();
      render();
      fill($('#action-error'), h('div', { class: 'note ' + (kept ? 'ok' : 'warn') }, 'The bill is on file. It is listed under “Bills waiting to be checked” and cannot receive gifts yet.', kept ? null : ' The photo was too large for this browser’s storage and was left out.'));
      $('#verify-' + billId)?.scrollIntoView({ block: 'center' });
    } catch (err) { fill($('#bd-error'), h('div', { class: 'note bad' }, err?.message ?? String(err))); } finally { busy = false; }
  };
}

// ---------- gifts waiting for review ----------
function renderReview() {
  const entries = ledger.entries();
  const held = donationsIn('paid'); // paid but not assigned: flagged gifts wait here
  const open = Ledger.openFlags(entries);
  const loose = open.filter((f) => !held.includes(f.donationId)); // flags that are not about a gift waiting here
  if (!held.length && !loose.length) return void fill($('#review'), h('p', { class: 'muted' }, 'Nothing is waiting. Unusual gifts (very large, submitted within a second of the page opening, or a payment with no matching pledge) appear here instead of being assigned automatically. Until someone approves them they do not count towards a bill.'));
  fill($('#review'),
    held.map((id) => {
      const pledged = entries.find((e) => e.donationId === id && e.type === 'pledged');
      const paid = entries.find((e) => e.donationId === id && e.type === 'paid');
      const why = open.filter((f) => f.donationId === id).map((f) => f.reason).join(' ') || 'Paid but not yet assigned.';
      return h('div', { class: 'note warn' }, h('strong', {}, `${rm(pledged.amountSen)} for ${animal(pledged.billId)}. `), why, ' ',
        h('button', { onclick: guard(() => ledger.allocate(id, pledged.billId)) }, 'Approve and assign'), ' ',
        h('button', { onclick: guard(() => refund(paid.paymentId)) }, 'Refund (simulated)'));
    }),
    loose.map((f) => h('div', { class: 'note warn' }, h('strong', {}, `Entry #${f.seq}${f.amountSen ? ', ' + rm(f.amountSen) : ''}. `), f.reason, ' ',
      h('button', { onclick: guard(() => ledger.resolve(f.seq)) }, 'Mark as checked'))));
}

// ---------- the ledger itself ----------
const STEP = { pledged: 'pledged', paid: 'paid', allocated: 'assigned', disbursed: 'paid out', failed: 'not paid', refunded: 'refunded', review: 'flagged', optout: 'opt-out', optin: 'opt-in', skipped: 'not this time', carried: 'carried over', 'carry-disbursed': 'paid out' };
const BILL_STEP = { submitted: 'bill added', verified: 'bill verified', rejected: 'bill turned down', update: 'update' };

let verifiedLines = null; // how many lines the last "Verify the chain" looked at
function renderEntries() {
  const entries = ledger.entries();
  // "All 3 entries check out" beside a table of 4 lines would mislead: the result goes when the ledger has grown.
  if (verifiedLines !== null && verifiedLines !== entries.length) { fill($('#verify-out')); verifiedLines = null; }
  if (!entries.length && serverMode && serverInfo.down) return void fill($('#entries'), h('p', { class: 'muted' }, 'The ledger could not be loaded from the server, so nothing is shown here.'));
  if (!entries.length) return void fill($('#entries'), h('p', { class: 'muted' }, 'The ledger is empty. Create an appeal from ', h('a', { href: 'index.html' }, 'Who to ask'), ' and pay it as the donor, or add a vet bill above.'));
  const label = (e) => (e.type === 'bill' ? BILL_STEP[e.event] : e.resolvesSeq ? 'checked' : STEP[e.type] ?? e.type);
  const detail = (e) => e.type === 'pledged' ? `donor ${e.donorId}, for ${animal(e.billId)}, ${e.rail}` + (e.tipSen ? `, of which ${rm(e.tipSen)} is for the platform` : '')
    : e.type === 'paid' ? `fee ${rm(e.feeSen)}${e.feeEstimated ? ' (estimated from the price list)' : ''}, ${e.sandbox ? 'sandbox ' : ''}payment ${short(e.paymentId)}`
    : e.type === 'allocated' ? `to ${animal(e.billId)}’s bill`
    : e.type === 'disbursed' ? `${rm(e.paidOutSen ?? e.amountSen)} to ${e.payee}, ref ${e.payoutRef}` + (e.surplusSen ? `. ${rm(e.surplusSen)} above the bill is held back` : '')
    : e.type === 'carried' ? `from the money above ${animal(e.fromBillId)}’s bill to ${animal(e.billId)}’s bill, recorded by ${e.by}`
    : e.type === 'carry-disbursed' ? `${rm(e.paidOutSen)} of carried-over money to ${e.payee}, ref ${e.payoutRef}`
    : e.type === 'optout' ? `donor ${e.donorId} asked not to be contacted again`
    : e.type === 'optin' ? `donor ${e.donorId} took that back: they may be contacted`
    : e.type === 'skipped' ? `donor ${e.donorId} answered an appeal with “not this time”`
    : e.type === 'bill' ? (e.event === 'submitted' ? `${e.animal}: ${e.need}. ${rm(e.totalSen)} at ${e.clinic}, invoice ${e.invoiceNo}, from ${e.rescuer}`
      : e.event === 'verified' ? `${animal(e.billId)}’s bill, checked by ${e.by}` : e.event === 'rejected' ? `${animal(e.billId)}’s bill, by ${e.by}: ${e.reason}` : `${animal(e.billId)}: ${e.text}`)
    : e.resolvesSeq ? `answers entry #${e.resolvesSeq}: ${e.reason}` : e.reason ?? '';
  fill($('#entries'), h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['#', 'When', 'Step', 'Donation'].map((t) => h('th', {}, t)), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'Detail'), h('th', {}, 'Fingerprint'))),
    h('tbody', {}, [...entries].reverse().slice(0, 300).map((e) => h('tr', {},
      h('td', { class: 'num' }, e.seq), h('td', {}, when(e.at)), h('td', {}, h('span', { class: 'badge ' + (e.type === 'bill' ? 'bill-' + e.event : e.type) }, label(e))), h('td', { class: 'mono' }, short(e.donationId)),
      h('td', { class: 'num' }, e.amountSen ?? e.paidOutSen ? rm(e.amountSen ?? e.paidOutSen) : ''), h('td', { class: 'long' }, detail(e)), h('td', { class: 'mono' }, short(e.hash))))))),
    entries.length > 300 ? h('p', { class: 'small muted' }, `Showing the latest 300 of ${entries.length} entries.`) : null);
}

// ---------- the tamper test ----------
// Changes one stored amount behind the ledger's back, and leaves it changed until the person undoes it,
// so that "Verify the chain" and the table always agree about what is stored.
function renderTamper() {
  if (serverMode) return;
  const t = store.get(TAMPER);
  $('#tamper').disabled = !!t;
  fill($('#tamper-note'), t ? h('div', { class: 'note warn', role: 'status' },
    `Test edit in place: the stored amount of entry #${t.original.seq} was changed from ${rm(t.original.amountSen)} to ${rm(t.original.amountSen * 10)} without going through the ledger. “Verify the chain” reports it, and no payout can be recorded until it is undone. `,
    h('button', { onclick: undoTamper }, 'Undo the test edit')) : null);
}
async function tamper() {
  const entries = store.get('ledger', []);
  const i = entries.findIndex((e) => e.amountSen);
  if (i < 0) return void fill($('#verify-out'), h('span', { class: 'note info', style: 'display:inline-block;margin:0' }, 'Nothing to edit yet. Make a gift first.'));
  store.set(TAMPER, { index: i, original: entries[i] });
  store.set('ledger', entries.map((e, k) => (k === i ? { ...e, amountSen: e.amountSen * 10 } : e)));
  render();
  await verify();
}
async function undoTamper() {
  const t = store.get(TAMPER);
  if (t) store.set('ledger', store.get('ledger', []).map((e, k) => (k === t.index && e.seq === t.original.seq ? t.original : e)));
  store.remove(TAMPER);
  render();
  await verify();
}

/**
 * Server mode: this page cannot edit the server's ledger, so the test changes one amount in a copy held on this page
 * and checks the copy with the same code. The server's own ledger is not touched.
 */
async function tamperCopy() {
  const entries = ledger.entries(), i = entries.findIndex((e) => e.amountSen);
  const say = (kind, ...words) => fill($('#verify-out'), h('span', { class: 'note ' + kind, style: 'display:inline-block;margin:0' }, words));
  if (i < 0) return void say('info', 'Nothing to edit yet. Make a gift first.');
  const copy = entries.map((e, k) => (k === i ? { ...e, amountSen: e.amountSen * 10 } : e));
  const r = await new Ledger({ store: new MemoryStore(copy), secret: '' }).verify();
  say(r.ok ? 'bad' : 'ok', r.ok ? 'The changed copy passed the check. That should never happen.'
    : `In a copy where the amount of entry #${entries[i].seq} was changed from ${rm(entries[i].amountSen)} to ${rm(entries[i].amountSen * 10)}, entry #${r.brokenAt} no longer matches its fingerprint. The ledger on the server was not touched.`);
}

/** Server mode, when the server has Billplz's sandbox keys: which provider new gifts in this demo space go through. */
function renderProvider() {
  const box = $('#provider-box');
  if (!box || !serverMode || !serverInfo.providers.includes('billplz-sandbox') || !space()) return void (box && fill(box));
  const choice = (value, label, note) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'provider', value, checked: serverInfo.provider === value,
    onchange: guard(async () => { await ledger.command('setProvider', [value]); serverInfo.provider = value; }) }), ' ', h('strong', {}, label), ' ', h('span', { class: 'small muted' }, note));
  fill(box, h('section', { class: 'card', 'aria-labelledby': 'h-provider' }, h('h2', { id: 'h-provider' }, 'Payment provider for new gifts'),
    h('p', { class: 'small muted' }, 'The payment layer is one interface with two providers behind it. Changing this changes nothing else: the same ledger records either.'),
    choice('simulated', 'Simulated bank', 'The checkout stays on this site. Buttons play the bank.'),
    choice('billplz', 'Billplz sandbox', 'The checkout is a test page run by Billplz. No real money moves there either.')));
}

function render() { try { renderProvider(); renderBills(); renderToVerify(); renderReview(); renderEntries(); renderTamper(); } catch (err) { fail(err); } }

async function verify() {
  const r = await ledger.verify();
  fill($('#verify-out'), h('span', { class: 'note ' + (r.ok ? 'ok' : 'bad'), style: 'display:inline-block;margin:0' }, r.ok ? `All ${r.entries} entries check out.` : `Entry #${r.brokenAt} does not match its fingerprint. The history was changed after it was written.`));
  verifiedLines = ledger.entries().length;
  return r;
}
$('#verify').onclick = () => verify().catch(fail);
$('#tamper').onclick = () => (serverMode ? tamperCopy() : tamper()).catch(fail);
if (serverMode) {
  $('#tamper').textContent = 'Test: check a copy with one amount changed';
  $('#tamper-about').textContent = 'This page cannot edit the ledger on the server. It can check it: “Verify the chain” recomputes every fingerprint here, in your browser, from the lines the server sent. '
    + 'The test below changes one amount in a copy held on this page and checks the copy. The server runs the same check on its own ledger before it records any payout.';
}
onLedgerChange(() => { if (!document.querySelector('dialog[open]')) render(); });
setupBillDialog();
render();
// The first page leads here: to one bill's card, or straight to the form for a new one.
if (location.hash === '#add') { history.replaceState(null, '', location.pathname + location.search); $('#add-bill').click(); }
else if (/^#card-[\w-]+$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
startAdminSync().then(() => { render(); return closeStalePledges(); }).then((closed) => { if (closed) render(); }).catch(fail);
