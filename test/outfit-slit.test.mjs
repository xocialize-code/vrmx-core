// A skirt's cloth that follows the skin, and a skirt's slit (src/outfit/build.js sweepSkirt).
//
// The lathe's weights hang a swept cloth from the hips. Where the cloth lies close to the legs that lets a raised
// thigh come up through it and a leg stride out of it, so there it takes the weights of the skin nearest it, and in
// front of the legs the hips keep no more of it than a thigh raised level leaves room for. The cloth's places do not
// change: only its weights do, and only with nothing swinging.
//
// A slit is a recipe value of a skirt (`slit`: none, back, left, right, sides; `slitSize`: how far up). Both are
// optional: a recipe without them is the recipe it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Validator } from '@cfworker/json-schema';
import { SLITS, FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, outfitBody, makeGarment, outfitItem, recipeOfItem } from '../src/outfit/index.js';
import { checkItem } from '../src/checker.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { makeSurface, nearest } from '../src/fit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mk = (id, values = {}) => newRecipe(id, { values });
const skirt = (values = {}) => makeGarment(body(), mk('skirt', values)).parts.find((p) => p.name === 'skirt');
const at = (p, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];
const same = (a, b, what) => { for (const k of ['position', 'normal', 'uv', 'joints', 'weights', 'index', 'trim']) assert.deepEqual(a[k], b[k], `${what}: ${k}`); };
const LONG = { length: 0.9, flare: 0 };

// the weight a vertex has on each of: the hips, the left leg's bones, the right leg's, anything else
function shares(p, i) {
  const b = body(), o = { hips: 0, left: 0, right: 0, leftLower: 0, rightLower: 0, other: 0, bones: 0 };
  for (let k = 0; k < 4; k++) {
    const w = p.weights[i * 4 + k]; if (!(w > 0)) continue;
    const h = b.boneHuman[p.joints[i * 4 + k]];
    o.bones++;
    if (h === 'hips') o.hips += w;
    else if (/^left(Upper|Lower)Leg$/.test(h)) { o.left += w; if (h === 'leftLowerLeg') o.leftLower += w; }
    else if (/^right(Upper|Lower)Leg$/.test(h)) { o.right += w; if (h === 'rightLowerLeg') o.rightLower += w; }
    else o.other += w;
  }
  return o;
}

// the open edges of a part (an edge of one triangle, once vertices at one place are made one), as pairs of vertices
function openEdges(p) {
  const key = (i) => `${Math.round(p.position[i * 3] * 1e5)},${Math.round(p.position[i * 3 + 1] * 1e5)},${Math.round(p.position[i * 3 + 2] * 1e5)}`;
  const first = new Map(), id = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) { const k = key(i); if (!first.has(k)) first.set(k, i); id[i] = first.get(k); }
  const uses = new Map();
  for (let t = 0; t < p.index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = id[p.index[t + e]], b = id[p.index[t + (e + 1) % 3]];
    if (a === b) continue;
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  return [...uses].filter(([, n]) => n === 1).map(([k]) => k.split(':').map(Number));
}
// a slit's edges: the open edges that are neither on the hem nor on the waist
function slitEdges(p) {
  let top = -Infinity, hem = Infinity;
  for (let i = 0; i < p.count; i++) { top = Math.max(top, p.position[i * 3 + 1]); hem = Math.min(hem, p.position[i * 3 + 1]); }
  const flat = (a, b) => Math.abs(p.position[a * 3 + 1] - p.position[b * 3 + 1]) < 1e-6 && (Math.abs(p.position[a * 3 + 1] - top) < 1e-6 || Math.abs(p.position[a * 3 + 1] - hem) < 1e-6);
  return { edges: openEdges(p).filter(([a, b]) => !flat(a, b)), top, hem };
}

test('the vocabulary: a slit is a skirt\'s, optional, and a recipe says where it is and how far up it goes', () => {
  assert.deepEqual([...SLITS], ['none', 'back', 'left', 'right', 'sides']);
  assert.equal(FIELDS.slit.optional, true); assert.equal(FIELDS.slit.default, 'none'); assert.deepEqual([...FIELDS.slit.values], [...SLITS]);
  assert.equal(FIELDS.slitSize.optional, true); assert.equal(FIELDS.slitSize.default, 0.5);
  assert.ok(fieldsOf('skirt', 'basic').includes('slit') && fieldsOf('skirt', 'basic').includes('slitSize'));
  // a dress's, a robe's and an apron's swept cloth takes none
  for (const id of ['dress', 'robe', 'apron']) { const r = mk(id); assert.ok(!fieldsOf(r.family, r.style).includes('slit'), id); }
  // a new skirt holds neither value, and is valid; with them it is valid; another place is refused
  const r = mk('skirt');
  assert.ok(!('slit' in r.values) && !('slitSize' in r.values));
  const v = new Validator(JSON.parse(JSON.stringify(RECIPE_SCHEMA)), '2020-12');
  assert.ok(v.validate(JSON.parse(JSON.stringify(r))).valid);
  assert.deepEqual(checkRecipe(mk('skirt', { slit: 'sides', slitSize: 0.8 })), []);
  assert.ok(checkRecipe(mk('skirt', { slit: 'front' })).length > 0, 'a slit in front is not a choice');
  assert.ok(checkRecipe(mk('skirt', { slitSize: 2 })).length > 0);
});

test('no slit: a skirt without the value, with none, or with a slit of no height is the same skirt', { skip: noSpec }, () => {
  const plain = skirt(LONG);
  same(skirt({ ...LONG, slit: 'none' }), plain, 'none');
  same(skirt({ ...LONG, slit: 'back', slitSize: 0 }), plain, 'no height');
  assert.equal(slitEdges(plain).edges.length, 0);
  assert.deepEqual(Object.keys(plain.edges), ['hem', 'waist']);
});

test('a slit is an opening cut up from the hem, where the recipe says, closed at its top and a few centimetres wide at the hem', { skip: noSpec }, () => {
  const plain = skirt(LONG), b = body(), cz = (b.joints.leftUpperLeg[2] + b.joints.rightUpperLeg[2]) / 2;
  const hipY = b.joints.leftUpperLeg[1];
  const surface = makeSurface(plain.position, plain.index, { cell: 0.02 });
  for (const [where, sides] of [['back', [[0, -1]]], ['left', [[1, 0]]], ['right', [[-1, 0]]], ['sides', [[1, 0], [-1, 0]]]]) {
    const p = skirt({ ...LONG, slit: where });
    // the same vertices, with the same picture coordinates, and fewer faces
    assert.equal(p.count, plain.count, where); assert.deepEqual(p.uv, plain.uv, where);
    assert.ok(p.index.length < plain.index.length, where);
    assert.deepEqual(Object.keys(p.edges), ['hem', 'waist', 'side'], where);
    const { edges, top, hem } = slitEdges(p);
    assert.ok(edges.length > 0, where);
    // every edge of it lies where the recipe says, seen from the skirt's axis
    for (const [a] of edges) {
      const [x, , z] = at(p, a), r = Math.hypot(x, z - cz);
      assert.ok(sides.some(([sx, sz]) => (x * sx + (z - cz) * sz) / r > 0.9), `${where}: an edge at ${x.toFixed(3)}, ${(z - cz).toFixed(3)}`);
    }
    // it reaches the hem, and at the default height its top is half way from the hem to 6 cm under the hips' joint
    let high = -Infinity, low = Infinity;
    for (const e of edges) for (const i of e) { high = Math.max(high, p.position[i * 3 + 1]); low = Math.min(low, p.position[i * 3 + 1]); }
    assert.ok(Math.abs(low - hem) < 1e-6, where);
    const ring = (top - hem) / 29;
    assert.ok(Math.abs(high - (hem + (hipY - 0.06 - hem) * 0.5)) <= ring / 2 + 1e-6, `${where}: its top at ${high.toFixed(3)}`);
    // at the hem the opening is 2 to 5 cm wide, for each slit
    const atHem = edges.flat().filter((i) => Math.abs(p.position[i * 3 + 1] - hem) < 1e-6);
    for (const [sx, sz] of sides) {
      const mine = [...new Set(atHem)].map((i) => at(p, i)).filter(([x, , z]) => x * sx + (z - cz) * sz > 0);
      assert.equal(mine.length, 2, `${where}: two edges at the hem`);
      const gap = Math.hypot(mine[0][0] - mine[1][0], mine[0][2] - mine[1][2]);
      assert.ok(gap > 0.02 && gap < 0.05, `${where}: ${(gap * 100).toFixed(1)} cm open at the hem`);
    }
    // the cloth is the plain skirt's surface still (its columns are turned a column and a half round it, so that
    // the seam is no slit's edge): no vertex is more than 2 mm off it but a slit's own edges
    const edge = new Set(edges.flat());
    let off = 0;
    for (let i = 0; i < p.count; i++) { const h = nearest(surface, at(p, i), 0.05); if (!edge.has(i) && !(h && Math.abs(h.d) < 0.002)) off++; }
    assert.equal(off, 0, `${where}: vertices off the plain skirt's surface`);
  }
  // how far up: a taller slit has its top higher, and the tallest ends 6 cm under the hips' joint
  const tops = [0.25, 0.5, 1].map((slitSize) => { const p = skirt({ ...LONG, slit: 'back', slitSize }); return Math.max(...slitEdges(p).edges.flat().map((i) => p.position[i * 3 + 1])); });
  assert.ok(tops[0] < tops[1] && tops[1] < tops[2]);
  const { top, hem } = slitEdges(plain);
  assert.ok(Math.abs(tops[2] - (hipY - 0.06)) <= (top - hem) / 29 / 2 + 1e-6, `the tallest slit's top at ${tops[2].toFixed(3)}`);
});

test('each edge of a slit goes with the cloth on its own side', { skip: noSpec }, () => {
  const p = skirt({ ...LONG, slit: 'back' }), { edges, hem } = slitEdges(p);
  const atHem = [...new Set(edges.flat())].filter((i) => Math.abs(p.position[i * 3 + 1] - hem) < 1e-6);
  const left = atHem.find((i) => p.position[i * 3] > 0), right = atHem.find((i) => p.position[i * 3] < 0);
  assert.ok(left != null && right != null);
  const l = shares(p, left), r = shares(p, right);
  assert.ok(l.left > 0.95 && l.right < 0.02, `the left edge: ${JSON.stringify(l)}`);
  assert.ok(r.right > 0.95 && r.left < 0.02, `the right edge: ${JSON.stringify(r)}`);
});

test('a slit is not taken with pleats, with cloth that swings, or with a frill or a petticoat', { skip: noSpec }, () => {
  // (nor by a dress, whose style does not take the value: a recipe may hold it, and it builds what it built)
  const dress = makeGarment(body(), mk('dress')), slitDress = makeGarment(body(), mk('dress', { slit: 'back' }));
  dress.parts.forEach((p, k) => same(slitDress.parts[k], p, `dress ${p.name}`));
  for (const extra of [{ pleats: 8 }, { swing: 0.5 }, { frill: 0.5 }, { petticoat: 0.5 }]) {
    const a = makeGarment(body(), mk('skirt', { ...LONG, ...extra })), b = makeGarment(body(), mk('skirt', { ...LONG, ...extra, slit: 'sides' }));
    assert.equal(a.parts.length, b.parts.length, JSON.stringify(extra));
    a.parts.forEach((p, k) => same(b.parts[k], p, `${JSON.stringify(extra)} ${p.name}`));
  }
});

test('a slit skirt is an item that checks clean, keeps its recipe, and is built again from it on its wearer', { skip: noSpec }, async () => {
  const recipe = mk('skirt', { ...LONG, slit: 'sides', slitSize: 0.8 });
  const made = await outfitItem(spec(), recipe, { meta: META, body: body() });
  assert.deepEqual(await checkItem(made.bytes), []);
  const doc = await recipeOfItem(made.item ?? made.bytes);
  assert.equal(doc.recipe.values.slit, 'sides'); assert.equal(doc.recipe.values.slitSize, 0.8);
  // Every vertex of every kind of slit is in a face, so the item holds them all (an item drops a vertex no face
  // uses, and an item with fewer vertices than its recipe builds is not built again: it would be worn as made) …
  for (const where of SLITS) {
    const it = await outfitItem(spec(), mk('skirt', { ...LONG, slit: where }), { meta: META, body: body() });
    const { json } = parseGlb(it.item.entries.get('model.glb'));
    assert.deepEqual(json.meshes.flatMap((m) => m.primitives).map((q) => json.accessors[q.attributes.POSITION].count), [skirt({ ...LONG, slit: where }).count], where);
    // … and on a reshaped character it is built from its recipe
    const b = createBundle({ avatar: spec() });
    const { id } = await addItem(b, it.bytes); await putOn(b, id);
    b.docs.edits = setEdits(newEdits(), Object.entries({ 'body.slender': 1, 'body.waistSize': -1 }));
    const drawn = await drawAvatar(b, { spec: spec() });
    assert.deepEqual(drawn.fit.items.map((x) => x.method), ['recipe'], `${where}: ${JSON.stringify(drawn.fit.items)}`);
  }
});

test('cloth that lies close to the legs takes the skin\'s weights; cloth that stands off them keeps the lathe\'s', { skip: noSpec }, () => {
  const b = body(), kneeY = b.joints.leftLowerLeg[1], hipY = b.joints.leftUpperLeg[1], cz = (b.joints.leftUpperLeg[2] + b.joints.rightUpperLeg[2]) / 2;
  const p = skirt(LONG);
  let low = 0, front = 0;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = at(p, i), s = shares(p, i);
    assert.ok(Math.abs(s.hips + s.left + s.right + s.other - 1) < 1e-5 && s.other < 1e-6 && s.bones <= 4, `vertex ${i}: ${JSON.stringify(s)}`);
    // under the knee, off the middle: the lower leg of its own side has it, and the other leg none of it
    if (y < kneeY - 0.08 && Math.abs(x) > 0.04) {
      const mine = x > 0 ? s.leftLower : s.rightLower, other = x > 0 ? s.right : s.left;
      assert.ok(mine > 0.8 && other < 0.02, `vertex ${i} at ${x.toFixed(3)}, ${y.toFixed(3)}: ${JSON.stringify(s)}`);
      low++;
    }
    // in front of a thigh, half way down it: the lathe would leave the hips a quarter and more
    if (Math.abs(y - (hipY + kneeY) / 2) < 0.03 && z > cz + 0.05 && Math.abs(x) > 0.04 && Math.abs(x) < 0.1) { assert.ok(s.hips < 0.15, `vertex ${i}: ${JSON.stringify(s)}`); front++; }
  }
  assert.ok(low > 200 && front > 4, `${low} under the knee, ${front} in front of the thighs`);
  // a wide skirt behind the legs is the lathe's still: the hips keep a quarter of every vertex there
  const wide = skirt({ length: 0.9, flare: 1 });
  let back = 0;
  for (let i = 0; i < wide.count; i++) { const [x, , z] = at(wide, i); if (z < cz - 0.1 && Math.abs(x) > 0.05) { assert.ok(shares(wide, i).hips > 0.249, `vertex ${i}`); back++; } }
  assert.ok(back > 100);
  // and it is the same cloth each time it is built
  same(skirt(LONG), p, 'built again');
});

test('seated and in a stride, a straight skirt goes with the legs: its cloth is not left inside them', { skip: noSpec }, () => {
  const b = body(), J = b.joints;
  const rotX = (c, deg) => { const t = deg * Math.PI / 180, s = Math.sin(t), k = Math.cos(t); return (q) => { const y = q[1] - c[1], z = q[2] - c[2]; return [q[0], c[1] + y * k - z * s, c[2] + y * s + z * k]; }; };
  // each leg turned at the hip and at the knee (degrees about the body's side-to-side axis; negative lifts forward)
  const poseOf = (hipL, kneeL, hipR, kneeR) => {
    const m = {};
    for (const [side, hip, knee] of [['left', hipL, kneeL], ['right', hipR, kneeR]]) {
      const A = rotX(J[`${side}UpperLeg`], hip), B = rotX(J[`${side}LowerLeg`], knee), AB = (q) => A(B(q));
      m[`${side}UpperLeg`] = A;
      for (const bone of ['LowerLeg', 'Foot', 'Toes']) m[`${side}${bone}`] = AB;
    }
    return (q, skin) => { const o = [0, 0, 0]; for (const [j, w] of skin) { const f = m[b.boneHuman[j]], r = f ? f(q) : q; o[0] += r[0] * w; o[1] += r[1] * w; o[2] += r[2] * w; } return o; };
  };
  // the cloth's vertices more than 4 mm inside the posed body
  const inside = (pose, values) => {
    const p = skirt(values), pos = new Float32Array(b.pos.length);
    for (let i = 0; i < b.count; i++) pos.set(pose([b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]], b.skin[i]), i * 3);
    const surface = makeSurface(pos, b.index, { cell: 0.02 });
    let n = 0;
    for (let i = 0; i < p.count; i++) {
      const skin = []; for (let k = 0; k < 4; k++) if (p.weights[i * 4 + k] > 0) skin.push([p.joints[i * 4 + k], p.weights[i * 4 + k]]);
      const h = nearest(surface, pose(at(p, i), skin), 0.1);
      if (h && h.d < -0.004) n++;
    }
    return n;
  };
  const seated = poseOf(-70, 70, -70, 70), stride = poseOf(-30, 5, 20, 45);
  // (with the lathe's weights alone: 15 and 17 vertices in the stride, 65 seated)
  assert.equal(inside(stride, LONG), 0, 'a long straight skirt in a stride');
  assert.equal(inside(stride, { length: 0.6, flare: 0.2 }), 0, 'a narrow skirt to the calf in a stride');
  const sat = inside(seated, LONG);
  assert.ok(sat <= 20, `a long straight skirt seated: ${sat} vertices`);
});

test('a frill and a petticoat go with the hem they hang from: in a stride their top stays on the hem\'s line', { skip: noSpec }, () => {
  const b = body(), J = b.joints;
  const rotX = (c, deg) => { const t = deg * Math.PI / 180, s = Math.sin(t), k = Math.cos(t); return (q) => { const y = q[1] - c[1], z = q[2] - c[2]; return [q[0], c[1] + y * k - z * s, c[2] + y * s + z * k]; }; };
  const m = {};
  for (const [side, hip, knee] of [['left', -30, 5], ['right', 20, 45]]) {
    const A = rotX(J[`${side}UpperLeg`], hip), B = rotX(J[`${side}LowerLeg`], knee), AB = (q) => A(B(q));
    m[`${side}UpperLeg`] = A;
    for (const bone of ['LowerLeg', 'Foot', 'Toes']) m[`${side}${bone}`] = AB;
  }
  const posed = (p, i, pose) => {
    const o = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = p.weights[i * 4 + k]; if (!(w > 0)) continue;
      const f = pose && m[b.boneHuman[p.joints[i * 4 + k]]], r = f ? f(at(p, i)) : at(p, i);
      o[0] += r[0] * w; o[1] += r[1] * w; o[2] += r[2] * w;
    }
    return o;
  };
  const toLine = (q, a, c) => { const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], aq = [q[0] - a[0], q[1] - a[1], q[2] - a[2]], l = ac[0] ** 2 + ac[1] ** 2 + ac[2] ** 2, t = l ? Math.max(0, Math.min(1, (aq[0] * ac[0] + aq[1] * ac[1] + aq[2] * ac[2]) / l)) : 0; return Math.hypot(aq[0] - ac[0] * t, aq[1] - ac[1] * t, aq[2] - ac[2] * t); };
  // how many of a hung part's vertices at the hem are more than 2 mm farther from the hem's line posed than at rest
  const away = (values, name) => {
    const g = makeGarment(body(), mk('skirt', values)), sk = g.parts.find((p) => p.name === 'skirt'), hung = g.parts.find((p) => p.name === name);
    const cols = 65, hemAt = sk.count - cols;
    const far = (pose) => {
      const hem = []; for (let a = 0; a < cols; a++) hem.push(posed(sk, hemAt + a, pose));
      return Array.from({ length: hung.count }, (_, i) => { const q = posed(hung, i, pose); let d = 1; for (let a = 0; a + 1 < cols; a++) d = Math.min(d, toLine(q, hem[a], hem[a + 1])); return d; });
    };
    const rest = far(false), stride = far(true);
    let n = 0, top = 0;
    for (let i = 0; i < hung.count; i++) if (rest[i] < 0.004) { top++; if (stride[i] - rest[i] > 0.002) n++; }
    assert.ok(top > 100, `${name}: ${top} vertices at the hem`);
    return n;
  };
  // (taking the nearest of the hem's columns, not a share of the two it is between: 120 of 482 and 36 of 241 on the
  // first, 24 of 266 and 24 of 266 on the second)
  assert.equal(away({ frill: 0.5, petticoat: 0.5 }, 'frill'), 0, 'a frill on a flared skirt');
  assert.equal(away({ frill: 0.5, petticoat: 0.5 }, 'petticoat'), 0, 'a petticoat on a flared skirt');
  assert.equal(away({ ...LONG, frill: 0.5, petticoat: 0.5 }, 'frill'), 0, 'a frill on a long straight skirt');
  assert.equal(away({ ...LONG, frill: 0.5, petticoat: 0.5 }, 'petticoat'), 0, 'a petticoat on a long straight skirt');
});
