// Underwear and swimwear (family `inner`): one construction, the look saying which. A top on straps, a bandeau, a
// bottom and a suit in one piece, cut from Spec's skin and worn under everything else (layer 0.25).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES, FIELDS, newRecipe, makeGarment, outfitBody, wornOver, buildOutfit, layerOfRecipe, lengthSpan, SPEC_LANDMARKS } from '../src/outfit/index.js';
import { specVrm, noSpec } from './helpers.mjs';
import { itemsClash, innerProblem, displacedBy, slotProblems, emptyCloset, addItem, putOn, closetOf } from '../src/closet/index.js';
import { outfitItems, cannotWearTogether } from '../src/outfit/index.js';
import { createBundle, writeBundle } from '../src/vrmxa.js';
import { readItem } from '../src/vrmxw.js';
import { checkBundle, checkItem } from '../src/checker.js';
import { slotClashes } from '../src/import/session.js';
import { specChecker } from '../src/node/spec-check.js';
import { setDocument } from '../src/index.js';
import { ITEM_TYPES } from '../src/vocab.js';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const as = (slot, type) => ({ slot, type });
const BRA = as('inner', 'innerTop'), BRIEFS = as('inner', 'innerBottom'), SUIT = as('inner', 'innerSuit'), ODD = as('inner', 'x-acme.body');
const SHIRT = as('tops', 'top'), TROUSERS = as('bottoms', 'pants'), SKIRT = as('bottoms', 'skirt'), DRESS = as('onepiece', 'dress'), TIGHTS = as('legwear', 'legwear');
// VRMX-A §7.2's table (D51b, D51e): [name, a, b, worn together]
const CASES = [
  ['a bra and briefs', BRA, BRIEFS, true],
  ['a bra and a shirt', BRA, SHIRT, true],
  ['briefs and trousers', BRIEFS, TROUSERS, true],
  ['briefs and a skirt', BRIEFS, SKIRT, true],
  ['briefs and a dress', BRIEFS, DRESS, true],
  ['a swimsuit and tights', SUIT, TIGHTS, true],
  ['a swimsuit and a skirt', SUIT, SKIRT, true],
  ['two bras', BRA, BRA, false],
  ['two pairs of briefs', BRIEFS, BRIEFS, false],
  ['a swimsuit and a bra', SUIT, BRA, false],
  ['a swimsuit and briefs', SUIT, BRIEFS, false],
  ['an item of another type in inner, and briefs', ODD, BRIEFS, false],
];

const INNER = ['bra', 'sporttop', 'bandeau', 'briefs', 'boyshorts', 'swimsuit'];

test('the family: four styles, the presets name them, and it lies under every other layer', () => {
  assert.deepEqual(Object.keys(FAMILIES.inner.styles), ['top', 'bandeau', 'brief', 'suit']);
  for (const id of INNER) assert.equal(newRecipe(id).family, 'inner', id);
  // each in the thinnest cloth (the operator's, 2026-12-17)
  for (const id of INNER) assert.equal(newRecipe(id).values.thickness, FIELDS.thickness.min, id);
  for (const other of ['tank', 'leggings', 'socks', 'skirt', 'dress', 'jacket']) assert.ok(layerOfRecipe(newRecipe('bra')) < layerOfRecipe(newRecipe(other)), other);
  // the top's length is its band's lower edge, from under the bust to the waist; a bottom's is not a height
  const L = SPEC_LANDMARKS;
  assert.deepEqual(lengthSpan('inner', 'top', L), [L.underbustY - 0.012, L.waistY + 0.01]);
  assert.equal(lengthSpan('inner', 'brief', L), null);
});

test('worn with clothes, every other garment is built over it, whatever the order', () => {
  for (const under of ['bra', 'briefs', 'swimsuit']) {
    for (const over of ['tank', 'tshirt', 'leggings', 'pants', 'skirt', 'dress']) {
      const a = newRecipe(under), b = newRecipe(over);
      assert.deepEqual(wornOver([a, b]), [[], [0]], `${over} named after ${under}`);
      assert.deepEqual(wornOver([b, a]), [[1], []], `${over} named before ${under}`);
    }
  }
});

// the connected pieces of a part's triangles, its vertices welded where they meet (a part repeats a vertex at a seam
// of its texture: on the top of the shoulder, between the legs)
function pieces(part) {
  const up = Array.from({ length: part.count }, (_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const at = new Map();
  for (let i = 0; i < part.count; i++) {
    const k = [0, 1, 2].map((c) => Math.round(part.position[i * 3 + c] * 1e5)).join();
    if (at.has(k)) up[find(i)] = find(at.get(k)); else at.set(k, i);
  }
  const ix = part.index;
  for (let t = 0; t < ix.length; t += 3) { const a = find(ix[t]); up[find(ix[t + 1])] = a; up[find(ix[t + 2])] = a; }
  return new Set(Array.from({ length: part.count }, (_, i) => find(i)).filter((_, i) => ix.includes(i))).size;
}

test('every style builds in one piece on Spec, at the ends of its values too', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm());
  const tries = [
    ...INNER.map((id) => newRecipe(id)),
    newRecipe('bra', { values: { length: 0, cover: 0, gore: 1 } }), newRecipe('bra', { values: { length: 1, cover: 1, gore: 0 } }),
    newRecipe('bandeau', { values: { cover: 0 } }), newRecipe('bandeau', { values: { length: 1, cover: 1 } }),
    newRecipe('briefs', { values: { rise: 0, cut: 1 } }), newRecipe('briefs', { values: { rise: 1, cut: 0 } }), newRecipe('briefs', { values: { rise: 0, cut: 0 } }),
    newRecipe('swimsuit', { values: { cover: 0, gore: 1, cut: 1 } }), newRecipe('swimsuit', { values: { cover: 1, gore: 0, cut: 0 } }),
    // the straps: straight over the shoulders at 10 and 40 mm, and a halter round the neck, on a top and a suit
    newRecipe('bra', { values: { strapWidth: 0 } }), newRecipe('bra', { values: { strapWidth: 1 } }),
    newRecipe('bra', { values: { straps: 'halter' } }), newRecipe('bra', { values: { straps: 'halter', cover: 0.2, gore: 1, strapWidth: 0 } }),
    newRecipe('swimsuit', { values: { straps: 'halter', strapWidth: 1 } }),
  ];
  for (const r of tries) {
    const g = makeGarment(body, r);
    const what = `${r.style} ${JSON.stringify(r.values)}`;
    assert.equal(g.parts.length, 1, what);
    assert.ok(g.parts[0].count > 200, `${what}: ${g.parts[0].count} vertices`);
    // a strap narrower than the skin's triangles is split finer before it is cut, so it is whole: one piece, the
    // straps joined to the band behind (before, the back straps came out in islands)
    assert.equal(pieces(g.parts[0]), 1, `${what}: in one piece`);
  }
});

test('a bottom\'s leg openings climb from the crotch to the side of the hip; cut 0 is short legs', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm());
  // the lowest the cloth comes at a distance out from the middle, on the front
  const lowest = (g, x0, x1) => { const P = g.parts[0].position; let y = Infinity; for (let i = 0; i < P.length; i += 3) { const x = Math.abs(P[i]); if (x >= x0 && x < x1 && P[i + 2] > 0.02) y = Math.min(y, P[i + 1]); } return y; };
  const brief = makeGarment(body, newRecipe('briefs'));
  assert.ok(lowest(brief, 0.11, 0.15) - lowest(brief, 0, 0.02) > 0.05, 'at the side the opening is over 5 cm above the crotch');
  const high = makeGarment(body, newRecipe('briefs', { values: { rise: 0.6, cut: 1 } }));
  assert.ok(lowest(high, 0.11, 0.15) > lowest(brief, 0.11, 0.15) + 0.02, 'cut higher, it reaches higher at the side');
  const shorts = makeGarment(body, newRecipe('boyshorts'));
  assert.ok(lowest(shorts, 0.11, 0.15) < lowest(shorts, 0, 0.02), 'cut 0: the legs come down past the crotch at the side');
});

// how many of the inner garment's points stand further out from the skin than the outer garment beside them
function through(body, inner, outer) {
  const P = body.pos, N = body.weldNormal, W = body.weldOf;
  const pts = (g) => g.parts.flatMap((p) => Array.from({ length: p.count }, (_, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]]));
  const I = pts(inner), O = pts(outer);
  const nearest = (list, p, r) => { let best = -1, bd = r; list.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (d < bd) { bd = d; best = i; } }); return best; };
  const skin = Array.from({ length: body.count }, (_, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
  let met = 0, out = 0;
  for (const v of I.filter((_, k) => k % 3 === 0)) {
    const o = nearest(O, v, 0.012); if (o < 0) continue;
    const s = nearest(skin, v, 0.03); if (s < 0) continue;
    met++;
    const n = [N[W[s] * 3], N[W[s] * 3 + 1], N[W[s] * 3 + 2]], sp = skin[s];
    const off = (q) => (q[0] - sp[0]) * n[0] + (q[1] - sp[1]) * n[1] + (q[2] - sp[2]) * n[2];
    if (off(v) - off(O[o]) > 0.0003) out++;
  }
  return { met, out };
}

test('built over it, a tank top and a crop top hide the top under them', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm());
  for (const [under, over] of [['bra', 'tank'], ['sporttop', 'crop'], ['swimsuit', 'tank']]) {
    const [a, b] = buildOutfit(body, [newRecipe(under), newRecipe(over)]);
    const t = through(body, a, b);
    assert.ok(t.met > 30, `${under} under ${over}: ${t.met} points met`);
    assert.equal(t.out, 0, `${under} under ${over}: ${t.out} of ${t.met} through`);
  }
});

test('the rule (VRMX-A §7.2, D51b, D51e): a top and a bottom, or one alone, and nothing else takes them off', () => {
  for (const [name, a, b, together] of CASES) {
    assert.equal(itemsClash(a, b), !together, name);
    assert.equal(itemsClash(b, a), !together, `${name}, the other way round`);
    const c = emptyCloset();
    c.items = [{ id: 'a', name: 'A', ...a }, { id: 'b', name: 'B', ...b }];
    c.worn.items = ['a'];
    assert.deepEqual(displacedBy(c, 'b'), together ? [] : ['a'], `${name}: b put on over a`);
    c.worn.items = ['b'];
    assert.deepEqual(displacedBy(c, 'a'), together ? [] : ['b'], `${name}: a put on over b`);
    assert.equal(slotProblems(c, ['a', 'b']).length > 0, !together, `${name}: a list of both`);
  }
  assert.equal(innerProblem([BRA, BRIEFS, SHIRT, TROUSERS]), null);
  assert.match(innerProblem([BRA, BRIEFS, SUIT]), /worn alone there/);
  assert.match(innerProblem([BRA, BRA]), /one top and one bottom/);
  // the outfit's garments say the same
  const pair = (x, y) => cannotWearTogether(newRecipe(x), newRecipe(y));
  assert.ok(!pair('bra', 'briefs') && !pair('swimsuit', 'skirt') && pair('bra', 'bandeau') && pair('swimsuit', 'briefs'));
  // the import: a top and a bottom come in together; two tops would leave one a spare
  const g = (id, name, type) => ({ id, name, slot: 'inner', type, status: 'waiting' });
  assert.deepEqual(slotClashes({ groups: [g('a', 'Bra', 'innerTop'), g('b', 'Briefs', 'innerBottom')] }), []);
  assert.deepEqual(slotClashes({ groups: [g('a', 'Bra', 'innerTop'), g('b', 'Top', 'innerTop')] }).map((c) => c.slot), ['inner']);
});

test('items: each style written as its type in inner, checking clean, put on under clothes', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm();
  const made = await outfitItems(SPEC, ['bra', 'briefs', 'swimsuit', 'tshirt', 'pants', 'skirt'].map((id) => newRecipe(id)), { meta: META });
  const [bra, briefs, suit, tee, trousers, skirt] = made.map((m) => m.bytes);
  for (const [bytes, type] of [[bra, 'innerTop'], [briefs, 'innerBottom'], [suit, 'innerSuit']]) {
    const m = (await readItem(bytes)).manifest;
    assert.deepEqual([m.slot, m.type, m.kind, m.fit], ['inner', type, 'worn', ITEM_TYPES[type].fit]);
    assert.deepEqual((await checkItem(bytes)).filter((f) => f.severity !== 'info'), [], type);
    assert.deepEqual(specChecker().checkFile(bytes, { name: 'it.vrmxw' }).filter((f) => f.severity !== 'info'), [], type);
  }
  const wearing = async (list) => {
    const b = createBundle({ avatar: SPEC }), ids = [];
    for (const bytes of list) { const { id } = await addItem(b, bytes); ids.push(id); await putOn(b, id); }
    return { b, worn: closetOf(b).worn.items.map((x) => ids.indexOf(x)) };
  };
  // under a shirt and trousers, or a skirt, in any order: nothing is taken off
  for (const list of [[bra, briefs, tee, trousers], [tee, trousers, briefs, bra], [skirt, suit, tee]]) {
    const w = await wearing(list);
    assert.deepEqual(w.worn, list.map((_, i) => i));
    assert.deepEqual((await checkBundle(await writeBundle(w.b))).filter((f) => f.severity === 'error'), []);
  }
  // a suit takes the bra and the briefs off, and either of them the suit
  assert.deepEqual((await wearing([bra, briefs, tee, suit])).worn, [2, 3]);
  assert.deepEqual((await wearing([suit, tee, bra])).worn, [1, 2]);
  // both checkers refuse a character saved wearing a suit with a bra
  const b = createBundle({ avatar: SPEC });
  const x = await addItem(b, suit), y = await addItem(b, bra);
  const c = closetOf(b);
  c.worn.items = [x.id, y.id];
  setDocument(b, 'closet', c);
  const bytes = await writeBundle(b);
  assert.deepEqual([...new Set((await checkBundle(bytes)).filter((f) => f.severity === 'error').map((f) => f.code))], ['closet.c4']);
  assert.deepEqual([...new Set(specChecker().checkFile(bytes, { name: 'case.vrmxa' }).filter((f) => f.severity === 'error').map((f) => f.code))], ['closet.c4']);
});

test('straps run straight: over the shoulders to the top of the shoulder, or a halter to the side of the neck and round it', { skip: noSpec, timeout: 600000 }, () => {
  const body = outfitBody(specVrm());
  const L = SPEC_LANDMARKS;
  const pts = (g) => { const P = g.parts[0].position; return Array.from({ length: P.length / 3 }, (_, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); };
  // the strap's middle at each height, from just over the cup to the top of the shoulder (3.9 cm over shoulderY),
  // where it is only strap (under 5 cm across)
  const middles = (g) => {
    const out = [];
    for (let y = 1.21; y <= L.shoulderY + 0.036; y += 0.005) {
      const xs = pts(g).filter((p) => p[0] > 0.02 && p[2] > -0.03 && Math.abs(p[1] - y) < 0.002).map((p) => p[0]);
      if (xs.length > 2 && Math.max(...xs) - Math.min(...xs) < 0.05) out.push([y, (Math.min(...xs) + Math.max(...xs)) / 2]);
    }
    return out;
  };
  for (const [id, values] of [['bra', {}], ['bra', { strapWidth: 1 }], ['swimsuit', {}]]) {
    const m = middles(makeGarment(body, newRecipe(id, { values })));
    assert.ok(m.length >= 12 && m.at(-1)[0] > L.shoulderY + 0.025, JSON.stringify(m));
    // one straight line, nearly upright (the operator's, 2026-12-17): from 4 to 14 mm further out at the top of the
    // shoulder than over the cup (one that leaned 3 cm read as slanting), and every middle within 2 mm of the line
    // through the first and the last (a line that stopped at shoulderY went straight up for the last 3 cm, off it)
    const [a, b] = [m[0], m.at(-1)];
    assert.ok(b[1] - a[1] > 0.004 && b[1] - a[1] < 0.014, `${id} leans ${b[1] - a[1]}`);
    for (const [y, x] of m) assert.ok(Math.abs(x - (a[1] + ((y - a[0]) / (b[0] - a[0])) * (b[1] - a[1]))) < 0.002, `${id} ${JSON.stringify(values)} at ${y.toFixed(3)}: ${x.toFixed(4)}`);
  }
  const narrow = makeGarment(body, newRecipe('bra', { values: { strapWidth: 0 } })), wide = makeGarment(body, newRecipe('bra', { values: { strapWidth: 1 } }));
  const across = (g) => { const xs = pts(g).filter((p) => p[0] > 0.02 && p[2] > 0.01 && Math.abs(p[1] - 1.235) < 0.002).map((p) => p[0]); return Math.max(...xs) - Math.min(...xs); };
  assert.ok(across(narrow) < 0.016 && across(wide) > 0.035, `${across(narrow)} ${across(wide)}`);
  // a halter: nothing on the back between the band and the neck, and a band behind the neck
  const halter = pts(makeGarment(body, newRecipe('bra', { values: { straps: 'halter' } })));
  assert.equal(halter.filter((p) => p[2] < L.hipsZ - 0.03 && p[1] > L.underbustY + 0.08 && p[1] < L.shoulderY).length, 0);
  assert.ok(halter.filter((p) => p[2] < L.hipsZ - 0.045 && Math.abs(p[0]) < 0.01 && Math.abs(p[1] - L.neckBaseY - 0.018) < 0.012).length > 0);
});
