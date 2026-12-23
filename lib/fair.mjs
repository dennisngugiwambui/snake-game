import { createHash, createHmac, randomBytes } from 'node:crypto';

export const MAX_FOODS = 200;
export const newSeed = () => randomBytes(32).toString('hex');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Which food (1-based) is poisonous. MAX_FOODS + 1 means none.
 *  P(survive n foods) = rtp / (1 + step*n), so every cash-out point returns rtp on average. */
export function poisonAt(serverSeed, clientSeed, rtp, step) {
  const hex = createHmac('sha256', serverSeed).update(clientSeed).digest('hex').slice(0, 13);
  const u = parseInt(hex, 16) / 2 ** 52;
  if (u === 0) return MAX_FOODS + 1;
  const n = Math.max(1, Math.ceil((rtp / u - 1) / step));
  return Math.min(n, MAX_FOODS + 1);
}

/** Payout in cents after n foods. */
export const payout = (stake, n, step) => Math.floor(stake * (1 + step * n) + 1e-6);
