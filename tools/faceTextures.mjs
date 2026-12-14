// npm run textures (last part, step 7b2): the Kin's faces from the T6 face sheets (art/raw/t6/t6_faces_man.png,
// t6_faces_woman.png: four faces each on a grey ground, in an uneven 2 x 2 grid).
//  1. The grid: split at the emptiest column and row (no skin) in the middle of each sheet.
//  2. The eyes, in each cell: the level pair, 110-165 px apart either side of the face column, whose irises are darkest
//     against their whites (whites are greyer than skin, which tells them from the brows); if a pair just below scores
//     nearly as well, that is the eyes and the first pair the brows.
//  3. Each face is turned and scaled so its eyes land at fixed places in a 512 x 512 square (0.36 down, 0.28 of the
//     width apart): 22.7 texels per cm. The game projects it onto each body's head from the front, through the same
//     eye points (the manifest's eye centres), so photo and head line up at the eyes.
//  4. The face only: hairline to chin, ear to ear (an ellipse, cut by the skin: hair, background and the eye whites are
//     not skin; small holes such as the eyes and brows are filled back).
//  5. Leftover shading out: each colour divided by its own heavy blur (over skin only), so what is stored is the
//     face's detail as a ratio to the local skin colour; the game multiplies it onto each person's own skin tone, which
//     is the tone match. The shading removed comes back as a soft ambient-occlusion map (eye sockets, under the nose
//     and chin) and a soft normal map (from the same large shape plus the fine detail), lit by the game's own sun.
//   faces-colour.bc3  RGB = detail ratio / 2 (linear), A = face mask; 8 layers (one per body), 512 x 512, all mipmaps
//   faces-shape.bc3   RGB = normal x, y (0.5 + n / 2), ambient occlusion; same layout
//   faces.json        layout, the eye placement, per body which face, and where the eyes were found
// Also docs/shots/step-07b2/faces-sheet.png: per body the aligned photo, the detail on a middle skin tone, normal, AO.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { blur, compress, makeImage, mipChain, normalMap, toLinear, toSrgb } from './texlib.mjs';
import { pack } from './cardlib.mjs';

const OUT = 'public/textures';
const SHEET = 'docs/shots/step-07b2';
const SIZE = 512;
const EYE_V = 0.36, EYE_HALF = 0.14;
// Body (tools/units.mjs BODIES: 0-3 men aged 26, 38, 53, 20; 4-7 women aged 24, 36, 49, 19) -> [sheet, cell], cells
// in reading order. The youngest bodies get the youngest faces, the oldest the grey ones.
const FACE_OF = [['man', 1], ['man', 2], ['man', 3], ['man', 0], ['woman', 1], ['woman', 2], ['woman', 3], ['woman', 0]];

async function loadSheet(name) {
  const { data, info } = await sharp(`art/raw/t6/t6_faces_${name}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, W: info.width, H: info.height };
}

/** Cells and eye pairs of one sheet (pixel coordinates). */
function findFaces({ data, W, H }) {
  const px = (x, y) => [data[(y * W + x) * 3], data[(y * W + x) * 3 + 1], data[(y * W + x) * 3 + 2]];
  const skin = (x, y) => { const [r, , b] = px(x, y); return r - b > 28 && r > 70; };
  const colSkin = Array.from({ length: W }, (_, x) => { let n = 0; for (let y = 0; y < H; y += 2) n += skin(x, y); return n; });
  const rowSkin = Array.from({ length: H }, (_, y) => { let n = 0; for (let x = 0; x < W; x += 2) n += skin(x, y); return n; });
  const argmin = (a, lo, hi) => { let b = lo; for (let i = lo; i < hi; i++) if (a[i] < a[b]) b = i; return b; };
  const cx = argmin(colSkin, Math.floor(W * 0.35), Math.floor(W * 0.65));
  const cy = argmin(rowSkin, Math.floor(H * 0.4), Math.floor(H * 0.6));
  const lum = (x, y, rx, ry) => {
    let s = 0, c = 0;
    for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) { const p = px(x + dx, y + dy); s += 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]; c++; }
    return s / c;
  };
  const warm = (x, y) => { let t = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const p = px(x + dx, y + dy); t += p[0] - p[2]; } return t / 15; };
  // Iris: dark against the sides 17 px away and the brow line above; the warmth just either side counts against.
  const score = (x, y) => 0.8 * (warm(x - 13, y) + warm(x + 13, y)) + lum(x, y, 4, 4) - 0.5 * (lum(x - 17, y, 3, 2) + lum(x + 17, y, 3, 2)) + 0.25 * (lum(x, y, 4, 4) - lum(x, y - 16, 5, 2));
  const faces = [];
  for (const [x0, x1, y0, y1] of [[0, cx, 0, cy], [cx, W, 0, cy], [0, cx, cy, H], [cx, W, cy, H]]) {
    let sx = 0, n = 0, top = y1;
    for (let y = y0; y < y0 + (y1 - y0) * 0.55; y++) for (let x = x0; x < x1; x++) if (skin(x, y)) { sx += x; n++; top = Math.min(top, y); }
    const fx = sx / n, h = y1 - top;
    const sc = new Map();
    const at = (x, y) => { const k = y * W + x; if (!sc.has(k)) sc.set(k, score(x, y)); return sc.get(k); };
    let best = 1e9, eyes = null;
    for (let y = Math.floor(top + h * 0.14); y < top + h * 0.44; y += 2)
      for (let x = Math.floor(fx - 95); x < fx - 45; x += 2) {
        const sa = at(x, y);
        if (sa > best / 2 + 20) continue;
        for (let y2 = y - 8; y2 <= y + 8; y2 += 2)
          for (let x2 = x + 110; x2 <= x + 165; x2 += 2) {
            if (x2 < fx + 45 || x2 > fx + 95) continue;
            const t = sa + at(x2, y2);
            if (t < best) { best = t; eyes = [[x, y], [x2, y2]]; }
          }
      }
    let b2 = 1e9, lower = null;
    for (let y = eyes[0][1] + 16; y <= eyes[0][1] + 44; y += 2)
      for (let x = eyes[0][0] - 12; x <= eyes[0][0] + 12; x += 2)
        for (let x2 = eyes[1][0] - 12; x2 <= eyes[1][0] + 12; x2 += 2)
          for (let y2 = y - 6; y2 <= y + 6; y2 += 2) {
            const t = at(x, y) + at(x2, y2);
            if (t < b2) { b2 = t; lower = [[x, y], [x2, y2]]; }
          }
    const brows = lower && b2 < 0 && best < 0 && b2 <= best * 0.6;
    faces.push({ eyes: brows ? lower : eyes, cell: [x0, y0, x1, y1], browsFirst: !!brows });
  }
  return faces;
}

/** The face turned and scaled onto the 512 square (bilinear), linear RGB. */
function align({ data, W, H }, eyes) {
  const img = makeImage(SIZE, SIZE, 3);
  const L = [(0.5 - EYE_HALF) * SIZE, EYE_V * SIZE];
  const [a, b] = eyes;
  const sxv = b[0] - a[0], syv = b[1] - a[1];
  const k = Math.hypot(sxv, syv) / (2 * EYE_HALF * SIZE);
  const ang = Math.atan2(syv, sxv);
  const c = Math.cos(ang) * k, s = Math.sin(ang) * k;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = toLinear(i / 255);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const dx = x + 0.5 - L[0], dy = y + 0.5 - L[1];
      const X = Math.min(W - 2, Math.max(0, a[0] + c * dx - s * dy - 0.5)), Y = Math.min(H - 2, Math.max(0, a[1] + s * dx + c * dy - 0.5));
      const x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0;
      for (let ch = 0; ch < 3; ch++) {
        const g = (xx, yy) => lin[data[(yy * W + xx) * 3 + ch]];
        img.d[(y * SIZE + x) * 3 + ch] = (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
      }
    }
  return img;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lumOf = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/** Detail ratio + mask, and normal + AO, for one aligned face. */
function process(img) {
  const N = SIZE * SIZE;
  // Skin (in sRGB terms, like the finder): warm and not dark. Hair, the grey ground and eye whites are not.
  const skin = makeImage(SIZE, SIZE, 1);
  for (let i = 0; i < N; i++) {
    const r = toSrgb(img.d[i * 3]), b = toSrgb(img.d[i * 3 + 2]);
    skin.d[i] = r - b > 0.11 && r > 0.3 ? 1 : 0;
  }
  // Holes filled back (eyes, brows, nostrils): what is mostly surrounded by skin counts as face.
  const filled = blur(skin, 9, false);
  for (let i = 0; i < N; i++) filled.d[i] = smooth(0.4, 0.6, filled.d[i]);
  const soft = blur(filled, 2.5, false);
  // The grey ground: neutral and flat (a grey beard is neutral too, but never flat).
  const L1 = makeImage(SIZE, SIZE, 2);
  for (let i = 0; i < N; i++) { const l = toSrgb(lumOf(img.d, i * 3)); L1.d[i * 2] = l; L1.d[i * 2 + 1] = l * l; }
  const LB = blur(L1, 3, false);
  const ground = makeImage(SIZE, SIZE, 1);
  for (let i = 0; i < N; i++) {
    const sd = Math.sqrt(Math.max(0, LB.d[i * 2 + 1] - LB.d[i * 2] * LB.d[i * 2]));
    const r = toSrgb(img.d[i * 3]), b = toSrgb(img.d[i * 3 + 2]);
    ground.d[i] = Math.abs(r - b) < 0.05 && sd < 0.02 ? 1 : 0;
  }
  const groundB = blur(ground, 3, false);
  const mask = new Float32Array(N);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5) / SIZE - 0.5, v = (y + 0.5) / SIZE - 0.53;
      const e = Math.hypot(u / 0.335, v / 0.47);
      // Above the nose the skin decides (it cuts the hairline); below it the whole oval is face, beard included.
      const lowerFace = smooth(0.5, 0.58, (y + 0.5) / SIZE);
      mask[y * SIZE + x] = smooth(1, 0.86, e) * (soft.d[y * SIZE + x] + (1 - soft.d[y * SIZE + x]) * lowerFace * smooth(0.5, 0.1, groundB.d[y * SIZE + x]));
    }
  // Local skin colour: a heavy blur over skin pixels only (normalised), so eyes, brows, hair and ground don't tint it.
  const wc = makeImage(SIZE, SIZE, 4);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 3; k++) wc.d[i * 4 + k] = img.d[i * 3 + k] * skin.d[i];
    wc.d[i * 4 + 3] = skin.d[i];
  }
  const lowW = blur(wc, 34, false);
  const low = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) low[i * 3 + k] = lowW.d[i * 4 + k] / Math.max(1e-4, lowW.d[i * 4 + 3]);
  const colour = makeImage(SIZE, SIZE, 4);
  const lowL = new Float32Array(N), detL = makeImage(SIZE, SIZE, 1);
  for (let i = 0; i < N; i++) {
    const m = mask[i];
    for (let k = 0; k < 3; k++) {
      const r = Math.min(2, img.d[i * 3 + k] / Math.max(1e-4, low[i * 3 + k]));
      colour.d[i * 4 + k] = (1 + (r - 1) * Math.min(1, m * 1.5)) / 2;
    }
    colour.d[i * 4 + 3] = m;
    lowL[i] = lumOf(low, i * 3);
    detL.d[i] = lumOf(img.d, i * 3) / Math.max(1e-4, lowL[i]);
  }
  // AO: the removed shading, against the brightest tenth of the face, softened.
  const vals = [];
  for (let i = 0; i < N; i += 3) if (mask[i] > 0.6) vals.push(lowL[i]);
  vals.sort((p, q) => p - q);
  const ref = vals[Math.floor(vals.length * 0.9)] || 1;
  // Height: the large shape (shading, blurred more) plus the fine detail (pores, creases), for a soft normal map.
  const shapeImg = makeImage(SIZE, SIZE, 1);
  for (let i = 0; i < N; i++) shapeImg.d[i] = 1 + (lowL[i] / ref - 1) * smooth(0.15, 0.45, lowW.d[i * 4 + 3]);
  const shapeB = blur(shapeImg, 6, false);
  const fine = blur(detL, 0.8, false);
  const hgt = makeImage(SIZE, SIZE, 1);
  // (The mask is softened first, so its edge makes no ridge.)
  const mB = makeImage(SIZE, SIZE, 1);
  mB.d.set(mask);
  const mSoft = blur(mB, 8, false);
  for (let i = 0; i < N; i++) hgt.d[i] = ((shapeB.d[i] - 1) * 0.5 + (fine.d[i] - 1) * 0.12) * mSoft.d[i];
  const nrm = normalMap(hgt, 0, 18);
  const shape = makeImage(SIZE, SIZE, 4);
  for (let i = 0; i < N; i++) {
    const m = Math.min(1, mask[i] * 1.5);
    shape.d[i * 4] = 0.5 + nrm.d[i * 3] * 0.5 * m;
    shape.d[i * 4 + 1] = 0.5 + nrm.d[i * 3 + 1] * 0.5 * m;
    // Where little skin was near (a full beard) the local colour is a guess: no shading from it there.
    const sure = smooth(0.15, 0.45, lowW.d[i * 4 + 3]);
    shape.d[i * 4 + 2] = 1 - (1 - Math.min(1, Math.max(0.45, lowL[i] / ref))) * m * sure;
    shape.d[i * 4 + 3] = 1;
  }
  return { colour, shape };
}

const sheets = { man: await loadSheet('man'), woman: await loadSheet('woman') };
const found = { man: findFaces(sheets.man), woman: findFaces(sheets.woman) };
const colourMips = [], shapeMips = [], tiles = [];
const manifest = { size: SIZE, layers: FACE_OF.length, eyeV: EYE_V, eyeHalf: EYE_HALF, faces: [], files: {} };
const toBuf = (img, f) => {
  const b = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE; i++) for (let k = 0; k < 3; k++) b[i * 3 + k] = Math.round(Math.min(1, Math.max(0, f(img, i, k))) * 255);
  return sharp(b, { raw: { width: SIZE, height: SIZE, channels: 3 } }).resize(256).png().toBuffer();
};
for (const [body, [sheet, cell]] of FACE_OF.entries()) {
  const t0 = Date.now();
  const f = found[sheet][cell];
  const img = align(sheets[sheet], f.eyes);
  const { colour, shape } = process(img);
  colourMips.push(mipChain(colour, 'linear').map((m) => compress(m, 'bc3')));
  shapeMips.push(mipChain(shape, 'linear').map((m) => compress(m, 'bc3')));
  manifest.faces.push({ body, sheet, cell, eyes: f.eyes, browsFirst: f.browsFirst });
  // A middle skin tone (linear) for the preview.
  const tone = [0.42, 0.24, 0.15];
  tiles.push(
    await toBuf(img, (im, i, k) => toSrgb(im.d[i * 3 + k])),
    await toBuf(colour, (im, i, k) => toSrgb(tone[k] * im.d[i * 4 + k] * 2 * shape.d[i * 4 + 2]) * (0.25 + 0.75 * im.d[i * 4 + 3])),
    await toBuf(shape, (im, i, k) => (k < 2 ? im.d[i * 4 + k] : 1)),
    await toBuf(shape, (im, i) => im.d[i * 4 + 2]),
  );
  console.log(`face ${body} (${sheet} ${cell}): eyes ${JSON.stringify(f.eyes)}${f.browsFirst ? ' (brows found first)' : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
mkdirSync(OUT, { recursive: true });
for (const [key, file, mips] of [['colour', 'faces-colour.bc3', colourMips], ['shape', 'faces-shape.bc3', shapeMips]]) {
  const { data, levels } = pack(mips, SIZE, 16);
  writeFileSync(`${OUT}/${file}`, data);
  manifest.files[key] = { file, format: 'bc3', bytes: data.length, levels };
  console.log(`Saved ${OUT}/${file} (${(data.length / 1048576).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/faces.json`, JSON.stringify(manifest, null, 1));
mkdirSync(SHEET, { recursive: true });
// One row per body: aligned photo, detail on a middle tone (face area full strength), normal, AO.
await sharp({ create: { width: 256 * 4, height: 256 * 8, channels: 3, background: '#000' } })
  .composite(tiles.map((t, i) => ({ input: t, left: (i % 4) * 256, top: Math.floor(i / 4) * 256 })))
  .png()
  .toFile(`${SHEET}/faces-sheet.png`);
console.log(`Saved ${OUT}/faces.json and ${SHEET}/faces-sheet.png`);
