// Named starting points: each preset is a family, a style and values, with a look. The 21 garments the first
// clothing generator had as kinds are presets here, under the same ids, so a reader asked in those names can be
// answered with recipes (./reading.js).
//
// Our own presets only: nothing here is made from someone else's picture.

const look = (base, pattern, trim, extra = {}) => ({ colors: { base, pattern, trim, ...(extra.lining ? { lining: extra.lining } : {}) }, trimWidth: extra.trimWidth ?? 0.012, pattern: { type: extra.pattern ?? 'none', scale: 1, image: null } });

/** The presets, by id. `values` holds only what differs from FIELDS' defaults. */
export const PRESETS = Object.freeze({
  tshirt: { label: 'T-shirt', family: 'top', style: 'regular', values: { length: 0.72, sleeve: 0.32, fit: 0.35 }, look: look('#e9e5dc', '#c8553d', '#e9e5dc', { trimWidth: 0.008 }) },
  longsleeve: { label: 'Long sleeve', family: 'top', style: 'regular', values: { length: 0.75, sleeve: 1, fit: 0.3 }, look: look('#3d5a80', '#e0fbfc', '#293241') },
  shirt: { label: 'Button-up shirt', family: 'top', style: 'regular', values: { length: 0.8, sleeve: 1, fit: 0.42, neckline: 'v', neckDepth: 0.22 }, look: { ...look('#dfe7f0', '#8aa6c8', '#c9d4e2'), closure: { type: 'buttons', color: '#c9d4e2' } } },
  tank: { label: 'Tank top', family: 'top', style: 'straps', values: { length: 0.7, fit: 0.2, neckline: 'scoop', neckDepth: 0.45 }, look: look('#f2f2f2', '#222222', '#f2f2f2', { trimWidth: 0.006 }) },
  crop: { label: 'Crop top', family: 'top', style: 'regular', values: { length: 0.12, sleeve: 0.3, fit: 0.15, neckline: 'scoop', neckDepth: 0.3 }, look: look('#ef8fa6', '#ffffff', '#d9667f') },
  hoodie: { label: 'Sweatshirt', family: 'top', style: 'loose', values: { length: 0.9, sleeve: 1, fit: 0.72, thickness: 0.7, neckDepth: 0.05 }, look: look('#2f8f83', '#f1e3c8', '#226b62', { trimWidth: 0.035 }) },
  cardigan: { label: 'Cardigan', family: 'top', style: 'cardigan', values: { length: 0.82, sleeve: 1, fit: 0.45, open: 0.2, neckline: 'v', neckDepth: 0.75, thickness: 0.55, cuff: 'band', cuffSize: 0.6, overTop: 'yes', tuck: 'out' }, look: { ...look('#b9a58c', '#cdbca6', '#a48f75', { pattern: 'knit', trimWidth: 0.018 }), closure: { type: 'buttons', color: '#5d4a38' } } },
  jacket: { label: 'Jacket', family: 'outer', style: 'jacket', values: { length: 0.85, sleeve: 1, fit: 0.8, thickness: 0.8, open: 0.6 }, look: look('#6b4f3a', '#c9a66b', '#3d2b1f', { trimWidth: 0.02 }) },
  robe: { label: 'Robe', family: 'outer', style: 'robe', values: { length: 0.9, sleeve: 0.95, bell: 0.3, fit: 0.4, open: 0.15, flare: 0.3, thickness: 0.5, swing: 0.5 }, look: look('#4a5a3c', '#6b7a55', '#d8c7a3', { lining: '#d8c7a3', trimWidth: 0.03 }) },
  // built like the dress, worn over a top: a closed body with long straight sleeves (no cuff band, which gathers
  // them) and a stand collar on the neck, its body shut down to the hips, and from there a long cone that opens in a V
  // at the front, its flare going to the sides and back. Trim on every edge but the waist, so that it reads as one piece
  longrobe: { label: 'Long robe', family: 'outer', style: 'robe', values: { length: 1, sleeve: 1, bell: 0, fit: 0.3, open: 0, drop: 0.7, vee: 0.8, flare: 0.1, backFlare: 1, thickness: 0.5, collar: 'stand', collarSize: 0.8, swing: 0.5 }, look: { ...look('#2e3550', '#c9a66b', '#d8c7a3', { lining: '#d8c7a3', trimWidth: 0.02 }), trimAt: ['neck', 'cuff', 'hem', 'front'] } },
  dress: { label: 'Dress', family: 'dress', style: 'basic', values: { length: 0.62, sleeve: 0.18, fit: 0.2, neckline: 'scoop', neckDepth: 0.35, flare: 0.45, pleatShape: 'knife' }, look: look('#b23a48', '#fcd5ce', '#7a1f2b', { trimWidth: 0.01 }) },
  apron: { label: 'Apron', family: 'apron', style: 'basic', values: { length: 0.22, ruffle: 0.7, thickness: 0.2 }, look: look('#f8f6f1', '#ffffff', '#f8f6f1', { trimWidth: 0.006 }) },
  pants: { label: 'Trousers', family: 'legs', style: 'trousers', values: { length: 1, fit: 0.35, rise: 0.55, flare: 0.05 }, look: look('#2c4a6e', '#9fb3c8', '#1e3550', { pattern: 'denim', trimWidth: 0.01 }) },
  shorts: { label: 'Shorts', family: 'legs', style: 'trousers', values: { length: 0.18, fit: 0.4, rise: 0.5, flare: 0 }, look: look('#c2b280', '#8a7a50', '#a39265') },
  leggings: { label: 'Leggings or tights', family: 'legs', style: 'leggings', values: { length: 0.97, fit: 0, rise: 0.75, thickness: 0.05 }, look: look('#1d1d24', '#444444', '#1d1d24', { trimWidth: 0 }) },
  skirt: { label: 'Skirt', family: 'skirt', style: 'basic', values: { length: 0.42, rise: 0.6, flare: 0.4, pleats: 0, pleatShape: 'knife', waistband: 0.5 }, look: look('#3a3f58', '#c9b37e', '#2a2e40', { pattern: 'plaid' }) },
  pleated: { label: 'Pleated skirt', family: 'skirt', style: 'basic', values: { length: 0.42, rise: 0.6, flare: 0.4, pleats: 12, pleatShape: 'knife', waistband: 0.5 }, look: look('#2f3448', '#4c5372', '#262a3a', { pattern: 'plaid' }) },
  socks: { label: 'Socks', family: 'socks', style: 'basic', values: { length: 0.3, thickness: 0.05 }, look: look('#f4f1ea', '#c8553d', '#c8553d') },
  shoes: { label: 'Shoes', family: 'footwear', style: 'shoe', values: { length: 0.3, thickness: 0.6 }, look: look('#f5f5f5', '#dddddd', '#d64545', { trimWidth: 0.008 }) },
  boots: { label: 'Boots', family: 'footwear', style: 'boot', values: { length: 0.6, fit: 0.3, thickness: 0.8 }, look: look('#3b2a20', '#5a4030', '#20160f', { trimWidth: 0.01 }) },
  gloves: { label: 'Gloves', family: 'gloves', style: 'basic', values: { length: 0.25, thickness: 0.2 }, look: look('#222831', '#444444', '#393e46', { trimWidth: 0.008 }) },
  beanie: { label: 'Beanie', family: 'headwear', style: 'beanie', values: { length: 0.5, fit: 0.2, thickness: 0.6 }, look: look('#e07a5f', '#f4f1de', '#c4644b', { pattern: 'knit', trimWidth: 0.03 }) },
  witchhat: { label: 'Witch hat', family: 'headwear', style: 'witchHat', values: { length: 0.25, fit: 0.85, thickness: 0.3 }, look: look('#2f4858', '#4a6572', '#e0b23a', { lining: '#8a5a44', trimWidth: 0.05 }) },
  headband: { label: 'Frilled headband', family: 'headwear', style: 'headband', values: { ruffle: 0.8, thickness: 0.3 }, look: look('#f8f6f1', '#ffffff', '#1c1b24', { trimWidth: 0.004 }) },
  choker: { label: 'Choker', family: 'neckwear', style: 'choker', values: { length: 0.3, rise: 0.4, fit: 0, thickness: 0.2 }, look: look('#1c1b24', '#444444', '#1c1b24', { trimWidth: 0 }) },
  wristbands: { label: 'Wristbands', family: 'wrap', style: 'arm', values: { length: 0.3, rise: 0.06, fit: 0.1, thickness: 0.4 }, look: look('#f4f1ea', '#c8553d', '#c8553d', { trimWidth: 0.006 }) },
  armcovers: { label: 'Arm covers', family: 'wrap', style: 'arm', values: { length: 1, rise: 0.78, fit: 0.15, thickness: 0.2 }, look: look('#1d1d24', '#444444', '#f4f1ea', { trimWidth: 0.008 }) },
  garter: { label: 'Garter', family: 'wrap', style: 'leg', values: { length: 0.12, rise: 0.87, fit: 0, thickness: 0.2, side: 'left' }, look: look('#1c1b24', '#444444', '#1c1b24', { trimWidth: 0 }) },
  belt: { label: 'Belt', family: 'wrap', style: 'waist', values: { length: 0.35, rise: 0.5, fit: 0.2, thickness: 0.7 }, look: look('#3b2a20', '#5a4030', '#20160f', { trimWidth: 0 }) },
  necktie: { label: 'Tie', family: 'neckwear', style: 'tie', values: { length: 0.62, flare: 0.5, thickness: 0.3 }, look: look('#7a1f2b', '#444444', '#7a1f2b', { trimWidth: 0 }) },
  bowtie: { label: 'Bow tie', family: 'neckwear', style: 'bow', values: { length: 0.25, flare: 0.45, thickness: 0.3 }, look: look('#1c1b24', '#444444', '#1c1b24', { trimWidth: 0 }) },
  ribbon: { label: 'Ribbon bow', family: 'neckwear', style: 'bow', values: { length: 0.62, flare: 0.6, thickness: 0.3, tails: 0.55 }, look: look('#c8553d', '#444444', '#c8553d', { trimWidth: 0 }) },
  glasses: { label: 'Round glasses', family: 'eyewear', style: 'round', values: { length: 0.5, flare: 0.85, thickness: 0.35, rise: 0.5, fit: 0.17 }, look: look('#2b2b33', '#444444', '#3a3f4a', { trimWidth: 0 }) },
  squareglasses: { label: 'Square glasses', family: 'eyewear', style: 'square', values: { length: 0.55, flare: 0.25, thickness: 0.5, rise: 0.5, fit: 0.17 }, look: look('#7a2e2e', '#444444', '#3a3f4a', { trimWidth: 0 }) },
  sunglasses: { label: 'Sunglasses', family: 'eyewear', style: 'square', values: { length: 0.7, flare: 0.35, thickness: 0.6, rise: 0.5, fit: 0.17, lens: 'solid' }, look: look('#1c1c22', '#444444', '#3a3f4a', { trimWidth: 0 }) },
  catears: { label: 'Cat ears', family: 'headwear', style: 'catEars', values: { length: 0.45, flare: 0.5, thickness: 0.4 }, look: look('#2b2b33', '#444444', '#f2b8c0', { trimWidth: 0.01 }) },
  rabbitears: { label: 'Rabbit ears', family: 'headwear', style: 'rabbitEars', values: { length: 0.5, flare: 0.4, thickness: 0.4 }, look: look('#f4f1ea', '#444444', '#f2b8c0', { trimWidth: 0.01 }) },
  cattail: { label: 'Cat tail', family: 'tail', style: 'cat', values: { length: 0.7, flare: 0.35, rise: 0.08, sway: 0.45, swing: 0.35 }, look: look('#2b2b33', '#444444', '#2b2b33', { trimWidth: 0 }) },
  foxtail: { label: 'Fox tail', family: 'tail', style: 'fox', values: { length: 0.6, flare: 0.5, rise: 0.6, swing: 0.35 }, look: look('#c8642d', '#444444', '#f8f6f1', { trimWidth: 0.01 }) },
  rabbittail: { label: 'Rabbit tail', family: 'tail', style: 'puff', values: { length: 0.4, flare: 0.4, rise: 0.5 }, look: look('#f4f1ea', '#444444', '#f4f1ea', { trimWidth: 0 }) },
  // underwear and swimwear: one construction, and the look says which. A swimsuit is the same recipe as a body
  // would be, in another look
  // (each in the thinnest cloth, thickness 0: 0.75 mm, the operator's, 2026-12-17)
  bra: { label: 'Bra or bikini top', family: 'inner', style: 'top', values: { length: 0, cover: 0.4, gore: 0.7, thickness: 0 }, look: look('#f2ece6', '#ffffff', '#e2d6ca', { trimWidth: 0.004 }) },
  sporttop: { label: 'Sports top', family: 'inner', style: 'top', values: { length: 0.12, cover: 0.9, gore: 0, strapWidth: 0.7, thickness: 0 }, look: look('#2b2b33', '#444444', '#2b2b33', { trimWidth: 0.008 }) },
  bandeau: { label: 'Bandeau', family: 'inner', style: 'bandeau', values: { length: 0, cover: 0.35, thickness: 0 }, look: look('#f2ece6', '#ffffff', '#e2d6ca', { trimWidth: 0.004 }) },
  briefs: { label: 'Briefs or bikini bottoms', family: 'inner', style: 'brief', values: { rise: 0.25, cut: 0.6, thickness: 0 }, look: look('#f2ece6', '#ffffff', '#e2d6ca', { trimWidth: 0.004 }) },
  boyshorts: { label: 'Boy shorts', family: 'inner', style: 'brief', values: { rise: 0.4, cut: 0, thickness: 0 }, look: look('#2b2b33', '#444444', '#2b2b33', { trimWidth: 0.006 }) },
  swimsuit: { label: 'Swimsuit', family: 'inner', style: 'suit', values: { cover: 0.75, gore: 0.1, cut: 0.7, strapWidth: 0.55, thickness: 0 }, look: look('#1f2f55', '#ffffff', '#1f2f55', { trimWidth: 0.004 }) },
});

export const PRESET_IDS = Object.freeze(Object.keys(PRESETS));

/** The colour names a reader answers in, each with the colour a recipe takes for it. */
export const COLOUR_NAMES = Object.freeze({
  black: '#1a1a1a', white: '#f5f5f5', grey: '#8a8a8a', red: '#c0392b', pink: '#f08fb0', orange: '#e67e22',
  yellow: '#f1c40f', green: '#3f8f4f', blue: '#3d7cc9', navy: '#1f2f55', purple: '#6c3fa0', brown: '#6b4a33',
  beige: '#d8c7a3',
});
