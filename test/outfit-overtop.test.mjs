// A top worn over a top (VRMX-A §7.2, D49a to D49e; VRMX-W W46; vrmx-studio Docs/plans/CLOTHING-NEXT.md, "A3"): two
// items in `tops` are worn together when their `layer` differs, the higher over; a top made to go over another writes
// layer 1 (its recipe's `overTop`); the fit is ordered by slot, then by layer; putting a top on takes off the top of its
// layer only; tops made before (all of layer 0) still take each other's place.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsClash, slotProblems, addItem, putOn, closetOf } from '../src/closet/index.js';
import { newRecipe, wornAs, cannotWearTogether, wearableSet, wornOver, buildOrder, layersOf, tuckOf, outfitItem, outfitBody, makeGarment, itemLayerOf, isOverTop } from '../src/outfit/index.js';
import { createBundle } from '../src/vrmxa.js';
import { readItem, writeItem } from '../src/vrmxw.js';
import { setWear } from '../src/item/index.js';
import { parseGlb } from '../src/glb.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const over = (id, values = {}) => { const r = newRecipe(id); Object.assign(r.values, { overTop: 'yes' }, values); return r; };
const TOP = { slot: 'tops', type: 'top' };

test('the rule: two tops are worn together when their layers differ, one top per layer', () => {
  assert.equal(itemsClash(TOP, TOP), true);
  assert.equal(itemsClash({ ...TOP, layer: 0 }, { ...TOP, layer: 1 }), false);
  assert.equal(itemsClash({ ...TOP, layer: 1 }, { ...TOP, layer: 1 }), true);
  assert.equal(itemsClash(TOP, { ...TOP, layer: 1 }), false); // no layer recorded is 0
  assert.equal(itemsClash({ ...TOP, layer: 2 }, { ...TOP, layer: 1 }), false);
  // a onepiece takes any top's place, of any layer
  assert.equal(itemsClash({ slot: 'onepiece', type: 'dress' }, { ...TOP, layer: 1 }), true);
  // the layer opens `tops` only: two items of other slots still clash whatever their layers
  assert.equal(itemsClash({ slot: 'outer', type: 'jacket', layer: 0 }, { slot: 'outer', type: 'jacket', layer: 1 }), true);
  assert.equal(itemsClash({ slot: 'bottoms', type: 'skirt', layer: 0 }, { slot: 'bottoms', type: 'pants', layer: 1 }), true);
});

test('a recipe: overTop is written as layer 1, changes nothing else of how the item is worn, and is optional', () => {
  const sh = newRecipe('shirt'), ho = newRecipe('hoodie'), oh = over('hoodie');
  assert.deepEqual(wornAs(sh), { slot: 'tops', type: 'top' });
  assert.deepEqual(wornAs(oh), { slot: 'tops', type: 'top', layer: 1 });
  assert.equal(itemLayerOf('top', oh.values), 1);
  assert.equal(itemLayerOf('top', { overTop: 'no' }), 0);
  assert.equal(itemLayerOf('outer', { overTop: 'yes' }), 0);
  assert.equal(cannotWearTogether(sh, ho), true);
  assert.equal(cannotWearTogether(sh, oh), false);
  assert.equal(cannotWearTogether(oh, over('longsleeve')), true);
  assert.equal(cannotWearTogether(newRecipe('dress'), oh), true);
  assert.equal(isOverTop(oh), true);
  assert.equal(isOverTop(ho), false);
  assert.equal('overTop' in newRecipe('hoodie').values, false);
  // a reading's wearable set keeps both, and sets a third top of either layer aside
  assert.deepEqual(wearableSet([sh, oh]).keep, [0, 1]);
  assert.deepEqual(wearableSet([sh, oh, newRecipe('tshirt')]).aside.map((a) => a.index), [2]);
});

test('in an outfit a top over a top lies over every other top, whatever the order, and is worn out when one under it is', () => {
  const sh = newRecipe('shirt'), oh = over('hoodie'), sk = newRecipe('skirt');
  assert.deepEqual(wornOver([oh, sh]), [[1], []]);
  assert.deepEqual(wornOver([sh, oh]), [[], [0]]);
  assert.deepEqual(buildOrder([oh, sh]), [1, 0]);
  // tucked in, both go under the skirt; the over-top over the shirt
  assert.deepEqual(wornOver([oh, sh, sk]), [[1], [], [0, 1]]);
  // the shirt worn out over the skirt: the top over it is worn out too, over both
  const out = newRecipe('shirt'); out.values.tuck = 'out';
  const L = layersOf([oh, out, sk]);
  assert.equal(L[0], L[1]);
  assert.deepEqual(wornOver([oh, out, sk])[0].sort(), [1, 2]);
  assert.equal(tuckOf([oh, out, sk], 0).lies, 'out');
  // a top over a top and a jacket: the jacket over both
  const jk = newRecipe('jacket');
  assert.deepEqual(wornOver([jk, oh, sh])[0].sort(), [1, 2]);
  assert.deepEqual(wornOver([jk, oh, sh])[1], [2]);
});

test('overTop changes no geometry: a top built alone is the same, vertex for vertex', { skip: noSpec, timeout: 120000 }, () => {
  const body = outfitBody(parseGlb(specVrm()));
  for (const id of ['hoodie', 'shirt', 'tank']) {
    const a = makeGarment(body, newRecipe(id)), b = makeGarment(body, over(id));
    assert.equal(a.parts.length, b.parts.length, id);
    a.parts.forEach((p, k) => assert.deepEqual([...b.parts[k].position], [...p.position], `${id} part ${k}`));
  }
});

test('the closet: a top over a top is worn with a top, and put on takes off the top of the same layer only', { skip: noSpec, timeout: 240000 }, async () => {
  const SPEC = specVrm();
  const make = async (r) => (await outfitItem(SPEC, r, { meta: META })).bytes;
  const shirt = await make(newRecipe('shirt')), hoodie = await make(over('hoodie')), tee = await make(newRecipe('tshirt')), cardi = await make(over('longsleeve'));
  // the item records its layer; one made with no overTop records 0, as every item has
  assert.equal((await readItem(hoodie)).manifest.layer, 1);
  assert.equal((await readItem(shirt)).manifest.layer, 0);
  const b = createBundle({ avatar: SPEC });
  const id = {};
  for (const [k, bytes] of Object.entries({ shirt, hoodie, tee, cardi })) id[k] = (await addItem(b, bytes)).id;
  await putOn(b, id.shirt);
  const r1 = await putOn(b, id.hoodie);
  assert.deepEqual(r1.removed, []);
  assert.deepEqual(closetOf(b).worn.items, [id.shirt, id.hoodie]);
  assert.deepEqual(slotProblems(closetOf(b), closetOf(b).worn.items), []);
  // a top of layer 0 takes the shirt's place, not the hoodie's
  const r2 = await putOn(b, id.tee);
  assert.deepEqual(r2.removed, [id.shirt]);
  assert.deepEqual(closetOf(b).worn.items.sort(), [id.hoodie, id.tee].sort());
  // a second top of layer 1 takes the hoodie's
  const r3 = await putOn(b, id.cardi);
  assert.deepEqual(r3.removed, [id.hoodie]);
  // a list with two tops of one layer is the problem it was; of layer 1 it says so
  assert.match(slotProblems(closetOf(b), [id.shirt, id.tee]).join(), /2 items in the slot "tops": one per slot except accessory/);
  assert.match(slotProblems(closetOf(b), [id.hoodie, id.cardi]).join(), /2 items in the slot "tops" of layer 1: one top per layer/);
});

test('a layer set by hand on a top with no overTop: worn with a top of layer 0, in the order put on', { skip: noSpec, timeout: 240000 }, async () => {
  const SPEC = specVrm();
  const shirt = (await outfitItem(SPEC, newRecipe('shirt'), { meta: META })).bytes;
  const plain = (await outfitItem(SPEC, newRecipe('hoodie'), { meta: META })).bytes;
  const lifted = await writeItem(setWear(await readItem(plain), { layer: 1 }));
  const b = createBundle({ avatar: SPEC });
  const s = (await addItem(b, shirt)).id, h = (await addItem(b, lifted)).id;
  await putOn(b, s);
  assert.deepEqual((await putOn(b, h)).removed, []);
  assert.deepEqual(closetOf(b).worn.items, [s, h]);
});
