import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { FX, forestMaskFx, noiseAt, smoothFx, VILLAGE_CLEAR_M } from './forest';
import { classifyWater, LAKE } from './water';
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
  }
  return h >>> 0;
}
