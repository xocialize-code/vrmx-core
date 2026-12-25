// Rows of thread on a garment (the look's `stitch`): along its hems and other free edges, and beside its seams.
//
// A garment made from values is one closed skin with no seams of its own, so the lines a tailor would sew are found on
// it (seamLines): down the sides, along the shoulder and under the arm, round the armhole, down the outside and the
// inside of a leg and up the middle of trousers. They are read off the cloth's own rest shape, so they follow a longer
// hem, a looser fit or another body. Where such a line runs, the cloth has a thin dark line and the thread beside it.
//
// Same input, same bytes, as ./bake.js promises: only + − × ÷, Math.sqrt, floor, min, max and comparisons.
//
//   seamLines(part) → the part's seams, each a few numbers for every vertex, or [] (part.seams says which it has)
//   threadOf(look, trim?) → the thread's colour while the look names none
//   stitchesOn(part, look, { line, past }) → what the bake asks at each texel, or null
//   stitch(out, kind, length, t, f, period, tri) → how much of a texel one row of thread covers

import { STITCH_LENGTH } from './families.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const hex = (h) => [1, 3, 5].map((i) => parseInt((h || '#808080').slice(i, i + 2), 16) / 255);
const cover = (d, tri) => clamp01(d / tri + 0.5);

/**
 * Where rows run, in metres: a hem's first row and another edge's, how far in (a hem is turned up further than a
 * neckline); a row on a trim band, in from the band's inner side; a row past lace, lines or a border; a row beside a
 * seam; between the two rows of `double`. `least`: a part with less room than this in from its edge has one row, in
 * the middle of what there is.
 */
const ROW = Object.freeze({ hem: 0.012, edge: 0.005, band: 0.0025, past: 0.003, seam: 0.003, apart: 0.005, least: 0.02 });
/** Thread: the gap between two stitches as a share of one, how far a zigzag swings each way, the dent beside it. */
const THREAD = Object.freeze({ gap: 0.4, swing: 0.002, dent: 0.0006, shade: 0.8 });
/** A seam: half the width of its line, and how dark that is. */
const SEAM = Object.freeze({ half: 0.0005, shade: 0.72 });
/** Denim's own thread. */
const DENIM_THREAD = '#cc8740';

/** Half as thick as the thread is, by the stitch's length: long stitches are sewn with a stronger thread. */
const halfThick = (length) => 0.0004 + 0.05 * length;
/** One repeat of a row, in metres: a stitch and its gap; a zigzag's two strokes. */
export const stitchPeriod = (kind, length) => (kind === 'zigzag' ? 1.2 * length : (1 + THREAD.gap) * length);
/** A look's stitch length as it is sewn, inside STITCH_LENGTH. */
const lengthOf = (s) => Math.min(STITCH_LENGTH.max, Math.max(STITCH_LENGTH.min, s?.length ?? STITCH_LENGTH.default));

/** The thread's colour (#rrggbb) while the look names none: denim's orange, else a lighter or darker shade of the cloth. */
export function threadOf(look, ground = look?.colors?.base) {
  if (look?.stitch?.color) return look.stitch.color.toLowerCase();
  if (look?.pattern?.type === 'denim') return DENIM_THREAD;
  const c = hex(ground), dark = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] < 0.5;
  return `#${c.map((x) => Math.round(255 * (dark ? x + (1 - x) * 0.5 : x * 0.6)).toString(16).padStart(2, '0')).join('')}`;
}

// ---- the seams -------------------------------------------------------------------------------------------------

const BIN = 0.0125;

// How far either way a seam's line is eased, in bins: the skin a garment was grown from is a coarse mesh, and half way
// between its foremost and its hindmost corner jumps by a centimetre or two from height to height. A tailor cuts a line.
const EASE = 9;
// a table over a coordinate, filled where it has nothing and eased over its neighbours: at(x) between its bins
function table(from, to, fill) {
  const n = Math.max(2, Math.ceil((to - from) / BIN) + 1), v = new Array(n).fill(null);
  fill((x, y) => { const k = Math.min(n - 1, Math.max(0, Math.floor((x - from) / BIN + 0.5))); v[k] = y(v[k]); });
  return { from, n, v };
}
function settled(t, read, ease = 2) {
  const raw = t.v.map((x) => (x == null ? null : read(x)));
  let last = null;
  for (let k = 0; k < t.n; k++) if (raw[k] != null) { if (last === null) for (let j = 0; j < k; j++) raw[j] = raw[k]; else for (let j = last + 1; j < k; j++) raw[j] = raw[last] + ((raw[k] - raw[last]) * (j - last)) / (k - last); last = k; }
  if (last === null) return null;
  for (let j = last + 1; j < t.n; j++) raw[j] = raw[last];
  // (twice, each time over as many bins either way as there are to both ends, so a slanted line keeps its ends)
  let out = raw;
  for (let turn = 0; turn < 2; turn++) out = out.map((_, k) => { const e = Math.min(ease, k, t.n - 1 - k); let s = 0; for (let j = -e; j <= e; j++) s += out[k + j]; return s / (2 * e + 1); });
  return (x) => { const f = Math.min(t.n - 1, Math.max(0, (x - t.from) / BIN)), k = Math.min(t.n - 2, Math.floor(f)); return out[k] + (out[k + 1] - out[k]) * (f - k); };
}
// how long the line is from `from` to x, when it runs along `path` (x → its place across, [a, b])
function lengthAlong(from, to, path) {
  const n = Math.max(2, Math.ceil((to - from) / BIN) + 1), S = new Float64Array(n);
  for (let k = 1; k < n; k++) {
    const x0 = from + (k - 1) * BIN, a = path(x0), b = path(x0 + BIN);
    let d = BIN * BIN;
    for (let c = 0; c < a.length; c++) d += (b[c] - a[c]) * (b[c] - a[c]);
    S[k] = S[k - 1] + Math.sqrt(d);
  }
  return (x) => { const f = Math.min(n - 1, Math.max(0, (x - from) / BIN)), k = Math.min(n - 2, Math.floor(f)); return S[k] + (S[k + 1] - S[k]) * (f - k); };
}

const range = (r, z) => (r ? [Math.min(r[0], z), Math.max(r[1], z)] : [z, z]);
const mid = (r) => (r[0] + r[1]) / 2;
// A table of ranges without those that hold only a piece of the way round: where a hem or a cuff isn't level, its last
// strips are cloth of the front or the back alone, and their middle is no side.
const whole = (t) => ({ ...t, v: t.v.map((r, k) => {
  if (!r) return r;
  let most = 0;
  for (let j = Math.max(0, k - 5); j <= Math.min(t.n - 1, k + 5); j++) if (t.v[j]) most = Math.max(most, t.v[j][1] - t.v[j][0]);
  return r[1] - r[0] < 0.75 * most ? null : r;
}) });

// The line down each side of what goes round the body, or round each leg: at each height, half way from its back to
// its front. `take(i)`: whether a vertex is part of that; inner: the inside of each leg too.
function sides(P, N, take, inner, room) {
  const n = P.length / 3, out = [];
  for (const s of [-1, 1]) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) if (P[3 * i] * s > 0 && take(i)) { lo = Math.min(lo, P[3 * i + 1]); hi = Math.max(hi, P[3 * i + 1]); }
    if (!(hi - lo > 0.03)) continue;
    const put = (c) => table(lo, hi, (add) => { for (let i = 0; i < n; i++) if (P[3 * i] * s > 0 && take(i)) add(P[3 * i + 1], (r) => range(r, P[3 * i + c])); });
    const z = settled(whole(put(2)), mid, EASE), x = put(0);
    const cx = settled(x, mid), far = settled(x, (r) => (s > 0 ? r[1] : r[0])), near = settled(x, (r) => (s > 0 ? r[0] : r[1]));
    for (const outer of inner ? [true, false] : [true]) {
      const at = outer ? far : near, along = lengthAlong(lo, hi, (y) => [at(y), z(y)]);
      const f = new Float64Array(n), S = new Float64Array(n), r = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const y = P[3 * i + 1];
        f[i] = P[3 * i + 2] - z(y); S[i] = along(y);
        // (its own side of what it goes round, facing that way: metres, less than 0 where the line isn't)
        const side = (P[3 * i] - cx(y)) * s * (outer ? 1 : -1);
        r[i] = !(P[3 * i] * s > 0) ? -1 : Math.min(take(i) ? 1 : -0.02, side, 0.05 * (N[3 * i] * s * (outer ? 1 : -1)) + 0.005, room ? room(i, outer) : 1);
      }
      out.push({ name: inner ? (outer ? 'outside leg' : 'inside leg') : 'side', f, s: S, room: r, turn: 0, of: s, z });
    }
  }
  return out;
}

// The middle of trousers, front and back, down to where the legs part.
function middle(P, N, forkY) {
  const n = P.length / 3, out = [];
  for (const s of [1, -1]) {
    let hi = -Infinity;
    for (let i = 0; i < n; i++) hi = Math.max(hi, P[3 * i + 1]);
    if (!(hi - forkY > 0.03)) continue;
    const t = table(forkY, hi, (add) => { for (let i = 0; i < n; i++) if (P[3 * i + 1] >= forkY && Math.abs(P[3 * i]) < 0.05 && N[3 * i + 2] * s > 0) add(P[3 * i + 1], (r) => range(r, P[3 * i + 2])); });
    const z = settled(t, mid);
    if (!z) continue;
    const along = lengthAlong(forkY, hi, (y) => [z(y)]);
    const f = new Float64Array(n), S = new Float64Array(n), r = new Float64Array(n);
    for (let i = 0; i < n; i++) { f[i] = P[3 * i]; S[i] = along(P[3 * i + 1]); r[i] = Math.min(P[3 * i + 1] - forkY, 0.05 * N[3 * i + 2] * s); }
    out.push({ name: s > 0 ? 'front' : 'back', f, s: S, room: r, turn: 0 });
  }
  return out;
}

// a direction round a middle as a number from 0 to 4, evenly enough, with no angle taken
const round4 = (a, b) => { const d = Math.abs(a) + Math.abs(b) || 1, p = a / d; return b >= 0 ? 1 - p : 3 + p; };

/**
 * A part's seams. part.seams (./build.js) says which it has: 'body' (what covers the trunk, with its sleeves),
 * 'legs', 'skirt' (what hangs from the waist). → [{ name, f (per vertex: metres to the seam's line, one side of it
 * more than 0), s (metres along it), room (over 0 where the line runs), turn (a ring's length, 0 for an open line) }]
 */
export function seamLines(part) {
  const kind = part.seams;
  if (!kind) return [];
  const P = part.restCloth || part.restPosition, N = part.restClothNormal || part.restNormal, n = P.length / 3;
  if (kind === 'skirt') return sides(P, N, () => true, false);
  if (kind === 'legs') {
    // the legs part where the cloth of one no longer reaches the middle: the lowest cloth within 1 cm of it
    let forkY = Infinity;
    for (let i = 0; i < n; i++) if (Math.abs(P[3 * i]) < 0.01) forkY = Math.min(forkY, P[3 * i + 1]);
    if (forkY === Infinity) return [];
    return [...sides(P, N, () => true, true, (i, outer) => (outer ? 1 : forkY - P[3 * i + 1])), ...middle(P, N, forkY)];
  }
  // the trunk and its sleeves. How low the cloth reaches at each distance out: under a sleeve it is the sleeve's own
  // underside, and the last place where it is lower than that is the side of the trunk
  let end = 0;
  for (let i = 0; i < n; i++) end = Math.max(end, Math.abs(P[3 * i]));
  const STEP = 0.0075, bins = Math.ceil(end / STEP) + 1, low = new Array(bins).fill(null), high = new Array(bins).fill(null), faces = new Array(bins).fill(0);
  for (let i = 0; i < n; i++) { const k = Math.floor(Math.abs(P[3 * i]) / STEP), y = P[3 * i + 1]; if (low[k] == null || y < low[k]) { low[k] = y; faces[k] = N[3 * i + 1]; } high[k] = high[k] == null ? y : Math.max(high[k], y); }
  let last = bins - 1;
  while (last > 0 && low[last] == null) last--;
  // (a sleeve's underside where it ends, or 5 cm out from the trunk of a long one: a sleeve may widen or droop)
  let armX = Infinity, pit = -Infinity;
  if (high[last] != null && end > 0.17) {
    const under = Math.max(...low.slice(Math.max(0, last - 6), last + 1).filter((y) => y != null));
    let k = last;
    // (a trunk that narrows to the waist rises to the arm bit by bit: there its cloth faces out, a sleeve's down)
    while (k > 0 && (low[k] == null || (low[k] > under - 0.09 && !(faces[k] > -0.62 && k * STEP < 0.24 && low[k] < under - 0.012)))) k--;
    if (k > 0 && end - (k + 1) * STEP > 0.025) { armX = (k + 1) * STEP + 0.004; pit = Math.min(...low.slice(k + 1, k + 4).filter((y) => y != null)); }
  }
  const out = [];
  const armed = armX < Infinity;
  // the armhole leans: its top is further in than the underarm
  let top = -Infinity;
  if (armed) for (let i = 0; i < n; i++) if (Math.abs(Math.abs(P[3 * i]) - armX) < 0.02) top = Math.max(top, P[3 * i + 1]);
  const lean = armed ? 0.035 / Math.max(0.05, top - pit) : 0;
  const inside = (i) => armX - Math.max(0, P[3 * i + 1] - pit) * lean - Math.abs(P[3 * i]); // metres in from the armhole
  // (a trunk's side ends under the arm, or at the armhole of a garment without sleeves: its room is the cloth itself)
  const trunk = (i) => !armed || (inside(i) > -0.012 && P[3 * i + 1] < pit + 0.02);
  out.push(...sides(P, N, trunk, false, armed ? (i) => Math.min(inside(i), pit + 0.015 - P[3 * i + 1]) : null));
  if (!armed) return out;

  for (const s of [-1, 1]) {
    const arm = (i) => P[3 * i] * s > 0 && inside(i) < 0.01, X = (i) => P[3 * i] * s;
    const put = (c, from, to, take) => table(from, to, (add) => { for (let i = 0; i < n; i++) if (take(i)) add(X(i), (r) => range(r, P[3 * i + c])); });
    const zs = settled(whole(put(2, armX - 0.03, end, arm)), mid, EASE), ys = put(1, armX - 0.03, end, arm), y = settled(ys, mid), bottom = settled(ys, (r) => r[0]);
    if (!zs || !y) continue;
    // (it meets the trunk's side at the armhole: carried over to it along the sleeve)
    const side = out.find((l) => l.name === 'side' && l.of === s), jump = side ? side.z(pit) - zs(armX) : 0;
    const reach = Math.min(0.25, end - armX), z = (x) => { const t = clamp01(1 - (x - armX) / reach); return zs(x) + jump * t * t * (3 - 2 * t); };
    // under the arm, from the armhole to the sleeve's end
    const along = lengthAlong(armX - 0.03, end, (x) => [z(x), bottom(x)]);
    let f = new Float64Array(n), S = new Float64Array(n), r = new Float64Array(n);
    for (let i = 0; i < n; i++) { const x = X(i); f[i] = P[3 * i + 2] - z(x); S[i] = along(x); r[i] = !(x > 0) ? -1 : Math.min(-inside(i), y(x) - P[3 * i + 1], -0.05 * N[3 * i + 1] + 0.005); }
    out.push({ name: 'under the arm', f, s: S, room: r, turn: 0 });
    // along the shoulder, from the armhole to the neck: straight, to the middle of the neck's side
    let neckX = Infinity, neckZ = 0, m = 0;
    for (let i = 0; i < n; i++) if (X(i) > 0 && P[3 * i + 1] > pit + 0.06 && N[3 * i + 1] > 0.5) neckX = Math.min(neckX, X(i));
    if (neckX < armX - 0.05) {
      for (let i = 0; i < n; i++) if (X(i) > 0 && X(i) < neckX + 0.015 && P[3 * i + 1] > pit + 0.06 && N[3 * i + 1] > 0.5) { neckZ += P[3 * i + 2]; m++; }
      neckZ /= m || 1;
      const z1 = z(armX - 0.03), line = (x) => neckZ + ((z1 - neckZ) * clamp01((x - neckX) / (armX - 0.03 - neckX)));
      f = new Float64Array(n); S = new Float64Array(n); r = new Float64Array(n);
      for (let i = 0; i < n; i++) { const x = X(i); f[i] = P[3 * i + 2] - line(x); S[i] = x; r[i] = !(x > 0) ? -1 : Math.min(inside(i), P[3 * i + 1] - pit - 0.04, 0.05 * (N[3 * i + 1] - 0.3)); }
      out.push({ name: 'shoulder', f, s: S, room: r, turn: 0 });
    }
    // round the armhole: how far each way from its middle the cloth is, in 32 steps round, and the length from step to step
    const TURN = 32, cy = (pit + top) / 2, cz = z(armX), rad = new Array(TURN).fill(null);
    for (let i = 0; i < n; i++) {
      if (!(X(i) > 0) || Math.abs(inside(i)) > 0.02 || P[3 * i + 1] < pit - 0.02) continue;
      const a = P[3 * i + 1] - cy, b = P[3 * i + 2] - cz, k = Math.floor(round4(a, b) * (TURN / 4) + 0.5) % TURN, q = rad[k] || [0, 0];
      rad[k] = [q[0] + Math.sqrt(a * a + b * b), q[1] + 1];
    }
    const known = rad.map((q) => (q ? q[0] / q[1] : null));
    if (known.filter((q) => q != null).length < 6) continue;
    const at = (k) => { let a = 0, b = 0; while (known[(k - a + 2 * TURN) % TURN] == null) a++; while (known[(k + b) % TURN] == null) b++; const u = known[(k - a + 2 * TURN) % TURN], v = known[(k + b) % TURN]; return a + b ? u + ((v - u) * a) / (a + b) : u; };
    const point = (k) => { const q = (4 * k) / TURN, p = q <= 2 ? 1 - q : q - 3, w = q <= 2 ? 1 - Math.abs(p) : Math.abs(p) - 1, l = Math.sqrt(p * p + w * w) || 1, R = at(k % TURN); return [(p / l) * R, (w / l) * R]; };
    const L = [0];
    for (let k = 0; k < TURN; k++) { const a = point(k), b = point((k + 1) % TURN); L.push(L[k] + Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]))); }
    f = new Float64Array(n); S = new Float64Array(n); r = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const q = round4(P[3 * i + 1] - cy, P[3 * i + 2] - cz) * (TURN / 4), k = Math.min(TURN - 1, Math.floor(q));
      // (the body's side of it is the side the thread is on)
      f[i] = inside(i); S[i] = L[k] + (L[k + 1] - L[k]) * (q - k);
      r[i] = !(X(i) > 0) ? -1 : P[3 * i + 1] - (pit - 0.02);
    }
    out.push({ name: 'armhole', f, s: S, room: r, turn: L[TURN] });
  }
  return out;
}

// ---- on a part ---------------------------------------------------------------------------------------------------

/**
 * The rows of thread a part has with a look: null for none. look.stitch: { edges, seams (each a kind of ./families.js
 * STITCHES), length?, color?, at? (the edges its hems' rows follow), sewn? (the edges it is sewn on at) }; without the
 * last two (a look not taken through partLooks) every edge the part has. line(e, pitch, reach, corners): an edge's own line, measured (./bake.js laceLines);
 * past(name): { band (its trim band's width, 0 for none), from (where what is painted along that edge ends) }.
 * → { edges: [{ e, rows: [{ off, kind }], line, period, colour, most }], seams: [seamLines' and { rows, period }], length, colour }
 */
export function stitchesOn(part, look, { line, past }) {
  const s = look?.stitch;
  if (!s) return null;
  const length = lengthOf(s), E = part.edges || {}, edges = [], colour = hex(threadOf(look));
  const along = (names, kind, sewn) => {
    if (!kind || kind === 'none') return;
    const period = stitchPeriod(kind, length);
    for (const name of names) {
      const e = E[name];
      if (!e) continue;
      let deep = 0;
      for (let i = 0; i < e.length; i++) if (e[i] > deep) deep = e[i];
      const p = past(name), banded = p.band >= 0.006 && !(p.from > p.band + 1e-9);
      const narrow = deep < ROW.least, swing = kind === 'zigzag' ? THREAD.swing : 0;
      let off = sewn ? ROW.seam + swing : banded ? p.band - ROW.band - swing : p.from > 0 ? p.from + ROW.past + swing : name === 'hem' ? ROW.hem : ROW.edge + swing;
      if (off > deep - 0.003) off = deep / 2;
      if (off < 0.0015) continue;
      const rows = [{ off, kind: narrow && kind === 'double' ? 'single' : kind }];
      if (kind === 'double' && !narrow) {
        // the second row is nearer the edge where there is room for it, else further in
        const second = off - ROW.apart >= 0.004 ? off - ROW.apart : off + ROW.apart;
        if (second < deep - 0.002) rows.push({ off: second, kind });
      }
      const most = Math.max(...rows.map((r) => r.off)) + swing + 0.003;
      const l = line(e, period, most + 0.08, name !== 'upper' && name !== 'lower');
      if (l) edges.push({ name, e, rows, period, most, least: Math.min(...rows.map((r) => r.off)) - swing - 0.003, line: l, colour: s.color || !banded || !look.colors?.trim ? colour : hex(threadOf(look, look.colors.trim)), near: null });
    }
  };
  along(s.at || Object.keys(E), s.edges, false);
  along(s.sewn || [], s.seams, true);
  const kind = s.seams && s.seams !== 'none' ? s.seams : null, seams = [];
  if (kind) for (const l of seamLines(part)) {
    const swing = kind === 'zigzag' ? THREAD.swing : 0, rows = [{ off: ROW.seam + swing, kind }];
    if (kind === 'double') rows.push({ off: ROW.seam + ROW.apart, kind });
    // (a ring takes a whole number of stitches)
    const want = stitchPeriod(kind, length), period = l.turn ? l.turn / Math.max(3, Math.floor(l.turn / want + 0.5)) : want;
    seams.push({ ...l, rows, colour, period, most: rows[rows.length - 1].off + swing + 0.003 });
  }
  return edges.length || seams.length ? { edges, seams, length, colour } : null;
}

/**
 * One row of thread at a texel. t: how far across from the row's middle; f: its place along, in repeats; period: a
 * repeat's length; tri: the texel's size on the cloth. → out[0]: how much of the texel is thread; out[1]: how light
 * the thread is there; out[2]: how much of it is the dent the thread lies in.
 */
export function stitch(out, kind, length, t, f, period, tri) {
  const w = halfThick(length), g = f - Math.floor(f + 0.5), thin = Math.min(1, (2 * w) / tri);
  let d, plain;
  if (kind === 'zigzag') {
    const slope = (4 * THREAD.swing) / period;
    d = Math.abs(t - (4 * Math.abs(g) - 1) * THREAD.swing) / Math.sqrt(1 + slope * slope);
    plain = Math.max(0, Math.abs(t) - THREAD.swing);
  } else {
    const past = Math.max(0, Math.abs(g) * period - (length / 2 - w));
    d = Math.sqrt(past * past + t * t);
    plain = Math.abs(t);
  }
  // stitches finer than a few texels run together: a paler line, as they look from afar
  const far = clamp01((tri / period - 0.28) / 0.25), duty = kind === 'zigzag' ? 0.45 : 1 / (1 + THREAD.gap);
  const near = cover(w - d, tri) * thin, line = cover(w - plain, tri) * thin * duty;
  out[0] = near + (line - near) * far;
  out[1] = 0.86 + 0.22 * clamp01(1 - d / w);
  out[2] = (cover(w + THREAD.dent - d, tri) * (1 - far) + far * line);
  return out;
}

const HIT = [0, 0, 0];
/** Lays one row over a colour: the dent it makes in the cloth, then the thread. */
export function sewInto(col, colour, kind, length, t, f, period, tri) {
  stitch(HIT, kind, length, t, f, period, tri);
  const [k, light, dent] = HIT;
  if (dent > 0) { const m = 1 + (THREAD.shade - 1) * dent; col[0] *= m; col[1] *= m; col[2] *= m; }
  if (k > 0) for (let c = 0; c < 3; c++) col[c] += (Math.min(1, colour[c] * light) - col[c]) * k;
}
/** The line of a seam at a texel `d` metres from it. */
export function seamInto(col, d, tri) {
  const k = cover(SEAM.half - Math.abs(d), tri) * Math.min(1, (2 * SEAM.half) / tri), m = 1 + (SEAM.shade - 1) * k;
  col[0] *= m; col[1] *= m; col[2] *= m;
}
