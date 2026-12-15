// npm run icons:spells (offline, step 12a): the U2 spell icon sheet (art/raw/u2/u2_spells.png, a 3 x 3 grid on magenta,
// in reading order: land bridge, level ground, sea's hunger, fire mountain, spirit bolt, stinging swarm, whirlwind,
// earthshake, sinking mire) into keyed icons in one place, public/ui/spells/:
//   spells-128.png, spells-64.png (and their mips spells-32.png, spells-16.png): the nine icons as a 3 x 3 atlas
//   spells.json: names and grid order
// and a check sheet docs/art/u2-spell-icons.png (each icon on dark, mid and light ground, and its alpha).
//
// Keying: each pixel is taken as a mix of the icon's colour F and the magenta ground K = (1, 0, 1):
// C = a F + (1 - a) K. The magenta in a pixel (min(r, b) - g, against the ground's own) gives 1 - a; F is then
// unmixed from C. Soft things over the magenta (the spirit bolt's cloud has a purple haze, the insect wings a
// magenta fringe) keep their part that is not magenta instead of being cut out, and come out without pink. What
// magenta is left in F after unmixing is taken out (despill: r and b no higher than g plus their own difference).
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const SRC = 'art/raw/u2/u2_spells.png';
const OUT = 'public/ui/spells';
const NAMES = ['land-bridge', 'level-ground', 'seas-hunger', 'fire-mountain', 'spirit-bolt', 'stinging-swarm', 'whirlwind', 'earthshake', 'sinking-mire'];

const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
// The ground's own magenta (median of the border).
const border = [];
for (let x = 0; x < W; x += 7) for (const y of [2, H - 3]) border.push([data[(y * W + x) * 3], data[(y * W + x) * 3 + 1], data[(y * W + x) * 3 + 2]]);
const med = (k) => border.map((c) => c[k]).sort((a, b) => a - b)[border.length >> 1];
const K = [med(0), med(1), med(2)];
const kSig = Math.min(K[0], K[2]) - K[1];
console.log('magenta ground', K, 'signal', kSig);

const rgba = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
  const sig = Math.min(r, b) - g;
  // 1 - a: how much of the magenta ground shows (a little slack at the bottom keeps warm purples and reds solid).
  const lo = 28;
  let m = Math.max(0, Math.min(1, (sig - lo) / (kSig - lo)));
  m = m * m * (3 - 2 * m) * 0.15 + m * 0.85;
  const a = 1 - m;
  let fr = r, fg = g, fb = b;
  if (a > 0.004) {
    fr = (r - m * K[0]) / a;
    fg = (g - m * K[1]) / a;
    fb = (b - m * K[2]) / a;
  }
  // Despill what magenta is left.
  const spill = Math.min(fr, fb) - fg;
  if (spill > 0) {
    fr -= spill;
    fb -= spill;
  }
  rgba[i * 4] = Math.max(0, Math.min(255, Math.round(fr)));
  rgba[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(fg)));
  rgba[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(fb)));
  rgba[i * 4 + 3] = Math.round(a * 255);
}

// Each grid cell: the icon's bounding box (alpha), made square and padded a little.
const cell = W / 3;
const icons = [];
for (let n = 0; n < 9; n++) {
  const cx = (n % 3) * cell, cy = Math.floor(n / 3) * cell;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = Math.floor(cy) + 4; y < Math.floor(cy + cell) - 4; y++)
    for (let x = Math.floor(cx) + 4; x < Math.floor(cx + cell) - 4; x++)
      if (rgba[(y * W + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
  const side = Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.06);
  const mx = Math.round((x0 + x1) / 2), my = Math.round((y0 + y1) / 2);
  const sq = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const sx = mx - (side >> 1) + x, sy = my - (side >> 1) + y;
      if (sx < cx || sx >= cx + cell || sy < cy || sy >= cy + cell) continue;
      for (let k = 0; k < 4; k++) sq[(y * side + x) * 4 + k] = rgba[(sy * W + sx) * 4 + k];
    }
  icons.push({ name: NAMES[n], buf: Buffer.from(sq), side });
  console.log(`${NAMES[n]}: ${side} px square`);
}

mkdirSync(OUT, { recursive: true });
for (const size of [128, 64, 32, 16]) {
  const tiles = await Promise.all(icons.map((ic) => sharp(ic.buf, { raw: { width: ic.side, height: ic.side, channels: 4 } }).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer()));
  await sharp({ create: { width: size * 3, height: size * 3, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(tiles.map((t, n) => ({ input: t, left: (n % 3) * size, top: Math.floor(n / 3) * size })))
    .png()
    .toFile(`${OUT}/spells-${size}.png`);
  console.log(`Saved ${OUT}/spells-${size}.png`);
}
writeFileSync(`${OUT}/spells.json`, JSON.stringify({ grid: 3, sizes: [128, 64, 32, 16], icons: NAMES }, null, 1));

// Check sheet: each icon (128) on dark, mid and light ground, and its alpha.
mkdirSync('docs/art', { recursive: true });
const S = 128, grounds = [{ r: 24, g: 20, b: 17 }, { r: 92, g: 84, b: 72 }, { r: 226, g: 220, b: 205 }];
const comps = [];
for (const [n, ic] of icons.entries()) {
  const t = await sharp(ic.buf, { raw: { width: ic.side, height: ic.side, channels: 4 } }).resize(S, S, { kernel: 'lanczos3' }).raw().toBuffer();
  for (const [k, bg] of grounds.entries()) {
    const tile = Buffer.alloc(S * S * 3);
    for (let i = 0; i < S * S; i++) {
      const a = t[i * 4 + 3] / 255;
      tile[i * 3] = Math.round(t[i * 4] * a + bg.r * (1 - a));
      tile[i * 3 + 1] = Math.round(t[i * 4 + 1] * a + bg.g * (1 - a));
      tile[i * 3 + 2] = Math.round(t[i * 4 + 2] * a + bg.b * (1 - a));
    }
    comps.push({ input: tile, raw: { width: S, height: S, channels: 3 }, left: k * (S + 4), top: n * (S + 4) });
  }
  const al = Buffer.alloc(S * S * 3);
  for (let i = 0; i < S * S; i++) al[i * 3] = al[i * 3 + 1] = al[i * 3 + 2] = t[i * 4 + 3];
  comps.push({ input: al, raw: { width: S, height: S, channels: 3 }, left: 3 * (S + 4), top: n * (S + 4) });
}
await sharp({ create: { width: 4 * (S + 4), height: 9 * (S + 4), channels: 3, background: '#000' } }).composite(comps).png().toFile('docs/art/u2-spell-icons.png');
console.log('Saved docs/art/u2-spell-icons.png');
