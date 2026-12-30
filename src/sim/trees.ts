import { ASHLANDS, EMBERLEAF, FROSTMOOR, GOLDGRASS, GREENWILD, landmarkCount, MIREFEN, SALTSHORE, STONECROWN, SUNSCAR } from './planetSettings';
import { ASH_RULES, ashMarkClear } from './ash';
import { emberMarkClear } from './ember';
import { isletGrove, shoreMarkClear } from './shoreMarks';
import { STONE_RULES, stoneMarkClear } from './highlands';
import { beachClear, SHORE_RULES } from './shore';
import { MIRE_RULES, mireMarkClear } from './mire';
import { tundraMarkClear, TUNDRA_RULES } from './tundra';
import { savannaMarkClear, SAVANNA_RULES } from './savanna';
import { jungleMarkClear, JUNGLE_RULES } from './jungle';
import { onHotSprings } from './hotsprings';
import { onHollow } from './hollow';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { FX, forestMaskFx, noiseAt, smoothFx, VILLAGE_CLEAR_M } from './forest';
import { LAKE } from './water';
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
/** Step 81 (Sunscar): fan palms by water, low flat-topped ironthorns, and bleached dead snags. */
export const PALM = 2;
export const THORN = 3;
export const SNAG = 4;
/**
 * Step 83 (Greenwild): the giant Crowntree of the forest cores, tree ferns, clumps of reed-cane by water, paddle-leaf
 * plants in the gaps, and mangroves on stilt roots along the coast and in the swamp shallows.
 */
export const CROWN = 5;
export const FERN = 6;
export const CANE = 7;
export const PADDLE = 8;
export const MANGROVE = 9;
/**
 * Step 85 (Goldgrass): the wide flat-topped Parasol tree of the open grass, the rare huge Bottle tree, and slim
 * Yellowbarks by water.
 */
export const PARASOL = 10;
export const BOTTLE = 11;
export const YELLOWBARK = 12;
/** Step 87: the Frostmoor's trees: the narrow dark Frostfir, the low wind-bent Crookwillow, the golden Paletree. */
export const FROSTFIR = 13;
export const CROOKWILLOW = 14;
export const PALETREE = 15;
/** Step 90: the Mirefen's trees: the wide Weepwillow, the drowned dead tree standing in the pools, the Bogcypress. */
export const WEEPWILLOW = 16;
export const DROWNED = 17;
export const BOGCYPRESS = 18;
/** Step 92: the Ashlands' trees: the burnt Charred snag, the living Cinderpine, the twisted Ashfig. */
export const CHARRED = 19;
export const CINDERPINE = 20;
export const ASHFIG = 21;
/** Step 94: Emberleaf's trees: the scarlet Emberwood, the heavy Goldenoak, the tall Copperbeech. Ordinary wood (4 logs). */
export const EMBERWOOD = 22;
export const GOLDENOAK = 23;
export const COPPERBEECH = 24;
/** Step 96: Stonecrown's trees: the wind-bent Windpine, the red-berried Cragberry, the low twisted Knotwood (4 logs). */
export const WINDPINE = 25;
export const CRAGBERRY = 26;
export const KNOTWOOD = 27;
/** Step 98: Saltshore's trees: the leaning Saltpalm, the tall wispy Sighwood, the low crooked Drumleaf. */
export const SALTPALM = 28;
export const SIGHWOOD = 29;
export const DRUMLEAF = 30;
export const SPECIES_NAMES = ['pine', 'birch', 'palm', 'ironthorn', 'snag', 'crowntree', 'tree fern', 'reed-cane', 'paddle-leaf', 'mangrove', 'parasol tree', 'bottle tree', 'yellowbark', 'frostfir', 'crookwillow', 'paletree', 'weepwillow', 'drowned tree', 'bogcypress', 'charred snag', 'cinderpine', 'ashfig', 'emberwood', 'goldenoak', 'copperbeech', 'windpine', 'cragberry', 'knotwood', 'saltpalm', 'sighwood', 'drumleaf'] as const;
export const SPECIES_COUNT = SPECIES_NAMES.length;
/** Step 81: trees per cell in the desert, out of 256 of the woods' (about a fifth: the desert is short of wood). */
export const DESERT_TREES = 52;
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
  /** Trees per species (index = species). */
  readonly perSpecies: number[];
  /** Spell book (Wildwood): spare places at the end of the list (no tree yet; the rules give them a spot when a
   * spell grows a tree). The planted trees are 0 .. count - wild - 1. */
  readonly wild: number;
  /** Step 64b: a fallen giant (natural landmark): 0 an ordinary tree, 1-8 a giant lying towards grid direction (n - 1)
   * (0 +i, 1 +i+j, 2 +j, 3 -i+j, 4 -i, 5 -i-j, 6 -j, 7 +i-j). Set by markGiants after planting. */
  readonly giant: Uint8Array;
  /** Step 64h: the Old Giant (large natural landmark): the index of the one ancient tree that can't be felled and
   * drops a log now and then (OLD_GIANT), or -1. Set by addOldGiant. */
  readonly old: number;
}

/** Spell book: spare tree places for Wildwood (the most young trees the spell can have grown over a match). Step 247: and
 *  for the woods beside the starts and the food. */
export const WILD_SPARES = 1100;

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (metres: number): number => Math.round(metres * UNITS_PER_M);
const SALT = 0x7aee5;

/** Grid points (per face) within a few cells of an enclosed lake: birches like lake shores. */
function nearLakes(terrain: Terrain): Uint8Array[] {
  const water = terrain.waterMap();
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
  const per: number[] = new Array<number>(SPECIES_COUNT).fill(0);
  // Step 81: desert cells (any corner Sunscar) get a fifth of the trees, and desert species.
  const kinds = terrain.map.kind;
  const desertCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === SUNSCAR || kd[pointIndex(i + 1, j)] === SUNSCAR || kd[pointIndex(i, j + 1)] === SUNSCAR || kd[pointIndex(i + 1, j + 1)] === SUNSCAR;
  };
  // Step 83: jungle cells (any corner Greenwild, no desert corner) get half as many trees again, jungle species, and
  // mangroves down into the swamp shallows.
  const jungleCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === GREENWILD || kd[pointIndex(i + 1, j)] === GREENWILD || kd[pointIndex(i, j + 1)] === GREENWILD || kd[pointIndex(i + 1, j + 1)] === GREENWILD;
  };

  // Step 85: savanna cells (any corner Goldgrass, no desert or jungle corner): scattered trees, savanna species.
  const savannaCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === GOLDGRASS || kd[pointIndex(i + 1, j)] === GOLDGRASS || kd[pointIndex(i, j + 1)] === GOLDGRASS || kd[pointIndex(i + 1, j + 1)] === GOLDGRASS;
  };

  // Step 87: tundra cells (any corner Frostmoor): thinner woods, tundra species.
  const tundraCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === FROSTMOOR || kd[pointIndex(i + 1, j)] === FROSTMOOR || kd[pointIndex(i, j + 1)] === FROSTMOOR || kd[pointIndex(i + 1, j + 1)] === FROSTMOOR;
  };

  // Step 90: swamp cells (any corner Mirefen): swamp species, standing in the fen's pools too.
  const mireCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === MIREFEN || kd[pointIndex(i + 1, j)] === MIREFEN || kd[pointIndex(i, j + 1)] === MIREFEN || kd[pointIndex(i + 1, j + 1)] === MIREFEN;
  };

  // Step 92: Ashlands cells (any corner Ashlands): burnt snags and a few living trees.
  const ashCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === ASHLANDS || kd[pointIndex(i + 1, j)] === ASHLANDS || kd[pointIndex(i, j + 1)] === ASHLANDS || kd[pointIndex(i + 1, j + 1)] === ASHLANDS;
  };
  // Step 94: Emberleaf cells (any corner): as many trees as the woods, in groves of red, gold and copper.
  const emberCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === EMBERLEAF || kd[pointIndex(i + 1, j)] === EMBERLEAF || kd[pointIndex(i, j + 1)] === EMBERLEAF || kd[pointIndex(i + 1, j + 1)] === EMBERLEAF;
  };
  // Step 96: Stonecrown cells (any corner): lone trees and small stands.
  const stoneCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === STONECROWN || kd[pointIndex(i + 1, j)] === STONECROWN || kd[pointIndex(i, j + 1)] === STONECROWN || kd[pointIndex(i + 1, j + 1)] === STONECROWN;
  };
  // Step 98: Saltshore cells (every corner: the strip's edge keeps the trees of the land behind).
  const shoreCell = (f: number, i: number, j: number): boolean => {
    const kd = kinds[f];
    if (!kd || kd.length === 0) return false;
    return kd[pointIndex(i, j)] === SALTSHORE && kd[pointIndex(i + 1, j)] === SALTSHORE && kd[pointIndex(i, j + 1)] === SALTSHORE && kd[pointIndex(i + 1, j + 1)] === SALTSHORE;
  };
  const vents = new Set((terrain.ash?.vents ?? []).map((v) => v.face * 1_000_000 + pointIndex(v.i, v.j)));

  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    const near = lakeNear[f];
    const lakeLv = terrain.lakes.level[f];
    for (let j = 0; j < GRID_N; j++) {
      for (let i = 0; i < GRID_N; i++) {
        const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)];
        const h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
        // Quick rejects on the cell's corners first (most of the planet is sea or out of range).
        const lo = Math.min(h00, h10, h01, h11);
        const hi = Math.max(h00, h10, h01, h11);
        const jungle = jungleCell(f, i, j) && !desertCell(f, i, j);
        const mire = !jungle && !desertCell(f, i, j) && mireCell(f, i, j);
        const sandy = shoreCell(f, i, j);
        const minCm = sandy ? SHORE_RULES.treeMinCm : jungle ? JUNGLE_RULES.mangroveMinCm : mire ? MIRE_RULES.treeMinCm : TREE_RULES.minHeightCm;
        if (hi < minCm || lo > TREE_RULES.maxHeightCm) continue;
        // Step 98: nor where a village's boats go out.
        if (beachClear(terrain.shore, f, i, j)) continue;
        // Step 65: nothing grows in a hill lake or on its wet shore.
        if (lakeLv[pointIndex(i, j)] || lakeLv[pointIndex(i + 1, j)] || lakeLv[pointIndex(i, j + 1)] || lakeLv[pointIndex(i + 1, j + 1)]) continue;
        // Natural landmarks: nor on the Steaming Springs' crust.
        if (onHotSprings(terrain.hotSprings, f, pointIndex(i, j))) continue;
        // Nor in the Drowned Hollow or on its bare lip.
        if (onHollow(terrain.hollow, f, pointIndex(i, j))) continue;

        const hA = hash3(i, j, f, seed ^ SALT);
        const hB = hash3(j, f, i, (seed ^ SALT) + 1);
        const u = hA >>> 24;
        const v = (hA >>> 16) & 255;
        const uu = 2 * u + 1; // sub-cell weight in 0..512 halves -> use (u + 0.5) / 256
        const vv = 2 * v + 1;
        const hCm = Math.floor(((h00 * (512 - uu) + h10 * uu) * (512 - vv) + (h01 * (512 - uu) + h11 * uu) * vv) / (512 * 512));
        if (hCm < minCm || hCm > TREE_RULES.maxHeightCm) continue;
        // Below the usual tree line only mangroves grow (on swamp and coast ground).
        const mangroveOnly = hCm < TREE_RULES.minHeightCm;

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
        let p = Math.max(pForest, pOpen);
        const desert = desertCell(f, i, j);
        // Step 87: nothing grows on a salt pan.
        if (desert && terrain.desert?.saltPans.some((o) => o.face === f && (o.ci - i) ** 2 + (o.cj - j) ** 2 <= (o.rCells + 1) ** 2)) continue;
        // Step 87: nor on the jungle landmarks' ground.
        if (jungle && jungleMarkClear(terrain.jungle, f, i, j)) continue;
        // Step 88: nor on Table Rock's ramp, the glacier, the Frozen Falls or at a tusk.
        if (savannaMarkClear(terrain.savanna, f, i, j) || tundraMarkClear(terrain.tundra, f, i, j) || mireMarkClear(terrain.mire, f, i, j) || ashMarkClear(terrain.ash, f, i, j) || emberMarkClear(terrain.ember, f, i, j) || stoneMarkClear(terrain.highland, f, i, j) || shoreMarkClear(terrain.shoreMarks, f, i, j)) continue;
        if (desert) p = Math.floor((p * DESERT_TREES) / 256);
        else if (jungle) p = Math.min(56000, Math.floor((Math.max(p, mangroveOnly ? 15000 : 0) * JUNGLE_RULES.densityPct) / 100));
        const savanna = !desert && !jungle && savannaCell(f, i, j);
        if (savanna) p = Math.floor((pForest * SAVANNA_RULES.treePct) / 100) + pOpen;
        const tundra = !desert && !jungle && !savanna && tundraCell(f, i, j);
        if (tundra) p = Math.floor((p * TUNDRA_RULES.treePct) / 100);
        // Step 90: the fen: trees scattered through the pools and over the mud, besides the woods on higher ground.
        if (mire && !tundra && !savanna) p = Math.floor((Math.max(p, mangroveOnly ? 3500 : 5000) * MIRE_RULES.treePct) / 100);
        // Step 92: the Ashlands: very little wood, and nothing on a hot vent.
        const ash = !desert && !jungle && !savanna && !tundra && !mire && ashCell(f, i, j);
        if (ash) {
          if (vents.has(f * 1_000_000 + pointIndex(i, j)) || vents.has(f * 1_000_000 + pointIndex(i + 1, j + 1))) continue;
          p = Math.floor((p * ASH_RULES.treePct) / 100);
        }
        // Step 96: Stonecrown: thinner woods, and trees standing alone out on the open tops.
        const stone = !desert && !jungle && !savanna && !tundra && !mire && !ash && stoneCell(f, i, j);
        if (stone) p = Math.floor((p * STONE_RULES.treePct) / 100) + 260;
        // Step 98: Saltshore: groves and lone trees on the dunes and behind them.
        if (sandy) p = Math.floor((Math.max(pForest, pOpen, 2600) * SHORE_RULES.treePct) / 100);
        // Step 99: palms stand close on the Long Bar's islet.
        const islet = sandy && isletGrove(terrain.shoreMarks, f, i, j);
        if (islet) p = 30000;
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
        let species = (hash3(f, i, j, seed + 77) & 0xffff) < pine ? PINE : BIRCH;
        // Step 81: in the desert, fan palms by water (lake shores, oases, low coasts); elsewhere ironthorn, with a
        // third of them long dead (bleached snags).
        if (sandy) {
          // Step 98: Saltpalms nearest the water, Drumleaves among the dunes, Sighwoods behind them.
          const roll = hash3(f, i, j, seed + 9801) & 1023;
          const back = (terrain.shore?.coastCm[f * FACE_POINTS + pointIndex(i, j)] ?? 0) > 2600;
          species = islet ? SALTPALM : lake || hCm < 260 ? (roll < 700 ? SALTPALM : roll < 900 ? DRUMLEAF : SIGHWOOD) : back ? (roll < 560 ? SIGHWOOD : roll < 800 ? SALTPALM : DRUMLEAF) : roll < 420 ? SALTPALM : roll < 740 ? DRUMLEAF : SIGHWOOD;
        } else if (desert) {
          const wet = lake || hCm < 420;
          const roll = hash3(i, f, j, seed + 911) & 1023;
          species = wet ? (roll < 820 ? PALM : THORN) : roll < 60 ? PALM : roll < 700 ? THORN : SNAG;
        } else if (jungle) {
          // Step 83: mangroves on low coast and swamp ground; reed-cane and paddle-leaf by lakes and rivers; in the
          // forest Crowntrees (most in the cores), tree ferns, paddle-leaf and cane.
          const roll = hash3(j, i, f, seed + 1301) & 1023;
          const core = forest > Math.floor((FX * 6) / 10);
          if (mangroveOnly || hCm < 240) species = mangroveOnly || roll < 700 ? MANGROVE : roll < 870 ? CANE : PADDLE;
          else if (lake) species = roll < 420 ? CANE : roll < 700 ? PADDLE : roll < 900 ? FERN : CROWN;
          else species = roll < (core ? 230 : 110) ? CROWN : roll < 600 ? FERN : roll < 830 ? PADDLE : CANE;
        } else if (savanna) {
          // Step 85: Yellowbarks by water; out on the grass Parasol trees, with now and then a huge Bottle tree.
          const roll = hash3(i, j, f, seed + 1709) & 1023;
          species = lake || hCm < 330 ? (roll < 720 ? YELLOWBARK : PARASOL) : roll < 85 ? BOTTLE : roll < 930 ? PARASOL : YELLOWBARK;
        } else if (tundra) {
          // Step 87: Frostfirs where the pines would be (higher ground, the woods' cores); by water and on the low open
          // moor Crookwillows; Paletrees mixed in at the edges.
          const roll = hash3(f, j, i, seed + 2203) & 1023;
          species = lake ? (roll < 650 ? CROOKWILLOW : roll < 850 ? PALETREE : FROSTFIR) : species === PINE ? (roll < 820 ? FROSTFIR : PALETREE) : roll < 420 ? PALETREE : roll < 760 ? CROOKWILLOW : FROSTFIR;
        } else if (mire) {
          // Step 90: out in the pools mostly drowned trees, with Bogcypresses; on the mud Weepwillows and Bogcypresses,
          // a few drowned; on higher ground willows and cypresses with the woods' birches.
          const roll = hash3(j, f, i, seed + 2909) & 1023;
          if (hCm < 0) species = roll < 560 ? DROWNED : roll < 860 ? BOGCYPRESS : WEEPWILLOW;
          else if (hCm < 160) species = roll < 450 ? WEEPWILLOW : roll < 820 ? BOGCYPRESS : DROWNED;
          else species = roll < 400 ? WEEPWILLOW : roll < 780 ? BOGCYPRESS : BIRCH;
        } else if (ash) {
          // Step 92: mostly burnt snags; living Cinderpines and Ashfigs here and there, more of them by water.
          const roll = hash3(i, j, f, seed + 9203) & 1023;
          species = lake ? (roll < 380 ? CHARRED : roll < 700 ? ASHFIG : CINDERPINE) : roll < 600 ? CHARRED : roll < 850 ? CINDERPINE : ASHFIG;
        } else if (stone) {
          // Step 96: Cragberries by water and in the sheltered low woods; Windpines over most of the land; Knotwoods
          // more and more on the high open tops.
          const roll = hash3(j, i, f, seed + 9601) & 1023;
          const open = forest < Math.floor(FX / 3);
          species = lake ? (roll < 640 ? CRAGBERRY : WINDPINE) : hCm > 2200 || open ? (roll < 430 ? KNOTWOOD : roll < 900 ? WINDPINE : CRAGBERRY) : roll < 560 ? WINDPINE : roll < 840 ? CRAGBERRY : KNOTWOOD;
        } else if (!desert && !jungle && !savanna && !tundra && !mire && emberCell(f, i, j)) {
          // Step 94: groves: each stretch of wood (about 30 m) is mostly one tree, the others mixed through it.
          // Emberwoods also line the water; Copperbeeches take the higher ground.
          const roll = hash3(i, f, j, seed + 9403) & 1023;
          const grove = noiseAt(s, 34, 7.3, 1.1, 5.9) + (hCm > 1600 ? Math.floor(FX / 8) : 0);
          const main = lake || grove < -Math.floor(FX / 14) ? EMBERWOOD : grove < Math.floor(FX / 7) ? GOLDENOAK : COPPERBEECH;
          species = roll < 700 ? main : roll < 820 ? EMBERWOOD : roll < 930 ? GOLDENOAK : COPPERBEECH;
        }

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
  const want = landmarkCount(terrain.planet, Math.floor((G.count * scale) / 4));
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
        if (h < TREE_RULES.minHeightCm || Math.abs(h - prev) > 150 || terrain.lakes.level[f][pointIndex(i + di * s, j + dj * s)]) ok = false;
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
 * Step 64h, natural landmarks: the Old Giant. One enormous ancient pine, about 40 m tall, alone in a clearing far
 * from the villages. It can't be felled (no axe, no land spell, no lava brings it down) and blocks a wide circle
 * round its roots (a boulder-kind obstacle, src/sim/boulders.ts KIND_OLD_GIANT); every dropTicks it drops a log by
 * its roots (up to maxLoose lying there at once) for Kin to collect (a Chop order on it gathers them).
 * Step 95: on a planet with Emberleaf it is the Crimson Elder instead: an enormous ancient Emberwood, 28 m tall and as
 * broad, standing in the Emberleaf woods, with the same rules (a pine as before where no place fits one).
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
  /** Its clearing: no other tree within this (m); no fallen giant within farM (m). */
  clearM: 16,
  farM: 40,
  /** Step 95: the Crimson Elder's clearing is wider (m): its crown reaches about 15 m out. */
  elderClearM: 19,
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

/** Step 95: whether the list's Old Giant is the Crimson Elder. */
export const isElder = (t: TreeList): boolean => t.old >= 0 && t.species[t.old] === EMBERWOOD;

/** Returns the list with the Old Giant chosen among the planted pines and its clearing cut (call after markGiants). */
export function addOldGiant(t: TreeList, terrain: Terrain, seed: number): TreeList {
  if (terrain.planet.landmarks === 0) return t;
  // Step 95: the Crimson Elder first, on a planet with Emberleaf.
  return (terrain.ember && chooseGiant(t, terrain, seed, EMBERWOOD)) || chooseGiant(t, terrain, seed, PINE) || t;
}

/** The planted tree of the species that becomes the giant, its clearing cut; null where no place fits. */
function chooseGiant(t: TreeList, terrain: Terrain, seed: number, sp: number): TreeList | null {
  const O = OLD_GIANT;
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const n = t.count - t.wild;
  const at = (k: number): [number, number, number] => [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
  const dd = (a: readonly number[], b: readonly number[]): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const marked: number[] = [];
  for (let k = 0; k < n; k++) if (t.giant[k]) marked.push(k);
  const cand: { k: number; score: number }[] = [];
  for (let k = 0; k < n; k++) {
    if (t.species[k] !== sp || t.size[k] < 150 || t.giant[k]) continue;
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
      // (Step 95: its clearing clear of Emberleaf's hollows and rings.)
      if (terrain.ember && [...terrain.ember.hollows, ...terrain.ember.rings].some((m) => m.face === t.face[k] && (m.ci - i) ** 2 + (m.cj - j) ** 2 < 100)) continue;
      let ok = true;
      for (let b = j - 2; b <= j + 3 && ok; b++)
        for (let a = i - 2; a <= i + 3; a++) if (Math.abs(hs[pointIndex(a, b)] - t.groundCm[k]) > O.roughCm || hs[pointIndex(a, b)] <= 0) { ok = false; break; }
      if (!ok) continue;
      pick = k;
      break;
    }
    if (pick >= 0) break;
  }
  if (pick < 0) return null;
  // The clearing: every other tree within clearM goes (the list keeps its order otherwise).
  const clear = units(sp === EMBERWOOD ? O.elderClearM : O.clearM);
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
  const per = new Array<number>(SPECIES_COUNT).fill(0);
  for (let q = 0; q < keep.length - t.wild; q++) per[species[q]]++;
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
    perSpecies: per,
    wild: t.wild,
    giant: take(t.giant, 1, (l) => new Uint8Array(l)),
    old,
  };
}
