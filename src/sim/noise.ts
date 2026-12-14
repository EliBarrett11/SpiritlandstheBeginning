/**
 * Integer 3D gradient noise for terrain generation. Deterministic on every machine:
 * only integer arithmetic (exact in doubles below 2^53), Math.imul and Math.floor.
 */

/** 32-bit integer hash of a lattice corner and a seed. */
export function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const ONE = 65536; // fixed-point 1.0
const TWO32 = 4294967296;

/** Quintic-free smooth fade t^2 (3 - 2t) in fixed point, t in [0, ONE]. */
function fade(t: number): number {
  return Math.floor((t * t * (3 * ONE - 2 * t)) / TWO32);
}

/** Dot product of offset (dx, dy, dz) with one of 12 cube-edge gradients (16 entries, 4 repeated). */
function grad(h: number, dx: number, dy: number, dz: number): number {
  const g = h & 15;
  const u = g < 8 ? dx : dy;
  const v = g < 4 ? dy : g === 12 || g === 14 ? dx : dz;
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}

const lerp = (a: number, b: number, t: number): number => a + Math.floor(((b - a) * t) / ONE);

/**
 * Gradient noise at integer position (x, y, z) with lattice spacing `cell` (integer units).
 * Returns an integer roughly in [-32768, 32767] (about +-20000 in practice), smooth and seamless.
 */
export function gradNoise(x: number, y: number, z: number, cell: number, seed: number): number {
  const cx = Math.floor(x / cell);
  const cy = Math.floor(y / cell);
  const cz = Math.floor(z / cell);
  const tx = Math.floor(((x - cx * cell) * ONE) / cell);
  const ty = Math.floor(((y - cy * cell) * ONE) / cell);
  const tz = Math.floor(((z - cz * cell) * ONE) / cell);
  const fx = fade(tx);
  const fy = fade(ty);
  const fz = fade(tz);
  const g000 = grad(hash3(cx, cy, cz, seed), tx, ty, tz);
  const g100 = grad(hash3(cx + 1, cy, cz, seed), tx - ONE, ty, tz);
  const g010 = grad(hash3(cx, cy + 1, cz, seed), tx, ty - ONE, tz);
  const g110 = grad(hash3(cx + 1, cy + 1, cz, seed), tx - ONE, ty - ONE, tz);
  const g001 = grad(hash3(cx, cy, cz + 1, seed), tx, ty, tz - ONE);
  const g101 = grad(hash3(cx + 1, cy, cz + 1, seed), tx - ONE, ty, tz - ONE);
  const g011 = grad(hash3(cx, cy + 1, cz + 1, seed), tx, ty - ONE, tz - ONE);
  const g111 = grad(hash3(cx + 1, cy + 1, cz + 1, seed), tx - ONE, ty - ONE, tz - ONE);
  const x00 = lerp(g000, g100, fx);
  const x10 = lerp(g010, g110, fx);
  const x01 = lerp(g001, g101, fx);
  const x11 = lerp(g011, g111, fx);
  const y0 = lerp(x00, x10, fy);
  const y1 = lerp(x01, x11, fy);
  // Raw range is about +-1.0 * ONE (x2 for unnormalised gradients); scale to +-32768.
  return Math.floor(lerp(y0, y1, fz) / 2);
}

/**
 * Fractal sum: `octaves` layers, each with half the spacing and half the amplitude of the one before.
 * Normalised back to roughly +-32768 (about +-20000 typical).
 */
export function fbm(x: number, y: number, z: number, cell: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1024;
  let norm = 0;
  let c = cell;
  for (let o = 0; o < octaves; o++) {
    const s = hash3(o, 0x51ed, 0x2701, seed) | 0;
    sum += gradNoise(x, y, z, c, s) * amp;
    norm += amp;
    amp = amp >> 1;
    c = Math.max(1, c >> 1);
  }
  return Math.floor(sum / norm) * 2;
}

/**
 * Ridged fractal: sharp crests where the noise crosses zero. Returns 0..65536 (ridge lines near the top).
 */
export function ridged(x: number, y: number, z: number, cell: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1024;
  let norm = 0;
  let c = cell;
  let weight = ONE;
  for (let o = 0; o < octaves; o++) {
    const s = hash3(o, 0x7a11, 0x3c4d, seed) | 0;
    const n = gradNoise(x, y, z, c, s);
    let r = ONE - Math.min(ONE, Math.abs(n) * 3); // 0..ONE, ONE on the crest
    r = Math.floor((r * r) / ONE);
    r = Math.floor((r * weight) / ONE);
    weight = Math.min(ONE, r * 2);
    sum += r * amp;
    norm += amp;
    amp = amp >> 1;
    c = Math.max(1, c >> 1);
  }
  return Math.floor(sum / norm);
}
