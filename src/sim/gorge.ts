import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';
import type { Lake } from './lakes';
import type { Crown } from './crown';

/**
 * Natural landmarks, large: the Riven Gorge. A straight canyon cut 8-16 m down into high ground, its walls far too
 * steep to climb, a stream running along its floor. It splits the land: the only ways over are one natural rock bridge
 * (a narrow spine of rock left standing across the middle) and round its ends, where the floor ramps up to the land
 * (so anyone knocked in can walk out). Made in the rules from the seed (own random stream), after the Broken Crown and
 * before the hill lakes. The stream is two narrow lakes held at a fixed level (one each side of the bridge).
 * Integer-only and deterministic.
 */
export const GORGE = {
  /** Length of the flat floor, cells (about 3 m each). */
  floorCells: [16, 22] as const,
  /** Depth below the lowest land along it, cm. */
  depthCm: [1100, 1600] as const,
  /** The ends ramp up to the land at this slope, cm per cell (about 34 degrees: just walkable). */
  rampCm: 200,
  /** Half widths across, 1/256 cell: the floor, and the top of the walls. */
  halfFloor256: 400,
  halfTop256: 900,
  /** The stream: half width (1/256 cell), depth under the floor (cm), and it stops this many cells short of each end
   *  of the floor and of the bridge. */
  streamHalf256: 200,
  streamCm: 170,
  streamGapCells: 1,
  /** The rock bridge: half its width along the gorge, 1/256 cell (about 10 m wide). */
  bridgeHalf256: 460,
  /** The land along it must be at least this high, cm, and vary no more than this, cm. */
  minGroundCm: 1050,
  /** A gorge on lower land is shallower, but never less than this, cm. */
  minDepthCm: 800,
  spreadCm: 2600,
  /** On Stonecrown (step 97) level sites are tried first, cm, and the rock bridge is evened out into one slope from rim
   *  to rim, this many cells to each side: the terraces' steps would cut it otherwise. */
  stoneSpreadCm: [900, 1500, 2600] as const,
  deckCells: 7,
  /** Clear of village sites, metres past its ends. */
  villageM: 50,
  /** Cells past the gorge's sides that are looked at and kept clear (and that rivers keep clear of). */
  sideCells: 5,
};

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);

/** 8 directions over a half turn on the face grid, times 1024 (cos, sin of k * 22.5 degrees). */
const DIRS: readonly (readonly [number, number])[] = [
  [1024, 0], [946, 392], [724, 724], [392, 946], [0, 1024], [-392, 946], [-724, 724], [-946, 392],
];

export interface Gorge {
  readonly face: number;
  /** Middle of the gorge (the rock bridge), grid point. */
  readonly ci: number;
  readonly cj: number;
  /** Direction along it (cos, sin times 1024 on the face grid). */
  readonly dx: number;
  readonly dy: number;
  /** Half the floor's length and the whole half-length with the end ramps, cells. */
  readonly halfFloor: number;
  readonly halfLen: number;
  /** Floor height, cm. */
  readonly floorCm: number;
}

/** Statistics of the last carving (tests). */
export const gorgeStats = { tried: 0, cands: 0, low: 0, rough: 0, floor: 0, long: 0, edge: 0, near: 0 };

/**
 * Carves the Riven Gorge into the height grid and returns it with its two stream lakes (unpainted: carveLakes takes
 * them first), or null when no site fits. Step 97: `only` keeps its middle on some of the land (Stonecrown).
 */
export function carveGorge(heights: Int32Array[], seed: number, villages: readonly CubePoint[], crown: Crown | null, only?: (f: number, k: number) => boolean): { gorge: Gorge; lakes: Lake[] } | null {
  const G = GORGE;
  const rng = new Rng((seed ^ 0x676f7267) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const maxRamp = Math.ceil((G.depthCm[1] + G.spreadCm) / G.rampCm);
  const maxHalf = (G.floorCells[1] >> 1) + maxRamp;
  const pad = (G.floorCells[1] >> 1) + G.sideCells + 4;
  const far = um((G.floorCells[1] >> 1) * 3 + G.villageM);
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        if (heights[f][pointIndex(i, j)] < G.minGroundCm || (only && !only(f, pointIndex(i, j)))) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < far * far)) continue;
        cands.push({ f, i, j });
      }
  gorgeStats.tried = 0;
  gorgeStats.cands = cands.length;
  gorgeStats.low = gorgeStats.rough = gorgeStats.floor = gorgeStats.long = gorgeStats.edge = gorgeStats.near = 0;
  const spreads: readonly number[] = only ? G.stoneSpreadCm : [G.spreadCm];
  for (let tries = 0; tries < 300 * spreads.length && cands.length; tries++) {
    const spread = spreads[Math.floor(tries / 300)];
    const c = cands[rng.nextInt(cands.length)];
    const [dx, dy] = DIRS[rng.nextInt(DIRS.length)];
    const floorLen = G.floorCells[0] + rng.nextInt(G.floorCells[1] - G.floorCells[0] + 1);
    const depth = G.depthCm[0] + rng.nextInt(G.depthCm[1] - G.depthCm[0] + 1);
    gorgeStats.tried++;
    const hs = heights[c.f];
    const hf = floorLen >> 1;
    // The land along the floor and its sides: high and fairly even.
    let lo = Infinity, hi = -Infinity;
    const W = (G.halfTop256 >> 8) + 2;
    for (let a = -hf; a <= hf; a++)
      for (let p = -W; p <= W; p++) {
        const i = c.i + Math.round((a * dx - p * dy) / 1024), j = c.j + Math.round((a * dy + p * dx) / 1024);
        const h = hs[pointIndex(i, j)];
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    if (lo < G.minGroundCm) { gorgeStats.low++; continue; }
    if (hi - lo > spread) { gorgeStats.rough++; continue; }
    // (Lower land gets a shallower gorge, down to minDepthCm.)
    const floor = lo - Math.min(depth, lo - 250);
    if (lo - floor < G.minDepthCm) { gorgeStats.floor++; continue; }
    // The ramps run up to the highest land the gorge cuts.
    const rampCells = Math.ceil((hi - floor) / G.rampCm);
    const halfLen = hf + rampCells;
    if (halfLen > maxHalf) { gorgeStats.long++; continue; }
    const R = halfLen + W + 1;
    if (c.i - R < 2 || c.j - R < 2 || c.i + R > N - 2 || c.j + R > N - 2) { gorgeStats.edge++; continue; }
    // Its ends clear of the village sites and the Broken Crown too.
    const s = spherifyInt(cubePos(c.f, c.i, c.j)), farEnd = um(halfLen * 3 + G.villageM);
    if (vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < farEnd * farEnd)) { gorgeStats.near++; continue; }
    if (crown && crown.face === c.f && (c.i - crown.ci) ** 2 + (c.j - crown.cj) ** 2 < (crown.crestCells + 14 + R) ** 2) continue;
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++) {
        // Along and across, 1/256 cell.
        const a = Math.trunc(((di * dx + dj * dy) * 256) / 1024);
        const p = Math.abs(Math.trunc(((di * dy - dj * dx) * 256) / 1024));
        if (p > G.halfTop256 || Math.abs(a) > halfLen * 256) continue;
        // The rock bridge stays standing.
        if (Math.abs(a) <= G.bridgeHalf256) continue;
        const k = pointIndex(c.i + di, c.j + dj);
        const g = hs[k];
        const over = Math.abs(a) - hf * 256;
        const bottom = over > 0 ? floor + Math.trunc((G.rampCm * over) / 256) : floor;
        if (bottom >= g) continue;
        let t: number;
        if (p <= G.halfFloor256) t = bottom;
        else t = bottom + Math.trunc(((g - bottom) * (p - G.halfFloor256)) / (G.halfTop256 - G.halfFloor256));
        // The stream along the floor (short of the ramps and of the bridge): a round channel.
        const inStream = Math.abs(a) <= (hf - G.streamGapCells) * 256 && Math.abs(a) >= G.bridgeHalf256 + G.streamGapCells * 256;
        if (inStream && p <= G.streamHalf256) {
          const f = Math.trunc((p * p * 1024) / (G.streamHalf256 * G.streamHalf256));
          t = floor - Math.trunc((G.streamCm * (1024 - f)) / 1024) - 10;
        }
        if (t < hs[k]) hs[k] = t;
      }
    if (only) {
      const D = G.deckCells;
      const rim = (p: number): number => hs[pointIndex(c.i + Math.round((-p * dy) / 1024), c.j + Math.round((p * dx) / 1024))];
      const h0 = rim(-D), h1 = rim(D);
      for (let dj = -D - 2; dj <= D + 2; dj++)
        for (let di = -D - 2; di <= D + 2; di++) {
          const a = Math.trunc(((di * dx + dj * dy) * 256) / 1024), p = Math.trunc(((dj * dx - di * dy) * 256) / 1024);
          if (Math.abs(a) > G.bridgeHalf256 || Math.abs(p) > D * 256) continue;
          hs[pointIndex(c.i + di, c.j + dj)] = h0 + Math.trunc(((h1 - h0) * (p + D * 256)) / (2 * D * 256));
        }
    }
    // The stream: one narrow lake each side of the bridge, held at a fixed level just under the floor.
    const level = floor - 20;
    const lakes: Lake[] = [];
    const q = (hf + (G.bridgeHalf256 >> 8)) >> 1;
    for (const side of [-1, 1]) {
      const ci = c.i + Math.round((side * q * dx) / 1024), cj = c.j + Math.round((side * q * dy) / 1024);
      const r = (hf - (G.bridgeHalf256 >> 8)) >> 1;
      lakes.push({ face: c.f, ci, cj, rCells: r, regionCells: r + 3, level, target: level, points: [], clearCells: halfLen + q - r + W + G.sideCells, fixed: true });
    }
    return { gorge: { face: c.f, ci: c.i, cj: c.j, dx, dy, halfFloor: hf, halfLen, floorCm: floor }, lakes };
  }
  return null;
}
