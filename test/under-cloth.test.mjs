// Cloth under other cloth (VRMXA §5.2; closet/hide.js underCloth): round her shoulders and along her arms, what of a garment lies
// unseen under one worn over it is left out of avatar.vrm, since the two never fold quite alike at the armpit when an arm comes down.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGlb, writeBundle, checkBundle } from '../src/index.js';
import { addItem, putOn, drawAvatar, redrawAvatar } from '../src/closet/index.js';
import { UNDER, underCloth, coverage, positionMap, armsOf } from '../src/closet/hide.js';
import { newRecipe, outfitItems } from '../src/outfit/index.js';
import { createBundle } from '../src/vrmxa.js';
import { specVrm, noSpec, codes, same } from './helpers.mjs';

const SPEC = noSpec ? null : specVrm();
const lo = (a) => a.reduce((m, v) => Math.min(m, v), Infinity), hi = (a) => a.reduce((m, v) => Math.max(m, v), -Infinity);

// a tube round the x axis, `r` across half, from x0 to x1 in rows of 1 cm
const tube = (r, x0, x1) => {
  const pos = [], nrm = [], uv = [], idx = [], N = 48, rows = Math.round((x1 - x0) * 100);
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = (2 * Math.PI * (i % N)) / N, y = Math.cos(a), z = Math.sin(a); pos.push(x0 + j / 100, r * y, r * z); nrm.push(0, y, z); uv.push(0.02 + (0.96 * i) / N, 0.98 - (0.96 * j) / rows); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
};
const garment = (id, t, more = {}) => ({ id, refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: t.pos, idx: t.idx, uv: t.uv, loose: null, pic: null, ...more });
const LIMB = tube(0.05, -0.5, 0.5), AT = [[0, 0, 0]], xs = (g, u) => { const out = []; if (u) for (let i = 0; i < u.points.length; i++) if (u.points[i]) out.push(g.pos[3 * i]); return out; };

test('round a shoulder the garment beneath is covered by the one over it, away from that one\'s openings', () => {
  const shirt = garment('shirt', tube(0.06, -0.5, 0.5)), jacket = garment('jacket', tube(0.09, -0.5, 0.5)), both = [shirt, jacket];
  const under = (g = both, worn = ['shirt', 'jacket'], opts = {}) => underCloth(g, worn, { shoulders: AT, parts: [LIMB], ...opts });
  const [a, b] = under(), there = xs(shirt, a), rim = Math.sqrt(UNDER.shoulder ** 2 - 0.06 ** 2);
  assert.ok(there.length > 1000 && hi(there) <= rim && hi(there) > rim - 0.011 && lo(there) >= -rim, `from ${lo(there)} to ${hi(there)} m`);
  assert.deepEqual(a.by, ['jacket']); assert.equal(b, null, 'nothing lies over the jacket');
  // the order they are worn in says which is over which, and one alone covers nothing of itself
  assert.deepEqual(under(both, ['jacket', 'shirt']), [null, null]);
  assert.deepEqual(under([shirt], ['shirt']), [null]);
  // nowhere else on her: no shoulder, no arm
  assert.deepEqual(under(both, undefined, { shoulders: [] }), [null, null]);
  // along her arm too
  const arm = xs(shirt, underCloth(both, ['shirt', 'jacket'], { arms: [[[0, 0, 0], [0.3, 0, 0]]], parts: [LIMB] })[0]);
  assert.ok(hi(arm) > 0.38 && lo(arm) < -0.09 && lo(arm) > -0.11, `from ${lo(arm)} to ${hi(arm)} m`);
  // beside the jacket's hem the shirt stays
  const short = garment('jacket', tube(0.09, -0.5, 0.1)), cut = xs(shirt, under([shirt, short])[0]);
  assert.ok(cut.length > 500 && hi(cut) < 0.1 - UNDER.sight + 0.011, `up to ${hi(cut)} m`);
});

test('see-through, swinging, far or forbidding cloth covers nothing beneath it; a shirt just outside the jacket goes too', () => {
  const shirt = garment('shirt', tube(0.06, -0.5, 0.5)), over = (t, more) => xs(shirt, underCloth([shirt, garment('jacket', t, more)], ['shirt', 'jacket'], { shoulders: AT, parts: [LIMB] })[0]).length, wide = tube(0.09, -0.5, 0.5);
  assert.ok(over(wide) > 1000);
  assert.equal(over(wide, { alphaMode: 'BLEND' }), 0);
  assert.equal(over(wide, { loose: new Uint8Array(wide.pos.length / 3).fill(1) }), 0);
  assert.equal(over(wide, { refuse: true }), 0);
  assert.equal(over(wide, { skinned: false }), 0);
  assert.equal(over(tube(0.06 + UNDER.reach + 0.02, -0.5, 0.5)), 0);
  assert.ok(over(tube(0.057, -0.5, 0.5)) > 1000, 'come out by 3 mm');
  assert.equal(over(tube(0.051, -0.5, 0.5)), 0, 'by 9 mm it is what one sees');
  // on her arm what lies outside stays, however close: a gauntlet over a sleeve, whatever order they are worn in
  assert.deepEqual(underCloth([shirt, garment('jacket', tube(0.057, -0.5, 0.5))], ['shirt', 'jacket'], { arms: [[[0, 0, 0], [0.3, 0, 0]]], parts: [LIMB] }), [null, null]);
});

test('a sleeve\'s hem that lies under another sleeve is no opening for the skin', () => {
  const map = positionMap([LIMB], 256, 256), tee = garment('tee', tube(0.06, -0.5, 0.05)), jacket = garment('jacket', tube(0.075, -0.5, 0.5));
  const at = (g) => { const { hidden } = coverage([map], g, { parts: [LIMB] }); let n = 0; for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1 && Math.abs(map.pos[3 * k] - 0.046) < 0.004) n++; return n; };
  const before = at([tee, jacket]); [tee.under] = underCloth([tee, jacket], ['tee', 'jacket'], { shoulders: AT, parts: [LIMB] });
  assert.ok(tee.under); assert.equal(before, 0); assert.ok(at([tee, jacket]) > 100);
});

test('skin that looks at cloth left out goes with it, near an opening too, where it would show in its place', () => {
  // the jacket opens 8 cm on, so by the rule for skin nothing farther off than 3 cm counts there
  const map = positionMap([LIMB], 256, 256), shirt = garment('shirt', tube(0.1, -0.5, 0.5)), jacket = garment('jacket', tube(0.12, -0.5, 0.1)), hides = () => { const { hidden } = coverage([map], [shirt, jacket], { parts: [LIMB], shoulders: AT }); let n = 0; for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1 && Math.abs(map.pos[3 * k] - 0.02) < 0.01) n++; return n; };
  const before = hides(); shirt.under = underCloth([shirt, jacket], ['shirt', 'jacket'], { shoulders: AT, parts: [LIMB] })[0];
  assert.ok(shirt.under); assert.equal(before, 0); assert.ok(hides() > 100);
});

test('in a drawn character: a jacket over a long sleeve, triangles of the lower one left out at her shoulders, nothing else touched', { skip: noSpec }, async (t) => {
  const b = createBundle({ avatar: SPEC }), ids = [], made = [];
  for (const { bytes } of await outfitItems(SPEC, [newRecipe('longsleeve'), newRecipe('jacket')], { meta: { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' } })) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); made.push(bytes); }
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false }), on = await drawAvatar(b, { spec: SPEC }), A = parseGlb(off.bytes), B = parseGlb(on.bytes);
  const tris = (g, id) => { const mats = on.hidden.items.find((i) => i.id === id).materials; return g.json.meshes.flatMap((m) => m.primitives).filter((p) => mats.includes(p.material)).reduce((n, p) => n + g.json.accessors[p.indices].count / 3, 0); };
  const [low, top] = on.hidden.items.map((i) => i.id); t.diagnostic(`${JSON.stringify(on.hidden.cloth)} of ${tris(A, low)}, ${Math.round(on.hidden.ms.cloth)} ms`);
  assert.ok(on.hidden.cloth[low] > 50); assert.equal(on.hidden.cloth[top], undefined);
  assert.equal(tris(A, low) - tris(B, low), on.hidden.cloth[low]); assert.equal(tris(A, top), tris(B, top));
  assert.equal(A.json.accessors.length, B.json.accessors.length);
  // recorded where it is left out, and only there: by what, and the saved closet
  const record = (id) => B.json.materials.filter((m, i) => on.hidden.items.find((x) => x.id === id).materials.includes(i)).map((m) => m.extras?.vrmxaHidden).filter(Boolean);
  assert.ok(record(low).length); for (const r of record(low)) { assert.deepEqual(r.by, [top]); assert.match(r.of, /^[0-9a-f]{64}$/); } assert.deepEqual(record(top), []);
  assert.deepEqual((await drawAvatar(b, { spec: SPEC, hideSkin: false })).hidden, null);
  assert.ok(same(on.bytes, (await drawAvatar(b, { spec: SPEC })).bytes), 'drawn twice, the same bytes');
  // which is over which doesn't go by what was put on first: the slots say it, as where they are fitted
  const c = createBundle({ avatar: SPEC }); for (const bytes of [...made].reverse()) await putOn(c, (await addItem(c, bytes)).id);
  const other = (await drawAvatar(c, { spec: SPEC })).hidden; assert.deepEqual(other.items.map((i) => i.id), [top, low]); assert.deepEqual(other.cloth, on.hidden.cloth);
  await redrawAvatar(b, { spec: SPEC }); assert.deepEqual(codes(await checkBundle(await writeBundle(b))), []);
  const lines = armsOf(parseGlb(SPEC).json); assert.equal(lines.length, 4); assert.ok(lines.every(([p, q]) => Math.abs(q[0]) > Math.abs(p[0]) + 0.1)); assert.deepEqual(armsOf({ nodes: [] }), []);
});
