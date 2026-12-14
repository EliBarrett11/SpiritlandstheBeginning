// npm run textures (last part, step 7b): the Kin's hair locks and feathers (art/raw/t5, cut-outs on magenta) as
// alpha cards, keyed like the plant cards (tools/keylib.mjs: tight background core, colour un-mixed from the magenta
// at the edges, pink fringe replaced by the lock's own nearby colour).
//   unitcards-colour.bc3  colour (sRGB) + alpha, BC3, 8 layers (hair 0-3, feathers 4-7), 512 x 512, all mipmaps
//   unitcards-normal.bc5  card normal x, y
//   unitcards.json        layout, and per card: name, aspect, coverage, average colour
// Also writes docs/shots/step-07b/textures-sheet.png: the T5 tile rows (tools/textures.mjs unit) and every card.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { compress, makeImage, mipChain, toLinear } from './texlib.mjs';
import { cardMips, cardNormal, coverage, encodeNormals, pack, resampleRect } from './cardlib.mjs';
import { key, parts } from './keylib.mjs';

const OUT = 'public/textures';
const SHEET = 'docs/shots/step-07b';
const CARD = 512;
const SHEETS = [
  { file: 'art/raw/t5/t5_hair.png', names: ['hair-straight', 'hair-braid', 'hair-wavy', 'hair-tangled'], grow: 8 },
  { file: 'art/raw/t5/t5_feathers.png', names: ['feather-hawk', 'feather-crow', 'feather-heron', 'feather-down'], grow: 8 },
];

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
  const raw = await loadRaw(sheet.file);
  const { img, despilled } = key(raw, false);
  // Hair and feathers are never pink: wherever red and blue both stand above green, pull them back to green's level
  // (white down and grey hair keep their brightness, brown hair and the heron's blue-grey are untouched).
  let neutralised = 0;
  for (let i = 0; i < img.w * img.h; i++) {
    const o = i * 4;
    const r = img.d[o], g = img.d[o + 1], b = img.d[o + 2];
    const spill = Math.min(r, b) - g;
    if (img.d[o + 3] > 0 && spill > 0.01) {
      img.d[o] = r - spill;
      img.d[o + 2] = b - spill;
      img.d[o + 1] = g + spill * 0.25;
      neutralised++;
    }
  }
  const found = parts(img, sheet.grow, 4);
  if (found.length !== 4) throw new Error(`${sheet.file}: found ${found.length} parts, expected 4`);
  for (const [q, { box, own, stray }] of found.entries()) {
    const name = sheet.names[q];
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
      name, layer: colourLayers.length - 1, aspect: +(box.w / box.h).toFixed(4), sourcePx: [box.x, box.y, box.w, box.h],
      coverage: +coverage(card).toFixed(4), avgLinear: avg.map((v) => +(v / aSum).toFixed(5)),
    });
    sheetCards.push({ name, card: chain[0], mip: chain[4] });
    console.log(`${name}: ${box.w} x ${box.h} px at (${box.x}, ${box.y}), coverage ${coverage(card).toFixed(3)}${stray > 0 ? `, ${stray} stray bits dropped` : ''}`);
  }
  console.log(`${sheet.file}: ${despilled} pixels un-mixed from the magenta, ${neutralised} pink-neutralised, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

mkdirSync(OUT, { recursive: true });
for (const [k, [file, mips, bb, format]] of Object.entries({
  colour: ['unitcards-colour.bc3', colourLayers, 16, 'bc3'],
  normal: ['unitcards-normal.bc5', normalLayers, 16, 'bc5'],
})) {
  const { data, levels } = pack(mips, CARD, bb);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[k] = { file, format, size: CARD, layers: mips.length, bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/unitcards.json`, JSON.stringify(manifest, null, 1));

// Sheet: the tile rows, then each card twice: on a light checker and on dark skin-brown (to judge pink fringes on
// both), with its 32 px mip alpha-tested beside it.
mkdirSync(SHEET, { recursive: true });
const cw = 400;
const composites = [];
let top = 0, width = 8 + 4 * (cw + 8);
const tiles = `${SHEET}/textures-tiles.png`;
if (existsSync(tiles)) {
  const meta = await sharp(tiles).metadata();
  composites.push({ input: tiles, left: 0, top: 0 });
  top = meta.height + 8;
  width = Math.max(width, meta.width);
}
const cardBuf = (c, bgf) => {
  const buf = Buffer.alloc(cw * cw * 3);
  for (let y = 0; y < cw; y++)
    for (let x = 0; x < cw; x++) {
      const o = (Math.floor((y / cw) * CARD) * CARD + Math.floor((x / cw) * CARD)) * 4;
      const a = c.card.d[o + 3];
      const bg = bgf(x, y);
      for (let ch = 0; ch < 3; ch++) buf[(y * cw + x) * 3 + ch] = Math.round(255 * Math.min(1, c.card.d[o + ch] * a + bg[ch] * (1 - a)));
    }
  return buf;
};
for (const [k, c] of sheetCards.entries()) {
  const col = (k % 4) * (cw + 8), row = top + Math.floor(k / 4) * 2 * (cw + 8);
  composites.push({ input: cardBuf(c, (x, y) => { const v = ((x >> 4) + (y >> 4)) % 2 ? 0.72 : 0.62; return [v, v, v]; }), raw: { width: cw, height: cw, channels: 3 }, left: col, top: row });
  composites.push({ input: cardBuf(c, () => [0.23, 0.15, 0.1]), raw: { width: cw, height: cw, channels: 3 }, left: col, top: row + cw + 8 });
  const label = `<svg width="${cw}" height="30"><text x="8" y="22" font-family="sans-serif" font-size="20" fill="#1d1611">${c.name}</text></svg>`;
  composites.push({ input: Buffer.from(label), left: col, top: row });
}
const height = top + 4 * (cw + 8);
await sharp({ create: { width, height, channels: 3, background: '#1d1611' } }).composite(composites).png().toFile(`${SHEET}/textures-sheet.png`);
console.log(`Saved ${SHEET}/textures-sheet.png (T5 tiles; each card on a light checker and on dark brown)`);
