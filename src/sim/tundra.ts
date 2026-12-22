import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { FROSTMOOR } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { LakeSet } from './lakes';

/**
 * Terrain types, step 86: the shape of the Frostmoor (the tundra), carved into the heights where the terrain map says
 * Frostmoor. Pure, integer-only and seeded (own random stream), so a planet without tundra is untouched.
 *  - Frost ridges: long, narrow, broken ridges of frost-split rock rising out of the moor (RIDGES).
 *  - Hummocks: the moor itself is lumpy at a small scale (frost heave), a few tens of centimetres.
 * Its lakes and rivers freeze over (FrozenWater below): walkable until a land spell cracks the ice.
 */
export const RIDGES = {
  /** Size of the ridge pattern (metres) and the most a ridge rises (cm). */
  sizeM: 55,
  riseCm: 420,
  /** Only the crest of the pattern rises: the top part of the ridged noise (of 1024) above this. */
  crestFrom: 700,
};
export const HUMMOCKS = { sizeM: 7, cm: 35 };

/**
 * Step 86: the tundra's twists. Snow (Frostmoor ground at or above snowCm) is slow going (walkPct). About half the
 * woods' wood (treePct of the woods' forest density, plus the open-ground scatter). Lakes and rivers on Frostmoor are
 * frozen: people walk across them as if on land. Any change to the ground (a land spell) within crackCells of the ice
 * cracks it open: the water is water again (deep water drowns) for refreezeTicks ticks (10 a second), then it freezes.
 */
export const TUNDRA_RULES = {
  snowCm: 1250,
  walkPct: 85,
  treePct: 45,
  /** Snow walking starts this far from a village site (the village floor is trodden). */
  villageM: 48,
  crackCells: 4,
  refreezeTicks: 1800,
};

/** Village floors: no ridges within this many metres of a village site, fading in over the next 25 m. */
const VILLAGE_CLEAR_M = 70;

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  if (b === a) return x < a ? 0 : 1024;
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};

/** What the tundra carved, for the game and the look. */
export interface TundraShapes {
  /** Grid points raised into frost ridges. */
  ridgePoints: number;
  /** Highest ridge rise, cm. */
  maxRiseCm: number;
}

/** Per face, per point: Frostmoor weight 0..256 (softened), or null when the planet has no tundra. */
export function tundraWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, FROSTMOOR);
}

/** Frost ridges and hummocks (before the lakes and rivers). Returns null on a planet with no tundra. */
export function shapeTundra(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): TundraShapes | null {
  const tw = tundraWeights(map);
  if (!tw) return null;
  const rng = new Rng((seed ^ 0x74756e64) | 0);
  const saltR = rng.nextU32() | 0, saltH = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  const ridgeField = um(RIDGES.sizeM), humField = um(HUMMOCKS.sizeM);
  const shapes: TundraShapes = { ridgePoints: 0, maxRiseCm: 0 };
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = tw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        if (w[k] === 0 || h <= 0) continue;
        const s = spherifyInt(cubePos(f, i, j));
        let best = Infinity;
        for (const v of vpos) best = Math.min(best, d2(s, v));
        const fade = best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
        const shore = smoothI(60, 300, h);
        const keep = Math.floor((fade * shore) / 1024);
        // Ridged noise: 1024 on the noise's zero line, falling either side; only the crest rises.
        const n = gradNoise(s[0], s[1], s[2], ridgeField, saltR);
        const ridged = 1024 - Math.min(1024, Math.floor((Math.abs(n) * 1024) / 12000));
        const crest = ridged > RIDGES.crestFrom ? Math.floor(((ridged - RIDGES.crestFrom) * 1024) / (1024 - RIDGES.crestFrom)) : 0;
        let rise = Math.floor((((crest * crest) >> 10) * RIDGES.riseCm) / 1024);
        rise = Math.floor((rise * keep) / 1024);
        const hum = Math.floor((((gradNoise(s[0], s[1], s[2], humField, saltH) * HUMMOCKS.cm) >> 15) * keep) / 1024);
        const nh = h + Math.trunc(((rise + hum) * w[k]) / 256);
        if (rise > 20) {
          shapes.ridgePoints++;
          shapes.maxRiseCm = Math.max(shapes.maxRiseCm, rise);
        }
        hs[k] = nh;
      }
  }
  return shapes;
}

/** Per walking-graph point: 1 on snow (Frostmoor at or above the snow line, off the village floors). */
export function snowPoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[]): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(FROSTMOOR))) return out;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(TUNDRA_RULES.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    if (kind[f][k] !== FROSTMOOR || heights[f][k] < TUNDRA_RULES.snowCm) continue;
    const pos = spherifyInt(cubePos(f, k % S, Math.floor(k / S)));
    if (vs.some((v) => d2(v, pos) < clear * clear)) continue;
    out[p] = 1;
  }
  return out;
}

/**
 * Step 86: the frozen water of the Frostmoor. A lake or river point on Frostmoor is ice (walkable) unless it has been
 * cracked open: then it is water for refreezeTicks ticks. Points that change state are reported to the lake set's
 * changed list, so the walkers work out the water again.
 */
export class FrozenWater {
  /** Per face: 1 where the terrain is Frostmoor. */
  private readonly cold: Uint8Array[];
  /** Per face: ticks until the point freezes again (0 = frozen). */
  readonly open: Uint16Array[];
  /** Open points (face * FACE_POINTS + k), to count down. */
  private readonly active: number[] = [];
  /** Counts cracks and refreezes (the look redraws the ice when it moves). */
  version = 0;

  constructor(map: TerrainMap) {
    this.cold = [];
    this.open = [];
    for (let f = 0; f < 6; f++) {
      const c = new Uint8Array(FACE_POINTS);
      const kind = map.kind[f];
      if (kind) for (let k = 0; k < FACE_POINTS; k++) if (kind[k] === FROSTMOOR) c[k] = 1;
      this.cold.push(c);
      this.open.push(new Uint16Array(FACE_POINTS));
    }
  }

  /** Whether the point's water (if any) is frozen. */
  frozen(face: number, k: number): boolean {
    return this.cold[face][k] === 1 && this.open[face][k] === 0;
  }

  /** The ground changed at (face, i, j): crack the ice within crackCells (on the same face). */
  crack(face: number, i: number, j: number, lakes: LakeSet): void {
    const r = TUNDRA_RULES.crackCells;
    const lv = lakes.level[face], cold = this.cold[face], open = this.open[face];
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const x = i + di, y = j + dj;
        if (x < 0 || y < 0 || x > N || y > N || di * di + dj * dj > r * r) continue;
        const k = pointIndex(x, y);
        if (!cold[k] || lv[k] <= 0) continue;
        if (open[k] === 0) {
          this.version++;
          this.active.push(face * FACE_POINTS + k);
          lakes.changed.push(face * FACE_POINTS + k);
        }
        open[k] = TUNDRA_RULES.refreezeTicks;
      }
  }

  /** One tick: open water freezes again when its time runs out. */
  step(lakes: LakeSet): void {
    if (!this.active.length) return;
    let n = 0;
    for (const g of this.active) {
      const f = (g / FACE_POINTS) | 0, k = g % FACE_POINTS;
      const o = this.open[f];
      if (o[k] > 0) o[k]--;
      if (o[k] === 0) {
        lakes.changed.push(g);
        this.version++;
      }
      else this.active[n++] = g;
    }
    this.active.length = n;
  }

  /** Open (cracked) points, for the look. */
  openCount(): number {
    return this.active.length;
  }
}
