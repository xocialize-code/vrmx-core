// Painted details, the second set (src/outfit/bake.js): braid across a front, buttons at the sleeves' ends, an
// ornamental border along an edge, and lacing up a boot's shaft. Each is paint and nothing else: no vertex moves,
// and a look without them bakes the bytes it did.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  EDGES, CLOSURES, CUFF_BUTTONS_MAX, BORDERS, BORDER_WIDTH, PRESETS, detailsOf, closuresOf, sleeved, laceEdgesOf, borderEdgesOf,
  newRecipe, checkRecipe, outfitBody, makeGarment, detailFrame, needsBake, partLooks, bakePart, encodePng,
  outfitItems, recipeDocument, OUTFIT_BAKE_VERSION, SPEC_LANDMARKS,
} from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { checkItem } from '../src/checker.js';
import { readItem } from '../src/vrmxw.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
// the cloth in one pure colour and each detail in another, so a texel says which it is
const BLUE = '#0000ff', RED = '#ff0000', GREEN = '#00ff00', WHITE = '#ffffff';
const PLAIN = { colors: { base: BLUE, trim: BLUE }, trimWidth: 0, pattern: { type: 'none', scale: 1, image: null } };
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mk = (id, values = {}, look = {}) => newRecipe(id, { values, look: { ...PLAIN, ...look, colors: { ...PLAIN.colors, ...(look.colors || {}) } } });
const pngHash = (b) => createHash('sha256').update(encodePng(b.width, b.height, b.rgb, b.alpha)).digest('hex').slice(0, 16);
const whole = (x) => Math.abs(x - Math.round(x)) < 1e-6;
// a garment's parts, each with its own look and its bake (null where the look needs none)
function baked(r, opts) {
  const g = makeGarment(body(), r, opts), looks = partLooks(r.look, g.parts);
  return g.parts.map((part, k) => ({ part, name: part.name, look: looks[k], b: needsBake(looks[k]) ? bakePart(part, looks[k]) : null }));
}
const of = (parts, name) => parts.find((p) => p.name === name);

// Every texel of a baked part with the place on the cloth it shows: fn({ x, y, z, nx, ny, nz, rgb, edge(name) }),
// edge(name) its distance in from that edge.
function eachTexel(part, b, fn) {
  const I = part.index, P = part.restCloth || part.restPosition, N = part.restNormal, uv = b.uv, W = b.width, H = b.height;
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
        fn({ x: at(0, P), y: at(1, P), z: at(2, P), nx: at(0, N), ny: at(1, N), nz: at(2, N), rgb: [b.rgb[o], b.rgb[o + 1], b.rgb[o + 2]], alpha: b.alpha ? b.alpha[y * W + x] : 255, edge });
      }
    }
  }
}
// a texel that is the detail's red (a button's rim is the darkest of it), and one that is the cloth's blue
const red = (q) => q.rgb[0] > 140 && q.rgb[1] < 70 && q.rgb[2] < 70;
const blue = (q) => q.rgb[2] > 180 && q.rgb[0] < 60;
// the texels `where` picks, and how many of them `is` holds for
function count(part, b, where, is = red) {
  let all = 0, hit = 0;
  eachTexel(part, b, (q) => { if (!where(q)) return; all++; if (is(q)) hit++; });
  return { all, hit };
}
// the red texels of a part: how many, and the box they are in, for each measure asked
function inked(part, b, measures = {}, where = () => true) {
  const out = { n: 0 };
  for (const k in measures) out[k] = [Infinity, -Infinity, 0];
  eachTexel(part, b, (q) => {
    if (!red(q) || !where(q)) return;
    out.n++;
    for (const k in measures) { const v = measures[k](q), m = out[k]; if (v < m[0]) m[0] = v; if (v > m[1]) m[1] = v; m[2] += v; }
  });
  for (const k in measures) out[k][2] /= out.n || 1;
  return out;
}
// the body a recipe is grown on at these edits (as test/outfit-adaptive.test.mjs makes it)
function shapedBody(e) {
  const glb = parseGlb(spec()), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries(e)).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return shapedOutfitBody(body(), { Kof: sk.Kof, joints });
}

test('the vocabulary: braid, buttons at a sleeve\'s end, a border\'s motifs, and what each garment takes', () => {
  assert.equal(CLOSURES[CLOSURES.length - 1], 'braid');
  assert.equal(CUFF_BUTTONS_MAX, 3);
  assert.deepEqual([...BORDERS], ['diamonds', 'zigzag', 'waves', 'key']);
  assert.deepEqual({ ...BORDER_WIDTH }, { min: 0.012, max: 0.06, default: 0.03 });
  const P = (id, values = {}) => [PRESETS[id].family, PRESETS[id].style, { ...PRESETS[id].values, ...values }];
  // a boot takes a closure, and lacing alone; a shoe takes none. A front takes every kind
  assert.deepEqual([...detailsOf(...P('boots'))], ['closure']);
  assert.deepEqual([...detailsOf(...P('shoes'))], []);
  assert.deepEqual([...closuresOf('footwear', 'boot')], ['lacing']);
  assert.deepEqual([...closuresOf('footwear', 'shoe')], []);
  assert.deepEqual([...closuresOf('top', 'regular')], [...CLOSURES]);
  assert.deepEqual([...closuresOf('socks')], []);
  // buttons at the sleeves' ends only where there are sleeves
  assert.ok(sleeved(...P('longsleeve')) && sleeved(...P('jacket')) && sleeved(...P('dress', { sleeve: 0.3 })));
  assert.ok(!sleeved(...P('longsleeve', { sleeve: 0 })) && !sleeved(...P('skirt')) && !sleeved('top', 'straps', { sleeve: 0.5 }));
  assert.ok(detailsOf(...P('longsleeve')).includes('cuffButtons'));
  assert.ok(!detailsOf(...P('longsleeve', { sleeve: 0 })).includes('cuffButtons'));
  assert.ok(detailsOf('top').includes('cuffButtons'), 'by its family alone a top takes them');
  // a border follows the edges lace can
  for (const id of Object.keys(PRESETS)) assert.deepEqual(borderEdgesOf(...P(id)), laceEdgesOf(...P(id)), id);
  assert.deepEqual(borderEdgesOf(...P('jacket', { open: 0.5 })), ['cuff', 'hem']);
});

test('a recipe holds them in its look; none to start with; a wrong one is refused', () => {
  const r = newRecipe('jacket');
  assert.equal(r.look.cuffButtons, null);
  assert.equal(r.look.border, null);
  const good = newRecipe('jacket', { look: { closure: { type: 'braid', color: '#d9b44a' }, cuffButtons: { color: '#d9b44a', count: 3 }, border: { color: '#d9b44a', width: 0.03, motif: 'key', at: ['hem', 'cuff'] } } });
  assert.deepEqual(checkRecipe(good), []);
  assert.deepEqual(checkRecipe(newRecipe('boots', { look: { closure: { type: 'lacing', color: '#e8e0d0' } } })), []);
  for (const look of [
    { cuffButtons: { color: '#d9b44a', count: 4 } }, { cuffButtons: { color: '#d9b44a' } }, { cuffButtons: { color: 'gold', count: 1 } },
    { border: { color: '#d9b44a', width: 0.03, motif: 'stars', at: ['hem'] } }, { border: { color: '#d9b44a', width: 0.2, motif: 'key', at: ['hem'] } },
    { border: { color: '#d9b44a', width: 0.03, motif: 'key', at: ['brim'] } }, { border: { color: '#d9b44a', width: 0.03, at: ['hem'] } },
    { closure: { type: 'frogs', color: '#d9b44a' } },
  ]) {
    const bad = checkRecipe(newRecipe('jacket', { look }));
    assert.ok(bad.length > 0 && bad.every((f) => f.code === 'outfit.schema'), JSON.stringify(look));
  }
  // a recipe kept from before these fields: it has neither, and checks clean
  const old = newRecipe('jacket');
  delete old.look.cuffButtons; delete old.look.border;
  assert.deepEqual(checkRecipe(old), []);
  // each alone on a flat look needs a bake; a border with no edge does not
  const flat = newRecipe('longsleeve', { look: PLAIN }).look;
  assert.equal(needsBake(flat), false);
  assert.equal(needsBake({ ...flat, cuffButtons: { color: RED, count: 1 } }), true);
  assert.equal(needsBake({ ...flat, border: { color: RED, width: 0.03, motif: 'key', at: ['hem'] } }), true);
  assert.equal(needsBake({ ...flat, border: { color: RED, width: 0.03, motif: 'key', at: [] } }), false);
  assert.equal(needsBake({ ...flat, closure: { type: 'braid', color: RED } }), true);
});

test('where they go: a sleeve\'s length, a boot\'s shaft', () => {
  const L = SPEC_LANDMARKS;
  const long = detailFrame(newRecipe('longsleeve'), L), tee = detailFrame(newRecipe('tshirt'), L);
  assert.ok(long.sleeve > 0.3 && long.sleeve < 0.42 && tee.sleeve > 0.03 && tee.sleeve < long.sleeve / 2, `${long.sleeve} ${tee.sleeve}`);
  assert.equal(detailFrame(newRecipe('longsleeve', { values: { sleeve: 0 } }), L).sleeve, undefined);
  assert.equal(detailFrame(newRecipe('skirt'), L).sleeve, undefined);
  const boot = detailFrame(newRecipe('boots'), L), tall = detailFrame(newRecipe('boots', { values: { length: 1 } }), L);
  assert.ok(boot.bootBottom > L.ankleY && boot.bootBottom < L.ankleY + 0.03 && boot.bootTop > 0.3 && tall.bootTop > boot.bootTop + 0.08, JSON.stringify([boot, tall]));
  assert.deepEqual(detailFrame(newRecipe('shoes'), L), {});
});

test('a look for each part: buttons on the cuffs or on the cloth, a border on the part that has the edge', { skip: noSpec }, () => {
  const buttons = { color: RED, count: 2 }, border = (at) => ({ color: RED, width: 0.02, motif: 'diamonds', at });
  const looks = (id, values, look) => Object.fromEntries(baked(mk(id, values, look)).map((p) => [p.name, p.look]));
  // a plain sleeve: on the cloth. With cuffs: on them, and the cloth has none (it stays a flat colour)
  assert.deepEqual(looks('longsleeve', {}, { cuffButtons: buttons }).shell.cuffButtons, buttons);
  for (const cuff of ['band', 'turned']) {
    const l = looks('longsleeve', { cuff, collar: 'flat' }, { cuffButtons: buttons });
    assert.deepEqual([l.shell.cuffButtons, l.cuff.cuffButtons, l.collar.cuffButtons], [null, buttons, null], cuff);
    assert.equal(needsBake(l.shell), false, cuff);
  }
  // a dress's skirt, a frill and a petticoat are not painted for buttons they cannot show; nor is a top with no sleeve
  const dress = looks('dress', { sleeve: 0.5, frill: 0.5, petticoat: 0.5 }, { cuffButtons: buttons });
  assert.deepEqual([dress.shell.cuffButtons, dress.skirt.cuffButtons, dress.frill.cuffButtons, dress.petticoat.cuffButtons], [buttons, null, null, null]);
  assert.equal(needsBake(dress.skirt), false);
  assert.equal(looks('tank', {}, { cuffButtons: buttons }).shell.cuffButtons, null);
  assert.equal(looks('skirt', {}, { cuffButtons: buttons }).skirt.cuffButtons, null);

  // a border: each edge on the part that has it, as trim and lines go
  const at = (l) => l?.border?.at ?? null;
  const top = looks('longsleeve', { collar: 'flat', cuff: 'turned' }, { border: border(['neck', 'cuff', 'hem']) });
  assert.deepEqual([at(top.shell), at(top.collar), at(top.cuff)], [['hem'], ['neck'], ['cuff']]);
  // the hem is a frill's where there is one; a petticoat alone leaves it on the skirt, and never has it
  const frilled = looks('skirt', { frill: 0.5, petticoat: 0.5 }, { border: border(['hem']) });
  assert.deepEqual([at(frilled.skirt), at(frilled.frill), at(frilled.petticoat)], [null, ['hem'], null]);
  const under = looks('skirt', { petticoat: 0.5 }, { border: border(['hem']) });
  assert.deepEqual([at(under.skirt), at(under.petticoat)], [['hem'], null]);
  // none along an open front or the neckline that runs into it, at a hood's rim, at a seam, on a sole or a hat
  const open = looks('jacket', { open: 0.5 }, { border: border([...EDGES]) });
  assert.deepEqual(at(open.shell), ['cuff', 'hem']);
  const hood = looks('hoodie', { hood: 'down' }, { border: border([...EDGES]) });
  assert.deepEqual([at(hood.shell), at(hood.hood)], [['cuff', 'hem'], null]);
  const frock = looks('dress', {}, { border: border([...EDGES]) });
  assert.deepEqual([at(frock.shell), at(frock.skirt)], [['neck', 'cuff'], ['hem']]);
  assert.deepEqual(at(looks('boots', {}, { border: border([...EDGES]) }).shell), ['cuff']);
  assert.equal(at(Object.values(looks('beanie', {}, { border: border([...EDGES]) }))[0]), null);
});

test('braid: bars across a shut front, a button at each end, shorter toward the waist; the bodice only', { skip: noSpec }, () => {
  const r = mk('longsleeve', {}, { closure: { type: 'braid', color: RED } });
  const [shell] = baked(r), { part, b } = shell, f = part.frame;
  const pitch = 0.044, top = f.frontTop - 0.028, bottom = Math.max(f.frontBottom, f.laceBottom);
  const last = Math.floor((top - (bottom + 0.0055 + 0.008)) / pitch);
  assert.ok(last >= 3, `${last + 1} bars`);
  for (let k = 0; k <= last; k++) {
    const y = top - k * pitch, half = 0.066 + (0.044 - 0.066) * (k / last);
    // the cord between its two buttons, either side of the line the front meets on
    const bar = count(part, b, (q) => q.nz > 0.4 && Math.abs(q.x) > 0.004 && Math.abs(q.x) < half - 0.008 && Math.abs(q.y - y) < 0.0012);
    assert.ok(bar.all > 40 && bar.hit === bar.all, `bar ${k}: ${bar.hit}/${bar.all}`);
    for (const side of [-1, 1]) {
      const button = count(part, b, (q) => q.nz > 0.3 && Math.hypot(q.x - side * half, q.y - y) < 0.003);
      assert.ok(button.all >= 6 && button.hit === button.all, `button ${k} ${side}: ${button.hit}/${button.all}`);
    }
    // past the buttons, and half way to the next bar, the cloth
    const past = count(part, b, (q) => q.nz > 0.3 && Math.abs(q.x) > half + 0.0055 + 0.004 && Math.abs(q.y - y) < 0.02);
    assert.equal(past.hit, 0, `past bar ${k}`);
    const between = count(part, b, (q) => q.nz > 0.3 && Math.abs(q.x) < 0.08 && Math.abs(q.y - (y - pitch / 2)) < 0.008, blue);
    assert.ok(between.all > 100 && between.hit === between.all, `between ${k}: ${between.hit}/${between.all}`);
  }
  // none under the waist, none on the back, and all of it inside the front's run
  const all = inked(part, b, { y: (q) => q.y, nz: (q) => q.nz });
  assert.ok(all.n > 2000 && all.y[0] > bottom && all.y[1] < f.frontTop && all.nz[0] > 0.25, JSON.stringify(all));
  // a dress: across its bodice, nothing of it on the skirt
  const dress = baked(mk('dress', {}, { closure: { type: 'braid', color: RED } }));
  assert.ok(inked(of(dress, 'shell').part, of(dress, 'shell').b).n > 1500);
  assert.equal(inked(of(dress, 'skirt').part, of(dress, 'skirt').b).n, 0);
});

test('braid on an open front: a bar from each edge of the opening to its button, under where the front widens', { skip: noSpec }, (t) => {
  for (const [open, trimWidth] of [[0.3, 0], [0.6, 0], [1, 0], [0.4, 0.015]]) {
    const r = mk('jacket', { open }, { closure: { type: 'braid', color: RED }, trimWidth, colors: { trim: GREEN } });
    const { part, b } = baked(r)[0], f = part.frame, tag = `open ${open} trim ${trimWidth}`;
    const sides = [-1, 1].map((sx) => inked(part, b, { e: (q) => q.edge('front'), y: (q) => q.y }, (q) => q.x * sx > 0));
    for (const s of sides) {
      // each side has its bars, from the edge (or the trim along it) to the button, 45 mm in past the trim
      assert.ok(s.n > 150, `${tag}: ${s.n} texels`);
      assert.ok(s.e[0] < trimWidth + 0.004 && s.e[0] > trimWidth - 0.003, `${tag}: from ${s.e[0]}`);
      assert.ok(s.e[1] > trimWidth + 0.045 && s.e[1] < trimWidth + 0.045 + 0.0055 + 0.004, `${tag}: to ${s.e[1]}`);
      assert.ok(s.y[1] < Math.min(f.frontTop, f.lapelY) && s.y[0] > Math.max(f.frontBottom, f.laceBottom), `${tag}: ${s.y}`);
    }
    // the two sides alike
    assert.ok(Math.abs(sides[0].n - sides[1].n) < 0.15 * sides[0].n, `${tag}: ${sides[0].n} and ${sides[1].n}`);
    t.diagnostic(`${tag}: ${sides[0].n} and ${sides[1].n} texels of braid`);
  }
  // with lapels too
  const lapels = baked(mk('jacket', { open: 0.5, collar: 'flat' }, { closure: { type: 'braid', color: RED } }));
  assert.ok(inked(of(lapels, 'shell').part, of(lapels, 'shell').b).n > 300);
});

test('buttons at the sleeves\' ends: a row up each arm on the same side of it, clear of the edge\'s trim and lace', { skip: noSpec }, (t) => {
  const mid = (part, sx) => {
    const P = part.restCloth, E = part.edges.cuff;
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < E.length; i++) if (P[3 * i] * sx > 0 && E[i] < 0.05) { y0 = Math.min(y0, P[3 * i + 1]); y1 = Math.max(y1, P[3 * i + 1]); z0 = Math.min(z0, P[3 * i + 2]); z1 = Math.max(z1, P[3 * i + 2]); }
    return [(y0 + y1) / 2, (z0 + z1) / 2];
  };
  // the row on one side of a part: where it is along the sleeve, and which way from the arm's middle
  const row = (part, b, sx) => {
    const m = mid(part, sx);
    const s = inked(part, b, { e: (q) => q.edge('cuff'), y: (q) => q.y - m[0], z: (q) => q.z - m[1] }, (q) => q.x * sx > 0);
    const l = Math.hypot(s.y[2], s.z[2]) || 1;
    return { n: s.n, from: s.e[0], to: s.e[1], up: s.y[2] / l, forward: s.z[2] / l };
  };
  const R = 0.0055, PITCH = 2 * R + 0.005;
  for (const [id, values, count, look] of [['longsleeve', {}, 1, {}], ['longsleeve', {}, 3, {}], ['jacket', {}, 2, {}], ['longsleeve', { bell: 0.8 }, 2, {}], ['dress', { sleeve: 0.6 }, 2, {}],
    ['longsleeve', {}, 2, { trimWidth: 0.02, colors: { trim: GREEN } }], ['longsleeve', {}, 2, { lace: { color: WHITE, width: 0.02, at: ['cuff'] } }]]) {
    const r = mk(id, values, { cuffButtons: { color: RED, count }, ...look }), { part, b } = baked(r)[0], tag = `${id} ${JSON.stringify(values)} ${count} ${JSON.stringify(look)}`;
    const past = (look.trimWidth || 0) + (look.lace?.width || 0);
    const rows = [-1, 1].map((sx) => row(part, b, sx));
    for (const s of rows) {
      assert.ok(s.n > 12 * count, `${tag}: ${s.n} texels`);
      // from 8 mm past the edge (or what is on it), each button 16 mm from the last
      assert.ok(Math.abs(s.from - (past + 0.008)) < 0.003, `${tag}: from ${s.from}`);
      assert.ok(Math.abs(s.to - (past + 0.008 + 2 * R + (count - 1) * PITCH)) < 0.003, `${tag}: to ${s.to}`);
      // 55° forward of the top of the arm
      assert.ok(s.up * 0.5736 + s.forward * 0.8192 > 0.985, `${tag}: (${s.up.toFixed(3)}, ${s.forward.toFixed(3)})`);
    }
    assert.ok(Math.abs(rows[0].n - rows[1].n) < 0.2 * rows[0].n, `${tag}: ${rows[0].n} and ${rows[1].n}`);
    t.diagnostic(`${tag}: ${rows[0].n} and ${rows[1].n} texels`);
  }
  // on a cuff: in the middle of its depth, and none on the cloth
  for (const [cuff, cuffSize, count] of [['band', 0.5, 1], ['turned', 0.5, 2], ['turned', 1, 3], ['band', 0, 1]]) {
    const parts = baked(mk('longsleeve', { cuff, cuffSize }, { cuffButtons: { color: RED, count } })), tag = `${cuff} ${cuffSize} ${count}`;
    assert.equal(of(parts, 'shell').b, null, tag);
    const { part, b } = of(parts, 'cuff');
    let depth = 0;
    for (const v of part.edges.cuff) if (v > depth) depth = v;
    const rows = [-1, 1].map((sx) => row(part, b, sx));
    // (a cuff 15 mm deep has a button of 9 mm, not 11)
    const r = Math.min(R, depth * 0.3);
    for (const s of rows) {
      assert.ok(s.n > 20 * count, `${tag}: ${s.n} texels`);
      assert.ok(Math.abs((s.from + s.to) / 2 - depth / 2) < 0.003, `${tag}: ${s.from} to ${s.to} of ${depth}`);
      assert.ok(Math.abs(s.to - s.from - (2 * r + (count - 1) * (2 * r + 0.005))) < 0.004, `${tag}: ${s.to - s.from}`);
      assert.ok(s.from > 0.001 && s.to < depth - 0.001, `${tag}: ${s.from} to ${s.to} of ${depth}`);
      assert.ok(s.up * 0.5736 + s.forward * 0.8192 > 0.97, `${tag}: (${s.up.toFixed(3)}, ${s.forward.toFixed(3)})`);
    }
    t.diagnostic(`${tag}: a cuff ${(depth * 1000).toFixed(0)} mm deep, ${b.width}x${b.height}, ${rows[0].n} and ${rows[1].n} texels`);
  }
  // as many as the sleeve holds: a cap sleeve none, a short one fewer than asked
  const cap = baked(mk('longsleeve', { sleeve: 0.05 }, { cuffButtons: { color: RED, count: 3 } }))[0];
  assert.equal(inked(cap.part, cap.b).n, 0);
  const short = baked(mk('longsleeve', { sleeve: 0.12 }, { cuffButtons: { color: RED, count: 3 } }))[0];
  const s = row(short.part, short.b, 1);
  assert.ok(s.n > 20 && Math.abs(s.to - s.from - (2 * R + PITCH)) < 0.003, `two on a short sleeve: ${s.to - s.from}`);
});

test('a border: its motif in a band along the edge, in whole repeats, past the edge\'s lace, trim and lines', { skip: noSpec }, (t) => {
  const border = (motif, at = ['hem'], width = 0.03) => ({ color: RED, width, motif, at });
  // (the skirt as before knife pleats and a band: a band is painted, so a skirt without a border would bake too)
  const SOFT = { pleatShape: 'soft', waistband: 0 };
  for (const motif of BORDERS) {
    const { part, b } = baked(mk('skirt', SOFT, { border: border(motif) }))[0];
    const x = b.border[0];
    assert.deepEqual([b.border.length, x.edge, x.from, x.width], [1, 'hem', 0.006, 0.03], motif);
    // one loop round the hem, in whole repeats about as long as the motif asks
    const pitch = { diamonds: 1, zigzag: 0.8, waves: 1.2, key: 1.2 }[motif] * 0.03;
    assert.equal(x.lines.length, 1, motif);
    assert.ok(x.lines[0].closed && whole(x.lines[0].scallops) && Math.abs(x.lines[0].length / x.lines[0].scallops - pitch) < 0.02 * pitch, `${motif}: ${JSON.stringify(x.lines)}`);
    // the motif: inside the band and nowhere else, covering a fair share of it
    const ink = inked(part, b, { e: (q) => q.edge('hem') });
    const band = count(part, b, (q) => q.edge('hem') > 0.006 && q.edge('hem') < 0.036);
    assert.ok(ink.e[0] > 0.006 - 0.002 && ink.e[1] < 0.036 + 0.002, `${motif}: ${ink.e}`);
    assert.ok(ink.e[0] < 0.012 && ink.e[1] > 0.03, `${motif}: across the band, ${ink.e}`);
    assert.ok(band.hit > 0.1 * band.all && band.hit < 0.6 * band.all, `${motif}: ${band.hit}/${band.all}`);
    t.diagnostic(`${motif}: ${x.lines[0].scallops} repeats round ${(x.lines[0].length * 1000).toFixed(0)} mm, ${(100 * band.hit / band.all).toFixed(0)} % of its band`);
  }
  // past what the edge has already: lace, then the trim's band with its lines inside it (a wide band), or the band
  // and the lines past it (a narrow one), then 6 mm
  const lace = { color: WHITE, width: 0.02, at: ['hem'] }, stripes = { color: WHITE, count: 2, at: ['hem'] };
  for (const [look, from] of [
    [{ trimWidth: 0.02, colors: { trim: GREEN } }, 0.02 + 0.006],
    [{ lace }, 0.02 + 0.006],
    [{ lace, trimWidth: 0.02, colors: { trim: GREEN }, stripes }, 0.02 + 0.02 + 0.006],
    [{ trimWidth: 0.01, colors: { trim: GREEN }, stripes }, 0.01 + 0.006 + 0.012 + 0.006],
    [{ trimWidth: 0.02, trimAt: ['waist'], colors: { trim: GREEN } }, 0.006],
  ]) {
    const { part, b } = baked(mk('skirt', SOFT, { border: border('diamonds'), ...look }))[0], tag = JSON.stringify(look);
    assert.ok(Math.abs(b.border[0].from - from) < 1e-9, `${tag}: from ${b.border[0].from}`);
    const ink = inked(part, b, { e: (q) => q.edge('hem') });
    assert.ok(ink.n > 1000 && ink.e[0] > from - 0.002 && ink.e[1] < from + 0.03 + 0.002, `${tag}: ${ink.e}`);
    // and what is nearer the edge is as it was without the border, its holes too
    const plain = baked(mk('skirt', SOFT, look))[0];
    if (plain.b) {
      // (baked as finely as the border's picture is)
      const pb = bakePart(plain.part, plain.look, { texel: b.texel });
      assert.deepEqual([b.width, b.height], [pb.width, pb.height], tag);
      let differ = 0;
      const was = [];
      eachTexel(plain.part, pb, (q) => was.push(q));
      let i = 0;
      eachTexel(part, b, (q) => { const p = was[i++]; if (q.edge('hem') < from - 0.003 && (q.alpha !== p.alpha || q.rgb.some((v, k) => v !== p.rgb[k]))) differ++; });
      assert.equal(differ, 0, tag);
    }
  }
  // on a cuff or a collar it is as wide as the part has room for, and left out where that is under 8 mm
  const turned = of(baked(mk('longsleeve', { cuff: 'turned', cuffSize: 0.5 }, { border: border('key', ['cuff'], 0.06) })), 'cuff');
  let depth = 0;
  for (const v of turned.part.edges.cuff) if (v > depth) depth = v;
  assert.ok(depth < 0.07 && Math.abs(turned.b.border[0].width - (depth - 0.006 - 0.003)) < 1e-9, `${turned.b.border[0].width} of ${depth}`);
  assert.equal(turned.b.border[0].lines.length, 2);
  assert.equal(turned.b.border[0].lines[0].scallops, turned.b.border[0].lines[1].scallops);
  const narrow = of(baked(mk('longsleeve', { cuff: 'band', cuffSize: 0 }, { border: border('key', ['cuff'], 0.03) })), 'cuff');
  assert.equal(narrow.b.border, undefined);
  assert.equal(inked(narrow.part, narrow.b).n, 0);
  // a frill has the hem's border, in its folds' shade; the skirt above it none
  const frilled = baked(mk('skirt', { ...SOFT, frill: 0.6 }, { border: border('zigzag', ['hem'], 0.02) }));
  assert.equal(of(frilled, 'skirt').b, null);
  assert.equal(of(frilled, 'frill').b.border[0].edge, 'hem');
});

test('every preset and its variants: a border on the edges borderEdgesOf names and on no other, in whole repeats', { skip: noSpec }, () => {
  const cases = [
    ...Object.keys(PRESETS).map((id) => [id, {}]),
    ...['crew', 'v', 'scoop', 'boat', 'turtle'].map((neckline) => ['tank', { neckline, neckDepth: 0.5 }]),
    ['tshirt', { ruffle: 1 }], ['skirt', { ruffle: 1 }], ['skirt', { pleats: 12 }], ['skirt', { pleats: 24 }], ['dress', { ruffle: 1 }],
    ['skirt', { frill: 0.5 }], ['skirt', { frill: 0.5, petticoat: 0.5 }], ['dress', { petticoat: 1 }], ['apron', { frill: 0.5 }],
    ['jacket', { open: 0 }], ['jacket', { open: 0.3 }], ['jacket', { open: 1 }], ['robe', { open: 0 }], ['robe', { open: 1 }],
    ['longsleeve', { collar: 'stand', cuff: 'band' }], ['longsleeve', { collar: 'flat', cuff: 'turned' }], ['dress', { collar: 'round' }],
    ['jacket', { open: 0.5, collar: 'flat' }], ['jacket', { open: 0, collar: 'flat', cuff: 'turned' }], ['robe', { open: 1, collar: 'round' }],
    ['hoodie', { hood: 'down' }], ['shorts', {}], ['pants', { length: 0.4 }],
  ];
  const W = 0.02, PITCH = 1.2 * W;
  for (const [id, values] of cases) {
    const p = PRESETS[id], tag = `${id} ${JSON.stringify(values)}`;
    const parts = baked(mk(id, values, { border: { color: RED, width: W, motif: 'waves', at: [...EDGES] } }));
    const painted = new Set();
    for (const { part, look, b } of parts) {
      if (!look.border) continue;
      assert.deepEqual((b.border || []).map((x) => x.edge), look.border.at, `${tag} ${part.name}`);
      assert.ok(inked(part, b).n > 30, `${tag} ${part.name}`);
      for (const x of b.border) {
        painted.add(x.edge);
        assert.ok(x.lines.length >= 1 && x.lines.length <= 2, `${tag} ${part.name} ${x.edge}: ${x.lines.length} lines`);
        for (const l of x.lines) {
          assert.ok(whole(l.scallops) && l.scallops >= 1, `${tag} ${part.name} ${x.edge}: ${l.scallops} repeats`);
          const pitch = l.length / l.scallops;
          // (on a band narrower than twice the border, the border is drawn narrower to fit, and so is its repeat)
          const least = ['neckwear', 'wrap'].includes(p.family) ? 0.008 : PITCH * 0.6;
          assert.ok(pitch > least && pitch < PITCH * 1.6, `${tag} ${part.name} ${x.edge}: a repeat of ${(pitch * 1000).toFixed(1)} mm`);
        }
        if (x.lines.length === 2) assert.equal(x.lines[0].scallops, x.lines[1].scallops, `${tag} ${part.name} ${x.edge}`);
        // a line with corners: every span in whole repeats, the two sides of the body alike; only one line across
        // the body's middle has them
        for (const l of x.lines) {
          if (!l.spans) continue;
          assert.equal(x.lines.length, 1, `${tag} ${part.name} ${x.edge}: corners on a ring round a limb`);
          assert.equal(l.spans.reduce((n, sp) => n + sp.repeats, 0), l.scallops, `${tag} ${part.name} ${x.edge}`);
          for (const sp of l.spans) assert.ok(whole(sp.repeats) && sp.repeats >= 1 && sp.length / sp.repeats > PITCH * 0.6 && sp.length / sp.repeats < PITCH * 1.6, `${tag} ${part.name} ${x.edge}: ${JSON.stringify(l.spans)}`);
        }
      }
    }
    assert.deepEqual([...painted].sort(), [...borderEdgesOf(p.family, p.style, { ...p.values, ...values })].sort(), tag);
  }
});

test('a border turns a corner: whole repeats from corner to corner, the two sides of a V alike', { skip: noSpec }, (t) => {
  const border = (motif, at = ['neck'], width = 0.022) => ({ color: RED, width, motif, at });
  // a deep V neckline: its point in front and the point at the back of the neck are corners; over the shoulders,
  // where the front's line meets the back's a step aside, it turns none
  const v = baked(mk('longsleeve', { neckline: 'v', neckDepth: 0.7 }, { border: border('diamonds') }))[0];
  const x = v.b.border[0], line = x.lines[0], reps = line.spans.map((sp) => sp.repeats);
  assert.ok(line.closed && line.spans.length === 2, JSON.stringify(line));
  assert.equal(reps.reduce((n, k) => n + k, 0), line.scallops);
  for (const sp of line.spans) assert.ok(whole(sp.repeats) && Math.abs(sp.length / sp.repeats - 0.022) < 0.2 * 0.022, JSON.stringify(line.spans));
  // (the two sides of the body are cut alike)
  assert.deepEqual(reps, [...reps].reverse());
  // a point's place along the edge is its own, and the two sides' are each other's: the place of a point and of its
  // like across the body add up to a whole turn
  const P = v.part.restCloth || v.part.restPosition, e = v.part.edges.neck, a = [0, 0], b = [0, 0];
  let seen = 0, worst = 0;
  for (let i = 0; i < e.length; i++) {
    if (!(e[i] > x.from && e[i] < x.from + x.width) || P[3 * i] < 0.004) continue;
    assert.ok(x.place(a, P[3 * i], P[3 * i + 1], P[3 * i + 2]) && x.place(b, -P[3 * i], P[3 * i + 1], P[3 * i + 2]));
    const sum = a[0] + b[0], off = Math.abs(sum - Math.round(sum / line.scallops) * line.scallops);
    seen++; worst = Math.max(worst, off);
  }
  assert.ok(seen > 20 && worst < 0.25, `${seen} places, ${worst} repeats apart at most`);
  // a motif's middle is where its place is a whole number (so at each corner, squarely off the edge there): along
  // the middle of the band those texels are a diamond's, in front as round the back
  const first = [0, 0];
  let near = 0;
  eachTexel(v.part, v.b, (q) => {
    if (Math.abs(q.edge('neck') - (x.from + x.width / 2)) > 0.001 || !x.place(first, q.x, q.y, q.z)) return;
    const g = Math.abs(first[0] - Math.round(first[0]));
    if (g < 0.03) { near++; assert.deepEqual(q.rgb, [255, 0, 0], `a middle at ${first[0]}`); }
  });
  assert.ok(near > 20, `${near} texels on a motif's middle`);
  t.diagnostic(`a deep V neckline: ${(line.length * 1000).toFixed(0)} mm in ${line.scallops} repeats, ${line.spans.map((sp) => `${(sp.length * 1000).toFixed(0)} mm in ${sp.repeats}`).join(', ')}`);

  // a round neckline, a hem, a waist and the rings round the limbs turn no corner (a neckline's step over the
  // shoulder and a hem's nick at the middle of the back are none: the line goes on as it came)
  const crew = baked(mk('longsleeve', {}, { border: border('waves', ['neck', 'cuff', 'hem']) }))[0].b.border;
  assert.deepEqual(crew.map((y) => [y.edge, y.lines.length, y.lines.map((l) => l.spans?.length ?? 0)]), [['neck', 1, [0]], ['cuff', 2, [0, 0]], ['hem', 1, [0]]]);
  for (const [id, values] of [['longsleeve', { neckline: 'scoop' }], ['dress', {}], ['crop', {}], ['shirt', {}]]) {
    const y = baked(mk(id, values, { border: border('waves') }))[0].b.border[0];
    assert.ok(y.lines.length === 1 && !y.lines[0].spans, `${id}: ${JSON.stringify(y.lines)}`);
  }
  for (const [id, values, at] of [['skirt', {}, ['waist', 'hem']], ['jacket', {}, ['cuff', 'hem']], ['leggings', {}, ['waist', 'hem']], ['tank', {}, ['neck', 'hem']], ['boots', {}, ['cuff']]]) {
    for (const part of baked(mk(id, values, { border: border('key', at, 0.02) }))) for (const y of part.b?.border || []) assert.ok(y.lines.every((l) => !l.spans), `${id} ${y.edge}: ${JSON.stringify(y.lines)}`);
  }
  // where a line has no corner a vertex's place is the one its line was cut by, as lace's is, to within the easing
  // of the line it is placed along (a twentieth of a repeat on a hem)
  const hem = baked(mk('skirt', {}, { border: border('zigzag', ['hem'], 0.03) }))[0], h = hem.b.border[0], HP = hem.part.restCloth || hem.part.restPosition, he = hem.part.edges.hem;
  let same = 0;
  for (let i = 0; i < he.length; i++) {
    if (!(he[i] < 0.03)) continue;
    assert.ok(h.place(a, HP[3 * i], HP[3 * i + 1], HP[3 * i + 2]));
    const d = Math.abs(a[0] - h.phase[i]);
    assert.ok(Math.min(d, h.lines[0].scallops - d) < 0.05, `vertex ${i}: ${a[0]} and ${h.phase[i]}`);
    same++;
  }
  assert.ok(same > 100);
});

test('a border\'s corners on other bodies and other necklines: a V\'s point and no shoulder, the two sides alike', { skip: noSpec }, (t) => {
  const border = { color: RED, width: 0.022, motif: 'diamonds', at: ['neck'] };
  const bodies = [['Spec', undefined], ['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.slender': -1, 'body.waistSize': 1 }], ['tall', { 'body.height': 1 }], ['short', { 'body.height': -1 }]];
  const a = [0, 0], b = [0, 0];
  for (const [name, e] of bodies) {
    const opts = e ? { on: shapedBody(e) } : undefined, seen = [];
    for (const [id, values, corners] of [
      ['longsleeve', { neckline: 'v' }, [1, 1]], ['longsleeve', { neckline: 'v', neckDepth: 0.3 }, [1, 1]], ['longsleeve', { neckline: 'v', neckDepth: 0.7 }, [1, 2]],
      ['longsleeve', { neckline: 'v', neckDepth: 1 }, [1, 2]], ['dress', { neckline: 'v' }, [1, 1]], ['tank', { neckline: 'v' }, [1, 1]],
      ['longsleeve', {}, [0, 0]], ['longsleeve', { neckline: 'scoop' }, [0, 0]], ['dress', {}, [0, 0]], ['shirt', {}, [0, 0]], ['crop', {}, [0, 0]],
    ]) {
      const tag = `${name} ${id} ${JSON.stringify(values)}`;
      const { part, b: bk } = baked(mk(id, values, { border }), opts)[0], x = bk.border[0], line = x.lines[0];
      assert.equal(x.lines.length, 1, tag);
      const spans = line.spans || [];
      assert.ok(spans.length >= corners[0] && spans.length <= corners[1], `${tag}: ${JSON.stringify(line)}`);
      seen.push(spans.length);
      if (!spans.length) continue;
      // cut alike on the two sides, and a point's place and its like's across the body add up to a whole turn
      assert.deepEqual(spans.map((sp) => sp.repeats), spans.map((sp) => sp.repeats).reverse(), tag);
      const P = part.restCloth || part.restPosition, ed = part.edges.neck;
      let n = 0, worst = 0;
      for (let i = 0; i < ed.length; i++) {
        if (!(ed[i] > x.from && ed[i] < x.from + x.width) || P[3 * i] < 0.004) continue;
        assert.ok(x.place(a, P[3 * i], P[3 * i + 1], P[3 * i + 2]) && x.place(b, -P[3 * i], P[3 * i + 1], P[3 * i + 2]), tag);
        const sum = a[0] + b[0], off = Math.abs(sum - Math.round(sum / line.scallops) * line.scallops);
        n++; worst = Math.max(worst, off);
      }
      assert.ok(n > 20 && worst < 0.3, `${tag}: ${n} places, ${worst} repeats apart at most`);
    }
    t.diagnostic(`${name}: corners ${seen.join(' ')}`);
  }
});

test('a boot\'s lacing: eyelets up the front of each shaft and a lace crossing between them; no other shoe, no other closure', { skip: noSpec }, (t) => {
  const lacing = { type: 'lacing', color: RED };
  const rows = {};
  for (const length of [0, 0.6, 1]) {
    const { part, b } = baked(mk('boots', { length }, { closure: lacing }))[0], f = part.frame, tag = `length ${length}`;
    const pitch = 0.021, top = f.bootTop - 0.016, last = Math.floor((top - (f.bootBottom + 0.0028)) / pitch);
    rows[length] = last + 1;
    for (const sx of [-1, 1]) {
      // the shaft's front line: the middle of the cloth that faces forward, at each height
      const front = [];
      eachTexel(part, b, (q) => { if (q.x * sx > 0 && q.nz > 0.5 && q.y > f.bootBottom && q.y < f.bootTop) front.push(q); });
      const at = (y) => { let n = 0, s = 0; for (const q of front) if (Math.abs(q.y - y) < 0.006) { n++; s += q.x; } return s / n; };
      const ink = inked(part, b, { y: (q) => q.y, nz: (q) => q.nz, x: (q) => q.x }, (q) => q.x * sx > 0);
      assert.ok(ink.n > 60 * last, `${tag} ${sx}: ${ink.n} texels`);
      // from the top's eyelets down to the last row, all of it on the front
      assert.ok(Math.abs(ink.y[1] - (top + 0.0028)) < 0.003 && Math.abs(ink.y[0] - (top - last * pitch - 0.0028)) < 0.003, `${tag} ${sx}: ${ink.y} for ${top} down ${last} rows`);
      assert.ok(ink.nz[0] > 0.25 && ink.y[0] > f.bootBottom - 0.004, `${tag} ${sx}: ${JSON.stringify(ink)}`);
      // 26 mm between the two rows of eyelets, centred on the shaft's front
      for (const k of [0, Math.floor(last / 2), last]) {
        const y = top - k * pitch, c = at(y);
        const row = inked(part, b, { x: (q) => q.x }, (q) => q.x * sx > 0 && Math.abs(q.y - y) < 0.002);
        assert.ok(Math.abs(row.x[1] - row.x[0] - (0.026 + 2 * 0.0028)) < 0.004, `${tag} ${sx} row ${k}: ${(row.x[1] - row.x[0]) * 1000} mm across`);
        assert.ok(Math.abs((row.x[0] + row.x[1]) / 2 - c) < 0.006, `${tag} ${sx} row ${k}: at ${(row.x[0] + row.x[1]) / 2}, the front's middle ${c}`);
      }
    }
    t.diagnostic(`${tag}: ${last + 1} rows of eyelets from ${(f.bootBottom * 100).toFixed(1)} to ${(f.bootTop * 100).toFixed(1)} cm, ${b.width}x${b.height}`);
  }
  assert.ok(rows[0] >= 4 && rows[1] > rows[0.6] && rows[0.6] > rows[0], JSON.stringify(rows));
  // under the top's trim and lace
  const trimmed = baked(mk('boots', {}, { closure: lacing, trimWidth: 0.02, colors: { trim: GREEN }, lace: { color: WHITE, width: 0.02, at: ['cuff'] } }))[0];
  assert.ok(inked(trimmed.part, trimmed.b, { e: (q) => q.edge('cuff') }).e[0] > 0.04 + 0.003);
  // a shoe takes none; a boot no zip, no buttons and no braid
  assert.equal(baked(mk('shoes', {}, { closure: lacing }))[0].b.rgb.some((v, i) => i % 3 === 0 && v > 140), false);
  for (const type of ['buttons', 'double', 'zip', 'braid']) {
    const other = baked(mk('boots', {}, { closure: { type, color: RED } }))[0];
    assert.equal(inked(other.part, other.b).n, 0, type);
  }
});

test('the bodice\'s lacing and every earlier closure are painted as they were', { skip: noSpec }, () => {
  // (their pinned pictures are in outfit-details.test.mjs; here: the same recipe bakes the same bytes with the new
  // fields set to none as with them absent)
  for (const type of ['buttons', 'double', 'zip', 'lacing']) {
    const r = newRecipe('dress', { look: { closure: { type, color: '#fcd5ce' } } }), old = structuredClone(r);
    delete old.look.cuffButtons; delete old.look.border;
    const a = baked(r), b = baked(old);
    assert.deepEqual(a.map((p) => p.b && pngHash(p.b)), b.map((p) => p.b && pngHash(p.b)), type);
  }
});

test('items: a jacket with braid, buttons at its cuffs and a border, a bordered skirt and laced boots check clean, and wear on a reshaped body', { skip: noSpec }, async (t) => {
  const gold = '#d9b44a';
  const recipes = [
    newRecipe('jacket', { values: { open: 0, cuff: 'turned' }, look: { colors: { base: '#7a1f2b', cuff: '#2b2b3a' }, closure: { type: 'braid', color: gold }, cuffButtons: { color: gold, count: 2 }, border: { color: gold, width: 0.025, motif: 'key', at: ['hem'] } } }),
    newRecipe('skirt', { values: { frill: 0.4 }, look: { border: { color: gold, width: 0.02, motif: 'waves', at: ['hem'] } } }),
    newRecipe('boots', { look: { closure: { type: 'lacing', color: '#e8e0d0' } } }),
  ];
  const made = await outfitItems(spec(), recipes, { meta: META });
  const pictures = (bytes) => {
    const glb = parseGlb(bytes);
    return glb.json.materials.filter((x) => !/^N00/.test(x.name) && x.pbrMetallicRoughness?.baseColorTexture).map((x) => `${x.name} ${x.alphaMode || 'OPAQUE'}`);
  };
  for (const [i, m] of made.entries()) {
    assert.deepEqual(await checkItem(m.bytes), [], recipes[i].preset);
    const item = await readItem(m.bytes);
    const doc = JSON.parse(new TextDecoder().decode(item.entries.get('extensions/x-xocialize.outfit-recipe/recipe.json')));
    assert.equal(doc.bake, OUTFIT_BAKE_VERSION);
    assert.deepEqual(doc.recipe.look.closure ?? null, recipes[i].look.closure ?? null);
    assert.deepEqual(doc.recipe.look.border ?? null, recipes[i].look.border ?? null);
    assert.deepEqual(doc.recipe.look.cuffButtons ?? null, recipes[i].look.cuffButtons ?? null);
  }
  const wear = async (edits) => {
    const b = createBundle({ avatar: spec() }), ids = [];
    for (const m of made) { const { id } = await addItem(b, m.bytes); await putOn(b, id); ids.push(id); }
    if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
    return { ids, r: await drawAvatar(b, { spec: spec() }) };
  };
  const onSpec = await wear(null), want = pictures(onSpec.r.bytes);
  // nothing here is cut out: every painted part is a whole picture
  assert.ok(want.length >= 5 && want.every((x) => / OPAQUE$/.test(x)), JSON.stringify(want));
  for (const edits of [{ 'body.slender': 1, 'body.waistSize': -1 }, { 'body.physique': 1, 'body.height': -1 }]) {
    const { ids, r } = await wear(edits), tag = JSON.stringify(edits);
    // the jacket and the skirt are built again from their recipes on that body; boots worn with a skirt are laid on
    // by their bones, their picture as it was baked (worn with trousers they are built again: outfit-shod.test.mjs)
    assert.deepEqual(ids.map((id) => r.methods[id]), ['recipe', 'recipe', 'bones'], tag);
    assert.deepEqual(pictures(r.bytes), want, tag);
  }
  t.diagnostic(`painted: ${want.join(', ')}`);
});

test('on a reshaped body (an adaptive recipe) they sit by that body: its sleeves\' ends, its hem, its shafts', { skip: noSpec }, (t) => {
  const top = mk('longsleeve', {}, { closure: { type: 'braid', color: RED }, cuffButtons: { color: RED, count: 2 } });
  const skirt = mk('skirt', {}, { border: { color: RED, width: 0.03, motif: 'diamonds', at: ['hem'] } });
  const boots = mk('boots', {}, { closure: { type: 'lacing', color: RED } });
  const onSpec = baked(skirt)[0].b.border[0].lines[0];
  for (const [name, e] of [['thin', { 'body.slender': 1, 'body.waistSize': -1 }], ['heavy', { 'body.slender': -1, 'body.waistSize': 1 }], ['tall', { 'body.height': 1 }], ['short', { 'body.height': -1 }]]) {
    const on = shapedBody(e);
    // the braid between that body's neckline and waist; the buttons 8 mm in from that body's sleeves' ends
    const a = baked(top, { on })[0], F = a.part.frame;
    const braid = inked(a.part, a.b, { y: (q) => q.y }, (q) => Math.abs(q.x) < 0.09 && q.nz > 0.25);
    assert.ok(braid.n > 1500 && braid.y[1] < F.frontTop && braid.y[0] > Math.max(F.frontBottom, F.laceBottom), `${name}: braid ${JSON.stringify(braid)}`);
    for (const sx of [-1, 1]) {
      const row = inked(a.part, a.b, { e: (q) => q.edge('cuff') }, (q) => q.x * sx > 0.2);
      assert.ok(row.n > 30 && Math.abs(row.e[0] - 0.008) < 0.003 && Math.abs(row.e[1] - (0.008 + 0.011 + 0.016)) < 0.003, `${name} ${sx}: buttons ${JSON.stringify(row)}`);
    }
    // the border round that body's hem, in whole repeats
    const s = baked(skirt, { on })[0], line = s.b.border[0].lines[0];
    assert.ok(line.closed && whole(line.scallops) && Math.abs(line.length / line.scallops - 0.03) < 0.001, `${name}: ${JSON.stringify(line)}`);
    const ink = inked(s.part, s.b, { e: (q) => q.edge('hem') });
    assert.ok(ink.n > 1000 && ink.e[0] > 0.004 && ink.e[1] < 0.038, `${name}: border ${JSON.stringify(ink)}`);
    // the lacing up that body's shafts, on their fronts
    const bt = baked(boots, { on })[0], G = bt.part.frame;
    for (const sx of [-1, 1]) {
      const lace = inked(bt.part, bt.b, { y: (q) => q.y, nz: (q) => q.nz }, (q) => q.x * sx > 0);
      assert.ok(lace.n > 400 && lace.nz[0] > 0.25 && lace.y[0] > G.bootBottom - 0.004 && lace.y[1] < G.bootTop, `${name} ${sx}: lacing ${JSON.stringify(lace)}`);
    }
    t.diagnostic(`${name}: the hem ${(line.length * 1000).toFixed(0)} mm round in ${line.scallops} repeats (${(onSpec.length * 1000).toFixed(0)} mm in ${onSpec.scallops} on Spec)`);
  }
});

test('a recipe document with them rebuilds as it was made', { skip: noSpec }, () => {
  const r = mk('boots', {}, { closure: { type: 'lacing', color: '#e8e0d0' }, border: { color: '#d9b44a', width: 0.02, motif: 'zigzag', at: ['cuff'] } });
  const g = makeGarment(body(), r), look = partLooks(r.look, g.parts)[0];
  assert.equal(recipeDocument(r, g.parts).bake, OUTFIT_BAKE_VERSION);
  const a = bakePart(g.parts[0], look), b = bakePart(makeGarment(body(), structuredClone(r)).parts[0], structuredClone(look));
  assert.equal(pngHash(a), pngHash(b));
  // nothing of it is cut out
  assert.equal(a.alpha, null);
});

test('pinned: each bakes to the same bytes in Node, in a browser\'s page and in the Mac app\'s page', { skip: noSpec }, () => {
  // (as the Item Designer makes them: a preset with the detail in its usual colour)
  const pin = (id, values, look, name) => {
    const r = newRecipe(id, { values, look });
    const g = makeGarment(body(), r), k = g.parts.findIndex((p) => p.name === name);
    return pngHash(bakePart(g.parts[k], partLooks(r.look, g.parts)[k]));
  };
  const gold = '#d9b44a', border = (motif, at, width = 0.03) => ({ color: gold, width, motif, at });
  const got = {
    'braid/shut': pin('jacket', { open: 0 }, { closure: { type: 'braid', color: gold } }, 'shell'),
    'braid/open': pin('jacket', { open: 0.4 }, { closure: { type: 'braid', color: gold } }, 'shell'),
    'cuff buttons/sleeve': pin('longsleeve', {}, { cuffButtons: { color: gold, count: 2 } }, 'shell'),
    'cuff buttons/turned cuff': pin('longsleeve', { cuff: 'turned' }, { cuffButtons: { color: gold, count: 2 } }, 'cuff'),
    'border diamonds/skirt': pin('skirt', { pleatShape: 'soft', waistband: 0 }, { border: border('diamonds', ['hem']) }, 'skirt'),
    'border zigzag/frill': pin('skirt', { frill: 0.5 }, { border: border('zigzag', ['hem'], 0.02) }, 'frill'),
    'border waves/top': pin('longsleeve', {}, { border: border('waves', ['neck', 'cuff', 'hem'], 0.02) }, 'shell'),
    'border key/dress skirt': pin('dress', {}, { border: border('key', ['hem']) }, 'skirt'),
    'border diamonds/V neckline': pin('longsleeve', { neckline: 'v', neckDepth: 0.7 }, { border: border('diamonds', ['neck'], 0.022) }, 'shell'),
    'boot lacing': pin('boots', {}, { closure: { type: 'lacing', color: '#e8e0d0' } }, 'shell'),
  };
  assert.deepEqual(got, PINNED);
});

// (Node 26, Chromium's page and the Mac app's WebKit page, 2026-12-08)
const PINNED = {
  'braid/shut': '1f6c06302ae66243',
  'braid/open': 'b78bfe09409a5897',
  'cuff buttons/sleeve': '4d9b1f15dabe1eb8',
  'cuff buttons/turned cuff': 'ecf35a7a7db5540c',
  'border diamonds/skirt': '75feda8f4ee9474d',
  'border zigzag/frill': 'b3d24da148db4810',
  'border waves/top': 'd5dd74dac2d1908f',
  'border key/dress skirt': '69e56cf49254eef5',
  'border diamonds/V neckline': '0ee1e01d7825ff48',
  'boot lacing': '78450a981a7ea0a0',
};
