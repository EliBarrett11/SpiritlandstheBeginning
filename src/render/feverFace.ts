/**
 * The plague spirit's head (Wasting Fever), sculpted as distances: a gaunt face with sunken eyes, hollow cheeks and a
 * long jaw, in a torn shroud. Two of them, mouth shut and mouth open, in one small block of numbers that the smoke is
 * then drawn from (feverSpirit.ts). Pure.
 */
export const FACE = { nx: 56, ny: 80, nz: 56, x: 0.7, y0: -1.0, y1: 0.8, z: 0.7 } as const;
/** Distances are kept between these (either way), in the head's own size. */
export const REACH = 0.2;

type P3 = readonly [number, number, number];
const len = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);
/** A rounded lump: nearly the distance to an ellipsoid. */
const lump = (x: number, y: number, z: number, c: P3, r: P3): number => {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = len(a, b, d), k1 = len(a / r[0], b / r[1], d / r[2]);
  return k1 < 1e-6 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
};
/** A bone from a to b, ra thick at one end and rb at the other. */
const bone = (x: number, y: number, z: number, a: P3, b: P3, ra: number, rb = ra): number => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return len(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h);
};
const join = (a: number, b: number, k: number): number => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cut = (a: number, b: number, k: number): number => -join(-a, b, k);

/** How far x, y, z (x to its left, y up, z the way it looks; the head about 1.2 tall) is from the face; open: its mouth. */
export function faceAt(X: number, y: number, z: number, open: number): number {
  const x = Math.abs(X), drop = open * 0.2;
  let d = lump(x, y, z, [0, 0.24, -0.08], [0.33, 0.37, 0.4]);
  d = join(d, lump(x, y, z, [0, -0.06, 0.07], [0.235, 0.33, 0.27]), 0.1);
  d = join(d, bone(x, y, z, [0.03, 0.135, 0.335], [0.235, 0.17, 0.2], 0.05, 0.045), 0.06); // brow
  d = join(d, bone(x, y, z, [0.15, -0.095, 0.27], [0.28, -0.015, 0.04], 0.055, 0.04), 0.06); // cheekbone
  d = join(d, bone(x, y, z, [0, 0.1, 0.325], [0, -0.13, 0.425], 0.028, 0.044), 0.05); // nose
  d = join(d, bone(x, y, z, [0.04, -0.15, 0.37], [0.05, -0.15, 0.35], 0.025), 0.03);
  d = join(d, bone(x, y, z, [0.225, -0.13, -0.02], [0.165, -0.42 - drop * 0.8, 0.08], 0.05, 0.045), 0.09); // jaw
  d = join(d, bone(x, y, z, [0.165, -0.42 - drop * 0.8, 0.08], [0.03, -0.53 - drop, 0.27 - drop * 0.25], 0.045, 0.06), 0.07);
  d = join(d, lump(x, y, z, [0, -0.36 - drop * 0.6, 0.12], [0.15, 0.17 + drop * 0.35, 0.16]), 0.08);
  d = join(d, bone(x, y, z, [0, -0.235, 0.34], [0.1, -0.265, 0.27], 0.036, 0.024), 0.04); // lips
  d = join(d, bone(x, y, z, [0, -0.35 - drop * 1.15, 0.315 - drop * 0.2], [0.09, -0.33 - drop, 0.25 - drop * 0.2], 0.034, 0.022), 0.04);
  d = cut(d, lump(x, y, z, [0.128, 0.03, 0.34], [0.102, 0.094, 0.26]), 0.045); // eyes
  d = cut(d, lump(x, y, z, [0.25, -0.25, 0.22], [0.115, 0.18, 0.17]), 0.08); // cheeks
  d = cut(d, lump(x, y, z, [0.36, 0.2, 0.2], [0.07, 0.13, 0.13]), 0.08); // temples
  d = cut(d, lump(x, y, z, [0, -0.295 - drop * 0.62, 0.36], [0.075 + open * 0.05, 0.014 + open * 0.165, 0.34]), 0.03); // mouth
  // The furrows round the mouth and across the brow.
  d = cut(d, bone(x, y, z, [0.075, -0.14, 0.375], [0.135, -0.33 - drop * 0.5, 0.27], 0.012), 0.035);
  // The shroud: a thin hood with an open front, its edge ragged, falling past the shoulders.
  const flare = Math.max(0, 0.1 - y) ** 1.5 * 0.3, fold = Math.sin(Math.atan2(x, z) * 9 + y * 3) * 0.018 * Math.min(1, Math.max(0, 0.6 - y));
  const out = lump(x, y, z, [0, 0.12, -0.1], [0.47 + flare, 0.6 + flare * 2.4, 0.5 + flare]) + fold, front = lump(x, y, z, [0, -0.1, 0.52], [0.36, 0.66, 0.6]);
  return join(d, cut(Math.abs(out) - 0.024, front, 0.03), 0.03);
}

/** Both heads as a block: two numbers a place (shut, open), x quickest, then y, then z. */
export function faceBlock(): Float32Array {
  const { nx, ny, nz } = FACE, out = new Float32Array(nx * ny * nz * 2);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx / 2; i++) {
    const x = (((i + 0.5) / nx) * 2 - 1) * FACE.x, y = FACE.y0 + ((j + 0.5) / ny) * (FACE.y1 - FACE.y0), z = (((k + 0.5) / nz) * 2 - 1) * FACE.z;
    for (const o of [0, 1]) {
      const d = Math.min(REACH, Math.max(-REACH, faceAt(x, y, z, o))), row = (k * ny + j) * nx;
      out[(row + i) * 2 + o] = out[(row + nx - 1 - i) * 2 + o] = d;
    }
  }
  return out;
}
