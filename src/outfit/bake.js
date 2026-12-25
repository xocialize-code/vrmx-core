// A garment's look baked into a texture (OUTFIT-PLAN.md §4 step 3, the texture bake).
//
// VRMX-W keeps MToon materials, so trim bands and patterns can't be drawn by a shader of our own: they are painted
// into each part's texture instead. The bake walks the part's triangles in its UV space and, for every texel, takes
// the cloth's rest position, rest normal and trim (its distance in from a hem) there. Patterns are laid on the cloth's
// own rest shape (`restCloth`, facing `restClothNormal`) from three sides (x, y and z), blended by the normal, so they
// stick to the cloth however it is posed and a repeat is as large on the cloth as its period says. (Until bake 4 a
// shell's pattern was laid at the skin it was grown from: on cloth that stands off the body a repeat came out larger
// than asked, a jacket's by about half again each way.) A picture is a pattern too (`pattern.type: 'image'`): the
// look names it, and its tile is given to the bake (./picture.js).
// A texel within the look's trim width of a hem takes the trim colour. Texels no triangle covers take the colour of
// the nearest one that does, so mipmaps never reach an unpainted colour.
//
// Details are painted the same way, placed by the part's frame (./build.js detailFrame): a closure down the front
// (a button strip, two rows of buttons, a zip, lacing; along the edge of an open front), a belt with a buckle, a bow
// at the collar. Stripes run along the edges a look names, and its trim can keep to some edges (a collar and cuffs,
// not the hem): each part knows its distance from each edge (`part.edges`). Details are placed on the cloth's own rest shape (`restCloth`), not the skin's, so a strip is straight and a
// belt level on the cloth as it hangs. A part that carries one is baked at half the texel, so a button is about ten
// texels across.
//
// A lace edge (`look.lace`) is the outer band of the cloth along the edges it names, painted as lace: a scalloped
// outline with an eyelet in each scallop and a smaller one between two. Outside the outline and in the holes the
// texture's alpha is 0, and the item's material cuts it out (alphaMode MASK, ./item.js): a part with no hole has no
// alpha at all. Scallops need a measure along the edge, which no part carries (a shell's UVs are the body's), so the
// edge's own line is found on the part and measured (laceLines).
//
// Same input, same bytes, in every engine: the bake uses only + − × ÷, sqrt, floor, min, max and integer hashes
// (Math.sin, Math.pow and Math.hypot may differ in their last bit between JavaScript engines). The PNG is deflated
// by fflate at a fixed level, as the zip writer is. A picture keeps the promise from its kept bytes on: they are read
// by ../edit/png.js, never by a browser.
//
// Rows of thread along the edges and beside the seams (`look.stitch`) are ./stitch.js; pictures put on one place of the
// cloth and paint on its parts laid out flat (`look.placed`, `look.paint`) are ./placed.js. Over the cloth, its trim, lines
// and borders lies the paint, then the thread, then the pictures; lace, a belt, a bow and a sleeve's buttons lie over those.
//
//   needsBake(look) → whether the look has anything a flat colour can't show
//   coveredWith(built, look) → the skin a garment hides, less what shows through its lace
//   liningLook(partLook) → the look a part's lining is painted with when its cloth has lace, else null
//   closureOf(look) → how the look closes its front ({ type, color }), or null
//   bakePart(part, look, opts) → { width, height, rgb, alpha (null when nothing is cut out), uv, crop, texel, ms,
//     lace? (the edges lace follows on the part, and their lines) }; opts.pictures: the tiles of the pictures a look
//     may name, by id
//   encodePng(width, height, rgb, alpha?) → PNG bytes

import { zlibSync } from 'fflate';
import { CLOSURES, BELT_WIDTH, LACE_WIDTH, STRIPES_MAX, CUFF_BUTTONS_MAX, BORDERS, BORDER_WIDTH, EDGES } from './families.js';
import { PICTURE_REPEAT, pictureAt } from './picture.js';
import { stitchesOn, sewInto, seamInto } from './stitch.js';
import { placedOn, placeInto, paintOn, paintInto, reaches } from './placed.js';

/**
 * The bake's version: a change to what it paints changes this, as the builder's version does for the shape.
 * 2: closures (and a kept recipe's `placket`), belts, bows and stripes are painted; trim can keep to named edges.
 * 3: a shell's trim band and stripes are as wide on its cloth as asked (its edges are measured there, build.js
 *    clothEdges), where the skin's distance made them wider and uneven on loose cloth; where two edges' bands meet,
 *    each is read on its own and the nearer taken at each texel (was: the nearer at each vertex), so the corner is
 *    square; a strap top's armhole is its cuff edge all round (the strap's outer line was named neck).
 * Since 3, with nothing painted before it changed: a gathered part (a frill, a petticoat; ./build.js hangStrip) has
 * the shade of its folds painted; a hood (./build.js hoodOf) of a lined garment has its inside painted in the lining's
 * colour; a lace edge is painted and cut out, and on an edge with lace the trim band and the stripes start where the
 * lace ends.
 * 4: a shell's pattern is laid on its cloth's own rest shape (`restCloth`, `restClothNormal`), not on the skin it was
 *    grown from, so a repeat is the size asked on the cloth: on Spec a pattern's repeat covered 1.05 (leggings) to
 *    2.2 (a jacket) times the area asked. Where a pattern of lines and marks at its true size would be too fine for
 *    a texel sized at the skin (SOFTENS), the part's texture is sized on its cloth (a knitted sweatshirt 1024 × 256
 *    where it was 512 × 256), so the pattern keeps its contrast. Lathes (skirts, hats, frills) and looks with no
 *    pattern bake as before.
 * Since 4, with nothing painted before it changed: a picture is a pattern (`pattern.type: 'image'`, ./picture.js),
 * one repeat PICTURE_REPEAT across at scale 1, laid from three sides as the others are, each side the right way round
 * for who looks at it; and rows of thread, placed pictures and paint (./stitch.js, ./placed.js), on a part's texture of up
 * to 2048 a side.
 */
export const OUTFIT_BAKE_VERSION = 4;

const hex = (h) => [1, 3, 5].map((i) => parseInt((h || '#808080').slice(i, i + 2), 16) / 255);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const frac = (x) => x - Math.floor(x);
// a soft step from 0 to 1 over [e0, e1], a cubic (no pow)
const step = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
// 1 inside a band [0, duty) of a repeating unit, softened over `aa` (in units of the period) at both edges; a band
// finer than a few texels fades to its average, which is what a texel would see of it
const band = (x, duty, aa) => {
  const f = frac(x);
  const sharp = step(-aa, aa, f) * (1 - step(duty - aa, duty + aa, f)) + step(1 - aa, 1 + aa, f);
  const k = clamp01((aa - 0.15) / 0.25);
  return sharp + (duty - sharp) * k;
};

// an integer hash of a lattice point, 0..1
function hash2(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// value noise on a lattice, smoothed with a cubic
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * The patterns the bake draws itself (the recipe's `pattern.type`). `image` is drawn too, from a picture given with
 * the look (./picture.js); it is not one of these, which need nothing but the look.
 */
export const BAKED_PATTERNS = Object.freeze(['none', 'stripes', 'plaid', 'dots', 'knit', 'denim', 'camo']);

// The period of one pattern repeat, in metres, at scale 1.
const PERIOD = { stripes: 0.04, plaid: 0.08, dots: 0.03, knit: 0.016, denim: 0.02, camo: 0.12 };
// The share of a repeat a texel may cover before a pattern drawn in lines and marks softens (a mark's edge is then
// over a fifth of a repeat wide). Measured on Spec's presets with a shell's pattern at its true size and its texture
// sized at the skin: dots kept their contrast at 0.11 of a repeat and had lost a sixth of it at 0.14, a knit a
// quarter at 0.17 and over half at 0.23. Denim's streaks and camouflage's blots are smooth and kept theirs (denim
// within a tenth at 0.21), so they are never the reason for a larger texture.
const SOFTENS = { stripes: 0.115, plaid: 0.115, dots: 0.115, knit: 0.115 };
// (A picture's marks are its own, and finer than these: a part with one is baked at the detail texel, on its cloth.)

// How much of the pattern colour (0..1) a point takes, on one plane: s across, t up (both in periods); aa is a
// texel in periods, so edges stay soft at any scale. Camo answers 0, 0.5 or 1 for its three tones.
function onPlane(type, s, t, aa) {
  switch (type) {
    case 'stripes': return band(t, 0.5, aa);
    case 'plaid': {
      // wide bands both ways, darker where they cross, and a thin line between them
      const a = band(s, 0.36, aa), b = band(t, 0.36, aa);
      const thin = Math.max(band(s - 0.66, 0.06, aa), band(t - 0.66, 0.06, aa));
      return clamp01(0.42 * a + 0.42 * b + 0.16 * a * b + 0.55 * thin);
    }
    case 'dots': {
      // a disc in each cell, every other row half a cell along
      const row = Math.floor(t), sx = s + (row & 1) * 0.5;
      const dx = frac(sx) - 0.5, dy = frac(t) - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      const disc = 1 - step(0.28 - aa, 0.28 + aa, r);
      return disc + (0.246 - disc) * clamp01((aa - 0.15) / 0.25);
    }
    case 'knit': {
      // columns of V-shaped stitches: each row leans down to the column's middle
      const col = frac(s), lean = col < 0.5 ? col : 1 - col;
      const v = frac(t * 1.6 + lean * 1.2);
      return 0.4 * band(v, 0.55, aa * 1.6) + 0.3 * band(col, 0.1, aa);
    }
    case 'denim': {
      // heathered streaks running down the cloth, over a faint diagonal twill (a real twill is too fine to bake)
      const streak = noise(s * 3, t * 0.4);
      return clamp01(0.62 * streak * streak + 0.18 * band((s + t) * 2, 0.5, aa * 2));
    }
    case 'camo': {
      const n = 0.65 * noise(s, t) + 0.35 * noise(s * 2.3 + 17, t * 2.3 + 5);
      return n < 0.42 ? 0 : n < 0.6 ? 1 : 0.5;
    }
    default: return 0;
  }
}

// the pattern at a place on the cloth's rest shape and its normal there: stripes by height alone, the rest from
// three sides
function patternAt(type, scale, p, n, texel) {
  const P = (PERIOD[type] ?? 0.04) / scale;
  const aa = texel / P;
  if (type === 'stripes') return onPlane(type, 0, p[1] / P, aa);
  // weights from the normal, sharpened (fourth powers) so each side's blend is narrow
  let wx = n[0] * n[0], wy = n[1] * n[1], wz = n[2] * n[2];
  wx *= wx; wy *= wy; wz *= wz;
  const sum = wx + wy + wz || 1;
  let m = 0;
  if (wx > 1e-4) m += (wx / sum) * onPlane(type, p[2] / P, p[1] / P, aa);
  if (wy > 1e-4) m += (wy / sum) * onPlane(type, p[0] / P, p[2] / P, aa);
  if (wz > 1e-4) m += (wz / sum) * onPlane(type, p[0] / P, p[1] / P, aa);
  return m;
}

// A picture at a place on the cloth's rest shape and its normal there, from three sides as patternAt, each side the
// right way round for who looks at it (the wearer faces +Z, left hand at +X): across runs to the onlooker's right,
// so it turns with the side's sign, where that side's weight is nothing; the picture's top is up, and towards the
// back on what faces up. A repeat's middle is on the body's middle line. → out: colour times alpha, and alpha
const SIDE = [0, 0, 0, 0];
function pictureOn(tile, scale, p, n, texel, out) {
  const P = PICTURE_REPEAT / scale, foot = (texel / P) * tile.width, high = tile.width / tile.height;
  let wx = n[0] * n[0], wy = n[1] * n[1], wz = n[2] * n[2];
  wx *= wx; wy *= wy; wz *= wz;
  const sum = wx + wy + wz || 1;
  out[0] = out[1] = out[2] = out[3] = 0;
  if (wx > 1e-4) {
    pictureAt(tile, (n[0] > 0 ? -p[2] : p[2]) / P + 0.5, (p[1] / P) * high, foot, SIDE);
    for (let k = 0; k < 4; k++) out[k] += (wx / sum) * SIDE[k];
  }
  if (wy > 1e-4) {
    pictureAt(tile, p[0] / P + 0.5, ((n[1] > 0 ? -p[2] : p[2]) / P) * high, foot, SIDE);
    for (let k = 0; k < 4; k++) out[k] += (wy / sum) * SIDE[k];
  }
  if (wz > 1e-4) {
    pictureAt(tile, (n[2] < 0 ? -p[0] : p[0]) / P + 0.5, (p[1] / P) * high, foot, SIDE);
    for (let k = 0; k < 4; k++) out[k] += (wz / sum) * SIDE[k];
  }
  return out;
}

/**
 * How a look closes its front: its `closure` ({ type, color }), or, in a recipe kept from before closures had kinds,
 * its `placket` (a button strip, the buttons in the trim colour). null for none.
 */
export function closureOf(look) {
  const c = look?.closure;
  if (c !== undefined) return c && CLOSURES.includes(c.type) ? c : null;
  return look?.placket ? { type: 'buttons', color: look.colors?.trim } : null;
}

/**
 * Whether a look shows anything a flat colour can't: a pattern, trim bands of another colour, or a painted detail (a
 * closure, a belt, a bow, stripes).
 */
export function needsBake(look) {
  if (!look) return false;
  const type = look.pattern?.type;
  if (type && type !== 'none' && BAKED_PATTERNS.includes(type)) return true;
  // a picture, when the look names one
  if (type === 'image' && look.pattern.image) return true;
  if (closureOf(look) || look.belt || look.bow || look.stripes?.at?.length) return true;
  // buttons at the sleeves' ends, and an ornamental border
  if (look.cuffButtons || look.border?.at?.length) return true;
  // a lace edge is painted, and its holes cut out
  if (look.lace?.at?.length) return true;
  // a gathered part's folds are painted (partLook marks its look): toon shading alone leaves them flat
  // knife pleats and a waistband are painted (partLooks marks the skirt part's look)
  if (look.gathers || look.pleatPaint) return true;
  // a hood's inside is painted in the lining's colour (partLook marks its look)
  if (look.inside) return true;
  if (isSewn(look) || look.placed?.length || (look.paint && Object.keys(look.paint).length)) return true;
  const c = look.colors || {};
  if (Array.isArray(look.trimAt) && !look.trimAt.length) return false;
  return (look.trimWidth ?? 0) > 0 && !!c.trim && c.trim.toLowerCase() !== (c.base || '').toLowerCase();
}

// whether a look has rows of thread
const isSewn = (look) => !!look?.stitch && [look.stitch.edges, look.stitch.seams].some((k) => k && k !== 'none');

/** The edge a band's free edge is (families.js EDGES): a collar's is the garment's `neck`, a cuff's its `cuff`. */
const BAND_EDGE = Object.freeze({ collar: 'neck', cuff: 'cuff' });
/**
 * The parts with a look of their own, and the garment's edges each one's trim and lines can follow: a collar and a
 * cuff (./build.js bandsOf) have their free edge; a frill sewn along a hem has the hem, and an apron's the sides it
 * ends at; a petticoat has none. A hood (./build.js hoodOf) has its rim, which is the garment's `neck` edge.
 */
const OWN_EDGES = Object.freeze({ collar: ['neck'], cuff: ['cuff'], hood: ['neck'], frill: ['hem', 'side'], petticoat: [] });
/** Of those, the gathered ones (./build.js HANG_NAMES): their folds are painted. */
const GATHERED = Object.freeze(['frill', 'petticoat']);
/** The edge each of those parts takes from the rest of the garment, where it takes one: the hem is the frill's. */
const TAKES_EDGE = Object.freeze({ ...BAND_EDGE, hood: 'neck', frill: 'hem' });
/**
 * The edges of each such part that a lace edge can follow: its own, and a petticoat's lower edge, which is the hem
 * for lace alone; a hood's rim takes none (it is a fold in the hood's sheet, not a free edge). The hem's lace goes on
 * what hangs lowest: the petticoat where there is one, and then neither the frill nor the cloth has it.
 */
const LACE_EDGES = Object.freeze({ ...OWN_EDGES, hood: [], petticoat: ['hem'] });

/**
 * The look one part is painted with. A collar, a cuff, a hood, a frill or a petticoat (./build.js bandsOf, hoodOf,
 * HANG_NAMES) with a colour of its own (`colors.collar`, `colors.cuff`, `colors.hood`, `colors.frill`,
 * `colors.petticoat`) is plain cloth in that
 * colour; without one it is the garment's cloth, pattern and all. Either way it takes the trim and the stripes of its
 * own edge (a petticoat has none, so neither) and none of the closure or the belt. A bow is
 * painted across a collar that is turned over the cloth where the bow is (its `frame` holds the bow's place,
 * ./build.js), so the bow lies on the collar and not under it; no other such part takes one.
 * Every other part takes the look as it is, but for the edges those parts have taken (`taken`, edge names):
 * a shell under a collar has no neck edge to trim, and a skirt with a frill no hem. `laceOff`: the edges no lace
 * follows on this part (partLooks); `borderOff`: the ones no border does.
 * A border goes as stripes do: along a part's own edges, a collar's, a cuff's or a frill's being that part's. Buttons
 * at the sleeves' ends are painted on the cuffs where the garment has them, and on the cloth where it has none.
 */
export function partLook(look, name, taken = [], frame = null, laceOff = [], borderOff = laceOff) {
  const edges = OWN_EDGES[name];
  if (!look) return look;
  if (!edges) {
    // an edge a band has taken is no edge of this part: no trim there and no lines
    const noButtons = !!look.cuffButtons && taken.includes('cuff');
    if (!taken.length && !(laceOff.length && look.lace?.at?.length) && !(borderOff.length && look.border?.at?.length)) return look;
    const trimAt = Array.isArray(look.trimAt) ? look.trimAt.filter((e) => !taken.includes(e)) : null;
    const at = look.stripes?.at ? look.stripes.at.filter((e) => !taken.includes(e)) : null;
    const laceAt = look.lace?.at ? look.lace.at.filter((e) => !taken.includes(e) && !laceOff.includes(e)) : null;
    const borderAt = look.border?.at ? look.border.at.filter((e) => !taken.includes(e) && !borderOff.includes(e)) : null;
    if ((!trimAt || trimAt.length === look.trimAt.length) && (!at || at.length === look.stripes.at.length) && (!laceAt || laceAt.length === look.lace.at.length)
      && (!borderAt || borderAt.length === look.border.at.length) && !noButtons) return look;
    return {
      ...look, ...(trimAt ? { trimAt } : {}), ...(at ? { stripes: at.length ? { ...look.stripes, at } : null } : {}),
      ...(laceAt ? { lace: laceAt.length ? { ...look.lace, at: laceAt } : null } : {}),
      ...(borderAt ? { border: borderAt.length ? { ...look.border, at: borderAt } : null } : {}),
      ...(noButtons ? { cuffButtons: null } : {}),
    };
  }
  const out = { ...look, closure: null, belt: null, bow: (frame?.bowY != null && look.bow) || null, cuffButtons: (name === 'cuff' && look.cuffButtons) || null };
  delete out.placket;
  // what hangs from a hem is gathered: its folds are painted into its texture (bakePart), so it always has one
  if (GATHERED.includes(name)) out.gathers = true;
  // a hood shows its inside round the neck: in a lined garment that is the lining, painted into its texture
  if (name === 'hood' && look.colors?.lining) out.inside = true;
  if (Array.isArray(look.trimAt)) out.trimAt = look.trimAt.filter((e) => edges.includes(e));
  else if (!edges.length) out.trimAt = [];
  const at = look.stripes?.at?.filter((e) => edges.includes(e)) ?? [];
  out.stripes = at.length ? { ...look.stripes, at } : null;
  const laceAt = look.lace?.at?.filter((e) => LACE_EDGES[name].includes(e) && !laceOff.includes(e)) ?? [];
  out.lace = laceAt.length ? { ...look.lace, at: laceAt } : null;
  // (a border needs the edge's own line, as lace does: a hood's rim has none)
  const borderAt = look.border?.at?.filter((e) => edges.includes(e) && LACE_EDGES[name].includes(e) && !borderOff.includes(e)) ?? [];
  out.border = borderAt.length ? { ...look.border, at: borderAt } : null;
  const own = look.colors?.[name];
  if (own) {
    out.colors = { ...look.colors, base: own };
    out.pattern = { ...(look.pattern || {}), type: 'none' };
    out.print = { ...(look.print || {}), mode: 'off' };
  }
  return out;
}

/**
 * The look each part of a garment is painted with (partLook), in the parts' order. parts: [{ name, frame?, edges? }]
 *
 * Lace follows the edges ./families.js laceEdgesOf names, told here from the parts: never a sole or an open front,
 * nor the neckline that runs into one (a shell built with a `front` edge: the cloth's neckline, or its collar and
 * lapels); no edge of a hat (its rim is a solid's, not a cloth's edge) and no hood's rim; not the waist where a
 * bodice and its skirt, or an apron's bib and its panel, are sewn together (a `shell` with a `skirt` or a `panel`);
 * and at a hem with a petticoat, the petticoat's lower edge alone. A part as built (with its `edges`) keeps the lace
 * of the edges it has and no other, so a part with none of them is not painted for lace it cannot show.
 */
export function partLooks(look, parts) {
  const taken = parts.map((p) => TAKES_EDGE[p.name]).filter(Boolean);
  const has = (name) => parts.some((p) => p.name === name);
  const off = ['sole', 'front'];
  if (has('shell') && (has('skirt') || has('panel'))) off.push('waist');
  if (parts.some((p) => p.name === 'shell' && p.edges?.front)) off.push('neck');
  const under = has('petticoat') ? [...off, 'hem'] : off;
  return parts.map((p) => {
    const pin = p.name === 'hat' || p.name === 'tail' || p.name === 'glasses';
    let own = partLook(look, p.name, taken, p.frame, pin ? EDGES : p.name === 'petticoat' ? off : under, pin ? EDGES : off);
    // glasses: the lenses are the painted place, in the trim colour, when they have lenses and whatever the trim's
    // width; frames alone have none
    if (own && p.name === 'glasses') own = { ...own, trimWidth: p.lens ? Math.max(own.trimWidth ?? 0, 0.001) : 0 };
    if (own && p.pleatPaint) own = { ...own, pleatPaint: p.pleatPaint };
    if (!own || !p.edges) return own;
    if (own.lace?.at?.length) {
      const at = own.lace.at.filter((name) => p.edges[name]);
      if (at.length !== own.lace.at.length) own = { ...own, lace: at.length ? { ...own.lace, at } : null };
    }
    // (and so with a border, and with buttons at the sleeves' ends: a part with no sleeve has none)
    if (own.border?.at?.length) {
      const at = own.border.at.filter((name) => p.edges[name]);
      if (at.length !== own.border.at.length) own = { ...own, border: at.length ? { ...own.border, at } : null };
    }
    if (own.cuffButtons && !(p.frame?.sleeve && p.edges.cuff)) own = { ...own, cuffButtons: null };
    return own;
  }).map((own, k) => (own && (own.stitch || own.placed || own.paint) ? workOn(own, parts[k], has) : own));
}

// Of the thread, the placed pictures and the paint of a look, what one part has: the rows along the edges it has (not
// a hood's rim nor a petticoat's edge; a waist where two parts are sewn together is a seam, sewn on the lower of the two), the
// pictures that reach it, its own paint. (parts known by name alone: the cloth has the lot, a band its thread)
function workOn(look, p, has) {
  const out = { ...look }, name = p.name;
  if (look.stitch) {
    const s = look.stitch, joined = has('shell') && (has('skirt') || has('panel'));
    let own = null;
    if (isSewn(look) && !['hat', 'tail', 'glasses', 'hood', 'petticoat', 'tie', 'bow'].includes(name)) {
      if (!p.edges) own = s;
      else {
        const at = s.edges && s.edges !== 'none' ? EDGES.filter((e) => p.edges[e] && !(joined && e === 'waist')) : [];
        const seams = s.seams && s.seams !== 'none', sewn = seams && joined && (name === 'skirt' || name === 'panel') && p.edges.waist ? ['waist'] : [];
        if (at.length || sewn.length || (seams && p.seams)) own = { ...s, at, sewn };
      }
    }
    out.stitch = own;
  }
  if (look.placed) { const near = look.placed.filter((x) => (p.edges ? reaches(p, x) : name === 'shell')); out.placed = near.length ? near : null; }
  if (look.paint) out.paint = look.paint[name] ? { [name]: look.paint[name] } : !p.edges && name === 'shell' && Object.keys(look.paint).length ? look.paint : null;
  return out;
}

/**
 * The look the lining of a part is painted with when the part's cloth has lace (`own`: the part's look, partLook):
 * the lining's colour, plain, with the cloth's lace. Lace is one layer, the same from both sides, and the lining ends
 * where it starts, so the lining has the cloth's holes: what is behind shows from inside as from outside, and no
 * skin is hidden behind a hole (../closet/hide.js reads each primitive's picture). Baked for the same part it has
 * the cloth's size and UVs. null when the part has no lace or the look no lining: the lining is one flat colour.
 */
export function liningLook(own) {
  if (!own?.lace?.at?.length || !own.colors?.lining) return null;
  return { shading: own.shading, colors: { base: own.colors.lining }, lace: own.lace };
}

/** A lace edge's width as it is painted: the look's, kept inside LACE_WIDTH. */
const laceWidth = (lace) => Math.min(LACE_WIDTH.max, Math.max(LACE_WIDTH.min, lace?.width ?? LACE_WIDTH.default));

/**
 * The skin a garment hides when it is painted with `look`. Without lace on its shell that is `built.covered` itself
 * (./build.js makeGarment). With it, a copy in which the skin under the lace shows again: every vertex of the body
 * whose own place on the shell (`built.skinOf`) is within the lace's width, and 5 mm more, of an edge with lace. The
 * holes reach three quarters of the width in, so the skin under each of them is drawn.
 */
export function coveredWith(built, look) {
  const covered = built?.covered ?? null;
  if (!covered || !look?.lace?.at?.length || !built.skinOf) return covered;
  const k = built.parts.findIndex((p) => p.name === 'shell');
  if (k < 0) return covered;
  const shell = built.parts[k], own = partLooks(look, built.parts)[k].lace;
  const edges = (own?.at || []).filter((name) => shell.edges?.[name]).map((name) => shell.edges[name]);
  if (!edges.length) return covered;
  const reach = laceWidth(look.lace) + 0.005, out = covered.slice();
  for (let i = 0; i < out.length; i++) {
    const j = built.skinOf[i];
    if (!out[i] || j < 0) continue;
    for (const e of edges) if (e[j] < reach) { out[i] = 0; break; }
  }
  return out;
}

// ---- painted details --------------------------------------------------------------------------------------------

/** The texel a part with a small detail on it is baked at, half the usual one. */
export const DETAIL_TEXEL = 0.00125;
/** The texel of a part with thread, a placed picture or paint. Thread is a millimetre or so thick. */
const WORK_TEXEL = 0.0009;

// how much of a texel a shape covers, from its signed distance inside the shape's edge (d) and the texel's size
const cover = (d, tri) => clamp01(d / tri + 0.5);
// (INK gathers how much of the texel the details painted since it was set to 0 have covered: a bow or a belt
// painted across a lace edge closes the lace's holes under it)
let INK = 0;
const mixInto = (col, c, sh, k) => { col[0] += (c[0] * sh - col[0]) * k; col[1] += (c[1] * sh - col[1]) * k; col[2] += (c[2] * sh - col[2]) * k; INK += (1 - INK) * clamp01(k); };
const darken = (col, f, k) => { const m = 1 + (f - 1) * k; col[0] *= m; col[1] *= m; col[2] *= m; };

// The details of a look that a part takes, with where they go on it (the part's frame, ./build.js detailFrame);
// null when it takes none. trimW: the look's trim width, which the first and the last button keep clear of; laceW:
// the width of the lace on each of the part's edges that has it ({ name: metres }), which they keep clear of too.
function detailsOn(part, look, trimW, laceW = {}) {
  const f = part.frame;
  if (!f) return null;
  const P = part.restCloth || part.restPosition;
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < P.length; i += 3) { if (P[i] < lo) lo = P[i]; if (P[i] > hi) hi = P[i]; }
  const open = !!part.edges?.front;
  const d = { open, fine: false, finer: false };
  const cl = closureOf(look);
  if (cl && cl.type === 'lacing' && f.bootTop != null && f.bootBottom != null && hi > f.bootBottom) {
    // a boot: lacing up the front of each shaft, from where the foot starts to under the top's trim. The shaft's
    // front line is fitted to the cloth that faces forward, each side (x = c0 + c1 y, least squares)
    const N = part.restNormal, legs = [];
    for (const sx of [-1, 1]) {
      let n = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      for (let i = 0; i < P.length; i += 3) {
        if (P[i] * sx <= 0 || P[i + 1] < f.bootBottom || N[i + 2] < 0.5) continue;
        n++; sy += P[i + 1]; sxx += P[i]; syy += P[i + 1] * P[i + 1]; sxy += P[i] * P[i + 1];
      }
      const den = n * syy - sy * sy, c1 = n > 2 && den > 1e-9 ? (n * sxy - sy * sxx) / den : 0;
      legs.push(n ? [(sxx - c1 * sy) / n, c1] : null);
    }
    const r = BOOT_LACING.eyelet, pitch = BOOT_LACING.pitch;
    const top = Math.min(f.bootTop, hi) - Math.max(0.016, (laceW.cuff || 0) + trimW + r + 0.006);
    const last = Math.floor((top - (f.bootBottom + r)) / pitch);
    if (legs[0] && legs[1] && last >= 1) {
      d.closure = { type: 'lacing', color: hex(cl.color), r, pitch, top, last, y0: f.bootBottom - 0.004, y1: f.bootTop, inset: 0, half: BOOT_LACING.half, gap: BOOT_LACING.gap, cord: BOOT_LACING.cord, legs };
      d.fine = true;
    }
  } else if (cl && f.frontTop != null && f.frontBottom != null && hi > f.frontBottom && lo < f.frontTop) {
    const two = cl.type === 'double', lace = cl.type === 'lacing', braid = cl.type === 'braid';
    // a button, or an eyelet: its radius, and how far apart they are down the front
    const r = lace ? 0.003 : braid ? BRAID.button : two ? 0.0065 : 0.006, pitch = lace ? 0.028 : braid ? BRAID.pitch : two ? 0.08 : 0.075;
    // the first one's middle: under the neckline's trim; on an open front, under where the lapels start
    const above = laceW.neck || 0, below = laceW.hem || (part.edges?.hem ? 0 : laceW.waist) || 0, along = laceW.front || 0;
    const top = (open && f.lapelY != null ? Math.min(f.frontTop, f.lapelY) : f.frontTop) - Math.max(lace ? 0.018 : 0.028, above + trimW + r + 0.008);
    // (lacing and braid close the bodice: they stop a little under the waist)
    const bottom = (lace || braid) && f.laceBottom != null ? Math.max(f.frontBottom, f.laceBottom) : f.frontBottom;
    const last = Math.floor((top - (bottom + below + trimW + r + 0.008)) / pitch);
    // on an open front they stand in from its edge, clear of the trim along it
    // (on an open front a braid's bar runs from the edge to its button, the same length past any trim or lace)
    d.closure = { type: cl.type, color: hex(cl.color), r, pitch, top, last, y0: f.frontBottom, y1: f.frontTop, half: LACING.half, gap: LACING.gap, cord: LACING.cord, inset: braid ? BRAID.open + along + trimW : Math.max(lace ? 0.012 : 0.022, along + trimW + r + 0.006) };
    d.fine = true;
  }
  const b = look?.belt;
  if (b && (f.beltY != null || f.beltTop != null)) {
    const w = Math.min(BELT_WIDTH.max, Math.max(BELT_WIDTH.min, b.width ?? BELT_WIDTH.default));
    const y = f.beltY ?? f.beltTop - 0.004 - w / 2;
    if (hi > y - w / 2 - 0.004 && lo < y + w / 2 + 0.004) {
      d.belt = { color: hex(b.color), buckle: b.buckle ? hex(b.buckle) : null, half: w / 2, y };
      d.fine = true;
    }
  }
  if (look?.bow && f.bowY != null && hi > f.bowY - 0.07 && lo < f.bowY + 0.022) {
    d.bow = { color: hex(look.bow), y: f.bowY };
    d.fine = true;
  }
  const st = look?.stripes;
  if (st?.at?.length && part.edges) {
    // the lines run inside the trim band where it is wide enough to hold them, and just past it where it is not
    const count = Math.min(STRIPES_MAX, Math.max(1, Math.round(st.count ?? 1)));
    const group = count * STRIPE.width + (count - 1) * STRIPE.gap;
    const banded = trimW > 0 ? (look.trimAt ?? Object.keys(part.edges)) : [];
    const at = st.at.filter((name) => part.edges[name]).map((name) => {
      const band = banded.includes(name) ? trimW : 0;
      // (on an edge with lace the lines are measured from where the lace ends)
      return { e: part.edges[name], off: laceW[name] || 0, start: band >= group + 0.006 ? (band - group) / 2 : band + 0.006 };
    });
    if (at.length) { d.stripes = { color: hex(st.color), count, at }; d.fine = true; }
  }
  const cb = look?.cuffButtons, E = part.edges?.cuff;
  if (cb && f.sleeve && E) {
    // Buttons at each sleeve's end, in a row up the arm on its outer side, a little toward the front. On a cuff
    // (a part of its own) the row is in the middle of the cuff's depth, and a short cuff has smaller buttons; on
    // the cloth it starts past the edge's lace, trim and lines.
    const cuff = part.name === 'cuff';
    const banded = trimW > 0 && (look.trimAt ?? ['cuff']).includes('cuff') ? trimW : 0;
    const lines = d.stripes?.at.find((s) => s.e === E);
    const past = (laceW.cuff || 0) + Math.max(banded, lines ? lines.start + d.stripes.count * (STRIPE.width + STRIPE.gap) - STRIPE.gap : 0);
    let depth = 0;
    for (let i = 0; i < E.length; i++) if (E[i] > depth) depth = E[i];
    const room = cuff ? depth - past : f.sleeve - past - 0.012;
    const r = Math.min(CUFF_BUTTON.r, room * 0.3);
    const pitch = 2 * r + CUFF_BUTTON.gap;
    const count = Math.min(CUFF_BUTTONS_MAX, Math.max(1, Math.round(cb.count ?? 1)), Math.floor((room - 2 * r - 0.004) / pitch) + 1);
    // the arm's middle at the sleeve's end, each side: the middle of the cloth there, up and down and front to back
    const mid = [-1, 1].map((sx) => {
      let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < E.length; i++) {
        if (P[3 * i] * sx <= 0 || !(E[i] < 0.05)) continue;
        const y = P[3 * i + 1], z = P[3 * i + 2];
        if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      return y1 >= y0 ? [(y0 + y1) / 2, (z0 + z1) / 2] : null;
    });
    if (r >= 0.0025 && count >= 1 && mid[0] && mid[1]) {
      const first = cuff ? past + (room - (count - 1) * pitch) / 2 : past + r + 0.008;
      d.cuff = { color: hex(cb.color), e: E, r, pitch, count, first, mid };
      d.fine = true;
      // (a cuff's own texture covers both arms and the gap between them: it is small, and baked finer still)
      d.finer = cuff;
    }
  }
  return d.closure || d.belt || d.bow || d.stripes || d.cuff ? d : null;
}

// Lacing's measures, in metres: how far each row of eyelets is from the middle, the half width of the gap they
// close and of the lace across it; and a boot's, which is narrower, with its eyelet's radius and its rows' pitch
const LACING = Object.freeze({ half: 0.02, gap: 0.006, cord: 0.003 });
const BOOT_LACING = Object.freeze({ half: 0.013, gap: 0.0045, cord: 0.0024, eyelet: 0.0028, pitch: 0.021 });

// A sleeve's button: its radius, the gap between two in a row, and where round the arm the row is: the way from
// the arm's middle to it, in the rest pose (arms out level), as (up, forward). It is 55° forward of the top: with
// the arms down that is between the front and the outer side, so the row shows from the front and from the side.
const CUFF_BUTTON = Object.freeze({ r: 0.0055, gap: 0.005, up: 0.5736, forward: 0.8192 });

// The shade painted in a gathered part's folds: the colour it goes toward (the flat look's shade over its base,
// ./item.js BAKED_SHADE), how far at a valley's deepest (`most`), and how much of that already at the seam
const FOLD_SHADE = Object.freeze({ tint: Object.freeze([0.62, 0.6, 0.68]), most: 0.55, seam: 0.3 });
// A knife pleat's paint: the face folding back shaded toward FOLD_SHADE's tint (`shade` at the hem, `top` of that where
// the pleats start); each panel lighter toward the fold's edge (toward white, at most `ramp`); a light line along the
// edge (`line`, `lineW` of the way round wide). A band's foot: a line `bandW` of the skirt's height, darker on light cloth and
// lighter on dark
const PLEAT_PAINT = Object.freeze({ shade: 0.55, top: 0.35, ramp: 0.16, line: 0.35, lineW: 0.003, bandW: 0.006, bandLine: 0.45 });

// a stripe's width and the gap between two, in metres
const STRIPE = { width: 0.004, gap: 0.004 };

// `count` lines along an edge, the first starting `start` in from it; e: the texel's distance in from the edge
function paintStripes(col, s, e, start, tri) {
  const u = e - start, unit = STRIPE.width + STRIPE.gap;
  if (u < -tri || u > s.count * unit) return;
  const i = Math.min(s.count - 1, Math.max(0, Math.floor(u / unit)));
  const k = cover(STRIPE.width / 2 - Math.abs(u - i * unit - STRIPE.width / 2), tri);
  if (k > 0) mixInto(col, s.color, 1, k);
}

// Braid: a bar's half length across a shut front at the top row and at the last one, its length from the edge of an
// open front, the cord's half thickness, its button's radius, and how far apart the bars are down the front (metres)
const BRAID = Object.freeze({ half: Object.freeze([0.066, 0.044]), open: 0.045, cord: 0.003, button: 0.0055, pitch: 0.044 });

// one bar of braid at a texel `along` it from its start (its length `length`) and `y` up the front
function paintBraid(col, c, along, length, y, tri) {
  const k = Math.floor((c.top - y) / c.pitch + 0.5);
  if (k < 0 || k > c.last) return;
  const dy = Math.abs(y - (c.top - k * c.pitch));
  const on = cover(Math.min(BRAID.cord - dy, along, length - along), tri);
  // (two cords side by side: darker along its edges and along the line between the two)
  if (on > 0) mixInto(col, c.color, 1 - 0.24 * Math.max(cover(dy - BRAID.cord * 0.72, tri), cover(BRAID.cord * 0.16 - dy, tri)), on);
}

// one button of a column, its middle `dx` across from the texel; the buttons run down from c.top, c.pitch apart
function paintButton(col, c, dx, y, tri) {
  const k = Math.floor((c.top - y) / c.pitch + 0.5);
  if (k < 0 || k > c.last) return;
  const dy = y - (c.top - k * c.pitch);
  inkButton(col, c.color, c.r, Math.sqrt(dx * dx + dy * dy), tri);
}

// a button of radius r, the texel `dist` from its middle: the cloth a little darker round it, then the button,
// darker toward its rim
function inkButton(col, color, r, dist, tri) {
  darken(col, 0.8, cover(r + 0.0014 - dist, tri));
  const k1 = cover(r - dist, tri);
  if (k1 > 0) mixInto(col, color, 1 - 0.4 * step(r * 0.5, r, dist), k1);
}

// The buttons at a sleeve's end (detailsOn), on a texel at (y, z) of the rest shape, on the side `side` (0: x < 0),
// e in from the sleeve's edge.
function paintCuffButtons(col, b, side, y, z, e, tri) {
  const m = b.mid[side], ry = y - m[0], rz = z - m[1];
  // on the row's side of the arm only
  if (ry * CUFF_BUTTON.up + rz * CUFF_BUTTON.forward <= 0) return;
  const across = ry * CUFF_BUTTON.forward - rz * CUFF_BUTTON.up;
  const k = Math.min(b.count - 1, Math.max(0, Math.floor((e - b.first) / b.pitch + 0.5)));
  const along = e - b.first - k * b.pitch;
  const dist = Math.sqrt(across * across + along * along);
  if (dist < b.r + 0.0014 + tri) inkButton(col, b.color, b.r, dist, tri);
}

// A closure on a texel at (x, y) of the rest shape, facing nz toward the front. On an open part, e is its distance in
// from the edge of the opening and eg how fast that distance grows across the cloth there (the edge is measured on
// the skin, and loose cloth is wider than the skin under it).
function paintClosure(col, c, open, x, y, nz, e, eg, tri) {
  if (y < c.y0 || y > c.y1 + 0.004) return;
  const ax = Math.abs(x);
  if (open) {
    // along the edge of the opening: buttons on the wearer's left (both sides for two rows), a zip's teeth on both
    if (e > c.inset + 0.02 || eg < 0.2) return;
    if (c.type === 'braid') {
      // a bar from the opening's edge to its button, on both sides
      paintBraid(col, c, e / eg, c.inset, y, tri);
      paintButton(col, c, (e - c.inset) / eg, y, tri);
      return;
    }
    if (c.type === 'zip') {
      const k = cover((0.0034 - e) / eg, tri);
      if (k > 0) mixInto(col, c.color, 0.78 + 0.22 * band((c.y1 - y) / 0.005, 0.5, tri / 0.005), k);
    } else if (x > 0 || c.type !== 'buttons') paintButton(col, c, (e - c.inset) / eg, y, tri);
    return;
  }
  if (nz <= 0.25) return;
  if (c.type === 'buttons') {
    // the strip the buttons sit on: a little darker than the cloth, darker still at its two edges
    const k = cover(0.016 - ax, tri);
    if (k <= 0) return;
    darken(col, 0.93 + (0.74 - 0.93) * cover(ax - 0.0135, tri), k);
    paintButton(col, c, x, y, tri);
  } else if (c.type === 'double') {
    // the edge of the side that laps over, on the wearer's left, and a row of buttons on each side
    darken(col, 0.74, cover(0.0012 - Math.abs(x - 0.058), tri));
    if (ax < 0.032 + c.r + tri) paintButton(col, c, ax - 0.032, y, tri);
  } else if (c.type === 'braid') {
    // bars across the chest, shorter toward the waist, a button at each end; the line the two sides meet on
    const k = Math.floor((c.top - y) / c.pitch + 0.5);
    if (k < 0 || k > c.last) return;
    const half = BRAID.half[0] + (BRAID.half[1] - BRAID.half[0]) * (c.last > 0 ? k / c.last : 0);
    if (ax > half + c.r + 0.002 + tri) return;
    darken(col, 0.8, cover(0.0009 - ax, tri) * cover(BRAID.cord + 0.004 - Math.abs(y - (c.top - k * c.pitch)), tri));
    paintBraid(col, c, half - ax, 2 * half, y, tri);
    paintButton(col, c, ax - half, y, tri);
  } else if (c.type === 'lacing') {
    // the gap the lacing closes, a lace crossing it from each eyelet to the next one down on the other side, and
    // the eyelets
    const top = c.top, bottom = top - c.last * c.pitch;
    if (c.last < 1 || y > top + c.r + tri || y < bottom - c.r - tri) return;
    darken(col, 0.72, cover(c.gap - ax, tri) * cover(Math.min(top - y, y - bottom) + 0.004, tri));
    const t = frac((top - y) / c.pitch);
    if (y <= top && y >= bottom) {
      const lace = cover(c.cord - Math.min(Math.abs(x - c.half * (1 - 2 * t)), Math.abs(x + c.half * (1 - 2 * t))), tri);
      if (lace > 0) mixInto(col, c.color, 1, lace);
    }
    paintButton(col, c, ax - c.half, y, tri);
  } else {
    // a zip: its tape, its teeth in two tones, and the pull under the neckline
    darken(col, 0.86, cover(0.0085 - ax, tri));
    const k = cover(0.0032 - ax, tri);
    if (k > 0) mixInto(col, c.color, 0.78 + 0.22 * band((c.y1 - y) / 0.005, 0.5, tri / 0.005), k);
    const pull = cover(Math.min(0.0045 - ax, 0.011 - Math.abs(y - (c.y1 - 0.018))), tri);
    if (pull > 0) mixInto(col, c.color, 0.9, pull);
  }
}

// a belt round the part at b.y, with a buckle at the front where the front is closed
function paintBelt(col, b, open, x, y, nz, tri) {
  const dy = Math.abs(y - b.y);
  const k = cover(b.half - dy, tri);
  if (k > 0) mixInto(col, b.color, 0.78 + 0.22 * cover(b.half - 0.002 - dy, tri), k);
  if (!b.buckle || open || nz <= 0.25) return;
  const ax = Math.abs(x), hx = 0.018, hy = b.half + 0.004;
  const outer = Math.min(hx - ax, hy - dy);
  if (outer <= -tri) return;
  // a frame, and the bar across it
  const frame = cover(outer, tri) * (1 - cover(Math.min(hx - 0.0045 - ax, hy - 0.0045 - dy), tri));
  const bar = cover(Math.min(0.0018 - dy, hx - ax, x + 0.004), tri);
  mixInto(col, b.buckle, 1, Math.max(frame, bar));
}

// a ribbon bow, its knot at (0, w.y): a knot, two loops that widen away from it, and two tails
function paintBow(col, w, x, y, nz, tri) {
  if (nz <= 0.2) return;
  const ax = Math.abs(x), by = y - w.y, aby = Math.abs(by);
  if (ax > 0.052 || by > 0.024 || by < -0.072) return;
  const knot = Math.min(0.009 - ax, 0.009 - aby);
  const loops = Math.min(ax - 0.009, 0.05 - ax, Math.min(0.006 + (ax - 0.009) * 0.5, 0.022) - aby);
  const tails = Math.min(-0.006 - by, by + 0.07, 0.008 - Math.abs(ax - 0.006 + by * 0.3));
  const k = cover(Math.max(knot, loops, tails), tri);
  if (k <= 0) return;
  // the loops shade toward their ends; the knot is a little darker than the ribbon
  const sh = knot >= loops && knot >= tails ? 0.86 : loops >= tails ? 0.82 + 0.18 * (1 - step(0.015, 0.05, ax)) : 0.94;
  mixInto(col, w.color, sh, k);
}

const nextPow2 = (x) => { let p = 1; while (p < x) p *= 2; return p; };

// ---- a lace edge ------------------------------------------------------------------------------------------------

// The lace's shapes, as shares of its width: a scallop's pitch along the edge, its arc's radius (a share of its own
// pitch: a circle resting on the edge, so two meet in a notch), the eyelet in each scallop and the smaller one between
// two (how far in from the edge, and the radius), the worked rim round each hole and along the outline, and how dark
// that rim and the line where the lace is sewn on are painted.
const LACE = Object.freeze({ pitch: 0.85, round: 0.56, eye: Object.freeze([0.4, 0.14]), dot: Object.freeze([0.64, 0.08]), rim: 0.07, shade: 0.8 });

// Where each vertex of a part is along one of its edges (e: its distance from that edge, per vertex), in scallops.
//
// The edge's own line is made of the triangle sides one triangle uses (vertices that share a place counted as one)
// whose two ends are on the edge. Joined up, they are closed loops (a hem, a cuff) and open lines (an open front, an
// apron's side). Each is measured along the cloth at rest and cut into a whole number of scallops about `pitch`
// wide, placed so that left and right are alike:
//   - a line that crosses the body's middle (x = 0) has a scallop's middle where it crosses in front;
//   - any other loop has one at its front, where it crosses the plane through its own middle that is across its
//     wider side (a cuff's ring is cut level, a trouser hem's from front to back);
//   - any other open line starts with one at its upper end (the end nearer the middle when it runs level).
// A place found by a crossing moves evenly with the cloth, where a "foremost vertex" would jump between two.
// A vertex within `reach` of the edge is where the nearest point of the line is.
// → { phase (per vertex, in scallops), turns (the scallops in its loop; 0 on an open line), pitch (its scallop's
//   width, metres), lines: [{ closed, length, scallops }], place, nearTo }, or null when the part has no such line.
// `place` and `nearTo` find the same for any point on the cloth (below): a border asks them for each texel.
// With `corners` (a border), a line that turns a corner is cut from corner to corner instead, and `place` goes by
// the line eased (below).
function laceLines(part, e, pitch, reach, corners = false) {
  const P = part.restCloth || part.restPosition, I = part.index, n = P.length / 3;
  const of = new Int32Array(n), first = new Map();
  for (let i = 0; i < n; i++) {
    const key = `${P[3 * i]}_${P[3 * i + 1]}_${P[3 * i + 2]}`;
    let id = first.get(key);
    if (id === undefined) { id = i; first.set(key, i); }
    of[i] = id;
  }
  const ON = 1e-4, uses = new Map();
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = of[I[t + k]], b = of[I[t + (k + 1) % 3]];
    if (a === b || e[a] > ON || e[b] > ON) continue;
    const key = a < b ? a * n + b : b * n + a;
    uses.set(key, (uses.get(key) || 0) + 1);
  }
  const next = new Map();
  const link = (a, b) => { let l = next.get(a); if (!l) next.set(a, l = []); l.push(b); };
  for (const [key, c] of uses) {
    if (c !== 1) continue;
    const b = key % n, a = (key - b) / n;
    link(a, b); link(b, a);
  }
  if (!next.size) return null;
  // the lines: open ones from their ends first, then the loops, each from its lowest-numbered vertex
  const order = [...next.keys()].sort((a, b) => a - b), seen = new Set(), lines = [];
  const walk = (start) => {
    const v = [start];
    seen.add(start);
    for (let at = start; ;) {
      const to = next.get(at).find((x) => !seen.has(x));
      if (to === undefined) break;
      seen.add(to); v.push(to); at = to;
    }
    return v;
  };
  for (const a of order) if (!seen.has(a) && next.get(a).length === 1) lines.push({ v: walk(a), closed: false });
  for (const a of order) if (!seen.has(a)) lines.push({ v: walk(a), closed: true });

  const X = (i) => P[3 * i], Y = (i) => P[3 * i + 1], Z = (i) => P[3 * i + 2];
  const dist = (a, b) => { const dx = X(a) - X(b), dy = Y(a) - Y(b), dz = Z(a) - Z(b); return Math.sqrt(dx * dx + dy * dy + dz * dz); };
  for (const line of lines) {
    const v = line.v, m = v.length, segs = line.closed ? m : m - 1;
    const S = new Float64Array(segs + 1);
    for (let k = 0; k < segs; k++) S[k + 1] = S[k] + dist(v[k], v[(k + 1) % m]);
    const L = S[segs];
    line.S = S; line.L = L; line.segs = segs;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, cx = 0, cy = 0;
    for (let k = 0; k < segs; k++) {
      const a = v[k], b = v[(k + 1) % m], w = S[k + 1] - S[k];
      cx += w * (X(a) + X(b)) / 2; cy += w * (Y(a) + Y(b)) / 2;
    }
    for (const i of v) { if (X(i) < x0) x0 = X(i); if (X(i) > x1) x1 = X(i); if (Y(i) < y0) y0 = Y(i); if (Y(i) > y1) y1 = Y(i); }
    cx /= L || 1; cy /= L || 1;
    line.middle = x0 < -0.005 && x1 > 0.005; line.cx = cx; line.cy = cy; line.wide = x1 - x0 >= y1 - y0;
  }
  // Two lines that are each other's across the body (two cuffs, an apron's two sides) are cut into the same number
  // of scallops, by the mean of their lengths: Spec's two sides are not quite alike, and a count taken from each
  // one's own length can differ by one.
  for (const line of lines) {
    line.ref = line.L;
    if (line.middle) continue;
    const pair = lines.find((o) => o !== line && !o.middle && o.closed === line.closed && Math.abs(o.cx + line.cx) < 0.02 && Math.abs(o.cy - line.cy) < 0.02
      && Math.abs(o.L - line.L) < 0.06 * Math.max(o.L, line.L));
    if (pair) line.ref = (line.L + pair.L) / 2;
  }
  for (const line of lines) {
    const { v, S, L, segs, middle, cx, cy } = line, m = v.length;
    // where the line crosses a plane, in front: `side` is a point's signed distance from the plane
    const crossing = (side) => {
      let best = null, bz = -Infinity;
      for (let k = 0; k < segs; k++) {
        const a = v[k], b = v[(k + 1) % m], fa = side(a), fb = side(b);
        if ((fa <= 0) === (fb <= 0)) continue;
        const t = fa / (fa - fb), z = Z(a) + (Z(b) - Z(a)) * t;
        if (z > bz) { bz = z; best = S[k] + (S[k + 1] - S[k]) * t; }
      }
      return best;
    };
    if (line.closed) {
      const count = Math.max(3, Math.floor(line.ref / pitch + 0.5));
      line.turns = count; line.count = count; line.pitch = L / count;
      line.from = (middle ? crossing((i) => X(i)) : line.wide ? crossing((i) => X(i) - cx) : crossing((i) => Y(i) - cy)) ?? 0;
      line.back = false;
    } else {
      const at = middle ? crossing((i) => X(i)) : null;
      line.turns = 0;
      if (at != null) {
        // a scallop's middle on the body's middle, and whole scallops from there to the line's ends
        const half = L / 2, count = Math.max(1, Math.floor(half / pitch + 0.5));
        line.count = 2 * count; line.pitch = half / count; line.from = at; line.back = false;
      } else {
        const a = v[0], b = v[m - 1];
        line.back = Math.abs(Y(a) - Y(b)) > 0.001 ? Y(b) > Y(a) : Math.abs(X(b)) < Math.abs(X(a));
        line.count = Math.max(1, Math.floor(line.ref / pitch + 0.5));
        line.pitch = L / line.count; line.from = line.back ? L : 0;
      }
    }
  }
  const phase = new Float64Array(n), turns = new Float64Array(n), width = new Float64Array(n).fill(pitch);
  const r2 = reach * reach;
  for (let i = 0; i < n; i++) {
    if (of[i] !== i) continue;
    if (!(e[i] < reach)) continue;
    let best = r2, bs = 0, bl = null;
    const px = X(i), py = Y(i), pz = Z(i);
    for (const line of lines) {
      const v = line.v, m = v.length;
      for (let k = 0; k < line.segs; k++) {
        const a = v[k], b = v[(k + 1) % m];
        const abx = X(b) - X(a), aby = Y(b) - Y(a), abz = Z(b) - Z(a), apx = px - X(a), apy = py - Y(a), apz = pz - Z(a);
        const l2 = abx * abx + aby * aby + abz * abz;
        const t = l2 > 0 ? clamp01((apx * abx + apy * aby + apz * abz) / l2) : 0;
        const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < best) { best = d2; bl = line; bs = line.S[k] + (line.S[k + 1] - line.S[k]) * t; }
      }
    }
    if (!bl) continue;
    let f = (bl.back ? bl.from - bs : bs - bl.from) / bl.pitch;
    if (bl.turns) f -= Math.floor(f / bl.turns) * bl.turns;
    phase[i] = f; turns[i] = bl.turns; width[i] = bl.pitch;
  }
  for (let i = 0; i < n; i++) if (of[i] !== i) { phase[i] = phase[of[i]]; turns[i] = turns[of[i]]; width[i] = width[of[i]]; }

  // Every piece of every line, for a point on the cloth to find its own place along the edge: where the line turns a
  // corner (a V neckline at the shoulder) the nearest point jumps from one arm to the other, and a place taken from a
  // triangle's three corners would run through everything between within that one triangle.
  let pieces = 0;
  for (const line of lines) pieces += line.segs;
  const SA = new Float64Array(8 * pieces), SL = new Array(pieces), SK = new Int32Array(pieces);
  for (let li = 0, q = 0; li < lines.length; li++) {
    const line = lines[li], v = line.v, m = v.length;
    line.q0 = q;
    for (let k = 0; k < line.segs; k++, q++) {
      const a = v[k], b = v[(k + 1) % m], o = 8 * q;
      SA[o] = X(a); SA[o + 1] = Y(a); SA[o + 2] = Z(a); SA[o + 3] = X(b) - X(a); SA[o + 4] = Y(b) - Y(a); SA[o + 5] = Z(b) - Z(a);
      SA[o + 6] = line.S[k]; SA[o + 7] = line.S[k + 1] - line.S[k];
      SL[q] = line; SK[q] = k;
    }
  }

  // A border's corners. A line with a corner (the point of a V neckline, in front and at the back) is cut
  // into spans from corner to corner (and from an open line's ends), each in whole repeats with a motif's middle on
  // the corner: so two arms' motifs meet on the line between them alike, as a mitred border's do, where one cut
  // evenly round the whole line would meet anyhow. Two spans that are each other's across the body take the same
  // number of repeats. A corner is where the line turns sharply at once (over CORNER.turn within CORNER.near either
  // way: a small ring turns as far, but not at once) and goes on in another direction (its arms, from CORNER.from
  // to CORNER.to away, over CORNER.arms apart and no less than its turn by 25°: a nick a few millimetres deep turns
  // sharply and goes on as it came), without doubling back on itself (CORNER.fold: cloth folded over at a seam does),
  // its arms meeting at it (below).
  // Only a line across the body's middle has them (a neckline, a hem, a waist): a ring round one limb is cut evenly,
  // alike with its pair. And a corner off the middle counts only with its like across the body, so the two sides
  // are cut alike.
  if (corners) for (const line of lines) {
    const { v, S, L, segs } = line, m = v.length;
    if (!line.middle || L < 3 * CORNER.to) continue;
    // the line's point at s (a loop's taken round, an open line's kept to its ends)
    const point = (out, s0) => {
      const s = line.closed ? s0 - Math.floor(s0 / L) * L : Math.min(L, Math.max(0, s0));
      let k = 0;
      while (k < segs - 1 && S[k + 1] < s) k++;
      const a = v[k], b = v[(k + 1) % m], w = S[k + 1] - S[k], t = w > 0 ? (s - S[k]) / w : 0;
      out[0] = X(a) + (X(b) - X(a)) * t; out[1] = Y(a) + (Y(b) - Y(a)) * t; out[2] = Z(a) + (Z(b) - Z(a)) * t;
    };
    const pa = [0, 0, 0], pb = [0, 0, 0], qa = [0, 0, 0], qb = [0, 0, 0], sharp = [];
    for (let j = line.closed ? 0 : 1; j <= (line.closed ? m - 1 : m - 2); j++) {
      if (!line.closed && (S[j] < CORNER.to || L - S[j] < CORNER.to)) continue;
      point(pa, S[j] - CORNER.near); point(pb, S[j] + CORNER.near);
      const c = v[j], ux = X(c) - pa[0], uy = Y(c) - pa[1], uz = Z(c) - pa[2], vx = pb[0] - X(c), vy = pb[1] - Y(c), vz = pb[2] - Z(c);
      const lu = Math.sqrt(ux * ux + uy * uy + uz * uz), lv = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (!(lu > 0 && lv > 0)) continue;
      const cos = (ux * vx + uy * vy + uz * vz) / (lu * lv);
      if (!(cos < CORNER.turn)) continue;
      point(pa, S[j] - CORNER.to); point(qa, S[j] - CORNER.from); point(qb, S[j] + CORNER.from); point(pb, S[j] + CORNER.to);
      const ax = qa[0] - pa[0], ay = qa[1] - pa[1], az = qa[2] - pa[2], bx = pb[0] - qb[0], by = pb[1] - qb[1], bz = pb[2] - qb[2];
      const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
      if (!(la > 0 && lb > 0)) continue;
      const arms = (ax * bx + ay * by + az * bz) / (la * lb);
      // (its arms as far apart as its turn, to within 25°: cos(turn − 25°), with no angle taken)
      if (!(arms < CORNER.arms && arms > CORNER.fold && arms <= cos * CORNER.keep[0] + Math.sqrt(Math.max(0, 1 - cos * cos)) * CORNER.keep[1])) continue;
      // (and its arms, carried on straight, meet at it: where the line steps aside, a neckline's front from its
      // back over the shoulder, an arm's line passes the turn by the step. A point is rounded off over a few
      // millimetres, so it lies inside where its arms meet by more the sharper it is: as a point rounded to
      // CORNER.round would, and CORNER.meet at the least)
      const lim = Math.max(CORNER.meet, CORNER.round * (1 - Math.sqrt(Math.max(0, (1 + arms) / 2))));
      const cax = X(c) - qa[0], cay = Y(c) - qa[1], caz = Z(c) - qa[2], cbx = X(c) - qb[0], cby = Y(c) - qb[1], cbz = Z(c) - qb[2];
      const ta = (cax * ax + cay * ay + caz * az) / la, tb = (cbx * bx + cby * by + cbz * bz) / lb;
      if (!(cax * cax + cay * cay + caz * caz - ta * ta < lim * lim && cbx * cbx + cby * cby + cbz * cbz - tb * tb < lim * lim)) continue;
      sharp.push({ j, s: S[j], cos, u: [ux / lu, uy / lu, uz / lu], v: [vx / lv, vy / lv, vz / lv], x: X(c), y: Y(c), z: Z(c) });
    }
    // (of the turns within CORNER.apart of each other, the sharpest)
    sharp.sort((a, b) => a.cos - b.cos || a.j - b.j);
    const found = [];
    for (const c of sharp) {
      if (found.some((o) => { const d = Math.abs(o.s - c.s); return (line.closed ? Math.min(d, L - d) : d) < CORNER.apart; })) continue;
      found.push(c);
    }
    for (let i = found.length - 1; i >= 0; i--) {
      const c = found[i];
      if (Math.abs(c.x) < 0.005 || found.some((o) => o !== c && Math.abs(o.x + c.x) < 0.015 && Math.abs(o.y - c.y) < 0.015 && Math.abs(o.z - c.z) < 0.015)) continue;
      found.splice(i, 1);
    }
    if (!found.length) continue;
    found.sort((a, b) => a.s - b.s);
    // the spans: from each corner to the next (a loop's last to its first, an open line's from and to its ends)
    const start = line.closed ? found.map((c) => c.s) : [0, ...found.map((c) => c.s)];
    const spans = start.map((s0, i) => {
      const len = (i + 1 < start.length ? start[i + 1] : line.closed ? start[0] + L : L) - s0, mid = [0, 0, 0];
      point(mid, s0 + len / 2);
      return { start: s0, len, ref: len, mid, count: 0, pitch: 0, from: 0 };
    });
    for (const a of spans) {
      const pair = spans.find((b) => b !== a && Math.abs(b.mid[0] + a.mid[0]) < 0.02 && Math.abs(b.mid[1] - a.mid[1]) < 0.02 && Math.abs(b.mid[2] - a.mid[2]) < 0.02
        && Math.abs(b.len - a.len) < 0.06 * Math.max(b.len, a.len));
      if (pair) a.ref = (a.len + pair.len) / 2;
    }
    let total = 0;
    for (const a of spans) { a.count = Math.max(1, Math.floor(a.ref / pitch + 0.5)); a.pitch = a.len / a.count; a.from = total; total += a.count; }
    line.spans = spans; line.total = total; line.count = total;
    if (line.closed) line.turns = total;
    // each piece's span, and each corner's two (the one that ends on it and the one that starts there)
    line.spanOf = new Int32Array(segs);
    for (let k = 0; k < segs; k++) {
      const at = (S[k] + S[k + 1]) / 2;
      let i = spans.length - 1;
      while (i > 0 && at < spans[i].start) i--;
      // (a loop's pieces before its first corner are the last span's, come round)
      line.spanOf[k] = at < spans[0].start ? spans.length - 1 : i;
    }
    line.corners = found.map((c, i) => ({ s: c.s, u: c.u, v: c.v, x: c.x, y: c.y, z: c.z, after: line.closed ? i : i + 1, before: line.closed ? (i + spans.length - 1) % spans.length : i }));
  }
  // The line a border is placed along is the edge's own, eased: each vertex at the mean of the line CORNER.ease
  // either way of it (weighted to itself), no further than to the nearest corner or open end, which stay where they
  // are. Where a neckline's front and back meet over the shoulder a step out of line, or a hem nicks at a seam, the
  // nearest point of the edge itself jumps or stalls and the motif with it; along the eased line it runs on through.
  if (corners) for (const line of lines) {
    const { v, S, L, segs } = line, m = v.length, eased = new Float64Array(3 * m), p = [0, 0, 0];
    const point = (out, s0) => {
      const s = line.closed ? s0 - Math.floor(s0 / L) * L : Math.min(L, Math.max(0, s0));
      let k = 0;
      while (k < segs - 1 && S[k + 1] < s) k++;
      const a = v[k], b = v[(k + 1) % m], w = S[k + 1] - S[k], t = w > 0 ? (s - S[k]) / w : 0;
      out[0] = X(a) + (X(b) - X(a)) * t; out[1] = Y(a) + (Y(b) - Y(a)) * t; out[2] = Z(a) + (Z(b) - Z(a)) * t;
    };
    for (let j = 0; j < m; j++) {
      let h = Math.min(CORNER.ease, L / 8);
      if (!line.closed) h = Math.min(h, S[j], L - S[j]);
      if (line.corners) for (const c of line.corners) { const d = Math.abs(c.s - S[j]); h = Math.min(h, line.closed ? Math.min(d, L - d) : d); }
      let x = 0, y = 0, z = 0;
      for (let i = -4; i <= 4; i++) {
        const w = 5 - (i < 0 ? -i : i);
        point(p, S[j] + h * i / 4);
        x += w * p[0]; y += w * p[1]; z += w * p[2];
      }
      eased[3 * j] = x / 25; eased[3 * j + 1] = y / 25; eased[3 * j + 2] = z / 25;
    }
    for (let k = 0; k < segs; k++) {
      const a = 3 * k, b = 3 * ((k + 1) % m), o = 8 * (line.q0 + k);
      SA[o] = eased[a]; SA[o + 1] = eased[a + 1]; SA[o + 2] = eased[a + 2];
      SA[o + 3] = eased[b] - eased[a]; SA[o + 4] = eased[b + 1] - eased[a + 1]; SA[o + 5] = eased[b + 2] - eased[a + 2];
    }
  }
  // how far a point is from piece q, squared; `along[0]`: how far along the piece its nearest point is (0 to 1)
  const along = [0];
  const far2 = (q, px, py, pz) => {
    const o = 8 * q, abx = SA[o + 3], aby = SA[o + 4], abz = SA[o + 5], apx = px - SA[o], apy = py - SA[o + 1], apz = pz - SA[o + 2];
    const l2 = abx * abx + aby * aby + abz * abz;
    const t = l2 > 0 ? clamp01((apx * abx + apy * aby + apz * abz) / l2) : 0;
    const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
    along[0] = t;
    return dx * dx + dy * dy + dz * dz;
  };
  /**
   * The pieces one of which is nearest to any point within `r` of (cx, cy, cz): all that are no further from it
   * than the nearest is, by 2r. → their numbers, for `place`
   */
  const nearTo = (cx, cy, cz, r) => {
    const far = new Float64Array(pieces);
    let lo = Infinity;
    for (let q = 0; q < pieces; q++) { far[q] = Math.sqrt(far2(q, cx, cy, cz)); if (far[q] < lo) lo = far[q]; }
    const out = [], lim = lo + 2 * r + 1e-9;
    for (let q = 0; q < pieces; q++) if (far[q] <= lim) out.push(q);
    return out;
  };
  /**
   * A point's place along the edge: where the nearest point of the line is, of the pieces `among` (all of them
   * when left out). → out[0]: the place in scallops, as `phase`; out[1]: that line's scallop width; out[2]: 1 where the
   * nearest point is an open line's end (the point lies past it, or square to it), else 0
   */
  const place = (out, px, py, pz, among = null) => {
    let best = Infinity, bq = -1, bt = 0;
    const count = among ? among.length : pieces;
    for (let j = 0; j < count; j++) {
      const q = among ? among[j] : j, d2 = far2(q, px, py, pz);
      if (d2 < best) { best = d2; bq = q; bt = along[0]; }
    }
    if (bq < 0) return false;
    out[2] = !SL[bq].closed && ((bt === 0 && SK[bq] === 0) || (bt === 1 && SK[bq] === SL[bq].segs - 1)) ? 1 : 0;
    const bl = SL[bq], bs = SA[8 * bq + 6] + SA[8 * bq + 7] * bt;
    if (bl.spans) {
      // A line with corners: the span's own repeats. A point whose nearest point of the line is at a corner (within
      // CORNER.near of it) is placed against the corner's two arms taken straight: inside the corner the nearer
      // arm's, round the outside of it each arm's carried on straight to the line between the two.
      const k = SK[bq], sp = bl.spans;
      let c = null;
      for (const o of bl.corners) {
        const d = Math.abs(bs - o.s);
        if ((bl.closed ? Math.min(d, bl.L - d) : d) < CORNER.near) { c = o; break; }
      }
      let f, w;
      if (c) {
        const rx = px - c.x, ry = py - c.y, rz = pz - c.z, r2 = rx * rx + ry * ry + rz * rz;
        const ta = rx * c.u[0] + ry * c.u[1] + rz * c.u[2], tb = rx * c.v[0] + ry * c.v[1] + rz * c.v[2];
        const onA = ta > 0 && tb < 0 ? ta <= -tb : ta <= 0 && tb >= 0 ? r2 - ta * ta <= r2 - tb * tb : ta <= 0;
        if (onA) { const a = sp[c.before]; w = a.pitch; f = a.from + a.count + ta / w; }
        else { const a = sp[c.after]; w = a.pitch; f = a.from + tb / w; }
      } else {
        const a = sp[bl.spanOf[k]];
        let along = bs - a.start;
        if (along < 0) along += bl.L;
        w = a.pitch; f = a.from + along / w;
      }
      if (bl.closed) f -= Math.floor(f / bl.total) * bl.total;
      else if (bl.back) f = bl.total - f;
      out[0] = f; out[1] = w;
      return true;
    }
    let f = (bl.back ? bl.from - bs : bs - bl.from) / bl.pitch;
    if (bl.turns) f -= Math.floor(f / bl.turns) * bl.turns;
    out[0] = f; out[1] = bl.pitch;
    return true;
  };
  return {
    phase, turns, pitch: width, place, nearTo,
    lines: lines.map((l) => ({ closed: l.closed, length: l.L, scallops: l.count, ...(l.spans ? { spans: l.spans.map((a) => ({ length: a.len, repeats: a.count })) } : {}) })),
  };
}

// One texel of lace: f, its place along the edge in scallops; d, how far in from the edge it is; w, the lace's width;
// pitch, a scallop's; tri, the texel's size on the cloth; dots, whether the small holes are made (they are left out
// when one would be under two of the part's texels across). → out[0]: how much of the texel is lace (the rest is cut
// out), out[1]: how dark its thread is there (1 for none)
function laceAt(out, f, d, w, pitch, tri, dots) {
  const x = Math.abs(f - Math.floor(f + 0.5)) * pitch, R = LACE.round * pitch, rim = LACE.rim * w;
  // inside the scallop's arc: a circle of radius R resting on the edge, and all of the band above its middle
  const up = R - d, arc = d < R ? R - Math.sqrt(x * x + up * up) : R - x;
  const ey = d - LACE.eye[0] * w, eye = Math.sqrt(x * x + ey * ey) - LACE.eye[1] * w;
  const hx = pitch / 2 - x, hy = d - LACE.dot[0] * w, dot = dots ? Math.sqrt(hx * hx + hy * hy) - LACE.dot[1] * w : w;
  out[0] = cover(arc, tri) * cover(eye, tri) * cover(dot, tri);
  // the thread worked round the holes and along the outline, and the line where the lace is sewn on
  const near = Math.min(arc, eye, dot, Math.abs(w - d) * 2);
  out[1] = 1 + (LACE.shade - 1) * (1 - step(0, rim, near));
}


// ---- an ornamental border ---------------------------------------------------------------------------------------

/** A border's width as it is painted: the look's, kept inside BORDER_WIDTH. */
const borderWidth = (border) => Math.min(BORDER_WIDTH.max, Math.max(BORDER_WIDTH.min, border?.width ?? BORDER_WIDTH.default));

// Each motif's pitch along the edge, as a share of the border's width
const BORDER_PITCH = Object.freeze({ diamonds: 1, zigzag: 0.8, waves: 1.2, key: 1.2 });
// the gap between a border and what is nearer the edge (lace, a trim band, lines), or the edge itself
const BORDER_GAP = 0.006;
// a corner of an edge's line, for a border (laceLines): it turns over 40° within `near` either way, and its arms,
// from `from` to `to` away, are between 45° and 150° apart, no less than the turn by 25° (`keep`: that angle's
// cosine and sine), and pass by it when carried on straight no further than a point rounded off to `round` lies
// inside its arms (`meet` at the least); of the corners within `apart`, the sharpest (turn, arms and fold:
// cosines). `ease`: how far either way the line a border is placed along is eased
const CORNER = Object.freeze({ near: 0.008, from: 0.015, to: 0.04, apart: 0.03, turn: 0.766, arms: 0.707, fold: -0.866, keep: Object.freeze([0.9063, 0.4226]), meet: 0.0025, round: 0.025, ease: 0.015 });

// One texel of a border: f, its place along the edge in repeats (a whole number is a motif's middle); d, how far
// into the border's band it is (0 at the side nearer the edge); w, the band's width; pitch, a repeat's length; tri,
// the texel's size on the cloth. → how much of the texel the motif covers. Sums, products and square roots alone.
function borderAt(motif, f, d, w, pitch, tri) {
  if (d < -tri || d > w + tri) return 0;
  const g = f - Math.floor(f + 0.5), s = g * pitch, t = d - w / 2, as = Math.abs(s), at = Math.abs(t);
  // nothing of it outside its band
  const inside = cover(Math.min(d, w - d), tri);
  let k = 0;
  if (motif === 'zigzag') {
    // a line from one side of the band to the other and back, and a dot in each turn
    const rise = 0.3 * w, slope = 4 * rise / pitch, line = (4 * Math.abs(g) - 1) * rise;
    k = cover(0.07 * w - Math.abs(t - line) / Math.sqrt(1 + slope * slope), tri);
    const hx = pitch / 2 - as, ty = t - 0.2 * w, by = t + 0.2 * w, dot = 0.07 * w;
    k = Math.max(k, cover(dot - Math.sqrt(s * s + ty * ty), tri), cover(dot - Math.sqrt(hx * hx + by * by), tri));
  } else if (motif === 'waves') {
    // one wave to a repeat, each half an arch (4q(1 − q)), and a dot in each hollow
    const h = g + 0.5, up = h < 0.5, q = up ? 2 * h : 2 * h - 1, sign = up ? 1 : -1, rise = 0.28 * w;
    const slope = 8 * rise * (1 - 2 * q) / pitch;
    k = cover(0.07 * w - Math.abs(t - sign * 4 * q * (1 - q) * rise) / Math.sqrt(1 + slope * slope), tri);
    const hx = (q - 0.5) * pitch / 2, hy = t + sign * 0.14 * w;
    k = Math.max(k, cover(0.08 * w - Math.sqrt(hx * hx + hy * hy), tri));
  } else if (motif === 'key') {
    // a line along the side nearer the edge, and a square hook rising from it in each repeat: up, across, down half
    // way and back in. The band is five strokes tall and a repeat six long
    const u = w / 5, hw = u / 2, x = (g + 0.5) * 6 * u;
    const box = (x0, x1, t0, t1) => cover(Math.min(x - x0, x1 - x, t - t0, t1 - t), tri);
    k = Math.max(
      cover(hw - Math.abs(t + 2 * u), tri),
      box(u - hw, u + hw, -2 * u - hw, 2 * u + hw),
      box(u - hw, 5 * u + hw, 2 * u - hw, 2 * u + hw),
      box(5 * u - hw, 5 * u + hw, -hw, 2 * u + hw),
      box(3 * u - hw, 5 * u + hw, -hw, hw),
    );
  } else {
    // diamonds: each an outline with a smaller one inside it, and a dot between two
    const a = 0.4 * w, b = 0.44 * w, flat = a * b / Math.sqrt(a * a + b * b);
    const in1 = (1 - as / a - at / b) * flat, ring = Math.min(in1, 0.085 * w - in1);
    const a2 = 0.16 * w, b2 = 0.18 * w, in2 = (1 - as / a2 - at / b2) * (a2 * b2 / Math.sqrt(a2 * a2 + b2 * b2));
    const hx = pitch / 2 - as;
    k = Math.max(cover(ring, tri), cover(in2, tri), cover(0.06 * w - Math.sqrt(hx * hx + t * t), tri));
  }
  return k * inside;
}

// ---- rows of thread ----------------------------------------------------------------------------------------------

// how fast a value at a triangle's corners grows across its cloth
function growth(P, a, b, c, fa, fb, fc) {
  const de1 = fb - fa, de2 = fc - fa;
  let g11 = 0, g12 = 0, g22 = 0;
  for (let k = 0; k < 3; k++) { const d1 = P[3 * b + k] - P[3 * a + k], d2 = P[3 * c + k] - P[3 * a + k]; g11 += d1 * d1; g12 += d1 * d2; g22 += d2 * d2; }
  const dg = g11 * g22 - g12 * g12;
  return dg > 1e-18 ? Math.sqrt(Math.max(0, (de1 * de1 * g22 - 2 * de1 * de2 * g12 + de2 * de2 * g11) / dg)) : 0;
}

// The rows of thread that may cross a triangle, or null: along an edge where its cloth is as far in as they run; beside
// a seam where its line passes.
function rowsNear(sewn, P, a, b, c) {
  let out = null;
  for (const x of sewn.edges) {
    const { e } = x;
    if (Math.min(e[a], e[b], e[c]) > x.most || Math.max(e[a], e[b], e[c]) < x.least) continue;
    x.near = null;
    (out ||= []).push({ edge: x });
  }
  for (const s of sewn.seams) {
    const { f, room } = s;
    if (Math.max(room[a], room[b], room[c]) <= 0) continue;
    const g = growth(P, a, b, c, f[a], f[b], f[c]);
    // (where the line is hardly crossed by the cloth it has no place there)
    if (g < 0.35) continue;
    if (Math.min(f[a], f[b], f[c]) > s.most * g || Math.max(f[a], f[b], f[c]) < -0.003 * g) continue;
    let sa = s.s[a], sb = s.s[b], sc = s.s[c];
    // across a ring's join a triangle's corners are a whole turn apart
    if (s.turn) { const hi = Math.max(sa, sb, sc), half = s.turn / 2; if (hi - sa > half) sa += s.turn; if (hi - sb > half) sb += s.turn; if (hi - sc > half) sc += s.turn; }
    (out ||= []).push({ seam: s, g, sa, sb, sc });
  }
  return out;
}

const PLACE = [0, 0, 0];
// The rows found near a triangle at one of its texels, laid over the colour.
function sewRows(col, rows, length, P, a, b, c, w0, w1, w2, tri) {
  for (const r of rows) {
    if (r.seam) {
      const s = r.seam, room = w0 * s.room[a] + w1 * s.room[b] + w2 * s.room[c];
      if (room <= 0) continue;
      const d = (w0 * s.f[a] + w1 * s.f[b] + w2 * s.f[c]) / r.g;
      if (d < -0.003 || d > s.most) continue;
      seamInto(col, d, tri);
      const along = (w0 * r.sa + w1 * r.sb + w2 * r.sc) / s.period;
      for (const row of s.rows) if (Math.abs(d - row.off) < 0.006) sewInto(col, s.colour, row.kind, length, d - row.off, along, s.period, tri);
      continue;
    }
    const x = r.edge, d = w0 * x.e[a] + w1 * x.e[b] + w2 * x.e[c];
    if (d < x.least || d > x.most) continue;
    if (!x.near) {
      const mid = [0, 1, 2].map((k) => (P[3 * a + k] + P[3 * b + k] + P[3 * c + k]) / 3);
      let r2 = 0;
      for (const i of [a, b, c]) { const dx = P[3 * i] - mid[0], dy = P[3 * i + 1] - mid[1], dz = P[3 * i + 2] - mid[2]; r2 = Math.max(r2, dx * dx + dy * dy + dz * dz); }
      x.near = x.line.nearTo(mid[0], mid[1], mid[2], Math.sqrt(r2) + 2 * tri);
    }
    if (!x.line.place(PLACE, w0 * P[3 * a] + w1 * P[3 * b] + w2 * P[3 * c], w0 * P[3 * a + 1] + w1 * P[3 * b + 1] + w2 * P[3 * c + 1], w0 * P[3 * a + 2] + w1 * P[3 * b + 2] + w2 * P[3 * c + 2], x.near) || PLACE[2]) continue;
    for (const row of x.rows) if (Math.abs(d - row.off) < 0.006) sewInto(col, x.colour, row.kind, length, d - row.off, PLACE[0], PLACE[1], tri);
  }
}

/** The metres one unit of a part's u and of its v cover on its cloth (./placed.js sheetOf). */
export const clothScale = (part) => uvScale(part, part.restCloth || part.restPosition);

// How many metres one unit of u and one unit of v cover on the part at rest, averaged over the part by area. P: the
// rest shape it is measured on (the skin a shell was grown from, or its cloth).
function uvScale(part, P = part.restPosition) {
  const { index: I, uv } = part;
  let su = 0, sv = 0, wsum = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const du1 = uv[2 * b] - uv[2 * a], dv1 = uv[2 * b + 1] - uv[2 * a + 1];
    const du2 = uv[2 * c] - uv[2 * a], dv2 = uv[2 * c + 1] - uv[2 * a + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const e1 = [0, 1, 2].map((k) => P[3 * b + k] - P[3 * a + k]);
    const e2 = [0, 1, 2].map((k) => P[3 * c + k] - P[3 * a + k]);
    // dP/du and dP/dv
    const pu = [0, 1, 2].map((k) => (e1[k] * dv2 - e2[k] * dv1) / det);
    const pv = [0, 1, 2].map((k) => (e2[k] * du1 - e1[k] * du2) / det);
    const area = Math.abs(det);
    su += area * Math.sqrt(pu[0] * pu[0] + pu[1] * pu[1] + pu[2] * pu[2]);
    sv += area * Math.sqrt(pv[0] * pv[0] + pv[1] * pv[1] + pv[2] * pv[2]);
    wsum += area;
  }
  return wsum ? [su / wsum, sv / wsum] : [1, 1];
}

/**
 * Bake one part's look. part: makeGarment's (uv, trim, restPosition, restNormal, restCloth, restClothNormal, index);
 * look: the recipe's.
 * opts.texel: the cloth each texel covers, in metres (default 2.5 mm); opts.maxSize, opts.minSize: the texture's
 * bounds on each side (1024, 32). opts.pictures: { id: tile } (./picture.js readPictures), the pictures a look may
 * name as its pattern; a look that names one not given is refused (never painted plain).
 * The part's UVs are cropped to the rectangle it uses (a shell part uses a corner of the body's atlas), and the
 * texture is sized so a texel covers about `texel` each way: of the skin a shell was grown from, or of its cloth
 * when a pattern laid there would be too fine for the texel otherwise. A part with a picture is baked at the detail
 * texel (1.25 mm), sized on its cloth.
 * → { width, height, rgb (Uint8Array, rows from v = 0), uv (Float32Array: the part's UVs in the texture), crop
 * ([u0, v0, u1, v1] of the part's own UVs), ms }
 */
export function bakePart(part, look, { texel = 0, maxSize = 0, minSize = 32, pictures = null } = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { index: I, uv, restPosition: RP, restNormal: RN, trim } = part;
  const trimW = look?.trimWidth ?? 0;
  // a lace edge: the outer band of the edges it names that this part has, each with its line measured (laceLines)
  let lace = null;
  const laceW = {};
  if (look?.lace?.at?.length && part.edges) {
    const w = laceWidth(look.lace), edges = [];
    for (const name of look.lace.at) {
      const e = part.edges[name], line = e ? laceLines(part, e, LACE.pitch * w, w + 0.08) : null;
      if (line) { edges.push({ name, e, ...line }); laceW[name] = w; }
    }
    if (edges.length) lace = { width: w, colour: hex(look.lace.color), edges, dots: true };
  }
  const details = detailsOn(part, look, trimW, laceW);
  // an ornamental border: a motif along the edges it names that this part has, each with its line measured as
  // lace's is. It starts past what the edge already has (lace, the trim's band, lines), and is as wide as the look
  // asks or as the part has room for (a cuff or a collar is narrower than a hem's border). Each texel finds its own
  // place along the edge (the nearest point of the edge's line), so the motif keeps its shape where the line turns
  // a corner: there the two arms' motifs meet along the line between them, as a mitred border's do
  let border = null;
  if (look?.border?.at?.length && part.edges) {
    const want = borderWidth(look.border), motif = BORDERS.includes(look.border.motif) ? look.border.motif : BORDERS[0], edges = [];
    const banded = trimW > 0 && look.colors?.trim ? (Array.isArray(look.trimAt) ? look.trimAt : Object.keys(part.edges)) : [];
    for (const name of look.border.at) {
      const e = part.edges[name];
      if (!e) continue;
      const lines = details?.stripes?.at.find((s) => s.e === e);
      const off = (laceW[name] || 0) + Math.max(banded.includes(name) ? trimW : 0, lines ? lines.start + details.stripes.count * (STRIPE.width + STRIPE.gap) - STRIPE.gap : 0) + BORDER_GAP;
      let deep = 0;
      for (let i = 0; i < e.length; i++) if (e[i] > deep) deep = e[i];
      const w = Math.min(want, deep - off - 0.003);
      if (w < 0.008) continue;
      // (a band's two edges are rings round a neck or a limb: they come to no point, so none is looked for)
      const line = laceLines(part, e, BORDER_PITCH[motif] * w, off + w + 0.08, name !== 'upper' && name !== 'lower');
      if (line) edges.push({ name, e, off, w, ...line });
    }
    if (edges.length) border = { motif, colour: hex(look.border.color), edges };
  }
  // a picture: the tile the look names, of those given (./picture.js readPicture). A look that names none is plain
  const tile = look?.pattern?.type === 'image' && look.pattern.image ? pictures?.[look.pattern.image] : null;
  if (look?.pattern?.type === 'image' && look.pattern.image && !tile?.levels) throw new Error(`the look's picture (${look.pattern.image}) was not given to the bake`);
  // paint on the part laid out flat, pictures put on it, and rows of thread: along an edge past what is painted there
  const paint = look?.paint ? paintOn(part, look, pictures) : null, placed = look?.placed?.length ? placedOn(look, pictures) : null;
  const sewn = isSewn(look) ? stitchesOn(part, look, {
    line: (e, pitch, reach, corners) => laceLines(part, e, pitch, reach, corners),
    past: (name) => {
      const e = part.edges[name], lines = details?.stripes?.at.find((x) => x.e === e), edge = border?.edges.find((x) => x.name === name), off = laceW[name] || 0;
      const banded = trimW > 0 && look.colors?.trim && look.colors.trim.toLowerCase() !== (look.colors.base || '').toLowerCase() && (Array.isArray(look.trimAt) ? look.trimAt.includes(name) : true);
      const band = banded ? off + trimW : 0;
      return { band, from: Math.max(off, band, lines ? lines.start + off + details.stripes.count * (STRIPE.width + STRIPE.gap) - STRIPE.gap : 0, edge ? edge.off + edge.w : 0) };
    },
  }) : null;
  const work = !!(paint || placed || sewn);
  // (a picture is fine work, as a closure is: its marks are a millimetre or two wide; thread is finer still)
  if (work) texel ||= WORK_TEXEL;
  texel ||= details?.finer ? DETAIL_TEXEL / 2 : details?.fine || lace || border || tile ? DETAIL_TEXEL : 0.0025;
  if (lace) lace.dots = LACE.dot[1] * lace.width >= texel;
  // (lace's holes are a few millimetres across: a part with lace is baked up to twice as wide and as high)
  maxSize ||= lace || work ? 2048 : 1024;
  const front = details?.closure && details.open ? part.edges.front : null;
  const RC = part.restCloth || RP;
  // a pattern is laid on the cloth's own rest shape. A lathe's is its rest shape; a shell's stands off the skin it
  // was grown from
  const RCN = part.restClothNormal || RN, ownCloth = RC !== RP || RCN !== RN;
  const type = tile ? 'image' : BAKED_PATTERNS.includes(look?.pattern?.type) ? look.pattern.type : 'none';
  // where the pattern is read: on the cloth, when the part has a cloth of its own and the look a pattern
  const laid = ownCloth && (type !== 'none' || work);
  const closure = details?.closure || null, zipOnEdge = !!front && closure.type === 'zip';
  const stripes = details?.stripes || null;
  // a gathered part's folds (./build.js hangStrip): how many across its UVs, which way they start, and where down
  // the part they deepen
  const folds = look?.gathers && part.folds ? part.folds : null;
  // knife pleats and a band (./build.js sweepSkirt)
  const pleatPaint = look?.pleatPaint || null;
  // a hood's inside (./build.js hoodOf): its UVs above the top of its rim, in the lining's colour
  const inside = look?.inside && part.inside && look.colors?.lining ? { to: part.inside.to, colour: hex(look.colors.lining) } : null;
  const col = [0, 0, 0], lc = [0, 0];
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < uv.length; i += 2) {
    if (uv[i] < u0) u0 = uv[i]; if (uv[i] > u1) u1 = uv[i];
    if (uv[i + 1] < v0) v0 = uv[i + 1]; if (uv[i + 1] > v1) v1 = uv[i + 1];
  }
  let [su, sv] = uvScale(part);
  const clampSize = (x) => Math.min(maxSize, Math.max(minSize, nextPow2(x)));
  let W = clampSize((u1 - u0) * su / texel), H = clampSize((v1 - v0) * sv / texel);
  if (laid) {
    // a pattern laid on the cloth: where a texel sized at the skin would cover more of the cloth than the pattern's
    // marks stand (SOFTENS), the texture is sized on the cloth instead, so a texel covers about `texel` of it. A
    // knit on most shells, dots on a sweatshirt or a jacket; a trousers' denim keeps its size. A picture's texture
    // is always sized on its cloth
    const [cu0, cv0] = uvScale(part, RC);
    if (tile || work || Math.max((u1 - u0) * cu0 / W, (v1 - v0) * cv0 / H) > (SOFTENS[type] ?? Infinity) * (PERIOD[type] ?? 0.04) / (look.pattern.scale || 1)) {
      su = cu0; sv = cv0;
      W = clampSize((u1 - u0) * su / texel); H = clampSize((v1 - v0) * sv / texel);
    }
  }
  // a margin of two texels round the part, so its edge texels are inside the texture
  const mu = (2 * (u1 - u0)) / W, mv = (2 * (v1 - v0)) / H;
  u0 -= mu; u1 += mu; v0 -= mv; v1 += mv;
  const cu = 1 / (u1 - u0), cv = 1 / (v1 - v0);
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) { out[i] = (uv[i] - u0) * cu; out[i + 1] = (uv[i + 1] - v0) * cv; }

  const base = hex(look?.colors?.base), pat = hex(look?.colors?.pattern), trm = hex(look?.colors?.trim);
  const scale = look?.pattern?.scale || 1;
  // the trim keeps to the edges the look names (every edge when it names none): of those, the ones this part has.
  // A part's edges are measured on its cloth (build.js clothEdges); one that has none is banded by its trim
  // (on an edge with lace the band starts where the lace ends)
  const trimNames = part.edges ? (Array.isArray(look?.trimAt) ? look.trimAt.filter((name) => part.edges[name]) : Object.keys(part.edges)) : null;
  const trimEdges = trimNames ? trimNames.map((name) => part.edges[name]) : null, trimOff = trimNames ? trimNames.map((name) => laceW[name] || 0) : null;
  const trimOn = trimW > 0 && look?.colors?.trim && (!trimEdges || trimEdges.length > 0);
  // the texel's size on the cloth, for soft edges: the larger of its two sides
  const tex = Math.max(su / (W * cu), sv / (H * cv));
  const camoMid = [0.5 * (base[0] + pat[0]) * 0.72, 0.5 * (base[1] + pat[1]) * 0.72, 0.5 * (base[2] + pat[2]) * 0.72];

  const rgb = new Uint8Array(W * H * 3);
  const alpha = lace ? new Uint8Array(W * H).fill(255) : null;
  const painted = new Uint8Array(W * H);
  const p = [0, 0, 0], n = [0, 0, 0], at2 = [0, 0], pic = [0, 0, 0, 0];
  const q = laid ? [0, 0, 0] : p, qn = laid ? [0, 0, 0] : n;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = out[2 * a] * W, ay = out[2 * a + 1] * H, bx = out[2 * b] * W, by = out[2 * b + 1] * H, cx = out[2 * c] * W, cy = out[2 * c + 1] * H;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    // this triangle's texel on the cloth: the longer of the cloth's steps for one texel across and one down
    const e1x = bx - ax, e1y = by - ay, e2x = cx - ax, e2y = cy - ay, det = e1x * e2y - e2x * e1y;
    let tri = tex;
    if (Math.abs(det) > 1e-12) {
      let jx = 0, jy = 0;
      for (let k = 0; k < 3; k++) {
        const d1 = RP[3 * b + k] - RP[3 * a + k], d2 = RP[3 * c + k] - RP[3 * a + k];
        const gx = (d1 * e2y - d2 * e1y) / det, gy = (d2 * e1x - d1 * e2x) / det;
        jx += gx * gx; jy += gy * gy;
      }
      tri = Math.sqrt(Math.max(jx, jy));
    }
    // and on the cloth's own rest shape, for a pattern's soft edges
    let triP = tri;
    if (laid && Math.abs(det) > 1e-12) {
      let jx = 0, jy = 0;
      for (let k = 0; k < 3; k++) {
        const d1 = RC[3 * b + k] - RC[3 * a + k], d2 = RC[3 * c + k] - RC[3 * a + k];
        const gx = (d1 * e2y - d2 * e1y) / det, gy = (d2 * e1x - d1 * e2x) / det;
        jx += gx * gx; jy += gy * gy;
      }
      triP = Math.sqrt(Math.max(jx, jy));
    }
    // on an open front: how fast the distance from its edge grows across this triangle's cloth
    let eg = 0;
    if (front) {
      const de1 = front[b] - front[a], de2 = front[c] - front[a];
      let g11 = 0, g12 = 0, g22 = 0;
      for (let k = 0; k < 3; k++) {
        const d1 = RC[3 * b + k] - RC[3 * a + k], d2 = RC[3 * c + k] - RC[3 * a + k];
        g11 += d1 * d1; g12 += d1 * d2; g22 += d2 * d2;
      }
      const dg = g11 * g22 - g12 * g12;
      if (dg > 1e-18) eg = Math.sqrt(Math.max(0, (de1 * de1 * g22 - 2 * de1 * de2 * g12 + de2 * de2 * g11) / dg));
    }
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy)));
    // (a border: the pieces of each edge's line near this triangle, found when its first texel asks)
    if (border) for (const x of border.edges) x.near = null;
    const rows = sewn ? rowsNear(sewn, RC, a, b, c) : null;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
      const w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      for (let k = 0; k < 3; k++) {
        p[k] = w0 * RP[3 * a + k] + w1 * RP[3 * b + k] + w2 * RP[3 * c + k];
        n[k] = w0 * RN[3 * a + k] + w1 * RN[3 * b + k] + w2 * RN[3 * c + k];
      }
      const nl = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
      n[0] /= nl; n[1] /= nl; n[2] /= nl;
      if (laid) {
        for (let k = 0; k < 3; k++) {
          q[k] = w0 * RC[3 * a + k] + w1 * RC[3 * b + k] + w2 * RC[3 * c + k];
          qn[k] = w0 * RCN[3 * a + k] + w1 * RCN[3 * b + k] + w2 * RCN[3 * c + k];
        }
        const ql = Math.sqrt(qn[0] * qn[0] + qn[1] * qn[1] + qn[2] * qn[2]) || 1;
        qn[0] /= ql; qn[1] /= ql; qn[2] /= ql;
      }
      let col0, col1, col2, cx0, cy0;
      if (tile) {
        // the picture over the base colour, which shows where the picture is see-through
        pictureOn(tile, scale, q, qn, triP, pic);
        const k = 1 - pic[3];
        col0 = base[0] * k + pic[0]; col1 = base[1] * k + pic[1]; col2 = base[2] * k + pic[2];
      } else if (type === 'camo') {
        const m = patternAt(type, scale, q, qn, triP);
        const c = m < 0.25 ? base : m > 0.75 ? pat : camoMid;
        col0 = c[0]; col1 = c[1]; col2 = c[2];
      } else {
        // a knife skirt's pattern jumps at each fold, below the pleats' top, by the cloth folded under there
        let qq = q;
        if (pleatPaint?.count && pleatPaint.shift && type !== 'none') {
          const pu = w0 * uv[2 * a] + w1 * uv[2 * b] + w2 * uv[2 * c], pv = w0 * uv[2 * a + 1] + w1 * uv[2 * b + 1] + w2 * uv[2 * c + 1];
          if (pv > pleatPaint.from) {
            const i = Math.floor((((pu % 1) + 1) % 1) * pleatPaint.count), l = Math.hypot(q[0], q[2]) || 1, d = i * pleatPaint.shift;
            qq = [q[0] - (q[2] / l) * d, q[1], q[2] + (q[0] / l) * d];
          }
        }
        const m = type === 'none' ? 0 : patternAt(type, scale, qq, qn, triP);
        col0 = base[0] + (pat[0] - base[0]) * m; col1 = base[1] + (pat[1] - base[1]) * m; col2 = base[2] + (pat[2] - base[2]) * m;
      }
      if (inside) {
        // plain lining above the rim's top, the cloth below it; the edge is the rim's own top row
        const k = clamp01((inside.to - (w0 * uv[2 * a + 1] + w1 * uv[2 * b + 1] + w2 * uv[2 * c + 1])) * H * cv + 0.5);
        col0 += (inside.colour[0] - col0) * k; col1 += (inside.colour[1] - col1) * k; col2 += (inside.colour[2] - col2) * k;
      }
      if (closure && !zipOnEdge) {
        // under the trim: the strip runs into the bands at the neckline and the hem
        col[0] = col0; col[1] = col1; col[2] = col2;
        cx0 = w0 * RC[3 * a] + w1 * RC[3 * b] + w2 * RC[3 * c]; cy0 = w0 * RC[3 * a + 1] + w1 * RC[3 * b + 1] + w2 * RC[3 * c + 1];
        // (a boot's lacing is measured from its own shaft's front line)
        if (closure.legs) { const leg = closure.legs[cx0 > 0 ? 1 : 0]; cx0 -= leg[0] + leg[1] * cy0; }
        paintClosure(col, closure, details.open, cx0, cy0, n[2], front ? w0 * front[a] + w1 * front[b] + w2 * front[c] : 0, eg, tri);
        col0 = col[0]; col1 = col[1]; col2 = col[2];
      }
      if (trimOn) {
        let tr;
        if (trimEdges) {
          tr = 1;
          for (let k = 0; k < trimEdges.length; k++) { const e = trimEdges[k], v = w0 * e[a] + w1 * e[b] + w2 * e[c] - trimOff[k]; if (v < tr) tr = v; }
        } else tr = w0 * trim[a] + w1 * trim[b] + w2 * trim[c];
        const k = clamp01((trimW - tr) / tri + 0.5);
        col0 += (trm[0] - col0) * k; col1 += (trm[1] - col1) * k; col2 += (trm[2] - col2) * k;
      }
      if (stripes) {
        col[0] = col0; col[1] = col1; col[2] = col2;
        for (const s of stripes.at) paintStripes(col, stripes, w0 * s.e[a] + w1 * s.e[b] + w2 * s.e[c] - s.off, s.start, tri);
        col0 = col[0]; col1 = col[1]; col2 = col[2];
      }
      if (border) {
        for (const x of border.edges) {
          const db = w0 * x.e[a] + w1 * x.e[b] + w2 * x.e[c] - x.off;
          if (db < -tri || db > x.w + tri) continue;
          // its place along the edge: its own, where the nearest point of the edge's line is
          if (!x.near) {
            const mx = (RC[3 * a] + RC[3 * b] + RC[3 * c]) / 3, my = (RC[3 * a + 1] + RC[3 * b + 1] + RC[3 * c + 1]) / 3, mz = (RC[3 * a + 2] + RC[3 * b + 2] + RC[3 * c + 2]) / 3;
            let r2 = 0;
            for (const i of [a, b, c]) {
              const dx = RC[3 * i] - mx, dy = RC[3 * i + 1] - my, dz = RC[3 * i + 2] - mz;
              r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
            }
            x.near = x.nearTo(mx, my, mz, Math.sqrt(r2) + 2 * tri);
          }
          if (!x.place(at2, w0 * RC[3 * a] + w1 * RC[3 * b] + w2 * RC[3 * c], w0 * RC[3 * a + 1] + w1 * RC[3 * b + 1] + w2 * RC[3 * c + 1],
            w0 * RC[3 * a + 2] + w1 * RC[3 * b + 2] + w2 * RC[3 * c + 2], x.near)) continue;
          const k = borderAt(border.motif, at2[0], db, x.w, at2[1], tri);
          if (k > 0) { col0 += (border.colour[0] - col0) * k; col1 += (border.colour[1] - col1) * k; col2 += (border.colour[2] - col2) * k; }
        }
      }
      if (work) {
        col[0] = col0; col[1] = col1; col[2] = col2;
        if (paint) paintInto(col, paint, w0 * uv[2 * a] + w1 * uv[2 * b] + w2 * uv[2 * c], w0 * uv[2 * a + 1] + w1 * uv[2 * b + 1] + w2 * uv[2 * c + 1], Math.max(1 / (W * cu), 1 / (H * cv)));
        if (rows) sewRows(col, rows, sewn.length, RC, a, b, c, w0, w1, w2, triP);
        if (placed) placeInto(col, placed, q, qn, triP);
        col0 = col[0]; col1 = col[1]; col2 = col[2];
      }
      let al = 1;
      if (lace) {
        // the nearest of the part's lace edges: within the lace's width of it the cloth is lace
        let dl = 1, le = null;
        for (const x of lace.edges) { const v = w0 * x.e[a] + w1 * x.e[b] + w2 * x.e[c]; if (v < dl) { dl = v; le = x; } }
        const k = le ? clamp01((lace.width - dl) / tri + 0.5) : 0;
        if (k > 0) {
          // its place along the edge: across a loop's join a triangle's corners are a whole turn apart
          let fa = le.phase[a], fb = le.phase[b], fc = le.phase[c];
          const turns = le.turns[a];
          if (turns > 0) {
            const hi = Math.max(fa, fb, fc), half = turns / 2;
            if (hi - fa > half) fa += turns;
            if (hi - fb > half) fb += turns;
            if (hi - fc > half) fc += turns;
          }
          laceAt(lc, w0 * fa + w1 * fb + w2 * fc, dl, lace.width, le.pitch[a], tri, lace.dots);
          const sh = lc[1];
          col0 += (lace.colour[0] * sh - col0) * k; col1 += (lace.colour[1] * sh - col1) * k; col2 += (lace.colour[2] * sh - col2) * k;
          // (above the lace's top the cloth is whole)
          al = 1 - k * (1 - lc[0]);
        }
      }
      if (details && (details.belt || details.bow || details.cuff || zipOnEdge)) {
        // over the trim: a zip's teeth along an open front's edge, a belt across a waistband, a bow on the neckline's
        // band, the buttons at a sleeve's end (and over the lace: what they cover has no holes)
        INK = 0;
        col[0] = col0; col[1] = col1; col[2] = col2;
        cx0 = w0 * RC[3 * a] + w1 * RC[3 * b] + w2 * RC[3 * c]; cy0 = w0 * RC[3 * a + 1] + w1 * RC[3 * b + 1] + w2 * RC[3 * c + 1];
        if (zipOnEdge) paintClosure(col, closure, true, cx0, cy0, n[2], w0 * front[a] + w1 * front[b] + w2 * front[c], eg, tri);
        if (details.belt) paintBelt(col, details.belt, details.open, cx0, cy0, n[2], tri);
        if (details.bow) paintBow(col, details.bow, cx0, cy0, n[2], tri);
        if (details.cuff) {
          const q = details.cuff;
          paintCuffButtons(col, q, cx0 > 0 ? 1 : 0, cy0, w0 * RC[3 * a + 2] + w1 * RC[3 * b + 2] + w2 * RC[3 * c + 2], w0 * q.e[a] + w1 * q.e[b] + w2 * q.e[c], tri);
        }
        col0 = col[0]; col1 = col[1]; col2 = col[2];
        al += (1 - al) * INK;
      }
      if (folds) {
        // the shade in each fold's valley, faint at the seam and full where the folds are deepest
        const fu = (w0 * uv[2 * a] + w1 * uv[2 * b] + w2 * uv[2 * c]) * folds.count - (folds.turn > 0 ? 0.75 : 0.25);
        const off = Math.abs(fu - Math.floor(fu + 0.5));
        const q = clamp01(1 - off / 0.3), down = clamp01((w0 * uv[2 * a + 1] + w1 * uv[2 * b + 1] + w2 * uv[2 * c + 1] - folds.from) / (folds.to - folds.from));
        const k = FOLD_SHADE.most * q * q * (3 - 2 * q) * (FOLD_SHADE.seam + (1 - FOLD_SHADE.seam) * down * down * (3 - 2 * down));
        col0 *= 1 + (FOLD_SHADE.tint[0] - 1) * k; col1 *= 1 + (FOLD_SHADE.tint[1] - 1) * k; col2 *= 1 + (FOLD_SHADE.tint[2] - 1) * k;
      }
      if (pleatPaint) {
        const pu = w0 * uv[2 * a] + w1 * uv[2 * b] + w2 * uv[2 * c], pv = w0 * uv[2 * a + 1] + w1 * uv[2 * b + 1] + w2 * uv[2 * c + 1], P = PLEAT_PAINT;
        if (pleatPaint.count && pv > pleatPaint.from) {
          const ph = ((pu * pleatPaint.count) % 1 + 1) % 1, down = clamp01((pv - pleatPaint.from) / (1 - pleatPaint.from)), deep = P.top + (1 - P.top) * down;
          const k = ph >= pleatPaint.panel ? P.shade * deep : 0;
          col0 *= 1 + (FOLD_SHADE.tint[0] - 1) * k; col1 *= 1 + (FOLD_SHADE.tint[1] - 1) * k; col2 *= 1 + (FOLD_SHADE.tint[2] - 1) * k;
          const ramp = ph < pleatPaint.panel ? P.ramp * (ph / pleatPaint.panel) ** 2 * deep : 0;
          const t = Math.max(ramp, Math.abs(ph - pleatPaint.panel) < P.lineW * pleatPaint.count ? P.line * deep : 0);
          col0 += (1 - col0) * t; col1 += (1 - col1) * t; col2 += (1 - col2) * t;
        }
        if (pleatPaint.band && Math.abs(pv - pleatPaint.band) < P.bandW) {
          if (0.3 * col0 + 0.59 * col1 + 0.11 * col2 > 0.35) { col0 *= 1 - P.bandLine; col1 *= 1 - P.bandLine; col2 *= 1 - P.bandLine; }
          else { col0 += (1 - col0) * P.bandLine * 0.6; col1 += (1 - col1) * P.bandLine * 0.6; col2 += (1 - col2) * P.bandLine * 0.6; }
        }
      }
      const o = (y * W + x) * 3;
      rgb[o] = Math.round(clamp01(col0) * 255); rgb[o + 1] = Math.round(clamp01(col1) * 255); rgb[o + 2] = Math.round(clamp01(col2) * 255);
      if (alpha) alpha[y * W + x] = Math.round(clamp01(al) * 255);
      painted[y * W + x] = 1;
    }
  }
  fillEmpty(rgb, painted, W, H, alpha);
  // a part is cut out only where its paint has a hole: with none, it has no alpha at all
  let holes = false;
  if (alpha) for (let i = 0; i < alpha.length; i++) if (alpha[i] < 255) { holes = true; break; }
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  // (lace: the edges it follows on this part; each one's lines, their lengths in metres and in scallops; and where
  // each vertex is along it, in scallops, a whole number being a scallop's middle)
  return {
    width: W, height: H, rgb, alpha: holes ? alpha : null, uv: out, crop: [u0, v0, u1, v1], texel, ms: t1 - t0,
    ...(lace ? { lace: lace.edges.map((x) => ({ edge: x.name, width: lace.width, lines: x.lines, phase: x.phase })) } : {}),
    // (a border: the same for its edges, with how far in from the edge each one starts and how wide it came out)
    // (`phase`: each vertex's place along the edge, in repeats; `place(out, x, y, z)`: any point's on the cloth at rest)
    ...(border ? { border: border.edges.map((x) => ({ edge: x.name, from: x.off, width: x.w, lines: x.lines, phase: x.phase, place: (out, px, py, pz) => x.place(out, px, py, pz) })) } : {}),
  };
}

// every unpainted texel takes the colour of the nearest painted one, and its alpha where the part has any (breadth
// first, four neighbours)
function fillEmpty(rgb, painted, W, H, alpha = null) {
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  for (let i = 0; i < W * H; i++) if (painted[i]) queue[tail++] = i;
  if (!tail) return;
  while (head < tail) {
    const i = queue[head++], x = i % W, y = (i - x) / W;
    const visit = (j) => {
      if (painted[j]) return;
      painted[j] = 1;
      rgb[3 * j] = rgb[3 * i]; rgb[3 * j + 1] = rgb[3 * i + 1]; rgb[3 * j + 2] = rgb[3 * i + 2];
      if (alpha) alpha[j] = alpha[i];
      queue[tail++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }
}

// ---- PNG ----------------------------------------------------------------------------------------------------------

let CRC_TABLE = null;
function crc32(bytes, start, end) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * An 8-bit PNG of `rgb` (rows top to bottom), each row filtered by its left neighbour, deflated at level 9: RGB, or
 * RGBA when `alpha` is given (one byte a texel).
 */
export function encodePng(width, height, rgb, alpha = null) {
  const n = alpha ? 4 : 3, row = width * n;
  const raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (row + 1), s = y * width;
    raw[o] = 1; // Sub
    if (!alpha) { for (let i = 0; i < row; i++) raw[o + 1 + i] = (rgb[s * 3 + i] - (i >= 3 ? rgb[s * 3 + i - 3] : 0)) & 0xff; continue; }
    for (let x = 0; x < width; x++) {
      const t = s + x, q = o + 1 + x * 4;
      for (let k = 0; k < 3; k++) raw[q + k] = (rgb[t * 3 + k] - (x ? rgb[t * 3 + k - 3] : 0)) & 0xff;
      raw[q + 3] = (alpha[t] - (x ? alpha[t - 1] : 0)) & 0xff;
    }
  }
  const idat = zlibSync(raw, { level: 9 });
  const chunks = [
    ['IHDR', Uint8Array.of(width >>> 24, width >>> 16 & 255, width >>> 8 & 255, width & 255, height >>> 24, height >>> 16 & 255, height >>> 8 & 255, height & 255, 8, alpha ? 6 : 2, 0, 0, 0)],
    ['IDAT', idat],
    ['IEND', new Uint8Array(0)],
  ];
  const size = 8 + chunks.reduce((t, [, d]) => t + 12 + d.length, 0);
  const png = new Uint8Array(size);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let o = 8;
  for (const [type, data] of chunks) {
    const len = data.length;
    png.set([len >>> 24, len >>> 16 & 255, len >>> 8 & 255, len & 255], o);
    for (let k = 0; k < 4; k++) png[o + 4 + k] = type.charCodeAt(k);
    png.set(data, o + 8);
    const crc = crc32(png, o + 4, o + 8 + len);
    png.set([crc >>> 24, crc >>> 16 & 255, crc >>> 8 & 255, crc & 255], o + 8 + len);
    o += 12 + len;
  }
  return png;
}
