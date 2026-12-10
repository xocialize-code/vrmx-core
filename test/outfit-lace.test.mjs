// A lace edge (src/outfit/bake.js): the outer band of the cloth along an edge, painted as lace with its holes cut
// out. The texture has alpha, the item's material is cut out at one half (alphaMode MASK), and the skin under the
// lace stays drawn. It is paint and nothing else: no vertex moves, and a look without lace bakes the bytes it did.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  EDGES, LACE_WIDTH, PRESETS, edgesOf, laceEdgesOf, RECIPE_SCHEMA, newRecipe, checkRecipe,
  outfitBody, makeGarment, needsBake, partLooks, liningLook, coveredWith, bakePart, encodePng,
  outfitItems, bakesAny, recipeDocument, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { makeSurface, nearest } from '../src/fit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const WHITE = '#ffffff';
let SPEC, BODY, SKIN;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const skin = () => (SKIN ??= makeSurface(body().pos, body().index, { cell: 0.02 }));
const lace = (at, width = 0.02, color = WHITE) => ({ color, width, at });
const mk = (id, values = {}, look = undefined) => newRecipe(id, { values, look });
const part = (g, name) => g.parts.find((p) => p.name === name);
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
const cut = (b) => { let n = 0; if (b.alpha) for (const a of b.alpha) if (a < 128) n++; return n; };
const whole = (x) => Math.abs(x - Math.round(x)) < 1e-6;
// how far a place along the lace is from a scallop's middle, in scallops (0 to 0.5)
const off = (f) => Math.abs(f - Math.round(f));

test('the vocabulary: a width, and the edges lace can follow', () => {
  assert.deepEqual({ ...LACE_WIDTH }, { min: 0.012, max: 0.03, default: 0.02 });
  const of = (id, values = {}) => laceEdgesOf(PRESETS[id].family, PRESETS[id].style, { ...PRESETS[id].values, ...values });
  assert.deepEqual(of('tshirt'), ['neck', 'cuff', 'hem']);
  // no open front nor the neckline that runs into it, and not the waist where a bodice and its skirt are sewn
  // together
  assert.deepEqual(of('jacket', { open: 0 }), ['neck', 'cuff', 'hem']);
  assert.deepEqual(of('jacket', { open: 0.6 }), ['cuff', 'hem']);
  assert.deepEqual(of('robe', { open: 0 }), ['neck', 'cuff', 'hem']);
  assert.deepEqual(of('robe', { open: 1 }), ['cuff', 'hem']);
  assert.deepEqual(of('dress'), ['neck', 'cuff', 'hem']);
  // a hood's rim is no place for lace
  assert.deepEqual(of('hoodie', { hood: 'down' }), ['cuff', 'hem']);
  assert.deepEqual(of('apron'), ['neck', 'side', 'hem']);
  // a skirt's or trousers' waist is the cloth's own top edge
  assert.deepEqual(of('skirt'), ['waist', 'hem']);
  assert.deepEqual(of('leggings'), ['waist', 'hem']);
  assert.deepEqual(of('socks'), ['cuff']);
  // no sole, and nothing on a hat
  assert.deepEqual(of('boots'), ['cuff']);
  for (const id of ['beanie', 'witchhat', 'headband']) assert.deepEqual(of(id), []);
  // never an edge the garment has not
  for (const id of Object.keys(PRESETS)) {
    const p = PRESETS[id], has = edgesOf(p.family, p.style, p.values);
    assert.ok(of(id).every((e) => has.includes(e)), id);
  }
});

test('a recipe holds a lace edge in its look: a colour, a width and the edges; none to start with', () => {
  const valid = (r) => new Validator(structuredClone(RECIPE_SCHEMA), '2020-12', false).validate(r).valid;
  const r = mk('tshirt');
  assert.equal(r.look.lace, null);
  assert.equal(valid(r), true);
  assert.equal(needsBake({ ...r.look, colors: { base: '#3a5f8a' }, trimWidth: 0 }), false);
  const l = mk('tshirt', {}, { lace: lace(['hem', 'cuff']) });
  assert.deepEqual(l.look.lace, { color: WHITE, width: 0.02, at: ['hem', 'cuff'] });
  assert.equal(valid(l), true);
  assert.deepEqual(checkRecipe(l), []);
  // lace alone is a reason to paint, and the recipe document says which bake painted it
  assert.equal(needsBake({ colors: { base: '#3a5f8a' }, trimWidth: 0, lace: lace(['hem']) }), true);
  assert.equal(bakesAny(mk('tshirt', {}, { trimWidth: 0, lace: lace(['hem']) })), true);
  assert.equal(OUTFIT_BAKE_VERSION, 4);
  for (const bad of [{ ...lace(['hem']), width: 0.05 }, { ...lace(['hem']), width: 0.005 }, { ...lace(['hem']), color: 'white' }, lace(['collar']), { color: WHITE, at: ['hem'] }, { ...lace(['hem']), holes: 3 }]) {
    const b = { ...l, look: { ...l.look, lace: bad } };
    assert.equal(valid(b), false, JSON.stringify(bad));
    assert.ok(checkRecipe(b).length > 0, JSON.stringify(bad));
  }
});

test('a look for each part: which part has the lace of an edge', () => {
  // (every edge a garment has; a band's own two are in ./outfit-accessories.test.mjs)
  const look = { colors: { base: '#2b2b3a' }, trimWidth: 0, lace: lace(EDGES.filter((e) => e !== 'upper' && e !== 'lower')) };
  // (the edges each part's look keeps, as a sorted list; null for none)
  const at = (names) => partLooks(look, names.map((name) => ({ name }))).map((l) => (l.lace ? [...l.lace.at].sort().join(' ') : null));
  // a top: every edge named but a sole and an open front
  assert.deepEqual(at(['shell']), ['cuff hem neck side waist']);
  // a cuff, a collar and a hood take their edge from the cloth
  assert.deepEqual(at(['shell', 'collar', 'cuff']), ['hem side waist', 'neck', 'cuff']);
  assert.deepEqual(at(['shell', 'hood']), ['cuff hem side waist', null]);
  // an open front (a shell built with a `front` edge): no lace on the neckline, the cloth's or a collar's
  const open = partLooks(look, [{ name: 'shell', edges: { neck: 1, cuff: 1, front: 1, hem: 1 } }, { name: 'collar', edges: { neck: 1 } }, { name: 'cuff', edges: { cuff: 1 } }]);
  assert.deepEqual(open.map((l) => l.lace?.at ?? null), [['hem'], null, ['cuff']]);
  // a dress: no lace along the waist's seam; the hem is the skirt's
  assert.deepEqual(at(['shell', 'skirt']), ['cuff hem neck side', 'cuff hem neck side']);
  // with a frill the hem is the frill's; with a petticoat the petticoat's, and the frill has none
  assert.deepEqual(at(['shell', 'skirt', 'frill']), ['cuff neck side', 'cuff neck side', 'hem side']);
  assert.deepEqual(at(['shell', 'skirt', 'frill', 'petticoat']), ['cuff neck side', 'cuff neck side', 'side', 'hem']);
  assert.deepEqual(at(['skirt', 'petticoat']), ['cuff neck side waist', 'hem']);
  // an apron: not where its bib and its panel meet
  assert.deepEqual(at(['shell', 'panel']), ['cuff hem neck side', 'cuff hem neck side']);
  // a hat has none
  assert.deepEqual(at(['hat']), [null]);
  // a petticoat's lower edge is for lace alone: no trim and no lines there
  const full = { ...look, trimWidth: 0.01, stripes: { color: WHITE, count: 2, at: ['hem'] } };
  const petti = partLooks(full, [{ name: 'skirt' }, { name: 'petticoat' }])[1];
  assert.deepEqual([petti.trimAt, petti.stripes, petti.lace.at], [[], null, ['hem']]);
  // nothing to take away, nothing made: the look itself
  const plain = { colors: { base: '#2b2b3a' }, lace: lace(['hem']) };
  assert.equal(partLooks(plain, [{ name: 'shell' }])[0], plain);
  const none = { colors: { base: '#2b2b3a' }, lace: null };
  assert.equal(partLooks(none, [{ name: 'shell' }, { name: 'skirt' }])[1], none);
});

test('a part as built keeps the lace of the edges it has: a dress\'s skirt is not painted for its cuffs\' lace', { skip: noSpec }, () => {
  const r = mk('dress', {}, { colors: { base: '#2b2b3a' }, trimWidth: 0, lace: lace(['neck', 'cuff']) });
  const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
  assert.deepEqual(g.parts.map((p) => p.name), ['shell', 'skirt']);
  assert.deepEqual(looks.map((l) => l.lace?.at ?? null), [['neck', 'cuff'], null]);
  assert.deepEqual(looks.map(needsBake), [true, false]);
});

test('the bake: lace along a top\'s edges, cut out, in whole scallops that are alike left and right', { skip: noSpec }, () => {
  const w = 0.02;
  const r = mk('tshirt', {}, { colors: { base: '#3a5f8a' }, trimWidth: 0, lace: lace(['neck', 'cuff', 'hem'], w) });
  const g = makeGarment(body(), r), shell = part(g, 'shell');
  const b = bakePart(shell, partLooks(r.look, g.parts)[0]);
  // (lace is painted at the fine texel painted details have, 1.25 mm: the same cloth at that texel, to compare)
  const plain = bakePart(shell, { ...r.look, lace: null }, { texel: b.texel });
  assert.equal(b.texel, 0.00125);
  // the same size and UVs as without lace; alpha only with lace
  assert.deepEqual([b.width, b.height], [plain.width, plain.height]);
  assert.deepEqual([plain.alpha, plain.lace], [null, undefined]);
  assert.deepEqual([...b.uv], [...plain.uv]);
  assert.ok(b.alpha instanceof Uint8Array && b.alpha.length === b.width * b.height);
  assert.deepEqual(b.lace.map((x) => x.edge), ['neck', 'cuff', 'hem']);

  // its lines: the neckline and the hem are one loop each, the cuffs two; each is cut into a whole number of
  // scallops, about 0.85 of the lace's width each, and the two cuffs into the same number
  const by = Object.fromEntries(b.lace.map((x) => [x.edge, x]));
  assert.deepEqual([by.neck.lines.length, by.cuff.lines.length, by.hem.lines.length], [1, 2, 1]);
  for (const x of b.lace) for (const l of x.lines) {
    assert.equal(l.closed, true, x.edge);
    assert.ok(whole(l.scallops) && l.scallops >= 3, `${x.edge}: ${l.scallops} scallops`);
    const pitch = l.length / l.scallops;
    assert.ok(pitch > 0.85 * w * 0.8 && pitch < 0.85 * w * 1.25, `${x.edge}: a scallop is ${(pitch * 1000).toFixed(1)} mm`);
  }
  assert.ok(Math.abs(by.cuff.lines[0].length - by.cuff.lines[1].length) < 0.002);
  assert.equal(by.cuff.lines[0].scallops, by.cuff.lines[1].scallops);

  // left and right are alike: a vertex on an edge and the one across the body from it are as far from a scallop's
  // middle; and where the neckline and the hem cross the middle in front, a scallop's middle is
  const P = shell.restCloth;
  for (const x of b.lace) {
    const E = shell.edges[x.edge], on = [];
    for (let i = 0; i < E.length; i++) if (E[i] <= 1e-4) on.push(i);
    let pairs = 0, worst = 0, front = null;
    for (const i of on) {
      if (x.edge !== 'cuff' && Math.abs(P[3 * i]) < 0.004 && (front == null || P[3 * i + 2] > P[3 * front + 2])) front = i;
      if (P[3 * i] < 0.01) continue;
      let best = 0.0015, j = -1;
      for (const k of on) { const d = Math.hypot(P[3 * k] + P[3 * i], P[3 * k + 1] - P[3 * i + 1], P[3 * k + 2] - P[3 * i + 2]); if (d < best) { best = d; j = k; } }
      if (j < 0) continue;
      pairs++;
      worst = Math.max(worst, Math.abs(off(x.phase[i]) - off(x.phase[j])));
    }
    assert.ok(pairs > 10, `${x.edge}: ${pairs} pairs`);
    assert.ok(worst < 0.2, `${x.edge}: left and right differ by ${worst.toFixed(3)} of a scallop`);
    if (front != null) assert.ok(off(x.phase[front]) < 0.15, `${x.edge}: ${off(x.phase[front]).toFixed(3)} of a scallop off its middle in front`);
  }

  // what is painted: only the band changes, most of it stays cloth, and a good part of it is cut out
  let band = 0, holes = 0, outside = 0;
  for (let i = 0; i < b.alpha.length; i++) {
    const changed = b.rgb[3 * i] !== plain.rgb[3 * i] || b.rgb[3 * i + 1] !== plain.rgb[3 * i + 1] || b.rgb[3 * i + 2] !== plain.rgb[3 * i + 2];
    if (changed) band++;
    if (b.alpha[i] < 128) { holes++; if (!changed) outside++; }
  }
  // (the lace's colour is painted under its holes too, so a cut-out texel is one that changed)
  assert.equal(outside, 0);
  assert.ok(band > 8000 && band < b.alpha.length * 0.5, `${band} texels of lace`);
  assert.ok(holes > band * 0.15 && holes < band * 0.6, `${holes} of ${band} cut out`);
});

test('trim and lines on an edge with lace start where the lace ends, and none of them is cut out', { skip: noSpec }, () => {
  const trim = '#b5482a', line = '#ffd400', w = 0.02;
  const look = { colors: { base: '#222222', trim }, trimWidth: 0.012, stripes: { color: line, count: 2, at: ['cuff'] } };
  const g = makeGarment(body(), mk('socks', {}, look)), shell = part(g, 'shell');
  const count = (b) => {
    const n = { trim: 0, line: 0, cutTrim: 0, cutLine: 0 };
    for (let i = 0; i < b.width * b.height; i++) {
      const c = `#${[0, 1, 2].map((k) => b.rgb[3 * i + k].toString(16).padStart(2, '0')).join('')}`;
      const k = c === trim ? 'trim' : c === line ? 'line' : null;
      if (!k) continue;
      n[k]++;
      if (b.alpha && b.alpha[i] < 255) n[k === 'trim' ? 'cutTrim' : 'cutLine']++;
    }
    return n;
  };
  const without = count(bakePart(shell, { ...look, lace: null })), b = bakePart(shell, { ...look, lace: lace(['cuff'], w) }), withLace = count(b);
  assert.ok(without.trim > 2000 && without.line > 2000, JSON.stringify(without));
  // the band and the lines are still there, further in. (Without lace the band is at the part's edge and the gutter
  // round the part is filled from it, so only the lines' counts compare.)
  assert.ok(withLace.trim > 2000, JSON.stringify([without, withLace]));
  assert.ok(withLace.line > without.line * 0.7 && withLace.line < without.line * 1.4, JSON.stringify([without, withLace]));
  assert.deepEqual([withLace.cutTrim, withLace.cutLine], [0, 0]);
  assert.ok(cut(b) > 500);

  // a belt painted across a waist's lace closes the holes under it: what a detail covers is whole
  const belt = '#7a1f2b', waist = { colors: { base: '#3a5f8a' }, trimWidth: 0, lace: lace(['waist'], w) };
  const pants = part(makeGarment(body(), mk('pants', {}, waist)), 'shell');
  const open = bakePart(pants, waist), belted = bakePart(pants, { ...waist, belt: { color: belt, width: 0.04, buckle: null } });
  let onBelt = 0, cutBelt = 0;
  for (let i = 0; i < belted.width * belted.height; i++) {
    if (belted.rgb[3 * i] !== 0x7a || belted.rgb[3 * i + 1] !== 0x1f || belted.rgb[3 * i + 2] !== 0x2b) continue;
    onBelt++;
    if (belted.alpha && belted.alpha[i] < 255) cutBelt++;
  }
  assert.ok(onBelt > 5000, `${onBelt} texels of belt`);
  assert.equal(cutBelt, 0);
  // (the belt hangs a little under the top edge: the scallops' tips show above it, and the gutter is filled from them)
  assert.ok(cut(open) > 2000 && cut(belted) < cut(open), `${cut(open)} cut out without a belt, ${cut(belted)} with`);
});

test('at a hem with a petticoat the lace is the petticoat\'s; with a frill alone, the frill\'s', { skip: noSpec }, () => {
  const look = { colors: { base: '#2b2b3a' }, trimWidth: 0, lace: lace(['hem'], 0.025) };
  const both = makeGarment(body(), mk('dress', { frill: 0.5, petticoat: 0.6 }, look)), looks = partLooks(look, both.parts);
  assert.deepEqual(both.parts.map((p) => p.name), ['shell', 'skirt', 'frill', 'petticoat']);
  assert.deepEqual(looks.map((l) => l.lace?.at ?? null), [null, null, null, ['hem']]);
  const petti = bakePart(part(both, 'petticoat'), looks[3]), frill = bakePart(part(both, 'frill'), looks[2]);
  assert.equal(frill.alpha, null);
  assert.ok(cut(petti) > 1000);
  // a strip is long and narrow: with lace it is baked up to 2048 texels wide
  assert.ok(petti.width === 2048 && petti.height <= 256, `${petti.width}x${petti.height}`);
  assert.deepEqual(petti.lace.map((x) => [x.edge, x.lines.length, whole(x.lines[0].scallops)]), [['hem', 1, true]]);
  // its folds are still shaded, and it takes no trim: without lace it bakes the bytes it did
  const flat = { colors: { base: '#2b2b3a' }, trimWidth: 0.01 };
  const p0 = bakePart(part(both, 'petticoat'), partLooks(flat, both.parts)[3]);
  assert.deepEqual([p0.alpha, p0.width], [null, 1024]);

  const one = makeGarment(body(), mk('skirt', { frill: 0.5 }, look)), l1 = partLooks(look, one.parts);
  assert.deepEqual(one.parts.map((p) => p.name), ['skirt', 'frill']);
  assert.deepEqual(l1.map((l) => l.lace?.at ?? null), [null, ['hem']]);
  assert.ok(cut(bakePart(part(one, 'frill'), l1[1])) > 500);
});

test('every preset and its variants: lace is painted on the edges laceEdgesOf names and on no other, in whole scallops', { skip: noSpec }, () => {
  const cases = [
    ...Object.keys(PRESETS).map((id) => [id, {}]),
    ...['crew', 'v', 'scoop', 'boat', 'turtle'].map((neckline) => ['tank', { neckline, neckDepth: 0.5 }]),
    ['tshirt', { ruffle: 1 }], ['skirt', { ruffle: 1 }], ['skirt', { pleats: 12 }], ['skirt', { pleats: 24 }], ['dress', { ruffle: 1 }],
    ['skirt', { frill: 0.5 }], ['skirt', { frill: 0.5, petticoat: 0.5 }], ['dress', { petticoat: 1 }], ['apron', { frill: 0.5 }],
    ['jacket', { open: 0 }], ['jacket', { open: 0.3 }], ['jacket', { open: 1 }], ['robe', { open: 0 }], ['robe', { open: 1 }],
    ['longsleeve', { collar: 'stand', cuff: 'band' }], ['longsleeve', { collar: 'flat', cuff: 'turned' }], ['dress', { collar: 'round' }],
    ['jacket', { open: 0.5, collar: 'flat' }], ['jacket', { open: 0, collar: 'flat', cuff: 'turned' }], ['robe', { open: 1, collar: 'round' }],
    ['hoodie', { hood: 'down' }], ['shorts', {}], ['pants', { length: 0.4 }],
  ];
  // the lines an edge's lace is cut into: a loop round the body or a limb; an open line where the cloth ends (an
  // open front's hem, an apron's edges, a collar that is not closed in front)
  for (const [id, values] of cases) {
    const p = PRESETS[id], tag = `${id} ${JSON.stringify(values)}`;
    const r = mk(id, values, { lace: lace([...EDGES]) }), g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
    const painted = new Set();
    g.parts.forEach((part, k) => {
      if (!looks[k].lace) return;
      const b = bakePart(part, looks[k]);
      // every edge the part's look names has its line, and something is cut out
      assert.deepEqual((b.lace || []).map((x) => x.edge), looks[k].lace.at, `${tag} ${part.name}`);
      assert.ok(cut(b) > 0, `${tag} ${part.name}`);
      for (const x of b.lace) {
        painted.add(x.edge);
        // one line, or two alike (two cuffs, two legs, an apron's two sides, the two ends of a frill): never crumbs
        assert.ok(x.lines.length >= 1 && x.lines.length <= 2, `${tag} ${part.name} ${x.edge}: ${x.lines.length} lines`);
        for (const l of x.lines) {
          assert.ok(l.length > 0.03, `${tag} ${part.name} ${x.edge}: a line of ${(l.length * 1000).toFixed(0)} mm`);
          assert.ok(whole(l.scallops) && l.scallops >= 1, `${tag} ${part.name} ${x.edge}: ${l.scallops} scallops`);
          const pitch = l.length / l.scallops;
          assert.ok(pitch > 0.85 * 0.02 * 0.6 && pitch < 0.85 * 0.02 * 1.6, `${tag} ${part.name} ${x.edge}: a scallop of ${(pitch * 1000).toFixed(1)} mm`);
        }
        if (x.lines.length === 2) {
          assert.equal(x.lines[0].closed, x.lines[1].closed, `${tag} ${part.name} ${x.edge}`);
          // (as long as each other within a twentieth: Spec's two sides are not cut quite alike)
          assert.ok(Math.abs(x.lines[0].length - x.lines[1].length) < 0.05 * x.lines[0].length, `${tag} ${part.name} ${x.edge}: ${x.lines.map((l) => (l.length * 1000).toFixed(1))} mm`);
          assert.equal(x.lines[0].scallops, x.lines[1].scallops, `${tag} ${part.name} ${x.edge}`);
        }
      }
    });
    const want = laceEdgesOf(p.family, p.style, { ...p.values, ...values });
    assert.deepEqual([...painted].sort(), [...want].sort(), tag);
  }
});

test('the skin under lace stays drawn: no hole is over skin the garment hides', { skip: noSpec }, () => {
  const w = LACE_WIDTH.max;
  let was = 0;
  for (const id of Object.keys(PRESETS)) {
    const p = PRESETS[id], look = { lace: lace(laceEdgesOf(p.family, p.style, p.values), w) };
    const g = makeGarment(body(), mk(id)), shell = part(g, 'shell');
    // (a skirt and a hat hide no skin)
    if (!g.covered) { assert.equal(coveredWith(g, look), null, id); continue; }
    assert.equal(g.skinOf.length, body().count);
    const hid = coveredWith(g, look);
    assert.notEqual(hid, g.covered);
    let shown = 0;
    for (let i = 0; i < hid.length; i++) { assert.ok(hid[i] <= g.covered[i]); if (g.covered[i] && !hid[i]) shown++; }
    // (a narrow band hides little skin or none: it leaves 2 cm drawn at each edge, as every garment does)
    const hides = g.covered.reduce((n, c) => n + c, 0);
    if (hides < 50 && ['neckwear', 'wrap'].includes(p.family)) continue;
    assert.ok(shown > 0, `${id}: ${shown} vertices shown again`);
    // every point of the cloth where a hole can be (the outer three quarters of the band): the skin nearest it
    const at = look.lace.at.filter((name) => shell.edges[name]), R = shell.restCloth, I = shell.index, B = body().index;
    let inBand = 0, over = 0, before = 0;
    for (let t = 0; t < I.length; t += 3) {
      for (const k of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]]) {
        let d = 1;
        for (const name of at) { const E = shell.edges[name]; d = Math.min(d, k[0] * E[I[t]] + k[1] * E[I[t + 1]] + k[2] * E[I[t + 2]]); }
        if (d >= w * 0.75) continue;
        inBand++;
        const q = [0, 1, 2].map((x) => k[0] * R[3 * I[t] + x] + k[1] * R[3 * I[t + 1] + x] + k[2] * R[3 * I[t + 2] + x]);
        const h = nearest(skin(), q, 0.08);
        if (!h) continue;
        const tri = [B[h.tri * 3], B[h.tri * 3 + 1], B[h.tri * 3 + 2]];
        if (tri.every((i) => hid[i])) over++;
        if (tri.every((i) => g.covered[i])) before++;
      }
    }
    assert.ok(inBand > 300, `${id}: ${inBand} points`);
    assert.equal(over, 0, `${id}: ${over} of ${inBand} points of lace over hidden skin`);
    was += before;
  }
  // (without the rule some were: at 30 mm the band reaches past the 2 cm a garment leaves drawn at its edges)
  assert.ok(was > 200, `${was} points were over hidden skin to begin with`);
  // without lace, and for a garment that hides no skin, what the garment says
  const tee = makeGarment(body(), mk('tshirt'));
  assert.equal(coveredWith(tee, { lace: null }), tee.covered);
  assert.equal(coveredWith(tee, { lace: lace(['sole']) }), tee.covered);
  const skirt = makeGarment(body(), mk('skirt'));
  assert.equal(coveredWith(skirt, { lace: lace(['hem']) }), null);
});

test('a lined part with lace: its lining has the same holes, on the same UVs', { skip: noSpec }, () => {
  const look = { colors: { base: '#3d4466', lining: '#8a2f3c' }, trimWidth: 0, lace: lace(['cuff', 'hem']) };
  const g = makeGarment(body(), mk('jacket', {}, look)), shell = part(g, 'shell'), own = partLooks(look, g.parts)[0];
  const inside = liningLook(own);
  assert.deepEqual(inside, { shading: undefined, colors: { base: '#8a2f3c' }, lace: own.lace });
  const a = bakePart(shell, own), b = bakePart(shell, inside);
  assert.deepEqual([b.width, b.height], [a.width, a.height]);
  assert.deepEqual([...b.uv], [...a.uv]);
  assert.deepEqual([...b.alpha], [...a.alpha]);
  // no lace, or no lining: one flat lining, as before
  assert.equal(liningLook({ ...own, lace: null }), null);
  assert.equal(liningLook({ ...own, colors: { base: '#3d4466' } }), null);
});

test('items: a part with lace is cut out (MASK at one half, a picture with alpha), and the others are as they were', { skip: noSpec }, async () => {
  const recipes = [
    mk('tshirt', {}, { colors: { base: '#3a5f8a' }, trimWidth: 0, lace: lace(['neck', 'cuff', 'hem']) }),
    mk('dress', { frill: 0.5, petticoat: 0.6 }, { colors: { base: '#2b2b3a', lining: '#8a2f3c' }, trimWidth: 0, lace: lace(['cuff', 'hem'], 0.025) }),
    mk('socks', {}, { colors: { base: '#222222' }, trimWidth: 0 }),
  ];
  const made = await outfitItems(spec(), recipes, { meta: META });
  const seen = [];
  for (const [i, m] of made.entries()) {
    assert.deepEqual(await checkItem(m.bytes), [], recipes[i].preset);
    const item = await readItem(m.bytes), glb = parseGlb(item.entries.get('model.glb'));
    // a PNG's colour type: 2 without alpha, 6 with
    const kind = (mat) => {
      const t = mat.pbrMetallicRoughness.baseColorTexture;
      if (!t) return 'flat';
      const v = glb.json.bufferViews[glb.json.images[glb.json.textures[t.index].source].bufferView];
      return glb.bin[(v.byteOffset || 0) + 25] === 6 ? 'alpha' : 'rgb';
    };
    const own = glb.json.materials.filter((x) => /_MToon$|_lining$/.test(x.name) && !/^N00/.test(x.name));
    seen.push(own.map((x) => `${x.name.replace(/^[^_]*_?/, '') || 'MToon'} ${x.alphaMode || 'OPAQUE'}${x.alphaCutoff != null ? ` ${x.alphaCutoff}` : ''} ${kind(x)}`));
    if (recipes[i].preset !== 'socks') assert.equal(JSON.parse(new TextDecoder().decode(item.entries.get('extensions/x-xocialize.outfit-recipe/recipe.json'))).bake, OUTFIT_BAKE_VERSION);
  }
  // the T-shirt: one part, cut out
  assert.deepEqual(seen[0], ['MToon MASK 0.5 alpha']);
  // the dress, lined: the bodice with lace at its cuffs and its lining with the same holes; the skirt flat with the
  // flat lining; the frill painted for its folds, whole; the petticoat with the hem's lace, and its lining
  assert.deepEqual(seen[1].sort(), [
    'frill_MToon OPAQUE rgb', 'lining_MToon OPAQUE flat', 'petticoat_MToon MASK 0.5 alpha', 'petticoat_lining_MToon MASK 0.5 alpha',
    'shell_MToon MASK 0.5 alpha', 'shell_lining_MToon MASK 0.5 alpha', 'skirt_MToon OPAQUE flat',
  ].sort());
  // socks without lace: no texture and no cut-out
  assert.deepEqual(seen[2], ['MToon OPAQUE flat']);

  // worn: the character's file keeps the cut-out, and the skin under the lace is not hidden (VRMX-A §5.2: under a
  // cut-out garment only where its picture is solid)
  const wear = async (list) => {
    const b = createBundle({ avatar: spec() });
    for (const m of list) { const { id } = await addItem(b, m.bytes); await putOn(b, id); }
    return drawAvatar(b, { spec: spec() });
  };
  const worn = await wear(made);
  const mats = parseGlb(worn.bytes).json.materials.filter((x) => x.alphaMode === 'MASK' && !/^N00/.test(x.name)).map((x) => `${x.name} ${x.alphaCutoff}`);
  // (a dress takes a top's place: the character wears the dress and the socks)
  assert.deepEqual(mats, ['Dress_shell_MToon 0.5', 'Dress_shell_lining_MToon 0.5', 'Dress_petticoat_MToon 0.5', 'Dress_petticoat_lining_MToon 0.5']);
  const plain = await wear(await outfitItems(spec(), recipes.map((r) => ({ ...r, look: { ...r.look, lace: null } })), { meta: META }));
  const share = (r) => r.hidden.images.reduce((s, x) => s + x.hidden, 0);
  assert.ok(worn.hidden.why.lace > 1000, JSON.stringify(worn.hidden.why));
  assert.ok(!plain.hidden.why.lace, JSON.stringify(plain.hidden.why));
  assert.ok(share(worn) > share(plain) * 0.75 && share(worn) < share(plain), `${share(worn)} texels of skin hidden with lace, ${share(plain)} without`);
});

test('worn on a reshaped body a laced, lined dress is built again by its recipe, still cut out, the skin under its lace kept', { skip: noSpec }, async (t) => {
  const look = { colors: { lining: '#d8c7a3' }, lace: lace(['neck', 'cuff', 'hem'], 0.02) };
  const made = await outfitItems(spec(), [mk('dress', { petticoat: 0.5 }, look)], { meta: META });
  const cutOut = (bytes) => parseGlb(bytes).json.materials.filter((x) => x.alphaMode === 'MASK' && !/^N00/.test(x.name)).map((x) => `${x.name} ${x.alphaCutoff} ${x.pbrMetallicRoughness.baseColorTexture ? 'picture' : 'flat'}`);
  const want = ['Dress_shell_MToon 0.5 picture', 'Dress_shell_lining_MToon 0.5 picture', 'Dress_petticoat_MToon 0.5 picture', 'Dress_petticoat_lining_MToon 0.5 picture'];
  const wear = async (edits) => {
    const b = createBundle({ avatar: spec() });
    const { id } = await addItem(b, made[0].bytes); await putOn(b, id);
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    return { id, r: await drawAvatar(b, { spec: spec() }) };
  };
  const onSpec = await wear(null);
  assert.deepEqual(cutOut(onSpec.r.bytes), want);
  for (const edits of [{ 'body.slender': 1, 'body.waistSize': -1 }, { 'body.physique': 1, 'body.height': -1 }]) {
    const { id, r } = await wear(edits), tag = JSON.stringify(edits);
    // built again from its recipe on that body, not laid on by Spec-fit
    assert.equal(r.methods[id], 'recipe', tag);
    // the same four cut-out materials, each with its picture
    assert.deepEqual(cutOut(r.bytes), want, tag);
    // and the skin under the lace is kept, about as much of it as on Spec
    assert.ok(r.hidden.why.lace > 0.5 * onSpec.r.hidden.why.lace, `${tag}: ${JSON.stringify(r.hidden.why)} against ${JSON.stringify(onSpec.r.hidden.why)}`);
    t.diagnostic(`${tag}: ${r.hidden.why.lace} texels of skin kept under lace (${onSpec.r.hidden.why.lace} on Spec)`);
  }
});

test('a recipe document with lace rebuilds as it was made; the bake is the same every time', { skip: noSpec }, () => {
  const r = mk('socks', {}, { colors: { base: '#222222' }, trimWidth: 0, lace: lace(['cuff'], 0.018, '#f4f1ea') });
  const g = makeGarment(body(), r), look = partLooks(r.look, g.parts)[0];
  assert.equal(recipeDocument(r, g.parts).bake, OUTFIT_BAKE_VERSION);
  const a = bakePart(part(g, 'shell'), look), b = bakePart(part(makeGarment(body(), structuredClone(r)), 'shell'), structuredClone(look));
  assert.equal(pngHash(a), pngHash(b));
  // without holes a picture has no alpha: the PNG is the three-channel one it was
  const flat = bakePart(part(g, 'shell'), { ...look, lace: null, trimWidth: 0.01, colors: { base: '#222222', trim: '#b5482a' } });
  assert.equal(flat.alpha, null);
  assert.equal(encodePng(flat.width, flat.height, flat.rgb)[25], 2);
  assert.equal(encodePng(a.width, a.height, a.rgb, a.alpha)[25], 6);
});

test('three lace bakes are pinned: the same bytes in Node, in a browser\'s page and in the Mac app\'s page', { skip: noSpec }, () => {
  // (as the Item Designer makes them: a preset, lace in the pale colour at 20 mm; a petticoat in its pale colour)
  const pin = (id, values, at, name, colors) => {
    const r = mk(id, values, { lace: lace(at, 0.02, '#f4f1ea'), ...(colors ? { colors } : {}) });
    const g = makeGarment(body(), r), k = g.parts.findIndex((p) => p.name === name);
    return pngHash(bakePart(g.parts[k], partLooks(r.look, g.parts)[k]));
  };
  assert.deepEqual([
    pin('tshirt', {}, ['neck', 'cuff', 'hem'], 'shell'),
    pin('dress', { petticoat: 0.5 }, ['hem'], 'petticoat', { petticoat: '#f4f1ea' }),
    pin('socks', {}, ['cuff'], 'shell'),
  ], ['c43890b6b48d2533', '5a1697d116fed3d7', 'ae15d8e00d720cdb']);
});
