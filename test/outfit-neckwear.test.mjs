// A tie and a bow (src/outfit/neckwear.js): made where they lie on the chest, on the skin or on the cloth worn under
// them; and how an accessory worn over other clothes fits a reshaped body (built again from its recipe, FITTING.md
// §5.8, since carried by its bones it sinks into that cloth).
//
// Needs spec.vrm (as ./outfit.test.mjs does).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FAMILIES, FIELDS, PRESETS, fieldsOf, edgesOf, laceEdgesOf, borderEdgesOf, itemTypeOf, layerOf,
  newRecipe, checkRecipe, outfitBody, outfitLandmarks, makeGarment, buildOutfit, wornOver,
  needsBake, partLooks, bakePart, encodePng, outfitItems, recipeOfItem, OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, wornPieces, mergeWorn, drawAvatar, rebuilds, REBUILT_SLOTS } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { fitWorn, shapedSkinning, specContextFor, specModelFor, makeSurface } from '../src/fit/index.js';
import { rayHit } from '../src/fit/geom.js';
import { tieOf, bowOf } from '../src/outfit/neckwear.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const SHAPES = {
  thin: { 'body.slender': 1, 'body.waistSize': -1 },
  heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
  bust: { 'body.bustSize': 1 },
  flat: { 'body.bustSize': -1 },
  tall: { 'body.height': 1, 'body.neckLength': 1 },
  short: { 'body.height': -1, 'body.legLength': -1 },
};
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mm = (x) => +(x * 1000).toFixed(1);
function skinning(e) {
  const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return { sk, joints };
}
const shapedBody = (e) => { const { sk, joints } = skinning(e); return shapedOutfitBody(body(), { Kof: sk.Kof, joints }); };
const box = (P) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  return { lo, hi };
};
// The surfaces something on the chest lies on: the skin and the cloth of each garment under it.
const under = (b, garments) => [makeSurface(b.pos, b.index, { cell: 0.02 }), ...garments.flatMap((g) => g.parts.filter((p) => p.name === 'shell').map((p) => makeSurface(p.position, p.index, { cell: 0.02 })))];
// How many of a part's vertices are behind the front of what it lies on (seen from the front, along z), and how far.
function buried(positions, surfaces) {
  let n = 0, deepest = 0;
  for (let i = 0; i < positions.length; i += 3) {
    let z = -Infinity;
    for (const S of surfaces) { const t = rayHit(S, [positions[i], positions[i + 1], 1], [0, 0, -1], 2); if (t !== Infinity) z = Math.max(z, 1 - t); }
    if (z === -Infinity) continue;
    const d = positions[i + 2] - z;
    if (d < -0.0005) { n++; deepest = Math.min(deepest, d); }
  }
  return { n, deepest };
}

test('the vocabulary: a tie and a bow, their values, and that they have no edge', () => {
  assert.deepEqual(Object.keys(FAMILIES.neckwear.styles), ['choker', 'tie', 'bow']);
  assert.deepEqual([FAMILIES.neckwear.styles.tie.builder, FAMILIES.neckwear.styles.bow.builder, FAMILIES.neckwear.styles.choker.builder], ['lathe', 'lathe', 'shell']);
  assert.deepEqual(fieldsOf('neckwear', 'tie'), ['length', 'flare', 'thickness']);
  assert.deepEqual(fieldsOf('neckwear', 'bow'), ['length', 'flare', 'thickness', 'tails']);
  assert.deepEqual([FIELDS.tails.type, FIELDS.tails.default, FIELDS.tails.optional], ['number', 0, true]);
  for (const st of ['tie', 'bow']) {
    // nothing for trim, a border or lace to follow
    assert.deepEqual([edgesOf('neckwear', st), borderEdgesOf('neckwear', st), laceEdgesOf('neckwear', st)], [[], [], []], st);
    assert.equal(layerOf('neckwear', st), 2.5);
    assert.deepEqual(itemTypeOf('neckwear', st), { kind: 'worn', type: 'bodyAccessory', slot: 'accessory' });
  }
  assert.deepEqual(edgesOf('neckwear', 'choker'), ['upper', 'lower']);
  for (const id of ['necktie', 'bowtie', 'ribbon']) {
    assert.equal(PRESETS[id].family, 'neckwear');
    assert.deepEqual(checkRecipe(newRecipe(id)), [], id);
  }
  // a tie takes no tails, and a recipe that gives it one is told
  assert.ok(checkRecipe({ ...newRecipe('necktie'), values: { ...newRecipe('necktie').values, tails: 0.5 } }).length > 0);
  // worn over a top, under a coat
  assert.deepEqual(wornOver(['jacket', 'necktie', 'shirt'].map((id) => newRecipe(id))), [[1, 2], [2], []]);
});

test('a tie is a knot under the pit of the neck and a blade down the chest; a bow a knot, two loops and tails', { skip: noSpec }, (t) => {
  const L = outfitLandmarks(body().joints), skin = under(body(), []);
  const sizes = [];
  for (const [length, flare] of [[0, 0], [0.62, 0.5], [1, 1]]) {
    const g = makeGarment(body(), newRecipe('necktie', { values: { length, flare } })), p = g.parts[0], b = box(p.position);
    assert.deepEqual([g.parts.length, p.name, Object.keys(p.edges)], [1, 'tie', []]);
    // from just over its knot (2.2 cm under the pit of the neck) to as far down as asked: 12 to 44 cm under the knot
    const knotY = L.neckBaseY - 0.022, long = 0.12 + length * 0.32, wide = 0.04 + flare * 0.05;
    assert.ok(Math.abs(b.hi[1] - (knotY + 0.016)) < 0.002, `top ${mm(b.hi[1])}`);
    assert.ok(Math.abs(b.lo[1] - (knotY - 0.012 - long)) < 0.001, `end ${mm(b.lo[1])} for ${mm(knotY - 0.012 - long)}`);
    // as wide as asked at its widest, and the same on both sides
    assert.ok(Math.abs(b.hi[0] - b.lo[0] - wide) < 0.001 && Math.abs(b.hi[0] + b.lo[0]) < 1e-6, `width ${mm(b.hi[0] - b.lo[0])} for ${mm(wide)}`);
    // it ends in a point: its lowest row is under a millimetre wide
    let tip = 0;
    for (let i = 0; i < p.count; i++) if (p.position[3 * i + 1] < b.lo[1] + 1e-5) tip = Math.max(tip, Math.abs(p.position[3 * i]));
    assert.ok(tip < 0.001, `tip ${mm(tip)}`);
    // on the skin: none of it behind the chest, and none further off than its knot stands over the hollow of the neck
    const s = buried(p.position, skin);
    assert.equal(s.n, 0, `buried ${s.n}, deepest ${mm(s.deepest)}`);
    // normals as its triangles face: its blade's face looks forward
    let fwd = 0;
    for (let i = 0; i < p.count; i++) if (p.normal[3 * i + 2] > 0) fwd++;
    assert.ok(fwd / p.count > 0.75, `${fwd} of ${p.count} look forward`);
    sizes.push(`${mm(b.hi[1] - b.lo[1])} x ${mm(b.hi[0] - b.lo[0])} mm, ${p.count} vertices`);
  }
  // it hangs from the chest's furthest point forward: below it, no row is further back than a plumb line less a lean
  const tie = makeGarment(body(), newRecipe('necktie', { values: { length: 1 } })).parts[0];
  const rows = new Map();
  for (let i = 0; i < tie.count; i++) { if (Math.abs(tie.position[3 * i]) > 1e-6 || tie.uv[2 * i] > 0.6) continue; rows.set(tie.position[3 * i + 1].toFixed(4), tie.position[3 * i + 2]); }
  const down = [...rows.entries()].map(([y, z]) => [+y, z]).sort((a, c) => c[0] - a[0]);
  for (let k = 1; k < down.length; k++) assert.ok(down[k][1] > down[k - 1][1] - 0.13 * (down[k - 1][0] - down[k][0]) - 0.002, `row at ${mm(down[k][0])}`);
  for (const [length, flare, tails] of [[0, 0.45, 0], [0.25, 0.45, 0], [0.62, 0.6, 0.55], [1, 1, 1]]) {
    const g = makeGarment(body(), newRecipe('ribbon', { values: { length, flare, tails } })), p = g.parts[0], b = box(p.position);
    assert.deepEqual([g.parts.length, p.name, Object.keys(p.edges)], [1, 'bow', []]);
    // as wide over all as asked (7 to 20 cm), the same on both sides
    const over = 0.07 + length * 0.13;
    assert.ok(Math.abs(b.hi[0] - b.lo[0] - over) < 0.012 && Math.abs(b.hi[0] + b.lo[0]) < 1e-6, `width ${mm(b.hi[0] - b.lo[0])} for ${mm(over)}`);
    // its tails reach as far under the knot as asked (3 to 14 cm), and without them it is as tall as its loops
    const knotY = L.neckBaseY - 0.022, reach = tails > 0 ? 0.03 + tails * 0.11 : 0;
    if (tails > 0) assert.ok(knotY - b.lo[1] > reach && knotY - b.lo[1] < reach + 0.03, `tails to ${mm(knotY - b.lo[1])} for ${mm(reach)}`);
    else assert.ok(knotY - b.lo[1] < 0.06, `no tails: ${mm(knotY - b.lo[1])}`);
    const s = buried(p.position, skin);
    assert.equal(s.n, 0, `buried ${s.n}, deepest ${mm(s.deepest)}`);
    sizes.push(`bow ${mm(b.hi[0] - b.lo[0])} x ${mm(b.hi[1] - b.lo[1])} mm, ${p.count} vertices`);
  }
  // each moves with the skin behind it: every vertex has weights that sum to one
  for (const id of ['necktie', 'ribbon']) {
    const p = makeGarment(body(), newRecipe(id)).parts[0];
    for (let i = 0; i < p.count; i++) assert.ok(Math.abs(p.weights[4 * i] + p.weights[4 * i + 1] + p.weights[4 * i + 2] + p.weights[4 * i + 3] - 1) < 1e-4, id);
  }
  t.diagnostic(sizes.join('; '));
});

test('over a top it lies on the cloth, its knot at the neckline; a coat goes over it', { skip: noSpec }, (t) => {
  const L = outfitLandmarks(body().joints), pit = L.neckBaseY - 0.022, notes = [];
  for (const [list, values] of [[['shirt', 'necktie'], {}], [['longsleeve', 'bowtie'], {}], [['dress', 'ribbon'], {}], [['tshirt', 'necktie'], { neckline: 'v', neckDepth: 1 }],
    [['shirt', 'ribbon'], { collar: 'flat' }], [['hoodie', 'bowtie'], {}], [['shirt', 'skirt', 'necktie'], {}]]) {
    const rs = list.map((id, k) => newRecipe(id, k === 0 ? { values } : {})), name = `${list.join(' + ')} ${JSON.stringify(values)}`;
    assert.deepEqual(checkRecipe(rs[0]).filter((f) => f.severity === 'error'), [], name);
    const built = buildOutfit(body(), rs), g = built.at(-1), p = g.parts[0], b = box(p.position);
    // made on the cloth, not pushed out over it afterwards
    assert.deepEqual(g.cleared, { moved: 0, most: 0 }, name);
    const s = buried(p.position, under(body(), built.slice(0, -1)));
    assert.equal(s.n, 0, `${name}: buried ${s.n}, deepest ${mm(s.deepest)}`);
    // its knot at the lowest point of the top's neckline, and no more than 8 cm under the pit of the neck
    const neckline = built[0].parts[0].frame.frontTop, knot = Math.min(pit, Math.max(pit - 0.08, neckline - 0.006));
    const top = rs.at(-1).style === 'tie' ? b.hi[1] - 0.016 : null;
    if (top != null) assert.ok(Math.abs(top - knot) < 0.002, `${name}: knot at ${mm(top)} for ${mm(knot)}`);
    else assert.ok(b.hi[1] > knot && b.lo[1] < knot, `${name}: bow about ${mm(knot)}`);
    assert.ok(knot >= pit - 0.08 - 1e-9);
    notes.push(`${list.join(' + ')}: knot ${mm(pit - knot)} mm under the pit`);
  }
  // a coat is cleared over a tie as over any garment under it
  const [, tie, jacket] = buildOutfit(body(), ['shirt', 'necktie', 'jacket'].map((id) => newRecipe(id)));
  const shell = jacket.parts.find((p) => p.name === 'shell');
  const s = buried(shell.position.filter((_, i) => Math.abs(shell.position[i - (i % 3)]) < 0.03 && shell.position[i - (i % 3) + 2] > 0), [makeSurface(tie.parts[0].position, tie.parts[0].index, { cell: 0.02 })]);
  assert.equal(s.n, 0, `the jacket's front behind the tie at ${s.n} vertices`);
  t.diagnostic(notes.join('; '));
});

test('on a reshaped body it is made again on the cloth there: the same mesh, its own size, none of it buried', { skip: noSpec }, (t) => {
  const notes = [];
  for (const list of [['necktie'], ['shirt', 'necktie'], ['longsleeve', 'ribbon'], ['dress', 'bowtie']]) {
    const rs = list.map((id) => newRecipe(id)), onSpec = buildOutfit(body(), rs).at(-1).parts[0], tall = box(onSpec.position);
    for (const [name, e] of Object.entries(SHAPES)) {
      const on = shapedBody(e), built = buildOutfit(body(), rs, { on }), p = built.at(-1).parts[0], tag = `${list.join(' + ')} on ${name}`;
      assert.deepEqual([p.count, [...p.index], [...p.uv]], [onSpec.count, [...onSpec.index], [...onSpec.uv]], tag);
      const s = buried(p.position, under(on, built.slice(0, -1)));
      assert.equal(s.n, 0, `${tag}: buried ${s.n}, deepest ${mm(s.deepest)}`);
      // as long and as wide as on Spec, whatever the body's height
      const b = box(p.position);
      assert.ok(Math.abs(b.hi[1] - b.lo[1] - (tall.hi[1] - tall.lo[1])) < 0.004 && Math.abs(b.hi[0] - b.lo[0] - (tall.hi[0] - tall.lo[0])) < 0.001, `${tag}: ${mm(b.hi[1] - b.lo[1])} tall`);
    }
    notes.push(`${list.join(' + ')}: ${mm(tall.hi[1] - tall.lo[1])} mm tall on every body`);
  }
  t.diagnostic(notes.join('; '));
});

test('worn: an accessory over other clothes is built again from its recipe on a changed body, and follows its bones when it cannot be', { skip: noSpec }, async (t) => {
  assert.deepEqual([...REBUILT_SLOTS], ['accessory']);
  const recipes = ['longsleeve', 'skirt', 'ribbon', 'belt'].map((id) => newRecipe(id));
  const made = await outfitItems(spec(), recipes, { meta: META });
  for (const [i, m] of made.entries()) assert.deepEqual(await checkItem(m.bytes), [], recipes[i].preset);
  const bow = await readItem(made[2].bytes);
  assert.deepEqual([bow.manifest.type, bow.manifest.slot, bow.manifest.kind, bow.manifest.fit?.method ?? 'bones'], ['bodyAccessory', 'accessory', 'worn', 'bones']);
  assert.deepEqual((await recipeOfItem(bow)).build.over.map((r) => r.preset), ['longsleeve', 'skirt']);
  assert.ok(rebuilds(bow.manifest, null) && !rebuilds(bow.manifest, { auto: false }) && !rebuilds(bow.manifest, { adjust: { offset: [0, 0, 0.01] } }));
  assert.ok(!rebuilds((await readItem(made[0].bytes)).manifest, null), 'a top is Spec-fitted, not this');
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
  const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
  const items = (fitting = {}) => Promise.all(w.items.map(async (x) => ({ id: x.id, manifest: x.item.manifest, fitting: fitting[x.id] || null, recipe: await recipeOfItem(x.item) })));
  const fit = (list, e, opts = {}) => fitWorn(merged.json, merged.bin, list, { body: setEdits(newEdits(), Object.entries(e)).body }, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map(), ...opts });
  const all = await items();
  const notes = [];
  for (const [name, e] of [['thin', SHAPES.thin], ['bust', SHAPES.bust], ['tall', SHAPES.tall]]) {
    const r = fit(all, e), by = Object.fromEntries(r.items.map((x) => [x.id, x]));
    assert.deepEqual(ids.map((id) => by[id].method), ['recipe', 'recipe', 'recipe', 'recipe'], name);
    // the bow on the fitted shirt, the belt on the fitted shirt and skirt: seen from the front, none of the bow behind
    // the cloth; and the same bow carried by its bones (as it was fitted until now) is sunk into it
    const cloth = [0, 1].map((k) => makeSurface(by[ids[k]].fitted.pos, by[ids[k]].fitted.tris, { cell: 0.02 }));
    const again = buried(by[ids[2]].fitted.pos, cloth);
    assert.equal(again.n, 0, `${name}: ${again.n} of the bow's vertices behind the cloth, deepest ${mm(again.deepest)}`);
    const { sk } = skinning(e), part = made[2].built.parts[0], moved = new Float32Array(part.count * 3);
    for (let i = 0; i < part.count; i++) {
      const M = new Float64Array(16);
      for (let c = 0; c < 4; c++) { const wt = part.weights[i * 4 + c]; if (!wt) continue; const K = sk.Kof(body().skinJoints[part.joints[i * 4 + c]]); for (let q = 0; q < 16; q++) M[q] += wt * K[q]; }
      const x = part.position[3 * i], y = part.position[3 * i + 1], z = part.position[3 * i + 2];
      moved[3 * i] = M[0] * x + M[4] * y + M[8] * z + M[12]; moved[3 * i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; moved[3 * i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    }
    const bones = buried(moved, cloth);
    if (name !== 'tall') assert.ok(bones.n > 20, `${name}: carried by its bones ${bones.n} behind the cloth`);
    notes.push(`${name}: built again ${again.n} of ${part.count} behind the cloth, by its bones ${bones.n} (to ${mm(-bones.deepest)} mm)`);
  }
  // not when the character switched the automatic fit off for it, or adjusted it by hand, or with no Spec model to
  // build on: it follows its bones, and nothing of it is fitted
  for (const [why, list, opts] of [['auto off', await items({ [ids[2]]: { auto: false } }), {}], ['adjusted', await items({ [ids[2]]: { adjust: { offset: [0, 0, 0.01] } } }), {}], ['no Spec model', all, { specModel: null }]]) {
    const r = fit(list, SHAPES.thin, opts), by = Object.fromEntries(r.items.map((x) => [x.id, x]));
    assert.equal(by[ids[2]].method, 'bones', why);
    assert.equal(by[ids[2]].fitted, undefined, why);
    assert.equal(by[ids[0]].method, why === 'no Spec model' ? 'spec-fit' : 'recipe', why);
  }
  // an item whose model is not what its recipe builds stays on its bones too (FITTING.md §5.8, rule 2)
  const other = all.map((it) => (it.id === ids[2] ? { ...it, recipe: { ...it.recipe, recipe: { ...it.recipe.recipe, values: { ...it.recipe.recipe.values, length: 0.3 } } } } : it));
  const r = fit(other, SHAPES.thin), odd = r.items.find((x) => x.id === ids[2]);
  assert.deepEqual([odd.method, odd.recipeRefused], ['bones', 'its model is not what its recipe builds on Spec']);
  // and a character draws with them all
  b.docs.edits = setEdits(newEdits(), Object.entries(SHAPES.bust));
  const drawn = await drawAvatar(b, { spec: spec() });
  assert.deepEqual(ids.map((id) => drawn.methods[id]), ['recipe', 'recipe', 'recipe', 'recipe']);
  t.diagnostic(notes.join('; '));
});

const PINNED = ['45d47471ffea5a06', '0075112a3cd8f379'];

test('paint: a tie and a bow take a colour or a pattern at the cloth\'s own size; one bake of each pinned', { skip: noSpec }, (t) => {
  const bake = (r) => { const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts); return needsBake(looks[0]) ? bakePart(g.parts[0], looks[0]) : null; };
  const hash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
  const share = (b, rgb) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (b.rgb[i] === rgb[0] && b.rgb[i + 1] === rgb[1] && b.rgb[i + 2] === rgb[2]) n++; return n / (b.rgb.length / 3); };
  // plain, as the presets are, it needs no picture
  for (const id of ['necktie', 'bowtie', 'ribbon']) assert.equal(bake(newRecipe(id)), null, id);
  const look = (type) => ({ colors: { base: '#0000ff', trim: '#ff0000', accent: '#00ff00' }, trimWidth: 0.01, pattern: { type, scale: 1, image: null } });
  // trim has no edge to follow: with a trim width asked the cloth stays its colour
  const striped = bake(newRecipe('necktie', { look: look('stripes') })), dotted = bake(newRecipe('ribbon', { look: look('dots') }));
  for (const [name, b] of [['tie', striped], ['bow', dotted]]) {
    assert.equal(share(b, [255, 0, 0]), 0, `${name}: no trim`);
    assert.ok(share(b, [0, 0, 255]) > 0.3 && share(b, [0, 0, 255]) < 0.9, `${name}: cloth ${share(b, [0, 0, 255]).toFixed(3)}`);
    assert.equal(b.alpha, null, name);
  }
  // the picture covers the cloth evenly: its sheets are laid out side by side at the cloth's own size, so a triangle's
  // share of the picture is its share of the cloth (nine in ten within 3 times of each other)
  const even = [];
  for (const id of ['necktie', 'ribbon']) {
    const p = makeGarment(body(), newRecipe(id)).parts[0], ratio = [];
    for (let k = 0; k < p.index.length; k += 3) {
      const [a, c, d] = [p.index[k], p.index[k + 1], p.index[k + 2]];
      const u = [0, 1, 2].map((q) => p.position[3 * c + q] - p.position[3 * a + q]), v = [0, 1, 2].map((q) => p.position[3 * d + q] - p.position[3 * a + q]);
      const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      const inUv = Math.abs((p.uv[2 * c] - p.uv[2 * a]) * (p.uv[2 * d + 1] - p.uv[2 * a + 1]) - (p.uv[2 * d] - p.uv[2 * a]) * (p.uv[2 * c + 1] - p.uv[2 * a + 1])) / 2;
      if (area > 2e-6) ratio.push(inUv / area);
    }
    ratio.sort((x, y) => x - y);
    const lo = ratio[Math.floor(ratio.length * 0.05)], hi = ratio[Math.floor(ratio.length * 0.95)];
    assert.ok(hi / lo < 3, `${id}: ${(hi / lo).toFixed(2)} times`);
    for (let i = 0; i < p.uv.length; i++) assert.ok(p.uv[i] >= 0 && p.uv[i] <= 1, id);
    even.push(`${id} ${(hi / lo).toFixed(2)}`);
  }
  t.diagnostic(`bakes: striped tie ${hash(striped)} (${striped.width}x${striped.height}), dotted bow ${hash(dotted)} (${dotted.width}x${dotted.height}); picture to cloth, 5th to 95th of its triangles: ${even.join(', ')} times`);
  assert.deepEqual([OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION], [4, 4]);
  assert.deepEqual([hash(striped), hash(dotted)], PINNED);
});

// Sewn cloth is not smooth: folds and edges narrower than a tie's rows and points are apart came through between them.
test('a tie and a bow lie over a narrow fold, a neckline\'s edge and a fold across, and stay as they were on a smooth chest', () => {
  const skin = () => [[0, 1]], knot = [0, 1.3], slope = (x, y) => 0.1 - 0.3 * Math.max(0, y - 1.2) - x * x;
  const over = (extra) => ({ z: (x, y) => slope(x, y) + extra(x, y), skin, knot });
  const down = (y0, y1, x0, h) => (x, y) => (y > y0 && y < y1 && Math.abs(x - x0) < 0.003 ? h : 0);
  const chests = {
    'a fold down it, between two of its points': over(down(1, 1.25, 0.006, 0.008)),
    'a fold across it, between two rows': over((x, y) => (Math.abs(y - 1.1535) < 0.003 ? 0.008 : 0)),
    'the edge of a neckline across the knot': over((x, y) => (y < 1.309 ? 0.02 : 0)),
  };
  // how far a chest stands before the faces that look forward, at places 2 mm apart
  const before = ({ verts, tris }, front) => {
    let most = 0;
    for (const tri of tris) {
      const [a, b, c] = tri.map((k) => verts[k].p), n = [0, 1, 2].map((k) => { const i = (k + 1) % 3, j = (k + 2) % 3; return (b[i] - a[i]) * (c[j] - a[j]) - (b[j] - a[j]) * (c[i] - a[i]); });
      if (n[2] < 0.7 * Math.hypot(...n)) continue;
      const N = Math.ceil(Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]))) / 0.002);
      for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) { const p = [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i + (c[k] - a[k]) * j) / N); most = Math.max(most, front.z(p[0], p[1]) - p[2]); }
    }
    return most;
  };
  const made = { tie: (f) => tieOf(f, { length: 0.62, flare: 0.5 }), bow: (f) => bowOf(f, { length: 0.62, flare: 0.6, tails: 0.55 }) };
  for (const [what, make] of Object.entries(made)) for (const [name, front] of Object.entries(chests)) assert.ok(before(make(front), front) < 0.0025, `${what}, ${name}: ${mm(before(make(front), front))} mm of it show`);
  // a smooth chest: each row of the blade as far forward as the chest is under it, and no further
  const smooth = over(() => 0), blade = made.tie(smooth).verts.filter((v) => v.p[1] < 1.19 && v.p[1] > 1.1);
  assert.ok(blade.length > 20);
  for (const { p } of blade) assert.ok(Math.abs(p[2] - 0.1) < 0.0016, `${mm(p[2] - 0.1)} mm off a flat chest`);
});
