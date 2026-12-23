// npm run textures: turns Elliott's raw ground textures (art/raw/t1, and the rock tiles of art/raw/t3) into GPU-ready
// texture arrays in public/textures.
// Offline only: the game loads the results as they are.
//   terrain-colour.bc1   colour (sRGB), BC1, 14 layers (6 ground, cliff, scree, boulder, lava, crust, basalt, riverbed, wetrock), 1024 x 1024 with all mipmaps
//   terrain-normal.bc5   tangent-space normal x, y (z rebuilt in the shader), BC5
//   terrain-surface.bc5  roughness, height, BC5
//   terrain.json         layout, byte offsets, materials, tile sizes, average colours (for distance fading)
// Also writes docs/shots/step-02b/textures-sheet.png (the T1 rows) and docs/shots/step-05b/textures-rock.png (the T3
// rock rows; tools/plantTextures.mjs adds them to the step 5b sheet).
//
// `node tools/textures.mjs kit` (step 6b) makes the building kit's arrays the same way: kit-colour.bc1, kit-normal.bc5,
// kit-surface.bc5 and kit.json, from the T4 building textures (art/raw/t4) plus the T2 barks and the T3 boulder stone,
// and the sheet docs/shots/step-06b/textures-sheet.png.
//
// `node tools/textures.mjs unit` (step 7b) makes the Kin's arrays (unit-*.bc1/.bc5, unit.json) from art/raw/t5.
//
// `node tools/textures.mjs desert` (step 79, Sunscar) makes the desert ground's extra layers (desert-*.bc1/.bc5,
// desert.json) from art/raw/t10. The game appends them to the ground arrays only on a planet with Sunscar in it.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { blur, compress, flattenTone, makeImage, makeSeamless, mipChain, normalMap, normalise, toLinear, toSrgb } from './texlib.mjs';

const SIZE = 1024;
const RAW = 'art/raw/t1';
const OUT = 'public/textures';
const SET = ['kit', 'unit', 'desert', 'jungle', 'savanna', 'tundra', 'mire', 'ash', 'ember', 'stone', 'salt'].includes(process.argv[2]) ? process.argv[2] : 'ground';
const PREFIX = SET === 'ground' ? 'terrain' : SET;
const SHEET = SET === 'desert' || SET === 'jungle' || SET === 'savanna' || SET === 'tundra' || SET === 'mire' || SET === 'ash' || SET === 'ember' || SET === 'stone' || SET === 'salt' ? 'docs/art' : SET === 'kit' ? 'docs/shots/step-06b' : SET === 'unit' ? 'docs/shots/step-07b2' : process.env.SHEET_DIR || 'docs/shots/step-02b';
const SHEET_T3 = 'docs/shots/step-05b';

/**
 * Materials in layer order. tile: metres per texture repeat in the world. relief: metres of height that the
 * height map's 0..1 spans (sets normal-map strength). rough(h, lum): roughness from height and brightness.
 * grade (optional): saturation and brightness factors, applied in linear light.
 */
const MATERIALS = [
  { name: 'grass', tile: 3.5, relief: 0.025, rough: (h, l) => 0.88 + 0.08 * (1 - l) },
  { name: 'earth', tile: 3.5, relief: 0.035, rough: (h) => 0.9 + 0.06 * h },
  { name: 'rock', tile: 7, relief: 0.14, rough: (h) => 0.72 + 0.16 * (1 - h) },
  { name: 'sand', tile: 3.5, relief: 0.018, rough: (h) => 0.86 + 0.06 * h },
  // Wet sand: water sits in the low parts (shiny), pebble tops are drier.
  { name: 'wetsand', tile: 3, relief: 0.03, rough: (h) => 0.22 + 0.5 * h * h },
  // The forest-floor photo is warmer and brighter than the rest: graded down toward the style bible's earth tones.
  { name: 'forestfloor', tile: 4, relief: 0.035, rough: (h) => 0.88 + 0.08 * h, grade: { sat: 0.72, gain: 0.8 } },
  // Step 5b (art/raw/t3): rock walls with horizontal strata (drawn with the strata level), scree, and boulder stone.
  // The t3 height maps sit a few pixels lower than their colour images: aligned by cross-correlation (align).
  // Cliffs are lifted a little toward the reference art's lighter grey-brown.
  { name: 'cliff', raw: 'art/raw/t3/t3_cliff', tile: 9, relief: 0.6, rough: (h) => 0.74 + 0.16 * (1 - h), grade: { sat: 0.85, gain: 1.18 }, align: true },
  // heightAware 0 and a slight height blur: scree's sharp stones made the height-led seam blend flip between edge
  // columns, and the hard height edges compressed badly at block borders (a visible seam).
  { name: 'scree', raw: 'art/raw/t3/t3_scree', tile: 4.5, relief: 0.22, rough: (h) => 0.78 + 0.14 * (1 - h), align: true, heightAware: 0, heightBlur: 0.8 },
  { name: 'boulder', raw: 'art/raw/t3/t3_boulder', tile: 2.5, relief: 0.05, rough: (h) => 0.7 + 0.2 * (1 - h), align: true },
  // Step 12a (art/raw/t7): volcanic ground. All three colour tiles have mild seams (made seamless like the rest).
  // t7_lava_height is inverted against its colour (crust plates high, glowing channels low, which is right): it is
  // aligned by cross-correlating the colour with the inverted height. t7_basalt_height matches t7_basalt.
  // t7_crust_height_unmatched is a different patch: the crust's height comes from its colour (dark rock high,
  // glowing cracks low), as for the T1 grass.
  { name: 'lava', raw: 'art/raw/t7/t7_lava', tile: 6, relief: 0.12, rough: (h) => 0.55 + 0.35 * h, align: true, alignInverted: true },
  { name: 'crust', raw: 'art/raw/t7/t7_crust', tile: 5, relief: 0.1, rough: (h) => 0.6 + 0.3 * h, lumHeight: true, lumInverted: true },
  { name: 'basalt', raw: 'art/raw/t7/t7_basalt', tile: 4.5, relief: 0.12, rough: (h) => 0.72 + 0.2 * (1 - h), align: true },
  // Step 67 (art/raw/t9): river beds and fords (rounded river pebbles in gravel) and the wet, mossy rock of steep river
  // banks. t9_riverbed_height is a different pebble layout from its colour (best match 0.19): the height comes from
  // the colour's brightness. The wet rock is the second version (t9_wetrock_b), whose height map is its own
  // (t9_wetrock's is swapped with the bone tile's).
  { name: 'riverbed', raw: 'art/raw/t9/t9_riverbed', tile: 2.6, relief: 0.05, rough: (h) => 0.45 + 0.4 * h, lumHeight: true },
  { name: 'wetrock', raw: 'art/raw/t9/t9_wetrock_b', tile: 4, relief: 0.2, rough: (h) => 0.38 + 0.4 * (1 - h), align: true, grade: { sat: 0.85, gain: 0.95 } },
];

/**
 * Step 6b: the building kit (art/raw/t4, 1254 px; their height maps sit 2-4 px lower, aligned like T3).
 * grain: which way the texture's long features run. 'v' = top to bottom (thatch straws run down the roof slope,
 * wood grain runs along a post), 'u' = left to right (wattle rods run round the wall, rope strands wrap round a pole).
 * tile: metres per repeat along u (along v for the strips the kit maps by length). Rope: about 19 strands per tile.
 */
const KIT_MATERIALS = [
  { name: 'thatch', raw: 'art/raw/t4/t4_thatch', tile: 0.9, relief: 0.06, grain: 'v', rough: (h) => 0.82 + 0.14 * (1 - h), align: true, seam: { sharp: [true, false], across: [0, 5] } },
  { name: 'hide', raw: 'art/raw/t4/t4_hide', tile: 1.2, relief: 0.006, grain: 'none', rough: (h) => 0.62 + 0.2 * (1 - h), align: true },
  { name: 'wattle', raw: 'art/raw/t4/t4_wattle', tile: 1.0, relief: 0.05, grain: 'u', rough: (h) => 0.78 + 0.16 * (1 - h), align: true, seam: { sharp: [false, true], across: [14, 0] } },
  { name: 'daub', raw: 'art/raw/t4/t4_daub', tile: 1.4, relief: 0.012, grain: 'none', rough: (h) => 0.86 + 0.1 * h, align: true },
  { name: 'wood', raw: 'art/raw/t4/t4_wood', tile: 0.9, relief: 0.012, grain: 'v', rough: (h) => 0.7 + 0.2 * (1 - h), align: true },
  { name: 'rope', raw: 'art/raw/t4/t4_rope', tile: 0.3, relief: 0.008, grain: 'u', rough: (h) => 0.8 + 0.15 * (1 - h), align: true, seam: { sharp: [false, true], across: [18, 0] } },
  { name: 'carved', raw: 'art/raw/t4/t4_carved', tile: 0.6, relief: 0.02, grain: 'none', rough: (h) => 0.66 + 0.24 * (1 - h), align: true },
  { name: 'turf', raw: 'art/raw/t4/t4_turf', tile: 2.0, relief: 0.02, grain: 'none', rough: (h) => 0.88 + 0.08 * (1 - h), align: true },
  { name: 'pinebark', raw: 'art/raw/t2/t2_pinebark', tile: 0.9, relief: 0.03, grain: 'v', rough: (h) => 0.8 + 0.15 * (1 - h), align: true },
  { name: 'birchbark', raw: 'art/raw/t2/t2_birchbark', tile: 0.7, relief: 0.01, grain: 'u', rough: (h) => 0.7 + 0.2 * (1 - h), align: true },
  { name: 'boulder', raw: 'art/raw/t3/t3_boulder', tile: 1.2, relief: 0.05, grain: 'none', rough: (h) => 0.7 + 0.2 * (1 - h), align: true },
  // Step 16a (art/raw/t8): the Dock, the canoes and the balloons. Wicker rods and the canoe's adze marks run left to
  // right; the pier's planks top to bottom; the balloon's stitched hide patchwork has no grain.
  { name: 'basket', raw: 'art/raw/t8/t8_basket', tile: 0.8, relief: 0.03, grain: 'u', rough: (h) => 0.74 + 0.18 * (1 - h), align: true, seam: { sharp: [false, true], across: [14, 0] } },
  { name: 'canoe', raw: 'art/raw/t8/t8_canoe_hull', tile: 1.6, relief: 0.012, grain: 'u', rough: (h) => 0.55 + 0.25 * (1 - h), align: true },
  { name: 'envelope', raw: 'art/raw/t8/t8_envelope_hide', tile: 2.4, relief: 0.01, grain: 'none', rough: (h) => 0.6 + 0.2 * (1 - h), align: true },
  { name: 'planks', raw: 'art/raw/t8/t8_pier_planks', tile: 1.4, relief: 0.03, grain: 'v', rough: (h) => 0.72 + 0.2 * (1 - h), align: true },
];
/**
 * Step 7b: the Kin (art/raw/t5, 1254 px; heights aligned like T3/T4). Skin, fur and cloth had top-to-bottom seams in
 * the source: makeSeamless blends both edges. The skin photo is orange (mean about 214, 147, 104): it is made grey
 * (detail = brightness / its average, sat 0) and the game multiplies it onto 5 skin tones set in code. Fur is for
 * later units (stored now so the array does not change shape). Rope is the T4 cord, for belts and bindings.
 */
const UNIT_MATERIALS = [
  { name: 'skin', raw: 'art/raw/t5/t5_skin', tile: 0.25, relief: 0.0012, grain: 'none', rough: (h) => 0.5 + 0.12 * (1 - h), align: true, grade: { sat: 0, gain: 1 }, seam: { sharp: true, across: [12, 12] } },
  { name: 'suede', raw: 'art/raw/t5/t5_suede', tile: 0.7, relief: 0.004, grain: 'none', rough: (h) => 0.78 + 0.14 * (1 - h), align: true },
  { name: 'cloth', raw: 'art/raw/t5/t5_cloth', tile: 0.18, relief: 0.0015, grain: 'none', rough: (h) => 0.86 + 0.1 * (1 - h), align: true, grade: { sat: 0.25, gain: 1 }, seam: { sharp: true, across: [10, 10] } },
  { name: 'fur', raw: 'art/raw/t5/t5_fur', tile: 0.4, relief: 0.012, grain: 'v', rough: (h) => 0.82 + 0.12 * (1 - h), align: true },
  { name: 'rope', raw: 'art/raw/t4/t4_rope', tile: 0.12, relief: 0.004, grain: 'u', rough: (h) => 0.8 + 0.15 * (1 - h), align: true, seam: { sharp: [false, true], across: [18, 0] } },
  // Step 7b2 (art/raw/t6). Smoked hide: already seamless, its height lines up exactly (the shift search confirms 0, 0):
  // only the tone is evened out. Wraps: bands of wrapped hide and cloth, made seamless like the rope (sharp along the
  // bands); its height map sits about 2 px off and is shifted onto the colour. Trims: four strips stacked (stitched hem,
  // lacing, fringe, frayed edge), tiled left to right only; no height map, so the height comes from the brightness.
  { name: 'smoked-hide', raw: 'art/raw/t6/t6_smoked_hide', tile: 0.6, relief: 0.004, grain: 'none', rough: (h) => 0.8 + 0.14 * (1 - h), align: true, seamless: false },
  { name: 'wraps', raw: 'art/raw/t6/t6_wraps', tile: 0.3, relief: 0.004, grain: 'u', rough: (h) => 0.82 + 0.12 * (1 - h), align: true, seam: { sharp: [false, true], across: [18, 0] } },
  { name: 'trims', raw: 'art/raw/t6/t6_hide_trims', tile: 0.24, relief: 0.003, grain: 'u', rough: (h) => 0.8 + 0.14 * (1 - h), lumHeight: true, seam: { axes: [0] } },
];
/**
 * Step 79 (art/raw/t10, Sunscar): the desert ground, layers 14-18 after the ground's 14. Each has its own height map
 * (aligned like T3). Dune sand: wind ripples; gravel: the desert pavement of flats and dry beds; claypan: cracked
 * clay of low flats; salt: crusted white flats in the lowest pans; sandstone: the red rock of slopes, cliffs and mesas
 * (drawn with level strata like the cliff).
 */
const DESERT_MATERIALS = [
  // Graded toward the style bible's earthy palette: the dune sand photo is a saturated orange, the claypan near white.
  { name: 'dunesand', raw: 'art/raw/t10/t10_dunesand', tile: 4, relief: 0.03, rough: (h) => 0.84 + 0.08 * h, align: true, grade: { sat: 0.78, gain: 0.8 } },
  { name: 'gravel', raw: 'art/raw/t10/t10_gravel', tile: 3, relief: 0.04, rough: (h) => 0.8 + 0.12 * (1 - h), align: true },
  { name: 'claypan', raw: 'art/raw/t10/t10_claypan', tile: 4.5, relief: 0.03, rough: (h) => 0.82 + 0.1 * h, align: true, grade: { sat: 1.15, gain: 0.62 } },
  { name: 'salt', raw: 'art/raw/t10/t10_salt', tile: 4, relief: 0.02, rough: (h) => 0.62 + 0.25 * h, align: true, grade: { sat: 1, gain: 0.85 } },
  { name: 'sandstone', raw: 'art/raw/t10/t10_sandstone', tile: 8, relief: 0.3, rough: (h) => 0.74 + 0.16 * (1 - h), align: true },
];
/**
 * Step 82 (art/raw/t11, Greenwild): the jungle ground, appended after the desert's layers when both are on a planet
 * (after the ground's 14 otherwise). Leaf litter: the forest floor under the canopy; moss loam: open damp ground;
 * red mud: trails, banks and bare slopes (the photo is a vivid brick red, graded down); swamp mud: black wet mud of
 * swamps and low banks; mossy rock: the jungle's rock, cliffs and stone towers (level strata like the cliff).
 */
const JUNGLE_MATERIALS = [
  { name: 'leaflitter', raw: 'art/raw/t11/t11_leaflitter', tile: 3.5, relief: 0.04, rough: (h) => 0.84 + 0.1 * (1 - h), align: true, grade: { sat: 0.9, gain: 0.85 } },
  { name: 'mossloam', raw: 'art/raw/t11/t11_mossloam', tile: 4, relief: 0.03, rough: (h) => 0.86 + 0.08 * (1 - h), align: true, grade: { sat: 0.9, gain: 0.85 } },
  { name: 'redmud', raw: 'art/raw/t11/t11_redmud', tile: 3.5, relief: 0.03, rough: (h) => 0.6 + 0.25 * h, align: true, grade: { sat: 0.42, gain: 0.62 } },
  { name: 'swampmud', raw: 'art/raw/t11/t11_swampmud', tile: 3.5, relief: 0.03, rough: (h) => 0.45 + 0.3 * h, align: true },
  { name: 'mossrock', raw: 'art/raw/t11/t11_mossrock', tile: 8, relief: 0.3, rough: (h) => 0.76 + 0.16 * (1 - h), align: true },
];
/**
 * Step 84 (art/raw/t12, Goldgrass): the savanna ground, appended after the desert's and jungle's layers when they are on
 * the planet. Dry grass: the open grassland; red earth: bare slopes, tracks and village floors; cracked mud: the
 * waterholes' dried rims and low shores; granite: rock, cliffs and the granite outcrops; burnt grass: old fire scars in
 * patches across the grass.
 */
const SAVANNA_MATERIALS = [
  { name: 'drygrass', raw: 'art/raw/t12/t12_drygrass', tile: 3.5, relief: 0.035, rough: (h) => 0.86 + 0.08 * (1 - h), align: true, grade: { sat: 1.6, gain: 0.5 } },
  { name: 'redearth', raw: 'art/raw/t12/t12_redearth', tile: 3.5, relief: 0.03, rough: (h) => 0.84 + 0.1 * h, align: true, grade: { sat: 0.85, gain: 0.58 } },
  { name: 'crackedmud', raw: 'art/raw/t12/t12_crackedmud', tile: 4, relief: 0.04, rough: (h) => 0.8 + 0.12 * h, align: true, grade: { sat: 1, gain: 0.85 } },
  { name: 'granite', raw: 'art/raw/t12/t12_granite', tile: 7, relief: 0.25, rough: (h) => 0.74 + 0.16 * (1 - h), align: true, grade: { sat: 0.8, gain: 0.9 } },
  { name: 'burntgrass', raw: 'art/raw/t12/t12_burntgrass', tile: 3.5, relief: 0.03, rough: (h) => 0.9 + 0.06 * (1 - h), align: true },
];
/**
 * Step 86 (art/raw/t13, Frostmoor): the tundra ground, appended after the other terrains' layers when it is on the
 * planet. Snow: the drifts on high and sheltered ground; ice crust: wind-scoured slopes and village floors; lake ice: the
 * frozen lakes and the frozen shallows; moss: the open moor of rust, olive and grey; frost rock: rock, cliffs and ridges.
 */
const TUNDRA_MATERIALS = [
  { name: 'snow', raw: 'art/raw/t13/t13_snow', tile: 4, relief: 0.03, rough: (h) => 0.7 + 0.15 * h, align: true, grade: { sat: 0.8, gain: 0.82 } },
  { name: 'icecrust', raw: 'art/raw/t13/t13_icecrust', tile: 4, relief: 0.03, rough: (h) => 0.45 + 0.3 * h, align: true, grade: { sat: 0.9, gain: 0.8 } },
  { name: 'lakeice', raw: 'art/raw/t13/t13_lakeice', tile: 6, relief: 0.01, rough: (h) => 0.18 + 0.2 * h, align: true, grade: { sat: 0.9, gain: 0.9 } },
  { name: 'moss', raw: 'art/raw/t13/t13_moss', tile: 3, relief: 0.035, rough: (h) => 0.88 + 0.08 * (1 - h), align: true, grade: { sat: 1.25, gain: 0.75 } },
  { name: 'frostrock', raw: 'art/raw/t13/t13_frostrock', tile: 6, relief: 0.2, rough: (h) => 0.72 + 0.16 * (1 - h), align: true, grade: { sat: 0.9, gain: 0.95 } },
];
/**
 * Step 90 (art/raw/t14, Mirefen): the swamp ground, appended after the other terrains' layers when it is on the planet.
 * Peat: the bog's open ground; mud: the fen's mud islands and shores; duckweed: the shallow pools' floor seen through
 * the water (and the water's own surface uses it too); bog moss: the hummocks and drier fen; root mud: under the trees
 * and the woods' floor.
 */
const MIRE_MATERIALS = [
  { name: 'peat', raw: 'art/raw/t14/t14_peat', tile: 3.5, relief: 0.04, rough: (h) => 0.55 + 0.35 * h, align: true, grade: { sat: 1.0, gain: 0.95 } },
  { name: 'mud', raw: 'art/raw/t14/t14_mud', tile: 4, relief: 0.05, rough: (h) => 0.25 + 0.45 * h, align: true, grade: { sat: 0.95, gain: 0.85 } },
  { name: 'duckweed', raw: 'art/raw/t14/t14_duckweed', tile: 3, relief: 0.015, rough: (h) => 0.5 + 0.3 * h, align: true, grade: { sat: 0.85, gain: 0.72 } },
  { name: 'bogmoss', raw: 'art/raw/t14/t14_bogmoss', tile: 3, relief: 0.035, rough: (h) => 0.7 + 0.2 * (1 - h), align: true, grade: { sat: 0.78, gain: 0.55 } },
  { name: 'rootmud', raw: 'art/raw/t14/t14_rootmud', tile: 3.5, relief: 0.05, rough: (h) => 0.6 + 0.3 * (1 - h), align: true },
];
// Step 92: the Ashlands (T15): black basalt, grey ash, cinders, cracked lava crust (its glow is added in the shader), sulphur.
const ASH_MATERIALS = [
  { name: 'basalt', raw: 'art/raw/t15/t15_basalt', tile: 4, relief: 0.06, rough: (h) => 0.7 + 0.25 * (1 - h), align: true, grade: { sat: 0.8, gain: 0.58 } },
  { name: 'ash', raw: 'art/raw/t15/t15_ash', tile: 3.5, relief: 0.02, rough: (h) => 0.85 + 0.1 * (1 - h), align: true, grade: { sat: 0.75, gain: 0.42 } },
  { name: 'cinder', raw: 'art/raw/t15/t15_cinder', tile: 2.5, relief: 0.05, rough: (h) => 0.8 + 0.15 * (1 - h), align: true, grade: { sat: 0.5, gain: 0.66 } },
  { name: 'lavacrust', raw: 'art/raw/t15/t15_lavacrust', tile: 3.5, relief: 0.06, rough: (h) => 0.6 + 0.3 * h, align: true, grade: { sat: 1.0, gain: 0.8 } },
  { name: 'sulphur', raw: 'art/raw/t15/t15_sulphur', tile: 3, relief: 0.03, rough: (h) => 0.75 + 0.2 * (1 - h), align: true, grade: { sat: 0.75, gain: 0.5 } },
];
// Step 94: Emberleaf (T16): the red leaf carpet, gold leaves over dark earth, autumn grass, trodden leaf mud, mossy rock.
const EMBER_MATERIALS = [
  { name: 'redleaves', raw: 'art/raw/t16/t16_redleaves', tile: 1.7, relief: 0.03, rough: (h) => 0.72 + 0.2 * (1 - h), align: true, grade: { sat: 0.85, gain: 0.44, warm: 1.1, tint: [1, 0.95, 0.75] } },
  { name: 'goldleaves', raw: 'art/raw/t16/t16_goldleaves', tile: 1.6, relief: 0.025, rough: (h) => 0.74 + 0.2 * (1 - h), align: true, grade: { sat: 1.1, gain: 0.62, tint: [1, 1, 0.8] } },
  { name: 'autumngrass', raw: 'art/raw/t16/t16_autumngrass', tile: 4, relief: 0.03, rough: (h) => 0.82 + 0.12 * (1 - h), align: true, heightAware: 0, seam: { sharp: true }, grade: { sat: 1.0, gain: 0.58, tint: [1.12, 0.97, 0.7] } },
  { name: 'leafmud', raw: 'art/raw/t16/t16_leafmud', tile: 3, relief: 0.035, rough: (h) => 0.7 + 0.22 * (1 - h), align: true, grade: { sat: 0.95, gain: 0.7, warm: 1 } },
  { name: 'mossrock', raw: 'art/raw/t16/t16_mossrock', tile: 3.5, relief: 0.06, rough: (h) => 0.75 + 0.2 * (1 - h), align: true, grade: { sat: 0.8, gain: 0.75 } },
];
// Step 96: Stonecrown (T17): grey granite, scree, heather mat, mountain grass, the trodden gravel path.
const STONE_MATERIALS = [
  { name: 'greygranite', raw: 'art/raw/t17/t17_greygranite', tile: 4, relief: 0.07, rough: (h) => 0.72 + 0.2 * (1 - h), align: true, grade: { sat: 0.85, gain: 0.5 } },
  { name: 'scree', raw: 'art/raw/t17/t17_scree', tile: 2.6, relief: 0.1, rough: (h) => 0.78 + 0.18 * (1 - h), align: true, grade: { sat: 0.8, gain: 0.68 } },
  { name: 'heath', raw: 'art/raw/t17/t17_heath', tile: 2.6, relief: 0.05, rough: (h) => 0.84 + 0.12 * (1 - h), align: true, heightAware: 0, seam: { sharp: true }, grade: { sat: 0.75, gain: 0.9 } },
  { name: 'alpinegrass', raw: 'art/raw/t17/t17_alpinegrass', tile: 3, relief: 0.03, rough: (h) => 0.82 + 0.12 * (1 - h), align: true, heightAware: 0, seam: { sharp: true }, grade: { sat: 0.72, gain: 0.72 } },
  { name: 'gravelpath', raw: 'art/raw/t17/t17_gravelpath', tile: 3, relief: 0.03, rough: (h) => 0.8 + 0.16 * (1 - h), align: true, grade: { sat: 0.95, gain: 0.55 } },
];
// Step 98: Saltshore (T18): pale rippled sand, firm damp sand, the shell and seaweed tideline, pitted cream shore rock,
// planted sand behind the dunes.
const SALT_MATERIALS = [
  { name: 'palesand', raw: 'art/raw/t18/t18_palesand', tile: 3.2, relief: 0.032, rough: (h) => 0.86 + 0.08 * h, align: true, heightAware: 0, heightBlur: 1, grade: { sat: 1.12, gain: 0.6 } },
  { name: 'firmsand', raw: 'art/raw/t18/t18_firmsand', tile: 3, relief: 0.02, rough: (h) => 0.34 + 0.4 * h, align: true, heightAware: 0, grade: { sat: 1.05, gain: 0.8 } },
  { name: 'shelltide', raw: 'art/raw/t18/t18_shelltide', tile: 2.2, relief: 0.04, rough: (h) => 0.7 + 0.2 * (1 - h), align: true, heightAware: 0, heightBlur: 0.8, grade: { sat: 1.0, gain: 0.8 } },
  { name: 'shorerock', raw: 'art/raw/t18/t18_shorerock', tile: 4, relief: 0.14, rough: (h) => 0.72 + 0.2 * (1 - h), align: true, heightAware: 0, heightBlur: 0.8, grade: { sat: 1.0, gain: 0.66 } },
  { name: 'dunemat', raw: 'art/raw/t18/t18_dunemat', tile: 3, relief: 0.05, rough: (h) => 0.84 + 0.1 * (1 - h), align: true, heightAware: 0, heightBlur: 0.8, seam: { sharp: true }, grade: { sat: 0.95, gain: 0.78 } },
];
const LIST = SET === 'salt' ? SALT_MATERIALS : SET === 'stone' ? STONE_MATERIALS : SET === 'ember' ? EMBER_MATERIALS : SET === 'ash' ? ASH_MATERIALS : SET === 'mire' ? MIRE_MATERIALS : SET === 'tundra' ? TUNDRA_MATERIALS : SET === 'savanna' ? SAVANNA_MATERIALS : SET === 'jungle' ? JUNGLE_MATERIALS : SET === 'desert' ? DESERT_MATERIALS : SET === 'kit' ? KIT_MATERIALS : SET === 'unit' ? UNIT_MATERIALS : MATERIALS;

/** Luminance of an RGB image (0..1 floats) with its slow variation removed (for matching edges). */
function highPass(img) {
  const lum = makeImage(img.w, img.h, 1);
  for (let i = 0; i < img.w * img.h; i++) lum.d[i] = 0.2126 * img.d[i * 3] + 0.7152 * img.d[i * 3 + 1] + 0.0722 * img.d[i * 3 + 2];
  const lo = blur(lum, 6, false);
  for (let i = 0; i < lum.d.length; i++) lum.d[i] -= lo.d[i];
  return lum;
}

/**
 * Finds the shift (dx, dy) in pixels that lines the height map up with the colour image: the one where the
 * normalised cross-correlation of their high-passed brightness is largest (searched over +-14 px, sampled on
 * every 3rd pixel of the middle of the image).
 */
function findShift(colour, height) {
  const a = highPass(colour), b = highPass(height);
  const W = a.w, H = a.h, M = 40, S = 14;
  let best = -Infinity, bx = 0, by = 0;
  for (let dy = -S; dy <= S; dy++)
    for (let dx = -S; dx <= S; dx++) {
      let sab = 0, saa = 0, sbb = 0;
      for (let y = M; y < H - M; y += 3)
        for (let x = M; x < W - M; x += 3) {
          const va = a.d[y * W + x], vb = b.d[(y + dy) * W + x + dx];
          sab += va * vb; saa += va * va; sbb += vb * vb;
        }
      const ncc = sab / Math.sqrt(saa * sbb);
      if (ncc > best) { best = ncc; bx = dx; by = dy; }
    }
  return { dx: bx, dy: by, ncc: best };
}

/** Loads a PNG at its own size as 0..1 RGB floats. */
async function loadFull(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = makeImage(info.width, info.height, 3);
  for (let i = 0; i < img.d.length; i++) img.d[i] = data[i] / 255;
  return img;
}

/** Square-crops (centre) and resizes a float RGB image to SIZE. */
async function toSize(img) {
  const buf = Buffer.alloc(img.w * img.h * 3);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.round(Math.min(1, Math.max(0, img.d[i])) * 255);
  const side = Math.min(img.w, img.h);
  const { data } = await sharp(buf, { raw: { width: img.w, height: img.h, channels: 3 } })
    .extract({ left: Math.floor((img.w - side) / 2), top: Math.floor((img.h - side) / 2), width: side, height: side })
    .resize(SIZE, SIZE, { kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = makeImage(SIZE, SIZE, 3);
  for (let i = 0; i < out.d.length; i++) out.d[i] = data[i] / 255;
  return out;
}

/** Colour and height of a t3 tile, the height shifted onto the colour (edges cropped by the shift). */
async function loadAligned(m) {
  const colour = await loadFull(`${m.raw}.png`);
  const height = await loadFull(`${m.raw}_height.png`);
  // Step 12a: a height map inverted against its colour is lined up with the inverted map (the map itself is kept).
  const sh = findShift(colour, m.alignInverted ? { w: height.w, h: height.h, c: 3, d: height.d.map((v) => 1 - v) } : height);
  const S = 16;
  const w = colour.w - 2 * S, h = colour.h - 2 * S;
  const c2 = makeImage(w, h, 3), h2 = makeImage(w, h, 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 3; k++) {
        c2.d[(y * w + x) * 3 + k] = colour.d[((y + S) * colour.w + x + S) * 3 + k];
        h2.d[(y * w + x) * 3 + k] = height.d[((y + S + sh.dy) * height.w + x + S + sh.dx) * 3 + k];
      }
  console.log(`${m.name}: height map shifted by (${sh.dx}, ${sh.dy}) px onto the colour (correlation ${sh.ncc.toFixed(3)})`);
  manifestShifts[m.name] = { dx: sh.dx, dy: sh.dy, ncc: +sh.ncc.toFixed(3) };
  return { colour: await toSize(c2), height: await toSize(h2) };
}
const manifestShifts = {};

async function loadRgb(file) {
  const meta = await sharp(file).metadata();
  const side = Math.min(meta.width, meta.height); // t1_grass.png is 1265 x 1244: centre-crop to a square
  const { data } = await sharp(file)
    .extract({ left: Math.floor((meta.width - side) / 2), top: Math.floor((meta.height - side) / 2), width: side, height: side })
    .resize(SIZE, SIZE, { kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const img = makeImage(SIZE, SIZE, 3);
  for (let i = 0; i < img.d.length; i++) img.d[i] = data[i] / 255;
  return img;
}

function toPng(img, chs, map = (v) => v) {
  const buf = Buffer.alloc(img.w * img.h * 3);
  for (let i = 0; i < img.w * img.h; i++)
    for (let k = 0; k < 3; k++) buf[i * 3 + k] = Math.min(255, Math.max(0, Math.round(map(img.d[i * img.c + chs[k]]) * 255)));
  return sharp(buf, { raw: { width: img.w, height: img.h, channels: 3 } });
}

const colourMips = [];
const normalMips = [];
const surfaceMips = [];
const manifest = { size: SIZE, layers: LIST.length, materials: [] };
const sheetTiles = [];

for (const [li, m] of LIST.entries()) {
  const t0 = Date.now();
  const aligned = m.align ? await loadAligned(m) : null;
  const colour = aligned ? aligned.colour : await loadRgb(m.raw ? `${m.raw}.png` : `${RAW}/t1_${m.name}.png`);
  if (m.grade) {
    for (let i = 0; i < SIZE * SIZE; i++) {
      const c = [0, 1, 2].map((k) => toLinear(colour.d[i * 3 + k]));
      const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      for (let k = 0; k < 3; k++) colour.d[i * 3 + k] = toSrgb(Math.max(0, (l + (c[k] - l) * m.grade.sat) * m.grade.gain * (m.grade.tint?.[k] ?? 1)));
      // Step 94: crimson leaves turned towards scarlet (the blue in a red pixel mostly taken out, a little green put in).
      if (m.grade.warm) {
        const o = i * 3, red = Math.max(0, colour.d[o] - Math.max(colour.d[o + 1], colour.d[o + 2]));
        colour.d[o + 2] = Math.max(0, colour.d[o + 2] - red * 0.35 * m.grade.warm);
        colour.d[o + 1] = Math.min(1, colour.d[o + 1] + red * 0.12 * m.grade.warm);
      }
    }
  }
  // Working image: r, g, b, height.
  const work = makeImage(SIZE, SIZE, 4);
  let height;
  if (m.name === 'grass' || m.lumHeight) {
    // t1_grass_height.png is a different patch of grass (and the trims have none): derive height from the colour
    // image's brightness instead.
    const lum = makeImage(SIZE, SIZE, 1);
    for (let i = 0; i < SIZE * SIZE; i++) lum.d[i] = 0.2126 * colour.d[i * 3] + 0.7152 * colour.d[i * 3 + 1] + 0.0722 * colour.d[i * 3 + 2];
    if (m.lumInverted) for (let i = 0; i < SIZE * SIZE; i++) lum.d[i] = 1 - lum.d[i];
    height = blur(lum, 1.2, false);
  } else {
    const hRgb = aligned ? aligned.height : await loadRgb(`${RAW}/t1_${m.name}_height.png`);
    height = makeImage(SIZE, SIZE, 1);
    for (let i = 0; i < SIZE * SIZE; i++) height.d[i] = hRgb.d[i * 3];
  }
  if (m.heightBlur) height = blur(height, m.heightBlur, true);
  normalise(height, 0);
  if (m.name === 'grass' || m.lumHeight) {
    // Brightness is only a stand-in for height: remove its slow variation so it doesn't bias blending.
    const hp = makeImage(SIZE, SIZE, 1);
    hp.d.set(height.d);
    flattenTone(hp, [0], 60);
    normalise(hp, 0);
    height = hp;
  }
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (let k = 0; k < 3; k++) work.d[i * 4 + k] = colour.d[i * 3 + k];
    work.d[i * 4 + 3] = height.d[i];
  }
  // Even out large-scale tone (so tiles don't show a repeating patch), then make it tile.
  flattenTone(work, [0, 1, 2], 120);
  const tiled = m.seamless === false ? work : makeSeamless(work, 3, 11 + li, m.name === 'grass' ? 0 : (m.heightAware ?? 1), m.seam ?? {});

  // Normal map from the seamless height; roughness from height and brightness.
  const pixelM = m.tile / SIZE;
  const normal = normalMap(tiled, 3, m.relief / pixelM);
  const surface = makeImage(SIZE, SIZE, 2);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const h = tiled.d[i * 4 + 3];
    const lum = 0.2126 * tiled.d[i * 4] + 0.7152 * tiled.d[i * 4 + 1] + 0.0722 * tiled.d[i * 4 + 2];
    surface.d[i * 2] = Math.min(1, Math.max(0.05, m.rough(h, lum)));
    surface.d[i * 2 + 1] = h;
  }
  const normal01 = makeImage(SIZE, SIZE, 3);
  const cm = mipChain(tiled, 'srgb');
  const nm = mipChain(normal, 'normal');
  const sm = mipChain(surface, 'linear');
  colourMips.push(cm.map((img) => compress(img, 'bc1')));
  normalMips.push(
    nm.map((img) => {
      const enc = makeImage(img.w, img.h, 2);
      for (let i = 0; i < img.w * img.h; i++) {
        enc.d[i * 2] = img.d[i * 3] * 0.5 + 0.5;
        enc.d[i * 2 + 1] = img.d[i * 3 + 1] * 0.5 + 0.5;
      }
      return compress(enc, 'bc5', [0, 1]);
    }),
  );
  surfaceMips.push(sm.map((img) => compress(img, 'bc5', [0, 1])));

  // Average colour (linear) of the whole tile, for fading detail out with distance.
  const avg = [0, 0, 0];
  for (let i = 0; i < SIZE * SIZE; i++) for (let k = 0; k < 3; k++) avg[k] += toLinear(tiled.d[i * 4 + k]) / (SIZE * SIZE);
  let avgRough = 0;
  for (let i = 0; i < SIZE * SIZE; i++) avgRough += surface.d[i * 2] / (SIZE * SIZE);
  manifest.materials.push({ name: m.name, layer: li, tileM: m.tile, ...(m.grain ? { grain: m.grain } : {}), avgLinear: avg.map((v) => +v.toFixed(5)), avgRoughness: +avgRough.toFixed(3) });

  // Sheet: 2x2 tiled colour, height, normal.
  for (let i = 0; i < SIZE * SIZE; i++) for (let k = 0; k < 3; k++) normal01.d[i * 3 + k] = normal.d[i * 3 + k] * 0.5 + 0.5;
  const half = 256;
  const tileBuf = await toPng(tiled, [0, 1, 2]).resize(half, half).raw().toBuffer();
  const two = Buffer.alloc(half * 2 * half * 2 * 3);
  for (let y = 0; y < half * 2; y++)
    for (let x = 0; x < half * 2; x++)
      for (let k = 0; k < 3; k++) two[(y * half * 2 + x) * 3 + k] = tileBuf[((y % half) * half + (x % half)) * 3 + k];
  sheetTiles.push({
    two,
    height: await toPng(tiled, [3, 3, 3]).resize(half * 2, half * 2).raw().toBuffer(),
    normal: await toPng(normal01, [0, 1, 2]).resize(half * 2, half * 2).raw().toBuffer(),
  });
  console.log(`${m.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// Pack: for each mip level, all layers one after another (the layout three.js expects for compressed arrays).
function pack(perLayer, blockBytes) {
  const levels = [];
  const chunks = [];
  let offset = 0;
  for (let lvl = 0; lvl < perLayer[0].length; lvl++) {
    const size = Math.max(1, SIZE >> lvl);
    const bytes = Math.ceil(size / 4) * Math.ceil(size / 4) * blockBytes;
    levels.push({ size, offset, bytesPerLayer: bytes });
    for (const layer of perLayer) {
      if (layer[lvl].length !== bytes) throw new Error('bad block count');
      chunks.push(layer[lvl]);
      offset += bytes;
    }
  }
  return { data: Buffer.concat(chunks), levels };
}

mkdirSync(OUT, { recursive: true });
const files = { colour: [`${PREFIX}-colour.bc1`, colourMips, 8], normal: [`${PREFIX}-normal.bc5`, normalMips, 16], surface: [`${PREFIX}-surface.bc5`, surfaceMips, 16] };
manifest.files = {};
for (const [key, [file, mips, bb]] of Object.entries(files)) {
  const { data, levels } = pack(mips, bb);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[key] = { file, format: bb === 8 ? 'bc1' : 'bc5', bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
manifest.heightShifts = manifestShifts;
writeFileSync(`${OUT}/${PREFIX}.json`, JSON.stringify(manifest, null, 1));
console.log(`Saved ${OUT}/${PREFIX}.json`);

// Sheet: one row per material: [2x2 colour][height][normal], 512 px each, with a label strip.
mkdirSync(SHEET, { recursive: true });
const cell = 512;
async function writeSheet(rows, names, file) {
const composites = [];
for (const [i, t] of rows.entries()) {
  for (const [j, buf] of [t.two, t.height, t.normal].entries()) {
    composites.push({ input: buf, raw: { width: cell, height: cell, channels: 3 }, left: 140 + j * (cell + 8), top: i * (cell + 8) });
  }
  const label = `<svg width="140" height="${cell}"><text x="8" y="${cell / 2}" font-family="sans-serif" font-size="22" fill="#e6dcc6">${names[i]}</text></svg>`;
  composites.push({ input: Buffer.from(label), left: 0, top: i * (cell + 8) });
}
await sharp({ create: { width: 140 + 3 * (cell + 8), height: rows.length * (cell + 8), channels: 3, background: '#1d1611' } })
  .composite(composites)
  .png()
  .toFile(file);
console.log(`Saved ${file} (each row: colour tiled 2x2, height, normal)`);
}
if (SET === 'desert' || SET === 'jungle' || SET === 'savanna' || SET === 'tundra' || SET === 'mire' || SET === 'ash' || SET === 'ember' || SET === 'stone' || SET === 'salt') {
  await writeSheet(sheetTiles, LIST.map((m) => m.name), `${SHEET}/${SET === 'desert' ? 't10-desert' : SET === 'jungle' ? 't11-jungle' : SET === 'savanna' ? 't12-savanna' : SET === 'tundra' ? 't13-tundra' : SET === 'mire' ? 't14-mire' : SET === 'ash' ? 't15-ash' : SET === 'ember' ? 't16-ember' : SET === 'stone' ? 't17-stone' : 't18-salt'}-sheet.png`);
} else if (SET === 'kit') {
  await writeSheet(sheetTiles, LIST.map((m) => m.name), `${SHEET}/textures-sheet.png`);
} else if (SET === 'unit') {
  // tools/unitTextures.mjs adds the hair and feather cards below these rows.
  await writeSheet(sheetTiles, LIST.map((m) => m.name), `${SHEET}/textures-tiles.png`);
} else {
const t1 = MATERIALS.filter((m) => !m.raw).length;
await writeSheet(sheetTiles.slice(0, t1), MATERIALS.slice(0, t1).map((m) => m.name), `${SHEET}/textures-sheet.png`);
mkdirSync(SHEET_T3, { recursive: true });
const t3 = MATERIALS.findIndex((m) => m.name === 'lava');
await writeSheet(sheetTiles.slice(t1, t3), MATERIALS.slice(t1, t3).map((m) => m.name), `${SHEET_T3}/textures-rock.png`);
// Step 12a: the T7 volcanic rows (kept apart from the step 12a shots).
mkdirSync('docs/art', { recursive: true });
const t9 = MATERIALS.findIndex((m) => m.name === 'riverbed');
await writeSheet(sheetTiles.slice(t3, t9), MATERIALS.slice(t3, t9).map((m) => m.name), 'docs/art/t7-volcanic-sheet.png');
// Step 67: the T9 river rows.
await writeSheet(sheetTiles.slice(t9), MATERIALS.slice(t9).map((m) => m.name), 'docs/art/t9-river-sheet.png');
}
