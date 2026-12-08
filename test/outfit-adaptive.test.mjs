// Adaptive recipes (FITTING.md §5.8; OUTFIT-PLAN.md slice 8): a worn item that keeps its outfit recipe is built again
// from it on the character's edited body, in place of Spec-fit. It is cut as on Spec, so it keeps the item's vertices,
// triangles, UVs and (on Spec) positions, and is grown and cleared over what it was built over on the edited body, so
// the layers keep clear of each other where Spec-fit lets them cross. Figures are printed as diagnostics.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, wornPieces, mergeWorn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { outfitBody, shapedOutfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { buildOutfit } from '../src/outfit/layers.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { outfitItems, recipeOfItem } from '../src/outfit/item.js';
import { fitWorn, shapedSkinning, specContextFor, specModelFor, makeSurface, nearest } from '../src/fit/index.js';
import { skinCover, skinThrough } from '../src/fit/specFit.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const SPEC = noSpec ? null : specVrm();
let BODY = null;
const body = () => (BODY ??= outfitBody(parseGlb(SPEC)));
const bodyEdits = (e) => setEdits(newEdits(), Object.entries(e)).body;
const THIN = { 'body.slender': 1, 'body.waistSize': -1 };
const surf = (pos, tris) => makeSurface(pos, tris, { cell: 0.02 });
const pct = (x) => `${(x * 100).toFixed(2)} %`;

// the body a recipe is grown on at these edits
function shapedBody(e) {
  const spec = parseGlb(SPEC), sk = shapedSkinning(spec.json, spec.bin, { body: bodyEdits(e) });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(spec.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
}
const skinOf = (b) => surf(b.pos, b.index);
// The inner cloth as the "skin" the outer must stay outside of. The measure reads a vertex's normal as "out", and a
// cloth's own normals tip inward where its surface is jagged (a lathe's top rings, a notch in a waistband): there an
// outer layer a centimetre outside reads as through. So each normal is turned to face away from the body under it.
function clothSkin(g, skin) {
  const S = surf(g.pos, g.tris), n = S.normals;
  for (let i = 0; i < S.verts.length / 3; i++) {
    const h = nearest(skin, [S.verts[i * 3], S.verts[i * 3 + 1], S.verts[i * 3 + 2]], 0.3);
    if (h && h.n[0] * n[i * 3] + h.n[1] * n[i * 3 + 1] + h.n[2] * n[i * 3 + 2] < 0) for (let k = 0; k < 3; k++) n[i * 3 + k] *= -1;
  }
  return S;
}
// the inner cloth through the outer, over what the outer covers of it on Spec
const coverOn = (inner, outer, skin) => skinCover({ skin: clothSkin(inner, skin) }, [surf(outer.pos, outer.tris)]);
const through = (inner, outer, covered, skin) => skinThrough({ skin: clothSkin(inner, skin) }, [surf(outer.pos, outer.tris)], { covered }).share;
const mergedParts = (g) => {
  const pos = [], tris = [];
  let base = 0;
  for (const p of g.parts) { pos.push(...p.position); for (const i of p.index) tris.push(i + base); base += p.count; }
  return { pos: Float32Array.from(pos), tris: Uint32Array.from(tris) };
};

// an outfit's items worn on a new character, merged as the stage shows them
async function wearing(ids) {
  const made = await outfitItems(SPEC, ids.map((id) => newRecipe(id)), { meta: META, body: body() });
  const b = createBundle({ avatar: SPEC });
  const itemIds = [];
  for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); itemIds.push(id); }
  const w = await wornPieces(b);
  const merged = parseGlb(mergeWorn(SPEC, w));
  const items = [];
  for (const x of w.items) items.push({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) });
  return { b, made, ids: itemIds, merged, items };
}
const fit = (o, edits, opts = {}) => fitWorn(o.merged.json, o.merged.bin, o.items, { body: bodyEdits(edits) }, { spec: specContextFor(SPEC), specModel: specModelFor(SPEC), cache: new Map(), ...opts });

test('builder: a garment built on a reshaped body keeps the vertices, triangles, UVs and weights it has on Spec', { skip: noSpec }, () => {
  for (const e of [THIN, { 'body.height': 1 }, { 'body.physique': 1, 'body.bustSize': 1 }]) {
    const on = shapedBody(e);
    for (const id of ['tshirt', 'hoodie', 'pants', 'leggings', 'jacket', 'dress', 'robe']) {
      const a = makeGarment(body(), newRecipe(id)), b = makeGarment(body(), newRecipe(id), { on });
      assert.equal(b.parts.length, a.parts.length, id);
      a.parts.forEach((p, k) => {
        const q = b.parts[k];
        assert.equal(q.count, p.count, `${id} ${p.name}: vertices`);
        assert.deepEqual(q.index, p.index, `${id} ${p.name}: triangles`);
        assert.deepEqual(q.uv, p.uv, `${id} ${p.name}: UVs`);
        // a shell keeps the skin's weights; a lathe's follow the body's knee
        if (p.name === 'shell') assert.deepEqual(q.joints, p.joints, `${id}: joints`);
        assert.ok(!q.position.every((x, i) => x === p.position[i]), `${id} ${p.name}: it moved`);
      });
    }
  }
  // on Spec itself the build is the plain one, bit for bit
  const a = makeGarment(body(), newRecipe('tshirt')), b = makeGarment(body(), newRecipe('tshirt'), { on: body() });
  assert.deepEqual(b.parts[0].position, a.parts[0].position);
});

test('builder: grown on a reshaped body, every layer that is under another on Spec stays under it', { skip: noSpec }, (t) => {
  const shapes = { thin: THIN, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 } };
  const skins = Object.fromEntries(Object.entries(shapes).map(([k, e]) => { const on = shapedBody(e); return [k, { on, skin: skinOf(on) }]; }));
  const spec = skinOf(body());
  for (const ids of [['skirt', 'tshirt', 'robe'], ['shirt', 'pants', 'jacket']]) {
    const recipes = ids.map((id) => newRecipe(id)), base = buildOutfit(body(), recipes).map(mergedParts);
    const grown = Object.fromEntries(Object.entries(skins).map(([k, { on }]) => [k, buildOutfit(body(), recipes, { on }).map(mergedParts)]));
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) {
      if (i === j) continue;
      const covered = coverOn(base[i], base[j], spec), n = covered.reduce((a, x) => a + x, 0);
      if (n < 50) continue;
      assert.equal(through(base[i], base[j], covered, spec), 0, `${ids[i]} under ${ids[j]} on Spec`);
      for (const [k, { skin }] of Object.entries(skins)) {
        const share = through(grown[k][i], grown[k][j], covered, skin);
        t.diagnostic(`${ids[i]} under ${ids[j]} (${n} vertices), ${k}: ${pct(share)}`);
        assert.equal(share, 0, `${ids[i]} under ${ids[j]}, ${k}`);
      }
    }
  }
});

test('fitWorn: on Spec a recipe item is fitted by its recipe and left as it is', { skip: noSpec }, async () => {
  const o = await wearing(['tshirt', 'skirt']);
  const r = fit(o, {});
  assert.deepEqual(r.items.map((x) => x.method), ['recipe', 'recipe']);
  for (const [acc, e] of r.accessors) {
    assert.ok(e.skin, 'it carries the body\'s weights');
    assert.deepEqual(e.pos, readAccessor(o.merged.json, o.merged.bin, acc), 'the positions are the item\'s own');
  }
});

test('fitWorn: at Slender +1, Waist −1 the T-shirt stays under the skirt, where Spec-fit lets it through', { skip: noSpec }, async (t) => {
  const o = await wearing(['tshirt', 'skirt']);
  const r = fit(o, THIN);
  assert.deepEqual(r.items.map((x) => x.method), ['recipe', 'recipe']);
  // the items come in layer order: the skirt (bottoms) under the T-shirt (tops) in rank, the shirt's hem under the
  // skirt's waistband in fact
  const [shirtId, skirtId] = o.ids;
  const of = (res, id) => res.items.find((x) => x.id === id).fitted;
  const r0 = fit(o, {});
  const covered = coverOn(of(r0, shirtId), of(r0, skirtId), skinOf(body()));
  const sf = fit(o, THIN, { specModel: null });
  assert.deepEqual(sf.items.map((x) => x.method), ['spec-fit', 'spec-fit']);
  const thin = skinOf(shapedBody(THIN));
  const byRecipe = through(of(r, shirtId), of(r, skirtId), covered, thin), bySpecFit = through(of(sf, shirtId), of(sf, skirtId), covered, thin);
  t.diagnostic(`shirt through skirt (${covered.reduce((a, x) => a + x, 0)} shirt vertices under it on Spec): by recipe ${pct(byRecipe)}, by Spec-fit ${pct(bySpecFit)}; ${r.items.map((x) => `${x.recipe.ms} ms`).join(', ')}; measured: ${r.target ? 'yes' : 'no'}`);
  assert.equal(byRecipe, 0);
  assert.ok(bySpecFit > byRecipe, 'Spec-fit crossed there when this was written');
  assert.equal(r.target, null, 'no Spec-fitted item: the body is not measured');
});

test('fitWorn: the positions go back into Spec\'s bind space through the weights written with them', { skip: noSpec }, async () => {
  const o = await wearing(['hoodie']);
  const r = fit(o, { 'body.physique': 1, 'body.height': -1 });
  const sk = r.skinning;
  const rec = r.items[0];
  let worst = 0, o3 = 0;
  for (const e of r.accessors.values()) {
    for (let i = 0; i < e.pos.length / 3; i++) {
      const M = new Array(16).fill(0);
      let ws = 0;
      for (let k = 0; k < 4; k++) { const w = e.skin.weights[i * 4 + k]; if (!(w > 1e-6)) continue; const K = sk.Kof(e.skin.nodes[i * 4 + k]); for (let c = 0; c < 16; c++) M[c] += w * K[c]; ws += w; }
      for (let c = 0; c < 16; c++) M[c] /= ws;
      const [x, y, z] = [e.pos[i * 3], e.pos[i * 3 + 1], e.pos[i * 3 + 2]];
      const p = [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(p[c] - rec.fitted.pos[o3 + i * 3 + c]));
    }
    o3 += e.pos.length;
  }
  assert.ok(worst < 1e-5, `skinned back, the rebuilt cloth is off by ${worst} m`);
});

test('fitWorn: a lined robe\'s lining takes the cloth\'s place with its normals turned', { skip: noSpec }, async () => {
  const o = await wearing(['robe']);
  const r = fit(o, THIN);
  assert.equal(r.items[0].method, 'recipe');
  const entries = [...r.accessors.values()];
  assert.equal(entries.length, 4, 'shell, its lining, skirt, its lining');
  for (const [a, b] of [[entries[0], entries[1]], [entries[2], entries[3]]]) {
    assert.deepEqual(a.pos, b.pos);
    let dot = 0;
    for (let i = 0; i < a.normals.length; i++) dot += a.normals[i] * b.normals[i];
    assert.ok(dot < -0.9 * (a.normals.length / 3), 'the lining faces in');
  }
});

test('fitWorn: an item made by another builder, or whose model is not what its recipe builds, takes Spec-fit', { skip: noSpec }, async () => {
  const o = await wearing(['tshirt']);
  o.items[0].recipe = { ...o.items[0].recipe, builder: 1 };
  let r = fit(o, THIN);
  assert.equal(r.items[0].method, 'spec-fit');
  assert.match(r.items[0].recipeRefused, /builder 1/);
  o.items[0].recipe = { ...o.items[0].recipe, builder: 2, recipe: { ...o.items[0].recipe.recipe, values: { ...o.items[0].recipe.recipe.values, length: 0.4 } } };
  r = fit(o, THIN);
  assert.equal(r.items[0].method, 'spec-fit');
  assert.match(r.items[0].recipeRefused, /not what its recipe builds/);
  // without Spec's glTF there is no recipe fit, as before
  o.items[0].recipe = (await wearing(['tshirt'])).items[0].recipe;
  r = fit(o, THIN, { specModel: null });
  assert.equal(r.items[0].method, 'spec-fit');
  assert.equal(r.items[0].recipeRefused, undefined);
});

test('drawAvatar: a recipe item in avatar.vrm is built again on the edited body', { skip: noSpec }, async (t) => {
  const o = await wearing(['tshirt', 'skirt']);
  o.b.docs.edits = setEdits(newEdits(), Object.entries(THIN));
  const t0 = performance.now();
  const r = await drawAvatar(o.b, { spec: SPEC });
  t.diagnostic(`avatar.vrm in ${Math.round(performance.now() - t0)} ms`);
  for (const id of o.ids) assert.equal(r.methods[id], 'recipe');
});
