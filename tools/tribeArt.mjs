// Tribe identities proof: `node tools/tribeArt.mjs` paints the tribes' cloths and marks (from the approved
// pictures, docs/reference/tribes/<tribe>_huts.jpg) into a part each under the building kit's decal atlas:
// public/textures/kit-decals-tribes.png. Red paint takes the tribe dye in the shader. Offline only.
import sharp from 'sharp';
import { BISON_ART, LION_ART, OWL_ART, SERPENT_ART, TRIBE_ATLAS } from '../src/render/tribeArt.ts';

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

// ---- Serpent: woven diamonds joined point to point, and a winding snake
/** A diamond of cream weave, its edge in steps, a hole of the dye in it. */
const diamond = (cx, cy, rx, ry, hole = 0.42, fill = CREAM) => {
  const n = 5, ring = (k) => {
    const p = [];
    for (const [sx, sy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) for (let i = 0; i < n; i++) {
      const j = sx * sy < 0 ? i : n - 1 - i, x = (j + 1) / n, y = (n - j) / n;
      p.push(sx * sy < 0 ? [[x - 1 / n, y], [x, y]] : [[x, y], [x - 1 / n, y]]);
      p[p.length - 1] = p[p.length - 1].map(([a, b]) => `${cx + sx * a * rx * k} ${cy + sy * b * ry * k}`).join('L');
    }
    return `M${p.join('L')}Z`;
  };
  return `<path fill-rule="evenodd" d="${ring(1)}${hole ? ring(hole) : ''}" fill="${fill}"/>`;
};
/** The snake of the banner, drawn w wide from its tail up to its head. */
const snake = (cx, cy, s) => {
  const body = 'M66 236C20 262 -70 250 -72 196C-74 138 70 150 72 84C74 26 -58 40 -60 -34C-62 -96 0 -118 40 -128';
  let scales = '';
  for (const [x, y, a] of [[20, 247, 0], [-30, 238, 20], [-66, 205, 70], [-52, 165, -40], [0, 143, -15], [48, 118, -40], [71, 82, 90], [44, 44, 35], [-8, 24, 20], [-50, -8, 60], [-58, -52, 100], [-34, -94, -40]]) scales += `<path transform="translate(${x} ${y}) rotate(${a})" d="M-13 0L0 -11L13 0L0 11Z" fill="${RED}"/>`;
  return `<g transform="translate(${cx} ${cy}) scale(${s})"><path d="${body}" fill="none" stroke="${CREAM}" stroke-width="44" stroke-linecap="round"/><path d="M60 236L112 214L74 258Z" fill="${CREAM}"/>${scales}<path d="M14 -158C44 -176 86 -160 122 -128C108 -112 78 -98 40 -100C14 -104 2 -140 14 -158Z" fill="${CREAM}"/><circle cx="62" cy="-138" r="8" fill="${RED}"/><path d="M116 -128L148 -122L166 -134M148 -122L164 -110" fill="none" stroke="${CREAM}" stroke-width="7"/></g>`;
};
/** A straight cloth with a cream fringe of knotted cords at its foot. */
const fringed = (w, h, foot) => {
  let f = '';
  for (let x = 9; x < w; x += 18) f += `<path d="M${x} ${foot - 8}V${h - 6 - ((x * 7) % 31)}" stroke="${CREAM}" stroke-width="11"/><circle cx="${x}" cy="${foot + 22}" r="9" fill="${CREAM}"/>`;
  return `<path d="M0 0H${w}V${foot}H0Z" fill="${RED}"/>${f}<path d="M0 ${foot - 8}H${w}" stroke="${CREAM}" stroke-width="14"/>`;
};
const chain = (w, y, n, ry) => Array.from({ length: n }, (_, k) => diamond((w * (k + 0.5)) / n, y, w / n / 2, ry)).join('');
const serpent = {
  door: (w, h) => `<path d="M0 0H${w}V${h - 14}L${w * 0.8} ${h}L${w * 0.55} ${h - 16}L${w * 0.3} ${h - 2}L0 ${h - 18}Z" fill="${RED}"/>${Array.from({ length: 6 }, (_, k) => diamond(w / 2, h * (0.1 + 0.155 * k), w * 0.2, h * 0.0775)).join('')}`,
  banner: (w, h) => `${fringed(w, h, h * 0.86)}${snake(w / 2 - 22, h * 0.4, w / 325)}`,
  skirt: (w, h) => `<path d="M-20 ${h * 0.04}H${w + 20}V${h * 0.96}H-20Z" fill="${RED}"/>${chain(w, h / 2, 1, h * 0.3)}<path d="M-20 ${h * 0.1}H${w + 20}M-20 ${h * 0.9}H${w + 20}" stroke="${CREAM}" stroke-width="16" stroke-dasharray="26 12"/>`,
  ridge: (w, h) => `<path d="M-20 0H${w + 20}V${h * 0.93}H-20Z" fill="${RED}"/>${chain(w, h * 0.62, 2, h * 0.19)}<path d="M-20 ${h * 0.37}H${w + 20}M-20 ${h * 0.89}H${w + 20}" stroke="${CREAM}" stroke-width="15" stroke-dasharray="26 12"/>`,
  // One diamond in the dye, painted on the reeds.
  wall: (w, h) => `${diamond(w / 2, h / 2, w * 0.17, h * 0.48, 0.5, RED)}${diamond(w / 2, h / 2, w * 0.05, h * 0.14, 0, RED)}`,
};
// ---- Owl: round eyes, chevrons and sharp zigzags, dark brown on the dye
const BROWN = '#3a2618';
const inBrown = (svg) => svg.replaceAll(CREAM, BROWN);
/** A round eye: a dark ring, the dye in it, a dark pupil. */
const roundEye = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r * 0.86}" fill="${RED}" stroke="${BROWN}" stroke-width="${r * 0.28}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.36}" fill="${BROWN}"/>`;
/** Cloth from the top down to a torn foot between y = low and h. */
const torn = (w, h, low, n) => {
  const pts = [];
  for (let k = 0; k <= n; k++) pts.push(`${w * (1 - k / n)} ${k % 2 ? h - (h - low) * 0.75 * hash(k, 5) : low + (h - low) * 0.3 * hash(k, 9)}`);
  return `<path d="M0 0H${w}L${pts.join('L')}L0 0Z" fill="${RED}"/>`;
};
const owl = {
  door: (w, h) => `${torn(w, h, h * 0.95, 22)}${[0.12, 0.27, 0.42].map((y) => inBrown(chevron(w, h * y, h * 0.13, 62))).join('')}${roundEye(w / 2, h * 0.79, w * 0.27)}`,
  banner: (w, h) => `${torn(w, h, h * 0.86, 17)}${roundEye(w / 2, h * 0.19, w * 0.36)}${[0.42, 0.53, 0.64].map((y) => inBrown(chevron(w, h * y, h * 0.1, 46))).join('')}`,
  skirt: (w, h) => `${torn(w, h, h * 0.8, 14)}${inBrown(line(zigzag(w, h * 0.3, h * 0.3), 46))}${inBrown(line(zigzag(w, h * 0.1, h * 0.3), 16))}`,
  ridge: (w, h) => `${torn(w, h, h * 0.86, 14)}${inBrown(line(zigzag(w, h * 0.36, h * 0.32), 46))}${inBrown(line(zigzag(w, h * 0.17, h * 0.32), 15))}`,
  wall: (w, h) => `${torn(w, h, h * 0.9, 26)}<path d="M-20 ${h * 0.07}H${w + 20}M-20 ${h * 0.83}H${w + 20}" stroke="${BROWN}" stroke-width="13"/>${[1, 3, 5].map((k) => roundEye((w * k) / 6, h * 0.45, h * 0.27)).join('')}`,
  post: (w, h) => `${torn(w, h, h * 0.93, 9)}${[0.04, 0.17, 0.3, 0.43].map((y) => inBrown(chevron(w, h * y, h * 0.09, 20))).join('')}${roundEye(w / 2, h * 0.76, w * 0.34)}`,
  eye: (w, h) => {
    let stitches = '';
    for (let k = 0; k < 22; k++) stitches += `<path transform="rotate(${(k * 360) / 22} ${w / 2} ${h / 2})" d="M${w / 2} 3V20" stroke="#6b4a2c" stroke-width="5"/>`;
    return `<circle cx="${w / 2}" cy="${h / 2}" r="${w * 0.49}" fill="#cdbb98"/>${stitches}${roundEye(w / 2, h / 2, w * 0.39)}`;
  },
};
/** A piece of a picture without its magenta, its light changed: mirror: left for right. */
async function plucked(file, from, [x0, y0, w, h], { light, warm = 1, even = null, mirror = false, upend = false, inside = () => 1 }) {
  let img = sharp(await sharp(file).removeAlpha().extract(from).png().toBuffer());
  if (mirror) img = img.flop();
  if (upend) img = img.flip();
  const { data } = await img.resize(w, h, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < w * h; i++) {
    let [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    const pink = Math.max(0, Math.min(r, b) - g) / 255, x = (i % w) / w, y = ((i / w) | 0) / h;
    const al = Math.min(1, Math.max(0, 1.2 - pink * 3.2)) * inside(x, upend ? 1 - y : y);
    // (Feathers are brown or bone: whatever pink is left goes.)
    if (pink > 0.02) { const l = Math.min(g + 6, 120); r = l * 1.18; g = l; b = l * 0.84; }
    // Greyer than the cloak's: they have hung in the weather.
    { const l = 0.3 * r + 0.59 * g + 0.11 * b; r = l * 1.13 + (r - l) * 0.15; g = l + (g - l) * 0.15; b = l * 0.8 + (b - l) * 0.15; }
    // (Drawn towards one tone, so that a row of them reads as one band.)
    if (even) { const l = 0.3 * r + 0.59 * g + 0.11 * b, k = (even[0] + (l - even[0]) * even[1]) / Math.max(1, l); r *= k; g *= k; b *= k; }
    if (al < 0.1) [r, g, b] = [92, 74, 60];
    const o = ((y0 + ((i / w) | 0)) * W + x0 + (i % w)) * 4;
    atlas[o] = Math.min(255, r * light * warm); atlas[o + 1] = Math.min(255, g * light); atlas[o + 2] = Math.min(255, b * light); atlas[o + 3] = al * 255;
  }
}
/** Where the four middle bunches lie in the picture (their cords cut off). */
const BUNCH = [[60, 196], [386, 194], [690, 194], [1016, 192]];
async function owlPiece(name, rect) {
  if (name === 'feather') return plucked('art/raw/u29/u29_pieces.png', { left: 897, top: 192, width: 98, height: 420 }, rect, {
    light: 0.72, upend: true,
    // The feathers beside it cut away: a leaf's outline.
    inside: (x, y) => Math.min(1, Math.max(0, (0.5 * Math.min(1, 0.45 + 2.2 * y) - Math.abs(x - 0.5) + 0.02) * 40)),
  });
  const k = +name[4], [left, width] = BUNCH[k % 4], dark = k < 4;
  return plucked('art/raw/u26/u26_locks.png', { left, width, top: 672, height: 318 }, rect, { light: dark ? 0.72 : 1.12, even: dark ? [84, 0.5] : [168, 0.62], mirror: !dark });
}
/** A bundle of thatch trimmed to a point like a scale: pale ribs of straw, dark at the root and along its edge. */
function scaleLock(k, [x0, y0, w, h]) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / h, half = 0.47 * Math.min(1, 0.86 + 0.5 * v) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.42) / 0.57) ** 1.7));
    const u = x / w - 0.5 + 0.03 * Math.sin(v * 5 + k * 2), ragged = 0.035 * noise(x / 3 + k * 31, 3) * smoothstep(0.3, 1, v);
    const edge = half - ragged - Math.abs(u), al = Math.min(1, Math.max(0, edge * w * 0.6));
    const fan = u / Math.max(0.12, half), fibre = noise(fan * 26 + k * 17, v * 3) * 0.6 + noise(fan * 60 + k * 5, v * 7 + 4) * 0.4;
    let l = (0.5 + 0.62 * fibre) * (0.5 + 0.5 * smoothstep(0, 0.4, v)) * (0.55 + 0.45 * smoothstep(0, 0.09, edge)) * (0.9 + 0.2 * noise(k * 7.3, 1));
    if (Math.abs(fan) < 0.05) l *= 0.72;
    const o = ((y0 + y) * W + x0 + x) * 4;
    atlas[o] = Math.min(255, 190 * l); atlas[o + 1] = Math.min(255, 160 * l); atlas[o + 2] = Math.min(255, 118 * l); atlas[o + 3] = al * 255;
  }
}
/** Scales cut into brown wood, a chain of dark diamonds down the back; round (x) and along (y) it, repeating. */
function snakeskin([x0, y0, w, h]) {
  const cols = 9, rows = 18;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // The nearest scale: rows set between each other, each scale's tip over the next row.
    let best = 9, bx = 0, by = 0;
    for (let q = Math.floor((y / h) * rows) - 1; q <= Math.floor((y / h) * rows) + 2; q++) for (let c = -1; c <= cols; c++) {
      const cx = (c + (((q % 2) + 2) % 2) / 2 + 0.25) / cols, dx = (x / w - cx) * cols, dy = (y / h) * rows - q, d = Math.hypot(dx * 1.75, dy * 0.95);
      if (d < best) { best = d; bx = c; by = q; }
    }
    const u = x / w, back = Math.abs(u - 0.5) * 2, chainAt = Math.abs((((y / h) * 2) % 1) - 0.5) * 2, dark = smoothstep(0.62, 0.5, back + chainAt * 0.62), rim = smoothstep(0.07, 0, Math.abs(back + chainAt * 0.62 - 0.6));
    const cut = smoothstep(1.02, 0.74, best), l = (0.3 + 0.7 * cut) * (0.82 + 0.3 * hash(((bx % cols) + cols) % cols, ((by % rows) + rows) % rows)) * (0.88 + 0.24 * noise(x / 3, y / 40)) * (1 - 0.5 * dark + 0.28 * rim);
    const o = ((y0 + y) * W + x0 + x) * 4;
    atlas[o] = Math.min(255, 172 * l); atlas[o + 1] = Math.min(255, 136 * l); atlas[o + 2] = Math.min(255, 92 * l); atlas[o + 3] = 255;
  }
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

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

for (const [tribe, table, draw] of [['bison', BISON_ART, bison], ['lion', LION_ART, lion], ['serpent', SERPENT_ART, serpent], ['owl', OWL_ART, owl]]) for (const [name, a] of Object.entries(table)) {
  if (name.startsWith('lock') && tribe === 'serpent') { scaleLock(+name[4], a.rect); continue; }
  if (tribe === 'owl' && (name.startsWith('lock') || name === 'feather')) { await owlPiece(name, a.rect); continue; }
  if (name === 'post' && tribe === 'serpent') { snakeskin(a.rect); continue; }
  if (name.startsWith('lock')) { await lock(tribe, +name[4], a.rect); continue; }
  const [x0, y0, w, h] = a.rect;
  const raw = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${draw[name](w, h)}</svg>`)).ensureAlpha().raw().toBuffer();
  const cloth = tribe === 'owl' || (name !== 'wall' && name !== 'post');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y0 + y) * W + x0 + x) * 4;
    const red = raw[i] - raw[i + 1] > 100;
    const thread = cloth ? woolAt(x, y) : 0.95 + 0.05 * hash(x, y);
    const fade = 0.62 + 0.3 * noise(x / 90, y / 130) + 0.18 * noise(x / 21 + 9, y / 37) + 0.08 * hash(x, y);
    const k = Math.min(1.08, thread * fade);
    // Paint on clay and wood has rubbed off in flecks; cloth stays whole.
    const worn = cloth ? 1 : Math.min(1, Math.max(0, (noise(x / 15, y / 15) * 0.55 + noise(x / 5 + 3, y / 5) * 0.45 - (tribe === 'bison' ? 0.2 : 0.1)) * 9));
    const alpha = raw[i + 3] * worn;
    const base = raw[i + 3] === 0 ? (cloth ? [255, 90, 60] : [220, 201, 160]) : [raw[i], raw[i + 1], raw[i + 2]];
    for (let c = 0; c < 3; c++) atlas[o + c] = Math.min(255, base[c] * (red ? k * 0.82 : 0.68 + 0.25 * k));
    atlas[o + 3] = alpha;
  }
}
await sharp(atlas, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile('public/textures/kit-decals-tribes.png');
console.log('Saved public/textures/kit-decals-tribes.png');
