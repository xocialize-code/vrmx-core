// How a hand holds a thing: seated against the palm, the fingers closed on it (VRMXW §8.2, W50; src/item/grip.js), and a staff held at its middle (W49), on
// made-up shapes. Each shape is measured against the hand's own skin, posed as a reader would pose it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ed from '../src/item/index.js';
import { gripOn, seatInPalm } from '../src/item/grip.js';
import { bodyOf } from '../src/item/place.js';
import { addState, updateState } from '../src/item/edit.js';
import { writeItem, readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { buildGlb } from '../src/glb.js';
import { noSpec, specVrm } from './helpers.mjs';

const spec = noSpec ? null : ed.wearSpec(specVrm());
const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const PALM = { x: 0.598, y: 1.2354 }; // under Spec's palm, the lowest of the skin by the palm: the thumb's base

/** A round rod along z: its middle line at (x, y), its radius. */
function rod(x, y, r, z0 = -0.3, z1 = 0.3, n = 24) {
  const pos = [], idx = [];
  for (const z of [z0, z1]) for (let i = 0; i < n; i++) pos.push(x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI), z);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, i + n, j, j + n, i + n); }
  return [{ pos: Float32Array.from(pos), idx: Uint32Array.from(idx) }];
}
/** The same rod standing up, as a plain model. */
function stick(r = 0.01, length = 1) {
  const [{ pos, idx }] = rod(0, 0, r, 0, length), P = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) P.set([pos[i], pos[i + 2], -pos[i + 1]], i);
  const bin = new Uint8Array(P.byteLength + idx.byteLength); bin.set(new Uint8Array(P.buffer)); bin.set(new Uint8Array(idx.buffer), P.byteLength);
  return buildGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.byteLength }, { buffer: 0, byteOffset: P.byteLength, byteLength: idx.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: P.length / 3, type: 'VEC3', min: [-r, 0, -r], max: [r, length, r] }, { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' }] }, bin);
}

/** A square stick, whose corners lie exactly at its ends: where along it one is comes out a hair below 0 by rounding. */
function square(r = 0.01, h = 0.8) {
  const P = Float32Array.from([-r, 0, -r, r, 0, -r, r, 0, r, -r, 0, r, -r, h, -r, r, h, -r, r, h, r, -r, h, r]), I = Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0]);
  const bin = new Uint8Array(P.byteLength + I.byteLength); bin.set(new Uint8Array(P.buffer)); bin.set(new Uint8Array(I.buffer), P.byteLength);
  return buildGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.byteLength }, { buffer: 0, byteOffset: P.byteLength, byteLength: I.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-r, 0, -r], max: [r, h, r] }, { bufferView: 1, componentType: 5125, count: I.length, type: 'SCALAR' }] }, bin);
}
test('a square stick goes into the hand like a round one', { skip: noSpec }, () => { const a = ed.autoPlace(square(), 'handR', spec), b = ed.autoPlace(stick(0.01, 0.8), 'handR', spec); a.move.forEach((v, i) => assert.ok(Math.abs(v - b.move[i]) < 0.01, `${a.move} ${b.move}`)); });

const ORDER = (side, f) => (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map((k) => `${side}${f}${k}`);
const spin = ([x, y, z, w], p) => { const t = [2 * (y * p[2] - z * p[1]), 2 * (z * p[0] - x * p[2]), 2 * (x * p[1] - y * p[0])]; return [p[0] + w * t[0] + y * t[2] - z * t[1], p[1] + w * t[1] + z * t[0] - x * t[2], p[2] + w * t[2] + x * t[1] - y * t[0]]; };
/** The skin of a finger posed by `fingers`, as a reader does it: each bone's turn about its joint, its parent's after. */
function skinOf(fingers, side, f) {
  const bones = ORDER(side, f), { pts, wts } = bodyOf(spec), out = [];
  wts.forEach((w, i) => {
    const all = w.reduce((s, [, v]) => s + v, 0), own = w.filter(([b]) => bones.includes(b));
    if (own.reduce((s, [, v]) => s + v, 0) <= 0.5 * all) return;
    const p = [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]], q = [0, 0, 0];
    for (const [b, v] of w) {
      let r = p;
      for (let k = bones.indexOf(b); k >= 0; k--) { const at = spec.at(bones[k]); r = spin(fingers[bones[k]], r.map((x, c) => x - at[c])).map((x, c) => x + at[c]); }
      r.forEach((x, c) => { q[c] += (v / all) * x; });
    }
    out.push(q);
  });
  return out;
}
const FOUR = ['Index', 'Middle', 'Ring', 'Little'];
const clear = (skin, x, y, r) => Math.min(...skin.map((q) => Math.hypot(q[0] - x, q[1] - y) - r)); // from the rod's side

test('the fingers close until they touch, and not into it: thin and thick, and the thumb with them', { skip: noSpec }, () => {
  let last = Infinity;
  for (const r of [0.01, 0.015, 0.02, 0.03]) {
    const x = -PALM.x, y = PALM.y - r, g = gripOn(rod(x, y, r), spec, 'right');
    for (const f of FOUR) {
      const d = clear(skinOf(g.fingers, 'right', f), x, y, r);
      assert.ok(d > -0.0005 && d < 0.005, `${f} on a rod ${2000 * r} mm thick stands ${(d * 1000).toFixed(1)} mm from it`);
    }
    assert.ok(clear(skinOf(g.fingers, 'right', 'Thumb'), x, y, r) > -0.0005, 'the thumb is not in it');
    const sum = g.bends.Middle.reduce((a, b) => a + b);
    assert.ok(sum < last, 'the thicker, the less they close'); last = sum;
    // the control: the same rod met by the grip made for a thinner one is gone into
    if (r > 0.01) assert.ok(clear(skinOf(gripOn(rod(x, PALM.y - 0.01, 0.01), spec, 'right').fingers, 'right', 'Middle'), x, y, r) < -0.001, 'a tighter grip goes into it');
  }
  // under a thin rod the thumb comes round from the other side
  const thin = skinOf(gripOn(rod(-PALM.x, PALM.y - 0.01, 0.01), spec, 'right').fingers, 'right', 'Thumb');
  assert.ok(Math.min(...thin.map((q) => q[1])) < PALM.y - 0.02 && Math.min(...thin.map((q) => q[0])) < -PALM.x, 'the thumb is round it');
});

/** How far the palm's own skin (the thumb's and the fingers' left out) stands from a rod, at its nearest. */
const palmGap = (x, y, r) => { const { pts, wts } = bodyOf(spec); let d = Infinity; wts.forEach((w, i) => { const b = [...w].sort((a, c) => c[1] - a[1])[0][0]; if (/Hand$/.test(b) && Math.abs(pts[i * 3]) > 0.55) d = Math.min(d, Math.hypot(pts[i * 3] - x, pts[i * 3 + 1] - y) - r); }); return d; };

test('seated: brought up against the palm, not into it, and the fingers close round it there', { skip: noSpec }, () => {
  for (const side of ['right', 'left']) for (const r of [0.005, 0.01, 0.02, 0.03]) {
    const sign = side === 'left' ? 1 : -1, x0 = sign * PALM.x, y0 = PALM.y - r, [dx, dy, dz] = seatInPalm(rod(x0, y0, r), spec, side), x = x0 + dx, y = y0 + dy;
    assert.equal(dz, 0);
    assert.ok(palmGap(x0, y0, r) > 0.003, 'the control: under the thumb\'s base it hangs clear of the palm');
    const gap = palmGap(x, y, r);
    assert.ok(gap > -0.0001 && gap < 0.0025, `${side}, ${2000 * r} mm: ${(gap * 1000).toFixed(1)} mm from the palm`);
    assert.ok(sign * dx >= 0 && sign * dx <= 0.0141, 'and no further than the roots of the fingers');
    const g = gripOn(rod(x, y, r), spec, side);
    assert.doesNotMatch(g.notes.join(), /inside/);
    for (const f of [...FOUR, 'Thumb']) assert.ok(clear(skinOf(g.fingers, side, f), x, y, r) > -0.001, `${f} is not in it`);
    // from wherever it starts it is seated in the same height
    assert.ok(Math.abs(seatInPalm(rod(x0, y0 - 0.02, r), spec, side)[1] - 0.02 - dy) < 1e-4);
  }
  // a guard that would meet the hand holds it down: nothing goes into the palm
  const guard = [...rod(-PALM.x, PALM.y - 0.01, 0.01), ...rod(-PALM.x, PALM.y - 0.01, 0.025, -0.04, -0.03)], plain = seatInPalm(rod(-PALM.x, PALM.y - 0.01, 0.01), spec, 'right');
  assert.ok(seatInPalm(guard, spec, 'right')[1] < plain[1] - 0.01);
  assert.deepEqual(seatInPalm(rod(5, 1, 0.01), spec, 'right'), [0, 0, 0], 'nowhere near the hand: left where it is');
});

test('nothing in reach: a closed hand, and it says so; too thick to reach round: it says so', { skip: noSpec }, () => {
  const far = gripOn(rod(-PALM.x, 0.2, 0.01), spec, 'right');
  for (const f of FOUR) assert.deepEqual(far.bends[f], [85, 100, 65]);
  assert.match(far.notes.join(), /without meeting/);
  assert.deepEqual(gripOn(rod(-PALM.x, PALM.y - 0.015, 0.015), spec, 'right').notes, []);
  assert.match(gripOn(rod(-PALM.x, PALM.y - 0.04, 0.04), spec, 'right').notes.join(), /too thick/);
});

test('placed into the open hand, it says so', { skip: noSpec }, () => {
  for (const r of [0.01, 0.03]) {
    assert.match(gripOn(rod(-PALM.x, PALM.y + 0.02 - r, r), spec, 'right').notes.join(), /partly inside/, 'above the palm, the hand is in it');
    assert.doesNotMatch(gripOn(rod(-PALM.x, PALM.y - r, r), spec, 'right').notes.join(), /inside/);
  }
});

test('the left hand is the right one seen in a mirror', { skip: noSpec }, () => {
  const R = gripOn(rod(-PALM.x, PALM.y - 0.015, 0.015), spec, 'right'), L = gripOn(rod(PALM.x, PALM.y - 0.015, 0.015), spec, 'left');
  for (const f of [...FOUR, 'Thumb']) ORDER('right', f).forEach((b, k) => {
    const [x, y, z, w] = R.fingers[b], m = L.fingers[ORDER('left', f)[k]];
    [x, -y, -z, w].forEach((v, c) => assert.ok(Math.abs(v - m[c]) < 0.03, `${b}: ${m} is not the mirror of ${R.fingers[b]}`));
  });
  assert.equal(Object.keys(R.fingers).length, 15);
  for (const q of Object.values(R.fingers)) assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-4);
});

test('a staff is held at its middle and reaches the ground stood upright; without being told, a stick is held near its end', { skip: noSpec }, () => {
  const ends = (o) => { const p = ed.autoPlace(stick(), 'handR', spec, o), q = ed.plainModelInfo(ed.bindToSpec(stick(), spec, { type: 'handR', place: p }).glb).box; const palm = spec.at('rightHand')[2]; return { p, back: palm - q.min[2], front: q.max[2] - palm }; };
  const staff = ends({ hold: 'middle' }), wand = ends({});
  assert.equal(staff.p.hold, 'middle'); assert.equal(wand.p.hold, 'end');
  assert.ok(Math.abs(staff.back - staff.front) < 0.02, 'as much behind the hand as before it');
  assert.ok(wand.front > 5 * wand.back);
  for (const type of ['handR', 'handL']) for (const hold of ['end', 'middle']) { // and placing seats it in the palm
    const p = ed.autoPlace(stick(), type, spec, { hold }), b = ed.plainModelInfo(ed.bindToSpec(stick(), spec, { type, place: p }).glb).box, gap = palmGap(b.centre[0], b.centre[1], b.size[0] / 2);
    assert.ok(gap > -0.0003 && gap < 0.0025, `${type}, ${hold}: ${(gap * 1000).toFixed(1)} mm from the palm`);
  }
  // the palm's height with the arm lowered by 64 degrees, as it stands idle
  const a = spec.at('rightUpperArm'), h = spec.at('rightHand'), k = spec.at('rightMiddleProximal'), reach = Math.abs(h[0] - a[0]) + 0.75 * Math.abs(k[0] - h[0]);
  assert.ok(Math.abs(a[1] - Math.sin((64 * Math.PI) / 180) * reach - staff.back) < 0.03, 'its end is at the floor');
  assert.ok(Math.abs(ends({ hold: 'middle', length: 2 }).front - 1) < 0.02, 'or as long as it is asked to be');
});

test('made into an item: the grip is kept in it, read back and checked; asked not to, or placed before, there is none', { skip: noSpec }, async () => {
  const glb = stick(), place = ed.autoPlace(glb, 'handR', spec), opts = { type: 'handR', name: 'Plain stick', meta: META };
  const made = await ed.makeWearable(glb, spec, { ...opts, place }), bytes = await writeItem(made.item), back = await readItem(bytes);
  assert.deepEqual(back.manifest.attach, { bone: 'rightHand', fingers: made.grip.fingers });
  assert.deepEqual((await checkItem(bytes)).filter((p) => p.severity !== 'info'), []);
  // a place made before has no hold: the same model, and no grip
  const { hold, ...before } = place;
  for (const o of [{ place: before }, { place, grip: false }]) {
    const old = await ed.makeWearable(glb, spec, { ...opts, ...o });
    assert.deepEqual(old.item.manifest.attach, { bone: 'rightHand' });
    assert.deepEqual(old.item.entries.get('model.glb'), made.item.entries.get('model.glb'));
  }
  // what the checker refuses
  const codes = async (change) => { const it = { ...made.item, manifest: structuredClone(made.item.manifest) }; change(it.manifest); return (await checkItem(await writeItem(it))).filter((p) => p.severity === 'error').map((p) => p.code); };
  assert.ok((await codes((m) => { m.attach.fingers.rightIndexDistal = [0, 0, 0.5, 0.5]; })).includes('item.fingers'));
  assert.ok((await codes((m) => { m.attach.fingers.rightFoot = [0, 0, 0, 1]; })).includes('item.fingers'));
  assert.ok((await codes((m) => { m.states = [{ name: 'held', fingers: { rightIndexDistal: [0, 0, 1] } }]; })).includes('item.fingers'));
  // a state keeps a grip of its own
  const open = { rightIndexProximal: [0, 0, 0, 1] }, st = addState(back, { name: 'held', fingers: open });
  assert.deepEqual(st.manifest.states[0].fingers, open);
  assert.equal(updateState(st, 'held', { fingers: null }).manifest.states[0].fingers, undefined);
  assert.throws(() => addState(back, { name: 'bad', fingers: { rightIndexProximal: [1, 1, 0, 0] } }), /unit quaternion/);
});
