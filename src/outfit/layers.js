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
import { AS_BEFORE } from './then.js';
import { layerOfRecipe, itemTypeOf } from './families.js';
import { makeGarment, buildValues, legsMeet, footwearOverLegs } from './build.js';

/** The layer of legwear worn under a skirt or a dress: under socks, tops and bands on the leg (layer 1 and up). */
const LAYER_UNDER = 0.5;
const isLegwear = (r) => itemTypeOf(r.family, r.style, r.values)?.slot === 'legwear';
/** Each garment's layer in this outfit: its own (layerOfRecipe), or LAYER_UNDER for legwear where a skirt or a dress is worn (`skirt`: one that keeps no recipe is). → [number | null] */
export function layersOf(recipes, { skirt = false } = {}) {
  const under = skirt || recipes.some((r) => r.family === 'skirt' || r.family === 'dress');
  const L = recipes.map((r) => { const l = layerOfRecipe(r); return l !== null && under && isLegwear(r) ? LAYER_UNDER : l; });
  // a top over a top (VRMX-A D49) is worn out when a top under it is: it lies over that one, so over what that one lies over
  const highest = Math.max(-Infinity, ...recipes.map((r, i) => (isUnderTop(r) ? L[i] : -Infinity)));
  return L.map((l, i) => (isOverTop(recipes[i]) && highest > l ? highest : l));
}
/** A top made to be worn over another top (VRMX-A D49), and a top that is not. */
export const isOverTop = (r) => r?.family === 'top' && r.values?.overTop === 'yes';
const isUnderTop = (r) => r?.family === 'top' && r.values?.overTop !== 'yes';
const isOver = (r) => r.family === 'apron' || (r.family === 'outer' && r.style === 'robe');
/** A band round an arm (a wristband, an arm warmer, an arm cover): it lies over gloves (wornOver). */
export const isArmBand = (r) => r?.family === 'wrap' && r.style === 'arm';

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

/**
 * Tights: leggings no thicker than TIGHTS_MAX (FITTING.md §5.8 rule 9). Socks named after tights are worn over them;
 * socks lie under leggings thicker than that, as under trousers, whatever the order (AB-D-0328). The line is a
 * proposal; the one preset ("Leggings or tights", 0.05) is tights.
 */
export const TIGHTS_MAX = 0.1;
export function isTights(r) { return r?.family === 'legs' && r.style === 'leggings' && buildValues(r).thickness <= TIGHTS_MAX; }

/**
 * For each garment, the indices of the garments it is worn over (directly or through others), in the outfit's order.
 *
 * By layer and list (above); and by FITTING.md §5.8 rule 9: socks lie under trousers and leggings (isTights: not tights),
 * whatever their order in the list
 * and with or without footwear; footwear, which has no layer, lies over socks, and over a leg garment that comes down
 * to it or under it, by how loose each is or that garment's `legTuck: 'out'` (build.js footwearOverLegs); and socks
 * lie under a leg garment that lies over the footwear. These come first; a relation by layer and list that would go
 * round against them is left out. A top made to go over a top (isOverTop) lies over every other top, whatever their
 * order (VRMX-A D49). Tights and socks with no footwear are by layer and list. opts[AS_BEFORE] (./then.js): the order
 * before socks lay under trousers (socks by layer and list), for a sock made then (./build.js makeGarment's asBefore).
 * opts.skirt: a skirt or a dress that keeps no recipe is worn with them (layersOf).
 */
export function wornOver(recipes, { [AS_BEFORE]: asBefore = false, skirt = false } = {}) {
  const L = layersOf(recipes, { skirt }), n = recipes.length;
  const by = recipes.map(() => new Set());
  const reaches = (a, b) => { // a is over b, directly or through others
    const seen = new Set([a]), todo = [a];
    while (todo.length) { const x = todo.pop(); for (const y of by[x]) { if (y === b) return true; if (!seen.has(y)) { seen.add(y); todo.push(y); } } }
    return false;
  };
  const add = (a, b) => { if (a !== b && !by[a].has(b) && !reaches(b, a)) by[a].add(b); };
  const fam = (f) => recipes.map((r, i) => (r.family === f ? i : -1)).filter((i) => i >= 0);
  const socks = fam('socks');
  // a top over a top lies over every other top, whatever their order (VRMX-A D49)
  for (const t of fam('top')) if (isOverTop(recipes[t])) for (const u of fam('top')) if (!isOverTop(recipes[u])) add(t, u);
  // and over a dress, whatever their order (VRMX-A D50b)
  for (const t of fam('top')) if (isOverTop(recipes[t])) for (const d of fam('dress')) add(t, d);
  if (asBefore !== true) for (const l of fam('legs')) if (!isTights(recipes[l])) for (const s of socks) add(l, s);
  for (const f of fam('footwear')) {
    for (const s of socks) add(f, s);
    for (const l of fam('legs')) {
      if (!legsMeet(recipes[l], recipes[f])) continue;
      if (footwearOverLegs(recipes[l], recipes[f])) add(f, l);
      else { add(l, f); for (const s of socks) add(l, s); }
    }
  }
  // a band on the arm lies over gloves, whatever their order (FITTING.md §5.8 rule 11): gloves have no layer, so by
  // layer and list neither was built over the other, and a glove came through an arm cover worn over it
  if (!asBefore) for (const b of recipes.map((r, i) => (isArmBand(r) ? i : -1)).filter((i) => i >= 0)) for (const g of fam('gloves')) add(b, g);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j || L[i] === null || L[j] === null) continue;
    if (L[j] < L[i] || (L[j] === L[i] && j < i)) add(i, j);
  }
  return recipes.map((r, i) => recipes.map((q, j) => j).filter((j) => j !== i && reaches(i, j)));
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
  // (and a dress: a top worn over one, VRMX-A D50b, cannot tuck into it)
  const over = wornOver(recipes)[i].find((j) => recipes[j].family === 'skirt' || recipes[j].family === 'dress' || (recipes[j].family === 'legs' && L[j] !== LAYER_UNDER)) ?? null;
  if (r.values?.tuck === 'out') return { lies: 'out', by: 'tuck', over };
  return over !== null ? { lies: 'out', by: 'order', over } : { lies: 'in', by: null, over: null };
}

/**
 * The order to build an outfit in: every garment after the garments it is worn over (wornOver), and otherwise by
 * layer and then by place in the list. → indices
 */
export function buildOrder(recipes, { [AS_BEFORE]: asBefore = false } = {}) {
  const L = layersOf(recipes), over = wornOver(recipes, { [AS_BEFORE]: asBefore }), done = new Set(), order = [];
  const key = (i) => [L[i] ?? 0, i];
  while (order.length < recipes.length) {
    let best = -1;
    for (let i = 0; i < recipes.length; i++) {
      if (done.has(i) || !over[i].every((j) => done.has(j))) continue;
      if (best < 0 || key(i)[0] < key(best)[0] || (key(i)[0] === key(best)[0] && i < best)) best = i;
    }
    done.add(best); order.push(best);
  }
  return order;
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
 * opts[AS_BEFORE] (./then.js): socks over a leg garment as builder 4 built them before their sole was kept (./build.js makeGarment);
 * not to be given with a memo.
 * → [makeGarment's result] in the recipes' order
 */
export function buildOutfit(body, recipes, { on = null, memo = null, [AS_BEFORE]: asBefore = false } = {}) {
  const over = wornOver(recipes, { [AS_BEFORE]: asBefore }), unders = underOf(recipes), swings = swingOf(recipes);
  const built = new Array(recipes.length), keys = new Array(recipes.length);
  for (const i of buildOrder(recipes, { [AS_BEFORE]: asBefore })) {
    // with a memo (a Map kept for one body and one `on`), a garment built before over the same garments is reused
    keys[i] = memo ? buildKey(recipes[i], unders[i], over[i].map((j) => keys[j])) : null;
    const had = memo?.get(keys[i]);
    built[i] = had || makeGarment(body, recipes[i], { under: unders[i], swing: swings[i], inner: over[i].map((j) => built[j]), on, [AS_BEFORE]: asBefore });
    if (memo && !had) memo.set(keys[i], built[i]);
  }
  return built;
}
