// Legwear under a skirt or a dress (VRMX-A §7.2, D48a to D48e; VRMX-W §6, W44; vrmx-studio Docs/plans/CLOTHING-NEXT.md,
// "A1"): a slot and a type of their own, `legwear`; trousers (type `pants`) and legwear take each other's place; legwear
// is fitted first; items made before stay what they were. One rule says it (closet/slots.js itemsClash), and every
// reader of the rule gives the same answer: put on, a list's problems, the checker, the specification's own checker
// and the outfit's wearing rules.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLOTS, ITEM_TYPES, resolveItemType } from '../src/vocab.js';
import { slotsClash, itemsClash, legwearWithTrousers, displacedBy, slotProblems, emptyCloset, addItem, putOn, closetOf, methodFor, SPEC_FIT_SLOTS, drawAvatar } from '../src/closet/index.js';
import { newRecipe, itemTypeOf, wornAs, cannotWearTogether, wearClashes, wornInOrder, wearableSet, outfitItems, layerOf, recipeOfItem, layersOf, wornOver, buildOrder, tuckOf, outfitBody, buildOutfit } from '../src/outfit/index.js';
import { createBundle, writeBundle } from '../src/vrmxa.js';
import { readItem, writeItem } from '../src/vrmxw.js';
import { checkBundle, checkItem } from '../src/checker.js';
import { slotClashes } from '../src/import/session.js';
import { wornPlan } from '../src/fit/index.js';
import { specChecker } from '../src/node/spec-check.js';
import { setDocument } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const as = (slot, type) => ({ slot, type });
const LEGGINGS = as('legwear', 'legwear'), SKIRT = as('bottoms', 'skirt'), DRESS = as('onepiece', 'dress'), TROUSERS = as('bottoms', 'pants');
const SOCKS = as('socks', 'socks'), TOP = as('tops', 'top'), OLD_LEGGINGS = as('bottoms', 'pants');

// VRMX-A §7.2's table of what can be worn together, and the three cases the type decides: [name, a, b, worn together]
const CASES = [
  ['leggings or tights with a skirt', LEGGINGS, SKIRT, true],
  ['leggings or tights with a dress', LEGGINGS, DRESS, true],
  ['shorts made as legwear, with a skirt', as('legwear', 'legwear'), SKIRT, true],
  ['trousers, or shorts made as pants, with a skirt', TROUSERS, SKIRT, false],
  ['leggings with trousers', LEGGINGS, TROUSERS, false],
  ['leggings with socks', LEGGINGS, SOCKS, true],
  ['leggings with a top and nothing in bottoms', LEGGINGS, TOP, true],
  ['two items of legwear', LEGGINGS, as('legwear', 'legwear'), false],
  ['leggings made before (pants in bottoms) with a skirt', OLD_LEGGINGS, SKIRT, false],
  // D48c names the type `pants`, and no other
  ['legwear with a vendor\'s type in bottoms', LEGGINGS, as('bottoms', 'x-acme.kilt'), true],
  ['legwear with an item in bottoms that records no type', LEGGINGS, as('bottoms', undefined), true],
  ['legwear with leggings made before', LEGGINGS, OLD_LEGGINGS, false],
];

test('the vocabulary has the slot and the type, fitted as trousers are', () => {
  assert.ok(SLOTS.includes('legwear'));
  assert.deepEqual(ITEM_TYPES.legwear, { slot: 'legwear', kind: 'worn', fit: ITEM_TYPES.pants.fit });
  assert.equal(resolveItemType('legwear', 'legwear', 'worn'), ITEM_TYPES.legwear);
  // fitted to Spec, as bottoms are: a slot the list lacks falls to `bones` with no word said
  assert.ok(SPEC_FIT_SLOTS.includes('legwear'));
  assert.equal(methodFor({ slot: 'legwear', fit: ITEM_TYPES.legwear.fit }), 'spec-fit');
  assert.equal(methodFor({ slot: 'legwear', fit: ITEM_TYPES.legwear.fit }, { auto: false }), 'bones');
});

test('one rule, and every reader of it gives the same answer', () => {
  for (const [name, a, b, together] of CASES) {
    assert.equal(itemsClash(a, b), !together, name);
    assert.equal(itemsClash(b, a), !together, `${name}, the other way round`);
    // the closet's two readings: putting b on takes a off, and a list of both has a problem
    const c = emptyCloset();
    c.items = [{ id: 'a', name: 'A', ...a }, { id: 'b', name: 'B', ...b }];
    c.worn.items = ['a'];
    assert.deepEqual(displacedBy(c, 'b'), together ? [] : ['a'], `${name}: b put on over a`);
    c.worn.items = ['b'];
    assert.deepEqual(displacedBy(c, 'a'), together ? [] : ['b'], `${name}: a put on over b`);
    assert.equal(slotProblems(c, ['a', 'b']).length > 0, !together, `${name}: a list of both`);
    assert.equal(slotProblems(c, ['b', 'a']).length > 0, !together);
    // the part the slots do not say is the trousers
    assert.equal(legwearWithTrousers([a, b]), !together && !slotsClash(a.slot, b.slot), name);
  }
  // the slots alone: legwear is one, a onepiece does not replace it, and it is worn with bottoms
  assert.ok(slotsClash('legwear', 'legwear') && !slotsClash('legwear', 'onepiece') && !slotsClash('legwear', 'bottoms') && !slotsClash('legwear', 'socks'));
  // a list of three: the problem is named once, in the rule's words
  const c = emptyCloset();
  c.items = [{ id: 't', name: 'Trousers', ...TROUSERS }, { id: 'l', name: 'Leggings', ...LEGGINGS }, { id: 's', name: 'Socks', ...SOCKS }];
  assert.deepEqual(slotProblems(c, ['t', 'l', 's']), ['legwear with trousers: an item in the slot "legwear" is not worn with one of type "pants" (VRMXA §7.2)']);
  assert.deepEqual(slotProblems(c, ['l', 's']), []);
});

test('the outfit\'s garments: the leggings style is legwear at any length, trousers and shorts are pants', () => {
  for (const [id, values, want] of [['leggings', {}, LEGGINGS], ['leggings', { length: 0.18 }, LEGGINGS], ['pants', {}, TROUSERS], ['shorts', {}, TROUSERS], ['skirt', {}, SKIRT], ['dress', {}, DRESS], ['socks', {}, SOCKS]]) {
    const r = newRecipe(id, { values });
    assert.deepEqual(wornAs(r), want, id);
    const t = itemTypeOf(r.family, r.style);
    assert.deepEqual([t.type, t.slot, t.kind], [want.type, want.slot, 'worn']);
    assert.equal('open' in t, false);
  }
  // the builder's layers are what they were: leggings and socks in layer 1, under a skirt and a dress
  assert.deepEqual([layerOf('legs', 'leggings'), layerOf('legs', 'trousers'), layerOf('socks', 'basic'), layerOf('skirt', 'basic'), layerOf('dress', 'basic')], [1, 1, 1, 2, 2]);
  const R = (ids) => ids.map((x) => (Array.isArray(x) ? newRecipe(x[0], { values: x[1] }) : newRecipe(x)));
  const pair = (x, y) => cannotWearTogether(...R([x, y]));
  assert.ok(!pair('leggings', 'skirt') && !pair('leggings', 'dress') && !pair(['leggings', { length: 0.18 }], 'dress') && !pair('leggings', 'socks') && !pair('leggings', 'boots'));
  assert.ok(pair('leggings', 'pants') && pair('leggings', 'shorts') && pair('leggings', ['leggings', { length: 0.18 }]) && pair('shorts', 'skirt') && pair('pants', 'dress'));
  // an outfit of a top, tights, socks and a skirt, and of tights under a dress: everything stays on
  assert.deepEqual(wearClashes(R(['tshirt', 'leggings', 'socks', 'skirt', 'shoes'])), []);
  assert.deepEqual(wornInOrder(R(['leggings', 'dress', 'boots'])), { worn: [0, 1, 2], off: [] });
  assert.deepEqual(wornInOrder(R(['dress', 'leggings'])), { worn: [0, 1], off: [] });
  // trousers and tights take each other's place, in the order put on
  assert.deepEqual(wornInOrder(R(['tshirt', 'leggings', 'pants'])), { worn: [0, 2], off: [{ index: 1, by: 2 }] });
  assert.deepEqual(wornInOrder(R(['tshirt', 'pants', 'leggings'])), { worn: [0, 2], off: [{ index: 1, by: 2 }] });
  assert.deepEqual(wearableSet(R(['tshirt', 'leggings', 'pants', 'skirt'])), { keep: [0, 1, 3], aside: [{ index: 2, with: [1, 3] }] });
});

test('the import says so when legwear and trousers would both come in', () => {
  const g = (id, name, slot, type) => ({ id, name, slot, type, status: 'waiting' });
  const doc = { groups: [g('a', 'Tights', 'legwear', 'legwear'), g('b', 'Jeans', 'bottoms', 'pants'), g('c', 'Shirt', 'tops', 'top')] };
  const clashes = slotClashes(doc);
  assert.deepEqual(clashes.map((c) => [c.slot, c.groups]), [['legwear', ['a', 'b']]]);
  assert.match(clashes[0].text, /"Tights" is legwear, which is worn under a skirt or a dress and not with trousers \("Jeans"\)/);
  // with a skirt in the trousers' place there is nothing to say
  assert.deepEqual(slotClashes({ groups: [doc.groups[0], g('b', 'Skirt', 'bottoms', 'skirt'), g('d', 'Dress', 'onepiece', 'dress')] }).map((c) => c.slot), ['onepiece']);
});

// real items for a case's two sides: a preset's item, its manifest rewritten where the case is of an item we do not make
const SOURCE = { 'legwear/legwear': 'leggings', 'bottoms/skirt': 'skirt', 'onepiece/dress': 'dress', 'bottoms/pants': 'pants', 'socks/socks': 'socks', 'tops/top': 'tshirt', 'bottoms/x-acme.kilt': 'skirt', 'bottoms/undefined': 'skirt' };
async function itemFor(SPEC, { slot, type }, values = {}) {
  const [made] = await outfitItems(SPEC, [newRecipe(SOURCE[`${slot}/${type}`], { values })], { meta: META });
  const item = await readItem(made.bytes);
  if (item.manifest.slot === slot && item.manifest.type === type) return made.bytes;
  item.manifest.slot = slot;
  item.manifest.type = type ?? 'x-acme.kilt';
  return writeItem(item);
}

test('the checkers read the rule as the closet does: a character saved wearing each pair', { skip: noSpec, timeout: 120000 }, async () => {
  const SPEC = specVrm(), sc = specChecker();
  for (const [name, a, b, together] of CASES) {
    const bundle = createBundle({ avatar: SPEC });
    const x = await addItem(bundle, await itemFor(SPEC, a)), y = await addItem(bundle, await itemFor(SPEC, b, { length: 0.4 }));
    const c = closetOf(bundle);
    // worn as written, not through put on; an entry with no type recorded is the case's own
    c.worn.items = [x.id, y.id];
    for (const [e, side] of [[c.items.find((i) => i.id === x.id), a], [c.items.find((i) => i.id === y.id), b]]) if (side.type === undefined) delete e.type;
    setDocument(bundle, 'closet', c);
    const bytes = await writeBundle(bundle);
    const ours = (await checkBundle(bytes)).filter((f) => f.severity === 'error').map((f) => f.code);
    const theirs = sc.checkFile(bytes, { name: 'case.vrmxa' }).filter((f) => f.severity === 'error').map((f) => f.code);
    assert.deepEqual([...new Set(ours)], together ? [] : ['closet.c4'], `${name}: the reference checker`);
    assert.deepEqual([...new Set(theirs)], together ? [] : ['closet.c4'], `${name}: the specification's own checker`);
  }
});

test('items: leggings are written as legwear and put on under a skirt and a dress', { skip: noSpec, timeout: 120000 }, async () => {
  const SPEC = specVrm();
  const make = async (ids) => (await outfitItems(SPEC, ids.map((x) => (Array.isArray(x) ? newRecipe(x[0], { values: x[1] }) : newRecipe(x))), { meta: META })).map((m) => m.bytes);
  const [tee, tights, skirt, dress, trousers, socks] = await make(['tshirt', 'leggings', 'skirt', 'dress', 'pants', 'socks']);
  const m = (await readItem(tights)).manifest;
  assert.deepEqual([m.slot, m.type, m.kind, m.fit], ['legwear', 'legwear', 'worn', ITEM_TYPES.pants.fit]);
  assert.deepEqual((await checkItem(tights)).filter((f) => f.severity !== 'info'), []);
  assert.deepEqual(specChecker().checkFile(tights, { name: 'tights.vrmxw' }).filter((f) => f.severity !== 'info'), []);
  const wearing = async (list) => {
    const b = createBundle({ avatar: SPEC }), ids = [], removed = [];
    for (const bytes of list) { const { id } = await addItem(b, bytes); ids.push(id); const r = await putOn(b, id); removed.push(...r.removed.map((x) => ids.indexOf(x))); }
    return { b, ids, removed, worn: closetOf(b).worn.items.map((x) => ids.indexOf(x)) };
  };
  // under a skirt, under a dress, with socks: nothing is taken off, in either order
  for (const list of [[tee, tights, skirt, socks], [skirt, tee, socks, tights], [tights, dress], [dress, tights]]) {
    const w = await wearing(list);
    assert.deepEqual(w.removed, []);
    assert.deepEqual(w.worn, list.map((_, i) => i));
    assert.deepEqual(slotProblems(closetOf(w.b), closetOf(w.b).worn.items), []);
    const entry = closetOf(w.b).items.find((e) => e.slot === 'legwear');
    assert.deepEqual([entry.type, entry.kind, entry.file.startsWith('closet/items/legwear-')], ['legwear', 'worn', true]);
    assert.deepEqual((await checkBundle(await writeBundle(w.b))).filter((f) => f.severity === 'error'), []);
  }
  // trousers and tights take each other's place, whichever is put on later
  assert.deepEqual((await wearing([tee, tights, trousers])).worn, [0, 2]);
  assert.deepEqual((await wearing([tee, trousers, tights])).worn, [0, 2]);
});

test('worn, legwear is fitted first, and what is worn over it is built over it', { skip: noSpec, timeout: 120000 }, async () => {
  const SPEC = specVrm();
  const one = async (id) => (await outfitItems(SPEC, [newRecipe(id)], { meta: META }))[0].bytes;
  const [tee, tights, skirt] = [await one('tshirt'), await one('leggings'), await one('skirt')];
  // put on last, fitted first (FITTING.md §5.5, D48d); the skirt, made apart, is built over the top and the tights
  const b = createBundle({ avatar: SPEC }), ids = [];
  for (const x of [skirt, tee, tights]) { const { id } = await addItem(b, x); await putOn(b, id); ids.push(id); }
  b.docs.edits = setEdits(newEdits(), Object.entries({ 'body.height': 1, 'body.physique': 1 }));
  const r = await drawAvatar(b, { spec: SPEC });
  assert.deepEqual(r.fit.items.map((x) => ids.indexOf(x.id)), [2, 0, 1]);
  assert.deepEqual(r.fit.items[1].over.map((id) => ids.indexOf(id)).sort(), [1, 2]);
  // with socks worn too: socks are fitted by their bones, so they are listed before the items fitted to the body and
  // nothing is fitted against them; of those fitted to the body, the legwear is still first
  const b2 = createBundle({ avatar: SPEC }), ids2 = [];
  for (const x of [skirt, tee, await one('socks'), tights]) { const { id } = await addItem(b2, x); await putOn(b2, id); ids2.push(id); }
  b2.docs.edits = setEdits(newEdits(), Object.entries({ 'body.height': 1, 'body.physique': 1 }));
  const r2 = await drawAvatar(b2, { spec: SPEC });
  assert.deepEqual(r2.fit.items.map((x) => [ids2.indexOf(x.id), x.method]), [[2, 'bones'], [3, 'recipe'], [0, 'recipe'], [1, 'recipe']]);
  // legwear that keeps no recipe could lie under a skirt, so the skirt is built over its mesh; the plan reads the
  // slot, and a slot it does not know counts for nothing. Asked not to, the skirt is held as it was made
  const read = async (bytes) => { const item = await readItem(bytes); return { manifest: item.manifest, fitting: null, recipe: await recipeOfItem(item) }; };
  const T = await read(tee), L = await read(tights), S = await read(skirt);
  const row = (slot, o) => wornPlan([{ id: 'tee', ...T }, { id: 'plain', manifest: { ...L.manifest, slot }, fitting: null, recipe: null }, { id: 'skirt', ...S }], o).byId.get('skirt'), held = (slot) => row(slot, { overMesh: false }).held;
  assert.deepEqual([held('legwear'), held('bottoms'), held('shoes')], [true, true, false]);
  assert.deepEqual(['legwear', 'bottoms', 'shoes'].map((s) => row(s).meshes), [['plain'], ['plain'], []]);
});

test('items made before stay what they were (D48e): leggings written as pants in bottoms', { skip: noSpec, timeout: 120000 }, async () => {
  const SPEC = specVrm();
  const tights = await itemFor(SPEC, as('legwear', 'legwear'));
  // the same garment as it was written before: its manifest says pants, in bottoms; its recipe is the leggings'
  const made = await readItem(await itemFor(SPEC, as('legwear', 'legwear')));
  made.manifest.slot = 'bottoms';
  made.manifest.type = 'pants';
  const before = await writeItem(made);
  assert.deepEqual((await checkItem(before)).filter((f) => f.severity !== 'info'), []);
  assert.equal((await recipeOfItem(await readItem(before))).recipe.style, 'leggings');
  const [skirtBytes, dressBytes] = (await outfitItems(SPEC, [newRecipe('skirt'), newRecipe('dress')], { meta: META })).map((x) => x.bytes);
  for (const [over, first] of [[skirtBytes, true], [skirtBytes, false], [dressBytes, true], [dressBytes, false], [tights, true], [tights, false]]) {
    const b = createBundle({ avatar: SPEC });
    const a = await addItem(b, first ? before : over), z = await addItem(b, first ? over : before);
    await putOn(b, a.id);
    const r = await putOn(b, z.id);
    assert.deepEqual(r.removed, [a.id], 'the later takes the earlier off, as before');
    assert.deepEqual(closetOf(b).worn.items, [z.id]);
  }
  // its slot and type are the item's own, not its recipe's
  const b = createBundle({ avatar: SPEC }), { id, entry } = await addItem(b, before);
  assert.deepEqual([entry.slot, entry.type, entry.file.startsWith('closet/items/bottoms-')], ['bottoms', 'pants', true]);
  await putOn(b, id);
  assert.deepEqual(closetOf(b).worn.items, [id]);
});

// Found by picture: made together with the tights after the top in the list, the tights lay over the top and showed
// as a band above the skirt's waist (the tights rise higher than the skirt)
test('in an outfit with a skirt or a dress, legwear lies under every other garment, whatever its place in the list', { skip: noSpec }, () => {
  const R = (ids) => ids.map((x) => { const [id, values] = Array.isArray(x) ? x : [x, {}]; const r = newRecipe(id); Object.assign(r.values, values); return r; });
  // tights after the top, and tights first: the top is over the tights, the skirt over both, and the tights are built first
  assert.deepEqual([layersOf(R(['tshirt', 'skirt', 'leggings'])), wornOver(R(['tshirt', 'skirt', 'leggings'])), buildOrder(R(['tshirt', 'skirt', 'leggings']))], [[1, 2, 0.5], [[2], [0, 2], []], [2, 0, 1]]);
  assert.deepEqual([layersOf(R(['leggings', 'tshirt', 'skirt'])), wornOver(R(['leggings', 'tshirt', 'skirt'])), buildOrder(R(['leggings', 'tshirt', 'skirt']))], [[0.5, 1, 2], [[], [0], [0, 1]], [0, 1, 2]]);
  // socks and a band on the leg are over them too
  assert.deepEqual(wornOver(R(['socks', 'garter', 'leggings', 'skirt']))[2], []);
  assert.deepEqual(wornOver(R(['socks', 'garter', 'leggings', 'skirt']))[0], [2]);
  // a top tucked into the skirt is not said to lie out over the tights; a top worn out lies over the skirt
  for (const ids of [['tshirt', 'skirt', 'leggings'], ['leggings', 'tshirt', 'skirt'], ['tshirt', 'leggings', 'skirt']]) {
    const rs = R(ids), i = ids.indexOf('tshirt');
    assert.deepEqual(tuckOf(rs, i), { lies: 'in', by: null, over: null }, ids.join());
  }
  assert.deepEqual(tuckOf(R([['hoodie', { tuck: 'out' }], 'skirt', 'leggings']), 0), { lies: 'out', by: 'tuck', over: 1 });
  // under a dress the same: socks lie over the tights in either order, and the dress over both
  assert.deepEqual([layersOf(R(['dress', 'leggings', 'socks'])), layersOf(R(['dress', 'socks', 'leggings']))], [[2, 0.5, 1], [2, 1, 0.5]]);
  assert.deepEqual(wornOver(R(['dress', 'socks', 'leggings'])), [[1, 2], [2], []]);
  assert.deepEqual(wornOver(R(['dress', 'leggings', 'socks'])), [[1, 2], [], [1]]);
  // with neither a skirt nor a dress nothing changes: leggings are the outer leg garment, and the list's order decides
  // between them and a top or socks
  assert.deepEqual([layersOf(R(['tshirt', 'leggings'])), wornOver(R(['tshirt', 'leggings'])), wornOver(R(['leggings', 'tshirt']))], [[1, 1], [[], [0]], [[], [0]]]);
  assert.deepEqual(tuckOf(R(['leggings', 'tshirt']), 1), { lies: 'out', by: 'order', over: 0 });
  assert.deepEqual([layersOf(R(['tshirt', 'socks', 'leggings'])), wornOver(R(['tshirt', 'socks', 'leggings']))[2], wornOver(R(['tshirt', 'leggings', 'socks']))[2]], [[1, 1, 1], [0, 1], [0, 1]]);
  // trousers are not legwear: a top and trousers with a skirt read (which cannot be worn) keep their layers
  assert.deepEqual(layersOf(R(['tshirt', 'pants', 'skirt'])), [1, 1, 2]);
  // built: either order gives the same three garments, and the tights are the tights made alone
  const body = outfitBody(specVrm());
  const pos = (g) => g.parts.map((p) => Array.from(p.position));
  const a = buildOutfit(body, R(['tshirt', 'skirt', 'leggings'])), b = buildOutfit(body, R(['leggings', 'tshirt', 'skirt'])), alone = buildOutfit(body, R(['leggings']));
  assert.deepEqual(pos(a[0]), pos(b[1]));
  assert.deepEqual(pos(a[1]), pos(b[2]));
  assert.deepEqual(pos(a[2]), pos(b[0]));
  assert.deepEqual(pos(a[2]), pos(alone[0]));
  // and the top there is not the top built alone: it clears the tights under it
  assert.notDeepEqual(pos(a[0]), pos(buildOutfit(body, R(['tshirt']))[0]));
  // a dress, socks and tights: either order of the two gives the same three garments
  const d1 = buildOutfit(body, R(['dress', 'socks', 'leggings'])), d2 = buildOutfit(body, R(['dress', 'leggings', 'socks']));
  assert.deepEqual([pos(d1[0]), pos(d1[1]), pos(d1[2])], [pos(d2[0]), pos(d2[2]), pos(d2[1])]);
  assert.deepEqual(pos(d1[2]), pos(alone[0]));
});
