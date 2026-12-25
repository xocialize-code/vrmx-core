// Pictures put on one place of a garment (the look's `placed`) and paint on its cloth laid out flat (its `paint`).
//
// A placed picture is held where it was put on the cloth at rest: a point (`at`), the way the cloth faces there
// (`facing`), which way is up on it (`up`), how wide it is (`width`, metres) and a turn (`turn`, degrees). It is laid
// on straight along `facing`, so it stays where it is on the body when the garment gets another length, fit or colour.
//
// Paint is a clear picture for each part of the garment, laid over the part's own UVs: a `rect` ([u0, v0, u1, v1]) says
// which piece of them it covers. A person paints on a sheet: every part of the garment flat on one picture (sheetOf),
// and what comes back is cut up into the parts' pictures again (paintOf).
//
// Pictures are kept as ./picture.js says: small PNGs of our own writing, named by their hash. The same bytes in every
// engine: only + − × ÷, Math.sqrt, floor and comparisons.

import { PLACED_WIDTH, PAINT_MAX } from './families.js';
import { makePicture } from './picture.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const cover = (d, tri) => clamp01(d / tri + 0.5);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a, or = [0, 0, 1]) => { const l = Math.sqrt(dot(a, a)); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or; };

// ---- a turn without sin and cos ----------------------------------------------------------------------------------

// A turn in degrees → [cosine, sine] from sums and products alone: Math.sin may differ in its last bit between engines.
function turned(degrees) {
  let d = degrees - 360 * Math.floor(degrees / 360 + 0.5), sign = 1;
  if (d > 90) { d -= 180; sign = -1; } else if (d < -90) { d += 180; sign = -1; }
  const x = (d * 3.141592653589793) / 180, x2 = x * x;
  let c = 1, s = 1;
  for (let k = 9; k >= 1; k--) { c = 1 - (x2 * c) / ((2 * k - 1) * 2 * k); s = 1 - (x2 * s) / (2 * k * (2 * k + 1)); }
  return [sign * c, sign * x * s];
}

// ---- placed pictures ----------------------------------------------------------------------------------------------

/**
 * How a placed picture lies: its middle, the way across it (to the onlooker's right) and up it, square to the way
 * the cloth faces, and half its width.
 */
export function frameOf(placed) {
  const out = unit(placed.facing), up0 = placed.up || [0, 1, 0], k = dot(up0, out);
  const up = unit([up0[0] - k * out[0], up0[1] - k * out[1], up0[2] - k * out[2]], Math.abs(out[1]) < 0.9 ? unit(cross(out, cross([0, 1, 0], out))) : [0, 0, -1]);
  const across = cross(up, out), [c, s] = turned(placed.turn || 0);
  return {
    at: placed.at, out, half: Math.min(PLACED_WIDTH.max, Math.max(PLACED_WIDTH.min, placed.width)) / 2,
    // (turned the way a clock's hand goes, as the onlooker sees it)
    right: [0, 1, 2].map((i) => across[i] * c - up[i] * s), up: [0, 1, 2].map((i) => up[i] * c + across[i] * s),
  };
}

/** How far through a picture's plane it still reaches the cloth: round a chest, but not to the arm or leg behind it. */
const depthOf = (half) => Math.max(0.05, 1.1 * half);

/** Whether a placed picture may reach a part: whether any of the part's cloth is near enough and faces it. */
export function reaches(part, placed) {
  const P = part.restCloth || part.restPosition, N = part.restClothNormal || part.restNormal;
  if (!P) return true;
  const f = frameOf(placed), deep = depthOf(f.half), r = f.half * 1.5 + 0.05;
  for (let i = 0; i < P.length; i += 3) {
    const d = [P[i] - f.at[0], P[i + 1] - f.at[1], P[i + 2] - f.at[2]];
    if (Math.abs(dot(d, f.out)) < deep && Math.abs(dot(d, f.right)) < r && Math.abs(dot(d, f.up)) < r * 2 && N[i] * f.out[0] + N[i + 1] * f.out[1] + N[i + 2] * f.out[2] > 0) return true;
  }
  return false;
}

/** The placed pictures of a look, ready for the bake: [{ frame, tile, tall (half its height), deep }]. tiles: { id: tile } */
export function placedOn(look, tiles) {
  return (look?.placed || []).map((p) => {
    const tile = tiles?.[p.image];
    if (!tile?.levels) throw new Error(`the look's picture (${p.image}) was not given to the bake`);
    const frame = frameOf(p);
    return { frame, tile, tall: (frame.half * tile.height) / tile.width, deep: depthOf(frame.half) };
  });
}

// a tile's level at a place, its nearest four pixels blended; past its edge the edge's own pixel (nothing repeats)
function once(L, u, v, out) {
  const { w, h, d } = L, x = Math.min(w - 1, Math.max(0, u * w - 0.5)), y = Math.min(h - 1, Math.max(0, (1 - v) * h - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) { const t = d[a + k] + (d[b + k] - d[a + k]) * fx, l = d[c + k] + (d[e + k] - d[c + k]) * fx; out[k] = t + (l - t) * fy; }
}
const NEXT = [0, 0, 0, 0];
/** As ./picture.js pictureAt, of a picture that is there once: u from its left and v from its foot, 0 to 1. */
export function pictureOnce(tile, u, v, foot, out) {
  const L = tile.levels;
  let k = 0, size = 1;
  while (k < L.length - 1 && size * 2 <= foot) { size *= 2; k++; }
  once(L[k], u, v, out);
  if (k < L.length - 1 && foot > size) { const f = (foot - size) / size; once(L[k + 1], u, v, NEXT); for (let c = 0; c < 4; c++) out[c] += (NEXT[c] - out[c]) * f; }
  return out;
}

const PIC = [0, 0, 0, 0];
const over = (col, pic, k) => { const a = 1 - pic[3] * k; for (let c = 0; c < 3; c++) col[c] = col[c] * a + pic[c] * k; };

/** Lays the placed pictures over a texel's colour. p, n: its place on the cloth at rest, and the way that faces. */
export function placeInto(col, list, p, n, tri) {
  for (const q of list) {
    const f = q.frame, dx = p[0] - f.at[0], dy = p[1] - f.at[1], dz = p[2] - f.at[2];
    const x = dx * f.right[0] + dy * f.right[1] + dz * f.right[2];
    if (!(Math.abs(x) < f.half + tri)) continue;
    const y = dx * f.up[0] + dy * f.up[1] + dz * f.up[2];
    if (!(Math.abs(y) < q.tall + tri)) continue;
    if (!(Math.abs(dx * f.out[0] + dy * f.out[1] + dz * f.out[2]) < q.deep)) continue;
    // (cloth that turns away from it has none: faded over a few degrees)
    const k = clamp01((n[0] * f.out[0] + n[1] * f.out[1] + n[2] * f.out[2] - 0.12) / 0.1) * cover(Math.min(f.half - Math.abs(x), q.tall - Math.abs(y)), tri);
    if (k <= 0) continue;
    pictureOnce(q.tile, x / (2 * f.half) + 0.5, y / (2 * q.tall) + 0.5, (tri / (2 * f.half)) * q.tile.width, PIC);
    over(col, PIC, k);
  }
}

/**
 * Where a picture put on a place of the cloth lies: { at, facing, up }, rounded as a recipe keeps them. p, n: a point
 * of the cloth at rest and the way it faces there. Up is up; on a sleeve, whose cloth at rest reaches out level,
 * it is towards the shoulder, so the picture is upright when the arms hang down. body: { shoulderX, shoulderY } (the
 * garment's landmarks).
 */
export function spotOn(p, n, { shoulderX = 0.114, shoulderY = 1.259 } = {}) {
  const facing = unit([...n]), sleeve = Math.abs(p[0]) > shoulderX + 0.05 && p[1] > shoulderY - 0.13;
  const r = (x, d) => Math.round(x * d) / d + 0;
  return { at: [...p].map((x) => r(x, 1e4)), facing: facing.map((x) => r(x, 1e3)), up: sleeve ? [p[0] > 0 ? -1 : 1, 0, 0] : Math.abs(facing[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0] };
}

/**
 * The placed picture of a garment that lies at a point of its cloth, or -1: the last one put on that covers it.
 * tall(id): a picture's height for its width.
 */
export function placedAt(placed, p, n, tall = () => 1) {
  for (let i = (placed || []).length - 1; i >= 0; i--) {
    const f = frameOf(placed[i]), d = [p[0] - f.at[0], p[1] - f.at[1], p[2] - f.at[2]];
    if (Math.abs(dot(d, f.right)) <= f.half && Math.abs(dot(d, f.up)) <= f.half * tall(placed[i].image) && Math.abs(dot(d, f.out)) < depthOf(f.half) && dot(n, f.out) > 0.12) return i;
  }
  return -1;
}

// ---- paint --------------------------------------------------------------------------------------------------------

/** A part's paint, ready for the bake: { tile, rect }, or null. */
export function paintOn(part, look, tiles) {
  const p = look?.paint?.[part.name];
  if (!p) return null;
  const tile = tiles?.[p.image];
  if (!tile?.levels) throw new Error(`the look's picture (${p.image}) was not given to the bake`);
  return { tile, rect: p.rect };
}

/** Lays a part's paint over a texel's colour. u, v: the texel's place in the part's own UVs; foot: its width in them. */
export function paintInto(col, paint, u, v, foot) {
  const [u0, v0, u1, v1] = paint.rect, w = u1 - u0, h = v1 - v0;
  // (the UVs run down, a picture's rows too: its top is at v0)
  const x = (u - u0) / w, y = (v - v0) / h, k = cover(Math.min(x, 1 - x) * w, foot) * cover(Math.min(y, 1 - y) * h, foot);
  if (k <= 0) return;
  pictureOnce(paint.tile, x, 1 - y, (foot / w) * paint.tile.width, PIC);
  over(col, PIC, k);
}

/** The space between two parts on a sheet, and round them: a share of its side. The names stand there. */
const SHEET_GAP = 0.03;

/**
 * Every part of a garment flat on one square sheet, each at the size its cloth is, so a circle painted on one is as
 * large as on another. scale(part) → [metres one unit of u covers, and of v] (./bake.js uvScale, on its cloth).
 * → { size, metre (pixels a metre of cloth has), places: [{ part (its name), rect (of its UVs), x, y, w, h (pixels) }] }
 * The same garment gives the same sheet.
 */
export function sheetOf(parts, scale, size = PAINT_MAX.sheet) {
  const items = parts.map((part) => {
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (let i = 0; i < part.uv.length; i += 2) { u0 = Math.min(u0, part.uv[i]); u1 = Math.max(u1, part.uv[i]); v0 = Math.min(v0, part.uv[i + 1]); v1 = Math.max(v1, part.uv[i + 1]); }
    const [su, sv] = scale(part);
    return { part: part.name, rect: [u0, v0, u1, v1], w: (u1 - u0) * su, h: (v1 - v0) * sv };
  });
  // rows of parts, the tallest first, at the largest scale all of them fit at
  const order = items.map((_, i) => i).sort((a, b) => items[b].h - items[a].h || a - b), gap = SHEET_GAP * size;
  const lay = (k) => {
    const at = new Array(items.length);
    let x = gap, y = gap, tall = 0;
    for (const i of order) {
      const w = items[i].w * k, h = items[i].h * k;
      if (x > gap && x + w + gap > size) { x = gap; y += tall + gap; tall = 0; }
      if (x + w + gap > size + 1e-6 || y + h + gap > size + 1e-6) return null;
      at[i] = [x, y]; x += w + gap; tall = Math.max(tall, h);
    }
    return at;
  };
  let lo = 0, hi = size / Math.max(1e-6, ...items.map((q) => Math.min(q.w, q.h)));
  for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (lay(k)) lo = k; else hi = k; }
  const at = lay(lo) || items.map(() => [gap, gap]);
  return { size, metre: lo, places: items.map((q, i) => ({ part: q.part, rect: q.rect, x: at[i][0], y: at[i][1], w: q.w * lo, h: q.h * lo })) };
}

/** Which pixels of a sheet lie on a part: a byte each, 0 for none, else the number of its place, counted from 1. */
export function sheetMask(parts, sheet) {
  const { size: S, places } = sheet, mask = new Uint8Array(S * S);
  places.forEach((pl, k) => {
    const part = parts.find((p) => p.name === pl.part);
    if (!part) return;
    const { uv, index: I } = part, [u0, v0, u1, v1] = pl.rect;
    const X = (i) => pl.x + ((uv[2 * i] - u0) / (u1 - u0)) * pl.w, Y = (i) => pl.y + ((uv[2 * i + 1] - v0) / (v1 - v0)) * pl.h;
    for (let t = 0; t < I.length; t += 3) {
      const ax = X(I[t]), ay = Y(I[t]), bx = X(I[t + 1]), by = Y(I[t + 1]), cx = X(I[t + 2]), cy = Y(I[t + 2]);
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(S - 1, Math.floor(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(S - 1, Math.floor(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
        if (w0 >= -1e-6 && w1 >= -1e-6 && 1 - w0 - w1 >= -1e-6) mask[y * S + x] = k + 1;
      }
    }
  });
  return mask;
}

/**
 * Where a sheet's names go: [{ text, part, x, y }] in pixels, each just over the cloth it names. A sleeve is a piece of
 * its own on the sheet; a trunk's front and back, a leg and a boot are told by where their cloth is on the body at rest;
 * every other part has its own name. A piece too small to paint on by itself has none.
 */
export function sheetNames(parts, sheet, marks = {}) {
  const { shoulderX = 0.114, crotchY = 0.801 } = marks, out = [];
  for (const pl of sheet.places) {
    const part = parts.find((p) => p.name === pl.part);
    if (!part) continue;
    const { uv, index: I, count: n, restCloth: P, restClothNormal: N } = part, [u0, v0, u1, v1] = pl.rect;
    const X = (i) => pl.x + ((uv[2 * i] - u0) / (u1 - u0)) * pl.w, Y = (i) => pl.y + ((uv[2 * i + 1] - v0) / (v1 - v0)) * pl.h;
    // the pieces it lies in on the sheet: the vertices its triangles join
    const root = Int32Array.from({ length: n }, (_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (let t = 0; t < I.length; t += 3) { root[find(I[t])] = find(I[t + 1]); root[find(I[t + 1])] = find(I[t + 2]); }
    const pieces = new Map();
    for (let i = 0; i < n; i++) { const r = find(i), q = pieces.get(r) || { x: 0, m: 0, box: [Infinity, Infinity, -Infinity, -Infinity] }, [a, b, c, d] = q.box; q.x += P[3 * i]; q.m++; q.box = [Math.min(a, X(i)), Math.min(b, Y(i)), Math.max(c, X(i)), Math.max(d, Y(i))]; pieces.set(r, q); }
    const large = ({ box: [a, b, c, d] }) => Math.min(c - a, d - b) > 0.03 * sheet.size && (c - a) * (d - b) > 0.0025 * sheet.size * sheet.size;
    const groups = new Map();
    const put = (text, i) => { const r = find(i), key = `${text} ${r}`, g = groups.get(key) || { text, r, xs: [] }; g.xs.push(X(i)); groups.set(key, g); };
    const named = { collar: 'Collar', cuff: 'Cuffs', hood: 'Hood', frill: 'Frill', petticoat: 'Petticoat', hat: 'Hat', tail: 'Tail', tie: 'Tie', bow: 'Bow', glasses: 'Glasses' }[part.name];
    for (let i = 0; i < n; i++) {
      const y = P[3 * i + 1], z = N[3 * i + 2], q = pieces.get(find(i)), side = q.x / q.m;
      // (what the wearer calls left: at +x)
      if (!large(q)) continue;
      if (named) put(named, i);
      else if (part.seams === 'body' && Math.abs(side) > shoulderX) put(side > 0 ? 'Left sleeve' : 'Right sleeve', i);
      else if (part.name === 'shell' && part.seams !== 'body' && (y < crotchY - 0.05 || Math.abs(side) > shoulderX + 0.2)) put(P[3 * i] > 0 ? 'Left' : 'Right', i);
      else if (Math.abs(z) > 0.75) put(z > 0 ? 'Front' : 'Back', i);
    }
    const spread = [];
    for (const { text, r, xs } of groups.values()) {
      // (a trunk's back is cut open down its middle, a robe's skirt down its front: named on each half)
      const [a, , c] = pieces.get(r).box, left = xs.filter((x) => x < (a + c) / 2), right = xs.filter((x) => x >= (a + c) / 2);
      const apart = left.length && right.length && Math.min(...right) - Math.max(...left) > 0.15 * (c - a);
      for (const l of apart ? [left, right] : [xs]) if (l.length > n * 0.01) spread.push({ text, r, x: l.reduce((p, q) => p + q, 0) / l.length });
    }
    for (const g of spread) {
      // the top of its piece there, over the width of the name
      const { x } = g, half = (g.text.length * sheet.size) / 290;
      let y = Infinity;
      for (let t = 0; t < I.length; t++) {
        const a = I[t], b = I[t % 3 === 2 ? t - 2 : t + 1];
        if (find(a) !== g.r) continue;
        const ax = X(a), bx = X(b);
        if (Math.abs(ax - x) <= half) y = Math.min(y, Y(a));
        for (const at of [x - half, x, x + half]) if ((ax - at) * (bx - at) < 0) y = Math.min(y, Y(a) + ((at - ax) / (bx - ax)) * (Y(b) - Y(a)));
      }
      if (y < Infinity) out.push({ text: g.text, part: pl.part, x, y });
    }
  }
  return out;
}

/**
 * A painted sheet → each part's paint: { partName: { png, rect } }, only what lies on a part and is not clear. sheet:
 * the one it was painted on (sheetOf); picture: { width, height, data } (RGBA, rows top to bottom), square, of any size.
 */
export function paintOf(parts, sheet, picture) {
  const { width: W, height: H, data } = picture;
  if (!(W > 0) || W !== H) throw new Error('a painted sheet is as wide as it is high, as the sheet was saved');
  if (W > PAINT_MAX.source) throw new Error(`a painted sheet is ${PAINT_MAX.source} pixels a side at most (this one is ${W})`);
  if (data?.length !== W * H * 4) throw new Error('a picture is given as RGBA, four bytes a pixel');
  // (a sheet of its own at the picture's size, so its mask is as fine as what was painted)
  const k = W / sheet.size, own = { size: W, places: sheet.places.map((p) => ({ ...p, x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k })) };
  const mask = sheetMask(parts, own), out = {};
  own.places.forEach((pl, i) => {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const X0 = Math.max(0, Math.floor(pl.x) - 1), X1 = Math.min(W - 1, Math.ceil(pl.x + pl.w) + 1), Y0 = Math.max(0, Math.floor(pl.y) - 1), Y1 = Math.min(H - 1, Math.ceil(pl.y + pl.h) + 1);
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) if (mask[y * W + x] === i + 1 && data[(y * W + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return;
    // a margin, so paint at a part's edge has its own colour beside it (spread below), then reduced to what is kept
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(W - 1, x1 + 2); y1 = Math.min(H - 1, y1 + 2);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, rgba = new Uint8ClampedArray(w * h * 4);
    const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === i + 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sx = x0 + x, sy = y0 + y;
      if (!on(sx, sy)) {
        // (just off the part: the nearest pixel on it, so its edge does not fade)
        let best = 9, bx = -1, by = -1;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a * a + b * b < best && on(sx + a, sy + b)) { best = a * a + b * b; bx = sx + a; by = sy + b; }
        if (bx < 0) continue;
        sx = bx; sy = by;
      }
      const s = (sy * W + sx) * 4, d = (y * w + x) * 4;
      if (!data[s + 3]) continue;
      rgba[d] = data[s]; rgba[d + 1] = data[s + 1]; rgba[d + 2] = data[s + 2]; rgba[d + 3] = data[s + 3];
    }
    const [u0, v0, u1, v1] = pl.rect, U = (x) => u0 + ((x - pl.x) / pl.w) * (u1 - u0), V = (y) => v0 + ((y - pl.y) / pl.h) * (v1 - v0);
    const rect = [U(x0), V(y0), U(x1 + 1), V(y1 + 1)].map((x) => Math.round(x * 1e6) / 1e6);
    out[pl.part] = { png: makePicture({ width: w, height: h, data: rgba }, { max: PAINT_MAX.side }), rect };
  });
  return out;
}
