// A pair of shoes opened over Spec's feet and legs (src/item/open.js), on made-up boots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGlb, parseGlb } from '../src/glb.js';
import * as ed from '../src/item/index.js';
import { plainPrims, cleanWearPlace, bodyOf } from '../src/item/place.js';
import { openShoes } from '../src/item/open.js';
import { checkItem } from '../src/index.js';
import { noSpec, specVrm } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const N = 48; // points round each ring

/** A pair of boots from one boot's rings, [[height, half width, back, front]…] in metres, the toes to +Z; each ring a row of N points. */
function boots(rings, apart = 0.09) {
  const pos = [], idx = [];
  for (const side of [-1, 1]) {
    const from = pos.length / 3;
    for (const [y, w, back, front] of rings) for (let k = 0; k < N; k++) { const a = (2 * Math.PI * k) / N; pos.push(side * apart + w * Math.cos(a), y, (back + front) / 2 + ((front - back) / 2) * Math.sin(a)); }
    for (let j = 0; j + 1 < rings.length; j++) for (let k = 0; k < N; k++) { const a = from + j * N + k, b = from + j * N + ((k + 1) % N); idx.push(a, a + N, b, b, a + N, b + N); }
    const mid = pos.length / 3, [, , b, f] = rings[0]; pos.push(side * apart, rings[0][0], (b + f) / 2);
    for (let k = 0; k < N; k++) idx.push(mid, from + k, from + ((k + 1) % N));
  }
  const P = Float32Array.from(pos), I = Uint32Array.from(idx), bin = new Uint8Array(P.byteLength + I.byteLength);
  bin.set(new Uint8Array(P.buffer), 0); bin.set(new Uint8Array(I.buffer), P.byteLength);
  const ends = (f) => [0, 1, 2].map((a) => { let m = P[a]; for (let i = a; i < P.length; i += 3) m = f(m, P[i]); return m; });
  return buildGlb({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: P.length / 3, type: 'VEC3', min: ends(Math.min), max: ends(Math.max) }, { bufferView: 1, componentType: 5125, count: I.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.byteLength }, { buffer: 0, byteOffset: P.byteLength, byteLength: I.byteLength }], buffers: [{ byteLength: bin.length }],
  }, bin);
}
/** A boot's rings: a foot that narrows into a straight shaft, `w` wide and from `back` to `front`, up to `top`. */
const boot = ({ w = 0.048, back = -0.075, front = 0.04, top = 0.34, toe = 0.15 } = {}) => {
  const out = [];
  for (let y = 0; y <= top + 1e-9; y += 0.005) { const t = Math.min(1, y / 0.1), e = t * t * (3 - 2 * t); out.push([y, 0.05 + (w - 0.05) * e, -0.1 + (back + 0.1) * e, toe + (front - toe) * e]); }
  return out;
};
const still = (rings) => ({ move: [0, 0, 0], turn: [0, 0, 0], size: 1, feet: { cut: 0, left: [0, 0, 0], right: [0, 0, 0] }, rings });
const opened = (place, open = 0.003) => ({ ...place, feet: { ...place.feet, open } });
/** The boot's points on Spec, as rows of N, the left boot's. */
function worn(glb, s, place) {
  const { json, bin } = parseGlb(ed.bindToSpec(glb, s, { type: 'shoes', place }).glb), p = plainPrims(json, bin)[0];
  return { pos: p.pos, idx: p.idx };
}
/** How many of Spec's left leg's points between two heights stand outside the boot (seen from above, in the ring at their height). */
function outside(s, boot, rows, lo, hi) {
  const first = boot.pos.length / 6, body = bodyOf(s).pts, ring = (j) => Array.from({ length: N }, (_, k) => [0, 1, 2].map((c) => boot.pos[(first + j * N + k) * 3 + c]));
  const all = Array.from({ length: rows }, (_, j) => ring(j)), high = all.map((r) => r.reduce((t, v) => t + v[1], 0) / N);
  let n = 0, out = 0;
  for (let i = 0; i < body.length; i += 3) {
    const [x, y, z] = [body[i], body[i + 1], body[i + 2]];
    if (x < 0.005 || x > 0.25 || y < lo || y > hi) continue;
    let j = 0; high.forEach((h, k) => { if (Math.abs(h - y) < Math.abs(high[j] - y)) j = k; });
    const r = all[j]; let inside = false;
    for (let a = 0, b = N - 1; a < N; b = a++) if ((r[a][2] > z) !== (r[b][2] > z) && x < ((r[b][0] - r[a][0]) * (z - r[a][2])) / (r[b][2] - r[a][2]) + r[a][0]) inside = !inside;
    n++; if (!inside) out++;
  }
  return { n, out };
}
const most = (a, b, from = 0, to = Infinity) => { let m = 0; for (let i = 0; i < a.pos.length; i += 3) if (a.pos[i + 1] >= from && a.pos[i + 1] <= to) m = Math.max(m, Math.hypot(a.pos[i] - b.pos[i], a.pos[i + 1] - b.pos[i + 1], a.pos[i + 2] - b.pos[i + 2])); return m; };

test('shoes opened: a straight shaft is bent to the leg that leans, and the sole stays as it was', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), rings = boot(), glb = boots(rings, 0.077), place = still(), a = worn(glb, s, place), b = worn(glb, s, opened(place));
  const before = outside(s, a, rings.length, 0.12, 0.32), after = outside(s, b, rings.length, 0.12, 0.32);
  assert.ok(before.n > 40 && before.out > 0.1 * before.n, `the leg comes through it as it was made: ${before.out} of ${before.n}`);
  assert.ok(after.out <= 0.02 * after.n, `${after.out} of ${after.n} still outside`);
  assert.ok(most(a, b) < 0.045, `nothing moves far: ${most(a, b)}`);
  // it is bent, not swollen: at the calf its section is as deep as it was, to a few millimetres
  const deep = (m) => { const z = []; for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i] > 0 && Math.abs(m.pos[i + 1] - 0.28) < 0.004) z.push(m.pos[i + 2]); return Math.max(...z) - Math.min(...z); };
  assert.ok(Math.abs(deep(a) - deep(b)) < 0.004, `${deep(a)} and ${deep(b)}`);
  assert.equal(most(a, b, -1, Math.min(...a.pos.filter((_, i) => i % 3 === 1)) + 0.003), 0, 'the underside');
  assert.deepEqual([...a.idx], [...b.idx]);
});

test('shoes opened: a boot too narrow is pushed out, no further than it must', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), rings = boot({ w: 0.03 }), glb = boots(rings, 0.077), place = still(), a = worn(glb, s, place), b = worn(glb, s, opened(place));
  assert.ok(outside(s, a, rings.length, 0.12, 0.32).out > 10);
  const after = outside(s, b, rings.length, 0.12, 0.32);
  assert.ok(after.out <= 0.03 * after.n, `${after.out} of ${after.n} still outside`);
  assert.ok(most(a, b) < 0.045, `${most(a, b)}`);
});

test('shoes opened: roomy boots stay as they were made', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), rings = boot({ w: 0.075, back: -0.13, front: 0.085, toe: 0.2 }).map(([y, w, b, f]) => [y, Math.max(w, 0.075), b - 0.03 * (y < 0.1), f]);
  const glb = boots(rings, 0.077), a = worn(glb, s, still()), b = worn(glb, s, opened(still()));
  assert.equal(outside(s, a, rings.length, 0.12, 0.32).out, 0);
  assert.equal(most(a, b, 0.12), 0);
});

test('shoes opened: a low shoe, which doesn’t go round the leg, keeps its heel where it was', { skip: noSpec }, () => {
  // over 4 cm only the back half of each ring is left: a heel, as of a loafer
  const s = ed.wearSpec(specVrm()), rings = boot({ top: 0.1, w: 0.05, back: -0.1, front: 0.12 }), glb = boots(rings, 0.077), { json, bin } = parseGlb(glb), p = plainPrims(json, bin)[0];
  const keep = []; for (let t = 0; t < p.idx.length; t += 3) { const v = [0, 1, 2].map((k) => p.idx[t + k]); if (v.every((i) => p.pos[i * 3 + 1] < 0.041 || p.pos[i * 3 + 2] < -0.02)) keep.push(...v); }
  new Uint32Array(bin.buffer, bin.byteOffset + json.bufferViews[1].byteOffset, json.accessors[1].count).fill(0).set(keep); json.accessors[1].count = keep.length; json.bufferViews[1].byteLength = keep.length * 4;
  const low = buildGlb(json, bin), a = worn(low, s, still()), b = worn(low, s, opened(still()));
  const back = (m) => Math.min(...[...m.idx].filter((i) => m.pos[i * 3 + 1] > 0.085).map((i) => m.pos[i * 3 + 2]));
  assert.ok(Math.abs(back(a) - back(b)) < 0.005, `${back(a)} and ${back(b)}`);
});

/** A pair of boots with a heel: the sole `high` over the floor between the heel and the ball of the foot. */
function heeled(high) {
  const sole = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((f) => [0, 0.05 * f, 0.025 - 0.125 * f, 0.025 + 0.125 * f]); // points all over the sole
  const glb = boots([...sole, ...boot({ w: 0.05 })], 0.077), { json, bin } = parseGlb(glb), n = json.accessors[0].count, pos = new Float32Array(bin.buffer, bin.byteOffset, n * 3);
  // the arch from z -0.05 to 0.04: what is low there drawn up, as a heel of 4 cm behind it stays on the floor
  for (let i = 0; i < pos.length; i += 3) { const z = pos[i + 2], up = high * Math.max(0, Math.min(1, (z + 0.06) / 0.01)) * Math.max(0, Math.min(1, (0.05 - z) / 0.05)); if (up && pos[i + 1] < 0.1) pos[i + 1] = up + pos[i + 1] * (1 - up / 0.1); }
  return buildGlb(json, bin);
}
test('shoes opened: the arch of a low heel comes down to the foot, which is flat; a high heel keeps its own', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), drop = { ...still(), move: [0, -0.008, 0] }; // as Place puts it: the sole a little under the floor
  // the lowest the boot is over the middle of the left foot's arch, between points of the rings
  const arch = (m) => { let lo = Infinity; for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i] > 0 && Math.abs(m.pos[i + 2] + 0.03) < 0.012) lo = Math.min(lo, m.pos[i + 1]); return lo; };
  const low = heeled(0.036), a = worn(low, s, drop), b = worn(low, s, opened(drop));
  assert.ok(arch(a) > 0.012, `the arch is over the foot's sole: ${arch(a)}`);
  assert.ok(arch(b) < 0.002, `and comes down: ${arch(b)}`);
  const least = (m) => { let lo = Infinity; for (let i = 1; i < m.pos.length; i += 3) lo = Math.min(lo, m.pos[i]); return lo; };
  assert.equal(least(a), least(b), 'the heel stands where it stood');
  const high = heeled(0.07), c = worn(high, s, drop), d = worn(high, s, opened(drop));
  // and its heel isn't pulled about by the foot that hangs out under it: what stands behind the arch, near the floor, stays
  const heel = (m) => { const v = []; for (let i = 0; i < m.pos.length; i += 3) if (c.pos[i] > 0 && c.pos[i + 2] < -0.062 && c.pos[i + 1] < 0.03) v.push(m.pos[i], m.pos[i + 1], m.pos[i + 2]); return v; };
  const was = heel(c), now = heel(d); assert.ok(was.length > 30);
  was.forEach((v, i) => assert.ok(Math.abs(v - now[i]) < 0.004, `${v} and ${now[i]}`));
  assert.ok(arch(d) > arch(c) - 0.02, `a high heel's stays up: ${arch(c)}, ${arch(d)}`);
});

test('shoes opened: a hole in the model is no high heel, and a groove in the tread no arch', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), drop = { ...still(), move: [0, -0.008, 0] };
  // a narrow pit in the sole, `high` deep, about a point under the left foot and the right
  const pitted = (glb, z, by, high) => {
    const { json, bin } = parseGlb(glb), n = json.accessors[0].count, I = new Uint32Array(bin.buffer, bin.byteOffset + json.bufferViews[1].byteOffset, json.accessors[1].count), P = new Float32Array(bin.buffer, bin.byteOffset, n * 3);
    const parts = [{ pos: [], idx: [...I] }]; for (const v of P) parts[0].pos.push(v);
    // the sole's triangles there go, and a square tube with a lid stands in their place
    const keep = []; for (let t = 0; t < I.length; t += 3) { const m = [0, 1, 2].map((c) => (P[I[t] * 3 + c] + P[I[t + 1] * 3 + c] + P[I[t + 2] * 3 + c]) / 3); if (!(m[1] < high && Math.abs(Math.abs(m[0]) - 0.077) < by && Math.abs(m[2] - z) < by)) keep.push(I[t], I[t + 1], I[t + 2]); }
    const pos = parts[0].pos; for (const x of [-0.077, 0.077]) { const f = pos.length / 3; for (const y of [0, high]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(x + a * by, y, z + b * by); for (let k = 0; k < 4; k++) { const a = f + k, b = f + ((k + 1) % 4); keep.push(a, a + 4, b, b, a + 4, b + 4); } keep.push(f + 4, f + 5, f + 6, f + 4, f + 6, f + 7); }
    const Q = Float32Array.from(pos), J = Uint32Array.from(keep), out = new Uint8Array(Q.byteLength + J.byteLength); out.set(new Uint8Array(Q.buffer), 0); out.set(new Uint8Array(J.buffer), Q.byteLength);
    json.accessors[0].count = Q.length / 3; json.accessors[1].count = J.length; json.bufferViews[0].byteLength = Q.byteLength; json.bufferViews[1].byteOffset = Q.byteLength; json.bufferViews[1].byteLength = J.byteLength; json.buffers[0].byteLength = out.length;
    return buildGlb(json, out);
  };
  const low = (m) => { let lo = Infinity; for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i] > 0 && Math.abs(m.pos[i + 2] + 0.03) < 0.012) lo = Math.min(lo, m.pos[i + 1]); return lo; };
  const arched = worn(pitted(heeled(0.036), 0.05, 0.004, 0.07), s, opened(drop));
  assert.ok(low(arched) < 0.002, `the arch still comes down: ${low(arched)}`);
  const flat = boots([0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((f) => [0, 0.05 * f, 0.025 - 0.125 * f, 0.025 + 0.125 * f]).concat(boot({ w: 0.05 })), 0.077);
  const groove = pitted(flat, -0.03, 0.009, 0.035), { json, bin } = parseGlb(ed.bindToSpec(groove, s, { type: 'shoes', place: drop }).glb), prims = plainPrims(json, bin);
  const { arch } = openShoes(prims, prims.map((p) => Int8Array.from({ length: p.pos.length / 3 }, (_, v) => (p.pos[v * 3] > 0 ? 1 : -1))), s, { floor: -0.008 });
  assert.equal(arch, 0, 'a groove draws nothing down');
});

test('shoes opened: the place says with how much room, and the item keeps it and is made the same twice', { skip: noSpec }, async () => {
  const s = ed.wearSpec(specVrm()), spec = specVrm(), glb = boots(boot(), 0.077), p = ed.autoPlace(glb, 'shoes', s);
  assert.equal(p.feet.open, 0.003);
  assert.equal(cleanWearPlace(p).feet.open, 0.003);
  for (const open of [0, -1, 1, 'a', NaN]) assert.equal(cleanWearPlace(opened(p, open)).feet.open, undefined);
  const bind = () => Buffer.from(ed.bindToSpec(glb, ed.wearSpec(specVrm()), { type: 'shoes', place: p }).glb);
  assert.ok(bind().equals(bind()));
  const { item } = await ed.makeWearable(glb, s, { type: 'shoes', place: p, name: 'Boots', meta: META });
  assert.equal(item.manifest.origin.place.feet.open, 0.003);
  assert.deepEqual((await checkItem((await ed.saveItem(item, { spec, bump: false })).bytes, { spec })).filter((f) => f.severity === 'error'), []);
  const { open, ...feet } = p.feet, plain = worn(glb, s, { ...p, feet }), wide = worn(glb, s, p);
  assert.ok(most(plain, wide) > 0.002, 'and it is what opens them');
  assert.ok(most(wide, worn(glb, s, opened(p, 0.008))) > 0.001, 'by as much as it says');
});
