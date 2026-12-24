import { createHash, createHmac, randomBytes } from 'node:crypto';

export const MAX_FOODS = 200;
export const newSeed = () => randomBytes(32).toString('hex');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Which apple (1-based) is poisoned. `risk` is the chance that it is already the first. MAX_FOODS + 1 means none.
 *  With q = 1 - risk, and rtp and step already divided by q (so a safe first apple pays more):
 *  P(survive n) = q*rtp / (rtp + step*(n-1)) and apple n pays rtp + step*(n-1), so every cash-out point returns q*rtp on average. */
export function poisonAt(serverSeed, clientSeed, rtp, step, risk = 0) {
  const hex = createHmac('sha256', serverSeed).update(clientSeed).digest('hex').slice(0, 13);
  const u = parseInt(hex, 16) / 2 ** 52;
  if (u === 0) return MAX_FOODS + 1;
  const q = 1 - risk;
  if (u > q) return 1;
  return Math.min(1 + Math.max(1, Math.ceil((rtp * (q / u - 1)) / step)), MAX_FOODS + 1);
}

/** Payout in cents after n apples. */
export const payout = (stake, n, step, rtp) => (n < 1 ? 0 : Math.floor(stake * (rtp + step * (n - 1)) + 1e-6));
