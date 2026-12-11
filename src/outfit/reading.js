// A picture reader's answer → recipes. The reader is asked in the first generator's 21 garment names (the question
// whose scores are measured) and answers with a list of garments, each with a colour, a pattern and three coarse
// bins (length, sleeve, neckline). Each garment becomes a recipe from its preset with the answer laid over it, and
// the evidence says how far to trust each field: a length is only a bin, a sleeve or a neckline only a first guess.
//
// What can't be read is reported as a trigger, the cases where Claude's help is offered: no JSON, JSON in the wrong
// shape, a garment outside the vocabulary, and a garment set aside.
//
// The recipes a reading gives can be worn together (./wearing.js; VRMX-A §7.2: one item in a slot, a dress with no top
// and nothing on the legs). A picture can show more than that, and a reader can name what is not there, so: legs read
// under a skirt or a dress are made as long socks (STAND_INS), the largest set that can be worn is kept, and every
// other garment is set aside with what it could not be worn with, never dropped.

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

/** The triggers a reading can raise. */
export const READING_TRIGGERS = Object.freeze(['no-json', 'wrong-shape', 'out-of-vocabulary', 'set-aside']);

/**
 * Garments made as another when read beside a skirt or a dress, which the slots cannot wear them with: leggings, and
 * trousers (which the reader has said for leggings, and for long socks, under a skirt or a dress), become socks at
 * their full length, in the colour and pattern read. They stand in for tights. Shorts are not changed: a sock is no
 * stand-in for them.
 * `{ kind as asked: { preset, under: [families], values } }`
 */
export const STAND_INS = Object.freeze({
  leggings: Object.freeze({ preset: 'socks', under: Object.freeze(['skirt', 'dress']), values: Object.freeze({ length: 1 }) }),
  pants: Object.freeze({ preset: 'socks', under: Object.freeze(['skirt', 'dress']), values: Object.freeze({ length: 1 }) }),
});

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
 * why. `landmarks` is the body the bins are read against (Spec's by default).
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

  // legs under a skirt or a dress: the stand-in, in the garment's place
  recipes = recipes.map((r, i) => {
    const s = STAND_INS[read[i].kind];
    const over = s && recipes.find((o) => s.under.includes(o.family));
    if (!over) return r;
    const t = newRecipe(s.preset);
    Object.assign(t.values, s.values);
    t.evidence.family = { from: 'reader', how: 'guess', said: read[i].said };
    for (const k of Object.keys(s.values)) t.evidence[`values.${k}`] = { from: 'reader', how: 'guess', said: read[i].said };
    for (const k of ['look.colors.base', 'look.pattern.type']) {
      if (!r.evidence[k]) continue;
      t.evidence[k] = r.evidence[k];
      if (k === 'look.colors.base') t.look.colors.base = r.look.colors.base; else t.look.pattern.type = r.look.pattern.type;
    }
    note('outfit.reading.stand-in', `"${read[i].said}" cannot be worn with a ${over.family} (VRMX-A §7.2); it was made as long ${s.preset}, which stand in for it`, read[i].where);
    read[i].as = `the long ${s.preset} made from "${read[i].said}"`;
    const problems = checkRecipe(t, { where: read[i].where });
    if (problems.length) findings.push(...problems);
    return t;
  });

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
