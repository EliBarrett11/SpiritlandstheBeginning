import { landmarkCount, SUNSCAR } from './planetSettings';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type Vec3i } from './cube';
import { hash3 } from './noise';
import { LAND } from './water';
import type { Terrain } from './terrain';
import type { TreeList } from './trees';
import { hasSunscar, type BoulderList } from './boulders';

/**
 * Step 64f, natural landmarks: giant beast bones. The skeleton of some huge old beast half buried in an open meadow:
 * look only (the plan's table), so it never blocks walking or building. The rules only choose the spots, so every
 * player's game draws them in the same places.
 */
export const BONES = {
  /** Skeletons on the 1v1 planet (more on bigger planets, by area). */
  count: 3,
  /** Length nose to tail (cm). */
  lengthCm: [1100, 1600] as readonly [number, number],
  /** Ground between these heights (cm), gentle (no corner of its 3 x 3 cells more than this off, cm). */
  heightCm: [200, 2200] as readonly [number, number],
  slopeCm: 150,
  /** Not nearer a village than this (m); clear of trunks and boulders within this (m); apart (m). */
  villageM: 70,
  clearM: 9,
  spacingM: 60,
} as const;

export interface BoneList {
  readonly count: number;
  /** Integer sphere position of the middle (3 per skeleton). */
  readonly pos: Int32Array;
  /** Heading 0..255 (a full turn), length (cm) and a seed for its small differences. */
  readonly yaw: Uint8Array;
  readonly lengthCm: Uint16Array;
  readonly look: Uint32Array;
}

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (m: number): number => Math.round(m * UNITS_PER_M);

export function placeBones(terrain: Terrain, trees: TreeList, boulders: BoulderList, seed: number): BoneList {
  const B = BONES;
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
  // (Step 87: on a planet with Sunscar the bones lie only on Sunscar.)
  const desertOnly = hasSunscar(terrain);
  const cand: { s: Vec3i; score: number; f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++) {
    const hs = terrain.heights[f];
    for (let j = 3; j < N - 3; j += 2)
      for (let i = 3; i < N - 3; i += 2) {
        const h = hs[pointIndex(i, j)];
        if (h < B.heightCm[0] || h > B.heightCm[1] || water[f][pointIndex(i, j)] !== LAND) continue;
        if (desertOnly && terrain.terrainAt(f, pointIndex(i, j)) !== SUNSCAR) continue;
        let lo = h, hi = h;
        for (let b = j - 2; b <= j + 2; b++) for (let a = i - 2; a <= i + 2; a++) { const q = hs[pointIndex(a, b)]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
        if (hi - lo > B.slopeCm) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (villages.some((v) => near(s, v, 0, vClear))) continue;
        cand.push({ s, score: hash3(i, j, f, seed ^ 0xb0e5), f, i, j });
      }
  }
  cand.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);
  const picked: { s: Vec3i; hh: number }[] = [];
  for (const c of cand) {
    if (picked.length >= want) break;
    if (picked.some((p) => near(c.s, p.s, 0, space))) continue;
    let blocked = false;
    for (let k = 0; k < trees.count - trees.wild && !blocked; k++) if (near(c.s, trees.pos, k * 3, clear)) blocked = true;
    for (let k = 0; k < boulders.count && !blocked; k++) if (near(c.s, boulders.pos, k * 3, clear + Math.floor((boulders.diamCm[k] * UNITS_PER_M) / 200))) blocked = true;
    if (blocked) continue;
    picked.push({ s: c.s, hh: c.score });
  }
  const n = picked.length;
  const out: BoneList = { count: n, pos: new Int32Array(n * 3), yaw: new Uint8Array(n), lengthCm: new Uint16Array(n), look: new Uint32Array(n) };
  picked.forEach((p, k) => {
    out.pos.set(p.s, k * 3);
    out.yaw[k] = (p.hh >>> 4) & 255;
    out.lengthCm[k] = B.lengthCm[0] + Math.floor((((p.hh >>> 12) & 1023) * (B.lengthCm[1] - B.lengthCm[0])) / 1023);
    out.look[k] = hash3(k, p.hh & 0xffff, 3, seed ^ 0x51e1) >>> 0;
  });
  return out;
}
