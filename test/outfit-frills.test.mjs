// What hangs from a hem (src/outfit/build.js hangStrip): a frill sewn along it, and a petticoat showing below it. Each
// is a part of its own, a strip built on the skirt's own sweep carried on under the hem, gathered into folds whose
// number goes by the recipe's values alone, so the strip has the same vertices on every body. The values are optional:
// a recipe without them is the recipe it was, and builds what it built.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  HANG_NAMES, FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, toLegacy,
  outfitBody, makeGarment, buildValues, buildOutfit, needsBake, partLook, partLooks, bakePart, encodePng,
  outfitItem, outfitItems, recipeOfItem, rebuildFromDocument, bakesAny, OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, wornPieces, mergeWorn } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { fitWorn, shapedSkinning, specContextFor, specModelFor, makeSurface, nearest } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const WHITE = '#f4f1ea';
let SPEC, BODY, SKIN;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const skin = () => (SKIN ??= makeSurface(body().pos, body().index, { cell: 0.02 }));
const mk = (id, values = {}, look = undefined) => newRecipe(id, { values, look });
const codes = (list) => list.map((f) => f.code).sort();
const part = (g, name) => g.parts.find((p) => p.name === name);
const mm = (x) => `${(x * 1000).toFixed(2)} mm`;
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb)).digest('hex').slice(0, 16);
const at = (p, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];

// the swept part a strip hangs from, and its hem: the last ring of its 30 (65 vertices round, or with pleats as
// many as give each pleat the same columns)
const sweptOf = (g) => part(g, 'skirt') || part(g, 'panel');
const hemOf = (sw) => { const n = sw.count / 30; return [29 * n, n]; };
// how far a point is from a swept part's hem line
function offHem(sw, q) {
  let best = Infinity;
  const [HEM_AT, HEM_N] = hemOf(sw);
  for (let a = 0; a < HEM_N - 1; a++) {
    const A = at(sw, HEM_AT + a), B = at(sw, HEM_AT + a + 1);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1;
    const t = Math.min(1, Math.max(0, ((q[0] - A[0]) * u[0] + (q[1] - A[1]) * u[1] + (q[2] - A[2]) * u[2]) / l));
    best = Math.min(best, Math.hypot(q[0] - A[0] - u[0] * t, q[1] - A[1] - u[1] * t, q[2] - A[2] - u[2] * t));
  }
  return best;
}
// a strip's vertices by row: its row length is its UVs' first run of one v
function rowsOf(p) {
  let row = 1;
  while (row < p.count && p.uv[row * 2 + 1] === p.uv[1]) row++;
  return { row, rows: p.count / row };
}
// How a strip hangs: how far its second row is off the hem's line, how far below the hem it goes, how many folds its
// lower edge has (the times it turns from going out to coming in), and how far its lower edge goes up and down
function hanging(g, strip) {
  const sw = sweptOf(g), { row, rows } = rowsOf(strip);
  let seam = 0, top = -Infinity, low = Infinity, lowMax = -Infinity, hemY = 0;
  const [HEM_AT, HEM_N] = hemOf(sw);
  for (let a = 0; a < HEM_N; a++) hemY += sw.position[(HEM_AT + a) * 3 + 1] / HEM_N;
  for (let j = 0; j < row; j++) seam = Math.max(seam, offHem(sw, at(strip, row + j)));
  for (let i = 0; i < strip.count; i++) top = Math.max(top, strip.position[i * 3 + 1]);
  const last = (rows - 1) * row, rad = [];
  for (let j = 0; j < row; j++) {
    const q = at(strip, last + j);
    low = Math.min(low, q[1]); lowMax = Math.max(lowMax, q[1]);
    rad.push(Math.hypot(q[0], q[2]));
  }
  let folds = 0;
  for (let j = 1; j < row - 1; j++) if (rad[j] > rad[j - 1] && rad[j] >= rad[j + 1]) folds++;
  return { row, rows, seam, above: top - hemY, depth: hemY - low, scallop: lowMax - low, folds, hemY };
}
// a garment's cloth as one surface whose normals face away from the body, and how many of another's vertices lie
// outside it, straight out from it within 6 cm: what would show through (as ./outfit-layers.test.mjs measures)
function clothSurface(parts) {
  let nv = 0, nt = 0;
  for (const p of parts) { nv += p.count; nt += p.index.length; }
  const verts = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), tris = new Int32Array(nt);
  let v = 0, t = 0;
  for (const p of parts) {
    verts.set(p.position, v * 3);
    for (let i = 0; i < p.count; i++) {
      const k = i * 3, h = nearest(skin(), [p.position[k], p.position[k + 1], p.position[k + 2]], 0.3);
      // away from the body: by the skin near it, else away from the body's axis (a wide skirt's hem is far from any skin)
      const out = h && Math.abs(h.d) < 0.05 ? h.n : [p.position[k], 0, p.position[k + 2]];
      const s = out[0] * p.normal[k] + out[1] * p.normal[k + 1] + out[2] * p.normal[k + 2] < 0 ? -1 : 1;
      for (let c = 0; c < 3; c++) normals[(v + i) * 3 + c] = s * p.normal[k + c];
    }
    for (let i = 0; i < p.index.length; i++) tris[t + i] = p.index[i] + v;
    v += p.count; t += p.index.length;
  }
  return makeSurface(verts, tris, { normals, cell: 0.03 });
}
function showingThrough(innerParts, outerParts, { from = 0, by = 0.0005 } = {}) {
  const S = clothSurface(outerParts);
  let n = 0, most = 0;
  for (const p of innerParts) for (let i = from; i < p.count; i++) {
    const P = at(p, i), h = nearest(S, P, 0.06);
    if (!h) continue;
    const d = [P[0] - h.q[0], P[1] - h.q[1], P[2] - h.q[2]];
    const proj = d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2];
    if (proj > by && proj > 0.95 * Math.hypot(...d)) { n++; most = Math.max(most, proj); }
  }
  return { n, most };
}
const shaped = (e) => {
  const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
};

test('the vocabulary: a frill and a petticoat, the styles that take them, and that they are optional', () => {
  assert.deepEqual([...HANG_NAMES], ['frill', 'petticoat']);
  for (const k of HANG_NAMES) {
    assert.equal(FIELDS[k].optional, true, k);
    assert.deepEqual([FIELDS[k].type, FIELDS[k].min, FIELDS[k].max, FIELDS[k].default], ['number', 0, 1, 0], k);
  }
  const takes = (k) => ['top/regular', 'top/straps', 'top/loose', 'outer/jacket', 'outer/robe', 'dress/basic', 'apron/basic', 'skirt/basic', 'legs/trousers', 'legs/leggings', 'socks/basic', 'footwear/shoe', 'gloves/basic', 'headwear/beanie']
    .filter((s) => fieldsOf(...s.split('/')).includes(k));
  // an apron's panel takes a frill along its hem; nothing shows under it but the skirt it is worn over
  assert.deepEqual(takes('frill'), ['dress/basic', 'apron/basic', 'skirt/basic']);
  assert.deepEqual(takes('petticoat'), ['dress/basic', 'skirt/basic']);
  // the two colours are the look's, and optional
  const colours = RECIPE_SCHEMA.properties.look.properties.colors;
  for (const k of HANG_NAMES) { assert.ok(colours.properties[k], k); assert.ok(!colours.required.includes(k), k); }
});

test('a recipe holds a frill or a petticoat only once it is set; without them it is the recipe it was', () => {
  const plain = newRecipe('dress');
  for (const k of HANG_NAMES) assert.equal(k in plain.values, false, k);
  assert.deepEqual(checkRecipe(plain), []);
  for (const k of HANG_NAMES) assert.equal(k in buildValues(plain), false, k);
  const r = mk('dress', { frill: 0.5, petticoat: 0.25 }, { colors: { frill: '#223355', petticoat: WHITE } });
  assert.deepEqual(checkRecipe(r), []);
  assert.deepEqual([r.values.frill, r.values.petticoat, r.look.colors.frill, r.look.colors.petticoat], [0.5, 0.25, '#223355', WHITE]);
  assert.equal(new Validator(structuredClone(RECIPE_SCHEMA), '2020-12', false).validate(r).valid, true);
  assert.deepEqual(codes(checkRecipe({ ...r, values: { ...r.values, frill: 1.5 } })), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe({ ...r, values: { ...r.values, petticoat: -0.1 } })), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe({ ...r, look: { ...r.look, colors: { ...r.look.colors, frill: 'white' } } })), ['outfit.schema']);
  // styles that take none refuse them: trousers have no hem a frill hangs from, and an apron has no petticoat
  const pants = newRecipe('pants'), apron = newRecipe('apron');
  assert.deepEqual(codes(checkRecipe({ ...pants, values: { ...pants.values, frill: 0.5 } })), ['outfit.value-unused']);
  assert.deepEqual(codes(checkRecipe({ ...apron, values: { ...apron.values, petticoat: 0.5 } })), ['outfit.value-unused']);
  assert.deepEqual(checkRecipe({ ...apron, values: { ...apron.values, frill: 0.5 } }), []);
  // the first generator has neither: they stay behind
  for (const k of HANG_NAMES) assert.equal(k in toLegacy(r), false, k);
});

test('a look for each part: a frill takes the hem\'s trim and lines, a petticoat none; both are painted for their folds', () => {
  const look = newRecipe('dress', { look: { colors: { frill: '#223355', petticoat: WHITE }, trimWidth: 0.01, pattern: { type: 'plaid', scale: 1, image: null },
    closure: { type: 'buttons', color: '#111111' }, belt: { color: '#111111', width: 0.03, buckle: null }, bow: '#b23a48', stripes: { color: '#ffffff', count: 2, at: ['hem', 'waist', 'neck'] } } }).look;
  const frill = partLook(look, 'frill'), petti = partLook(look, 'petticoat');
  for (const own of [frill, petti]) {
    assert.deepEqual([own.closure, own.belt, own.bow], [null, null, null]);
    assert.equal(own.pattern.type, 'none');
    assert.equal(own.gathers, true);
    assert.equal(needsBake(own), true);
  }
  assert.equal(frill.colors.base, '#223355');
  assert.deepEqual(frill.stripes.at, ['hem']);
  assert.equal('trimAt' in frill, false); // every edge it has: its hem, and an apron's frill its sides
  assert.deepEqual(partLook({ ...look, trimAt: ['neck', 'hem', 'side'] }, 'frill').trimAt, ['hem', 'side']);
  assert.equal(petti.colors.base, WHITE);
  assert.deepEqual([petti.trimAt, petti.stripes], [[], null]);
  // without a colour of its own it is the garment's cloth, pattern and all
  const plain = partLook({ ...look, colors: { base: look.colors.base, pattern: look.colors.pattern, trim: look.colors.trim } }, 'frill');
  assert.deepEqual([plain.colors.base, plain.pattern.type], [look.colors.base, 'plaid']);
  // the hem is the frill's: the skirt it hangs from takes no trim there and no lines; a petticoat takes no edge
  const withFrill = partLooks({ ...look, trimAt: ['hem', 'waist'] }, [{ name: 'shell' }, { name: 'skirt' }, { name: 'frill' }, { name: 'petticoat' }]);
  assert.deepEqual(withFrill.map((l) => l.trimAt), [['waist'], ['waist'], ['hem'], []]);
  assert.deepEqual(withFrill.map((l) => l.stripes?.at ?? null), [['waist', 'neck'], ['waist', 'neck'], ['hem'], null]);
  assert.equal(withFrill[1].gathers, undefined);
  const withPetti = partLooks({ ...look, trimAt: ['hem', 'waist'] }, [{ name: 'skirt' }, { name: 'petticoat' }]);
  assert.deepEqual(withPetti.map((l) => l.trimAt), [['hem', 'waist'], []]);
  // a garment with either always has a painted part, flat cloth or not
  const flat = { colors: { base: '#2b2b33', pattern: '#2b2b33', trim: '#2b2b33' }, trimWidth: 0 };
  assert.equal(bakesAny(mk('dress', {}, flat)), false);
  assert.equal(bakesAny(mk('dress', { frill: 0.5 }, flat)), true);
  assert.equal(bakesAny(mk('skirt', { petticoat: 0.5 }, flat)), true);
  assert.equal(bakesAny(mk('dress', { frill: 0, petticoat: 0 }, flat)), false);
});

test('with no frill and no petticoat asked for, a garment is built as it was', { skip: noSpec }, () => {
  for (const id of ['dress', 'skirt', 'apron']) {
    const a = makeGarment(body(), newRecipe(id)), b = makeGarment(body(), mk(id, { frill: 0, ...(id === 'apron' ? {} : { petticoat: 0 }) }));
    assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), id);
    a.parts.forEach((p, k) => {
      for (const key of ['position', 'normal', 'uv', 'joints', 'weights', 'index']) assert.deepEqual(b.parts[k][key], p[key], `${id} ${p.name} ${key}`);
      assert.deepEqual(b.parts[k].edges, p.edges, `${id} ${p.name} edges`);
    });
  }
});

test('a frill hangs from the hem as a part of its own, gathered, and the hem is its edge; a petticoat shows below it', { skip: noSpec }, (t) => {
  const cases = [
    ['dress, frill', 'dress', { frill: 0.5 }], ['dress, frill and petticoat', 'dress', { frill: 0.5, petticoat: 0.5 }], ['skirt, shallow frill', 'skirt', { frill: 0 + 0.01 }],
    ['skirt, petticoat', 'skirt', { petticoat: 1 }], ['straight short skirt, petticoat', 'skirt', { petticoat: 0.6, flare: 0, length: 0.3 }],
    ['pleated skirt, deep frill', 'skirt', { frill: 1, pleats: 12, pleatShape: 'soft', waistband: 0 }], ['ruffled dress, frill and petticoat', 'dress', { ruffle: 1, frill: 0.4, petticoat: 0.4 }],
    ['apron, frill', 'apron', { frill: 0.5 }],
  ];
  for (const [name, id, values] of cases) {
    const r = mk(id, values), g = makeGarment(body(), r), alone = makeGarment(body(), newRecipe(id, { values: Object.fromEntries(Object.entries(values).filter(([k]) => !HANG_NAMES.includes(k))) }));
    const sw = sweptOf(g), names = HANG_NAMES.filter((k) => values[k] > 0);
    assert.deepEqual(g.parts.map((p) => p.name), [...alone.parts.map((p) => p.name), ...names], name);
    // the garment itself is as it is without them, but for the hem a frill takes
    alone.parts.forEach((p, k) => assert.deepEqual(g.parts[k].position, p.position, `${name}: ${p.name} is where it was`));
    if (values.frill) assert.ok(sw.edges.hem.every((x) => x === 1), `${name}: the skirt's hem takes no trim`);
    else assert.deepEqual(sw.edges.hem, sweptOf(alone).edges.hem, name);
    const full = { frill: values.frill ? 0.02 + 0.06 * values.frill : 0, petticoat: values.petticoat ? 0.015 + 0.045 * values.petticoat : 0 };
    for (const k of names) {
      const p = part(g, k), h = hanging(g, p), want = k === 'frill' ? full.frill : full.frill + full.petticoat;
      t.diagnostic(`${name}: ${k} ${p.count} vertices in ${h.rows} rows of ${h.row}, ${h.folds} folds; ${mm(h.seam)} off the hem's line, ${mm(h.above)} above it, ${mm(h.depth)} below (asked ${mm(want)}), its edge up and down by ${mm(h.scallop)}`);
      assert.equal(p.count, h.rows * h.row, `${name} ${k}`);
      assert.equal((h.row - 1) % 4, 0, `${name} ${k}: four columns a fold`);
      // a frill's folds are all at its lower edge, each a turn out and back; a petticoat's lie between them
      // (a ruffled hem's own wave, 14 mm deep where a frill's fold is 9 and a petticoat's 4, hides some of them from
      // this count: there (and on an apron, whose hem ruffles as it comes) it is only never more)
      if (r.values.ruffle) assert.ok(h.folds <= (h.row - 1) / 4 && h.folds > (h.row - 1) / 8, `${name} ${k}: ${h.folds} folds`);
      else assert.equal(h.folds, (h.row - 1) / 4, `${name} ${k}: folds`);
      assert.ok(h.rows >= 4 && h.rows <= 10, `${name} ${k}: ${h.rows} rows`);
      // it starts just above the hem, behind the cloth, and a frill meets the hem's line (a petticoat stays behind it)
      assert.ok(h.above > 0.001 && h.above < 0.0035, `${name} ${k}: ${mm(h.above)} above the hem`);
      if (k === 'frill') assert.ok(h.seam < 0.0002, `${name}: ${mm(h.seam)} off the hem`);
      else assert.ok(h.seam > 0.002 && h.seam < 0.0045, `${name}: a petticoat is ${mm(h.seam)} behind the hem`);
      // as deep as asked, a little less where the cloth leans out
      assert.ok(h.depth > want * 0.8 && h.depth <= want + 0.0005, `${name} ${k}: ${mm(h.depth)} deep, asked ${mm(want)}`);
      assert.ok(h.scallop > 0.0001 && h.scallop < 0.012, `${name} ${k}: its edge goes up and down by ${mm(h.scallop)}`);
      // its edge is the hem (and an apron's frill ends at the sides). A petticoat knows its lower edge too, for a lace
      // edge alone: its look takes no trim and no lines there (the look test above, and outfit-lace.test.mjs)
      assert.deepEqual(Object.keys(p.edges), id === 'apron' ? ['hem', 'side'] : ['hem'], `${name} ${k}`);
      if (k === 'frill') {
        const E = p.edges.hem, last = (h.rows - 1) * h.row;
        for (let j = 0; j < h.row; j++) { assert.ok(E[last + j] === 0, `${name}: the lower edge`); assert.ok(E[j] > full.frill * 0.9, `${name}: the seam is ${mm(E[j])} from it`); }
      }
      assert.deepEqual(p.frame, {}, `${name} ${k}: no painted detail stands on it`);
      assert.ok(p.folds.count === (h.row - 1) / 4 && [1, -1].includes(p.folds.turn), `${name} ${k}`);
      // outside the skin, and no vertex of it weighted to anything but the hips and the legs
      let off = Infinity;
      for (let i = 0; i < p.count; i++) { const s = nearest(skin(), at(p, i), 0.2); if (s) off = Math.min(off, (at(p, i)[0] - s.q[0]) * s.n[0] + (at(p, i)[1] - s.q[1]) * s.n[1] + (at(p, i)[2] - s.q[2]) * s.n[2]); }
      assert.ok(off > 0.002, `${name} ${k}: ${mm(off)} outside the skin`);
    }
    // a petticoat is behind the frill wherever the frill covers it: nothing of it shows through
    if (values.frill && values.petticoat) {
      const through = showingThrough([part(g, 'petticoat')], [part(g, 'frill')]);
      t.diagnostic(`${name}: ${through.n} petticoat vertices through the frill`);
      assert.equal(through.n, 0, name);
    }
  }
  // its folds go by the values alone: longer and fuller skirts have more, between 24 and 120 round
  const foldsOf = (values) => part(makeGarment(body(), mk('skirt', { frill: 0.5, ...values })), 'frill').folds.count;
  const few = foldsOf({ length: 0, flare: 0 }), some = foldsOf({ length: 0.5, flare: 0.5 }), most = foldsOf({ length: 1, flare: 1 });
  t.diagnostic(`folds round a skirt: ${few} short and straight, ${some} at the middle, ${most} long and full`);
  assert.ok(few >= 24 && few < some && some < most && most === 120);
  // and on a floor-length skirt, what hangs from the hem stops short of the floor
  const long = makeGarment(body(), mk('skirt', { length: 1, flare: 1, frill: 1, petticoat: 1 }));
  let floor = Infinity, low = Infinity;
  for (let i = 1; i < body().pos.length; i += 3) floor = Math.min(floor, body().pos[i]);
  for (const k of HANG_NAMES) for (let i = 1; i < part(long, k).position.length; i += 3) low = Math.min(low, part(long, k).position[i]);
  t.diagnostic(`a floor-length skirt's petticoat ends ${mm(low - floor)} above the floor`);
  assert.ok(low - floor > 0.005 && low - floor < 0.03);
});

test('built on a reshaped body, a frill and a petticoat keep their vertices, triangles and UVs, and hang from the hem there', { skip: noSpec }, (t) => {
  for (const [label, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.physique': 1, 'body.bustSize': 1 }], ['tall', { 'body.height': 1 }], ['short', { 'body.height': -1 }]]) {
    const on = shaped(e);
    for (const [id, values] of [['dress', { frill: 0.5, petticoat: 0.5 }], ['skirt', { length: 1, flare: 0.6, frill: 1, petticoat: 1 }], ['apron', { frill: 0.4 }]]) {
      const r = mk(id, values), a = makeGarment(body(), r), b = makeGarment(body(), r, { on });
      assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), `${label} ${id}`);
      for (const k of HANG_NAMES.filter((x) => values[x])) {
        const p = part(a, k), q = part(b, k);
        assert.equal(q.count, p.count, `${label} ${id} ${k}: vertices`);
        assert.deepEqual(q.index, p.index, `${label} ${id} ${k}: triangles`);
        assert.deepEqual(q.uv, p.uv, `${label} ${id} ${k}: UVs`);
        assert.deepEqual(q.folds, p.folds, `${label} ${id} ${k}: folds`);
        assert.ok(!q.position.every((x, i) => x === p.position[i]), `${label} ${id} ${k}: it moved`);
        const h = hanging(b, q);
        t.diagnostic(`${label}, ${id}: ${k} ${mm(h.seam)} off the hem's line, ${mm(h.depth)} below it`);
        if (k === 'frill') assert.ok(h.seam < 0.0002, `${label} ${id}: ${mm(h.seam)} off the hem`);
        assert.ok(h.depth > 0.008, `${label} ${id} ${k}`);
      }
    }
  }
});

test('worn in layers: what hangs from a hem goes where the hem goes, and an apron or a robe over it clears it', { skip: noSpec }, (t) => {
  const dress = mk('dress', { frill: 0.6, petticoat: 0.6 }), apron = mk('apron', { length: 0.7, frill: 0.5 }), robe = mk('robe', { length: 0.75 });
  // over what is under it: a short straight skirt with a petticoat over leggings and over wide trousers
  for (const [name, rs] of [['skirt over leggings', [newRecipe('leggings'), mk('skirt', { flare: 0, length: 0.3, petticoat: 0.6, frill: 0.3 })]], ['skirt over trousers', [mk('pants', { fit: 0.9, flare: 0.5 }), mk('skirt', { flare: 0, length: 0.35, petticoat: 0.6, frill: 0.3 })]], ['frilled dress over a top and trousers', [newRecipe('longsleeve'), newRecipe('pants'), dress]]]) {
    const built = buildOutfit(body(), rs), g = built[rs.length - 1], alone = makeGarment(body(), rs[rs.length - 1]);
    assert.ok(g.cleared.moved > 0, `${name}: it was moved to clear what is under it`);
    for (const k of HANG_NAMES) {
      const p = part(g, k), h = hanging(g, p), h0 = hanging(alone, part(alone, k));
      const moved = p.position.reduce((m, x, i) => Math.max(m, Math.abs(x - part(alone, k).position[i])), 0);
      const under = built.slice(0, -1).map((u) => showingThrough(u.parts, [p]));
      t.diagnostic(`${name}: ${k} moved by up to ${mm(moved)}; ${mm(h.seam)} off the hem's line (alone ${mm(h0.seam)}); ${under.map((u) => u.n).join(', ')} vertices of what is under it showing through`);
      // its first rows are where the hem is, as when it is worn alone
      assert.ok(Math.abs(h.seam - h0.seam) < 0.0002, `${name} ${k}: ${mm(h.seam)} off the hem, alone ${mm(h0.seam)}`);
      for (const u of under) assert.equal(u.n, 0, `${name} ${k}: nothing under it shows through`);
    }
    // and the petticoat is still behind the frill
    assert.equal(showingThrough([part(g, 'petticoat')], [part(g, 'frill')]).n, 0, name);
  }
  // under an apron and under a robe: they are built to clear the frilled dress, frill and all
  for (const [name, rs] of [['apron over the dress', [dress, apron]], ['robe over the dress', [dress, robe]], ['apron and robe over the dress', [dress, apron, robe]]]) {
    const built = buildOutfit(body(), rs);
    for (let k = 1; k < rs.length; k++) {
      assert.ok(built[k].cleared.moved > 0, `${name}: ${rs[k].family} was moved`);
      for (let j = 0; j < k; j++) {
        const through = showingThrough(built[j].parts, built[k].parts);
        t.diagnostic(`${name}: ${rs[j].family} through ${rs[k].family}: ${through.n} vertices, by up to ${mm(through.most)}`);
        assert.ok(through.n <= (rs[j].family === 'apron' ? 6 : 0), `${name}: ${through.n} of ${rs[j].family} through ${rs[k].family}`);
      }
    }
    // the apron's own frill hangs from the apron's hem where that was pushed to
    if (rs.includes(apron)) { const g = built[rs.indexOf(apron)], h = hanging(g, part(g, 'frill')); assert.ok(h.seam < 0.0002, `${name}: the apron's frill ${mm(h.seam)} off its hem`); }
  }
});

test('the bake: the shade of the folds is painted, the same bytes each time; a frill\'s trim follows its lower edge', { skip: noSpec }, (t) => {
  const r = mk('dress', { frill: 0.5, petticoat: 0.5 }, { colors: { base: '#2b2b33', frill: '#c9d6e8', petticoat: WHITE, trim: '#b23a48' }, trimWidth: 0.006, trimAt: ['hem'] });
  const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
  assert.deepEqual(g.parts.map((p) => p.name), ['shell', 'skirt', 'frill', 'petticoat']);
  // the cloth is flat: its hem is the frill's now, and the frill and the petticoat are painted
  assert.deepEqual(looks.map(needsBake), [false, false, true, true]);
  const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const count = (b, test) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (test(b.rgb[i], b.rgb[i + 1], b.rgb[i + 2])) n++; return n; };
  const near = (c, tol = 3) => (x, y, z) => Math.abs(x - c[0]) <= tol && Math.abs(y - c[1]) <= tol && Math.abs(z - c[2]) <= tol;
  const hashes = [];
  for (const k of [2, 3]) {
    const p = g.parts[k], b = bakePart(p, looks[k]), own = rgbOf(looks[k].colors.base), all = b.width * b.height;
    const plain = count(b, near(own)), trim = count(b, near(rgbOf('#b23a48'), 12));
    // shaded texels are the part's colour, darker: every channel at or under its own
    const shaded = count(b, (x, y, z) => x < own[0] - 3 && y < own[1] - 3 && z < own[2] - 3 && x > own[0] * 0.55 && z > own[2] * 0.6);
    t.diagnostic(`${p.name}: ${b.width}x${b.height}, ${(plain / all * 100).toFixed(0)} % its own colour, ${(shaded / all * 100).toFixed(0)} % shaded, ${(trim / all * 100).toFixed(0)} % trim`);
    assert.ok(plain > all * 0.25 && shaded > all * 0.15, `${p.name}: ${plain} plain, ${shaded} shaded of ${all}`);
    if (p.name === 'frill') assert.ok(trim > all * 0.03 && trim < all * 0.3, `the frill's trim: ${trim} of ${all}`);
    else assert.equal(trim, 0, 'a petticoat has no trim');
    assert.equal(pngHash(bakePart(p, looks[k])), pngHash(b), `${p.name}: the same bytes again`);
    hashes.push(pngHash(b));
  }
  t.diagnostic(`bakes: ${hashes.join(' ')}`);
  // pinned: a browser's page and the Mac app's paint these bytes too (2026-12-08; no sine in the bake itself, ./bake.js).
  // The frill's moved with builder 3, which hangs it from a skirt whose rings are where the body is, and was read
  // in both again.
  assert.deepEqual(hashes, ['f770d9beaa6233de', '9f41e4ae53cfd776']);
  // without the mark a part's look carries (partLook), nothing is shaded: a skirt's own cloth has no folds painted
  const flatLook = { ...looks[2], trimAt: [] };
  delete flatLook.gathers;
  const unshaded = bakePart(g.parts[2], flatLook), own = rgbOf('#c9d6e8');
  assert.equal(count(unshaded, (x, y, z) => x < own[0] - 3 && y < own[1] - 3 && z < own[2] - 3 && x > own[0] * 0.55 && z > own[2] * 0.6), 0);
});

test('an item with a frill and a petticoat checks clean, keeps its recipe, and is built again from it on a reshaped body', { skip: noSpec }, async (t) => {
  const maid = mk('dress', { sleeve: 0.3, puff: 0.8, collar: 'round', cuff: 'band', cuffSize: 0.3, frill: 0.5, petticoat: 0.5 }, { colors: { base: '#2b2b33', collar: WHITE, cuff: WHITE, petticoat: WHITE }, trimAt: [] });
  const { bytes, item, built } = await outfitItem(spec(), maid, { meta: META, body: body() });
  assert.deepEqual(await checkItem(bytes), []);
  t.diagnostic(`a plain dress with a collar, cuffs, a frill and a petticoat: ${(bytes.length / 1024).toFixed(0)} KB`);
  assert.ok(bytes.length < 400 * 1024, `${bytes.length} bytes`);
  const { json } = parseGlb(item.entries.get('model.glb'));
  assert.deepEqual(built.parts.map((p) => p.name), ['shell', 'skirt', 'collar', 'cuff', 'frill', 'petticoat']);
  // the cloth, the collar and the cuffs flat; the frill and the petticoat each a texture of its own
  const prims = json.meshes[0].primitives;
  assert.deepEqual(prims.map((p) => !!json.materials[p.material].pbrMetallicRoughness.baseColorTexture), [false, false, false, false, true, true]);
  assert.equal(json.images.length, 2);
  const doc = await recipeOfItem(await readItem(bytes));
  assert.deepEqual([doc.builder, doc.bake], [OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION]);
  assert.deepEqual([doc.recipe.values.frill, doc.recipe.values.petticoat, doc.build.values.frill, doc.build.values.petticoat], [0.5, 0.5, 0.5, 0.5]);
  const again = rebuildFromDocument(body(), doc);
  assert.deepEqual(again.parts.map((p) => p.name), built.parts.map((p) => p.name));
  again.parts.forEach((p, k) => assert.deepEqual(p.position, built.parts[k].position, p.name));

  // worn on a reshaped character it is built again from its recipe, alone and under an apron with a frill of its own
  const apron = mk('apron', { length: 0.4, frill: 0.4 });
  // (an apron is a body accessory worn over other clothes: built again too, its bib, its panel and the panel's frill,
  // FITTING.md §5.8; until then it followed its bones)
  for (const [name, recipes, counts] of [['the dress', [maid], [6]], ['the dress under an apron', [maid, apron], [6, 3]], ['a skirt with a petticoat', [mk('skirt', { petticoat: 0.5 }, { colors: { petticoat: WHITE } })], [2]]]) {
    const methods = recipes.map(() => 'recipe');
    const made = await outfitItems(spec(), recipes, { meta: META, body: body() });
    const b = createBundle({ avatar: spec() });
    for (const m of made) { assert.deepEqual(await checkItem(m.bytes), [], name); const { id } = await addItem(b, m.bytes); await putOn(b, id); }
    const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
    const items = [];
    for (const x of w.items) items.push({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) });
    const fit = (e) => fitWorn(merged.json, merged.bin, items, { body: setEdits(newEdits(), Object.entries(e)).body }, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map() });
    const still = fit({});
    assert.deepEqual(still.items.map((x) => x.method).sort(), methods, name);
    assert.equal(still.accessors.size, counts.reduce((s, x) => s + x, 0), name);
    for (const [acc, e] of still.accessors) assert.deepEqual(e.pos, readAccessor(merged.json, merged.bin, acc), `${name}: on Spec the positions are the item's own`);
    for (const e of [{ 'body.slender': 1, 'body.waistSize': -1 }, { 'body.height': -1 }]) {
      const fitted = fit(e);
      assert.deepEqual(fitted.items.map((x) => x.method).sort(), methods, name);
      let moved = 0;
      for (const [acc, x] of fitted.accessors) { const was = readAccessor(merged.json, merged.bin, acc); assert.equal(x.pos.length, was.length, name); for (let k = 0; k < was.length; k++) if (Math.abs(x.pos[k] - was[k]) > 1e-4) { moved++; break; } }
      assert.equal(moved, still.accessors.size, `${name}: every part moved with the body`);
    }
  }
});
