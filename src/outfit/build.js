// Building a garment from a recipe, on a body read by ./body.js. Two builders, as the families name them:
//
// - **shell:** the body's own skin, cut to the garment's outline by a few signed fields (hem, neckline, cuffs …),
//   pushed out by clearance, ease and the cloth's thickness, relaxed, and kept outside the skin. Each vertex keeps
//   the weights and atlas UVs of the skin it came from.
// - **lathe:** rings swept round a vertical axis, each ring at least as wide as the body inside it (skirts, a dress's
//   or a robe's skirt, an apron's panel, hats).
//
// The values keep the meanings of the first clothing generator, whose garments these reproduce (OUTFIT-PLAN.md §4
// step 3, slice 2; every vertex compared once against a dump of its meshes, and test/outfit-build.test.mjs checks a
// sample of that). One thing is
// deliberately not reproduced: its lathe weights summed to less than 1 below the knee, which shrank those skirts
// toward the origin when skinned; ours sum to 1. The witch hat's shape is our own.
//
// Plain arrays, no three.js. Positions are worked in doubles and stored as Float32 only in the output.

import { AS_BEFORE } from './then.js';
import { makeSurface, nearest, rayHit } from '../fit/geom.js';
import { invert, hypot } from '../math.js';
import { FAMILIES, FIELDS, opensFront, hasSeams } from './families.js';
import { outfitLandmarks } from './levels.js';
import { BODY_REGIONS } from './body.js';
import { clearInner, clearHung, layerGap } from './clear.js';
import { clearMesh, hangsAsSkirt } from './clearmesh.js';
import { tieOf, bowOf } from './neckwear.js';
import { earsOf, tailOf, tailLine, glassesOf } from './pins.js';
import { planSwing, freedom, ringShares, swingSkin, tailRows, tailSkin, tailLifts, planTail } from './swing.js';
import { placeList, applyPlace, coveredPlaced, isPlacedPair } from './place.js';

/**
 * The builders' version, written with a recipe into an item: a rebuild by another version may differ, so an item is
 * built again from its recipe only by the version that made it (FITTING.md §5.8).
 * 3 (2026-12-08): an open front meets its neckline beside the neck, with no step; a strap top's straps cross the
 * shoulder (about 3 cm wide); a skirt's rings take the body's reach from all of its skin, each over its own band of
 * height; pleats and a hem's wave are drawn on columns that fit them; a seam's two sides are pushed out over an
 * inner garment as one and keep one normal, and a pushed part's normals take their side from its triangles.
 * 4 (2026-12-09): within 5 cm of its open edge a shell is pushed out over what is worn under it the way it was
 * grown from the skin, not along its own normal, which leans over the edge: a hem goes out and no longer down, and
 * an open front's two edges no longer cross (./clear.js turnEdges).
 * (2026-12-11, still 4: no cloth is in another place, so an item made before is still what its recipe builds, and
 * built again it has the new weights.) A skirt's and a dress's cloth, with nothing swinging, takes the skin's
 * weights where it lies close to the legs, and in front of the legs the hips keep no more of it than a thigh raised
 * level leaves room for (sweepSkirt; a robe's skirt and an apron's panel are as they were). A skirt takes a slit, a
 * value recipes made before do not hold.
 * (2026-12-28, still 4, as above.) A robe that swings hangs behind the legs from chains that go with the calves
 * (./swing.js SWING.robe), and both robes' presets swing.
 * (2026-12-30, still 4, as above.) A tail that swings lifts as its wearer's back bends (./swing.js LIFT), and a cat's
 * and a fox's presets swing. A choker stays on the neck under a neckline or a collar (./clear.js `inside`).
 */
export const OUTFIT_BUILDER_VERSION = 4;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
// how far a robe's skirt and an apron's panel are swept outside the skirt under them, metres; and what they keep off one
// known only as a mesh (./clearmesh.js)
const ROBE_OFF = 0.024, APRON_OFF = 0.012;

// ---- what a recipe asks the builders for ------------------------------------------------------------------------

/** The values a build reads: every field at its default, then the recipe's. */
export function buildValues(recipe) {
  const v = {};
  for (const [k, f] of Object.entries(FIELDS)) if (!f.optional) v[k] = f.default;
  return Object.assign(v, recipe.values);
}

/**
 * Whether a garment built from this recipe, over these, could have bones of its own (makeGarment's `rig`): only cloth
 * that swings has, and it swings by its own recipe's `swing` or, for an apron or a robe, by the dress's or the skirt's
 * under it (./layers.js swingOf). False: it has none, for certain. True: it may. (Wearing asks, to spare a build:
 * fit/worn.js recipeRig.)
 */
export const mayHaveBones = (recipe, over = []) => [recipe, ...over].some((r) => (buildValues(r).swing ?? 0) > 0);

const isLegs = (fam) => fam === 'legs';
// where a leg garment's hem is, and where a shoe's or a boot's top is (heights on the body it is cut on)
const legsHemY = (v, L) => lerp(L.crotchY - 0.05, L.ankleY - 0.02, v.length);
const footwearTopY = (st, v, L) => (st === 'boot' ? lerp(0.2, 0.46, v.length) : lerp(L.ankleY - 0.005, L.ankleY + 0.05, v.length));

/**
 * Whether a leg garment's cloth comes down to a shoe's or a boot's top (its hem at or below that top, on the
 * landmarks L of the body both are cut on: ./levels.js outfitLandmarks): where it does, the two lie against each
 * other. legs, footwear: recipes. False for any other pair.
 */
export function legsReach(legs, footwear, L) {
  if (legs?.family !== 'legs' || footwear?.family !== 'footwear') return false;
  return legsHemY(buildValues(legs), L) <= footwearTopY(footwear.style, buildValues(footwear), L);
}

/**
 * The standard body's leg landmarks (Spec's outfit body, ./levels.js outfitLandmarks), for what is read from recipes
 * alone and must be the same on every body: the order between a leg garment and footwear (FITTING.md §5.8 rule 9).
 */
export const SPEC_LEGS = Object.freeze({ crotchY: 0.8006, kneeY: 0.5007, ankleY: 0.0859 });

/** Whether a leg garment comes down to a shoe's or a boot's top, read on the standard body (legsReach on SPEC_LEGS). */
export const legsMeet = (legs, footwear) => legsReach(legs, footwear, SPEC_LEGS);

/**
 * Whether footwear lies over a leg garment that comes down to it (FITTING.md §5.8 rule 9): `out` on the leg garment
 * puts it over; otherwise (`in`, or none) how loose each is decides, read from the two
 * recipes alone on the standard body's landmarks: the footwear goes over when its grown offset at its top is at least
 * the leg garment's widest grown offset between the ankle and that top. (A boot built over trousers wider than it
 * balloons; trousers over a boot hang over it.) `in` is taken only where that test puts the footwear over: trousers too
 * wide for the footwear are worn over it (legTuckTaken says whether it was). legs, footwear: recipes.
 */
export function legTuckTaken(legs, footwear) {
  return buildValues(legs).legTuck !== 'in' || !legsMeet(legs, footwear) || footwearOverLegs(legs, footwear);
}

/** (above) */
export function footwearOverLegs(legs, footwear) {
  const lv = buildValues(legs);
  if (lv.legTuck === 'out') return false;
  const fv = buildValues(footwear), L = SPEC_LEGS, top = footwearTopY(footwear.style, fv, L);
  const lo = clothOffsets('legs', legs.style, lv), fo = clothOffsets('footwear', footwear.style, fv);
  const at = fo.clear + fo.thick + fo.ease + (footwear.style === 'boot' && top > L.ankleY + 0.04 ? fv.fit * 0.01 : 0);
  let widest = 0;
  for (let k = 0; k <= 10; k++) {
    const y = L.ankleY + (top - L.ankleY) * k / 10;
    widest = Math.max(widest, lo.clear + lo.thick + lo.ease + (legs.style === 'trousers' && y < L.kneeY ? lv.flare * (L.kneeY - y) * 0.18 : 0));
  }
  return at >= widest;
}
const isUpper = (fam) => fam === 'top' || fam === 'outer' || fam === 'dress';

// cloth offsets: clearance off the skin, ease (looseness), thickness, and relaxing passes
function clothOffsets(fam, st, v) {
  const t = 0.0015 + v.thickness * 0.008;
  if (fam === 'outer') return { clear: 0.004, ease: 0.008 + v.fit * 0.05, thick: t + 0.003, passes: 4 + Math.round(v.fit * 10) };
  if (fam === 'top' && (st === 'loose' || st === 'cardigan')) return { clear: 0.004, ease: 0.006 + v.fit * 0.045, thick: t, passes: 4 + Math.round(v.fit * 10) };
  if (fam === 'legs' && st === 'trousers') return { clear: 0.003, ease: 0.003 + v.fit * 0.03, thick: t, passes: 2 + Math.round(v.fit * 6) };
  if (fam === 'legs') return { clear: 0.0018, ease: v.fit * 0.01, thick: t * 0.5, passes: 1 };
  if (fam === 'socks') return { clear: 0.0018, ease: 0.001, thick: t * 0.5, passes: 1 };
  if (fam === 'gloves') return { clear: 0.002, ease: 0.001, thick: t * 0.6, passes: 1 };
  // a band round the neck, a limb or the waist: close, and thinner than a garment's cloth for the same value
  // skin-tight (FITTING §5.4.1, band 1)
  if (fam === 'inner') return { clear: 0.0015, ease: 0, thick: t * 0.5, passes: 1 };
  if (isRing(fam, st)) return { clear: 0.0016, ease: v.fit * 0.012, thick: t * 0.6, passes: 1 };
  if (fam === 'footwear' && st === 'shoe') return { clear: 0.004, ease: 0.005, thick: t + 0.002, passes: 3 };
  if (fam === 'footwear') return { clear: 0.004, ease: 0.004 + v.fit * 0.02, thick: t + 0.002, passes: 3 };
  if (fam === 'apron') return { clear: 0.02, ease: 0.004, thick: t, passes: 3 };
  return { clear: 0.0028, ease: 0.002 + v.fit * 0.04, thick: t, passes: 2 + Math.round(v.fit * 9) };
}

// The neckline of an upper garment: the height it is cut at beside the neck, how far it dips at the front and the
// back, and its half width. `frontY` is its lowest point, at the front centre.
function necklineOf(v, L) {
  const turtle = v.neckline === 'turtle';
  const cutY = turtle ? L.neckBaseY + 0.055 : L.neckBaseY - 0.012;
  const half = v.neckline === 'boat' ? 0.16 : v.neckline === 'v' ? 0.08 : 0.09;
  const front = (turtle ? 0 : 0.03) + v.neckDepth * (v.neckline === 'boat' ? 0.05 : 0.17);
  const back = 0.012 + v.neckDepth * 0.03;
  return { cutY, half, front, back, frontY: cutY - front };
}

// where an upper garment's shell ends, a pair of trousers' or a skirt's top, and a skirt's hem
// where a robe's skirt starts (`drop`: from the waist to the high hip), its body shut down to 3 cm under that; the
// lower it starts the more room its skirt is given, as the square of how far (at 1, 6 cm more all round; at 0.7, 3 cm),
// so that a thigh raised to sit does not come up through it
const DROP_ROOM = 0.06;
const robeTopY = (v, L) => lerp(L.waistY - 0.005, L.highHipY, clamp01(v.drop ?? 0));
const upperHemY = (fam, st, v, L) => (st === 'robe' ? robeTopY(v, L) - 0.03 : fam === 'dress' ? L.waistY - 0.035 : lerp(L.underbustY, L.crotchY + 0.035, v.length));
const waistTopY = (v, L) => lerp(L.highHipY - 0.01, L.waistY + 0.01, v.rise);
const skirtHemY = (v, L) => lerp(L.crotchY - 0.03, L.ankleY + 0.02, v.length);

// A strap top's strap: how far from the middle its outer line is, and how far inside that the neckline's side starts
// to climb (the strap over the shoulder comes out about a centimetre narrower, the climb being a slope).
const STRAP_OUTER = 0.105, STRAP_WIDE = 0.04;

// How far from the middle an open front (an outer layer's, a cardigan's) is cut at a height: a gap that widens above the underbust, and
// is never wider than the neckline it runs up into (so the two meet beside the neck and not out on the shoulder).
// Where the widening gap reaches that width it turns into it over a centimetre or so, not at a corner.
const frontHalf = (v, L, y) => {
  const most = necklineOf(v, L).half + 0.002, gap = 0.004 + v.open * 0.02 + Math.max(0, y - L.underbustY) * v.open * 0.7;
  const k = 0.012, h = clamp01(0.5 + 0.5 * (most - gap) / k);
  return lerp(most, gap, h) - k * h * (1 - h);
};

// ---- bands on an edge: collars and cuffs ---------------------------------------------------------------------------

const hasSleeve = (fam, st, v) => isUpper(fam) && st !== 'straps' && v.sleeve > 0.02;
// how long a band cuff is: it takes the sleeve's last stretch, never more than six tenths of it
function bandCuffLength(fam, st, v, L) {
  if (v.cuff !== 'band' || !hasSleeve(fam, st, v)) return 0;
  const span = (L.wristX - 0.012 - (L.shoulderX + 0.035)) * v.sleeve;
  if (span < 0.03) return 0;
  return Math.min(lerp(0.015, 0.07, v.cuffSize ?? 0.5), span * 0.6);
}
// where a sleeve's shell ends along the arm: at the sleeve's end, or where its band cuff starts
function sleeveEndX(fam, st, v, L) {
  const end = lerp(L.shoulderX + 0.035, L.wristX - 0.012, v.sleeve), band = bandCuffLength(fam, st, v, L);
  return band ? end - band : end;
}

/**
 * The bands a recipe asks for on its edges, or null: a collar on the neckline, cuffs on the sleeves' ends. Each is
 * made one of two ways. `past`: the strip of skin just beyond the shell's edge, grown as the shell is, its base on
 * the shell's edge (a stand collar, a band cuff). `turned`: the shell's own cloth within `width` of the edge, lifted
 * off it and folded at the edge (a flat or round collar, a turned-back cuff).
 * → { collar?, cuff? }: { name, edge, how: 'past' | 'turned', … }
 */
function bandsOf(fam, st, v, L, hooded = false) {
  const out = {};
  const size = (k) => clamp01(v[k] ?? 0.5);
  // a hood is sewn to the neckline, so a garment with one has no collar
  if (!hooded && (fam === 'top' || fam === 'dress' || fam === 'outer') && st !== 'straps' && v.collar && v.collar !== 'none') {
    const nk = necklineOf(v, L), s = size('collarSize');
    if (v.collar === 'stand') {
      // up the neck to a level, a little lower at the front, never into the chin
      const topY = Math.min(nk.cutY + lerp(0.02, 0.055, s), L.neckBaseY + 0.05);
      if (topY - nk.cutY > 0.008) out.collar = { name: 'collar', edge: 'neck', how: 'past', far: (q) => topY - 0.006 * ease(L.neckZ - 0.02, L.neckZ + 0.04, q.p[2]) - q.p[1], snug: 1 };
    } else if (opensFront(fam, v)) {
      // on an open front the collar runs on down the front's edge as lapels, as far as where the opening starts to
      // widen (detailFrame's lapelY, where a painted closure's buttons start)
      const flat = v.collar === 'flat', breakY = L.underbustY;
      // the armhole's line down the front: a collar and its lapels end inside it, off the sleeve. How far inside it
      // a place of the cloth is (q.o, turnLapels), is its room; a width is held to the room there, as one rounded
      // cut, not two.
      // Over the top of the shoulder the line is the shoulder's own, on the skin, as a top's collar has it: the
      // neckline's edge is nearly on it there.
      const armX = L.shoulderX - 0.006;
      const room = (q) => lerp(armX - Math.abs(q.o[0]), L.shoulderX - Math.abs(q.s[0]), ease(L.shoulderY - 0.03, L.shoulderY + 0.005, q.s[1]));
      // where the front's edge is still the front's: to the neckline's lowest point, or, on a front open as wide as
      // the neckline, to a little under the shoulder line
      const topY = Math.min(nk.frontY, L.shoulderY - 0.012), span = Math.max(0.03, topY - breakY);
      if (flat) {
        // notched: a lapel is the front turned back, so it is as wide as the opening it leaves, and a little more
        // where the two fronts would lap over (which is all a nearly closed front has): a straight line from nothing
        // at the break to its point at the gorge. The collar above it stops short at a notch.
        const wide = lerp(0.025, 0.05, s), most = lerp(0.028, 0.065, s), by = lerp(0.7, 1.15, s), over = lerp(0.012, 0.028, s);
        const base = frontHalf(v, L, breakY);
        const cut = (y) => Math.min(most, by * (frontHalf(v, L, y) - base) + over * clamp01((y - breakY) / span));
        // the gorge: four fifths of the way up the front's edge, or lower, where the lapel has all the room there is
        // (a lapel's point is where it is widest)
        let gorgeY = breakY + 0.8 * span;
        for (let y = breakY + 0.03; y < gorgeY; y += 0.002) if (cut(y) >= armX - frontHalf(v, L, y)) { gorgeY = y; break; }
        out.collar = {
          name: 'collar', edge: 'neck', how: 'turned', flare: 0.003, notch: null, room,
          cap: (q) => L.shoulderX - Math.abs(q.s[0]),
          width: () => wide,
          lapel: {
            edge: 'front', above: breakY, flare: 0.004, gorgeY,
            width: (q) => cut(q.s[1]),
            // the two are sewn together for the seam's length out from the fold, then the collar's end leans away
            seam: Math.min(wide, cut(gorgeY)) * 0.5, lean: 1.2,
          },
        };
      } else {
        // a shawl: one band, narrow round the neck (the shoulders leave it little room), fullest over the chest
        // and gone at the break
        const round = lerp(0.02, 0.035, s), full = lerp(0.035, 0.075, s), up = Math.max(0.03, nk.cutY - breakY);
        // (a parabola for the fullness, not a sine: every engine gives the same bits)
        const width = (q) => { const t = clamp01((q.s[1] - breakY) / up); return round * t * t * (3 - 2 * t) + (full - round * 0.5) * 4 * t * (1 - t); };
        out.collar = {
          name: 'collar', edge: 'neck', how: 'turned', flare: 0.003, notch: null, room,
          cap: (q) => L.shoulderX - Math.abs(q.s[0]),
          width: () => round,
          lapel: { edge: 'front', above: breakY, flare: 0.004, gorgeY: null, width },
        };
      }
    } else {
      const flat = v.collar === 'flat';
      const back = flat ? lerp(0.02, 0.045, s) : lerp(0.025, 0.06, s), point = flat ? lerp(0.015, 0.04, s) : 0;
      out.collar = {
        name: 'collar', edge: 'neck', how: 'turned', flare: 0.003,
        // wider toward the front, where a flat collar has its points
        width: (q) => back + point * ease(L.neckZ + 0.03, L.neckZ + 0.09, q.s[2]),
        // never past the shoulder, onto the sleeve
        cap: (q) => L.shoulderX - Math.abs(q.s[0]),
        // the gap at the front: a flat collar's opens downward from the neckline's lowest point, into two points;
        // a round collar's ends meet there and are rounded
        notch: flat ? (q) => (q.s[2] > L.neckZ ? Math.abs(q.s[0]) - (0.004 + Math.max(0, nk.frontY - q.s[1]) * 0.6) : 1) : null,
        front: flat ? null : (q) => (q.s[2] > L.neckZ ? Math.abs(q.s[0]) - 0.003 : 1),
        radius: flat ? 0 : back * 0.85,
      };
    }
  }
  if (hasSleeve(fam, st, v) && v.cuff && v.cuff !== 'none') {
    const s = size('cuffSize');
    if (v.cuff === 'band') {
      const len = bandCuffLength(fam, st, v, L), end = lerp(L.shoulderX + 0.035, L.wristX - 0.012, v.sleeve);
      const onArm = (q) => clamp01((q.r.arm + q.r.hand) * 2);
      if (len) out.cuff = { name: 'cuff', edge: 'cuff', how: 'past', far: (q) => end - Math.abs(q.p[0]) * onArm(q), snug: 0 };
    } else {
      const span = (L.wristX - 0.012 - (L.shoulderX + 0.035)) * v.sleeve, w = Math.min(lerp(0.03, 0.09, s), span * 0.8);
      if (w > 0.012) out.cuff = { name: 'cuff', edge: 'cuff', how: 'turned', flare: 0.005 + s * 0.006, width: () => w, notch: null };
    }
  }
  return out.collar || out.cuff ? out : null;
}

const FAR = 1 << 24, NOTCH = 1 << 25; // a band's own cut lines: its free edge, a collar's front gap
const SEAM = 1 << 26; // and where a collar and its lapel are sewn together

/** The parts a collar and cuffs are built as, in the order a garment has them (after its shell and its skirt). */
export const BAND_NAMES = Object.freeze(['collar', 'cuff']);
const BAND_FRAME = Object.freeze({});
// a cuff is a sleeve's end: buttons can be painted on it (./bake.js)
const CUFF_FRAME = Object.freeze({ sleeve: 1 });

// ---- a band round the neck, a limb or the waist ------------------------------------------------------------------

// a choker goes on the neck, under a neckline that lies on its lower edge or stands off beside it, and over cloth only
// where that lies this close all round, as a turtleneck does (./clear.js `inside`). Until 2026-12-30 every cloth
// counted: a sewn top's neckline held it 1 to 3 cm off the neck all round
const CHOKER_ROOM = 0.004;
const isRing = (fam, st) => fam === 'wrap' || (fam === 'neckwear' && st === 'choker');
const apart = (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const toward = (a, b) => { const l = apart(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; };
// a joint on the left of the body, where the bands are measured (the other side is its mirror)
const leftOf = (p) => (p ? [Math.abs(p[0]), p[1], p[2]] : null);

/**
 * How far along a limb's own line a point is, from its end (the wrist, the ankle; the base of the neck) up: along the
 * lower bone as far as the joint, and along the upper bone from there. path: [end, joint, top?]. A band's edges are
 * where this is level, so they cross the bone squarely where a level height would cut a leaning neck at a slant;
 * round a bent joint they fan from one bone's square to the other's, without a step.
 */
function alongLimb(path, x, y, z) {
  const [e, m, top] = path, u = toward(e, m);
  const s = (x - e[0]) * u[0] + (y - e[1]) * u[1] + (z - e[2]) * u[2];
  if (!top) return s;
  const w = toward(m, top);
  return Math.min(s, apart(e, m)) + Math.max(0, (x - m[0]) * w[0] + (y - m[1]) * w[1] + (z - m[2]) * w[2]);
}

/**
 * Where a band is: `on` (what it goes round: 'neck', 'arm', 'leg', 'waist'), `from` and `to` (its lower and upper
 * edges: heights for the waist, metres along the limb's line from the wrist or the ankle up, or along the neck's from
 * its base up), `width`, and `path` (the joints that line runs through, on the body's left). v: buildValues'; L: the
 * body's landmarks; J: its joints. null on a body without the bones.
 *   - a choker is 8 to 40 mm wide (35 on Spec: no wider than the neck's own skin), between 4 mm above the neck's
 *     joint and 0.53 of the way from it to the head's, where the skin under the chin starts;
 *   - an arm's band has its upper edge 3 cm above the wrist at the least and 5 cm short of the shoulder at the most,
 *     a leg's 5 cm above the ankle and 3 cm under the crotch; from there it is 12 mm wide or more, to the wrist (2 cm
 *     above the ankle) at the most, its width growing as the square of `length` (so the narrow end is fine to set);
 *   - a belt is 15 to 90 mm wide, its middle between the high hip and the waist.
 */
export function ringSpan(fam, st, v, L, J) {
  if (fam === 'neckwear') {
    const a = J.neck, b = J.head;
    if (!a || !b) return null;
    // the neck's own skin: above 0.53 of the way to the head's joint the front of the neck is the head's (under the
    // chin), which no garment is cut from
    const N = apart(a, b), low = 0.004, high = 0.53 * N, w = Math.min(lerp(0.008, 0.04, v.length), high - low);
    const mid = lerp(low + w / 2, high - w / 2, v.rise);
    return { on: 'neck', from: mid - w / 2, to: mid + w / 2, width: w, path: [a, b] };
  }
  if (st === 'waist') {
    const mid = lerp(L.highHipY - 0.01, L.waistY + 0.01, v.rise), w = lerp(0.015, 0.09, v.length);
    return { on: 'waist', from: mid - w / 2, to: mid + w / 2, width: w, path: null };
  }
  const arm = st === 'arm';
  const path = (arm ? [J.leftHand, J.leftLowerArm, J.leftUpperArm] : [J.leftFoot, J.leftLowerLeg, J.leftUpperLeg]).map(leftOf);
  if (path.some((p) => !p)) return null;
  const lower = apart(path[0], path[1]);
  const most = arm ? lower + apart(path[1], path[2]) - 0.05 : lower + (L.crotchY - path[1][1]) - 0.03;
  const least = arm ? 0 : 0.02;
  const to = lerp(least + 0.03, most, v.rise);
  const w = Math.min(0.012 + (most - 0.012) * v.length * v.length, to - least);
  return { on: st, from: to - w, to, width: w, path };
}

// A band's normals turned square to what it goes round (the waist's upright line, the neck's line, the bone of the
// arm or the leg each vertex is on), in place; the way it is then pushed out over what is worn under it (./clear.js
// pushes along a part's normals). → the normals it had
function squareToLimb(body, part, fam, st) {
  const had = part.normal.slice(), J = body.joints, N = part.normal, P = part.position;
  // (a part is in the body mesh's own space; the bands' bodies are in bind space, as growShell's target is)
  if (body.meshWorld) return null;
  let line;
  if (fam === 'neckwear') { const u = J.neck && J.head ? toward(J.neck, J.head) : [0, 1, 0]; line = () => u; }
  else if (st === 'waist') { const u = [0, 1, 0]; line = () => u; }
  else {
    const names = st === 'arm' ? ['Hand', 'LowerArm', 'UpperArm'] : ['Foot', 'LowerLeg', 'UpperLeg'];
    const sides = ['left', 'right'].map((side) => {
      const [e, m, t] = names.map((n) => J[`${side}${n}`]);
      return e && m && t ? { m, lower: toward(e, m), upper: toward(m, t) } : null;
    });
    line = (x, y, z) => {
      const s = sides[x >= 0 ? 0 : 1] || sides[0] || sides[1];
      if (!s) return [0, 1, 0];
      return (x - s.m[0]) * s.upper[0] + (y - s.m[1]) * s.upper[1] + (z - s.m[2]) * s.upper[2] > 0 ? s.upper : s.lower;
    };
  }
  for (let i = 0; i < part.count; i++) {
    const k = 3 * i, u = line(P[k], P[k + 1], P[k + 2]);
    const d = N[k] * u[0] + N[k + 1] * u[1] + N[k + 2] * u[2];
    const x = N[k] - d * u[0], y = N[k + 1] - d * u[1], z = N[k + 2] - d * u[2], l = hypot(x, y, z);
    if (l > 1e-3) { N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l; }
  }
  return had;
}

// a band's two cuts: the skin between its edges, round the neck, one or both arms or legs, or the waist. Cut on Spec as
// every shell is (a worn item keeps its mesh on every body: ../fit/worn.js builds it again only where it is the same
// mesh, and otherwise it is carried by its bones), so on a reshaped body a band is as much wider or narrower as what
// it goes round is longer or shorter: a choker 18 mm wide on Spec is 25 to 29 mm on the longest neck
function ringFields(fam, st, v, L, J) {
  const ring = ringSpan(fam, st, v, L, J);
  if (!ring) return [{ hem: false, f: () => -1 }];
  let at;
  if (ring.on === 'waist') at = (q) => q.p[1];
  // skin that moves mostly with the head (under the jaw) is above any choker; the neck's own skin leans on the head
  // a little all the way up, and stays where it is
  else if (ring.on === 'neck') at = (q) => alongLimb(ring.path, q.p[0], q.p[1], q.p[2]) + clamp01((q.r.head - 0.6) / 0.3) * 0.3;
  // skin that is not the limb's is past its top: the body beside a raised arm, the other leg
  else if (ring.on === 'arm') at = (q) => alongLimb(ring.path, Math.abs(q.p[0]), q.p[1], q.p[2]) + (1 - clamp01((q.r.arm + q.r.hand) * 2));
  else at = (q) => alongLimb(ring.path, Math.abs(q.p[0]), q.p[1], q.p[2]) + (1 - clamp01((q.r.leg + q.r.foot) * 2));
  const out = [
    { hem: true, edge: 'upper', f: (q) => ring.to - at(q) },
    { hem: true, edge: 'lower', f: (q) => at(q) - ring.from },
  ];
  // one side alone (the wearer's left is +x): the middle of the body is far from any limb's band, so this cuts none
  if (ring.path && ring.on !== 'neck' && v.side === 'left') out.push({ hem: false, f: (q) => q.p[0] });
  if (ring.path && ring.on !== 'neck' && v.side === 'right') out.push({ hem: false, f: (q) => -q.p[0] });
  return out;
}

// The outline: each field keeps the skin where f(vertex) >= 0. `hem` fields also measure the trim band, each as
// the edge it names (families.js EDGES); a `trimOnly` field draws trim without cutting. An armhole's field is in
// region weight, not metres.
function outline(fam, st, v, L, J = null) {
  if (isRing(fam, st)) return ringFields(fam, st, v, L, J || {});
  const out = [];
  const onArm = (q) => clamp01((q.r.arm + q.r.hand) * 2);
  if (isUpper(fam)) {
    const hemY = upperHemY(fam, st, v, L);
    out.push({ hem: true, edge: fam === 'dress' || st === 'robe' ? 'waist' : 'hem', f: (q) => q.p[1] - hemY });
    // the neckline, deeper at the front than the back; away from the neck it grows, so the arms (level with the
    // shoulders in the T-pose) are neither cut nor trimmed
    const { cutY, half, front, back } = necklineOf(v, L);
    const across = (x) => (v.neckline === 'v' ? Math.max(0, 1 - Math.abs(x) / half) : Math.max(0, 1 - (x / half) ** 2));
    // Where the neckline's side is: beyond it the cut climbs away, so the shoulders and the arms keep their cloth.
    // A strap top's is inside its straps, whatever the neckline (until builder 3 it was the neckline's own, which
    // at the top of the shoulder is as far out as the strap's outer line: the strap narrowed to nothing there).
    const side = st === 'straps' ? Math.min(half + 0.015, STRAP_OUTER - STRAP_WIDE) : half + 0.015;
    out.push({
      hem: true, edge: 'neck',
      f: (q) => {
        const depth = lerp(back, front, ease(-0.02, 0.03, q.p[2] - L.neckZ));
        return cutY - depth * across(q.p[0]) - q.p[1] + Math.max(0, Math.abs(q.p[0]) - side) * 3;
      },
    });
    if (st === 'straps' || v.sleeve <= 0.02) {
      out.push({ hem: true, edge: 'cuff', f: (q) => 0.42 - (q.r.arm + q.r.hand) });
      // a strap's outer line is the top of the armhole, so it is the cuff's edge (named neck until bake 3)
      if (st === 'straps') out.push({ hem: true, edge: 'cuff', f: (q) => (STRAP_OUTER - Math.abs(q.p[0])) + Math.max(0, L.shoulderY - 0.09 - q.p[1]) * 2 });
    } else {
      const endX = sleeveEndX(fam, st, v, L);
      out.push({ hem: true, edge: 'cuff', f: (q) => endX - Math.abs(q.p[0]) * onArm(q) });
    }
    if (opensFront(fam, v)) {
      out.push({
        hem: true, edge: 'front',
        // on the body's front. Over the top of the shoulders that reaches back to the neck's own middle, so the cut
        // runs on until it meets the neckline (until builder 3 it stopped at a wall a little behind the chest, which
        // the edge then followed). Lower down the wall stays, in front of the small of the back.
        f: (q) => (q.p[2] > (q.p[1] > L.shoulderY ? L.neckZ : L.hipsZ + 0.02) ? Math.abs(q.p[0]) - frontHalf(v, L, q.p[1]) : 1),
      });
    }
  } else if (fam === 'inner') {
    out.push(...innerFields(st, v, L));
  } else if (isLegs(fam)) {
    const top = waistTopY(v, L);
    const hemY = legsHemY(v, L);
    out.push({ hem: true, edge: 'waist', f: (q) => top - q.p[1] });
    out.push({ hem: true, edge: 'hem', f: (q) => q.p[1] - hemY });
  } else if (fam === 'apron') {
    // the bib, a front panel from the waist to above the bust
    const top = L.underbustY + 0.075, bottom = L.waistY - 0.03;
    out.push({ hem: true, edge: 'neck', f: (q) => top - q.p[1] });
    out.push({ hem: false, f: (q) => q.p[1] - bottom });
    out.push({ hem: true, edge: 'side', f: (q) => (0.052 + (top - q.p[1]) * 0.12) - Math.abs(q.p[0]) });
    out.push({ hem: false, f: (q) => q.n[2] - 0.25 });
  } else if (fam === 'socks') {
    const top = lerp(L.ankleY + 0.05, L.crotchY - 0.07, v.length);
    out.push({ hem: true, edge: 'cuff', f: (q) => top - q.p[1] });
  } else if (fam === 'footwear') {
    const top = footwearTopY(st, v, L);
    out.push({ hem: true, edge: 'cuff', f: (q) => top - q.p[1] });
    out.push({ hem: true, edge: 'sole', trimOnly: true, f: (q) => (q.p[1] + 0.004) * 0.9 });
  } else if (fam === 'gloves') {
    const cut = L.wristX - 0.02 - v.length * 0.14;
    out.push({ hem: true, edge: 'cuff', f: (q) => Math.abs(q.p[0]) * onArm(q) - cut });
  }
  return out;
}

// Underwear and swimwear (family `inner`), cut from the skin like every shell. A top's band runs round under the
// bust; its upper edge comes up over each cup (`cover`), down between them (`gore`), out under the arms and round the
// back at the band's height, with a strap from each cup over the shoulder to the band behind. A bandeau's runs round
// with no straps. A bottom's waist sits at `rise`; its leg openings climb from the crotch to the side of the hip
// (`cut`), less far behind, where the cloth covers the seat. A suit is a top and a bottom in one: no band's hem, no
// waist, and its back comes up higher than a band.
function innerFields(st, values, L) {
  const out = [];
  // the values came after recipe version 1, so a recipe may leave them out (families.js FIELDS)
  const v = { ...values };
  for (const k of ['cover', 'gore', 'cut', 'straps', 'strapWidth']) v[k] ??= FIELDS[k].default;
  // 1 on the front of the body and its sides, easing to 0 behind them (the seat, the back)
  const front = (q) => ease(L.hipsZ - 0.045, L.hipsZ + 0.005, q.p[2]);
  if (st !== 'brief') {
    const suit = st === 'suit';
    const hemY = lerp(L.underbustY - 0.012, L.waistY + 0.01, v.length); // levels.js lengthSpan
    const cupY = lerp(L.underbustY + 0.045, L.underbustY + 0.105, v.cover);
    const bandTop = suit ? L.underbustY + 0.03 : hemY + 0.04;
    if (st === 'bandeau') {
      // straight round, a little lower in the middle of the front and at the back
      const lowMid = 0.012;
      out.push({ hem: true, edge: 'neck', f: (q) => lerp(bandTop + 0.012, cupY - lowMid * (1 - ease(0, 0.05, Math.abs(q.p[0]))), front(q)) - q.p[1] });
    } else {
      const goreY = lerp(cupY - 0.012, hemY + 0.018, v.gore);
      const peakX = 0.052, sideX = 0.115;
      const sideY = lerp(hemY + 0.03, cupY - 0.025, v.cover);
      const line = (q) => {
        const dx = Math.abs(q.p[0]);
        const fy = dx < peakX ? lerp(goreY, cupY, ease(0, peakX, dx) ** 0.7) : lerp(cupY, sideY, ease(peakX, sideX, dx));
        return lerp(bandTop, fy, front(q)) - q.p[1];
      };
      // the straps run straight, as straps pulled tight do (a strap measured round, not across, would bend). Over the
      // shoulders: from the cup's peak up to the top of the shoulder, then straight down the back to the band. A
      // halter: from the cup's peak up to the side of the neck, then round the back of it; nothing on the back above
      // the band. (The width is measured across, nearly: the straps lean under 11 degrees from the upright, a halter's most)
      const half = lerp(0.005, 0.02, v.strapWidth);
      const startX = peakX + 0.006;
      const halter = v.straps === 'halter';
      // over the shoulders: nearly upright, as a bra's strap is: 1 cm further out at the top of the shoulder than at the
      // cup, in one straight line, then straight down the back to the band (the operator's, 2026-12-17: one that leaned
      // 3.2 cm out to the shoulder read as slanting). The top of the shoulder is 3.9 cm over shoulderY there (a line that
      // ended lower went on straight up, a bend at the top)
      const topX = startX + 0.01, topY = L.shoulderY + 0.039;
      const overX = (q) => lerp(topX, lerp(startX, topX, clamp01((q.p[1] - cupY) / (topY - cupY))), front(q));
      // a halter: on Spec the neck 1.8 cm over its base is 3.4 cm across each side of the middle, its middle 2.7 cm
      // behind the front of the hips
      const neckY = L.neckBaseY + 0.018, neckX = 0.036, neckZ = L.hipsZ - 0.03;
      const halterX = (q) => lerp(startX, neckX, clamp01((q.p[1] - cupY) / (neckY - cupY)));
      const behindNeck = (q) => q.p[2] < neckZ;
      const strapX = halter ? halterX : overX;
      const strap = halter
        ? (q) => (behindNeck(q) && q.p[1] > L.shoulderY
          // round the back of the neck, as far out as the straps
          ? Math.min(half - Math.abs(q.p[1] - neckY), neckX + half - Math.abs(q.p[0]))
          : behindNeck(q) ? -1 : half - Math.abs(Math.abs(q.p[0]) - halterX(q)) - Math.max(0, q.p[1] - neckY))
        : (q) => half - Math.abs(Math.abs(q.p[0]) - overX(q));
      // the skin is split only where the strap is: from the band to over the shoulder or round the neck
      const strapOnly = (q) => (q.p[1] < Math.min(bandTop, sideY) - 0.02 || q.p[1] > (halter ? neckY + 0.03 : L.shoulderY + 0.06) ? 1 : strap(q));
      // one line, cut as two edges, as a tank top's is: the neckline inside the straps (round the cups, up the
      // straps, and across the back or along the top of the halter's band), the armholes outside them (with a halter,
      // one line: round the back under the arms and along the band's lower edge, behind the neck). Over the strap
      // itself both are positive, so the split cuts nothing
      const edge = (q) => Math.max(line(q), strap(q));
      // (the split's own line must run only where there is strap, or bare skin on its two sides would differ and keep
      // slivers. With a halter the neckline's side is everything above the halter, front and back: over the band's
      // middle behind the neck, and over the straps' tops in front)
      const inside = halter
        ? (q) => (behindNeck(q) ? q.p[1] > neckY : Math.abs(q.p[0]) <= strapX(q) || q.p[1] > neckY + half)
        : (q) => Math.abs(q.p[0]) <= strapX(q);
      out.push({ hem: true, edge: 'neck', refine: { f: strapOnly, near: Math.max(0.012, half * 1.4), edge: Math.min(0.012, half * 1.4) }, f: (q) => (inside(q) ? edge(q) : 1) });
      out.push({ hem: true, edge: 'cuff', f: (q) => (inside(q) ? 1 : edge(q)) });
    }
    if (!suit) out.push({ hem: true, edge: 'hem', f: (q) => q.p[1] - hemY });
  }
  if (st === 'brief' || st === 'suit') {
    const topY = lerp(L.crotchY + 0.075, L.waistY + 0.01, v.rise);
    const lowY = L.crotchY - 0.016;
    const sideMax = st === 'suit' ? L.highHipY + 0.01 : topY - 0.022;
    const sideFront = Math.min(lerp(L.crotchY - 0.045, L.highHipY + 0.03, v.cut), sideMax);
    const sideBack = Math.min(lerp(L.crotchY - 0.045, (L.crotchY + L.highHipY) / 2, v.cut), sideMax);
    // it climbs all the way out to the side of the hip, a little faster near the middle: at a cut of 0.6 the opening
    // follows the crease where the leg meets the body (on Spec about 80 cm high 4 cm out from the middle, 84.5 cm 8 cm
    // out) and goes on up to 87 cm at the side
    const openY = (q) => lerp(lowY, lerp(sideBack, sideFront, front(q)), clamp01((Math.abs(q.p[0]) - 0.01) / 0.13) ** 0.7);
    if (st === 'brief') out.push({ hem: true, edge: 'waist', f: (q) => topY - q.p[1] });
    out.push({ hem: true, edge: 'hem', f: (q) => q.p[1] - openY(q) });
  }
  return out;
}

/**
 * Where a garment's painted details go (./bake.js), on the body its rest shape is on: `frontTop` and `frontBottom`
 * (a front closure's run, from the neckline's lowest point to the hem), `laceBottom` (where lacing stops), `bowY`
 * (a bow's knot, just under the neckline of a shut front), `beltY` (a belt's middle, for a garment worn over the waist) or `beltTop` (the top edge a belt hangs
 * under, for a skirt or trousers), `lapelY` (where an outer layer's open front starts to widen), `sleeve` (how long
 * its sleeves are, in metres, where it has them: buttons go at their ends), `bootTop` and `bootBottom` (a boot's
 * shaft, from its top down to where the foot starts: lacing runs up its front). Only what the family takes is given.
 */
export function detailFrame(recipe, L) {
  const fam = recipe.family, st = recipe.style, v = buildValues(recipe);
  const frame = {};
  if (isUpper(fam)) {
    const frontY = necklineOf(v, L).frontY;
    frame.frontTop = frontY;
    frame.frontBottom = fam === 'dress' || st === 'robe' ? skirtHemY(v, L) : upperHemY(fam, st, v, L);
    // lacing closes the bodice: it stops a little under the waist, or at a hem above that
    frame.laceBottom = Math.max(upperHemY(fam, st, v, L), L.waistY - 0.05);
    frame.beltY = L.waistY - 0.02;
    // an outer layer's open front widens above the underbust, as lapels do: buttons along it start there. A cardigan's
    // run all the way up to its neckline; and an open front has no cloth in the middle for a bow
    if (fam === 'outer') frame.lapelY = L.underbustY;
    else if (!opensFront(fam, v)) frame.bowY = frontY - 0.018;
    if (hasSleeve(fam, st, v)) frame.sleeve = (L.wristX - 0.012 - (L.shoulderX + 0.035)) * v.sleeve;
  } else if (isLegs(fam) || fam === 'skirt') {
    frame.beltTop = waistTopY(v, L);
  } else if (fam === 'footwear' && st === 'boot') {
    frame.bootTop = lerp(0.2, 0.46, v.length);
    frame.bootBottom = L.ankleY + 0.015;
  }
  return frame;
}

// ---- the shell --------------------------------------------------------------------------------------------------

// a building vertex from body vertex i: place, welded normal, weights, region weights; with a target body (the same
// mesh reshaped, ./body.js shapedOutfitBody), also its place and normal there (tp, tn), which the cut carries along
function fromBody(body, i, target = null) {
  const R = BODY_REGIONS.length, w = body.weldOf[i];
  const r = {};
  for (let k = 0; k < R; k++) r[BODY_REGIONS[k]] = body.regionW[i * R + k];
  const q = {
    p: [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]],
    n: [body.weldNormal[w * 3], body.weldNormal[w * 3 + 1], body.weldNormal[w * 3 + 2]],
    skin: body.skin[i].map((s) => s.slice()),
    r,
  };
  if (target) {
    q.tp = [target.pos[i * 3], target.pos[i * 3 + 1], target.pos[i * 3 + 2]];
    q.tn = [target.weldNormal[w * 3], target.weldNormal[w * 3 + 1], target.weldNormal[w * 3 + 2]];
  }
  return q;
}

// a vertex part way (t) from A to B: weights merged (the four largest, renormalised), everything else interpolated
function between(A, B, t) {
  const w = new Map();
  for (const [j, x] of A.skin) w.set(j, (w.get(j) ?? 0) + x * (1 - t));
  for (const [j, x] of B.skin) w.set(j, (w.get(j) ?? 0) + x * t);
  const skin = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = skin.reduce((s, x) => s + x[1], 0) || 1;
  for (const s of skin) s[1] /= sum;
  const r = {};
  for (const k in A.r) r[k] = lerp(A.r[k], B.r[k], t);
  const n = [lerp(A.n[0], B.n[0], t), lerp(A.n[1], B.n[1], t), lerp(A.n[2], B.n[2], t)];
  const l = hypot(n[0], n[1], n[2]) || 1;
  const q = { p: [lerp(A.p[0], B.p[0], t), lerp(A.p[1], B.p[1], t), lerp(A.p[2], B.p[2], t)], n: [n[0] / l, n[1] / l, n[2] / l], skin, r };
  // a vertex between two that lie on the same cut line lies on it too
  if (A.on && B.on) q.on = A.on & B.on;
  if (A.tp) {
    const m = [lerp(A.tn[0], B.tn[0], t), lerp(A.tn[1], B.tn[1], t), lerp(A.tn[2], B.tn[2], t)];
    const k = hypot(m[0], m[1], m[2]) || 1;
    q.tp = [lerp(A.tp[0], B.tp[0], t), lerp(A.tp[1], B.tp[1], t), lerp(A.tp[2], B.tp[2], t)];
    q.tn = [m[0] / k, m[1] / k, m[2] / k];
  }
  if (A.c) {
    // a turned band's vertex: its place on Spec (s), the shell's cloth and its normal there (c, cn), how far it is
    // from the fold (e), and the shell's vertices it lies between (w: [[vertex, share]])
    const m = [lerp(A.cn[0], B.cn[0], t), lerp(A.cn[1], B.cn[1], t), lerp(A.cn[2], B.cn[2], t)];
    const k = hypot(m[0], m[1], m[2]) || 1;
    q.s = [lerp(A.s[0], B.s[0], t), lerp(A.s[1], B.s[1], t), lerp(A.s[2], B.s[2], t)];
    q.c = [lerp(A.c[0], B.c[0], t), lerp(A.c[1], B.c[1], t), lerp(A.c[2], B.c[2], t)];
    q.cn = [m[0] / k, m[1] / k, m[2] / k];
    q.e = lerp(A.e, B.e, t);
    if (A.o) q.o = [lerp(A.o[0], B.o[0], t), lerp(A.o[1], B.o[1], t), lerp(A.o[2], B.o[2], t)];
    const w = new Map();
    for (const [i, x] of A.w) w.set(i, (w.get(i) ?? 0) + x * (1 - t));
    for (const [i, x] of B.w) w.set(i, (w.get(i) ?? 0) + x * t);
    q.w = [...w.entries()];
  }
  return q;
}

// Keep the part of the mesh where f >= 0. Triangles half in are split at the zero crossing; each new vertex is
// made once per edge, and marked with `bit` (in its `on`): the cut line it lies on. `off`, when given, takes the
// triangles of the other side, split along the same vertices (a band past the edge is made of them).
// → the vertices it made ('a_b' → vertex, by the edge each is on)
function cutAway(mesh, f, bit = 0, off = null) {
  const val = mesh.verts.map((q) => { const x = f(q); return Math.abs(x) < 1e-7 ? 1e-7 : x; });
  const made = new Map();
  const at = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let id = made.get(key);
    if (id === undefined) {
      const t = val[a] / (val[a] - val[b]);
      id = mesh.verts.length;
      const q = between(mesh.verts[a], mesh.verts[b], t);
      if (bit) q.on = (q.on || 0) | bit;
      mesh.verts.push(q);
      val.push(1e-7);
      made.set(key, id);
    }
    return id;
  };
  const uvAt = (tri, i, j) => {
    const t = val[tri.v[i]] / (val[tri.v[i]] - val[tri.v[j]]);
    return [lerp(tri.uv[i][0], tri.uv[j][0], t), lerp(tri.uv[i][1], tri.uv[j][1], t)];
  };
  const kept = [];
  for (const tri of mesh.tris) {
    const inside = tri.v.map((i) => val[i] > 0);
    const n = inside.filter(Boolean).length;
    if (n === 3) { kept.push(tri); continue; }
    if (n === 0) { if (off) off.push(tri); continue; }
    if (n === 1) {
      const i = inside.indexOf(true), j = (i + 1) % 3, k = (i + 2) % 3;
      const v = [], uv = [];
      v[i] = tri.v[i]; uv[i] = tri.uv[i];
      v[j] = at(tri.v[i], tri.v[j]); uv[j] = uvAt(tri, i, j);
      v[k] = at(tri.v[i], tri.v[k]); uv[k] = uvAt(tri, i, k);
      kept.push({ v, uv });
      if (off) {
        // the other side: the quad (i-j), j, k, (k-i), in the triangle's winding
        const place = (vs, uvs) => { const pv = [], pu = []; [i, j, k].forEach((slot, s) => { pv[slot] = vs[s]; pu[slot] = uvs[s]; }); return { v: pv, uv: pu }; };
        off.push(place([v[j], tri.v[j], tri.v[k]], [uv[j], tri.uv[j], tri.uv[k]]));
        off.push(place([v[j], tri.v[k], v[k]], [uv[j], tri.uv[k], uv[k]]));
      }
    } else {
      // the quad i, j, (j-k), (k-i), as two triangles in the original winding
      const k = inside.indexOf(false), i = (k + 1) % 3, j = (k + 2) % 3;
      const jk = at(tri.v[j], tri.v[k]), ki = at(tri.v[k], tri.v[i]);
      const uvJK = uvAt(tri, j, k), uvKI = uvAt(tri, k, i);
      const place = (vs, uvs) => { const v = [], uv = []; [i, j, k].forEach((slot, s) => { v[slot] = vs[s]; uv[slot] = uvs[s]; }); return { v, uv }; };
      kept.push(place([tri.v[i], tri.v[j], jk], [tri.uv[i], tri.uv[j], uvJK]));
      kept.push(place([tri.v[i], jk, ki], [tri.uv[i], uvJK, uvKI]));
      // the other side: the corner at k
      if (off) off.push(place([ki, jk, tri.v[k]], [uvKI, uvJK, tri.uv[k]]));
    }
  }
  mesh.tris = kept;
  return made;
}

// Split the triangles near a field's line, so a cut narrower than the skin's triangles still finds vertices inside it
// (a strap 17 mm wide on a skin whose edges are 15 to 30 mm long loses whole triangles, and comes out notched or in
// pieces). The field asks with `refine: { f, near, edge }`, f the narrow part's own field: each edge with an end
// within `near` of f's line, or crossing it, and longer than `edge`, is halved, again until none is (at most 4 times).
// A triangle is split along each of its halved edges in turn, keeping its winding, and its new vertices are made as a
// cut's are (between). Once no edge there is longer than the narrow part is wide, no triangle can straddle it without
// a vertex inside.
const REFINE_PASSES = 4;
function refineNear(mesh, f, near, edge) {
  const val = mesh.verts.map((q) => f(q));
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const mid = new Map();
  for (const tri of mesh.tris) {
    for (let e = 0; e < 3; e++) {
      const a = tri.v[e], b = tri.v[(e + 1) % 3], k = key(a, b);
      if (mid.has(k)) continue;
      const pa = mesh.verts[a].p, pb = mesh.verts[b].p;
      if (hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) <= edge) continue;
      if (Math.min(Math.abs(val[a]), Math.abs(val[b])) < near || (val[a] > 0) !== (val[b] > 0)) {
        mid.set(k, mesh.verts.length);
        mesh.verts.push(between(mesh.verts[a], mesh.verts[b], 0.5));
      }
    }
  }
  if (!mid.size) return false;
  const out = [];
  const split = (v, uv) => {
    for (let e = 0; e < 3; e++) {
      const m = mid.get(key(v[e], v[(e + 1) % 3]));
      if (m === undefined) continue;
      const p = e, q = (e + 1) % 3, r = (e + 2) % 3;
      const um = [(uv[p][0] + uv[q][0]) / 2, (uv[p][1] + uv[q][1]) / 2];
      split([v[p], m, v[r]], [uv[p], um, uv[r]]);
      split([m, v[q], v[r]], [um, uv[q], uv[r]]);
      return;
    }
    out.push({ v, uv });
  };
  for (const tri of mesh.tris) split(tri.v, tri.uv);
  mesh.tris = out;
  return true;
}

const surfaceOf = new WeakMap();
const skinSurface = (body) => {
  let s = surfaceOf.get(body);
  if (!s) { s = makeSurface(body.pos, body.index, { cell: 0.02 }); surfaceOf.set(body, s); }
  return s;
};

// The shell: cut out of `body` by the outline's fields, then grown out. With a target ({ body, L }: the same mesh
// reshaped, and its landmarks), the cut is still made on `body` (so the garment keeps its vertices, triangles, UVs,
// weights and trim) and the growing (push out, relax, keep outside the skin) is done on the target's surface.
function growShell(body, fam, st, v, L, target = null, bands = null) {
  const fields = outline(fam, st, v, L, body.joints);
  const verts = [], seen = new Map(), tris = [];
  const R = BODY_REGIONS.length, HEAD = BODY_REGIONS.indexOf('head');
  const take = (i) => {
    const w = body.weldOf[i];
    let id = seen.get(w);
    if (id === undefined) { id = verts.length; verts.push(fromBody(body, i, target?.body)); seen.set(w, id); }
    return id;
  };
  const idx = body.index;
  for (let t = 0; t < idx.length; t += 3) {
    const c = [idx[t], idx[t + 1], idx[t + 2]];
    if (c.every((i) => body.regionW[i * R + HEAD] > 0.5)) continue;
    tris.push({ v: c.map(take), uv: c.map((i) => [body.uv[i * 2], body.uv[i * 2 + 1]]) });
  }
  const mesh = { verts, tris };
  // a band past an edge (bandsOf) is made of what that edge's cut takes away, cut again at the band's far side and
  // by the fields after it; it shares the vertices on the edge with the shell
  const past = [];
  for (const band of Object.values(bands || {})) {
    if (band.how !== 'past') continue;
    const k = fields.findIndex((f) => f.hem && !f.trimOnly && f.edge === band.edge);
    if (k >= 0) past.push({ band, k, off: [] });
  }
  // a field that cuts narrower than the skin's triangles (a strap) asks for them to be split near it first
  for (const fld of fields) if (fld.refine) for (let n = 0; n < REFINE_PASSES && refineNear(mesh, fld.refine.f, fld.refine.near, fld.refine.edge); n++);
  fields.forEach((fld, k) => { if (!fld.trimOnly) cutAway(mesh, fld.f, 1 << k, past.find((x) => x.k === k)?.off ?? null); });
  for (const x of past) {
    const m = { verts: mesh.verts, tris: x.off };
    cutAway(m, x.band.far, FAR);
    fields.forEach((fld, k) => { if (k > x.k && !fld.trimOnly) cutAway(m, fld.f, 1 << k); });
    x.T = m.tris;
  }

  // only the vertices still used, in the order the triangles meet them
  const used = new Map(), V = [];
  for (const tri of mesh.tris) tri.v = tri.v.map((i) => { let k = used.get(i); if (k === undefined) { k = V.length; V.push(mesh.verts[i]); used.set(i, k); } return k; });
  const T = mesh.tris;
  if (!T.length) return null;
  // each band's own vertices; `shared` says which are the shell's (the band's base, on the shell's edge)
  for (const x of past) {
    const mine = new Map();
    x.V = []; x.shared = [];
    for (const tri of x.T) tri.v = tri.v.map((i) => { let k = mine.get(i); if (k === undefined) { k = x.V.length; x.V.push(mesh.verts[i]); x.shared.push(used.get(i) ?? -1); mine.set(i, k); } return k; });
  }

  const hems = fields.filter((f) => f.hem);
  const trim = V.map((q) => Math.min(1, ...hems.map((f) => f.f(q))));
  // the same distance from each named edge on its own (the trim is the least of them)
  const edges = {};
  for (const name of new Set(hems.map((f) => f.edge))) {
    const own = hems.filter((f) => f.edge === name);
    edges[name] = V.map((q) => Math.min(1, ...own.map((f) => f.f(q))));
  }
  // the skin it hides (every field more than 2 cm inside), by the body it was cut on
  const covered = new Uint8Array(body.count);
  for (let i = 0; i < body.count; i++) {
    const q = fromBody(body, i);
    covered[i] = fields.every((f) => f.trimOnly || f.f(q) > 0.02) ? 1 : 0;
  }
  // which of the shell's vertices each of the body's became (-1: cut away), for the skin that shows through lace
  const of = new Int32Array(body.count).fill(-1);
  for (let i = 0; i < body.count; i++) {
    const id = seen.get(body.weldOf[i]), k = id === undefined ? undefined : used.get(id);
    if (k !== undefined) of[i] = k;
  }
  // where each vertex is on the body it was cut on (a turned band is measured there), and the skin's normal there
  const specP = V.map((q) => q.p), specN = V.map((q) => q.n);
  if (target) {
    // from here on, the target: each vertex where the cut put it on the reshaped body
    for (const q of V) { q.p = q.tp; q.n = q.tn; delete q.tp; delete q.tn; }
    for (const x of past) for (const q of x.V) if (q.tp) { q.p = q.tp; q.n = q.tn; delete q.tp; delete q.tn; }
    body = target.body; L = target.L;
  }

  // neighbours, and the open boundary (edges used once)
  const nb = V.map(() => new Set());
  const uses = new Map();
  for (const tri of T) for (let e = 0; e < 3; e++) {
    const a = tri.v[e], b = tri.v[(e + 1) % 3];
    nb[a].add(b); nb[b].add(a);
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  const onEdge = new Uint8Array(V.length), edgeNb = V.map(() => []);
  for (const [key, c] of uses) if (c === 1) {
    const [a, b] = key.split('_').map(Number);
    onEdge[a] = onEdge[b] = 1; edgeNb[a].push(b); edgeNb[b].push(a);
  }

  // push out along the normal
  const o = clothOffsets(fam, st, v);
  const legs = isLegs(fam);
  const P = V.map((q, i) => {
    let d = o.clear + o.thick + o.ease * ease(0, 0.05, trim[i] + 0.02);
    if (legs) {
      // less ease where the inner thighs face each other near the crotch, so the legs never fold into each other
      const inward = Math.max(0, -q.n[0] * Math.sign(q.p[0] || 1)) + Math.max(0, -q.n[1]);
      const nearCrotch = 1 - ease(0.04, 0.16, Math.abs(q.p[1] - L.crotchY) + Math.abs(q.p[0]) * 0.8);
      d -= o.ease * Math.min(1, inward) * nearCrotch * 0.9;
      if (st === 'trousers' && q.p[1] < L.kneeY) d += v.flare * (L.kneeY - q.p[1]) * 0.18;
    }
    if (fam === 'footwear' && st === 'boot' && q.p[1] > L.ankleY + 0.04) d += v.fit * 0.01;
    const armW = clamp01((q.r.arm + q.r.hand) * 2);
    if (v.puff > 0 && v.sleeve > 0.02 && armW > 0) {
      // fullest half way along the sleeve, gathered at the shoulder and the cuff
      const endX = sleeveEndX(fam, st, v, L);
      const s = clamp01((Math.abs(q.p[0]) - (L.shoulderX - 0.03)) / Math.max(0.03, endX - L.shoulderX + 0.03));
      d += v.puff * 0.05 * Math.sin(Math.PI * s) ** 0.7 * armW;
    }
    if (v.bell > 0 && v.sleeve > 0.02 && armW > 0) {
      // wider toward the cuff
      const endX = sleeveEndX(fam, st, v, L);
      const s = clamp01((Math.abs(q.p[0]) - L.elbowX * 0.7) / Math.max(0.05, endX - L.elbowX * 0.7));
      d += v.bell * 0.075 * s ** 1.6 * armW;
    }
    return [q.p[0] + q.n[0] * d, q.p[1] + q.n[1] * d, q.p[2] + q.n[2] * d];
  });

  // relax without shrinking (a step in, a slightly larger step back out); the boundary relaxes along itself
  const pinned = V.map((q) => (legs && Math.abs(q.p[1] - L.crotchY) < 0.07 && Math.abs(q.p[0]) < 0.07 ? 1 : 0));
  const relax = (factor) => {
    const next = P.map((p) => p.slice());
    for (let i = 0; i < V.length; i++) {
      if (pinned[i]) continue;
      const list = onEdge[i] ? edgeNb[i] : [...nb[i]];
      if (!list.length) continue;
      let x = 0, y = 0, z = 0;
      for (const j of list) { x += P[j][0]; y += P[j][1]; z += P[j][2]; }
      const s = 1 / list.length;
      x *= s; y *= s; z *= s;
      next[i][0] += (x - next[i][0]) * factor; next[i][1] += (y - next[i][1]) * factor; next[i][2] += (z - next[i][2]) * factor;
    }
    for (let i = 0; i < V.length; i++) P[i] = next[i];
  };
  for (let s = 0; s < o.passes; s++) { relax(0.5); relax(-0.53); }

  // never inside the skin
  const surf = skinSurface(body);
  const minD = o.clear + o.thick * 0.5;
  const hit = { d: 0, q: [0, 0, 0], n: [0, 0, 0], tri: 0, bary: [0, 0, 0] };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < V.length; i++) {
      const h = nearest(surf, P[i], 0.05, hit);
      if (h && h.d < minD) P[i] = [h.q[0] + h.n[0] * minD, h.q[1] + h.n[1] * minD, h.q[2] + h.n[2] * minD];
    }
    if (pass === 0 && o.passes > 2) relax(0.3);
  }
  if (v.ruffle > 0) {
    // a wave along every hem, gone a few centimetres in
    for (let i = 0; i < V.length; i++) {
      const fade = 1 - ease(0, 0.035, trim[i]);
      if (fade <= 0) continue;
      const q = V[i];
      const k = v.ruffle * 0.009 * (0.5 + 0.5 * Math.sin((q.p[0] + q.p[2]) * 150 + q.p[1] * 60)) * fade;
      P[i][0] += q.n[0] * k; P[i][1] += q.n[1] * k; P[i][2] += q.n[2] * k;
    }
  }
  if (fam === 'footwear') {
    // a sole under the foot, and room at the toe. How low a vertex is, is read where the cut put it (on the body the
    // garment is cut on): a figure in shoes stands raised by their lift, so on that body nothing is as low
    const sole = 0.01 + v.thickness * 0.012;
    for (let i = 0; i < V.length; i++) {
      const y0 = specP[i][1];
      if (y0 < 0.03) P[i][1] -= sole * (1 - y0 / 0.03);
      if (V[i].p[2] > L.toesZ - 0.02) P[i][2] += 0.008;
    }
  }

  clothEdges(V, P, edges, fields, uses);
  return { V, T, P, trim, edges, covered, of, fields, uses, specP, specN, o, past };
}

// How far in from an edge the bake can draw (the widest trim band with stripes past it, a button column): within
// this, a shell's edge distances are measured on the cloth.
const EDGE_REACH = 0.12;

// Each named edge's distance again, on the cloth. The outline's fields measure on the skin, and cloth that hangs
// loose of the skin is larger than it and unevenly so: a jacket's 20 mm band along its open front came out 34 mm
// wide, give or take 5 (and an armhole's field is not in metres at all). So where an edge is a cut, every vertex
// within EDGE_REACH of it takes its straight distance to that cut's own boundary on the cloth; further in, the
// skin's distance, never less than EDGE_REACH. `trim` keeps the skin's (the first generator's meaning, and the ease
// near a hem is set by it). edges: { name: [per vertex] }, changed in place; uses: the triangle count of each mesh
// edge ('a_b'), 1 on the open boundary.
function clothEdges(V, P, edges, fields, uses) {
  const maskOf = {};
  fields.forEach((f, k) => { if (f.hem && !f.trimOnly) maskOf[f.edge] = (maskOf[f.edge] || 0) | (1 << k); });
  const segs = Object.fromEntries(Object.keys(maskOf).map((name) => [name, []]));
  for (const [key, c] of uses) {
    if (c !== 1) continue;
    const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1);
    const both = (V[a].on || 0) & (V[b].on || 0);
    for (const name in maskOf) {
      // on this edge's cut line, or body vertices that happen to lie on it
      if ((both & maskOf[name]) || (edges[name][a] < 1e-6 && edges[name][b] < 1e-6)) segs[name].push(a, b);
    }
  }
  for (const name in segs) {
    const S = segs[name], e = edges[name];
    if (!S.length) continue;
    const near = nearSegments(P, S, EDGE_REACH);
    for (let i = 0; i < V.length; i++) e[i] = near[i] < EDGE_REACH * EDGE_REACH ? Math.sqrt(near[i]) : Math.max(EDGE_REACH, e[i]);
  }
}

// Each point's squared straight distance to the nearest of some segments (S: pairs of indices into P), or reach²
// where none is within reach. The segments go in a grid of reach-sized cells, so a point meets only those near it.
function nearSegments(P, S, reach, from = P) {
  const cell = reach, grid = new Map();
  const keyOf = (x, y, z) => (x + 512) + (y + 512) * 1024 + (z + 512) * 1048576;
  for (let s = 0; s < S.length; s += 2) {
    const A = from[S[s]], B = from[S[s + 1]];
    const x0 = Math.floor(Math.min(A[0], B[0]) / cell), x1 = Math.floor(Math.max(A[0], B[0]) / cell);
    const y0 = Math.floor(Math.min(A[1], B[1]) / cell), y1 = Math.floor(Math.max(A[1], B[1]) / cell);
    const z0 = Math.floor(Math.min(A[2], B[2]) / cell), z1 = Math.floor(Math.max(A[2], B[2]) / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const k = keyOf(x, y, z);
      let list = grid.get(k);
      if (!list) grid.set(k, list = []);
      list.push(s);
    }
  }
  const out = new Float64Array(P.length);
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
    let best = reach * reach;
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
      const list = grid.get(keyOf(x, y, z));
      if (!list) continue;
      for (const s of list) {
        const A = from[S[s]], B = from[S[s + 1]];
        const abx = B[0] - A[0], aby = B[1] - A[1], abz = B[2] - A[2];
        const apx = p[0] - A[0], apy = p[1] - A[1], apz = p[2] - A[2];
        const l2 = abx * abx + aby * aby + abz * abz;
        const t = l2 > 0 ? clamp01((apx * abx + apy * aby + apz * abz) / l2) : 0;
        const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < best) best = d2;
      }
    }
    out[i] = best;
  }
  return out;
}

// the triangles' edges by how many triangles use each ('a_b' → count; 1 on the open boundary), and each vertex's
// neighbours
function topology(count, T) {
  const nb = Array.from({ length: count }, () => new Set()), uses = new Map();
  for (const tri of T) for (let e = 0; e < 3; e++) {
    const a = tri.v[e], b = tri.v[(e + 1) % 3];
    nb[a].add(b); nb[b].add(a);
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  const open = [];
  for (const [key, c] of uses) if (c === 1) { const cut = key.indexOf('_'); open.push(+key.slice(0, cut), +key.slice(cut + 1)); }
  return { nb, uses, open };
}

// a mesh's vertices that its triangles use, in the order they meet them: → { V, T (re-indexed, in place) }
function compact(mesh) {
  const used = new Map(), V = [];
  for (const tri of mesh.tris) tri.v = tri.v.map((i) => { let k = used.get(i); if (k === undefined) { k = V.length; V.push(mesh.verts[i]); used.set(i, k); } return k; });
  return { V, T: mesh.tris };
}

// a band's distance in from its free edge (the open boundary both of whose ends carry one of `bits`), on its cloth
function freeEdge(V, T, P, bits) {
  const { open } = topology(V.length, T);
  const S = [];
  for (let s = 0; s < open.length; s += 2) if ((V[open[s]].on || 0) & (V[open[s + 1]].on || 0) & bits) S.push(open[s], open[s + 1]);
  const near = nearSegments(P, S, EDGE_REACH);
  return Array.from(near, (d2) => Math.sqrt(d2));
}

/**
 * A band past the shell's edge (bandsOf, growShell's `past`): the vertices it shares with the shell take the
 * shell's cloth, so the two meet; the rest are pushed off the skin, relaxed with the shared ones held, and kept
 * outside the skin. → a shell's shape { V, T, P, trim, edges }, and `shared` (each vertex's shell vertex, or -1)
 */
function growPast(body, sh, x) {
  const { V, T, shared, band } = x, o = sh.o;
  const d = o.clear + o.thick + o.ease * ease(0, 0.05, 0.02) * band.snug;
  const P = V.map((q, i) => (shared[i] >= 0 ? sh.P[shared[i]].slice() : [q.p[0] + q.n[0] * d, q.p[1] + q.n[1] * d, q.p[2] + q.n[2] * d]));
  const { nb, open } = topology(V.length, T);
  const onEdge = new Uint8Array(V.length), edgeNb = V.map(() => []);
  for (let s = 0; s < open.length; s += 2) { const a = open[s], b = open[s + 1]; onEdge[a] = onEdge[b] = 1; edgeNb[a].push(b); edgeNb[b].push(a); }
  const relax = (factor) => {
    const next = P.map((p) => p.slice());
    for (let i = 0; i < V.length; i++) {
      if (shared[i] >= 0) continue;
      const list = onEdge[i] ? edgeNb[i] : [...nb[i]];
      if (!list.length) continue;
      let px = 0, py = 0, pz = 0;
      for (const j of list) { px += P[j][0]; py += P[j][1]; pz += P[j][2]; }
      const k = 1 / list.length;
      next[i][0] += (px * k - next[i][0]) * factor; next[i][1] += (py * k - next[i][1]) * factor; next[i][2] += (pz * k - next[i][2]) * factor;
    }
    for (let i = 0; i < V.length; i++) P[i] = next[i];
  };
  for (let pass = 0; pass < 3; pass++) { relax(0.5); relax(-0.53); }
  const surf = skinSurface(body), minD = o.clear + o.thick * 0.5;
  const hit = { d: 0, q: [0, 0, 0], n: [0, 0, 0], tri: 0, bary: [0, 0, 0] };
  for (let i = 0; i < V.length; i++) {
    if (shared[i] >= 0) continue;
    const h = nearest(surf, P[i], 0.05, hit);
    if (h && h.d < minD) P[i] = [h.q[0] + h.n[0] * minD, h.q[1] + h.n[1] * minD, h.q[2] + h.n[2] * minD];
  }
  const free = freeEdge(V, T, P, FAR);
  return { V, T, P, trim: free, edges: { [band.edge]: free }, shared };
}

/**
 * A turned band's free edge, smoothed along its own line. The line was cut at a width measured on the skin, and the
 * cloth there has not grown evenly (where a puffed sleeve starts, on a loose fit), so on the cloth it wanders by
 * millimetres. Each of its vertices is moved toward the middle of its two neighbours on the line and back out again
 * (so a curve keeps its size), as shares of the shell's vertices: the band can still be laid again on a moved
 * shell. The line's ends and its corners (a collar's points, where it meets the fold) stay where they were cut.
 */
function smoothFree(BV, BT, sh, passes) {
  if (!passes) return;
  const { open } = topology(BV.length, BT), nb = new Map();
  for (let s = 0; s < open.length; s += 2) {
    const a = open[s], b = open[s + 1];
    if (!((BV[a].on || 0) & (BV[b].on || 0) & FAR)) continue;
    for (const [x, y] of [[a, b], [b, a]]) { let list = nb.get(x); if (!list) nb.set(x, list = []); list.push(y); }
  }
  const line = [...nb].filter(([i, list]) => list.length === 2 && BV[i].on === FAR);
  if (!line.length) return;
  const W = new Map(line.map(([i]) => [i, new Map(BV[i].w)]));
  const shares = (i) => W.get(i) ?? BV[i].w;
  for (let pass = 0; pass < passes; pass++) for (const factor of [0.5, -0.53]) {
    const next = [];
    for (const [i, pair] of line) {
      const w = new Map();
      for (const [k, x] of shares(i)) w.set(k, x * (1 - factor));
      for (const j of pair) for (const [k, x] of shares(j)) w.set(k, (w.get(k) ?? 0) + x * factor * 0.5);
      next.push([i, w]);
    }
    for (const [i, w] of next) W.set(i, w);
  }
  const { V, P, N, specP, from } = sh, was = new Map();
  for (const [i, w] of W) {
    const q = BV[i], c = [0, 0, 0], cn = [0, 0, 0], s = [0, 0, 0], p = [0, 0, 0], n = [0, 0, 0];
    let e = 0;
    for (const [k, x] of w) {
      for (let a = 0; a < 3; a++) { c[a] += P[k][a] * x; cn[a] += N[k][a] * x; s[a] += specP[k][a] * x; p[a] += V[k].p[a] * x; n[a] += V[k].n[a] * x; }
      e += Math.sqrt(from[k]) * x;
    }
    const l = hypot(cn[0], cn[1], cn[2]) || 1, m = hypot(n[0], n[1], n[2]) || 1;
    was.set(i, { w: q.w, c: q.c, cn: q.cn, s: q.s, e: q.e, p: q.p, n: q.n });
    q.w = [...w]; q.c = c; q.cn = [cn[0] / l, cn[1] / l, cn[2] / l]; q.s = s; q.e = Math.max(e, 0);
    q.p = p; q.n = [n[0] / m, n[1] / m, n[2] / m];
  }
  // where the cloth has a vertex within a millimetre of the line, moving the line can turn a sliver of a triangle
  // over: its vertices on the line go back to where they were cut
  for (let round = 0; round < 4 && was.size; round++) {
    const back = new Set();
    for (const tri of BT) {
      if (!tri.v.some((i) => was.has(i))) continue;
      const [A, B, C] = tri.v.map((i) => BV[i].c);
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      let dot = 0;
      for (const i of tri.v) dot += n[0] * BV[i].cn[0] + n[1] * BV[i].cn[1] + n[2] * BV[i].cn[2];
      if (dot <= 0) for (const i of tri.v) if (was.has(i)) back.add(i);
    }
    if (!back.size) break;
    for (const i of back) { Object.assign(BV[i], was.get(i)); was.delete(i); }
  }
}

/**
 * A band turned back over the shell (bandsOf): the shell's own cloth within the band's width of the edge, cut at
 * that width (and at a collar's front gap), lifted off the cloth and folded at the edge. Its width is measured from
 * the fold on the body the shell was cut on, so it is the same triangles on any body. → a shell's shape, and
 * `follow` (each vertex as shares of the shell's vertices) and `lift` (how far off the shell's cloth it lies), so it
 * can be laid again on the shell when that is moved, or null
 * when the shell has no such edge.
 */
function turnBand(sh, band) {
  if (band.lapel) return turnLapels(sh, band) ?? turnBand(sh, { ...band, lapel: null });
  const { V, T, P, specP, fields, uses, o } = sh;
  const bit = 1 << fields.findIndex((f) => f.hem && !f.trimOnly && f.edge === band.edge);
  const fold = [];
  for (const [key, c] of uses) {
    if (c !== 1) continue;
    const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1);
    if ((V[a].on || 0) & (V[b].on || 0) & bit) fold.push(a, b);
  }
  if (!fold.length) return null;
  const REACH = 0.16, from = nearSegments(specP, fold, REACH);
  // the cloth's normals
  const N = V.map(() => [0, 0, 0]);
  for (const tri of T) {
    const [a, b, c] = tri.v;
    const ux = P[b][0] - P[a][0], uy = P[b][1] - P[a][1], uz = P[b][2] - P[a][2];
    const vx = P[c][0] - P[a][0], vy = P[c][1] - P[a][1], vz = P[c][2] - P[a][2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; }
  }
  for (const n of N) { const l = hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  const mesh = {
    verts: V.map((q, i) => ({ p: q.p, n: q.n, skin: q.skin, r: q.r, s: specP[i], c: P[i], cn: N[i], e: Math.sqrt(from[i]), w: [[i, 1]] })),
    tris: T.map((t) => ({ v: t.v.slice(), uv: t.uv.slice() })),
  };
  // the width and the front gap are cut one after the other, so a collar's point is a corner
  if (band.radius) {
    // a round end: the width and the front line as one cut, with a rounded corner between them
    const r = band.radius;
    cutAway(mesh, (q) => r - hypot(Math.max(r - (band.width(q) - q.e), 0), Math.max(r - band.front(q), 0)), FAR);
  } else cutAway(mesh, (q) => band.width(q) - q.e, FAR);
  if (band.cap) cutAway(mesh, band.cap, FAR);
  if (band.notch) cutAway(mesh, band.notch, NOTCH);
  if (!mesh.tris.length) return null;
  const { V: BV, T: BT } = compact(mesh);
  smoothFree(BV, BT, { V, P, N, specP, from }, 3);
  // off the cloth: a hair at the fold, a cloth's thickness within a centimetre of it, and wider toward the free edge
  const gap = o.thick + 0.0015, hair = 0.0008;
  const lift = BV.map((q) => hair + (gap - hair) * ease(0, 0.012, q.e) + band.flare * clamp01(q.e / band.width(q)) ** 1.5);
  const BP = BV.map((q, i) => [q.c[0] + q.cn[0] * lift[i], q.c[1] + q.cn[1] * lift[i], q.c[2] + q.cn[2] * lift[i]]);
  const free = freeEdge(BV, BT, BP, FAR | NOTCH);
  return { V: BV, T: BT, P: BP, trim: free, edges: { [band.edge]: free }, follow: BV.map((q) => q.w), lift };
}

// Normals evened out over their neighbours (`beside[i]`: the vertices one edge from i), `passes` times. A lapel is
// laid along them: at a crease in the cloth (under the bust) the cloth's own normals turn at once, and a band lifted
// along them folds there.
const CALM = 12;
function calmed(N, beside, passes = CALM) {
  for (let pass = 0; pass < passes; pass++) {
    N = N.map((n, i) => {
      const m = [n[0], n[1], n[2]];
      for (const j of beside[i]) { m[0] += N[j][0]; m[1] += N[j][1]; m[2] += N[j][2]; }
      const l = hypot(m[0], m[1], m[2]) || 1;
      return [m[0] / l, m[1] / l, m[2] / l];
    });
  }
  return N;
}
// each vertex's neighbours, from the edges in use ('a_b' → how many triangles)
function besideOf(count, uses) {
  const beside = Array.from({ length: count }, () => []);
  for (const key of uses.keys()) { const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1); beside[a].push(b); beside[b].push(a); }
  return beside;
}

// the cloth's normal at each of a shell's building vertices, from its triangles
function clothNormals(V, T, P) {
  const N = V.map(() => [0, 0, 0]);
  for (const tri of T) {
    const [a, b, c] = tri.v;
    const ux = P[b][0] - P[a][0], uy = P[b][1] - P[a][1], uz = P[b][2] - P[a][2];
    const vx = P[c][0] - P[a][0], vy = P[c][1] - P[a][1], vz = P[c][2] - P[a][2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; }
  }
  for (const n of N) { const l = hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  return N;
}

/**
 * A collar with lapels (bandsOf, on an outer layer's open front): the band is turned back over the shell along the
 * neckline and on down the front's edge to the break, as one fold. A shawl is cut at one width that changes along
 * it. A notched collar is two pieces sewn together: across the fold at the gorge (a point part way up the front's
 * edge) the cloth below is the lapel and the cloth above, with all that lies round the neck, the collar; each is cut
 * at its own width; they are sewn for `seam` out from the fold, and from there the collar's end leans away from the
 * lapel's top edge (by `lean`), which leaves the notch. Each cut is one straight cut after another, so the lapel's
 * point, the collar's point and the notch's corner are corners. → a shell's shape with `follow` and `lift`, as
 * turnBand's, or null when the shell has no such two edges.
 */
function turnLapels(sh, band) {
  const { V, T, P, specP, fields, uses, o } = sh, lap = band.lapel;
  const bitOf = (edge) => { const k = fields.findIndex((f) => f.hem && !f.trimOnly && f.edge === edge); return k < 0 ? 0 : 1 << k; };
  const nb = bitOf(band.edge), fb = bitOf(lap.edge);
  const fold = [], front = [];
  let neck = 0;
  for (const [key, c] of uses) {
    if (c !== 1) continue;
    const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1);
    const both = (V[a].on || 0) & (V[b].on || 0);
    // (the front's edge from the break up, with the stretch of it the break is on: a lapel tapers to the break itself)
    if (both & nb) { fold.push(a, b); neck++; } else if ((both & fb) && (specP[a][1] > lap.above || specP[b][1] > lap.above)) { fold.push(a, b); front.push(a, b); }
  }
  if (!neck || !front.length) return null;
  // Its widths are measured on a stand-in for the cloth that is the same whatever body the shell is then laid on: the
  // skin of the body it was cut on, pushed off by as much as the cloth stands off at its own edge, and relaxed as
  // growShell relaxes the cloth. Three measures were tried. On the skin itself a width came out nearly twice as wide
  // on the cloth, a coat standing centimetres off it. On the cloth as growShell first pushes it (further off the
  // skin the further from an edge, so a loose coat's front is a slope up from its edge) a lapel 41 mm wide along
  // that slope was 20 mm wide seen from the front.
  const off = o.clear + o.thick + o.ease * ease(0, 0.05, 0.02);
  const pushed = (d) => V.map((q, i) => { const s = specP[i], n = sh.specN[i], x = d(i); return [s[0] + n[0] * x, s[1] + n[1] * x, s[2] + n[2] * x]; });
  const beside = besideOf(V.length, uses), rim = V.map(() => []);
  for (const [key, c] of uses) if (c === 1) { const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1); rim[a].push(b); rim[b].push(a); }
  const relaxed = (R) => {
    for (let pass = 0; pass < o.passes; pass++) for (const factor of [0.5, -0.53]) {
      R = R.map((p, i) => {
        const list = rim[i].length ? rim[i] : beside[i];
        if (!list.length) return p;
        let x = 0, y = 0, z = 0;
        for (const j of list) { x += R[j][0]; y += R[j][1]; z += R[j][2]; }
        const k = factor / list.length;
        return [p[0] + (x * k - p[0] * factor), p[1] + (y * k - p[1] * factor), p[2] + (z * k - p[2] * factor)];
      });
    }
    return R;
  };
  const R = relaxed(pushed(() => off));
  // and where the cloth itself is, near enough, on that body: pushed as far as growShell pushes it (the sleeves' own
  // fullness apart). The room a place has, inside the armhole's line, is read there.
  const full = relaxed(pushed((i) => o.clear + o.thick + o.ease * ease(0, 0.05, sh.trim[i] + 0.02)));
  const REACH = 0.16, from = nearSegments(R, fold, REACH);
  const N = calmed(clothNormals(V, T, P), beside);
  const verts = V.map((q, i) => ({ p: q.p, n: q.n, skin: q.skin, r: q.r, s: specP[i], o: full[i], c: P[i], cn: N[i], e: Math.sqrt(from[i]), w: [[i, 1]] }));
  const all = { verts, tris: T.map((t) => ({ v: t.v.slice(), uv: t.uv.slice() })) };
  // a width, held to the room a place has (band.room): one cut with a rounded corner where the two meet
  // Where the fold itself has no room (a front open as wide as the neckline runs up beside the armhole) the band
  // is still a strip along it, so it stays one piece.
  const ROUND = 0.008, LEAST = 0.012;
  const within = (width) => (q) => {
    const w = width(q), a = w - q.e;
    if (!band.room) return a;
    const b = band.room(q), h = clamp01(0.5 + 0.5 * (b - a) / ROUND);
    return Math.max(lerp(b, a, h) - ROUND * h * (1 - h), Math.min(w, LEAST) - q.e);
  };
  let pieces;
  if (lap.gorgeY == null) {
    cutAway(all, within(lap.width), FAR);
    pieces = [[all, lap]];
  } else {
    // The gorge on each side: the place on the front's edge that far up it from the break, and the edge's line there.
    // Both are taken where the cloth is (the stand-in for it), not on the skin: a coat's cloth lies centimetres off
    // the skin over the chest and slides along it differently on the body's two sides (its triangles are not
    // mirrored), so a line straight on the skin put one side's notch 5 mm higher than the other's.
    const frame = [-1, 1].map((sx) => {
      const pts = [];
      for (const i of new Set(front)) if (Math.sign(specP[i][0] || 1) === sx) pts.push([specP[i][1], full[i]]);
      if (pts.length < 2) return null;
      pts.sort((a, b) => a[0] - b[0]);
      const y0 = pts[0][0], y1 = pts[pts.length - 1][0], y = Math.min(Math.max(lap.gorgeY, y0), y1);
      const at = (h) => { let k = 1; while (k < pts.length - 1 && pts[k][0] < h) k++; const a = pts[k - 1], b = pts[k], t = clamp01((h - a[0]) / (b[0] - a[0] || 1)); return [lerp(a[1][0], b[1][0], t), lerp(a[1][1], b[1][1], t), lerp(a[1][2], b[1][2], t)]; };
      const G = at(y), lo = at(Math.max(y0, y - 0.025)), hi = at(Math.min(y1, y + 0.025));
      const d = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], l = hypot(d[0], d[1], d[2]) || 1;
      return { G, t: [d[0] / l, d[1] / l, d[2] / l] };
    });
    if (!frame[0] || !frame[1]) return null;
    // one frame for both sides, mirrored
    {
      const [l, r] = frame, G = [(r.G[0] - l.G[0]) / 2, (r.G[1] + l.G[1]) / 2, (r.G[2] + l.G[2]) / 2];
      const t = [(r.t[0] - l.t[0]) / 2, (r.t[1] + l.t[1]) / 2, (r.t[2] + l.t[2]) / 2], n = hypot(t[0], t[1], t[2]) || 1;
      frame[1] = { G, t: [t[0] / n, t[1] / n, t[2] / n] };
      frame[0] = { G: [-G[0], G[1], G[2]], t: [-t[0] / n, t[1] / n, t[2] / n] };
    }
    // how far up the fold's line from the gorge a place is, on its own side of the body
    const up = (q) => { const f = frame[q.s[0] < 0 ? 0 : 1]; return (q.o[0] - f.G[0]) * f.t[0] + (q.o[1] - f.G[1]) * f.t[1] + (q.o[2] - f.G[2]) * f.t[2]; };
    const lapel = { verts, tris: [] }, collar = all;
    cutAway(collar, up, SEAM, lapel.tris);
    cutAway(lapel, within(lap.width), FAR);
    cutAway(collar, within(band.width), FAR);
    cutAway(collar, (q) => up(q) - lap.lean * (q.e - lap.seam), NOTCH);
    if (!lapel.tris.length || !collar.tris.length) return null;
    // where one side was cut on the seam, the other side's edge there gets that vertex too, so the two still share
    // every edge they both have
    const onSeam = (i) => (verts[i].on || 0) & SEAM;
    const splitAt = (mesh, x) => {
      const X = verts[x].s;
      for (let k = 0; k < mesh.tris.length; k++) {
        const tri = mesh.tris[k];
        for (let e = 0; e < 3; e++) {
          const e1 = (e + 1) % 3, a = tri.v[e], b = tri.v[e1];
          if (a === x || b === x || !onSeam(a) || !onSeam(b)) continue;
          const A = verts[a].s, B = verts[b].s;
          const ab = hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), ax = hypot(X[0] - A[0], X[1] - A[1], X[2] - A[2]), xb = hypot(B[0] - X[0], B[1] - X[1], B[2] - X[2]);
          if (ax < 1e-7 || xb < 1e-7 || ax + xb - ab > 1e-7) continue;
          const t = ax / ab, uvX = [lerp(tri.uv[e][0], tri.uv[e1][0], t), lerp(tri.uv[e][1], tri.uv[e1][1], t)];
          const one = { v: tri.v.slice(), uv: tri.uv.slice() }, two = { v: tri.v.slice(), uv: tri.uv.slice() };
          one.v[e1] = x; one.uv[e1] = uvX;
          two.v[e] = x; two.uv[e] = uvX;
          mesh.tris.splice(k, 1, one, two);
          return true;
        }
      }
      return false;
    };
    for (const [mine, other] of [[lapel, collar], [collar, lapel]]) {
      const cutOn = new Set();
      for (const tri of mine.tris) for (const i of tri.v) if (onSeam(i) && ((verts[i].on || 0) & (FAR | NOTCH))) cutOn.add(i);
      for (const x of cutOn) splitAt(other, x);
    }
    pieces = [[collar, band], [lapel, lap]];
  }
  // one mesh; the piece a vertex is in says how wide it is cut there (on the seam, the lapel's)
  const widthOf = new Map();
  for (const [piece, by] of pieces) for (const tri of piece.tris) for (const i of tri.v) widthOf.set(verts[i], by);
  const mesh = { verts, tris: pieces.flatMap(([piece]) => piece.tris) };
  if (!mesh.tris.length) return null;
  const { V: BV, T: BT } = compact(mesh);
  // the seam past where the two are sewn is each one's own free edge
  const top = topology(BV.length, BT);
  for (let k = 0; k < top.open.length; k += 2) {
    const a = top.open[k], b = top.open[k + 1];
    if ((BV[a].on || 0) & (BV[b].on || 0) & SEAM) { BV[a].on |= NOTCH; BV[b].on |= NOTCH; }
  }
  smoothFree(BV, BT, { V, P, N, specP, from }, 8);
  // off the cloth as any turned band is, but a coat's cloth is thick and a lapel lies flat on it
  const gap = Math.min(o.thick, 0.004) + 0.0015, hair = 0.0008;
  // A lapel starts flat on the cloth at the break and rises off it over its first centimetres: the break is at the
  // crease under the bust, where a band lifted along the cloth's normals crosses itself (a tooth in its edge on
  // Spec; on a body with a fuller bust its edge went 4 to 7 mm under the cloth).
  const lift = BV.map((q) => {
    const by = widthOf.get(q), w = Math.max(1e-4, by.width(q)), rise = ease(0.005, 0.04, q.s[1] - lap.above);
    return hair + rise * ((gap - hair) * ease(0, 0.012, q.e) + by.flare * clamp01(w / 0.02) * clamp01(q.e / w) ** 1.5);
  });
  const BP = BV.map((q, i) => [q.c[0] + q.cn[0] * lift[i], q.c[1] + q.cn[1] * lift[i], q.c[2] + q.cn[2] * lift[i]]);
  const free = freeEdge(BV, BT, BP, FAR | NOTCH);
  return { V: BV, T: BT, P: BP, trim: free, edges: { [band.edge]: free }, follow: BV.map((q) => q.w), lift, calm: true };
}

// ---- the lathe --------------------------------------------------------------------------------------------------

// How far out the given points reach round a vertical axis, in rings at the heights ys and nA angle bins from +X
// (the model's left) toward +Z (its front); points within `slab` of a ring's height count for it. Empty bins take
// their neighbours, then each ring is smoothed once. → Float32Array per ring
const REACH_STEP = 0.005;
function reach(points, ys, cx, cz, nA, slab) {
  const rings = ys.map(() => new Float32Array(nA).fill(-1));
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    for (let k = 0; k < ys.length; k++) {
      if (Math.abs(y - ys[k]) > slab) continue;
      const dx = x - cx, dz = z - cz, r = hypot(dx, dz);
      const a = Math.floor((((Math.atan2(dz, dx) / TAU) + 1) % 1) * nA) % nA;
      if (r > rings[k][a]) rings[k][a] = r;
    }
  }
  for (const ring of rings) {
    let known = 0;
    for (const r of ring) if (r >= 0) known++;
    if (!known) { ring.fill(0.05); continue; }
    for (let pass = 0; pass < nA && ring.some((r) => r < 0); pass++) {
      const was = ring.slice();
      for (let a = 0; a < nA; a++) {
        if (was[a] >= 0) continue;
        const l = was[(a + nA - 1) % nA], r = was[(a + 1) % nA];
        if (l >= 0 || r >= 0) ring[a] = Math.max(l, r);
      }
    }
    const was = ring.slice();
    for (let a = 0; a < nA; a++) ring[a] = (was[(a + nA - 1) % nA] + was[a] * 2 + was[(a + 1) % nA]) / 4;
  }
  return rings;
}

// a grid of rows × (nA + 1) vertices into triangles; `flip` swaps the winding
function gridTris(rows, nA, flip) {
  const tris = [], row = nA + 1;
  for (let k = 0; k < rows - 1; k++) for (let a = 0; a < nA; a++) {
    const i0 = k * row + a, i1 = i0 + 1, i2 = i0 + row, i3 = i2 + 1;
    if (flip) tris.push([i0, i2, i1], [i1, i2, i3]); else tris.push([i0, i1, i2], [i1, i3, i2]);
  }
  return tris;
}

/** The weights of a lathe skirt's vertex: hips at the waist, the legs further down, the lower legs past the knee. */
export function skirtWeights(body, L, topY, y, side) {
  const J = body.boneIndexOfHuman;
  const drop = topY - y;
  const hipsW = 1 - ease(0, 0.3, drop) * 0.75, legW = 1 - hipsW;
  const lowW = y < L.kneeY ? ease(0, 0.15, L.kneeY - y) * 0.5 : 0;
  const all = [[J.hips, hipsW], [J.leftUpperLeg, legW * (1 - lowW) * (1 + side) / 2], [J.rightUpperLeg, legW * (1 - lowW) * (1 - side) / 2]];
  if (lowW > 0) all.push([J.leftLowerLeg, legW * lowW * (1 + side) / 2], [J.rightLowerLeg, legW * lowW * (1 - side) / 2]);
  return all.filter((s) => s[0] !== undefined);
}

// ---- cloth that lies close to the skin follows it ---------------------------------------------------------------
//
// The lathe's weights hang a skirt from the hips: every ring keeps a quarter on them, splits the legs' share by where
// it is round the axis, and gives the lower legs half at most. Cloth that stands well off the legs can move so; cloth
// that lies on a leg cannot, for the leg leaves it behind (a raised thigh comes up through it, a calf goes out of its
// back). Two rules mend that, and where neither bites the lathe's weights are kept to the bit:
//
//  1. A ring that is tight (its closest cloth is near the skin for its depth below the hips' joint) takes the weights
//     of the skin nearest each of its vertices, as a shell does. Only the hips and the four leg bones carry it (the
//     trunk's share goes to the hips, a foot's to its lower leg).
//  2. In front of the legs the hips keep no more of the cloth than a thigh raised level leaves room for, however
//     loose the ring: a seated thigh otherwise comes up through the cloth that hangs in front of the hip's crease.
//
// What the two change is then made smooth over the cloth's grid. The cloth's places are not changed, only its weights,
// and a cloth that swings (./swing.js) keeps the lathe's.
const FOLLOW = Object.freeze({
  tight: [0.2, 0.35], // a ring's least standoff over (its depth below the joint + `depth0`): tight below, loose above
  depth0: 0.08,
  web: 0.03, // in front, each side's skin is asked from this far off the middle, and the two joined over it
  smooth: 2, // passes of a 1-2-1 blur, round the ring and down the rings
});
const sidesOf = new WeakMap();
// the skin that is not arm or hand, as a surface for each side of the body (a triangle across the middle is in both),
// and which of the five each skin joint's weight goes to
function sideSurfaces(body) {
  let s = sidesOf.get(body);
  if (s) return s;
  const R = BODY_REGIONS.length, ARM = BODY_REGIONS.indexOf('arm'), HAND = BODY_REGIONS.indexOf('hand');
  const legs = (i) => body.regionW[i * R + ARM] + body.regionW[i * R + HAND] < 0.3;
  const left = [], right = [], P = body.pos, I = body.index;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!legs(a) || !legs(b) || !legs(c)) continue;
    if (Math.max(P[a * 3], P[b * 3], P[c * 3]) >= 0) left.push(a, b, c);
    if (Math.min(P[a * 3], P[b * 3], P[c * 3]) <= 0) right.push(a, b, c);
  }
  // 0 the hips, 1 and 2 the left and right upper legs, 3 and 4 the lower
  const SLOT = { leftUpperLeg: 1, rightUpperLeg: 2, leftLowerLeg: 3, leftFoot: 3, leftToes: 3, rightLowerLeg: 4, rightFoot: 4, rightToes: 4 };
  const slot = body.skinJoints.map((_, j) => SLOT[body.boneHuman[j]] ?? 0);
  s = { left: makeSurface(P, Int32Array.from(left), { cell: 0.02 }), right: makeSurface(P, Int32Array.from(right), { cell: 0.02 }), slot };
  sidesOf.set(body, s);
  return s;
}
// the skin's weights at the point of one side's skin nearest to p, as the five; → its distance, or Infinity
function sideWeights(body, surface, slot, p, radius, out) {
  const h = nearest(surface, p, radius);
  out.fill(0);
  if (!h) return Infinity;
  let sum = 0;
  for (let k = 0; k < 3; k++) for (const [j, x] of body.skin[surface.tris[h.tri * 3 + k]]) { out[slot[j]] += x * h.bary[k]; sum += x * h.bary[k]; }
  if (sum > 0) for (let i = 0; i < 5; i++) out[i] /= sum;
  return Math.abs(h.d);
}

// ---- a slit -------------------------------------------------------------------------------------------------------
//
// A slit is an opening cut up from the hem: one column of the sweep's faces left out from the slit's top down, and
// the two columns of vertices beside it drawn together at its top and apart toward the hem, so it is a narrow V. Its
// two edges are vertices of their own, so each moves with the cloth on its own side.
const SLIT_HALF = 1; // how far each edge stands from the slit's middle at the hem, in columns
// a robe's V (`vee`): how far each front edge moves in at the hem at 1, as a part of a turn (54°), and how far down
// (a part of the skirt's length) it has moved all the way
const VEE_MOST = 0.15, VEE_REACH = 0.8;
// a robe's flare behind (`backFlare`): how far back the axis goes at 1, as a part of the flare (so the front comes
// forward a third as far as it would, and the back goes out two thirds further)
const BACK_SHIFT = 0.67;
/** Where a skirt's slits are, as parts of a turn from the wearer's left through the front. */
export const SLIT_AT = Object.freeze({ back: [0.75], left: [0], right: [0.5], sides: [0, 0.5] });

// `hang`: how far below the hem something will hang from it (a frill, a petticoat; metres, 0 for nothing): the sweep is
// then carried on that far under the hem, as rings of its own that the skirt does not use, and given back as `under`
// (hangStrip builds on it).
// `swing` (above 0): the cloth below the hips' joint hangs from chains of the garment's own bones (./swing.js), given
// back as `swing`, on roots that follow the legs as the lathe's weights do; at 0 it is weighted to the hips and the
// legs, as it always was. The chains are planned on the body the garment is cut on (`cut`: its rings' top and hem
// there, its hips' joint and its knees), so a garment has the same bones on every body it is built on.
function sweepSkirt(body, v, L, { topY, length, flare, pleats, knife = false, band = 0, from = 0, to = 1, margin = 0, ruffle = 0, sides = 'side', hang = 0, swing = 0, name = 'skirt', cut = null, slit = null, vee = 0, back = 0, keep = 0, room = 0 }) {
  const hemY = lerp(L.crotchY - 0.03, L.ankleY + 0.02, length);
  // Its columns: 64 round the sweep. With pleats, all the way round, every pleat has the same number of columns, a
  // multiple of four (4, 8, 12 …: the one that brings the whole nearest 64, so 48 to 96 for 6 to 24 pleats), so
  // that each fold falls on a column and the pleats come out alike; and the hem's wave is four columns to a wave
  // (16 waves on 64), so a whole number of waves to a pleat. (Until builder 3 it was 64 whatever the pleats, and
  // 44 waves: more than 64 columns can draw, so both came out uneven.) A part sweep has no pleats, and columns
  // enough for the 44. The number of pleats is a whole one: the columns are counted from it.
  const whole = to - from === 1;
  pleats = whole ? Math.max(0, Math.round(pleats) || 0) : 0;
  const per = pleats > 0 ? Math.max(4, Math.round(64 / pleats / 4) * 4) : 0;
  const nR = 30, nA = per ? pleats * per : 64;
  // slits (`slit`: { at: [parts of a turn], topY }): only in a sweep all the way round with no pleats and nothing
  // swinging, and only when they are two rings tall or more. The sweep is then turned a column and a half, so that
  // a slit's middle falls between two columns and the seam's column is no slit's edge (the seam's two columns are
  // one place: with a slit beside it one of them would be left with no face, and an item drops such vertices).
  // `cuts` are the columns on the near side of each slit, `cutTop` the ring their tops are on.
  let cuts = null, cutTop = nR;
  if (slit?.at?.length && whole && !pleats && !(swing > 0)) {
    const k0 = Math.round((topY - Math.min(topY, slit.topY)) / (topY - hemY) * (nR - 1));
    if (k0 <= nR - 3) { cutTop = Math.max(1, k0); cuts = slit.at.map((f) => (((Math.round(f * nA) + 1) % nA) + nA) % nA); from = -1.5 / nA; to = from + 1; }
  }
  // how far a slit's edge at ring k stands from its middle, in columns; and a slit's middle, as a part of a turn
  const slitHalf = (k) => SLIT_HALF * ease(0, 1, (k - cutTop) / (nR - 1 - cutTop));
  const slitMid = (c) => from + (c + 0.5) / nA;
  const binAt = (f) => ((Math.floor(f * nA) % nA) + nA) % nA;
  // which slit's edge vertex (k, a) is, and on which side of it: [the slit's column, -1 or 1], or null
  const edgeOf = (k, a) => {
    if (!cuts || k < cutTop || k >= nR) return null;
    const m = ((a % nA) + nA) % nA;
    for (const c of cuts) { if (m === c) return [c, -1]; if (m === (c + 1) % nA) return [c, 1]; }
    return null;
  };
  const waves = whole ? nA / 4 : 44;
  const ys = Array.from({ length: nR }, (_, k) => lerp(topY, hemY, k / (nR - 1)));
  // a part sweep's span on ring k: with `vee` (a part of a turn) each side edge moves in from its place at the top by
  // up to vee at the hem, most of the way in the upper half (VEE_REACH of the way down, easing out), and the
  // rings that hang from the hem keep the hem's. Without it the span is from–to on every ring
  const veeIn = (k) => (vee > 0 ? vee * (1 - (1 - clamp01((k / (nR - 1)) / VEE_REACH)) ** 2) : 0);
  const spanOf = (k) => { const e = veeIn(k); return [from + e, to - e]; };
  // a waistband (a skirt's, all the way round): the rings within its height of the top stand BAND_OUT out and carry no
  // pleats, which start at its height
  const bandH = whole && band > 0 ? Math.min(lerp(0.02, 0.05, clamp01(band)), 0.35 * (topY - hemY)) : 0;
  // (the rings keep their even spacing: a band of rings set closer, with a ledge a few millimetres tall under it,
  // turned its triangles over where the skirt was pushed out over a T-shirt or a shirt)
  const inBand = (k) => bandH > 0 && topY - ys[k] <= bandH + 1e-9;
  const pleatTop = bandH ? topY - bandH : topY;
  // knife pleats: how deep a pleat is at the hem, from the values alone (the hem's size as foldsOf puts it), so that it
  // is the same on every body
  const knifeD = knife && pleats > 0 ? Math.min(KNIFE_MOST, KNIFE_SHARE * TAU * hemSizeOf(v.length, flare) / pleats) : 0;
  const cz = L.hipsZ;
  const R = BODY_REGIONS.length, ARM = BODY_REGIONS.indexOf('arm'), HAND = BODY_REGIONS.indexOf('hand');
  const pts = [];
  let floorY = Infinity;
  const low = new Uint8Array(body.count);
  for (let i = 0; i < body.count; i++) {
    if (body.pos[i * 3 + 1] < floorY) floorY = body.pos[i * 3 + 1];
    if (body.regionW[i * R + ARM] + body.regionW[i * R + HAND] < 0.3 && body.pos[i * 3 + 1] < topY + 0.03) { low[i] = 1; pts.push(body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]); }
  }
  // and points across the skin's triangles between them, a few millimetres apart: by its vertices alone (2 to 4 cm
  // apart) a ring's reach was that of whichever few fell in each of its 64 directions, and came out jagged
  // (builder 3)
  for (let t = 0; t < body.index.length; t += 3) {
    const a = body.index[t], b = body.index[t + 1], c = body.index[t + 2];
    if (!low[a] || !low[b] || !low[c]) continue;
    const A = a * 3, B = b * 3, C = c * 3, P = body.pos;
    const long = Math.max(hypot(P[B] - P[A], P[B + 1] - P[A + 1], P[B + 2] - P[A + 2]), hypot(P[C] - P[B], P[C + 1] - P[B + 1], P[C + 2] - P[B + 2]), hypot(P[A] - P[C], P[A + 1] - P[C + 1], P[A + 2] - P[C + 2]));
    const n = Math.min(12, Math.ceil(long / REACH_STEP));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      if ((i === 0 && j === 0) || (i === n && j === 0) || (i === 0 && j === n)) continue;
      const u = i / n, w = j / n, m = 1 - u - w;
      pts.push(P[A] * m + P[B] * u + P[C] * w, P[A + 1] * m + P[B + 1] * u + P[C + 1] * w, P[A + 2] * m + P[B + 2] * u + P[C + 2] * w);
    }
  }
  // what hangs from the hem stops short of the floor: it is made shorter by `fits`, never left out
  const fits = hang > 0 ? Math.min(1, Math.max(0.01, hemY - floorY - 0.008) / hang) : 1;
  const nB = hang > 0 ? Math.ceil(hang * fits / HANG_STEP) + 1 : 0;
  for (let i = 1; i <= nB; i++) ys.push(hemY - i * HANG_STEP);
  // each ring takes the body's reach over its own band of height (half a ring's spacing either way, and a little):
  // with points all over the skin it no longer needs the 2.5 cm the vertices alone did, which at the waist reached
  // down to the wider hips
  const body0 = reach(pts, ys, 0, cz, nA, Math.min(0.025, Math.max(0.008, (topY - hemY) / (nR - 1) / 2 + 0.002)));
  const spread = 0.05 + flare * 0.95;
  const rings = [];
  for (let k = 0; k < ys.length; k++) {
    const drop = topY - ys[k];
    const ring = new Float32Array(nA);
    for (let a = 0; a < nA; a++) {
      let r = Math.max(body0[k][a] + 0.006 + v.thickness * 0.004, k ? rings[k - 1][a] : 0);
      r += (k ? ys[k - 1] - ys[k] : 0) * spread * ease(0, 0.12, drop);
      ring[a] = r;
    }
    if (k) {
      // rounder further down, so it reads as cloth and not as two legs
      const mean = ring.reduce((s, x) => s + x, 0) / nA;
      const m = ease(0.02, 0.25, drop) * 0.7;
      for (let a = 0; a < nA; a++) ring[a] = Math.max(ring[a], lerp(ring[a], mean, m));
    }
    rings.push(ring);
  }
  // `back` (0–1): the flare moved behind, as if the axis went back by BACK_SHIFT of the flare at full: the front comes
  // forward that much less and the back goes out that much more, the sides as they were. After the rounding above,
  // which would take a front brought in back out toward the ring's middle. The front never comes in by more than
  // the flare beyond `keep`'s (a skirt's or a dress's under it, 0–1), so it stays outside that
  if (back > 0) {
    let grown = 0;
    for (let k = 1; k < ys.length; k++) {
      grown += (ys[k - 1] - ys[k]) * ease(0, 0.12, topY - ys[k]);
      const shift = back * BACK_SHIFT * grown * spread, room = grown * (spread - (keep > 0 ? 0.05 + keep * 0.95 : 0));
      for (let a = 0; a < nA; a++) {
        const sn = Math.sin(((a + 0.5) / nA) * TAU);
        rings[k][a] += sn > 0 ? -Math.min(shift, Math.max(0, room)) * sn : -shift * sn;
      }
    }
  }
  // the cloth's distance from the axis on ring k at angle step a, pleats and ruffle and all, with its angle
  // the ring's size at a part of a turn: the size of the column it is in; in a sweep turned for a slit, whose
  // columns fall between the plain sweep's, the size between the two columns beside it, so that the cloth is the
  // plain skirt's surface still (and a slit's two edges are one place at its top)
  const ringAt = (k, f) => {
    if (!cuts) return rings[k][binAt(f)];
    const u = f * nA, b0 = Math.floor(u);
    return lerp(rings[k][((b0 % nA) + nA) % nA], rings[k][(((b0 + 1) % nA) + nA) % nA], u - b0);
  };
  const radius = (k, a) => {
    const drop = topY - ys[k];
    const [f0, f1] = spanOf(k);
    let f = f0 + (f1 - f0) * (a / nA);
    const e = edgeOf(k, a);
    // a slit's edge: off its column, to where the V puts it
    if (e) f = slitMid(e[0]) + e[1] * slitHalf(k) / nA;
    const th = f * TAU;
    // (`room`: more margin, from none at the top to all of it 8 cm down, so that the top still meets what is above it)
    let r = ringAt(k, f) + margin + (room > 0 ? room * ease(0, 0.08, drop) : 0);
    if (inBand(k)) r += BAND_OUT;
    else if (knifeD > 0) {
      // across each pleat: out in a straight line over its first three quarters, back over the last (the fold). Deeper
      // in a straight line from the band's foot (or the top) to the hem; the trough on the ring down to the pleats'
      // middle, then off it in a straight line to KNIFE_TROUGH of the depth at the hem
      const ph = (((f * pleats) % 1) + 1) % 1, s = ph < KNIFE_PANEL ? ph / KNIFE_PANEL : (1 - ph) / (1 - KNIFE_PANEL);
      const rp = clamp01((pleatTop - ys[k]) / Math.max(1e-6, pleatTop - hemY));
      r += knifeD * rp * s + knifeD * KNIFE_TROUGH * clamp01((rp - KNIFE_LIFT_FROM) / (1 - KNIFE_LIFT_FROM)) * (1 - s);
    } else if (pleats > 0) r *= 1 + 0.035 * ease(0.03, 0.2, drop) * Math.abs(Math.sin(th * pleats / 2));
    if (ruffle > 0) r += ruffle * 0.014 * (0.5 + 0.5 * Math.sin(th * waves)) * ease(0.06, 0, ys[k] - hemY);
    return [r, th, f];
  };
  // how far the cloth at ring k, angle step a stands off the skin: the body's reach on the rings about its height,
  // each bin's reach a point of the skin, and the nearest of them. → [distance, the way to the cloth sideways, forward]
  let outline = null;
  const standoff = (k, a) => {
    outline ||= body0.map((ring) => { const o = new Float32Array(nA * 2); for (let b = 0; b < nA; b++) { const t = ((b + 0.5) / nA) * TAU; o[b * 2] = Math.cos(t) * ring[b]; o[b * 2 + 1] = cz + Math.sin(t) * ring[b]; } return o; });
    const [r, th, f] = radius(k, a);
    const x = Math.cos(th) * r, z = cz + Math.sin(th) * r, a0 = Math.floor((((f % 1) + 1) % 1) * nA), near = Math.ceil(nA / 4);
    let d2 = Infinity, nx = 0, nz = 1;
    for (let q = Math.max(0, k - 2); q <= Math.min(ys.length - 1, k + 2); q++) {
      const o = outline[q], dy = ys[q] - ys[k];
      for (let i = -near; i <= near; i++) { const b = ((a0 + i) % nA + nA) % nA, dx = x - o[b * 2], dz = z - o[b * 2 + 1], d = dx * dx + dy * dy + dz * dz; if (d < d2) { d2 = d; nx = dx; nz = dz; } }
    }
    const d = Math.sqrt(d2) || 1e-9;
    return [d, nx / d, nz / d];
  };
  const stepOf = (k, f) => { const [f0, f1] = spanOf(k); return ((f - f0) / (f1 - f0)) * nA; };
  // the cloth's weights at ring k, angle step a: the lathe's, and with chains the legs' share of them given to the
  // chains (./swing.js)
  const lathe = (k, a) => skirtWeights(body, L, topY, ys[k], Math.cos(radius(k, a)[1]));
  let skinOf = lathe;
  // … and, with nothing swinging, the skin's own where the cloth lies close to it (above)
  // (a whole sweep only: a robe's skirt and an apron's panel keep the lathe's weights. On a part sweep a few rings at
  // the calf count as close to the legs under rings that hang free, and seated that band left a step in the hem)
  let follows = false;
  if (!(swing > 0) && whole) {
    const J = body.boneIndexOfHuman, five = [J.hips, J.leftUpperLeg, J.rightUpperLeg, J.leftLowerLeg, J.rightLowerLeg];
    const joint = body.joints.leftUpperLeg ?? body.joints.rightUpperLeg ?? [0, topY, cz], hipY = joint[1], hipZ = joint[2];
    const { left, right, slot } = sideSurfaces(body), wl = new Float64Array(5), wr = new Float64Array(5);
    const binOf = (a) => ((Math.floor((from + (to - from) * (a / nA)) * nA) % nA) + nA) % nA;
    const cosB = Array.from({ length: nA }, (_, i) => Math.cos((i + 0.5) / nA * TAU)), sinB = Array.from({ length: nA }, (_, i) => Math.sin((i + 0.5) / nA * TAU));
    // the skin's front down each column: the body's reach on the skirt's own rings, and on a few rows under its hem
    // (the skin that meets the hem's cloth is as far from the joint as the cloth is, so a little lower)
    const below = [];
    for (let i = 1; i <= 6 && hemY - i * 0.015 > floorY; i++) below.push(hemY - i * 0.015);
    const frontY = ys.slice(0, nR).concat(below);
    let first = 0;
    while (first < nR - 1 && ys[first] > hipY) first++;
    // … bridged: where a straight line from the skin a little to one side to the skin a little to the other passes
    // outside the skin between them, the line is taken. So the hollow between two thighs counts as filled, and the
    // cloth in front of it has no more room than the cloth in front of the legs; a round front is left as it is
    const span = Math.floor(nA / 8);
    const frontR = body0.slice(0, nR).concat(below.length ? reach(pts, below, 0, cz, nA, 0.012) : []).map((ring) => {
      const o = new Float32Array(nA);
      for (let b = 0; b < nA; b++) {
        let m = ring[b];
        for (let i = 1; i <= span; i++) {
          const pb = ((b - i) % nA + nA) % nA, px = cosB[pb] * ring[pb], pz = sinB[pb] * ring[pb];
          for (let j = 1; j <= span; j++) {
            const qb = (b + j) % nA, ex = cosB[qb] * ring[qb] - px, ez = sinB[qb] * ring[qb] - pz, den = cosB[b] * ez - sinB[b] * ex;
            if (den > 1e-9) m = Math.max(m, (px * ez - pz * ex) / den);
          }
        }
        o[b] = m;
      }
      return o;
    });
    // how tight each ring is: its closest cloth's distance from the skin, against its depth below the hips' joint
    const tight = ys.slice(0, nR).map((y, k) => {
      let least = Infinity;
      for (let a = 0; a <= nA; a++) { const b = binOf(a); least = Math.min(least, rings[k][b] - body0[k][b]); }
      return 1 - ease(FOLLOW.tight[0], FOLLOW.tight[1], least / (Math.max(0, hipY - y) + FOLLOW.depth0));
    });
    const slack = (topY - hemY) / (nR - 1) / 2 + 0.03;
    // what each vertex's weights change by, as the five: worked out for the whole grid first, so it can be made smooth
    const cols = nA + 1, delta = new Float64Array(nR * cols * 5), base = new Float64Array(nR * cols * 5);
    for (let k = 0; k < nR; k++) for (let a = 0; a <= nA; a++) {
      const o = (k * cols + a) * 5, out = [0, 0, 0, 0, 0];
      for (const [j, w] of lathe(k, a)) out[five.indexOf(j)] += w;
      for (let i = 0; i < 5; i++) base[o + i] = out[i];
      // the cloth's own place on its ring, before a margin, pleats or a ruffle
      const b = binOf(a), [, th, fAt] = radius(k, a), r = ringAt(k, fAt);
      const x = Math.cos(th) * r, y = ys[k], z = cz + Math.sin(th) * r;
      const t = tight[k];
      if (t > 0) {
        // In front, each side's skin is asked from no nearer the middle than the band's edge: between the legs the
        // nearest skin is the trunk's, which would hold the middle of the cloth back while the cloth beside it goes
        // with the legs. (Behind, the middle is left to the trunk: the legs go forward from under it.) Only the side
        // a vertex is on is asked, and both in the band between them. The search goes no further than the ring's
        // own skin is known to be on that side, and a little; if that finds nothing it goes further.
        const web = Math.max(0.004, FOLLOW.web * ease(-0.3, 0.3, Math.sin(th)));
        const ask = (surface, px, side, out5) => {
          if (x * side <= -web) return Infinity;
          let d2 = Infinity;
          for (let b2 = 0; b2 < nA; b2++) {
            if (cosB[b2] * side < -0.2 || !(body0[k][b2] > 0)) continue;
            const ex = cosB[b2] * body0[k][b2] - px, ez = cz + sinB[b2] * body0[k][b2] - z, e2 = ex * ex + ez * ez;
            if (e2 < d2) d2 = e2;
          }
          const p = [px, y, z], far = Math.sqrt(d2) + slack;
          let d = sideWeights(body, surface, slot, p, far, out5);
          if (d === Infinity) d = sideWeights(body, surface, slot, p, far * 2 + 0.05, out5);
          if (d === Infinity) d = sideWeights(body, surface, slot, p, 0.6, out5);
          return d;
        };
        const sL = ask(left, Math.max(x, web), 1, wl), sR = ask(right, Math.min(x, -web), -1, wr);
        if (sL < Infinity || sR < Infinity) {
          const sl = sR === Infinity ? 1 : sL === Infinity ? 0 : ease(-web, web, x);
          for (let i = 0; i < 5; i++) out[i] = out[i] * (1 - t) + (wl[i] * sl + wr[i] * (1 - sl)) * t;
        }
      }
      // In front of the legs, the hips keep no more of the cloth than a thigh raised level leaves room for. Cloth that
      // is part the hips' turns less than the leg does, by the angle whose tangent is the hips' share over the
      // legs'; the skin that meets it is the leg's as far from the joint as the cloth is, and the cloth must not
      // fall behind the leg by more than the angle between the two (seen from the joint, from the side).
      const front = Math.sin(th);
      if (front > 0.2 && z > hipZ) {
        const cy = hipY - y, czz = z - hipZ, out2 = cy * cy + czz * czz;
        // the skin's front down this column, from the joint's height: the first of it as far out as the cloth
        let sy = 0, sz = 0, found = false, py = 0, pz = 0, pr = -1;
        for (let q = first; q < frontY.length; q++) {
          const qy = hipY - frontY[q], qz = cz + front * frontR[q][b] - hipZ, qr = qy * qy + qz * qz;
          if (qr >= out2 && qy >= 0) {
            const u = pr >= 0 && qr > pr ? clamp01((out2 - pr) / (qr - pr)) : 1;
            sy = pr >= 0 ? lerp(py, qy, u) : qy; sz = pr >= 0 ? lerp(pz, qz, u) : qz; found = true;
            break;
          }
          py = qy; pz = qz; pr = qr;
        }
        // the angle from the skin's direction on to the cloth's, by its tangent
        const dot = sy * cy + sz * czz, cross = sy * czz - sz * cy;
        if (found && dot > 0 && cross >= 0) {
          const tan = cross / dot, most = lerp(1, tan / (1 + tan), ease(0.2, 0.6, front));
          if (out[0] > most) {
            const legs = 1 - out[0], add = out[0] - most;
            if (legs > 1e-6) for (let i = 1; i < 5; i++) out[i] += add * out[i] / legs;
            else { const sl = ease(-FOLLOW.web, FOLLOW.web, x); out[1] += add * sl; out[2] += add * (1 - sl); }
            out[0] = most;
          }
        }
      }
      for (let i = 0; i < 5; i++) { delta[o + i] = out[i] - base[o + i]; if (Math.abs(delta[o + i]) > 1e-9) follows = true; }
    }
    if (follows) {
      // Made smooth, round the ring (all the way round a whole one) and down the rings: one vertex's nearest skin, or
      // one column's room, is not its neighbour's, and weights that jump from vertex to vertex crease the cloth. A
      // slit's two edges are not neighbours.
      const tmp = new Float64Array(delta.length);
      const at = (k, a, d) => {
        const e = d ? edgeOf(k, a) : null;
        const a2 = e && e[1] === -d ? a : a + d;
        return (k * cols + (whole ? ((a2 % nA) + nA) % nA : Math.max(0, Math.min(nA, a2)))) * 5;
      };
      for (let pass = 0; pass < FOLLOW.smooth; pass++) {
        for (let k = 0; k < nR; k++) for (let a = 0; a <= nA; a++) for (let i = 0; i < 5; i++) tmp[(k * cols + a) * 5 + i] = (delta[at(k, a, -1) + i] + 2 * delta[at(k, a, 0) + i] + delta[at(k, a, 1) + i]) / 4;
        for (let k = 0; k < nR; k++) for (let a = 0; a <= nA; a++) for (let i = 0; i < 5; i++) delta[(k * cols + a) * 5 + i] = (tmp[(Math.max(0, k - 1) * cols + a) * 5 + i] + 2 * tmp[(k * cols + a) * 5 + i] + tmp[(Math.min(nR - 1, k + 1) * cols + a) * 5 + i]) / 4;
      }
      // at a column, and between two (what hangs from the hem has more columns than the hem): a share of both, so a
      // frill's top stays on the hem's line where the weights change round the ring
      skinOf = (k, a) => {
        const x = Math.max(0, Math.min(nA, a)), a0 = Math.min(nA, Math.floor(x)), t = x - a0;
        const o = (k * cols + a0) * 5, o1 = t > 0 ? (k * cols + a0 + 1) * 5 : o, out = [0, 0, 0, 0, 0];
        let sum = 0;
        for (let i = 0; i < 5; i++) {
          const w = Math.max(0, base[o + i] + delta[o + i]);
          out[i] = t > 0 ? w + (Math.max(0, base[o1 + i] + delta[o1 + i]) - w) * t : w;
          sum += out[i];
        }
        return out.map((w, i) => [five[i], w / sum]).filter((q) => q[0] !== undefined && q[1] > 0);
      };
    }
  }
  let chains = null;
  if (swing > 0) {
    const hipY = body.joints.leftUpperLeg?.[1] ?? body.joints.rightUpperLeg?.[1] ?? topY, hips = body.boneIndexOfHuman.hips;
    // how free each ring is of the legs (the least free place on it), for its joints' springs
    const depths = ys.slice(0, nR).map((y) => hipY - y);
    const share = ringShares(depths.map((h, k) => { let m = 1; for (let a = 0; a <= nA; a++) { const [d, nx, nz] = standoff(k, a); m = Math.min(m, freedom(d, h, nx, nz)); } return m; }), depths, swing);
    const cutTop = cut ? cut.topY : topY, cutHem = cut ? lerp(cut.L.crotchY - 0.03, cut.L.ankleY + 0.02, length) : hemY;
    chains = planSwing(body, {
      // (with a V the chains hang over the hem's span, so that none is in the opening; the cloth above it beside the
      // opening takes the outermost chain's weights)
      swing, ys: ys.slice(0, nR), from: spanOf(nR - 1)[0], to: spanOf(nR - 1)[1], own: body.skinJoints.length, name, robe: name === 'robe', share,
      plan: { ys: Array.from({ length: nR }, (_, k) => lerp(cutTop, cutHem, k / (nR - 1))), hipY: cut ? cut.hipY : body.joints.leftUpperLeg?.[1], kneeY: cut ? cut.kneeY : body.joints.leftLowerLeg?.[1] },
      at: (k, f) => { const [r, th] = radius(k, stepOf(k, f)); return [Math.cos(th) * r, ys[k], cz + Math.sin(th) * r]; },
      side: (k, f) => Math.cos(radius(k, stepOf(k, f))[1]),
      standoff: (k, f) => standoff(k, stepOf(k, f))[0],
    });
    if (chains) skinOf = (k, a) => swingSkin(lathe(k, a), chains.skin(k, radius(k, a)[2]), hips);
  }
  const verts = [];
  for (let k = 0; k < nR; k++) {
    for (let a = 0; a <= nA; a++) {
      const [r, th, f] = radius(k, a);
      // how far along the cloth from a side edge (a part sweep's), or from the nearest slit's edge
      const [f0, f1] = spanOf(k);
      let sideDist = to - from < 1 ? Math.min(f - f0, f1 - f) * TAU * r : 1;
      if (cuts) {
        const up = Math.max(0, ys[k] - ys[cutTop]), kk = Math.max(k, cutTop);
        for (const c of cuts) for (const s of [-1, 1]) {
          const turn = Math.abs((((f - slitMid(c) - s * slitHalf(kk) / nA) % 1) + 1.5) % 1 - 0.5);
          sideDist = Math.min(sideDist, Math.hypot(turn * TAU * r, up));
        }
      }
      verts.push({
        p: [Math.cos(th) * r, ys[k], cz + Math.sin(th) * r],
        skin: skinOf(k, a),
        uv: [a / nA, k / (nR - 1)],
        trim: Math.min(ys[k] - hemY, (topY - ys[k]) * 1.5, sideDist),
        edges: { hem: ys[k] - hemY, waist: (topY - ys[k]) * 1.5, ...(to - from < 1 || cuts ? { [sides]: sideDist } : {}) },
      });
    }
  }
  // the sweep under the hem: the skirt's last ring but one, its hem ring, then a ring every HANG_STEP
  let under = null;
  if (nB) {
    const grid = [];
    for (let k = nR - 2; k < ys.length; k++) {
      const row = [];
      for (let a = 0; a <= nA; a++) { const [r, th] = radius(k, a); row.push([Math.cos(th) * r, ys[k], cz + Math.sin(th) * r]); }
      grid.push(row);
    }
    under = { grid, nA, above: ys[nR - 2] - hemY, fits, cz, topY, from, to, sides, hemAt: (nR - 1) * (nA + 1), hemSkin: chains || follows ? (a) => skinOf(nR - 1, a) : null };
  }
  // a slit's faces are left out from its top down; the face above its top keeps the half that is not flat
  let tris = gridTris(nR, nA, false);
  if (cuts) tris = tris.filter((_, i) => { const q = i >> 1, k = Math.floor(q / nA), a = q % nA; return !cuts.includes(a) || k < cutTop - 1 || (k === cutTop - 1 && !(i & 1)); });
  // what the paint needs (./bake.js): knife pleats' count, where each folds back and where down they start; a band's
  // height (both as shares of the skirt's height, which is its v)
  const pleatPaint = knifeD > 0 || bandH > 0 ? { count: knifeD > 0 ? pleats : 0, panel: KNIFE_PANEL, from: (topY - pleatTop) / Math.max(1e-6, topY - hemY), band: bandH / Math.max(1e-6, topY - hemY), shift: 2 * knifeD } : null;
  return { verts, tris, row: nA + 1, hemY, under, swing: chains, ...(pleatPaint ? { pleatPaint } : {}) };
}

// the lower legs carry none of a ring that the chains carry this share of, or more

// ---- what hangs from a hem ----------------------------------------------------------------------------------------

/** The parts that hang from a skirt's hem, in the order they are built: a frill sewn along it, a petticoat showing below it. */
export const HANG_NAMES = Object.freeze(['frill', 'petticoat']);
const HANG_STEP = 0.01;
// knife pleats and a waistband (pleatShape, waistband): a pleat stands out over this share of it and folds back over the
// rest; its depth at the hem is this share of its width there, and no more than KNIFE_MOST; its trough stands this share
// of the depth off the skirt's ring at the hem, from KNIFE_LIFT_FROM of the way down the pleats (at the ring, a leg in
// Walk came through the troughs: 14 and 31 px against a soft skirt's 3 and 14; lifted all the way down, a jacket over
// the skirt stood out further, 30 mm against 1 on the thin body). A band stands this far out from the skirt's ring
const KNIFE_PANEL = 0.75, KNIFE_SHARE = 0.22, KNIFE_MOST = 0.018, KNIFE_TROUGH = 0.3, KNIFE_LIFT_FROM = 0.5;
const BAND_OUT = 0.002;
// a skirt's hem's distance from its axis as its values put it (foldsOf's): the same on every body
const hemSizeOf = (length, flare) => 0.15 + Math.max(0, lerp(0.23, 0.85, length) - 0.06) * (0.05 + 0.95 * flare); // the rings of a sweep carried on under a hem are this far apart
const HANG_TUCK = 0.002; // a hung strip starts this far above the hem, behind the cloth
const FOLD_PITCH = 0.035; // a fold of a gathered strip is about this wide
const FOLD_STEPS = 4; // and has this many columns of vertices
const FOLD_WAVE = [0, 1, 0, -1];

/**
 * What a garment's values ask to hang from its hem: { frill (how deep, metres; 0 for none), petticoat (how far it
 * shows below the hem, or below the frill; 0 for none) }. fields: the values its style takes.
 */
function hangsOf(fields, v) {
  const on = (k) => (fields.includes(k) && v[k] > 0 ? v[k] : 0);
  return { frill: on('frill') ? lerp(0.02, 0.08, on('frill')) : 0, petticoat: on('petticoat') ? lerp(0.015, 0.06, on('petticoat')) : 0 };
}

// How many folds a gathered strip round a hem has. It goes by the values alone and never by the body, so the strip
// has the same vertices on every body (an item's accessors keep their lengths when it is built again on its wearer):
// the hem's size as the values put it, a fold every FOLD_PITCH. arc: the part of a full turn the strip goes round.
function foldsOf(length, flare, arc) {
  const down = lerp(0.23, 0.85, length);
  const r = 0.15 + Math.max(0, down - 0.06) * (0.05 + 0.95 * flare);
  return Math.max(4, Math.round(Math.min(120, Math.max(24, (TAU * r) / FOLD_PITCH)) * arc));
}

// a point of a sweep carried on under the hem: d metres below the hem (above it when negative, as far as the
// skirt's last ring but one), x along the hem in angle steps
function underAt(u, d, x) {
  let i = 0, t = 1 + d / u.above;
  if (d > 0) { const q = d / HANG_STEP; i = 1 + Math.min(Math.floor(q), u.grid.length - 3); t = q - (i - 1); }
  const a = Math.min(Math.floor(x), u.nA - 1), s = x - a;
  const A = u.grid[i][a], B = u.grid[i][a + 1], C = u.grid[i + 1][a], D = u.grid[i + 1][a + 1];
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) { const top = A[c] + (B[c] - A[c]) * s, low = C[c] + (D[c] - C[c]) * s; out[c] = top + (low - top) * t; }
  return out;
}

// A strip of cloth hung from a skirt's hem (sw: its sweep, with `under`): it starts a little above the hem and
// `inset` behind the cloth, meets the hem's line, and goes `depth` down the sweep carried on under the hem, leaning
// out by `kick` for each metre down and gathered into `folds` folds that deepen to `wave` (metres, out from the
// sweep and never in) between `from` and `to` of its way down. `stay`: it keeps its inset all the way (a petticoat),
// where a frill comes out to the hem's line. `turn`: -1 puts its folds half a fold round from a strip with 1.
// → { verts, tris, cols (per column: the hem's angle step it hangs from and how far on to the next), row (vertices
// in a row), fixed (its first rows, which stay with the hem) }
function hangStrip(body, v, L, sw, { depth: full, folds, kick, wave, from, to, inset, stay = false, turn = 1, edge = null }) {
  const u = sw.under, nC = folds * FOLD_STEPS, arc = u.to - u.from;
  // its rows and its UVs go by the depth the values ask for, the same on every body; its size by what fits this one
  const rows = Math.max(2, Math.min(8, Math.round(full / 0.012))), depth = full * u.fits;
  const cols = [], verts = [], grid = [];
  for (let j = 0; j <= nC; j++) { const x = (j / nC) * u.nA, a = Math.min(Math.floor(x), u.nA - 1); cols.push([a, x - a]); }
  // how far down each column has come, and how far out it was a row before: every column is the same length of
  // cloth, so one that leans further out ends higher, and the lower edge goes up and down with the folds
  const fell = new Float64Array(nC + 1), was = new Float64Array(nC + 1);
  for (let i = 0; i <= rows + 1; i++) {
    const t = i ? (i - 1) / rows : 0, step = i > 1 ? depth / rows : 0;
    const row = [];
    for (let j = 0; j <= nC; j++) {
      const e = j / nC;
      // no two folds alike: each a little deeper or shallower than the next, the same again after a full turn
      const deep = 1 + 0.2 * Math.sin(TAU * 3 * e * arc + 1) + 0.12 * Math.sin(TAU * 7 * e * arc + 2.5);
      const lean = kick * depth * t + wave * deep * ease(from, to, t) * (0.5 + 0.5 * turn * FOLD_WAVE[j % FOLD_STEPS]);
      if (i > 1) fell[j] += Math.sqrt(Math.max(step * step - (lean - was[j]) * (lean - was[j]), 0.16 * step * step));
      was[j] = lean;
      const d = i ? fell[j] : -HANG_TUCK;
      const q = underAt(u, d, e * u.nA);
      const dx = q[0], dz = q[2] - u.cz, l = hypot(dx, dz) || 1;
      const out = lean - inset * (stay || !i ? 1 : 0);
      const p = [q[0] + (dx / l) * out, q[1], q[2] + (dz / l) * out];
      row.push(p);
      // (from a hem that swings it hangs as the hem's own column does)
      verts.push({ p, skin: u.hemSkin ? u.hemSkin(e * u.nA) : skirtWeights(body, L, u.topY, p[1], dx / l), uv: [e, (i ? HANG_TUCK + full * t : 0) / (full + HANG_TUCK)], side: arc < 1 ? Math.min(e, 1 - e) * arc * TAU * l : 1 });
    }
    grid.push(row);
  }
  // each vertex's distance from the strip's lower edge, along its own column of cloth
  const row = nC + 1;
  for (let j = 0; j <= nC; j++) {
    let far = 0;
    for (let i = rows + 1; i >= 0; i--) {
      if (i <= rows) far += hypot(grid[i + 1][j][0] - grid[i][j][0], grid[i + 1][j][1] - grid[i][j][1], grid[i + 1][j][2] - grid[i][j][2]);
      const q = verts[i * row + j];
      q.trim = Math.min(far, q.side);
      q.edges = edge ? { [edge]: far, ...(arc < 1 ? { [u.sides]: q.side } : {}) } : {};
    }
  }
  return { verts, tris: gridTris(rows + 2, nC, false), cols, row, fixed: 2, folds: Object.freeze({ count: folds, steps: FOLD_STEPS, turn, from, to }) };
}

const headCentre = (body) => {
  const [lo, hi] = body.headBox;
  const eyeY = body.joints.leftEye?.[1] ?? (lo[1] + hi[1]) / 2;
  return { lo, hi, eyeY, cx: (lo[0] + hi[0]) / 2, cz: (lo[2] + hi[2]) / 2 };
};

// ---- a tie and a bow -----------------------------------------------------------------------------------------------

// Where the front of the chest is for something laid on it (./neckwear.js): the skin, or the cloth worn under it where
// that is in front of the skin (a ray from the front goes through an open neckline to the garment's back; a collar
// and a hood are beside a knot, not under it). → { z(x, y): the front there with the gap the cloth keeps from it, or
// null beside the body; skin(p): the weights of the skin nearest p; knot: [x, y] }
// The knot is under the pit of the neck; over a top or a dress, at the lowest point of its neckline, and no more
// than 8 cm under the pit (a deep neckline's point is not where a knot is tied).
const PIT = 0.022, KNOT_LOW = 0.08;
function chestFront(body, L, inner, v) {
  const skin = skinSurface(body), W = body.meshWorld;
  const inBind = (pos) => {
    if (!W) return pos;
    const out = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      out[i] = W[0] * x + W[4] * y + W[8] * z + W[12]; out[i + 1] = W[1] * x + W[5] * y + W[9] * z + W[13]; out[i + 2] = W[2] * x + W[6] * y + W[10] * z + W[14];
    }
    return out;
  };
  const cloth = [];
  let neckline = -Infinity;
  for (const g of inner) {
    if (!g?.parts?.length) continue;
    const gap = layerGap(v.thickness, g.cloth ?? 0.3);
    for (const p of g.parts) {
      if (p.name === 'collar') continue;
      cloth.push({ surface: makeSurface(inBind(p.position), p.index, { cell: 0.02 }), gap });
      if (p.name === 'shell' && p.frame?.frontTop != null) neckline = Math.max(neckline, p.frame.frontTop);
    }
  }
  const FAR = 1, own = 0.002 + v.thickness * 0.003, from = [0, 0, 0], dir = [0, 0, -1];
  const z = (x, y) => {
    from[0] = x; from[1] = y; from[2] = FAR;
    const t = rayHit(skin, from, dir, 2 * FAR);
    if (t === Infinity) return null;
    const at = FAR - t;
    let most = at + own;
    for (const { surface, gap } of cloth) {
      const c = rayHit(surface, from, dir, 2 * FAR);
      if (c !== Infinity && FAR - c >= at) most = Math.max(most, FAR - c + gap);
    }
    return most;
  };
  const weights = (p) => {
    const h = nearest(skin, p, 0.3);
    if (!h) return [[body.boneIndexOfHuman.upperChest ?? body.boneIndexOfHuman.chest ?? 0, 1]];
    const w = new Map();
    for (let k = 0; k < 3; k++) for (const [j, x] of body.skin[body.index[h.tri * 3 + k]]) w.set(j, (w.get(j) ?? 0) + x * h.bary[k]);
    return [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  };
  const pit = L.neckBaseY - PIT;
  return { z, skin: weights, knot: [0, neckline > -Infinity ? Math.min(pit, Math.max(pit - KNOT_LOW, neckline - 0.006)) : pit] };
}

// ---- a hood ------------------------------------------------------------------------------------------------------

// A hood's grid: its columns round the neck, and down each column a row tucked under the neckline, the rows up the
// inside to the rim, the rim's three, the rows down the outside, and a row tucked under its lower edge.
const HOOD_COLS = 48, HOOD_IN = 3, HOOD_OUT = 10, HOOD_ROWS = 1 + HOOD_IN + 3 + HOOD_OUT + 1;
/** Where down a hood's UVs the top of its rim is: above it (smaller v) is the hood's inside, below it its outside. */
export const HOOD_LIP = (HOOD_IN + 2) / (HOOD_ROWS - 1);
const DEG = Math.PI / 180;
const hasHood = (fields, v) => fields.includes('hood') && !!v.hood && v.hood !== 'none';

// The cloth seen from behind: the farthest back (the least z) it reaches at each (x, y), in cells, smoothed over the
// cells that have cloth. P flat positions, I flat triangles. → (x, y) => z, Infinity where there is no cloth
function backOf(P, I, { x0, x1, y0, y1, cell }) {
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell), z = new Float32Array(nx * ny).fill(Infinity);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = P[a], ay = P[a + 1], bx = P[b], by = P[b + 1], qx = P[c], qy = P[c + 1];
    const d = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy);
    if (Math.abs(d) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, qx) - x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, qy) - y0) / cell)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, qy) - y0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell;
      const w0 = ((by - qy) * (x - qx) + (qx - bx) * (y - qy)) / d, w1 = ((qy - ay) * (x - qx) + (ax - qx) * (y - qy)) / d, w2 = 1 - w0 - w1;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      const zz = w0 * P[a + 2] + w1 * P[b + 2] + w2 * P[c + 2];
      if (zz < z[j * nx + i]) z[j * nx + i] = zz;
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const was = z.slice();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!Number.isFinite(was[j * nx + i])) continue;
      let sum = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const jj = j + dj, ii = i + di;
        if (jj < 0 || jj >= ny || ii < 0 || ii >= nx) continue;
        const q = was[jj * nx + ii];
        if (Number.isFinite(q)) { sum += q; n++; }
      }
      z[j * nx + i] = sum / n;
    }
  }
  return (x, y) => {
    const fx = (x - x0) / cell - 0.5, fy = (y - y0) / cell - 0.5, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    let sum = 0, wsum = 0;
    for (const [ii, jj, w] of [[i, j, (1 - tx) * (1 - ty)], [i + 1, j, tx * (1 - ty)], [i, j + 1, (1 - tx) * ty], [i + 1, j + 1, tx * ty]]) {
      if (ii < 0 || ii >= nx || jj < 0 || jj >= ny) continue;
      const q = z[jj * nx + ii];
      if (Number.isFinite(q)) { sum += q * w; wsum += w; }
    }
    return wsum > 1e-6 ? sum / wsum : Infinity;
  };
}

/**
 * A hood worn down, sewn to the shell's neck edge: `s` its size, 0 to 1. One sheet of cloth in HOOD_COLS columns
 * round the neck from the back (to where the neck edge ends at an open front, or 165° round a closed one). Each
 * column starts tucked under the neckline, rises up the inside to a rim standing off the neck (far behind it: the
 * pouch's mouth), turns over the rim, and comes down the outside: to just past the seam at the sides and the front
 * (a roll round the neck), and at the back down to the pouch's outline, drawn across the back, as far behind the
 * cloth as the cloth seen from behind is (backOf) and a loft more. Then every vertex is kept clear of the garment's
 * own cloth and of the skin. The numbers of vertices and triangles, the UVs and the sizes come from the value alone.
 * Each vertex is kept as shares of the cloth's vertices nearest it (`follow`), so the hood goes where that cloth
 * goes, and takes their weights; but the neck's and the head's only where it is sewn to the neckline, less up to the
 * rim and none from there on: a hood worn down lies on the shoulders and the back, and stays there when the head turns.
 */
function hoodOf(body, L, sh, s) {
  const { V, T, P, fields, uses, edges } = sh;
  const field = fields.findIndex((f) => f.hem && !f.trimOnly && f.edge === 'neck');
  if (field < 0 || !edges.neck) return null;
  const bit = 1 << field, cx = 0, cz = L.neckZ;
  // the seam: the shell's neck edge, by angle from the back (0 at the back, positive toward the wearer's left)
  const seam = [], seen = new Set();
  for (const [key, c] of uses) {
    if (c !== 1) continue;
    const cut = key.indexOf('_'), a = +key.slice(0, cut), b = +key.slice(cut + 1);
    if (!((V[a].on || 0) & (V[b].on || 0) & bit)) continue;
    for (const i of [a, b]) {
      if (seen.has(i)) continue;
      seen.add(i);
      const dx = P[i][0] - cx, dz = P[i][2] - cz;
      seam.push([Math.atan2(dx, -dz), hypot(dx, dz), P[i][1], i]);
    }
  }
  if (seam.length < 8) return null;
  seam.sort((a, b) => a[0] - b[0]);
  const seamAt = (phi) => {
    const hi = seam.findIndex((q) => q[0] >= phi);
    const b = seam[hi < 0 ? 0 : hi], a = seam[(hi < 0 ? seam.length : hi) - 1] ?? seam[seam.length - 1];
    let span = b[0] - a[0], at = phi - a[0];
    if (span <= 0) span += TAU;
    if (at < 0) at += TAU;
    const t = span > 1e-9 ? clamp01(at / span) : 0;
    return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  };
  // how far round the neck edge goes on each side: all the way on a closed neckline, to its ends at an open front
  const PHI = Math.min(165 * DEG, -seam[0][0] - 0.06, seam[seam.length - 1][0] - 0.06);
  if (PHI < 100 * DEG) return null;
  const polar = (phi, r, y) => [cx + Math.sin(phi) * r, y, cz - Math.cos(phi) * r];
  // its sizes, from the value alone
  const depth = lerp(0.16, 0.27, s), rimHigh = lerp(0.045, 0.075, s), lean = lerp(0.03, 0.055, s);
  const bulge = lerp(0.022, 0.045, s), lip = 0.006 + 0.004 * s, wide = lerp(66, 84, s) * DEG, square = 2.6;
  const nC = HOOD_COLS, nI = HOOD_IN, nO = HOOD_OUT, rows = HOOD_ROWS;
  const flatP = new Float32Array(P.length * 3), flatT = new Int32Array(T.length * 3);
  for (let i = 0; i < P.length; i++) flatP.set(P[i], i * 3);
  for (let t = 0; t < T.length; t++) flatT.set(T[t].v, t * 3);
  const [, backY] = seamAt(0), [sideR, sideY] = seamAt(wide);
  const back = backOf(flatP, flatT, { x0: -0.3, x1: 0.3, y0: backY - depth - 0.06, y1: backY + 0.1, cell: 0.006 });
  // the pouch's outline across the back: from the roll at the side of the neck, round its lowest point, and up again
  // (no wider than the shoulders, however wide the neckline is)
  const W = Math.min((sideR + 0.018) * Math.sin(wide), L.shoulderX * lerp(1.12, 1.2, s)), y0 = sideY + 0.002, H = y0 - (backY - depth);
  const pos = Array.from({ length: rows * (nC + 1) });
  for (let j = 0; j <= nC; j++) {
    const phi = lerp(-PHI, PHI, j / nC), af = Math.abs(phi), sg = Math.sign(phi);
    // f: how much of the rim there is (it comes down to the neckline at its ends); wr: how far it stands off the seam;
    // m: how much of the pouch this column has
    const f = 1 - ease(PHI - 65 * DEG, PHI, af), wr = 1 - ease(35 * DEG, 100 * DEG, af);
    const m = af < wide ? ease(0, 0.3, 1 - af / wide) : 0;
    const [seamR, seamY] = seamAt(phi);
    const high = 0.008 + (rimHigh * (0.7 + 0.3 * wr) - 0.008) * f, rho = 0.003 + (lip - 0.003) * f;
    const yc = seamY + high - rho, rc = seamR + (0.006 + lean * wr) * f + 0.002;
    const col = [polar(phi, seamR - 0.002, seamY - 0.003)];
    for (let i = 1; i <= nI; i++) { const t = i / (nI + 1); col.push(polar(phi, lerp(seamR, rc - rho, t ** 1.4), seamY + (yc - seamY) * (1 - (1 - t) ** 1.8))); }
    col.push(polar(phi, rc - rho, yc), polar(phi, rc, yc + rho), polar(phi, rc + rho, yc));
    const R0 = col[col.length - 1];
    // where the outside ends: by the seam (the roll), or on the pouch's outline
    const roll = polar(phi, seamR + 0.014 * f + 0.004, seamY + 0.002);
    let B = roll, tuck = polar(phi, seamR + 0.007 * f + 0.002, seamY + 0.001);
    if (m > 0) {
      const th = (af / wide) * Math.PI / 2;
      const xB = sg * W * Math.sin(th) ** (2 / square), yB = y0 - H * Math.cos(th) ** (2 / square), zB = back(xB, yB);
      if (Number.isFinite(zB)) {
        const zt = back(xB * 0.97, yB + 0.005);
        const on = [xB, yB, zB - 0.003], under = [xB * 0.97, yB + 0.005, (Number.isFinite(zt) ? zt : zB) - 0.0015];
        B = B.map((x, c) => lerp(x, on[c], m));
        tuck = tuck.map((x, c) => lerp(x, under[c], m));
      }
    }
    for (let k = 1; k <= nO; k++) {
      const u = k / nO, x = lerp(R0[0], B[0], u ** 0.75), y = lerp(R0[1], B[1], u);
      let z = lerp(R0[2], B[2], u);
      if (m > 0) {
        const zc = back(x, y);
        if (Number.isFinite(zc)) z = Math.min(z, zc - 0.003 - bulge * m * f * Math.sin(Math.PI * u ** 1.25));
      }
      col.push([x, y, z]);
    }
    col.push(tuck);
    for (let i = 0; i < rows; i++) pos[i * (nC + 1) + j] = col[i];
  }
  // kept clear of the garment's own cloth (but for the rows inside the neckline: past the cloth's edge there is no
  // inside or outside), and of the skin
  const cloth = makeSurface(flatP, flatT, { cell: 0.03 }), skin = skinSurface(body);
  const hit = { d: 0, q: [0, 0, 0], n: [0, 0, 0], tri: 0, bary: [0, 0, 0] };
  for (let pass = 0; pass < 3; pass++) for (let i = nC + 1; i < pos.length; i++) {
    const p = pos[i];
    if (i >= (nI + 4) * (nC + 1)) {
      const h = nearest(cloth, p, 0.05, hit);
      if (h && h.d < 0.0025) {
        const t = h.tri * 3, edge = edges.neck[flatT[t]] * h.bary[0] + edges.neck[flatT[t + 1]] * h.bary[1] + edges.neck[flatT[t + 2]] * h.bary[2];
        if (edge >= 0.004) { const mv = 0.0025 - h.d; p[0] += h.n[0] * mv; p[1] += h.n[1] * mv; p[2] += h.n[2] * mv; }
      }
    }
    const k = nearest(skin, p, 0.03, hit);
    if (k && k.d < 0.004) { const mv = 0.004 - k.d; p[0] += k.n[0] * mv; p[1] += k.n[1] * mv; p[2] += k.n[2] * mv; }
  }
  // each vertex by the cloth nearest it: where it goes when the cloth is moved, and how it is weighted
  const neck = body.boneIndexOfHuman.neck, head = body.boneIndexOfHuman.head, chest = body.boneIndexOfHuman.upperChest ?? body.boneIndexOfHuman.chest;
  const lipRow = nI + 2, verts = [];
  const far = new Float64Array(rows);
  for (let j = 0; j <= nC; j++) {
    // along the column from the rim's top, both ways: the rim is the hood's `neck` edge
    far[lipRow] = 0;
    for (let i = lipRow + 1; i < rows; i++) far[i] = far[i - 1] + hypot(...[0, 1, 2].map((c) => pos[i * (nC + 1) + j][c] - pos[(i - 1) * (nC + 1) + j][c]));
    for (let i = lipRow - 1; i >= 0; i--) far[i] = far[i + 1] + hypot(...[0, 1, 2].map((c) => pos[i * (nC + 1) + j][c] - pos[(i + 1) * (nC + 1) + j][c]));
    for (let i = 0; i < rows; i++) {
      const p = pos[i * (nC + 1) + j], h = nearest(cloth, p, 0.2, hit);
      const follow = h ? [0, 1, 2].map((c) => [flatT[h.tri * 3 + c], h.bary[c]]).filter((x) => x[1] > 1e-6) : [[seam[0][3], 1]];
      const skinOf = new Map();
      // sewn to the neckline, its first row turns with the neck as the cloth there does; less up to the rim, and
      // from the rim on not at all
      const turns = i < lipRow ? 1 - ease(0, lipRow, i) : 0;
      for (const [k, share] of follow) for (const [J, w] of V[k].skin) {
        const part = w * share * (J === neck || J === head ? turns : 1);
        if (part > 0) skinOf.set(J, (skinOf.get(J) || 0) + part);
      }
      if (!skinOf.size) skinOf.set(chest, 1);
      verts[i * (nC + 1) + j] = { p, skin: [...skinOf], uv: [j / nC, i / (rows - 1)], trim: far[i], edges: { neck: far[i] }, follow };
    }
  }
  return { verts, tris: gridTris(rows, nC, false) };
}

function knitCap(body, v) {
  const { hi, eyeY, cx, cz: c } = headCentre(body);
  const cz = c - 0.005, top = hi[1];
  const bottom = lerp(eyeY + 0.045, eyeY + 0.01, v.length);
  const nR = 18, nA = 48;
  const ys = Array.from({ length: nR }, (_, k) => lerp(bottom, top, Math.sin((k / (nR - 1)) * Math.PI / 2)));
  const head = reach(body.headPoints, ys, cx, cz, nA, 0.012);
  const J = body.boneIndexOfHuman.head, lift = 0.012 + v.fit * 0.03;
  const verts = [];
  for (let k = 0; k < nR; k++) {
    const last = k === nR - 1;
    for (let a = 0; a <= nA; a++) {
      const th = (a / nA) * TAU;
      const r = last ? 0 : head[k][a % nA] + 0.008 + v.thickness * 0.006 + (k / nR) * v.fit * 0.01;
      const y = last ? top + 0.01 + lift : ys[k] + (k / (nR - 1)) ** 2 * lift;
      verts.push({ p: [cx + Math.cos(th) * r, y, cz + Math.sin(th) * r], skin: [[J, 1]], uv: [a / nA, k / (nR - 1)], trim: ys[k] - bottom });
    }
  }
  return { verts, tris: gridTris(nR, nA, true) };
}

function frillBand(body, v) {
  const { lo, hi, eyeY, cx } = headCentre(body);
  const cy = eyeY + 0.005, zc = (lo[2] + hi[2]) / 2 + 0.015;
  const nA = 64, phi0 = 0.06 * Math.PI, phi1 = 0.94 * Math.PI;
  // how far the head reaches in a thin slice across it, ear to ear over the top
  const bins = new Float32Array(nA).fill(-1);
  const H = body.headPoints;
  for (let i = 0; i < H.length; i += 3) {
    if (Math.abs(H[i + 2] - zc) > 0.022) continue;
    const dx = H[i] - cx, dy = H[i + 1] - cy;
    const phi = Math.atan2(dy, dx);
    if (phi < phi0 || phi > phi1) continue;
    const a = Math.min(nA - 1, Math.floor(((phi - phi0) / (phi1 - phi0)) * nA));
    bins[a] = Math.max(bins[a], hypot(dx, dy));
  }
  const known = [...bins].filter((r) => r > 0);
  const fallback = known.length ? known.reduce((s, r) => s + r, 0) / known.length : 0.09;
  for (let a = 0; a < nA; a++) if (bins[a] < 0) bins[a] = fallback;
  const R = bins.map((_, a) => (bins[Math.max(0, a - 1)] + bins[a] * 2 + bins[Math.min(nA - 1, a + 1)]) / 4);
  const J = body.boneIndexOfHuman.head, frill = 0.012 + v.ruffle * 0.016;
  // across the band: z offset, how far out, trim (0 the band's colour, 1 the frill's)
  const rows = [[-0.012, 0.007, 0], [0.012, 0.007, 0], [0.014, 0.011, 1], [0.019, 0.011 + frill, 1]];
  const verts = [];
  rows.forEach(([dz, dr, tr], k) => {
    for (let a = 0; a <= nA; a++) {
      const phi = phi0 + (phi1 - phi0) * (a / nA);
      let r = R[Math.min(nA - 1, a)] + dr;
      // the frill's scallops, four columns to each: 16 over the head (builder 3: until then about 19, which 64
      // columns drew at uneven sizes)
      if (k === 3) r += 0.007 * Math.abs(Math.sin((Math.PI * a) / 4)) * (0.4 + v.ruffle);
      verts.push({ p: [cx + Math.cos(phi) * r, cy + Math.sin(phi) * r, zc + dz], skin: [[J, 1]], uv: [a / nA, k / 3], trim: tr });
    }
  });
  return { verts, tris: gridTris(rows.length, nA, true) };
}

// Our pointed hat: a round brim sloping gently down and turning up at its edge, a band fitted to the head, and a
// straight cone that leans back a little and ends in a point. length sets the brim's width, fit the crown's height.
function pointedHat(body, v) {
  const { eyeY, cx, cz } = headCentre(body);
  const bandY = eyeY + 0.06, nA = 64;
  const band = reach(body.headPoints, [bandY], cx, cz, nA, 0.012)[0].map((r) => r + 0.012 + v.thickness * 0.004);
  const brim = 0.2 + v.length * 0.2, height = 0.3 + v.fit * 0.16;
  const rows = [];
  const nBrim = 8, nCrown = 24;
  for (let k = 0; k <= nBrim; k++) {
    const t = 1 - k / nBrim; // 1 at the edge, 0 at the band
    const up = Math.max(0, (t - 0.8) / 0.2);
    rows.push({ s: 1, out: brim * t, y: -0.022 * t + 0.014 * up * up, lean: 0, u: 0, trim: 1 });
  }
  for (let k = 1; k <= nCrown; k++) {
    const t = k / nCrown;
    rows.push({ s: (1 - t) ** 1.2, out: 0, y: height * t, lean: 0.07 * t, u: t, trim: height * t });
  }
  const J = body.boneIndexOfHuman.head;
  const verts = [];
  for (const row of rows) {
    for (let a = 0; a <= nA; a++) {
      const th = (a / nA) * TAU;
      const r = band[a % nA] * row.s + row.out;
      verts.push({ p: [cx + Math.cos(th) * r, bandY + row.y, cz + Math.sin(th) * r - row.lean], skin: [[J, 1]], uv: [a / nA, row.u], trim: row.trim });
    }
  }
  return { verts, tris: gridTris(rows.length, nA, true) };
}

// ---- output -----------------------------------------------------------------------------------------------------

// world (bind) space back into the body mesh's own space
const toMeshSpace = (body) => (body.meshWorld ? invert(body.meshWorld) : null);

function shellPart(body, sh, name) {
  const { V, T, P, trim, edges } = sh;
  const N = V.map(() => [0, 0, 0]);
  for (const tri of T) {
    const [a, b, c] = tri.v;
    const ux = P[b][0] - P[a][0], uy = P[b][1] - P[a][1], uz = P[b][2] - P[a][2];
    const vx = P[c][0] - P[a][0], vy = P[c][1] - P[a][1], vz = P[c][2] - P[a][2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; }
  }
  for (const n of N) { const l = hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  // The way the cloth faces at rest, as the bake reads it to lay a pattern (restClothNormal): from the positions as
  // they are kept (single precision), with + − × ÷ and a square root alone, so it is the same bits in every engine.
  // (Math.hypot differs in its last bit between V8 and JavaScriptCore: N above did on four of eight garments tried.)
  const F = P.map((q) => [Math.fround(q[0]), Math.fround(q[1]), Math.fround(q[2])]), NC = V.map(() => [0, 0, 0]);
  for (const tri of T) {
    const [a, b, c] = tri.v;
    const ux = F[b][0] - F[a][0], uy = F[b][1] - F[a][1], uz = F[b][2] - F[a][2];
    const vx = F[c][0] - F[a][0], vy = F[c][1] - F[a][1], vz = F[c][2] - F[a][2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { NC[i][0] += n[0]; NC[i][1] += n[1]; NC[i][2] += n[2]; }
  }
  for (const n of NC) { const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  // one output vertex per (shell vertex, uv), so the atlas's seams survive
  const key = new Map();
  const pos = [], nrm = [], uv = [], jn = [], wt = [], tr = [], fp = [], fn = [], fc = [], fcn = [], index = [], from = [];
  const ed = Object.fromEntries(Object.keys(edges).map((k) => [k, []]));
  for (const tri of T) for (let c = 0; c < 3; c++) {
    const i = tri.v[c], u = tri.uv[c];
    const k = `${i}_${u[0].toFixed(5)}_${u[1].toFixed(5)}`;
    let id = key.get(k);
    if (id === undefined) {
      id = pos.length / 3; key.set(k, id); from.push(i);
      pos.push(...P[i]); nrm.push(...N[i]); uv.push(u[0], u[1]);
      const s = V[i].skin;
      for (let q = 0; q < 4; q++) { jn.push(s[q]?.[0] ?? 0); wt.push(s[q]?.[1] ?? 0); }
      tr.push(trim[i]); fp.push(...V[i].p); fn.push(...V[i].n); fc.push(...P[i]); fcn.push(...NC[i]);
      for (const k in ed) ed[k].push(edges[k][i]);
    }
    index.push(id);
  }
  const part = packPart(body, name, { pos, nrm, uv, jn, wt, tr, ed, fp, fn, fc, fcn, index });
  // grown from the skin: its rest normals are the skin's, the way each vertex was grown (./clear.js pushes its
  // edges that way)
  part.grown = true;
  madeFrom.set(part, from);
  return part;
}

// which building vertex each vertex of a shell's or a band's part came from (a part has one vertex for each of a
// building vertex's uvs)
const madeFrom = new WeakMap();
// Each building vertex's normal (unnormalised, flat) from the triangles' winding, as shellPart's are: P a part's
// positions, first[k] the part's first vertex made from building vertex k
function windingNormals(count, T, P, first) {
  const N = new Float32Array(count * 3);
  for (const tri of T) {
    const a = first[tri.v[0]] * 3, b = first[tri.v[1]] * 3, c = first[tri.v[2]] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of tri.v) { N[k * 3] += x; N[k * 3 + 1] += y; N[k * 3 + 2] += z; }
  }
  return N;
}

function lathePart(body, L, name) {
  const pos = [], uv = [], jn = [], wt = [], tr = [], index = [];
  // a lathe that names no edges has one: its trim, measured from its hem (a hat's band)
  const names = Object.keys(L.verts[0]?.edges ?? { hem: 0 });
  const ed = Object.fromEntries(names.map((k) => [k, []]));
  for (const q of L.verts) {
    for (const k of names) ed[k].push(q.edges ? q.edges[k] : q.trim);
    pos.push(...q.p); uv.push(q.uv[0], q.uv[1]);
    const s = q.skin.slice().sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = s.reduce((t, x) => t + x[1], 0) || 1;
    for (let k = 0; k < 4; k++) { jn.push(s[k]?.[0] ?? 0); wt.push((s[k]?.[1] ?? 0) / sum); }
    tr.push(q.trim);
  }
  for (const t of L.tris) index.push(...t);
  // a sweep all the way round ends where it began: its first and last columns are one place
  const joined = L.row ? seamOf(pos, L.row) : null;
  // (a mesh of tubes is smooth wherever its vertices share a place: round each tube's seam, and at a closed end)
  const nrm = L.weld ? weldedNormals(pos, index) : smoothNormals(pos, index, joined);
  const part = packPart(body, name, { pos, nrm, uv, jn, wt, tr, ed, fp: pos.slice(), fn: nrm.slice(), index });
  if (joined) part.joined = joined;
  return part;
}

// The seam of a grid whose rows are `row` vertices long: the rows whose first and last vertices are one place (a
// sweep all the way round), as pairs of vertices [first, last, first, last…], or null when no row closes. Their
// normals are made one (builder 3: until then each side had its own, a step of 5° to 17° down a skirt's seam).
function seamOf(pos, row) {
  const pairs = [];
  for (let i = 0; i + row <= pos.length / 3; i += row) {
    const a = i * 3, b = (i + row - 1) * 3;
    if (Math.abs(pos[a] - pos[b]) + Math.abs(pos[a + 1] - pos[b + 1]) + Math.abs(pos[a + 2] - pos[b + 2]) < 1e-6) pairs.push(i, i + row - 1);
  }
  return pairs.length ? Int32Array.from(pairs) : null;
}

// vertex normals as the sum of the faces round each vertex (each face's cross product, so larger faces count more);
// joined: pairs of vertices that are one place (seamOf), which take the faces round both
// Normals smoothed over every vertex at one place (to a hundredth of a millimetre).
function weldedNormals(pos, index) {
  const sums = new Map(), key = (i) => `${Math.round(pos[i] * 1e5)},${Math.round(pos[i + 1] * 1e5)},${Math.round(pos[i + 2] * 1e5)}`;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[c] - pos[b], uy = pos[c + 1] - pos[b + 1], uz = pos[c + 2] - pos[b + 2];
    const vx = pos[a] - pos[b], vy = pos[a + 1] - pos[b + 1], vz = pos[a + 2] - pos[b + 2];
    const f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { const k = key(i), s = sums.get(k); if (s) { s[0] += f[0]; s[1] += f[1]; s[2] += f[2]; } else sums.set(k, f.slice()); }
  }
  const n = new Array(pos.length).fill(0);
  for (let i = 0; i < pos.length; i += 3) {
    const s = sums.get(key(i)) || [0, 1, 0], l = hypot(s[0], s[1], s[2]) || 1;
    n[i] = s[0] / l; n[i + 1] = s[1] / l; n[i + 2] = s[2] / l;
  }
  return n;
}
function smoothNormals(pos, index, joined = null) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[c] - pos[b], uy = pos[c + 1] - pos[b + 1], uz = pos[c + 2] - pos[b + 2];
    const vx = pos[a] - pos[b], vy = pos[a + 1] - pos[b + 1], vz = pos[a + 2] - pos[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  if (joined) for (let k = 0; k < joined.length; k += 2) {
    const a = joined[k] * 3, b = joined[k + 1] * 3;
    for (let c = 0; c < 3; c++) n[a + c] = n[b + c] = n[a + c] + n[b + c];
  }
  for (let i = 0; i < n.length; i += 3) { const l = hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return Array.from(n);
}

function packPart(body, name, { pos, nrm, uv, jn, wt, tr, ed, fp, fn, fc = null, fcn = null, index }) {
  const m = toMeshSpace(body);
  if (m) {
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
      pos[i] = m[0] * x + m[4] * y + m[8] * z + m[12]; pos[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; pos[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const [a, b, c] = [nrm[i], nrm[i + 1], nrm[i + 2]];
      const W = body.meshWorld; // the inverse's normal matrix is the world matrix's transpose
      const nx = W[0] * a + W[1] * b + W[2] * c, ny = W[4] * a + W[5] * b + W[6] * c, nz = W[8] * a + W[9] * b + W[10] * c;
      const l = hypot(nx, ny, nz) || 1;
      nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
    }
  }
  const count = pos.length / 3;
  const part = {
    name, count,
    position: Float32Array.from(pos), normal: Float32Array.from(nrm), uv: Float32Array.from(uv),
    joints: Uint16Array.from(jn), weights: Float32Array.from(wt), trim: Float32Array.from(tr),
    edges: Object.fromEntries(Object.entries(ed).map(([k, a]) => [k, Float32Array.from(a)])),
    restPosition: Float32Array.from(fp), restNormal: Float32Array.from(fn),
    // the cloth's own place at rest, before it is cleared over what is worn under it: a lathe's is its rest position
    restCloth: fc ? Float32Array.from(fc) : null,
    // and the way the cloth faces there (one normal for each building vertex, so it is the same on both sides of a
    // seam in the UVs): a lathe's is its rest normal
    restClothNormal: fcn ? Float32Array.from(fcn) : null,
    index: count > 65535 ? Uint32Array.from(index) : Uint16Array.from(index),
  };
  part.restCloth ||= part.restPosition;
  part.restClothNormal ||= part.restNormal;
  return part;
}

// ---- the build --------------------------------------------------------------------------------------------------

/**
 * Build one garment. body: outfitBody's; recipe: a checked recipe. opts.under: how far the skirt or dress under an
 * apron or robe flares (0–1), so its panel clears it. → { parts: [{ name, count, position, normal, uv, joints
 * (the body skin's joint indices), weights, trim (distance into the cloth from a hem, for trim bands), edges ({ name:
 * Float32Array }: the same distance from each edge the part has, families.js EDGES), frame (where its painted details
 * go, detailFrame), restPosition, restNormal (the skin a shell vertex was grown from; a lathe's own place), restCloth,
 * restClothNormal (the cloth's own place at rest and the way it faces there, in the body's space, before it is
 * cleared over what is under it: patterns and painted details are laid there), index }], covered (Uint8Array over the body's vertices: 1 where the garment hides the skin; null for
 * lathe-only garments), skinOf (Int32Array over the body's vertices: the shell's vertex each one became, -1 where it
 * became none; null with covered), landmarks, cloth (its thickness value), cleared ({ moved, most }: how it was pushed
 * out over `inner`) }
 * opts.inner: the garments worn under it, as built ([makeGarment's results], ./layers.js wornOver says which): it is
 * pushed out to clear their cloth (./clear.js).
 * opts.swing: how far its swept cloth swings, where that is not its own recipe's to say (./layers.js swingOf: an
 * apron or a robe over a dress or a skirt swings as that does). Left out: its recipe's own.
 * opts.on: another body to build it on, the same mesh reshaped (./body.js shapedOutfitBody): the garment is cut where
 * it is cut on `body`, so it keeps the vertices, triangles, UVs and weights it has there, and is grown, swept and
 * cleared on `on` (an adaptive recipe, FITTING.md §5.8). Its parts and covered mask are then `on`'s.
 * opts[AS_BEFORE] (./then.js): a sock over a leg garment built as builder 4 built it before its sole was kept (no edge at the leg
 * garment's hem, the sole pushed with the rest): only to know an older item as one this builder made (fit/worn.js).
 */
export function makeGarment(body, recipe, { under = 0, inner = [], on = null, swing: swingAs = undefined, [AS_BEFORE]: then = false } = {}) {
  const asBefore = then === true; // (as the 1.0: none of the rules since)
  const fam = recipe.family, st = recipe.style;
  const spec = FAMILIES[fam]?.styles?.[st];
  if (!spec) throw new Error(`no style "${st}" in family "${fam}"`);
  const v = buildValues(recipe);
  const L0 = outfitLandmarks(body.joints);
  const target = on && on !== body ? { body: on, L: outfitLandmarks(on.joints) } : null;
  const parts = [];
  let covered = null, sh = null, shell = null;
  const hooded = hasHood(spec.fields, v);
  // a tie or a bow is made where it lies (./neckwear.js)
  const laid = fam === 'neckwear' && st !== 'choker';
  const bands = spec.builder.includes('shell') ? bandsOf(fam, st, v, L0, hooded) : null;
  if (spec.builder.includes('shell')) {
    sh = growShell(body, fam, st, v, L0, target, bands);
    if (sh) { shell = shellPart(body, sh, 'shell'); parts.push(shell); covered = sh.covered; }
  }
  // where a sweep's chains are planned (./swing.js): on the body the garment is cut on, whatever it is built on
  const hipY0 = body.joints.leftUpperLeg?.[1], kneeY0 = body.joints.leftLowerLeg?.[1];
  const cutOf = (topY) => ({ topY, L: L0, hipY: hipY0, kneeY: kneeY0 });
  // the lathes, and everything after the cut, on the body it is built on
  const L = target ? target.L : L0;
  body = target ? target.body : body;
  // a hood on its neckline, made from the cloth before it is cleared and put on after
  let hood = null;
  if (hooded && shell) {
    const made = hoodOf(body, L, sh, clamp01(v.hoodSize ?? 0.5));
    if (made) {
      hood = { part: lathePart(body, made, 'hood'), follow: made.verts.map((q) => q.follow), was: inner.length ? shell.position.slice() : null };
      // its UVs above the rim's top are the hood's inside, for the paint (./bake.js)
      hood.part.inside = Object.freeze({ to: HOOD_LIP });
      // worn out over whatever is worn over its garment: an outer garment is not cleared over it (./clear.js)
      hood.part.out = true;
      // the garment's neck edge is now the hood's rim: the shell's own takes no trim
      shell.edges.neck.fill(1);
    }
  }
  // what hangs from its hem (a frill, a petticoat), built with the skirt and put on after it is cleared
  const hangs = hangsOf(spec.fields, v), hung = [];
  // how far its swept cloth swings (./swing.js): 0, or a recipe that leaves it out, is the cloth carried by the legs
  let swing = spec.fields.includes('swing') ? swingAs ?? v.swing ?? 0 : 0;
  // (an apron or a robe over a skirt known only by its mesh, whose cloth hangs from no bones: still, as that is)
  if (swing > 0 && (fam === 'apron' || (fam === 'outer' && st === 'robe')) && !inner.some((g) => !g?.mesh && ['dress', 'skirt'].includes(g?.family))) {
    const skirts = inner.filter((g) => g?.mesh && hangsAsSkirt(body, g));
    if (skirts.length && !skirts.some((g) => g.swings)) swing = 0;
  }
  let swept = null, robed = null, tailed = null;
  if (fam === 'skirt' || fam === 'dress') {
    const topY = fam === 'dress' ? L.waistY - 0.005 : waistTopY(v, L);
    // a skirt's slit: from the hem up, at most to 6 cm under the hips' joint; not with pleats, with cloth that swings
    // or with anything hung from the hem (sweepSkirt, and here)
    const slitAt = fam === 'skirt' && spec.fields.includes('slit') && !(hangs.frill + hangs.petticoat > 0) ? SLIT_AT[v.slit] : null;
    const slit = slitAt ? { at: slitAt, topY: lerp(lerp(L.crotchY - 0.03, L.ankleY + 0.02, v.length), (body.joints.leftUpperLeg?.[1] ?? L.crotchY) - 0.06, clamp01(v.slitSize ?? FIELDS.slitSize.default)) } : null;
    swept = { sw: sweepSkirt(body, v, L, { topY, length: v.length, flare: v.flare, pleats: v.pleats, knife: v.pleatShape === 'knife', band: fam === 'skirt' ? v.waistband ?? 0 : 0, ruffle: v.ruffle, hang: hangs.frill + hangs.petticoat, swing, name: fam, cut: cutOf(fam === 'dress' ? L0.waistY - 0.005 : waistTopY(v, L0)), slit }), flare: v.flare, arc: 1 };
    parts.push(swept.part = lathePart(body, swept.sw, 'skirt'));
    // knife pleats and a band are painted (./bake.js): toon shading leaves the folds flat
    if (swept.sw.pleatPaint) swept.part.pleatPaint = swept.sw.pleatPaint;
  } else if (fam === 'apron') {
    // the front panel, a little outside whatever skirt is under it
    const flare = Math.max(0.5, under);
    swept = { sw: sweepSkirt(body, v, L, { topY: L.waistY - 0.005, length: v.length, flare, pleats: 0, from: 0.12, to: 0.38, margin: APRON_OFF, ruffle: v.ruffle, hang: hangs.frill, swing, name: 'panel', cut: cutOf(L0.waistY - 0.005) }), flare, arc: 0.26 };
    parts.push(swept.part = lathePart(body, swept.sw, 'panel'));
  } else if (fam === 'outer' && st === 'robe') {
    // the robe's skirt, open at the front
    const gap = 0.025 + v.open * 0.05;
    robed = sweepSkirt(body, v, L, { topY: robeTopY(v, L), length: v.length, flare: Math.max(v.flare, under), pleats: 0, from: 0.25 + gap, to: 1.25 - gap, margin: ROBE_OFF, room: DROP_ROOM * clamp01(v.drop ?? 0) ** 2, ruffle: 0, sides: 'front', swing, name: 'robe', cut: cutOf(robeTopY(v, L0)), vee: (v.vee || 0) * VEE_MOST, back: v.backFlare || 0, keep: under });
    parts.push(lathePart(body, robed, 'skirt'));
  } else if (fam === 'headwear') {
    const ears = st === 'catEars' ? 'cat' : st === 'rabbitEars' ? 'rabbit' : null;
    const make = st === 'beanie' ? knitCap : st === 'headband' ? frillBand : pointedHat;
    parts.push(lathePart(body, ears ? earsOf(body, v, ears) : make(body, v), 'hat'));
  } else if (fam === 'eyewear') {
    const part = lathePart(body, glassesOf(body, v, st), 'glasses');
    // (its lenses are painted whatever the trim's width: ./bake.js partLooks)
    if (v.lens === 'solid') part.lens = true;
    parts.push(part);
  } else if (fam === 'tail') {
    // from the skin of the back where the spine ends: the top of the seat's cleft, most of the way up from the hips'
    // joint to the spine's first (a tail goes on from the spine); and the spine's own line there, read off the back
    // over the 6 cm above it
    // outside the body and outside the cloth worn on it: the cloth counts where it is within 5 cm (a hem is no wall
    // for what hangs below it)
    const skin = skinSurface(body), W = body.meshWorld, cloth = [];
    for (const g of inner) for (const p of g?.parts || []) {
      let pos = p.position;
      if (W) { pos = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) { const x = p.position[i], y = p.position[i + 1], z = p.position[i + 2]; pos[i] = W[0] * x + W[4] * y + W[8] * z + W[12]; pos[i + 1] = W[1] * x + W[5] * y + W[9] * z + W[13]; pos[i + 2] = W[2] * x + W[6] * y + W[10] * z + W[14]; } }
      cloth.push(makeSurface(pos, p.index, { cell: 0.02 }));
    }
    const outside = (p) => {
      let d = nearest(skin, p, 0.3)?.d ?? Infinity;
      for (const S of cloth) { const h = nearest(S, p, 0.05); if (h && h.d < d) d = h.d; }
      return d;
    };
    const J = body.joints, y = J.hips && J.spine ? lerp(J.hips[1], J.spine[1], 0.85) : lerp(L.crotchY, L.highHipY, 1.1);
    // (the back's middle is the mesh's seam, where a ray can slip between two triangles and find the front: three
    // rays a few millimetres apart, and the one that stops furthest back)
    const backAt = (h) => { let z = Infinity; for (const x of [-0.003, 0.0015, 0.004]) { const t = rayHit(skin, [x, h, -1], [0, 0, 1], 2); if (t !== Infinity) z = Math.min(z, t - 1); } return z === Infinity ? null : z; };
    const z = backAt(y) ?? (L.hipsZ ?? 0) - 0.07, above = backAt(y + 0.06);
    const spine = above == null ? undefined : Math.atan2(-0.06, Math.max(0.005, above - z));
    // (a puff sits on what is worn there: its root is where straight back from the skin first leaves the cloth)
    let out = z;
    if (st === 'puff' && cloth.length) for (let back = 0; back <= 0.15; back += 0.002) if (outside([0, y, z - back]) < 0) out = z - back - 0.002;
    // with `swing`, a cat's or a fox's bends along one chain of its own bones (./swing.js): the chain is planned
    // from the recipe's values alone, and stands on the line the tail takes on this body
    const hipsJ = body.boneIndexOfHuman.hips, own = body.skinJoints.length;
    const rows = swing > 0 && st !== 'puff' && hipsJ !== undefined && !body.meshWorld ? (({ steps, long, clear }) => tailRows(steps, long, clear))(tailLine(st, v)) : null;
    const made = tailOf(body, v, st, { root: [0, y, out], spine, outside, skinOf: rows ? (k) => tailSkin(rows, k, own, hipsJ, tailLifts(body)) : null });
    parts.push(lathePart(body, made, 'tail'));
    if (rows) tailed = planTail(body, { swing, path: made.path, rows, radius: made.radius, own, lie: tailLine(st, v).lie });
  } else if (laid) {
    // made where it lies: on the skin, or on the cloth under it (so it is not cleared over that afterwards)
    parts.push(lathePart(body, (st === 'tie' ? tieOf : bowOf)(chestFront(body, L, inner, v), v), st));
  }
  if (swept?.sw.under) {
    const { sw, part } = swept, u = sw.under, folds = foldsOf(v.length, swept.flare, swept.arc);
    const frill = hangs.frill, show = hangs.petticoat;
    const strips = {
      // a frill leans out from the hem and is gathered from just under it; the hem's edge is then the frill's
      frill: frill && { depth: frill, folds, kick: 0.3, wave: lerp(0.007, 0.011, v.frill), from: 0, to: 0.3, inset: 0.001, edge: 'hem' },
      // a petticoat hangs straight on, behind the cloth and behind a frill, its folds between the frill's. It knows
      // its distance from its own lower edge, for a lace edge there (./bake.js); trim and stripes never go on it
      petticoat: show && { depth: frill + show, folds, kick: 0.04, wave: 0.004, from: 0.3, to: 1, inset: 0.003, stay: true, turn: -1, edge: 'hem' },
    };
    for (const name of HANG_NAMES) {
      if (!strips[name]) continue;
      const strip = hangStrip(body, v, L, sw, strips[name]);
      const made = lathePart(body, strip, name);
      // its folds, for the paint (./bake.js) and for what is worn over it (./clear.js): how many, the columns of
      // vertices in one, which way they start, and where down it they deepen
      made.folds = strip.folds;
      hung.push({ part: made, strip });
    }
    if (strips.frill) part.edges.hem.fill(1);
    // where the hem is before anything under it moves it
    swept.hem = part.position.slice(u.hemAt * 3, (u.hemAt + u.nA + 1) * 3);
  }
  // the bands on its edges, after the parts there were before them: a collar, then cuffs
  const made = [];
  if (sh && bands) {
    for (const name of BAND_NAMES) {
      const band = bands[name];
      if (!band) continue;
      const past = band.how === 'past' ? sh.past.find((x) => x.band === band) : null;
      const grown = past ? (past.T.length ? growPast(body, sh, past) : null) : turnBand(sh, band);
      if (!grown) continue;
      made.push({ part: shellPart(body, grown, band.name), grown, rides: !past });
      // the garment's edge there is now the band's free edge: the shell's own takes no trim
      shell.edges[band.edge].fill(1);
    }
  }
  // the placement kept in the recipe (./place.js; VRMX-W W48, FITTING.md §5.8): after the garment is cut and grown
  // and before its own clearing, so it is cleared over what is under it as placed, and what is built over it clears
  // it as placed. Its bands, its hood and its own bones go with it; what hangs from its hem is hung after, on the hem
  // where it then is. A tie or a bow placed is cleared over the cloth it lies on, as nothing else laid is
  const placing = placeList(recipe);
  if (placing.length) {
    const chainBones = [swept?.sw.swing, robed?.swing, tailed].flatMap((ch) => ch?.bones || []);
    const placed = [...parts, ...made.map((b) => b.part), ...(hood ? [hood.part] : [])];
    applyPlace(placing, placed, { family: fam, pair: isPlacedPair({ family: fam, style: st, values: recipe.values }), leftSign: (body.joints.leftUpperLeg?.[0] ?? 1) < 0 ? -1 : 1, bones: chainBones, skin: skinSurface(body), body });
    if (hood?.was) hood.was = shell.position.slice();
  }
  // a band round the neck, a limb or the waist is pushed out square to what it goes round, so its edges stay where
  // they were cut: along its own normals a belt's lower edge over a loose shirt went up and down by 28 mm round the waist
  // cloth known only as a mesh (VRMX-W W53, `mesh`) is cleared on its own, after the rest (./clearmesh.js); a belt goes
  // round everything under it at once. A tie, a bow and a band on the neck or a limb take it as any other cloth
  const belted = fam === 'wrap' && st === 'waist', all = inner;
  const overMesh = ['tail', 'neckwear'].includes(fam) || (fam === 'wrap' && !belted) ? [] : inner.filter((g) => g?.mesh);
  if (overMesh.length) inner = belted ? [] : inner.filter((g) => !g?.mesh);
  const ring = isRing(fam, st);
  const squared = all.length && shell && ring ? squareToLimb(body, shell, fam, st) : null;
  // and only by the cloth it is over; a choker is on the neck inside a collar, not out over it
  if (fam === 'neckwear') inner = inner.map((g) => (g?.parts?.some((p) => p.name === 'collar') ? { ...g, parts: g.parts.filter((p) => p.name !== 'collar') } : g));
  // a turned band is not cleared on its own: it lies on the shell, wherever that ends up
  // (a tie, a bow and a tail are made where they lie)
  // footwear built over what is under it keeps its sole where it was: the push out over socks or trousers is not
  // to take the sole through the floor (FITTING.md §5.8 rule 9; measured: a boot over trousers 1.9 mm lower). So
  // does a sock built over a leg garment: the push where it goes round loose trousers at the ankle spread down to its
  // sole (8 to 10 mm on the standard body), and a boot built over it then let it through the sole
  const socksOverLegs = !asBefore && fam === 'socks' && inner.some((g) => g?.family === 'legs');
  const soleWas = (fam === 'footwear' && inner.length) || socksOverLegs ? parts.map((p) => p.position.slice()) : null;
  // in a relation of §5.8 rule 9 cloth past an inner garment's open edge pushes only as near as it is (clear.js edges):
  // footwear over socks or a leg garment, a leg garment over footwear (and the socks under it), a sock over a leg
  // garment (its sole found the trousers' hem 55 mm above and read it as inside it: pushed down up to 29 mm), a leg
  // garment over socks with or without footwear (the sock's top pushed close trousers out up to 40 mm; not in the
  // build of then, which built trousers over socks listed first without it), and no other layer
  const RULE9 = ['footwear', 'socks', 'legs'];
  const legsOverSocks = !asBefore && fam === 'legs' && inner.some((g) => g?.family === 'socks');
  // and a top or an outer garment over a top (VRMX-A D49): over a tank's armholes or a short sleeve's end the cloth was
  // pushed out along the edge's normal, 78 to 93 mm at the shoulder for a jacket over a tank; for the tops under it only,
  // and not in the build of then. Not an apron or a skirt over a top, and not a top with no recipe (it has no family).
  // And a top over a dress (VRMX-A D50), for the dress: a loose shirt over a dress's half sleeve stood out 47.6 mm at
  // the shoulder. Not an outer garment over a dress, which is as it was before D50
  const overDress = !asBefore && fam === 'top' && inner.some((g) => g?.family === 'dress');
  const overTops = !asBefore && (fam === 'top' || fam === 'outer') && inner.some((g) => g?.family === 'top') || overDress;
  const edges = overTops ? inner.map((g) => g?.family === 'top' || (overDress && g?.family === 'dress')) : RULE9.includes(fam) && (fam === 'footwear' || socksOverLegs || legsOverSocks || inner.some((g) => g?.family === 'footwear')) ? inner.map((g) => RULE9.includes(g?.family)) : null;
  // footwear over socks or a leg garment: both take their outward normals from the way they were grown (./clear.js byGrowth)
  const grown = fam === 'footwear' ? inner.map((g) => g?.family === 'socks' || g?.family === 'legs') : null;
  // a top or a jacket that hangs over a skirt is cleared of it on its own (./clear.js clearHung), first
  const hangsOver = !then && (fam === 'top' || (fam === 'outer' && st !== 'robe'));
  const skirts = hangsOver ? inner.flatMap((g) => (['skirt', 'dress'].includes(g?.family) ? g.parts.filter((p) => p.name === 'skirt').map((part) => ({ part, cloth: g.cloth })) : [])) : [];
  const hungOut = skirts.length ? clearHung([...parts, ...made.filter((b) => !b.rides).map((b) => b.part)], skirts, v.thickness, body.skinJoints.length) : null;
  if (hungOut) inner = inner.map((g) => (['skirt', 'dress'].includes(g?.family) ? { ...g, parts: g.parts.filter((p) => p.name !== 'skirt') } : g));
  const cleared = inner.length && (!laid || placing.length) && fam !== 'tail' ? clearInner(body, [...parts, ...made.filter((b) => !b.rides).map((b) => b.part)], inner, v.thickness, skinSurface(body), { under: ring, edges, grown, already: hungOut?.went, inside: fam === 'neckwear' && st === 'choker' ? CHOKER_ROOM : 0 }) : { moved: 0, most: 0 };
  if (overMesh.length) {
    const m = clearMesh(body, [...parts, ...made.filter((b) => !b.rides).map((b) => b.part)], belted ? all : overMesh, v.thickness, { belt: belted, room: robed ? (p) => (p.name === 'skirt' ? ROBE_OFF : 0) : fam === 'apron' ? (p) => (p.name === 'panel' ? APRON_OFF : 0) : null });
    cleared.moved += m.moved; cleared.most = Math.max(cleared.most, m.most);
  }
  if (hungOut) { cleared.moved += hungOut.moved; cleared.most = Math.max(cleared.most, hungOut.most); }
  if (soleWas) {
    let low = Infinity;
    for (const w of soleWas) for (let i = 1; i < w.length; i += 3) low = Math.min(low, w[i]);
    // (and a sock over a leg garment: no point below that lowest. Its push over the leg garment at the ankle spreads down
    // to points just above the kept band, whose way out points down there: carried below the sole, measured 25 mm)
    parts.forEach((p, k) => { const w = soleWas[k], P = p.position; for (let i = 1; i < P.length; i += 3) { if (w[i] < low + 0.02 && P[i] < w[i]) P[i] = w[i]; if (socksOverLegs && P[i] < low) P[i] = low; } });
  }
  // (nothing under it was in its way: its normals are its own again)
  if (squared && !cleared.most) shell.normal.set(squared);
  if (made.length) {
    // the bands stay on the shell when it was pushed out over what is under it: a band past the edge meets the
    // shell's edge again, and a turned band is laid again on the cloth where it now is, as far off it as before
    const first = new Int32Array(sh.V.length).fill(-1), sf = madeFrom.get(shell), S = shell.position;
    for (let i = 0; i < sf.length; i++) if (first[sf[i]] < 0) first[sf[i]] = i;
    // the moved cloth's normal at each of the shell's vertices, from its triangles' winding, as the band was lifted
    // by
    const N = cleared.moved && made.some((b) => b.rides) ? windingNormals(sh.V.length, sh.T, S, first) : null;
    for (const { part, grown, rides } of made) {
      const from = madeFrom.get(part), P = part.position;
      if (!rides) {
        for (let i = 0; i < part.count; i++) {
          const k = grown.shared[from[i]];
          if (k >= 0) for (let c = 0; c < 3; c++) P[i * 3 + c] = S[first[k] * 3 + c];
        }
      } else if (N) {
        const q = [0, 0, 0], n = [0, 0, 0];
        // a collar with lapels was lifted along normals evened out (turnLapels), and is again
        let M = N;
        if (grown.calm) {
          const even = calmed(Array.from({ length: sh.V.length }, (_, k) => { const l = hypot(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]) || 1; return [N[k * 3] / l, N[k * 3 + 1] / l, N[k * 3 + 2] / l]; }), besideOf(sh.V.length, sh.uses));
          M = new Float64Array(sh.V.length * 3);
          for (let k = 0; k < even.length; k++) { M[k * 3] = even[k][0]; M[k * 3 + 1] = even[k][1]; M[k * 3 + 2] = even[k][2]; }
        }
        for (let i = 0; i < part.count; i++) {
          q[0] = q[1] = q[2] = n[0] = n[1] = n[2] = 0;
          for (const [k, share] of grown.follow[from[i]]) for (let c = 0; c < 3; c++) { q[c] += S[first[k] * 3 + c] * share; n[c] += M[k * 3 + c] * share; }
          const l = grown.lift[from[i]] / (hypot(n[0], n[1], n[2]) || 1);
          for (let c = 0; c < 3; c++) P[i * 3 + c] = q[c] + n[c] * l;
        }
        // and its own normals, from where it now lies
        const own = new Int32Array(grown.V.length).fill(-1);
        for (let i = 0; i < from.length; i++) if (own[from[i]] < 0) own[from[i]] = i;
        const BN = windingNormals(grown.V.length, grown.T, P, own);
        for (let i = 0; i < part.count; i++) {
          const k = from[i] * 3, l = hypot(BN[k], BN[k + 1], BN[k + 2]);
          if (l) for (let c = 0; c < 3; c++) part.normal[i * 3 + c] = BN[k + c] / l;
        }
      }
      parts.push(part);
    }
  }
  if (hood) {
    if (hood.was && cleared.moved) {
      // the hood goes where the cloth under it went
      const first = new Int32Array(sh.V.length).fill(-1), sf = madeFrom.get(shell), S = shell.position, W = hood.was, P = hood.part.position;
      for (let i = 0; i < sf.length; i++) if (first[sf[i]] < 0) first[sf[i]] = i;
      for (let i = 0; i < hood.part.count; i++) for (const [k, share] of hood.follow[i]) {
        const a = first[k] * 3;
        for (let c = 0; c < 3; c++) P[i * 3 + c] += (S[a + c] - W[a + c]) * share;
      }
      hood.part.normal.set(smoothNormals(P, hood.part.index));
    }
    parts.push(hood.part);
  }
  if (hung.length) {
    if (all.length) {
      // what hangs from the hem goes where the hem went, then clears what is worn under it on its own account: a
      // petticoat first, then a frill over the petticoat too if that was moved
      const { part, sw, hem } = swept, u = sw.under, S = part.position;
      let lower = null;
      for (const { part: h, strip } of hung) {
        const P = h.position;
        for (let i = 0; i < h.count; i++) {
          const [a, s] = strip.cols[i % strip.row], k = (u.hemAt + a) * 3;
          for (let c = 0; c < 3; c++) P[i * 3 + c] += (S[k + c] - hem[a * 3 + c]) * (1 - s) + (S[k + 3 + c] - hem[a * 3 + 3 + c]) * s;
        }
      }
      const beneath = overMesh.length ? all : inner;
      for (const name of [...HANG_NAMES].reverse()) {
        const h = hung.find((x) => x.part.name === name);
        if (!h) continue;
        const P = h.part.position, kept = P.slice(0, h.strip.fixed * h.strip.row * 3);
        const c = clearInner(body, [h.part], lower ? [...beneath, lower] : beneath, v.thickness, skinSurface(body));
        // its first rows stay with the hem
        P.set(kept);
        h.part.normal.set(smoothNormals(P, h.part.index, h.part.joined));
        cleared.moved += c.moved; cleared.most = Math.max(cleared.most, c.most);
        if (name === 'petticoat' && c.moved) lower = { parts: [h.part], cloth: 0 };
      }
    }
    for (const h of hung) parts.push(h.part);
  }
  // where its painted details go, on the body its rest shape is on (a band takes none)
  const frame = Object.freeze(detailFrame(recipe, L));
  // a band has an edge and nothing else for a detail to stand on: no front and no waist. A collar turned over the
  // cloth lies where a bow is painted, so it keeps the bow's place and the bow is painted across it too
  const bowOn = frame.bowY != null ? Object.freeze({ bowY: frame.bowY }) : BAND_FRAME;
  const bandFrame = new Map(made.map((b) => [b.part, b.part.name === 'cuff' ? CUFF_FRAME : b.rides && b.part.name === 'collar' ? bowOn : BAND_FRAME]));
  // and so has what hangs from a hem
  for (const h of hung) bandFrame.set(h.part, BAND_FRAME);
  if (hood) bandFrame.set(hood.part, BAND_FRAME);
  for (const p of parts) p.frame = bandFrame.get(p) ?? frame;
  // the shell's vertex each of the body's became (-1: none), for the skin that shows through a lace edge
  // (./bake.js coveredWith)
  let skinOf = null;
  if (shell && sh.covered) {
    const first = new Int32Array(sh.V.length).fill(-1), from = madeFrom.get(shell);
    for (let j = 0; j < from.length; j++) if (first[from[j]] < 0) first[from[j]] = j;
    skinOf = new Int32Array(body.count);
    for (let i = 0; i < body.count; i++) skinOf[i] = sh.of[i] < 0 ? -1 : first[sh.of[i]];
  }
  // its own bones, their springs and the colliders they need (./swing.js), or null: the parts' joints past the body
  // skin's are these bones, in order
  const chains = swept?.sw.swing || robed?.swing || tailed || null;
  const rig = chains ? { bones: chains.bones, springs: chains.springs, colliders: chains.colliders } : null;
  // a placed garment no longer hides skin its cloth has left (W48)
  if (placing.length && covered) covered = coveredPlaced(covered, body, parts);
  // where its cloth has seams, for the thread beside them (./stitch.js seamLines)
  if (shell && hasSeams(fam, st, v) && fam !== 'apron') shell.seams = isLegs(fam) ? 'legs' : 'body';
  const skirt = parts.find((p) => p.name === 'skirt');
  if (skirt && !(v.pleats > 0) && hasSeams(fam, st, v)) skirt.seams = 'skirt';
  return { parts, covered, skinOf, landmarks: L, cloth: v.thickness, cleared, rig, family: fam };
}
