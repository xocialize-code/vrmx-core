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

import { outfitBody, buildOutfit, makeGarment } from '../src/outfit/index.js';
import { makeSurface, nearest, wornPlan } from '../src/fit/index.js';
import { outfitItem, recipeOfItem } from '../src/outfit/index.js';
import { readItem } from '../src/vrmxw.js';
import { specVrm, noSpec } from './helpers.mjs';

test('leggings over a thick knee sock do not stand out above its rim (the edge rule at a corner of the rim)', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm()), skin = makeSurface(body.pos, body.index, { cell: 0.02 });
  const l = legs(0.3), socks = newRecipe('socks', { values: { length: 0.62, thickness: 0.37 } });
  l.values.fit = 0.07;
  const [, over] = buildOutfit(body, [socks, l]), alone = makeGarment(body, l);
  let sockTop = -Infinity;
  const [s] = buildOutfit(body, [socks]); for (const p of s.parts) for (let i = 1; i < p.position.length; i += 3) sockTop = Math.max(sockTop, p.position[i]);
  let most = 0;
  over.parts.forEach((p, k) => { const a = alone.parts[k].position, b = p.position; for (let i = 0; i < b.length; i += 3) if (b[i + 1] > sockTop + 0.01) {
    const d = (x) => nearest(skin, [x[i], x[i + 1], x[i + 2]], 0.2)?.d ?? 0;
    most = Math.max(most, d(b) - d(a));
  } });
  assert.ok(most < 0.008, `above the sock's rim the leggings stand out ${(most * 1000).toFixed(1)} mm more than alone`);
});

test('leggings worn over socks are built over them however they were made; tights and trousers are not', { skip: noSpec, timeout: 600000 }, async () => {
  const SPEC = specVrm(), META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
  const read = async (bytes) => { const item = await readItem(bytes); return { manifest: item.manifest, fitting: null, recipe: await recipeOfItem(item) }; };
  const S = await read((await outfitItem(SPEC, newRecipe("socks"), { meta: META })).bytes);
  const lies = [];
  for (const l of [legs(0.3), legs(0.05), newRecipe('pants')]) {
    const L = await read((await outfitItem(SPEC, l, { meta: META })).bytes);
    lies.push(wornPlan([{ id: 'l', ...L }, { id: 's', ...S }]).byId.get('l').lies);
  }
  assert.deepEqual(lies, [true, false, false]);
});
