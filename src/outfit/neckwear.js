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

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const GAP = 0.004; // between the sheets' rectangles on the UV sheet (metres)

// A mesh under way. grid(points, w, h, out): a sheet of rows × columns of points ({ p, skin, st }), its UVs a
// rectangle w × h metres, its triangles wound so its faces look along `out`. A point's place in the rectangle is its
// `st` (metres from the rectangle's corner) when it has one, as for a sheet that narrows; else by its row and column.
function sheets() {
  const verts = [], tris = [];
  let x = 0, tall = 0;
  return {
    grid(points, w, h, out = [0, 0, 1]) {
      const rows = points.length, cols = points[0].length, base = verts.length;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const st = points[r][c].st || [(c / (cols - 1)) * w, (r / (rows - 1)) * h];
        verts.push({ p: points[r][c].p, skin: points[r][c].skin, trim: 1, edges: {}, uv: [x + st[0], st[1]] });
      }
      // which way the grid's faces look as it is laid out: by the sum of its faces' own
      const P = (r, c) => points[r][c].p, n = [0, 0, 0];
      for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
        const a = P(r, c), b = P(r, c + 1), d = P(r + 1, c);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        n[0] += u[1] * v[2] - u[2] * v[1]; n[1] += u[2] * v[0] - u[0] * v[2]; n[2] += u[0] * v[1] - u[1] * v[0];
      }
      // (lathePart's normals are (c − b) × (a − b) of a triangle [a, b, c]: the same side as (b − a) × (c − a))
      const same = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0;
      for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
        const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
        if (same) tris.push([a, b, d], [b, e, d]); else tris.push([a, d, b], [b, d, e]);
      }
      x += w + GAP; tall = Math.max(tall, h);
    },
    done() {
      const wide = x - GAP;
      for (const q of verts) q.uv = [q.uv[0] / wide, q.uv[1] / tall];
      return { verts, tris };
    },
  };
}

// A knot: a little block standing off the chest, wider at its top than its bottom, closed over its top and bottom.
// at: its middle [x, y]; z: the chest there, and `over` what it stands on besides (a blade's top, a bow's loops).
// Five columns (back, front corner, middle, front corner, back) by five rows (a row tucked back at the top, three
// down its face, a row tucked back at the bottom). It lies on the chest's slope: each row stands on the chest at its
// own height (under the pit of the neck the chest comes 3 cm forward in 2 cm down), as far forward as the chest is
// anywhere across it (the pit of the neck is a hollow, and a neckline's cloth comes up beside it: taken at its
// middle alone, a knot's sides were up to 2 cm inside the cloth, measured).
const KNOT_COLS = [-1, -0.82, 0, 0.82, 1];
function knot(mesh, front, { at, z, top, bottom, tall, proud, skin, over = 0 }) {
  const rows = [[tall / 2 + 0.001, 0, top * 0.9], [tall / 2, 1, top], [0, 1.08, (top + bottom) / 2], [-tall / 2, 1, bottom], [-tall / 2 - 0.001, 0, bottom * 0.9]];
  const points = rows.map(([dy, out, wide]) => {
    let most = -Infinity;
    for (const s of KNOT_COLS) { const f = front.z(at[0] + (s * wide) / 2, at[1] + dy); if (f != null) most = Math.max(most, f); }
    const base = (most > -Infinity ? most : z) + over;
    return KNOT_COLS.map((s) => {
      const side = Math.abs(s) === 1, f = side ? 0 : (s === 0 ? 1 : 0.86) * out;
      return { p: [at[0] + (s * wide) / 2, at[1] + dy, base - 0.001 - over + f * (proud + 0.001 + over)], skin };
    });
  });
  // its place in its rectangle by how far it is along the cloth, across its middle row and down its middle column: as
  // the knot is made, whatever the chest it stands on (so its picture is the same on every body)
  const made = rows.map(([dy, out, wide]) => KNOT_COLS.map((s) => [(s * wide) / 2, dy, (Math.abs(s) === 1 ? 0 : (s === 0 ? 1 : 0.86) * out) * (proud + 0.001 + over)]));
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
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
  return rows.map(({ y, x0, x1 }) => {
    let z = -Infinity;
    for (let c = 0; c < cols; c++) { const f = front.z(lerp(x0, x1, c / (cols - 1)), y); if (f != null) z = Math.max(z, f); }
    if (z === -Infinity) z = front.z((x0 + x1) / 2, y) ?? zPrev;
    z = Math.max(z, zPrev - LEAN * Math.abs(yPrev - y));
    zPrev = z; yPrev = y;
    const s = skin || front.skin([(x0 + x1) / 2, y, z]);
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
  const face = [], back = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, x = at[0] + side * u * long, droop = -0.1 * long * u * u, h = half(u);
    const rowF = [], rowB = [];
    for (let j = 0; j <= NV; j++) {
      const t = (2 * j) / NV - 1, y = at[1] + droop + t * h;
      // flat against the chest where the knot is, standing a little off it toward its end (a loop is stiff)
      const base = Math.max(front.z(x, y) ?? z, z - 0.004) + 0.001;
      const rim = Math.abs(t) === 1 || i === NU;
      const out = rim ? 0.0025 : 0.0025 + puff * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7 * (1 - t * t);
      // (its place in its rectangle at the cloth's own size: the loop narrows to its knot)
      const st = [tall / 2 + t * h, u * long];
      rowF.push({ p: [x, y, base + out], skin, st });
      rowB.push({ p: [x, y, base + (rim ? 0.0025 : 0)], skin, st });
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
