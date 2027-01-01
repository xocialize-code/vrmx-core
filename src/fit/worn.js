// Spec-fit on a character (FITTING.md §5.2–§5.7; CLOSET.md §4 items 3, 4, 7; PRD FIT-2, FIT-4,
// FIT-7): the worn items that ask for `spec-fit`, merged into Spec (closet/avatar.js mergeWorn), are
// given new positions in Spec's bind space such that the body's own skinning — the bake's
// (bakeBody) or the live view's (three.js) — puts each vertex where Spec-fit wants it on the edited
// body. So one result serves both: written into the merged model before the bake, it lands in
// avatar.vrm in the character's bind space; set on the live view's geometry, it shows the same.
//
// For a vertex v (Spec bind space) with weights wⱼ, the shaped skinning gives p = M v + t, where
// M, t blend the joints' shaped transforms Kⱼ = shaped worldⱼ · skin scaleⱼ · inverse bindⱼ (EDITS.md
// §4). Spec-fit gives the target position p'. So v' = M⁻¹ (p' − t); normals and morph deltas go back
// through M the same way. The weights are the body's under the garment (weights.js, FITTING.md §5.6,
// SPEC-QUESTIONS #60): M and t are blended with those, and they are written with the positions, so the
// cloth follows the body in any pose. The item's own model is never changed.
//
// The target body is the merged model's own body skin under the same shaped skeleton, measured with
// the measurer (FITTING.md §4) — the same body measureEdits measures, without writing a file.

import { AS_BEFORE, BEFORE_HANG } from '../outfit/then.js';
import { readAccessor, parseGlb } from '../glb.js';
import { parents, hypot } from '../math.js';
import { bodyRig, bodyShape, composeWorld, groundLift, soleSamples, bodyEdited, mul, scaleM, invert as invert4 } from '../edit/body.js';
import { humanBones } from '../measure/bodyMeasure.js';
import { readSkin, measuredContext, zoneOfBone, ZONE_INDEX, sOf, girthAt } from './body.js';
import { worldMatrix } from '../math.js';
import { fitCoordinates, moveGarment, fitRule, makeSurface, skinThrough, skinCover, easeKept, hemsKept, easeOf } from './specFit.js';
import { fitVerdict, estimatedShare } from './verdict.js';
import { bodyWeights } from './weights.js';
import { mendTorn, followBeneath } from './cloth.js';
import { vertexNormals } from './geom.js';

import { SPEC_FIT_SLOTS, methodFor as closetMethod, rebuilds, settles } from '../closet/fit.js';
import { settlePinned } from './pinned.js';
import { outfitBody, shapedOutfitBody } from '../outfit/body.js';
import { makeGarment, OUTFIT_BUILDER_VERSION, mayHaveBones, legsReach } from '../outfit/build.js';
import { outfitLandmarks } from '../outfit/levels.js';
import { clearMesh } from '../outfit/clearmesh.js';
import { shaftUnder } from '../outfit/shaft.js';
import { garmentModel, garmentNameOf, OUTFIT_EXTENSION } from '../outfit/item.js';
import { buildOutfit, buildKey, madeKey, wornOver, underOf, swingOf, isTights, isOverTop } from '../outfit/layers.js';
import { buildValues } from '../outfit/build.js';
import { layerOf, layerOfRecipe } from '../outfit/families.js';

export { SPEC_FIT_SLOTS };
// when two worn items share a layer number, the slot says which is beneath (SPEC-QUESTIONS #53)
// (underwear and swimwear first, then legwear, FITTING.md §5.5, D51c, D48d: what is worn over them is fitted after)
/** The order garments are fitted in, from the skin outwards (FITTING.md §5.5): [the slot's place, layer, when it was put on]. manifest: the item's; k: its place among what is worn. */
export const fitRank = (manifest, k) => [SLOT_RANK[manifest.slot] ?? 2, Number.isFinite(manifest.layer) ? manifest.layer : 0, k];
export const byRank = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const SLOT_RANK = { inner: -2, legwear: -1, socks: 0, gloves: 0, bottoms: 1, onepiece: 1, shoes: 1, tops: 2, outer: 3, accessory: 4, hair: 5 };

/**
 * Does Spec-fit fit this item here? Its manifest asks for `spec-fit`, its slot is one Spec-fit covers,
 * and the character hasn't switched the automatic fit off (VRMXA §7.5 `auto`).
 */
export function specFits(manifest, fitting = null) {
  return closetMethod(manifest, fitting) === 'spec-fit';
}

/**
 * Is this the body the item was made on (fit.madeOn, VRMX-W §7, W55)? body: the character's body values (edits.body).
 * Such an item is worn as it was made there: on its own weights, by which it was carried back to Spec, so nothing is moved.
 * Not one whose fit the character set by hand (fitting.rule), and not one that is built again from a recipe.
 */
export function madeOnThis(it, body = {}) {
  const on = it.manifest?.fit?.madeOn;
  if (!on || typeof on !== 'object' || it.recipe || (it.fitting?.rule && Object.keys(it.fitting.rule).length)) return false;
  for (const k of new Set([...Object.keys(on), ...Object.keys(body || {})])) if (!(Math.abs((on[k] ?? 0) - (body?.[k] ?? 0)) < 1e-6)) return false;
  return true;
}

// ---- the shaped skinning ---------------------------------------------------------------------------

/**
 * The skeleton of a merged model shaped by the body edits, and each joint's skinning transform.
 * → { identity, shaped (the body's own shape is edited: a lift alone is not that), K (node → 4×4 column-major),
 *     world, lift, ibm (node → 4×4) }
 */
export function shapedSkinning(json, bin, { body = {}, bones = {}, lift = 0 } = {}) {
  const rig = bodyRig(json);
  const sh = bodyShape(rig, { body, bones });
  const extra = Number.isFinite(lift) && lift > 0 ? lift : 0;
  const identity = !bodyEdited(body) && !extra;
  const up = identity ? 0 : groundLift(json, bin, rig, sh, soleSamples(json, bin)) + extra;
  const world = composeWorld(rig, sh, up);
  const ibm = new Map();
  for (const skin of json.skins || []) {
    if (skin.inverseBindMatrices == null) continue;
    const m = readAccessor(json, bin, skin.inverseBindMatrices);
    skin.joints.forEach((node, j) => { if (!ibm.has(node)) ibm.set(node, Array.from(m.slice(j * 16, j * 16 + 16))); });
  }
  const K = new Map();
  const Kof = (node) => {
    let k = K.get(node);
    if (!k) { k = mul(mul(world[node], scaleM(sh.skin[node])), ibm.get(node) || invert4(world[node])); K.set(node, k); }
    return k;
  };
  return { identity, shaped: bodyEdited(body), Kof, world, lift: up, ibm, rig, sh };
}

/**
 * How a mesh pinned under a bone moves with the shaped skeleton (VRMXW §5.4): by the bone's own move from its rest
 * place, its size with it. Not by the widths the skin alone takes round the bone, which are folded into the skin's
 * joints (`Kof`). The live view (a child of the scaled bone) and the bake (edit/body.js bakeBody) both place a pinned
 * mesh so. → 4×4, column-major
 */
export const pinMove = (sk, node) => mul(sk.world[node], invert4(sk.rig.rest[node]));

// blend the joints' transforms for one vertex → { M (3×3 column-major), t }
function blendK(Kof, nodes, weights, o) {
  const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], t = [0, 0, 0];
  let ws = 0;
  for (let k = 0; k < 4; k++) {
    const w = weights[o + k];
    if (!(w > 1e-6)) continue;
    const K = Kof(nodes[o + k]);
    M[0] += w * K[0]; M[1] += w * K[1]; M[2] += w * K[2];
    M[3] += w * K[4]; M[4] += w * K[5]; M[5] += w * K[6];
    M[6] += w * K[8]; M[7] += w * K[9]; M[8] += w * K[10];
    t[0] += w * K[12]; t[1] += w * K[13]; t[2] += w * K[14];
    ws += w;
  }
  if (ws < 1e-6) return { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  for (let i = 0; i < 9; i++) M[i] /= ws;
  for (let i = 0; i < 3; i++) t[i] /= ws;
  return { M, t };
}
const apply3 = (M, v) => [M[0] * v[0] + M[3] * v[1] + M[6] * v[2], M[1] * v[0] + M[4] * v[1] + M[7] * v[2], M[2] * v[0] + M[5] * v[1] + M[8] * v[2]];
function inv3(M) {
  const [a, b, c, d, e, f, g, h, i] = M; // columns: (a b c), (d e f), (g h i)
  const A = e * i - f * h, B = -(b * i - c * h), C = b * f - c * e;
  const det = a * A + d * B + g * C;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const D = -(d * i - g * f), E = a * i - g * c, F = -(a * f - d * c);
  const G = d * h - g * e, H = -(a * h - g * b), I = a * e - d * b;
  return [A / det, B / det, C / det, D / det, E / det, F / det, G / det, H / det, I / det];
}
const transpose3 = (M) => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];

/** A body skin read by readSkin, moved by the shaped skinning. → a body object for the measurer. */
export function shapeBody(base, sk) {
  if (sk.identity) return base;
  const n = base.verts.length / 3;
  const verts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const { M, t } = blendK(sk.Kof, base.skin.node, base.skin.weight, i * 4);
    const v = apply3(M, [base.verts[i * 3], base.verts[i * 3 + 1], base.verts[i * 3 + 2]]);
    verts[i * 3] = v[0] + t[0]; verts[i * 3 + 1] = v[1] + t[1]; verts[i * 3 + 2] = v[2] + t[2];
  }
  const joints = {};
  const hb = sk.humanBones;
  for (const [bone, node] of Object.entries(hb || {})) if (sk.world[node] && base.joints[bone]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  return { ...base, verts, joints };
}

// ---- a pose on the shaped skeleton, for checking cloth in a pose -----------------------------------------

/** The stage's relaxed arms (app/src/stage/engine.js RELAXED): the normalized upper arms turned about world z. */
export const RELAXED_POSE = Object.freeze({ leftUpperArm: -1.12, rightUpperArm: 1.12 });

/**
 * The shaped skinning with a pose: each named humanoid bone turned about world z by its angle (radians),
 * about its own shaped joint, carrying everything under it — what a normalized bone's rotation.z does at
 * rest. → Kof (node → 4×4) for blendK-style skinning.
 */
export function posedSkinning(json, sk, pose = RELAXED_POSE) {
  const hb = sk.humanBones || humanBones(json);
  const par = parents(json.nodes || []);
  const turns = [];
  for (const [bone, z] of Object.entries(pose)) {
    const node = hb[bone];
    if (node == null || !sk.world[node] || !z) continue;
    const w = sk.world[node];
    const j = [w[12], w[13], w[14]], c = Math.cos(z), s = Math.sin(z);
    // T(j) · Rz · T(−j), column-major
    const R = [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, j[0] - c * j[0] + s * j[1], j[1] - s * j[0] - c * j[1], 0, 1];
    turns.push({ node, R });
  }
  const under = new Map();
  const turnOf = (node) => {
    if (under.has(node)) return under.get(node);
    let R = null;
    for (let n = node; n != null && !R; n = par.get(n)) { const t = turns.find((x) => x.node === n); if (t) R = t.R; }
    under.set(node, R);
    return R;
  };
  const K = new Map();
  return (node) => {
    let k = K.get(node);
    if (!k) { const R = turnOf(node); k = R ? mul(R, sk.Kof(node)) : sk.Kof(node); K.set(node, k); }
    return k;
  };
}

/** Positions skinned by Kof with per-vertex nodes and weights (4 each). → Float32Array */
export function skinPositions(Kof, pos, nodes, weights) {
  const n = pos.length / 3;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const { M, t } = blendK(Kof, nodes, weights, i * 4);
    const v = apply3(M, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    out[i * 3] = v[0] + t[0]; out[i * 3 + 1] = v[1] + t[1]; out[i * 3 + 2] = v[2] + t[2];
  }
  return out;
}

// ---- Spec's context, made once ---------------------------------------------------------------------

/** Spec's fitting context (its skin, measurements and stacks), from spec.vrm's parsed GLB. Cache it. */
export function specContext({ json, bin }) {
  const body = readSkin(json, bin);
  const ctx = measuredContext(body);
  if (!ctx) throw new Error('Spec could not be measured');
  return ctx;
}

// ---- the items in a merged model --------------------------------------------------------------------

/**
 * The geometry of one worn item in a merged model (mesh nodes marked extras.vrmxaFit.item): every
 * vertex list it uses once, concatenated, with zones, triangles, normals and morph targets. With
 * `all`, every skinned mesh of the model (an item's own model.glb), its humanoid bones from `rig`
 * (rig.humanBones: bone → node).
 */
export function itemGeometry(json, bin, id, { rig = null, all = false } = {}) {
  const hb = rig || humanBones(json);
  const boneOfNode = new Map(Object.entries(hb).map(([b, n]) => [n, b]));
  const par = parents(json.nodes || []);
  const humanOf = (node) => { for (let n = node; n != null; n = par.get(n)) if (boneOfNode.has(n)) return boneOfNode.get(n); return null; };
  const parts = [];
  const byAcc = new Map();
  // the item's own bones (its skins' joints that are no humanoid bone: a skirt's chains), by name, each with where it
  // stands at rest (its bind matrix's place)
  const own = new Map(), skinsSeen = new Set();
  (json.nodes || []).forEach((node, ni) => {
    if (node.mesh == null || node.skin == null || (!all && node.extras?.vrmxaFit?.item !== id)) return;
    const skin = json.skins[node.skin];
    if (!skinsSeen.has(node.skin)) {
      skinsSeen.add(node.skin);
      const m = skin.inverseBindMatrices != null && skin.joints.some((n) => !boneOfNode.has(n)) ? readAccessor(json, bin, skin.inverseBindMatrices) : null;
      skin.joints.forEach((n, j) => {
        if (boneOfNode.has(n) || !m) return;
        const w = invert4(Array.from(m.slice(j * 16, j * 16 + 16)));
        own.set(json.nodes[n].name ?? `#${n}`, { node: n, at: [w[12], w[13], w[14]] });
      });
    }
    for (const prim of json.meshes[node.mesh].primitives || []) {
      const a = prim.attributes || {};
      if (a.POSITION == null || a.JOINTS_0 == null || a.WEIGHTS_0 == null) continue;
      let part = byAcc.get(a.POSITION);
      if (!part) {
        const pos = readAccessor(json, bin, a.POSITION);
        const jn = readAccessor(json, bin, a.JOINTS_0), wt = readAccessor(json, bin, a.WEIGHTS_0);
        const wa = json.accessors[a.WEIGHTS_0];
        const norm = wa.normalized ? (wa.componentType === 5121 ? 255 : 65535) : 1;
        const n = pos.length / 3;
        const nodes = new Int32Array(n * 4), weights = new Float32Array(n * 4);
        for (let i = 0; i < n * 4; i++) { nodes[i] = skin.joints[jn[i]] ?? 0; weights[i] = wt[i] / norm; }
        part = { acc: a.POSITION, normalAcc: a.NORMAL ?? null, n, pos: Float32Array.from(pos), nodes, weights, tris: [], targets: (prim.targets || []).map((t) => t.POSITION).filter((x) => x != null), node: ni };
        byAcc.set(a.POSITION, part);
        parts.push(part);
      }
      // one at a time: spreading a dense mesh's indices into push() overflows the call stack (300,000 triangles did)
      if (prim.indices != null) for (const v of readAccessor(json, bin, prim.indices)) part.tris.push(v);
      else for (let i = 0; i < part.n; i++) part.tris.push(i);
    }
  });
  if (!parts.length) return null;
  let total = 0;
  for (const p of parts) { p.offset = total; total += p.n; }
  const pos = new Float32Array(total * 3), zones = new Float32Array(total * 6), nodes = new Int32Array(total * 4), weights = new Float32Array(total * 4);
  const tris = [];
  let normals = new Float32Array(total * 3);
  let hasNormals = true;
  const zoneCache = new Map();
  const zoneOfNode = (node) => { let z = zoneCache.get(node); if (z === undefined) { const b = humanOf(node); z = ZONE_INDEX[b ? zoneOfBone(b) : 'other']; zoneCache.set(node, z); } return z; };
  // morph targets: one list across the item (an item's parts rarely share them; each keeps its own accessor)
  const targetAccs = [];
  for (const p of parts) {
    pos.set(p.pos, p.offset * 3);
    nodes.set(p.nodes, p.offset * 4);
    weights.set(p.weights, p.offset * 4);
    for (let i = 0; i < p.n; i++) for (let k = 0; k < 4; k++) {
      const w = p.weights[i * 4 + k];
      if (w > 1e-6) zones[(p.offset + i) * 6 + zoneOfNode(p.nodes[i * 4 + k])] += w;
    }
    for (const t of p.tris) tris.push(t + p.offset);
    if (p.normalAcc != null) normals.set(readAccessor(json, bin, p.normalAcc), p.offset * 3); else hasNormals = false;
    for (const ta of p.targets) if (!targetAccs.some((x) => x.acc === ta)) targetAccs.push({ acc: ta, part: p });
  }
  const targets = targetAccs.map(({ acc, part }) => {
    const d = new Float32Array(total * 3);
    d.set(readAccessor(json, bin, acc), part.offset * 3);
    return d;
  });
  // and the nodes those bones hang from that follow a humanoid bone (a rotation constraint to it: the roots of a
  // skirt's chains, which follow the legs), by name
  const follow = new Map();
  for (const { node } of own.values()) for (let n = node, hops = 0; n != null && !boneOfNode.has(n) && hops < 256; n = par.get(n), hops++) {
    const c = json.nodes[n].extensions?.VRMC_node_constraint?.constraint?.rotation;
    if (c && boneOfNode.has(c.source)) follow.set(json.nodes[n].name ?? `#${n}`, { bone: boneOfNode.get(c.source), weight: c.weight ?? 1 });
  }
  return { parts, pos, zones, nodes, weights, tris: Int32Array.from(tris), normals: hasNormals ? normals : null, targets, targetAccs, n: total, own, follow };
}

// FNV-1a over a float array's bits: the cache key of a garment's positions
function hashFloats(a) {
  const u = new Uint32Array(a.buffer, a.byteOffset, a.length);
  let h = 2166136261;
  for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16);
}

/**
 * Fit the worn items that use Spec-fit, on a merged model, for these body edits.
 *
 * json, bin: the merged model (mergeWorn), in Spec's bind space. items: [{ id, manifest, fitting }] in
 * the order worn (inner layers first). edits: { body, bones (face.bones), lift }. opts: { spec (Spec's
 * context, specContext), cache (a Map kept between calls, for fit coordinates), checks (true: run
 * FITTING.md §8's checks on the result), verdict (true: each item's fit verdict, verdict.js), shape
 * ((itemId, segment, s, θ) → { radius, ease } multipliers: the seam for reshaping controls), weights (true,
 * the default: the body's weights under each garment, weights.js; false keeps the item's own, for comparison),
 * specModel (Spec's glTF, { json, bin }: with it, an item that keeps its outfit recipe, `items[k].recipe` as
 * outfit/item.js recipeOfItem reads it, is built again from the recipe on this body instead of Spec-fitted: an
 * adaptive recipe, FITTING.md §5.8, reported as method `recipe`; it falls back to Spec-fit, saying why in
 * `recipeRefused`. Give every worn item's recipe, whether or not it is built again: what lies over other clothes
 * (an accessory, a tail) is built over the worn items under it, wornPlan), moved (true: on a body left as Spec's,
 * fit only the items that are built over other clothes than they were made over, and leave the rest as written:
 * for the live view, which shows the items as written there), overMesh (true, the default: what lies over a garment that
 * keeps no recipe, or whose recipe does not build its model, is built over that garment's mesh as fitted here, VRMX-W
 * W53; false: such an item stays as it was made, for comparison) }.
 *
 * → { identity, accessors: Map(POSITION accessor → { pos, normals?, normalAcc, targets: Map(acc → delta),
 *     skin?: { nodes, weights } (per vertex, 4 each: merged-model nodes; the body's weights) })
 *     (all in Spec's bind space, ready for the bake or the live view), items: [{ id, method, rule,
 *     stats, refused?, checks?, springs: [{ spring, node, name, ratio }] }], target (the body's context), ms }
 */
export function fitWorn(json, bin, items, edits = {}, { spec, cache = new Map(), checks = false, verdict = false, shape = null, weights = true, specModel = null, moved = false, overMesh = true, mend = true } = {}) {
  const t0 = now();
  if (!spec) spec = specContext({ json, bin });
  const sk = shapedSkinning(json, bin, edits);
  sk.humanBones = humanBones(json);
  // which leg a bone belongs to (1 the left, -1 the right, 0 neither), helper bones with the bone they hang from; and
  // the joints of the body's own skin (any other is a garment's own bone)
  const boneAt = new Map(Object.entries(sk.humanBones).map(([b, n]) => [n, b])), upTo = parents(json.nodes || []), sides = new Map();
  const sideOf = (node) => {
    let s = sides.get(node);
    if (s === undefined) { let n = node; while (n != null && !boneAt.has(n)) n = upTo.get(n); const z = n == null ? null : zoneOfBone(boneAt.get(n)); s = z === 'legL' ? 1 : z === 'legR' ? -1 : 0; sides.set(node, s); }
    return s;
  };
  const skinJoints = new Set(spec.body.skin.node);
  const out = { identity: sk.identity, accessors: new Map(), items: [], target: null, ms: 0, msMeasure: 0, lift: sk.lift };
  Object.defineProperty(out, 'skinning', { value: sk, enumerable: false }); // for the posed check (checks.js)
  // how the worn items that keep a recipe lie over each other (§5.8 rule 7)
  const refused = overMesh && specModel ? unbuilt(items, json, bin, specModel, cache) : null;
  const plan = specModel ? wornPlan(items, { overMesh, refused }) : wornPlan([]);
  const laid = (it) => plan.bare.has(it.id);
  const apart = (it) => !!plan.byId.get(it.id)?.apart;
  // what is fitted here: the Spec-fitted items, an item worn over other clothes that keeps its source (§5.8), and a
  // pinned one that lies over clothes (a tail) where they are not the ones it was made over
  // and a shoe or a boot that keeps its recipe, on a reshaped body, where a leg garment that keeps its recipe and is
  // fitted to that body (built again from it, or Spec-fitted) comes down to it (§5.8 rule 9): carried by its bones it
  // moves otherwise than that cloth does, and the two cross (the boot through the trousers on a tall body, the
  // trousers through the boot on a thin one). Not on a body left as Spec's (a lift alone), not one switched off or
  // adjusted by hand; with bare legs, a skirt or socks it rides its bones as before. A sock that keeps its recipe is
  // built again with such a shoe: on its bones it would cross the shoe built over it as the shoe crossed the trousers.
  let shodIds = null;
  const shod = (it) => {
    if (!specModel || !sk.shaped) return false;
    if (!shodIds) {
      shodIds = new Set();
      const kept = specBuilds(specModel, cache);
      if (!kept.refused) {
        const L = outfitLandmarks(kept.body.joints), reads = (x) => plan.byId.has(x.id);
        const legs = items.filter((x) => reads(x) && x.recipe.recipe.family === 'legs' && specFits(x.manifest, x.fitting));
        for (const x of items) {
          if (!reads(x) || x.recipe.recipe.family !== 'footwear' || x.manifest?.kind === 'pin' || methodFor(x) !== 'bones' || x.fitting?.auto === false || x.fitting?.adjust) continue;
          if (legs.some((l) => legsReach(l.recipe.recipe, x.recipe.recipe, L))) shodIds.add(x.id);
        }
        if (shodIds.size) for (const x of items) {
          if (reads(x) && x.recipe.recipe.family === 'socks' && x.manifest?.kind !== 'pin' && methodFor(x) === 'bones' && x.fitting?.auto !== false && !x.fitting?.adjust) shodIds.add(x.id);
        }
      }
    }
    return shodIds.has(it.id);
  };
  // (footwear, and socks under it, that keep a recipe and are built over other clothes than they were made over, by
  // §5.8 rule 9, are built again so: on their bones they would be what they were made as)
  // (and, on a reshaped body, the socks under such footwear: on their bones they would not be where it was built over them)
  const free = (it) => methodFor(it) === 'bones' && it.manifest?.kind !== 'pin' && it.fitting?.auto !== false && !it.fitting?.adjust;
  const ruledFoot = (it) => it.recipe?.recipe?.family === 'footwear' && free(it) && apart(it);
  const ruled = (it) => {
    if (!it.recipe?.recipe || !free(it)) return false;
    if (it.recipe.recipe.family === 'footwear') return apart(it);
    if (it.recipe.recipe.family !== 'socks' || !sk.shaped) return false;
    const k = plan.rows.findIndex((r) => r.id === it.id);
    return items.some((x) => ruledFoot(x) && plan.byId.get(x.id)?.over.includes(k));
  };
  // (and a sock the plan builds over other clothes than it was made over because a leg garment now lies over it, on any
  // body: drawn as made it would lie on the trousers built over it as the plan builds it)
  const unmadeSock = (it) => !!plan.byId.get(it.id)?.unmade && apart(it);
  // (and a sock made over a leg garment before its sole was kept, known by the build of then (meshFrame), on any body:
  // as made its sole lies under the foot, 15 to 34 mm down, round the leg garment's hem)
  const older = new Map();
  const olderSock = (it) => {
    const doc = it.recipe;
    const fam = doc?.recipe?.family, over = (f) => (doc.build?.over || []).some((o) => o?.family === f);
    // (a leg garment made over socks before it took the edge rule: the same, known by the build of then)
    if (!specModel || !free(it) || !((fam === 'socks' && over('legs')) || (fam === 'legs' && over('socks')))) return false;
    if (!older.has(it.id)) {
      const kept = specBuilds(specModel, cache), g = kept.refused ? null : itemGeometry(json, bin, it.id);
      older.set(it.id, !!(g && recipeFrame(it, g, kept.body, cache, kept.memo).asBefore));
    }
    return older.get(it.id);
  };
  const again = (it) => !!it.recipe && !!specModel && (rebuilds(it.manifest, it.fitting) || (it.manifest?.kind === 'pin' && apart(it)) || shod(it) || ruled(it) || unmadeSock(it) || olderSock(it));
  let asked = items.filter((it) => specFits(it.manifest, it.fitting) || again(it));
  if (moved && sk.identity) asked = asked.filter((it) => apart(it) || laid(it) || olderSock(it));
  for (const it of items) if (!asked.includes(it)) out.items.push({ id: it.id, method: methodFor(it), ...(plan.byId.get(it.id)?.held ? { asMade: HELD_BY_UNREAD } : {}) });
  if (!asked.length) { settleAll(items, json, bin, spec, sk, out, cache); out.ms = now() - t0; return out; }
  // the target body, measured (§5.2): when a garment is Spec-fitted or checked (one rebuilt from its recipe needs none)
  let target = null;
  const measure = () => {
    if (target) return target;
    const t1 = now();
    target = spec;
    if (!sk.identity) {
      const base = spec.body.skin ? spec.body : readSkin(json, bin);
      const body = shapeBody(base, sk);
      target = measuredContext(body, { ref: spec });
      if (!target) throw new Error('the edited body could not be measured');
    }
    out.target = target;
    out.msMeasure = (out.msMeasure || 0) + now() - t1;
    return target;
  };
  // the recipes' bodies (FITTING.md §5.8): Spec's outfit body, and the same body reshaped by these edits
  const recipes = specModel && asked.some((it) => it.recipe || laid(it)) ? recipeContext(specModel, json, sk, cache, plan) : null;
  if (recipes?.ok && overMesh) recipes.meshes = wornMeshes(items, json, bin, sk, out, recipes.body);
  if (checks || verdict || asked.some((it) => !(recipes?.ok && it.recipe) && !again(it))) measure();
  const order = asked.map((it, k) => ({ it, k, rank: fitRank(it.manifest, k) })).sort((a, b) => byRank(a.rank, b.rank));
  const done = []; // fitted inner garments: { rank, src surface, tgt surface }
  for (const { it, rank } of overMesh ? afterMeshes(order, plan) : order) {
    const rec = { id: it.id, method: 'spec-fit' };
    out.items.push(rec);
    const pin = it.manifest?.kind === 'pin';
    const g = pin ? pinGeometry(json, bin, it) : itemGeometry(json, bin, it.id);
    if (!g) { rec.method = methodFor(it) === 'pin' ? 'pin' : 'bones'; rec.refused = pin ? 'not pinned where it was made' : 'no skinned meshes to fit'; continue; }
    if (it.recipe && specModel) {
      const why = !recipes.ok ? recipes.refused : fitByRecipe(it, g, sk, recipes, cache, { weights, checks, verdict, spec, target, out, rec });
      // (a shoe or a sock built this way is no inner layer to what is Spec-fitted after it: it was none on its bones)
      if (!why) { if (!shod(it)) done.push({ rank, src: makeSurface(g.pos, g.tris, { cell: 0.02 }), tgt: makeSurface(rec.fitted.pos, g.tris, { cell: 0.02 }) }); continue; }
      rec.recipeRefused = why;
      // an item fitted by its bones stays on them, a pinned one on its bone
      if (again(it)) { rec.method = methodFor(it) === 'pin' ? 'pin' : 'bones'; continue; }
      measure();
    }
    if (target.refused) { rec.method = 'bones'; rec.refused = target.refused; continue; }
    const rule = fitRule(it.manifest.fit, it.fitting?.rule || null);
    rec.rule = rule;
    const key = `${it.id}:${hashFloats(g.pos)}:${rule.class}:${spec.m?.source?.sha256 || ''}`;
    let coords = cache.get(key);
    if (!coords) { coords = fitCoordinates(spec, g, rule); cache.set(key, coords); }
    // the bones-fitted positions (weight on no fitted zone follows them) and each vertex's blend
    const n = g.n;
    const bones = new Float32Array(n * 3);
    const blends = new Array(n);
    for (let i = 0; i < n; i++) {
      const b = blendK(sk.Kof, g.nodes, g.weights, i * 4);
      blends[i] = b;
      const v = apply3(b.M, [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]);
      bones[i * 3] = v[0] + b.t[0]; bones[i * 3 + 1] = v[1] + b.t[1]; bones[i * 3 + 2] = v[2] + b.t[2];
    }
    const inner = done.filter((d) => d.rank[0] < rank[0] || (d.rank[0] === rank[0] && d.rank[1] < rank[1])).map((d) => ({ src: d.src, tgt: d.tgt }));
    // the garment's normals and morph deltas in target space before the move (the bones' rotation),
    // so the move's normal change is measured where the cloth is
    const tgtGarment = { pos: g.pos, zones: g.zones, tris: g.tris, normals: g.normals, targets: g.targets };
    // the skin this garment covers on Spec, vertex for vertex the edited body's (for clearance by triangle, #57)
    if (!coords.covered) coords.covered = skinCover(spec, [makeSurface(g.pos, g.tris, { cell: 0.02 })]);
    const sameSkin = target.skin.verts.length === spec.skin.verts.length;
    const here = madeOnThis(it, edits.body);
    if (here) rec.madeOn = true;
    const r = here ? { pos: bones, normals: null, targets: null, pushed: new Uint8Array(n), stats: { groups: 0, pushed: 0, ms: 0, ratios: {} } } : moveGarment(coords, spec, target, tgtGarment, { bones, inner, identity: sk.identity, covered: sameSkin ? coords.covered : null, shape: shape ? (seg, s, th) => shape(it.id, seg, s, th) : null });
    rec.stats = r.stats;
    // what lies over clothes that keep a recipe, cleared of them as they are drawn (W57)
    const over = recipes?.ok ? plan.bare.get(it.id) : null;
    if (over) shaftsUnder(it, g, r, over, items, json, bin, sk, out, plan, recipes);
    const cleared = over ? clearedOver(it, g, r, blends, over.map((id) => drawnAt(id, items, json, bin, sk, out, plan, recipes, cache)), recipes, cache) : null;
    if (over) rec.clearedOver = over;
    if (cleared) { rec.cleared = { moved: cleared.moved, most: cleared.most }; r.pos = cleared.pos; r.normals = cleared.normals; }
    if (checks && !sk.identity && !here) {
      const surf = makeSurface(r.pos, g.tris, { cell: 0.02 });
      rec.checks = {
        ease: easeKept(coords, spec, target, r.pos, r.pushed),
        hems: hemsKept(coords, target, g, r.pos),
      };
      rec.surface = surf;
      rec.bones = bones;
    }
    const lies = { rank, src: makeSurface(g.pos, g.tris, { cell: 0.02 }), tgt: makeSurface(r.pos, g.tris, { cell: 0.02 }), hangs: here ? { nodes: g.nodes, weights: g.weights } : null };
    done.push(lies);
    // the body's weights under the garment where it now lies (FITTING.md §5.6, #60): the edited body is Spec's skin
    // moved, so Spec's skin weights read on it; a foreign body (not Spec's mesh) is read where the garment sat on Spec
    let bw = !weights || here ? null : sameSkin ? bodyWeights(target.skin, spec.body.skin, r.pos, g) : (coords.bodyW ||= bodyWeights(spec.skin, spec.body.skin, g.pos, g));
    if (bw) rec.weights = { taken: bw.taken, blended: bw.blended, kept: bw.kept, ms: Math.round(bw.ms * 10) / 10 };
    // cloth that hangs across the gap between the legs, mended where those weights tear it (§5.6, VRMX-W W55; ./cloth.js).
    // Not the outfit builder's own garments: their weights are made for hanging (AB-D-0317)
    if (bw && mend && !it.recipe && !it.manifest?.extensions?.[OUTFIT_EXTENSION]) {
      const t1 = now(), m = mendTorn(bw, g.pos, r.pos, g.tris, target.skin, sideOf, (node) => !skinJoints.has(node));
      if (m.mended) { bw = { ...bw, nodes: m.nodes, weights: m.weights }; Object.assign(rec.weights, { torn: m.torn, mended: m.mended, msMend: Math.round((now() - t1) * 10) / 10 }); }
      // and what lies over such cloth moves with it
      const beneath = done.filter((d) => d !== lies && d.hangs && (d.rank[0] < rank[0] || (d.rank[0] === rank[0] && d.rank[1] < rank[1]))).map((d) => ({ surface: d.tgt, ...d.hangs }));
      const f = beneath.length ? followBeneath(bw, r.pos, beneath, (node) => !skinJoints.has(node)) : null;
      if (f?.followed) { bw = { ...bw, nodes: f.nodes, weights: f.weights }; rec.weights.followed = f.followed; }
      if (m.mended || f?.followed) lies.hangs = { nodes: bw.nodes, weights: bw.weights };
    }
    const skinBlends = bw ? Array.from({ length: n }, (_, i) => blendK(sk.Kof, bw.nodes, bw.weights, i * 4)) : blends;
    // back into Spec's bind space through each vertex's blended skinning (v' = M⁻¹ (p' − t))
    const pre = new Float32Array(n * 3);
    const preN = r.normals ? new Float32Array(n * 3) : null;
    const preT = r.targets ? r.targets.map(() => new Float32Array(n * 3)) : null;
    for (let i = 0; i < n; i++) {
      const { M, t } = skinBlends[i];
      const Mi = inv3(M);
      const v = apply3(Mi, [r.pos[i * 3] - t[0], r.pos[i * 3 + 1] - t[1], r.pos[i * 3 + 2] - t[2]]);
      pre[i * 3] = v[0]; pre[i * 3 + 1] = v[1]; pre[i * 3 + 2] = v[2];
      if (preN) {
        // the bake turns normals by M's inverse transpose; going back is Mᵀ
        const q = apply3(transpose3(M), [r.normals[i * 3], r.normals[i * 3 + 1], r.normals[i * 3 + 2]]);
        const l = hypot(q[0], q[1], q[2]) || 1;
        preN[i * 3] = q[0] / l; preN[i * 3 + 1] = q[1] / l; preN[i * 3 + 2] = q[2] / l;
      }
      if (preT) r.targets.forEach((d, k) => {
        if (!d[i * 3] && !d[i * 3 + 1] && !d[i * 3 + 2]) return;
        const q = apply3(Mi, [d[i * 3], d[i * 3 + 1], d[i * 3 + 2]]);
        preT[k][i * 3] = q[0]; preT[k][i * 3 + 1] = q[1]; preT[k][i * 3 + 2] = q[2];
      });
    }
    // (what was not moved is as it was made, to the last bit)
    if (sk.identity || here) for (let i = 0; i < n * 3; i++) if (!cleared?.at[Math.floor(i / 3)]) { pre[i] = g.pos[i]; if (preN && g.normals) preN[i] = g.normals[i]; }
    if (checks) {
      // for the posed check (checks.js posedWorn): the same fit under the item's own weights
      const own = new Float32Array(n * 3);
      if (sk.identity && !cleared) own.set(g.pos);
      else for (let i = 0; i < n; i++) {
        const { M, t } = blends[i];
        const v = apply3(inv3(M), [r.pos[i * 3] - t[0], r.pos[i * 3 + 1] - t[1], r.pos[i * 3 + 2] - t[2]]);
        own[i * 3] = v[0]; own[i * 3 + 1] = v[1]; own[i * 3 + 2] = v[2];
      }
      rec.bind = { pre, own, tris: g.tris, ownSkin: { nodes: g.nodes, weights: g.weights }, bodySkin: bw };
    }
    for (const p of g.parts) {
      const entry = { item: it.id, pos: pre.slice(p.offset * 3, (p.offset + p.n) * 3), normalAcc: p.normalAcc, normals: preN ? preN.slice(p.offset * 3, (p.offset + p.n) * 3) : null, targets: new Map() };
      if (bw) entry.skin = { nodes: bw.nodes.slice(p.offset * 4, (p.offset + p.n) * 4), weights: bw.weights.slice(p.offset * 4, (p.offset + p.n) * 4) };
      g.targetAccs.forEach((ta, k) => { if (ta.part === p && preT) entry.targets.set(ta.acc, preT[k].slice(p.offset * 3, (p.offset + p.n) * 3)); });
      out.accessors.set(p.acc, entry);
    }
    rec.fitted = { pos: r.pos, tris: g.tris };
    // the ease on Spec (the heat map, FITTING.md §10 step 2), by the merged model's vertex lists
    const ease = coords.ease ||= easeOf(coords);
    rec.ease = new Map(g.parts.map((p) => [p.acc, ease.subarray(p.offset, p.offset + p.n)]));
    if (!sk.identity) rec.springs = springRatios(json, g, spec, target);
    if (verdict) {
      // the verdict on this body (verdict.js): skin through what it covered on Spec, the pushes, ease kept, ratios
      const th = sk.identity ? { share: 0 } : skinThrough(target, [makeSurface(r.pos, g.tris, { cell: 0.02 })], { covered: sameSkin ? coords.covered : null });
      const hem = sk.identity || here ? { max: 0, maxM: 0 } : hemsKept(coords, target, g, r.pos);
      rec.verdict = fitVerdict({
        through: th.share, girthRatios: r.stats.ratios || {}, pushedShare: r.stats.groups ? r.stats.pushed / r.stats.groups : 0,
        easeRms: sk.identity || here ? 0 : easeKept(coords, spec, target, r.pos, r.pushed).rms, estimatedShare: estimatedShare(coords), estimated: target.estimated,
        hemsDs: hem.max, hemsMm: Math.round(hem.maxM * 1e5) / 100, ms: Math.round(r.stats.ms * 10) / 10,
      });
    }
  }
  settleAll(items, json, bin, spec, sk, out, cache);
  out.ms = now() - t0;
  return out;
}

// what is pinned to the trunk and keeps no source, on this body and over the clothes worn, as they are drawn (VRMX-W W58;
// ./pinned.js): into out.accessors, in Spec's space, where the thing's bone takes it on from. out.after: whose hand
// adjustments are still to come (closet/avatar.js wornPieces leaves them out of these items' own models)
function settleAll(items, json, bin, spec, sk, out, cache) {
  out.after = items.filter((it) => settles(it.manifest, it.fitting)).map((it) => it.id);
  const pins = items.filter((it) => out.after.includes(it.id) && !it.recipe && !swings(json, it.id)), clothes = pins.length ? items.filter((it) => it.manifest?.kind !== 'pin' && WORN_UNDER.has(it.manifest?.slot)) : [];
  if (!pins.length || (!sk.shaped && !clothes.length)) return;
  const base = spec.body.skin ? spec.body : readSkin(json, bin), here = sk.identity ? base : shapeBody(base, sk), tris = Int32Array.from(base.tris.flat());
  const was = makeSurface(base.verts, tris), on = here === base ? was : makeSurface(here.verts, tris), n = base.verts.length / 3, trunk = new Float32Array(n), boneAt = new Map(Object.entries(humanBones(json)).map(([b, node]) => [node, b]));
  for (let i = 0; i < n * 4; i++) { const b = boneAt.get(base.skin.node[i]); if (b && zoneOfBone(b) === 'torso') trunk[i >> 2] += base.skin.weight[i]; }
  const over = clothes.flatMap((it) => { const g = itemGeometry(json, bin, it.id); return g ? [makeSurface(out.items.find((x) => x.id === it.id)?.fitted?.pos || (sk.identity ? g.pos : skinPositions(sk.Kof, g.pos, g.nodes, g.weights)), g.tris, { cell: 0.02 })] : []; });
  const place = [here.verts, ...over.map((s) => s.verts)].map(hashFloats).join();
  for (const it of pins) {
    const g = pinnedParts(json, bin, it.id, boneAt), rec = out.items.find((x) => x.id === it.id); if (!g || zoneOfBone(boneAt.get(g.bone)) !== 'torso') continue;
    const key = `settled:${it.id}`, sum = `${hashFloats(g.pos)},${g.bone},${place}`, K = pinMove(sk, g.bone), had = cache.get(key), r = had?.sum === sum ? had.r : settlePinned(g.pos, K, was, on, trunk, over);
    cache.set(key, { sum, r }); if (!r) continue;
    for (const p of g.parts) out.accessors.set(p.acc, { item: it.id, pos: carry(invert4(mul(K, p.world)), r.pos.subarray(p.offset * 3, (p.offset + p.n) * 3)), normalAcc: p.normalAcc, normals: null, targets: new Map() });
    if (rec) rec.settled = { moved: r.moved, most: r.most };
  }
}
function carry(M, pos) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) out[i + c] = M[c] * pos[i] + M[4 + c] * pos[i + 1] + M[8 + c] * pos[i + 2] + M[12 + c];
  return out;
}
/**
 * The meshes of a pinned item in a merged model, however they are placed under its bone, together where they lie on Spec.
 * → { parts: [{ acc, normalAcc, world (its node's, 4×4), offset, n }], pos, n, bone (the node it hangs from) }, or null: none,
 *   under more than one bone, or one mesh in two places
 */
function pinnedParts(json, bin, id, boneAt) {
  const up = parents(json.nodes || []), parts = [], seen = new Set(); let bone = null, n = 0, ok = true;
  (json.nodes || []).forEach((node, ni) => {
    if (node.mesh == null || node.skin != null || node.extras?.vrmxaFit?.item !== id) return;
    let b = ni; while (b != null && !boneAt.has(b)) b = up.get(b);
    if (b == null || (bone != null && b !== bone)) { ok = false; return; }
    bone = b; const world = worldMatrix(json.nodes, ni, up), here = new Set();
    for (const { attributes: a = {} } of json.meshes[node.mesh].primitives || []) {
      if (a.POSITION == null || here.has(a.POSITION)) continue;
      if (seen.has(a.POSITION)) { ok = false; return; }
      here.add(a.POSITION); seen.add(a.POSITION); const pos = carry(world, readAccessor(json, bin, a.POSITION));
      parts.push({ acc: a.POSITION, normalAcc: a.NORMAL ?? null, world, offset: n, n: pos.length / 3, pos }); n += pos.length / 3;
    }
  });
  if (!ok || !n) return null;
  const pos = new Float32Array(n * 3); for (const p of parts) pos.set(p.pos, p.offset * 3);
  return { parts, pos, n, bone };
}
const WORN_UNDER = new Set(['inner', 'tops', 'bottoms', 'onepiece', 'outer', 'accessory']);
// does part of it hang by bones of its own? It stays where its bone takes it, whole
const swings = (json, id) => (json.nodes || []).some((n) => n.mesh != null && n.skin != null && n.extras?.vrmxaFit?.item === id);

const methodFor = (it) => closetMethod(it.manifest, it.fitting);

// ---- adaptive recipes (FITTING.md §5.8) -----------------------------------------------------------------------------

const RECIPE_FORMAT = 'vrmx-outfit-recipe';
const outfitBodies = new WeakMap(); // Spec's json → its outfit body

/**
 * What rebuilding recipes on this body needs: Spec's outfit body (cached by Spec's glTF) and the same body reshaped by
 * the shaped skinning. The merged model must hold Spec's nodes where Spec has them (mergeWorn appends), since the
 * garments' joints are Spec's. → { ok: true, body, on } | { ok: false, refused }
 */
function recipeContext(specModel, json, sk, cache, plan) {
  const kept = specBuilds(specModel, cache);
  if (kept.refused) return { ok: false, refused: kept.refused };
  const body = kept.body;
  for (const n of body.skinJoints) if ((json.nodes[n]?.name ?? null) !== (specModel.json.nodes[n]?.name ?? null)) return { ok: false, refused: 'the merged model does not keep Spec\'s nodes' };
  if (sk.identity) return { ok: true, body, on: null, memo: kept.memo, onSpec: kept.memo, plan };
  const joints = {};
  for (const [bone, node] of Object.entries(sk.humanBones || {})) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  // the garments built on this body, kept with the caller's cache as the ones on Spec are (specBuilds), so a garment
  // worn over by another is built once, and a draw with the same cache and body builds none again: under one key per
  // body, the shaped skinning's matrices at the body's joints and where its bones are. Another body replaces them.
  const key = bodyKey(body, sk.Kof, joints);
  let kb = cache.get(BODY_BUILDS);
  if (!kb || kb.body !== body || kb.key !== key) { kb = { body, key, on: shapedOutfitBody(body, { Kof: sk.Kof, joints }), memo: new Map() }; cache.set(BODY_BUILDS, kb); }
  if (kb.memo.size > SPEC_BUILDS_KEPT) kb.memo.clear();
  return { ok: true, body, on: kb.on, memo: kb.memo, onSpec: kept.memo, plan };
}
const BODY_BUILDS = 'outfit:built on a reshaped body';

// what a reshaped outfit body is built from (outfit/body.js shapedOutfitBody), as text: the shaped skinning at each of
// the body's joints and the joints' places, every float's bits
function bodyKey(body, Kof, joints) {
  const names = Object.keys(joints).sort(), f = new Float64Array(body.skinJoints.length * 16 + names.length * 3);
  let o = 0;
  for (const j of body.skinJoints) { const K = Kof(j); for (let k = 0; k < 16; k++) f[o++] = K[k]; }
  for (const n of names) for (let k = 0; k < 3; k++) f[o++] = joints[n][k];
  return `${names.join(',')}:${f.length}:${hashFloats(new Uint32Array(f.buffer))}`;
}
const SPEC_BUILDS = 'outfit:built on Spec', SPEC_BUILDS_KEPT = 64;

// Spec's outfit body (cached by Spec's glTF) and the garments built on it, kept with the caller's cache: a garment is
// built there once for every item that needs it (the check that an item is what its recipe builds, what a tail is
// built over, and an item prepared with its recipe's bones). → { body, memo } | { refused }
function specBuilds(specModel, cache) {
  let body = outfitBodies.get(specModel.json);
  if (!body) {
    try { body = outfitBody(specModel); } catch (e) { return { refused: `Spec's body could not be read for outfits: ${e.message}` }; }
    outfitBodies.set(specModel.json, body);
  }
  if (body.meshWorld) return { refused: 'Spec\'s body mesh is not in bind space' };
  let kept = cache.get(SPEC_BUILDS);
  if (!kept || kept.body !== body) { kept = { body, memo: new Map() }; cache.set(SPEC_BUILDS, kept); }
  // (a session that changes an outfit many times builds many garments: the kept ones start again past this many)
  if (kept.memo.size > SPEC_BUILDS_KEPT) kept.memo.clear();
  return kept;
}

/**
 * What lies over other clothes and is built over the ones worn under it (FITTING.md §5.8 rule 7): an accessory that
 * is built again from its recipe (closet/fit.js `rebuilds`: an apron, a tie, a bow, a belt), a pinned item whose
 * recipe has a layer (a tail: it comes out through the cloth on the hips and lies outside it), an outer garment (a
 * jacket, a robe), a skirt (over the top tucked into it) and a top worn out (over the skirt or the trousers under
 * it) and a top made to go over a top (over the tops under it, VRMX-A D49). Not one the character switched the automatic fit off for. Not an accessory or a pinned item adjusted by
 * hand: those stay as written. An outer garment, a skirt or a top adjusted by hand is still built so: it is
 * Spec-fitted, and a Spec-fitted item's hand adjustment is made after its fit (VRMX-A §7.5).
 */
const liesOver = (it) => {
  if (it.fitting?.auto === false) return false;
  const r = it.recipe.recipe, pin = it.manifest?.kind === 'pin';
  if (!pin && (r.family === 'outer' || r.family === 'skirt' || (r.family === 'top' && (r.values?.tuck === 'out' || r.values?.overTop === 'yes')))) return specFits(it.manifest, it.fitting);
  if (it.fitting?.adjust) return false;
  return rebuilds(it.manifest, it.fitting) || (pin && layerOf(r.family, r.style) !== null);
};

// The lowest layer a worn garment that keeps no recipe could be worn in, by its slot (VRMX-A §7.2): of such a
// garment nothing is known but its model, so what could lie over it is not built over the others either (it would
// be built as though that garment were not there, which is worse than as it was made). Hair, shoes, gloves and
// accessories are under nothing here.
const SLOT_LAYER = Object.freeze({ inner: 0.25, legwear: 1, socks: 1, bottoms: 1, tops: 1, onepiece: 2, outer: 4 });
// One in `tops` or `bottoms` whose manifest says `layer` 1 or more is worn over a top: a corset, or a skirt sewn to one
// (VRMX-W W59). It lies over tops, skirts, trousers and dresses, and under what is worn over those.
const OVER_TOP_LAYER = 3;
const goesOver = (m) => (m?.slot === 'tops' || m?.slot === 'bottoms') && Number.isInteger(m.layer) && m.layer > 0;
const bareLayer = (m) => (goesOver(m) ? OVER_TOP_LAYER : SLOT_LAYER[m?.slot]);
/** Why an item that lies over other clothes is left as it was made while a garment with no recipe is worn. */
export const HELD_BY_UNREAD = 'worn with a garment that keeps no recipe, which could lie under it';

/**
 * How the worn items lie over each other (FITTING.md §5.8 rule 7). items: [{ id, manifest, fitting, recipe }] in the
 * order worn, `recipe` each item's outfit recipe document or null. Only the items that keep a recipe of this builder
 * count: of an item without one nothing is known but its model.
 *
 * For each: the worn items it is worn over (by the outfit's layers, outfit/layers.js wornOver; among items of one
 * layer the one put on later is over the other), the build it is drawn as (outfit/layers.js buildKey: one that lies
 * over other clothes is built over those worn under it as they are drawn, any other as its own document says), and
 * whether that is another build than the one it was made as (`apart`). While a worn garment that keeps no recipe
 * could lie under one (by its slot: legwear, socks, bottoms and tops under all of them, a one-piece under what lies over a
 * dress, an outer garment under another and under a tail), that one is left as it was made (`held`, where it would
 * have been built otherwise). Nothing is built here.
 * An apron or a robe swings as it was made to (outfit/layers.js swingOf: as the dress or skirt it was made over), but not
 * over one that does not swing; where the dress or skirt now under it swings otherwise, `swings` says so ({ made, under }).
 * opts.overMesh (default true; VRMX-W W53): an outer garment, an accessory, a skirt or a top made to go over a top is
 * built over the mesh of such a garment instead (`meshes`: their ids); false: held too.
 * A top over a skirt or trousers that keep no recipe is built out over them, in whatever order they were put on, and one
 * made to go over a top over a dress that keeps none (W57a): such cloth can't be made to go over the top; and what lies
 * under that cloth, on the legs, is then not over the top either, whatever their order (W57b). A tail stays held. opts.refused: the ids of the items
 * whose recipe does not build their model, which count as keeping none (W53a).
 * `bare`: the garments without a recipe that lie over ones with a recipe, and which: those are cleared of them where they
 * are drawn (W57; clearedOver).
 * → { rows: [{ id, doc, lies, meshes, unmade, over: [row indices], under, swing, swings, key, made, apart, held }], byId: Map(id → row), bare: Map(id → [ids]) }
 */
export function wornPlan(items, { overMesh = true, refused = null } = {}) {
  const known = (it) => it.recipe?.format === RECIPE_FORMAT && !!it.recipe.recipe && it.recipe.builder === OUTFIT_BUILDER_VERSION;
  const reads = (it) => known(it) && !refused?.has(it.id);
  // (in the order put on, as made, where the closet says it: the avatar merges worn items by layer, which would move a
  // top over a top, of layer 1, after trousers worn with it, VRMX-A D49)
  const worn = (items || []).filter(known).map((it, i) => [it, Number.isFinite(it.order) ? it.order : i]).sort((a, b) => a[1] - b[1]).map(([it]) => it);
  // the lowest layer a worn garment the plan cannot read could be in: what is in that layer or over it is held
  let unread = Infinity;
  for (const it of items || []) if (!reads(it) && it.manifest?.kind !== 'pin') unread = Math.min(unread, bareLayer(it.manifest) ?? Infinity);
  // (a garment whose recipe does not build its model still counts by it among footwear, socks and leg garments, whose
  // order is rule 9's and not W53's: trousers so refused went unseen, and a boot under them was left on its bones)
  const R = worn.map((it) => it.recipe.recipe), nine = (r) => ['footwear', 'socks', 'legs'].includes(r.family);
  const skirted = overMesh && (items || []).some((it) => !reads(it) && (it.manifest?.slot === 'onepiece' || it.manifest?.type === 'skirt'));
  const over = wornOver(R, { skirt: skirted }).map((o, k) => (nine(R[k]) ? o : o.filter((j) => reads(worn[j]))));
  const place = new Map((items || []).map((it, i) => [it.id, Number.isFinite(it.order) ? it.order : i]));
  const bare = !overMesh ? [] : (items || []).filter((it) => !reads(it) && it.manifest?.kind !== 'pin' && SLOT_LAYER[it.manifest?.slot] !== undefined).map((it) => ({ id: it.id, slot: it.manifest.slot, layer: bareLayer(it.manifest), over: goesOver(it.manifest), at: place.get(it.id), it }));
  // what a top hangs out over, for it can't be made to go over the top (W57a); not one made to be worn over it (W59)
  const outOver = (r, u) => r.family === 'top' && ((u.slot === 'bottoms' && (!u.over || isOverTop(r))) || (u.slot === 'onepiece' && isOverTop(r)));
  // what such cloth lies over does not lie over the top that hangs out over it (W57b): by layer and list socks and tights
  // named after a T-shirt are over it, so boots over them were too, the trousers were not cleared of the boots, and
  // half of a boot stood outside them
  R.forEach((r, k) => { if (r.family !== 'top') for (const u of bare) if (liesUnder(u.it, r)) over[k] = over[k].filter((j) => !outOver(R[j], u)); });
  // the garments without a recipe that row k is built over, or null where it is held as it was made (W53e)
  const meshesOf = (k) => {
    const r = R[k], L = layerOfRecipe(r) ?? 0, top = r.family === 'top', at = place.get(worn[k].id);
    const under = bare.filter((u) => u.layer < L || outOver(r, u) || (u.layer === L && (u.at < at || (top && isOverTop(r) && u.slot === 'tops'))));
    if (!under.length) return [];
    if (worn[k].manifest?.kind === 'pin' || !(['outer', 'skirt', 'apron', 'wrap', 'neckwear'].includes(r.family) || (top && (isOverTop(r) || under.some((u) => outOver(r, u)))))) return null;
    return under.map((u) => u.id);
  };
  const hangsOut = (it, k) => R[k].family === 'top' && it.manifest?.kind !== 'pin' && specFits(it.manifest, it.fitting) && bare.some((u) => outOver(R[k], u));
  // footwear, and a leg garment over footwear, lie over the worn items under them by §5.8 rule 9 (an order of their
  // own, outfit/layers.js wornOver), in the same way: built over them as they are drawn
  const ordered = (it, k) => {
    if (it.fitting?.auto === false || it.manifest?.kind === 'pin') return false;
    const f = R[k].family;
    if (f === 'footwear') return !it.fitting?.adjust && over[k].length > 0;
    // (and leggings, not tights, over socks: made apart they go round the skin alone, closer than a thick sock, which
    // came through them; built over the socks they draw as made together. AB-D-0328)
    return f === 'legs' && specFits(it.manifest, it.fitting) && over[k].some((j) => R[j].family === 'footwear' || (R[j].family === 'socks' && R[k].style === 'leggings' && !isTights(R[k])));
  };
  // a sock made over a leg garment that, worn, lies over it (rule 9: socks under a leg garment worn over footwear) is
  // not drawn as made, shaped round that leg garment, but built over what it is worn over: as made it went round the
  // trousers, and the boot and the trousers built over it stood out by up to 77 mm
  const overLegs = new Set(); R.forEach((r, j) => { if (r.family === 'legs') for (const i of over[j]) overLegs.add(i); });
  const unmade = (it, k) => R[k].family === 'socks' && overLegs.has(k) && it.manifest?.kind !== 'pin' && it.fitting?.auto !== false && !it.fitting?.adjust && (it.recipe.build?.over || []).some((o) => o?.family === 'legs');
  const rows = worn.map((it, k) => ({ id: it.id, doc: it.recipe, lies: (reads(it) && (liesOver(it) || hangsOut(it, k))) || ordered(it, k) || unmade(it, k), unmade: unmade(it, k), over: over[k], meshes: [], under: 0, swing: undefined, swings: null, key: null, made: madeKey(it.recipe), apart: false, held: false }));
  const keyOf = (k) => {
    const r = rows[k];
    if (r.key !== null) return r.key;
    if (!r.lies) return (r.key = r.made);
    let under = underOf([...r.over.map((j) => R[j]), R[k]]).at(-1);
    // how far it swings: as it was made to, since its bones are the ones it was made with. Where the cloth now under
    // it swings otherwise, the two part in a walk: said (`swings`), and the build is another one than the outfit's
    const own = buildValues(R[k]).swing ?? 0;
    const madeAs = swingOf([...(r.doc.build?.over || []), R[k]]).at(-1), wornAs = swingOf([...r.over.map((j) => R[j]), R[k]]).at(-1);
    // over cloth that does not swing it does not either, as when the two are made together: it keeps its bones, and none
    // of its cloth hangs from them (measured: a swinging robe over a still, wide dress let up to a fifth of it through)
    const as = wornAs === 0 ? 0 : madeAs, parted = (as ?? own) !== (wornAs ?? own);
    const meshes = overMesh ? meshesOf(k) : [];
    // (over a mesh that may be a skirt, whose flare nothing says: as wide as it was made to go over)
    if (meshes?.some((id) => ['bottoms', 'onepiece'].includes(bare.find((u) => u.id === id).slot))) under = Math.max(under, r.doc.build?.under ?? 0);
    const key = buildKey(R[k], under, r.over.map(keyOf)) + (meshes?.length ? `|mesh ${meshes.join(' ')}` : '') + (parted ? `|swing ${as ?? own}` : '');
    if (overMesh ? meshes === null : layerOfRecipe(R[k]) >= unread) {
      // as it was made (and, of what is built again on a changed body, over what it was made over)
      r.lies = false; r.held = key !== r.made;
      return (r.key = r.made);
    }
    r.meshes = meshes; r.under = under; r.key = key; r.swing = as;
    if (parted) r.swings = { made: as ?? own, under: wornAs ?? own };
    r.apart = r.key !== r.made;
    return r.key;
  };
  rows.forEach((r, k) => keyOf(k));
  const byId = new Map(rows.map((r) => [r.id, r])), clears = new Map();
  // (in the order they lie: what is over an outer garment, or under it, is not asked of a top before)
  for (const u of [...bare].sort((a, b) => a.layer - b.layer || a.at - b.at)) {
    if (!specFits(u.it.manifest, u.it.fitting)) continue;
    const list = rows.filter((r, k) => liesUnder(u.it, R[k]) && !reachesDown(r, u.id, byId, rows, clears)).map((r) => r.id);
    if (list.length) clears.set(u.id, list);
  }
  return { rows, byId, bare: clears };
}

/**
 * Which garments with a recipe a garment without one lies over, by its slot (W57). A top hangs out over trousers; a skirt
 * is built over it (W53c), and a skirt, trousers and a dress go over what is on the legs, footwear too. Not what is worn
 * beside it or in its opening: gloves, a tie, a hat, a tail.
 */
const OVER_LEGS = ['inner', 'legs', 'socks', 'footwear', 'wrap/leg'];
const LIES_UNDER = Object.freeze({ tops: ['inner', 'legs'], bottoms: OVER_LEGS, onepiece: OVER_LEGS, outer: ['inner', 'legs', 'top', 'skirt', 'dress', 'apron', 'wrap/leg', 'wrap/arm', 'wrap/waist'] });
// (one worn over a top lies over everything a jacket does, but a jacket; a top made to go over a top hangs over it)
const UNDER_OVER_TOP = ['inner', 'legs', 'top', 'skirt', 'dress', 'wrap/leg'];
const liesUnder = (it, r) => (goesOver(it.manifest) ? (isOverTop(r) ? [] : it.manifest.slot === 'bottoms' ? [...UNDER_OVER_TOP, 'socks', 'footwear'] : UNDER_OVER_TOP) : LIES_UNDER[it.manifest.slot] || []).some((f) => f === r.family || f === `${r.family}/${r.style}`);
// is this row built over that garment, itself or through others? (then the garment is not cleared of it)
function reachesDown(row, id, byId, rows, clears, seen = new Set()) {
  if (seen.has(row.id)) return false;
  seen.add(row.id);
  if (row.meshes.includes(id)) return true;
  const next = [...row.over.map((j) => rows[j]), ...row.meshes.flatMap((m) => (clears.get(m) || []).map((x) => byId.get(x)))];
  return next.some((r) => reachesDown(r, id, byId, rows, clears, seen));
}

/**
 * The ids of the worn items that are drawn otherwise than they were made, on a body left as Spec's too: built over
 * other clothes than they were made over (wornPlan's `apart`), or known by their mesh and cleared of those under them (`bare`).
 */
export const wornApart = (items, opts) => { const p = wornPlan(items, opts); return [...p.rows.filter((r) => r.apart).map((r) => r.id), ...p.bare.keys()]; };

// A worn item as it is drawn: one that lies over other clothes, built over the worn items under it as they are drawn
// (rule 7); any other, as its own document builds it. onSpec: on Spec's body whatever the body is (a pinned item is
// built there and follows its bone from there); otherwise on the body being fitted.
function wornBuild(ctx, row, onSpec = false) {
  const on = onSpec ? null : ctx.on, memo = onSpec ? ctx.onSpec : ctx.memo;
  if (!row.lies) return buildRecipe(ctx.body, row.doc, on, memo);
  // (a mesh is known by where it is fitted now, which the row's key does not say: this memo outlives a draw)
  const key = row.key + meshKeys(ctx, row), had = memo.get(key);
  if (had) return had;
  const inner = [...row.over.map((j) => wornBuild(ctx, ctx.plan.rows[j], onSpec)), ...row.meshes.map((id) => ctx.meshes(id).garment)];
  const g = makeGarment(ctx.body, row.doc.recipe, { under: row.under, swing: row.swing, inner, on });
  memo.set(key, g);
  return g;
}

// the fitted places of every mesh a row is built over, its own and those under the rows it lies over, as text
const meshKeys = (ctx, row) => row.meshes.map((id) => `|${id}:${ctx.meshes(id).hash}`).join('') + row.over.map((j) => (ctx.plan.rows[j].lies ? meshKeys(ctx, ctx.plan.rows[j]) : '')).join('');

// the worn garments whose recipe does not build their model (W53a), by id. One whose bones alone differ is not one
function unbuilt(items, json, bin, specModel, cache) {
  const out = new Set(), kept = specBuilds(specModel, cache);
  if (kept.refused) return out;
  for (const it of items) {
    if (it.recipe?.format !== RECIPE_FORMAT || !it.recipe.recipe || it.recipe.builder !== OUTFIT_BUILDER_VERSION || it.manifest?.kind === 'pin' || SLOT_LAYER[it.manifest?.slot] === undefined) continue;
    const g = itemGeometry(json, bin, it.id);
    if (!g) continue;
    const f = recipeFrame(it, g, kept.body, cache, kept.memo);
    if (f.refused && !f.bones) out.add(it.id);
  }
  return out;
}

// what is built over a mesh is fitted after that mesh is, whatever its slot: a skirt after the top worn into it
function afterMeshes(order, plan) {
  const out = [], waiting = [...order], due = new Set(order.map((o) => o.it.id));
  const needs = (id, seen = new Set()) => {
    if (seen.has(id)) return [];
    seen.add(id);
    const r = plan.byId.get(id), next = r ? r.over.map((j) => plan.rows[j].id) : plan.bare.get(id) || [];
    return [...(r ? r.meshes : next), ...next.flatMap((x) => needs(x, seen)), ...(r ? r.meshes.flatMap((x) => needs(x, seen)) : [])];
  };
  while (waiting.length) {
    const k = Math.max(0, waiting.findIndex((o) => needs(o.it.id).every((id) => !due.has(id))));
    const [o] = waiting.splice(k, 1);
    due.delete(o.it.id); out.push(o);
  }
  return out;
}

/**
 * The worn garments known only by their mesh, as makeGarment's `inner` takes them (VRMX-W W53b, W53d): each where its
 * own fit puts it on this body, before any hand adjustment, its cloth of middling thickness. On a body left as Spec's
 * it is as written; one that is not Spec-fitted is where its bones carry it. → (id) → { garment, hash }
 */
function wornMeshes(items, json, bin, sk, out, body) {
  const had = new Map(), ofBody = new Set(body.skinJoints);
  return (id) => {
    if (had.has(id)) return had.get(id);
    const it = items.find((x) => x.id === id), g = it && itemGeometry(json, bin, id);
    if (!g) throw new Error(`no mesh to build over (${id})`);
    let pos = out.items.find((r) => r.id === id)?.fitted?.pos || g.pos;
    if (!sk.identity) {
      const rec = out.items.find((r) => r.id === id);
      if (!rec && specFits(it.manifest, it.fitting)) throw new Error(`the garment under it is not fitted yet (${id})`);
      pos = rec?.fitted?.pos;
      if (!pos) {
        pos = new Float32Array(g.n * 3);
        for (let i = 0; i < g.n; i++) { const { M, t } = blendK(sk.Kof, g.nodes, g.weights, i * 4), p = apply3(M, [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]); for (let c = 0; c < 3; c++) pos[i * 3 + c] = p[c] + t[c]; }
      }
    }
    // whether any of its cloth hangs from bones of its own (a robe or an apron over a skirt that does not swing is still)
    const swings = g.nodes.some((n, i) => g.weights[i] > 0 && !ofBody.has(n));
    const garment = { mesh: true, swings, cloth: 0.5, parts: [{ name: 'mesh', count: g.n, position: pos, normal: vertexNormals(pos, g.tris), index: g.tris }] };
    const m = { garment, hash: `${hashFloats(pos)}${swings ? ' swings' : ''}` };
    had.set(id, m);
    return m;
  };
}

/**
 * A worn garment as it is drawn on this body, for what is cleared over it: where its fit put it, or where its bones carry
 * it. → { parts, cloth (its thickness, on the recipe's scale), reach } | null
 */
function drawnAt(id, items, json, bin, sk, out, plan, ctx, cache) {
  const g = itemGeometry(json, bin, id), r = plan.byId.get(id)?.doc.recipe;
  if (!g || !r) return null;
  let pos = out.items.find((x) => x.id === id)?.fitted?.pos;
  if (!pos) pos = sk.identity ? g.pos : skinPositions(sk.Kof, g.pos, g.nodes, g.weights);
  // what is worn out over whatever lies over its garment is not under it: a hood (outfit/clear.js)
  const f = buildValues(r).hood ? recipeFrame(items.find((x) => x.id === id), g, ctx.body, cache, ctx.onSpec) : null, outs = (f?.map || []).map((m, k) => (f.built.parts[m.k].out ? g.parts[k] : null)).filter(Boolean);
  const normal = vertexNormals(pos, g.tris), parts = g.parts.filter((p) => !outs.includes(p)).map((p) => {
    const index = []; for (let t = 0; t < g.tris.length; t += 3) if (g.tris[t] >= p.offset && g.tris[t] < p.offset + p.n) index.push(g.tris[t] - p.offset, g.tris[t + 1] - p.offset, g.tris[t + 2] - p.offset);
    return { name: 'mesh', count: p.n, position: pos.slice(p.offset * 3, (p.offset + p.n) * 3), normal: normal.slice(p.offset * 3, (p.offset + p.n) * 3), index };
  });
  // (a shoe's toe is not under the trousers that end over it)
  return { parts, cloth: buildValues(r).thickness ?? 0.3, reach: r.family === 'footwear' ? SHOE_REACH : Infinity };
}
const SHOE_REACH = 0.045;

/**
 * The boots under a leg garment that keeps no recipe, drawn close on the leg where it hides them (W57c; outfit/shaft.js),
 * before that garment is cleared of them. r: its fit. Not a boot whose automatic fit is switched off: it is as made.
 * Only a boot that is fitted by now, or is not fitted at all, is where it will be drawn.
 */
function shaftsUnder(it, g, r, over, items, json, bin, sk, out, plan, ctx) {
  if ((it.manifest.slot !== 'bottoms' && it.manifest.slot !== 'onepiece') || it.manifest.type === 'skirt') return;
  let cloth = null;
  for (const id of over) {
    const boot = items.find((x) => x.id === id), recipe = plan.byId.get(id)?.doc.recipe;
    if (recipe?.family !== 'footwear' || boot.fitting?.auto === false) continue;
    const b = itemGeometry(json, bin, id), rec = out.items.find((x) => x.id === id);
    if (!b || !rec) continue;
    const at = rec.fitted?.pos || (sk.identity ? b.pos : skinPositions(sk.Kof, b.pos, b.nodes, b.weights));
    cloth ||= { position: r.pos, normal: vertexNormals(r.pos, g.tris), index: g.tris };
    const pos = shaftUnder(ctx.on || ctx.body, at, b.tris, cloth);
    if (!pos) continue;
    rec.shaftUnder = it.id;
    rec.fitted = { pos, tris: b.tris };
    // back into Spec's bind space, each vertex by the skinning it is drawn with
    for (const p of b.parts) {
      const had = out.accessors.get(p.acc), entry = had || { item: id, pos: b.pos.slice(p.offset * 3, (p.offset + p.n) * 3), normalAcc: p.normalAcc, normals: null, targets: new Map() };
      const nodes = entry.skin?.nodes || b.nodes.subarray(p.offset * 4, (p.offset + p.n) * 4), weights = entry.skin?.weights || b.weights.subarray(p.offset * 4, (p.offset + p.n) * 4);
      for (let i = 0; i < p.n; i++) {
        const k = (p.offset + i) * 3, d = [pos[k] - at[k], pos[k + 1] - at[k + 1], pos[k + 2] - at[k + 2]];
        if (!d[0] && !d[1] && !d[2]) continue;
        const v = apply3(inv3(blendK(sk.Kof, nodes, weights, i * 4).M), d);
        for (let c = 0; c < 3; c++) entry.pos[i * 3 + c] += v[c];
      }
      if (!had) out.accessors.set(p.acc, entry);
    }
  }
}

/**
 * A garment that keeps no recipe, cleared of the clothes under it that keep theirs (VRMX-W W57; FITTING.md §5.8 rule 7):
 * its fitted cloth pushed out of them (outfit/clearmesh.js), of middling thickness as W53d has it. r: its fit ({ pos,
 * normals }), blends: its own skinning. Kept in the cache for the same cloth over the same clothes.
 * → { pos, normals, at (which vertices moved), moved, most } | null, nothing under it being in its way
 */
function clearedOver(it, g, r, blends, under, ctx, cache) {
  const inner = under.filter(Boolean), key = `cleared:${it.id}`, now = [r.pos, ...inner.flatMap((u) => u.parts.map((p) => p.position))].map(hashFloats).join(), had = cache.get(key);
  if (had?.now === now) return had.out;
  // its normals where it now is
  const normal = r.normals ? Float32Array.from(r.normals) : new Float32Array(g.n * 3);
  if (!r.normals) for (let i = 0; i < g.n; i++) {
    const q = g.normals ? apply3(transpose3(inv3(blends[i].M)), [g.normals[i * 3], g.normals[i * 3 + 1], g.normals[i * 3 + 2]]) : [0, 1, 0], l = hypot(q[0], q[1], q[2]) || 1;
    for (let c = 0; c < 3; c++) normal[i * 3 + c] = q[c] / l;
  }
  const part = { name: 'mesh', count: g.n, position: Float32Array.from(r.pos), normal, index: g.tris };
  const legs = it.manifest.slot === 'bottoms' && it.manifest.type !== 'skirt';
  const { moved, most } = inner.length ? clearMesh(ctx.on || ctx.body, [part], inner, 0.5, { sewn: { legs } }) : { moved: 0, most: 0 };
  const at = new Uint8Array(g.n);
  if (moved) for (let i = 0; i < g.n; i++) if (Math.abs(part.position[i * 3] - r.pos[i * 3]) + Math.abs(part.position[i * 3 + 1] - r.pos[i * 3 + 1]) + Math.abs(part.position[i * 3 + 2] - r.pos[i * 3 + 2]) > 1e-6) at[i] = 1;
  const res = moved ? { pos: part.position, normals: part.normal, at, moved, most } : null;
  cache.set(key, { now, out: res });
  return res;
}

const IDENT16 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * A pinned item's meshes in a merged model (unskinned, directly under the bone it follows, marked
 * extras.vrmxaFit.item), as itemGeometry gives a skinned item's, each vertex wholly on that bone. null when it has
 * none, or when a mesh is not where the item was made: under another bone, or moved by a state (VRMXW §8), so its
 * vertices are not in Spec's bind space.
 */
function pinGeometry(json, bin, it) {
  const bone = humanBones(json)[it.manifest?.attach?.bone];
  if (bone == null) return null;
  const par = parents(json.nodes || []), parts = [], byAcc = new Map();
  let ok = true;
  (json.nodes || []).forEach((node, ni) => {
    if (node.mesh == null || node.skin != null || node.extras?.vrmxaFit?.item !== it.id) return;
    const W = worldMatrix(json.nodes, ni, par);
    if (par.get(ni) !== bone || !W.every((v, k) => Math.abs(v - IDENT16[k]) < 1e-5)) { ok = false; return; }
    for (const prim of json.meshes[node.mesh].primitives || []) {
      const a = prim.attributes || {};
      if (a.POSITION == null) continue;
      let part = byAcc.get(a.POSITION);
      if (!part) {
        const pos = readAccessor(json, bin, a.POSITION);
        part = { acc: a.POSITION, normalAcc: a.NORMAL ?? null, n: pos.length / 3, pos: Float32Array.from(pos), tris: [], targets: [], node: ni };
        byAcc.set(a.POSITION, part);
        parts.push(part);
      }
      if (prim.indices != null) for (const v of readAccessor(json, bin, prim.indices)) part.tris.push(v);
      else for (let i = 0; i < part.n; i++) part.tris.push(i);
    }
  });
  if (!ok || !parts.length) return null;
  let total = 0;
  for (const p of parts) { p.offset = total; total += p.n; }
  const pos = new Float32Array(total * 3), nodes = new Int32Array(total * 4), weights = new Float32Array(total * 4), tris = [];
  const normals = new Float32Array(total * 3);
  let hasNormals = true;
  for (const p of parts) {
    pos.set(p.pos, p.offset * 3);
    for (let i = 0; i < p.n; i++) { nodes[(p.offset + i) * 4] = bone; weights[(p.offset + i) * 4] = 1; }
    for (const t of p.tris) tris.push(t + p.offset);
    if (p.normalAcc != null) normals.set(readAccessor(json, bin, p.normalAcc), p.offset * 3); else hasNormals = false;
  }
  return { parts, pos, zones: new Float32Array(total * 6), nodes, weights, tris: Int32Array.from(tris), normals: hasNormals ? normals : null, targets: [], targetAccs: [], n: total, pin: true, bone };
}

// a recipe document's garment, built on `body` (cut there) and, with `on`, grown on that body: as outfit/item.js
// rebuildFromDocument, over what it was built over. asBefore: a sock over a leg garment as it was built before its sole
// was kept (outfit/build.js makeGarment)
function buildRecipe(body, doc, on, memo = null, asBefore = false) {
  const over = doc.build?.over || [];
  if (asBefore) return buildOutfit(body, [...over, doc.recipe], { on, [AS_BEFORE]: asBefore }).at(-1);
  if (!over.length) {
    const key = memo ? JSON.stringify([doc.recipe, doc.build?.under ?? 0, []]) : null;
    const had = memo?.get(key);
    if (had) return had;
    const g = makeGarment(body, doc.recipe, { under: doc.build?.under ?? 0, on });
    if (memo) memo.set(key, g);
    return g;
  }
  // (only the garments it lies over in the order of now: one that lies over it cannot change it)
  const list = [...over, doc.recipe], under = wornOver(list).at(-1);
  return buildOutfit(body, list.filter((r, i) => i === list.length - 1 || under.includes(i)), { on, memo }).at(-1);
}

const close = (a, b, tol) => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > tol) return false; return true; };

/**
 * Which built part each of an item's vertex lists is (FITTING.md §5.8): the item's model is what its recipe builds on
 * Spec, part for part, a lined part twice (the lining, the same vertices with its normals turned); and its own bones
 * are the ones its recipe builds. The build and the parts are kept in the cache, under the item's id, its positions
 * and its recipe: nothing else is, since nothing else is covered by that key. The bones are read at every call (an
 * item of the same id, mesh and recipe may come with other bones, and the merged model's nodes are numbered by
 * what else is worn). → { built, map: [{ k, lining }], covered, own } | { refused } | { refused, bones: true, built,
 * map } (its mesh is its recipe's and its bones are not)
 */
function recipeFrame(it, g, body, cache, memo = null) {
  const doc = it.recipe;
  const key = `recipe:${it.id}:${hashFloats(g.pos)}:${hashText(JSON.stringify(doc))}`;
  let f = cache.get(key);
  if (!f) { f = meshFrame(g, doc, body, memo); cache.set(key, f); }
  if (f.refused) return f;
  const b = ownBones(g, f.built, f.map, body);
  if (b.refused) return { refused: b.refused, bones: true, built: f.built, map: f.map };
  f.own = b.own;
  return f;
}

// the part of recipeFrame its cache key covers: the build on Spec, and which built part each vertex list is
function meshFrame(g, doc, body, memo) {
  let f;
  if (doc?.format !== RECIPE_FORMAT || !doc.recipe) f = { refused: 'its recipe is not an outfit recipe document' };
  else if (doc.builder !== OUTFIT_BUILDER_VERSION) f = { refused: `made by outfit builder ${doc.builder ?? '?'}; this is ${OUTFIT_BUILDER_VERSION}` };
  else {
    let built = null;
    try { built = buildRecipe(body, doc, null, memo); } catch (e) { f = { refused: `its recipe does not build: ${e.message}` }; }
    const mapOn = (b0) => {
      const map = [];
      for (const p of g.parts) {
        const k = b0.parts.findIndex((b) => b.count === p.n && close(b.position, p.pos, 1e-5));
        if (k < 0) return null;
        const nrm = g.normals, b = b0.parts[k];
        let dot = 0;
        if (nrm) for (let i = 0; i < Math.min(p.n, 32) * 3; i++) dot += nrm[p.offset * 3 + i] * b.normal[i];
        map.push({ k, lining: dot < 0 });
      }
      return map;
    };
    if (built) {
      const map = mapOn(built);
      f = map ? { built, map, covered: null } : { refused: 'its model is not what its recipe builds on Spec' };
      // a sock made over a leg garment before its sole was kept (FITTING.md §5.8 rule 9): its model is what this builder
      // built then, its sole pushed down by the leg garment's hem; known as that, it is drawn from the build of now
      // (and a leg garment made over socks, which the 1.0 built without the edge rule: the socks' top pushed it out)
      // (and a top or an outer garment made over a top before the edge rule over a top, VRMX-A D49)
      const overOf = (fam) => (doc.build?.over || []).some((o) => o?.family === fam);
      const f0 = doc.recipe.family;
      // (and one made over a skirt before what hangs over it was cleared on its own, outfit/clear.js clearHung)
      const eras = [];
      if (overOf('skirt') || overOf('dress')) eras.push(BEFORE_HANG);
      if ((f0 === 'socks' && overOf('legs')) || (f0 === 'legs' && overOf('socks')) || ((f0 === 'top' || f0 === 'outer') && overOf('top'))) eras.push(true);
      if (!map) for (const era of eras) {
        let then = null;
        try { then = buildRecipe(body, doc, null, null, era); } catch { then = null; }
        const was = then && then.parts.length === built.parts.length && !then.parts.some((p, k) => p.count !== built.parts[k].count) ? mapOn(then) : null;
        if (was) { f = { built, map: was, covered: null, asBefore: true }; break; }
      }
    }
  }
  return f;
}

// An item's own bones (a skirt's chains, outfit/swing.js) against the ones its recipe builds, each where it builds
// it, and the nodes that follow the legs. → { own: Map(the recipe's bone → the item's node for it) } | { refused }
function ownBones(g, built, map, body) {
  const J = body.skinJoints.length, bones = built.rig?.bones || [], used = new Set();
  for (const { k } of map) { const b = built.parts[k]; for (let i = 0; i < b.joints.length; i++) if (b.weights[i] > 0 && b.joints[i] >= J) used.add(b.joints[i] - J); }
  const own = new Map();
  for (const k of used) {
    const o = bones[k] && g.own?.get(bones[k].name);
    if (!o || Math.abs(o.at[0] - bones[k].at[0]) > 1e-4 || Math.abs(o.at[1] - bones[k].at[1]) > 1e-4 || Math.abs(o.at[2] - bones[k].at[2]) > 1e-4) return { refused: 'its own bones are not the ones its recipe builds' };
    own.set(k, o.node);
  }
  if ((g.own?.size || 0) !== used.size) return { refused: 'it has bones of its own that its recipe does not build' };
  // (and the nodes that follow the legs are the recipe's: the same bones, by the same share of their turn)
  const fol = bones.filter((b) => b.follow);
  if (fol.length !== (g.follow?.size || 0) || fol.some((b) => { const o = g.follow.get(b.name); return !o || o.bone !== b.follow.bone || Math.abs(o.weight - b.follow.weight) > 1e-5; })) return { refused: 'its own bones do not follow the legs as its recipe builds them' };
  return { own };
}

const rigged = new WeakMap(); // an item's model bytes → what recipeRig found for them: { body, doc, out }

/**
 * A worn item whose own bones are not the ones its recipe builds, prepared with its recipe's (FITTING.md §5.8): where
 * its mesh is what its recipe builds on Spec, part for part, its model is written again as the builder writes the
 * garment now (the mesh, the bones, the weights, the springs, the colliders and what follows the legs), in the item's
 * own look (its materials, textures, pictures and UVs as they are). The item's file is not changed: this is what is
 * worn in its place. So an item made before a chain's plan changed is still built for the body and over what is
 * worn, as one made now is.
 *
 * item: as readItem gives it; doc: its recipe document (outfit/item.js recipeOfItem); specModel: Spec's glTF
 * ({ json, bin }); cache: the caller's fit cache (the builds on Spec are kept there, for the fit that follows).
 * → null (it is worn as it is: its bones are its recipe's, or it is not an item this is done for) |
 *   { model (model.glb's bytes), rig ({ humanBones }, for its manifest), why (what was found of its own bones) }
 */
export function recipeRig(item, doc, specModel, cache = new Map()) {
  const m = item?.manifest;
  if (!m || m.kind !== 'worn' || !specModel || doc?.format !== RECIPE_FORMAT || !doc.recipe || doc.builder !== OUTFIT_BUILDER_VERSION) return null;
  const bytes = item.entries?.get(m.model?.file || 'model.glb');
  if (!bytes) return null;
  const kept = specBuilds(specModel, cache);
  if (kept.refused) return null;
  // (found once for a model's bytes, while its manifest and its recipe are the ones it was found for)
  const text = `${m.name}:${JSON.stringify(m.rig?.humanBones || {})}:${JSON.stringify(doc)}`, had = rigged.get(bytes);
  if (had && had.body === kept.body && had.doc === text) return had.out;
  const out = rigFor(m, bytes, doc, specModel, kept, cache);
  rigged.set(bytes, { body: kept.body, doc: text, out });
  return out;
}

function rigFor(m, bytes, doc, specModel, kept, cache) {
  const { json, bin } = parseGlb(bytes);
  const human = new Set(Object.values(m.rig?.humanBones || {}));
  // nothing could differ where it has no bones of its own and nothing in its recipe swings: no build is spent on it
  const hasOwn = (json.skins || []).some((s) => (s.joints || []).some((n) => !human.has(n)));
  if (!hasOwn && !mayHaveBones(doc.recipe, doc.build?.over || [])) return null;
  const g = itemGeometry(json, bin, null, { rig: m.rig?.humanBones || {}, all: true });
  if (!g) return null;
  const f = recipeFrame({ id: m.id, recipe: doc }, g, kept.body, cache, kept.memo);
  if (!f.bones) return null;
  // each built part's primitives in the item's model: its cloth, and its lining (the same vertices, turned)
  const prims = new Map();
  for (const mesh of json.meshes || []) for (const p of mesh.primitives || []) {
    const q = g.parts.findIndex((x) => x.acc === p.attributes?.POSITION && x.normalAcc === (p.attributes?.NORMAL ?? null));
    if (q < 0) continue;
    const key = `${f.map[q].k}:${f.map[q].lining}`;
    if (prims.has(key)) return null; // two of its vertex lists are the same built part: not a model this writer made
    prims.set(key, p);
  }
  if (prims.size !== g.parts.length) return null;
  // (under the name it was written under, which names its node and its colliders: read back from its mesh's)
  const name = garmentNameOf(json.meshes?.[0]?.name) || m.name;
  if (!name) return null;
  try {
    const made = garmentModel(specModel, kept.body, f.built, doc.recipe, { name, lookOf: { json, bin, prim: (k, lining) => prims.get(`${k}:${lining}`) || null } });
    if (made.kind !== 'worn') return null;
    // (and it must have used every part the item has: a model with a part its recipe no longer builds is left as it is)
    const again = parseGlb(made.glb).json, count = (again.meshes || []).reduce((n, x) => n + (x.primitives || []).length, 0);
    if (count !== prims.size) return null;
    return { model: made.glb, rig: made.rig, why: f.refused };
  } catch { return null; }
}

/**
 * Fit one item by building it again from its recipe on this body (FITTING.md §5.8): the garment is cut as on Spec, so
 * it keeps the item's vertices, triangles, UVs and (on Spec) positions, and is grown, swept and cleared over what it was
 * built over on the reshaped body. Its positions go back into Spec's bind space through the skinning of the weights it
 * was built with (the body's under it, `entry.skin`; with `weights` false, the item's own). Fills `rec` and the result's
 * accessors. → null when it was fitted, or why not (it then takes Spec-fit)
 *
 * What lies over other clothes (wornPlan) is built over the worn items under it where they are not the ones it was
 * made over (rule 7), on Spec's body too. A pinned item is built on Spec and follows its bone from there, as every
 * pinned item does. Where that gives another mesh, the item is fitted as it was made (`rec.recipe.asMade` says why).
 */
function fitByRecipe(it, g, sk, ctx, cache, { weights, checks, verdict, spec, target, out, rec }) {
  const t0 = now();
  const frame = recipeFrame(it, g, ctx.body, cache, ctx.onSpec);
  if (frame.refused) return frame.refused;
  // (an older sock or leg garment known by the build of then is drawn from the build of now: not one adjusted by hand,
  // or not fitted; an older top or outer garment over a top is, as it was built again before, its adjustment after)
  const sockOrLegs = ['socks', 'legs'].includes(it.recipe?.recipe?.family);
  if (frame.asBefore && ((sockOrLegs && it.fitting?.adjust) || it.fitting?.auto === false)) return sockOrLegs ? 'made by an earlier builder over socks or a leg garment, and fitted by hand' : 'made by an earlier builder over a top or a skirt, and not fitted';
  const same = (b) => b.parts.length === frame.built.parts.length && !b.parts.some((p, k) => p.count !== frame.built.parts[k].count);
  const row = ctx.plan.byId.get(it.id);
  let built = frame.built, worn = false, asMade = row?.held ? HELD_BY_UNREAD : null;
  if (row?.apart) {
    try {
      const w = wornBuild(ctx, row, !!g.pin);
      if (same(w)) { built = w; worn = true; } else asMade = 'its recipe builds another mesh over what is worn';
    } catch (e) { asMade = `its recipe does not build over what is worn: ${e.message}`; }
  }
  // (a pinned item is only here to be built over what is worn: otherwise it is as written)
  if (g.pin && !worn) return asMade || 'worn over what it was made over';
  if (!worn && !sk.identity) {
    try { built = buildRecipe(ctx.body, it.recipe, ctx.on, ctx.memo); } catch (e) { return `its recipe does not build on this body: ${e.message}`; }
    if (!same(built)) return 'its recipe builds another mesh on this body';
  }
  // built in Spec's own space: on Spec's body, or a pinned item (which its bone carries from there)
  const inSpec = sk.identity || !!g.pin;
  const R = g.pin && !sk.identity ? pinMove(sk, g.bone) : null;
  const n = g.n;
  const fitted = new Float32Array(n * 3), pre = new Float32Array(n * 3), preN = g.normals ? new Float32Array(n * 3) : null;
  const nodes = new Int32Array(n * 4), wts = new Float32Array(n * 4);
  const joints = ctx.body.skinJoints;
  // (its own bones on this body are the ones it has on Spec: a part's joints past the body skin's)
  if (weights && !g.pin) for (const { k } of frame.map) { const b = built.parts[k]; for (let i = 0; i < b.joints.length; i++) if (b.weights[i] > 0 && b.joints[i] >= joints.length && !frame.own.has(b.joints[i] - joints.length)) return 'its recipe builds other bones on this body'; }
  g.parts.forEach((p, q) => {
    const { k, lining } = frame.map[q];
    const b = built.parts[k], s = lining ? -1 : 1;
    fitted.set(b.position, p.offset * 3);
    for (let i = 0; i < p.n * 4; i++) {
      const o = p.offset * 4 + i;
      // (a joint past the body skin's is one of the garment's own bones: the item's own node for it)
      if (weights && !g.pin) { const j = b.joints[i]; nodes[o] = j < joints.length || b.weights[i] === 0 ? joints[Math.min(j, joints.length - 1)] : frame.own.get(j - joints.length); wts[o] = b.weights[i]; } else { nodes[o] = g.nodes[o]; wts[o] = g.weights[o]; }
    }
    for (let i = 0; i < p.n; i++) {
      const v = (p.offset + i) * 3;
      if (inSpec && !worn && !frame.asBefore) {
        // as written
        pre[v] = g.pos[v]; pre[v + 1] = g.pos[v + 1]; pre[v + 2] = g.pos[v + 2];
        if (preN) { preN[v] = g.normals[v]; preN[v + 1] = g.normals[v + 1]; preN[v + 2] = g.normals[v + 2]; }
        continue;
      }
      if (inSpec) {
        // as built over what is worn, in Spec's space already
        pre[v] = b.position[i * 3]; pre[v + 1] = b.position[i * 3 + 1]; pre[v + 2] = b.position[i * 3 + 2];
        if (preN) { preN[v] = s * b.normal[i * 3]; preN[v + 1] = s * b.normal[i * 3 + 1]; preN[v + 2] = s * b.normal[i * 3 + 2]; }
        // (where its bone carries it on this body, for what is fitted over it and the checks)
        if (R) { const x = pre[v], y = pre[v + 1], z = pre[v + 2]; fitted[v] = R[0] * x + R[4] * y + R[8] * z + R[12]; fitted[v + 1] = R[1] * x + R[5] * y + R[9] * z + R[13]; fitted[v + 2] = R[2] * x + R[6] * y + R[10] * z + R[14]; }
        continue;
      }
      const { M, t } = blendK(sk.Kof, nodes, wts, (p.offset + i) * 4);
      const x = apply3(inv3(M), [b.position[i * 3] - t[0], b.position[i * 3 + 1] - t[1], b.position[i * 3 + 2] - t[2]]);
      pre[v] = x[0]; pre[v + 1] = x[1]; pre[v + 2] = x[2];
      if (preN) {
        const m = apply3(transpose3(M), [s * b.normal[i * 3], s * b.normal[i * 3 + 1], s * b.normal[i * 3 + 2]]);
        const l = hypot(m[0], m[1], m[2]) || 1;
        preN[v] = m[0] / l; preN[v + 1] = m[1] / l; preN[v + 2] = m[2] / l;
      }
    }
  });
  for (const p of g.parts) {
    const entry = { item: it.id, pos: pre.slice(p.offset * 3, (p.offset + p.n) * 3), normalAcc: p.normalAcc, normals: preN ? preN.slice(p.offset * 3, (p.offset + p.n) * 3) : null, targets: new Map() };
    if (weights && !g.pin) entry.skin = { nodes: nodes.slice(p.offset * 4, (p.offset + p.n) * 4), weights: wts.slice(p.offset * 4, (p.offset + p.n) * 4) };
    out.accessors.set(p.acc, entry);
  }
  const ms = now() - t0;
  rec.method = 'recipe';
  rec.recipe = { builder: it.recipe.builder, ms: Math.round(ms * 10) / 10, cleared: built.cleared || null };
  // what it was built over, where that is not what it was made over (rule 7); or why it is as it was made
  if (worn) rec.recipe.over = [...row.over.map((j) => ctx.plan.rows[j].id), ...row.meshes];
  if (asMade) rec.recipe.asMade = asMade;
  // it swings as it was made to, and the cloth now under it otherwise: the two part in a walk
  if (row?.swings) rec.recipe.swings = row.swings;
  rec.stats = { ms, vertices: n, pushed: 0, warnings: [] };
  rec.fitted = { pos: fitted, tris: g.tris };
  if (g.pin) return null;
  if (checks) rec.bind = { pre, own: pre, tris: g.tris, ownSkin: { nodes, weights: wts }, bodySkin: null };
  if (verdict) {
    // the skin it covers on Spec, vertex for vertex the edited body's
    const covered = frame.covered ||= skinCover(spec, [makeSurface(g.pos, g.tris, { cell: 0.02 })]);
    const th = sk.identity ? { share: 0 } : skinThrough(target, [makeSurface(fitted, g.tris, { cell: 0.02 })], { covered: target.skin.verts.length === spec.skin.verts.length ? covered : null });
    rec.verdict = fitVerdict({ through: th.share, girthRatios: {}, pushedShare: 0, easeRms: 0, estimatedShare: 0, estimated: target.estimated, hemsDs: 0, hemsMm: 0, ms: Math.round(ms * 10) / 10 });
  }
  return null;
}

// FNV-1a over a string: the cache key of a recipe document
function hashText(t) {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16);
}

const SEG_OF = ['torso', 'armL', 'armR', 'legL', 'legR'];
/**
 * The item's own spring chains (VRMC_springBone springs whose first joint is one of its skins' own bones)
 * and the girth ratio at each root's station, target over Spec (FITTING.md §5.6): their stiffness, gravity
 * and hit radius are scaled by it. → [{ spring (index), node (root), name, ratio }]
 */
function springRatios(json, g, spec, target) {
  const springs = json.extensions?.VRMC_springBone?.springs || [];
  const hb = humanBones(json);
  const human = new Set(Object.values(hb));
  const boneOfNode = new Map(Object.entries(hb).map(([b, n]) => [n, b]));
  const par = parents(json.nodes || []);
  const own = new Set();
  for (let i = 0; i < g.nodes.length; i++) if (g.weights[i] > 1e-6 && !human.has(g.nodes[i])) own.add(g.nodes[i]);
  // a chain's bones may carry no weight themselves (its root above the weighted ones): take their descendants' too
  const out = [];
  springs.forEach((sp, k) => {
    const root = sp.joints?.[0]?.node;
    if (root == null || human.has(root)) return;
    const chain = (sp.joints || []).map((j) => j.node);
    if (!chain.some((n) => own.has(n))) return;
    let bone = null;
    for (let n = par.get(root); n != null; n = par.get(n)) if (boneOfNode.has(n)) { bone = boneOfNode.get(n); break; }
    const z = bone ? ZONE_INDEX[zoneOfBone(bone)] : null;
    if (z == null || z > 4) return;
    const a = spec.segments[SEG_OF[z]], b = target.segments[SEG_OF[z]];
    if (!a || !b) return;
    const w = worldMatrix(json.nodes, root, par);
    const p = [w[12], w[13], w[14]];
    const h = a.axis.kind === 'y' ? p[1] : a.axis.tOf(p);
    const s = sOf(a, h);
    const ga = girthAt(a, s), gb = girthAt(b, s);
    if (!(ga > 0 && gb > 0)) return;
    out.push({ spring: k, node: root, name: json.nodes[root].name || null, ratio: Math.round((gb / ga) * 1e4) / 1e4 });
  });
  return out;
}

/**
 * Skin through cloth on the fitted body, for every worn Spec-fitted item together (§8). On a body made
 * from Spec (result.target's skin is Spec's, vertex for vertex) the covered skin is what the same items
 * cover on Spec; pass `specCovered` (skinCoverWorn on the unedited result) to reuse it.
 */
export function skinThroughWorn(result, { covered = null, ...opts } = {}) {
  const garments = result.items.filter((r) => r.fitted).map((r) => makeSurface(r.fitted.pos, r.fitted.tris, { cell: 0.02 }));
  if (!garments.length || !result.target) return null;
  return skinThrough(result.target, garments, { covered, ...opts });
}

/** The skin the worn Spec-fitted items cover (on result.target's body). → Uint8Array */
export function skinCoverWorn(result, opts) {
  const garments = result.items.filter((r) => r.fitted).map((r) => makeSurface(r.fitted.pos, r.fitted.tris, { cell: 0.02 }));
  return garments.length && result.target ? skinCover(result.target, garments, opts) : null;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
