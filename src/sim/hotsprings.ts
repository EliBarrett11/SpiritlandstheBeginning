import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { Rng } from './rng';

/**
 * Natural landmarks, large: the Steaming Springs. A field of bare, mineral-crusted rock about 45 m across with a few
 * hot pools and two geysers. Anyone standing in a pool heals fast (5 health a second, against 1 every 10 s normally);
 * each geyser erupts about every 40 s and throws anyone on or beside its vent. The pools are shallow (no wading or
 * drowning rules: knee-deep hot water). Made in the rules from the seed (own random stream), after the Riven Gorge and
 * before the hill lakes, which keep clear of it; nothing grows or lies on the field. Integer-only and deterministic.
 */
export const HOTSPRINGS = {
  /** The field's radius, cells (about 3 m each); it eases into the land over edgeCells more. */
  radiusCells: 7,
  edgeCells: 3,
  /** Pools: how many, their radius (cells) and depth in the middle (cm). */
  pools: [3, 5] as const,
  poolCells: [1, 2] as const,
  poolDepthCm: 70,
  /** The ground it may lie on, cm, and how uneven, cm. */
  groundCm: [250, 3000] as const,
  spreadCm: 900,
  /** Clear of village sites, metres past the field. */
  villageM: 55,
  /** Geysers: a blast every periodTicks (each its own), lasting blastTicks (render); who is thrown (within reachCm of
   *  the vent on the blast's first tick) and how far (cm). */
  geysers: 2,
  periodTicks: [380, 440] as const,
  blastTicks: 40,
  reachCm: 320,
  knockCm: 900,
  /** Healing in a pool: 1 health every healEvery ticks. */
  healEvery: 2,
};

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);

export interface HotPool {
  readonly i: number;
  readonly j: number;
  readonly r: number;
  /** Its water level (the pool's rim, a little under), cm. */
  readonly levelCm: number;
}

export interface Geyser {
  readonly i: number;
  readonly j: number;
  /** Integer sphere position of the vent. */
  readonly pos: Vec3i;
  readonly period: number;
  readonly phase: number;
}

export interface HotSprings {
  readonly face: number;
  readonly ci: number;
  readonly cj: number;
  readonly rCells: number;
  /** The field's ground level, cm. */
  readonly floorCm: number;
  readonly pools: readonly HotPool[];
  readonly geysers: readonly Geyser[];
  /** Points in the pools' water (face * FACE_POINTS + k, sorted): standing there heals. */
  readonly poolPoints: readonly number[];
}

/** True on a blast's first tick for geyser g. */
export function geyserBlows(g: Geyser, tick: number): boolean {
  return (tick + g.phase) % g.period === 0;
}

/** Ticks since geyser g's last blast began. */
export function sinceGeyser(g: Geyser, tick: number): number {
  return (tick + g.phase) % g.period;
}

/** Whether the point lies on the field (with its edge band). */
export function onHotSprings(h: HotSprings | null, face: number, k: number): boolean {
  if (!h || h.face !== face) return false;
  const di = (k % (N + 1)) - h.ci, dj = ((k / (N + 1)) | 0) - h.cj, r = h.rCells + HOTSPRINGS.edgeCells;
  return di * di + dj * dj <= r * r;
}

/** Places and shapes the Steaming Springs, or null where no site fits. `avoid`: other landmarks (face, cells).
 *  Step 93: `only`, where given, says which points the field may cover (the Ashlands). */
export function carveHotSprings(heights: Int32Array[], seed: number, villages: readonly CubePoint[], avoid: readonly { face: number; ci: number; cj: number; r: number }[], only?: (face: number, k: number) => boolean): HotSprings | null {
  const H = HOTSPRINGS;
  const rng = new Rng((seed ^ 0x686f7473) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const R = H.radiusCells, E = R + H.edgeCells;
  const pad = E + 4;
  const far = um(R * 3 + H.villageM);
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const h = heights[f][pointIndex(i, j)];
        if (h < H.groundCm[0] || h > H.groundCm[1]) continue;
        if (only && !only(f, pointIndex(i, j))) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + E + 4) ** 2)) continue;
        cands.push({ f, i, j });
      }
  for (let tries = 0; tries < 200 && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const hs = heights[c.f];
    let lo = Infinity, hi = -Infinity, sum = 0, n = 0;
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++) {
        if (di * di + dj * dj > R * R) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        // (Step 93: every point of the field in the allowed land, or the site is refused below.)
        if (only && !only(c.f, pointIndex(c.i + di, c.j + dj))) lo = -Infinity;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        sum += h;
        n++;
      }
    if (lo < H.groundCm[0] - 100 || hi - lo > H.spreadCm) continue;
    const floor = Math.trunc(sum / n);
    // Pools: spread round the field, apart from each other.
    const np = H.pools[0] + rng.nextInt(H.pools[1] - H.pools[0] + 1);
    const pools: { i: number; j: number; r: number }[] = [];
    for (let t = 0; t < 40 && pools.length < np; t++) {
      const di = rng.nextInt(2 * R - 3) - (R - 2), dj = rng.nextInt(2 * R - 3) - (R - 2);
      const r = H.poolCells[0] + rng.nextInt(H.poolCells[1] - H.poolCells[0] + 1);
      if (di * di + dj * dj > (R - r - 1) * (R - r - 1)) continue;
      if (pools.some((p) => (p.i - c.i - di) ** 2 + (p.j - c.j - dj) ** 2 < (p.r + r + 2) ** 2)) continue;
      pools.push({ i: c.i + di, j: c.j + dj, r });
    }
    if (pools.length < H.pools[0]) continue;
    // Geysers: on open crust, clear of the pools and each other.
    const gs: { i: number; j: number }[] = [];
    for (let t = 0; t < 40 && gs.length < H.geysers; t++) {
      const di = rng.nextInt(2 * R - 3) - (R - 2), dj = rng.nextInt(2 * R - 3) - (R - 2);
      if (di * di + dj * dj > (R - 2) * (R - 2)) continue;
      const i = c.i + di, j = c.j + dj;
      if (pools.some((p) => (p.i - i) ** 2 + (p.j - j) ** 2 < (p.r + 2) ** 2)) continue;
      if (gs.some((g) => (g.i - i) ** 2 + (g.j - j) ** 2 < 16)) continue;
      gs.push({ i, j });
    }
    if (gs.length < H.geysers) continue;
    // Shape it: the field level (a low mound of crust round each geyser), easing into the land; then the pools.
    for (let dj = -E; dj <= E; dj++)
      for (let di = -E; di <= E; di++) {
        const q = di * di + dj * dj;
        if (q > E * E) continue;
        const k = pointIndex(c.i + di, c.j + dj);
        let t = floor;
        for (const g of gs) {
          const gq = (c.i + di - g.i) ** 2 + (c.j + dj - g.j) ** 2;
          if (gq <= 4) t = Math.max(t, floor + 60 - gq * 12);
        }
        if (q <= R * R) hs[k] = t;
        else {
          // Edge band: share of the way out, 0..1024, eased.
          const a = Math.trunc(((q - R * R) * 1024) / (E * E - R * R));
          hs[k] = t + Math.trunc(((hs[k] - t) * a) / 1024);
        }
      }
    const out: HotPool[] = [];
    const poolPoints: number[] = [];
    for (const p of pools) {
      for (let dj = -p.r; dj <= p.r; dj++)
        for (let di = -p.r; di <= p.r; di++) {
          const q = di * di + dj * dj;
          if (q > p.r * p.r) continue;
          const k = pointIndex(p.i + di, p.j + dj);
          const fr = Math.trunc(((p.r * p.r - q) * 1024) / (p.r * p.r));
          hs[k] = floor - 15 - Math.trunc((H.poolDepthCm * fr) / 1024);
          poolPoints.push(c.f * FACE_POINTS + k);
        }
      out.push({ i: p.i, j: p.j, r: p.r, levelCm: floor - 10 });
    }
    const geysers: Geyser[] = gs.map((g) => {
      const period = H.periodTicks[0] + rng.nextInt(H.periodTicks[1] - H.periodTicks[0] + 1);
      return { i: g.i, j: g.j, pos: spherifyInt(cubePos(c.f, g.i, g.j)), period, phase: rng.nextInt(period) };
    });
    poolPoints.sort((a, b) => a - b);
    return { face: c.f, ci: c.i, cj: c.j, rCells: R, floorCm: floor, pools: out, geysers, poolPoints };
  }
  return null;
}
