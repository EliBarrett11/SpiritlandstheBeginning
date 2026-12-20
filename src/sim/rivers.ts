import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';
import type { LakeSet } from './lakes';

/**
 * Steps 66-67: rivers. Each runs from a spring high on the hills down a carved valley to the sea, 100-250 m long and
 * 8-16 m wide. The water stands at its own height along the way (LakeSet.level, as the hill lakes do), always below
 * both bank tops. The channel is round and deep (drowning in the middle); 2-3 fords are wide gravel bars ankle-deep,
 * the only places to cross. Where the river meets the sea its water is the sea's. Integer-only and deterministic.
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
  /** The river ends at the first line point lower than this, cm (low beach flats are the sea's). */
  shoreCm: 30,
  /** Rivers this many cells apart at least. */
  spacingCells: 14,
  /** The water surface stands at least this far below the ground on the line, cm. */
  cutCm: 100,
  /** Water depth in the middle of the channel: normal (over a man's head), fords and pools, cm. */
  depthCm: 180,
  fordCm: 25,
  poolCm: 260,
  /** Near the spring the river starts shallow and deepens over this many line points. */
  springCells: 4,
  springDepthCm: 60,
  /** Fords and pools per river; a ford is this many line points either side of its middle. */
  fords: [2, 3] as const,
  pools: [1, 2] as const,
  fordHalfLen: 1,
  /** The water's half width is halfW cells plus this (1/256 cell). */
  channelPad: 154,
  /** The valley sides ease up to the land over this many cells past the banks. */
  valleyCells: 6,
  /** A line that would need a cut deeper than this anywhere (a trench through a ridge) is not used, cm. */
  maxCutCm: 1000,
  /** The mouth: this many last line points, which may cut deeper. */
  mouthCells: 5,
  /** The water eases down to sea level over this many last line points. */
  mouthRamp: 8,
  /** The bank tops stand this far above the water (on both sides, all the way), cm. */
  bankCm: 90,
  /** Where the land beside the river is lower than that, a levee is built up by at most this much, cm. */
  leveeCm: 150,
  /** Step 68: a waterfall: the ground along the line drops this much (cm) over one or two steps, each at least
   *  fallStepCm; falls at least fallGap points apart; its lip holds the top level lipT/1024 of the way to the next
   *  point; a plunge pool plungeCm deep for plungeCells points below its foot. */
  fallCm: 300,
  /** Tries spent looking for a river with a waterfall first. */
  fallTries: 600,
  fallStepCm: 120,
  fallGap: 6,
  lipT: 560,
  plungeCm: 320,
  plungeCells: 2,
  /** The spray at a waterfall's foot hides people within this many cells (about 9 m). */
  mistCells: 3,
  /** Ticks after an attack that someone in the spray stays seen. */
  mistRevealTicks: 50,
  /** Smoothing the water along the line may lift it this much at most (from the bank-safe level), cm. */
  smoothSlackCm: 20,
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
  /** Step 68: waterfalls, where the river drops over a cliff (lip and foot are indices into path). */
  readonly falls: Waterfall[];
  /** Points holding the river's level (water and a one-cell shore band). */
  points: number[];
}

/** Step 68: a waterfall: the river leaves its lip (path index) at top and lands at its foot at bottom (cm). */
export interface Waterfall {
  readonly lip: number;
  readonly foot: number;
  readonly top: number;
  readonly bottom: number;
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
export function carveRivers(heights: Int32Array[], seed: number, villages: readonly CubePoint[], lakes: LakeSet, keepOut: readonly { face: number; ci: number; cj: number; r: number }[] = []): River[] {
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
    keepOut.some((o) => o.face === f && ((k % S) - o.ci) ** 2 + (((k / S) | 0) - o.cj) ** 2 <= o.r * o.r) ||
    lakes.list.some((l) => {
      if (l.face !== f) return false;
      const di = (k % S) - l.ci, dj = ((k / S) | 0) - l.cj, r = l.rCells + (l.clearCells ?? R.lakeCells);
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
  const fields: RiverField[] = [];
  const minSteps = Math.trunc((R.lengthM[0] * 100) / 330), maxSteps = Math.trunc((R.lengthM[1] * 100) / 302);
  riverStats.tried = 0;
  riverStats.kept = 0;
  const later: { f: number; k: number }[] = [];
  for (let tries = 0; tries < 120 + RIVERS.fallTries && rivers.length < want && cands.length; tries++) {
    // Step 68: the first tries look for a river with a waterfall, until the planet has one.
    const needFall = tries < RIVERS.fallTries && !rivers.some((r) => r.falls.length > 0);
    const pick = cands[rng.nextInt(cands.length)];
    // (Good rivers passed over while looking for a waterfall are taken first afterwards.)
    const c = !needFall && later.length ? (later.shift() as { f: number; k: number }) : pick;
    riverStats.tried++;
    const hs = heights[c.f];
    const run = runoff(hs, c.k, maxSteps);
    if (!run) continue;
    // The river ends where it meets the shore (low beach flats on the way are the sea's, not a long lagoon).
    let end = run.length - 1;
    for (let n = 0; n < run.length; n++) if (hs[run[n]] < R.shoreCm) { end = n; break; }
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
    // Water surface: below the lowest ground beside the line by the bank height (so both banks stand clear of the
    // water the whole way), never rising downstream, then smoothed along the line (no stair-step falls).
    const L = path.length;
    const ring = halfW + 2;
    // Step 68: waterfalls. Where the ground along the line drops off a cliff (fallCm or more over one or two steep
    // steps), the river keeps its level to the lip and falls to the land below: no smoothing across it, and the
    // cliff below the lip doesn't count as a low bank for the water above it.
    const lips: number[] = [], feet: number[] = [];
    for (let n = R.springCells; n < L - R.mouthRamp - 3; n++) {
      if (feet.length && n < feet[feet.length - 1] + R.fallGap) continue;
      const g0 = hs[path[n]];
      for (let j = 1; j <= 2; j++) {
        let steep = true;
        for (let m = 0; m < j; m++) if (hs[path[n + m]] - hs[path[n + m + 1]] < R.fallStepCm) steep = false;
        if (steep && g0 - hs[path[n + j]] >= R.fallCm) {
          lips.push(n);
          feet.push(n + j);
          break;
        }
      }
    }
    const lipNear = (n: number): number => {
      for (let q = 0; q < lips.length; q++) if (n <= lips[q] && n >= lips[q] - ring - 1) return lips[q];
      return -1;
    };
    const s0: number[] = [];
    let sPrev = 1 << 30;
    for (let n = 0; n < L; n++) {
      const k0 = path[n], i0 = k0 % S, j0 = (k0 / S) | 0;
      let lo = hs[k0];
      for (let dj = -ring; dj <= ring; dj++)
        for (let di = -ring; di <= ring; di++) {
          const i = i0 + di, j = j0 + dj;
          if (di * di + dj * dj > ring * ring || i < 0 || j < 0 || i > N || j > N) continue;
          const h = hs[pointIndex(i, j)];
          // The sea beside the mouth doesn't count: there the river runs out into it.
          if (h <= 0) continue;
          // (Above a waterfall, the land below the cliff isn't a bank.)
          const lp = lipNear(n);
          if (lp >= 0 && h < hs[path[lp]] - R.fallCm + R.fallStepCm) continue;
          lo = Math.min(lo, h);
        }
      sPrev = Math.min(sPrev, lo - R.bankCm + R.leveeCm, hs[k0] - R.cutCm);
      s0.push(sPrev);
    }
    // Smoothed within each stretch between waterfalls.
    const surface: number[] = [];
    for (let n = 0, sec = 0; n < L; n++) {
      while (sec < lips.length && n > lips[sec]) sec++;
      const a = sec > 0 ? lips[sec - 1] + 1 : 0, b = sec < lips.length ? lips[sec] : L - 1;
      let sum = 0;
      for (let m = n - 3; m <= n + 3; m++) sum += s0[Math.max(a, Math.min(b, m))];
      surface.push(Math.min(Math.trunc(sum / 7), s0[n] + R.smoothSlackCm));
    }
    // A fall over two steps: its middle point is the cliff face, at the foot's level.
    for (let q = 0; q < lips.length; q++) for (let m = lips[q] + 1; m < feet[q]; m++) surface[m] = surface[feet[q]];
    // Keep only real falls (the water itself drops fallCm or more); smaller ones are rapids.
    const falls: Waterfall[] = [];
    for (let q = 0; q < lips.length; q++)
      if (surface[lips[q]] - surface[feet[q]] >= R.fallCm - R.fallStepCm && surface[feet[q]] > 0)
        falls.push({ lip: lips[q], foot: feet[q], top: surface[lips[q]], bottom: surface[feet[q]] });
    if (needFall && !falls.length) {
      if (!later.includes(c)) later.push(c);
      continue;
    }
    // Segment n's water: a waterfall's lip segment keeps the top level most of the way, then drops.
    const fallSeg = new Uint8Array(L);
    for (const f of falls) for (let m = f.lip; m < f.foot; m++) fallSeg[m] = m === f.lip ? 1 : 2;
    const surfAt = (n: number, t: number): number => {
      const n1 = Math.min(L - 1, n + 1);
      if (fallSeg[n] === 1) return t < R.lipT ? surface[n] : surface[n1];
      if (fallSeg[n] === 2) return surface[n1];
      return lerp(surface[n], surface[n1], t);
    };
    // The mouth: the water eases down to the sea's level over the last points (no step down into the sea; the
    // channel stays deep under it, so the mouth is no crossing either).
    const m0 = Math.max(0, L - 1 - R.mouthRamp);
    for (let n = m0; n < L; n++) surface[n] = Math.min(surface[n], Math.trunc((Math.max(0, surface[m0]) * (L - 1 - n)) / Math.max(1, L - 1 - m0)));
    // Fords and pools at spread-out places along the middle of the run (not at the spring or the mouth).
    const nf = R.fords[0] + rng.nextInt(R.fords[1] - R.fords[0] + 1);
    const np = R.pools[0] + rng.nextInt(R.pools[1] - R.pools[0] + 1);
    const fords: number[] = [], pools: number[] = [];
    for (let n = 0; n < nf; n++) fords.push(Math.trunc((L * (2 + n * 6 + rng.nextInt(3))) / (6 * nf + 4)));
    for (let n = 0; n < np; n++) pools.push(Math.trunc((L * (5 + n * 6 + rng.nextInt(3))) / (6 * np + 6)));
    // (No ford at a waterfall: one there moves just below its plunge pool, or above the lip.)
    for (let q = 0; q < fords.length; q++)
      for (const f of falls) {
        if (fords[q] < f.lip - R.fordHalfLen - 1 || fords[q] > f.foot + R.plungeCells + R.fordHalfLen + 1) continue;
        const below = f.foot + R.plungeCells + R.fordHalfLen + 2;
        fords[q] = below < L - R.mouthRamp - 2 ? below : Math.max(R.springCells + 1, f.lip - R.fordHalfLen - 2);
      }
    const near = (list: number[], n: number): number => {
      let best = 1 << 20;
      for (const x of list) best = Math.min(best, Math.abs(x - n));
      return best;
    };
    // Depth in the middle of the channel at each line point, and how flat its bed is across (fords are flat bars).
    const depth: number[] = [], flat: number[] = [];
    for (let n = 0; n < L; n++) {
      let d = R.depthCm;
      if (n < R.springCells) d = R.springDepthCm + Math.trunc(((R.depthCm - R.springDepthCm) * n) / R.springCells);
      let fl = 0;
      if (near(pools, n) <= 1) d = R.poolCm;
      if (near(fords, n) <= R.fordHalfLen) { d = R.fordCm; fl = 1024; }
      // A deep plunge pool where a waterfall lands (no ford there).
      for (const f of falls) if (n >= f.foot && n <= f.foot + R.plungeCells) { d = R.plungeCm; fl = 0; }
      depth.push(d);
      flat.push(fl);
    }
    let deepest = 0;
    // (The last few points are the mouth, which may cut through a low coastal bluff.)
    for (let n = 0; n < L - Math.max(R.mouthCells, R.mouthRamp); n++) deepest = Math.max(deepest, hs[path[n]] - (surface[n] - depth[n]));
    if (deepest > R.maxCutCm) continue;
    // Carve: every point near the line takes the cross-section of its nearest place on the (smoothed) line: a round
    // bed under the water, a short bank up to the bank top, then the valley side easing out to the land.
    const field = riverField(path, halfW);
    const W2 = channelW2(halfW);
    const reach2 = sq256(halfW * 256 + R.channelPad + 256 + R.valleyCells * 256);
    const bank2 = sq256(halfW * 256 + R.channelPad + 256);
    for (const k of field.keys) {
      const d2 = field.d2[k];
      if (d2 > reach2) continue;
      const n = field.seg[k], t = field.t[k];
      const n1 = Math.min(L - 1, n + 1);
      const s = surfAt(n, t);
      const dep = fallSeg[n] === 1 && t < R.lipT ? depth[n] : fallSeg[n] ? depth[n1] : lerp(depth[n], depth[n1], t);
      const fl = lerp(flat[n], flat[n1], t);
      let target: number;
      if (d2 <= W2) {
        // Across the channel: f = (distance / half width)^2; a U shape (flat-ish middle, rounded sides).
        const f = Math.trunc((d2 * 1024) / W2);
        const u = 1024 - Math.trunc((f + Math.trunc((f * f) / 1024)) / 2);
        const prof = u + Math.trunc(((1024 - u) * fl) / 1024);
        target = s - Math.trunc((dep * prof) / 1024);
      } else if (d2 <= bank2) {
        // The bank: from the water's edge up to the bank top within one cell.
        const edge = s - Math.trunc((dep * fl) / 1024);
        const a = Math.trunc(((d2 - W2) * 1024) / Math.max(1, bank2 - W2));
        target = edge + Math.trunc(((s + R.bankCm - edge) * a) / 1024);
      } else {
        const a = Math.trunc(((d2 - bank2) * 1024) / Math.max(1, reach2 - bank2));
        const e = 1024 - Math.trunc(((1024 - a) * (1024 - a)) / 1024);
        const top = s + R.bankCm;
        // Higher land eases down to the bank top; lower land (a hillside river) gets a levee shoulder easing out.
        target = hs[k] > top ? top + Math.trunc(((hs[k] - top) * e) / 1024) : top - Math.trunc(((top - hs[k]) * e) / 1024);
      }
      // (No levee is built out into the sea.)
      if (hs[k] > target || hs[k] > 0) hs[k] = target;
    }
    rivers.push({ face: c.f, path, surface, halfW, fords, pools, falls, points: [] });
    fields.push(field);
    riverStats.kept++;
  }
  for (let n = 0; n < rivers.length; n++) paintRiver(lakes, heights, rivers[n], fields[n], RIVER_OWNER + n);
  return rivers;
}

const sq256 = (v: number): number => v * v;
const lerp = (a: number, b: number, t: number): number => a + Math.trunc(((b - a) * t) / 1024);
/** The water's half width squared, in (1/256 cell)^2. */
const channelW2 = (halfW: number): number => sq256(halfW * 256 + RIVERS.channelPad);

/** For every point near a river: squared distance to its smoothed line (1/256 cell units), segment and place on it. */
interface RiverField {
  keys: number[];
  d2: Int32Array;
  seg: Int32Array;
  t: Int32Array;
}

/**
 * The distance field of a river line. The line runs through the path points smoothed with their neighbours (a gentle
 * curve, not grid zig-zags); each nearby point keeps its nearest segment.
 */
function riverField(path: number[], halfW: number): RiverField {
  const L = path.length;
  const cx: number[] = [], cy: number[] = [];
  for (let n = 0; n < L; n++) {
    // Weights 1-2-1: rounds the grid corners off but stays within half a cell of the path points.
    const a = path[Math.max(0, n - 1)], b = path[n], c = path[Math.min(L - 1, n + 1)];
    cx.push(((a % S) + 2 * (b % S) + (c % S)) * 64);
    cy.push((((a / S) | 0) + 2 * ((b / S) | 0) + ((c / S) | 0)) * 64);
  }
  const reach = halfW + RIVERS.valleyCells + 3;
  const out: RiverField = {
    keys: [],
    d2: new Int32Array(FACE_POINTS).fill(0x7fffffff),
    seg: new Int32Array(FACE_POINTS),
    t: new Int32Array(FACE_POINTS),
  };
  for (let n = 0; n < Math.max(1, L - 1); n++) {
    const n1 = Math.min(L - 1, n + 1);
    const ax = cx[n], ay = cy[n], dx = cx[n1] - ax, dy = cy[n1] - ay;
    const len2 = dx * dx + dy * dy;
    const i0 = Math.max(1, Math.trunc(Math.min(ax, ax + dx) / 256) - reach);
    const i1 = Math.min(N - 1, Math.trunc(Math.max(ax, ax + dx) / 256) + reach + 1);
    const j0 = Math.max(1, Math.trunc(Math.min(ay, ay + dy) / 256) - reach);
    const j1 = Math.min(N - 1, Math.trunc(Math.max(ay, ay + dy) / 256) + reach + 1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = i * 256 - ax, py = j * 256 - ay;
        let t = len2 > 0 ? Math.trunc(((px * dx + py * dy) * 1024) / len2) : 0;
        t = Math.max(0, Math.min(1024, t));
        const ex = px - Math.trunc((dx * t) / 1024), ey = py - Math.trunc((dy * t) / 1024);
        const d2 = ex * ex + ey * ey;
        if (d2 > reach * reach * 65536) continue;
        const k = pointIndex(i, j);
        if (out.d2[k] === 0x7fffffff) out.keys.push(k);
        if (d2 < out.d2[k]) {
          out.d2[k] = d2;
          out.seg[k] = n;
          out.t[k] = t;
        }
      }
  }
  out.keys.sort((a, b) => a - b);
  return out;
}

/**
 * Lays a river's water level onto the points of its channel (the surface at each point's nearest place on the line)
 * and a band to the bank top. Where the river surface is at or below the sea's, the sea has it.
 */
function paintRiver(lakes: LakeSet, heights: Int32Array[], r: River, field: RiverField, id: number): void {
  const lv = lakes.level[r.face], ow = lakes.owner[r.face];
  const hs = heights[r.face];
  const band2 = sq256(r.halfW * 256 + RIVERS.channelPad + 256);
  const pts: number[] = [];
  for (const k of field.keys) {
    if (field.d2[k] > band2) continue;
    const n = field.seg[k];
    const s = riverSurfaceAt(r, n, field.t[k]);
    if (s <= 0) continue;
    if (ow[k] !== 0 && ow[k] !== id) continue;
    // Only points in the water or right beside it (not the bank tops).
    if (hs[k] > s + 25) continue;
    lv[k] = s;
    ow[k] = id;
    pts.push(k);
    lakes.changed.push(r.face * FACE_POINTS + k);
  }
  // Where the river drops fast (rapids), upstream water can sit beside the lower bank of the next stretch: such
  // water is brought down to that land, so it never hangs over dry ground beside it.
  const held = new Set(pts);
  // (Not at a waterfall's lip: there the water does pour over the edge, drawn as the falling sheet.)
  const atFall = (k: number): boolean => r.falls.some((f) => field.seg[k] >= f.lip - 1 && field.seg[k] < f.foot);
  for (let pass = 0; pass < 3; pass++)
    for (const k of pts) {
      if (atFall(k)) continue;
      const i = k % S, j = (k / S) | 0;
      let cap = lv[k];
      for (let q4 = 0; q4 < 4; q4++) {
        const ii = i + (q4 === 0 ? 1 : q4 === 1 ? -1 : 0), jj = j + (q4 === 2 ? 1 : q4 === 3 ? -1 : 0);
        if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
        const q = pointIndex(ii, jj);
        if (held.has(q) || hs[q] <= 0 || ow[q] !== 0) continue;
        cap = Math.min(cap, hs[q] + 5);
      }
      lv[k] = cap;
    }
  r.points = pts;
}
/** The river's water level at line segment n, t/1024 of the way along (a waterfall's lip holds, then drops). */
export function riverSurfaceAt(r: River, n: number, t: number): number {
  const L = r.path.length, n1 = Math.min(L - 1, n + 1);
  for (const f of r.falls) {
    if (n === f.lip) return t < RIVERS.lipT ? r.surface[n] : r.surface[n1];
    if (n > f.lip && n < f.foot) return r.surface[n1];
  }
  return lerp(r.surface[n], r.surface[n1], t);
}

/**
 * Step 68: the points in a waterfall's spray (within mistCells of where it lands, bigger falls a little wider):
 * people standing there are hidden from their enemies, as under a Mist Veil, until they attack.
 */
export function mistPoints(rivers: readonly River[]): { face: number; k: number }[] {
  const out: { face: number; k: number }[] = [];
  for (const r of rivers)
    for (const f of r.falls) {
      const k0 = r.path[f.foot], i0 = k0 % S, j0 = (k0 / S) | 0;
      const rr = RIVERS.mistCells + (f.top - f.bottom >= 800 ? 1 : 0);
      for (let dj = -rr; dj <= rr; dj++)
        for (let di = -rr; di <= rr; di++) {
          const i = i0 + di, j = j0 + dj;
          if (di * di + dj * dj > rr * rr || i < 0 || j < 0 || i > N || j > N) continue;
          out.push({ face: r.face, k: pointIndex(i, j) });
        }
    }
  return out;
}

/** A river's checksum part. */
export function riverChecksum(rivers: readonly River[]): number {
  let h = 0x811c9dc5;
  for (const r of rivers) {
    h = Math.imul(h ^ r.face, 0x01000193);
    for (let n = 0; n < r.path.length; n++) h = Math.imul(h ^ r.path[n] ^ (r.surface[n] << 12), 0x01000193);
    for (const f of r.falls) h = Math.imul(h ^ f.lip ^ (f.foot << 8), 0x01000193);
  }
  return h >>> 0;
}
