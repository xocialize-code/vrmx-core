// A garment's look baked into a texture (OUTFIT-PLAN.md §4 step 3, the texture bake).
//
// VRMX-W keeps MToon materials, so trim bands and patterns can't be drawn by a shader of our own: they are painted
// into each part's texture instead. The bake walks the part's triangles in its UV space and, for every texel, takes
// the cloth's rest position, rest normal and trim (its distance in from a hem) there. Patterns are laid on the cloth's
// rest shape from three sides (x, y and z), blended by the normal, so they stick to the cloth however it is posed.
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
// by fflate at a fixed level, as the zip writer is.
//
//   needsBake(look) → whether the look has anything a flat colour can't show
//   coveredWith(built, look) → the skin a garment hides, less what shows through its lace
//   liningLook(partLook) → the look a part's lining is painted with when its cloth has lace, else null
//   closureOf(look) → how the look closes its front ({ type, color }), or null
//   bakePart(part, look, opts) → { width, height, rgb, alpha (null when nothing is cut out), uv, crop, texel, ms,
//     lace? (the edges lace follows on the part, and their lines) }
//   encodePng(width, height, rgb, alpha?) → PNG bytes

import { zlibSync } from 'fflate';
import { CLOSURES, BELT_WIDTH, LACE_WIDTH, STRIPES_MAX, EDGES } from './families.js';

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
 */
export const OUTFIT_BAKE_VERSION = 3;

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

/** The patterns the bake draws (the recipe's `pattern.type`; `image` waits for an image to draw). */
export const BAKED_PATTERNS = Object.freeze(['none', 'stripes', 'plaid', 'dots', 'knit', 'denim', 'camo']);

// The period of one pattern repeat, in metres, at scale 1.
const PERIOD = { stripes: 0.04, plaid: 0.08, dots: 0.03, knit: 0.016, denim: 0.02, camo: 0.12 };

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

// the pattern at a rest position and normal: stripes by height alone, the rest from three sides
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
  if (closureOf(look) || look.belt || look.bow || look.stripes?.at?.length) return true;
  // a lace edge is painted, and its holes cut out
  if (look.lace?.at?.length) return true;
  // a gathered part's folds are painted (partLook marks its look): toon shading alone leaves them flat
  if (look.gathers) return true;
  // a hood's inside is painted in the lining's colour (partLook marks its look)
  if (look.inside) return true;
  const c = look.colors || {};
  if (Array.isArray(look.trimAt) && !look.trimAt.length) return false;
  return (look.trimWidth ?? 0) > 0 && !!c.trim && c.trim.toLowerCase() !== (c.base || '').toLowerCase();
}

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
 * follows on this part (partLooks).
 */
export function partLook(look, name, taken = [], frame = null, laceOff = []) {
  const edges = OWN_EDGES[name];
  if (!look) return look;
  if (!edges) {
    // an edge a band has taken is no edge of this part: no trim there and no lines
    if (!taken.length && !(laceOff.length && look.lace?.at?.length)) return look;
    const trimAt = Array.isArray(look.trimAt) ? look.trimAt.filter((e) => !taken.includes(e)) : null;
    const at = look.stripes?.at ? look.stripes.at.filter((e) => !taken.includes(e)) : null;
    const laceAt = look.lace?.at ? look.lace.at.filter((e) => !taken.includes(e) && !laceOff.includes(e)) : null;
    if ((!trimAt || trimAt.length === look.trimAt.length) && (!at || at.length === look.stripes.at.length) && (!laceAt || laceAt.length === look.lace.at.length)) return look;
    return { ...look, ...(trimAt ? { trimAt } : {}), ...(at ? { stripes: at.length ? { ...look.stripes, at } : null } : {}), ...(laceAt ? { lace: laceAt.length ? { ...look.lace, at: laceAt } : null } : {}) };
  }
  const out = { ...look, closure: null, belt: null, bow: (frame?.bowY != null && look.bow) || null };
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
    const own = partLook(look, p.name, taken, p.frame, p.name === 'hat' ? EDGES : p.name === 'petticoat' ? off : under);
    if (!own?.lace?.at?.length || !p.edges) return own;
    const at = own.lace.at.filter((name) => p.edges[name]);
    return at.length === own.lace.at.length ? own : { ...own, lace: at.length ? { ...own.lace, at } : null };
  });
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
  const d = { open, fine: false };
  const cl = closureOf(look);
  if (cl && f.frontTop != null && f.frontBottom != null && hi > f.frontBottom && lo < f.frontTop) {
    const two = cl.type === 'double', lace = cl.type === 'lacing';
    // a button, or an eyelet: its radius, and how far apart they are down the front
    const r = lace ? 0.003 : two ? 0.0065 : 0.006, pitch = lace ? 0.028 : two ? 0.08 : 0.075;
    // the first one's middle: under the neckline's trim; on an open front, under where the lapels start
    const above = laceW.neck || 0, below = laceW.hem || (part.edges?.hem ? 0 : laceW.waist) || 0, along = laceW.front || 0;
    const top = (open && f.lapelY != null ? Math.min(f.frontTop, f.lapelY) : f.frontTop) - Math.max(lace ? 0.018 : 0.028, above + trimW + r + 0.008);
    const bottom = lace && f.laceBottom != null ? Math.max(f.frontBottom, f.laceBottom) : f.frontBottom;
    const last = Math.floor((top - (bottom + below + trimW + r + 0.008)) / pitch);
    // on an open front they stand in from its edge, clear of the trim along it
    d.closure = { type: cl.type, color: hex(cl.color), r, pitch, top, last, y0: f.frontBottom, y1: f.frontTop, inset: Math.max(lace ? 0.012 : 0.022, along + trimW + r + 0.006) };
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
  return d.closure || d.belt || d.bow || d.stripes ? d : null;
}

// The shade painted in a gathered part's folds: the colour it goes toward (the flat look's shade over its base,
// ./item.js BAKED_SHADE), how far at a valley's deepest (`most`), and how much of that already at the seam
const FOLD_SHADE = Object.freeze({ tint: Object.freeze([0.62, 0.6, 0.68]), most: 0.55, seam: 0.3 });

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

// one button of a column, its middle `dx` across from the texel; the buttons run down from c.top, c.pitch apart
function paintButton(col, c, dx, y, tri) {
  const k = Math.floor((c.top - y) / c.pitch + 0.5);
  if (k < 0 || k > c.last) return;
  const dy = y - (c.top - k * c.pitch);
  const dist = Math.sqrt(dx * dx + dy * dy);
  // the cloth a little darker round it, then the button, darker toward its rim
  darken(col, 0.8, cover(c.r + 0.0014 - dist, tri));
  const k1 = cover(c.r - dist, tri);
  if (k1 > 0) mixInto(col, c.color, 1 - 0.4 * step(c.r * 0.5, c.r, dist), k1);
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
  } else if (c.type === 'lacing') {
    // the gap the lacing closes, a lace crossing it from each eyelet to the next one down on the other side, and
    // the eyelets
    const top = c.top, bottom = top - c.last * c.pitch;
    if (c.last < 1 || y > top + c.r + tri || y < bottom - c.r - tri) return;
    darken(col, 0.72, cover(0.006 - ax, tri) * cover(Math.min(top - y, y - bottom) + 0.004, tri));
    const t = frac((top - y) / c.pitch);
    if (y <= top && y >= bottom) {
      const lace = cover(0.003 - Math.min(Math.abs(x - 0.02 * (1 - 2 * t)), Math.abs(x + 0.02 * (1 - 2 * t))), tri);
      if (lace > 0) mixInto(col, c.color, 1, lace);
    }
    paintButton(col, c, ax - 0.02, y, tri);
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
//   width, metres), lines: [{ closed, length, scallops }] }, or null when the part has no such line
function laceLines(part, e, pitch, reach) {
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
  return { phase, turns, pitch: width, lines: lines.map((l) => ({ closed: l.closed, length: l.L, scallops: l.count })) };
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


// How many metres one unit of u and one unit of v cover on the cloth, averaged over the part by area.
function uvScale(part) {
  const { index: I, uv, restPosition: P } = part;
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
 * Bake one part's look. part: makeGarment's (uv, trim, restPosition, restNormal, index); look: the recipe's.
 * opts.texel: the cloth each texel covers, in metres (default 2.5 mm); opts.maxSize, opts.minSize: the texture's
 * bounds on each side (1024, 32).
 * The part's UVs are cropped to the rectangle it uses (a shell part uses a corner of the body's atlas), and the
 * texture is sized so a texel covers about `texel` of cloth each way.
 * → { width, height, rgb (Uint8Array, rows from v = 0), uv (Float32Array: the part's UVs in the texture), crop
 * ([u0, v0, u1, v1] of the part's own UVs), ms }
 */
export function bakePart(part, look, { texel = 0, maxSize = 0, minSize = 32 } = {}) {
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
  texel ||= details?.fine || lace ? DETAIL_TEXEL : 0.0025;
  if (lace) lace.dots = LACE.dot[1] * lace.width >= texel;
  // (lace's holes are a few millimetres across: a part with lace is baked up to twice as wide and as high)
  maxSize ||= lace ? 2048 : 1024;
  const front = details?.closure && details.open ? part.edges.front : null;
  const RC = part.restCloth || RP;
  const closure = details?.closure || null, zipOnEdge = !!front && closure.type === 'zip';
  const stripes = details?.stripes || null;
  // a gathered part's folds (./build.js hangStrip): how many across its UVs, which way they start, and where down
  // the part they deepen
  const folds = look?.gathers && part.folds ? part.folds : null;
  // a hood's inside (./build.js hoodOf): its UVs above the top of its rim, in the lining's colour
  const inside = look?.inside && part.inside && look.colors?.lining ? { to: part.inside.to, colour: hex(look.colors.lining) } : null;
  const col = [0, 0, 0], lc = [0, 0];
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (let i = 0; i < uv.length; i += 2) {
    if (uv[i] < u0) u0 = uv[i]; if (uv[i] > u1) u1 = uv[i];
    if (uv[i + 1] < v0) v0 = uv[i + 1]; if (uv[i + 1] > v1) v1 = uv[i + 1];
  }
  const [su, sv] = uvScale(part);
  const clampSize = (x) => Math.min(maxSize, Math.max(minSize, nextPow2(x)));
  const W = clampSize((u1 - u0) * su / texel), H = clampSize((v1 - v0) * sv / texel);
  // a margin of two texels round the part, so its edge texels are inside the texture
  const mu = (2 * (u1 - u0)) / W, mv = (2 * (v1 - v0)) / H;
  u0 -= mu; u1 += mu; v0 -= mv; v1 += mv;
  const cu = 1 / (u1 - u0), cv = 1 / (v1 - v0);
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) { out[i] = (uv[i] - u0) * cu; out[i + 1] = (uv[i + 1] - v0) * cv; }

  const base = hex(look?.colors?.base), pat = hex(look?.colors?.pattern), trm = hex(look?.colors?.trim);
  const type = BAKED_PATTERNS.includes(look?.pattern?.type) ? look.pattern.type : 'none';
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
  const p = [0, 0, 0], n = [0, 0, 0];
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
      let col0, col1, col2, cx0, cy0;
      if (type === 'camo') {
        const m = patternAt(type, scale, p, n, tri);
        const c = m < 0.25 ? base : m > 0.75 ? pat : camoMid;
        col0 = c[0]; col1 = c[1]; col2 = c[2];
      } else {
        const m = type === 'none' ? 0 : patternAt(type, scale, p, n, tri);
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
      if (details && (details.belt || details.bow || zipOnEdge)) {
        // over the trim: a zip's teeth along an open front's edge, a belt across a waistband, a bow on the neckline's band
        // (and over the lace: what they cover has no holes)
        INK = 0;
        col[0] = col0; col[1] = col1; col[2] = col2;
        cx0 = w0 * RC[3 * a] + w1 * RC[3 * b] + w2 * RC[3 * c]; cy0 = w0 * RC[3 * a + 1] + w1 * RC[3 * b + 1] + w2 * RC[3 * c + 1];
        if (zipOnEdge) paintClosure(col, closure, true, cx0, cy0, n[2], w0 * front[a] + w1 * front[b] + w2 * front[c], eg, tri);
        if (details.belt) paintBelt(col, details.belt, details.open, cx0, cy0, n[2], tri);
        if (details.bow) paintBow(col, details.bow, cx0, cy0, n[2], tri);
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
