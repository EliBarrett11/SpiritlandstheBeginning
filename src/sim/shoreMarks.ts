import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { Rng } from './rng';
import { bigLandmarks, landmarkCount, SALTSHORE, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import type { ShoreShapes } from './shore';
import type { LakeSet } from './lakes';
import type { River } from './rivers';

/**
 * Terrain types, step 99: Saltshore's landmarks. Pure, integer-only and seeded (own random stream), so a planet whose
 * Saltshore slider is at 0 is untouched.
 *  - The Long Bar (large): an ankle-deep sandbar curving out to sea to a small palm islet, whose far side drops straight
 *    into water deep enough for a Dock.
 *  - Leviathan's Rest (large): the skeleton of a giant sea beast lying along a beach. People walk in and out between its
 *    ribs (each rib's foot is an obstacle, src/sim/boulders.ts KIND_RIB); Kin near it work a tenth faster.
 *  - Great Shells: ancient spiral shells as big as a hut, half buried. People in the mouth are hidden until they strike.
 *  - Tide pools in the shore rock (a low rock people walk round) and coral gardens in the shallows: for the look only.
 */
export const SHORE_MARKS = {
  /** How many of each on the 1v1 planet at the Normal setting (the Landmarks setting scales them). */
  shells: 5,
  pools: 9,
  corals: 9,
  /** Clear of villages (m): the small ones, the skeleton, the bar (its root and its islet). */
  villageM: 55,
  restVillageM: 62,
  barVillageM: 98,
  /** Apart from each other (m). */
  spacingM: 24,
  shellSpacingM: 45,
  /** The bar: cells out from the shore to the islet's middle, the most it swings aside; its crest (cm). */
  barCells: [15, 20] as const,
  barSwing: 5,
  barCm: -14,
  /** The islet's radius (cells) and its top (cm). */
  isletCells: 4,
  isletCm: 160,
  /** The skeleton: half its length and half its width (cells), and how far round it Kin work faster (cells). */
  restHalf: 7,
  restWide: 2,
  workCells: 10,
} as const;

/** The skeleton's parts, 1/256 cells along its spine (towards the head) and across it: rib pairs, then the skull. */
export const LEVIATHAN = {
  ribs: [-900, -712, -524, -336, -148, 40, 228, 416, 604] as const,
  /** How far out each pair's feet stand, and how high each arches (cm). */
  feet: [196, 252, 292, 314, 322, 318, 302, 272, 226] as const,
  tallCm: [330, 430, 505, 550, 570, 560, 530, 475, 400] as const,
  ribCm: 62,
  skullAt: [1330, 30] as const,
  skullCm: 430,
} as const;

/** A mark in grid terms: (ci, cj) on a face; (di, dj) = the grid axis it points along. */
export interface ShoreMark {
  readonly face: number;
  readonly ci: number;
  readonly cj: number;
  readonly di: number;
  readonly dj: number;
}
export interface LongBar extends ShoreMark {
  /** The bar's middle line from the beach to the islet, in 1/256 cells (i, j pairs). */
  readonly line: number[];
}
export interface ShoreMarks {
  /** Its islet's middle; (di, dj) points out to sea, where the Dock goes. */
  bar: LongBar | null;
  /** The middle of its rib cage; (di, dj) points to the head. */
  rest: ShoreMark | null;
  /** The point inside the mouth; (di, dj) is the way in. */
  shells: ShoreMark[];
  pools: ShoreMark[];
  corals: ShoreMark[];
}

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const AXES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Cheap integer hash, 0..65535. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x243f6a88, 0x9e3779b1) ^ Math.imul(b ^ 0x13198a2e, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 65535;
}
/** A line through points (x, y), x rising; flat past its ends. */
function line(pts: readonly (readonly [number, number])[], x: number): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let q = 1; q < pts.length; q++)
    if (x <= pts[q][0]) return pts[q - 1][1] + Math.floor(((pts[q][1] - pts[q - 1][1]) * (x - pts[q - 1][0])) / (pts[q][0] - pts[q - 1][0]));
  return pts[pts.length - 1][1];
}

/** By distance from the bar's middle line, and from the islet's middle (1/256 cells): height, cm. */
const BAR_SIDE: readonly (readonly [number, number])[] = [[0, 0], [200, 0], [360, -26], [620, -110], [1000, -330], [1500, -700], [2048, -1200]];
const ISLET: readonly (readonly [number, number])[] = [[0, 160], [300, 150], [560, 112], [800, 58], [1024, 8], [1200, -16], [1500, -40], [1900, -150], [2300, -340], [3328, -1100]];
/** The islet's sea side falls away at once: Dock water. */
const ISLET_SEA: readonly (readonly [number, number])[] = [[0, 160], [300, 150], [560, 112], [800, 58], [1024, 4], [1280, -95], [1536, -210], [2048, -420], [2560, -640], [3328, -1150]];

/** Shapes the bar and the skeleton's bed and picks every landmark's place, after every other carving. Null without a strip. */
export function placeShoreLandmarks(
  heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shore: ShoreShapes | null, water: LakeSet, rivers: readonly River[],
  avoid: readonly { face: number; ci: number; cj: number; r: number }[], planet: PlanetSettings,
): ShoreMarks | null {
  const strip = shore?.strip;
  if (!shore || !strip) return null;
  const M = SHORE_MARKS;
  const coast = shore.coastCm;
  const marks: ShoreMarks = { bar: null, rest: null, shells: [], pools: [], corals: [] };
  const salt = new Rng((seed ^ 0x7368656c) | 0).nextInt(1 << 20);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const wet = new Uint8Array(6 * FACE_POINTS);
  for (const r of rivers) for (const k of r.points) wet[r.face * FACE_POINTS + k] = 1;
  const at = (f: number, i: number, j: number): Vec3i => spherifyInt(cubePos(f, i, j));
  const H = (f: number, i: number, j: number): number => heights[f][pointIndex(i, j)];
  const fresh = (f: number, i: number, j: number): boolean => water.level[f][pointIndex(i, j)] > 0 || wet[f * FACE_POINTS + pointIndex(i, j)] === 1;
  const village = (s: Vec3i, metres: number): boolean => vpos.some((v) => d2(s, v) < um(metres) ** 2);
  const kept = (f: number, i: number, j: number, r: number): boolean => avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r) ** 2);
  const took: { s: Vec3i; r: number }[] = [];
  const crowded = (s: Vec3i, metres: number): boolean => took.some((t) => d2(t.s, s) < um(t.r + metres) ** 2);

  // Every point of the strip, land and shallows, in a random order of its own.
  interface Cand { f: number; i: number; j: number; s: Vec3i; h: number; c: number; w: number; score: number }
  const cands: Cand[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = 4; j <= N - 4; j++)
      for (let i = 4; i <= N - 4; i++) {
        const k = pointIndex(i, j), g = f * FACE_POINTS + k;
        if (map.kind[f][k] !== SALTSHORE || strip[g] < 200) continue;
        cands.push({ f, i, j, s: at(f, i, j), h: heights[f][k], c: coast[g], w: strip[g], score: hash(i, j, f ^ salt) });
      }
  cands.sort((a, b) => a.score - b.score || a.f - b.f || a.j - b.j || a.i - b.i);

  if (bigLandmarks(planet)) {
    marks.bar = longBar();
    if (marks.bar) {
      const b = marks.bar;
      for (let q = 0; q < b.line.length; q += 4) took.push({ s: at(b.face, b.line[q] >> 8, b.line[q + 1] >> 8), r: 10 });
      took.push({ s: at(b.face, b.ci, b.cj), r: 22 });
    }
    marks.rest = leviathan();
    if (marks.rest) took.push({ s: at(marks.rest.face, marks.rest.ci, marks.rest.cj), r: 24 });
  }

  function longBar(): LongBar | null {
    const pad = M.isletCells + 7;
    for (const c of cands) {
      if (c.c < 0 || c.c > 450 || c.h < 10 || c.h > 160 || c.w < 420) continue;
      if (village(c.s, M.barVillageM)) continue;
      const hh = c.score;
      const long = M.barCells[0] + (hh % (M.barCells[1] - M.barCells[0] + 1));
      for (let q = 0; q < 8; q++) {
        const [di, dj] = AXES[(q + hh) & 3], side = q < 4 ? 1 : -1;
        const swing = side * (2 + ((hh >>> 4) % (M.barSwing - 1)));
        const ci = c.i + di * long - dj * swing, cj = c.j + dj * long + di * swing;
        if (ci < pad || cj < pad || ci > N - pad || cj > N - pad) continue;
        if (village(at(c.f, ci, cj), M.barVillageM)) continue;
        // Nothing but sea round the islet, and open water beyond it.
        let ok = true;
        const R = M.isletCells + 4;
        for (let b = -R; b <= R && ok; b++)
          for (let a = -R; a <= R; a++) if (a * a + b * b <= R * R && (H(c.f, ci + a, cj + b) > -100 || fresh(c.f, ci + a, cj + b) || kept(c.f, ci + a, cj + b, 0))) { ok = false; break; }
        for (let t = R; t <= pad && ok; t++) for (let b = -3; b <= 3; b++) if (H(c.f, ci + di * t - dj * b, cj + dj * t + di * b) > -160) { ok = false; break; }
        if (!ok) continue;
        // Its line: straight out from the beach, then swinging over to the islet.
        const line: number[] = [];
        const steps = long * 2;
        for (let t = 0; t <= steps; t++) {
          const u = Math.floor((t * 1024) / steps), e = Math.floor((u * u * (3072 - 2 * u)) / (1024 * 1024));
          const a = Math.floor((long * 256 * t) / steps), b = Math.floor((swing * 256 * e) / 1024);
          line.push(c.i * 256 + di * a - dj * b, c.j * 256 + dj * a + di * b);
        }
        // (Clear of land once it is out from the beach, on both sides.)
        for (let p = 20; p < line.length && ok; p += 2) {
          const i = line[p] >> 8, j = line[p + 1] >> 8;
          for (let b = -3; b <= 3 && ok; b++) for (let a = -3; a <= 3; a++) if (H(c.f, i + a, j + b) > -20 || fresh(c.f, i + a, j + b) || kept(c.f, i + a, j + b, 1)) { ok = false; break; }
        }
        if (!ok) continue;
        raiseBar(c.f, line, ci, cj, di, dj);
        return { face: c.f, ci, cj, di, dj, line };
      }
    }
    return null;
  }

  function raiseBar(f: number, path: readonly number[], ci: number, cj: number, di: number, dj: number): void {
    const hs = heights[f];
    const reach = 13;
    let i0 = ci - reach, i1 = ci + reach, j0 = cj - reach, j1 = cj + reach;
    for (let p = 0; p < path.length; p += 2) {
      i0 = Math.min(i0, (path[p] >> 8) - 8); i1 = Math.max(i1, (path[p] >> 8) + 9);
      j0 = Math.min(j0, (path[p + 1] >> 8) - 8); j1 = Math.max(j1, (path[p + 1] >> 8) + 9);
    }
    for (let j = Math.max(0, j0); j <= Math.min(N, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(N, i1); i++) {
        const k = pointIndex(i, j), g = f * FACE_POINTS + k, was = hs[k];
        let best = Infinity;
        for (let p = 0; p < path.length; p += 2) best = Math.min(best, (path[p] - i * 256) ** 2 + (path[p + 1] - j * 256) ** 2);
        const near = isqrt(best);
        let h = Math.max(was, near >= 2048 ? -100000 : M.barCm + line(BAR_SIDE, near) + (hash(i, j, 77 ^ salt) % 7) - 3);
        const x = (i - ci) * di + (j - cj) * dj, d = isqrt(((i - ci) ** 2 + (j - cj) ** 2) * 65536);
        if (d < 3328) {
          // How far round to its sea side: 0 .. 1024.
          const sea = Math.max(0, Math.min(1024, Math.floor((((x * 256 * 1024) / Math.max(1, d)) - 420) * 2)));
          const back = Math.max(h, line(ISLET, d)), out = d < 1600 ? line(ISLET_SEA, d) : Math.min(Math.max(was, line(ISLET_SEA, d)), -200);
          h = back + Math.floor(((out - back) * sea) / 1024);
        }
        if (h === was) continue;
        hs[k] = h;
        if (near < 1300 || d < 2300) {
          map.kind[f][k] = SALTSHORE;
          strip![g] = 1024;
          // (The coast runs round the islet now, and the bar counts as its shallows; a cell is about 3 m.)
          coast[g] = Math.max(coast[g], d < 1024 ? Math.floor(((1024 - d) * 300) / 256) : -Math.floor((Math.min(near, d - 1024) * 300) / 256) - 50);
        }
      }
  }

  function leviathan(): ShoreMark | null {
    const L = M.restHalf, W = M.restWide;
    for (const loose of [0, 1, 2])
      for (const c of cands) {
        if (c.w < (loose ? 480 : 800) || c.c < 450 || c.c > (loose ? 1700 : 1300) || c.h < 40 || c.h > 330) continue;
        if (c.i < L + 3 || c.j < L + 3 || c.i > N - L - 3 || c.j > N - L - 3) continue;
        if (village(c.s, M.restVillageM) || crowded(c.s, 26) || kept(c.f, c.i, c.j, L)) continue;
        const g = c.f * FACE_POINTS + pointIndex(c.i, c.j);
        const gi = coast[g + 2] - coast[g - 2], gj = coast[g + 2 * S] - coast[g - 2 * S];
        // Along the beach: the grid line most across the way to the sea.
        const flip = c.score & 1 ? 1 : -1;
        const [di, dj] = Math.abs(gi) < Math.abs(gj) ? [flip, 0] : [0, flip];
        let ok = true;
        for (let a = -L; a <= L && ok; a++)
          for (let b = -W - 1; b <= W + 1; b++) {
            const i = c.i + di * a - dj * b, j = c.j + dj * a + di * b, h = H(c.f, i, j);
            if (h < (Math.abs(b) > W ? -30 : 8) || h > (loose > 1 ? 620 : 460) || fresh(c.f, i, j)) { ok = false; break; }
          }
        if (!ok) continue;
        // Its bed: the beach made even under it.
        for (let a = -L - 1; a <= L + 1; a++)
          for (let b = -W - 1; b <= W + 1; b++) {
            const k = pointIndex(c.i + di * a - dj * b, c.j + dj * a + di * b), h = heights[c.f][k];
            const flat = Math.max(50, Math.min(150, h));
            heights[c.f][k] = Math.abs(a) > L || Math.abs(b) > W ? (h + flat) >> 1 : flat;
          }
        return { face: c.f, ci: c.i, cj: c.j, di, dj };
      }
    return null;
  }

  /** The ground under a small landmark made nearly level (a cell round it). */
  const levelled = (m: ShoreMark): void => {
    const mid = H(m.face, m.ci, m.cj);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = pointIndex(m.ci + a, m.cj + b), h = heights[m.face][k]; heights[m.face][k] = mid + Math.trunc((h - mid) / 4); }
  };
  const spread = (c: Cand, r: number): [number, number] => {
    let lo = Infinity, hi = -Infinity;
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const h = H(c.f, c.i + a, c.j + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return [lo, hi];
  };
  const pick = (want: number, apart: number, fits: (c: Cand) => boolean, out: ShoreMark[]): void => {
    const mine: Vec3i[] = [];
    for (const c of cands) {
      if (out.length >= want) return;
      if (!fits(c) || village(c.s, M.villageM) || mine.some((s) => d2(s, c.s) < um(apart) ** 2) || crowded(c.s, 6) || kept(c.f, c.i, c.j, 3) || fresh(c.f, c.i, c.j)) continue;
      const [di, dj] = AXES[(c.score >>> 5) & 3];
      mine.push(c.s);
      out.push({ face: c.f, ci: c.i, cj: c.j, di, dj });
    }
  };
  pick(landmarkCount(planet, M.shells), M.shellSpacingM, (c) => {
    if (c.w < 500 || c.c < 500 || c.c > 2600 || c.h < 45 || c.h > 420) return false;
    const [lo, hi] = spread(c, 2);
    return lo > 20 && hi - lo < 200;
  }, marks.shells);
  for (const m of marks.shells) {
    took.push({ s: at(m.face, m.ci, m.cj), r: 14 });
    levelled(m);
  }
  pick(landmarkCount(planet, M.pools), M.spacingM, (c) => {
    if (c.w > 520 || c.c < 50 || c.c > 1100) return false;
    const [lo, hi] = spread(c, 1);
    return lo > 4 && hi < 330 && hi - lo < 230;
  }, marks.pools);
  for (const m of marks.pools) {
    took.push({ s: at(m.face, m.ci, m.cj), r: 8 });
    levelled(m);
  }
  pick(landmarkCount(planet, M.corals), M.spacingM, (c) => {
    if (c.w < 500 || c.c > -1000) return false;
    const [lo, hi] = spread(c, 1);
    return hi < -48 && lo > -230 && c.h < -62 && c.h > -135;
  }, marks.corals);
  return marks;
}

/** Whether no tree or rock may stand in cell (i, j): the skeleton's bed, a shell, a rock pool, the bar's Dock side. */
export function shoreMarkClear(marks: ShoreMarks | null, f: number, i: number, j: number): boolean {
  if (!marks) return false;
  // (Measured from the cell's middle, in half cells.)
  const off = (m: ShoreMark): [number, number] => { const a = 2 * (i - m.ci) + 1, b = 2 * (j - m.cj) + 1; return [a * m.di + b * m.dj, -a * m.dj + b * m.di]; };
  const M = SHORE_MARKS, { bar, rest } = marks;
  if (rest && rest.face === f) { const [a, b] = off(rest); if (Math.abs(a) <= 2 * M.restHalf + 1 && Math.abs(b) <= 2 * M.restWide + 1) return true; }
  if (bar && bar.face === f) { const [a, b] = off(bar); if (a > 1 && a <= 14 && Math.abs(b) <= 5) return true; }
  for (const m of marks.shells) if (m.face === f) { const [a, b] = off(m); if (a * a + b * b <= 49) return true; }
  for (const m of marks.pools) if (m.face === f) { const [a, b] = off(m); if (a * a + b * b <= 13) return true; }
  return false;
}

/** Whether cell (i, j) is on the islet's back, where its palms stand close. */
export function isletGrove(marks: ShoreMarks | null, f: number, i: number, j: number): boolean {
  const b = marks?.bar;
  return !!b && b.face === f && (2 * (i - b.ci) + 1) ** 2 + (2 * (j - b.cj) + 1) ** 2 <= 36 && !shoreMarkClear(marks, f, i, j);
}

/** Whether point (i, j) is on the Long Bar's islet or within a cell of the skeleton (no blowholes there). */
export function shoreMarkNear(marks: ShoreMarks | null, f: number, i: number, j: number): boolean {
  if (!marks) return false;
  const near = (m: ShoreMark | null, r: number): boolean => !!m && m.face === f && (i - m.ci) ** 2 + (j - m.cj) ** 2 <= r * r;
  return near(marks.bar, 7) || near(marks.rest, 9) || marks.shells.some((m) => near(m, 4)) || marks.pools.some((m) => near(m, 3));
}

/** The points in the shells' mouths (people there are hidden until they strike). */
export function shoreCover(marks: ShoreMarks | null): { face: number; k: number }[] {
  return (marks?.shells ?? []).map((m) => ({ face: m.face, k: pointIndex(m.ci, m.cj) }));
}

/** Marks the walking-graph points by Leviathan's Rest (2 = Kin work faster, as by the Great Waterhole). */
export function markLeviathan(out: Uint8Array, face: Uint8Array, idx: Int32Array, marks: ShoreMarks | null): void {
  const m = marks?.rest;
  if (!m) return;
  for (let p = 0; p < out.length; p++) {
    if (face[p] !== m.face || out[p]) continue;
    if (((idx[p] % S) - m.ci) ** 2 + (Math.floor(idx[p] / S) - m.cj) ** 2 <= SHORE_MARKS.workCells ** 2) out[p] = 2;
  }
}
