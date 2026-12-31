import { CM_PER_M, FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { copiesOf, cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { fbm, gradNoise, ridged } from './noise';
import { Rng } from './rng';
import { classifyWater, gridGeometry, LAKE, LAND, type WaterMap } from './water';
import { carveLakes, LakeSet } from './lakes';
import { carveRivers, type River } from './rivers';
import { carveCrown, type Crown } from './crown';
import { carveGorge, type Gorge } from './gorge';
import { carveTarns, raisePerch, shapeHighlands, stoneWeights, type HighlandShapes } from './highlands';
import { carveHotSprings, onHotSprings, type HotSprings } from './hotsprings';
import { beachMarks, paintShore, shapeShore, siteBeaches, type ShoreShapes } from './shore';
import { placeShoreLandmarks, type ShoreMarks } from './shoreMarks';
import { carveHollow, type Hollow } from './hollow';
import { bigLandmarks, CLASSIC, cleanSettings, isClassic, type PlanetSettings } from './planetSettings';
import { FRAMED, frameOf, MOUNTAIN_WALLS, mountainWall, shapedField, SHAPE, type ShapeFrame } from './landShape';
import { dealTerrain, type TerrainMap } from './terrainMap';
import { carveDesertLandmarks, carveOases, shapeDesert, type DesertShapes } from './desert';
import { placeJungleLandmarks, raiseTowers, shapeJungle, type JungleShapes } from './jungle';
import { carveGreatWaterhole, carveWaterholes, raiseOutcrops, raiseTableRock, shapeSavanna, type SavannaShapes } from './savanna';
import { carveTundraLandmarks, FrozenWater, shapeTundra, type TundraShapes } from './tundra';
import { carveFenHollow, placeMireLandmarks, shapeMire, type MireShapes } from './mire';
import { placeEmberLandmarks, type EmberShapes } from './ember';
import { ashWeights, placeVents, raiseCaldera, raiseCones, shapeAsh, type AshShapes } from './ash';

/**
 * The planet's height grid: 6 cube faces x (N+1)^2 corner points, int32 centimetres above sea level.
 * Points on shared edges and corners are stored once per face; setHeight() keeps every copy identical.
 */

/** Sphere units per metre (spherifyInt radius / planet radius), about 1,722. */
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const m = (metres: number): number => Math.round(metres * UNITS_PER_M);
const ONE = 65536;

export const MIN_HEIGHT_CM = -4000;
export const MAX_HEIGHT_CM = 6000;
/** Village sites are this many metres across, flat and grassy (120 m on the old 700 m planet). */
export const VILLAGE_DIAMETER_M = 90;
/** Village radius as a share of the old 120 m sites: the headland and plateau tests below scale with it. */
const VS = VILLAGE_DIAMETER_M / 120;
/**
 * Every pair of villages is this far apart along the surface (metres). Four villages are as far apart as a sphere
 * allows (a regular tetrahedron: 1.91 radii, about 382 m on the 200 m planet), give or take: every rival is the
 * same walk away.
 */
export const VILLAGE_SPACING_M: readonly [number, number] = [340, 420];
export const VILLAGE_COUNT = 4;
export { DEFAULT_SEED } from './matchOptions';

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
  /** Step 65: the hill lakes (each with its own water level above the sea). */
  readonly lakes: LakeSet;
  /** Step 66: the rivers (their water levels are in lakes.level too). */
  readonly rivers: River[];
  /** Natural landmarks: the Broken Crown (an old volcano rim round a crater lake), or null where none fits. */
  readonly crown: Crown | null;
  /** Natural landmarks: the Riven Gorge (a canyon with one rock bridge), or null where none fits. */
  readonly gorge: Gorge | null;
  /** Natural landmarks: the Steaming Springs (hot pools and geysers on bare crust), or null where none fits. */
  readonly hotSprings: HotSprings | null;
  /** Natural landmarks: the Drowned Hollow (a sheer-sided sinkhole of deep water), or null where none fits. */
  readonly hollow: Hollow | null;
  /** Terrain types update: the Planet settings this planet was made with, and its terrain map. */
  planet: PlanetSettings = CLASSIC;
  map: TerrainMap = { kind: [], starts: [], ring: [], patches: [], patchKind: [] };
  /** Step 79: the desert's mesas, dry stream beds and oases (null on a planet without desert). */
  desert: DesertShapes | null = null;
  /** Step 82: the jungle's stone towers and swamps (null on a planet without jungle). */
  jungle: JungleShapes | null = null;
  /** Step 84: the savanna's granite outcrops and waterholes (null on a planet without savanna). */
  savanna: SavannaShapes | null = null;
  /** Step 86: the tundra's frost ridges (null on a planet without tundra), and its frozen lakes and rivers. */
  tundra: TundraShapes | null = null;
  ice: FrozenWater | null = null;
  /** Step 90: the swamp's fen (null on a planet without swamp). */
  mire: MireShapes | null = null;
  /** Step 92: the Ashlands' lava fields, cinder cones and hot vents (null on a planet without Ashlands). */
  ash: AshShapes | null = null;
  /** Step 95: Emberleaf's leaf-filled hollows and mushroom rings (null on a planet without Emberleaf). */
  ember: EmberShapes | null = null;
  /** Step 96: Stonecrown's terraces and tarns (null on a planet without Stonecrown). */
  highland: HighlandShapes | null = null;
  /** Step 98: the village beaches and Saltshore's strip (null on the Classic planet). */
  shore: ShoreShapes | null = null;
  /** Step 99: Saltshore's landmarks (null on a planet without its strip). */
  shoreMarks: ShoreMarks | null = null;
  /** Counts height changes (the lakes work out their levels again when it moves). */
  version = 0;
  private sum = 0;
  private sumValid = false;

  constructor(seed: number, heights: Int32Array[], villages: CubePoint[], lakes: LakeSet = new LakeSet(), rivers: River[] = [], crown: Crown | null = null, gorge: Gorge | null = null, hotSprings: HotSprings | null = null, hollow: Hollow | null = null) {
    this.seed = seed;
    this.hollow = hollow;
    this.crown = crown;
    this.gorge = gorge;
    this.hotSprings = hotSprings;
    this.heights = heights;
    this.villages = villages;
    this.lakes = lakes;
    this.rivers = rivers;
  }

  /**
   * Step 65: height above the water at a point, cm: the height above sea level, except at a hill lake (and its shore
   * band), where it is the height above the lake's level. Below 0 is water; wading and drowning go by this.
   */
  wet(face: number, k: number): number {
    const l = this.lakes.level[face][k];
    if (l <= 0) return this.heights[face][k];
    const w = this.heights[face][k] - l;
    // Step 86: frozen water on the Frostmoor is walked on like the ground at its surface.
    return w < 0 && this.ice && this.ice.frozen(face, k) ? 0 : w;
  }

  /**
   * The water map (sea, sea-level lakes) with the hill lakes and their shore bands marked LAKE too: what the
   * planet's things (trees, rocks, bones) are placed by.
   */
  waterMap(): WaterMap {
    const w = classifyWater(this.heights);
    for (let f = 0; f < 6; f++) {
      const lv = this.lakes.level[f], kind = w.kind[f];
      for (let k = 0; k < FACE_POINTS; k++) if (lv[k] > 0 && kind[k] === LAND) kind[k] = LAKE;
      // (The Steaming Springs' crust is bare: marked so that nothing is placed on it.)
      if (this.hotSprings && this.hotSprings.face === f) for (let k = 0; k < FACE_POINTS; k++) if (kind[k] === LAND && onHotSprings(this.hotSprings, f, k)) kind[k] = LAKE;
    }
    return w;
  }

  /** One tick of the hill lakes: they rise or drain towards the level the ground now holds. */
  stepLakes(): void {
    this.lakes.step(this.heights, this.version);
    if (this.ice) this.ice.step(this.lakes);
  }

  /** Terrain types update: the terrain type (planetSettings.ts TERRAINS id) at a grid point. */
  terrainAt(face: number, k: number): number {
    return this.map.kind[face]?.[k] ?? this.planet.mix.findIndex((x) => x > 0);
  }

  heightAt(face: number, i: number, j: number): number {
    return this.heights[face][pointIndex(i, j)];
  }

  /** The only way to change a height: writes every copy of a shared edge/corner point. */
  setHeight(point: CubePoint, h: number): void {
    const v = clamp(h | 0, MIN_HEIGHT_CM, MAX_HEIGHT_CM);
    for (const c of copiesOf(cubePos(point.face, point.i, point.j))) {
      this.heights[c.face][pointIndex(c.i, c.j)] = v;
      // Step 86: the ground moving cracks the Frostmoor's ice nearby.
      if (this.ice) this.ice.crack(c.face, c.i, c.j, this.lakes);
    }
    this.sumValid = false;
    this.version++;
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
  /** Step 63: where the inland cliff bands are, and their ramps. */
  terrace: number;
  ramps: number;
  /** Terrain types update: mountain height, percent of the classic planet's (100 = as ever). */
  mtnPct: number;
  /** Step 264: what the land's shape changes (landShape.ts SHAPE). */
  shape: (typeof SHAPE)[number];
  /** Step 264: Mountain Walls: ranges along the borders between the tribes (null: none). */
  walls: ShapeFrame | null;
}

const KNEE_CM = 4500;
/**
 * Noise cells (metres). The large ones shrink with the planet so it still has several landmasses, bays and
 * highlands: continents 520 -> 250 m (a smaller cell made landmasses too narrow to hold a 90 m village), mountain
 * mask 300 -> 200 m. The local ones keep their size, or shrink a little (cliffiness, 160 -> 120 m), so hills,
 * cliffs and ridges keep their slopes.
 */
const CONTINENT_CELL_M = 250;
const CONTINENT_CELL = m(CONTINENT_CELL_M);
/** Continent octaves (6 on the old planet): the finest stays about 16 m across, as it was. */
const CONTINENT_OCTAVES = 5;
const CLIFF_CELL = m(120);
const HILL_CELL = m(90);
const MTN_MASK_CELL = m(200);
const RIDGE_CELL = m(150);
/** The meadow rise inland (15 m) runs over 0.6 of its old width, so smaller landmasses still climb. */
const INLAND_FX = 39321;
/**
 * The coast profile (beach, cliff band, shelf, inland rise) is shaped along the continent value d, which changes
 * faster per metre when the continent cell shrinks. Scaling d by this (fixed point) keeps those widths in metres
 * as they were tuned (on a 520 m continent cell).
 */
const COAST_FX = Math.floor((ONE * CONTINENT_CELL_M) / 520);
const coastD = (d: number): number => Math.floor((d * COAST_FX) / ONE);

/** Fixed-point cosine (ONE = 1) of an angle in fixed-point radians, 0..pi: integer Taylor series. */
export function cosFx(a: number): number {
  const a2 = Math.floor((a * a) / ONE);
  let term = ONE;
  let sum = ONE;
  for (let n = 1; n <= 10; n++) {
    term = -Math.floor(Math.floor((term * a2) / ONE) / ((2 * n - 1) * 2 * n));
    sum += term;
  }
  return sum;
}

/** Raw generated height (before villages), in cm, for a point with sphere position s. */
function baseHeight(s: Vec3i, dRaw: number, coastScale: number, cliffBoost: number, seeds: Seeds): { h: number; mtn: number } {
  const [x, y, z] = s;
  const d = coastD(dRaw < 0 ? dRaw * seeds.shape.deeper : dRaw);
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
  const t = smooth(0, Math.floor((Math.floor((coastScale * 3) / 2) * INLAND_FX) / ONE), d);
  // Gentle coast: beach 0.2..1.5 m, then meadow rising inland. Cliff coast: straight up to ~9 m at the shore line.
  const shore = mixFx(20 + Math.floor((tBeach * 130) / ONE), 900, cliff);
  let h = shore + Math.floor((t * 1500) / ONE);
  if (d < band) h = mixFx(sea, h, smooth(-band, band, d));
  // Rolling hills, fading in away from the shore so beaches stay flat.
  const hills = Math.floor((fbm(x, y, z, HILL_CELL, 4, seeds.hills) * seeds.shape.hillPct) / 100);
  h += Math.floor((hills * Math.floor((mixFx(tBeach, ONE, cliff) * 650) / ONE)) / 20000) ;
  // Mountains: ridged crests inside a low-frequency mask, only well inland.
  let mm = fbm(x, y, z, MTN_MASK_CELL, 2, seeds.mtnMask) + seeds.shape.mountainMore;
  if (seeds.walls) mm = mountainWall(s, seeds.walls);
  // (They start a quarter of the coast scale inland and are full at three quarters: 1/4 and 6/5 on the old planet,
  // where landmasses were wider.)
  // (Step 264: Mountain Walls run on nearly to the shore, or everyone would walk round them.)
  const inland = seeds.walls ? smooth(Math.floor(coastScale / 12), Math.floor(coastScale / 3), d) : smooth(Math.floor(coastScale / 4), Math.floor((coastScale * 3) / 4), d);
  const mtn = Math.floor((smooth(5500, 12500, mm) * inland) / ONE);
  if (mtn > 0) {
    const r = ridged(x, y, z, RIDGE_CELL, 4, seeds.ridges);
    const r2 = Math.max(Math.floor((r * r) / ONE), seeds.shape.ridgeMin);
    const lift = Math.floor((mtn * 500) / ONE) + Math.floor((Math.floor((mtn * r2) / ONE) * 5200) / ONE);
    h += seeds.mtnPct === 100 ? lift : Math.floor((lift * seeds.mtnPct) / 100);
  }
  // Soft ceiling: heights above 45 m are compressed so peaks round off just under 60 m instead of clipping flat.
  if (h > KNEE_CM) h = MAX_HEIGHT_CM - Math.floor(((MAX_HEIGHT_CM - KNEE_CM) * (MAX_HEIGHT_CM - KNEE_CM)) / (h - KNEE_CM + (MAX_HEIGHT_CM - KNEE_CM)));
  return { h: clamp(h, MIN_HEIGHT_CM, MAX_HEIGHT_CM), mtn };
}

/**
 * Generates a planet. Pure and deterministic: the same seed gives the same heights on every machine.
 */
export function generateTerrain(seed: number, settings: PlanetSettings = CLASSIC): Terrain {
  const planet = cleanSettings(settings);
  const rng = new Rng(seed);
  const seeds: Seeds = {
    continent: rng.nextU32() | 0,
    cliff: rng.nextU32() | 0,
    hills: rng.nextU32() | 0,
    mtnMask: rng.nextU32() | 0,
    ridges: rng.nextU32() | 0,
    undulate: rng.nextU32() | 0,
    terrace: 0,
    ramps: 0,
    mtnPct: SHAPE[planet.shape].mountainPct[planet.mountains],
    shape: SHAPE[planet.shape],
    walls: null,
  };
  // Step 63: drawn after the others, so every planet's coasts, hills and villages stay as they were.
  seeds.terrace = rng.nextU32() | 0;
  seeds.ramps = rng.nextU32() | 0;
  const stepCm = TERRACE.stepCm[0] + rng.nextInt(TERRACE.stepCm[1] - TERRACE.stepCm[0] + 1);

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
        c[k] = fbm(s[0], s[1], s[2], CONTINENT_CELL, CONTINENT_OCTAVES, seeds.continent);
        // (Step 264: the shapes made of noise alone; those laid out round the tribes come after the villages.)
        if (planet.shape && !FRAMED(planet.shape)) c[k] = shapedField(planet.shape, s, c[k], seeds.continent, null);
      }
    }
    pos.push(p);
    cont.push(c);
  }
  const sOf = (f: number, k: number): Vec3i => [pos[f][k * 3], pos[f][k * 3 + 1], pos[f][k * 3 + 2]];

  // 2. Sea level: a continent value just above the median gives about half land. Coast scale from the spread above it.
  // (55%, not the median: the land lifted around the three meadow villages adds a few percent back.)
  // (Terrain types update: the Water setting moves this, 40-70%; Normal is the classic 55%. Step 264: each shape has its own.)
  let thr = 0;
  let coastScale = 1;
  // 3. Coarse samples for choosing villages.
  let samples: Sample[] = [];
  let buckets = new Buckets(1, samples);
  const survey = (shape: number): void => {
    const row = SHAPE[shape];
    const sub: number[] = [];
    for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k += 7) sub.push(cont[f][k]);
    sub.sort((a, b) => a - b);
    thr = sub[Math.floor((sub.length * row.seaPct[planet.water]) / 100)];
    coastScale = row.coastScale || Math.max(1, sub[Math.floor((sub.length * 85) / 100)] - thr);
    samples = [];
    for (let f = 0; f < 6; f++) {
      for (let j = 0; j <= GRID_N; j += 4) {
        for (let i = 0; i <= GRID_N; i += 4) {
          const k = pointIndex(i, j);
          const s = sOf(f, k);
          const d = cont[f][k] - thr;
          const b = baseHeight(s, d, coastScale, 0, seeds);
          // d is kept in coast units (metres from the shore read the same as on the old planet).
          samples.push({ p: { face: f, i, j }, s, d: coastD(d), h: b.h, mtn: b.mtn });
        }
      }
    }
    buckets = new Buckets(m(140 * VS), samples);
  };
  // (Step 264: a shape laid out round the tribes finds their sites on the natural planet.)
  survey(FRAMED(planet.shape) ? 0 : planet.shape);

  // 4. Village 0 candidates: headlands. Land within 54 m; between 58 and 105 m, a quarter to a half is sea, mostly
  //    on one side. (On the old 120 m sites: 72, 78 and 140 m.) Best-scoring first.
  const headlands: { c: Sample; score: number }[] = [];
  for (const c of samples) {
    if (c.d <= 0 || c.d > coastScale / 2 || c.mtn > 0 || c.p.i % 8 !== 0 || c.p.j % 8 !== 0) continue;
    let ok = true;
    let ring = 0;
    let sea = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    buckets.near(c.s, m(140 * VS), (s, d2) => {
      if (d2 <= m(72 * VS) * m(72 * VS)) {
        if (s.d <= Math.floor(coastScale / 12)) ok = false;
      } else if (d2 >= m(78 * VS) * m(78 * VS)) {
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
    // One-sidedness: length of the mean offset of the sea samples, relative to the ring's middle radius.
    const mean2 = Math.floor((sx * sx + sy * sy + sz * sz) / (sea * sea));
    const side = Math.floor((isqrt(mean2) * 1000) / m(110 * VS)); // per mille, ~1000 when all sea is on one side
    headlands.push({ c, score: side * 2 - Math.abs(frac - 380) });
  }
  headlands.sort((a, b) => b.score - a.score || a.c.p.face - b.c.p.face || a.c.p.j - b.c.p.j || a.c.p.i - b.c.p.i);

  // 5. Villages 1-3 at the other corners of a regular tetrahedron around village 0, so every pair is the same
  //    walk apart. The spin around village 0 is chosen for the best natural land at the three sites; the land
  //    there is then lifted gently where needed (step 6) so each site is dry ground.
  const villages = placeVillages(headlands.map((h) => h.c), samples, buckets, coastScale);
  // Step 264: a shape laid out round the tribes: the land is made anew about the four sites, which stay where they are.
  if (FRAMED(planet.shape)) {
    const frame = frameOf(villages.map((v) => v.s), seeds.continent);
    if (planet.shape === MOUNTAIN_WALLS) seeds.walls = frame;
    for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) cont[f][k] = shapedField(planet.shape, sOf(f, k), cont[f][k], seeds.continent, frame);
    survey(planet.shape);
  }
  const v0 = villages[0];
  const targets = villages.map((v, idx) => {
    if (idx === 0) return 1000;
    let sum = 0;
    let n = 0;
    buckets.near(v.s, m(95 * VS), (q) => {
      if (q.d > 0 && q.h > 0) {
        sum += q.h;
        n++;
      }
    });
    return clamp(n ? Math.floor(sum / n) : 1000, 700, 1300);
  });
  /** Continent value the meadow sites are lifted to (raw units: coast units scaled back). */
  const liftRaw = Math.floor((Math.floor(coastScale / 4) * ONE) / COAST_FX);

  // 6. Heights, village flattening, clamp. Every value is a function of the point's integer position, so copies agree.
  const PLATEAU = m(66 * VS);
  const REACH = PLATEAU + m(80 * VS);
  const heights: Int32Array[] = [];
  // Step 63: per point (face * FACE_POINTS + k), the land before and after terracing and how much of it was taken.
  const natural = new Int32Array(6 * FACE_POINTS);
  const stepped = new Int32Array(6 * FACE_POINTS);
  const weight = new Int32Array(6 * FACE_POINTS);
  for (let f = 0; f < 6; f++) {
    const hArr = new Int32Array(FACE_POINTS);
    for (let k = 0; k < FACE_POINTS; k++) {
      const s = sOf(f, k);
      let d = cont[f][k] - thr;
      // Meadow sites (villages 1-3): land well past the site and its blend (71 m), fading to the natural land by 90 m.
      // (Step 264: on a shaped planet village 0's too, so no tribe starts on a sliver of land.)
      for (let v = planet.shape ? 0 : 1; v < villages.length; v++) {
        const d2 = dist2(s, villages[v].s);
        if (d2 >= m(LIFT_OUT_M) * m(LIFT_OUT_M)) continue;
        d = Math.max(d, mixFx(liftRaw, 0, smooth(m(LIFT_IN_M), m(LIFT_OUT_M), isqrt(d2))));
      }
      // Village 0's coast is always a cliff (rocky headland like the key art).
      const dv0 = dist2(s, v0.s);
      const boost = dv0 < m(260 * VS) * m(260 * VS) ? smooth(m(260 * VS), m(160 * VS), isqrt(dv0)) : 0;
      let h = baseHeight(s, d, coastScale, boost, seeds).h;
      // Step 63: inland cliff bands (terraces), well away from every village.
      const tw = terraceWeight(s, h, villages, seeds);
      if (tw > 0) {
        const t = terraced(h, stepCm);
        const g = f * FACE_POINTS + k;
        natural[g] = h;
        stepped[g] = t;
        weight[g] = tw;
        h = mixFx(h, t, tw);
      }
      for (let v = 0; v < villages.length; v++) {
        const d2 = dist2(s, villages[v].s);
        if (d2 >= REACH * REACH) continue;
        const dist = isqrt(d2);
        const und = Math.floor((gradNoise(s[0], s[1], s[2], m(70 * VS), seeds.undulate + v) * 40) / 20000);
        const target = targets[v] + und;
        // Short blend where the land falls away (cliff to the sea), long blend where it rises inland.
        const width = mixFx(m(14 * VS), m(70 * VS), smooth(-300, targets[v], h));
        const t = smooth(PLATEAU, PLATEAU + width, dist);
        h = mixFx(target, h, t);
      }
      hArr[k] = clamp(h, MIN_HEIGHT_CM, MAX_HEIGHT_CM);
    }
    heights.push(hArr);
  }

  let terracedPoints = 0;
  for (let g = 0; g < weight.length; g++) if (weight[g]) terracedPoints++;
  terraceStats.points = terracedPoints;
  terraceStats.stepCm = stepCm;
  terraceStats.stuck = 0;
  terraceStats.opens = openRamps(heights, natural, stepped, weight, villages.map((v) => v.p));
  // Terrain types update: which terrain every point is (all Greenwood on a planet of one terrain; it depends only on
  // the seed, the village sites and the settings). Step 79: then the desert's dunes, mesas and dry stream beds (own
  // random stream; nothing changes on a planet without desert).
  const map = dealTerrain(seed | 0, villages.map((v) => v.p), planet, heights);
  // Step 98: every planet but the Classic one gets a beach by each village; Saltshore's strip is painted along the coast.
  const vPoints = villages.map((v) => v.p);
  const shore = isClassic(planet) ? null : paintShore(map, heights, seed | 0, vPoints, siteBeaches(heights, vPoints), planet);
  const desert = shapeDesert(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 82: then the jungle's swamps (own stream; nothing changes on a planet without jungle).
  const jungle = shapeJungle(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 84: then the savanna's open plains (own stream; nothing changes on a planet without savanna).
  const savanna = shapeSavanna(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 86: then the tundra's frost ridges and hummocks (own stream; nothing changes on a planet without tundra).
  const tundra = shapeTundra(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 90: then the swamp's fen (own stream; nothing changes on a planet without swamp).
  const mire = shapeMire(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 92: then the Ashlands' lava fields and cinder cones (own stream; nothing changes on a planet without Ashlands).
  const ash = shapeAsh(heights, seed | 0, map, villages.map((v) => v.p));
  // Step 96: then Stonecrown's high terraces (own stream; nothing changes on a planet without it), with a way up
  // opened to every one that would be cut off.
  const high = shapeHighlands(heights, seed | 0, map, villages.map((v) => v.p));
  const highland = high?.shapes ?? null;
  if (high) openRamps(heights, high.terracing.natural, high.terracing.stepped, high.terracing.weight, villages.map((v) => v.p));
  // Step 98: the beaches over all that.
  if (shore) shapeShore(heights, seed | 0, shore, vPoints);
  const sands = beachMarks(shore);
  fillTinyLakes(heights);
  // Step 65: the hill lakes, carved last (their own random stream: everything above stays as it was).
  // Natural landmarks: the Broken Crown, before the lakes (its crater lake is their first; own random stream).
  // (Terrain types update: the large carved landmarks only at the Landmarks settings Normal and Many.)
  const big = bigLandmarks(planet);
  const crowned = big ? carveCrown(heights, seed | 0, villages.map((v) => v.p)) : null;
  // The Riven Gorge next (own stream too); its stream lakes follow the crater lake.
  // (Step 97: on a planet with Stonecrown it is cut in the highlands, where a site fits; elsewhere if none does.)
  const stoneW = highland ? stoneWeights(map) : null;
  const onStone = stoneW ? (f: number, k: number): boolean => stoneW[f][k] >= 256 : undefined;
  const riven = big ? (onStone ? carveGorge(heights, seed | 0, villages.map((v) => v.p), crowned?.crown ?? null, onStone) : null) ?? carveGorge(heights, seed | 0, villages.map((v) => v.p), crowned?.crown ?? null) : null;
  // The Steaming Springs next (own stream too), clear of both.
  const marks: { face: number; ci: number; cj: number; r: number }[] = [...sands];
  if (crowned) marks.push({ face: crowned.crown.face, ci: crowned.crown.ci, cj: crowned.crown.cj, r: crowned.crown.crestCells + 6 });
  if (riven) marks.push({ face: riven.gorge.face, ci: riven.gorge.ci, cj: riven.gorge.cj, r: riven.gorge.halfLen + 4 });
  // (Step 93: on a planet with Ashlands they rise in the Ashlands, where a site fits; elsewhere if none does.)
  const ashW = ash ? ashWeights(map) : null;
  const onAsh = ashW ? (f: number, k: number): boolean => ashW[f][k] >= 256 : undefined;
  const springs = big ? (onAsh ? carveHotSprings(heights, seed | 0, villages.map((v) => v.p), marks, onAsh) : null) ?? carveHotSprings(heights, seed | 0, villages.map((v) => v.p), marks) : null;
  const keepOut = [...sands, ...(springs ? [{ face: springs.face, ci: springs.ci, cj: springs.cj, r: springs.rCells + 6 }] : [])];
  const extraLakes = riven ? [{ lakes: riven.lakes, m: Math.max(10, riven.gorge.halfLen * 3 - 30) }] : [];
  const lakes = carveLakes(heights, seed | 0, villages.map((v) => v.p), crowned?.lake ?? null, crowned ? (crowned.crown.crestCells + 6) * 3 : 0, extraLakes, keepOut);
  // Step 66: the rivers, after the lakes (and clear of them), on their own random stream too.
  const rivers = carveRivers(heights, seed | 0, villages.map((v) => v.p), lakes, keepOut);
  // (A channel cut down to the shore can leave a puddle below sea level beside it: filled like any other. Step 70:
  // not the river's own bed, which may dip under sea level in coastal flats and stays deep under the river's water.)
  fillTinyLakes(heights, lakes);
  // Step 73: the Drowned Hollow last (own stream too), clear of every landmark, lake and river so far; its water is a
  // fixed lake like the gorge's stream, added to the lake set.
  // (Step 91: on a planet with swamp it moves into the fen: a deep pit in the fen's own water, no lake.)
  const fenHollow = mire ? carveFenHollow(heights, seed | 0, map, villages.map((v) => v.p), lakes, [...marks, ...keepOut], planet) : null;
  const sunk = big && !mire ? carveHollow(heights, seed | 0, villages.map((v) => v.p), [...marks, ...keepOut], lakes) : fenHollow ? { hollow: fenHollow, lake: null } : null;
  if (sunk?.lake) {
    lakes.list.push(sunk.lake);
    lakes.paint(heights, lakes.list.length - 1);
  }
  // Step 79: the desert's oases, last (fixed-level pools, clear of everything so far).
  if (desert) {
    const avoid = [...marks, ...keepOut, ...(sunk ? [{ face: sunk.hollow.face, ci: sunk.hollow.ci, cj: sunk.hollow.cj, r: sunk.hollow.rCells + 4 }] : [])];
    for (const lake of carveOases(heights, seed | 0, map, villages.map((v) => v.p), desert, lakes, avoid)) {
      lakes.list.push(lake);
      lakes.paint(heights, lakes.list.length - 1);
    }
    // Step 87: then the Singing Dune and the salt pans (clear of all that).
    carveDesertLandmarks(heights, seed | 0, map, villages.map((v) => v.p), desert, lakes, avoid, planet);
  }
  // Step 84: the savanna's waterholes (fixed-level pools, clear of everything so far).
  const avoidAll = [...marks, ...keepOut, ...(sunk ? [{ face: sunk.hollow.face, ci: sunk.hollow.ci, cj: sunk.hollow.cj, r: sunk.hollow.rCells + 4 }] : [])];
  if (savanna) {
    // Step 88: the Great Waterhole first (own stream); the others keep clear of it.
    const great = carveGreatWaterhole(heights, seed | 0, map, villages.map((v) => v.p), savanna, lakes, avoidAll, planet);
    if (great) {
      lakes.list.push(great);
      lakes.paint(heights, lakes.list.length - 1);
      avoidAll.push({ face: great.face, ci: great.ci, cj: great.cj, r: great.rCells + 6 });
    }
    for (const lake of carveWaterholes(heights, seed | 0, map, villages.map((v) => v.p), savanna, lakes, avoidAll)) {
      lakes.list.push(lake);
      lakes.paint(heights, lakes.list.length - 1);
    }
  }
  // Step 96: Stonecrown's tarns (fixed-level pools, clear of everything so far).
  if (highland)
    for (const lake of carveTarns(heights, seed | 0, map, villages.map((v) => v.p), highland, lakes, avoidAll)) {
      lakes.list.push(lake);
      lakes.paint(heights, lakes.list.length - 1);
    }
  // Step 88: the tundra's landmarks (Frozen Falls with its pool, Glacier Tongue, tusks), clear of everything so far.
  if (tundra) {
    const pool = carveTundraLandmarks(heights, seed | 0, map, villages.map((v) => v.p), tundra, lakes, avoidAll, planet);
    if (pool) {
      lakes.list.push(pool);
      lakes.paint(heights, lakes.list.length - 1);
    }
  }
  // Step 82: the jungle's stone towers, very last (own stream), clear of every landmark, lake and river.
  if (jungle) {
    const avoid = [...marks, ...keepOut, ...(sunk ? [{ face: sunk.hollow.face, ci: sunk.hollow.ci, cj: sunk.hollow.cj, r: sunk.hollow.rCells + 4 }] : [])];
    raiseTowers(heights, seed | 0, map, villages.map((v) => v.p), jungle, lakes, avoid);
    // Step 87: then the jungle's landmarks (Green Spires, Strangler Fig, mossy trunks, root arches, flowers).
    placeJungleLandmarks(heights, seed | 0, map, villages.map((v) => v.p), jungle, lakes, avoid, planet);
  }
  // Step 91: the swamp's Lily Lagoon, mud pots and ghost-light spots (own stream), clear of everything so far.
  if (mire) placeMireLandmarks(heights, seed | 0, map, villages.map((v) => v.p), mire, lakes, avoidAll, sunk?.hollow ?? null, planet);
  // Step 84: the savanna's granite outcrops, last too (own stream).
  if (savanna) raiseOutcrops(heights, seed | 0, map, villages.map((v) => v.p), savanna, lakes, avoidAll);
  // Step 88: then Table Rock (own stream).
  if (savanna) raiseTableRock(heights, seed | 0, map, villages.map((v) => v.p), savanna, lakes, avoidAll, planet);
  // Step 92: the Ashlands' hot vents, after all the carving (own stream).
  // (Step 93: the Ember Caldera first, then the cones and vents clear of it and of every landmark so far.)
  if (ash) {
    const avoidAsh = [...avoidAll];
    raiseCaldera(heights, seed | 0, map, villages.map((v) => v.p), ash, lakes, avoidAsh, planet);
    raiseCones(heights, seed | 0, map, villages.map((v) => v.p), ash, lakes, avoidAsh);
    placeVents(heights, seed | 0, map, villages.map((v) => v.p), ash, lakes, avoidAsh);
  }
  // Step 95: Emberleaf's leaf-filled hollows and mushroom rings, last (own stream), clear of every landmark and water.
  // Step 97: Stonecrown's Eagle's Perch (own stream), clear of everything so far.
  if (highland) raisePerch(heights, seed | 0, map, villages.map((v) => v.p), highland, lakes, avoidAll, planet);
  const ember = placeEmberLandmarks(heights, seed | 0, map, villages.map((v) => v.p), lakes, avoidAll, planet);
  // Step 99: Saltshore's Long Bar, Leviathan's Rest, Great Shells, tide pools and coral gardens, last (own stream).
  const shoreMarks = placeShoreLandmarks(heights, seed | 0, map, vPoints, shore, lakes, rivers, [...avoidAll, ...(ember ? [...ember.hollows, ...ember.rings].map((h) => ({ face: h.face, ci: h.ci, cj: h.cj, r: h.rCells + 1 })) : [])], planet);
  const t = new Terrain(seed | 0, heights, villages.map((v) => v.p), lakes, rivers, crowned?.crown ?? null, riven?.gorge ?? null, springs, sunk?.hollow ?? null);
  t.planet = planet;
  t.map = map;
  t.desert = desert;
  t.jungle = jungle;
  t.savanna = savanna;
  t.tundra = tundra;
  t.mire = mire;
  t.ash = ash;
  t.ember = ember;
  t.highland = highland;
  t.shore = shore;
  t.shoreMarks = shoreMarks;
  if (tundra) t.ice = new FrozenWater(map);
  return t;
}

/** Fixed-point radians of an arc of `metres` along the sea-level sphere. */
export const arcFx = (metres: number): number => Math.floor((metres * ONE) / PLANET_RADIUS_M);
const PI_FX = 205887;
/** Fixed-point cosine and sine of any fixed-point angle. */
const cosAny = (a: number): number => {
  let x = ((a % (2 * PI_FX)) + 2 * PI_FX) % (2 * PI_FX);
  if (x > PI_FX) x = 2 * PI_FX - x;
  return cosFx(x);
};
const sinAny = (a: number): number => cosAny(a - (PI_FX >> 1));
/** Regular tetrahedron: the other corners are at cos = -1/3 from the first, and 2 sqrt(2) / 3 out sideways. */
const TET_COS = -21845;
const TET_SIN = 61787;
/** The meadow-site lift: full inside this radius, none beyond the outer one (metres). */
const LIFT_IN_M = 95 * VS;
const LIFT_OUT_M = 120 * VS;
/** Spins tried around village 0. */
const SPINS = 36;

const cross = (a: Vec3i, b: Vec3i): Vec3i => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Scales an integer vector to length SPHERE_UNITS. */
const toSphere = (big: Vec3i): Vec3i => {
  // (Cross products of sphere positions are ~1e11: cut them down first so every product stays under 2^53.)
  const a: Vec3i = [Math.trunc(big[0] / 4096), Math.trunc(big[1] / 4096), Math.trunc(big[2] / 4096)];
  const l = isqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
  return [Math.floor((a[0] * SPHERE_UNITS) / l), Math.floor((a[1] * SPHERE_UNITS) / l), Math.floor((a[2] * SPHERE_UNITS) / l)];
};

/** How good a meadow the land around p is: dry, low relief, no mountain (higher is better). */
function meadowScore(p: Vec3i, buckets: Buckets, coastScale: number): number {
  let wet = 0;
  let n = 0;
  let lo = Infinity;
  let hi = -Infinity;
  let mtn = 0;
  buckets.near(p, m(95 * VS), (q) => {
    n++;
    if (q.d <= Math.floor(coastScale / 12)) wet++;
    else {
      lo = Math.min(lo, q.h);
      hi = Math.max(hi, q.h);
    }
    mtn = Math.max(mtn, q.mtn);
  });
  if (n === 0) return -1e9;
  const relief = hi > lo ? hi - lo : 0;
  return -Math.floor((wet * 4000) / n) - Math.floor(relief / 2) - Math.floor((mtn * 3000) / ONE);
}

/**
 * Village 0 on a headland (best first, the first six tried); villages 1-3 at the other tetrahedron corners, spun
 * about village 0 for the best meadows. Each site snaps to the nearest coarse sample.
 */
function placeVillages(headlands: Sample[], samples: Sample[], buckets: Buckets, coastScale: number): Sample[] {
  const starts = headlands.length ? headlands.slice(0, 6) : [samples.filter((q) => q.d > 0).reduce((a, b) => (b.d > a.d ? b : a))];
  let best: Sample[] = [];
  let bestScore = -Infinity;
  for (const v0 of starts) {
    const n = v0.s;
    // A basis around n: e1 perpendicular to n (from the axis least aligned with it), e2 = n x e1.
    const ax = Math.abs(n[0]) <= Math.abs(n[1]) && Math.abs(n[0]) <= Math.abs(n[2]) ? 0 : Math.abs(n[1]) <= Math.abs(n[2]) ? 1 : 2;
    const axis: Vec3i = [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0];
    const e1 = toSphere(cross(n, axis));
    const e2 = toSphere(cross(n, e1));
    for (let k = 0; k < SPINS; k++) {
      const set: Sample[] = [v0];
      let score = 0;
      for (let c = 0; c < 3; c++) {
        const phi = Math.floor((2 * PI_FX * (k * 3 + c * SPINS)) / (3 * SPINS));
        const cs = cosAny(phi);
        const sn = sinAny(phi);
        const p: Vec3i = [0, 1, 2].map((q) =>
          Math.floor((n[q] * TET_COS) / ONE) + Math.floor((Math.floor((e1[q] * cs) / ONE) * TET_SIN + Math.floor((e2[q] * sn) / ONE) * TET_SIN) / ONE),
        ) as unknown as Vec3i;
        let snap: Sample | null = null;
        let sd = Infinity;
        buckets.near(p, m(40), (q, d2) => {
          if (d2 < sd) {
            sd = d2;
            snap = q;
          }
        });
        if (!snap) {
          score = -Infinity;
          break;
        }
        set.push(snap);
        score += meadowScore((snap as Sample).s, buckets, coastScale);
      }
      if (score > bestScore) {
        bestScore = score;
        best = set;
      }
    }
  }
  return best;
}

/**
 * Step 63 (Elliott approved the natural landmarks plan, 2026-12-19): inland cliff bands. Inside a few patches of
 * hill country, well away from every village, the land is stepped into terraces: flat treads and short steep risers
 * (cliff faces nobody can walk up). Narrow gullies wind through each patch as natural ramps, and a last pass opens
 * a ramp anywhere a terrace would otherwise be cut off.
 */
export const TERRACE = {
  /** Size of the hill-country patches (metres) and the noise range that makes one (fixed point, about 1 in 6 of the land). */
  cellM: 110,
  patch: [4200, 7600] as readonly [number, number],
  /** Height of one step (cm), chosen per planet. */
  stepCm: [700, 1100] as readonly [number, number],
  /** The riser takes this share of the climb (per mille): 10 % of a gentle hill's width becomes a cliff face. */
  riserPm: 110,
  /** Only on land this high (cm): beaches and low coasts keep their shapes. */
  landCm: [250, 700] as readonly [number, number],
  /** Ramps: gullies where a winding noise crosses zero (cell in metres; the band in fixed point, about 8-12 m wide). */
  rampCellM: 45,
  ramp: [1400, 3600] as readonly [number, number],
  /** The ramp opened to reach a cut-off terrace: a disc rampM across where the terracing fades out. */
  openM: [9, 16] as readonly [number, number],
  /** A cut-off shelf this many grid points or more (about 9 m^2 each) gets a ramp; how many ramps the last pass opens at most. */
  minPoints: 24,
  maxOpens: 48,
} as const;

/** How much of the terracing to take at sphere position s with natural height h (0..ONE). */
function terraceWeight(s: Vec3i, h: number, villages: readonly Sample[], seeds: Seeds): number {
  if (h < TERRACE.landCm[0]) return 0;
  let near = Infinity;
  for (const v of villages) near = Math.min(near, dist2(s, v.s));
  const vf = m(seeds.shape.terraceM[0]);
  if (near <= vf * vf) return 0;
  const patch = smooth(TERRACE.patch[0], TERRACE.patch[1], fbm(s[0], s[1], s[2], m(TERRACE.cellM), 2, seeds.terrace) + seeds.shape.terraceMore);
  if (patch === 0) return 0;
  const away = smooth(vf, m(seeds.shape.terraceM[1]), isqrt(near));
  const land = smooth(TERRACE.landCm[0], TERRACE.landCm[1], h);
  const g = gradNoise(s[0], s[1], s[2], m(TERRACE.rampCellM), seeds.ramps);
  const ramp = smooth(TERRACE.ramp[0], TERRACE.ramp[1], g < 0 ? -g : g);
  return Math.floor((Math.floor((Math.floor((patch * away) / ONE) * land) / ONE) * ramp) / ONE);
}

/** A height stepped into terraces of stepCm: flat treads, each ending in a short steep riser up to the next. */
export function terraced(h: number, stepCm: number): number {
  const q = Math.floor(h / stepCm);
  const f = h - q * stepCm;
  const e0 = stepCm - Math.floor((stepCm * TERRACE.riserPm) / 1000);
  return q * stepCm + Math.floor((stepCm * smooth(e0, stepCm, f)) / ONE);
}

/** Walking: points below this are deep water (PATHING.deepCm), steps steeper than gradePm per mille are walls (PATHING.maxGradePerMille). */
const WALK_DEEP_CM = -90;
const WALK_GRADE_PM = 700;

/**
 * Floods the walkable land from the points `from` (ids face * FACE_POINTS + k), marking `seen` (same rules as the
 * pathfinder: no deep water, no step steeper than 35 degrees; neighbours are the 4 grid steps, the mesh diagonal and
 * the copies across face edges). Returns the points it marked.
 */
function flood(heights: Int32Array[], from: readonly number[], seen: Uint8Array): number[] {
  const { pos: P, copies: C } = gridGeometry();
  const STRIDE = GRID_N + 1;
  const H = (g: number): number => heights[(g / FACE_POINTS) | 0][g % FACE_POINTS];
  const out: number[] = [];
  const stack: number[] = [];
  for (const g of from) {
    if (seen[g]) continue;
    seen[g] = 1;
    stack.push(g);
  }
  const UM = Math.max(1, Math.floor(SPHERE_UNITS / PLANET_RADIUS_M));
  const go = (a: number, b: number): void => {
    if (seen[b]) return;
    const hb = H(b);
    if (hb < WALK_DEEP_CM) return;
    const dx = P[a * 3] - P[b * 3], dy = P[a * 3 + 1] - P[b * 3 + 1], dz = P[a * 3 + 2] - P[b * 3 + 2];
    const stepCm = Math.floor((isqrt(dx * dx + dy * dy + dz * dz) * CM_PER_M) / UM);
    const dh = hb - H(a);
    if ((dh < 0 ? -dh : dh) * 1000 > WALK_GRADE_PM * stepCm) return;
    seen[b] = 1;
    stack.push(b);
  };
  while (stack.length) {
    const g = stack.pop() as number;
    out.push(g);
    const f = (g / FACE_POINTS) | 0;
    const k = g % FACE_POINTS;
    const i = k % STRIDE;
    const j = (k / STRIDE) | 0;
    const base = f * FACE_POINTS;
    if (i > 0) go(g, base + k - 1);
    if (i < GRID_N) go(g, base + k + 1);
    if (j > 0) go(g, base + k - STRIDE);
    if (j < GRID_N) go(g, base + k + STRIDE);
    if (i > 0 && j > 0) go(g, base + k - STRIDE - 1);
    if (i < GRID_N && j < GRID_N) go(g, base + k + STRIDE + 1);
    if (i === 0 || j === 0 || i === GRID_N || j === GRID_N) {
      // A copy is the same spot: it is reached together with this one.
      for (let n = 0; n < 3; n++) {
        const c = C[g * 3 + n];
        if (c >= 0 && !seen[c]) {
          seen[c] = 1;
          stack.push(c);
        }
      }
    }
  }
  return out;
}

/** The land a walker can reach from the villages (1 per reached point, face * FACE_POINTS + k). */
export function walkReach(heights: Int32Array[], from: readonly CubePoint[]): Uint8Array {
  const seen = new Uint8Array(6 * FACE_POINTS);
  flood(heights, from.map((p) => p.face * FACE_POINTS + pointIndex(p.i, p.j)), seen);
  return seen;
}

/**
 * 6b. No terrace is cut off: flood the walkable land from the villages; any terraced shelf of at least minPoints the
 * walker cannot reach gets a ramp: the terracing fades out in a small disc where it meets the reached land by a step
 * that was walkable before terracing (or, failing that, at its point nearest the reached land). Repeats until every
 * shelf is reached (or maxOpens). Returns how many ramps it opened.
 */
function openRamps(heights: Int32Array[], natural: Int32Array, stepped: Int32Array, weight: Int32Array, from: readonly CubePoint[]): number {
  const { pos: P } = gridGeometry();
  const total = 6 * FACE_POINTS;
  const STRIDE = GRID_N + 1;
  const UM = Math.max(1, Math.floor(SPHERE_UNITS / PLANET_RADIUS_M));
  const inner = m(TERRACE.openM[0]);
  const outer = m(TERRACE.openM[1]);
  const starts = from.map((p) => p.face * FACE_POINTS + pointIndex(p.i, p.j));
  // Shelves that could not be opened (their ramp did not join them up): left as they are.
  const given = new Uint8Array(total);
  let last = -1;
  let opens = 0;
  for (let n = 0; n < TERRACE.maxOpens * 2 && opens < TERRACE.maxOpens; n++) {
    const seen = new Uint8Array(total);
    flood(heights, starts, seen);
    const done = seen.slice();
    for (let g = 0; g < total; g++) if (given[g]) done[g] = 1;
    let gate = -1;
    let shelfOf: number[] = [];
    for (let g = 0; g < total && gate < 0; g++) {
      if (!weight[g] || done[g] || heights[(g / FACE_POINTS) | 0][g % FACE_POINTS] < WALK_DEEP_CM) continue;
      const shelf = flood(heights, [g], done);
      if (shelf.length < TERRACE.minPoints) continue;
      shelfOf = shelf;
      // Its gate: the first shelf point (lowest id) next to reached land by a step that was walkable before terracing.
      shelf.sort((a, b) => a - b);
      for (const q of shelf) {
        const f = (q / FACE_POINTS) | 0;
        const k = q % FACE_POINTS;
        const i = k % STRIDE;
        const j = (k / STRIDE) | 0;
        const base = f * FACE_POINTS;
        const nb = [i > 0 ? base + k - 1 : -1, i < GRID_N ? base + k + 1 : -1, j > 0 ? base + k - STRIDE : -1, j < GRID_N ? base + k + STRIDE : -1];
        for (const b of nb) {
          if (b < 0 || !seen[b]) continue;
          const dx = P[q * 3] - P[b * 3], dy = P[q * 3 + 1] - P[b * 3 + 1], dz = P[q * 3 + 2] - P[b * 3 + 2];
          const stepCm = Math.floor((isqrt(dx * dx + dy * dy + dz * dz) * CM_PER_M) / UM);
          const nq = weight[q] ? natural[q] : heights[f][k];
          const nbH = weight[b] ? natural[b] : heights[(b / FACE_POINTS) | 0][b % FACE_POINTS];
          const dh = nq - nbH;
          if ((dh < 0 ? -dh : dh) * 1000 <= WALK_GRADE_PM * stepCm) {
            gate = q;
            break;
          }
        }
        if (gate >= 0) break;
      }
    }
    if (gate < 0) return opens;
    if (gate === last) {
      for (const q of shelfOf) given[q] = 1;
      terraceStats.stuck++;
      continue;
    }
    last = gate;
    opens++;
    // Fade the terracing out round the gate (every copy of a point gets the same weight: it depends on position only).
    const gx = P[gate * 3], gy = P[gate * 3 + 1], gz = P[gate * 3 + 2];
    for (let g = 0; g < total; g++) {
      if (!weight[g]) continue;
      const dx = P[g * 3] - gx, dy = P[g * 3 + 1] - gy, dz = P[g * 3 + 2] - gz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= outer * outer) continue;
      const w = Math.floor((weight[g] * smooth(inner, outer, isqrt(d2))) / ONE);
      weight[g] = w;
      heights[(g / FACE_POINTS) | 0][g % FACE_POINTS] = clamp(mixFx(natural[g], stepped[g], w), MIN_HEIGHT_CM, MAX_HEIGHT_CM);
    }
  }
  return opens;
}

/** Step 63: what the last generated planet's terracing did (for tests and the debug overlay). */
export const terraceStats = { points: 0, opens: 0, stepCm: 0, stuck: 0 };

/** Enclosed lakes narrower than this are filled in with land (they read as puddles at game scale). */
export const MIN_LAKE_M = 30;

/**
 * 7. Fills every enclosed lake under MIN_LAKE_M across: its points rise to just below the lowest land around it
 * (at least 20 cm above sea level), a flat damp hollow instead of a puddle. The open ocean is never touched.
 */
function fillTinyLakes(heights: Int32Array[], keep: LakeSet | null = null): void {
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
    for (const g of lake.points) {
      const f = (g / FACE_POINTS) | 0, k = g % FACE_POINTS;
      if (keep && keep.level[f][k] > 0) continue;
      heights[f][k] = fill;
    }
  }
}

/** Village radius in sphere units (for tests). */
export const VILLAGE_RADIUS_UNITS = m(VILLAGE_DIAMETER_M / 2);
export { UNITS_PER_M, CM_PER_M };
