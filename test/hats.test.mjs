// Hair under a hat (VRMXA §5.2, D53; VRMXW §7 fit.pressHair; closet/hats.js): pressed in avatar.vrm and in the live
// view alike, never under what doesn't close over the head or forbids it, nothing cut off, and the hair item unchanged.
// On hats of the outfit builder and a head of hair made here: a shell 3.5 cm off the scalp all round, and a sheet of
// long hair down the back, hung on a chain of two joints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { parseGlb, buildGlb, readAccessor } from '../src/glb.js';
import { worldMatrix, parents, invert, multiply, transformPoint } from '../src/math.js';
import { faceLandmarks } from '../src/edit/face.js';
import { sampleMap } from '../src/edit/headShape.js';
import { createLiveEdits } from '../src/edit/three/live.js';
import { newEdits, setEdits, readEdits, hairDesignToItem } from '../src/edit/index.js';
import { newRecipe, outfitItem } from '../src/outfit/index.js';
import { writeItem, readItem, checkBundle, readBundle, writeBundle } from '../src/index.js';
import { createBundle } from '../src/vrmxa.js';
import { addItem, putOn, changeHair, setFitting, drawAvatar, redrawAvatar, wornPieces, mergeWorn, closetOf } from '../src/closet/index.js';
import { pressOf } from '../src/closet/avatar.js';
import { holdWeights, pressPoints, hatMap, scalpMap } from '../src/closet/hats.js';
import { specVrm, noSpec, same } from './helpers.mjs';

const SPEC = noSpec ? null : specVrm(), OUT = 0.035;
const S = SPEC && parseGlb(SPEC), HEAD = S && faceLandmarks(S.json, S.bin).head;

// the hair's model.glb: node 0 is Spec's head, 1 and 2 the chain at the back
function hairModel() {
  const { json } = S, c = HEAD.c, headNode = json.extensions.VRMC_vrm.humanoid.humanBones.head.node, HW = worldMatrix(json.nodes, headNode, parents(json.nodes)), HI = invert(HW);
  const at = (lat, lon) => {
    const a = lat * Math.PI / 180, b = lon * Math.PI / 180, v = [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b) * HEAD.f], r = sampleMap(HEAD.R, [v[0], v[1], v[2] * HEAD.f]) + OUT;
    return { p: [c[0] + v[0] * r, c[1] + v[1] * r, c[2] + v[2] * r], n: v };
  };
  const pos = [], nor = [], joints = [], weights = [], idx = [];
  const add = ({ p, n }, w) => { pos.push(...p); nor.push(...n); joints.push(0, 1, 2, 0); weights.push(w[0], w[1], w[2], 0); };
  const LAT = Array.from({ length: 11 }, (_, i) => 5 + i * 8), LON = 48;
  for (const lat of LAT) for (let k = 0; k < LON; k++) add(at(lat, -180 + (360 * k) / LON), [0.4, 0.6, 0]);
  for (let i = 0; i + 1 < LAT.length; i++) for (let k = 0; k < LON; k++) { const a = i * LON + k, b = i * LON + ((k + 1) % LON); idx.push(a, b, a + LON, b, b + LON, a + LON); }
  const root = at(5, 180), first = pos.length / 3, down = 0.3;
  for (let i = 0; i <= 12; i++) for (let k = -4; k <= 4; k++) add({ p: [root.p[0] + k * 0.012, root.p[1] - (down * i) / 12, root.p[2]], n: [0, 0, root.n[2] < 0 ? -1 : 1] }, [0, 1 - i / 12, i / 12]);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 8; k++) { const a = first + i * 9 + k; idx.push(a, a + 1, a + 9, a + 1, a + 10, a + 9); }
  const r1 = transformPoint(HI, root.p), T = (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...t, 1], W1 = multiply(HW, T(r1)), W2 = multiply(W1, T([0, -down / 2, 0]));
  const views = [], chunks = []; let off = 0;
  for (const p of [new Float32Array(pos), new Float32Array(nor), new Uint16Array(joints), new Float32Array(weights), new Uint16Array(idx), new Float32Array([...invert(HW), ...invert(W1), ...invert(W2)])]) { const b = new Uint8Array(p.buffer); views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); chunks.push([off, b]); off += (b.length + 3) & ~3; }
  const bin = new Uint8Array(off), n = pos.length / 3, ends = (f) => [0, 1, 2].map((k) => f(...pos.filter((_, i) => i % 3 === k)));
  for (const [o, b] of chunks) bin.set(b, o);
  return { firstLong: first, bytes: buildGlb({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: json.nodes[headNode].name, children: [1, 3] }, { name: 'HairA', translation: r1, children: [2] }, { name: 'HairB', translation: [0, -down / 2, 0] }, { name: 'Hair', mesh: 0, skin: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3 }, indices: 4, material: 0 }] }], materials: [{ name: 'TestHair' }], skins: [{ joints: [0, 1, 2], inverseBindMatrices: 5 }],
    buffers: [{ byteLength: off }], bufferViews: views,
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: ends(Math.min), max: ends(Math.max) }, { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' }, { bufferView: 2, componentType: 5123, count: n, type: 'VEC4' }, { bufferView: 3, componentType: 5126, count: n, type: 'VEC4' }, { bufferView: 4, componentType: 5123, count: idx.length, type: 'SCALAR' }, { bufferView: 5, componentType: 5126, count: 3, type: 'MAT4' }],
    extensionsUsed: ['VRMC_springBone'], extensions: { VRMC_springBone: { specVersion: '1.0', springs: [{ joints: [{ node: 1 }, { node: 2 }] }] } },
  }, bin) };
}

const META = { authors: ['Test'], version: '1.0', licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let made = null;
const items = () => (made ||= (async () => {
  // (a drawn strand made an item, its model then the one made here)
  const model = hairModel(), out = { firstLong: model.firstLong }, strand = { groups: [{ id: 'a', name: 'A', cross: 'Flat', color: [0.3, 0.2, 0.1], params: { width: 0.01, tip: 0.1 }, strands: [{ points: [[0, 0.175, 0.02], [0.005, 0.2, 0.03], [0.015, 0.21, 0.05]] }] }] };
  const hair = await readItem(await writeItem(await hairDesignToItem(SPEC, strand, { name: 'Hair', meta: META, origin: { made: 'authored', source: 'test' } })));
  hair.entries.set(hair.manifest.model.file, model.bytes);
  hair.manifest.rig = { ...hair.manifest.rig, humanBones: { head: 0 } };
  out.hair = await writeItem(hair);
  for (const p of ['beanie', 'witchhat', 'headband', 'catears']) out[p] = await writeItem((await outfitItem(S, newRecipe(p), { meta: META, name: p })).item);
  return out;
})());

async function wearing(what, { edits = null, change = null, fittings = {} } = {}) {
  const it = await items(), b = createBundle({ avatar: SPEC }), h = await addItem(b, it.hair);
  await changeHair(b, h.id, { redraw: false });
  let bytes = it[what];
  if (change) { const x = await readItem(bytes); change(x.manifest); bytes = await writeItem(x); }
  const { id } = await addItem(b, bytes);
  await putOn(b, id, { redraw: false });
  if (edits) b.docs.edits = setEdits(newEdits(), edits);
  for (const [k, adjust] of Object.entries(fittings)) await setFitting(b, k === 'hair' ? h.id : id, { adjust }, { redraw: false });
  return { b, hair: h.id, hat: id, firstLong: it.firstLong };
}

// the hair of a written file at rest, in model space, with its weights for the head and its material's record
function hairOf(bytes) {
  const { json, bin } = parseGlb(bytes), n = json.nodes.findIndex((x) => x.mesh != null && json.meshes[x.mesh].primitives.some((p) => json.materials[p.material].extras?.vrmxaHair === 'piece'));
  const node = json.nodes[n], p = json.meshes[node.mesh].primitives[0], skin = json.skins[node.skin], par = parents(json.nodes), ibm = readAccessor(json, bin, skin.inverseBindMatrices);
  const M = skin.joints.map((j, k) => multiply(worldMatrix(json.nodes, j, par), Array.from(ibm.slice(k * 16, k * 16 + 16)))), P = readAccessor(json, bin, p.attributes.POSITION), J = readAccessor(json, bin, p.attributes.JOINTS_0), W = readAccessor(json, bin, p.attributes.WEIGHTS_0);
  const head = skin.joints.indexOf(json.extensions.VRMC_vrm.humanoid.humanBones.head.node), out = [], share = [];
  for (let v = 0; v < P.length / 3; v++) {
    const r = [0, 0, 0]; let h = 0, sum = 0;
    for (let k = 0; k < 4; k++) { const w = W[v * 4 + k]; sum += w; if (w > 0) { const t = transformPoint(M[J[v * 4 + k]], P.slice(v * 3, v * 3 + 3)); for (let a = 0; a < 3; a++) r[a] += t[a] * w; if (J[v * 4 + k] === head) h += w; } else if (json.materials[p.material].extras.vrmxaPressed) assert.equal(J[v * 4 + k], 0, 'a joint without weight is 0'); }
    assert.ok(Math.abs(sum - 1) < 1e-4, 'weights sum to 1');
    out.push(r); share.push(h);
  }
  const N = readAccessor(json, bin, p.attributes.NORMAL);
  for (let v = 0; v < N.length; v += 3) assert.ok(Math.abs(Math.hypot(N[v], N[v + 1], N[v + 2]) - 1) < 1e-3, 'normals are unit');
  return { points: out, share, mark: json.materials[p.material].extras?.vrmxaPressed, json, bin };
}
const far = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1], p[2] - b[i][2])));

// how many points of the hair a hat has under it and how many lie outside its wall, looking out from the middle of the head
function against(bytes, id) {
  const { points, json, bin } = hairOf(bytes), g = [], idx = [], par = parents(json.nodes);
  json.nodes.forEach((n, i) => { if (n.mesh == null || n.extras?.vrmxaFit?.item !== id) return; const m = worldMatrix(json.nodes, i, par); for (const p of json.meshes[n.mesh].primitives) { const at = g.length / 3, P = readAccessor(json, bin, p.attributes.POSITION); for (let v = 0; v < P.length; v += 3) g.push(...transformPoint(m, [P[v], P[v + 1], P[v + 2]])); for (const t of readAccessor(json, bin, p.indices)) idx.push(at + t); } });
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(g, 3)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), c = new THREE.Vector3(...HEAD.c); let through = 0, below = 0;
  for (const p of points) { const d = new THREE.Vector3(...p).sub(c), len = d.length(); ray.set(c, d.normalize()); const hit = ray.intersectObject(mesh)[0]; if (!hit) continue; if (hit.distance < len - 0.001) through++; else below++; }
  return { through, below };
}

for (const hat of ['beanie', 'witchhat']) test(`${hat}: no hair comes through it in avatar.vrm, and none is cut off (D53)`, { skip: noSpec }, async (t) => {
  const { b, hat: id, firstLong } = await wearing(hat), item = Uint8Array.from(b.entries.get(closetOf(b).items[0].file));
  const off = await drawAvatar(b, { spec: SPEC, pressHair: false }), on = await drawAvatar(b, { spec: SPEC });
  const before = against(off.bytes, id), after = against(on.bytes, id), A = hairOf(off.bytes), B = hairOf(on.bytes);
  t.diagnostic(`${before.through} points through before, ${after.through} after; ${on.pressed.moved} of ${on.pressed.points} moved`);
  assert.equal(off.pressed, null);
  assert.ok(before.through > 60, `${before.through} came through before`);
  assert.equal(after.through, 0);
  assert.deepEqual(on.pressed.by, [id]);
  assert.equal(B.points.length, A.points.length);
  // the long hair at the back: at the ends it hangs as it did, with its own bones
  const last = B.points.length - 1;
  assert.ok(far([B.points[last]], [A.points[last]]) < 1e-6, 'the ends hang where they hung');
  assert.equal(B.share[last], 0);
  assert.ok(B.share.slice(0, firstLong).some((w) => w > 0.99), 'the head holds what is well inside');
  // the record, on the hair only
  assert.deepEqual(B.mark, { by: [id], of: createHash('sha256').update(b.entries.get('closet/closet.json')).digest('hex') });
  assert.equal(B.json.materials.filter((m) => m.extras?.vrmxaPressed).length, 1);
  assert.equal(A.mark, undefined);
  assert.ok(same(b.entries.get(closetOf(b).items[0].file), item), 'the hair item is unchanged');
  await redrawAvatar(b, { spec: SPEC });
  assert.deepEqual((await checkBundle(await readBundle(await writeBundle(b)))).filter((p) => /pressed|vrmxaPressed/.test(p.code + p.where + p.message)), []);
});

test('hair is left as it is under a headband and cat ears, and under a hat that forbids it (W60)', { skip: noSpec }, async () => {
  for (const [what, change] of [['headband', null], ['catears', null], ['beanie', (m) => { m.fit = { ...m.fit, pressHair: false }; }]]) {
    const { b } = await wearing(what, { change }), r = await drawAvatar(b, { spec: SPEC }), off = await drawAvatar(b, { spec: SPEC, pressHair: false });
    assert.equal(r.pressed, null, what);
    assert.ok(same(r.bytes, off.bytes), `${what}: the same bytes`);
  }
  assert.deepEqual(pressOf('x', { fit: { pressHair: false }, origin: { withHair: 'y' } }), { id: 'x', pressHair: false, withHair: true });
  assert.deepEqual(pressOf('x', {}), { id: 'x', pressHair: true, withHair: false });
});

// the merged model as the live view has it: every mesh of the hair, the hat and the skin, on the file's own nodes
function liveOf(bytes) {
  const g = parseGlb(bytes), { json, bin } = g, objs = json.nodes.map((n) => { const o = new THREE.Object3D(); o.name = n.name || ''; if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); if (n.matrix) new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale); return o; }), scene = new THREE.Group(), par = parents(json.nodes), meshes = [];
  objs.forEach((o, i) => (par.has(i) ? objs[par.get(i)] : scene).add(o));
  scene.updateMatrixWorld(true);
  // (a node's primitives in a group of their own, as the loader makes them: the face's shape changes what is beside it)
  json.nodes.forEach((n, i) => { const group = new THREE.Group(); scene.add(group); if (n.mesh != null) json.meshes[n.mesh].primitives.forEach((p, k) => {
    const geo = new THREE.BufferGeometry(), get = (a) => Float32Array.from(readAccessor(json, bin, a)), m = json.materials[p.material], mat = new THREE.MeshBasicMaterial({ name: m.name }); mat.userData = { ...(m.extras || {}) };
    geo.setAttribute('position', new THREE.BufferAttribute(get(p.attributes.POSITION), 3)); if (p.attributes.NORMAL != null) geo.setAttribute('normal', new THREE.BufferAttribute(get(p.attributes.NORMAL), 3)); geo.setIndex(Array.from(readAccessor(json, bin, p.indices)));
    let o;
    if (n.skin != null) {
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(readAccessor(json, bin, p.attributes.JOINTS_0)), 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(get(p.attributes.WEIGHTS_0), 4));
      const s = json.skins[n.skin], ibm = readAccessor(json, bin, s.inverseBindMatrices); o = new THREE.SkinnedMesh(geo, mat); group.add(o); o.bind(new THREE.Skeleton(s.joints.map((j) => objs[j]), s.joints.map((_, q) => new THREE.Matrix4().fromArray(ibm, q * 16))), new THREE.Matrix4());
    } else { o = new THREE.Mesh(geo, mat); objs[i].add(o); }
    o.userData.piece = `${n.mesh}/${k}`; if (n.extras?.vrmxaFit) o.userData.vrmxaFit = n.extras.vrmxaFit; meshes.push(o);
  }); });
  const bones = json.extensions.VRMC_vrm.humanoid.humanBones, live = createLiveEdits({ scene, humanoid: { getRawBoneNode: (b) => objs[bones[b]?.node] ?? null } }, g);
  const hair = meshes.find((o) => o.material.userData.vrmxaHair === 'piece');
  const points = () => { scene.updateMatrixWorld(true); const v = new THREE.Vector3(), out = []; for (let i = 0; i < hair.geometry.attributes.position.count; i++) { v.fromBufferAttribute(hair.geometry.attributes.position, i); hair.applyBoneTransform(i, v); out.push(v.toArray()); } return out; };
  return { live, hair, points };
}

test('the live view presses the hair as avatar.vrm has it, on a changed head and fine-tuned, and lets it out again', { skip: noSpec }, async () => {
  const edits = [['face.shapes.headWidth', 0.8], ['face.shapes.headDepth', 0.6]], fittings = { hat: { up: 0.004, forward: -0.006 }, hair: { up: 0.003 } };
  const { b, hair, hat } = await wearing('beanie', { edits, fittings }), list = closetOf(b), adjusts = Object.fromEntries(list.items.filter((e) => e.fitting?.adjust).map((e) => [e.id, e.fitting.adjust]));
  assert.deepEqual(Object.keys(adjusts).sort(), [hair, hat].sort());
  const w = await wornPieces(b, { adjust: false, spec: SPEC }), L = liveOf(mergeWorn(SPEC, w)), want = hairOf((await drawAvatar(b, { spec: SPEC })).bytes), plain = hairOf((await drawAvatar(b, { spec: SPEC, pressHair: false })).bytes);
  L.live.apply(readEdits(b.docs.edits).edits);
  L.live.fit(adjusts);
  assert.ok(far(L.points(), plain.points) < 2e-5, `without press() the hair is as it was (${far(L.points(), plain.points)})`);
  const own = L.hair.geometry.attributes.skinWeight.array.slice();
  assert.deepEqual(L.live.press([{ id: hat }]), [hat]);
  assert.ok(far(L.points(), want.points) < 2e-4, `as avatar.vrm has it (worst ${far(L.points(), want.points)})`);
  const at = L.hair.skeleton.bones.findIndex((x) => x.name === S.json.nodes[S.json.extensions.VRMC_vrm.humanoid.humanBones.head.node].name), I = L.hair.geometry.attributes.skinIndex, W = L.hair.geometry.attributes.skinWeight;
  want.share.forEach((h, v) => { let s = 0; for (let k = 0; k < 4; k++) if (I.getComponent(v, k) === at) s += W.getComponent(v, k); assert.ok(Math.abs(s - h) < 0.02, `the head's share of point ${v}: ${s} for ${h}`); });
  // the hat dragged away and back, its attributes kept: the same again
  L.live.fit({ ...adjusts, [hat]: { up: 0.03 } });
  assert.ok(far(L.points(), want.points) > 0.002, 'the hair follows the hat that is moved');
  L.live.fit(adjusts);
  assert.ok(far(L.points(), want.points) < 2e-4);
  assert.equal(L.hair.geometry.attributes.skinWeight, W, 'the attributes are made once');
  // the head changed while it is on
  L.live.apply(readEdits(newEdits()).edits);
  const { b: b2 } = await wearing('beanie', { fittings });
  assert.ok(far(L.points(), hairOf((await drawAvatar(b2, { spec: SPEC })).bytes).points) < 2e-4, 'on the head as made');
  // Spec-fit asked for after pressing doesn't take the pressed hair for the hair's own
  L.live.specFit(null);
  assert.deepEqual(L.live.press(null), []);
  L.live.apply(readEdits(b.docs.edits).edits);
  assert.ok(far(L.points(), plain.points) < 2e-5, 'taken off, the hair is as it was');
  for (let v = 0; v < own.length; v++) assert.ok(Math.abs(L.hair.geometry.attributes.skinWeight.array[v] - own[v]) < 1e-6);
});

test('points keep their order under a hat, and weights go to the head', () => {
  // a ball for a head, and a half ball over it for a hat
  const ball = (r, from) => { const g = new THREE.SphereGeometry(r, 48, 32, 0, Math.PI * 2, 0, from); return { verts: Array.from(g.attributes.position.array), tris: Array.from(g.index.array) }; };
  const c = [0, 0, 0], scalp = scalpMap(c, ball(0.1, Math.PI)), hat = hatMap(c, ball(0.115, Math.PI / 2), scalp);
  assert.ok(hat && hatMap(c, { verts: ball(0.115, 0.7).verts.map((v, i) => (i % 3 === 1 ? v - 0.2 : v)), tris: ball(0.115, 0.7).tris }, scalp) === null, 'a cup under the chin is no hat');
  const up = (r) => [0.3, 0.9, 0.3].map((v) => (v / Math.hypot(0.3, 0.9, 0.3)) * r), pos = Float32Array.from([...up(0.102), ...up(0.12), ...up(0.15), 0.16, -0.12, 0]);
  const [r] = pressPoints(c, [{ pos, normals: null }], hat, scalp), out = [0, 1, 2, 3].map((i) => Math.hypot(...r.pos.slice(i * 3, i * 3 + 3)));
  assert.ok(out[0] < out[1] && out[1] < out[2] && out[2] < 0.1112, `in their order, short of the hat: ${out}`);
  assert.deepEqual(Array.from(r.pos.slice(9)), Array.from(pos.slice(9)), 'well below the rim nothing moves');
  assert.deepEqual(Array.from(r.held).map((h) => +h.toFixed(2)), [1, 1, 1, 0]);
  const w = holdWeights([3, 4, 5, 6, 3, 4, 0, 0], [0.4, 0.3, 0.2, 0.1, 0.5, 0.5, 0, 0], [1, 0.5], 9);
  assert.deepEqual(Array.from(w.joints), [0, 0, 0, 9, 3, 4, 9, 0]);
  assert.deepEqual(Array.from(w.weights).map((x) => +x.toFixed(3)), [0, 0, 0, 1, 0.25, 0.25, 0.5, 0]);
});
