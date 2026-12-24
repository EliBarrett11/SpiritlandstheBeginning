// Tribe identities proof: `node tools/tribeArt.mjs` paints the Bison's and Lion's cloths and marks (from the approved
// pictures, docs/reference/tribes/<tribe>_huts.jpg) into a part each under the building kit's decal atlas:
// public/textures/kit-decals-tribes.png. Red paint takes the tribe dye in the shader. Offline only.
import sharp from 'sharp';
import { BISON_ART, LION_ART, TRIBE_ATLAS } from '../src/render/tribeArt.ts';

const [W, H] = TRIBE_ATLAS;
const CREAM = '#dcc9a0';
const RED = '#ff5a3c';
const horns = (cx, cy, s) => `<g transform="translate(${cx} ${cy}) scale(${s})"><path d="M-14 26L-10 6C-34 14 -66 8 -78 -14C-90 -36 -84 -62 -70 -80C-70 -52 -60 -34 -40 -28C-24 -23 -10 -26 0 -26C10 -26 24 -23 40 -28C60 -34 70 -52 70 -80C84 -62 90 -36 78 -14C66 8 34 14 10 6L14 26L4 22L0 4L-4 22Z" fill="${CREAM}"/></g>`;
const hoofs = (cx, cy, s) => `<g transform="translate(${cx} ${cy}) scale(${s})" fill="${CREAM}"><path d="M-8 -50C-2 -20 -2 10 -6 30C-10 46 -38 46 -42 26C-46 4 -20 -20 -8 -50Z"/><path d="M8 -50C2 -20 2 10 6 30C10 46 38 46 42 26C46 4 20 -20 8 -50Z"/></g>`;
/** A stepped line from the left edge down to the middle and up again: n steps each way. */
const steps = (w, y0, dy, n) => {
  const pts = [[-20, y0]];
  const sx = w / (2 * n + 1);
  for (let k = 1; k <= n; k++) pts.push([k * sx, y0 + (k - 1) * dy], [k * sx, y0 + k * dy]);
  for (let k = n; k >= 1; k--) pts.push([w - k * sx, y0 + k * dy], [w - k * sx, y0 + (k - 1) * dy]);
  pts.push([w + 20, y0]);
  return pts;
};
const line = (pts, w) => `<path d="M${pts.map((p) => p.join(' ')).join('L')}" fill="none" stroke="${CREAM}" stroke-width="${w}" stroke-linejoin="miter"/>`;

const bison = {
  door: (w, h) => `<path d="M0 0H${w}V${h - 26}L${w * 0.9} ${h - 6}L${w * 0.76} ${h - 22}L${w * 0.6} ${h}L${w * 0.44} ${h - 18}L${w * 0.28} ${h - 3}L${w * 0.12} ${h - 20}L0 ${h - 8}Z" fill="${RED}"/>${horns(w / 2, h * 0.27, w / 230)}${line(steps(w, h * 0.47, h * 0.062, 3), 44)}${hoofs(w / 2, h * 0.83, w / 330)}`,
  banner: (w, h) => `<path d="M0 0H${w}V${h * 0.93}L${w * 0.93} ${h}L${w * 0.86} ${h * 0.94}L${w * 0.7} ${h * 0.95}L${w * 0.6} ${h * 0.99}L${w * 0.5} ${h * 0.93}L${w * 0.3} ${h * 0.94}L${w * 0.2} ${h}L${w * 0.12} ${h * 0.93}L0 ${h * 0.96}Z" fill="${RED}"/>${horns(w / 2, h * 0.21, w / 230)}${line(steps(w, h * 0.42, h * 0.055, 3), 38)}${hoofs(w / 2, h * 0.77, w / 330)}`,
  // One of the roof cloth's stepped points (it repeats round the smoke hole).
  skirt: (w, h) => {
    const p = steps(w, h * 0.5, h * 0.14, 3);
    return `<path d="M-20 0H${w + 20}L${[...p].reverse().map((q) => q.join(' ')).join('L')}Z" fill="${RED}"/>${line(p.map(([x, y]) => [x, y + 6]), 50)}`;
  },
  // The painted band round the wall: hoofprints over cream steps, the dye below.
  wall: (w, h) => {
    const p = steps(w, h * 0.5, h * 0.11, 2);
    return `<path d="M${p.map((q) => q.join(' ')).join('L')}V${h * 0.94}H-20Z" fill="${RED}"/>${line(p, 40)}<path d="M-20 ${h * 0.95}H${w + 20}" stroke="${CREAM}" stroke-width="22"/>${hoofs(w / 2, h * 0.27, 1.25)}`;
  },
  post: (w, h) => {
    let s = '';
    for (let k = 0; k < 6; k++) {
      const y = 30 + k * (h - 40) / 6;
      s += line([[-10, y + 50], [w * 0.25, y], [w * 0.5, y + 50], [w * 0.75, y], [w + 10, y + 50]], 26);
    }
    return s;
  },
};

// ---- Lion: paw prints, claw slashes, chevrons and sharp zigzags
/** A lion's paw print about 160 wide, its claws up. */
const paw = (cx, cy, s) => {
  const toe = (x, y, rx, ry, a) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M0 ${-ry - 26}C${rx * 0.35} ${-ry - 6} ${rx} ${-ry * 0.6} ${rx} ${ry * 0.15}C${rx} ${ry * 0.8} ${rx * 0.5} ${ry} 0 ${ry}C${-rx * 0.5} ${ry} ${-rx} ${ry * 0.8} ${-rx} ${ry * 0.15}C${-rx} ${-ry * 0.6} ${-rx * 0.35} ${-ry - 6} 0 ${-ry - 26}Z"/></g>`;
  return `<g transform="translate(${cx} ${cy}) scale(${s})" fill="${CREAM}"><path d="M0 -8C26 -8 34 16 52 32C72 50 62 78 36 76C20 75 14 68 0 68C-14 68 -20 75 -36 76C-62 78 -72 50 -52 32C-34 16 -26 -8 0 -8Z"/>${toe(-66, -8, 15, 23, -22)}${toe(-25, -42, 17, 27, -7)}${toe(25, -42, 17, 27, 7)}${toe(66, -8, 15, 23, 22)}</g>`;
};
/** Three claw slashes, leaning; the middle one longest. */
const slashes = (cx, cy, s, fill = CREAM, lean = 24) => `<g transform="translate(${cx} ${cy}) scale(${s})" fill="${fill}">${[[-52, 14, 0.85], [0, 0, 1], [52, -6, 0.85]].map(([x, y, k]) => `<path transform="translate(${x} ${y}) rotate(${lean}) scale(${k})" d="M2 -92C14 -40 13 30 -4 92C-15 40 -14 -34 2 -92Z"/>`).join('')}</g>`;
/** A V across the cloth, its point down. */
const chevron = (w, y, dy, t) => line([[-20, y - dy * 0.05], [w / 2, y + dy], [w + 20, y - dy * 0.05]], t);
/** A long cloth with a pointed, fringed foot. */
const pennant = (w, h, foot) => {
  const pts = [], n = 13;
  for (let k = 0; k <= n; k++) { const x = w * (1 - k / n), y = foot + (h - foot) * (1 - Math.abs(2 * x / w - 1)); pts.push(`${x} ${y - 4}`); if (k < n) pts.push(`${x - w / n / 2} ${y - 30}`); }
  return { cloth: `<path d="M0 0H${w}L${pts.join('L')}Z" fill="${RED}"/>`, fringe: `<path d="M0 ${foot - 58}L${w / 2} ${h - 58}L${w} ${foot - 58}V${foot}L${pts.join('L')}Z" fill="${CREAM}"/>` };
};
const zigzag = (w, y0, dy) => [[-w / 2, y0 + dy], [0, y0], [w / 2, y0 + dy], [w, y0], [w * 1.5, y0 + dy]];
const lion = {
  door: (w, h) => { const c = pennant(w, h, h * 0.86); return `${c.cloth}${paw(w / 2, h * 0.33, w / 290)}${slashes(w / 2, h * 0.58, w / 420)}${chevron(w, h * 0.7, h * 0.13, 40)}${c.fringe}`; },
  banner: (w, h) => { const c = pennant(w, h, h * 0.88); return `${c.cloth}${paw(w / 2, h * 0.2, w / 250)}${slashes(w / 2, h * 0.45, w / 320)}${chevron(w, h * 0.65, h * 0.12, 38)}${c.fringe}`; },
  // One point of the zigzag that runs round the smoke hole, a rim of the dye below it.
  skirt: (w, h) => { const z = zigzag(w, h * 0.42, h * 0.38), low = z.map(([x, y]) => [x, y + 84]); return `<path d="M-20 0H${w + 20}V${h * 0.42 + 84}L${[...low].reverse().map((q) => q.join(' ')).join('L')}L-20 0Z" fill="${RED}"/>${line(z, 52)}`; },
  ridge: (w, h) => { const z = zigzag(w, h * 0.5, h * 0.32), low = z.map(([x, y]) => [x, y + 78]); return `<path d="M-20 0H${w + 20}V${h * 0.5 + 78}L${[...low].reverse().map((q) => q.join(' ')).join('L')}L-20 0Z" fill="${RED}"/>${line(z, 46)}${paw(w / 2, h * 0.4, 0.95)}`; },
  // The painted band round the wall: paws on the dye between two cream lines.
  wall: (w, h) => `<path d="M-20 ${h * 0.05}H${w + 20}V${h * 0.95}H-20Z" fill="${RED}"/><path d="M-20 ${h * 0.12}H${w + 20}M-20 ${h * 0.88}H${w + 20}" stroke="${CREAM}" stroke-width="13"/>${paw(w * 0.25, h * 0.54, 0.72)}${paw(w * 0.75, h * 0.54, 0.72)}`,
  post: (w, h) => slashes(w / 2, h / 2, 1.5, '#2c1a10', 14).replaceAll('scale(0.85)', 'scale(1 1.3)').replaceAll('scale(1)', 'scale(1.1 1.55)'),
};

// Smooth value noise, for worn paint and sun-faded cloth.
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
};

const atlas = Buffer.alloc(W * H * 4);
const old = await sharp('public/textures/kit-decals.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
old.data.copy(atlas, 0);
// The wool's weave, from the Shieldbearer's sash: a plain patch, its brightness against its mean, mirrored to tile.
const wool = await sharp('art/raw/u11/u11_sash.png').extract({ left: 100, top: 1350, width: 290, height: 170 }).greyscale().raw().toBuffer();
const woolMean = wool.reduce((a, b) => a + b, 0) / wool.length;
const woolAt = (x, y) => { const m = (v, n) => { const k = v % (2 * n); return k < n ? k : 2 * n - 1 - k; }; return wool[m(y, 170) * 290 + m(x, 290)] / woolMean; };

/** The fur locks, cut from their magenta (its spill taken out of the edges). */
const FUR = {
  bison: { file: 'art/raw/u11/u11_locks.png', left: (c) => Math.min(1319 - 262, 50 + c * 320), rows: [{ top: 640, height: 335 }, { top: 1000, height: 180 }], light: 0.84, spill: [90, 1.25, 0.9], bare: [70, 54, 44] },
  lion: { file: 'art/raw/u16/u16_locks.png', left: (c) => 21 + c * 304, rows: [{ top: 703, height: 350 }, { top: 1076, height: 200 }], light: 1, spill: [150, 1.45, 0.62], bare: [150, 108, 60] },
};
async function lock(tribe, k, [x0, y0, w, h]) {
  const F = FUR[tribe], { light } = F;
  const { data, info } = await sharp(F.file).removeAlpha().extract({ left: F.left(k % 4), width: 262, ...F.rows[k < 4 ? 0 : 1] }).resize(w, h, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < w * h; i++) {
    let [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    const pink = Math.max(0, Math.min(r, b) - g) / 255;
    const al = Math.min(1, Math.max(0, 1.15 - pink * 1.9));
    if (pink > 0.06) { const l = Math.min(g + 8, F.spill[0]); r = l * F.spill[1]; g = l; b = l * F.spill[2]; }
    if (al < 0.1) [r, g, b] = F.bare;
    // Straw rather than fur: no pink left at the tips.
    if (tribe === 'lion') { r = Math.min(r, g * 1.3); b = Math.min(b, g * 0.62); }
    const o = ((y0 + ((i / w) | 0)) * W + x0 + (i % w)) * 4;
    atlas[o] = r * light; atlas[o + 1] = g * light; atlas[o + 2] = b * light; atlas[o + 3] = al * 255;
  }
  void info;
}

for (const [tribe, table, draw] of [['bison', BISON_ART, bison], ['lion', LION_ART, lion]]) for (const [name, a] of Object.entries(table)) {
  if (name.startsWith('lock')) { await lock(tribe, +name[4], a.rect); continue; }
  const [x0, y0, w, h] = a.rect;
  const raw = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${draw[name](w, h)}</svg>`)).ensureAlpha().raw().toBuffer();
  const cloth = name !== 'wall' && name !== 'post';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y0 + y) * W + x0 + x) * 4;
    const red = raw[i] - raw[i + 1] > 100;
    const thread = cloth ? woolAt(x, y) : 0.95 + 0.05 * hash(x, y);
    const fade = 0.62 + 0.3 * noise(x / 90, y / 130) + 0.18 * noise(x / 21 + 9, y / 37) + 0.08 * hash(x, y);
    const k = Math.min(1.08, thread * fade);
    // Paint on clay and wood has rubbed off in flecks; cloth stays whole.
    const worn = cloth ? 1 : Math.min(1, Math.max(0, (noise(x / 15, y / 15) * 0.55 + noise(x / 5 + 3, y / 5) * 0.45 - (tribe === 'lion' ? 0.1 : 0.2)) * 9));
    const alpha = raw[i + 3] * worn;
    const base = raw[i + 3] === 0 ? (cloth ? [255, 90, 60] : [220, 201, 160]) : [raw[i], raw[i + 1], raw[i + 2]];
    for (let c = 0; c < 3; c++) atlas[o + c] = Math.min(255, base[c] * (red ? k * 0.82 : 0.68 + 0.25 * k));
    atlas[o + 3] = alpha;
  }
}
await sharp(atlas, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile('public/textures/kit-decals-tribes.png');
console.log('Saved public/textures/kit-decals-tribes.png');
