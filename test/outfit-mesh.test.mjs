// What lies over a garment that keeps no recipe, built over that garment's mesh (VRMX-W W53; FITTING.md
// §5.8 rule 7): the default; `overMesh: false` leaves it as it was made. The garment under is one of the builder's own with
// its recipe taken out, so what should come of it is known. Looked at from outside (fit/outside.js), which knows nothing of how
// either was built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitItems, recipeOfItem, OUTFIT_EXTENSION, OUTFIT_BUILDER_VERSION } from '../src/outfit/index.js';
import { clearMesh, hangsAsSkirt } from '../src/outfit/clearmesh.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, drawAvatar, wornPieces, mergeWorn } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { readItem, writeItem } from '../src/vrmxw.js';
import { makeSurface, seenFromOutside, waysOut, wornPlan, fitWorn, wornApart, specContextFor, specModelFor } from '../src/fit/index.js';
import { rayTriangle } from '../src/fit/geom.js';
import { worldMatrix, parents, multiply } from '../src/math.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const THIN = { 'body.slender': 1, 'body.waistSize': -1 }, TALL = { 'body.height': 1, 'body.legLength': 1 };
let SPEC; const spec = () => (SPEC ??= specVrm());
const rec = (r) => (typeof r === 'string' ? newRecipe(r) : newRecipe(r[0], { values: r[1] }));
const outfit = async (ids) => (await outfitItems(spec(), ids.map(rec), { meta: META })).map((m) => m.bytes);
const one = async (id) => (await outfit([id]))[0];
const isRecipe = (k) => k.startsWith(`extensions/${OUTFIT_EXTENSION}/`);
async function bare(bytes) {
  const item = await readItem(bytes);
  delete item.manifest.extensions[OUTFIT_EXTENSION];
  if (!Object.keys(item.manifest.extensions).length) delete item.manifest.extensions;
  for (const k of [...item.entries.keys()]) if (isRecipe(k)) item.entries.delete(k);
  return writeItem(item);
}
async function wearing(items, edits = null) {
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const x of items) { const { id } = await addItem(b, x); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { b, ids };
}
const draw = (b, overMesh = true, fitCache) => drawAvatar(b, { spec: spec(), hideSkin: false, overMesh, fitCache });
const names = async (bytes) => parseGlb((await readItem(bytes)).entries.get('model.glb')).json.meshes.map((m) => (m.name || '').replace(/\s+/g, '_'));
const report = (r, id) => r.fit.items.find((x) => x.id === id);

// the drawn figure at rest: each garment's surface by its item's mesh names, and the skin
async function surfaces(bytes, items) {
  const { json, bin } = parseGlb(bytes), par = parents(json.nodes), W = json.nodes.map((_, i) => worldMatrix(json.nodes, i, par));
  const lists = await Promise.all(items.map(names)), sets = [...items, null].map(() => ({ pos: [], tris: [] }));
  json.nodes.forEach((node) => {
    if (node.mesh == null || node.skin == null) return;
    const name = (json.meshes[node.mesh].name || '').replace(/\s+/g, '_'), at = lists.findIndex((l) => l.some((k) => name.startsWith(k))), S = sets[at < 0 ? items.length : at];
    for (const p of json.meshes[node.mesh].primitives) {
      const s = readAccessor(json, bin, p.attributes.POSITION), jn = readAccessor(json, bin, p.attributes.JOINTS_0), wt = readAccessor(json, bin, p.attributes.WEIGHTS_0), a = json.accessors[p.attributes.WEIGHTS_0], full = a.normalized ? (a.componentType === 5121 ? 255 : 65535) : 1;
      const skin = json.skins[node.skin], ibm = readAccessor(json, bin, skin.inverseBindMatrices), K = skin.joints.map((j, k) => multiply(W[j], Array.from(ibm.subarray(k * 16, k * 16 + 16)))), from = S.pos.length / 3;
      for (let i = 0; i < s.length / 3; i++) { const q = [0, 0, 0]; for (let c = 0; c < 4; c++) { const w = wt[i * 4 + c] / full, k = K[jn[i * 4 + c]]; if (w) for (let r = 0; r < 3; r++) q[r] += w * (k[r] * s[i * 3] + k[4 + r] * s[i * 3 + 1] + k[8 + r] * s[i * 3 + 2] + k[12 + r]); } S.pos.push(...q); }
      for (const i of readAccessor(json, bin, p.indices)) S.tris.push(i + from);
    }
  });
  const made = sets.map((s) => makeSurface(Float32Array.from(s.pos), Int32Array.from(s.tris), { cell: 0.02 }));
  return { cloth: made.slice(0, -1), skin: made.at(-1) };
}
const through = (S, under, over) => seenFromOutside(S.skin, S.cloth[under], S.cloth[over], { points: 2000 }).share;

// a tube round the y axis
function tube(r, { y0 = 0, y1 = 0.5, flip = false, bulge = 0 } = {}) {
  const N = 48, H = 20, pos = [], normal = [], index = [];
  for (let h = 0; h <= H; h++) for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI, R = r + (Math.cos(a) > 0.8 && h > 7 && h < 13 ? bulge : 0); pos.push(Math.sin(a) * R, y0 + ((y1 - y0) * h) / H, Math.cos(a) * R); const s = flip ? -1 : 1; normal.push(Math.sin(a) * s, 0, Math.cos(a) * s); }
  for (let h = 0; h < H; h++) for (let k = 0; k < N; k++) { const a = h * N + k, b = h * N + ((k + 1) % N), c = a + N, d = b + N, q = [a, b, d, a, d, c]; if (flip) q.reverse(); index.push(...q); }
  return { count: pos.length / 3, position: Float32Array.from(pos), normal: Float32Array.from(normal), index: Uint32Array.from(index) };
}
const surf = (p) => makeSurface(p.position, Int32Array.from(p.index), { cell: 0.03 });

test('two layers seen from outside: covered, showing through in a patch, the wrong way round', () => {
  const skin = surf(tube(0.1)), see = (u, o) => seenFromOutside(skin, surf(u), surf(o));
  const right = see(tube(0.12), tube(0.14)), wrong = see(tube(0.14), tube(0.12)), patch = see(tube(0.12, { bulge: 0.04 }), tube(0.14));
  assert.ok(right.rays > 5000 && right.share === 0, `covered: ${right.share} of ${right.rays}`);
  assert.ok(wrong.share > 0.95 && Math.abs(wrong.depth - 0.02) < 0.005, `the wrong way round: ${wrong.share}, ${wrong.depth}`);
  assert.ok(patch.share > 0.02 && patch.share < 0.2, `a patch: ${patch.share}`);
  // whichever way either cloth is wound
  assert.ok(Math.abs(see(tube(0.14, { flip: true }), tube(0.12, { flip: true })).share - wrong.share) < 0.02);
  // cloth with nothing over it is not counted
  assert.equal(see(tube(0.12, { y0: 0, y1: 0.2 }), tube(0.14, { y0: 0.3, y1: 0.5 })).through, 0);
});

test('seen from outside in a pose: a hand beside a wide skirt does not turn its way out round (waysOut)', () => {
  const join = (...ps) => { const pos = [], tris = []; for (const p of ps) { const o = pos.length / 3; pos.push(...p.position); for (const i of p.index) tris.push(i + o); } return makeSurface(Float32Array.from(pos), Int32Array.from(tris), { cell: 0.03 }); };
  const hand = tube(0.03, { y0: 0.15, y1: 0.35 }); for (let i = 0; i < hand.position.length; i += 3) hand.position[i] += 0.36;
  const under = surf(tube(0.28)), over = surf(tube(0.3)), rest = surf(tube(0.1)), posed = join(tube(0.1), hand);
  assert.ok(seenFromOutside(posed, under, over).share > 0.01, 'by the nearest skin alone, the cloth beside the hand is read inside out');
  const ways = waysOut(rest, under);
  assert.equal(seenFromOutside(posed, under, over, { ways }).share, 0);
  assert.ok(seenFromOutside(posed, over, under, { ways: waysOut(rest, over) }).share > 0.95, 'and the wrong way round is still seen');
});

test('the push over a mesh: out from the body, the same for a mesh wound the other way, nothing where nothing is under it', () => {
  const pos = tube(0.1).position, body = { count: pos.length / 3, pos, joints: { hips: [0, 0.1, 0], leftUpperArm: [0.3, 0.45, 0], leftLowerArm: [0.5, 0.45, 0], leftHand: [0.7, 0.45, 0], rightUpperArm: [-0.3, 0.45, 0], rightLowerArm: [-0.5, 0.45, 0], rightHand: [-0.7, 0.45, 0] } };
  const run = (under) => { const p = tube(0.12); const r = clearMesh(body, [p], [{ parts: [under], cloth: 0.5 }], 0.3); return { p, r }; };
  const a = run(tube(0.12, { bulge: 0.03 })), b = run(tube(0.12, { bulge: 0.03, flip: true })), none = run(tube(0.105));
  assert.equal(seenFromOutside(surf(tube(0.1)), surf(tube(0.12, { bulge: 0.03 })), surf(a.p)).through, 0);
  assert.ok(a.r.most > 0.03 && a.r.most < 0.05, `${a.r.most}`);
  let off = 0; a.p.position.forEach((v, i) => { off = Math.max(off, Math.abs(v - b.p.position[i])); });
  assert.ok(off < 2e-4, `${off}`); // (a ray through an edge may take either triangle)
  assert.equal(none.r.moved, 0);
  // a belt goes taut round a bulge: where it leaves the cloth beside it, it stands off it (it does not follow it in)
  const belt = tube(0.12, { y0: 0.22, y1: 0.28 }), bump = tube(0.12, { bulge: 0.03 });
  clearMesh(body, [belt], [{ parts: [bump], cloth: 0.5 }], 0.3, { belt: true });
  const at = (deg) => { const i = Math.round((deg / 360) * 48); return Math.hypot(belt.position[i * 3], belt.position[i * 3 + 2]); };
  assert.ok(at(0) > 0.15 && at(45) > 0.13 && at(180) < 0.13, `${at(0)} ${at(45)} ${at(180)}`);
});

test('the plan: built over the mesh, held as made when asked not to; a tail and a top over trousers are held', () => {
  const item = (id, r, slot, kind = 'worn') => ({ id, manifest: { slot, kind, fit: { method: 'spec-fit' } }, fitting: null, recipe: r && { format: 'vrmx-outfit-recipe', builder: OUTFIT_BUILDER_VERSION, recipe: rec(r), build: {} } });
  const top = item('top', null, 'tops'), pants = item('pants', null, 'bottoms');
  const row = (items, id, o) => wornPlan(items, o).byId.get(id);
  const jacket = item('jacket', 'jacket', 'outer'), skirt = item('skirt', 'skirt', 'bottoms'), tail = item('tail', 'cattail', 'accessory', 'pin'), over = item('over', ['cardigan', { overTop: 'yes' }], 'tops');
  const no = row([top, jacket], 'jacket', { overMesh: false }); assert.deepEqual([no.lies, no.apart, no.meshes], [false, false, []]);
  for (const r of [jacket, skirt, over]) { const w = row([top, r], r.id); assert.deepEqual([w.meshes, w.apart, !!w.held], [['top'], true, false], r.id); }
  assert.deepEqual(row([top, pants, jacket], 'jacket').meshes, ['top', 'pants']);
  assert.deepEqual(row([jacket, tail], 'tail').meshes, [], 'nothing without a recipe under it');
  assert.equal(row([top, tail], 'tail').lies, false);
  assert.deepEqual([row([pants, top, over], 'over').lies, row([pants, top, over], 'over').meshes], [false, []]);
  // a recipe that does not build its model counts as none
  const shirt = item('shirt', 'shirt', 'tops');
  assert.deepEqual(row([shirt, jacket], 'jacket').meshes, []);
  assert.deepEqual(row([shirt, jacket], 'jacket', { refused: new Set(['shirt']) }).meshes, ['shirt']);
  // but among footwear, socks and leg garments its recipe still says the order (§5.8 rule 9)
  const legs = item('legs', 'pants', 'bottoms'), boots = item('boots', 'boots', 'shoes'), no9 = { refused: new Set(['legs']) };
  assert.deepEqual(row([legs, boots, jacket], 'legs', no9).over, row([legs, boots, jacket], 'legs').over);
  assert.ok(row([legs, boots, jacket], 'legs', no9).over.length + row([legs, boots, jacket], 'boots', no9).over.length > 0);
  assert.deepEqual([row([legs, jacket], 'jacket', no9).over, row([legs, jacket], 'jacket', no9).meshes], [[], ['legs']]);
});

for (const [over, under] of [['jacket', 'shirt'], ['skirt', 'shirt'], ['belt', 'shirt'], ['robe', 'dress'], ['apron', 'dress'], [['cardigan', { overTop: 'yes' }], 'shirt']]) {
  const name = typeof over === 'string' ? over : over[0];
  test(`${name} over a ${under} that keeps no recipe: outside it, with its own triangles, on three bodies`, { skip: noSpec }, async () => {
    const items = [await bare(await one(under)), await one(over)];
    for (const [label, e] of [['spec', null], ['thin', THIN], ['tall', TALL]]) {
      const { b, ids } = await wearing(items, e), off = await draw(b, false), on = await draw(b);
      const [A, B] = [await surfaces(off.bytes, items), await surfaces(on.bytes, items)], was = through(A, 0, 1), is = through(B, 0, 1), q = report(on, ids[1]);
      assert.equal(report(off, ids[1]).over, undefined, 'without the option, nothing is built over the mesh');
      assert.deepEqual([on.methods[ids[1]], q.asMade, q.over], ['recipe', undefined, [ids[0]]], label);
      assert.ok(is <= 0.01 && is <= was + 0.002, `${label}: ${(is * 100).toFixed(2)} % shows through, ${(was * 100).toFixed(2)} % before`);
      assert.deepEqual(B.cloth[1].tris, A.cloth[1].tris, `${label}: its own triangles`);
      assert.deepEqual(B.cloth[0].verts, A.cloth[0].verts, `${label}: the garment under is where it was`);
    }
  });
}

test('a robe and an apron keep their room off a skirt known only by its mesh, and off nothing else', { skip: noSpec }, async () => {
  const least = (S, top = 0.75) => { // the room from the dress's skirt out to what is over it, all but the tightest twentieth
    const V = S.cloth[0].verts, d = [];
    for (let i = 0; i < V.length; i += 3) { if (V[i + 1] > top) continue; const l = Math.hypot(V[i], V[i + 2]), o = [V[i] / l, 0, V[i + 2] / l], h = rayTriangle(S.cloth[1], [V[i] - o[0] * 0.02, V[i + 1], V[i + 2] - o[2] * 0.02], o, 0.2); if (h) d.push(h.t - 0.02); }
    d.sort((a, b) => a - b); assert.ok(d.length > 20, `${d.length}`); return d[Math.floor(d.length * 0.05)];
  };
  const [dress, robe, apron] = [await one('dress'), await one('robe'), await one('apron')], sheer = await bare(dress);
  for (const [label, e] of [['spec', null], ['thin', THIN], ['tall', TALL]]) {
    const over = async (items) => surfaces((await draw((await wearing(items, e)).b)).bytes, items);
    const known = least(await over([dress, robe])), mesh = least(await over([sheer, robe])), panel = least(await over([sheer, apron]), 0.85); // (it ends higher up)
    assert.ok(mesh > 0.02 && mesh > known - 0.006, `${label}: the robe ${(mesh * 1000).toFixed(1)} mm off, ${(known * 1000).toFixed(1)} over the dress's recipe`);
    assert.ok(panel > 0.01, `${label}: the apron ${(panel * 1000).toFixed(1)} mm off`);
  }
  // trousers do not hang as a skirt does: a robe over them is not swept wider
  const body = { joints: { leftUpperLeg: [0.07, 0.4, 0], leftLowerLeg: [0.07, 0.1, 0] } }, leg = (x) => { const p = tube(0.05); for (let i = 0; i < p.position.length; i += 3) p.position[i] += x; return p; };
  assert.equal(hangsAsSkirt(body, { parts: [tube(0.12)] }), true);
  assert.equal(hangsAsSkirt(body, { parts: [leg(0.07), leg(-0.07)] }), false);
});

test('a robe made to swing is still over a dress that does not, whichever way that is known, and swings over anything else', { skip: noSpec }, async () => {
  // how many of the robe's vertices hang from its own bones
  const hung = async (items) => {
    const { b, ids } = await wearing(items), r = await draw(b), { json, bin } = parseGlb(r.bytes), of = await names(items.at(-1)); let n = 0;
    assert.equal(r.methods[ids.at(-1)], 'recipe');
    for (const nd of json.nodes) if (nd.mesh != null && nd.skin != null && of.some((k) => (json.meshes[nd.mesh].name || '').replace(/\s+/g, '_').startsWith(k))) for (const p of json.meshes[nd.mesh].primitives) {
      const J = readAccessor(json, bin, p.attributes.JOINTS_0), W = readAccessor(json, bin, p.attributes.WEIGHTS_0);
      for (let i = 0; i < J.length; i++) if (W[i] > 0 && /swing/.test(json.nodes[json.skins[nd.skin].joints[J[i]]].name)) n++;
    }
    return { n, said: report(r, ids.at(-1))?.swings };
  };
  const robe = await one(['robe', { swing: 0.6 }]), dress = await one('dress'), moving = await one(['skirt', { swing: 1 }]);
  assert.ok((await hung([robe])).n > 1000, 'alone, it swings');
  for (const [label, under] of [['with its recipe', dress], ['by its mesh', await bare(dress)]]) assert.deepEqual(await hung([under, robe]), { n: 0, said: undefined }, `over a still dress known ${label}`);
  for (const [label, under] of [['a shirt', await one('shirt')], ['a shirt by its mesh', await bare(await one('shirt'))], ['trousers by their mesh', await bare(await one('pants'))], ['a skirt that swings', moving], ['one by its mesh', await bare(moving)]]) assert.ok((await hung([under, robe])).n > 1000, `over ${label}`);
});

test('a recipe that does not build its model is not believed: the mesh is built over (W53a)', { skip: noSpec }, async () => {
  const shirt = await readItem(await one('shirt')), k = [...shirt.entries.keys()].find((x) => isRecipe(x) && x.endsWith('.json'));
  const doc = JSON.parse(new TextDecoder().decode(shirt.entries.get(k)));
  doc.recipe.values.thickness = (doc.recipe.values.thickness ?? 0.3) + 0.4;
  shirt.entries.set(k, new TextEncoder().encode(JSON.stringify(doc)));
  const wrong = await writeItem(shirt), jacket = await one('jacket');
  assert.ok(await recipeOfItem(await readItem(wrong)), 'it still has a recipe to read');
  const { b, ids } = await wearing([wrong, jacket], THIN), r = await draw(b), c = await wearing([await bare(wrong), jacket], THIN), s = await draw(c.b);
  assert.deepEqual(report(r, ids[1]).over, [ids[0]]);
  const [A, B] = [await surfaces(r.bytes, [wrong, jacket]), await surfaces(s.bytes, [wrong, jacket])];
  assert.deepEqual(A.cloth[1].verts, B.cloth[1].verts, 'the jacket is the one over the same mesh with no recipe');
});

test('an apron worn with the dress it was made over, now without its recipe, is no worse than as it was made (W40)', { skip: noSpec }, async () => {
  const [dress, apron] = await outfit(['dress', 'apron']), items = [await bare(dress), apron];
  for (const [label, e] of [['spec', null], ['thin', THIN], ['tall', TALL]]) {
    const { b } = await wearing(items, e), A = await surfaces((await draw(b, false)).bytes, items), B = await surfaces((await draw(b)).bytes, items);
    let most = 0; for (let i = 0; i < A.cloth[1].verts.length; i += 3) most = Math.max(most, Math.hypot(...[0, 1, 2].map((c) => A.cloth[1].verts[i + c] - B.cloth[1].verts[i + c])));
    assert.ok(through(B, 0, 1) <= through(A, 0, 1) + 0.002, `${label}: ${through(B, 0, 1)} after ${through(A, 0, 1)}`);
    assert.ok(most < 0.02, `${label}: moved ${(most * 1000).toFixed(1)} mm from where it was made`);
  }
});

test('over a mesh and over a garment that keeps its recipe at once, and over two meshes', { skip: noSpec }, async () => {
  const shirt = await one('shirt'), skirt = await one('skirt'), jacket = await one('jacket');
  for (const items of [[await bare(shirt), skirt, jacket], [await bare(shirt), await bare(skirt), jacket]]) {
    const { b, ids } = await wearing(items, TALL), r = await draw(b), S = await surfaces(r.bytes, items);
    assert.deepEqual([...report(r, ids[2]).over].sort(), [ids[0], ids[1]].sort());
    for (const under of [0, 1]) assert.ok(through(S, under, 2) <= 0.015, `garment ${under}: ${through(S, under, 2)}`);
  }
});

test('a cache kept between draws gives what a fresh one does, when the garment under changes and when the body does', { skip: noSpec }, async () => {
  const jacket = await one('jacket'), a = await bare(await one('shirt')), c = await bare(await one(['shirt', { thickness: 0.8 }])), cache = new Map();
  for (const [under, e] of [[a, THIN], [c, THIN], [a, TALL], [a, THIN]]) {
    const { b } = await wearing([under, jacket], e);
    assert.deepEqual(Buffer.compare(Buffer.from((await draw(b, true, cache)).bytes), Buffer.from((await draw(b)).bytes)), 0);
  }
});

test('the live view (fitWorn, `moved`) draws what the bake draws, on a body left as Spec\'s', { skip: noSpec }, async () => {
  const [shirt, jacket] = [await one('shirt'), await one('jacket')], item = await readItem(shirt), k = [...item.entries.keys()].find((x) => isRecipe(x) && x.endsWith('.json'));
  const doc = JSON.parse(new TextDecoder().decode(item.entries.get(k))); doc.recipe.values.thickness = (doc.recipe.values.thickness ?? 0.3) + 0.4;
  item.entries.set(k, new TextEncoder().encode(JSON.stringify(doc)));
  for (const [label, under] of [['no recipe', await bare(shirt)], ['a recipe that does not build it', await writeItem(item)]]) {
    const { b, ids } = await wearing([under, jacket]), w = await wornPieces(b, { spec: spec() }), m = parseGlb(mergeWorn(spec(), w));
    const items = await Promise.all(w.items.map(async (x) => ({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) })));
    assert.deepEqual(wornApart(items), [ids[1]], label);
    const fit = (o) => fitWorn(m.json, m.bin, items, {}, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map(), ...o });
    const live = fit({ moved: true }), bake = fit({});
    assert.deepEqual([...new Set([...live.accessors.values()].map((e) => e.item))], [ids[1]], label);
    assert.deepEqual(live.items.find((x) => x.id === ids[1]).recipe.over, [ids[0]], label);
    for (const [acc, e] of live.accessors) assert.deepEqual(e.pos, bake.accessors.get(acc).pos, label);
  }
});
