import { CM_PER_M, FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { copiesOf, cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { fbm, gradNoise, ridged } from './noise';
import { Rng } from './rng';
import { classifyWater } from './water';

/**
 * The planet's height grid: 6 cube faces x (N+1)^2 corner points, int32 centimetres above sea level.
 * Points on shared edges and corners are stored once per face; setHeight() keeps every copy identical.
 */

/** Sphere units per metre (spherifyInt radius / planet radius), about 1284. */
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const m = (metres: number): number => Math.round(metres * UNITS_PER_M);
const ONE = 65536;

export const MIN_HEIGHT_CM = -4000;
export const MAX_HEIGHT_CM = 6000;
/** Village sites are this many metres across, flat and grassy. */
export const VILLAGE_DIAMETER_M = 120;
export const VILLAGE_COUNT = 4;
/** Default planet seed (chosen for a good-looking headland at village 0). */
export const DEFAULT_SEED = 3;

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
/** Fixed-point smoothstep: 0 at e0, ONE at e1. */
function smooth(e0: number, e1: number, x: number): number {
  const t = clamp(Math.floor(((x - e0) * ONE) / (e1 - e0)), 0, ONE);
  return Math.floor((t * t * (3 * ONE - 2 * t)) / (ONE * ONE));
}
const mixFx = (a: number, b: number, t: number): number => a + Math.floor(((b - a) * t) / ONE);

export interface TerrainInfo {
  seed: number;
  /** Fraction of grid points above sea level, in parts per 10,000. */
  landPer10k: number;
  highest: CubePoint;
  highestCm: number;
}

export class Terrain {
  /** Per face: (N+1)^2 heights, index j * (N+1) + i. */
  readonly heights: Int32Array[];
  /** Village centres (one per tribe); village 0 is the headland above the rocky coast. */
  readonly villages: CubePoint[];
  readonly seed: number;
  private sum = 0;
  private sumValid = false;

  constructor(seed: number, heights: Int32Array[], villages: CubePoint[]) {
    this.seed = seed;
    this.heights = heights;
    this.villages = villages;
  }

  heightAt(face: number, i: number, j: number): number {
    return this.heights[face][pointIndex(i, j)];
  }

  /** The only way to change a height: writes every copy of a shared edge/corner point. */
  setHeight(point: CubePoint, h: number): void {
    const v = clamp(h | 0, MIN_HEIGHT_CM, MAX_HEIGHT_CM);
    for (const c of copiesOf(cubePos(point.face, point.i, point.j))) this.heights[c.face][pointIndex(c.i, c.j)] = v;
    this.sumValid = false;
  }

  /** FNV-1a over every height (cached until a height changes). */
  checksum(): number {
    if (!this.sumValid) {
      let h = 0x811c9dc5;
      for (let f = 0; f < 6; f++) {
        const a = this.heights[f];
        for (let k = 0; k < a.length; k++) h = Math.imul(h ^ a[k], 0x01000193);
      }
      this.sum = h >>> 0;
      this.sumValid = true;
    }
    return this.sum;
  }

  info(): TerrainInfo {
    let land = 0;
    let total = 0;
    let best = -Infinity;
    let highest: CubePoint = { face: 0, i: 0, j: 0 };
    for (let f = 0; f < 6; f++) {
      const a = this.heights[f];
      for (let j = 0; j <= GRID_N; j++) {
        for (let i = 0; i <= GRID_N; i++) {
          const h = a[pointIndex(i, j)];
          total++;
          if (h > 0) land++;
          if (h > best) {
            best = h;
            highest = { face: f, i, j };
          }
        }
      }
    }
    return { seed: this.seed, landPer10k: Math.floor((land * 10000) / total), highest, highestCm: best };
  }
}

/** Squared integer distance between two sphere positions. */
function dist2(a: Vec3i, b: Vec3i): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Coarse sample (every 4th grid point) used to choose village sites. */
interface Sample {
  p: CubePoint;
  s: Vec3i;
  /** Continent value minus the sea-level threshold (land if > 0). */
  d: number;
  h: number;
  mtn: number;
}

/** Spatial hash of samples in 3D buckets of `size` sphere units. */
class Buckets {
  private readonly map = new Map<number, Sample[]>();
  constructor(private readonly size: number, samples: Sample[]) {
    for (const s of samples) {
      const k = this.key(Math.floor(s.s[0] / size), Math.floor(s.s[1] / size), Math.floor(s.s[2] / size));
      let b = this.map.get(k);
      if (!b) this.map.set(k, (b = []));
      b.push(s);
    }
  }
  private key(x: number, y: number, z: number): number {
    return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  }
  /** Calls fn for every sample within `radius` of p (radius <= bucket size). */
  near(p: Vec3i, radius: number, fn: (s: Sample, d2: number) => void): void {
    const r2 = radius * radius;
    const bx = Math.floor(p[0] / this.size);
    const by = Math.floor(p[1] / this.size);
    const bz = Math.floor(p[2] / this.size);
    for (let x = bx - 1; x <= bx + 1; x++)
      for (let y = by - 1; y <= by + 1; y++)
        for (let z = bz - 1; z <= bz + 1; z++) {
          const b = this.map.get(this.key(x, y, z));
          if (!b) continue;
          for (const s of b) {
            const d2 = dist2(p, s.s);
            if (d2 <= r2) fn(s, d2);
          }
        }
  }
}

/** Noise seeds for one planet, drawn from the seeded Rng. */
interface Seeds {
  continent: number;
  cliff: number;
  hills: number;
  mtnMask: number;
  ridges: number;
  undulate: number;
}

const KNEE_CM = 4500;
const CONTINENT_CELL = m(520);
const CLIFF_CELL = m(160);
const HILL_CELL = m(90);
const MTN_MASK_CELL = m(300);
const RIDGE_CELL = m(150);

/** Raw generated height (before villages), in cm, for a point with sphere position s. */
function baseHeight(s: Vec3i, d: number, coastScale: number, cliffBoost: number, seeds: Seeds): { h: number; mtn: number } {
  const [x, y, z] = s;
  if (d <= -coastScale) return { h: MIN_HEIGHT_CM + 200, mtn: 0 }; // open sea: flat deep floor (saves the noise below)
  // Cliffiness: mostly 0 or 1, so a coast is either a beach or a cliff.
  const cl = fbm(x, y, z, CLIFF_CELL, 3, seeds.cliff);
  const cliff = Math.max(smooth(1500, 6500, cl), cliffBoost);
  // Sea side and land side profiles, cross-faded over a narrow band so the shoreline is smooth, not grid-stepped.
  // The band is narrow on cliff coasts (a steep rock face) and wider on beach coasts.
  const band = Math.max(1, mixFx(Math.floor(coastScale / 25), Math.floor(coastScale / 30), cliff));
  const ts = smooth(0, coastScale, -d);
  const sea = mixFx(mixFx(-60, -400, cliff), MIN_HEIGHT_CM + 200, ts);
  if (d <= -band) return { h: Math.max(MIN_HEIGHT_CM, sea), mtn: 0 };
  // Land: a narrow beach ramp and a wide inland ramp (both 0..ONE).
  const tBeach = smooth(0, Math.floor(coastScale / 10), d);
  const t = smooth(0, Math.floor((coastScale * 3) / 2), d);
  // Gentle coast: beach 0.2..1.5 m, then meadow rising inland. Cliff coast: straight up to ~9 m at the shore line.
  const shore = mixFx(20 + Math.floor((tBeach * 130) / ONE), 900, cliff);
  let h = shore + Math.floor((t * 1500) / ONE);
  if (d < band) h = mixFx(sea, h, smooth(-band, band, d));
  // Rolling hills, fading in away from the shore so beaches stay flat.
  const hills = fbm(x, y, z, HILL_CELL, 4, seeds.hills);
  h += Math.floor((hills * Math.floor((mixFx(tBeach, ONE, cliff) * 650) / ONE)) / 20000) ;
  // Mountains: ridged crests inside a low-frequency mask, only well inland.
  const mm = fbm(x, y, z, MTN_MASK_CELL, 2, seeds.mtnMask);
  const mtn = Math.floor((smooth(5500, 12500, mm) * smooth(Math.floor(coastScale / 4), Math.floor((coastScale * 6) / 5), d)) / ONE);
  if (mtn > 0) {
    const r = ridged(x, y, z, RIDGE_CELL, 4, seeds.ridges);
    const r2 = Math.floor((r * r) / ONE);
    h += Math.floor((mtn * 500) / ONE) + Math.floor((Math.floor((mtn * r2) / ONE) * 5200) / ONE);
  }
  // Soft ceiling: heights above 45 m are compressed so peaks round off just under 60 m instead of clipping flat.
  if (h > KNEE_CM) h = MAX_HEIGHT_CM - Math.floor(((MAX_HEIGHT_CM - KNEE_CM) * (MAX_HEIGHT_CM - KNEE_CM)) / (h - KNEE_CM + (MAX_HEIGHT_CM - KNEE_CM)));
  return { h: clamp(h, MIN_HEIGHT_CM, MAX_HEIGHT_CM), mtn };
}

/**
 * Generates a planet. Pure and deterministic: the same seed gives the same heights on every machine.
 */
export function generateTerrain(seed: number): Terrain {
  const rng = new Rng(seed);
  const seeds: Seeds = {
    continent: rng.nextU32() | 0,
    cliff: rng.nextU32() | 0,
    hills: rng.nextU32() | 0,
    mtnMask: rng.nextU32() | 0,
    ridges: rng.nextU32() | 0,
    undulate: rng.nextU32() | 0,
  };

  // 1. Sphere positions and the continent field for every point.
  const pos: Int32Array[] = [];
  const cont: Int32Array[] = [];
  for (let f = 0; f < 6; f++) {
    const p = new Int32Array(FACE_POINTS * 3);
    const c = new Int32Array(FACE_POINTS);
    for (let j = 0; j <= GRID_N; j++) {
      for (let i = 0; i <= GRID_N; i++) {
        const k = pointIndex(i, j);
        const s = spherifyInt(cubePos(f, i, j));
        p[k * 3] = s[0];
        p[k * 3 + 1] = s[1];
        p[k * 3 + 2] = s[2];
        c[k] = fbm(s[0], s[1], s[2], CONTINENT_CELL, 6, seeds.continent);
      }
    }
    pos.push(p);
    cont.push(c);
  }
  const sOf = (f: number, k: number): Vec3i => [pos[f][k * 3], pos[f][k * 3 + 1], pos[f][k * 3 + 2]];

  // 2. Sea level: the median continent value gives about half land. Coast scale from the spread above it.
  const sub: number[] = [];
  for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k += 7) sub.push(cont[f][k]);
  sub.sort((a, b) => a - b);
  const thr = sub[Math.floor(sub.length / 2)];
  const coastScale = Math.max(1, sub[Math.floor((sub.length * 85) / 100)] - thr);

  // 3. Coarse samples for choosing villages.
  const samples: Sample[] = [];
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j <= GRID_N; j += 4) {
      for (let i = 0; i <= GRID_N; i += 4) {
        const k = pointIndex(i, j);
        const s = sOf(f, k);
        const d = cont[f][k] - thr;
        const b = baseHeight(s, d, coastScale, 0, seeds);
        samples.push({ p: { face: f, i, j }, s, d, h: b.h, mtn: b.mtn });
      }
    }
  }
  const buckets = new Buckets(m(150), samples);

  // 4. Village 0: a headland. Land within 70 m; between 75 and 140 m, a quarter to a half is sea, mostly on one side.
  let v0: Sample | null = null;
  let v0Score = -Infinity;
  for (const c of samples) {
    if (c.d <= 0 || c.d > coastScale / 2 || c.mtn > 0 || c.p.i % 8 !== 0 || c.p.j % 8 !== 0) continue;
    let ok = true;
    let ring = 0;
    let sea = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    buckets.near(c.s, m(140), (s, d2) => {
      if (d2 <= m(72) * m(72)) {
        if (s.d <= Math.floor(coastScale / 12)) ok = false;
      } else if (d2 >= m(78) * m(78)) {
        ring++;
        if (s.d <= 0) {
          sea++;
          sx += s.s[0] - c.s[0];
          sy += s.s[1] - c.s[1];
          sz += s.s[2] - c.s[2];
        }
      }
    });
    if (!ok || ring === 0 || sea === 0) continue;
    const frac = Math.floor((sea * 1000) / ring); // per mille
    if (frac < 250 || frac > 500) continue;
    // One-sidedness: length of the mean offset of the sea samples, relative to ~110 m.
    const mean2 = Math.floor((sx * sx + sy * sy + sz * sz) / (sea * sea));
    const side = Math.floor((isqrt(mean2) * 1000) / m(110)); // per mille, ~1000 when all sea is on one side
    const score = side * 2 - Math.abs(frac - 380);
    if (score > v0Score) {
      v0Score = score;
      v0 = c;
    }
  }
  // Fallback (never expected): highest-score land sample.
  if (!v0) v0 = samples.reduce((a, b) => (b.d > a.d && b.mtn === 0 ? b : a));
  const villages: Sample[] = [v0];

  // 5. Villages 1-3: flat inland meadows, as far as possible from the others.
  const flatOk = new Map<Sample, number>();
  for (const c of samples) {
    if (c.d <= coastScale / 3 || c.mtn > 0 || c.p.i % 8 !== 0 || c.p.j % 8 !== 0) continue;
    let ok = true;
    let lo = Infinity;
    let hi = -Infinity;
    let sum = 0;
    let n = 0;
    buckets.near(c.s, m(95), (s) => {
      if (s.d <= coastScale / 8 || s.mtn > 0) ok = false;
      lo = Math.min(lo, s.h);
      hi = Math.max(hi, s.h);
      sum += s.h;
      n++;
    });
    if (!ok || hi - lo > 900) continue;
    flatOk.set(c, Math.floor(sum / n));
  }
  while (villages.length < VILLAGE_COUNT) {
    let best: Sample | null = null;
    let bestScore = -Infinity;
    for (const c of flatOk.keys()) {
      let minD2 = Infinity;
      for (const v of villages) minD2 = Math.min(minD2, dist2(c.s, v.s));
      const score = isqrt(minD2);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) {
      // Fallback (never expected): farthest land sample.
      best = samples.filter((s) => s.d > 0).reduce((a, b) => {
        const da = Math.min(...villages.map((v) => dist2(a.s, v.s)));
        const db = Math.min(...villages.map((v) => dist2(b.s, v.s)));
        return db > da ? b : a;
      });
    }
    villages.push(best);
  }
  const targets = villages.map((v, idx) => (idx === 0 ? 1000 : clamp(flatOk.get(v) ?? 1000, 700, 1300)));

  // 6. Heights, village flattening, clamp. Every value is a function of the point's integer position, so copies agree.
  const PLATEAU = m(66);
  const REACH = PLATEAU + m(80);
  const heights: Int32Array[] = [];
  for (let f = 0; f < 6; f++) {
    const hArr = new Int32Array(FACE_POINTS);
    for (let k = 0; k < FACE_POINTS; k++) {
      const s = sOf(f, k);
      const d = cont[f][k] - thr;
      // Village 0's coast is always a cliff (rocky headland like the key art).
      const dv0 = dist2(s, v0.s);
      const boost = dv0 < m(260) * m(260) ? smooth(m(260), m(160), isqrt(dv0)) : 0;
      let h = baseHeight(s, d, coastScale, boost, seeds).h;
      for (let v = 0; v < villages.length; v++) {
        const d2 = dist2(s, villages[v].s);
        if (d2 >= REACH * REACH) continue;
        const dist = isqrt(d2);
        const und = Math.floor((gradNoise(s[0], s[1], s[2], m(70), seeds.undulate + v) * 40) / 20000);
        const target = targets[v] + und;
        // Short blend where the land falls away (cliff to the sea), long blend where it rises inland.
        const width = mixFx(m(14), m(70), smooth(-300, targets[v], h));
        const t = smooth(PLATEAU, PLATEAU + width, dist);
        h = mixFx(target, h, t);
      }
      hArr[k] = clamp(h, MIN_HEIGHT_CM, MAX_HEIGHT_CM);
    }
    heights.push(hArr);
  }

  fillTinyLakes(heights);
  return new Terrain(seed | 0, heights, villages.map((v) => v.p));
}

/** Enclosed lakes narrower than this are filled in with land (they read as puddles at game scale). */
export const MIN_LAKE_M = 30;

/**
 * 7. Fills every enclosed lake under MIN_LAKE_M across: its points rise to just below the lowest land around it
 * (at least 20 cm above sea level), a flat damp hollow instead of a puddle. The open ocean is never touched.
 */
function fillTinyLakes(heights: Int32Array[]): void {
  const water = classifyWater(heights);
  const STRIDE = GRID_N + 1;
  for (let b = 1; b < water.bodies.length; b++) {
    const lake = water.bodies[b];
    if (lake.extent >= m(MIN_LAKE_M)) continue;
    let rim = MAX_HEIGHT_CM;
    for (const g of lake.points) {
      const f = (g / FACE_POINTS) | 0;
      const k = g % FACE_POINTS;
      const i = k % STRIDE;
      const j = (k / STRIDE) | 0;
      const a = heights[f];
      if (i > 0 && a[k - 1] > 0) rim = Math.min(rim, a[k - 1]);
      if (i < GRID_N && a[k + 1] > 0) rim = Math.min(rim, a[k + 1]);
      if (j > 0 && a[k - STRIDE] > 0) rim = Math.min(rim, a[k - STRIDE]);
      if (j < GRID_N && a[k + STRIDE] > 0) rim = Math.min(rim, a[k + STRIDE]);
    }
    const fill = Math.max(20, Math.floor((rim * 3) / 4));
    for (const g of lake.points) heights[(g / FACE_POINTS) | 0][g % FACE_POINTS] = fill;
  }
}

/** Village radius in sphere units (for tests). */
export const VILLAGE_RADIUS_UNITS = m(VILLAGE_DIAMETER_M / 2);
export { UNITS_PER_M, CM_PER_M };
