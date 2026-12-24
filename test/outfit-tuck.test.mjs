// A top worn tucked in or out (src/outfit/families.js `tuck`, layerOfRecipe; src/outfit/layers.js tuckOf;
// src/fit/worn.js liesOver).
//
// `tuck` is a recipe value of a top: `in` or `out`. It is optional, and a recipe without it is the recipe it was: the
// top is tucked in, a skirt is built over it, and with trousers the outfit's order says which is over the other.
// Worn out, the top is in a layer of its own: built over a skirt and over trousers, under a tie, a belt, an apron and
// a jacket.
//
// Worn, a skirt and a top worn out are built over the worn garments under them, as a jacket is (FITTING.md §5.8
// rule 7): made apart they are the garments made together.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Validator } from '@cfworker/json-schema';
import { TUCKS, FIELDS, FAMILIES, fieldsOf, RECIPE_SCHEMA, PRESETS, newRecipe, checkRecipe, layerOf, layerOfRecipe, wornOver, buildOrder, tuckOf, outfitBody, makeGarment, buildOutfit, outfitItems, recipeOfItem, OUTFIT_EXTENSION } from '../src/outfit/index.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, takeOff, setFitting, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { readItem, writeItem } from '../src/vrmxw.js';
import { wornPlan, wornApart, makeSurface } from '../src/fit/index.js';
import { HELD_BY_UNREAD } from '../src/fit/worn.js';
import { nearest } from '../src/fit/geom.js';
import { worldMatrix, parents, multiply } from '../src/math.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const SHAPES = {
  thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
  tall: { 'body.height': 1, 'body.legLength': 1 }, short: { 'body.height': -1, 'body.legLength': -1 },
};
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const rec = (r) => (typeof r === 'string' ? newRecipe(r) : Array.isArray(r) ? newRecipe(r[0], { values: r[1] }) : r);
const out = (id, values = {}) => [id, { ...values, tuck: 'out' }];
const outfit = async (ids) => (await outfitItems(spec(), ids.map(rec), { meta: META })).map((m) => m.bytes);
async function wearing(items, edits = null) {
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const bytes of items) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { b, ids };
}
const draw = (b, opts) => drawAvatar(b, { spec: spec(), ...opts });
const same = (a, b, tol = 0) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);
// the meshes whose name starts so, as the file holds them: each primitive's positions and normals
function written(bytes, name) {
  const { json, bin } = parseGlb(bytes), list = [];
  for (const mesh of json.meshes) if ((mesh.name || '').replace(/\s+/g, '_').startsWith(name)) for (const p of mesh.primitives) list.push({ pos: readAccessor(json, bin, p.attributes.POSITION), normal: readAccessor(json, bin, p.attributes.NORMAL) });
  return list;
}
function sameWritten(a, b, what, tol = 1e-6) {
  assert.ok(a.length > 0 && a.length === b.length, `${what}: ${a.length} and ${b.length} primitives`);
  a.forEach((p, k) => { assert.ok(same(p.pos, b[k].pos, tol), `${what}: positions of primitive ${k}`); assert.ok(same(p.normal, b[k].normal, tol), `${what}: normals of primitive ${k}`); });
}
// every mesh of a model at rest, in the world
function worldMeshes(bytes) {
  const { json, bin } = parseGlb(bytes), par = parents(json.nodes), list = [];
  const W = json.nodes.map((_, i) => worldMatrix(json.nodes, i, par));
  json.nodes.forEach((node, ni) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives) {
      const src = readAccessor(json, bin, p.attributes.POSITION), n = src.length / 3, pos = new Float32Array(n * 3);
      const put = (i, k, w) => { const x = src[3 * i], y = src[3 * i + 1], z = src[3 * i + 2]; pos[3 * i] += w * (k[0] * x + k[4] * y + k[8] * z + k[12]); pos[3 * i + 1] += w * (k[1] * x + k[5] * y + k[9] * z + k[13]); pos[3 * i + 2] += w * (k[2] * x + k[6] * y + k[10] * z + k[14]); };
      if (node.skin != null && p.attributes.JOINTS_0 != null) {
        const skin = json.skins[node.skin], ibm = readAccessor(json, bin, skin.inverseBindMatrices), jn = readAccessor(json, bin, p.attributes.JOINTS_0), wt = readAccessor(json, bin, p.attributes.WEIGHTS_0);
        const wa = json.accessors[p.attributes.WEIGHTS_0], norm = wa.normalized ? (wa.componentType === 5121 ? 255 : 65535) : 1;
        const K = skin.joints.map((j, k) => multiply(W[j], Array.from(ibm.subarray(k * 16, k * 16 + 16))));
        for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = wt[4 * i + c] / norm; if (w) put(i, K[jn[4 * i + c]], w); }
      } else for (let i = 0; i < n; i++) put(i, W[ni], 1);
      list.push({ name: (json.meshes[node.mesh].name || '').replace(/\s+/g, '_'), pos, tris: p.indices != null ? Array.from(readAccessor(json, bin, p.indices)) : Array.from({ length: n }, (_, i) => i), n });
    }
  });
  return list;
}
const named = (meshes, name) => meshes.filter((m) => m.name.startsWith(name));
const surfaces = (meshes, name) => named(meshes, name).map((m) => makeSurface(m.pos, m.tris, { cell: 0.02 }));
// how many of these meshes' vertices are inside the cloth of the others, by the nearest cloth within 30 mm
function inside(meshes, S) {
  let n = 0, of = 0;
  for (const m of meshes) for (let i = 0; i < m.n; i++) {
    of++;
    let d = Infinity;
    for (const s of S) { const h = nearest(s, [m.pos[3 * i], m.pos[3 * i + 1], m.pos[3 * i + 2]], 0.03); if (h && h.d < d) d = h.d; }
    if (d < -0.0005) n++;
  }
  return { n, of };
}
// the same item with its recipe taken out: as an imported garment keeps none
async function bare(bytes) {
  const item = await readItem(bytes);
  delete item.manifest.extensions[OUTFIT_EXTENSION];
  if (!Object.keys(item.manifest.extensions).length) delete item.manifest.extensions;
  for (const k of [...item.entries.keys()]) if (k.startsWith(`extensions/${OUTFIT_EXTENSION}/`)) item.entries.delete(k);
  return writeItem(item);
}
const sameParts = (a, b, what) => {
  assert.deepEqual(a.parts.map((p) => p.name), b.parts.map((p) => p.name), what);
  a.parts.forEach((p, k) => { for (const key of ['position', 'normal', 'uv', 'joints', 'weights', 'index']) assert.deepEqual(p[key], b.parts[k][key], `${what}: ${p.name} ${key}`); });
};

test('the vocabulary: tuck is a top\'s, optional, and the last value of each top style', () => {
  assert.deepEqual([...TUCKS], ['in', 'out']);
  assert.equal(FIELDS.tuck.optional, true);
  assert.equal(FIELDS.tuck.default, 'in');
  for (const style of Object.keys(FAMILIES.top.styles)) assert.equal(fieldsOf('top', style).at(-1), 'tuck', style);
  // no other family takes it
  for (const [family, f] of Object.entries(FAMILIES)) if (family !== 'top') for (const style of Object.keys(f.styles)) assert.ok(!fieldsOf(family, style).includes('tuck'), `${family} ${style}`);
  // no preset gives it but the cardigan's: a new recipe holds none, and is the recipe it was
  for (const id of Object.keys(PRESETS)) assert.equal(newRecipe(id).values.tuck, id === 'cardigan' ? 'out' : undefined, id);
  const v = new Validator(JSON.parse(JSON.stringify(RECIPE_SCHEMA)), '2020-12');
  const plain = newRecipe('tshirt'), worn = newRecipe('tshirt', { values: { tuck: 'out' } });
  assert.equal(worn.values.tuck, 'out');
  for (const r of [plain, worn, newRecipe('hoodie', { values: { tuck: 'out' } }), newRecipe('tank', { values: { tuck: 'in' } })]) {
    assert.equal(v.validate(r).valid, true, JSON.stringify(v.validate(r).errors?.[0]));
    assert.deepEqual(checkRecipe(r), []);
  }
  assert.equal(checkRecipe({ ...worn, values: { ...worn.values, tuck: 'sideways' } })[0].code, 'outfit.value-range');
  const skirt = newRecipe('skirt');
  assert.ok(!('tuck' in newRecipe('skirt', { values: { tuck: 'out' } }).values), 'a skirt does not take it');
  assert.equal(checkRecipe({ ...skirt, values: { ...skirt.values, tuck: 'out' } })[0].code, 'outfit.value-unused');
});

test('the layers: a top worn out is over a skirt and trousers, under a tie, a belt, an apron and a jacket', () => {
  const [tee, hoodie, skirt, pants, socks, tie, belt, apron, jacket, dress] = ['tshirt', 'hoodie', 'skirt', 'pants', 'socks', 'necktie', 'belt', 'apron', 'jacket', 'dress'].map(rec);
  const teeOut = rec(out('tshirt')), hoodieOut = rec(out('hoodie'));
  // tucked in, or with no word: the layer it had
  for (const r of [tee, hoodie, rec(['tshirt', { tuck: 'in' }])]) assert.equal(layerOfRecipe(r), layerOf('top', r.style));
  for (const r of [skirt, pants, socks, tie, belt, apron, jacket, dress]) assert.equal(layerOfRecipe(r), layerOf(r.family, r.style), r.preset);
  for (const r of [teeOut, hoodieOut]) {
    assert.ok(layerOfRecipe(r) > layerOfRecipe(skirt) && layerOfRecipe(r) > layerOfRecipe(dress) && layerOfRecipe(r) > layerOfRecipe(pants) && layerOfRecipe(r) > layerOfRecipe(socks));
    assert.ok(layerOfRecipe(r) < layerOfRecipe(tie) && layerOfRecipe(r) < layerOfRecipe(belt) && layerOfRecipe(r) < layerOfRecipe(apron) && layerOfRecipe(r) < layerOfRecipe(jacket));
  }
  // what lies over what, in either order of the list
  assert.deepEqual(wornOver([tee, skirt]), [[], [0]]);
  assert.deepEqual(wornOver([teeOut, skirt]), [[1], []]);
  assert.deepEqual(wornOver([skirt, teeOut]), [[], [0]]);
  assert.deepEqual(buildOrder([teeOut, skirt]), [1, 0]);
  assert.deepEqual(wornOver([teeOut, pants]), [[1], []]);
  assert.deepEqual(wornOver([teeOut, skirt, tie, jacket]), [[1], [], [0, 1], [0, 1, 2]]);
  // with trousers and no word, the order still says (the later is over)
  assert.deepEqual(wornOver([tee, pants]), [[], [0]]);
  assert.deepEqual(wornOver([pants, tee]), [[], [0]]);
});

test('how a top lies in its outfit: by its tuck, or with trousers by the order', () => {
  const [tee, skirt, pants, shorts, jacket] = ['tshirt', 'skirt', 'pants', 'shorts', 'jacket'].map(rec);
  const teeOut = rec(out('tshirt')), teeIn = rec(['tshirt', { tuck: 'in' }]);
  const tucked = { lies: 'in', by: null, over: null };
  assert.deepEqual(tuckOf([tee, skirt], 0), tucked);
  assert.deepEqual(tuckOf([skirt, tee], 1), tucked, 'a skirt is over a tucked top whatever the order');
  assert.deepEqual(tuckOf([teeOut, skirt], 0), { lies: 'out', by: 'tuck', over: 1 });
  assert.deepEqual(tuckOf([jacket, skirt, teeOut], 2), { lies: 'out', by: 'tuck', over: 1 });
  assert.deepEqual(tuckOf([teeOut], 0), { lies: 'out', by: 'tuck', over: null }, 'worn out with nothing under it yet');
  assert.deepEqual(tuckOf([tee, pants], 0), tucked);
  assert.deepEqual(tuckOf([pants, tee], 1), { lies: 'out', by: 'order', over: 0 });
  assert.deepEqual(tuckOf([shorts, teeIn], 1), { lies: 'out', by: 'order', over: 0 }, 'tucked in by word, over the shorts by the order');
  assert.deepEqual(tuckOf([tee, jacket], 0), tucked);
  // not a top
  assert.equal(tuckOf([tee, skirt], 1), null);
  assert.equal(tuckOf([tee], 5), null);
});

test('a top with no tuck, or tucked in by word, builds the meshes it built; alone, worn out is the same top', { skip: noSpec }, () => {
  for (const id of ['tshirt', 'hoodie', 'tank']) {
    const plain = makeGarment(body(), newRecipe(id));
    sameParts(makeGarment(body(), newRecipe(id, { values: { tuck: 'in' } })), plain, `${id} tucked in`);
    // (alone it is over nothing: the choice moves no cloth)
    sameParts(makeGarment(body(), newRecipe(id, { values: { tuck: 'out' } })), plain, `${id} worn out, alone`);
  }
  const a = buildOutfit(body(), [rec('tshirt'), rec('skirt')]), b = buildOutfit(body(), [rec(['tshirt', { tuck: 'in' }]), rec('skirt')]);
  a.forEach((g, i) => sameParts(b[i], g, `garment ${i} of a tucked outfit`));
});

test('made together: a top worn out lies over the skirt, and the skirt is the skirt made alone', { skip: noSpec }, async (t) => {
  const tucked = await outfit(['tshirt', 'skirt']), worn = await outfit([out('tshirt'), 'skirt']), [alone] = await outfit(['skirt']);
  const a = await draw((await wearing(tucked)).b), b = await draw((await wearing(worn)).b), s = await draw((await wearing([alone])).b);
  // worn out the skirt is over nothing: the skirt made alone; tucked in it is built over the top
  sameWritten(written(b.bytes, 'Skirt'), written(s.bytes, 'Skirt'), 'the skirt under a top worn out');
  assert.ok(!same(written(a.bytes, 'Skirt')[0].pos, written(s.bytes, 'Skirt')[0].pos, 1e-4), 'the skirt over a tucked top stands off it');
  assert.ok(!same(written(b.bytes, 'T-shirt')[0].pos, written(a.bytes, 'T-shirt')[0].pos, 1e-4), 'the top worn out stands off the skirt');
  // neither is through the other
  const ma = worldMeshes(a.bytes), mb = worldMeshes(b.bytes);
  const inA = inside(named(ma, 'Skirt'), surfaces(ma, 'T-shirt')), inB = inside(named(mb, 'T-shirt'), surfaces(mb, 'Skirt'));
  assert.equal(inA.n, 0, `tucked in: ${inA.n} of the skirt's ${inA.of} vertices inside the top`);
  assert.equal(inB.n, 0, `worn out: ${inB.n} of the top's ${inB.of} vertices inside the skirt`);
  // and as written the top worn out would be: the tucked top's cloth is inside the skirt there
  const was = inside(named(ma, 'T-shirt'), surfaces(ma, 'Skirt'));
  assert.ok(was.n > 50, `the tucked top has ${was.n} vertices under the skirt`);
  t.diagnostic(`a T-shirt and the skirt preset on Spec: tucked in, ${was.n} of the top's ${was.of} vertices are under the skirt; worn out, none`);
  // the item keeps its choice
  assert.equal((await recipeOfItem(worn[0])).recipe.values.tuck, 'out');
  assert.ok(!('tuck' in (await recipeOfItem(tucked[0])).recipe.values));
  assert.ok(!new TextDecoder().decode(tucked[0]).includes('"tuck"'), 'an item made with no word holds none');
});

test('the plan: a skirt lies over the top worn under it, a top worn out over the skirt or trousers under it', { skip: noSpec }, async () => {
  const [tee] = await outfit(['tshirt']), [teeOut] = await outfit([out('tshirt')]), [skirt] = await outfit(['skirt']), [pants] = await outfit(['pants']);
  // through the closet, as worn: what each item is built over, where that is not what it was made over
  const apart = async (list, fit = {}) => {
    const { b, ids } = await wearing(list);
    for (const [k, f] of Object.entries(fit)) await setFitting(b, ids[k], f);
    const r = await draw(b);
    return ids.map((id) => r.fit.items.find((q) => q.id === id)?.over?.map((o) => ids.indexOf(o)) ?? null);
  };
  assert.deepEqual(await apart([tee, skirt]), [null, [0]], 'a skirt made alone, over the top');
  assert.deepEqual(await apart([skirt, tee]), [[1], null], 'put on in the other order');
  assert.deepEqual(await apart([teeOut, skirt]), [[1], null], 'a top worn out, over the skirt');
  assert.deepEqual(await apart([teeOut, pants]), [[1], null], 'a top worn out, over the trousers');
  assert.deepEqual(await apart([tee, pants]), [null, null], 'a tucked top and trousers made apart: neither is built again');
  assert.deepEqual(await apart([skirt]), [null], 'a skirt alone');
  assert.deepEqual(await apart([teeOut]), [null], 'a top worn out alone');
  // not with the automatic fit off
  assert.deepEqual(await apart([tee, skirt], { 1: { auto: false } }), [null, null]);
  assert.deepEqual(await apart([teeOut, skirt], { 0: { auto: false } }), [null, null]);
});

test('made apart, a top and a skirt are the garments made together: tucked in and worn out, on Spec and four bodies', { skip: noSpec }, async (t) => {
  const CASES = [
    ['a T-shirt tucked into a skirt', ['tshirt'], ['skirt'], ['tshirt', 'skirt'], 'Skirt', 'T-shirt', 1, 20],
    ['a sweatshirt tucked into a skirt', ['hoodie'], ['skirt'], ['hoodie', 'skirt'], 'Skirt', 'Sweatshirt', 1, 20],
    ['a T-shirt worn out over a skirt', [out('tshirt')], ['skirt'], [out('tshirt'), 'skirt'], 'T-shirt', 'Skirt', 0, 20],
    // (a loose sweatshirt made alone already stands off the trousers nearly everywhere: no floor on "as written")
    ['a sweatshirt worn out over trousers', [out('hoodie')], ['pants'], [out('hoodie'), 'pants'], 'Sweatshirt', 'Trousers', 0, 0],
  ];
  for (const [name, top, bottom, together, target, cloth, k, floor] of CASES) {
    const items = [(await outfit(top))[0], (await outfit(bottom))[0]], whole = await outfit(together), notes = [];
    for (const bodyName of ['Spec', 'thin', 'heavy', 'tall', 'short']) {
      const edits = bodyName === 'Spec' ? null : SHAPES[bodyName];
      const { b, ids } = await wearing(items, edits), r = await draw(b), tog = await draw((await wearing(whole, edits)).b);
      for (const n of [target, cloth]) sameWritten(written(r.bytes, n), written(tog.bytes, n), `${name}, ${bodyName}: ${n}`);
      assert.equal(r.methods[ids[k]], 'recipe', bodyName);
      assert.deepEqual(r.fit.items.find((q) => q.id === ids[k]).over, [ids[1 - k]], bodyName);
      const meshes = worldMeshes(r.bytes), x = inside(named(meshes, target), surfaces(meshes, cloth));
      notes.push(`${bodyName} ${x.n}`);
      if (bodyName !== 'Spec') continue;
      assert.equal(x.n, 0, `${name}: ${x.n} of the garment over it inside the one under it`);
      // with its automatic fit switched off it is as it was made: inside the cloth under it
      await setFitting(b, ids[k], { auto: false });
      const w = await draw(b), m2 = worldMeshes(w.bytes), y = inside(named(m2, target), surfaces(m2, cloth));
      assert.equal(w.fit.items.find((q) => q.id === ids[k]).over, undefined);
      assert.ok(y.n >= x.n + floor, `${name}: as written ${y.n} of the garment over it are inside the one under it`);
      notes.push(`(as written ${y.n} of ${y.of})`);
    }
    t.diagnostic(`${name}: vertices of the garment over it inside the one under it, made apart: ${notes.join(', ')}`);
  }
});

test('the top taken off from under a skirt, and put back: the skirt is the skirt alone, and back as it was', { skip: noSpec }, async () => {
  const whole = await outfit(['hoodie', 'skirt']), [alone] = await outfit(['skirt']);
  for (const edits of [null, SHAPES.heavy]) {
    const { b, ids } = await wearing(whole, edits), r0 = await draw(b);
    assert.equal(r0.fit.items.find((q) => q.id === ids[1]).over, undefined, 'worn as made');
    await takeOff(b, ids[0]);
    const r1 = await draw(b), solo = await draw((await wearing([alone], edits)).b);
    sameWritten(written(r1.bytes, 'Skirt'), written(solo.bytes, 'Skirt'), 'the skirt without its top');
    assert.deepEqual(r1.fit.items.find((q) => q.id === ids[1]).over, []);
    await putOn(b, ids[0]);
    const r2 = await draw(b);
    for (const name of ['Skirt', 'Sweatshirt']) sameWritten(written(r2.bytes, name), written(r0.bytes, name), `${name} back`, 0);
  }
});

test('while a worn top keeps no recipe, a skirt asked not to be built over its mesh stays as it was made and says so; so does a top worn out over a skirt that keeps none, asked the same', { skip: noSpec }, async () => {
  const whole = await outfit(['shirt', 'skirt']), [skirtAlone] = await outfit(['skirt']), worn = await outfit([out('tshirt'), 'skirt']), [teeAlone] = await outfit([out('tshirt')]);
  for (const edits of [null, SHAPES.heavy]) {
    // the outfit's own top, unread: the skirt as the whole outfit has it
    const a = await draw((await wearing(whole, edits)).b), w = await wearing([await bare(whole[0]), whole[1]], edits), r = await draw(w.b, { overMesh: false });
    sameWritten(written(r.bytes, 'Skirt'), written(a.bytes, 'Skirt'), 'the skirt', 0);
    assert.equal(r.fit.items.find((q) => q.id === w.ids[1]).asMade, HELD_BY_UNREAD);
    assert.equal(r.fit.items.find((q) => q.id === w.ids[1]).over, undefined);
    // a top made worn out over a skirt, the skirt unread: the top as the whole outfit has it
    const c = await draw((await wearing(worn, edits)).b), v = await wearing([worn[0], await bare(worn[1])], edits), q = await draw(v.b, { overMesh: false });
    sameWritten(written(q.bytes, 'T-shirt'), written(c.bytes, 'T-shirt'), 'the top', 0);
    assert.equal(q.fit.items.find((x) => x.id === v.ids[0]).asMade, HELD_BY_UNREAD);
    // a top made alone, worn out over an unread skirt: as it was made, and held from nothing
    const u = await wearing([await bare(skirtAlone), teeAlone], edits), o = await draw(u.b, { overMesh: false });
    assert.equal(o.fit.items.find((x) => x.id === u.ids[1]).asMade, undefined);
    assert.equal(o.fit.items.find((x) => x.id === u.ids[1]).over, undefined);
    // not asked: built out over it (W57a)
    const h = (await draw(u.b)).fit.items.find((x) => x.id === u.ids[1]); assert.deepEqual([h.over, h.asMade], [[u.ids[0]], undefined]);
  }
  // nothing unread under it: a skirt alone is held from nothing
  const { b, ids } = await wearing([skirtAlone]);
  assert.equal((await draw(b)).fit.items.find((q) => q.id === ids[0]).asMade, undefined);
  assert.deepEqual(wornApart([]), []);
  assert.deepEqual(wornPlan([]).rows, []);
});
