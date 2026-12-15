// The option that builds a garment as the 1.0 built it (a sock over a leg garment before its sole was kept, a leg
// garment over socks before the edge rule, the order before socks lay under trousers: FITTING.md §5.8 rule 9). Only
// for recognising items made then (../fit/worn.js) and for the tests. It is a symbol from a module the package's exports
// do not reach, so no caller outside vrmx-core can make such an item.
export const AS_BEFORE = Symbol('vrmx-core: built as the 1.0 built it');
// its values: true, as the 1.0 built it (none of the rules since); BEFORE_HANG, as it was built up to the rule for a top
// or a jacket that hangs over a skirt (./clear.js clearHung), with every rule before that one.
export const BEFORE_HANG = 'before hang';
