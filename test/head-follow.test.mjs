// The hair piece follows the head's shape (VRMXW §7 `head`; edit/headFollow.js): in avatar.vrm (bakeAvatar) and in
// the live view (createLiveEdits), with its chain joints, inverse binds and colliders. On a small hair made here on
// Spec: a cap 4 mm off the scalp, skinned to the head, and a two-joint chain at the back with a strip hanging from it,
// its spring using a sphere collider on the head.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { parseGlb, buildGlb, readAccessor } from '../src/glb.js';
import { worldMatrix, parents, invert, multiply, transformPoint } from '../src/math.js';
import { faceLandmarks } from '../src/edit/face.js';
import { headField, movePoint, sampleMap } from '../src/edit/headShape.js';
import { pieceParts, headFollowPlan, measuredHeadField } from '../src/edit/headFollow.js';
import { mergeItemModel } from '../src/edit/merge.js';
import { createLiveEdits } from '../src/edit/three/live.js';
import { newEdits, setEdits, readEdits, bakeAvatar } from '../src/edit/index.js';
import { specVrm, noSpec } from './helpers.mjs';
import { springBones, turnBetween } from './spring-bones.mjs';

const GAP = 0.004;
const EDITS = [['face.headShape', 'round'], ['face.shapes.headWidth', 1], ['face.shapes.headDepth', 1], ['face.shapes.forehead', 1]];

// the hair item's model.glb, made on Spec: node 0 is its head (mapped by role), 1 and 2 the chain
function makeHair(spec) {
  const { json: S, bin: SB } = parseGlb(spec);
  const lm = faceLandmarks(S, SB);
  const head = lm.head, c = head.c, f = head.f;
  const headNode = S.extensions.VRMC_vrm.humanoid.humanBones.head.node;
  const HW = worldMatrix(S.nodes, headNode, parents(S.nodes)), HI = invert(HW);
  const at = (lat, lon, out = GAP) => {
    const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
    const v = [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b) * f];
    const r = sampleMap(head.R, [v[0], v[1], v[2] * f]) + out;
    return [c[0] + v[0] * r, c[1] + v[1] * r, c[2] + v[2] * r];
  };
  const pos = [], joints = [], weights = [], idx = [];
  // the cap: latitude 15 … 75, all round
  const LAT = [15, 30, 45, 60, 75], LON = 24;
  for (const lat of LAT) for (let k = 0; k < LON; k++) { pos.push(...at(lat, -180 + (360 * k) / LON)); joints.push(0, 0, 0, 0); weights.push(1, 0, 0, 0); }
  for (let i = 0; i + 1 < LAT.length; i++) for (let k = 0; k < LON; k++) {
    const a = i * LON + k, b = i * LON + ((k + 1) % LON), d = a + LON, e = b + LON;
    idx.push(a, b, d, b, e, d);
  }
  // the chain: its root on the back of the head, its end 10 cm below; a strip from one to the other
  const root = at(5, 180), tip = [root[0], root[1] - 0.1, root[2]];
  const s0 = pos.length / 3;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4, y = root[1] + (tip[1] - root[1]) * t;
    for (const dx of [-0.01, 0.01]) { pos.push(root[0] + dx, y, root[2]); joints.push(1, 2, 0, 0); weights.push(1 - t, t, 0, 0); }
  }
  for (let i = 0; i < 4; i++) { const a = s0 + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  // nodes: the head (Spec's, by role), chain 1 under it, chain 2 under that
  const r1 = transformPoint(HI, root);
  const nodes = [
    { name: S.nodes[headNode].name, children: [1, 3] },
    { name: 'HairChain_1', translation: r1, children: [2] },
    { name: 'HairChain_2', translation: [0, -0.1, 0] },
    { name: 'Hair', mesh: 0, skin: 0 },
  ];
  // the chain's rest matrices: the head's world with these translations (no rotation of their own)
  const W1 = multiply(HW, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...r1, 1]);
  const W2 = multiply(W1, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.1, 0, 1]);
  const ibm = [...invert(HW), ...invert(W1), ...invert(W2)];
  const parts = [new Float32Array(pos), new Uint16Array(joints), new Float32Array(weights), new Uint16Array(idx), new Float32Array(ibm)];
  const views = [], accessors = [];
  let off = 0;
  const chunks = [];
  for (const p of parts) { const b = new Uint8Array(p.buffer); views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); chunks.push(b); off += (b.length + 3) & ~3; }
  const bin = new Uint8Array(off);
  { let o = 0; chunks.forEach((b) => { bin.set(b, o); o += (b.length + 3) & ~3; }); }
  const n = pos.length / 3;
  const min = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k))), max = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
  accessors.push({ bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max });
  accessors.push({ bufferView: 1, componentType: 5123, count: n, type: 'VEC4' });
  accessors.push({ bufferView: 2, componentType: 5126, count: n, type: 'VEC4' });
  accessors.push({ bufferView: 3, componentType: 5123, count: idx.length, type: 'SCALAR' });
  accessors.push({ bufferView: 4, componentType: 5126, count: 3, type: 'MAT4' });
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'TestHair' }], skins: [{ joints: [0, 1, 2], inverseBindMatrices: 4 }],
    buffers: [{ byteLength: bin.length }], bufferViews: views, accessors,
    extensionsUsed: ['VRMC_springBone'],
    extensions: { VRMC_springBone: {
      specVersion: '1.0',
      colliders: [{ node: 0, shape: { sphere: { offset: transformPoint(HI, c), radius: 0.07 } } }],
      colliderGroups: [{ colliders: [0] }],
      springs: [{ joints: [{ node: 1 }, { node: 2 }], colliderGroups: [0] }],
    } },
  };
  return { model: buildGlb(json, bin), humanBones: { head: 0 }, lm, field: (edits) => headField(lm.head, readEdits(edits).edits.face), capCount: LAT.length * LON };
}

// every vertex of the piece at rest, in model space
function restOfPiece(json, bin) {
  const parts = pieceParts(json);
  const par = parents(json.nodes);
  const node = json.nodes[parts.meshNodes[0]];
  const skin = json.skins[node.skin];
  const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
  const M = skin.joints.map((j, k) => multiply(worldMatrix(json.nodes, j, par), Array.from(ibm.slice(k * 16, k * 16 + 16))));
  const p = json.meshes[node.mesh].primitives[0];
  const pos = readAccessor(json, bin, p.attributes.POSITION), J = readAccessor(json, bin, p.attributes.JOINTS_0), Wt = readAccessor(json, bin, p.attributes.WEIGHTS_0);
  const out = [];
  for (let v = 0; v < pos.length / 3; v++) {
    const q = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], r = [0, 0, 0];
    for (let k = 0; k < 4; k++) { const w = Wt[v * 4 + k]; if (w > 0) { const t = transformPoint(M[J[v * 4 + k]], q); r[0] += t[0] * w; r[1] += t[1] * w; r[2] += t[2] * w; } }
    out.push(r);
  }
  return { out, parts, par, skin, ibm };
}

test('avatar.vrm: the hair piece keeps its gap to a reshaped scalp, its chain and collider moved with it (VRMXW §7 `head`)', { skip: noSpec }, () => {
  const spec = specVrm();
  const hair = makeHair(spec);
  const doc = setEdits(newEdits(), EDITS);
  const field = hair.field(doc);
  assert.ok(field, 'the head is edited');
  const { json, bin } = parseGlb(bakeAvatar(spec, doc, { hair: { model: hair.model, humanBones: hair.humanBones } }).bytes);
  const { out, parts, par, skin, ibm } = restOfPiece(json, bin);
  // the cap: its gap to the new scalp (the field's target radius) is the 4 mm it had on Spec
  const { c, f } = hair.lm.head;
  let worst = 0;
  for (let v = 0; v < hair.capCount; v++) {
    const p = out[v], d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], r = Math.hypot(...d);
    const gap = r - sampleMap(field.T, [d[0] / r, d[1] / r, (d[2] * f) / r]);
    worst = Math.max(worst, Math.abs(gap - GAP));
  }
  assert.ok(worst < 0.0015, `the cap stays ${GAP * 1000} mm off the scalp (worst off by ${(worst * 1000).toFixed(2)} mm)`);
  // the chain's root went where the field takes its old place, and the skin binds the piece at rest
  const before = parseGlb(bakeAvatar(spec, newEdits(), { hair: { model: hair.model, humanBones: hair.humanBones } }).bytes);
  const name = (j) => json.nodes[j].name;
  assert.deepEqual(parts.joints.map(name), ['HairChain_1', 'HairChain_2']);
  for (const j of parts.joints) {
    const jb = before.json.nodes.findIndex((n) => n.name === name(j));
    const w0 = worldMatrix(before.json.nodes, jb), w1 = worldMatrix(json.nodes, j, par);
    const want = movePoint(field, [w0[12], w0[13], w0[14]]);
    assert.ok(Math.hypot(w1[12] - want[0], w1[13] - want[1], w1[14] - want[2]) < 1e-5, `${name(j)} moved with the head`);
  }
  skin.joints.forEach((j, k) => {
    const m = multiply(worldMatrix(json.nodes, j, par), Array.from(ibm.slice(k * 16, k * 16 + 16)));
    const off = Math.max(...m.map((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0))));
    assert.ok(off < 1e-4, `joint ${name(j)}: rest × inverse bind is the identity`);
  });
  // the collider: its centre moved by the field, its radius scaled a little (a rounder, wider head)
  const col = json.extensions.VRMC_springBone.colliders[parts.colliders[0]];
  const col0 = before.json.extensions.VRMC_springBone.colliders.find((x) => x.shape.sphere?.radius === 0.07);
  const hw = worldMatrix(json.nodes, col.node, par);
  const want = movePoint(field, transformPoint(worldMatrix(before.json.nodes, col0.node), col0.shape.sphere.offset));
  const got = transformPoint(hw, col.shape.sphere.offset);
  assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2]) < 1e-5);
  assert.ok(col.shape.sphere.radius > 0.07 && col.shape.sphere.radius < 0.085, `radius ${col.shape.sphere.radius}`);
});

test('avatar.vrm: without a head edit the hair piece is written as it was', { skip: noSpec }, () => {
  const spec = specVrm();
  const hair = makeHair(spec);
  const doc = setEdits(newEdits(), [['face.shapes.noseSize', 0.5]]);
  const { json, bin } = parseGlb(bakeAvatar(spec, doc, { hair: { model: hair.model, humanBones: hair.humanBones } }).bytes);
  const item = parseGlb(hair.model);
  const node = json.nodes[pieceParts(json).meshNodes[0]];
  const a = readAccessor(json, bin, json.meshes[node.mesh].primitives[0].attributes.POSITION);
  const b = readAccessor(item.json, item.bin, 0);
  assert.deepEqual(Array.from(a), Array.from(b));
});

test('the measured head scan moves the hair as the sliders\' own field does', { skip: noSpec }, () => {
  const spec = specVrm();
  const hair = makeHair(spec);
  const doc = setEdits(newEdits(), EDITS);
  const wearer = parseGlb(bakeAvatar(spec, doc, { bodyOnly: true }).bytes);
  const measured = measuredHeadField(hair.lm, wearer.json, wearer.bin);
  const own = hair.field(doc);
  const merged = parseGlb(spec);
  const json = JSON.parse(JSON.stringify(merged.json));
  const item = parseGlb(hair.model);
  const bin = mergeItemModel(json, merged.bin, { json: item.json, bin: item.bin }, { humanBones: hair.humanBones, mark: 'piece' }).bin;
  const a = headFollowPlan(json, bin, own), b = headFollowPlan(json, bin, measured);
  const [acc] = a.positions.keys();
  const pa = a.positions.get(acc), pb = b.positions.get(acc);
  let worst = 0;
  for (let i = 0; i < pa.length; i++) worst = Math.max(worst, Math.abs(pa[i] - pb[i]));
  assert.ok(worst < 0.002, `within 2 mm (${(worst * 1000).toFixed(2)} mm)`);
});

test('the live view puts the hair piece, its chain and its collider where avatar.vrm has them', { skip: noSpec }, () => {
  const spec = specVrm();
  const hair = makeHair(spec);
  // the model the live view loads: Spec with the hair merged, nothing baked (closet/avatar.js mergeWorn)
  const S = parseGlb(spec);
  const json = JSON.parse(JSON.stringify(S.json));
  const item = parseGlb(hair.model);
  const bin = mergeItemModel(json, S.bin, { json: item.json, bin: item.bin }, { humanBones: hair.humanBones, mark: 'piece' }).bin;
  // as a loader makes it: every node an object, the piece a skinned mesh (userData.piece: "mesh/primitive")
  const objs = json.nodes.map((n) => {
    const o = new THREE.Bone();
    o.name = n.name || '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  const scene = new THREE.Group();
  const par = parents(json.nodes);
  objs.forEach((o, i) => (par.has(i) ? objs[par.get(i)] : scene).add(o));
  scene.updateMatrixWorld(true);
  const parts = pieceParts(json);
  const pn = json.nodes[parts.meshNodes[0]];
  const prim = json.meshes[pn.mesh].primitives[0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(readAccessor(json, bin, prim.attributes.POSITION)), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(readAccessor(json, bin, prim.attributes.JOINTS_0)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(Float32Array.from(readAccessor(json, bin, prim.attributes.WEIGHTS_0)), 4));
  const skinJ = json.skins[pn.skin];
  const ibm = readAccessor(json, bin, skinJ.inverseBindMatrices);
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  mesh.userData.piece = `${pn.mesh}/0`;
  scene.add(mesh);
  mesh.bind(new THREE.Skeleton(skinJ.joints.map((j) => objs[j]), skinJ.joints.map((_, k) => new THREE.Matrix4().fromArray(ibm, k * 16))), new THREE.Matrix4());
  // the piece's collider, as three-vrm keeps it: an object on its node with a shape
  const cj = json.extensions.VRMC_springBone.colliders[parts.colliders[0]];
  const collider = new THREE.Object3D();
  collider.shape = { offset: new THREE.Vector3().fromArray(cj.shape.sphere.offset), radius: cj.shape.sphere.radius };
  objs[cj.node].add(collider);
  let inits = 0;
  const bones = json.extensions.VRMC_vrm.humanoid.humanBones;
  const vrm = { scene, humanoid: { getRawBoneNode: (b) => objs[bones[b]?.node] ?? null }, springBoneManager: { colliders: new Set([collider]), setInitState: () => { inits++; } } };
  const live = createLiveEdits(vrm, { json, bin });
  const doc = setEdits(newEdits(), EDITS);
  live.apply(readEdits(doc).edits);
  scene.updateMatrixWorld(true);
  assert.ok(inits > 0, 'the springs start again from the moved chain');
  // against avatar.vrm (no body edit: the rest space is the same)
  const baked = parseGlb(bakeAvatar(spec, doc, { hair: { model: hair.model, humanBones: hair.humanBones } }).bytes);
  const want = restOfPiece(baked.json, baked.bin).out;
  const pos = g.attributes.position.array;
  const v = new THREE.Vector3();
  let worst = 0;
  for (let i = 0; i < want.length; i++) {
    v.fromArray(pos, i * 3);
    mesh.applyBoneTransform(i, v);
    worst = Math.max(worst, v.distanceTo(new THREE.Vector3(...want[i])));
  }
  assert.ok(worst < 1e-5, `every vertex where avatar.vrm has it (worst ${worst})`);
  const bp = parents(baked.json.nodes);
  for (const j of parts.joints) {
    const jb = baked.json.nodes.findIndex((n) => n.name === json.nodes[j].name);
    const m = worldMatrix(baked.json.nodes, jb, bp);
    const p = new THREE.Vector3().setFromMatrixPosition(objs[j].matrixWorld);
    assert.ok(p.distanceTo(new THREE.Vector3(m[12], m[13], m[14])) < 1e-5, `${json.nodes[j].name} where avatar.vrm has it`);
  }
  const bc = baked.json.extensions.VRMC_springBone.colliders.find((x) => x.node === baked.json.nodes.findIndex((n) => n.name === json.nodes[cj.node].name) && x.shape.sphere?.radius > 0.07);
  assert.ok(bc, 'the baked collider');
  assert.ok(collider.shape.offset.distanceTo(new THREE.Vector3(...bc.shape.sphere.offset)) < 1e-5);
  assert.ok(Math.abs(collider.shape.radius - bc.shape.sphere.radius) < 1e-6);
  // taking the edit away puts everything back
  live.apply(readEdits(newEdits()).edits);
  scene.updateMatrixWorld(true);
  const orig = readAccessor(json, bin, prim.attributes.POSITION);
  assert.deepEqual(Array.from(g.attributes.position.array), Array.from(Float32Array.from(orig)));
  assert.ok(collider.shape.offset.distanceTo(new THREE.Vector3().fromArray(cj.shape.sphere.offset)) < 1e-9);
  assert.equal(collider.shape.radius, cj.shape.sphere.radius);
  for (const j of parts.joints) assert.ok(objs[j].position.distanceTo(new THREE.Vector3().fromArray(json.nodes[j].translation)) < 1e-9);
});

// the live view's scene for a merged model, as a loader makes it: every node an object (its extras as userData), the
// piece one skinned mesh (userData.piece, and the fine-tuning's mark from its node)
function liveScene(json, bin) {
  const objs = json.nodes.map((n) => {
    const o = new THREE.Bone();
    o.name = n.name || '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  const scene = new THREE.Group();
  const par = parents(json.nodes);
  objs.forEach((o, i) => (par.has(i) ? objs[par.get(i)] : scene).add(o));
  scene.updateMatrixWorld(true);
  const parts = pieceParts(json);
  const pn = json.nodes[parts.meshNodes[0]];
  const prim = json.meshes[pn.mesh].primitives[0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(readAccessor(json, bin, prim.attributes.POSITION)), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(readAccessor(json, bin, prim.attributes.JOINTS_0)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(Float32Array.from(readAccessor(json, bin, prim.attributes.WEIGHTS_0)), 4));
  const skinJ = json.skins[pn.skin];
  const ibm = readAccessor(json, bin, skinJ.inverseBindMatrices);
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  mesh.userData.piece = `${pn.mesh}/0`;
  if (pn.extras?.vrmxaFit) mesh.userData.vrmxaFit = pn.extras.vrmxaFit;
  scene.add(mesh);
  mesh.bind(new THREE.Skeleton(skinJ.joints.map((j) => objs[j]), skinJ.joints.map((_, k) => new THREE.Matrix4().fromArray(ibm, k * 16))), new THREE.Matrix4());
  const bones = json.extensions.VRMC_vrm.humanoid.humanBones;
  const vrm = { scene, humanoid: { getRawBoneNode: (b) => objs[bones[b]?.node] ?? null }, springBoneManager: springBones(json, objs) };
  return { mesh, g, scene, objs, springs: vrm.springBoneManager, live: createLiveEdits(vrm, { json, bin }) };
}

test('the hair keeps its rest pose, and its moved collider, however often the head changes while it swings', { skip: noSpec }, () => {
  const spec = specVrm();
  const hair = makeHair(spec);
  const S = parseGlb(spec);
  const json = JSON.parse(JSON.stringify(S.json));
  const item = parseGlb(hair.model);
  const bin = mergeItemModel(json, S.bin, { json: item.json, bin: item.bin }, { humanBones: hair.humanBones, mark: 'piece' }).bin;
  const { scene, objs, springs, live } = liveScene(json, bin);
  const joints = [...springs.joints], loaded = joints.map((j) => j.restRotation.clone());
  const lock = joints.find((j) => j.bone.name === 'HairChain_1'), [ball] = lock.colliderGroups[0].colliders;
  const head = objs[json.extensions.VRMC_vrm.humanoid.humanBones.head.node];
  const off = (now) => Math.max(...joints.map((j, i) => turnBetween(now(j), loaded[i])));
  const frames = (n, turn = () => 0) => { for (let i = 0; i < n; i++) { head.rotation.x = turn(i); scene.updateMatrixWorld(true); springs.update(1 / 60); } };
  const round = readEdits(setEdits(newEdits(), EDITS)).edits, plain = readEdits(newEdits()).edits;
  // how far the lock's end is outside the ball it must not sink into
  const clear = () => lock.tail.distanceTo(ball.localToWorld(ball.shape.offset.clone())) - ball.shape.radius - lock.settings.hitRadius;
  lock.settings.stiffness = 0.3; // a loose lock, which swings far
  live.apply(plain);
  frames(200);
  const hung = lock.bone.quaternion.clone(), radius = ball.shape.radius;
  let swung = 0;
  for (let k = 0; k < 30; k++) {
    frames(4, (i) => 0.8 * Math.sin((k * 4 + i) / 5));
    swung = Math.max(swung, off((j) => j.bone.quaternion));
    live.apply(k % 2 ? plain : round);
  }
  assert.ok(swung > 10, `it swung while the head changed (${swung.toFixed(1)} degrees)`);
  const drift = off((j) => j.restRotation);
  assert.ok(drift < 0.01, `the rest pose is the one as loaded (worst ${drift.toFixed(2)} degrees off)`);
  // on the reshaped head: the chain's rest is where the head's shape moved it, the ball is the larger one, and the lock
  // leaning back onto it stops at its surface
  live.apply(round);
  assert.ok(lock.bone.position.distanceTo(new THREE.Vector3().fromArray(json.nodes[objs.indexOf(lock.bone)].translation)) > 0.001, 'the chain moved with the head');
  assert.ok(new THREE.Vector3().setFromMatrixPosition(lock.restMatrix).distanceTo(lock.bone.position) < 1e-9, 'and its rest with it');
  assert.ok(ball.shape.radius > radius, 'the ball grew');
  let nearest = Infinity;
  lock.settings.gravityPower = 1; lock.settings.gravityDir.set(0, 0, 1); // pulled forward, into the head
  for (let i = 0; i < 200; i++) { frames(1); nearest = Math.min(nearest, clear()); }
  assert.ok(nearest > -0.0005 && clear() < 0.002, `it rests on the ball (${(clear() * 1000).toFixed(2)} mm out, at worst ${(nearest * 1000).toFixed(2)})`);
  // back to Spec's head: hanging as it hung
  lock.settings.gravityPower = 0;
  live.apply(plain);
  frames(400);
  assert.ok(turnBetween(lock.bone.quaternion, hung) < 0.1, `hanging as before (${turnBetween(lock.bone.quaternion, hung).toFixed(2)} degrees off)`);
});

test('the fine-tuning with a turn: the live view puts the hair where avatar.vrm has it, on a reshaped head (VRMXA §7.5)', { skip: noSpec }, async () => {
  const { prepareItemModel } = await import('../src/closet/fit.js');
  const spec = specVrm();
  const hair = makeHair(spec);
  const adjust = { tilt: 6, turn: -4, lean: 2.5, up: 0.004, size: 1.03 };
  const doc = setEdits(newEdits(), EDITS);
  // avatar.vrm: the piece prepared and marked, its fine-tuning written by the bake after the head follow, as
  // closet/avatar.js drawAvatar has it
  const ready = prepareItemModel(hair.model, {}, { id: 'H' });
  const baked = parseGlb(bakeAvatar(spec, doc, { hair: { model: buildGlb(ready.json, ready.bin), humanBones: hair.humanBones, id: 'H', adjust } }).bytes);
  const want = restOfPiece(baked.json, baked.bin).out;
  // the live view: Spec with the piece merged and marked (no fine-tuning), then the edits and the fine-tuning
  const S = parseGlb(spec);
  const json = JSON.parse(JSON.stringify(S.json));
  const marked = prepareItemModel(hair.model, {}, { id: 'H' });
  const bin = mergeItemModel(json, S.bin, { json: marked.json, bin: marked.bin }, { humanBones: hair.humanBones, mark: 'piece' }).bin;
  const { mesh, g, scene, live } = liveScene(json, bin);
  // normals, to see them turned and put back (the test hair has none of its own)
  const up = Float32Array.from({ length: g.attributes.position.count * 3 }, (_, k) => (k % 3 === 1 ? 1 : 0));
  g.setAttribute('normal', new THREE.BufferAttribute(up.slice(), 3));
  live.apply(readEdits(doc).edits);
  live.fit({ H: adjust });
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let worst = 0, moved = 0;
  const base = readAccessor(json, bin, json.meshes[Number(mesh.userData.piece.split('/')[0])].primitives[0].attributes.POSITION);
  for (let i = 0; i < want.length; i++) {
    v.fromArray(g.attributes.position.array, i * 3);
    mesh.applyBoneTransform(i, v);
    worst = Math.max(worst, v.distanceTo(new THREE.Vector3(...want[i])));
    moved = Math.max(moved, Math.hypot(want[i][0] - base[i * 3], want[i][1] - base[i * 3 + 1], want[i][2] - base[i * 3 + 2]));
  }
  assert.ok(moved > 0.01, `the fine-tuning moved the hair (${moved})`);
  assert.ok(worst < 1e-5, `every vertex where avatar.vrm has it (worst ${(worst * 1000).toFixed(4)} mm)`);
  const { turnVectors } = await import('../src/closet/fit.js');
  const turned = turnVectors(up, adjust);
  assert.ok(Array.from(g.attributes.normal.array).every((x, k) => Math.abs(x - turned[k]) < 1e-6), 'the normals turned');
  live.fit({});
  assert.deepEqual(Array.from(g.attributes.normal.array), Array.from(up), 'and back without the turn');
});
