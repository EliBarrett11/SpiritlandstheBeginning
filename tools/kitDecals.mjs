// Step 16a: `node tools/kitDecals.mjs` packs the T8 painted pieces (art/raw/t8, on magenta) into one RGBA atlas for the
// building kit's art parts (KIND.art): public/textures/kit-decals.png and kit-decals.json (each piece's rectangle in uv,
// in the order of DECALS below; the renderer's DECAL ids follow it). Offline only.
//
// The key: alpha from each pixel's distance to magenta (ChatGPT's magenta is 250-253, 1-4, 247-253, so the key is
// tolerant), the magenta un-mixed from the soft edge, then the colour bled outwards under the transparent pixels so
// mipmaps never pull pink into the edges.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { SIGN_ATLAS, signSvg } from '../src/render/tribeSigns.ts';

const RAW = 'art/raw/t8';
const OUT = 'public/textures';
/** Atlas layout (px): the paint band across the top, four squares below it. */
const W = 2048, H = 1024;
const DECALS = [
  { name: 'canoe_paint', rect: [0, 0, 2048, 320] },
  { name: 'balloon_sign', rect: [0, 320, 512, 512] },
  { name: 'pennant', rect: [512, 320, 512, 512] },
  { name: 'prow', rect: [1024, 320, 512, 512] },
  { name: 'charms', rect: [1536, 320, 512, 512] },
];

const atlas = new Uint8Array(W * H * 4);
const rects = [];
for (const d of DECALS) {
  const { data, info } = await sharp(`${RAW}/t8_${d.name}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w0 = info.width, h0 = info.height;
  // Key.
  const rgba = new Float32Array(w0 * h0 * 4);
  let x0 = w0, y0 = h0, x1 = 0, y1 = 0;
  for (let i = 0; i < w0 * h0; i++) {
    const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
    // How far from magenta: green up, red or blue down.
    const dist = Math.max(g, 1 - r, 1 - b, Math.abs(r - b) * 0.8);
    const a = Math.min(1, Math.max(0, (dist - 0.14) / 0.24));
    let cr = r, cg = g, cb = b;
    if (a > 0 && a < 1) {
      cr = Math.min(1, Math.max(0, (r - (1 - a)) / a));
      cg = Math.min(1, Math.max(0, g / a));
      cb = Math.min(1, Math.max(0, (b - (1 - a)) / a));
    }
    // Magenta spill (pink fringes): what red and blue share above green comes off blue (and a little off red).
    const spill = Math.max(0, Math.min(cr, cb) - cg);
    cb -= spill;
    cr -= spill * 0.3;
    rgba.set([cr, cg, cb, a], i * 4);
    if (a > 0.5) {
      const x = i % w0, y = Math.floor(i / w0);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  // Trim to the piece (a small margin), keep its aspect inside the target rectangle.
  const m = 6;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w0 - 1, x1 + m); y1 = Math.min(h0 - 1, y1 + m);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const [rx, ry, rw, rh] = d.rect;
  const s = Math.min(rw / cw, rh / ch);
  const tw = Math.max(1, Math.round(cw * s)), th = Math.max(1, Math.round(ch * s));
  const ox = rx + Math.floor((rw - tw) / 2), oy = ry + Math.floor((rh - th) / 2);
  const crop = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++)
      for (let k = 0; k < 4; k++) crop[(y * cw + x) * 4 + k] = Math.round(rgba[((y + y0) * w0 + x + x0) * 4 + k] * 255);
  const { data: rs } = await sharp(crop, { raw: { width: cw, height: ch, channels: 4 } }).resize(tw, th, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) for (let k = 0; k < 4; k++) atlas[((oy + y) * W + ox + x) * 4 + k] = rs[(y * tw + x) * 4 + k];
  rects.push({ name: d.name, uv: [ox / W, oy / H, tw / W, th / H], aspect: +(tw / th).toFixed(4) });
  console.log(`${d.name}: ${w0}x${h0}, piece ${cw}x${ch} -> ${tw}x${th} at ${ox},${oy}`);
}
// Bleed colour under transparent pixels (a few passes of neighbour averaging), so mip levels keep the edge colours.
for (let pass = 0; pass < 24; pass++) {
  const src = atlas.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3] > 0 || (src[i] | src[i + 1] | src[i + 2]) !== 0) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = (yy * W + xx) * 4;
        if (src[j + 3] === 0 && (src[j] | src[j + 1] | src[j + 2]) === 0) continue;
        r += src[j]; g += src[j + 1]; b += src[j + 2]; n++;
      }
      if (n) {
        atlas[i] = Math.max(1, Math.round(r / n)); atlas[i + 1] = Math.round(g / n); atlas[i + 2] = Math.round(b / n);
      }
    }
}
// Step 108: the four tribes' signs in the free strip at the bottom: white, the shape in alpha (white all round, so mipmaps
// keep a clean edge).
{
  const { x, y, cell, step } = SIGN_ATLAS;
  for (let py = y - 4; py < H; py++) for (let px = x; px < x + 4 * step; px++) for (let k = 0; k < 4; k++) atlas[(py * W + px) * 4 + k] = k < 3 ? 255 : 0;
  for (let t = 0; t < 4; t++) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${cell}" viewBox="-4 -4 108 108">${signSvg(t)}</svg>`;
    const a = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
    for (let py = 0; py < cell; py++) for (let px = 0; px < cell; px++) atlas[((y + py) * W + x + t * step + px) * 4 + 3] = a[(py * cell + px) * 4 + 3];
  }
}
mkdirSync(OUT, { recursive: true });
await sharp(Buffer.from(atlas), { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(`${OUT}/kit-decals.png`);
writeFileSync(`${OUT}/kit-decals.json`, JSON.stringify({ size: [W, H], decals: rects }, null, 1));
mkdirSync('docs/art', { recursive: true });
await sharp(Buffer.from(atlas), { raw: { width: W, height: H, channels: 4 } }).flatten({ background: '#3a3f3a' }).resize(1024, 512).png().toFile('docs/art/t8-decals-sheet.png');
console.log(`Saved ${OUT}/kit-decals.png, kit-decals.json and docs/art/t8-decals-sheet.png`);
