// Rigid pieces pinned to one bone (./build.js makeGarment, VRMX-W §6 `pin`): ears on the head, a tail on the hips,
// glasses on the head. Our own shapes. Each moves as one with its bone: every vertex has that bone's weight alone,
// and the item is written under the bone's node (./item.js).
//
// What comes back is what build.js lathePart takes (./sheets.js). Each has one painted place, in the trim colour:
// an ear's inside and a fox tail's tip when a trim width is asked, the lenses of glasses that have them always.

import { sheets } from './sheets.js';
import { hypot } from '../math.js';

const lerp = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;

// The head for something that stands on it: its middle (between the ears, at the eyes' height), and how far it
// reaches from there in a direction across it (x, y), in a slice 2 cm either side of z.
function headOf(body) {
  const [lo, hi] = body.headBox, H = body.headPoints;
  const eyeY = body.joints.leftEye?.[1] ?? (lo[1] + hi[1]) / 2;
  // (in the body's middle plane: what stands on it is the same on both sides)
  const c = [0, eyeY + 0.005, (lo[2] + hi[2]) / 2];
  const reach = (dir, z, slab = 0.02, cone = 0.97) => {
    let most = -1;
    for (let i = 0; i < H.length; i += 3) {
      if (Math.abs(H[i + 2] - z) > slab) continue;
      const dx = H[i] - c[0], dy = H[i + 1] - c[1], r = hypot(dx, dy);
      if (r < 1e-6) continue;
      const along = dx * dir[0] + dy * dir[1];
      if (along / r > cone && along > most) most = along;
    }
    return most > 0 ? most : 0.09;
  };
  return { c, lo, hi, eyeY, reach, bone: body.boneIndexOfHuman.head };
}

const SINK = 0.012; // how far an ear's foot is under the head's surface (it stands in the hair, when there is hair)

// One ear: a front sheet dished in, a back sheet rounded out, joined along their rim, and its inside: a smaller
// sheet just in front of the front one, in the trim colour. foot: where its foot's middle is; up: the way it
// stands; out: across it, away from the head's middle; half(s): its half-width at s from its foot (0) to its tip
// (1); tall; deep: how far its back is rounded; lean: how far its tip leans forward.
function ear(mesh, { foot, up, out, half, tall, deep, lean, rows, skin, inner = [0.1, 0.8, 0.6] }) {
  const cols = 5, dish = deep * 0.35;
  const at = (s, u, z) => {
    const w = half(s) * u;
    return [foot[0] + up[0] * s * tall + out[0] * w, foot[1] + up[1] * s * tall + out[1] * w, foot[2] + lean * s * s * tall + z];
  };
  const frontZ = (s, u) => -dish * (1 - u * u) * Math.sin(Math.PI * Math.min(1, s * 1.1)) ** 0.8;
  const backZ = (s, u) => -deep * (1 - u * u) * (1 - s) ** 0.6 - 0.002 * (1 - u * u);
  const sheet = (z, pick = (s, u) => [s, u], trim = 1) => Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const [s, u] = pick(r / rows, (2 * c) / (cols - 1) - 1);
    return { p: at(s, u, z(s, u)), skin, trim, st: [half(0.3) + half(s) * u, s * tall] };
  }));
  const wide = 2 * half(0.3) * 1.3;
  mesh.grid(sheet(frontZ), wide, tall, [0, 0, 1]);
  mesh.grid(sheet(backZ), wide, tall, [0, 0, -1]);
  // its inside: from a little over its foot to four fifths of its height, three fifths as wide
  const [from, to, share] = inner;
  mesh.grid(sheet((s, u) => frontZ(s, u) + 0.0008, (s, u) => [lerp(from, to, s), u * share * (1 - 0.35 * s)], 0), wide, tall, [0, 0, 1]);
}

/**
 * Ears on the head: one to each side of its top, each standing out from the head's own surface.
 * kind: 'cat' (a wide triangle, 5.5 to 10 cm tall) or 'rabbit' (a long leaf, 10 to 20 cm).
 * v.length: how tall; v.flare: how far apart they stand (their angle from the top of the head: a cat's 22° to 42°,
 * a rabbit's 8° to 24°); v.thickness: how deep each is, front to back.
 */
export function earsOf(body, v, kind) {
  const head = headOf(body), mesh = sheets({ named: false }), skin = [[head.bone, 1]];
  const cat = kind === 'cat';
  const tall = cat ? lerp(0.055, 0.1, v.length) : lerp(0.1, 0.2, v.length);
  const angle = (cat ? lerp(22, 42, v.flare) : lerp(8, 24, v.flare)) * DEG;
  const deep = lerp(0.01, 0.026, v.thickness) * (cat ? 1 : 0.8);
  const wide = cat ? tall * 0.86 : Math.min(0.056, Math.max(0.036, tall * 0.3));
  // a cat's: widest at its foot, its sides bowed a little, to a point; a rabbit's: narrow at its foot, widest two
  // fifths up, to a round point
  const half = cat
    ? (s) => (wide / 2) * (1 - s) ** 0.8 * (1 + 0.18 * Math.sin(Math.PI * s))
    : (s) => (wide / 2) * Math.sin(Math.PI * (0.14 + 0.86 * s ** 0.8)) ** 0.6;
  const z = head.c[2] + (cat ? 0.004 : -0.004);
  // (the head's reach there, the same for both: the mean of its two sides)
  const r = (head.reach([Math.sin(angle), Math.cos(angle)], z) + head.reach([-Math.sin(angle), Math.cos(angle)], z)) / 2;
  for (const sideX of [1, -1]) {
    const dir = [sideX * Math.sin(angle), Math.cos(angle)];
    // it stands a little more upright than the head's surface there, and leans a little forward
    const stand = angle * (cat ? 0.7 : 0.55), up = [sideX * Math.sin(stand), Math.cos(stand), 0], out = [sideX * Math.cos(stand), -Math.sin(stand), 0];
    const foot = [head.c[0] + dir[0] * (r - SINK), head.c[1] + dir[1] * (r - SINK), z];
    ear(mesh, { foot, up, out, half, tall: tall + SINK, deep, lean: cat ? 0.12 : 0.05, rows: cat ? 6 : 9, skin, inner: cat ? [0.14, 0.8, 0.6] : [0.12, 0.88, 0.55] });
  }
  return mesh.done();
}

/**
 * A tail on the hips: a tube that goes on from where the spine ends. It starts inside the back at the spine's foot
 * (root: [0, y, z], the skin of the back there, at the top of the seat's cleft) and leaves along the spine's own line
 * there (spine: that line as an angle up from straight back, so about −65° on a standing body: down and back),
 * turned up from it by as much as it lifts; then along a curve in the body's middle plane.
 * kind: 'cat' (long and thin, 30 to 70 cm, its tip curled), 'fox' (bushy, 25 to 50 cm, its tip in the trim colour)
 * or 'puff' (a ball, 7 to 13 cm across).
 * v.length: how long; v.flare: how thick (a cat's 22 to 44 mm across, a fox's 8 to 17 cm at its widest);
 * v.rise: how far it lifts, from hanging down behind the legs (0) to standing up (1).
 * v.sway: how far it drifts to one side as it goes (−1 to 1; above 0 to the wearer's left): it turns that way over
 * its first half and back over its second, a slow S that ends as far aside as a fifth of its length at the most.
 * outside(p): how far a point is outside the skin (under 0: inside). A tail turns away from the body where it would
 * otherwise go through it: a thick one hanging down, past the seat.
 * skinOf(k): the weights of ring k of its line, for a tail that bends along a chain (./swing.js tailSkin); left out,
 * the whole tail is the hips'.
 * → the mesh (sheets' done), with `path` (its line, ring by ring: tailLine's steps and one more) and `radius(s)`
 *   (how thick it is at s from 0 to 1 along that line), for whoever plans its chain; a puff has neither
 */
export function tailOf(body, v, kind, { root, spine = -65 * DEG, outside = null, skinOf = null }) {
  const mesh = sheets({ named: false, weld: true }), hips = [[body.boneIndexOfHuman.hips, 1]];
  const skin = kind !== 'puff' && skinOf ? skinOf : hips;
  const start = [root[0], root[1], root[2] + 0.02]; // 2 cm inside the back, so it comes out through what is worn
  if (kind === 'puff') {
    const R = lerp(0.035, 0.065, (v.length + v.flare) / 2), up = spine + lerp(45, 90, v.rise) * DEG, n = 12, path = [];
    for (let k = 0; k <= n; k++) { const d = (k / n) * 2 * R; path.push([start[0], start[1] + Math.sin(up) * d, start[2] - 0.008 - Math.cos(up) * d]); }
    mesh.tube(path, (s) => R * Math.sqrt(Math.max(0, 1 - (2 * s - 1) ** 2)), { around: 14, skin });
    return mesh.done();
  }
  const cat = kind === 'cat';
  const { long, steps: n } = tailLine(kind, v);
  const R = cat ? lerp(0.011, 0.022, v.flare) : lerp(0.04, 0.085, v.flare);
  // the way it goes, as an angle up from straight back: it leaves along the spine's line turned up by 8° (hanging) to
  // 62° (lifted), and ends hanging straight down or turned right up; a cat's tip curls further
  const slope = tailSlope(kind, v, spine), sway = (v.sway || 0) * 30 * DEG;
  // a cat's: nearly even, a round end; a fox's: thin at its root, widest three fifths along, to a point
  const radius = cat
    ? (s) => R * (1 - 0.2 * s) * (s > 0.95 ? Math.sqrt(Math.max(0, 1 - ((s - 0.95) / 0.05) ** 2)) : 1)
    : (s) => R * (0.3 * (1 - s) + 0.7 * Math.sin(Math.PI * s ** 0.7) ** 0.85);
  const step = long / n, path = [start.slice()];
  let p = start.slice(), turned = 0;
  for (let k = 1; k <= n; k++) {
    const s = (k - 0.5) / n, a = slope(s);
    // clear of the body: it starts inside the back, and by a quarter of its length each ring's middle is as far
    // outside the skin as the ring is wide. A step that would leave it nearer is turned toward straight back, 6° at
    // a time and no further than that, and the steps after it keep most of the turn
    const need = lerp(-0.03, radius(k / n) + 0.004, Math.min(1, (k / n) / TAIL_CLEAR));
    let q = null;
    for (let turn = turned * 0.8; ; turn += 6 * DEG) {
      const b = Math.min(a + turn, Math.max(a, 5 * DEG)), yaw = sway * Math.sin(Math.PI * s), flat = Math.cos(yaw) * step;
      q = [p[0] + Math.sin(yaw) * step, p[1] + Math.sin(b) * flat, p[2] - Math.cos(b) * flat];
      if (!outside || outside(q) >= need || b < a + turn) { turned = b - a; break; }
    }
    p = q;
    path.push(p);
  }
  if (cat) mesh.tube(path, radius, { around: 8, skin });
  else {
    // its tip, the last quarter, on rings of its own so the colour changes on a line
    const cut = Math.round(n * 0.74);
    mesh.tube(path.slice(0, cut + 1), (s) => radius((s * cut) / n), { around: 10, skin });
    mesh.tube(path.slice(cut), (s) => radius((cut + s * (n - cut)) / n), { around: 10, skin: typeof skin === 'function' ? (k) => skin(cut + k) : skin, trim: () => 0 });
  }
  return { ...mesh.done(), path, radius };
}

// how steep a cat's or a fox's line is at s from 0 to 1 along it, as an angle up from straight back (tailOf)
function tailSlope(kind, v, spine) {
  const cat = kind === 'cat', curl = cat ? 55 * DEG : 0;
  const from = spine + (cat ? lerp(8, 62, v.rise) : lerp(12, 72, v.rise)) * DEG, to = (cat ? lerp(-85, 120, v.rise) : lerp(-78, 95, v.rise)) * DEG;
  // (it leaves the body before it turns: the turn comes on along it)
  return (s) => { const c = Math.max(0, (s - 0.68) / 0.32); return lerp(from, to, s ** 1.4) + curl * c * c; };
}

/**
 * How far along its line a cat's or a fox's tail is clear of the body: tailOf turns the line so that from here on
 * each ring's middle is as far outside the skin, and outside what is worn, as the ring is wide and 4 mm more.
 */
export const TAIL_CLEAR = 0.25;

/**
 * A cat's or a fox's line, from the recipe's values alone: how long it is (metres), in how many steps it is made,
 * the first step that is clear of the body (the first at or past TAIL_CLEAR of the line), and which way it stands,
 * from its root to its tip, in degrees up from straight back (`lie`). A chain along it is planned from these, so it is
 * the same on every body and over every outfit.
 */
export function tailLine(kind, v) {
  const cat = kind === 'cat', steps = cat ? 22 : 16;
  const slope = tailSlope(kind, v, -65 * DEG);
  let up = 0, back = 0;
  for (let k = 1; k <= steps; k++) { const a = slope((k - 0.5) / steps); up += Math.sin(a); back += Math.cos(a); }
  return { long: cat ? lerp(0.3, 0.7, v.length) : lerp(0.25, 0.5, v.length), steps, clear: Math.ceil(steps * TAIL_CLEAR), lie: Math.round(Math.atan2(up, back) / DEG) };
}

/**
 * Glasses on the head: two rims round the eyes, a bridge over the nose between them, and an arm from each rim's
 * outer side back along the head to the ear, where it ends in the ear's root. Sized by the face they are made on:
 * the eyes of this body are wide, half the face's half width from its middle, so each lens is too.
 * kind: 'round' (an ellipse) or 'square' (a rectangle with round corners).
 * v.length: how wide a lens is (0.54 to 0.72 of the face's half width at the temples: 4.8 to 6.5 cm on Spec);
 * v.flare: how tall it is for its width (0.6 to 1); v.thickness: how thick the rims are (2 to 4.8 mm across);
 * v.rise: how high they sit (8 mm under the eyes' middle to 8 mm over it);
 * v.fit: how far they stand off the face (3 to 15 mm between the rims and whatever is furthest forward behind them);
 * v.lens: 'none' (frames alone) or 'solid' (a flat lens in each rim, in the trim colour whatever the trim's width
 * (./bake.js partLooks): not see-through, since an item's material is not).
 * The two lenses lie in planes turned back at their outer sides as the face is, and stand clear of whatever of the
 * face, the lashes and the brows is behind them: of the face they are made on (a pin follows its bone alone, so a
 * face reshaped afterwards is not followed).
 */
export function glassesOf(body, v, kind) {
  const head = headOf(body), H = body.headPoints, skin = [[head.bone, 1]];
  const mesh = sheets({ named: false, weld: true });
  const W = head.reach([1, 0], head.hi[2] - 0.05, 0.012);
  const cx = 0.5 * W, cy = head.eyeY - 0.005 + lerp(-0.008, 0.008, v.rise ?? 0.5);
  const hw = W * lerp(0.27, 0.36, v.length), hh = hw * lerp(0.6, 1, v.flare);
  const r = lerp(0.001, 0.0024, v.thickness), n = kind === 'square' ? 4.5 : 2;
  // (Powers, sines and the like are left to each JavaScript engine to approximate, and V8's and JavaScriptCore's
  // differ in a last digit now and then: here that showed in a dark lens's normals, so the glasses were not the same
  // bytes in a browser and in the Mac app. What they give is rounded to a millionth of a micrometre before it is
  // used, which both engines round the same way but for a chance in a million or so a number.)
  const steady = (x) => Math.round(x * 1e12) / 1e12;
  // the outline, round the lens from its outer side up over its top: [across, up] from its middle
  const outline = (t, scale = 1) => {
    const a = 2 * Math.PI * t, c = steady(Math.cos(a)), s = steady(Math.sin(a));
    return [scale * hw * Math.sign(c) * steady(Math.abs(c) ** (2 / n)), scale * hh * Math.sign(s) * steady(Math.abs(s) ** (2 / n))];
  };
  // how far across the outline is at a height (a share of its half height): where the bridge and the arms leave it
  const acrossAt = (up) => hw * steady((1 - steady(Math.abs(up) ** n)) ** (1 / n));

  // the lens's plane: turned back at its outer side by eight tenths of the face's own slope there (22° at most),
  // and its stand-off, and the rim's half thickness, in front of everything behind the lens and 4 mm round it
  let zin = -Infinity, zout = -Infinity;
  const behind = [];
  for (let i = 0; i < H.length; i += 3) {
    const u = Math.abs(H[i]) - cx, w = H[i + 1] - cy;
    if (Math.abs(u) > hw + 0.004 || Math.abs(w) > hh + 0.004 || H[i + 2] < head.c[2]) continue;
    behind.push(u, H[i + 2]);
    if (u < 0) zin = Math.max(zin, H[i + 2]); else zout = Math.max(zout, H[i + 2]);
  }
  if (!behind.length) { zin = zout = head.hi[2]; behind.push(0, head.hi[2]); }
  const tilt = steady(Math.min(22 * DEG, Math.max(0, Math.atan2(zin - zout, hw) * 0.8))), tan = steady(Math.tan(tilt));
  const cosT = steady(Math.cos(tilt)), sinT = steady(Math.sin(tilt));
  let z0 = -Infinity;
  for (let i = 0; i < behind.length; i += 2) z0 = Math.max(z0, behind[i + 1] + tan * behind[i]);
  z0 += lerp(0.003, 0.015, v.fit ?? 1 / 6) + r;
  // a point of one lens's plane: `across` from its middle toward its outer side, `up`, on side s (1: the wearer's left)
  const at = (s, across, up) => [s * (cx + across * cosT), cy + up, z0 - across * sinT];

  const N = 28;
  for (const s of [1, -1]) {
    const face = [s * sinT, 0, cosT];
    const rim = [];
    for (let k = 0; k <= N; k++) { const [a, b] = outline(k / N); rim.push(at(s, a, b)); }
    mesh.tube(rim, r, { around: 6, side: face, skin, closed: true });
    if (v.lens === 'solid') {
      const rows = [1, 0.5, 0.01].map((scale) => Array.from({ length: N + 1 }, (_, k) => { const [a, b] = outline(k / N, scale); return { p: at(s, a, b), skin, trim: 0, st: [hw + a, hh + b] }; }));
      mesh.grid(rows, 2 * hw, 2 * hh, face);
    }
    // the arm: from the rim's outer side, out to the head's side at its widest between there and the ear, and
    // straight back to the ear's root; a blade, taller than it is thick
    const yh = 0.45 * hh, from = at(s, acrossAt(0.45) + r, yh);
    const sideAt = (z) => { let m = 0; for (let i = 0; i < H.length; i += 3) if (Math.abs(H[i + 1] - (cy + yh)) < 0.01 && Math.abs(H[i + 2] - z) < 0.008 && Math.abs(H[i]) > m) m = Math.abs(H[i]); return m; };
    // the ear: the head's widest place at this height in its back half, and going forward from there, where its
    // side has come 12 mm back in: the ear's root (no ear found: over the head's joint)
    let ear = body.joints.head?.[2] ?? head.c[2], most = 0, mostAt = null;
    for (let z = head.lo[2] + 0.03; z <= head.c[2] + 0.03; z += 0.0025) { const w = sideAt(z); if (w > most) { most = w; mostAt = z; } }
    if (mostAt != null) for (let z = mostAt; z <= head.c[2] + 0.05; z += 0.0025) if (sideAt(z) < most - 0.012) { ear = z - 0.0025; break; }
    let widest = 0;
    for (let z = ear + 0.012; z < from[2]; z += 0.006) widest = Math.max(widest, sideAt(z));
    const out = Math.max(widest, Math.abs(from[0])) + 0.004;
    const hinge = [s * out, cy + yh, from[2] - Math.max(0.006, (out - Math.abs(from[0])) * 0.9)];
    const end = [s * (sideAt(ear + 0.015) + 0.002), cy + yh - 0.004, ear - 0.006];
    const arm = [from, hinge, [lerp(hinge[0], end[0], 0.5), lerp(hinge[1], end[1], 0.5), lerp(hinge[2], end[2], 0.5)], end];
    mesh.tube(arm, r * 0.9, { around: 6, side: [0, 1, 0], skin, squash: [1.6, 0.7] });
  }
  // the bridge: from one rim's inner side to the other's, a little above their middles, arched up and forward
  const yb = 0.3 * hh, inner = acrossAt(0.3) + r * 0.5, a = at(1, -inner, yb), b = at(-1, -inner, yb), bridge = [];
  for (let k = 0; k <= 6; k++) { const t = k / 6, arch = steady(Math.sin(Math.PI * t)); bridge.push([lerp(a[0], b[0], t), a[1] + 0.003 * arch, a[2] + 0.002 * arch]); }
  mesh.tube(bridge, r, { around: 6, side: [0, 1, 0], skin });
  return mesh.done();
}
