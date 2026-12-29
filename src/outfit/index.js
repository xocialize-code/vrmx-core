// Outfits from recipes (vrmx-studio Docs/plans/OUTFIT-PLAN.md §3.2): the recipe, its vocabulary and presets, the
// body levels its values are measured against, the reader adapter, and the builders.
export { FIELDS, FAMILIES, FAMILY_NAMES, ITEM_TYPE_OF, LAYER_OF, itemTypeOf, itemLayerOf, layerOf, layerOfRecipe, TUCKS, PLEAT_SHAPES, PATTERN_TYPES, PRINT_MODES, SHADINGS, EDGES, CLOSURES, COLLARS, CUFFS, HOODS, SIDES, LENSES, STRAPS, SLITS, BELT_WIDTH, LACE_WIDTH, STRIPES_MAX, CUFF_BUTTONS_MAX, BORDERS, BORDER_WIDTH, DETAILS_OF, detailsOf, closuresOf, sleeved, edgesOf, laceEdgesOf, borderEdgesOf, fieldsOf, opensFront, lapelsOf, STITCHES, STITCH_LENGTH, stitchEdgesOf, hasSeams, PLACED_MAX, PLACED_WIDTH, PLACED_PICTURE_MAX, PAINT_MAX } from './families.js';
export { PRESETS, PRESET_IDS, COLOUR_NAMES } from './presets.js';
export {
  RECIPE_VERSION, RECIPE_SCHEMA, EVIDENCE_FROM, EVIDENCE_HOW, LEGACY_KINDS,
  newRecipe, restyle, checkRecipe, fromLegacy, toLegacy,
} from './recipe.js';
export {
  outfitLandmarks, SPEC_LANDMARKS, lengthSpan, measuresTop, hemHeight, lengthForHeight, LENGTH_BINS, lengthBin, binHeight,
  sleeveEnd, sleeveForEnd, SLEEVE_BINS, sleeveBin, sleeveForBin,
} from './levels.js';
export { READING_QUESTION, READING_TRIGGERS, UNTRUSTED_BINS, STAND_INS, SECOND_TWENTIETHS, secondColour, clothColours, replyJson, fromReading } from './reading.js';
export { wornAs, slotOfRecipe, cannotWearTogether, wearClashes, wornInOrder, wearableSet } from './wearing.js';
export { PLACE_MOST, PAIR_FAMILIES, PAIR_STYLES, isPlacedPair, PLACE_LIMITS, cleanChange, changeMoves, placeList, addChange, frameOfPositions, changeFunction, applyPlace } from './place.js';
export { outfitBody, regionWeight, BODY_REGIONS, shapedOutfitBody } from './body.js';
export { makeGarment, buildValues, mayHaveBones, legsReach, legsMeet, footwearOverLegs, legTuckTaken, SPEC_LEGS, skirtWeights, detailFrame, ringSpan, BAND_NAMES, HANG_NAMES, HOOD_LIP, OUTFIT_BUILDER_VERSION } from './build.js';
export { OUTFIT_EXTENSION, OUTFIT_RECIPE_FILE, OUTFIT_PICTURES, OUTFIT_TOOL, BAKED_SHADE, lookColours, liningColours, liningOf, hasLining, bakesAny, pictureOf, garmentModel, garmentNameOf, recipeDocument, rebuildFromDocument, outfitItem, outfitItems, placedItem, remadeOver, recipeOfItem, picturesOfItem } from './item.js';
export { underOf, swingOf, layersOf, isOverTop, wornOver, tuckOf, buildOrder, buildOutfit, buildKey, buildKeys, madeKey, isTights, TIGHTS_MAX, isArmBand } from './layers.js';
export { SWING, planSwing, legColliders, calvesTo, roomAt, freedom, ringShares, swingSkin, swingValues, rigRest, tailRows, tailSkin, planTail } from './swing.js';
export { TAIL_CLEAR, tailLine } from './pins.js';
export { clearInner, clothThickness, layerGap } from './clear.js';
export { OUTFIT_BAKE_VERSION, BAKED_PATTERNS, DETAIL_TEXEL, needsBake, partLook, partLooks, closureOf, coveredWith, liningLook, bakePart, clothScale, encodePng } from './bake.js';
export { threadOf, seamLines, stitchPeriod } from './stitch.js';
export { spotOn, placedAt, frameOf, sheetOf, sheetMask, sheetNames, paintOf } from './placed.js';
export { PICTURE_MAX, PICTURE_SOURCE_MAX, PICTURE_BYTES_MAX, PICTURE_REPEAT, PICTURE_ID, makePicture, pictureId, readPicture, readPictures, picturesIn, pictureAt } from './picture.js';
