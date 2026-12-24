/**
 * Step 103: the match setup's planet preview, the plain maths: the whole planet as one disc centred on your village, the
 * rival straight up: distance from the centre is the angle round the planet (the far side is the rim). Land and sea are
 * shaded by height. The pixels are made in the setup's worker (setupWorker.ts); the village marks are drawn over them.
 */
import { groundColour } from './minimapMath';

type V = number[];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The preview's pixel grid (square). */
export const PREVIEW_RES = 150;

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

/** The disc's pixels (RGBA, PREVIEW_RES square; clear outside the disc) from the ground's height in metres. */
export function previewPixels(p: PreviewFrame, ground: (x: number, y: number, z: number) => number): Uint8ClampedArray<ArrayBuffer> {
  const R = PREVIEW_RES, { c, f, r } = p;
  const data = new Uint8ClampedArray(R * R * 4);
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
      const d2 = dirAt(x + 1.5 / R, y + 1.5 / R);
      const h2 = d2 ? ground(d2[0], d2[1], d2[2]) : h;
      const col = groundColour(h, Math.max(0.6, Math.min(1.35, 1 + (h - h2) * 0.08)));
      // The far side darkens a little towards the rim.
      const rim = 1 - 0.35 * Math.max(0, Math.hypot(x, y) - 0.6) / 0.4;
      data[o] = ((col >> 16) & 255) * rim;
      data[o + 1] = ((col >> 8) & 255) * rim;
      data[o + 2] = (col & 255) * rim;
      data[o + 3] = 255;
    }
  return data;
}
