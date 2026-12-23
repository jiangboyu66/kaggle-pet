// Smoke test for a running Second Gift server: walks the path a gift takes and checks what the server answers.
// It creates one demo space, uses it, and deletes it again. Nothing else on the server is touched.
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
  check((await call('GET', `/api/spaces/${space}/entries`, { key: 'not-the-key' })).status === 403, 'the ledger cannot be read without the space’s key');
} finally {
  const gone = await call('POST', `/api/spaces/${space}/delete`, { key });
  check(gone.json?.deleted === true, 'the test space is deleted again');
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
