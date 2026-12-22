import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { bigLandmarks, CLASSIC, FROSTMOOR, landmarkCount, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { Lake, LakeSet } from './lakes';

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
  /** Step 88: the Frozen Falls: a crag whose lip (ci, cj) faces (di, dj), lipCm high, over a frozen pool. */
  frozenFalls: { face: number; ci: number; cj: number; di: number; dj: number; lipCm: number; poolCm: number } | null;
  /** Step 88: the Glacier Tongue: its front at (ci, cj) on the shore, running lenCells inland along (di, dj),
   * halfCells either side; crevasses across it at these steps from the front (each leaves one end open). */
  glacier: { face: number; ci: number; cj: number; di: number; dj: number; lenCells: number; halfCells: number; crevasses: number[] } | null;
  /** Step 88: frozen beast tusks sticking out of the ground (look only). */
  tusks: { face: number; ci: number; cj: number }[];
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
  const shapes: TundraShapes = { ridgePoints: 0, maxRiseCm: 0, frozenFalls: null, glacier: null, tusks: [] };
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

/**
 * Step 88 (terrain types P10): the tundra's landmarks. The Frozen Falls: a crag rising out of the moor whose stream
 * froze as it fell: a column of ice down its sheer face onto a frozen pool. The Glacier Tongue: a long tongue of ice
 * running down to the sea, ending in an ice cliff over the water, cut by crevasses (each crossed only at one end).
 * Frozen beast tusks: huge old tusks curving out of the ground (look only).
 */
export const TUNDRA_MARKS = {
  fallRiseCm: 900,
  /** The crag: how far back its top runs (cells) before sloping away, and how wide (cells either side). */
  fallBackCells: 6,
  fallHalfCells: 5,
  /** The pool: its middle this many cells out from the lip, radius (cells), depth (cm). */
  poolOut: 4,
  poolCells: 3,
  poolDepthCm: 120,
  fallVillageM: 85,
  glacierLen: 18,
  glacierHalf: 4,
  /** Ice thickness at the front and halfway up (cm); it thins to nothing at the back. */
  glacierFrontCm: 800,
  glacierMidCm: 650,
  crevasseCm: 450,
  glacierVillageM: 80,
  tusks: 5,
  tuskVillageM: 50,
};

/** Hash 0..1023. */
function th(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x9e3779b1) ^ Math.imul(b ^ 0x165667b1, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/** The tundra's landmarks (after the lakes and rivers; own stream). Returns the Frozen Falls' pool, or null. */
export function carveTundraLandmarks(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: TundraShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[], planet: PlanetSettings = CLASSIC): Lake | null {
  const tw = tundraWeights(map);
  if (!tw) return null;
  const T = TUNDRA_MARKS;
  const salt = new Rng((seed ^ 0x69636566) | 0).nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const taken: { face: number; ci: number; cj: number; r: number }[] = [...avoid];
  const farFrom = (f: number, i: number, j: number, m: number): boolean => {
    const s = spherifyInt(cubePos(f, i, j));
    const u = um(m);
    return !vpos.some((v) => d2(s, v) < u * u);
  };
  const free = (f: number, i: number, j: number, r: number): boolean => !taken.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r) ** 2);
  const inside = (i: number, j: number, m: number): boolean => i >= m && j >= m && i <= N - m && j <= N - m;
  const cand: { f: number; i: number; j: number; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = 3; j <= N - 3; j++)
      for (let i = 3; i <= N - 3; i++) if (tw[f][pointIndex(i, j)] === 256) cand.push({ f, i, j, h: th(i, j, f ^ salt) * 1024 + th(j, f, i ^ salt) });
  cand.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const big = bigLandmarks(planet);
  let pool: Lake | null = null;

  // 1. The Frozen Falls: dry, fairly level Frostmoor ground, the crag behind the lip and the pool in front.
  const B = T.fallBackCells + 5, W = T.fallHalfCells + 3;
  for (const rough of big ? [300, 600, 1000] : []) for (const c of shapes.frozenFalls ? [] : cand) {
    if (!farFrom(c.f, c.i, c.j, T.fallVillageM) || !free(c.f, c.i, c.j, B) || !inside(c.i, c.j, B + 3)) continue;
    const hs = heights[c.f], lv = water.level[c.f];
    const [di, dj] = DIRS[c.h & 3];
    // Its footprint only: the crag behind the lip and the pool in front.
    let lo = Infinity, hi = -Infinity, ok = true;
    const front = T.poolOut + T.poolCells + 2;
    for (let b = -B; b <= B && ok; b++)
      for (let a = -B; a <= B; a++) {
        const x = a * di + b * dj, y = Math.abs(a * -dj + b * di);
        if (x > front || y > W) continue;
        const k = pointIndex(c.i + a, c.j + b);
        if (lv[k] > 0 || tw[c.f][k] < 200) { ok = false; break; }
        // lo: the lowest ground anywhere on it; hi: the highest along the lip (the crag's top is set from there).
        lo = Math.min(lo, hs[k]);
        if (x >= -2 && x <= 0 && y <= T.fallHalfCells) hi = Math.max(hi, hs[k]);
      }
    if (!ok || lo < 100 || hi - lo > rough) continue;
    const lip = hi + T.fallRiseCm;
    // The crag: flat-topped behind the lip, sloping away at the back and the sides; sheer at the lip.
    for (let b = -B; b <= B; b++)
      for (let a = -B; a <= B; a++) {
        const x = a * di + b * dj, y = Math.abs(a * -dj + b * di);
        if (x > 0 || y > W) continue;
        const back = x >= -T.fallBackCells ? 1024 : 1024 - smoothI(T.fallBackCells * 64, B * 64, -x * 64);
        const side = y <= T.fallHalfCells - 1 ? 1024 : 1024 - smoothI((T.fallHalfCells - 1) * 64, W * 64, y * 64);
        const k = pointIndex(c.i + a, c.j + b);
        const rise = Math.floor((Math.floor(((lip - hs[k]) * back) / 1024) * side) / 1024);
        hs[k] = Math.max(hs[k], hs[k] + rise - Math.trunc((th(c.i + a, c.j + b, salt) * 40) / 1024));
      }
    // The pool in front of the lip: a fixed lake, frozen like every Frostmoor lake.
    const pi = c.i + di * T.poolOut, pj = c.j + dj * T.poolOut, r = T.poolCells;
    let rimLo = Infinity;
    for (let b = -r - 2; b <= r + 2; b++)
      for (let a = -r - 2; a <= r + 2; a++) {
        const q = a * a + b * b;
        if (q > r * r && q <= (r + 2) * (r + 2) && (a * di + b * dj) > -r) rimLo = Math.min(rimLo, hs[pointIndex(pi + a, pj + b)]);
      }
    const level = Math.min(rimLo, lo) - 30;
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const q = a * a + b * b;
        if (q > r * r) continue;
        const k = pointIndex(pi + a, pj + b);
        if (a * di + b * dj < -T.poolOut) continue;
        const fr = 1024 - Math.floor((isqrt(q * 65536) * 1024) / (r << 8));
        hs[k] = Math.min(hs[k], level - 25 - Math.floor(((T.poolDepthCm - 25) * fr) / 1024));
      }
    pool = { face: c.f, ci: pi, cj: pj, rCells: r, regionCells: r + 1, level, target: level, points: [], clearCells: 3, fixed: true };
    shapes.frozenFalls = { face: c.f, ci: c.i, cj: c.j, di, dj, lipCm: lip, poolCm: level };
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: B + 4 });
    break;
  }

  // 2. The Glacier Tongue: from a Frostmoor shore (sea just off it) straight inland over dry land.
  const L = T.glacierLen, H = T.glacierHalf;
  for (const c of big ? cand : []) {
    if (shapes.glacier) break;
    const hs = heights[c.f];
    if (hs[pointIndex(c.i, c.j)] < 30 || hs[pointIndex(c.i, c.j)] > 250) continue;
    if (!farFrom(c.f, c.i, c.j, T.glacierVillageM) || !free(c.f, c.i, c.j, L + 4)) continue;
    for (const [di, dj] of DIRS) {
      const ei = c.i + di * L, ej = c.j + dj * L;
      if (!inside(ei, ej, H + 3) || !inside(c.i - di * 3, c.j - dj * 3, H + 3) || !inside(c.i, c.j, H + 3)) continue;
      // Sea right off the front.
      if (hs[pointIndex(c.i - di * 2, c.j - dj * 2)] > -100) continue;
      let ok = true;
      for (let t = 0; t <= L && ok; t++)
        for (let w = -H - 1; w <= H + 1; w++) {
          const k = pointIndex(c.i + di * t - dj * w, c.j + dj * t + di * w);
          if (water.level[c.f][k] > 0 || (t > 1 && hs[k] <= 20) || tw[c.f][k] < 160) { ok = false; break; }
        }
      if (!ok) continue;
      const cut: number[] = [];
      for (let t = 4; t <= L - 5; t += 3) cut.push(t);
      for (let t = 0; t <= L; t++) {
        // Thickness along it: thick at the front, a little less halfway, thinning to nothing at the back.
        const thick = t <= L / 2 ? T.glacierFrontCm + Math.floor(((T.glacierMidCm - T.glacierFrontCm) * t * 2) / L) : Math.floor((T.glacierMidCm * (L - t) * 2) / L);
        const ref = Math.max(30, hs[pointIndex(c.i + di * t, c.j + dj * t)]);
        for (let w = -H - 1; w <= H + 1; w++) {
          const k = pointIndex(c.i + di * t - dj * w, c.j + dj * t + di * w);
          const aw = Math.abs(w);
          // A flat-domed cross-section, steep at its edges.
          const prof = aw <= H - 1 ? 1024 - Math.floor((aw * aw * 120) / (H * H)) : aw === H ? 640 : 220;
          let top = ref + Math.floor((thick * prof) / 1024) + Math.trunc((th(c.i + w, c.j + t, salt) * 30) / 1024);
          // Crevasses: a deep slot across it, open at one end (alternating sides).
          const ci = cut.indexOf(t);
          if (ci >= 0 && aw <= H - 1 && w !== (ci % 2 ? H - 1 : -(H - 1))) top -= T.crevasseCm;
          if (top > hs[k]) hs[k] = top;
        }
      }
      shapes.glacier = { face: c.f, ci: c.i, cj: c.j, di, dj, lenCells: L, halfCells: H, crevasses: cut };
      taken.push({ face: c.f, ci: c.i + ((di * L) >> 1), cj: c.j + ((dj * L) >> 1), r: (L >> 1) + H + 3 });
      break;
    }
  }

  // 3. Frozen tusks: on dry, gentle Frostmoor ground.
  for (const c of cand) {
    if (shapes.tusks.length >= landmarkCount(planet, T.tusks)) break;
    if (!farFrom(c.f, c.i, c.j, T.tuskVillageM) || !free(c.f, c.i, c.j, 3) || !inside(c.i, c.j, 4)) continue;
    const hs = heights[c.f];
    let lo = Infinity, hi = -Infinity, wet = false;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = pointIndex(c.i + a, c.j + b); lo = Math.min(lo, hs[k]); hi = Math.max(hi, hs[k]); if (water.level[c.f][k] > 0) wet = true; }
    if (wet || lo < 100 || hi - lo > 120) continue;
    shapes.tusks.push({ face: c.f, ci: c.i, cj: c.j });
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: 12 });
  }
  return pool;
}

/** Step 88: whether no tree may grow here: on the glacier, on the Frozen Falls' crag top or pool, or at a tusk. */
export function tundraMarkClear(shapes: TundraShapes | null, f: number, i: number, j: number): boolean {
  if (!shapes) return false;
  const g = shapes.glacier;
  if (g && g.face === f) {
    const t = (i - g.ci) * g.di + (j - g.cj) * g.dj, w = Math.abs((i - g.ci) * -g.dj + (j - g.cj) * g.di);
    if (t >= -1 && t <= g.lenCells && w <= g.halfCells + 1) return true;
  }
  const fl = shapes.frozenFalls;
  if (fl && fl.face === f) {
    const x = (i - fl.ci) * fl.di + (j - fl.cj) * fl.dj, y = Math.abs((i - fl.ci) * -fl.dj + (j - fl.cj) * fl.di);
    if (x >= -3 && x <= TUNDRA_MARKS.poolOut + TUNDRA_MARKS.poolCells + 1 && y <= TUNDRA_MARKS.fallHalfCells + 1) return true;
  }
  return shapes.tusks.some((t) => t.face === f && Math.abs(t.ci - i) <= 1 && Math.abs(t.cj - j) <= 1);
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
