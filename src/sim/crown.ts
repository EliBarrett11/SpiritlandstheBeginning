import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';
import { restingLevel, type Lake } from './lakes';

/**
 * Natural landmarks, large: the Broken Crown. An old volcano's rim, about 80-110 m across, standing 12-18 m over a
 * flat crater floor with a lake in the middle. The rim is a wall all round (too steep to climb) with a jagged, broken
 * crest, except for one breach: a gap in the rim with a ramp down to the land outside. A natural fortress with one
 * entrance. Made in the rules from the seed (own random stream), after the terraces and before the hill lakes; the
 * crater lake is a hill lake like the others (it follows the land after spells). Integer-only and deterministic.
 */
export const CROWN = {
  /** Crest radius, grid cells (about 3 m each). */
  crestCells: [13, 16] as const,
  /** Rim height over the crater floor, cm. */
  rimCm: [1200, 1800] as const,
  /** Crater floor width between the rim's foot and the lake, cells. */
  floorCells: 4,
  /** The floor stands this far above the land round the rim, cm (the breach ramp climbs to it). */
  floorRaiseCm: 150,
  /** Breach half-width, cells (in 1/256: 2.5 cells, a gap about 15 m wide). */
  gapHalf256: 640,
  /** Breach ramp slope, cm per cell (about 20 degrees: walkable). */
  rampCm: 110,
  /** Outer wall slope, cm per cell (steep: a wall). */
  wallCm: 450,
  /** Lake depth in the middle, cm, and the shallow edge below the floor, cm. */
  lakeDepthCm: [450, 700] as const,
  edgeCm: 40,
  /** Land the crown may stand on, cm (not beaches, not peaks). */
  groundCm: [300, 3200] as const,
  /** Land under the rim may not vary more than this, cm. */
  spreadCm: 3600,
  /** Clear of village sites, metres past the crest. */
  villageM: 80,
  /** Carved out to this many cells past the crest (the outer wall and the ramp). */
  reachCells: 13,
  /** Rivers stay this many cells clear of the crest. */
  riverClearCells: 6,
};

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);

/** 16 compass directions on the face grid, times 1024 (cos, sin of k * 22.5 degrees). */
const DIRS: readonly (readonly [number, number])[] = [
  [1024, 0], [946, 392], [724, 724], [392, 946], [0, 1024], [-392, 946], [-724, 724], [-946, 392],
  [-1024, 0], [-946, -392], [-724, -724], [-392, -946], [0, -1024], [392, -946], [724, -724], [946, -392],
];

export interface Crown {
  readonly face: number;
  readonly ci: number;
  readonly cj: number;
  /** Crest radius, cells; crater floor and lake radius, cells. */
  readonly crestCells: number;
  readonly floorCells: number;
  readonly lakeCells: number;
  /** The breach direction (index into the 16 compass directions on the face grid, cos/sin times 1024). */
  readonly gapDir: number;
  readonly gx: number;
  readonly gy: number;
  /** Crater floor height and crest height (before the jagged teeth), cm. */
  readonly floorCm: number;
  readonly crestCm: number;
}

/** Statistics of the last carving (tests). */
export const crownStats = { tried: 0, reverted: 0, uneven: 0, cands: 0 };

/** Cheap integer hash of a few numbers, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0xc2b2ae35, 0x27d4eb2f) ^ Math.imul(c, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/**
 * Carves the Broken Crown into the height grid and returns it with its crater lake, or null when no site fits.
 * The lake is returned unpainted: carveLakes takes it as its first lake.
 */
export function carveCrown(heights: Int32Array[], seed: number, villages: readonly CubePoint[]): { crown: Crown; lake: Lake } | null {
  const C = CROWN;
  const rng = new Rng((seed ^ 0x63726f77) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const pad = C.crestCells[1] + C.reachCells + 2;
  const crestM = C.crestCells[1] * 3;
  const far = um(crestM + C.villageM);
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const h = heights[f][pointIndex(i, j)];
        if (h < C.groundCm[0] || h > C.groundCm[1]) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < far * far)) continue;
        cands.push({ f, i, j });
      }
  crownStats.tried = 0;
  crownStats.reverted = 0;
  crownStats.uneven = 0;
  crownStats.cands = cands.length;
  for (let tries = 0; tries < 300 && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const rc = C.crestCells[0] + rng.nextInt(C.crestCells[1] - C.crestCells[0] + 1);
    const rim = C.rimCm[0] + rng.nextInt(C.rimCm[1] - C.rimCm[0] + 1);
    const depth = C.lakeDepthCm[0] + rng.nextInt(C.lakeDepthCm[1] - C.lakeDepthCm[0] + 1);
    const teeth = rng.nextInt(1 << 20);
    crownStats.tried++;
    const hs = heights[c.f];
    // The land under the rim: fairly even, all above the beaches.
    let lo = Infinity, hi = -Infinity, sum = 0, n = 0;
    for (let dj = -rc - 3; dj <= rc + 3; dj++)
      for (let di = -rc - 3; di <= rc + 3; di++) {
        const q = di * di + dj * dj;
        if (q < (rc - 3) * (rc - 3) || q > (rc + 3) * (rc + 3)) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        if (h < lo) lo = h;
        if (h > hi) hi = h;
        sum += h;
        n++;
      }
    if (lo < C.groundCm[0] - 100 || hi - lo > C.spreadCm) { crownStats.uneven++; continue; }
    const floor = Math.trunc(sum / n) + C.floorRaiseCm;
    const crest = Math.min(5800, floor + rim);
    // The breach faces the highest land just outside the rim (the shortest ramp).
    let gapDir = 0, best = -Infinity;
    const ro = rc + 6;
    for (let d = 0; d < 16; d++) {
      const h = hs[pointIndex(c.i + Math.round((DIRS[d][0] * ro) / 1024), c.j + Math.round((DIRS[d][1] * ro) / 1024))];
      if (h > best) { best = h; gapDir = d; }
    }
    const [gx, gy] = DIRS[gapDir];
    const rf = rc - 3, rl = rf - C.floorCells;
    const saved: [number, number][] = [];
    const set = (k: number, h: number): void => {
      if (hs[k] === h) return;
      saved.push([k, hs[k]]);
      hs[k] = h;
    };
    const R = rc + C.reachCells;
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++) {
        const q = di * di + dj * dj;
        if (q > R * R) continue;
        const k = pointIndex(c.i + di, c.j + dj);
        const g = hs[k];
        // Distance from the middle in 1/256 cells.
        const d = isqrt(q * 65536);
        // The breach: along its axis, within its half-width.
        const along = di * gx + dj * gy, perp = Math.abs(di * gy - dj * gx);
        const inGap = along > 0 && Math.trunc((perp * 256) / 1024) <= C.gapHalf256 && d > (rl << 8);
        // Jagged crest: teeth by direction (the unit direction quantised), up to 4 m low or 3 m high.
        let tooth = 0;
        if (d > 0) {
          const ux = Math.round((di * 6 * 256) / d), uy = Math.round((dj * 6 * 256) / d);
          tooth = Math.trunc(((hash(ux, uy, teeth) - 560) * 700) / 1024);
        }
        const top = crest + tooth;
        let h: number;
        if (d <= rf << 8) h = floor;
        else if (d <= (rc - 1) << 8) h = floor + Math.trunc(((top - floor) * (d - (rf << 8))) / (2 << 8));
        else if (d <= (rc + 1) << 8) h = top;
        else h = Math.max(g, top - Math.trunc((C.wallCm * (d - ((rc + 1) << 8))) / 256));
        if (inGap) {
          if (d <= (rc + 1) << 8) h = floor;
          else {
            const run = Math.trunc((C.rampCm * (d - ((rc + 1) << 8))) / 256);
            h = g < floor ? Math.max(g, floor - run) : Math.min(g, floor + run);
          }
        }
        // The crater lake's bowl: a shallow wading edge, then deep.
        if (q <= rl * rl) {
          const fr = Math.trunc(((rl * rl - q) * 1024) / (rl * rl));
          h = floor - C.edgeCm - Math.trunc((depth * fr * fr) / (1024 * 1024));
        }
        set(k, h);
      }
    const lake: Lake = { face: c.f, ci: c.i, cj: c.j, rCells: rl, regionCells: rc + 2, level: 0, target: 0, points: [], clearCells: rc - rl + C.riverClearCells };
    const lv = restingLevel(hs, lake);
    if (lv <= 0 || lv > floor) {
      for (let s = saved.length - 1; s >= 0; s--) hs[saved[s][0]] = saved[s][1];
      crownStats.reverted++;
      continue;
    }
    lake.level = lv;
    lake.target = lv;
    const crown: Crown = { face: c.f, ci: c.i, cj: c.j, crestCells: rc, floorCells: rf, lakeCells: rl, gapDir, gx, gy, floorCm: floor, crestCm: crest };
    return { crown, lake };
  }
  return null;
}

/** Whether a point lies inside the crown's crest circle (on its face). */
export function inCrown(crown: Crown | null, face: number, k: number, padCells = 0): boolean {
  if (!crown || crown.face !== face) return false;
  const di = (k % S) - crown.ci, dj = ((k / S) | 0) - crown.cj, r = crown.crestCells + padCells;
  return di * di + dj * dj <= r * r;
}
