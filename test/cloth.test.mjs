// Cloth between the legs, and a garment worn on the figure it was made on (FITTING.md §5.6; VRMX-W W55).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGlb, readAccessor, buildGlb } from '../src/index.js';
import { addItem, putOn, wornPieces, mergeWorn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { createItem, writeItem, readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { outfitBody } from '../src/outfit/body.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { outfitItems } from '../src/outfit/item.js';
import { setWear } from '../src/item/edit.js';
import { fitWorn, shapedSkinning, specContextFor, specModelFor, makeSurface } from '../src/fit/index.js';
import { skinPositions } from '../src/fit/worn.js';
import { clothWeights, followBeneath, mendTorn, tornBetweenLegs, TORN } from '../src/fit/cloth.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const SPEC = noSpec ? null : specVrm();
const HIPS = { 'body.hipSize': 0.5, 'body.chestSize': 0.4 };
const bodyOf = (e) => setEdits(newEdits(), Object.entries(e)).body;
let BODY = null;
/** The builder's skirt, cut narrow, with its recipe, and the same model as anybody else's garment: without one, its weights cut in two halves. */
let made = null;
async function skirts(fit) {
  BODY ??= outfitBody(parseGlb(SPEC));
  if (!made) { const r = newRecipe('skirt'); Object.assign(r.values, { flare: 0, length: 0.6 }); made = (await outfitItems(SPEC, [r], { meta: META, body: BODY }))[0].bytes; }
  const it = await readItem(made);
  const plain = await writeItem(await createItem({ model: halved(it.entries.get('model.glb'), it.manifest.rig.humanBones), name: 'Plain skirt', type: 'skirt', rig: it.manifest.rig, meta: META, ...(fit ? { fit: { ...it.manifest.fit, ...fit } } : {}) }));
  return { builders: made, plain };
}
/** The model with each point below the hips on the leg of its own side, as weights taken from the nearest skin are. */
function halved(glb, bones) {
  const { json, bin } = parseGlb(glb), out = Uint8Array.from(bin), view = new DataView(out.buffer), done = new Set();
  for (const node of json.nodes) if (node.mesh != null && node.skin != null) for (const { attributes: a } of json.meshes[node.mesh].primitives) {
    if (done.has(a.JOINTS_0)) continue; done.add(a.JOINTS_0);
    const pos = readAccessor(json, bin, a.POSITION), at = (k) => { const c = json.accessors[k], v = json.bufferViews[c.bufferView]; return { c, from: (v.byteOffset ?? 0) + (c.byteOffset ?? 0), step: v.byteStride ?? 4 * { 5121: 1, 5123: 2, 5126: 4 }[c.componentType] }; };
    const J = at(a.JOINTS_0), W = at(a.WEIGHTS_0), put = ({ c, from, step }, i, k, x) => { const o = from + i * step; if (c.componentType === 5126) view.setFloat32(o + 4 * k, x, true); else if (c.componentType === 5123) view.setUint16(o + 2 * k, x, true); else view.setUint8(o + k, x); };
    const one = { 5126: 1, 5123: 65535, 5121: 255 }[W.c.componentType], joints = json.skins[node.skin].joints, l = joints.indexOf(bones.leftUpperLeg), r = joints.indexOf(bones.rightUpperLeg);
    for (let i = 0; i < pos.length / 3; i++) if (pos[3 * i + 1] < 0.72) for (let k = 0; k < 4; k++) { put(J, i, k, k ? 0 : pos[3 * i] > 0 ? l : r); put(W, i, k, k ? 0 : one); }
  }
  return buildGlb(json, out);
}
/** An item worn alone, fitted for a body: { rec, result, g (the item's own points and weights as merged) } */
async function worn(bytes, body, opts = {}) {
  const b = createBundle({ avatar: SPEC }), { id } = await addItem(b, bytes); await putOn(b, id);
  const w = await wornPieces(b), { json, bin } = parseGlb(mergeWorn(SPEC, w));
  const items = w.items.map((x) => ({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: opts.recipe === false ? null : x.recipe ?? null }));
  const result = fitWorn(json, bin, items, { body }, { spec: specContextFor(SPEC), specModel: specModelFor(SPEC), ...opts.fit });
  return { result, rec: result.items[0], json, bin };
}
const legs = (json) => { const h = json.extensions.VRMC_vrm.humanoid.humanBones, of = new Map(); for (const [b, { node }] of Object.entries(h)) of.set(node, /^left(Upper|Lower)Leg|^leftFoot|^leftToes/.test(b) ? 1 : /^right(Upper|Lower)Leg|^rightFoot|^rightToes/.test(b) ? -1 : 0); return (n) => of.get(n) ?? 0; };

/** A flat sheet across x, `wide` each way, in cells of `cell`: { pos, tris } */
function sheet(wide, cell, z = 0) {
  const n = Math.round((2 * wide) / cell) + 1, pos = new Float32Array(n * n * 3), tris = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const i = r * n + c; pos.set([c * cell - wide, r * cell, z], i * 3); if (r && c) tris.push(i, i - 1, i - n, i - 1, i - n - 1, i - n); }
  return { pos, tris: Int32Array.from(tris), n };
}
/** Two walls for legs, 10 cm to each side of the middle, bones 1 (left) and 2 (right). */
function twoLegs() {
  const pos = [], tris = [], node = [], weight = [];
  for (const [x, bone] of [[0.1, 1], [-0.1, 2]]) { const b = pos.length / 3; pos.push(x - 0.04, -1, -0.005, x + 0.04, -1, -0.005, x + 0.04, 1, -0.005, x - 0.04, 1, -0.005); tris.push(b, b + 1, b + 2, b, b + 2, b + 3); for (let k = 0; k < 4; k++) { node.push(bone, 0, 0, 0); weight.push(1, 0, 0, 0); } }
  return { surface: makeSurface(Float32Array.from(pos), Int32Array.from(tris), { cell: 0.02 }), bw: { node: Int32Array.from(node), weight: Float32Array.from(weight) } };
}
const side = (n) => (n === 1 ? 1 : n === 2 ? -1 : 0);

test('cloth across a gap goes over from one leg to the other little by little', () => {
  const { surface, bw } = twoLegs(), { pos, tris, n } = sheet(0.14, 0.01), W = clothWeights(pos, tris, surface, bw);
  for (let i = 0; i < pos.length / 3; i++) { let s = 0; for (let k = 0; k < 4; k++) s += W.weights[i * 4 + k]; assert.ok(Math.abs(s - 1) < 1e-5); }
  const t = tornBetweenLegs(W, tris, side); assert.equal(t.torn, 0); assert.ok(t.worst < TORN, `${t.worst}`);
  const row = Math.floor(n / 2) * n; let between = 0; for (let c = 0; c < n; c++) between += Math.abs(t.side[row + c]) < 0.9; assert.ok(between >= 4, `only ${between} threads lie between the legs`);
  for (let c = 1; c < n; c++) assert.ok(t.side[row + c] >= t.side[row + c - 1] - 1e-3); // from right to left
  assert.ok(t.side[row] < -0.95 && t.side[row + n - 1] > 0.95);
});

test('weights torn between the legs are mended, others are left to the bit', () => {
  const { surface } = twoLegs(), { pos, tris } = sheet(0.14, 0.01), n = pos.length / 3, nodes = new Int32Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { nodes[i * 4] = pos[i * 3] > 0.0001 ? 1 : 2; weights[i * 4] = 1; }
  const before = tornBetweenLegs({ nodes, weights }, tris, side); assert.ok(before.torn > 0 && before.worst === 2);
  const m = mendTorn({ nodes, weights }, pos, pos, tris, surface, side), after = tornBetweenLegs(m, tris, side);
  assert.equal(m.torn, before.torn); assert.ok(m.mended > 0); assert.ok(after.worst < TORN, `${after.worst}`);
  const one = { nodes: new Int32Array(n * 4).fill(1), weights }; assert.equal(mendTorn(one, pos, pos, tris, surface, side).nodes, one.nodes);
  // a point on a bone of the garment's own keeps it
  nodes[4 * 40] = 7; const own = mendTorn({ nodes, weights }, pos, pos, tris, surface, side, (b) => b === 7); assert.equal(own.nodes[4 * 40], 7); assert.equal(own.weights[4 * 40], 1);
});

test('cloth over cloth takes its weights where the two lie together', () => {
  const under = sheet(0.1, 0.01), n = under.pos.length / 3, u = { nodes: new Int32Array(n * 4).fill(1), weights: Float32Array.from({ length: n * 4 }, (_, k) => (k % 4 ? 0 : 1)) }, beneath = [{ surface: makeSurface(under.pos, under.tris, { cell: 0.02 }), ...u }];
  const at = (z) => { const o = sheet(0.05, 0.01, z), m = o.pos.length / 3, given = { nodes: new Int32Array(m * 4).fill(2), weights: Float32Array.from({ length: m * 4 }, (_, k) => (k % 4 ? 0 : 1)) }, f = followBeneath(given, o.pos, beneath); let share = 0; for (let k = 0; k < 4; k++) if (f.nodes[k] === 1) share += f.weights[k]; return { f, given, share }; };
  assert.ok(at(0.005).share > 0.999); const half = at(0.03).share; assert.ok(half > 0.4 && half < 0.6, `${half}`);
  const far = at(0.05); assert.equal(far.f.nodes, far.given.nodes); assert.equal(far.f.followed, 0);
});

test('a skirt without a recipe is mended in the closet, the builder\'s own is not touched', { skip: noSpec }, async (t) => {
  const { builders, plain } = await skirts(), body = bodyOf(HIPS);
  const torn = await worn(plain, body, { fit: { mend: false } }), now = await worn(plain, body), of = legs(now.json);
  const worst = (w) => Math.max(...[...w.result.accessors].filter(([, e]) => e.skin).map(([acc, e]) => { const p = w.json.meshes.flatMap((m) => m.primitives).find((q) => q.attributes.POSITION === acc); return tornBetweenLegs(e.skin, readAccessor(w.json, w.bin, p.indices), of).worst; }));
  t.diagnostic(`the largest step from one leg to the other: ${worst(torn).toFixed(2)} before, ${worst(now).toFixed(2)} after; ${now.rec.weights?.torn} edges torn, ${now.rec.weights?.mended} points mended`);
  assert.ok(now.rec.weights.torn > 0 && now.rec.weights.mended > 0); assert.ok(worst(now) < worst(torn));
  const b = async (mend) => { const c = createBundle({ avatar: SPEC }); c.docs.edits = { ...newEdits(), body }; const { id } = await addItem(c, builders); await putOn(c, id); return Buffer.from((await drawAvatar(c, { spec: SPEC, mend, hideSkin: false })).bytes); };
  assert.ok((await b(true)).equals(await b(false)));
});

test('a garment is worn as made on the figure it was made on, and fitted on any other', { skip: noSpec }, async () => {
  const body = bodyOf(HIPS), { plain } = await skirts({ madeOn: body }), here = await worn(plain, body), same = await worn(plain, { ...body, height: 0 }), other = await worn(plain, bodyOf({ 'body.hipSize': 0.4 })), spec = await worn(plain, {});
  assert.equal(here.rec.madeOn, true); assert.equal(same.rec.madeOn, true); assert.equal(other.rec.madeOn, undefined); assert.equal(spec.rec.madeOn, undefined);
  for (const [acc, e] of here.result.accessors) { assert.deepEqual(e.pos, Float32Array.from(readAccessor(here.json, here.bin, acc))); assert.equal(e.skin, undefined); }
  // where its own weights carry it
  const sk = shapedSkinning(here.json, here.bin, { body }), [acc] = [...here.result.accessors.keys()], prim = here.json.meshes.flatMap((m) => m.primitives).find((q) => q.attributes.POSITION === acc), node = here.json.nodes.find((q) => q.mesh != null && here.json.meshes[q.mesh].primitives.includes(prim)), joints = here.json.skins[node.skin].joints;
  const at = skinPositions(sk.Kof, readAccessor(here.json, here.bin, acc), Int32Array.from(readAccessor(here.json, here.bin, prim.attributes.JOINTS_0), (j) => joints[j]), Float32Array.from(readAccessor(here.json, here.bin, prim.attributes.WEIGHTS_0)));
  for (let k = 0; k < at.length; k++) assert.ok(Math.abs(at[k] - here.rec.fitted.pos[k]) < 1e-6);
  assert.ok([...other.result.accessors.values()].some((e) => e.skin));
});

test('madeOn is checked, and goes with the method it belongs to', { skip: noSpec }, async () => {
  const { plain } = await skirts({ madeOn: { hipSize: 0.5 } }), item = await readItem(plain); assert.deepEqual((await checkItem(plain)).filter((p) => /madeOn/.test(p.message + p.path)), []);
  assert.deepEqual(setWear(await readItem(plain), { type: 'dress' }).manifest.fit.madeOn, { hipSize: 0.5 }); assert.equal(setWear(await readItem(plain), { fit: { method: 'bones' } }).manifest.fit.madeOn, undefined);
  item.manifest.fit.madeOn = { hipSize: 'wide' }; await assert.rejects(async () => { const found = await checkItem(await writeItem(item)); if (found.some((p) => p.severity === 'error')) throw new Error(found.map((p) => p.message).join()); }, /madeOn|figure the item was made on/);
});
