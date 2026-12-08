// A garment's look baked into a texture (OUTFIT-PLAN.md §4 step 3, the texture bake).
//
// VRMX-W keeps MToon materials, so trim bands and patterns can't be drawn by a shader of our own: they are painted
// into each part's texture instead. The bake walks the part's triangles in its UV space and, for every texel, takes
// the cloth's rest position, rest normal and trim (its distance in from a hem) there. Patterns are laid on the cloth's
// rest shape from three sides (x, y and z), blended by the normal, so they stick to the cloth however it is posed.
// A texel within the look's trim width of a hem takes the trim colour. Texels no triangle covers take the colour of
// the nearest one that does, so mipmaps never reach an unpainted colour.
//
// Same input, same bytes, in every engine: the bake uses only + − × ÷, sqrt, floor, min, max and integer hashes
// (Math.sin, Math.pow and Math.hypot may differ in their last bit between JavaScript engines). The PNG is deflated
// by fflate at a fixed level, as the zip writer is.
//
//   needsBake(look) → whether the look has anything a flat colour can't show
//   bakePart(part, look, opts) → { width, height, rgb, uv, crop, ms }
//   encodePng(width, height, rgb) → PNG bytes

import { zlibSync } from 'fflate';

/** The bake's version: a change to what it paints changes this, as the builder's version does for the shape. */
export const OUTFIT_BAKE_VERSION = 1;

const hex = (h) => [1, 3, 5].map((i) => parseInt((h || '#808080').slice(i, i + 2), 16) / 255);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const frac = (x) => x - Math.floor(x);
// a soft step from 0 to 1 over [e0, e1], a cubic (no pow)
const step = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
// 1 inside a band [0, duty) of a repeating unit, softened over `aa` (in units of the period) at both edges; a band
// finer than a few texels fades to its average, which is what a texel would see of it
const band = (x, duty, aa) => {
  const f = frac(x);
  const sharp = step(-aa, aa, f) * (1 - step(duty - aa, duty + aa, f)) + step(1 - aa, 1 + aa, f);
  const k = clamp01((aa - 0.15) / 0.25);
  return sharp + (duty - sharp) * k;
};

// an integer hash of a lattice point, 0..1
function hash2(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// value noise on a lattice, smoothed with a cubic
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** The patterns the bake draws (the recipe's `pattern.type`; `image` waits for an image to draw). */
export const BAKED_PATTERNS = Object.freeze(['none', 'stripes', 'plaid', 'dots', 'knit', 'denim', 'camo']);

// The period of one pattern repeat, in metres, at scale 1.
const PERIOD = { stripes: 0.04, plaid: 0.08, dots: 0.03, knit: 0.016, denim: 0.02, camo: 0.12 };

// How much of the pattern colour (0..1) a point takes, on one plane: s across, t up (both in periods); aa is a
// texel in periods, so edges stay soft at any scale. Camo answers 0, 0.5 or 1 for its three tones.
function onPlane(type, s, t, aa) {
  switch (type) {
    case 'stripes': return band(t, 0.5, aa);
    case 'plaid': {
      // wide bands both ways, darker where they cross, and a thin line between them
      const a = band(s, 0.36, aa), b = band(t, 0.36, aa);
      const thin = Math.max(band(s - 0.66, 0.06, aa), band(t - 0.66, 0.06, aa));
      return clamp01(0.42 * a + 0.42 * b + 0.16 * a * b + 0.55 * thin);
    }
    case 'dots': {
      // a disc in each cell, every other row half a cell along
      const row = Math.floor(t), sx = s + (row & 1) * 0.5;
      const dx = frac(sx) - 0.5, dy = frac(t) - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      const disc = 1 - step(0.28 - aa, 0.28 + aa, r);
      return disc + (0.246 - disc) * clamp01((aa - 0.15) / 0.25);
    }
    case 'knit': {
      // columns of V-shaped stitches: each row leans down to the column's middle
      const col = frac(s), lean = col < 0.5 ? col : 1 - col;
      const v = frac(t * 1.6 + lean * 1.2);
      return 0.4 * band(v, 0.55, aa * 1.6) + 0.3 * band(col, 0.1, aa);
    }
    case 'denim': {
      // heathered streaks running down the cloth, over a faint diagonal twill (a real twill is too fine to bake)
      const streak = noise(s * 3, t * 0.4);
      return clamp01(0.62 * streak * streak + 0.18 * band((s + t) * 2, 0.5, aa * 2));
    }
    case 'camo': {
      const n = 0.65 * noise(s, t) + 0.35 * noise(s * 2.3 + 17, t * 2.3 + 5);
      return n < 0.42 ? 0 : n < 0.6 ? 1 : 0.5;
    }
    default: return 0;
  }
}

// the pattern at a rest position and normal: stripes by height alone, the rest from three sides
function patternAt(type, scale, p, n, texel) {
  const P = (PERIOD[type] ?? 0.04) / scale;
  const aa = texel / P;
  if (type === 'stripes') return onPlane(type, 0, p[1] / P, aa);
  // weights from the normal, sharpened (fourth powers) so each side's blend is narrow
  let wx = n[0] * n[0], wy = n[1] * n[1], wz = n[2] * n[2];
  wx *= wx; wy *= wy; wz *= wz;
  const sum = wx + wy + wz || 1;
  let m = 0;
  if (wx > 1e-4) m += (wx / sum) * onPlane(type, p[2] / P, p[1] / P, aa);
  if (wy > 1e-4) m += (wy / sum) * onPlane(type, p[0] / P, p[2] / P, aa);
  if (wz > 1e-4) m += (wz / sum) * onPlane(type, p[0] / P, p[1] / P, aa);
  return m;
}

/** Whether a look shows anything a flat colour can't: a pattern, or trim bands of another colour. */
export function needsBake(look) {
  if (!look) return false;
  const type = look.pattern?.type;
  if (type && type !== 'none' && BAKED_PATTERNS.includes(type)) return true;
  const c = look.colors || {};
  return (look.trimWidth ?? 0) > 0 && !!c.trim && c.trim.toLowerCase() !== (c.base || '').toLowerCase();
}

const nextPow2 = (x) => { let p = 1; while (p < x) p *= 2; return p; };

// How many metres one unit of u and one unit of v cover on the cloth, averaged over the part by area.
function uvScale(part) {
  const { index: I, uv, restPosition: P } = part;
  let su = 0, sv = 0, wsum = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const du1 = uv[2 * b] - uv[2 * a], dv1 = uv[2 * b + 1] - uv[2 * a + 1];
    const du2 = uv[2 * c] - uv[2 * a], dv2 = uv[2 * c + 1] - uv[2 * a + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const e1 = [0, 1, 2].map((k) => P[3 * b + k] - P[3 * a + k]);
    const e2 = [0, 1, 2].map((k) => P[3 * c + k] - P[3 * a + k]);
    // dP/du and dP/dv
    const pu = [0, 1, 2].map((k) => (e1[k] * dv2 - e2[k] * dv1) / det);
    const pv = [0, 1, 2].map((k) => (e2[k] * du1 - e1[k] * du2) / det);
    const area = Math.abs(det);
    su += area * Math.sqrt(pu[0] * pu[0] + pu[1] * pu[1] + pu[2] * pu[2]);
    sv += area * Math.sqrt(pv[0] * pv[0] + pv[1] * pv[1] + pv[2] * pv[2]);
    wsum += area;
  }
  return wsum ? [su / wsum, sv / wsum] : [1, 1];
}

/**
 * Bake one part's look. part: makeGarment's (uv, trim, restPosition, restNormal, index); look: the recipe's.
 * opts.texel: the cloth each texel covers, in metres (default 2.5 mm); opts.maxSize, opts.minSize: the texture's
 * bounds on each side (1024, 32).
 * The part's UVs are cropped to the rectangle it uses (a shell part uses a corner of the body's atlas), and the
 * texture is sized so a texel covers about `texel` of cloth each way.
 * → { width, height, rgb (Uint8Array, rows from v = 0), uv (Float32Array: the part's UVs in the texture), crop
 * ([u0, v0, u1, v1] of the part's own UVs), ms }
 */
export function bakePart(part, look, { texel = 0.0025, maxSize = 1024, minSize = 32 } = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { index: I, uv, restPosition: RP, restNormal: RN, trim } = part;
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < uv.length; i += 2) {
    if (uv[i] < u0) u0 = uv[i]; if (uv[i] > u1) u1 = uv[i];
    if (uv[i + 1] < v0) v0 = uv[i + 1]; if (uv[i + 1] > v1) v1 = uv[i + 1];
  }
  const [su, sv] = uvScale(part);
  const clampSize = (x) => Math.min(maxSize, Math.max(minSize, nextPow2(x)));
  const W = clampSize((u1 - u0) * su / texel), H = clampSize((v1 - v0) * sv / texel);
  // a margin of two texels round the part, so its edge texels are inside the texture
  const mu = (2 * (u1 - u0)) / W, mv = (2 * (v1 - v0)) / H;
  u0 -= mu; u1 += mu; v0 -= mv; v1 += mv;
  const cu = 1 / (u1 - u0), cv = 1 / (v1 - v0);
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) { out[i] = (uv[i] - u0) * cu; out[i + 1] = (uv[i + 1] - v0) * cv; }

  const base = hex(look?.colors?.base), pat = hex(look?.colors?.pattern), trm = hex(look?.colors?.trim);
  const type = BAKED_PATTERNS.includes(look?.pattern?.type) ? look.pattern.type : 'none';
  const scale = look?.pattern?.scale || 1;
  const trimW = look?.trimWidth ?? 0;
  const trimOn = trimW > 0 && look?.colors?.trim;
  // the texel's size on the cloth, for soft edges: the larger of its two sides
  const tex = Math.max(su / (W * cu), sv / (H * cv));
  const camoMid = [0.5 * (base[0] + pat[0]) * 0.72, 0.5 * (base[1] + pat[1]) * 0.72, 0.5 * (base[2] + pat[2]) * 0.72];

  const rgb = new Uint8Array(W * H * 3);
  const painted = new Uint8Array(W * H);
  const p = [0, 0, 0], n = [0, 0, 0];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = out[2 * a] * W, ay = out[2 * a + 1] * H, bx = out[2 * b] * W, by = out[2 * b + 1] * H, cx = out[2 * c] * W, cy = out[2 * c + 1] * H;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    // this triangle's texel on the cloth: the longer of the cloth's steps for one texel across and one down
    const e1x = bx - ax, e1y = by - ay, e2x = cx - ax, e2y = cy - ay, det = e1x * e2y - e2x * e1y;
    let tri = tex;
    if (Math.abs(det) > 1e-12) {
      let jx = 0, jy = 0;
      for (let k = 0; k < 3; k++) {
        const d1 = RP[3 * b + k] - RP[3 * a + k], d2 = RP[3 * c + k] - RP[3 * a + k];
        const gx = (d1 * e2y - d2 * e1y) / det, gy = (d2 * e1x - d1 * e2x) / det;
        jx += gx * gx; jy += gy * gy;
      }
      tri = Math.sqrt(Math.max(jx, jy));
    }
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
      const w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      for (let k = 0; k < 3; k++) {
        p[k] = w0 * RP[3 * a + k] + w1 * RP[3 * b + k] + w2 * RP[3 * c + k];
        n[k] = w0 * RN[3 * a + k] + w1 * RN[3 * b + k] + w2 * RN[3 * c + k];
      }
      const nl = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
      n[0] /= nl; n[1] /= nl; n[2] /= nl;
      let col0, col1, col2;
      if (type === 'camo') {
        const m = patternAt(type, scale, p, n, tri);
        const c = m < 0.25 ? base : m > 0.75 ? pat : camoMid;
        col0 = c[0]; col1 = c[1]; col2 = c[2];
      } else {
        const m = type === 'none' ? 0 : patternAt(type, scale, p, n, tri);
        col0 = base[0] + (pat[0] - base[0]) * m; col1 = base[1] + (pat[1] - base[1]) * m; col2 = base[2] + (pat[2] - base[2]) * m;
      }
      if (trimOn) {
        const tr = w0 * trim[a] + w1 * trim[b] + w2 * trim[c];
        const k = clamp01((trimW - tr) / tri + 0.5);
        col0 += (trm[0] - col0) * k; col1 += (trm[1] - col1) * k; col2 += (trm[2] - col2) * k;
      }
      const o = (y * W + x) * 3;
      rgb[o] = Math.round(clamp01(col0) * 255); rgb[o + 1] = Math.round(clamp01(col1) * 255); rgb[o + 2] = Math.round(clamp01(col2) * 255);
      painted[y * W + x] = 1;
    }
  }
  fillEmpty(rgb, painted, W, H);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { width: W, height: H, rgb, uv: out, crop: [u0, v0, u1, v1], ms: t1 - t0 };
}

// every unpainted texel takes the colour of the nearest painted one (breadth first, four neighbours)
function fillEmpty(rgb, painted, W, H) {
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  for (let i = 0; i < W * H; i++) if (painted[i]) queue[tail++] = i;
  if (!tail) return;
  while (head < tail) {
    const i = queue[head++], x = i % W, y = (i - x) / W;
    const visit = (j) => {
      if (painted[j]) return;
      painted[j] = 1;
      rgb[3 * j] = rgb[3 * i]; rgb[3 * j + 1] = rgb[3 * i + 1]; rgb[3 * j + 2] = rgb[3 * i + 2];
      queue[tail++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }
}

// ---- PNG ----------------------------------------------------------------------------------------------------------

let CRC_TABLE = null;
function crc32(bytes, start, end) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An 8-bit RGB PNG of `rgb` (rows top to bottom), each row filtered by its left neighbour, deflated at level 9. */
export function encodePng(width, height, rgb) {
  const row = width * 3;
  const raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (row + 1), s = y * row;
    raw[o] = 1; // Sub
    for (let i = 0; i < row; i++) raw[o + 1 + i] = (rgb[s + i] - (i >= 3 ? rgb[s + i - 3] : 0)) & 0xff;
  }
  const idat = zlibSync(raw, { level: 9 });
  const chunks = [
    ['IHDR', Uint8Array.of(width >>> 24, width >>> 16 & 255, width >>> 8 & 255, width & 255, height >>> 24, height >>> 16 & 255, height >>> 8 & 255, height & 255, 8, 2, 0, 0, 0)],
    ['IDAT', idat],
    ['IEND', new Uint8Array(0)],
  ];
  const size = 8 + chunks.reduce((t, [, d]) => t + 12 + d.length, 0);
  const png = new Uint8Array(size);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let o = 8;
  for (const [type, data] of chunks) {
    const len = data.length;
    png.set([len >>> 24, len >>> 16 & 255, len >>> 8 & 255, len & 255], o);
    for (let k = 0; k < 4; k++) png[o + 4 + k] = type.charCodeAt(k);
    png.set(data, o + 8);
    const crc = crc32(png, o + 4, o + 8 + len);
    png.set([crc >>> 24, crc >>> 16 & 255, crc >>> 8 & 255, crc & 255], o + 8 + len);
    o += 12 + len;
  }
  return png;
}
