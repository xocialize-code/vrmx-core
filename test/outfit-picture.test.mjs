// A picture as a look's pattern (src/outfit/picture.js; the recipe's `pattern.type: 'image'`): how it is kept, what
// is refused, how the bake lays it on the cloth, and how an item carries it. Every picture here is drawn here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { zlibSync } from 'fflate';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { newRecipe, checkRecipe } from '../src/outfit/recipe.js';
import { PRESET_IDS } from '../src/outfit/presets.js';
import { needsBake, bakePart, partLooks } from '../src/outfit/bake.js';
import { PICTURE_MAX, PICTURE_REPEAT, PICTURE_BYTES_MAX, makePicture, pictureId, readPicture, readPictures } from '../src/outfit/picture.js';
import { outfitItem, recipeOfItem, picturesOfItem, pictureOf, bakesAny, OUTFIT_EXTENSION } from '../src/outfit/item.js';
import { decodePng, encodePng } from '../src/edit/png.js';
import { readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { parseGlb } from '../src/glb.js';
import { specVrm, noSpec, same } from './helpers.mjs';
import { texelsOf, markAreas } from './outfit-texels.mjs';

let SPEC = null, BODY = null;
const body = () => (BODY ??= outfitBody(SPEC ??= specVrm()));
const META = { authors: ['Test'], licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// a picture w × h from a rule: colour(x, y) → [r, g, b, a], x across to the right and y down from the top, in pixels
function drawn(w, h, colour) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(colour(x, y), 4 * (y * w + x));
  return { width: w, height: h, data };
}
const RED = [200, 40, 40], GREEN = [40, 170, 70], BLUE = [40, 60, 200], GOLD = [230, 200, 60], DARK = [32, 32, 32], PALE = [240, 240, 240];
// four colours, one a quarter: red top left, green top right, blue bottom left, gold bottom right
const QUARTERS = drawn(64, 64, (x, y) => [...(y < 32 ? (x < 32 ? RED : GREEN) : x < 32 ? BLUE : GOLD), 255]);
// the bake's own dots as a picture, twice as high as wide: a disc 0.28 of the width in radius, each row of them half
// a repeat along from the last. `ground` null: nothing between the discs
const dots = (ground) => drawn(128, 256, (x, y) => {
  const near = (cx, cy) => { let dx = Math.abs(x + 0.5 - cx); dx = Math.min(dx, 128 - dx); return dx * dx + (y + 0.5 - cy) ** 2 < (0.28 * 128) ** 2; };
  return near(0, 192) || near(64, 64) ? [...PALE, 255] : ground ? [...ground, 255] : [0, 0, 0, 0];
});
const kept = async (picture) => { const png = makePicture(picture); return { png, id: await pictureId(png), tile: readPicture(png) }; };
const pictured = (preset, id, scale = 1, base = null) => {
  const r = newRecipe(preset);
  r.look.pattern = { type: 'image', scale, image: id };
  r.look.colors = { ...r.look.colors, ...(base ? { base } : {}), trim: base || r.look.colors.base };
  // (no trim band: nothing but the picture on the cloth)
  r.look.trimWidth = 0;
  return r;
};

test('a picture is kept as a PNG of at most 256 pixels a side, named by its bytes', async () => {
  // as given when it is small enough
  const small = makePicture(QUARTERS), back = decodePng(small);
  assert.deepEqual([back.width, back.height], [64, 64]);
  assert.ok(same(back.data, QUARTERS.data));
  // reduced to its longer side, each kept pixel the mean of the pixels it covers
  const big = drawn(1024, 512, (x) => [x % 4 < 2 ? 255 : 0, 100, 0, 255]), red = decodePng(makePicture(big));
  assert.deepEqual([red.width, red.height], [PICTURE_MAX, 128]);
  for (let i = 0; i < red.data.length; i += 4) assert.deepEqual([...red.data.subarray(i, i + 4)], [128, 100, 0, 255]);
  // colour is weighed by alpha: one red pixel in four, the rest nothing, is red a quarter there, not dark red
  const thin = decodePng(makePicture(drawn(512, 512, (x, y) => (x % 2 === 0 && y % 2 === 0 ? [255, 0, 0, 255] : [0, 255, 0, 0]))));
  assert.deepEqual([...thin.data.subarray(0, 4)], [255, 0, 0, 64]);
  // a place with no alpha keeps no colour
  const clear = decodePng(makePicture(drawn(8, 8, () => [9, 9, 9, 0])));
  assert.ok(clear.data.every((v) => v === 0));
  // the id is the first 12 hex digits of the bytes' SHA-256
  const id = await pictureId(small);
  assert.equal(id, createHash('sha256').update(small).digest('hex').slice(0, 12));
  assert.notEqual(await pictureId(makePicture(big)), id);
  // the same picture gives the same bytes
  assert.ok(same(makePicture(QUARTERS), small));
});

test('what is not a kept picture is refused', () => {
  assert.throws(() => makePicture({ width: 4, height: 4, data: new Uint8Array(15) }), /four bytes a pixel/);
  assert.throws(() => makePicture({ width: 5000, height: 4, data: new Uint8Array(5000 * 4 * 4) }), /4096 pixels a side at most/);
  assert.throws(() => makePicture({ width: 0, height: 4, data: new Uint8Array(0) }), /whole pixels/);
  assert.throws(() => readPicture('picture'), /PNG bytes/);
  assert.throws(() => readPicture(new Uint8Array(100)), /not a PNG/);
  // a PNG larger than a kept picture may be, of the other writer's making
  const wide = encodePng({ width: 300, height: 8, data: new Uint8ClampedArray(300 * 8 * 4).fill(255) });
  assert.throws(() => readPicture(wide), /larger than 256/);
  assert.throws(() => readPicture(new Uint8Array(PICTURE_BYTES_MAX + 1)), /bytes at most/);
  // a small picture whose data unpacks to 30 MB: only what its size asks for is unpacked. Shown without a clock: the
  // second half of the data is missing, which a reader that went on past the picture would come to and refuse
  const be = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (name, data) => [...be(data.length), ...[...name].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  const packed = zlibSync(new Uint8Array(30e6), { level: 9 }), half = packed.subarray(0, packed.length >> 1);
  const png = (w, h, data) => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(w), ...be(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', data), ...chunk('IEND', [])]);
  const tile = readPicture(png(8, 8, half));
  assert.deepEqual([tile.width, tile.height, tile.levels.length], [8, 8, 4]);
  assert.throws(() => decodePng(png(2000, 2000, half)), /unexpected EOF/, 'a picture that needs that half is refused');
  assert.deepEqual([...readPicture(png(8, 8, packed)).levels[0].d], [...tile.levels[0].d]);
  // the other way round, for every reader of a PNG: a few bytes that declare a large picture are short (and the
  // room set aside is what those bytes could fill, not the picture declared); one past the largest is refused
  const few = zlibSync(new Uint8Array(64), { level: 9 });
  const declares = (w, h) => png(w, h, few);
  assert.throws(() => decodePng(declares(8192, 8192)), /the picture data is short/);
  assert.throws(() => decodePng(declares(50000, 50000)), /larger than 8192/);
  // and a picture that packs as small as a picture can (one flat colour) is still read whole
  const flat = { width: 2048, height: 2048, data: new Uint8ClampedArray(2048 * 2048 * 4).fill(255) };
  const back = decodePng(encodePng(flat));
  assert.deepEqual([back.width, back.height, back.data.length, back.data[0], back.data.at(-1)], [2048, 2048, 2048 * 2048 * 4, 255, 255]);
});

test('a tile is the picture and its halvings, each the picture\'s own mean', () => {
  const tile = readPicture(makePicture(QUARTERS));
  assert.deepEqual(tile.levels.map((l) => `${l.w}x${l.h}`), ['64x64', '32x32', '16x16', '8x8', '4x4', '2x2', '1x1']);
  assert.equal(tile.opaque, true);
  // the 2 × 2 level is the four quarters; the last the mean of all four
  const two = tile.levels[5].d, one = tile.levels[6].d;
  [RED, GREEN, BLUE, GOLD].forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(two[4 * i + k] * 255 - v) < 0.01)));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(one[k] * 255 - (RED[k] + GREEN[k] + BLUE[k] + GOLD[k]) / 4) < 0.01);
  // a picture twice as wide as high keeps its shape down the levels
  assert.deepEqual(readPicture(makePicture(drawn(64, 32, () => [1, 2, 3, 255]))).levels.map((l) => `${l.w}x${l.h}`), ['64x32', '32x16', '16x8', '8x4', '4x2', '2x1', '1x1']);
  assert.equal(readPicture(makePicture(dots(null))).opaque, false);
});

test('a look with a picture needs a bake, and its picture; one that names none is refused by the check', { skip: noSpec }, async () => {
  const { id, tile } = await kept(QUARTERS), r = pictured('tshirt', id);
  assert.equal(needsBake(r.look), true);
  assert.equal(pictureOf(r), id);
  assert.equal(bakesAny(r), true);
  assert.deepEqual(checkRecipe(r), []);
  const part = makeGarment(body(), r).parts[0];
  assert.throws(() => bakePart(part, r.look), /was not given to the bake/);
  assert.throws(() => bakePart(part, r.look, { pictures: {} }), /was not given to the bake/);
  // a part with a picture is baked at the detail texel, sized on its cloth
  const b = bakePart(part, r.look, { pictures: { [id]: tile } });
  assert.deepEqual([b.width, b.height], [1024, 512]);
  // no picture named: the check says so, and the look is plain
  const none = pictured('tshirt', null);
  assert.deepEqual(checkRecipe(none).map((f) => f.code), ['outfit.picture']);
  assert.equal(needsBake(none.look), false);
  assert.equal(pictureOf(none), null);
});

test('a picture is the right way round for whoever looks at it, from every side', { skip: noSpec }, async () => {
  const { id, tile } = await kept(QUARTERS), P = PICTURE_REPEAT;
  const frac = (x) => x - Math.floor(x);
  // sides: [which axis the cloth faces, its sign, where "across to the onlooker's right" and "up" run]
  const SIDES = {
    front: [2, 1, (p) => [p[0], p[1]]], back: [2, -1, (p) => [-p[0], p[1]]],
    'left side': [0, 1, (p) => [-p[2], p[1]]], 'right side': [0, -1, (p) => [p[2], p[1]]],
    // (what faces up or down: the picture's top is towards the back above, towards the front below)
    top: [1, 1, (p) => [p[0], -p[2]]], under: [1, -1, (p) => [p[0], p[2]]],
  };
  const seen = Object.fromEntries(Object.keys(SIDES).map((s) => [s, [0, 0]]));
  for (const preset of ['tshirt', 'jacket', 'skirt']) {
    const r = pictured(preset, id), built = makeGarment(body(), r), looks = partLooks(r.look, built.parts);
    built.parts.forEach((part, k) => {
      const b = bakePart(part, looks[k], { pictures: { [id]: tile } }), T = texelsOf(part, b);
      for (let o = 0; o < T.W * T.H; o++) {
        if (T.cloth[o] < 0) continue;
        const p = T.at.subarray(3 * o, 3 * o + 3), n = T.facing.subarray(3 * o, 3 * o + 3);
        for (const [name, [axis, sign, lay]] of Object.entries(SIDES)) {
          if (n[axis] * sign < 0.97) continue;
          // where in a repeat: 0..1 across from its left edge (its middle on the body's middle line), 0..1 up
          const [across, up] = lay(p), u = frac(across / P + 0.5), v = frac(up / P);
          // (well inside a quarter: the quarters' edges are soft, and the cloth as worn is not quite its rest shape)
          if (Math.min(Math.abs(u - 0.5), u, 1 - u, Math.abs(v - 0.5), v, 1 - v) < 0.12) continue;
          const want = v > 0.5 ? (u < 0.5 ? RED : GREEN) : u < 0.5 ? BLUE : GOLD;
          const got = [RED, GREEN, BLUE, GOLD].map((c) => c.reduce((s, x, i) => s + (b.rgb[3 * o + i] - x) ** 2, 0));
          seen[name][0]++;
          if (got.indexOf(Math.min(...got)) === [RED, GREEN, BLUE, GOLD].indexOf(want)) seen[name][1]++;
        }
      }
    });
  }
  for (const [name, [all, right]] of Object.entries(seen)) {
    assert.ok(all > 1500, `${name}: ${all} texels read`);
    assert.ok(right / all > 0.995, `${name}: ${right} of ${all} texels show the quarter of the picture that belongs there`);
  }
});

test('a picture\'s repeat is the size asked on the cloth, and its clear places show the base colour', { skip: noSpec }, async () => {
  // the bake's dots as a picture, 30 mm across: a disc 0.28 of that in radius
  const asked = Math.PI * (0.28 * 0.03) ** 2;
  const solid = await kept(dots(DARK)), clear = await kept(dots(null));
  for (const preset of ['tshirt', 'pants', 'jacket']) {
    for (const [what, pic] of [['over its own ground', solid], ['over the base colour', clear]]) {
      // (scale is how many repeats there are to the usual one, as for every pattern: 100 mm over 30)
      const r = pictured(preset, pic.id, PICTURE_REPEAT / 0.03, '#202020'), part = makeGarment(body(), r).parts[0];
      const b = bakePart(part, r.look, { pictures: { [pic.id]: pic.tile } });
      const areas = markAreas(part, b, DARK, PALE), at = (f) => areas[Math.floor(f * areas.length)] / asked;
      assert.ok(areas.length > 200, `${preset} ${what}: ${areas.length} whole dots`);
      assert.ok(at(0.5) > 0.9 && at(0.5) < 1.2, `${preset} ${what}: the middle dot is ${at(0.5).toFixed(2)} of the size asked`);
      assert.ok(at(0.75) / at(0.25) < 1.35, `${preset} ${what}: dots from ${at(0.25).toFixed(2)} to ${at(0.75).toFixed(2)} of the size asked between the quartiles`);
    }
  }
  // half the scale is twice the repeat: four times the area
  const r = pictured('pants', solid.id, PICTURE_REPEAT / 0.06, '#202020'), part = makeGarment(body(), r).parts[0];
  const areas = markAreas(part, bakePart(part, r.look, { pictures: { [solid.id]: solid.tile } }), DARK, PALE);
  const mid = areas[Math.floor(areas.length / 2)] / asked;
  assert.ok(mid > 3.6 && mid < 4.8, `at twice the repeat the middle dot is ${mid.toFixed(2)} of the size`);
});

test('every preset bakes with a picture, each part within the texture\'s bounds', { skip: noSpec }, async () => {
  const { id, tile } = await kept(QUARTERS);
  let parts = 0;
  for (const preset of PRESET_IDS) {
    const r = pictured(preset, id), built = makeGarment(body(), r);
    partLooks(r.look, built.parts).forEach((look, k) => {
      if (!needsBake(look)) return;
      const b = bakePart(built.parts[k], look, { pictures: { [id]: tile } });
      assert.ok(b.width <= 1024 && b.height <= 1024 && b.width >= 32 && b.height >= 32, `${preset}/${built.parts[k].name}: ${b.width} × ${b.height}`);
      assert.equal(b.rgb.length, b.width * b.height * 3);
      parts++;
    });
  }
  assert.ok(parts >= PRESET_IDS.length, `${parts} parts baked over ${PRESET_IDS.length} presets`);
});

test('the same picture and look bake to the same bytes', { skip: noSpec }, async () => {
  const { id, png } = await kept(QUARTERS), r = pictured('jacket', id, 0.8), part = makeGarment(body(), r).parts[0];
  const a = bakePart(part, r.look, { pictures: readPictures({ [id]: png }) }), b = bakePart(part, r.look, { pictures: readPictures({ [id]: png }) });
  assert.ok(same(a.rgb, b.rgb));
  // the kept picture and the texture, pinned: the same in every engine (checked in JavaScriptCore too)
  assert.equal(`${id} ${sha(png)}`, PINNED.picture);
  assert.equal(`${a.width}x${a.height} ${sha(a.rgb)}`, PINNED.jacket);
});
const PINNED = { picture: '7da6ad02d4d8 7da6ad02d4d8b0fb', jacket: '1024x512 a5145532dd227d62' };

test('an item with a picture pattern keeps the picture beside its recipe', { skip: noSpec }, async () => {
  const { id, png } = await kept(QUARTERS), r = pictured('tshirt', id);
  const { bytes } = await outfitItem(SPEC ??= specVrm(), r, { meta: META, body: body(), pictures: { [id]: png } });
  assert.deepEqual(await checkItem(bytes), []);
  const item = await readItem(bytes), doc = await recipeOfItem(item);
  assert.deepEqual(doc.pictures, { [id]: `pictures/${id}.png` });
  assert.equal(doc.recipe.look.pattern.image, id);
  assert.ok(same(item.entries.get(`extensions/${OUTFIT_EXTENSION}/pictures/${id}.png`), png));
  assert.deepEqual(Object.keys(await picturesOfItem(bytes)), [id]);
  assert.ok(same((await picturesOfItem(bytes))[id], png));
  // its texture is the bake's: the picture painted, at the bake's size
  const { json } = parseGlb(item.entries.get('model.glb'));
  assert.equal(json.images.length, 1);
  // an item is not made without its picture, nor with another under its name
  await assert.rejects(outfitItem(SPEC, r, { meta: META, body: body() }), /was not given/);
  const other = makePicture(dots(DARK));
  await assert.rejects(outfitItem(SPEC, r, { meta: META, body: body(), pictures: { [id]: other } }), /is not the one that id names/);
  // a garment with no picture keeps none
  const plain = await outfitItem(SPEC, newRecipe('tshirt'), { meta: META, body: body(), pictures: { [id]: png } });
  assert.deepEqual(await picturesOfItem(plain.bytes), {});
  assert.equal((await recipeOfItem(plain.bytes)).pictures, undefined);
});
