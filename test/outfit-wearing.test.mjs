// Which garments of an outfit can be worn together (VRMX-A §7.2), told before anything is worn: one rule shared by the
// closet and by what makes outfits, what putting garments on in order leaves on, the set a reading keeps, and the
// garments it sets aside. Every reply here is written by hand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slotsClash, displacedBy, slotProblems, emptyCloset } from '../src/closet/index.js';
import { PRESETS, PRESET_IDS, newRecipe, checkRecipe, fromReading, READING_TRIGGERS, STAND_INS, slotOfRecipe, wornAs, cannotWearTogether, wearClashes, wornInOrder, wearableSet, tuckOf, wornOver } from '../src/outfit/index.js';

const SLOTS = ['tops', 'bottoms', 'onepiece', 'outer', 'legwear', 'socks', 'shoes', 'gloves', 'accessory'];
const recipes = (ids) => ids.map((id) => newRecipe(id));
const reading = (kinds) => fromReading({ garments: kinds.map((k) => (typeof k === 'string' ? { kind: k } : k)) });
const codes = (fs) => fs.map((f) => f.code);

// a closet holding one entry for each recipe, in its slot and of its type, with the given ones worn
function closetOf(list, worn = []) {
  const c = emptyCloset();
  c.items = list.map((r, i) => ({ id: `i${i}`, name: r.name, ...wornAs(r), file: `closet/i${i}.vrmxw` }));
  c.worn.items = worn.map((i) => `i${i}`);
  return c;
}

test('one rule says what cannot be worn together, for the closet and for an outfit', () => {
  for (const a of SLOTS) for (const b of SLOTS) {
    const want = (a === b && a !== 'accessory') || (a === 'onepiece' && (b === 'tops' || b === 'bottoms')) || (b === 'onepiece' && (a === 'tops' || a === 'bottoms'));
    assert.equal(slotsClash(a, b), want, `${a} with ${b}`);
    assert.equal(slotsClash(b, a), want);
    // the closet's two readings of it agree: putting b on takes a off, and a list of both has a problem
    const c = emptyCloset();
    c.items = [{ id: 'a', name: 'A', slot: a }, { id: 'b', name: 'B', slot: b }];
    c.worn.items = ['a'];
    assert.deepEqual(displacedBy(c, 'b'), want ? ['a'] : [], `${b} put on over ${a}`);
    assert.equal(slotProblems(c, ['a', 'b']).length > 0, want, `a list of ${a} and ${b}`);
  }
});

test('every pair of presets clashes where the closet would take one off', () => {
  const ids = PRESET_IDS;
  const all = recipes(ids);
  let clashing = 0;
  all.forEach((a, i) => all.forEach((b, j) => {
    const c = closetOf([a, b], [0]);
    const taken = displacedBy(c, 'i1').length === 1;
    assert.equal(cannotWearTogether(a, b), taken, `${ids[i]} then ${ids[j]}`);
    if (taken && i !== j) clashing++;
  }));
  assert.ok(clashing > 0);
  // the ones the plan knew of
  const pair = (x, y) => cannotWearTogether(newRecipe(x), newRecipe(y));
  assert.ok(pair('dress', 'tshirt') && pair('dress', 'shorts') && pair('skirt', 'pants') && pair('tshirt', 'hoodie') && pair('shoes', 'boots') && pair('jacket', 'robe'));
  assert.ok(!pair('dress', 'socks') && !pair('dress', 'apron') && !pair('tshirt', 'jacket') && !pair('beanie', 'glasses') && !pair('dress', 'robe'));
  // legwear (VRMX-A §7.2, D48): under a skirt and under a dress, not with trousers or shorts, one at a time
  assert.ok(!pair('dress', 'leggings') && !pair('skirt', 'leggings') && !pair('leggings', 'socks'));
  assert.ok(pair('pants', 'leggings') && pair('leggings', 'shorts') && pair('leggings', 'leggings'));
  // underwear and swimwear (VRMX-A §7.2, D51b): a top and a bottom, or a suit alone, under anything else
  assert.ok(!pair('bra', 'briefs') && !pair('bandeau', 'boyshorts') && !pair('bra', 'tshirt') && !pair('briefs', 'pants') && !pair('swimsuit', 'dress') && !pair('swimsuit', 'leggings') && !pair('briefs', 'skirt'));
  assert.ok(pair('bra', 'sporttop') && pair('bra', 'bandeau') && pair('briefs', 'boyshorts') && pair('swimsuit', 'bra') && pair('swimsuit', 'briefs') && pair('swimsuit', 'swimsuit'));
});

test('putting garments on in order leaves on what the closet would', () => {
  // a top, a dress, a skirt: the dress takes the top off and the skirt takes the dress off, so only the skirt is on
  const set = recipes(['tshirt', 'dress', 'skirt', 'shoes']);
  assert.deepEqual(wearClashes(set), [[0, 1], [1, 2]]);
  assert.deepEqual(wornInOrder(set), { worn: [2, 3], off: [{ index: 0, by: 1 }, { index: 1, by: 2 }] });
  // the same through the closet's own rule, one put on after another
  for (const ids of [['tshirt', 'dress', 'skirt', 'shoes'], ['dress', 'leggings', 'socks'], ['leggings', 'dress'], ['tshirt', 'pants', 'jacket', 'boots', 'beanie'], ['hoodie', 'tshirt', 'robe', 'jacket']]) {
    const list = recipes(ids);
    const c = closetOf(list);
    list.forEach((_, i) => {
      const gone = displacedBy(c, `i${i}`);
      c.worn.items = [...c.worn.items.filter((w) => !gone.includes(w)), `i${i}`];
    });
    assert.deepEqual(wornInOrder(list).worn.map((i) => `i${i}`), c.worn.items, ids.join(', '));
    const { worn, off } = wornInOrder(list);
    assert.equal(worn.length + off.length, list.length);
  }
  assert.deepEqual(wornInOrder(recipes(['tshirt', 'pants', 'shoes'])), { worn: [0, 1, 2], off: [] });
});

test('the set kept is the largest that can be worn, then one with a dress, then the first named', () => {
  const kept = (ids) => { const { keep, aside } = wearableSet(recipes(ids)); return [keep.map((i) => ids[i]), aside.map((a) => [ids[a.index], a.with.map((i) => ids[i])])]; };
  // the largest: a top and a skirt over the dress read beside them
  assert.deepEqual(kept(['beanie', 'longsleeve', 'dress', 'skirt', 'shoes']), [['beanie', 'longsleeve', 'skirt', 'shoes'], [['dress', ['longsleeve', 'skirt']]]]);
  // as large either way: the dress, whichever was named first
  assert.deepEqual(kept(['longsleeve', 'dress']), [['dress'], [['longsleeve', ['dress']]]]);
  assert.deepEqual(kept(['dress', 'longsleeve']), [['dress'], [['longsleeve', ['dress']]]]);
  assert.deepEqual(kept(['shorts', 'dress', 'apron']), [['dress', 'apron'], [['shorts', ['dress']]]]);
  // no dress: the first named
  assert.deepEqual(kept(['tshirt', 'longsleeve', 'skirt']), [['tshirt', 'skirt'], [['longsleeve', ['tshirt']]]]);
  assert.deepEqual(kept(['skirt', 'shorts']), [['skirt'], [['shorts', ['skirt']]]]);
  assert.deepEqual(kept(['boots', 'shoes', 'jacket', 'robe']), [['boots', 'jacket'], [['shoes', ['boots']], ['robe', ['jacket']]]]);
  // nothing clashes: everything, in order
  assert.deepEqual(kept(['tshirt', 'pants', 'jacket', 'boots', 'beanie', 'glasses', 'belt']), [['tshirt', 'pants', 'jacket', 'boots', 'beanie', 'glasses', 'belt'], []]);
  assert.deepEqual(wearableSet([]), { keep: [], aside: [] });
  // every set kept holds no clash, over all pairs and a spread of triples
  const ids = PRESET_IDS;
  for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) for (const k of [0, 7, 8, 12, 13, 15]) {
    const list = recipes([ids[i], ids[j], ids[k]]);
    const { keep, aside } = wearableSet(list);
    assert.deepEqual(wearClashes(keep.map((x) => list[x])), []);
    assert.equal(keep.length + aside.length, 3);
    for (const a of aside) assert.ok(a.with.length > 0 && a.with.every((w) => keep.includes(w)));
  }
});

test('a reading gives garments that can be worn together, and sets the others aside', () => {
  assert.ok(READING_TRIGGERS.includes('set-aside'));
  // leggings, a dress and a top in one reading: the dress and the top cannot both be worn; the leggings are worn
  // under the dress (VRMX-A §7.2, D48), where before they were made as long socks
  const r = reading([{ kind: 'boots', color: 'brown' }, { kind: 'leggings', color: 'green', pattern: 'stripes', length: 'knee' }, { kind: 'dress', color: 'yellow', length: 'above knee' }, { kind: 'tshirt', color: 'red' }, 'gloves']);
  assert.deepEqual(r.recipes.map((x) => x.preset), ['boots', 'leggings', 'dress', 'gloves']);
  assert.deepEqual(wearClashes(r.recipes), []);
  assert.deepEqual(r.triggers, ['set-aside']);
  assert.deepEqual(codes(r.findings), ['outfit.reading.set-aside']);
  assert.deepEqual(r.findings.map((f) => f.where), ['/garments/3']);
  // leggings read are legwear as they are: at the length, in the colour and the pattern read, with no stand-in
  const tights = r.recipes[1];
  assert.deepEqual(wornAs(tights), { slot: 'legwear', type: 'legwear' });
  assert.equal(tights.look.colors.base, '#3f8f4f');
  assert.equal(tights.look.pattern.type, 'stripes');
  assert.deepEqual(tights.evidence.family, { from: 'reader', how: 'exact', said: 'leggings' });
  assert.deepEqual(tights.evidence['values.length'], { from: 'reader', how: 'bin', said: 'knee' });
  // what was set aside is whole, and says what it could not be worn with
  assert.equal(r.setAside.length, 1);
  assert.equal(r.setAside[0].said, 'tshirt');
  assert.equal(r.setAside[0].where, '/garments/3');
  assert.equal(r.setAside[0].recipe.preset, 'tshirt');
  assert.equal(r.setAside[0].recipe.look.colors.base, '#c0392b');
  assert.deepEqual(r.setAside[0].with.map((k) => r.recipes[k].preset), ['dress']);
  for (const x of [...r.recipes, r.setAside[0].recipe]) assert.deepEqual(checkRecipe(x), []);

  // trousers read beside a skirt are made as leggings, at the trousers' length and in their colour, and the socks
  // named after them are worn too
  const trousers = { kind: 'pants', color: 'navy', length: 'below knee' };
  const alone = reading([trousers]).recipes[0];
  const s = reading(['hoodie', 'skirt', trousers, { kind: 'socks', color: 'pink' }, 'boots']);
  assert.deepEqual(s.recipes.map((x) => x.preset), ['hoodie', 'skirt', 'leggings', 'socks', 'boots']);
  assert.deepEqual(wearClashes(s.recipes), []);
  assert.deepEqual([alone.style, wornAs(alone).type, wornAs(s.recipes[2]).type], ['trousers', 'pants', 'legwear']);
  assert.ok(alone.values.length > 0.5 && alone.values.length < 0.9);
  assert.equal(s.recipes[2].values.length, alone.values.length);
  assert.deepEqual(s.recipes[2].evidence['values.length'], { from: 'reader', how: 'bin', said: 'below knee' });
  assert.equal(s.recipes[2].look.colors.base, '#1f2f55');
  assert.deepEqual(s.recipes[2].evidence.family, { from: 'reader', how: 'guess', said: 'pants' });
  assert.deepEqual(s.setAside, []);
  assert.deepEqual(codes(s.findings), ['outfit.reading.stand-in']);
  assert.match(s.findings[0].message, /^"pants" cannot be worn with a skirt \(VRMX-A §7\.2\); it was made as leggings, which are worn under one$/);
  assert.deepEqual(checkRecipe(s.recipes[2]), []);
  // with no length read they are the trousers' own length; and beside a top and a dress the tie keeps the dress, as
  // it did when they were made as long socks
  const d = reading(['dress', 'pants']);
  assert.deepEqual([d.recipes.map((x) => x.preset), d.recipes[1].values.length], [['dress', 'leggings'], PRESETS.pants.values.length]);
  assert.deepEqual(d.recipes[1].evidence['values.length'], { from: 'reader', how: 'guess', said: 'pants' });
  const w = reading(['tshirt', 'pants', 'dress']);
  assert.deepEqual([w.recipes.map((x) => x.preset), w.setAside.map((a) => a.said)], [['leggings', 'dress'], ['tshirt']]);

  // shorts read beside a skirt: leggings at the shorts' length, since all three can then be worn
  const t = reading(['tshirt', 'skirt', 'shorts']);
  assert.deepEqual(t.recipes.map((x) => x.preset), ['tshirt', 'skirt', 'leggings']);
  assert.equal(t.recipes[2].values.length, PRESETS.shorts.values.length);
  assert.deepEqual(t.setAside, []);
  assert.deepEqual(codes(t.findings), ['outfit.reading.stand-in']);
  assert.deepEqual(reading(['dress', 'shorts']).recipes.map((x) => x.preset), ['dress', 'leggings']);
  // but beside a top and a dress nothing more could be worn, so they stay shorts and the dress is set aside
  const v = reading(['tshirt', 'shorts', 'dress']);
  assert.deepEqual([v.recipes.map((x) => x.preset), v.setAside.map((a) => a.said), codes(v.findings)], [['tshirt', 'shorts'], ['dress'], ['outfit.reading.set-aside']]);
  // legs with no skirt or dress stay what they were read as
  assert.deepEqual(reading(['tshirt', 'leggings', 'socks']).recipes.map((x) => x.preset), ['tshirt', 'leggings', 'socks']);
  assert.deepEqual(reading(['tshirt', 'pants']).recipes.map((x) => x.preset), ['tshirt', 'pants']);
  assert.deepEqual(reading(['tshirt', 'shorts']).recipes.map((x) => x.preset), ['tshirt', 'shorts']);
  assert.deepEqual(Object.entries(STAND_INS).map(([k, v]) => [k, v.preset, v.when]), [['pants', 'leggings', 'always'], ['shorts', 'leggings', 'more']]);

  // two tops: both are kept, the second named made to go over the first (VRMX-A D49), and nothing set aside
  const u = reading(['tshirt', 'longsleeve', 'skirt']);
  assert.deepEqual(u.recipes.map((x) => x.preset), ['tshirt', 'longsleeve', 'skirt']);
  assert.deepEqual(u.recipes.map((x) => x.values.overTop ?? null), [null, 'yes', null]);
  // and worn out: over the skirt, the top under it tucked in (a cardigan read with a skirt is not tucked into it)
  assert.deepEqual(u.recipes.map((x) => x.values.tuck ?? null), [null, 'out', null]);
  assert.deepEqual([tuckOf(u.recipes, 0).lies, tuckOf(u.recipes, 1).lies], ['in', 'out']);
  assert.ok(wornOver(u.recipes)[1].includes(2) && wornOver(u.recipes)[2].includes(0));
  assert.deepEqual(wearClashes(u.recipes), []);
  assert.deepEqual(u.setAside, []);
  assert.deepEqual(codes(u.findings), ['outfit.reading.over-top']);
  // three tops: the last named goes over, and of the other two the first stays and the second is set aside
  const three = reading(['tshirt', 'longsleeve', 'hoodie']);
  assert.deepEqual(three.recipes.map((x) => x.preset), ['tshirt', 'hoodie']);
  assert.deepEqual(three.setAside.map((a) => a.said), ['longsleeve']);
  assert.deepEqual(three.triggers, ['set-aside']);
});

test('a reading with nothing that clashes is what it was', () => {
  for (const kinds of [['tshirt', 'pants', 'beanie', 'shoes'], ['dress', 'socks', 'boots', 'apron', 'choker'], ['hoodie', 'shorts', 'jacket', 'gloves', 'glasses'], ['robe', 'witchhat'], ['leggings', 'crop'], PRESET_IDS.filter((id) => ['accessory'].includes(slotOfRecipe(newRecipe(id))))]) {
    const r = reading(kinds);
    assert.deepEqual(r.recipes.map((x) => x.preset), kinds);
    assert.deepEqual(r.setAside, []);
    assert.deepEqual(r.triggers, []);
    assert.deepEqual(r.findings, []);
    // each is the recipe its kind alone would give
    r.recipes.forEach((x, i) => assert.deepEqual(x, reading([kinds[i]]).recipes[0]));
  }
  assert.deepEqual(fromReading('no JSON here').setAside, []);
});

test('whatever a reading holds, what it keeps can be worn and nothing is lost', () => {
  const asked = PRESET_IDS.slice(0, 21);
  let sets = 0;
  for (const a of asked) for (const b of asked) for (const c of ['', 'dress', 'skirt', 'socks', 'tshirt', 'pants']) {
    const kinds = [a, b, c].filter(Boolean);
    const r = reading(kinds.map((k, i) => ({ kind: k, color: ['red', 'navy', 'white'][i] })));
    assert.deepEqual(wearClashes(r.recipes), [], kinds.join(', '));
    const repeats = r.findings.filter((f) => f.code === 'outfit.reading.repeat').length;
    assert.equal(r.recipes.length + r.setAside.length + repeats, kinds.length, kinds.join(', '));
    assert.equal(r.triggers.includes('set-aside'), r.setAside.length > 0);
    for (const s of r.setAside) assert.ok(s.with.length && s.with.every((k) => cannotWearTogether(s.recipe, r.recipes[k])), kinds.join(', '));
    sets++;
  }
  assert.equal(sets, 21 * 21 * 6);
});
