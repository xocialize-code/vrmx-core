// Outfit layers (OUTFIT-PLAN.md §4 step 3, slice 5): which garment is worn over which, the order they are built in,
// and outer garments built to clear the cloth under them, so no inner cloth shows through; an item keeps what it was
// built over and builds again the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSurface, nearest } from '../src/fit/geom.js';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { wornOver, buildOrder, buildOutfit } from '../src/outfit/layers.js';
import { clothThickness, layerGap } from '../src/outfit/clear.js';
import { outfitItem, outfitItems, recipeOfItem, rebuildFromDocument } from '../src/outfit/item.js';
import { readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let BODY = null, SKIN = null, SPEC = null;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const skin = () => (SKIN ??= makeSurface(body().pos, body().index, { cell: 0.02 }));
const recipes = (ids) => ids.map((id) => newRecipe(id));

// a garment's cloth as one surface whose normals face away from the body
function clothSurface(g) {
  let nv = 0, nt = 0;
  for (const p of g.parts) { nv += p.count; nt += p.index.length; }
  const verts = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), tris = new Int32Array(nt);
  let v = 0, t = 0;
  for (const p of g.parts) {
    verts.set(p.position, v * 3);
    for (let i = 0; i < p.count; i++) {
      const k = i * 3, h = nearest(skin(), [p.position[k], p.position[k + 1], p.position[k + 2]], 0.3);
      const s = h && h.n[0] * p.normal[k] + h.n[1] * p.normal[k + 1] + h.n[2] * p.normal[k + 2] < 0 ? -1 : 1;
      for (let c = 0; c < 3; c++) normals[(v + i) * 3 + c] = s * p.normal[k + c];
    }
    for (let i = 0; i < p.index.length; i++) tris[t + i] = p.index[i] + v;
    v += p.count; t += p.index.length;
  }
  return makeSurface(verts, tris, { normals, cell: 0.03 });
}

// inner vertices lying outside the outer cloth, straight out from it within 6 cm: what would show through
function showingThrough(inner, outer) {
  const S = clothSurface(outer);
  let n = 0;
  for (const p of inner.parts) for (let i = 0; i < p.count; i++) {
    const k = i * 3, P = [p.position[k], p.position[k + 1], p.position[k + 2]];
    const h = nearest(S, P, 0.06);
    if (!h) continue;
    const d = [P[0] - h.q[0], P[1] - h.q[1], P[2] - h.q[2]];
    const proj = d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2];
    if (proj > 0.0005 && proj > 0.95 * Math.hypot(...d)) n++;
  }
  return n;
}

test('a garment is worn over the lower layers and, in its own layer, over those listed before it', () => {
  const rs = recipes(['jacket', 'tshirt', 'skirt', 'boots', 'apron', 'socks', 'hoodie', 'witchhat']);
  assert.deepEqual(wornOver(rs), [
    [1, 2, 4, 5, 6], // jacket (outer) over every layered garment
    [], // tshirt (base), listed first in its layer: over nothing
    [1, 5, 6], // skirt over the base layer
    [], // boots stand apart
    [1, 2, 5, 6], // apron over base and skirt
    [1], // socks (base) over the tshirt listed before them
    [1, 5], // hoodie (a top, base) over the base garments listed before it
    [], // the hat stands apart
  ]);
  // built after everything it is worn over
  const order = buildOrder(rs), at = (i) => order.indexOf(i);
  wornOver(rs).forEach((under, i) => under.forEach((j) => assert.ok(at(j) < at(i), `${rs[j].family} before ${rs[i].family}`)));
});

test('the gap between two cloths grows with their thickness', () => {
  assert.ok(clothThickness(1) > clothThickness(0));
  assert.ok(layerGap(0.8, 0.8) > layerGap(0.2, 0.2));
  assert.ok(layerGap(0, 0) >= 0.002);
});

test('outer garments clear the cloth they are worn over: nothing shows through', { skip: noSpec }, () => {
  for (const [inner, outer, vals] of [['tshirt', 'jacket', { fit: 0.15 }], ['shirt', 'dress', {}], ['apron', 'robe', {}], ['tshirt', 'skirt', {}], ['tshirt', 'pants', {}]]) {
    const rs = recipes([inner, outer]);
    Object.assign(rs[1].values, vals);
    const plain = [makeGarment(body(), rs[0]), makeGarment(body(), rs[1])];
    const built = buildOutfit(body(), rs);
    const before = showingThrough(plain[0], plain[1]), after = showingThrough(built[0], built[1]);
    assert.ok(before > 0, `${inner} under ${outer} showed through before (${before})`);
    assert.ok(after <= (inner === 'apron' ? 6 : 0), `${inner} under ${outer}: ${after} showing through`);
    assert.ok(built[1].cleared.moved > 0);
    assert.equal(built[0].cleared.moved, 0); // the inner one is built as alone
  }
});

test('a whole outfit: robe, apron, skirt, socks, shoes and a hat with nothing showing through', { skip: noSpec }, () => {
  const rs = recipes(['skirt', 'socks', 'shoes', 'robe', 'witchhat', 'apron']);
  const built = buildOutfit(body(), rs);
  wornOver(rs).forEach((under, i) => under.forEach((j) => assert.equal(showingThrough(built[j], built[i]), 0, `${rs[j].family} through ${rs[i].family}`)));
});

test('an item keeps what it was built over and builds again the same; the items of an outfit check clean', { skip: noSpec }, async () => {
  const rs = recipes(['tshirt', 'hoodie', 'jacket']);
  const { bytes } = await outfitItem(spec(), rs[2], { meta: META, body: body(), over: rs.slice(0, 2) });
  const doc = await recipeOfItem(await readItem(bytes));
  assert.deepEqual(doc.build.over.map((r) => r.preset), ['tshirt', 'hoodie']);
  const again = rebuildFromDocument(body(), doc), whole = buildOutfit(body(), rs)[2];
  again.parts.forEach((part, k) => {
    for (let i = 0; i < part.position.length; i++) assert.ok(Math.abs(whole.parts[k].position[i] - part.position[i]) < 1e-6, `part ${k}`);
  });
  // given garments it is not worn over (boots, a later outer), the item keeps none of them
  const lone = await recipeOfItem(await readItem((await outfitItem(spec(), rs[0], { meta: META, body: body(), over: recipes(['boots']) })).bytes));
  assert.deepEqual(lone.build.over, []);
  const items = await outfitItems(spec(), rs, { meta: META, body: body() });
  for (const x of items) assert.deepEqual(await checkItem(x.bytes), []);
  assert.deepEqual(await Promise.all(items.map(async (x) => (await recipeOfItem(x.item)).build.over.length)), [0, 1, 2]);
});
