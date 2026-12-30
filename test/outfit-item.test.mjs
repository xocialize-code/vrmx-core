// Outfit items (OUTFIT-PLAN.md §4 step 3, slice 3): every preset written as a .vrmxw that checks clean, whose
// model, skinned by its own skeleton, is the garment as built; the recipe kept in it builds the same garment again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGlb, readAccessor } from '../src/glb.js';
import { multiply, parents, worldMatrix, localMatrix } from '../src/math.js';
import { readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment, OUTFIT_BUILDER_VERSION } from '../src/outfit/build.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { PRESETS } from '../src/outfit/presets.js';
import { ITEM_TYPE_OF, itemTypeOf } from '../src/outfit/families.js';
import { outfitItem, outfitItems, recipeOfItem, underOf, lookColours, liningColours, hasLining, OUTFIT_EXTENSION, BAKED_SHADE } from '../src/outfit/item.js';
import { needsBake, partLooks, bakePart, encodePng } from '../src/outfit/bake.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC = null, BODY = null;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));

// the model's vertices where its own skeleton puts them at rest (a worn mesh skinned, a pinned one placed)
function restPositions(glb) {
  const { json, bin } = parseGlb(glb);
  const par = parents(json.nodes);
  const out = [];
  json.nodes.forEach((n, ni) => {
    if (n.mesh == null) return;
    const W = worldMatrix(json.nodes, ni, par);
    const skin = n.skin != null ? json.skins[n.skin] : null;
    const mats = skin ? (() => {
      const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
      return skin.joints.map((j, k) => multiply(worldMatrix(json.nodes, j, par), Array.from(ibm.subarray(k * 16, k * 16 + 16))));
    })() : null;
    for (const p of json.meshes[n.mesh].primitives) {
      const P = readAccessor(json, bin, p.attributes.POSITION);
      const J = skin ? readAccessor(json, bin, p.attributes.JOINTS_0) : null, Wt = skin ? readAccessor(json, bin, p.attributes.WEIGHTS_0) : null;
      const pos = new Float64Array(P.length);
      for (let i = 0; i < P.length / 3; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        const ms = skin ? [0, 1, 2, 3].filter((k) => Wt[i * 4 + k] > 0).map((k) => [mats[J[i * 4 + k]], Wt[i * 4 + k]]) : [[W, 1]];
        for (const [m, w] of ms) {
          pos[i * 3] += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
          pos[i * 3 + 1] += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
          pos[i * 3 + 2] += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
        }
      }
      out.push({ pos, raw: P, joints: J, weights: Wt, skin, json });
    }
  });
  return out;
}

test('every preset is an item that checks clean, with a model that is the garment as built', { skip: noSpec }, async () => {
  for (const [id, p] of Object.entries(PRESETS)) {
    const recipe = newRecipe(id);
    const { bytes, item, built } = await outfitItem(spec(), recipe, { meta: META, body: body() });
    assert.deepEqual(await checkItem(bytes), [], id);
    const m = item.manifest;
    // (its family's type, or its style's own: the leggings style is legwear, VRMX-W §6, W44)
    assert.equal(m.type, itemTypeOf(p.family, p.style, recipe.values).type, id);
    // (underwear's and swimwear's tops are innerTop and a suit innerSuit, W51; a tail that swings is worn, W42)
    const own = { leggings: 'legwear', bra: 'innerTop', sporttop: 'innerTop', bandeau: 'innerTop', swimsuit: 'innerSuit', cattail: 'bodyAccessory', foxtail: 'bodyAccessory' };
    assert.equal(m.type, own[id] || ITEM_TYPE_OF[p.family].type, id);
    assert.equal(m.kind, ITEM_TYPE_OF[p.family].kind === 'pin' && !recipe.values.swing ? 'pin' : 'worn', id);
    assert.deepEqual(Object.keys(ITEM_TYPE_OF).filter((f) => ITEM_TYPE_OF[f].kind === 'pin'), ['headwear', 'eyewear', 'tail']);
    if (m.kind === 'pin') assert.equal(m.attach.bone, p.family === 'tail' ? 'hips' : 'head');
    const glb = item.entries.get('model.glb');
    const { json } = parseGlb(glb);
    // (a robe swings: its cloth hangs from chains of its own bones)
    assert.ok(json.nodes.length < (recipe.values.swing ? 240 : 50) && bytes.length < 400 * 1024, `${id}: ${json.nodes.length} nodes, ${bytes.length} bytes`);
    const c = lookColours(recipe);
    // a lined garment: each part's cloth one-sided, then its lining, the same vertices facing in, in the lining colour
    const lined = hasLining(recipe.look), stride = lined ? 2 : 1;
    const cloth = json.meshes[0].primitives.filter((_, i) => i % stride === 0);
    assert.equal(json.meshes[0].primitives.length, built.parts.length * stride, id);
    if (lined) {
      const lc = liningColours(recipe);
      json.meshes[0].primitives.forEach((prim, i) => {
        const mat = json.materials[prim.material];
        assert.equal(mat.doubleSided, false, id);
        if (i % 2 === 0) return;
        assert.deepEqual(mat.pbrMetallicRoughness.baseColorFactor, [...lc.base, 1], id);
        const outer = json.meshes[0].primitives[i - 1];
        const bin = parseGlb(glb).bin, read = (a) => readAccessor(json, bin, a);
        assert.deepEqual(read(prim.attributes.POSITION), read(outer.attributes.POSITION), id);
        const n = read(prim.attributes.NORMAL), on = read(outer.attributes.NORMAL);
        for (let k = 0; k < n.length; k += 97) assert.equal(n[k], -on[k], id);
        const li = read(prim.indices), oi = read(outer.indices);
        assert.deepEqual([li[0], li[1], li[2]], [oi[0], oi[2], oi[1]], id);
      });
    } else {
      assert.ok(json.materials.every((m) => m.doubleSided), id);
    }
    // (each part by its own look, as the item is made: glasses with lenses are painted whatever the trim's width)
    const looks = partLooks(recipe.look, built.parts);
    if (!looks.some((l) => needsBake(l))) {
      // a flat look: one material in lookColours' colours (what a designer's preview draws with), no texture
      const mat = json.materials[cloth[0].material];
      assert.ok(!(json.images || []).length && json.materials.length === 1 + (lined ? 1 : 0), id);
      assert.deepEqual(mat.pbrMetallicRoughness.baseColorFactor, [...c.base, 1], id);
      assert.deepEqual([mat.extensions.VRMC_materials_mtoon.shadeColorFactor, mat.extensions.VRMC_materials_mtoon.shadingToonyFactor], [c.shade, c.toony], id);
    } else {
      // a baked look: each part its own material and texture, the texture as base colour and shade multiply, and
      // the PNG in the item is the bake's, byte for byte
      const glbBin = parseGlb(glb).bin;
      assert.equal(json.materials.length, built.parts.length + (lined ? 1 : 0), id);
      assert.equal(json.images.length, built.parts.length, id);
      cloth.forEach((prim, k) => {
        const mat = json.materials[prim.material], mt = mat.extensions.VRMC_materials_mtoon;
        const ti = mat.pbrMetallicRoughness.baseColorTexture.index;
        assert.equal(mt.shadeMultiplyTexture.index, ti, id);
        assert.deepEqual([mat.pbrMetallicRoughness.baseColorFactor, mt.shadeColorFactor, mt.shadingToonyFactor], [[1, 1, 1, 1], [...BAKED_SHADE], c.toony], id);
        const img = json.images[json.textures[ti].source], bv = json.bufferViews[img.bufferView];
        const b = bakePart(built.parts[k], looks[k]);
        assert.deepEqual(glbBin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength), encodePng(b.width, b.height, b.rgb), `${id} part ${k}`);
      });
    }
    const prims = restPositions(glb).filter((_, i) => i % stride === 0);
    assert.equal(prims.length, built.parts.length, id);
    const humanNodes = new Set(Object.values(m.rig.humanBones));
    prims.forEach((q, k) => {
      const want = built.parts[k].position;
      assert.equal(q.pos.length, want.length, `${id} part ${k}`);
      let worst = 0;
      for (let i = 0; i < want.length; i++) worst = Math.max(worst, Math.abs(q.pos[i] - want[i]));
      assert.ok(worst < 1e-5, `${id} part ${k}: ${worst} m`);
      if (q.skin) {
        for (let i = 0; i < q.weights.length; i += 4) {
          const s = q.weights[i] + q.weights[i + 1] + q.weights[i + 2] + q.weights[i + 3];
          assert.ok(Math.abs(s - 1) < 1e-5, `${id} weights ${s}`);
          for (let c = 0; c < 4; c++) if (q.weights[i + c] > 0) assert.ok(humanNodes.has(q.skin.joints[q.joints[i + c]]) || (recipe.values.swing > 0 && /_(swing|lift)_/.test(json.nodes[q.skin.joints[q.joints[i + c]]].name)), `${id}: a joint that is not humanoid`);
        }
      }
    });
    if (m.type === 'shoes') {
      let low = Infinity;
      for (const part of built.parts) for (let i = 1; i < part.position.length; i += 3) low = Math.min(low, part.position[i]);
      assert.ok(m.fit.lift > 0.02 && Math.abs(m.fit.lift + low) < 1e-4, `${id} lift ${m.fit.lift}`);
    }
  }
});

test('the recipe kept in an item builds the same garment again', { skip: noSpec }, async () => {
  for (const id of ['shirt', 'robe', 'skirt', 'boots', 'witchhat']) {
    const recipe = newRecipe(id, { values: { length: 0.7 } });
    const { bytes } = await outfitItem(spec(), recipe, { meta: META, body: body(), under: id === 'robe' ? 0.4 : 0 });
    const item = await readItem(bytes);
    const doc = await recipeOfItem(item);
    assert.equal(item.manifest.extensions[OUTFIT_EXTENSION].builder, OUTFIT_BUILDER_VERSION);
    assert.deepEqual(doc.recipe, recipe);
    assert.equal(doc.build.under, id === 'robe' ? 0.4 : 0);
    for (const k of ['length', 'sleeve', 'fit', 'flare', 'thickness', 'ruffle']) assert.ok(k in doc.build.values, k);
    const again = makeGarment(body(), doc.recipe, { under: doc.build.under });
    const stride = hasLining(recipe.look) ? 2 : 1; // a lining primitive follows each part's cloth
    const prims = restPositions(item.entries.get('model.glb')).filter((_, i) => i % stride === 0);
    again.parts.forEach((part, k) => {
      for (let i = 0; i < part.position.length; i++) assert.ok(Math.abs(prims[k].raw[i] - part.position[i]) < 1e-6, `${id} part ${k}`);
    });
  }
});

test('an outfit: aprons and robes clear the widest skirt under them; an apron is a body accessory', { skip: noSpec }, async () => {
  const recipes = [newRecipe('dress', { values: { flare: 0.7 } }), newRecipe('skirt', { values: { flare: 0.3 } }), newRecipe('apron'), newRecipe('robe'), newRecipe('boots')];
  assert.deepEqual(underOf(recipes), [0, 0, 0.7, 0.7, 0]);
  assert.deepEqual(underOf([newRecipe('robe')]), [0]);
  const items = await outfitItems(spec(), recipes, { meta: META, body: body() });
  assert.equal(items[2].item.manifest.type, 'bodyAccessory');
  assert.equal(items.length, 5);
  assert.deepEqual(await Promise.all(items.map(async (x) => (await recipeOfItem(x.item)).build.under)), [0, 0, 0.7, 0.7, 0]);
  for (const x of items) assert.deepEqual(await checkItem(x.bytes), []);
  assert.deepEqual(items.map((x) => x.item.manifest.name), ['Dress', 'Skirt', 'Apron', 'Robe', 'Boots']);
});

// world matrices of every node with some humanoid bones turned (each by a quaternion in its own frame)
const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const axisAngle = (axis, deg) => { const h = (deg * Math.PI) / 360, s = Math.sin(h); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
const POSE = { spine: axisAngle([0, 1, 0], 20), leftUpperArm: axisAngle([0, 0, 1], -50), rightLowerArm: axisAngle([0, 1, 0], 40), leftUpperLeg: axisAngle([1, 0, 0], -35), rightLowerLeg: axisAngle([1, 0, 0], 50), head: axisAngle([1, 0, 0], 25), leftHand: axisAngle([0, 0, 1], 30) };
function posedWorlds(json, boneOfNode) {
  const nodes = json.nodes.map((n, i) => {
    const b = boneOfNode.get(i);
    if (!b || !POSE[b]) return n;
    const m = localMatrix(n); // fold a matrix node into TRS-free form: turn after its own local transform
    const r = POSE[b], R = localMatrix({ rotation: r });
    return { matrix: multiply(m, R), children: n.children };
  });
  const par = parents(nodes);
  return nodes.map((_, i) => worldMatrix(nodes, i, par));
}
function skinned(P, J, Wt, mats) {
  const out = new Float64Array(P.length);
  for (let i = 0; i < P.length / 3; i++) for (let k = 0; k < 4; k++) {
    const w = Wt[i * 4 + k]; if (!(w > 0)) continue;
    const m = mats[J[i * 4 + k]], x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    out[i * 3] += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); out[i * 3 + 1] += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); out[i * 3 + 2] += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
  }
  return out;
}

test('posed, an item bends as the garment does on Spec\'s own skin: its joints are the right bones', { skip: noSpec }, async () => {
  const s = parseGlb(spec()), b = body();
  const specBone = new Map(Object.entries(s.json.extensions.VRMC_vrm.humanoid.humanBones).map(([k, v]) => [v.node, k]));
  const specW = posedWorlds(s.json, specBone);
  const sk = s.json.skins[b.skinIndex], sIbm = readAccessor(s.json, s.bin, sk.inverseBindMatrices);
  const bodyMats = sk.joints.map((j, k) => multiply(specW[j], Array.from(sIbm.subarray(k * 16, k * 16 + 16))));
  for (const id of ['longsleeve', 'gloves', 'dress', 'pants', 'boots', 'beanie']) {
    const { item, built } = await outfitItem(spec(), newRecipe(id), { meta: META, body: b });
    const { json, bin } = parseGlb(item.entries.get('model.glb'));
    const boneOf = new Map(Object.entries(item.manifest.rig.humanBones).map(([k, v]) => [v, k]));
    const W = posedWorlds(json, boneOf);
    const meshNode = json.nodes.findIndex((n) => n.mesh != null);
    const n = json.nodes[meshNode];
    json.meshes[n.mesh].primitives.forEach((p, k) => {
      const P = readAccessor(json, bin, p.attributes.POSITION);
      let got;
      if (n.skin != null) {
        const skin = json.skins[n.skin], ibm = readAccessor(json, bin, skin.inverseBindMatrices);
        got = skinned(P, readAccessor(json, bin, p.attributes.JOINTS_0), readAccessor(json, bin, p.attributes.WEIGHTS_0), skin.joints.map((j, q) => multiply(W[j], Array.from(ibm.subarray(q * 16, q * 16 + 16)))));
      } else {
        got = skinned(P, new Uint16Array(P.length / 3 * 4), Float32Array.from({ length: P.length / 3 * 4 }, (_, i) => (i % 4 ? 0 : 1)), [W[meshNode]]);
      }
      const part = built.parts[k];
      const want = skinned(part.position, part.joints, part.weights, bodyMats);
      let worst = 0, moved = 0;
      for (let i = 0; i < want.length; i++) { worst = Math.max(worst, Math.abs(got[i] - want[i])); moved = Math.max(moved, Math.abs(want[i] - part.position[i])); }
      assert.ok(moved > 0.01, `${id}: the pose moves it (${moved})`);
      assert.ok(worst < 1e-5, `${id} part ${k}: ${worst} m from the garment on Spec`);
    });
  }
});
