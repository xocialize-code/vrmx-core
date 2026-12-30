// An item's own bones against the ones its recipe builds (FITTING.md §5.8; src/fit/worn.js recipeFrame, recipeRig).
// Wearing builds an item's mesh again from its recipe and hangs it on the item's own bones. Two things follow:
//   - what is kept between draws (the fit cache) holds only what its key covers: the build and the parts. The bones
//     are read at every call, since the merged model's nodes are numbered by what else is worn, and an item of the
//     same id, mesh and recipe may come with other bones;
//   - an item made before a chain's plan changed (its mesh its recipe's, its bones not) is prepared with its
//     recipe's bones, in its own look, where worn pieces are prepared (closet/avatar.js wornPieces, given Spec). So
//     it is still built for the body and over what is worn, as one made now is. drawAvatar does it by default
//     (`recipeBones`, on by the operator's decision of 2026-12-10); with `recipeBones: false` such an item is worn
//     as it was made.
// test/data/tail-first-chain.vrmxw is a cat's tail at Swing 100 % as the first chain wrote it (rooted at the tail's
// root, before 1a8392f rooted the chain a quarter along): the same mesh as now, seven joints where there are five.
// The tests need spec.vrm (found as for the other tests) and skip without it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRESET_IDS, PRESETS, fieldsOf, newRecipe, outfitBody, makeGarment, mayHaveBones, swingOf, outfitItem, recipeOfItem, garmentNameOf } from '../src/outfit/index.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { buildGlb } from '../src/glb.js';
import { readItem, writeItem } from '../src/vrmxw.js';
import { addItem, putOn, wornPieces, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { recipeRig, specModelFor } from '../src/fit/index.js';
import { checkModel } from '../src/checker.js';
import { ROOT, specVrm, noSpec, same } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const TALL = { 'body.height': 1, 'body.legLength': 1 };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const firstChain = () => new Uint8Array(readFileSync(join(ROOT, 'test/data/tail-first-chain.vrmxw')));
const item = async (id, values = {}, opts = {}) => (await outfitItem(spec(), newRecipe(id, { values }), { meta: META, body: body(), ...opts })).bytes;
// the item its recipe makes now, under the same id
async function madeNow(bytes) {
  const it = await readItem(bytes), doc = await recipeOfItem(it), m = it.manifest;
  return (await outfitItem(spec(), doc.recipe, { meta: META, body: body(), over: doc.build?.over || [], id: m.id, revision: m.revision, created: m.created, name: m.name })).bytes;
}
// a character wearing these items in this order, on this body
async function wearing(items, edits = null) {
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const bytes of items) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { b, ids };
}
async function drawn(items, shape = null, fitCache = undefined, opts = {}) {
  const { b, ids } = await wearing(items, shape);
  const r = await drawAvatar(b, { spec: spec(), meta: META, fitCache, ...opts });
  return { r, ids, methods: ids.map((id) => r.methods[id]) };
}
const jointsOf = (glb) => parseGlb(glb).json.skins?.[0]?.joints.length ?? 0;
// two avatars the same but for the closet's hash recorded with the hidden skin (hide.js: `of`, sha256 of closet.json,
// which names each item's own file)
function sameButCloset(a, b) {
  const A = parseGlb(a), B = parseGlb(b);
  for (const g of [A, B]) for (const m of g.json.materials || []) if (m.extras?.vrmxaHidden) delete m.extras.vrmxaHidden.of;
  return same(A.bin, B.bin) && JSON.stringify(A.json) === JSON.stringify(B.json);
}

test('what is kept between draws: a swinging garment worn alone, then with another item before it', { skip: noSpec, timeout: 240000 }, async () => {
  const skirt = await item('skirt', { swing: 1 }), tee = await item('tshirt'), tail = await item('cattail', { swing: 1 });
  for (const shape of [null, TALL]) {
    // (the item before it moves every node of the garment's own in the merged model: what was kept from the first
    // draw must not name them)
    for (const [first, then] of [[[skirt], [tee, skirt]], [[tail], [tee, tail]], [[skirt, tail], [tail, skirt]]]) {
      const kept = new Map();
      await drawn(first, shape, kept);
      const a = await drawn(then, shape, kept), fresh = await drawn(then, shape);
      assert.ok(same(a.r.bytes, fresh.r.bytes), 'the kept cache gives what a fresh one gives');
      assert.deepEqual(a.methods, fresh.methods);
      for (const m of a.methods) assert.equal(m, 'recipe');
    }
  }
});

test('what is kept between draws: an item replaced under its id by one with the same mesh and other bones', { skip: noSpec, timeout: 240000 }, async () => {
  const old = firstChain(), now = await madeNow(old);
  for (const shape of [null, TALL]) for (const [first, then] of [[old, now], [now, old]]) {
    // (off: the old one is worn as made; on: both are built from their recipe. Either way the kept cache gives
    // what a fresh one gives, where it used to give the first item's answer)
    for (const recipeBones of [false, true]) {
      const kept = new Map();
      await drawn([first], shape, kept, { recipeBones });
      const a = await drawn([then], shape, kept, { recipeBones }), fresh = await drawn([then], shape, undefined, { recipeBones });
      assert.ok(same(a.r.bytes, fresh.r.bytes));
      assert.deepEqual(a.methods, fresh.methods);
      assert.deepEqual(a.methods, [then === now || recipeBones ? 'recipe' : 'bones']);
      const noTimes = (x) => JSON.stringify(x, (k, v) => (k === 'ms' ? undefined : v));
      assert.equal(noTimes(a.r.fit), noTimes(fresh.r.fit));
    }
  }
});

test('an item whose bones are not its recipe\'s is prepared with its recipe\'s: the model the builder writes now', { skip: noSpec, timeout: 120000 }, async () => {
  const old = await readItem(firstChain()), doc = await recipeOfItem(old), now = await readItem(await madeNow(firstChain()));
  assert.equal(jointsOf(old.entries.get('model.glb')), 7);
  // (the hips, its chain's four, and one on each step it lifts on: the other three nodes there carry nothing)
  assert.equal(jointsOf(now.entries.get('model.glb')), 8);
  const r = recipeRig(old, doc, specModelFor(spec()), new Map());
  assert.ok(r, 'prepared');
  assert.equal(r.why, 'its own bones are not the ones its recipe builds');
  assert.ok(same(r.model, now.entries.get('model.glb')), 'byte for byte the model of the item made now');
  assert.deepEqual(r.rig, now.manifest.rig);
  // the item itself is not touched
  assert.equal(jointsOf(old.entries.get('model.glb')), 7);
  // and one whose bones are its recipe's is worn as it is
  assert.equal(recipeRig(now, doc, specModelFor(spec()), new Map()), null);
});

test('worn, it is the item made now: built for the body and over what is worn, and said', { skip: noSpec, timeout: 240000 }, async () => {
  const old = firstChain(), now = await madeNow(old), skirt = await item('skirt');
  // (drawn as every caller draws: recipeBones is on by default)
  const ON = {};
  for (const shape of [null, TALL]) for (const set of [(x) => [x], (x) => [skirt, x]]) {
    const a = await drawn(set(old), shape, undefined, { ...ON, hideSkin: false }), b = await drawn(set(now), shape, undefined, { ...ON, hideSkin: false });
    assert.ok(same(a.r.bytes, b.r.bytes), 'the same avatar.vrm as with the item made now');
    // (and with the skin hidden under it, as a save draws it: the same but for the closet's own hash, since the
    // closet still holds the item as it was made)
    const h = await drawn(set(old), shape, undefined, ON), hb = await drawn(set(now), shape, undefined, ON);
    assert.ok(sameButCloset(h.r.bytes, hb.r.bytes), 'with the skin hidden, the same but for the closet\'s hash');
    assert.deepEqual({ ...h.r.hidden, ms: null }, { ...hb.r.hidden, ms: null });
    // asked for by name it is the same draw
    assert.ok(same((await drawn(set(old), shape, undefined, { recipeBones: true, hideSkin: false })).r.bytes, a.r.bytes));
    // switched off: the item is worn as it was made, and nothing is said of its bones
    const off = await drawn(set(old), shape, undefined, { recipeBones: false, hideSkin: false });
    assert.deepEqual(off.r.bones, {});
    assert.equal(off.methods.at(-1), shape ? 'bones' : off.methods.at(-1));
    assert.equal(same(off.r.bytes, a.r.bytes), false);
    assert.equal(a.methods.at(-1), 'recipe');
    assert.deepEqual(Object.keys(a.r.bones), [a.ids.at(-1)]);
    assert.deepEqual(b.r.bones, {});
    assert.deepEqual(checkModel(a.r.bytes).problems.filter((p) => p.severity === 'error'), []);
  }
  // the pieces as a live view takes them, with Spec given: the same model; without, the item as it is
  const { b } = await wearing([old]);
  const w = await wornPieces(b, { spec: spec(), cache: new Map() }), plain = await wornPieces(b);
  assert.equal(Object.keys(w.bones).length, 1);
  assert.deepEqual(plain.bones, {});
  assert.equal(w.items[0].prepared.json.skins[0].joints.length, 8);
  assert.equal(plain.items[0].prepared.json.skins[0].joints.length, 7);
  // (and the closet's item is the file it was)
  const kept = [...b.entries.keys()].filter((k) => k.endsWith('.vrmxw'));
  assert.equal(kept.length, 1);
  assert.ok(same(b.entries.get(kept[0]), firstChain()));
});

test('its own look is kept: its materials, its pictures and its UVs as they are', { skip: noSpec, timeout: 120000 }, async () => {
  const old = await readItem(firstChain()), doc = await recipeOfItem(old);
  // every u of its cloth moved, and its material renamed and recoloured: neither is what its recipe gives now
  const { json, bin } = parseGlb(old.entries.get('model.glb'));
  const p = json.meshes[0].primitives[0], acc = json.accessors[p.attributes.TEXCOORD_0], view = json.bufferViews[acc.bufferView];
  const out = bin.slice(), dv = new DataView(out.buffer, out.byteOffset);
  for (let i = 0; i < acc.count; i++) { const at = (view.byteOffset || 0) + (acc.byteOffset || 0) + i * (view.byteStride || 8); dv.setFloat32(at, dv.getFloat32(at, true) + 0.25, true); }
  json.materials[p.material].name = 'Its own';
  json.materials[p.material].pbrMetallicRoughness = { ...json.materials[p.material].pbrMetallicRoughness, baseColorFactor: [0.1, 0.9, 0.2, 1] };
  old.entries.set('model.glb', buildGlb(json, out));
  const changed = await readItem(await writeItem(old));
  const r = recipeRig(changed, doc, specModelFor(spec()), new Map());
  assert.ok(r, 'prepared');
  const got = parseGlb(r.model), src = parseGlb(changed.entries.get('model.glb')), now = parseGlb((await readItem(await madeNow(firstChain()))).entries.get('model.glb'));
  const data = (m, a) => Array.from(readAccessor(m.json, m.bin, a === 'indices' ? m.json.meshes[0].primitives[0].indices : m.json.meshes[0].primitives[0].attributes[a]));
  assert.deepEqual(got.json.materials, src.json.materials);
  assert.deepEqual(data(got, 'TEXCOORD_0'), data(src, 'TEXCOORD_0'));
  assert.notDeepEqual(data(got, 'TEXCOORD_0'), data(now, 'TEXCOORD_0'));
  for (const a of ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0', 'indices']) assert.deepEqual(data(got, a), data(now, a), a);
  assert.deepEqual(got.json.nodes, now.json.nodes);
  assert.deepEqual(got.json.skins, now.json.skins);
  assert.deepEqual(got.json.extensions, now.json.extensions);
});

test('left as they are: a mesh that is not its recipe\'s, another builder\'s item, a pinned piece, an item with no recipe', { skip: noSpec, timeout: 240000 }, async () => {
  const specModel = specModelFor(spec());
  // a vertex moved 1 mm: its mesh is not what its recipe builds, so nothing is known of where its bones should be
  const moved = await readItem(firstChain());
  {
    const { json, bin } = parseGlb(moved.entries.get('model.glb'));
    const acc = json.accessors[json.meshes[0].primitives[0].attributes.POSITION], view = json.bufferViews[acc.bufferView];
    const out = bin.slice(), dv = new DataView(out.buffer, out.byteOffset), at = (view.byteOffset || 0) + (acc.byteOffset || 0);
    dv.setFloat32(at, dv.getFloat32(at, true) + 0.001, true);
    moved.entries.set('model.glb', buildGlb(json, out));
  }
  assert.equal(recipeRig(moved, await recipeOfItem(moved), specModel, new Map()), null);
  // another builder's item: what that builder built is not known here
  const old = await readItem(firstChain()), doc = await recipeOfItem(old);
  assert.equal(recipeRig(old, { ...doc, builder: doc.builder - 1 }, specModel, new Map()), null);
  // a pinned tail (Swing none) and a garment that has no bones and could have none: no build is spent on them
  for (const bytes of [await item('cattail', { swing: 0 }), await item('tshirt'), await item('skirt')]) {
    const it = await readItem(bytes);
    assert.equal(recipeRig(it, await recipeOfItem(it), specModel, new Map()), null);
  }
  // and each is drawn as it was: no item is said to have taken its recipe's bones
  const a = await drawn([await writeItem(moved)], TALL, undefined, { recipeBones: true });
  assert.deepEqual(a.r.bones, {});
  assert.match(a.methods[0], /^(bones|spec-fit)/);
});

test('mayHaveBones is never wrong about "none": every preset at Swing none and at 100 %', { skip: noSpec, timeout: 240000 }, async () => {
  for (const id of PRESET_IDS) {
    const takes = (fieldsOf(PRESETS[id].family, PRESETS[id].style) || []).includes('swing');
    for (const swing of takes ? [0, 1] : [null]) {
      const recipe = newRecipe(id, swing == null ? {} : { values: { swing } });
      const built = makeGarment(body(), recipe);
      const bones = (built.rig?.bones || []).length;
      if (!mayHaveBones(recipe)) assert.equal(bones, 0, `${id} at ${swing}: none said, ${bones} built`);
      if (bones) assert.equal(mayHaveBones(recipe), true, `${id} at ${swing}`);
    }
  }
  // what swings as the dress or the skirt under it does: said by what it is over
  const dress = newRecipe('dress', { values: { swing: 1 } }), apron = newRecipe('apron');
  assert.equal(mayHaveBones(apron), false);
  assert.equal(mayHaveBones(apron, [dress]), true);
  assert.ok(swingOf([dress, apron])[1] > 0);
  const springs = async (over) => (parseGlb((await readItem((await outfitItem(spec(), apron, { meta: META, body: body(), over })).bytes)).entries.get('model.glb')).json.extensions?.VRMC_springBone?.springs || []).length;
  assert.equal(await springs([]), 0);
  assert.ok(await springs([dress]) > 0);
});

test('the name a garment\'s model was written under is read back from its mesh', async () => {
  for (const name of ['Cat tail', 'Skirt', 'A-line skirt (long)', 'T_shirt', 'Robe 2', 'été']) {
    const safe = name.replace(/[^\w-]+/g, '_');
    assert.equal(garmentNameOf(`${safe}_${name}`), name);
  }
  assert.equal(garmentNameOf('Garment'), null);
  assert.equal(garmentNameOf(undefined), null);
});
