// The outfit recipe (src/outfit; vrmx-studio Docs/plans/OUTFIT-PLAN.md §3.2 and step 3 slice 1): the families and
// presets, checkRecipe and the schema, the first generator's garments to recipes and back, the length and sleeve
// conversions against step 2's measured meshes, and the reader adapter on replies of the measured kind.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Validator } from '@cfworker/json-schema';
import {
  FIELDS, FAMILIES, FAMILY_NAMES, ITEM_TYPE_OF, itemTypeOf, PRESETS, PRESET_IDS, RECIPE_SCHEMA, LEGACY_KINDS,
  newRecipe, restyle, checkRecipe, fromLegacy, toLegacy, fieldsOf,
  outfitLandmarks, SPEC_LANDMARKS, lengthSpan, hemHeight, lengthForHeight, lengthBin, binHeight, LENGTH_BINS, measuresTop,
  sleeveEnd, sleeveForEnd, sleeveBin, sleeveForBin, SLEEVE_BINS,
  fromReading, replyJson, secondColour, clothColours, SECOND_TWENTIETHS, COLOUR_NAMES, needsBake,
} from '../src/outfit/index.js';
import { ITEM_TYPES, SLOTS } from '../src/vocab.js';
import { specRig } from '../src/import/onSpec.js';
import { specVrm, noSpec } from './helpers.mjs';

const TRUTH = JSON.parse(readFileSync(new URL('./data/outfit-step2-truth.json', import.meta.url)));
const codes = (f) => f.map((x) => x.code).sort();

test('every family has a default style, and every style uses only known values', () => {
  assert.deepEqual(FAMILY_NAMES, ['top', 'outer', 'dress', 'apron', 'skirt', 'legs', 'socks', 'footwear', 'gloves', 'headwear', 'neckwear', 'eyewear', 'tail', 'inner', 'wrap']);
  for (const [name, f] of Object.entries(FAMILIES)) {
    assert.ok(f.styles[f.style], `${name}'s default style`);
    for (const s of Object.values(f.styles)) for (const k of s.fields) assert.ok(FIELDS[k], `${name}: ${k}`);
  }
});

test('the family-to-item-type map names VRMX-W types and VRMX-A slots, and says where it is open', () => {
  for (const [family, m] of Object.entries(ITEM_TYPE_OF)) {
    if (m.type === null) { assert.ok(m.open, family); continue; }
    assert.ok(ITEM_TYPES[m.type], `${family}: ${m.type}`);
    assert.equal(ITEM_TYPES[m.type].slot, m.slot, family);
    assert.ok(SLOTS.includes(m.slot));
  }
  // (legs were open while leggings shared `bottoms` with a skirt; they are legwear now, VRMX-A §7.2, D48)
  assert.deepEqual(Object.keys(ITEM_TYPE_OF).filter((k) => ITEM_TYPE_OF[k].open).sort(), ['outer']);
  // underwear and swimwear (VRMX-W §6, W51): a top and a bandeau are innerTop, a bottom innerBottom, a suit innerSuit
  assert.deepEqual(['top', 'bandeau', 'brief', 'suit'].map((st) => itemTypeOf('inner', st).type), ['innerTop', 'innerTop', 'innerBottom', 'innerSuit']);
  assert.deepEqual([itemTypeOf('legs', 'leggings').type, itemTypeOf('legs', 'leggings').slot, itemTypeOf('legs', 'trousers').type, itemTypeOf('legs', 'trousers').slot], ['legwear', 'legwear', 'pants', 'bottoms']);
});

test('all the presets make recipes that check clean, and the schema alone agrees', () => {
  // the first generator's 21, and the accessories since: a choker and four bands, a tie and two bows, two pairs of
  // ears and three tails, a pleated skirt, a cardigan, six of underwear and swimwear, and a long robe
  assert.equal(PRESET_IDS.length, 46);
  const v = new Validator(JSON.parse(JSON.stringify(RECIPE_SCHEMA)), '2020-12', false);
  for (const id of PRESET_IDS) {
    const r = newRecipe(id);
    assert.equal(r.preset, id);
    // a new recipe holds every value its style uses but the optional ones (a collar, cuffs), held once they are set
    // (and an optional one its preset sets: a garter's side)
    assert.deepEqual(Object.keys(r.values).sort(), fieldsOf(r.family, r.style).filter((k) => !FIELDS[k].optional || k in PRESETS[id].values).sort(), id);
    assert.deepEqual(checkRecipe(r), [], id);
    assert.ok(v.validate(r).valid, id);
  }
  for (const family of FAMILY_NAMES) {
    const r = newRecipe(family);
    assert.equal(r.family, family);
    assert.equal(r.preset, PRESETS[family] ? family : null); // a name both a preset and a family is the preset
    assert.equal(r.style, FAMILIES[family].style);
    assert.deepEqual(checkRecipe(r), [], family);
  }
});

test('checkRecipe says in words what is wrong', () => {
  assert.deepEqual(codes(checkRecipe({ ...newRecipe('top'), family: 'cape' })), ['outfit.family']);
  assert.deepEqual(codes(checkRecipe({ ...newRecipe('top'), style: 'robe' })), ['outfit.style']);
  const r = newRecipe('shirt');
  r.values.rise = 0.5;
  r.values.fit = 1.5;
  delete r.values.sleeve;
  r.values.neckline = 'collar';
  assert.deepEqual(codes(checkRecipe(r)), ['outfit.value-missing', 'outfit.value-range', 'outfit.value-range', 'outfit.value-unused']);
  const s = newRecipe('skirt');
  s.values.pleats = 5;
  assert.deepEqual(codes(checkRecipe(s)), ['outfit.value-range']);
  const c = newRecipe('skirt');
  c.look.colors.base = 'red';
  c.evidence['values.length'] = { from: 'guesswork' };
  const f = checkRecipe(c, { where: 'outfit/0' });
  assert.ok(f.length >= 2 && f.every((x) => x.code === 'outfit.schema' && x.where.startsWith('outfit/0')));
  assert.ok(f.some((x) => x.where === 'outfit/0/look/colors/base'));
  assert.ok(f.some((x) => x.where === 'outfit/0/evidence/values.length/from'));
  assert.deepEqual(codes(checkRecipe(null)), ['outfit.recipe']);
});

test('newRecipe lays changes over a preset; restyle keeps the shared values', () => {
  const r = newRecipe('tshirt', { values: { length: 0.5 }, look: { colors: { base: '#112233' } }, name: 'Mine' });
  assert.equal(r.values.length, 0.5);
  assert.equal(r.values.sleeve, PRESETS.tshirt.values.sleeve);
  assert.equal(r.look.colors.base, '#112233');
  assert.equal(r.look.colors.trim, PRESETS.tshirt.look.colors.trim);
  assert.equal(r.name, 'Mine');
  const t = restyle(r, 'straps');
  assert.equal(t.values.length, 0.5);
  assert.equal(t.values.sleeve, undefined);
  assert.deepEqual(checkRecipe(t), []);
  assert.throws(() => newRecipe('cape'), /no preset or family/);
  assert.throws(() => restyle(r, 'robe'), /no style/);
});

test('the first generator\'s 21 kinds go to recipes and back without loss, building by family and style', () => {
  // the kind each family and style builds as; kinds built the same way share it
  const builds = { tshirt: 'tshirt', longsleeve: 'tshirt', shirt: 'tshirt', crop: 'tshirt', tank: 'tank', hoodie: 'hoodie', jacket: 'jacket', robe: 'robe', dress: 'dress', apron: 'apron', pants: 'pants', shorts: 'pants', leggings: 'leggings', skirt: 'skirt', socks: 'socks', shoes: 'shoes', boots: 'boots', gloves: 'gloves', beanie: 'beanie', witchhat: 'witchhat', headband: 'headband' };
  assert.deepEqual(Object.keys(builds).sort(), Object.keys(LEGACY_KINDS).sort());
  assert.equal(Object.keys(LEGACY_KINDS).length, 21);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const kind of Object.keys(LEGACY_KINDS)) {
    for (let n = 0; n < 5; n++) {
      // a garment as the first generator holds it: every value at the top level, its kind's own randomised
      const g = { ...toLegacy(newRecipe(kind)), kind };
      for (const k of fieldsOf(LEGACY_KINDS[kind].family, LEGACY_KINDS[kind].style)) {
        const f = FIELDS[k];
        if (f.optional) continue; // a collar and cuffs came after the first generator
        g[k] = f.type === 'enum' ? f.values[Math.floor(rnd() * f.values.length)] : f.type === 'integer' ? 2 * Math.floor(rnd() * 13) : Math.round(rnd() * 1000) / 1000;
      }
      g.colors.base = '#a1b2c3';
      g.pattern = { type: 'dots', scale: 1.5, imageId: null };
      const r = fromLegacy(g);
      assert.deepEqual(checkRecipe(r), [], kind);
      assert.equal(r.preset, kind);
      // shorts never flare in the first generator; as trousers they say so with flare 0
      assert.deepEqual(toLegacy(r), { ...g, kind: builds[kind], ...(kind === 'shorts' ? { flare: 0 } : {}) }, kind);
    }
    assert.equal(toLegacy(newRecipe(kind)).kind, builds[kind]);
  }
  // what came after the first generator is none of its kinds
  // (but a pleated skirt, which is a skirt to it, and a long robe, a robe)
  for (const id of PRESET_IDS) if (!LEGACY_KINDS[id]) assert.equal(toLegacy(newRecipe(id)).kind, id === 'pleated' ? 'skirt' : id === 'longrobe' ? 'robe' : null, id);
  assert.throws(() => fromLegacy({ kind: 'choker' }), /no kind/);
  assert.equal(toLegacy(newRecipe('legs')).kind, 'pants');
  assert.equal(toLegacy(restyle(newRecipe('shorts'), 'leggings')).kind, 'leggings');
  assert.equal(toLegacy(newRecipe('headwear', { style: 'witchHat' })).kind, 'witchhat');
});

test('outfit landmarks from Spec\'s joints are the ones the first generator measured', { skip: noSpec }, () => {
  const rig = specRig(specVrm());
  const joints = {};
  for (const b of ['neck', 'head', 'leftUpperArm', 'chest', 'upperChest', 'spine', 'hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'leftLowerArm', 'leftHand']) joints[b] = rig.at(b);
  const L = outfitLandmarks(joints);
  for (const [k, v] of Object.entries(SPEC_LANDMARKS)) assert.ok(Math.abs(L[k] - v) < 1e-4, k);
  for (const r of TRUTH.renders) for (const [k, v] of Object.entries(r.landmarks)) assert.ok(Math.abs(SPEC_LANDMARKS[k] - v) < 1e-4, `${r.name} ${k}`);
});

// What the first generator's lathe weights did to a hem (found 2026-12-08): below the knee a ring vertex gets five
// bone weights (hips, both upper legs, both lower legs); it kept the four largest but divided by the sum of all five,
// so they summed to less than 1 and the skinned hem shrank toward the origin, lower and narrower. → the lowest y.
function shrunkLatheHem(rec, L, hemY) {
  const lerp = (a, b, x) => a + (b - a) * x, cl = (x) => Math.max(0, Math.min(1, x));
  const smooth = (e0, e1, x) => { const u = cl((x - e0) / (e1 - e0)); return u * u * (3 - 2 * u); };
  const topY = rec.family === 'skirt' ? lerp(L.highHipY - 0.01, L.waistY + 0.01, rec.values.rise) : L.waistY - 0.005;
  const drop = topY - hemY, hipsW = 1 - smooth(0, 0.3, drop) * 0.75, legW = 1 - hipsW;
  const lowW = hemY < L.kneeY ? smooth(0, 0.15, L.kneeY - hemY) * 0.5 : 0;
  let low = Infinity;
  for (let a = 0; a <= 64; a++) {
    const side = Math.cos((a / 64) * Math.PI * 2);
    const w = [hipsW, legW * (1 - lowW) * (1 + side) / 2, legW * (1 - lowW) * (1 - side) / 2];
    if (lowW > 0) w.push(legW * lowW * (1 + side) / 2, legW * lowW * (1 - side) / 2);
    const kept = w.slice().sort((p, q) => q - p).slice(0, 4).reduce((t, x) => t + x, 0) / w.reduce((t, x) => t + x, 0);
    low = Math.min(low, kept * hemY);
  }
  return low;
}

test('a recipe\'s hem height matches the hem measured on step 2\'s meshes', () => {
  // Shell garments: within 8 mm, but loose tops and jackets, whose ease lowers the hem (up to 19 mm). Lathe garments
  // (skirts, dresses, robes): the formula's hem, shrunk by the first generator's weights, is the measured one to 1 mm
  // (up to 66 mm below the formula past the knee). Our builders keep weights that sum to 1, so their hem is the formula's.
  let shell = 0, lathe = 0;
  for (const r of TRUTH.renders) {
    for (const g of r.garments) {
      const rec = newRecipe(g.kind, { values: g.values });
      const h = hemHeight(rec, r.landmarks);
      if (h === null) continue;
      const measured = measuresTop(rec.family) ? g.topY : g.hemY;
      const d = h - measured;
      const isLathe = FAMILIES[rec.family].styles[rec.style].builder !== 'shell';
      if (isLathe) { lathe++; assert.ok(Math.abs(shrunkLatheHem(rec, r.landmarks, h) - measured) < 0.001, `${r.name} ${g.kind} ${d}`); continue; }
      shell++;
      const loose = rec.style === 'loose' || rec.style === 'jacket';
      assert.ok(Math.abs(d) < (loose ? 0.02 : 0.009), `${r.name} ${g.kind} ${d}`);
      // and back: the measured hem gives the recipe's length
      const back = lengthForHeight(rec.family, rec.style, measured, r.landmarks);
      const [a, b] = lengthSpan(rec.family, rec.style, r.landmarks);
      assert.ok(Math.abs(back - rec.values.length) * Math.abs(b - a) < (loose ? 0.02 : 0.009), `${r.name} ${g.kind} length ${back}`);
    }
  }
  assert.ok(shell >= 90 && lathe >= 15, `${shell} shell, ${lathe} lathe`);
});

test('length bins: every bin\'s middle height falls in that bin, and the step 2 truth bins come back', () => {
  for (const b of LENGTH_BINS) assert.equal(lengthBin(binHeight(b)), b);
  let n = 0;
  for (const r of TRUTH.renders) for (const g of r.garments) {
    if (!g.length || ['socks', 'boots'].includes(g.kind)) continue;
    assert.equal(lengthBin(g.hemY, r.landmarks), g.length, `${r.name} ${g.kind}`);
    n++;
  }
  assert.ok(n > 60);
});

test('sleeves: the end along the arm, its bin, and the bin\'s middle value', () => {
  for (const b of SLEEVE_BINS) {
    const v = sleeveForBin(b);
    if (b === 'none') { assert.equal(v, 0); continue; }
    assert.equal(sleeveBin(sleeveEnd(v)), b, b);
  }
  assert.equal(sleeveEnd(0.02), 0);
  assert.ok(Math.abs(sleeveForEnd(sleeveEnd(0.6)) - 0.6) < 1e-9);
  // on step 2's tops and jackets without a bell, the measured farthest point is the sleeve's end: within 3 mm, or
  // 20 mm for loose tops and jackets, whose ease stands the cuff off the arm
  let n = 0;
  for (const r of TRUTH.renders) for (const g of r.garments) {
    const rec = newRecipe(g.kind, { values: g.values });
    if (!['top', 'outer'].includes(rec.family) || rec.style === 'robe' || !(rec.values.sleeve > 0.02)) continue;
    const loose = rec.style === 'loose' || rec.style === 'jacket';
    assert.ok(Math.abs(g.xmax - sleeveEnd(rec.values.sleeve, r.landmarks)) < (loose ? 0.02 : 0.003), `${r.name} ${g.kind} ${g.xmax}`);
    n++;
  }
  assert.ok(n >= 15, `${n} sleeves`);
});

// A reply of the kind Mage-VL gave through Gaea to the measured question (step 2), written here by hand.
const REPLY = '```json\n' + JSON.stringify({ garments: [
  { kind: 'tshirt', color: 'orange', pattern: 'stripes', length: 'hip', sleeve: 'short', neckline: 'crew' },
  { kind: 'pants', color: 'navy', pattern: 'dots', length: 'below knee', sleeve: 'n/a', neckline: 'n/a' },
  { kind: 'beanie', color: 'orange', pattern: 'none', length: 'n/a', sleeve: 'n/a', neckline: 'n/a' },
  { kind: 'shoes', color: 'white', pattern: 'none', length: 'n/a', sleeve: 'n/a', neckline: 'n/a' },
] }, null, 1) + '\n```';

test('a reader\'s answer becomes recipes, with evidence saying how far to trust each field', () => {
  const { recipes, triggers, findings } = fromReading(REPLY);
  assert.deepEqual(triggers, []);
  assert.deepEqual(findings, []);
  assert.deepEqual(recipes.map((r) => [r.family, r.style, r.preset]), [['top', 'regular', 'tshirt'], ['legs', 'trousers', 'pants'], ['headwear', 'beanie', 'beanie'], ['footwear', 'shoe', 'shoes']]);
  const [top, legs, hat, shoes] = recipes;
  assert.equal(top.look.colors.base, '#e67e22');
  assert.equal(top.look.pattern.type, 'stripes');
  assert.equal(lengthBin(hemHeight(top)), 'hip');
  assert.equal(sleeveBin(sleeveEnd(top.values.sleeve)), 'short');
  assert.equal(top.values.neckline, 'crew');
  assert.deepEqual(top.evidence['values.length'], { from: 'reader', how: 'bin', said: 'hip' });
  assert.deepEqual(top.evidence['values.sleeve'], { from: 'reader', how: 'guess', said: 'short' });
  assert.deepEqual(top.evidence['values.neckline'], { from: 'reader', how: 'guess', said: 'crew' });
  assert.deepEqual(top.evidence['look.colors.base'], { from: 'reader', how: 'bin', said: 'orange' });
  assert.deepEqual(top.evidence.style, { from: 'reader', how: 'guess', said: 'tshirt' });
  assert.equal(lengthBin(hemHeight(legs)), 'below knee');
  assert.equal(hat.values.length, PRESETS.beanie.values.length); // n/a keeps the preset
  assert.equal(hat.evidence['values.length'], undefined);
  assert.equal(shoes.look.colors.base, '#f5f5f5');
  for (const r of recipes) assert.deepEqual(checkRecipe(r), []);
});

test('the reader adapter raises the triggers Claude\'s help is offered on', () => {
  const none = fromReading('I see a person in a red dress.');
  assert.deepEqual(none.triggers, ['no-json']);
  assert.equal(none.recipes.length, 0);

  // a bare list, with the question's glosses echoed back and each garment repeated (seen from LFM3 in step 2)
  const bare = fromReading(JSON.stringify([
    { kind: 'tank (tank top)', color: 'white', pattern: 'none', length: 'hip' },
    { kind: 'skirt', color: 'navy', pattern: 'plaid', length: 'knee' },
    { kind: 'skirt', color: 'navy', pattern: 'plaid', length: 'knee' },
  ]));
  assert.deepEqual(bare.triggers, ['wrong-shape']);
  assert.deepEqual(bare.recipes.map((r) => [r.family, r.style]), [['top', 'straps'], ['skirt', 'basic']]);
  assert.deepEqual(codes(bare.findings), ['outfit.reading.repeat', 'outfit.reading.wrong-shape']);
  assert.equal(lengthBin(hemHeight(bare.recipes[1])), 'knee');
  // "above waist" is not trusted for a top (most hip-length tops were read so in step 2): the preset's length stays
  // (each in a reading of its own: two tops read together are not the same garments, the second is made to go over
  // the first, VRMX-A D49)
  const above = fromReading({ garments: [{ kind: 'shirt', color: 'white', length: 'above waist' }] });
  assert.equal(above.recipes[0].values.length, PRESETS.shirt.values.length);
  assert.deepEqual(above.recipes[0].evidence['values.length'], { from: 'preset', how: 'guess', said: 'above waist' });
  assert.deepEqual(codes(above.findings), ['outfit.reading.length-kept']);
  const crop = fromReading({ garments: [{ kind: 'crop', color: 'pink', length: 'above waist' }] });
  assert.equal(lengthBin(hemHeight(crop.recipes[0])), 'above waist');
  assert.deepEqual(codes(crop.findings), ['outfit.reading.length-kept']);
  // read together, both are kept: the crop top, named later, is made to go over the shirt (VRMX-A D49), worn out, and
  // is otherwise as read alone
  const both = fromReading({ garments: [{ kind: 'shirt', color: 'white', length: 'above waist' }, { kind: 'crop', color: 'pink', length: 'above waist' }] });
  assert.deepEqual(both.recipes[0], above.recipes[0]);
  assert.equal(both.recipes[1].values.overTop, 'yes');
  assert.equal(both.recipes[1].values.tuck, 'out');
  const { overTop, tuck, ...cropValues } = both.recipes[1].values;
  assert.deepEqual(cropValues, crop.recipes[0].values);
  assert.deepEqual(both.setAside, []);
  assert.deepEqual(codes(both.findings), ['outfit.reading.length-kept', 'outfit.reading.length-kept', 'outfit.reading.over-top']);

  // wrappers, one garment each
  const wrapped = fromReading({ garments: [{ garments: [{ kind: 'boots', color: 'brown', length: 'knee' }] }] });
  assert.ok(wrapped.triggers.includes('wrong-shape'));
  assert.equal(wrapped.recipes[0].style, 'boot');

  // outside the vocabulary, and a family named directly
  const odd = fromReading({ garments: [{ kind: 'scarf', color: 'red' }, { kind: 'Headwear', color: 'teal' }] });
  assert.deepEqual(odd.triggers, ['out-of-vocabulary']);
  assert.deepEqual(odd.recipes.map((r) => [r.family, r.preset]), [['headwear', null]]);
  assert.ok(odd.findings.some((f) => f.code === 'outfit.reading.colour'));
});

// The second colour of each colour a reader can name: the rule's whole output, written out (Docs: the 13 rows).
const SECOND = {
  black: '#6a6a6a', white: '#9f9f9f', grey: '#5a5a5a', red: '#d67e75', pink: '#9c5d72', orange: '#955216', yellow: '#9d7f0a',
  green: '#82b68d', blue: '#81aadc', navy: '#6d7891', purple: '#9f82c1', brown: '#9f897a', beige: '#8c816a',
};

test('a garment whose colour was read takes its trim and second colours from that colour', () => {
  assert.equal(SECOND_TWENTIETHS, 7);
  assert.deepEqual(Object.fromEntries(Object.entries(COLOUR_NAMES).map(([name, hex]) => [name, secondColour(hex)])), SECOND);
  // darker for a light cloth, lighter for a dark one, and never the cloth's own colour
  assert.equal(secondColour('#ffffff'), '#a6a6a6');
  assert.equal(secondColour('#000000'), '#595959');
  for (const hex of Object.values(COLOUR_NAMES)) assert.notEqual(secondColour(hex), hex);

  const before = JSON.stringify(PRESETS);
  for (const id of PRESET_IDS) {
    for (const [name, base] of Object.entries(COLOUR_NAMES)) {
      const [r] = fromReading({ garments: [{ kind: id, color: name }] }).recipes;
      const own = PRESETS[id].look, said = { from: 'reader', how: 'guess', said: name };
      assert.equal(r.look.colors.base, base);
      assert.equal(r.look.colors.trim, base, `${id} ${name}: trim in the cloth's colour`);
      assert.equal(r.look.colors.pattern, SECOND[name]);
      assert.equal(r.look.colors.lining, own.colors.lining ? SECOND[name] : undefined);
      assert.deepEqual(r.look.closure ?? null, own.closure ? { type: own.closure.type, color: SECOND[name] } : null);
      // what is not a colour stays the preset's
      assert.equal(r.look.trimWidth, own.trimWidth);
      assert.equal(r.look.pattern.type, own.pattern.type);
      assert.deepEqual(r.evidence['look.colors.trim'], said);
      assert.deepEqual(r.evidence['look.colors.pattern'], said);
      assert.deepEqual(r.evidence['look.colors.lining'], own.colors.lining ? said : undefined);
      assert.deepEqual(r.evidence['look.closure.color'], own.closure ? said : undefined);
      assert.deepEqual(checkRecipe(r), []);
    }
  }
  assert.equal(JSON.stringify(PRESETS), before, 'a reading leaves the presets as they were');

  // no colour read, or a name the recipe does not know: the preset's look, whole
  for (const id of PRESET_IDS) {
    for (const g of [{ kind: id }, { kind: id, color: 'teal' }, { kind: id, pattern: 'stripes' }]) {
      const [r] = fromReading({ garments: [g] }).recipes;
      assert.deepEqual(r.look.colors, newRecipe(id).look.colors, `${id} ${JSON.stringify(g)}`);
      assert.deepEqual(r.look.closure, newRecipe(id).look.closure);
      assert.equal(Object.keys(r.evidence).some((k) => /^look\.(colors|closure)/.test(k)), false);
    }
  }

  // a plain garment that was read needs no texture; one with a pattern, or painted buttons, still does
  const plain = (kind) => fromReading({ garments: [{ kind, color: 'beige', pattern: 'none' }] }).recipes[0].look;
  assert.equal(needsBake(newRecipe('hoodie').look), true); // the preset's own darker ribbing
  assert.equal(needsBake(plain('hoodie')), false);
  assert.equal(needsBake(plain('socks')), false);
  assert.equal(needsBake(plain('shirt')), true); // its buttons, in the second colour
  assert.equal(needsBake(fromReading({ garments: [{ kind: 'skirt', color: 'navy' }] }).recipes[0].look), true); // the preset's plaid, navy on navy

  // a stand-in is a garment that was read too (trousers read beside a dress, made as leggings): black tights keep
  // their own colours
  const worn = fromReading({ garments: [{ kind: 'dress', color: 'red' }, { kind: 'pants', color: 'black', pattern: 'knit' }] });
  const tights = worn.recipes.find((r) => r.preset === 'leggings');
  assert.deepEqual(worn.findings.map((f) => f.code), ['outfit.reading.stand-in']);
  assert.deepEqual(tights.look.colors, { base: '#1a1a1a', pattern: '#6a6a6a', trim: '#1a1a1a' });
  assert.equal(tights.look.pattern.type, 'knit');
  // and so is a garment set aside (a hoodie read beside a dress: a onepiece takes any top's place)
  const two = fromReading({ garments: [{ kind: 'dress', color: 'red' }, { kind: 'hoodie', color: 'beige' }] });
  assert.equal(two.setAside[0].recipe.look.colors.trim, '#d8c7a3');

  // clothColours on a look of one's own: the paths it set
  const look = newRecipe('robe').look;
  assert.deepEqual(clothColours(look), ['look.colors.trim', 'look.colors.pattern', 'look.colors.lining']);
  assert.deepEqual(look.colors, { base: '#4a5a3c', pattern: secondColour('#4a5a3c'), trim: '#4a5a3c', lining: secondColour('#4a5a3c') });
});

test('replyJson finds the JSON in a fenced or wordy reply', () => {
  assert.deepEqual(replyJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(replyJson('Here it is: {"a":[1,2]} — done.'), { a: [1, 2] });
  assert.deepEqual(replyJson('[1,2]'), [1, 2]);
  assert.equal(replyJson('no json here'), null);
  assert.equal(replyJson(undefined), null);
});
