// A picture reader's answer → recipes. The reader is asked in the first generator's 21 garment names (the question
// whose scores are measured) and answers with a list of garments, each with a colour, a pattern and three coarse
// bins (length, sleeve, neckline). Each garment becomes a recipe from its preset with the answer laid over it, and
// the evidence says how far to trust each field: a length is only a bin, a sleeve or a neckline only a first guess.
//
// What can't be read is reported as a trigger, the cases where Claude's help is offered: no JSON, JSON in the wrong
// shape, a garment outside the vocabulary, and a garment set aside.
//
// The recipes a reading gives can be worn together (./wearing.js; VRMX-A §7.2: one item in a slot, a dress with no top
// and no trousers, legwear under a skirt or a dress). A reader can name what cannot be worn so, and what is not there,
// so: trousers and shorts read beside a skirt or a dress are made as leggings, which are worn under one (STAND_INS),
// the largest set that can be worn is kept, and every other garment is set aside with what it could not be worn
// with, never dropped.
//
// A reader names one colour for a garment and nothing else of its look. A preset's trim, pattern colour, lining and
// buttons were chosen for the preset's own cloth, so on a garment whose colour was read they are taken from the
// colour read (clothColours): trim in the cloth's colour, and one tone of it for the rest. A garment whose colour
// was not read keeps its preset's look whole.

import { FIELDS, FAMILIES, PATTERN_TYPES, fieldsOf } from './families.js';
import { PRESETS, COLOUR_NAMES } from './presets.js';
import { newRecipe, checkRecipe } from './recipe.js';
import { SPEC_LANDMARKS, LENGTH_BINS, SLEEVE_BINS, binHeight, lengthForHeight, sleeveForBin } from './levels.js';
import { wearableSet } from './wearing.js';

/**
 * Length bins not written into a family's length, because the reader gives them wrongly more often than not.
 * Measured in step 2 (OUTFIT-PLAN §9): Mage-VL called 14 of 21 hip-length tops "above waist", which would make them
 * crop tops. A crop top read as such takes its own preset's length.
 */
export const UNTRUSTED_BINS = Object.freeze({ top: Object.freeze(['above waist']) });

/**
 * The question a picture reader is asked, whose reply `fromReading` takes: one ask for a picture of one figure. It is
 * the question the scores were measured with, byte for byte, so it is changed only together with a new measure. A
 * garment name it glosses ("tank (tank top)") may come back with its gloss; `fromReading` takes both.
 */
export const READING_QUESTION = `${[
  'This picture shows a figure wearing an outfit. List every garment and accessory you can see, as JSON only, no other text, in exactly this shape:',
  '{"garments":[{"kind":"...","color":"...","pattern":"...","length":"...","sleeve":"...","neckline":"..."}]}',
  '',
  'kind, one of:',
  'tshirt (T-shirt), longsleeve (long-sleeved top), shirt (button-up shirt), tank (tank top), crop (crop top), hoodie (sweatshirt), jacket (jacket, open at the front), robe (long hooded robe), dress, apron, pants (trousers), shorts, leggings (leggings or tights), skirt, socks (socks or stockings), shoes, boots, gloves, beanie, witchhat (tall pointed hat), headband (frilled headband)',
  'color (the main colour), one of: black, white, grey, red, pink, orange, yellow, green, blue, navy, purple, brown, beige',
  'pattern, one of: none, stripes, plaid, dots, knit, denim, camo',
  'length (where the hem ends; for socks and boots, where the top ends), one of: above waist, hip, above knee, knee, below knee, ankle, n/a',
  'sleeve, one of: none, short, elbow, long, n/a',
  'neckline, one of: crew, v, scoop, boat, turtle, n/a',
  'Use n/a where a field does not apply. List each garment once.',
  'Look from head to feet and include every item: hat or headband, top, outer layer, dress or apron, bottoms, leggings or tights, socks, shoes or boots, gloves. Most outfits have 3 to 6 items.',
].join('\n')}\n`;

/** The triggers a reading can raise. */
export const READING_TRIGGERS = Object.freeze(['no-json', 'wrong-shape', 'out-of-vocabulary', 'set-aside']);

/**
 * Garments made as leggings when read beside a skirt or a dress: trousers cannot be worn with one, and legwear is worn
 * under it (VRMX-A §7.2, D48). The leggings take the length, the colour and the pattern of the garment read.
 * - `pants`, always: where a reader said trousers beside a skirt or a dress, what was there was tights, leggings or
 *   long socks, not trousers (every case of the measure).
 * - `shorts`, only where that lets more of the reading be worn (`when: 'more'`): a top and shorts are an outfit of
 *   their own, and a dress named beside them may be the reader's and not the picture's.
 * Leggings read beside a skirt or a dress are legwear as they are, and need none.
 * `{ kind as asked: { preset, under: [families], keep: [values kept from the garment read], when: 'always' | 'more' } }`
 */
export const STAND_INS = Object.freeze({
  pants: Object.freeze({ preset: 'leggings', under: Object.freeze(['skirt', 'dress']), keep: Object.freeze(['length']), when: 'always' }),
  shorts: Object.freeze({ preset: 'leggings', under: Object.freeze(['skirt', 'dress']), keep: Object.freeze(['length']), when: 'more' }),
});

/**
 * The share of the way to black (a light cloth) or to white (a dark one) at which a cloth's second colour lies, in
 * twentieths: 7/20. The smallest of 5 to 8 twentieths at which each of COLOUR_NAMES' colours and its second colour
 * differ by 15 or more in lightness (16.3 to 35.6), so that a knit, which mixes at most 0.4 to 0.7 of the way,
 * still shows.
 */
export const SECOND_TWENTIETHS = 7;

/**
 * A cloth's second colour: one tone of it, darker when the cloth is light and lighter when it is dark. Whole-number
 * arithmetic on the 0 to 255 values, so every engine gives the same colour. '#f5f5f5' → '#9f9f9f'.
 */
export function secondColour(base) {
  const c = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const light = 2126 * c[0] + 7152 * c[1] + 722 * c[2] >= 1280000;
  const n = SECOND_TWENTIETHS;
  const to = c.map((x) => (light ? x - Math.floor((x * n + 10) / 20) : x + Math.floor(((255 - x) * n + 10) / 20)));
  return `#${to.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The colours of a look that follow its cloth's, set from the base colour in place: the trim takes the cloth's
 * colour, and the pattern's colour, a lining's and a closure's take its second colour (a look with no lining or no
 * closure gets none). The trim's width, the pattern's kind and the closure's kind stay. → the paths set, as an
 * evidence entry names them.
 */
export function clothColours(look) {
  const base = look.colors.base, second = secondColour(base);
  const set = ['look.colors.trim', 'look.colors.pattern'];
  look.colors.trim = base;
  look.colors.pattern = second;
  if (look.colors.lining) { look.colors.lining = second; set.push('look.colors.lining'); }
  // (a new object: a recipe's closure may be its preset's own)
  if (look.closure) { look.closure = { ...look.closure, color: second }; set.push('look.closure.color'); }
  return set;
}

/** The answer's JSON, from a reply that may wrap it in a code fence or in words; null when there is none. */
export function replyJson(reply) {
  if (reply && typeof reply === 'object') return reply;
  if (typeof reply !== 'string') return null;
  const s = reply.trim().replace(/^```(?:json)?\s*|\s*```$/gm, '').trim();
  const cands = [s];
  if (s.includes('{')) cands.push(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  if (s.includes('[')) cands.push(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1));
  for (const c of cands) {
    try { return JSON.parse(c); } catch { /* the next candidate */ }
  }
  return null;
}

const norm = (x) => (typeof x === 'string' ? x.trim().toLowerCase() : x);
// "tank (tank top)" → "tank": the question's own glosses, echoed back
const kindName = (x) => norm(x)?.replace(/\s*\(.*\)\s*$/, '').replace(/[\s-]+/g, '');

/**
 * A reader's reply (text or parsed JSON) → `{ recipes, triggers, findings, setAside }`. `recipes` holds one recipe for
 * each garment read that can be worn with the others, in the answer's order, repeats left out; `setAside` the garments
 * read that cannot, each `{ recipe, said, where, with }` (`with`: the places in `recipes` of what it cannot be worn
 * with); `triggers` lists READING_TRIGGERS raised; `findings` says what was dropped, stood in for or set aside and
 * why. `landmarks` is the body the bins are read against (Spec's by default). A recipe whose colour was read has its
 * trim and second colours from that colour (clothColours), each marked in its evidence as a guess from the reader.
 */
export function fromReading(reply, { landmarks = SPEC_LANDMARKS } = {}) {
  const triggers = new Set();
  const findings = [];
  const note = (code, message, where = '') => findings.push({ severity: 'info', where, code, message });
  const json = replyJson(reply);
  if (json === null) {
    triggers.add('no-json');
    return { recipes: [], triggers: [...triggers], findings: [{ severity: 'error', where: '', code: 'outfit.reading.no-json', message: 'the reply holds no JSON' }], setAside: [] };
  }
  let list;
  if (json && !Array.isArray(json) && Array.isArray(json.garments)) list = json.garments;
  else {
    triggers.add('wrong-shape');
    note('outfit.reading.wrong-shape', 'the reply is not {"garments": [...]}; its garments were taken where they could be found');
    list = Array.isArray(json) ? json : [];
  }
  // a list of {"garments": [...]} wrappers, or of single garments wrapped one by one, is flattened
  const flat = [];
  for (const g of list) {
    if (g && typeof g === 'object' && Array.isArray(g.garments)) { triggers.add('wrong-shape'); flat.push(...g.garments); } else flat.push(g);
  }

  let recipes = [];
  const read = []; // beside each recipe: where it was read and the reader's word for it
  const seen = new Set();
  flat.forEach((g, i) => {
    const where = `/garments/${i}`;
    if (!g || typeof g !== 'object' || typeof g.kind !== 'string') {
      triggers.add('wrong-shape');
      note('outfit.reading.no-kind', 'a garment without a kind was dropped', where);
      return;
    }
    const kind = kindName(g.kind);
    const preset = PRESETS[kind] ? kind : null;
    const family = preset ? PRESETS[kind].family : FAMILIES[kind] ? kind : null;
    if (!family) {
      triggers.add('out-of-vocabulary');
      note('outfit.reading.out-of-vocabulary', `"${g.kind}" is not a garment the recipe knows`, where);
      return;
    }
    const colour = norm(g.color ?? g.colour);
    const pattern = norm(g.pattern);
    const key = JSON.stringify([preset ?? family, colour, pattern]);
    if (seen.has(key)) {
      note('outfit.reading.repeat', `"${g.kind}" was named again with the same colour and pattern; the repeat was dropped`, where);
      return;
    }
    seen.add(key);

    const r = newRecipe(preset ?? family);
    r.evidence.family = { from: 'reader', how: 'exact', said: g.kind };
    // the style comes from the exact garment name, which the reader gets less often than the family (§9: 75 against 97 of 110)
    if (preset) r.evidence.style = { from: 'reader', how: 'guess', said: g.kind };
    const fields = fieldsOf(r.family, r.style);

    if (colour && COLOUR_NAMES[colour]) {
      r.look.colors.base = COLOUR_NAMES[colour];
      r.evidence['look.colors.base'] = { from: 'reader', how: 'bin', said: colour };
    } else if (colour) note('outfit.reading.colour', `"${g.color ?? g.colour}" is not a colour name the recipe knows; the preset's colour was kept`, `${where}/color`);

    if (pattern && pattern !== 'image' && PATTERN_TYPES.includes(pattern)) {
      r.look.pattern.type = pattern;
      r.evidence['look.pattern.type'] = { from: 'reader', how: 'exact', said: pattern };
    } else if (pattern) note('outfit.reading.pattern', `"${g.pattern}" is not a pattern the recipe knows; the preset's was kept`, `${where}/pattern`);

    const length = norm(g.length);
    if (fields.includes('length') && UNTRUSTED_BINS[r.family]?.includes(length)) {
      // kept as what the reader said, with the preset's length
      r.evidence['values.length'] = { from: 'preset', how: 'guess', said: length };
      note('outfit.reading.length-kept', `"${length}" is not trusted for a ${r.family}; the preset's length was kept`, `${where}/length`);
    } else if (fields.includes('length') && LENGTH_BINS.includes(length)) {
      const v = lengthForHeight(r.family, r.style, binHeight(length, landmarks), landmarks);
      if (v !== null) {
        r.values.length = Math.round(v * 1000) / 1000;
        r.evidence['values.length'] = { from: 'reader', how: 'bin', said: length };
      }
    }
    const sleeve = norm(g.sleeve);
    if (fields.includes('sleeve') && SLEEVE_BINS.includes(sleeve)) {
      r.values.sleeve = Math.round(sleeveForBin(sleeve, landmarks) * 1000) / 1000;
      r.evidence['values.sleeve'] = { from: 'reader', how: 'guess', said: sleeve };
    }
    const neckline = norm(g.neckline);
    if (fields.includes('neckline') && FIELDS.neckline.values.includes(neckline)) {
      r.values.neckline = neckline;
      r.evidence['values.neckline'] = { from: 'reader', how: 'guess', said: neckline };
    }
    const problems = checkRecipe(r, { where });
    if (problems.length) findings.push(...problems);
    recipes.push(r);
    read.push({ where, said: g.kind, kind: preset ?? family, as: `"${g.kind}"` });
  });

  // trousers and shorts beside a skirt or a dress: made as leggings, in the garment's place
  const standIn = (i) => {
    const s = STAND_INS[read[i].kind];
    const over = s && recipes.find((o) => s.under.includes(o.family));
    if (!over) return null;
    const r = recipes[i], t = newRecipe(s.preset);
    t.evidence.family = { from: 'reader', how: 'guess', said: read[i].said };
    for (const k of s.keep) {
      t.values[k] = r.values[k];
      t.evidence[`values.${k}`] = r.evidence[`values.${k}`] ?? { from: 'reader', how: 'guess', said: read[i].said };
    }
    for (const k of ['look.colors.base', 'look.pattern.type']) {
      if (!r.evidence[k]) continue;
      t.evidence[k] = r.evidence[k];
      if (k === 'look.colors.base') t.look.colors.base = r.look.colors.base; else t.look.pattern.type = r.look.pattern.type;
    }
    return { recipe: t, over, preset: s.preset, when: s.when };
  };
  const take = (i, made) => {
    note('outfit.reading.stand-in', `"${read[i].said}" cannot be worn with a ${made.over.family} (VRMX-A §7.2); it was made as ${made.preset}, which are worn under one`, read[i].where);
    read[i].as = `the ${made.preset} made from "${read[i].said}"`;
    const problems = checkRecipe(made.recipe, { where: read[i].where });
    if (problems.length) findings.push(...problems);
    return made.recipe;
  };
  recipes = recipes.map((r, i) => { const made = standIn(i); return made?.when === 'always' ? take(i, made) : r; });
  // two tops read: the one named later is made to go over the other (VRMX-A D49), which lets both be worn. Where one of
  // them goes over already (a cardigan, by its preset) the two can be worn as they are, whichever was named first
  const tops = recipes.map((r, i) => (r.family === 'top' ? i : -1)).filter((i) => i >= 0);
  if (tops.length >= 2 && !tops.some((i) => recipes[i].values.overTop === 'yes')) {
    const t = tops.at(-1);
    recipes[t].values.overTop = 'yes';
    recipes[t].evidence['values.overTop'] = { from: 'reader', how: 'guess', said: read[t].said };
    // and worn out: a cardigan or a sweatshirt over a top lies out over a skirt or trousers, not tucked into them
    if (!recipes[t].evidence['values.tuck']) {
      recipes[t].values.tuck = 'out';
      recipes[t].evidence['values.tuck'] = { from: 'reader', how: 'guess', said: read[t].said };
    }
    note('outfit.reading.over-top', `"${read[t].said}" was named after another top; it was made to go over it, worn out (VRMX-A D49)`, read[t].where);
  }
  // (shorts: only where more of the reading can then be worn)
  const maybe = recipes.map((r, i) => { const made = standIn(i); return made?.when === 'more' ? made : null; });
  if (maybe.some(Boolean)) {
    const swapped = recipes.map((r, i) => maybe[i]?.recipe ?? r);
    if (wearableSet(swapped).keep.length > wearableSet(recipes).keep.length) recipes = recipes.map((r, i) => (maybe[i] ? take(i, maybe[i]) : r));
  }

  // a garment whose colour was read: its trim and second colours from that colour, not its preset's (a stand-in's
  // too, and a garment about to be set aside)
  for (const r of recipes) {
    const read = r.evidence['look.colors.base'];
    if (read?.from !== 'reader') continue;
    for (const k of clothColours(r.look)) r.evidence[k] = { from: 'reader', how: 'guess', said: read.said };
  }

  // the largest set that can be worn together is kept; the rest is set aside, with what it clashes with
  const { keep, aside } = wearableSet(recipes);
  const setAside = aside.map((a) => {
    const others = a.with.map((k) => read[k].as).join(' and ');
    triggers.add('set-aside');
    const what = read[a.index].as;
    note('outfit.reading.set-aside', `${what[0].toUpperCase()}${what.slice(1)} cannot be worn with ${others} (VRMX-A §7.2); it was set aside`, read[a.index].where);
    return { recipe: recipes[a.index], said: read[a.index].said, where: read[a.index].where, with: a.with.map((k) => keep.indexOf(k)) };
  });
  return { recipes: keep.map((k) => recipes[k]), triggers: [...triggers], findings, setAside };
}
