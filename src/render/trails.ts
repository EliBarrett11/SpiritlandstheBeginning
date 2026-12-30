/**
 * Step 203: the trails trade wears into the ground. The rules say where traders walk from one Storehouse to the next and how worn
 * the way is (Food.trails); here it becomes trampled earth, in the same mask as the ground round the buildings
 * (groundRules.ts), so the ground, the grass and the plants all follow it. It is drawn in a few steps of depth, so the
 * ground is only redone when one of them is passed. Another tribe's trail is drawn as it was when last seen.
 */
import { TRADE } from '../sim/economy';
import type { Trail } from '../sim/food';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';
import { SITE_STRIDE, TRAIL_MARK } from './groundRules';

/** Steps of depth, and metres between the points it is drawn through. */
export const TRAIL_STEPS = 4;
const STEP_M = 4;

type P3 = readonly [number, number, number];
export interface GroundSpot { x: number; y: number; z: number; r: number }

/** The walked points as an even line: unit directions about STEP_M apart, smoothed so one walker's sidesteps do not show. */
export function trailLine(pts: readonly (readonly number[])[]): P3[] {
  const unit = (p: readonly number[]): P3 => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const far = (a: P3, b: P3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * R;
  const ps = pts.map(unit), out: P3[] = [ps[0]];
  for (const p of ps) if (far(out[out.length - 1], p) >= STEP_M) out.push(p);
  const end = ps[ps.length - 1];
  if (out.length > 1 && far(out[out.length - 1], end) < STEP_M / 2) out.pop();
  out.push(end);
  // (Step 251: three times over, so it winds along the land in long curves.)
  let line = out;
  for (let n = 0; n < 3; n++) line = line.map((p, k) => (k === 0 || k === line.length - 1 ? p : unit([0, 1, 2].map((c) => line[k - 1][c] + 2 * p[c] + line[k + 1][c]))));
  return line;
}

/** How deep a trail is drawn (0: not at all). */
export const trailDepth = (wear: number): number => (wear <= 0 ? 0 : Math.min(TRAIL_STEPS, 1 + Math.trunc((wear * TRAIL_STEPS) / (TRADE.trailMax + 1))));

export class TrailGround {
  private readonly lines = new Map<string, { line: P3[]; depth: Uint8Array; seed: number }>();
  /** Where the ground has to be redone (the caller empties it). */
  readonly spots: GroundSpot[] = [];

  /** Reads the rules; `seen`: whether the player sees this place now. True when something drawn has changed. */
  update(trails: readonly Trail[], seen: (village: number, dir: P3) => boolean): boolean {
    let changed = false;
    const now = new Map(trails.map((t) => [`${t.village}.${t.id}`, t]));
    for (const [key, t] of now)
      if (!this.lines.has(key)) {
        const line = trailLine(t.pts);
        this.lines.set(key, { line, depth: new Uint8Array(line.length - 1), seed: (t.a * 0.618 + t.b * 0.377) % 1 });
      }
    for (const [key, l] of this.lines) {
      const t = now.get(key), depth = trailDepth(t?.wear ?? 0), village = Number(key.split('.')[0]);
      for (let k = 0; k < l.depth.length; k++) {
        if (l.depth[k] === depth || !seen(village, l.line[k])) continue;
        l.depth[k] = depth;
        const [x, y, z] = l.line[k];
        this.spots.push({ x: x * R, y: y * R, z: z * R, r: STEP_M * 2 });
        changed = true;
      }
      if (!t && l.depth.every((d) => !d)) this.lines.delete(key);
    }
    return changed;
  }

  /** Each trail as far as it is drawn, for what stands along it (routeMarks.ts). */
  drawn(): { line: readonly P3[]; depth: Uint8Array; village: number; seed: number }[] {
    return [...this.lines].map(([key, l]) => ({ line: l.line, depth: l.depth, village: Number(key.split('.')[0]), seed: l.seed }));
  }

  /** The buildings' sites with the trails' pieces after them, for setBuildingSites. */
  withSites(sites: Float32Array): Float32Array {
    const rows: number[] = [];
    for (const l of this.lines.values())
      l.depth.forEach((d, k) => {
        if (d) rows.push(...l.line[k], ...l.line[k + 1], TRAIL_MARK, k, l.seed, d / TRAIL_STEPS);
      });
    if (!rows.length) return sites;
    const out = new Float32Array(sites.length + rows.length);
    out.set(sites);
    out.set(rows, sites.length);
    if (out.length % SITE_STRIDE) throw new Error('trail rows');
    return out;
  }
}
