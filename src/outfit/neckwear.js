// Neckwear that is made, not cut from the skin (./build.js makeGarment): a tie and a bow, our own shapes.
//
// Each is a few small sheets placed on the front of the chest: on the skin, or on the cloth worn under it. `front`
// says where that is (build.js chestFront): front.z(x, y) the front of the chest there with the gap the cloth keeps
// from it, front.skin(p) the weights of the skin nearest a point, front.knot the place of the knot (x is 0).
//
// A tie is a knot and a blade: no loop round the neck (a collar is part of the garment under it, and a loop would
// have to be cleared outside it). The blade lies on the chest down to its furthest point forward and hangs from
// there, leaning back a little; each of its rows moves with the skin behind its middle, so it bends with the back and
// does not twist. A bow is a knot, a loop to each side and, when asked for, two tails; it moves as one with the skin
// behind its knot.
//
// What comes back is what build.js lathePart takes: { verts: [{ p, uv, skin, trim, edges }], tris }. Neither has an
// edge for trim (`edges` is empty, `trim` far from any). The UVs are each sheet's own rectangle, side by side, at the
// cloth's own size, so a baked pattern is as fine on every sheet.

import { sheets } from './sheets.js';
import { hypot } from '../math.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// Sewn cloth has folds and edges narrower than the rows and points of these sheets are apart: a ridge of a shirt came
// through a tie between two of its rows, the edge of a neckline through a knot. So the front is asked every FOLD as
// well, and where it stands before the sheet's face by more than FLAT, the sheet goes out over it. (The front is the
// skin or the cloth and the gap to it: a smooth chest is hardly ever that far before a face, so what lies on one is
// where it was.)
const FOLD = 0.003, FLAT = 0.001;
// at a height: how far the front stands before the face of a sheet that lies at z, across x0 to x1; 0: nowhere.
// deep(s): how far the face is before z there, s from -1 to 1
function before(front, x0, x1, y, z, deep) {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / FOLD));
  let most = 0;
  for (let k = 0; k <= n; k++) { const f = front.z(lerp(x0, x1, k / n), y), at = z + deep((2 * k) / n - 1); if (f != null && f - at > FLAT) most = Math.max(most, f - at); }
  return most;
}
// between two rows { y, x0, x1 } that lie at za and zb: → where they must lie for the front between them to be behind
// the sheet. The row further back comes forward alone where that is enough (a neckline's edge, one row in the pit of
// the neck and one on the cloth), else both do (a fold between two rows on the same cloth).
function clearBetween(front, a, b, za, zb, deep) {
  const n = Math.ceil(Math.abs(a.y - b.y) / FOLD);
  let both = 0, alone = 0, far = Math.max(za, zb);
  for (let k = 1; k < n; k++) {
    const t = k / n, z = lerp(za, zb, t), out = before(front, lerp(a.x0, b.x0, t), lerp(a.x1, b.x1, t), lerp(a.y, b.y, t), z, deep);
    if (!out) continue;
    both = Math.max(both, out); far = Math.max(far, z + out); alone = Math.max(alone, out / (za < zb ? 1 - t : t));
  }
  if (!both) return [za, zb];
  return Math.min(za, zb) + alone > far + 1e-9 ? [za + both, zb + both] : za < zb ? [za + alone, zb] : [za, zb + alone];
}

// A knot: a little block standing off the chest, wider at its top than its bottom, closed over its top and bottom.
// at: its middle [x, y]; z: the chest there, and `over` what it stands on besides (a blade's top, a bow's loops).
// Five columns (back, front corner, middle, front corner, back) by five rows (a row tucked back at the top, three
// down its face, a row tucked back at the bottom). It lies on the chest's slope: each row stands on the chest at its
// own height (under the pit of the neck the chest comes 3 cm forward in 2 cm down), as far forward as the chest is
// anywhere across it (the pit of the neck is a hollow, and a neckline's cloth comes up beside it: taken at its
// middle alone, a knot's sides were up to 2 cm inside the cloth, measured).
const FRONT = 0.82, KNOT_COLS = [-1, -FRONT, 0, FRONT, 1];
function knot(mesh, front, { at, z, top, bottom, tall, proud, skin, over = 0 }) {
  const rows = [[tall / 2 + 0.001, 0, top * 0.9], [tall / 2, 1, top], [0, 1.08, (top + bottom) / 2], [-tall / 2, 1, bottom], [-tall / 2 - 0.001, 0, bottom * 0.9]];
  const bases = rows.map(([dy, , wide]) => {
    let most = -Infinity;
    for (const s of KNOT_COLS) { const f = front.z(at[0] + (s * wide) / 2, at[1] + dy); if (f != null) most = Math.max(most, f); }
    return most > -Infinity ? most : z;
  });
  // (the two rows that are tucked back go with the row they are tucked behind)
  const was = bases.slice(), face = rows.map(([dy, , wide]) => ({ y: at[1] + dy, x0: at[0] - (FRONT * wide) / 2, x1: at[0] + (FRONT * wide) / 2 }));
  const deep = (s) => (1 - 0.14 * Math.abs(s)) * (proud + 0.001 + over) - 0.001;
  for (const r of [1, 2, 3]) bases[r] += before(front, face[r].x0, face[r].x1, face[r].y, bases[r], deep);
  for (const r of [1, 2]) [bases[r], bases[r + 1]] = clearBetween(front, face[r], face[r + 1], bases[r], bases[r + 1], deep);
  bases[0] += bases[1] - was[1]; bases[4] += bases[3] - was[3];
  const points = rows.map(([dy, out, wide], r) => {
    const base = bases[r] + over;
    return KNOT_COLS.map((s) => {
      const side = Math.abs(s) === 1, f = side ? 0 : (s === 0 ? 1 : 0.86) * out;
      return { p: [at[0] + (s * wide) / 2, at[1] + dy, base - 0.001 - over + f * (proud + 0.001 + over)], skin };
    });
  });
  // its place in its rectangle by how far it is along the cloth, across its middle row and down its middle column: as
  // the knot is made, whatever the chest it stands on (so its picture is the same on every body)
  const made = rows.map(([dy, out, wide]) => KNOT_COLS.map((s) => [(s * wide) / 2, dy, (Math.abs(s) === 1 ? 0 : (s === 0 ? 1 : 0.86) * out) * (proud + 0.001 + over)]));
  const far = (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const across = [0], downs = [0];
  for (let c = 1; c < KNOT_COLS.length; c++) across.push(across[c - 1] + far(made[2][c], made[2][c - 1]));
  for (let r = 1; r < made.length; r++) downs.push(downs[r - 1] + far(made[r][2], made[r - 1][2]));
  points.forEach((row, r) => row.forEach((q, c) => { q.st = [across[c], downs[r]]; }));
  mesh.grid(points, across.at(-1), downs.at(-1));
}

// A strip that lies on the chest and hangs from its furthest point forward: rows from the top down, each flat across
// (as far forward as the chest is anywhere under it) and no further back than a plumb line from the row above, less a
// lean. rows: [{ y, x0, x1 }] (its two edges at that height); cols: points across; lift: how far its middle stands
// off its edges (a soft roll across it).
const LEAN = 0.12; // how far back a hanging strip may go for each unit it goes down
function draped(front, rows, { cols = 5, lift = 0.0015, skin = null } = {}) {
  let zPrev = -Infinity, yPrev = rows[0].y;
  const zs = [], deep = (s) => lift * (1 - s * s);
  rows.forEach((row, r) => {
    const { y, x0, x1 } = row;
    let z = -Infinity;
    for (let c = 0; c < cols; c++) { const f = front.z(lerp(x0, x1, c / (cols - 1)), y); if (f != null) z = Math.max(z, f); }
    if (z === -Infinity) z = front.z((x0 + x1) / 2, y) ?? zPrev;
    z = Math.max(z, zPrev - LEAN * Math.abs(yPrev - y));
    z += before(front, x0, x1, y, z, deep);
    if (r > 0) [zs[r - 1], z] = clearBetween(front, rows[r - 1], row, zPrev, z, deep);
    zs.push(z);
    zPrev = z; yPrev = y;
  });
  return rows.map(({ y, x0, x1 }, r) => {
    const z = zs[r], s = skin || front.skin([(x0 + x1) / 2, y, z]);
    return Array.from({ length: cols }, (_, c) => {
      const t = c / (cols - 1);
      return { p: [lerp(x0, x1, t), y, z + lift * (1 - (2 * t - 1) ** 2)], skin: s };
    });
  });
}
// A sheet's points given their place in its rectangle by where they are, seen from the front: so a sheet that narrows
// keeps the cloth's size in its picture. → [width, height] of the rectangle
function flat(sheet) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const row of sheet) for (const q of row) { x0 = Math.min(x0, q.p[0]); x1 = Math.max(x1, q.p[0]); y0 = Math.min(y0, q.p[1]); y1 = Math.max(y1, q.p[1]); }
  for (const row of sheet) for (const q of row) q.st = [q.p[0] - x0, y1 - q.p[1]];
  return [x1 - x0, y1 - y0];
}

/**
 * A tie: a knot, and a blade from under it that widens to its widest a little above its end and comes to a point.
 * v.length: how far down it reaches (12 to 44 cm from the knot); v.flare: its widest (4 to 9 cm).
 */
export function tieOf(front, v) {
  const mesh = sheets(), [kx, ky] = front.knot;
  const long = lerp(0.12, 0.44, v.length), wide = lerp(0.04, 0.09, v.flare), neck = 0.022;
  const point = wide * 0.55, top = ky - 0.012, end = top - long;
  // the blade: rows a centimetre or so apart down to where the point starts, then the point's
  const n = Math.max(3, Math.round((long - point) / 0.012)), rows = [];
  for (let r = 0; r <= n; r++) {
    const t = r / n, y = lerp(top, end + point, t), half = lerp(neck, wide, t) / 2;
    rows.push({ y, x0: kx - half, x1: kx + half });
  }
  for (let r = 1; r <= 3; r++) {
    const t = r / 3, half = (wide / 2) * (1 - t) + 0.0005 * t;
    rows.push({ y: lerp(end + point, end, t), x0: kx - half, x1: kx + half });
  }
  const blade = draped(front, rows);
  mesh.grid(blade, ...flat(blade));
  // the knot over the blade's top
  const z = front.z(kx, ky) ?? 0;
  knot(mesh, front, { at: [kx, ky], z, top: 0.034, bottom: 0.024, tall: 0.03, proud: 0.011, skin: front.skin([kx, ky, z]) });
  return mesh.done();
}

// One loop of a bow: a wing from the knot's side out to a blunt end, pinched at the knot, full near its end; its face stands off the chest (most in its middle), and a flat back closes it. side: -1 or 1.
function loop(mesh, front, { at, z, side, long, tall, puff, skin }) {
  const NU = 8, NV = 4;
  // its outline: pinched to a third at the knot, full four fifths of the way out, then a blunt end with round corners
  const half = (u) => (tall / 2) * (u < 0.8 ? 0.32 + 0.68 * Math.sin((Math.PI / 2) * (u / 0.8)) ** 1.3 : Math.sqrt(1 - 0.55 * ((u - 0.8) / 0.2) ** 2));
  // flat against the chest where the knot is, standing a little off it toward its end (a loop is stiff)
  const cols = Array.from({ length: NU + 1 }, (_, i) => { const u = i / NU, h = half(u), mid = at[1] - 0.1 * long * u * u; return { x: at[0] + side * u * long, y0: mid - h, y1: mid + h }; });
  const lies = cols.map(({ x, y0, y1 }) => Array.from({ length: NV + 1 }, (_, j) => Math.max(front.z(x, lerp(y0, y1, j / NV)) ?? z, z - 0.004)));
  const rim = (i, j) => j === 0 || j === NV || i === NU;
  const outs = cols.map((_, i) => Array.from({ length: NV + 1 }, (_, j) => { const t = (2 * j) / NV - 1; return rim(i, j) ? 0.0025 : 0.0025 + puff * Math.sin(Math.PI * Math.min(1, (i / NU) * 1.15)) ** 0.7 * (1 - t * t); }));
  // (and each of its cells out over what stands before its face there)
  const faceAt = (i, j) => lies[i][j] + 0.001 + outs[i][j];
  const more = lies.map((row) => row.map(() => 0));
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = cols[i], b = cols[i + 1], corners = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]];
    const nu = Math.ceil(Math.abs(b.x - a.x) / FOLD), nv = Math.ceil(Math.max(a.y1 - a.y0, b.y1 - b.y0) / NV / FOLD);
    let out = 0;
    for (let p = 0; p <= nu; p++) for (let q = 0; q <= nv; q++) {
      const s = p / nu, t = q / nv, w = (j + t) / NV;
      const f = front.z(lerp(a.x, b.x, s), lerp(lerp(a.y0, b.y0, s), lerp(a.y1, b.y1, s), w));
      const l = lerp(lerp(faceAt(i, j), faceAt(i, j + 1), t), lerp(faceAt(i + 1, j), faceAt(i + 1, j + 1), t), s);
      if (f != null && f - l > FLAT) out = Math.max(out, f - l);
    }
    for (const [c, d] of corners) more[c][d] = Math.max(more[c][d], out);
  }
  const face = [], back = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, x = at[0] + side * u * long, droop = -0.1 * long * u * u, h = half(u);
    const rowF = [], rowB = [];
    for (let j = 0; j <= NV; j++) {
      const t = (2 * j) / NV - 1, y = at[1] + droop + t * h;
      const base = lies[i][j] + more[i][j] + 0.001;
      const out = outs[i][j];
      // (its place in its rectangle at the cloth's own size: the loop narrows to its knot)
      const st = [tall / 2 + t * h, u * long];
      rowF.push({ p: [x, y, base + out], skin, st });
      rowB.push({ p: [x, y, base + (rim(i, j) ? 0.0025 : 0)], skin, st });
    }
    face.push(rowF); back.push(rowB);
  }
  mesh.grid(face, tall, long);
  mesh.grid(back, tall, long, [0, 0, -1]);
}

/**
 * A bow: a knot, a loop to each side and, with v.tails over 0, a tail hanging from under each.
 * v.length: how wide it is over all (7 to 20 cm); v.flare: how tall its loops are for their length; v.tails: how
 * long its tails are (to 14 cm).
 */
export function bowOf(front, v) {
  const mesh = sheets(), [kx, ky] = front.knot;
  const over = lerp(0.07, 0.2, v.length), k = Math.min(0.026, Math.max(0.014, over * 0.16)), long = (over - k) / 2;
  const tall = long * lerp(0.6, 1.2, v.flare), puff = Math.min(0.02, tall * 0.3);
  const z = front.z(kx, ky) ?? 0, skin = front.skin([kx, ky, z]);
  const tails = clamp01(v.tails ?? 0);
  if (tails > 0) {
    // each tail from under the knot, down and out, widening, its end cut on a slant (the outer side longer)
    const reach = lerp(0.03, 0.14, tails), n = Math.max(2, Math.round(reach / 0.012)), slope = 0.42;
    for (const side of [-1, 1]) {
      const rows = [];
      for (let r = 0; r <= n; r++) {
        const t = r / n, y = ky - 0.004 - t * reach, mid = kx + side * (0.004 + slope * t * reach), w = lerp(k * 0.8, k * 1.5, t);
        rows.push({ y, x0: mid - w / 2, x1: mid + w / 2 });
      }
      const sheet = draped(front, rows, { cols: 3, lift: 0.001, skin });
      // the slanted end: the outer corner of the last row a little lower
      const last = sheet[sheet.length - 1], outer = side > 0 ? last.length - 1 : 0;
      last[outer].p[1] -= k * 0.7;
      last[1].p[1] -= k * 0.35;
      // (and no further back than the chest is where they now are)
      for (const q of [last[outer], last[1]]) q.p[2] = Math.max(q.p[2], front.z(q.p[0], q.p[1]) ?? q.p[2]);
      mesh.grid(sheet, ...flat(sheet));
    }
  }
  for (const side of [-1, 1]) loop(mesh, front, { at: [kx + (side * k) / 2 * 0.7, ky], z, side, long: long + k * 0.15, tall, puff, skin });
  knot(mesh, front, { at: [kx, ky], z, over: 0.002, top: k, bottom: k, tall: Math.max(0.016, Math.min(0.03, tall * 0.42)), proud: puff * 0.55 + 0.006, skin });
  return mesh.done();
}
