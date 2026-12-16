// Step 2 of the four steps, Place, for what is measured (src/item/place.js): a hat by its opening, a ring, a band, glasses
// by their lenses, a pack by its straps, a held thing by its grip, and each shoe to its own foot. Made-up shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGlb, parseGlb } from '../src/glb.js';
import * as ed from '../src/item/index.js';
import { plainPrims, boxOf, cleanWearPlace } from '../src/item/place.js';
import { checkItem } from '../src/index.js';
import { noSpec, specVrm } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };

/** Parts (each { pos: [[x, y, z]…], idx }) as one plain model, turned about Y by `turn` degrees. */
function model(parts, turn = 0, normals = false) {
  const pos = [], nor = [], idx = [], c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
  for (const p of parts) { const n = pos.length / 3; for (const [x, y, z] of p.pos) pos.push(x * c + z * s, y, -x * s + z * c); for (const i of p.idx) idx.push(i + n); }
  if (normals) for (const p of parts) { const m = [0, 1, 2].map((c) => p.pos.reduce((t, q) => t + q[c], 0) / p.pos.length); for (const q of p.pos) { const d = q.map((v, c) => v - m[c]), l = Math.hypot(...d); nor.push(...d.map((v) => v / l)); } }
  const P = Float32Array.from(pos), I = Uint32Array.from(idx), Q = Float32Array.from(nor), bin = new Uint8Array(P.byteLength + I.byteLength + Q.byteLength);
  bin.set(new Uint8Array(P.buffer), 0); bin.set(new Uint8Array(I.buffer), P.byteLength); bin.set(new Uint8Array(Q.buffer), P.byteLength + I.byteLength);
  const ends = (f) => [0, 1, 2].map((a) => { let m = P[a]; for (let i = a; i < P.length; i += 3) m = f(m, P[i]); return m; });
  return buildGlb({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, ...(normals ? { NORMAL: 2 } : {}) }, indices: 1, mode: 4 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: P.length / 3, type: 'VEC3', min: ends(Math.min), max: ends(Math.max) }, { bufferView: 1, componentType: 5125, count: I.length, type: 'SCALAR' }, ...(normals ? [{ bufferView: 2, componentType: 5126, count: Q.length / 3, type: 'VEC3' }] : [])],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.byteLength }, { buffer: 0, byteOffset: P.byteLength, byteLength: I.byteLength }, ...(normals ? [{ buffer: 0, byteOffset: P.byteLength + I.byteLength, byteLength: Q.byteLength }] : [])],
    buffers: [{ byteLength: bin.length }],
  }, bin);
}
const box = ([x0, y0, z0], [x1, y1, z1]) => ({ pos: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], idx: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 6, 2, 3, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5] });
/** A round shape from its outline, [[radius, y]…]. */
function round(outline, N = 32) {
  const pos = [], idx = [];
  for (const [r, y] of outline) for (let k = 0; k < N; k++) pos.push([r * Math.cos((2 * Math.PI * k) / N), y, r * Math.sin((2 * Math.PI * k) / N)]);
  for (let j = 0; j + 1 < outline.length; j++) for (let k = 0; k < N; k++) { const a = j * N + k, b = j * N + ((k + 1) % N); idx.push(a, a + N, b, b, a + N, b + N); }
  return { pos, idx };
}
const shapes = {
  hat: (turn) => model([round([[1, 0], [0.5, 0.02], [0.5, 0.5], [0, 0.55]])], turn), // a brim twice the crown's width
  cap: (turn) => model([round([[0.5, 0], [0.5, 0.3], [0.35, 0.5], [0, 0.6]]), box([-0.3, 0, 0.4], [0.3, 0.03, 1])], turn), // its peak at +Z
  droop: (turn) => model([round([[0.5, 0.15], [0.5, 0.4], [0.35, 0.6], [0, 0.7]]), { pos: [[-0.35, 0.2, 0.35], [0.35, 0.2, 0.35], [0.3, 0, 0.95], [-0.3, 0, 0.95]], idx: [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2] }], turn), // a peak that hangs under the crown's edge
  beanie: (turn) => model([round([[0.5, 0], [0.5, 0.5], [0.3, 0.75], [0, 0.8]])], turn), // no brim, and deep
  pillbox: (turn) => model([round([[0.5, 0], [0.5, 0.34], [0, 0.35]])], turn), // no brim, and shallow
  tiara: (turn) => model([round([[0.5, 0], [0.5, 0.2]]), box([0.46, 0.2, -0.05], [0.5, 0.5, 0.05]), box([-0.5, 0.2, -0.25], [-0.46, 0.45, 0.25])], turn), // its tallest point to +X; a wider, lower one opposite
  narrow: () => model([-1, 1].flatMap((k) => { const x = k * 0.2, w = 0.15; return [box([x - w, 0, -0.5], [x + w, 0.08, 0.5]), box([x - w, 0.08, 0.1], [x + w, 0.36, 0.5]), box([x - w, 0.08, -0.5], [x - w + 0.02, 0.45, 0.1]), box([x + w - 0.02, 0.08, -0.5], [x + w, 0.45, 0.1]), box([x - w, 0.08, -0.5], [x + w, 0.45, -0.48])]; }), 0, true), // a third as wide as long
  ring: (turn) => model([round([[0.5, 0], [0.5, 0.25]])], turn),
  band: (turn) => model([box([-0.5, 0, -0.04], [-0.46, 0.9, 0.04]), box([0.46, 0, -0.04], [0.5, 0.9, 0.04]), box([-0.5, 0.9, -0.04], [0.5, 0.94, 0.04]), box([-0.4, 0.94, -0.03], [-0.3, 1.4, 0.03]), box([0.3, 0.94, -0.03], [0.4, 1.4, 0.03])], turn),
  // headphones: cups that lean in until they all but touch below, under a band
  phones: (turn) => model([box([-0.4, 0, -0.2], [-0.015, 0.2, 0.2]), box([0.015, 0, -0.2], [0.4, 0.2, 0.2]), box([-0.5, 0.2, -0.2], [-0.3, 0.45, 0.2]), box([0.3, 0.2, -0.2], [0.5, 0.45, 0.2]), box([-0.5, 0.45, -0.05], [-0.45, 1, 0.05]), box([0.45, 0.45, -0.05], [0.5, 1, 0.05]), box([-0.5, 1, -0.05], [0.5, 1.05, 0.05])], turn),
  wreath: (turn) => model([round([[0.5, 0.35], [0.5, 0.55]]), box([-0.3, 0, -0.42], [-0.26, 0.4, -0.38]), box([0.26, 0, -0.42], [0.3, 0.4, -0.38])], turn), // a ring of flowers with two ends at the back
  glasses: (turn) => model([box([-0.5, 0, 0.9], [-0.08, 0.35, 0.92]), box([0.08, 0, 0.9], [0.5, 0.35, 0.92]), box([-0.08, 0.2, 0.9], [0.08, 0.23, 0.92]), box([-0.5, 0.25, 0], [-0.48, 0.28, 0.9]), box([0.48, 0.25, 0], [0.5, 0.28, 0.9])], turn),
  flatPack: (turn) => model([box([-0.4, 0, -0.25], [0.4, 1, 0.25]), box([-0.2, 0.1, 0.25], [0.2, 0.5, 0.3]), box([-0.25, 0.2, -0.28], [-0.14, 0.95, -0.25]), box([0.14, 0.2, -0.28], [0.25, 0.95, -0.25])], turn), // its straps lie on the sack
  pack: (turn) => model([box([-0.4, 0, -0.25], [0.4, 1, 0.25]), box([-0.2, 0.1, 0.25], [0.2, 0.5, 0.35]), box([-0.3, 0.2, -0.5], [-0.15, 0.95, -0.45]), box([0.15, 0.2, -0.5], [0.3, 0.95, -0.45])], turn), // as drawn: its pocket to the front, its straps behind
  stick: () => model([box([-0.02, 0, -0.02], [0.02, 1, 0.02])]),
  sword: (down) => model([box([-0.02, 0, -0.02], [0.02, 0.2, 0.02]), box([-0.15, 0.2, -0.02], [0.15, 0.24, 0.02]), box([-0.03, 0.24, -0.01], [0.03, 1, 0.01])].map((p) => (down ? { ...p, pos: p.pos.map(([x, y, z]) => [-x, 1 - y, z]) } : p))),
  // two low shoes, the toes to +Z, roomy: a sole, and an open upper round the foot that stands higher at the heel
  shoes: (turn, gap = 0.1) => model([-1, 1].flatMap((k) => { const x = k * (gap / 2 + 0.22); return [box([x - 0.22, 0, -0.5], [x + 0.22, 0.08, 0.5]), box([x - 0.22, 0.08, 0.1], [x + 0.22, 0.36, 0.5]), box([x - 0.22, 0.08, -0.5], [x - 0.2, 0.45, 0.1]), box([x + 0.2, 0.08, -0.5], [x + 0.22, 0.45, 0.1]), box([x - 0.22, 0.08, -0.5], [x + 0.22, 0.45, -0.48])]; }), turn),
};
const placed = (glb, s, type, place) => { const r = ed.bindToSpec(glb, s, { type, place }); const { json, bin } = parseGlb(r.glb); const prims = plainPrims(json, bin); return { ...boxOf(prims), prims, lowest: r.lowest }; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`);

test('place, a hat: by its crown and not its brim, over the head with room for hair; its peak to the front', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  const p = ed.autoPlace(shapes.hat(), 'hat', s);
  assert.equal(p.shape, 'hat');
  // the crown is half the model's width: the head and 2 cm each side fit inside it, and the brim doesn't make it small
  assert.ok(p.size * 1 > 0.2 && p.size * 1 < 0.32, `the crown is ${p.size} m across`);
  const b = placed(shapes.hat(), s, 'hat', p);
  assert.ok(b.max[1] > L.headTop + 0.019, 'its top over the head, with the room');
  assert.ok(b.min[1] > L.eyes[1] && b.min[1] < L.headTop - 0.04, 'its brim over the eyes, and down on the head');
  // more room makes it larger
  assert.ok(ed.autoPlace(shapes.hat(), 'hat', s, { room: 0.04 }).size > p.size * 1.1);
  for (const kind of ['cap', 'droop']) for (const turn of [0, 90, 180, 270]) {
    const glb = shapes[kind](turn), p = ed.autoPlace(glb, 'hat', s), c = placed(glb, s, 'hat', p);
    assert.ok(p.size > 0.2 && p.size < 0.35, `${kind}: its crown is the head's size, not its peak's: ${p.size}`);
    assert.ok(c.max[2] + c.min[2] > 0.03, `turned ${turn}: the peak is to the front`);
  }
});

test('place, a ring and a band are told from a hat by their shape; the band goes from ear to ear', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  const ring = ed.autoPlace(shapes.ring(), 'hat', s);
  assert.equal(ring.shape, 'ring');
  const r = placed(shapes.ring(), s, 'hat', ring);
  assert.ok(r.min[1] < L.headTop && r.min[1] > L.headTop - 0.08, 'round the top of the head');
  for (const turn of [0, 90]) {
    const glb = shapes.band(turn), p = ed.autoPlace(glb, 'hat', s), b = placed(glb, s, 'hat', p);
    assert.equal(p.shape, 'band');
    assert.ok(b.size[0] > 0.2 && b.size[0] < 0.3 && b.size[2] < 0.05, `turned ${turn}: ${b.size}`);
    assert.ok(b.min[1] < L.headTop - 0.1 && b.max[1] > L.headTop + 0.05, 'its ends beside the head, its ears over it');
  }
  assert.equal(ed.autoPlace(shapes.ring(), 'hat', s, { shape: 'hat' }).shape, 'hat', 'and can be told');
});

test('place, a hat with no brim is pulled down to the brows; a shallow one is raised, not made larger', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s), low = (k) => { const p = ed.autoPlace(shapes[k](), 'hat', s); return { p, y: L.headTop - placed(shapes[k](), s, 'hat', p).min[1] }; };
  const brim = low('hat'), beanie = low('beanie'), pillbox = low('pillbox');
  near(beanie.y, 0.1, 0.004, 'pulled down');
  assert.ok(brim.y < beanie.y - 0.015, `a brim stays higher: ${brim.y}`);
  assert.ok(pillbox.y < beanie.y - 0.005 && pillbox.y > 0.04, `raised: ${pillbox.y}`);
  assert.ok(pillbox.p.size < beanie.p.size * 1.04, `not made larger: ${pillbox.p.size}, ${beanie.p.size}`);
});

test('place, a ring has its tallest point to the front, whichever way the model faces', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  for (const turn of [0, 90, 180, 270]) {
    const p = ed.autoPlace(shapes.tiara(turn), 'hat', s), b = placed(shapes.tiara(turn), s, 'hat', p);
    assert.equal(p.shape, 'ring');
    let at = null; for (const q of b.prims) for (let i = 0; i < q.pos.length; i += 3) if (!at || q.pos[i + 1] > at[1]) at = [...q.pos.slice(i, i + 3)];
    assert.ok(at[2] > L.headCentre[2] + 0.05 && Math.abs(at[0]) < 0.03, `turned ${turn}: ${at}`);
  }
});

test('place, shoes narrower than the foot are made wider, and the item keeps by how much', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), glb = shapes.narrow(), p = ed.autoPlace(glb, 'shoes', s);
  assert.ok(p.feet.wide > 1 && p.feet.wide <= 1.241, `${p.feet.wide}`);
  assert.ok(p.notes.some((n) => n.includes('wider')));
  assert.equal(cleanWearPlace(p).feet.wide, p.feet.wide);
  const { wide, open, ...feet } = p.feet, left = (place) => { const b = placed(glb, s, 'shoes', place); let lo = Infinity, hi = -Infinity; for (const q of b.prims) for (let i = 0; i < q.pos.length; i += 3) if (q.pos[i] > 0) { lo = Math.min(lo, q.pos[i]); hi = Math.max(hi, q.pos[i]); } return { w: hi - lo, b }; };
  const a = left({ ...p, feet: { ...feet, wide } }), b = left({ ...p, feet });
  near(a.w / b.w, wide, 0.001, 'each shoe is that much wider');
  near(a.b.size[2], b.b.size[2], 1e-5, 'and no longer');
  for (const q of a.b.prims) { assert.ok(q.nor, 'has normals'); for (let i = 0; i < q.nor.length; i += 3) near(Math.hypot(q.nor[i], q.nor[i + 1], q.nor[i + 2]), 1, 1e-3, 'a normal’s length'); }
  // a wide enough pair is left as it is
  assert.equal(ed.autoPlace(shapes.shoes(0), 'shoes', s).feet.wide, undefined);
});

test('place, headphones go from ear to ear however near their cups are below', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm());
  for (const turn of [0, 90]) {
    const p = ed.autoPlace(shapes.phones(turn), 'hat', s), b = placed(shapes.phones(turn), s, 'hat', p);
    assert.equal(p.shape, 'band', `turned ${turn}`);
    assert.ok(b.size[0] > 0.2 && b.size[0] < 0.36 && b.size[0] > b.size[2], `turned ${turn}: ${b.size}`);
  }
});

test('place, a wreath with two ends goes round the head by its ring', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm());
  const p = ed.autoPlace(shapes.wreath(0), 'hat', s), b = placed(shapes.wreath(0), s, 'hat', p);
  assert.equal(p.shape, 'band');
  const ring = placed(shapes.ring(0), s, 'hat', ed.autoPlace(shapes.ring(0), 'hat', s));
  near((b.min[2] + b.max[2]) / 2, (ring.min[2] + ring.max[2]) / 2, 0.005, 'its ring is over the middle of the head, as a plain ring is, and not its ends');
});

test('place, glasses: the lenses before the eyes and the arms behind, whichever way the model faces', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  for (const turn of [0, 90, 180, 270]) {
    const glb = shapes.glasses(turn), b = placed(glb, s, 'glasses', ed.autoPlace(glb, 'glasses', s));
    near(b.size[0], L.headWidth, 0.002, 'as wide as the head');
    near(b.max[2], L.faceFront + 0.006, 0.002, 'the lenses just before the face');
    near((b.min[1] + b.max[1]) / 2, L.eyes[1], 0.01, 'at the eyes');
  }
});

test('place, a pack: its straps to the back, as tall as most of the torso, whichever way the model faces', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  for (const kind of ['pack', 'flatPack']) for (const turn of [0, 90, 180, 270]) {
    const glb = shapes[kind](turn), p = ed.autoPlace(glb, 'back', s), b = placed(glb, s, 'back', p);
    near(b.size[1], 0.9 * (L.shoulder - L.hips), 0.002, 'its height');
    near(((p.turn[1] + turn) % 360 + 360) % 360, 180, 0.01, 'its pocket away from the body');
    assert.ok(b.min[2] < -0.2 && b.max[1] < L.shoulder + 0.03, 'behind');
  }
  assert.ok(ed.autoPlace(model([box([0, 0, 0], [1, 1, 1])]), 'back', s).notes.length, 'no straps: it says so');
});

test('place, what is held: the length asked for, forward out of the fist, held at the grip', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm()), L = ed.specLandmarks(s);
  for (const type of ['handR', 'handL']) {
    const b = placed(shapes.stick(), s, type, ed.autoPlace(shapes.stick(), type, s));
    near(b.size[2], 0.35, 0.001, '35 cm when no length is given');
    assert.ok(b.size[0] < 0.02 && b.size[1] < 0.02, 'straight ahead');
    assert.ok(b.max[2] > 0.2 && b.min[2] < 0 && Math.sign(b.min[0]) === (type === 'handL' ? 1 : -1), 'from its own hand forward');
    assert.ok(b.max[1] < L[type === 'handL' ? 'leftHand' : 'rightHand'][1], 'under the palm');
  }
  near(placed(shapes.stick(), s, 'handR', ed.autoPlace(shapes.stick(), 'handR', s, { length: 1.2 })).size[2], 1.2, 0.002, 'the length asked for');
  // a sword is held at its hilt, point up or point down
  for (const down of [false, true]) {
    const glb = shapes.sword(down), b = placed(glb, s, 'handR', ed.autoPlace(glb, 'handR', s));
    let guard = 0; for (const q of b.prims) for (let i = 0; i < q.pos.length; i += 3) if (q.pos[i] < b.min[0] + 0.001 || q.pos[i + 1] < b.min[1] + 0.001 || q.pos[i + 1] > b.max[1] - 0.001) guard = q.pos[i + 2];
    assert.ok(guard - b.min[2] < 0.1, `down ${down}: the guard by the hand`);
  }
});

test('place, shoes: each to its own foot, the toes forward, the sole under the floor, and the lift recorded', { skip: noSpec }, async () => {
  const spec = specVrm(), s = ed.wearSpec(spec);
  let first = null;
  for (const [turn, gap] of [[0, 0.1], [90, 0.1], [180, 0.1], [270, 0.1], [0, 0.8]]) {
    const glb = shapes.shoes(turn, gap), p = ed.autoPlace(glb, 'shoes', s), b = placed(glb, s, 'shoes', p);
    assert.ok(p.feet, 'placed as a pair');
    assert.ok(b.size[2] > 0.2 && b.size[2] < 0.27, `as long as a foot and a little more: ${b.size[2]}`);
    assert.ok(b.min[1] < -0.005 && b.min[1] > -0.05, 'its sole under the floor');
    near(b.min[0], -b.max[0], 0.003, 'one each side');
    let inner = Infinity; for (const q of b.prims) for (let i = 0; i < q.pos.length; i += 3) inner = Math.min(inner, Math.abs(q.pos[i]));
    assert.ok(inner > 0.005 && inner < 0.06, 'apart, at the feet');
    first ||= b;
    near(b.max[2], first.max[2], 0.002, `turned ${turn}, ${gap} apart: the same place`);
  }
  const glb = shapes.shoes(0), place = ed.autoPlace(glb, 'shoes', s);
  const { item } = await ed.makeWearable(glb, s, { type: 'shoes', place, name: 'Plain shoes', meta: META });
  assert.ok(item.manifest.fit.lift > 0.005 && item.manifest.fit.lift < 0.05, `lift ${item.manifest.fit.lift}`);
  assert.deepEqual(item.manifest.origin.place.feet, cleanWearPlace(place).feet, 'the place in the item keeps each shoe’s own part');
  assert.equal(item.manifest.origin.place.notes, undefined);
  const saved = await ed.saveItem(item, { spec, bump: false });
  assert.deepEqual((await checkItem(saved.bytes, { spec })).filter((x) => x.severity === 'error'), []);
  // one shoe, or a thing that doesn't come apart, is still placed, and said
  const one = ed.autoPlace(model([box([0, 0, 0], [0.4, 0.4, 1])]), 'shoes', s);
  assert.ok(one && !one.feet && one.notes.length);
});

test('place never throws, and is the same each time, for a shape that isn’t what its type says', { skip: noSpec }, () => {
  const s = ed.wearSpec(specVrm());
  const odd = [...Object.values(shapes).map((f) => f(0)), model([{ pos: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], idx: [0, 1, 2] }]), model([{ pos: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], idx: [0, 1, 2] }]), model([{ pos: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], idx: [0, 1, 2] }])];
  for (const glb of odd) for (const type of ['hat', 'glasses', 'back', 'handR', 'handL', 'shoes']) for (const shape of type === 'hat' ? [undefined, 'hat', 'ring', 'band'] : [undefined]) {
    const p = ed.autoPlace(glb, type, s, { shape });
    if (!p) continue; // a model with no surface has no place
    assert.ok([...p.move, ...p.turn, p.size, ...(p.feet ? [...p.feet.left, ...p.feet.right, p.feet.cut] : [])].every(Number.isFinite), `${type}: ${JSON.stringify(p)}`);
    assert.deepEqual(ed.autoPlace(glb, type, s, { shape }), p);
    ed.bindToSpec(glb, s, { type, place: p });
  }
});
