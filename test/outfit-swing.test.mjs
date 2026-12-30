// A swept garment's swing (src/outfit/swing.js): chains of the item's own bones that its loose cloth hangs from, on
// roots that follow the legs (VRMC_node_constraint), with their springs and leg colliders. The value is optional: a
// recipe without it is the recipe it was, and builds what it built. With it, the item carries bones of its own, and
// is still built again from its recipe on a reshaped body.

import { test } from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, outfitBody, makeGarment, buildOutfit, swingOf, outfitItem, outfitItems,
  recipeOfItem, rebuildFromDocument,
  SWING, legColliders, roomAt, freedom, ringShares, swingSkin, swingValues, tailRows, tailSkin, buildValues, itemTypeOf, skirtWeights,
} from '../src/outfit/index.js';
import { tailLine, TAIL_CLEAR } from '../src/outfit/pins.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { buildGlb } from '../src/glb.js';
import { writeItem } from '../src/vrmxw.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { mergeItemModel, rigByName } from '../src/edit/merge.js';
import { extractItemModel } from '../src/item-writer.js';
import { createBundle } from '../src/vrmxa.js';
import { checkItem } from '../src/checker.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning, makeSurface, nearest, rayHit } from '../src/fit/index.js';
import { prepareItemModel } from '../src/closet/fit.js';
import { mergeWorn } from '../src/closet/avatar.js';
import { springBones } from './spring-bones.mjs';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { invert, multiply, parents, worldMatrix } from '../src/math.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mk = (id, values = {}) => newRecipe(id, { values });
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const part = (g, name) => g.parts.find((p) => p.name === name);
// the share of a part's weight on the garment's own bones, and on a list of the body's
const ownShare = (p, J) => { let s = 0; for (let i = 0; i < p.count * 4; i++) if (p.joints[i] >= J) s += p.weights[i]; return s / p.count; };
const SWEPT = ['skirt', 'dress', 'robe', 'apron'];

test('the value: optional, 0 to 1, on the swept garments only', () => {
  assert.deepEqual([FIELDS.swing.type, FIELDS.swing.min, FIELDS.swing.max, FIELDS.swing.default, FIELDS.swing.optional], ['number', 0, 1, 0, true]);
  for (const id of SWEPT) { const r = mk(id); assert.ok(fieldsOf(r.family, r.style).includes('swing'), id); assert.equal('swing' in r.values, id === 'robe', `${id}: a new recipe leaves it out, but for a robe`); }
  for (const id of ['tshirt', 'pants', 'jacket', 'rabbittail']) { const r = mk(id); assert.ok(!fieldsOf(r.family, r.style).includes('swing'), id); }
  const v = new Validator(structuredClone(RECIPE_SCHEMA), '2020-12', false);
  assert.ok(v.validate(mk('skirt')).valid);
  assert.ok(v.validate(mk('skirt', { swing: 0.6 })).valid);
  assert.deepEqual(checkRecipe(mk('skirt', { swing: 1 })), []);
  assert.ok(checkRecipe(mk('skirt', { swing: 1.5 })).length > 0, 'out of range is a finding');
});

test('left out or 0, a garment is the one it was: no bones, the same model', { skip: noSpec }, async () => {
  for (const id of SWEPT) {
    const without = mk(id); delete without.values.swing;
    const a = makeGarment(body(), without), b = makeGarment(body(), mk(id, { swing: 0 }));
    assert.equal(a.rig, null, id); assert.equal(b.rig, null, id);
    const ia = await outfitItem(spec(), without, { meta: META, body: body() }), ib = await outfitItem(spec(), mk(id, { swing: 0 }), { meta: META, body: body() });
    assert.equal(sha(ia.item.entries.get('model.glb')), sha(ib.item.entries.get('model.glb')), id);
    assert.equal(parseGlb(ia.item.entries.get('model.glb')).json.extensions?.VRMC_springBone, undefined, `${id}: no springs`);
  }
});

test('how free a place is, a ring\'s share, and what the springs take from it', () => {
  assert.equal(freedom(SWING.close, 0.2), 0);
  assert.equal(freedom(0.5, 0.2), 1);
  assert.ok(freedom(0.03, 0.1) > freedom(0.03, 0.3), 'the same standoff is freer nearer the hips, where a leg travels less');
  assert.ok(freedom(0.03, 0.2, 1, 0) > freedom(0.03, 0.2, 0, 1), 'and freer beside a leg than in front of it');
  // a ring is no freer than the shear lets it rise from its neighbour, and `swing` scales the whole
  const depths = [0, 0.02, 0.04, 0.06], raw = [0, 1, 1, 1];
  const full = ringShares(raw, depths, 1);
  assert.equal(full[0], 0);
  for (let k = 1; k < full.length; k++) { assert.ok(full[k] >= full[k - 1]); assert.ok(full[k] - full[k - 1] <= (SWING.shear * 0.02) / (SWING.travel0 + SWING.travel * depths[k]) + 1e-9); }
  assert.deepEqual(ringShares(raw, depths, 0.5), full.map((x) => x * 0.5));
  // the hips keep their weight and the chains take the legs'; above the roots (the chains give the hips) the lathe's
  const w = new Map(swingSkin([[0, 0.4], [1, 0.45], [2, 0.15]], [[10, 0.75], [11, 0.25]], 0));
  assert.ok(Math.abs(w.get(0) - 0.4) < 1e-9 && !w.has(1) && !w.has(2));
  assert.ok(Math.abs(w.get(10) - 0.6 * 0.75) < 1e-9 && Math.abs(w.get(11) - 0.6 * 0.25) < 1e-9);
  const lathe = [[0, 0.9], [1, 0.1]];
  assert.equal(swingSkin(lathe, [[0, 1]], 0), lathe);
  // the springs: stiff where the cloth lies on the legs, soft where it is free, by equal ratios between; no gravity
  assert.equal(swingValues(1).stiffness, SWING.stiffness); assert.equal(swingValues(0).stiffness, SWING.stiffStiffness);
  assert.ok(Math.abs(swingValues(0.5).stiffness - Math.sqrt(SWING.stiffness * SWING.stiffStiffness)) < 1e-3);
  assert.ok(swingValues(0).dragForce > swingValues(1).dragForce);
  assert.equal(swingValues(1).gravityPower, 0, 'no gravity: it bends a chain that does not hang straight down');
});

// a rig's chains: for each spring of the upper length, its two root nodes and its joints
const chainsOf = (rig) => rig.springs.filter((sp) => !/_k$/.test(sp.name)).map((sp) => {
  const b = rig.bones[rig.bones[sp.joints[0]].parent], a = rig.bones[b.parent];
  return { sp, a, b };
});

test('a skirt with swing: twelve chains on roots that follow both legs, three bones a vertex', { skip: noSpec }, () => {
  const J = body().skinJoints.length, hips = body().boneIndexOfHuman.hips, Jt = body().joints;
  const still = makeGarment(body(), mk('skirt')), ps = part(still, 'skirt');
  const g = makeGarment(body(), mk('skirt', { swing: 1 })), p = part(g, 'skirt'), rig = g.rig;
  assert.equal(rig.springs.length, SWING.round, 'a skirt that ends at the knee has one length of chain');
  const n = rig.springs[0].joints.length;
  assert.equal(rig.bones.length, SWING.round * (n + 2));
  chainsOf(rig).forEach(({ sp, a, b }, c) => {
    assert.equal(sp.name, `skirt_swing_${c}`);
    // its root hangs from two nodes: under the hips at the left leg's joint, turning with it; on that at the right's
    assert.equal(a.parent, 'hips'); assert.equal(a.follow.bone, 'leftUpperLeg'); assert.deepEqual(a.at, Jt.leftUpperLeg);
    assert.equal(rig.bones[b.parent], a); assert.equal(b.follow.bone, 'rightUpperLeg'); assert.deepEqual(b.at, Jt.rightUpperLeg);
    // by the lathe's own blend: the two shares make one, the left's is (1 + cos)/2 of where the chain is round the skirt
    assert.ok(Math.abs(a.follow.weight + b.follow.weight - 1) < 1e-6);
    const root = rig.bones[sp.joints[0]].at, r = Math.hypot(root[0], root[2] - (Jt.leftUpperLeg[2] + Jt.rightUpperLeg[2]) / 2);
    assert.ok(Math.abs(a.follow.weight - (1 + root[0] / r) / 2) < 0.03, `chain ${c}: ${a.follow.weight} at x ${root[0].toFixed(3)} of ${r.toFixed(3)}`);
    for (let k = 1; k < n; k++) { assert.equal(rig.bones[sp.joints[k]].parent, sp.joints[k - 1]); assert.ok(rig.bones[sp.joints[k]].at[1] < rig.bones[sp.joints[k - 1]].at[1], 'each joint below the last'); }
    assert.equal(sp.hitRadius.length, n - 1); assert.equal(sp.stiffness.length, n - 1); assert.equal(sp.gravityPower, 0);
  });
  // a chain on the left side follows the left leg alone, one at centre front both alike
  const ws = chainsOf(rig).map(({ a }) => a.follow.weight);
  assert.ok(Math.max(...ws) > 0.999 && Math.min(...ws) < 0.001 && ws.some((w) => Math.abs(w - 0.5) < 0.02));
  // the roots at the hips' joint's height, the tails on the hem
  let hem = Infinity; for (let i = 1; i < p.position.length; i += 3) hem = Math.min(hem, p.position[i]);
  const rootY = rig.bones[rig.springs[0].joints[0]].at[1];
  for (const sp of rig.springs) { assert.ok(Math.abs(rig.bones[sp.joints[0]].at[1] - Jt.leftUpperLeg[1]) < 0.02); assert.ok(Math.abs(rig.bones[sp.joints.at(-1)].at[1] - hem) < 1e-6); }
  // weights: the cloth is the still skirt's, vertex for vertex; the hips keep the weight the lathe gives them and the
  // chains have the legs'; no leg bone is left under the roots; no more than three bones a vertex there. (The still
  // skirt's own weights are no longer the lathe's where its cloth lies close to the skin: ./outfit-slit.test.mjs)
  assert.deepEqual(p.position, ps.position);
  const hipsOf = (q, i) => { let w = 0; for (let k = 0; k < 4; k++) if (q.joints[i * 4 + k] === hips) w += q.weights[i * 4 + k]; return w; };
  let top = -Infinity; for (let i = 1; i < p.position.length; i += 3) top = Math.max(top, p.position[i]);
  const latheHips = (i) => skirtWeights(body(), { kneeY: -Infinity }, top, p.position[i * 3 + 1], 0).find(([j]) => j === hips)[1];
  let above = 0, below = 0, nb = 0;
  for (let i = 0; i < p.count; i++) {
    let sum = 0, own = 0, used = 0;
    for (let k = 0; k < 4; k++) { const w = p.weights[i * 4 + k]; sum += w; if (w > 0) used++; if (p.joints[i * 4 + k] >= J) { own += w; assert.ok(p.joints[i * 4 + k] < J + rig.bones.length); assert.ok(!rig.bones[p.joints[i * 4 + k] - J].follow || !w, 'a node that follows a leg carries no cloth'); } }
    assert.ok(Math.abs(sum - 1) < 1e-5);
    assert.ok(Math.abs(hipsOf(p, i) - latheHips(i)) < 1e-5, `the hips keep the lathe's weight: ${hipsOf(p, i)} for ${latheHips(i)}`);
    if (p.position[i * 3 + 1] > rootY + 0.02) above = Math.max(above, own);
    else if (p.position[i * 3 + 1] < rootY - 0.02) { assert.ok(Math.abs(own + hipsOf(p, i) - 1) < 1e-5, 'under the roots: the hips and the chains'); assert.ok(used <= 3); below += own; nb++; }
  }
  assert.equal(above, 0);
  assert.ok(below / nb > 0.5, `the chains carry the legs' share: ${(below / nb).toFixed(2)}`);
  // the bones are the same whatever the swing, and the weights too: only the springs differ
  const half = makeGarment(body(), mk('skirt', { swing: 0.5 }));
  assert.deepEqual(half.rig.bones, rig.bones);
  assert.deepEqual(part(half, 'skirt').weights, p.weights);
  assert.ok(half.rig.springs[0].stiffness.at(-1) > rig.springs[0].stiffness.at(-1), 'less swing: stiffer joints');
  // a straight skirt lies on the legs: its joints are stiffer than a full one's at the same swing
  const tight = makeGarment(body(), mk('skirt', { length: 0.3, flare: 0.05, swing: 1 }));
  assert.ok(tight.rig.springs[3].stiffness.at(-1) > rig.springs[3].stiffness.at(-1) * 2);
});

test('the rig is written from rounded numbers, so an item is the same bytes in every engine', { skip: noSpec }, () => {
  // (a bone's place comes through a cosine and a sine, whose last digit differs between V8 and JavaScriptCore: 5 of a
  // skirt's 72 bones did before the rounding. Held one engine against the other outside these tests: the same items,
  // byte for byte, but for a robe's shell, whose normals differ with swing or without)
  const dec = (v, n) => Math.abs(v - +v.toFixed(n)) === 0;
  for (const [id, values] of [['skirt', { swing: 1 }], ['skirt', { length: 0.9, flare: 0.7, swing: 0.5 }], ['dress', { swing: 1 }], ['apron', { swing: 1 }]]) {
    const { rig } = makeGarment(body(), mk(id, values));
    for (const b of rig.bones) {
      if (b.follow) assert.ok(dec(b.follow.weight, 6), `${b.name}: its share of the leg's turn`);
      else assert.ok(b.at.every((v) => dec(v, 7)), `${b.name}: its place`);
    }
    for (const sp of rig.springs) assert.ok(sp.hitRadius.every((v) => dec(v, 5)), `${sp.name}: its hit radii`);
  }
});

test('nothing is pushed while the body stands still: colliders inside the skin, hit spheres clear of them', { skip: noSpec }, () => {
  const skin = makeSurface(body().pos, body().index, { cell: 0.02 });
  for (const [id, values] of [['skirt', {}], ['skirt', { length: 0.3, flare: 0.05 }], ['skirt', { length: 0.9, flare: 0.7 }], ['dress', {}], ['robe', {}], ['apron', {}]]) {
    const { rig } = makeGarment(body(), mk(id, { ...values, swing: 1 }));
    assert.ok(rig, id);
    for (const c of rig.colliders) {
      assert.ok(/^(left|right)(Upper|Lower)Leg$/.test(c.bone));
      // (a robe's own for the calves are as wide as its back needs them: the test after this one)
      if (id === 'robe' && c.r === SWING.robe.wide) continue;
      // the capsule's side at its two ends and its middle, in four directions: under the skin
      for (const t of [0, 0.5, 1]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const q = [c.a[0] + (c.b[0] - c.a[0]) * t + dx * c.r, c.a[1] + (c.b[1] - c.a[1]) * t, c.a[2] + (c.b[2] - c.a[2]) * t + dz * c.r];
        const h = nearest(skin, q, 0.08);
        assert.ok(h && h.d < 0.002, `${id}: a ${c.bone} collider stands ${((h?.d ?? 1) * 1000).toFixed(1)} mm out of the skin`);
      }
    }
    for (const s of rig.springs) s.hitRadius.forEach((r, k) => {
      assert.ok(r >= SWING.hitLeast && r <= SWING.hit);
      assert.ok(r <= Math.max(SWING.hitLeast, roomAt(rig.bones[s.joints[k + 1]].at, s.meets ? s.meets.map((q) => rig.colliders[q]) : rig.colliders) - SWING.hitMargin) + 1e-6, `${id}: ${s.name} joint ${k} would be pushed at rest`);
    });
  }
  // a hem near the knee or below it brings the lower legs' colliders; a short one does not
  assert.equal(legColliders(body(), 0.75).length, 4);
  assert.equal(legColliders(body(), 0.3).length, 6);
});

test('the back of a robe goes with the calves: wide capsules of its own, and shares of the knees\' turn by the side it hangs on', { skip: noSpec }, async () => {
  const skin = makeSurface(body().pos, body().index, { cell: 0.02 }), Jt = body().joints, middle = (Jt.leftUpperLeg[2] + Jt.rightUpperLeg[2]) / 2;
  for (const id of ['robe', 'longrobe']) {
    const { rig } = makeGarment(body(), mk(id)), legs = rig.colliders.filter((c) => c.r !== SWING.robe.wide), shins = legs.map((c, q) => (c.bone.endsWith('LowerLeg') ? q : -1)).filter((q) => q >= 0);
    assert.equal(legs.length, 6, id); assert.equal(shins.length, 2);
    let behind = 0;
    for (const s of rig.springs) {
      const c = s.name.match(/_(\d+)(_k)?$/)[1], [x, , z] = rig.bones[rig.bones.findIndex((b) => b.name === `robe_swing_${c}_0`)].at, r = Math.sqrt(x * x + (z - middle) ** 2), way = [x / r, (z - middle) / r];
      const wide = s.meets.filter((q) => rig.colliders[q].r === SWING.robe.wide);
      if (way[1] < -SWING.robe.behind) {
        behind++;
        assert.equal(wide.length, 2, `${s.name}: one a leg`); assert.ok(!s.meets.some((q) => shins.includes(q)), `${s.name}: and not the narrow ones as well`);
        for (const q of wide) { // it ends a little beyond the calf on the chain's side, and no farther
          const d = rig.colliders[q], end = [0, 1, 2].map((k) => (d.a[k] + d.b[k]) / 2 + d.r * [way[0], 0, way[1]][k]), h = nearest(skin, end, 0.2);
          assert.ok(h && h.d > 0 && h.d < SWING.robe.past + 0.03, `${s.name}: ${((h?.d ?? 1) * 1000).toFixed(0)} mm off the skin`);
        }
      } else assert.deepEqual(s.meets, legs.map((_, q) => q), `${s.name}: beside and in front the legs as they are`);
      if (s.name.endsWith('_k')) { const turn = rig.bones.filter((b) => new RegExp(`_${c}_[cd]\\d$`).test(b.name)).reduce((n, b) => n + b.follow.weight, 0), want = SWING.kneeTurn + ((way[1] > 0 ? SWING.robe.front : SWING.robe.back) - SWING.kneeTurn) * Math.abs(way[1]); assert.ok(Math.abs(turn - want) < 1e-4, `${s.name}: ${turn} of the knees' turn, ${want}`); }
    }
    assert.ok(behind >= 6, `${id}: ${behind} lengths of chain hang behind her`);
    // in the item, a group for each set of capsules, the first under the name there was
    const { item } = await outfitItem(spec(), mk(id), { meta: META, body: body() }), sb = parseGlb(item.entries.get('model.glb')).json.extensions.VRMC_springBone;
    assert.ok(sb.colliderGroups.length > 2 && /_legs$/.test(sb.colliderGroups[0].name)); assert.equal(new Set(sb.colliderGroups.map((g) => g.name)).size, sb.colliderGroups.length);
    rig.springs.forEach((s) => { const f = sb.springs.find((x) => x.name === s.name); assert.deepEqual(sb.colliderGroups[f.colliderGroups[0]].colliders, s.meets, s.name); });
  }
  // a robe too short to have a knee, a skirt, a dress and an apron: all of the legs' capsules, in one group
  for (const [id, values] of [['robe', { length: 0.3 }], ['skirt', { length: 0.9, flare: 0.7 }], ['dress', { length: 1 }], ['apron', { length: 1 }]]) {
    const { rig } = makeGarment(body(), mk(id, { ...values, swing: 1 }));
    assert.ok(rig.springs.every((s) => !s.meets) && rig.colliders.every((c) => c.r !== SWING.robe.wide), id);
  }
});

test('a calf that swings up behind stays behind a long robe', { skip: noSpec }, async () => {
  const { item } = await outfitItem(spec(), mk('longrobe'), { meta: META, body: body() }), g = parseGlb(mergeWorn(spec(), { items: [{ prepared: prepareItemModel(item.entries.get('model.glb'), item.manifest) }] })), { json } = g;
  const objs = json.nodes.map((n) => { const o = new THREE.Object3D(); if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); return o; }), par = parents(json.nodes), scene = new THREE.Group();
  objs.forEach((o, i) => (par.has(i) ? objs[par.get(i)] : scene).add(o)); scene.updateMatrixWorld(true);
  const human = (b) => objs[json.extensions.VRMC_vrm.humanoid.humanBones[b].node], springs = springBones(json, objs, {}), rest = objs.map((o) => o.quaternion.clone());
  const follows = json.nodes.flatMap((n, i) => { const c = n.extensions?.VRMC_node_constraint?.constraint?.rotation; return c ? [{ i, source: c.source, weight: c.weight ?? 1 }] : []; });
  // the left leg behind her, its knee bent: turned about the axis across her, whichever way the bone's own axes lie
  const bend = (b, deg) => { const o = human(b), up = o.parent.getWorldQuaternion(new THREE.Quaternion()), turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (deg * Math.PI) / 180); o.quaternion.copy(up.clone().invert().multiply(turn).multiply(up).multiply(rest[objs.indexOf(o)])); o.updateMatrixWorld(true); };
  for (let f = 1; f <= 90; f++) {
    const t = Math.min(1, f / 20); bend('leftUpperLeg', 12 * t); bend('leftLowerLeg', 55 * t);
    for (const { i, source, weight } of follows) { const turned = rest[i].clone().multiply(rest[source].clone().invert().multiply(objs[source].quaternion)); objs[i].quaternion.copy(rest[i]).slerp(turned, weight); }
    scene.updateMatrixWorld(true); springs.update(1 / 60);
  }
  scene.updateMatrixWorld(true);
  // the robe's cloth where it hangs now
  const P = [], I = [];
  json.nodes.forEach((n) => { if (n.mesh == null || !/robe/i.test(json.meshes[n.mesh].name ?? n.name ?? '')) return; const sk = json.skins[n.skin], ibm = readAccessor(json, g.bin, sk.inverseBindMatrices), M = sk.joints.map((j, k) => objs[j].matrixWorld.clone().multiply(new THREE.Matrix4().fromArray(ibm, 16 * k))); for (const q of json.meshes[n.mesh].primitives) { const p = readAccessor(json, g.bin, q.attributes.POSITION), J = readAccessor(json, g.bin, q.attributes.JOINTS_0), W = readAccessor(json, g.bin, q.attributes.WEIGHTS_0), at = P.length / 3, v = new THREE.Vector3(); for (let i = 0; i < p.length / 3; i++) { const o = new THREE.Vector3(); for (let k = 0; k < 4; k++) if (W[4 * i + k]) o.addScaledVector(v.fromArray(p, 3 * i).applyMatrix4(M[J[4 * i + k]]), W[4 * i + k]); P.push(o.x, o.y, o.z); } for (const i of readAccessor(json, g.bin, q.indices)) I.push(at + i); } });
  assert.ok(P.length > 3000, 'the robe is in the model');
  const cloth = makeSurface(new Float32Array(P), Uint32Array.from(I), { cell: 0.03 }), knee = human('leftLowerLeg').getWorldPosition(new THREE.Vector3()), foot = human('leftFoot').getWorldPosition(new THREE.Vector3()), down = foot.clone().sub(knee), back = new THREE.Vector3(0, down.z, -down.y).normalize().multiplyScalar(-1);
  assert.ok(back.z < 0, 'square to the shin, away from her');
  let met = 0;
  for (const t of [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75]) { const p = knee.clone().addScaledVector(down, t), d = rayHit(cloth, p.toArray(), back.toArray(), 0.8); if (d === Infinity) continue; met++; assert.ok(d > 0.055, `${Math.round(100 * t)} % down the shin the cloth lies ${(1000 * d).toFixed(0)} mm behind its middle: the calf is outside`); }
  assert.ok(met >= 5, `${met} places met the cloth`);
});

test('past the knee a chain has two lengths, and the fold between them is spread over steps that follow the lower legs', { skip: noSpec }, () => {
  const J = body().skinJoints.length, B = body().boneIndexOfHuman, Jt = body().joints, legs = new Set([B.leftUpperLeg, B.rightUpperLeg, B.leftLowerLeg, B.rightLowerLeg]);
  const g = makeGarment(body(), mk('skirt', { length: 0.9, flare: 0.7, swing: 1 })), p = part(g, 'skirt'), rig = g.rig;
  assert.equal(rig.springs.length, SWING.round * 2);
  const byName = new Map(rig.bones.map((b, i) => [b.name, i]));
  for (let c = 0; c < SWING.round; c++) {
    const up = rig.springs.find((x) => x.name === `skirt_swing_${c}`), low = rig.springs.find((x) => x.name === `skirt_swing_${c}_k`);
    assert.ok(up && low, `chain ${c}`);
    const a = rig.bones[byName.get(`skirt_swing_${c}_a`)], b = rig.bones[byName.get(`skirt_swing_${c}_b`)];
    // the knee's steps hang from the upper length's end, each pair on the last; the lower length from the last pair
    let top = up.joints.at(-1), turnL = 0, turnR = 0;
    for (let l = 0; l < SWING.kneeSteps; l++) {
      const cI = byName.get(`skirt_swing_${c}_c${l}`), dI = byName.get(`skirt_swing_${c}_d${l}`), cn = rig.bones[cI], dn = rig.bones[dI];
      assert.equal(cn.parent, top); assert.equal(dn.parent, cI);
      assert.equal(cn.follow.bone, 'leftLowerLeg'); assert.deepEqual(cn.at, Jt.leftLowerLeg);
      assert.equal(dn.follow.bone, 'rightLowerLeg'); assert.deepEqual(dn.at, Jt.rightLowerLeg);
      turnL += cn.follow.weight; turnR += dn.follow.weight;
      if (l < SWING.kneeSteps - 1) assert.equal(rig.bones[byName.get(`skirt_swing_${c}_n${l}`)].parent, dI, 'a carrier on each pair but the last');
      top = dI;
    }
    assert.equal(rig.bones[low.joints[0]].parent, top);
    // between them the steps take `kneeTurn` of the knees' turn, shared between the legs as the root's is
    assert.ok(Math.abs(turnL - SWING.kneeTurn * a.follow.weight) < 1e-5 && Math.abs(turnR - SWING.kneeTurn * b.follow.weight) < 1e-5);
    // the upper length ends at the knee, the lower starts a span under it and ends on the hem
    assert.ok(Math.abs(rig.bones[up.joints.at(-1)].at[1] - Jt.leftLowerLeg[1]) < 0.04);
    assert.ok(rig.bones[low.joints[0]].at[1] < rig.bones[up.joints.at(-1)].at[1] - SWING.kneeSpan * 0.5);
  }
  // no leg bone carries the cloth under the roots: the carriers and the lower length have what the lower legs had
  const rootY = rig.bones[rig.springs[0].joints[0]].at[1], used = new Set();
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++) {
    const j = p.joints[i * 4 + k], w = p.weights[i * 4 + k];
    if (!(w > 0)) continue;
    if (p.position[i * 3 + 1] < rootY - 0.02) assert.ok(!legs.has(j), 'no leg bone under the roots');
    if (j >= J) used.add(rig.bones[j - J].name);
  }
  for (let l = 0; l < SWING.kneeSteps - 1; l++) assert.ok(used.has(`skirt_swing_0_n${l}`), `carrier ${l} carries cloth`);
  assert.ok(used.has('skirt_swing_0_k0') && used.has('skirt_swing_0_0'));
  // a skirt that ends at the knee has none of it
  assert.ok(!makeGarment(body(), mk('skirt', { swing: 1 })).rig.bones.some((b) => /_swing_\d+_(c|d|n|k)\d+$/.test(b.name)));
});

test('what hangs from a swinging hem hangs as the hem does', { skip: noSpec }, () => {
  const J = body().skinJoints.length;
  const g = makeGarment(body(), mk('skirt', { frill: 0.6, petticoat: 0.5, swing: 1 }));
  for (const name of ['frill', 'petticoat']) assert.ok(ownShare(part(g, name), J) > 0.7, `${name}: ${ownShare(part(g, name), J).toFixed(2)}`);
});

// an item's model: its nodes by humanoid bone (an item's model carries no VRMC_vrm of its own: its humanoid bones are
// Spec's nodes, by name)
const humanOf = (json) => {
  const sj = parseGlb(spec()).json, nameOf = new Map(Object.entries(humanBones(sj)).map(([k, v]) => [sj.nodes[v].name, k]));
  const human = new Map();
  json.nodes.forEach((n, i) => { if (nameOf.has(n.name)) human.set(i, nameOf.get(n.name)); });
  return human;
};
const near = (a, b, eps) => a.every((x, i) => Math.abs(x - b[i]) < eps);
// every node that follows a bone stands where that bone stands and as it stands
const followsStand = (json, human, label) => {
  const par = parents(json.nodes);
  let n = 0;
  json.nodes.forEach((node, i) => {
    const c = node.extensions?.VRMC_node_constraint;
    if (!c) return;
    n++;
    assert.equal(c.specVersion, '1.0');
    assert.deepEqual(Object.keys(c.constraint), ['rotation']);
    const { source, weight } = c.constraint.rotation;
    assert.ok(/^(left|right)(Upper|Lower)Leg$/.test(human.get(source)), `${label}: ${node.name} follows ${human.get(source)}`);
    assert.ok(weight >= 0 && weight <= 1);
    assert.ok(!human.has(i), 'one of the item\'s own nodes');
    const W = worldMatrix(json.nodes, i, par), S = worldMatrix(json.nodes, source, par);
    assert.ok(near(W, S, 1e-5), `${label}: ${node.name} stands as ${human.get(source)} stands, at its joint`);
  });
  return n;
};

test('the item carries its bones, springs, colliders and constraints, and checks clean', { skip: noSpec }, async () => {
  for (const [id, values] of [...SWEPT.map((x) => [x, {}]), ['skirt', { length: 0.9, flare: 0.7 }]]) {
    const { bytes, item } = await outfitItem(spec(), mk(id, { ...values, swing: 1 }), { meta: META, body: body() });
    assert.deepEqual(await checkItem(bytes), [], id);
    const { json, bin } = parseGlb(item.entries.get('model.glb'));
    const sb = json.extensions.VRMC_springBone;
    assert.ok(json.extensionsUsed.includes('VRMC_springBone') && json.extensionsUsed.includes('VRMC_node_constraint'));
    assert.ok(sb.springs.length >= 4 && sb.springs.every((x) => /_swing_\d+(_k)?$/.test(x.name)), id);
    const human = humanOf(json);
    for (const c of sb.colliders) { assert.ok(/UpperLeg|LowerLeg/.test(human.get(c.node)), `${id}: a collider on ${human.get(c.node)}`); assert.ok(c.shape.capsule.radius > 0.01); }
    assert.deepEqual(sb.springs[0].colliderGroups, [0]);
    const follows = followsStand(json, human, id);
    const par = parents(json.nodes);
    const mesh = json.nodes.find((n) => n.mesh != null && n.skin != null), skin = json.skins[mesh.skin];
    const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
    const uppers = sb.springs.filter((x) => !/_k$/.test(x.name)), lowers = sb.springs.filter((x) => /_k$/.test(x.name));
    assert.equal(follows, uppers.length * 2 + lowers.length * 2 * SWING.kneeSteps, `${id}: two nodes a root, two a knee step`);
    if (values.length) assert.equal(lowers.length, uppers.length, 'a long skirt: two lengths a chain');
    // an upper length's root hangs from its two nodes, the first under the hips
    for (const sp of uppers) {
      const b = par.get(sp.joints[0].node), a = par.get(b);
      assert.equal(human.get(json.nodes[b].extensions.VRMC_node_constraint.constraint.rotation.source), 'rightUpperLeg');
      assert.equal(human.get(json.nodes[a].extensions.VRMC_node_constraint.constraint.rotation.source), 'leftUpperLeg');
      assert.equal(human.get(par.get(a)), 'hips');
    }
    // a lower length's from the last knee step, which hangs (through the steps) from its upper length's end
    for (const sp of lowers) {
      let n = par.get(sp.joints[0].node), steps = 0;
      while (json.nodes[n].extensions?.VRMC_node_constraint) { n = par.get(n); steps++; }
      assert.equal(steps, SWING.kneeSteps * 2);
      assert.equal(n, uppers.find((x) => x.name === sp.name.replace(/_k$/, '')).joints.at(-1).node);
    }
    // every spring joint is a node of the item's own; the mesh's skin has those that carry cloth, bound where they stand
    for (const sp of sb.springs) sp.joints.forEach((j, k) => {
      assert.ok(!human.has(j.node));
      if (k) assert.equal(par.get(j.node), sp.joints[k - 1].node);
      const at = skin.joints.indexOf(j.node);
      // (the last node of a chain is its tail: it carries no cloth, and the skin leaves it out)
      if (k === sp.joints.length - 1) { assert.equal(at, -1, 'the tail carries no cloth'); return; }
      assert.ok(at >= 0, 'in the mesh\'s skin');
      const m = multiply(worldMatrix(json.nodes, j.node, par), Array.from(ibm.slice(at * 16, at * 16 + 16)));
      for (let q = 0; q < 16; q++) assert.ok(Math.abs(m[q] - (q % 5 === 0 ? 1 : 0)) < 1e-5, 'bound where it stands');
      assert.ok(j.hitRadius > 0 && j.stiffness > 0 && j.gravityPower === 0);
    });
    // the nodes that follow a leg carry no cloth; a knee's carriers do, though no spring's joints (the item writer
    // keeps the weight of a bone that hangs from a constrained node)
    json.nodes.forEach((n, i) => { if (n.extensions?.VRMC_node_constraint) assert.equal(skin.joints.indexOf(i), -1); });
    const carriers = json.nodes.map((n, i) => (/_swing_\d+_n\d+$/.test(n.name || '') ? i : -1)).filter((i) => i >= 0);
    assert.equal(carriers.length, lowers.length * (SWING.kneeSteps - 1));
    for (const i of carriers) assert.ok(skin.joints.includes(i), `${json.nodes[i].name} is in the skin`);
  }
});

test('the item writer keeps a bone under a constrained node, and moves the weight of any other helper', { skip: noSpec }, async () => {
  const { item } = await outfitItem(spec(), mk('skirt', { length: 0.9, flare: 0.7, swing: 1 }), { meta: META, body: body() });
  const { json, bin } = parseGlb(item.entries.get('model.glb'));
  const mesh = json.nodes.findIndex((n) => n.mesh != null && n.skin != null);
  // the same model with one carrier's constraint chain taken off: its nodes no longer follow anything, so the carrier
  // is an ordinary helper bone and its weight goes to the hips
  const carrier = json.nodes.findIndex((n) => n.name === 'skirt_swing_0_n0');
  const bare = structuredClone(json), par = parents(bare.nodes);
  for (let n = carrier; n != null && !/J_Bip/.test(bare.nodes[n].name); n = par.get(n)) delete bare.nodes[n].extensions;
  // (an item's model has no VRMC_vrm: the writer is given Spec's humanoid map through the item's own names)
  const sj = parseGlb(spec()).json, nameOf = new Map(Object.entries(humanBones(sj)).map(([k, v]) => [sj.nodes[v].name, k]));
  const withVrm = (j) => ({ ...j, extensions: { ...j.extensions, VRMC_vrm: { specVersion: '1.0', humanoid: { humanBones: Object.fromEntries(j.nodes.map((n, i) => [nameOf.get(n.name), { node: i }]).filter(([k]) => k)) } } } });
  const prims = json.meshes[json.nodes[mesh].mesh].primitives.map((_, i) => [json.nodes[mesh].mesh, i]);
  const kept = parseGlb(extractItemModel({ json: withVrm(json), bin }, { prims, kind: 'worn', name: 'kept' }).glb).json;
  const moved = parseGlb(extractItemModel({ json: withVrm(bare), bin }, { prims, kind: 'worn', name: 'moved' }).glb).json;
  const inSkin = (j, name) => j.skins[0].joints.some((n) => j.nodes[n].name === name);
  assert.ok(inSkin(kept, 'skirt_swing_0_n0'));
  assert.ok(!inSkin(moved, 'skirt_swing_0_n0'));
  assert.ok(inSkin(moved, 'skirt_swing_1_n0'), 'the others are as they were');
  assert.ok(kept.extensionsUsed.includes('VRMC_node_constraint'));
  assert.equal(kept.nodes.filter((n) => n.extensions?.VRMC_node_constraint).length, json.nodes.filter((n) => n.extensions?.VRMC_node_constraint).length);
});

test('a constraint in an item: on its own node, to a humanoid bone', { skip: noSpec }, async () => {
  const { item } = await outfitItem(spec(), mk('skirt', { swing: 1 }), { meta: META, body: body() });
  const { json, bin } = parseGlb(item.entries.get('model.glb'));
  const first = json.nodes.findIndex((n) => n.extensions?.VRMC_node_constraint), second = json.nodes.findIndex((n, i) => i > first && n.extensions?.VRMC_node_constraint);
  const findings = async (change) => {
    const j = structuredClone(json); change(j);
    const copy = { manifest: item.manifest, entries: new Map(item.entries) };
    copy.entries.set('model.glb', buildGlb(j, bin));
    return (await checkItem(await writeItem(copy))).filter((f) => f.code === 'item.constraint');
  };
  assert.deepEqual(await findings(() => {}), []);
  // its source one of the item's own nodes
  assert.ok((await findings((j) => { j.nodes[first].extensions.VRMC_node_constraint.constraint.rotation.source = second; })).some((f) => /humanoid bone/.test(f.message)));
  // a weight out of range
  assert.ok((await findings((j) => { j.nodes[first].extensions.VRMC_node_constraint.constraint.rotation.weight = 2; })).some((f) => /0 to 1/.test(f.message)));
  // on a humanoid bone
  const hipsNode = json.nodes.findIndex((n) => n.name === parseGlb(spec()).json.nodes[humanBones(parseGlb(spec()).json).hips].name);
  assert.ok((await findings((j) => { j.nodes[hipsNode].extensions = structuredClone(j.nodes[first].extensions); })).some((f) => /its own nodes only/.test(f.message)));
});

test('worn, on Spec and on reshaped bodies: built again from its recipe, on its own bones, nothing moved at rest', { skip: noSpec }, async () => {
  for (const values of [{}, { length: 0.9, flare: 0.7 }]) {
    const made = await outfitItems(spec(), [mk('tshirt'), mk('skirt', { ...values, swing: 1 })], { meta: META, body: body() });
    for (const edits of [{}, { 'body.slender': 1, 'body.waistSize': -1 }, { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 }, { 'body.height': -1, 'body.legLength': -1 }]) {
      const b = createBundle({ avatar: spec() });
      const ids = [];
      for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
      if (Object.keys(edits).length) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
      const r = await drawAvatar(b, { spec: spec() });
      assert.deepEqual(ids.map((id) => r.methods[id]), ['recipe', 'recipe'], JSON.stringify(edits));
      const { json, bin } = parseGlb(r.bytes);
      const sb = json.extensions.VRMC_springBone;
      assert.equal(sb.springs.filter((x) => /^skirt_swing_/.test(x.name || '')).length, SWING.round * (values.length ? 2 : 1));
      // the avatar names the extension (a viewer skips constraints otherwise), and on this body each node that follows
      // a leg stands at that leg's joint as that leg stands
      assert.ok(json.extensionsUsed.includes('VRMC_node_constraint'));
      const human = new Map(Object.entries(humanBones(json)).map(([k, v]) => [v, k]));
      assert.equal(followsStand(json, human, JSON.stringify(edits)), SWING.round * (values.length ? 2 + 2 * SWING.kneeSteps : 2));
      const node = json.nodes.find((n) => n.mesh != null && n.skin != null && n.extras?.vrmxaFit?.item === ids[1]);
      const skin = json.skins[node.skin], prim = json.meshes[node.mesh].primitives[0], par = parents(json.nodes);
      const P = readAccessor(json, bin, prim.attributes.POSITION), Jn = readAccessor(json, bin, prim.attributes.JOINTS_0), W = readAccessor(json, bin, prim.attributes.WEIGHTS_0);
      const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
      const K = skin.joints.map((n, j) => multiply(worldMatrix(json.nodes, n, par), Array.from(ibm.slice(j * 16, j * 16 + 16))));
      let own = 0, most = 0;
      for (let i = 0; i < P.length / 3; i++) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 4; k++) {
          const w = W[i * 4 + k]; if (!w) continue;
          const m = K[Jn[i * 4 + k]];
          if (/_swing_/.test(json.nodes[skin.joints[Jn[i * 4 + k]]].name || '')) own += w;
          x += w * (m[0] * P[i * 3] + m[4] * P[i * 3 + 1] + m[8] * P[i * 3 + 2] + m[12]); y += w * (m[1] * P[i * 3] + m[5] * P[i * 3 + 1] + m[9] * P[i * 3 + 2] + m[13]); z += w * (m[2] * P[i * 3] + m[6] * P[i * 3 + 1] + m[10] * P[i * 3 + 2] + m[14]);
        }
        most = Math.max(most, Math.hypot(x - P[i * 3], y - P[i * 3 + 1], z - P[i * 3 + 2]));
      }
      assert.ok(own / (P.length / 3) > 0.4, `the worn skirt hangs from its chains: ${(own / (P.length / 3)).toFixed(2)} (${JSON.stringify(edits)})`);
      assert.ok(most < 1e-4, `the rest pose leaves the cloth where it was built: ${(most * 1000).toFixed(3)} mm`);
    }
  }
});

test('two worn items keep their own bones: a dress and a robe that both swing, and the same model merged twice', { skip: noSpec }, async () => {
  const made = await outfitItems(spec(), [mk('dress', { swing: 1 }), mk('robe', { swing: 1 })], { meta: META, body: body() });
  const b = createBundle({ avatar: spec() });
  for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); }
  const { json } = parseGlb((await drawAvatar(b, { spec: spec() })).bytes);
  const joints = json.extensions.VRMC_springBone.springs.flatMap((x) => x.joints.map((j) => j.node));
  assert.equal(new Set(joints).size, joints.length, 'no node is a joint of two springs');
  assert.ok(json.nodes.some((n) => /^dress_swing_0_0$/.test(n.name)) && json.nodes.some((n) => /^robe_swing_0_0$/.test(n.name)));
  // and whatever their names: one item's model merged twice adds its own bones twice
  const sp = parseGlb(spec()), item = parseGlb(made[0].item.entries.get('model.glb'));
  const avatar = structuredClone(sp.json);
  const own = (j) => j.nodes.filter((n) => /_swing_/.test(n.name || '')).length;
  const one = mergeItemModel(avatar, sp.bin, { json: structuredClone(item.json), bin: item.bin }, { humanBones: rigByName(item.json, avatar) });
  const n1 = own(avatar);
  mergeItemModel(avatar, one.bin, { json: structuredClone(item.json), bin: item.bin }, { humanBones: rigByName(item.json, avatar) });
  assert.equal(own(avatar), n1 * 2);
  assert.equal(n1, own(item.json));
  // the constraints came with them, each to the avatar's own bone
  const hb = new Map(Object.entries(humanBones(avatar)).map(([k, v]) => [v, k]));
  const cons = avatar.nodes.filter((n) => n.extensions?.VRMC_node_constraint);
  assert.equal(cons.length, 2 * item.json.nodes.filter((n) => n.extensions?.VRMC_node_constraint).length);
  for (const n of cons) assert.ok(/UpperLeg|LowerLeg/.test(hb.get(n.extensions.VRMC_node_constraint.constraint.rotation.source)));
  assert.ok(avatar.extensionsUsed.includes('VRMC_node_constraint'));
});

test('built on a reshaped body it has the bones it has on Spec', { skip: noSpec }, () => {
  const onSpec = makeGarment(body(), mk('dress', { swing: 1 }));
  for (const edits of [{ 'body.height': 1, 'body.neckLength': 1 }, { 'body.height': -1, 'body.legLength': -1 }, { 'body.physique': 1 }]) {
    const sp = parseGlb(spec()), sk = shapedSkinning(sp.json, sp.bin, { body: setEdits(newEdits(), Object.entries(edits)).body });
    const joints = {};
    for (const [bone, node] of Object.entries(humanBones(sp.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
    const shaped = shapedOutfitBody(body(), { Kof: sk.Kof, joints });
    const g = makeGarment(body(), mk('dress', { swing: 1 }), { on: shaped });
    assert.deepEqual(g.rig.bones.map((b) => [b.name, b.parent]), onSpec.rig.bones.map((b) => [b.name, b.parent]), JSON.stringify(edits));
    assert.equal(part(g, 'skirt').count, part(onSpec, 'skirt').count);
  }
});

test('an apron or a robe over a dress or a skirt swings as that does', { skip: noSpec }, async () => {
  assert.deepEqual(swingOf([mk('dress', { swing: 1 }), mk('apron')]), [undefined, 1]);
  assert.deepEqual(swingOf([mk('dress'), mk('apron', { swing: 1 })]), [undefined, 0]);
  assert.deepEqual(swingOf([mk('skirt', { swing: 0.4 }), mk('tshirt'), mk('robe', { swing: 1 })]), [undefined, undefined, 0.4]);
  assert.deepEqual(swingOf([mk('pants'), mk('robe', { swing: 1 })]), [undefined, undefined], 'over no dress or skirt: its own');
  const [dress, apron] = buildOutfit(body(), [mk('dress', { swing: 1 }), mk('apron')]);
  assert.ok(dress.rig && apron.rig, 'an apron with no swing of its own, over a dress that swings');
  assert.ok(apron.rig.springs.every((s) => /^panel_swing_/.test(s.name)), 'the apron\'s chains are its panel\'s');
  assert.equal(buildOutfit(body(), [mk('dress'), mk('apron', { swing: 1 })])[1].rig, null, 'and still over a still one');
  assert.ok(makeGarment(body(), mk('apron', { swing: 1 })).rig, 'alone, its own');
  // the items say so: the apron of that outfit carries the chains, and builds again as it was made
  const made = await outfitItems(spec(), [mk('dress', { swing: 1 }), mk('apron')], { meta: META, body: body() });
  const doc = await recipeOfItem(made[1].item);
  assert.equal(rebuildFromDocument(body(), doc).rig.springs.length, apron.rig.springs.length);
  assert.ok(parseGlb(made[1].item.entries.get('model.glb')).json.extensions.VRMC_springBone.springs.length > 0);
});

test('an apron made to hang still, put on over a dress that swings: built over it, still, and said', { skip: noSpec }, async () => {
  const dress = (await outfitItems(spec(), [mk('dress', { swing: 1 })], { meta: META, body: body() }))[0];
  const apron = (await outfitItems(spec(), [mk('apron')], { meta: META, body: body() }))[0];
  const together = await outfitItems(spec(), [mk('dress', { swing: 1 }), mk('apron')], { meta: META, body: body() });
  const wear = async (list) => {
    const b = createBundle({ avatar: spec() });
    const ids = [];
    for (const m of list) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
    const r = await drawAvatar(b, { spec: spec() });
    return { ids, r, rows: r.fit ? r.fit.items : [] };
  };
  const apart = await wear([dress, apron]);
  assert.deepEqual(apart.ids.map((id) => apart.r.methods[id]), ['recipe', 'recipe']);
  assert.deepEqual(apart.rows.find((x) => x.id === apart.ids[1]).swings, { made: 0, under: 1 });
  assert.ok(apart.rows.find((x) => x.id === apart.ids[1]).over, 'built over the dress as worn');
  // made together, nothing to say
  const alike = await wear(together);
  assert.deepEqual(alike.ids.map((id) => alike.r.methods[id]), ['recipe', 'recipe']);
  assert.equal(alike.rows.find((x) => x.id === alike.ids[1])?.swings, undefined);
});

// ---- a tail's chain ----

// the humanoid bone a tail's chain hangs from, up past the six nodes it lifts on
const rootOf = (json, first, human) => { let n = first; for (let k = 0; k < 7; k++) n = json.nodes.findIndex((x) => (x.children || []).includes(n)); return human.get(n); };

const mm = (m) => (m * 1000).toFixed(0);
const TAILS = [['cattail', {}], ['cattail', { rise: 0.8, sway: 0 }], ['cattail', { length: 0.2, rise: 0 }], ['cattail', { length: 1 }], ['foxtail', {}], ['foxtail', { length: 0 }]];

test('a tail\'s value: a cat\'s and a fox\'s take it, a puff does not', () => {
  for (const id of ['cattail', 'foxtail']) {
    const r = mk(id);
    assert.ok(fieldsOf(r.family, r.style).includes('swing'), id);
    assert.ok(r.values.swing > 0, `${id}: a new one swings`);
    assert.deepEqual(checkRecipe(mk(id, { swing: 0.5 })), []);
    // the item it is written as follows the value: the pin it was, or a worn accessory
    const pin = { kind: 'pin', type: 'tail', slot: 'accessory', bone: 'hips' };
    assert.deepEqual(itemTypeOf(r.family, r.style), pin);
    assert.deepEqual(itemTypeOf(r.family, r.style, {}), pin);
    assert.deepEqual(itemTypeOf(r.family, r.style, { swing: 0 }), pin);
    assert.deepEqual(itemTypeOf(r.family, r.style, { swing: 0.5 }), { kind: 'worn', type: 'bodyAccessory', slot: 'accessory' });
  }
  assert.ok(!fieldsOf('tail', 'puff').includes('swing'));
  // (a new recipe drops a value its style does not take; one written by hand is a finding)
  assert.ok(!('swing' in mk('rabbittail', { swing: 0.5 }).values));
  const puff = mk('rabbittail'); puff.values.swing = 0.5;
  assert.ok(checkRecipe(puff).some((f) => /swing/.test(JSON.stringify(f))), 'a puff with swing is a finding');
  assert.equal(itemTypeOf('tail', 'puff', { swing: 0.5 }).kind, 'pin', 'and a puff stays a pin whatever its values say');
  // a tail swings as its own value says, whatever it is worn over
  assert.deepEqual(swingOf([mk('dress', { swing: 1 }), mk('cattail', { swing: 0.5 })]).map((x) => x ?? null), [null, null]);
});

test('a tail\'s joints come from its line alone, and its rings hang from the bone of their length', () => {
  assert.deepEqual(tailRows(22, 0.5), [0, 4, 9, 13, 18, 22]);
  assert.deepEqual(tailRows(22, 0.7), [0, 3, 6, 9, 13, 16, 19, 22]);
  assert.deepEqual(tailRows(16, 0.12), [0, 8, 16], 'never fewer than two lengths');
  // the root stands on the first step that is clear of the body, a quarter along (the builder's own number), and the
  // joints share out the line past it
  assert.equal(TAIL_CLEAR, 0.25);
  assert.deepEqual([tailLine('cat', { length: 0.7 }).clear, tailLine('fox', { length: 0.5 }).clear], [6, 4]);
  assert.deepEqual(tailRows(22, 0.58, 6), [6, 10, 14, 18, 22]);
  assert.deepEqual(tailRows(22, 0.7, 6), [6, 9, 12, 16, 19, 22]);
  assert.deepEqual(tailRows(16, 0.25, 4), [4, 10, 16]);
  assert.deepEqual(tailRows(16, 0.12, 4), [4, 10, 16], 'never fewer than two lengths');
  for (const rows of [[0, 4, 9, 13, 18, 22], [6, 10, 14, 18, 22]]) {
    const own = 59, hips = 3;
    for (let k = 0; k <= 22; k++) {
      const w = tailSkin(rows, k, own, hips);
      assert.ok(Math.abs(w.reduce((n, x) => n + x[1], 0) - 1) < 1e-12, `ring ${k}: its weights are one whole`);
      assert.ok(w.length <= 2 && w.every((x) => x[1] > 0));
      assert.ok(w.every((x) => x[0] !== own + rows.length - 1), 'nothing hangs from the bone that only marks the end');
      if (k < rows[0]) assert.deepEqual(w, [[hips, 1]], `ring ${k}: before the root, the hips' alone`);
    }
  }
  // the root shares with the hips; a ring at a joint is half its neighbour's; one in the middle of a length is its bone's
  const rows = [6, 10, 14, 18, 22], own = 59, hips = 3;
  assert.deepEqual(tailSkin(rows, 5, own, hips), [[hips, 1]]);
  assert.deepEqual(tailSkin(rows, 6, own, hips), [[own, 0.5], [hips, 0.5]]);
  assert.deepEqual(tailSkin(rows, 8, own, hips), [[own, 1]]);
  assert.deepEqual(tailSkin(rows, 10, own, hips), [[own + 1, 0.5], [own, 0.5]]);
  assert.deepEqual(tailSkin(rows, 22, own, hips), [[own + 3, 1]]);
  assert.deepEqual(tailSkin([0, 4, 9, 13, 18, 22], 0, own, hips), [[own, 0.5], [hips, 0.5]]);
});

// a tail's recipe that says nothing of swing, as they were made until 2026-12-30
const unsaid = (id, values) => { const r = mk(id, values); delete r.values.swing; return r; };

test('a tail at none is the pinned tail it was; above none the same mesh, on one chain on the nodes it lifts on', { skip: noSpec }, async () => {
  const dec = (v, n) => Math.abs(v - +v.toFixed(n)) === 0;
  for (const [id, values] of TAILS) {
    const label = `${id} ${JSON.stringify(values)}`;
    const still = makeGarment(body(), unsaid(id, values)), zero = makeGarment(body(), mk(id, { ...values, swing: 0 })), g = makeGarment(body(), mk(id, { ...values, swing: 1 }));
    assert.equal(still.rig, null, label); assert.equal(zero.rig, null, label);
    const a = still.parts[0], p = g.parts[0];
    for (const k of ['position', 'normal', 'uv', 'index']) assert.deepEqual(p[k], a[k], `${label}: ${k}`);
    // the chain: as many lengths as the recipe's line says, each bone under the one before
    const r = mk(id, values), line = tailLine(r.style, buildValues(r)), rows = tailRows(line.steps, line.long, line.clear);
    assert.ok(rows[0] === line.clear && rows[0] >= line.steps / 4, `${label}: the chain begins a quarter along`);
    const { rig } = g, m = rows.length - 1, J = body().skinJoints.length;
    // first the nodes it lifts on, a pair on each of three steps before the chain: they turn with her back
    const lift = rig.bones.slice(0, 6), chain = rig.bones.slice(6);
    assert.deepEqual(lift.map((b) => [b.name, b.parent, b.follow.bone]), [0, 1, 2].flatMap((l) => ['spine', 'upperChest'].map((bone, b) => [`tail_lift_${l}_${b}`, 2 * l + b ? 2 * l + b - 1 : 'hips', bone])), label);
    assert.ok(lift.every((b) => b.follow.weight === lift[0].follow.weight && b.follow.weight > 0 && b.follow.weight <= 1), label);
    assert.deepEqual(chain.map((b) => [b.name, b.parent]), rows.map((_, s) => [`tail_swing_${s}`, 5 + s]), label);
    assert.ok(chain.every((b) => !b.follow) && rig.bones.every((b) => b.at.every((v) => dec(v, 7))), `${label}: only those follow, and each place is rounded`);
    assert.equal(rig.springs.length, 1);
    const sp = rig.springs[0], vals = swingValues(1);
    assert.deepEqual(sp.joints, rows.map((_, s) => 6 + s));
    assert.deepEqual([sp.hitRadius.length, sp.stiffness.length, sp.dragForce.length], [m, m, m]);
    assert.ok(sp.stiffness.every((x) => x === vals.stiffness) && sp.dragForce.every((x) => x === vals.dragForce) && sp.gravityPower === 0, `${label}: the skirt's values, no gravity`);
    // nothing is pushed at rest: a joint's sphere is no wider than the tail there, and clear of the legs' colliders
    assert.ok(rig.colliders.length >= 4 && rig.colliders.every((c) => /^(left|right)(Upper|Lower)Leg$/.test(c.bone)));
    sp.hitRadius.forEach((x, k) => {
      assert.ok(dec(x, 5) && x >= SWING.hitLeast && x <= 0.09, `${label}: joint ${k}'s hit radius ${x}`);
      assert.ok(x <= Math.max(SWING.hitLeast, roomAt(chain[k + 1].at, rig.colliders) - SWING.hitMargin) + 1e-6, `${label}: joint ${k} would be pushed at rest`);
    });
    // the weights: one whole a vertex; the first ring, inside the back, the hips' alone, the rest of the tail on its own
    // bones, none on the end
    let own = 0, onEnd = 0;
    const perRing = (r.style === 'cat' ? 8 : 10) + 1, hipsJ = body().boneIndexOfHuman.hips;
    for (let i = 0; i < p.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) { const w = p.weights[i * 4 + k]; sum += w; if (p.joints[i * 4 + k] >= J) own += w; if (p.joints[i * 4 + k] === J + 6 + m) onEnd += w; }
      assert.ok(Math.abs(sum - 1) < 1e-6);
      if (i < perRing) assert.ok(p.joints[i * 4] === hipsJ && Math.abs(p.weights[i * 4] - 1) < 1e-6, `${label}: vertex ${i}, in the back, is the hips' alone`);
    }
    assert.ok(own / p.count > 0.85 && own / p.count < 0.97, `${label}: ${(own / p.count).toFixed(2)} of it hangs from its own bones`);
    assert.equal(onEnd, 0);
    // the items: a pin as before, the same bytes with 0; above none a worn accessory that checks clean
    const i0 = await outfitItem(spec(), unsaid(id, values), { meta: META, body: body() }), iz = await outfitItem(spec(), mk(id, { ...values, swing: 0 }), { meta: META, body: body() });
    assert.deepEqual([i0.item.manifest.kind, i0.item.manifest.type, i0.item.manifest.fit.method], ['pin', 'tail', 'pin'], label);
    assert.equal(sha(i0.item.entries.get('model.glb')), sha(iz.item.entries.get('model.glb')), label);
    assert.equal(parseGlb(i0.item.entries.get('model.glb')).json.extensions?.VRMC_springBone, undefined);
    const i1 = await outfitItem(spec(), mk(id, { ...values, swing: 1 }), { meta: META, body: body() });
    assert.deepEqual(await checkItem(i1.bytes), [], label);
    assert.deepEqual([i1.item.manifest.kind, i1.item.manifest.type, i1.item.manifest.slot, i1.item.manifest.fit.method], ['worn', 'bodyAccessory', 'accessory', 'bones'], label);
    const { json } = parseGlb(i1.item.entries.get('model.glb')), sb = json.extensions.VRMC_springBone, human = humanOf(json);
    assert.ok(json.extensionsUsed.includes('VRMC_springBone') && json.extensionsUsed.includes('VRMC_node_constraint'), `${label}: springs, and nodes that follow her back`);
    assert.deepEqual(sb.springs.map((x) => [x.name, x.joints.length]), [['tail_swing', m + 1]]);
    assert.equal(rootOf(json, sb.springs[0].joints[0].node, human), 'hips', `${label}: rooted on the hips`);
    assert.ok(json.nodes.some((n) => n.mesh != null && n.skin != null) && !json.nodes.some((n) => n.mesh != null && n.skin == null), 'its mesh is skinned');
    // and it builds again from its recipe as it was made
    assert.equal(rebuildFromDocument(body(), await recipeOfItem(i1.item)).rig.bones.length, 6 + m + 1);
  }
});

test('a tail lifts as her back bends: sitting on the floor it lies behind her, and does not go through it', { skip: noSpec }, () => {
  // her hips tipped back and her back bent forward, as sitting on the floor has them (degrees about the axis from side
  // to side, all of these bones' turns are about it): the floor is where her seat then is
  const TURN = { hips: -57, spine: 28, upperChest: 35 }, DEG = Math.PI / 180, hip = body().joints.hips, J = body().skinJoints.length;
  const about = (p, c, a) => { const cos = Math.cos(a * DEG), sin = Math.sin(a * DEG), y = p[1] - c[1], z = p[2] - c[2]; return [p[0], c[1] + y * cos - z * sin, c[2] + y * sin + z * cos]; };
  let seat = 0;
  for (let i = 0, P = body().pos; i < P.length; i += 3) if (Math.abs(P[i]) < 0.15 && Math.abs(P[i + 1] - hip[1]) < 0.12 && P[i + 2] < hip[2]) seat = Math.min(seat, about([P[i], P[i + 1], P[i + 2]], hip, TURN.hips)[1] - hip[1]);
  for (const [id, values] of [['cattail', {}], ['cattail', { rise: 0 }], ['cattail', { rise: 0.5 }], ['cattail', { rise: 1 }], ['foxtail', {}], ['foxtail', { rise: 0 }], ['foxtail', { rise: 1 }]]) {
    const g = makeGarment(body(), mk(id, { sway: 0, ...values })), p = g.parts[0], label = `${id} ${JSON.stringify(values)}`;
    // where a point goes that hangs from a bone: turned about it, then about each it hangs from
    const goes = (v, b) => { let q = v; for (let k = b; typeof k === 'number'; k = g.rig.bones[k].parent) if (g.rig.bones[k].follow) q = about(q, g.rig.bones[k].at, TURN[g.rig.bones[k].follow.bone] * g.rig.bones[k].follow.weight); return about(q, hip, TURN.hips); };
    const low = (still) => {
      let y = Infinity;
      for (let i = 0; i < p.count; i++) {
        const v = Array.from(p.position.slice(3 * i, 3 * i + 3)), at = [0, 0, 0];
        for (let k = 0; k < 4; k++) { const w = p.weights[4 * i + k], j = p.joints[4 * i + k]; if (w) goes(v, still || j < J ? 'hips' : j - J).forEach((x, c) => { at[c] += w * x; }); }
        y = Math.min(y, at[1]);
      }
      return y - hip[1];
    };
    assert.ok(low(false) > seat - 0.002, `${label}: ${mm(low(false))} mm from her hips' joint at its lowest, her seat ${mm(seat)}`);
    // (pinned to the hips one that hangs goes far through it)
    if (!(values.rise > 0.5)) assert.ok(low(true) < seat - 0.1, `${label}: pinned, ${mm(low(true))} mm`);
  }
});

test('a tail\'s chain on a reshaped body has the bones it has on Spec', { skip: noSpec }, () => {
  for (const id of ['cattail', 'foxtail']) {
    const onSpec = makeGarment(body(), mk(id, { swing: 1 }));
    for (const edits of [{ 'body.height': 1, 'body.neckLength': 1 }, { 'body.height': -1, 'body.legLength': -1 }, { 'body.physique': 1 }, { 'body.slender': 1, 'body.waistSize': -1 }]) {
      const sp = parseGlb(spec()), sk = shapedSkinning(sp.json, sp.bin, { body: setEdits(newEdits(), Object.entries(edits)).body });
      const joints = {};
      for (const [bone, node] of Object.entries(humanBones(sp.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
      const g = makeGarment(body(), mk(id, { swing: 1 }), { on: shapedOutfitBody(body(), { Kof: sk.Kof, joints }) });
      assert.deepEqual(g.rig.bones.map((b) => [b.name, b.parent]), onSpec.rig.bones.map((b) => [b.name, b.parent]), `${id} ${JSON.stringify(edits)}`);
      assert.equal(g.parts[0].count, onSpec.parts[0].count);
      assert.deepEqual(g.parts[0].joints, onSpec.parts[0].joints, 'and the same weights on them');
      assert.deepEqual(g.parts[0].weights, onSpec.parts[0].weights);
    }
  }
});

test('a swinging tail worn: built again from its recipe on reshaped bodies and over clothes, nothing moved at rest', { skip: noSpec }, async () => {
  for (const [under, tail] of [[[], 'cattail'], [[mk('skirt')], 'cattail'], [[mk('tshirt'), mk('jacket')], 'foxtail']]) {
    const made = await outfitItems(spec(), [...under, mk(tail, { swing: 1 })], { meta: META, body: body() });
    for (const edits of under.length === 2 ? [{}, { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 }] : [{}, { 'body.slender': 1, 'body.waistSize': -1 }, { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 }, { 'body.height': -1, 'body.legLength': -1 }]) {
      const label = `${tail} over ${under.length} ${JSON.stringify(edits)}`;
      const b = createBundle({ avatar: spec() });
      const ids = [];
      for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
      if (Object.keys(edits).length) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
      const r = await drawAvatar(b, { spec: spec() });
      assert.ok(ids.every((id) => r.methods[id] === 'recipe'), `${label}: ${ids.map((id) => r.methods[id])}`);
      assert.ok(!(r.fit?.items || []).some((x) => x.recipe?.asMade), `${label}: nothing held as made`);
      const { json, bin } = parseGlb(r.bytes);
      const springs = json.extensions.VRMC_springBone.springs.filter((x) => x.name === 'tail_swing');
      assert.equal(springs.length, 1, label);
      const human = new Map(Object.entries(humanBones(json)).map(([k, v]) => [v, k]));
      assert.equal(rootOf(json, springs[0].joints[0].node, human), 'hips', label);
      const node = json.nodes.find((n) => n.mesh != null && n.skin != null && n.extras?.vrmxaFit?.item === ids.at(-1));
      const skin = json.skins[node.skin], prim = json.meshes[node.mesh].primitives[0], par = parents(json.nodes);
      const P = readAccessor(json, bin, prim.attributes.POSITION), Jn = readAccessor(json, bin, prim.attributes.JOINTS_0), W = readAccessor(json, bin, prim.attributes.WEIGHTS_0);
      const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
      const K = skin.joints.map((n, j) => multiply(worldMatrix(json.nodes, n, par), Array.from(ibm.slice(j * 16, j * 16 + 16))));
      let own = 0, most = 0;
      for (let i = 0; i < P.length / 3; i++) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 4; k++) {
          const w = W[i * 4 + k]; if (!w) continue;
          const m = K[Jn[i * 4 + k]];
          if (/^tail_swing_/.test(json.nodes[skin.joints[Jn[i * 4 + k]]].name || '')) own += w;
          x += w * (m[0] * P[i * 3] + m[4] * P[i * 3 + 1] + m[8] * P[i * 3 + 2] + m[12]); y += w * (m[1] * P[i * 3] + m[5] * P[i * 3 + 1] + m[9] * P[i * 3 + 2] + m[13]); z += w * (m[2] * P[i * 3] + m[6] * P[i * 3 + 1] + m[10] * P[i * 3 + 2] + m[14]);
        }
        most = Math.max(most, Math.hypot(x - P[i * 3], y - P[i * 3 + 1], z - P[i * 3 + 2]));
      }
      assert.ok(own / (P.length / 3) > 0.65, `${label}: the worn tail hangs from its chain: ${(own / (P.length / 3)).toFixed(2)}`);
      assert.ok(most < 1e-4, `${label}: the rest pose leaves the tail where it was built: ${(most * 1000).toFixed(3)} mm`);
    }
  }
});
