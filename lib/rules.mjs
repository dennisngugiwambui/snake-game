// Game levels, odds and fees. Plain arithmetic, shared by the server, the screens and the tests.

/** Ready-made levels. Harder means more early poison, a faster-climbing multiplier and less paid back. */
export const LEVELS = {
  easy: { label: 'Easy', about: 'Long runs are common. Small, steady multipliers.', rtp: 95, step: 6, firstRisk: 3 },
  medium: { label: 'Medium', about: 'A fair challenge.', rtp: 90, step: 10, firstRisk: 10 },
  hard: { label: 'Hard', about: 'Poison often strikes early. Survivors climb fast.', rtp: 85, step: 30, firstRisk: 20 },
};
export const levelOf = (s) => Object.keys(LEVELS).find((k) => ['rtp', 'step', 'firstRisk'].every((f) => LEVELS[k][f] === s[f])) ?? 'custom';

/** What a player actually faces for these settings (all in percent). */
export function odds({ rtp, step, firstRisk }) {
  const q = 1 - firstRisk / 100, r = rtp / 100, g = step / 100;
  return {
    first: r / q, gain: g / q,
    poisonedWithin: (n) => 1 - (q * r) / (r + g * (n - 1)),
    half: Math.max(0, Math.floor(1 + (r * (2 * q - 1)) / g)), // half of rounds eat at least this many apples
  };
}
/** The house's fee on a withdrawal, in cents. */
export const feeOn = (cents, percent) => Math.round((cents * percent) / 100);

/** A round left unfinished this long is lost. Long enough to refresh the page or ride out a short network drop. */
export const IDLE_MS = 2 * 60000;
