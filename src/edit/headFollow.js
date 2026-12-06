// The hair piece following the head's shape (VRMXW §7, the `head` method: "follows its size and its shape";
// EDITS.md §3.5). DOM-free: browsers and Node.
//
// The hair is made on Spec. When Face Shape changes the head (a picked shape, its tunes), the face and body skin
// move along rays from the head's centre by the ratio of the new head to Spec's (headShape.js headField); this
// moves the hair piece by the same field, so it keeps the gap to the scalp it had on Spec. Measured on two
// hairstyles over 13 head edits (vrmx-studio Docs/plans/AVATAR-EDITOR-SPIKE-1-HAIR-FIT.md): without it, up to 63 %
// of the hair within 10 mm of the scalp went under the skin, by up to 16 mm; with it, under 1 %.
//
// What moves, all in the model's rest space (Spec's, before the body is baked, so the body bake carries it on):
//   • the piece's vertices: each at its rest position (its skin's joints × inverse binds, blended), moved;
//   • the piece's own joints (its spring chains): each moved where its rest position goes, its rotation and
//     scale kept, so a chain starts where the hair now starts;
//   • the piece's skins: their inverse binds made the inverses of the joints' new rest matrices, so the moved
//     vertices are where the skin puts them at rest;
//   • the piece's colliders: each centre (and a capsule's tail) moved, its radius scaled by how the field
//     stretches the sphere around it.
// The item itself is never changed (CLOSET C1): only the drawn avatar is. headFollowPlan works out the changes;
// bakeAvatar writes them into the file (writeHeadFollow) and the live view applies them to the loaded model.
//
// measuredHeadField is the same move for a head not made by the sliders: the wearer's head is scanned the way
// Spec's is, from Spec's head centre, and the field is the ratio of the two scans (the spike's "measured scan",
// which matched the sliders' own field within 0.2 mm p95). It is offered for heads in Spec's frame; a head moved
// by body edits or another model's head needs the scan in the head bone's frame (not done here).

import { readAccessor } from '../glb.js';
import { parents, worldMatrix, invert, multiply, localMatrix, transformPoint } from '../math.js';
import { HAIR_MARK } from './merge.js';
import { movePoint, scanHead } from './headShape.js';

const FACE_SKIN = /(^|_)Face_\d+_SKIN/i;
const BODY_SKIN = /(^|_)Body_\d+_SKIN/i;

/**
 * The parts of a merged model that belong to its hair piece (merge.js marks the piece's materials with
 * extras[HAIR_MARK] = mark): its mesh nodes, its own joints (those of its skins and its springs that are neither
 * humanoid bones nor joints of any other mesh's skin), and the colliders its springs use.
 * → { meshNodes: [node], joints: [node] (parents first), colliders: [index] }
 */
export function pieceParts(json, mark = 'piece') {
  const marked = new Set((json.materials || []).map((m, i) => (m?.extras?.[HAIR_MARK] === mark ? i : -1)).filter((i) => i >= 0));
  const meshNodes = [];
  (json.nodes || []).forEach((n, i) => {
    if (n.mesh != null && json.meshes?.[n.mesh]?.primitives?.some((p) => marked.has(p.material))) meshNodes.push(i);
  });
  const own = new Set(meshNodes);
  const human = new Set(Object.values(json.extensions?.VRMC_vrm?.humanoid?.humanBones || {}).map((b) => b.node));
  const others = new Set();
  (json.nodes || []).forEach((n, i) => { if (n.mesh != null && n.skin != null && !own.has(i)) for (const j of json.skins[n.skin]?.joints || []) others.add(j); });
  const mine = (j) => Number.isInteger(j) && !human.has(j) && !others.has(j);
  const joints = new Set();
  for (const i of meshNodes) { const s = json.nodes[i].skin; if (s != null) for (const j of json.skins[s]?.joints || []) if (mine(j)) joints.add(j); }
  const sb = json.extensions?.VRMC_springBone;
  const springs = (sb?.springs || []).filter((s) => (s.joints || []).some((j) => joints.has(j.node)));
  for (const s of springs) for (const j of s.joints || []) if (mine(j.node)) joints.add(j.node);
  const colliders = new Set();
  for (const s of springs) for (const g of s.colliderGroups || []) for (const c of sb.colliderGroups?.[g]?.colliders || []) colliders.add(c);
  const par = parents(json.nodes);
  const depth = (i) => { let d = 0; for (let p = par.get(i); p !== undefined && d < 512; p = par.get(p)) d++; return d; };
  return { meshNodes, joints: [...joints].sort((a, b) => depth(a) - depth(b) || a - b), colliders: [...colliders].sort((a, b) => a - b) };
}

// 14 directions: the axes and the cube's corners
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z].map((v) => v / Math.sqrt(3)))))];
const axisScale = (m) => (Math.hypot(m[0], m[1], m[2]) + Math.hypot(m[4], m[5], m[6]) + Math.hypot(m[8], m[9], m[10])) / 3;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * What following the head moves, for a field (headField's, or measuredHeadField's). null when there is nothing to
 * move (no field, no piece). → { nodes: Map(node → { translation } | { matrix }), skins: Map(skin → Float32Array of
 * 16 × joints), positions: Map(POSITION accessor → Float32Array), colliders: Map(index → shape) }
 */
export function headFollowPlan(json, bin, field, parts = pieceParts(json)) {
  if (!field || !parts?.meshNodes?.length) return null;
  const nodes = json.nodes;
  const par = parents(nodes);
  const oldW = new Map();
  const W = (i) => { if (!oldW.has(i)) oldW.set(i, worldMatrix(nodes, i, par)); return oldW.get(i); };
  const move = (p) => movePoint(field, p);

  // the piece's joints, parents first: each to where its rest position goes, rotation and scale kept
  const moved = new Map(); // node → new world matrix
  const planNodes = new Map();
  const newW = (i) => {
    if (moved.has(i)) return moved.get(i);
    const p = par.get(i);
    if (p === undefined) return W(i);
    // a node under a moved one is carried by it
    let under = false;
    for (let q = p; q !== undefined; q = par.get(q)) if (moved.has(q)) { under = true; break; }
    return under ? multiply(newW(p), localMatrix(nodes[i])) : W(i);
  };
  for (const j of parts.joints) {
    const w = W(j).slice();
    const [x, y, z] = move([w[12], w[13], w[14]]);
    const pw = par.has(j) ? newW(par.get(j)) : null;
    w[12] = x; w[13] = y; w[14] = z;
    moved.set(j, w);
    const local = pw ? multiply(invert(pw), w) : w;
    const n = nodes[j];
    if (Array.isArray(n.matrix) && n.matrix.length === 16) {
      const m = n.matrix.slice();
      m[12] = local[12]; m[13] = local[13]; m[14] = local[14];
      planNodes.set(j, { matrix: m });
    } else planNodes.set(j, { translation: [local[12], local[13], local[14]] });
  }

  // skins: the inverses of the joints' new rest matrices, so the skin puts the moved vertices where they are
  const skins = new Map();
  for (const i of parts.meshNodes) {
    const s = nodes[i].skin;
    if (s == null || skins.has(s)) continue;
    const joints = json.skins[s].joints;
    const out = new Float32Array(joints.length * 16);
    joints.forEach((j, k) => out.set(invert(newW(j)) || IDENTITY16, k * 16));
    skins.set(s, out);
  }

  // vertices: each at its rest position, moved, and written in the new bind space
  const positions = new Map();
  for (const i of parts.meshNodes) {
    const n = nodes[i];
    const skin = n.skin != null ? json.skins[n.skin] : null;
    let bind = null; // per joint: world × inverse bind (old)
    if (skin) {
      const ibm = skin.inverseBindMatrices != null ? readAccessor(json, bin, skin.inverseBindMatrices) : null;
      bind = skin.joints.map((j, k) => multiply(W(j), ibm ? Array.from(ibm.slice(k * 16, k * 16 + 16)) : IDENTITY16));
    }
    const nodeInv = skin ? null : invert(newW(i));
    for (const p of json.meshes[n.mesh].primitives) {
      const a = p.attributes?.POSITION;
      if (a == null || positions.has(a)) continue;
      const pos = readAccessor(json, bin, a);
      const J = skin && p.attributes.JOINTS_0 != null ? readAccessor(json, bin, p.attributes.JOINTS_0) : null;
      const Wt = skin && p.attributes.WEIGHTS_0 != null ? readAccessor(json, bin, p.attributes.WEIGHTS_0) : null;
      const out = new Float32Array(pos.length);
      for (let v = 0; v < pos.length / 3; v++) {
        const q = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
        let rest;
        if (J) {
          rest = [0, 0, 0]; let ws = 0;
          for (let k = 0; k < 4; k++) {
            const w = Wt[v * 4 + k];
            if (!(w > 0)) continue;
            const r = transformPoint(bind[J[v * 4 + k]], q);
            rest[0] += r[0] * w; rest[1] += r[1] * w; rest[2] += r[2] * w; ws += w;
          }
          rest = ws > 0 ? rest.map((c) => c / ws) : transformPoint(W(i), q);
        } else rest = transformPoint(W(i), q);
        const m = move(rest);
        // skinned: the new bind is the identity at rest (new world × its inverse); a plain mesh: back into its node
        const o = J ? m : transformPoint(nodeInv, m);
        out[v * 3] = o[0]; out[v * 3 + 1] = o[1]; out[v * 3 + 2] = o[2];
      }
      positions.set(a, out);
    }
  }

  // colliders: the centre (and tail) moved, the radius scaled by how the field stretches the sphere around it
  const colliders = new Map();
  const cs = json.extensions?.VRMC_springBone?.colliders || [];
  for (const c of parts.colliders) {
    const col = cs[c];
    const shape = col?.shape;
    if (!shape || !Number.isInteger(col.node)) continue;
    const w0 = W(col.node), w1 = newW(col.node), inv1 = invert(w1);
    const end = (local, radius) => {
      const centre = transformPoint(w0, local || [0, 0, 0]);
      const r = radius * axisScale(w0);
      const mc = move(centre);
      let s = 0;
      for (const d of DIRS) s += dist(move([centre[0] + d[0] * r, centre[1] + d[1] * r, centre[2] + d[2] * r]), mc);
      return { at: transformPoint(inv1, mc), ratio: r > 1e-9 ? s / DIRS.length / r : 1 };
    };
    if (shape.sphere) {
      const e = end(shape.sphere.offset, shape.sphere.radius ?? 0);
      colliders.set(c, { sphere: { ...shape.sphere, offset: e.at, radius: (shape.sphere.radius ?? 0) * e.ratio } });
    } else if (shape.capsule) {
      const a = end(shape.capsule.offset, shape.capsule.radius ?? 0), b = end(shape.capsule.tail, shape.capsule.radius ?? 0);
      colliders.set(c, { capsule: { ...shape.capsule, offset: a.at, tail: b.at, radius: (shape.capsule.radius ?? 0) * (a.ratio + b.ratio) / 2 } });
    }
  }
  return { nodes: planNodes, skins, positions, colliders };
}
const IDENTITY16 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const round = (v) => Math.round(v * 1e7) / 1e7;

/**
 * Write a plan into a model, in place: new accessors for the moved positions and inverse binds (the old ones are left
 * for any other user), the joints' transforms, the colliders' shapes. appendView(bin, bytes, target) → [bin, view].
 * → the new bin
 */
export function writeHeadFollow(json, bin, plan, appendView) {
  if (!plan) return bin;
  const addAccessor = (data, type, target, minMax) => {
    let view;
    [bin, view] = appendView(bin, new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target);
    const acc = { bufferView: view, componentType: 5126, count: data.length / (type === 'MAT4' ? 16 : 3), type };
    if (minMax) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i++) { const k = i % 3; if (data[i] < min[k]) min[k] = data[i]; if (data[i] > max[k]) max[k] = data[i]; }
      acc.min = min; acc.max = max;
    }
    json.accessors.push(acc);
    return json.accessors.length - 1;
  };
  const posMap = new Map();
  for (const [a, data] of plan.positions) posMap.set(a, addAccessor(data, 'VEC3', 34962, true));
  for (const m of json.meshes || []) for (const p of m.primitives || []) if (posMap.has(p.attributes?.POSITION)) p.attributes.POSITION = posMap.get(p.attributes.POSITION);
  for (const [s, data] of plan.skins) json.skins[s].inverseBindMatrices = addAccessor(data, 'MAT4', undefined, false);
  for (const [i, t] of plan.nodes) {
    if (t.matrix) json.nodes[i].matrix = t.matrix.map(round);
    else json.nodes[i].translation = t.translation.map(round);
  }
  const cs = json.extensions?.VRMC_springBone?.colliders || [];
  for (const [c, shape] of plan.colliders) {
    const s = JSON.parse(JSON.stringify(shape));
    for (const k of ['sphere', 'capsule']) if (s[k]) {
      if (s[k].offset) s[k].offset = s[k].offset.map(round);
      if (s[k].tail) s[k].tail = s[k].tail.map(round);
      s[k].radius = round(s[k].radius);
    }
    cs[c].shape = s;
  }
  return bin;
}

/**
 * The measured form (a head not made by the Face Shape sliders, in Spec's frame): the wearer's head scanned as
 * Spec's is (headShape.js scanHead), from Spec's head centre, and the field the ratio of the two scans.
 * base: Spec's face landmarks (face.js faceLandmarks, with its `head` scan); json/bin: the wearer, at rest in the
 * same frame. → a field for headFollowPlan, or null without a head scan
 */
export function measuredHeadField(base, json, bin) {
  if (!base?.head) return null;
  const trisOf = (re) => {
    const out = [];
    for (const m of json.meshes || []) for (const p of m.primitives || []) {
      if (p.indices == null || !re.test(json.materials?.[p.material]?.name || '')) continue;
      const pos = readAccessor(json, bin, p.attributes.POSITION), idx = readAccessor(json, bin, p.indices);
      const at = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
      for (let k = 0; k + 2 < idx.length; k += 3) out.push([at(idx[k]), at(idx[k + 1]), at(idx[k + 2])]);
    }
    return out;
  };
  const reach = 2.4 * base.d, cy = base.mid[1] + 0.34 * base.d;
  const near = (t) => t.every((q) => Math.abs(q[1] - cy) < reach && Math.abs(q[0] - base.mid[0]) < reach);
  const scanned = scanHead({ mid: base.mid, d: base.d, fwd: base.fwd }, trisOf(FACE_SKIN), trisOf(BODY_SKIN).filter(near));
  const R = base.head.R;
  const K = new Float32Array(R.length);
  for (let k = 0; k < K.length; k++) K[k] = R[k] > 1e-6 && Number.isFinite(scanned.R[k]) ? scanned.R[k] / R[k] : 1;
  return { head: base.head, K };
}
