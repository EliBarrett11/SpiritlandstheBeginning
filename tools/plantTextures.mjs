// npm run textures (third part): turns Elliott's grass and plant sheets (art/raw/t3) into alpha cut-out cards.
// Offline only: the game loads the results as they are.
//   plants-colour.bc3   colour (sRGB) + alpha, BC3, 8 layers (grass 0-3, plants 4-7), 512 x 512, all mipmaps
//   plants-normal.bc5   card normal x, y (derived from the colour)
//   plants.json         layout, and per card: name, aspect, base point (u), coverage, average colour
// Also writes docs/shots/step-05b/textures-sheet.png: the rock tiles (from tools/textures.mjs) and every card.
//
// Keying (magenta #FF00FF background):
//  - Background = pixels within a tight colour distance of exact magenta, plus pixels that are nearly magenta AND
//    touch that region (flood fill). Only those are made transparent, so the heather's pink-purple flowers, which
//    sit close to magenta in colour but are enclosed by green stems or simply further from pure magenta, are
//    protected: a pixel must have very low green and be connected to the background to be keyed.
//  - Edge pixels (next to the background) get alpha from their distance to magenta; their colour is un-mixed from
//    the magenta, and any pink cast left (despill) is replaced by the plant's own nearby colour (straw on seed
//    heads, green on blades), never by grey.
//  - Colour is premultiplied when resampled and dilated into transparent areas; mips keep the alpha coverage.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { compress, makeImage, mipChain, toLinear } from './texlib.mjs';
import { cardMips, cardNormal, coverage, encodeNormals, pack, resampleRect } from './cardlib.mjs';
import { key, parts } from './keylib.mjs';

const RAW = 'art/raw/t3';
const OUT = 'public/textures';
const SHEET = 'docs/shots/step-05b';
/** Step 96: the wind-combed grass's tint (over its brightness). */
const STRAW = [1.16, 1.0, 0.6];
const CARD = 512;

const SHEETS = [
  { file: 't3_grass', names: ['grass-green', 'grass-seedhead', 'grass-dry', 'grass-dark'], lenient: [] },
  { file: 't3_plants', names: ['fern', 'buttercup', 'heather', 'yarrow'], lenient: ['heather'] },
  // Step 81 (art/raw/t10, Sunscar): dry desert grass, a thorny grey-green shrub, the pillar succulent, a tumbleweed.
  { file: 't10_desertplants', raw: 'art/raw/t10', names: ['desert-grass', 'thorn-shrub', 'pillar', 'tumbleweed'], lenient: [] },
  // Step 83 (art/raw/t11, Greenwild undergrowth): a nest fern, an elephant-ear, a red torch flower, a leafy shrub.
  { file: 't11_undergrowth', raw: 'art/raw/t11', names: ['nest-fern', 'elephant-ear', 'torch-flower', 'leafy-shrub'], lenient: [], grow: 0 },
  // Step 85 (art/raw/t12, Goldgrass): four tall grasses (golden plume, red drooping, cream windblown, low mixed tuft)
  // and four savanna plants (thorn bush, aloe in flower, yellow-flowered bush, sword-leaf clump).
  { file: 't12_tallgrass', raw: 'art/raw/t12', names: ['gold-plume', 'red-grass', 'cream-grass', 'grass-tuft'], lenient: [], grow: 0, grade: { sat: 1.3, gain: 0.78 } },
  { file: 't12_bushes', raw: 'art/raw/t12', names: ['savanna-thorn', 'aloe', 'yellow-bush', 'sword-leaf'], lenient: [], grow: 0 },
  // Step 86 (art/raw/t13, Frostmoor): four moor grasses (pale tussock, cotton-sedge, rust grass, frosted tuft) and four
  // low tundra plants (crowberry, red bearberry, reindeer lichen, dwarf birch).
  { file: 't13_moorgrass', raw: 'art/raw/t13', names: ['tussock', 'cotton-sedge', 'rust-grass', 'frost-tuft'], lenient: [], grow: 0 },
  { file: 't13_moorplants', raw: 'art/raw/t13', names: ['crowberry', 'bearberry', 'reindeer-lichen', 'dwarf-birch'], lenient: [], grow: 0 },
  // Step 90 (art/raw/t14, Mirefen): four reeds and rushes (plumed reed, bulrush, dead reed, sedge) and four bog plants
  // (arrow-leaf, pitcher plants, marsh marigold, creeping bog plant).
  { file: 't14_reeds', raw: 'art/raw/t14', names: ['plume-reed', 'bulrush', 'dead-reed', 'fen-sedge'], lenient: [], grow: 0, unpink: true },
  { file: 't14_bogplants', raw: 'art/raw/t14', names: ['arrow-leaf', 'pitcher', 'marigold', 'bog-creeper'], lenient: [], grow: 0, unpink: 'cast' },
  // Step 92 (art/raw/t15, Ashlands): four ash grasses (wiry grey-green, scorched, blue-grey seed grass, rust tuft) and four
  // hardy volcanic plants (silver cushion, young fern, ash rosette, flowering ash shrub).
  { file: 't15_ashgrass', raw: 'art/raw/t15', names: ['wire-grass', 'scorched-grass', 'blue-seedgrass', 'rust-tuft'], lenient: [], grow: 0, unpink: true },
  { file: 't15_ashplants', raw: 'art/raw/t15', names: ['ash-cushion', 'ash-fern', 'ash-rosette', 'ash-shrub'], lenient: [], grow: 0 },
  // Step 94 (art/raw/t16, Emberleaf): straw grass, seed grass, russet bracken and golden fern; a red huckleberry bush, a
  // berry shrub, brown mushrooms and red spotted ones.
  { file: 't16_ferngrass', raw: 'art/raw/t16', names: ['straw-grass', 'tan-seedgrass', 'russet-bracken', 'golden-fern'], lenient: [], grow: 0, unpink: 'cast', grade: { sat: 1.12, gain: 0.56, tint: [1.0, 0.94, 0.7] } },
  { file: 't16_autumnplants', raw: 'art/raw/t16', names: ['red-huckleberry', 'berry-shrub', 'brown-caps', 'red-caps'], lenient: [], grow: 0, grade: { sat: 1.0, gain: 0.66 } },
  // Step 96 (art/raw/t17, Stonecrown): heather in bloom, pale heather, faded heather and wind-bent grass (on CYAN, as the
  // purple flowers sit too near magenta); a white cushion flower, golden flowers, a bilberry bush, a rock fern.
  { file: 't17_heather', raw: 'art/raw/t17', names: ['purple-heather', 'mauve-heather', 'old-heather', 'wind-grass'], lenient: [], grow: 0, cyan: true, grade: { sat: 0.8, gain: 0.85 } },
  { file: 't17_alpineplants', raw: 'art/raw/t17', names: ['white-cushion', 'gold-flowers', 'bilberry', 'rock-fern'], lenient: [], grow: 0, grade: { sat: 0.85, gain: 0.8 } },
  // Step 98 (art/raw/t18, Saltshore): four dune grasses; on CYAN: pink beach creeper, a yellow-flowered cushion of fat
  // leaves, a young palm, a silvery shrub.
  { file: 't18_dunegrass', raw: 'art/raw/t18', names: ['dune-grass', 'dune-seedgrass', 'dune-tuft', 'dune-windgrass'], lenient: [], grow: 0, unpink: 'cast', grade: { sat: 1.0, gain: 0.72, tint: [1.0, 1.0, 0.8] } },
  { file: 't18_beachplants', raw: 'art/raw/t18', names: ['beach-creeper', 'yellow-cushion', 'young-palm', 'silver-shrub'], lenient: [], grow: 0, cyan: true, grade: { sat: 0.95, gain: 0.78 } },
];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function loadRaw(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = makeImage(info.width, info.height, 3);
  for (let i = 0; i < img.d.length; i++) img.d[i] = data[i] / 255;
  return img;
}

const manifest = { cardSize: CARD, cards: [], files: {} };
const colourLayers = [], normalLayers = [];
const sheetCards = [];
for (const sheet of SHEETS) {
  const t0 = Date.now();
  const raw = await loadRaw(`${sheet.raw ?? RAW}/${sheet.file}.png`);
  // Step 96: on a cyan sheet red and green change places for the key (cyan becomes magenta) and back after it. The lenient
  // key, so no despill turns the purple flowers to straw; its cyan cast at the edges is still taken out.
  const swapRG = (d, n) => { for (let o = 0; o < d.length; o += n) [d[o], d[o + 1]] = [d[o + 1], d[o]]; };
  if (sheet.cyan) swapRG(raw.d, 3);
  const strict = key(raw, !!sheet.cyan);
  if (sheet.cyan) { swapRG(raw.d, 3); swapRG(strict.img.d, 4); }
  const loose = sheet.lenient.length ? key(raw, true) : strict;
  const despilled = strict.despilled;
  const found = parts(loose.img, sheet.grow ?? 8);
  if (found.length !== 4) throw new Error(`${sheet.file}: found ${found.length} plants, expected 4`);
  for (const [q, { box, own: ownLoose, mask, stray }] of found.entries()) {
    const name = sheet.names[q];
    // The card's own pixels from the strict key, or the lenient one for the heather.
    const src = sheet.lenient.includes(name) ? loose.img : strict.img;
    const own = makeImage(box.w, box.h, 4);
    for (let y = 0; y < box.h; y++)
      for (let x = 0; x < box.w; x++) {
        const so = ((box.y + y) * src.w + box.x + x) * 4, o = (y * box.w + x) * 4;
        for (let k = 0; k < 4; k++) own.d[o + k] = src.d[so + k];
        if (!mask[y * box.w + x]) own.d[o + 3] = 0;
      }
    void ownLoose;
    // Step 96: fine stalks were painted half-mixed with the cyan all through (not only at their edges): turn what is still
    // cyan (green and blue both above red) back to straw. The wind-combed grass, most mixed of all, is
    // re-tinted to a warm straw and toned down (pale straw reads white in full sun).
    if (sheet.cyan)
      for (let i = 0; i < box.w * box.h; i++) {
        const o = i * 4;
        const m = Math.min(own.d[o + 1], own.d[o + 2]) - own.d[o];
        if (m > 0) {
          own.d[o] += m * 0.45;
          own.d[o + 1] -= m * 0.45;
          own.d[o + 2] -= m * 0.95;
        }
        if (name === 'wind-grass') {
          const lum = own.d[o] * 0.3 + own.d[o + 1] * 0.55 + own.d[o + 2] * 0.15;
          for (let k = 0; k < 3; k++) own.d[o + k] = own.d[o + k] * 0.2 + lum * STRAW[k] * 0.72;
        }
      }
    // Optional grade (sRGB, around the pixel's own grey): the savanna's pale tall grass reads white in full sun.
    if (sheet.grade) {
      const { sat, gain, tint = [1, 1, 1] } = sheet.grade;
      for (let i = 0; i < box.w * box.h; i++) {
        const o = i * 4;
        const l = 0.2126 * own.d[o] + 0.7152 * own.d[o + 1] + 0.0722 * own.d[o + 2];
        for (let k = 0; k < 3; k++) own.d[o + k] = Math.min(1, Math.max(0, (l + (own.d[o + k] - l) * sat) * gain * tint[k]));
      }
    }
    // Step 90: feathery reed plumes were painted half-mixed with the magenta all through (not only at their edges): turn
    // any pink cast (red and blue both above green) back to the plume's own purple-brown.
    if (sheet.unpink) {
      for (let i = 0; i < box.w * box.h; i++) {
        const o = i * 4;
        const r = own.d[o], g = own.d[o + 1], b = own.d[o + 2];
        if (r > g && b > g * 0.95) {
          const m = Math.min(r - g, b - g * 0.95);
          own.d[o] = r - m * 0.75;
          own.d[o + 2] = Math.min(b, g * 0.8);
        }
        // (And the plumes, heads and dead straw toned from salmon towards a greyed purple-brown and straw; only the
        // pink cast is taken out of the bog plants' fine creeper stems, so their yellow and red flowers keep colour.)
        if (sheet.unpink === 'cast') continue;
        const r2 = own.d[o], g2 = own.d[o + 1], b2 = own.d[o + 2];
        if (r2 > g2 * 1.05) {
          const l = 0.3 * r2 + 0.55 * g2 + 0.15 * b2;
          own.d[o] = (r2 + (l * 1.08 - r2) * 0.55) * 0.82;
          own.d[o + 1] = (g2 + (l - g2) * 0.55) * 0.82;
          own.d[o + 2] = (b2 + (l * 0.9 - b2) * 0.55) * 0.82;
        }
      }
    }
    // Base point: the middle of the opaque pixels in the bottom 3% of the plant (bases sit on the sheet's
    // quarter edges).
    let sx = 0, sn = 0;
    const rows = Math.max(3, Math.round(box.h * 0.03));
    for (let y = box.h - rows - 4; y < box.h; y++)
      for (let x = 0; x < box.w; x++)
        if (own.d[(y * box.w + x) * 4 + 3] > 0.5) {
          sx += x;
          sn++;
        }
    const baseU = sn ? sx / sn / box.w : 0.5;
    const card = resampleRect(own, { x: 0, y: 0, w: box.w, h: box.h }, CARD);
    const chain = cardMips(card);
    colourLayers.push(chain.map((im) => compress(im, 'bc3')));
    normalLayers.push(encodeNormals(mipChain(cardNormal(chain[0]), 'normal')));
    const avg = [0, 0, 0];
    let aSum = 0;
    for (let i = 0; i < CARD * CARD; i++) {
      const a = card.d[i * 4 + 3];
      for (let k = 0; k < 3; k++) avg[k] += toLinear(card.d[i * 4 + k]) * a;
      aSum += a;
    }
    manifest.cards.push({
      name,
      layer: colourLayers.length - 1,
      aspect: +(box.w / box.h).toFixed(4),
      // Base point in card uv (u right; the base is at v = 0).
      base: [+baseU.toFixed(4), 0],
      sourcePx: [box.x, box.y, box.w, box.h],
      coverage: +coverage(card).toFixed(4),
      avgLinear: avg.map((v) => +(v / aSum).toFixed(5)),
    });
    sheetCards.push({ name, card: chain[0], mip: chain[4], base: baseU, raw: { box, src: raw } });
    console.log(`${name}: ${box.w} x ${box.h} px at (${box.x}, ${box.y}), base u ${baseU.toFixed(3)}, coverage ${coverage(card).toFixed(3)}${stray > 0 ? `, ${stray} stray bits dropped` : ''}`);
  }
  console.log(`${sheet.file}: ${despilled} pixels un-mixed from the magenta, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

mkdirSync(OUT, { recursive: true });
for (const [key, [file, mips, bb, format]] of Object.entries({
  colour: ['plants-colour.bc3', colourLayers, 16, 'bc3'],
  normal: ['plants-normal.bc5', normalLayers, 16, 'bc5'],
})) {
  const { data, levels } = pack(mips, CARD, bb);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[key] = { file, format, size: CARD, layers: mips.length, bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/plants.json`, JSON.stringify(manifest, null, 1));
console.log(`Saved ${OUT}/plants.json`);

// ------------------------------------------------------------------ sheet
// Top: the rock rows from tools/textures.mjs. Below: each card on a grey checker (base point in red) with its
// 32 px mip alpha-tested (thin blades survive), and next to it the card on magenta-free dark ground at 1:1 crop
// of the edge (to judge fringes).
mkdirSync(SHEET, { recursive: true });
const cw = 380;
const composites = [];
let top = 0;
let width = 8 + 4 * (cw + 8);
const rockFile = `${SHEET}/textures-rock.png`;
if (existsSync(rockFile)) {
  const meta = await sharp(rockFile).metadata();
  composites.push({ input: rockFile, left: 0, top: 0 });
  top = meta.height + 8;
  width = Math.max(width, meta.width);
}
for (const [k, c] of sheetCards.entries()) {
  const buf = Buffer.alloc(cw * cw * 3);
  for (let y = 0; y < cw; y++)
    for (let x = 0; x < cw; x++) {
      const o = (Math.floor((y / cw) * CARD) * CARD + Math.floor((x / cw) * CARD)) * 4;
      const a = c.card.d[o + 3];
      const bg = ((x >> 4) + (y >> 4)) % 2 ? 0.42 : 0.36;
      for (let ch = 0; ch < 3; ch++) buf[(y * cw + x) * 3 + ch] = Math.round(255 * (c.card.d[o + ch] * a + bg * (1 - a)));
    }
  const bx = Math.round(c.base * cw);
  for (let y = cw - 10; y < cw; y++)
    for (let x = bx - 5; x <= bx + 5; x++) {
      if (x < 0 || x >= cw) continue;
      buf[(y * cw + x) * 3] = 230; buf[(y * cw + x) * 3 + 1] = 30; buf[(y * cw + x) * 3 + 2] = 30;
    }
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
  const t = top + Math.floor(k / 4) * (cw + 40);
  composites.push({ input: buf, raw: { width: cw, height: cw, channels: 3 }, left, top: t });
  composites.push({ input: mb, raw: { width: ms, height: ms, channels: 3 }, left: left + cw - ms, top: t });
  composites.push({ input: Buffer.from(`<svg width="${cw}" height="32"><text x="4" y="24" font-family="sans-serif" font-size="22" fill="#e6dcc6">${c.name}</text></svg>`), left, top: t + cw });
}
const H = top + 2 * (cw + 40);
await sharp({ create: { width, height: H, channels: 3, background: '#1d1611' } })
  .composite(composites)
  .png()
  .toFile(`${SHEET}/textures-sheet.png`);
console.log(`Saved ${SHEET}/textures-sheet.png (rock rows: colour 2x2, height, normal; cards with base point in red and a 32 px mip)`);
