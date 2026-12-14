// Shared helpers for alpha cut-out cards (tree foliage, grass and plants) and texture-array packing.
import { blur, compress, makeImage, normalMap, toLinear, toSrgb } from './texlib.mjs';

export function toPngBuf(img, chs, map = (v) => v) {
  const buf = Buffer.alloc(img.w * img.h * 3);
  for (let i = 0; i < img.w * img.h; i++)
    for (let k = 0; k < 3; k++) buf[i * 3 + k] = Math.min(255, Math.max(0, Math.round(map(img.d[i * img.c + chs[k]]) * 255)));
  return buf;
}

export function encodeNormals(chain) {
  return chain.map((img) => {
    const enc = makeImage(img.w, img.h, 2);
    for (let i = 0; i < img.w * img.h; i++) {
      enc.d[i * 2] = img.d[i * 3] * 0.5 + 0.5;
      enc.d[i * 2 + 1] = img.d[i * 3 + 1] * 0.5 + 0.5;
    }
    return compress(enc, 'bc5', [0, 1]);
  });
}

export function pack(perLayer, size, blockBytes) {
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

/** Area-resamples a rectangle of an RGBA image to size x size (premultiplied averaging). */
export function resampleRect(img, r, size) {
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
          wsum += wgt;
          if (!(al > 0)) continue; // transparent pixels add nothing (their colour may be undefined)
          c0 += toLinear(img.d[o]) * al * wgt; c1 += toLinear(img.d[o + 1]) * al * wgt; c2 += toLinear(img.d[o + 2]) * al * wgt;
          a += al * wgt;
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
export function dilateColour(img) {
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
export function coverage(img, cut = 0.5, scale = 1) {
  let n = 0;
  for (let i = 0; i < img.w * img.h; i++) if (Math.min(1, img.d[i * 4 + 3] * scale) > cut) n++;
  return n / (img.w * img.h);
}

/**
 * Mip chain for a card: colour averaged weighted by alpha (in linear light), alpha averaged, then each level's
 * alpha is scaled so the share of pixels passing the 0.5 cut-off matches the full-size card's. Thin needles
 * stay visible far away instead of thinning out to nothing. Colour is dilated into the transparent parts.
 */
export function cardMips(img) {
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
export function cardNormal(card) {
  const hImg = makeImage(card.w, card.h, 1);
  for (let i = 0; i < card.w * card.h; i++) {
    const l = 0.2126 * card.d[i * 4] + 0.7152 * card.d[i * 4 + 1] + 0.0722 * card.d[i * 4 + 2];
    hImg.d[i] = l * 0.5 + card.d[i * 4 + 3] * 0.5;
  }
  return normalMap(blur(hImg, 1.4, false), 0, 2.5);
}

