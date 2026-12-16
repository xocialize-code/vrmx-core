// What held things are painted with: the wrap or the finish of a handle, and the light on a blade. Small pictures that
// repeat along a handle, or run once along a blade. 8-bit RGB, rows from the top; v runs down the picture.

import { hypot } from '../math.js';
import { encodePng } from '../outfit/bake.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * Math.min(1, Math.max(0, t)));
const dark = (c, t) => mix(c, [18, 12, 30], t), light = (c, t) => mix(c, [255, 255, 255], t);
const part = (x) => x - Math.floor(x);
const step = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/** One repeat of a handle's paint: metres along the handle, and (u around, v along, its two colours) → a colour. */
const FINISHES = {
  plain: { label: 'Plain', at: (u, v, a) => a },
  // a strip of leather wound round: each turn lit at its upper edge, dark where the next one starts
  wrap: { label: 'Leather wrap', long: 0.012, at: (u, v, a, b) => { const t = part(v + u); return t < 0.14 ? dark(a, 0.55) : mix(light(a, 0.16), dark(a, 0.18), step(0.14, 1, t)); } },
  cord: { label: 'Cord', long: 0.005, at: (u, v, a) => { const t = Math.abs(part(v + u * 0.5) - 0.5) * 2; return mix(light(a, 0.18), dark(a, 0.5), t * t); } },
  // two ribbons crossed over the ground: the diamonds left between them show the second colour
  diamond: { label: 'Crossed ribbon', long: 0.026, at: (u, v, a, b) => {
    const p = Math.abs(part(u * 2 + v) - 0.5) * 2, q = Math.abs(part(u * 2 - v) - 0.5) * 2, over = part(v) < 0.5 ? [p, q] : [q, p];
    for (const t of over) if (t < 0.62) return t > 0.5 ? dark(a, 0.45) : mix(light(a, 0.12), a, t * 2);
    return mix(b, dark(b, 0.15), part(u * 24) < 0.5 === part(v * 12) < 0.5 ? 1 : 0);
  } },
  // grain along the handle, with a knot or two
  wood: { label: 'Wood', long: 0.36, size: [128, 512], at: (u, v, a, b) => {
    const w = 2 * Math.PI, bend = 0.05 * Math.sin(w * v) + 0.025 * Math.sin(w * (3 * v + u)), g = Math.sin(w * (7 * (u + bend))) * 0.5 + Math.sin(w * (17 * (u + bend * 1.4) + 0.2 * Math.sin(w * v))) * 0.35;
    const k = hypot((part(u + 0.23) - 0.5) * 2.2, (part(v + 0.1) - 0.5) * 9), knot = k < 1 ? (1 - k) * (0.6 + 0.4 * Math.sin(k * 20)) : 0;
    return mix(g > 0.5 ? dark(a, 0.28) : g < -0.45 ? light(a, 0.12) : a, dark(a, 0.5), knot);
  } },
  // bright bands at each turn of a thread, on a lacquered ground
  spiral: { label: 'Gold spiral', long: 0.09, at: (u, v, a, b) => { const t = Math.abs(part(v + u) - 0.5) * 2; return t < 0.2 ? mix(light(b, 0.35), b, t * 5) : t < 0.26 ? dark(a, 0.5) : a; } },
  marble: { label: 'Marble', long: 0.3, size: [128, 512], at: (u, v, a, b) => {
    const w = 2 * Math.PI, t = u + v * 2 + 0.16 * Math.sin(w * (u + v)) + 0.09 * Math.sin(w * (2 * u - 3 * v)) + 0.04 * Math.sin(w * (5 * u + 4 * v)), l = Math.abs(part(t) - 0.5) * 2;
    return l < 0.06 ? mix(b, a, 0.25) : l < 0.16 ? mix(b, a, 0.75) : light(a, 0.1 * Math.sin(w * t) + 0.05);
  } },
  scales: { label: 'Scales', long: 0.02, at: (u, v, a) => {
    const row = Math.floor(v * 2), x = part(u * 6 + (row % 2) * 0.5) - 0.5, y = part(v * 2), d = hypot(x * 1.5, y);
    return d > 0.86 ? dark(a, 0.5) : mix(light(a, 0.25), dark(a, 0.15), d);
  } },
};
export const HANDLE_FINISHES = Object.freeze(Object.fromEntries(Object.entries(FINISHES).map(([k, f]) => [k, Object.freeze({ label: f.label, long: f.long || 0 })])));

function painted(width, height, at) {
  const out = new Uint8Array(width * height * 3), S = 3;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sum = [0, 0, 0];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) at((x + (i + 0.5) / S) / width, (y + (j + 0.5) / S) / height).forEach((c, k) => { sum[k] += c; });
    sum.forEach((c, k) => { out[(y * width + x) * 3 + k] = Math.round(c / (S * S)); });
  }
  return encodePng(width, height, out);
}

/** A handle's paint as a PNG, one repeat of it; null for a plain one (a colour is enough). */
export function handlePaint(finish, colour, second) {
  const f = FINISHES[finish], [w, h] = f.size || [128, 128];
  return f.long ? painted(w, h, (u, v) => f.at(u, v, rgb(colour), rgb(second))) : null;
}

/**
 * A blade's paint as a PNG: a bright honed edge, its two sides apart in tone, and light lying across it.
 *   edges: 1 (a back) | 2; ridge: 0..1, where its ridge runs; wave: the honed line waves, as on a tempered blade
 */
export function bladePaint(colour, { edges = 2, ridge = 0.5, wave = false } = {}) {
  const c = rgb(colour);
  return painted(64, 512, (u, v) => {
    const honed = wave ? 0.2 + 0.035 * Math.sin(v * 70) + 0.02 * Math.sin(v * 173) : 0.13;
    if (u < honed || (edges === 2 && u > 1 - honed)) return light(c, 0.72);
    const tone = u < ridge ? light(c, 0.2) : dark(c, 0.16);
    if (Math.abs(u - ridge) < 0.02) return light(c, 0.6);
    const shine = part(v * 1.5 - u * 0.12 + 0.2); // a wide streak and a thin one, across
    return shine < 0.09 || (shine > 0.12 && shine < 0.14) ? light(tone, 0.5) : mix(tone, dark(c, 0.3), step(0.16, 0, v));
  });
}

/** A cut stone's paint: a side to each of six bands, apart in tone, each lit along one edge and toward the tip. */
export function gemPaint(colour) {
  const c = rgb(colour), tones = [0.34, -0.12, 0.14, -0.3, 0.02, 0.22], tone = (t) => (t > 0 ? light(c, t) : dark(c, -t));
  return painted(96, 128, (u, v) => {
    const k = Math.min(5, Math.floor(u * 6)), q = part(u * 6), m = tone(tones[k]), slash = v - q * 0.1;
    if (q < 0.07) return light(c, 0.7);
    return slash > 0.62 && slash < 0.68 ? light(m, 0.45) : mix(m, light(m, 0.5), step(0.6, 1, v) * 0.8);
  });
}

/** A smooth stone's: deep below, bright above, with a bright bow under it and a light on each side of it. */
export function orbPaint(colour) {
  const c = rgb(colour);
  return painted(128, 128, (u, v) => {
    const q = part(u * 2), spot = hypot((q - 0.36) * 4.4, (v - 0.7) * 7), small = hypot((q - 0.56) * 9, (v - 0.58) * 14);
    if (spot < 0.62 || small < 0.5) return light(c, 0.9);
    const m = v < 0.5 ? mix(dark(c, 0.32), c, v * 2) : mix(c, light(c, 0.3), (v - 0.5) * 2);
    return mix(m, light(c, 0.45), step(0.12, 0.2, v) * step(0.34, 0.24, v) * 0.6);
  });
}
