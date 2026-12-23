import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { bigLandmarks, STONECROWN, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { Lake, LakeSet } from './lakes';

/**
 * Terrain types, step 96: the shape of Stonecrown (the rocky highlands), built into the heights where the terrain map
 * says Stonecrown. Pure, integer-only and seeded (own random streams), so a planet without Stonecrown is untouched.
 *  - The land is lifted into broad, high shoulders (HIGHLANDS), then stepped into terraces: flat tops ending in short
 *    granite cliffs nobody can walk up. Winding gullies run through them as natural ways up, and terrain.ts opens a
 *    ramp wherever a terrace would be cut off (openRamps, as for the hill country's cliff bands).
 *  - Tarns: small, deep mountain lakes on the terraces (lakes held at a fixed level).
 */
export const HIGHLANDS = {
  /** The lift: up to liftCm on the broad masses (sizeM across), and never less than baseCm inland. */
  baseCm: 350,
  liftCm: 1250,
  sizeM: 125,
  /** Height of one terrace, cm. */
  stepCm: [520, 760] as const,
  /** The riser takes this share of each step's climb (per mille): the rest is the nearly flat top. */
  riserPm: 150,
  /** The ways up: where a winding noise is near zero the terracing fades out (cell in metres; noise band). */
  rampCellM: 60,
  ramp: [900, 2300] as const,
};
export const TARNS = {
  count: 5,
  radiusCells: [3, 4] as const,
  dropCm: 45,
  depthCm: 320,
  /** The bank around the water, cells past its edge. */
  rimCells: 2,
  villageM: 60,
};

/**
 * Step 96: Stonecrown's twists. Loose stone on the slopes is slow going (screePct); standing on open high ground people
 * see further (sightPct). About half the woods' wood (treePct of its trees).
 */
export const STONE_RULES = {
  screePct: 85,
  /** Ground this steep (per mille) is loose stone. */
  screeGradePm: 380,
  sightPct: 130,
  /** Lookout ground: this high above the sea (cm), and not on loose stone. */
  lookoutCm: 1300,
  treePct: 52,
  villageM: 48,
};

/**
 * Step 97: Stonecrown's landmarks. Eagle's Perch: a tall pinnacle of granite, sheer on every side, with one narrow
 * ledge winding once round it from the ground to its flat top; from up there people see sightPct as far. A fang of
 * rock stands on the top (an obstacle, src/sim/boulders.ts KIND_PERCH). Small ones: balanced rock stacks and
 * wind-carved boulders (boulders that block the way). The Riven Gorge is cut here too (terrain.ts).
 */
export const STONE_MARKS = {
  /** The pinnacle: radius of its flat top, and of the ledge's outer edge at the foot and at the top (1/256 cell; a cell
   *  is about 3 m), its height over the highest ground at its foot (cm), clear of villages (m). */
  coreR256: 540,
  outerR256: 1340,
  outerTopR256: 860,
  tallCm: 1900,
  /** The most its ledge climbs, per mille of a cell's width there. */
  climbPm: 8300,
  villageM: 75,
  /** Most rise and fall of the ground under it, cm (it stands on one of the levellest places). */
  levelCm: 1500,
  /** Sight from the top, percent of normal. */
  sightPct: 200,
  /** The fang on its top: size and height, cm. */
  fangCm: 260,
  fangTallCm: 620,
  /** Small landmarks (on the 1v1 planet at Normal; the Landmarks setting scales them), their sizes (cm), how far apart
   *  and how far from villages (m). */
  stacks: 10,
  stackCm: [170, 250] as const,
  stackTallCm: [280, 560] as const,
  carved: 7,
  carvedCm: [340, 500] as const,
  carvedTallCm: [300, 460] as const,
  spacingM: 18,
  villageM2: 45,
};

/** Village floors: no lift or terraces within this many metres of a village site, fading in over the next 30 m. */
const VILLAGE_CLEAR_M = 66;

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};

/** What Stonecrown carved, for the game and the look. */
export interface HighlandShapes {
  /** Height of one terrace, cm, and how many grid points were stepped. */
  stepCm: number;
  terracePoints: number;
  tarns: { face: number; ci: number; cj: number; rCells: number; levelCm: number }[];
  /** Step 97: Eagle's Perch (null where none fits or the Landmarks setting is low): its middle, radius (cells), the
   *  height of its top (cm) and the way out from the foot of its ledge (a grid direction). */
  perch: { face: number; ci: number; cj: number; rCells: number; topCm: number; di: number; dj: number } | null;
}

/** Per face, per point: Stonecrown weight 0..256 (softened), or null when the planet has none. */
export function stoneWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, STONECROWN);
}

/** The land before and after its terraces, and how much of them was taken (0..65536), per point (face * points + k). */
export interface Terracing {
  natural: Int32Array;
  stepped: Int32Array;
  weight: Int32Array;
}

/** The high shoulders and their terraces (before the lakes and rivers). Returns null on a planet with no Stonecrown. */
export function shapeHighlands(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): { shapes: HighlandShapes; terracing: Terracing } | null {
  const sw = stoneWeights(map);
  if (!sw) return null;
  const H = HIGHLANDS;
  const rng = new Rng((seed ^ 0x73746f6e) | 0);
  const saltL = rng.nextU32() | 0, saltR = rng.nextU32() | 0;
  const stepCm = H.stepCm[0] + rng.nextInt(H.stepCm[1] - H.stepCm[0] + 1);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 30);
  const liftField = um(H.sizeM), rampField = um(H.rampCellM);
  const P = S * S;
  const terracing: Terracing = { natural: new Int32Array(6 * P), stepped: new Int32Array(6 * P), weight: new Int32Array(6 * P) };
  const riser = Math.floor((stepCm * H.riserPm) / 1000);
  let points = 0;
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = sw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        if (w[k] === 0 || h <= 0) continue;
        const s = spherifyInt(cubePos(f, i, j));
        let best = Infinity;
        for (const v of vpos) best = Math.min(best, d2(s, v));
        const away = best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
        // The shore keeps its beaches and cliffs: the lift comes in gently behind them.
        const keep = Math.floor((away * smoothI(80, 900, h)) / 1024);
        if (keep === 0) continue;
        const n = gradNoise(s[0], s[1], s[2], liftField, saltL); // about -32768..32767
        const lift = H.baseCm + Math.floor((H.liftCm * smoothI(-9000, 13000, n)) / 1024);
        const nat = h + Math.floor((Math.floor((lift * keep) / 1024) * w[k]) / 256);
        // Stepped: a gently rising top, then a cliff up to the next one.
        const q = Math.floor(nat / stepCm), part = nat - q * stepCm;
        const edge = stepCm - riser;
        const tread = Math.floor(stepCm / 9);
        const st = q * stepCm + (part <= edge ? Math.floor((part * tread) / edge) : tread + Math.floor(((stepCm - tread) * smoothI(edge, stepCm, part)) / 1024));
        const g = gradNoise(s[0], s[1], s[2], rampField, saltR);
        const way = smoothI(H.ramp[0], H.ramp[1], g < 0 ? -g : g);
        const tw = Math.floor((Math.floor((keep * way) / 1024) * w[k] * 64) / 256);
        const id = f * P + k;
        terracing.natural[id] = nat;
        terracing.stepped[id] = st;
        terracing.weight[id] = tw;
        if (tw > 0) points++;
        hs[k] = nat + Math.floor(((st - nat) * tw) / 65536);
      }
  }
  return { shapes: { stepCm, terracePoints: points, tarns: [], perch: null }, terracing };
}

/** Tarns (after the lakes and rivers, clear of them): deep little lakes on the terraces. Returns the lakes to add. */
export function carveTarns(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: HighlandShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[]): Lake[] {
  const sw = stoneWeights(map);
  if (!sw) return [];
  const T = TARNS;
  const rng = new Rng((seed ^ 0x7461726e) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(T.villageM);
  const pad = T.radiusCells[1] + T.rimCells + 3;
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        const k = pointIndex(i, j);
        if (sw[f][k] < 256 || heights[f][k] < T.depthCm + 300) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + pad + 1) ** 2)) continue;
        cands.push({ f, i, j });
      }
  const lakes: Lake[] = [];
  for (let tries = 0; tries < 900 && lakes.length < T.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    // (Large ones first; a smaller one where no wide enough top is left.)
    const r = tries < 450 ? T.radiusCells[1] : T.radiusCells[0], rim = T.rimCells;
    if (shapes.tarns.some((o) => o.face === c.f && (o.ci - c.i) ** 2 + (o.cj - c.j) ** 2 < 22 * 22)) continue;
    const hs = heights[c.f], lv = water.level[c.f];
    let wet = false, lo = Infinity, hi = -Infinity;
    for (let dj = -r - rim; dj <= r + rim; dj++)
      for (let di = -r - rim; di <= r + rim; di++) {
        const k = pointIndex(c.i + di, c.j + dj);
        if (lv[k] > 0) wet = true;
        const q = di * di + dj * dj;
        if (q > r * r && q <= (r + rim) * (r + rim)) { lo = Math.min(lo, hs[k]); hi = Math.max(hi, hs[k]); }
      }
    // (The bank all round stands above the water; a cliff may rise behind one side.)
    if (wet || hi - lo > 340) continue;
    const level = lo - T.dropCm;
    for (let dj = -r - rim; dj <= r + rim; dj++)
      for (let di = -r - rim; di <= r + rim; di++) {
        const d = isqrt((di * di + dj * dj) * 65536); // cells x 256
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= r << 8) hs[k] = Math.min(hs[k], level - 40 - Math.floor(((T.depthCm - 40) * (1024 - Math.floor((d * 1024) / (r << 8)))) / 1024));
        else if (d <= (r + rim) << 8) hs[k] = Math.min(hs[k], level + 20 + Math.floor(((Math.max(lo, hs[k]) - level - 20) * smoothI(r << 8, (r + rim) << 8, d)) / 1024));
      }
    lakes.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, regionCells: r + 1, level, target: level, points: [], clearCells: 3, fixed: true });
    shapes.tarns.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, levelCm: level });
  }
  return lakes;
}

/**
 * How far round a point lies, from the direction (di, dj) turning towards (-dj, di): 0..4096 for the whole turn
 * (integer; even enough for a ledge's slope, not a true angle).
 */
function round4096(a: number, b: number, di: number, dj: number): number {
  const x = a * di + b * dj, y = b * di - a * dj;
  const n = Math.abs(x) + Math.abs(y);
  if (n === 0) return 0;
  const t = Math.floor((Math.abs(y) * 1024) / n);
  return x >= 0 && y >= 0 ? t : x < 0 && y >= 0 ? 2048 - t : x < 0 ? 2048 + t : 4096 - t;
}

/** Step 97: Eagle's Perch, after the tarns (own random stream), clear of water, villages and every other landmark. */
export function raisePerch(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: HighlandShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[], planet: PlanetSettings): void {
  const sw = stoneWeights(map);
  if (!sw || !bigLandmarks(planet)) return;
  const M = STONE_MARKS;
  const rng = new Rng((seed ^ 0x65616765) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(M.villageM);
  const r = (M.outerR256 >> 8) + 1, pad = r + 3;
  const taken = [...avoid, ...shapes.tarns.map((t) => ({ face: t.face, ci: t.ci, cj: t.cj, r: t.rCells + 3 }))];
  const cands: { f: number; i: number; j: number; lo: number; hi: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j++)
      for (let i = pad; i <= N - pad; i++) {
        const k = pointIndex(i, j);
        if (sw[f][k] < 256 || heights[f][k] < 200) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (taken.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r + 1) ** 2)) continue;
        let lo = Infinity, hi = -Infinity, wet = false;
        for (let b = -r - 1; b <= r + 1 && !wet; b++)
          for (let a = -r - 1; a <= r + 1; a++) {
            const q = pointIndex(i + a, j + b);
            if (water.level[f][q] > 0) { wet = true; break; }
            lo = Math.min(lo, heights[f][q]);
            hi = Math.max(hi, heights[f][q]);
          }
        if (!wet && lo >= 120) cands.push({ f, i, j, lo, hi });
      }
  const DIRS: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // (One of the levellest places.)
  cands.sort((a, b) => a.hi - a.lo - (b.hi - b.lo) || a.f - b.f || a.j - b.j || a.i - b.i);
  const fit = cands.slice(0, 40).filter((c) => c.hi - c.lo <= M.levelCm);
  if (fit.length) {
    const c = fit[rng.nextInt(fit.length)];
    const hs = heights[c.f];
    // The ledge starts on the side where the ground is lowest (the climb is longest, and nothing walls off its foot).
    let di = 1, dj = 0, foot = Infinity;
    for (const [a, b] of DIRS) {
      const h = hs[pointIndex(c.i + a * r, c.j + b * r)];
      if (h < foot) { foot = h; di = a; dj = b; }
    }
    // (Never a steeper climb than people can walk: on rougher ground it is a little less tall.)
    const at = spherifyInt(cubePos(c.f, c.i, c.j));
    const cell2 = Math.min(d2(at, spherifyInt(cubePos(c.f, c.i + 1, c.j))), d2(at, spherifyInt(cubePos(c.f, c.i, c.j + 1))));
    const cellCm = Math.floor((isqrt(cell2) * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
    const top = Math.min(c.hi + M.tallCm, foot + Math.floor((cellCm * M.climbPm) / 1000));
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const d = isqrt((a * a + b * b) * 65536);
        if (d > M.outerR256) continue;
        // The ledge climbs evenly round to the top's height, and runs level for its last eighth.
        const t = Math.min(3584, round4096(a, b, di, dj));
        // (It narrows as it climbs, so the rock tapers.)
        if (d > M.outerR256 - Math.floor(((M.outerR256 - M.outerTopR256) * t) / 3584)) continue;
        const h = d <= M.coreR256 ? top : foot + 30 + Math.floor(((top - foot - 30) * t) / 3584);
        const k = pointIndex(c.i + a, c.j + b);
        hs[k] = Math.max(hs[k], h);
      }
    shapes.perch = { face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: top, di, dj };
  }
}

/** Step 97: whether no tree or loose rock may stand here (Eagle's Perch and the foot of its ledge). */
export function stoneMarkClear(shapes: HighlandShapes | null, f: number, i: number, j: number): boolean {
  const p = shapes?.perch;
  return !!p && p.face === f && (i - p.ci) ** 2 + (j - p.cj) ** 2 <= (p.rCells + 2) ** 2;
}

/** Per walking-graph point on Stonecrown: 1 loose stone (slower), 2 open high ground (sees further), 3 the top of
 * Eagle's Perch (sees furthest), else 0. */
export function stonePoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[], shapes: HighlandShapes | null = null): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(STONECROWN))) return out;
  const R = STONE_RULES;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(R.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    const hs = heights[f], h = hs[k];
    if (kind[f][k] !== STONECROWN || h <= 0) continue;
    const i = k % S, j = Math.floor(k / S);
    const pc = shapes?.perch;
    if (pc && pc.face === f) {
      const q = ((i - pc.ci) ** 2 + (j - pc.cj) ** 2) * 65536;
      if (q <= STONE_MARKS.coreR256 ** 2) { out[p] = 3; continue; }
      // (Its ledge is firm rock, however steep.)
      if (q <= STONE_MARKS.outerR256 ** 2) { out[p] = h >= R.lookoutCm ? 2 : 0; continue; }
    }
    const pos = spherifyInt(cubePos(f, i, j));
    if (vs.some((v) => d2(v, pos) < clear * clear)) continue;
    // The slope over the two cells either side, per mille.
    const i0 = Math.max(0, i - 1), i1 = Math.min(N, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N, j + 1);
    const a = spherifyInt(cubePos(f, i0, j)), b = spherifyInt(cubePos(f, i1, j));
    const c = spherifyInt(cubePos(f, i, j0)), e = spherifyInt(cubePos(f, i, j1));
    const cm = (x: Vec3i, y: Vec3i): number => Math.max(1, Math.floor((isqrt(d2(x, y)) * PLANET_RADIUS_M * 100) / SPHERE_UNITS));
    const gx = Math.trunc(((hs[pointIndex(i1, j)] - hs[pointIndex(i0, j)]) * 1000) / cm(a, b));
    const gy = Math.trunc(((hs[pointIndex(i, j1)] - hs[pointIndex(i, j0)]) * 1000) / cm(c, e));
    if (gx * gx + gy * gy >= R.screeGradePm * R.screeGradePm) out[p] = 1;
    else if (h >= R.lookoutCm) out[p] = 2;
  }
  return out;
}
