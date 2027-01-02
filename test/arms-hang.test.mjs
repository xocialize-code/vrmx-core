// Skin that comes out through the cloth only once her arms hang (src/closet/hide.js, AS HER ARMS HANG): it lies under cloth
// with her arms out, too near a short sleeve's cuff for the other rules, and stands in front of the cloth as she walks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, positionMap, comesOut, hangingOf, HANG, HANGING, HIDE } from '../src/closet/hide.js';
import { hypot } from '../src/math.js';

// shoulders at 10 cm from the middle, arms from 15 cm on; `carried`: 1 for what the arm carries, 0 for what stays with the body
const sides = [1, -1].map((side) => ({ side, shoulder: [side * 0.1, 1.2, 0], arm: [side * 0.15, 1.2, 0] })), of = new Map([[0, 0], [1, 1]]);
const HANGS = { sides, of, postures: [[[1, 0, 0], 0, [0, -1, 0], 0]] }; // the arm straight down, the shoulder as it was
/** A flat piece in squares of 1 cm, from `o` along u and v (metres), which it faces across: u × v */
function sheet(o, u, v, carried, more = {}) {
  const at = (q) => Math.round(hypot(...q) * 100), [n, m] = [at(u), at(v)], pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { pos.push(...o.map((x, c) => x + (u[c] * i) / n + (v[c] * j) / m)); uv.push(i / n, j / m); }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, b, b + 1, a, b + 1, a + 1); }
  const k = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hypot(...k), nrm = pos.map((_, i) => k[i % 3] / l);
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx), borne: Float32Array.from({ length: (pos.length / 3) * 2 }, (_, i) => (i % 2 ? carried : 0)), id: 'g', refuse: false, alphaMode: 'OPAQUE', cutoff: 0.5, skinned: true, loose: null, pic: null, ...more };
}
// the side of her chest under the arm, looking along the sleeve; and cloth below the arm, its outside up, which the arm swings down beside her
const chest = (s = 1) => (s > 0 ? sheet([0.11, 1.06, 0.07], [0, 0, -0.14], [0, 0.14, 0], 0) : sheet([-0.11, 1.06, -0.07], [0, 0, 0.14], [0, 0.14, 0], 0));
const below = (y, s = 1, more = {}) => (s > 0 ? sheet([0.15, y, 0.1], [0.2, 0, 0], [0, 0, -0.2], 1, more) : sheet([-0.35, y, 0.1], [0.2, 0, 0], [0, 0, -0.2], 1, more));
const middle = (s = 1) => [[s * 0.11, 1.12, 0]], ask = (p, cloth, skin) => comesOut(p.flat(), p.flatMap(() => [0, 0]), cloth, skin, HANGS)[0];

test('skin comes out where the arm swings cloth in behind it, on both sides alike', () => {
  for (const s of [1, -1]) {
    // 5 cm below the arm it ends 10 cm from the middle, 1 cm behind the skin; 3 cm below, 1 cm before it; 8 cm below, too far behind to have come through
    assert.equal(ask(middle(s), [below(1.15, s)], [chest(s)]), 1, `side ${s}`);
    assert.equal(ask(middle(s), [below(1.17, s)], [chest(s)]), 0);
    assert.equal(ask(middle(s), [below(1.12, s)], [chest(s)]), 0);
  }
  // not where one sees the cloth's inside, nor cloth that is left out of the file, nor what something stands before
  const cloth = below(1.15), inside = { ...cloth, idx: cloth.idx.map((_, i) => cloth.idx[i - (i % 3) + [0, 2, 1][i % 3]]) };
  assert.equal(ask(middle(), [inside], [chest()]), 0);
  assert.equal(ask(middle(), [{ ...cloth, under: { points: new Uint8Array(cloth.pos.length / 3).fill(1) } }], [chest()]), 0);
  assert.equal(ask(middle(), [cloth, below(1.19)], [chest()]), 0);
});

test('that skin is hidden, though it lies too near an opening for the other rules, and only where it comes out', () => {
  // over it with her arms out: a wall of cloth 18 cm off, which her arm carries away, 10 cm to its edges from its middle; and the cloth below the arm, 8 cm from the skin at the nearest;
  // and a strip round her waist, since only skin within the bounds of the clothes is asked about
  const wall = sheet([0.29, 1.02, 0.1], [0, 0, -0.2], [0, 0.2, 0], 1), skin = chest(), map = positionMap([skin], 140, 140), shoulders = sides.map((q) => q.arm);
  const hides = (cloth, more = {}) => { const r = coverage([map], cloth, { shoulders, parts: [skin], ...more }), xs = []; r.hidden[0].forEach((h, k) => { if (h && map.inside[k] === 1) xs.push([map.pos[k * 3 + 1], map.pos[k * 3 + 2]]); }); return { n: xs.length, xs, why: r.why }; };
  const low = sheet([0.19, 1.15, 0.1], [0.16, 0, 0], [0, 0, -0.2], 1), waist = sheet([-0.15, 0.8, 0.1], [0.3, 0, 0], [0, 0.1, 0], 0), cloth = [wall, low, waist], was = hides(cloth), now = hides(cloth, { hanging: HANGS });
  assert.ok(now.n > was.n + 500, `${was.n} → ${now.n} texels`);
  assert.ok(now.why.hangsOut > 0);
  // on a broad chest it comes out a little farther from the joint than the other rules look (2027-01-01): with the joint 2.5 cm higher the lowest of it does
  const high = shoulders.map(([x, y, z]) => [x, y + 0.025, z]), gone = new Set(hides(cloth, { shoulders: high }).xs.map(String)), far = hides(cloth, { hanging: HANGS, shoulders: high }).xs.filter((q) => !gone.has(String(q))).reduce((m, [y, z]) => Math.max(m, hypot(0.04, y - 1.225, z)), 0);
  assert.ok(far > HIDE.shoulder + 0.005 && far < HANG.shoulder + HANG.rim, `as far as ${(100 * far).toFixed(1)} cm`);
  // the wall alone swings away and nothing comes out; without her arms nothing is asked; far from her shoulders neither
  assert.equal(hides([wall, waist], { hanging: HANGS }).n, hides([wall, waist]).n);
  assert.equal(hides(cloth, { hanging: HANGS, shoulders: [] }).n, hides(cloth, { shoulders: [] }).n);
  // an item that forbids it keeps the skin under it
  assert.equal(hides([{ ...wall, refuse: true }, low, waist], { hanging: HANGS }).n, hides([{ ...wall, refuse: true }, low, waist]).n);
  // where the wall is nearer to its edge than `cuff`, or the skin nearer to an opening than `away`, it stays
  assert.ok(now.xs.every(([y, z]) => Math.min(0.1 - Math.abs(z), y - 1.02, 1.22 - y) > HANG.cuff - 0.002 && hypot(0.08, y - 1.15) > HANG.away - 0.002));
  assert.equal(hides(cloth, { hanging: HANGS, away: 0.095 }).xs.filter(([y]) => y > 1.1).length, 0);
});

test('an edge that lies on another garment is no opening: past it that garment goes on', () => {
  // a corset's upper edge, 2 cm before the skin and across its middle; under it the wall of the blouse is as it was
  const wall = sheet([0.29, 1.02, 0.1], [0, 0, -0.2], [0, 0.2, 0], 1), low = sheet([0.19, 1.15, 0.1], [0.16, 0, 0], [0, 0, -0.2], 1), waist = sheet([-0.15, 0.8, 0.1], [0.3, 0, 0], [0, 0.1, 0], 0);
  const corset = (x) => sheet([x, 0.95, 0.1], [0, 0, -0.2], [0, 0.17, 0], 0, { id: 'corset' }), skin = chest(), map = positionMap([skin], 140, 140), shoulders = sides.map((q) => q.arm);
  const hides = (cloth) => { let n = 0; coverage([map], cloth, { shoulders, parts: [skin], hanging: HANGS }).hidden[0].forEach((h, k) => { if (h && map.inside[k] === 1 && map.pos[k * 3 + 1] > 1.121) n++; }); return n; };
  const alone = hides([wall, low, waist]), over = hides([wall, low, waist, corset(0.31)]);
  assert.ok(alone > 500);
  assert.equal(over, alone, 'the corset lies 2 cm outside the wall');
  // 4.5 cm outside it, the edge stands off: one can look in there, and the skin that looks at the cloth near it stays
  assert.ok(hides([wall, low, waist, corset(0.335)]) < alone - 100);
});

test('her arms are read from the file, and the postures hang', () => {
  const nodes = [{ name: 'chest', children: [1, 4] }, { name: 'ls', translation: [0.05, 0.1, 0], children: [2] }, { name: 'la', translation: [0.1, 0, 0], children: [3] }, { name: 'lh', translation: [0.3, 0, 0] }, { name: 'ra', translation: [-0.15, 0.1, 0] }];
  const file = (humanBones) => ({ nodes, extensions: { VRMC_vrm: { humanoid: { humanBones } } } });
  const h = hangingOf(file({ leftShoulder: { node: 1 }, leftUpperArm: { node: 2 }, rightUpperArm: { node: 4 } }));
  assert.deepEqual([...h.of].sort((a, b) => a[0] - b[0]), [[1, 0], [2, 1], [3, 1], [4, 1]]);
  assert.deepEqual(h.sides.map((q) => q.side), [1, -1]);
  assert.ok(Math.abs(h.sides[0].arm[0] - 0.15) < 1e-9 && Math.abs(h.sides[0].shoulder[0] - 0.05) < 1e-9);
  assert.equal(hangingOf(file({})), null);
  for (const [, , arm] of HANGING) assert.ok(arm[1] / hypot(...arm) < -0.8 && arm[0] > 0);
});
