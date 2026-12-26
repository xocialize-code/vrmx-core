// Hair under a hat (VRMXA §5.2): a hat is made for a bare head with a little room, and hair stands off the head by
// centimetres, so it came through every hat. What a hat covers is pressed down under it, in what is shown and in
// avatar.vrm only, from what the character wears; the hair piece itself is never changed.
//
// Everything is measured from the middle of the head, one direction at a time (a map of directions, 2.5° apart):
//   - the WALL is the first surface of the hat on the way out; hair ends `gap` short of it;
//   - beside the hat the hair is let out again along a slope from the rim, so it wells out from under it and nothing
//     is cut off: hair that hangs below the brim stays as it is;
//   - what is pressed keeps its order: of everything between the scalp and the outermost hair of a direction, each
//     point keeps its share of the way, so locks that lay over each other still do;
//   - well inside the hat the hair moves with the head, not with its spring bones, so no lock swings out through it;
//     where the hat sits close it lies on the scalp as well.
// Only what closes over the head is a hat (the directions round its top are covered): hair lies over a headband, round
// horns and through a tiara as it should.
//
// The bake (edit/bake.js) and the live view (edit/three/live.js) press by the same maps, in the model's bind space.

import { readAccessor } from '../glb.js';
import { multiply, parents, localMatrix } from '../math.js';
import { TriangleIndex } from '../measure/meshIndex.js';

/**
 * step: degrees between directions; gap: metres of air under the hat; reach: how far out a hat is looked for; closed:
 * the share of the directions round the top (50° up and more) that a hat covers; low: how far below the middle of the
 * head its wall counts (the sine), so the back of a hooded top is no hat; slope: how far out the hair comes again per
 * metre along it from the rim; close: how near the scalp a wall lies that the hair is laid down under; held: degrees in from the
 * rim where the head holds the hair whole; lie: how far off the scalp it lies there.
 */
export const HATS = Object.freeze({ step: 2.5, gap: 0.004, reach: 0.8, closed: 0.85, low: -0.5, slope: 0.8, close: 0.035, held: 5, lie: 0.003 });

/** What belongs to the skin the hair lies on, by its material's name. */
export const HEAD_SKIN = /(^|_)(Face|Body)_\d+_SKIN/i;

const RAD = Math.PI / 180, NEVER = 1e9;
const smooth = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

// ---- a map of directions ----------------------------------------------------------------------------------------

const grids = new Map();
function directions(step) {
  if (grids.has(step)) return grids.get(step);
  const rows = Math.round(180 / step) + 1, cols = Math.round(360 / step), dir = new Float64Array(rows * cols * 3);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = (r * step - 90) * RAD, b = c * step * RAD, i = (r * cols + c) * 3;
    dir[i] = Math.cos(a) * Math.sin(b); dir[i + 1] = Math.sin(a); dir[i + 2] = Math.cos(a) * Math.cos(b);
  }
  // the four directions round one, and their shares: a map is read between its points
  const spot = (x, y, z, out) => {
    const lat = Math.asin(Math.max(-1, Math.min(1, y))) / RAD + 90, lon = (Math.atan2(x, z) / RAD + 360) % 360;
    const r = Math.min(rows - 2, Math.floor(lat / step)), c = Math.floor(lon / step) % cols, d = (c + 1) % cols, fr = lat / step - r, fc = lon / step - Math.floor(lon / step);
    out[0] = r * cols + c; out[1] = r * cols + d; out[2] = (r + 1) * cols + c; out[3] = (r + 1) * cols + d;
    out[4] = (1 - fr) * (1 - fc); out[5] = (1 - fr) * fc; out[6] = fr * (1 - fc); out[7] = fr * fc;
  };
  const beside = (i, k) => { const r = Math.floor(i / cols), c = i % cols; return k === 0 ? (r ? i - cols : i) : k === 1 ? (r < rows - 1 ? i + cols : i) : r * cols + (k === 2 ? (c + 1) % cols : (c + cols - 1) % cols); };
  const g = { rows, cols, n: rows * cols, dir, spot, beside };
  grids.set(step, g);
  return g;
}
const read = (map, s) => map[s[0]] * s[4] + map[s[1]] * s[5] + map[s[2]] * s[6] + map[s[3]] * s[7];

/** How far out the skin is in each direction, from the middle of the head. skin: { verts, tris } */
export function scalpMap(centre, skin, opts = {}) {
  const D = directions({ ...HATS, ...opts }.step), index = new TriangleIndex(skin.verts, skin.tris), out = new Float64Array(D.n), far = 0.2, [x, y, z] = centre;
  // (from outside in, so nothing in the mouth or behind the eyes counts)
  for (let i = 0; i < D.n; i++) {
    const a = D.dir[i * 3], b = D.dir[i * 3 + 1], c = D.dir[i * 3 + 2], h = index.ray(x + a * far, y + b * far, z + c * far, -a, -b, -c, 0, far);
    out[i] = h ? far - h.t : 0.09;
  }
  return out;
}

/**
 * What one worn thing does to the hair: how far out hair may be in each direction, and how much of it the head holds.
 * thing: { verts, tris }, in the space of `centre`; scalp: scalpMap's. → { most, held }, or null when it is no hat
 */
export function hatMap(centre, { verts, tris }, scalp, opts = {}) {
  const o = { ...HATS, ...opts }, D = directions(o.step), { dir } = D, [x, y, z] = centre;
  let high = false;
  for (let i = 1; i < verts.length && !high; i += 3) high = verts[i] > y + 0.08;
  if (!high) return null;
  const index = new TriangleIndex(verts, tris), wall = new Float64Array(D.n).fill(NEVER), lowest = Math.sin(50 * RAD);
  let top = 0, hit = 0;
  for (let i = D.n - 1; i >= 0 && dir[i * 3 + 1] >= o.low; i--) { // from the top down
    const w = Math.hypot(dir[i * 3], dir[i * 3 + 2]), above = dir[i * 3 + 1] > lowest;
    if (!above && hit < o.closed * top) return null;
    const h = index.ray(x, y, z, dir[i * 3], dir[i * 3 + 1], dir[i * 3 + 2], 0.02, o.reach);
    if (h) wall[i] = h.t;
    if (above) { top += w; if (h) hit += w; }
  }
  // the rim, seen from the middle of the head: where the next direction is free, or its wall much further out
  const rim = [], edge = [];
  for (let i = 0; i < D.n; i++) {
    if (wall[i] === NEVER) continue;
    let r = false, e = false;
    for (let k = 0; k < 4; k++) { const j = D.beside(i, k); if (wall[j] > wall[i] + 0.004) r = true; if (wall[j] === NEVER) e = true; }
    if (r) rim.push(i);
    if (e) edge.push(i);
  }
  // the nearest first: what a rim's point lets out is never less than its own wall, so once that is further out than what
  // was found the rest can't count (a wide brim has thousands of points)
  rim.sort((p, q) => wall[p] - wall[q] || p - q);
  const n = rim.length, near = new Float64Array(n * 3), first = new Float64Array(n);
  rim.forEach((j, k) => { near.set(dir.subarray(j * 3, j * 3 + 3), k * 3); first[k] = wall[j] - o.gap; });
  const reachOf = Math.min(1, 1 / o.slope), cosFar = Math.max(0, Math.sqrt(1 - reachOf * reachOf)); // further round than this the slope has let the hair out whole
  const lets = (i, m) => { // how far out hair may be in a direction, m its own wall
    const a = dir[i * 3], b = dir[i * 3 + 1], c = dir[i * 3 + 2];
    for (let k = 0; k < n && first[k] < m; k++) {
      const cos = a * near[k * 3] + b * near[k * 3 + 1] + c * near[k * 3 + 2];
      if (cos <= cosFar) continue;
      const v = first[k] / Math.max(0.02, 1 - o.slope * Math.sqrt(Math.max(0, 1 - cos * cos)));
      if (v < m) m = v;
    }
    return m;
  };
  const most = new Float64Array(D.n), held = new Float64Array(D.n), cosNear = Math.cos(o.held * RAD), between = [];
  for (let i = 0; i < D.n; i++) {
    if (wall[i] === NEVER) { // nothing there: every second row and column is worked out, but all beside the hat
      const r = Math.floor(i / D.cols), q = i % D.cols;
      if (r % 2 === 0 && q % 2 === 0) most[i] = lets(i, NEVER);
      else { let beside = false; for (let k = 0; k < 4 && !beside; k++) { const j = D.beside(i, k); beside = wall[j] !== NEVER || wall[D.beside(j, k)] !== NEVER; } if (beside) most[i] = lets(i, NEVER); else between.push(i); }
      continue;
    }
    const a = dir[i * 3], b = dir[i * 3 + 1], c = dir[i * 3 + 2];
    let m = lets(i, wall[i] - o.gap), best = -1;
    for (let k = 0; k < edge.length && best < 0.99999; k++) { const j = edge[k] * 3, cos = a * dir[j] + b * dir[j + 1] + c * dir[j + 2]; if (cos > best) best = cos; }
    held[i] = best <= cosNear ? 1 : smooth(Math.acos(Math.min(1, best)) / RAD / o.held);
    if (wall[i] - scalp[i] < o.close) m += (Math.min(m, scalp[i] + o.lie) - m) * held[i];
    most[i] = m;
  }
  for (const i of between) { // the rest lie between two or four of those
    const r = Math.floor(i / D.cols), q = i % D.cols, up = r % 2 ? r + 1 : r, down = r % 2 ? r - 1 : r, right = q % 2 ? (q + 1) % D.cols : q, left = q % 2 ? q - 1 : q;
    const four = [most[down * D.cols + left], most[down * D.cols + right], most[up * D.cols + left], most[up * D.cols + right]];
    most[i] = Math.max(...four) === NEVER ? Math.min(...four) : (four[0] + four[1] + four[2] + four[3]) / 4;
  }
  return { most, held };
}

/** Several hats at once: the nearest wall counts. maps: hatMap's, nulls among them. → { most, held } | null */
export function joinHats(maps) {
  const list = maps.filter(Boolean);
  if (list.length < 2) return list[0] || null;
  const most = Float64Array.from(list[0].most), held = Float64Array.from(list[0].held);
  for (const m of list.slice(1)) for (let i = 0; i < most.length; i++) { most[i] = Math.min(most[i], m.most[i]); held[i] = Math.max(held[i], m.held[i]); }
  return { most, held };
}

/**
 * Press hair under a hat. parts: [{ pos, normals (or null) }], arrays of one space with `centre`; hat: hatMap's or
 * joinHats'; scalp: scalpMap's. → for each part { pos, normals, held (per point: the head's share of it), moved }, or
 * null where nothing of it changes; the arrays given stay as they are
 */
export function pressPoints(centre, parts, hat, scalp, opts = {}) {
  const D = directions({ ...HATS, ...opts }.step), s = new Float64Array(8), out = new Float64Array(D.n), [cx, cy, cz] = centre;
  for (const { pos } of parts) for (let v = 0; v < pos.length; v += 3) {
    const x = pos[v] - cx, y = pos[v + 1] - cy, z = pos[v + 2] - cz, len = Math.sqrt(x * x + y * y + z * z);
    if (len < 0.02) continue;
    D.spot(x / len, y / len, z / len, s);
    for (let k = 0; k < 4; k++) if (len > out[s[k]]) out[s[k]] = len;
  }
  // the outermost hair of a direction, its neighbours' with it, where a hat is near
  const wide = Float64Array.from(out);
  for (let r = 0; r < D.rows; r++) for (let q = 0; q < D.cols; q++) {
    const i = r * D.cols + q; if (hat.most[i] === NEVER) continue;
    for (let dr = -2; dr <= 2; dr++) { const rr = r + dr; if (rr < 0 || rr >= D.rows) continue; for (let dq = -2; dq <= 2; dq++) { const w = out[rr * D.cols + (q + dq + D.cols) % D.cols]; if (w > wide[i]) wide[i] = w; } }
  }
  return parts.map(({ pos, normals }) => {
    const np = Float32Array.from(pos), nn = normals ? Float32Array.from(normals) : null, held = new Float32Array(pos.length / 3);
    let moved = 0;
    for (let v = 0; v < held.length; v++) {
      const x = pos[v * 3] - cx, y = pos[v * 3 + 1] - cy, z = pos[v * 3 + 2] - cz, len = Math.sqrt(x * x + y * y + z * z);
      if (len < 0.02) continue;
      const a = x / len, b = y / len, c = z / len;
      D.spot(a, b, c, s);
      held[v] = read(hat.held, s);
      const L = read(hat.most, s), H = read(wide, s);
      if (!(L < H)) continue;
      const base = Math.min(read(scalp, s), L - 0.001);
      if (len <= base) continue;
      const share = (L - base) / Math.max(1e-6, H - base), to = base + (len - base) * share;
      if (len - to < 1e-5) continue;
      moved++;
      np[v * 3] = cx + a * to; np[v * 3 + 1] = cy + b * to; np[v * 3 + 2] = cz + c * to;
      if (nn) { // flatter along the way out, narrower across it: the normal goes by the inverse of both
        const nx = nn[v * 3], ny = nn[v * 3 + 1], nz = nn[v * 3 + 2], along = nx * a + ny * b + nz * c, across = len / to, out1 = along / Math.max(0.15, share);
        const mx = (nx - along * a) * across + out1 * a, my = (ny - along * b) * across + out1 * b, mz = (nz - along * c) * across + out1 * c, l = Math.hypot(mx, my, mz) || 1;
        nn[v * 3] = mx / l; nn[v * 3 + 1] = my / l; nn[v * 3 + 2] = mz / l;
      }
    }
    return moved || held.some((h) => h > 0) ? { pos: np, normals: nn, held, moved } : null;
  });
}

/**
 * The head's share of each point given to the head's joint: `held` of its weight, taken from the others evenly.
 * joints, weights (0–1): 4 per point; head: the head's place in the skin's joints. → { joints, weights } anew
 */
export function holdWeights(joints, weights, held, head) {
  const J = Uint16Array.from(joints), W = Float32Array.from(weights);
  for (let v = 0; v < held.length; v++) {
    const h = held[v]; if (!(h > 0)) continue;
    let at = -1, least = 0, sum = 0;
    for (let k = 0; k < 4; k++) { if (J[v * 4 + k] === head && W[v * 4 + k] > 0) at = k; if (W[v * 4 + k] < W[v * 4 + least]) least = k; }
    if (at < 0) { at = least; J[v * 4 + at] = head; W[v * 4 + at] = 0; }
    for (let k = 0; k < 4; k++) sum += W[v * 4 + k];
    for (let k = 0; k < 4; k++) W[v * 4 + k] = (sum > 0 ? W[v * 4 + k] / sum : 0) * (1 - h);
    W[v * 4 + at] += h;
    if (!(sum > 0)) W[v * 4 + at] = 1;
  }
  for (let i = 0; i < W.length; i++) if (!(W[i] > 0)) J[i] = 0; // (glTF: a joint without weight is 0)
  return { joints: J, weights: W };
}

// ---- a model's points at rest ----------------------------------------------------------------------------------------

/** The world matrix of every node of a file, at rest. */
export function restMatrices(json) {
  const nodes = json.nodes || [], par = parents(nodes), W = new Array(nodes.length);
  const get = (i, depth = 0) => (W[i] ||= par.get(i) != null && depth < 256 ? multiply(get(par.get(i), depth + 1), localMatrix(nodes[i])) : localMatrix(nodes[i]));
  nodes.forEach((_, i) => get(i));
  return W;
}
const still = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-5);

/**
 * How a primitive's points come from where the file keeps them to where it shows them at rest: a function of the point's
 * number → its matrix, or null when they are kept where they are shown (as every skin bound at rest is)
 */
export function restOf(json, bin, n, p, W) {
  const node = json.nodes[n];
  if (node.skin == null || p.attributes.JOINTS_0 == null) return still(W[n]) ? null : () => W[n];
  const skin = json.skins[node.skin], ibm = skin.inverseBindMatrices != null ? readAccessor(json, bin, skin.inverseBindMatrices) : null;
  const K = skin.joints.map((j, k) => (ibm ? multiply(W[j], Array.from(ibm.slice(k * 16, k * 16 + 16))) : W[j]));
  if (K.every(still)) return null;
  const { joints: J, weights: Wt } = skinOf(json, bin, p), M = new Float64Array(16);
  return (v) => {
    M.fill(0);
    let sum = 0;
    for (let k = 0; k < 4; k++) { const w = Wt[v * 4 + k]; if (w > 1e-6) { sum += w; const m = K[J[v * 4 + k]]; for (let i = 0; i < 16; i++) M[i] += w * m[i]; } }
    if (sum < 1e-6) return W[n];
    for (let i = 0; i < 16; i++) M[i] /= sum;
    return M;
  };
}

/** A primitive's joints and its weights as 0–1. */
export function skinOf(json, bin, p) {
  const joints = readAccessor(json, bin, p.attributes.JOINTS_0), raw = readAccessor(json, bin, p.attributes.WEIGHTS_0), ct = json.accessors[p.attributes.WEIGHTS_0].componentType, norm = ct === 5121 ? 255 : ct === 5123 ? 65535 : 1;
  return { joints, weights: norm === 1 ? raw : Float32Array.from(raw, (w) => w / norm) };
}

/** Points taken by `of` (restOf) to where they are shown: the array itself without one. */
export function shownAt(pos, of) {
  if (!of) return pos;
  const out = new Float32Array(pos.length);
  for (let v = 0; v * 3 < pos.length; v++) { const m = of(v), x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; for (let k = 0; k < 3; k++) out[v * 3 + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]; }
  return out;
}
/** Normals to the shown space, by the inverse of the matrix's transpose. */
export function shownNormals(nor, of) {
  if (!of || !nor) return nor;
  const out = new Float32Array(nor.length);
  for (let v = 0; v * 3 < nor.length; v++) {
    const m = of(v), n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]], c = cofactors(m), r = [0, 1, 2].map((k) => c[k] * n[0] + c[3 + k] * n[1] + c[6 + k] * n[2]), l = Math.hypot(...r) || 1;
    for (let k = 0; k < 3; k++) out[v * 3 + k] = r[k] / l;
  }
  return out;
}
/** Points and normals from the shown space back to where the file keeps them. */
export function keptAt(pos, of) {
  if (!of) return pos;
  const out = new Float32Array(pos.length);
  for (let v = 0; v * 3 < pos.length; v++) {
    const m = of(v), c = cofactors(m), det = m[0] * c[0] + m[1] * c[1] + m[2] * c[2] || 1e-12, d = [pos[v * 3] - m[12], pos[v * 3 + 1] - m[13], pos[v * 3 + 2] - m[14]];
    for (let k = 0; k < 3; k++) out[v * 3 + k] = (c[k * 3] * d[0] + c[k * 3 + 1] * d[1] + c[k * 3 + 2] * d[2]) / det;
  }
  return out;
}
export function keptNormals(nor, of) {
  if (!of || !nor) return nor;
  const out = new Float32Array(nor.length);
  for (let v = 0; v * 3 < nor.length; v++) {
    const m = of(v), r = [0, 1, 2].map((k) => m[k * 4] * nor[v * 3] + m[k * 4 + 1] * nor[v * 3 + 1] + m[k * 4 + 2] * nor[v * 3 + 2]), l = Math.hypot(...r) || 1;
    for (let k = 0; k < 3; k++) out[v * 3 + k] = r[k] / l;
  }
  return out;
}
// the cofactors of a matrix's turn and size, column by column
const cofactors = (m) => [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8], m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9], m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]];

// ---- a file being written -----------------------------------------------------------------------------------------------

/**
 * Press the hair of a model that is being baked, in its bind space (before its body is). json and bin are changed in place.
 * hair: the materials of the hair; items: [{ id, materials, pressHair (false: hair is left as it is under this one) }];
 * centre: the middle of the head (edit/face.js faceLandmarks' head.c); append(bin, bytes, target) → { view, bin }.
 * → { bin, report: { by (the hats' ids), points, moved } | null when there is no hat over hair, materials: those of the hair changed }
 */
export function pressHair(json, bin, { hair, items, centre, append, ...opts }) {
  const owner = new Map(), hairs = new Set(hair), worn = new Map(), parts = [], skin = { verts: [], tris: [] }, seen = new Map();
  for (const it of items) if (it.pressHair !== false) for (const m of it.materials || []) if (!hairs.has(m)) owner.set(m, it);
  const nothing = { bin, report: null, materials: [] };
  if (!owner.size || !hairs.size || !centre) return nothing;
  const W = restMatrices(json);
  const add = (to, n, p) => {
    if (p.indices == null) return;
    const first = to.verts.length / 3;
    for (const v of shownAt(readAccessor(json, bin, p.attributes.POSITION), restOf(json, bin, n, p, W))) to.verts.push(v);
    for (const i of readAccessor(json, bin, p.indices)) to.tris.push(first + i);
  };
  json.nodes.forEach((node, n) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives) {
      const it = owner.get(p.material);
      if (hairs.has(p.material)) { const k = `${n}/${p.attributes.POSITION}`; if (seen.has(k)) seen.get(k).prims.push(p); else { const part = { n, p, prims: [p] }; seen.set(k, part); parts.push(part); } }
      else if (it) { if (!worn.has(it)) worn.set(it, { verts: [], tris: [] }); add(worn.get(it), n, p); }
    }
  });
  if (!parts.length || ![...worn.values()].some(({ verts }) => verts.some((v, i) => i % 3 === 1 && v > centre[1] + 0.08))) return nothing;
  json.nodes.forEach((node, n) => { if (node.mesh != null) for (const p of json.meshes[node.mesh].primitives) if (HEAD_SKIN.test(json.materials?.[p.material]?.name || '')) add(skin, n, p); });
  if (!skin.tris.length) return nothing;
  const scalp = scalpMap(centre, skin, opts), by = [], maps = [];
  for (const [it, shape] of worn) { const m = hatMap(centre, shape, scalp, opts); if (m) { maps.push(m); by.push(it.id); } }
  if (!maps.length) return nothing;
  for (const P of parts) {
    P.of = restOf(json, bin, P.n, P.p, W);
    P.pos = shownAt(readAccessor(json, bin, P.p.attributes.POSITION), P.of);
    P.normals = P.p.attributes.NORMAL != null ? shownNormals(readAccessor(json, bin, P.p.attributes.NORMAL), P.of) : null;
  }
  const done = pressPoints(centre, parts, joinHats(maps), scalp, opts), report = { by, points: 0, moved: 0 }, changed = new Set(), head = json.extensions?.VRMC_vrm?.humanoid?.humanBones?.head?.node;
  const users = (a) => json.meshes.reduce((n, m) => n + m.primitives.filter((p) => Object.values(p.attributes).includes(a)).length, 0);
  // an attribute's new values: where the old ones were when nothing else reads those and they are kept alike, else after them
  const put = (P, name, data, componentType, type) => {
    const at = P.p.attributes[name], old = json.accessors[at], view = json.bufferViews[old.bufferView], bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const ends = {};
    if (name === 'POSITION') { ends.min = [NEVER, NEVER, NEVER]; ends.max = [-NEVER, -NEVER, -NEVER]; for (let i = 0; i < data.length; i++) { const k = i % 3; if (data[i] < ends.min[k]) ends.min[k] = data[i]; if (data[i] > ends.max[k]) ends.max[k] = data[i]; } }
    const alike = view && !old.sparse && !old.normalized && old.componentType === componentType && old.type === type && (!view.byteStride || view.byteStride * old.count === bytes.length);
    if (alike && users(at) === P.prims.length) { bin.set(bytes, (view.byteOffset || 0) + (old.byteOffset || 0)); Object.assign(old, ends); return; }
    const r = append(bin, bytes, 34962);
    bin = r.bin;
    json.accessors.push({ bufferView: r.view, componentType, count: old.count, type, ...ends });
    for (const p of P.prims) p.attributes[name] = json.accessors.length - 1;
  };
  parts.forEach((P, i) => {
    report.points += P.pos.length / 3;
    const r = done[i]; if (!r) return;
    report.moved += r.moved;
    for (const p of P.prims) changed.add(p.material);
    const at = json.nodes[P.n].skin != null ? json.skins[json.nodes[P.n].skin].joints.indexOf(head) : -1;
    if (at >= 0 && P.p.attributes.JOINTS_0 != null) {
      const s = skinOf(json, bin, P.p), w = holdWeights(s.joints, s.weights, r.held, at);
      put(P, 'JOINTS_0', w.joints, 5123, 'VEC4'); put(P, 'WEIGHTS_0', w.weights, 5126, 'VEC4');
    }
    if (!r.moved) return;
    put(P, 'POSITION', Float32Array.from(keptAt(r.pos, P.of)), 5126, 'VEC3');
    if (r.normals) put(P, 'NORMAL', Float32Array.from(keptNormals(r.normals, P.of)), 5126, 'VEC3');
  });
  return changed.size ? { bin, report, materials: [...changed] } : nothing;
}
