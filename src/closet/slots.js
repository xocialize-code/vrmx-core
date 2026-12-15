// The wearing rules (VRMX-A §7.2) as one test, shared by the closet's operations, the checker, the import's clash list
// and what makes outfits to be worn.

/**
 * Whether two items, by their slots alone, cannot be worn together: one item per slot except `accessory`; a
 * `onepiece` with no `tops` or `bottoms`. Two items with no slot recorded count as sharing one, as the closet has
 * always read them. Legwear is a slot of its own (D48a): a `onepiece` does not replace it, and it is worn with
 * `bottoms`. The whole rule is itemsClash, which also reads the type.
 */
export function slotsClash(a, b) {
  if (a === b) return a !== 'accessory';
  return (a === 'onepiece' && (b === 'tops' || b === 'bottoms')) || (b === 'onepiece' && (a === 'tops' || a === 'bottoms'));
}

/**
 * Whether two items cannot be worn together (VRMX-A §7.2): by their slots (slotsClash), and an item in `legwear`
 * with one of type `pants`: trousers and legwear take each other's place (D48c). a, b: anything with `slot` and
 * `type` (a closet entry, an item's manifest, outfit/families.js itemTypeOf).
 * The rule names the type `pants` and no other: an item in `bottoms` of another type (a skirt, a vendor's type) or
 * with no type recorded is worn with legwear.
 * Two items in `tops` are worn together when their `layer` differs (D49a; absent: 0): one top per layer.
 * A `onepiece` and a top of a higher layer are worn together, the top over (D50a): a onepiece replaces the tops of
 * layer 0 and `bottoms`.
 */
export function itemsClash(a, b) {
  if (a?.slot === 'tops' && b?.slot === 'tops' && (a?.layer ?? 0) !== (b?.layer ?? 0)) return false;
  // a top of a higher layer is worn with a onepiece, over it; a onepiece replaces the tops of layer 0 only (D50a)
  if ((a?.slot === 'onepiece' && b?.slot === 'tops' && (b?.layer ?? 0) > 0) || (b?.slot === 'onepiece' && a?.slot === 'tops' && (a?.layer ?? 0) > 0)) return false;
  if (slotsClash(a?.slot, b?.slot)) return true;
  return (a?.slot === 'legwear' && b?.type === 'pants') || (b?.slot === 'legwear' && a?.type === 'pants');
}

/** Whether a set of items holds legwear together with trousers (the part of itemsClash that the slots do not say). */
export function legwearWithTrousers(items) {
  const list = (items || []).filter(Boolean);
  return list.some((a) => a.slot === 'legwear' && list.some((b) => b !== a && b.type === 'pants'));
}
