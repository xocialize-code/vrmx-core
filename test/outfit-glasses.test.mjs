// Glasses (src/outfit/pins.js glassesOf): two rims, a bridge and two arms, our own shape, rigid and pinned to the
// head; made to the face they are built on.
//
// Needs spec.vrm (as ./outfit.test.mjs does).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FAMILIES, FAMILY_NAMES, FIELDS, LENSES, PRESETS, fieldsOf, itemTypeOf, layerOf, edgesOf, laceEdgesOf, borderEdgesOf,
  newRecipe, checkRecipe, outfitBody, makeGarment, needsBake, partLooks, bakePart, encodePng, outfitItems,
  OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { addItem, putOn, closetOf, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits, bakeAvatar } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { makeSurface, nearest, shapedSkinning, pinMove } from '../src/fit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { readAccessor } from '../src/glb.js';
import { parseGlb } from '../src/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY, FACE;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mm = (x) => +(x * 1000).toFixed(1);
const at = (p, i) => [p.position[3 * i], p.position[3 * i + 1], p.position[3 * i + 2]];
const rigid = (part, bone) => { const j = body().boneIndexOfHuman[bone]; for (let i = 0; i < part.count; i++) if (part.joints[4 * i] !== j || Math.abs(part.weights[4 * i] - 1) > 1e-6) return false; return true; };

// A face as an avatar's bytes have it, with its default morph weights applied: its skin (a surface), every point of
// the skin, the eyes, the lashes and the brows, and the middle of the iris on the wearer's left.
function faceOf(bytes) {
  const { json, bin } = parseGlb(bytes), points = [], iris = [0, 0, 0];
  let skin = null, n = 0;
  for (const mesh of json.meshes) {
    const w = mesh.weights || [];
    for (const p of mesh.primitives) {
      const name = json.materials[p.material]?.name || '';
      if (!/Face|Eye/i.test(name) || /Mouth/i.test(name)) continue;
      const pos = Float64Array.from(readAccessor(json, bin, p.attributes.POSITION)), idx = readAccessor(json, bin, p.indices);
      (p.targets || []).forEach((tg, i) => { if (!w[i] || tg.POSITION == null) return; const d = readAccessor(json, bin, tg.POSITION); for (let k = 0; k < pos.length; k++) pos[k] += w[i] * d[k]; });
      for (const i of new Set(idx)) {
        points.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
        if (/EyeIris/i.test(name) && pos[3 * i] > 0.002) { for (let k = 0; k < 3; k++) iris[k] += pos[3 * i + k]; n++; }
      }
      if (/Face_\d+_SKIN/i.test(name)) skin = makeSurface(Array.from(pos), Array.from(idx), { cell: 0.01 });
    }
  }
  return { skin, points, iris: iris.map((x) => x / n) };
}
const face = () => (FACE ??= faceOf(spec()));

// Glasses with solid lenses, and each lens read from its own vertices: its middle, the way it looks, its outline
// (in its plane) and its width; the frames' vertices apart.
function glasses(id, values = {}, move = (q) => q) {
  const r = newRecipe(id, { values: { ...values, lens: 'solid' } }), g = makeGarment(body(), r), p = g.parts[0];
  const sides = [1, -1].map((s) => {
    const pts = [];
    for (let i = 0; i < p.count; i++) if (p.trim[i] === 0 && Math.sign(p.position[3 * i]) === s) pts.push(move(at(p, i)));
    const ring = pts.slice(0, 29), c = [0, 0, 0]; // its outline: the lens's first row, 28 steps round
    for (const q of ring.slice(0, 28)) for (let k = 0; k < 3; k++) c[k] += q[k] / 28;
    const a = ring[0].map((x, k) => x - c[k]), b = ring[7].map((x, k) => x - c[k]);
    let nrm = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...nrm); nrm = nrm.map((x) => (nrm[2] < 0 ? -x : x) / l);
    const u = a.map((x) => x / Math.hypot(...a)), v = [nrm[1] * u[2] - nrm[2] * u[1], nrm[2] * u[0] - nrm[0] * u[2], nrm[0] * u[1] - nrm[1] * u[0]];
    const poly = ring.map((q) => { const d = q.map((x, k) => x - c[k]); return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]]; });
    const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]);
    return { c, n: nrm, u, v, poly, wide: Math.max(...xs) - Math.min(...xs), tall: Math.max(...ys) - Math.min(...ys) };
  });
  const frame = [];
  for (let i = 0; i < p.count; i++) if (p.trim[i] !== 0) frame.push(move(at(p, i)));
  return { g, p, sides, frame, values: r.values };
}
const within = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
// a point in a lens's own frame: [across, up, in front of its plane]
const inLens = (S, q) => { const d = q.map((x, k) => x - S.c[k]); return [d[0] * S.u[0] + d[1] * S.u[1] + d[2] * S.u[2], d[0] * S.v[0] + d[1] * S.v[1] + d[2] * S.v[2], d[0] * S.n[0] + d[1] * S.n[1] + d[2] * S.n[2]]; };
// the furthest any of `points` (flat x, y, z; the front of the head) comes in front of a lens's plane inside its
// outline: under 0 when all of it is behind the lenses
function inFront(G, points) {
  let most = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    if (points[i + 2] < 0) continue;
    for (const S of G.sides) { const [x, y, h] = inLens(S, [points[i], points[i + 1], points[i + 2]]); if (h > most && within(S.poly, x, y)) most = h; }
  }
  return most;
}
// how near the frames come to a skin: the rims and the bridge (within 4 mm of the lenses' planes), and the arms but
// for their last 15 mm, which end at the ears
function clear(G, skin) {
  let rims = Infinity, arms = Infinity, back = Infinity;
  for (const q of G.frame) back = Math.min(back, q[2]);
  for (const q of G.frame) {
    const d = nearest(skin, q, 0.05)?.d;
    if (d == null) continue;
    if (inLens(G.sides[q[0] >= 0 ? 0 : 1], q)[2] > -0.004) rims = Math.min(rims, d); else if (q[2] > back + 0.015) arms = Math.min(arms, d);
  }
  return { rims, arms };
}
const standOff = (v) => 0.003 + 0.012 * (v.fit ?? 1 / 6) + 0.001 + 0.0014 * (v.thickness ?? FIELDS.thickness.default);

test('the vocabulary: glasses are a family of their own, a pin on the head, with lenses or without', () => {
  assert.ok(FAMILY_NAMES.includes('eyewear'));
  assert.deepEqual([FAMILIES.eyewear.label, FAMILIES.eyewear.style, Object.keys(FAMILIES.eyewear.styles)], ['Glasses', 'round', ['round', 'square']]);
  assert.deepEqual([...LENSES], ['none', 'solid']);
  assert.deepEqual([FIELDS.lens.values, FIELDS.lens.default, FIELDS.lens.optional], [LENSES, 'none', true]);
  for (const st of ['round', 'square']) {
    assert.deepEqual(fieldsOf('eyewear', st), ['length', 'flare', 'thickness', 'rise', 'fit', 'lens']);
    // VRMX-W §6: glasses are pinned to the head
    assert.deepEqual(itemTypeOf('eyewear', st), { kind: 'pin', type: 'glasses', slot: 'accessory', bone: 'head' });
    assert.deepEqual([edgesOf('eyewear', st), laceEdgesOf('eyewear', st), borderEdgesOf('eyewear', st), layerOf('eyewear', st)], [['hem'], [], [], null]);
  }
  for (const id of ['glasses', 'squareglasses', 'sunglasses']) assert.deepEqual(checkRecipe(newRecipe(id)), [], id);
  assert.deepEqual(['glasses', 'squareglasses', 'sunglasses'].map((id) => `${PRESETS[id].family}/${PRESETS[id].style}/${PRESETS[id].values.lens ?? 'none'}`), ['eyewear/round/none', 'eyewear/square/none', 'eyewear/square/solid']);
  assert.ok(checkRecipe(newRecipe('glasses', { values: { lens: 'clear' } })).length > 0, 'a see-through lens is not a value');
});

test('glasses sit in front of the eyes: the same on both sides, clear of the face by their stand-off, their arms ending at the ears', { skip: noSpec }, (t) => {
  const F = face(), J = body().joints, notes = [];
  const SWEEP = [{}, { length: 0, flare: 0, rise: 0, thickness: 0, fit: 0 }, { length: 1, flare: 1, rise: 1, thickness: 1, fit: 1 }, { length: 1, flare: 1, rise: 0 }, { length: 0, flare: 0, rise: 1, thickness: 1 }, { length: 0.5, flare: 0.5, fit: 1 }];
  for (const id of ['glasses', 'squareglasses']) for (const values of SWEEP) {
    const G = glasses(id, values), p = G.p, tag = `${id} ${JSON.stringify(values)}`;
    assert.deepEqual([G.g.parts.length, p.name, Object.keys(p.edges)], [1, 'glasses', ['hem']], tag);
    assert.ok(rigid(p, 'head'), `${tag}: follows the head alone`);
    const seen = new Set();
    for (let i = 0; i < p.count; i++) seen.add(`${Math.round(p.position[3 * i] * 1e5)},${Math.round(p.position[3 * i + 1] * 1e5)},${Math.round(p.position[3 * i + 2] * 1e5)}`);
    for (let i = 0; i < p.count; i++) assert.ok(seen.has(`${Math.round(-p.position[3 * i] * 1e5)},${Math.round(p.position[3 * i + 1] * 1e5)},${Math.round(p.position[3 * i + 2] * 1e5)}`), `${tag}: no mirror of vertex ${i}`);
    for (let i = 0; i < p.count; i++) assert.ok(Math.abs(Math.hypot(p.normal[3 * i], p.normal[3 * i + 1], p.normal[3 * i + 2]) - 1) < 1e-3, `${tag}: normal ${i}`);
    // everything of the face behind a lens is behind its plane by the stand-off and the rim's half thickness (as
    // measured straight forward: a lens turned back at its outer side by up to 22° is a little nearer across it)
    const need = standOff(G.values), front = inFront(G, F.points);
    assert.ok(front < -need * 0.92 + 1e-5 && front > -need - 0.008, `${tag}: the face is ${mm(-front)} mm behind the lenses, for ${mm(need)}`);
    // the frames never touch the skin: the rims and the bridge stand off it, the arms pass the head's sides
    const c = clear(G, F.skin);
    assert.ok(c.rims > 0.006 && c.arms > 0.003, `${tag}: rims ${mm(c.rims)} mm, arms ${mm(c.arms)} mm off the skin`);
    // each arm ends at its ear: on the skin there (within 5 mm), about over the head's joint
    let end = null;
    for (const q of G.frame) if (!end || q[2] < end[2]) end = q;
    const touch = nearest(F.skin, end, 0.05).d;
    assert.ok(Math.abs(touch) < 0.005 && end[2] > J.head[2] - 0.02 && end[2] < J.head[2] + 0.005 && Math.abs(end[0]) > 0.08, `${tag}: an arm ends ${mm(touch)} mm off the skin at z ${mm(end[2])}`);
    // the eye is in its lens
    const [ex, ey] = inLens(G.sides[0], F.iris);
    assert.ok(within(G.sides[0].poly, ex, ey), `${tag}: the iris is at ${mm(ex)}, ${mm(ey)} of its lens`);
    if (!Object.keys(values).length) notes.push(`${id}: ${p.count} vertices, lens ${mm(G.sides[0].wide)} x ${mm(G.sides[0].tall)} mm, face ${mm(-front)} mm behind, rims ${mm(c.rims)} and arms ${mm(c.arms)} mm off the skin, iris ${mm(ex)}, ${mm(ey)} mm from its middle`);
  }
  // a lens is 4.8 to 6.5 cm wide on Spec, 0.6 to 1 of that tall; a square one has corners (it fills more of its box)
  const size = (id, values) => glasses(id, values).sides[0];
  const narrow = size('glasses', { length: 0 }), wide = size('glasses', { length: 1 });
  assert.ok(narrow.wide > 0.046 && narrow.wide < 0.05 && wide.wide > 0.063 && wide.wide < 0.067, `${mm(narrow.wide)} to ${mm(wide.wide)} mm`);
  for (const flare of [0, 1]) { const S = size('glasses', { flare }); assert.ok(Math.abs(S.tall / S.wide - (0.6 + 0.4 * flare)) < 0.02, `flare ${flare}: ${(S.tall / S.wide).toFixed(3)}`); }
  const area = (poly) => { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]; return Math.abs(a) / 2; };
  const fill = (id) => { const S = size(id, { length: 0.5, flare: 0.5 }); return area(S.poly) / (S.wide * S.tall); };
  assert.ok(fill('glasses') < 0.8 && fill('squareglasses') > 0.9, `round fills ${fill('glasses').toFixed(2)} of its box, square ${fill('squareglasses').toFixed(2)}`);
  // higher with rise, by 16 mm over its range; further off the face with fit, by 12 mm
  const middle = (values) => glasses('glasses', values).sides[0].c;
  assert.ok(Math.abs(middle({ rise: 1 })[1] - middle({ rise: 0 })[1] - 0.016) < 1e-6);
  const far = middle({ fit: 1 })[2] - middle({ fit: 0 })[2];
  assert.ok(Math.abs(far - 0.012) < 1e-6, `${mm(far)} mm`);
  // without lenses: the frames alone, nothing in the trim colour
  const bare = makeGarment(body(), newRecipe('glasses')).parts[0], full = makeGarment(body(), newRecipe('glasses', { values: { lens: 'solid' } })).parts[0];
  let painted = 0;
  for (let i = 0; i < bare.count; i++) if (bare.trim[i] === 0) painted++;
  assert.deepEqual([painted, full.count - bare.count, !!bare.lens, full.lens], [0, 2 * 3 * 29, false, true]);
  t.diagnostic(notes.join('; '));
});

test('on a changed body glasses follow the head: still in front of the eyes, the head behind the lenses', { skip: noSpec }, (t) => {
  const SHAPES = {
    thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
    tall: { 'body.height': 1, 'body.legLength': 1 }, short: { 'body.height': -1, 'body.legLength': -1 },
    bigHead: { 'body.headSize': 1, 'body.headWidth': 1 }, smallHead: { 'body.headSize': -1, 'body.headWidth': -1 },
  };
  const notes = [];
  for (const [name, edits] of Object.entries(SHAPES)) {
    const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(edits)).body }), joints = {};
    for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
    const on = shapedOutfitBody(body(), { Kof: sk.Kof, joints });
    const K = pinMove(sk, body().skinJoints[body().boneIndexOfHuman.head]);
    const G = glasses('sunglasses', {}, ([x, y, z]) => [K[0] * x + K[4] * y + K[8] * z + K[12], K[1] * x + K[5] * y + K[9] * z + K[13], K[2] * x + K[6] * y + K[10] * z + K[14]]);
    // the head's own points, moved as the body is: none in front of a lens (a wider head is nearer the lenses' outer sides)
    const front = inFront(G, on.headPoints), scale = Math.cbrt(Math.abs(K[0] * K[5] * K[10]));
    assert.ok(front < -0.003 && front > -0.012, `${name}: the head is ${mm(-front)} mm behind the lenses`);
    notes.push(`${name} ${mm(-front)} mm (head x${scale.toFixed(2)})`);
  }
  t.diagnostic(`the head behind the lenses: ${notes.join(', ')}`);
});

const PINNED = 'cc4df7fdeb790312';

test('paint: solid lenses are in the trim colour whatever the trim\'s width, frames alone are one colour; one bake pinned', { skip: noSpec }, (t) => {
  const bake = (r) => { const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts); return needsBake(looks[0]) ? bakePart(g.parts[0], looks[0]) : null; };
  const hash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
  const share = (b, rgb) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (b.rgb[i] === rgb[0] && b.rgb[i + 1] === rgb[1] && b.rgb[i + 2] === rgb[2]) n++; return n / (b.rgb.length / 3); };
  const look = (trimWidth, trim = '#ff0000') => ({ colors: { base: '#0000ff', trim }, trimWidth, pattern: { type: 'none', scale: 1, image: null } });
  // frames alone: no picture, at any trim width
  for (const w of [0, 0.01, 0.05]) assert.equal(bake(newRecipe('glasses', { look: look(w) })), null, `frames, trim ${w}`);
  // with lenses: the lenses red and the frames blue, the same at any trim width
  const shares = [0, 0.01, 0.05].map((w) => { const b = bake(newRecipe('glasses', { values: { lens: 'solid' }, look: look(w) })); return [share(b, [255, 0, 0]), share(b, [0, 0, 255])]; });
  for (const [red, blue] of shares) assert.ok(red > 0.1 && red < 0.4 && blue > 0.5 && Math.abs(red + blue - 1) < 1e-9 && Math.abs(red - shares[0][0]) < 1e-9, `lenses ${red.toFixed(3)}, frames ${blue.toFixed(3)}`);
  // lenses in the frames' own colour need no picture
  assert.equal(bake(newRecipe('glasses', { values: { lens: 'solid' }, look: look(0, '#0000ff') })), null);
  const sun = bake(newRecipe('sunglasses'));
  t.diagnostic(`bake: sunglasses ${hash(sun)} (${sun.width}x${sun.height}); lenses ${shares[0][0].toFixed(3)} of a round pair's picture`);
  assert.deepEqual([OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION], [4, 4]);
  assert.equal(hash(sun), PINNED);
});

test('items: glasses are glasses pinned to the head, worn with ears and a tail (each an accessory), carried by the head on a changed body', { skip: noSpec }, async (t) => {
  const recipes = ['glasses', 'sunglasses', 'catears', 'rabbittail', 'longsleeve', 'skirt'].map((id) => newRecipe(id));
  const made = await outfitItems(spec(), recipes, { meta: META });
  const read = [];
  for (const [i, m] of made.entries()) { assert.deepEqual(await checkItem(m.bytes), [], recipes[i].preset); read.push(await readItem(m.bytes)); }
  for (const k of [0, 1]) assert.deepEqual([read[k].manifest.type, read[k].manifest.slot, read[k].manifest.kind, read[k].manifest.attach.bone], ['glasses', 'accessory', 'pin', 'head']);
  // any number of accessories are worn together: nothing is taken off for another
  const b = createBundle({ avatar: spec() }), ids = [], removed = [];
  for (const m of made) { const { id } = await addItem(b, m.bytes); removed.push(...((await putOn(b, id)).removed || [])); ids.push(id); }
  assert.deepEqual(removed, []);
  assert.deepEqual(closetOf(b).worn.items, ids);
  for (const edits of [null, { 'body.headSize': 1, 'body.headWidth': 1 }, { 'body.physique': 1, 'body.waistSize': 1 }]) {
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    const r = await drawAvatar(b, { spec: spec() });
    assert.deepEqual(ids.slice(0, 4).map((id) => r.methods[id]), ['pin', 'pin', 'pin', 'pin'], JSON.stringify(edits));
  }
  t.diagnostic(`items: ${made.slice(0, 2).map((m, i) => `${recipes[i].preset} ${m.bytes.length}`).join(', ')} bytes`);
});

test('a face reshaped afterwards is not followed: most edits leave the lenses clear, two do not, and a wider stand-off clears those', { skip: noSpec }, (t) => {
  const near = glasses('sunglasses'), far = glasses('sunglasses', { fit: 1 }), notes = [];
  const edited = (sets) => { const r = bakeAvatar(spec(), setEdits(newEdits(), sets)); return faceOf(r.bytes || r.vrm || r); };
  // [edits, the lashes come through the lenses as the preset is]
  const CASES = [
    ['round face', [['face.headShape', 'round']], false], ['square face', [['face.headShape', 'square']], false], ['wider head', [['face.shapes.headWidth', 1]], false],
    ['a larger nose', [['face.shapes.noseSize', 1], ['face.shapes.noseTipZ', 1]], false], ['surprised eyes', [['face.morphs.EYE_Surprised', 1]], false],
    ['a deeper head', [['face.shapes.headDepth', 1]], true], ['the blank egg', [['face.headShape', 'egg']], true],
  ];
  const base = face().points;
  for (const [name, sets, through] of CASES) {
    const F = edited(sets), a = inFront(near, F.points), b = inFront(far, F.points), c = clear(near, F.skin);
    // (the edit was made: the face is not the one it was)
    let moved = 0;
    assert.equal(F.points.length, base.length, name);
    for (let i = 0; i < base.length; i += 3) moved = Math.max(moved, Math.hypot(F.points[i] - base[i], F.points[i + 1] - base[i + 1], F.points[i + 2] - base[i + 2]));
    assert.ok(moved > 0.002, `${name}: the face moved ${mm(moved)} mm`);
    assert.equal(a > 0, through, `${name}: the face is ${mm(-a)} mm behind the lenses`);
    // 15 mm off the face clears every one of them
    assert.ok(b < -0.002, `${name}, far off: ${mm(-b)} mm`);
    // and the frames stay out of the skin, at worst touching it at the temples
    assert.ok(c.rims > 0.002 && c.arms > -0.0005, `${name}: rims ${mm(c.rims)} mm, arms ${mm(c.arms)} mm`);
    notes.push(`${name} ${mm(-a)} (${mm(-b)} far off)`);
  }
  t.diagnostic(`the face behind the lenses, mm: ${notes.join(', ')}`);
});
