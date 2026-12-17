// Body landmarks for outfits, and the conversions between a recipe's fractions, heights on the body and the
// coarse bins a picture reader answers in ("hip", "knee", "short sleeve").
//
// A length from a reader is only ever a bin; the height itself comes from a matte or the person. These functions
// let either be turned into the recipe's value for any body with the landmarks below.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const unlerp = (a, b, y) => (b === a ? 0 : (y - a) / (b - a));

/**
 * Landmarks from a body's joint positions: `joints` maps VRM humanoid bone names to [x, y, z] in metres, in the
 * T-pose (VRM 1.0 axes: +y up, +z forward). Left-side joints are read; widths are taken as distances from x = 0.
 */
export function outfitLandmarks(joints) {
  const J = (n) => joints[n] ?? null;
  const y = (n, d) => (J(n) ? J(n)[1] : d);
  const ax = (n, d) => (J(n) ? Math.abs(J(n)[0]) : d);
  return {
    neckBaseY: y('neck', 1.3),
    neckZ: J('neck') ? J('neck')[2] : -0.03,
    headY: y('head', 1.37),
    shoulderY: y('leftUpperArm', 1.26),
    underbustY: lerp(y('chest', 1.06), y('upperChest', 1.17), 0.45),
    waistY: y('spine', 0.95) + 0.09,
    highHipY: y('hips', 0.89) + 0.03,
    crotchY: y('leftUpperLeg', 0.85) - 0.053,
    kneeY: y('leftLowerLeg', 0.5),
    ankleY: y('leftFoot', 0.086),
    toesZ: J('leftToes') ? J('leftToes')[2] : 0.08,
    shoulderX: ax('leftUpperArm', 0.11),
    elbowX: ax('leftLowerArm', 0.33),
    wristX: ax('leftHand', 0.55),
    hipsZ: J('hips') ? J('hips')[2] : 0,
  };
}

/** Spec's landmarks (the standard base, T-pose), as outfitLandmarks gives them. */
export const SPEC_LANDMARKS = Object.freeze({
  neckBaseY: 1.2984, neckZ: -0.0339, headY: 1.3716, shoulderY: 1.2588, underbustY: 1.1069, waistY: 1.0354,
  highHipY: 0.9234, crotchY: 0.8006, kneeY: 0.5007, ankleY: 0.0859, toesZ: 0.0783, shoulderX: 0.1135,
  elbowX: 0.3334, wristX: 0.5481, hipsZ: 0.0036,
});

/**
 * The two heights a family's `length` runs between ([at 0, at 1], metres), or null where length is not a height
 * (gloves run along the arm; headwear is measured from the head). For socks and footwear it is the top's height.
 * Boots are measured from the ground, not from a landmark.
 */
export function lengthSpan(family, style, L) {
  switch (family) {
    case 'top': return [L.underbustY, L.crotchY + 0.035];
    case 'outer': return style === 'robe' ? [L.crotchY - 0.03, L.ankleY + 0.02] : [L.underbustY, L.crotchY + 0.035];
    case 'dress': case 'skirt': case 'apron': return [L.crotchY - 0.03, L.ankleY + 0.02];
    case 'legs': return [L.crotchY - 0.05, L.ankleY - 0.02];
    case 'socks': return [L.ankleY + 0.05, L.crotchY - 0.07];
    // underwear's or swimwear's top: its band's lower edge, from under the bust to the waist
    case 'inner': return style === 'top' || style === 'bandeau' ? [L.underbustY - 0.012, L.waistY + 0.01] : null;
    case 'footwear': return style === 'boot' ? [0.2, 0.46] : [L.ankleY - 0.005, L.ankleY + 0.05];
    default: return null;
  }
}

/** Whether a family's length names where the top ends (socks, footwear) rather than the hem. */
export const measuresTop = (family) => family === 'socks' || family === 'footwear';

/** The height a recipe's length puts its hem (or top) at, or null where length is not a height. */
export function hemHeight(recipe, L = SPEC_LANDMARKS) {
  const span = lengthSpan(recipe.family, recipe.style, L);
  return span && Number.isFinite(recipe.values?.length) ? lerp(span[0], span[1], recipe.values.length) : null;
}

/** The length value that puts a family's hem (or top) at height `y`, clamped to 0..1; null where it has none. */
export function lengthForHeight(family, style, y, L = SPEC_LANDMARKS) {
  const span = lengthSpan(family, style, L);
  return span ? clamp01(unlerp(span[0], span[1], y)) : null;
}

/** The reader's length bins, top to bottom. */
export const LENGTH_BINS = Object.freeze(['above waist', 'hip', 'above knee', 'knee', 'below knee', 'ankle']);

/** The bin a height falls in. */
export function lengthBin(y, L = SPEC_LANDMARKS) {
  if (y > L.waistY) return 'above waist';
  if (y > L.crotchY - 0.06) return 'hip';
  if (y > L.kneeY + 0.07) return 'above knee';
  if (y >= L.kneeY - 0.07) return 'knee';
  if (y > L.ankleY + 0.10) return 'below knee';
  return 'ankle';
}

/** A height in the middle of a bin, for a length read only as a bin. */
export function binHeight(bin, L = SPEC_LANDMARKS) {
  switch (bin) {
    case 'above waist': return L.waistY + 0.03;
    case 'hip': return (L.waistY + L.crotchY - 0.06) / 2;
    case 'above knee': return (L.crotchY - 0.06 + L.kneeY + 0.07) / 2;
    case 'knee': return L.kneeY;
    case 'below knee': return (L.kneeY - 0.07 + L.ankleY + 0.10) / 2;
    case 'ankle': return L.ankleY + 0.03;
    default: return null;
  }
}

/** Where a sleeve value ends along the arm (distance from x = 0 in the T-pose), or 0 for no sleeve. */
export function sleeveEnd(sleeve, L = SPEC_LANDMARKS) {
  return sleeve > 0.02 ? lerp(L.shoulderX + 0.035, L.wristX - 0.012, sleeve) : 0;
}

/** The sleeve value that ends at distance `x` along the arm. */
export function sleeveForEnd(x, L = SPEC_LANDMARKS) {
  return clamp01(unlerp(L.shoulderX + 0.035, L.wristX - 0.012, x));
}

export const SLEEVE_BINS = Object.freeze(['none', 'short', 'elbow', 'long']);

const sleeveEdges = (L) => [L.shoulderX + 0.06, L.shoulderX + 0.75 * (L.elbowX - L.shoulderX), L.elbowX + 0.6 * (L.wristX - L.elbowX)];

/** The bin a sleeve's end (its farthest point along the arm) falls in. */
export function sleeveBin(x, L = SPEC_LANDMARKS) {
  const [a, b, c] = sleeveEdges(L);
  return x < a ? 'none' : x < b ? 'short' : x < c ? 'elbow' : 'long';
}

/** A sleeve value in the middle of a bin, for a sleeve read only as a bin. */
export function sleeveForBin(bin, L = SPEC_LANDMARKS) {
  const [a, b, c] = sleeveEdges(L);
  switch (bin) {
    case 'none': return 0;
    case 'short': return sleeveForEnd((a + b) / 2, L);
    case 'elbow': return sleeveForEnd((b + c) / 2, L);
    case 'long': return 1;
    default: return null;
  }
}
