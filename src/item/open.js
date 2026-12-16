// A placed pair of shoes opened over Spec's feet and legs. Spec's leg leans back from the ankle to the calf, and a model's
// shaft stands straight; its foot is broad, and a model's may be slim. So, for each shoe:
//   1. the shaft is bent: each height above the ankle moved by as little as puts the leg inside it, evenly from one height
//      to the next. Its section stays what it was;
//   2. the arch of a low heel is brought down to just under the foot, which is flat;
//   3. where skin still comes through, the shoe about it is pushed out along the skin, little by little, over some 4 cm.
// The underside stays flat, and where nothing comes through nothing moves.

import { hypot } from '../math.js';
import { readAccessor } from '../glb.js';
import { makeSurface, rayHit, vertexNormals, weldGroups } from '../fit/geom.js';

const STEP = 0.005; // metres between the points of skin looked at, and of shoe measured
const ROW = 0.01; // a height of the shaft
const AROUND = 16; // the parts a height is looked at in, round the leg
const SPREAD = 0.04; // how far a bend is spread up and down
const REACH = 0.038; // how far round a point of skin a push goes
const OUT = 0.05; // what covers skin is at most this far over it
const THROUGH = 0.045; // and what it has come through at most this far under it
const HEEL = 0.04; // a heel this much over a flat foot is a high heel
const ARCH = 0.03; // how far round and over it the arch is drawn down
const EDGE = 0.008; // this near its edge a shoe is left as it was made
const MOST = 0.03; // a point of skin pushes the shoe at most this far
const HOLD = 0.2; // how much skin that asks for nothing holds a push back
const ROUNDS = 6;

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A triangle mesh's points about `step` apart, with their normals when given: calls each(x, y, z, nx, ny, nz). */
function eachPoint(verts, tris, normals, step, each) {
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
    const long = Math.max(hypot(verts[b] - verts[a], verts[b + 1] - verts[a + 1], verts[b + 2] - verts[a + 2]), hypot(verts[c] - verts[a], verts[c + 1] - verts[a + 1], verts[c + 2] - verts[a + 2]), hypot(verts[c] - verts[b], verts[c + 1] - verts[b + 1], verts[c + 2] - verts[b + 2]));
    const n = Math.min(40, Math.max(1, Math.ceil(long / step)));
    for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++) {
      const u = (i + 1 / 3) / n, v = (j + 1 / 3) / n, w = 1 - u - v, at = (A, k) => A[a + k] * w + A[b + k] * u + A[c + k] * v;
      each(at(verts, 0), at(verts, 1), at(verts, 2), ...(normals ? [at(normals, 0), at(normals, 1), at(normals, 2)] : []));
    }
  }
}

/** Spec's skin below the hips, one side each: { surface, pts (x y z nx ny nz each) }. Kept on the spec. */
function legsOf(spec) {
  if (spec._legs) return spec._legs;
  const { json, bin } = spec, pos = [], tris = [];
  for (const n of json.nodes || []) {
    if (n.mesh === undefined || n.skin === undefined || /face/i.test(n.name || json.meshes[n.mesh].name || '')) continue;
    for (const p of json.meshes[n.mesh].primitives) {
      if (!/SKIN/i.test(json.materials?.[p.material]?.name || '') || p.indices === undefined) continue;
      const P = readAccessor(json, bin, p.attributes.POSITION), I = readAccessor(json, bin, p.indices), from = pos.length / 3;
      for (const v of P) pos.push(v);
      for (const i of I) tris.push(i + from);
    }
  }
  const { group } = weldGroups(pos), first = new Map(), weld = (i) => { const g = group[i]; if (!first.has(g)) first.set(g, i); return first.get(g); };
  spec._legs = [1, -1].map((side) => {
    const own = [];
    for (let t = 0; t + 2 < tris.length; t += 3) if ([0, 1, 2].every((k) => pos[tris[t + k] * 3 + 1] < 0.85 && pos[tris[t + k] * 3] * side > -0.002 && Math.abs(pos[tris[t + k] * 3]) < 0.3)) own.push(weld(tris[t]), weld(tris[t + 1]), weld(tris[t + 2]));
    const verts = Float64Array.from(pos), I = Int32Array.from(own), normals = vertexNormals(verts, I), pts = [];
    eachPoint(verts, I, normals, STEP, (...v) => { const l = hypot(v[3], v[4], v[5]) || 1; pts.push(v[0], v[1], v[2], v[3] / l, v[4] / l, v[5] / l); });
    return { surface: makeSurface(verts, I, { normals }), pts: Float64Array.from(pts) };
  });
  return spec._legs;
}

/** One shoe as one mesh, from what each primitive has of it: { verts, tris, put() (its vertices written back) }. */
function shoeOf(prims, sides, side) {
  const parts = [], tris = []; let n = 0;
  prims.forEach((p, k) => { parts.push(n); for (let t = 0; t + 2 < p.idx.length; t += 3) if (sides[k][p.idx[t]] === side) tris.push(p.idx[t] + n, p.idx[t + 1] + n, p.idx[t + 2] + n); n += p.pos.length / 3; });
  const verts = new Float64Array(n * 3);
  prims.forEach((p, k) => verts.set(p.pos, parts[k] * 3));
  const used = new Uint8Array(n); for (const i of tris) used[i] = 1;
  return { verts, tris: Int32Array.from(tris), used, put: () => prims.forEach((p, k) => { for (let i = 0; i < p.pos.length / 3; i++) if (sides[k][i] === side) for (let c = 0; c < 3; c++) p.pos[i * 3 + c] = verts[(parts[k] + i) * 3 + c]; }) };
}

/** 1. The shaft bent to the leg: moves `shoe.verts`; what it moved at most (metres). */
function bend(shoe, leg, room, ankle) {
  const rows = [], rowOf = (y) => Math.floor(y / ROW), get = (y) => (rows[rowOf(y)] ||= { shoe: [[], []], leg: [[], []] });
  eachPoint(shoe.verts, shoe.tris, null, STEP, (x, y, z) => { if (y >= 0) { const r = get(y); r.shoe[0].push(x); r.shoe[1].push(z); } });
  for (let i = 0; i < leg.pts.length; i += 6) { const y = leg.pts[i + 1]; if (y >= 0 && rowOf(y) < rows.length) { const r = get(y); r.leg[0].push(leg.pts[i]); r.leg[1].push(leg.pts[i + 2]); } }
  const n = rows.length, D = [new Float64Array(n), new Float64Array(n)];
  // a height where the shoe doesn't go round the leg, as over a low shoe's heel, has nothing to be bent
  const round = rows.map((r) => {
    if (!r || r.shoe[0].length < 8 || r.leg[0].length < 4) return false;
    const mid = r.leg.map((v) => v.reduce((a, b) => a + b, 0) / v.length), seen = new Set();
    r.shoe[0].forEach((x, i) => seen.add(Math.floor(((Math.atan2(r.shoe[1][i] - mid[1], x - mid[0]) / Math.PI + 1) * AROUND) / 2) % AROUND));
    return seen.size >= AROUND - 2;
  });
  // what each height may move by: from `lo`, so the leg is inside on one side, to `hi`, so it is on the other
  const may = Array.from({ length: n }, (_, k) => [0, 1].map((c) => {
    const r = rows[k]; if (!round[k]) return null;
    const s = r.shoe[c].sort((a, b) => a - b), q = Math.floor(0.015 * s.length), L = [r.leg[c].reduce((a, b) => Math.min(a, b)), r.leg[c].reduce((a, b) => Math.max(a, b))];
    const lo = L[1] + room - s[s.length - 1 - q], hi = L[0] - room - s[q];
    return lo <= hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
  }));
  const reach = Math.round(SPREAD / ROW), on = (k, c) => smooth(ankle - (c ? 0.03 : 0.055), ankle + (c ? 0.01 : -0.015), (k + 0.5) * ROW); // sideways from under the ankle's bone; the heel stays back
  for (let c = 0; c < 2; c++) for (let pass = 0; pass < 12; pass++) {
    const want = new Float64Array(n); let most = 0;
    for (let k = 0; k < n; k++) { const m = may[k]?.[c]; if (!m || !on(k, c)) continue; const d = D[c][k]; want[k] = d < m[0] ? m[0] - d : d > m[1] ? m[1] - d : 0; most = Math.max(most, Math.abs(want[k])); }
    if (most < 0.0005) break;
    for (let k = 0; k < n; k++) { let s = 0, t = 0; for (let j = -reach; j <= reach; j++) { const i = Math.min(n - 1, Math.max(0, k + j)), w = reach + 1 - Math.abs(j); s += w * want[i]; t += w; } D[c][k] += (1.2 * s * on(k, c)) / t; }
  }
  let most = 0;
  for (let i = 0; i < shoe.verts.length; i += 3) {
    if (!shoe.used[i / 3]) continue;
    const at = shoe.verts[i + 1] / ROW - 0.5, k = Math.floor(at), f = at - k, val = (d) => (k < -1 ? 0 : d[Math.min(n - 1, Math.max(0, k))] * (1 - f) + d[Math.min(n - 1, Math.max(0, k + 1))] * f);
    const x = val(D[0]), z = val(D[1]);
    shoe.verts[i] += x; shoe.verts[i + 2] += z; most = Math.max(most, hypot(x, z));
  }
  return most;
}

/**
 * 2. The arch of a low heel brought down to just under the foot, which is flat: over each part of the foot's sole, what is
 * between the floor and the arch is pressed together and what is over it drawn down, so nothing folds and the underside
 * stays. A high heel (more than HEEL to bring down) is left: it holds a foot that stands on its toes. Moves `shoe.verts`.
 * → { moved: at most, metres, heel: how high a high heel's arch is, or 0 }
 */
function arch(shoe, leg, room, floor) {
  const cell = 0.005, cells = new Map(), key = (i, j) => (i + 1024) * 4096 + j + 1024;
  for (let i = 0; i < leg.pts.length; i += 6) {
    if (leg.pts[i + 1] > 0.06 || leg.pts[i + 4] > -0.5) continue;
    const k = key(Math.floor(leg.pts[i] / cell), Math.floor(leg.pts[i + 2] / cell)), c = cells.get(k);
    if (!c || leg.pts[i + 1] < c.p[1]) cells.set(k, { p: [leg.pts[i], leg.pts[i + 1], leg.pts[i + 2]], i: Math.floor(leg.pts[i] / cell), j: Math.floor(leg.pts[i + 2] / cell) });
  }
  const surface = makeSurface(shoe.verts, shoe.tris), asks = [], over = []; // what is to come down, and what is too far over the foot
  for (const c of cells.values()) {
    const up = rayHit(surface, [c.p[0], floor - 0.001, c.p[2]], [0, 1, 0], 0.1), high = floor - 0.001 + up, by = high - (c.p[1] - room);
    if (up < 0.1 && by > 0.001) (by > HEEL ? over : asks).push({ x: c.p[0], z: c.p[2], high, by });
  }
  // (a patch of 2 cm²: less is a hole in the model)
  if (over.length >= 8) return { moved: 0, heel: Math.max(...over.map((a) => a.high)) };
  if (asks.length < 24) return { moved: 0, heel: 0 }; // (6 cm²: less is a groove in the tread)
  let moved = 0;
  for (let v = 0; v < shoe.used.length; v++) {
    const x = shoe.verts[v * 3], y = shoe.verts[v * 3 + 1], z = shoe.verts[v * 3 + 2];
    if (!shoe.used[v] || y <= floor || y > floor + 0.14) continue;
    let sum = 0, by = 0, high = 0, near = 0;
    for (const a of asks) { const d = hypot(a.x - x, a.z - z); if (d >= ARCH) continue; const w = (1 - d / ARCH) ** 2; sum += w; by += w * a.by; high += w * a.high; near = Math.max(near, 1 - d / ARCH); }
    if (!sum) continue;
    const a = high / sum, to = Math.max(floor + 0.002, a - (by / sum) * smooth(0, 0.5, near)), end = a + ARCH * 2;
    const now = y <= a ? floor + ((y - floor) * (to - floor)) / (a - floor) : y < end ? to + ((y - a) * (end - to)) / (end - a) : y;
    shoe.verts[v * 3 + 1] = now; moved = Math.max(moved, y - now);
  }
  return { moved, heel: 0 };
}

/** 3. What skin still comes through pushes the shoe out: moves `shoe.verts`; what it moved at most (metres). */
function push(shoe, leg, room, floor, heel) {
  const from = shoe.verts.slice();
  let top = -Infinity; for (let i = 0; i < shoe.used.length; i++) if (shoe.used[i]) top = Math.max(top, from[i * 3 + 1]);
  const first = makeSurface(from, shoe.tris), skin = []; // the skin's points, and how far under each the foot's other side is
  const over = (p, n, deep) => rayHit(first, p, n, OUT) < OUT || rayHit(first, p, n.map((v) => -v), deep) < deep;
  for (let i = 0; i < leg.pts.length; i += 6) {
    if (leg.pts[i + 1] > top) continue;
    const p = [leg.pts[i], leg.pts[i + 1], leg.pts[i + 2]], n = [leg.pts[i + 3], leg.pts[i + 4], leg.pts[i + 5]], in_ = n.map((v) => -v);
    const t = rayHit(leg.surface, p.map((v, c) => v + in_[c] * 0.002), in_, 0.12), deep = Math.min(THROUGH, 0.45 * (Math.min(t, 0.12) + 0.002));
    if (!over(p, n, deep)) continue; // no shoe there: its throat, or over its collar
    if (p[1] < heel && rayHit(first, p, [0, -1, 0], 0.15) === Infinity) continue; // it hangs out under a high heel's arch, which keeps its shape
    // at an edge of it, where a little further up there is none, skin may show: the edge stays as it was made
    const l = Math.sqrt(Math.max(0, 1 - n[1] * n[1])), up = l > 0.3 ? [-n[0] * n[1] / l, l, -n[2] * n[1] / l] : null;
    skin.push({ p, n, in_, deep, edge: !!up && !over(p.map((v, c) => v + up[c] * EDGE), n, deep) });
  }
  const size = REACH, key = (x, y, z) => (Math.floor(x / size) + 512) * 1048576 + (Math.floor(y / size) + 512) * 1024 + Math.floor(z / size) + 512;
  const cells = new Map(); skin.forEach((s, i) => { const k = key(...s.p); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
  // each vertex's part of each point of skin near it, by where the vertex first was: so the push is one even field
  const near = [], { group } = weldGroups(from), done = new Map();
  for (let v = 0; v < shoe.used.length; v++) {
    if (!shoe.used[v]) continue;
    const twin = done.get(group[v]); // vertices in one place move together
    if (twin) { twin.vs.push(v); continue; }
    const x = from[v * 3], y = from[v * 3 + 1], z = from[v * 3 + 2], free = smooth(floor + 0.003, floor + 0.012, y);
    if (!free) { done.set(group[v], { vs: [] }); continue; }
    const ix = [], w = []; let sum = 0;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const i of cells.get(key(x + a * size, y + b * size, z + c * size)) || []) {
      const s = skin[i], d2 = ((s.p[0] - x) ** 2 + (s.p[1] - y) ** 2 + (s.p[2] - z) ** 2) / (REACH * REACH);
      if (d2 < 1) { ix.push(i); w.push((1 - d2) * (1 - d2)); sum += (1 - d2) * (1 - d2); }
    }
    const one = { vs: [v], ix, w, by: free };
    done.set(group[v], one); if (sum > 0) near.push(one);
  }
  const by = new Float64Array(skin.length); // how far each point of skin asks the shoe about it to go
  for (let round = 0; round < ROUNDS; round++) {
    const surface = round ? makeSurface(shoe.verts, shoe.tris) : first;
    let most = 0;
    skin.forEach((s, i) => {
      if (s.edge) return;
      const out = rayHit(surface, s.p.map((v, c) => v - s.n[c] * 1e-5), s.n, OUT);
      const ask = out < OUT ? Math.max(0, room - out) : (() => { const under = rayHit(surface, s.p, s.in_, s.deep); return under < s.deep ? under + room : 0; })();
      if (ask) { by[i] = Math.min(MOST, by[i] + ask); most = Math.max(most, ask); }
    });
    if (most < 0.0003) break;
    for (const { vs, ix, w, by: part } of near) {
      let sum = 0, dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < ix.length; k++) { const s = skin[ix[k]], q = w[k] * by[ix[k]]; sum += by[ix[k]] ? w[k] : w[k] * HOLD; dx += q * s.n[0]; dy += q * s.n[1]; dz += q * s.n[2]; }
      if (!sum) continue;
      dx /= sum; dy /= sum; dz /= sum;
      for (const v of vs) { shoe.verts[v * 3] = from[v * 3] + part * dx; shoe.verts[v * 3 + 1] = Math.max(floor + 0.0005, from[v * 3 + 1] + part * dy); shoe.verts[v * 3 + 2] = from[v * 3 + 2] + part * dz; }
    }
  }
  let most = 0; for (let i = 0; i < from.length; i += 3) most = Math.max(most, hypot(shoe.verts[i] - from[i], shoe.verts[i + 1] - from[i + 1], shoe.verts[i + 2] - from[i + 2]));
  return most;
}

/**
 * Opens a pair of shoes already on its feet: moves the prims' vertices and turns their normals with them. `sides`: for each
 * prim, each vertex's shoe (1 left, -1 right). room: what is kept between the skin and the shoe's outside, metres. floor: the
 * height of the soles' underside. → { bent, arch, pushed }: the most a vertex moved by each, metres.
 */
export function openShoes(prims, sides, spec, { room = 0.003, floor = 0 } = {}) {
  const legs = legsOf(spec), was = prims.map((p) => (p.nor ? vertexNormals(p.pos, p.idx) : null)), done = { bent: 0, arch: 0, pushed: 0 };
  [1, -1].forEach((side, k) => {
    const shoe = shoeOf(prims, sides, side);
    if (!shoe.tris.length) return;
    const ankle = spec.at(side > 0 ? 'leftFoot' : 'rightFoot')[1];
    done.bent = Math.max(done.bent, bend(shoe, legs[k], room, ankle));
    const { moved, heel } = arch(shoe, legs[k], room, floor);
    done.arch = Math.max(done.arch, moved);
    done.pushed = Math.max(done.pushed, push(shoe, legs[k], room, floor, heel));
    shoe.put();
  });
  prims.forEach((p, k) => {
    if (!p.nor) return;
    const now = vertexNormals(p.pos, p.idx), before = was[k];
    for (let i = 0; i < p.nor.length; i += 3) { const v = [0, 1, 2].map((c) => p.nor[i + c] + now[i + c] - before[i + c]), l = hypot(...v) || 1; for (let c = 0; c < 3; c++) p.nor[i + c] = v[c] / l; }
  });
  return done;
}
