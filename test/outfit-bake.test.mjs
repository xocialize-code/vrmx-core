// The texture bake (src/outfit/bake.js): every preset's UVs give each texel one place on the cloth, trim lands at
// the hems, the PNG holds the bake's pixels, the same look bakes to the same bytes, and a pattern's repeat is the
// size asked on the cloth.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unzlibSync } from 'fflate';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { buildOutfit } from '../src/outfit/layers.js';
import { newRecipe } from '../src/outfit/recipe.js';
import { PRESET_IDS } from '../src/outfit/presets.js';
import { needsBake, bakePart, encodePng, BAKED_PATTERNS, OUTFIT_BAKE_VERSION } from '../src/outfit/bake.js';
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
  // (bake 4: a shell's pattern is laid on its cloth; until then this was b64b261661f0fc95)
  assert.equal(OUTFIT_BAKE_VERSION, 4);
  assert.equal(`${b.width}x${b.height}`, '512x256');
  assert.equal(createHash('sha256').update(png).digest('hex').slice(0, 16), '14fa1a4065e92ed8');
  // a lathe is its own cloth: a skirt's plaid bakes as it did before bake 4
  const sk = newRecipe('skirt', { values: { pleatShape: 'soft', waistband: 0 } });
  sk.look.pattern = { type: 'plaid', scale: 1, image: null };
  const sb = bakePart(makeGarment(body(), sk).parts[0], sk.look);
  assert.equal(`${sb.width}x${sb.height}`, '1024x256');
  assert.equal(createHash('sha256').update(encodePng(sb.width, sb.height, sb.rgb)).digest('hex').slice(0, 16), '5360aa31e58009d8');
});

// The dots a baked part shows, read back on the part's own surface as built (`position` and `index`, not the rest
// shapes the bake reads): each texel stands for as much cloth as its triangle has for each of its texels, a dot is
// the texels nearer the pattern's colour than the cloth's that touch, and a whole one touches no edge of the part's
// UVs. → the whole dots' areas in m², sorted
function dotAreas(part, b, base, pat) {
  const { width: W, height: H, rgb, uv } = b, I = part.index, P = part.position;
  const each = new Float32Array(W * H).fill(-1);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], q = I[t + 1], c = I[t + 2];
    const ax = uv[2 * a] * W, ay = uv[2 * a + 1] * H, bx = uv[2 * q] * W, by = uv[2 * q + 1] * H, cx = uv[2 * c] * W, cy = uv[2 * c + 1] * H;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const ux = P[3 * q] - P[3 * a], uy = P[3 * q + 1] - P[3 * a + 1], uz = P[3 * q + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    const cloth = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / Math.abs(d);
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.floor(Math.max(ay, by, cy))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.floor(Math.max(ax, bx, cx))); x++) {
        const w0 = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / d, w1 = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / d;
        if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) each[y * W + x] = cloth;
      }
    }
  }
  const way = pat.map((v, k) => v - base[k]), len = way.reduce((s, v) => s + v * v, 0);
  const on = (o) => each[o] >= 0 && way.reduce((s, v, k) => s + (rgb[3 * o + k] - base[k]) * v, 0) / len > 0.5;
  const seen = new Uint8Array(W * H), areas = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !on(s)) continue;
    let area = 0, whole = true;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const o = stack.pop(), x = o % W, y = (o - x) / W;
      area += each[o];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy, o2 = yy * W + xx;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || each[o2] < 0) whole = false;
        else if (!seen[o2] && on(o2)) { seen[o2] = 1; stack.push(o2); }
      }
    }
    if (whole) areas.push(area);
  }
  return areas.sort((x, y) => x - y);
}

test('a pattern\'s repeat is the size asked on the cloth as built, on cloth that stands off the body too', { skip: noSpec }, () => {
  // a dot at scale 1 is a disc 0.28 of the 30 mm repeat in radius
  const asked = Math.PI * (0.28 * 0.03) ** 2;
  // (at the skin a shell is grown from, as until bake 4, the middle dot was 1.25 times this on the T-shirt, 1.42 on
  // the trousers and 1.90 on the jacket, whose dots ran from 1.3 to 3.0 between the quartiles)
  for (const id of ['tshirt', 'pants', 'jacket']) {
    const r = newRecipe(id);
    r.look.colors = { ...r.look.colors, base: '#202020', pattern: '#f0f0f0', trim: '#202020' };
    r.look.pattern = { type: 'dots', scale: 1, image: null };
    const part = makeGarment(body(), r).parts[0];
    assert.equal(part.name, 'shell');
    const areas = dotAreas(part, bakePart(part, r.look), rgbOf(r.look.colors.base), rgbOf(r.look.colors.pattern));
    const at = (f) => areas[Math.floor(f * areas.length)] / asked;
    assert.ok(areas.length > 200, `${id}: ${areas.length} whole dots`);
    assert.ok(at(0.5) > 0.9 && at(0.5) < 1.2, `${id}: the middle dot is ${at(0.5).toFixed(2)} of the size asked`);
    assert.ok(at(0.75) / at(0.25) < 1.35, `${id}: dots from ${at(0.25).toFixed(2)} to ${at(0.75).toFixed(2)} of the size asked between the quartiles`);
  }
});

test('a pattern too fine for a texel sized at the skin gets a texture sized on the cloth; denim and plaid keep theirs', { skip: noSpec }, () => {
  // the cloth of a sweatshirt stands off the body: sized at the skin its texels cover 3.7 mm of cloth across, which a
  // knit's 16 mm repeat and a dot's 30 mm do not stand (bake.js SOFTENS)
  const size = (id, type) => {
    const r = newRecipe(id, { look: { pattern: { type, scale: 1, image: null } } });
    const b = bakePart(makeGarment(body(), r).parts[0], r.look);
    return `${b.width}x${b.height}`;
  };
  assert.deepEqual(['none', 'plaid', 'denim', 'camo', 'dots', 'knit'].map((type) => size('hoodie', type)), ['512x256', '512x256', '512x256', '512x256', '1024x256', '1024x256']);
  // the trousers preset's own denim keeps its size, and so its item's
  assert.equal(size('pants', 'denim'), '512x512');
  assert.equal(size('pants', 'knit'), '1024x512');
  // a knit keeps its contrast: the spread of the bake's red over the part's texels, white stitches on black
  const knit = newRecipe('hoodie', { look: { colors: { base: '#000000', pattern: '#ffffff', trim: '#000000' }, trimWidth: 0, pattern: { type: 'knit', scale: 1, image: null } } });
  const b = bakePart(makeGarment(body(), knit).parts[0], knit.look);
  let n = 0, s = 0, s2 = 0;
  for (let o = 0; o < b.rgb.length; o += 3) { n++; s += b.rgb[o]; s2 += b.rgb[o] * b.rgb[o]; }
  const spread = Math.sqrt(s2 / n - (s / n) ** 2);
  // (27 at the skin until bake 4; 11 at the cloth in a texture sized at the skin)
  assert.ok(spread > 20, `a knitted sweatshirt's spread is ${spread.toFixed(1)}`);
});

test('a patterned jacket bakes to the same texture over a sweatshirt as alone', { skip: noSpec }, () => {
  // the pattern is laid on the cloth's rest shape, which what is worn under it does not move (over a sweatshirt: over a
  // T-shirt the jacket no longer moves, since the edge rule keeps it off the sleeves' ends, VRMX-A D49)
  const look = { pattern: { type: 'plaid', scale: 1, image: null } };
  const alone = newRecipe('jacket', { look }), over = [newRecipe('hoodie'), newRecipe('jacket', { look })];
  const a = makeGarment(body(), alone).parts[0], b = buildOutfit(body(), over).at(-1).parts[0];
  let moved = 0;
  for (let i = 0; i < a.position.length; i++) moved = Math.max(moved, Math.abs(a.position[i] - b.position[i]));
  assert.ok(moved > 0.001, 'the jacket is pushed out over the sweatshirt');
  assert.deepEqual(bakePart(b, over[1].look).rgb, bakePart(a, alone.look).rgb);
});
