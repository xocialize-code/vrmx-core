// What the bytes rest on (vrmx-studio Docs/plans/CLOTHING-NEXT.md, B7): the library's own hypot, which must give V8's
// Math.hypot bit for bit (what was made until now is made the same, and JavaScriptCore now makes it too).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hypot } from '../src/math.js';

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
