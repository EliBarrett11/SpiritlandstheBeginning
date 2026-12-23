// npm run textures (second half): turns Elliott's raw tree art (art/raw/t2) into GPU-ready textures in public/textures.
// Offline only: the game loads the results as they are.
//   bark-colour.bc1      bark colour (sRGB), BC1, 2 layers (pine, birch), 1024 x 1024, all mipmaps
//   bark-normal.bc5      tangent-space normal x, y
//   bark-surface.bc5     roughness, height
//   foliage-colour.bc3   spray cards: colour (sRGB) + alpha, BC3, 8 layers (pine 0-3, birch 4-7), 512 x 512
//   foliage-normal.bc5   card normal x, y (derived from the colour)
//   trees.json           layout, card aspect and attach point (twig base), average colours
// Also writes docs/shots/step-05a/textures-sheet.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { blur, compress, flattenTone, makeImage, makeSeamless, mipChain, normalMap, normalise, toLinear, toSrgb } from './texlib.mjs';
import { cardMips, cardNormal, coverage, encodeNormals, pack, resampleRect, toPngBuf } from './cardlib.mjs';

// `node tools/treeTextures.mjs desert` (step 81, Sunscar): the desert trees' extra layers (fan palm and ironthorn barks,
// palm fronds and thorn sprays) from art/raw/t10, as desert-bark-*/desert-foliage-* and trees-desert.json. The game
// appends them after the pine and birch layers only on a planet with desert.
// `node tools/treeTextures.mjs jungle` (step 83, Greenwild): Crowntree, tree fern, reed-cane, paddle-leaf and mangrove
// barks and leaves, plus hanging vines, from art/raw/t11, as jungle-bark-*/jungle-foliage-* and trees-jungle.json.
const DESERT = process.argv[2] === 'desert';
const JUNGLE = process.argv[2] === 'jungle';
// `node tools/treeTextures.mjs savanna` (step 85, Goldgrass): Parasol tree, Bottle tree and Yellowbark barks and leaves
// from art/raw/t12, as savanna-bark-*/savanna-foliage-* and trees-savanna.json.
const SAVANNA = process.argv[2] === 'savanna';
// `node tools/treeTextures.mjs tundra` (step 86, Frostmoor): Frostfir, Crookwillow and Paletree barks and needles/leaves
// from art/raw/t13, as tundra-bark-*/tundra-foliage-* and trees-tundra.json.
const TUNDRA = process.argv[2] === 'tundra';
// `node tools/treeTextures.mjs mire` (step 90, Mirefen): Weepwillow, drowned tree and Bogcypress barks, willow leaves and
// hanging moss from art/raw/t14, as mire-bark-*/mire-foliage-* and trees-mire.json.
const MIRE = process.argv[2] === 'mire';
// `node tools/treeTextures.mjs ash` (step 92, Ashlands): charred snag, Cinderpine and Ashfig barks, Cinderpine needles and
// Ashfig leaves from art/raw/t15, as ash-bark-*/ash-foliage-* and trees-ash.json.
const ASH = process.argv[2] === 'ash';
// `node tools/treeTextures.mjs ember` (step 94, Emberleaf): Emberwood, Goldenoak and Copperbeech barks and leaves from
// art/raw/t16, as ember-bark-*/ember-foliage-* and trees-ember.json.
const EMBER = process.argv[2] === 'ember';
// `node tools/treeTextures.mjs stone` (step 96, Stonecrown): Windpine, Cragberry and Knotwood barks and foliage from
// art/raw/t17, as stone-bark-*/stone-foliage-* and trees-stone.json.
const STONE = process.argv[2] === 'stone';
// `node tools/treeTextures.mjs salt` (step 98, Saltshore): Saltpalm, Sighwood and Drumleaf barks and foliage from
// art/raw/t18, as salt-bark-*/salt-foliage-* and trees-salt.json.
const SALT = process.argv[2] === 'salt';
const SET = DESERT ? 'desert' : JUNGLE ? 'jungle' : SAVANNA ? 'savanna' : TUNDRA ? 'tundra' : MIRE ? 'mire' : ASH ? 'ash' : EMBER ? 'ember' : STONE ? 'stone' : SALT ? 'salt' : '';
const RAW = DESERT ? 'art/raw/t10' : JUNGLE ? 'art/raw/t11' : SAVANNA ? 'art/raw/t12' : TUNDRA ? 'art/raw/t13' : MIRE ? 'art/raw/t14' : ASH ? 'art/raw/t15' : EMBER ? 'art/raw/t16' : STONE ? 'art/raw/t17' : SALT ? 'art/raw/t18' : 'art/raw/t2';
const PFX = DESERT ? 't10' : JUNGLE ? 't11' : SAVANNA ? 't12' : TUNDRA ? 't13' : MIRE ? 't14' : ASH ? 't15' : EMBER ? 't16' : STONE ? 't17' : SALT ? 't18' : 't2';
const OUT = 'public/textures';
const SHEET = SET ? 'docs/art' : process.env.SHEET_DIR || 'docs/shots/step-05a';
const BARK = 1024;
const CARD = 512;

const BARKS = SALT ? [
  // The T18 barks have no height maps either (lumHeight).
  { name: 'saltpalm', tile: 0.8, relief: 0.03, rough: (h) => 0.74 + 0.18 * (1 - h), lumHeight: true },
  { name: 'sigh', tile: 0.9, relief: 0.035, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
  { name: 'drum', tile: 0.9, relief: 0.012, rough: (h) => 0.66 + 0.2 * (1 - h), lumHeight: true },
] : STONE ? [
  // The T17 barks have no height maps either (lumHeight).
  { name: 'wind', tile: 0.9, relief: 0.04, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
  { name: 'crag', tile: 0.8, relief: 0.012, rough: (h) => 0.62 + 0.22 * (1 - h), lumHeight: true },
  { name: 'knot', tile: 0.9, relief: 0.035, rough: (h) => 0.78 + 0.16 * (1 - h), lumHeight: true },
] : EMBER ? [
  // The T16 barks have no height maps either (lumHeight).
  { name: 'ember', tile: 0.9, relief: 0.035, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
  { name: 'oak', tile: 1.1, relief: 0.04, rough: (h) => 0.82 + 0.14 * (1 - h), lumHeight: true },
  { name: 'copper', tile: 1.2, relief: 0.012, rough: (h) => 0.68 + 0.2 * (1 - h), lumHeight: true },
] : ASH ? [
  // The T15 barks have no height maps either (lumHeight).
  { name: 'char', tile: 0.9, relief: 0.04, rough: (h) => 0.7 + 0.25 * (1 - h), lumHeight: true },
  { name: 'cinder', tile: 0.9, relief: 0.03, rough: (h) => 0.82 + 0.14 * (1 - h), lumHeight: true },
  { name: 'fig', tile: 0.8, relief: 0.025, rough: (h) => 0.7 + 0.2 * (1 - h), lumHeight: true },
] : MIRE ? [
  // The T14 barks have no height maps either (lumHeight).
  { name: 'willow', tile: 0.9, relief: 0.035, rough: (h) => 0.82 + 0.14 * (1 - h), lumHeight: true },
  { name: 'dead', tile: 0.9, relief: 0.03, rough: (h) => 0.78 + 0.16 * (1 - h), lumHeight: true },
  { name: 'cypress', tile: 0.8, relief: 0.03, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
] : TUNDRA ? [
  // The T13 barks have no height maps either (lumHeight).
  { name: 'fir', tile: 0.9, relief: 0.03, rough: (h) => 0.82 + 0.14 * (1 - h), lumHeight: true },
  { name: 'willow', tile: 0.6, relief: 0.02, rough: (h) => 0.78 + 0.16 * (1 - h), lumHeight: true },
  { name: 'pale', tile: 0.8, relief: 0.025, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
] : SAVANNA ? [
  // The T12 barks have no height maps either (lumHeight).
  { name: 'parasol', tile: 0.8, relief: 0.035, rough: (h) => 0.84 + 0.12 * (1 - h), lumHeight: true },
  { name: 'bottle', tile: 2.2, relief: 0.03, rough: (h) => 0.7 + 0.18 * (1 - h), lumHeight: true },
  { name: 'yellow', file: 'yellowbark', tile: 0.7, relief: 0.012, rough: (h) => 0.6 + 0.2 * (1 - h), lumHeight: true },
] : JUNGLE ? [
  // The T11 barks have no height maps either (lumHeight). Files: t11_<file>.png.
  { name: 'crown', file: 'crownbark', tile: 1.4, relief: 0.03, rough: (h) => 0.78 + 0.16 * (1 - h), lumHeight: true },
  { name: 'fern', file: 'fernbark', tile: 0.6, relief: 0.035, rough: (h) => 0.85 + 0.12 * (1 - h), lumHeight: true },
  { name: 'cane', file: 'canestem', tile: 0.5, relief: 0.006, rough: (h) => 0.45 + 0.2 * (1 - h), lumHeight: true },
  { name: 'paddle', file: 'paddlestem', tile: 0.7, relief: 0.02, rough: (h) => 0.6 + 0.2 * (1 - h), lumHeight: true },
  { name: 'mangrove', file: 'mangrovebark', tile: 0.8, relief: 0.02, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
] : DESERT ? [
  // The T10 barks have no height maps: their height comes from the colour's brightness (lumHeight).
  { name: 'palm', tile: 0.8, relief: 0.03, rough: (h) => 0.8 + 0.15 * (1 - h), lumHeight: true },
  { name: 'thorn', tile: 0.7, relief: 0.03, rough: (h) => 0.82 + 0.14 * (1 - h), lumHeight: true },
] : [
  // tile: metres of trunk circumference / length per texture repeat; relief: metres the height map spans.
  { name: 'pine', tile: 0.9, relief: 0.035, rough: (h) => 0.82 + 0.14 * (1 - h) },
  { name: 'birch', tile: 0.7, relief: 0.008, rough: (h) => 0.62 + 0.2 * (1 - h) },
];
/** Spots of the faint cross-hatch artefact in two pine sprays (sheet pixels): softened before cutting. */
const HATCH = [
  { x: 445, y: 412, r: 72 },
  { x: 418, y: 935, r: 72 },
];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function loadRaw(file, size) {
  let pipe = sharp(file).removeAlpha();
  if (size) pipe = pipe.resize(size, size, { kernel: 'lanczos3' });
  const { data, info } = await pipe.raw().toBuffer({ resolveWithObject: true });
  const img = makeImage(info.width, info.height, 3);
  for (let i = 0; i < img.d.length; i++) img.d[i] = data[i] / 255;
  return img;
}

const manifest = { barkSize: BARK, cardSize: CARD, barks: [], cards: [], files: {} };
const sheetRows = [];

// ------------------------------------------------------------------ bark
const barkColour = [], barkNormal = [], barkSurface = [];
for (const [li, b] of BARKS.entries()) {
  const t0 = Date.now();
  const colour = await loadRaw(`${RAW}/${PFX}_${b.file ?? b.name + 'bark'}.png`, BARK);
  const hRgb = b.lumHeight ? colour : await loadRaw(`${RAW}/${PFX}_${b.name}bark_height.png`, BARK);
  const work = makeImage(BARK, BARK, 4);
  for (let i = 0; i < BARK * BARK; i++) {
    for (let k = 0; k < 3; k++) work.d[i * 4 + k] = colour.d[i * 3 + k];
    work.d[i * 4 + 3] = b.lumHeight ? 0.2126 * hRgb.d[i * 3] + 0.7152 * hRgb.d[i * 3 + 1] + 0.0722 * hRgb.d[i * 3 + 2] : hRgb.d[i * 3];
  }
  const hOnly = makeImage(BARK, BARK, 1);
  for (let i = 0; i < BARK * BARK; i++) hOnly.d[i] = work.d[i * 4 + 3];
  normalise(hOnly, 0);
  for (let i = 0; i < BARK * BARK; i++) work.d[i * 4 + 3] = hOnly.d[i];
  flattenTone(work, [0, 1, 2], 140);
  const tiled = makeSeamless(work, 3, 31 + li, 1);
  const normal = normalMap(tiled, 3, b.relief / (b.tile / BARK));
  const surface = makeImage(BARK, BARK, 2);
  const avg = [0, 0, 0];
  for (let i = 0; i < BARK * BARK; i++) {
    const h = tiled.d[i * 4 + 3];
    surface.d[i * 2] = Math.min(1, Math.max(0.05, b.rough(h)));
    surface.d[i * 2 + 1] = h;
    for (let k = 0; k < 3; k++) avg[k] += toLinear(tiled.d[i * 4 + k]) / (BARK * BARK);
  }
  barkColour.push(mipChain(tiled, 'srgb').map((img) => compress(img, 'bc1')));
  barkNormal.push(encodeNormals(mipChain(normal, 'normal')));
  barkSurface.push(mipChain(surface, 'linear').map((img) => compress(img, 'bc5', [0, 1])));
  manifest.barks.push({ name: b.name, layer: li, tileM: b.tile, avgLinear: avg.map((v) => +v.toFixed(5)) });

  const n01 = makeImage(BARK, BARK, 3);
  for (let i = 0; i < BARK * BARK * 3; i++) n01.d[i] = normal.d[i] * 0.5 + 0.5;
  const half = 256;
  const small = await sharp(toPngBuf(tiled, [0, 1, 2]), { raw: { width: BARK, height: BARK, channels: 3 } }).resize(half, half).raw().toBuffer();
  const two = Buffer.alloc(half * 2 * half * 2 * 3);
  for (let y = 0; y < half * 2; y++)
    for (let x = 0; x < half * 2; x++)
      for (let k = 0; k < 3; k++) two[(y * half * 2 + x) * 3 + k] = small[((y % half) * half + (x % half)) * 3 + k];
  sheetRows.push({
    label: `${b.name} bark`,
    cells: [
      two,
      await sharp(toPngBuf(tiled, [3, 3, 3]), { raw: { width: BARK, height: BARK, channels: 3 } }).resize(512, 512).raw().toBuffer(),
      await sharp(toPngBuf(n01, [0, 1, 2]), { raw: { width: BARK, height: BARK, channels: 3 } }).resize(512, 512).raw().toBuffer(),
    ],
  });
  console.log(`${b.name} bark: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ------------------------------------------------------------------ foliage
/**
 * Keys the magenta background out of a sheet: alpha from how magenta a pixel is (min(r, b) above g), then the
 * edge colour is un-mixed from the magenta and any remaining pink cast removed (despill). Returns RGBA, straight.
 */
function keyMagenta(src) {
  const out = makeImage(src.w, src.h, 4);
  for (let i = 0; i < src.w * src.h; i++) {
    const r = src.d[i * 3], g = src.d[i * 3 + 1], b = src.d[i * 3 + 2];
    const m = Math.min(r, b) - g;
    const a = 1 - smooth(0.06, 0.62, m);
    let fr = r, fg = g, fb = b;
    if (a > 0.004) {
      fr = (r - (1 - a)) / a;
      fg = g / a;
      fb = (b - (1 - a)) / a;
    }
    fr = Math.min(1, Math.max(0, fr));
    fg = Math.min(1, Math.max(0, fg));
    fb = Math.min(1, Math.max(0, fb));
    const spill = Math.min(fr, fb) - fg;
    if (spill > 0) {
      fr -= spill;
      fb -= spill;
    }
    out.d[i * 4] = fr;
    out.d[i * 4 + 1] = fg;
    out.d[i * 4 + 2] = fb;
    out.d[i * 4 + 3] = a < 0.03 ? 0 : a;
  }
  return out;
}

/** Softens a spot (blur, slightly thinner) so a fine artefact does not read on the card. */
function soften(img, spot) {
  const r = spot.r + 8;
  const x0 = Math.max(0, spot.x - r), y0 = Math.max(0, spot.y - r);
  const w = Math.min(img.w, spot.x + r) - x0, h = Math.min(img.h, spot.y + r) - y0;
  const patch = makeImage(w, h, 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = ((y0 + y) * img.w + x0 + x) * 4;
      const a = img.d[s + 3];
      for (let k = 0; k < 3; k++) patch.d[(y * w + x) * 4 + k] = img.d[s + k] * a; // premultiplied
      patch.d[(y * w + x) * 4 + 3] = a;
    }
  const bl = blur(patch, 1.6, false);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x0 + x - spot.x, y0 + y - spot.y);
      const t = 1 - smooth(spot.r * 0.6, spot.r, d);
      if (t <= 0) continue;
      const s = ((y0 + y) * img.w + x0 + x) * 4;
      const o = (y * w + x) * 4;
      const a = img.d[s + 3] * (1 - t) + bl.d[o + 3] * 0.85 * t;
      for (let k = 0; k < 3; k++) {
        const c = bl.d[o + 3] > 1e-4 ? bl.d[o + k] / bl.d[o + 3] : img.d[s + k];
        img.d[s + k] = img.d[s + k] * (1 - t) + c * t;
      }
      img.d[s + 3] = a;
    }
}

/** Tight bounds of alpha > 0.05 inside a rectangle, with a margin. */
function bounds(img, rx, ry, rw, rh, margin = 6) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = ry; y < ry + rh; y++)
    for (let x = rx; x < rx + rw; x++)
      if (img.d[(y * img.w + x) * 4 + 3] > 0.05) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
  x0 = Math.max(rx, x0 - margin); y0 = Math.max(ry, y0 - margin);
  x1 = Math.min(rx + rw - 1, x1 + margin); y1 = Math.min(ry + rh - 1, y1 + margin);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const foliageColour = [], foliageNormal = [];
const cardSheet = [];
/** Step 83: the paddle-leaf sheet's four leaves overlap the quarters: cut by hand-set boxes, largest piece kept. */
const PADDLE_BOXES = [
  { x: 200, y: 10, w: 452, h: 748 }, { x: 640, y: 50, w: 600, h: 708 },
  { x: 30, y: 566, w: 590, h: 626 }, { x: 600, y: 592, w: 700, h: 600 },
];
/** Keeps only the largest connected piece (alpha > 0.05) inside a box; the rest of the box goes clear. */
function keepLargest(img, r) {
  const lab = new Int32Array(r.w * r.h).fill(-1);
  let best = -1, bestN = 0, next = 0;
  const stack = [];
  for (let s0 = 0; s0 < r.w * r.h; s0++) {
    if (lab[s0] >= 0 || img.d[((r.y + Math.floor(s0 / r.w)) * img.w + r.x + (s0 % r.w)) * 4 + 3] <= 0.05) continue;
    const id = next++;
    let n = 0;
    lab[s0] = id; stack.push(s0);
    while (stack.length) {
      const q = stack.pop(); n++;
      const qx = q % r.w, qy = Math.floor(q / r.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = qx + dx, y = qy + dy;
        if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
        const k = y * r.w + x;
        if (lab[k] >= 0 || img.d[((r.y + y) * img.w + r.x + x) * 4 + 3] <= 0.05) continue;
        lab[k] = id; stack.push(k);
      }
    }
    if (n > bestN) { bestN = n; best = id; }
  }
  const out = makeImage(img.w, img.h, 4);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      if (lab[y * r.w + x] !== best) continue;
      const o = ((r.y + y) * img.w + r.x + x) * 4;
      for (let k = 0; k < 4; k++) out.d[o + k] = img.d[o + k];
    }
  return out;
}
const FOLIAGE = SALT ? [['saltpalm', 't18_saltpalmfronds'], ['sigh', 't18_sighleaves'], ['drum', 't18_drumleaves']] : STONE ? [['wind', 't17_windneedles'], ['crag', 't17_cragleaves'], ['knot', 't17_knotleaves']] : EMBER ? [['ember', 't16_emberleaves'], ['oak', 't16_oakleaves'], ['copper', 't16_copperleaves']] : ASH ? [['cinder', 't15_cinderneedles'], ['fig', 't15_figleaves']] : MIRE ? [['willow', 't14_willowleaves'], ['moss', 't14_hangmoss']] : TUNDRA ? [['fir', 't13_firneedles'], ['willow', 't13_willowleaves'], ['pale', 't13_paleneedles']] : SAVANNA ? [['parasol', 't12_parasolleaves'], ['bottle', 't12_bottleleaves'], ['yellow', 't12_yellowleaves']] : JUNGLE ? [['crown', 't11_crownleaves'], ['fern', 't11_fernfronds'], ['cane', 't11_caneleaves'], ['paddle', 't11_paddleleaves'], ['mangrove', 't11_mangroveleaves'], ['vine', 't11_vines']] : DESERT ? [['palm', 't10_palmfronds'], ['thorn', 't10_thornleaves']] : [['pine', 't2_pinefoliage'], ['birch', 't2_birchfoliage']];
/** Step 96: where Stonecrown's twigs are cut (sheet pixels); the Cragberry's sprays hang on by their middle. */
const STONE_STEMS = {
  wind: [[104, 522], [828, 551], [186, 1146], [1184, 1112]],
  crag: [[320, 270], [970, 290], [325, 840], [975, 830]],
  knot: [[257, 545], [806, 543], [184, 1130], [877, 1128]],
};
/** Step 98: where Saltshore's twigs are cut; the Drumleaf's sprays hang on by their middle. */
const SALT_STEMS = {
  saltpalm: [[20, 25], [1293, 25], [20, 625], [1293, 625]],
  sigh: [[197, 25], [748, 25], [180, 615], [800, 615]],
  drum: [[328, 225], [974, 225], [328, 810], [998, 800]],
};
/** Step 98: a frond lying across its quarter of the sheet, turned upright: its cut end at the bottom, its rib up the middle. */
function upright(img, qx, qy, qw, qh, base, tip) {
  const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  const vx = (tip[0] - base[0]) / L, vy = (tip[1] - base[1]) / L;
  // (Across the rib, to the right of it when it points up.)
  const ux = -vy, uy = vx;
  let half = 0, long = 0;
  for (let y = qy; y < qy + qh; y++)
    for (let x = qx; x < qx + qw; x++) {
      if (img.d[(y * img.w + x) * 4 + 3] < 0.5) continue;
      const a = (x - base[0]) * vx + (y - base[1]) * vy, c = (x - base[0]) * ux + (y - base[1]) * uy;
      half = Math.max(half, Math.abs(c));
      long = Math.max(long, a);
    }
  half = Math.ceil(half) + 6;
  const w = half * 2, h = Math.ceil(long) + 8;
  const out = { w, h, n: 4, d: new Float32Array(w * h * 4) };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = h - 4 - y, c = x - half;
      const sx = base[0] + vx * a + ux * c, sy = base[1] + vy * a + uy * c;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      if (x0 < qx || y0 < qy || x0 + 1 >= qx + qw || y0 + 1 >= qy + qh) continue;
      for (let k = 0; k < 4; k++) {
        const at = (px, py) => img.d[(py * img.w + px) * 4 + k];
        out.d[(y * w + x) * 4 + k] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      }
    }
  return { img: out, attach: [half, h - 4] };
}
/** Where each Saltpalm frond's tip lies on the sheet. */
const PALM_TIPS = [[575, 560], [715, 560], [560, 1165], [720, 1165]];
const EMBER_STEMS = {
  ember: [[318, 370], [905, 280], [330, 900], [748, 1106]],
  oak: [[97, 548], [810, 390], [218, 1192], [743, 1181]],
  copper: [[88, 530], [834, 572], [85, 1147], [743, 1200]],
};
for (const [si, [species, file]] of FOLIAGE.entries()) {
  const t0 = Date.now();
  const raw = await loadRaw(`${RAW}/${file}.png`);
  const keyed = keyMagenta(raw);
  if (species === 'pine') for (const spot of HATCH) soften(keyed, spot);
  // Step 81: the ironthorn's leaflets read cream from a distance (grey-pink mixed); grade them toward a dusty olive.
  if (species === 'thorn')
    for (let i = 0; i < keyed.w * keyed.h; i++) {
      const o = i * 4, r = keyed.d[o], g = keyed.d[o + 1], b = keyed.d[o + 2];
      const l = 0.3 * r + 0.55 * g + 0.15 * b;
      keyed.d[o] = Math.min(1, (l + (r - l) * 1.25) * 0.78);
      keyed.d[o + 1] = Math.min(1, (l + (g - l) * 1.6) * 0.88);
      keyed.d[o + 2] = Math.min(1, (l + (b - l) * 1.4) * 0.62);
    }
  // Step 90: the swamp's willow leaves and hanging moss carry a pink cast from the magenta all through their fine parts:
  // turn any pixel with red and blue both above green back towards the leaf's own colour.
  if (MIRE)
    for (let i = 0; i < keyed.w * keyed.h; i++) {
      const o = i * 4, r = keyed.d[o], g = keyed.d[o + 1], b = keyed.d[o + 2];
      if (r > g && b > g * 0.95) {
        const m = Math.min(r - g, b - g * 0.95);
        keyed.d[o] = r - m * 0.75;
        keyed.d[o + 2] = Math.min(b, g * 0.8);
      }
    }
  // Step 98: the Sighwood's hair-thin needles were painted half-mixed with the magenta: turned to a soft grey-green by
  // their brightness (the little cones keep some of their brown); the dry palm frond's faint pink to straw.
  if (SALT && species !== 'drum')
    for (let i = 0; i < keyed.w * keyed.h; i++) {
      const o = i * 4, r = keyed.d[o], g = keyed.d[o + 1], b = keyed.d[o + 2];
      if (species === 'sigh') {
        const l = 0.3 * r + 0.5 * g + 0.2 * b;
        const tint = [0.8, 1.0, 0.56], k = r > b * 1.25 && r > g ? 0.35 : 0.9;
        for (let q = 0; q < 3; q++) keyed.d[o + q] = Math.min(1, keyed.d[o + q] * (1 - k) + l * tint[q] * k);
      } else if (b > g * 0.72 && r > g) keyed.d[o + 2] = g * 0.72;
    }
  const hw = raw.w >> 1, hh = raw.h >> 1;
  for (let q = 0; q < 4; q++) {
    const qx = (q % 2) * hw, qy = (q >> 1) * hh;
    let src = keyed;
    let r;
    if (species === 'paddle') {
      const bx = PADDLE_BOXES[q];
      src = keepLargest(keyed, bx);
      r = bounds(src, bx.x, bx.y, bx.w, bx.h);
    } else r = bounds(keyed, qx, qy, hw, hh);
    // Step 83: the vine strands run on past their quarter of the sheet: fade each one out over its lowest fifth.
    if (species === 'vine')
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) {
          // (A ragged line, not a straight one: cards are alpha-tested, so a plain fade would still cut straight.)
          const u = (x - r.x) / r.w;
          const jag = 0.06 + 0.1 * (0.5 + 0.5 * Math.sin(u * 23.0 + 1.3)) + 0.06 * (0.5 + 0.5 * Math.sin(u * 61.0 + 4.1));
          const k = smooth(0, 1, ((r.y + r.h - 1 - y) / r.h - jag) / 0.04);
          src.d[(y * src.w + x) * 4 + 3] *= k;
        }
    // Attach point: the twig base, the opaque pixel furthest down (sprays hang their stems down-left or down).
    let best = -Infinity, ax = 0, ay = 0;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        if (src.d[(y * src.w + x) * 4 + 3] < 0.6) continue;
        // Step 83: reed-cane sprays start at their left end; vines hang from their top.
        // Step 86: the Frostfir sprays' stems come in from the top right.
        // Step 90: willow curtains and hanging moss hang from their top.
        const score = MIRE ? -y : species === 'fir' ? x - y : species === 'cane' ? -x + 0.15 * y : species === 'vine' ? -y : y - (species === 'pine' ? 0.35 : 0.02) * x;
        if (score > best) { best = score; ax = x; ay = y; }
      }
    // Step 85: Bottle tree clusters (leaves round a stubby twig, pods hanging below) hang on by their middle: the
    // opaque mass's centre, nudged up off the pods.
    if (species === 'bottle') {
      let sx = 0, sy = 0, n = 0;
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) if (src.d[(y * src.w + x) * 4 + 3] >= 0.6) { sx += x; sy += y; n++; }
      ax = Math.round(sx / Math.max(1, n));
      ay = Math.round(sy / Math.max(1, n) - r.h * 0.08);
    }
    // Step 94: Emberleaf sprays: where each twig is cut (sheet pixels); the Emberwood's sprays hang on by their middle.
    if (EMBER) [ax, ay] = EMBER_STEMS[species][q];
    if (STONE) [ax, ay] = STONE_STEMS[species][q];
    if (SALT) [ax, ay] = SALT_STEMS[species][q];
    // Step 98: the palm fronds stand upright on their cards, so the tree shapes can bend them along their length.
    if (species === 'saltpalm') {
      const up = upright(keyed, qx, qy, hw, hh, [ax, ay], PALM_TIPS[q]);
      src = up.img;
      r = { x: 0, y: 0, w: src.w, h: src.h };
      [ax, ay] = up.attach;
    }
    const card = resampleRect(src, r, CARD);
    const chain = cardMips(card);
    // Colour + alpha (BC3); the colour in the chain is sRGB.
    foliageColour.push(chain.map((img) => compress(img, 'bc3')));
    const nrm = cardNormal(chain[0]);
    foliageNormal.push(encodeNormals(mipChain(nrm, 'normal')));
    const avg = [0, 0, 0];
    let aSum = 0;
    for (let i = 0; i < CARD * CARD; i++) {
      const a = card.d[i * 4 + 3];
      for (let k = 0; k < 3; k++) avg[k] += toLinear(card.d[i * 4 + k]) * a;
      aSum += a;
    }
    manifest.cards.push({
      species,
      layer: si * 4 + q,
      aspect: +(r.w / r.h).toFixed(4),
      // Twig base in card uv (u right, v up).
      attach: [+((ax - r.x) / r.w).toFixed(4), +(1 - (ay - r.y) / r.h).toFixed(4)],
      coverage: +coverage(card).toFixed(4),
      avgLinear: avg.map((v) => +(v / aSum).toFixed(5)),
    });
    cardSheet.push({ card: chain[0], mip: chain[4], attach: manifest.cards[manifest.cards.length - 1].attach });
  }
  console.log(`${species} foliage: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ------------------------------------------------------------------ write
mkdirSync(OUT, { recursive: true });
const FP = SET ? `${SET}-` : '';
const files = {
  barkColour: [`${FP}bark-colour.bc1`, barkColour, BARK, 8, 'bc1'],
  barkNormal: [`${FP}bark-normal.bc5`, barkNormal, BARK, 16, 'bc5'],
  barkSurface: [`${FP}bark-surface.bc5`, barkSurface, BARK, 16, 'bc5'],
  foliageColour: [`${FP}foliage-colour.bc3`, foliageColour, CARD, 16, 'bc3'],
  foliageNormal: [`${FP}foliage-normal.bc5`, foliageNormal, CARD, 16, 'bc5'],
};
for (const [key, [file, mips, size, bb, format]] of Object.entries(files)) {
  const { data, levels } = pack(mips, size, bb);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[key] = { file, format, size, layers: mips.length, bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/${SET ? `trees-${SET}` : 'trees'}.json`, JSON.stringify(manifest, null, 1));
console.log(`Saved ${OUT}/${SET ? `trees-${SET}` : 'trees'}.json`);

// ------------------------------------------------------------------ sheet
// Rows 1-2: bark [colour tiled 2x2][height][normal]. Rows 3-4: the 8 cards on grey (attach point marked red),
// each with its 1/16-size mip (alpha cut at 0.5, as the game draws it) to show thin needles survive.
mkdirSync(SHEET, { recursive: true });
const cell = 512;
const W = 140 + 3 * (cell + 8);
const composites = [];
for (const [i, row] of sheetRows.entries()) {
  for (const [j, buf] of row.cells.entries()) composites.push({ input: buf, raw: { width: cell, height: cell, channels: 3 }, left: 140 + j * (cell + 8), top: i * (cell + 8) });
  composites.push({ input: Buffer.from(`<svg width="140" height="${cell}"><text x="8" y="${cell / 2}" font-family="sans-serif" font-size="22" fill="#e6dcc6">${row.label}</text></svg>`), left: 0, top: i * (cell + 8) });
}
const cw = 380;
const top0 = sheetRows.length * (cell + 8);
for (const [k, c] of cardSheet.entries()) {
  const buf = Buffer.alloc(cw * cw * 3);
  for (let y = 0; y < cw; y++)
    for (let x = 0; x < cw; x++) {
      const sx = Math.floor((x / cw) * CARD), sy = Math.floor((y / cw) * CARD);
      const o = (sy * CARD + sx) * 4;
      const a = c.card.d[o + 3];
      const bg = ((x >> 4) + (y >> 4)) % 2 ? 0.42 : 0.36;
      for (let ch = 0; ch < 3; ch++) buf[(y * cw + x) * 3 + ch] = Math.round(255 * (c.card.d[o + ch] * a + bg * (1 - a)));
    }
  const axp = Math.round(c.attach[0] * cw), ayp = Math.round((1 - c.attach[1]) * cw);
  for (let y = -5; y <= 5; y++)
    for (let x = -5; x <= 5; x++) {
      const px = axp + x, py = ayp + y;
      if (px < 0 || py < 0 || px >= cw || py >= cw || Math.hypot(x, y) > 5) continue;
      buf[(py * cw + px) * 3] = 230; buf[(py * cw + px) * 3 + 1] = 30; buf[(py * cw + px) * 3 + 2] = 30;
    }
  // Small mip (32 x 32), alpha-tested, scaled up with nearest.
  const m = c.mip;
  const ms = 96;
  const mb = Buffer.alloc(ms * ms * 3);
  for (let y = 0; y < ms; y++)
    for (let x = 0; x < ms; x++) {
      const o = (Math.floor((y / ms) * m.h) * m.w + Math.floor((x / ms) * m.w)) * 4;
      const on = m.d[o + 3] > 0.5;
      for (let ch = 0; ch < 3; ch++) mb[(y * ms + x) * 3 + ch] = on ? Math.round(255 * m.d[o + ch]) : 70;
    }
  const left = 8 + (k % 4) * (cw + 8);
  const top = top0 + Math.floor(k / 4) * (cw + 8);
  composites.push({ input: buf, raw: { width: cw, height: cw, channels: 3 }, left, top });
  composites.push({ input: mb, raw: { width: ms, height: ms, channels: 3 }, left: left + cw - ms, top: top + cw - ms });
}
const H = top0 + Math.ceil(cardSheet.length / 4) * (cw + 8);
await sharp({ create: { width: Math.max(W, 8 + 4 * (cw + 8)), height: H, channels: 3, background: '#1d1611' } })
  .composite(composites)
  .png()
  .toFile(`${SHEET}/${DESERT ? 't10-trees-sheet' : JUNGLE ? 't11-trees-sheet' : SAVANNA ? 't12-trees-sheet' : TUNDRA ? 't13-trees-sheet' : MIRE ? 't14-trees-sheet' : ASH ? 't15-trees-sheet' : EMBER ? 't16-trees-sheet' : STONE ? 't17-trees-sheet' : SALT ? 't18-trees-sheet' : 'textures-sheet'}.png`);
console.log(`Saved ${SHEET}/${DESERT ? "t10-trees-sheet" : JUNGLE ? "t11-trees-sheet" : SAVANNA ? "t12-trees-sheet" : TUNDRA ? "t13-trees-sheet" : MIRE ? "t14-trees-sheet" : ASH ? "t15-trees-sheet" : EMBER ? "t16-trees-sheet" : STONE ? "t17-trees-sheet" : SALT ? "t18-trees-sheet" : "textures-sheet"}.png (bark rows: colour 2x2, height, normal; cards with twig base in red and a 32 px mip)`);
