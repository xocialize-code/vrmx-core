// Two layers of clothes looked at from outside, as a scanner round the figure would see them: which cloth comes first.
// A check of layering, not a way to make it: it knows nothing of how either garment was built or cleared.
//
// Points are taken over the under garment's triangles, evenly by area (not its vertices, which a clearing step may have
// asked). From each, rays go out to a viewer straight off the cloth and at four slants. A ray the under garment itself
// blocks sees nothing of that point. Of the rest, one that meets the over garment on its way out is covered; one that
// does not, but finds the over garment behind the point, between it and the skin, has the under garment showing through.
// One that finds it on neither side (an open front, below a hem) is not counted.
import { nearest, rayTriangle } from './geom.js';
import { hypot } from '../math.js';

const unit = (v) => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * skin, under, over: surfaces (geom.js makeSurface) in one space. opts: points (about how many), reach (how far apart
 * the two cloths may be and still count, metres), slant (radians).
 * → { rays (that found the over garment on either side), through, share, depth (metres, the middle one of those that show through) }
 */
export function seenFromOutside(skin, under, over, { points = 3000, reach = 0.08, slant = 0.6 } = {}) {
  const V = under.verts, T = under.tris, OFF = 1e-4, at = (i) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]];
  let total = 0;
  const face = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = at(T[t]), b = at(T[t + 1]), c = at(T[t + 2]), n = cross(b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])), s = hypot(n[0], n[1], n[2]) / 2;
    face.push({ a, b, c, n, s }); total += s;
  }
  const out = { rays: 0, through: 0, share: 0, depth: 0 }, depths = [], each = total / points;
  let due = each / 2, k = 0;
  for (const f of face) {
    for (; f.s > 0 && due < f.s; due += each) {
      // (a low-discrepancy pair, so the same mesh gives the same points)
      k++;
      let u = (k * 0.7548776662466927) % 1, w = (k * 0.5698402909980532) % 1;
      if (u + w > 1) { u = 1 - u; w = 1 - w; }
      const p = [0, 1, 2].map((c) => f.a[c] + (f.b[c] - f.a[c]) * u + (f.c[c] - f.a[c]) * w);
      // the side away from the skin
      const h = nearest(skin, p, 0.3);
      if (!h) continue;
      const q = h.q;
      let n = unit(f.n);
      if (n[0] * (p[0] - q[0]) + n[1] * (p[1] - q[1]) + n[2] * (p[2] - q[2]) < 0) n = n.map((x) => -x);
      const e = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), g = cross(n, e), co = Math.cos(slant), si = Math.sin(slant);
      for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const d = x || y ? [0, 1, 2].map((c) => n[c] * co + (e[c] * x + g[c] * y) * si) : n;
        const o = [0, 1, 2].map((c) => p[c] + d[c] * OFF), back = d.map((v) => -v), i = [0, 1, 2].map((c) => p[c] - d[c] * OFF);
        if (rayTriangle(under, o, d, reach)) continue;
        if (rayTriangle(over, o, d, reach)) { out.rays++; continue; }
        const b = rayTriangle(over, i, back, reach);
        if (!b) continue;
        const s = rayTriangle(skin, i, back, reach);
        if (s && s.t < b.t) continue;
        out.rays++; out.through++; depths.push(b.t + OFF);
      }
    }
    due -= f.s;
  }
  if (depths.length) out.depth = depths.sort((a, b) => a - b)[depths.length >> 1];
  out.share = out.rays ? out.through / out.rays : 0;
  return out;
}
