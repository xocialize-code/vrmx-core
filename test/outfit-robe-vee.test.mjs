// A robe's front opening widening into a V, where its skirt starts, and its flare going behind (src/outfit/build.js
// sweepSkirt `vee`, `back`, `room`, robeTopY; the Long robe preset).
//
// All three are optional recipe values of a robe (`vee`, `drop`, `backFlare`, 0–1): a recipe without them is the robe
// it was. With `drop` the skirt starts lower, from the waist to the high hip, the robe's body shut down to there, and
// the skirt is given more room the lower it starts, so that a thigh raised to sit does not come through it.
// With `vee` each front edge moves in from its place at the waist, most of the way in the upper half of the skirt;
// with `backFlare` the flare goes to the sides and back and the front edges fall nearly straight down, never inside
// a skirt or a dress the robe is worn over.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, fieldsOf, newRecipe, checkRecipe, outfitBody, makeGarment, buildOutfit, outfitItem } from '../src/outfit/index.js';
import { makeSurface, nearest } from '../src/fit/index.js';
import { checkItem } from '../src/checker.js';
import { specVrm, noSpec } from './helpers.mjs';

let BODY = null;
const body = () => (BODY ??= outfitBody(specVrm()));
const mk = (id, values = {}) => { const r = newRecipe(id); Object.assign(r.values, values); return r; };
const skirtOf = (g) => g.parts.find((p) => p.name === 'skirt');

// the skirt's rings, sampled at a part of the way down: [{ w, front, back, opening (degrees, round the front) }]
function profile(g, at = [0.05, 0.25, 0.5, 0.75, 0.97]) {
  // (the rings are level: each a height of its own, top to hem)
  const P = skirtOf(g).position, levels = new Map();
  for (let i = 0; i < P.length; i += 3) { const k = Math.round(P[i + 1] * 1000); (levels.get(k) || levels.set(k, []).get(k)).push([P[i], P[i + 2]]); }
  const rings = [...levels.keys()].sort((a, b) => b - a).filter((k) => levels.get(k).length > 8);
  return at.map((t) => {
    const band = levels.get(rings[Math.round(t * (rings.length - 1))]);
    const xs = band.map((p) => p[0]), zs = band.map((p) => p[1]);
    const front = Math.max(...zs), back = Math.min(...zs), cz = (front + back) / 2;
    const ang = band.map(([x, z]) => (Math.atan2(x, z - cz) * 180) / Math.PI).sort((a, b) => a - b);
    let opening = 0;
    for (let i = 0; i + 1 < ang.length; i++) if (ang[i] <= 0 && ang[i + 1] >= 0) opening = ang[i + 1] - ang[i];
    return { w: Math.max(...xs) - Math.min(...xs), front, back, opening };
  });
}

test('the vocabulary: vee, drop and backFlare are a robe\'s, optional, 0 to 1', () => {
  for (const f of ['vee', 'drop', 'backFlare']) {
    assert.equal(FIELDS[f].optional, true, f); assert.equal(FIELDS[f].default, 0, f);
    assert.ok(fieldsOf('outer', 'robe').includes(f), f);
    for (const [fam, st] of [['outer', 'jacket'], ['dress', 'basic'], ['skirt', 'basic'], ['apron', 'basic']]) assert.ok(!fieldsOf(fam, st).includes(f), `${f} ${fam}/${st}`);
  }
  assert.ok(!('vee' in newRecipe('robe').values) && !('drop' in newRecipe('robe').values) && !('backFlare' in newRecipe('robe').values));
  assert.ok(checkRecipe(mk('robe', { drop: 1.2 })).length > 0);
  assert.deepEqual(checkRecipe(mk('robe', { vee: 0.5, backFlare: 1 })), []);
  assert.ok(checkRecipe(mk('robe', { vee: 1.5 })).length > 0);
  assert.ok(checkRecipe(mk('robe', { backFlare: -0.1 })).length > 0);
});

test('no V, no drop and no flare behind: a robe without the values, or with them at 0, is the same robe', { skip: noSpec }, () => {
  const plain = makeGarment(body(), mk('robe', { swing: 0.5 })), zero = makeGarment(body(), mk('robe', { swing: 0.5, vee: 0, drop: 0, backFlare: 0 }));
  for (let p = 0; p < plain.parts.length; p++) {
    assert.deepEqual(Array.from(zero.parts[p].position), Array.from(plain.parts[p].position), plain.parts[p].name);
    assert.deepEqual(Array.from(zero.parts[p].weights), Array.from(plain.parts[p].weights), plain.parts[p].name);
  }
  assert.deepEqual(JSON.stringify(zero.rig), JSON.stringify(plain.rig));
});

test('a V: the front opening widens toward the hem, most of it in the upper half', { skip: noSpec }, () => {
  const base = { length: 1, flare: 0.1, open: 0 };
  const straight = profile(makeGarment(body(), mk('robe', base))), vee = profile(makeGarment(body(), mk('robe', { ...base, vee: 0.8 })));
  // without it the opening is the same width all the way down
  assert.ok(Math.abs(straight[4].opening - straight[1].opening) < 6, JSON.stringify(straight));
  // with it: about the waist's at the top, wider at every step down, and most of the widening by half way
  assert.ok(vee[0].opening < straight[0].opening + 15, JSON.stringify(vee));
  for (let i = 1; i < 4; i++) assert.ok(vee[i].opening >= vee[i - 1].opening - 2, JSON.stringify(vee));
  assert.ok(vee[4].opening > straight[4].opening + 40, JSON.stringify(vee));
  assert.ok(vee[2].opening - vee[0].opening > 0.6 * (vee[4].opening - vee[0].opening), JSON.stringify(vee));
});

test('flare behind: the front edges fall nearly straight down and the back goes out further', { skip: noSpec }, () => {
  const base = { length: 1, flare: 0.3, vee: 0.5 };
  const even = profile(makeGarment(body(), mk('robe', base))), back = profile(makeGarment(body(), mk('robe', { ...base, backFlare: 1 })));
  const fwd = (p) => p[4].front - p[0].front, out = (p) => p[0].back - p[4].back;
  // evenly the front comes forward as far as the back goes out; behind, the front half as far or less (a third
  // straight ahead; a V's edges stand off the middle, where less of the flare is moved)
  assert.ok(fwd(even) > 0.19, `even ${fwd(even)}`);
  assert.ok(fwd(back) < 0.5 * fwd(even), `${fwd(back)} against ${fwd(even)}`);
  assert.ok(out(back) > 1.4 * out(even), `${out(back)} against ${out(even)}`);
  // the sides about as they were (the cloth behind them goes out a little: 7.5 cm across the hem at this flare)
  assert.ok(Math.abs(back[4].w - even[4].w) < 0.1, `${back[4].w} against ${even[4].w}`);
});

test('over a dress, a robe whose flare goes behind keeps its front outside the dress\'s skirt', { skip: noSpec }, () => {
  const [dress, robe] = buildOutfit(body(), [newRecipe('dress'), mk('longrobe')]);
  const D = skirtOf(dress).position, R = skirtOf(robe).position;
  let bad = 0, worst = 0, met = 0;
  for (let i = 0; i < R.length; i += 3) {
    const x = R[i], y = R[i + 1], z = R[i + 2];
    if (z < 0.05) continue; // the front half
    const th = Math.atan2(x, z), rr = Math.hypot(x, z);
    let dr = -1;
    for (let j = 0; j < D.length; j += 3) {
      if (Math.abs(D[j + 1] - y) > 0.01) continue;
      if (Math.abs(Math.atan2(D[j], D[j + 2]) - th) > 0.05) continue;
      dr = Math.max(dr, Math.hypot(D[j], D[j + 2]));
    }
    if (dr < 0) continue;
    met++;
    if (rr < dr - 0.001) { bad++; worst = Math.max(worst, dr - rr); }
  }
  assert.ok(met > 100, `met ${met}`);
  assert.equal(bad, 0, `${bad} of ${met} inside the dress, worst ${(worst * 1000).toFixed(1)} mm`);
});

test('a V that swings: its chains hang over the hem\'s span, and the item checks clean', { skip: noSpec }, async () => {
  const plain = makeGarment(body(), mk('longrobe', { vee: 0, swing: 0.5 })), vee = makeGarment(body(), mk('longrobe', { swing: 0.5 }));
  assert.ok(vee.rig?.springs?.length > 0);
  assert.ok(vee.rig.springs.length < plain.rig.springs.length, `${vee.rig.springs.length} chains against ${plain.rig.springs.length}`);
  const { bytes } = await outfitItem(specVrm(), mk('longrobe', { swing: 0.5 }), { meta: { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' }, body: body() });
  assert.deepEqual(await checkItem(bytes), []);
});

test('a drop: the skirt starts lower and the body comes down to meet it, with room to sit at any height', { skip: noSpec }, () => {
  const b = body();
  const span = (p) => { let lo = Infinity, hi = -Infinity; for (let i = 1; i < p.position.length; i += 3) { lo = Math.min(lo, p.position[i]); hi = Math.max(hi, p.position[i]); } return [lo, hi]; };
  // (its cloth carried by the legs: this pose runs no springs)
  const at = (drop) => { const g = makeGarment(b, mk('longrobe', { drop, swing: 0 })); return { skirt: span(skirtOf(g)), shell: span(g.parts.find((p) => p.name === 'shell')), g }; };
  const waist = at(0), mid = at(0.5), hip = at(1);
  // the skirt's top goes down, and the shell's foot with it, always under the skirt's top
  assert.ok(waist.skirt[1] - mid.skirt[1] > 0.04 && mid.skirt[1] - hip.skirt[1] > 0.04, `${waist.skirt[1]} ${mid.skirt[1]} ${hip.skirt[1]}`);
  for (const x of [waist, mid, hip]) assert.ok(x.shell[0] < x.skirt[1] - 0.02 && x.shell[0] > x.skirt[1] - 0.05, `${x.shell[0]} ${x.skirt[1]}`);
  // the hem stays where the length puts it
  assert.ok(Math.abs(hip.skirt[0] - waist.skirt[0]) < 0.01);
  // seated (both thighs raised 70°, knees 70°), no vertex of the skirt is more than 4 mm inside the legs at any drop
  const J = b.joints;
  const rotX = (c, deg) => { const t = deg * Math.PI / 180, s = Math.sin(t), k = Math.cos(t); return (q) => { const y = q[1] - c[1], z = q[2] - c[2]; return [q[0], c[1] + y * k - z * s, c[2] + y * s + z * k]; }; };
  const m = {};
  for (const side of ['left', 'right']) { const A = rotX(J[`${side}UpperLeg`], -70), B = rotX(J[`${side}LowerLeg`], 70); m[`${side}UpperLeg`] = A; for (const bone of ['LowerLeg', 'Foot', 'Toes']) m[`${side}${bone}`] = (q) => A(B(q)); }
  const pose = (q, skin) => { const o = [0, 0, 0]; for (const [j, w] of skin) { const f = m[b.boneHuman[j]], r = f ? f(q) : q; o[0] += r[0] * w; o[1] += r[1] * w; o[2] += r[2] * w; } return o; };
  const pos = new Float32Array(b.pos.length);
  for (let i = 0; i < b.count; i++) pos.set(pose([b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]], b.skin[i]), i * 3);
  const surface = makeSurface(pos, b.index, { cell: 0.02 });
  for (const [drop, x] of [[0, waist], [0.5, mid], [0.7, at(0.7)], [1, hip]]) {
    const p = skirtOf(x.g); let n = 0;
    for (let i = 0; i < p.count; i++) {
      const skin = []; for (let k = 0; k < 4; k++) if (p.weights[i * 4 + k] > 0) skin.push([p.joints[i * 4 + k], p.weights[i * 4 + k]]);
      const h = nearest(surface, pose([p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]], skin), 0.1);
      if (h && h.d < -0.004) n++;
    }
    assert.equal(n, 0, `drop ${drop}: ${n} vertices inside the seated legs`);
  }
});

test('the Long robe: built like the dress over a top, closed down to the hips, a V below and its flare behind', () => {
  const r = newRecipe('longrobe');
  assert.equal(r.family, 'outer'); assert.equal(r.style, 'robe');
  assert.deepEqual([r.values.length, r.values.sleeve, r.values.bell, r.values.open], [1, 1, 0, 0]);
  assert.ok(r.values.vee > 0 && r.values.drop > 0 && r.values.backFlare > 0);
  assert.equal(r.values.collar, 'stand');
  assert.ok(!r.look.trimAt.includes('waist'));
});
