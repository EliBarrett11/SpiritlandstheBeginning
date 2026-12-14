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
import { cardMips, cardNormal, coverage, dilateColour, encodeNormals, pack, resampleRect } from './cardlib.mjs';

const RAW = 'art/raw/t3';
const OUT = 'public/textures';
const SHEET = 'docs/shots/step-05b';
const CARD = 512;

const SHEETS = [
  { file: 't3_grass', names: ['grass-green', 'grass-seedhead', 'grass-dry', 'grass-dark'], lenient: [] },
  { file: 't3_plants', names: ['fern', 'buttercup', 'heather', 'yarrow'], lenient: ['heather'] },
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

/** Distance of a colour from exact magenta (1, 0, 1), 0..sqrt(3). */
const magDist = (r, g, b) => Math.hypot(1 - r, g, 1 - b);

/**
 * Keys the magenta out (see the header) with a matte against the known background colour M = (1, 0, 1):
 *  1. Background core: pixels within a tight distance of exact magenta (alpha 0).
 *  2. Confident plant pixels. Strict mode (grass, fern, buttercup, yarrow): never pink. Lenient mode (heather
 *     only): also pink pixels well inside the plant (no background within 3 px), so the florets are kept. Their colour is pushed out (dilated) so every pixel knows its local plant colour F.
 *  3. Every other pixel c is a mix a F + (1 - a) M: a = (c - M).(F - M) / |F - M|^2. A pink heather floret next
 *     to other florets has F = pink, so it stays opaque; a blade fringe has F = green and is un-mixed.
 *  4. Colour = (c - (1 - a) M) / a, and whatever pink cast is left is replaced by F (despill to the plant's own
 *     straw or green, never grey).
 */
function key(src, lenient) {
  const { w, h } = src;
  const n = w * h;
  const CORE = 0.16;
  const core = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (magDist(src.d[i * 3], src.d[i * 3 + 1], src.d[i * 3 + 2]) < CORE) core[i] = 1;
  // Distance (chessboard, up to 4) to the background core.
  const near = new Uint8Array(n).fill(9);
  for (let i = 0; i < n; i++) if (core[i]) near[i] = 0;
  for (let pass = 0; pass < 4; pass++)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (near[i] <= pass) continue;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && near[yy * w + xx] === pass) near[i] = Math.min(near[i], pass + 1);
          }
      }
  const conf = makeImage(w, h, 4);
  for (let i = 0; i < n; i++) {
    const r = src.d[i * 3], g = src.d[i * 3 + 1], b = src.d[i * 3 + 2];
    const d = magDist(r, g, b);
    const magish = Math.min(r, b) - g > 0.25 && d < 0.7;
    // Strict (every card but the heather): a pink pixel is never trusted as plant colour. Lenient (heather): pink
    // well inside the plant is trusted, so the florets keep their colour.
    const pink = Math.min(r, b) - g > 0.08;
    const trusted = lenient ? d > 0.85 || (near[i] > 3 && !magish) || (near[i] > 3 && d > 0.45) : !pink && (d > 0.5 || near[i] > 2);
    if (trusted) {
      conf.d[i * 4] = r; conf.d[i * 4 + 1] = g; conf.d[i * 4 + 2] = b; conf.d[i * 4 + 3] = 1;
    }
  }
  dilateColour(conf);
  const out = makeImage(w, h, 4);
  let unmixed = 0;
  for (let i = 0; i < n; i++) {
    const r = src.d[i * 3], g = src.d[i * 3 + 1], b = src.d[i * 3 + 2];
    if (core[i]) continue; // transparent (colour filled by the dilation later)
    const Fr = conf.d[i * 4], Fg = conf.d[i * 4 + 1], Fb = conf.d[i * 4 + 2];
    const er = Fr - 1, eg = Fg, eb = Fb - 1;
    const len2 = Math.max(1e-4, er * er + eg * eg + eb * eb);
    let a = ((r - 1) * er + g * eg + (b - 1) * eb) / len2;
    a = Math.min(1, Math.max(0, a));
    if (a < 0.999) unmixed++;
    writeEdge(out, conf, i, r, g, b, a);
  }
  if (!lenient) {
    // Final hue despill: a pink cast (blue above green) is turned to straw (blue below green) and red is capped,
    // so seed heads and blade tips read straw or brown, not pink. Near-white (yarrow) is left alone.
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const r = out.d[o], g = out.d[o + 1], b = out.d[o + 2];
      if (b > g + 0.03 && g < 0.8) {
        out.d[o + 2] = g * 0.82;
        out.d[o] = Math.min(r, g * 1.4 + 0.06);
      }
    }
  }
  return { img: out, despilled: unmixed };
}

/** Un-mixes the magenta from a pixel with alpha a and replaces any pink cast left with the local plant colour. */
function writeEdge(out, F, i, r, g, b, a) {
  let fr = r, fg = g, fb = b;
  if (a > 0.02) {
    fr = (r - (1 - a)) / a;
    fg = g / a;
    fb = (b - (1 - a)) / a;
  }
  fr = Math.min(1, Math.max(0, fr));
  fg = Math.min(1, Math.max(0, fg));
  fb = Math.min(1, Math.max(0, fb));
  const ir = F.d[i * 4], ig = F.d[i * 4 + 1], ib = F.d[i * 4 + 2];
  // Pink cast beyond what the local plant colour has -> that plant colour, keeping the pixel's brightness.
  const spill = Math.max(0, Math.min(fr, fb) - fg - Math.max(0, Math.min(ir, ib) - ig));
  const t = Math.min(1, spill * 6);
  const lum = 0.2126 * fr + 0.7152 * fg + 0.0722 * fb;
  const ilum = Math.max(0.03, 0.2126 * ir + 0.7152 * ig + 0.0722 * ib);
  const k = Math.min(2, lum / ilum);
  out.d[i * 4] = fr * (1 - t) + ir * k * t;
  out.d[i * 4 + 1] = fg * (1 - t) + ig * k * t;
  out.d[i * 4 + 2] = fb * (1 - t) + ib * k * t;
  out.d[i * 4 + 3] = a < 0.04 ? 0 : a;
}

/**
 * Splits a keyed sheet into its plants by connected parts: the opaque mask is grown by `grow` px (so the thin
 * blades of one clump join up), labelled, and the 4 largest parts kept. Returns their bounding boxes (of the
 * real, ungrown pixels), in reading order.
 */
function parts(img, grow) {
  const { w, h } = img;
  const f = 4; // work at 1/4 size
  const sw = Math.ceil(w / f), sh = Math.ceil(h / f);
  const m = new Uint8Array(sw * sh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (img.d[(y * w + x) * 4 + 3] > 0.3) m[((y / f) | 0) * sw + ((x / f) | 0)] = 1;
  const g = Math.ceil(grow / f);
  const grown = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      if (!m[y * sw + x]) continue;
      for (let dy = -g; dy <= g; dy++)
        for (let dx = -g; dx <= g; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < sw && yy < sh && dx * dx + dy * dy <= g * g) grown[yy * sw + xx] = 1;
        }
    }
  const label = new Int32Array(sw * sh).fill(-1);
  const comps = [];
  for (let s = 0; s < sw * sh; s++) {
    if (!grown[s] || label[s] >= 0) continue;
    const id = comps.length;
    const c = { id, size: 0, x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    const st = [s];
    label[s] = id;
    while (st.length) {
      const i = st.pop();
      const x = i % sw, y = (i / sw) | 0;
      if (m[i]) {
        c.size++;
        c.x0 = Math.min(c.x0, x); c.y0 = Math.min(c.y0, y); c.x1 = Math.max(c.x1, x); c.y1 = Math.max(c.y1, y);
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= sw || yy >= sh) continue;
        const j = yy * sw + xx;
        if (grown[j] && label[j] < 0) {
          label[j] = id;
          st.push(j);
        }
      }
    }
    comps.push(c);
  }
  const big = comps.sort((a, b) => b.size - a.size).slice(0, 4);
  // Full-resolution tight bounds of each part's own pixels.
  const boxes = big.map((c) => {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = c.y0 * f; y < Math.min(h, (c.y1 + 1) * f); y++)
      for (let x = c.x0 * f; x < Math.min(w, (c.x1 + 1) * f); x++) {
        if (img.d[(y * w + x) * 4 + 3] <= 0.05) continue;
        const l = label[((y / f) | 0) * sw + ((x / f) | 0)];
        if (l !== c.id) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    const M = 4;
    x0 = Math.max(0, x0 - M); y0 = Math.max(0, y0 - M);
    x1 = Math.min(w - 1, x1 + M); y1 = Math.min(h - 1, y1 + M);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, id: c.id, small: comps.length - 4 };
  });
  // Reading order: rows (by centre y), then x.
  boxes.sort((a, b) => (Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) > h / 4 ? a.y + a.h / 2 - (b.y + b.h / 2) : a.x - b.x));
  // Clear pixels of other parts (stray bits of a neighbour) inside each box: a card shows only its own plant.
  return boxes.map((b) => {
    const own = makeImage(b.w, b.h, 4);
    const mask = new Uint8Array(b.w * b.h);
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++) {
        const sx = b.x + x, sy = b.y + y;
        const so = (sy * w + sx) * 4, o = (y * b.w + x) * 4;
        const mine = label[((sy / f) | 0) * sw + ((sx / f) | 0)] === b.id;
        for (let k = 0; k < 3; k++) own.d[o + k] = img.d[so + k];
        own.d[o + 3] = mine ? img.d[so + 3] : 0;
        mask[y * b.w + x] = mine ? 1 : 0;
      }
    return { box: b, own, mask, stray: b.small };
  });
}

const manifest = { cardSize: CARD, cards: [], files: {} };
const colourLayers = [], normalLayers = [];
const sheetCards = [];
for (const sheet of SHEETS) {
  const t0 = Date.now();
  const raw = await loadRaw(`${RAW}/${sheet.file}.png`);
  const strict = key(raw, false);
  const loose = sheet.lenient.length ? key(raw, true) : strict;
  const despilled = strict.despilled;
  const found = parts(loose.img, 8);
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
