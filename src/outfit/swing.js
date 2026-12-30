// A swept skirt's swing: chains of the item's own bones that its loose cloth hangs from, with the springs and the
// colliders that move them (VRMX-W §5.5, VRMC_springBone), on roots that follow the legs (VRMC_node_constraint).
// And a tail's: one chain along its line, on nodes that hang from the hips and follow the back (tailRows, tailSkin,
// planTail, at the end).
// Our own plan (vrmx-studio Docs/plans/CLOTHING-NEXT.md, B5), with the hair designer's two lessons: colliders sit
// inside the skin, and a joint's hit radius is no more than the room it has at rest, so nothing is pushed while the
// body stands still.
//
// A sweep (./build.js sweepSkirt) is a grid of rings and columns. Above the hips' joint the cloth lies on the
// pelvis and keeps the weights it always had. From there down, a chain every `round`th of a turn: its root at the
// hips' joint's height, a joint about every `every` down the cloth, its last one on the hem (the tail, which only
// marks the end). The chains carry a place on the cloth by the joint above it on the two chains either side of it.
//
// What a chain hangs from is what makes a skirt sit. A chain hung from the hips cannot be lifted by a thigh (a
// collider only turns a joint aside): measured, a third of the covered skin came through a seated skirt. The
// lathe's own weights sit well because they blend both legs round the skirt, half a turn from one to the other. So
// a chain's root follows both upper legs by that same blend: two nodes between the hips and the root, the first at
// the left leg's joint turning with the left leg by (1 + cos)/2 of its turn, the second on it at the right leg's
// joint turning with the right leg by (1 − cos)/2 (VRM's rotation constraint, which a viewer runs before the
// springs). The cloth's weights are then the lathe's with the legs' share given to the chains (swingSkin): the
// hips keep theirs, and two chain bones make three a vertex.
//
// A chain does not bend at the knee by itself, and a skirt that passes the knee must (seated, it stood straight
// out). So there a chain has two lengths. Under the end of the upper one hang `kneeSteps` pairs of nodes, each
// pair on the last, that take `kneeTurn` of the knees' turn between them (the lathe gives the lower legs half the
// legs' weight); a carrier bone on each pair but the last carries the cloth of its step, so the fold is spread
// over `kneeSpan`; the lower length is rooted on the last pair. Hung from the upper length's end, what is under
// the knee takes the swing of what is above it (rooted beside it, the cloth tore at the knee's ring).
//
// A joint whose rings lie close to the legs is made stiff, so that cloth does not lag behind the body (freedom,
// ringShares); one whose rings are free takes the springs' own values, by the recipe's `swing`.
//
// Plain arrays, no three.js.

import { hypot, invert, multiply, rotationOf, transformPoint } from '../math.js';
import { BODY_REGIONS } from './body.js';

export const SWING = Object.freeze({
  /** Chains all the way round a skirt (a part sweep takes its share, and one on each of its edges). */
  round: 12,
  /** A joint about this far apart down a chain, metres. */
  every: 0.12,
  /** With less cloth than this below the chains' roots, a sweep has none. */
  least: 0.06,
  /**
   * A joint's hit radius: the room it has from the colliders at rest less `hitMargin`, so a leg that moves toward
   * it pushes it at once and nothing is pushed while the body stands still; at most `hit`, which is about half the
   * way from one chain to the next on a full skirt, so a knee does not pass between two of them; never under `hitLeast`.
   * It is `slack` of the way from the skin to the cloth short of that room.
   */
  hit: 0.05, hitLeast: 0.002, hitMargin: 0.001, slack: 0.5,
  /**
   * How free a place on the cloth is: its distance from the nearest skin less `close`, over how far a leg may travel
   * toward it: `travel0`, and `travel` of its depth below the hips' joint (a thigh swung about 37°), in full forward
   * and back and `side` of it sideways. A ring's share may rise down the cloth no faster than a shear of `shear`.
   */
  close: 0.004, travel0: 0.03, travel: 0.6, side: 1 / 3, shear: 0.3,
  /**
   * The springs' values at their softest, on cloth that stands free of the legs with `swing` at 1. Set by what a full
   * skirt does in the fastest moves a game makes (measured, vrmx-studio Docs/plans/CLOTHING-NEXT.md, B5). In an
   * about-face at the engine's turn rate (10 rad/s) a long full skirt's hem trails half a metre and rises 16 % of the
   * skirt's length, and the skirt preset's trails 13 cm and rises 4 %; when the legs come down from a seat in 0.3 s
   * the hem is back within 5 cm of its place 0.07 s after them. Softer, the cloth is left in the air: at 1.5 and 0.45
   * the same about-face raised that hem 43 %, and standing up left it at the waist, a quarter of a second behind the
   * legs. No gravity: a spring's gravity bends a chain that does not hang straight down, and a flared skirt's do not
   * (measured: 17 mm of drift on a body standing still), so nothing but a chain's stiffness brings its cloth down.
   */
  stiffness: 6.9282, dragForce: 0.675, gravityPower: 0,
  /**
   * And at their stiffest, on cloth that lies on the legs or with `swing` near 0: it stays with the body (the hem
   * trails 4 cm after that turn). Cloth close to a leg must be stiff: at the soft values a straight skirt caught on
   * the legs after a turn and did not come back. Stiffness goes from the one to the other by equal ratios, which
   * is what makes the trailing rise evenly (on the skirt preset after a quarter turn in a quarter second, at 32, 16,
   * 8, 4 and 2: 4, 8, 13, 20 and 26 cm; the soft end above is where the half-way value of that run lies).
   */
  stiffStiffness: 32, stiffDrag: 0.9,
  /** A leg collider is this share of the skin's distance from the bone, at the tenth of the skin nearest it. */
  inside: 0.92,
  /** The lower legs get colliders when the hem hangs lower than this above the knee. */
  calf: 0.15,
  /**
   * Past the knee: `kneeSteps` steps of carrier bones, spread over `kneeSpan` from the knee's height down, take
   * `kneeTurn` of the knees' turn between them.
   */
  kneeSteps: 3, kneeSpan: 0.1, kneeTurn: 0.5,
  /**
   * A robe's back (2026-12-28). Its middle hangs between the two legs, and a shin is narrow: a calf that swung up behind
   * pushed the two chains beside it apart and came out between them. So on a robe that passes the knee every chain
   * behind the body by more than `behind` (1 is straight behind) meets the lower legs as wide capsules of its own,
   * of the radius `wide`, metres, that end `past` metres beyond the calf on its side: they push it straight away from
   * the body. (`past`: trousers stand 1 to 3 cm off the calf.) What hangs to a leg's side goes `side` times as much with
   * that leg. Of the knees' turn a chain straight in front takes `front` and one straight behind `back`: so when the
   * body sits on the floor the fronts lie down over the knees instead of standing up beside the face, and the back lies
   * flat; with the whole turn it hung down through the floor. Skirts, dresses and aprons are as they were.
   */
  robe: Object.freeze({ behind: 0.3, wide: 0.3, past: 0.035, side: 1.7, front: 1, back: 0.4 }),
  /** A tail's one chain: a joint about this far apart along its line, metres, and never fewer than two lengths. */
  tailEvery: 0.1,
});

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// the distance from p to the segment a–b
function toSegment(p, a, b) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const t = l2 > 0 ? clamp01((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2) : 0;
  const dx = ap[0] - ab[0] * t, dy = ap[1] - ab[1] * t, dz = ap[2] - ab[2] * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * The colliders a skirt's chains need: capsules inside the skin of each leg, the upper leg in two (it narrows to the
 * knee) and, when the hem comes down near the knee or below it, the lower leg. → [{ bone, a, b, r }] in the body's space, a and b the
 * capsule's two ends
 */
export function legColliders(body, hemY) {
  const J = body.joints, R = BODY_REGIONS.length, LEG = BODY_REGIONS.indexOf('leg');
  const out = [];
  for (const side of ['left', 'right']) {
    const hip = J[`${side}UpperLeg`], knee = J[`${side}LowerLeg`], ankle = J[`${side}Foot`];
    if (!hip || !knee) continue;
    const spans = [[`${side}UpperLeg`, hip, knee, 0.08, 0.5], [`${side}UpperLeg`, hip, knee, 0.5, 0.96]];
    // (a calf swung up behind reaches a hem that hangs a little above the knee)
    if (ankle && hemY < knee[1] + SWING.calf) spans.push([`${side}LowerLeg`, knee, ankle, 0.04, 0.85]);
    for (const [bone, p, q, t0, t1] of spans) {
      const a = [lerp(p[0], q[0], t0), lerp(p[1], q[1], t0), lerp(p[2], q[2], t0)], b = [lerp(p[0], q[0], t1), lerp(p[1], q[1], t1), lerp(p[2], q[2], t1)];
      const d = [];
      const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]), sx = Math.sign(p[0]) || (side === 'left' ? 1 : -1);
      for (let i = 0; i < body.count; i++) {
        const y = body.pos[i * 3 + 1];
        if (y < lo || y > hi || body.regionW[i * R + LEG] < 0.5 || Math.sign(body.pos[i * 3]) !== sx) continue;
        d.push(toSegment([body.pos[i * 3], y, body.pos[i * 3 + 2]], a, b));
      }
      if (d.length < 8) continue;
      d.sort((x, y) => x - y);
      const r = d[Math.floor(d.length * 0.1)] * SWING.inside;
      // (the capsule's ends are spheres: drawn in by its radius, so it does not reach past the span)
      const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2), k = Math.min(0.45, r / (len || 1));
      out.push({ bone, a: [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)], b: [lerp(b[0], a[0], k), lerp(b[1], a[1], k), lerp(b[2], a[2], k)], r: +r.toFixed(5) });
    }
  }
  return out;
}

/**
 * The lower legs as a chain meets them that hangs from the body the way `way` points ([sideways, forward], a unit
 * vector): each a capsule of the radius `wide` that ends `past` beyond the calf that way. Only the calf the hem covers
 * counts, and 2 cm more: farther out than the cloth hangs, a capsule would push it while the body stands still.
 * legs: legColliders's. → [{ bone, a, b, r }]
 */
export function calvesTo(body, legs, way, hemY, { wide, past } = SWING.robe) {
  const R = BODY_REGIONS.length, LEG = BODY_REGIONS.indexOf('leg'), out = [];
  for (const { bone, a, b } of legs) {
    if (!bone.endsWith('LowerLeg')) continue;
    const sx = Math.sign(a[0]) || 1, low = Math.max(b[1], hemY - 0.02);
    let far = -Infinity;
    for (let i = 0; i < body.count; i++) {
      const x = body.pos[i * 3], y = body.pos[i * 3 + 1];
      if (y > a[1] || y < low || body.regionW[i * R + LEG] < 0.5 || Math.sign(x) !== sx) continue;
      const t = (a[1] - y) / (a[1] - b[1]);
      far = Math.max(far, (x - lerp(a[0], b[0], t)) * way[0] + (body.pos[i * 3 + 2] - lerp(a[2], b[2], t)) * way[1]);
    }
    if (far === -Infinity) continue;
    const by = far + past - wide, to = (p) => [p[0] + by * way[0], p[1], p[2] + by * way[1]].map((v) => +v.toFixed(7));
    out.push({ bone, a: to(a), b: to(b), r: wide });
  }
  return out;
}

/** The room a point has from every collider: its distance to the nearest one's surface (negative inside one). */
export function roomAt(p, colliders) {
  let room = Infinity;
  for (const c of colliders) room = Math.min(room, toSegment(p, c.a, c.b) - c.r);
  return room;
}

/**
 * How free a place on the cloth is, 0–1. standoff: its distance from the nearest skin; depth: how far it is below
 * the hips' joint (above it, less than 0); nx, nz: the way from that skin to it (a unit vector's sideways and
 * forward parts).
 */
export function freedom(standoff, depth, nx = 0, nz = 1) {
  const way = Math.max(Math.abs(nz), Math.abs(nx) * SWING.side, 0.05);
  return clamp01((standoff - SWING.close) / ((SWING.travel0 + SWING.travel * Math.max(0, depth)) * way));
}

/**
 * The chains' share of each ring of a sweep, for a `swing` of 0–1. free: each ring's freedom (the least of its
 * places); depths: each ring's depth below the hips' joint. A ring's share is no more than its neighbour's and what
 * a shear of SWING.shear allows over the height between them, where a leg travels as far as it does there.
 */
export function ringShares(free, depths, swing) {
  const out = Array.from(free, clamp01);
  const rise = (k, q) => out[q] + (SWING.shear * Math.abs(depths[k] - depths[q])) / (SWING.travel0 + SWING.travel * Math.max(0, depths[k], depths[q]));
  for (let k = 1; k < out.length; k++) out[k] = Math.min(out[k], rise(k, k - 1));
  for (let k = out.length - 2; k >= 0; k--) out[k] = Math.min(out[k], rise(k, k + 1));
  return out.map((x) => x * clamp01(swing));
}

/**
 * The weights of a place on a sweep with chains. lathe: its weights without them (the hips and the legs); chain: the
 * chains' own weights there (planSwing's skin; the hips above the roots); hips: the hips' joint. The hips keep
 * their weight and the chains take the legs'; above the roots the lathe's stand. → [[joint, weight]]
 */
export function swingSkin(lathe, chain, hips) {
  if (chain.length === 1 && chain[0][0] === hips) return lathe;
  const m = new Map();
  let legs = 0;
  for (const [j, w] of lathe) { if (j === hips) m.set(j, w); else legs += w; }
  for (const [j, w] of chain) m.set(j, (m.get(j) || 0) + w * legs);
  return [...m].filter((x) => x[1] > 1e-6);
}

/** The spring values of a joint whose rings are this free of the legs and this much let swing (0–1: ringShares). */
export function swingValues(share = 1) {
  const t = clamp01(share);
  return { stiffness: +(SWING.stiffStiffness * (SWING.stiffness / SWING.stiffStiffness) ** t).toFixed(4), dragForce: +lerp(SWING.stiffDrag, SWING.dragForce, t).toFixed(4), gravityPower: SWING.gravityPower, gravityDir: [0, -1, 0] };
}

/**
 * The chains of a sweep.
 *   ys:    its rings' heights, top to hem
 *   from, to: the turn it covers (0–1 is all the way round)
 *   at:    (ring, turn) → the cloth's place there [x, y, z]
 *   side:  (ring, turn) → which leg's side the cloth is on there, 1 the left to −1 the right (the lathe's own)
 *   own:   the index its first own bone takes among a part's joints (the body skin's joints come before it)
 *   name:  what its bones are named after
 *   standoff: (ring, turn) → the cloth's distance from the nearest skin there
 *   share: each ring's share (ringShares), for its joints' spring values
 *   robe:  whether it is a robe's, whose back goes with the calves (SWING.robe)
 *   plan:  { ys, hipY, kneeY }: the rings' heights, the hips' joint's and the knees' on the body the garment is cut
 *          on. The chains (how many joints, on which rings, with or without a knee) and the weights are decided
 *          there, so they are the same on every body it is built on; the bones' places, the colliders and the hit
 *          radii are this body's
 * → null when it has none (too short below the hips' joint, or a body without both legs), else {
 *   bones: [{ name, parent (a humanoid bone's name, or the index of another of these), at, follow }]: `follow`
 *     ({ bone, weight }) on a node that turns with a humanoid bone by that share of its turn, and stands as it
 *     stands, at its joint,
 *   springs: [{ name, joints: [bone indices, root to tail], hitRadius, stiffness, dragForce: [one a joint but the
 *     tail], gravityPower, gravityDir, meets (a robe's that passes the knee: which of the colliders its joints meet;
 *     left out: all of them) }],
 *   colliders: legColliders's, and after them a robe's calvesTo's,
 *   skin(ring, turn): the weights the chains give the cloth there, [[joint, weight]]
 * }
 */
export function planSwing(body, { swing, ys, from = 0, to = 1, at, side = null, standoff = null, share = null, own, name = 'skirt', robe = false, plan = null }) {
  const hips = body.boneIndexOfHuman.hips, J = body.joints;
  const py = plan?.ys || ys, hipY = plan?.hipY ?? J.leftUpperLeg?.[1];
  if (!(swing > 0) || hips === undefined || hipY === undefined || !J.leftUpperLeg || !J.rightUpperLeg || body.meshWorld) return null;
  const nR = ys.length, hemY = ys[nR - 1];
  // the roots: the ring nearest the hips' joint, never the sweep's top ring
  let k0 = 1;
  for (let k = 1; k < nR; k++) if (Math.abs(py[k] - hipY) < Math.abs(py[k0] - hipY)) k0 = k;
  if (py[k0] - py[nR - 1] < SWING.least) return null;
  // the knee: the rings its steps start on, when the cloth passes it with enough above and below for a length each
  const kneeY = plan ? plan.kneeY : J.leftLowerLeg?.[1];
  const kK = [];
  if (kneeY !== undefined && J.leftLowerLeg && J.rightLowerLeg) {
    for (let l = 0; l < SWING.kneeSteps; l++) {
      const want = kneeY - (SWING.kneeSteps > 1 ? (SWING.kneeSpan * l) / (SWING.kneeSteps - 1) : 0);
      let k = k0 + 1;
      for (let q = k0 + 1; q < nR - 1; q++) if (Math.abs(py[q] - want) < Math.abs(py[k] - want)) k = q;
      if (kK.length && k <= kK[kK.length - 1]) k = kK[kK.length - 1] + 1;
      kK.push(k);
    }
    if (!(kK[kK.length - 1] < nR - 1 && py[k0] - py[kK[0]] >= SWING.least && py[kK[kK.length - 1]] - py[nR - 1] >= SWING.least)) kK.length = 0;
  }
  const lengths = (kK.length ? [[k0, kK[0]], [kK[kK.length - 1], nR - 1]] : [[k0, nR - 1]]).map(([a, b]) => {
    const n = Math.max(1, Math.round((py[a] - py[b]) / SWING.every));
    const rows = Array.from({ length: n + 1 }, (_, s) => Math.round(lerp(a, b, s / n)));
    // a joint's spring values: by the share of the rings it carries (from its own row to the next joint's)
    const carried = Array.from({ length: n }, (_, s) => { let t = 0; for (let k = rows[s]; k <= rows[s + 1]; k++) t += share ? share[k] : 1; return t / (rows[s + 1] - rows[s] + 1); });
    return { n, rows, values: carried.map((t) => swingValues(t)) };
  });
  const whole = to - from >= 1 - 1e-9;
  const nC = whole ? SWING.round : Math.max(2, Math.round(SWING.round * (to - from)) + 1);
  const turnOf = (c) => (whole ? c / nC : lerp(from, to, c / (nC - 1)));
  const legs = legColliders(body, hemY), colliders = legs.slice(), calves = robe && kK.length > 0;
  const middle = (J.leftUpperLeg[2] + J.rightUpperLeg[2]) / 2;
  const bones = [], springs = [];
  // a bone's place on the cloth, to a tenth of a micron: the sweep gives it through a cosine and a sine, whose last
  // digit is not the same in every engine, and an item is the same bytes wherever it is made
  const placed = (k, f) => at(k, f).map((v) => +v.toFixed(7));
  // where a chain's bones that carry cloth are among its own: [the upper length's joints, the knee's carriers, the
  // lower length's joints], the same for every chain
  let per = 0, slots = null;
  for (let c = 0; c < nC; c++) {
    const first = bones.length, f = turnOf(c), slot = [];
    const sd = Math.max(-1, Math.min(1, side ? side(k0, f) : Math.cos(f * 2 * Math.PI)));
    // which way it hangs from the middle of the hips' joints, and which of the colliders it meets
    let way = [0, 1], meets = null;
    if (calves) {
      const [x, , z] = placed(k0, f), r = hypot(x, z - middle) || 1;
      way = [x / r, (z - middle) / r];
      meets = legs.map((_, q) => q);
      if (way[1] < -SWING.robe.behind) meets = [...meets.filter((q) => !legs[q].bone.endsWith('LowerLeg')), ...calvesTo(body, legs, way, hemY).map((d) => colliders.push(d) - 1)];
    }
    const met = meets ? meets.map((q) => colliders[q]) : colliders, turn = calves ? lerp(SWING.kneeTurn, way[1] > 0 ? SWING.robe.front : SWING.robe.back, Math.abs(way[1])) : SWING.kneeTurn;
    const to = calves ? Math.max(-1, Math.min(1, sd * SWING.robe.side)) : sd;
    const wL = +((1 + to) / 2).toFixed(6), wR = +(1 - wL).toFixed(6);
    const add = (b) => bones.push(b) - 1;
    // its root's two nodes: with the left leg, and on that with the right
    let top = add({ name: `${name}_swing_${c}_a`, parent: 'hips', at: [...J.leftUpperLeg], follow: { bone: 'leftUpperLeg', weight: wL } });
    top = add({ name: `${name}_swing_${c}_b`, parent: top, at: [...J.rightUpperLeg], follow: { bone: 'rightUpperLeg', weight: wR } });
    lengths.forEach(({ n, rows, values }, g) => {
      if (g) {
        // the knee, under the upper length's end: a pair of nodes a step, a carrier on each but the last
        const part = turn / kK.length;
        for (let l = 0; l < kK.length; l++) {
          top = add({ name: `${name}_swing_${c}_c${l}`, parent: top, at: [...J.leftLowerLeg], follow: { bone: 'leftLowerLeg', weight: +(part * wL).toFixed(6) } });
          top = add({ name: `${name}_swing_${c}_d${l}`, parent: top, at: [...J.rightLowerLeg], follow: { bone: 'rightLowerLeg', weight: +(part * wR).toFixed(6) } });
          if (l < kK.length - 1) slot.push(add({ name: `${name}_swing_${c}_n${l}`, parent: top, at: placed(kK[l], f) }) - first);
        }
      }
      const joints = [];
      for (let s = 0; s <= n; s++) { top = add({ name: `${name}_swing_${c}_${g ? 'k' : ''}${s}`, parent: top, at: placed(rows[s], f) }); joints.push(top); if (s < n) slot.push(top - first); }
      const hitRadius = [];
      for (let s = 0; s < n; s++) {
        // (a joint's sphere is at the next joint's place) the skin's own reach past the collider there, and half the
        // way from the skin to the cloth: a leg pushes the chain before it touches the cloth, not as soon as it moves
        const room = roomAt(bones[joints[s + 1]].at, met), off = standoff ? standoff(rows[s + 1], f) : 0;
        hitRadius.push(+Math.max(SWING.hitLeast, Math.min(SWING.hit, room - Math.max(SWING.hitMargin, off * SWING.slack))).toFixed(5));
      }
      springs.push({ name: `${name}_swing_${c}${g ? '_k' : ''}`, joints, hitRadius, stiffness: values.map((v) => v.stiffness), dragForce: values.map((v) => v.dragForce), gravityPower: SWING.gravityPower, gravityDir: [0, -1, 0], ...(meets ? { meets } : {}) });
    });
    per = bones.length - first; slots = slot;
  }
  // which of a chain's cloth-carrying bones carries a ring: −1 the hips (above the roots), else the joint at or above
  // it on its length, or its knee step's carrier
  const upper = lengths[0], lower = lengths[1], carry = Math.max(0, kK.length - 1);
  const one = ({ n, rows }, k) => { let s = 0; while (s < n - 1 && rows[s + 1] <= k) s++; return s; };
  const level = (k) => {
    if (k < upper.rows[0]) return -1;
    if (!lower || k < kK[0]) return one(upper, k);
    for (let l = 0; l < carry; l++) if (k < kK[l + 1]) return upper.n + l;
    return upper.n + carry + one(lower, k);
  };
  const skin = (k, f) => {
    const s = level(k);
    if (s < 0) return [[hips, 1]];
    const u = whole ? ((f % 1) + 1) % 1 * nC : clamp01((f - from) / (to - from)) * (nC - 1);
    const c0 = whole ? Math.floor(u) % nC : Math.min(Math.floor(u), nC - 2), c1 = whole ? (c0 + 1) % nC : c0 + 1;
    const t = whole ? u - Math.floor(u) : u - c0;
    return [[own + c0 * per + slots[s], 1 - t], [own + c1 * per + slots[s], t]].filter((x) => x[1] > 1e-6);
  };
  return { bones, springs, colliders, skin, chains: nC, joints: upper.n, knee: kK.length };
}

/**
 * The joints of a tail's chain, from its line alone (./pins.js tailLine): the steps of the line they stand on, root
 * to tip. The root is the first step that is clear of the body (`clear`), not the line's first point inside the
 * back: a root there turned the rings that stand on the skin into it when the first joint swung. Joints follow
 * about every SWING.tailEvery of the line past the root; the last is the tip, which only marks the end.
 */
export function tailRows(steps, long, clear = 0) {
  const free = steps - clear, m = Math.max(2, Math.round((long * free) / steps / SWING.tailEvery));
  return Array.from({ length: m + 1 }, (_, s) => clear + Math.round((s * free) / m));
}

// A tail lifts as its wearer's back bends forward, so it does not go through the floor she sits on, where her hips tip
// it down: before its chain it bends on three steps of its line, on nodes that turn with these bones of the back. In all
// it turns by so many times the back's bend: one that hangs down a lot (`hung` at 60° down), one that stands straight
// back less (`level`), so that either then lies a little above level; never more than `hung` nor less than `least`.
const LIFT = { bones: ['spine', 'upperChest'], hung: 2.4, level: 1.3, least: 0.9 };
const liftTurn = (lie) => +(Math.max(LIFT.least, Math.min(LIFT.hung, LIFT.level - (lie / 60) * (LIFT.hung - LIFT.level))) / 3).toFixed(4);
const liftSteps = (rows) => [1, Math.round(rows[0] / 2), rows[0] - 1];
/** How many nodes of its own a tail has on each step it lifts on, on this body (tailSkin's `lifts`). */
export const tailLifts = (body) => LIFT.bones.filter((b) => body.boneIndexOfHuman[b] !== undefined).length;

/**
 * The weights a tail's chain gives ring k of its line. rows: tailRows's; own: the index its first bone takes among
 * the part's joints; hips: the hips' joint. A ring is carried by the bone of the length it lies on, and shares with
 * the neighbour toward the nearer joint, half and half at the joint itself, so the tube bends over a length and not
 * on a line; the first half length shares with what holds its root. A ring before the root hangs from the nodes the
 * tail lifts on (`lifts` of them a step, tailLifts), and before the first of those from the hips; with none, from the
 * hips alone. → [[joint, weight]]
 */
export function tailSkin(rows, k, own, hips, lifts = 0) {
  // the nodes it lifts on come first among its own bones, `lifts` on each step (planTail); half and half on a step itself
  const steps = lifts ? liftSteps(rows) : [], on = steps.map((_, l) => own + (l + 1) * lifts - 1), root = on.length ? on[on.length - 1] : hips, chain = own + steps.length * lifts;
  if (k < rows[0]) {
    if (!on.length || k < steps[0]) return [[hips, 1]];
    let l = 0;
    while (l < steps.length - 1 && steps[l + 1] <= k) l++;
    return k === steps[l] ? [[on[l], 0.5], [l ? on[l - 1] : hips, 0.5]] : [[on[l], 1]];
  }
  const m = rows.length - 1;
  let s = 0;
  while (s < m - 1 && rows[s + 1] <= k) s++;
  const u = clamp01((k - rows[s]) / (rows[s + 1] - rows[s]));
  const before = Math.max(0, 0.5 - u), after = s < m - 1 ? Math.max(0, u - 0.5) : 0;
  return [[chain + s, 1 - before - after], [s ? chain + s - 1 : root, before], [chain + s + 1, after]].filter((x) => x[1] > 1e-6);
}

/**
 * A tail's chain: one, along its line from where it is clear of the body, on the nodes it lifts on (LIFT), which hang
 * from the hips.
 *   path:   the tail's line on this body, ring by ring (./pins.js tailOf)
 *   rows:   tailRows's (decided from the recipe alone)
 *   radius: (s) → how thick the tail is at s from 0 to 1 along its line
 *   lie:    which way it stands, degrees up from straight back (./pins.js tailLine)
 *   own, name: as planSwing's
 * Its springs take the values of `swing` all along (swingValues: a tail stands free of the legs or it does not, by
 * how it was drawn, and one value says how soft it is). A joint's hit radius is the tail's own over the far half of
 * its length, where its sphere is, and no more than the room that place has from the colliders at rest, so nothing
 * is pushed while the body stands still. The colliders are the legs' (legColliders): a capsule up the pelvis and one
 * up the lower back were tried with them and changed nothing that was read, so they are not made.
 * → null with no swing, no hips, or a body mesh that is not in bind space; else { bones, springs, colliders } as
 *   planSwing's
 */
export function planTail(body, { swing, path, rows, radius, own, lie = 0, name = 'tail' }) {
  if (!(swing > 0) || body.boneIndexOfHuman.hips === undefined || body.meshWorld) return null;
  const m = rows.length - 1, n = path.length - 1;
  let low = Infinity;
  for (const p of path) low = Math.min(low, p[1]);
  const colliders = legColliders(body, low);
  // (a bone's place to a tenth of a micron, as planSwing's: the line comes through cosines and sines)
  const bones = [], placed = (r) => path[r].map((v) => +v.toFixed(7)), back = LIFT.bones.filter((b) => body.boneIndexOfHuman[b] !== undefined);
  let top = 'hips';
  liftSteps(rows).forEach((r, l) => back.forEach((bone, b) => { top = bones.push({ name: `${name}_lift_${l}_${b}`, parent: top, at: placed(r), follow: { bone, weight: liftTurn(lie) } }) - 1; }));
  const first = bones.length;
  rows.forEach((r, s) => bones.push({ name: `${name}_swing_${s}`, parent: s ? first + s - 1 : top, at: placed(r) }));
  const values = swingValues(swing), hitRadius = [];
  for (let s = 0; s < m; s++) {
    let wide = 0;
    for (let k = Math.ceil((rows[s] + rows[s + 1]) / 2); k <= rows[s + 1]; k++) wide = Math.max(wide, radius(k / n));
    hitRadius.push(+Math.max(SWING.hitLeast, Math.min(wide, roomAt(bones[first + s + 1].at, colliders) - SWING.hitMargin)).toFixed(5));
  }
  const springs = [{ name: `${name}_swing`, joints: rows.map((_, s) => first + s), hitRadius, stiffness: Array(m).fill(values.stiffness), dragForce: Array(m).fill(values.dragForce), gravityPower: SWING.gravityPower, gravityDir: [0, -1, 0] }];
  return { bones, springs, colliders, own };
}

/**
 * A rig as it stands at rest, for whoever writes it or draws it: ./item.js writes these nodes, colliders and joints
 * into the item's model, and a stage that draws a garment before it is an item makes the same bones from them.
 * rig: makeGarment's; worldOf(bone) → the world matrix (16 numbers) of a humanoid bone at rest.
 *
 * A bone stands as its parent stands, at its own place; one that follows a bone stands as that bone stands (so its
 * rotation constraint, which turns it from its own rest by the turn of its source from its rest, turns it about the
 * same axes). A collider is given in its bone's own frame.
 * → { bones: [{ name, parent ('hips' … | index), world, translation, rotation (or null: none), follow ({ bone, weight } or null) }],
 *     colliders: [{ bone, offset, tail, radius }],
 *     springs: [{ name, colliders (whether its joints meet the colliders), meets (which of them, where not all), joints: [{ bone (index), hitRadius, stiffness, gravityPower, gravityDir, dragForce }] }] }
 */
export function rigRest(rig, worldOf) {
  const world = [];
  const bones = rig.bones.map((b) => {
    const PW = typeof b.parent === 'string' ? worldOf(b.parent) : world[b.parent];
    const SW = b.follow ? worldOf(b.follow.bone) : null;
    const W = (SW || PW).slice(); W[12] = b.at[0]; W[13] = b.at[1]; W[14] = b.at[2];
    const inv = invert(PW);
    let rotation = null;
    if (SW) { const q = rotationOf(multiply(inv, W)); if (Math.abs(q[3]) < 1 - 1e-12) rotation = q; }
    world.push(W);
    return { name: b.name, parent: b.parent, world: W, translation: transformPoint(inv, b.at), rotation, follow: b.follow ? { bone: b.follow.bone, weight: b.follow.weight } : null };
  });
  const colliders = rig.colliders.map((c) => { const inv = invert(worldOf(c.bone)); return { bone: c.bone, offset: transformPoint(inv, c.a), tail: transformPoint(inv, c.b), radius: c.r }; });
  const springs = rig.springs.map((sp) => ({
    name: sp.name, colliders: rig.colliders.length > 0, ...(sp.meets ? { meets: [...sp.meets] } : {}),
    // (the tail's values are never read: it takes the last joint's)
    joints: sp.joints.map((b, k) => { const q = Math.min(k, sp.hitRadius.length - 1); return { bone: b, hitRadius: sp.hitRadius[q], stiffness: sp.stiffness[q], gravityPower: sp.gravityPower, gravityDir: [...sp.gravityDir], dragForce: sp.dragForce[q] }; }),
  }));
  return { bones, colliders, springs };
}
