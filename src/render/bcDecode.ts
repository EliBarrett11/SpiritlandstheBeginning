/**
 * BC1 / BC5 block decoders. Only used when the GPU cannot sample compressed textures (WebGL2 fallback, rare
 * adapters) and by the tests; normally the compressed data goes to the GPU as it is.
 */

/** Decodes a BC1 image (w x h) to RGBA8. */
export function decodeBC1(src: Uint8Array, w: number, h: number, out = new Uint8Array(w * h * 4)): Uint8Array {
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  const pal = new Uint8Array(16);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * 8;
      const c0 = src[o] | (src[o + 1] << 8);
      const c1 = src[o + 2] | (src[o + 3] << 8);
      const rgb = (c: number, p: number): void => {
        pal[p] = Math.round((((c >> 11) & 31) * 255) / 31);
        pal[p + 1] = Math.round((((c >> 5) & 63) * 255) / 63);
        pal[p + 2] = Math.round(((c & 31) * 255) / 31);
        pal[p + 3] = 255;
      };
      rgb(c0, 0);
      rgb(c1, 4);
      for (let k = 0; k < 3; k++) {
        if (c0 > c1) {
          pal[8 + k] = Math.round((2 * pal[k] + pal[4 + k]) / 3);
          pal[12 + k] = Math.round((pal[k] + 2 * pal[4 + k]) / 3);
        } else {
          pal[8 + k] = Math.round((pal[k] + pal[4 + k]) / 2);
          pal[12 + k] = 0;
        }
      }
      pal[11] = 255;
      pal[15] = c0 > c1 ? 255 : 0;
      const bits = (src[o + 4] | (src[o + 5] << 8) | (src[o + 6] << 16) | (src[o + 7] << 24)) >>> 0;
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3);
        const y = by * 4 + (i >> 2);
        if (x >= w || y >= h) continue;
        const p = ((bits >>> (2 * i)) & 3) * 4;
        const d = (y * w + x) * 4;
        out[d] = pal[p];
        out[d + 1] = pal[p + 1];
        out[d + 2] = pal[p + 2];
        out[d + 3] = pal[p + 3];
      }
    }
  return out;
}

function decodeBC4Block(src: Uint8Array, o: number, out: Uint8Array, w: number, h: number, bx: number, by: number, ch: number): void {
  const a = src[o];
  const b = src[o + 1];
  const pal = [a, b];
  if (a > b) for (let i = 1; i <= 6; i++) pal.push(Math.round(((7 - i) * a + i * b) / 7));
  else {
    for (let i = 1; i <= 4; i++) pal.push(Math.round(((5 - i) * a + i * b) / 5));
    pal.push(0, 255);
  }
  // 48 bits of indices.
  let lo = src[o + 2] + src[o + 3] * 256 + src[o + 4] * 65536;
  let hi = src[o + 5] + src[o + 6] * 256 + src[o + 7] * 65536;
  for (let i = 0; i < 16; i++) {
    let idx: number;
    if (i < 8) {
      idx = lo & 7;
      lo = Math.floor(lo / 8);
    } else {
      idx = hi & 7;
      hi = Math.floor(hi / 8);
    }
    const x = bx * 4 + (i & 3);
    const y = by * 4 + (i >> 2);
    if (x < w && y < h) out[(y * w + x) * 4 + ch] = pal[idx];
  }
}

/** Decodes a BC5 image (two channels) to RGBA8 (R, G, 0, 255). */
export function decodeBC5(src: Uint8Array, w: number, h: number, out = new Uint8Array(w * h * 4)): Uint8Array {
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * 16;
      decodeBC4Block(src, o, out, w, h, bx, by, 0);
      decodeBC4Block(src, o + 8, out, w, h, bx, by, 1);
    }
  for (let i = 0; i < w * h; i++) out[i * 4 + 3] = 255;
  return out;
}

/** Decodes a BC3 image (BC1 colour in 4-colour mode + BC4 alpha) to RGBA8. */
export function decodeBC3(src: Uint8Array, w: number, h: number, out = new Uint8Array(w * h * 4)): Uint8Array {
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  // Colour blocks first (as a BC1 image), then the alpha blocks into channel 3.
  const colour = new Uint8Array(bw * bh * 8);
  for (let k = 0; k < bw * bh; k++) colour.set(src.subarray(k * 16 + 8, k * 16 + 16), k * 8);
  decodeBC1(colour, w, h, out);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) decodeBC4Block(src, (by * bw + bx) * 16, out, w, h, bx, by, 3);
  return out;
}
