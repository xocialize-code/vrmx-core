// Small made meshes (./neckwear.js, ./pins.js): a few sheets and tubes, each a grid of points, laid side by side on
// one picture at the cloth's own size. What comes back is what build.js lathePart takes:
// { verts: [{ p, uv, skin, trim, edges? }], tris, weld? }.

import { hypot } from '../math.js';

const GAP = 0.004; // between the sheets' rectangles on the picture (metres)

/**
 * A mesh under way.
 *   grid(points, w, h, out): a sheet of rows × columns of points ({ p, skin, st?, trim? }), its UVs a rectangle
 *     w × h metres, its triangles wound so its faces look along `out` (null: as the grid is laid out, rows then
 *     columns, which is outward for a tube). A point's place in the rectangle is its `st` (metres from the
 *     rectangle's corner) when it has one, as for a sheet that narrows; else by its row and column. Its `trim` is how
 *     far it is from where trim is painted (0: on it; left out: far from any).
 *   tube(path, radius, opts): a tube round a line of points, see below.
 *   done(): the mesh.
 * named false: the mesh has the one edge a made part has when it names none (its trim's, build.js lathePart);
 * true: it names its edges, and has none.
 */
export function sheets({ named = true, weld = false } = {}) {
  const verts = [], tris = [];
  let x = 0, tall = 0;
  const mesh = {
    grid(points, w, h, out = [0, 0, 1]) {
      const rows = points.length, cols = points[0].length, base = verts.length;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const q = points[r][c], st = q.st || [(c / (cols - 1)) * w, (r / (rows - 1)) * h];
        verts.push({ p: q.p, skin: q.skin, trim: q.trim ?? 1, ...(named ? { edges: {} } : {}), uv: [x + st[0], st[1]] });
      }
      let same = true;
      if (out) {
        // which way the grid's faces look as it is laid out: by the sum of its faces' own
        const P = (r, c) => points[r][c].p, n = [0, 0, 0];
        for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
          const a = P(r, c), b = P(r, c + 1), d = P(r + 1, c);
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
          n[0] += u[1] * v[2] - u[2] * v[1]; n[1] += u[2] * v[0] - u[0] * v[2]; n[2] += u[0] * v[1] - u[1] * v[0];
        }
        // (lathePart's normals are (c − b) × (a − b) of a triangle [a, b, c]: the same side as (b − a) × (c − a))
        same = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0;
      }
      for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
        const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
        if (same) tris.push([a, b, d], [b, e, d]); else tris.push([a, d, b], [b, d, e]);
      }
      x += w + GAP; tall = Math.max(tall, h);
    },
    /**
     * A tube round a line: path [[x, y, z] …] (its middle, ring by ring), radius(s) at s from 0 to 1 along it (a
     * number for the same all along), opts.around (points round it), opts.side (a direction across the line its
     * first point round lies in), opts.skin (every point's, or (ring index) → that ring's), opts.trim(s) (as a
     * point's trim), opts.closed (the line is a loop: its last ring is its first), opts.squash ([across `side`,
     * across the other way]: an oval).
     */
    tube(path, radius, { around = 8, side = [1, 0, 0], skin, trim = null, closed = false, squash = [1, 1] } = {}) {
      const n = path.length, along = [0];
      for (let k = 1; k < n; k++) along.push(along[k - 1] + hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1], path[k][2] - path[k - 1][2]));
      const total = along[n - 1] || 1, rOf = typeof radius === 'function' ? radius : () => radius;
      let widest = 0;
      const points = path.map((c, k) => {
        const a = path[closed ? (k - 1 + n - 1) % (n - 1) : Math.max(0, k - 1)], b = path[closed ? (k + 1) % (n - 1) : Math.min(n - 1, k + 1)];
        let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const tl = hypot(...t) || 1; t = t.map((q) => q / tl);
        const dot = side[0] * t[0] + side[1] * t[1] + side[2] * t[2];
        let n1 = [side[0] - dot * t[0], side[1] - dot * t[1], side[2] - dot * t[2]];
        const l1 = hypot(...n1) || 1; n1 = n1.map((q) => q / l1);
        const n2 = [t[1] * n1[2] - t[2] * n1[1], t[2] * n1[0] - t[0] * n1[2], t[0] * n1[1] - t[1] * n1[0]];
        const s = along[k] / total, r = Math.max(0, rOf(s)), tr = trim ? trim(s) : 1;
        const sk = typeof skin === 'function' ? skin(k) : skin;
        widest = Math.max(widest, r);
        return Array.from({ length: around + 1 }, (_, i) => {
          const th = (i / around) * 2 * Math.PI, cs = Math.cos(th) * r * squash[0], sn = Math.sin(th) * r * squash[1];
          return { p: [c[0] + cs * n1[0] + sn * n2[0], c[1] + cs * n1[1] + sn * n2[1], c[2] + cs * n1[2] + sn * n2[2]], skin: sk, trim: tr, st: [i / around, along[k]] };
        });
      });
      // its picture: as wide as it is round at its widest, as tall as it is long
      const round = 2 * Math.PI * widest * Math.max(...squash) || 0.001;
      for (const ring of points) for (const q of ring) q.st = [q.st[0] * round, q.st[1]];
      mesh.grid(points, round, total, null);
    },
    done() {
      const wide = x - GAP;
      for (const q of verts) q.uv = [q.uv[0] / wide, q.uv[1] / tall];
      return { verts, tris, ...(weld ? { weld: true } : {}) };
    },
  };
  return mesh;
}
