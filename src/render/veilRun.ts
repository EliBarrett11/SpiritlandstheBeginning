/**
 * The way the mist wolves run (Mist Veil): out of the mist round her, over the ground to those she hides, once round them,
 * and away to nothing. Flat metres on the ground round the target; pure, tested. Graphics only.
 */
/** Something in the way: where (m from the target) and how wide; a rock is leapt over, anything else run round. */
export interface InWay { x: number; y: number; r: number; high: number }
export interface WolfWay {
  /** Where it starts, the way straight in (its length) and where round the circle that ends; the circle it runs. */
  sx: number; sy: number; straight: number; at: number; r: number;
  /** How far it runs in all; when it sets off. */
  all: number; late: number;
}
export interface WolfAt { x: number; y: number; s: number; v: number }

const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const frac = (x: number): number => x - Math.floor(x);

/** The ways of a pack of n from (sx, sy) round the target with a circle of r metres. */
export function packWays(sx: number, sy: number, r: number, n: number): WolfWay[] {
  const D = Math.hypot(sx, sy), ix = D > 0.01 ? -sx / D : 1, iy = D > 0.01 ? -sy / D : 0;
  return Array.from({ length: n }, (_, i) => {
    // (A loose arrowhead: the first in front, the others behind it to either side.)
    const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1, wide = side * row * (0.95 + 0.3 * frac(i * 0.618)), back = row * 0.75 + 0.5 * frac(i * 0.37) - 0.9;
    const x = sx - ix * back - iy * wide, y = sy - iy * back + ix * wide, d = Math.hypot(x, y), ring = r * (0.5 + 0.34 * frac(i * 0.618 + 0.2));
    const far = d > ring * 1.05, a = Math.atan2(y, x), at = far ? a + Math.acos(ring / d) : a;
    const straight = far ? Math.sqrt(d * d - ring * ring) : 0;
    return { sx: x, sy: y, straight, at, r: ring, all: straight + ring * Math.PI * (2.05 + 0.5 * frac(i * 0.77)), late: 0.05 * row + 0.05 * frac(i * 0.43) };
  });
}

/** Where on its way a wolf is after s metres. */
export function onWay(w: WolfWay, s: number, out: { x: number; y: number }): void {
  if (s < w.straight) {
    const k = s / w.straight, tx = Math.cos(w.at) * w.r, ty = Math.sin(w.at) * w.r;
    out.x = w.sx + (tx - w.sx) * k;
    out.y = w.sy + (ty - w.sy) * k;
    return;
  }
  const run = s - w.straight, a = w.at + run / w.r, d0 = Math.hypot(w.sx, w.sy);
  // (Set off inside the circle, it winds out on to it.)
  const d = w.straight > 0 ? w.r : d0 + (w.r - d0) * smooth(0, w.r * 2, run);
  out.x = Math.cos(a) * d;
  out.y = Math.sin(a) * d;
}

/** How fast the pack runs (m/s) over this far, so it comes in just as the spell takes hold. */
export const packSpeed = (far: number): number => Math.min(23, Math.max(9, far / 0.95));

/** Round what is in the way: how far it is pushed aside, and how high it leaps (0..1 of its leap). */
export function past(p: { x: number; y: number }, ways: readonly InWay[]): number {
  let leap = 0;
  for (const o of ways) {
    const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 0.01;
    if (o.high > 0) { leap = Math.max(leap, smooth(o.r + 2.1, o.r + 0.2, d)); continue; }
    const clear = o.r + 0.9;
    if (d < clear) { const k = (clear - d) / d; p.x += dx * k; p.y += dy * k; }
  }
  return leap;
}
