// The body an outfit is built on: a VRM 1.0's body skin in its bind (T) pose, read straight from the glTF, with
// what the shell and lathe builders need from it. Every shell vertex starts on a body vertex (or on a point between
// two), so it keeps that vertex's weights and atlas UVs and moves with the skin.
//
// Plain typed arrays, no three.js. Sums are kept in Float32Array where a three.js reading keeps them, so the numbers
// match one: on Spec, every value agreed with a dump of one to its 7 decimals; test/outfit-build.test.mjs checks a
// sample of it.

import { parseGlb, readAccessor } from '../glb.js';
import { parents, worldMatrix } from '../math.js';
import { humanBones } from '../measure/meshRead.js';

/** The body regions a vertex's weight is split into. */
export const BODY_REGIONS = Object.freeze(['torso', 'shoulder', 'neck', 'head', 'arm', 'hand', 'leg', 'foot']);

const REGION = {
  hips: 'torso', spine: 'torso', chest: 'torso', upperChest: 'torso',
  leftShoulder: 'shoulder', rightShoulder: 'shoulder', neck: 'neck',
  head: 'head', leftEye: 'head', rightEye: 'head', jaw: 'head',
  leftUpperArm: 'arm', leftLowerArm: 'arm', rightUpperArm: 'arm', rightLowerArm: 'arm',
  leftHand: 'hand', rightHand: 'hand',
  leftUpperLeg: 'leg', leftLowerLeg: 'leg', rightUpperLeg: 'leg', rightLowerLeg: 'leg',
  leftFoot: 'foot', rightFoot: 'foot', leftToes: 'foot', rightToes: 'foot',
};
const regionOf = (bone) => (!bone ? 'torso' : REGION[bone] ?? (/Thumb|Index|Middle|Ring|Little/.test(bone) ? 'hand' : 'torso'));

const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

// every node in the order a scene-graph walk meets it (each root, then its children, depth first)
function sceneOrder(json) {
  const nodes = json.nodes || [];
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene?.nodes ?? nodes.map((_, i) => i).filter((i) => !parents(nodes).has(i));
  const out = [];
  const walk = (i) => { out.push(i); for (const c of nodes[i].children || []) walk(c); };
  roots.forEach(walk);
  return out;
}

// a weight accessor's values as floats
function weightsOf(json, bin, ai) {
  const a = json.accessors[ai], raw = readAccessor(json, bin, ai);
  if (!a.normalized) return raw;
  const d = a.componentType === 5121 ? 255 : 65535;
  return Float32Array.from(raw, (x) => x / d);
}

/**
 * Read the body. `vrm`: the .vrm's bytes, or { json, bin }. The body is the first skinned primitive (in scene
 * order) whose material is named as a body (VRoid's `…_Body_00_SKIN`), else the skinned primitive with the most
 * vertices. → {
 *   count, pos (Float32Array, bind space), uv, index (Uint32Array), skin ([[joint, weight]] per vertex, joint
 *   indexing the body's skin.joints), skinJoints (node per joint), boneHuman (humanoid bone per joint, the nearest
 *   humanoid ancestor, else hips), boneIndexOfHuman ({ bone: joint }), regionW (count × BODY_REGIONS weights),
 *   weldOf (Int32Array, vertices at the same place to 0.1 mm share one), weldCount, weldNormal (per weld),
 *   joints ({ bone: [x, y, z] } at rest), meshWorld (the body mesh's world matrix, null when identity), headPoints (flat x, y, z: the body's head vertices and every other
 *   vertex of the other skinned meshes), headBox ([min, max]), node, mesh and primitive (where the body is: its node,
 *   its mesh and the primitive inside it), skinIndex }
 */
export function outfitBody(vrm) {
  const { json, bin } = vrm instanceof Uint8Array ? parseGlb(vrm) : vrm;
  if (!json.extensions?.VRMC_vrm) throw new Error('outfits are built on a VRM 1.0 body');
  const nodes = json.nodes || [];
  const par = parents(nodes);
  const human = humanBones(json);
  const humanOfNode = new Map(Object.entries(human).map(([b, n]) => [n, b]));

  // the skinned primitives, in scene order
  const prims = [];
  for (const ni of sceneOrder(json)) {
    const n = nodes[ni];
    if (n.mesh == null || n.skin == null) continue;
    json.meshes[n.mesh].primitives.forEach((p, k) => prims.push({ node: ni, prim: p, k }));
  }
  if (!prims.length) throw new Error('no skinned mesh');
  const isBody = (q) => /body/i.test(json.materials?.[q.prim.material]?.name ?? '') || /^body/i.test(json.meshes[nodes[q.node].mesh].name ?? '');
  const countOf = (q) => json.accessors[q.prim.attributes.POSITION].count;
  const main = prims.find(isBody) ?? prims.reduce((a, b) => (countOf(a) >= countOf(b) ? a : b));
  const W = worldMatrix(nodes, main.node, par);

  // joints and the humanoid bone each one answers to
  const skinDef = json.skins[nodes[main.node].skin];
  const skinJoints = skinDef.joints.slice();
  const boneHuman = skinJoints.map((node) => { for (let n = node; n != null; n = par.get(n)) if (humanOfNode.has(n)) return humanOfNode.get(n); return 'hips'; });
  const boneIndexOfHuman = {};
  skinJoints.forEach((node, j) => { const b = humanOfNode.get(node); if (b) boneIndexOfHuman[b] = j; });
  const joints = {};
  for (const [b, n] of Object.entries(human)) if (n != null && nodes[n]) { const m = worldMatrix(nodes, n, par); joints[b] = [m[12], m[13], m[14]]; }

  // vertices
  const at = main.prim.attributes;
  const P = readAccessor(json, bin, at.POSITION), UV = at.TEXCOORD_0 != null ? readAccessor(json, bin, at.TEXCOORD_0) : null;
  const JN = readAccessor(json, bin, at.JOINTS_0), WT = weightsOf(json, bin, at.WEIGHTS_0);
  const count = P.length / 3, R = BODY_REGIONS.length;
  const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), regionW = new Float32Array(count * R);
  const skin = new Array(count);
  for (let i = 0; i < count; i++) {
    pos.set(apply(W, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), i * 3);
    if (UV) { uv[i * 2] = UV[i * 2]; uv[i * 2 + 1] = UV[i * 2 + 1]; }
    const s = [];
    for (let k = 0; k < 4; k++) {
      const w = WT[i * 4 + k];
      if (!(w > 0)) continue;
      const j = JN[i * 4 + k];
      s.push([j, w]);
      regionW[i * R + BODY_REGIONS.indexOf(regionOf(boneHuman[j]))] += w;
    }
    skin[i] = s;
  }
  const index = Uint32Array.from(readAccessor(json, bin, main.prim.indices));

  // welds, so a seam in the UVs never opens when the shell is offset; normals on the welded surface
  const weldOf = new Int32Array(count), seen = new Map();
  for (let i = 0; i < count; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)}_${Math.round(pos[i * 3 + 1] * 1e4)}_${Math.round(pos[i * 3 + 2] * 1e4)}`;
    let w = seen.get(k);
    if (w === undefined) { w = seen.size; seen.set(k, w); }
    weldOf[i] = w;
  }
  const weldCount = seen.size, weldNormal = new Float32Array(weldCount * 3);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [index[t], index[t + 1], index[t + 2]]) { const q = weldOf[i] * 3; weldNormal[q] += nx; weldNormal[q + 1] += ny; weldNormal[q + 2] += nz; }
  }
  for (let i = 0; i < weldCount; i++) {
    const l = Math.hypot(weldNormal[i * 3], weldNormal[i * 3 + 1], weldNormal[i * 3 + 2]) || 1;
    weldNormal[i * 3] /= l; weldNormal[i * 3 + 1] /= l; weldNormal[i * 3 + 2] /= l;
  }

  // the head's shape, for hats: body vertices mostly on the head, and every other vertex of the other skinned meshes
  const head = [];
  const hr = BODY_REGIONS.indexOf('head');
  for (let i = 0; i < count; i++) if (regionW[i * R + hr] > 0.6) head.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  for (const q of prims) {
    if (q === main) continue;
    const m = worldMatrix(nodes, q.node, par), p = readAccessor(json, bin, q.prim.attributes.POSITION);
    for (let i = 0; i < p.length / 3; i += 2) head.push(...apply(m, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
  }
  if (!head.length) head.push(0, 1.45, 0);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < head.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], head[i + k]); hi[k] = Math.max(hi[k], head[i + k]); }

  return {
    count, pos, uv, index, skin, skinJoints, boneHuman, boneIndexOfHuman, regionW, weldOf, weldCount, weldNormal, joints,
    headPoints: Float64Array.from(head), headBox: [lo, hi], node: main.node, mesh: nodes[main.node].mesh, primitive: main.k, skinIndex: nodes[main.node].skin,
    meshWorld: W.every((x, i) => Math.abs(x - (i % 5 === 0 ? 1 : 0)) < 1e-12) ? null : W,
  };
}

/**
 * A body read by outfitBody, reshaped: every vertex carried by its own skinning (Kof: node → the joint's 4×4 skinning
 * matrix, column-major, from the body's bind space to the reshaped one, as fit/worn.js shapedSkinning gives), the
 * welded normals made again on the new surface, and the joints where the reshaped skeleton puts them. Welds, weights,
 * UVs and regions stay the body's, so a garment cut on the body can be grown on this one (build.js makeGarment's `on`).
 * The head's points, for hats, are carried by the head joint alone. joints: { bone: [x, y, z] } of the reshaped skeleton.
 * → a body of outfitBody's shape (meshWorld must be null: the shell is worked in bind space)
 */
export function shapedOutfitBody(base, { Kof, joints }) {
  if (base.meshWorld) throw new Error('a reshaped outfit body needs the body mesh in bind space (its node has a transform)');
  const n = base.count, pos = new Float32Array(n * 3);
  const M = new Float64Array(16);
  for (let i = 0; i < n; i++) {
    M.fill(0);
    let ws = 0;
    for (const [j, w] of base.skin[i]) { const K = Kof(base.skinJoints[j]); for (let k = 0; k < 16; k++) M[k] += w * K[k]; ws += w; }
    if (ws > 1e-6) for (let k = 0; k < 16; k++) M[k] /= ws; else { M.fill(0); M[0] = M[5] = M[10] = M[15] = 1; }
    const x = base.pos[i * 3], y = base.pos[i * 3 + 1], z = base.pos[i * 3 + 2];
    pos[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
    pos[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    pos[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
  }
  const weldNormal = new Float32Array(base.weldCount * 3), index = base.index;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [index[t], index[t + 1], index[t + 2]]) { const q = base.weldOf[i] * 3; weldNormal[q] += nx; weldNormal[q + 1] += ny; weldNormal[q + 2] += nz; }
  }
  for (let i = 0; i < base.weldCount; i++) {
    const l = Math.hypot(weldNormal[i * 3], weldNormal[i * 3 + 1], weldNormal[i * 3 + 2]) || 1;
    weldNormal[i * 3] /= l; weldNormal[i * 3 + 1] /= l; weldNormal[i * 3 + 2] /= l;
  }
  // the head's points moved as the head joint moves (hats only read them)
  let headPoints = base.headPoints, headBox = base.headBox;
  const head = base.skinJoints[base.boneIndexOfHuman.head];
  if (head != null) {
    const K = Kof(head);
    headPoints = new Float64Array(base.headPoints.length);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < headPoints.length; i += 3) {
      const x = base.headPoints[i], y = base.headPoints[i + 1], z = base.headPoints[i + 2];
      const p = [K[0] * x + K[4] * y + K[8] * z + K[12], K[1] * x + K[5] * y + K[9] * z + K[13], K[2] * x + K[6] * y + K[10] * z + K[14]];
      for (let k = 0; k < 3; k++) { headPoints[i + k] = p[k]; lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    }
    headBox = [lo, hi];
  }
  return { ...base, pos, weldNormal, joints: { ...base.joints, ...joints }, headPoints, headBox };
}

/** A body vertex's weight in one region. */
export const regionWeight = (body, i, region) => body.regionW[i * BODY_REGIONS.length + BODY_REGIONS.indexOf(region)];
