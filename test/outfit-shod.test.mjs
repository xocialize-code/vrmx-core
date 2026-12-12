// A shoe or a boot worn with trousers or leggings on a reshaped body (FITTING.md §5.8 rule 9; vrmx-studio
// Docs/plans/CLOTHING-NEXT.md, "A2"). Trousers are built again from their recipe on the body; a shoe was carried by
// its bones, and the two moved apart: the boot came through the trousers on a tall body and the trousers through the
// boot on a thin one. Now a shoe that keeps its recipe is built again from it there too, where a leg garment built
// that way comes down to it. Everywhere else it rides its bones as before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, putOn, drawAvatar, setFitting, wornPieces, mergeWorn } from '../src/closet/index.js';
import { newRecipe, outfitItems, outfitBody, shapedOutfitBody, makeGarment, outfitLandmarks, legsReach, recipeOfItem } from '../src/outfit/index.js';
import { shapedSkinning, fitWorn, specContextFor, specModelFor } from '../src/fit/index.js';
import { createBundle } from '../src/vrmxa.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const TALL = { 'body.height': 1, 'body.neckLength': 1 }, SHORT = { 'body.height': -1, 'body.legLength': -1 }, THIN = { 'body.slender': 1, 'body.waistSize': -1 };
const recipe = (x) => { const [id, values] = Array.isArray(x) ? x : [x, {}]; const r = newRecipe(id); Object.assign(r.values, values); return r; };
const made = (SPEC, list) => outfitItems(SPEC, list.map(recipe), { meta: META });

// a character wearing these items on this body, drawn → { r, ids }; `after`: changes made once everything is on
async function worn(SPEC, items, edits = null, after = null) {
  const b = createBundle({ avatar: SPEC }), ids = [];
  for (const m of items) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
  if (after) await after(b, ids);
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { r: await drawAvatar(b, { spec: SPEC, hideSkin: false }), ids };
}
const methodsOf = ({ r, ids }) => ids.map((id) => r.methods[id]);
function meshOf(bytes, re) {
  const g = parseGlb(bytes), m = g.json.meshes.find((x) => re.test(x.name || ''));
  return readAccessor(g.json, g.bin, m.primitives[0].attributes.POSITION);
}
const lowest = (P) => { let y = Infinity; for (let i = 1; i < P.length; i += 3) y = Math.min(y, P[i]); return y; };

test('legsReach: trousers and leggings at their length come down to a boot or a shoe; shorts do not', { skip: noSpec }, () => {
  const L = outfitLandmarks(outfitBody(specVrm()).joints);
  assert.equal(legsReach(recipe('pants'), recipe('boots'), L), true);
  assert.equal(legsReach(recipe('pants'), recipe('shoes'), L), true);
  assert.equal(legsReach(recipe('leggings'), recipe('boots'), L), true);
  assert.equal(legsReach(recipe('shorts'), recipe('boots'), L), false);
  assert.equal(legsReach(recipe('shorts'), recipe('shoes'), L), false);
  // any other pair is none
  assert.equal(legsReach(recipe('skirt'), recipe('boots'), L), false);
  assert.equal(legsReach(recipe('pants'), recipe('socks'), L), false);
});

test('a boot or a shoe worn with trousers or leggings on a reshaped body is built from its recipe; otherwise it rides its bones', { skip: noSpec, timeout: 300000 }, async (t) => {
  const SPEC = specVrm();
  for (const [name, list, want] of [
    ['trousers and boots', ['pants', 'boots'], ['recipe', 'recipe']],
    ['trousers and shoes', ['pants', 'shoes'], ['recipe', 'recipe']],
    ['leggings and boots', ['leggings', 'boots'], ['recipe', 'recipe']],
    // nothing on the legs comes down to it: as before
    ['shorts and boots', ['shorts', 'boots'], ['recipe', 'bones']],
    ['a skirt and boots', ['skirt', 'boots'], ['recipe', 'bones']],
    ['socks and shoes', ['socks', 'shoes'], ['bones', 'bones']],
    ['boots alone', ['boots'], ['bones']],
  ]) {
    const items = await made(SPEC, list);
    assert.deepEqual(methodsOf(await worn(SPEC, items, TALL)), want, `${name}, tall`);
    // on a body left as Spec's the shoe is as it was written (a lift alone is not a reshaping)
    const onSpec = await worn(SPEC, items);
    assert.equal(onSpec.r.methods[onSpec.ids.at(-1)], 'bones', `${name}, Spec's body`);
  }
  // made apart, the same
  const apart = [...await made(SPEC, ['pants']), ...await made(SPEC, ['boots'])];
  assert.deepEqual(methodsOf(await worn(SPEC, apart, THIN)), ['recipe', 'recipe']);
  t.diagnostic('with trousers or leggings that reach it: recipe; with shorts, a skirt, socks or nothing: bones; on Spec\'s body: bones');
});

test('left alone: a shoe whose automatic fit is off, one adjusted by hand, and trousers whose fit is off', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm(), items = await made(SPEC, ['pants', 'boots']);
  const plain = await worn(SPEC, items, TALL);
  assert.deepEqual(methodsOf(plain), ['recipe', 'recipe']);
  const off = await worn(SPEC, items, TALL, (b, ids) => setFitting(b, ids[1], { auto: false }));
  assert.equal(off.r.methods[off.ids[1]], 'bones');
  const adjusted = await worn(SPEC, items, TALL, (b, ids) => setFitting(b, ids[1], { adjust: { loose: 0.002 } }));
  assert.equal(adjusted.r.methods[adjusted.ids[1]], 'bones');
  // trousers that are not fitted to the body leave the shoe on its bones too: the two are made the same way or not at all
  const legsOff = await worn(SPEC, items, TALL, (b, ids) => setFitting(b, ids[0], { auto: false }));
  assert.equal(legsOff.r.methods[legsOff.ids[1]], 'bones');
  // trousers fine-tuned by hand are still built on the body, and so is the shoe
  const legsAdjusted = await worn(SPEC, items, TALL, (b, ids) => setFitting(b, ids[0], { adjust: { loose: 0.002 } }));
  assert.deepEqual(methodsOf(legsAdjusted), ['recipe', 'recipe']);

  // a recipe that is not what the item's model was built from is refused (§5.8 rule 2), read at the fit itself
  const b = createBundle({ avatar: SPEC });
  for (const m of items) { const { id } = await addItem(b, m.bytes); await putOn(b, id); }
  const w = await wornPieces(b), merged = parseGlb(mergeWorn(SPEC, w));
  const list = await Promise.all(w.items.map(async (x) => ({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) })));
  const fit = (l, opts = {}) => fitWorn(merged.json, merged.bin, l, { body: setEdits(newEdits(), Object.entries(TALL)).body, lift: w.lift }, { spec: specContextFor(SPEC), specModel: specModelFor(SPEC), cache: new Map(), ...opts });
  const other = (it, values) => ({ ...it, recipe: { ...it.recipe, recipe: { ...it.recipe.recipe, values: { ...it.recipe.recipe.values, ...values } } } });
  const by = (r) => list.map((it) => r.items.find((x) => x.id === it.id));
  assert.deepEqual(by(fit(list)).map((x) => x.method), ['recipe', 'recipe']);
  // the boot's: it stays on its bones, and says why
  const oddBoot = by(fit([list[0], other(list[1], { fit: 1 })]));
  assert.deepEqual([oddBoot[0].method, oddBoot[1].method, oddBoot[1].recipeRefused], ['recipe', 'bones', 'its model is not what its recipe builds on Spec']);
  // the trousers': they are Spec-fitted to the body, which follows the skin as a build does, and the boot is built
  const oddLegs = by(fit([other(list[0], { fit: 1 }), list[1]]));
  assert.deepEqual([oddLegs[0].method, oddLegs[1].method], ['spec-fit', 'recipe']);
  // an item that keeps no recipe, and a fit with no Spec model to build on
  assert.equal(by(fit([list[0], { ...list[1], recipe: null }]))[1].method, 'bones');
  assert.equal(by(fit(list, { specModel: null }))[1].method, 'bones');
});

test('a shoe built on a reshaped body stands on the floor, and the figure is raised as it was', { skip: noSpec, timeout: 300000 }, async (t) => {
  const SPEC = specVrm(), notes = [];
  for (const kind of ['boots', 'shoes']) {
    const items = await made(SPEC, ['pants', kind]), alone = await made(SPEC, [kind]);
    const onSpec = await worn(SPEC, items), re = kind === 'boots' ? /^Boots/ : /^Shoes/;
    assert.ok(Math.abs(lowest(meshOf(onSpec.r.bytes, re))) < 1e-4, `${kind} on Spec's body`);
    for (const [name, edits] of [['tall', TALL], ['short', SHORT], ['thin', THIN]]) {
      const now = await worn(SPEC, items, edits), bones = await worn(SPEC, alone, edits);
      assert.equal(now.r.methods[now.ids[1]], 'recipe');
      assert.equal(now.r.lift, bones.r.lift, `${kind}, ${name}: the lift`);
      const y = lowest(meshOf(now.r.bytes, re)), was = lowest(meshOf(bones.r.bytes, re));
      assert.ok(Math.abs(y) < 0.001, `${kind}, ${name}: its lowest point is ${(y * 1000).toFixed(2)} mm from the floor`);
      notes.push(`${kind} ${name} ${(y * 1000).toFixed(1)} mm (on its bones ${(was * 1000).toFixed(1)})`);
    }
  }
  t.diagnostic(`lowest point: ${notes.join('; ')}`);
});

test('the builder adds a sole by the height the cut has on its own body: a boot built on a raised body has one', { skip: noSpec }, () => {
  const SPEC = specVrm(), body = outfitBody(SPEC), r = recipe('boots');
  const g = parseGlb(SPEC), sk = shapedSkinning(g.json, g.bin, { lift: 0.03 });
  assert.equal(sk.identity, false);
  assert.equal(sk.shaped, false, 'a lift alone is not a reshaping');
  assert.equal(shapedSkinning(g.json, g.bin, { body: setEdits(newEdits(), Object.entries(TALL)).body }).shaped, true);
  const low = (built) => Math.min(...built.parts.map((p) => lowest(p.position)));
  const onSpec = makeGarment(body, r);
  // the same body, every vertex 30 mm higher
  const UP = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.03, 0, 1];
  const raised = shapedOutfitBody(body, { Kof: () => UP, joints: Object.fromEntries(Object.entries(body.joints).map(([k, p]) => [k, [p[0], p[1] + 0.03, p[2]]])) });
  const built = makeGarment(body, r, { on: raised });
  assert.ok(Math.abs(low(built) - (low(onSpec) + 0.03)) < 0.0005, `the sole is ${((low(built) - low(onSpec)) * 1000).toFixed(1)} mm higher on a body 30 mm higher`);
});
