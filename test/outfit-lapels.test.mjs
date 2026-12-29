// Collars and lapels on jackets and robes (src/outfit/build.js bandsOf, turnLapels). A garment with an open front
// takes a collar as a shirt does, and the collar goes on down the front: a flat one is a notched collar, the
// collar round the neck and a lapel turned back from each side of the front, with a notch where they meet; a round
// one is a shawl collar, one band with no notch. Both are the shell's own cloth turned back over itself, folded at
// the neckline and at the front's edge from the break (under the bust) up, so they keep the body's weights and UVs.
// The values are optional, as on a shirt: a jacket without them is the jacket it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, outfitBody, makeGarment, buildValues, buildOutfit,
  partLooks, needsBake, bakePart, encodePng, outfitItem, outfitItems, recipeOfItem, rebuildFromDocument,
  OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION, opensFront, lapelsOf,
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
const mm = (x) => `${(x * 1000).toFixed(1)} mm`;
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb)).digest('hex').slice(0, 16);
// each garment is built once
const BUILT = new Map();
const built = (id, values = {}) => {
  const k = `${id} ${JSON.stringify(values)}`;
  if (!BUILT.has(k)) BUILT.set(k, makeGarment(body(), mk(id, values)));
  return BUILT.get(k);
};

const at = (p, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];
const placeKey = (q) => `${q[0]}_${q[1]}_${q[2]}`;
const signed = (q, h) => (q[0] - h.q[0]) * h.n[0] + (q[1] - h.q[1]) * h.n[1] + (q[2] - h.q[2]) * h.n[2];
const segDist = (q, a, b) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = l2 ? Math.min(1, Math.max(0, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1] + (q[2] - a[2]) * ab[2]) / l2)) : 0;
  return Math.hypot(q[0] - a[0] - ab[0] * t, q[1] - a[1] - ab[1] * t, q[2] - a[2] - ab[2] * t);
};

// A shell's normals evened out over their neighbours (vertices welded by place), for telling the cloth's outside from
// its inside. Where a shell is pushed out, or under an overhang, a few of its triangles are turned over and their own
// normals face in: a point beside one read as 8 mm under the cloth when it was outside it. Evened out, such a triangle
// is outvoted. (Reading the side the skin under the cloth faces was tried: in a crease the nearest skin is the
// crease's other wall, and it turned points the wrong way.)
function evened(shell, passes = 6) {
  const P = shell.position, I = shell.index, n = shell.count, id = new Map(), of = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = placeKey(at(shell, i)); if (!id.has(k)) id.set(k, i); of[i] = id.get(k); }
  let N = Array.from({ length: n }, () => [0, 0, 0]);
  const beside = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [of[I[t]], of[I[t + 1]], of[I[t + 2]]], A = at(shell, a), B = at(shell, b), C = at(shell, c);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const x of [a, b, c]) for (let k = 0; k < 3; k++) N[x][k] += f[k];
    beside[a].add(b).add(c); beside[b].add(a).add(c); beside[c].add(a).add(b);
  }
  const unit = (m) => { const l = Math.hypot(m[0], m[1], m[2]) || 1; return [m[0] / l, m[1] / l, m[2] / l]; };
  N = N.map(unit);
  for (let pass = 0; pass < passes; pass++) N = N.map((m, i) => { const o = [m[0], m[1], m[2]]; for (const j of beside[i]) for (let k = 0; k < 3; k++) o[k] += N[j][k]; return unit(o); });
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) out.set(N[of[i]], i * 3);
  return out;
}

// How a collar with lapels is made and where it lies: its vertices welded by place (a part has one vertex for each
// UV a place has), its pieces, its free edge as chains of edges one triangle uses, the corners on that edge (where
// the line 8 mm before a vertex and the line 8 mm after it turn by more than 50 degrees, the sharpest within
// 12 mm), how far its two sides' outlines are from each other's mirror image, how far it stands off its shell's
// cloth, how far outside the skin, how far to the side it reaches, and its area
function shape(g, onSkin = skin()) {
  const shell = g.parts[0], c = part(g, 'collar'), E = c.edges.neck;
  const id = new Map(), of = [], P = [];
  for (let i = 0; i < c.count; i++) { const q = at(c, i), k = placeKey(q); if (!id.has(k)) { id.set(k, P.length); P.push(q); } of.push(id.get(k)); }
  const free = P.map(() => false);
  for (let i = 0; i < c.count; i++) if (E[i] < 1e-6) free[of[i]] = true;
  const uses = new Map(), all = P.map(() => new Set());
  for (let t = 0; t < c.index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = of[c.index[t + e]], b = of[c.index[t + (e + 1) % 3]], k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1); all[a].add(b); all[b].add(a);
  }
  const seen = new Uint8Array(P.length);
  let pieces = 0;
  for (let s = 0; s < P.length; s++) {
    if (seen[s]) continue;
    pieces++;
    const todo = [s];
    seen[s] = 1;
    while (todo.length) { const x = todo.pop(); for (const y of all[x]) if (!seen[y]) { seen[y] = 1; todo.push(y); } }
  }
  // the boundary: the free edge, and the fold (the rest of it, which lies along the shell's own edge)
  const nb = new Map(), places = new Set();
  for (let i = 0; i < shell.count; i++) places.add(placeKey(at(shell, i)));
  const S = makeSurface(shell.position, shell.index, { normals: evened(shell), cell: 0.02 });
  let fold = 0, foldOff = 0, seam = 0;
  const onRim = new Set();
  for (const [k, u] of uses) {
    if (u !== 1) continue;
    const [a, b] = k.split('_').map(Number);
    onRim.add(a); onRim.add(b);
    if (!(free[a] && free[b])) continue;
    for (const [x, y] of [[a, b], [b, a]]) { if (!nb.has(x)) nb.set(x, []); nb.get(x).push(y); }
  }
  for (const v of onRim) {
    if (free[v]) continue;
    if (places.has(placeKey(P[v]))) { seam++; continue; }
    fold++;
    foldOff = Math.max(foldOff, Math.abs(nearest(S, P[v], 0.05)?.d ?? 1));
  }
  const ends = [...nb].filter(([, l]) => l.length === 1).map(([i]) => i), odd = [...nb].filter(([, l]) => l.length > 2).length;
  const chains = [], used = new Set();
  for (const s of ends) {
    if (used.has(s)) continue;
    const ch = [s];
    used.add(s);
    for (let prev = -1, cur = s; ;) { const nx = nb.get(cur).find((y) => y !== prev && !used.has(y)); if (nx === undefined) break; ch.push(nx); used.add(nx); prev = cur; cur = nx; }
    chains.push(ch);
  }
  const corners = [];
  for (const ch of chains) {
    const s = [0];
    for (let k = 1; k < ch.length; k++) s.push(s[k - 1] + Math.hypot(...[0, 1, 2].map((e) => P[ch[k]][e] - P[ch[k - 1]][e])));
    const atS = (x) => { let k = 1; while (k < ch.length - 1 && s[k] < x) k++; const t = (x - s[k - 1]) / (s[k] - s[k - 1] || 1), A = P[ch[k - 1]], B = P[ch[k]]; return [0, 1, 2].map((e) => A[e] + (B[e] - A[e]) * Math.min(1, Math.max(0, t))); };
    const W = 0.008;
    const turn = ch.map((v, k) => {
      if (s[k] < W || s[s.length - 1] - s[k] < W) return 0;
      const a = atS(s[k] - W), b = atS(s[k] + W), q = P[v], u = [0, 1, 2].map((e) => q[e] - a[e]), w = [0, 1, 2].map((e) => b[e] - q[e]);
      const d = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w) || 1);
      return Math.acos(Math.min(1, Math.max(-1, d))) * 180 / Math.PI;
    });
    for (let k = 0; k < ch.length; k++) {
      if (turn[k] < 50) continue;
      let top = true;
      for (let j = 0; j < ch.length; j++) if (j !== k && Math.abs(s[j] - s[k]) < 0.012 && (turn[j] > turn[k] || (turn[j] === turn[k] && j < k))) top = false;
      if (top) corners.push({ x: P[ch[k]][0], y: P[ch[k]][1], deg: turn[k] });
    }
  }
  // the two sides: each free-edge vertex on one side, how far from the other side's outline mirrored (the body's own
  // triangles are not mirrored, so vertex against vertex says nothing: the outline is what is alike)
  let sides = 0;
  const line = chains[0] ?? [];
  for (const v of line) {
    const q = [-P[v][0], P[v][1], P[v][2]];
    let best = Infinity;
    for (let k = 1; k < line.length; k++) best = Math.min(best, segDist(q, P[line[k - 1]], P[line[k]]));
    sides = Math.max(sides, best);
  }
  let min = Infinity, max = -Infinity, under = 0, reach = 0, out = Infinity, low = Infinity;
  for (const q of P) {
    reach = Math.max(reach, Math.abs(q[0]));
    low = Math.min(low, q[1]);
    const h = nearest(onSkin, q, 0.1);
    if (h) out = Math.min(out, signed(q, h));
    if (places.has(placeKey(q))) continue;
    const s = nearest(S, q, 0.1);
    if (!s) continue;
    // (the cloth's side is told by its normals evened out: see evened)
    const d = signed(q, s);
    min = Math.min(min, d); max = Math.max(max, d);
    if (d < 0) under++;
  }
  let area = 0;
  for (let t = 0; t < c.index.length; t += 3) {
    const A = at(c, c.index[t]), B = at(c, c.index[t + 1]), C = at(c, c.index[t + 2]);
    const u = [0, 1, 2].map((e) => B[e] - A[e]), w = [0, 1, 2].map((e) => C[e] - A[e]);
    area += 0.5 * Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
  }
  const freeN = free.filter(Boolean).length;
  return { count: c.count, pieces, chains: chains.length, odd, free: freeN, fold, foldOff, seam, corners, sides, min, max, under, out, reach, low, area };
}
const say = (r) => `${r.count} vertices, ${r.pieces} piece, free edge ${r.free} in ${r.chains} line, fold ${r.fold} (${mm(r.foldOff)} off); off the cloth ${mm(r.min)} to ${mm(r.max)}, outside the skin by ${mm(r.out)}; to the side ${mm(r.reach)}; ${(r.area * 1e4).toFixed(0)} cm2; sides ${mm(r.sides)} apart`;
const cornersOn = (r, sx) => r.corners.filter((c) => Math.sign(c.x) === sx);
const sayCorners = (r) => [-1, 1].map((sx) => r.corners.filter((c) => Math.sign(c.x) === sx).map((c) => `${c.deg.toFixed(0)}° at ${(Math.abs(c.x) * 1000).toFixed(0)},${(c.y * 1000).toFixed(0)}`).join(' ') || 'none').join(' | ');

test('the vocabulary: a jacket and a robe take a collar as a shirt does, and hold one only once it is set', () => {
  for (const style of ['jacket', 'robe']) {
    const f = fieldsOf('outer', style);
    for (const k of ['collar', 'collarSize', 'cuff', 'cuffSize']) assert.ok(f.includes(k), `${style} ${k}`);
    const plain = newRecipe(style);
    for (const k of ['collar', 'collarSize']) assert.equal(k in plain.values, false, `${style} ${k}`);
    // (of the optional values a new robe has its swing)
    assert.deepEqual(Object.keys(buildValues(plain)).filter((k) => FIELDS[k].optional), style === 'robe' ? ['swing'] : [], style);
    assert.equal(plain.version, 1);
  }
  const v = new Validator(JSON.parse(JSON.stringify(RECIPE_SCHEMA)), '2020-12', false);
  for (const collar of ['stand', 'flat', 'round', 'none']) {
    const r = mk('jacket', { collar, collarSize: 0.8 }, { colors: { collar: WHITE } });
    assert.deepEqual(checkRecipe(r), [], collar);
    assert.ok(v.validate(r).valid, collar);
    assert.deepEqual([buildValues(r).collar, buildValues(r).collarSize], [collar, 0.8]);
  }
  assert.deepEqual(codes(checkRecipe(mk('robe', { collar: 'frilled' }))), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe(mk('robe', { collarSize: 1.5 }))), ['outfit.value-range']);
  // a jacket has no hood: a hood takes the neckline a collar would
  const hooded = newRecipe('jacket');
  hooded.values.hood = 'down';
  assert.deepEqual(codes(checkRecipe(hooded)), ['outfit.value-unused']);
});

test('with no collar asked for, a jacket and a robe are built as they were; with one, the shell is where it was', { skip: noSpec }, () => {
  for (const id of ['jacket', 'robe']) {
    const a = built(id), b = built(id, { collar: 'none', collarSize: 0.9 });
    assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), id);
    a.parts.forEach((p, k) => {
      assert.deepEqual(b.parts[k].position, p.position, `${id} ${p.name}`);
      assert.deepEqual(b.parts[k].index, p.index, `${id} ${p.name}`);
      for (const e of Object.keys(p.edges)) assert.deepEqual(b.parts[k].edges[e], p.edges[e], `${id} ${p.name} ${e}`);
    });
    for (const collar of ['flat', 'round']) {
      const g = built(id, { collar });
      // the collar is a part of its own, after the garment's
      assert.deepEqual(g.parts.map((p) => p.name), [...a.parts.map((p) => p.name), 'collar'], `${id} ${collar}`);
      a.parts.forEach((p, k) => {
        assert.deepEqual(g.parts[k].position, p.position, `${id} ${collar}: ${p.name} is where it was`);
        assert.deepEqual(g.parts[k].index, p.index, `${id} ${collar}: ${p.name}`);
        assert.deepEqual(g.parts[k].uv, p.uv, `${id} ${collar}: ${p.name}`);
      });
      // the neckline is the collar's free edge now: the shell's takes no trim. Its front and its other edges are
      // as they were (the front's edge above the break is the lapel's fold, under the lapel)
      const shell = g.parts[0];
      assert.ok(shell.edges.neck.every((x) => x === 1), `${id} ${collar}`);
      for (const e of Object.keys(shell.edges)) if (e !== 'neck') assert.deepEqual(shell.edges[e], a.parts[0].edges[e], `${id} ${collar} ${e}`);
      assert.deepEqual(Object.keys(part(g, 'collar').edges), ['neck']);
    }
    // with cuffs as well: the collar, then the cuffs
    assert.deepEqual(built(id, { collar: 'flat', cuff: 'turned' }).parts.slice(-2).map((p) => p.name), ['collar', 'cuff'], id);
  }
});

// the openings a jacket and a robe are measured at: nearly closed, the robe's own, half, the jacket's own, fully open
const OPENS = [0.03, 0.15, 0.3, 0.6, 1];

test('a collar with lapels is one piece folded at the shell\'s edge, lying on its cloth with one free edge', { skip: noSpec }, (t) => {
  for (const id of ['jacket', 'robe']) for (const collar of ['flat', 'round']) for (const open of OPENS) {
    const name = `${id}, ${collar}, open ${open}`, g = built(id, { collar, open }), c = part(g, 'collar'), r = shape(g);
    t.diagnostic(`${name}: ${say(r)}`);
    // it is skin: four weights that sum to one, UVs inside the body's own
    for (let i = 0; i < c.count; i++) {
      const w = c.weights[i * 4] + c.weights[i * 4 + 1] + c.weights[i * 4 + 2] + c.weights[i * 4 + 3];
      assert.ok(Math.abs(w - 1) < 1e-5, `${name}: weights`);
    }
    assert.ok(c.uv.every((x) => x >= 0 && x <= 1), `${name}: UVs`);
    // one piece (the collar and each lapel meet in a seam), and one free edge from one side's break, round the back
    // of the neck, to the other's
    assert.equal(r.pieces, 1, name);
    assert.deepEqual([r.chains, r.odd], [1, 0], name);
    assert.ok(r.free > 60, `${name}: free edge ${r.free}`);
    // folded at the shell's edge, a hair off its cloth, sharing none of its vertices
    assert.equal(r.seam, 0, name);
    assert.ok(r.fold >= 40 && r.foldOff < 0.0009, `${name}: fold ${r.fold}, ${mm(r.foldOff)} off`);
    // everywhere outside the cloth it is turned over, never far from it, and outside the skin
    assert.equal(r.under, 0, `${name}: under the cloth`);
    assert.ok(r.min > 0.0002 && r.max < 0.012, `${name}: off the cloth ${mm(r.min)} to ${mm(r.max)}`);
    assert.ok(r.out > 0.004, `${name}: outside the skin by ${mm(r.out)}`);
    // it stays inside the armhole's line: on Spec the shoulder's point is 114 mm out, the cloth there 119 mm. Fully
    // open, a jacket's front edge is itself near the armhole, and the strip along it reaches 126 mm
    assert.ok(r.reach < (id === 'jacket' && open === 1 ? 0.1275 : 0.1215), `${name}: to the side ${mm(r.reach)}`);
    // the two sides are each other's mirror image
    assert.ok(r.sides < 0.004, `${name}: sides ${mm(r.sides)} apart`);
  }
});

test('a flat collar on an open front has a notch on each side; a round one is a shawl collar, with none', { skip: noSpec }, (t) => {
  const breakY = built('jacket').landmarks.underbustY;
  for (const id of ['jacket', 'robe']) for (const open of OPENS) {
    const flat = shape(built(id, { collar: 'flat', open })), round = shape(built(id, { collar: 'round', open }));
    t.diagnostic(`${id}, open ${open}: notched ${sayCorners(flat)}; shawl ${sayCorners(round)}`);
    // the notch: where the collar's end and the lapel's top meet the free edge turns back on itself. It is the
    // sharpest turn on its side and the one nearest the middle; the lapel's point below it and the collar's above
    // are further out
    // (near the break, where the lapel starts in the crease under the bust, its edge can have a small step: a known
    // limit, and never a sharp one)
    for (const r of [flat, round]) assert.ok(r.corners.every((c) => c.y > breakY + 0.035 || c.deg < 70), `${id} open ${open}: a step near the break`);
    const upper = { corners: flat.corners.filter((c) => c.y > breakY + 0.035) };
    for (const sx of [-1, 1]) {
      const on = cornersOn(upper, sx), notch = on.reduce((a, c) => (!a || c.deg > a.deg ? c : a), null);
      assert.ok(notch && notch.deg > 120, `${id} open ${open}: a notch on side ${sx}`);
      assert.ok(on.every((c) => Math.abs(c.x) >= Math.abs(notch.x)), `${id} open ${open}: the notch is the innermost corner on side ${sx}`);
      // at a jacket's own opening all three show: the lapel's point, the notch, the collar's point
      if (open === 0.6) assert.equal(on.length, 3, `${id} open ${open}: side ${sx} has ${on.length} corners`);
    }
    // and the two sides' notches are at the same place
    const [l, r] = [-1, 1].map((sx) => cornersOn(upper, sx).reduce((a, c) => (!a || c.deg > a.deg ? c : a), null));
    assert.ok(Math.hypot(l.x + r.x, l.y - r.y) < 0.002, `${id} open ${open}: notches ${mm(Math.hypot(l.x + r.x, l.y - r.y))} apart`);
    // a shawl collar's edge has no notch, and no point
    assert.deepEqual(round.corners.filter((c) => c.deg > 70), [], `${id} open ${open}`);
    // and the shawl is the fuller of the two
    assert.ok(round.area > flat.area, `${id} open ${open}: ${round.area} against ${flat.area}`);
  }
});

test('the size makes a collar and its lapels wider', { skip: noSpec }, (t) => {
  for (const id of ['jacket', 'robe']) for (const collar of ['flat', 'round']) {
    const areas = [0, 0.5, 1].map((collarSize) => shape(built(id, collarSize === 0.5 ? { collar } : { collar, collarSize })).area);
    t.diagnostic(`${id}, ${collar}: ${areas.map((a) => (a * 1e4).toFixed(0)).join(', ')} cm2 at sizes 0, 0.5, 1`);
    assert.ok(areas[0] * 1.15 < areas[1] && areas[1] * 1.1 < areas[2], `${id} ${collar}: ${areas}`);
  }
  // not setting the size is the middle one
  const a = built('jacket', { collar: 'flat' }), b = built('jacket', { collar: 'flat', collarSize: 0.5 });
  assert.deepEqual(part(b, 'collar').position, part(a, 'collar').position);
});

test('a closed front has no lapels: the collar is a shirt\'s; a stand collar on an open front keeps to the neck', { skip: noSpec }, (t) => {
  const L = built('jacket').landmarks;
  // closed, the front has no edge to turn back: the collar is round the neckline only
  for (const collar of ['flat', 'round']) {
    const shut = shape(built('jacket', { collar, open: 0 })), open = shape(built('jacket', { collar, open: 0.6 }));
    t.diagnostic(`jacket, ${collar}: closed ${say(shut)}`);
    assert.equal(shut.pieces, 1, collar);
    assert.equal(shut.under, 0, collar);
    assert.ok(shut.low > L.underbustY + 0.06, `${collar}: closed, it comes down to ${mm(shut.low)}`);
    // A known limit: a shirt's collar is measured on the skin, and a coat's cloth stands centimetres off it, so on a
    // closed coat it comes out wide (a flat one's points reach 147 mm to the side, past the shoulder's 114 mm, and
    // stand up to 16 mm off the cloth)
    assert.ok(shut.reach < 0.15 && shut.max < 0.017, `${collar}: closed, to the side ${mm(shut.reach)}, off the cloth ${mm(shut.max)}`);
    assert.ok(open.low < L.underbustY + 0.01, `${collar}: open, to ${mm(open.low)} (the break is at ${mm(L.underbustY)})`);
  }
  // lapelsOf says which a collar is, by the rule the builder goes by: lapels come down to the break, a top's collar
  // stays up round the neck
  assert.deepEqual([opensFront('outer', { open: 0.02 }), opensFront('outer', { open: 0.03 }), opensFront('top', { open: 0.5 }), opensFront('top'), opensFront('dress', { open: 0.5 }), opensFront('outer')], [false, true, true, false, false, false]);
  assert.deepEqual([lapelsOf('outer', { open: 0.6, collar: 'flat' }), lapelsOf('outer', { open: 0.6, collar: 'round' }), lapelsOf('outer', { open: 0.6, collar: 'stand' }), lapelsOf('outer', { open: 0.6 }), lapelsOf('outer', { open: 0, collar: 'flat' }), lapelsOf('top', { collar: 'flat' })],
    ['notched', 'shawl', null, null, null, null]);
  for (const id of ['jacket', 'robe']) for (const collar of ['flat', 'round']) for (const open of [0, 0.02, 0.03, 0.3]) {
    const g = built(id, { collar, open }), low = shape(g).low;
    assert.equal(low < L.underbustY + 0.02, !!lapelsOf(g.recipe?.family ?? 'outer', { collar, open }), `${id} ${collar} open ${open}: down to ${mm(low)}`);
  }
  // a stand collar is the strip of skin above the neckline. On a front open wide the neckline is the back of the
  // neck only, and so is the collar: a known limit
  const narrow = part(built('jacket', { collar: 'stand', open: 0.03 }), 'collar'), wide = part(built('jacket', { collar: 'stand', open: 0.6 }), 'collar');
  t.diagnostic(`jacket, stand collar: ${narrow.count} vertices nearly closed, ${wide.count} at its own opening`);
  assert.ok(narrow.count > 250 && wide.count > 100 && wide.count < narrow.count * 0.7, `${narrow.count}, ${wide.count}`);
});

test('built on a reshaped body, a collar with lapels keeps its vertices, triangles and UVs, and lies as it did', { skip: noSpec }, (t) => {
  const shaped = (e) => {
    const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
    const joints = {};
    for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
    return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
  };
  for (const [label, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.physique': 1, 'body.bustSize': 1 }], ['tall', { 'body.height': 1 }]]) {
    const on = shaped(e), onSkin = makeSurface(on.pos, on.index, { cell: 0.02 });
    for (const [id, values] of [['jacket', { collar: 'flat' }], ['jacket', { collar: 'round' }], ['robe', { collar: 'round', collarSize: 1 }], ['robe', { collar: 'flat', open: 0.6 }]]) {
      const name = `${label}: ${id} ${JSON.stringify(values)}`, a = built(id, values), b = makeGarment(body(), mk(id, values), { on });
      assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), name);
      const p = part(a, 'collar'), q = part(b, 'collar');
      assert.equal(q.count, p.count, `${name}: vertices`);
      assert.deepEqual(q.index, p.index, `${name}: triangles`);
      assert.deepEqual(q.uv, p.uv, `${name}: UVs`);
      assert.deepEqual(q.joints, p.joints, `${name}: joints`);
      assert.ok(!q.position.every((x, i) => x === p.position[i]), `${name}: it moved`);
      const r0 = shape(a), r = shape(b, onSkin);
      t.diagnostic(`${name}: ${say(r)}`);
      // (the free edge's vertices are counted by place: two a hair apart on one body can share a place on another)
      assert.deepEqual([r.pieces, r.chains, r.fold, r.seam], [r0.pieces, r0.chains, r0.fold, r0.seam], `${name}: the same join`);
      assert.ok(Math.abs(r.free - r0.free) <= 2, `${name}: free edge ${r.free} against ${r0.free}`);
      assert.ok(r.foldOff < 0.0009 && r.min > 0.0002 && r.max < 0.012, `${name}: ${mm(r.min)} to ${mm(r.max)}, fold ${mm(r.foldOff)}`);
      assert.equal(r.under, 0, name);
      assert.ok(r.out > 0.003, `${name}: outside the skin by ${mm(r.out)}`);
      assert.ok(r.sides < 0.004, `${name}: sides ${mm(r.sides)} apart`);
    }
  }
  // Known limits, as measured. With a fuller bust the crease under it is an overhang, and the break is in it: the
  // lapel's lowest tip lies in the crease, 3 to 13 of its vertices under the cloth that hangs over it, by 3.8 mm at
  // most. (A lapel lifted off the cloth from the break itself went 4 to 7.5 mm under.)
  const bust = shaped({ 'body.bustSize': 1 }), bustSkin = makeSurface(bust.pos, bust.index, { cell: 0.02 });
  for (const [id, values] of [['jacket', { collar: 'flat' }], ['jacket', { collar: 'round', collarSize: 1 }], ['jacket', { collar: 'flat', open: 1 }], ['robe', { collar: 'round' }]]) {
    const name = `a fuller bust: ${id} ${JSON.stringify(values)}`, r = shape(makeGarment(body(), mk(id, values), { on: bust }), bustSkin);
    t.diagnostic(`${name}: ${say(r)}; ${r.under} under the cloth`);
    assert.deepEqual([r.pieces, r.chains], [1, 1], name);
    assert.ok(r.under <= 16 && r.min > -0.0045, `${name}: ${r.under} under, ${mm(r.min)}`);
  }
  // (on a heavy body the widest shawl collar reaches a fold in the jacket's own cloth beside the armhole, where a
  // few of the cloth's triangles are turned over: read by their own normals two vertices a side were 8 mm under it;
  // read by the cloth's normals evened out, none is)
  const heavy = shaped({ 'body.physique': 1, 'body.bustSize': 1 }), wide = shape(makeGarment(body(), mk('jacket', { collar: 'round', collarSize: 1 }), { on: heavy }), makeSurface(heavy.pos, heavy.index, { cell: 0.02 }));
  t.diagnostic(`heavy: the widest shawl collar on a jacket: ${wide.under} under the cloth, off it ${mm(wide.min)} to ${mm(wide.max)}`);
  assert.ok(wide.under === 0 && wide.min > 0.0002, `${wide.under} under, ${mm(wide.min)}`);
});

test('worn over a collared shirt, a jacket\'s lapels stay on its cloth, and the shirt\'s collar inside them', { skip: noSpec }, (t) => {
  const shirt = mk('shirt', { collar: 'flat' });
  for (const [name, collar] of [['lapels', 'flat'], ['a shawl collar', 'round']]) {
    const rs = [shirt, mk('jacket', { collar })], both = buildOutfit(body(), rs), g = both[1], alone = built('jacket', { collar });
    assert.ok(g.cleared.moved > 0, `${name}: the jacket was moved to clear the shirt`);
    const r = shape(g), r0 = shape(alone), c = part(g, 'collar');
    assert.deepEqual([r.pieces, r.chains, r.fold, r.seam], [r0.pieces, r0.chains, r0.fold, r0.seam], `${name}: the same join as alone`);
    assert.ok(Math.abs(r.free - r0.free) <= 2, `${name}: free edge ${r.free} against ${r0.free}`);
    // laid again on the moved cloth, along the cloth's normals evened out as when it was made
    assert.ok(r.foldOff < 0.0009 && r.max < 0.012, `${name}: ${mm(r.min)} to ${mm(r.max)}, fold ${mm(r.foldOff)}`);
    // against the shirt: the lapel's vertices under the shirt's cloth or its collar, and the shirt's collar's
    // outside the lapel where the lapel covers it
    let under = 0, deepest = 0, poke = 0;
    for (const p of both[0].parts) {
      const S = makeSurface(p.position, p.index, { cell: 0.02 });
      for (let i = 0; i < c.count; i++) { const q = at(c, i), h = nearest(S, q, 0.03); if (h && signed(q, h) < 0) { under++; deepest = Math.min(deepest, signed(q, h)); } }
    }
    // the shirt's collar where the lapel lies over it (straight under or over the lapel's cloth, within 2 cm): on
    // which side of it. The lapel's own normals face away from the body, as its shell's do
    const lap = makeSurface(c.position, c.index, { normals: c.normal, cell: 0.02 }), sc = part(both[0], 'collar');
    let covered = 0;
    for (let i = 0; i < sc.count; i++) {
      const q = at(sc, i), h = nearest(lap, q, 0.02);
      if (!h) continue;
      const d = signed(q, h);
      if (Math.abs(d) < 0.8 * Math.hypot(q[0] - h.q[0], q[1] - h.q[1], q[2] - h.q[2])) continue;
      covered++;
      if (d > 0.0005) poke++;
    }
    t.diagnostic(`a shirt's collar under ${name}: jacket moved ${g.cleared.moved} vertices by up to ${mm(g.cleared.most)}; off its cloth ${mm(r.min)} to ${mm(r.max)} (${r.under} under); ${under} of ${c.count} lapel vertices under the shirt, the deepest ${mm(-deepest)}; of the shirt's collar's ${sc.count} vertices ${covered} are under the lapel and ${poke} come through it`);
    assert.ok(covered > 20, `${name}: ${covered} of the shirt's collar under the lapel`);
    assert.ok(poke <= 2, `${name}: ${poke} of the shirt's collar through the lapel`);
    // where the jacket's cloth steps over the shirt's collar the lapel lies on the step: none of it is under its own
    // cloth (one vertex of a shawl collar by 0.1 mm), two of its vertices are 1.6 mm inside the shirt's collar, and
    // one of the shirt's collar's comes through
    assert.ok(r.under <= 2 && r.min > -0.0003, `${name}: ${r.under} under its own cloth, ${mm(r.min)}`);
    assert.ok(under <= 4 && deepest > -0.0025, `${name}: ${under} under the shirt, ${mm(-deepest)}`);
  }
  // A hooded top under a collared jacket. A garment worn over a hooded top is built as over the same top with no
  // hood, and the hood is drawn over it (./outfit-hood.test.mjs): so it is over the jacket's collar too, whose back
  // is under the hood. A known limit: the collar's edge shows through the hood's pouch as a line across the back.
  const hooded = mk('hoodie', { hood: 'down' }), bare = mk('hoodie'), jacket = mk('jacket', { collar: 'flat' });
  const over = buildOutfit(body(), [hooded, jacket]), plain = buildOutfit(body(), [bare, jacket]);
  over[1].parts.forEach((p, k) => assert.deepEqual(p.position, plain[1].parts[k].position, `${p.name}: not moved by the hood`));
  const hood = part(over[0], 'hood'), H = makeSurface(hood.position, hood.index, { cell: 0.02 }), c = part(over[1], 'collar');
  let near = 0;
  for (let i = 0; i < c.count; i++) if (nearest(H, at(c, i), 0.03)) near++;
  const r = shape(over[1]);
  t.diagnostic(`a hooded top under a jacket with lapels: jacket moved ${over[1].cleared.moved} vertices by up to ${mm(over[1].cleared.most)}; the collar off its cloth ${mm(r.min)} to ${mm(r.max)} (${r.under} under); ${near} of its ${c.count} vertices within 3 cm of the hood`);
  assert.ok(near > 50, `${near} of the collar's vertices by the hood`);
  // (the jacket's cloth is pushed out 5 cm over the loose top, and is rough there: 11 of the lapels' vertices dip
  // under it, by 1.5 mm at most)
  assert.deepEqual([r.pieces, r.chains], [1, 1]);
  assert.ok(r.under <= 16 && r.min > -0.003, `${r.under} under its own cloth, ${mm(r.min)}`);
});

test('an item with lapels checks clean, keeps its recipe, and is built again from it on a reshaped body', { skip: noSpec }, async (t) => {
  const blazer = mk('jacket', { collar: 'flat', cuff: 'turned' }, { colors: { base: '#2b2b33', collar: WHITE }, trimAt: [] });
  assert.deepEqual(checkRecipe(blazer), []);
  const { bytes, item, built: made } = await outfitItem(spec(), blazer, { meta: META, body: body() });
  assert.deepEqual(await checkItem(bytes), []);
  t.diagnostic(`a plain jacket with white lapels and turned cuffs: ${(bytes.length / 1024).toFixed(0)} KB`);
  assert.ok(bytes.length < 200 * 1024, `${bytes.length} bytes`);
  const { json } = parseGlb(item.entries.get('model.glb'));
  // nothing painted: the cloth's flat material (the cuffs have no colour of their own) and the collar's
  assert.equal(json.images, undefined);
  assert.deepEqual(made.parts.map((p) => p.name), ['shell', 'collar', 'cuff']);
  assert.deepEqual(json.meshes[0].primitives.map((p) => p.material), [0, 1, 0]);
  const doc = await recipeOfItem(await readItem(bytes));
  assert.equal(doc.builder, OUTFIT_BUILDER_VERSION);
  assert.deepEqual([doc.recipe.values.collar, doc.build.values.collar, 'collarSize' in doc.recipe.values], ['flat', 'flat', false]);
  const again = rebuildFromDocument(body(), doc);
  assert.deepEqual(again.parts.map((p) => p.name), made.parts.map((p) => p.name));
  again.parts.forEach((p, k) => assert.deepEqual(p.position, made.parts[k].position, p.name));

  // worn on a reshaped character it is built again from its recipe, lapels and all
  const robe = mk('robe', { collar: 'round' }, { colors: { collar: '#7a1f2b' } });
  for (const [name, recipe] of [['a jacket with lapels', blazer], ['a robe with a shawl collar', robe]]) {
    const items = await outfitItems(spec(), [recipe], { meta: META, body: body() });
    assert.deepEqual(await checkItem(items[0].bytes), [], name);
    const b = createBundle({ avatar: spec() });
    const { id } = await addItem(b, items[0].bytes);
    await putOn(b, id);
    const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
    const worn = [];
    for (const x of w.items) worn.push({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) });
    const fit = (e) => fitWorn(merged.json, merged.bin, worn, { body: setEdits(newEdits(), Object.entries(e)).body }, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map() });
    const still = fit({});
    assert.deepEqual(still.items.map((x) => x.method), ['recipe'], name);
    for (const [acc, e] of still.accessors) assert.deepEqual(e.pos, readAccessor(merged.json, merged.bin, acc), `${name}: on Spec the positions are the item's own`);
    const thin = fit({ 'body.slender': 1, 'body.waistSize': -1 });
    assert.deepEqual(thin.items.map((x) => x.method), ['recipe'], name);
    assert.equal(thin.accessors.size, still.accessors.size, name);
    let moved = 0;
    for (const [acc, e] of thin.accessors) { const was = readAccessor(merged.json, merged.bin, acc); assert.equal(e.pos.length, was.length, name); for (let k = 0; k < was.length; k++) if (Math.abs(e.pos[k] - was[k]) > 1e-4) { moved++; break; } }
    assert.equal(moved, thin.accessors.size, `${name}: every part moved with the body`);
  }
});

test('the bake: trim and a line follow the lapels\' free edge, in the collar\'s colour; the front\'s trim stays on the shell', { skip: noSpec }, () => {
  const trim = '#c9a227', line = '#cc3311', cloth = '#2b3a55';
  const r = mk('jacket', { collar: 'flat', collarSize: 0.8 }, {
    colors: { base: cloth, trim, collar: WHITE }, pattern: { type: 'none', scale: 1, image: null }, trimWidth: 0.008, trimAt: ['neck', 'front'],
    stripes: { color: line, count: 1, at: ['neck'] },
  });
  assert.deepEqual(checkRecipe(r), []);
  const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
  assert.deepEqual(g.parts.map((p) => p.name), ['shell', 'collar']);
  assert.deepEqual(looks.map(needsBake), [true, true]);
  const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const texels = (name) => {
    const p = part(g, name), b = bakePart(p, looks[g.parts.indexOf(p)]), n = {};
    const near = (c, want) => Math.max(...want.map((x, k) => Math.abs(c[k] - x))) <= 6;
    const cols = { trim: rgbOf(trim), line: rgbOf(line), white: rgbOf(WHITE), cloth: rgbOf(cloth) };
    for (const k of Object.keys(cols)) n[k] = 0;
    for (let i = 0; i < b.rgb.length; i += 3) for (const [k, c] of Object.entries(cols)) if (near([b.rgb[i], b.rgb[i + 1], b.rgb[i + 2]], c)) n[k]++;
    return { n, hash: pngHash(b) };
  };
  const shell = texels('shell'), collar = texels('collar');
  // the shell: its cloth, trimmed down the front; the neckline's line is the collar's
  assert.ok(shell.n.cloth > 10000 && shell.n.trim > 500 && shell.n.line === 0 && shell.n.white === 0, JSON.stringify(shell.n));
  // the collar and lapels: white, with the trim and a line along the free edge
  assert.ok(collar.n.white > 2000 && collar.n.trim > 500 && collar.n.line > 100 && collar.n.cloth === 0, JSON.stringify(collar.n));
  // pinned: the same two pictures in Node, in a browser's page and in the Mac app's page (2026-12-08)
  assert.deepEqual([shell.hash, collar.hash], ['c730b00d89257f83', 'dca54a0b52c78fbc']);
});
