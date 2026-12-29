/**
 * The carved mask of the wind's dancer (Whirlwind), as distances in a small block of numbers: a long calm face with
 * closed eyes under high brows, a fine nose, small lips and a crest of three plumes. windStorm.ts draws it. Pure.
 */
export const MASK = { nx: 48, ny: 72, nz: 32, x: 0.78, y0: -1.05, y1: 1.3, z0: -0.45, z1: 0.6 } as const;
type P3 = readonly [number, number, number];
const len = Math.hypot;
const lump = (x: number, y: number, z: number, c: P3, r: P3): number => {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = len(a, b, d), k1 = len(a / r[0], b / r[1], d / r[2]);
  return k1 < 1e-6 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
};
const bone = (x: number, y: number, z: number, a: P3, b: P3, ra: number, rb = ra): number => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return len(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h);
};
const join = (a: number, b: number, k: number): number => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cut = (a: number, b: number, k: number): number => -join(-a, b, k);

/** The face's own surface: how far forward it stands at x, y. */
const front = (x: number, y: number): number => 0.42 * Math.sqrt(Math.max(0, 1 - (x / 0.62) ** 2 - ((y + 0.05) / 0.98) ** 2));

export function maskAt(X: number, y: number, z: number): number {
  const x = Math.abs(X), on = (px: number, py: number, k = 0): P3 => [px, py, front(px, py) + k];
  let d = lump(x, y, z, [0, -0.05, -0.02], [0.6, 0.96, 0.46]);
  d = cut(d, lump(x, y, z, [0, -0.05, -0.42], [0.55, 0.95, 0.5]), 0.05); // hollow behind
  d = cut(d, lump(x, y, z, [0.26, 0.09, 0.55], [0.2, 0.14, 0.22]), 0.08); // the eyes lie deep
  d = join(d, lump(x, y, z, [0.255, 0.075, 0.27], [0.15, 0.085, 0.13]), 0.03); // lids, closed
  d = cut(d, bone(x, y, z, [0.13, 0.05, 0.43], [0.255, 0.012, 0.425], 0.014), 0.012); // the lids' line
  d = cut(d, bone(x, y, z, [0.255, 0.012, 0.425], [0.385, 0.06, 0.36], 0.014), 0.012);
  d = join(d, bone(x, y, z, [0.075, 0.25, 0.43], [0.27, 0.33, 0.37], 0.036, 0.034), 0.04); // brows, high arcs
  d = join(d, bone(x, y, z, [0.27, 0.33, 0.37], [0.47, 0.18, 0.22], 0.034, 0.02), 0.04);
  d = join(d, bone(x, y, z, [0.03, 0.26, 0.42], [0.012, -0.24, 0.55], 0.04, 0.05), 0.05); // nose
  d = join(d, bone(x, y, z, [0.03, -0.265, 0.49], [0.075, -0.25, 0.43], 0.035, 0.03), 0.03);
  d = join(d, lump(x, y, z, [0.36, -0.2, 0.24], [0.17, 0.17, 0.12]), 0.12); // cheeks
  d = join(d, bone(x, y, z, on(0, -0.46, 0.035), on(0.13, -0.475, 0.005), 0.04, 0.018), 0.03); // lips
  d = join(d, bone(x, y, z, on(0, -0.56, 0.03), on(0.1, -0.545, 0.005), 0.044, 0.02), 0.03);
  d = cut(d, bone(x, y, z, on(0, -0.51, 0.07), on(0.13, -0.505, 0.05), 0.012), 0.012);
  d = join(d, lump(x, y, z, [0, -0.8, 0.22], [0.16, 0.13, 0.13]), 0.1); // chin
  d = join(d, lump(x, y, z, on(0, 0.58, 0), [0.1, 0.1, 0.06]), 0.02); // the sun on her brow
  d = join(d, Math.abs(len(x / 0.6, (y + 0.05) / 0.96) - 1) * 0.6 < 0.2 ? len((len(x / 0.6, (y + 0.05) / 0.96) - 1) * 0.62, z - 0.03) - 0.05 : 9, 0.04); // a rim all round
  // Three plumes, and a ring in each ear.
  d = join(d, bone(x, y, z, [0, 0.86, 0.02], [0, 1.2, -0.08], 0.09, 0.03), 0.06);
  d = join(d, bone(x, y, z, [0.24, 0.8, 0.0], [0.4, 1.08, -0.1], 0.075, 0.026), 0.06);
  d = join(d, bone(x, y, z, [0.46, 0.62, 0.0], [0.68, 0.8, -0.1], 0.06, 0.022), 0.05);
  return Math.min(d, len(len(x - 0.66, y + 0.2) - 0.09, z + 0.02) - 0.026);
}

/** The mask as a block: x quickest, then y, then z. */
export function maskBlock(): Float32Array {
  const { nx, ny, nz } = MASK, out = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx / 2; i++) {
    const d = Math.min(0.3, Math.max(-0.3, maskAt((((i + 0.5) / nx) * 2 - 1) * MASK.x, MASK.y0 + ((j + 0.5) / ny) * (MASK.y1 - MASK.y0), MASK.z0 + ((k + 0.5) / nz) * (MASK.z1 - MASK.z0)))), row = (k * ny + j) * nx;
    out[row + i] = out[row + nx - 1 - i] = d;
  }
  return out;
}
