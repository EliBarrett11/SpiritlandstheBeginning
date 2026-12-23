// Step 94 (offline): the Emberleaf leaf sheet (art/raw/t16/t16_looseleaves.png, 16 single leaves on magenta, 4 x 4)
// into public/textures/loose-leaves.png: one leaf per 128 px cell, cut out, the see-through part filled with leaf
// colour so its edges never show a fringe. Drawn by src/render/leafFall.ts.
//   node tools/leafSprites.mjs
import sharp from 'sharp';
import { makeImage } from './texlib.mjs';
import { dilateColour, resampleRect } from './cardlib.mjs';
import { key, parts } from './keylib.mjs';

const CELL = 128, MARGIN = 6;
const { data, info } = await sharp('art/raw/t16/t16_looseleaves.png').removeAlpha().raw().toBuffer({ resolveWithObject: true });
const src = makeImage(info.width, info.height, 3);
for (let i = 0; i < src.d.length; i++) src.d[i] = data[i] / 255;
const { img } = key(src, false);
const leaves = parts(img, 4, 16);
if (leaves.length !== 16) throw new Error(`16 leaves expected, ${leaves.length} found`);
const at = (p) => [Math.floor((p.box.x + p.box.w / 2) / (info.width / 4)), Math.floor((p.box.y + p.box.h / 2) / (info.height / 4))];
leaves.sort((a, b) => at(a)[1] - at(b)[1] || at(a)[0] - at(b)[0]);
const out = Buffer.alloc(CELL * CELL * 16 * 4);
leaves.forEach((p, n) => {
  // Square, centred, with a clear margin (so neighbours never bleed in the smaller mips).
  const s = (Math.max(p.box.w, p.box.h) * CELL) / (CELL - 2 * MARGIN);
  const sq = makeImage(Math.ceil(s), Math.ceil(s), 4);
  const ox = Math.floor((sq.w - p.box.w) / 2), oy = Math.floor((sq.h - p.box.h) / 2);
  for (let y = 0; y < p.box.h; y++)
    for (let x = 0; x < p.box.w; x++) for (let k = 0; k < 4; k++) sq.d[((y + oy) * sq.w + x + ox) * 4 + k] = p.own.d[(y * p.box.w + x) * 4 + k];
  const c = resampleRect(sq, { x: 0, y: 0, w: sq.w, h: sq.h }, CELL);
  dilateColour(c);
  const cx = (n % 4) * CELL, cy = (n >> 2) * CELL;
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) for (let k = 0; k < 4; k++) out[((cy + y) * CELL * 4 + cx + x) * 4 + k] = Math.round(Math.min(1, Math.max(0, c.d[(y * CELL + x) * 4 + k])) * 255);
});
await sharp(out, { raw: { width: CELL * 4, height: CELL * 4, channels: 4 } }).png({ compressionLevel: 9 }).toFile('public/textures/loose-leaves.png');
console.log('Saved public/textures/loose-leaves.png');
