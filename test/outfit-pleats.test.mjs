// Knife pleats and a waistband (vrmx-studio Docs/plans/CLOTHING-NEXT.md, "Pleats"): two optional recipe values. A skirt
// or a dress's `pleatShape: 'knife'` stands its cloth out across each pleat and folds it back at a crease, the fold
// deepening from none at the top to the hem; a skirt's `waistband` is a band round its top that the pleats come out from
// under. A recipe without them builds what it built before.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, makeGarment, checkRecipe } from '../src/outfit/index.js';
import { outfitLandmarks } from '../src/outfit/levels.js';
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
  // the troughs are on the soft skirt's (whose pleats are nothing at their troughs)
  for (let k = 0; k < nR; k++) for (let m = 0; m < n; m++) assert.ok(Math.abs(rad(K, k, m * per) - rad(S, k, m * per)) < 1e-6);
  // at the hem: out at a third, two thirds and all of the depth, then back in; deeper ring by ring
  let was = 0;
  for (let k = 1; k < nR; k++) {
    // (the soft skirt's cloth at the peak's column is its ring and a little: the knife's stands that much further out)
    const d3 = rad(K, k, 3) - rad(S, k, 3);
    assert.ok(d3 >= was - 1e-4, `deeper at ring ${k}`); was = d3;
  }
  const k = nR - 1, peak = rad(K, k, 3) - rad(K, k, 4), first = rad(K, k, 1) - rad(K, k, 0);
  assert.ok(peak > 0.012 && peak < 0.02, `the fold at the hem is ${(peak * 1000).toFixed(1)} mm`);
  assert.ok(first > 0.003, 'it stands out from the first column');
});

test('a waistband: no pleats on it, out from the skirt, and a ledge at its foot', { skip: noSpec }, () => {
  const B = body(), cz = outfitLandmarks(B.joints).hipsZ, n = 20, nA = 80, row = nA + 1;
  const P = skirtOf(makeGarment(B, plain('skirt', { pleats: n, pleatShape: 'knife', waistband: 0.5 })));
  const Q = skirtOf(makeGarment(B, plain('skirt', { pleats: n, waistband: 0.5 })));
  const rad = (k, a) => { const i = (k * row + a) * 3; return Math.hypot(P[i], P[i + 2] - cz); }, y = (k) => P[k * row * 3 + 1];
  assert.ok(Math.abs(y(0) - y(3) - 0.035) < 1e-4, 'a band of 3.5 cm for 0.5');
  // the band is the same with knife pleats as with soft ones under it: neither folds it
  assert.deepEqual([...P.slice(0, 4 * row * 3)], [...Q.slice(0, 4 * row * 3)], 'no fold on the band');
  assert.ok(Math.abs(y(3) - y(4) - 0.002) < 1e-5 && rad(3, 0) - rad(4, 0) > 0.0015, 'a ledge at its foot');
});
