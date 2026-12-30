// Time-based one-time codes (RFC 6238), as Google Authenticator reads them: SHA-1, 6 digits, 30 seconds.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const encode = (bytes) => [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('').match(/.{5}/g).map((g) => LETTERS[parseInt(g, 2)]).join('');
const decode = (text) => Buffer.from(([...text].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g) ?? []).map((g) => parseInt(g, 2)));
export const newSecret = () => encode(randomBytes(20));
export const stepAt = (time = Date.now()) => Math.floor(time / 30000);
export function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', decode(secret)).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** The time step a code belongs to, allowing a phone clock 30 seconds out either way; 0 if it is wrong. */
export function matchStep(secret, code, time = Date.now()) {
  code = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return 0;
  return [-1, 0, 1].map((d) => stepAt(time) + d).find((s) => timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) ?? 0;
}
export const otpUri = (secret, account, issuer) => `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
