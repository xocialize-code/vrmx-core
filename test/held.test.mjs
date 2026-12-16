// Held things made from parts (src/held): every part on every joint, clear of the hand, its triangles facing out, held
// as its grip was made to be held, and whole as an item with its recipe in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HILTS, BLADES, HEADS, HANDLE_FINISHES, HELD_PRESETS, HELD_EXTENSION, CLEAR, FOOT, newHeld, checkHeld, buildHeld, heldModel, heldPlace, makeHeld, heldRecipeOf } from '../src/held/index.js';
import { wearSpec } from '../src/item/index.js';
import { writeItem, readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { parseGlb } from '../src/glb.js';
import { plainPrims } from '../src/item/place.js';
import { noSpec, specVrm } from './helpers.mjs';

const spec = noSpec ? null : wearSpec(specVrm());
const meta = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const swords = Object.keys(HILTS).flatMap((hilt) => Object.keys(BLADES).map((blade) => newHeld('knight', { hilt, blade })));
const others = ['staff', 'wand'].flatMap((kind) => Object.keys(HEADS).map((head) => newHeld('globe', { kind, head })));
const called = (r) => [r.kind, r.hilt, r.blade, r.head].filter(Boolean).join(' ');

/** The volume its triangles close round: more than nothing when they face out. */
const volume = ({ pos, idx }) => { let v = 0; for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => pos.subarray(idx[t + k] * 3, idx[t + k] * 3 + 3)); v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } return v / 6; };

test('every part goes on every joint: closed, facing out, and clear of the hand', () => {
  assert.equal(swords.length + others.length, 5 * 6 + 2 * 7);
  for (const r of [...swords, ...others]) {
    const b = buildHeld(r), edges = new Map();
    for (const p of b.parts) {
      assert.ok([...p.pos, ...p.nor, ...p.uv].every(Number.isFinite), called(r));
      assert.ok(volume(p) > 0, `${called(r)}: ${p.role} faces out`);
      for (let i = 0; i < p.nor.length; i += 3) assert.ok(Math.abs(Math.hypot(p.nor[i], p.nor[i + 1], p.nor[i + 2]) - 1) < 1e-5);
      // each edge is walked both ways: nothing open, nothing turned over
      const at = (i) => [0, 1, 2].map((c) => Math.round(p.pos[i * 3 + c] * 2e6)).join();
      for (let t = 0; t < p.idx.length; t += 3) for (let k = 0; k < 3; k++) { const [x, y] = [at(p.idx[t + k]), at(p.idx[t + ((k + 1) % 3)])], key = x < y ? `${p.role}${x}|${y}` : `${p.role}${y}|${x}`; edges.set(key, (edges.get(key) || 0) + (x < y ? 1 : -1)); }
      if (p.role === 'handle') continue;
      for (let i = 0; i < p.pos.length; i += 3) assert.ok(Math.abs(p.pos[i + 2]) >= CLEAR - 1e-6 || Math.hypot(p.pos[i], p.pos[i + 1]) > 0.066, `${called(r)}: ${p.role} is in the way of the hand`);
    }
    assert.equal([...edges.values()].filter(Boolean).length, 0, `${called(r)}: closed`);
  }
});

test('every hilt and handle is held alike whatever is on it: the fingers round it, the thumb across, nothing in the hand', { skip: noSpec }, async () => {
  const held = new Map();
  for (const hand of ['right', 'left']) for (const r of [...swords, ...others]) {
    const { grip, place, item } = await makeHeld(spec, r, { hand, meta });
    assert.deepEqual(grip.notes, [], `${called(r)}, ${hand}`);
    // (gripOn says a thing is too thick from 105 degrees down)
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) assert.ok(grip.touch[f].includes(true) && grip.bends[f].reduce((a, b) => a + b) > 125, `${called(r)}: ${f} ${grip.bends[f]}`);
    assert.ok(grip.bends.Thumb[0] >= 50, `${called(r)}: the thumb is across, not straight out`);
    const kind = `${hand} ${r.kind}`, first = held.get(kind);
    if (first) assert.deepEqual(item.manifest.attach.fingers, first, `${called(r)}: the same grip`); else held.set(kind, item.manifest.attach.fingers);
    assert.equal(place.size, 1);
    assert.equal(place.hold, r.kind === 'staff' ? 'middle' : 'end');
  }
});

test('the middle of the grip is in the hand, whatever the length; a staff’s foot is at the ground', { skip: noSpec }, async () => {
  for (const hand of ['right', 'left']) {
    const at = [];
    for (const r of [newHeld('dagger'), newHeld('knight', { length: 1.3 })]) {
      const { item } = await makeHeld(spec, r, { hand, meta }), m = parseGlb(item.entries.get('model.glb')), b = buildHeld(r);
      const zs = plainPrims(m.json, m.bin).flatMap((p) => Array.from(p.pos).filter((_, i) => i % 3 === 2)), low = zs.reduce((a, z) => Math.min(a, z), Infinity), own = b.parts.reduce((a, p) => p.pos.reduce((q, z, i) => (i % 3 === 2 ? Math.min(q, z) : q), a), Infinity);
      at.push(low - own);
    }
    assert.ok(Math.abs(at[0] - at[1]) < 1e-5, 'held at the same place on the hilt');
    assert.ok(Math.abs(at[0] - (spec.at(`${hand}IndexProximal`)[2] + spec.at(`${hand}LittleProximal`)[2]) / 2 - 0.01) < 1e-5);
  }
  for (const head of Object.keys(HEADS)) { const b = buildHeld(newHeld('globe', { head })); assert.ok(b.length > 1.5 && b.length < 1.7, `${head} ${b.length}`); assert.ok(Math.abs(Math.min(...b.parts.map((p) => p.pos.reduce((a, z, i) => (i % 3 === 2 ? Math.min(a, z) : a), Infinity))) + FOOT) < 1e-5); }
});

test('an edge faces the way the knuckles do, in either hand', { skip: noSpec }, () => {
  for (const hand of ['right', 'left']) {
    const b = buildHeld(newHeld('eastern')), p = heldPlace(b, spec, hand);
    assert.deepEqual(p.turn, [0, 0, hand === 'left' ? 180 : 0]); // a blade is made with its edge to −X, a right hand's way
  }
  const blade = buildHeld(newHeld('eastern')).parts.find((p) => p.role === 'blade'), tip = Math.max(...blade.pos.filter((_, i) => i % 3 === 2));
  for (let i = 0; i < blade.pos.length; i += 3) if (blade.pos[i + 2] === Math.fround(tip)) assert.ok(blade.pos[i] > 0.02, 'it curves away from its edge');
});

test('every preset is an item with nothing to report, and gives its recipe back', { skip: noSpec }, async () => {
  for (const k of Object.keys(HELD_PRESETS)) {
    const r = newHeld(k), { item } = await makeHeld(spec, r, { meta }), bytes = await writeItem(item), back = await readItem(bytes);
    assert.deepEqual((await checkItem(bytes)).filter((f) => f.severity !== 'info'), [], k);
    assert.deepEqual(heldRecipeOf(back), { recipe: r, hand: 'right' });
    assert.equal(back.manifest.name, HELD_PRESETS[k].label);
    assert.ok(back.manifest.extensions[HELD_EXTENSION]);
    const again = await makeHeld(spec, heldRecipeOf(back).recipe, { meta });
    assert.deepEqual(again.item.entries.get('model.glb'), back.entries.get('model.glb'), `${k} is made again the same`);
  }
});

test('each finish paints the handle, and changes nothing else', () => {
  const seen = new Set(), shape = (b) => JSON.stringify(b.parts.map((p) => [p.role, Array.from(p.pos)]));
  const first = shape(buildHeld(newHeld('globe')));
  for (const finish of Object.keys(HANDLE_FINISHES)) {
    const r = newHeld('globe', { look: { finish } });
    assert.equal(shape(buildHeld(r)), first);
    const m = parseGlb(heldModel(r)), mat = m.json.materials.find((x) => x.name === 'Held_handle_MToon');
    assert.equal(!!mat.pbrMetallicRoughness.baseColorTexture, finish !== 'plain');
    seen.add(Buffer.from(m.bin).toString('base64'));
  }
  assert.equal(seen.size, Object.keys(HANDLE_FINISHES).length);
});

test('a recipe that cannot be made is refused, and says why', () => {
  assert.throws(() => newHeld('spoon'), /no held preset/);
  for (const [change, where] of [[{ hilt: 'x' }, 'hilt'], [{ blade: 'toString' }, 'blade'], [{ length: 3 }, 'length'], [{ width: NaN }, 'width'], [{ kind: 'bow' }, 'kind'], [{ version: 2 }, 'version'], [{ look: null }, 'look.finish']]) {
    const r = { ...newHeld('knight'), ...change };
    assert.ok(checkHeld(r).some((e) => e.where === where), where);
    assert.throws(() => buildHeld(r), /the recipe has problems/);
  }
  assert.ok(checkHeld({ ...newHeld('globe'), size: '1' }).some((e) => e.where === 'size'));
  assert.equal(heldRecipeOf({ manifest: {}, entries: new Map() }), null);
});
