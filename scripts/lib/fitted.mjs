// Two garments made from Spec's own skin, for trying Spec-fit (PRD phase 5) in the app and the hand test
// (written by scripts/make-fixtures.mjs):
//   fixtures/items/fitted-top.vrmxw       Spec's torso and upper arms, 4 mm out: a fitted top with short sleeves
//   fixtures/items/fitted-trousers.vrmxw  Spec's hips and legs to the ankle, 5 mm out: fitted trousers
// Each vertex is a body-skin vertex pushed out along its normal, skinned as the skin is, with the bust bones
// folded into their humanoid ancestor as an item's writer folds them (VRMXW §5.3 rule 3, W21), so fitted by
// its bones the top doesn't follow Bust Size and Spec-fit has something to fix. Made from spec.vrm only.
// Deterministic: the same spec.vrm gives the same bytes.

import { createHash } from 'node:crypto';
import { parseGlb, readAccessor } from '../../src/glb.js';
import { parents } from '../../src/math.js';
import { extractItemModel } from '../../src/item-writer.js';
import { createItem, writeItem } from '../../src/vrmxw.js';
import { readSkin } from '../../src/fit/body.js';
import { vertexNormals } from '../../src/fit/geom.js';
import { humanBones } from '../../src/measure/bodyMeasure.js';

const T = '2026-11-17T00:00:00Z';
const GEN = 'vrmxa-core scripts/make-fixtures.mjs';
const uuid = (s) => { const h = createHash('sha256').update(s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const meta = { version: '1.0', authors: ['Xocialize LLC'], copyrightInformation: '© 2026 Xocialize LLC', licenseUrl: 'https://vrm.dev/licenses/1.0/',
  commercialUsage: 'corporation', creditNotation: 'unnecessary', allowRedistribution: true, modification: 'allowModificationRedistribution' };

// garments cut from Spec's own skin: → { spec, garment(json, bin, { name, labels, y, x, offset, color, shape }) }
function garmentMaker(specBytes) {
  const spec = parseGlb(specBytes);
  const body = readSkin(spec.json, spec.bin);
  const flat = Int32Array.from(body.tris.flat());
  const N = vertexNormals(body.verts, flat);
  const hb = humanBones(spec.json);
  const human = new Set(Object.values(hb));
  const par = parents(spec.json.nodes);
  const humanNode = (n) => { for (let k = n; k != null; k = par.get(k)) if (human.has(k)) return k; return n; };

  function garment(json, bin, { name, labels, y, x = null, offset, color, shape = null }) {
    const keep = body.tris.filter((t) => t.every((i) => labels.includes(body.label[i]) && body.verts[i * 3 + 1] >= y[0] && body.verts[i * 3 + 1] <= y[1] && (!x || (body.verts[i * 3] >= x[0] && body.verts[i * 3] <= x[1]))));
    const map = new Map(), src = [];
    for (const t of keep) for (const i of t) if (!map.has(i)) { map.set(i, src.length); src.push(i); }
    const n = src.length;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
    // one skin of the humanoid joints the garment uses, with Spec's inverse bind matrices
    const bodySkin = spec.json.skins[spec.json.nodes.find((nd) => nd.name === 'Body').skin];
    const ibm = readAccessor(spec.json, spec.bin, bodySkin.inverseBindMatrices);
    const used = [];
    const slot = new Map();
    const jointOf = (node) => { if (!slot.has(node)) { slot.set(node, used.length); used.push(node); } return slot.get(node); };
    src.forEach((i, k) => {
      for (let a = 0; a < 3; a++) { pos[k * 3 + a] = body.verts[i * 3 + a] + N[i * 3 + a] * offset; nrm[k * 3 + a] = N[i * 3 + a]; }
      uv[k * 2] = (Math.atan2(body.verts[i * 3], body.verts[i * 3 + 2]) / Math.PI + 1) / 2; uv[k * 2 + 1] = 1 - body.verts[i * 3 + 1] / 1.6;
      const acc = new Map();
      for (let j = 0; j < 4; j++) { const w = body.skin.weight[i * 4 + j]; if (w > 1e-6) { const hn = humanNode(body.skin.node[i * 4 + j]); acc.set(hn, (acc.get(hn) || 0) + w); } }
      [...acc.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4).forEach(([node, w], j) => { joints[k * 4 + j] = jointOf(node); weights[k * 4 + j] = w; });
    });
    if (shape) shape(pos, n);
    const ibms = new Float32Array(used.length * 16);
    used.forEach((node, k) => { const s = bodySkin.joints.indexOf(node); ibms.set(ibm.subarray(s * 16, s * 16 + 16), k * 16); });
    const idx = Uint32Array.from(keep.flatMap((t) => t.map((i) => map.get(i))));
    // append the buffers
    const parts = [];
    let len = bin.length;
    const view = (typed, target) => {
      const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      const pad = (4 - (len % 4)) % 4;
      if (pad) { parts.push(new Uint8Array(pad)); len += pad; }
      json.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: bytes.length, ...(target ? { target } : {}) });
      parts.push(bytes); len += bytes.length;
      return json.bufferViews.length - 1;
    };
    const accessor = (typed, componentType, type, count, extra = {}) => { json.accessors.push({ bufferView: view(typed, extra.target), componentType, count, type, ...(extra.min ? { min: extra.min, max: extra.max } : {}) }); return json.accessors.length - 1; };
    const min = [0, 1, 2].map((a) => Math.min(...Array.from({ length: n }, (_, k) => pos[k * 3 + a])));
    const max = [0, 1, 2].map((a) => Math.max(...Array.from({ length: n }, (_, k) => pos[k * 3 + a])));
    const attributes = {
      POSITION: accessor(pos, 5126, 'VEC3', n, { target: 34962, min, max }),
      NORMAL: accessor(nrm, 5126, 'VEC3', n, { target: 34962 }),
      TEXCOORD_0: accessor(uv, 5126, 'VEC2', n, { target: 34962 }),
      JOINTS_0: accessor(joints, 5123, 'VEC4', n, { target: 34962 }),
      WEIGHTS_0: accessor(weights, 5126, 'VEC4', n, { target: 34962 }),
    };
    const indices = accessor(idx, 5125, 'SCALAR', idx.length, { target: 34963 });
    json.materials.push({ name: `${name}_00_CLOTH`, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: 0, roughnessFactor: 1 },
      extensions: { VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: color.map((c) => c * 0.65), shadingToonyFactor: 0.9, shadingShiftFactor: 0 } } });
    json.meshes.push({ name, primitives: [{ attributes, indices, material: json.materials.length - 1 }] });
    json.skins.push({ name, joints: used, inverseBindMatrices: accessor(ibms, 5126, 'MAT4', used.length) });
    json.nodes.push({ name, mesh: json.meshes.length - 1, skin: json.skins.length - 1 });
    json.scenes[json.scene || 0].nodes.push(json.nodes.length - 1);
    const out = new Uint8Array(len);
    out.set(bin, 0);
    let o = bin.length;
    for (const p of parts) { out.set(p, o); o += p.length; }
    json.buffers[0].byteLength = out.length;
    return { bin: out, mesh: json.meshes.length - 1, vertices: n };
  }
  return { spec, garment };
}

/** The fitted top and trousers made from spec.vrm's bytes. → [{ file: 'items/fitted-top.vrmxw', bytes, vertices }] */
export async function fittedSamples(specBytes) {
  const { spec, garment } = garmentMaker(specBytes);
  const json = JSON.parse(JSON.stringify(spec.json));
  let bin = spec.bin.slice();
  const t = garment(json, bin, { name: 'FittedTop', labels: ['torso', 'armL', 'armR'], y: [0.9, 1.285], x: [-0.3, 0.3], offset: 0.004, color: [0.35, 0.55, 0.78] });
  bin = t.bin;
  const p = garment(json, bin, { name: 'FittedTrousers', labels: ['torso', 'legL', 'legR'], y: [0.16, 1.0], offset: 0.005, color: [0.28, 0.3, 0.36] });
  bin = p.bin;
  const dressed = { json, bin };
  const results = [];
  for (const [file, part, name, type, cls] of [['fitted-top', t, 'Fitted top', 'top'], ['fitted-trousers', p, 'Fitted trousers', 'pants']]) {
    const cut = extractItemModel(dressed, { prims: [[part.mesh, 0]], kind: 'worn', name: name.replace(/\s/g, '_'), generator: GEN });
    const item = await createItem({ id: uuid(`fitted ${file}`), created: T, generator: GEN, name, type, model: cut.glb, rig: cut.rig, meta: { ...meta },
      origin: { made: 'generated', source: 'scripts/make-fixtures.mjs from spec.vrm' }, tags: [`${type === 'top' ? 'top' : 'bottoms'}:fitted`] });
    results.push({ file: `items/${file}.vrmxw`, bytes: await writeItem(item), vertices: part.vertices });
    void cls;
  }
  return results;
}

/**
 * Shoes made from Spec's own feet (for the specification's fixtures): the skin below the ankle 4 mm out, the sole
 * thickened downward by `lift`, so the item sits at Spec's height and raises its wearer by `lift` (VRMXW §7.1).
 * → the item's bytes. opts: { id, name, lift, created, generator, meta }
 */
export async function shoeSample(specBytes, { id, name = 'Shoes', lift = 0.02, created = T, generator = GEN, meta: m = meta } = {}) {
  const { spec, garment } = garmentMaker(specBytes);
  const json = JSON.parse(JSON.stringify(spec.json));
  const sole = (pos, n) => { for (let k = 0; k < n; k++) if (pos[k * 3 + 1] < 0.015) pos[k * 3 + 1] -= lift; };
  const g = garment(json, spec.bin.slice(), { name: 'Shoes', labels: ['legL', 'legR'], y: [-1, 0.1], offset: 0.004, color: [0.42, 0.26, 0.16], shape: sole });
  const cut = extractItemModel({ json, bin: g.bin }, { prims: [[g.mesh, 0]], kind: 'worn', name: 'Shoes', generator });
  const item = await createItem({ id, created, generator, name, type: 'shoes', model: cut.glb, rig: cut.rig, meta: { ...m },
    fit: { method: 'bones', lift }, origin: { made: 'generated', source: 'Spec\'s own feet, 4 mm out, the sole thickened' }, tags: ['footwear:shoes'] });
  return writeItem(item);
}

/**
 * A dress made from Spec (for skin hidden under worn items, VRMXA §5.2 D37): a sleeveless bodice of Spec's torso
 * 4 mm out, to just below the hips, and a flared skirt over it from the hips to the knee, hung on eight spring
 * chains of two joints each, so most of it is loose (it swings away from the body) and hides nothing. With
 * `lace`, the bodice is alphaMode MASK with a picture whose upper band (above about 1.15 m) is lace: holes of
 * 2 × 2 texels every 6, so nothing is hidden under it there. → the item's bytes
 */
export async function dressSample(specBytes, { lace = false } = {}) {
  const { spec, garment } = garmentMaker(specBytes);
  const { encodePng } = await import('../../src/edit/png.js');
  const { worldMatrix, invert } = await import('../../src/math.js');
  const json = JSON.parse(JSON.stringify(spec.json));
  const b = garment(json, spec.bin.slice(), { name: 'DressBodice', labels: ['torso'], y: [0.88, 1.285], x: [-0.2, 0.2], offset: 0.004, color: [0.62, 0.2, 0.3] });
  let bin = b.bin;
  const parts = [];
  let len = bin.length;
  const view = (typed, target) => {
    const bytes = typed instanceof Uint8Array ? typed : new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (len % 4)) % 4;
    if (pad) { parts.push(new Uint8Array(pad)); len += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: bytes.length, ...(target ? { target } : {}) });
    parts.push(bytes); len += bytes.length;
    return json.bufferViews.length - 1;
  };
  const accessor = (typed, componentType, type, count, extra = {}) => { json.accessors.push({ bufferView: view(typed, extra.target), componentType, count, type, ...(extra.min ? { min: extra.min, max: extra.max } : {}) }); return json.accessors.length - 1; };
  if (lace) {
    const W = 256, data = new Uint8Array(W * W * 4).fill(255);
    // the bodice's v is 1 − y / 1.6: above y = 1.15 is v < 0.28, texel rows under 72
    for (let y = 0; y < 72; y++) for (let x = 0; x < W; x++) if (y % 6 < 2 && x % 6 < 2) data[(y * W + x) * 4 + 3] = 0;
    json.images = json.images || [];
    json.images.push({ name: 'DressLace', bufferView: view(encodePng({ width: W, height: W, data })), mimeType: 'image/png' });
    json.textures.push({ source: json.images.length - 1 });
    const m = json.materials[json.meshes[b.mesh].primitives[0].material];
    m.alphaMode = 'MASK'; m.alphaCutoff = 0.5;
    m.pbrMetallicRoughness.baseColorTexture = { index: json.textures.length - 1 };
    m.extensions.VRMC_materials_mtoon.shadeMultiplyTexture = { index: json.textures.length - 1 };
  }
  // the skirt: rings from the hips (0.92 m) to the knee (0.50 m), each 8 mm outside the hips' widest skin at its
  // angle, flaring 30 cm per metre down
  const body = readSkin(spec.json, spec.bin);
  const TOP = 0.92, HEM = 0.5, S = 32, R = 12, FLARE = 0.3;
  let cx = 0, cz = 0, cn = 0;
  const ring = [];
  for (let i = 0; i < body.verts.length / 3; i++) if (body.label[i] === 'torso' && Math.abs(body.verts[i * 3 + 1] - TOP) < 0.02) { ring.push(i); cx += body.verts[i * 3]; cz += body.verts[i * 3 + 2]; cn++; }
  cx /= cn; cz /= cn;
  const rTop = new Array(S).fill(0);
  for (const i of ring) {
    const dx = body.verts[i * 3] - cx, dz = body.verts[i * 3 + 2] - cz;
    const s = Math.floor(((Math.atan2(dx, dz) / (2 * Math.PI)) + 1) % 1 * S) % S;
    rTop[s] = Math.max(rTop[s], Math.hypot(dx, dz));
  }
  for (let s = 0; s < S; s++) if (!rTop[s]) rTop[s] = Math.max(rTop[(s + S - 1) % S], rTop[(s + 1) % S]);
  const radius = (s, y) => rTop[s % S] + 0.008 + FLARE * (TOP - y);
  // the chains: eight, under the hips, a joint at 0.80 m and one at 0.62 m each
  const hb = humanBones(spec.json);
  const hips = hb.hips;
  const Wh = worldMatrix(json.nodes, hips);
  const Ih = invert(Wh);
  const C = 8, Y1 = 0.8, Y2 = 0.62;
  const chainNodes = [];
  for (let c = 0; c < C; c++) {
    const a = (c / C) * 2 * Math.PI, s = (c / C) * S;
    const p1 = [cx + Math.sin(a) * radius(s, Y1), Y1, cz + Math.cos(a) * radius(s, Y1)];
    const p2 = [cx + Math.sin(a) * radius(s, Y2), Y2, cz + Math.cos(a) * radius(s, Y2)];
    const l1 = [Ih[0] * p1[0] + Ih[4] * p1[1] + Ih[8] * p1[2] + Ih[12], Ih[1] * p1[0] + Ih[5] * p1[1] + Ih[9] * p1[2] + Ih[13], Ih[2] * p1[0] + Ih[6] * p1[1] + Ih[10] * p1[2] + Ih[14]];
    json.nodes.push({ name: `Skirt_${c}_1`, translation: l1, children: [json.nodes.length + 1] });
    const n1 = json.nodes.length - 1;
    json.nodes.push({ name: `Skirt_${c}_2`, translation: [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]] });
    (json.nodes[hips].children ||= []).push(n1);
    chainNodes.push([n1, n1 + 1]);
  }
  const sb = json.extensions.VRMC_springBone ||= { specVersion: '1.0', springs: [] };
  sb.springs ||= [];
  for (let c = 0; c < C; c++) sb.springs.push({ name: `Skirt ${c}`, joints: chainNodes[c].map((node) => ({ node, hitRadius: 0.02, stiffness: 1, gravityPower: 0.4, gravityDir: [0, -1, 0], dragForce: 0.4 })) });
  if (!json.extensionsUsed.includes('VRMC_springBone')) json.extensionsUsed.push('VRMC_springBone');
  const used = [hips, ...chainNodes.flat()];
  const ibms = new Float32Array(used.length * 16);
  used.forEach((node, k) => ibms.set(invert(worldMatrix(json.nodes, node)), k * 16));
  const n = (S + 1) * R;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
  for (let r = 0; r < R; r++) for (let s = 0; s <= S; s++) {
    const k = r * (S + 1) + s, y = TOP - (TOP - HEM) * r / (R - 1), a = (s / S) * 2 * Math.PI, rad = radius(s, y);
    pos.set([cx + Math.sin(a) * rad, y, cz + Math.cos(a) * rad], k * 3);
    nrm.set([Math.sin(a), 0, Math.cos(a)], k * 3);
    uv.set([s / S, r / (R - 1)], k * 2);
    const f = (s / S) * C, ca = Math.floor(f) % C, cb = (ca + 1) % C, wb = f - Math.floor(f), wa = 1 - wb;
    const hipW = Math.max(0, Math.min(1, 1 - (TOP - y) / 0.105));
    const j = (c, d) => 1 + c * 2 + d; // slot of chain c's joint d in `used`
    if (y > Y1) {
      joints.set([0, j(ca, 0), j(cb, 0), 0], k * 4);
      weights.set([hipW, (1 - hipW) * wa, (1 - hipW) * wb, 0], k * 4);
    } else {
      const t = Math.max(0, Math.min(1, (Y1 - y) / (Y1 - Y2)));
      joints.set([j(ca, 0), j(ca, 1), j(cb, 0), j(cb, 1)], k * 4);
      weights.set([wa * (1 - t), wa * t, wb * (1 - t), wb * t], k * 4);
    }
  }
  const idx = [];
  for (let r = 0; r < R - 1; r++) for (let s = 0; s < S; s++) {
    const a = r * (S + 1) + s, b2 = a + 1, c2 = a + S + 1, d = c2 + 1;
    idx.push(a, c2, b2, b2, c2, d);
  }
  const min = [0, 1, 2].map((ax) => Math.min(...Array.from({ length: n }, (_, k) => pos[k * 3 + ax])));
  const max = [0, 1, 2].map((ax) => Math.max(...Array.from({ length: n }, (_, k) => pos[k * 3 + ax])));
  const attributes = {
    POSITION: accessor(pos, 5126, 'VEC3', n, { target: 34962, min, max }),
    NORMAL: accessor(nrm, 5126, 'VEC3', n, { target: 34962 }),
    TEXCOORD_0: accessor(uv, 5126, 'VEC2', n, { target: 34962 }),
    JOINTS_0: accessor(joints, 5123, 'VEC4', n, { target: 34962 }),
    WEIGHTS_0: accessor(weights, 5126, 'VEC4', n, { target: 34962 }),
  };
  const ia = Uint32Array.from(idx);
  const indices = accessor(ia, 5125, 'SCALAR', ia.length, { target: 34963 });
  const colour = [0.62, 0.2, 0.3];
  json.materials.push({ name: 'DressSkirt_00_CLOTH', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...colour, 1], metallicFactor: 0, roughnessFactor: 1 },
    extensions: { VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: colour.map((v) => v * 0.65), shadingToonyFactor: 0.9, shadingShiftFactor: 0 } } });
  json.meshes.push({ name: 'DressSkirt', primitives: [{ attributes, indices, material: json.materials.length - 1 }] });
  json.skins.push({ name: 'DressSkirt', joints: used, inverseBindMatrices: accessor(ibms, 5126, 'MAT4', used.length) });
  json.nodes.push({ name: 'DressSkirt', mesh: json.meshes.length - 1, skin: json.skins.length - 1 });
  json.scenes[json.scene || 0].nodes.push(json.nodes.length - 1);
  const out = new Uint8Array(len);
  out.set(bin, 0);
  let o = bin.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  json.buffers[0].byteLength = out.length;
  bin = out;
  const name = lace ? 'Lace dress' : 'Fitted dress';
  const cut = extractItemModel({ json, bin }, { prims: [[b.mesh, 0], [json.meshes.length - 1, 0]], kind: 'worn', name: name.replace(/\s/g, '_'), generator: GEN });
  const item = await createItem({ id: uuid(`fitted ${lace ? 'lace-dress' : 'dress'}`), created: T, generator: GEN, name, type: 'dress', model: cut.glb, rig: cut.rig, meta: { ...meta },
    origin: { made: 'generated', source: 'scripts/make-fixtures.mjs from spec.vrm' }, tags: ['onepiece:dress'] });
  return writeItem(item);
}
