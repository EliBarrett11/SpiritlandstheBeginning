import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';
import type { LakeSet } from './lakes';

/**
 * Step 66: rivers. Each runs from a spring high on the hills down a carved valley to the sea, 100-250 m long and
 * 6-15 m wide. The water stands at its own height along the way (LakeSet.level, as the hill lakes do): mostly
 * wading-deep, a few deep pools that drown, and 2-3 fords where the bed rises to a wide gravel crossing ankle-deep.
 * Where the river meets the sea its water is the sea's. Integer-only and deterministic.
 */
export const RIVERS = {
  /** How many rivers a planet tries for. */
  count: [2, 3] as const,
  /** Length along the bed, metres. */
  lengthM: [100, 250] as const,
  /** Half the channel width, grid cells (about 6-15 m wide). */
  halfW: [1, 2] as const,
  /** Spring ground, cm. */
  springCm: [1200, 4500] as const,
  /** Clear of village centres by this much, metres (a village site is 45 m across its radius, plus the valley). */
  villageM: 72,
  /** Clear of the hill lakes (their bowl and banks) by this many cells past the bowl. */
  lakeCells: 8,
  /** Rivers this many cells apart at least. */
  spacingCells: 14,
  /** The channel is cut this far below the ground along its line, cm, at least. */
  cutCm: 160,
  /** Water depth: normal (wading), fords and pools, cm. */
  depthCm: 60,
  fordCm: 25,
  poolCm: 170,
  /** Fords and pools per river. */
  fords: [2, 3] as const,
  pools: [1, 2] as const,
  /** The valley sides ease up to the land over this many cells past the banks. */
  valleyCells: 6,
  /** A line that would need a cut deeper than this anywhere (a trench through a ridge) is not used, cm. */
  maxCutCm: 650,
  /** The banks stand this far above the water, cm. */
  bankCm: 40,
  /** Face-edge margin, cells. */
  edgeCells: 4,
};

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
/** Owner ids of rivers in LakeSet.owner start here (lakes are 1, 2, 3). */
export const RIVER_OWNER = 100;

export interface River {
  readonly face: number;
  /** Bed line from the spring to the sea (point indices on the face). */
  readonly path: number[];
  /** Water surface along the line, cm (never rising downstream). */
  readonly surface: number[];
  /** Channel half width, cells. */
  readonly halfW: number;
  /** Indices into path of the fords and the deep pools. */
  readonly fords: number[];
  readonly pools: number[];
  /** Points holding the river's level (water and a one-cell shore band). */
  points: number[];
}

/** Statistics of the last river carving (tests and debug). */
export const riverStats = { tried: 0, kept: 0 };

function neighbours(k: number, out: number[]): void {
  const i = k % S, j = (k / S) | 0;
  out[0] = i > 0 ? k - 1 : -1;
  out[1] = i < N ? k + 1 : -1;
  out[2] = j > 0 ? k - S : -1;
  out[3] = j < N ? k + S : -1;
  out[4] = i > 0 && j > 0 ? k - S - 1 : -1;
  out[5] = i < N && j < N ? k + S + 1 : -1;
}

/**
 * The way water would run from a spring to the sea on one face: a fill-and-spill flood from the spring (always the
 * lowest shore point next) until it reaches the sea, then back along the flood's links. Null if it leaves the face's
 * inner area first, or runs too far.
 */
function runoff(hs: Int32Array, src: number, maxSteps: number): number[] | null {
  const E = RIVERS.edgeCells;
  const from = new Int32Array(FACE_POINTS).fill(-1);
  const seen = new Uint8Array(FACE_POINTS);
  // Small heap of (height, point).
  const hh: number[] = [], kk: number[] = [];
  const push = (h: number, k: number): void => {
    hh.push(h); kk.push(k);
    let n = hh.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (hh[p] < hh[n] || (hh[p] === hh[n] && kk[p] < kk[n])) break;
      [hh[p], hh[n]] = [hh[n], hh[p]]; [kk[p], kk[n]] = [kk[n], kk[p]];
      n = p;
    }
  };
  const pop = (): number => {
    const k = kk[0];
    const eh = hh.pop() as number, ek = kk.pop() as number;
    if (hh.length) {
      hh[0] = eh; kk[0] = ek;
      let n = 0;
      for (;;) {
        const l = n * 2 + 1, r = l + 1;
        let m = n;
        if (l < hh.length && (hh[l] < hh[m] || (hh[l] === hh[m] && kk[l] < kk[m]))) m = l;
        if (r < hh.length && (hh[r] < hh[m] || (hh[r] === hh[m] && kk[r] < kk[m]))) m = r;
        if (m === n) break;
        [hh[m], hh[n]] = [hh[n], hh[m]]; [kk[m], kk[n]] = [kk[n], kk[m]];
        n = m;
      }
    }
    return k;
  };
  push(hs[src], src);
  seen[src] = 1;
  const nb = [0, 0, 0, 0, 0, 0];
  let popped = 0;
  while (hh.length) {
    const k = pop();
    if (++popped > 6000) return null;
    const i = k % S, j = (k / S) | 0;
    if (i < E || j < E || i > N - E || j > N - E) return null;
    if (hs[k] <= 0) {
      const path: number[] = [];
      for (let q = k; q >= 0; q = from[q]) path.push(q);
      path.reverse();
      return path.length <= maxSteps ? path : null;
    }
    neighbours(k, nb);
    for (const q of nb) {
      if (q < 0 || seen[q]) continue;
      seen[q] = 1;
      from[q] = k;
      push(hs[q], q);
    }
  }
  return null;
}

/**
 * Carves the planet's rivers into the height grid (after the lakes) and adds them to the lake set, whose per-point
 * water level they share. Its own random stream: everything else stays as it was.
 */
export function carveRivers(heights: Int32Array[], seed: number, villages: readonly CubePoint[], lakes: LakeSet): River[] {
  const R = RIVERS;
  const rng = new Rng((seed ^ 0x72697672) | 0);
  const want = R.count[0] + rng.nextInt(R.count[1] - R.count[0] + 1);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const vfar = um(R.villageM);
  const nearVillage = (f: number, k: number): boolean => {
    const s = spherifyInt(cubePos(f, k % S, (k / S) | 0));
    return vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < vfar * vfar);
  };
  const nearLake = (f: number, k: number): boolean =>
    lakes.list.some((l) => {
      if (l.face !== f) return false;
      const di = (k % S) - l.ci, dj = ((k / S) | 0) - l.cj, r = l.rCells + R.lakeCells;
      return di * di + dj * dj <= r * r;
    });
  // Springs: every 4th point of hill ground, away from villages and lakes.
  const cands: { f: number; k: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = R.edgeCells + 4; j <= N - R.edgeCells - 4; j += 4)
      for (let i = R.edgeCells + 4; i <= N - R.edgeCells - 4; i += 4) {
        const k = pointIndex(i, j);
        const h = heights[f][k];
        if (h < R.springCm[0] || h > R.springCm[1]) continue;
        cands.push({ f, k });
      }
  const rivers: River[] = [];
  const minSteps = Math.trunc((R.lengthM[0] * 100) / 330), maxSteps = Math.trunc((R.lengthM[1] * 100) / 302);
  riverStats.tried = 0;
  riverStats.kept = 0;
  for (let tries = 0; tries < 120 && rivers.length < want && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    riverStats.tried++;
    const hs = heights[c.f];
    const run = runoff(hs, c.k, maxSteps);
    if (!run) continue;
    // The river ends where it meets the shore (low beach flats on the way are the sea's, not a long lagoon).
    let end = run.length - 1;
    for (let n = 0; n < run.length; n++) if (hs[run[n]] < 30) { end = n; break; }
    // Straighten it: the flood wanders across flat ground; from each point jump to the furthest later point that
    // is its neighbour (no zig-zags, no loops).
    const raw = run.slice(0, end + 1);
    const path: number[] = [raw[0]];
    for (let a = 0; a < raw.length - 1; ) {
      const ai = raw[a] % S, aj = (raw[a] / S) | 0;
      let b = a + 1;
      for (let q = raw.length - 1; q > a + 1; q--) {
        const di = (raw[q] % S) - ai, dj = ((raw[q] / S) | 0) - aj;
        if (di >= -1 && di <= 1 && dj >= -1 && dj <= 1 && di !== -dj) { b = q; break; }
      }
      path.push(raw[b]);
      a = b;
    }
    if (path.length < minSteps) continue;
    // Along its whole line: clear of villages, lakes and the other rivers.
    const sp = R.spacingCells;
    let ok = true;
    for (let n = 0; n < path.length && ok; n += 2) {
      const k = path[n];
      if (nearVillage(c.f, k) || nearLake(c.f, k)) ok = false;
      for (const o of rivers) {
        if (!ok || o.face !== c.f) continue;
        for (let m = 0; m < o.path.length; m += 2) {
          const di = (k % S) - (o.path[m] % S), dj = ((k / S) | 0) - ((o.path[m] / S) | 0);
          if (di * di + dj * dj < sp * sp) { ok = false; break; }
        }
      }
    }
    if (!ok) continue;
    const halfW = R.halfW[0] + rng.nextInt(R.halfW[1] - R.halfW[0] + 1);
    // Bed: cut below the ground, never rising downstream; the last points reach the sea.
    const L = path.length;
    const bed: number[] = [];
    let prev = hs[path[0]] - R.cutCm;
    for (let n = 0; n < L; n++) {
      const b = Math.min(prev, hs[path[n]] - R.cutCm);
      bed.push(b);
      prev = b;
    }
    // Rivers follow valleys: no gorge cut through a ridge.
    let deepest = 0;
    for (let n = 0; n < L; n++) deepest = Math.max(deepest, hs[path[n]] - bed[n]);
    if (deepest > R.maxCutCm) continue;
    // Fords and pools at spread-out places along the middle of the run (not at the spring or the mouth).
    const nf = R.fords[0] + rng.nextInt(R.fords[1] - R.fords[0] + 1);
    const np = R.pools[0] + rng.nextInt(R.pools[1] - R.pools[0] + 1);
    const fords: number[] = [], pools: number[] = [];
    for (let n = 0; n < nf; n++) fords.push(Math.trunc((L * (2 + n * 6 + rng.nextInt(3))) / (6 * nf + 4)));
    for (let n = 0; n < np; n++) pools.push(Math.trunc((L * (5 + n * 6 + rng.nextInt(3))) / (6 * np + 6)));
    // Water surface: the normal depth over the bed, never rising downstream; fords raise the bed, pools deepen it.
    const surface: number[] = [];
    let sPrev = bed[0] + R.depthCm;
    for (let n = 0; n < L; n++) {
      const s = Math.min(sPrev, bed[n] + R.depthCm);
      surface.push(s);
      sPrev = s;
    }
    const near = (list: number[], n: number, w: number): number => {
      let best = w + 1;
      for (const x of list) best = Math.min(best, Math.abs(x - n));
      return best;
    };
    for (let n = 0; n < L; n++) {
      if (near(fords, n, 2) <= 1) bed[n] = Math.max(bed[n], surface[n] - R.fordCm);
      if (near(pools, n, 2) <= 1) bed[n] = Math.min(bed[n], surface[n] - R.poolCm);
    }
    // Carve: every point near the line goes down to the channel (bed in the middle, banks at the edge) and the
    // valley sides ease up to the land beyond. Each point takes the lowest target of the line points near it.
    const reach = halfW + R.valleyCells;
    const target = new Map<number, number>();
    const fordW = halfW + 1;
    // Each point's nearest line point (the channel follows it, so the bed never drops below that point's water).
    const nearest = new Map<number, number>(), nearD = new Map<number, number>();
    for (let n = 0; n < L; n++) {
      const k0 = path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
      for (let dj = -reach; dj <= reach; dj++)
        for (let di = -reach; di <= reach; di++) {
          const q2 = di * di + dj * dj;
          const i = i0 + di, j = j0 + dj;
          if (q2 > reach * reach || i < 1 || j < 1 || i > N - 1 || j > N - 1) continue;
          const k = pointIndex(i, j);
          const d = nearD.get(k);
          if (d === undefined || q2 < d) { nearD.set(k, q2); nearest.set(k, n); }
        }
    }
    for (let n = 0; n < L; n++) {
      const k0 = path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
      const ford = near(fords, n, 2) <= 1;
      const w = ford ? fordW : halfW;
      for (let dj = -reach; dj <= reach; dj++)
        for (let di = -reach; di <= reach; di++) {
          const q2 = di * di + dj * dj;
          if (q2 > reach * reach) continue;
          const i = i0 + di, j = j0 + dj;
          if (i < 1 || j < 1 || i > N - 1 || j > N - 1) continue;
          const k = pointIndex(i, j);
          // Only from this point's own nearest line point (a downstream point's lower water must not cut it).
          if (nearest.get(k) !== n) continue;
          let t: number;
          if (q2 <= w * w) {
            // Across the channel: bed in the middle rising to just under the water at the banks (a dish).
            const fr = Math.trunc(((w * w - q2) * 1024) / Math.max(1, w * w));
            t = surface[n] - Math.trunc(((surface[n] - bed[n]) * fr) / 1024) - 10;
            if (ford) t = Math.max(t, bed[n]);
          } else {
            // Valley side: from the bank top up to the ground, eased out.
            const a = Math.trunc(((q2 - w * w) * 1024) / (reach * reach - w * w));
            const e = 1024 - Math.trunc(((1024 - a) * (1024 - a)) / 1024);
            const top = surface[n] + R.bankCm;
            t = hs[k] > top ? top + Math.trunc(((hs[k] - top) * e) / 1024) : hs[k];
          }
          const had = target.get(k);
          if (had === undefined || t < had) target.set(k, t);
        }
    }
    for (const [k, t] of target) if (hs[k] > t) hs[k] = t;
    // Fords: the bed is raised to the ford level across the whole width (gravel bar), wherever the cut went deeper.
    for (let n = 0; n < L; n++) {
      if (near(fords, n, 2) > 1) continue;
      const k0 = path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
      for (let dj = -fordW; dj <= fordW; dj++)
        for (let di = -fordW; di <= fordW; di++) {
          if (di * di + dj * dj > fordW * fordW) continue;
          const k = pointIndex(i0 + di, j0 + dj);
          if (nearest.get(k) !== n) continue;
          if (hs[k] < surface[n] - R.fordCm) hs[k] = surface[n] - R.fordCm;
        }
    }
    rivers.push({ face: c.f, path, surface, halfW, fords, pools, points: [] });
    riverStats.kept++;
  }
  for (let n = 0; n < rivers.length; n++) paintRiver(lakes, heights, rivers[n], RIVER_OWNER + n);
  return rivers;
}

/**
 * Lays a river's water level onto the points of its channel (each the surface of its nearest line point) and a
 * one-cell band beyond; points at or below sea level are left to the sea.
 */
function paintRiver(lakes: LakeSet, heights: Int32Array[], r: River, id: number): void {
  const lv = lakes.level[r.face], ow = lakes.owner[r.face];
  const hs = heights[r.face];
  const w = r.halfW + 1;
  const best = new Map<number, number>();
  const dist = new Map<number, number>();
  for (let n = 0; n < r.path.length; n++) {
    const k0 = r.path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
    for (let dj = -w; dj <= w; dj++)
      for (let di = -w; di <= w; di++) {
        const q2 = di * di + dj * dj;
        if (q2 > w * w) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i > N || j > N) continue;
        const k = pointIndex(i, j);
        const d = dist.get(k);
        if (d === undefined || q2 < d || (q2 === d && r.surface[n] < (best.get(k) as number))) {
          dist.set(k, q2);
          best.set(k, r.surface[n]);
        }
      }
  }
  const pts: number[] = [];
  for (const [k, s] of best) {
    if (s <= 0 || hs[k] <= 0) continue;
    if (ow[k] !== 0 && ow[k] !== id) continue;
    // Only points in the water or right beside it (not valley sides far above it).
    if (hs[k] > s + 25) continue;
    lv[k] = s;
    ow[k] = id;
    pts.push(k);
    lakes.changed.push(r.face * FACE_POINTS + k);
  }
  pts.sort((a, b) => a - b);
  r.points = pts;
}

/** A river's checksum part. */
export function riverChecksum(rivers: readonly River[]): number {
  let h = 0x811c9dc5;
  for (const r of rivers) {
    h = Math.imul(h ^ r.face, 0x01000193);
    for (let n = 0; n < r.path.length; n++) h = Math.imul(h ^ r.path[n] ^ (r.surface[n] << 12), 0x01000193);
  }
  return h >>> 0;
}
