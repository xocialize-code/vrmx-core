// A top worn over a top (VRMX-A §7.2, D49a to D49e; VRMX-W W46; vrmx-studio Docs/plans/CLOTHING-NEXT.md, "A3"): two
// items in `tops` are worn together when their `layer` differs, the higher over; a top made to go over another writes
// layer 1 (its recipe's `overTop`); the fit is ordered by slot, then by layer; putting a top on takes off the top of its
// layer only; tops made before (all of layer 0) still take each other's place.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsClash, slotProblems, addItem, putOn, closetOf, drawAvatar } from '../src/closet/index.js';
import { newRecipe, wornAs, cannotWearTogether, wearableSet, wornOver, buildOrder, buildOutfit, layersOf, tuckOf, outfitItem, outfitItems, outfitBody, makeGarment, itemLayerOf, isOverTop, fromReading, recipeOfItem } from '../src/outfit/index.js';
import { AS_BEFORE } from '../src/outfit/then.js';
import { createBundle as newBundle, writeBundle } from '../src/vrmxa.js';
import { setDocument } from '../src/index.js';
import { checkBundle } from '../src/checker.js';
import { specChecker } from '../src/node/spec-check.js';
import { slotClashes } from '../src/import/session.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { readAccessor } from '../src/glb.js';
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
  // a onepiece takes the place of a top of layer 0, and is worn under a top of a higher layer (D50a)
  assert.equal(itemsClash({ slot: 'onepiece', type: 'dress' }, { ...TOP, layer: 1 }), false);
  assert.equal(itemsClash({ ...TOP, layer: 2 }, { slot: 'onepiece', type: 'dress' }), false);
  assert.equal(itemsClash({ slot: 'onepiece', type: 'dress' }, TOP), true);
  assert.equal(itemsClash({ slot: 'onepiece', type: 'dress' }, { ...TOP, layer: 0 }), true);
  assert.equal(itemsClash({ slot: 'onepiece', type: 'dress' }, { slot: 'bottoms', type: 'skirt' }), true);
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
  assert.equal(cannotWearTogether(newRecipe('dress'), oh), false); // D50a
  assert.equal(cannotWearTogether(newRecipe('dress'), sh), true);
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

// ---- the second try: the edge rule over a top (cloth over a tank's armholes or a short sleeve's end stood out at the
// shoulder: 91 mm for a long sleeve over a tank on Spec, 78 to 93 mm for a jacket, as on the pushed code)

const TALL = { 'body.height': 1, 'body.neckLength': 1 };
const most = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
function meshOf(bytes, re) {
  const g = parseGlb(bytes), m = g.json.meshes.find((x) => re.test(x.name || ''));
  return m ? readAccessor(g.json, g.bin, m.primitives[0].attributes.POSITION) : null;
}
async function worn(SPEC, list, edits = null) {
  const b = newBundle({ avatar: SPEC }), ids = [];
  for (const bytes of list) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { r: await drawAvatar(b, { spec: SPEC, hideSkin: false }), ids };
}

test('a long sleeve and a jacket over a tank top do not stand out at the shoulders', { skip: noSpec, timeout: 120000 }, () => {
  const body = outfitBody(parseGlb(specVrm()));
  const tank = newRecipe('tank');
  for (const [name, r] of [['a long sleeve over it', over('longsleeve')], ['a jacket', Object.assign(newRecipe('jacket'), {})]]) {
    const alone = makeGarment(body, r).parts[0].position, on = buildOutfit(body, [tank, r]).at(-1).parts[0].position;
    assert.ok(most(alone, on) <= 0.015, `${name}: moved ${(most(alone, on) * 1000).toFixed(1)} mm from itself alone`);
  }
});

test('a jacket made over a tank before the edge rule over a top is known, and drawn from the build of now', { skip: noSpec, timeout: 300000 }, async () => {
  // (made here by the build of then, AS_BEFORE: the bars of CLOTHING-NEXT.md A3 check items made by the earlier trees)
  const SPEC = specVrm(), tank = newRecipe('tank'), jacket = newRecipe('jacket');
  const [t] = await outfitItems(SPEC, [tank], { meta: META });
  const old = await outfitItem(SPEC, jacket, { meta: META, over: [tank], [AS_BEFORE]: true });
  const now = (await outfitItems(SPEC, [tank, jacket], { meta: META }))[1];
  assert.deepEqual((await recipeOfItem(old.bytes)).build.over.map((o) => o.family), ['top']);
  for (const edits of [null, TALL]) {
    const a = await worn(SPEC, [t.bytes, old.bytes], edits), b = await worn(SPEC, [t.bytes, now.bytes], edits);
    assert.deepEqual(a.ids.map((id) => a.r.methods[id]), ['recipe', 'recipe'], `${edits ? 'tall' : 'Spec'}: neither refused`);
    assert.deepEqual([...meshOf(a.r.bytes, /^Jacket/)], [...meshOf(b.r.bytes, /^Jacket/)], `${edits ? 'tall' : 'Spec'}: as the jacket made now`);
  }
});

test('the fit is ordered by slot, then by layer: a top of layer 1 after a top and before a coat of layer 0', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm();
  // three items that keep no recipe (as imported): Spec-fitted, in the fit's order
  const bare = async (r, layer) => { const it = await readItem((await outfitItem(SPEC, r, { meta: META })).bytes); it.entries.delete('recipe.json'); return writeItem(layer ? setWear(it, { layer }) : it); };
  const coat = await bare(newRecipe('jacket')), shirt = await bare(newRecipe('shirt')), cardi = await bare(newRecipe('hoodie'), 1);
  const { r, ids } = await worn(SPEC, [coat, cardi, shirt], TALL);
  const order = r.fit.items.map((x) => ids.indexOf(x.id)).filter((k) => k >= 0);
  assert.deepEqual(order, [2, 1, 0]);
});

test('the checkers read two tops of different layers as worn together, and two of one layer as the error', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm(), sc = specChecker();
  const shirt = (await outfitItem(SPEC, newRecipe('shirt'), { meta: META })).bytes, tee = (await outfitItem(SPEC, newRecipe('tshirt'), { meta: META })).bytes;
  const hoodie = (await outfitItem(SPEC, over('hoodie'), { meta: META })).bytes;
  for (const [name, pair, ok] of [['layers 0 and 1', [shirt, hoodie], true], ['two of layer 0', [shirt, tee], false]]) {
    const bundle = newBundle({ avatar: SPEC });
    const x = await addItem(bundle, pair[0]), y = await addItem(bundle, pair[1]);
    const c = closetOf(bundle); c.worn.items = [x.id, y.id]; setDocument(bundle, 'closet', c);
    const bytes = await writeBundle(bundle);
    const ours = (await checkBundle(bytes)).filter((f) => f.severity === 'error').map((f) => f.code);
    const theirs = sc.checkFile(bytes, { name: 'case.vrmxa' }).filter((f) => f.severity === 'error').map((f) => f.code);
    assert.deepEqual([...new Set(ours)], ok ? [] : ['closet.c4'], `${name}: the reference checker`);
    assert.deepEqual([...new Set(theirs)], ok ? [] : ['closet.c4'], `${name}: the specification's own checker`);
  }
  const g = (id, name, layer) => ({ id, name, slot: 'tops', type: 'top', layer, status: 'waiting' });
  assert.deepEqual(slotClashes({ groups: [g('a', 'Shirt', 0), g('b', 'Cardigan', 1)] }), []);
  assert.deepEqual(slotClashes({ groups: [g('a', 'Shirt', 0), g('b', 'Tee', 0)] }).map((c) => c.slot), ['tops']);
});

test('a dress read beside two tops: the dress and the top over it are kept, the top under is set aside (D50a)', () => {
  // (the two sets as large, the dress and the over-top, the two tops, tie; a tie keeps the one with a onepiece)
  const r = fromReading({ garments: [{ kind: 'dress', color: 'red' }, { kind: 'tshirt', color: 'white' }, { kind: 'hoodie', color: 'grey' }] });
  assert.deepEqual(r.recipes.map((x) => x.preset), ['dress', 'hoodie']);
  assert.equal(r.recipes[1].values.overTop, 'yes');
  assert.deepEqual(r.setAside.map((a) => a.recipe.preset), ['tshirt']);
});

// ---- a top over a dress (VRMX-A D50a to D50d; CLOTHING-NEXT.md "D50")

test('in an outfit a top over a top lies over a dress, whichever is listed first, and lies out over it (D50b)', () => {
  for (const list of [[newRecipe('dress'), over('hoodie')], [over('hoodie'), newRecipe('dress')]]) {
    const d = list.findIndex((r) => r.family === 'dress'), t = 1 - d;
    assert.deepEqual(wornOver(list)[t], [d]);
    assert.deepEqual(wornOver(list)[d], []);
    assert.equal(tuckOf(list, t).lies, 'out');
    assert.equal(tuckOf(list, t).over, d);
    assert.deepEqual(buildOrder(list), [d, t]);
  }
});

test('the closet: a dress is worn under a top of layer 1; putting on keeps it, a top of layer 0 takes its place (D50c)', { skip: noSpec, timeout: 240000 }, async () => {
  const SPEC = specVrm();
  const make = async (r) => (await outfitItem(SPEC, r, { meta: META })).bytes;
  const b = createBundle({ avatar: SPEC });
  const id = {};
  for (const [k, r] of Object.entries({ dress: newRecipe('dress'), shirt: newRecipe('shirt'), cardi: over('longsleeve'), skirt: newRecipe('skirt') })) id[k] = (await addItem(b, await make(r))).id;
  await putOn(b, id.shirt);
  await putOn(b, id.cardi);
  // a dress put on takes off the shirt (layer 0), and keeps the cardigan (layer 1)
  assert.deepEqual((await putOn(b, id.dress)).removed, [id.shirt]);
  assert.deepEqual(closetOf(b).worn.items.sort(), [id.cardi, id.dress].sort());
  assert.deepEqual(slotProblems(closetOf(b), closetOf(b).worn.items), []);
  // the cardigan taken off and put on again keeps the dress
  closetOf(b).worn.items = [id.dress];
  assert.deepEqual((await putOn(b, id.cardi)).removed, []);
  // a top of layer 0 takes the dress's place, and keeps the cardigan
  assert.deepEqual((await putOn(b, id.shirt)).removed, [id.dress]);
  assert.deepEqual(closetOf(b).worn.items.sort(), [id.cardi, id.shirt].sort());
  // a dress with bottoms, or with a top of layer 0, is the problem it was
  assert.match(slotProblems(closetOf(b), [id.dress, id.shirt]).join(), /a onepiece with tops of layer 0 or bottoms/);
  assert.match(slotProblems(closetOf(b), [id.dress, id.skirt]).join(), /a onepiece with tops of layer 0 or bottoms/);
});

test('the checkers take a dress worn under a top of layer 1, and refuse one with a top of layer 0 (D50a)', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm(), sc = specChecker();
  const dress = (await outfitItem(SPEC, newRecipe('dress'), { meta: META })).bytes, shirt = (await outfitItem(SPEC, newRecipe('shirt'), { meta: META })).bytes;
  const hoodie = (await outfitItem(SPEC, over('hoodie'), { meta: META })).bytes;
  for (const [name, pair, ok] of [['a dress and a top of layer 1', [dress, hoodie], true], ['a dress and a top of layer 0', [dress, shirt], false]]) {
    const bundle = newBundle({ avatar: SPEC });
    const x = await addItem(bundle, pair[0]), y = await addItem(bundle, pair[1]);
    const c = closetOf(bundle); c.worn.items = [x.id, y.id]; setDocument(bundle, 'closet', c);
    const bytes = await writeBundle(bundle);
    const ours = (await checkBundle(bytes)).filter((f) => f.severity === 'error').map((f) => f.code);
    const theirs = sc.checkFile(bytes, { name: 'case.vrmxa' }).filter((f) => f.severity === 'error').map((f) => f.code);
    assert.deepEqual([...new Set(ours)], ok ? [] : ['closet.c4'], `${name}: the reference checker`);
    assert.deepEqual([...new Set(theirs)], ok ? [] : ['closet.c4'], `${name}: the specification's own checker`);
  }
  const g = (id, name, slot, layer) => ({ id, name, slot, type: slot === 'onepiece' ? 'dress' : 'top', layer, status: 'waiting' });
  assert.deepEqual(slotClashes({ groups: [g('a', 'Dress', 'onepiece', 0), g('b', 'Cardigan', 'tops', 1)] }), []);
  assert.deepEqual(slotClashes({ groups: [g('a', 'Dress', 'onepiece', 0), g('b', 'Shirt', 'tops', 0)] }).map((c) => c.slot), ['onepiece']);
});

test('a loose shirt made to go over a top, worn over a dress with half sleeves, does not stand out at the shoulder (D50, the edge rule)', { skip: noSpec, timeout: 120000 }, () => {
  const body = outfitBody(parseGlb(specVrm()));
  const dress = newRecipe('dress'); Object.assign(dress.values, { length: 0.39, flare: 0.59, sleeve: 0.52, fit: 0.1, neckline: 'boat', neckDepth: 0.35 });
  const shirt = over('shirt', { fit: 0.76, length: 0.35 });
  const alone = makeGarment(body, shirt).parts[0].position, on = buildOutfit(body, [dress, shirt]).at(-1).parts[0].position;
  assert.ok(most(alone, on) <= 0.015, `moved ${(most(alone, on) * 1000).toFixed(1)} mm from itself alone`);
});
