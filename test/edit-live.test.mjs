// Phase 2: the live view (three.js) puts the body where the bake writes it (APP-6: what is shown is
// what is saved). Run on Spec's skeleton as three.js objects, without a renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { parseGlb } from '../src/index.js';
import { readAccessor } from '../src/glb.js';
import { worldMatrix, parents } from '../src/math.js';
import { createLiveEdits } from '../src/edit/three/live.js';
import { newEdits, setEdits, readEdits, bakeAvatar, FIGURES } from '../src/edit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

// Spec's nodes as three.js objects, as a loader would make them (no meshes: bones only)
function skeletonOf(json) {
  const objs = json.nodes.map((n) => {
    const o = new THREE.Object3D();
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
  const bones = json.extensions.VRMC_vrm.humanoid.humanBones;
  return { scene, objs, humanoid: { getRawBoneNode: (b) => objs[bones[b]?.node] ?? null } };
}

test('the live body edits put every humanoid bone where the bake writes it', { skip: noSpec }, () => {
  sameBones(setEdits(newEdits(), [['body.height', 0.6], ['body.legLength', -0.5], ['body.shoulderWidth', 0.8], ['body.neckLength', 0.4], ['face.bones.iris', 1.2]]));
});

// VRMX-A §5.1, D52
for (const f of FIGURES.slice(1)) test(`${f.name}: the live view puts every humanoid bone where the bake writes it`, { skip: noSpec }, () => sameBones({ ...newEdits(), body: { ...f.body } }));

function sameBones(doc) {
  const spec = specVrm();
  const g = parseGlb(spec);
  const vrm = skeletonOf(g.json);
  const live = createLiveEdits(vrm, g);
  live.apply(readEdits(doc).edits);
  vrm.scene.updateMatrixWorld(true);
  const baked = parseGlb(bakeAvatar(spec, doc).bytes).json;
  const par = parents(baked.nodes);
  let worst = 0;
  for (const [role, b] of Object.entries(g.json.extensions.VRMC_vrm.humanoid.humanBones)) {
    const p = new THREE.Vector3().setFromMatrixPosition(vrm.objs[b.node].matrixWorld);
    const m = worldMatrix(baked.nodes, b.node, par);
    const d = Math.hypot(p.x - m[12], p.y - m[13], p.z - m[14]);
    worst = Math.max(worst, d);
    assert.ok(d < 1e-4, `${role}: live ${p.toArray().map((v) => v.toFixed(4))} vs baked ${[m[12], m[13], m[14]].map((v) => v.toFixed(4))}`);
  }
  assert.ok(worst < 1e-4);
  // putting the edits back restores the rest pose
  live.apply(readEdits(newEdits()).edits);
  vrm.scene.updateMatrixWorld(true);
  const hips = g.json.extensions.VRMC_vrm.humanoid.humanBones.head.node;
  const rest = worldMatrix(g.json.nodes, hips);
  const now = new THREE.Vector3().setFromMatrixPosition(vrm.objs[hips].matrixWorld);
  assert.ok(Math.hypot(now.x - rest[12], now.y - rest[13], now.z - rest[14]) < 1e-6);
}

test('the live view offers the face shapes no expression drives, and finds the head frame', { skip: noSpec }, () => {
  const g = parseGlb(specVrm());
  const live = createLiveEdits(skeletonOf(g.json), g);
  assert.ok(live.offeredMorphs.length > 10, `${live.offeredMorphs.length} offered`);
  assert.ok(live.offeredMorphs.every((m) => /^[A-Z]+_/.test(m.key)));
  assert.ok(!live.offeredMorphs.some((m) => m.key === 'MTH_A'), 'the "aa" mouth is driven by an expression, so it is not offered');
  assert.ok(live.frame && live.landmarks?.d > 0.03);
});

// A Spec-fitted garment changes skeleton when it is fitted (it takes the body's weights) and again when the fit is
// taken away. The body's skin widths are folded into a skeleton's inverse bind matrices, and a body change reaches
// only the skeletons in use: the one a garment comes back to has to be brought up to date as it is bound.
test('a garment going on and off the body\'s weights is drawn as on a fresh load, whatever bodies came between', { skip: noSpec }, () => {
  const g = parseGlb(specVrm());
  const bodyNode = g.json.nodes.findIndex((n) => n.skin !== undefined && /body/i.test(`${n.name} ${g.json.meshes[n.mesh].name}`));
  const mi = g.json.nodes[bodyNode].mesh, prim = g.json.meshes[mi].primitives[0], skin = g.json.skins[g.json.nodes[bodyNode].skin];
  const pos = Float32Array.from(readAccessor(g.json, g.bin, prim.attributes.POSITION)), J = readAccessor(g.json, g.bin, prim.attributes.JOINTS_0), W = Float32Array.from(readAccessor(g.json, g.bin, prim.attributes.WEIGHTS_0));
  const inv = readAccessor(g.json, g.bin, skin.inverseBindMatrices), count = pos.length / 3;
  const make = () => {
    const vrm = skeletonOf(g.json), geo = new THREE.BufferGeometry();
    vrm.objs.forEach((o, i) => { o.userData.node = i; });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(), 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(J), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W.slice(), 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial({ name: 'Cloth' }));
    Object.assign(mesh.userData, { piece: `${mi}/0`, vrmxaFit: { item: 'shirt', centre: [0, 1, 0] } });
    vrm.scene.add(mesh);
    mesh.bind(new THREE.Skeleton(skin.joints.map((n) => vrm.objs[n]), skin.joints.map((_, j) => new THREE.Matrix4().fromArray(inv, j * 16))), new THREE.Matrix4());
    const used = new Set(prim.indices === undefined ? [] : readAccessor(g.json, g.bin, prim.indices));
    if (used.size && used.size !== count) { // as three-vrm does: the vertices no triangle uses are dropped
      const keep = [...used].sort((a, b) => a - b);
      for (const [name, n] of [['position', 3], ['skinIndex', 4], ['skinWeight', 4]]) { const a = geo.attributes[name], out = new a.array.constructor(keep.length * n); keep.forEach((v, k) => { for (let c = 0; c < n; c++) out[k * n + c] = a.array[v * n + c]; }); geo.setAttribute(name, new THREE.BufferAttribute(out, n)); }
    }
    return { vrm, mesh, live: createLiveEdits(vrm, g) };
  };
  // what a fit gives: the same cloth where it was, on the body's weights (here its own, by the file's nodes)
  const fitted = new Map([[prim.attributes.POSITION, { pos, skin: { nodes: Int32Array.from(J, (j) => skin.joints[j]), weights: W } }]]);
  const edits = (list) => readEdits(setEdits(newEdits(), list)).edits;
  const NEUTRAL = edits([]), MALE = edits([['body.physique', -1], ['body.shoulderWidth', 0.8]]), FEMALE = edits([['body.physique', 1], ['body.waistSize', -0.6]]);
  const drawn = ({ vrm, mesh }) => {
    vrm.scene.updateMatrixWorld(true);
    const P = mesh.geometry.attributes.position, v = new THREE.Vector3(), out = [];
    for (let i = 0; i < P.count; i += 7) { v.fromBufferAttribute(P, i); mesh.applyBoneTransform(i, v); out.push(v.x, v.y, v.z); }
    return out;
  };
  const far = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0);
  const through = (steps) => { const s = make(); for (const [e, fit] of steps) { s.live.apply(e); s.live.specFit(fit); } return drawn(s); };
  const neutral = through([[NEUTRAL, null]]), male = through([[MALE, fitted]]), female = through([[FEMALE, fitted]]);
  assert.ok(far(neutral, male) > 0.005, 'the bodies differ');
  assert.ok(far(neutral, through([[MALE, fitted], [NEUTRAL, null]])) < 1e-6, 'back on its own weights');
  assert.ok(far(female, through([[MALE, fitted], [NEUTRAL, null], [FEMALE, fitted]])) < 1e-6, 'on the body\'s weights again');
  assert.ok(far(male, through([[FEMALE, fitted], [MALE, fitted]])) < 1e-6, 'from one body to another');
});
