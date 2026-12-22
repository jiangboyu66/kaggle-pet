// Personal appeal links. The payload is signed so a link cannot be edited to point at another bill or donor.
import { hmacHex, safeEqual, b64url, canonical } from './crypto.js';

/** @param {{appealId:string, donorId:string, billId:string, ladder:number[], expires:number, match?:boolean}} payload */
export async function signAppeal(payload, secret) {
  const body = b64url.encode(canonical(payload));
  return body + '.' + (await hmacHex(secret, body));
}

/** Returns the payload, or throws with a reason a person can read. */
export async function readAppeal(token, secret, now = Date.now()) {
  const [body, sig, extra] = String(token ?? '').split('.');
  if (!body || !sig || extra !== undefined) throw new Error('This link is incomplete.');
  if (!safeEqual(sig, await hmacHex(secret, body))) throw new Error('This link has been changed and cannot be trusted.');
  let payload;
  try { payload = JSON.parse(b64url.decode(body)); } catch { throw new Error('This link cannot be read.'); }
  if (!(payload.expires > now)) throw new Error('This link has expired.');
  return payload;
}

/**
 * The name to greet a donor by, or '' when what is on file does not read like a person's name (an ID, an email, a number).
 * The whole name is kept. Its first word is a title (“Encik”, “Dr.”) or a family name (“Tan”) too often to stand alone.
 */
export function greetingName(name) {
  const s = String(name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 60) return '';
  if (!/^[\p{L}\p{M} .'’\-/]+$/u.test(s)) return '';
  if ((s.match(/\p{L}/gu) ?? []).length < 2) return '';
  return s;
}
