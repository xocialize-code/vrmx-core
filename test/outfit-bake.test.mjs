// The texture bake (src/outfit/bake.js): every preset's UVs give each texel one place on the cloth, trim lands at
// the hems, the PNG holds the bake's pixels, and the same look bakes to the same bytes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unzlibSync } from 'fflate';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { PRESET_IDS } from '../src/outfit/presets.js';
import { needsBake, bakePart, encodePng, BAKED_PATTERNS } from '../src/outfit/bake.js';
import { specVrm, noSpec } from './helpers.mjs';

let SPEC, BODY;
const body = () => (BODY ??= outfitBody(SPEC ??= specVrm()));
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

test('a flat look needs no bake; a pattern, or trim of another colour, does', () => {
  const look = (o) => ({ colors: { base: '#112233', pattern: '#ffffff', trim: '#112233' }, trimWidth: 0.01, pattern: { type: 'none', scale: 1, image: null }, ...o });
  assert.equal(needsBake(look()), false);
  assert.equal(needsBake(look({ colors: { base: '#112233', pattern: '#fff', trim: '#AA0000' } })), true);
  assert.equal(needsBake(look({ colors: { base: '#112233', pattern: '#fff', trim: '#aa0000' }, trimWidth: 0 })), false);
  assert.equal(needsBake(look({ pattern: { type: 'plaid', scale: 1 } })), true);
  assert.equal(needsBake(look({ pattern: { type: 'image', scale: 1 } })), false); // no picture to draw yet
  assert.ok(BAKED_PATTERNS.includes('camo') && !BAKED_PATTERNS.includes('image'));
});

test('every preset: no texel is claimed by two places on the cloth', { skip: noSpec }, () => {
  for (const id of PRESET_IDS) {
    const g = makeGarment(body(), newRecipe(id));
    for (const part of g.parts) {
      const { width: W, height: H, uv } = bakePart(part, newRecipe(id).look);
      const owner = new Float32Array(W * H * 3).fill(NaN);
      const I = part.index, P = part.restPosition;
      let clash = 0;
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
        const A = [uv[2 * a] * W, uv[2 * a + 1] * H], B = [uv[2 * b] * W, uv[2 * b + 1] * H], C = [uv[2 * c] * W, uv[2 * c + 1] * H];
        const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
        if (Math.abs(d) < 1e-12) continue;
        for (let y = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); y <= Math.min(H - 1, Math.floor(Math.max(A[1], B[1], C[1]))); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); x <= Math.min(W - 1, Math.floor(Math.max(A[0], B[0], C[0]))); x++) {
            const w0 = ((B[1] - C[1]) * (x + 0.5 - C[0]) + (C[0] - B[0]) * (y + 0.5 - C[1])) / d;
            const w1 = ((C[1] - A[1]) * (x + 0.5 - C[0]) + (A[0] - C[0]) * (y + 0.5 - C[1])) / d;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const q = [0, 1, 2].map((k) => w0 * P[3 * a + k] + w1 * P[3 * b + k] + w2 * P[3 * c + k]);
            const o = (y * W + x) * 3;
            if (Number.isNaN(owner[o])) owner.set(q, o);
            else if (Math.hypot(q[0] - owner[o], q[1] - owner[o + 1], q[2] - owner[o + 2]) > 0.02) clash++;
          }
        }
      }
      assert.equal(clash, 0, `${id} ${part.name}: ${clash} texels claimed twice`);
      // the part's UVs sit inside the texture, cropped to the rectangle they use
      let lo = Infinity, hi = -Infinity;
      for (const v of uv) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      assert.ok(lo > 0 && hi < 1, `${id} ${part.name}: uv ${lo}..${hi}`);
    }
  }
});

test('trim takes the hems, the cloth away from them keeps its colour', { skip: noSpec }, () => {
  for (const id of ['jacket', 'witchhat', 'hoodie']) {
    const r = newRecipe(id);
    const part = makeGarment(body(), r).parts[0];
    const b = bakePart(part, r.look);
    const trim = rgbOf(r.look.colors.trim), base = rgbOf(r.look.colors.base);
    let atHem = 0, hemTrim = 0, away = 0, awayBase = 0;
    for (let i = 0; i < part.count; i++) {
      const x = Math.min(b.width - 1, Math.floor(b.uv[2 * i] * b.width)), y = Math.min(b.height - 1, Math.floor(b.uv[2 * i + 1] * b.height));
      const px = Array.from(b.rgb.subarray((y * b.width + x) * 3, (y * b.width + x) * 3 + 3));
      const near = (c) => Math.max(...c.map((v, k) => Math.abs(v - px[k]))) <= 2;
      if (part.trim[i] < r.look.trimWidth * 0.4) { atHem++; if (near(trim)) hemTrim++; }
      if (part.trim[i] > r.look.trimWidth * 2.5) { away++; if (near(base)) awayBase++; }
    }
    assert.ok(atHem > 10 && hemTrim / atHem > 0.9, `${id}: ${hemTrim}/${atHem} hem vertices on trim`);
    assert.ok(away > 10 && awayBase / away > 0.97, `${id}: ${awayBase}/${away} vertices away from hems on the base colour`);
  }
});

test('the PNG holds the bake\'s pixels; the same look bakes to the same bytes', { skip: noSpec }, () => {
  const r = newRecipe('hoodie');
  r.look.pattern = { type: 'plaid', scale: 1, image: null };
  const part = makeGarment(body(), r).parts[0];
  const b = bakePart(part, r.look);
  const png = encodePng(b.width, b.height, b.rgb);
  // undo the Sub filter on each row
  const raw = unzlibSync(png.subarray(41, png.length - 16)), row = b.width * 3;
  const out = new Uint8Array(row * b.height);
  for (let y = 0; y < b.height; y++) {
    assert.equal(raw[y * (row + 1)], 1);
    for (let i = 0; i < row; i++) out[y * row + i] = (raw[y * (row + 1) + 1 + i] + (i >= 3 ? out[y * row + i - 3] : 0)) & 0xff;
  }
  assert.deepEqual(out, b.rgb);
  // every texel painted (the nearest painted colour fills the rest), and the plaid's two colours both there
  const cols = new Set();
  for (let i = 0; i < b.rgb.length; i += 3) cols.add((b.rgb[i] << 16) | (b.rgb[i + 1] << 8) | b.rgb[i + 2]);
  assert.ok(cols.size > 20);
  const again = bakePart(part, r.look);
  assert.deepEqual(encodePng(again.width, again.height, again.rgb), png);
  // pinned: a change to what the bake paints shows here (and OUTFIT_BAKE_VERSION moves with it). The same hash read
  // in the app's page (JavaScriptCore) says the bytes are the same in both engines
  assert.equal(`${b.width}x${b.height}`, '512x256');
  assert.equal(createHash('sha256').update(png).digest('hex').slice(0, 16), 'fd3797175374bc6c');
});
