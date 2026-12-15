// A placement kept in an outfit recipe (VRMX-W W48, FITTING.md §5.8; vrmx-studio Docs/plans/CLOTHING-NEXT.md): the
// Avatar Editor's Move, Turn, Size and Shape on a garment made from a recipe are kept as `recipe.place` and made again
// each time it is built, after it is cut and grown and before its own clearing, so it is still built again for every
// body. A recipe without it builds what it built before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newRecipe, outfitBody, makeGarment, buildOutfit, checkRecipe, outfitItem, outfitItems, placedItem, remadeOver, recipeOfItem,
  addChange, placeList, applyPlace, isPlacedPair, PLACE_MOST,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { createBundle } from '../src/vrmxa.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { setEdits, newEdits } from '../src/edit/index.js';
import { makeSurface, nearest } from '../src/fit/geom.js';
import { specVrm } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let B = null;
const body = () => (B ||= outfitBody(parseGlb(specVrm())));
const placed = (id, place, values = {}) => { const r = newRecipe(id); Object.assign(r.values, values); if (place) r.place = place; return r; };
const allPos = (g) => g.parts.flatMap((p) => Array.from(p.position));
const TALL = { 'body.height': 1, 'body.neckLength': 1 };

test('the list is checked: at most 32 changes, each a move, turn and size or a lattice', () => {
  assert.equal(checkRecipe(placed('skirt', [{ move: [0, 0.01, 0] }, { turn: [0, 5, 0], size: 1.02 }, { shape: { grid: [2, 2, 2], offsets: Array(24).fill(0.001) }, eachSide: false }])).length, 0);
  assert.ok(checkRecipe(placed('skirt', Array.from({ length: PLACE_MOST + 1 }, () => ({ move: [0, 0.001, 0] })))).length > 0, '33 changes');
  assert.ok(checkRecipe(placed('skirt', [{ move: [0, 0.01] }])).length > 0, 'a move of two numbers');
  assert.ok(checkRecipe(placed('skirt', [{ stretch: 2 }])).length > 0, 'not a change');
  assert.ok(checkRecipe(placed('skirt', [{ shape: { grid: [2, 2, 2], offsets: [0, 0, 0] } }])).length > 0, 'a lattice short of offsets');
  assert.ok(checkRecipe(placed('skirt', [{ move: [0, 0.9, 0] }])).length > 0, 'a move past half a metre');
});

test('a recipe without a placement (or with an empty one) builds what it built before', () => {
  const a = makeGarment(body(), placed('pleated'));
  const b = makeGarment(body(), placed('pleated', []));
  assert.deepEqual(allPos(b), allPos(a));
  assert.equal(placeList(placed('pleated', [{ move: [0, 0, 0] }])).length, 0, 'a change that moves nothing is left out');
});

test('a move moves the garment, and the order of the changes counts', () => {
  const a = makeGarment(body(), placed('beanie'));
  const m = makeGarment(body(), placed('beanie', [{ move: [0, 0.01, 0] }]));
  const ya = allPos(a).filter((_, i) => i % 3 === 1), ym = allPos(m).filter((_, i) => i % 3 === 1);
  const d = ym.map((y, i) => y - ya[i]);
  assert.ok(Math.min(...d) > 0.0099 && Math.max(...d) < 0.0101, `moved ${Math.min(...d)} to ${Math.max(...d)}`);
  // (a turn and a size are about the garment's own middle, which a move takes with it: those three commute; a lattice
  // over its box and a turn do not)
  const lat = { shape: { grid: [2, 2, 2], offsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.01, 0, 0, 0.01, 0, 0, 0.01, 0, 0, 0.01, 0, 0] } };
  const lt = allPos(makeGarment(body(), placed('beanie', [lat, { turn: [0, 0, 20] }])));
  const tl = allPos(makeGarment(body(), placed('beanie', [{ turn: [0, 0, 20] }, lat])));
  assert.ok(lt.some((v, i) => Math.abs(v - tl[i]) > 1e-4), 'a lattice then a turn is not a turn then a lattice');
});

// how far a garment's points on the left are from the mirror image of its points on the right (the most, metres)
function mirrorGap(P) {
  const R = [];
  for (let i = 0; i < P.length; i += 3) if (P[i] < 0) R.push([-P[i], P[i + 1], P[i + 2]]);
  let worst = 0;
  for (let i = 0; i < P.length; i += 3) {
    if (P[i] <= 0) continue;
    let best = Infinity;
    for (const q of R) { const d = (q[0] - P[i]) ** 2 + (q[1] - P[i + 1]) ** 2 + (q[2] - P[i + 2]) ** 2; if (d < best) best = d; }
    worst = Math.max(worst, Math.sqrt(best));
  }
  return worst;
}
const meanX = (P, side) => { let s = 0, n = 0; for (let i = 0; i < P.length; i += 3) if (Math.sign(P[i]) === side) { s += P[i]; n++; } return s / n; };

test('a pair is changed half by half, the right half mirrored: shoes moved apart and turned move as mirror images', () => {
  const g = makeGarment(body(), placed('shoes'));
  const a = allPos(g);
  // the change alone (no skin to keep clear): each left point's travel is the mirror of its partner's on the right
  const parts = g.parts.map((p) => ({ position: Float64Array.from(p.position), count: p.count }));
  applyPlace(placeList(placed('shoes', [{ move: [0.01, 0, 0] }, { turn: [0, 10, 0] }])), parts, { family: 'footwear' });
  const c = parts.flatMap((p) => Array.from(p.position));
  let worst = 0, paired = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (a[i] <= 0) continue;
    let best = Infinity, j = -1;
    for (let k = 0; k < a.length; k += 3) { if (a[k] >= 0) continue; const d = (a[k] + a[i]) ** 2 + (a[k + 1] - a[i + 1]) ** 2 + (a[k + 2] - a[i + 2]) ** 2; if (d < best) { best = d; j = k; } }
    if (best > 1e-8) continue; // (only points whose mirror image is a point of the other half)
    paired++;
    worst = Math.max(worst, Math.abs((c[i] - a[i]) + (c[j] - a[j])), Math.abs((c[i + 1] - a[i + 1]) - (c[j + 1] - a[j + 1])), Math.abs((c[i + 2] - a[i + 2]) - (c[j + 2] - a[j + 2])));
  }
  assert.ok(paired > 50 && worst < 1e-4, `${paired} mirrored pairs, travel mirrored within ${worst} m`);
  const m = allPos(makeGarment(body(), placed('shoes', [{ move: [0.01, 0, 0] }, { turn: [0, 10, 0] }])));
  assert.ok(meanX(m, 1) - meanX(a, 1) > 0.005 && meanX(a, -1) - meanX(m, -1) > 0.005, 'each half moved out');
  const one = allPos(makeGarment(body(), placed('shoes', [{ move: [0.01, 0, 0], eachSide: false }])));
  assert.ok(meanX(one, 1) - meanX(a, 1) > 0.005 && meanX(one, -1) - meanX(a, -1) > 0.005, 'as one thing, both move the same way');
});

test('a placed garment is built again for the body: the item is drawn by its recipe on Spec and on a tall body', async () => {
  const spec = specVrm();
  const [top, skirt, jacket] = await outfitItems(spec, [placed('tshirt'), placed('pleated', [{ move: [0, 0.03, 0] }, { turn: [0, 8, 0] }]), placed('jacket')], { meta: META });
  for (const edits of [null, TALL]) {
    const b = createBundle({ avatar: spec });
    const ids = [];
    for (const it of [top, skirt, jacket]) { const { id } = await addItem(b, it.bytes); await putOn(b, id); ids.push(id); }
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    const { methods } = await drawAvatar(b, { spec });
    assert.deepEqual(ids.map((id) => methods[id]), ['recipe', 'recipe', 'recipe'], edits ? 'tall' : 'Spec');
  }
});

test('placed before its own clearing: a skirt moved down and forward over a tucked top keeps the top inside it', () => {
  const [top, skirt] = buildOutfit(body(), [placed('tshirt'), placed('pleated', [{ move: [0, -0.02, 0.01] }])]);
  const S = makeSurface(skirt.parts[0].position, skirt.parts[0].index, { cell: 0.02 });
  const sn = skirt.parts.find((p) => p.name === 'skirt');
  const surf = makeSurface(sn.position, sn.index, { cell: 0.02 });
  let through = 0;
  const T = top.parts[0].position;
  for (let i = 0; i < T.length; i += 3) {
    const p = [T[i], T[i + 1], T[i + 2]], h = nearest(surf, p, 0.02);
    if (h && (p[0] - h.q[0]) * h.n[0] + (p[1] - h.q[1]) * h.n[1] + (p[2] - h.q[2]) * h.n[2] > 0.002) through++;
  }
  assert.ok(S && through <= 3, `${through} of the top's points out through the skirt`);
});

test('shoes moved up 3 mm raise the figure 3 mm less', async () => {
  const spec = specVrm();
  const [a] = await outfitItems(spec, [placed('shoes')], { meta: META });
  const [m] = await outfitItems(spec, [placed('shoes', [{ move: [0, 0.003, 0] }])], { meta: META });
  assert.ok(Math.abs(a.item.manifest.fit.lift - m.item.manifest.fit.lift - 0.003) < 1e-4, `${a.item.manifest.fit.lift} → ${m.item.manifest.fit.lift}`);
});

test('Place adds to the list (a move after a move folds into it), and placedItem keeps the item as its next revision', async () => {
  let list = addChange([], { move: [0, 0.01, 0] });
  list = addChange(list, { move: [0, 0.005, 0] });
  assert.deepEqual(list, [{ move: [0, 0.015, 0], turn: [0, 0, 0], size: 1 }]);
  list = addChange(list, { turn: [0, 5, 0] });
  assert.equal(list.length, 2);
  assert.equal(addChange(addChange([], { move: [0, 0.01, 0] }), { move: [0, -0.01, 0] }).length, 0, 'moved back is no change');
  const spec = specVrm();
  const [top, skirt] = await outfitItems(spec, [placed('tshirt'), placed('pleated')], { meta: META });
  const p = await placedItem(spec, skirt.bytes, { move: [0, 0.01, 0] });
  assert.equal(p.item.manifest.id, skirt.item.manifest.id);
  assert.equal(p.item.manifest.revision, (skirt.item.manifest.revision ?? 1) + 1);
  assert.deepEqual((await recipeOfItem(p.bytes)).recipe.place, [{ move: [0, 0.01, 0], turn: [0, 0, 0], size: 1 }]);
  assert.equal(await remadeOver(spec, top.bytes, p.was, p.recipe), null, 'the top is not built over the skirt');
  const cleared = await placedItem(spec, p.bytes, null, { clear: true });
  assert.equal((await recipeOfItem(cleared.bytes)).recipe.place, undefined);
});

test('a garment built over a placed one is made again over it as placed', async () => {
  const spec = specVrm();
  const [socks, boots] = await outfitItems(spec, [placed('socks'), placed('boots')], { meta: META });
  const p = await placedItem(spec, socks.bytes, { move: [0, 0.01, 0] });
  const again = await remadeOver(spec, boots.bytes, p.was, p.recipe);
  assert.ok(again, 'the boots were built over the socks');
  assert.equal(again.item.manifest.revision, (boots.item.manifest.revision ?? 1) + 1);
  assert.deepEqual((await recipeOfItem(again.bytes)).build.over[0].place, p.recipe.place);
});

test('rigid pieces are moved whole: glasses, ears and a hat moved 1 cm are not bent by the skin', () => {
  for (const id of ['glasses', 'beanie', 'catears']) {
    const a = allPos(makeGarment(body(), placed(id))), b = allPos(makeGarment(body(), placed(id, [{ move: [0, 0.01, 0] }])));
    let most = 0;
    for (let i = 0; i < a.length; i += 3) most = Math.max(most, Math.hypot(b[i] - a[i], b[i + 1] - a[i + 1] - 0.01, b[i + 2] - a[i + 2]));
    assert.ok(most < 0.001, `${id}: a point is ${(most * 1000).toFixed(1)} mm from where the move puts it`);
  }
});

test('a placed garment stays off the skin, between its points too', () => {
  const skin = makeSurface(body().pos, body().index, { cell: 0.02 });
  for (const [id, change] of [['dress', { size: 0.92 }], ['tshirt', { move: [0, 0.03, 0] }]]) {
    const s = makeGarment(body(), placed(id, [change])).parts.find((p) => p.name === 'shell'), P = s.position;
    let inside = 0;
    for (let t = 0; t < s.index.length; t += 3) {
      const m = [0, 1, 2].map((a) => (P[s.index[t] * 3 + a] + P[s.index[t + 1] * 3 + a] + P[s.index[t + 2] * 3 + a]) / 3), h = nearest(skin, m, 0.08);
      if (h && (m[0] - h.q[0]) * h.n[0] + (m[1] - h.q[1]) * h.n[1] + (m[2] - h.q[2]) * h.n[2] < -0.0005) inside++;
    }
    assert.equal(inside, 0, `${id}: ${inside} triangles' middles in the body`);
  }
});

test('a placed garment goes round a limb, not through it, and follows the bones of the skin it lies by', () => {
  const skin = makeSurface(body().pos, body().index, { cell: 0.02 }), b = body();
  for (const [id, change] of [['tshirt', { move: [0, 0.08, 0] }], ['dress', { size: 0.92 }], ['dress', { turn: [10, 0, 0] }]]) {
    const g = makeGarment(b, placed(id, [change]));
    for (const p of g.parts) for (const f of ['position', 'normal', 'weights']) assert.ok(p[f].every(Number.isFinite), `${id}: ${p.name}'s ${f}`);
    const s = g.parts.find((p) => p.name === 'shell');
    let far = 0, near = 0;
    for (let i = 0; i < s.count; i++) {
      const h = nearest(skin, [s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]], 0.03);
      if (!h) continue;
      near++;
      const m = new Map();
      for (let k = 0; k < 4; k++) m.set(s.joints[i * 4 + k], (m.get(s.joints[i * 4 + k]) || 0) + s.weights[i * 4 + k]);
      for (let c = 0; c < 3; c++) for (const [j, w] of b.skin[b.index[h.tri * 3 + c]]) m.set(j, (m.get(j) || 0) - w * h.bary[c]);
      if ([...m.values()].reduce((a, v) => a + Math.abs(v), 0) / 2 > 0.25) far++;
    }
    assert.ok(near > 100 && far === 0, `${id}: ${far} of ${near} points near the skin go with other bones`);
  }
  // the underside of a raised sleeve stays under the arm
  const u = makeGarment(b, placed('tshirt')).parts.find((p) => p.name === 'shell'), r = makeGarment(b, placed('tshirt', [{ move: [0, 0.08, 0] }])).parts.find((p) => p.name === 'shell');
  const arm = b.joints.leftUpperArm, elbow = b.joints.leftLowerArm;
  let under = 0, through = 0;
  for (let i = 0; i < u.count; i++) {
    const t = (u.position[i * 3] - arm[0]) / (elbow[0] - arm[0]), y = arm[1] + (elbow[1] - arm[1]) * t, z = arm[2] + (elbow[2] - arm[2]) * t;
    if (t < 0.2 || t > 0.8 || u.position[i * 3 + 1] > y - 0.02 || Math.abs(u.position[i * 3 + 2] - z) > 0.01) continue;
    // (a point may slide round the arm's side and up it; through it, it comes out on top along the middle)
    under++; if (r.position[i * 3 + 1] > y && Math.abs(r.position[i * 3 + 2] - z) < 0.015) through++;
  }
  assert.ok(under > 2 && through === 0, `${through} of ${under} points under the arm came out above it`);
});

test('a small change does not stretch a garment into spikes', () => {
  for (const [id, change] of [['tshirt', { move: [0, 0.03, 0] }], ['pleated', { turn: [0, 10, 0] }], ['dress', { size: 0.92 }], ['boots', { move: [0, 0, 0.01] }], ['leggings', { move: [0, 0.03, 0] }]]) {
    const a = makeGarment(body(), placed(id)), b = makeGarment(body(), placed(id, [change]));
    const long = (P, i, j) => Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
    let n = 0;
    a.parts.forEach((p, k) => { for (let t = 0; t < p.index.length; t += 3) for (let e = 0; e < 3; e++) { const i = p.index[t + e], j = p.index[t + (e + 1) % 3], x = long(p.position, i, j), y = long(b.parts[k].position, i, j); if (y > 3 * x && y - x > 0.008) n++; } });
    assert.ok(n <= 2, `${id}: ${n} edges stretched over 3 times`);
  }
});

test('no point of cloth goes further than the change takes it', () => {
  for (const id of ['gloves', 'socks', 'shoes', 'leggings']) {
    const a = makeGarment(body(), placed(id)), b = makeGarment(body(), placed(id, [{ move: [0, 0.002, 0] }])); let w = 0;
    a.parts.forEach((p, k) => { for (let i = 0; i < p.count * 3; i += 3) w = Math.max(w, Math.hypot(...[0, 1, 2].map((c) => p.position[i + c] - b.parts[k].position[i + c]))); });
    assert.ok(w > 0.001 && w < 0.0035, `${id}: 2 mm up moved a point ${(w * 1000).toFixed(1)} mm`);
  }
});

test('bands on both arms or both legs are a pair; a belt and a band on one side are one thing', () => {
  const yes = [['wristbands'], ['armcovers'], ['garter', { side: 'both' }], ['socks'], ['shoes'], ['gloves']], no = [['belt'], ['garter'], ['armcovers', { side: 'left' }], ['choker'], ['skirt'], ['leggings']];
  for (const [id, v] of yes) assert.equal(isPlacedPair(placed(id, null, v)), true, id);
  for (const [id, v] of no) assert.equal(isPlacedPair(placed(id, null, v)), false, id);
  // each half's middle: turned, each arm's covers turn about their own arm, not the body's middle; moved out, both go out
  const middles = (g) => [1, -1].map((s) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of g.parts) for (let i = 0; i < p.count * 3; i += 3) if (p.position[i] * s > 0) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.position[i + a]); hi[a] = Math.max(hi[a], p.position[i + a]); } return lo.map((x, a) => (x + hi[a]) / 2); });
  const a = middles(makeGarment(body(), placed('armcovers'))), t = middles(makeGarment(body(), placed('armcovers', [{ turn: [0, 5, 0] }]))), m = middles(makeGarment(body(), placed('armcovers', [{ move: [0.01, 0, 0] }])));
  for (const h of [0, 1]) assert.ok(Math.abs(t[h][2] - a[h][2]) < 0.012, `turned 5 degrees, a half's middle goes ${((t[h][2] - a[h][2]) * 1000).toFixed(1)} mm`);
  assert.ok((m[0][0] - a[0][0]) * (m[1][0] - a[1][0]) < 0, 'moved along x, the two go apart or together');
});
