// Rows of thread, pictures put on a place, and paint (src/outfit/stitch.js, src/outfit/placed.js; the recipe's look.stitch,
// look.placed and look.paint): where they come out on the cloth, what is refused, and how an item carries them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outfitBody } from '../src/outfit/body.js';
import { makeGarment } from '../src/outfit/build.js';
import { newRecipe, checkRecipe } from '../src/outfit/recipe.js';
import { PRESET_IDS } from '../src/outfit/presets.js';
import { hasSeams, stitchEdgesOf, PAINT_MAX, STITCHES } from '../src/outfit/families.js';
import { needsBake, bakePart, partLooks, clothScale } from '../src/outfit/bake.js';
import { seamLines, stitchesOn, threadOf, stitchPeriod } from '../src/outfit/stitch.js';
import { frameOf, spotOn, placedAt, sheetOf, sheetMask, sheetNames, paintOf } from '../src/outfit/placed.js';
import { makePicture, pictureId, picturesIn, readPicture, readPictures } from '../src/outfit/picture.js';
import { outfitItem, picturesOfItem, recipeOfItem, placedItem, bakesAny } from '../src/outfit/item.js';
import { readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { parseGlb } from '../src/glb.js';
import { decodePng } from '../src/edit/png.js';
import { specVrm, noSpec, same } from './helpers.mjs';

let SPEC = null, BODY = null;
const body = () => (BODY ??= outfitBody(SPEC ??= specVrm()));
const META = { authors: ['Test'], licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const drawn = (w, h, colour) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(colour(x, y), 4 * (y * w + x)); return { width: w, height: h, data }; };
const kept = async (picture) => { const png = makePicture(picture); return { png, id: await pictureId(png), tile: readPicture(png) }; };
// red top left, green top right, blue bottom left, gold bottom right
const RED = [200, 40, 40], GREEN = [40, 170, 70], BLUE = [40, 60, 200], GOLD = [230, 200, 60];
const QUARTERS = drawn(64, 64, (x, y) => [...(y < 32 ? (x < 32 ? RED : GREEN) : x < 32 ? BLUE : GOLD), 255]);

// a preset on plain grey cloth, with nothing else painted on it
function plain(id, look = {}, values = {}) {
  const r = newRecipe(id);
  r.values = { ...r.values, ...values };
  r.look = { ...r.look, colors: { ...r.look.colors, base: '#808080', trim: '#808080' }, trimWidth: 0, pattern: { type: 'none', scale: 1, image: null }, stripes: null, lace: null, border: null, closure: null, belt: null, bow: null, cuffButtons: null, ...look };
  delete r.look.placket;
  return r;
}
const bakeAll = (r, pictures = null, g = makeGarment(body(), r)) => { const looks = partLooks(r.look, g.parts); return { g, looks, tex: g.parts.map((p, i) => (needsBake(looks[i]) ? bakePart(p, looks[i], { pictures }) : null)) }; };

// the texels of a bake as places on the cloth at rest: visit(rgb offset, corner weights, corners, place, facing, texel's size)
function eachTexel(part, b, visit) {
  const { width: W, height: H, uv } = b, I = part.index, P = part.restCloth, N = part.restClothNormal;
  for (let t = 0; t < I.length; t += 3) {
    const c = [I[t], I[t + 1], I[t + 2]], [ax, ay, bx, by, cx, cy] = c.flatMap((i) => [uv[2 * i] * W, uv[2 * i + 1] * H]);
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.max(ax, bx, cx)); x++) {
      const w0 = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / d, w1 = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / d, w = [w0, w1, 1 - w0 - w1];
      if (Math.min(...w) < 0) continue;
      const at = (A, k) => w[0] * A[3 * c[0] + k] + w[1] * A[3 * c[1] + k] + w[2] * A[3 * c[2] + k];
      visit(3 * (y * W + x), w, c, [at(P, 0), at(P, 1), at(P, 2)], [at(N, 0), at(N, 1), at(N, 2)]);
    }
  }
}
const isRed = (rgb, o) => rgb[o] > 150 && rgb[o + 1] < 80 && rgb[o + 2] < 80;
const near = (rgb, o, c, by = 40) => Math.abs(rgb[o] - c[0]) < by && Math.abs(rgb[o + 1] - c[1]) < by && Math.abs(rgb[o + 2] - c[2]) < by;

test('a look with none of it is painted as before', { skip: noSpec }, () => {
  for (const id of ['tshirt', 'robe', 'pants']) {
    const a = newRecipe(id), b = newRecipe(id);
    b.look = { ...b.look, stitch: null, placed: null, paint: null };
    assert.deepEqual(checkRecipe(b), []);
    const x = bakeAll(a), y = bakeAll(b);
    assert.deepEqual(x.tex.map((t) => t && [t.width, t.height]), y.tex.map((t) => t && [t.width, t.height]));
    x.tex.forEach((t, i) => t && assert.ok(same(t.rgb, y.tex[i].rgb), `${id} ${i}`));
    // thread that is off everywhere is none; an empty list and an empty table of paint too
    assert.equal(needsBake({ ...plain(id).look, stitch: { edges: 'none', seams: 'none' }, placed: [], paint: {} }), false);
  }
});

test('a row of thread runs along each edge at one distance from it, with gaps', { skip: noSpec }, () => {
  for (const [id, part, edge, off] of [['tshirt', 'shell', 'hem', 0.012], ['tshirt', 'shell', 'neck', 0.005], ['skirt', 'skirt', 'hem', 0.012], ['tank', 'shell', 'cuff', 0.005]]) {
    const r = plain(id, { stitch: { edges: 'single', seams: 'none', length: 0.006, color: '#ff0000' } });
    const { g, tex } = bakeAll(r), i = g.parts.findIndex((p) => p.name === part), p = g.parts[i], e = p.edges[edge], b = tex[i];
    let on = 0, all = 0, far = 0;
    eachTexel(p, b, (o, w, c) => {
      const d = w[0] * e[c[0]] + w[1] * e[c[1]] + w[2] * e[c[2]], others = Object.entries(p.edges).filter(([k]) => k !== edge).map(([, q]) => w[0] * q[c[0]] + w[1] * q[c[1]] + w[2] * q[c[2]]);
      if (Math.min(1, ...others) < 0.03) return;
      if (Math.abs(d - off) < 0.0004) { all++; if (isRed(b.rgb, o)) on++; }
      if (d < 0.03 && Math.abs(d - off) > 0.002 && isRed(b.rgb, o)) far++;
    });
    // five parts of thread to two of gap: a stitch and 0.4 of one, its ends round
    assert.ok(on / all > 0.5 && on / all < 0.8, `${id} ${edge}: ${(on / all).toFixed(2)} of its row is thread`);
    assert.ok(far <= all * 0.01, `${id} ${edge}: ${far} texels of thread beside the row`);
  }
});

test('two rows are two, and a trim band has its thread just inside its inner side', { skip: noSpec }, () => {
  const rowsAt = (r) => {
    const { g, tex } = bakeAll(r), p = g.parts[0], e = p.edges.hem, b = tex[0], hits = new Array(40).fill(0);
    eachTexel(p, b, (o, w, c) => { const d = w[0] * e[c[0]] + w[1] * e[c[1]] + w[2] * e[c[2]]; if (d < 0.04 && isRed(b.rgb, o)) hits[Math.floor(d * 1000)]++; });
    const most = Math.max(...hits);
    return hits.map((h, mm) => (h > most * 0.5 ? mm : null)).filter((x) => x !== null);
  };
  const two = rowsAt(plain('tshirt', { stitch: { edges: 'double', seams: 'none', color: '#ff0000' } }));
  assert.ok(two.some((mm) => mm >= 6 && mm <= 7) && two.some((mm) => mm >= 11 && mm <= 12) && !two.includes(9), `rows at ${two} mm`);
  const band = rowsAt(plain('tshirt', { trimWidth: 0.02, colors: { base: '#808080', trim: '#404040' }, stitch: { edges: 'single', seams: 'none', color: '#ff0000' } }));
  assert.ok(band.every((mm) => mm >= 16 && mm <= 18), `on a band of 20 mm at ${band} mm`);
});

test('the thread is its own colour, denim\'s orange, or a shade of the cloth', () => {
  assert.equal(threadOf({ colors: { base: '#808080' }, stitch: { color: '#AbCdEf' } }), '#abcdef');
  assert.equal(threadOf({ colors: { base: '#3a5a86' }, pattern: { type: 'denim' }, stitch: {} }), '#cc8740');
  const light = (h) => parseInt(h.slice(1, 3), 16);
  assert.ok(light(threadOf({ colors: { base: '#202020' } })) > 0x20 && light(threadOf({ colors: { base: '#e0e0e0' } })) < 0xe0);
});

test('a garment has the seams a tailor would sew', { skip: noSpec }, () => {
  const names = (id, values = {}) => { const g = makeGarment(body(), plain(id, {}, values)); return Object.fromEntries(g.parts.filter((p) => p.seams).map((p) => [p.name, seamLines(p).map((l) => l.name).sort().join(', ')])); };
  const sleeved = 'armhole, armhole, shoulder, shoulder, side, side, under the arm, under the arm';
  assert.deepEqual(names('tshirt'), { shell: sleeved });
  assert.deepEqual(names('hoodie'), { shell: sleeved });
  assert.deepEqual(names('tank'), { shell: 'side, side' });
  assert.deepEqual(names('pants'), { shell: 'back, front, inside leg, inside leg, outside leg, outside leg' });
  assert.deepEqual(names('dress'), { shell: sleeved, skirt: 'side, side' });
  assert.deepEqual(names('skirt', { pleats: 0 }), { skirt: 'side, side' });
  assert.deepEqual(names('skirt', { pleats: 12 }), {});
  assert.deepEqual(names('socks'), {});
  // what the library says of a kind agrees with what its cloth has
  for (const id of PRESET_IDS) {
    const r = plain(id, { stitch: { edges: 'single', seams: 'single' } }), g = makeGarment(body(), r), looks = partLooks(r.look, g.parts);
    assert.equal(hasSeams(r.family, r.style, r.values), looks.some((l, i) => l.stitch && (l.stitch.sewn?.length || (g.parts[i].seams && seamLines(g.parts[i]).length))), `${id}: seams`);
    const at = new Set(looks.flatMap((l) => l.stitch?.at || []));
    for (const e of at) assert.ok(stitchEdgesOf(r.family, r.style, r.values).includes(e) || e === 'front', `${id}: ${e}`);
    for (const e of stitchEdgesOf(r.family, r.style, r.values)) assert.ok(at.has(e), `${id}: nothing sewn at ${e}`);
  }
});

test('a side seam runs down the side, straight, and meets the seam under the arm at the armhole', { skip: noSpec }, () => {
  for (const [id, values] of [['tshirt', {}], ['tshirt', { sleeve: 0.08 }], ['dress', {}], ['hoodie', {}], ['jacket', {}], ['longsleeve', {}]]) {
    const p = makeGarment(body(), plain(id, {}, values)).parts[0], P = p.restCloth, lines = seamLines(p);
    const at = (l) => { // the line's places on the cloth: where a triangle's edge crosses it
      const out = [];
      for (let t = 0; t < p.index.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const i = p.index[t + a], j = p.index[t + b];
        if (l.room[i] <= 0 || l.room[j] <= 0 || (l.f[i] < 0) === (l.f[j] < 0)) continue;
        const k = l.f[i] / (l.f[i] - l.f[j]); out.push([0, 1, 2].map((c) => P[3 * i + c] + (P[3 * j + c] - P[3 * i + c]) * k));
      }
      return out;
    };
    for (const s of [0, 1]) {
      const side = at(lines.filter((l) => l.name === 'side')[s]).sort((a, b) => a[1] - b[1]), arm = at(lines.filter((l) => l.name === 'under the arm')[s]).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0])), top = side[side.length - 1];
      assert.ok(side.length > 8 && arm.length > 2, `${id}: ${side.length} and ${arm.length} places`);
      for (let i = 1; i < side.length; i++) assert.ok(Math.abs(side[i][2] - side[i - 1][2]) < 0.012 + 0.6 * (side[i][1] - side[i - 1][1]), `${id}: the side jumps at ${side[i].map((x) => x.toFixed(3))}`);
      assert.ok(Math.hypot(...top.map((x, k) => x - arm[0][k])) < 0.035, `${id}: ${top.map((x) => x.toFixed(3))} and ${arm[0].map((x) => x.toFixed(3))}`);
    }
    // round the armhole goes a whole number of stitches
    const st = stitchesOn(p, { colors: { base: '#808080' }, stitch: { edges: 'none', seams: 'single', length: 0.004 } }, { line: () => null, past: () => ({ band: 0, from: 0 }) });
    for (const ring of st.seams.filter((l) => l.turn)) { const n = ring.turn / ring.period; assert.ok(Math.abs(n - Math.round(n)) < 1e-9 && Math.abs(ring.period / stitchPeriod('single', 0.004) - 1) < 0.05); assert.ok(ring.turn > 0.25 && ring.turn < 0.8, `${id}: an armhole of ${ring.turn.toFixed(2)} m`); }
  }
});

test('a picture lies where it was put, upright and the right way round, and only there', { skip: noSpec }, async () => {
  const pic = await kept(QUARTERS), g = makeGarment(body(), plain('tshirt')), p = g.parts[0], P = p.restCloth, N = p.restClothNormal;
  const nearest = (want, dir) => { let b = -1, d = 9; for (let i = 0; i < p.count; i++) { if (N[3 * i] * dir[0] + N[3 * i + 1] * dir[1] + N[3 * i + 2] * dir[2] < 0.7) continue; const e = Math.hypot(P[3 * i] - want[0], P[3 * i + 1] - want[1], P[3 * i + 2] - want[2]); if (e < d) { d = e; b = i; } } return [P.slice(3 * b, 3 * b + 3), N.slice(3 * b, 3 * b + 3)]; };
  // across: which way is the onlooker's right; up: which way is up
  for (const [name, want, dir, across, up] of [['front', [0, 1.12, 0.2], [0, 0, 1], [1, 0, 0], [0, 1, 0]], ['back', [0, 1.15, -0.2], [0, 0, -1], [-1, 0, 0], [0, 1, 0]], ['left sleeve', [0.22, 1.25, 0.1], [0, 0, 1], [0, 1, 0], [-1, 0, 0]], ['right sleeve', [-0.22, 1.25, 0.1], [0, 0, 1], [0, -1, 0], [1, 0, 0]]]) {
    const [at, n] = nearest(want, dir), spot = spotOn(at, n, g.landmarks), width = name.includes('sleeve') ? 0.06 : 0.12, r = plain('tshirt', { placed: [{ image: pic.id, ...spot, width }] });
    assert.deepEqual(checkRecipe(r), []);
    const { tex } = bakeAll(r, { [pic.id]: pic.tile }), c = [0, 0, 0, 0], sum = [0, 1, 2, 3].map(() => [0, 0, 0]);
    let area = 0;
    eachTexel(p, tex[0], (o, w, i, q, m) => {
      const k = [RED, GREEN, BLUE, GOLD].findIndex((x) => near(tex[0].rgb, o, x, 25));
      if (k < 0) return;
      c[k]++; for (let a = 0; a < 3; a++) sum[k][a] += q[a];
      area = Math.max(area, Math.hypot(q[0] - spot.at[0], q[1] - spot.at[1]));
      assert.ok(m[2] * dir[2] > 0, `${name}: it shows on the other side too`);
    });
    const mean = sum.map((s, k) => s.map((x) => x / c[k])), dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0), way = (a, b, v) => dot(mean[a].map((x, k) => x - mean[b][k]), v);
    assert.ok(c.every((x) => x > 100), `${name}: ${c}`);
    assert.ok(way(1, 0, across) > width * 0.3 && way(3, 2, across) > width * 0.3, `${name}: left and right`);
    assert.ok(way(0, 2, up) > width * 0.3 && way(1, 3, up) > width * 0.3, `${name}: up and down`);
    assert.ok(area < width * 0.75, `${name}: it reaches ${area.toFixed(3)} m`);
    // the picture is found again where it lies, and not beside it
    assert.equal(placedAt(r.look.placed, [...at], [...n]), 0);
    assert.equal(placedAt(r.look.placed, [at[0], at[1] - width, at[2]], [...n]), -1);
  }
});

test('a picture turns the way a clock\'s hand goes, exactly', () => {
  for (const turn of [-180, -135, -90, -31, 0, 0.5, 45, 90, 137, 180]) {
    const f = frameOf({ at: [0, 1, 0], facing: [0, 0, 2], up: [0, 1, 0], width: 0.2, turn }), a = (turn * Math.PI) / 180;
    assert.ok(Math.hypot(f.up[0] - Math.sin(a), f.up[1] - Math.cos(a), f.right[0] - Math.cos(a), f.right[1] + Math.sin(a)) < 1e-12, `${turn}`);
  }
  // facing straight up, up is a way on the cloth still
  const f = frameOf({ at: [0, 1, 0], facing: [0, 1, 0], up: [0, 1, 0], width: 0.2 });
  assert.ok(Math.abs(Math.hypot(...f.up) - 1) < 1e-12 && Math.abs(f.up[1]) < 1e-12);
});

test('a sheet shows every part flat at one size, apart from each other, with its names', { skip: noSpec }, () => {
  for (const id of PRESET_IDS) {
    const g = makeGarment(body(), plain(id)), s = sheetOf(g.parts, clothScale);
    assert.equal(s.size, PAINT_MAX.sheet);
    assert.deepEqual(s.places.map((p) => p.part), g.parts.map((p) => p.name));
    for (const p of s.places) assert.ok(p.x > 0 && p.y > 0 && p.x + p.w < s.size && p.y + p.h < s.size, `${id} ${p.part} lies off the sheet`);
    for (const a of s.places) for (const b of s.places) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${id}: ${a.part} over ${b.part}`);
    assert.ok(Math.max(...s.places.map((p) => Math.max(p.x + p.w, p.y + p.h))) > s.size * 0.9, `${id}: the sheet is left empty`);
    assert.deepEqual(s, sheetOf(makeGarment(body(), plain(id)).parts, clothScale));
  }
  const g = makeGarment(body(), plain('dress')), names = sheetNames(g.parts, sheetOf(g.parts, clothScale), g.landmarks).map((n) => n.text).sort();
  // (the bodice's back is cut open down its middle, the skirt's is whole)
  assert.deepEqual(names, ['Back', 'Back', 'Back', 'Front', 'Front', 'Left sleeve', 'Right sleeve']);
  const of = (preset) => { const q = makeGarment(body(), plain(preset)), s = sheetOf(q.parts, clothScale), mask = sheetMask(q.parts, s); return sheetNames(q.parts, s, q.landmarks).map((n) => { assert.equal(mask[Math.round(n.y - 14) * s.size + Math.round(n.x)], 0, `${preset} ${n.text}: over the cloth, not on it`); return n.text; }).sort().join(', '); };
  assert.equal(of('tshirt'), 'Back, Back, Front, Left sleeve, Right sleeve');
  // open down its front: named on each half; the small pieces of a boot and a glove have no name
  assert.equal(of('robe'), 'Back, Back, Back, Front, Front, Front, Front, Left sleeve, Right sleeve');
  assert.equal(of('boots'), 'Left, Left, Left, Right, Right, Right');
  assert.equal(of('gloves'), 'Left, Left, Right, Right');
});

test('what is painted on a sheet comes out on the cloth it was painted on', { skip: noSpec }, async () => {
  const r = plain('dress'), g = makeGarment(body(), r), s = sheetOf(g.parts, clothScale), W = 1024, k = W / s.size;
  // red on everything that is the dress's front, painted with a wide brush that goes past its edges; the rest is clear
  const mask = sheetMask(g.parts, { size: W, places: s.places.map((p) => ({ ...p, x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k })) });
  const skirt = s.places.find((p) => p.part === 'skirt'), x0 = (skirt.x + skirt.w * 0.15) * k, x1 = (skirt.x + skirt.w * 0.35) * k;
  const inSkirt = (x, y) => x > x0 && x < x1 && y > (skirt.y - 20) * k && y < (skirt.y + skirt.h + 20) * k;
  const paint = paintOf(g.parts, s, drawn(W, W, (x, y) => (inSkirt(x, y) ? [255, 0, 0, 255] : [0, 0, 0, 0])));
  assert.deepEqual(Object.keys(paint), ['skirt']);
  assert.ok(mask.some((m) => m === 1) && mask.some((m) => m === 2));
  const id = await pictureId(paint.skirt.png);
  r.look.paint = { skirt: { image: id, rect: paint.skirt.rect } };
  assert.deepEqual(checkRecipe(r), []);
  const { tex, looks } = bakeAll(r, { [id]: readPicture(paint.skirt.png, { large: true }) }, g), i = g.parts.findIndex((p) => p.name === 'skirt');
  assert.equal(looks[1 - i].paint, null);
  assert.equal(tex[1 - i], null);
  let front = 0, all = 0, back = 0;
  eachTexel(g.parts[i], tex[i], (o, w, c, q, n) => { const red = isRed(tex[i].rgb, o); if (n[2] > 0.85) { all++; if (red) front++; } if (n[2] < 0 && red) back++; });
  assert.ok(front > all * 0.99, `${front} of ${all} texels of the front`);
  assert.equal(back, 0);
  // nothing painted is no paint, and a sheet of another shape is refused
  assert.deepEqual(paintOf(g.parts, s, drawn(64, 64, () => [0, 0, 0, 0])), {});
  assert.throws(() => paintOf(g.parts, s, drawn(64, 32, () => [0, 0, 0, 0])), /as wide as it is high/);
});

test('a garment is known to be painted before it is built', () => {
  const pic = { image: '0123456789ab' }, spot = { ...pic, at: [0, 1, 0], facing: [0, 0, 1], up: [0, 1, 0], width: 0.1 };
  for (const look of [{ stitch: { edges: 'none', seams: 'single' } }, { placed: [spot] }, { paint: { skirt: { ...pic, rect: [0, 0, 1, 1] } } }]) assert.equal(bakesAny(plain('skirt', look)), true, JSON.stringify(look));
  for (const look of [{ stitch: null }, { stitch: { edges: 'none', seams: 'none' } }, { placed: [] }, { paint: {} }]) assert.equal(bakesAny(plain('skirt', look)), false, JSON.stringify(look));
  // a hat takes no thread, but a picture and paint
  assert.equal(needsBake(partLooks(plain('beanie', { stitch: { edges: 'single', seams: 'single' } }).look, [{ name: 'hat', edges: {}, frame: null }])[0]), false);
});

test('an item keeps every picture its look paints with, and is made again from itself', { skip: noSpec }, async () => {
  const a = await kept(QUARTERS), b = await kept(drawn(40, 80, (x) => [x * 6, 20, 200, 255]));
  const base = plain('dress'), g = makeGarment(body(), base), s = sheetOf(g.parts, clothScale);
  const paint = paintOf(g.parts, s, drawn(2048, 2048, (x, y) => [(x * 7 + y) % 256, (x ^ y) % 256, y % 256, x % 3 ? 255 : 90])), pictures = { [a.id]: a.png, [b.id]: b.png };
  base.look.pattern = { type: 'image', scale: 1, image: a.id };
  base.look.placed = [{ image: b.id, at: [0, 1.12, 0.1], facing: [0, 0, 1], up: [0, 1, 0], width: 0.1, turn: 20 }, { image: a.id, at: [0, 0.6, 0.3], facing: [0, 0, 1], up: [0, 1, 0], width: 0.2 }];
  base.look.stitch = { edges: 'double', seams: 'single', length: 0.004 };
  base.look.paint = {};
  for (const [name, p] of Object.entries(paint)) { const id = await pictureId(p.png); pictures[id] = p.png; base.look.paint[name] = { image: id, rect: p.rect }; const d = decodePng(p.png); assert.ok(Math.max(d.width, d.height) <= PAINT_MAX.side && p.png.length <= PAINT_MAX.bytes, `${name}: ${d.width} × ${d.height}, ${p.png.length} bytes`); }
  const ids = picturesIn(base.look).map((p) => p.id);
  assert.equal(ids.length, 4);
  assert.deepEqual(Object.keys(readPictures(pictures, base.look)).sort(), [...ids].sort());
  assert.deepEqual(readPictures(pictures, { pattern: { type: 'none' } }), {}, 'of a look, only what it paints with');
  assert.throws(() => readPictures(pictures), /./, 'paint is larger than a picture that repeats may be');
  assert.equal(bakesAny(base), true);
  const spec = parseGlb(specVrm()), made = await outfitItem(spec, base, { body: body(), meta: META, pictures });
  assert.deepEqual((await checkItem(made.bytes)).problems?.filter((p) => p.severity === 'error') ?? [], []);
  const item = await readItem(made.bytes), back = await picturesOfItem(item);
  assert.deepEqual(Object.keys(back).sort(), [...ids].sort());
  for (const id of ids) assert.ok(same(back[id], pictures[id]));
  assert.deepEqual((await recipeOfItem(item)).recipe.look, base.look);
  // moved on her, it is made again with all of it
  const moved = await placedItem(spec, made.bytes, { move: [0, 0.01, 0] }, { body: body() });
  assert.deepEqual(Object.keys(await picturesOfItem(moved.item)).sort(), [...ids].sort());
  assert.deepEqual((await recipeOfItem(moved.item)).recipe.look, base.look);
  // a picture that isn't the one its id names, or is missing, is refused
  await assert.rejects(outfitItem(spec, base, { body: body(), meta: META, pictures: { ...pictures, [b.id]: a.png } }), /not the one that id names/);
  await assert.rejects(outfitItem(spec, base, { body: body(), meta: META, pictures: { [a.id]: a.png } }), /was not given/);
});

test('a recipe says what is wrong with its thread, its pictures and its paint', () => {
  const wrong = (look) => checkRecipe(plain('tshirt', look)).map((f) => f.where), pic = { image: '0123456789ab', at: [0, 1, 0], facing: [0, 0, 1], up: [0, 1, 0], width: 0.1 };
  for (const kind of STITCHES) assert.deepEqual(wrong({ stitch: { edges: kind, seams: 'none' } }), []);
  assert.deepEqual(wrong({ stitch: { edges: 'cross', seams: 'none' } }), ['/look/stitch/edges']);
  assert.deepEqual(wrong({ stitch: { edges: 'single', seams: 'none', length: 0.1 } }), ['/look/stitch/length']);
  assert.deepEqual(wrong({ placed: [pic, { ...pic, facing: [0, 0, 0] }] }), ['/look/placed/1/facing']);
  assert.deepEqual(wrong({ placed: [{ ...pic, width: 3 }] }), ['/look/placed/0/width']);
  assert.ok(wrong({ placed: new Array(13).fill(pic) }).includes('/look/placed'));
  assert.deepEqual(wrong({ paint: { shell: { image: pic.image, rect: [0.5, 0, 0.2, 1] } } }), ['/look/paint/shell/rect']);
  assert.ok(wrong({ paint: { '../x': { image: pic.image, rect: [0, 0, 1, 1] } } }).length > 0);
});
