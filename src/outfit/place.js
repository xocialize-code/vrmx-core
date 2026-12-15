// A placement kept in an outfit recipe (VRMX-W W48, FITTING.md §5.8): the changes a person made with the Avatar
// Editor's Place (move, turn, size, and a lattice that bends the garment), kept as `recipe.place` beside its values
// and made again each time the garment is built, on any body. Changing the item's model instead left a recipe that
// no longer built it, so the garment was Spec-fit from then on (the Pleated skirt moved up 1 cm: "its model is not
// what its recipe builds on Spec"); kept here, it is built again on every body, the placed garment cleared over what
// is under it and what is over it cleared over the placed garment.
//
// The list is ordered: each change acts on the garment as the change before left it, on the body it is built on (a
// move in metres; a turn and a size about the middle of its box; a lattice's points spread over its box). A pair (the
// socks, footwear and gloves families, and a band on both arms or both legs) is changed half by half, each half about
// its own middle and the right half mirrored, so moving the left shoe out moves the right one out too. Which garments
// are pairs is the family's and style's (isPlacedPair), never read from weights, so it is the same on every body.
//
// The arithmetic is + − × ÷ and square roots only (the turn's sines by ../measure/meshIndex.js sinCosDeg, the
// lattice's powers by repeated products, lengths by ../math.js hypot), so the bytes built are the same in every
// JavaScript engine: Math.sin and ** are left to each engine to approximate.

import { sinCosDeg } from '../measure/meshIndex.js';
import { hypot } from '../math.js';
import { nearest, makeSurface, rayTriangle, weldGroups, groupNeighbours, boundaryGroups } from '../fit/geom.js';

/** At most this many changes in one recipe's list (W48a). */
export const PLACE_MOST = 32;
/** The families changed half by half by default (W48a). */
export const PAIR_FAMILIES = Object.freeze(['socks', 'footwear', 'gloves']);
/** The styles of other families that are: bands on the arms or the legs (wristbands, arm covers, garters), not the waist's. */
export const PAIR_STYLES = Object.freeze(['wrap/arm', 'wrap/leg']);
/** Whether a recipe's garment is changed half by half by default. One worn on one side only is changed as one thing. */
export const isPlacedPair = (r) => (PAIR_FAMILIES.includes(r?.family) || PAIR_STYLES.includes(`${r?.family}/${r?.style}`)) && (r?.values?.side ?? 'both') === 'both';
/** Rigid pieces, pinned to one bone (./families.js): a change moves them whole, and the skin bends them as little as it can. */
const RIGID_FAMILIES = Object.freeze(['headwear', 'eyewear', 'tail']);
/** The limits a change is kept to: a move ±0.5 m, a size 0.5 to 2, a lattice offset ±0.2 m, a grid 2 to 6 points a side. */
export const PLACE_LIMITS = Object.freeze({ move: 0.5, sizeMin: 0.5, sizeMax: 2, offset: 0.2, gridMin: 2, gridMax: 6 });

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const round = (v, k) => Math.round(v * k) / k;

/**
 * One change as the build reads it: { move, turn, size, eachSide? } or { shape: { grid, offsets }, eachSide? }, its
 * numbers kept to the limits (a move to the hundredth of a millimetre, a turn to the thousandth of a degree, as the
 * Avatar Editor keeps them). → the change, or null when it is not one.
 */
export function cleanChange(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const side = typeof c.eachSide === 'boolean' ? { eachSide: c.eachSide } : {};
  if (c.shape) {
    const g = c.shape.grid;
    if (!Array.isArray(g) || g.length !== 3 || !g.every((n) => Number.isInteger(n) && n >= PLACE_LIMITS.gridMin && n <= PLACE_LIMITS.gridMax)) return null;
    const count = g[0] * g[1] * g[2] * 3;
    const o = c.shape.offsets;
    if (!Array.isArray(o) || o.length !== count || !o.every(finite)) return null;
    return { shape: { grid: [...g], offsets: o.map((v) => Math.max(-PLACE_LIMITS.offset, Math.min(PLACE_LIMITS.offset, v))) }, ...side };
  }
  const three = (a, d) => (Array.isArray(a) && a.length === 3 && a.every(finite) ? a : d);
  const size = finite(c.size) && c.size > 0 ? Math.min(PLACE_LIMITS.sizeMax, Math.max(PLACE_LIMITS.sizeMin, c.size)) : 1;
  return {
    move: three(c.move, [0, 0, 0]).map((v) => round(Math.min(PLACE_LIMITS.move, Math.max(-PLACE_LIMITS.move, v)), 1e5)),
    turn: three(c.turn, [0, 0, 0]).map((v) => round(((v % 360) + 540) % 360 - 180, 1e3)),
    size: Number(size.toPrecision(6)),
    ...side,
  };
}

/** Whether a change moves anything. */
export function changeMoves(c) {
  if (!c) return false;
  if (c.shape) return c.shape.offsets.some((v) => v !== 0);
  return c.move.some((v) => v !== 0) || c.turn.some((v) => v !== 0) || c.size !== 1;
}

/** A recipe's list as the build reads it: its changes cleaned, the ones that move nothing left out. → [change] */
export function placeList(recipe) {
  const list = Array.isArray(recipe?.place) ? recipe.place.slice(0, PLACE_MOST) : [];
  return list.map(cleanChange).filter(changeMoves);
}

/**
 * A change added to a list, as the Avatar Editor's Place adds one (W48a): a plain move, turn or size right after
 * another of the same eachSide folds into it when both only move (a move after a move is one move, exactly), so the
 * gizmo's nudges do not use the list up; anything else is added at the end. Past PLACE_MOST changes it throws.
 * → the new list
 */
export function addChange(list, change) {
  const c = cleanChange(change);
  if (!c) throw new Error('not a change: { move, turn, size } or { shape: { grid, offsets } }');
  const out = Array.isArray(list) ? list.map((x) => structuredClone(x)) : [];
  const last = out.length ? cleanChange(out[out.length - 1]) : null;
  const onlyMoves = (x) => x && !x.shape && x.turn.every((v) => v === 0) && x.size === 1;
  if (onlyMoves(c) && onlyMoves(last) && (last.eachSide ?? null) === (c.eachSide ?? null)) {
    out[out.length - 1] = cleanChange({ ...last, move: last.move.map((v, i) => v + c.move[i]) });
    if (!changeMoves(out[out.length - 1])) out.pop();
    return out;
  }
  if (!changeMoves(c)) return out;
  if (out.length >= PLACE_MOST) throw new Error(`a garment keeps at most ${PLACE_MOST} changes: clear its placement, or remake it in the Item Designer`);
  out.push(c);
  return out;
}

// ---- the frame a change is measured on -------------------------------------------------------------------------

function boxOf(lists, pick) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let n = 0;
  for (const P of lists) for (let i = 0; i < P.length; i += 3) {
    if (pick && !pick(P[i])) continue;
    n++;
    for (let a = 0; a < 3; a++) { const x = P[i + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
  }
  if (!n) return null;
  return { min: lo, max: hi, centre: lo.map((x, a) => (x + hi[a]) / 2), size: lo.map((x, a) => hi[a] - x) };
}

/**
 * Where the garment is: its box, and for a pair each half's (by the side of x = 0 a point is on; `left` is the sign
 * of x on the body's left). → { box, pair, left, right, leftSign }
 */
export function frameOfPositions(lists, { pair = false, leftSign = 1 } = {}) {
  const box = boxOf(lists);
  const L = pair ? boxOf(lists, (x) => x * leftSign > 0) : null, R = pair ? boxOf(lists, (x) => x * leftSign < 0) : null;
  return { box, pair: !!(pair && L && R), left: L, right: R, leftSign };
}

// ---- the changes as functions of a point -----------------------------------------------------------------------

// a turn as the Avatar Editor's (../import/onSpec.js quatFromTurn: x, then y, then z, about the model's axes),
// its sines by sinCosDeg
function turnMatrix(turn) {
  const [s1, c1] = sinCosDeg(turn[0] / 2), [s2, c2] = sinCosDeg(turn[1] / 2), [s3, c3] = sinCosDeg(turn[2] / 2);
  const x = s1 * c2 * c3 + c1 * s2 * s3, y = c1 * s2 * c3 - s1 * c2 * s3, z = c1 * c2 * s3 + s1 * s2 * c3, w = c1 * c2 * c3 - s1 * s2 * s3;
  // rows of the rotation
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

const mirrored = (c) => ({ move: [-c.move[0], c.move[1], c.move[2]], turn: [c.turn[0], -c.turn[1], -c.turn[2]], size: c.size });

// q → R·S·(q − centre) + centre + move
function affine(c, centre) {
  const R = turnMatrix(c.turn), s = c.size;
  const fn = (q) => {
    const d0 = (q[0] - centre[0]) * s, d1 = (q[1] - centre[1]) * s, d2 = (q[2] - centre[2]) * s;
    return [
      R[0][0] * d0 + R[0][1] * d1 + R[0][2] * d2 + centre[0] + c.move[0],
      R[1][0] * d0 + R[1][1] * d1 + R[1][2] * d2 + centre[1] + c.move[1],
      R[2][0] * d0 + R[2][1] * d1 + R[2][2] * d2 + centre[2] + c.move[2],
    ];
  };
  fn.R = R;
  return fn;
}

// Bernstein's polynomial by products (no **)
function bernstein(n, t) {
  const out = new Array(n + 1);
  for (let k = 0; k <= n; k++) {
    let c = 1;
    for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
    let p = c;
    for (let i = 0; i < k; i++) p *= t;
    for (let i = 0; i < n - k; i++) p *= 1 - t;
    out[k] = p;
  }
  return out;
}

// the lattice's displacement at q over a box (the right half's mirrored: its point a is the left half's nx − 1 − a)
function latticeAt(q, box, grid, offsets, mirror) {
  const [nx, ny, nz] = grid;
  const t = [0, 1, 2].map((a) => (box.size[a] > 1e-6 ? Math.min(1, Math.max(0, (q[a] - box.min[a]) / box.size[a])) : 0.5));
  if (mirror) t[0] = 1 - t[0];
  const bx = bernstein(nx - 1, t[0]), by = bernstein(ny - 1, t[1]), bz = bernstein(nz - 1, t[2]);
  const d = [0, 0, 0];
  for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
    const wab = bx[a] * by[b];
    if (!wab) continue;
    for (let c = 0; c < nz; c++) {
      const w = wab * bz[c];
      if (!w) continue;
      const k = ((a * ny + b) * nz + c) * 3;
      d[0] += w * offsets[k]; d[1] += w * offsets[k + 1]; d[2] += w * offsets[k + 2];
    }
  }
  if (mirror) d[0] = -d[0];
  return d;
}

/**
 * One change as a function of a point, (q) → q', on a frame (frameOfPositions's). With eachSide (by default on for a
 * pair) a point is changed by its half: the left about its own middle, the right mirrored about its own, a point on
 * x = 0 about the whole box's. The stage's live look at a change uses this same function.
 */
export function changeFunction(change, frame, eachSide = undefined) {
  const c = cleanChange(change);
  if (!changeMoves(c)) return null;
  const sides = (eachSide ?? c.eachSide ?? frame.pair) && frame.pair;
  const sideOf = (q) => (q[0] * frame.leftSign > 0 ? 0 : q[0] * frame.leftSign < 0 ? 1 : 2);
  if (c.shape) {
    const { grid, offsets } = c.shape;
    const at = (q) => {
      const s = sides ? sideOf(q) : 2;
      const box = s === 0 ? frame.left : s === 1 ? frame.right : frame.box;
      const d = latticeAt(q, box, grid, offsets, s === 1);
      return [q[0] + d[0], q[1] + d[1], q[2] + d[2]];
    };
    return at;
  }
  if (!sides) return affine(c, frame.box.centre);
  const fns = [affine(c, frame.left.centre), affine(mirrored(c), frame.right.centre), affine(c, frame.box.centre)];
  return (q) => fns[sideOf(q)](q);
}

// ---- applying a list to a garment ------------------------------------------------------------------------------

// a normal carried by fn at q: J⁻ᵀ n (by central differences, h 0.1 mm)
function carryNormal(fn, q, n, h = 1e-4) {
  const J = [];
  for (let a = 0; a < 3; a++) {
    const p1 = [q[0], q[1], q[2]], p0 = [q[0], q[1], q[2]];
    p1[a] += h; p0[a] -= h;
    const f1 = fn(p1), f0 = fn(p0);
    J.push([(f1[0] - f0[0]) / (2 * h), (f1[1] - f0[1]) / (2 * h), (f1[2] - f0[2]) / (2 * h)]);
  }
  const m = (r, c) => J[c][r];
  const o = [
    (m(1, 1) * m(2, 2) - m(1, 2) * m(2, 1)) * n[0] + (m(1, 2) * m(2, 0) - m(1, 0) * m(2, 2)) * n[1] + (m(1, 0) * m(2, 1) - m(1, 1) * m(2, 0)) * n[2],
    (m(0, 2) * m(2, 1) - m(0, 1) * m(2, 2)) * n[0] + (m(0, 0) * m(2, 2) - m(0, 2) * m(2, 0)) * n[1] + (m(0, 1) * m(2, 0) - m(0, 0) * m(2, 1)) * n[2],
    (m(0, 1) * m(1, 2) - m(0, 2) * m(1, 1)) * n[0] + (m(0, 2) * m(1, 0) - m(0, 0) * m(1, 2)) * n[1] + (m(0, 0) * m(1, 1) - m(0, 1) * m(1, 0)) * n[2],
  ];
  const l = hypot(o[0], o[1], o[2]);
  return l > 1e-12 ? [o[0] / l, o[1] / l, o[2] / l] : n;
}

/** The least placed cloth is kept off the skin where it stood further off, metres: about what the cut keeps. */
const FLOOR = 0.004;
/** The longest step cloth is taken to its place by, metres; the most steps; how often a step's correction is shared. */
const STEP = 0.003, STEPS = 32, SHARE = 3;

// the surface's nearest point to (x, y, z) within r: d: how far outside it along its normal; n: that normal; r: the distance
const offSkin = (skin, x, y, z, r) => { const h = nearest(skin, [x, y, z], r); return h ? { d: (x - h.q[0]) * h.n[0] + (y - h.q[1]) * h.n[1] + (z - h.q[2]) * h.n[2], n: h.n, r: Math.abs(h.d) } : null; };

/** A rigid piece keeps its shape: a point the change takes nearer the skin than it was, or than 1 mm, goes back out that far. */
function keepRigid(skin, parts, was) {
  parts.forEach((p, k) => {
    const P = p.position, W = was[k];
    for (let i = 0; i < p.count * 3; i += 3) {
      const h = offSkin(skin, P[i], P[i + 1], P[i + 2], 0.05), h0 = h && h.d < 0.001 ? offSkin(skin, W[i], W[i + 1], W[i + 2], 0.05) : null;
      if (h0 && h.d < Math.min(0.001, h0.d)) for (let a = 0; a < 3; a++) P[i + a] += h.n[a] * (Math.min(0.001, h0.d) - h.d);
    }
  });
}

/**
 * Takes cloth to its place over the body: in steps of at most STEP from where it was to where the change puts it, put
 * back off the skin at each where it has come nearer than it was (or than FLOOR), each correction shared with the points
 * beside it, and no point further from where it started than the change takes it. So cloth slides on the skin and stretches over it, and cannot come out of the far side of a limb:
 * sent straight to its place and then to the nearest skin, a raised sleeve's underside went through the arm, and single
 * points went round the fingers and drew spikes. Points at one place move together, so no seam opens.
 */
function layCloth(skin, parts, was) {
  const start = []; let n = 0;
  for (const p of parts) { start.push(n); n += p.count; }
  const all = new Float32Array(n * 3);
  parts.forEach((p, k) => { for (let i = 0; i < p.count * 3; i++) all[start[k] * 3 + i] = was[k][i]; });
  const { group, count, first } = weldGroups(all);
  const A = new Float64Array(count * 3), V = new Float64Array(count * 3), far = new Float64Array(count); let most = 0;
  const partOf = new Int32Array(n); parts.forEach((p, k) => partOf.fill(k, start[k], start[k] + p.count));
  for (let g = 0; g < count; g++) {
    const i = first[g], k = partOf[i], P = parts[k].position, l = (i - start[k]) * 3;
    for (let a = 0; a < 3; a++) { A[g * 3 + a] = was[k][l + a]; V[g * 3 + a] = P[l + a] - was[k][l + a]; }
    far[g] = hypot(V[g * 3], V[g * 3 + 1], V[g * 3 + 2]); most = Math.max(most, far[g]);
  }
  if (!(most > 0)) return;
  const flat = [];
  parts.forEach((p, k) => { for (let t = 0; t + 2 < (p.index?.length || 0); t += 3) flat.push(group[p.index[t] + start[k]], group[p.index[t + 1] + start[k]], group[p.index[t + 2] + start[k]]); });
  const beside = groupNeighbours(flat, Int32Array.from({ length: count }, (_, g) => g), count);
  const least = new Float64Array(count).fill(NaN);
  const leastOf = (g) => { if (least[g] !== least[g]) { const h = offSkin(skin, A[g * 3], A[g * 3 + 1], A[g * 3 + 2], 0.05); least[g] = h ? Math.min(FLOOR, h.d) : FLOOR; } return least[g]; };
  const steps = Math.min(STEPS, Math.ceil(most / STEP)), reach = Math.max(0.02, most / steps + 0.012);
  const C = new Float64Array(count * 3), D = new Float64Array(count * 3); // each point's correction: where it is, less where the change has it
  const clear = new Float64Array(count); // how far it can still go before the skin need be asked for again
  let touched = false;
  const putOff = (s) => {
    for (let g = 0; g < count; g++) {
      if (clear[g] > FLOOR) continue;
      const x = A[g * 3] + V[g * 3] * s + C[g * 3], y = A[g * 3 + 1] + V[g * 3 + 1] * s + C[g * 3 + 1], z = A[g * 3 + 2] + V[g * 3 + 2] * s + C[g * 3 + 2];
      const h = offSkin(skin, x, y, z, reach);
      clear[g] = h ? (h.d > 0 ? h.r : 0) : reach;
      if (!h || h.d >= FLOOR) continue;
      const need = leastOf(g) - h.d;
      if (need > 1e-7) { touched = true; clear[g] = 0; for (let a = 0; a < 3; a++) C[g * 3 + a] += h.n[a] * need; }
    }
  };
  // where a point started is always clear of the skin, so going no further than the change goes is always open to it
  const hold = (s) => {
    for (let g = 0; g < count; g++) {
      const o = g * 3; if (!(C[o] || C[o + 1] || C[o + 2])) continue;
      const x = V[o] * s + C[o], y = V[o + 1] * s + C[o + 1], z = V[o + 2] * s + C[o + 2], l = hypot(x, y, z), most = far[g] * s;
      if (l <= most) continue;
      const f = most / l; clear[g] -= l - most;
      C[o] = x * f - V[o] * s; C[o + 1] = y * f - V[o + 1] * s; C[o + 2] = z * f - V[o + 2] * s;
    }
  };
  for (let k = 1; k <= steps; k++) {
    const s = k / steps;
    for (let g = 0; g < count; g++) clear[g] -= far[g] / steps;
    putOff(s);
    if (!touched) continue;
    for (let r = 0; r < SHARE; r++) {
      for (let g = 0; g < count; g++) {
        const N = beside[g]; let x = 0, y = 0, z = 0;
        for (let m = 0; m < N.length; m++) { const o = N[m] * 3; x += C[o]; y += C[o + 1]; z += C[o + 2]; }
        const c = N.length ? 0.5 / N.length : 0, own = N.length ? 0.5 : 1;
        D[g * 3] = C[g * 3] * own + x * c; D[g * 3 + 1] = C[g * 3 + 1] * own + y * c; D[g * 3 + 2] = C[g * 3 + 2] * own + z * c;
      }
      for (let g = 0; g < count; g++) { clear[g] -= hypot(D[g * 3] - C[g * 3], D[g * 3 + 1] - C[g * 3 + 1], D[g * 3 + 2] - C[g * 3 + 2]); for (let a = 0; a < 3; a++) C[g * 3 + a] = D[g * 3 + a]; }
    }
    putOff(s);
    hold(s);
  }
  if (!touched) return;
  // and the cloth between the points: a triangle's middle in the skin takes its corners out with it
  const at = (g, a) => A[g * 3 + a] + V[g * 3 + a] + C[g * 3 + a];
  for (let pass = 0; pass < 3; pass++) {
    const push = new Float64Array(count), way = new Float64Array(count * 3); let moved = false;
    for (let t = 0; t < flat.length; t += 3) {
      const T = [flat[t], flat[t + 1], flat[t + 2]], m = [0, 1, 2].map((a) => (at(T[0], a) + at(T[1], a) + at(T[2], a)) / 3);
      if (T.some((g) => clear[g] > FLOOR + hypot(at(g, 0) - m[0], at(g, 1) - m[1], at(g, 2) - m[2]))) continue;
      const h = offSkin(skin, m[0], m[1], m[2], reach);
      if (!h || h.d >= FLOOR) continue;
      const u = [0, 1, 2].map((a) => (A[T[0] * 3 + a] + A[T[1] * 3 + a] + A[T[2] * 3 + a]) / 3), h0 = offSkin(skin, u[0], u[1], u[2], 0.05);
      const need = Math.min(FLOOR, h0 ? h0.d : FLOOR) - h.d;
      if (need > 1e-6) for (const g of T) if (need > push[g]) { push[g] = need; for (let a = 0; a < 3; a++) way[g * 3 + a] = h.n[a]; }
    }
    for (let g = 0; g < count; g++) if (push[g] > 0) { moved = true; clear[g] = 0; for (let a = 0; a < 3; a++) C[g * 3 + a] += way[g * 3 + a] * push[g]; }
    if (!moved) break;
  }
  hold(1);
  parts.forEach((p, k) => { for (let i = 0; i < p.count; i++) { const g = group[i + start[k]]; if (C[g * 3] || C[g * 3 + 1] || C[g * 3 + 2]) for (let a = 0; a < 3; a++) p.position[i * 3 + a] = at(g, a); } });
}

/** Cloth this near the skin takes its weights whole as it is placed, and past the second not at all, metres. */
const NEAR = 0.05, FAR = 0.12;

/**
 * Carries a placed garment's bone weights to the skin it now lies by: each point's change by what the skin there has
 * over the skin where it was. Cloth that kept the weights of where it was cut went with those bones when the body was
 * posed: a top raised 8 cm slid off the arms as they came down. What the cloth had of its own (a skirt's hold on the
 * hips) is kept, a swing chain's share is left alone, and cloth hanging far from the body keeps what it had.
 * body: { skin: per vertex [[joint, weight], …], index }; was: each part's positions before.
 */
function carryWeights(parts, was, skin, body) {
  const at = (P, i) => {
    const h = nearest(skin, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], FAR);
    if (!h) return null;
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], w = new Map();
    for (let c = 0; c < 3; c++) for (const [j, x] of body.skin[body.index[h.tri * 3 + c]]) w.set(j, (w.get(j) || 0) + x * h.bary[c]);
    return { w, d: hypot(p[0] - h.q[0], p[1] - h.q[1], p[2] - h.q[2]) };
  };
  const close = (d) => Math.max(0, Math.min(1, (FAR - d) / (FAR - NEAR)));
  let own = 0;
  const said = [new Map(), new Map()]; // (points at one place, a seam's two sides, ask the skin once)
  const once = (m, P, i) => { const k = `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]}`; if (!m.has(k)) m.set(k, at(P, i)); return m.get(k); };
  for (const list of body.skin) for (const [j] of list) own = Math.max(own, j + 1);
  parts.forEach((p, k) => {
    if (!p.joints || !p.weights) return;
    const W = was[k], P = p.position;
    for (let i = 0; i < p.count; i++) {
      if (W[i * 3] === P[i * 3] && W[i * 3 + 1] === P[i * 3 + 1] && W[i * 3 + 2] === P[i * 3 + 2]) continue;
      const to = once(said[0], P, i), from = to && once(said[1], W, i);
      if (!from) continue;
      const m = new Map(); let chain = 0;
      for (let c = 0; c < 4; c++) { const x = p.weights[i * 4 + c], j = p.joints[i * 4 + c]; if (!(x > 0)) continue; m.set(j, (m.get(j) || 0) + x); if (j >= own) chain += x; }
      const share = (1 - chain) * Math.min(close(from.d), close(to.d));
      if (!(share > 0)) continue;
      for (const [j, x] of to.w) m.set(j, (m.get(j) || 0) + x * share);
      for (const [j, x] of from.w) m.set(j, (m.get(j) || 0) - x * share);
      const best = [...m].filter(([, x]) => x > 1e-4).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4), sum = best.reduce((a, [, x]) => a + x, 0);
      if (!(sum > 0)) continue;
      for (let c = 0; c < 4; c++) { p.joints[i * 4 + c] = best[c]?.[0] ?? 0; p.weights[i * 4 + c] = best[c] ? best[c][1] / sum : 0; }
    }
  });
}

/**
 * A garment's placement, applied as makeGarment builds it (W48b): after the garment is cut and grown, before its own
 * clearing over what is under it. Changes every part's positions and normals, and the places of its own bones (a
 * skirt's or a tail's swing chain); cloth the changes take nearer the skin than the garment was there (or than FLOOR) is
 * put back that far out, so a garment moved in or down does not go into the body (layCloth, keepRigid).
 * parts: [{ position, normal?, count }]; bones: [{ at }]; skin: a surface of the body (../fit/geom.js makeSurface).
 * → { changes, travel (metres, the most any point moved) }
 */
export function applyPlace(list, parts, { family, pair = PAIR_FAMILIES.includes(family), leftSign = 1, bones = [], skin = null, body = null } = {}) {
  if (!list.length || !parts.length) return { changes: 0, travel: 0 };
  const lists = parts.map((p) => p.position);
  const was = parts.map((p) => p.position.slice());
  for (const c of list) {
    const frame = frameOfPositions(lists, { pair, leftSign });
    if (!frame.box) break;
    const fn = changeFunction(c, frame);
    if (!fn) continue;
    for (const p of parts) {
      const P = p.position, N = p.normal;
      for (let i = 0; i < p.count; i++) {
        const q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        if (N) {
          const n = fn.R ? null : carryNormal(fn, q, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]);
          if (fn.R) {
            const R = fn.R, a = N[i * 3], b = N[i * 3 + 1], d = N[i * 3 + 2];
            N[i * 3] = R[0][0] * a + R[0][1] * b + R[0][2] * d; N[i * 3 + 1] = R[1][0] * a + R[1][1] * b + R[1][2] * d; N[i * 3 + 2] = R[2][0] * a + R[2][1] * b + R[2][2] * d;
          } else { N[i * 3] = n[0]; N[i * 3 + 1] = n[1]; N[i * 3 + 2] = n[2]; }
        }
        const t = fn(q);
        P[i * 3] = t[0]; P[i * 3 + 1] = t[1]; P[i * 3 + 2] = t[2];
      }
    }
    for (const b of bones) if (b?.at) b.at = fn(b.at).map((v) => +v.toFixed(7));
  }
  if (skin && RIGID_FAMILIES.includes(family)) keepRigid(skin, parts, was);
  else if (skin) { layCloth(skin, parts, was); if (body) carryWeights(parts, was, skin, body); }
  let travel = 0;
  parts.forEach((p, k) => { const P = p.position, W = was[k]; for (let i = 0; i < P.length; i += 3) travel = Math.max(travel, hypot(P[i] - W[i], P[i + 1] - W[i + 1], P[i + 2] - W[i + 2])); });
  return { changes: list.length, travel };
}

/** How far in from an open edge of the cloth skin is hidden, metres: the margin the cut itself leaves (./build.js). */
const EDGE = 0.02;

/**
 * The skin a placed garment hides: what it hid where it was cut, less what the placed cloth has left. The mask is made
 * as the garment is cut, so without this a garment moved or made smaller leaves a hole in the body where it was. Skin
 * stays hidden only where cloth is still over it, along the skin's normal, and at least 2 cm in from an open edge;
 * a change never hides more. Duplicates of one skin point (its UV seams) go together.
 * covered: Uint8Array over the body's vertices; parts: the garment's, placed. → Uint8Array
 */
export function coveredPlaced(covered, body, parts, { reach = 0.6 } = {}) {
  const pos = [], index = [];
  for (const p of parts) {
    const at = pos.length / 3;
    for (let i = 0; i < p.count * 3; i++) pos.push(p.position[i]);
    for (const k of p.index) index.push(k + at);
  }
  const P = Float32Array.from(pos), T = Int32Array.from(index);
  const { group, count, first } = weldGroups(P);
  const open = boundaryGroups(T, group, count);
  // the open edges' points, in cells the margin wide
  const cells = new Map(), key = (x, y, z) => `${Math.floor(x / EDGE)},${Math.floor(y / EDGE)},${Math.floor(z / EDGE)}`;
  for (let g = 0; g < count; g++) {
    if (!open[g]) continue;
    const i = first[g] * 3, k = key(P[i], P[i + 1], P[i + 2]);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  const byEdge = (q) => {
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      for (const i of cells.get(key(q[0] + a * EDGE, q[1] + b * EDGE, q[2] + c * EDGE)) || []) if (hypot(P[i] - q[0], P[i + 1] - q[1], P[i + 2] - q[2]) < EDGE) return true;
    }
    return false;
  };
  const cloth = makeSurface(P, T, { cell: 0.03 }), shown = new Uint8Array(body.weldNormal.length / 3), asked = new Uint8Array(shown.length);
  for (let i = 0; i < covered.length; i++) {
    const w = body.weldOf[i];
    if (!covered[i] || asked[w]) continue;
    asked[w] = 1;
    const o = [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]], n = [body.weldNormal[w * 3], body.weldNormal[w * 3 + 1], body.weldNormal[w * 3 + 2]];
    const h = rayTriangle(cloth, o, n, reach);
    if (!h || byEdge([o[0] + n[0] * h.t, o[1] + n[1] * h.t, o[2] + n[2] * h.t])) shown[w] = 1;
  }
  return covered.map((c, i) => (c && !shown[body.weldOf[i]] ? 1 : 0));
}
