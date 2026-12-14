// Magenta-screen keying, shared by the plant cards (step 5b) and the Kin's hair and feathers (step 7b).
// See tools/plantTextures.mjs for how the key works.
import { makeImage } from './texlib.mjs';
import { dilateColour } from './cardlib.mjs';

/** Distance of a colour from exact magenta (1, 0, 1), 0..sqrt(3). */
export const magDist = (r, g, b) => Math.hypot(1 - r, g, 1 - b);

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
export function key(src, lenient) {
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
export function writeEdge(out, F, i, r, g, b, a) {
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
export function parts(img, grow, count = 4) {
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
  const big = comps.sort((a, b) => b.size - a.size).slice(0, count);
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
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, id: c.id, small: comps.length - count };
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

