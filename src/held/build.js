// A held thing made from parts: a sword (a hilt and a blade), a staff or a wand (a handle and a head), from a recipe, as
// a plain model in its own frame (./parts.js) and as an item in a hand. Its place is known, not looked for: the middle
// of its grip goes to the middle of the hand, against the palm, at the size it was made.

import { buildGlb, BinWriter } from '../glb.js';
import { seatInPalm } from '../item/grip.js';
import { makeWearable } from '../item/wearable.js';
import { specRig } from '../import/onSpec.js';
import { HILTS, BLADES, HEADS, HANDLES } from './parts.js';
import { joined, moved, mapped, turnedSolid, faceted } from './shapes.js';
import { HANDLE_FINISHES, handlePaint, bladePaint, gemPaint, orbPaint } from './paint.js';
import { checkHeld } from './recipe.js';

/** The extension a held item keeps its recipe in (VRMX-W §10, W14), and the file inside it. */
export const HELD_EXTENSION = 'x-xocialize.held-recipe';
export const HELD_RECIPE_FILE = 'recipe.json';
export const HELD_TOOL = 'VRMX held item builder (vrmx-core)';
export const HELD_BUILDER_VERSION = 1;

const ROLES = ['handle', 'metal', 'accent', 'blade', 'gem', 'orb']; // a gem is cut, an orb smooth: one colour
const CREASE = { handle: 50, metal: 32, accent: 32, blade: 14, gem: 12, orb: 60 };

/**
 * The parts of a recipe put together. → { parts: [{ role, pos, nor, uv, idx }], hold: 'end' | 'middle', grip: { from, to,
 *   wide, high }, joint: z where the blade or head starts, length: metres from end to end }
 */
export function buildHeld(recipe) {
  const errors = checkHeld(recipe);
  if (errors.length) throw new Error(`the recipe has problems: ${errors.map((e) => `${e.where}: ${e.message}`).join('; ')}`);
  const base = recipe.kind === 'sword' ? HILTS[recipe.hilt].make() : HANDLES[recipe.kind].make();
  const shapes = Object.fromEntries(ROLES.map((r) => [r, [...(base[r] || [])]]));
  const { from, to, wide, high } = base.grip, every = HANDLE_FINISHES[recipe.look.finish].long || 0.1;
  shapes.handle.push(turnedSolid([[0, from], [1, from], [1, to], [0, to]], { around: 28, wide, high, v: every }));
  let top;
  if (recipe.kind === 'sword') {
    top = BLADES[recipe.blade].make(recipe.length, recipe.width);
  } else {
    const k = base.scale * recipe.size, made = HEADS[recipe.head].make();
    top = Object.fromEntries(Object.entries(made).map(([r, list]) => [r, list.map((s) => mapped(s, (p) => p.map((v) => v * k)))]));
  }
  for (const [role, list] of Object.entries(top)) shapes[role].push(...list.map((s) => moved(s, [0, 0, base.top])));
  const parts = ROLES.filter((r) => shapes[r].length).map((role) => ({ role, ...faceted(joined(shapes[role]), CREASE[role]) }));
  let lo = Infinity, hi = -Infinity;
  for (const p of parts) for (let i = 2; i < p.pos.length; i += 3) { lo = Math.min(lo, p.pos[i]); hi = Math.max(hi, p.pos[i]); }
  return { parts, hold: HANDLES[recipe.kind]?.hold || 'end', grip: base.grip, joint: base.top, length: hi - lo };
}

const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 1e6) / 1e6; }); // the same in every engine (./shapes.js)
const LINE = [0.018, 0.012, 0.03], LINE_WIDTH = 0.0006; // the outline's colour, and its width: a little finer than Spec's skin's
const SHADE = { handle: [0.5, 0.45, 0.58], metal: [0.42, 0.36, 0.5], accent: [0.45, 0.38, 0.52], blade: [0.58, 0.6, 0.74], gem: [0.62, 0.58, 0.82], orb: [0.62, 0.58, 0.82] };

/** A recipe as a plain model (GLB), in its own frame: a material for each thing it is made of, so each can be recoloured. */
export function heldModel(recipe, built = buildHeld(recipe)) {
  const { colors, finish, glow } = recipe.look;
  const json = { asset: { version: '2.0', generator: HELD_TOOL }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Held', mesh: 0 }], meshes: [{ name: 'Held', primitives: [] }], materials: [], extensionsUsed: ['VRMC_materials_mtoon'] };
  const w = new BinWriter(json);
  const picture = (png, wrapT) => {
    (json.images ||= []).push({ mimeType: 'image/png', bufferView: w.view(png) });
    (json.samplers ||= []).push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT });
    (json.textures ||= []).push({ source: json.images.length - 1, sampler: json.samplers.length - 1 });
    return { index: json.textures.length - 1 };
  };
  for (const part of built.parts) {
    const { role } = part, colour = linear(colors[role === 'orb' ? 'gem' : role]), shade = SHADE[role];
    let paint = null;
    if (role === 'handle') { const png = handlePaint(finish, colors.handle, colors.second); if (png) paint = picture(png, 10497); }
    if (role === 'blade') paint = picture(bladePaint(colors.blade, BLADES[recipe.blade].paint), 33071);
    if (role === 'gem') paint = picture(gemPaint(colors.gem), 33071);
    if (role === 'orb') paint = picture(orbPaint(colors.gem), 33071);
    json.materials.push({
      name: `Held_${role}_MToon`,
      pbrMetallicRoughness: { baseColorFactor: paint ? [1, 1, 1, 1] : [...colour, 1], ...(paint ? { baseColorTexture: paint } : {}), metallicFactor: 0, roughnessFactor: 1 },
      ...((role === 'gem' || role === 'orb') && glow > 0 ? { emissiveFactor: colour.map((c) => Math.min(1, c * glow)) } : {}),
      extensions: { VRMC_materials_mtoon: {
        specVersion: '1.0', shadeColorFactor: paint ? [...shade] : colour.map((c, i) => c * shade[i]), ...(paint ? { shadeMultiplyTexture: paint } : {}),
        shadingToonyFactor: 0.9, shadingShiftFactor: role === 'metal' || role === 'accent' ? -0.15 : -0.05, giEqualizationFactor: 0.9,
        ...(role === 'handle' ? {} : { parametricRimColorFactor: [0.3, 0.3, 0.34], parametricRimFresnelPowerFactor: 4, rimLightingMixFactor: 1 }),
        outlineWidthMode: 'worldCoordinates', outlineWidthFactor: LINE_WIDTH, outlineColorFactor: [...LINE], outlineLightingMixFactor: 1,
      } },
    });
    const few = part.pos.length / 3 < 65536;
    json.meshes[0].primitives.push({
      attributes: { POSITION: w.accessor(part.pos, 5126, 'VEC3', { minmax: true }), NORMAL: w.accessor(part.nor, 5126, 'VEC3'), TEXCOORD_0: w.accessor(part.uv, 5126, 'VEC2') },
      indices: w.accessor(few ? Uint16Array.from(part.idx) : part.idx, few ? 5123 : 5125, 'SCALAR'), mode: 4, material: json.materials.length - 1,
    });
  }
  const bin = w.bytes();
  json.buffers = [{ byteLength: bin.length }];
  return buildGlb(json, bin);
}

/**
 * Where a held thing goes on Spec: as it was made, the middle of its grip under the palm and brought up against it. A
 * left hand's is turned half round, so that its edge faces the way that hand's knuckles do.
 * → the place makeWearable takes: { move, turn, size: 1, hold }
 */
export function heldPlace(built, spec, hand = 'right') {
  const s = spec.bind ? spec : specRig(spec), at = (b) => { const p = s.at(`${hand}${b}`); if (!p) throw new Error(`Spec has no ${hand}${b}`); return p; };
  const wrist = at('Hand'), near = at('LittleProximal'), far = at('IndexProximal'), { wide, high } = built.grip;
  const x = wrist[0] + PALM * ((near[0] + far[0]) / 2 - wrist[0]), z = (near[2] + far[2]) / 2 + AHEAD, y = wrist[1] - 0.012 - high;
  // against the palm by the grip alone, so every hilt of one grip is held alike
  const rod = faceted(turnedSolid([[0, -0.2], [1, -0.2], [1, 0.2], [0, 0.2]], { around: 48, wide, high })), pos = rod.pos.slice();
  for (let i = 0; i < pos.length; i += 3) { pos[i] += x; pos[i + 1] += y; pos[i + 2] += z; }
  const up = seatInPalm([{ pos, idx: rod.idx }], s, hand), to = [x + up[0], y + up[1], z];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of built.parts) for (let i = 0; i < p.pos.length; i++) { const c = i % 3; lo[c] = Math.min(lo[c], p.pos[i]); hi[c] = Math.max(hi[c], p.pos[i]); }
  const mid = lo.map((v, c) => (v + hi[c]) / 2), left = hand === 'left'; // a place turns about the model's middle
  return { move: [to[0] - mid[0] + (left ? -mid[0] : mid[0]), to[1] - mid[1] + (left ? -mid[1] : mid[1]), to[2]], turn: [0, 0, left ? 180 : 0], size: 1, hold: built.hold };
}
const PALM = 0.75; // how far along the hand, from the wrist to the knuckles, a thing is held
const AHEAD = 0.01; // metres: the middle of the closed hand, its thumb counted, over the middle of its knuckles

/**
 * A recipe made into an item in a hand, its recipe kept in it so its parts can be changed later.
 *   opts: { hand: 'right' | 'left', name, meta (required), tags, listing, grip (false: the hand is left open) }
 * → { item, grip (gripOn's), place, built }: the item not yet written (writeItem)
 */
export async function makeHeld(spec, recipe, opts = {}) {
  const hand = opts.hand === 'left' ? 'left' : 'right', built = buildHeld(recipe), place = heldPlace(built, spec, hand);
  const doc = { format: HELD_EXTENSION, version: recipe.version, builder: HELD_BUILDER_VERSION, hand, recipe };
  const made = await makeWearable(heldModel(recipe, built), spec, {
    type: hand === 'left' ? 'handL' : 'handR', place, name: opts.name || recipe.name || 'Held item', meta: opts.meta, tags: opts.tags, listing: opts.listing, grip: opts.grip, around: [0], // (the handle is the first: ROLES)
    origin: { made: 'authored', tool: HELD_TOOL },
    extensions: { [HELD_EXTENSION]: { data: { format: doc.format, version: doc.version, builder: doc.builder, file: HELD_RECIPE_FILE }, files: { [HELD_RECIPE_FILE]: new TextEncoder().encode(JSON.stringify(doc, null, 1)) } } },
  });
  return { item: made.item, grip: made.grip, place: made.place, built };
}

/** The recipe a held item keeps, with the hand it was made for; null where it keeps none. */
export function heldRecipeOf(item) {
  const ext = item?.manifest?.extensions?.[HELD_EXTENSION];
  const bytes = ext && item.entries.get(`extensions/${HELD_EXTENSION}/${ext.file || HELD_RECIPE_FILE}`);
  if (!bytes) return null;
  let doc;
  try { doc = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  return doc && !checkHeld(doc.recipe).length ? { recipe: doc.recipe, hand: doc.hand === 'left' ? 'left' : 'right' } : null;
}
