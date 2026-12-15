// Builder 3 (src/outfit/build.js OUTFIT_BUILDER_VERSION, 2026-12-08): the five places where builder 2's shapes were
// wrong, each held where it was put. Every measure here was taken on builder 2 first; the number it gave then is in
// the comment beside the limit it has to keep now.
//
//   1. an open front meets its neckline beside the neck (it stepped in, and at wide openings ran sideways);
//   2. a strap top's straps cross the shoulder (one slice of the shoulder had no cloth, the next 12 mm);
//   3. a skirt's rings take the body's reach from all of its skin, each over its own band of height (they were
//      jagged, and the top one stood anywhere from 2 to 17 mm off);
//   4. where a garment is pushed out over another, a seam's two sides go as one and keep one normal, and a part's
//      normals keep their side (seams opened by up to 6 mm; some normals turned to face the body);
//   5. pleats and a hem's wave are drawn on columns that fit them (44 waves on 64 columns came out as 20 uneven).
//
// One thing it leaves: where a shell is pushed out over another garment a few of its triangles turn over (the last
// test counts them, so that they do not grow).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, makeGarment, buildOutfit, BODY_REGIONS, OUTFIT_BUILDER_VERSION } from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning, makeSurface, nearest } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(parseGlb(spec())));
const mk = (id, values = {}) => newRecipe(id, { values });
const part = (g, name) => g.parts.find((p) => p.name === name);
const mm = (x) => `${(x * 1000).toFixed(1)} mm`;
const SHAPES = { thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 } };
function shapedBody(e) {
  const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
}

test('the builders\' version is 3 or later', () => {
  // a change of shape is a change of this number (FITTING.md §5.8): an item is built again only by the version that
  // made it. Builder 4 (./outfit-builder4.test.mjs) keeps every shape held here.
  assert.ok(OUTFIT_BUILDER_VERSION >= 3);
});

// ---- 1. the open front ----

// a shell's open boundary: the edges of its surface that one triangle uses (its vertices welded by place)
function boundary(shell) {
  const P = shell.restPosition, I = shell.index, key = (i) => `${P[i * 3]}_${P[i * 3 + 1]}_${P[i * 3 + 2]}`, uses = new Map();
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t + e], b = I[t + (e + 1) % 3], ka = key(a), kb = key(b), k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, u = uses.get(k);
    if (u) u.n++; else uses.set(k, { n: 1, a, b });
  }
  return [...uses.values()].filter((u) => u.n === 1);
}

test('an open front climbs to its neckline without stepping in or running sideways, and meets it beside the neck', { skip: noSpec }, (t) => {
  for (const id of ['jacket', 'robe']) for (const open of [0.3, 0.6, 1]) {
    const g = makeGarment(body(), mk(id, { open })), sh = g.parts[0], P = sh.restPosition, L = g.landmarks, at = `${id} open ${open}`;
    const onFront = (i) => sh.edges.front[i] < 0.0005, onNeck = (i) => sh.edges.neck[i] < 0.0005;
    const seen = new Set();
    let sideways = 0, behind = 0;
    for (const { a, b } of boundary(sh)) {
      if (onFront(a) && onFront(b) && Math.max(P[a * 3 + 1], P[b * 3 + 1]) < L.shoulderY) {
        const dx = Math.abs(P[b * 3] - P[a * 3]), dy = Math.abs(P[b * 3 + 1] - P[a * 3 + 1]), dz = Math.abs(P[b * 3 + 2] - P[a * 3 + 2]);
        if (dx > 1.5 * Math.hypot(dy, dz)) sideways += Math.hypot(dx, dy, dz);
      }
      for (const i of [a, b]) { seen.add(i); if (onFront(i) && P[i * 3 + 1] < L.shoulderY && P[i * 3 + 2] < 0) behind++; }
    }
    // below the shoulders the front's edge runs up and down the body (39 mm of it ran sideways at open 1) ...
    assert.ok(sideways < 0.001, `${at}: ${mm(sideways)} of the front's edge runs sideways`);
    // ... on the front of the body, and nowhere on its back
    assert.equal(behind, 0, `${at}: ${behind} points of the front's edge are behind the body's middle`);
    // climbing the wearer's left edge, it never turns back toward the middle (once by 9 mm at 0.6, six times and by 38 mm at 1)
    const left = [...seen].filter((i) => onFront(i) && P[i * 3] > 0).sort((a, b) => P[a * 3 + 1] - P[b * 3 + 1]);
    let back = 0;
    for (let k = 1; k < left.length; k++) back = Math.max(back, P[left[k - 1] * 3] - P[left[k] * 3]);
    assert.ok(left.length > 20 && back < 0.0015, `${at}: the front's edge turns back by ${mm(back)}`);
    // the corner, where the front's edge becomes the neck's: one a side
    const corner = [...seen].filter((i) => onFront(i) && onNeck(i) && P[i * 3] > 0);
    assert.equal(corner.length, 1, `${at}: ${corner.length} corners`);
    const [cx, cy, cz] = [0, 1, 2].map((c) => P[corner[0] * 3 + c]);
    t.diagnostic(`${at}: the corner is ${mm(cx)} from the middle, at height ${cy.toFixed(3)}, ${mm(cz)} in front of the body's middle`);
    // a wide opening's is beside the neck, above the shoulder line and at the top of the shoulder (it was 68 mm out,
    // below the neck's base and 29 mm in front); a narrow one's is on the chest, where the neckline's own V is
    if (open >= 0.6) {
      assert.ok(cx > 0.08 && cx < L.shoulderX, `${at}: corner ${mm(cx)} out`);
      assert.ok(cy > L.shoulderY + 0.015, `${at}: corner at ${cy.toFixed(3)}`);
      assert.ok(Math.abs(cz) < 0.015, `${at}: corner ${mm(cz)} in front`);
    } else assert.ok(cx < 0.05 && cz > 0.04, `${at}: corner ${mm(cx)} out, ${mm(cz)} in front`);
  }
});

// ---- 2. straps ----

test('a strap top\'s straps cross the shoulder, 2 cm wide or more with every neckline', { skip: noSpec }, (t) => {
  let least = Infinity;
  for (const [neckline, depths] of [['scoop', [0, 0.45, 1]], ['v', [0.45]], ['boat', [0, 0.45, 1]], ['crew', [0.45]]]) for (const neckDepth of depths) {
    const g = makeGarment(body(), mk('tank', { neckline, neckDepth })), sh = g.parts[0], P = sh.restPosition, I = sh.index, L = g.landmarks;
    // the cloth above the shoulder line, cut across the shoulder from just in front of it to its back
    for (const z0 of [0.01, -0.01, -0.03, -0.05]) {
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < I.length; k += 3) for (let e = 0; e < 3; e++) {
        const a = I[k + e] * 3, b = I[k + (e + 1) % 3] * 3;
        if ((P[a + 2] - z0) * (P[b + 2] - z0) > 0 || P[a + 2] === P[b + 2]) continue;
        const u = (z0 - P[a + 2]) / (P[b + 2] - P[a + 2]), x = P[a] + (P[b] - P[a]) * u, y = P[a + 1] + (P[b + 1] - P[a + 1]) * u;
        if (x > 0.02 && y > L.shoulderY) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      }
      // (the Tank Top had no cloth at z −0.01 and 12 mm at −0.03)
      assert.ok(hi - lo >= 0.02, `${neckline} ${neckDepth} at z ${z0}: ${lo === Infinity ? 'no cloth' : mm(hi - lo)}`);
      least = Math.min(least, hi - lo);
    }
  }
  t.diagnostic(`the narrowest strap is ${mm(least)} wide`);
});

// ---- 3. a skirt's rings ----

const RINGS = 30;
// a swept part's rings: each one's distance from the axis by column, and its height
function ringsOf(sk, cz) {
  const P = sk.restPosition, row = sk.count / RINGS, nA = row - 1;
  return Array.from({ length: RINGS }, (_, k) => ({ y: P[k * row * 3 + 1], r: Array.from({ length: nA }, (_, a) => Math.hypot(P[(k * row + a) * 3], P[(k * row + a) * 3 + 2] - cz)) }));
}
// the body's own outline at a height, by the same directions: its skin (not the arms) cut by the plane
function outlineAt(b, y, cz, nA) {
  const R = BODY_REGIONS.length, ARM = BODY_REGIONS.indexOf('arm'), HAND = BODY_REGIONS.indexOf('hand');
  const ok = (i) => b.regionW[i * R + ARM] + b.regionW[i * R + HAND] < 0.3, ring = new Float64Array(nA).fill(-1), P = b.pos, I = b.index;
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]];
    if (!v.every(ok)) continue;
    const pts = [];
    for (let e = 0; e < 3; e++) {
      const p = v[e] * 3, q = v[(e + 1) % 3] * 3, yp = P[p + 1] - y, yq = P[q + 1] - y;
      if (yp * yq > 0 || yp === yq) continue;
      const u = yp / (yp - yq);
      pts.push([P[p] + (P[q] - P[p]) * u, P[p + 2] + (P[q + 2] - P[p + 2]) * u]);
    }
    if (pts.length < 2) continue;
    for (let s = 0; s <= 8; s++) {
      const x = pts[0][0] + (pts[1][0] - pts[0][0]) * s / 8, z = pts[0][1] + (pts[1][1] - pts[0][1]) * s / 8 - cz;
      const a = Math.floor((((Math.atan2(z, x) / (2 * Math.PI)) + 1) % 1) * nA) % nA;
      ring[a] = Math.max(ring[a], Math.hypot(x, z));
    }
  }
  return ring;
}

test('a skirt\'s rings are even round the body, and the top one stands the cloth\'s distance off it all the way round', { skip: noSpec }, (t) => {
  for (const id of ['skirt', 'dress', 'robe']) {
    const g = makeGarment(body(), mk(id)), sk = part(g, 'skirt'), cz = g.landmarks.hipsZ, rings = ringsOf(sk, cz), nA = rings[0].r.length;
    // a robe's skirt is open down the front: its rings have two ends, and its columns are not the body's directions
    const whole = !!sk.joined;
    assert.equal(whole, id !== 'robe', `${id}: ${whole ? 'closed' : 'open'}`);
    // how uneven: each column against the mean of the two beside it
    let worstRms = 0, worst = 0, sum = 0;
    for (const { r } of rings) {
      let s = 0, n = 0;
      for (let a = whole ? 0 : 1; a < (whole ? nA : nA - 1); a++, n++) { const d = r[a] - (r[(a + nA - 1) % nA] + r[(a + 1) % nA]) / 2; s += d * d; worst = Math.max(worst, Math.abs(d)); }
      const rms = Math.sqrt(s / n);
      worstRms = Math.max(worstRms, rms); sum += rms;
    }
    const said = [`${id}: rings uneven by ${(sum / RINGS * 1000).toFixed(2)} mm rms (the worst ring ${(worstRms * 1000).toFixed(2)}, the worst column ${mm(worst)})`];
    // (the skirt's were 2.3 mm rms, its worst column 7.1 mm out of line)
    assert.ok(sum / RINGS < 0.0008, `${id}: ${(sum / RINGS * 1000).toFixed(2)} mm rms`);
    assert.ok(worst < 0.004, `${id}: a column ${mm(worst)} out of line`);
    if (whole) {
      // the top ring against the body where it is (the skirt's stood 1.8 to 16.9 mm off it)
      const T = outlineAt(body(), rings[0].y, cz, nA);
      let lo = Infinity, hi = -Infinity;
      for (let a = 0; a < nA; a++) if (T[a] >= 0) { lo = Math.min(lo, rings[0].r[a] - T[a]); hi = Math.max(hi, rings[0].r[a] - T[a]); }
      said.push(`the top ring is ${mm(lo)} to ${mm(hi)} off the body`);
      assert.ok(lo > 0.004 && hi < 0.016, `${id}: the top ring ${mm(lo)} to ${mm(hi)} off the body`);
    }
    t.diagnostic(said.join('; '));
  }
});

test('a swept part\'s surface faces away from the body everywhere, alone and under other garments, on any body', { skip: noSpec }, () => {
  // (a robe over a skirt over a T-shirt on the thin body: 14 of the skirt's normals faced the body, and the layer
  // measure read the robe as through it there)
  const bodies = { spec: null, ...Object.fromEntries(Object.entries(SHAPES).map(([k, e]) => [k, shapedBody(e)])) };
  for (const ids of [['skirt', 'tshirt', 'robe'], ['dress', 'apron'], ['leggings', 'skirt', 'hoodie']]) for (const [k, on] of Object.entries(bodies)) {
    const b = on ?? body(), skin = makeSurface(b.pos, b.index, { cell: 0.02 });
    buildOutfit(body(), ids.map((id) => mk(id)), on ? { on } : {}).forEach((g, gi) => {
      for (const p of g.parts) {
        if (p.name !== 'skirt' && p.name !== 'panel') continue;
        const S = makeSurface(p.position, p.index, { cell: 0.02 }), n = S.normals;
        let facing = 0;
        for (let i = 0; i < S.verts.length / 3; i++) {
          const h = nearest(skin, [S.verts[i * 3], S.verts[i * 3 + 1], S.verts[i * 3 + 2]], 0.3);
          if (h && h.n[0] * n[i * 3] + h.n[1] * n[i * 3 + 1] + h.n[2] * n[i * 3 + 2] < 0) facing++;
        }
        assert.equal(facing, 0, `${ids.join('+')} on ${k}: ${facing} of the ${ids[gi]}'s ${p.name} face the body`);
      }
    });
  }
});

// ---- 4. pushed out over another garment ----

// a part's vertices that share a place at rest, in pairs with the first there
function twins(p) {
  const at = new Map(), pairs = [], R = p.restPosition;
  for (let v = 0; v < p.count; v++) {
    const k = `${R[v * 3]}_${R[v * 3 + 1]}_${R[v * 3 + 2]}`, j = at.get(k);
    if (j === undefined) at.set(k, v); else pairs.push([j, v]);
  }
  return pairs;
}
const dot = (N, a, M, b) => N[a * 3] * M[b * 3] + N[a * 3 + 1] * M[b * 3 + 1] + N[a * 3 + 2] * M[b * 3 + 2];
// Of a part's normals, how many are on the other side of its surface from the rest of their piece (a piece: what its
// triangles join), each against the triangles round its place: vertices that are one place and shade as one at rest
// count as one. Built alone a shell can have a few, in a crease, where the normal it was given from the skin is more
// than a right angle from its own faces'.
function turned(p) {
  const ix = p.index, n = p.count, pos = p.position, g = new Float64Array(n * 3), parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const one = Int32Array.from({ length: n }, (_, i) => i);
  for (const [a, b] of twins(p)) if (dot(p.restNormal, a, p.restNormal, b) > 0.9999) one[b] = one[a];
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [one[ix[t]] * 3, one[ix[t + 1]] * 3, one[ix[t + 2]] * 3]) { g[i] += x; g[i + 1] += y; g[i + 2] += z; }
    parent[find(one[ix[t]])] = find(one[ix[t + 1]]); parent[find(one[ix[t + 1]])] = find(one[ix[t + 2]]);
  }
  const pieces = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(one[i]), d = dot(g, one[i], p.normal, i);
    let q = pieces.get(r);
    if (!q) pieces.set(r, q = { n: 0, with: 0, zero: 0 });
    q.n++;
    if (d > 0) q.with++; else if (d === 0) q.zero++;
  }
  let odd = 0;
  for (const q of pieces.values()) if (q.n > 2) odd += Math.min(q.with, q.n - q.with - q.zero);
  return odd;
}

test('pushed out over another garment, a seam\'s two sides go as one and keep one normal, and no normal changes side', { skip: noSpec }, (t) => {
  let pairs = 0, moved = 0;
  for (const ids of [['pants', 'tshirt', 'jacket'], ['skirt', 'tshirt'], ['dress', 'robe'], ['shirt', 'pants', 'jacket'], ['leggings', 'skirt'], ['skirt', 'tshirt', 'robe']]) {
    const recipes = ids.map((id) => mk(id)), alone = recipes.map((r) => makeGarment(body(), r)), said = [];
    buildOutfit(body(), recipes).forEach((g, gi) => g.parts.forEach((p, pi) => {
      const at = `${ids.join('+')}: the ${ids[gi]}'s ${p.name}`, was = alone[gi].parts[pi];
      if (!p.position.every((x, i) => x === was.position[i])) moved++;
      for (const [a, b] of twins(p)) {
        pairs++;
        // (up to 38 of a part's 161 pairs came apart, by up to 6.3 mm)
        const d = Math.hypot(p.position[a * 3] - p.position[b * 3], p.position[a * 3 + 1] - p.position[b * 3 + 1], p.position[a * 3 + 2] - p.position[b * 3 + 2]);
        assert.ok(d < 1e-6, `${at}: a seam is ${mm(d)} open`);
        // two that shade as one at rest still do (they came out up to 162° apart); a fold's two sides stay two
        if (dot(p.restNormal, a, p.restNormal, b) > 0.9999) assert.ok(dot(p.normal, a, p.normal, b) > 0.9998, `${at}: a seam's normals are ${(Math.acos(Math.min(1, dot(p.normal, a, p.normal, b))) * 180 / Math.PI).toFixed(1)}° apart`);
      }
      // (over trousers a T-shirt had 7 more than alone, and the trousers under a jacket 9 more)
      const now = turned(p), then = turned(was);
      if (now || then) said.push(`${ids[gi]}'s ${p.name} ${now} (alone ${then})`);
      assert.ok(now <= then, `${at}: ${now} normals on the wrong side, ${then} alone`);
    }));
    if (said.length) t.diagnostic(`${ids.join('+')}: normals on the other side from their triangles: ${said.join(', ')}`);
  }
  t.diagnostic(`${pairs} seam pairs; ${moved} parts were pushed out`);
  assert.ok(pairs > 1000 && moved >= 8, `${pairs} pairs, ${moved} parts moved`);
});

test('a skirt\'s own seam, down its back, shades as one surface', { skip: noSpec }, () => {
  // (the two columns that meet there had normals 5 to 17° apart, and the seam showed as a line)
  for (const [id, values] of [['skirt', {}], ['dress', {}], ['skirt', { pleats: 12 }], ['skirt', { ruffle: 1, flare: 0.9 }]]) {
    const sk = part(makeGarment(body(), mk(id, values)), 'skirt'), row = sk.count / RINGS;
    assert.equal(sk.joined.length, RINGS * 2, `${id}: a pair a ring`);
    for (let k = 0; k < RINGS; k++) {
      const a = k * row, b = a + row - 1;
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(sk.restPosition[a * 3 + c] - sk.restPosition[b * 3 + c]) < 1e-6, `${id}: ring ${k} closes`);
      assert.ok(dot(sk.normal, a, sk.normal, b) > 0.999999, `${id} ${JSON.stringify(values)}: ring ${k}'s seam normals differ`);
    }
  }
});

// ---- 5. pleats and waves ----

// where a ring's distance from the axis is least and most, by column
function turns(r) {
  const n = r.length, creases = [], crests = [];
  for (let a = 0; a < n; a++) {
    const p = r[(a + n - 1) % n], q = r[(a + 1) % n];
    if (r[a] < p && r[a] <= q) creases.push(a);
    if (r[a] > p && r[a] >= q) crests.push(a);
  }
  return { creases, crests };
}
const gaps = (xs, n) => [...new Set(xs.map((x, i) => (xs[(i + 1) % xs.length] - x + n) % n))].sort((a, b) => a - b);

test('pleats: every pleat has the same columns, a multiple of four, with a fold on each of its two edges', { skip: noSpec }, () => {
  // (64 columns whatever the pleats: 12 pleats were 5 and 6 columns wide by turns, 20 were 3 and 4, 24 were 2 and 3)
  for (const [pleats, per] of [[2, 32], [4, 16], [6, 12], [7, 8], [8, 8], [10, 8], [12, 4], [14, 4], [16, 4], [20, 4], [24, 4]]) {
    const g = makeGarment(body(), mk('skirt', { pleats })), sk = part(g, 'skirt'), rings = ringsOf(sk, g.landmarks.hipsZ), nA = rings[0].r.length;
    assert.equal(nA, pleats * per, `${pleats} pleats: ${nA} columns`);
    assert.ok(nA >= 48 && nA <= 96, `${pleats} pleats: ${nA} columns`);
    // (two or four pleats are wider than the bends of the hem's own outline, so their folds are not counted this way)
    // (a fold: a crease at least 2 mm under the crest before it; a knife pleat's trough stands off the ring, so on a wide
    // pleat the ring's own outline can dip half a millimetre on a panel, which is no fold)
    const R = rings[RINGS - 1].r, t0 = turns(R), hem = { creases: t0.creases.filter((a) => Math.max(...Array.from({ length: per }, (_, k) => R[(a - 1 - k + nA) % nA])) - R[a] > 0.002) };
    if (pleats >= 6) {
      assert.equal(hem.creases.length, pleats, `${pleats} pleats: ${hem.creases.length} folds at the hem`);
      assert.deepEqual(gaps(hem.creases, nA), [per], `${pleats} pleats: folds ${gaps(hem.creases, nA)} columns apart`);
    }
    // its UVs still run once round, whatever the columns
    assert.ok(Math.abs(Math.abs(sk.uv[nA * 2] - sk.uv[0]) - 1) < 1e-6, `${pleats} pleats: the UVs run once round`);
  }
  // a skirt without pleats, and a part sweep, keep 64
  assert.equal(part(makeGarment(body(), mk('skirt')), 'skirt').count, RINGS * 65);
  assert.equal(part(makeGarment(body(), mk('apron')), 'panel').count % 65, 0);
  // the columns are counted from the pleats, so a number that is not whole is taken as the nearest that is
  const odd = part(makeGarment(body(), mk('skirt', { pleats: 7.4 })), 'skirt'), seven = part(makeGarment(body(), mk('skirt', { pleats: 7 })), 'skirt');
  assert.deepEqual(odd.restPosition, seven.restPosition);
  assert.deepEqual(odd.index, seven.index);
});

test('a hem\'s wave: four columns to a wave, so 16 round a skirt and a whole number to each pleat', { skip: noSpec }, () => {
  // (44 waves asked of 64 columns, which drew about 20 of them, 3 and 4 columns wide by turns)
  for (const [values, waves] of [[{ ruffle: 1 }, 16], [{ ruffle: 0.5, flare: 0.8 }, 16], [{ pleats: 6, ruffle: 1 }, 18], [{ pleats: 8, ruffle: 1 }, 16], [{ pleats: 12, ruffle: 1 }, 12], [{ pleats: 20, ruffle: 0.6 }, 20]]) {
    // (soft pleats and no band, as before knife pleats: knife pleats' sawtooth moves where a ruffle's crests are read)
    const g = makeGarment(body(), mk('skirt', { pleatShape: 'soft', waistband: 0, ...values })), rings = ringsOf(part(g, 'skirt'), g.landmarks.hipsZ), nA = rings[0].r.length;
    const hem = turns(rings[RINGS - 1].r);
    assert.equal(hem.crests.length, waves, `${JSON.stringify(values)}: ${hem.crests.length} waves`);
    assert.deepEqual(gaps(hem.crests, nA), [4], `${JSON.stringify(values)}: waves ${gaps(hem.crests, nA)} columns apart`);
  }
});

test('a headband\'s frill: 16 scallops over the head, all alike', { skip: noSpec }, () => {
  // (about 19, which its 64 columns drew at uneven sizes)
  for (const ruffle of [0, 0.5, 1]) {
    const hat = makeGarment(body(), mk('headband', { ruffle })).parts[0], P = hat.restPosition, row = 65;
    assert.equal(hat.count, 4 * row);
    // how far the frill's edge stands out past the row under it, by column
    const out = Array.from({ length: row }, (_, a) => Math.hypot(P[(3 * row + a) * 3] - P[(2 * row + a) * 3], P[(3 * row + a) * 3 + 1] - P[(2 * row + a) * 3 + 1]));
    const low = out[0], high = out[2];
    assert.ok(high - low > 0.002, `ruffle ${ruffle}: scallops ${mm(high - low)} deep`);
    for (let a = 0; a < row; a++) {
      const want = a % 4 === 0 ? low : a % 2 === 0 ? high : null;
      if (want !== null) assert.ok(Math.abs(out[a] - want) < 1e-6, `ruffle ${ruffle}: column ${a} stands ${mm(out[a])} out, not ${mm(want)}`);
      else assert.ok(out[a] > low + 1e-4 && out[a] < high - 1e-4, `ruffle ${ruffle}: column ${a}`);
    }
  }
});

// ---- left as it is ----

// a part's triangles that face the other way from how they face built alone
function turnedOver(p, was) {
  const face = (P, t) => {
    const a = p.index[t] * 3, b = p.index[t + 1] * 3, c = p.index[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  let n = 0;
  for (let t = 0; t < p.index.length; t += 3) { const a = face(was.position, t), b = face(p.position, t); if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0) n++; }
  return n;
}

test('known limit: pushed out over another garment, a shell turns over a few of its triangles; a swept part none', { skip: noSpec }, (t) => {
  // Where the cloth under it has an edge, or the body a cleft (between the legs, under the seat), neighbouring
  // vertices are pushed across each other. Builder 2 did as much on shells (and turned 14 of a skirt's over a T-shirt,
  // which builder 3 does not). The cloth is drawn from both sides, so it shows as a crease; it is counted here so
  // that it does not grow unseen. Builder 3 turned 161 over in these ten outfits; builder 4, which pushes a shell's
  // open edges the way they were grown, 113.
  let all = 0, shells = 0;
  for (const ids of [['pants', 'tshirt', 'jacket'], ['skirt', 'tshirt'], ['dress', 'robe'], ['shirt', 'pants', 'jacket'], ['leggings', 'skirt'], ['skirt', 'tshirt', 'robe'], ['shirt', 'pants'], ['leggings', 'shorts', 'hoodie'], ['tshirt', 'pants'], ['longsleeve', 'pants', 'robe']]) {
    const recipes = ids.map((id) => mk(id)), alone = recipes.map((r) => makeGarment(body(), r)), said = [];
    buildOutfit(body(), recipes).forEach((g, gi) => g.parts.forEach((p, pi) => {
      const n = turnedOver(p, alone[gi].parts[pi]), of = p.index.length / 3;
      if (p.name === 'skirt' || p.name === 'panel') assert.equal(n, 0, `${ids.join('+')}: ${n} of the ${ids[gi]}'s ${p.name}'s triangles turned over`);
      else assert.ok(n <= 30 && n <= of * 0.025, `${ids.join('+')}: ${n} of the ${ids[gi]}'s ${p.name}'s ${of} triangles turned over`);
      if (n) { said.push(`${ids[gi]} ${n} of ${of}`); shells++; }
      all += n;
    }));
    if (said.length) t.diagnostic(`${ids.join('+')}: ${said.join(', ')}`);
  }
  t.diagnostic(`${all} triangles turned over in ${shells} shells of ten outfits`);
  assert.ok(all <= 120, `${all} triangles turned over`);
});
