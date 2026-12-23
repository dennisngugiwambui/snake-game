import test from 'node:test';
import assert from 'node:assert/strict';
import { poisonAt, payout } from './fair.mjs';

test('average return matches the published rate at any cash-out point', () => {
  const rtp = 0.3, step = 0.02, N = 200000;
  for (const target of [1, 10, 50]) {
    let paid = 0;
    for (let i = 0; i < N; i++) if (poisonAt('seed', `r${i}`, rtp, step) > target) paid += payout(1000, target, step);
    const got = paid / (N * 1000);
    assert.ok(Math.abs(got - rtp) < 0.01, `target ${target}: ${got}`);
  }
});
