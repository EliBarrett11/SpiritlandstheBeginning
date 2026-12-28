import { R, valueNoise } from './terrainMath';
import { VILLAGE_CLEAR_FADE_M, VILLAGE_CLEAR_M } from '../sim/forest';
import { VILLAGE_DIAMETER_M } from '../sim/terrain';

/** Village size as a share of the old 120 m sites (the trampled-earth sizes below were tuned on those). */
const VS = VILLAGE_DIAMETER_M / 120;

/**
 * Where each ground material goes (render only; the game rules never see this).
 *
 * The weight rules are written once against a tiny maths interface (Ops), so the very same code runs on plain
 * numbers (tests, tools) and on TSL shader nodes (the terrain material).
 */

/** Material layers, in texture-array order (tools/textures.mjs writes them in this order). */
export const MAT = { grass: 0, earth: 1, rock: 2, sand: 3, wetsand: 4, forest: 5, cliff: 6, scree: 7 } as const;
export const MAT_NAMES = ['grass', 'earth', 'rock', 'sand', 'wetsand', 'forest', 'cliff', 'scree'] as const;
/** Ground materials. The texture arrays hold one more layer after these: boulder stone (for the rock meshes). */
export const MAT_COUNT = 8;
export const BOULDER_LAYER = 8;

/** Placement thresholds (metres above sea level; slopes as cos of the angle from flat). */
export const RULES = {
  /** Bare earth band on slopes ~29-33 degrees. */
  earthSlope: [0.835, 0.875],
  /** Rock on slopes over ~35 degrees (cos 35 = 0.819) and cliffs. */
  rockSlope: [0.8, 0.84],
  /** ...and steep over ~7 m as well (over ~37-42 degrees): real cliffs are 45-60 degrees at that scale. */
  rockBroad: [0.74, 0.8],
  /**
   * Step 5b: the steepest rock (over ~51-60 degrees) is a stratified cliff wall; the T1 rock stays on medium slopes.
   * (At 44-52 degrees the strata read as dark hatching on mountain slopes seen from above.)
   */
  cliffSlope: [0.5, 0.63],
  /** Scree: debris slopes at cliff feet, steep over ~7 m (> ~37 degrees) but locally only ~17-40 degrees, above the beach. */
  screeBroad: [0.7, 0.8],
  screeSlope: [0.74, 0.8],
  screeGentle: [0.92, 0.96],
  screeLow: [1.8, 3],
  /** Dry sand from sea level up to ~1.5 m, on gentle slopes only (< ~20 degrees). */
  sandTop: [1.2, 1.7],
  sandSlope: [0.88, 0.94],
  /** Wet sand: a narrow band right at the waterline (and below it). */
  wetTop: [0.15, 0.45],
  /** Forest floor stays off beaches and high ground. */
  forestLow: [2.5, 4],
  forestHigh: [36, 42],
  /** Snow above ~48 m, not on cliffs. */
  snowLow: [47.5, 49.5],
  snowSlope: [0.6, 0.72],
} as const;

export interface Ops<T> {
  k(v: number): T;
  /** smoothstep(a, b, x) with a < b. */
  ss(a: number, b: number, x: T): T;
  mul(a: T, b: T): T;
  /** 1 - a */
  inv(a: T): T;
  max(a: T, b: T): T;
}

export const numOps: Ops<number> = {
  k: (v) => v,
  ss: (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  },
  mul: (a, b) => a * b,
  inv: (a) => 1 - a,
  max: (a, b) => Math.max(a, b),
};

/**
 * Weights of the eight materials (sum 1) for height h (m above sea), slope cos c, forest mask f and village mask v
 * (both 0..1). cBroad is the slope over ~7 m (defaults to c): rock needs both to be steep, so a short steep bank
 * is not painted as rock. Layers from bottom to top: grass, forest floor, earth, sand, wet sand, scree, rock (the
 * steepest of it cliff); each covers the ones below by its own coverage.
 */
export function materialWeights<T>(o: Ops<T>, h: T, c: T, f: T, v: T, cBroad: T = c): T[] {
  const forest = o.mul(o.mul(f, o.ss(RULES.forestLow[0], RULES.forestLow[1], h)), o.inv(o.ss(RULES.forestHigh[0], RULES.forestHigh[1], h)));
  const earth = o.max(o.inv(o.ss(RULES.earthSlope[0], RULES.earthSlope[1], c)), v);
  const sand = o.mul(o.inv(o.ss(RULES.sandTop[0], RULES.sandTop[1], h)), o.ss(RULES.sandSlope[0], RULES.sandSlope[1], c));
  const wet = o.inv(o.ss(RULES.wetTop[0], RULES.wetTop[1], h));
  const rock = o.mul(o.inv(o.ss(RULES.rockSlope[0], RULES.rockSlope[1], c)), o.inv(o.ss(RULES.rockBroad[0], RULES.rockBroad[1], cBroad)));
  const scree = o.mul(o.mul(o.inv(o.ss(RULES.screeBroad[0], RULES.screeBroad[1], cBroad)), o.mul(o.ss(RULES.screeSlope[0], RULES.screeSlope[1], c), o.inv(o.ss(RULES.screeGentle[0], RULES.screeGentle[1], c)))), o.ss(RULES.screeLow[0], RULES.screeLow[1], h));
  const cliffShare = o.inv(o.ss(RULES.cliffSlope[0], RULES.cliffSlope[1], c));
  // Coverage from the top down.
  const wCliff = o.mul(rock, cliffShare);
  const wRock = o.mul(rock, o.inv(cliffShare));
  let rest = o.inv(rock);
  const wScree = o.mul(scree, rest);
  rest = o.mul(rest, o.inv(scree));
  const wWet = o.mul(wet, rest);
  rest = o.mul(rest, o.inv(wet));
  const wSand = o.mul(sand, rest);
  rest = o.mul(rest, o.inv(sand));
  const wEarth = o.mul(earth, rest);
  rest = o.mul(rest, o.inv(earth));
  const wForest = o.mul(forest, rest);
  const wGrass = o.mul(rest, o.inv(forest));
  const w: T[] = [];
  w[MAT.grass] = wGrass;
  w[MAT.earth] = wEarth;
  w[MAT.rock] = wRock;
  w[MAT.sand] = wSand;
  w[MAT.wetsand] = wWet;
  w[MAT.forest] = wForest;
  w[MAT.cliff] = wCliff;
  w[MAT.scree] = wScree;
  return w;
}

/** Snow cover (0..1) over the blended ground. */
export function snowWeight<T>(o: Ops<T>, h: T, c: T): T {
  return o.mul(o.ss(RULES.snowLow[0], RULES.snowLow[1], h), o.ss(RULES.snowSlope[0], RULES.snowSlope[1], c));
}

/** Index of the largest weight (numbers only; for tests and tools). */
export function dominant(w: number[]): number {
  let best = 0;
  for (let i = 1; i < w.length; i++) if (w[i] > w[best]) best = i;
  return best;
}

// ---------------------------------------------------------------- masks (per vertex, computed when chunks are built)

/** Forest floor mask threshold (0.15 on the 700 m planet; lowered so forests keep their share of the smaller planet's land, which has more coast and village clearings). */
export const FOREST_THRESHOLD = 0.08;

/**
 * Large-scale forest mask (0..1) at unit direction d: patches of 50-200 m, kept clear of the villages
 * (the masks fade out VILLAGE_CLEAR_M to VILLAGE_CLEAR_FADE_M from a village centre: 55-86 m).
 */
export function forestMask(dx: number, dy: number, dz: number, villages: ArrayLike<number>): number {
  const px = dx * R;
  const py = dy * R;
  const pz = dz * R;
  const n = valueNoise(px / 130 + 31.7, py / 130, pz / 130) + 0.5 * valueNoise(px / 55, py / 55 + 9.1, pz / 55) + 0.25 * valueNoise(px / 23, py / 23, pz / 23 + 4.4);
  let m = smooth(FOREST_THRESHOLD, FOREST_THRESHOLD + 0.07, n);
  for (let i = 0; i < villages.length; i += 3) {
    const dist = chord(dx, dy, dz, villages[i], villages[i + 1], villages[i + 2]);
    m *= smooth(VILLAGE_CLEAR_M, VILLAGE_CLEAR_FADE_M, dist);
  }
  return m;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function chord(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2) * R;
}

/** Number of worn paths leading out of each village. */
const PATHS = 5;

/**
 * Trampled-earth mask (0..1) at unit direction d: a soft, irregular earth area about 30-45 m across in each
 * village centre, with worn paths of earth leading out and fading into the grass. Sizes scale with the village
 * (VS = 0.75 of the old 120 m sites).
 */
export function villageMask(dx: number, dy: number, dz: number, villages: ArrayLike<number>): number {
  let best = 0;
  for (let i = 0; i < villages.length; i += 3) {
    const cx = villages[i];
    const cy = villages[i + 1];
    const cz = villages[i + 2];
    const dist = chord(dx, dy, dz, cx, cy, cz);
    if (dist > 70 * VS) continue;
    // Local frame at the village centre: e1 = normalize(ref x c), e2 = c x e1.
    const rx = Math.abs(cy) > 0.9 ? 1 : 0;
    const ry = Math.abs(cy) > 0.9 ? 0 : 1;
    let e1x = ry * cz;
    let e1y = -rx * cz;
    let e1z = rx * cy - ry * cx;
    const l = Math.hypot(e1x, e1y, e1z);
    e1x /= l;
    e1y /= l;
    e1z /= l;
    const e2x = cy * e1z - cz * e1y;
    const e2y = cz * e1x - cx * e1z;
    const e2z = cx * e1y - cy * e1x;
    const u = (dx * e1x + dy * e1y + dz * e1z) * R;
    const w = (dx * e2x + dy * e2y + dz * e2z) * R;
    const ang = Math.atan2(w, u);
    // Irregular centre: radius 15-22 m (30-45 m across), wobbling with angle.
    const seed = i * 7.31;
    const rim = VS * (25 + 5 * Math.sin(ang * 3 + seed) + 3 * Math.sin(ang * 5 - seed * 2) + 6 * valueNoise(u / 9 + seed, w / 9, seed));
    let m = 1 - smooth(rim - 6 * VS, rim + 4 * VS, dist);
    // Patchy wear inside: a few grassy islands survive.
    m *= 1 - 0.55 * smooth(0.18, 0.35, valueNoise(u / 6, w / 6, seed + 3)) * smooth(8 * VS, 16 * VS, dist);
    // Paths: wandering spokes, 1-2 m wide, fading out 26-45 m from the centre.
    for (let k = 0; k < PATHS; k++) {
      const base = (k / PATHS) * Math.PI * 2 + seed + 0.6 * Math.sin(seed * 3 + k);
      const wander = 0.25 * Math.sin(dist / 11 + k * 1.7 + seed) + 0.1 * Math.sin(dist / 4.3 + k);
      let da = ang - base - wander;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const lateral = Math.abs(da) * dist;
      const width = 0.9 + 0.4 * Math.sin(dist / 6 + k);
      const path = (1 - smooth(width * 0.5, width * 1.4, lateral)) * (1 - smooth(VS * (35 + k * 5), 60 * VS, dist)) * smooth(0, 0.25, valueNoise(u / 3, w / 3, k + seed) + 0.3);
      m = Math.max(m, path * 0.9);
    }
    best = Math.max(best, m);
  }
  return best;
}

// ---------------------------------------------------------------- step 6b: trampled earth round buildings

/** Floats per building site in setBuildingSites: centre dir (3), door direction (3), half width, half length, seed, strength. */
export const SITE_STRIDE = 10;
/** Step 203: in place of the half width: a piece of a trade trail, from the first direction to the second (then: its number
 *  along the trail, the trail's seed, how deep it is worn). */
export const TRAIL_MARK = -1;
let sites: Float32Array = new Float32Array(0);

/**
 * Sets the building sites the ground rules see (main thread and each terrain worker keep their own copy). The
 * trampled earth follows them: the ground shader (through the chunks' village channel) and the grass and plants.
 */
export function setBuildingSites(s: Float32Array): void {
  sites = s;
}
export function buildingSites(): Float32Array {
  return sites;
}

/**
 * Trampled earth round each building (0..1): an uneven soft area a little larger than the building, its edge
 * wobbling with noise (never a disc or a pad), and a worn path leaving the door and wandering off for 8-11 m.
 */
export function buildingMask(dx: number, dy: number, dz: number): number {
  let best = 0;
  for (let k = 0; k < sites.length; k += SITE_STRIDE) {
    const cx = sites[k], cy = sites[k + 1], cz = sites[k + 2];
    const dist = chord(dx, dy, dz, cx, cy, cz);
    if (dist > 20) continue;
    if (sites[k + 6] === TRAIL_MARK) {
      if (dist < 10) best = Math.max(best, trailMask(dx, dy, dz, k, dist));
      continue;
    }
    const fx = sites[k + 3], fy = sites[k + 4], fz = sites[k + 5];
    const hw = sites[k + 6], hl = sites[k + 7], seed = sites[k + 8], strength = sites[k + 9];
    // Side axis = forward x centre.
    const sx = fy * cz - fz * cy, sy = fz * cx - fx * cz, sz = fx * cy - fy * cx;
    const ox = (dx - cx) * R, oy = (dy - cy) * R, oz = (dz - cz) * R;
    const u = ox * sx + oy * sy + oz * sz;
    const w = ox * fx + oy * fy + oz * fz;
    // Uneven worn area: a rounded box a little past the walls with a noisy edge and grassy islands near its rim.
    const qx = Math.max(0, Math.abs(u) - hw * 0.55), qz = Math.max(0, Math.abs(w) - hl * 0.6);
    const d = Math.hypot(qx, qz) - Math.min(hw, hl) * 0.45;
    const edge = 1.2 + 1.1 * valueNoise(u / 2.3 + seed, w / 2.3, seed) + 0.5 * valueNoise(u / 0.9, w / 0.9 + seed, seed + 1);
    let m = 1 - smooth(edge - 1.4, edge + 0.6, d);
    m *= 1 - 0.5 * smooth(0.15, 0.4, valueNoise(u / 1.6, w / 1.6, seed + 2)) * smooth(-1.5, 0.5, d);
    // Path from the door (+w end): ~1 m wide, wandering, fading out.
    const along = w - hl * 0.8;
    if (along > -1) {
      const len = 8 + 3 * (0.5 + 0.5 * Math.sin(seed * 5.1));
      const centre = 0.9 * Math.sin(along / 3.1 + seed) + 0.4 * Math.sin(along / 1.3 + seed * 2);
      const width = 0.55 + 0.2 * Math.sin(along / 2 + seed);
      const p = (1 - smooth(width * 0.4, width * 1.3, Math.abs(u - centre * smooth(0, 3, along)))) * (1 - smooth(len * 0.55, len, along));
      m = Math.max(m, p * (0.75 + 0.25 * smooth(-0.2, 0.3, valueNoise(u / 1.1, along / 1.1, seed + 4))));
    }
    best = Math.max(best, m * strength);
  }
  return best;
}

/**
 * Step 203: one piece of a trade trail (0..1), record k of the sites: a footpath about 1 m wide when fresh and 1.7 m when
 * well worn, with an uneven edge; grass still stands in patches on a fresh one.
 */
function trailMask(dx: number, dy: number, dz: number, k: number, dist: number): number {
  const ax = sites[k], ay = sites[k + 1], az = sites[k + 2];
  const ex = (sites[k + 3] - ax) * R, ey = (sites[k + 4] - ay) * R, ez = (sites[k + 5] - az) * R;
  const px = (dx - ax) * R, py = (dy - ay) * R, pz = (dz - az) * R;
  const len2 = ex * ex + ey * ey + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (px * ex + py * ey + pz * ez) / len2)) : 0;
  const off = len2 > 0 ? Math.hypot(px - ex * t, py - ey * t, pz - ez * t) : dist;
  if (off > 3) return 0;
  const seed = sites[k + 8], worn = sites[k + 9];
  // (Noise by place, not by piece, so the pieces join without a seam.)
  const x = dx * R, y = dy * R, z = dz * R;
  const half = 0.5 + 0.35 * worn + 0.22 * valueNoise(x / 1.7 + seed, y / 1.7, z / 1.7);
  const patch = smooth(-0.1 - worn, 0.35 - worn, valueNoise(x / 1.2, y / 1.2 + seed, z / 1.2));
  return (1 - smooth(half * 0.45, half * 1.45, off)) * (0.35 + 0.6 * worn) * (0.4 + 0.6 * patch);
}

/** Village earth and building earth together (what the chunks' village channel and the ground cover use). */
export function earthMask(dx: number, dy: number, dz: number, villages: ArrayLike<number>): number {
  const v = villageMask(dx, dy, dz, villages);
  return sites.length ? Math.max(v, buildingMask(dx, dy, dz)) : v;
}
