// Billplz, a Malaysian payment provider (FPX, DuitNow QR, cards). This adapter talks to Billplz's SANDBOX only:
// the host is a constant, not a setting, so no configuration mistake can point the demo at real money.
// Written from Billplz's published API v3 documentation (https://www.billplz.com/api).
import { hmacHex, safeEqual } from '../../site/js/core/crypto.js';

export const BILLPLZ_SANDBOX = 'https://www.billplz-sandbox.com';

/**
 * The text Billplz signs: each field as key followed by value, sorted without regard to case, joined by "|".
 * The signature itself is left out.
 */
export function signatureSource(params) {
  return Object.entries(params).filter(([key]) => key !== 'x_signature').map(([key, value]) => `${key}${value ?? ''}`)
    .sort((a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }).join('|');
}
export const xSignature = (params, key) => hmacHex(key, signatureSource(params));
export async function verifyXSignature(params, key) {
  return typeof params?.x_signature === 'string' && safeEqual(params.x_signature, await xSignature(params, key));
}

const auth = (apiKey) => 'Basic ' + btoa(apiKey + ':');
const problem = (res, data) => `HTTP ${res.status}` + (data?.error?.message ? ': ' + [].concat(data.error.message).join('; ').slice(0, 160) : '');

/** Opens a bill in Billplz's sandbox. The payer is sent to `url` on the answer. Amounts are in sen. */
export async function createBill({ apiKey, collectionId, amountSen, name, email, description, callbackUrl, redirectUrl, reference, fetch }) {
  const body = new URLSearchParams({ collection_id: collectionId, email, name: String(name).slice(0, 255), amount: String(amountSen), callback_url: callbackUrl,
    description: String(description).slice(0, 200), redirect_url: redirectUrl, reference_1_label: 'Donation', reference_1: String(reference).slice(0, 120) });
  const res = await fetch(`${BILLPLZ_SANDBOX}/api/v3/bills`, { method: 'POST', headers: { Authorization: auth(apiKey), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() });
  const data = await res.json().catch(() => null);
  if (!res.ok || typeof data?.id !== 'string' || typeof data?.url !== 'string') throw new Error(`Billplz’s sandbox did not open a bill (${problem(res, data)}).`);
  return readBill(data);
}

/** Asks Billplz what it holds for one bill. This is the copy the server believes. */
export async function getBill({ apiKey, id, fetch }) {
  const res = await fetch(`${BILLPLZ_SANDBOX}/api/v3/bills/${encodeURIComponent(id)}`, { headers: { Authorization: auth(apiKey), Accept: 'application/json' } });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.id !== id) throw new Error(`Billplz’s sandbox did not return the bill (${problem(res, data)}).`);
  return readBill(data);
}

/** "2018-09-27 15:15:09 +0800" as milliseconds, or undefined. */
export function paidAtMs(text) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)? ?([+-]\d{2}):?(\d{2})$/.exec(String(text ?? '').trim());
  const ms = m ? Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : Date.parse(String(text ?? ''));
  return Number.isFinite(ms) ? ms : undefined;
}

/** One shape for a bill, whether it came as JSON from the API or as form fields in a callback. */
export function readBill(b) {
  const int = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : NaN);
  return { id: String(b.id ?? ''), collectionId: String(b.collection_id ?? ''), paid: b.paid === true || b.paid === 'true', state: String(b.state ?? ''),
    amountSen: int(b.amount), paidAmountSen: int(b.paid_amount), url: typeof b.url === 'string' ? b.url : undefined, paidAtMs: paidAtMs(b.paid_at) };
}

/** True when the server has what it needs to use Billplz's sandbox. */
export const billplzReady = (env) => typeof env?.BILLPLZ_API_KEY === 'string' && env.BILLPLZ_API_KEY.length > 8 && typeof env?.BILLPLZ_COLLECTION_ID === 'string' && env.BILLPLZ_COLLECTION_ID.length > 2;
