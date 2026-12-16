// A cardigan (vrmx-studio Docs/plans/CLOTHING-NEXT.md): a style of top whose front is open from the neckline to the hem
// (the jacket's `open`), or buttoned up with `open` at 0.02 or less. A style and not a value of the other top styles:
// `open` is a value every recipe of its style holds, so the tops made before would have been found wanting.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FAMILIES, PRESETS, newRecipe, checkRecipe, fieldsOf, edgesOf, laceEdgesOf, borderEdgesOf, opensFront, lapelsOf, detailsOf, detailFrame, SPEC_LANDMARKS,
  outfitBody, makeGarment, buildOutfit, outfitItem, recipeOfItem, wornAs, cannotWearTogether, wornOver, fromReading,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, closetOf, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(parseGlb(spec())));
const card = (values = {}) => newRecipe('cardigan', { values: { ...PRESETS.cardigan.values, ...values } });
const shellOf = (g) => g.parts.find((p) => p.name === 'shell');

test('the vocabulary: a style of top with a front that opens, worn over a top; the other top styles are as they were', () => {
  assert.deepEqual(Object.keys(FAMILIES.top.styles), ['regular', 'straps', 'loose', 'cardigan']);
  assert.ok(fieldsOf('top', 'cardigan').includes('open'));
  for (const s of ['regular', 'straps', 'loose']) assert.ok(!fieldsOf('top', s).includes('open'), s);
  // it takes no collar, no hood and no ruffle
  for (const f of ['collar', 'hood', 'ruffle', 'puff', 'bell']) assert.ok(!fieldsOf('top', 'cardigan').includes(f), f);
  const c = newRecipe('cardigan');
  assert.deepEqual(checkRecipe(c), []);
  assert.deepEqual(wornAs(c), { slot: 'tops', type: 'top', layer: 1 });
  assert.equal(cannotWearTogether(c, newRecipe('shirt')), false);
  assert.equal(cannotWearTogether(c, newRecipe('dress')), false);
  assert.deepEqual(wornOver([c, newRecipe('shirt'), newRecipe('skirt')]), [[1, 2], [], [1]]);
  // a recipe of another top made before holds no `open`, and is as good as it was
  assert.deepEqual(checkRecipe(newRecipe('tshirt')), []);
  assert.equal(checkRecipe({ ...newRecipe('tshirt'), values: { ...newRecipe('tshirt').values, open: 0.5 } })[0].code, 'outfit.value-unused');
});

test('open and buttoned up: its edges, what its paint can follow, and a bow only where there is cloth for one', () => {
  const at = (open) => card({ open }).values;
  assert.deepEqual([opensFront('top', at(0)), opensFront('top', at(0.02)), opensFront('top', at(0.2))], [false, false, true]);
  assert.deepEqual(edgesOf('top', 'cardigan', at(0.2)), ['neck', 'cuff', 'front', 'hem']);
  assert.deepEqual(edgesOf('top', 'cardigan', at(0)), ['neck', 'cuff', 'hem']);
  for (const of of [laceEdgesOf, borderEdgesOf]) { assert.deepEqual(of('top', 'cardigan', at(0.2)), ['cuff', 'hem']); assert.deepEqual(of('top', 'cardigan', at(0)), ['neck', 'cuff', 'hem']); }
  assert.deepEqual(detailsOf('top', 'cardigan', at(0.2)), ['closure', 'belt', 'cuffButtons']);
  assert.deepEqual(detailsOf('top', 'cardigan', at(0)), ['closure', 'belt', 'bow', 'cuffButtons']);
  assert.deepEqual(detailsOf('top', 'cardigan', { ...at(0.2), sleeve: 0 }), ['closure', 'belt']);
  assert.equal(lapelsOf('top', at(0.5)), null);
  // its buttons start under its neckline, a jacket's under its lapels
  const open = detailFrame(card({ open: 0.2 }), SPEC_LANDMARKS), shut = detailFrame(card({ open: 0 }), SPEC_LANDMARKS);
  assert.equal(open.lapelY, undefined); assert.equal(open.bowY, undefined);
  assert.ok(Math.abs(shut.bowY - (shut.frontTop - 0.018)) < 1e-9);
  assert.equal(open.frontTop, shut.frontTop);
});

// the open edge's places, welded, as lines: how many on each side, and whether any stretch crosses the middle
function frontLines(p) {
  const C = p.position, I = p.index, e = p.edges.front, id = new Map(), at = (i) => { const k = [0, 1, 2].map((c) => Math.round(C[i * 3 + c] * 1e5)).join(); if (!id.has(k)) id.set(k, i); return id.get(k); };
  const uses = new Map();
  for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) { const a = at(I[t + c]), b = at(I[t + (c + 1) % 3]); if (a !== b) { const k = a < b ? `${a},${b}` : `${b},${a}`; uses.set(k, (uses.get(k) || 0) + 1); } }
  const near = new Map(); let crosses = 0;
  for (const [k, n] of uses) if (n === 1) { const [a, b] = k.split(',').map(Number); if (e[a] > 1e-5 || e[b] > 1e-5) continue; for (const [x, y] of [[a, b], [b, a]]) { if (!near.has(x)) near.set(x, []); near.get(x).push(y); } if (C[a * 3] * C[b * 3] < 0) crosses++; }
  const seen = new Set(), sides = [0, 0];
  for (const v of near.keys()) { if (seen.has(v)) continue; sides[C[v * 3] > 0 ? 1 : 0]++; const todo = [v]; seen.add(v); while (todo.length) for (const y of near.get(todo.pop())) if (!seen.has(y)) { seen.add(y); todo.push(y); } }
  return { sides, crosses, branches: [...near.values()].filter((n) => n.length > 2).length, places: [...near.keys()] };
}

test('its front is one clean edge down each side, for every neckline; buttoned up there is none', { skip: noSpec }, () => {
  for (const neckline of ['crew', 'v', 'scoop', 'boat', 'turtle']) for (const open of [0.1, 0.5]) for (const neckDepth of [0.15, 0.75]) {
    const p = shellOf(makeGarment(body(), card({ neckline, open, neckDepth }))), tag = `${neckline} ${neckDepth}, open ${open}`, f = frontLines(p);
    assert.deepEqual([f.sides, f.crosses, f.branches], [[1, 1], 0, 0], tag);
    const ys = f.places.map((i) => p.position[i * 3 + 1]);
    assert.ok(Math.min(...ys) < SPEC_LANDMARKS.waistY - 0.1, `${tag}: to the hem`);
  }
  const shut = shellOf(makeGarment(body(), card({ open: 0 })));
  assert.equal('front' in shut.edges, false);
});

test('over a shirt and a skirt its two edges stay on their own sides, no nearer the middle than they were cut', { skip: noSpec, timeout: 120000 }, () => {
  const rs = [newRecipe('shirt'), newRecipe('pleated'), card({ open: 0.2 })], all = buildOutfit(body(), rs), p = shellOf(all[2]), alone = shellOf(makeGarment(body(), rs[2]));
  const line = frontLines(p);
  assert.deepEqual([line.sides, line.crosses], [[1, 1], 0]);
  // each place of the edge is no nearer the middle than it was cut, by more than 4 mm
  let in1 = 0;
  for (const i of line.places) in1 = Math.max(in1, Math.abs(alone.position[i * 3]) - Math.abs(p.position[i * 3]));
  assert.ok(in1 < 0.004, `the edge went ${(in1 * 1000).toFixed(1)} mm toward the middle`);
});

test('an item made of it: checks clean, keeps its recipe, and is worn over a shirt; a shirt put on keeps it', { skip: noSpec, timeout: 240000 }, async () => {
  const make = async (r) => (await outfitItem(spec(), r, { meta: META, body: body() })).bytes;
  const c = await make(newRecipe('cardigan')), s = await make(newRecipe('shirt')), t = await make(newRecipe('tshirt'));
  assert.deepEqual(await checkItem(c), []);
  const kept = (await recipeOfItem(await readItem(c))).recipe;
  assert.equal(`${kept.family}/${kept.style}`, 'top/cardigan');
  assert.equal(kept.values.open, PRESETS.cardigan.values.open);
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const bytes of [s, c]) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  const { id } = await addItem(b, t);
  assert.deepEqual((await putOn(b, id)).removed, [ids[0]]);
  assert.deepEqual([...closetOf(b).worn.items].sort(), [ids[1], id].sort());
  const drawn = await drawAvatar(b, { spec: spec() });
  assert.ok(parseGlb(drawn.bytes).json.meshes.some((m) => /^Cardigan/.test(m.name || '')));
});

test('a reply that names a cardigan gets one, over the other top whichever was named first', () => {
  const g = (kind, more = {}) => ({ kind, color: 'grey', pattern: 'none', length: 'hip', sleeve: 'long', neckline: 'v', ...more });
  for (const order of [['cardigan', 'shirt'], ['shirt', 'cardigan']]) {
    const r = fromReading(JSON.stringify({ garments: [...order.map((k) => g(k, k === 'shirt' ? { color: 'white' } : {})), g('skirt', { neckline: 'n/a', sleeve: 'n/a', length: 'above knee' })] }));
    const by = Object.fromEntries(r.recipes.map((x) => [x.preset, x]));
    assert.deepEqual(Object.keys(by).sort(), ['cardigan', 'shirt', 'skirt'], order.join());
    assert.equal(by.cardigan.values.overTop, 'yes');
    assert.equal(by.shirt.values.overTop, undefined, order.join());
    assert.equal(by.shirt.values.tuck, undefined);
    assert.ok(!r.findings.some((f) => f.code === 'outfit.reading.over-top'));
  }
  // two tops that are neither: the later one goes over, as before
  const two = fromReading(JSON.stringify({ garments: [g('tshirt'), g('hoodie', { color: 'navy' })] }));
  assert.equal(two.recipes.find((x) => x.preset === 'hoodie').values.overTop, 'yes');
});
