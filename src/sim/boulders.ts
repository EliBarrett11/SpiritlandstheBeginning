import { ASHLANDS, FROSTMOOR, GOLDGRASS, landmarkCount, MIREFEN, STONECROWN, SUNSCAR } from './planetSettings';
import { emberMarkClear } from './ember';
import { beachClear } from './shore';
import { LEVIATHAN, shoreMarkClear } from './shoreMarks';
import { ASH_MARKS, ashMarkClear, ashMarkCounts } from './ash';
import { STONE_MARKS, stoneMarkClear } from './highlands';
import { MIRE_MARKS, mireMarkClear } from './mire';
import { onHollow } from './hollow';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { FX, forestMaskFx, noiseAt, smoothFx, VILLAGE_CLEAR_M } from './forest';
import { LAND, OCEAN } from './water';
import type { Terrain } from './terrain';
import { OLD_GIANT, type TreeList } from './trees';
import { JUNGLE_MARKS } from './jungle';
import { savannaMarkClear } from './savanna';
import { duneAt } from './desert';
import { tundraMarkClear } from './tundra';

/**
 * Big boulders: they will block walking, so where each one lies is part of the game rules. Made here,
 * deterministically from the world seed, integers only, after the trees (no boulder overlaps a trunk).
 * Small stones and pebbles are decoration only and live in the renderer.
 *
 * Where (step 5b): lone boulders and small groups in meadows, more on high ground and along cliff tops, piles at
 * cliff feet, a few half-buried in forests; none in villages, in water or on the cliffs themselves.
 * Sizes: knee-high stones (0.5 m) to boulders 3.5 m across, most of them small.
 */
export const BOULDER_VARIANTS = 14;

export const BOULDER_RULES = {
  /** No boulder below this (beaches, the waterline) or in a lake. cm above sea level. */
  minHeightCm: 60,
  /** Village centres stay clear (the trees' clear zone). */
  villageClearM: VILLAGE_CLEAR_M,
  /** Not on ground steeper than this (tan^2 of ~40 degrees = 0.7): those are the cliffs. */
  maxSlopeTan2Num: 7,
  maxSlopeTan2Den: 10,
  /** A cell is part of a cliff when steeper than ~45 degrees (tan^2 = 1). */
  cliffTan2Num: 1,
  cliffTan2Den: 1,
  /** Diameter range, cm. */
  minDiamCm: 50,
  maxDiamCm: 350,
  /** Clearance from a tree trunk beyond the boulder's own radius, m. */
  treeGapM: 0.6,
} as const;

export interface BoulderList {
  readonly count: number;
  readonly face: Uint8Array;
  readonly i: Uint16Array;
  readonly j: Uint16Array;
  /** Sub-cell offset, 0..255 along i and j. */
  readonly u: Uint8Array;
  readonly v: Uint8Array;
  readonly variant: Uint8Array;
  /** Diameter, cm. */
  readonly diamCm: Uint16Array;
  /** Turn about the local up, 0..255 = 0..360 degrees. */
  readonly yaw: Uint8Array;
  /** How deep the base is sunk (cm): more on slopes and in forests (half-buried). */
  readonly sinkCm: Uint16Array;
  /** Integer sphere position of the centre of the base. */
  readonly pos: Int32Array;
  /** Ground height there, cm. */
  readonly groundCm: Int32Array;
  /** Where it was placed: 0 meadow, 1 high ground, 2 cliff top, 3 cliff foot, 4 forest; step 64: 5 tor, 6 erratic. */
  readonly kind: Uint8Array;
  /** Step 64: how far above the ground its base sits (cm): the upper slabs of a tor rest on the ones below. */
  readonly liftCm: Uint16Array;
}

export const BOULDER_KIND_NAMES = ['meadow', 'high ground', 'cliff top', 'cliff foot', 'forest', 'tor', 'erratic', 'hoodoo', 'arch', 'old giant', 'needle', 'mossy trunk', 'root arch', 'strangler fig', 'termite tower', 'ice', 'ice spike', 'bog oak', 'obsidian spire', 'lava tube', 'rock stack', 'wind-carved boulder', 'perch fang', 'leviathan rib', 'leviathan skull', 'great shell', 'tide pool'] as const;
export const KIND_FOREST = 4;
export const KIND_TOR = 5;
export const KIND_ERRATIC = 6;
export const KIND_HOODOO = 7;
/** Step 64h: a Sky Arch's two feet (the pair lies together in the list, A then B; liftCm on A is the arch's height). */
export const KIND_ARCH = 8;
/** Step 64h: the Old Giant's roots (an obstacle at the tree, src/sim/trees.ts OLD_GIANT; not drawn as a rock). */
export const KIND_OLD_GIANT = 9;
/** Step 64j: a Needle Stack pillar standing in the sea (liftCm = its height above the sea; drawn by needleStacks.ts). */
export const KIND_NEEDLE = 10;
/** Step 87, the jungle's landmarks (src/sim/jungle.ts places them; drawn by render/jungleLandmarks.ts, not as rocks):
 * the pieces that make a mossy fallen trunk a wall, a root arch's two feet and the Strangler Fig's wall of roots. */
export const KIND_LOG = 11;
export const KIND_ROOT = 12;
export const KIND_FIG = 13;
/** Step 88, the savanna's and tundra's small landmarks (drawn by render/plainsLandmarks.ts, not as rocks): a clay
 * termite tower (liftCm = its height), a lump of old blue ice, an ice spike (liftCm = its height). */
export const KIND_TERMITE = 14;
export const KIND_ICE = 15;
export const KIND_SPIKE = 16;
/** Step 91: a bog-oak stump (Mirefen): an ancient black oak trunk, snapped off and half sunk in the peat. */
export const KIND_BOGOAK = 17;
/** Step 93: an obsidian spire (Ashlands): a tall shard of black volcanic glass (lift = its height, cm). */
export const KIND_OBSIDIAN = 18;
/** Step 93: a lava tube (Ashlands): a long, low, broken tunnel of rock (diameter = its width, lift = its length, cm). */
export const KIND_TUBE = 19;
/** Step 97, Stonecrown's (drawn by render/stoneLandmarks.ts): a balanced stack of rocks, a boulder carved by the wind
 * (lift = its height, cm), and the fang of rock on top of Eagle's Perch. */
export const KIND_STACK = 20;
export const KIND_CARVED = 21;
export const KIND_PERCH = 22;
/** Step 99, Saltshore's (drawn by render/shoreLandmarks.ts): the foot of one of the Leviathan's ribs (lift = how high it
 * arches, cm; pairs in order from the tail, left then right), its skull, and the walls of a Great Shell. */
export const KIND_RIB = 23;
export const KIND_SKULL = 24;
export const KIND_SHELL = 25;
/** Step 99: the low rock a cluster of tide pools lies in. */
export const KIND_POOL = 26;
/** A Great Shell's walls: 1/256 cells in from the mouth's point and across it (the coil lies to one side), and size (cm). */
export const SHELL_WALLS = [[40, -350, 400], [330, -60, 230], [90, 225, 110]] as const;

/**
 * Step 64, natural landmarks (Elliott approved the plan 2026-12-19): rock tors and erratics, made from boulders.
 *  - A tor: a stack of big, flat, weathered slabs on high ground: a plinth of 2-3 side by side and a column of
 *    2-3 smaller ones on top (step 64c), about 4-6 m tall, a lookout and a wall.
 *  - An erratic: one lone, mossy, house-sized boulder in open meadow, left by old ice.
 * Both block walking like any boulder. Far from villages, spaced apart, never on a trunk.
 */
export const LANDMARK_ROCKS = {
  /** How many of each on the 1v1 planet (more on bigger planets, by area). */
  tors: 6,
  erratics: 7,
  /** Tors: on ground at least this high (cm); erratics between these heights. */
  torMinCm: 1500,
  erraticCm: [250, 1800] as readonly [number, number],
  /** Not nearer a village than this (m); at least this far from another tor or erratic (m). */
  villageM: 75,
  spacingM: 55,
  /** Clear of trunks within this (m) of the middle. */
  treeClearM: 7,
  /** Sizes (cm across). */
  torBaseCm: [420, 620] as readonly [number, number],
  torUpperCm: [320, 460] as readonly [number, number],
  erraticCm2: [560, 860] as readonly [number, number],
  /** Step 64d, hoodoos: groups of thin rock spires with a flat capstone, on dry mid-height ground. */
  hoodooGroups: 3,
  hoodooCm: [500, 1500] as readonly [number, number],
  /** Spire thickness (cm across; drawn 2.2-3.2 times as tall) and spires per group. */
  hoodooDiamCm: [150, 230] as readonly [number, number],
  hoodooPer: [4, 6] as readonly [number, number],
  /** Step 64h, the Sky Arch (a large landmark): one per 1v1 planet, a stone arch over open ground, its feet this far
   * apart (grid cells either side of the middle), this tall (cm), each foot this thick (cm); far from villages (m). */
  arches: 1,
  archHalfCells: 5,
  archHeightCm: [2500, 3500] as readonly [number, number],
  archFootCm: 900,
  archVillageM: 100,
  /** Step 64j, the Needle Stacks (a large landmark): one row per 1v1 planet of needlePer tall rock pillars standing in
   * the sea off a coast, needleStepCells apart along a grid line, in water this deep (cm), no land within
   * needleLandCells of any pillar but land within needleCoastCells of the row's middle; each this thick (cm) and
   * this tall above the sea (cm). Canoes can't pass them (src/sim/vessels.ts). */
  needleRows: 1,
  needlePer: [5, 7] as readonly [number, number],
  needleStepCells: 3,
  needleDepthCm: [-2400, -200] as readonly [number, number],
  needleLandCells: 2,
  needleCoastCells: 9,
  needleDiamCm: [380, 860] as readonly [number, number],
  needleTallCm: [700, 3400] as readonly [number, number],
} as const;

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (metres: number): number => Math.round(metres * UNITS_PER_M);
const SALT = 0xb01d3;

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

/** Places the planet's boulders from the seed (after the trees). */
/** Step 87: whether any of the planet's ground is Sunscar (its own landmarks then stay on it). */
export function hasSunscar(terrain: Terrain): boolean {
  return terrain.map.kind.some((f) => f.some((k) => k === SUNSCAR));
}

export function placeBoulders(terrain: Terrain, trees: TreeList, seed: number): BoulderList {
  const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
  const water = terrain.waterMap();
  const clear = units(BOULDER_RULES.villageClearM);
  const N = GRID_N;
  const toU = (cm: number): number => Math.floor((cm * SPHERE_UNITS) / (PLANET_RADIUS_M * 100));

  // Spatial buckets (4 m) of trunks and of placed boulders, for the overlap checks.
  const BUCKET = units(4);
  const key = (x: number, y: number, z: number): number =>
    ((Math.floor(x / BUCKET) + 1024) * 2048 + Math.floor(y / BUCKET) + 1024) * 2048 + Math.floor(z / BUCKET) + 1024;
  const treeB = new Map<number, number[]>();
  for (let t = 0; t < trees.count; t++) {
    const k = key(trees.pos[t * 3], trees.pos[t * 3 + 1], trees.pos[t * 3 + 2]);
    const l = treeB.get(k);
    if (l) l.push(t);
    else treeB.set(k, [t]);
  }
  const rockB = new Map<number, number[]>();

  // Per face: slope of every cell as (rise per cell)^2 * den vs cell^2 * num, and whether it is a cliff cell.
  const cliff: Uint8Array[] = [];
  const cellU = new Int32Array(6);
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    const c = new Uint8Array(N * N);
    const p0 = spherifyInt(cubePos(f, N >> 1, N >> 1));
    const p1 = spherifyInt(cubePos(f, (N >> 1) + 1, N >> 1));
    const cu = isqrt((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2 + (p1[2] - p0[2]) ** 2);
    cellU[f] = cu;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)], h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
        const gx = toU(Math.floor((h10 - h00 + h11 - h01) / 2));
        const gy = toU(Math.floor((h01 - h00 + h11 - h10) / 2));
        if ((gx * gx + gy * gy) * BOULDER_RULES.cliffTan2Den > cu * cu * BOULDER_RULES.cliffTan2Num) c[j * N + i] = 1;
      }
    cliff.push(c);
  }
  const cellH = (f: number, i: number, j: number): number => {
    const hs = terrain.heights[f];
    return (hs[pointIndex(i, j)] + hs[pointIndex(i + 1, j)] + hs[pointIndex(i, j + 1)] + hs[pointIndex(i + 1, j + 1)]) >> 2;
  };

  const out = {
    face: [] as number[], i: [] as number[], j: [] as number[], u: [] as number[], v: [] as number[], variant: [] as number[],
    diam: [] as number[], yaw: [] as number[], sink: [] as number[], pos: [] as number[], g: [] as number[], kind: [] as number[], lift: [] as number[],
  };

  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    const kindMap = water.kind[f];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)], h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
        if (Math.min(h00, h10, h01, h11) < BOULDER_RULES.minHeightCm) continue;
        if (kindMap[pointIndex(i, j)] !== LAND || kindMap[pointIndex(i + 1, j)] !== LAND || kindMap[pointIndex(i, j + 1)] !== LAND || kindMap[pointIndex(i + 1, j + 1)] !== LAND) continue;
        // Step 89: none on the Singing Dune (sand all over).
        if (duneAt(terrain.desert, f, i, j)) continue;
        // Step 95: nor in Emberleaf's leaf-filled hollows and mushroom rings.
        if (emberMarkClear(terrain.ember, f, i, j)) continue;
        // Step 98: nor in the way of a village beach's Docks.
        if (beachClear(terrain.shore, f, i, j)) continue;
        // Step 99: nor on Saltshore's landmarks.
        if (shoreMarkClear(terrain.shoreMarks, f, i, j)) continue;
        // Step 97: nor on Eagle's Perch.
        if (stoneMarkClear(terrain.highland, f, i, j)) continue;
        const cu = cellU[f];
        const gx = toU(Math.floor((h10 - h00 + h11 - h01) / 2));
        const gy = toU(Math.floor((h01 - h00 + h11 - h10) / 2));
        const slope2 = gx * gx + gy * gy;
        if (slope2 * BOULDER_RULES.maxSlopeTan2Den > cu * cu * BOULDER_RULES.maxSlopeTan2Num) continue;

        // Cliff nearby (within 2 cells, same face): this cell is a cliff top if the cliff falls away from it, a
        // cliff foot if the cliff rises above it.
        const hc = cellH(f, i, j);
        let cliffN = 0, cliffAbove = 0;
        for (let b = Math.max(0, j - 2); b <= Math.min(N - 1, j + 2); b++)
          for (let a = Math.max(0, i - 2); a <= Math.min(N - 1, i + 2); a++) {
            if (!cliff[f][b * N + a]) continue;
            cliffN++;
            if (cellH(f, a, b) > hc + 150) cliffAbove++;
          }
        const p00 = spherifyInt(cubePos(f, i, j));
        const centre = spherifyInt(cubePos(f, i, j)); // corner: good enough for the masks below
        const forest = forestMaskFx(centre, villages);
        // Clusters: a 30 m noise decides where groups gather; meadows get lone stones and small groups.
        const group = smoothFx(Math.round(0.12 * FX), Math.round(0.32 * FX), noiseAt(centre, 30, 7.3, 1.1, 4.9));
        const high = smoothFx(1500, 3200, hc); // cm: more on high ground
        let kind = 0;
        // Expected boulders per cell (fixed point, FX = 1 per cell).
        let rate = 200 + Math.floor((group * 5200) / FX); // meadow: ~0.003 lone, up to ~0.08 per cell in a group
        if (high > 0) {
          rate += Math.floor((high * 9000) / FX);
          if (high > FX / 2) kind = 1;
        }
        if (cliffN > 0) {
          if (cliffAbove * 2 >= cliffN) {
            rate += 9000; // piles at cliff feet
            kind = 3;
          } else {
            rate += 2400; // along cliff tops
            kind = 2;
          }
        }
        if (forest > FX / 2 && kind === 0) {
          rate = Math.floor((rate * 6) / 10) + 700; // a few half-buried in forests
          kind = 4;
        }
        // Up to 3 tries per cell (piles), each with probability rate (capped below 1).
        const tries = kind === 3 ? 3 : 1;
        const pEach = Math.min(60000, Math.floor(rate / tries));
        for (let k = 0; k < tries; k++) {
          const hA = hash3(i, j, f * 8 + k, seed ^ SALT);
          const hB = hash3(j, f * 8 + k, i, (seed ^ SALT) + 1);
          if ((hA & 0xffff) >= pEach) continue;
          const u = hB >>> 24;
          const v = (hB >>> 16) & 255;
          const uu = 2 * u + 1;
          const vv = 2 * v + 1;
          const hCm = Math.floor(((h00 * (512 - uu) + h10 * uu) * (512 - vv) + (h01 * (512 - uu) + h11 * uu) * vv) / (512 * 512));
          if (hCm < BOULDER_RULES.minHeightCm) continue;
          const s = bilerp3(p00, spherifyInt(cubePos(f, i + 1, j)), spherifyInt(cubePos(f, i, j + 1)), spherifyInt(cubePos(f, i + 1, j + 1)), Math.floor(uu / 2), Math.floor(vv / 2));
          let inVillage = false;
          for (const vc of villages) {
            const dx = s[0] - vc[0], dy = s[1] - vc[1], dz = s[2] - vc[2];
            if (dx * dx + dy * dy + dz * dz < clear * clear) inVillage = true;
          }
          if (inVillage) continue;
          // Size: mostly small (a cubed uniform), larger in piles and on high ground.
          const r1 = (hA >>> 16) & 255;
          let t = Math.floor((r1 * r1 * r1) / (255 * 255)); // 0..255, skewed small
          if (kind === 3 || kind === 1) t = Math.min(255, t + 40);
          const diam = BOULDER_RULES.minDiamCm + Math.floor((t * (BOULDER_RULES.maxDiamCm - BOULDER_RULES.minDiamCm)) / 255);
          const radU = units(diam / 200);
          // No trunk within the radius plus a gap; no other boulder overlapping (piles may touch).
          const treeGap = radU + units(BOULDER_RULES.treeGapM);
          const bx = Math.floor(s[0] / BUCKET), by = Math.floor(s[1] / BUCKET), bz = Math.floor(s[2] / BUCKET);
          let blocked = false;
          for (let dx = -1; dx <= 1 && !blocked; dx++)
            for (let dy = -1; dy <= 1 && !blocked; dy++)
              for (let dz = -1; dz <= 1 && !blocked; dz++) {
                const kk = key((bx + dx) * BUCKET, (by + dy) * BUCKET, (bz + dz) * BUCKET);
                for (const tIdx of treeB.get(kk) ?? []) {
                  const ex = trees.pos[tIdx * 3] - s[0], ey = trees.pos[tIdx * 3 + 1] - s[1], ez = trees.pos[tIdx * 3 + 2] - s[2];
                  if (ex * ex + ey * ey + ez * ez < treeGap * treeGap) {
                    blocked = true;
                    break;
                  }
                }
                for (const r of rockB.get(kk) ?? []) {
                  const ex = out.pos[r * 3] - s[0], ey = out.pos[r * 3 + 1] - s[1], ez = out.pos[r * 3 + 2] - s[2];
                  const gap = Math.floor(((radU + units(out.diam[r] / 200)) * 8) / 10);
                  if (ex * ex + ey * ey + ez * ez < gap * gap) {
                    blocked = true;
                    break;
                  }
                }
              }
          if (blocked) continue;
          // Sunk into the ground: 15% of the diameter, plus more on slopes (so no edge floats) and in forests.
          const slopeSink = Math.floor((Math.min(slope2, cu * cu) * diam * 35) / Math.max(1, cu * cu * 100));
          const sink = Math.floor((diam * 15) / 100) + slopeSink + (kind === 4 ? Math.floor((diam * 25) / 100) : 0);
          const idx = out.face.length;
          out.face.push(f); out.i.push(i); out.j.push(j); out.u.push(u); out.v.push(v);
          out.variant.push(Math.floor((((hB >>> 4) & 0xfff) * BOULDER_VARIANTS) / 4096));
          out.diam.push(diam);
          out.yaw.push((hA >>> 8) & 255);
          out.sink.push(sink);
          out.pos.push(s[0], s[1], s[2]);
          out.g.push(hCm);
          out.kind.push(kind);
          out.lift.push(0);
          const kk = key(s[0], s[1], s[2]);
          const l = rockB.get(kk);
          if (l) l.push(idx);
          else rockB.set(kk, [idx]);
        }
      }
    }
  }
  addLandmarkRocks(terrain, trees, seed, villages, water.kind, cliff, cellU, out, treeB, key, BUCKET);
  return {
    count: out.face.length,
    face: Uint8Array.from(out.face),
    i: Uint16Array.from(out.i),
    j: Uint16Array.from(out.j),
    u: Uint8Array.from(out.u),
    v: Uint8Array.from(out.v),
    variant: Uint8Array.from(out.variant),
    diamCm: Uint16Array.from(out.diam),
    yaw: Uint8Array.from(out.yaw),
    sinkCm: Uint16Array.from(out.sink),
    pos: Int32Array.from(out.pos),
    groundCm: Int32Array.from(out.g),
    kind: Uint8Array.from(out.kind),
    liftCm: Uint16Array.from(out.lift),
  };
}

type RockOut = {
  face: number[]; i: number[]; j: number[]; u: number[]; v: number[]; variant: number[];
  diam: number[]; yaw: number[]; sink: number[]; pos: number[]; g: number[]; kind: number[]; lift: number[];
};

/** Step 64: tors and erratics, added after the ordinary boulders (so those stay exactly as they were). */
function addLandmarkRocks(
  terrain: Terrain, trees: TreeList, seed: number, villages: Vec3i[], water: Uint8Array[], cliff: Uint8Array[], cellU: Int32Array,
  out: RockOut, treeB: Map<number, number[]>, key: (x: number, y: number, z: number) => number, BUCKET: number,
): void {
  const L = LANDMARK_ROCKS;
  const N = GRID_N;
  const SALT2 = 0x70e5;
  // Bigger planets get more, by area (radius squared, 200 m = 1).
  const scale = Math.max(1, Math.floor((PLANET_RADIUS_M * PLANET_RADIUS_M * 4) / (200 * 200)));
  // (Terrain types update: the Landmarks setting scales every landmark count.)
  const want = [landmarkCount(terrain.planet, Math.floor((L.tors * scale) / 4)), landmarkCount(terrain.planet, Math.floor((L.erratics * scale) / 4))];
  const vClear = units(L.villageM);
  const spacing = units(L.spacingM);
  const tClear = units(L.treeClearM);
  // Candidates: cell corners on gentle dry land, no cliff cell within 2 cells, with a seeded score.
  const cand: { f: number; i: number; j: number; s: Vec3i; h: number; score: number }[] = [];
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    for (let j = 2; j < N - 2; j++)
      for (let i = 2; i < N - 2; i++) {
        const h = hs[pointIndex(i, j)];
        if (h < L.erraticCm[0] || water[f][pointIndex(i, j)] !== LAND) continue;
        if (terrain.ember && [-3, 0, 3].some((a) => [-3, 0, 3].some((b) => emberMarkClear(terrain.ember, f, i + a, j + b)))) continue;
        if (beachClear(terrain.shore, f, i, j)) continue;
        if (terrain.shoreMarks && [-3, 0, 3].some((a) => [-3, 0, 3].some((b) => shoreMarkClear(terrain.shoreMarks, f, i + a, j + b)))) continue;
        if (stoneMarkClear(terrain.highland, f, i, j)) continue;
        let steep = false;
        for (let b = j - 2; b <= j + 1 && !steep; b++) for (let a = i - 2; a <= i + 1; a++) if (cliff[f][b * N + a]) { steep = true; break; }
        if (steep) continue;
        // Gentle: no corner of the 2-cell square more than 1.2 m off (about 11 degrees).
        let lo = h, hi = h;
        for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
        if (hi - lo > 120) continue;
        const s = spherifyInt(cubePos(f, i, j));
        let near = false;
        for (const vc of villages) { const dx = s[0] - vc[0], dy = s[1] - vc[1], dz = s[2] - vc[2]; if (dx * dx + dy * dy + dz * dz < vClear * vClear) near = true; }
        if (near) continue;
        cand.push({ f, i, j, s, h, score: hash3(i, j, f, seed ^ SALT2) });
      }
  }
  cand.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
  const placed: Vec3i[] = [];
  const counts = [0, 0];
  const trunkNear = (s: Vec3i, r: number): boolean => {
    const R = Math.ceil(r / BUCKET);
    const bx = Math.floor(s[0] / BUCKET), by = Math.floor(s[1] / BUCKET), bz = Math.floor(s[2] / BUCKET);
    for (let dx = -R; dx <= R; dx++)
      for (let dy = -R; dy <= R; dy++)
        for (let dz = -R; dz <= R; dz++)
          for (const t of treeB.get(key((bx + dx) * BUCKET, (by + dy) * BUCKET, (bz + dz) * BUCKET)) ?? []) {
            const ex = trees.pos[t * 3] - s[0], ey = trees.pos[t * 3 + 1] - s[1], ez = trees.pos[t * 3 + 2] - s[2];
            if (ex * ex + ey * ey + ez * ez < r * r) return true;
          }
    return false;
  };
  // A boulder at sphere position s (rough: snapped to the candidate's cell, offset by (oi, oj) cells in 1/256ths).
  const push = (c: (typeof cand)[number], ou: number, ov: number, diam: number, kind: number, lift: number, salt: number, yaw = -1): void => {
    const hs = terrain.heights[c.f];
    // ou, ov: offset from the corner in 1/256 cells, -512..512 (two cells either way).
    const ci = c.i + Math.floor(ou / 256), cj = c.j + Math.floor(ov / 256);
    const u = ((ou % 256) + 256) % 256, v = ((ov % 256) + 256) % 256;
    const P = (a: number, b: number): Vec3i => spherifyInt(cubePos(c.f, a, b));
    const s = bilerp3(P(ci, cj), P(ci + 1, cj), P(ci, cj + 1), P(ci + 1, cj + 1), u, v);
    const h00 = hs[pointIndex(ci, cj)], h10 = hs[pointIndex(ci + 1, cj)], h01 = hs[pointIndex(ci, cj + 1)], h11 = hs[pointIndex(ci + 1, cj + 1)];
    const hCm = Math.floor(((h00 * (256 - u) + h10 * u) * (256 - v) + (h01 * (256 - u) + h11 * u) * v) / 65536);
    const hh = hash3(ci, cj, salt, seed ^ SALT2);
    out.face.push(c.f); out.i.push(ci); out.j.push(cj); out.u.push(u); out.v.push(v);
    // Tor slabs use only the angular shapes (odd variants: faceted or split), so the stack reads as blocky layers.
    const vr = Math.floor((((hh >>> 4) & 0xfff) * BOULDER_VARIANTS) / 4096);
    out.variant.push(kind === KIND_TOR || kind === KIND_HOODOO ? (vr | 1) % BOULDER_VARIANTS : vr);
    out.diam.push(diam);
    out.yaw.push(yaw >= 0 ? yaw & 255 : (hh >>> 20) & 255);
    out.sink.push(lift ? 0 : Math.floor((diam * (kind === KIND_ERRATIC ? 22 : 10)) / 100));
    out.pos.push(s[0], s[1], s[2]);
    out.g.push(hCm);
    out.kind.push(kind);
    out.lift.push(lift);
  };
  const size = (r: readonly [number, number], hh: number): number => r[0] + Math.floor(((hh & 1023) * (r[1] - r[0])) / 1023);
  for (const c of cand) {
    const t = c.h >= L.torMinCm && counts[0] < want[0] ? 0 : c.h <= L.erraticCm[1] && counts[1] < want[1] ? 1 : -1;
    if (t < 0) continue;
    if (placed.some((p) => { const dx = p[0] - c.s[0], dy = p[1] - c.s[1], dz = p[2] - c.s[2]; return dx * dx + dy * dy + dz * dz < spacing * spacing; })) continue;
    if (trunkNear(c.s, tClear)) continue;
    placed.push(c.s);
    counts[t]++;
    const hh = c.score;
    if (t === 1) {
      push(c, 128, 128, size(L.erraticCm2, hh), KIND_ERRATIC, 0, 1);
      continue;
    }
    // A tor (step 64c, after Elliott's review: tidier, nothing floating): a plinth of 2-3 broad slabs side by side
    // along one line, then a column of 2-3 flat slabs stacked on top, each smaller and nudged a little off centre.
    // All slabs share one grain (yaw within a few steps), so the tor reads as weathered layers of one outcrop.
    // liftCm is the layer's rough height; the renderer seats each slab exactly on the ones below.
    const D: [number, number][] = [[256, 0], [181, 181], [0, 256], [-181, 181]];
    const axis = D[(hh >>> 9) & 3];
    const grain = (hh >>> 20) & 255;
    const nBase = 2 + (hh & 1);
    const base = size(L.torBaseCm, hh >>> 3);
    for (let k = 0; k < nBase; k++) {
      // Offsets along the axis: 2 slabs at -0.55/+0.55 cells, 3 at -0.9/0/+0.9 (about 1.7-2.7 m apart).
      const t2 = nBase === 2 ? (k ? 140 : -140) : (k - 1) * 230;
      push(c, 128 + Math.floor((axis[0] * t2) / 256), 128 + Math.floor((axis[1] * t2) / 256), base - k * 30, KIND_TOR, 0, 10 + k, grain + ((k * 5) & 7) - 3);
    }
    const nUp = 2 + ((hh >>> 1) & 1);
    let d = size(L.torUpperCm, hh >>> 13);
    let lift = Math.floor((base * 32) / 100); // the plinth's rough thickness (flattened slabs)
    for (let k = 0; k < nUp; k++) {
      const nudge = (((hash3(k, c.i, c.j, seed ^ SALT2) >>> 3) & 63) - 32); // -32..31 / 256 cells (about +-0.4 m)
      push(c, 128 + nudge, 128 - Math.floor(nudge / 2), d, KIND_TOR, lift, 20 + k, grain + ((k * 3) & 7) - 4);
      lift += Math.floor((d * 30) / 100);
      d = Math.floor((d * 78) / 100);
    }
    void cellU;
  }
  // Step 64d: hoodoo groups, in a pass of their own after the tors and erratics (which stay exactly as before).
  const SALT3 = 0x4d0d;
  // (Step 87: on a planet with Sunscar the hoodoos and the Sky Arch stand only on Sunscar; any other planet keeps them
  // where they always were.)
  const desertOnly = hasSunscar(terrain);
  const onDesert = (c: { f: number; i: number; j: number }): boolean => !desertOnly || terrain.terrainAt(c.f, pointIndex(c.i, c.j)) === SUNSCAR;
  const hcand = cand.filter((c) => c.h >= L.hoodooCm[0] && c.h <= L.hoodooCm[1] && onDesert(c)).map((c) => ({ c, score: hash3(c.i, c.j, c.f, seed ^ SALT3) }));
  hcand.sort((a, b) => a.score - b.score || a.c.f - b.c.f || a.c.j - b.c.j || a.c.i - b.c.i);
  const wantH = landmarkCount(terrain.planet, Math.floor((L.hoodooGroups * scale) / 4));
  let groups = 0;
  for (const { c, score: hh } of hcand) {
    if (groups >= wantH) break;
    if (placed.some((p) => { const dx = p[0] - c.s[0], dy = p[1] - c.s[1], dz = p[2] - c.s[2]; return dx * dx + dy * dy + dz * dz < spacing * spacing; })) continue;
    if (trunkNear(c.s, tClear)) continue;
    placed.push(c.s);
    groups++;
    // Spires on a loose arc round the corner, about 1.5-3.5 m apart: offsets in 1/256 cells (one cell is about 3 m).
    const D: [number, number][] = [[0, 0], [150, 60], [-140, 90], [60, -160], [-90, -150], [200, -60]];
    const n = L.hoodooPer[0] + (hh % (L.hoodooPer[1] - L.hoodooPer[0] + 1));
    for (let k = 0; k < n; k++) {
      const hk = hash3(k, c.i, c.j, seed ^ SALT3);
      const d = size(L.hoodooDiamCm, hk >>> 5);
      const [a, b] = D[k];
      push(c, 128 + a + ((hk >>> 16) & 31) - 16, 128 + b + ((hk >>> 22) & 31) - 16, d, KIND_HOODOO, 0, 40 + k);
      // Its capstone: a flat, wider slab the renderer seats on the spire's top (liftCm: the spire's rough height).
      push(c, 128 + a + ((hk >>> 16) & 31) - 16, 128 + b + ((hk >>> 22) & 31) - 16, Math.floor((d * 135) / 100), KIND_HOODOO, Math.floor((d * 260) / 100), 50 + k);
    }
  }
  // Step 64h: the Sky Arch, in a pass of its own after the others. Its two feet stand on gentle dry land about 30 m
  // apart along a grid line, at about the same height, with dry land all the way between; the span is walked under.
  const SALT4 = 0x5a1c;
  const acand = cand.filter(onDesert).map((c) => ({ c, score: hash3(c.i, c.j, c.f, seed ^ SALT4) }));
  acand.sort((a, b) => a.score - b.score || a.c.f - b.c.f || a.c.j - b.c.j || a.c.i - b.c.i);
  const wantA = terrain.planet.landmarks === 0 ? 0 : Math.floor((L.arches * scale) / 4);
  const H = L.archHalfCells;
  let arches = 0;
  // A second, looser try on a crowded or rugged planet (village 80 m, rougher feet) so every planet gets its arch.
  for (const [villM, roughCm, stepCm] of [[L.archVillageM, 180, 400], [80, 320, 700]] as const) {
    const aClear = units(villM);
    const AX: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const { c, score: hh } of acand) {
      if (arches >= wantA) break;
      if (c.i < H + 3 || c.j < H + 3 || c.i > N - H - 4 || c.j > N - H - 4) continue;
      if (villages.some((v) => { const dx = v[0] - c.s[0], dy = v[1] - c.s[1], dz = v[2] - c.s[2]; return dx * dx + dy * dy + dz * dz < aClear * aClear; })) continue;
      if (placed.some((p) => { const dx = p[0] - c.s[0], dy = p[1] - c.s[1], dz = p[2] - c.s[2]; return dx * dx + dy * dy + dz * dz < spacing * spacing; })) continue;
      const hs = terrain.heights[c.f];
      const ax = AX[hh & 3];
      // Diagonals: 4 cells (about 17 m) each way instead of 5.
      const n = ax[0] && ax[1] ? H - 1 : H;
      let ok = true;
      for (let t = -n; t <= n && ok; t++) {
        const i = c.i + ax[0] * t, j = c.j + ax[1] * t;
        if (water[c.f][pointIndex(i, j)] !== LAND || hs[pointIndex(i, j)] < 150) ok = false;
        // (Step 99: nor a foot on Saltshore's landmarks.)
        if (terrain.shoreMarks && [-2, 0, 1].some((a) => [-2, 0, 1].some((b) => shoreMarkClear(terrain.shoreMarks, c.f, i + a, j + b)))) ok = false;
      }
      if (!ok) continue;
      const foot = (t: number): { i: number; j: number; h: number; gentle: boolean } => {
        const i = c.i + ax[0] * t, j = c.j + ax[1] * t;
        const h = hs[pointIndex(i, j)];
        let lo = h, hi = h;
        for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
        let steep = false;
        for (let b = j - 2; b <= j + 1 && !steep; b++) for (let a = i - 2; a <= i + 1; a++) if (cliff[c.f][b * N + a]) { steep = true; break; }
        return { i, j, h, gentle: hi - lo <= roughCm && !steep };
      };
      const fa = foot(-n), fb = foot(n);
      if (!fa.gentle || !fb.gentle || Math.abs(fa.h - fb.h) > stepCm) continue;
      const sA = spherifyInt(cubePos(c.f, fa.i, fa.j)), sB = spherifyInt(cubePos(c.f, fb.i, fb.j));
      if (trunkNear(sA, units(6)) || trunkNear(sB, units(6))) continue;
      placed.push(c.s);
      arches++;
      const tall = size(L.archHeightCm, hh >>> 4);
      // Offsets from the candidate corner in 1/256 cells: the feet sit on grid points (the middle of cell corners).
      push(c, 256 * ax[0] * -n, 256 * ax[1] * -n, L.archFootCm, KIND_ARCH, tall, 60, (hh >>> 16) & 255);
      push(c, 256 * ax[0] * n, 256 * ax[1] * n, L.archFootCm, KIND_ARCH, tall, 61, (hh >>> 16) & 255);
    }
  }
  // Step 64h: the Old Giant's roots, last of all (every other rock stays as it was).
  const og = trees.old;
  if (og >= 0) push({ f: trees.face[og], i: trees.i[og], j: trees.j[og], s: [0, 0, 0], h: 0, score: 0 }, trees.u[og], trees.v[og], OLD_GIANT.blockDiamCm, KIND_OLD_GIANT, 0, 70);

  // Step 64j: the Needle Stacks, after everything else (every other rock stays as it was).
  const SALT5 = 0x5eed1e;
  const rows = terrain.planet.landmarks === 0 ? 0 : Math.floor((L.needleRows * scale) / 4) || L.needleRows;
  const nc: { f: number; i: number; j: number; s: Vec3i; h: number; score: number }[] = [];
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    for (let j = 4; j < N - 4; j++)
      for (let i = 4; i < N - 4; i++) {
        const h = hs[pointIndex(i, j)];
        if (h < L.needleDepthCm[0] || h > L.needleDepthCm[1] || water[f][pointIndex(i, j)] !== OCEAN) continue;
        nc.push({ f, i, j, s: spherifyInt(cubePos(f, i, j)), h, score: hash3(i, j, f, seed ^ SALT5) });
      }
  }
  nc.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
  const AX: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];
  let made = 0;
  for (const c of nc) {
    if (made >= rows) break;
    if (villages.some((v) => (v[0] - c.s[0]) ** 2 + (v[1] - c.s[1]) ** 2 + (v[2] - c.s[2]) ** 2 < units(60) ** 2)) continue;
    const hs = terrain.heights[c.f], wk = water[c.f];
    // Off a coast: land within needleCoastCells of the middle.
    let coast = false;
    const C = L.needleCoastCells;
    for (let b = Math.max(0, c.j - C); b <= Math.min(N, c.j + C) && !coast; b++)
      for (let a = Math.max(0, c.i - C); a <= Math.min(N, c.i + C); a++) if (hs[pointIndex(a, b)] > 0) { coast = true; break; }
    if (!coast) continue;
    const per = L.needlePer[0] + ((c.score >>> 8) % (L.needlePer[1] - L.needlePer[0] + 1));
    const half = Math.floor(per / 2), st = L.needleStepCells, Ld = L.needleLandCells;
    for (let x = 0; x < 4; x++) {
      const [ai, aj] = AX[(x + (c.score >>> 4)) & 3];
      let ok = true;
      for (let n = -half; n < per - half && ok; n++) {
        const pi = c.i + ai * n * st, pj = c.j + aj * n * st;
        if (pi < Ld || pj < Ld || pi > N - Ld || pj > N - Ld) { ok = false; break; }
        const h = hs[pointIndex(pi, pj)];
        if (h < L.needleDepthCm[0] || h > L.needleDepthCm[1] || wk[pointIndex(pi, pj)] !== OCEAN) { ok = false; break; }
        for (let b = pj - Ld; b <= pj + Ld && ok; b++) for (let a = pi - Ld; a <= pi + Ld; a++) if (hs[pointIndex(a, b)] > -100) { ok = false; break; }
      }
      if (!ok) continue;
      for (let n = -half; n < per - half; n++) {
        const hh = hash3(c.i + n, c.j - n, 77, seed ^ SALT5);
        // Off the line a little, each its own thickness and height (the middle ones tallest).
        // Off the line by up to a cell (an uneven row), each its own thickness and height: mostly tall, a few low
        // stumps where a pillar has fallen, the middle ones tallest.
        const ou = 256 * ai * n * st + (((hh >>> 3) & 511) - 256), ov = 256 * aj * n * st + (((hh >>> 12) & 511) - 256);
        const mid = Math.floor((40 * (half + 1 - Math.abs(n))) / (half + 1));
        const stump = (hh >>> 21) % 5 === 0;
        const share = stump ? (hh >>> 24) % 18 : 45 + mid + ((hh >>> 17) % 45);
        const tall = L.needleTallCm[0] + Math.floor(((L.needleTallCm[1] - L.needleTallCm[0]) * share) / 130);
        push(c, ou, ov, size(L.needleDiamCm, (hh >>> 7) ^ (hh >>> 19)), KIND_NEEDLE, tall, 80 + n);
      }
      made++;
      break;
    }
  }

  // Step 87: the jungle's landmarks' obstacles, after everything else (every other rock stays as it was).
  const jg = terrain.jungle;
  if (jg) {
    const at = (f: number, i: number, j: number): (typeof cand)[number] => ({ f, i, j, s: [0, 0, 0], h: 0, score: 0 });
    // A mossy trunk: a piece every half cell along it (about 1.4 m thick, no gap to squeeze through).
    for (const l of jg.logs)
      for (let t = 0; t <= l.cells * 2; t++) push(at(l.face, l.ci, l.cj), 128 * l.di * t, 128 * l.dj * t, 170, KIND_LOG, 0, 90 + t);
    // A root arch: its two feet, a cell either side of the middle (walked under between them).
    for (const r of jg.roots) {
      push(at(r.face, r.ci, r.cj), -256 * r.di, -256 * r.dj, 200, KIND_ROOT, 0, 120);
      push(at(r.face, r.ci, r.cj), 256 * r.di, 256 * r.dj, 200, KIND_ROOT, 0, 121);
    }
    // The Strangler Fig: its roots in a ring round the hollow, one slot open (the way in).
    const fg = jg.fig;
    if (fg) {
      const J = JUNGLE_MARKS;
      const ringU = Math.floor((J.figWallCm * 256) / 302);
      const DIR8: [number, number][] = [[256, 0], [181, 181], [0, 256], [-181, 181], [-256, 0], [-181, -181], [0, -256], [181, -181]];
      for (let n = 0; n < J.figPieces; n++) {
        if (n === fg.door) continue;
        const [a, b] = DIR8[n];
        push(at(fg.face, fg.ci, fg.cj), Math.trunc((a * ringU) / 256), Math.trunc((b * ringU) / 256), J.figPieceCm, KIND_FIG, 0, 130 + n, n * 32);
      }
    }
  }

  // Step 88: the savanna's termite towers and rock piles, the tundra's ice boulders and ice spikes, after everything else.
  const P = PLAINS_MARKS;
  for (const [kindOf, what] of [[GOLDGRASS, 'savanna'], [FROSTMOOR, 'tundra']] as const) {
    if (!(what === 'savanna' ? terrain.savanna : terrain.tundra)) continue;
    const SALT6 = what === 'savanna' ? 0x7e3a : 0x1ce5;
    const pc: (typeof cand)[number][] = [];
    const vC = units(P.villageM);
    for (let f = 0; f < 6; f++) {
      const hs = terrain.heights[f];
      for (let j = 3; j < N - 3; j++)
        for (let i = 3; i < N - 3; i++) {
          const k = pointIndex(i, j), h = hs[k];
          if (h < 60 || water[f][k] !== LAND || terrain.terrainAt(f, k) !== kindOf) continue;
          let lo = h, hi = h;
          for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
          if (hi - lo > 150) continue;
          const sp = spherifyInt(cubePos(f, i, j));
          if (villages.some((v) => (v[0] - sp[0]) ** 2 + (v[1] - sp[1]) ** 2 + (v[2] - sp[2]) ** 2 < vC * vC)) continue;
          // Clear of the big landmarks (their ground, the tusks, Table Rock).
          if (tundraMarkClear(terrain.tundra, f, i, j) || terrain.tundra?.tusks.some((t) => t.face === f && (t.ci - i) ** 2 + (t.cj - j) ** 2 < 25)) continue;
          const tr = terrain.savanna?.tableRock;
          if (tr && tr.face === f && (tr.ci - i) ** 2 + (tr.cj - j) ** 2 < (tr.rCells + 3) ** 2) continue;
          if (savannaMarkClear(terrain.savanna, f, i, j)) continue;
          pc.push({ f, i, j, s: sp, h, score: hash3(i, j, f, seed ^ SALT6) });
        }
    }
    pc.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
    const mine: Vec3i[] = [];
    const sp2 = units(P.spacingM);
    const room = (c: (typeof cand)[number]): boolean =>
      !mine.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < sp2 * sp2) &&
      !placed.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < sp2 * sp2) && !trunkNear(c.s, units(3));
    const groups = what === 'savanna' ? [[P.termites, 0], [P.rockPiles, 1]] : [[P.iceRocks, 2], [P.spikes, 3]];
    for (const [count, type] of groups) {
      const want = landmarkCount(terrain.planet, count);
      let made = 0;
      for (const c of pc) {
        if (made >= want) break;
        if (!room(c)) continue;
        mine.push(c.s);
        made++;
        const hh = c.score;
        if (type === 0) {
          // A termite tower: a tall clay spire with one or two smaller ones leaning on it.
          push(c, 128, 128, size(P.termiteCm, hh >>> 3), KIND_TERMITE, size(P.termiteTallCm, hh >>> 9), 140, (hh >>> 16) & 255);
          if ((hh >>> 21) & 1) push(c, 128 + 70, 128 - 40, Math.floor(size(P.termiteCm, hh >>> 4) * 0.6), KIND_TERMITE, Math.floor(size(P.termiteTallCm, hh >>> 11) * 0.5), 141, (hh >>> 13) & 255);
        } else if (type === 1) {
          // A rock pile: three to five ordinary boulders heaped together (drawn and walked like any boulder).
          const n = 3 + ((hh >>> 5) % 3);
          for (let k = 0; k < n; k++) {
            const hk = hash3(k, c.i, c.j, seed ^ SALT6);
            push(c, 128 + ((hk >>> 3) & 255) - 128, 128 + ((hk >>> 11) & 255) - 128, size(P.pileCm, hk >>> 17), 0, 0, 150 + k);
          }
        } else if (type === 2) {
          push(c, 128, 128, size(P.iceCm, hh >>> 3), KIND_ICE, 0, 160, (hh >>> 16) & 255);
        } else {
          // A cluster of ice spikes, leaning a little the same way (the wind's).
          const n = 4 + ((hh >>> 5) % 4);
          for (let k = 0; k < n; k++) {
            const hk = hash3(k, c.i, c.j, seed ^ SALT6);
            push(c, 128 + ((hk >>> 3) & 255) - 128, 128 + ((hk >>> 11) & 255) - 128, size(P.spikeCm, hk >>> 17), KIND_SPIKE, size(P.spikeTallCm, hk >>> 21), 170 + k, (hh >>> 16) & 255);
          }
        }
      }
    }
  }

  // Step 91: the swamp's bog-oak stumps, after everything else (on the fen's mud and in its shallows; off the Lily
  // Lagoon and the Drowned Hollow).
  if (terrain.mire) {
    const M = MIRE_MARKS;
    const mc: (typeof cand)[number][] = [];
    const vC = units(PLAINS_MARKS.villageM);
    for (let f = 0; f < 6; f++) {
      const hs = terrain.heights[f];
      for (let j = 3; j < N - 3; j++)
        for (let i = 3; i < N - 3; i++) {
          const k = pointIndex(i, j), h = hs[k];
          if (h < -45 || h > 60 || terrain.terrainAt(f, k) !== MIREFEN) continue;
          if (onHollow(terrain.hollow, f, k) || mireMarkClear(terrain.mire, f, i, j)) continue;
          const sp = spherifyInt(cubePos(f, i, j));
          if (villages.some((v) => (v[0] - sp[0]) ** 2 + (v[1] - sp[1]) ** 2 + (v[2] - sp[2]) ** 2 < vC * vC)) continue;
          mc.push({ f, i, j, s: sp, h, score: hash3(i, j, f, seed ^ 0xb06a) });
        }
    }
    mc.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
    // (The Drowned Hollow's bank first: a few stumps standing round it mark it out.)
    const ho = terrain.hollow;
    if (ho) {
      const near = (c: (typeof mc)[number]): number => (c.f === ho.face ? (c.i - ho.ci) ** 2 + (c.j - ho.cj) ** 2 : 1e9);
      const bank = (ho.rCells + 3) ** 2, out2 = (ho.rCells + 6) ** 2;
      mc.sort((a, b) => Number(!(near(a) > bank && near(a) <= out2)) - Number(!(near(b) > bank && near(b) <= out2)));
    }
    const sp2 = units(M.spacingM);
    const mine: Vec3i[] = [];
    const want = landmarkCount(terrain.planet, M.stumps);
    for (const c of mc) {
      if (mine.length >= want) break;
      if (mine.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < sp2 * sp2)) continue;
      if (placed.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < units(4) ** 2) || trunkNear(c.s, units(3))) continue;
      mine.push(c.s);
      const hh = c.score;
      push(c, 128, 128, size(M.stumpCm, hh >>> 3), KIND_BOGOAK, size(M.stumpTallCm, hh >>> 9), 180, (hh >>> 16) & 255);
    }
  }

  // Step 93: the Ashlands' obsidian spires and lava tubes, last (on dry, fairly level Ashlands land; off the Ember
  // Caldera and the hot vents; the Steaming Springs count as water here).
  if (terrain.ash) {
    const A = ASH_MARKS;
    const ac: (typeof cand)[number][] = [];
    const vC = units(A.villageM2);
    const vents = terrain.ash.vents;
    for (let f = 0; f < 6; f++) {
      const hs = terrain.heights[f];
      for (let j = 3; j < N - 3; j++)
        for (let i = 3; i < N - 3; i++) {
          const k = pointIndex(i, j), h = hs[k];
          if (h < 60 || water[f][k] !== LAND || terrain.terrainAt(f, k) !== ASHLANDS) continue;
          let lo = h, hi = h;
          for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
          if (hi - lo > 150) continue;
          if (ashMarkClear(terrain.ash, f, i, j)) continue;
          if (vents.some((v) => v.face === f && (v.i - i) ** 2 + (v.j - j) ** 2 < 16)) continue;
          const sp = spherifyInt(cubePos(f, i, j));
          if (villages.some((v) => (v[0] - sp[0]) ** 2 + (v[1] - sp[1]) ** 2 + (v[2] - sp[2]) ** 2 < vC * vC)) continue;
          ac.push({ f, i, j, s: sp, h, score: hash3(i, j, f, seed ^ 0x0b51) });
        }
    }
    ac.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
    const sp2 = units(A.spacingM);
    const mine: Vec3i[] = [];
    const want = ashMarkCounts(terrain.planet);
    let spires = 0, tubes = 0;
    for (const c of ac) {
      if (spires >= want.spires && tubes >= want.tubes) break;
      if (mine.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < sp2 * sp2)) continue;
      if (placed.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < units(5) ** 2) || trunkNear(c.s, units(4))) continue;
      const hh = c.score;
      // Alternate, so both kinds spread over the land.
      const tube = tubes < want.tubes && (spires >= want.spires || (spires + tubes) % 3 === 2);
      mine.push(c.s);
      if (tube) {
        // A lava tube: one long, low, broken rock tunnel (width as its size, length as its lift).
        push(c, 128, 128, size(A.tubeCm, hh >>> 3), KIND_TUBE, size(A.tubeLongCm, hh >>> 9), 190, (hh >>> 16) & 255);
        tubes++;
      } else {
        // An obsidian spire cluster: one tall shard and two to four shorter ones round it.
        const n = 3 + ((hh >>> 5) % 3);
        for (let k = 0; k < n; k++) {
          const hk = hash3(k, c.i, c.j, seed ^ 0x0b51);
          const off = k === 0 ? [128, 128] : [128 + ((hk >>> 3) & 255) - 128, 128 + ((hk >>> 11) & 255) - 128];
          const tall = size(A.spireTallCm, k === 0 ? (hh >>> 9) | 768 : hk >>> 21);
          push(c, off[0], off[1], size(A.spireCm, hk >>> 17), KIND_OBSIDIAN, k === 0 ? tall : Math.floor((tall * 6) / 10), 200 + k, (hh >>> 16) & 255);
        }
        spires++;
      }
    }
  }

  // Step 97: Stonecrown's rock stacks and wind-carved boulders, last (on dry, level highland, off the big landmarks),
  // and the fang on top of Eagle's Perch.
  if (terrain.highland) {
    const M = STONE_MARKS, G = terrain.gorge, P = terrain.highland.perch;
    const sc: (typeof cand)[number][] = [];
    const vC = units(M.villageM2);
    for (let f = 0; f < 6; f++) {
      const hs = terrain.heights[f];
      for (let j = 3; j < N - 3; j++)
        for (let i = 3; i < N - 3; i++) {
          const k = pointIndex(i, j), h = hs[k];
          if (h < 200 || water[f][k] !== LAND || terrain.terrainAt(f, k) !== STONECROWN) continue;
          let lo = h, hi = h;
          for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
          if (hi - lo > 130) continue;
          if (stoneMarkClear(terrain.highland, f, i, j)) continue;
          if (G && G.face === f && (G.ci - i) ** 2 + (G.cj - j) ** 2 < (G.halfLen + 3) ** 2) continue;
          const sp = spherifyInt(cubePos(f, i, j));
          if (villages.some((v) => (v[0] - sp[0]) ** 2 + (v[1] - sp[1]) ** 2 + (v[2] - sp[2]) ** 2 < vC * vC)) continue;
          sc.push({ f, i, j, s: sp, h, score: hash3(i, j, f, seed ^ 0x57ac) });
        }
    }
    sc.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
    const sp2 = units(M.spacingM);
    const mine: Vec3i[] = [];
    const wantS = landmarkCount(terrain.planet, M.stacks), wantC = landmarkCount(terrain.planet, M.carved);
    let stacks = 0, carved = 0;
    for (const c of sc) {
      if (stacks >= wantS && carved >= wantC) break;
      if (mine.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < sp2 * sp2)) continue;
      if (placed.some((p) => (p[0] - c.s[0]) ** 2 + (p[1] - c.s[1]) ** 2 + (p[2] - c.s[2]) ** 2 < units(5) ** 2) || trunkNear(c.s, units(4))) continue;
      const hh = c.score;
      mine.push(c.s);
      // (Three stacks to two carved boulders, so both kinds spread over the land.)
      const carve = carved < wantC && (stacks >= wantS || (stacks + carved) % 5 >= 3);
      if (carve) {
        push(c, 0, 0, size(M.carvedCm, hh >>> 3), KIND_CARVED, size(M.carvedTallCm, hh >>> 9), 210, (hh >>> 16) & 255);
        carved++;
      } else {
        push(c, 0, 0, size(M.stackCm, hh >>> 3), KIND_STACK, size(M.stackTallCm, hh >>> 9), 211, (hh >>> 16) & 255);
        stacks++;
      }
    }
    if (P) {
      // (In the middle of the top: people stand and walk all round it.)
      const i = P.ci, j = P.cj;
      push({ f: P.face, i, j, s: spherifyInt(cubePos(P.face, i, j)), h: P.topCm, score: 0 }, 0, 0, M.fangCm, KIND_PERCH, M.fangTallCm, 212);
    }
  }

  // Step 99: the Leviathan's rib feet and skull, and the Great Shells' walls: exactly where their landmark is.
  const S9 = terrain.shoreMarks;
  if (S9) {
    const put = (m: { face: number; ci: number; cj: number; di: number; dj: number }, along: number, across: number, diam: number, kind: number, lift: number, turn: number): void =>
      push({ f: m.face, i: m.ci, j: m.cj, s: spherifyInt(cubePos(m.face, m.ci, m.cj)), h: 0, score: 0 }, m.di * along - m.dj * across, m.dj * along + m.di * across, diam, kind, lift, 220, turn);
    if (S9.rest) {
      LEVIATHAN.ribs.forEach((a, k) => { for (const side of [-1, 1]) put(S9.rest!, a, side * LEVIATHAN.feet[k], LEVIATHAN.ribCm, KIND_RIB, LEVIATHAN.tallCm[k], k); });
      put(S9.rest, LEVIATHAN.skullAt[0], LEVIATHAN.skullAt[1], LEVIATHAN.skullCm, KIND_SKULL, 0, 0);
    }
    for (const m of S9.shells) SHELL_WALLS.forEach(([a, b, d], k) => put(m, a, b, d, KIND_SHELL, 0, k));
    for (const m of S9.pools) put(m, 0, 0, 440, KIND_POOL, 0, 0);
  }
}

/** Step 88: the savanna's and tundra's small landmarks: how many (on the 1v1 planet, at the Normal setting) and sizes. */
export const PLAINS_MARKS = {
  termites: 10,
  rockPiles: 6,
  iceRocks: 7,
  spikes: 5,
  villageM: 55,
  spacingM: 22,
  termiteCm: [140, 220] as readonly [number, number],
  termiteTallCm: [250, 480] as readonly [number, number],
  pileCm: [90, 260] as readonly [number, number],
  iceCm: [200, 420] as readonly [number, number],
  spikeCm: [60, 110] as readonly [number, number],
  spikeTallCm: [140, 320] as readonly [number, number],
} as const;

/** FNV-1a over the boulder list (for the world checksum). */
export function boulderChecksum(b: BoulderList): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  mix(b.count);
  for (let k = 0; k < b.count; k++) {
    mix(b.face[k]); mix(b.i[k]); mix(b.j[k]); mix(b.u[k]); mix(b.v[k]); mix(b.variant[k]); mix(b.diamCm[k]); mix(b.yaw[k]); mix(b.sinkCm[k]);
    if (b.liftCm[k]) mix(b.liftCm[k]);
  }
  return h >>> 0;
}
