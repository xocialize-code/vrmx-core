// Pieces pinned to one bone (src/outfit/pins.js): ears on the head and a tail on the hips, our own shapes, each
// rigid and written under its bone.
//
// Needs spec.vrm (as ./outfit.test.mjs does).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FAMILIES, FAMILY_NAMES, PRESETS, fieldsOf, edgesOf, laceEdgesOf, borderEdgesOf, itemTypeOf, layerOf,
  newRecipe, checkRecipe, outfitBody, outfitLandmarks, makeGarment, buildOutfit, wornOver,
  needsBake, partLooks, bakePart, encodePng, outfitItems, OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { addItem, putOn, closetOf, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { makeSurface, nearest, shapedSkinning, pinMove } from '../src/fit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { parseGlb } from '../src/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY, SKIN;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const skin = () => (SKIN ??= makeSurface(body().pos, body().index, { cell: 0.02 }));
const mm = (x) => +(x * 1000).toFixed(1);
const at = (p, i) => [p.position[3 * i], p.position[3 * i + 1], p.position[3 * i + 2]];
const box = (P) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  return { lo, hi };
};
// how far a point is outside the skin (under 0: inside it)
const off = (p) => nearest(skin(), p, 0.5)?.d ?? Infinity;
// every vertex follows one bone alone
const rigid = (part, bone) => { const j = body().boneIndexOfHuman[bone]; for (let i = 0; i < part.count; i++) if (part.joints[4 * i] !== j || Math.abs(part.weights[4 * i] - 1) > 1e-6) return false; return true; };

test('the vocabulary: ears are headwear, a tail a family of its own; each a pin, with no edge for lace or a border', () => {
  assert.deepEqual(Object.keys(FAMILIES.headwear.styles), ['beanie', 'witchHat', 'headband', 'catEars', 'rabbitEars']);
  assert.ok(FAMILY_NAMES.includes('tail'));
  assert.deepEqual([FAMILIES.tail.label, FAMILIES.tail.style, Object.keys(FAMILIES.tail.styles)], ['Tail', 'cat', ['cat', 'fox', 'puff']]);
  for (const st of ['catEars', 'rabbitEars']) {
    assert.deepEqual(fieldsOf('headwear', st), ['length', 'flare', 'thickness']);
    assert.deepEqual(itemTypeOf('headwear', st), { kind: 'pin', type: 'hat', slot: 'accessory', bone: 'head' });
    assert.deepEqual([edgesOf('headwear', st), laceEdgesOf('headwear', st), borderEdgesOf('headwear', st), layerOf('headwear', st)], [['hem'], [], [], null]);
  }
  for (const st of ['cat', 'fox', 'puff']) {
    assert.deepEqual(fieldsOf('tail', st), st === 'puff' ? ['length', 'flare', 'rise'] : ['length', 'flare', 'rise', 'sway', 'swing']);
    // VRMX-W §6: a tail is pinned to the hips (one that swings is worn instead: outfit-swing.test.mjs)
    assert.deepEqual(itemTypeOf('tail', st), { kind: 'pin', type: 'tail', slot: 'accessory', bone: 'hips' });
    // over everything that has a layer: it comes out through the cloth on the hips
    assert.deepEqual([edgesOf('tail', st), laceEdgesOf('tail', st), borderEdgesOf('tail', st), layerOf('tail', st)], [['hem'], [], [], 9]);
  }
  for (const id of ['catears', 'rabbitears', 'cattail', 'foxtail', 'rabbittail']) assert.deepEqual(checkRecipe(newRecipe(id)), [], id);
  assert.deepEqual(['catears', 'rabbitears', 'cattail', 'foxtail', 'rabbittail'].map((id) => `${PRESETS[id].family}/${PRESETS[id].style}`), ['headwear/catEars', 'headwear/rabbitEars', 'tail/cat', 'tail/fox', 'tail/puff']);
});

test('ears stand on the head, one to each side, their feet under its surface and their tips well clear of it', { skip: noSpec }, (t) => {
  const notes = [];
  for (const [id, tallest] of [['catears', [0.055, 0.1]], ['rabbitears', [0.1, 0.2]]]) for (const length of [0, 0.5, 1]) for (const flare of [0, 1]) {
    const g = makeGarment(body(), newRecipe(id, { values: { length, flare } })), p = g.parts[0], tag = `${id} ${length} ${flare}`;
    assert.deepEqual([g.parts.length, p.name, Object.keys(p.edges)], [1, 'hat', ['hem']], tag);
    assert.ok(rigid(p, 'head'), `${tag}: follows the head alone`);
    // the same on both sides: every vertex has its mirror
    const seen = new Set();
    for (let i = 0; i < p.count; i++) seen.add(`${Math.round(p.position[3 * i] * 1e5)},${Math.round(p.position[3 * i + 1] * 1e5)},${Math.round(p.position[3 * i + 2] * 1e5)}`);
    for (let i = 0; i < p.count; i++) assert.ok(seen.has(`${Math.round(-p.position[3 * i] * 1e5)},${Math.round(p.position[3 * i + 1] * 1e5)},${Math.round(p.position[3 * i + 2] * 1e5)}`), `${tag}: no mirror of vertex ${i}`);
    // each ear's foot is under the head's surface (it stands in the hair, when there is hair), by 8 to 25 mm; its
    // tip is as far from the head as it is tall, less what it leans: clear of hair standing 22 mm off the crown
    let deepest = Infinity, furthest = -Infinity;
    for (let i = 0; i < p.count; i++) { const d = off(at(p, i)); deepest = Math.min(deepest, d); furthest = Math.max(furthest, d); }
    const tall = tallest[0] + (tallest[1] - tallest[0]) * length;
    assert.ok(deepest < -0.008 && deepest > -0.025, `${tag}: foot ${mm(deepest)} mm`);
    assert.ok(furthest > tall * 0.8 && furthest < tall * 1.05 && furthest > 0.04, `${tag}: tip ${mm(furthest)} mm off the head for ${mm(tall)}`);
    // its inside, in the trim colour: a third of its vertices, each a hair in front of the ear's front
    let inside = 0;
    for (let i = 0; i < p.count; i++) if (p.trim[i] === 0) inside++;
    assert.equal(inside * 3, p.count, tag);
    if (length === 0.5 && flare === 0) notes.push(`${id}: ${p.count} vertices, tips ${mm(furthest)} mm off the head`);
  }
  // further apart with more flare
  const span = (id, flare) => { const b = box(makeGarment(body(), newRecipe(id, { values: { flare } })).parts[0].position); return b.hi[0] - b.lo[0]; };
  for (const id of ['catears', 'rabbitears']) assert.ok(span(id, 1) > span(id, 0) + 0.03, id);
  t.diagnostic(notes.join('; '));
});

test('a tail goes on from where the spine ends: from inside the back at the top of the seat, along the body\'s middle, hanging or lifted', { skip: noSpec }, (t) => {
  const J = body().joints, L = outfitLandmarks(J), notes = [];
  // its middle line: the middles of its rings
  const line = (p, around) => { const pts = []; for (let i = 0; i + around < p.count + 1; i += around + 1) { const c = [0, 0, 0]; for (let k = 0; k < around; k++) for (let q = 0; q < 3; q++) c[q] += p.position[3 * (i + k) + q] / around; pts.push(c); } return pts; };
  const long = (pts) => pts.slice(1).reduce((s, c, k) => s + Math.hypot(c[0] - pts[k][0], c[1] - pts[k][1], c[2] - pts[k][2]), 0);
  for (const [id, around, lengths] of [['cattail', 8, [0.3, 0.7]], ['foxtail', 10, [0.25, 0.5]]]) for (const rise of [0, 0.5, 1]) for (const length of [0, 1]) {
    const g = makeGarment(body(), newRecipe(id, { values: { rise, length, sway: 0, swing: 0 } })), p = g.parts[0], tag = `${id} rise ${rise} length ${length}`;
    assert.deepEqual([g.parts.length, p.name], [1, 'tail'], tag);
    assert.ok(rigid(p, 'hips'), `${tag}: follows the hips alone`);
    const pts = line(p, around), want = lengths[0] + (lengths[1] - lengths[0]) * length;
    // (a fox's tip is a second tube from the ring the first ends on: that ring is counted twice, at no length)
    assert.ok(Math.abs(long(pts) - want) < 0.01, `${tag}: ${mm(long(pts))} mm long for ${mm(want)}`);
    // from 2 cm inside the back where the spine ends, in the body's middle plane: above the hips' joint and the
    // seat's fullest place, below the spine's first joint; well above the middle of the seat
    assert.ok(Math.abs(pts[0][0]) < 1e-6 && off(pts[0]) < -0.012, `${tag}: starts ${mm(off(pts[0]))} mm`);
    assert.ok(pts[0][1] > J.hips[1] + 0.03 && pts[0][1] < J.spine[1] && pts[0][1] > L.highHipY, `${tag}: starts at ${mm(pts[0][1])}`);
    for (const c of pts) assert.ok(Math.abs(c[0]) < 1e-6, tag);
    // out of the body by a quarter of its length, and never back into it: a hanging one goes round the seat
    let inside = 0;
    const quarter = Math.ceil(pts.length / 4) * (around + 1);
    for (let i = quarter; i < p.count; i++) if (off(at(p, i)) < 0) inside++;
    assert.equal(inside, 0, `${tag}: ${inside} vertices in the body`);
    // hanging it ends below where it starts (a thick one goes round the seat first), lifted above
    const end = pts.at(-1)[1] - pts[0][1];
    if (rise === 0) assert.ok(end < -want * 0.4, `${tag}: ends ${mm(end)}`);
    if (rise === 1) assert.ok(end > 0.1, `${tag}: ends ${mm(end)}`);
    if (length === 0) notes.push(`${id} rise ${rise}: ends ${mm(end)} mm ${end < 0 ? 'below' : 'above'} its start`);
  }
  // swayed, it drifts to that side in a slow S and comes back to its own way: as long as it was, its root where it
  // was, its end aside by a tenth of its length or more at half sway; the other way is its mirror
  for (const [id, around] of [['cattail', 8], ['foxtail', 10]]) {
    const of = (sway) => line(makeGarment(body(), newRecipe(id, { values: { rise: 0.1, length: 0.6, sway } })).parts[0], around);
    const mid = of(0), left = of(0.5), right = of(-0.5), full = of(1);
    assert.ok(Math.abs(long(left) - long(mid)) < 1e-4 && Math.abs(left[0][0]) < 1e-6, id);
    assert.ok(left.at(-1)[0] > long(mid) * 0.1 && full.at(-1)[0] > left.at(-1)[0] * 1.6 && full.at(-1)[0] < long(mid) * 0.45, `${id}: ends ${mm(left.at(-1)[0])} and ${mm(full.at(-1)[0])} mm aside`);
    for (const [k, c] of left.entries()) assert.ok(Math.abs(c[0] + right[k][0]) < 1e-5 && Math.abs(c[1] - right[k][1]) < 1e-5, `${id}: ring ${k}`);
    // its sideways way is greatest half way along and gone at its end
    const dx = (pts, k) => pts[k][0] - pts[k - 1][0], n = left.length - 1;
    assert.ok(dx(left, Math.round(n / 2)) > dx(left, 1) * 3 && dx(left, Math.round(n / 2)) > dx(left, n) * 3, id);
    notes.push(`${id} sway 0.5: ends ${mm(left.at(-1)[0])} mm aside`);
  }
  // a fox's tip, a quarter of it, is in the trim colour; a cat's has none
  const fox = makeGarment(body(), newRecipe('foxtail')).parts[0], cat = makeGarment(body(), newRecipe('cattail')).parts[0];
  let tip = 0, before = 0;
  for (let i = 0; i < fox.count; i++) if (fox.trim[i] === 0) tip++;
  for (let i = 0; i < fox.count - tip; i++) if (fox.trim[i] === 0) before++;
  assert.ok(tip > 40 && tip < fox.count / 2 && before === 0, `tip ${tip} of ${fox.count}`);
  assert.ok(cat.trim.every((x) => x === 1));
  // a puff is a ball on the back at the top of the seat, half in it at most
  for (const size of [0, 1]) {
    const p = makeGarment(body(), newRecipe('rabbittail', { values: { length: size, flare: size } })).parts[0], b = box(p.position), across = b.hi[0] - b.lo[0];
    assert.ok(rigid(p, 'hips') && Math.abs(across - (0.07 + 0.06 * size)) < 0.004 && Math.abs(b.hi[1] - b.lo[1] - across) < 0.012, `puff ${mm(across)} mm across`);
    let inside = 0;
    for (let i = 0; i < p.count; i++) if (off(at(p, i)) < 0) inside++;
    assert.ok(inside > 0 && inside < p.count / 2, `puff: ${inside} of ${p.count} inside`);
  }
  t.diagnostic(notes.join('; '));
});

test('on a changed body each follows its bone: ears stay rooted in the head, a tail in the back and clear of the body', { skip: noSpec }, (t) => {
  const SHAPES = {
    thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
    tall: { 'body.height': 1, 'body.legLength': 1 }, short: { 'body.height': -1, 'body.legLength': -1 },
    bigHead: { 'body.headSize': 1, 'body.headWidth': 1 }, smallHead: { 'body.headSize': -1, 'body.headWidth': -1 },
  };
  const parts = Object.fromEntries(['catears', 'rabbitears', 'cattail', 'foxtail', 'rabbittail'].map((id) => [id, makeGarment(body(), newRecipe(id)).parts[0]]));
  const notes = [];
  for (const [name, edits] of Object.entries(SHAPES)) {
    const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(edits)).body }), joints = {};
    for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
    const on = shapedOutfitBody(body(), { Kof: sk.Kof, joints }), S = makeSurface(on.pos, on.index, { cell: 0.02 });
    for (const [id, part] of Object.entries(parts)) {
      // as worn: every vertex by its one bone's own move (its size with it, not the skin's widths round it)
      const K = pinMove(sk, body().skinJoints[part.joints[0]]);
      let deepest = Infinity, late = 0;
      for (let i = 0; i < part.count; i++) {
        const [x, y, z] = at(part, i), d = nearest(S, [K[0] * x + K[4] * y + K[8] * z + K[12], K[1] * x + K[5] * y + K[9] * z + K[13], K[2] * x + K[6] * y + K[10] * z + K[14]], 0.5)?.d ?? Infinity;
        deepest = Math.min(deepest, d);
        if (d < 0 && i > part.count * 0.3) late++;
      }
      // rooted: its foot 8 mm or more under the skin; a long tail never in the body past its first third
      assert.ok(deepest < -0.008 && deepest > -0.04, `${name} ${id}: deepest ${mm(deepest)} mm`);
      if (id === 'cattail' || id === 'foxtail') assert.equal(late, 0, `${name} ${id}: ${late} vertices in the body`);
      if (id === 'catears' || id === 'foxtail') notes.push(`${name} ${id} ${mm(deepest)}`);
    }
  }
  // a tail built over a skirt, carried by the hips, against that skirt built again on the changed body (as the
  // skirt is worn there, FITTING.md §5.8): still outside it, so a tail needs no building again
  const behind = [];
  for (const [id, values] of [['cattail', {}], ['foxtail', { rise: 0, flare: 1 }]]) {
    const rs = [newRecipe('longsleeve'), newRecipe('skirt'), newRecipe(id, { values })], tail = buildOutfit(body(), rs).at(-1).parts[0];
    for (const name of ['thin', 'heavy', 'tall', 'short']) {
      const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(SHAPES[name])).body }), joints = {};
      for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
      const built = buildOutfit(body(), rs.slice(0, 2), { on: shapedOutfitBody(body(), { Kof: sk.Kof, joints }) });
      const S = built.flatMap((g) => g.parts.map((p) => makeSurface(p.position, p.index, { cell: 0.02 }))), K = pinMove(sk, body().skinJoints[tail.joints[0]]);
      let n = 0;
      for (let i = Math.floor(tail.count * 0.3); i < tail.count; i++) {
        const [x, y, z] = at(tail, i), q = [K[0] * x + K[4] * y + K[8] * z + K[12], K[1] * x + K[5] * y + K[9] * z + K[13], K[2] * x + K[6] * y + K[10] * z + K[14]];
        if (S.some((s) => { const h = nearest(s, q, 0.06); return h && h.d < -0.0005; })) n++;
      }
      assert.equal(n, 0, `${name} ${id}: ${n} vertices behind the skirt`);
      behind.push(n);
    }
  }
  t.diagnostic(`deepest, mm: ${notes.join(', ')}; over a skirt on four bodies, behind the cloth: ${behind.join(' ')}`);
});

test('over clothes a tail comes out through the cloth on the hips and lies outside it; a puff sits on the cloth', { skip: noSpec }, (t) => {
  const notes = [];
  // worn over everything with a layer, whatever its place in the list; nothing is worn over it
  const list = ['cattail', 'longsleeve', 'skirt', 'jacket', 'catears', 'shoes'].map((id) => newRecipe(id));
  assert.deepEqual(wornOver(list)[0], [1, 2, 3]);
  for (const k of [1, 2, 3, 4, 5]) assert.ok(!wornOver(list)[k].includes(0), `garment ${k}`);
  for (const under of [['skirt'], ['longsleeve', 'skirt'], ['dress'], ['longsleeve', 'skirt', 'robe'], ['dress', 'apron']]) {
    const cloth = (built) => built.slice(0, -1).flatMap((g) => g.parts.map((p) => makeSurface(p.position, p.index, { cell: 0.02 })));
    const behind = (part, S, from = 0.3) => { let n = 0; for (let i = Math.floor(part.count * from); i < part.count; i++) { const q = at(part, i); if (S.some((s) => { const h = nearest(s, q, 0.04); return h && h.d < -0.0005; })) n++; } return n; };
    for (const [id, values] of [['cattail', {}], ['cattail', { rise: 0.6, sway: -0.6 }], ['foxtail', {}], ['foxtail', { rise: 0, length: 1, flare: 1 }]]) {
      const rs = [...under.map((u) => newRecipe(u)), newRecipe(id, { values })], built = buildOutfit(body(), rs), part = built.at(-1).parts[0], alone = makeGarment(body(), rs.at(-1)).parts[0];
      const tag = `${under.join('+')} + ${id} ${JSON.stringify(values)}`;
      // the same mesh as alone with the same picture, from the same root; no vertex past its first third behind
      // the cloth, where alone some are
      assert.deepEqual([part.count, Array.from(part.index)], [alone.count, Array.from(alone.index)], tag);
      for (let i = 0; i < part.uv.length; i++) assert.ok(Math.abs(part.uv[i] - alone.uv[i]) < 1e-6, `${tag}: uv ${i}`);
      const around = id === 'cattail' ? 8 : 10, root = (q) => [0, 1, 2].map((c) => { let m = 0; for (let i = 0; i < around; i++) m += q.position[3 * i + c] / around; return m; });
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(root(part)[c] - root(alone)[c]) < 1e-5, `${tag}: root`);
      assert.equal(behind(part, cloth(built)), 0, tag);
      assert.deepEqual(built.at(-1).cleared, { moved: 0, most: 0 }, tag);
      if (id === 'cattail' && !values.rise) { const was = behind(alone, cloth(built)); assert.ok(was > 20, `${tag}: alone ${was} behind`); notes.push(`${under.join('+')}: alone ${was} of ${alone.count} behind the cloth, over it 0`); }
    }
    // a puff: its middle outside the cloth, on it
    const rs = [...under.map((u) => newRecipe(u)), newRecipe('rabbittail')], built = buildOutfit(body(), rs), part = built.at(-1).parts[0], b = box(part.position);
    const mid = [0, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2], S = cloth(built);
    const d = Math.min(...S.map((s) => nearest(s, mid, 0.1)?.d ?? Infinity));
    assert.ok(d > 0.005 && d < 0.06, `${under.join('+')} + puff: its middle ${mm(d)} mm outside the cloth`);
  }
  t.diagnostic(notes.join('; '));
});

const PINNED = ['9150cdea9a0c358c', '5efddb6559eace01'];

test('paint: an ear\'s inside and a fox tail\'s tip are in the trim colour when a trim width is asked; one bake of each pinned', { skip: noSpec }, (t) => {
  const bake = (r) => { const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts); return needsBake(looks[0]) ? bakePart(g.parts[0], looks[0]) : null; };
  const hash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
  const share = (b, rgb) => { let n = 0; for (let i = 0; i < b.rgb.length; i += 3) if (b.rgb[i] === rgb[0] && b.rgb[i + 1] === rgb[1] && b.rgb[i + 2] === rgb[2]) n++; return n / (b.rgb.length / 3); };
  const look = (trimWidth) => ({ colors: { base: '#0000ff', trim: '#ff0000' }, trimWidth, pattern: { type: 'none', scale: 1, image: null } });
  // with no trim width: one colour, no picture (a cat's tail as the preset is)
  for (const id of ['catears', 'foxtail']) assert.equal(bake(newRecipe(id, { look: look(0) })), null, id);
  assert.equal(bake(newRecipe('cattail')), null);
  for (const [id, lo, hi] of [['catears', 0.08, 0.4], ['rabbitears', 0.08, 0.4], ['foxtail', 0.05, 0.4]]) {
    const b = bake(newRecipe(id, { look: look(0.01) })), red = share(b, [255, 0, 0]), blue = share(b, [0, 0, 255]);
    assert.ok(red > lo && red < hi && blue > 0.3, `${id}: trim ${red.toFixed(3)}, base ${blue.toFixed(3)}`);
    // the painted place does not grow with the trim's width: it is a part of the shape, not a line along an edge
    const wide = share(bake(newRecipe(id, { look: look(0.05) })), [255, 0, 0]);
    assert.ok(Math.abs(wide - red) < 0.02, `${id}: ${red.toFixed(3)} and ${wide.toFixed(3)}`);
  }
  const ears = bake(newRecipe('catears')), tail = bake(newRecipe('foxtail'));
  t.diagnostic(`bakes: cat ears ${hash(ears)} (${ears.width}x${ears.height}), fox tail ${hash(tail)} (${tail.width}x${tail.height})`);
  assert.deepEqual([OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION], [4, 4]);
  assert.deepEqual([hash(ears), hash(tail)], PINNED);
});

test('items: ears are a hat pinned to the head, a tail a tail pinned to the hips; worn with a hat, and on a changed body', { skip: noSpec }, async (t) => {
  const recipes = ['catears', 'foxtail', 'headband', 'longsleeve', 'skirt'].map((id) => newRecipe(id, id === 'foxtail' ? { values: { swing: 0 } } : {}));
  const made = await outfitItems(spec(), recipes, { meta: META });
  const read = [];
  for (const [i, m] of made.entries()) { assert.deepEqual(await checkItem(m.bytes), [], recipes[i].preset); read.push(await readItem(m.bytes)); }
  assert.deepEqual([read[0].manifest.type, read[0].manifest.slot, read[0].manifest.kind, read[0].manifest.attach.bone], ['hat', 'accessory', 'pin', 'head']);
  assert.deepEqual([read[1].manifest.type, read[1].manifest.slot, read[1].manifest.kind, read[1].manifest.attach.bone], ['tail', 'accessory', 'pin', 'hips']);
  const b = createBundle({ avatar: spec() }), ids = [], removed = [];
  for (const m of made) { const { id } = await addItem(b, m.bytes); removed.push(...((await putOn(b, id)).removed || [])); ids.push(id); }
  assert.deepEqual(removed, []);
  assert.deepEqual(closetOf(b).worn.items, ids);
  for (const edits of [null, { 'body.height': 1, 'body.legLength': 1 }, { 'body.physique': 1, 'body.waistSize': 1 }]) {
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    const r = await drawAvatar(b, { spec: spec() });
    assert.deepEqual(ids.map((id) => r.methods[id]), ['pin', 'pin', 'pin', edits ? 'recipe' : r.methods[ids[3]], edits ? 'recipe' : r.methods[ids[4]]], JSON.stringify(edits));
  }
  t.diagnostic(`items: ${made.map((m, i) => `${recipes[i].preset} ${m.bytes.length}`).join(', ')} bytes`);
});
