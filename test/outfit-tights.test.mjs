// Socks lie under leggings, as under trousers, whatever the order; over tights when named after them (FITTING.md §5.8
// rule 9, AB-D-0328). Tights are leggings no thicker than TIGHTS_MAX; the one preset is tights.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, wornOver, isTights, TIGHTS_MAX } from '../src/outfit/index.js';
import { AS_BEFORE } from '../src/outfit/then.js';

const legs = (thickness) => newRecipe('leggings', thickness === undefined ? {} : { values: { thickness } });

test('socks named after tights go over them; under leggings above the line and under trousers, whatever the order', () => {
  assert.equal(isTights(newRecipe('leggings')), true, 'the preset is tights');
  assert.equal(isTights(legs(TIGHTS_MAX)), true);
  assert.equal(isTights(legs(TIGHTS_MAX + 0.01)), false);
  assert.equal(isTights(newRecipe('pants')), false);
  const socks = newRecipe('socks');
  for (const [l, under] of [[legs(0.05), false], [legs(TIGHTS_MAX), false], [legs(0.11), true], [legs(0.6), true], [newRecipe('pants'), true]]) {
    const after = wornOver([l, socks]), before = wornOver([socks, l]);
    assert.deepEqual([after[0].includes(1), after[1].includes(0)], [under, !under], `${l.style} ${l.values.thickness}: socks named after`);
    assert.deepEqual([before[1].includes(0), before[0].includes(1)], [true, false], `${l.style} ${l.values.thickness}: socks named first are under`);
  }
  // the build of then keeps socks named after leggings over them, whatever their thickness
  assert.equal(wornOver([legs(0.6), socks], { [AS_BEFORE]: true })[1].includes(0), true);
});
