import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { GREENWILD, GREENWOOD, MIREFEN, SALTSHORE, STONECROWN, TERRAIN_COUNT, type PlanetSettings } from './planetSettings';

/**
 * The terrain map (terrain types update, step P1): which terrain type every grid point of the planet is.
 * Pure, integer-only and seeded.
 *
 * Fair on any mix: every village gets the very same layout around it.
 *  - Home: out to HOME_M from the village centre, the starting terrain.
 *  - Near ring: out to RING_M (less than half the gap to the next village, so the rings never meet), SECTORS sectors
 *    round the village, dealt from the mix like cards in the same order for every village, so each tribe has the
 *    same terrains in the same amounts within reach.
 *  - Beyond the rings (the land between and behind the villages): seeded patches, the rest of the mix.
 * Every border wobbles: the point is warped by noise before it is placed.
 */

/** Home terrain out to this far (m) round each village centre; the near ring out to RING_M. */
export const HOME_M = 62;
export const RING_M = 160;
/** Sectors in each village's near ring. */
export const SECTORS = 12;
/** The most terrains in a near ring. */
export const RING_KINDS = 4;
/** Patches beyond the rings, and how far apart (m, on the 200 m planet). */
export const PATCHES = 22;
const SPACING_M = 48;
/** How far borders wobble (metres) and the size of the wobble (metres). */
const WOBBLE_M = 16;
const WOBBLE_CELL_M = 55;
const SALT = 0x7e2a;
/** Step 96: how far round a patch (m) counts when Stonecrown looks for the land furthest from the sea. */
const INLAND_M = 42;

export interface TerrainMap {
  /** Per face: (N+1)^2 terrain ids, index j * (N+1) + i. */
  readonly kind: Uint8Array[];
  /** Each village's starting terrain, and the terrain of each sector of the near ring (the same for every village). */
  readonly starts: number[];
  readonly ring: number[];
  /** Patch centres beyond the rings (sphere positions) and each patch's terrain. */
  readonly patches: Vec3i[];
  readonly patchKind: number[];
}

const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** How many of `total` patches each terrain gets (largest remainder of the mix shares; ties to the lower id). */
export function patchCounts(mix: readonly number[], total: number): number[] {
  const sum = mix.reduce((a, b) => a + b, 0);
  const out = mix.map((x) => Math.floor((x * total) / sum));
  const rest = mix.map((x, k) => ({ k, r: (x * total) % sum })).filter((e) => mix[e.k] > 0).sort((a, b) => b.r - a.r || a.k - b.k);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (let q = 0; left > 0; q = (q + 1) % rest.length, left--) out[rest[q].k]++;
  return out;
}

/** The terrain each village starts in: the same for all (Greenwood if in the mix, else the largest share), or mixed. */
export function startTerrains(s: PlanetSettings, villages: number): number[] {
  const inMix = s.mix.map((x, k) => ({ x, k })).filter((e) => e.x > 0 && e.k !== SALTSHORE).sort((a, b) => b.x - a.x || a.k - b.k).map((e) => e.k);
  const first = s.mix[GREENWOOD] > 0 ? GREENWOOD : inMix[0];
  if (!s.mixedStarts) return Array.from({ length: villages }, () => first);
  return Array.from({ length: villages }, (_, v) => inMix[v % inMix.length]);
}

/** Spreads counts per terrain evenly round a ring of sum(counts) places (ties: the bigger share first). */
export function spread(counts: readonly number[]): number[] {
  const out: { k: number; at: number }[] = [];
  const n = counts.reduce((a, b) => a + b, 0);
  counts.forEach((c, k) => { for (let q = 0; q < c; q++) out.push({ k, at: Math.floor(((2 * q + 1) * n * 1000) / (2 * c)) }); });
  out.sort((a, b) => a.at - b.at || counts[b.k] - counts[a.k] || a.k - b.k);
  return out.map((e) => e.k);
}

/** "Diamond angle" of (x, y): 0..4 * ONE round the circle, monotonic with the true angle (integers only). */
function diamond(x: number, y: number): number {
  const ONE = 65536;
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax + ay === 0) return 0;
  if (y >= 0) return x >= 0 ? Math.floor((y * ONE) / (x + y)) : ONE + Math.floor((ax * ONE) / (ax + y));
  return x < 0 ? 2 * ONE + Math.floor((ay * ONE) / (ax + ay)) : 3 * ONE + Math.floor((x * ONE) / (x + ay));
}

/** Deals the planet's terrain (see above). With a single terrain in the mix every point is that terrain. */
export function dealTerrain(seed: number, villages: readonly CubePoint[], s: PlanetSettings, heights?: readonly Int32Array[]): TerrainMap {
  // Step 98: Saltshore is a strip along the coast, painted afterwards (src/sim/shore.ts): it takes no patch or sector.
  const mix = s.mix.map((x, k) => (k === SALTSHORE ? 0 : x));
  const kind: Uint8Array[] = [];
  const inMix = mix.map((x, k) => (x > 0 ? k : -1)).filter((k) => k >= 0);
  const V = villages.length;
  const starts = startTerrains(s, V);
  if (inMix.length <= 1) {
    const only = inMix[0] ?? GREENWOOD;
    for (let f = 0; f < 6; f++) kind.push(new Uint8Array(FACE_POINTS).fill(only));
    return { kind, starts, ring: [], patches: [], patchKind: [] };
  }
  const rng = new Rng((seed ^ SALT) | 0);
  const unitsPerM = SPHERE_UNITS / PLANET_RADIUS_M;
  const um = (metres: number): number => Math.round(metres * unitsPerM);
  const scaleM = PLANET_RADIUS_M / 200;

  // 1. The near ring: the RING_KINDS largest shares (ties: lower id), SECTORS sectors between them by share, spread round.
  const top = mix.map((x, k) => ({ x, k })).filter((e) => e.x > 0).sort((a, b) => b.x - a.x || a.k - b.k).slice(0, RING_KINDS);
  const ringMix = new Array<number>(TERRAIN_COUNT).fill(0);
  for (const e of top) ringMix[e.k] = e.x;
  const ring = spread(patchCounts(ringMix, SECTORS));
  const turn = rng.nextInt(4 * 65536);

  // 2. Patches beyond the rings, with the whole mix dealt among them (shuffled by seed).
  const centres = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const ringU = um(RING_M * scaleM);
  const patches: Vec3i[] = [];
  for (let tries = 0, gap = um(SPACING_M * scaleM); patches.length < PATCHES && tries < 40000; tries++) {
    if (tries > 0 && tries % 400 === 0) gap = Math.floor((gap * 9) / 10);
    const p = spherifyInt(cubePos(rng.nextInt(6), rng.nextInt(GRID_N + 1), rng.nextInt(GRID_N + 1)));
    if (centres.some((c) => d2(p, c) < ringU * ringU)) continue;
    if (patches.every((q) => d2(p, q) >= gap * gap)) patches.push(p);
  }
  const deck = patchCounts(mix, patches.length);
  const patchKind: number[] = [];
  for (let k = 0; k < TERRAIN_COUNT; k++) for (let c = 0; c < deck[k]; c++) patchKind.push(k);
  for (let a = patchKind.length - 1; a > 0; a--) {
    const b = rng.nextInt(a + 1);
    [patchKind[a], patchKind[b]] = [patchKind[b], patchKind[a]];
  }

  // Step 96: Stonecrown stays inland: its patches trade places with the ones that have the most land around them.
  // Step 98: the jungle and the swamp lean to the coast: theirs trade places with the ones that have the most shore.
  const coastal = mix[GREENWILD] > 0 || mix[MIREFEN] > 0;
  if (heights && (mix[STONECROWN] > 0 || coastal)) {
    const reach = um(INLAND_M);
    const land = new Array<number>(patches.length).fill(0), all = new Array<number>(patches.length).fill(0);
    for (let f = 0; f < 6; f++)
      for (let j = 0; j <= GRID_N; j += 3)
        for (let i = 0; i <= GRID_N; i += 3) {
          const p = spherifyInt(cubePos(f, i, j));
          for (let q = 0; q < patches.length; q++)
            if (d2(p, patches[q]) < reach * reach) {
              all[q]++;
              if (heights[f][pointIndex(i, j)] > 0) land[q]++;
            }
        }
    const landPm = patches.map((_p, q) => Math.floor((land[q] * 1000) / Math.max(1, all[q])));
    /** The patches whose terrain is `is` trade places so they hold the best places by `score` (among those `free`). */
    const settle = (is: (k: number) => boolean, score: (q: number) => number, free: (k: number) => boolean): void => {
      const n = patchKind.filter(is).length;
      const best = patches.map((_p, q) => ({ q, v: score(q) })).filter((e) => free(patchKind[e.q])).sort((a, b) => b.v - a.v || a.q - b.q).slice(0, n).map((e) => e.q);
      const from = patchKind.map((k, q) => (is(k) && !best.includes(q) ? q : -1)).filter((q) => q >= 0);
      for (const q of best) {
        if (is(patchKind[q])) continue;
        const o = from.shift() as number;
        [patchKind[q], patchKind[o]] = [patchKind[o], patchKind[q]];
      }
    };
    if (mix[STONECROWN] > 0) settle((k) => k === STONECROWN, (q) => landPm[q], () => true);
    // (Most shore: nearest to half land, half sea.)
    if (coastal) settle((k) => k === GREENWILD || k === MIREFEN, (q) => -Math.abs(landPm[q] - 550), (k) => k !== STONECROWN);
  }

  // 3. Each village's frame on its tangent plane (integer), for the sector angle.
  const frames = centres.map((c) => {
    const ax: Vec3i = Math.abs(c[2]) < Math.abs(c[0]) ? [0, 0, 1] : [1, 0, 0];
    const big = (a: Vec3i, b: Vec3i): Vec3i => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const e1 = big(c, ax);
    const l1 = Math.max(1, isqrt(e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2]));
    const u: Vec3i = [Math.floor((e1[0] * 4096) / l1), Math.floor((e1[1] * 4096) / l1), Math.floor((e1[2] * 4096) / l1)];
    const e2 = big([c[0] >> 8, c[1] >> 8, c[2] >> 8], u);
    const l2 = Math.max(1, isqrt(e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2]));
    const w: Vec3i = [Math.floor((e2[0] * 4096) / l2), Math.floor((e2[1] * 4096) / l2), Math.floor((e2[2] * 4096) / l2)];
    return { u, w };
  });

  // 4. Every point, warped by noise: home, near ring sector, or nearest patch beyond.
  const homeU = um(HOME_M * scaleM);
  const wob = um(WOBBLE_M);
  const cell = um(WOBBLE_CELL_M);
  for (let f = 0; f < 6; f++) {
    const out = new Uint8Array(FACE_POINTS);
    for (let j = 0; j <= GRID_N; j++)
      for (let i = 0; i <= GRID_N; i++) {
        const s0 = spherifyInt(cubePos(f, i, j));
        const p: Vec3i = [
          s0[0] + Math.floor((gradNoise(s0[0], s0[1], s0[2], cell, seed ^ 0x51) * wob) / 32768),
          s0[1] + Math.floor((gradNoise(s0[0], s0[1], s0[2], cell, seed ^ 0x52) * wob) / 32768),
          s0[2] + Math.floor((gradNoise(s0[0], s0[1], s0[2], cell, seed ^ 0x53) * wob) / 32768),
        ];
        let v = 0, vd = Infinity;
        for (let q = 0; q < V; q++) { const dd = d2(p, centres[q]); if (dd < vd) { vd = dd; v = q; } }
        let t: number;
        if (vd < homeU * homeU) t = starts[v];
        else if (vd < ringU * ringU || patches.length === 0) {
          const dx = p[0] - centres[v][0], dy = p[1] - centres[v][1], dz = p[2] - centres[v][2];
          const x = Math.floor((dx * frames[v].u[0] + dy * frames[v].u[1] + dz * frames[v].u[2]) / 4096);
          const y = Math.floor((dx * frames[v].w[0] + dy * frames[v].w[1] + dz * frames[v].w[2]) / 4096);
          const a = (diamond(x, y) + turn) % (4 * 65536);
          t = ring[Math.floor((a * SECTORS) / (4 * 65536))];
        } else {
          let best = 0, bd = Infinity;
          for (let q = 0; q < patches.length; q++) { const dd = d2(p, patches[q]); if (dd < bd) { bd = dd; best = q; } }
          t = patchKind[best];
        }
        out[pointIndex(i, j)] = t;
      }
    kind.push(out);
  }
  return { kind, starts, ring, patches, patchKind };
}
