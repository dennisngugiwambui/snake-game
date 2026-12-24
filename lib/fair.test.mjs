import test from 'node:test';
import assert from 'node:assert/strict';
import { poisonAt, payout } from './fair.mjs';

test('the first apple is poisoned as often as set, and every cash-out point returns the published rate', () => {
  const back = 0.9, gain = 0.1, N = 200000;
  for (const risk of [0, 0.1, 0.3]) {
    const rtp = back / (1 - risk), step = gain / (1 - risk);
    const at = Array.from({ length: N }, (_, i) => poisonAt('seed', `r${i}`, rtp, step, risk));
    assert.ok(Math.abs(at.filter((n) => n === 1).length / N - risk) < 0.01, `first apple at risk ${risk}`);
    for (const target of [1, 2, 10, 50]) {
      const got = (at.filter((n) => n > target).length * payout(1000, target, step, rtp)) / (N * 1000);
      assert.ok(Math.abs(got - back) < 0.015, `risk ${risk}, target ${target}: ${got}`);
    }
  }
});
