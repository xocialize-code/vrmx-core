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
//   - The garment met first must be skinned, not BLEND, solid around the point (MASK: a 5 × 5 patch of its
//     picture all at or over the cutoff, so lace and cut-outs never hide), not loose (no vertex of the
//     triangle weighs more than 0.2 on a spring joint the skin doesn't use), and not an item that forbids
//     hiding (fit.hideSkin: false). A first hit on any of these refuses: the skin under an open jacket over a
//     forbidding item stays.
//   - A covered texel is HIDDEN when it is more than `margin` from every open edge of the garments and from
//     every uncovered skin texel: a band of real skin is kept at each opening.
//   - Where the skin's UVs put two places of the body in one texel (more than 3 mm apart), it is hidden only
//     when every one of them is covered.
// The positions are the file's rest pose (each joint's world matrix times its inverse bind matrix), so the
// skin and the garments are compared in one space whatever the body edits and the shoes' lift did.

import { parseGlb, buildGlb, readAccessor, bufferViewBytes } from '../glb.js';
import { decodePng, encodePng } from '../edit/png.js';
import { makeSurface, rayTriangle, nearest } from '../fit/geom.js';
import { multiply, parents, localMatrix } from '../math.js';

export const HIDE = Object.freeze({ out: 0.03, inward: 0.025, near: 0.02, margin: 0.015, gutter: 4, shared: 0.003 });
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
  return { pos, nrm, idx, skinned, J, Wt, norm };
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

/**
 * Position maps (one per skin picture): each texel's point of the body and normal. → { w, h, pos, nrm,
 * inside (1 in an island, 2 gutter), extra: Map(texel → [x, y, z, nx, ny, nz, …]) for texels the UVs give
 * two places of the body more than `shared` apart }
 */
export function positionMap(parts, w, h, { gutter = HIDE.gutter, shared = HIDE.shared } = {}) {
  const pos = new Float32Array(w * h * 3), nrm = new Float32Array(w * h * 3), inside = new Uint8Array(w * h);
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
        next.push(j);
      }
    }
    front = next;
  }
  return { w, h, pos, nrm, inside, extra };
}

// ---- the garments -------------------------------------------------------------------------------------------

/**
 * The garments of a written avatar: every primitive whose material one of `items` brought.
 * items: [{ id (closet entry id), materials: [material indices], hideSkin (false: forbids hiding) }]
 * → [{ id, refuse, alphaMode, cutoff, skinned, pos, idx, uv, loose, pic }]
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
        id: it.id, refuse: it.hideSkin === false, material: p.material, alphaMode, cutoff: m.alphaCutoff ?? 0.5, skinned: r.skinned,
        pos: r.pos, idx: r.idx, uv: p.attributes.TEXCOORD_0 != null ? readAccessor(json, bin, p.attributes.TEXCOORD_0) : null, loose, pic,
      });
    }
  });
  return out;
}

// the open edges of the garments (edges of one triangle once coincident points are welded), sampled every 2 mm,
// in a grid of `cell`: → (p, r) → whether one is within r
function openEdges(garments, cell) {
  const pts = [];
  for (const g of garments) {
    const Q = 1e4, key = (i) => `${Math.round(g.pos[i * 3] * Q)},${Math.round(g.pos[i * 3 + 1] * Q)},${Math.round(g.pos[i * 3 + 2] * Q)}`;
    const keys = new Array(g.pos.length / 3);
    for (let i = 0; i < keys.length; i++) keys[i] = key(i);
    const edges = new Map();
    for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3], ka = keys[a], kb = keys[b];
      const e = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const r = edges.get(e);
      if (r) r.n++; else edges.set(e, { n: 1, a, b });
    }
    for (const { n, a, b } of edges.values()) {
      if (n !== 1) continue;
      const ax = g.pos[a * 3], ay = g.pos[a * 3 + 1], az = g.pos[a * 3 + 2], bx = g.pos[b * 3], by = g.pos[b * 3 + 1], bz = g.pos[b * 3 + 2];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.002));
      for (let s = 0; s <= steps; s++) pts.push(ax + (bx - ax) * s / steps, ay + (by - ay) * s / steps, az + (bz - az) * s / steps);
    }
  }
  return { count: pts.length / 3, near: pointGrid(pts, cell) };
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

// ---- coverage --------------------------------------------------------------------------------------------

/**
 * Which texels of each position map the garments hide. → { hidden: [Uint8Array per map, 0 or the hiding
 * garment's number + 1], covered: [Uint8Array], why: refused rays by reason, by: { entry id: hidden texels },
 * edges: open-edge samples, ms }
 */
export function coverage(maps, garments, { out = HIDE.out, inward = HIDE.inward, near = HIDE.near, margin = HIDE.margin } = {}) {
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
  const why = { seeThrough: 0, lace: 0, loose: 0, forbidden: 0, pokingThrough: 0, pokingNear: 0 };
  const covered = maps.map((M) => new Uint8Array(M.w * M.h));
  const hidden = maps.map((M) => new Uint8Array(M.w * M.h));
  const by = {};
  if (!nt) return { covered, hidden, why, by, edges: 0, ms: { coverage: 0, inset: 0 } };
  const surf = makeSurface(V, T, { cell: 0.02 });
  const box = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < V.length; i += 3) for (let c = 0; c < 3; c++) { box[0][c] = Math.min(box[0][c], V[i + c]); box[1][c] = Math.max(box[1][c], V[i + c]); }
  const edges = openEdges(live.filter((g) => g.alphaMode !== 'BLEND'), margin);
  const o = [0, 0, 0], d = [0, 0, 0], oi = [0, 0, 0], di = [0, 0, 0];
  // → 0 not covered, else the garment's number + 1
  const coverAt = (x, y, z, nx, ny, nz) => {
    if (x < box[0][0] - out || x > box[1][0] + out || y < box[0][1] - out || y > box[1][1] + out || z < box[0][2] - out || z > box[1][2] + out) return 0;
    const n = Math.hypot(nx, ny, nz) || 1;
    o[0] = x; o[1] = y; o[2] = z; d[0] = nx / n; d[1] = ny / n; d[2] = nz / n;
    let tri = -1, px = 0, py = 0, pz = 0;
    const h = rayTriangle(surf, o, d, out);
    if (h) { tri = h.tri; px = x + d[0] * h.t; py = y + d[1] * h.t; pz = z + d[2] * h.t; }
    else if (inward > 0) { // nothing over it: cloth beneath it (the skin poking out through it)?
      di[0] = -d[0]; di[1] = -d[1]; di[2] = -d[2];
      oi[0] = x + di[0] * 0.00005; oi[1] = y + di[1] * 0.00005; oi[2] = z + di[2] * 0.00005;
      const hi = rayTriangle(surf, oi, di, inward);
      if (hi) { why.pokingThrough++; tri = hi.tri; px = oi[0] + di[0] * hi.t; py = oi[1] + di[1] * hi.t; pz = oi[2] + di[2] * hi.t; }
    }
    if (tri < 0 && near > 0) { // still nothing: cloth close by in any direction, away from its open edges
      const r = nearest(surf, o, near);
      if (r && !edges.near(r.q[0], r.q[1], r.q[2], margin)) { why.pokingNear++; tri = r.tri; px = r.q[0]; py = r.q[1]; pz = r.q[2]; }
    }
    if (tri < 0) return 0;
    const gi = owner[tri], g = live[gi], lt = local[tri];
    if (g.alphaMode === 'BLEND') { why.seeThrough++; return 0; }
    if (g.refuse) { why.forbidden++; return 0; }
    if (g.loose && (g.loose[g.idx[lt * 3]] || g.loose[g.idx[lt * 3 + 1]] || g.loose[g.idx[lt * 3 + 2]])) { why.loose++; return 0; }
    if (!solidAt(g, lt, px, py, pz)) { why.lace++; return 0; }
    return gi + 1;
  };
  maps.forEach((M, mi) => {
    const C = covered[mi];
    for (let k = 0; k < M.w * M.h; k++) {
      if (!M.inside[k]) continue;
      let c = coverAt(M.pos[k * 3], M.pos[k * 3 + 1], M.pos[k * 3 + 2], M.nrm[k * 3], M.nrm[k * 3 + 1], M.nrm[k * 3 + 2]);
      // a texel showing two places of the body is covered only when both are
      const ex = c && M.extra.get(k);
      if (ex) for (let i = 0; i < ex.length && c; i += 6) if (!coverAt(ex[i], ex[i + 1], ex[i + 2], ex[i + 3], ex[i + 4], ex[i + 5])) c = 0;
      C[k] = c;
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
  maps.forEach((M, mi) => {
    const C = covered[mi], H = hidden[mi];
    for (let k = 0; k < M.w * M.h; k++) {
      if (!C[k]) continue;
      const x = M.pos[k * 3], y = M.pos[k * 3 + 1], z = M.pos[k * 3 + 2];
      if (nearBare(x, y, z, margin) || edges.near(x, y, z, margin)) continue;
      const ex = M.extra.get(k);
      let ok = true;
      if (ex) for (let i = 0; i < ex.length && ok; i += 6) if (nearBare(ex[i], ex[i + 1], ex[i + 2], margin) || edges.near(ex[i], ex[i + 1], ex[i + 2], margin)) ok = false;
      if (!ok) continue;
      H[k] = C[k];
      const id = live[C[k] - 1].id;
      by[id] = (by[id] || 0) + 1;
    }
  });
  return { covered, hidden, why, by, edges: edges.count, ms: { coverage: t1 - t0, inset: now() - t1 } };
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

/**
 * Hide the skin under the worn items in a written avatar.vrm (VRMXA §5.2, D37). items: [{ id (closet entry id),
 * materials: [material indices in this file], hideSkin }]; opts.of: sha256 of closet.json (recorded on each
 * changed skin material as extras.vrmxaHidden { by, of }), and the coverage constants (HIDE).
 * → { bytes (unchanged when nothing is hidden), report: { images: [{ image, materials, size, island, hidden, share }], by, why, skipped, shared, ms } }
 */
export function hideSkin(bytes, items, { of = null, ...opts } = {}) {
  const t0 = now();
  const { json, bin } = parseGlb(bytes);
  const W = worldMatrices(json);
  const garments = garmentsOf(json, bin, items, W);
  const report = { items: items.map((it) => ({ id: it.id, materials: [...(it.materials || [])], hideSkin: it.hideSkin !== false })), images: [], by: {}, why: null, skipped: [], shared: 0, edges: 0, ms: {} };
  if (!garments.some((g) => g.skinned)) { report.ms.total = now() - t0; return { bytes, report }; }
  const { skins, skipped } = skinOf(json, bin, W);
  report.skipped = skipped;
  const pics = skins.map((s) => decodePng(bufferViewBytes(json, bin, json.images[s.image].bufferView)));
  const t1 = now();
  const maps = skins.map((s, i) => positionMap(s.parts, pics[i].width, pics[i].height, opts));
  report.shared = maps.reduce((a, M) => a + M.extra.size, 0);
  const t2 = now();
  const cov = coverage(maps, garments, opts);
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
  if (!changed.size) { report.ms = { decode: t1 - t0, maps: t2 - t1, ...cov.ms, total: now() - t0 }; return { bytes, report }; }
  // the new pictures: in place when nothing but the changed skin materials uses the picture, else a picture of its own
  const users = new Map(); // image → Set of material indices using it in any slot
  (json.materials || []).forEach((m, mi) => { for (const s of textureSlots(m)) { const img = imageOfTexture(json, s.index); if (img == null) continue; let u = users.get(img); if (!u) users.set(img, (u = new Set())); u.add(mi); } });
  const swap = new Map();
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
    else for (const [view, png] of swap) { const img = json.images.findIndex((im) => im.bufferView === view); appended.push([img, png, new Set(skins.find((s) => s.image === img).materials)]); }
  }
  for (const [img, png, mine] of appended) {
    const pad = (4 - (outBin.length % 4)) % 4;
    const grown = new Uint8Array(outBin.length + pad + png.length);
    grown.set(outBin, 0); grown.set(png, outBin.length + pad);
    json.bufferViews.push({ buffer: 0, byteOffset: outBin.length + pad, byteLength: png.length });
    outBin = grown;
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
  report.ms = { decode: t1 - t0, maps: t2 - t1, ...cov.ms, write: now() - t3, total: now() - t0 };
  return { bytes: outBytes, report };
}
