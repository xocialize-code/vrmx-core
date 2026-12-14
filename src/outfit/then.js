// The option that builds a garment as the 1.0 built it (a sock over a leg garment before its sole was kept, a leg
// garment over socks before the edge rule, the order before socks lay under trousers: FITTING.md §5.8 rule 9). Only
// for recognising items made then (../fit/worn.js) and for the tests. It is a symbol from a module the package's exports
// do not reach, so no caller outside vrmx-core can make such an item.
export const AS_BEFORE = Symbol('vrmx-core: built as the 1.0 built it');
