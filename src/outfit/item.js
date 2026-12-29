// A garment built from a recipe, written as a VRMX-W item (OUTFIT-PLAN.md §4 step 3, slice 3).
//
// The garment's parts are added to Spec's own glTF: a worn garment on Spec's body skin (its joints are the body
// skin's), a hat as a mesh under the head. The one item writer then cuts the item out of it, as it cuts any other
// (`extractItemModel`): Spec's inverse bind matrices, helper bones folded into their humanoid ancestor, the skeleton
// pruned. The recipe goes with the item as the editable source it was made from (VRMX-W §10, W14), with every value
// written out, the under-garment flare and the builder's version, so the garment can be built again.
//
// A look with a pattern, or trim of another colour, is baked into a texture for each part (./bake.js) and drawn as
// MToon's base colour and shade multiply textures; a flat look is one MToon colour, with no texture. A look with a
// lining colour draws the cloth one-sided and adds its inside as a second primitive of each part, the same vertices
// with normals turned and triangles wound the other way, in the lining colour (`liningOf`). A part whose cloth is
// cut out (a lace edge) has a lining with the same holes: a texture of its own (./bake.js liningLook).
//
// A look whose pattern is a picture (./picture.js) is given the picture's kept bytes with the recipe. The item keeps
// them beside its recipe, as `pictures/<id>.png` in the same extension, so its source is whole: the recipe and the
// picture paint the item's textures again. Without the picture the item is not made.

import { AS_BEFORE } from './then.js';
import { clone } from '../bytes.js';
import { parseGlb, readAccessor, bufferViewBytes } from '../glb.js';
import { invert, multiply, parents, worldMatrix } from '../math.js';
import { extractItemModel, textureRefs } from '../item-writer.js';
import { createItem, writeItem, readItem } from '../vrmxw.js';
import { itemTypeOf, itemLayerOf, FAMILIES } from './families.js';
import { PRESETS } from './presets.js';
import { RECIPE_VERSION, checkRecipe } from './recipe.js';
import { outfitBody } from './body.js';
import { makeGarment, buildValues, BAND_NAMES, HANG_NAMES, OUTFIT_BUILDER_VERSION } from './build.js';
import { underOf, wornOver, buildOutfit } from './layers.js';
import { rigRest } from './swing.js';
import { needsBake, partLooks, liningLook, bakePart, encodePng, OUTFIT_BAKE_VERSION } from './bake.js';
import { PICTURE_ID, pictureId, picturesIn, readPicture } from './picture.js';
import { addChange } from './place.js';

export { underOf };

/** The extension an outfit item keeps its recipe in, and the file inside it. */
export const OUTFIT_EXTENSION = 'x-xocialize.outfit-recipe';
export const OUTFIT_RECIPE_FILE = 'recipe.json';
/** The folder inside the extension for the pictures a recipe's look names, each `<id>.png`. */
export const OUTFIT_PICTURES = 'pictures';
export const OUTFIT_TOOL = 'VRMX outfit builder (vrmx-core)';

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLinear = (hex) => [1, 3, 5].map((i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16) / 255));

/**
 * The flat MToon colours a garment is drawn with, from its look: the base colour (linear), the shade a little darker
 * and cooler, and the toony factor. The item's material and a designer's preview both take them from here.
 * → { base: [r, g, b], shade: [r, g, b], toony }
 */
export function lookColours(recipe) {
  const base = hexLinear(recipe.look?.colors?.base || '#808080');
  return { base, shade: [base[0] * 0.62, base[1] * 0.6, base[2] * 0.68], toony: recipe.look?.shading === 'soft' ? 0.5 : 0.9 };
}

/** The id of the picture a recipe's look repeats as its pattern, or null when its pattern is not a picture. */
export function pictureOf(recipe) {
  const p = recipe?.look?.pattern;
  return p?.type === 'image' && typeof p.image === 'string' && p.image ? p.image : null;
}

/**
 * Whether any part of a recipe's garment is painted into a texture: its cloth, or a collar, cuffs, a hood, a frill or a
 * petticoat whose own look needs one (./bake.js partLooks). parts: the garment's, as built; without them, as if every
 * such part the values ask for were built (a sleeve too short for its cuff has none).
 */
export function bakesAny(recipe, parts = null) {
  const v = recipe.values || {};
  // (a garment with a hood has no collar, ./build.js)
  const hooded = !!v.hood && v.hood !== 'none';
  parts ||= [{ name: 'shell' }, ...BAND_NAMES.filter((name) => v[name] && v[name] !== 'none' && !(hooded && name === 'collar')).map((name) => ({ name })), ...(hooded ? [{ name: 'hood' }] : []), ...HANG_NAMES.filter((name) => v[name] > 0).map((name) => ({ name }))];
  return partLooks(recipe.look, parts).some(needsBake);
}

/** Whether a look has a lining (a lining colour). */
export const hasLining = (look) => !!look?.colors?.lining;

/** The lining's flat MToon colours, as lookColours gives the cloth's. */
export function liningColours(recipe) {
  return lookColours({ look: { shading: recipe.look?.shading, colors: { base: recipe.look?.colors?.lining || '#808080' } } });
}

/**
 * A part's lining: the same cloth seen from inside, its normals turned and its triangles wound the other way (the
 * cloth's triangles face out). The item's lining primitive and a designer's preview both take it from here.
 * → { normal, index }
 */
export function liningOf(part) {
  const normal = new Float32Array(part.normal.length);
  for (let i = 0; i < normal.length; i++) normal[i] = -part.normal[i];
  const I = part.index, index = new I.constructor(I.length);
  for (let t = 0; t < I.length; t += 3) { index[t] = I[t]; index[t + 1] = I[t + 2]; index[t + 2] = I[t + 1]; }
  return { normal, index };
}

// one flat MToon material in the look's colours (or the lining's); one-sided when the cloth is lined
function lookMaterial(recipe, name, { lining = false } = {}) {
  const { base, shade, toony } = lining ? liningColours(recipe) : lookColours(recipe);
  return {
    name: `${name}_MToon`,
    doubleSided: !hasLining(recipe.look),
    pbrMetallicRoughness: { baseColorFactor: [...base, 1], metallicFactor: 0, roughnessFactor: 1 },
    extensions: {
      VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: shade, shadingToonyFactor: toony, shadingShiftFactor: 0 },
    },
  };
}

/** The shade a baked texture is multiplied by: the flat look's shade over its base, a little darker and cooler. */
export const BAKED_SHADE = Object.freeze([0.62, 0.6, 0.68]);

// an MToon material drawn from a baked texture: white factors, the texture as base colour and as shade multiply
function bakedMaterial(recipe, name, texture, cutOut = false) {
  const { toony } = lookColours(recipe);
  return {
    name: `${name}_MToon`,
    doubleSided: !hasLining(recipe.look),
    // paint with holes in it (a lace edge, ./bake.js): the texture's alpha cuts them out
    ...(cutOut ? { alphaMode: 'MASK', alphaCutoff: 0.5 } : {}),
    pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: texture }, metallicFactor: 0, roughnessFactor: 1 },
    extensions: {
      VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: [...BAKED_SHADE], shadeMultiplyTexture: { index: texture }, shadingToonyFactor: toony, shadingShiftFactor: 0 },
    },
  };
}

// accessors and buffer views appended to a parsed glTF (its one buffer)
function appender(json, bin) {
  const parts = [bin];
  let off = bin.length;
  const pad = () => { const p = (4 - (off % 4)) % 4; if (p) { parts.push(new Uint8Array(p)); off += p; } };
  pad();
  // raw bytes (an image) as a buffer view → its index
  const view = (bytes) => {
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: bytes.length });
    parts.push(bytes); off += bytes.length; pad();
    return json.bufferViews.length - 1;
  };
  const acc = (typed, componentType, type, minmax = false) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: bytes.length });
    parts.push(bytes); off += bytes.length; pad();
    const nc = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const a = { bufferView: json.bufferViews.length - 1, componentType, count: typed.length / nc, type };
    if (minmax) {
      a.min = [0, 1, 2].map((c) => { let m = Infinity; for (let i = c; i < typed.length; i += 3) m = Math.min(m, typed[i]); return m; });
      a.max = [0, 1, 2].map((c) => { let m = -Infinity; for (let i = c; i < typed.length; i += 3) m = Math.max(m, typed[i]); return m; });
    }
    json.accessors.push(a);
    return json.accessors.length - 1;
  };
  const done = () => {
    const out = new Uint8Array(off);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    json.buffers = [{ byteLength: out.length }];
    return out;
  };
  return { acc, view, done };
}

// A garment's own bones (./swing.js) written into the model it is cut from: a node each, under the bone or the own
// bone it hangs from, where it sits on Spec; one that follows a humanoid bone stands as that bone stands, with a
// rotation constraint to it (VRMC_node_constraint); a skin that is the body's with these joints after it, which is
// what a part's joints past the body's index; and their springs, with the colliders they need on the body's bones
// (VRMX-W §5.5). → the skin's index
export function writeRig(json, srcBin, body, rig, name, acc) {
  const par = parents(json.nodes), hb = json.extensions.VRMC_vrm.humanoid.humanBones;
  const nodeOf = (bone) => { const n = hb[bone]?.node; if (n == null) throw new Error(`Spec has no ${bone} bone for the garment's own bones`); return n; };
  const first = json.nodes.length;
  // the rig at rest (./swing.js rigRest: where each bone stands, and a collider in its bone's frame)
  const rest = rigRest(rig, (bone) => worldMatrix(json.nodes, nodeOf(bone), par));
  let follows = false;
  for (const b of rest.bones) {
    const parent = typeof b.parent === 'string' ? nodeOf(b.parent) : first + b.parent;
    const node = { name: b.name, translation: b.translation };
    if (b.follow) {
      if (b.rotation) node.rotation = b.rotation;
      node.extensions = { VRMC_node_constraint: { specVersion: '1.0', constraint: { rotation: { source: nodeOf(b.follow.bone), weight: b.follow.weight } } } };
      follows = true;
    }
    json.nodes.push(node);
    (json.nodes[parent].children ||= []).push(json.nodes.length - 1);
  }
  const src = json.skins[body.skinIndex], J = src.joints.length;
  const ibm = new Float32Array((J + rest.bones.length) * 16);
  ibm.set(readAccessor(json, srcBin, src.inverseBindMatrices));
  rest.bones.forEach((b, i) => ibm.set(invert(b.world), (J + i) * 16));
  json.skins.push({ joints: [...src.joints, ...rest.bones.map((_, i) => first + i)], inverseBindMatrices: acc(ibm, 5126, 'MAT4'), ...(src.skeleton !== undefined ? { skeleton: src.skeleton } : {}) });
  const sb = (json.extensions.VRMC_springBone ||= { specVersion: '1.0' });
  sb.colliders ||= []; sb.colliderGroups ||= []; sb.springs ||= [];
  const c0 = sb.colliders.length;
  for (const c of rest.colliders) sb.colliders.push({ node: nodeOf(c.bone), shape: { capsule: { offset: c.offset, radius: c.radius, tail: c.tail } } });
  // a group for each set of colliders a spring meets: one of them all, where none says which (./swing.js `meets`)
  const groups = new Map(), all = rest.colliders.map((_, i) => i);
  const groupOf = (meets) => {
    const key = meets.join();
    if (!groups.has(key)) groups.set(key, sb.colliderGroups.push({ name: `${name}_legs${groups.size ? `_${groups.size + 1}` : ''}`, colliders: meets.map((i) => c0 + i) }) - 1);
    return groups.get(key);
  };
  if (!rest.springs.some((sp) => sp.meets)) groupOf(all);
  for (const sp of rest.springs) {
    sb.springs.push({
      name: sp.name,
      joints: sp.joints.map((j) => ({ node: first + j.bone, hitRadius: j.hitRadius, stiffness: j.stiffness, gravityPower: j.gravityPower, gravityDir: j.gravityDir, dragForce: j.dragForce })),
      ...(sp.colliders ? { colliderGroups: [groupOf(sp.meets ?? all)] } : {}),
    });
  }
  json.extensionsUsed ||= [];
  if (!json.extensionsUsed.includes('VRMC_springBone')) json.extensionsUsed.push('VRMC_springBone');
  if (follows && !json.extensionsUsed.includes('VRMC_node_constraint')) json.extensionsUsed.push('VRMC_node_constraint');
  return json.skins.length - 1;
}

const safeName = (name) => name.replace(/[^\w-]+/g, '_');

/**
 * The name a garment's model was written under, read back from its mesh's name: garmentModel names the mesh it cuts
 * `${the name made safe}_${the name}` (item-writer.js extractItemModel puts its label before the source mesh's name).
 * → the name, or null where the mesh's name is not of that shape
 */
export function garmentNameOf(meshName) {
  if (typeof meshName !== 'string') return null;
  for (let i = meshName.indexOf('_'); i >= 0; i = meshName.indexOf('_', i + 1)) {
    const name = meshName.slice(i + 1);
    if (name && safeName(name) === meshName.slice(0, i)) return name;
  }
  return null;
}

// Materials carried from another model into this one as they are, each once, with their textures, samplers and
// pictures (the pictures' bytes untouched). → (that model's material index) → this model's
function carrier(json, view, from) {
  const mats = new Map(), texs = new Map(), imgs = new Map(), samps = new Map();
  const once = (map, k, make) => { if (!map.has(k)) map.set(k, make()); return map.get(k); };
  const image = (i) => once(imgs, i, () => {
    const img = from.json.images[i];
    if (img.bufferView === undefined) throw new Error(`picture ${i} of the look to carry is outside its file`);
    (json.images ||= []).push({ ...(img.name ? { name: img.name } : {}), mimeType: img.mimeType || 'image/png', bufferView: view(bufferViewBytes(from.json, from.bin, img.bufferView)) });
    return json.images.length - 1;
  });
  const sampler = (i) => once(samps, i, () => { (json.samplers ||= []).push(clone(from.json.samplers[i])); return json.samplers.length - 1; });
  const texture = (i) => once(texs, i, () => {
    const t = from.json.textures[i], out = { ...clone(t) };
    if (t.source !== undefined) out.source = image(t.source);
    if (t.sampler !== undefined) out.sampler = sampler(t.sampler);
    (json.textures ||= []).push(out);
    return json.textures.length - 1;
  });
  return (i) => once(mats, i, () => {
    if (!from.json.materials?.[i]) throw new Error('a part of the look to carry has no material');
    const mat = clone(from.json.materials[i]), refs = [];
    textureRefs(mat, refs);
    for (const ref of refs) ref.index = texture(ref.index);
    json.materials.push(mat);
    return json.materials.length - 1;
  });
}

/**
 * A built garment as an item's model, cut out of Spec. spec: Spec's bytes or { json, bin }; built: makeGarment's.
 * opts.pictures: { id: tile } (./picture.js readPictures), for a look whose pattern is a picture.
 * opts.lookOf: the look of another model of this same garment, carried as it is in place of the recipe's (its
 * materials, textures and pictures untouched, and its UVs): { json, bin, prim: (k, lining) → that model's primitive
 * for built part k, its cloth or its lining }. Nothing is baked. The mesh, the bones, the weights and the springs are
 * the ones written from `built` either way (wearing uses it: fit/worn.js recipeRig).
 * → { glb, rig, kind ('worn' | 'pin'), attach (for a pin), springs }
 */
export function garmentModel(spec, body, built, recipe, { name = 'Garment', pictures = null, lookOf = null } = {}) {
  const { json: src, bin: srcBin } = spec instanceof Uint8Array ? parseGlb(spec) : spec;
  const json = clone(src);
  const { acc, view, done } = appender(json, srcBin);
  // a pin follows one bone (a hat the head), and is written under it; every other garment is skinned to the body
  // (a tail that swings among them: ./families.js itemTypeOf)
  const wear = itemTypeOf(recipe.family, recipe.style, buildValues(recipe)), pin = wear.kind === 'pin', bone = pin ? wear.bone : null;
  // each part's own look (a collar or cuffs may have a colour of their own, ./bake.js partLook): a flat one is a
  // flat material, shared by the parts of the same colour; a painted one is a texture of the part's own
  const looks = partLooks(recipe.look, built.parts);
  json.materials ||= [];
  const flats = new Map();
  let liningMat = null;
  // (a carried look brings its own materials: none is made here, and a lined garment is lined as its recipe says)
  const carry = lookOf ? carrier(json, view, lookOf) : null;
  const carried = (k, lining) => {
    const o = lookOf.prim(k, lining);
    if (!o || o.attributes?.TEXCOORD_0 == null) throw new Error(`the look to carry has no ${lining ? 'lining' : 'cloth'} for ${built.parts[k].name}`);
    return o;
  };
  if (!carry) built.parts.forEach((p, k) => {
    if (needsBake(looks[k])) return;
    const colour = (looks[k]?.colors?.base || '').toLowerCase();
    if (flats.has(colour)) return;
    json.materials.push(lookMaterial({ ...recipe, look: looks[k] }, looks[k] === recipe.look ? name : `${name}_${p.name}`));
    flats.set(colour, json.materials.length - 1);
  });
  if (carry) liningMat = hasLining(recipe.look) ? -1 : null;
  else if (hasLining(recipe.look)) { json.materials.push(lookMaterial(recipe, `${name}_lining`, { lining: true })); liningMat = json.materials.length - 1; }
  // a baked picture as the item's next texture → the texture's index
  const picture = (b, imageName) => {
    json.images ||= []; json.textures ||= []; json.samplers ||= [];
    json.images.push({ name: imageName, mimeType: 'image/png', bufferView: view(encodePng(b.width, b.height, b.rgb, b.alpha)) });
    json.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 });
    json.textures.push({ source: json.images.length - 1, sampler: json.samplers.length - 1 });
    return json.textures.length - 1;
  };
  const primitives = built.parts.flatMap((p, k) => {
    let material = flats.get((looks[k]?.colors?.base || '').toLowerCase()), uv = p.uv, inside = liningMat;
    if (carry) {
      // the other model's own material and UVs for this part, and its lining's material
      const o = carried(k, false), u = readAccessor(lookOf.json, lookOf.bin, o.attributes.TEXCOORD_0);
      if (u.length !== p.count * 2) throw new Error(`the look to carry has other vertices than ${p.name}`);
      material = carry(o.material);
      uv = Float32Array.from(u);
      if (liningMat != null) inside = carry(carried(k, true).material);
    } else if (needsBake(looks[k])) {
      // the part's look as a texture of its own, on its own UVs (./bake.js)
      const b = bakePart(p, looks[k], { pictures }), own = built.parts.length > 1 ? `${name}_${p.name}` : name;
      json.materials.push(bakedMaterial(recipe, own, picture(b, `${name}_${p.name}`), !!b.alpha));
      material = json.materials.length - 1;
      uv = b.uv;
      // cut out, and lined: the lining with the same holes, on the same UVs
      const lined = liningMat != null && b.alpha ? liningLook(looks[k]) : null;
      if (lined) {
        json.materials.push(bakedMaterial(recipe, `${own}_lining`, picture(bakePart(p, lined, { pictures }), `${name}_${p.name}_lining`), true));
        inside = json.materials.length - 1;
      }
    }
    const attributes = { POSITION: acc(p.position, 5126, 'VEC3', true), NORMAL: acc(p.normal, 5126, 'VEC3'), TEXCOORD_0: acc(uv, 5126, 'VEC2') };
    if (!pin) { attributes.JOINTS_0 = acc(p.joints, 5123, 'VEC4'); attributes.WEIGHTS_0 = acc(p.weights, 5126, 'VEC4'); }
    const big = p.index instanceof Uint32Array;
    const cloth = { attributes, indices: acc(p.index, big ? 5125 : 5123, 'SCALAR'), material, mode: 4 };
    if (liningMat == null) return [cloth];
    const l = liningOf(p);
    return [cloth, { attributes: { ...attributes, NORMAL: acc(l.normal, 5126, 'VEC3') }, indices: acc(l.index, big ? 5125 : 5123, 'SCALAR'), material: inside, mode: 4 }];
  });
  json.meshes.push({ name, primitives });
  const mesh = json.meshes.length - 1;
  const safe = safeName(name);
  if (pin) {
    // a pin follows its bone (a hat the head): under that node, placed where it sits on Spec. Every vertex was
    // weighted wholly to the bone, so this moves nothing
    const head = body.skinJoints[body.boneIndexOfHuman[bone]];
    const toHead = invert(worldMatrix(json.nodes, head, parents(json.nodes)));
    const meshWorld = body.meshWorld;
    json.nodes.push({ name: safe, mesh, matrix: meshWorld ? multiply(toHead, meshWorld) : toHead });
    (json.nodes[head].children ||= []).push(json.nodes.length - 1);
  } else {
    // (with bones of its own, the body's skin and those bones after it)
    const skin = built.rig ? writeRig(json, srcBin, body, built.rig, safe, acc) : body.skinIndex;
    json.nodes.push({ name: safe, mesh, skin, ...(body.meshWorld ? { matrix: body.meshWorld.slice() } : {}) });
    json.scenes[json.scene ?? 0].nodes.push(json.nodes.length - 1);
  }
  const bin = done();
  const cut = extractItemModel({ json, bin }, { prims: primitives.map((_, i) => [mesh, i]), kind: pin ? 'pin' : 'worn', attach: pin ? bone : undefined, name: safe, generator: OUTFIT_TOOL });
  return { glb: cut.glb, rig: cut.rig, springs: cut.springs, kind: pin ? 'pin' : 'worn', attach: pin ? bone : null };
}

/**
 * What an outfit item keeps of its recipe: the document written into the extension. A recipe whose look paints with
 * pictures (as its pattern, put on a place, as paint) names where each is kept beside it (`pictures`: { id: its path in
 * the extension }).
 */
export function recipeDocument(recipe, { under = 0, over = [], parts = null } = {}) {
  const pics = picturesIn(recipe.look);
  return { format: 'vrmx-outfit-recipe', version: RECIPE_VERSION, builder: OUTFIT_BUILDER_VERSION, ...(bakesAny(recipe, parts) ? { bake: OUTFIT_BAKE_VERSION } : {}), ...(pics.length ? { pictures: Object.fromEntries(pics.map(({ id }) => [id, `${OUTFIT_PICTURES}/${id}.png`])) } : {}), recipe: clone(recipe), build: { values: buildValues(recipe), under, over: over.map(clone) } };
}

/**
 * Builds again the garment an outfit item's recipe document describes: over what it was worn over, with the same
 * under-garment flare. opts.on: build it on that body, cut as on `body` (makeGarment's `on`). → makeGarment's result
 */
export function rebuildFromDocument(body, doc, { on = null } = {}) {
  const over = doc.build?.over || [];
  if (!over.length) return makeGarment(body, doc.recipe, { under: doc.build?.under ?? 0, on });
  return buildOutfit(body, [...over, doc.recipe], { on }).at(-1);
}

/**
 * One garment as a .vrmxw. vrm: Spec's bytes (or { json, bin }); recipe: a recipe that checks clean.
 * opts: meta (required: authors, licenseUrl), name, over (the outfit's garments listed before it that it may be worn
 *   over, in the outfit's order: it is built to clear those it is, ./layers.js), under (see underOf; found from `over`
 *   when left out), body (outfitBody's, to reuse), type and slot (to write it as another type than its family's), id,
 *   revision, created, thumbnail, pictures ({ id: PNG bytes as kept, ./picture.js makePicture }: the picture the
 *   recipe's look names as its pattern must be among them, under the id its bytes give).
 * The item keeps its recipe, the flare it cleared and the recipes of the garments it was built over, so the recipe
 * builds it again (rebuildFromDocument).
 * → { bytes, item, built }
 */
export async function outfitItem(vrm, recipe, opts = {}) {
  const errors = checkRecipe(recipe).filter((f) => f.severity === 'error');
  if (errors.length) throw new Error(`the recipe has problems: ${errors.map((f) => `${f.where}: ${f.message}`).join('; ')}`);
  const spec = vrm instanceof Uint8Array ? parseGlb(vrm) : vrm;
  const body = opts.body || outfitBody(spec);
  const map = itemTypeOf(recipe.family, recipe.style, buildValues(recipe));
  const type = opts.type || map.type;
  if (!type) throw new Error(`VRMX-W has no item type for ${recipe.family} (${map.open}): name a type and a slot`);
  const name = opts.name || recipe.name || PRESETS[recipe.preset]?.label || FAMILIES[recipe.family].label;
  // what it is worn over, of what it was given: only those make the build (and are kept with it)
  const given = opts.over || [];
  const set = [...given, recipe];
  // (opts[AS_BEFORE] (./then.js): as a sock over a leg garment was made before socks lay under trousers and kept their sole, for
  // reading and testing such items: ./layers.js wornOver)
  const asBefore = opts[AS_BEFORE] || false;
  const over = wornOver(set, { [AS_BEFORE]: asBefore }).at(-1).map((j) => set[j]);
  const under = opts.under ?? underOf(set).at(-1);
  const built = opts.built || (over.length ? buildOutfit(body, [...over, recipe], { [AS_BEFORE]: asBefore }).at(-1) : makeGarment(body, recipe, { under }));
  // the pictures its look paints with: their kept bytes, which must be the ones their ids name
  const pics = picturesIn(recipe.look), tiles = {};
  for (const { id, large } of pics) {
    const picture = opts.pictures?.[id];
    if (!(picture instanceof Uint8Array)) throw new Error(`the recipe's picture (${id}) was not given`);
    if (!PICTURE_ID.test(id) || (await pictureId(picture)) !== id) throw new Error(`the picture given as ${id} is not the one that id names`);
    tiles[id] = readPicture(picture, { large });
  }
  const model = garmentModel(spec, body, built, recipe, { name, pictures: pics.length ? tiles : null });
  // shoes raise the wearer by their sole: how far below the floor they reach (VRMX-W §7.1)
  let lift;
  if (type === 'shoes') {
    let low = Infinity;
    for (const p of built.parts) for (let i = 1; i < p.position.length; i += 3) low = Math.min(low, p.position[i]);
    lift = Math.max(0, Math.round(-low * 10000) / 10000);
  }
  const doc = recipeDocument(recipe, { under, over, parts: built.parts });
  const layer = itemLayerOf(recipe.family, recipe.values); // (a top over a top, VRMX-A D49b; 0 is written as before)
  const item = await createItem({
    model: model.glb, name, type, ...(opts.slot ? { slot: opts.slot } : {}), ...(layer ? { layer } : {}), kind: model.kind, ...(model.attach ? { attach: model.attach } : {}),
    rig: model.rig, meta: opts.meta, ...(lift !== undefined ? { lift } : {}),
    ...(opts.thumbnail ? { thumbnail: opts.thumbnail } : {}),
    ...(opts.id ? { id: opts.id, revision: opts.revision ?? 1, created: opts.created } : {}),
    generator: OUTFIT_TOOL,
    origin: { made: 'authored', tool: OUTFIT_TOOL, ...(recipe.preset ? { source: `preset:${recipe.preset}` } : {}) },
    extensions: {
      [OUTFIT_EXTENSION]: {
        data: { format: doc.format, version: doc.version, builder: doc.builder, file: OUTFIT_RECIPE_FILE },
        files: { [OUTFIT_RECIPE_FILE]: new TextEncoder().encode(JSON.stringify(doc, null, 1)), ...Object.fromEntries(pics.map(({ id }) => [doc.pictures[id], opts.pictures[id]])) },
      },
    },
  });
  return { bytes: await writeItem(item), item, built };
}

/**
 * Every garment of an outfit as items, built together: each outer one clears what it is worn over (./layers.js), each
 * apron and robe the widest skirt under it. → [{ bytes, item, built }] in the recipes' order. opts: as outfitItem
 * (types: { index: { type, slot } } to override)
 */
export async function outfitItems(vrm, recipes, opts = {}) {
  const spec = vrm instanceof Uint8Array ? parseGlb(vrm) : vrm;
  const body = opts.body || outfitBody(spec);
  const built = buildOutfit(body, recipes);
  const unders = underOf(recipes), over = wornOver(recipes);
  const out = [];
  for (let i = 0; i < recipes.length; i++) {
    // the garments it is worn over, given in the outfit's order, with what was built for it
    out.push(await outfitItem(spec, recipes[i], { ...opts, ...(opts.types?.[i] || {}), name: undefined, body, under: unders[i], over: over[i].map((j) => recipes[j]), built: built[i] }));
  }
  return out;
}

// an outfit item made again from a recipe document, keeping what the item is: its id (as its next revision), name,
// type and slot, licence, thumbnail and pictures, and what it was built over
async function remake(spec, item, doc, recipe, over, opts) {
  const m = item.manifest;
  return outfitItem(spec, recipe, {
    meta: m.meta, name: m.name, type: m.type, ...(m.slot && m.slot !== itemTypeOf(recipe.family, recipe.style, buildValues(recipe)).slot ? { slot: m.slot } : {}),
    over, under: doc.build?.under ?? 0, body: opts.body, id: m.id, revision: (m.revision ?? 1) + 1, created: m.created,
    ...(m.thumbnail && item.entries.get(m.thumbnail) ? { thumbnail: item.entries.get(m.thumbnail) } : {}),
    pictures: await picturesOfItem(item),
  });
}

/**
 * An outfit item placed on Spec (VRMX-W W48d): the change is added to its recipe's placement (./place.js addChange:
 * a plain move after a plain move folds into it) and the item made again, as its next revision, so it is still built
 * again for every body. `clear` takes its placement away instead. → { bytes, item, built, recipe (the new one),
 * was (the recipe before) } | null when the item has no recipe (an imported item: change its model instead)
 */
export async function placedItem(vrm, input, change, { eachSide = undefined, clear = false, body = null } = {}) {
  const item = input instanceof Uint8Array ? await readItem(input) : input;
  const doc = await recipeOfItem(item);
  if (!doc?.recipe) return null;
  const spec = vrm instanceof Uint8Array ? parseGlb(vrm) : vrm;
  const was = doc.recipe, recipe = clone(was);
  const list = clear ? [] : addChange(was.place, eachSide === undefined ? change : { ...change, eachSide });
  if (list.length) recipe.place = list; else delete recipe.place;
  const made = await remake(spec, item, doc, recipe, doc.build?.over || [], { body: body || outfitBody(spec) });
  return { ...made, recipe, was };
}

/**
 * An outfit item made again over a garment that changed (a placed one, VRMX-W W48d): where the recipes it was built
 * over hold `was`, they hold `now` instead. → { bytes, item, built } | null when it was not built over `was`
 */
export async function remadeOver(vrm, input, was, now, { body = null } = {}) {
  const item = input instanceof Uint8Array ? await readItem(input) : input;
  const doc = await recipeOfItem(item);
  const over = doc?.build?.over || [];
  const key = JSON.stringify(was);
  if (!over.some((r) => JSON.stringify(r) === key)) return null;
  const spec = vrm instanceof Uint8Array ? parseGlb(vrm) : vrm;
  return remake(spec, item, doc, doc.recipe, over.map((r) => (JSON.stringify(r) === key ? now : r)), { body: body || outfitBody(spec) });
}

/** The recipe an outfit item was made from, or null when it has none. → recipeDocument's shape */
export async function recipeOfItem(input) {
  const item = input instanceof Uint8Array ? await readItem(input) : input;
  const ext = item.manifest?.extensions?.[OUTFIT_EXTENSION];
  if (!ext) return null;
  const bytes = item.entries.get(`extensions/${OUTFIT_EXTENSION}/${ext.file || OUTFIT_RECIPE_FILE}`);
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
}

/**
 * The pictures an outfit item keeps beside its recipe, as kept: { id: PNG bytes }, empty when it has none. Only a
 * picture under an id of the right shape, at the path its id gives, is read.
 */
export async function picturesOfItem(input) {
  const item = input instanceof Uint8Array ? await readItem(input) : input;
  const doc = await recipeOfItem(item), out = {};
  for (const id of Object.keys(doc?.pictures || {})) {
    if (!PICTURE_ID.test(id)) continue;
    const bytes = item.entries.get(`extensions/${OUTFIT_EXTENSION}/${OUTFIT_PICTURES}/${id}.png`);
    if (bytes) out[id] = bytes;
  }
  return out;
}
