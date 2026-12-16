// A plain model made wearable in four steps: Type, Place, Bind, Movement (PRD ITM-3; VRMXW §14, last row).
//
// Where each type goes is worked out in place.js. Here: Bind's rule (`bindToBody`): every vertex takes
//   the blended bone weights of the nearest points of the body, inverse to their distance, and for skirts,
//   dresses and coats the lower legs fold into the upper legs and part of the leg weight goes to the hips, so
//   the cloth doesn't tear between the legs.
// It works on glTF data; the body is always Spec's (the item is fitted
//   to Spec); "how closely it follows" sets how many neighbours share the weight and how fast their pull
//   falls off; "clean up stray pulls" drops weights of the far side's arm and leg; the result is cut by the one
//   item writer (extractItemModel), so the model is laid out as every other item. The Movement step adds no new
//   spring chains: a model that has springs keeps them, with their settings editable.

import { openShoes } from './open.js';
import { parseGlb, bufferViewBytes } from '../glb.js';
import { concat, clone } from '../bytes.js';
import { invert, parents, worldMatrix, transformPoint, IDENTITY, hypot } from '../math.js';
import { extractItemModel } from '../item-writer.js';
import { ITEM_TYPES } from '../vocab.js';
import { placeMatrix, specRig, WIDE } from '../import/onSpec.js';
import { plainPrims, boxOf, bodyOf, cleanWearPlace, setFeet } from './place.js';
import { gripOn } from './grip.js';

export { plainModelInfo, specLandmarks, autoPlace } from './place.js';

/** The four steps, in order. */
export const WEAR_STEPS = Object.freeze(['type', 'place', 'bind', 'movement']);

const SKIRT_LIKE = new Set(['dress', 'coat', 'skirt']);

// ---- step 3, Bind ---------------------------------------------------------------------------------------

function grid(pts, cell) {
  const g = new Map();
  for (let i = 0; i < pts.length / 3; i++) {
    const key = `${Math.floor(pts[i * 3] / cell)},${Math.floor(pts[i * 3 + 1] / cell)},${Math.floor(pts[i * 3 + 2] / cell)}`;
    let a = g.get(key);
    if (!a) g.set(key, (a = []));
    a.push(i);
  }
  return g;
}

function nearestK(g, pts, cell, p, k) {
  const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
  let best = [];
  for (let r = 0; r <= 16; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
      const a = g.get(`${cx + dx},${cy + dy},${cz + dz}`);
      if (!a) continue;
      for (const j of a) { const ex = p[0] - pts[j * 3], ey = p[1] - pts[j * 3 + 1], ez = p[2] - pts[j * 3 + 2]; best.push([j, ex * ex + ey * ey + ez * ez]); }
    }
    if (best.length >= k) {
      best.sort((a, b) => a[1] - b[1]);
      best = best.slice(0, k);
      if (Math.sqrt(best[k - 1][1]) <= r * cell) break;
    }
  }
  return best.slice(0, k);
}

const LOWER = { leftLowerLeg: 'leftUpperLeg', rightLowerLeg: 'rightUpperLeg', leftFoot: 'leftUpperLeg', rightFoot: 'rightUpperLeg', leftToes: 'leftUpperLeg', rightToes: 'rightUpperLeg' };
const sideOf = (bone) => (/^left/.test(bone) ? 1 : /^right/.test(bone) ? -1 : 0); // +X is the character's left

/**
 * The weights a point takes from Spec's body (`bindToBody`).
 *   follow (0..1): how closely it follows; lower shares the weight among more of the body, so cloth hangs freer
 *   clean: drop the far side's limbs (a sleeve tugged by the other arm)
 *   skirt: fold the lower legs into the upper and `legBlend` of the legs into the hips
 */
function weightsAt(body, g, cell, p, { follow, clean, skirt, legBlend }) {
  const k = Math.round(4 + (1 - follow) * 20);
  const power = 1 + follow * 2;
  const acc = new Map();
  for (const [j, d2] of nearestK(g, body.pts, cell, p, k)) {
    const w0 = 1 / (Math.pow(d2, power / 2) + 1e-9);
    for (const [b, w] of body.wts[j]) acc.set(b, (acc.get(b) || 0) + w * w0);
  }
  if (skirt) {
    for (const [b, w] of [...acc]) if (LOWER[b]) { acc.delete(b); acc.set(LOWER[b], (acc.get(LOWER[b]) || 0) + w); }
    for (const [b, w] of [...acc]) if (b === 'leftUpperLeg' || b === 'rightUpperLeg') { acc.set(b, w * (1 - legBlend)); acc.set('hips', (acc.get('hips') || 0) + w * legBlend); }
  }
  if (clean && Math.abs(p[0]) > 0.02) {
    const side = Math.sign(p[0]);
    for (const b of [...acc.keys()]) if (sideOf(b) === -side) acc.delete(b);
  }
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, x) => s + x[1], 0) || 1;
  return top.length ? top.map(([b, w]) => [b, w / sum]) : [['hips', 1]];
}

const align4 = (n) => (n + 3) & ~3;

/**
 * Steps 2 and 3 together: a plain model placed on Spec and bound, as an item's model cut by the one item writer.
 *   opts: { type, kind ('worn' | 'pin'), attach (pin), place, follow (0.7), clean (true), legBlend (0.6), name,
 *           grip (false: the hand is left open), around (which primitives are the handle: gripOn's) }
 * → { glb, rig, bones: [{ bone, share }] (worn: how much of the weight each bone takes), place, springs, lowest (the
 *   height of its lowest point on Spec, whose floor is y = 0), grip (gripOn's, for what is held) }
 */
export function bindToSpec(glb, spec, opts = {}) {
  const s = spec.bind ? spec : specRig(spec);
  const type = opts.type || 'charm';
  const kind = opts.kind || ITEM_TYPES[type]?.kind || 'worn';
  const place = cleanWearPlace(opts.place);
  const plain = parseGlb(glb);
  const prims = plainPrims(plain.json, plain.bin);
  if (!prims.length) throw new Error('the model has no triangles to wear');
  const box = boxOf(prims);
  const P = placeMatrix(place, box.centre, WIDE);
  for (const p of prims) {
    for (let i = 0; i < p.pos.length; i += 3) p.pos.set(transformPoint(P, [p.pos[i], p.pos[i + 1], p.pos[i + 2]]), i);
    if (p.nor) for (let i = 0; i < p.nor.length; i += 3) {
      const v = [P[0] * p.nor[i] + P[4] * p.nor[i + 1] + P[8] * p.nor[i + 2], P[1] * p.nor[i] + P[5] * p.nor[i + 1] + P[9] * p.nor[i + 2], P[2] * p.nor[i] + P[6] * p.nor[i + 1] + P[10] * p.nor[i + 2]];
      const l = hypot(...v) || 1;
      p.nor.set(v.map((x) => x / l), i);
    }
  }
  const sides = type === 'shoes' ? setFeet(prims, place, box.centre) : null;
  let lowest = Infinity; // where its lowest point stands on Spec, whose floor is y = 0 (a shoe's lift)
  for (const p of prims) for (let i = 1; i < p.pos.length; i += 3) lowest = Math.min(lowest, p.pos[i]);
  if (place.feet?.sole !== undefined) lowest = box.centre[1] + place.move[1] + place.feet.sole; // loose bits under a sole don't raise it
  if (sides && place.feet.open) openShoes(prims, sides, s, { room: place.feet.open, floor: lowest });
  // what autoPlace put in a hand: how the hand closes on it there (VRMXW §8.2)
  const hand = kind === 'pin' && place.hold ? { rightHand: 'right', leftHand: 'left' }[opts.attach || ITEM_TYPES[type]?.bone] : null;
  const grip = hand && opts.grip !== false ? gripOn(prims, s, hand, opts.around ? opts.around.map((k) => prims[k]) : null) : null;
  // Spec with the model added, so the one item writer cuts the item exactly as it cuts any other
  const json = clone(s.json);
  const parts = [];
  let off = align4(s.bin.length);
  const pad0 = off - s.bin.length;
  const view = (bytes, target) => {
    const bv = { buffer: 0, byteOffset: off, byteLength: bytes.length };
    if (target) bv.target = target;
    json.bufferViews.push(bv);
    parts.push(bytes);
    const pad = align4(bytes.length) - bytes.length;
    if (pad) parts.push(new Uint8Array(pad));
    off += align4(bytes.length);
    return json.bufferViews.length - 1;
  };
  const acc = (typed, componentType, type2, minmax = false) => {
    const nc = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type2];
    const a = { bufferView: view(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength)), componentType, count: typed.length / nc, type: type2 };
    if (minmax) {
      a.min = [0, 1, 2].map((c) => { let m = Infinity; for (let i = c; i < typed.length; i += 3) m = Math.min(m, typed[i]); return Math.fround(m); });
      a.max = [0, 1, 2].map((c) => { let m = -Infinity; for (let i = c; i < typed.length; i += 3) m = Math.max(m, typed[i]); return Math.fround(m); });
    }
    json.accessors.push(a);
    return json.accessors.length - 1;
  };
  // materials, textures, images and samplers of the plain model, carried over as they are
  const base = { materials: (json.materials ||= []).length, textures: (json.textures ||= []).length, images: (json.images ||= []).length, samplers: (json.samplers ||= []).length };
  for (const im of plain.json.images || []) {
    if (im.bufferView === undefined) throw new Error('the model refers to a picture outside the file; a model must be self-contained');
    json.images.push({ ...(im.name ? { name: im.name } : {}), mimeType: im.mimeType || 'image/png', bufferView: view(bufferViewBytes(plain.json, plain.bin, im.bufferView)) });
  }
  for (const sm of plain.json.samplers || []) json.samplers.push(clone(sm));
  for (const t of plain.json.textures || []) json.textures.push({ ...(t.sampler !== undefined ? { sampler: t.sampler + base.samplers } : {}), ...(t.source !== undefined ? { source: t.source + base.images } : {}) });
  const shift = (obj) => {
    if (Array.isArray(obj)) obj.forEach(shift);
    else if (obj && typeof obj === 'object') { if (Number.isInteger(obj.index) && ('texCoord' in obj || Object.keys(obj).every((k) => ['index', 'texCoord', 'scale', 'strength', 'extensions', 'extras'].includes(k)))) obj.index += base.textures; for (const v of Object.values(obj)) shift(v); }
  };
  for (const m of plain.json.materials || []) { const c = clone(m); shift(c); json.materials.push(c); }
  if (!(plain.json.materials || []).length) json.materials.push({ name: 'Item', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1], metallicFactor: 0, roughnessFactor: 0.9 } });
  for (const e of plain.json.extensionsUsed || []) if (!(json.extensionsUsed ||= []).includes(e)) json.extensionsUsed.push(e);
  // the mesh: skinned to Spec's humanoid bones by the body's weights (worn), or under one bone (pin)
  const body = bodyOf(s);
  const cell = 0.04;
  const g = grid(body.pts, cell);
  const settings = { follow: Math.min(1, Math.max(0, opts.follow ?? 0.7)), clean: opts.clean !== false, skirt: SKIRT_LIKE.has(type), legBlend: opts.legBlend ?? 0.6 };
  const boneList = [], boneIx = new Map();
  const bi = (b) => { if (!boneIx.has(b)) { boneIx.set(b, boneList.length); boneList.push(b); } return boneIx.get(b); };
  const share = new Map();
  const primsOut = prims.map((p) => {
    const attributes = { POSITION: acc(p.pos, 5126, 'VEC3', true) };
    if (p.nor) attributes.NORMAL = acc(p.nor, 5126, 'VEC3');
    if (p.uv) attributes.TEXCOORD_0 = acc(p.uv, 5126, 'VEC2');
    if (kind === 'worn') {
      const n = p.pos.length / 3;
      const J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
      const known = new Map(); // a seam's vertices stand in one place, and take one weight
      for (let i = 0; i < n; i++) {
        const at = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]], key = at.join();
        if (!known.has(key)) known.set(key, weightsAt(body, g, cell, at, settings));
        const w = known.get(key);
        w.forEach(([b, x], k) => { J[i * 4 + k] = bi(b); W[i * 4 + k] = x; share.set(b, (share.get(b) || 0) + x); });
      }
      attributes.JOINTS_0 = acc(J, 5123, 'VEC4');
      attributes.WEIGHTS_0 = acc(W, 5126, 'VEC4');
    }
    const max = p.idx.reduce((m, v) => Math.max(m, v), 0);
    const out = { attributes, indices: acc(max < 65536 ? Uint16Array.from(p.idx) : p.idx, max < 65536 ? 5123 : 5125, 'SCALAR'), mode: 4 };
    out.material = p.material !== undefined ? p.material + base.materials : base.materials;
    return out;
  });
  json.meshes.push({ name: opts.name || 'Item', primitives: primsOut });
  const meshIndex = json.meshes.length - 1;
  const node = { name: opts.name || 'Item', mesh: meshIndex };
  if (kind === 'worn') {
    const ibm = new Float32Array(boneList.length * 16);
    boneList.forEach((b, k) => ibm.set(s.ibm.get(b), k * 16));
    json.skins.push({ joints: boneList.map((b) => s.human.nodeOfBone[b]), inverseBindMatrices: acc(ibm, 5126, 'MAT4') });
    node.skin = json.skins.length - 1;
    json.nodes.push(node);
    json.scenes[json.scene || 0].nodes.push(json.nodes.length - 1);
  } else {
    const bone = opts.attach || ITEM_TYPES[type]?.bone || 'hips';
    const bn = s.human.nodeOfBone[bone];
    if (bn === undefined) throw new Error(`Spec has no bone "${bone}"`);
    node.matrix = invert(worldMatrix(s.json.nodes, bn, parents(s.json.nodes)));
    json.nodes.push(node);
    (json.nodes[bn].children ||= []).push(json.nodes.length - 1);
  }
  const bin = concat([s.bin, new Uint8Array(pad0), ...parts]);
  json.buffers = [{ byteLength: bin.length }];
  const cut = extractItemModel({ json, bin }, { prims: primsOut.map((_, i) => [meshIndex, i]), kind, attach: kind === 'pin' ? (opts.attach || ITEM_TYPES[type]?.bone || 'hips') : undefined, name: (opts.name || 'Item').replace(/[^\w-]+/g, '_') });
  const total = [...share.values()].reduce((a, b) => a + b, 0) || 1;
  return {
    glb: cut.glb, rig: cut.rig, place, springs: cut.springs, lowest, ...(grip ? { grip } : {}),
    bones: [...share].sort((a, b) => b[1] - a[1]).map(([bone, w]) => ({ bone, share: Math.round((w / total) * 1000) / 1000 })),
  };
}

/**
 * The four steps' result as an item (ITM-3): the bound model with its type, slot and fit rule, the licence
 * block and origin. → the item ({ manifest, entries }), not yet written (saveItem writes and checks it).
 * Shoes record how far they raise the wearer (VRMXW §7.1): the depth of their lowest point under Spec's floor where
 * they were placed, as outfitItem measures it, or opts.lift. Soles standing on that floor raise nobody.
 *   opts: as bindToSpec, plus { name, meta (required), origin, listing, tags, source (the file it came from), lift,
 *         extensions (createItem's) }
 */
export async function makeWearable(glb, spec, opts = {}) {
  const { createItem } = await import('../vrmxw.js');
  const b = bindToSpec(glb, spec, opts);
  const type = opts.type || 'charm';
  const t = ITEM_TYPES[type];
  const lift = type === 'shoes' ? opts.lift ?? Math.max(0, Math.round(-b.lowest * 10000) / 10000) : undefined;
  return {
    item: await createItem({
      model: b.glb, name: opts.name || 'Item', type, kind: opts.kind || t?.kind, attach: (opts.kind || t?.kind) === 'pin' ? (opts.attach || t?.bone) : undefined, ...(b.grip ? { fingers: b.grip.fingers } : {}),
      rig: b.rig, meta: opts.meta, tags: opts.tags || [], listing: opts.listing || null, ...(opts.extensions ? { extensions: opts.extensions } : {}), ...(lift !== undefined ? { lift } : {}),
      origin: { made: 'imported', ...(opts.source ? { source: opts.source } : {}), ...(opts.origin || {}), fit: 'four-steps', place: b.place, follow: opts.follow ?? 0.7 },
    }),
    bones: b.bones, place: b.place, ...(b.grip ? { grip: b.grip } : {}),
  };
}

/** Spec's skeleton read once, for the four steps (the same object specRig gives). */
export function wearSpec(specBytes) { return specRig(specBytes); }
