// A hood (src/outfit/build.js hoodOf): a part of its own sewn to a top's neckline and worn down, its rim standing
// round the neck and the rest in a pouch on the back. One sheet in a grid whose size, UVs and sizes go by the recipe's
// values alone, so it has the same vertices on every body. The two values are optional: a recipe without them is the
// recipe it was, and builds what it built.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Validator } from '@cfworker/json-schema';
import {
  HOODS, HOOD_LIP, FIELDS, fieldsOf, RECIPE_SCHEMA, newRecipe, checkRecipe, toLegacy,
  outfitBody, makeGarment, buildValues, buildOutfit, needsBake, partLook, partLooks, bakePart, encodePng,
  outfitItem, outfitItems, recipeOfItem, rebuildFromDocument, bakesAny, OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, wornPieces, mergeWorn } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { fitWorn, shapedSkinning, specContextFor, specModelFor, makeSurface, nearest } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mk = (id, values = {}, look = undefined) => newRecipe(id, { values, look });
const hooded = (id, values = {}, look = undefined) => mk(id, { hood: 'down', ...values }, look);
const codes = (list) => list.map((f) => f.code).sort();
const part = (g, name) => g.parts.find((p) => p.name === name);
const mm = (x) => `${(x * 1000).toFixed(1)} mm`;
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb)).digest('hex').slice(0, 16);
const at = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];

// a hood's grid: 49 columns round the neck from the wearer's right to the left, the 25th at the middle of the back;
// 18 rows from the seam, the 6th the top of the rim
const ROW = 49, ROWS = 18, MID = 24, LIP = 5;
// How a hood lies: how far its seam row is from the cloth; of its outside rows, the nearest to the cloth and how many
// are under it; the nearest to the skin of every row but the seam's and how many are in it; how far the rim stands up
// and back from the seam at the middle of the back; how far down the back it hangs
function lying(g, on = body(), P = part(g, 'hood').position, clothAt = g.parts[0].position) {
  const shell = g.parts[0], hood = part(g, 'hood');
  const cloth = makeSurface(clothAt, shell.index, { cell: 0.03 }), skin = makeSurface(on.pos, on.index, { cell: 0.02 });
  let seam = 0, least = Infinity, under = 0, inSkin = 0, skinLeast = Infinity, low = Infinity;
  for (let j = 0; j < ROW; j++) { const h = nearest(cloth, at(P, j), 0.1); seam = Math.max(seam, h ? Math.abs(h.d) : 0.1); }
  for (let i = (LIP + 3) * ROW; i < hood.count; i++) {
    const p = at(P, i), h = nearest(cloth, p, 0.06);
    if (!h) continue;
    // straight off the cloth, not past one of its edges
    const d = [p[0] - h.q[0], p[1] - h.q[1], p[2] - h.q[2]];
    if (Math.abs(d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2]) <= 0.8 * Math.hypot(...d)) continue;
    least = Math.min(least, h.d);
    if (h.d < 0) under++;
  }
  for (let i = ROW; i < hood.count; i++) {
    const p = at(P, i), h = nearest(skin, p, 0.05);
    low = Math.min(low, p[1]);
    if (!h) continue;
    skinLeast = Math.min(skinLeast, h.d);
    if (h.d < 0) inSkin++;
  }
  const rim = at(P, LIP * ROW + MID), s0 = at(P, MID);
  return { seam, least, under, inSkin, skinLeast, up: rim[1] - s0[1], back: s0[2] - rim[2], depth: s0[1] - low };
}
const shaped = (e) => {
  const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
};

test('the vocabulary: a hood worn down, the styles that take one, and that it is optional', () => {
  assert.deepEqual([...HOODS], ['none', 'down']);
  assert.deepEqual([FIELDS.hood.type, FIELDS.hood.values, FIELDS.hood.default, FIELDS.hood.optional], ['enum', HOODS, 'none', true]);
  assert.deepEqual([FIELDS.hoodSize.type, FIELDS.hoodSize.min, FIELDS.hoodSize.max, FIELDS.hoodSize.default, FIELDS.hoodSize.optional], ['number', 0, 1, 0.5, true]);
  const takes = (k) => ['top/regular', 'top/straps', 'top/loose', 'outer/jacket', 'outer/robe', 'dress/basic', 'apron/basic', 'skirt/basic', 'legs/trousers', 'legs/leggings', 'socks/basic', 'footwear/shoe', 'gloves/basic', 'headwear/beanie']
    .filter((s) => fieldsOf(...s.split('/')).includes(k));
  // the tops with a closed neckline and shoulders: a strap top has no shoulder for it to lie on
  for (const k of ['hood', 'hoodSize']) assert.deepEqual(takes(k), ['top/regular', 'top/loose'], k);
  // its colour is the look's, and optional
  const colours = RECIPE_SCHEMA.properties.look.properties.colors;
  assert.ok(colours.properties.hood);
  assert.ok(!colours.required.includes('hood'));
  assert.ok(HOOD_LIP > 0.2 && HOOD_LIP < 0.4);
});

test('a recipe holds a hood only once it is set; without one it is the recipe it was', () => {
  const plain = newRecipe('hoodie');
  for (const k of ['hood', 'hoodSize']) { assert.equal(k in plain.values, false, k); assert.equal(k in buildValues(plain), false, k); }
  assert.deepEqual(checkRecipe(plain), []);
  const r = hooded('hoodie', { hoodSize: 0.8 }, { colors: { hood: '#223355' } });
  assert.deepEqual(checkRecipe(r), []);
  assert.deepEqual([r.values.hood, r.values.hoodSize, r.look.colors.hood], ['down', 0.8, '#223355']);
  assert.equal(new Validator(structuredClone(RECIPE_SCHEMA), '2020-12', false).validate(r).valid, true);
  assert.deepEqual(codes(checkRecipe({ ...r, values: { ...r.values, hood: 'up' } })), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe({ ...r, values: { ...r.values, hoodSize: 1.5 } })), ['outfit.value-range']);
  assert.deepEqual(codes(checkRecipe({ ...r, look: { ...r.look, colors: { ...r.look.colors, hood: 'navy' } } })), ['outfit.schema']);
  // styles that take none refuse it: a jacket, a dress and a strap top have no hood
  for (const id of ['jacket', 'dress', 'tank']) { const g = newRecipe(id); assert.deepEqual(codes(checkRecipe({ ...g, values: { ...g.values, hood: 'down' } })), ['outfit.value-unused'], id); }
  // a collar's values may stay in a recipe with a hood (the hood has the neckline while it is on)
  assert.deepEqual(checkRecipe(hooded('hoodie', { collar: 'flat', collarSize: 0.4 })), []);
  // the first generator has none: it stays behind
  for (const k of ['hood', 'hoodSize']) assert.equal(k in toLegacy(r), false, k);
});

test('a look for the hood: the rim is the garment\'s neck edge, the colour may be its own, and a lining shows inside it', () => {
  const look = newRecipe('hoodie', { look: { colors: { hood: '#223355' }, trimWidth: 0.01, pattern: { type: 'plaid', scale: 1, image: null },
    closure: { type: 'zip', color: '#111111' }, bow: '#b23a48', stripes: { color: '#ffffff', count: 2, at: ['hem', 'neck', 'cuff'] } } }).look;
  const own = partLook(look, 'hood');
  assert.deepEqual([own.closure, own.belt, own.bow], [null, null, null]);
  assert.deepEqual([own.colors.base, own.pattern.type], ['#223355', 'none']);
  assert.deepEqual(own.stripes.at, ['neck']);
  assert.deepEqual(partLook({ ...look, trimAt: ['neck', 'hem'] }, 'hood').trimAt, ['neck']);
  assert.equal(own.inside, undefined);
  // without a colour of its own it is the garment's cloth, pattern and all
  const plain = partLook({ ...look, colors: { base: look.colors.base, pattern: look.colors.pattern, trim: look.colors.trim } }, 'hood');
  assert.deepEqual([plain.colors.base, plain.pattern.type], [look.colors.base, 'plaid']);
  // the neck edge is the hood's: the cloth under it takes no trim there and no lines
  const looks = partLooks({ ...look, trimAt: ['neck', 'hem'] }, [{ name: 'shell' }, { name: 'cuff' }, { name: 'hood' }]);
  assert.deepEqual(looks.map((l) => l.trimAt), [['hem'], [], ['neck']]);
  assert.deepEqual(looks.map((l) => l.stripes?.at ?? null), [['hem'], ['cuff'], ['neck']]);
  // flat cloth with a hood in it is still flat: nothing is painted for a hood but what the look asks for
  const flat = { colors: { base: '#2b2b33', pattern: '#2b2b33', trim: '#2b2b33' }, trimWidth: 0 };
  assert.equal(needsBake(partLook(flat, 'hood')), false);
  assert.equal(bakesAny(hooded('hoodie', {}, flat)), false);
  assert.equal(bakesAny(hooded('hoodie', {}, { ...flat, colors: { ...flat.colors, hood: '#c9d6e8' } })), false);
  // a lined garment's hood shows the lining inside it, which is painted
  const lined = { ...flat, colors: { ...flat.colors, lining: '#c8553d' } };
  assert.equal(partLook(lined, 'hood').inside, true);
  assert.equal(needsBake(partLook(lined, 'hood')), true);
  assert.equal(partLook(lined, 'shell').inside, undefined);
  assert.equal(bakesAny(mk('hoodie', {}, lined)), false);
  assert.equal(bakesAny(hooded('hoodie', {}, lined)), true);
  // with a hood on, a collar the values still name is not counted: it is not built
  const collared = { ...flat, colors: { ...flat.colors, collar: '#ffffff', trim: '#b23a48' }, trimWidth: 0.006, trimAt: ['neck'] };
  assert.equal(bakesAny(mk('hoodie', { collar: 'flat' }, collared)), true);
  assert.equal(bakesAny(hooded('hoodie', { collar: 'flat' }, { ...collared, trimWidth: 0 })), false);
});

test('with no hood asked for, a garment is built as it was', { skip: noSpec }, () => {
  for (const id of ['tshirt', 'hoodie', 'shirt']) {
    const a = makeGarment(body(), newRecipe(id)), b = makeGarment(body(), mk(id, { hood: 'none', hoodSize: 1 }));
    assert.deepEqual(b.parts.map((p) => p.name), a.parts.map((p) => p.name), id);
    a.parts.forEach((p, k) => {
      for (const key of ['position', 'normal', 'uv', 'joints', 'weights', 'index']) assert.deepEqual(b.parts[k][key], p[key], `${id} ${p.name} ${key}`);
      assert.deepEqual(b.parts[k].edges, p.edges, `${id} ${p.name} edges`);
    });
  }
});

test('a hood is a part of its own on the neckline: its seam under the neck edge, its rim behind the neck, a pouch on the back', { skip: noSpec }, (t) => {
  let worst = 0;
  for (const id of ['tshirt', 'hoodie']) for (const neckline of ['crew', 'v', 'scoop', 'boat', 'turtle']) for (const neckDepth of [0, 1]) {
    const plain = makeGarment(body(), mk(id, { neckline, neckDepth }));
    let last = null;
    for (const hoodSize of [0, 0.5, 1]) {
      const name = `${id}, ${neckline} neckline ${neckDepth ? 'deep' : 'shallow'}, size ${hoodSize}`;
      const g = makeGarment(body(), hooded(id, { neckline, neckDepth, hoodSize })), hood = part(g, 'hood'), shell = g.parts[0];
      assert.deepEqual(g.parts.map((p) => p.name), [...plain.parts.map((p) => p.name), 'hood'], name);
      // the cloth under it is the cloth it was, but for its neck edge, which is the hood's now
      for (const key of ['position', 'normal', 'uv', 'joints', 'weights', 'index']) assert.deepEqual(shell[key], plain.parts[0][key], `${name}: shell ${key}`);
      assert.ok(shell.edges.neck.every((x) => x === 1), `${name}: the shell has no neck edge left`);
      assert.ok(plain.parts[0].edges.neck.some((x) => x < 0.001), name);
      // the grid: the same for every size and neckline
      assert.deepEqual([hood.count, hood.index.length / 3], [ROW * ROWS, (ROW - 1) * (ROWS - 1) * 2], name);
      assert.deepEqual([hood.uv[0], hood.uv[1], hood.uv[(ROW - 1) * 2], hood.uv[(hood.count - 1) * 2 + 1]].map((x) => +x.toFixed(6)), [0, 0, 1, 1], name);
      assert.ok(Math.abs(hood.uv[LIP * ROW * 2 + 1] - HOOD_LIP) < 1e-6, name);
      assert.deepEqual(hood.inside, { to: HOOD_LIP });
      assert.equal(hood.out, true);
      assert.deepEqual(Object.keys(hood.edges), ['neck']);
      // its `neck` edge is the top of the rim: nothing along that row, and further the further down either side
      for (let j = 0; j < ROW; j++) {
        assert.equal(hood.edges.neck[LIP * ROW + j], 0, name);
        for (let i = LIP + 1; i < ROWS; i++) assert.ok(hood.edges.neck[i * ROW + j] >= hood.edges.neck[(i - 1) * ROW + j], name);
        for (let i = LIP - 1; i >= 0; i--) assert.ok(hood.edges.neck[i * ROW + j] >= hood.edges.neck[(i + 1) * ROW + j], name);
      }
      const h = lying(g);
      // sewn on: its first row is tucked just under the neck edge all round; nothing of its outside is under the
      // cloth, and nothing of it is in the skin
      assert.ok(h.seam < 0.004, `${name}: the seam ${mm(h.seam)} off the cloth`);
      assert.equal(h.under, 0, `${name}: ${h.under} under the cloth`);
      assert.ok(h.least > 0.0004, `${name}: ${mm(h.least)} off the cloth`);
      assert.equal(h.inSkin, 0, `${name}: ${h.inSkin} in the skin`);
      assert.ok(h.skinLeast > 0.0035, `${name}: ${mm(h.skinLeast)} off the skin`);
      // the rim stands above the seam and back from it, the pouch hangs down the back; all three more for a larger hood
      assert.ok(h.up > 0.04 && h.up < 0.085 && h.back > 0.03 && h.back < 0.075 && h.depth > 0.15 && h.depth < 0.28, `${name}: ${mm(h.up)} up, ${mm(h.back)} back, ${mm(h.depth)} deep`);
      if (last) assert.ok(h.up > last.up && h.back > last.back && h.depth > last.depth, name);
      last = h;
      // it is the same on both sides
      let skew = 0;
      for (let i = 0; i < ROWS; i++) for (let j = 0; j < ROW; j++) { const a = at(hood.position, i * ROW + j), b = at(hood.position, i * ROW + ROW - 1 - j); skew = Math.max(skew, Math.abs(a[0] + b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])); }
      // (as far as the body's own two sides are: the cloth it lies on is cut from the skin)
      worst = Math.max(worst, skew);
      assert.ok(skew < 0.008, `${name}: ${mm(skew)} between its two sides`);
      // its faces: outward on the pouch (away from the back), and toward the neck inside the rim
      assert.ok(hood.normal[((LIP + 5) * ROW + MID) * 3 + 2] < -0.7, `${name}: the pouch faces back`);
      assert.ok(hood.normal[(2 * ROW + MID) * 3 + 2] > 0.5, `${name}: inside the rim faces the neck`);
      if (hoodSize === 0.5 && (neckline === 'crew' || neckline === 'turtle') && !neckDepth) t.diagnostic(`${name}: seam ${mm(h.seam)} off the cloth, outside ${mm(h.least)} off it, ${mm(h.skinLeast)} off the skin; rim ${mm(h.up)} up and ${mm(h.back)} back, ${mm(h.depth)} deep`);
    }
  }
  t.diagnostic(`its two sides differ by up to ${mm(worst)}, over every neckline and size`);
  // a collar the values name is not built under a hood; cuffs are, before it
  const g = makeGarment(body(), hooded('hoodie', { collar: 'flat', cuff: 'band' }));
  assert.deepEqual(g.parts.map((p) => p.name), ['shell', 'cuff', 'hood']);
  assert.deepEqual(makeGarment(body(), mk('hoodie', { collar: 'flat', cuff: 'band' })).parts.map((p) => p.name), ['shell', 'collar', 'cuff']);
  // and the same values build the same hood again
  assert.deepEqual(part(makeGarment(body(), hooded('hoodie', { collar: 'flat', cuff: 'band' })), 'hood').position, part(g, 'hood').position);
});

test('built on a reshaped body, a hood keeps its vertices, triangles and UVs, and is sewn to the neckline there', { skip: noSpec }, (t) => {
  for (const [label, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.physique': 1, 'body.bustSize': 1 }], ['tall', { 'body.height': 1 }], ['short', { 'body.height': -1 }]]) {
    const on = shaped(e);
    for (const [id, values] of [['hoodie', {}], ['tshirt', { neckline: 'v', neckDepth: 0.5, hoodSize: 1 }]]) {
      const r = hooded(id, values), a = makeGarment(body(), r), b = makeGarment(body(), r, { on }), p = part(a, 'hood'), q = part(b, 'hood');
      assert.deepEqual(b.parts.map((x) => x.name), a.parts.map((x) => x.name), `${label} ${id}`);
      assert.equal(q.count, p.count, `${label} ${id}: vertices`);
      assert.deepEqual(q.index, p.index, `${label} ${id}: triangles`);
      assert.deepEqual(q.uv, p.uv, `${label} ${id}: UVs`);
      assert.ok(!q.position.every((x, i) => x === p.position[i]), `${label} ${id}: it moved`);
      const h = lying(b, on);
      t.diagnostic(`${label}, ${id}: seam ${mm(h.seam)} off the cloth, outside ${mm(h.least)} off it (${h.under} under), ${mm(h.skinLeast)} off the skin; ${mm(h.depth)} deep`);
      assert.ok(h.seam < 0.004, `${label} ${id}: the seam ${mm(h.seam)} off the cloth`);
      assert.equal(h.under, 0, `${label} ${id}`);
      assert.equal(h.inSkin, 0, `${label} ${id}`);
      assert.ok(h.depth > 0.15 && h.depth < 0.28, `${label} ${id}: ${mm(h.depth)} deep`);
    }
  }
});

test('the head turned: the seam stays on the neckline, and the rim and the pouch stay where they lie', { skip: noSpec }, (t) => {
  const B = body(), J = B.boneIndexOfHuman, pn = B.joints.neck;
  // the neck's and the head's joints, and every joint under the head, turned about the neck
  const turning = new Set();
  B.boneHuman.forEach((b, j) => { if (b === 'neck' || b === 'head' || /Eye|jaw/.test(b)) turning.add(j); });
  assert.ok(turning.has(J.neck) && turning.has(J.head));
  const turn = (axis, deg) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const R = axis === 'y' ? [c, 0, s, 0, 1, 0, -s, 0, c] : [1, 0, 0, 0, c, -s, 0, s, c];
    return (p, skin) => {
      const d = [p[0] - pn[0], p[1] - pn[1], p[2] - pn[2]], q = [R[0] * d[0] + R[1] * d[1] + R[2] * d[2] + pn[0], R[3] * d[0] + R[4] * d[1] + R[5] * d[2] + pn[1], R[6] * d[0] + R[7] * d[1] + R[8] * d[2] + pn[2]];
      let w = 0, all = 0;
      for (const [j, x] of skin) { all += x; if (turning.has(j)) w += x; }
      w /= all || 1;
      return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w, p[2] + (q[2] - p[2]) * w];
    };
  };
  const posed = (p, pose) => {
    const out = new Float32Array(p.position.length);
    for (let i = 0; i < p.count; i++) out.set(pose(at(p.position, i), [0, 1, 2, 3].map((k) => [p.joints[i * 4 + k], p.weights[i * 4 + k]]).filter((x) => x[1] > 0)), i * 3);
    return out;
  };
  for (const [id, values] of [['hoodie', {}], ['tshirt', { hoodSize: 1 }], ['hoodie', { neckline: 'v', neckDepth: 0.6, hoodSize: 0 }]]) {
    const g = makeGarment(body(), hooded(id, values)), hood = part(g, 'hood'), shell = g.parts[0], rest = lying(g);
    // from the top of the rim on, no vertex is weighted to the neck or the head
    for (let i = LIP * ROW; i < hood.count; i++) for (let k = 0; k < 4; k++) if (hood.weights[i * 4 + k] > 0) assert.ok(!turning.has(hood.joints[i * 4 + k]), `${id}: vertex ${i}`);
    for (const [name, pose] of [['turned 50°', turn('y', 50)], ['tipped back 30°', turn('x', -30)], ['tipped forward 30°', turn('x', 30)]]) {
      const HP = posed(hood, pose), SP = posed(shell, pose);
      let cloth = 0, rim = 0;
      for (let i = 0; i < SP.length; i++) cloth = Math.max(cloth, Math.abs(SP[i] - shell.position[i]));
      for (let i = LIP * ROW * 3; i < HP.length; i++) rim = Math.max(rim, Math.abs(HP[i] - hood.position[i]));
      const h = lying(g, body(), HP, SP);
      t.diagnostic(`${id}, ${name}: the neckline moves by up to ${mm(cloth)}; the seam is ${mm(h.seam)} off it (at rest ${mm(rest.seam)})`);
      assert.ok(cloth > 0.003, `${id} ${name}: the neckline turns with the neck`);
      assert.ok(Math.abs(h.seam - rest.seam) < 0.001, `${id} ${name}: the seam ${mm(h.seam)} off the cloth, at rest ${mm(rest.seam)}`);
      assert.equal(rim, 0, `${id} ${name}: the rim and the pouch stay`);
    }
  }
});

test('worn in layers: a hood goes where its cloth goes, and stays outside what is worn over its garment', { skip: noSpec }, (t) => {
  // over a shirt with a collar and over a dress's top: the cloth is moved out, and the hood with it
  for (const [name, under] of [['over a shirt with a collar', mk('shirt', { collar: 'flat' })], ['over a long-sleeved top', mk('longsleeve', { fit: 0.9, thickness: 1 })]]) {
    const r = hooded('tshirt', { fit: 0.1 }), built = buildOutfit(body(), [under, r]), g = built[1], alone = makeGarment(body(), r);
    assert.ok(g.cleared.moved > 0, `${name}: it was moved to clear what is under it`);
    const p = part(g, 'hood'), q = part(alone, 'hood');
    for (const key of ['uv', 'index', 'joints', 'weights']) assert.deepEqual(p[key], q[key], `${name}: ${key}`);
    const moved = p.position.reduce((m, x, i) => Math.max(m, Math.abs(x - q.position[i])), 0);
    const h = lying(g), h0 = lying(alone);
    t.diagnostic(`${name}: the cloth moved by up to ${mm(g.cleared.most)}, the hood by up to ${mm(moved)}; its seam ${mm(h.seam)} off the cloth (alone ${mm(h0.seam)}), ${h.under} of its outside under the cloth`);
    assert.ok(moved > 0.0005, `${name}: the hood moved`);
    assert.ok(Math.abs(h.seam - h0.seam) < 0.0015, `${name}: the seam ${mm(h.seam)} off the cloth, alone ${mm(h0.seam)}`);
    assert.equal(h.under, 0, name);
  }
  // under a jacket and under a robe: they are built as over the same top without a hood, and the hood stays out
  for (const outer of ['jacket', 'robe']) for (const hoodSize of [0, 0.5, 1]) {
    const top = hooded('hoodie', { hoodSize }), bare = mk('hoodie');
    const built = buildOutfit(body(), [top, newRecipe(outer)]), plain = buildOutfit(body(), [bare, newRecipe(outer)]);
    built[1].parts.forEach((p, k) => assert.deepEqual(p.position, plain[1].parts[k].position, `${outer} ${p.name}: not moved by the hood`));
    // how much of the hood is inside the outer cloth, straight under it
    const S = makeSurface(built[1].parts[0].position, built[1].parts[0].index, { cell: 0.03 }), hood = part(built[0], 'hood');
    let inside = 0, pouch = 0, deepest = 0;
    for (let i = 0; i < hood.count; i++) {
      const p = at(hood.position, i), h = nearest(S, p, 0.06);
      if (!h || h.d >= 0) continue;
      const d = [p[0] - h.q[0], p[1] - h.q[1], p[2] - h.q[2]];
      if (Math.abs(d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2]) <= 0.8 * Math.hypot(...d)) continue;
      inside++; deepest = Math.max(deepest, -h.d);
      if (i >= (LIP + 2) * ROW) pouch++;
    }
    t.diagnostic(`a hood of size ${hoodSize} under a ${outer}: ${inside} of its ${hood.count} vertices inside the ${outer}'s cloth (${pouch} of its outside's ${(ROWS - LIP - 2) * ROW}), by up to ${mm(deepest)}`);
    // the middle of the pouch is outside the outer cloth, for a hood of the usual size or larger
    const mid = at(hood.position, (LIP + 6) * ROW + MID), hm = nearest(S, mid, 0.08);
    if (hoodSize >= 0.5) assert.ok(hm && hm.d > 0.003, `${outer}, size ${hoodSize}: the pouch's middle is ${hm ? mm(hm.d) : 'nowhere near'} outside it`);
    assert.ok(pouch < 0.55 * (ROWS - LIP - 2) * ROW, `${outer}, size ${hoodSize}: ${pouch} of the hood's outside under the ${outer}`);
  }
});

test('the bake: a lined hood shows the lining inside its rim, the same bytes each time; its trim follows the rim', { skip: noSpec }, (t) => {
  const r = hooded('hoodie', {}, { colors: { base: '#2b2b33', hood: '#c9d6e8', lining: '#c8553d', trim: '#f4f1ea' }, trimWidth: 0.008, trimAt: ['neck'] });
  const g = makeGarment(body(), r), looks = partLooks(r.look, g.parts), k = g.parts.findIndex((p) => p.name === 'hood');
  assert.deepEqual(g.parts.map((p) => p.name), ['shell', 'hood']);
  // the cloth is flat: its neck edge is the hood's now; the hood is painted
  assert.deepEqual(looks.map(needsBake), [false, true]);
  const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const near = (c, tol = 3) => (x, y, z) => Math.abs(x - c[0]) <= tol && Math.abs(y - c[1]) <= tol && Math.abs(z - c[2]) <= tol;
  const b = bakePart(g.parts[k], looks[k]);
  // by rows of the texture: above the rim's top the lining, below it the hood's own colour, the trim along it
  // (over the middle half of its columns: at its two ends the rim comes down to the neckline, and the trim's band
  // covers what little there is of the hood there)
  const share = (v0, v1, test, u0 = 0.25, u1 = 0.75) => {
    let n = 0, all = 0;
    for (let y = 0; y < b.height; y++) {
      const v = b.crop[1] + ((y + 0.5) / b.height) * (b.crop[3] - b.crop[1]);
      if (v < v0 || v > v1) continue;
      for (let x = 0; x < b.width; x++) {
        const u = b.crop[0] + ((x + 0.5) / b.width) * (b.crop[2] - b.crop[0]), o = (y * b.width + x) * 3;
        if (u < u0 || u > u1) continue;
        all++;
        if (test(b.rgb[o], b.rgb[o + 1], b.rgb[o + 2])) n++;
      }
    }
    return n / all;
  };
  const lining = near(rgbOf('#c8553d')), own = near(rgbOf('#c9d6e8')), trim = near(rgbOf('#f4f1ea'));
  const inside = share(0.02, HOOD_LIP - 0.12, lining), outside = share(HOOD_LIP + 0.12, 0.98, own), rim = share(HOOD_LIP - 0.015, HOOD_LIP + 0.015, trim);
  t.diagnostic(`the hood: ${b.width}x${b.height}; ${(inside * 100).toFixed(0)} % lining inside the rim, ${(outside * 100).toFixed(0)} % its own colour outside, ${(rim * 100).toFixed(0)} % trim along the rim's top`);
  assert.ok(inside > 0.97, `inside: ${inside}`);
  assert.ok(outside > 0.97, `outside: ${outside}`);
  assert.ok(rim > 0.9, `rim: ${rim}`);
  // at an end the trim has the whole column
  assert.ok(share(0.05, 0.95, trim, 0, 0.012) > 0.9);
  assert.equal(share(HOOD_LIP + 0.12, 0.98, lining), 0);
  assert.equal(share(0.02, HOOD_LIP - 0.12, own), 0);
  assert.equal(pngHash(bakePart(g.parts[k], looks[k])), pngHash(b), 'the same bytes again');
  t.diagnostic(`bake: ${pngHash(b)}`);
  // pinned: a browser's page and the Mac app's paint these bytes too (2026-12-08; no sine in the bake itself, ./bake.js)
  assert.equal(pngHash(b), '785789c78f46a632');
  // an unlined hood has no inside painted: with the same trim it is its colour and the trim, nothing else
  const unlined = partLook({ ...r.look, colors: { ...r.look.colors, lining: null } }, 'hood');
  assert.equal(unlined.inside, undefined);
  const u = bakePart(g.parts[k], unlined);
  let other = 0;
  for (let i = 0; i < u.rgb.length; i += 3) if (lining(u.rgb[i], u.rgb[i + 1], u.rgb[i + 2])) other++;
  assert.equal(other, 0);
  // worn over something, the hood is painted as when it is worn alone
  const layered = buildOutfit(body(), [mk('longsleeve', { fit: 0.9, thickness: 1 }), hooded('tshirt', { fit: 0.1 }, r.look)])[1], alone = makeGarment(body(), hooded('tshirt', { fit: 0.1 }, r.look));
  assert.ok(layered.cleared.moved > 0);
  assert.equal(pngHash(bakePart(part(layered, 'hood'), looks[k])), pngHash(bakePart(part(alone, 'hood'), looks[k])));
});

test('an item with a hood checks clean, keeps its recipe, and is built again from it on a reshaped body', { skip: noSpec }, async (t) => {
  const r = hooded('hoodie', { cuff: 'band', hoodSize: 0.7 }, { colors: { base: '#2f8f83', hood: '#226b62', lining: '#f1e3c8' }, trimAt: [] });
  const { bytes, item, built } = await outfitItem(spec(), r, { meta: META, body: body() });
  assert.deepEqual(await checkItem(bytes), []);
  t.diagnostic(`a lined sweatshirt with cuffs and a hood: ${(bytes.length / 1024).toFixed(0)} KB`);
  assert.ok(bytes.length < 400 * 1024, `${bytes.length} bytes`);
  const { json } = parseGlb(item.entries.get('model.glb'));
  assert.deepEqual(built.parts.map((p) => p.name), ['shell', 'cuff', 'hood']);
  // each part's cloth and its lining; only the hood's cloth has a texture
  const prims = json.meshes[0].primitives;
  assert.equal(prims.length, 6);
  assert.deepEqual(prims.map((p) => !!json.materials[p.material].pbrMetallicRoughness.baseColorTexture), [false, false, false, false, true, false]);
  assert.equal(json.images.length, 1);
  const doc = await recipeOfItem(await readItem(bytes));
  assert.deepEqual([doc.builder, doc.bake], [OUTFIT_BUILDER_VERSION, OUTFIT_BAKE_VERSION]);
  assert.deepEqual([doc.recipe.values.hood, doc.recipe.values.hoodSize, doc.build.values.hood, doc.build.values.hoodSize], ['down', 0.7, 'down', 0.7]);
  const again = rebuildFromDocument(body(), doc);
  assert.deepEqual(again.parts.map((p) => p.name), built.parts.map((p) => p.name));
  again.parts.forEach((p, k) => assert.deepEqual(p.position, built.parts[k].position, p.name));
  // an unlined one in flat cloth has no texture at all, and no bake version
  const flat = await outfitItem(spec(), hooded('hoodie', {}, { colors: { base: '#2f8f83', pattern: '#2f8f83', trim: '#2f8f83' }, trimWidth: 0 }), { meta: META, body: body() });
  assert.deepEqual(await checkItem(flat.bytes), []);
  assert.equal(parseGlb(flat.item.entries.get('model.glb')).json.images, undefined);
  assert.equal('bake' in (await recipeOfItem(await readItem(flat.bytes))), false);

  // worn on a reshaped character it is built again from its recipe, alone and under a jacket
  for (const [name, recipes, counts] of [['the hooded top', [r], [3]], ['the hooded top under a jacket', [r, newRecipe('jacket')], [3, 1]]]) {
    const made = await outfitItems(spec(), recipes, { meta: META, body: body() });
    const b = createBundle({ avatar: spec() });
    for (const m of made) { assert.deepEqual(await checkItem(m.bytes), [], name); const { id } = await addItem(b, m.bytes); await putOn(b, id); }
    const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
    const items = [];
    for (const x of w.items) items.push({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) });
    const fit = (e) => fitWorn(merged.json, merged.bin, items, { body: setEdits(newEdits(), Object.entries(e)).body }, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map() });
    const still = fit({});
    assert.deepEqual(still.items.map((x) => x.method), recipes.map(() => 'recipe'), name);
    for (const [acc, e] of still.accessors) assert.deepEqual(e.pos, readAccessor(merged.json, merged.bin, acc), `${name}: on Spec the positions are the item's own`);
    for (const e of [{ 'body.slender': 1, 'body.waistSize': -1 }, { 'body.height': -1 }]) {
      const fitted = fit(e);
      assert.deepEqual(fitted.items.map((x) => x.method), recipes.map(() => 'recipe'), name);
      let moved = 0;
      for (const [acc, x] of fitted.accessors) { const was = readAccessor(merged.json, merged.bin, acc); assert.equal(x.pos.length, was.length, name); for (let k = 0; k < was.length; k++) if (Math.abs(x.pos[k] - was[k]) > 1e-4) { moved++; break; } }
      assert.equal(moved, still.accessors.size, `${name}: every part moved with the body`);
    }
    t.diagnostic(`${name}: ${still.accessors.size} accessors built again from the recipes`);
    void counts;
  }
});
