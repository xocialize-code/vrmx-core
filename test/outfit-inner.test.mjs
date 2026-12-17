// Underwear and swimwear (family `inner`): one construction, the look saying which. A top on straps, a bandeau, a
// bottom and a suit in one piece, cut from Spec's skin and worn under everything else (layer 0.25).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES, newRecipe, makeGarment, outfitBody, wornOver, buildOutfit, layerOfRecipe, lengthSpan, SPEC_LANDMARKS } from '../src/outfit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const INNER = ['bra', 'sporttop', 'bandeau', 'briefs', 'boyshorts', 'swimsuit'];

test('the family: four styles, the presets name them, and it lies under every other layer', () => {
  assert.deepEqual(Object.keys(FAMILIES.inner.styles), ['top', 'bandeau', 'brief', 'suit']);
  for (const id of INNER) assert.equal(newRecipe(id).family, 'inner', id);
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
