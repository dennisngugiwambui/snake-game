import test from 'node:test';
import assert from 'node:assert/strict';
import { poisonAt } from './fair.mjs';
import { LEVELS, levelOf, odds } from './rules.mjs';

test('each level poisons as often as its card says', () => {
  const N = 100000;
  for (const [name, l] of Object.entries(LEVELS)) {
    assert.equal(levelOf(l), name);
    const o = odds(l);
    const at = Array.from({ length: N }, (_, i) => poisonAt(name, `r${i}`, o.first, o.gain, l.firstRisk / 100));
    for (const n of [1, 4, 7]) {
      const got = at.filter((x) => x <= n).length / N;
      assert.ok(Math.abs(got - o.poisonedWithin(n)) < 0.01, `${name} within ${n}: ${got}`);
    }
  }
  assert.ok(odds(LEVELS.hard).poisonedWithin(4) > 0.55 && odds(LEVELS.easy).poisonedWithin(4) < 0.25);
});
