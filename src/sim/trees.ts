import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { FX, forestMaskFx, noiseAt, smoothFx, VILLAGE_CLEAR_M } from './forest';
import { classifyWater, LAKE, OCEAN } from './water';
import type { Terrain } from './terrain';

/**
 * Trees: where each one stands is part of the game rules (they are a resource), so the list is made here,
 * deterministically from the world seed, with integers only.
 *
 * A tree stands in one grid cell (face, i, j; i, j in 0..N-1) at an integer sub-cell offset (u, v in 0..255,
 * the point (i + (u + 0.5) / 256, j + (v + 0.5) / 256) in grid coordinates).
 */
export const PINE = 0;
export const BIRCH = 1;
export const SPECIES_NAMES = ['pine', 'birch'] as const;
/** Shape variants per species (the renderer builds this many). */
export const TREE_VARIANTS = 12;

/** Placement rules (cm above sea level; metres). */
export const TREE_RULES = {
  /** No trees below this (beaches and wet sand end below ~1.7 m) or above this. */
  minHeightCm: 170,
  maxHeightCm: 4500,
  /** No trees on slopes steeper than this (tan^2 of 30 degrees = 1/3). */
  maxSlopeTan2Num: 1,
  maxSlopeTan2Den: 3,
  /** Village centres stay clear. */
  villageClearM: VILLAGE_CLEAR_M,
  /** Trunks never closer than this. */
  minSpacingM: 1.8,
} as const;

export interface TreeList {
  readonly count: number;
  readonly face: Uint8Array;
  readonly i: Uint16Array;
  readonly j: Uint16Array;
  /** Sub-cell offset, 0..255 along i and j. */
  readonly u: Uint8Array;
  readonly v: Uint8Array;
  readonly species: Uint8Array;
  readonly variant: Uint8Array;
  /** Size / age, 0..255 (the renderer maps it to a height range per species). */
  readonly size: Uint8Array;
  /** Integer sphere position of the trunk (3 per tree; for distances in the rules). */
  readonly pos: Int32Array;
  /** Ground height at the trunk, cm. */
  readonly groundCm: Int32Array;
  /** Trees per species. */
  readonly perSpecies: [number, number];
  /** Spell book (Wildwood): spare places at the end of the list (no tree yet; the rules give them a spot when a
   * spell grows a tree). The planted trees are 0 .. count - wild - 1. */
  readonly wild: number;
  /** Step 64b: a fallen giant (natural landmark): 0 an ordinary tree, 1-8 a giant lying towards grid direction (n - 1)
   * (0 +i, 1 +i+j, 2 +j, 3 -i+j, 4 -i, 5 -i-j, 6 -j, 7 +i-j). Set by markGiants after planting. */
  readonly giant: Uint8Array;
  /** Step 64e: driftwood (natural landmark): 0 none, 1-8 a bleached trunk lying on a beach towards grid direction
   * (n - 1), as for giant. Added by addDriftwood after planting, at the end of the planted trees. */
  readonly drift: Uint8Array;
  /** Step 64h: the Old Giant (large natural landmark): the index of the one ancient tree that can't be felled and
   * drops a log now and then (OLD_GIANT), or -1. Set by addOldGiant. */
  readonly old: number;
}

/** Spell book: spare tree places for Wildwood (the most young trees the spell can have grown over a match). */
export const WILD_SPARES = 800;

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (metres: number): number => Math.round(metres * UNITS_PER_M);
const SALT = 0x7aee5;

/** Grid points (per face) within a few cells of an enclosed lake: birches like lake shores. */
function nearLakes(terrain: Terrain): Uint8Array[] {
  const water = classifyWater(terrain.heights);
  const S = GRID_N + 1;
  const R = 6;
  return water.kind.map((kind) => {
    const out = new Uint8Array(FACE_POINTS);
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        if (kind[j * S + i] !== LAKE) continue;
        for (let b = Math.max(0, j - R); b <= Math.min(GRID_N, j + R); b++)
          for (let a = Math.max(0, i - R); a <= Math.min(GRID_N, i + R); a++) out[b * S + a] = 1;
      }
    return out;
  });
}

/** Bilinear blend of four integer vectors with sub-cell weights u, v in 0..256. */
function bilerp3(a: Vec3i, b: Vec3i, c: Vec3i, d: Vec3i, u: number, v: number): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const top = a[k] * (256 - u) + b[k] * u;
    const bot = c[k] * (256 - u) + d[k] * u;
    out[k] = Math.floor((top * (256 - v) + bot * v) / 65536);
  }
  return out;
}

/** Plants the planet's trees from the seed. */
export function plantTrees(terrain: Terrain, seed: number): TreeList {
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const lakeNear = nearLakes(terrain);
  const clear = units(TREE_RULES.villageClearM);
  const spacing = units(TREE_RULES.minSpacingM);
  const BUCKET = units(4);
  const buckets = new Map<number, number[]>();
  const bucketKey = (x: number, y: number, z: number): number =>
    ((Math.floor(x / BUCKET) + 1024) * 2048 + Math.floor(y / BUCKET) + 1024) * 2048 + Math.floor(z / BUCKET) + 1024;

  const face: number[] = [], ci: number[] = [], cj: number[] = [], cu: number[] = [], cv: number[] = [];
  const sp: number[] = [], va: number[] = [], sz: number[] = [], pos: number[] = [], gcm: number[] = [];
  const per: [number, number] = [0, 0];

  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    const near = lakeNear[f];
    for (let j = 0; j < GRID_N; j++) {
      for (let i = 0; i < GRID_N; i++) {
        const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)];
        const h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
        // Quick rejects on the cell's corners first (most of the planet is sea or out of range).
        const lo = Math.min(h00, h10, h01, h11);
        const hi = Math.max(h00, h10, h01, h11);
        if (hi < TREE_RULES.minHeightCm || lo > TREE_RULES.maxHeightCm) continue;

        const hA = hash3(i, j, f, seed ^ SALT);
        const hB = hash3(j, f, i, (seed ^ SALT) + 1);
        const u = hA >>> 24;
        const v = (hA >>> 16) & 255;
        const uu = 2 * u + 1; // sub-cell weight in 0..512 halves -> use (u + 0.5) / 256
        const vv = 2 * v + 1;
        const hCm = Math.floor(((h00 * (512 - uu) + h10 * uu) * (512 - vv) + (h01 * (512 - uu) + h11 * uu) * vv) / (512 * 512));
        if (hCm < TREE_RULES.minHeightCm || hCm > TREE_RULES.maxHeightCm) continue;

        const p00 = spherifyInt(cubePos(f, i, j));
        const p10 = spherifyInt(cubePos(f, i + 1, j));
        const p01 = spherifyInt(cubePos(f, i, j + 1));
        const p11 = spherifyInt(cubePos(f, i + 1, j + 1));
        // Slope over the cell (both diagonals' halves averaged), compared in sphere units.
        const cellU = isqrt((p10[0] - p00[0]) ** 2 + (p10[1] - p00[1]) ** 2 + (p10[2] - p00[2]) ** 2);
        const toU = (cm: number): number => Math.floor((cm * SPHERE_UNITS) / (PLANET_RADIUS_M * 100));
        const gx = toU(Math.floor((h10 - h00 + h11 - h01) / 2));
        const gy = toU(Math.floor((h01 - h00 + h11 - h10) / 2));
        const slope2 = gx * gx + gy * gy; // (rise per cell)^2
        if (slope2 * TREE_RULES.maxSlopeTan2Den > cellU * cellU * TREE_RULES.maxSlopeTan2Num) continue;

        const s = bilerp3(p00, p10, p01, p11, Math.floor(uu / 2), Math.floor(vv / 2));
        let inVillage = false;
        for (const vc of villages) {
          const dx = s[0] - vc[0], dy = s[1] - vc[1], dz = s[2] - vc[2];
          if (dx * dx + dy * dy + dz * dz < clear * clear) inVillage = true;
        }
        if (inVillage) continue;

        // Density: forests (with small clearings) about one tree per 25 m^2; open grassland sparse, in small groups.
        const forest = forestMaskFx(s, villages);
        const clearing = smoothFx(-Math.round(0.3 * FX), -Math.round(0.17 * FX), noiseAt(s, 16, 5.3, 2.1, 7.7));
        const pForest = Math.floor((Math.floor((forest * 34078) / FX) * clearing) / FX); // 0.52 per cell inside forest
        const groups = noiseAt(s, 38, 1.9, 8.8, 3.3);
        const pOpen = Math.floor(((240 + Math.floor((smoothFx(Math.round(0.26 * FX), Math.round(0.4 * FX), groups) * 5243) / FX)) * (FX - forest)) / FX);
        const p = Math.max(pForest, pOpen);
        if ((hB & 0xffff) >= p) continue;

        // Spacing: no trunk closer than the minimum to one already planted.
        let tooClose = false;
        const bx = Math.floor(s[0] / BUCKET), by = Math.floor(s[1] / BUCKET), bz = Math.floor(s[2] / BUCKET);
        for (let dx = -1; dx <= 1 && !tooClose; dx++)
          for (let dy = -1; dy <= 1 && !tooClose; dy++)
            for (let dz = -1; dz <= 1 && !tooClose; dz++) {
              const list = buckets.get(bucketKey((bx + dx) * BUCKET, (by + dy) * BUCKET, (bz + dz) * BUCKET));
              if (!list) continue;
              for (const t of list) {
                const ex = pos[t * 3] - s[0], ey = pos[t * 3 + 1] - s[1], ez = pos[t * 3 + 2] - s[2];
                if (ex * ex + ey * ey + ez * ez < spacing * spacing) {
                  tooClose = true;
                  break;
                }
              }
            }
        if (tooClose) continue;

        // Species: pines on higher, hillier ground and in forest cores; birches at forest edges, low ground and
        // lake shores; mixed in between.
        const lake = near[pointIndex(i, j)] | near[pointIndex(i + 1, j + 1)];
        let pine = Math.floor((FX * 3) / 10);
        pine += Math.floor(((hCm - 1400) * Math.floor(FX / 2)) / 2600);
        pine += Math.floor(((forest - Math.floor(FX / 2)) * 9) / 10);
        pine += Math.floor((Math.min(slope2 * 3, cellU * cellU) * Math.floor(FX / 4)) / Math.max(1, cellU * cellU));
        pine -= lake ? Math.floor((FX * 2) / 5) : 0;
        pine += Math.floor((noiseAt(s, 30, 4.4, 0.6, 2.2) * 7) / 10);
        const species = (hash3(f, i, j, seed + 77) & 0xffff) < pine ? PINE : BIRCH;

        const t = face.length;
        face.push(f); ci.push(i); cj.push(j); cu.push(u); cv.push(v);
        sp.push(species);
        va.push(Math.floor((((hB >>> 16) & 0xfff) * TREE_VARIANTS) / 4096));
        // Older, taller trees in forest cores; younger at the edges and in the open.
        const age = 70 + ((hA >>> 8) & 127) + Math.floor((forest * 58) / FX);
        sz.push(Math.min(255, age));
        pos.push(s[0], s[1], s[2]);
        gcm.push(hCm);
        per[species]++;
        const key = bucketKey(s[0], s[1], s[2]);
        const list = buckets.get(key);
        if (list) list.push(t);
        else buckets.set(key, [t]);
      }
    }
  }
  return {
    count: face.length,
    face: Uint8Array.from(face),
    i: Uint16Array.from(ci),
    j: Uint16Array.from(cj),
    u: Uint8Array.from(cu),
    v: Uint8Array.from(cv),
    species: Uint8Array.from(sp),
    variant: Uint8Array.from(va),
    size: Uint8Array.from(sz),
    pos: Int32Array.from(pos),
    groundCm: Int32Array.from(gcm),
    perSpecies: per,
    wild: 0,
    giant: new Uint8Array(face.length),
    drift: new Uint8Array(face.length),
    old: -1,
  };
}

/**
 * Spell book: the list with n spare places at the end (each a copy of tree 0, so it sits somewhere valid until the
 * rules give it its own spot; a spare is never a tree until then).
 */
export function withSpares(t: TreeList, n: number): TreeList {
  const c = t.count + n;
  const grow = <A extends Uint8Array | Uint16Array | Int32Array>(a: A, per: number, make: (len: number) => A): A => {
    const b = make(c * per);
    b.set(a);
    for (let k = t.count; k < c; k++) for (let q = 0; q < per; q++) b[k * per + q] = a[q];
    return b;
  };
  return {
    count: c,
    face: grow(t.face, 1, (l) => new Uint8Array(l)),
    i: grow(t.i, 1, (l) => new Uint16Array(l)),
    j: grow(t.j, 1, (l) => new Uint16Array(l)),
    u: grow(t.u, 1, (l) => new Uint8Array(l)),
    v: grow(t.v, 1, (l) => new Uint8Array(l)),
    species: grow(t.species, 1, (l) => new Uint8Array(l)),
    variant: grow(t.variant, 1, (l) => new Uint8Array(l)),
    size: grow(t.size, 1, (l) => new Uint8Array(l)),
    pos: grow(t.pos, 3, (l) => new Int32Array(l)),
    groundCm: grow(t.groundCm, 1, (l) => new Int32Array(l)),
    perSpecies: t.perSpecies,
    wild: t.wild + n,
    giant: (() => {
      const g = new Uint8Array(c);
      g.set(t.giant);
      return g;
    })(),
    drift: (() => {
      const g = new Uint8Array(c);
      g.set(t.drift);
      return g;
    })(),
    old: t.old,
  };
}

/** Spell book: where a tree at cell (f, i, j) and sub-cell offset (u, v) stands, and its ground height (cm). */
export function treeSpot(terrain: Terrain, f: number, i: number, j: number, u: number, v: number): { pos: [number, number, number]; hCm: number } {
  const hs = terrain.heights[f];
  const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)];
  const h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
  const uu = 2 * u + 1, vv = 2 * v + 1;
  const hCm = Math.floor(((h00 * (512 - uu) + h10 * uu) * (512 - vv) + (h01 * (512 - uu) + h11 * uu) * vv) / (512 * 512));
  const p00 = spherifyInt(cubePos(f, i, j)), p10 = spherifyInt(cubePos(f, i + 1, j));
  const p01 = spherifyInt(cubePos(f, i, j + 1)), p11 = spherifyInt(cubePos(f, i + 1, j + 1));
  return { pos: bilerp3(p00, p10, p01, p11, Math.floor(uu / 2), Math.floor(vv / 2)), hCm };
}

/** FNV-1a over the tree list (for the world checksum). */
export function treeChecksum(t: TreeList): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  mix(t.count);
  for (let k = 0; k < t.count; k++) {
    mix(t.face[k]); mix(t.i[k]); mix(t.j[k]); mix(t.u[k]); mix(t.v[k]); mix(t.species[k]); mix(t.variant[k]); mix(t.size[k]);
    if (t.giant[k]) mix(t.giant[k]);
    if (t.drift[k]) mix(0x100 + t.drift[k]);
  }
  if (t.old >= 0) mix(0x200 + t.old);
  return h >>> 0;
}

/**
 * Step 64b, natural landmarks: fallen giants. A few of the biggest pines far from the villages were once twice the
 * size of any other tree and fell long ago: they lie across the land, a wall until Kin cut them up, and hold
 * GIANT.logs logs (an ordinary tree holds 4). Each lies along a grid direction with no other trunk on its line.
 */
export const GIANT = {
  /** How many on the 1v1 planet (more on bigger planets, by area). */
  count: 5,
  /** Logs in one (an ordinary tree: ECONOMY.logsPerTree). */
  logs: 12,
  /** Drawn this many times an ordinary tree of its size (per mille). */
  scalePm: 2100,
  /** How long it lies (cm, stump to the end of the logs) and how thick it blocks (cm, radius). */
  lengthCm: 3000,
  blockCm: 55,
  /** Not nearer a village than this (m); at least this far apart (m). */
  villageM: 90,
  spacingM: 60,
  /** No other trunk within this of its line (m). */
  clearM: 2.5,
} as const;

const GDIR: readonly [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Marks the fallen giants in a planted tree list (call before anything reads the list). */
export function markGiants(t: TreeList, terrain: Terrain, seed: number): void {
  const G = GIANT;
  const scale = Math.max(1, Math.floor((PLANET_RADIUS_M * PLANET_RADIUS_M * 4) / (200 * 200)));
  const want = Math.floor((G.count * scale) / 4);
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const vClear = units(G.villageM), space = units(G.spacingM), clear = units(G.clearM);
  const n = t.count - t.wild;
  const cand: { k: number; score: number }[] = [];
  for (let k = 0; k < n; k++) {
    if (t.species[k] !== PINE || t.size[k] < 170) continue;
    const p = [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
    if (villages.some((v) => (v[0] - p[0]) ** 2 + (v[1] - p[1]) ** 2 + (v[2] - p[2]) ** 2 < vClear * vClear)) continue;
    cand.push({ k, score: hash3(k, t.size[k], 7, seed ^ 0x61a7) });
  }
  cand.sort((a, b) => a.score - b.score || a.k - b.k);
  // Trees by 6 m bucket, for the line check.
  const B = units(6);
  const key = (x: number, y: number, z: number): number => ((Math.floor(x / B) + 1024) * 2048 + Math.floor(y / B) + 1024) * 2048 + Math.floor(z / B) + 1024;
  const buckets = new Map<number, number[]>();
  for (let k = 0; k < n; k++) {
    const kk = key(t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]);
    const l = buckets.get(kk);
    if (l) l.push(k);
    else buckets.set(kk, [k]);
  }
  const chosen: number[] = [];
  for (const { k, score } of cand) {
    if (chosen.length >= want) break;
    const p = [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
    if (chosen.some((c) => (t.pos[c * 3] - p[0]) ** 2 + (t.pos[c * 3 + 1] - p[1]) ** 2 + (t.pos[c * 3 + 2] - p[2]) ** 2 < space * space)) continue;
    const f = t.face[k], i = t.i[k], j = t.j[k];
    const hs = terrain.heights[f];
    // Try the 8 directions from a seeded start: the line must stay on its face, on gentle dry land, clear of trunks.
    for (let a = 0; a < 8; a++) {
      const d = (a + (score >>> 8)) & 7;
      const [di, dj] = GDIR[d];
      const cell = di && dj ? 427 : 302; // cm per grid step (a diagonal is about 1.414 cells)
      const steps = Math.floor((G.lengthCm + cell - 1) / cell);
      const ei = i + di * steps, ej = j + dj * steps;
      if (ei < 0 || ej < 0 || ei > GRID_N || ej > GRID_N) continue;
      let ok = true;
      let prev = hs[pointIndex(i, j)];
      for (let s = 1; s <= steps && ok; s++) {
        const h = hs[pointIndex(i + di * s, j + dj * s)];
        if (h < TREE_RULES.minHeightCm || Math.abs(h - prev) > 150) ok = false;
        prev = h;
      }
      if (!ok) continue;
      const e = spherifyInt(cubePos(f, ei, ej));
      // Other trunks near the line (point-to-segment distance, sampled every 2 m).
      const segs = Math.floor((G.lengthCm + 199) / 200);
      for (let s = 0; s <= segs && ok; s++) {
        const q = [p[0] + Math.trunc(((e[0] - p[0]) * s) / segs), p[1] + Math.trunc(((e[1] - p[1]) * s) / segs), p[2] + Math.trunc(((e[2] - p[2]) * s) / segs)];
        const bx = Math.floor(q[0] / B), by = Math.floor(q[1] / B), bz = Math.floor(q[2] / B);
        for (let x = -1; x <= 1 && ok; x++)
          for (let y = -1; y <= 1 && ok; y++)
            for (let z = -1; z <= 1 && ok; z++)
              for (const o of buckets.get(key((bx + x) * B, (by + y) * B, (bz + z) * B)) ?? []) {
                if (o === k) continue;
                const dx = t.pos[o * 3] - q[0], dy = t.pos[o * 3 + 1] - q[1], dz = t.pos[o * 3 + 2] - q[2];
                if (dx * dx + dy * dy + dz * dz < clear * clear) { ok = false; break; }
              }
      }
      if (!ok) continue;
      t.giant[k] = d + 1;
      chosen.push(k);
      break;
    }
  }
}

/**
 * Step 64e, natural landmarks: driftwood. Bleached trunks washed up on sea beaches, lying along the shore: a little
 * free wood (DRIFT.logs each) for Kin to collect. Cut up, a piece is gone for good (no stump, no regrowth).
 */
export const DRIFT = {
  /** Pieces on the 1v1 planet (more on bigger planets, by area). */
  count: 10,
  logs: 2,
  /** Drawn at this size against an ordinary birch of its size (per mille). */
  scalePm: 900,
  /** Beach: land this high (cm) with sea within 2 cells. */
  beachCm: [15, 160] as readonly [number, number],
  /** Not nearer a village middle than this (m); pieces at least this far apart (m). */
  villageM: 40,
  spacingM: 18,
} as const;

/** Returns the planted list with driftwood appended (call before withSpares; it has no spare places yet). */
export function addDriftwood(t: TreeList, terrain: Terrain, seed: number): TreeList {
  const D = DRIFT;
  const N = GRID_N;
  const scale = Math.max(1, Math.floor((PLANET_RADIUS_M * PLANET_RADIUS_M * 4) / (200 * 200)));
  const want = Math.floor((D.count * scale) / 4);
  const kinds = classifyWater(terrain.heights).kind;
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const vClear = units(D.villageM), space = units(D.spacingM);
  const cand: { f: number; i: number; j: number; score: number }[] = [];
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f], kd = kinds[f];
    for (let j = 3; j < N - 3; j++)
      for (let i = 3; i < N - 3; i++) {
        const h = hs[pointIndex(i, j)];
        if (h < D.beachCm[0] || h > D.beachCm[1]) continue;
        let sea = false;
        for (let b = j - 2; b <= j + 2 && !sea; b++) for (let a = i - 2; a <= i + 2; a++) if (kd[pointIndex(a, b)] === OCEAN) { sea = true; break; }
        if (!sea) continue;
        cand.push({ f, i, j, score: hash3(i, j, f, seed ^ 0xd71f) });
      }
  }
  cand.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
  const picked: { f: number; i: number; j: number; dir: number; pos: [number, number, number]; h: number; hh: number }[] = [];
  const far = (p: readonly number[], q: readonly number[], r: number): boolean => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 >= r * r;
  for (const c of cand) {
    if (picked.length >= want) break;
    const spot = treeSpot(terrain, c.f, c.i, c.j, 128, 128);
    const hc = terrain.heights[c.f];
    if (spot.hCm < D.beachCm[0] || spot.hCm > D.beachCm[1] || hc[pointIndex(c.i + 1, c.j)] <= 0 || hc[pointIndex(c.i, c.j + 1)] <= 0 || hc[pointIndex(c.i + 1, c.j + 1)] <= 0) continue;
    if (!villages.every((v) => far(v, spot.pos, vClear))) continue;
    if (!picked.every((o) => far(o.pos, spot.pos, space))) continue;
    // Lies along the shore: the grid direction (two cells out) whose ground is nearest its own height, all of it dry.
    const hs = terrain.heights[c.f];
    let dir = -1, best = 1 << 30;
    for (let d = 0; d < 8; d++) {
      const [di, dj] = GDIR[d];
      const a = hs[pointIndex(c.i + di, c.j + dj)], b = hs[pointIndex(c.i + 2 * di, c.j + 2 * dj)];
      if (a <= 0 || b <= 0) continue;
      const cost = Math.abs(a - spot.hCm) + Math.abs(b - spot.hCm);
      if (cost < best) { best = cost; dir = d; }
    }
    if (dir < 0) continue;
    picked.push({ f: c.f, i: c.i, j: c.j, dir, pos: spot.pos, h: spot.hCm, hh: c.score });
  }
  const m = picked.length;
  const n = t.count + m;
  const ext = <A extends Uint8Array | Uint16Array | Int32Array>(a: A, per: number, make: (len: number) => A): A => {
    const b = make(n * per);
    b.set(a);
    return b;
  };
  const out = {
    count: n,
    face: ext(t.face, 1, (l) => new Uint8Array(l)),
    i: ext(t.i, 1, (l) => new Uint16Array(l)),
    j: ext(t.j, 1, (l) => new Uint16Array(l)),
    u: ext(t.u, 1, (l) => new Uint8Array(l)),
    v: ext(t.v, 1, (l) => new Uint8Array(l)),
    species: ext(t.species, 1, (l) => new Uint8Array(l)),
    variant: ext(t.variant, 1, (l) => new Uint8Array(l)),
    size: ext(t.size, 1, (l) => new Uint8Array(l)),
    pos: ext(t.pos, 3, (l) => new Int32Array(l)),
    groundCm: ext(t.groundCm, 1, (l) => new Int32Array(l)),
    perSpecies: [t.perSpecies[0], t.perSpecies[1] + m] as [number, number],
    wild: t.wild,
    giant: ext(t.giant, 1, (l) => new Uint8Array(l)),
    drift: ext(t.drift, 1, (l) => new Uint8Array(l)),
    old: t.old,
  };
  picked.forEach((p, q) => {
    const k = t.count + q;
    out.face[k] = p.f; out.i[k] = p.i; out.j[k] = p.j; out.u[k] = 128; out.v[k] = 128;
    out.species[k] = BIRCH;
    out.variant[k] = (p.hh >>> 8) % TREE_VARIANTS;
    out.size[k] = 170 + ((p.hh >>> 16) & 63);
    out.pos[k * 3] = p.pos[0]; out.pos[k * 3 + 1] = p.pos[1]; out.pos[k * 3 + 2] = p.pos[2];
    out.groundCm[k] = p.h;
    out.drift[k] = p.dir + 1;
  });
  return out;
}

/**
 * Step 64h, natural landmarks: the Old Giant. One enormous ancient pine, about 40 m tall, alone in a clearing far
 * from the villages. It can't be felled (no axe, no land spell, no lava brings it down) and blocks a wide circle
 * round its roots (a boulder-kind obstacle, src/sim/boulders.ts KIND_OLD_GIANT); every dropTicks it drops a log by
 * its roots (up to maxLoose lying there at once) for Kin to collect (a Chop order on it gathers them).
 */
export const OLD_GIANT = {
  /** How many on the 1v1 planet (more on bigger planets, by area). */
  count: 1,
  /** Drawn this many times an ordinary pine of its size (per mille): an old pine is about 17 m, this about 40. */
  scalePm: 2400,
  /** Drawn this much wider again (per mille): an ancient tree's trunk and crown spread (render only). */
  widePm: 1600,
  /** Not nearer a village than this (m); a looser second try (m) on a crowded planet. */
  villageM: [100, 80] as readonly [number, number],
  /** Its clearing: no other tree within this (m); no fallen giant or driftwood within farM (m). */
  clearM: 16,
  farM: 40,
  /** Ground: this high (cm), and within this of its height over the points two cells round it (cm). */
  groundCm: [300, 3500] as readonly [number, number],
  roughCm: 260,
  /** A log every dropTicks (2 minutes), up to maxLoose lying by its roots at once, dropCm from its trunk. */
  dropTicks: 1200,
  maxLoose: 3,
  dropCm: 330,
  /** Its roots block walking in a circle this wide (cm, a boulder's diameter: it blocks 42% of it, ~1.9 m). */
  blockDiamCm: 450,
} as const;

/** Returns the list with the Old Giant chosen among the planted pines and its clearing cut (call after markGiants). */
export function addOldGiant(t: TreeList, terrain: Terrain, seed: number): TreeList {
  const O = OLD_GIANT;
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const n = t.count - t.wild;
  const at = (k: number): [number, number, number] => [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
  const dd = (a: readonly number[], b: readonly number[]): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const marked: number[] = [];
  for (let k = 0; k < n; k++) if (t.giant[k] || t.drift[k]) marked.push(k);
  const cand: { k: number; score: number }[] = [];
  for (let k = 0; k < n; k++) {
    if (t.species[k] !== PINE || t.size[k] < 150 || t.giant[k] || t.drift[k]) continue;
    const h = t.groundCm[k];
    if (h < O.groundCm[0] || h > O.groundCm[1]) continue;
    cand.push({ k, score: hash3(k, t.size[k], 11, seed ^ 0x01d6) });
  }
  cand.sort((a, b) => a.score - b.score || a.k - b.k);
  const far = units(O.farM);
  let pick = -1;
  for (const vm of O.villageM) {
    const vClear = units(vm);
    for (const { k } of cand) {
      const p = at(k);
      if (villages.some((v) => dd(v, p) < vClear * vClear)) continue;
      if (marked.some((m) => dd(at(m), p) < far * far)) continue;
      const hs = terrain.heights[t.face[k]];
      const i = t.i[k], j = t.j[k];
      if (i < 2 || j < 2 || i > GRID_N - 3 || j > GRID_N - 3) continue;
      let ok = true;
      for (let b = j - 2; b <= j + 3 && ok; b++)
        for (let a = i - 2; a <= i + 3; a++) if (Math.abs(hs[pointIndex(a, b)] - t.groundCm[k]) > O.roughCm || hs[pointIndex(a, b)] <= 0) { ok = false; break; }
      if (!ok) continue;
      pick = k;
      break;
    }
    if (pick >= 0) break;
  }
  if (pick < 0) return t;
  // The clearing: every other tree within clearM goes (the list keeps its order otherwise).
  const clear = units(O.clearM);
  const pp = at(pick);
  const keep: number[] = [];
  for (let k = 0; k < t.count; k++) if (k === pick || k >= n || dd(at(k), pp) >= clear * clear) keep.push(k);
  const take = <A extends Uint8Array | Uint16Array | Int32Array>(a: A, per: number, make: (len: number) => A): A => {
    const b = make(keep.length * per);
    keep.forEach((k, q) => {
      for (let r = 0; r < per; r++) b[q * per + r] = a[k * per + r];
    });
    return b;
  };
  const species = take(t.species, 1, (l) => new Uint8Array(l));
  const size = take(t.size, 1, (l) => new Uint8Array(l));
  const old = keep.indexOf(pick);
  size[old] = 255;
  let pines = 0;
  for (let q = 0; q < keep.length - t.wild; q++) if (species[q] === PINE) pines++;
  return {
    count: keep.length,
    face: take(t.face, 1, (l) => new Uint8Array(l)),
    i: take(t.i, 1, (l) => new Uint16Array(l)),
    j: take(t.j, 1, (l) => new Uint16Array(l)),
    u: take(t.u, 1, (l) => new Uint8Array(l)),
    v: take(t.v, 1, (l) => new Uint8Array(l)),
    species,
    variant: take(t.variant, 1, (l) => new Uint8Array(l)),
    size,
    pos: take(t.pos, 3, (l) => new Int32Array(l)),
    groundCm: take(t.groundCm, 1, (l) => new Int32Array(l)),
    perSpecies: [pines, keep.length - t.wild - pines],
    wild: t.wild,
    giant: take(t.giant, 1, (l) => new Uint8Array(l)),
    drift: take(t.drift, 1, (l) => new Uint8Array(l)),
    old,
  };
}
