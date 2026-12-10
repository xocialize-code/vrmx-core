// An outfit's layers (vrmx-studio Docs/plans/OUTFIT-PLAN.md step 3 slice 5): which garments each one is worn over, the
// order to build them in, and the whole outfit built so that every outer garment clears the cloth under it.
//
// A garment is worn over another when its layer (families.js layerOf: its family's, or its style's own) is higher, or the same with the
// garment later in the outfit's list. Families without a layer (footwear, gloves, headwear) are worn over nothing and
// under nothing. The relation follows (layer, place in the list), so building in that order always has every inner
// garment built first.
import { layerOf as styleLayer } from './families.js';
import { makeGarment, buildValues } from './build.js';

const layerOf = (r) => styleLayer(r.family, r.style);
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
  return recipes.map((r, i) => {
    const li = layerOf(r);
    if (li === null) return [];
    return recipes.map((q, j) => j).filter((j) => {
      if (j === i) return false;
      const lj = layerOf(recipes[j]);
      return lj !== null && (lj < li || (lj === li && j < i));
    });
  });
}

/** The order to build an outfit in: every garment after the garments it is worn over. → indices */
export function buildOrder(recipes) {
  return recipes.map((r, i) => i).sort((a, b) => ((layerOf(recipes[a]) ?? 0) - (layerOf(recipes[b]) ?? 0)) || a - b);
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
