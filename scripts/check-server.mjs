// Smoke test for a running Second Gift server: walks the path a gift takes, then tries the rules that came with the
// newest version of the server, and checks every answer. It creates one demo space, uses it, and deletes it again.
// Nothing else on the server is touched. A run writes about 160 database rows.
//
//   node scripts/check-server.mjs https://second-gift.YOUR-SUBDOMAIN.workers.dev
//   node scripts/check-server.mjs http://127.0.0.1:8787 --origin http://127.0.0.1:8080
//
// The address is the whole line that `npx wrangler deploy` prints. In the middle it has the workers.dev subdomain of
// your Cloudflare account, so "https://second-gift.workers.dev" on its own is nobody's server.
import { Ledger, MemoryStore } from '../site/js/core/ledger.js';
import { DEMO_BILLS } from '../site/js/demo.js';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
const originAt = process.argv.indexOf('--origin');
const origin = originAt > 0 ? process.argv[originAt + 1] : 'https://jiangboyu66.github.io';
if (!/^https?:\/\//.test(base)) { console.error('Usage: node scripts/check-server.mjs <server address> [--origin <site address>]'); process.exit(2); }
if (/[<>]|your-subdomain|你的子域名/i.test(base)) {
  console.error(`${base} still has the placeholder in it.\nPut your own subdomain there: use the whole address that \`npx wrangler deploy\` printed.`);
  process.exit(2);
}

// Cloudflare turns away programs on workers.dev that announce themselves with a library's default name ("error 1010"),
// before the request reaches the server. So this script says what it is.
const USER_AGENT = 'second-gift-check/1.0 (+https://github.com/jiangboyu66/kaggle-pet)';
// The newest rules this script tries came with this version of the server. An older server fails them, and is told why.
const NEEDS = '1.0.4';

/** Why the server could not be reached, in plain words. */
function unreachable(err) {
  const cause = err?.cause ?? err;
  const code = cause?.code ?? cause?.errors?.[0]?.code ?? '';
  let host = base;
  try { host = new URL(base).hostname; } catch { /* keep what was typed */ }
  const lines = [`Could not reach ${base}${code ? ` (${code})` : ''}.`];
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    lines.push(`No server was found under the name ${host}.`);
    if (/^[^.]+\.workers\.dev$/i.test(host)) {
      lines.push('A Workers address has one more part in the middle, the workers.dev subdomain of your Cloudflare account:',
        `  https://${host.split('.')[0]}.YOUR-SUBDOMAIN.workers.dev`,
        'Use the whole address that `npx wrangler deploy` printed. The Cloudflare dashboard shows it too:',
        '  Workers & Pages, then the Worker, then Settings, then Domains & Routes.');
    } else if (/\.workers\.dev$/i.test(host)) {
      lines.push('Compare it, letter by letter, with the address that `npx wrangler deploy` printed.',
        'A workers.dev subdomain chosen a few minutes ago may not be findable yet: try again in a few minutes.');
    } else lines.push('Check the address for typing mistakes, and that this computer is online.');
  } else if (code === 'ECONNREFUSED') lines.push('Nothing is listening at that address. A local server has to be started first (see server/README.md).');
  else if (/TIMEOUT|ETIMEDOUT/.test(code)) lines.push('The connection timed out. Check that this computer is online, then try again.');
  else lines.push(String(cause?.message ?? err));
  return lines.join('\n');
}

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}${ok || !detail ? '' : '  → ' + detail}`); if (!ok) failed += 1; };
async function call(method, path, { body, key, headers = {} } = {}) {
  const res = await fetch(base + path, { method, redirect: 'manual', body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'User-Agent': USER_AGENT, Origin: origin, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers } });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
const rand = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const health = await call('GET', '/api/health').catch((err) => { console.error(unreachable(err)); process.exit(1); });
if (health.json?.service !== 'second-gift') {
  if (/error\s*(code)?:?\s*1010/i.test(health.text)) {
    console.error(`Cloudflare refused this program before the request reached the server (HTTP ${health.status}, error 1010).\n`
      + 'It does that on workers.dev to programs it takes for bots. Browsers are not affected, so the site itself may\n'
      + 'still work: open it and read the footer, which says whether it is connected to the server.');
  } else {
    console.error(`${base} answered (HTTP ${health.status}), but not as a Second Gift server.\n`
      + 'Compare the address with the one that `npx wrangler deploy` printed.');
  }
  process.exit(1);
}
check(health.status === 200 && health.json?.ok === true, 'the server answers and its database is reachable', JSON.stringify(health.json));
check(health.json?.configured === true, 'the signing secret is set');
check(health.headers.get('access-control-allow-origin') === origin, `browsers on ${origin} may call it`, 'ALLOWED_ORIGINS does not include this site');
console.log(`        providers: ${(health.json?.providers ?? []).join(', ')} · rows written today: ${health.json?.usedToday?.writes ?? '?'}${health.json?.usedToday?.thisNetwork === undefined ? '' : `, of which from this network address: ${health.json.usedToday.thisNetwork}`}`);
if (!health.json?.configured) { console.log('\nThe server is not set up yet. Set SIGNING_SECRET and try again.'); process.exit(1); }

const made = await call('POST', '/api/spaces');
check(made.status === 201, 'a demo space can be started', JSON.stringify(made.json));
const { space, adminKey: key } = made.json ?? {};
if (!space) { console.log('\nNo demo space could be started, so the rest was not run.'); process.exit(1); }
try {
  const appealId = 'ap_' + rand();
  const signed = await call('POST', `/api/spaces/${space}/appeals`, { key, body: { appeals: [{ appealId, donorId: 'D-check', billId: 'bill-kopi', ladder: [2000, 3000, 5000], fees: 'billplz_basic' }] } });
  const token = signed.json?.results?.[0]?.token;
  check(!!token, 'the server signs an appeal link', JSON.stringify(signed.json));
  const [bodyPart, sig] = String(token).split('.');
  const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(bodyPart, 'base64url')), billId: 'bill-oyen' })).toString('base64url');
  check((await call('POST', '/api/donor/open', { body: { token: `${edited}.${sig}` } })).status === 401, 'a link edited by hand is refused');
  check((await call('POST', '/api/donor/open', { body: { token } })).status === 200, 'the donor’s page can open the link');
  await sleep(1500);
  const donationId = 'don_' + rand();
  const pledged = await call('POST', '/api/donor/pledge', { body: { token, donationId, giftSen: 3000, secondsOnPage: 5 } });
  const paymentId = pledged.json?.payment?.paymentId;
  check(pledged.status === 200 && pledged.json?.payment?.amountSen === 3000, 'a pledge opens one checkout for RM 30', JSON.stringify(pledged.json));
  const twice = await call('POST', '/api/donor/pledge', { body: { token, donationId, giftSen: 3000, secondsOnPage: 5 } });
  check(twice.json?.payment?.paymentId === paymentId, 'the same pledge sent again gets the same checkout');
  const forged = JSON.stringify({ id: 'evt_forged', type: 'payment.succeeded', paymentId, intentId: donationId, amountSen: 3000, currency: 'MYR', payee: 'sandbox-collection' });
  const lie = await call('POST', '/api/webhooks/simulated', { body: forged, headers: { 'X-SG-Timestamp': String(Date.now()), 'X-SG-Signature': 'f'.repeat(64) } });
  check(lie.status === 401, 'a payment confirmation the page made up is refused', `HTTP ${lie.status}`);
  const before = (await call('GET', `/api/spaces/${space}/entries`, { key })).json?.entries ?? [];
  check(before.length === 1 && before[0].type === 'pledged', 'so far the ledger holds the pledge and nothing else', before.map((e) => e.type).join(','));
  const clicks = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/donor/settle', { body: { token, paymentId, outcome: 'succeeded' } })));
  const said = clicks.map((r) => r.json?.status);
  check(said.filter((x) => x === 'applied').length === 1 && said.filter((x) => x === 'duplicate').length === 5, 'six “pay” clicks at the same moment record one payment', said.join(','));
  const again = await call('POST', '/api/donor/redeliver', { body: { token, paymentId } });
  check(again.json?.status === 'duplicate' && again.json?.before === again.json?.after, 'the bank’s repeat of its confirmation adds nothing', JSON.stringify(again.json));
  const entries = (await call('GET', `/api/spaces/${space}/entries`, { key })).json?.entries ?? [];
  check(entries.map((e) => e.type).join(',') === 'pledged,paid,allocated', 'the ledger reads: pledged, paid, assigned', entries.map((e) => e.type).join(','));
  const copy = new Ledger({ store: new MemoryStore(entries), secret: 'not-needed-to-verify', bills: DEMO_BILLS });
  const chain = await copy.verify();
  check(chain.ok, 'every fingerprint in the server’s ledger checks out when recomputed here');
  check(copy.bills()['bill-kopi']?.countedSen === 2955, 'RM 29.55 counts towards the bill after the provider’s fee of RM 0.45', String(copy.bills()['bill-kopi']?.countedSen));
  const wrongPayee = await call('POST', `/api/spaces/${space}/commands`, { key, body: { op: 'disburse', args: [donationId, { payee: 'A person', payoutRef: 'X' }] } });
  check(wrongPayee.status === 409, 'a payout to anyone but the clinic is refused', wrongPayee.json?.error);
  const paidOut = await call('POST', `/api/spaces/${space}/commands`, { key, body: { op: 'disburse', args: [donationId, { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'CHECK-1' }] } });
  check(paidOut.status === 200, 'the payout to the clinic is recorded', paidOut.json?.error);

  // ---- The rules that came with version 1.0.4, tried on the running server in the same space. ----
  const command = (op, args) => call('POST', `/api/spaces/${space}/commands`, { key, body: { op, args } });
  const ledgerNow = async () => (await call('GET', `/api/spaces/${space}/entries`, { key })).json?.entries ?? [];
  const story = (list, donation) => list.filter((e) => e.donationId === donation && e.type !== 'review').map((e) => e.type).join(',');
  const ask = (list, more = {}) => call('POST', `/api/spaces/${space}/appeals`, { key, body: { appeals: list, ...more } });
  const link = (donorId) => ({ appealId: 'ap_' + rand(), donorId, billId: 'bill-kopi', ladder: [5000, 10000, 20000], fees: 'billplz_basic' });
  const rm = (sen) => 'RM ' + (sen / 100).toFixed(2);

  // Once the clinic has been paid from a gift, a refund is not a click any more. The bank is not told to refund, so
  // it and the ledger keep saying the same thing.
  const late = await command('refund', [paymentId]);
  check(late.status === 409 && late.json?.code === 'rule' && /already been paid to the clinic/.test(late.json?.error ?? ''), 'a gift the clinic was paid from cannot be refunded by a click', `HTTP ${late.status} ${late.json?.error ?? ''}`);
  check(story(await ledgerNow(), donationId) === 'pledged,paid,allocated,disbursed', 'and that refusal wrote nothing: the gift still reads pledged, paid, assigned, paid out');

  // One donor, one link. Two requests for the same person arrive together, each with its own link id.
  const pair = [link('D-twice'), link('D-twice')];
  const got = (await Promise.all(pair.map((one) => ask([one])))).map((r) => r.json?.results?.[0]);
  const won = Math.max(0, got.findIndex((r) => r?.token));
  check(got.filter((r) => r?.token).length === 1 && got.some((r) => r?.error === 'This donor was already asked in the last 30 days.'), 'two requests for one donor at the same moment make one link between them', JSON.stringify(got).slice(0, 300));
  // The answer to a request can be lost on the way back. Sent again, the request gets the link it made and makes no other.
  const resent = (await ask([pair[won]])).json?.results?.[0];
  check(!!got[won]?.token && resent?.repeated === true && resent.token === got[won].token, 'the same request sent again gets the same link back', JSON.stringify(resent ?? null).slice(0, 300));
  const other = link('D-other');
  const onFile = (await ask([pair[won], other], { recover: true })).json?.results ?? [];
  check(!!onFile[0]?.token && onFile[1]?.missing === true && !onFile[1]?.token, 'asked which links are on file, the server answers for each and makes none', JSON.stringify(onFile).slice(0, 300));
  const otherToken = (await ask([other])).json?.results?.[0]?.token;
  check(!!otherToken, 'so the link it was asked about can still be made afterwards');

  // A gift its bill turns out not to need is set aside whole, and the clinic is paid the bill and not a sen more.
  // Two donors open their checkouts while Kopi's bill still needs money, and both pay: RM 200 and RM 50.
  const givers = [{ token: got[won]?.token, giftSen: 20000 }, { token: otherToken, giftSen: 5000 }];
  for (const g of givers) await call('POST', '/api/donor/open', { body: { token: g.token } });
  await sleep(1500);
  for (const g of givers) {
    g.donationId = 'don_' + rand();
    g.paymentId = (await call('POST', '/api/donor/pledge', { body: { token: g.token, donationId: g.donationId, giftSen: g.giftSen, secondsOnPage: 5 } })).json?.payment?.paymentId;
  }
  for (const g of givers) await call('POST', '/api/donor/settle', { body: { token: g.token, paymentId: g.paymentId, outcome: 'succeeded' } });
  const third = (await ask([link('D-third')])).json?.results?.[0]?.token;
  await call('POST', '/api/donor/open', { body: { token: third } });
  const tooLate = await call('POST', '/api/donor/pledge', { body: { token: third, donationId: 'don_' + rand(), giftSen: 5000, secondsOnPage: 5 } });
  check(tooLate.status === 409 && tooLate.json?.code === 'covered', 'a third donor finds the bill covered, and no checkout is opened', `HTTP ${tooLate.status} ${JSON.stringify(tooLate.json).slice(0, 200)}`);
  const second = await command('disburse', [givers[0].donationId, { payee: 'Klinik Haiwan Contoh Tiga', payoutRef: 'CHECK-2' }]);
  const all = await ledgerNow();
  check(second.status === 200 && all.slice(-2).map((e) => e.type).join(',') === 'disbursed,kept' && all.at(-1)?.donationId === givers[1].donationId,
    'the payout that covers the bill sets the other gift aside in the same step', `HTTP ${second.status} ${second.json?.error ?? ''} · ${all.slice(-3).map((e) => e.type).join(',')}`);
  const book = new Ledger({ store: new MemoryStore(all), secret: 'not-needed-to-verify', bills: DEMO_BILLS });
  const kopi = book.bills()['bill-kopi'] ?? {}, owed = DEMO_BILLS.find((b) => b.id === 'bill-kopi').totalSen;
  check(kopi.disbursedSen === owed && kopi.heldSen > 0 && kopi.disbursedSen + kopi.heldSen === kopi.netSen, 'the clinic has been paid the whole bill and not a sen more; the rest is set aside for the rescuer’s next bill', JSON.stringify(kopi).slice(0, 300));
  console.log(`        bill ${rm(owed)} · arrived after fees ${rm(kopi.netSen ?? 0)} · paid to the clinic ${rm(kopi.disbursedSen ?? 0)} · set aside ${rm(kopi.heldSen ?? 0)}`);
  check((await book.verify()).ok, 'the longer ledger still checks out, fingerprint by fingerprint');
  const noRefund = await command('refund', [givers[1].paymentId]);
  check(noRefund.status === 409 && /set aside for the rescuer’s next bill/.test(noRefund.json?.error ?? ''), 'a gift that was set aside cannot be refunded by a click either', `HTTP ${noRefund.status} ${noRefund.json?.error ?? ''}`);
  const theirs = (await call('POST', '/api/donor/open', { body: { token: givers[1].token } })).json?.entries ?? [];
  check(story(theirs, givers[1].donationId) === 'pledged,paid,allocated,kept', 'and that donor’s own page is told so', story(theirs, givers[1].donationId));
  check((await call('GET', `/api/spaces/${space}/entries`, { key: 'not-the-key' })).status === 403, 'the ledger cannot be read without the space’s key');
} finally {
  const gone = await call('POST', `/api/spaces/${space}/delete`, { key });
  check(gone.json?.deleted === true, 'the test space is deleted again');
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
/** True when version `v` (say "1.0.3") is lower than `than`. */
function lower(v, than) {
  const [a, b] = [v, than].map((x) => String(x ?? '').split('.').map((n) => Number(n) || 0));
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}
if (failed && lower(health.json?.version, NEEDS)) console.log(`This server says it is version ${health.json?.version ?? 'unknown'}. The checks after “the payout to the clinic is recorded” need ${NEEDS} or later:\nin the folder server/, run \`npx wrangler deploy\`, then run this again.`);
process.exit(failed ? 1 : 0);
