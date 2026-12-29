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
//
// And the other way round (W57; `sewn`): the garment that is moved is itself known only as a mesh, a sewn jacket over a
// top that keeps its recipe. Such cloth is not one even sheet: a lapel lies on the front it is folded from, a button is a
// solid of its own, trousers go round two legs. So places that lie on each other take one push between them (LYING), a
// small solid goes with the cloth beside it, below the hips the way out of trousers is out from the leg, and the
// garment's own normals are turned with the cloth, not made anew: its creases are its maker's.
import { makeSurface, nearest, rayTriangle } from '../fit/geom.js';
import { hypot } from '../math.js';
import { layerGap } from './clear.js';
// how far out from a place the mesh is looked for: below the hips further, where a skirt may flare wide of what is made
// over it (above, a longer look would find a sleeve from the side of the chest)
const REACH = 0.14, REACH_LOW = 0.6, ROUNDS = 8, EVEN = 60, KEEP = 0.985, CALM = 12, SLACK = 0.015, LYING = 0.012, DEEP = 0.75;
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const unit = (v) => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/**
 * Whether a mesh hangs between the legs, before and behind, part way down the thigh: a skirt, whoever made it, and not
 * trousers. Trousers can close before and behind there too, where their crotch hangs as low (sewn shorts on a petite
 * figure, 2026-12-28), so two things more are asked. A skirt goes round both thighs: from its front to its back it is at
 * least DEEP times as far as the legs' own lines are apart (skirts and dresses 0.97 and more, a crotch 0.51 and less,
 * measured on eight figures). And between those lines it has no cloth, from there down to its hem or the knee.
 */
export function hangsAsSkirt(body, g) {
  const a = body.joints.leftUpperLeg, b = body.joints.leftLowerLeg;
  if (!a || !b) return false;
  const surfaces = g.parts.map((q) => makeSurface(q.position, Int32Array.from(q.index), { cell: 0.03 }));
  const met = (from, way, far) => Math.min(...surfaces.map((s) => rayTriangle(s, from, way, far)?.t ?? Infinity));
  // a place on the left leg's own line, k of the way from the hip's joint to the knee
  const leg = (k) => [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * k), at = leg(0.45), p = [0, at[1], a[2]];
  const deep = met(p, [0, 0, 1], 0.8) + met(p, [0, 0, -1], 0.8);
  if (!(deep < Infinity) || deep < DEEP * 2 * Math.abs(at[0])) return false;
  let low = Infinity;
  for (const q of g.parts) for (let i = 1; i < q.position.length; i += 3) low = Math.min(low, q.position[i]);
  low = Math.max(low, b[1]);
  return [0, 0.4, 0.8].every((t) => {
    const from = leg((a[1] - (at[1] + (low - at[1]) * t)) / (a[1] - b[1]));
    return met(from, [from[0] > 0 ? -1 : 1, 0, 0], 2 * Math.abs(from[0])) === Infinity;
  });
}
function wayOut(body, legs = false, sewn = false) {
  const J = body.joints, arm = Math.abs(J.leftUpperArm[0]), hipY = J.hips[1], chestY = J.leftUpperArm[1], mid = new Map();
  const B = 0.02, lo = new Map(), hi = new Map();
  for (let i = 0; i < body.count; i++) { const x = body.pos[i * 3]; if (Math.abs(x) > arm * 0.9) continue; const b = Math.round(body.pos[i * 3 + 1] / B), z = body.pos[i * 3 + 2]; lo.set(b, Math.min(lo.get(b) ?? 9, z)); hi.set(b, Math.max(hi.get(b) ?? -9, z)); }
  for (const b of lo.keys()) mid.set(b, (lo.get(b) + hi.get(b)) / 2);
  const legY = legs && J.leftUpperLeg && J.leftLowerLeg && J.leftFoot ? J.leftUpperLeg[1] - 0.04 : -Infinity;
  const zAt = (y) => { const c = Math.min(chestY - 0.05, Math.max(hipY - 0.05, y)), b = Math.round(c / B); let s = 0, n = 0; for (let k = -4; k <= 4; k++) if (mid.has(b + k)) { s += mid.get(b + k); n++; } return n ? s / n : 0; };
  // p, its own outward normal (or null) → the way out there
  return (p, n) => {
    let level = unit([p[0], 0, p[2] - zAt(p[1])]);
    if (legs && p[1] < legY) { // out from the leg, for cloth that goes round each of them
      const s = p[0] * J.leftUpperLeg[0] > 0 ? 'left' : 'right', P = [J[s + 'UpperLeg'], J[s + 'LowerLeg'], J[s + 'Foot']], k = p[1] < P[1][1] ? 1 : 0;
      const t = Math.min(1, Math.max(0, (p[1] - P[k][1]) / ((P[k + 1][1] - P[k][1]) || 1))), q = unit([p[0] - P[k][0] - (P[k + 1][0] - P[k][0]) * t, 0, p[2] - P[k][2] - (P[k + 1][2] - P[k][2]) * t]), a = step(legY, legY - 0.05, p[1]);
      level = unit([0, 1, 2].map((c) => level[c] + (q[c] - level[c]) * a));
    }
    let d = level;
    if (n) { const w = Math.max(step(hipY, hipY - 0.1, p[1]), step(0.25, 0.65, n[0] * level[0] + n[2] * level[2]) * (sewn ? step(chestY + 0.02, chestY - 0.08, p[1]) : 1)); // (below the hips level, whichever way a fold faces; round the neck a level way out would run along the shoulder)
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
 * skirt, from the hips down. opts.sewn: the garment moved is itself known only as a mesh ({ legs: it goes round each leg });
 * inner[k].reach: how far out from the garment that one is looked for at most. → { moved (places), most (metres) }
 */
export function clearMesh(body, parts, inner, thickness, { belt = false, room = null, sewn = null } = {}) {
  const dirAt = wayOut(body, !!sewn?.legs, !!sewn), N = parts.reduce((s, p) => s + p.count, 0), start = [], tris = [];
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
  // of a garment known only as a mesh: the small solids, that go with the cloth they are on, and the places that lie on each other
  const rides = new Map(), touching = sewn ? lyingOn(pos, all, LYING) : null;
  if (sewn) for (const c of solids(all, near, rim)) for (const i of c) rides.set(i, c);
  if (rides.size) all.splice(0, all.length, ...all.filter((i) => !rides.has(i)));
  const beside = near.map((s, i) => { const b = rim.has(i) ? rim.get(i) : [...s]; return touching?.has(i) ? [...b, ...touching.get(i).filter((j) => !rides.has(j))] : b; });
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
    // (cloth that goes round each leg: what is on the other leg is not in its way)
    const S = makeSurface(v, I, { cell: 0.03 }), legY = body.joints.leftUpperLeg?.[1] ?? 0, side = (s) => { const L = []; for (let t = 0; t < nt; t += 3) { const x = v[I[t] * 3] + v[I[t + 1] * 3] + v[I[t + 2] * 3], y = v[I[t] * 3 + 1] + v[I[t + 1] * 3 + 1] + v[I[t + 2] * 3 + 1]; if (y > legY * 3 || x * s > 0) L.push(I[t], I[t + 1], I[t + 2]); } return makeSurface(v, Int32Array.from(L), { cell: 0.03 }); };
    const legs = sewn?.legs ? [side(1), side(-1)] : null;
    return { v, n, count: nv, S, on: (x) => (legs ? legs[x > 0 ? 0 : 1] : S), gap: layerGap(thickness, g.cloth ?? 0.5), reach: g.reach ?? Infinity, hangs: !!room && hangsAsSkirt(body, g) };
  });
  const legTop = body.joints.leftUpperLeg?.[1] ?? 0, need = new Float32Array(N), P0 = Float32Array.from(pos), hit = [0, 0, 0];
  const faceOf = (V, I, t) => { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, u = [0, 1, 2].map((k) => V[b + k] - V[a + k]), w = [0, 1, 2].map((k) => V[c + k] - V[a + k]); return unit([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]); };
  // places: the mesh's cloth outside a place, the way it goes out: the furthest within REACH
  const hipY = body.joints.hips[1], rooms = new Float32Array(N);
  let most0 = 0;
  if (under.some((u) => u.hangs)) for (const i of all) { rooms[i] = (room(parts[partOf[i]]) || 0) * step(hipY, hipY - 0.1, pos[i * 3 + 1]); most0 = Math.max(most0, rooms[i]); }
  const gapOf = (u, i) => u.gap + (u.hangs ? rooms[i] : 0);
  for (const u of under) for (const i of all) {
    const far = Math.min(u.reach, REACH + (REACH_LOW - REACH) * step(hipY, hipY - 0.1, pos[i * 3 + 1]));
    const d = [D[i * 3], D[i * 3 + 1], D[i * 3 + 2]], p = Q(i); let from = 0;
    // from outside in: the first cloth met that faces out
    const S = u.on(p[0]), h = rayTriangle(S, [0, 1, 2].map((c) => p[c] + d[c] * far), d.map((x) => -x), far + gapOf(u, i));
    if (h) { const f = faceOf(S.verts, S.tris, h.tri * 3); if (Math.abs(f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) > 0.25) from = far - h.t + gapOf(u, i); }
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
  if (touching) { const was = Float32Array.from(need); for (const i of all) for (const j of touching.get(i) || []) if (was[j] > need[i]) need[i] = was[j]; }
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
      const h = rayTriangle(O, p, d.map((x) => -x), Math.min(0.06, u.reach)), g = h ? null : rayTriangle(O, p, d, (u.gap + (u.hangs ? most0 : 0)) * 0.8); if (!h && !g) continue;
      const t = (h || g).tri * 3, f = faceOf(pos, T, t); if (sewn?.legs && p[1] < legTop && p[0] * (pos[T[t] * 3] + pos[T[t + 1] * 3] + pos[T[t + 2] * 3]) < 0) continue; if (Math.abs(f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) < 0.25) continue;
      const gap = Math.max(gapOf(u, T[t]), gapOf(u, T[t + 1]), gapOf(u, T[t + 2])); if (g && g.t >= gap * 0.8) continue;
      const by = h ? h.t + gap : gap - g.t; for (let c = 0; c < 3; c++) short.set(T[t + c], Math.max(short.get(T[t + c]) || 0, by));
    }
    if (!short.size) break;
    for (const [v, by] of short) need[v] = Math.max(need[v], Math.min(push[v] + by, Math.max(push[v], cap[v] + SLACK)));
    if (touching) { const was = Float32Array.from(need); for (const i of all) for (const j of touching.get(i) || []) if (was[j] > need[i]) need[i] = was[j]; }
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
  if (sewn) {
    // the solids, each as a whole with the cloth nearest its middle
    for (const c of new Set(rides.values())) {
      const m = [0, 1, 2].map((k) => c.reduce((s, i) => s + P0[i * 3 + k], 0) / c.length); let best = -1, bd = Infinity;
      for (const i of all) { const d = (P0[i * 3] - m[0]) ** 2 + (P0[i * 3 + 1] - m[1]) ** 2 + (P0[i * 3 + 2] - m[2]) ** 2; if (d < bd) { bd = d; best = i; } }
      if (best >= 0) for (const i of c) for (let k = 0; k < 3; k++) pos[i * 3 + k] = P0[i * 3 + k] + D[best * 3 + k] * push[best];
    }
    for (let i = 0; i < N; i++) if (rides.has(place[i])) for (let k = 0; k < 3; k++) pos[i * 3 + k] = pos[place[i] * 3 + k];
    if (moved) turnNormals(parts, start, place, T, P0, pos);
    return { moved, most };
  }
  // normals, from the winding, on the side they were
  const F = new Float32Array(N * 3); for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), w = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) F[v + k] += f[k]; }
  if (moved) parts.forEach((p, k) => { let side = 0; for (let i = 0; i < p.count; i++) { const f = place[start[k] + i] * 3; side += F[f] * p.normal[i * 3] + F[f + 1] * p.normal[i * 3 + 1] + F[f + 2] * p.normal[i * 3 + 2]; } side = side < 0 ? -1 : 1; for (let i = 0; i < p.count; i++) { const f = place[start[k] + i] * 3, n = unit([F[f], F[f + 1], F[f + 2]]); for (let c = 0; c < 3; c++) p.normal[i * 3 + c] = n[c] * side; } p.position.set(pos.subarray(start[k] * 3, (start[k] + p.count) * 3)); });
  return { moved, most };
}

/** The places of `all` within r of each other, whatever joins them: Map(place → [places]). A grid of r over them. */
function lyingOn(pos, all, r) {
  const cells = new Map(), key = (x, y, z) => `${x},${y},${z}`, at = (i, c) => Math.floor(pos[i * 3 + c] / r), out = new Map();
  for (const i of all) { const k = key(at(i, 0), at(i, 1), at(i, 2)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  for (const i of all) {
    const list = [];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const j of cells.get(key(at(i, 0) + x, at(i, 1) + y, at(i, 2) + z)) || []) {
      if (j !== i && (pos[i * 3] - pos[j * 3]) ** 2 + (pos[i * 3 + 1] - pos[j * 3 + 1]) ** 2 + (pos[i * 3 + 2] - pos[j * 3 + 2]) ** 2 <= r * r) list.push(j);
    }
    if (list.length) out.set(i, list);
  }
  return out;
}

/** The pieces of a mesh with no open edge that are small beside its largest: buttons, a bow's knot. → [[places]] */
function solids(all, near, rim) {
  const seen = new Set(), list = [];
  for (const i of all) {
    if (seen.has(i)) continue;
    const c = [i]; seen.add(i);
    for (let k = 0; k < c.length; k++) for (const j of near[c[k]]) if (!seen.has(j)) { seen.add(j); c.push(j); }
    list.push(c);
  }
  const most = Math.max(0, ...list.map((c) => c.length));
  return list.filter((c) => c.length < most * 0.25 && !c.some((i) => rim.has(i)));
}

/** The garment's own normals, turned as its cloth turned at each place, and its positions. */
function turnNormals(parts, start, place, T, was, pos) {
  const facing = (V) => {
    const F = new Float32Array(V.length);
    for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, u = [0, 1, 2].map((k) => V[b + k] - V[a + k]), w = [0, 1, 2].map((k) => V[c + k] - V[a + k]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) F[v + k] += f[k]; }
    return F;
  };
  const A = facing(was), B = facing(pos);
  parts.forEach((p, k) => {
    for (let i = 0; i < p.count; i++) {
      const f = place[start[k] + i] * 3;
      if (was[f] === pos[f] && was[f + 1] === pos[f + 1] && was[f + 2] === pos[f + 2] && A[f] === B[f] && A[f + 1] === B[f + 1] && A[f + 2] === B[f + 2]) continue;
      const a = unit([A[f], A[f + 1], A[f + 2]]), b = unit([B[f], B[f + 1], B[f + 2]]), c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      if (!(c > -0.9)) continue;
      const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n = [p.normal[i * 3], p.normal[i * 3 + 1], p.normal[i * 3 + 2]], h = (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / (1 + c);
      const q = unit([n[0] * c + v[1] * n[2] - v[2] * n[1] + v[0] * h, n[1] * c + v[2] * n[0] - v[0] * n[2] + v[1] * h, n[2] * c + v[0] * n[1] - v[1] * n[0] + v[2] * h]);
      for (let e = 0; e < 3; e++) p.normal[i * 3 + e] = q[e];
    }
    p.position.set(pos.subarray(start[k] * 3, (start[k] + p.count) * 3));
  });
}
