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

const RAW = 'art/raw/t2';
const OUT = 'public/textures';
const SHEET = process.env.SHEET_DIR || 'docs/shots/step-05a';
const BARK = 1024;
const CARD = 512;

const BARKS = [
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

function toPngBuf(img, chs, map = (v) => v) {
  const buf = Buffer.alloc(img.w * img.h * 3);
  for (let i = 0; i < img.w * img.h; i++)
    for (let k = 0; k < 3; k++) buf[i * 3 + k] = Math.min(255, Math.max(0, Math.round(map(img.d[i * img.c + chs[k]]) * 255)));
  return buf;
}

function encodeNormals(chain) {
  return chain.map((img) => {
    const enc = makeImage(img.w, img.h, 2);
    for (let i = 0; i < img.w * img.h; i++) {
      enc.d[i * 2] = img.d[i * 3] * 0.5 + 0.5;
      enc.d[i * 2 + 1] = img.d[i * 3 + 1] * 0.5 + 0.5;
    }
    return compress(enc, 'bc5', [0, 1]);
  });
}

function pack(perLayer, size, blockBytes) {
  const levels = [];
  const chunks = [];
  let offset = 0;
  for (let lvl = 0; lvl < perLayer[0].length; lvl++) {
    const s = Math.max(1, size >> lvl);
    const bytes = Math.ceil(s / 4) * Math.ceil(s / 4) * blockBytes;
    levels.push({ size: s, offset, bytesPerLayer: bytes });
    for (const layer of perLayer) {
      if (layer[lvl].length !== bytes) throw new Error('bad block count');
      chunks.push(layer[lvl]);
      offset += bytes;
    }
  }
  return { data: Buffer.concat(chunks), levels };
}

const manifest = { barkSize: BARK, cardSize: CARD, barks: [], cards: [], files: {} };
const sheetRows = [];

// ------------------------------------------------------------------ bark
const barkColour = [], barkNormal = [], barkSurface = [];
for (const [li, b] of BARKS.entries()) {
  const t0 = Date.now();
  const colour = await loadRaw(`${RAW}/t2_${b.name}bark.png`, BARK);
  const hRgb = await loadRaw(`${RAW}/t2_${b.name}bark_height.png`, BARK);
  const work = makeImage(BARK, BARK, 4);
  for (let i = 0; i < BARK * BARK; i++) {
    for (let k = 0; k < 3; k++) work.d[i * 4 + k] = colour.d[i * 3 + k];
    work.d[i * 4 + 3] = hRgb.d[i * 3];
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

/** Area-resamples a rectangle of an RGBA image to size x size (premultiplied averaging). */
function resampleRect(img, r, size) {
  const out = makeImage(size, size, 4);
  const sx = r.w / size, sy = r.h / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const ax = r.x + x * sx, bx = ax + sx, ay = r.y + y * sy, by = ay + sy;
      let c0 = 0, c1 = 0, c2 = 0, a = 0, wsum = 0;
      for (let py = Math.floor(ay); py < Math.ceil(by); py++)
        for (let px = Math.floor(ax); px < Math.ceil(bx); px++) {
          const wx = Math.min(bx, px + 1) - Math.max(ax, px);
          const wy = Math.min(by, py + 1) - Math.max(ay, py);
          const wgt = Math.max(0, wx) * Math.max(0, wy);
          if (wgt <= 0) continue;
          const o = (Math.min(img.h - 1, py) * img.w + Math.min(img.w - 1, px)) * 4;
          const al = img.d[o + 3];
          c0 += toLinear(img.d[o]) * al * wgt; c1 += toLinear(img.d[o + 1]) * al * wgt; c2 += toLinear(img.d[o + 2]) * al * wgt;
          a += al * wgt;
          wsum += wgt;
        }
      const o = (y * size + x) * 4;
      out.d[o + 3] = a / wsum;
      out.d[o] = a > 1e-6 ? toSrgb(c0 / a) : 0;
      out.d[o + 1] = a > 1e-6 ? toSrgb(c1 / a) : 0;
      out.d[o + 2] = a > 1e-6 ? toSrgb(c2 / a) : 0;
    }
  return out;
}

/**
 * Fills the colour of (nearly) transparent pixels from the nearest opaque ones (push-pull), so filtering and
 * mipmaps never pull in black or magenta at the card's edges.
 */
function dilateColour(img) {
  const levels = [img];
  // Pull: premultiplied averages down to 1 x 1.
  let cur = img;
  while (cur.w > 1) {
    const w = cur.w >> 1, h = cur.h >> 1;
    const nx = makeImage(w, h, 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let c0 = 0, c1 = 0, c2 = 0, a = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const o = ((2 * y + dy) * cur.w + 2 * x + dx) * 4;
          const wa = cur.d[o + 3] > 0.02 ? 1 : 0;
          c0 += cur.d[o] * wa; c1 += cur.d[o + 1] * wa; c2 += cur.d[o + 2] * wa; a += wa;
        }
        const o = (y * w + x) * 4;
        if (a > 0) { nx.d[o] = c0 / a; nx.d[o + 1] = c1 / a; nx.d[o + 2] = c2 / a; nx.d[o + 3] = 1; }
      }
    levels.push(nx);
    cur = nx;
  }
  // Push: each transparent pixel takes the colour of its parent.
  for (let l = levels.length - 2; l >= 0; l--) {
    const im = levels[l], par = levels[l + 1];
    for (let y = 0; y < im.h; y++)
      for (let x = 0; x < im.w; x++) {
        const o = (y * im.w + x) * 4;
        if (im.d[o + 3] > 0.02 && l === 0) continue;
        if (l > 0 && im.d[o + 3] > 0) continue;
        const po = ((y >> 1) * par.w + (x >> 1)) * 4;
        im.d[o] = par.d[po]; im.d[o + 1] = par.d[po + 1]; im.d[o + 2] = par.d[po + 2];
        if (l > 0) im.d[o + 3] = 1;
      }
  }
  return img;
}

/** Fraction of pixels whose alpha passes the cut-off (what alpha testing / alpha-to-coverage keeps). */
function coverage(img, cut = 0.5, scale = 1) {
  let n = 0;
  for (let i = 0; i < img.w * img.h; i++) if (Math.min(1, img.d[i * 4 + 3] * scale) > cut) n++;
  return n / (img.w * img.h);
}

/**
 * Mip chain for a card: colour averaged weighted by alpha (in linear light), alpha averaged, then each level's
 * alpha is scaled so the share of pixels passing the 0.5 cut-off matches the full-size card's. Thin needles
 * stay visible far away instead of thinning out to nothing. Colour is dilated into the transparent parts.
 */
function cardMips(img) {
  const target = coverage(img);
  const chain = [dilateColour(img)];
  while (chain[chain.length - 1].w > 1) {
    const src = chain[chain.length - 1];
    const w = src.w >> 1, h = src.h >> 1;
    const out = makeImage(w, h, 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let c0 = 0, c1 = 0, c2 = 0, a = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const o = ((2 * y + dy) * src.w + 2 * x + dx) * 4;
          const al = Math.max(src.d[o + 3], 1e-3);
          c0 += toLinear(src.d[o]) * al; c1 += toLinear(src.d[o + 1]) * al; c2 += toLinear(src.d[o + 2]) * al;
          a += al;
        }
        const o = (y * w + x) * 4;
        out.d[o] = toSrgb(c0 / a); out.d[o + 1] = toSrgb(c1 / a); out.d[o + 2] = toSrgb(c2 / a);
        out.d[o + 3] = a / 4;
      }
    if (w >= 4) {
      let lo = 0.5, hi = 8;
      for (let it = 0; it < 22; it++) {
        const m = (lo + hi) / 2;
        if (coverage(out, 0.5, m) < target) lo = m;
        else hi = m;
      }
      const s = (lo + hi) / 2;
      for (let i = 0; i < w * h; i++) out.d[i * 4 + 3] = Math.min(1, out.d[i * 4 + 3] * s);
    }
    chain.push(out);
  }
  return chain;
}

/** Card normal map: height from brightness (veins and needles stand out a little), bent by the alpha edge. */
function cardNormal(card) {
  const hImg = makeImage(card.w, card.h, 1);
  for (let i = 0; i < card.w * card.h; i++) {
    const l = 0.2126 * card.d[i * 4] + 0.7152 * card.d[i * 4 + 1] + 0.0722 * card.d[i * 4 + 2];
    hImg.d[i] = l * 0.5 + card.d[i * 4 + 3] * 0.5;
  }
  return normalMap(blur(hImg, 1.4, false), 0, 2.5);
}

const foliageColour = [], foliageNormal = [];
const cardSheet = [];
for (const [si, species] of ['pine', 'birch'].entries()) {
  const t0 = Date.now();
  const raw = await loadRaw(`${RAW}/t2_${species}foliage.png`);
  const keyed = keyMagenta(raw);
  if (species === 'pine') for (const spot of HATCH) soften(keyed, spot);
  const hw = raw.w >> 1, hh = raw.h >> 1;
  for (let q = 0; q < 4; q++) {
    const qx = (q % 2) * hw, qy = (q >> 1) * hh;
    const r = bounds(keyed, qx, qy, hw, hh);
    // Attach point: the twig base, the opaque pixel furthest down (sprays hang their stems down-left or down).
    let best = -Infinity, ax = 0, ay = 0;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        if (keyed.d[(y * keyed.w + x) * 4 + 3] < 0.6) continue;
        const score = y - (species === 'pine' ? 0.35 : 0.02) * x;
        if (score > best) { best = score; ax = x; ay = y; }
      }
    const card = resampleRect(keyed, r, CARD);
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
const files = {
  barkColour: ['bark-colour.bc1', barkColour, BARK, 8, 'bc1'],
  barkNormal: ['bark-normal.bc5', barkNormal, BARK, 16, 'bc5'],
  barkSurface: ['bark-surface.bc5', barkSurface, BARK, 16, 'bc5'],
  foliageColour: ['foliage-colour.bc3', foliageColour, CARD, 16, 'bc3'],
  foliageNormal: ['foliage-normal.bc5', foliageNormal, CARD, 16, 'bc5'],
};
for (const [key, [file, mips, size, bb, format]] of Object.entries(files)) {
  const { data, levels } = pack(mips, size, bb);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[key] = { file, format, size, layers: mips.length, bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/trees.json`, JSON.stringify(manifest, null, 1));
console.log(`Saved ${OUT}/trees.json`);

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
const H = top0 + 2 * (cw + 8);
await sharp({ create: { width: Math.max(W, 8 + 4 * (cw + 8)), height: H, channels: 3, background: '#1d1611' } })
  .composite(composites)
  .png()
  .toFile(`${SHEET}/textures-sheet.png`);
console.log(`Saved ${SHEET}/textures-sheet.png (bark rows: colour 2x2, height, normal; cards with twig base in red and a 32 px mip)`);
