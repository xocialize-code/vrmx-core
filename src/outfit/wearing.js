// Which garments of an outfit a character can wear together. An outfit in the making may hold any garments; worn,
// each becomes an item in a slot, and the closet's slot rules (VRMX-A §7.2, ../closet/slots.js) take off what clashes.
// These say so before anything is worn: which pairs clash, what putting the garments on in order leaves on, and the
// set to keep when a list has to be one that can be worn.

import { itemsClash as slotsClash } from '../closet/slots.js';
import { itemTypeOf, itemLayerOf } from './families.js';
import { buildValues } from './build.js';

// a garment there is no item of yet (no slot: families.js ITEM_TYPE_OF, `open`) clashes with nothing
const itemsClash = (a, b) => a.slot !== null && b.slot !== null && slotsClash(a, b);

/**
 * How a recipe's item is worn: its slot and its type (families.js itemTypeOf), which is what the wearing rules read
 * (../closet/slots.js itemsClash), and the layer its item is written in (families.js itemLayerOf).
 * → { slot, type, layer? }, slot and type null for a family there is no item of; layer only when it is not 0
 */
export function wornAs(recipe) {
  const t = itemTypeOf(recipe.family, recipe.style, buildValues(recipe));
  const layer = itemLayerOf(recipe.family, recipe.values);
  return { slot: t?.slot ?? null, type: t?.type ?? null, ...(layer ? { layer } : {}) };
}

/** The slot a recipe's item is worn in (families.js itemTypeOf), or null for a family there is no item of. */
export const slotOfRecipe = (recipe) => wornAs(recipe).slot;

/** Whether the items of two recipes cannot be worn together, by their slots and types. */
export const cannotWearTogether = (a, b) => itemsClash(wornAs(a), wornAs(b));

/** Every pair of garments that cannot be worn together. → [[i, j]] with i < j, in the list's order */
export function wearClashes(recipes) {
  const as = recipes.map(wornAs);
  const out = [];
  for (let i = 0; i < recipes.length; i++) for (let j = i + 1; j < recipes.length; j++) if (itemsClash(as[i], as[j])) out.push([i, j]);
  return out;
}

/**
 * What is left on when the garments are put on one after another, as the closet does it: each takes off what it
 * clashes with among those on (../closet/ops.js putOn). → { worn: [index], off: [{ index, by }] }, `by` the garment
 * whose putting on took `index` off
 */
export function wornInOrder(recipes) {
  const as = recipes.map(wornAs);
  let worn = [];
  const off = [];
  recipes.forEach((_, i) => {
    for (const w of worn) if (itemsClash(as[w], as[i])) off.push({ index: w, by: i });
    worn = worn.filter((w) => !itemsClash(as[w], as[i]));
    worn.push(i);
  });
  return { worn, off: off.sort((a, b) => a.index - b.index) };
}

// past this many clashing garments the sets are not all tried: the first named are kept
const TRY_ALL = 12;

/**
 * The garments to keep so that all can be worn together, and the ones set aside: the largest such set; of two as
 * large, the one with a onepiece (the slot rules' word for it is that it replaces tops and bottoms); then the one
 * whose garments come first in the list. → { keep: [index], aside: [{ index, with: [index] }] }, `with` the kept
 * garments it cannot be worn with
 */
export function wearableSet(recipes) {
  const as = recipes.map(wornAs);
  const clash = (i, j) => itemsClash(as[i], as[j]);
  const inClash = recipes.map((_, i) => recipes.some((__, j) => j !== i && clash(i, j)));
  const c = recipes.map((_, i) => i).filter((i) => inClash[i]);
  let best = [];
  if (c.length > TRY_ALL) {
    for (const i of c) if (!best.some((k) => clash(k, i))) best.push(i);
  } else {
    const better = (a, b) => {
      if (a.length !== b.length) return a.length > b.length;
      const one = (s) => s.some((i) => as[i].slot === 'onepiece');
      if (one(a) !== one(b)) return one(a);
      for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k];
      return false;
    };
    for (let m = 1; m < 2 ** c.length; m++) {
      const s = c.filter((_, k) => m & (1 << k));
      if (s.some((i, x) => s.some((j, y) => y > x && clash(i, j)))) continue;
      if (better(s, best)) best = s;
    }
  }
  const keep = recipes.map((_, i) => i).filter((i) => !inClash[i] || best.includes(i));
  const aside = c.filter((i) => !best.includes(i)).map((i) => ({ index: i, with: keep.filter((k) => clash(i, k)) }));
  return { keep, aside };
}
