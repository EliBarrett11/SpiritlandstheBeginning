/**
 * Step 103: the match setup's planet preview, the plain maths: the whole planet as one disc centred on your village, the
 * rival straight up: distance from the centre is the angle round the planet (the far side is the rim). Land is
 * coloured by its terrain and shaded by height (step 221). The pixels are made in the setup's worker (setupWorker.ts); the village marks are drawn over them.
 */

type V = number[];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The preview's pixel grid (square). */
export const PREVIEW_RES = 360;

/** Step 221: each terrain's colour, low land and high (planetSettings.ts TERRAINS). */
const LAND: readonly (readonly [V, V])[] = [
  [[84, 104, 52], [118, 116, 70]], [[176, 98, 56], [150, 78, 50]], [[44, 92, 44], [70, 104, 56]], [[186, 158, 82], [160, 128, 72]], [[206, 214, 220], [176, 186, 196]],
  [[74, 82, 58], [96, 96, 70]], [[58, 52, 52], [88, 64, 54]], [[178, 98, 42], [142, 80, 46]], [[122, 124, 108], [150, 148, 142]], [[218, 194, 146], [196, 172, 122]],
];
const SAND: V = [190, 170, 124], SNOW: V = [226, 226, 224];
/** Terrains with no snow on their heights (Sunscar, Ashlands), and whose shallows are warm and clear (Greenwild, Saltshore). */
const BARE = [1, 6], WARM = [2, 9], FROST = 4;
/** The colour of a place: its height in metres (below 0: sea, darker with depth) and its terrain. */
export function landColour(h: number, terrain: number, out: V = [0, 0, 0]): V {
  if (h < 0) {
    const d = Math.min(1, -h / 22), w = WARM.includes(terrain) ? 1 : 0;
    out[0] = 58 - 42 * d - 10 * w; out[1] = 122 - 72 * d + 26 * w * (1 - d); out[2] = 132 - 48 * d + 14 * w * (1 - d);
    return out;
  }
  const [lo, hi] = LAND[terrain] ?? LAND[0], m = Math.min(1, h / 22), snow = h > 30 && !BARE.includes(terrain) ? Math.min(1, (h - 30) / 8) : 0;
  for (let k = 0; k < 3; k++) {
    const c = h < 1.1 && terrain !== FROST ? SAND[k] : lo[k] + (hi[k] - lo[k]) * m;
    out[k] = c + (SNOW[k] - c) * snow;
  }
  return out;
}

/** The disc's axes: centre (your village), up (towards the rival), right. */
export interface PreviewFrame { c: V; f: V; r: V }
export function previewFrame(yours: readonly number[], rival: readonly number[]): PreviewFrame {
  const c = unit(yours), rv = unit(rival);
  const k = dot(rv, c);
  let f: V = [rv[0] - c[0] * k, rv[1] - c[1] * k, rv[2] - c[2] * k];
  if (Math.hypot(f[0], f[1], f[2]) < 1e-6) f = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  f = unit(f);
  return { c, f, r: cross(f, c) };
}

/** Where a direction lies on the disc (-1 .. 1, up is +y). */
export function onDisc(p: PreviewFrame, dir: readonly number[]): { x: number; y: number } {
  const u = unit(dir);
  const cx = dot(u, p.r), cy = dot(u, p.f);
  const a = Math.acos(Math.max(-1, Math.min(1, dot(u, p.c)))) / Math.PI, t = Math.hypot(cx, cy) || 1;
  return { x: (cx / t) * a, y: (cy / t) * a };
}

/** The disc's pixels (RGBA, PREVIEW_RES square; clear outside the disc) from the ground's height in metres and its terrain. */
export function previewPixels(p: PreviewFrame, ground: (x: number, y: number, z: number) => number, terrain: (x: number, y: number, z: number) => number): Uint8ClampedArray<ArrayBuffer> {
  const R = PREVIEW_RES, { c, f, r } = p;
  const data = new Uint8ClampedArray(R * R * 4), col: V = [0, 0, 0];
  const dirAt = (x: number, y: number): V | null => {
    const rr = Math.hypot(x, y);
    if (rr > 1) return null;
    const a = rr * Math.PI, s = Math.sin(a), co = Math.cos(a);
    const ux = rr > 1e-9 ? x / rr : 0, uy = rr > 1e-9 ? y / rr : 0;
    return [0, 1, 2].map((k) => c[k] * co + (r[k] * ux + f[k] * uy) * s);
  };
  for (let py = 0; py < R; py++)
    for (let px = 0; px < R; px++) {
      const x = ((px + 0.5) / R) * 2 - 1, y = 1 - ((py + 0.5) / R) * 2;
      const d = dirAt(x, y);
      if (!d) continue;
      const o = (py * R + px) * 4;
      const h = ground(d[0], d[1], d[2]);
      const d2 = dirAt(x + 1.6 / R, y - 1.6 / R);
      const h2 = d2 ? ground(d2[0], d2[1], d2[2]) : h;
      landColour(h, terrain(d[0], d[1], d[2]), col);
      const lit = h < 0 ? 1 : Math.max(0.55, Math.min(1.5, 1 + (h - h2) * 0.09));
      // The far side darkens a little towards the rim.
      const rim = 1 - 0.4 * Math.max(0, Math.hypot(x, y) - 0.6) / 0.4;
      for (let k = 0; k < 3; k++) data[o + k] = col[k] * lit * rim;
      data[o + 3] = 255;
    }
  return data;
}
