// Pure image helpers for tools/textures.mjs: float images, seamless tiling, normal maps, mipmaps, BC1/BC4/BC5 encoding.
// An image is { w, h, c, d: Float32Array } with values 0..1, row-major, c channels interleaved.

export function makeImage(w, h, c) {
  return { w, h, c, d: new Float32Array(w * h * c) };
}

const wrap = (i, n) => ((i % n) + n) % n;

/** sRGB <-> linear (per channel, 0..1). */
export const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Separable Gaussian blur with wrap-around (for tiling images) or clamp. */
export function blur(img, sigma, wrapEdges = true) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const { w, h, c } = img;
  const idx = (x, n) => (wrapEdges ? wrap(x, n) : Math.min(n - 1, Math.max(0, x)));
  const tmp = makeImage(w, h, c);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let ch = 0; ch < c; ch++) {
        let s = 0;
        for (let i = -r; i <= r; i++) s += k[i + r] * img.d[(y * w + idx(x + i, w)) * c + ch];
        tmp.d[(y * w + x) * c + ch] = s;
      }
  const out = makeImage(w, h, c);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let ch = 0; ch < c; ch++) {
        let s = 0;
        for (let i = -r; i <= r; i++) s += k[i + r] * tmp.d[(idx(y + i, h) * w + x) * c + ch];
        out.d[(y * w + x) * c + ch] = s;
      }
  return out;
}

/** Stretches one channel so its 1st..99th percentiles map to 0..1. */
export function normalise(img, ch = 0) {
  const vals = [];
  for (let i = ch; i < img.d.length; i += img.c * 7) vals.push(img.d[i]);
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * 0.01)];
  const hi = vals[Math.floor(vals.length * 0.99)];
  for (let i = ch; i < img.d.length; i += img.c) img.d[i] = Math.min(1, Math.max(0, (img.d[i] - lo) / Math.max(1e-6, hi - lo)));
}

/** Smooth value noise (not periodic: only used where the seam weights are 1 or between). */
function vnoise(x, y, seed) {
  const h = (i, j) => {
    let v = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ seed;
    v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
    v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy - 0.5;
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Makes an image tile seamlessly. Two passes (horizontal, then vertical). Each blends the image with a copy
 * rolled by half its size: the rolled copy shows near the tile edges (where it wraps continuously), the
 * original in the middle (where the rolled copy has its own seam). The switch-over line wanders (noise) and
 * follows the height channel (higher wins), so it reads as natural overlap rather than a cross-fade.
 * The same weights apply to every channel, so colour and height stay aligned.
 */
/**
 * opts (step 6b, for textures with a grain): sharp = switch between the two copies over a narrow band instead of
 * averaging them (averaging washes out straws and rods into a light band); across = [x, y] noise scale in pixels
 * across each seam, so the switch line wanders per straw column (thatch) or per rod row (wattle, rope).
 */
export function makeSeamless(img, heightCh, seed = 1, heightAware = 1, opts = {}) {
  let cur = img;
  // opts.axes: which seams to make (0 left/right, 1 top/bottom; default both).
  for (const axis of opts.axes ?? [0, 1]) {
    const { w, h, c } = cur;
    const out = makeImage(w, h, c);
    const n = axis === 0 ? w : h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = axis === 0 ? x : y;
        const q = axis === 0 ? y : x;
        const e = Math.min(p, n - p) / (n / 2); // 0 at the tile edge, 1 in the middle
        const across = opts.across ? opts.across[axis] : 0;
        const jag = across ? (vnoise(q / across, p / 400, seed + 31 + axis) - 0.5) * 0.5 : 0;
        const wv = smoothstep(0.12, 0.45, e + vnoise(q / 60, p / 60, seed + axis) * 0.16 + vnoise(q / 17, p / 17, seed + 7) * 0.05 + jag);
        const ox = axis === 0 ? wrap(x + w / 2, w) : x;
        const oy = axis === 0 ? y : wrap(y + h / 2, h);
        const i0 = (y * w + x) * c;
        const i1 = (oy * w + ox) * c;
        // Height-aware: in the switch-over zone the higher of the two samples tends to win.
        const dh = cur.d[i0 + heightCh] - cur.d[i1 + heightCh];
        const k = Math.min(1, Math.max(0, wv + dh * 4 * wv * (1 - wv) * 1.2 * heightAware));
        // sharp: true, or per seam [left/right, top/bottom] (sharp only where the seam runs along the grain).
        const sharp = Array.isArray(opts.sharp) ? opts.sharp[axis] : opts.sharp;
        const a = sharp ? smoothstep(0.42, 0.58, k) : smoothstep(0.25, 0.75, k);
        for (let ch = 0; ch < c; ch++) out.d[i0 + ch] = cur.d[i1 + ch] * (1 - a) + cur.d[i0 + ch] * a;
      }
    }
    cur = out;
  }
  return cur;
}

/**
 * Removes large-scale tone variation (lighting falloff, patches) so tiles do not show a repeating bright/dark
 * pattern: each channel is divided by a heavy blur of itself and scaled back to its mean. The game adds its own
 * large-scale variation.
 */
export function flattenTone(img, chs, sigma) {
  const sub = makeImage(img.w, img.h, chs.length);
  for (let i = 0; i < img.w * img.h; i++) chs.forEach((ch, k) => (sub.d[i * chs.length + k] = img.d[i * img.c + ch]));
  // Downsample 8x before blurring (fast), then sample bilinearly.
  const f = 8;
  const sw = img.w / f, sh = img.h / f;
  const small = makeImage(sw, sh, chs.length);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++)
      for (let k = 0; k < chs.length; k++) {
        let s = 0;
        for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += sub.d[((y * f + dy) * img.w + x * f + dx) * chs.length + k];
        small.d[(y * sw + x) * chs.length + k] = s / (f * f);
      }
  const low = blur(small, sigma / f, false);
  const mean = chs.map((_, k) => {
    let s = 0;
    for (let i = 0; i < sw * sh; i++) s += low.d[i * chs.length + k];
    return s / (sw * sh);
  });
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const fx = Math.min(sw - 1.001, Math.max(0, x / f - 0.5)), fy = Math.min(sh - 1.001, Math.max(0, y / f - 0.5));
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      chs.forEach((ch, k) => {
        const L = (xx, yy) => low.d[(yy * sw + xx) * chs.length + k];
        const v = L(ix, iy) * (1 - tx) * (1 - ty) + L(ix + 1, iy) * tx * (1 - ty) + L(ix, iy + 1) * (1 - tx) * ty + L(ix + 1, iy + 1) * tx * ty;
        const o = (y * img.w + x) * img.c + ch;
        img.d[o] = Math.min(1, Math.max(0, (img.d[o] * mean[k]) / Math.max(0.02, v)));
      });
    }
}

/** Tangent-space normal map (x, y, z in -1..1) from a tiling height channel; strength = relief / pixel size. */
export function normalMap(img, heightCh, strength) {
  const { w, h, c } = img;
  const out = makeImage(w, h, 3);
  const H = (x, y) => img.d[(wrap(y, h) * w + wrap(x, w)) * c + heightCh];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Sobel; image rows go down, texture v goes up, so dh/dv = -(dh/drow).
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
      const dy = -(H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8;
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 3;
      out.d[o] = nx / l;
      out.d[o + 1] = ny / l;
      out.d[o + 2] = nz / l;
    }
  return out;
}

/** Wrap-aware 2x box downsample. mode: 'linear' (plain average), 'srgb' (average in linear light), 'normal' (renormalise). */
export function downsample(img, mode) {
  const w = img.w >> 1, h = img.h >> 1, c = img.c;
  const out = makeImage(w, h, c);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let ch = 0; ch < c; ch++) {
        let s = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const v = img.d[((2 * y + dy) * img.w + 2 * x + dx) * c + ch];
          s += mode === 'srgb' && ch < 3 ? toLinear(v) : v;
        }
        s /= 4;
        out.d[(y * w + x) * c + ch] = mode === 'srgb' && ch < 3 ? toSrgb(s) : s;
      }
  if (mode === 'normal')
    for (let i = 0; i < w * h; i++) {
      const l = Math.hypot(out.d[i * 3], out.d[i * 3 + 1], out.d[i * 3 + 2]) || 1;
      for (let ch = 0; ch < 3; ch++) out.d[i * 3 + ch] /= l;
    }
  return out;
}

export function mipChain(img, mode) {
  const chain = [img];
  while (chain[chain.length - 1].w > 1) chain.push(downsample(chain[chain.length - 1], mode));
  return chain;
}

// ---------------------------------------------------------------- block compression

const q8 = (v) => Math.min(255, Math.max(0, Math.round(v * 255)));

/** Reads a 4x4 block (clamped for mips smaller than 4) of channels chs as 0..255 values. */
function block(img, bx, by, chs) {
  const px = [];
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const sx = Math.min(img.w - 1, bx * 4 + x), sy = Math.min(img.h - 1, by * 4 + y);
      const o = (sy * img.w + sx) * img.c;
      px.push(chs.map((ch) => q8(img.d[o + ch])));
    }
  return px;
}

const to565 = (r, g, b) => ((Math.round((r * 31) / 255) << 11) | (Math.round((g * 63) / 255) << 5) | Math.round((b * 31) / 255)) >>> 0;
const from565 = (c) => [(((c >> 11) & 31) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31];

/** BC1 (4-colour mode): principal-axis endpoints, then one least-squares refinement. 8 bytes per block. */
function encodeBC1Block(px, out, o) {
  // Mean and principal axis (power iteration on the covariance).
  const mean = [0, 0, 0];
  for (const p of px) for (let k = 0; k < 3; k++) mean[k] += p[k] / 16;
  const cov = [0, 0, 0, 0, 0, 0];
  for (const p of px) {
    const d = [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]];
    cov[0] += d[0] * d[0]; cov[1] += d[0] * d[1]; cov[2] += d[0] * d[2];
    cov[3] += d[1] * d[1]; cov[4] += d[1] * d[2]; cov[5] += d[2] * d[2];
  }
  let ax = [1, 1, 1];
  for (let it = 0; it < 6; it++) {
    const n = [cov[0] * ax[0] + cov[1] * ax[1] + cov[2] * ax[2], cov[1] * ax[0] + cov[3] * ax[1] + cov[4] * ax[2], cov[2] * ax[0] + cov[4] * ax[1] + cov[5] * ax[2]];
    const l = Math.hypot(...n);
    if (l < 1e-9) break;
    ax = n.map((v) => v / l);
  }
  let lo = Infinity, hi = -Infinity;
  for (const p of px) {
    const t = (p[0] - mean[0]) * ax[0] + (p[1] - mean[1]) * ax[1] + (p[2] - mean[2]) * ax[2];
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  let e0 = mean.map((m, k) => m + ax[k] * hi);
  let e1 = mean.map((m, k) => m + ax[k] * lo);
  const W = [0, 1, 1 / 3, 2 / 3]; // index -> weight of e1 (index 0 = e0, 1 = e1, 2 = 2/3 e0 + 1/3 e1, 3 = 1/3 e0 + 2/3 e1)
  let idx = new Array(16).fill(0);
  for (let pass = 0; pass < 2; pass++) {
    const c0 = to565(...e0.map((v) => Math.min(255, Math.max(0, v))));
    const c1 = to565(...e1.map((v) => Math.min(255, Math.max(0, v))));
    let a = c0, b = c1, swap = false;
    if (a < b) { [a, b] = [b, a]; swap = true; }
    const ca = from565(a), cb = from565(b);
    const pal = [ca, cb, ca.map((v, k) => (2 * v + cb[k]) / 3), ca.map((v, k) => (v + 2 * cb[k]) / 3)];
    idx = px.map((p) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < 4; i++) {
        const d = (p[0] - pal[i][0]) ** 2 + (p[1] - pal[i][1]) ** 2 + (p[2] - pal[i][2]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    });
    if (a === b) idx.fill(0);
    if (pass === 0 && a !== b) {
      // Least-squares endpoints for these indices (weights in terms of a/b order).
      let s00 = 0, s01 = 0, s11 = 0;
      const ra = [0, 0, 0], rb = [0, 0, 0];
      px.forEach((p, i) => {
        const t = W[idx[i]];
        const wa = 1 - t, wb = t;
        s00 += wa * wa; s01 += wa * wb; s11 += wb * wb;
        for (let k = 0; k < 3; k++) { ra[k] += wa * p[k]; rb[k] += wb * p[k]; }
      });
      const det = s00 * s11 - s01 * s01;
      if (Math.abs(det) > 1e-6) {
        const na = ra.map((v, k) => (s11 * v - s01 * rb[k]) / det);
        const nb = rb.map((v, k) => (s00 * v - s01 * ra[k]) / det);
        e0 = swap ? nb : na;
        e1 = swap ? na : nb;
        continue;
      }
    }
    let bits = 0;
    for (let i = 15; i >= 0; i--) bits = ((bits << 2) | idx[i]) >>> 0;
    out[o] = a & 255; out[o + 1] = a >> 8; out[o + 2] = b & 255; out[o + 3] = b >> 8;
    out[o + 4] = bits & 255; out[o + 5] = (bits >>> 8) & 255; out[o + 6] = (bits >>> 16) & 255; out[o + 7] = bits >>> 24;
    return;
  }
}

/** BC4 (one channel, 8-value mode). 8 bytes per block. */
function encodeBC4Block(vals, out, o) {
  let a = Math.max(...vals), b = Math.min(...vals);
  if (a === b) { if (a < 255) a++; else b--; }
  const pal = [a, b];
  for (let i = 1; i <= 6; i++) pal.push(((7 - i) * a + i * b) / 7);
  const idx = vals.map((v) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < 8; i++) {
      const d = Math.abs(v - pal[i]);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  });
  out[o] = a; out[o + 1] = b;
  // 48 bits of 3-bit indices, little-endian.
  let lo = 0, hi = 0;
  for (let i = 0; i < 8; i++) lo += idx[i] * 2 ** (3 * i);
  for (let i = 0; i < 8; i++) hi += idx[i + 8] * 2 ** (3 * i);
  for (let k = 0; k < 3; k++) { out[o + 2 + k] = Math.floor(lo / 2 ** (8 * k)) & 255; out[o + 5 + k] = Math.floor(hi / 2 ** (8 * k)) & 255; }
}

/**
 * Compresses one mip level. format 'bc1' (channels 0-2), 'bc3' (channels 0-2 colour, 3 alpha) or 'bc5'
 * (channels chs[0], chs[1]).
 */
export function compress(img, format, chs = [0, 1]) {
  const bw = Math.ceil(img.w / 4), bh = Math.ceil(img.h / 4);
  const bytes = format === 'bc1' ? 8 : 16;
  const out = new Uint8Array(bw * bh * bytes);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * bytes;
      if (format === 'bc1') encodeBC1Block(block(img, bx, by, [0, 1, 2]), out, o);
      else if (format === 'bc3') {
        // Alpha block (BC4 layout) then a colour block (always read in 4-colour mode, which the encoder writes).
        encodeBC4Block(block(img, bx, by, [3]).map((p) => p[0]), out, o);
        encodeBC1Block(block(img, bx, by, [0, 1, 2]), out, o + 8);
      } else {
        const px = block(img, bx, by, chs);
        encodeBC4Block(px.map((p) => p[0]), out, o);
        encodeBC4Block(px.map((p) => p[1]), out, o + 8);
      }
    }
  return out;
}
