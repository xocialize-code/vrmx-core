// Skin hidden under worn items (VRMXA §5.2, D37; VRMXW §7 fit.hideSkin): the skin texels a worn garment
// covers get alpha 0 in avatar.vrm's skin textures, which are alphaMode MASK, so any VRM app leaves them out.
// Only in avatar.vrm: never in the body used for measuring or fitting. Computed from what the file wears at
// each write and never stored in an item.
//
// The method (the editor-layers trial, measured on Spec in the fixture top: 29.7 % of the body skin covered,
// 23.9 % hidden):
//   - A position map per skin picture: every skin triangle rasterised into its picture, so each texel knows
//     the point of the body it shows and that point's normal; a gutter of 4 texels outside the islands takes
//     the nearest island texel's point, so the texture filter reaching past an island finds the same answer.
//   - A texel is COVERED when a ray from its point, outward along the normal, meets a garment within `out`;
//     failing that, a ray inward meets one within `inward` (skin poking out through cloth); failing that,
//     cloth lies within `near` in any direction and its nearest point is at least `margin` from the garments'
//     open edges (bare skin just past a hem has the hem's edge nearest, and stays).
//   - ROUND HER SHOULDERS, within `shoulder` of an upper arm's joint, cloth up to `reach` away covers as well, if both the
//     skin and that cloth are farther than `sight` from every open edge, and the skin isn't seen from straight ahead or
//     from below, into a wide sleeve. In front of the armpit cloth sewn with her arms out stands 3 to 15 cm off. It folds
//     in when an arm comes down, and until 2026-12-28 a spot of skin came through there. The side of the chest right under
//     the arm looks along the sleeve and meets no cloth for half a metre: it counts as covered if of eight rays round that
//     line, `tilt` aside (a slope), all but `runOn` meet cloth, by the same rule. Everywhere else `out` holds: with a larger
//     one for all, one looked at holes past hems, in a jacket's opening and beside a robe's skirt. `sight` can't be less
//     here either: with 7 cm, or graded by how far off the cloth is, robes showed three to four times the holes.
//   - The garment met first must be skinned, not BLEND, solid around the point (MASK: a 5 × 5 patch of its
//     picture all at or over the cutoff, so lace and cut-outs never hide), not loose (no vertex of the
//     triangle weighs more than 0.2 on a spring joint the skin doesn't use), and not an item that forbids
//     hiding (fit.hideSkin: false). A first hit on any of these refuses: the skin under an open jacket over a
//     forbidding item stays.
//   - Loose cloth covers after all where it lies over the skin (within `over`) and its own swinging edge, a hem, is
//     at least `deep` away: a dress over the hips, which her seat came through at every step (measured 2026-12-26).
//     The thighs further down keep their skin, since a skirt that flies up shows them.
//   - A covered texel is HIDDEN when it is more than `margin` from every open edge of the garments and from
//     every uncovered skin texel: a band of real skin is kept at each opening.
//     Where two materials of one item meet edge to edge the cloth goes on, so that isn't an opening (`openEdges`).
//     Nor is an edge that lies on its own garment: the free edge of a pocket sewn on a front, or a loose piece of a collar.
//     Until 2027-01-01 a band of skin was kept beneath each, amid the cloth, and up to 11 cm² of it came through a shirt beside
//     its pocket as she moved. Two kinds count all the same: cloth that swings, since what lies beneath it then doesn't always, and
//     edges within `bared` of a place where she is bare. A collar that is turned down has no edge where one looks in, at its
//     fold, and it shifts as her arms hang: without the band beside it a sliver of her neck was gone, seen from above.
//     Cloth may all but touch the edge, as a shirt does under a pocket's strip: what lies within EDGE of it counts unless it is among
//     the triangles round the edge.
//   - Covered skin that can be SEEN past an opening stays (within `sight` of an open edge): a hood or a collar stands
//     off the neck, and the ray along the skin's normal meets it all the same. Until 2026-12-26 that strip was left
//     out, and one saw through the neck beside a hood. Asked with depth pictures from 36 sides, `grid` to a cell;
//     what lies within `round` of a place that is seen stays with it. Skin outside the cloth is hidden as before.
//   - Skin that has come OUT through cloth (none over it, cloth right beneath it, within `poke`, facing the same
//     way) is hidden up to the very edge, and three texels round it: what is seen there then is the cloth. Until 2026-12-26 such a spot
//     stayed when it lay within `margin` of a neckline.
//   - CLOTH UNDER OTHER CLOTH, round her shoulders and along her arms: a shirt under a jacket (`UNDER`, `underCloth`). Both
//     fold in at the armpit when an arm comes down, never quite alike, and until 2026-12-29 a patch of the shirt came out in
//     front of the armpit with every step. There a point of a garment counts as covered by the same rule as skin does: a
//     garment worn over it lies out along its normal (or all round that line, or, at her shoulders, right beneath it), away from that
//     garment's open edges, and nobody sees the point past the clothes. Triangles covered at all three corners are left
//     out of avatar.vrm, recorded on that garment's materials as on skin, and an edge that is covered (a T-shirt's
//     sleeve under a jacket's) is no opening for the skin. Skin that looks at what is left out goes with it, however near
//     an opening: it would show in the shirt's place.
//     Nowhere else but under a long coat (next): a shirt under a jacket's hem, or a skirt under an apron, shows as soon as she
//     bends or walks. Giving the two garments weights that fold alike was tried first: what helps a lowered arm brings the shirt
//     out when the arm goes up.
//   - A SKIRT UNDER A LONG COAT (`COAT`, `underCoat`). In a stride the cloth between her legs is sheared until it folds over,
//     in both layers, and where the inside of both faces out the skirt is the one in front: until 2026-12-31 it came out
//     through the coat in stripes, up to 300 cm² of it at a glance. More room between the two doesn't help, and no weights
//     do. So below her hip joints what of a skirt lies under a coat that hangs low behind her is left out too. What stays:
//     what lies near the coat's hem, unless the skirt ends above it all round, and near its upright edges; and under a
//     coat that hangs open, whatever somebody sees past it, a little from below too, and what lies near that. Swinging cloth covers here
//     as well, which it never does for skin: coat and skirt may hang from the same bones. The tail of a shirt
//     in the skirt goes the same way: once the skirt is gone it would be the next to come out. What passes between her legs, such
//     as trousers or briefs, follows them and stays whole.
//   - AS HER ARMS HANG (`HANG`, `comesOut`): the rules above look at her with her arms straight out, as clothes are sewn. When an arm
//     hangs, the cloth in front of the armpit folds in, and skin that lay behind it can stand in front of it. Where a sleeve is
//     short, that skin stayed, since its cloth lies less than `sight` from the cuff: in front of a blouse's puffed sleeves a spot of
//     up to 17 cm² showed with every step until 2026-12-29. So her shoulders and arms are turned as they are when she stands,
//     walks and runs (`HANGING`), and skin that is seen in front of cloth there goes, however near bare skin. Only round her
//     shoulders (`HANG.shoulder`, a little farther than above: on a broad chest it comes out 15 to 15.5 cm from the joint), and only
//     if cloth lies over it with her arms out, both away from openings (`away`, `cuff`). An edge that lies
//     on another garment is no opening here: past a corset's upper edge the blouse goes on (`lies`).
//     Smaller distances for everybody were tried first. They cured the blouse as well, but with raised arms one looked into a
//     T-shirt's sleeves at up to 8 cm² of skin that wasn't there.
//   - Where the skin's UVs put two places of the body in one texel (more than 3 mm apart), it is hidden only
//     when every one of them is covered.
// The positions are the file's rest pose (each joint's world matrix times its inverse bind matrix), so the
// skin and the garments are compared in one space whatever the body edits and the shoes' lift did.

import { parseGlb, buildGlb, readAccessor, bufferViewBytes } from '../glb.js';
import { decodePng, encodePng } from '../edit/png.js';
import { makeSurface, rayTriangle, nearest } from '../fit/geom.js';
import { HAIR_MARK } from '../edit/merge.js';
import { multiply, parents, localMatrix, hypot } from '../math.js';

export const HIDE = Object.freeze({ out: 0.03, reach: 0.2, shoulder: 0.15, tilt: 0.47, runOn: 2, inward: 0.025, near: 0.02, margin: 0.015, poke: 0.006, deep: 0.15, over: 0.06, sight: 0.1, round: 0.004, grid: 0.002, gutter: 4, shared: 0.003, lies: 0.015, bared: 0.06 });
/**
 * Cloth under other cloth, in metres: `shoulder`, how far from an upper arm's joint it is looked for, and `arm`, how far from the
 * line from there to her wrist; `reach`, how far off the cloth over it may lie; `sight`, how far from an opening of that cloth
 * everything stays; `poke`, how far it may have come out through it at her shoulders (on her arms what lies outside stays: a
 * gauntlet over a sleeve); `tilt` and `runOn` as for skin.
 */
export const UNDER = Object.freeze({ shoulder: 0.17, arm: 0.12, reach: 0.12, sight: 0.05, poke: 0.006, tilt: 0.47, runOn: 2 });
/**
 * A skirt under a long coat (above), in metres: `long`, how far below her hip joints a coat hangs at least, and `skirt`,
 * a skirt beneath it (a shirt's tail 10 cm at most); `between`, how near
 * the middle cloth lies that goes between her legs (trousers 1 cm at most, a skirt's folds 3.5 at least); `hem` and `front`, how far
 * from the coat's hem and from its upright edges the skirt stays; `open`, how long those upright edges are together in a coat that
 * hangs open, `ups`, from how far down and up one looks past it, and `near`, how far from what is seen there the skirt stays too;
 * `far`, how far off the coat may hang; `poke`, how far the skirt may have come out through it, and `inside`, the same for
 * a skirt that ends above the coat's hem.
 */
export const COAT = Object.freeze({ long: 0.18, skirt: 0.13, between: 0.02, hem: 0.04, front: 0.05, open: 0.2, ups: Object.freeze([-0.3, 0.3, 0.8]), near: 0.02, far: 0.25, poke: 0.006, inside: 0.03 });
/** Skin that comes out as her arms hang (above), in metres: shoulder: how far from the joint it is looked for (on a broad chest it comes out a little past `HIDE.shoulder`); away: how far from an opening it lies at least, cuff: how far the cloth over it does; behind: how far behind it the cloth is at most that it has come through; rim: what goes with it all round; near: how far from her shoulders the clothes and her body are looked at; lies: how close beneath a garment's edge another one's cloth is at most for that edge to be no opening; grid: a cell of the pictures. */
export const HANG = Object.freeze({ shoulder: 0.17, away: 0.07, cuff: 0.05, behind: 0.02, rim: 0.006, near: 0.4, lies: 0.03, grid: 0.003 });
/**
 * How her arms hang and swing, measured on the idle, walk and run in assets/motions: where the shoulder's bone points and the tangent of
 * half the angle it is turned by about itself, then the same for the upper arm, both from straight out along +X. The other side mirrors it.
 */
export const HANGING = Object.freeze([
  [[0.96, -0.25, 0.1], 0.13, [0.29, -0.95, 0.11], 0.41], // standing
  [[0.91, -0.41, 0.02], 0.12, [0.2, -0.95, -0.24], 0.27], // walking: swung back,
  [[0.97, -0.22, 0.12], 0.12, [0.31, -0.95, 0], 0.27], // beside her,
  [[0.97, -0.1, 0.22], 0.14, [0.35, -0.92, 0.18], 0.32], // and forward
  [[0.97, -0.22, 0], 0.16, [0.27, -0.82, -0.51], 0.32], // running: swung back
]);
const SKIN = /(^|_)(Face|Body)_\d+_SKIN/i;
const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

// ---- the file's rest pose ---------------------------------------------------------------------------------

function worldMatrices(json) {
  const nodes = json.nodes || [];
  const par = parents(nodes);
  const W = new Array(nodes.length);
  const get = (i, depth = 0) => {
    if (W[i]) return W[i];
    const p = par.get(i);
    W[i] = p != null && depth < 256 ? multiply(get(p, depth + 1), localMatrix(nodes[i])) : localMatrix(nodes[i]);
    return W[i];
  };
  nodes.forEach((_, i) => get(i));
  return W;
}

const near1 = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-6);

// a primitive's positions (and normals) at the file's rest pose, with its joints and weights for the loose test
function restPrimitive(json, bin, node, p, W) {
  let pos = readAccessor(json, bin, p.attributes.POSITION);
  let nrm = p.attributes.NORMAL != null ? readAccessor(json, bin, p.attributes.NORMAL) : null;
  const skinned = node.skin != null && p.attributes.JOINTS_0 != null && p.attributes.WEIGHTS_0 != null;
  let J = null, Wt = null, norm = 1;
  if (skinned) {
    J = readAccessor(json, bin, p.attributes.JOINTS_0);
    Wt = readAccessor(json, bin, p.attributes.WEIGHTS_0);
    const wa = json.accessors[p.attributes.WEIGHTS_0];
    norm = wa.normalized ? (wa.componentType === 5121 ? 255 : wa.componentType === 5123 ? 65535 : 1) : 1;
    const skin = json.skins[node.skin];
    const ibm = skin.inverseBindMatrices != null ? readAccessor(json, bin, skin.inverseBindMatrices) : null;
    const K = skin.joints.map((jn, j) => (ibm ? multiply(W[jn], Array.from(ibm.slice(j * 16, j * 16 + 16))) : W[jn]));
    if (!K.every(near1)) {
      const n = pos.length / 3;
      const P = new Float32Array(n * 3), N = nrm ? new Float32Array(n * 3) : null;
      for (let v = 0; v < n; v++) {
        const M = new Float64Array(16);
        let ws = 0;
        for (let k = 0; k < 4; k++) {
          const w = Wt[v * 4 + k] / norm;
          if (!(w > 1e-6)) continue;
          const Kj = K[J[v * 4 + k]];
          for (let i = 0; i < 16; i++) M[i] += w * Kj[i];
          ws += w;
        }
        if (ws < 1e-6) { M[0] = M[5] = M[10] = M[15] = 1; ws = 1; }
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
        P[v * 3] = (M[0] * x + M[4] * y + M[8] * z + M[12]) / ws;
        P[v * 3 + 1] = (M[1] * x + M[5] * y + M[9] * z + M[13]) / ws;
        P[v * 3 + 2] = (M[2] * x + M[6] * y + M[10] * z + M[14]) / ws;
        if (N) {
          const a = nrm[v * 3], b = nrm[v * 3 + 1], c = nrm[v * 3 + 2];
          N[v * 3] = M[0] * a + M[4] * b + M[8] * c; N[v * 3 + 1] = M[1] * a + M[5] * b + M[9] * c; N[v * 3 + 2] = M[2] * a + M[6] * b + M[10] * c;
        }
      }
      pos = P; nrm = N;
    }
  } else if (!near1(W[json.nodes.indexOf(node)] || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])) {
    const M = W[json.nodes.indexOf(node)];
    const n = pos.length / 3, P = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      P[v * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; P[v * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; P[v * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    }
    pos = P;
  }
  const idx = p.indices != null ? readAccessor(json, bin, p.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  return { pos, nrm, idx, skinned, J, Wt, norm, joints: skinned ? json.skins[node.skin].joints : null };
}

const imageOfTexture = (json, t) => (t != null ? json.textures?.[t]?.source ?? null : null);
const baseImage = (json, m) => imageOfTexture(json, m?.pbrMetallicRoughness?.baseColorTexture?.index);

// ---- the skin -------------------------------------------------------------------------------------------

/**
 * The skin of a written avatar, grouped by the picture it shows: the skin materials (VRoid's Face_NN_SKIN and
 * Body_NN_SKIN) that are alphaMode MASK with a PNG base colour. → [{ image, materials, tris: [...] }] and
 * `skipped` (skin materials that can't be hidden, with why)
 */
export function skinOf(json, bin, W = worldMatrices(json)) {
  const byImage = new Map();
  const skipped = [];
  (json.nodes || []).forEach((node) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives || []) {
      const mi = p.material;
      const m = json.materials?.[mi];
      if (!m || !SKIN.test(m.name || '')) continue;
      const img = baseImage(json, m);
      const im = img != null ? json.images?.[img] : null;
      if (m.alphaMode !== 'MASK') { skipped.push({ material: mi, why: 'not alphaMode MASK' }); continue; }
      if (!im || im.bufferView == null || (im.mimeType && im.mimeType !== 'image/png')) { skipped.push({ material: mi, why: 'no PNG base colour in the file' }); continue; }
      if (p.attributes.TEXCOORD_0 == null) { skipped.push({ material: mi, why: 'no UVs' }); continue; }
      const r = restPrimitive(json, bin, node, p, W);
      const uv = readAccessor(json, bin, p.attributes.TEXCOORD_0);
      let g = byImage.get(img);
      if (!g) byImage.set(img, (g = { image: img, materials: new Set(), parts: [] }));
      g.materials.add(mi);
      g.parts.push({ ...r, uv });
    }
  });
  return { skins: [...byImage.values()].map((g) => ({ ...g, materials: [...g.materials].sort((a, b) => a - b) })), skipped };
}

/** Where her upper arms begin, at the file's rest pose: [[x, y, z], …], left then right. */
export const shouldersOf = (json, W = worldMatrices(json)) => ['leftUpperArm', 'rightUpperArm'].map((b) => W[json.extensions?.VRMC_vrm?.humanoid?.humanBones?.[b]?.node]).filter(Boolean).map((m) => [m[12], m[13], m[14]]);

/** The middle between her hip joints at the file's rest pose: [x, y, z], or null. */
export function hipsOf(json, W = worldMatrices(json)) {
  const at = ['leftUpperLeg', 'rightUpperLeg'].map((b) => W[json.extensions?.VRMC_vrm?.humanoid?.humanBones?.[b]?.node]);
  return at.every(Boolean) ? [12, 13, 14].map((k) => (at[0][k] + at[1][k]) / 2) : null;
}

/** The lines of her arms at the file's rest pose: [[from, to], …], shoulder to elbow and elbow to wrist. */
export const armsOf = (json, W = worldMatrices(json)) => ['left', 'right'].flatMap((s) => {
  const at = ['UpperArm', 'LowerArm', 'Hand'].map((b) => W[json.extensions?.VRMC_vrm?.humanoid?.humanBones?.[s + b]?.node]).filter(Boolean).map((m) => [m[12], m[13], m[14]]);
  return at.slice(1).map((b, i) => [at[i], b]);
});

/**
 * Position maps (one per skin picture): each texel's point of the body and normal. → { w, h, pos, nrm,
 * inside (1 in an island, 2 gutter), extra: Map(texel → [x, y, z, nx, ny, nz, …]) for texels the UVs give
 * two places of the body more than `shared` apart,
 * borne: how much of a texel her shoulder and her arm carry, two a texel, where the parts say so (borneBy), else null }
 */
export function positionMap(parts, w, h, { gutter = HIDE.gutter, shared = HIDE.shared } = {}) {
  const pos = new Float32Array(w * h * 3), nrm = new Float32Array(w * h * 3), inside = new Uint8Array(w * h);
  const borne = parts.some((P) => P.borne) ? new Float32Array(w * h * 2) : null;
  const extra = new Map();
  const s2 = shared * shared;
  for (const P of parts) {
    const { idx, uv } = P, V = P.pos, N = P.nrm;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const ax = uv[a * 2] * w, ay = uv[a * 2 + 1] * h, bx = uv[b * 2] * w, by = uv[b * 2 + 1] * h, cx = uv[c * 2] * w, cy = uv[c * 2 + 1] * h;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
        const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue;
        const k = y * w + x;
        const qx = V[a * 3] * l0 + V[b * 3] * l1 + V[c * 3] * l2;
        const qy = V[a * 3 + 1] * l0 + V[b * 3 + 1] * l1 + V[c * 3 + 1] * l2;
        const qz = V[a * 3 + 2] * l0 + V[b * 3 + 2] * l1 + V[c * 3 + 2] * l2;
        let nx = 0, ny = 0, nz = 1;
        if (N) {
          nx = N[a * 3] * l0 + N[b * 3] * l1 + N[c * 3] * l2;
          ny = N[a * 3 + 1] * l0 + N[b * 3 + 1] * l1 + N[c * 3 + 1] * l2;
          nz = N[a * 3 + 2] * l0 + N[b * 3 + 2] * l1 + N[c * 3 + 2] * l2;
        }
        if (inside[k] === 1 && (pos[k * 3] - qx) ** 2 + (pos[k * 3 + 1] - qy) ** 2 + (pos[k * 3 + 2] - qz) ** 2 > s2) {
          let l = extra.get(k);
          if (!l) extra.set(k, (l = []));
          let dup = false;
          for (let i = 0; i < l.length; i += 6) if ((l[i] - qx) ** 2 + (l[i + 1] - qy) ** 2 + (l[i + 2] - qz) ** 2 <= s2) { dup = true; break; }
          if (!dup) l.push(qx, qy, qz, nx, ny, nz);
          continue;
        }
        inside[k] = 1;
        pos[k * 3] = qx; pos[k * 3 + 1] = qy; pos[k * 3 + 2] = qz;
        nrm[k * 3] = nx; nrm[k * 3 + 1] = ny; nrm[k * 3 + 2] = nz;
        if (P.borne) for (let e = 0; e < 2; e++) borne[k * 2 + e] = P.borne[a * 2 + e] * l0 + P.borne[b * 2 + e] * l1 + P.borne[c * 2 + e] * l2;
      }
    }
  }
  // the gutter: texels outside every island, within `gutter` texels of one, take the nearest island texel's point
  let front = [];
  for (let k = 0; k < w * h; k++) if (inside[k] === 1) front.push(k);
  for (let g = 0; g < gutter; g++) {
    const next = [];
    for (const k of front) {
      const x = k % w, y = (k / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (inside[j]) continue;
        inside[j] = 2;
        for (let c = 0; c < 3; c++) { pos[j * 3 + c] = pos[k * 3 + c]; nrm[j * 3 + c] = nrm[k * 3 + c]; }
        if (borne) for (let e = 0; e < 2; e++) borne[j * 2 + e] = borne[k * 2 + e];
        next.push(j);
      }
    }
    front = next;
  }
  return { w, h, pos, nrm, inside, extra, borne };
}

// ---- the garments -------------------------------------------------------------------------------------------

/**
 * The garments of a written avatar: every primitive whose material one of `items` brought.
 * items: [{ id (closet entry id), materials: [material indices], hideSkin (false: forbids hiding) }]
 * → [{ id, refuse, alphaMode, cutoff, skinned, pos, idx, uv, loose, pic, prim (the primitive itself) }]
 */
export function garmentsOf(json, bin, items, W = worldMatrices(json)) {
  const owner = new Map();
  for (const it of items) for (const mi of it.materials || []) owner.set(mi, it);
  // spring joints the garments hang on and the skin doesn't: the skin's own (Spec's bust bones) move skin and
  // cloth together, so a fitted top that takes the body's weights is not loose
  const springNodes = new Set();
  for (const s of json.extensions?.VRMC_springBone?.springs || []) for (const j of s.joints || []) springNodes.add(j.node);
  if (springNodes.size) (json.nodes || []).forEach((node) => {
    if (node.mesh == null || node.skin == null) return;
    for (const p of json.meshes[node.mesh].primitives) {
      if (!SKIN.test(json.materials?.[p.material]?.name || '') || p.attributes.JOINTS_0 == null) continue;
      const J = readAccessor(json, bin, p.attributes.JOINTS_0), Wt = readAccessor(json, bin, p.attributes.WEIGHTS_0);
      const joints = json.skins[node.skin].joints;
      for (let k = 0; k < J.length; k++) if (Wt[k] > 0) springNodes.delete(joints[J[k]]);
    }
  });
  const out = [];
  const pics = new Map();
  (json.nodes || []).forEach((node) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives || []) {
      const it = owner.get(p.material);
      if (!it || p.attributes.POSITION == null) continue;
      const m = json.materials[p.material] || {};
      const r = restPrimitive(json, bin, node, p, W);
      let loose = null;
      if (r.skinned && springNodes.size) {
        const joints = json.skins[node.skin].joints;
        loose = new Uint8Array(r.pos.length / 3);
        for (let v = 0; v < loose.length; v++) {
          let wsum = 0;
          for (let k = 0; k < 4; k++) if (springNodes.has(joints[r.J[v * 4 + k]])) wsum += r.Wt[v * 4 + k] / r.norm;
          loose[v] = wsum > 0.2 ? 1 : 0;
        }
      }
      const alphaMode = m.alphaMode || 'OPAQUE';
      let pic = null;
      const img = baseImage(json, m);
      if (alphaMode === 'MASK' && img != null) {
        if (!pics.has(img)) {
          const im = json.images[img];
          let d = null;
          try { d = im.bufferView != null ? decodePng(bufferViewBytes(json, bin, im.bufferView)) : null; } catch { d = null; }
          pics.set(img, d);
        }
        pic = pics.get(img);
      }
      out.push({
        id: it.id, refuse: it.hideSkin === false, material: p.material, alphaMode, cutoff: m.alphaCutoff ?? 0.5, skinned: r.skinned, prim: p,
        pos: r.pos, idx: r.idx, uv: p.attributes.TEXCOORD_0 != null ? readAccessor(json, bin, p.attributes.TEXCOORD_0) : null, loose, pic, J: r.J, Wt: r.Wt, norm: r.norm, joints: r.joints,
      });
    }
  });
  return out;
}

// the open edges of the garments, sampled every 2 mm, in a grid of `cell`: → (p, r) → whether one is within r. They are
// the edges of one triangle once coincident points are welded. A garment here is one material of an item, and where two
// of an item's materials meet, the cloth goes on: such an edge is a seam, not an opening. Unless one triangle lies on the
// other, within 6° (`FOLD`, the cosine): that is a lining, which ends at the hem with its cloth. A blouse that puffs out
// over a waistband folds back too, but hardly ever as flat. Until 2026-12-27 every seam of two fabrics counted as an
// opening, and the skin kept beside it came through next to a bib when she danced.
// Nor is an edge an opening that lies under another garment (g.under, underCloth's). goesOn: (garment, a, b, c) → whether
// an edge is none for another reason, given its two points and the third of its triangle. own: (garment, x, y, z, a, b) → whether the
// garment goes on at this place past its edge from a to b, beneath or over it: then that bit of an edge is none, unless the cloth swings or bare says, of
// (x, y, z), that she is bare near it. lying: an array that takes the points left out for that, three numbers each.
const FOLD = 0.995;
const STEP = 0.002; // an open edge is a row of points this far apart
const EDGE = 0.001; // what lies nearer to an edge than this is the edge's own cloth
const PAST = [0, 0.004, 0.012]; // at an edge, or this far past it: beneath a pocket an item may leave the front out, up to about the pocket's edge
function openEdges(garments, cell, goesOn = null, { own = null, bare = null, lying = null } = {}) {
  const Q = 1e4, single = new Map(), pts = []; // item and edge → the garments' edges of one triangle there
  for (const g of garments) {
    const keys = Array.from({ length: g.pos.length / 3 }, (_, i) => `${Math.round(g.pos[i * 3] * Q)},${Math.round(g.pos[i * 3 + 1] * Q)},${Math.round(g.pos[i * 3 + 2] * Q)}`), edges = new Map();
    for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3], c = g.idx[t + (k + 2) % 3], e = keys[a] < keys[b] ? `${keys[a]}|${keys[b]}` : `${keys[b]}|${keys[a]}`, r = edges.get(e);
      if (r) r.n++; else edges.set(e, { n: 1, g, a, b, c });
    }
    for (const [e, r] of edges) if (r.n === 1) { const k = `${g.id} ${e}`; if (single.has(k)) single.get(k).push(r); else single.set(k, [r]); }
  }
  // which way a triangle lies from its edge, at right angles to it
  const side = ({ g: { pos: p }, a, b, c }) => {
    const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]), w = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
    const t = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1), v = w.map((x, k) => x - t * u[k]), l = hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
  };
  for (const there of single.values()) for (const r of there) {
    if (r.g.under?.points[r.a] && r.g.under.points[r.b]) continue;
    if (goesOn?.(r.g, r.a, r.b, r.c)) continue;
    const s = there.length > 1 ? side(r) : null;
    if (s && there.some((q) => { if (q.g === r.g) return false; const o = side(q); return s[0] * o[0] + s[1] * o[1] + s[2] * o[2] < FOLD; })) continue;
    const { g: { pos }, a, b } = r, ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const steps = Math.max(1, Math.ceil(hypot(bx - ax, by - ay, bz - az) / STEP));
    const asks = own && !(r.g.loose && (r.g.loose[a] || r.g.loose[b])), v = asks && side(r);
    for (let k = 0; k <= steps; k++) { const x = ax + (bx - ax) * k / steps, y = ay + (by - ay) * k / steps, z = az + (bz - az) * k / steps; (asks && !bare?.(x, y, z) && PAST.some((d) => own(r.g, x - d * v[0], y - d * v[1], z - d * v[2], a, b)) ? lying ?? [] : pts).push(x, y, z); }
  }
  return { count: pts.length / 3, near: pointGrid(pts, cell) };
}

// how far every point of a garment is from its own swinging edges (open edges between two loose points), in metres:
// from the hem of a skirt, not from its waistband, which lies on the body. null for a garment without loose cloth.
// Here a seam to another fabric does count as an edge: a frill's or an apron's keeps the skin round it. Taken as cloth
// that goes on (tried 2026-12-27), a wrapped robe of many layers hid legs that show as soon as it swings open
function fromHem(g) {
  if (!g.loose || !g.loose.includes(1)) return null;
  const Q = 1e4, n = g.pos.length / 3, keys = Array.from({ length: n }, (_, i) => `${Math.round(g.pos[i * 3] * Q)},${Math.round(g.pos[i * 3 + 1] * Q)},${Math.round(g.pos[i * 3 + 2] * Q)}`), edges = new Map();
  for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3], e = keys[a] < keys[b] ? `${keys[a]}|${keys[b]}` : `${keys[b]}|${keys[a]}`, r = edges.get(e);
    if (r) r.n++; else edges.set(e, { n: 1, a, b });
  }
  const hem = [];
  for (const { n: times, a, b } of edges.values()) if (times === 1 && g.loose[a] && g.loose[b]) hem.push(a, b);
  const far = new Float32Array(n).fill(Infinity);
  for (let v = 0; v < n; v++) {
    const x = g.pos[v * 3], y = g.pos[v * 3 + 1], z = g.pos[v * 3 + 2];
    for (const h of hem) { const d = hypot(g.pos[h * 3] - x, g.pos[h * 3 + 1] - y, g.pos[h * 3 + 2] - z); if (d < far[v]) far[v] = d; }
  }
  return far;
}

// points in a dense grid of `cell` (a compact cell list over their bounding box): → (x, y, z, r ≤ cell) → whether one is within r
function pointGrid(pts, cell) {
  const n = pts.length / 3;
  if (!n) return () => false;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i], y = pts[i + 1], z = pts[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const nx = Math.floor((x1 - x0) / cell) + 1, ny = Math.floor((y1 - y0) / cell) + 1, nz = Math.floor((z1 - z0) / cell) + 1;
  const cellOf = new Int32Array(n);
  const start = new Int32Array(nx * ny * nz + 1);
  for (let i = 0; i < n; i++) {
    const c = (Math.floor((pts[i * 3] - x0) / cell) * ny + Math.floor((pts[i * 3 + 1] - y0) / cell)) * nz + Math.floor((pts[i * 3 + 2] - z0) / cell);
    cellOf[i] = c; start[c + 1]++;
  }
  for (let c = 0; c < nx * ny * nz; c++) start[c + 1] += start[c];
  const fill = start.slice(0, -1), P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const j = fill[cellOf[i]]++; P[j * 3] = pts[i * 3]; P[j * 3 + 1] = pts[i * 3 + 1]; P[j * 3 + 2] = pts[i * 3 + 2]; }
  return (x, y, z, r) => {
    const cx = Math.floor((x - x0) / cell), cy = Math.floor((y - y0) / cell), cz = Math.floor((z - z0) / cell), r2 = r * r;
    if (cx < -1 || cy < -1 || cz < -1 || cx > nx || cy > ny || cz > nz) return false;
    for (let a = Math.max(0, cx - 1); a <= Math.min(nx - 1, cx + 1); a++) for (let b = Math.max(0, cy - 1); b <= Math.min(ny - 1, cy + 1); b++) {
      const row = (a * ny + b) * nz;
      for (let c = Math.max(0, cz - 1); c <= Math.min(nz - 1, cz + 1); c++) {
        for (let j = start[row + c], e = start[row + c + 1]; j < e; j++) {
          const dx = P[j * 3] - x, dy = P[j * 3 + 1] - y, dz = P[j * 3 + 2] - z;
          if (dx * dx + dy * dy + dz * dz < r2) return true;
        }
      }
    }
    return false;
  };
}

const alphaAt = (pic, u, v) => {
  const x = Math.min(pic.width - 1, Math.max(0, Math.floor(u * pic.width))), y = Math.min(pic.height - 1, Math.max(0, Math.floor(v * pic.height)));
  return pic.data[(y * pic.width + x) * 4 + 3] / 255;
};

// whether a MASK garment's picture is solid in a 5 × 5 patch around the point p of its triangle
function solidAt(g, tri, px, py, pz) {
  if (g.alphaMode !== 'MASK' || !g.pic || !g.uv) return true;
  const i0 = g.idx[tri * 3], i1 = g.idx[tri * 3 + 1], i2 = g.idx[tri * 3 + 2], P = g.pos;
  const v0x = P[i1 * 3] - P[i0 * 3], v0y = P[i1 * 3 + 1] - P[i0 * 3 + 1], v0z = P[i1 * 3 + 2] - P[i0 * 3 + 2];
  const v1x = P[i2 * 3] - P[i0 * 3], v1y = P[i2 * 3 + 1] - P[i0 * 3 + 1], v1z = P[i2 * 3 + 2] - P[i0 * 3 + 2];
  const v2x = px - P[i0 * 3], v2y = py - P[i0 * 3 + 1], v2z = pz - P[i0 * 3 + 2];
  const d00 = v0x * v0x + v0y * v0y + v0z * v0z, d01 = v0x * v1x + v0y * v1y + v0z * v1z, d11 = v1x * v1x + v1y * v1y + v1z * v1z;
  const d20 = v2x * v0x + v2y * v0y + v2z * v0z, d21 = v2x * v1x + v2y * v1y + v2z * v1z;
  const den = d00 * d11 - d01 * d01 || 1e-18, b1 = (d11 * d20 - d01 * d21) / den, b2 = (d00 * d21 - d01 * d20) / den, b0 = 1 - b1 - b2;
  const u = b0 * g.uv[i0 * 2] + b1 * g.uv[i1 * 2] + b2 * g.uv[i2 * 2], v = b0 * g.uv[i0 * 2 + 1] + b1 * g.uv[i1 * 2 + 1] + b2 * g.uv[i2 * 2 + 1];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (alphaAt(g.pic, u + dx / g.pic.width, v + dy / g.pic.height) < g.cutoff) return false;
  return true;
}

// ---- what can be seen past an opening ---------------------------------------------------------------------

// 36 places to look from: twelve round her, from a little below, a little above and well above (up by so much to one out)
const ROUND = [[0, 1], [1, 2], [2, 1], [1, 0], [2, -1], [1, -2], [0, -1], [-1, -2], [-2, -1], [-1, 0], [-2, 1], [-1, 2]], UP = [-0.15, 0.3, 0.8];
/** Which way the eight rays round a line lie from it. */
const RING = [[1, 0], [0, 1], [-1, 0], [0, -1], [Math.SQRT1_2, Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2]];
const STRAIGHT_IN = [-0.5, 0]; // for skin under cloth farther off than `out`: well from below, and level, straight into a sleeve

// where a MASK garment's picture is solid in the 5 × 5 patch round a texel (as solidAt has it): 1 or 0 for each. null for
// a garment that is solid all over
function solidMap(g) {
  if (g.alphaMode !== 'MASK' || !g.pic || !g.uv) return null;
  const { width: w, height: h, data } = g.pic, least = g.cutoff * 255, row = new Uint8Array(w * h), out = new Uint8Array(w * h);
  const inside = (v, n) => Math.min(n - 1, Math.max(0, v));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let ok = 1; for (let d = -2; d <= 2 && ok; d++) if (data[(y * w + inside(x + d, w)) * 4 + 3] < least) ok = 0; row[y * w + x] = ok; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let ok = 1; for (let d = -2; d <= 2 && ok; d++) if (!row[inside(y + d, h) * w + x]) ok = 0; out[y * w + x] = ok; }
  return { w, h, solid: out };
}

/**
 * Which places of her skin somebody sees past the clothes. spots: [x, y, z, nx, ny, nz, …]; garments: garmentsOf's;
 * parts: her skin's, which hides skin behind it too; ups: how far up or down to look from. One sees through lace and other cut-outs. → Uint8Array, 1 where a spot is seen from one of the places.
 * A spot counts as seen only when all four cells of the depth picture round it are free, so cloth lying close over it
 * never lets it through.
 */
export function seenPast(spots, garments, parts, { grid = HIDE.grid, ups = UP } = {}) {
  const n = spots.length / 6, seen = new Uint8Array(n);
  if (!n) return seen;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < spots.length; i += 6) for (let c = 0; c < 3; c++) { if (spots[i + c] < lo[c]) lo[c] = spots[i + c]; if (spots[i + c] > hi[c]) hi[c] = spots[i + c]; }
  const mid = lo.map((v, c) => (v + hi[c]) / 2), half = hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 2 * grid;
  const N = Math.ceil((2 * half) / grid) + 2, Z = new Float32Array(N * N);
  const all = [...garments.map((g) => ({ pos: g.pos, idx: g.idx, uv: g.uv, holes: solidMap(g), skin: false })), ...parts.map((q) => ({ pos: q.pos, idx: q.idx, holes: null, skin: true }))];
  const X = new Float32Array(Math.max(...all.map((q) => q.pos.length)));
  for (const up of ups) for (const [a, b] of ROUND) {
    // toward the eye, to its right and up, all of length 1
    const l = hypot(a, b), m = hypot(1, up), v = [a / l / m, up / m, b / l / m], u = [b / l, 0, -a / l];
    const w = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
    Z.fill(-Infinity);
    for (const { pos, idx, uv, holes, skin } of all) {
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i] - mid[0], y = pos[i + 1] - mid[1], z = pos[i + 2] - mid[2];
        X[i] = (x * u[0] + z * u[2] + half) / grid; X[i + 1] = (x * w[0] + y * w[1] + z * w[2] + half) / grid;
        X[i + 2] = x * v[0] + y * v[1] + z * v[2] - (skin ? 0.004 : 0); // her own skin, a little back: a spot doesn't hide itself
      }
      for (let k = 0; k < idx.length; k += 3) {
        const i = 3 * idx[k], j = 3 * idx[k + 1], h = 3 * idx[k + 2], ax = X[i], ay = X[i + 1], bx = X[j], by = X[j + 1], cx = X[h], cy = X[h + 1];
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
        if (x0 > x1) continue;
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy)));
        const D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (D < 1e-9 && (skin || D > -1e-9)) continue; // on edge, or her skin from inside
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const f = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / D, g = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / D;
          if (f < 0 || g < 0 || f + g > 1) continue;
          const z = X[i + 2] + f * (X[j + 2] - X[i + 2]) + g * (X[h + 2] - X[i + 2]), q = y * N + x;
          if (!(z > Z[q])) continue;
          if (holes) {
            const a0 = 2 * idx[k], b0 = 2 * idx[k + 1], c0 = 2 * idx[k + 2], e = 1 - f - g;
            const tx = Math.min(holes.w - 1, Math.max(0, Math.floor((e * uv[a0] + f * uv[b0] + g * uv[c0]) * holes.w))), ty = Math.min(holes.h - 1, Math.max(0, Math.floor((e * uv[a0 + 1] + f * uv[b0 + 1] + g * uv[c0 + 1]) * holes.h)));
            if (!holes.solid[ty * holes.w + tx]) continue;
          }
          Z[q] = z;
        }
      }
    }
    for (let s = 0; s < n; s++) {
      if (seen[s]) continue;
      const i = 6 * s, nx = spots[i + 3], ny = spots[i + 4], nz = spots[i + 5];
      if (nx * v[0] + ny * v[1] + nz * v[2] < 0.15 * hypot(nx, ny, nz)) continue; // turned away, or all but on edge
      const x = spots[i] - mid[0], y = spots[i + 1] - mid[1], z = spots[i + 2] - mid[2], d = x * v[0] + y * v[1] + z * v[2] + 0.0003;
      const q = Math.floor((x * w[0] + y * w[1] + z * w[2] + half) / grid) * N + Math.floor((x * u[0] + z * u[2] + half) / grid);
      if (Z[q] <= d && Z[q + 1] <= d && Z[q + N] <= d && Z[q + N + 1] <= d) seen[s] = 1;
    }
  }
  return seen;
}

// ---- cloth under other cloth -----------------------------------------------------------------------------

/**
 * Which points of the garments lie under a garment worn over them, round her shoulders and along her arms, where nobody sees them
 * (CLOTH UNDER OTHER CLOTH, above). garments: garmentsOf's; worn: the items' ids, inner first; shoulders: shouldersOf's; arms:
 * armsOf's; parts: her skin's meshes (skinOf). → [{ points: Uint8Array, 1 for a covered point, by: [the ids of what covers them] } | null (none of it is)], one for each garment
 */
export function underCloth(garments, worn, { shoulders = [], arms = [], parts = [], grid = HIDE.grid, ...rest } = {}) {
  const { shoulder, arm, reach, sight, poke, tilt, runOn } = { ...UNDER, ...rest }, order = new Map(worn.map((id, i) => [id, i]));
  const solid = garments.filter((g) => g.skinned && g.alphaMode !== 'BLEND'), out = garments.map(() => null);
  const lineTo = (x, y, z, [a, b]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [x - a[0], y - a[1], z - a[2]], t = Math.min(1, Math.max(0, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1)));
    return hypot(v[0] - t * u[0], v[1] - t * u[1], v[2] - t * u[2]);
  };
  const atShoulder = (x, y, z) => shoulders.some((j) => hypot(x - j[0], y - j[1], z - j[2]) < shoulder), onArm = (x, y, z) => arms.some((l) => lineTo(x, y, z, l) < arm);
  for (const id of new Set(garments.map((g) => g.id))) {
    const over = solid.filter((g) => order.get(g.id) > order.get(id));
    if (!over.length) continue;
    // one surface over everything worn over it, each triangle knowing whose it is
    const V = new Float32Array(over.reduce((n, g) => n + g.pos.length, 0)), T = new Int32Array(over.reduce((n, g) => n + g.idx.length, 0)), whose = [];
    let v = 0, t = 0;
    for (const g of over) { V.set(g.pos, v); for (let k = 0; k < g.idx.length; k++) T[t + k] = g.idx[k] + v / 3; whose.push([t / 3, g]); v += g.pos.length; t += g.idx.length; }
    const surf = makeSurface(V, T, { cell: 0.02 }), open = openEdges(over, sight), o = [0, 0, 0];
    let met = null; // whose cloth the last ray met that hides
    // does a ray from `o` meet cloth that hides, away from its openings (and, asked `out`, cloth that faces against the ray: that one's outside)?
    const meets = (d, far, out = false) => {
      const h = rayTriangle(surf, o, d, far);
      if (!h) return false;
      const [first, g] = whose.findLast(([from]) => from <= h.tri), k = h.tri - first, x = o[0] + d[0] * h.t, y = o[1] + d[1] * h.t, z = o[2] + d[2] * h.t;
      if (g.refuse || (g.loose && (g.loose[g.idx[k * 3]] || g.loose[g.idx[k * 3 + 1]] || g.loose[g.idx[k * 3 + 2]]))) return false;
      if (out) {
        const [a, b, c] = [0, 1, 2].map((q) => 3 * g.idx[k * 3 + q]), Q = g.pos, u = [0, 1, 2].map((q) => Q[b + q] - Q[a + q]), w = [0, 1, 2].map((q) => Q[c + q] - Q[a + q]);
        if ((u[1] * w[2] - u[2] * w[1]) * d[0] + (u[2] * w[0] - u[0] * w[2]) * d[1] + (u[0] * w[1] - u[1] * w[0]) * d[2] >= 0) return false;
      }
      if (open.near(x, y, z, sight) || !solidAt(g, k, x, y, z)) return false;
      met = g.id;
      return true;
    };
    // and nearly all of eight rays round that line?
    const around = (d) => {
      const a = Math.abs(d[0]) < Math.abs(d[1]) ? [0, -d[2], d[1]] : [d[2], 0, -d[0]], l = hypot(a[0], a[1], a[2]), m = hypot(1, tilt);
      const u = a.map((q) => q / l), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      let on = 0;
      for (const [p, q] of RING) if (!meets([0, 1, 2].map((c) => (d[c] + tilt * (p * u[c] + q * w[c])) / m), reach) && ++on > runOn) return false;
      return true;
    };
    garments.forEach((g, gi) => {
      if (g.id !== id || !g.skinned) return;
      const P = g.pos, N = makeSurface(P, g.idx, { cell: 0.05 }).normals, spots = [], who = [], points = new Uint8Array(P.length / 3), by = new Set();
      for (let i = 0; i < P.length / 3; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        const at = atShoulder(x, y, z);
        if (g.loose?.[i] || !(at || onArm(x, y, z)) || open.near(x, y, z, sight)) continue;
        const l = hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1, d = [N[i * 3] / l, N[i * 3 + 1] / l, N[i * 3 + 2] / l];
        o[0] = x; o[1] = y; o[2] = z;
        if (at && meets(d.map((q) => -q), poke, true)) { points[i] = 1; by.add(met); } // come out through it: what one sees there then is the garment over it
        else if (meets(d, reach) || around(d)) { spots.push(x, y, z, d[0], d[1], d[2]); who.push([i, met]); }
      }
      // its own cloth is set a little back like her skin, or a point would lie hidden behind the cloth right beside it
      const mine = garments.filter((q) => q.id === id), seen = seenPast(spots, solid.filter((q) => q.id !== id), [...parts, ...mine], { grid });
      who.forEach(([i, over], s) => { if (!seen[s]) { points[i] = 1; by.add(over); } });
      if (by.size) out[gi] = { points, by: [...by] };
    });
  }
  return out;
}

/** Which of the twelve sides of ROUND a place lies on, seen from above. */
const sideOf = (x, z) => { let best = 0, most = -Infinity; ROUND.forEach(([a, b], k) => { const d = (a * x + b * z) / hypot(a, b); if (d > most) { most = d; best = k; } }); return best; };

/**
 * Which points of a skirt lie unseen under a long coat (above), added to what underCloth found. hips: hipsOf's; parts: her skin's.
 */
export function underCoat(garments, worn, found, hips, { parts = [], ...opts } = {}) {
  if (!hips) return found;
  const { long, skirt, between, hem, front, open, ups, near, far, poke, inside } = { ...COAT, ...opts }, order = new Map(worn.map((id, i) => [id, i])), [hx, hy, hz] = hips;
  const hides = (g) => g.skinned && g.alphaMode !== 'BLEND' && !g.refuse, of = (id) => garments.filter((g) => g.id === id && g.skinned);
  // how low cloth hangs on each side of her, below her hip joints
  const lowest = (list) => { const low = ROUND.map(() => Infinity); for (const { pos: P } of list) for (let i = 0; i < P.length; i += 3) if (P[i + 1] < hy) { const k = sideOf(P[i] - hx, P[i + 2] - hz); if (P[i + 1] < low[k]) low[k] = P[i + 1]; } return low; };
  // a coat hangs low behind her: an apron doesn't. Its fronts may be open, and a wide skirt pushes them back to her sides. What hangs free goes across in front of her legs and behind them, and nothing of it between them: trousers, briefs and a bodysuit stay whole
  const reaches = (list, deep) => { const low = lowest(list); return ROUND.every(([a, b], k) => -b <= Math.abs(a) || low[k] < hy - deep); };
  const hangsFree = (list) => {
    const across = [false, false];
    for (const { pos: P, idx } of list) for (let t = 0; t < idx.length; t++) {
      const i = 3 * idx[t], j = 3 * idx[t % 3 === 2 ? t - 2 : t + 1], a = P[i] - hx, b = P[j] - hx;
      if (a <= 0 === b <= 0 || Math.max(P[i + 1], P[j + 1]) > hy) continue;
      const z = P[i + 2] + (P[j + 2] - P[i + 2]) * a / (a - b) - hz;
      if (Math.abs(z) < between && P[i + 1] > hy - long) return false; // lower down it is a fold
      across[z > 0 ? 0 : 1] = true;
    }
    return across[0] && across[1];
  };
  // how far out cloth reaches round her, by direction and height
  const shell = (list) => { const out = new Map(); for (const { pos: P } of list) for (let i = 0; i < P.length; i += 3) if (P[i + 1] < hy) { const x = P[i] - hx, z = P[i + 2] - hz, at = sideOf(x, z) + ROUND.length * Math.floor((hy - P[i + 1]) / 0.03), r = hypot(x, 0, z); if (!(out.get(at) >= r)) out.set(at, r); } return out; };
  const outside = (a, b) => { const A = shell(of(a)), B = shell(of(b)); let n = 0, more = 0; for (const [at, r] of A) if (B.has(at)) { n++; if (r > B.get(at)) more++; } return more > n / 2; };
  // a coat counts only over a skirt: a skirt over a shirt is none, and the shirt's tail is there when it opens; nor is a long shirt tucked into one
  const free = new Set(worn.filter((id) => hangsFree(of(id)))), skirts = [...free].filter((id) => reaches(of(id), skirt));
  const coats = new Set(worn.filter((id) => skirts.some((q) => order.get(q) < order.get(id) && outside(id, q)) && reaches(of(id).filter(hides), long)));
  const upright = ({ pos: P }, a, b) => { const y = Math.abs(P[3 * a + 1] - P[3 * b + 1]); return y > 0.7 * hypot(P[3 * a] - P[3 * b], y, P[3 * a + 2] - P[3 * b + 2]); };
  for (const id of new Set(garments.map((g) => g.id))) {
    const over = garments.filter((g) => coats.has(g.id) && order.get(g.id) > order.get(id) && hides(g)), mine = of(id);
    if (!over.length || !free.has(id)) continue;
    const V = new Float32Array(over.reduce((n, g) => n + g.pos.length, 0)), T = new Int32Array(over.reduce((n, g) => n + g.idx.length, 0)), whose = [];
    let v = 0, t = 0;
    for (const g of over) { V.set(g.pos, v); for (let k = 0; k < g.idx.length; k++) T[t + k] = g.idx[k] + v / 3; whose.push([t / 3, g]); v += g.pos.length; t += g.idx.length; }
    const surf = makeSurface(V, T, { cell: 0.02 }), rim = openEdges(over, hem, upright), down = openEdges(over, front, (g, a, b) => !upright(g, a, b));
    // what ends above the coat's hem all round leaves no strip there: nothing of it looks out
    const coat = lowest(over), within = lowest(mine).every((y, k) => y >= coat[k] || coat[k] === Infinity), seen = [];
    // past a coat that hangs open somebody sees the skirt, its inside too
    if (openEdges(over, near, (g, a, b) => !upright(g, a, b) || Math.max(g.pos[3 * a + 1], g.pos[3 * b + 1]) > hy - long / 2).count * STEP > open) {
      const spots = [];
      for (const { pos: P, idx } of mine) for (let k = 0; k < idx.length; k += 3) {
        const [a, b, c] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3], m = [0, 1, 2].map((q) => (P[a + q] + P[b + q] + P[c + q]) / 3);
        if (m[1] > hy) continue;
        const e = [0, 1, 2].map((q) => P[b + q] - P[a + q]), f = [0, 1, 2].map((q) => P[c + q] - P[a + q]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        spots.push(...m, ...n, ...m, -n[0], -n[1], -n[2]);
      }
      seenPast(spots, garments.filter((g) => g.id !== id && g.alphaMode !== 'BLEND'), [...parts, ...mine], { ups }).forEach((yes, i) => { if (yes) seen.push(spots[6 * i], spots[6 * i + 1], spots[6 * i + 2]); });
    }
    const sight = pointGrid(seen, near), stays = (x, y, z) => (!within && rim.near(x, y, z, hem)) || down.near(x, y, z, front) || sight(x, y, z, near);
    const meets = (o, d, reach) => {
      const h = rayTriangle(surf, o, d, reach);
      if (!h) return null;
      const [first, g] = whose.findLast(([from]) => from <= h.tri), at = o.map((q, k) => q + d[k] * h.t);
      return !stays(...at) && solidAt(g, h.tri - first, ...at) ? g.id : null;
    };
    garments.forEach((g, at) => {
      if (g.id !== id || !g.skinned) return;
      const P = g.pos, n = P.length / 3, points = found[at]?.points ?? new Uint8Array(n), by = new Set(found[at]?.by);
      for (let i = 0; i < n; i++) {
        const o = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], l = hypot(o[0] - hx, o[2] - hz);
        if (points[i] || o[1] > hy || l < 1e-6 || stays(...o)) continue;
        const out = [(o[0] - hx) / l, 0, (o[2] - hz) / l], it = meets(o, out, far) ?? meets(o, out.map((q) => -q), within ? inside : poke);
        if (it) { points[i] = 1; by.add(it); }
      }
      if (by.size) found[at] = { points, by: [...by] };
    });
  }
  return found;
}

/** The covered triangles of the garments (g.under) left out of the file: their primitives get shorter lists of indices, their materials the record { by, of }. → { swap: Map(buffer view → its new bytes), by: { entry id: triangles left out } } */
function withoutCovered(json, garments, of) {
  const swap = new Map(), by = {}, uses = new Map(), views = new Map();
  for (const m of json.meshes || []) for (const p of m.primitives) if (p.indices != null) uses.set(p.indices, (uses.get(p.indices) || 0) + 1);
  for (const a of json.accessors || []) if (a.bufferView != null) views.set(a.bufferView, (views.get(a.bufferView) || 0) + 1);
  for (const g of garments) {
    const a = g.under && g.prim.indices != null ? json.accessors[g.prim.indices] : null;
    if (!a || a.sparse || a.byteOffset || uses.get(g.prim.indices) > 1 || views.get(a.bufferView) > 1) continue; // a list that something else reads too stays as it is
    const keep = [];
    for (let t = 0; t < g.idx.length; t += 3) if (!(g.under.points[g.idx[t]] && g.under.points[g.idx[t + 1]] && g.under.points[g.idx[t + 2]])) keep.push(g.idx[t], g.idx[t + 1], g.idx[t + 2]);
    if (keep.length === g.idx.length || !keep.length) continue;
    by[g.id] = (by[g.id] || 0) + (g.idx.length - keep.length) / 3;
    const list = a.componentType === 5125 ? Uint32Array.from(keep) : a.componentType === 5123 ? Uint16Array.from(keep) : Uint8Array.from(keep);
    a.count = keep.length; delete a.min; delete a.max;
    swap.set(a.bufferView, new Uint8Array(list.buffer));
    const m = json.materials[g.material], ids = [...new Set([...(m.extras?.vrmxaHidden?.by ?? []), ...g.under.by])].sort();
    m.extras = { ...(m.extras || {}), vrmxaHidden: { by: ids, ...(of ? { of } : {}) } };
  }
  return { swap, by };
}

// ---- as her arms hang ------------------------------------------------------------------------------------

/** Her shoulders and upper arms at the file's rest pose: { sides: [{ side: 1 at +X or -1, shoulder, arm: where each begins }], of: Map(node → 0: her shoulder carries it, 1: her arm) }, or null without arms. */
export function hangingOf(json, W = worldMatrices(json)) {
  const bones = json.extensions?.VRMC_vrm?.humanoid?.humanBones ?? {}, up = parents(json.nodes), kind = new Map(), of = new Map(), sides = [];
  for (const s of ['left', 'right']) {
    const arm = bones[`${s}UpperArm`]?.node, shoulder = bones[`${s}Shoulder`]?.node ?? arm;
    if (!W[arm] || !W[shoulder]) return null;
    kind.set(shoulder, 0).set(arm, 1);
    const [a, b] = [shoulder, arm].map((n) => [W[n][12], W[n][13], W[n][14]]);
    sides.push({ side: b[0] < 0 ? -1 : 1, shoulder: a, arm: b });
  }
  for (let i = 0; i < json.nodes.length; i++) for (let n = i, k = 0; n != null && k <= json.nodes.length; n = up.get(n), k++) if (kind.has(n)) { of.set(i, kind.get(n)); break; }
  return { sides, of };
}

/** How much of each point her shoulder and her arm carry, two a point. of: hangingOf's */
function borneBy({ pos, J, Wt, norm, joints }, of) {
  const out = new Float32Array((pos.length / 3) * 2);
  if (J) for (let k = 0; k < J.length; k++) { const e = Wt[k] > 0 ? of.get(joints[J[k]]) : null; if (e != null) out[(k >> 2) * 2 + e] += Wt[k] / norm; }
  return out;
}

// a bone that lay along (side, 0, 0) and now points to `to`, turned about itself first; t: the tangent of half that angle. → a matrix, row by row
function turnTo(side, to, t) {
  const l = hypot(to[0], to[1], to[2]), y = to[1] / l, z = to[2] / l, q = 1 + to[0] / l, a = -side * z, b = side * y, c = (1 - t * t) / (1 + t * t), s = (2 * t) / (1 + t * t);
  const R = [1 - (a * a + b * b) / q, -b, a, b, 1 - (b * b) / q, (a * b) / q, -a, (a * b) / q, 1 - (a * a) / q];
  return [0, 3, 6].flatMap((r) => [R[r], R[r + 1] * c + R[r + 2] * s, R[r + 2] * c - R[r + 1] * s]);
}

/** Where points are as her arms hang. P: three a point, borne: borneBy's; [shoulder, turn, arm, turn]: one of HANGING */
function hung(P, borne, sides, [to, t, armTo, armT]) {
  const out = Float32Array.from(P);
  const M = sides.map(({ side, shoulder: o, arm }) => {
    const S = turnTo(side, to, t), v = arm.map((x, c) => x - o[c]);
    return [[S, o, o], [turnTo(side, armTo, armT), arm, [0, 1, 2].map((r) => o[r] + S[r * 3] * v[0] + S[r * 3 + 1] * v[1] + S[r * 3 + 2] * v[2])]];
  });
  for (let i = 0; i < P.length / 3; i++) for (let e = 0; e < 2; e++) {
    const w = borne[i * 2 + e];
    if (!w) continue;
    const [R, from, now] = M[(P[i * 3] < 0) === (sides[0].side < 0) ? 0 : 1][e], x = P[i * 3] - from[0], y = P[i * 3 + 1] - from[1], z = P[i * 3 + 2] - from[2];
    for (let r = 0; r < 3; r++) out[i * 3 + r] += w * (now[r] + R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z - P[i * 3 + r]);
  }
  return out;
}

/**
 * Which places of her skin come out through the cloth as her arms hang (AS HER ARMS HANG, above): seen from level, from one of
 * twelve sides, with cloth that faces the same way right behind them. spots: three a place; borne: two a place; garments:
 * garmentsOf's; parts: her skin's meshes (skinOf), with their `borne`; sides, of: hangingOf's; postures: other ones than HANGING.
 * → Uint8Array, 1 for a place that does
 */
export function comesOut(spots, borne, garments, parts, { sides, of, postures = HANGING }, { grid = HANG.grid, behind = HANG.behind, near = HANG.near } = {}) {
  const n = spots.length / 3, out = new Uint8Array(n);
  if (!n) return out;
  // what lies near her shoulders, without the cloth that is left out of the file
  const at = (P, i) => sides.some(({ arm }) => hypot(P[i * 3] - arm[0], P[i * 3 + 1] - arm[1], P[i * 3 + 2] - arm[2]) < near), all = [];
  for (const [g, skin] of [...garments.filter((q) => q.skinned).map((q) => [q, false]), ...parts.map((q) => [q, true])]) {
    const close = Uint8Array.from({ length: g.pos.length / 3 }, (_, i) => (at(g.pos, i) ? 1 : 0)), gone = g.under?.points, idx = [];
    for (let t = 0; t < g.idx.length; t += 3) { const a = g.idx[t], b = g.idx[t + 1], c = g.idx[t + 2]; if ((close[a] || close[b] || close[c]) && !(gone && gone[a] && gone[b] && gone[c])) idx.push(a, b, c); }
    if (idx.length) all.push({ pos: g.pos, borne: g.borne ?? borneBy(g, of), idx, skin });
  }
  const X = new Float32Array(all.reduce((m, q) => Math.max(m, q.pos.length), 0));
  for (const posture of postures) {
    const S = hung(spots, borne, sides, posture), now = all.map((q) => hung(q.pos, q.borne, sides, posture)), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < S.length; i += 3) for (let c = 0; c < 3; c++) { if (S[i + c] < lo[c]) lo[c] = S[i + c]; if (S[i + c] > hi[c]) hi[c] = S[i + c]; }
    const mid = lo.map((v, c) => (v + hi[c]) / 2), half = hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 2 * grid, N = Math.ceil((2 * half) / grid) + 2;
    const skinZ = new Float32Array(N * N), clothZ = new Float32Array(N * N), outside = new Uint8Array(N * N); // outside: it is the cloth's outside that one sees
    for (const [a, b] of ROUND) {
      // the eye is level: toward it, and to its right; up is up
      const l = hypot(a, b), vx = a / l, vz = b / l;
      skinZ.fill(-Infinity); clothZ.fill(-Infinity);
      all.forEach(({ idx, skin }, q) => {
        const P = now[q], Z = skin ? skinZ : clothZ;
        for (let i = 0; i < P.length; i += 3) { const x = P[i] - mid[0], z = P[i + 2] - mid[2]; X[i] = (x * vz - z * vx + half) / grid; X[i + 1] = (P[i + 1] - mid[1] + half) / grid; X[i + 2] = x * vx + z * vz; }
        for (let k = 0; k < idx.length; k += 3) {
          const i = 3 * idx[k], j = 3 * idx[k + 1], h = 3 * idx[k + 2], ax = X[i], ay = X[i + 1], bx = X[j], by = X[j + 1], cx = X[h], cy = X[h + 1];
          const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
          if (x0 > x1) continue;
          const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy)));
          const D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
          if (D < 1e-9 && (skin || D > -1e-9)) continue; // on edge, or her skin from inside
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const f = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / D, g = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / D;
            if (f < 0 || g < 0 || f + g > 1) continue;
            const z = X[i + 2] + f * (X[j + 2] - X[i + 2]) + g * (X[h + 2] - X[i + 2]), r = y * N + x;
            if (z > Z[r]) { Z[r] = z; if (!skin) outside[r] = D > 0 ? 1 : 0; }
          }
        }
      });
      for (let s = 0; s < n; s++) {
        if (out[s]) continue;
        const x = S[s * 3] - mid[0], z = S[s * 3 + 2] - mid[2], d = x * vx + z * vz, r = Math.round((S[s * 3 + 1] - mid[1] + half) / grid) * N + Math.round((x * vz - z * vx + half) / grid);
        // nothing before it but itself, and the cloth it came through behind it
        if (clothZ[r] < d && clothZ[r] > d - behind && outside[r] && skinZ[r] < d + 0.004) out[s] = 1;
      }
    }
  }
  return out;
}

// ---- coverage --------------------------------------------------------------------------------------------

/**
 * Which texels of each position map the garments hide. → { hidden: [Uint8Array per map, 0 or the hiding
 * garment's number + 1], covered: [Uint8Array], why: refused rays by reason, by: { entry id: hidden texels },
 * parts: her skin's meshes (skinOf), which hide skin behind them from an eye; without them only the clothes do
 * shoulders: where her upper arms begin (shouldersOf); without them `reach` is not used
 * hanging: hangingOf's, with maps that know what her arms carry; without it her arms stay out
 * edges: open-edge samples, ms }
 */
export function coverage(maps, garments, { out = HIDE.out, reach = HIDE.reach, shoulder = HIDE.shoulder, tilt = HIDE.tilt, runOn = HIDE.runOn, shoulders = [], inward = HIDE.inward, near = HIDE.near, margin = HIDE.margin, poke = HIDE.poke, deep = HIDE.deep, over = HIDE.over, sight = HIDE.sight, round = HIDE.round, grid = HIDE.grid, lies = HIDE.lies, bared = HIDE.bared, parts = [], hanging = null, away = HANG.away, cuff = HANG.cuff, rim = HANG.rim } = {}) {
  const t0 = now();
  const live = garments.filter((g) => g.skinned);
  // one surface over every garment, each triangle knowing whose it is: one ray per texel, not one per garment
  let nv = 0, nt = 0;
  for (const g of live) { nv += g.pos.length / 3; nt += g.idx.length / 3; }
  const V = new Float32Array(nv * 3), T = new Int32Array(nt * 3), owner = new Int32Array(nt), local = new Int32Array(nt);
  let vo = 0, to = 0;
  live.forEach((g, gi) => {
    V.set(g.pos, vo * 3);
    const n = g.idx.length / 3;
    for (let t = 0; t < n; t++) {
      T[(to + t) * 3] = g.idx[t * 3] + vo; T[(to + t) * 3 + 1] = g.idx[t * 3 + 1] + vo; T[(to + t) * 3 + 2] = g.idx[t * 3 + 2] + vo;
      owner[to + t] = gi; local[to + t] = t;
    }
    vo += g.pos.length / 3; to += n;
  });
  const why = { seeThrough: 0, lace: 0, loose: 0, forbidden: 0, pokingThrough: 0, pokingNear: 0, underLoose: 0, comeOut: 0, seenPast: 0, roundShoulder: 0, hangsOut: 0 };
  const covered = maps.map((M) => new Uint8Array(M.w * M.h));
  const came1 = maps.map((M) => new Uint8Array(M.w * M.h)); // skin that has come out through the cloth
  const farAt = maps.map((M) => new Uint8Array(M.w * M.h)); // skin round her shoulders under cloth farther off than `out`
  const maybe = maps.map((M) => (hanging && M.borne ? new Uint8Array(M.w * M.h) : null)); // skin round her shoulders under cloth farther off, too near an opening for `sight`: the garment's number + 1
  const outside = maps.map((M) => new Uint8Array(M.w * M.h)); // skin with cloth beneath it that faces the same way, however deep
  const hidden = maps.map((M) => new Uint8Array(M.w * M.h));
  const by = {};
  if (!nt) return { covered, hidden, why, by, edges: 0, ms: { coverage: 0, sight: 0, inset: 0, hang: 0 } };
  const surf = makeSurface(V, T, { cell: 0.02 });
  const box = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < V.length; i += 3) for (let c = 0; c < 3; c++) { box[0][c] = Math.min(box[0][c], V[i + c]); box[1][c] = Math.max(box[1][c], V[i + c]); }
  const hemOf = live.map(fromHem), anyLoose = hemOf.some(Boolean), under = live.some((g) => g.under);
  // does its own garment go on at this place of an edge, beneath it or over it? A pocket's edge lies on the front, and a turned-down collar's on what
  // it is turned over: between the edge and the skin nearest to it there is cloth then. Cloth that swings is left out: an apron and its skirt are one
  // item, and part as she moves
  const skin = lies > 0 && parts.length ? parts.map((m) => makeSurface(m.pos, m.idx, { cell: 0.02 })) : [];
  // her bare skin, no cloth over it nor right beneath, near any of these places → (x, y, z) → is there such skin within `bared`
  const nearBareSkin = (pts) => {
    const at = pointGrid(pts, bared), bare = [];
    for (const { verts: P, tris: I } of skin) for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], m = [0, 1, 2].map((k) => (P[a + k] + P[b + k] + P[c + k]) / 3);
      if (!at(m[0], m[1], m[2], bared)) continue;
      const u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), w = [0, 1, 2].map((k) => P[c + k] - P[a + k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = hypot(n[0], n[1], n[2]);
      if (!l || rayTriangle(surf, m, n.map((v) => v / l), reach) || rayTriangle(surf, m, n.map((v) => -v / l), inward)) continue;
      // straight ahead alone doesn't tell: the front of her armpit looks along the sleeve and meets nothing. To three of four sides it has to be free too
      const e = hypot(u[0], u[1], u[2]), r = u.map((v) => v / e), o = [0, 1, 2].map((k) => (n[(k + 1) % 3] * r[(k + 2) % 3] - n[(k + 2) % 3] * r[(k + 1) % 3]) / l), long = hypot(1, tilt);
      let free = 0; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!rayTriangle(surf, m, n.map((v, k) => (v / l + tilt * (i * r[k] + j * o[k])) / long), reach)) free++;
      if (free > 2) bare.push(...m);
    }
    const near = pointGrid(bare, bared);
    return (x, y, z) => near(x, y, z, bared);
  };
  // is the cloth that a ray meets there this garment's, and such that hides what is behind it?
  const goesOnAt = (g, tri, from, to, t) => {
    const o = live[owner[tri]], i = local[tri] * 3;
    return o.id === g.id && !o.refuse && o.alphaMode !== 'BLEND' && !(o.loose && (o.loose[o.idx[i]] || o.loose[o.idx[i + 1]] || o.loose[o.idx[i + 2]])) && solidAt(o, local[tri], from[0] + to[0] * t, from[1] + to[1] * t, from[2] + to[2] * t);
  };
  // the triangles round an edge, from its two points on: those that touch it, and those that touch these
  const meeting = new Map(), roundEdge = (g, a, b) => {
    const spot = (v) => `${Math.round(V[v * 3] * 1e4)},${Math.round(V[v * 3 + 1] * 1e4)},${Math.round(V[v * 3 + 2] * 1e4)}`;
    let of = meeting.get(g.id); if (!of) { meeting.set(g.id, of = new Map()); for (let t = 0; t < owner.length; t++) if (live[owner[t]].id === g.id) for (let k = 0; k < 3; k++) { const s = spot(T[t * 3 + k]), l = of.get(s); if (l) l.push(t); else of.set(s, [t]); } }
    const first = [a, b].map((v) => `${Math.round(g.pos[v * 3] * 1e4)},${Math.round(g.pos[v * 3 + 1] * 1e4)},${Math.round(g.pos[v * 3 + 2] * 1e4)}`), out = new Set();
    for (const s of first) for (const t of of.get(s) ?? []) for (let k = 0; k < 3; k++) for (const u of of.get(spot(T[t * 3 + k]))) out.add(u);
    return out;
  };
  const onItsOwn = (g, x, y, z, a, b) => {
    let q = null, d = Math.max(sight, margin); const e = [x, y, z]; for (const s of skin) { const r = nearest(s, e, d); if (r) { const l = hypot(x - r.q[0], y - r.q[1], z - r.q[2]); if (l < d) { d = l; q = r.q; } } }
    if (!q || d < 1e-4) return false;
    const to = e.map((v, k) => (v - q[k]) / d);
    for (const [from, far] of [[q.map((v, k) => v - to[k] * poke), d + poke - EDGE], [e.map((v, k) => v + to[k] * EDGE), lies]]) { // (from a little beneath the skin, which may have come out through that cloth)
      const h = far > 0 && rayTriangle(surf, from, to, far);
      if (h && goesOnAt(g, h.tri, from, to, h.t)) return true;
    }
    // and cloth that all but touches the edge, such as the front of a shirt under a pocket's strip: it mustn't be the edge's own, two triangles deep
    for (let at = -EDGE, k = 0, mine = null; k < 4 && at < EDGE; k++) {
      const from = e.map((v, c) => v + to[c] * at), h = rayTriangle(surf, from, to, EDGE - at); if (!h) break;
      if (goesOnAt(g, h.tri, from, to, h.t) && !(mine ??= roundEdge(g, a, b)).has(h.tri)) return true;
      at += h.t + 1e-5;
    }
    return false;
  };
  const solid = live.filter((g) => g.alphaMode !== 'BLEND'), lying = [], own = skin.length ? onItsOwn : null;
  const every = openEdges(solid, margin, null, { own, lying }); // (without those near bare skin, which is looked for only round what was left out)
  const which = lying.length ? { own, bare: nearBareSkin(lying) } : {};
  const edges = lying.length ? openEdges(solid, margin, null, which) : every, open = sight > 0 ? openEdges(solid, sight, null, which) : null;
  const o = [0, 0, 0], d = [0, 0, 0], oi = [0, 0, 0], di = [0, 0, 0];
  // the openings round her shoulders for skin that comes out as her arms hang: without the edges beneath which another garment's cloth goes on
  const mouths = !hanging ? null : live.length < 2 ? open : openEdges(solid, away, (g, a, b, c) => {
    const p = [0, 1, 2].map((k) => (g.pos[a * 3 + k] + g.pos[b * 3 + k]) / 2);
    if (!shoulders.some((j) => hypot(p[0] - j[0], p[1] - j[1], p[2] - j[2]) < HANG.near)) return false;
    const [u, w] = [b, c].map((q) => [0, 1, 2].map((k) => g.pos[q * 3 + k] - g.pos[a * 3 + k])), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = hypot(n[0], n[1], n[2]);
    if (!l) return false;
    const inward = n.map((v) => -v / l);
    for (let at = 1e-5, k = 0; k < 4 && at < HANG.lies; k++) { // past its own cloth, such as a lining
      const h = rayTriangle(surf, p.map((v, i) => v + inward[i] * at), inward, HANG.lies - at), under = h && live[owner[h.tri]];
      if (!h) return false;
      if (under.id !== g.id) return !under.refuse && under.alphaMode !== 'BLEND';
      at += h.t + 1e-5;
    }
    return false;
  }, which);
  // does the cloth of a triangle face the way the skin does?
  const facesWith = (tri, nx, ny, nz) => {
    const a = T[tri * 3] * 3, b = T[tri * 3 + 1] * 3, c = T[tri * 3 + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
    const mx = uy * wz - uz * wy, my = uz * wx - ux * wz, mz = ux * wy - uy * wx;
    return mx * nx + my * ny + mz * nz > 0.5 * hypot(mx, my, mz);
  };
  let cameOut = false, through = false, farOff = false, perhaps = 0;
  // the cloth that a ray from `o` meets within `reach`, unless it does so near an opening
  const clothAway = (d) => { const h = rayTriangle(surf, o, d, reach); return h && !open.near(o[0] + d[0] * h.t, o[1] + d[1] * h.t, o[2] + d[2] * h.t, sight) ? { d, t: h.t, tri: h.tri } : null; };
  // the cloth that it meets there, if that cloth lies unseen under another garment: what is behind it does so too, however near an opening
  const beneath = (d) => { const h = under && rayTriangle(surf, o, d, reach), g = h && live[owner[h.tri]].under, i = h && 3 * local[h.tri], q = h && live[owner[h.tri]].idx; return g && g.points[q[i]] && g.points[q[i + 1]] && g.points[q[i + 2]] ? { d, t: h.t, tri: h.tri } : null; };
  // is there cloth all round the line that skin looks along (ROUND HER SHOULDERS, above)? → the cloth that one of the rays meets, or null
  const around = () => {
    const k = Math.abs(d[0]) < Math.abs(d[1]), a = k ? [0, -d[2], d[1]] : [d[2], 0, -d[0]], l = hypot(a[0], a[1], a[2]), u = a.map((v) => v / l), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], m = hypot(1, tilt, 0);
    let h = null, on = 0; for (const [p, q] of RING) { const e = clothAway([0, 1, 2].map((c) => (d[c] + tilt * (p * u[c] + q * w[c])) / m)); if (e) h ??= e; else if (++on > runOn) return null; } return h;
  };
  // → 0 not covered, else the garment's number + 1; `cameOut` says whether the skin lies outside the cloth there
  const coverAt = (x, y, z, nx, ny, nz) => {
    cameOut = through = farOff = false; perhaps = 0;
    if (x < box[0][0] - out || x > box[1][0] + out || y < box[0][1] - out || y > box[1][1] + out || z < box[0][2] - out || z > box[1][2] + out) return 0;
    const n = hypot(nx, ny, nz) || 1;
    o[0] = x; o[1] = y; o[2] = z; d[0] = nx / n; d[1] = ny / n; d[2] = nz / n;
    let tri = -1, px = 0, py = 0, pz = 0;
    let h = rayTriangle(surf, o, d, anyLoose ? over : out);
    if (h && h.t > out && !hemOf[owner[h.tri]]) h = null; // farther off, only cloth that swings counts
    if (h) { tri = h.tri; px = x + d[0] * h.t; py = y + d[1] * h.t; pz = z + d[2] * h.t; }
    else if (inward > 0) { // nothing over it: cloth beneath it (the skin poking out through it)?
      di[0] = -d[0]; di[1] = -d[1]; di[2] = -d[2];
      oi[0] = x + di[0] * 0.00005; oi[1] = y + di[1] * 0.00005; oi[2] = z + di[2] * 0.00005;
      const hi = rayTriangle(surf, oi, di, inward);
      if (hi) {
        why.pokingThrough++; tri = hi.tri; px = oi[0] + di[0] * hi.t; py = oi[1] + di[1] * hi.t; pz = oi[2] + di[2] * hi.t;
        through = facesWith(tri, d[0], d[1], d[2]);
        cameOut = through && hi.t <= poke;
      }
    }
    if (tri < 0 && near > 0) { // still nothing: cloth close by in any direction, away from its open edges
      const r = nearest(surf, o, near);
      if (r && !edges.near(r.q[0], r.q[1], r.q[2], margin)) { why.pokingNear++; tri = r.tri; px = r.q[0]; py = r.q[1]; pz = r.q[2]; }
    }
    const joint = tri < 0 && open ? shoulders.reduce((m, j) => Math.min(m, hypot(x - j[0], y - j[1], z - j[2])), Infinity) : Infinity;
    if (joint < (hanging ? Math.max(shoulder, HANG.shoulder) : shoulder)) { // in front of the armpit: cloth farther off
      const far = joint >= shoulder ? null : beneath(d) ?? (open.near(x, y, z, sight) ? null : clothAway(d) ?? (tilt > 0 ? around() : null));
      if (!far && hanging && !mouths.near(x, y, z, away)) {
        const r = rayTriangle(surf, o, d, reach), g = r && live[owner[r.tri]];
        if (g && !g.refuse && g.alphaMode !== 'BLEND' && !mouths.near(x + d[0] * r.t, y + d[1] * r.t, z + d[2] * r.t, cuff)) perhaps = owner[r.tri] + 1;
      }
      if (far) { farOff = true; tri = far.tri; px = x + far.d[0] * far.t; py = y + far.d[1] * far.t; pz = z + far.d[2] * far.t; }
    }
    if (tri < 0) return 0;
    const gi = owner[tri], g = live[gi], lt = local[tri];
    if (g.alphaMode === 'BLEND') { why.seeThrough++; return 0; }
    if (g.refuse) { why.forbidden++; return 0; }
    const i0 = g.idx[lt * 3], i1 = g.idx[lt * 3 + 1], i2 = g.idx[lt * 3 + 2];
    if (g.loose && (g.loose[i0] || g.loose[i1] || g.loose[i2])) {
      const far = hemOf[gi];
      if (farOff || !(h || cameOut) || Math.min(far[i0], far[i1], far[i2]) < deep) { why.loose++; return 0; }
      why.underLoose++;
    }
    if (!solidAt(g, lt, px, py, pz)) { why.lace++; return 0; }
    if (farOff) why.roundShoulder++;
    return gi + 1;
  };
  maps.forEach((M, mi) => {
    const C = covered[mi];
    for (let k = 0; k < M.w * M.h; k++) {
      if (!M.inside[k]) continue;
      let c = coverAt(M.pos[k * 3], M.pos[k * 3 + 1], M.pos[k * 3 + 2], M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]);
      // a texel showing two places of the body is covered only when both are
      const ex = c && M.extra.get(k);
      let came = cameOut;
      if (c && through) outside[mi][k] = 1;
      if (c && farOff) farAt[mi][k] = 1;
      if (ex) for (let i = 0; i < ex.length && c; i += 6) { if (!coverAt(ex[i], ex[i + 1], ex[i + 2], ex[i + 3], ex[i + 4], ex[i + 5])) c = 0; came &&= cameOut; }
      C[k] = c;
      if (!c && perhaps && maybe[mi]) maybe[mi][k] = perhaps;
      if (c && came) { came1[mi][k] = 1; why.comeOut++; }
    }
  });
  // the covered texels round such a spot go with it: the texture filter would leave its outline otherwise
  maps.forEach((M, mi) => {
    const C = covered[mi], S = came1[mi], spots = [];
    for (let k = 0; k < S.length; k++) if (S[k]) spots.push(k);
    for (const k of spots) {
      const x = k % M.w, y = (k / M.w) | 0;
      for (let yy = Math.max(0, y - 3); yy <= Math.min(M.h - 1, y + 3); yy++) for (let xx = Math.max(0, x - 3); xx <= Math.min(M.w - 1, x + 3); xx++) if (C[yy * M.w + xx]) S[yy * M.w + xx] = 1;
    }
  });
  const t1 = now();
  // the inset: hidden = covered with no uncovered skin point within `margin` and no open edge within it
  const lo = box[0].map((v) => v - out - margin), hi = box[1].map((v) => v + out + margin);
  const bare = [];
  maps.forEach((M, mi) => {
    const C = covered[mi];
    const push = (x, y, z) => { if (x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2]) bare.push(x, y, z); };
    for (let k = 0; k < M.w * M.h; k++) {
      if (M.inside[k] !== 1 || C[k]) continue;
      push(M.pos[k * 3], M.pos[k * 3 + 1], M.pos[k * 3 + 2]);
      const ex = M.extra.get(k);
      if (ex) for (let i = 0; i < ex.length; i += 6) push(ex[i], ex[i + 1], ex[i + 2]);
    }
  });
  const nearBare = pointGrid(bare, margin);
  const t2 = now();
  // of what would go, near an opening: which of it can be seen from somewhere all the same
  const spots = [], stays = [], farther = [];
  if (sight > 0) {
    const ask = (x, y, z, nx, ny, nz) => { if (open.near(x, y, z, sight) && !edges.near(x, y, z, margin) && !nearBare(x, y, z, margin)) spots.push(x, y, z, nx, ny, nz); };
    maps.forEach((M, mi) => {
      for (let k = 0; k < M.w * M.h; k++) {
        if (!covered[mi][k] || came1[mi][k] || outside[mi][k]) continue;
        ask(M.pos[k * 3], M.pos[k * 3 + 1], M.pos[k * 3 + 2], M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]);
        const ex = M.extra.get(k);
        if (ex) for (let i = 0; i < ex.length; i += 6) ask(ex[i], ex[i + 1], ex[i + 2], ex[i + 3], ex[i + 4], ex[i + 5]);
      }
    });
    maps.forEach((M, mi) => { for (let k = 0; k < M.w * M.h; k++) if (farAt[mi][k]) farther.push(M.pos[k * 3], M.pos[k * 3 + 1], M.pos[k * 3 + 2], M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]); });
    seenPast(farther, solid, parts, { grid, ups: STRAIGHT_IN }).forEach((yes, s) => { if (yes) stays.push(farther[s * 6], farther[s * 6 + 1], farther[s * 6 + 2]); });
    const seen = seenPast(spots, solid, parts, { grid });
    for (let s = 0; s < seen.length; s++) if (seen[s]) stays.push(spots[s * 6], spots[s * 6 + 1], spots[s * 6 + 2]);
    why.seenPast = stays.length / 3;
  }
  const nearSeen = pointGrid(stays, Math.max(round, 1e-4)), t3 = now();
  maps.forEach((M, mi) => {
    const C = covered[mi], H = hidden[mi];
    for (let k = 0; k < M.w * M.h; k++) {
      if (!C[k]) continue;
      const x = M.pos[k * 3], y = M.pos[k * 3 + 1], z = M.pos[k * 3 + 2];
      const came = came1[mi][k] === 1;
      if (!came && (nearBare(x, y, z, margin) || edges.near(x, y, z, margin))) continue;
      if (!came && !outside[mi][k] && nearSeen(x, y, z, round)) continue;
      const ex = M.extra.get(k);
      let ok = true;
      if (ex && !came) for (let i = 0; i < ex.length && ok; i += 6) if (nearBare(ex[i], ex[i + 1], ex[i + 2], margin) || nearSeen(ex[i], ex[i + 1], ex[i + 2], round) || edges.near(ex[i], ex[i + 1], ex[i + 2], margin)) ok = false;
      if (!ok) continue;
      H[k] = C[k];
      if (M.inside[k] !== 1) continue; // the gutter beside an island isn't skin
      const id = live[C[k] - 1].id;
      by[id] = (by[id] || 0) + 1;
    }
  });
  const t4 = now();
  // and what comes out through the cloth as her arms hang, of the skin that has cloth over it with her arms out
  if (hanging && open) {
    const P = [], borne = [], who = [];
    maps.forEach((M, mi) => {
      if (!M.borne) return;
      for (let k = 0; k < M.w * M.h; k++) {
        const g = covered[mi][k] || maybe[mi][k], x = M.pos[k * 3], y = M.pos[k * 3 + 1], z = M.pos[k * 3 + 2];
        if (!g || hidden[mi][k] || M.extra.has(k) || !shoulders.some((j) => hypot(x - j[0], y - j[1], z - j[2]) < Math.max(shoulder, HANG.shoulder)) || mouths.near(x, y, z, away)) continue;
        P.push(x, y, z); borne.push(M.borne[k * 2], M.borne[k * 2 + 1]); who.push([mi, k, g]);
      }
    });
    const spots = [];
    comesOut(P, borne, live, parts, hanging).forEach((yes, s) => { if (yes) spots.push(P[s * 3], P[s * 3 + 1], P[s * 3 + 2]); });
    const beside = pointGrid(spots, rim);
    why.hangsOut = spots.length / 3;
    who.forEach(([mi, k, g], s) => {
      if (!beside(P[s * 3], P[s * 3 + 1], P[s * 3 + 2], rim)) return;
      hidden[mi][k] = g;
      if (maps[mi].inside[k] === 1) by[live[g - 1].id] = (by[live[g - 1].id] || 0) + 1;
    });
  }
  return { covered, hidden, why, by, edges: edges.count, ms: { coverage: t1 - t0, sight: t3 - t2, inset: t4 - t3 + t2 - t1, hang: now() - t4 } };
}

// ---- writing it ---------------------------------------------------------------------------------------

// every texture slot of a material (base colour, MToon's, normal, emissive, …): → [{ slot }]
function textureSlots(m) {
  const out = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && /Texture$/.test(k) && Number.isInteger(v.index)) out.push(v);
      else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(m);
  return out;
}

// the bin with some buffer views' bytes replaced, every later view moved along (4-byte aligned)
function replaceViews(json, bin, swap) {
  const views = json.bufferViews.map((v, i) => ({ v, i, off: v.byteOffset || 0, len: v.byteLength })).filter((x) => (x.v.buffer ?? 0) === 0).sort((a, b) => a.off - b.off);
  for (let k = 1; k < views.length; k++) if (views[k].off < views[k - 1].off + views[k - 1].len) return null; // overlapping views: not moved
  const parts = [];
  let size = 0, at = 0;
  const pad = () => { const p = (4 - (size % 4)) % 4; if (p) { parts.push(new Uint8Array(p)); size += p; } };
  for (const x of views) {
    if (x.off > at) { const gap = bin.subarray(at, x.off); parts.push(gap); size += gap.length; } // bytes outside every view, kept
    pad();
    const bytes = swap.has(x.i) ? swap.get(x.i) : bin.subarray(x.off, x.off + x.len);
    x.v.byteOffset = size;
    x.v.byteLength = bytes.length;
    parts.push(bytes); size += bytes.length;
    at = x.off + x.len;
  }
  if (at < bin.length) { pad(); }
  pad();
  const outBin = new Uint8Array(size);
  let p = 0;
  for (const b of parts) { outBin.set(b, p); p += b.length; }
  return outBin;
}

// the bin with `bytes` added at its end, as a buffer view of its own (the last one)
function appendView(json, bin, bytes) {
  const at = bin.length + (4 - (bin.length % 4)) % 4, out = new Uint8Array(at + bytes.length);
  out.set(bin, 0); out.set(bytes, at);
  json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
  return out;
}

/**
 * Hide the skin under the worn items in a written avatar.vrm (VRMXA §5.2, D37). items: [{ id (closet entry id),
 * materials: [material indices in this file], hideSkin }]; opts.of: sha256 of closet.json (recorded on each
 * changed skin material as extras.vrmxaHidden { by, of }), and the coverage constants (HIDE).
 * opts.cloth: false leaves the clothes themselves whole (CLOTH UNDER OTHER CLOTH, above); otherwise what of an item lies unseen under another round
 * her shoulders and along her arms is left out as well, `report.cloth`: { entry id: triangles }. opts.worn: the items' ids, inner first, as they are
 * fitted (FITTING.md §5.5): which lies over which; without it, items' own order.
 * → { bytes (unchanged when nothing is hidden), report: { images: [{ image, materials, size, island, hidden, share }], by, why, skipped, shared, ms } }
 */
export function hideSkin(bytes, items, { of = null, cloth = true, worn = items.map((it) => it.id), ...opts } = {}) {
  const t0 = now();
  const { json, bin } = parseGlb(bytes);
  const W = worldMatrices(json);
  const garments = garmentsOf(json, bin, items, W);
  const report = { items: items.map((it) => ({ id: it.id, materials: [...(it.materials || [])], hideSkin: it.hideSkin !== false })), images: [], by: {}, why: null, skipped: [], shared: 0, edges: 0, cloth: {}, ms: {} };
  if (!garments.some((g) => g.skinned)) { report.ms.total = now() - t0; return { bytes, report }; }
  const { skins, skipped } = skinOf(json, bin, W);
  report.skipped = skipped;
  const tc = now(), parts = skins.flatMap((s) => s.parts);
  if (cloth && new Set(garments.map((g) => g.id)).size > 1) underCoat(garments, worn, underCloth(garments, worn, { shoulders: shouldersOf(json, W), arms: armsOf(json, W), parts }), hipsOf(json, W), { parts }).forEach((u, i) => { garments[i].under = u; });
  const msCloth = now() - tc;
  const pics = skins.map((s) => decodePng(bufferViewBytes(json, bin, json.images[s.image].bufferView)));
  const t1 = now(), hanging = hangingOf(json, W);
  if (hanging) for (const q of parts) q.borne = borneBy(q, hanging.of);
  const maps = skins.map((s, i) => positionMap(s.parts, pics[i].width, pics[i].height, opts));
  report.shared = maps.reduce((a, M) => a + M.extra.size, 0);
  const t2 = now();
  const cov = coverage(maps, garments, { shoulders: shouldersOf(json, W), hanging, ...opts, parts });
  report.why = cov.why; report.edges = cov.edges;
  const t3 = now();
  // which garment numbers belong to which entry: the record names entries in the order they were given
  const order = new Map(items.map((it, i) => [it.id, i]));
  const changed = new Map(); // image → new PNG bytes
  const byMaterial = new Map();
  skins.forEach((s, i) => {
    const H = cov.hidden[i], M = maps[i];
    let n = 0, island = 0;
    for (let k = 0; k < H.length; k++) { if (M.inside[k] === 1) island++; if (H[k] && M.inside[k] === 1) n++; }
    let any = false;
    for (let k = 0; k < H.length; k++) if (H[k]) { any = true; break; }
    report.images.push({ image: s.image, materials: s.materials, size: [M.w, M.h], island, hidden: n, share: island ? Math.round(n / island * 10000) / 100 : 0 });
    if (!any) return;
    const data = new Uint8Array(pics[i].data);
    const ids = new Set();
    const live = garments.filter((g) => g.skinned);
    for (let k = 0; k < H.length; k++) if (H[k]) { data[k * 4 + 3] = 0; ids.add(live[H[k] - 1].id); }
    changed.set(s.image, encodePng({ width: M.w, height: M.h, data }));
    const list = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    for (const mi of s.materials) byMaterial.set(mi, list);
  });
  report.by = cov.by;
  const trimmed = withoutCovered(json, garments, of);
  report.cloth = trimmed.by;
  if (!changed.size && !trimmed.swap.size) { report.ms = { decode: t1 - t0, maps: t2 - t1, cloth: msCloth, ...cov.ms, total: now() - t0 }; return { bytes, report }; }
  // the new pictures: in place when nothing but the changed skin materials uses the picture, else a picture of its own
  const users = new Map(); // image → Set of material indices using it in any slot
  (json.materials || []).forEach((m, mi) => { for (const s of textureSlots(m)) { const img = imageOfTexture(json, s.index); if (img == null) continue; let u = users.get(img); if (!u) users.set(img, (u = new Set())); u.add(mi); } });
  const swap = trimmed.swap;
  let outBin = bin;
  const appended = [];
  for (const [img, png] of changed) {
    const mine = new Set(skins.find((s) => s.image === img).materials);
    const shared = [...(users.get(img) || [])].some((mi) => !mine.has(mi));
    if (!shared) swap.set(json.images[img].bufferView, png);
    else appended.push([img, png, mine]);
  }
  if (swap.size) {
    const r = replaceViews(json, outBin, swap);
    if (r) outBin = r;
    else for (const [view, png] of swap) {
      const list = json.accessors.find((a) => a.bufferView === view);
      if (list) { outBin = appendView(json, outBin, png); list.bufferView = json.bufferViews.length - 1; continue; } // a shorter list of triangles
      const img = json.images.findIndex((im) => im.bufferView === view);
      appended.push([img, png, new Set(skins.find((s) => s.image === img).materials)]);
    }
  }
  for (const [img, png, mine] of appended) {
    outBin = appendView(json, outBin, png);
    json.images.push({ name: `${json.images[img].name || 'skin'} (hidden)`, bufferView: json.bufferViews.length - 1, mimeType: 'image/png' });
    const newImg = json.images.length - 1;
    const made = new Map();
    for (const mi of mine) for (const s of textureSlots(json.materials[mi])) {
      if (imageOfTexture(json, s.index) !== img) continue;
      if (!made.has(s.index)) { json.textures.push({ ...json.textures[s.index], source: newImg }); made.set(s.index, json.textures.length - 1); }
      s.index = made.get(s.index);
    }
  }
  for (const [mi, ids] of byMaterial) {
    const m = json.materials[mi];
    m.extras = { ...(m.extras || {}), vrmxaHidden: { by: ids, ...(of ? { of } : {}) } };
  }
  if (json.buffers?.[0]) json.buffers[0].byteLength = outBin.length;
  const outBytes = buildGlb(json, outBin);
  report.ms = { decode: t1 - t0, maps: t2 - t1, cloth: msCloth, ...cov.ms, write: now() - t3, total: now() - t0 };
  return { bytes: outBytes, report };
}

/**
 * The skin that is still seen outside the clothes that should cover it, in a written avatar.vrm: no cloth over it, a
 * garment right beneath it (within `beneath`, facing the same way: farther off it is the other side of a toe), and not hidden. What hideSkin leaves out isn't
 * counted, so this is what a person sees when she stands as she was fitted; how cloth moves is another matter.
 * → [{ item: the closet entry it comes through, texels, cm2 (about), at: [x, y, z] of its middle, in metres }], the largest first
 */
export function skinOutside(bytes, { out = HIDE.out, beneath = 0.015 } = {}) {
  const { json, bin } = parseGlb(bytes), W = worldMatrices(json), items = new Map();
  (json.nodes || []).forEach((n) => {
    const id = n.extras?.vrmxaFit?.item;
    if (id == null || n.mesh == null) return;
    for (const p of json.meshes[n.mesh].primitives) if (p.material != null) (items.get(id) ?? items.set(id, new Set()).get(id)).add(p.material);
  });
  const { skins } = skinOf(json, bin, W), of = new Set(skins.flatMap((s) => s.materials));
  const garments = garmentsOf(json, bin, [...items].map(([id, m]) => ({ id, materials: [...m].filter((i) => !of.has(i) && json.materials[i].extras?.[HAIR_MARK] !== 'piece') })), W).filter((g) => g.skinned && g.alphaMode !== 'BLEND');
  const found = new Map();
  if (!garments.length) return [];
  const surfaces = garments.map((g) => makeSurface(g.pos, g.idx, { cell: 0.02 })), o = [0, 0, 0], d = [0, 0, 0], back = [0, 0, 0];
  for (const s of skins) {
    const pic = decodePng(bufferViewBytes(json, bin, json.images[s.image].bufferView)), M = positionMap(s.parts, pic.width, pic.height);
    let area = 0, island = 0;
    for (const P of s.parts) for (let t = 0; t < P.idx.length; t += 3) {
      const [a, b, c] = [P.idx[t] * 3, P.idx[t + 1] * 3, P.idx[t + 2] * 3], V = P.pos, ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
      area += hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    }
    for (let k = 0; k < M.inside.length; k++) if (M.inside[k] === 1) island++;
    for (let k = 0; k < M.inside.length; k++) {
      if (M.inside[k] !== 1 || pic.data[k * 4 + 3] < 128) continue;
      const n = hypot(M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]) || 1;
      for (let c = 0; c < 3; c++) { o[c] = M.pos[k * 3 + c]; d[c] = M.nrm[k * 3 + c] / n; back[c] = -d[c]; }
      let hit = null, whose = -1;
      for (let g = 0; g < garments.length; g++) {
        if (rayTriangle(surfaces[g], o, d, out)) { hit = null; break; }
        const h = rayTriangle(surfaces[g], o, back, beneath);
        if (h && h.t > 0.0005 && (!hit || h.t < hit.t)) { hit = h; whose = g; }
      }
      if (!hit) continue;
      const g = garments[whose], V = g.pos, a = g.idx[hit.tri * 3] * 3, b = g.idx[hit.tri * 3 + 1] * 3, c = g.idx[hit.tri * 3 + 2] * 3;
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2], mx = uy * wz - uz * wy, my = uz * wx - ux * wz, mz = ux * wy - uy * wx;
      if (!(mx * d[0] + my * d[1] + mz * d[2] > 0.5 * hypot(mx, my, mz))) continue;
      const f = found.get(g.id) ?? found.set(g.id, { item: g.id, texels: 0, cm2: 0, at: [0, 0, 0] }).get(g.id);
      f.texels++; f.cm2 += (area / island) * 1e4;
      for (let c2 = 0; c2 < 3; c2++) f.at[c2] += o[c2];
    }
  }
  return [...found.values()].map((f) => ({ ...f, cm2: Math.round(f.cm2 * 10) / 10, at: f.at.map((v) => Math.round((v / f.texels) * 1000) / 1000) })).sort((a, b) => b.texels - a.texels);
}
