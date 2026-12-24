import { landmarkCount } from './planetSettings';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { shoreMarkNear } from './shoreMarks';
import { OCEAN } from './water';
import type { Terrain } from './terrain';
import type { TreeList } from './trees';
import type { BoulderList } from './boulders';

/**
 * Step 64i, natural landmarks: blowhole rocks (Elliott chose them 2026-12-19 to replace the driftwood). A shelf of
 * dark rock at the sea's edge with a vent the waves are forced up through: every few seconds it blasts a tall spout
 * of spray, and anyone standing on or right beside the vent is knocked flying (away from it). The rules choose the
 * spots and the timing (each hole its own beat), so every player's game sees the same blasts.
 */
export const BLOWHOLES = {
  /** On the 1v1 planet (more on bigger planets, by area). */
  count: 5,
  /** The vent: land this high (cm) with open sea within one cell. */
  shoreCm: [30, 320] as readonly [number, number],
  /** Not nearer a village than this (m); apart (m); clear of trunks and boulders within this (m). */
  villageM: 45,
  spacingM: 35,
  clearM: 5,
  /** A blast every periodTicks (each hole its own, in this range), lasting blastTicks (the spray; render). */
  periodTicks: [70, 110] as readonly [number, number],
  blastTicks: 14,
  /** Who is knocked (within reachCm of the vent, at the blast's first tick) and how far (cm). */
  reachCm: 260,
  knockCm: 500,
} as const;

export interface BlowholeList {
  readonly count: number;
  /** Integer sphere position of the vent (3 per hole), its ground height (cm). */
  readonly pos: Int32Array;
  readonly groundCm: Int32Array;
  /** Towards the open sea (a tangent at the vent, length 1024; 3 per hole): the shelf and spray lean that way. */
  readonly sea: Int32Array;
  /** Its beat: a blast on every tick with (tick + phase) % period === 0. */
  readonly period: Uint8Array;
  readonly phase: Uint8Array;
}

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (m: number): number => Math.round(m * UNITS_PER_M);

/** True on a blast's first tick for hole k. */
export function blowsAt(b: BlowholeList, k: number, tick: number): boolean {
  return (tick + b.phase[k]) % b.period[k] === 0;
}

/** Ticks since hole k's last blast began (0 on its first tick). */
export function sinceBlast(b: BlowholeList, k: number, tick: number): number {
  return (tick + b.phase[k]) % b.period[k];
}

export function placeBlowholes(terrain: Terrain, trees: TreeList, boulders: BoulderList, seed: number): BlowholeList {
  const B = BLOWHOLES;
  const N = GRID_N;
  const scale = Math.max(1, Math.floor((PLANET_RADIUS_M * PLANET_RADIUS_M * 4) / (200 * 200)));
  const want = landmarkCount(terrain.planet, Math.floor((B.count * scale) / 4));
  const water = terrain.waterMap().kind;
  const villages = terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const vClear = units(B.villageM), clear = units(B.clearM), space = units(B.spacingM);
  const near = (p: readonly number[], q: ArrayLike<number>, o: number, r: number): boolean => {
    const dx = p[0] - q[o], dy = p[1] - q[o + 1], dz = p[2] - q[o + 2];
    return dx * dx + dy * dy + dz * dz < r * r;
  };
  const cand: { s: Vec3i; h: number; score: number; f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f], wk = water[f];
    for (let j = 2; j < N - 1; j++)
      for (let i = 2; i < N - 1; i++) {
        const h = hs[pointIndex(i, j)];
        if (h < B.shoreCm[0] || h > B.shoreCm[1]) continue;
        // (Step 99: not at Saltshore's landmarks.)
        if (shoreMarkNear(terrain.shoreMarks, f, i, j)) continue;
        let sea = 0;
        for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) if (wk[pointIndex(a, b)] === OCEAN) sea++;
        // On the very edge: open sea beside it, but mostly land round it (a point, not a spit in the water).
        if (sea < 2 || sea > 5) continue;
        cand.push({ s: spherifyInt(cubePos(f, i, j)), h, score: hash3(i, j, f, seed ^ 0xb10e), f, i, j });
      }
  }
  cand.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
  const out: { s: Vec3i; h: number; sea: Vec3i; period: number; phase: number }[] = [];
  for (const c of cand) {
    if (out.length >= want) break;
    if (villages.some((v) => near(c.s, v, 0, vClear))) continue;
    if (out.some((o) => near(c.s, o.s, 0, space))) continue;
    let bad = false;
    for (let t = 0; t < trees.count - trees.wild && !bad; t++) if (near(c.s, trees.pos, t * 3, clear)) bad = true;
    for (let k = 0; k < boulders.count && !bad; k++) if (near(c.s, boulders.pos, k * 3, clear)) bad = true;
    if (bad) continue;
    // Towards the sea: the sum of the directions to the ocean points within two cells, flattened onto the ground.
    const wk = water[c.f];
    const d = [0, 0, 0];
    for (let b = c.j - 2; b <= c.j + 2; b++)
      for (let a = c.i - 2; a <= c.i + 2; a++) {
        if (a < 0 || b < 0 || a > N || b > N || wk[pointIndex(a, b)] !== OCEAN) continue;
        const q = spherifyInt(cubePos(c.f, a, b));
        d[0] += q[0] - c.s[0]; d[1] += q[1] - c.s[1]; d[2] += q[2] - c.s[2];
      }
    const R = SPHERE_UNITS;
    const dot = Math.trunc((d[0] * c.s[0] + d[1] * c.s[1] + d[2] * c.s[2]) / R);
    const tdir = [d[0] - Math.trunc((c.s[0] * dot) / R), d[1] - Math.trunc((c.s[1] * dot) / R), d[2] - Math.trunc((c.s[2] * dot) / R)];
    const l = isqrt(tdir[0] * tdir[0] + tdir[1] * tdir[1] + tdir[2] * tdir[2]);
    if (!l) continue;
    const sea: Vec3i = [Math.trunc((tdir[0] * 1024) / l), Math.trunc((tdir[1] * 1024) / l), Math.trunc((tdir[2] * 1024) / l)];
    const period = B.periodTicks[0] + ((c.score >>> 8) % (B.periodTicks[1] - B.periodTicks[0] + 1));
    out.push({ s: c.s, h: c.h, sea, period, phase: (c.score >>> 16) % period });
  }
  return {
    count: out.length,
    pos: Int32Array.from(out.flatMap((o) => o.s)),
    groundCm: Int32Array.from(out.map((o) => o.h)),
    sea: Int32Array.from(out.flatMap((o) => o.sea)),
    period: Uint8Array.from(out.map((o) => o.period)),
    phase: Uint8Array.from(out.map((o) => o.phase)),
  };
}

/** FNV-1a over the list (for the world checksum). */
export function blowholeChecksum(b: BlowholeList): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  mix(b.count);
  for (let k = 0; k < b.count; k++) {
    mix(b.pos[k * 3]); mix(b.pos[k * 3 + 1]); mix(b.pos[k * 3 + 2]); mix(b.period[k]); mix(b.phase[k]);
  }
  return h >>> 0;
}
