// Small synthesised effects, so there are no audio files to load on a phone.
let ctx;
export const muted = () => typeof localStorage !== 'undefined' && localStorage.getItem('muted') === '1';
export const setMuted = (v) => localStorage.setItem('muted', v ? '1' : '0');

// Browsers only start audio from a touch or key press, so it is woken there.
if (typeof window !== 'undefined') {
  const wake = () => { try { ctx ??= new AudioContext(); if (ctx.state !== 'running') ctx.resume(); } catch { /* no audio */ } };
  addEventListener('pointerdown', wake, true);
  addEventListener('keydown', wake, true);
}

const NOTES = { eat: [[660, 0], [990, 0.06]], cash: [[523, 0], [659, 0.09], [784, 0.18], [1047, 0.27]], lose: [[110, 0]], start: [[392, 0], [587, 0.09]] };
export function play(name) {
  if (muted()) return;
  navigator.vibrate?.(name === 'lose' ? 140 : 20);
  // A sound queued while audio is asleep would play late, during a later round. Better to skip it.
  if (ctx?.state !== 'running') return;
  for (const [freq, at] of NOTES[name]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = name === 'lose' ? 'sine' : 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(name === 'lose' ? 0.22 : 0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.2);
  }
}
