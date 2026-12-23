import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { ASHLANDS, bigLandmarks, landmarkCount, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { Lake, LakeSet } from './lakes';

/**
 * Terrain types, step 92 (wave 2, P14): the shape of the Ashlands (volcanic land), carved into the heights where the
 * terrain map says Ashlands. Pure, integer-only and seeded (own random stream), so a planet without Ashlands is untouched.
 *  - Lava fields: old flows frozen into rough ropey ridges and blocky folds over the low ground.
 *  - Cinder cones: steep little volcanoes of loose cinders standing alone, a shallow crater in each top.
 *  - Hot vents: cracks breathing steam and heat, scattered over the land (see ASH_RULES).
 */
export const LAVA_FIELDS = {
  /** The flows' pattern (metres) and their ridges' height (cm); the small blocky folds (metres, cm). */
  flowM: 22,
  ridgeCm: 110,
  foldM: 5,
  foldCm: 40,
};

export const CINDER_CONES = {
  /** How many on a planet that is all Ashlands (fewer with less of it), their radius (cells, ~3 m) and height (cm). */
  count: 7,
  radiusCells: [6, 9] as const,
  heightCm: [1000, 1600] as const,
  /** The crater: its radius in the top (cells) and depth (cm). */
  craterCells: 2,
  craterCm: 220,
  villageM: 80,
  /** Most rise and fall (cm) of the ground under a cone's foot. */
  levelCm: 700,
};

/**
 * Step 92: the Ashlands' twists. Very little wood (treePct of the woods'; a charred snag gives charredLogs). Hot vents
 * hurt anyone standing on one: ventHurt health every ventEveryTicks (a Kin of 60 lasts about 15 seconds on one).
 */
export const ASH_RULES = {
  treePct: 30,
  charredLogs: 2,
  ventHurt: 4,
  ventEveryTicks: 10,
  /** One vent for about this many Ashlands land points, at most maxVents; clear of villages (metres) and each other. */
  ventPer: 260,
  maxVents: 28,
  ventVillageM: 50,
  ventSpacingM: 12,
};

/**
 * Step 93 (P15): the Ashlands' landmarks.
 *  - The Ember Caldera (large; Landmarks Normal and Many): the biggest volcano on the planet, its wide crater holding a
 *    lake of glowing lava. The lava is a fixed lake (deep: anyone walked, pushed or blasted into it is lost, like deep
 *    water) drawn as lava, not water.
 *  - The Steaming Springs move into the Ashlands on a planet that has them (src/sim/hotsprings.ts, `only`).
 *  - Steam jets: some hot vents now and then blast a tall column of steam (look only; they hurt like any vent).
 *  - Obsidian spires (clusters of black volcanic-glass shards) and lava tubes (collapsed rock tunnels): boulders
 *    (src/sim/boulders.ts KIND_OBSIDIAN / KIND_TUBE) that block the way like any rock.
 */
export const ASH_MARKS = {
  /** The caldera: radius (cells), height of its rim over the highest point of its foot (cm), crater radius (cells),
   *  how far below the rim the lava lies (cm) and how deep it is (cm), clear of villages (m), most rise and fall under
   *  its foot (cm). */
  calderaCells: 11,
  calderaTallCm: 2000,
  craterCells: 5,
  lavaDropCm: 450,
  lavaDeepCm: 300,
  villageM: 85,
  levelCm: 1600,
  /** Every jetEvery-th vent is a steam jet. */
  jetEvery: 4,
  /** Small landmarks (on the 1v1 planet at Normal; the Landmarks setting scales them): spire clusters and lava tubes,
   *  their sizes (cm), and their spacing (m). */
  spires: 9,
  spireCm: [70, 150] as const,
  spireTallCm: [250, 650] as const,
  tubes: 6,
  tubeCm: [320, 420] as const,
  tubeLongCm: [700, 1100] as const,
  spacingM: 14,
  villageM2: 45,
};

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Village floors: no flows within this many metres of a village site, fading in over the next 25 m. */
const VILLAGE_CLEAR_M = 70;
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  if (b === a) return x < a ? 0 : 1024;
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x510e527f, 0x9e3779b1) ^ Math.imul(b ^ 0x1f83d9ab, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/** What the Ashlands carved, for the game and the look. */
export interface AshShapes {
  /** Grid points on a lava flow's ridges. */
  flowPoints: number;
  /** The cinder cones: centre, radius (cells), top height (cm). */
  cones: { face: number; ci: number; cj: number; rCells: number; topCm: number }[];
  /** The hot vents (grid points). */
  vents: { face: number; i: number; j: number }[];
  /** Step 93: the Ember Caldera (null where none fits or the Landmarks setting is low): centre, radius and crater
   *  radius (cells), and the lava's level (cm; its lake is in the lake set, `lava`). */
  caldera: { face: number; ci: number; cj: number; rCells: number; craterCells: number; lavaCm: number } | null;
  /** Step 93: which vents (indices into vents) are steam jets. */
  jets: number[];
}

/** Per face, per point: Ashlands weight 0..256 (softened), or null when the planet has no Ashlands. */
export function ashWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, ASHLANDS);
}

/** Lava fields (before the lakes and rivers); the cones come later (raiseCones). Returns null on a planet with no Ashlands. */
export function shapeAsh(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): AshShapes | null {
  const aw = ashWeights(map);
  if (!aw) return null;
  const rng = new Rng((seed ^ 0x61736820) | 0);
  const saltF = rng.nextU32() | 0, saltB = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  const flowField = um(LAVA_FIELDS.flowM), foldField = um(LAVA_FIELDS.foldM);
  const shapes: AshShapes = { flowPoints: 0, cones: [], vents: [], caldera: null, jets: [] };
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = aw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        if (w[k] === 0 || h <= 0) continue;
        const s = spherifyInt(cubePos(f, i, j));
        let best = Infinity;
        for (const v of vpos) best = Math.min(best, d2(s, v));
        const fade = best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
        const keep = Math.floor((fade * smoothI(40, 250, h)) / 1024);
        if (keep === 0) continue;
        // Ropey ridges where the flows' noise crosses zero; blocky folds over everything.
        const n = gradNoise(s[0], s[1], s[2], flowField, saltF);
        const ridged = 1024 - Math.min(1024, Math.floor((Math.abs(n) * 1024) / 9000));
        const crest = ridged > 600 ? Math.floor(((ridged - 600) * 1024) / 424) : 0;
        const rise = Math.floor((((crest * crest) >> 10) * LAVA_FIELDS.ridgeCm) / 1024);
        const b = gradNoise(s[0], s[1], s[2], foldField, saltB);
        const fold = Math.floor(((Math.max(-LAVA_FIELDS.foldCm, Math.min(LAVA_FIELDS.foldCm, Math.trunc((b * LAVA_FIELDS.foldCm * 3) >> 15)))) * keep) / 1024);
        const add = Math.floor((rise * keep) / 1024) + fold;
        hs[k] = h + Math.trunc((add * w[k]) / 256);
        if (rise > 30 && keep > 900) shapes.flowPoints++;
      }
  }
  return shapes;
}

/**
 * Cinder cones, after every carving (so no river or lake runs through one): on fairly level Ashlands land clear of
 * villages, water and each other. Into the shapes.
 */
export function raiseCones(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: AshShapes, water: LakeSet, avoid: Avoid = []): void {
  const aw = ashWeights(map);
  if (!aw) return;
  const saltC = new Rng((seed ^ 0x636f6e65) | 0).nextInt(1 << 20);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  let land = 0;
  for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) if (aw[f][k] === 256 && heights[f][k] > 0) land++;
  // Cinder cones: on Ashlands land away from villages, the sea and each other.
  const C = CINDER_CONES;
  const want = Math.max(1, Math.min(C.count, Math.floor((land * C.count) / 14000)));
  const far = um(C.villageM);
  const cands: { f: number; i: number; j: number; s: Vec3i; h: number }[] = [];
  const pad = C.radiusCells[1] + 2;
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const k = pointIndex(i, j);
        if (aw[f][k] < 256 || heights[f][k] < 150) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        // (Step 93: clear of the other landmarks: the Steaming Springs, the Ember Caldera.)
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + pad + 2) ** 2)) continue;
        cands.push({ f, i, j, s, h: hash(i, j, f ^ saltC) });
      }
  cands.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  const gap = um(70);
  for (const c of cands) {
    if (shapes.cones.length - (shapes.caldera ? 1 : 0) >= want) break;
    if (shapes.cones.some((o) => d2(spherifyInt(cubePos(o.face, o.ci, o.cj)), c.s) < gap * gap)) continue;
    const r = C.radiusCells[0] + (c.h % (C.radiusCells[1] - C.radiusCells[0] + 1));
    // Every point of its foot on dry Ashlands land, out of any lake or river, and the ground under it fairly level.
    let ok = true, lo = Infinity, hi = -Infinity;
    for (let dj = -r - 1; dj <= r + 1 && ok; dj++)
      for (let di = -r - 1; di <= r + 1; di++) {
        if (di * di + dj * dj > (r + 1) * (r + 1)) continue;
        const k = pointIndex(c.i + di, c.j + dj), h = heights[c.f][k];
        if (h < 60 || water.level[c.f][k] > 0 || aw[c.f][k] < 200) { ok = false; break; }
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (!ok || hi - lo > C.levelCm) continue;
    const tall = C.heightCm[0] + Math.floor(((c.h >> 2) * (C.heightCm[1] - C.heightCm[0])) / 255);
    const hs = heights[c.f];
    const base = hi;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const q = di * di + dj * dj;
        if (q > r * r) continue;
        const d = isqrt(q * 65536); // distance, 1/256 cells
        // A straight-sided cone, its foot easing into the land, the crater cut into its top.
        // (Steep, straight sides: the slope reaches the rim two thirds of the way in.)
        const t = Math.min(1024, Math.floor(((1024 - Math.floor((d * 1024) / (r << 8))) * 3) / 2));
        const foot = smoothI(0, 300, t);
        // (The crater: inside its rim the ground falls back down to craterCm below the rim at the middle.)
        const cr = C.craterCells << 8;
        const tRim = Math.min(1024, Math.floor(((1024 - Math.floor((cr * 1024) / (r << 8))) * 3) / 2));
        const top = d < cr
          ? base + Math.floor((tall * tRim) / 1024) - Math.floor((C.craterCm * (1024 - Math.floor((d * 1024) / cr))) / 1024)
          : base + Math.floor((tall * t) / 1024);
        const k = pointIndex(c.i + di, c.j + dj);
        hs[k] = Math.max(hs[k], hs[k] + Math.floor(((top - hs[k]) * foot) / 1024));
      }
    shapes.cones.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: base + tall });
  }
}

/** Hot vents (after every carving, so none lands in a lake or on a landmark): into the shapes. */
export function placeVents(heights: readonly Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: AshShapes, water: LakeSet, avoid: Avoid = []): void {
  const aw = ashWeights(map);
  if (!aw) return;
  const A = ASH_RULES;
  const salt = new Rng((seed ^ 0x76656e74) | 0).nextInt(1 << 20);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(A.ventVillageM);
  const cands: { f: number; i: number; j: number; s: Vec3i; h: number }[] = [];
  let land = 0;
  for (let f = 0; f < 6; f++)
    for (let j = 2; j <= N - 2; j++)
      for (let i = 2; i <= N - 2; i++) {
        const k = pointIndex(i, j), h = heights[f][k];
        if (aw[f][k] < 256 || h < 40 || water.level[f][k] > 0) continue;
        land++;
        // Fairly level ground (a vent on a cliff would be out of reach anyway).
        let lo = h, hi = h;
        for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = heights[f][pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
        if (hi - lo > 160) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + 2) ** 2) || ashMarkClear(shapes, f, i, j)) continue;
        cands.push({ f, i, j, s, h: hash(i * 7 + 3, j, f ^ salt) });
      }
  cands.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  const want = Math.min(A.maxVents, Math.floor(land / A.ventPer));
  const gap = um(A.ventSpacingM);
  const took: Vec3i[] = [];
  for (const c of cands) {
    if (shapes.vents.length >= want) break;
    if (took.some((t) => d2(t, c.s) < gap * gap)) continue;
    took.push(c.s);
    shapes.vents.push({ face: c.f, i: c.i, j: c.j });
  }
  // Step 93: every jetEvery-th vent blasts steam now and then (look only).
  for (let v = 1; v < shapes.vents.length; v += ASH_MARKS.jetEvery) shapes.jets.push(v);
}

type Avoid = readonly { face: number; ci: number; cj: number; r: number }[];

/**
 * Step 93: the Ember Caldera (before the cinder cones, after every other carving): a great cone on level, dry
 * Ashlands land, its wide crater walled steeply down to a lake of lava. Pushed into the lake set (fixed, `lava`) and
 * into the cones (so the cinder cones keep their distance). Nothing at the Landmarks settings None and Few.
 */
export function raiseCaldera(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: AshShapes, water: LakeSet, avoid: Avoid, planet: PlanetSettings): void {
  const aw = ashWeights(map);
  if (!aw || !bigLandmarks(planet)) return;
  const M = ASH_MARKS;
  const salt = new Rng((seed ^ 0x63616c64) | 0).nextInt(1 << 20);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const r = M.calderaCells, pad = r + 3;
  const far = um(M.villageM);
  const cands: { f: number; i: number; j: number; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        const k = pointIndex(i, j);
        if (aw[f][k] < 256 || heights[f][k] < 150) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r + 3) ** 2)) continue;
        cands.push({ f, i, j, h: hash(i * 5 + 1, j, f ^ salt) });
      }
  cands.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  for (const c of cands) {
    let ok = true, lo = Infinity, hi = -Infinity;
    for (let dj = -r - 1; dj <= r + 1 && ok; dj++)
      for (let di = -r - 1; di <= r + 1; di++) {
        if (di * di + dj * dj > (r + 1) * (r + 1)) continue;
        const k = pointIndex(c.i + di, c.j + dj), h = heights[c.f][k];
        if (h < 60 || water.level[c.f][k] > 0 || aw[c.f][k] < 200) { ok = false; break; }
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (!ok || hi - lo > M.levelCm) continue;
    const hs = heights[c.f];
    const base = hi;
    const cr = M.craterCells << 8, wall = 1 << 8;
    // The rim: where the outer slope (reaching full height two thirds of the way in) meets the crater.
    const tRim = Math.min(1024, Math.floor(((1024 - Math.floor((cr * 1024) / (r << 8))) * 3) / 2));
    const rim = base + Math.floor((M.calderaTallCm * tRim) / 1024);
    const lava = rim - M.lavaDropCm;
    const floor = lava - M.lavaDeepCm;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const q = di * di + dj * dj;
        if (q > r * r) continue;
        const d = isqrt(q * 65536);
        const k = pointIndex(c.i + di, c.j + dj);
        if (d < cr) {
          // The crater: a sheer wall from the rim straight down to the lava's floor within `wall` of the rim (no
          // shallow lava to wade: a point is either on the rim or deep under the lava).
          const t = smoothI(cr - wall, cr, d);
          hs[k] = floor + Math.floor(((rim - floor) * t) / 1024);
          continue;
        }
        const t = Math.min(1024, Math.floor(((1024 - Math.floor((d * 1024) / (r << 8))) * 3) / 2));
        const foot = smoothI(0, 300, t);
        const top = base + Math.floor((M.calderaTallCm * Math.min(t, tRim)) / 1024);
        hs[k] = Math.max(hs[k], hs[k] + Math.floor(((top - hs[k]) * foot) / 1024));
      }
    const lake: Lake = { face: c.f, ci: c.i, cj: c.j, rCells: M.craterCells, regionCells: M.craterCells + 1, level: lava, target: lava, points: [], clearCells: 4, fixed: true, lava: true };
    water.list.push(lake);
    water.paint(heights, water.list.length - 1);
    shapes.caldera = { face: c.f, ci: c.i, cj: c.j, rCells: r, craterCells: M.craterCells, lavaCm: lava };
    shapes.cones.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: rim });
    return;
  }
}

/** Step 93: whether no tree, rock or vent may stand here (the Ember Caldera's cone). */
export function ashMarkClear(shapes: AshShapes | null, f: number, i: number, j: number): boolean {
  const c = shapes?.caldera;
  return !!c && c.face === f && (i - c.ci) ** 2 + (j - c.cj) ** 2 <= (c.rCells + 1) ** 2;
}

/** Step 93: how many spire clusters and lava tubes the planet gets. */
export const ashMarkCounts = (planet: PlanetSettings): { spires: number; tubes: number } => ({ spires: landmarkCount(planet, ASH_MARKS.spires), tubes: landmarkCount(planet, ASH_MARKS.tubes) });

/** Per walking-graph point: 1 on a hot vent (it hurts to stand there). */
export function ventPoints(count: number, face: Uint8Array, idx: Int32Array, shapes: AshShapes | null): Uint8Array {
  const out = new Uint8Array(count);
  if (!shapes || !shapes.vents.length) return out;
  const at = new Set(shapes.vents.map((v) => v.face * 1_000_000 + pointIndex(v.i, v.j)));
  for (let p = 0; p < count; p++) if (at.has(face[p] * 1_000_000 + idx[p])) out[p] = 1;
  return out;
}
