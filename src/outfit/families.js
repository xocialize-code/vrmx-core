// The outfit recipe's vocabulary: garment families, the styles inside a family, and the values each one takes.
//
// A recipe's kind is its family (top, legs, footwear …), the grouping a picture reader can tell apart. A family has
// more than one style only where the styles are built differently (a jacket is one shell, a robe adds an open skirt).
// Everything else that tells garments apart (sleeve, neckline, length, fit) is a value, and the old named garments
// (T-shirt, crop top, shorts …) are presets (./presets.js).
//
// The values keep the meaning the shell and lathe builders give them, as fractions from 0 to 1 between two body
// landmarks; ./levels.js turns them into heights and back.

/** The hoods a garment can have (./build.js hoodOf builds it): worn down, in a pouch on the back. */
export const HOODS = Object.freeze(['none', 'down']);
/** Which arms or legs a band goes round. */
export const SIDES = Object.freeze(['both', 'left', 'right']);
export const LENSES = Object.freeze(['none', 'solid']);
/** How an underwear or swimwear top is held up: straps over the shoulders, or a halter round the back of the neck. */
export const STRAPS = Object.freeze(['over', 'halter']);
/** Where a skirt can be slit up from its hem (./build.js sweepSkirt cuts it): behind, at the wearer's left or right, or at both sides. */
export const SLITS = Object.freeze(['none', 'back', 'left', 'right', 'sides']);
// a pleat's shape: soft, a rounded fold (what a recipe without the value builds); knife, cloth that stands out across
// the pleat and folds back at its crease
export const PLEAT_SHAPES = Object.freeze(['soft', 'knife']);
/** How a top is worn with a skirt or trousers (./layers.js): tucked in, under them, or out, over them. */
export const TUCKS = Object.freeze(['in', 'out']);
/** The collars and the cuffs a garment can have (./build.js bandsOf builds them). */
export const COLLARS = Object.freeze(['none', 'stand', 'flat', 'round']);
export const CUFFS = Object.freeze(['none', 'band', 'turned']);

/**
 * Every value a recipe can hold: its type, its range, its default and what it means. Numbers are fractions unless
 * said otherwise. An `optional` value came after recipe version 1 was kept in outfits and items: a recipe may leave
 * it out, which is its default, and a new recipe holds it only once it is set.
 */
export const FIELDS = Object.freeze({
  length: { type: 'number', min: 0, max: 1, default: 0.6, means: 'where the hem (or, for socks and footwear, the top) ends; between the landmarks levels.js names for the family. Headwear: how low a beanie comes (above the eyes); a witch hat\'s brim, 0.2 to 0.4 m wide. Ears: how tall they are (a cat\'s 5.5 to 10 cm, a rabbit\'s 10 to 20 cm). A tail: how long it is (a cat\'s 30 to 70 cm, a fox\'s 25 to 50 cm; a puff\'s size). Glasses: how wide a lens is (4.8 to 6.5 cm on Spec)' },
  sleeve: { type: 'number', min: 0, max: 1, default: 0.35, means: 'where the sleeve ends, from the shoulder to the wrist; 0.02 or less is no sleeve' },
  fit: { type: 'number', min: 0, max: 1, default: 0.35, means: 'how far the cloth stands off the body, close to loose. A witch hat: its crown\'s height, 0.30 to 0.46 m. Glasses: how far they stand off the face, 3 to 15 mm' },
  neckline: { type: 'enum', values: ['crew', 'v', 'scoop', 'boat', 'turtle'], default: 'crew', means: 'the shape of the neckline' },
  neckDepth: { type: 'number', min: 0, max: 1, default: 0.15, means: 'how deep the neckline goes' },
  rise: { type: 'number', min: 0, max: 1, default: 0.5, means: 'where the waistband sits, from the high hip to the waist. A band: where it sits, from the wrist to the top of the arm, from the ankle to the top of the thigh, from the high hip to the waist; a choker, from the base of the neck to under the jaw. A tail: how far it lifts, from hanging down behind the legs to standing up. Glasses: how high they sit, from 8 mm under the eyes\' middle to 8 mm over it' },
  flare: { type: 'number', min: 0, max: 1, default: 0.2, means: 'how far a skirt or a trouser leg spreads below its top. A tie: how wide its blade is at its widest (4 to 9 cm); a bow: how tall its loops are for their length. Ears: how far apart they stand, as their angle from the top of the head. A tail: how thick it is. Glasses: how tall a lens is for its width (0.6 to 1)' },
  pleats: { type: 'integer', min: 0, max: 24, step: 2, default: 0, means: 'the number of pleats around a skirt; 0 is none' },
  pleatShape: { type: 'enum', values: PLEAT_SHAPES, default: 'soft', optional: true, means: 'the shape of a skirt\'s pleats: soft, rounded folds, or knife pleats, whose cloth stands out further across each pleat and folds back at a crease, the fold deepening from none at the top to the hem' },
  waistband: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'a band round a skirt\'s top, which the skirt comes out from under: 0 is none, else 2 to 5 cm tall' },
  thickness: { type: 'number', min: 0, max: 1, default: 0.3, means: 'how thick the cloth is. Glasses: how thick the rims are (2 to 4.8 mm across)' },
  open: { type: 'number', min: 0, max: 1, default: 0, means: 'how wide the front opening is' },
  puff: { type: 'number', min: 0, max: 1, default: 0, means: 'how much a sleeve puffs out' },
  bell: { type: 'number', min: 0, max: 1, default: 0, means: 'how much a sleeve widens toward its end' },
  ruffle: { type: 'number', min: 0, max: 1, default: 0, means: 'how strongly a hem ruffles' },
  collar: { type: 'enum', values: COLLARS, default: 'none', optional: true, means: 'the collar on the neckline: a stand collar rises up the neck; a flat one lies back over the cloth with points at the front; a round one lies back with no points. On a jacket or a robe with an open front a flat one is a collar with lapels down the front and a notch between them, a round one a shawl collar, one band from the neck down to where the front closes' },
  collarSize: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'how tall a stand collar is (2 to 5.5 cm), or how wide a flat or round one (2 to 6 cm at the back; a flat one\'s points reach 1.5 to 4 cm further). With lapels: the collar 2.5 to 5 cm at the back and the lapels up to 2.8 to 6.5 cm; a shawl collar 2 to 3.5 cm at the back and 3.5 to 7.5 cm at its fullest; never wider than the chest leaves room for' },
  cuff: { type: 'enum', values: CUFFS, default: 'none', optional: true, means: 'the cuff at a sleeve\'s end: a band takes the sleeve\'s last stretch and holds it close to the arm; a turned one folds back over the sleeve and stands off it' },
  cuffSize: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'how long a band cuff is (1.5 to 7 cm, never more than six tenths of the sleeve), or how far a turned one folds back (3 to 9 cm)' },
  hood: { type: 'enum', values: HOODS, default: 'none', optional: true, means: 'a hood sewn to the neckline, a part of its own: worn down, it lies in a pouch on the back with its rim standing round the neck. A garment with a hood has no collar' },
  hoodSize: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'how large the hood is: its pouch hangs 16 to 27 cm down the back, and its rim stands 5 to 8 cm above the neckline behind the neck' },
  frill: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'a gathered strip of cloth sewn along the hem, a part of its own: how deep it is (2 to 8 cm); 0 is none. The hem\'s own wave is `ruffle`' },
  petticoat: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'an under-skirt showing below the hem, or below the hem\'s frill: how far it shows (1.5 to 6 cm); 0 is none' },
  side: { type: 'enum', values: SIDES, default: 'both', optional: true, means: 'which arms or legs a band goes round: both, or the wearer\'s left or right alone' },
  tails: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'how long the two tails under a bow\'s knot are (3 to 14 cm); 0 is none' },
  lens: { type: 'enum', values: LENSES, default: 'none', optional: true, means: 'what is in the rims of a pair of glasses: nothing, or a solid lens in the trim colour (dark in our presets; not see-through)' },
  swing: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'how freely a skirt\'s cloth swings. Above 0 the cloth below the hips hangs from chains of the item\'s own bones, which follow the legs and are moved by springs: low, the cloth stays with the body; high, its hem trails behind a turn and swings back. Any value above 0 gives the item those bones, and the number only says how soft their springs are. Cloth that lies close on the legs is held stiff at any value. 0 is a cloth carried by the legs alone, with no bones of its own. A tail (a cat\'s, a fox\'s): above 0 it bends along one chain of its own bones, rooted on the hips, and is then written as a worn accessory skinned to that chain; 0 is the rigid tail pinned to the hips' },
  vee: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'a robe\'s front opening, widening toward the hem: 0 the same width from the waist down, 1 the widest (54° more of the hem on each side than at the waist), most of the widening in the upper half' },
  drop: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'where a robe\'s skirt starts: 0 at the waist, 1 at the high hip, its body shut down to there' },
  backFlare: { type: 'number', min: 0, max: 1, default: 0, optional: true, means: 'where a robe\'s flare goes: 0 evenly all round, 1 to the sides and back, its front edges falling nearly straight down (straight ahead they come forward a third as far as with the flare even)' },
  slit: { type: 'enum', values: SLITS, default: 'none', optional: true, means: 'a slit cut up from a skirt\'s hem: behind, at the wearer\'s left or right, or at both sides. It is a narrow opening, a few centimetres wide at the hem, and each of its edges moves with the cloth on its own side. A skirt with pleats, with cloth that swings, or with a frill or a petticoat takes none' },
  slitSize: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'how far up a slit goes: from the hem (0) to 6 cm under the hips\' joint (1)' },
  legTuck: { type: 'enum', values: TUCKS, default: 'out', optional: true, means: 'how a leg garment is worn with the shoes or boots its hem comes down to: in, tucked into them (the footwear built over it), or out, over them (built over the footwear). Left out it is read from how loose each is: the footwear goes over when it stands as far off the leg at its top as the leg garment does anywhere between the ankle and that top' },
  overTop: { type: 'enum', values: Object.freeze(['no', 'yes']), default: 'no', optional: true, means: 'whether a top is made to be worn over another top (a cardigan or a hooded top over a shirt): its item is written in layer 1 (VRMX-A D49), worn with a top of layer 0 and built over it. It changes nothing of its shape' },
  tuck: { type: 'enum', values: TUCKS, default: 'in', optional: true, means: 'how a top is worn with a skirt or trousers: tucked in, with the skirt built over it, or out, built over them. Left out it is tucked in, and with trousers the outfit\'s order says which of the two is over the other' },
  cover: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'underwear and swimwear: how high the cloth comes over the chest, from just over the bust (0) to near the collarbone (1)' },
  gore: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'underwear and swimwear: how far the cloth between the cups comes down, from level with the cups (0, one front) to the band (1, two cups)' },
  cut: { type: 'number', min: 0, max: 1, default: 0.5, optional: true, means: 'underwear and swimwear: how high the leg openings reach at the side, from across the top of the thigh (0, short legs) to the hip bone (1, cut high)' },
  straps: { type: 'enum', values: STRAPS, default: 'over', optional: true, means: 'underwear and swimwear: how a top is held up: straps running straight from the cups over the shoulders and down the back to the band, or a halter, running straight from the cups to the sides of the neck and round the back of it, with nothing on the back above the band' },
  strapWidth: { type: 'number', min: 0, max: 1, default: 0.25, optional: true, means: 'underwear and swimwear: how wide the straps are, from 10 mm (0) to 40 mm (1)' },
  sway: { type: 'number', min: -1, max: 1, default: 0, optional: true, means: 'how far a tail drifts to one side as it goes, in a slow S: above 0 to the wearer\'s left, below 0 to the right; 0 keeps it in the body\'s middle' },
});

const style = (builder, fields) => Object.freeze({ builder, fields: Object.freeze(fields) });

/**
 * The families. `styles` lists each style's builder and the values it uses; `style` is the default style.
 * Builders: `shell` (grown from the body's own skin), `lathe` (swept round an axis), or both.
 */
export const FAMILIES = Object.freeze({
  top: {
    label: 'Top',
    style: 'regular',
    styles: {
      regular: style('shell', ['length', 'sleeve', 'puff', 'bell', 'fit', 'neckline', 'neckDepth', 'ruffle', 'thickness', 'collar', 'collarSize', 'cuff', 'cuffSize', 'hood', 'hoodSize', 'overTop', 'tuck']),
      straps: style('shell', ['length', 'fit', 'neckline', 'neckDepth', 'ruffle', 'thickness', 'overTop', 'tuck']),
      loose: style('shell', ['length', 'sleeve', 'fit', 'neckline', 'neckDepth', 'thickness', 'collar', 'collarSize', 'cuff', 'cuffSize', 'hood', 'hoodSize', 'overTop', 'tuck']),
      // the front open from the neckline to the hem, or buttoned up with `open` at 0.02 or less. It is a style and not a
      // value of the two above: `open` is a value every recipe of its style holds, and the tops made before hold none
      cardigan: style('shell', ['length', 'sleeve', 'fit', 'open', 'neckline', 'neckDepth', 'thickness', 'cuff', 'cuffSize', 'overTop', 'tuck']),
    },
  },
  outer: {
    label: 'Outer layer',
    style: 'jacket',
    styles: {
      jacket: style('shell', ['length', 'sleeve', 'fit', 'open', 'thickness', 'collar', 'collarSize', 'cuff', 'cuffSize']),
      robe: style('shell+lathe', ['length', 'sleeve', 'bell', 'fit', 'open', 'drop', 'vee', 'flare', 'backFlare', 'thickness', 'collar', 'collarSize', 'cuff', 'cuffSize', 'swing']),
    },
  },
  dress: {
    label: 'Dress',
    style: 'basic',
    styles: { basic: style('shell+lathe', ['length', 'sleeve', 'puff', 'fit', 'neckline', 'neckDepth', 'flare', 'pleats', 'pleatShape', 'ruffle', 'thickness', 'collar', 'collarSize', 'cuff', 'cuffSize', 'frill', 'petticoat', 'swing']) },
  },
  apron: {
    label: 'Apron',
    style: 'basic',
    styles: { basic: style('shell+lathe', ['length', 'ruffle', 'thickness', 'frill', 'swing']) },
  },
  skirt: {
    label: 'Skirt',
    style: 'basic',
    styles: { basic: style('lathe', ['length', 'rise', 'flare', 'pleats', 'pleatShape', 'waistband', 'ruffle', 'thickness', 'frill', 'petticoat', 'swing', 'slit', 'slitSize']) },
  },
  legs: {
    label: 'Legs',
    style: 'trousers',
    styles: {
      trousers: style('shell', ['length', 'fit', 'rise', 'flare', 'thickness', 'legTuck']),
      leggings: style('shell', ['length', 'fit', 'rise', 'thickness', 'legTuck']),
    },
  },
  socks: {
    label: 'Socks',
    style: 'basic',
    styles: { basic: style('shell', ['length', 'thickness']) },
  },
  footwear: {
    label: 'Footwear',
    style: 'shoe',
    styles: {
      shoe: style('shell', ['length', 'thickness']),
      boot: style('shell', ['length', 'fit', 'thickness']),
    },
  },
  gloves: {
    label: 'Gloves',
    style: 'basic',
    styles: { basic: style('shell', ['length', 'thickness']) },
  },
  headwear: {
    label: 'Headwear',
    style: 'beanie',
    styles: {
      beanie: style('lathe', ['length', 'fit', 'thickness']),
      witchHat: style('lathe', ['length', 'fit', 'thickness']),
      headband: style('lathe', ['ruffle', 'thickness']),
      // ears standing on the head (./pins.js): their height, how far apart they stand, how deep they are
      catEars: style('lathe', ['length', 'flare', 'thickness']),
      rabbitEars: style('lathe', ['length', 'flare', 'thickness']),
    },
  },
  // worn at the neck. A choker is a band of cloth round the neck, the skin between two cuts across the neck's own
  // line; its length is its width (8 to 40 mm)
  neckwear: {
    label: 'Neckwear',
    style: 'choker',
    styles: {
      choker: style('shell', ['length', 'rise', 'fit', 'thickness']),
      // made, not cut from the skin (./neckwear.js): a knot under the pit of the neck (over a top or a dress, at its
      // neckline's lowest point) with a blade down the chest, or with a loop to each side and tails
      tie: style('lathe', ['length', 'flare', 'thickness']),
      bow: style('lathe', ['length', 'flare', 'thickness', 'tails']),
    },
  },
  // glasses on the head (./pins.js): how wide a lens is, how tall for its width, how thick the rims are, how high
  // they sit, how far off the face, and whether they have lenses
  eyewear: {
    label: 'Glasses',
    style: 'round',
    styles: {
      round: style('lathe', ['length', 'flare', 'thickness', 'rise', 'fit', 'lens']),
      square: style('lathe', ['length', 'flare', 'thickness', 'rise', 'fit', 'lens']),
    },
  },
  // a tail on the hips (./pins.js). Its length, how thick it is, how far it lifts, and how far it drifts to one side.
  // Rigid, pinned to the hips; with `swing` above 0 a cat's or a fox's bends along one chain of its own bones
  // (./swing.js planTail) and is written as a worn accessory (itemTypeOf). A puff is a ball and takes none
  tail: {
    label: 'Tail',
    style: 'cat',
    styles: {
      cat: style('lathe', ['length', 'flare', 'rise', 'sway', 'swing']),
      fox: style('lathe', ['length', 'flare', 'rise', 'sway', 'swing']),
      puff: style('lathe', ['length', 'flare', 'rise']),
    },
  },
  // what is worn next to the skin, underwear and swimwear alike: one construction, and the look says which. A top on
  // straps, a bandeau with none, a bottom, or a suit in one piece. Skin-tight, and under everything else
  inner: {
    label: 'Underwear and swimwear',
    style: 'brief',
    styles: {
      top: style('shell', ['length', 'cover', 'gore', 'straps', 'strapWidth', 'thickness']),
      bandeau: style('shell', ['length', 'cover', 'thickness']),
      brief: style('shell', ['rise', 'cut', 'thickness']),
      suit: style('shell', ['cover', 'gore', 'cut', 'straps', 'strapWidth', 'thickness']),
    },
  },
  // a band of cloth round an arm, a leg or the waist (`wrap`, since a garment's own collar and cuffs are its bands):
  // a wristband, an arm cover, a garter, a belt. Its length is its width, from 12 mm to the whole limb (15 to 90 mm
  // at the waist); its rise is where its upper edge sits
  wrap: {
    label: 'Band',
    style: 'arm',
    styles: {
      arm: style('shell', ['length', 'rise', 'fit', 'thickness', 'side']),
      leg: style('shell', ['length', 'rise', 'fit', 'thickness', 'side']),
      waist: style('shell', ['length', 'rise', 'fit', 'thickness']),
    },
  },
});

export const FAMILY_NAMES = Object.freeze(Object.keys(FAMILIES));

/**
 * How a family is written as a VRMX-W item (its type, VRMXW §6) and worn (its slot, VRMXA §7.2). Headwear is a pin
 * on the head (every vertex of it is weighted wholly to the head). An apron is a `bodyAccessory`: VRMX-W has no apron
 * type, and a body accessory is worn on the skeleton beside the clothes. Leggings are legwear, worn under a skirt or
 * a dress (ITEM_TYPE_OF_STYLE; VRMX-A §7.2, D48); trousers and shorts are `pants`. One is open: VRMX-A puts jackets
 * in `tops` and robes in `onepiece`, where VRMX-W's `coat` is `outer`.
 */
export const ITEM_TYPE_OF = Object.freeze({
  top: { type: 'top', slot: 'tops' },
  outer: { type: 'coat', slot: 'outer', open: 'VRMX-A §7.2 puts jackets in tops and robes in onepiece' },
  dress: { type: 'dress', slot: 'onepiece' },
  apron: { type: 'bodyAccessory', slot: 'accessory' },
  skirt: { type: 'skirt', slot: 'bottoms' },
  legs: { type: 'pants', slot: 'bottoms' },
  socks: { type: 'socks', slot: 'socks' },
  footwear: { type: 'shoes', slot: 'shoes' },
  gloves: { type: 'gloves', slot: 'gloves' },
  headwear: { type: 'hat', slot: 'accessory', kind: 'pin', bone: 'head' },
  // bands bend with the neck, the limb or the waist they go round: body accessories (VRMX-W §6), any number worn
  neckwear: { type: 'bodyAccessory', slot: 'accessory' },
  wrap: { type: 'bodyAccessory', slot: 'accessory' },
  // glasses follow the head (VRMX-W §6)
  eyewear: { type: 'glasses', slot: 'accessory', kind: 'pin', bone: 'head' },
  // a tail follows the hips (VRMX-W §6)
  tail: { type: 'tail', slot: 'accessory', kind: 'pin', bone: 'hips' },
  // underwear and swimwear, a bottom here and the others by style (ITEM_TYPE_OF_STYLE; VRMX-W §6, W51)
  inner: { type: 'innerBottom', slot: 'inner' },
});

// what a style is written as, where it differs from its family ('family/style'): the leggings style, at any length,
// is legwear (VRMX-W §6, W44). Items of it made before were `pants` in `bottoms`, and stay so (D48e).
// Underwear's and swimwear's top and bandeau are innerTop, a suit innerSuit (W51).
const ITEM_TYPE_OF_STYLE = Object.freeze({
  'legs/leggings': Object.freeze({ type: 'legwear', slot: 'legwear' }),
  'inner/top': Object.freeze({ type: 'innerTop', slot: 'inner' }),
  'inner/bandeau': Object.freeze({ type: 'innerTop', slot: 'inner' }),
  'inner/suit': Object.freeze({ type: 'innerSuit', slot: 'inner' }),
});

// a tail that swings bends with its own chain, which a mesh pinned under one bone cannot: it is an accessory that
// bends, skinned like any worn item (VRMX-W §6 `bodyAccessory`)
const SWINGING_TAIL = Object.freeze({ type: 'bodyAccessory', slot: 'accessory' });

/**
 * How one style of a family is written as an item: its family's row of ITEM_TYPE_OF, or the style's own where it has
 * one. A `pin` names the humanoid bone it follows (`bone`); every other one is worn, skinned to the body's bones.
 * values: the recipe's values (./recipe.js buildValues), for the one family whose values change what it is written as:
 * a tail with `swing` above 0, in a style that takes it, is worn (SWINGING_TAIL); left out, the family's row.
 * → { type, slot, kind ('worn' | 'pin'), bone?, open? } or null for a family there is none of
 */
/** The layer (VRMX-W §4) an item made from a recipe is written in: 1 for a top made to go over another top (VRMX-A D49b), else 0. */
export const itemLayerOf = (family, values = null) => (family === 'top' && values?.overTop === 'yes' ? 1 : 0);

export function itemTypeOf(family, style, values = null) {
  if (family === 'tail' && values?.swing > 0 && FAMILIES.tail.styles[style]?.fields.includes('swing')) return { kind: 'worn', ...SWINGING_TAIL };
  const row = ITEM_TYPE_OF_STYLE[`${family}/${style}`] || ITEM_TYPE_OF[family];
  return row ? { kind: 'worn', ...row } : null;
}

/**
 * Which layer each family is worn in, from the skin out: what is worn in a higher layer is built to clear the cloth of
 * the lower ones (./layers.js, ./clear.js). Inside one layer the outfit's order decides: a garment later in the list is
 * worn over one earlier. Footwear, gloves and headwear (null) stand apart and neither clear nor are cleared.
 * A top worn out is in a layer of its own (layerOfRecipe).
 */
export const LAYER_OF = Object.freeze({
  // underwear and swimwear lie under everything, legwear under a skirt included (./layers.js LAYER_UNDER)
  inner: 0.25,
  socks: 1, legs: 1, top: 1, skirt: 2, dress: 2, apron: 3, outer: 4, footwear: null, gloves: null, headwear: null, eyewear: null,
  // over a top, a skirt and a dress, under an apron and a jacket
  neckwear: 2.5, wrap: 2.5,
  // a tail is worn over everything that has a layer: it comes out through the cloth on the hips and lies outside it
  // (./pins.js keeps it clear of that cloth; nothing is cleared over a tail)
  tail: 9,
});

// the layer of a style, where it differs from its family's ('family/style'): a band round a leg is worn over socks
// and leggings and under a skirt
const LAYER_OF_STYLE = Object.freeze({ 'wrap/leg': 1.5 });

/** The layer one style of a family is worn in: its family's (LAYER_OF), or the style's own. → a number, or null */
export function layerOf(family, style) {
  const own = LAYER_OF_STYLE[`${family}/${style}`];
  return own !== undefined ? own : LAYER_OF[family] ?? null;
}

// a top worn out (`tuck`): over a skirt, trousers, socks and a band on the leg; under a tie, a belt, an apron and a jacket
const LAYER_OUT = 2.25;

/**
 * The layer one garment is worn in: its style's (layerOf), or, for a top worn out, the layer over a skirt. What asks
 * which garment lies over which takes this one, so that an outfit made and an outfit worn agree. → a number, or null
 */
export function layerOfRecipe(recipe) {
  if (recipe.family === 'top' && recipe.values?.tuck === 'out') return LAYER_OUT;
  return layerOf(recipe.family, recipe.style);
}

/** The look's choices (the fabric, not the shape). */
export const PATTERN_TYPES = Object.freeze(['none', 'stripes', 'plaid', 'dots', 'knit', 'denim', 'camo', 'image']);
export const PRINT_MODES = Object.freeze(['off', 'front', 'both']);
export const SHADINGS = Object.freeze(['toon', 'soft']);

/**
 * A garment's edges by name. The builders give each part the distance in from each edge it has (`part.edges`), so
 * paint can tell a collar from a cuff from a hem, here from the top down: `neck` (the neckline; an apron's bib top),
 * `cuff` (a sleeve's end, an armhole, the top of a sock, a glove or a shoe), `front` (a front opening), `waist` (the
 * top of a skirt or of trousers; a dress's waist seam), `side` (an apron's sides), `hem` (the bottom; a hat's band),
 * `sole`. Where a garment has a collar or cuffs, its `neck` or `cuff` edge is that band's free edge, and the seam
 * where the band meets the shell is no edge. A band round the neck, a limb or the waist has two: `upper` (toward the
 * head, the shoulder or the hip) and `lower`.
 */
export const EDGES = Object.freeze(['neck', 'cuff', 'front', 'waist', 'side', 'hem', 'sole', 'upper', 'lower']);

/**
 * How a front closes, as paint (./bake.js): a button strip, two rows of buttons, a zip, lacing through eyelets, or
 * braid (bars of cord across the chest, a button at each end, shorter toward the waist; on an open front a bar
 * from each edge of the opening to its button).
 */
export const CLOSURES = Object.freeze(['buttons', 'double', 'zip', 'lacing', 'braid']);

/** How many stripes can run along an edge. */
export const STRIPES_MAX = 3;

/**
 * A lace edge's width, in metres: the outer band of the cloth along an edge, painted as lace with its holes cut out
 * (./bake.js). Its eyelets are 0.28 of the width across: at the narrowest that is 3.4 mm, under three texels of a
 * part's texture, and narrower they close up.
 */
export const LACE_WIDTH = Object.freeze({ min: 0.012, max: 0.03, default: 0.02 });

/** A belt's width, in metres. */
export const BELT_WIDTH = Object.freeze({ min: 0.01, max: 0.08, default: 0.03 });

/** How many buttons a sleeve's end can have, in a row up the arm. */
export const CUFF_BUTTONS_MAX = 3;

/**
 * An ornamental border's motifs (./bake.js draws them, repeated along an edge): a row of diamonds with a dot between
 * two, a zigzag line with a dot in each turn, a wave with a dot in each hollow, and a key (a running line with a
 * square hook rising from it).
 */
export const BORDERS = Object.freeze(['diamonds', 'zigzag', 'waves', 'key']);
/** A border's width, in metres: how tall its motif is, across the edge it follows. */
export const BORDER_WIDTH = Object.freeze({ min: 0.012, max: 0.06, default: 0.03 });

/** How a row of thread is sewn (./stitch.js): one row, two, or a zigzag. */
export const STITCHES = Object.freeze(['none', 'single', 'double', 'zigzag']);
/** A stitch's length, in metres. */
export const STITCH_LENGTH = Object.freeze({ min: 0.002, max: 0.012, default: 0.004 });

/** How many pictures a garment may have put on it (./placed.js), and how wide one is, in metres. */
export const PLACED_MAX = 12;
export const PLACED_WIDTH = Object.freeze({ min: 0.01, max: 0.6, default: 0.16 });
/** The longer side such a picture is kept at, in pixels, at most: 60 cm of cloth has some 660 texels. */
export const PLACED_PICTURE_MAX = 512;
/**
 * Paint (./placed.js): the sheet a person paints on, in pixels a side; the largest painted sheet taken back; and what
 * is kept of it for each part, in pixels on its longer side and in bytes.
 */
export const PAINT_MAX = Object.freeze({ sheet: 2048, source: 4096, side: 1024, bytes: 3000000 });

/**
 * The painted details each family takes (./bake.js draws them; a designer offers only these): a `closure` down the
 * front, a `belt` at the waist, a `bow` at the collar, `cuffButtons` at the sleeves' ends. A family not named here
 * takes none, but for a boot (detailsOf).
 */
export const DETAILS_OF = Object.freeze({
  top: Object.freeze(['closure', 'belt', 'bow', 'cuffButtons']),
  outer: Object.freeze(['closure', 'belt', 'cuffButtons']),
  dress: Object.freeze(['closure', 'belt', 'bow', 'cuffButtons']),
  skirt: Object.freeze(['belt']),
  legs: Object.freeze(['belt']),
});
const BOOT_DETAILS = Object.freeze(['closure']);
const BOOT_CLOSURES = Object.freeze(['lacing']);
const NONE = Object.freeze([]);

/** Whether a garment has sleeves: a top, an outer layer or a dress, not on straps, its `sleeve` value over 0.02. */
export const sleeved = (family, style, values = {}) => !!DETAILS_OF[family]?.includes('cuffButtons') && style !== 'straps' && (values.sleeve ?? FIELDS.sleeve.default) > 0.02;

/**
 * The painted details a garment takes, [] for none: its family's (DETAILS_OF), and a boot's lacing up its shaft (a
 * `closure`; no other footwear takes one). Given its `values` too, cuff buttons only where it has sleeves, and a bow
 * only where its front is shut (an open one has no cloth where the knot would be).
 */
export function detailsOf(family, style, values) {
  if (family === 'footwear') return style === 'boot' ? BOOT_DETAILS : NONE;
  const d = DETAILS_OF[family] ?? NONE;
  if (!values) return d;
  const not = [...(d.includes('cuffButtons') && !sleeved(family, style, values) ? ['cuffButtons'] : []), ...(d.includes('bow') && opensFront(family, values) ? ['bow'] : [])];
  return not.length ? d.filter((x) => !not.includes(x)) : d;
}

/** The closures a garment can have (CLOSURES): every kind down a front; lacing alone on a boot; [] where it takes none. */
export function closuresOf(family, style) {
  if (family === 'footwear') return style === 'boot' ? BOOT_CLOSURES : NONE;
  return DETAILS_OF[family]?.includes('closure') ? CLOSURES : NONE;
}

/**
 * Whether a garment's front is open: a jacket's, a robe's or a cardigan's whose `open` value is over 0.02 (under it the
 * front is shut). A top of another style has no such value, and its front is shut.
 */
export const opensFront = (family, values = {}) => (family === 'outer' || family === 'top') && (values.open ?? 0) > 0.02;

/**
 * What a jacket's or a robe's collar is on an open front, where it runs on down the front's edge: 'notched' (a flat
 * one: a collar and two lapels with a notch between them) or 'shawl' (a round one: one band from the neck down to
 * where the front closes). null for any other collar: none, a stand collar, or one on a shut front or on another
 * garment, which is a top's collar.
 */
export function lapelsOf(family, values = {}) {
  if (!opensFront(family, values)) return null;
  return values.collar === 'flat' ? 'notched' : values.collar === 'round' ? 'shawl' : null;
}

/**
 * The edges a garment has, in EDGES' order: where its trim and its stripes can go. A jacket or a cardigan has a `front` edge only
 * when it is open (its `open` value over 0.02); an armhole counts as a `cuff`.
 */
export function edgesOf(family, style, values = {}) {
  switch (family) {
    case 'top': return opensFront(family, values) ? ['neck', 'cuff', 'front', 'hem'] : ['neck', 'cuff', 'hem'];
    case 'outer':
      if (style === 'robe') return ['neck', 'cuff', 'front', 'waist', 'hem'];
      return opensFront(family, values) ? ['neck', 'cuff', 'front', 'hem'] : ['neck', 'cuff', 'hem'];
    case 'dress': return ['neck', 'cuff', 'waist', 'hem'];
    case 'apron': return ['neck', 'waist', 'side', 'hem'];
    case 'skirt': case 'legs': return ['waist', 'hem'];
    case 'socks': case 'gloves': return ['cuff'];
    case 'footwear': return ['cuff', 'sole'];
    case 'headwear': case 'tail': case 'eyewear': return ['hem'];
    // (a tie and a bow have no edge a trim follows)
    case 'neckwear': return style === 'choker' ? ['upper', 'lower'] : [];
    case 'wrap': return ['upper', 'lower'];
    // underwear and swimwear: a top's or a suit's neckline runs round the cups, up inside the straps and across the
    // back, and its armholes outside them; a bandeau's is its top edge; a bottom has its waist. The hem is a top's
    // band, or a bottom's or a suit's leg openings
    case 'inner': return style === 'brief' ? ['waist', 'hem'] : style === 'bandeau' ? ['neck', 'hem'] : ['neck', 'cuff', 'hem'];
    default: return [];
  }
}

/**
 * The edges a lace edge can follow (`look.lace.at`): a garment's edges (edgesOf) but
 *   - a sole;
 *   - an open front, and the neckline that runs into it (the cloth's, or a collar's with its lapels): the cloth
 *     there is pulled open from the middle, and its texture is too coarse across the edge for lace's holes (a tenth
 *     of that band has texels over 5 mm, measured);
 *   - the neckline under a hood: it is the hood's rim, a fold in the hood's one sheet (up the inside, over the rim,
 *     down the outside) and not a free edge of cloth, so there is no edge to cut scallops into;
 *   - the waist where two parts are sewn together (a dress's or a robe's bodice and its skirt, an apron's bib and
 *     its panel). On a skirt or on trousers the waist is the cloth's own top edge, and takes lace as a hem does.
 * Headwear takes none: a hat's rim is a solid's edge, not a cloth's.
 */
export function laceEdgesOf(family, style, values = {}) {
  if (family === 'headwear' || family === 'tail' || family === 'eyewear') return [];
  const has = edgesOf(family, style, values);
  const seam = family === 'dress' || family === 'apron' || (family === 'outer' && style === 'robe');
  const noNeck = opensFront(family, values) || (!!values.hood && values.hood !== 'none');
  return has.filter((e) => e !== 'sole' && e !== 'front' && !(seam && e === 'waist') && !(noNeck && e === 'neck'));
}

/**
 * The edges an ornamental border can follow (`look.border.at`): the ones a lace edge can (laceEdgesOf), for the same
 * reasons, since its motif is laid out along the edge's line as lace's scallops are.
 */
export const borderEdgesOf = (family, style, values = {}) => laceEdgesOf(family, style, values);

// where two parts of a garment are sewn together at the waist: a dress's or a robe's bodice and its skirt, an apron's
// bib and its panel
const waistSewn = (family, style) => family === 'dress' || family === 'apron' || (family === 'outer' && style === 'robe');

/**
 * The edges a row of thread can follow (`look.stitch.edges`): a garment's edges (edgesOf) but the waist where two parts
 * are sewn together (a seam: seamsOf) and the neckline under a hood (a fold, with no edge). Hats, tails and glasses take
 * none.
 */
export function stitchEdgesOf(family, style, values = {}) {
  if (family === 'headwear' || family === 'tail' || family === 'eyewear') return [];
  const hooded = !!values.hood && values.hood !== 'none';
  return edgesOf(family, style, values).filter((e) => !(waistSewn(family, style) && e === 'waist') && !(hooded && e === 'neck'));
}

/**
 * Whether a garment has seams a row of thread can run beside (`look.stitch.seams`): the lines ./stitch.js seamLines finds
 * on a trunk with its sleeves, on legs and down the sides of a skirt without pleats, and a waist where two parts are
 * sewn together.
 */
export function hasSeams(family, style, values = {}) {
  if (family === 'skirt') return !(values.pleats > 0) && !['left', 'right', 'sides'].includes(values.slit);
  return waistSewn(family, style) || family === 'legs' || family === 'top' || family === 'outer' || (family === 'inner' && style !== 'brief');
}

/** The values a family and style use, or null when either is unknown. */
export function fieldsOf(family, styleName) {
  const f = FAMILIES[family];
  const s = f?.styles[styleName ?? f?.style];
  return s ? s.fields : null;
}
