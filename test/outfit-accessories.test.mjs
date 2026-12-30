// Accessories, the first set (src/outfit/build.js): a band is the skin between two cuts across what it goes round —
// a choker round the neck, a band round one or both arms or legs, a belt round the waist. Each is a closed ring of
// the width asked for all the way round; it is worn in its own layer, pushed out square to what it goes round over
// the clothes under it; and it is written as a body accessory, of which a character wears any number. On a reshaped
// body it is the same mesh, carried there: as much wider as what it goes round is longer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FAMILIES, FAMILY_NAMES, FIELDS, SIDES, PRESETS, EDGES, fieldsOf, edgesOf, laceEdgesOf, borderEdgesOf, itemTypeOf, layerOf,
  newRecipe, checkRecipe, outfitBody, outfitLandmarks, makeGarment, buildValues, ringSpan, buildOutfit, buildOrder, wornOver,
  needsBake, partLooks, bakePart, encodePng, outfitItems, OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, closetOf, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning, makeSurface, nearest } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';
import { clearInner } from '../src/outfit/clear.js';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const BANDS = ['choker', 'wristbands', 'armcovers', 'garter', 'belt'];
const SHAPES = {
  thin: { 'body.slender': 1, 'body.waistSize': -1 },
  heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
  tall: { 'body.height': 1, 'body.neckLength': 1 },
  short: { 'body.height': -1, 'body.legLength': -1 },
};
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mm = (x) => +(x * 1000).toFixed(1);
const at = (p, i) => [p.position[3 * i], p.position[3 * i + 1], p.position[3 * i + 2]];
function shapedBody(e) {
  const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
}

// A part's pieces and the loops of its open edge, its vertices welded by place (a part splits them at a uv seam).
function shapeOf(part) {
  const P = part.position, key = new Map(), w = new Int32Array(part.count);
  for (let i = 0; i < part.count; i++) {
    const k = `${P[3 * i].toFixed(5)},${P[3 * i + 1].toFixed(5)},${P[3 * i + 2].toFixed(5)}`;
    if (!key.has(k)) key.set(k, key.size);
    w[i] = key.get(k);
  }
  const par = Int32Array.from({ length: key.size }, (_, i) => i);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const uses = new Map(), I = part.index;
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = w[I[t + e]], b = w[I[t + (e + 1) % 3]];
    par[find(a)] = find(b);
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  const pieces = new Set();
  for (let i = 0; i < key.size; i++) pieces.add(find(i));
  const nb = new Map(), link = (a, b) => { if (!nb.has(a)) nb.set(a, []); nb.get(a).push(b); };
  for (const [k, c] of uses) if (c === 1) { const [a, b] = k.split('_').map(Number); link(a, b); link(b, a); }
  const seen = new Set();
  let loops = 0, closed = 0;
  for (const s of nb.keys()) {
    if (seen.has(s)) continue;
    seen.add(s); loops++;
    let cur = s, n = 1;
    for (;;) {
      const nx = nb.get(cur).find((x) => !seen.has(x));
      if (nx === undefined) { if (n > 2 && nb.get(cur).includes(s)) closed++; break; }
      seen.add(nx); cur = nx; n++;
    }
  }
  return { pieces: pieces.size, loops, closed };
}
// a band's width all the way round: from each vertex of its upper edge, how far the nearest of its lower edge is
function widthOf(part) {
  const up = [], lo = [];
  for (let i = 0; i < part.count; i++) { if (part.edges.upper[i] < 1e-4) up.push(at(part, i)); if (part.edges.lower[i] < 1e-4) lo.push(at(part, i)); }
  let min = Infinity, max = 0;
  for (const a of up) {
    let d = Infinity;
    for (const b of lo) d = Math.min(d, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    min = Math.min(min, d); max = Math.max(max, d);
  }
  return { min, max, up: up.length, lo: lo.length };
}
// what a band would be on a body: its span, by that body's own joints
const spanOn = (r, b) => ringSpan(r.family, r.style, buildValues(r), outfitLandmarks(b.joints), b.joints);
// how many of the inner parts' vertices lie outside the outer cloth, straight out from it (as the layers' tests measure)
function showingThrough(innerParts, outerParts, skin, by = 0.0005) {
  let n = 0, most = 0;
  for (const o of outerParts) {
    const normals = new Float32Array(o.count * 3);
    for (let i = 0; i < o.count; i++) {
      const k = 3 * i, h = nearest(skin, at(o, i), 0.3);
      const s = h && h.n[0] * o.normal[k] + h.n[1] * o.normal[k + 1] + h.n[2] * o.normal[k + 2] < 0 ? -1 : 1;
      for (let c = 0; c < 3; c++) normals[k + c] = s * o.normal[k + c];
    }
    const S = makeSurface(o.position, o.index, { normals, cell: 0.03 });
    for (const p of innerParts) for (let i = 0; i < p.count; i++) {
      const P = at(p, i), h = nearest(S, P, 0.06);
      if (!h) continue;
      const d = [P[0] - h.q[0], P[1] - h.q[1], P[2] - h.q[2]], proj = d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2];
      if (proj > by && proj > 0.95 * Math.hypot(...d)) { n++; most = Math.max(most, proj); }
    }
  }
  return { n, most };
}

test('the vocabulary: neckwear and bands, their values, edges, layers and the kind of item each is', () => {
  assert.ok(FAMILY_NAMES.includes('neckwear') && FAMILY_NAMES.includes('wrap'));
  assert.equal(FAMILIES.wrap.label, 'Band');
  assert.deepEqual(Object.keys(FAMILIES.neckwear.styles), ['choker', 'tie', 'bow']);
  assert.deepEqual(Object.keys(FAMILIES.wrap.styles), ['arm', 'leg', 'waist']);
  assert.deepEqual([...SIDES], ['both', 'left', 'right']);
  assert.deepEqual([FIELDS.side.type, FIELDS.side.default, FIELDS.side.optional], ['enum', 'both', true]);
  // a limb's band says which side; a choker and a belt go round the middle
  assert.deepEqual(fieldsOf('wrap', 'arm'), ['length', 'rise', 'fit', 'thickness', 'side']);
  assert.deepEqual(fieldsOf('wrap', 'leg'), ['length', 'rise', 'fit', 'thickness', 'side']);
  assert.deepEqual(fieldsOf('wrap', 'waist'), ['length', 'rise', 'fit', 'thickness']);
  assert.deepEqual(fieldsOf('neckwear', 'choker'), ['length', 'rise', 'fit', 'thickness']);
  // a band has two edges and no others; lace and a border go on either
  assert.deepEqual(EDGES.slice(-2), ['upper', 'lower']);
  for (const id of BANDS) {
    const { family, style, values } = PRESETS[id];
    assert.deepEqual([...edgesOf(family, style, values)], ['upper', 'lower'], id);
    assert.deepEqual([...laceEdgesOf(family, style, values)], ['upper', 'lower'], id);
    assert.deepEqual([...borderEdgesOf(family, style, values)], ['upper', 'lower'], id);
    // a body accessory, worn by the bones it goes round (VRMX-W §6): a character wears any number
    assert.deepEqual(itemTypeOf(family, style), { kind: 'worn', type: 'bodyAccessory', slot: 'accessory' }, id);
    assert.deepEqual(checkRecipe(newRecipe(id)).filter((f) => f.severity === 'error'), [], id);
  }
  // a band round a leg is over socks and leggings (1) and under a skirt (2); the others over tops and dresses, under
  // an apron (3) and a coat (4)
  assert.deepEqual([layerOf('wrap', 'leg'), layerOf('wrap', 'arm'), layerOf('wrap', 'waist'), layerOf('neckwear', 'choker')], [1.5, 2.5, 2.5, 2.5]);
  assert.deepEqual([layerOf('socks', 'basic'), layerOf('skirt', 'basic'), layerOf('apron', 'basic'), layerOf('outer', 'jacket')], [1, 2, 3, 4]);
  // the families before them are what they were
  assert.deepEqual(itemTypeOf('headwear', 'beanie'), { kind: 'pin', type: 'hat', slot: 'accessory', bone: 'head' });
  assert.deepEqual(itemTypeOf('apron', 'basic'), { kind: 'worn', type: 'bodyAccessory', slot: 'accessory' });
  assert.equal(itemTypeOf('top', 'regular').slot, 'tops');
  assert.equal(itemTypeOf('nothing', 'x'), null);
  assert.equal(layerOf('nothing', 'x'), null);
  // a side is said in words, and a wrong one is refused
  assert.ok(checkRecipe(newRecipe('garter', { values: { side: 'middle' } })).some((f) => f.severity === 'error'));
});

test('each band is a closed ring of the width asked for, all the way round', { skip: noSpec }, (t) => {
  const L = outfitLandmarks(body().joints);
  const want = { choker: [1, 2], wristbands: [2, 4], armcovers: [2, 4], garter: [1, 2], belt: [1, 2] };
  for (const id of BANDS) {
    const r = newRecipe(id), g = makeGarment(body(), r);
    assert.equal(g.parts.length, 1, id);
    const p = g.parts[0], s = shapeOf(p), w = widthOf(p), span = spanOn(r, body());
    // one ring, or one on each side; two edges each, and both closed (no gap anywhere round it)
    assert.deepEqual([s.pieces, s.loops, s.closed], [want[id][0], want[id][1], want[id][1]], id);
    // within 4 mm of the width asked, at its narrowest and its widest (the skin is not a cylinder: a cut across the
    // bone is a little further apart along the skin where the limb swells)
    assert.ok(w.min > span.width - 0.004 && w.max < span.width + 0.006, `${id}: asked ${mm(span.width)} mm, ${mm(w.min)} to ${mm(w.max)}`);
    // it hides the skin well inside it and nothing else
    let hidden = 0;
    for (const c of g.covered) hidden += c;
    assert.ok(id === 'armcovers' ? hidden > 300 : hidden < 60, `${id}: ${hidden} skin vertices hidden`);
    t.diagnostic(`${id}: ${p.count} vertices, asked ${mm(span.width)} mm, ${mm(w.min)} to ${mm(w.max)} mm; ${hidden} skin vertices hidden`);
  }
  // a choker is on the neck: below the chin, above the shoulders' slope, and no more than the neck has
  const ch = (values) => { const p = makeGarment(body(), newRecipe('choker', { values })).parts[0]; return { p, s: shapeOf(p), w: widthOf(p) }; };
  const J = body().joints;
  for (const rise of [0, 0.5, 1]) for (const length of [0, 0.5, 1]) {
    const c = ch({ rise, length }), ys = Array.from({ length: c.p.count }, (_, i) => c.p.position[3 * i + 1]);
    assert.deepEqual([c.s.pieces, c.s.closed], [1, 2], `choker rise ${rise} length ${length}`);
    assert.ok(Math.min(...ys) > J.neck[1] - 0.03 && Math.max(...ys) < J.head[1] + 0.005, `choker rise ${rise} length ${length}: y ${mm(Math.min(...ys))} to ${mm(Math.max(...ys))}`);
    assert.ok(c.w.max < 0.045, `choker length ${length}: ${mm(c.w.max)} mm`);
  }
  assert.ok(ch({ length: 1 }).w.min > ch({ length: 0 }).w.max + 0.01, 'a wide choker is wider');
  // a belt is at the waist, a garter on the thigh, wristbands at the wrists
  const ys = (id, values) => { const p = makeGarment(body(), newRecipe(id, { values })).parts[0]; let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.position[3 * i + 1]); hi = Math.max(hi, p.position[3 * i + 1]); } return [lo, hi]; };
  const belt = ys('belt'), garter = ys('garter', { side: 'both' });
  assert.ok(belt[0] > L.highHipY - 0.06 && belt[1] < L.waistY + 0.06, `belt y ${mm(belt[0])} to ${mm(belt[1])}`);
  assert.ok(garter[0] > L.kneeY + 0.05 && garter[1] < L.crotchY + 0.01, `garter y ${mm(garter[0])} to ${mm(garter[1])}`);
  // rise moves a band along what it is on: a belt up the waist, a garter up the leg
  assert.ok(ys('belt', { rise: 1 })[0] > ys('belt', { rise: 0 })[0] + 0.02);
  assert.ok(ys('garter', { rise: 0.2 })[1] < L.kneeY && ys('garter', { rise: 0.2 })[0] > L.ankleY);
});

test('one side or both: a limb\'s band on the left, the right, or one on each', { skip: noSpec }, () => {
  for (const id of ['wristbands', 'garter']) {
    const xs = (side) => { const p = makeGarment(body(), newRecipe(id, { values: { side } })).parts[0]; return { p, min: Math.min(...Array.from({ length: p.count }, (_, i) => p.position[3 * i])), max: Math.max(...Array.from({ length: p.count }, (_, i) => p.position[3 * i])) }; };
    const left = xs('left'), right = xs('right'), both = xs('both');
    // the wearer's left is +x (the tops of the thighs are 2 cm from the middle)
    assert.ok(left.min > 0.01 && right.max < -0.01 && both.min < -0.01 && both.max > 0.01, `${id}: left from ${mm(left.min)}, right to ${mm(right.max)}`);
    assert.deepEqual([shapeOf(left.p).pieces, shapeOf(right.p).pieces, shapeOf(both.p).pieces], [1, 1, 2], id);
    // one side is half of both, mirrored
    assert.ok(Math.abs(left.p.count + right.p.count - both.p.count) <= 2, `${id}: ${left.p.count} + ${right.p.count} against ${both.p.count}`);
    assert.ok(Math.abs(left.max + right.min) < 0.002 && Math.abs(left.max - both.max) < 1e-6, id);
  }
});

test('on a reshaped body a band is the same mesh, carried there: closed, and as wide as that body makes it', { skip: noSpec }, (t) => {
  const onSpec = Object.fromEntries(BANDS.map((id) => [id, makeGarment(body(), newRecipe(id)).parts[0]]));
  for (const [name, e] of Object.entries(SHAPES)) {
    const on = shapedBody(e), got = [];
    for (const id of BANDS) {
      const r = newRecipe(id), p = makeGarment(body(), r, { on }).parts[0], s = shapeOf(p), w = widthOf(p), was = widthOf(onSpec[id]);
      // cut on Spec, so the item's own vertices, triangles and UVs: what the fitting needs to build it again on a body
      // (src/fit/worn.js), and what its bones carry there
      assert.equal(p.count, onSpec[id].count, `${id} on ${name}`);
      assert.deepEqual(p.index, onSpec[id].index, `${id} on ${name}`);
      assert.deepEqual(p.uv, onSpec[id].uv, `${id} on ${name}`);
      assert.ok(s.closed === s.loops && s.loops === 2 * s.pieces, `${id} on ${name}: ${JSON.stringify(s)}`);
      // a body thinner or heavier leaves its width alone; one taller or shorter stretches it as it does the neck, the
      // limb or the waist it is on (a recorded limit: a ribbon's width would be its own)
      const k = [w.min / was.min, w.max / was.max];
      if (name === 'thin' || name === 'heavy') assert.ok(Math.abs(w.min - was.min) < 0.002 && Math.abs(w.max - was.max) < 0.002, `${id} on ${name}: ${mm(w.min)} to ${mm(w.max)}, on Spec ${mm(was.min)} to ${mm(was.max)}`);
      else assert.ok(k.every((x) => x > 0.75 && x < 1.7), `${id} on ${name}: ${mm(w.min)} to ${mm(w.max)}, on Spec ${mm(was.min)} to ${mm(was.max)}`);
      got.push(`${id} ${mm(w.min)}–${mm(w.max)}`);
    }
    t.diagnostic(`${name}: ${got.join(', ')}`);
  }
});

test('layers: a belt over the shirt and the skirt, wristbands over a sleeve and under a coat, a garter over a stocking and under the skirt', { skip: noSpec }, (t) => {
  const ids = (list) => list.map((r) => r.preset);
  const recipes = ['belt', 'jacket', 'garter', 'skirt', 'wristbands', 'longsleeve', 'socks', 'choker', 'apron'].map((id) => newRecipe(id));
  const order = ids(buildOrder(recipes).map((i) => recipes[i]));
  const before = (a, b) => assert.ok(order.indexOf(a) < order.indexOf(b), `${a} before ${b}: ${order.join(', ')}`);
  before('socks', 'garter'); before('garter', 'skirt'); before('skirt', 'belt'); before('longsleeve', 'belt'); before('longsleeve', 'wristbands');
  before('belt', 'apron'); before('wristbands', 'jacket'); before('choker', 'jacket'); before('longsleeve', 'choker');
  const over = wornOver(recipes), names = (id) => ids(over[recipes.findIndex((r) => r.preset === id)].map((i) => recipes[i]));
  // (by layer alone: a top is under a garter as a stocking is, though they never meet)
  assert.ok(names('garter').includes('socks') && !names('garter').includes('skirt') && !names('garter').includes('belt'));
  assert.ok(names('skirt').includes('garter') && !names('skirt').includes('belt'));
  assert.ok(['longsleeve', 'skirt', 'garter', 'socks'].every((x) => names('belt').includes(x)) && !names('belt').includes('apron'));
  assert.ok(names('jacket').includes('wristbands') && names('jacket').includes('belt') && names('jacket').includes('choker'));

  const bodies = { spec: null, thin: shapedBody(SHAPES.thin), heavy: shapedBody(SHAPES.heavy) };
  for (const [name, on] of Object.entries(bodies)) {
    const b = on ?? body(), skin = makeSurface(b.pos, b.index, { cell: 0.02 });
    const cases = [
      [['longsleeve', {}], ['skirt', {}], ['belt', {}]],
      [['longsleeve', {}], ['wristbands', {}]],
      [['hoodie', {}], ['armcovers', { rise: 0.5, length: 0.5 }]],
      [['socks', { length: 1 }], ['garter', { rise: 0.7, side: 'both' }]],
      [['shirt', {}], ['choker', { rise: 0 }]],
    ];
    for (const list of cases) {
      const rs = list.map(([id, values]) => newRecipe(id, { values })), built = buildOutfit(body(), rs, on ? { on } : {});
      const band = built.at(-1), tag = `${list.map((x) => x[0]).join(' + ')} on ${name}`;
      for (const under of built.slice(0, -1)) {
        const through = showingThrough(under.parts.filter((p) => !p.out), band.parts, skin);
        assert.ok(through.n === 0, `${tag}: ${through.n} of ${under.recipe?.preset ?? 'the garment under it'} through the band, by ${mm(through.most)} mm`);
      }
      // still a closed ring of its own width: pushed out square to what it goes round, its edges where they were cut
      const p = band.parts[0], s = shapeOf(p), w = widthOf(p), span = spanOn(rs.at(-1), b);
      assert.ok(s.closed === s.loops, tag);
      assert.ok(w.min > span.width - 0.005 && w.max < span.width + 0.012, `${tag}: asked ${mm(span.width)} mm, ${mm(w.min)} to ${mm(w.max)}`);
    }
    // a belt over a loose shirt and a skirt keeps a level edge (pushed out along its own normals, its lower edge went
    // up and down by 28 mm round the waist)
    const belt = buildOutfit(body(), ['longsleeve', 'skirt', 'belt'].map((id) => newRecipe(id)), on ? { on } : {}).at(-1), p = belt.parts[0];
    const lo = [], up = [];
    for (let i = 0; i < p.count; i++) { if (p.edges.lower[i] < 1e-4) lo.push(p.position[3 * i + 1]); if (p.edges.upper[i] < 1e-4) up.push(p.position[3 * i + 1]); }
    assert.ok(belt.cleared.most > 0.005, `${name}: the belt is pushed out`);
    assert.ok(Math.max(...lo) - Math.min(...lo) < 0.008 && Math.max(...up) - Math.min(...up) < 0.008, `${name}: lower edge within ${mm(Math.max(...lo) - Math.min(...lo))} mm, upper within ${mm(Math.max(...up) - Math.min(...up))} mm`);
    t.diagnostic(`${name}: belt pushed out by up to ${mm(belt.cleared.most)} mm, its lower edge level within ${mm(Math.max(...lo) - Math.min(...lo))} mm`);
  }
  // a band is pushed out only by the cloth it is over: a choker is left alone by a neckline below it (with every cloth
  // within 6 cm counted, as a covering garment's is, a shirt's neckline 38 mm down pushed it out by up to 32 mm), and by a collar,
  // which goes round it; a belt by a crop top that ends above it; wristbands by a short sleeve
  for (const list of [[['shirt', {}], ['choker', {}]], [['shirt', {}], ['choker', { rise: 0 }]], [['hoodie', {}], ['choker', {}]], [['shirt', { collar: 'stand' }], ['choker', { rise: 0.5 }]],
    [['shirt', { collar: 'flat' }], ['choker', { rise: 0 }]], [['crop', {}], ['belt', {}]], [['tshirt', {}], ['wristbands', {}]], [['socks', {}], ['garter', { side: 'both' }]]]) {
    const rs = list.map(([id, values]) => newRecipe(id, { values }));
    assert.deepEqual(checkRecipe(rs[0]).filter((f) => f.severity === 'error'), [], list[0][0]);
    const band = buildOutfit(body(), rs).at(-1), alone = makeGarment(body(), rs.at(-1)).parts[0];
    assert.deepEqual(band.cleared, { moved: 0, most: 0 }, list.map((x) => x[0]).join(' + '));
    assert.deepEqual(band.parts[0].position, alone.position, list.map((x) => x[0]).join(' + '));
    assert.deepEqual(band.parts[0].normal, alone.normal, list.map((x) => x[0]).join(' + '));
  }
  // a coat is cleared over a band as over any garment: its sleeve goes round the wristband on the long sleeve's end.
  // Measured round the forearm's bone (the pushed sleeve has a step in it, and straight out from the step's face is
  // along the arm): no vertex of the band further from the bone than the sleeve is beside it
  const built = buildOutfit(body(), ['longsleeve', 'wristbands', 'jacket'].map((id) => newRecipe(id)));
  assert.ok(built[2].cleared.moved > 0);
  const J = body().joints, A = J.leftLowerArm, H = J.leftHand, len = Math.hypot(H[0] - A[0], H[1] - A[1], H[2] - A[2]), u = [0, 1, 2].map((c) => (H[c] - A[c]) / len);
  const round = (P) => { const d = [0, 1, 2].map((c) => P[c] - A[c]), along = d[0] * u[0] + d[1] * u[1] + d[2] * u[2], off = [0, 1, 2].map((c) => d[c] - along * u[c]), r = Math.hypot(...off); return { along, r, dir: off.map((x) => x / (r || 1)) }; };
  const sleeve = [], shell = built[2].parts.find((p) => p.name === 'shell');
  for (let i = 0; i < shell.count; i++) if (shell.position[3 * i] > A[0]) sleeve.push(round(at(shell, i)));
  let outside = 0, beside = 0, most = 0;
  const band = built[1].parts[0];
  for (let i = 0; i < band.count; i++) {
    if (band.position[3 * i] < 0) continue;
    const b = round(at(band, i));
    const near = sleeve.filter((q) => Math.abs(q.along - b.along) < 0.012 && q.dir[0] * b.dir[0] + q.dir[1] * b.dir[1] + q.dir[2] * b.dir[2] > 0.85);
    if (!near.length) continue; // past the sleeve's end: the band shows there, as a cuff does
    beside++;
    const over = Math.max(...near.map((q) => q.r));
    if (b.r > over + 0.001) { outside++; most = Math.max(most, b.r - over); }
  }
  t.diagnostic(`a jacket over wristbands: ${built[2].cleared.moved} of its vertices pushed out, by up to ${mm(built[2].cleared.most)} mm; of the ${beside} of a band's vertices beside its sleeve, ${outside} outside it`);
  assert.ok(beside > 40 && outside === 0, `${outside} of ${beside} outside the sleeve, by up to ${mm(most)} mm`);
});

test('a choker goes on the neck: over cloth that lies close all round, under any other', { skip: noSpec }, () => {
  const skin = makeSurface(body().pos, body().index, { cell: 0.02 }), choker = () => makeGarment(body(), newRecipe('choker')).parts[0], alone = choker();
  // cloth round the neck, higher and lower than the choker, this far off the skin; from the back only as far as `share`
  const cloth = (off, share = 1) => {
    const p = makeGarment(body(), newRecipe('choker', { values: { length: 1, thickness: 0 } })).parts[0], g = { ...p, position: p.position.slice() };
    for (let i = 0; i < p.count; i++) { const v = at(p, i), h = nearest(skin, v, 0.1); for (let c = 0; c < 3; c++) g.position[3 * i + c] = h.q[c] + h.n[c] * off; }
    if (share < 1) { const z = Array.from({ length: p.count }, (_, i) => p.position[3 * i + 2]).sort((a, b) => a - b)[Math.floor(share * p.count)], t = []; for (let i = 0; i < p.index.length; i += 3) if ([0, 1, 2].every((k) => p.position[3 * p.index[i + k] + 2] <= z)) t.push(p.index[i], p.index[i + 1], p.index[i + 2]); g.index = Uint32Array.from(t); }
    return { parts: [g], cloth: 0.2 };
  };
  const off = (p) => Array.from({ length: p.count }, (_, i) => { const v = at(p, i), h = nearest(skin, v, 0.1); return (v[0] - h.q[0]) * h.n[0] + (v[1] - h.q[1]) * h.n[1] + (v[2] - h.q[2]) * h.n[2]; });
  const over = (inner) => { const p = choker(); clearInner(body(), [p], [inner], 0.2, skin, { under: true, inside: 0.004 }); return p; };
  // tight cloth all round, a turtleneck: over it
  const tight = off(over(cloth(0.004)));
  assert.ok(Math.min(...tight) > 0.0045, `over a turtleneck: ${mm(Math.min(...tight))} mm off the skin`);
  // wide cloth all round, a neckline: as if it were not there
  assert.deepEqual(over(cloth(0.02)).position, alone.position);
  // cloth that lies on it at the back, or all round but for the front (a shirt's collar): under it, and never into the neck
  const was = off(alone);
  for (const share of [0.35, 0.8]) {
    const tucked = off(over(cloth(0.004, share)));
    assert.ok(tucked.every((x, i) => x <= was[i] + 1e-6 && x > 0.0008), 'nowhere further out, nowhere in the skin');
    assert.ok(tucked.filter((x, i) => x < was[i] - 0.0005).length > 5, 'and tucked in under it there');
  }
});

test('paint on a band: trim on both edges, a border and lace along either; one bake pinned', { skip: noSpec }, (t) => {
  const bake = (r, opts) => { const g = makeGarment(body(), r, opts), looks = partLooks(r.look, g.parts); return { part: g.parts[0], look: looks[0], b: needsBake(looks[0]) ? bakePart(g.parts[0], looks[0]) : null }; };
  const hash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
  const share = (b, rgb) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (b.rgb[i] === rgb[0] && b.rgb[i + 1] === rgb[1] && b.rgb[i + 2] === rgb[2]) n++; return n / (b.rgb.length / 3); };
  const plain = { colors: { base: '#0000ff', trim: '#ff0000' }, trimWidth: 0, pattern: { type: 'none', scale: 1, image: null } };
  // a plain band needs no picture
  assert.equal(bake(newRecipe('choker')).b, null);
  // trim: a line along both edges
  const trimmed = bake(newRecipe('wristbands', { look: { ...plain, trimWidth: 0.008 } }));
  assert.ok(share(trimmed.b, [255, 0, 0]) > 0.15 && share(trimmed.b, [0, 0, 255]) > 0.3, `trim ${share(trimmed.b, [255, 0, 0]).toFixed(3)}, cloth ${share(trimmed.b, [0, 0, 255]).toFixed(3)}`);
  // a border along one edge or both; a band's edges are rings, so it runs round with no corner
  const one = bake(newRecipe('belt', { values: { length: 1 }, look: { ...plain, border: { color: '#00ff00', width: 0.02, motif: 'diamonds', at: ['lower'] } } }));
  const two = bake(newRecipe('belt', { values: { length: 1 }, look: { ...plain, border: { color: '#00ff00', width: 0.02, motif: 'diamonds', at: ['upper', 'lower'] } } }));
  assert.deepEqual([one.b.border.length, two.b.border.length], [1, 2]);
  for (const e of two.b.border) assert.equal(e.lines.length, 1, `${e.edge}: one line round the ring`);
  assert.ok(share(two.b, [0, 255, 0]) > 1.6 * share(one.b, [0, 255, 0]) && share(one.b, [0, 255, 0]) > 0.008, `${share(one.b, [0, 255, 0]).toFixed(4)} and ${share(two.b, [0, 255, 0]).toFixed(4)}`);
  // lace along an edge is cut out: the picture carries its alpha
  const laced = bake(newRecipe('garter', { values: { length: 0.3, side: 'both' }, look: { ...plain, lace: { width: 0.012, at: ['lower'] } } }));
  assert.ok(laced.b.alpha && laced.b.alpha.some((a) => a === 0) && laced.b.alpha.some((a) => a === 255));
  // on a reshaped body the trim is as wide as on Spec
  const tall = bake(newRecipe('wristbands', { look: { ...plain, trimWidth: 0.008 } }), { on: shapedBody(SHAPES.tall) });
  assert.ok(Math.abs(share(tall.b, [255, 0, 0]) / share(trimmed.b, [255, 0, 0]) - 1) < 0.25, `trim on the tall body ${share(tall.b, [255, 0, 0]).toFixed(3)}, on Spec ${share(trimmed.b, [255, 0, 0]).toFixed(3)}`);
  // pinned: the wristbands as the preset paints them, and a bordered belt
  const preset = bake(newRecipe('wristbands'));
  t.diagnostic(`bakes: wristbands ${hash(preset.b)} (${preset.b.width}x${preset.b.height}), belt with a border ${hash(two.b)} (${two.b.width}x${two.b.height})`);
  assert.deepEqual([OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION], [4, 4]);
  assert.deepEqual([hash(preset.b), hash(two.b)], PINNED);
});
const PINNED = ['149f8ac8f0d7fb47', '20f2a403635af013'];

test('items: each band is a body accessory that checks clean, and a character wears them all with an apron and a hat', { skip: noSpec }, async (t) => {
  const recipes = [...BANDS, 'apron', 'headband', 'longsleeve', 'skirt'].map((id) => newRecipe(id));
  const made = await outfitItems(spec(), recipes, { meta: META });
  for (const [i, m] of made.entries()) {
    const id = recipes[i].preset;
    assert.deepEqual(await checkItem(m.bytes), [], id);
    if (!BANDS.includes(id)) continue;
    const item = await readItem(m.bytes);
    assert.deepEqual([item.manifest.type, item.manifest.slot, item.manifest.kind], ['bodyAccessory', 'accessory', 'worn'], id);
    const doc = JSON.parse(new TextDecoder().decode(item.entries.get('extensions/x-xocialize.outfit-recipe/recipe.json')));
    assert.deepEqual([doc.recipe.family, doc.recipe.style], [recipes[i].family, recipes[i].style], id);
  }
  const wear = async (edits) => {
    const b = createBundle({ avatar: spec() }), ids = [], removed = [];
    for (const m of made) { const { id } = await addItem(b, m.bytes); removed.push(...((await putOn(b, id)).removed || [])); ids.push(id); }
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    return { b, ids, removed, r: await drawAvatar(b, { spec: spec() }) };
  };
  const onSpec = await wear(null);
  // the accessory slot takes any number: seven here (five bands, the apron, the hat), and none takes another off
  assert.deepEqual(onSpec.removed, []);
  assert.deepEqual(closetOf(onSpec.b).worn.items, onSpec.ids);
  assert.equal(closetOf(onSpec.b).items.filter((x) => x.slot === 'accessory').length, 7);
  for (const edits of [SHAPES.thin, SHAPES.tall]) {
    const { ids, r } = await wear(edits), tag = JSON.stringify(edits);
    // an accessory worn over other clothes is built again from its recipe as the shirt and the skirt are (FITTING.md
    // §5.8: carried by its bones it sinks into the cloth under it, ./outfit-neckwear.test.mjs); the hat is pinned
    assert.deepEqual(ids.map((id) => r.methods[id]), ['recipe', 'recipe', 'recipe', 'recipe', 'recipe', 'recipe', 'pin', 'recipe', 'recipe'], tag);
    assert.ok(parseGlb(r.bytes).json.meshes.length > 8, tag);
  }
  t.diagnostic(`items: ${made.map((m, i) => `${recipes[i].preset} ${m.bytes.length}`).join(', ')} bytes`);
});
