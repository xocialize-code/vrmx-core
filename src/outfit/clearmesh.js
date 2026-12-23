// A garment cleared over cloth known only as a mesh (VRMX-W W53; FITTING.md §5.8 rule 7): one
// sewn elsewhere, or that keeps no recipe, stands off the skin as it likes, and the push along the cloth's own normals
// (./clear.js) bunches over it where the body curves in: a ridge at the small of the back, peaks at a waistband.
//
// This push goes level, out from the middle of the torso (out from the arm on a sleeve, along the evened normal on top
// of the shoulders), and is spread evenly over the cloth. It is checked both ways: from outside in, each place of the
// outer cloth against the mesh; and each of the mesh's points against the outer cloth between its places. A belt goes
// round the outside of what it is over, taut (the hull seen from above). Only what is built over a mesh takes it.
//
// A robe's skirt and an apron's panel are swept as wide as the skirt under them and a margin more (./build.js), so that
// the two have room to move apart in a walk. Over a mesh nothing says how wide to sweep, and the clearance alone left a
// robe 3 mm off a wide dress: made to swing, it let 14 to 22 % of the dress through in a walk. So they keep that margin
// off a mesh that hangs as a skirt does (`room`).
import { makeSurface, nearest, rayTriangle } from '../fit/geom.js';
import { hypot } from '../math.js';
import { layerGap } from './clear.js';
// how far out from a place the mesh is looked for: below the hips further, where a skirt may flare wide of what is made
// over it (above, a longer look would find a sleeve from the side of the chest)
const REACH = 0.14, REACH_LOW = 0.6, ROUNDS = 8, EVEN = 60, KEEP = 0.985, CALM = 12, SLACK = 0.015;
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const unit = (v) => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/** Whether a mesh hangs between the legs, before and behind, part way down the thigh: a skirt, whoever made it, and not trousers. */
export function hangsAsSkirt(body, g) {
  const a = body.joints.leftUpperLeg, b = body.joints.leftLowerLeg;
  if (!a || !b) return false;
  const p = [0, a[1] + (b[1] - a[1]) * 0.45, a[2]];
  const met = (z) => g.parts.some((q) => !!rayTriangle(makeSurface(q.position, Int32Array.from(q.index), { cell: 0.03 }), p, [0, 0, z], 0.8));
  return met(1) && met(-1);
}
function wayOut(body) {
  const J = body.joints, arm = Math.abs(J.leftUpperArm[0]), hipY = J.hips[1], chestY = J.leftUpperArm[1], mid = new Map();
  const B = 0.02, lo = new Map(), hi = new Map();
  for (let i = 0; i < body.count; i++) { const x = body.pos[i * 3]; if (Math.abs(x) > arm * 0.9) continue; const b = Math.round(body.pos[i * 3 + 1] / B), z = body.pos[i * 3 + 2]; lo.set(b, Math.min(lo.get(b) ?? 9, z)); hi.set(b, Math.max(hi.get(b) ?? -9, z)); }
  for (const b of lo.keys()) mid.set(b, (lo.get(b) + hi.get(b)) / 2);
  const zAt = (y) => { const c = Math.min(chestY - 0.05, Math.max(hipY - 0.05, y)), b = Math.round(c / B); let s = 0, n = 0; for (let k = -4; k <= 4; k++) if (mid.has(b + k)) { s += mid.get(b + k); n++; } return n ? s / n : 0; };
  // p, its own outward normal (or null) → the way out there
  return (p, n) => {
    const level = unit([p[0], 0, p[2] - zAt(p[1])]);
    let d = level;
    if (n) { const w = Math.max(step(hipY, hipY - 0.1, p[1]), step(0.25, 0.65, n[0] * level[0] + n[2] * level[2])); // (below the hips level, whichever way a fold faces)
      d = unit([0, 1, 2].map((c) => n[c] + (level[c] - n[c]) * w)); }
    // (out to the side at the arms' height: a wide skirt is as far out, below them)
    const a = step(arm - 0.01, arm + 0.05, Math.abs(p[0])) * step(hipY + 0.03, hipY + 0.13, p[1]);
    if (a > 0) {
      const s = p[0] * J.leftUpperArm[0] > 0 ? 'left' : 'right', P = [J[s + 'UpperArm'], J[s + 'LowerArm'], J[s + 'Hand']];
      const k = Math.abs(p[0]) > Math.abs(P[1][0]) ? 1 : 0, t = (p[0] - P[k][0]) / ((P[k + 1][0] - P[k][0]) || 1), y = P[k][1] + (P[k + 1][1] - P[k][1]) * t, z = P[k][2] + (P[k + 1][2] - P[k][2]) * t;
      const r = unit([0, p[1] - y, p[2] - z]); d = unit([0, 1, 2].map((c) => d[c] + (r[c] - d[c]) * a));
    }
    return d;
  };
}
/**
 * body: the outfit body the garment is on; parts: the garment's vertex lists (positions and normals are changed);
 * inner: [{ parts: [{ count, position, normal, index }], cloth }], the meshes under it; thickness: the garment's.
 * opts.belt: a band round the waist. opts.room: (part) → metres it keeps, over the clearance, off a mesh that hangs as a
 * skirt, from the hips down. → { moved (places), most (metres) }
 */
export function clearMesh(body, parts, inner, thickness, { belt = false, room = null } = {}) {
  const dirAt = wayOut(body), N = parts.reduce((s, p) => s + p.count, 0), start = [], tris = [];
  let o = 0; for (const p of parts) { start.push(o); for (const i of p.index) tris.push(i + o); o += p.count; }
  const pos = new Float32Array(N * 3); parts.forEach((p, k) => pos.set(p.position, start[k] * 3));
  // one place across every part
  const at = new Map(), place = new Int32Array(N);
  for (let i = 0; i < N; i++) { const key = [0, 1, 2].map((c) => Math.round(pos[i * 3 + c] * 1e5)).join(); if (!at.has(key)) at.set(key, i); place[i] = at.get(key); }
  const T = Int32Array.from(tris, (i) => place[i]), near = Array.from({ length: N }, () => new Set()), uses = new Map();
  for (let t = 0; t < T.length; t += 3) for (let c = 0; c < 3; c++) { const a = T[t + c], b = T[t + (c + 1) % 3]; if (a === b) continue; near[a].add(b); near[b].add(a); const e = a < b ? a * 4194304 + b : b * 4194304 + a; uses.set(e, (uses.get(e) || 0) + 1); }
  const rim = new Map(); for (const [e, c] of uses) if (c === 1) { const a = Math.floor(e / 4194304), b = e % 4194304; for (const [p, q] of [[a, b], [b, a]]) { if (!rim.has(p)) rim.set(p, []); rim.get(p).push(q); } }
  const all = []; for (let i = 0; i < N; i++) if (place[i] === i && near[i].size) all.push(i);
  // a part's cloth that meets another's without sharing its vertices (a robe's body and skirt) is tied to it there
  const partOf = new Int32Array(N); parts.forEach((p, k) => partOf.fill(k, start[k], start[k] + p.count));
  if (parts.length > 1) {
    const TIE = 0.02, cells = new Map(), cell = (i, c) => Math.floor(pos[i * 3 + c] / TIE), id = (x, y, z) => `${x},${y},${z}`;
    for (const j of all) { const k = id(cell(j, 0), cell(j, 1), cell(j, 2)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(j); }
    for (const i of rim.keys()) {
      let best = -1, bd = TIE;
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const j of cells.get(id(cell(i, 0) + x, cell(i, 1) + y, cell(i, 2) + z)) || []) {
        if (partOf[j] === partOf[i]) continue;
        const d = hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
        if (d < bd || (d === bd && j < best)) { bd = d; best = j; }
      }
      if (best >= 0) { near[i].add(best); near[best].add(i); rim.get(i).push(best); }
    }
  }
  const beside = near.map((s, i) => rim.has(i) ? rim.get(i) : [...s]);
  // the way out: from evened normals turned outward
  const nrm = new Float32Array(N * 3), Q = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  parts.forEach((p, k) => { for (let i = 0; i < p.count; i++) { const f = place[start[k] + i] * 3, rough = dirAt(Q(start[k] + i), null), n = [p.normal[i * 3], p.normal[i * 3 + 1], p.normal[i * 3 + 2]], up = n[1] * 0.3, s = n[0] * rough[0] + n[1] * rough[1] + n[2] * rough[2] + up < 0 ? -1 : 1; for (let c = 0; c < 3; c++) nrm[f + c] += n[c] * s; } });
  const calm = (F, passes) => { let A = F; for (let q = 0; q < passes; q++) { const B = new Float32Array(A); for (const i of all) { const v = [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]]; for (const j of near[i]) for (let c = 0; c < 3; c++) v[c] += A[j * 3 + c]; const u = unit(v); for (let c = 0; c < 3; c++) B[i * 3 + c] = u[c]; } A = B; } return A; };
  for (const i of all) { const u = unit([nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]); for (let c = 0; c < 3; c++) nrm[i * 3 + c] = u[c]; }
  const evened = calm(nrm, CALM); let D = new Float32Array(N * 3);
  for (const i of all) D.set(belt ? dirAt(Q(i), null) : dirAt(Q(i), [evened[i * 3], evened[i * 3 + 1], evened[i * 3 + 2]]), i * 3);
  if (!belt) D = calm(D, 14);
  const under = inner.map((g) => {
    let nv = 0, nt = 0;
    for (const p of g.parts) { nv += p.count; nt += p.index.length; }
    const v = new Float32Array(nv * 3), n = new Float32Array(nv * 3), I = new Int32Array(nt);
    nv = nt = 0;
    for (const p of g.parts) { v.set(p.position, nv * 3); n.set(p.normal, nv * 3); for (const i of p.index) I[nt++] = i + nv; nv += p.count; }
    // (a lining, or a mesh wound the other way, faces in: its points are asked from the same side as the cloth's)
    for (let i = 0; i < nv; i++) { const r = dirAt([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]], null); if (n[i * 3] * r[0] + n[i * 3 + 1] * (r[1] + 0.3) + n[i * 3 + 2] * r[2] < 0) for (let c = 0; c < 3; c++) n[i * 3 + c] *= -1; }
    return { v, n, count: nv, S: makeSurface(v, I, { cell: 0.03 }), gap: layerGap(thickness, g.cloth ?? 0.5), hangs: !!room && hangsAsSkirt(body, g) };
  });
  const need = new Float32Array(N), P0 = Float32Array.from(pos), hit = [0, 0, 0];
  const faceOf = (V, I, t) => { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, u = [0, 1, 2].map((k) => V[b + k] - V[a + k]), w = [0, 1, 2].map((k) => V[c + k] - V[a + k]); return unit([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]); };
  // places: the mesh's cloth outside a place, the way it goes out: the furthest within REACH
  const hipY = body.joints.hips[1], rooms = new Float32Array(N);
  let most0 = 0;
  if (under.some((u) => u.hangs)) for (const i of all) { rooms[i] = (room(parts[partOf[i]]) || 0) * step(hipY, hipY - 0.1, pos[i * 3 + 1]); most0 = Math.max(most0, rooms[i]); }
  const gapOf = (u, i) => u.gap + (u.hangs ? rooms[i] : 0);
  for (const u of under) for (const i of all) {
    const far = REACH + (REACH_LOW - REACH) * step(hipY, hipY - 0.1, pos[i * 3 + 1]);
    const d = [D[i * 3], D[i * 3 + 1], D[i * 3 + 2]], p = Q(i); let from = 0;
    // from outside in: the first cloth met that faces out
    const h = rayTriangle(u.S, [0, 1, 2].map((c) => p[c] + d[c] * far), d.map((x) => -x), far + gapOf(u, i));
    if (h) { const f = faceOf(u.S.verts, u.S.tris, h.tri * 3); if (Math.abs(f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) > 0.25) from = far - h.t + gapOf(u, i); }
    if (from > need[i]) need[i] = from;
  }
  if (belt) { // taut: the hull, seen from above, of what it goes round
    let y0 = Infinity, y1 = -Infinity; const pts = [];
    for (const i of all) { y0 = Math.min(y0, pos[i * 3 + 1]); y1 = Math.max(y1, pos[i * 3 + 1]); }
    const arm = Math.abs(body.joints.leftUpperArm[0]);
    for (const u of under) { const I = u.S.tris; for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) { const a = I[t + c] * 3, b = I[t + (c + 1) % 3] * 3; for (let s = 0; s <= 4; s++) { const q = [0, 1, 2].map((k) => u.v[a + k] + (u.v[b + k] - u.v[a + k]) * s / 4); if (q[1] > y0 - 0.004 && q[1] < y1 + 0.004 && Math.abs(q[0]) < arm * 2) pts.push([q[0], q[2]]); } } }
    for (const i of all) pts.push([pos[i * 3], pos[i * 3 + 2]]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cr(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const H = [...half(pts), ...half([...pts].reverse())], gap = Math.max(...under.map((u) => u.gap));
    for (const i of all) { const d = [D[i * 3], D[i * 3 + 2]], p = [pos[i * 3], pos[i * 3 + 2]]; let out = Infinity; for (let k = 0; k < H.length; k++) { const a = H[k], b = H[(k + 1) % H.length], n = [b[1] - a[1], a[0] - b[0]], l = hypot(n[0], n[1], 0), dn = (d[0] * n[0] + d[1] * n[1]) / l; if (dn > 1e-6) out = Math.min(out, ((a[0] - p[0]) * n[0] + (a[1] - p[1]) * n[1]) / l / dn + gap / dn); } if (out < Infinity) need[i] = Math.max(0, out); }
  }
  let cap = Float32Array.from(need); for (let q = 0; q < 3; q++) { const was = cap; cap = Float32Array.from(was); for (const i of all) for (const j of near[i]) cap[i] = Math.max(cap[i], was[j]); }
  const push = new Float32Array(need);
  const spread = () => { for (let q = 0; q < EVEN; q++) { const was = Float32Array.from(push); for (const i of all) { let s = 0; for (const j of beside[i]) s += was[j]; push[i] = Math.max(need[i], KEEP * s / (beside[i].length || 1)); } } };
  if (!belt) spread();
  const lay = () => { for (let i = 0; i < N; i++) { const k = place[i] * 3; for (let c = 0; c < 3; c++) pos[i * 3 + c] = P0[k + c] + D[k + c] * push[place[i]]; } };
  for (let round = 0; round < ROUNDS; round++) {
    lay(); if (belt) break;
    const O = makeSurface(pos, T, { cell: 0.03 }), short = new Map();
    for (const u of under) for (let i = 0; i < u.count; i++) {
      const p = [u.v[i * 3], u.v[i * 3 + 1], u.v[i * 3 + 2]], d = dirAt(p, [u.n[i * 3], u.n[i * 3 + 1], u.n[i * 3 + 2]]);
      const h = rayTriangle(O, p, d.map((x) => -x), 0.06), g = h ? null : rayTriangle(O, p, d, (u.gap + (u.hangs ? most0 : 0)) * 0.8); if (!h && !g) continue;
      const t = (h || g).tri * 3, f = faceOf(pos, T, t); if (Math.abs(f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) < 0.25) continue;
      const gap = Math.max(gapOf(u, T[t]), gapOf(u, T[t + 1]), gapOf(u, T[t + 2])); if (g && g.t >= gap * 0.8) continue;
      const by = h ? h.t + gap : gap - g.t; for (let c = 0; c < 3; c++) short.set(T[t + c], Math.max(short.get(T[t + c]) || 0, by));
    }
    if (!short.size) break;
    for (const [v, by] of short) need[v] = Math.max(need[v], Math.min(push[v] + by, Math.max(push[v], cap[v] + SLACK)));
    spread();
  }
  if (!belt) for (let q = 0; q < 10; q++) {
    const was = Float32Array.from(push), at = Float32Array.from(pos);
    for (const i of all) {
      if (was[i] < 0.004) continue; const b = beside[i]; let s = 0;
      for (const j of b) for (let c = 0; c < 3; c++) s += (at[j * 3 + c] - at[i * 3 + c]) * D[i * 3 + c];
      push[i] = Math.max(0, was[i] + Math.max(-0.004, Math.min(0.004, 0.5 * s / (b.length || 1))) * Math.min(1, was[i] / 0.02));
    }
    if (q > 6) for (const i of all) push[i] = Math.max(push[i], need[i] - 0.004);
    lay();
  }
  lay();
  let moved = 0, most = 0; for (const i of all) if (push[i] > 1e-5) { moved++; most = Math.max(most, push[i]); }
  // normals, from the winding, on the side they were
  const F = new Float32Array(N * 3); for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), w = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) F[v + k] += f[k]; }
  if (moved) parts.forEach((p, k) => { let side = 0; for (let i = 0; i < p.count; i++) { const f = place[start[k] + i] * 3; side += F[f] * p.normal[i * 3] + F[f + 1] * p.normal[i * 3 + 1] + F[f + 2] * p.normal[i * 3 + 2]; } side = side < 0 ? -1 : 1; for (let i = 0; i < p.count; i++) { const f = place[start[k] + i] * 3, n = unit([F[f], F[f + 1], F[f + 2]]); for (let c = 0; c < 3; c++) p.normal[i * 3 + c] = n[c] * side; } p.position.set(pos.subarray(start[k] * 3, (start[k] + p.count) * 3)); });
  return { moved, most };
}
