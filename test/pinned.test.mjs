// Something pinned to the trunk that keeps no source, a backpack's harness, on other bodies than Spec's and over clothes
// (VRMX-W §7, W58; src/fit/pinned.js). Its harness is made from Spec's own skin, so nothing third-party is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noSpec, specVrm } from './helpers.mjs';
import { specParts, garmentFromSkin } from './fit-helpers.mjs';
import { FIGURES } from '../src/edit/figures.js';
import { settlePinned } from '../src/fit/pinned.js';
import { settles, addItem, putOn, setFitting, drawAvatar, wornPieces, mergeWorn } from '../src/closet/index.js';
import { shapedSkinning, shapeBody, pinMove, fitWorn, specContextFor } from '../src/fit/index.js';
import { makeSurface, nearest, rayHit } from '../src/fit/geom.js';
import { createBundle, setDocument, createItem, writeItem, parseGlb, buildGlb, readAccessor } from '../src/index.js';
import { newEdits, setEdits, readEdits } from '../src/edit/index.js';
import { worldMatrix, parents, invert } from '../src/math.js';

const figure = (id) => FIGURES.find((f) => f.id === id).body, META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let kept = null;
function her() {
  if (kept) return kept;
  const bytes = specVrm(), parts = specParts(bytes), harness = garmentFromSkin(parts, { labels: ['torso'], y: [1.12, 1.36], offset: 0.012 }), base = parts.spec.body, tris = Int32Array.from(base.tris.flat()), n = base.verts.length / 3, trunk = new Float32Array(n).fill(0);
  for (let i = 0; i < n * 4; i++) if (['hips', 'spine', 'chest', 'upperChest', 'neck', 'leftShoulder', 'rightShoulder'].includes(parts.boneOfNode.get(base.skin.node[i]))) trunk[i >> 2] += base.skin.weight[i];
  return (kept = { bytes, parts, harness, base, tris, trunk, was: makeSurface(base.verts, tris) });
}
const body = (id) => { const h = her(), sk = shapedSkinning(h.parts.parsed.json, h.parts.parsed.bin, { body: figure(id) }); return { sk, K: pinMove(sk, h.parts.hb.upperChest), skin: makeSurface(shapeBody(h.base, sk).verts, h.tris) }; };
/** How near the nearest of these points is to a skin, in millimetres; negative: in it. */
const nearestOf = (pos, skin) => { let d = Infinity; for (let i = 0; i < pos.length; i += 3) { const q = nearest(skin, [pos[i], pos[i + 1], pos[i + 2]], 0.08); if (q && q.d < d) d = q.d; } return 1000 * d; };
/** The share of these points with cloth over them, looking out from the skin. */
const hidden = (pos, cloth, skin) => { let k = 0; for (let i = 0; i < pos.length; i += 3) { const p = [pos[i], pos[i + 1], pos[i + 2]]; if (rayHit(cloth, p, nearest(skin, p, 0.08).n, 0.08) < 0.08) k++; } return (3 * k) / pos.length; };
const carried = (pos, K) => { const out = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) out[i + c] = K[c] * pos[i] + K[4 + c] * pos[i + 1] + K[8 + c] * pos[i + 2] + K[12 + c]; return out; };

test('which things it is for: pinned to the trunk, without a source, and not switched off', () => {
  const m = (bone, o = {}) => ({ kind: 'pin', attach: { bone }, ...o });
  assert.ok(settles(m('upperChest'))); assert.ok(settles(m('hips')));
  assert.ok(!settles(m('head'))); assert.ok(!settles(m('rightHand'))); assert.ok(!settles(m('hips'), { auto: false }));
  assert.ok(!settles(m('hips', { extensions: { 'x-xocialize.outfit-recipe': {} } }))); assert.ok(!settles({ kind: 'worn', attach: null }));
});

test('on Spec, with nothing worn, it stays exactly as it was made', { skip: noSpec }, () => {
  const h = her(), { K, skin } = body('spec'); assert.equal(settlePinned(h.harness.pos, K, h.was, skin, h.trunk), null);
});

test('on Spec-F and Spec-M its bone would take it into the shoulders: it lies clear of them', { skip: noSpec }, () => {
  const h = her();
  for (const id of ['spec-f', 'spec-m']) {
    const { K, skin } = body(id), alone = nearestOf(carried(h.harness.pos, K), skin), r = settlePinned(h.harness.pos, K, h.was, skin, h.trunk), now = nearestOf(r.pos, skin);
    assert.ok(alone < -5, `${id}: its bone alone, ${alone.toFixed(1)} mm`); assert.ok(now > 9, `${id}: ${now.toFixed(1)} mm from her skin`); assert.ok(r.most < 0.08, `${id}: moved by up to ${(1000 * r.most).toFixed(0)} mm`);
    assert.deepEqual(settlePinned(h.harness.pos, K, h.was, skin, h.trunk).pos, r.pos, 'the same every time');
  }
});

test('over clothes thicker than its own distance it goes round them, on Spec too; what stands far off is not gone round', { skip: noSpec }, () => {
  const h = her(), { K, skin } = body('spec'), cloth = (offset) => { const g = garmentFromSkin(h.parts, { labels: ['torso', 'armL', 'armR'], y: [1.05, 1.4], offset }); return makeSurface(g.pos, g.tris); };
  const r = settlePinned(h.harness.pos, K, h.was, skin, h.trunk, [cloth(0.02)]); assert.ok(hidden(h.harness.pos, cloth(0.02), skin) > 0.95, 'it lay under that'); assert.ok(hidden(r.pos, cloth(0.02), skin) < 0.005, `${(100 * hidden(r.pos, cloth(0.02), skin)).toFixed(1)} % has cloth over it`);
  assert.equal(settlePinned(h.harness.pos, K, h.was, skin, h.trunk, [cloth(0.006)]), null, 'it lay over that already');
  let front = 0; for (let i = 2; i < h.base.verts.length; i += 3) if (h.base.verts[i - 1] > 1 && h.base.verts[i - 1] < 1.4) front = Math.max(front, h.base.verts[i]);
  const curtain = makeSurface(Float32Array.from([-1, 0, 1, 0, 1, 2, 1, 0, 1].map((v, i) => (i % 3 === 2 ? front + 0.1 : v))), Int32Array.from([0, 1, 2]));
  assert.equal(settlePinned(h.harness.pos, K, h.was, skin, h.trunk, [curtain]), null, 'a hem that stands 10 cm off');
});

/** The harness as an item pinned to her upper chest, as an app would write it. */
async function item() {
  const h = her(), { json: spec } = h.parts.parsed, bone = h.parts.hb.upperChest, up = parents(spec.nodes), chain = []; for (let n = bone; n != null; n = up.get(n)) chain.unshift(n);
  const nodes = chain.map((n, k) => { const { translation, rotation, scale, name } = spec.nodes[n]; return { name, ...(translation ? { translation } : {}), ...(rotation ? { rotation } : {}), ...(scale ? { scale } : {}), children: [k + 1] }; });
  nodes.push({ name: 'harness', mesh: 0, matrix: Array.from(invert(worldMatrix(spec.nodes, bone, up))) }); // (her chest bone is turned)
  const pos = Float32Array.from(h.harness.pos), nrm = Float32Array.from(h.harness.normals), idx = Uint32Array.from(h.harness.tris), bin = new Uint8Array(pos.byteLength + nrm.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(nrm.buffer), pos.byteLength); bin.set(new Uint8Array(idx.buffer), pos.byteLength + nrm.byteLength);
  const min = [0, 1, 2].map((c) => Math.min(...pos.filter((_, i) => i % 3 === c))), max = [0, 1, 2].map((c) => Math.max(...pos.filter((_, i) => i % 3 === c)));
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes, materials: [{ name: 'strap', pbrMetallicRoughness: {} }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength, byteLength: nrm.byteLength, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength + nrm.byteLength, byteLength: idx.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }, { bufferView: 1, componentType: 5126, count: nrm.length / 3, type: 'VEC3' }, { bufferView: 2, componentType: 5125, count: idx.length, type: 'SCALAR' }] };
  const humanBones = {}; for (const [b, n] of Object.entries(h.parts.hb)) if (chain.includes(n)) humanBones[b] = chain.indexOf(n);
  return writeItem(await createItem({ name: 'Harness', type: 'back', model: buildGlb(json, bin), rig: { humanBones }, attach: 'upperChest', meta: META }));
}
const harnessIn = (glb, id) => { const { json, bin } = parseGlb(glb), up = parents(json.nodes), out = []; json.nodes.forEach((n, i) => { if (n.mesh == null || n.extras?.vrmxaFit?.item !== id) return; const w = worldMatrix(json.nodes, i, up); for (const p of json.meshes[n.mesh].primitives) out.push(...carried(readAccessor(json, bin, p.attributes.POSITION), w)); }); return out; };

test('a saved character wears it so, and a hand adjustment comes after it, in the file as on her stage', { skip: noSpec }, async () => {
  const h = her(), wears = async (adjust) => { const b = createBundle({ avatar: h.bytes }), { id } = await addItem(b, await item()); await putOn(b, id); setDocument(b, 'edits', setEdits(newEdits(), Object.entries(figure('spec-m')).map(([k, v]) => [`body.${k}`, v]))); if (adjust) setFitting(b, id, { adjust }); return { b, id }; };
  const { b, id } = await wears(null), r = await drawAvatar(b, { spec: h.bytes }), { skin } = body('spec-m'), at = harnessIn(r.bytes, id);
  assert.equal(r.methods[id], 'pin'); assert.ok(r.fit.items.find((x) => x.id === id).settled.most > 0.01); assert.ok(nearestOf(at, skin) > 9, `${nearestOf(at, skin).toFixed(1)} mm from her skin`);
  const by = await wears({ up: 0.02 }), up = harnessIn((await drawAvatar(by.b, { spec: h.bytes })).bytes, by.id), size = body('spec-m').K[5];
  assert.equal(up.length, at.length); up.forEach((v, i) => assert.ok(Math.abs(v - at[i] - (i % 3 === 1 ? 0.02 * size : 0)) < 2e-5, `${i}: ${v} for ${at[i]}`));
  // on her stage: merged without the adjustment, fitted, and the adjustment laid on that
  const live = parseGlb(mergeWorn(h.bytes, await wornPieces(by.b, { adjust: false }))), fit = fitWorn(live.json, live.bin, [{ id: by.id, manifest: { kind: 'pin', slot: 'accessory', attach: { bone: 'upperChest' }, fit: { method: 'pin' } }, fitting: { adjust: { up: 0.02 } }, recipe: null }], { body: figure('spec-m') }, { spec: specContextFor(h.bytes) });
  const shown = carried([...fit.accessors.values()][0].pos, body('spec-m').K); shown.forEach((v, i) => assert.ok(Math.abs(v - at[i]) < 2e-5));
});

test('on her stage it hangs where the file has it, however long the figure\'s upper body is', { skip: noSpec }, async () => {
  const THREE = await import('three'), { createLiveEdits } = await import('../src/edit/three/live.js'), h = her();
  for (const id of ['spec-f', 'spec-m']) for (const written of ['a matrix', 'its parts']) {
    const b = createBundle({ avatar: h.bytes }), { id: one } = await addItem(b, await item()); await putOn(b, one);
    const g = parseGlb(mergeWorn(h.bytes, await wornPieces(b, { adjust: false }))), up = parents(g.json.nodes), hung = g.json.nodes.findIndex((n) => n.mesh != null && n.extras?.vrmxaFit?.item === one); let root = hung; while (up.get(root) !== h.parts.hb.upperChest) root = up.get(root);
    const as = (n) => { const m = new THREE.Matrix4(); if (n.matrix) return m.fromArray(n.matrix); return m.compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1]))); };
    if (written === 'its parts') { const n = g.json.nodes[root], t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); as(n).decompose(t, q, s); delete n.matrix; Object.assign(n, { translation: t.toArray(), rotation: q.toArray(), scale: s.toArray() }); }
    const objs = g.json.nodes.map((n) => { const o = new THREE.Object3D(); o.name = n.name || ''; as(n).decompose(o.position, o.quaternion, o.scale); return o; }), scene = new THREE.Group(), bones = g.json.extensions.VRMC_vrm.humanoid.humanBones;
    objs.forEach((o, i) => (up.has(i) ? objs[up.get(i)] : scene).add(o)); scene.updateMatrixWorld(true);
    createLiveEdits({ scene, humanoid: { getRawBoneNode: (k) => objs[bones[k]?.node] ?? null } }, g).apply(readEdits(setEdits(newEdits(), Object.entries(figure(id)).map(([k, v]) => [`body.${k}`, v]))).edits); scene.updateMatrixWorld(true);
    const sk = shapedSkinning(g.json, g.bin, { body: figure(id) }), want = new THREE.Matrix4().fromArray(pinMove(sk, h.parts.hb.upperChest)).multiply(new THREE.Matrix4().fromArray(worldMatrix(g.json.nodes, hung, up)));
    want.elements.forEach((v, i) => { assert.ok(Math.abs(objs[hung].matrixWorld.elements[i] - v) < 1e-5, `${id}, written as ${written}, on her stage: ${objs[hung].matrixWorld.elements[i]} for ${v}`); assert.ok(Math.abs(sk.world[hung][i] - v) < 1e-5, `${id}, written as ${written}, in the file: ${sk.world[hung][i]} for ${v}`); });
  }
});
