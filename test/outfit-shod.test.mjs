// A shoe or a boot worn with trousers or leggings on a reshaped body (FITTING.md §5.8 rule 9; vrmx-studio
// Docs/plans/CLOTHING-NEXT.md, "A2"). Trousers are built again from their recipe on the body; a shoe was carried by
// its bones, and the two moved apart: the boot came through the trousers on a tall body and the trousers through the
// boot on a thin one. Now a shoe that keeps its recipe is built again from it there too, where a leg garment built
// that way comes down to it. Everywhere else it rides its bones as before.

import { AS_BEFORE } from '../src/outfit/then.js';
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

// The order between footwear, socks and leg garments (FITTING.md §5.8 rule 9; CLOTHING-NEXT.md "A2, the order"):
// socks lie under trousers; footwear lies over socks; over a leg garment that comes down to it, or under it, by how
// loose each is or the leg garment's `legTuck: 'out'` (`in` is taken only where the trousers fit inside); and socks lie
// under a leg garment worn over the footwear (AB-D-0326).
test('the order: the value, and footwear with socks and leg garments', async () => {
  const { FIELDS, FAMILIES, legsMeet, footwearOverLegs, legTuckTaken, SPEC_LEGS } = await import('../src/outfit/index.js');
  const { wornOver, buildOrder } = await import('../src/outfit/layers.js');
  assert.equal(FIELDS.legTuck.optional, true);
  assert.deepEqual([...FIELDS.legTuck.values], ['in', 'out']);
  for (const st of ['trousers', 'leggings']) assert.ok(FAMILIES.legs.styles[st].fields.includes('legTuck'), st);
  const over = (list) => wornOver(list.map(recipe));
  // footwear over socks, with bare legs too
  assert.deepEqual(over(['socks', 'shoes']), [[], [0]]);
  // trousers and boots as each comes: the boot over the trousers; flared trousers over a loose boot; leggings in boots
  assert.equal(footwearOverLegs(recipe('pants'), recipe('boots')), true);
  assert.equal(footwearOverLegs(recipe(['pants', { fit: 0.35, flare: 0.6 }]), recipe(['boots', { fit: 1 }])), false);
  assert.equal(footwearOverLegs(recipe('leggings'), recipe('shoes')), true);
  assert.equal(footwearOverLegs(recipe('pants'), recipe(['shoes', { length: 1 }])), false);
  // the value decides where there is one
  assert.equal(footwearOverLegs(recipe(['pants', { legTuck: 'out' }]), recipe('boots')), false);
  // tucked in, but too wide for the shoes: worn over them, and said so
  assert.equal(footwearOverLegs(recipe(['pants', { fit: 1, flare: 0.6, legTuck: 'in' }]), recipe('shoes')), false);
  assert.equal(legTuckTaken(recipe(['pants', { fit: 1, flare: 0.6, legTuck: 'in' }]), recipe('shoes')), false);
  assert.equal(legTuckTaken(recipe(['pants', { legTuck: 'in' }]), recipe('boots')), true);
  assert.equal(legTuckTaken(recipe(['pants', { length: 0.4, legTuck: 'in' }]), recipe('shoes')), true);
  // only where they meet: cropped trousers and footwear stand apart
  assert.equal(legsMeet(recipe(['pants', { length: 0.4 }]), recipe('shoes')), false);
  assert.deepEqual(over([['pants', { length: 0.4 }], 'shoes']), [[], []]);
  // a reading's order, trousers, socks, shoes, with the trousers over the shoes: the socks go under the trousers
  assert.deepEqual(over([['pants', { legTuck: 'out' }], 'socks', 'shoes']), [[1, 2], [], [1]]);
  // tucked into boots: the boots over the socks and the trousers, the socks under the trousers named before them
  assert.deepEqual(over([['pants', { legTuck: 'in' }], 'socks', 'boots']), [[1], [], [0, 1]]);
  // socks under trousers whatever the order, with footwear or without; leggings by layer and list
  for (const [a, b] of [[['pants', 'socks'], ['socks', 'pants']], [['pants', 'socks', 'boots'], ['socks', 'pants', 'boots']]]) {
    const oa = over(a), ob = over(b), at = (o, list, i) => o[i].map((j) => list[j]).sort();
    a.forEach((g, i) => assert.deepEqual(at(oa, a, i), at(ob, b, b.indexOf(g)), `${a} / ${b}: ${g}`));
  }
  assert.deepEqual(over(['pants', 'socks']), [[1], []]);
  assert.deepEqual(over(['leggings', 'socks']), [[], [0]]);
  // built after what each is worn over, and with no footwear nothing changes
  for (const list of [['tshirt', 'pants', 'socks', 'shoes'], ['skirt', 'leggings', 'socks', 'boots'], [['pants', { flare: 0.6, fit: 1 }], 'boots', 'socks']]) {
    const rs = list.map(recipe), o = wornOver(rs), order = buildOrder(rs);
    o.forEach((under, i) => under.forEach((j) => assert.ok(order.indexOf(j) < order.indexOf(i), `${list} ${j} before ${i}`)));
  }
  assert.deepEqual(over(['tshirt', 'pants', 'jacket']), [[], [0], [0, 1]]);
  // the standard body's landmarks the order is read on
  const L = outfitLandmarks(outfitBody(specVrm()).joints);
  for (const k of ['crotchY', 'kneeY', 'ankleY']) assert.ok(Math.abs(L[k] - SPEC_LEGS[k]) < 1e-4, k);
});

test('footwear built over what is under it keeps its sole where it was', { skip: noSpec }, async () => {
  const { buildOutfit } = await import('../src/outfit/layers.js');
  const body = outfitBody(specVrm()), low = (g) => Math.min(...g.parts.map((p) => lowest(p.position)));
  for (const list of [['pants', 'boots'], ['socks', 'shoes'], ['leggings', 'socks', 'boots']]) {
    const rs = list.map(recipe), built = buildOutfit(body, rs), k = rs.length - 1;
    assert.ok(built[k].cleared.moved > 0, `${list}: built over`);
    assert.equal(low(built[k]), low(makeGarment(body, rs[k])), `${list}: the sole`);
  }
});

// A sock made over trousers before socks lay under them (the 1.0's builder, its sole pushed down by their hem): known
// by the build of then, which takes the order of then, and drawn from the build of now, under the trousers (AB-D-0326)
test('a sock made over trousers before socks lay under them is known, and drawn under them with its sole', { skip: noSpec, timeout: 300000 }, async () => {
  const { outfitItem } = await import('../src/outfit/item.js');
  const SPEC = specVrm(), rs = [recipe('pants'), recipe(['socks', { length: 0.4 }])];
  const pants = (await outfitItems(SPEC, [rs[0]], { meta: META }))[0];
  const old = await outfitItem(SPEC, rs[1], { meta: META, over: [rs[0]], [AS_BEFORE]: true });
  assert.deepEqual((await recipeOfItem(old.bytes)).build.over.map((o) => o.family), ['legs']);
  const alone = (await outfitItems(SPEC, [rs[1]], { meta: META }))[0];
  for (const edits of [null, TALL]) {
    const w = await worn(SPEC, [pants, old], edits), a = await worn(SPEC, [alone], edits);
    assert.deepEqual(methodsOf(w), ['recipe', 'recipe'], `${edits ? 'tall' : 'Spec'}: neither refused`);
    const sock = lowest(meshOf(w.r.bytes, /^Socks/)), sockAlone = lowest(meshOf(a.r.bytes, /^Socks/));
    assert.ok(sock >= sockAlone - 0.002, `${edits ? 'tall' : 'Spec'}: its sole ${((sockAlone - sock) * 1000).toFixed(1)} mm low`);
  }
});

// Close trousers over short socks, no footwear: the sock's open top is an edge to them (FITTING.md §5.8 rule 9), so it
// does not push them out (before: 40 mm on the short body, 28 mm on Spec's, just above the sock)
test('close trousers over socks with no footwear do not stand out at the sock\'s top', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm();
  const pants = ['pants', { length: 1, fit: 0.11, flare: 0.05, thickness: 0.52 }], socks = ['socks', { length: 0.25, thickness: 0.3 }];
  const together = await made(SPEC, [pants, socks]), alone = await made(SPEC, [pants]);
  for (const edits of [null, SHORT]) {
    const w = await worn(SPEC, together, edits), a = await worn(SPEC, alone, edits);
    const T = meshOf(w.r.bytes, /^Trousers/), A = meshOf(a.r.bytes, /^Trousers/);
    assert.equal(T.length, A.length);
    let most = 0; for (let i = 0; i < T.length; i += 3) most = Math.max(most, Math.hypot(T[i] - A[i], T[i + 1] - A[i + 1], T[i + 2] - A[i + 2]));
    assert.ok(most <= 0.015, `${edits ? 'short' : 'Spec'}: the trousers moved ${(most * 1000).toFixed(1)} mm from the same trousers worn alone`);
  }
});

// Trousers made over socks before the sock's top was an edge to them (the 1.0, socks listed first): known by the
// build of then and drawn from the build of now, so they no longer stand out over the sock on Spec's body either
test('trousers made over socks before the sock\'s top was an edge to them are known, and drawn without standing out', { skip: noSpec, timeout: 300000 }, async () => {
  const { outfitItem } = await import('../src/outfit/item.js');
  const SPEC = specVrm(), rs = [recipe(['socks', { length: 0.25, thickness: 0.3 }]), recipe(['pants', { length: 1, fit: 0.11, flare: 0.05, thickness: 0.52 }])];
  const socks = (await outfitItems(SPEC, [rs[0]], { meta: META }))[0];
  const old = await outfitItem(SPEC, rs[1], { meta: META, over: [rs[0]], [AS_BEFORE]: true });
  assert.deepEqual((await recipeOfItem(old.bytes)).build.over.map((o) => o.family), ['socks']);
  const alone = (await outfitItems(SPEC, [rs[1]], { meta: META }))[0];
  for (const edits of [null, SHORT]) {
    const w = await worn(SPEC, [socks, old], edits), a = await worn(SPEC, [alone], edits);
    assert.ok(!Object.values(w.r.refused || {}).length, 'nothing refused');
    const T = meshOf(w.r.bytes, /^Trousers/), A = meshOf(a.r.bytes, /^Trousers/);
    let most = 0; for (let i = 0; i < T.length; i += 3) most = Math.max(most, Math.hypot(T[i] - A[i], T[i + 1] - A[i + 1], T[i + 2] - A[i + 2]));
    assert.ok(most <= 0.015, `${edits ? 'short' : 'Spec'}: the trousers moved ${(most * 1000).toFixed(1)} mm from the same trousers worn alone`);
  }
});

// Each held part of A2 with a test of its own (CLOTHING-NEXT "A2"): what each would undo if it were taken out
const lowestOf = lowest;

test('trousers over boots do not stand out over the boot\'s top edge (the edge rule in a footwear relation)', { skip: noSpec, timeout: 300000 }, async () => {
  // (read on a grid: without the edge rule these trousers stand out 13.3 mm on the short body, with it 0.8 mm)
  const { makeSurface, nearest } = await import('../src/fit/geom.js');
  const geom = (bytes, re) => { const g = parseGlb(bytes), m = g.json.meshes.find((x) => re.test(x.name || '')), p = m.primitives[0]; return { P: readAccessor(g.json, g.bin, p.attributes.POSITION), I: readAccessor(g.json, g.bin, p.indices) }; };
  const surf = (m) => makeSurface(Float32Array.from(m.P), Int32Array.from(m.I), { cell: 0.03 });
  const dist = (s, p) => { const h = nearest(s, p, 0.3); return h ? Math.hypot(p[0] - h.q[0], p[1] - h.q[1], p[2] - h.q[2]) : 0.3; };
  const SPEC = specVrm(), pants = ['pants', { length: 1, fit: 0.5, flare: 0.25, thickness: 0.3 }], boots = ['boots', { length: 0.6, fit: 0.3, thickness: 0.6 }];
  const together = await made(SPEC, [pants, boots]), alone = await made(SPEC, [pants]);
  for (const edits of [null, SHORT]) {
    const w = await worn(SPEC, together, edits), a = await worn(SPEC, alone, edits);
    const T = geom(w.r.bytes, /^Trousers/), A = geom(a.r.bytes, /^Trousers/), skin = surf(geom(w.r.bytes, /^Body/)), boot = surf(geom(w.r.bytes, /^Boots/)), skinA = surf(geom(a.r.bytes, /^Body/));
    let most = 0;
    for (let i = 0; i < T.P.length; i += 3) { const p = [T.P[i], T.P[i + 1], T.P[i + 2]], q = [A.P[i], A.P[i + 1], A.P[i + 2]]; most = Math.max(most, Math.min(dist(skin, p), dist(boot, p)) - dist(skinA, q)); }
    assert.ok(most <= 0.005, `${edits ? 'short' : 'Spec'}: the trousers stand out ${(most * 1000).toFixed(1)} mm`);
  }
});

test('footwear over socks keeps its toe: no point stands out more than 8 mm over the sock (normals by growth)', { skip: noSpec, timeout: 300000 }, async () => {
  const { makeSurface, nearest } = await import('../src/fit/geom.js');
  const geom = (bytes, re) => { const g = parseGlb(bytes), m = g.json.meshes.find((x) => re.test(x.name || '')), p = m.primitives[0]; return { P: readAccessor(g.json, g.bin, p.attributes.POSITION), I: readAccessor(g.json, g.bin, p.indices) }; };
  const surf = (m) => makeSurface(Float32Array.from(m.P), Int32Array.from(m.I), { cell: 0.03 });
  const dist = (s, p) => { const h = nearest(s, p, 0.3); return h ? Math.hypot(p[0] - h.q[0], p[1] - h.q[1], p[2] - h.q[2]) : 0.3; };
  // (read on the toe fix's own outfits: without normals by growth this boot stands out 11.5 mm on Spec's body, with them 5.1)
  const SPEC = specVrm(), socks = ['socks', {'length': 0.15, 'thickness': 0.47}], boots = ['boots', {'length': 0.77, 'fit': 0.55, 'thickness': 0.15}];
  const together = await made(SPEC, [socks, boots]), alone = await made(SPEC, [boots]);
  for (const edits of [null, SHORT]) {
    const w = await worn(SPEC, together, edits), a = await worn(SPEC, alone, edits);
    const B = geom(w.r.bytes, /^(Boots|Shoes)/), A = geom(a.r.bytes, /^(Boots|Shoes)/), skin = surf(geom(w.r.bytes, /^Body/)), sock = surf(geom(w.r.bytes, /^Socks/)), skinA = surf(geom(a.r.bytes, /^Body/));
    // E1: a point's clearance (to the nearer of skin and sock) above the same point's clearance from the skin worn alone
    let most = 0;
    for (let i = 0; i < B.P.length; i += 3) { const p = [B.P[i], B.P[i + 1], B.P[i + 2]], q = [A.P[i], A.P[i + 1], A.P[i + 2]]; most = Math.max(most, Math.min(dist(skin, p), dist(sock, p)) - dist(skinA, q)); }
    assert.ok(most <= 0.008, `${edits ? 'short' : 'Spec'}: the footwear stands out ${(most * 1000).toFixed(1)} mm`);
  }
});

test('a sock built over leggings keeps its sole where the sock alone has it', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm(), list = [['leggings', { length: 1, fit: 0.2, thickness: 0.3 }], ['socks', { length: 0.3, thickness: 0.4 }]];
  const together = await made(SPEC, list), alone = await made(SPEC, [list[1]]);
  for (const edits of [null, SHORT]) {
    const w = await worn(SPEC, together, edits), a = await worn(SPEC, alone, edits);
    const s = lowestOf(meshOf(w.r.bytes, /^Socks/)), t = lowestOf(meshOf(a.r.bytes, /^Socks/));
    assert.ok(s >= t - 0.002, `${edits ? 'short' : 'Spec'}: the sock's sole ${((t - s) * 1000).toFixed(1)} mm lower than the sock alone`);
  }
});

test('an older sock or pair of trousers fitted by hand is not built again', { skip: noSpec, timeout: 300000 }, async () => {
  const { outfitItem } = await import('../src/outfit/item.js');
  const SPEC = specVrm();
  // a sock made over trousers, and trousers made over socks, as the 1.0 made them
  const pairs = [[recipe('pants'), recipe(['socks', { length: 0.4 }]), 1], [recipe(['socks', { length: 0.25 }]), recipe(['pants', { length: 1, fit: 0.11, flare: 0.05, thickness: 0.52 }]), 1]];
  for (const [under, top, k] of pairs) {
    const first = (await outfitItems(SPEC, [under], { meta: META }))[0];
    const old = await outfitItem(SPEC, top, { meta: META, over: [under], [AS_BEFORE]: true });
    for (const fitting of [{ adjust: { loose: 0.002 } }, { auto: false }]) {
      const w = await worn(SPEC, [first, old], TALL, (b, ids) => setFitting(b, ids[k], fitting));
      const row = w.r.fit.items.find((x) => x.id === w.ids[k]);
      // left alone: it rides its bones as fitted by hand (the fit does not ask for it, so it gives no reason)
      // (a leg garment adjusted by hand is Spec-fitted, its adjustment made after: VRMX-A §7.5)
      assert.notEqual(row.method, 'recipe', `${top.family}, ${JSON.stringify(fitting)}: not built again`);
    }
  }
});

test('the garments built on a reshaped body are kept with the cache: a kept cache draws what a fresh one does, and the same body again builds nothing', { skip: noSpec, timeout: 600000 }, async () => {
  const SPEC = specVrm();
  const items = await made(SPEC, ['pants', 'socks', 'boots']);
  const b = createBundle({ avatar: SPEC });
  for (const m of items) { const { id } = await addItem(b, m.bytes); await putOn(b, id); }
  const kept = new Map(), KEY = 'outfit:built on a reshaped body';
  const drawn = async (edits) => {
    b.docs.edits = edits ? setEdits(newEdits(), Object.entries(edits)) : newEdits();
    const k = await drawAvatar(b, { spec: SPEC, fitCache: kept, hideSkin: false }), f = await drawAvatar(b, { spec: SPEC, hideSkin: false });
    assert.deepEqual(k.bytes, f.bytes);
  };
  await drawn(SHORT);
  const first = kept.get(KEY);
  assert.ok(first && first.memo.size >= 3, 'the short body\'s builds are kept');
  const builds = [...first.memo.values()];
  await drawn(SHORT);
  assert.equal(kept.get(KEY), first);
  assert.deepEqual([...first.memo.values()], builds, 'nothing built again on the same body');
  await drawn(null);
  await drawn(TALL);
  assert.notEqual(kept.get(KEY), first, 'another body replaces them');
  await drawn(SHORT);
});
