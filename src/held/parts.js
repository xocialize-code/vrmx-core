// The parts held things are made of: hilts and the blades that go in them, handles and the heads that go on them.
//
// One frame for all: the middle of the hand is at the origin, +Z is out of the fist, −X is the way an edge faces (the
// way the knuckles of a right hand do; a left hand's is turned half round, ./build.js), Y goes through the thickness.
// What the hand needs is fixed, and measured on Spec (the sizes it closes round best, and how much of a handle it covers):
//   SWORD_GRIP  half its width (X) and height (Y), metres: flat, and wide the way the edge faces
//   STAFF_GRIP  a round handle's radius
//   CLEAR       no guard, pommel, collar or head comes nearer the middle of the hand than this, along the handle
// A blade or a head starts at z = 0 on its hilt's or handle's joint, a level plane, centred: any goes on any.

import { joined, moved, turned, otherSide, mapped, turnedSolid, ball, plate, bar, ring, bladeSolid } from './shapes.js';

export const SWORD_GRIP = Object.freeze([0.013, 0.01]);
export const STAFF_GRIP = 0.012;
export const CLEAR = 0.046;
/** The staff's foot, metres under the hand: the height of Spec's palm with its arm lowered, so the foot is at the ground when it stands upright. */
export const FOOT = 0.82;

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1), i));
/** A smooth line through points, `each` steps between two. */
function through(points, each = 6) {
  const out = [], P = (i) => points[Math.min(points.length - 1, Math.max(0, i))];
  for (let i = 0; i + 1 < points.length; i++) for (let k = 0; k < each; k++) {
    const t = k / each, [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
  }
  return [...out, points[points.length - 1]];
}
const grip = (from, to, [wide, high] = SWORD_GRIP) => ({ from, to, wide, high });
/** A collar round a grip, from a height to another, standing out by `out`. */
const collar = (from, to, out = 0.0025, [wide, high] = SWORD_GRIP) => { const r = [[0, from], [0.9, from], [1, from + 0.001], [1, to - 0.001], [0.9, to], [0, to]]; return turnedSolid(r, { wide: wide + out, high: high + out }); };
/** A cut stone: pointed at both ends, few sides. */
function stone(r, long, sides = 6, belt = 0.25) {
  const s = turnedSolid([[0, -long / 2], [r, -long * belt], [r, long * belt * 0.6], [0, long / 2]], { around: sides });
  return { ...s, uv: s.uv.map((x, i) => (i % 2 ? x : (x * sides) / 6)) }; // a side to each band of its paint (./paint.js gemPaint)
}
const star = (R, r, points = 5, from = 90) => range(points * 2 + 1, (_, i) => { const a = ((from + (i * 180) / points) * Math.PI) / 180, q = i % 2 ? r : R; return [q * Math.cos(a), q * Math.sin(a)]; }).slice(0, -1);
/** A heart, `w` wide, its corners evenly apart along it. */
function heart(w, corners = 28) {
  const fine = range(241, (t) => { const a = t * 2 * Math.PI; return [(w / 34) * 16 * Math.sin(a) ** 3, (w / 34) * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; });
  const run = [0]; for (let i = 1; i < fine.length; i++) run.push(run[i - 1] + Math.sqrt((fine[i][0] - fine[i - 1][0]) ** 2 + (fine[i][1] - fine[i - 1][1]) ** 2));
  return range(corners + 1, (t) => fine[Math.max(0, run.findIndex((x) => x >= t * run[240] - 1e-12))]).slice(0, -1);
}
/** A crescent open toward +Z, its middle at the origin. */
function crescent(R, thin = 0.8, up = 0.42) {
  const r = R * thin, d = R * up, z = (R * R - r * r + d * d) / (2 * d), a = Math.asin(z / R), b = Math.asin((z - d) / r);
  return [...range(29, (t) => { const q = Math.PI - a + t * (Math.PI + 2 * a); return [R * Math.cos(q), R * Math.sin(q)]; }), ...range(23, (t) => { const q = b - t * (Math.PI + 2 * b); return [r * Math.cos(q), d + r * Math.sin(q)]; }).slice(1, -1)];
}
/** One wing, out to +X: a smooth leading edge swept up to +Z, and five feathers under it, the longest at its tip. */
const WING = [[0, 0.024], [0.018, 0.027], [0.042, 0.041], [0.066, 0.067], [0.09, 0.112], [0.086, 0.086], [0.077, 0.066], [0.098, 0.076], [0.088, 0.055], [0.073, 0.042], [0.091, 0.044], [0.078, 0.028], [0.062, 0.02], [0.076, 0.017], [0.062, 0.005], [0.045, 0.002], [0.054, -0.006], [0.036, -0.012], [0.016, -0.013], [0, -0.012]];
const wings = (size, thick) => { const one = plate(through(WING, 3).map(([x, z]) => [x * size, z * size]), thick, thick * 0.28); return joined(one, otherSide(one)); };

// ---- hilts ----------------------------------------------------------------------------------------------
// → { grip, top: where its joint is, and its shapes by what they are made of: metal, accent, gem (cut), orb (smooth) }

export const HILTS = Object.freeze({
  knight: { label: 'Cross-guard', finish: 'wrap', make() {
    const W = 0.092, edge = (k) => range(25, (t) => { const x = (t * 2 - 1) * W, q = Math.abs(x) / W; return [x, 0.058 + 0.014 * q * q + k * (0.0065 + 0.0045 * q ** 4)]; });
    const gem = turned(ball(0.0068, { around: 16, rows: 8 }), 'x', 90);
    return { grip: grip(-0.052, 0.052), top: 0.064,
      metal: [plate([...edge(-1), ...edge(1).reverse()], 0.017, 0.003), collar(-0.052, -CLEAR), collar(CLEAR, 0.052), moved(mapped(ball(0.023, { around: 24, rows: 14 }), ([x, y, z]) => [x, y * 0.55, z]), [0, 0, -0.072])],
      accent: [moved(plate(star(0.0122, 0.0095, 4), 0.0215, 0.002), [0, 0, 0.0585])],
      orb: [moved(mapped(gem, ([x, y, z]) => [x * 1.3, y * 2, z * 1.3]), [0, 0, 0.0585]), moved(mapped(gem, ([x, y, z]) => [x * 1.4, y * 2.2, z * 1.4]), [0, 0, -0.072])] };
  } },
  eastern: { label: 'Round guard, long grip', finish: 'diamond', make() {
    return { grip: grip(-0.2, 0.053), top: 0.0585,
      metal: [turnedSolid([[0, 0.053], [0.0345, 0.053], [0.037, 0.0545], [0.037, 0.057], [0.0345, 0.0585], [0, 0.0585]], { around: 40, high: 0.9 }), collar(-0.2, -0.194, 0.0018), turnedSolid([[0, -0.21], [0.7, -0.2095], [0.96, -0.206], [1, -0.2], [0, -0.2]], { wide: 0.0145, high: 0.0115 })],
      accent: [collar(CLEAR, 0.053, 0.002)], gem: [] };
  } },
  winged: { label: 'Winged', finish: 'spiral', make() {
    return { grip: grip(-0.054, 0.052), top: 0.08,
      metal: [moved(wings(1, 0.011), [0, 0, 0.06]), collar(-0.054, -CLEAR), collar(CLEAR, 0.052), moved(turnedSolid([[0, 0.002], [0.008, 0.002], [0.0165, -0.01], [0.0175, -0.018], [0.0125, -0.03], [0, -0.034]].reverse(), { around: 20 }), [0, 0, -0.054])],
      accent: [moved(turned(ring(0.0135, 0.0028, { steps: 24 }), 'x', 0), [0, 0.005, 0.066]), moved(ring(0.0135, 0.0028, { steps: 24 }), [0, -0.005, 0.066])],
      orb: [moved(mapped(ball(0.0125, { around: 20, rows: 10 }), ([x, y, z]) => [x, y * 0.85, z]), [0, 0, 0.066])], gem: [moved(stone(0.008, 0.026, 6), [0, 0, -0.094])] };
  } },
  cup: { label: 'Cup and knuckle bow', finish: 'cord', make() {
    const bow = through([[-0.012, 0, 0.058], [-0.052, 0, 0.0585], [-0.077, 0, 0.04], [-0.082, 0, 0], [-0.078, 0, -0.036], [-0.057, 0, -0.064], [-0.008, 0, -0.074]]);
    return { grip: grip(-0.056, 0.054), top: 0.071,
      metal: [turnedSolid([[0, 0.053], [0.02, 0.053], [0.037, 0.0495], [0.047, 0.0465], [0.049, 0.048], [0.04, 0.057], [0.024, 0.067], [0.012, 0.071], [0, 0.071]], { around: 32 }), bar(bow, (t) => 0.0032 + 0.0012 * Math.sin(Math.PI * t)), bar([[0.01, 0, 0.0575], [0.05, 0, 0.0575], [0.085, 0, 0.0575]], 0.0036), moved(ball(0.0065, { around: 14, rows: 8 }), [0.088, 0, 0.0575]), moved(ball(0.0165, { around: 20, rows: 12, long: 1.1 }), [0, 0, -0.071])],
      accent: [collar(-0.056, -0.0485), moved(ball(0.005, { around: 12, rows: 8 }), [0, 0, -0.09])], gem: [] };
  } },
  star: { label: 'Star', finish: 'spiral', make() {
    return { grip: grip(-0.052, 0.05), top: 0.104,
      metal: [moved(plate(star(0.043, 0.021), 0.018, 0.004), [0, 0, 0.0825]), collar(-0.052, -CLEAR), collar(CLEAR, 0.051)],
      accent: [moved(plate(heart(0.036), 0.016, 0.004), [0, 0, -0.0675])],
      orb: [moved(mapped(ball(0.0115, { around: 20, rows: 10 }), ([x, y, z]) => [x, y * 1.15, z]), [0, 0, 0.0825])] };
  } },
});

// ---- blades ---------------------------------------------------------------------------------------------
// make(length, wide) → shapes: blade, and what else it brings; `paint`: ./paint.js bladePaint's

const taper = (list) => (length, wide) => ({ blade: [bladeSolid(list.map(([t, half, thick, shift = 0]) => ({ z: t * length, edge: half * wide, back: half * wide, thick, shift: shift * wide })))] });
export const BLADES = Object.freeze({
  long: { label: 'Straight', length: 0.78, paint: {}, make: taper([[0, 0.0215, 0.0085], [0.45, 0.019, 0.0075], [0.86, 0.0155, 0.006], [0.93, 0.0105, 0.005], [1, 0, 0]]) },
  great: { label: 'Great blade', length: 1.05, paint: { edges: 1, ridge: 0.34 }, make(length, wide) {
    const row = (z, edge, back, thick, ridge = -0.32) => ({ z, edge: edge * wide, back: back * wide, thick, ridge }), tip = Math.min(0.16, length * 0.2);
    return { blade: [bladeSolid([row(0, 0.018, 0.018, 0.013), row(0.035, 0.019, 0.019, 0.013), row(0.06, 0.05, 0.034, 0.013), row(length * 0.6, 0.054, 0.036, 0.013), row(length - tip, 0.058, 0.038, 0.012), row(length - tip * 0.45, 0.018, 0.038, 0.01, -0.2), row(length, -0.037, 0.038, 0.004, 0)], { flat: 0.75 })] };
  } },
  curved: { label: 'Curved, one edge', length: 0.72, paint: { edges: 1, ridge: 0.68, wave: true }, make(length, wide) {
    const bend = 0.05 * length, tip = 0.05, half = 0.0145 * wide, at = (z) => bend * (z / length) ** 2;
    const rows = range(13, (t) => { const z = t * (length - tip); return { z, edge: half * (1 - 0.18 * t), back: half * (1 - 0.18 * t), thick: 0.0072 - 0.0018 * t, ridge: 0.36, shift: at(z) }; });
    for (const t of [0.45, 0.8, 1]) { const z = length - tip + t * tip, h = half * 0.82; rows.push({ z, edge: h * (1 - 2 * t ** 2.2), back: h, thick: 0.0052 * (1 - t), ridge: 0.36, shift: at(z) }); }
    return { blade: [bladeSolid(rows, { flat: 0.5 })], accent: [moved(plate([[-half - 0.0012, 0], [half + 0.0012, 0], [half + 0.0012, 0.026], [-half - 0.0012, 0.021]], 0.0105, 0.001), [0, 0, 0])] };
  } },
  needle: { label: 'Thrusting', length: 0.86, paint: {}, make: taper([[0, 0.0095, 0.0095], [0.5, 0.0075, 0.0075], [0.96, 0.0045, 0.0045], [1, 0, 0]]) },
  wave: { label: 'Waved', length: 0.88, paint: {}, make(length, wide) {
    const n = Math.max(3, Math.round(length / 0.17)), rows = range(n * 12 + 1, (t) => { const open = Math.min(1, t * 8) * Math.min(1, (1 - t) * 6), half = (t > 0.88 ? (1 - t) / 0.12 : 1) * (0.0225 - 0.006 * t); return { z: t * length, edge: half * wide, back: half * wide, thick: 0.0085 * (1 - 0.3 * t) * (t === 1 ? 0 : 1), shift: 0.0075 * wide * open * Math.sin(t * n * 2 * Math.PI) }; });
    return { blade: [bladeSolid(rows)] };
  } },
  crystal: { label: 'Crystal', length: 0.74, paint: null, make(length, wide) {
    const shard = (r, h, x, lean) => moved(turned(stone(r, h, 5, 0.3), 'y', lean), [x, 0, h * 0.42]);
    return { gem: [bladeSolid([[0, 0.013, 0.014], [0.12, 0.027, 0.024], [0.62, 0.0215, 0.02], [0.8, 0.0235, 0.017], [1, 0, 0]].map(([t, h, thick], i) => ({ z: t * length, edge: h * wide, back: h * wide * (i % 2 ? 0.86 : 1), thick, ridge: -0.25 }))), shard(0.0105, 0.12, -0.016, -17), shard(0.0085, 0.085, 0.017, 21)] };
  } },
});

// ---- heads ----------------------------------------------------------------------------------------------
// make() → shapes by what they are made of, on a joint of STAFF_GRIP's radius

const seat = (out = 0.017) => turnedSolid([[0, -0.006], [0.0145, -0.006], [0.0155, -0.002], [out, 0.004], [out, 0.01], [0.0135, 0.017], [0, 0.017]], { around: 28 });
const round4 = (s, n = 4, from = 0) => range(n + 1, (_, i) => turned(s, 'z', from + (i * 360) / n)).slice(0, -1);
export const HEADS = Object.freeze({
  globe: { label: 'Globe in claws', make() {
    const claw = bar(through([[0.012, 0, 0.004], [0.03, 0, 0.02], [0.054, 0, 0.05], [0.062, 0, 0.085], [0.052, 0, 0.118], [0.039, 0, 0.131]]), (t) => 0.0058 * (1 - 0.8 * t ** 2), { around: 10 });
    return { metal: [seat(), ...round4(claw, 4, 45)], orb: [moved(ball(0.052, { around: 32, rows: 20 }), [0, 0, 0.082])] };
  } },
  crystal: { label: 'Crystal cluster', make() {
    const shard = (r, h, lean, round, out) => turned(moved(turned(stone(r, h, 6, 0.3), 'y', lean), [out, 0, h * 0.38 + 0.012]), 'z', round);
    return { metal: [seat(), turnedSolid([[0, 0.012], [0.015, 0.012], [0.032, 0.03], [0.03, 0.033], [0.012, 0.022], [0, 0.022]], { around: 12 })], gem: [moved(stone(0.026, 0.23, 6, 0.28), [0, 0, 0.112]), shard(0.016, 0.135, 20, 20, 0.026), shard(0.0145, 0.11, 27, 140, 0.026), shard(0.0155, 0.125, 23, 255, 0.026)] };
  } },
  moon: { label: 'Crescent moon', make() {
    return { metal: [seat(), moved(plate(crescent(0.085), 0.017, 0.0045), [0, 0, 0.096])], accent: [moved(ball(0.0065, { around: 14, rows: 8 }), [-0.0735, 0, 0.157]), moved(ball(0.0065, { around: 14, rows: 8 }), [0.0735, 0, 0.157])], gem: [moved(stone(0.021, 0.062, 8, 0.12), [0, 0, 0.13])] };
  } },
  star: { label: 'Star and two small ones', make() {
    const arm = (k) => bar(through([[0, 0, 0.008], [k * 0.03, 0, 0.016], [k * 0.056, 0, 0.036], [k * 0.066, 0, 0.062]]), (t) => 0.0046 * (1 - 0.45 * t), { around: 10 });
    return { metal: [seat(), arm(1), arm(-1), bar([[0, 0, 0.01], [0, 0, 0.1]], 0.0062)], accent: [moved(plate(star(0.07, 0.034), 0.024, 0.0075), [0, 0, 0.118]), moved(plate(star(0.0185, 0.0088), 0.012, 0.003), [0.067, 0, 0.076]), moved(plate(star(0.0185, 0.0088), 0.012, 0.003), [-0.067, 0, 0.076])], orb: [moved(mapped(ball(0.0175, { around: 24, rows: 12 }), ([x, y, z]) => [x, y * 0.95, z]), [0, 0, 0.118])] };
  } },
  rings: { label: 'Halo with rings', make() {
    const spike = moved(stone(0.0075, 0.05, 4, 0.1), [0, 0, 0.104]), hang = (x, z) => moved(turned(ring(0.0165, 0.0021, { steps: 24, around: 8 }), 'z', 35), [x, 0, z]);
    return { metal: [seat(), moved(ring(0.082, 0.0062, { steps: 48 }), [0, 0, 0.096]), ...[-90, -45, 0, 45, 90].map((a) => moved(turned(spike, 'y', a), [0, 0, 0.096]))], accent: [hang(-0.076, 0.054), hang(0.076, 0.054), hang(-0.052, 0.02), hang(0.052, 0.02)], gem: [moved(stone(0.026, 0.08, 4, 0.02), [0, 0, 0.096])] };
  } },
  wings: { label: 'Wings and a jewel', make() {
    return { metal: [seat(), moved(wings(1.25, 0.015), [0, 0, 0.034])], accent: [moved(ring(0.026, 0.0042, { steps: 32 }), [0, 0, 0.058])], orb: [moved(mapped(ball(0.0245, { around: 24, rows: 14 }), ([x, y, z]) => [x, y * 0.75, z]), [0, 0, 0.058])], gem: [moved(stone(0.0105, 0.05, 6), [0, 0, 0.114])] };
  } },
  crook: { label: 'Curled wood', make() {
    // up one side of the curl and round, winding in on the jewel
    const mid = [0.02, 0.136], R = 0.068, curl = range(60, (t) => { const a = Math.PI * (1 - 3.1 * t), r = R * (1 - 0.6 * t); return [mid[0] + r * Math.cos(a), 0.004 * Math.sin(t * 9), mid[1] + r * Math.sin(a)]; });
    const path = [...through([[0, 0, -0.012], [0, 0, 0.018], [-0.012, 0, 0.052], [-0.036, 0, 0.094], curl[0], curl[5]], 6).slice(0, -6), ...curl];
    return { handle: [bar(path, (t) => 0.012 * (1 - 0.62 * t ** 1.4), { around: 14 })], metal: [turnedSolid([[0, -0.018], [0.0145, -0.018], [0.0155, -0.014], [0.0155, -0.006], [0.0145, -0.002], [0, -0.002]], { around: 24 })], gem: [moved(stone(0.0165, 0.046, 6, 0.15), [0.02, 0, 0.136])] };
  } },
});

/** Handles for heads: a staff's, foot and all, held at its middle; a wand's, held near its end. → { grip…, top, scale } */
export const HANDLES = Object.freeze({
  staff: { label: 'Staff', hold: 'middle', finish: 'wood', make() {
    const top = 0.6, band = (z) => collar(z - 0.005, z + 0.005, 0.002, [STAFF_GRIP, STAFF_GRIP]);
    return { grip: grip(-FOOT + 0.03, top, [STAFF_GRIP, STAFF_GRIP]), top, scale: 1,
      metal: [band(0.075), band(-0.075), turnedSolid([[0, -FOOT], [0.006, -FOOT], [0.0125, -FOOT + 0.012], [0.0145, -FOOT + 0.03], [0.0145, -FOOT + 0.065], [0.0125, -FOOT + 0.07], [0, -FOOT + 0.07]], { around: 24 })], accent: [], gem: [] };
  } },
  wand: { label: 'Wand', hold: 'end', finish: 'spiral', make() {
    const top = 0.2;
    return { grip: grip(-0.052, 0.054, [0.0105, 0.0105]), top, scale: 0.62,
      metal: [moved(turnedSolid([[0, 0.004], [0.0115, 0.004], [0.0135, 0], [0.0135, -0.006], [0.009, -0.013], [0, -0.02]].reverse(), { around: 20 }), [0, 0, -0.05]), turnedSolid([[0, 0.048], [0.0125, 0.048], [0.0135, 0.052], [0.009, 0.064], [0.0062, 0.08], [0.0062, top - 0.02], [0.0085, top], [0, top]], { around: 20 })], accent: [], gem: [] };
  } },
});
