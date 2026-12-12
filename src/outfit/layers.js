// An outfit's layers (vrmx-studio Docs/plans/OUTFIT-PLAN.md step 3 slice 5): which garments each one is worn over, the
// order to build them in, and the whole outfit built so that every outer garment clears the cloth under it.
//
// A garment is worn over another when its layer (families.js layerOfRecipe: its family's, its style's own, or a top's
// worn out) is higher, or the same with the garment later in the outfit's list. Families without a layer (footwear, gloves, headwear) are worn over nothing and
// under nothing. The relation follows (layer, place in the list), so building in that order always has every inner
// garment built first.
//
// One garment's layer depends on the outfit (layersOf): legwear in an outfit that holds a skirt or a dress lies under
// every other garment that has a layer, whatever its place in the list (VRMX-A §7.2: legwear is worn under a skirt and
// under a dress). Its top edge then goes under the top that is tucked into the skirt, as it does when each garment is
// made alone, and socks lie over it under a dress as under a skirt; in the list's order alone, tights named after the
// top lay over it and showed as a band above the skirt's waist. In an outfit with neither nothing changes: leggings
// are then the outer leg garment, and the list's order decides between them and a top or socks, as it always has.
import { layerOfRecipe, itemTypeOf } from './families.js';
import { makeGarment, buildValues } from './build.js';

/** The layer of legwear worn under a skirt or a dress: under socks, tops and bands on the leg (layer 1 and up). */
const LAYER_UNDER = 0.5;
const isLegwear = (r) => itemTypeOf(r.family, r.style, r.values)?.slot === 'legwear';
/** Each garment's layer in this outfit: its own (layerOfRecipe), or LAYER_UNDER for legwear where a skirt or a dress is worn. → [number | null] */
export function layersOf(recipes) {
  const under = recipes.some((r) => r.family === 'skirt' || r.family === 'dress');
  return recipes.map((r) => { const l = layerOfRecipe(r); return l !== null && under && isLegwear(r) ? LAYER_UNDER : l; });
}
const isOver = (r) => r.family === 'apron' || (r.family === 'outer' && r.style === 'robe');

/**
 * How far each garment's under-garment flares: for an apron or a robe, the widest flare among the dresses and
 * skirts of the outfit (0 when there is none); 0 for everything else. → [number] in the recipes' order
 */
export function underOf(recipes) {
  const flares = recipes.filter((r) => r.family === 'dress' || r.family === 'skirt').map((r) => buildValues(r).flare);
  const widest = flares.length ? Math.max(...flares) : 0;
  return recipes.map((r) => (isOver(r) ? widest : 0));
}

/**
 * How far each garment's swept cloth swings in an outfit (./swing.js), where that is not its own recipe's to say: an
 * apron or a robe over a dress or a skirt swings as that does (as the one that swings most), whatever its own value.
 * Two layers that swing differently part in a walk: the one follows the legs and the other hangs (measured,
 * CLOTHING-NEXT.md B5). undefined for everything else, and for an apron or robe over no dress or skirt: its own.
 * → [number | undefined] in the recipes' order
 */
export function swingOf(recipes) {
  const swept = recipes.filter((r) => r.family === 'dress' || r.family === 'skirt').map((r) => buildValues(r).swing ?? 0);
  const most = swept.length ? Math.max(...swept) : undefined;
  return recipes.map((r) => (isOver(r) ? most : undefined));
}

/** For each garment, the indices of the garments it is worn over, in the outfit's order. */
export function wornOver(recipes) {
  const L = layersOf(recipes);
  return recipes.map((r, i) => {
    const li = L[i];
    if (li === null) return [];
    return recipes.map((q, j) => j).filter((j) => {
      if (j === i) return false;
      const lj = L[j];
      return lj !== null && (lj < li || (lj === li && j < i));
    });
  });
}

/**
 * How a top lies in its outfit, for what shows it: `out` when it is worn over a skirt or trousers there, by its
 * `tuck` or, with trousers and no `tuck`, by the outfit's order (the later of the two is over the other); `in`
 * otherwise. `over`: the first skirt or trousers it is worn over there (its index), or null.
 * → { lies: 'in' | 'out', by: 'tuck' | 'order' | null, over }, or null for a garment that is not a top
 */
export function tuckOf(recipes, i) {
  const r = recipes[i];
  if (r?.family !== 'top') return null;
  // (legwear under a skirt or a dress is not what a top lies out over: the top is tucked into the skirt, over the tights)
  const L = layersOf(recipes);
  const over = wornOver(recipes)[i].find((j) => recipes[j].family === 'skirt' || (recipes[j].family === 'legs' && L[j] !== LAYER_UNDER)) ?? null;
  if (r.values?.tuck === 'out') return { lies: 'out', by: 'tuck', over };
  return over !== null ? { lies: 'out', by: 'order', over } : { lies: 'in', by: null, over: null };
}

/** The order to build an outfit in: every garment after the garments it is worn over. → indices */
export function buildOrder(recipes) {
  const L = layersOf(recipes);
  return recipes.map((r, i) => i).sort((a, b) => ((L[a] ?? 0) - (L[b] ?? 0)) || a - b);
}

/**
 * What one build is, as text: the garment's recipe, how far the skirt under it flares, and the same of every garment
 * it is built over, in no order (a build is the same whatever order the garments under it are given in). Two builds
 * with the same key on the same body are the same garment, vertex for vertex.
 */
export const buildKey = (recipe, under, innerKeys) => JSON.stringify([recipe, under, [...innerKeys].sort()]);

/** Each garment's build key (buildKey) in an outfit built by buildOutfit. → [string] in the recipes' order */
export function buildKeys(recipes) {
  const over = wornOver(recipes), unders = underOf(recipes), keys = new Array(recipes.length);
  for (const i of buildOrder(recipes)) keys[i] = buildKey(recipes[i], unders[i], over[i].map((j) => keys[j]));
  return keys;
}

/**
 * The build an outfit item's recipe document describes (./item.js recipeDocument), as text: the one
 * rebuildFromDocument makes, over what the item was built over.
 */
export function madeKey(doc) {
  const over = doc.build?.over || [];
  return over.length ? buildKeys([...over, doc.recipe]).at(-1) : buildKey(doc.recipe, doc.build?.under ?? 0, []);
}

/**
 * Every garment of an outfit built (makeGarment), each outer one clearing what it is worn over, and an apron or robe
 * clearing the widest skirt under it (underOf) and swinging as it does (swingOf). opts.on: built on that body, cut as on `body` (makeGarment's `on`);
 * opts.memo: a Map for one body and `on`, so a garment built before over the same garments is not built again.
 * → [makeGarment's result] in the recipes' order
 */
export function buildOutfit(body, recipes, { on = null, memo = null } = {}) {
  const over = wornOver(recipes), unders = underOf(recipes), swings = swingOf(recipes);
  const built = new Array(recipes.length), keys = new Array(recipes.length);
  for (const i of buildOrder(recipes)) {
    // with a memo (a Map kept for one body and one `on`), a garment built before over the same garments is reused
    keys[i] = memo ? buildKey(recipes[i], unders[i], over[i].map((j) => keys[j])) : null;
    const had = memo?.get(keys[i]);
    built[i] = had || makeGarment(body, recipes[i], { under: unders[i], swing: swings[i], inner: over[i].map((j) => built[j]), on });
    if (memo && !had) memo.set(keys[i], built[i]);
  }
  return built;
}
