// Builder 4 (src/outfit/build.js OUTFIT_BUILDER_VERSION, 2026-12-09): where a shell is pushed out over what is worn
// under it, its open edges go out and stay where they were cut (src/outfit/clear.js turnEdges). Every measure here
// was taken on builder 3 first; the number it gave then is in the comment beside the limit it has to keep now.
//
// A shell's ease tapers to nothing at its edges, so its own normal leans over the edge there: down at a hem, toward
// the middle at an open front. Builder 3 pushed every vertex along its own normal, so over thick clothes
//
//   1. an open front's two edges went toward each other and through each other;
//   2. a hem went down instead of out;
//   3. the edge, a smooth line as cut, was thrown about by centimetres;
//   4. the cloth that was pushed the wrong way stayed inside what it should have cleared;
//   5. and a robe's bodice, whose lower edge lies over the top of its skirt, came up off it in places.
//
// Builder 4 pushes a shell, within 5 cm of its open edge, the way it was grown from the skin. What is not a shell's
// open edge is pushed as it was: a band, a skirt, a panel (the last test pins five of them from builder 3).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { newRecipe, outfitBody, makeGarment, buildOutfit, OUTFIT_BUILDER_VERSION } from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedOutfitBody } from '../src/outfit/body.js';
import { shapedSkinning, makeSurface, nearest } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(parseGlb(spec())));
const mk = (r) => (typeof r === 'string' ? newRecipe(r) : newRecipe(r[0], { values: r[1] }));
const mm = (x) => +(x * 1000).toFixed(1);
const SHAPES = {
  spec: null, thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
  tall: { 'body.height': 1, 'body.legLength': 1 }, short: { 'body.height': -1, 'body.legLength': -1 },
};
const shapedBodies = new Map();
function shapedBody(name) {
  if (!SHAPES[name]) return null;
  if (shapedBodies.has(name)) return shapedBodies.get(name);
  const s = parseGlb(spec()), sk = shapedSkinning(s.json, s.bin, { body: setEdits(newEdits(), Object.entries(SHAPES[name])).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(s.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  const on = shapedOutfitBody(body(), { Kof: sk.Kof, joints });
  shapedBodies.set(name, on);
  return on;
}

// A part's longest open edge as a line of places, in order round it (vertices at one position are one place).
function openLine(part) {
  const P = part.position, at = new Map(), place = new Int32Array(part.count);
  for (let i = 0; i < part.count; i++) { const k = `${P[3 * i]},${P[3 * i + 1]},${P[3 * i + 2]}`; if (!at.has(k)) at.set(k, i); place[i] = at.get(k); }
  const uses = new Map(), I = part.index;
  for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = place[I[t + c]], b = place[I[t + (c + 1) % 3]];
    if (a === b) continue;
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  const nb = new Map();
  for (const [k, c] of uses) if (c === 1) { const [a, b] = k.split('_').map(Number); for (const [x, y] of [[a, b], [b, a]]) { if (!nb.has(x)) nb.set(x, []); nb.get(x).push(y); } }
  const seen = new Set();
  let longest = [];
  for (const start of nb.keys()) {
    if (seen.has(start)) continue;
    const line = [start];
    seen.add(start);
    for (let cur = start; ;) { const next = nb.get(cur).find((j) => !seen.has(j)); if (next === undefined) break; line.push(next); seen.add(next); cur = next; }
    if (line.length > longest.length) longest = line;
  }
  return longest;
}

// What the clearing did to a garment's open edge: `top` built over `under` on a body, against the same garment built
// alone there (the edge as it was cut).
const measured = new Map();
function measure(under, top, shape) {
  const key = JSON.stringify([under, top, shape]);
  if (measured.has(key)) return measured.get(key);
  const on = shapedBody(shape), all = buildOutfit(body(), [...under, top].map(mk), { on }), built = all.at(-1), alone = makeGarment(body(), mk(top), { on });
  const A = alone.parts[0].position, B = built.parts[0].position, line = openLine(alone.parts[0]);
  const x = (X, i) => X[3 * i], y = (X, i) => X[3 * i + 1], z = (X, i) => X[3 * i + 2];
  // how rough the line is: each place's distance from the middle of its two neighbours on it
  const rough = (X) => {
    let sum = 0, most = 0;
    for (let j = 0; j < line.length; j++) {
      const a = line[(j - 1 + line.length) % line.length], b = line[j], c = line[(j + 1) % line.length];
      const l = Math.hypot(x(X, b) - (x(X, a) + x(X, c)) / 2, y(X, b) - (y(X, a) + y(X, c)) / 2, z(X, b) - (z(X, a) + z(X, c)) / 2);
      sum += l * l; most = Math.max(most, l);
    }
    return { rms: Math.sqrt(sum / line.length), most };
  };
  const hemY = Math.min(...line.map((i) => y(A, i)));
  // the two fronts: the line's places on the front of the body, near its middle, above the hem's corners
  const fronts = line.filter((i) => z(A, i) > 0.05 && Math.abs(x(A, i)) < 0.04 && y(A, i) > hemY + 0.02);
  let crossed = 0, cut = 0, now = 0;
  for (const i of fronts) { const s = Math.sign(x(A, i)) || 1; if (x(B, i) * s < 0) crossed++; cut += x(A, i) * s; now += x(B, i) * s; }
  // the hem: the line's places within 2 cm of its lowest
  const hem = line.filter((i) => y(A, i) < hemY + 0.02);
  let down = 0, lowest = 0;
  for (const i of hem) { const d = y(B, i) - y(A, i); down += d; lowest = Math.min(lowest, d); }
  // inside the cloth under it: with cloth within 3 cm, and more than half a millimetre behind the nearest of it
  const S = all.slice(0, -1).flatMap((g) => g.parts).map((p) => makeSurface(p.position, p.index, { cell: 0.02 }));
  let inside = 0;
  for (const p of built.parts) for (let i = 0; i < p.count; i++) {
    const q = [p.position[3 * i], p.position[3 * i + 1], p.position[3 * i + 2]];
    let d = Infinity;
    for (const s of S) { const h = nearest(s, q, 0.03); if (h && h.d < d) d = h.d; }
    if (d < -0.0005) inside++;
  }
  const m = { cut: rough(A), now: rough(B), fronts: fronts.length, crossed, halfCut: cut / (fronts.length || 1), halfNow: now / (fronts.length || 1), hem: hem.length, down: down / (hem.length || 1), lowest, inside, moved: built.cleared.moved };
  measured.set(key, m);
  return m;
}

const SWEATSHIRT_SKIRT = ['hoodie', 'skirt'], LONG_SLEEVE_SKIRT = ['longsleeve', 'skirt'];

test('the builders\' version is 4', () => {
  // a change of shape is a change of this number (FITTING.md §5.8): an item is built again only by the version that made it
  assert.equal(OUTFIT_BUILDER_VERSION, 4);
});

test('an open front\'s two edges stay on their own sides, and no closer than they were cut', { skip: noSpec }, (t) => {
  // builder 3, places of the two fronts past the body's middle, on Spec, thin, heavy, tall, short:
  //   a jacket over a sweatshirt and a skirt: 15 of 72, 52 of 78, 9 of 66, 11 of 70, 32 of 76
  //   a robe over a sweatshirt and trousers: 46 of 56, 48 of 58, 43 of 56, 44 of 56, 47 of 58
  //   a jacket over a sweatshirt: 2 of 72, 50 of 78, 0, 0, 22 of 76 (the same with the sweatshirt's hood down: a
  //   hood is drawn over a jacket, which is not pushed out over it)
  // and each front's distance from the middle on average: 22.3 mm as cut and 4.3 after on Spec (the jacket), 12.9 and -8.6 (the robe)
  for (const [name, under, top] of [['a jacket over a sweatshirt and a skirt', SWEATSHIRT_SKIRT, 'jacket'], ['a robe over a sweatshirt and trousers', ['hoodie', 'pants'], 'robe'], ['a jacket over a sweatshirt', ['hoodie'], 'jacket'], ['a jacket over a sweatshirt with its hood down', [['hoodie', { hood: 'down' }]], 'jacket']]) {
    for (const shape of Object.keys(SHAPES)) {
      const m = measure(under, top, shape), at = `${name}, ${shape}`;
      assert.ok(m.fronts >= 50 && m.moved > 300, `${at}: ${m.fronts} places on the fronts, ${m.moved} vertices pushed`);
      assert.equal(m.crossed, 0, `${at}: ${m.crossed} of the fronts' ${m.fronts} places are past the middle`);
      assert.ok(m.halfNow > m.halfCut - 0.001, `${at}: a front is ${mm(m.halfNow)} mm from the middle, ${mm(m.halfCut)} as cut`);
      // nor do they fly apart: within 5 mm of where they were cut
      assert.ok(m.halfNow < m.halfCut + 0.005, `${at}: a front is ${mm(m.halfNow)} mm from the middle, ${mm(m.halfCut)} as cut`);
      if (shape === 'spec') t.diagnostic(`${at}: a front ${mm(m.halfCut)} mm from the middle as cut, ${mm(m.halfNow)} after`);
    }
  }
});

test('a hem goes out over what is under it, not down', { skip: noSpec }, (t) => {
  // builder 3, how far the hem's places went down, on average and at the most, on Spec, thin, heavy, tall, short:
  //   a jacket over a sweatshirt and a skirt: 47.7 (106.7), 42.4 (96), 54.6 (123.4), 47.9 (111.6), 47.3 (103.4) mm
  //   a jacket over a long-sleeved top and a skirt: 27.5 (71.9), 22.7 (58.1), 32.8 (90.2), 29.6 (78.4), 23.5 (65.7) mm
  for (const [name, under] of [['a jacket over a sweatshirt and a skirt', SWEATSHIRT_SKIRT], ['a jacket over a long-sleeved top and a skirt', LONG_SLEEVE_SKIRT]]) {
    for (const shape of Object.keys(SHAPES)) {
      const m = measure(under, 'jacket', shape), at = `${name}, ${shape}`;
      assert.ok(m.hem >= 40, `${at}: ${m.hem} places on the hem`);
      assert.ok(m.down > -0.015, `${at}: the hem went down by ${mm(-m.down)} mm on average`);
      assert.ok(m.lowest > -0.04, `${at}: a place of the hem went down by ${mm(-m.lowest)} mm`);
      if (shape === 'spec') t.diagnostic(`${at}: the hem went down by ${mm(-m.down)} mm on average, ${mm(-m.lowest)} at the most`);
    }
  }
});

test('the edge is still a line: no place of it centimetres out of line with its neighbours', { skip: noSpec }, (t) => {
  // each place's distance from the middle of its two neighbours on the edge, as cut 1.2 to 2 mm (rms) and at the most 5 mm.
  // builder 3, after the push (rms, and the most), on Spec, thin, heavy:
  //   a jacket over a sweatshirt and a skirt: 12.5 (83), 11.3 (72.8), 13.1 (81) mm
  //   a jacket over a long-sleeved top and a skirt: 7.8 (51.3), 6.6 (45.7), 8.7 (52.9) mm
  //   trousers over a sweatshirt (their waist): 6.8 (34.4), 9.2 (51), 5 (17.3) mm
  for (const [name, under, top] of [['a jacket over a sweatshirt and a skirt', SWEATSHIRT_SKIRT, 'jacket'], ['a jacket over a long-sleeved top and a skirt', LONG_SLEEVE_SKIRT, 'jacket'], ['trousers over a sweatshirt', ['hoodie'], 'pants']]) {
    for (const shape of ['spec', 'thin', 'heavy']) {
      const m = measure(under, top, shape), at = `${name}, ${shape}`;
      assert.ok(m.cut.rms < 0.0025 && m.cut.most < 0.006, `${at}: as cut ${mm(m.cut.rms)} mm rms, ${mm(m.cut.most)} at the most`);
      assert.ok(m.now.rms < 0.0035, `${at}: the edge is ${mm(m.now.rms)} mm rms out of line`);
      assert.ok(m.now.most < 0.015, `${at}: a place of the edge is ${mm(m.now.most)} mm out of line`);
      if (shape === 'spec') t.diagnostic(`${at}: ${mm(m.cut.rms)} mm rms as cut (${mm(m.cut.most)} at the most), ${mm(m.now.rms)} after (${mm(m.now.most)})`);
    }
  }
});

test('pushed the right way, less of it is left inside the cloth under it', { skip: noSpec }, (t) => {
  // vertices with cloth within 3 cm that are behind it, builder 3, on Spec, thin, heavy, tall, short:
  //   a jacket over a long-sleeved top and a skirt: 25, 28, 24, 24, 32 of 2006
  //   a jacket over a sweatshirt and a skirt: 36, 44, 42, 35, 37 of 2006
  for (const shape of Object.keys(SHAPES)) {
    const a = measure(LONG_SLEEVE_SKIRT, 'jacket', shape), b = measure(SWEATSHIRT_SKIRT, 'jacket', shape);
    assert.equal(a.inside, 0, `a jacket over a long-sleeved top and a skirt, ${shape}: ${a.inside} vertices inside`);
    assert.ok(b.inside <= 20, `a jacket over a sweatshirt and a skirt, ${shape}: ${b.inside} vertices inside`);
    t.diagnostic(`${shape}: ${a.inside} and ${b.inside} of 2006 inside`);
  }
});

// Every open side of a part's cloth, as pairs of places (vertices at one position are one place).
function openSides(part) {
  const P = part.position, at = new Map(), place = new Int32Array(part.count);
  for (let i = 0; i < part.count; i++) { const k = `${P[3 * i]},${P[3 * i + 1]},${P[3 * i + 2]}`; if (!at.has(k)) at.set(k, i); place[i] = at.get(k); }
  const uses = new Map(), I = part.index;
  for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = place[I[t + c]], b = place[I[t + (c + 1) % 3]];
    if (a === b) continue;
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(k, (uses.get(k) || 0) + 1);
  }
  return [...uses].filter(([, c]) => c === 1).map(([k]) => k.split('_').map(Number));
}

test('a robe\'s bodice stays down over the top of its skirt where both are pushed out', { skip: noSpec }, (t) => {
  // A robe's shell ends at the waist, its lower edge lying over the top ring of its skirt (22 mm below the ring on
  // average, made alone). Over a sweatshirt and trousers builder 3 pushed that edge down and in, and at the front it
  // came up off the skirt: above the ring at 5, 9 and 3 of the ring's 67 places (Spec, thin, heavy), by up to 15 mm,
  // and 37 to 38 mm below it on average. Builder 4: nowhere above it, and within 3 mm of where it is made alone.
  for (const shape of ['spec', 'thin', 'heavy']) {
    const on = shapedBody(shape), alone = makeGarment(body(), mk('robe'), { on }), built = buildOutfit(body(), ['hoodie', 'pants', 'robe'].map(mk), { on }).at(-1);
    const part = (g, name) => g.parts.find((p) => p.name === name), at = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    const skirt = part(alone, 'skirt'), shell = part(alone, 'shell'), top = Math.max(...openSides(skirt).flat().map((i) => skirt.position[3 * i + 1]));
    // the skirt's top ring, and the sides of the shell's open edge that lie along it (off the arms)
    const ring = [...new Set(openSides(skirt).flat())].filter((i) => skirt.position[3 * i + 1] > top - 0.03);
    const sides = openSides(shell).filter((ab) => ab.every((i) => Math.abs(shell.position[3 * i + 1] - top) < 0.06 && Math.abs(shell.position[3 * i]) < 0.25));
    assert.ok(ring.length > 60 && sides.length > 60, `${shape}: ${ring.length} places on the ring, ${sides.length} sides along it`);
    const seam = (g) => {
      const S = part(g, 'shell').position, K = part(g, 'skirt').position;
      let above = 0, sum = 0;
      for (const i of ring) {
        const p = at(K, i);
        let best = Infinity, dy = 0;
        for (const [a, b] of sides) {
          const A = at(S, a), B = at(S, b), ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
          const u = l ? Math.max(0, Math.min(1, ((p[0] - A[0]) * ab[0] + (p[1] - A[1]) * ab[1] + (p[2] - A[2]) * ab[2]) / l)) : 0;
          const q = [A[0] + ab[0] * u, A[1] + ab[1] * u, A[2] + ab[2] * u], d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          if (d < best) { best = d; dy = q[1] - p[1]; }
        }
        if (dy > 0.001) above++;
        sum += dy;
      }
      return { above, mean: sum / ring.length };
    };
    const a = seam(alone), b = seam(built);
    assert.equal(a.above, 0, `${shape}, alone: the shell's edge is above the skirt's top at ${a.above} places`);
    assert.equal(b.above, 0, `${shape}: the shell's edge is above the skirt's top at ${b.above} of ${ring.length} places`);
    assert.ok(Math.abs(b.mean - a.mean) < 0.005, `${shape}: the shell's edge is ${mm(-b.mean)} mm below the skirt's top on average, ${mm(-a.mean)} alone`);
    t.diagnostic(`${shape}: the bodice's edge ${mm(-a.mean)} mm below the skirt's top alone, ${mm(-b.mean)} over a sweatshirt and trousers`);
  }
});

// the positions of five parts that are not a shell's open edge, as builder 3 pushed them (sha256, its first 16 digits)
const PINS = { belt: '983729656dde53a6', wristbands: '7c67f9699c3b2bf7', skirt: '2ae1f33e20b301fb', panel: '483bf001418dbe2f', robeSkirt: 'e29e595e6a81e969' };

test('what is not a shell\'s open edge is pushed as it was: a band, a skirt, a panel (pinned from builder 3)', { skip: noSpec }, () => {
  const hash = (a) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16);
  for (const [ids, name, moved, pin] of [
    [['shirt', ['skirt', { pleatShape: 'soft', waistband: 0 }], 'belt'], 'shell', 175, PINS.belt],
    [['longsleeve', 'wristbands'], 'shell', 137, PINS.wristbands],
    [['tshirt', ['skirt', { pleatShape: 'soft', waistband: 0 }]], 'skirt', 340, PINS.skirt],
    [['dress', 'apron'], 'panel', 68, PINS.panel],
    [[['dress', { flare: 1 }], 'robe'], 'skirt', 52, PINS.robeSkirt],
  ]) {
    const g = buildOutfit(body(), ids.map(mk)).at(-1), p = g.parts.find((q) => q.name === name);
    assert.equal(g.cleared.moved, moved, `${JSON.stringify(ids)}: ${g.cleared.moved} vertices pushed`);
    assert.equal(hash(p.position), pin, `${JSON.stringify(ids)}: the ${name}`);
  }
});
