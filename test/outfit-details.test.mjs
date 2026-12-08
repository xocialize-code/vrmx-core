// Painted details (src/outfit/bake.js, build.js detailFrame): each part's distance from each of its edges, where a
// garment's details go, the look's closure, belt and bow in the recipe, and where the bake paints them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  EDGES, CLOSURES, DETAILS_OF, detailsOf, PRESET_IDS, SPEC_LANDMARKS,
  newRecipe, checkRecipe, fromLegacy, toLegacy, outfitBody, makeGarment, detailFrame,
  needsBake, closureOf, bakePart, encodePng, DETAIL_TEXEL, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

let SPEC, BODY;
const body = () => (BODY ??= outfitBody(SPEC ??= specVrm()));
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb)).digest('hex').slice(0, 16);

// Every texel of a baked part with the place on the cloth it shows: fn({ x, y, z, nz, rgb: [r, g, b] }).
function eachTexel(part, b, fn) {
  const I = part.index, P = part.restCloth, N = part.restNormal, uv = b.uv, W = b.width, H = b.height;
  for (let t = 0; t < I.length; t += 3) {
    const [a, bb, c] = [I[t], I[t + 1], I[t + 2]];
    const A = [uv[2 * a] * W, uv[2 * a + 1] * H], B = [uv[2 * bb] * W, uv[2 * bb + 1] * H], C = [uv[2 * c] * W, uv[2 * c + 1] * H];
    const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    if (Math.abs(d) < 1e-12) continue;
    for (let y = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); y <= Math.min(H - 1, Math.floor(Math.max(A[1], B[1], C[1]))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); x <= Math.min(W - 1, Math.floor(Math.max(A[0], B[0], C[0]))); x++) {
        const w0 = ((B[1] - C[1]) * (x + 0.5 - C[0]) + (C[0] - B[0]) * (y + 0.5 - C[1])) / d;
        const w1 = ((C[1] - A[1]) * (x + 0.5 - C[0]) + (A[0] - C[0]) * (y + 0.5 - C[1])) / d;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const at = (k, arr) => w0 * arr[3 * a + k] + w1 * arr[3 * bb + k] + w2 * arr[3 * c + k];
        const o = (y * W + x) * 3;
        fn({ x: at(0, P), y: at(1, P), z: at(2, P), nz: at(2, N), rgb: [b.rgb[o], b.rgb[o + 1], b.rgb[o + 2]] });
      }
    }
  }
}
// the texels a test asks for, and how many of them are within `tol` of a colour (times a shade)
function count(part, b, where, colour, { shade = 1, tol = 6 } = {}) {
  const want = colour.map((v) => v * shade);
  let all = 0, hit = 0;
  eachTexel(part, b, (q) => {
    if (!where(q)) return;
    all++;
    if (Math.max(...q.rgb.map((v, k) => Math.abs(v - want[k]))) <= tol) hit++;
  });
  return { all, hit };
}

test('the vocabulary: closures, the details each family takes, the edges', () => {
  assert.deepEqual([...CLOSURES], ['buttons', 'double', 'zip']);
  assert.deepEqual([...EDGES], ['neck', 'cuff', 'hem', 'front', 'waist', 'side', 'sole']);
  assert.deepEqual(Object.keys(DETAILS_OF), ['top', 'outer', 'dress', 'skirt', 'legs']);
  assert.deepEqual([...detailsOf('dress')], ['closure', 'belt', 'bow']);
  assert.deepEqual([...detailsOf('outer')], ['closure', 'belt']);
  assert.deepEqual([...detailsOf('socks')], []);
  assert.equal(OUTFIT_BAKE_VERSION, 2);
});

test('a look\'s closure, belt and bow check clean; a wrong one is refused in words', () => {
  const r = newRecipe('shirt');
  assert.deepEqual(r.look.closure, { type: 'buttons', color: '#c9d4e2' });
  assert.equal(r.look.belt, null);
  assert.equal(r.look.bow, null);
  assert.equal('placket' in r.look, false);
  assert.deepEqual(checkRecipe(r), []);
  const ok = newRecipe('dress', { look: { closure: { type: 'zip', color: '#ffffff' }, belt: { color: '#000000', width: 0.03, buckle: null }, bow: '#ff0000' } });
  assert.deepEqual(checkRecipe(ok), []);
  const bad = (look) => checkRecipe(newRecipe('dress', { look })).map((f) => f.where);
  assert.ok(bad({ closure: { type: 'velcro', color: '#ffffff' } }).some((w) => w.startsWith('/look/closure')));
  assert.ok(bad({ closure: { type: 'zip' } }).some((w) => w.startsWith('/look/closure')));
  assert.ok(bad({ belt: { color: '#000000', width: 0.5 } }).some((w) => w.startsWith('/look/belt')));
  assert.ok(bad({ belt: { color: 'black', width: 0.03 } }).some((w) => w.startsWith('/look/belt')));
  assert.ok(bad({ bow: 'red' }).some((w) => w.startsWith('/look/bow')));
});

test('a kept recipe\'s placket is read as a button strip in the trim colour; a closure, even none, replaces it', () => {
  const colors = { base: '#ffffff', pattern: '#000000', trim: '#123456' };
  assert.deepEqual(closureOf({ colors, placket: true }), { type: 'buttons', color: '#123456' });
  assert.equal(closureOf({ colors, placket: false }), null);
  assert.equal(closureOf({ colors, placket: true, closure: null }), null);
  assert.deepEqual(closureOf({ colors, placket: true, closure: { type: 'zip', color: '#aaaaaa' } }), { type: 'zip', color: '#aaaaaa' });
  assert.equal(closureOf({ colors }), null);
  // a recipe written before closures had kinds still checks clean, and still asks for its buttons
  const old = newRecipe('longsleeve');
  delete old.look.closure; delete old.look.belt;
  old.look.placket = true;
  assert.deepEqual(checkRecipe(old), []);
  assert.equal(closureOf(old.look).type, 'buttons');
  // the first generator's placket comes in as one and goes back as one
  const legacy = toLegacy(newRecipe('shirt'));
  assert.equal(legacy.placket, true);
  assert.equal(closureOf(fromLegacy(legacy).look).type, 'buttons');
  assert.equal(toLegacy(newRecipe('dress', { look: { closure: { type: 'zip', color: '#ffffff' } } })).placket, false);
});

test('a detail on an otherwise flat look needs a bake', () => {
  const flat = { colors: { base: '#112233', pattern: '#ffffff', trim: '#112233' }, trimWidth: 0.01, pattern: { type: 'none', scale: 1, image: null } };
  assert.equal(needsBake(flat), false);
  assert.equal(needsBake({ ...flat, closure: { type: 'buttons', color: '#ffffff' } }), true);
  assert.equal(needsBake({ ...flat, belt: { color: '#000000', width: 0.03, buckle: null } }), true);
  assert.equal(needsBake({ ...flat, bow: '#ff0000' }), true);
  assert.equal(needsBake({ ...flat, placket: true }), true);
  assert.equal(needsBake({ ...flat, closure: null, belt: null, bow: null }), false);
});

test('every part says how far in each vertex is from each of its edges; the trim is the least of them', { skip: noSpec }, () => {
  const expect = {
    tshirt: [['hem', 'neck', 'cuff']], tank: [['hem', 'neck', 'cuff']], jacket: [['hem', 'neck', 'cuff', 'front']],
    robe: [['waist', 'neck', 'cuff', 'front'], ['hem', 'waist', 'front']], dress: [['waist', 'neck', 'cuff'], ['hem', 'waist']],
    apron: [['neck', 'side'], ['hem', 'waist', 'side']], pants: [['waist', 'hem']], skirt: [['hem', 'waist']], socks: [['cuff']],
    shoes: [['cuff', 'sole']], gloves: [['cuff']], beanie: [['hem']], witchhat: [['hem']], headband: [['hem']],
  };
  for (const id of PRESET_IDS) {
    const g = makeGarment(body(), newRecipe(id));
    g.parts.forEach((part, pi) => {
      const names = Object.keys(part.edges);
      assert.ok(names.length > 0 && names.every((n) => EDGES.includes(n)), `${id} ${part.name}: ${names}`);
      if (expect[id]) assert.deepEqual(names, expect[id][pi], `${id} ${part.name}`);
      for (const n of names) assert.equal(part.edges[n].length, part.count);
      for (let i = 0; i < part.count; i++) {
        const least = Math.min(1, ...names.map((n) => part.edges[n][i]));
        assert.equal(Math.fround(least), part.trim[i], `${id} ${part.name} vertex ${i}`);
      }
      assert.equal(part.restCloth.length, part.count * 3);
      assert.ok(Object.isFrozen(part.frame));
    });
  }
  // a closed jacket has no front edge
  assert.equal('front' in makeGarment(body(), newRecipe('jacket', { values: { open: 0 } })).parts[0].edges, false);
});

test('where a garment\'s details go: under its neckline, down to its hem, at its waist', () => {
  const L = SPEC_LANDMARKS;
  const shirt = detailFrame(newRecipe('shirt'), L);
  // a V neck 0.22 deep: its lowest point is under the neck's base, above the underbust
  assert.ok(shirt.frontTop < L.neckBaseY - 0.03 && shirt.frontTop > L.underbustY, `${shirt.frontTop}`);
  assert.ok(Math.abs(shirt.bowY - (shirt.frontTop - 0.018)) < 1e-9);
  assert.ok(Math.abs(shirt.beltY - (L.waistY - 0.02)) < 1e-9);
  assert.ok(shirt.frontBottom < L.waistY && shirt.frontBottom > L.crotchY);
  // a deeper neckline takes the bow and the first button down with it
  const deep = detailFrame(newRecipe('shirt', { values: { neckDepth: 0.9 } }), L);
  assert.ok(deep.frontTop < shirt.frontTop - 0.1);
  // a dress's closure runs to its skirt's hem; a jacket has no bow, and its lapels start at the underbust
  const dress = detailFrame(newRecipe('dress'), L);
  assert.ok(dress.frontBottom < L.kneeY + 0.2 && dress.bowY !== undefined);
  const jacket = detailFrame(newRecipe('jacket'), L);
  assert.equal(jacket.bowY, undefined);
  assert.equal(jacket.lapelY, L.underbustY);
  // a skirt and trousers hang a belt under their top; socks take nothing
  const skirt = detailFrame(newRecipe('skirt'), L), pants = detailFrame(newRecipe('pants'), L);
  assert.ok(skirt.beltTop > L.highHipY - 0.02 && skirt.beltTop < L.waistY + 0.02 && skirt.beltY === undefined);
  assert.ok(pants.beltTop > L.highHipY - 0.02 && pants.frontTop === undefined);
  assert.deepEqual(detailFrame(newRecipe('socks'), L), {});
});

test('buttons: a strip down the front, whole buttons in the closure\'s colour, none on the trim', { skip: noSpec }, () => {
  const r = newRecipe('shirt', { look: { closure: { type: 'buttons', color: '#aa2211' } } });
  const part = makeGarment(body(), r).parts[0];
  const b = bakePart(part, r.look);
  assert.equal(b.texel, DETAIL_TEXEL);
  assert.equal(`${b.width}x${b.height}`, '1024x512');
  const f = part.frame, btn = rgbOf('#aa2211'), base = rgbOf(r.look.colors.base);
  const top = f.frontTop - Math.max(0.028, r.look.trimWidth + 0.006 + 0.008), pitch = 0.075;
  const last = Math.floor((top - (f.frontBottom + r.look.trimWidth + 0.006 + 0.008)) / pitch);
  assert.ok(last >= 3, `${last + 1} buttons`);
  for (let k = 0; k <= last; k++) {
    const cy = top - k * pitch;
    const mid = count(part, b, (q) => q.nz > 0.5 && Math.hypot(q.x, q.y - cy) < 0.0025, btn);
    assert.ok(mid.all >= 4 && mid.hit === mid.all, `button ${k}: ${mid.hit}/${mid.all}`);
  }
  // one button further down would be on the hem's trim: there is none
  const past = count(part, b, (q) => q.nz > 0.5 && Math.hypot(q.x, q.y - (top - (last + 1) * pitch)) < 0.0025, btn);
  assert.equal(past.hit, 0);
  // between two buttons the strip is the cloth, a little darker; beside the strip the cloth keeps its colour
  const cy = top - 0.5 * pitch;
  const strip = count(part, b, (q) => q.nz > 0.5 && Math.abs(q.x) < 0.009 && Math.abs(q.y - cy) < 0.01, base, { shade: 0.93 });
  assert.ok(strip.all > 50 && strip.hit === strip.all, `strip ${strip.hit}/${strip.all}`);
  const beside = count(part, b, (q) => q.nz > 0.5 && Math.abs(Math.abs(q.x) - 0.035) < 0.01 && Math.abs(q.y - cy) < 0.01, base);
  assert.ok(beside.all > 50 && beside.hit === beside.all, `beside ${beside.hit}/${beside.all}`);
  // nothing on the back
  const back = count(part, b, (q) => q.nz < -0.5 && Math.abs(q.x) < 0.012 && Math.abs(q.y - cy) < 0.02, base);
  assert.ok(back.all > 50 && back.hit === back.all, `back ${back.hit}/${back.all}`);
});

test('two rows of buttons and a zip', { skip: noSpec }, () => {
  const two = newRecipe('longsleeve', { look: { closure: { type: 'double', color: '#e0b23a' }, trimWidth: 0 } });
  let part = makeGarment(body(), two).parts[0], b = bakePart(part, two.look);
  const gold = rgbOf('#e0b23a'), top = part.frame.frontTop - 0.028;
  for (const side of [-1, 1]) {
    const c = count(part, b, (q) => q.nz > 0.4 && Math.hypot(q.x - side * 0.032, q.y - top) < 0.0025, gold);
    assert.ok(c.all >= 4 && c.hit === c.all, `side ${side}: ${c.hit}/${c.all}`);
  }
  assert.equal(count(part, b, (q) => q.nz > 0.4 && Math.hypot(q.x, q.y - top) < 0.004, gold).hit, 0);
  // a zip: teeth down the middle in the closure's colour (two tones of it), from the neckline to the hem
  const zip = newRecipe('longsleeve', { look: { closure: { type: 'zip', color: '#d0d0d0' }, trimWidth: 0 } });
  part = makeGarment(body(), zip).parts[0]; b = bakePart(part, zip.look);
  const f = part.frame;
  let teeth = 0, light = 0, dark = 0;
  eachTexel(part, b, (q) => {
    if (!(q.nz > 0.5 && Math.abs(q.x) < 0.0015 && q.y < f.frontTop - 0.04 && q.y > f.frontBottom + 0.01)) return;
    teeth++;
    const v = q.rgb[0] / 0xd0;
    assert.ok(q.rgb[0] === q.rgb[1] && v > 0.76 && v < 1.01, `${q.rgb}`);
    if (v > 0.95) light++; else if (v < 0.83) dark++;
  });
  assert.ok(teeth > 200 && light > teeth * 0.1 && dark > teeth * 0.1, `${teeth} teeth texels, ${light} light, ${dark} dark`);
});

test('an open front: buttons along the wearer\'s left edge, under the lapels; a zip along both edges', { skip: noSpec }, () => {
  const r = newRecipe('jacket', { look: { closure: { type: 'buttons', color: '#e0b23a' } } });
  const part = makeGarment(body(), r).parts[0];
  assert.ok(part.edges.front);
  const b = bakePart(part, r.look), gold = rgbOf('#e0b23a');
  const left = count(part, b, (q) => q.x > 0, gold, { tol: 12 }), right = count(part, b, (q) => q.x < 0, gold, { tol: 12 });
  assert.ok(left.hit > 40, `${left.hit} button texels on the left`);
  assert.equal(right.hit, 0);
  // all of them under where the lapels start, and off the trim along the edge
  let high = 0;
  eachTexel(part, b, (q) => { if (Math.max(...q.rgb.map((v, k) => Math.abs(v - gold[k]))) <= 12 && q.y > part.frame.lapelY) high++; });
  assert.equal(high, 0);
  const two = newRecipe('jacket', { look: { closure: { type: 'double', color: '#e0b23a' } } });
  const b2 = bakePart(part, two.look);
  assert.ok(count(part, b2, (q) => q.x < 0, gold, { tol: 12 }).hit > 40);
});

test('a belt: a band round the waist in its colour, a buckle at a closed front', { skip: noSpec }, () => {
  const belt = { color: '#3b2a20', width: 0.03, buckle: '#d9b44a' };
  const r = newRecipe('longsleeve', { look: { belt } });
  const part = makeGarment(body(), r).parts[0], b = bakePart(part, r.look);
  const y = part.frame.beltY, brown = rgbOf(belt.color), gold = rgbOf(belt.buckle), base = rgbOf(r.look.colors.base);
  const band = count(part, b, (q) => Math.abs(q.y - y) < 0.011 && Math.abs(q.x) > 0.03, brown);
  assert.ok(band.all > 2000 && band.hit === band.all, `band ${band.hit}/${band.all}`);
  const above = count(part, b, (q) => Math.abs(q.y - (y + 0.03)) < 0.008 && Math.abs(q.x) > 0.03, base);
  assert.ok(above.all > 1000 && above.hit === above.all, `above ${above.hit}/${above.all}`);
  // the buckle's frame: its two sides, at the front only
  const frame = count(part, b, (q) => q.nz > 0.5 && Math.abs(Math.abs(q.x) - 0.0158) < 0.001 && Math.abs(q.y - y) < 0.012, gold);
  assert.ok(frame.all > 20 && frame.hit === frame.all, `buckle ${frame.hit}/${frame.all}`);
  assert.equal(count(part, b, (q) => q.nz < 0, gold).hit, 0);
  // trousers and a skirt hang it just under their top edge
  for (const id of ['pants', 'skirt']) {
    const g = newRecipe(id, { look: { belt: { ...belt, buckle: null }, pattern: { type: 'none', scale: 1, image: null } } });
    const p = makeGarment(body(), g).parts[0], bk = bakePart(p, g.look);
    const mid = p.frame.beltTop - 0.004 - 0.015;
    const c = count(p, bk, (q) => Math.abs(q.y - mid) < 0.011, brown);
    assert.ok(c.all > 2000 && c.hit === c.all, `${id} ${c.hit}/${c.all}`);
  }
  // an open jacket has the band and no buckle
  const j = newRecipe('jacket', { look: { belt } });
  const jp = makeGarment(body(), j).parts[0], jb = bakePart(jp, j.look);
  assert.ok(count(jp, jb, (q) => Math.abs(q.y - jp.frame.beltY) < 0.011, brown).hit > 2000);
  assert.equal(count(jp, jb, () => true, gold).hit, 0);
});

test('a bow under the neckline, and a dress\'s details across its bodice and its skirt', { skip: noSpec }, () => {
  const r = newRecipe('dress', { look: { closure: { type: 'buttons', color: '#fcd5ce' }, belt: { color: '#401018', width: 0.04, buckle: null }, bow: '#2244aa' } });
  const g = makeGarment(body(), r);
  const [bodice, skirt] = g.parts;
  const bb = bakePart(bodice, r.look), sb = bakePart(skirt, r.look);
  const f = bodice.frame, blue = rgbOf('#2244aa'), btn = rgbOf('#fcd5ce'), dark = rgbOf('#401018');
  // the knot (a little darker than the ribbon), a loop to each side, a tail below
  const knot = count(bodice, bb, (q) => q.nz > 0.4 && Math.abs(q.x) < 0.006 && Math.abs(q.y - f.bowY) < 0.006, blue, { shade: 0.86 });
  assert.ok(knot.all > 20 && knot.hit === knot.all, `knot ${knot.hit}/${knot.all}`);
  for (const side of [-1, 1]) {
    const loop = count(bodice, bb, (q) => q.nz > 0.4 && Math.abs(q.x - side * 0.03) < 0.004 && Math.abs(q.y - f.bowY) < 0.008, blue, { shade: 0.9, tol: 30 });
    assert.ok(loop.all > 10 && loop.hit === loop.all, `loop ${side}: ${loop.hit}/${loop.all}`);
  }
  const tail = count(bodice, bb, (q) => q.nz > 0.4 && Math.abs(Math.abs(q.x) - 0.018) < 0.003 && Math.abs(q.y - (f.bowY - 0.04)) < 0.004, blue, { shade: 0.94 });
  assert.ok(tail.all > 10 && tail.hit === tail.all, `tail ${tail.hit}/${tail.all}`);
  // the skirt carries the buttons on down, and the belt crosses its top
  let skirtButtons = 0;
  eachTexel(skirt, sb, (q) => { if (q.nz > 0.5 && Math.abs(q.x) < 0.003 && Math.max(...q.rgb.map((v, k) => Math.abs(v - btn[k]))) <= 6) skirtButtons++; });
  assert.ok(skirtButtons > 100, `${skirtButtons} button texels on the skirt`);
  const band = count(skirt, sb, (q) => Math.abs(q.y - f.beltY) < 0.012 && Math.abs(q.x) > 0.03, dark);
  assert.ok(band.all > 2000 && band.hit === band.all, `belt on the skirt ${band.hit}/${band.all}`);
  // the skirt has no bow, and a part the details miss stays at the usual texel
  assert.equal(count(skirt, sb, () => true, blue, { tol: 3 }).hit, 0);
  const hat = newRecipe('witchhat', { look: { bow: '#2244aa' } });
  assert.equal(bakePart(makeGarment(body(), hat).parts[0], hat.look).texel, 0.0025);
});

test('pinned: each detail bakes to the same bytes (read again in the page\'s engines)', { skip: noSpec }, () => {
  const cases = {
    'shirt/shell': [newRecipe('shirt'), 0],
    'top bow+belt/shell': [newRecipe('longsleeve', { look: { bow: '#b23a48', belt: { color: '#3b2a20', width: 0.03, buckle: '#d9b44a' } } }), 0],
    'zip/shell': [newRecipe('hoodie', { look: { closure: { type: 'zip', color: '#d8d8d8' } } }), 0],
    'open double/shell': [newRecipe('jacket', { look: { closure: { type: 'double', color: '#e0b23a' } } }), 0],
    'dress/skirt': [newRecipe('dress', { look: { closure: { type: 'buttons', color: '#fcd5ce' }, belt: { color: '#7a1f2b', width: 0.04, buckle: '#f1c40f' } } }), 1],
    'robe zip/skirt': [newRecipe('robe', { look: { closure: { type: 'zip', color: '#d8c7a3' } } }), 1],
  };
  const got = {};
  for (const [name, [r, pi]] of Object.entries(cases)) got[name] = pngHash(bakePart(makeGarment(body(), r).parts[pi], r.look));
  assert.deepEqual(got, PINNED);
});

const PINNED = {
  'shirt/shell': '880f7ac7c9b817c5',
  'top bow+belt/shell': 'a9e6528825c6d574',
  'zip/shell': '880362e1899c285d',
  'open double/shell': '65ad74fb2d0826f5',
  'dress/skirt': 'cd047341bfe023b8',
  'robe zip/skirt': '150ccf1ff62ec545',
};
