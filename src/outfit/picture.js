// A picture a look repeats on its cloth: the recipe's `pattern.type: 'image'`, its `pattern.image` the picture's id.
//
// A picture is kept as a small PNG of our own writing. Whatever a person gives is decoded once, by whoever takes it in
// (a browser), reduced here to at most PICTURE_MAX pixels a side, and written by ../edit/png.js. From then on those
// bytes are the picture: its id is their hash, they travel with the recipe (an outfit file, an item's kept source,
// ./item.js), and the bake reads them with the same plain-JavaScript reader in every engine. So a recipe and its
// picture paint the same texture bytes in Node and in a browser, as ./bake.js promises for every other look: only
// + − × ÷, Math.sqrt, floor and comparisons from the stored bytes on.
//
//   makePicture({ width, height, data }) → PNG bytes (data: RGBA, four bytes a pixel, rows top to bottom)
//   pictureId(png) → its id (async): the first 12 hex digits of the bytes' SHA-256, as VRMX-A names its files
//   readPicture(png) → a tile, what the bake samples;  readPictures({ id: png }) → { id: tile }
//   pictureAt(tile, u, v, foot, out): the tile's colour at a place, what the bake asks of it
//
// One repeat of a picture is PICTURE_REPEAT metres across on the cloth at scale 1, and as high as its own shape
// makes it. The picture's see-through places show the look's base colour.

import { decodePng, encodePng } from '../edit/png.js';
import { sha256, sha12 } from '../hash.js';
import { PAINT_MAX } from './families.js';

/** A kept picture's longer side, in pixels, at most. */
export const PICTURE_MAX = 256;
/** A picture as given, before it is reduced: its longer side, in pixels, at most. */
export const PICTURE_SOURCE_MAX = 4096;
/** A kept picture's bytes, at most (256 × 256 RGBA unpacked is 262 144). */
export const PICTURE_BYTES_MAX = 400000;
/** One repeat's width on the cloth at scale 1, in metres. */
export const PICTURE_REPEAT = 0.1;
/** What a picture's id looks like. */
export const PICTURE_ID = /^[0-9a-f]{12}$/;

// The mean of `src` (w × h, four channels) over each of w2 × h2 equal boxes, a pixel weighed by how much of it its
// box covers. Across, then down.
function boxes(src, w, h, w2, h2) {
  if (w2 === w && h2 === h) return src;
  const mid = new Float64Array(w2 * h * 4), sx = w / w2;
  for (let X = 0; X < w2; X++) {
    const a = X * sx, b = (X + 1) * sx, i1 = Math.min(w, Math.ceil(b));
    for (let i = Math.floor(a); i < i1; i++) {
      const cover = (Math.min(b, i + 1) - Math.max(a, i)) / sx;
      if (cover <= 0) continue;
      for (let y = 0; y < h; y++) { const s = (y * w + i) * 4, d = (y * w2 + X) * 4; for (let k = 0; k < 4; k++) mid[d + k] += src[s + k] * cover; }
    }
  }
  const out = new Float64Array(w2 * h2 * 4), sy = h / h2;
  for (let Y = 0; Y < h2; Y++) {
    const a = Y * sy, b = (Y + 1) * sy, j1 = Math.min(h, Math.ceil(b));
    for (let j = Math.floor(a); j < j1; j++) {
      const cover = (Math.min(b, j + 1) - Math.max(a, j)) / sy;
      if (cover <= 0) continue;
      for (let x = 0; x < w2 * 4; x++) out[Y * w2 * 4 + x] += mid[j * w2 * 4 + x] * cover;
    }
  }
  return out;
}

// RGBA bytes → colour times its alpha, and alpha, each 0..1
function premultiplied(data, n) {
  const out = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = data[4 * i + 3] / 255;
    out[4 * i] = (data[4 * i] / 255) * a; out[4 * i + 1] = (data[4 * i + 1] / 255) * a; out[4 * i + 2] = (data[4 * i + 2] / 255) * a; out[4 * i + 3] = a;
  }
  return out;
}

/**
 * A picture as given → the PNG it is kept as: reduced to PICTURE_MAX pixels on its longer side when it is larger
 * (each kept pixel the mean of the pixels it covers, colour weighed by alpha), 8-bit RGBA. A place with no alpha
 * keeps no colour. opts.max: another longest side, for a picture that is there once (families.js PLACED_PICTURE_MAX,
 * PAINT_MAX.side).
 * @param {{ width: number, height: number, data: ArrayLike<number> }} picture  RGBA, rows top to bottom
 * @returns {Uint8Array}
 */
export function makePicture({ width, height, data }, { max = PICTURE_MAX } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('a picture has a width and a height in whole pixels');
  if (width > PICTURE_SOURCE_MAX || height > PICTURE_SOURCE_MAX) throw new Error(`a picture is given at ${PICTURE_SOURCE_MAX} pixels a side at most (this one is ${width} × ${height})`);
  if (data?.length !== width * height * 4) throw new Error('a picture is given as RGBA, four bytes a pixel');
  const long = Math.max(width, height);
  let w = width, h = height;
  if (long > max) { w = Math.max(1, Math.round((width * max) / long)); h = Math.max(1, Math.round((height * max) / long)); }
  const pre = boxes(premultiplied(data, width * height), width, height, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = Math.round(pre[4 * i + 3] * 255);
    if (a <= 0) continue;
    for (let k = 0; k < 3; k++) out[4 * i + k] = Math.round((pre[4 * i + k] / pre[4 * i + 3]) * 255);
    out[4 * i + 3] = a;
  }
  return encodePng({ width: w, height: h, data: out });
}

/** The id a picture is kept under: the first 12 hex digits of its bytes' SHA-256. */
export async function pictureId(png) {
  return sha12(await sha256(png));
}

/**
 * A kept picture's bytes → a tile, what the bake samples. Refuses what makePicture would not have written: more than
 * PICTURE_BYTES_MAX bytes, more than PICTURE_MAX pixels a side, or not a PNG ../edit/png.js reads.
 *
 * opts.large: it is there once (./placed.js: put on a place, or a part's paint) and may be larger: PAINT_MAX's side and
 * bytes.
 *
 * → { width, height, opaque, levels }. levels: the picture and its halvings down to one pixel, each { w, h, d } with
 * d the colour times its alpha and the alpha, 0..1, four floats a pixel, rows top to bottom; each level is the mean
 * of the picture itself over its pixels' boxes.
 */
export function readPicture(png, { large = false } = {}) {
  if (!(png instanceof Uint8Array)) throw new Error('a picture is kept as PNG bytes');
  const most = large ? PAINT_MAX.bytes : PICTURE_BYTES_MAX;
  if (png.length > most) throw new Error(`a kept picture is ${most} bytes at most (this one is ${png.length})`);
  const { width, height, data } = decodePng(png, { max: large ? PAINT_MAX.side : PICTURE_MAX });
  const n = width * height, pre = premultiplied(data, n);
  let opaque = true;
  for (let i = 3; i < n * 4; i += 4) if (data[i] !== 255) { opaque = false; break; }
  const levels = [];
  for (let w = width, h = height; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    levels.push({ w, h, d: Float32Array.from(boxes(pre, width, height, w, h)) });
    if (w === 1 && h === 1) break;
  }
  return { width, height, opaque, levels };
}

/**
 * Kept pictures by id → their tiles by id (readPicture each). look: only those it paints with are read, and those it
 * shows once may be larger.
 */
export function readPictures(pictures, look = null) {
  const out = {}, of = look && Object.fromEntries(picturesIn(look).map((p) => [p.id, p]));
  for (const [id, png] of Object.entries(pictures || {})) if (!of || of[id]) out[id] = readPicture(png, { large: !!of?.[id].large });
  return out;
}

/**
 * Every picture a look paints with: [{ id, large (whether it is there once, and so may be larger than one that repeats) }],
 * each named once: the one its pattern repeats, those put on a place, and each part's paint.
 */
export function picturesIn(look) {
  const out = new Map(), add = (id, large) => { if (typeof id === 'string' && id) out.set(id, large || !!out.get(id)); };
  if (look?.pattern?.type === 'image') add(look.pattern.image, false);
  for (const p of Array.isArray(look?.placed) ? look.placed : []) add(p?.image, true);
  for (const p of Object.values(look?.paint || {})) add(p?.image, true);
  return [...out].map(([id, large]) => ({ id, large }));
}

// a level's colour at a place, its four nearest pixels blended; the picture repeats both ways
function blended(L, u, v, out) {
  const { w, h, d } = L;
  const x = u * w - 0.5, y = (1 - v) * h - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  let xa = x0 % w; if (xa < 0) xa += w;
  let ya = y0 % h; if (ya < 0) ya += h;
  const xb = xa + 1 === w ? 0 : xa + 1, yb = ya + 1 === h ? 0 : ya + 1;
  const a = (ya * w + xa) * 4, b = (ya * w + xb) * 4, c = (yb * w + xa) * 4, e = (yb * w + xb) * 4;
  for (let k = 0; k < 4; k++) {
    const top = d[a + k] + (d[b + k] - d[a + k]) * fx, low = d[c + k] + (d[e + k] - d[c + k]) * fx;
    out[k] = top + (low - top) * fy;
  }
}

const NEXT = [0, 0, 0, 0];

/**
 * A tile's colour at a place: u across and v up, each in repeats of the tile's own width and height (the picture's
 * top row is at the top of a repeat); foot: how many of the picture's pixels the asking texel covers, so a texel
 * larger than a pixel takes the mean of what it covers (the two nearest levels, blended). out: colour times alpha,
 * and alpha, 0..1.
 */
export function pictureAt(tile, u, v, foot, out) {
  const L = tile.levels;
  // the level whose pixels are the largest no larger than what the texel covers
  let k = 0, size = 1;
  while (k < L.length - 1 && size * 2 <= foot) { size *= 2; k++; }
  blended(L[k], u, v, out);
  if (k < L.length - 1 && foot > size) {
    const f = (foot - size) / size;
    blended(L[k + 1], u, v, NEXT);
    for (let c = 0; c < 4; c++) out[c] += (NEXT[c] - out[c]) * f;
  }
  return out;
}
