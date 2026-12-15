// Knife pleats and a waistband (vrmx-studio Docs/plans/CLOTHING-NEXT.md, "Pleats"): two optional recipe values. A skirt
// or a dress's `pleatShape: 'knife'` stands its cloth out across each pleat and folds it back at a crease, the fold
// deepening from none at the top to the hem; a skirt's `waistband` is a band round its top that the pleats come out from
// under. A recipe without them builds what it built before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, makeGarment, checkRecipe } from '../src/outfit/index.js';
import { outfitLandmarks } from '../src/outfit/levels.js';
import { bakePart, partLooks, needsBake } from '../src/outfit/bake.js';
import { parseGlb } from '../src/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const body = () => outfitBody(parseGlb(specVrm()));
const plain = (fam, v) => { const r = newRecipe(fam); delete r.values.pleatShape; delete r.values.waistband; Object.assign(r.values, v); return r; };
const skirtOf = (g) => g.parts.find((p) => p.name === 'skirt').position;

test('the presets carry knife pleats, and a skirt\'s a waistband', () => {
  assert.equal(newRecipe('skirt').values.pleatShape, 'knife');
  assert.equal(newRecipe('skirt').values.waistband, 0.5);
  assert.equal(newRecipe('dress').values.pleatShape, 'knife');
  assert.equal(newRecipe('dress').values.waistband, undefined);
});

test('the values are checked', () => {
  assert.equal(checkRecipe(plain('skirt', { pleats: 12, pleatShape: 'knife', waistband: 0.4 })).length, 0);
  assert.ok(checkRecipe(plain('skirt', { pleats: 12, pleatShape: 'zigzag' })).length > 0);
  assert.ok(checkRecipe(plain('skirt', { waistband: 2 })).length > 0);
  assert.ok(checkRecipe(plain('dress', { waistband: 0.5 })).length > 0, 'a dress has no waistband');
});

test('a recipe without the values builds as one with soft pleats and no band', { skip: noSpec }, () => {
  const B = body();
  for (const [fam, v] of [['skirt', { pleats: 20 }], ['skirt', { pleats: 0 }], ['dress', { pleats: 12 }]]) {
    const a = skirtOf(makeGarment(B, plain(fam, v))), b = skirtOf(makeGarment(B, plain(fam, { ...v, pleatShape: 'soft', ...(fam === 'skirt' ? { waistband: 0 } : {}) })));
    assert.deepEqual([...a], [...b], `${fam} ${JSON.stringify(v)}`);
  }
});

test('knife pleats: a straight rise over three quarters, the fold over the last, deeper to the hem, never in', { skip: noSpec }, () => {
  const B = body(), cz = outfitLandmarks(B.joints).hipsZ, n = 20, per = 4, nA = n * per, row = nA + 1, nR = 30;
  const K = skirtOf(makeGarment(B, plain('skirt', { pleats: n, pleatShape: 'knife' }))), S = skirtOf(makeGarment(B, plain('skirt', { pleats: n })));
  const rad = (P, k, a) => { const i = (k * row + a) * 3; return Math.hypot(P[i], P[i + 2] - cz); };
  // the troughs are on the soft skirt's ring (whose pleats are nothing at their troughs) down to the middle, then off it
  // in a straight line, the same at every trough, to 0.3 of the depth at the hem (0.3 of 12 to 20 mm)
  const yOf = (k) => K[k * row * 3 + 1], down = (k) => (yOf(0) - yOf(k)) / (yOf(0) - yOf(nR - 1));
  const atHem = rad(K, nR - 1, 0) - rad(S, nR - 1, 0);
  assert.ok(atHem > 0.3 * 0.012 && atHem < 0.3 * 0.02, `the trough at the hem ${(atHem * 1000).toFixed(2)} mm off`);
  for (let k = 0; k < nR; k++) for (let m = 0; m < n; m++) {
    const lift = rad(K, k, m * per) - rad(S, k, m * per);
    const want = atHem * Math.max(0, Math.min(1, (down(k) - 0.5) / 0.5));
    assert.ok(Math.abs(lift - want) < 1e-5, `the trough at ring ${k}: ${(lift * 1000).toFixed(2)} mm off, not ${(want * 1000).toFixed(2)}`);
  }
  // at the hem: out at a third, two thirds and all of the depth, then back in; deeper ring by ring
  let was = 0;
  for (let k = 1; k < nR; k++) {
    // (the soft skirt's cloth at the peak's column is its ring and a little: the knife's stands that much further out)
    const d3 = rad(K, k, 3) - rad(S, k, 3);
    assert.ok(d3 >= was - 1e-4, `deeper at ring ${k}`); was = d3;
  }
  const k = nR - 1, peak = rad(K, k, 3) - rad(K, k, 4), first = rad(K, k, 1) - rad(K, k, 0);
  // (the fold goes back to the next trough: 0.7 of the depth)
  assert.ok(peak > 0.7 * 0.012 && peak < 0.7 * 0.02 + 0.001, `the fold at the hem is ${(peak * 1000).toFixed(1)} mm`);
  assert.ok(first > 0.003, 'it stands out from the first column');
});

test('a waistband: no pleats on it, standing out from the skirt, the rings evenly spaced', { skip: noSpec }, () => {
  const B = body(), cz = outfitLandmarks(B.joints).hipsZ, n = 20, nA = 80, row = nA + 1;
  const P = skirtOf(makeGarment(B, plain('skirt', { pleats: n, pleatShape: 'knife', waistband: 0.5 })));
  const Q = skirtOf(makeGarment(B, plain('skirt', { pleats: n, waistband: 0.5 })));
  const R = skirtOf(makeGarment(B, plain('skirt', { pleats: n })));
  const rad = (X, k, a) => { const i = (k * row + a) * 3; return Math.hypot(X[i], X[i + 2] - cz); }, y = (k) => P[k * row * 3 + 1];
  const step = y(0) - y(1), inBand = [];
  for (let k = 0; y(0) - y(k) <= 0.035 + 1e-9; k++) inBand.push(k);
  const h = y(0) - y(inBand.at(-1));
  assert.ok(h <= 0.035 + 1e-9 && h > 0.035 - step, `a band of 3.5 cm for 0.5, to the ring under it (${(h * 1000).toFixed(1)} mm)`);
  for (let k = 1; k < 29; k++) assert.ok(Math.abs(y(k - 1) - y(k) - step) < 1e-6, 'the rings keep their even spacing');
  // the band is the same with knife pleats as with soft ones under it: neither folds it
  const last = inBand.at(-1);
  assert.deepEqual([...P.slice(0, (last + 1) * row * 3)], [...Q.slice(0, (last + 1) * row * 3)], 'no fold on the band');
  for (const k of inBand) for (const a of [0, 20, 40, 60]) {
    const d = rad(Q, k, a) - rad(R, k, a);
    assert.ok(d > 0.0015 && d < 0.0025, `the band stands 2 mm out (ring ${k}, ${(d * 1000).toFixed(2)} mm)`);
  }
});

test('knife pleats are painted: the face folding back in shade, each panel lighter toward the fold; a band a line at its foot', { skip: noSpec }, () => {
  const B = body();
  const baked = (values, base) => {
    const r = plain('skirt', values);
    r.look = { ...r.look, pattern: { type: 'none', scale: 1, image: null }, colors: { ...r.look.colors, base, trim: base } };
    const g = makeGarment(B, r), looks = partLooks(r.look, g.parts), i = g.parts.findIndex((p) => p.name === 'skirt');
    if (!needsBake(looks[i])) return null;
    const b = bakePart(g.parts[i], looks[i]), [u0, v0, u1, v1] = b.crop;
    const at = (u, v) => { const x = Math.min(b.width - 1, Math.floor((u - u0) / (u1 - u0) * b.width)), y = Math.min(b.height - 1, Math.floor((v - v0) / (v1 - v0) * b.height)), o = (y * b.width + x) * 3; return (b.rgb[o] + b.rgb[o + 1] + b.rgb[o + 2]) / 3; };
    return { at, pleatPaint: g.parts[i].pleatPaint };
  };
  for (const n of [12, 20]) {
    const u = (ph) => (3 + ph) / n, hem = 0.96;
    for (const base of ['#5a6a8a', '#d8d0c0']) {
      const b = baked({ pleats: n, pleatShape: 'knife' }, base), mid = b.at(u(0.375), hem), fold = b.at(u(0.875), hem);
      assert.ok(fold <= mid * 0.82, `${n} pleats on ${base}: the folding face ${fold.toFixed(0)} against the panel's ${mid.toFixed(0)}`);
    }
    const d = baked({ pleats: n, pleatShape: 'knife' }, '#2b2d34'), mid = d.at(u(0.375), hem), edge = d.at(u(0.72), hem);
    assert.ok(edge >= mid * 1.25, `${n} pleats on #2b2d34: the panel's edge ${edge.toFixed(0)} against its middle ${mid.toFixed(0)}`);
  }
  // a band: a line at its foot
  const b = baked({ pleats: 20, pleatShape: 'knife', waistband: 0.5 }, '#5a6a8a'), at = b.pleatPaint.band;
  assert.ok(b.at(0.51, at) < b.at(0.51, at / 2) * 0.75, 'a dark line at the band\'s foot on mid cloth');
  // soft pleats, and a skirt without the values, are not painted
  assert.equal(baked({ pleats: 20 }, '#5a6a8a'), null, 'soft pleats are not painted');
  assert.equal(baked({ pleats: 0 }, '#5a6a8a'), null, 'a plain skirt is not painted');
});

test('a Pleated skirt preset: twelve knife pleats under a band, a quiet plaid; the Skirt preset has no pleats', () => {
  const p = newRecipe('pleated'), s = newRecipe('skirt');
  assert.equal(p.family, 'skirt');
  assert.deepEqual([p.values.pleats, p.values.pleatShape, p.values.waistband, p.look.pattern.type], [12, 'knife', 0.5, 'plaid']);
  assert.equal(s.values.pleats, 0, 'a skirt read from a picture is not pleated');
});

test('a knife skirt\'s pattern jumps at each fold, below the pleats\' top, and nowhere above it', { skip: noSpec }, () => {
  const B = body(), r = newRecipe('pleated'), g = makeGarment(B, r), looks = partLooks(r.look, g.parts), i = g.parts.findIndex((p) => p.name === 'skirt');
  const part = g.parts[i], a = bakePart(part, looks[i]);
  const still = { ...part, pleatPaint: { ...part.pleatPaint, shift: 0 } }, b = bakePart(still, partLooks(r.look, g.parts.map((p, k) => (k === i ? still : p)))[i]);
  assert.ok(part.pleatPaint.shift > 0.02 && part.pleatPaint.shift < 0.04, `the cloth folded under: ${(part.pleatPaint.shift * 1000).toFixed(1)} mm`);
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  const [, v0, , v1] = a.crop, from = part.pleatPaint.from;
  let above = 0, below = 0;
  for (let y = 0; y < a.height; y++) {
    const v = v0 + (y + 0.5) / a.height * (v1 - v0);
    for (let x = 0; x < a.width; x++) {
      const o = (y * a.width + x) * 3, d = Math.abs(a.rgb[o] - b.rgb[o]) + Math.abs(a.rgb[o + 1] - b.rgb[o + 1]) + Math.abs(a.rgb[o + 2] - b.rgb[o + 2]);
      if (d > 6) { if (v < from - 0.01) above++; else if (v > from + 0.01) below++; }
    }
  }
  assert.equal(above, 0, 'above the pleats the plaid is as it was');
  assert.ok(below > a.width * a.height * 0.05, `below them it moves (${below} texels)`);
});
