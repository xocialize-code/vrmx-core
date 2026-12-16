// The solids held things are put together from: turned, cut from an outline, swept along a line, or lofted as a blade.
// Metres; a held thing's frame (./parts.js): +Z out of the fist, ±X the way its edge faces, ±Y through its thickness.
//
// A shape is { pos: [x, y, z, …], uv: [u, v, …], idx: [a, b, c, …] }, its triangles facing out; `faceted` gives it the
// normals it is drawn with, sharp where its faces meet at more than an angle.

import { hypot } from '../math.js';

// sin, cos and pow may differ in their last bit between JavaScript engines: points are put on a grid (an eighth of a
// thousandth of a millimetre, a power of two, so that no round number falls halfway between two steps) before anything is
// worked out from them, so a thing is the same bytes from V8 and from JavaScriptCore (../math.js hypot)
const GRID = 2 ** 23, snap = (x) => Math.round(x * GRID) / GRID + 0;

const shape = () => ({ pos: [], uv: [], idx: [] });
const point = (s, x, y, z, u = 0.5, v = 0.5) => { s.pos.push(x, y, z); s.uv.push(u, v); return s.pos.length / 3 - 1; };

/** Shapes as one. */
export function joined(...shapes) {
  const out = shape();
  for (const s of shapes.flat()) { const n = out.pos.length / 3; for (const v of s.pos) out.pos.push(v); for (const v of s.uv) out.uv.push(v); for (const i of s.idx) out.idx.push(i + n); }
  return out;
}

/** A shape with each point moved by fn([x, y, z]) → [x, y, z]; its triangles turned over where fn mirrors it. */
export function mapped(s, fn, { mirror = false } = {}) {
  const out = { pos: [], uv: s.uv.slice(), idx: s.idx.slice() };
  for (let i = 0; i < s.pos.length; i += 3) out.pos.push(...fn([s.pos[i], s.pos[i + 1], s.pos[i + 2]]));
  if (mirror) for (let t = 0; t < out.idx.length; t += 3) [out.idx[t + 1], out.idx[t + 2]] = [out.idx[t + 2], out.idx[t + 1]];
  return out;
}
export const moved = (s, [x, y, z]) => mapped(s, (p) => [p[0] + x, p[1] + y, p[2] + z]);
/** Turned about an axis through the origin ('x' | 'y' | 'z'), degrees. */
export function turned(s, axis, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
  return mapped(s, ([x, y, z]) => (axis === 'x' ? [x, c * y - n * z, n * y + c * z] : axis === 'y' ? [c * x + n * z, y, c * z - n * x] : [c * x - n * y, n * x + c * y, z]));
}
/** The other side's: mirrored across X = 0. */
export const otherSide = (s) => mapped(s, ([x, y, z]) => [-x, y, z], { mirror: true });

/**
 * Turned about Z. profile: [[r, z], …] from the near end to the far one, r 0 at an end closes it to a point.
 *   around: how many sides; wide, high: its section's stretch in X and Y; v: metres of length to one height of its paint (else
 *   its paint runs once from end to end)
 */
export function turnedSolid(profile, { around = 24, wide = 1, high = 1, v = null } = {}) {
  const s = shape(), whole = profile.reduce((t, [r, z], k) => (k ? t + hypot(r - profile[k - 1][0], z - profile[k - 1][1]) : 0), 0);
  let run = 0;
  const z0 = profile[0][1], rows = profile.map(([r, z], k) => {
    if (k) run += hypot(r - profile[k - 1][0], z - profile[k - 1][1]);
    const at = v ? (z - z0) / v : run / whole, row = [];
    for (let i = 0; i <= around; i++) { const a = (i / around) * 2 * Math.PI; row.push(point(s, r * wide * Math.cos(a), r * high * Math.sin(a), z, i / around, at)); }
    return row;
  });
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < around; i++) {
    const [a, b, c, d] = [rows[k][i], rows[k][i + 1], rows[k + 1][i], rows[k + 1][i + 1]];
    if (profile[k][0] > 0) s.idx.push(a, b, d);
    if (profile[k + 1][0] > 0) s.idx.push(a, d, c);
  }
  return s;
}

/** A ball, or a cut stone of few sides. */
export const ball = (r, { around = 24, rows = 12, long = 1 } = {}) => turnedSolid(Array.from({ length: rows + 1 }, (_, k) => { const a = (k / rows) * Math.PI; return [k === 0 || k === rows ? 0 : r * Math.sin(a), -r * long * Math.cos(a)]; }), { around });

const area2 = (o) => o.reduce((t, [x, z], i) => { const [p, q] = o[(i + 1) % o.length]; return t + x * q - p * z; }, 0);

/** A polygon's triangles (ears cut one at a time), its points counter-clockwise. → [[a, b, c], …] */
function ears(o) {
  const left = o.map((_, i) => i), out = [], turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  while (left.length > 3) {
    let cut = -1, best = -Infinity;
    for (let k = 0; k < left.length; k++) {
      const [i, j, l] = [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]], [a, b, c] = [o[i], o[j], o[l]], t = turn(a, b, c);
      if (t <= 0 || left.some((m) => m !== i && m !== j && m !== l && turn(a, b, o[m]) >= 0 && turn(b, c, o[m]) >= 0 && turn(c, a, o[m]) >= 0)) continue;
      const q = t / (hypot(b[0] - a[0], b[1] - a[1]) ** 2 + hypot(c[0] - b[0], c[1] - b[1]) ** 2 + hypot(a[0] - c[0], a[1] - c[1]) ** 2); // the best-shaped first
      if (q > best) { best = q; cut = k; }
    }
    if (cut < 0) throw new Error('the outline crosses itself');
    out.push([left[(cut + left.length - 1) % left.length], left[cut], left[(cut + 1) % left.length]]);
    left.splice(cut, 1);
  }
  return [...out, left];
}

/**
 * A plate cut from an outline in X and Z, `thick` through Y, its rim cut back by `bevel` on both faces.
 *   outline: [[x, z], …], either way round
 */
export function plate(outline, thick, bevel = 0) {
  const whole = outline.map((p) => p.map(snap)), o = area2(whole) < 0 ? whole.reverse() : whole, n = o.length, s = shape(), h = thick / 2;
  // how far it is across the plate from a point, the way the rim is cut back: a narrow part's rim is cut back less
  const across = (p, m, i) => {
    let best = Infinity;
    for (let k = 0; k < n; k++) {
      if (k === i || (k + 1) % n === i) continue;
      const a = o[k], b = o[(k + 1) % n], e = [b[0] - a[0], b[1] - a[1]], det = e[0] * m[1] - e[1] * m[0];
      if (Math.abs(det) < 1e-12) continue;
      const w = [a[0] - p[0], a[1] - p[1]], t = (e[0] * w[1] - e[1] * w[0]) / det, q = (m[0] * w[1] - m[1] * w[0]) / det;
      if (t > 1e-9 && q >= 0 && q <= 1) best = Math.min(best, t);
    }
    return best;
  };
  const inner = o.map((p, i) => {
    const a = o[(i + n - 1) % n], b = o[(i + 1) % n], u = [p[0] - a[0], p[1] - a[1]], w = [b[0] - p[0], b[1] - p[1]], lu = hypot(...u) || 1, lw = hypot(...w) || 1;
    const m = [-(u[1] / lu + w[1] / lw), u[0] / lu + w[0] / lw], l = hypot(...m) || 1, q = m.map((x) => x / l); // into the plate, further at a corner
    const d = Math.min(bevel * Math.min(2, 2 / l), 0.3 * across(p, q, i));
    return [p[0] + q[0] * d, p[1] + q[1] * d];
  });
  const box = [0, 1].map((c) => [Math.min(...o.map((p) => p[c])), Math.max(...o.map((p) => p[c]))]);
  const put = (p, y) => point(s, p[0], y, p[1], (p[0] - box[0][0]) / (box[0][1] - box[0][0] || 1), (p[1] - box[1][0]) / (box[1][1] - box[1][0] || 1));
  const edge = Math.max(h - bevel, h * 0.25), top = inner.map((p) => put(p, h)), bottom = inner.map((p) => put(p, -h)), up = o.map((p) => put(p, edge)), low = o.map((p) => put(p, -edge));
  for (const [a, b, c] of ears(inner)) { s.idx.push(top[a], top[c], top[b], bottom[a], bottom[b], bottom[c]); }
  const band = (A, B) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; s.idx.push(A[i], A[j], B[j], A[i], B[j], B[i]); } };
  band(top, up); band(up, low); band(low, bottom);
  return s;
}

/**
 * A round bar along a line. line: [[x, y, z], …]; radius: metres, or (0..1) → metres; `loop`: its ends meet.
 */
export function bar(line, radius, { around = 12, loop = false } = {}) {
  const s = shape(), n = line.length, r = typeof radius === 'function' ? radius : () => radius;
  const unit = (v) => { const l = hypot(...v) || 1; return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const along = line.map((_, i) => { const a = line[loop ? (i + n - 1) % n : Math.max(0, i - 1)], b = line[loop ? (i + 1) % n : Math.min(n - 1, i + 1)]; return unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); });
  let side = unit(cross(along[0], Math.abs(along[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const rows = line.map((p, i) => {
    const d = side[0] * along[i][0] + side[1] * along[i][1] + side[2] * along[i][2];
    side = unit(side.map((x, c) => x - d * along[i][c]));
    const other = cross(along[i], side), row = [];
    for (let k = 0; k <= around; k++) { const a = (k / around) * 2 * Math.PI, R = r(i / (n - 1)); row.push(point(s, ...p.map((x, c) => x + R * (Math.cos(a) * side[c] + Math.sin(a) * other[c])), k / around, i / (n - 1))); }
    return row;
  });
  const join = (A, B) => { for (let k = 0; k < around; k++) s.idx.push(A[k], A[k + 1], B[k + 1], A[k], B[k + 1], B[k]); };
  for (let i = 0; i + 1 < n; i++) join(rows[i], rows[i + 1]);
  if (loop) {
    // the last ring may have come round turned: joined to the first at the nearest side
    const at = (i) => s.pos.slice(i * 3, i * 3 + 3), far = (k) => hypot(...at(rows[0][k]).map((x, c) => x - at(rows[n - 1][0])[c])), k0 = [...Array(around).keys()].reduce((b, k) => (far(k) < far(b) ? k : b), 0);
    for (let k = 0; k < around; k++) { const [a, b, c, d] = [rows[n - 1][k], rows[n - 1][k + 1], rows[0][(k + k0) % around], rows[0][(k + 1 + k0) % around]]; s.idx.push(a, b, d, a, d, c); }
  } else for (const [row, i, flip] of [[rows[0], 0, true], [rows[n - 1], n - 1, false]]) { const m = point(s, ...line[i]); for (let k = 0; k < around; k++) s.idx.push(m, ...(flip ? [row[k + 1], row[k]] : [row[k], row[k + 1]])); }
  return s;
}
export const ring = (R, r, opts = {}) => bar(Array.from({ length: opts.steps || 32 }, (_, i) => { const a = (i / (opts.steps || 32)) * 2 * Math.PI; return [R * Math.cos(a), 0, R * Math.sin(a)]; }), r, { ...opts, loop: true });

/**
 * A blade: sections along its length, closed to a line or a point at its tip.
 *   sections: [{ z, edge, back, thick, ridge }]: how far the edge (−X) and the back (+X) stand from the middle line, how
 *   thick it is at its ridge, and where the ridge runs (−1 at the edge … 1 at the back); `flat`: how wide its back is,
 *   in shares of the thickness (0: a second edge)
 *   Its paint: u across from the edge to the back, the same on both faces; v along it.
 */
export function bladeSolid(sections, { flat = 0 } = {}) {
  const s = shape(), z0 = sections[0].z, length = sections[sections.length - 1].z - z0;
  const rows = sections.map(({ z, edge, back, thick, ridge = 0, shift = 0 }) => {
    const e = shift - edge, b = shift + back, m = e + ((ridge + 1) / 2) * (b - e), v = (z - z0) / length, h = thick / 2, f = h * flat;
    return [point(s, e, 0, z, 0, v), point(s, m, h, z, (ridge + 1) / 2, v), point(s, b, f, z, 1, v), point(s, b, -f, z, 1, v), point(s, m, -h, z, (ridge + 1) / 2, v)];
  });
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    if (i === 2 && !flat) continue;
    s.idx.push(rows[k][i], rows[k + 1][j], rows[k][j], rows[k][i], rows[k + 1][i], rows[k + 1][j]);
  }
  for (const [row, flip] of [[rows[0], false], [rows[rows.length - 1], true]]) for (const [a, b, c] of [[0, 1, 4], [1, 2, 3], [1, 3, 4]]) s.idx.push(row[a], ...(flip ? [row[c], row[b]] : [row[b], row[c]]));
  return s;
}

/** A shape as it is drawn: its points split where faces meet at more than `crease` degrees, with normals; slivers left out. */
export function faceted({ pos: given, uv: painted, idx: tris }, crease = 40) {
  const s = { pos: given.map(snap), uv: painted.map(snap), idx: tris };
  const key = (i) => [0, 1, 2].map((c) => Math.round(s.pos[i * 3 + c] * 1e6)).join(), cos = snap(Math.cos((crease * Math.PI) / 180));
  const faces = [], at = new Map();
  for (let t = 0; t < s.idx.length; t += 3) {
    const v = [s.idx[t], s.idx[t + 1], s.idx[t + 2]], [a, b, c] = v.map((i) => s.pos.slice(i * 3, i * 3 + 3));
    const u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = hypot(...n);
    if (l < 1e-12) continue;
    const f = { v, n: n.map((x) => x / l), area: l };
    faces.push(f);
    for (const i of v) { const k = key(i); if (!at.has(k)) at.set(k, []); at.get(k).push(f); }
  }
  const pos = [], nor = [], uv = [], idx = [], made = new Map();
  for (const f of faces) for (const i of f.v) {
    const n = [0, 0, 0];
    for (const g of at.get(key(i))) if (g.n[0] * f.n[0] + g.n[1] * f.n[1] + g.n[2] * f.n[2] >= cos) for (let c = 0; c < 3; c++) n[c] += g.n[c] * g.area;
    const l = hypot(...n) || 1, q = n.map((x) => x / l), k = `${i},${q.map((x) => Math.round(x * 1e3)).join()}`;
    if (!made.has(k)) { made.set(k, pos.length / 3); pos.push(...s.pos.slice(i * 3, i * 3 + 3)); nor.push(...q); uv.push(s.uv[i * 2], s.uv[i * 2 + 1]); }
    idx.push(made.get(k));
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
}
