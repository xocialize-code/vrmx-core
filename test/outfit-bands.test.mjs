// Collars and cuffs (src/outfit/build.js bandsOf): a band on an edge of a garment's shell, made from the body's own
// skin so it keeps its weights and UVs. Two ways: past the edge (a stand collar, a band cuff: the strip of skin just
// beyond the shell's cut, joined to it vertex for vertex), and turned back over it (a flat or round collar, a
// turned-back cuff: the shell's own cloth within a width of the edge, lifted off it and folded at the edge). The
// values are optional: a recipe without them is the recipe it was, and builds what it built.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  COLLARS, CUFFS, BAND_NAMES, FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, toLegacy,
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
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// the garments the tests build: a dress with a white round collar and band cuffs on puffed sleeves, and the rest
const CASES = {
  'dress, flat collar, band cuffs': ['dress', { sleeve: 0.3, puff: 0.8, collar: 'flat', cuff: 'band', cuffSize: 0.3 }],
  'dress, round collar, band cuffs': ['dress', { sleeve: 0.3, puff: 0.8, collar: 'round', cuff: 'band', cuffSize: 0.3 }],
  'shirt, flat collar, band cuffs': ['shirt', { collar: 'flat', cuff: 'band', cuffSize: 0.6 }],
  'shirt, wide flat collar, turned cuffs': ['shirt', { collar: 'flat', collarSize: 1, cuff: 'turned', cuffSize: 0.5 }],
  'long sleeves, stand collar, turned cuffs': ['longsleeve', { neckDepth: 0, collar: 'stand', cuff: 'turned', cuffSize: 0.5 }],
  'T-shirt, tall stand collar': ['tshirt', { collar: 'stand', collarSize: 1 }],
  'jacket, turned cuffs': ['jacket', { cuff: 'turned', cuffSize: 0.8 }],
  'robe, turned cuffs': ['robe', { cuff: 'turned', cuffSize: 1 }],
};
const HOW = { stand: 'past', flat: 'turned', round: 'turned', band: 'past', turned: 'turned' };

const at = (p, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];
const placeKey = (p, i) => `${p.position[i * 3]}_${p.position[i * 3 + 1]}_${p.position[i * 3 + 2]}`;
// a part's open boundary: the vertices on an edge only one triangle uses, its vertices welded by place (a part
// has one vertex for each UV a place has)
function boundary(p) {
  const id = new Map(), of = [];
  for (let i = 0; i < p.count; i++) { const k = placeKey(p, i); if (!id.has(k)) id.set(k, id.size); of.push(id.get(k)); }
  const uses = new Map();
  for (let t = 0; t < p.index.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = of[p.index[t + c]], b = of[p.index[t + (c + 1) % 3]], k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  const on = new Set();
  for (const [k, n] of uses) if (n === 1) for (const x of k.split('_')) on.add(+x);
  const out = [];
  for (let i = 0; i < p.count; i++) if (on.has(of[i])) out.push(i);
  return out;
}
// How a band sits on its shell: the vertices of its open boundary that are on its free edge, on the shell's own
// vertices (a seam) and neither (a fold), how far the fold and the whole band stand off the shell's cloth, and how
// far outside the skin it is
function sitting(g, band, onSkin = skin()) {
  const shell = g.parts[0], E = band.edges[Object.keys(band.edges)[0]];
  const places = new Set();
  for (let i = 0; i < shell.count; i++) places.add(placeKey(shell, i));
  const S = makeSurface(shell.position, shell.index, { cell: 0.02 });
  const out = { free: 0, seam: 0, fold: 0, foldOff: 0, min: Infinity, max: 0, skin: Infinity, shared: 0 };
  for (const i of boundary(band)) {
    if (E[i] < 1e-6) out.free++;
    else if (places.has(placeKey(band, i))) out.seam++;
    else { out.fold++; out.foldOff = Math.max(out.foldOff, Math.abs(nearest(S, at(band, i), 0.05)?.d ?? 1)); }
  }
  for (let i = 0; i < band.count; i++) {
    const q = at(band, i);
    if (places.has(placeKey(band, i))) { out.shared++; continue; }
    const s = nearest(S, q, 0.1), h = nearest(onSkin, q, 0.1);
    // outside the shell's cloth is positive: its normals face away from the body
    if (s) { const d = (q[0] - s.q[0]) * s.n[0] + (q[1] - s.q[1]) * s.n[1] + (q[2] - s.q[2]) * s.n[2]; out.min = Math.min(out.min, d); out.max = Math.max(out.max, d); }
    if (h) out.skin = Math.min(out.skin, (q[0] - h.q[0]) * h.n[0] + (q[1] - h.q[1]) * h.n[1] + (q[2] - h.q[2]) * h.n[2]);
  }
  return out;
}

test('the vocabulary: collars and cuffs, the styles that take them, and that they are optional', () => {
  assert.deepEqual([...COLLARS], ['none', 'stand', 'flat', 'round']);
  assert.deepEqual([...CUFFS], ['none', 'band', 'turned']);
  assert.deepEqual([...BAND_NAMES], ['collar', 'cuff']);
  const four = ['collar', 'collarSize', 'cuff', 'cuffSize'];
  for (const k of four) assert.equal(FIELDS[k].optional, true, k);
  // nothing else is optional but a hood (./outfit-hood.test.mjs), what hangs from a hem
  // (./outfit-frills.test.mjs), a band's side (./outfit-accessories.test.mjs), a skirt's slit
  // (./outfit-slit.test.mjs), how a top is worn (./outfit-tuck.test.mjs; over a top, ./outfit-overtop.test.mjs) and how a leg garment is worn with footwear
  // (./outfit-shod.test.mjs), underwear's and swimwear's cover, gore, cut, straps and strap width (./outfit-inner.test.mjs), and a
  // robe's V, where its skirt starts and its flare behind (./outfit-robe-vee.test.mjs): every
  // value a recipe had before is still held by every recipe
  assert.deepEqual(Object.keys(FIELDS).filter((k) => FIELDS[k].optional), ['pleatShape', 'waistband', ...four, 'hood', 'hoodSize', 'frill', 'petticoat', 'side', 'tails', 'lens', 'swing', 'vee', 'drop', 'backFlare', 'slit', 'slitSize', 'legTuck', 'overTop', 'tuck', 'cover', 'gore', 'cut', 'straps', 'strapWidth', 'sway']);
  const has = (family, style) => four.filter((k) => fieldsOf(family, style).includes(k));
  assert.deepEqual(has('top', 'regular'), four);
  assert.deepEqual(has('top', 'loose'), four);
  assert.deepEqual(has('dress', 'basic'), four);
  // a jacket and a robe take a collar too: on an open front it goes on down the front as lapels
  // (./outfit-lapels.test.mjs)
  assert.deepEqual(has('outer', 'jacket'), four);
  assert.deepEqual(has('outer', 'robe'), four);
  for (const [family, style] of [['top', 'straps'], ['apron', 'basic'], ['legs', 'trousers'], ['skirt', 'basic'], ['socks', 'basic'], ['footwear', 'boot'], ['gloves', 'basic'], ['headwear', 'beanie']]) {
    assert.deepEqual(has(family, style), [], `${family} ${style}`);
  }
});

test('a recipe holds a collar or cuffs only once they are set; without them it is the recipe it was', () => {
  const v = new Validator(JSON.parse(JSON.stringify(RECIPE_SCHEMA)), '2020-12', false);
  const plain = newRecipe('shirt');
  for (const k of ['collar', 'collarSize', 'cuff', 'cuffSize']) assert.equal(k in plain.values, false, k);
  assert.deepEqual(checkRecipe(plain), []);
  assert.equal(plain.version, 1);
  const set = mk('shirt', { collar: 'flat', cuff: 'band', cuffSize: 0.3 }, { colors: { collar: WHITE, cuff: WHITE } });
  assert.equal(set.version, 1);
  assert.deepEqual([set.values.collar, set.values.cuff, set.values.cuffSize, 'collarSize' in set.values], ['flat', 'band', 0.3, false]);
  assert.deepEqual(checkRecipe(set), []);
  assert.ok(v.validate(set).valid);
  assert.ok(v.validate(plain).valid);
  // what is wrong, in words
  assert.deepEqual(codes(checkRecipe(mk('shirt', { collar: 'frilled' }))), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe(mk('shirt', { cuffSize: 1.5 }))), ['outfit.value-range']);
  const tank = newRecipe('tank');
  tank.values.collar = 'flat';
  assert.deepEqual(codes(checkRecipe(tank)), ['outfit.value-unused']);
  const skirt = newRecipe('skirt');
  skirt.values.collar = 'stand';
  assert.deepEqual(codes(checkRecipe(skirt)), ['outfit.value-unused']);
  assert.deepEqual(codes(checkRecipe(mk('shirt', {}, { colors: { collar: 'white' } }))), ['outfit.schema']);
  // the values a build is made from: none of the four unless set, so an item written before them reads the same
  assert.deepEqual(Object.keys(buildValues(plain)).filter((k) => FIELDS[k].optional), []);
  assert.deepEqual([buildValues(set).collar, buildValues(set).cuff, buildValues(set).cuffSize], ['flat', 'band', 0.3]);
  // the first generator has neither
  const legacy = toLegacy(set);
  for (const k of ['collar', 'collarSize', 'cuff', 'cuffSize']) assert.equal(k in legacy, false, k);
});

test('a look for each part: a band takes its own colour, the trim and lines of its own edge, and none of the front\'s details', () => {
  const look = {
    ...newRecipe('shirt').look, colors: { base: '#335577', pattern: '#ffffff', trim: '#112233', collar: WHITE },
    pattern: { type: 'plaid', scale: 1, image: null }, trimAt: ['neck', 'hem', 'cuff'], stripes: { color: '#ffffff', count: 2, at: ['neck', 'hem'] },
    closure: { type: 'buttons', color: '#ffffff' }, belt: { color: '#000000', width: 0.03, buckle: null }, bow: '#aa0000',
  };
  for (const name of ['shell', 'skirt', 'sleeve']) assert.equal(partLook(look, name), look, name);
  const collar = partLook(look, 'collar'), cuff = partLook(look, 'cuff');
  // the collar has a colour of its own: plain cloth in it
  assert.equal(collar.colors.base, WHITE);
  assert.equal(collar.pattern.type, 'none');
  assert.equal(collar.print.mode, 'off');
  assert.deepEqual(collar.trimAt, ['neck']);
  assert.deepEqual(collar.stripes.at, ['neck']);
  // the cuffs have none: the garment's cloth, pattern and all
  assert.equal(cuff.colors.base, '#335577');
  assert.equal(cuff.pattern.type, 'plaid');
  assert.deepEqual(cuff.trimAt, ['cuff']);
  assert.equal(cuff.stripes, null);
  for (const l of [collar, cuff]) assert.deepEqual([l.closure, l.belt, l.bow, 'placket' in l], [null, null, null, false]);
  // the look itself is left as it was
  assert.equal(look.closure.type, 'buttons');
  assert.deepEqual(look.trimAt, ['neck', 'hem', 'cuff']);
  // a look that names no edges trims every edge, a band's too; a band of plain cloth with no trim needs no texture
  const { trimAt: _, ...every } = look;
  assert.equal('trimAt' in partLook(every, 'collar'), false);
  assert.equal(needsBake(partLook({ ...look, trimAt: ['hem'], stripes: null }, 'collar')), false);
  assert.equal(needsBake(partLook({ ...look, trimAt: ['hem'], stripes: null }, 'cuff')), true); // the cloth's plaid
  assert.equal(partLook(null, 'collar'), null);
  // under a collar the shell has no neck edge: no trim there and no lines; a look that does not name it is left alone
  const under = partLook(look, 'shell', ['neck']);
  assert.deepEqual([under.trimAt, under.stripes.at, under.closure.type], [['hem', 'cuff'], ['hem'], 'buttons']);
  assert.equal(partLook({ ...look, stripes: { ...look.stripes, at: ['neck'] } }, 'shell', ['neck']).stripes, null);
  assert.equal(partLook(every, 'shell', ['neck']).trimAt, undefined);
  const hemOnly = { ...look, trimAt: ['hem'], stripes: null };
  assert.equal(partLook(hemOnly, 'shell', ['neck', 'cuff']), hemOnly);
  // a garment's parts, each with its look
  const looks = partLooks(look, [{ name: 'shell' }, { name: 'skirt' }, { name: 'collar' }]);
  assert.deepEqual(looks.map((l) => l.trimAt), [['hem', 'cuff'], ['hem', 'cuff'], ['neck']]);
  assert.deepEqual(partLooks(look, [{ name: 'shell' }, { name: 'skirt' }]), [look, look]);
});

test('with no collar and no cuffs asked for, a garment is built as it was', { skip: noSpec }, () => {
  for (const id of ['shirt', 'dress', 'jacket']) {
    const a = makeGarment(body(), newRecipe(id)), b = makeGarment(body(), mk(id, { collar: 'none', collarSize: 0.9, cuff: 'none', cuffSize: 0.1 }));
    assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), id);
    a.parts.forEach((p, k) => {
      assert.deepEqual(b.parts[k].position, p.position, `${id} ${p.name}`);
      assert.deepEqual(b.parts[k].index, p.index, `${id} ${p.name}`);
      for (const e of Object.keys(p.edges)) assert.deepEqual(b.parts[k].edges[e], p.edges[e], `${id} ${p.name} ${e}`);
    });
  }
});

test('a band is a part of its own after the garment\'s; its free edge is the garment\'s edge, and the shell\'s takes no trim', { skip: noSpec }, (t) => {
  for (const [name, [id, values]] of Object.entries(CASES)) {
    const r = mk(id, values), g = makeGarment(body(), r), shell = g.parts[0];
    const bands = BAND_NAMES.filter((b) => values[b]);
    assert.deepEqual(g.parts.slice(-bands.length).map((p) => p.name), bands, name);
    assert.equal(shell.name, 'shell');
    for (const b of bands) {
      const p = part(g, b), edge = b === 'collar' ? 'neck' : 'cuff', how = HOW[values[b]];
      assert.deepEqual(Object.keys(p.edges), [edge], `${name}: ${b}`);
      assert.ok(shell.edges[edge].every((x) => x === 1), `${name}: the shell's ${edge} edge is the seam, not an edge`);
      // it is skin: four weights that sum to one, UVs inside the body's own
      for (let i = 0; i < p.count; i++) {
        const w = p.weights[i * 4] + p.weights[i * 4 + 1] + p.weights[i * 4 + 2] + p.weights[i * 4 + 3];
        assert.ok(Math.abs(w - 1) < 1e-5, `${name}: ${b} weights`);
      }
      assert.ok(p.uv.every((x) => x >= 0 && x <= 1), `${name}: ${b} UVs`);
      const s = sitting(g, p);
      t.diagnostic(`${name}: ${b} (${how}) ${p.count} vertices; boundary free ${s.free}, seam ${s.seam}, fold ${s.fold}${how === 'turned' ? `; off the shell ${mm(s.min)} to ${mm(s.max)}` : ''}; outside the skin by ${mm(s.skin)}`);
      assert.ok(s.free > 20, `${name}: ${b} has a free edge`);
      assert.ok(s.skin > 0.004, `${name}: ${b} is outside the skin (${mm(s.skin)})`);
      if (how === 'past') {
        // joined to the shell vertex for vertex: no gap to show skin through
        assert.equal(s.fold, 0, `${name}: ${b}`);
        assert.ok(s.seam >= 50, `${name}: ${b} seam ${s.seam}`);
      } else {
        // folded at the shell's edge, a hair off its cloth; everywhere outside the cloth, and never far from it
        assert.equal(s.seam, 0, `${name}: ${b}`);
        assert.ok(s.fold >= 50 && s.foldOff < 0.0009, `${name}: ${b} fold ${s.fold}, ${mm(s.foldOff)} off`);
        assert.ok(s.min > 0.0007 && s.max < 0.025, `${name}: ${b} off the cloth ${mm(s.min)} to ${mm(s.max)}`);
      }
    }
    // the other edges are as they were
    const plain = makeGarment(body(), mk(id, Object.fromEntries(Object.entries(values).filter(([k]) => !FIELDS[k].optional))));
    if (!bands.includes('cuff') || HOW[values.cuff] === 'turned') {
      for (const e of Object.keys(shell.edges)) if (!bands.some((b) => (b === 'collar' ? 'neck' : 'cuff') === e)) assert.deepEqual(shell.edges[e], plain.parts[0].edges[e], `${name}: ${e}`);
    }
  }
});

test('a band cuff takes the sleeve\'s last stretch; a stand collar rises to a level; a sleeve too short for a cuff has none', { skip: noSpec }, (t) => {
  const reach = (g, name) => { const p = part(g, name); let m = 0; for (let i = 0; i < p.count; i++) m = Math.max(m, Math.abs(p.position[i * 3])); return m; };
  for (const [id, v] of [['shirt', {}], ['dress', { sleeve: 0.3, puff: 0.8 }], ['tshirt', {}], ['jacket', {}]]) {
    const plain = makeGarment(body(), mk(id, v)), band = makeGarment(body(), mk(id, { ...v, cuff: 'band' })), turned = makeGarment(body(), mk(id, { ...v, cuff: 'turned' }));
    const end = reach(plain, 'shell');
    t.diagnostic(`${id}: the sleeve ends at ${end.toFixed(4)}; with a band cuff the shell at ${reach(band, 'shell').toFixed(4)} and the cuff at ${reach(band, 'cuff').toFixed(4)}`);
    // the garment is as long in the arm as without the cuff: within 2 mm (the band is closer to the arm than the
    // sleeve's loose end was, so its last ring sits a little in)
    assert.ok(Math.abs(reach(band, 'cuff') - end) < 0.002, id);
    assert.ok(end - reach(band, 'shell') > 0.03, `${id}: the sleeve stops short for the band`);
    // a turned-back cuff is the sleeve's own end folded: the sleeve is not moved
    assert.deepEqual(turned.parts[0].position, plain.parts[0].position, id);
  }
  // sleeves too short to hold one
  assert.deepEqual(makeGarment(body(), mk('tshirt', { sleeve: 0, cuff: 'band' })).parts.map((p) => p.name), ['shell']);
  assert.deepEqual(makeGarment(body(), mk('tshirt', { sleeve: 0.02, cuff: 'turned' })).parts.map((p) => p.name), ['shell']);
  assert.deepEqual(makeGarment(body(), mk('tshirt', { sleeve: 0.2, cuff: 'band' })).parts.map((p) => p.name), ['shell', 'cuff']);
  // a stand collar's top: level but for its dip at the front (8.7 to 9.1 mm from lowest to highest, measured),
  // whatever the neckline under it
  for (const [id, v] of [['longsleeve', { neckDepth: 0, collar: 'stand' }], ['tshirt', { collar: 'stand', collarSize: 1 }], ['shirt', { collar: 'stand' }]]) {
    const g = makeGarment(body(), mk(id, v)), p = part(g, 'collar'), E = p.edges.neck;
    let lo = Infinity, hi = -Infinity;
    for (const i of boundary(p)) if (E[i] < 1e-6) { lo = Math.min(lo, p.position[i * 3 + 1]); hi = Math.max(hi, p.position[i * 3 + 1]); }
    t.diagnostic(`${id}: the collar's top runs from ${lo.toFixed(4)} to ${hi.toFixed(4)}`);
    assert.ok(hi - lo < 0.012, `${id}: ${mm(hi - lo)}`);
  }
  // a larger size is a taller collar and a wider one
  const top = (s) => { const p = part(makeGarment(body(), mk('longsleeve', { neckDepth: 0, collar: 'stand', collarSize: s })), 'collar'); let m = 0; for (let i = 0; i < p.count; i++) m = Math.max(m, p.position[i * 3 + 1]); return m; };
  assert.ok(top(1) - top(0) > 0.015, `stand: ${mm(top(1) - top(0))}`);
  const count = (kind, s) => part(makeGarment(body(), mk('shirt', { collar: kind, collarSize: s })), 'collar').index.length;
  for (const kind of ['flat', 'round']) assert.ok(count(kind, 1) > count(kind, 0) * 1.3, kind);
});

// a band's free edge as a line: for each of its vertices that has a neighbour on either side, how far it stands off
// the straight line between the two (a smooth curve's vertices stand off it by little, a ragged line's by a lot)
function offItsLine(p, edge) {
  const E = p.edges[edge], id = new Map(), of = [], first = [];
  for (let i = 0; i < p.count; i++) { const k = placeKey(p, i); if (!id.has(k)) { id.set(k, id.size); first.push(i); } of.push(id.get(k)); }
  const uses = new Map();
  for (let t = 0; t < p.index.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = of[p.index[t + c]], b = of[p.index[t + (c + 1) % 3]], k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  const nb = new Map();
  for (const [k, n] of uses) {
    if (n !== 1) continue;
    const [a, b] = k.split('_').map(Number);
    if (E[first[a]] > 1e-6 || E[first[b]] > 1e-6) continue;
    for (const [x, y] of [[a, b], [b, a]]) { if (!nb.has(x)) nb.set(x, []); nb.get(x).push(y); }
  }
  let n = 0, sum = 0, max = 0;
  for (const [j, list] of nb) {
    if (list.length !== 2) continue;
    const A = at(p, first[list[0]]), B = at(p, first[j]), C = at(p, first[list[1]]);
    const ac = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], l2 = ac[0] ** 2 + ac[1] ** 2 + ac[2] ** 2;
    if (l2 < 1e-12) continue;
    const k = ((B[0] - A[0]) * ac[0] + (B[1] - A[1]) * ac[1] + (B[2] - A[2]) * ac[2]) / l2;
    const d = Math.hypot(B[0] - A[0] - ac[0] * k, B[1] - A[1] - ac[1] * k, B[2] - A[2] - ac[2] * k);
    n++; sum += d * d; max = Math.max(max, d);
  }
  return { n, rms: Math.sqrt(sum / (n || 1)), max };
}

test('a turned band\'s free edge is a smooth line on the cloth, and none of its triangles is turned over', { skip: noSpec }, (t) => {
  // The edge is cut at a width measured on the skin; where the cloth has grown unevenly (a puffed sleeve's start, a
  // loose fit) the cut wanders on the cloth, so the line is smoothed along itself. Measured without the smoothing:
  // the vertex farthest off its line at 4.8 mm (the dress), 6.2 mm (the T-shirt), 8.0 mm (the shirt), 6.8 mm and
  // 10.4 mm (the cuffs); with it 2.4, 3.1, 3.4, 3.0 and 5.4 mm, part of which is the curve itself.
  for (const [name, id, v, band, edge, most] of [
    ['a dress\'s round collar', 'dress', { sleeve: 0.3, puff: 0.8, collar: 'round' }, 'collar', 'neck', 0.0036],
    ['a T-shirt\'s round collar', 'tshirt', { collar: 'round', collarSize: 0.3 }, 'collar', 'neck', 0.0036],
    ['a shirt\'s round collar', 'shirt', { collar: 'round' }, 'collar', 'neck', 0.0038],
    ['a long sleeve\'s turned cuffs', 'longsleeve', { cuff: 'turned', cuffSize: 0.5 }, 'cuff', 'cuff', 0.0036],
    ['a robe\'s turned cuffs', 'robe', { cuff: 'turned' }, 'cuff', 'cuff', 0.006],
  ]) {
    const p = part(makeGarment(body(), mk(id, v)), band), off = offItsLine(p, edge);
    t.diagnostic(`${name}: ${off.n} vertices on the line, ${mm(off.rms)} off it (rms), ${mm(off.max)} at most`);
    assert.ok(off.n > 30 && off.max < most, `${name}: ${mm(off.max)}`);
    // each triangle faces the way its vertices' normals do
    let turned = 0;
    for (let k = 0; k < p.index.length; k += 3) {
      const [a, b, c] = [p.index[k], p.index[k + 1], p.index[k + 2]], A = at(p, a), B = at(p, b), C = at(p, c);
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      let dot = 0;
      for (const i of [a, b, c]) for (let x = 0; x < 3; x++) dot += n[x] * p.normal[i * 3 + x];
      if (dot < 0) turned++;
    }
    assert.equal(turned, 0, `${name}: triangles turned over`);
  }
  // a flat collar's points are corners, and stay where they were cut: the sharpest turn on its line is still a point
  const flat = part(makeGarment(body(), mk('longsleeve', { collar: 'flat', collarSize: 0.6 })), 'collar');
  assert.ok(offItsLine(flat, 'neck').max > 0.002, mm(offItsLine(flat, 'neck').max));
});

test('built on a reshaped body, a band keeps its vertices, triangles and UVs, and its join to the shell', { skip: noSpec }, (t) => {
  const shaped = (e) => {
    const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
    const joints = {};
    for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
    return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
  };
  for (const [label, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.physique': 1, 'body.bustSize': 1 }], ['tall', { 'body.height': 1 }]]) {
    const on = shaped(e), onSkin = makeSurface(on.pos, on.index, { cell: 0.02 });
    for (const name of ['dress, round collar, band cuffs', 'shirt, wide flat collar, turned cuffs', 'long sleeves, stand collar, turned cuffs']) {
      const [id, values] = CASES[name], r = mk(id, values);
      const a = makeGarment(body(), r), b = makeGarment(body(), r, { on });
      assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), name);
      for (const bn of BAND_NAMES) {
        const p = part(a, bn), q = part(b, bn);
        assert.equal(q.count, p.count, `${label} ${name} ${bn}: vertices`);
        assert.deepEqual(q.index, p.index, `${label} ${name} ${bn}: triangles`);
        assert.deepEqual(q.uv, p.uv, `${label} ${name} ${bn}: UVs`);
        assert.deepEqual(q.joints, p.joints, `${label} ${name} ${bn}: joints`);
        assert.ok(!q.position.every((x, i) => x === p.position[i]), `${label} ${name} ${bn}: it moved`);
        const s0 = sitting(a, p), s = sitting(b, q, onSkin);
        t.diagnostic(`${label}, ${name}: ${bn} seam ${s.seam}, fold ${s.fold}${s.fold ? ` (${mm(s.foldOff)} off); off the shell ${mm(s.min)} to ${mm(s.max)}` : ''}; outside the skin by ${mm(s.skin)}`);
        assert.deepEqual([s.free, s.seam, s.fold], [s0.free, s0.seam, s0.fold], `${label} ${name} ${bn}: the same join`);
        assert.ok(s.skin > 0.003, `${label} ${name} ${bn}: outside the skin (${mm(s.skin)})`);
        if (HOW[values[bn]] === 'turned') assert.ok(s.foldOff < 0.0009 && s.min > 0.0007 && s.max < 0.025, `${label} ${name} ${bn}: ${mm(s.min)} to ${mm(s.max)}`);
      }
    }
  }
});

test('worn over another garment, a band stays joined to its shell and outside its cloth', { skip: noSpec }, (t) => {
  // a collared dress over a long-sleeved top: the dress is pushed out to clear it, and its bands go with it
  const under = mk('longsleeve', { neckDepth: 0 }), dress = mk(...CASES['dress, round collar, band cuffs']), shirt = mk(...CASES['shirt, wide flat collar, turned cuffs']);
  for (const [name, rs, k] of [['dress over a top', [under, dress], 1], ['collared shirt under a jacket', [shirt, newRecipe('jacket')], 0], ['collared shirt over a top', [mk('tshirt', { fit: 0 }), shirt], 1]]) {
    const built = buildOutfit(body(), rs), g = built[k], alone = makeGarment(body(), rs[k]);
    if (k === 1) assert.ok(g.cleared.moved > 0, `${name}: it was moved to clear what is under it`);
    for (const bn of BAND_NAMES) {
      const p = part(g, bn), s = sitting(g, p), s0 = sitting(alone, part(alone, bn));
      t.diagnostic(`${name}: ${bn} seam ${s.seam}, fold ${s.fold}${s.fold ? ` (${mm(s.foldOff)} off); off the shell ${mm(s.min)} to ${mm(s.max)}` : ''}`);
      assert.deepEqual([s.free, s.seam, s.fold], [s0.free, s0.seam, s0.fold], `${name} ${bn}: the same join as alone`);
      // laid again on the moved cloth, as far off it as alone: the fold a hair off, the rest outside. Where the cloth
      // under the collar steps (the shirt's shell is pushed out 20 mm over the top's neckline) the nearest cloth to
      // one vertex is the step's face, 0.42 mm away where 0.8 mm was asked
      if (s.fold) assert.ok(s.foldOff < 0.0009 && s.min > 0.0003 && s.max < 0.025, `${name} ${bn}: ${mm(s.min)} to ${mm(s.max)}, fold ${mm(s.foldOff)}`);
    }
  }
});

test('an item with a collar and cuffs checks clean, keeps its recipe, and is built again from it on a reshaped body', { skip: noSpec }, async (t) => {
  const maid = mk('dress', { sleeve: 0.3, puff: 0.8, collar: 'round', cuff: 'band', cuffSize: 0.3 }, { colors: { base: '#2b2b33', collar: WHITE, cuff: WHITE }, trimAt: [] });
  const { bytes, item, built } = await outfitItem(spec(), maid, { meta: META, body: body() });
  assert.deepEqual(await checkItem(bytes), []);
  t.diagnostic(`a plain dress with a white collar and cuffs: ${(bytes.length / 1024).toFixed(0)} KB`);
  assert.ok(bytes.length < 200 * 1024, `${bytes.length} bytes`);
  const { json } = parseGlb(item.entries.get('model.glb'));
  // nothing painted: two flat materials, the cloth's and the one the collar and cuffs share
  assert.equal(needsBake(maid.look), false);
  assert.equal(bakesAny(maid), false);
  assert.equal(json.images, undefined);
  assert.equal(json.materials.length, 2);
  assert.deepEqual(json.meshes[0].primitives.map((p) => p.material), [0, 0, 1, 1]);
  const colour = (m) => json.materials[m].pbrMetallicRoughness.baseColorFactor.slice(0, 3).map((x) => Math.round(x * 1000) / 1000);
  assert.notDeepEqual(colour(0), colour(1));
  const doc = await recipeOfItem(await readItem(bytes));
  assert.equal(doc.builder, OUTFIT_BUILDER_VERSION);
  assert.equal('bake' in doc, false);
  assert.deepEqual([doc.recipe.values.collar, doc.recipe.values.cuff, doc.build.values.collar, doc.build.values.cuffSize], ['round', 'band', 'round', 0.3]);
  const again = rebuildFromDocument(body(), doc);
  assert.deepEqual(again.parts.map((p) => p.name), built.parts.map((p) => p.name));
  again.parts.forEach((p, k) => assert.deepEqual(p.position, built.parts[k].position, p.name));

  // the cloth painted, the bands in their own colour: the cloth's parts are textures, the bands flat
  const check = mk('dress', { collar: 'round', cuff: 'band' }, { colors: { collar: WHITE, cuff: WHITE }, pattern: { type: 'plaid', scale: 1, image: null }, trimAt: ['hem'] });
  const painted = await outfitItem(spec(), check, { meta: META, body: body() });
  assert.deepEqual(await checkItem(painted.bytes), []);
  const pj = parseGlb(painted.item.entries.get('model.glb')).json;
  assert.equal(pj.images.length, 2);
  const textured = pj.meshes[0].primitives.map((p) => !!pj.materials[p.material].pbrMetallicRoughness.baseColorTexture);
  assert.deepEqual(textured, [true, true, false, false]);
  assert.equal((await recipeOfItem(await readItem(painted.bytes))).bake, OUTFIT_BAKE_VERSION);
  // plain cloth, a trimmed collar: only the collar is painted, and the item says a bake made it
  const trimmed = mk('longsleeve', { collar: 'flat' }, { colors: { collar: WHITE, trim: '#223355' }, trimWidth: 0.008, trimAt: ['neck'] });
  assert.equal(bakesAny(trimmed), true);
  assert.equal(bakesAny({ ...trimmed, values: { ...trimmed.values, collar: 'none' } }), true); // then the neckline is the shell's own
  const tj = await outfitItem(spec(), trimmed, { meta: META, body: body() });
  assert.deepEqual(await checkItem(tj.bytes), []);
  const tm = parseGlb(tj.item.entries.get('model.glb')).json;
  assert.deepEqual(tm.meshes[0].primitives.map((p) => !!tm.materials[p.material].pbrMetallicRoughness.baseColorTexture), [false, true]);
  assert.equal((await recipeOfItem(await readItem(tj.bytes))).bake, OUTFIT_BAKE_VERSION);

  // worn on a reshaped character, the item is built again from its recipe, bands and all: all flat, the cloth flat
  // under a painted collar and cuffs, and every part painted. Each part's new place goes to its own primitive (on
  // Spec they are the item's own positions, primitive for primitive), whose material is still the part's own
  const mixed = mk('longsleeve', { collar: 'flat', collarSize: 1, cuff: 'band' }, {
    colors: { base: '#7fa3c7', trim: '#223355', collar: WHITE }, pattern: { type: 'none', scale: 1, image: null }, trimWidth: 0.01, trimAt: ['neck', 'cuff'],
    stripes: { color: '#cc3311', count: 1, at: ['neck'] },
  });
  const shirt = mk('shirt', { collar: 'flat', cuff: 'turned' });
  for (const [name, recipe, textured] of [['all flat', maid, [false, false, false, false]], ['flat cloth, painted bands', mixed, [false, true, true]], ['all painted', shirt, [true, true, true]]]) {
    const made = await outfitItems(spec(), [recipe], { meta: META, body: body() });
    assert.deepEqual(await checkItem(made[0].bytes), [], name);
    const mj = parseGlb(made[0].item.entries.get('model.glb')).json, prims = mj.meshes[0].primitives;
    assert.deepEqual(prims.map((q) => !!mj.materials[q.material].pbrMetallicRoughness.baseColorTexture), textured, name);
    // a texture is one part's alone
    const images = prims.map((q) => mj.materials[q.material].pbrMetallicRoughness.baseColorTexture?.index).filter((x) => x !== undefined);
    assert.equal(new Set(images).size, images.length, name);
    assert.equal((await recipeOfItem(await readItem(made[0].bytes))).bake, textured.some(Boolean) ? OUTFIT_BAKE_VERSION : undefined, name);
    const b = createBundle({ avatar: spec() });
    const { id } = await addItem(b, made[0].bytes);
    await putOn(b, id);
    const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
    const items = [];
    for (const x of w.items) items.push({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) });
    const fit = (e) => fitWorn(merged.json, merged.bin, items, { body: setEdits(newEdits(), Object.entries(e)).body }, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map() });
    const still = fit({});
    assert.deepEqual(still.items.map((x) => x.method), ['recipe'], name);
    assert.equal(still.accessors.size, textured.length, name);
    for (const [acc, e] of still.accessors) assert.deepEqual(e.pos, readAccessor(merged.json, merged.bin, acc), `${name}: on Spec the positions are the item's own`);
    const thin = fit({ 'body.slender': 1, 'body.waistSize': -1 });
    assert.deepEqual(thin.items.map((x) => x.method), ['recipe'], name);
    assert.equal(thin.accessors.size, textured.length, name);
    // and the reshaped parts are where a build on that body puts them: nothing took another part's place
    let moved = 0;
    for (const [acc, e] of thin.accessors) { const was = readAccessor(merged.json, merged.bin, acc); assert.equal(e.pos.length, was.length, name); for (let k = 0; k < was.length; k++) if (Math.abs(e.pos[k] - was[k]) > 1e-4) { moved++; break; } }
    assert.equal(moved, textured.length, `${name}: every part moved with the body`);
  }
});

test('a bow lies on a collar turned over the cloth: it is painted across the collar as well as the cloth', { skip: noSpec }, (t) => {
  // A bow's knot is 18 mm under the neckline, where a flat or round collar lies over the cloth: painted on the cloth
  // alone, the collar hid its upper half (seen on the stage). A turned collar keeps the bow's place in its frame.
  const bow = '#b23a48';
  const red = (b) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (b.rgb[i] > 110 && b.rgb[i] > b.rgb[i + 1] * 2 && b.rgb[i] > b.rgb[i + 2] * 1.6) n++; return n; };
  const of = (id, v) => {
    const r = mk(id, v, { colors: { base: '#2b2b33', collar: WHITE, cuff: WHITE }, bow, trimAt: [] });
    assert.deepEqual(checkRecipe(r), []);
    const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
    return Object.fromEntries(g.parts.map((p, k) => {
      const b = needsBake(looks[k]) ? bakePart(p, looks[k]) : null;
      return [p.name, { frame: p.frame, look: looks[k], bow: b ? red(b) : 0, hash: b ? pngHash(b) : null }];
    }));
  };
  for (const [name, id, v] of [['a dress\'s round collar', 'dress', { sleeve: 0.3, puff: 0.8, collar: 'round', cuff: 'band' }], ['a top\'s flat collar', 'longsleeve', { collar: 'flat', collarSize: 0.6, cuff: 'turned' }]]) {
    const x = of(id, v);
    t.diagnostic(`${name}: ${x.shell.bow} texels of the bow on the cloth, ${x.collar.bow} on the collar`);
    assert.equal(x.collar.frame.bowY, x.shell.frame.bowY, name);
    assert.deepEqual(Object.keys(x.collar.frame), ['bowY'], name);
    assert.ok(x.shell.bow > 500 && x.shell.bow < 20000 && x.collar.bow > 500, `${name}: ${x.shell.bow}, ${x.collar.bow}`);
    // the cuffs take none, and stay a flat colour (a cuff's frame says only that it is a sleeve's end)
    assert.deepEqual([x.cuff.look.bow, x.cuff.bow, Object.keys(x.cuff.frame)], [null, 0, ['sleeve']], name);
  }
  // pinned: the dress's cloth, skirt and collar are the same pictures in Node, a browser and the Mac app
  const dress = of('dress', { sleeve: 0.3, puff: 0.8, collar: 'round', cuff: 'band', cuffSize: 0.3 });
  assert.deepEqual([dress.shell.hash, dress.skirt.hash, dress.collar.hash, dress.cuff.hash], ['460c4a274f9db111', '5f499122d68c17d7', '8c3837852660e7a8', null]);
  // a stand collar is above the neckline, clear of the bow: it takes none
  const stand = of('longsleeve', { neckDepth: 0, collar: 'stand' });
  assert.deepEqual([stand.collar.look.bow, stand.collar.bow, Object.keys(stand.collar.frame).length], [null, 0, 0]);
  assert.ok(stand.shell.bow > 500);
  // and without a bow a turned collar's look has none
  const plain = mk('dress', { collar: 'round' }, { colors: { collar: WHITE }, trimAt: [] }), g = makeGarment(body(), plain);
  assert.deepEqual(partLooks(plain.look, g.parts).map(needsBake), [false, false, false]);
});

test('the bake: a band\'s trim and lines follow its free edge, in its own colour; the shell under it has none', { skip: noSpec }, () => {
  const trim = '#223355', line = '#cc3311';
  const r = mk('longsleeve', { collar: 'flat', collarSize: 1, cuff: 'band' }, {
    colors: { base: '#7fa3c7', trim, collar: WHITE }, pattern: { type: 'none', scale: 1, image: null }, trimWidth: 0.01, trimAt: ['neck', 'cuff'],
    stripes: { color: line, count: 1, at: ['neck'] },
  });
  assert.deepEqual(checkRecipe(r), []);
  const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
  // the shell has neither a neck edge nor a cuff edge left: plain cloth, which needs no texture
  assert.deepEqual(looks.map(needsBake), [false, true, true]);
  const texels = (name) => {
    const p = part(g, name), b = bakePart(p, looks[g.parts.indexOf(p)]), n = {};
    const near = (c, want) => Math.max(...want.map((x, k) => Math.abs(c[k] - x))) <= 6;
    const cols = { trim: rgbOf(trim), line: rgbOf(line), white: rgbOf(WHITE), cloth: rgbOf('#7fa3c7') };
    for (const k of Object.keys(cols)) n[k] = 0;
    for (let i = 0; i < b.rgb.length; i += 3) for (const [k, c] of Object.entries(cols)) if (near([b.rgb[i], b.rgb[i + 1], b.rgb[i + 2]], c)) n[k]++;
    return { n, hash: pngHash(b) };
  };
  const shell = texels('shell'), collar = texels('collar'), cuff = texels('cuff');
  // painted all the same, it is plain cloth: no trim and no lines
  assert.deepEqual([shell.n.trim, shell.n.line, shell.n.white], [0, 0, 0]);
  assert.ok(shell.n.cloth > 10000);
  // the collar: white, with the trim and a line along its free edge
  assert.ok(collar.n.white > 2000 && collar.n.trim > 500 && collar.n.line > 100 && collar.n.cloth === 0, JSON.stringify(collar.n));
  // the cuffs: the cloth's colour (none of their own), trimmed; the lines are the collar's
  assert.ok(cuff.n.cloth > 300 && cuff.n.trim > 100 && cuff.n.line === 0 && cuff.n.white === 0, JSON.stringify(cuff.n));
  // pinned: the same pictures in Node, a browser and the Mac app
  assert.deepEqual([shell.hash, collar.hash, cuff.hash], ['eda13112b209ab26', '1d08e7d65f96d12c', 'bab8b1a6bea0a7fd']);
});
