// Cloth between the legs (FITTING.md §5.6; VRMX-W W55). A skirt, a dress or a long coat hangs across the gap between
// the legs. Where each point takes the weights of the skin nearest to it, one point follows the left leg and its
// neighbour the right one, and the cloth between them is torn open with every step. Here the weights run on through
// the cloth instead: held where the cloth lies on her, and passed from neighbour to neighbour where it hangs free, as
// heat would spread. Two uses:
//
//   clothWeights  a garment's own weights, from the skin under it: for who makes items (Garment Studio's export)
//   mendTorn      weights that were given point by point (./weights.js), mended where they tear between the legs and
//                 left as they are everywhere else: for the character's model
//   followBeneath weights of a garment that lies over such cloth, which has to move as that cloth does
//
// DOM-free, deterministic: only + - * / and fixed orders.

import { nearest, weldGroups, groupNeighbours } from './geom.js';

/** An edge is torn when its ends follow opposite legs by this much: 2 is one leg's whole weight against the other's. */
export const TORN = 0.8;
/**
 * How far from the skin cloth still holds to it, in metres: at this distance a sixteenth of what it does on it. Shorter
 * stretches the cloth less and lets a leg out through it in the middle of a step; longer does the opposite. Measured on
 * four garments with a skirt, walking and running, on three figures: at 3.5 cm up to 23 % of the leg that a straight
 * skirt covers came out in a walk, at 6 cm 5 %, at 7 cm 2 %.
 */
export const REACH = 0.07;
/** How firmly cloth on the skin keeps to it, against one neighbour a centimetre away. */
export const KEEP = 4;
const FREE = 1e-3; // cloth that hangs free still leans to its own weights by this much, so that nothing is undecided
const ROUNDS = 90, OVER = 1.75; // passes over the cloth, and how far each goes past the plain mean (successive over-relaxation)

/** What holds a point at distance d from the skin, where the cloth's edges are h long. */
export function holdAt(d, h, { keep = KEEP, reach = REACH } = {}) {
  const x = 1 + (d / reach) * (d / reach), y = x * x;
  return (keep * (h / 0.01) * (h / 0.01)) / (y * y) + FREE;
}

/** The skin nearest each point, however far: calls visit(i, distance, hit) with geom.js nearest's hit, reused. */
function eachNearest(skin, pos, visit) {
  const p = [0, 0, 0], hit = { d: 0, q: [0, 0, 0], n: [0, 0, 0], tri: 0, bary: [0, 0, 0] };
  for (let i = 0; i < pos.length / 3; i++) {
    p[0] = pos[i * 3]; p[1] = pos[i * 3 + 1]; p[2] = pos[i * 3 + 2];
    let h = null;
    for (const r of [0.01, 0.03, 0.08, 0.2, 0.6, 3]) if ((h = nearest(skin, p, r, hit))) break;
    visit(i, h ? Math.abs(h.d) : Infinity, h);
  }
}

/** The mean length of the cloth's edges. */
function edgeLength(pos, tris) {
  let sum = 0, n = 0;
  for (let t = 0; t + 2 < tris.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = tris[t + k] * 3, b = tris[t + ((k + 1) % 3)] * 3, x = pos[a] - pos[b], y = pos[a + 1] - pos[b + 1], z = pos[a + 2] - pos[b + 2];
    sum += Math.sqrt(x * x + y * y + z * z); n++;
  }
  return n ? sum / n : 0.01;
}

/** Spreads W (count × width values, held to W0 by `hold`) over the cloth. Changes W in place. only: 1 where it may. */
function spread(W, W0, hold, neighbours, width, only = null) {
  const count = neighbours.length;
  for (let r = 0; r < ROUNDS; r++) {
    for (let q = 0; q < count; q++) {
      const g = r & 1 ? count - 1 - q : q, near = neighbours[g];
      if (!near.length || (only && !only[g])) continue;
      const h = hold[g], all = h + near.length;
      for (let b = 0; b < width; b++) {
        let s = h * W0[g * width + b];
        for (let k = 0; k < near.length; k++) s += W[near[k] * width + b];
        W[g * width + b] += OVER * (s / all - W[g * width + b]);
      }
    }
  }
}

/** The four largest of a row of weights by node, normalised, ties by node index, into nodes and weights at vertex i. */
function four(row, list, i, nodes, weights) {
  const taken = [-1, -1, -1, -1];
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let best = -1;
    for (let b = 0; b < list.length; b++) if (row[b] > 1e-4 && !taken.includes(b) && (best < 0 || row[b] > row[best])) best = b;
    taken[k] = best;
    if (best >= 0) sum += row[best];
  }
  for (let k = 0; k < 4; k++) {
    const b = taken[k];
    nodes[i * 4 + k] = b >= 0 ? list[b] : nodes[i * 4];
    weights[i * 4 + k] = b >= 0 ? row[b] / sum : 0;
  }
}

/**
 * A garment's own weights from the body under it. pos, tris: the garment where it lies on that body; skin: the body's
 * skin as a surface (geom.js makeSurface); bw: the skin's weights ({ node, weight }, 4 a vertex); nodeOf(node): the
 * node to give a skin joint's weight to (a finger's to the hand, a helper bone's to the bone it hangs from).
 * Points at the same place (to 1 µm) are one, so a seam whose two sides were laid together stays closed.
 * → { nodes: Int32Array(n·4), weights: Float32Array(n·4), distance: Float32Array(n) }
 */
export function clothWeights(pos, tris, skin, bw, nodeOf = (n) => n, opts = {}) {
  const n = pos.length / 3, { group, count, first } = weldGroups(pos), h = edgeLength(pos, tris);
  const list = [...new Set(Array.from(bw.node, nodeOf))].sort((a, b) => a - b), at = new Map(list.map((x, k) => [x, k])), width = list.length;
  const W0 = new Float64Array(count * width), hold = new Float64Array(count), distance = new Float32Array(n), place = new Float32Array(count * 3);
  for (let g = 0; g < count; g++) for (let k = 0; k < 3; k++) place[g * 3 + k] = pos[first[g] * 3 + k];
  const far = new Float32Array(count);
  eachNearest(skin, place, (g, d, hit) => {
    if (!hit) throw new Error('a point of the garment is more than 3 m from the body');
    far[g] = d; hold[g] = holdAt(d, h, opts);
    let sum = 0;
    for (let c = 0; c < 3; c++) for (let k = 0; k < 4; k++) {
      const v = skin.tris[hit.tri * 3 + c] * 4 + k, w = bw.weight[v] * hit.bary[c];
      if (w > 0) { W0[g * width + at.get(nodeOf(bw.node[v]))] += w; sum += w; }
    }
    for (let b = 0; b < width; b++) W0[g * width + b] /= sum || 1;
  });
  const W = W0.slice();
  spread(W, W0, hold, groupNeighbours(tris, group, count), width);
  const nodes = new Int32Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { distance[i] = far[group[i]]; four(W.subarray(group[i] * width, (group[i] + 1) * width), list, i, nodes, weights); }
  return { nodes, weights, distance };
}

/**
 * How far weights tear between the legs: the edges whose ends follow opposite legs by more than TORN.
 * sideOf(node): 1 for a bone of the left leg, -1 for one of the right, 0 for any other.
 * → { torn: how many, worst: the largest difference (0 … 2), side: Float32Array(n) (each vertex's, -1 … 1) }
 */
export function tornBetweenLegs({ nodes, weights }, tris, sideOf) {
  const n = nodes.length / 4, side = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) if (weights[i * 4 + k] > 0) side[i] += weights[i * 4 + k] * sideOf(nodes[i * 4 + k]);
  let torn = 0, worst = 0;
  for (let t = 0; t + 2 < tris.length; t += 3) for (let k = 0; k < 3; k++) {
    const d = Math.abs(side[tris[t + k]] - side[tris[t + ((k + 1) % 3)]]);
    if (d > worst) worst = d;
    if (d > TORN) torn++;
  }
  return { torn, worst, side };
}

/**
 * Weights mended where they tear between the legs. given: { nodes, weights } as ./weights.js gives them; rest: where
 * the garment's points are in its own file (points at the same place there are one); pos: where they lie on this body;
 * skin: that body's skin; sideOf as for tornBetweenLegs; own(node): is this one of the garment's own bones (a point
 * that hangs from one keeps its weights).
 * Nothing torn → `given` itself, to the bit. Else the parts of the cloth that hold a torn edge are blended, by as much
 * as the legs carry them: what the trunk and the arms carry stays as given.
 * → { nodes, weights, torn (edges before), mended (vertices whose weights changed) }
 */
export function mendTorn(given, rest, pos, tris, skin, sideOf, own = () => false, opts = {}) {
  const { torn, side } = tornBetweenLegs(given, tris, sideOf);
  if (!torn) return { nodes: given.nodes, weights: given.weights, torn: 0, mended: 0 };
  const n = pos.length / 3, { group, count, first } = weldGroups(rest), neighbours = groupNeighbours(tris, group, count);
  // the connected pieces of cloth with a torn edge in them
  const cloth = new Int32Array(count).fill(-1), bad = [];
  for (let s = 0, c = 0; s < count; s++) {
    if (cloth[s] >= 0) continue;
    const queue = [s]; cloth[s] = c;
    while (queue.length) for (const g of neighbours[queue.pop()]) if (cloth[g] < 0) { cloth[g] = c; queue.push(g); }
    bad.push(false); c++;
  }
  for (let t = 0; t + 2 < tris.length; t += 3) for (let k = 0; k < 3; k++) if (Math.abs(side[tris[t + k]] - side[tris[t + ((k + 1) % 3)]]) > TORN) bad[cloth[group[tris[t]]]] = true;
  const h = edgeLength(pos, tris), list = [...new Set(given.nodes)].sort((a, b) => a - b), at = new Map(list.map((x, k) => [x, k])), width = list.length;
  const W0 = new Float64Array(count * width), hold = new Float64Array(count), only = new Uint8Array(count), place = new Float32Array(count * 3);
  for (let g = 0; g < count; g++) {
    const i = first[g]; let hangs = false;
    for (let k = 0; k < 3; k++) place[g * 3 + k] = pos[i * 3 + k];
    for (let k = 0; k < 4; k++) { const w = given.weights[i * 4 + k]; if (w > 0) { W0[g * width + at.get(given.nodes[i * 4 + k])] += w; if (own(given.nodes[i * 4 + k])) hangs = true; } }
    only[g] = bad[cloth[g]] && !hangs ? 1 : 0;
  }
  eachNearest(skin, place, (g, d) => { hold[g] = holdAt(Math.min(d, 3), h, opts); });
  const W = W0.slice();
  spread(W, W0, hold, neighbours, width, only);
  const nodes = given.nodes.slice(), weights = given.weights.slice(), row = new Float64Array(width), leg = list.map((x) => sideOf(x) !== 0);
  let mended = 0;
  for (let i = 0; i < n; i++) {
    const g = group[i];
    if (!only[g]) continue;
    let share = 0;
    for (let b = 0; b < width; b++) if (leg[b]) share += W[g * width + b];
    share = Math.min(1, 2 * share);
    if (!(share > 1e-3)) continue;
    for (let b = 0; b < width; b++) row[b] = share * W[g * width + b] + (1 - share) * W0[g * width + b];
    four(row, list, i, nodes, weights); mended++;
  }
  return { nodes, weights, torn, mended };
}

/** Cloth this near to the cloth beneath it moves with it, and by OFF no more, in metres. */
export const ON = 0.015, OFF = 0.045;

/**
 * Weights of a garment that lies over cloth which was mended (mendTorn): a shirt's hem over a skirt. Read from the skin
 * alone they would part from that cloth with every step, and it would come through. Near it they become its own.
 * given: { nodes, weights }; pos: where the garment lies; beneath: [{ surface (geom.js makeSurface), nodes, weights }],
 * from the skin outwards, the outermost that is near counts; own as for mendTorn, for both garments' bones.
 * → { nodes, weights, followed (vertices whose weights changed) }; `given`'s own arrays where nothing lies near
 */
export function followBeneath(given, pos, beneath, own = () => false) {
  let nodes = given.nodes, weights = given.weights, followed = 0;
  const p = [0, 0, 0], hit = { d: 0, q: [0, 0, 0], n: [0, 0, 0], tri: 0, bary: [0, 0, 0] };
  for (let i = 0; i < pos.length / 3; i++) {
    let hangs = false;
    for (let k = 0; k < 4; k++) if (given.weights[i * 4 + k] > 0 && own(given.nodes[i * 4 + k])) hangs = true;
    if (hangs) continue;
    p[0] = pos[i * 3]; p[1] = pos[i * 3 + 1]; p[2] = pos[i * 3 + 2];
    for (let b = beneath.length - 1; b >= 0; b--) {
      const { surface, nodes: n2, weights: w2 } = beneath[b], h = nearest(surface, p, OFF, hit);
      if (!h) continue;
      const x = Math.min(1, Math.max(0, (OFF - Math.abs(h.d)) / (OFF - ON))), share = x * x * (3 - 2 * x), sum = new Map();
      if (!(share > 1e-3)) continue;
      let theirs = false;
      for (let c = 0; c < 3; c++) for (let k = 0; k < 4; k++) {
        const v = surface.tris[h.tri * 3 + c] * 4 + k, w = w2[v] * h.bary[c] * share;
        if (w > 0) { sum.set(n2[v], (sum.get(n2[v]) || 0) + w); if (own(n2[v])) theirs = true; }
      }
      if (theirs) continue;
      for (let k = 0; k < 4; k++) { const w = given.weights[i * 4 + k] * (1 - share); if (w > 0) sum.set(given.nodes[i * 4 + k], (sum.get(given.nodes[i * 4 + k]) || 0) + w); }
      if (nodes === given.nodes) { nodes = given.nodes.slice(); weights = given.weights.slice(); }
      const list = [...sum.keys()].sort((a, c) => a - c);
      four(list.map((node) => sum.get(node)), list, i, nodes, weights); followed++;
      break;
    }
  }
  return { nodes, weights, followed };
}
