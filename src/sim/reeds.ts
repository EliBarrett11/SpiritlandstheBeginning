import { FACE_POINTS, GRID_N } from './planetConstants';
import { pointIndex } from './cube';
import { Rng } from './rng';
import type { Terrain } from './terrain';

/**
 * Natural landmarks, water set: reed beds. Clumps of reeds, bulrushes and rushes in the shallow edges of the hill
 * lakes and rivers (never at a ford, a waterfall or the sea). Someone wading in a reed bed is hidden from enemies, as
 * in a waterfall's spray, until they attack (Units.cover). The rules only choose the points; the look is drawn.
 */
export const REEDS = {
  /** Beds a planet tries for. */
  count: [6, 10] as const,
  /** Radius of a bed (cells, about 6-12 m across). */
  radiusCells: [2, 3] as const,
  /** Water depth a reed grows in (cm, as Terrain.wet: below 0 is under water): wading water and the wet edge. */
  wetCm: [-70, 20] as const,
  /** Beds at least this many cells apart. */
  spacingCells: 9,
} as const;

export interface ReedBeds {
  /** Every reed point, as face * FACE_POINTS + point (sorted). */
  readonly points: number[];
  /** Each bed's middle (face * FACE_POINTS + point). */
  readonly beds: number[];
}

const S = GRID_N + 1;

/** Chooses the reed beds (after the lakes and rivers are made). Own random stream. */
export function placeReeds(terrain: Terrain, seed: number): ReedBeds {
  const R = REEDS;
  const rng = new Rng((seed ^ 0x72656564) | 0);
  const lakes = terrain.lakes;
  // Places a reed can't grow: fords, waterfalls (and their pools), the spring end and the mouth of each river.
  const keepOut = new Set<number>();
  for (const r of terrain.rivers) {
    const ban = (n: number, rad: number): void => {
      const k0 = r.path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
      for (let dj = -rad; dj <= rad; dj++)
        for (let di = -rad; di <= rad; di++) {
          const i = i0 + di, j = j0 + dj;
          if (i >= 0 && j >= 0 && i <= GRID_N && j <= GRID_N) keepOut.add(r.face * FACE_POINTS + pointIndex(i, j));
        }
    };
    for (const f of r.fords) for (let n = Math.max(0, f - 2); n <= Math.min(r.path.length - 1, f + 2); n++) ban(n, r.halfW + 2);
    for (const f of r.falls) for (let n = Math.max(0, f.lip - 1); n <= Math.min(r.path.length - 1, f.foot + 3); n++) ban(n, r.halfW + 3);
  }
  const shallow = (f: number, k: number): boolean => {
    if (lakes.level[f][k] <= 0 || keepOut.has(f * FACE_POINTS + k)) return false;
    // (Step 93: nothing grows round the Ember Caldera's lava.)
    if (lakes.list[lakes.owner[f][k] - 1]?.lava) return false;
    const w = terrain.wet(f, k);
    return w >= R.wetCm[0] && w <= R.wetCm[1];
  };
  const cands: number[] = [];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < FACE_POINTS; k++) if (shallow(f, k)) cands.push(f * FACE_POINTS + k);
  const want = R.count[0] + rng.nextInt(R.count[1] - R.count[0] + 1);
  const beds: number[] = [];
  const pts = new Set<number>();
  for (let tries = 0; tries < 200 && beds.length < want && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const f = Math.trunc(c / FACE_POINTS), k = c % FACE_POINTS;
    const i0 = k % S, j0 = (k / S) | 0;
    const sp = R.spacingCells;
    if (beds.some((b) => Math.trunc(b / FACE_POINTS) === f && ((b % FACE_POINTS) % S - i0) ** 2 + ((((b % FACE_POINTS) / S) | 0) - j0) ** 2 < sp * sp)) continue;
    const rad = R.radiusCells[0] + rng.nextInt(R.radiusCells[1] - R.radiusCells[0] + 1);
    let n = 0;
    for (let dj = -rad; dj <= rad; dj++)
      for (let di = -rad; di <= rad; di++) {
        const i = i0 + di, j = j0 + dj;
        if (di * di + dj * dj > rad * rad || i < 0 || j < 0 || i > GRID_N || j > GRID_N) continue;
        const q = pointIndex(i, j);
        if (!shallow(f, q)) continue;
        pts.add(f * FACE_POINTS + q);
        n++;
      }
    if (n) beds.push(c);
  }
  return { points: [...pts].sort((a, b) => a - b), beds };
}
