// Outfit builders (OUTFIT-PLAN.md §4 step 3, slice 2): the body read from Spec, the shell and lathe garments
// checked against the first clothing generator's (test/data/outfit-build-parity.json keeps a sample of a full
// comparison, made once against a dump of its meshes), our weights, and our own pointed hat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseGlb } from '../src/glb.js';
import { outfitBody, regionWeight, BODY_REGIONS } from '../src/outfit/body.js';
import { makeGarment, buildValues } from '../src/outfit/build.js';
import { fromLegacy, newRecipe } from '../src/outfit/recipe.js';
import { PRESETS } from '../src/outfit/presets.js';
import { SPEC_LANDMARKS, hemHeight } from '../src/outfit/levels.js';
import { specVrm, noSpec } from './helpers.mjs';

const PARITY = JSON.parse(readFileSync(new URL('./data/outfit-build-parity.json', import.meta.url)));
const hash = (a) => createHash('sha256').update(Buffer.from(Uint32Array.from(a).buffer)).digest('hex').slice(0, 16);
let BODY = null;
const body = () => (BODY ??= outfitBody(specVrm()));

test('the outfit body read from Spec: its skin, welds, regions, joints and head', { skip: noSpec }, () => {
  const b = body();
  assert.equal(b.count, 6578);
  assert.equal(b.index.length % 3, 0);
  assert.equal(b.meshWorld, null);
  // where the body is: its node draws its mesh, whose primitive has the body's vertex count
  const { json } = parseGlb(specVrm());
  assert.equal(json.nodes[b.node].mesh, b.mesh);
  assert.equal(json.accessors[json.meshes[b.mesh].primitives[b.primitive].attributes.POSITION].count, b.count);
  // every vertex's weights sum to 1 and its regions with them
  for (let i = 0; i < b.count; i++) {
    const s = b.skin[i].reduce((t, x) => t + x[1], 0);
    assert.ok(Math.abs(s - 1) < 1e-5, `vertex ${i} weights ${s}`);
    let r = 0;
    for (const name of BODY_REGIONS) r += regionWeight(b, i, name);
    assert.ok(Math.abs(r - 1) < 1e-5);
  }
  assert.ok(b.weldCount < b.count && b.weldCount > b.count * 0.8);
  for (const k of ['hips', 'head', 'leftEye', 'leftUpperLeg', 'leftHand']) assert.ok(b.joints[k], k);
  assert.ok(Math.abs(b.joints.leftUpperLeg[1] - 0.053 - SPEC_LANDMARKS.crotchY) < 1e-4);
  // the head points: the body's head vertices and every other vertex of the face's eight primitives
  assert.equal(b.headPoints.length / 3, 19398);
  assert.ok(b.headBox[0][1] > 1.2 && b.headBox[1][1] < 1.75);
});

test('the outfit body matches the first generator\'s reading of Spec (a three.js reading)', { skip: noSpec }, () => {
  const b = body(), want = PARITY.body;
  assert.equal(b.count, want.count);
  assert.equal(b.weldCount, want.weldCount);
  assert.equal(hash(b.index), want.index);
  assert.equal(hash(b.weldOf), want.weldOf);
  assert.equal(b.headPoints.length / 3, want.headPoints);
  for (let k = 0; k < 2; k++) for (let a = 0; a < 3; a++) assert.ok(Math.abs(b.headBox[k][a] - want.headBox[k][a]) < 1e-6, 'head box');
  for (const [bone, p] of Object.entries(want.joints)) for (let a = 0; a < 3; a++) assert.ok(Math.abs(b.joints[bone][a] - p[a]) < 1e-6, bone);
  for (const s of want.samples) {
    const i = s.i;
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(b.pos[i * 3 + a] - s.p[a]) < 1e-6, `vertex ${i}`);
    for (let a = 0; a < 2; a++) assert.ok(Math.abs(b.uv[i * 2 + a] - s.uv[a]) < 1e-6, `uv ${i}`);
    assert.equal(b.weldOf[i], s.weld);
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(b.weldNormal[s.weld * 3 + a] - s.n[a]) < 1e-6, `normal ${i}`);
    for (let a = 0; a < BODY_REGIONS.length; a++) assert.ok(Math.abs(b.regionW[i * BODY_REGIONS.length + a] - s.r[a]) < 1e-6, `regions ${i}`);
    assert.equal(b.skin[i].length, s.skin.length);
    b.skin[i].forEach(([j, w], k) => { assert.equal(j, s.skin[k][0]); assert.ok(Math.abs(w - s.skin[k][1]) < 1e-6); });
  }
});

test('every garment matches the first generator\'s mesh: counts, triangles, bounds, sampled vertices, covered skin', { skip: noSpec }, () => {
  const b = body();
  let parts = 0;
  for (const g of PARITY.garments) {
    const recipe = fromLegacy(g.shape);
    const built = makeGarment(b, recipe, { under: g.shape._under ?? 0 });
    assert.equal(built.parts.length, g.parts.length, g.name);
    g.parts.forEach((want, k) => {
      const got = built.parts[k], at = `${g.name} part ${k}`;
      assert.equal(got.count, want.count, at);
      assert.equal(got.index.length / 3, want.triangles, at);
      assert.equal(hash(got.index), want.index, `${at} triangles`);
      for (let a = 0; a < 3; a++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = a; i < got.position.length; i += 3) { lo = Math.min(lo, got.position[i]); hi = Math.max(hi, got.position[i]); }
        assert.ok(Math.abs(lo - want.bounds[0][a]) < 1e-6 && Math.abs(hi - want.bounds[1][a]) < 1e-6, `${at} bounds`);
      }
      for (const s of want.samples) {
        const i = s.i;
        for (let c = 0; c < 3; c++) assert.ok(Math.abs(got.position[i * 3 + c] - s.p[c]) < 1e-6, `${at} vertex ${i}`);
        for (let c = 0; c < 2; c++) assert.ok(Math.abs(got.uv[i * 2 + c] - s.uv[c]) < 1e-6, `${at} uv ${i}`);
        assert.ok(Math.abs(got.trim[i] - s.trim) < 1e-6, `${at} trim ${i}`);
        for (let c = 0; c < 4; c++) {
          assert.equal(got.joints[i * 4 + c], s.j[c], `${at} joint ${i}`);
          assert.ok(Math.abs(got.weights[i * 4 + c] - s.w[c]) < 1e-6, `${at} weight ${i}`);
        }
      }
      parts++;
    });
    if (g.covered) {
      assert.equal(built.covered.reduce((t, x) => t + x, 0), g.covered.count, `${g.name} covered`);
      assert.equal(hash(built.covered), g.covered.hash, `${g.name} covered`);
    }
  }
  assert.ok(parts >= 90, `${parts} parts`);
});

test('our weights sum to 1, so a lathe hem is skinned where it was built: at the recipe\'s hem height', { skip: noSpec }, () => {
  const b = body();
  for (const [id, p] of Object.entries(PRESETS)) {
    const r = newRecipe(p.family, { style: p.style, values: p.values });
    const built = makeGarment(b, r);
    for (const part of built.parts) {
      for (let i = 0; i < part.count; i++) {
        const s = part.weights[i * 4] + part.weights[i * 4 + 1] + part.weights[i * 4 + 2] + part.weights[i * 4 + 3];
        assert.ok(Math.abs(s - 1) < 1e-5, `${id} ${part.name} vertex ${i}: ${s}`);
      }
    }
  }
  for (const length of [0.3, 0.6, 0.9]) {
    for (const family of ['skirt', 'dress']) {
      const r = newRecipe(family, { values: { length } });
      const built = makeGarment(b, r);
      const skirt = built.parts.find((p) => p.name === 'skirt');
      let low = Infinity;
      for (let i = 1; i < skirt.position.length; i += 3) low = Math.min(low, skirt.position[i]);
      assert.ok(Math.abs(low - hemHeight(r, built.landmarks)) < 1e-6, `${family} ${length}`);
    }
  }
});

test('our pointed hat: a brim of the length\'s width, a crown of the fit\'s height, on the head', { skip: noSpec }, () => {
  const b = body();
  for (const [length, fit] of [[0, 0], [0.25, 0.85], [1, 1]]) {
    const r = newRecipe('headwear', { style: 'witchHat', values: { length, fit } });
    const [hat] = makeGarment(b, r).parts;
    assert.equal(hat.name, 'hat');
    const v = buildValues(r);
    const cx = (b.headBox[0][0] + b.headBox[1][0]) / 2, cz = (b.headBox[0][2] + b.headBox[1][2]) / 2;
    let reach = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < hat.position.length; i += 3) {
      const [x, y, z] = [hat.position[i], hat.position[i + 1], hat.position[i + 2]];
      assert.ok(Number.isFinite(x + y + z));
      reach = Math.max(reach, Math.hypot(x - cx, z - cz)); lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    const brim = 0.2 + v.length * 0.2, crown = 0.3 + v.fit * 0.16;
    assert.ok(reach > brim + 0.05 && reach < brim + 0.15, `brim ${reach}`); // the band's radius plus the brim
    assert.ok(Math.abs(hi - (b.joints.leftEye[1] + 0.06 + crown)) < 1e-6, `crown ${hi}`);
    assert.ok(lo > b.joints.leftEye[1], 'above the eyes');
    for (let i = 0; i < hat.count; i++) { assert.equal(hat.joints[i * 4], b.boneIndexOfHuman.head); assert.equal(hat.weights[i * 4], 1); }
    // its normals face up on the brim and away from each ring's centre on the crown (rings of 65 vertices, the
    // first and last at the same place; the crown leans back, so each ring has its own centre)
    let out = 0;
    for (let row = 0; row < hat.count / 65; row++) {
      let x0 = 0, z0 = 0;
      for (let a = 0; a < 64; a++) { x0 += hat.position[(row * 65 + a) * 3] / 64; z0 += hat.position[(row * 65 + a) * 3 + 2] / 64; }
      for (let a = 0; a < 65; a++) {
        const i = (row * 65 + a) * 3;
        if ((hat.position[i] - x0) * hat.normal[i] + (hat.position[i + 2] - z0) * hat.normal[i + 2] >= 0 || hat.normal[i + 1] > 0.5) out++;
      }
    }
    assert.ok(out / hat.count > 0.97, `${out} of ${hat.count} outward`);
  }
});
