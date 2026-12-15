// A placement kept in an outfit recipe (VRMX-W W48, FITTING.md §5.8): the changes a person made with the Avatar
// Editor's Place (move, turn, size, and a lattice that bends the garment), kept as `recipe.place` beside its values
// and made again each time the garment is built, on any body. Changing the item's model instead left a recipe that
// no longer built it, so the garment was Spec-fit from then on (the Pleated skirt moved up 1 cm: "its model is not
// what its recipe builds on Spec"); kept here, it is built again on every body, the placed garment cleared over what
// is under it and what is over it cleared over the placed garment.
//
// The list is ordered: each change acts on the garment as the change before left it, on the body it is built on (a
// move in metres; a turn and a size about the middle of its box; a lattice's points spread over its box). A pair (the
// socks, footwear and gloves families) is changed half by half, each half about its own middle and the right half
// mirrored, so moving the left shoe out moves the right one out too. Which garments are pairs is the family's, never
// read from weights, so it is the same on every body.
//
// The arithmetic is + − × ÷ and square roots only (the turn's sines by ../measure/meshIndex.js sinCosDeg, the
// lattice's powers by repeated products, lengths by ../math.js hypot), so the bytes built are the same in every
// JavaScript engine: Math.sin and ** are left to each engine to approximate.

import { sinCosDeg } from '../measure/meshIndex.js';
import { hypot } from '../math.js';
import { nearest } from '../fit/geom.js';

/** At most this many changes in one recipe's list (W48a). */
export const PLACE_MOST = 32;
/** The families changed half by half by default (W48a). */
export const PAIR_FAMILIES = Object.freeze(['socks', 'footwear', 'gloves']);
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

/**
 * A garment's placement, applied as makeGarment builds it (W48b): after the garment is cut and grown, before its own
 * clearing over what is under it. Changes every part's positions and normals, and the places of its own bones (a
 * skirt's or a tail's swing chain); a point the changes take nearer the skin than the garment was there (or than 1 mm)
 * is put back that far out, so a garment moved in or down does not go into the body.
 * parts: [{ position, normal?, count }]; bones: [{ at }]; skin: a surface of the body (../fit/geom.js makeSurface).
 * → { changes, travel (metres, the most any point moved) }
 */
export function applyPlace(list, parts, { family, leftSign = 1, bones = [], skin = null } = {}) {
  if (!list.length || !parts.length) return { changes: 0, travel: 0 };
  const pair = PAIR_FAMILIES.includes(family);
  const lists = parts.map((p) => p.position);
  // how near the skin each point was before (to keep it at least that far, at most 1 mm)
  const near = skin ? parts.map((p) => {
    const P = p.position, d = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const h = nearest(skin, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], 0.05);
      d[i] = h ? Math.min(0.001, (P[i * 3] - h.q[0]) * h.n[0] + (P[i * 3 + 1] - h.q[1]) * h.n[1] + (P[i * 3 + 2] - h.q[2]) * h.n[2]) : -Infinity;
    }
    return d;
  }) : null;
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
  if (near) parts.forEach((p, k) => {
    const P = p.position, d0 = near[k];
    for (let i = 0; i < p.count; i++) {
      if (!(d0[i] > -Infinity)) continue;
      const q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      const h = nearest(skin, q, 0.05);
      if (!h) continue;
      const d = (q[0] - h.q[0]) * h.n[0] + (q[1] - h.q[1]) * h.n[1] + (q[2] - h.q[2]) * h.n[2];
      if (d < d0[i]) for (let a = 0; a < 3; a++) P[i * 3 + a] += h.n[a] * (d0[i] - d);
    }
  });
  let travel = 0;
  parts.forEach((p, k) => { const P = p.position, W = was[k]; for (let i = 0; i < P.length; i += 3) travel = Math.max(travel, hypot(P[i] - W[i], P[i + 1] - W[i + 1], P[i + 2] - W[i + 2])); });
  return { changes: list.length, travel };
}
