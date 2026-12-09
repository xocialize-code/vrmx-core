// What lies over other clothes is built over what the character wears (vrmx-studio Docs/plans/CLOTHING-NEXT.md, "Built
// over what is worn"; FITTING.md §5.8 rule 7): an accessory (a tie, a bow, a belt, an apron) and a tail, made in one
// outfit and worn with another's clothes, are built again over those, on Spec's body too. Worn with what they were made
// with, nothing changes. A pinned mesh takes its bone's size in avatar.vrm, as the live view shows it.
// The shape tests need spec.vrm (found as for the other tests) and skip without it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, makeGarment, buildOutfit, buildKey, buildKeys, madeKey, wornOver, underOf, recipeDocument, itemTypeOf, outfitItems, recipeOfItem, OUTFIT_BUILDER_VERSION } from '../src/outfit/index.js';
import { parseGlb, readAccessor } from '../src/index.js';
import { addItem, putOn, takeOff, setFitting, wornPieces, mergeWorn, drawAvatar } from '../src/closet/index.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { readItem } from '../src/vrmxw.js';
import { fitWorn, wornPlan, wornApart, shapedSkinning, pinMove, specContextFor, specModelFor, makeSurface } from '../src/fit/index.js';
import { nearest, rayHit } from '../src/fit/geom.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { worldMatrix, parents, multiply } from '../src/math.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const SHAPES = {
  thin: { 'body.slender': 1, 'body.waistSize': -1 }, heavy: { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 },
  tall: { 'body.height': 1, 'body.legLength': 1 }, short: { 'body.height': -1, 'body.legLength': -1 },
};
let SPEC, BODY;
const spec = () => (SPEC ??= specVrm());
const body = () => (BODY ??= outfitBody(spec()));
const mm = (x) => +(x * 1000).toFixed(1);
const rec = (r) => (typeof r === 'string' ? newRecipe(r) : newRecipe(r[0], { values: r[1] }));

// the items of one outfit, made together
const outfit = async (ids) => (await outfitItems(spec(), ids.map(rec), { meta: META })).map((m) => m.bytes);
// a character wearing these items in this order, on this body
async function wearing(items, edits = null) {
  const b = createBundle({ avatar: spec() }), ids = [];
  for (const bytes of items) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { b, ids };
}
const draw = (b) => drawAvatar(b, { spec: spec() });

// every mesh of a model at rest, in the world: [{ name, skinned, pos, tris, n }], one per primitive
function worldMeshes(bytes) {
  const { json, bin } = parseGlb(bytes), par = parents(json.nodes), out = [];
  const W = json.nodes.map((_, i) => worldMatrix(json.nodes, i, par));
  json.nodes.forEach((node, ni) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives) {
      const src = readAccessor(json, bin, p.attributes.POSITION), n = src.length / 3, pos = new Float32Array(n * 3);
      const put = (i, k, w) => { const x = src[3 * i], y = src[3 * i + 1], z = src[3 * i + 2]; pos[3 * i] += w * (k[0] * x + k[4] * y + k[8] * z + k[12]); pos[3 * i + 1] += w * (k[1] * x + k[5] * y + k[9] * z + k[13]); pos[3 * i + 2] += w * (k[2] * x + k[6] * y + k[10] * z + k[14]); };
      if (node.skin != null && p.attributes.JOINTS_0 != null) {
        const skin = json.skins[node.skin], ibm = readAccessor(json, bin, skin.inverseBindMatrices), jn = readAccessor(json, bin, p.attributes.JOINTS_0), wt = readAccessor(json, bin, p.attributes.WEIGHTS_0);
        const wa = json.accessors[p.attributes.WEIGHTS_0], norm = wa.normalized ? (wa.componentType === 5121 ? 255 : 65535) : 1;
        const K = skin.joints.map((j, k) => multiply(W[j], Array.from(ibm.subarray(k * 16, k * 16 + 16))));
        for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = wt[4 * i + c] / norm; if (w) put(i, K[jn[4 * i + c]], w); }
      } else for (let i = 0; i < n; i++) put(i, W[ni], 1);
      out.push({ name: (json.meshes[node.mesh].name || '').replace(/\s+/g, '_'), skinned: node.skin != null, pos, tris: p.indices != null ? Array.from(readAccessor(json, bin, p.indices)) : Array.from({ length: n }, (_, i) => i), n });
    }
  });
  return out;
}
const named = (meshes, name) => meshes.filter((m) => m.name.startsWith(name));
const surfaces = (meshes, names) => names.flatMap((n) => named(meshes, n)).map((m) => makeSurface(m.pos, m.tris, { cell: 0.02 }));
// how many of these meshes' vertices (past the first `from` of each) are behind the cloth: inside it by its own normals
function behind(meshes, S, from = 0) {
  let n = 0, of = 0;
  for (const m of meshes) for (let i = Math.floor(m.n * from); i < m.n; i++) {
    of++;
    let d = Infinity;
    for (const s of S) { const h = nearest(s, [m.pos[3 * i], m.pos[3 * i + 1], m.pos[3 * i + 2]], 0.25); if (h && h.d < d) d = h.d; }
    if (d < -0.0005) n++;
  }
  return { n, of };
}
// how many have cloth in front of them, seen from the front (what is laid on the chest lies above a neckline too,
// where the nearest cloth is behind the neck)
function covered(meshes, S) {
  let n = 0, of = 0;
  for (const m of meshes) for (let i = 0; i < m.n; i++) {
    of++;
    let z = -Infinity;
    for (const s of S) { const t = rayHit(s, [m.pos[3 * i], m.pos[3 * i + 1], 1], [0, 0, -1], 2); if (t !== Infinity) z = Math.max(z, 1 - t); }
    if (z !== -Infinity && m.pos[3 * i + 2] - z < -0.0005) n++;
  }
  return { n, of };
}
const same = (a, b, tol = 0) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);

test('a build has a key: its recipe, the flare under it and what it is built over, in no order', () => {
  const rs = ['skirt', 'longsleeve', 'necktie', 'belt', 'cattail'].map(rec);
  const keys = buildKeys(rs), other = buildKeys([rs[1], rs[0], rs[2], rs[3], rs[4]]);
  // the same whatever order the outfit lists the garments under it in; another once one of them changes
  assert.deepEqual([other[2], other[3], other[4]], [keys[2], keys[3], keys[4]]);
  const wider = buildKeys([newRecipe('skirt', { values: { flare: 1 } }), ...rs.slice(1)]);
  assert.notEqual(wider[4], keys[4]);
  assert.equal(wider[1], keys[1], 'a top is over no skirt');
  assert.equal(keys[2], buildKey(rs[2], 0, [keys[0], keys[1]]));
  // an item's recipe document names the same build (what rebuildFromDocument makes)
  const over = wornOver(rs), unders = underOf(rs);
  rs.forEach((r, i) => assert.equal(madeKey(recipeDocument(r, { under: unders[i], over: over[i].map((j) => rs[j]) })), keys[i], r.preset));
  assert.equal(madeKey(recipeDocument(rs[4])), buildKey(rs[4], 0, []));
});

// worn items without their models: the manifest's fit keys and the recipe document
const wornItem = (id, r, over = [], fitting = null) => {
  const t = itemTypeOf(r.family, r.style);
  return { id, manifest: { slot: t.slot, kind: t.kind, ...(t.bone ? { attach: { bone: t.bone } } : {}), fit: t.fit }, fitting, recipe: recipeDocument(r, { under: underOf([...over, r]).at(-1), over }) };
};
// the items of one outfit, as outfitItems writes them: each with what it lies over in that outfit
const wornOutfit = (pairs) => {
  const rs = pairs.map(([, r]) => r), over = wornOver(rs);
  return pairs.map(([id, r], i) => wornItem(id, r, over[i].map((j) => rs[j])));
};

test('the plan: what lies over what is worn, and where that is not what it was made over', () => {
  const [top, skirt, tie, belt, tail, hat, glasses] = ['longsleeve', 'skirt', 'necktie', 'belt', 'cattail', 'beanie', 'glasses'].map(rec);
  // a whole outfit, worn as it was made: nothing apart, in the order made or another
  const whole = wornOutfit([['top', top], ['skirt', skirt], ['tie', tie], ['belt', belt], ['tail', tail], ['hat', hat], ['glasses', glasses]]);
  assert.deepEqual(wornApart(whole), []);
  assert.deepEqual(wornApart([whole[1], whole[0], ...whole.slice(2)]), [], 'the skirt put on before the top');
  const plan = wornPlan(whole);
  assert.deepEqual(plan.rows.map((r) => r.lies), [false, false, true, true, true, false, false]);
  assert.deepEqual(plan.byId.get('tail').over.map((j) => plan.rows[j].id), ['top', 'skirt', 'tie', 'belt']);
  assert.deepEqual(plan.byId.get('tie').over.map((j) => plan.rows[j].id), ['top', 'skirt']);
  // a tail made alone, a tie made over a shirt: apart with these clothes; and each alone again once they are off
  const alone = wornItem('tail', tail), shirtTie = wornItem('tie', tie, [rec('shirt')]);
  assert.deepEqual(wornApart([whole[0], whole[1], alone]), ['tail']);
  assert.deepEqual(wornApart([alone, whole[0], whole[1]]), ['tail'], 'the tail put on first');
  assert.deepEqual(wornApart([alone]), []);
  assert.deepEqual(wornApart([whole[0], shirtTie]), ['tie']);
  assert.deepEqual(wornApart([shirtTie]), ['tie'], 'made over a shirt, worn on the skin');
  // taking one garment of the outfit off moves what lay over it, and nothing else
  assert.deepEqual(wornApart([whole[0], whole[2], whole[3], whole[4]]), ['tie', 'belt', 'tail']);
  assert.deepEqual(wornApart([whole[0], whole[1], whole[2], whole[3], whole[4]]), []);
  // one of a layer over the other by the order worn: the belt put on before the tie is under it now
  assert.deepEqual(wornApart([whole[0], whole[1], whole[3], whole[2], whole[4]]).sort(), ['belt', 'tail', 'tie']);
  // an apron takes the flare of the widest skirt worn under it
  const apron = wornItem('apron', rec('apron')), wide = wornItem('dress', newRecipe('dress', { values: { flare: 1 } }));
  const p = wornPlan([wide, apron]);
  assert.deepEqual([p.byId.get('apron').apart, p.byId.get('apron').under], [true, 1]);
  // not one the character switched the fit off for or adjusted by hand; not a hat or glasses (over nothing); and an
  // item with no recipe, or another builder's, is not counted
  assert.deepEqual(wornApart([whole[0], whole[1], { ...alone, fitting: { auto: false } }]), []);
  assert.deepEqual(wornApart([whole[0], whole[1], { ...shirtTie, fitting: { adjust: { offset: [0, 0, 0.01] } } }]), []);
  assert.deepEqual(wornApart([whole[0], whole[1], wornItem('hat', hat, [top]), wornItem('glasses', glasses, [top])]), []);
  assert.deepEqual(wornApart([{ ...whole[0], recipe: null }, { ...whole[1], recipe: { ...whole[1].recipe, builder: OUTFIT_BUILDER_VERSION + 1 } }, whole[2]]), ['tie']);
  assert.deepEqual(wornPlan([{ ...whole[0], recipe: null }, whole[2]]).rows.map((r) => r.id), ['tie']);
  assert.deepEqual(wornPlan(null).rows, []);
});

test('each kind that lies over other clothes is the same mesh whatever it is built over', { skip: noSpec }, (t) => {
  const SETS = [['shirt', 'skirt'], ['hoodie', 'pants'], [['dress', { flare: 1, length: 0.9 }]], ['longsleeve', 'skirt', 'jacket'], ['tank', 'shorts', 'socks']];
  const kinds = ['necktie', 'bowtie', 'ribbon', 'belt', 'apron', 'choker', 'wristbands', 'armcovers', 'garter', 'cattail', 'foxtail', 'rabbittail'];
  const memo = new Map();
  for (const id of kinds) {
    const alone = makeGarment(body(), newRecipe(id));
    for (const set of SETS) {
      const g = buildOutfit(body(), [...set.map(rec), newRecipe(id)], { memo }).at(-1);
      assert.deepEqual(g.parts.map((p) => [p.name, p.count]), alone.parts.map((p) => [p.name, p.count]), `${id} over ${JSON.stringify(set)}`);
      g.parts.forEach((p, k) => assert.ok(same(p.index, alone.parts[k].index), `${id} over ${JSON.stringify(set)}: its triangles`));
    }
  }
  t.diagnostic(`${kinds.length} kinds over ${SETS.length} sets: the same vertices and triangles as alone`);
});

test('a tail made alone comes out over another outfit\'s skirt, on Spec and on four bodies; off again, it is as it was made', { skip: noSpec }, async (t) => {
  const [tail] = await outfit(['cattail']), clothes = await outfit(['longsleeve', 'skirt']);
  const notes = [];
  for (const [name, edits] of [['Spec', null], ...Object.entries(SHAPES)]) {
    const { b, ids } = await wearing([...clothes, tail], edits), r = await draw(b), meshes = worldMeshes(r.bytes);
    const x = behind(named(meshes, 'Cat_tail'), surfaces(meshes, ['Long_sleeve', 'Skirt']), 0.3);
    assert.equal(x.n, 0, `${name}: ${x.n} of ${x.of} behind the cloth`);
    assert.equal(r.methods[ids[2]], 'recipe', name);
    assert.deepEqual(r.fit.items.find((q) => q.id === ids[2]).over, [ids[0], ids[1]], name);
    assert.ok(!named(meshes, 'Cat_tail')[0].skinned, 'still pinned');
    // as written (the automatic fit switched off for it): under the skirt
    await setFitting(b, ids[2], { auto: false });
    const asWritten = await draw(b), m2 = worldMeshes(asWritten.bytes), y = behind(named(m2, 'Cat_tail'), surfaces(m2, ['Long_sleeve', 'Skirt']), 0.3);
    assert.equal(asWritten.methods[ids[2]], 'pin', name);
    assert.ok(y.n > 40, `${name}: as written ${y.n} behind`);
    notes.push(`${name} ${y.n} of ${y.of} → ${x.n}`);
  }
  // the skirt and the top taken off: the tail as it was made, vertex for vertex
  const { b, ids } = await wearing([...clothes, tail]);
  const made = named(worldMeshes((await draw((await wearing([tail])).b)).bytes), 'Cat_tail')[0];
  const on = named(worldMeshes((await draw(b)).bytes), 'Cat_tail')[0];
  assert.ok(!same(on.pos, made.pos, 1e-4), 'over the skirt it is another shape');
  await takeOff(b, ids[0]); await takeOff(b, ids[1]);
  const off = await draw(b), back = named(worldMeshes(off.bytes), 'Cat_tail')[0];
  assert.ok(same(back.pos, made.pos), 'off again: as made');
  assert.equal(off.methods[ids[2]], 'pin');
  t.diagnostic(`a cat tail's vertices behind the cloth, as written → built over what is worn: ${notes.join('; ')}`);
});

test('a tie, a belt and an apron made in one outfit lie on another\'s clothes; a bow on the same neckline does not move', { skip: noSpec }, async (t) => {
  const CASES = [
    // [what, the outfits (each made on its own), worn: [outfit, item] (the piece last), its mesh, the cloth, the measure, as written at least]
    ['a tie made over a shirt, with a dress', [['shirt', 'necktie'], ['dress']], [[1, 0], [0, 1]], 'Tie', ['Dress'], covered, 10],
    ['a tie made alone, with a sweatshirt', [['necktie'], ['hoodie']], [[1, 0], [0, 0]], 'Tie', ['Sweatshirt'], covered, 100],
    ['a belt made over a T-shirt and trousers, with a sweatshirt and a skirt', [['tshirt', 'pants', 'belt'], ['hoodie', 'skirt']], [[1, 0], [1, 1], [0, 2]], 'Belt', ['Sweatshirt', 'Skirt'], behind, 170],
    ['an apron made alone, with a wide dress', [['apron'], [['dress', { flare: 1 }]]], [[1, 0], [0, 0]], 'Apron', ['Dress'], covered, 1500],
  ];
  const notes = [];
  for (const [what, outfits, worn, mesh, cloth, measure, least] of CASES) {
    const made = [];
    for (const ids of outfits) made.push(await outfit(ids));
    const items = worn.map(([o, i]) => made[o][i]), row = [];
    for (const [name, edits] of [['Spec', null], ['thin', SHAPES.thin], ['tall', SHAPES.tall]]) {
      const { b, ids } = await wearing(items, edits), last = ids.at(-1);
      const r = await draw(b), meshes = worldMeshes(r.bytes), x = measure(named(meshes, mesh), surfaces(meshes, cloth));
      assert.equal(r.methods[last], 'recipe', `${what}, ${name}`);
      assert.deepEqual(r.fit.items.find((q) => q.id === last).over, ids.slice(0, -1), `${what}, ${name}`);
      await setFitting(b, last, { auto: false });
      const m2 = worldMeshes((await draw(b)).bytes), y = measure(named(m2, mesh), surfaces(m2, cloth));
      assert.ok(y.n >= least, `${what}, ${name}: as written ${y.n} of ${y.of}`);
      // a belt is as one made with these clothes: a few of its vertices are in a sweatshirt's loose hem either way
      assert.ok(x.n <= (mesh === 'Belt' ? 8 : 0), `${what}, ${name}: ${x.n} of ${x.of} behind the cloth`);
      row.push(`${name} ${y.n} → ${x.n}`);
    }
    notes.push(`${what}: ${row.join(', ')}`);
  }
  // the belt over another outfit's clothes is the belt made with them, vertex for vertex
  const mixed = [...(await outfit(['hoodie', 'skirt'])), (await outfit(['tshirt', 'pants', 'belt']))[2]], whole = await outfit(['hoodie', 'skirt', 'belt']);
  const a = named(worldMeshes((await draw((await wearing(mixed)).b)).bytes), 'Belt')[0], w = named(worldMeshes((await draw((await wearing(whole)).b)).bytes), 'Belt')[0];
  assert.ok(same(a.pos, w.pos, 1e-6), 'the belt of another outfit is the belt made with these clothes');
  // a bow made over a T-shirt, on a long-sleeved top with the same neckline: built over it, and where it was
  const bow = (await outfit(['tshirt', 'ribbon']))[1], top = (await outfit(['longsleeve']))[0];
  const { b, ids } = await wearing([top, bow]), r = await draw(b);
  assert.deepEqual(r.fit.items.find((q) => q.id === ids[1]).over, [ids[0]]);
  const made = named(worldMeshes((await draw((await wearing(await outfit(['tshirt', 'ribbon']))).b)).bytes), 'Ribbon_bow')[0];
  let most = 0;
  const now = named(worldMeshes(r.bytes), 'Ribbon_bow')[0];
  for (let i = 0; i < now.pos.length; i++) most = Math.max(most, Math.abs(now.pos[i] - made.pos[i]));
  assert.ok(most < 0.004, `the bow moved ${mm(most)} mm`);
  t.diagnostic(`vertices behind the cloth, as written → built over what is worn: ${notes.join('; ')}; a bow on the same neckline moves ${mm(most)} mm`);
});

test('worn with what it was made with, every item is as written: on Spec nothing is built over anything', { skip: noSpec }, async () => {
  const made = await outfit(['longsleeve', 'skirt', 'necktie', 'belt', 'foxtail', 'catears']);
  const { b, ids } = await wearing(made), w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
  const items = await Promise.all(w.items.map(async (x) => ({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) })));
  assert.deepEqual(wornApart(items), []);
  const opts = () => ({ spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map() });
  const r = fitWorn(merged.json, merged.bin, items, {}, opts());
  assert.deepEqual(ids.map((id) => r.items.find((x) => x.id === id).method), ['recipe', 'recipe', 'recipe', 'recipe', 'pin', 'pin']);
  for (const [acc, e] of r.accessors) assert.ok(same(e.pos, readAccessor(merged.json, merged.bin, acc)), `accessor ${acc}: as written`);
  for (const x of r.items) assert.equal(x.recipe?.over, undefined, x.id);
  // the live view's question: on Spec's body, only what is built over other clothes than it was made over
  assert.equal(fitWorn(merged.json, merged.bin, items, {}, { ...opts(), moved: true }).accessors.size, 0);
  // with another outfit's tail: that one alone
  const tail = (await outfit(['cattail']))[0], mixed = await wearing([...made.slice(0, 4), tail]), w2 = await wornPieces(mixed.b), m2 = parseGlb(mergeWorn(spec(), w2));
  const items2 = await Promise.all(w2.items.map(async (x) => ({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) })));
  const r2 = fitWorn(m2.json, m2.bin, items2, {}, { ...opts(), moved: true });
  assert.deepEqual([...new Set([...r2.accessors.values()].map((e) => e.item))], [mixed.ids[4]]);
  assert.deepEqual(r2.items.filter((x) => x.method === 'recipe').map((x) => x.id), [mixed.ids[4]]);
  assert.ok([...r2.accessors.values()].every((e) => !e.skin), 'a pinned mesh takes no weights');
});

test('where it cannot be built over what is worn, it stays as written and says why', { skip: noSpec }, async () => {
  const tail = (await outfit(['cattail']))[0], clothes = await outfit(['longsleeve', 'skirt']);
  const { b, ids } = await wearing([...clothes, tail]), w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w));
  const read = async (change = (x) => x) => Promise.all(w.items.map(async (x) => change({ id: x.id, manifest: x.item.manifest, fitting: null, recipe: await recipeOfItem(x.item) })));
  const fit = (items, opts = {}) => fitWorn(merged.json, merged.bin, items, {}, { spec: specContextFor(spec()), specModel: specModelFor(spec()), cache: new Map(), ...opts });
  const of = (r) => r.items.find((x) => x.id === ids[2]);
  assert.equal(of(fit(await read())).method, 'recipe');
  // its recipe is not what its model is (FITTING.md §5.8 rule 2)
  const odd = of(fit(await read((it) => (it.id === ids[2] ? { ...it, recipe: { ...it.recipe, recipe: { ...it.recipe.recipe, values: { ...it.recipe.recipe.values, length: 0.2 } } } } : it))));
  assert.deepEqual([odd.method, odd.recipeRefused, odd.fitted], ['pin', 'its model is not what its recipe builds on Spec', undefined]);
  // no Spec model to build on; the character switched the fit off; adjusted by hand
  assert.equal(of(fit(await read(), { specModel: null })).method, 'pin');
  for (const fitting of [{ auto: false }, { adjust: { offset: [0, 0, 0.01] } }]) {
    const r = fit(await read((it) => (it.id === ids[2] ? { ...it, fitting } : it)));
    assert.deepEqual([of(r).method, [...r.accessors.values()].some((e) => e.item === ids[2])], ['pin', false], JSON.stringify(fitting));
  }
});

test('a pinned mesh takes its bone\'s size in avatar.vrm: where the bone\'s own move puts it, on five bodies with shoes that lift', { skip: noSpec }, async (t) => {
  const made = await outfit(['catears', 'glasses', 'foxtail', 'boots']), clothes = await outfit(['longsleeve', 'skirt']), tail = (await outfit(['cattail']))[0];
  const plain = worldMeshes((await draw((await wearing(made.slice(0, 3))).b)).bytes);
  const notes = [];
  for (const [name, edits] of [...Object.entries(SHAPES), ['bigHead', { 'body.headSize': 1, 'body.headWidth': 1 }]]) {
    const { b } = await wearing(made, edits), r = await draw(b), meshes = worldMeshes(r.bytes);
    const w = await wornPieces(b), merged = parseGlb(mergeWorn(spec(), w)), e = setEdits(newEdits(), Object.entries(edits));
    const sk = shapedSkinning(merged.json, merged.bin, { body: e.body, lift: r.lift }), hb = humanBones(merged.json);
    assert.ok(r.lift > 0.02, `${name}: the boots lift ${mm(r.lift)} mm`);
    let worst = 0;
    for (const [mesh, bone] of [['Cat_ears', 'head'], ['Round_glasses', 'head'], ['Fox_tail', 'hips']]) {
      const now = named(meshes, mesh)[0], was = named(plain, mesh)[0], R = pinMove(sk, hb[bone]);
      for (let i = 0; i < now.n; i++) {
        const x = was.pos[3 * i], y = was.pos[3 * i + 1], z = was.pos[3 * i + 2];
        worst = Math.max(worst, Math.hypot(R[0] * x + R[4] * y + R[8] * z + R[12] - now.pos[3 * i], R[1] * x + R[5] * y + R[9] * z + R[13] - now.pos[3 * i + 1], R[2] * x + R[6] * y + R[10] * z + R[14] - now.pos[3 * i + 2]));
      }
    }
    assert.ok(worst < 2e-5, `${name}: a pinned vertex is ${mm(worst)} mm from where its bone puts it`);
    const head = pinMove(sk, hb.head), size = Math.hypot(head[0], head[1], head[2]);
    notes.push(`${name} (head x${size.toFixed(2)}) ${mm(worst)} mm`);
  }
  // and a tail built over what is worn follows its bone from Spec, as every pinned mesh: on a taller body it is the
  // tail built over these clothes on Spec, moved by the hips' own move
  const onSpec = named(worldMeshes((await draw((await wearing([...clothes, tail])).b)).bytes), 'Cat_tail')[0];
  const { b } = await wearing([...clothes, tail], SHAPES.tall), r = await draw(b), now = named(worldMeshes(r.bytes), 'Cat_tail')[0];
  const merged = parseGlb(mergeWorn(spec(), await wornPieces(b))), sk = shapedSkinning(merged.json, merged.bin, { body: setEdits(newEdits(), Object.entries(SHAPES.tall)).body, lift: r.lift }), R = pinMove(sk, humanBones(merged.json).hips);
  let worst = 0;
  for (let i = 0; i < now.n; i++) {
    const x = onSpec.pos[3 * i], y = onSpec.pos[3 * i + 1], z = onSpec.pos[3 * i + 2];
    worst = Math.max(worst, Math.hypot(R[0] * x + R[4] * y + R[8] * z + R[12] - now.pos[3 * i], R[1] * x + R[5] * y + R[9] * z + R[13] - now.pos[3 * i + 1], R[2] * x + R[6] * y + R[10] * z + R[14] - now.pos[3 * i + 2]));
  }
  assert.ok(worst < 2e-5, `the tail over what is worn is ${mm(worst)} mm from where the hips put it`);
  t.diagnostic(`a pinned vertex from where its bone's own move puts it: ${notes.join(', ')}`);
});

test('items read back: every item made in an outfit keeps the build its recipe names', { skip: noSpec }, async () => {
  const rs = ['longsleeve', 'skirt', 'necktie', 'cattail'].map(rec), made = await outfitItems(spec(), rs, { meta: META }), keys = buildKeys(rs);
  for (const [i, m] of made.entries()) assert.equal(madeKey(await recipeOfItem(await readItem(m.bytes))), keys[i], rs[i].preset);
});
