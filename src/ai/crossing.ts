/**
 * The way to a foe across the sea, for a computer rival's Rising Path: the way with the least water in it, and the first
 * gap on that way. Its Spiritcaller stands on one shore and raises a path to the other, as a player would.
 */
import type { World } from '../sim/world';

type V3 = [number, number, number];

export interface Crossing {
  /** Where she stands (dry ground on this side) and where the path should reach (dry ground beyond, or out to sea). */
  from: V3;
  to: V3;
  /** The water on the way, all gaps together (grid steps, about 3 m each), and in the first gap. */
  water: number;
  first: number;
}

/** Ground lower than this (cm) needs a path; she stands and lands at least this high. */
const DEEP_CM = -65;
const DRY_CM = 40;
/** A step may not climb more than this on land (cm), nor out of the water (a path ramps up to it). */
const CLIMB_CM = 210;
const SHORE_CLIMB_CM = 900;
/** What a step costs on land and over water. */
const LAND_STEP = 1;
const WATER_STEP = 8;

/** The first gap on the way with the least water from `a` to `b` (sphere points), or null when there is none or no way. */
export function findCrossing(world: World, a: readonly number[], b: readonly number[]): Crossing | null {
  const g = world.units.graph, H = world.terrain.heights;
  const h = (p: number): number => H[g.face[p]][g.idx[p]];
  const start = g.nearest(a, g.locate(a)), goal = g.nearest(b, g.locate(b));
  const cost = new Int32Array(g.count).fill(0x7fffffff), from = new Int32Array(g.count).fill(-1);
  // (Costs are small whole numbers: a ring of buckets keeps them in order.)
  const ring: number[][] = Array.from({ length: WATER_STEP + 1 }, () => []);
  cost[start] = 0;
  ring[0].push(start);
  let left = 1;
  for (let c = 0; left > 0 && from[goal] < 0; c++) {
    const now = ring[c % ring.length];
    for (let k = 0; k < now.length; k++) {
      const p = now[k];
      left--;
      if (cost[p] !== c) continue;
      const hp = h(p), wet = hp < DEEP_CM;
      for (let e = g.nStart[p]; e < g.nStart[p + 1]; e++) {
        const n = g.nList[e], hn = h(n), into = hn < DEEP_CM;
        if (!wet && !into && Math.abs(hn - hp) > CLIMB_CM) continue;
        if (wet !== into && Math.max(hn, hp) > SHORE_CLIMB_CM) continue;
        const nc = c + (into ? WATER_STEP : LAND_STEP);
        if (nc >= cost[n]) continue;
        cost[n] = nc;
        from[n] = p;
        ring[nc % ring.length].push(n);
        left++;
      }
    }
    now.length = 0;
  }
  if (from[goal] < 0) return null;
  const way: number[] = [];
  for (let p = goal; p >= 0; p = from[p]) way.push(p);
  way.reverse();
  const water = way.filter((p) => h(p) < DEEP_CM).length;
  const wade = way.findIndex((p) => h(p) < DEEP_CM);
  if (wade < 0) return null;
  let i = wade;
  while (i > 0 && h(way[i]) < DRY_CM) i--;
  let j = wade;
  while (j < way.length - 1 && h(way[j]) < DEEP_CM) j++;
  const first = j - wade;
  while (j < way.length - 1 && h(way[j]) < DRY_CM) j++;
  const at = (p: number): V3 => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  return { from: at(way[i]), to: at(way[Math.min(way.length - 1, j + 1)]), water, first };
}
