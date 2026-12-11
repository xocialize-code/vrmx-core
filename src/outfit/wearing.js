// Which garments of an outfit a character can wear together. An outfit in the making may hold any garments; worn,
// each becomes an item in a slot, and the closet's slot rules (VRMX-A §7.2, ../closet/slots.js) take off what clashes.
// These say so before anything is worn: which pairs clash, what putting the garments on in order leaves on, and the
// set to keep when a list has to be one that can be worn.

import { slotsClash } from '../closet/slots.js';
import { itemTypeOf } from './families.js';
import { buildValues } from './build.js';

/** The slot a recipe's item is worn in (families.js itemTypeOf), or null for a family there is no item of. */
export function slotOfRecipe(recipe) {
  return itemTypeOf(recipe.family, recipe.style, buildValues(recipe))?.slot ?? null;
}

/** Whether the items of two recipes cannot be worn together, by their slots. */
export const cannotWearTogether = (a, b) => slotsClash(slotOfRecipe(a), slotOfRecipe(b));

/** Every pair of garments that cannot be worn together. → [[i, j]] with i < j, in the list's order */
export function wearClashes(recipes) {
  const slots = recipes.map(slotOfRecipe);
  const out = [];
  for (let i = 0; i < recipes.length; i++) for (let j = i + 1; j < recipes.length; j++) if (slotsClash(slots[i], slots[j])) out.push([i, j]);
  return out;
}

/**
 * What is left on when the garments are put on one after another, as the closet does it: each takes off what it
 * clashes with among those on (../closet/ops.js putOn). → { worn: [index], off: [{ index, by }] }, `by` the garment
 * whose putting on took `index` off
 */
export function wornInOrder(recipes) {
  const slots = recipes.map(slotOfRecipe);
  let worn = [];
  const off = [];
  recipes.forEach((_, i) => {
    for (const w of worn) if (slotsClash(slots[w], slots[i])) off.push({ index: w, by: i });
    worn = worn.filter((w) => !slotsClash(slots[w], slots[i]));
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
  const slots = recipes.map(slotOfRecipe);
  const clash = (i, j) => slotsClash(slots[i], slots[j]);
  const inClash = recipes.map((_, i) => recipes.some((__, j) => j !== i && clash(i, j)));
  const c = recipes.map((_, i) => i).filter((i) => inClash[i]);
  let best = [];
  if (c.length > TRY_ALL) {
    for (const i of c) if (!best.some((k) => clash(k, i))) best.push(i);
  } else {
    const better = (a, b) => {
      if (a.length !== b.length) return a.length > b.length;
      const one = (s) => s.some((i) => slots[i] === 'onepiece');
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
