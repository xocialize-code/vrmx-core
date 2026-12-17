// Painted details (src/outfit/bake.js, build.js detailFrame): each part's distance from each of its edges, where a
// garment's details go, the look's closure, belt and bow in the recipe, and where the bake paints them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  EDGES, CLOSURES, STRIPES_MAX, DETAILS_OF, detailsOf, edgesOf, PRESET_IDS, SPEC_LANDMARKS,
  newRecipe, checkRecipe, fromLegacy, toLegacy, outfitBody, makeGarment, detailFrame,
  needsBake, closureOf, bakePart, encodePng, DETAIL_TEXEL, OUTFIT_BAKE_VERSION,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

let SPEC, BODY;
const body = () => (BODY ??= outfitBody(SPEC ??= specVrm()));
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb)).digest('hex').slice(0, 16);

// Every texel of a baked part with the place on the cloth it shows: fn({ x, y, z, nz, rgb: [r, g, b], edge(name) }),
// edge(name) its distance in from that edge.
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
        const edge = (name) => w0 * part.edges[name][a] + w1 * part.edges[name][bb] + w2 * part.edges[name][c];
        fn({ x: at(0, P), y: at(1, P), z: at(2, P), nz: at(2, N), rgb: [b.rgb[o], b.rgb[o + 1], b.rgb[o + 2]], edge });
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
  assert.deepEqual([...CLOSURES], ['buttons', 'double', 'zip', 'lacing', 'braid']);
  assert.equal(STRIPES_MAX, 3);
  // a garment's seven, and the two of a band round the neck, a limb or the waist (./outfit-accessories.test.mjs)
  assert.deepEqual([...EDGES], ['neck', 'cuff', 'front', 'waist', 'side', 'hem', 'sole', 'upper', 'lower']);
  assert.deepEqual(Object.keys(DETAILS_OF), ['top', 'outer', 'dress', 'skirt', 'legs']);
  assert.deepEqual([...detailsOf('dress')], ['closure', 'belt', 'bow', 'cuffButtons']);
  assert.deepEqual([...detailsOf('outer')], ['closure', 'belt', 'cuffButtons']);
  assert.deepEqual([...detailsOf('socks')], []);
  assert.equal(OUTFIT_BAKE_VERSION, 4);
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
  // trim on named edges, and stripes
  assert.equal(r.look.stripes, null);
  assert.equal('trimAt' in r.look, false);
  assert.deepEqual(checkRecipe(newRecipe('dress', { look: { trimAt: ['neck', 'cuff'], stripes: { color: '#ffffff', count: 2, at: ['hem'] } } })), []);
  assert.deepEqual(checkRecipe(newRecipe('dress', { look: { trimAt: [] } })), []);
  assert.ok(bad({ trimAt: ['collar'] }).some((w) => w.startsWith('/look/trimAt')));
  assert.ok(bad({ trimAt: ['neck', 'neck'] }).some((w) => w.startsWith('/look/trimAt')));
  assert.ok(bad({ stripes: { color: '#ffffff', count: 4, at: ['hem'] } }).some((w) => w.startsWith('/look/stripes')));
  assert.ok(bad({ stripes: { color: '#ffffff', count: 2 } }).some((w) => w.startsWith('/look/stripes')));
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
  assert.equal(needsBake({ ...flat, stripes: { color: '#ffffff', count: 1, at: ['hem'] } }), true);
  assert.equal(needsBake({ ...flat, stripes: { color: '#ffffff', count: 1, at: [] } }), false);
  // trim of another colour that no edge takes shows nothing
  const trimmed = { ...flat, colors: { ...flat.colors, trim: '#ff0000' } };
  assert.equal(needsBake(trimmed), true);
  assert.equal(needsBake({ ...trimmed, trimAt: ['neck'] }), true);
  assert.equal(needsBake({ ...trimmed, trimAt: [] }), false);
});

test('every part says how far in each vertex is from each of its edges: a lathe\'s trim is the least of them, a shell\'s are measured on its cloth', { skip: noSpec }, () => {
  const expect = {
    tshirt: [['hem', 'neck', 'cuff']], tank: [['hem', 'neck', 'cuff']], jacket: [['hem', 'neck', 'cuff', 'front']],
    robe: [['waist', 'neck', 'cuff', 'front'], ['hem', 'waist', 'front']], dress: [['waist', 'neck', 'cuff'], ['hem', 'waist']],
    apron: [['neck', 'side'], ['hem', 'waist', 'side']], pants: [['waist', 'hem']], skirt: [['hem', 'waist']], socks: [['cuff']],
    shoes: [['cuff', 'sole']], gloves: [['cuff']], beanie: [['hem']], witchhat: [['hem']], headband: [['hem']],
  };
  for (const id of PRESET_IDS) {
    const g = makeGarment(body(), newRecipe(id)), cuffed = newRecipe(id).values.cuff === 'band';
    // the lowest of a stand collar's cloth: the shell's top is under it from there up
    const collar = newRecipe(id).values.collar === 'stand' && g.parts.find((p) => p.name === 'collar'), collarFoot = collar ? Math.min(...collar.restPosition.filter((_, i) => i % 3 === 1)) : Infinity;
    g.parts.forEach((part, pi) => {
      const names = Object.keys(part.edges);
      // (a tie and a bow have no edge a trim follows)
      if (part.name === 'tie' || part.name === 'bow') { assert.deepEqual(names, [], id); return; }
      assert.ok(names.length > 0 && names.every((n) => EDGES.includes(n)), `${id} ${part.name}: ${names}`);
      if (expect[id]) assert.deepEqual(names, expect[id][pi], `${id} ${part.name}`);
      for (const n of names) assert.equal(part.edges[n].length, part.count);
      for (let i = 0; i < part.count; i++) {
        const least = Math.min(1, ...names.map((n) => part.edges[n][i]));
        // a shell's trim keeps the skin's distance (the first generator's meaning); its edges are the cloth's, and
        // both are nothing on the edge itself
        if (part.name !== 'shell') assert.equal(Math.fround(least), part.trim[i], `${id} ${part.name} vertex ${i}`);
        // (where a band cuff goes on, or a stand collar, the shell's end is under it: no edge of the garment's, though
        // the trim is nothing there)
        else if (part.trim[i] < 1e-6 && !(cuffed && Math.abs(part.restPosition[i * 3]) > 0.3) && !(part.restPosition[i * 3 + 1] >= collarFoot - 1e-4)) assert.ok(least < 1e-5, `${id} shell vertex ${i}: ${least} on the edge`);
        else assert.ok(least >= 0 && least <= 1, `${id} shell vertex ${i}`);
      }
      assert.equal(part.restCloth.length, part.count * 3);
      assert.ok(Object.isFrozen(part.frame));
    });
  }
  // a closed jacket has no front edge
  assert.equal('front' in makeGarment(body(), newRecipe('jacket', { values: { open: 0 } })).parts[0].edges, false);
  // edgesOf says the same without building: every preset, and a few that differ by a value
  const all = [...PRESET_IDS.map((id) => newRecipe(id)), newRecipe('jacket', { values: { open: 0 } }), newRecipe('robe', { values: { open: 0 } }), newRecipe('tshirt', { values: { sleeve: 0 } })];
  for (const r of all) {
    const built = new Set(makeGarment(body(), r).parts.flatMap((p) => Object.keys(p.edges)));
    const said = edgesOf(r.family, r.style, r.values);
    assert.deepEqual([...built].sort(), [...said].sort(), `${r.preset} ${JSON.stringify(r.values)}`);
    assert.deepEqual(said, EDGES.filter((e) => said.includes(e)), `${r.preset}: in EDGES' order`);
  }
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

test('lacing: eyelets down both sides of a gap, a lace crossing between them, the bodice only', { skip: noSpec }, () => {
  const r = newRecipe('dress', { look: { closure: { type: 'lacing', color: '#f0e0c0' }, trimWidth: 0 } });
  const g = makeGarment(body(), r), part = g.parts[0], b = bakePart(part, r.look);
  const f = part.frame, lace = rgbOf('#f0e0c0'), base = rgbOf(r.look.colors.base);
  const top = f.frontTop - 0.018, pitch = 0.028;
  const last = Math.floor((top - (Math.max(f.frontBottom, f.laceBottom) + 0.003 + 0.008)) / pitch);
  assert.ok(last >= 2, `${last + 1} rows of eyelets`);
  for (let k = 0; k <= last; k++) {
    for (const side of [-1, 1]) {
      const eye = count(part, b, (q) => q.nz > 0.4 && Math.hypot(q.x - side * 0.02, q.y - (top - k * pitch)) < 0.0012, lace);
      assert.ok(eye.all >= 2 && eye.hit === eye.all, `eyelet ${k} ${side}: ${eye.hit}/${eye.all}`);
    }
    // half way to the next row the two laces cross at the middle; level with the eyelets the gap shows, darker
    if (k < last) {
      const cross = count(part, b, (q) => q.nz > 0.4 && Math.hypot(q.x, q.y - (top - (k + 0.5) * pitch)) < 0.0012, lace);
      assert.ok(cross.all >= 2 && cross.hit === cross.all, `crossing ${k}: ${cross.hit}/${cross.all}`);
    }
    if (k > 0 && k < last) {
      const gap = count(part, b, (q) => q.nz > 0.4 && Math.hypot(q.x, q.y - (top - k * pitch)) < 0.0012, base, { shade: 0.72 });
      assert.ok(gap.all >= 2 && gap.hit === gap.all, `gap ${k}: ${gap.hit}/${gap.all}`);
    }
  }
  // nothing of it on the skirt
  assert.equal(count(g.parts[1], bakePart(g.parts[1], r.look), () => true, lace).hit, 0);
});

test('trim on named edges: a collar and cuffs banded, the hem left plain', { skip: noSpec }, () => {
  const look = { colors: { base: '#f4f4f0', trim: '#1f2f55' }, trimWidth: 0.03 };
  const all = newRecipe('longsleeve', { look }), some = newRecipe('longsleeve', { look: { ...look, trimAt: ['neck', 'cuff'] } });
  const part = makeGarment(body(), all).parts[0];
  const navy = rgbOf('#1f2f55'), white = rgbOf('#f4f4f0');
  const bAll = bakePart(part, all.look), bSome = bakePart(part, some.look);
  const hem = (q) => q.edge('hem') < 0.02 && q.edge('neck') > 0.1 && q.edge('cuff') > 0.1;
  const collar = (q) => q.edge('neck') < 0.02 && q.edge('cuff') > 0.1;
  const cuff = (q) => q.edge('cuff') < 0.02 && q.edge('neck') > 0.1;
  for (const [name, where, banded] of [['hem', hem, false], ['collar', collar, true], ['cuff', cuff, true]]) {
    const a = count(part, bAll, where, navy), s = count(part, bSome, where, banded ? navy : white);
    assert.ok(a.all > 200 && a.hit === a.all, `every edge: ${name} ${a.hit}/${a.all}`);
    assert.ok(s.all > 200 && s.hit === s.all, `named edges: ${name} ${s.hit}/${s.all}`);
  }
  // a look that names no edge it has is left plain
  const none = bakePart(part, { ...some.look, trimAt: ['waist'] });
  assert.equal(count(part, none, () => true, navy).hit, 0);
});

test('stripes: lines along the named edges, inside a wide trim band or just past a narrow one', { skip: noSpec }, () => {
  // a skirt with a banded waist and a plain hem: two lines 6 mm in from the hem, 4 mm wide, 4 mm apart
  const r = newRecipe('skirt', { look: { pattern: { type: 'none', scale: 1, image: null }, trimAt: ['waist'], stripes: { color: '#ffffff', count: 2, at: ['hem'] } } });
  const part = makeGarment(body(), r).parts[0], b = bakePart(part, r.look);
  const white = rgbOf('#ffffff'), base = rgbOf(r.look.colors.base);
  const within = (lo, hi) => (q) => q.edge('hem') > lo && q.edge('hem') < hi;
  for (const [lo, hi, colour, what] of [[0.001, 0.0045, base, 'before'], [0.0072, 0.0088, white, 'first'], [0.0112, 0.0128, base, 'between'], [0.0152, 0.0168, white, 'second'], [0.0195, 0.03, base, 'after']]) {
    const c = count(part, b, within(lo, hi), colour);
    assert.ok(c.all > 200 && c.hit === c.all, `${what}: ${c.hit}/${c.all}`);
  }
  // a cuff banded 40 mm wide holds its two lines in its middle: 14 to 18 mm and 22 to 26 mm in
  const s = newRecipe('longsleeve', { look: { colors: { base: '#f4f4f0', trim: '#1f2f55' }, trimWidth: 0.04, stripes: { color: '#ffffff', count: 2, at: ['cuff'] } } });
  const sp = makeGarment(body(), s).parts[0], sb = bakePart(sp, s.look);
  const navy = rgbOf('#1f2f55');
  const cuff = (lo, hi) => (q) => q.edge('cuff') > lo && q.edge('cuff') < hi && q.edge('neck') > 0.1;
  for (const [lo, hi, colour, what] of [[0.002, 0.012, navy, 'band'], [0.0152, 0.0168, white, 'first'], [0.0192, 0.0208, navy, 'between'], [0.0232, 0.0248, white, 'second'], [0.028, 0.038, navy, 'band again']]) {
    const c = count(sp, sb, cuff(lo, hi), colour);
    assert.ok(c.all > 40 && c.hit === c.all, `cuff ${what}: ${c.hit}/${c.all}`);
  }
  // no lines at the neck, which the stripes didn't name
  assert.equal(count(sp, sb, (q) => q.edge('neck') < 0.05 && q.edge('cuff') > 0.1, white).hit, 0);
});

// The line `width` in from an edge on the cloth, as its distances (in millimetres) to that edge's own boundary: the
// crossings of edges[name] == width on the part's triangles, each against the triangle sides that lie on the edge.
// How wide a band along an edge comes out on the cloth: where the bake's line edges[name] == width runs (it reads the
// edge distances between a triangle's corners as the bake does), each point's distance to the edge itself in mm, with
// how near any other edge is there (a corner or a strap, where two edges' bands meet).
function bandWidths(part, name, width) {
  const e = part.edges[name], I = part.index, C = part.restCloth;
  const others = Object.keys(part.edges).filter((n) => n !== name).map((n) => part.edges[n]);
  const at = (i) => [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
  const segs = [], line = [];
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + (k + 1) % 3];
    if (e[a] < 1e-5 && e[b] < 1e-5) segs.push([at(a), at(b)]);
    if ((e[a] - width) * (e[b] - width) < 0) {
      const u = (width - e[a]) / (e[b] - e[a]), A = at(a), B = at(b);
      line.push({ p: A.map((x, q) => x + (B[q] - x) * u), other: Math.min(Infinity, ...others.map((o) => Math.min(o[a], o[b]))) });
    }
  }
  const dist = (p, [a, b]) => {
    const ab = b.map((x, q) => x - a[q]), ap = p.map((x, q) => x - a[q]);
    const u = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1e-12)));
    return Math.hypot(ap[0] - ab[0] * u, ap[1] - ab[1] * u, ap[2] - ab[2] * u);
  };
  return line.map((l) => ({ mm: Math.min(...segs.map((sg) => dist(l.p, sg))) * 1000, other: l.other }));
}
const spread = (w) => `${Math.min(...w).toFixed(2)} to ${Math.max(...w).toFixed(2)} mm`;

test('a band along an edge is as wide on the cloth as the look asks, loose cloth or not', { skip: noSpec }, () => {
  // measured on the skin (bake 2), a jacket's 20 mm band was 21 to 40 mm wide on its cloth
  const cases = [['jacket', 'front', 0.02], ['robe', 'front', 0.03], ['hoodie', 'hem', 0.03], ['tank', 'cuff', 0.012], ['tank', 'neck', 0.012], ['pants', 'hem', 0.02], ['socks', 'cuff', 0.015]];
  const check = (label, part, name, width) => {
    const all = bandWidths(part, name, width), mm = width * 1000;
    assert.ok(all.length > 30, `${label}: ${all.length} points`);
    const mean = all.reduce((t, x) => t + x.mm, 0) / all.length;
    assert.ok(Math.abs(mean - mm) < 0.5, `${label}: ${mean.toFixed(2)} mm for ${mm}`);
    // away from a corner or a strap (no other edge within 50 mm): nine points in ten within 1 mm of the ask, and none
    // out by 2 (the cloth's triangles are 2 to 4 cm across, and where the edge bends, over the chest, the straight
    // line between two vertices runs up to 1.6 mm short or long)
    const clear = all.filter((x) => x.other > 0.05).map((x) => x.mm);
    assert.ok(clear.length > 30 && clear.every((x) => Math.abs(x - mm) < 2), `${label}: ${clear.length} points, ${spread(clear)}`);
    assert.ok(clear.filter((x) => Math.abs(x - mm) < 1).length >= clear.length * 0.9, `${label}: ${clear.filter((x) => Math.abs(x - mm) < 1).length} of ${clear.length} within 1 mm`);
    // and at a corner, where two edges' bands meet, never out by 3 (measured: 2.4 at a robe's collar)
    assert.ok(all.every((x) => Math.abs(x.mm - mm) < 3), `${label}: ${spread(all.map((x) => x.mm))}`);
  };
  for (const [id, name, width] of cases) check(`${id} ${name}`, makeGarment(body(), newRecipe(id)).parts[0], name, width);
  // the same on a body the recipe is grown on (thin: the cloth hangs looser of it)
  check('thin jacket front', makeGarment(body(), newRecipe('jacket'), { on: shapedBody({ 'body.slender': 1, 'body.waistSize': -1 }) }).parts[0], 'front', 0.02);
});

test('a strap top\'s armhole is its cuff edge all round, and its neck edge is the neckline alone', { skip: noSpec }, () => {
  // until bake 3 a strap's outer line was named neck, so trim on the neck ran round the armhole too
  const part = makeGarment(body(), newRecipe('tank')).parts[0], C = part.restCloth;
  const on = (name) => { const out = []; for (let i = 0; i < part.count; i++) if (part.edges[name][i] < 1e-5) out.push([C[i * 3], C[i * 3 + 1], C[i * 3 + 2]]); return out; };
  const neck = on('neck'), cuff = on('cuff');
  assert.ok(neck.length > 60 && cuff.length > 80, `${neck.length} on the neck, ${cuff.length} on the armholes`);
  // the armhole: from the strap's top to under the arm, front and back, on both sides
  const ys = cuff.map((p) => p[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.11, `the armhole is ${((Math.max(...ys) - Math.min(...ys)) * 1000).toFixed(0)} mm top to bottom`);
  for (const side of [-1, 1]) for (const face of [-1, 1]) assert.ok(cuff.some((p) => p[0] * side > 0.09 && p[2] * face > 0.02), 'an armhole on each side, front and back');
  // the neckline: between the straps, never out at the arm
  assert.ok(neck.every((p) => Math.abs(p[0]) < 0.11), 'the neck edge stays between the straps');
  assert.ok(Math.max(...cuff.map((p) => Math.abs(p[0]))) > 0.12, 'the cuff edge reaches the arm');
});

// the body a recipe is grown on at these edits (as test/outfit-adaptive.test.mjs makes it)
function shapedBody(e) {
  const spec = parseGlb(SPEC ??= specVrm()), sk = shapedSkinning(spec.json, spec.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(spec.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
}

test('on a reshaped body (an adaptive recipe) the details sit by that body\'s frame', { skip: noSpec }, () => {
  const belt = { color: '#0000ff', width: 0.03, buckle: null };
  const r = newRecipe('longsleeve', { look: { closure: { type: 'buttons', color: '#ff0000' }, belt, bow: '#00ff00' } });
  const spec = makeGarment(body(), r).parts[0].frame;
  for (const [name, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.slender': -1, 'body.waistSize': 1 }], ['tall', { 'body.height': 1 }], ['short', { 'body.height': -1 }]]) {
    const part = makeGarment(body(), r, { on: shapedBody(e) }).parts[0], b = bakePart(part, r.look), F = part.frame;
    if (name === 'tall') assert.ok(F.beltY > spec.beltY + 0.05, 'a taller body\'s waist is higher');
    if (name === 'short') assert.ok(F.beltY < spec.beltY - 0.05, 'a shorter body\'s waist is lower');
    // the belt: its band in its colour where that body's waist is, and none of it anywhere else
    const band = count(part, b, (q) => Math.abs(q.y - F.beltY) < 0.011 && Math.abs(q.x) > 0.03, rgbOf(belt.color));
    assert.ok(band.all > 1500 && band.hit === band.all, `${name} band ${band.hit}/${band.all}`);
    assert.equal(count(part, b, (q) => Math.abs(q.y - F.beltY) > 0.02, rgbOf(belt.color)).hit, 0, `${name}: belt off the waist`);
    // the buttons: down the front between that body's neckline and hem, and nowhere else
    const red = rgbOf('#ff0000');
    const on = count(part, b, (q) => q.nz > 0.25 && Math.abs(q.x) < 0.012 && q.y < F.frontTop && q.y > F.frontBottom, red);
    assert.ok(on.hit > 40, `${name} buttons ${on.hit}`);
    assert.equal(count(part, b, (q) => Math.abs(q.x) > 0.012 || q.y > F.frontTop + 0.002 || q.y < F.frontBottom - 0.002, red).hit, 0, `${name}: buttons off the front`);
    // the bow: at that body's collar
    const green = rgbOf('#00ff00');
    const bow = count(part, b, (q) => Math.abs(q.y - F.bowY) < 0.03 && Math.abs(q.x) < 0.06, green);
    assert.ok(bow.hit > 200, `${name} bow ${bow.hit}`);
    assert.equal(count(part, b, (q) => Math.abs(q.y - F.bowY) > 0.06, green).hit, 0, `${name}: bow off the collar`);
  }
});

test('pinned: each detail bakes to the same bytes (read again in the page\'s engines)', { skip: noSpec }, () => {
  const cases = {
    'shirt/shell': [newRecipe('shirt'), 0],
    'top bow+belt/shell': [newRecipe('longsleeve', { look: { bow: '#b23a48', belt: { color: '#3b2a20', width: 0.03, buckle: '#d9b44a' } } }), 0],
    'zip/shell': [newRecipe('hoodie', { look: { closure: { type: 'zip', color: '#d8d8d8' } } }), 0],
    'open double/shell': [newRecipe('jacket', { look: { closure: { type: 'double', color: '#e0b23a' } } }), 0],
    'dress/skirt': [newRecipe('dress', { look: { closure: { type: 'buttons', color: '#fcd5ce' }, belt: { color: '#7a1f2b', width: 0.04, buckle: '#f1c40f' } } }), 1],
    'robe zip/skirt': [newRecipe('robe', { look: { closure: { type: 'zip', color: '#d8c7a3' } } }), 1],
    'sailor/shell': [newRecipe('longsleeve', { values: { neckline: 'v', neckDepth: 0.5 }, look: { colors: { base: '#f4f4f0', trim: '#1f2f55' }, trimWidth: 0.04, trimAt: ['neck', 'cuff'], stripes: { color: '#f4f4f0', count: 2, at: ['neck', 'cuff'] }, bow: '#c0392b' } }), 0],
    'lacing/shell': [newRecipe('dress', { look: { closure: { type: 'lacing', color: '#fcd5ce' } } }), 0],
    'skirt stripes/skirt': [newRecipe('skirt', { values: { pleatShape: 'soft', waistband: 0 }, look: { trimAt: ['waist'], stripes: { color: '#ffffff', count: 2, at: ['hem'] } } }), 0],
  };
  const got = {};
  for (const [name, [r, pi]] of Object.entries(cases)) got[name] = pngHash(bakePart(makeGarment(body(), r).parts[pi], r.look));
  assert.deepEqual(got, PINNED);
});

// Builder 3 moved four of these with their shapes (2026-12-08): the open front's cut, and the three skirts' rings.
// Those four were read again in a browser's page and in the Mac app's: the same bytes.
const PINNED = {
  'shirt/shell': '06c4bf457cdbb8dc',
  'top bow+belt/shell': '31f2970e7cfbb684',
  'zip/shell': 'ad9c60ed6df02406',
  'open double/shell': 'ed8a009a8f74ac3a',
  'dress/skirt': '2560baf174715617',
  'robe zip/skirt': '7f1fc3d3895c1ecb',
  'sailor/shell': 'aea1b017dd2ee32c',
  'lacing/shell': '761c9d4648406111',
  'skirt stripes/skirt': 'b56ab0a25812d66d',
};
