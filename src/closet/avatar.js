// avatar.vrm drawn from the saved look (CLOSET.md C6, §4 items 2 to 11; VRMXA §5.2): Spec, the edit
// document, the hair piece and every worn item in its state, fitted (closet/fit.js) in layer order,
// with their springs and colliders, the figure raised by the shoes, and the pieces' licences carried.
// After redrawAvatar the bundle's avatar.of names the real closet.json, not null (D32 is only for an
// app that can't fit).

import { buildGlb, parseGlb } from '../glb.js';
import { clone } from '../bytes.js';
import { setAvatar, avatarOf } from '../vrmxa.js';
import { bakeAvatar } from '../edit/bake.js';
import { layerTextures } from '../layers/documents.js';
import { mergeItemModel } from '../edit/merge.js';
import { closetOf, itemOf } from './ops.js';
import { prepareItemModel, methodFor, rebuilds, settles } from './fit.js';
import { fitMerged, specContextFor, specModelFor, recipeRig } from '../fit/index.js';
import { fitRank, byRank } from '../fit/worn.js';
import { recipeOfItem } from '../outfit/item.js';
import { effectiveMeta } from '../character/details.js';
import { statesOf } from '../states/index.js';
import { hideSkin as hideSkinUnder } from './hide.js';

/**
 * The details every avatar.vrm drawn for this character carries (VRMXA §5.3; PRD LIC-1, LIC-4): avatar.vrm's own
 * VRMC_vrm.meta as it stands, whole, but its thumbnail picture (the new model's is Spec's), with `over` set on top.
 */
export function characterMeta(bundle, over = null) {
  // as shown (LIC-3): Spec's permissions taken over and never chosen are written as nothing allowed, so a save never
  // writes more than the character's parts allow (VRMXA §5.3)
  const m = effectiveMeta(bundle) || {};
  delete m.thumbnailImage;
  if (!m.name && bundle.manifest.title) m.name = bundle.manifest.title;
  return { ...m, ...(over || {}) };
}

const licence = (item, state) => {
  const m = item.manifest;
  return { id: m.id, name: m.name, slot: m.slot, type: m.type, revision: m.revision, ...(state ? { state } : {}), meta: clone(m.meta), listing: m.listing ? clone(m.listing) : null, ...(m.origin ? { origin: clone(m.origin) } : {}) };
};

/**
 * What the saved look wears, each piece prepared for wearing (prepareItemModel): the hair piece and
 * the worn items in layer order (inner first, FITTING.md §5.5; worn order among equals).
 * opts.adjust: false leaves the fine-tuning out (for a live view that applies it itself).
 * opts.spec: spec.vrm's bytes. With them, a worn item that keeps its outfit recipe and whose own bones are not the
 * ones its recipe builds (one made before a chain's plan changed) is prepared with its recipe's bones, in its own
 * look (fit/worn.js recipeRig; FITTING.md §5.8 rule 8); `bones` says which and why. drawAvatar gives them (its
 * `recipeBones`, on by default): give them wherever the pieces are merged, so a live view and a save wear the same
 * model. Without them an item is prepared as it was made. opts.cache: the fit cache the fit that follows is given
 * (the garments built on Spec are kept there).
 * → { hair: { model, humanBones, prepared, item, id, adjust (its fine-tuning, for the bake to write) } | null,
 *     items: [{ id, prepared, item, entry, specFit, recipe (its recipe document or null, read only when `spec`
 *       is given; undefined otherwise) }],
 *     lift, pieces: [licence records], methods: { id: method }, bones: { id: why its own bones were set aside } }
 */
export async function wornPieces(bundle, { closet = closetOf(bundle), adjust = true, spec = null, cache = null } = {}) {
  const pieces = [];
  const methods = {};
  let hair = null;
  if (closet.hair != null) {
    const e = closet.items.find((x) => x.id === closet.hair);
    const item = await itemOf(bundle, closet.hair);
    // its fine-tuning is written by the bake after the head follow (VRMXA §7.5: after the automatic fit)
    const prepared = prepareItemModel(item.entries.get(item.manifest.model?.file || 'model.glb'), item.manifest);
    hair = { model: buildGlb(prepared.json, prepared.bin), humanBones: prepared.humanBones, prepared, item, id: closet.hair, adjust: adjust ? e?.fitting?.adjust || null : null };
    pieces.push(licence(item));
    methods[closet.hair] = prepared.method;
  }
  const worn = [];
  for (const [k, id] of closet.worn.items.entries()) {
    const e = closet.items.find((x) => x.id === id);
    const item = await itemOf(bundle, id);
    worn.push({ k, id, e, item, layer: Number.isFinite(item.manifest.layer) ? item.manifest.layer : 0 });
  }
  worn.sort((a, b) => a.layer - b.layer || a.k - b.k);
  const items = [];
  const bones = {};
  const specModel = spec ? specModelFor(spec) : null;
  let lift = 0;
  for (const { id, e, item, k } of worn) {
    const state = closet.worn.states?.[id] ?? null;
    // a Spec-fitted item's hand adjustments come after the automatic fit (VRMXA §7.5): fit/index.js applies them
    // (and those of a thing pinned to the trunk, after it is laid against her: fit.js settles)
    const specFit = methodFor(item.manifest, e?.fitting) === 'spec-fit' || settles(item.manifest, e?.fitting);
    // (read here only where it is used here: with no Spec given this is the work it was before, and the draw
    // reads the recipe itself)
    const recipe = specModel ? await recipeOfItem(item) : undefined;
    // its recipe's bones where its own are not the ones its recipe builds (FITTING.md §5.8): the model worn is then
    // the garment as the builder writes it now, in the item's own look
    const rig = specModel && recipe ? recipeRig(item, recipe, specModel, cache || new Map()) : null;
    if (rig) bones[id] = rig.why;
    const prepared = prepareItemModel(rig ? rig.model : item.entries.get(item.manifest.model?.file || 'model.glb'), rig ? { ...item.manifest, rig: rig.rig } : item.manifest, { state, adjust: adjust && !specFit ? e?.fitting?.adjust : null, fitting: e?.fitting || null });
    items.push({ id, prepared, item, entry: e, specFit, recipe, order: k });
    pieces.push(licence(item, prepared.state));
    methods[id] = prepared.method;
    lift = Math.max(lift, prepared.lift);
  }
  return { hair, items, lift, pieces, methods, bones };
}

/**
 * Spec with the hair piece and the worn items merged, nothing else applied (for a live view, which
 * applies the edits, the fine-tuning and the lift itself). → bytes of a VRM 1.0
 */
export function mergeWorn(specBytes, { hair = null, items = [] } = {}) {
  const parsed = parseGlb(specBytes);
  const json = clone(parsed.json);
  let bin = parsed.bin;
  if (hair) {
    const p = hair.prepared || (() => { const g = parseGlb(hair.model); return { json: clone(g.json), bin: g.bin, humanBones: hair.humanBones }; })();
    bin = mergeItemModel(json, bin, { json: clone(p.json), bin: p.bin }, { humanBones: p.humanBones || hair.humanBones || {}, mark: 'piece' }).bin;
  }
  for (const it of items) bin = mergeItemModel(json, bin, { json: clone(it.prepared.json), bin: it.prepared.bin }, { humanBones: it.prepared.humanBones || {} }).bin;
  return buildGlb(json, bin);
}

/** What pressing hair under hats asks of a worn item (hats.js), from its manifest: { id, pressHair, withHair }. */
export const pressOf = (id, manifest) => ({ id, pressHair: manifest?.fit?.pressHair !== false, withHair: !!manifest?.origin?.withHair });

/**
 * avatar.vrm for the saved look, as bytes (CLOSET.md §4 item 10). opts: { spec (spec.vrm's bytes),
 * meta (VRM meta fields to set over the character's own details, which are carried whole), fitCache, fitWeights (false: Spec-fitted items
 * keep their own weights instead of the body's under them, FITTING.md §5.6), hideSkin (false: no skin is hidden
 * under the worn items; by default it is, VRMXA §5.2, D37, except under an item with fit.hideSkin false), pressHair (false: hair comes
 * through hats; by default it is pressed under them, D53, except under an item with fit.pressHair false) }.
 * opts.recipeBones (default true): a worn item whose own bones are not the ones its recipe builds is prepared with
 * its recipe's (wornPieces with Spec given; FITTING.md §5.8 rule 8). On by the operator's decision of 2026-12-10,
 * which set aside one bar of its measure, a cost (vrmx-studio Docs/plans/CLOTHING-NEXT.md, "An item's own
 * bones"). false: such an item is worn as it was made.
 * opts.overMesh (default true): what lies over a garment that keeps no recipe is built over its mesh (VRMX-W W53;
 * fitWorn). false: it stays as it was made, for comparison.
 * opts.mend (default true): cloth between the legs is mended where the body's weights tear it (VRMX-W W55; fit/cloth.js).
 * false: left torn, for comparison.
 * → { bytes, lift, methods, pieces, refused, ignored, fit, hidden (hide.js's report, or null), pressed (hats.js's, or null),
 *     bones ({ id: why }: the worn items drawn with their recipe's bones, their own set aside; wornPieces) }
 */
export async function drawAvatar(bundle, { spec, meta, fitCache, fitWeights = true, hideSkin = true, pressHair = true, recipeBones = true, overMesh = true, mend = true } = {}) {
  if (!spec) throw new Error('drawing avatar.vrm needs spec.vrm');
  // (one cache for the pieces and the fit: a garment is built on Spec once for both)
  fitCache ||= new Map();
  const w = await wornPieces(bundle, recipeBones ? { spec, cache: fitCache } : {});
  // an item that keeps its outfit recipe is built again from it on this body (FITTING.md §5.8), and one worn over
  // other clothes (an apron, a tie, a belt, a tail) over the worn items under it: so every worn item's recipe is
  // read, for what is worn under what (fit/worn.js wornPlan)
  const fitItems = [];
  for (const x of w.items) fitItems.push({ id: x.id, manifest: x.item.manifest, fitting: x.entry?.fitting || null, recipe: x.recipe === undefined ? await recipeOfItem(x.item) : x.recipe, order: x.order });
  const adjusts = Object.fromEntries(w.items.filter((x) => x.specFit && x.entry?.fitting?.adjust).map((x) => [x.id, x.entry.fitting.adjust]));
  const of = w.items.length && (hideSkin || pressHair) ? (await avatarOf(bundle)).closet : null;
  const r = bakeAvatar(spec, bundle.docs.edits || null, {
    hair: w.hair ? { model: w.hair.model, humanBones: w.hair.humanBones, id: w.hair.id, adjust: w.hair.adjust } : null,
    items: w.items.map((x) => x.prepared),
    lift: w.lift,
    pieces: w.pieces,
    // the hair under a hat (VRMXA §5.2, D53), an ornament of the hair with it
    press: pressHair && w.hair ? { of, items: w.items.map((x) => pressOf(x.id, x.item.manifest)) } : null,
    // the layered editors' default textures: the default eye set and the skin (VRMXA §6.0, rule 8 of §2)
    textures: layerTextures({ eyes: bundle.docs.eyes || null, skin: bundle.docs.skin || null }, bundle.entries, spec),
    // the expression states' faces (VRMXA §6.4): confused, love and scared as custom expressions
    states: statesOf(bundle),
    // the character's own details, carried whole into every avatar.vrm (LIC-4); `meta` sets fields over them
    meta: characterMeta(bundle, meta),
    metaMode: 'replace',
    // Spec-fit (FITTING.md §5): the worn tops, bottoms, one-pieces and coats on this body
    fit: w.items.some((x) => x.specFit) || fitItems.some((it) => it.recipe) ? (json, bin, edits) => {
      const f = fitMerged(json, bin, fitItems, edits, { spec: specContextFor(spec), specModel: specModelFor(spec), cache: fitCache, adjusts, weights: fitWeights, overMesh, mend });
      return { bin: f.bin, report: f.result };
    } : null,
  });
  const methods = { ...w.methods };
  for (const it of r.fit?.items || []) methods[it.id] = it.method;
  // the skin under the worn items hidden (VRMXA §5.2, D37): computed here, at each write, from what the file wears
  let bytes = r.bytes, hidden = null;
  if (hideSkin && w.items.length) {
    const items = w.items.map((x, i) => ({ id: x.id, materials: r.itemMaterials?.[i] || [], hideSkin: x.item.manifest.fit?.hideSkin !== false }));
    // which garment lies over which: as they are fitted (FITTING.md §5.5), whatever was put on first
    const worn = w.items.map((x, i) => [x.id, fitRank(x.item.manifest, i)]).sort((a, b) => byRank(a[1], b[1])).map(([id]) => id);
    const h = hideSkinUnder(bytes, items, { of, worn });
    bytes = h.bytes;
    hidden = h.report;
  }
  return { bytes, lift: w.lift, methods, pieces: w.pieces, refused: r.refused, ignored: r.ignored, fit: r.fit ? fitSummary(r.fit) : null, hidden, pressed: r.pressed, bones: w.bones };
}

// what a fit did, for a report: per item its method, rule, timing, pushes and warnings; for one built again from its
// recipe over other clothes than it was made over, the worn items it was built over (`over`), or why it is as it was
// made (`asMade`); for an apron or robe made to swing otherwise than the dress or skirt now under it, how far each
// does (`swings`: { made, under }); why a recipe was not used (`recipeRefused`); for a garment that keeps no
// recipe, the worn items it lies over that keep theirs (`clearedOver`) and what was pushed clear of them (`cleared`: { moved, most });
// for a boot, the trousers its shaft is drawn close on the leg under (`shaftUnder`);
// for a thing pinned to the trunk, how many of its points lie elsewhere than its bone takes them, and how far (`settled`)
export function fitSummary(result) {
  return {
    identity: result.identity,
    ms: Math.round(result.ms * 10) / 10,
    estimated: result.target?.estimated || [],
    refused: result.target?.refused || null,
    items: result.items.map((it) => ({
      id: it.id, method: it.method, ...(it.rule ? { rule: it.rule } : {}), ...(it.refused ? { refused: it.refused } : {}),
      ...(it.stats ? { ms: Math.round(it.stats.ms * 10) / 10, vertices: it.stats.vertices, pushed: it.stats.pushed, warnings: it.stats.warnings || [] } : {}),
      ...(it.recipe?.over ? { over: it.recipe.over } : {}), ...(it.recipe?.asMade || it.asMade ? { asMade: it.recipe?.asMade || it.asMade } : {}), ...(it.recipe?.swings ? { swings: it.recipe.swings } : {}), ...(it.recipeRefused ? { recipeRefused: it.recipeRefused } : {}),
      ...(it.clearedOver ? { clearedOver: it.clearedOver } : {}), ...(it.cleared ? { cleared: it.cleared } : {}), ...(it.shaftUnder ? { shaftUnder: it.shaftUnder } : {}), ...(it.settled ? { settled: it.settled } : {}),
    })),
  };
}

/**
 * Redraw avatar.vrm from the saved look and put it in the bundle (CLOSET.md §5.2 step 4). avatar.of
 * is then written from the real edits.json and closet.json when the bundle is written. The thumbnail
 * is the app's to draw: this library has no renderer, so it is kept (VRMXA §5.2, D32).
 */
export async function redrawAvatar(bundle, opts = {}) {
  const r = await drawAvatar(bundle, opts);
  setAvatar(bundle, r.bytes);
  return r;
}
