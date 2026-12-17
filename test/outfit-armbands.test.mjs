// A band on the arm (a wristband, an arm warmer, an arm cover) lies over gloves, whatever their order (FITTING.md §5.8
// rule 11). Gloves have no layer, so before this neither was built over the other, and a thick glove came through an
// arm cover worn over it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, wornOver, buildOutfit, makeGarment, outfitBody, isArmBand } from '../src/outfit/index.js';
import { AS_BEFORE } from '../src/outfit/then.js';
import { specVrm, noSpec } from './helpers.mjs';

const gloves = (values = {}) => newRecipe('gloves', { values });

test('a band on the arm lies over gloves, whatever the order; the build of then does not', () => {
  const g = gloves({ length: 1 });
  for (const band of [newRecipe('wristbands'), newRecipe('armcovers'), newRecipe('armcovers', { values: { side: 'left' } })]) {
    assert.equal(isArmBand(band), true);
    const after = wornOver([g, band]), before = wornOver([band, g]);
    assert.deepEqual([after[1], after[0]], [[0], []], `${band.preset}: named after the gloves`);
    assert.deepEqual([before[0], before[1]], [[1], []], `${band.preset}: named before the gloves`);
    assert.deepEqual(wornOver([band, g], { [AS_BEFORE]: true }), [[], []], `${band.preset}: as then`);
  }
  // other wraps and other garments are as they were
  assert.equal(isArmBand(g), false);
  assert.deepEqual(wornOver([newRecipe('socks'), g]), [[], []]);
});

// cylinder coordinates about the left forearm and upper arm: t along the arm from the wrist, the angle round it, the radius
function armCoords(J) {
  const segs = [[J.leftHand, J.leftLowerArm], [J.leftLowerArm, J.leftUpperArm]];
  return (p) => {
    let best = null, base = 0;
    for (const [a, b] of segs) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), u = d.map((x) => x / L);
      const w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], t = w[0] * u[0] + w[1] * u[1] + w[2] * u[2];
      const r = [w[0] - t * u[0], w[1] - t * u[1], w[2] - t * u[2]], rl = Math.hypot(...r);
      if (!best || (t >= -0.2 && t <= L && rl < best.r)) best = { t: base + Math.max(-0.2, Math.min(L, t)), ang: Math.atan2(r[2], r[1]), r: rl };
      base += L;
    }
    return best;
  };
}
const leftPoints = (g) => { const out = []; for (const p of g.parts) for (let i = 0; i < p.position.length; i += 3) if (p.position[i] > 0.12) out.push([p.position[i], p.position[i + 1], p.position[i + 2]]); return out; };
// the glove's points on the forearm within the band's length, and how many stand further out than the band beside them
function through(glove, band, J) {
  const C = armCoords(J), G = leftPoints(glove).map(C), B = leftPoints(band).map(C);
  const t0 = Math.min(...B.map((q) => q.t)) + 0.004, t1 = Math.max(...B.map((q) => q.t)) - 0.004;
  let inSpan = 0, out = 0;
  for (const g of G) {
    if (g.t < t0 || g.t > t1 || g.r > 0.06) continue;
    inSpan++;
    let nb = null, nd = Infinity;
    for (const b of B) { const da = Math.abs(Math.atan2(Math.sin(g.ang - b.ang), Math.cos(g.ang - b.ang))) * g.r, d = Math.hypot(g.t - b.t, da); if (d < nd) { nd = d; nb = b; } }
    if (nd < 0.02 && g.r > nb.r) out++;
  }
  return { inSpan, out };
}

test('a thick glove no longer comes through a tight arm cover; a band that does not meet the glove is as it was', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm());
  const g = gloves({ length: 1, thickness: 1 });
  const cover = newRecipe('armcovers', { values: { fit: 0, thickness: 0 } });
  const glove = makeGarment(body, g), apart = makeGarment(body, cover);
  const before = through(glove, apart, body.joints);
  assert.ok(before.inSpan > 100 && before.out > before.inSpan * 0.9, `built apart, the glove shows through (${before.out} of ${before.inSpan})`);
  const [, over] = buildOutfit(body, [g, cover]);
  const after = through(glove, over, body.joints);
  assert.equal(after.out, 0, `built over it, none shows (${after.out} of ${after.inSpan})`);
  assert.ok(over.cleared?.moved > 0, 'the cover was pushed out over the glove');
  // an armlet up the upper arm does not meet a short glove: built over it, it is built as it was alone
  const armlet = newRecipe('wristbands', { values: { rise: 0.85, length: 0.22, thickness: 0.6 } });
  const [, high] = buildOutfit(body, [gloves({ length: 0.25 }), armlet]), alone = makeGarment(body, armlet);
  high.parts.forEach((p, k) => assert.deepEqual(Array.from(p.position), Array.from(alone.parts[k].position), 'the armlet is vertex for vertex as alone'));
});

import { outfitItem, recipeOfItem } from '../src/outfit/index.js';
import { wornPlan } from '../src/fit/index.js';
import { readItem } from '../src/vrmxw.js';

test('worn as items, an arm cover is built over the gloves worn with it, put on before or after', { skip: noSpec, timeout: 600000 }, async () => {
  const SPEC = specVrm(), META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
  const read = async (bytes) => { const item = await readItem(bytes); return { manifest: item.manifest, fitting: null, recipe: await recipeOfItem(item) }; };
  const G = await read((await outfitItem(SPEC, gloves({ length: 1 }), { meta: META })).bytes);
  const C = await read((await outfitItem(SPEC, newRecipe('armcovers'), { meta: META })).bytes);
  for (const order of [[['g', G], ['c', C]], [['c', C], ['g', G]]]) {
    const plan = wornPlan(order.map(([id, it]) => ({ id, ...it })));
    const c = plan.byId.get('c'), g = plan.byId.get('g');
    assert.deepEqual([c.lies, c.apart, c.over.map((j) => plan.rows[j].id), g.over], [true, true, ['g'], []], order.map(([id]) => id).join(' then '));
  }
});
