/**
 * Step 212 (Elliott: vehicles selectable, and clear when someone is sent into one): canoes and balloons under the mouse,
 * picked by the camera ray against their drawn shape (hull and sail; basket, ropes and envelope), and what the selected
 * people could do with one. Pure: numbers and the rules only.
 */
import { BALLOON, type Vessel, type Vessels } from '../sim/vessels';

/** One vessel to test: its id, kind, frame (unit up, unit heading) and the height of its floor over the sphere (m). */
export interface VesselItem { id: number; kind: number; up: readonly number[]; fwd: readonly number[]; base: number }

/** Boxes (m, in the vessel's frame: x across, y up, z along): the middle, then the half sizes. The kit's sizes (vesselKit.ts) and a margin. */
type Box = readonly [number, number, number, number, number, number];
const CANOE: readonly Box[] = [[0, 0.5, 0, 0.8, 0.9, 3.5], [0, 2.5, 0.1, 0.35, 1.4, 1.8]];
const BASKET: readonly Box[] = [[0, 0.8, 0, 1.15, 1.1, 1.15], [0, 3.2, 0, 1.1, 1.4, 1.1]];
/** The balloon's envelope: an egg this high over the floor, with these half sizes (m). */
const EGG = { y: 8.2, x: 3.4, h: 4.0, z: 4.1 } as const;

function hitBox(o: readonly number[], d: readonly number[], b: Box): number {
  let t0 = 0, t1 = Infinity;
  for (let k = 0; k < 3; k++) {
    const lo = b[k] - b[k + 3] - o[k], hi = b[k] + b[k + 3] - o[k];
    if (Math.abs(d[k]) < 1e-9) {
      if (lo > 0 || hi < 0) return Infinity;
      continue;
    }
    const a = lo / d[k], c = hi / d[k];
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 <= t1 ? t0 : Infinity;
}
function hitEgg(o: readonly number[], d: readonly number[]): number {
  const p = [o[0] / EGG.x, (o[1] - EGG.y) / EGG.h, o[2] / EGG.z], v = [d[0] / EGG.x, d[1] / EGG.h, d[2] / EGG.z];
  const a = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], b = p[0] * v[0] + p[1] * v[1] + p[2] * v[2], c = p[0] * p[0] + p[1] * p[1] + p[2] * p[2] - 1;
  const q = b * b - a * c;
  if (q < 0) return Infinity;
  const t = (-b - Math.sqrt(q)) / a;
  return t >= 0 ? t : Infinity;
}

/** The vessel the ray (origin o, unit direction d) meets first and how far off (m), or null. R: the sphere's radius. */
export function pickVessel(o: readonly number[], d: readonly number[], items: readonly VesselItem[], R: number): { id: number; t: number } | null {
  let best: { id: number; t: number } | null = null;
  for (const it of items) {
    const u = it.up, l = it.fwd[0] * u[0] + it.fwd[1] * u[1] + it.fwd[2] * u[2];
    const f0 = [it.fwd[0] - u[0] * l, it.fwd[1] - u[1] * l, it.fwd[2] - u[2] * l], n = Math.hypot(f0[0], f0[1], f0[2]) || 1;
    const f = [f0[0] / n, f0[1] / n, f0[2] / n], s = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
    const h = R + it.base, rel = [o[0] - u[0] * h, o[1] - u[1] * h, o[2] - u[2] * h];
    const into = (a: readonly number[]): number[] => [s, u, f].map((x) => a[0] * x[0] + a[1] * x[1] + a[2] * x[2]);
    const p = into(rel), v = into(d);
    let t = Math.min(...(it.kind === BALLOON ? BASKET : CANOE).map((b) => hitBox(p, v, b)));
    if (it.kind === BALLOON) t = Math.min(t, hitEgg(p, v));
    if (t < Infinity && (!best || t < best.t)) best = { id: it.id, t };
  }
  return best;
}

/**
 * What people of `village` could do with a vessel: 'climb' in, 'take' it (an empty one of another tribe becomes theirs),
 * or not: it is 'full', an enemy crew holds it ('held'), or it is 'away' (in the air, or out on the water).
 */
export type Boarding = 'climb' | 'take' | 'full' | 'held' | 'away';
export function boarding(VS: Vessels, v: Vessel, village: number): Boarding {
  const n = VS.aboard(v);
  if (VS.boardPoint(v) < 0) return 'away';
  if (v.village !== village) return n ? 'held' : 'take';
  return n < v.seats.length ? 'climb' : 'full';
}
