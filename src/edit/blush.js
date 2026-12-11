// The blush in avatar.vrm (VRMXA §6.4, D45; EDITS.md §3.7): a primitive of the face mesh with a blended material of its
// own, whose alpha is the character's blush strength, and a VRM colour bind on each state's expression that raises the
// alpha to the state's blush. The face skin image is left unpainted, so the character's blush and a state's never add.
// Tried in three-vrm before it was decided (VRMX Studio's blush spike): within one colour level of the painted blush.

import { readAccessor } from '../glb.js';
import { appendView, blushOn, SHAPES } from './face.js';
import { encodePng } from './png.js';
import { blushRgb, blushAlpha, BLUSH_SPREAD } from './pixels.js';
import { STATES, STATE_TABLE, STATE_BLUSH_COLOUR } from '../states/index.js';
import { hypot } from '../math.js';

const FACE_SKIN = /(^|_)Face_\d+_SKIN/i;
/** The blush texture's size: the blush is soft, so 256 texels are enough (the spike: two pixels off by two levels). */
export const BLUSH_TEXELS = 256;
/** The blush material's name, and the `extras` key that marks it for apps that draw the blush themselves. */
export const BLUSH_MATERIAL = 'Blush';
export const BLUSH_MARK = 'vrmxaBlush';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWhite = (c) => !Array.isArray(c) || c.every((v) => Math.abs(v - 1) < 1e-3);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const round = (v) => Math.round(v * 1e6) / 1e6;

/**
 * What avatar.vrm's blush is: the character's own strength (0 when it has none), its colour, and each state's target.
 * face: the edit document's face (read); states: { [state]: state document }. → { rest, colour, targets } or null
 */
export function blushPlan(face, states = {}) {
  const rest = blushOn(face) ? clamp01(face.shapes?.blush ?? SHAPES.blush.def) : 0;
  const targets = {};
  for (const s of STATES) {
    const doc = states?.[s];
    if (isObj(doc) && Number.isFinite(doc.blush)) targets[s] = clamp01(doc.blush);
  }
  if (rest <= 0 && !Object.keys(targets).length) return null;
  const c = face?.colors?.cheek;
  return { rest, colour: isWhite(c) ? [...STATE_BLUSH_COLOUR] : c.map(clamp01), targets };
}

/** The blush texture: its colour everywhere, alpha the §3.7 profile at strength 1, over the whole UV square. */
function blushTexture(cheeks, colour, size = BLUSH_TEXELS) {
  const [r, g, b] = blushRgb(colour);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) { data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; }
  for (const c of cheeks) {
    const cx = c.u * size, cy = c.v * size;
    const rx = Math.max(1, c.ru * BLUSH_SPREAD * size), ry = Math.max(1, c.rv * BLUSH_SPREAD * size);
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(size - 1, Math.ceil(cy + ry)); y++)
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(size - 1, Math.ceil(cx + rx)); x++) {
        const t = hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
        if (t < 1) {
          const i = (y * size + x) * 4 + 3;
          data[i] = Math.max(data[i], Math.round(blushAlpha(t, 1) * 255));
        }
      }
  }
  return encodePng({ width: size, height: size, data });
}

/**
 * Write the blush into a model being baked. json: its glTF (changed in place); state: { bin } (replaced as views are
 * appended); cheeks: faceLandmarks().cheekUV; plan: blushPlan(). Run after the states' expressions are written, since
 * they replace whole expressions. → { material, primitives, triangles, binds } or null when there is nothing to write
 */
export function writeBlush(json, state, cheeks, plan) {
  if (!plan || !cheeks?.length) return null;
  const skinMats = new Set((json.materials || []).map((m, i) => (FACE_SKIN.test(m.name || '') ? i : -1)).filter((i) => i >= 0));
  if (!skinMats.size) return null;
  const boxes = cheeks.map((c) => ({ u0: c.u - c.ru * BLUSH_SPREAD, u1: c.u + c.ru * BLUSH_SPREAD, v0: c.v - c.rv * BLUSH_SPREAD, v1: c.v + c.rv * BLUSH_SPREAD }));
  // the face skin primitives' triangles under the blush, each primitive's own list
  const made = [];
  let triangles = 0;
  (json.meshes || []).forEach((mesh) => mesh.primitives.forEach((p) => {
    if (!skinMats.has(p.material) || p.indices == null || p.attributes?.TEXCOORD_0 == null || (p.mode ?? 4) !== 4) return;
    const uv = readAccessor(json, state.bin, p.attributes.TEXCOORD_0);
    const idx = readAccessor(json, state.bin, p.indices);
    const keep = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let k = 0; k < 3; k++) {
        const u = uv[idx[t + k] * 2], v = uv[idx[t + k] * 2 + 1];
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      if (boxes.some((b) => u1 >= b.u0 && u0 <= b.u1 && v1 >= b.v0 && v0 <= b.v1)) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    if (keep.length) { made.push({ mesh, prim: p, keep }); triangles += keep.length / 3; }
  }));
  if (!made.length) return null;
  // the texture and the material: the first face skin material's toon settings, blended, no outline, drawn first
  // among the blended parts
  let view;
  [state.bin, view] = appendView(json, state.bin, blushTexture(cheeks, plan.colour));
  json.images = json.images || [];
  json.images.push({ name: BLUSH_MATERIAL, bufferView: view, mimeType: 'image/png' });
  json.textures = json.textures || [];
  const skin = json.materials[made[0].prim.material];
  const sampler = json.textures[skin.pbrMetallicRoughness?.baseColorTexture?.index]?.sampler;
  json.textures.push({ source: json.images.length - 1, ...(sampler != null ? { sampler } : {}) });
  const tex = json.textures.length - 1;
  const mat = JSON.parse(JSON.stringify(skin));
  mat.name = BLUSH_MATERIAL;
  mat.alphaMode = 'BLEND';
  delete mat.alphaCutoff;
  mat.pbrMetallicRoughness = { ...(mat.pbrMetallicRoughness || {}), baseColorTexture: { index: tex, texCoord: 0 }, baseColorFactor: [1, 1, 1, round(plan.rest)] };
  const mt = mat.extensions?.VRMC_materials_mtoon;
  if (mt) {
    mt.shadeMultiplyTexture = { index: tex, texCoord: 0 };
    mt.transparentWithZWrite = false;
    mt.renderQueueOffsetNumber = -9;
    mt.outlineWidthMode = 'none';
    mt.outlineWidthFactor = 0;
    delete mt.outlineWidthMultiplyTexture;
  }
  mat.extras = { ...(isObj(mat.extras) ? mat.extras : {}), [BLUSH_MARK]: true };
  json.materials.push(mat);
  const material = json.materials.length - 1;
  for (const { mesh, prim, keep } of made) {
    const big = keep.some((i) => i > 65535);
    const ib = big ? new Uint32Array(keep) : new Uint16Array(keep);
    [state.bin, view] = appendView(json, state.bin, new Uint8Array(ib.buffer, ib.byteOffset, ib.byteLength), 34963);
    json.accessors.push({ bufferView: view, componentType: big ? 5125 : 5123, count: keep.length, type: 'SCALAR' });
    mesh.primitives.push({
      attributes: { ...prim.attributes }, indices: json.accessors.length - 1, material, mode: 4,
      ...(prim.targets ? { targets: prim.targets.map((t) => ({ ...t })) } : {}),
      ...(prim.extensions ? { extensions: JSON.parse(JSON.stringify(prim.extensions)) } : {}),
    });
  }
  // each state's bind on its expression (a preset written when the file has none)
  const ex = json.extensions?.VRMC_vrm?.expressions;
  const binds = [];
  if (ex) for (const [s, target] of Object.entries(plan.targets)) {
    const t = STATE_TABLE[s];
    const group = t.preset ? (ex.preset ||= {}) : (ex.custom ||= {});
    group[t.vrm] ||= { isBinary: false, morphTargetBinds: [], overrideBlink: 'none', overrideLookAt: 'none', overrideMouth: 'none' };
    const e = group[t.vrm];
    e.materialColorBinds = [...(e.materialColorBinds || []).filter((b) => b.material !== material), { material, type: 'color', targetValue: [1, 1, 1, round(target)] }];
    binds.push(t.vrm);
  }
  return { material, primitives: made.length, triangles, binds };
}
