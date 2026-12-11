// Two things the bytes rest on (vrmx-studio Docs/plans/CLOTHING-NEXT.md, B7): the library's own hypot, which must give
// V8's Math.hypot bit for bit (what was made until now is made the same, and JavaScriptCore now makes it too), and
// the nearest-point search, which passes over far cells and must still give what the plain scan of every cell gives,
// the same triangle among several at one distance included.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hypot } from '../src/math.js';
import { makeSurface, nearest, nearestByScan } from '../src/fit/geom.js';
import { outfitBody, makeGarment, newRecipe } from '../src/outfit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

// a small generator of its own, so that the set is the same on every run
const random = (seed) => () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };

test('hypot gives V8\'s Math.hypot bit for bit: two, three and more parts, zeros, NaN, infinities, the very small', { skip: !process.versions.v8 }, () => {
  const rnd = random(0x9e3779b9);
  const val = () => { const k = rnd(), m = (rnd() - 0.5) * 2; return k < 0.08 ? 0 : k < 0.09 ? -0 : k < 0.092 ? NaN : k < 0.094 ? Infinity : k < 0.096 ? -Infinity : k < 0.3 ? m * 1e-9 : k < 0.5 ? m * 1e-3 : k < 0.85 ? m : k < 0.95 ? m * 1e6 : m * 1e-160; };
  let bad = 0;
  for (let i = 0; i < 600000; i++) {
    const k = i % 6, a = k < 2 ? [val(), val()] : k < 4 ? [val(), val(), val()] : k === 4 ? [val(), val(), val(), val()] : [val()];
    const ours = k === 0 ? hypot(a[0], a[1]) : k === 2 ? hypot(a[0], a[1], a[2]) : hypot(...a);
    if (!Object.is(ours, Math.hypot(...a))) bad++;
  }
  assert.equal(bad, 0);
  assert.equal(hypot(), 0);
  assert.equal(hypot(3, 4), 5);
});

test('nearest gives the plain scan\'s answer: the same triangle, point, distance and weights, ties and all', { skip: noSpec, timeout: 120000 }, () => {
  const body = outfitBody(specVrm());
  const surfaces = [[body.pos, body.index]];
  for (const id of ['tshirt', 'robe']) for (const p of makeGarment(body, newRecipe(id)).parts) surfaces.push([p.position, p.index]);
  const rnd = random(0x2545f491);
  let asked = 0, found = 0, ties = 0, bad = 0;
  for (const [verts, tris] of surfaces) {
    const s = makeSurface(verts, tris);
    for (const [pv] of surfaces) for (const radius of [0.015, 0.05, 0.2]) {
      // the points asked: vertices of the surface itself and of the others (many triangles at one distance), and each
      // moved off a little at random; fewer of the widest search, which is the slow one to scan whole
      for (let i = 0; i < pv.length; i += 3 * (radius > 0.1 ? 97 : 11)) for (const off of [0, 0.004, 0.03]) {
        const p = [pv[i] + (rnd() - 0.5) * 2 * off, pv[i + 1] + (rnd() - 0.5) * 2 * off, pv[i + 2] + (rnd() - 0.5) * 2 * off];
        const want = nearestByScan(s, p, radius), got = nearest(s, p, radius);
        asked++;
        if (!want || !got) { if (want || got) bad++; continue; }
        found++;
        if (off === 0 && want.d === 0) ties++;
        if (got.tri !== want.tri || !Object.is(Math.abs(got.d), want.d) || [0, 1, 2].some((k) => !Object.is(got.q[k], want.q[k]) || !Object.is(got.bary[k], want.bary[k]))) bad++;
      }
    }
  }
  assert.ok(asked > 20000 && found > 5000 && ties > 500, `${asked} asked, ${found} found, ${ties} on a vertex`);
  assert.equal(bad, 0);
});
