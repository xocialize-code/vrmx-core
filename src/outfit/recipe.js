// The outfit recipe: one garment as data (a family, a style, its values and its look), with a record of what set
// each field. It is what a picture reader, Claude's help and the person's panels all write, and what the builders
// read. An item keeps the recipe it was made from (VRMXW W14).

import { Validator } from '@cfworker/json-schema';
import { FIELDS, FAMILIES, FAMILY_NAMES, PATTERN_TYPES, PRINT_MODES, SHADINGS, CLOSURES, BELT_WIDTH, LACE_WIDTH, EDGES, STRIPES_MAX, CUFF_BUTTONS_MAX, BORDERS, BORDER_WIDTH, STITCHES, STITCH_LENGTH, PLACED_MAX, PLACED_WIDTH, fieldsOf } from './families.js';
import { closureOf } from './bake.js';
import { PRESETS } from './presets.js';
import { PLACE_MOST, PLACE_LIMITS } from './place.js';
import { PICTURE_ID } from './picture.js';

export const RECIPE_VERSION = 1;

/** What set a field: a preset or default, the reader, a matte, the picture's pixels, the person, or Claude's help. */
export const EVIDENCE_FROM = Object.freeze(['preset', 'reader', 'matte', 'pixels', 'person', 'claude']);
/** How far to trust it: an exact value, a value from a coarse bin, or a first guess for the person to check. */
export const EVIDENCE_HOW = Object.freeze(['exact', 'bin', 'guess']);

const clone = (x) => JSON.parse(JSON.stringify(x));
const HEX = '^#[0-9a-fA-F]{6}$';
const vec3 = { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number' } };

function defaultLook() {
  return {
    colors: { base: '#4f7cac', pattern: '#e8e4da', trim: '#2b3a4f' },
    trimWidth: 0.012,
    pattern: { type: 'none', scale: 1, image: null },
    print: { image: null, mode: 'off', scale: 1 },
    shading: 'toon',
    closure: null,
    belt: null,
    bow: null,
    stripes: null,
    lace: null,
    cuffButtons: null,
    border: null,
  };
}

function valuesFor(family, style, given = {}) {
  const out = {};
  // an optional value is held only once it is given
  for (const k of fieldsOf(family, style)) if (Object.hasOwn(given, k) || !FIELDS[k].optional) out[k] = Object.hasOwn(given, k) ? given[k] : FIELDS[k].default;
  return out;
}

/**
 * A new recipe from a preset id ('shirt') or a family name ('top'), with `changes` laid over it (values and look
 * merge; anything else replaces). Throws on an unknown preset or family.
 */
export function newRecipe(from, changes = {}) {
  const p = PRESETS[from];
  const family = p ? p.family : from;
  if (!FAMILIES[family]) throw new Error(`no preset or family "${from}"`);
  const style = changes.style ?? p?.style ?? FAMILIES[family].style;
  if (!FAMILIES[family].styles[style]) throw new Error(`no style "${style}" in ${family}`);
  const base = defaultLook();
  const pl = p ? clone(p.look) : {};
  const cl = changes.look ? clone(changes.look) : {};
  const look = { ...base, ...pl, ...cl, colors: { ...base.colors, ...(pl.colors ?? {}), ...(cl.colors ?? {}) } };
  const r = {
    version: RECIPE_VERSION,
    family,
    style,
    preset: p ? from : null,
    name: changes.name ?? p?.label ?? FAMILIES[family].label,
    values: valuesFor(family, style, { ...(p?.values ?? {}), ...(changes.values ?? {}) }),
    look,
    evidence: clone(changes.evidence ?? {}),
  };
  return r;
}

/** The same recipe in another style of its family, keeping the values the two share. */
export function restyle(recipe, style) {
  if (!FAMILIES[recipe.family]?.styles[style]) throw new Error(`no style "${style}" in ${recipe.family}`);
  return { ...clone(recipe), style, values: valuesFor(recipe.family, style, recipe.values) };
}

// ---- the schema -------------------------------------------------------------------------------------------------

function valueSchema(k) {
  const f = FIELDS[k];
  if (f.type === 'enum') return { enum: [...f.values], description: f.means };
  if (f.type === 'integer') return { type: 'integer', minimum: f.min, maximum: f.max, multipleOf: f.step ?? 1, description: f.means };
  return { type: 'number', minimum: f.min, maximum: f.max, description: f.means };
}

const lookSchema = {
  type: 'object',
  required: ['colors', 'trimWidth', 'pattern', 'print', 'shading'],
  additionalProperties: false,
  properties: {
    colors: {
      type: 'object', required: ['base', 'pattern', 'trim'], additionalProperties: false,
      properties: {
        base: { type: 'string', pattern: HEX }, pattern: { type: 'string', pattern: HEX }, trim: { type: 'string', pattern: HEX }, lining: { type: 'string', pattern: HEX },
        collar: { type: 'string', pattern: HEX, description: 'the collar\'s own colour; the cloth\'s when absent' },
        cuff: { type: 'string', pattern: HEX, description: 'the cuffs\' own colour; the cloth\'s when absent' },
        frill: { type: 'string', pattern: HEX, description: 'the hem frill\'s own colour; the cloth\'s when absent' },
        petticoat: { type: 'string', pattern: HEX, description: 'the petticoat\'s own colour; the cloth\'s when absent' },
        hood: { type: 'string', pattern: HEX, description: 'the hood\'s own colour; the cloth\'s when absent' },
      },
    },
    trimWidth: { type: 'number', minimum: 0, maximum: 0.1, description: 'metres' },
    trimAt: { type: 'array', items: { enum: [...EDGES] }, uniqueItems: true, description: 'the edges that take the trim band; every edge when absent' },
    pattern: {
      type: 'object', required: ['type'], additionalProperties: false,
      description: 'the cloth\'s pattern: one the bake draws in the look\'s pattern colour, or a picture (`image`, named in `image` by its id, ./picture.js: one repeat 100 mm across at scale 1)',
      properties: { type: { enum: [...PATTERN_TYPES] }, scale: { type: 'number', exclusiveMinimum: 0, maximum: 10 }, image: { type: ['string', 'null'] } },
    },
    print: {
      type: 'object', required: ['mode'], additionalProperties: false,
      properties: { image: { type: ['string', 'null'] }, mode: { enum: [...PRINT_MODES] }, scale: { type: 'number', exclusiveMinimum: 0, maximum: 10 } },
    },
    shading: { enum: [...SHADINGS] },
    closure: {
      type: ['object', 'null'], required: ['type', 'color'], additionalProperties: false,
      description: 'how the front closes, painted: a button strip, two rows of buttons, a zip, lacing or braid (bars of cord with a button at each end), in this colour. On a boot: lacing up the front of its shaft, the only kind it takes',
      properties: { type: { enum: [...CLOSURES] }, color: { type: 'string', pattern: HEX } },
    },
    belt: {
      type: ['object', 'null'], required: ['color', 'width'], additionalProperties: false,
      description: 'a painted belt at the waist: its colour, its width in metres, and its buckle\'s colour (null for none)',
      properties: { color: { type: 'string', pattern: HEX }, width: { type: 'number', minimum: BELT_WIDTH.min, maximum: BELT_WIDTH.max }, buckle: { type: ['string', 'null'], pattern: HEX } },
    },
    bow: { type: ['string', 'null'], pattern: HEX, description: 'a painted ribbon bow at the collar, in this colour' },
    stripes: {
      type: ['object', 'null'], required: ['color', 'count', 'at'], additionalProperties: false,
      description: 'painted lines along edges: their colour, how many (1 to 3), and the edges they follow',
      properties: { color: { type: 'string', pattern: HEX }, count: { type: 'integer', minimum: 1, maximum: STRIPES_MAX }, at: { type: 'array', items: { enum: [...EDGES] }, uniqueItems: true } },
    },
    lace: {
      type: ['object', 'null'], required: ['color', 'width', 'at'], additionalProperties: false,
      description: 'a lace edge, painted with its holes cut out: its colour, its width in metres, and the edges it runs along. The outer band of the cloth there is the lace; trim and stripes on the same edge start where it ends',
      properties: { color: { type: 'string', pattern: HEX }, width: { type: 'number', minimum: LACE_WIDTH.min, maximum: LACE_WIDTH.max }, at: { type: 'array', items: { enum: [...EDGES] }, uniqueItems: true } },
    },
    cuffButtons: {
      type: ['object', 'null'], required: ['color', 'count'], additionalProperties: false,
      description: 'painted buttons at each sleeve\'s end, in a row up the arm on its outer side: their colour and how many (1 to 3). On a cuff they sit in the middle of it',
      properties: { color: { type: 'string', pattern: HEX }, count: { type: 'integer', minimum: 1, maximum: CUFF_BUTTONS_MAX } },
    },
    border: {
      type: ['object', 'null'], required: ['color', 'width', 'motif', 'at'], additionalProperties: false,
      description: 'an ornamental border, painted: a motif repeated along edges, in from any lace, trim and stripes there. Its colour, its width in metres (the motif\'s height), the motif, and the edges it follows',
      properties: { color: { type: 'string', pattern: HEX }, width: { type: 'number', minimum: BORDER_WIDTH.min, maximum: BORDER_WIDTH.max }, motif: { enum: [...BORDERS] }, at: { type: 'array', items: { enum: [...EDGES] }, uniqueItems: true } },
    },
    // (the three below are left out of a look that has none of them)
    stitch: {
      type: ['object', 'null'], required: ['edges', 'seams'], additionalProperties: false,
      description: 'rows of thread, painted (./stitch.js): along the garment\'s hems and other free edges, and beside its seams, each one row, two, or a zigzag; a stitch\'s length in metres; the thread\'s colour (when absent, denim\'s orange or a shade of the cloth)',
      properties: { edges: { enum: [...STITCHES] }, seams: { enum: [...STITCHES] }, length: { type: 'number', minimum: STITCH_LENGTH.min, maximum: STITCH_LENGTH.max }, color: { type: 'string', pattern: HEX } },
    },
    placed: {
      type: ['array', 'null'], maxItems: PLACED_MAX,
      description: 'pictures put on one place of the cloth, the last on top (./placed.js): the picture\'s id, the place on the cloth at rest (metres), the way the cloth faces there, which way is up on it, the picture\'s width in metres and its turn in degrees',
      items: {
        type: 'object', required: ['image', 'at', 'facing', 'up', 'width'], additionalProperties: false,
        properties: { image: { type: 'string', pattern: PICTURE_ID.source }, at: vec3, facing: vec3, up: vec3, width: { type: 'number', minimum: PLACED_WIDTH.min, maximum: PLACED_WIDTH.max }, turn: { type: 'number', minimum: -180, maximum: 180 } },
      },
    },
    paint: {
      type: ['object', 'null'], description: 'paint on the cloth laid out flat: for each part of the garment by its name, the picture\'s id and the piece of the part\'s UVs it covers ([u0, v0, u1, v1])',
      propertyNames: { pattern: '^[a-z]+$' },
      additionalProperties: {
        type: 'object', required: ['image', 'rect'], additionalProperties: false,
        properties: { image: { type: 'string', pattern: PICTURE_ID.source }, rect: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number' } } },
      },
    },
    placket: { type: 'boolean', description: 'kept from before closures had kinds: a button strip in the trim colour, read when `closure` is absent' },
  },
};

const evidenceSchema = {
  type: 'object',
  propertyNames: { pattern: '^(family|style|values\\.[A-Za-z]+|look(\\.[A-Za-z]+)+)$' },
  additionalProperties: {
    type: 'object', required: ['from'], additionalProperties: false,
    properties: {
      from: { enum: [...EVIDENCE_FROM] },
      how: { enum: [...EVIDENCE_HOW] },
      said: { type: ['string', 'number', 'null'] },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
  },
};

/** The recipe's JSON Schema (2020-12): one branch for each family and style, holding exactly that style's values. */
export const RECIPE_SCHEMA = Object.freeze({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'urn:x-xocialize:outfit-recipe:1',
  title: 'Outfit recipe',
  description: 'One garment as data: a family, a style, its values and its look, with what set each field.',
  type: 'object',
  required: ['version', 'family', 'style', 'values', 'look'],
  properties: {
    version: { const: RECIPE_VERSION },
    family: { enum: [...FAMILY_NAMES] },
    style: { type: 'string' },
    preset: { type: ['string', 'null'] },
    name: { type: 'string' },
    values: { type: 'object' },
    look: lookSchema,
    evidence: evidenceSchema,
    // where the garment was placed on Spec (./place.js, VRMX-W W48a): an ordered list of changes
    place: {
      type: 'array', maxItems: PLACE_MOST,
      items: {
        oneOf: [
          { type: 'object', additionalProperties: false, minProperties: 1, properties: { move: vec3, turn: vec3, size: { type: 'number', minimum: PLACE_LIMITS.sizeMin, maximum: PLACE_LIMITS.sizeMax }, eachSide: { type: 'boolean' } } },
          { type: 'object', additionalProperties: false, required: ['shape'], properties: { shape: { type: 'object', additionalProperties: false, required: ['grid', 'offsets'], properties: { grid: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'integer', minimum: PLACE_LIMITS.gridMin, maximum: PLACE_LIMITS.gridMax } }, offsets: { type: 'array', items: { type: 'number', minimum: -PLACE_LIMITS.offset, maximum: PLACE_LIMITS.offset } } } }, eachSide: { type: 'boolean' } } },
        ],
      },
    },
  },
  additionalProperties: false,
  anyOf: FAMILY_NAMES.flatMap((family) => Object.entries(FAMILIES[family].styles).map(([style, s]) => ({
    properties: {
      family: { const: family },
      style: { const: style },
      values: { type: 'object', required: s.fields.filter((k) => !FIELDS[k].optional), additionalProperties: false, properties: Object.fromEntries(s.fields.map((k) => [k, valueSchema(k)])) },
    },
  }))),
});

let validator = null;

/**
 * Check a recipe → findings `{ severity, where, code, message }`, empty when it is good. The family, the style and
 * each value are checked by name first, so a finding says what is wrong in words; the schema catches the rest.
 */
export function checkRecipe(recipe, { where = '' } = {}) {
  const out = [];
  const add = (code, at, message) => out.push({ severity: 'error', where: where + at, code, message });
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) {
    add('outfit.recipe', '', 'a recipe is an object');
    return out;
  }
  const fam = FAMILIES[recipe.family];
  if (!fam) add('outfit.family', '/family', `"${recipe.family}" is not a family (${FAMILY_NAMES.join(', ')})`);
  else if (!fam.styles[recipe.style]) add('outfit.style', '/style', `"${recipe.style}" is not a style of ${recipe.family} (${Object.keys(fam.styles).join(', ')})`);
  else {
    const fields = fieldsOf(recipe.family, recipe.style);
    const v = recipe.values && typeof recipe.values === 'object' ? recipe.values : {};
    for (const k of Object.keys(v)) if (!fields.includes(k)) add('outfit.value-unused', `/values/${k}`, `${recipe.family} (${recipe.style}) has no ${k}`);
    for (const k of fields) {
      const f = FIELDS[k], x = v[k];
      if (x === undefined) { if (!f.optional) add('outfit.value-missing', `/values/${k}`, `${k} is missing`); }
      else if (f.type === 'enum' ? !f.values.includes(x) : typeof x !== 'number' || !Number.isFinite(x) || x < f.min || x > f.max)
        add('outfit.value-range', `/values/${k}`, f.type === 'enum' ? `${k} is one of ${f.values.join(', ')}` : `${k} runs from ${f.min} to ${f.max}`);
      else if (f.type === 'integer' && (!Number.isInteger(x) || x % (f.step ?? 1)))
        add('outfit.value-range', `/values/${k}`, `${k} is a whole number in steps of ${f.step ?? 1}`);
    }
  }
  if (out.length) return out;
  validator ||= new Validator(clone(RECIPE_SCHEMA), '2020-12', false);
  const res = validator.validate(recipe);
  if (!res.valid) {
    const leaf = res.errors.filter((e) => !['anyOf', 'allOf', 'properties', 'items', '$ref', 'additionalProperties', 'false'].includes(e.keyword));
    for (const e of (leaf.length ? leaf : res.errors).slice(0, 8)) add('outfit.schema', e.instanceLocation.replace(/^#/, ''), e.error);
  }
  // a lattice's offsets are three for each of its points, and a move stays within half a metre (./place.js)
  (Array.isArray(recipe.place) ? recipe.place : []).forEach((c, k) => {
    const g = c?.shape?.grid;
    if (Array.isArray(g) && g.length === 3 && Array.isArray(c.shape.offsets) && c.shape.offsets.length !== g[0] * g[1] * g[2] * 3) add('outfit.place', `/place/${k}/shape/offsets`, `a ${g.join('×')} lattice has ${g[0] * g[1] * g[2] * 3} offsets`);
    if (Array.isArray(c?.move) && c.move.some((v) => Math.abs(v) > PLACE_LIMITS.move)) add('outfit.place', `/place/${k}/move`, `a move is at most ${PLACE_LIMITS.move} m each way`);
  });
  // a picture pattern names its picture (./picture.js): without one there is nothing to paint
  const pat = recipe.look?.pattern;
  if (pat?.type === 'image' && !(typeof pat.image === 'string' && pat.image)) add('outfit.picture', '/look/pattern/image', 'a picture pattern names its picture');
  // a placed picture faces somewhere, and a piece of paint has a size
  (Array.isArray(recipe.look?.placed) ? recipe.look.placed : []).forEach((p, k) => { for (const key of ['facing', 'up']) if (Array.isArray(p?.[key]) && !p[key].some((x) => Math.abs(x) > 1e-3)) add('outfit.placed', `/look/placed/${k}/${key}`, `${key} is a direction: it can't be 0, 0, 0`); });
  for (const [name, p] of Object.entries(recipe.look?.paint || {})) if (Array.isArray(p?.rect) && !(p.rect[2] > p.rect[0] && p.rect[3] > p.rect[1])) add('outfit.paint', `/look/paint/${name}/rect`, 'a piece of paint covers a rectangle: its second corner is past its first');
  return out;
}

// ---- the first generator's garments -----------------------------------------------------------------------------

// the first generator's 21 kinds: the presets it had, under the same ids. Presets that came after it (neckwear, the
// bands) are none of its kinds
const FIRST_KINDS = ['tshirt', 'longsleeve', 'shirt', 'tank', 'crop', 'hoodie', 'jacket', 'robe', 'dress', 'apron', 'pants', 'shorts', 'leggings', 'skirt', 'socks', 'shoes', 'boots', 'gloves', 'beanie', 'witchhat', 'headband'];

/** The first generator's garment kinds, each as a family and style. */
export const LEGACY_KINDS = Object.freeze(Object.fromEntries(FIRST_KINDS.map((id) => [id, { family: PRESETS[id].family, style: PRESETS[id].style }])));

const CANONICAL = {};
for (const id of FIRST_KINDS) CANONICAL[`${PRESETS[id].family}/${PRESETS[id].style}`] ??= id;

/**
 * A garment of the first generator (its kind, its values at the top level, its look) → a recipe. Its shorts never
 * flare, so a recipe from them has no flare: the recipe's values alone say how it builds.
 */
export function fromLegacy(g) {
  const k = LEGACY_KINDS[g.kind];
  if (!k) throw new Error(`no kind "${g.kind}"`);
  const given = g.kind === 'shorts' ? { ...g, flare: 0 } : g;
  const look = {
    colors: { ...g.colors },
    trimWidth: g.trimWidth ?? 0.012,
    pattern: { type: g.pattern?.type ?? 'none', scale: g.pattern?.scale ?? 1, image: g.pattern?.imageId ?? null },
    print: { image: g.print?.imageId ?? null, mode: g.print?.mode ?? 'off', scale: g.print?.scale ?? 1 },
    shading: g.style === 'realistic' ? 'soft' : 'toon',
    placket: !!g.placket,
    bow: g.bow ?? null,
  };
  return {
    version: RECIPE_VERSION, family: k.family, style: k.style, preset: g.kind, name: g.name ?? PRESETS[g.kind].label,
    values: valuesFor(k.family, k.style, given), look, evidence: {},
  };
}

/**
 * A recipe → a garment of the first generator: the kind its family and style build as (the style's first kind;
 * the preset never chooses the build), its values at the top level with every unused value at its default, and its
 * look. Its kind is null for a garment the first generator has none of (neckwear, a band).
 */
export function toLegacy(recipe) {
  const kind = CANONICAL[`${recipe.family}/${recipe.style}`] ?? null;
  // the first generator has no collars or cuffs: the values that came after it stay behind
  const values = Object.fromEntries(Object.entries(FIELDS).filter(([, f]) => !f.optional).map(([k, f]) => [k, f.default]));
  for (const [k, x] of Object.entries(recipe.values)) if (!FIELDS[k]?.optional) values[k] = x;
  const l = recipe.look;
  return {
    kind, name: recipe.name, ...values,
    colors: { ...l.colors }, trimWidth: l.trimWidth,
    pattern: { type: l.pattern.type, scale: l.pattern.scale ?? 1, imageId: l.pattern.image ?? null },
    print: { imageId: l.print.image ?? null, mode: l.print.mode, scale: l.print.scale ?? 1 },
    style: l.shading === 'soft' ? 'realistic' : 'toon', placket: closureOf(l)?.type === 'buttons', bow: l.bow ?? null,
  };
}
