// The slot rules (VRMX-A §7.2) as one test, shared by the closet's operations and by what makes outfits to be worn.

/**
 * Whether two items, by their slots, cannot be worn together: one item per slot except `accessory`; a `onepiece`
 * with no `tops` or `bottoms`. Two items with no slot recorded count as sharing one, as the closet has always read them.
 */
export function slotsClash(a, b) {
  if (a === b) return a !== 'accessory';
  return (a === 'onepiece' && (b === 'tops' || b === 'bottoms')) || (b === 'onepiece' && (a === 'tops' || a === 'bottoms'));
}
