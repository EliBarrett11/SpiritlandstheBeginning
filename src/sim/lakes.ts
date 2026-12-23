import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';

/**
 * Step 65: hill lakes. Tarns and crater lakes sitting in hollows above the sea. Each lake has its own water level
 * (cm above sea level): the hollow fills up to the lowest point of its rim. Wading and drowning go by the depth below
 * that level (Terrain.wet), so a lake has a shallow edge and a deep middle. Canoes never reach them (they float only on
 * the sea). The water follows the land: when a spell moves the ground the lake works out its new level and rises or
 * drains to it over a few seconds; a rim cut down to the sea empties it. Integer-only and deterministic.
 */
export const LAKES = {
  /** How many lakes a planet tries for (fewer if the land has no room). */
  count: [1, 3] as const,
  /** Bowl radius, metres (30-70 m across). */
  radiusM: [15, 35] as const,
  /** Bowl depth below the shore, cm. */
  depthCm: [300, 550] as const,
  /** Ground the lake may sit on, cm (hills, not beaches or peaks). */
  groundCm: [600, 4000] as const,
  /** Clear of village sites by this much past the lake's own radius, metres (fair starts). */
  villageM: 75,
  /** Lakes this far apart at least (between rims), metres. */
  spacingM: 60,
  /** Rim spread allowed round a site (highest minus lowest ring point), cm: lakes go on fairly level ground. */
  rimSpreadCm: 1600,
  /** The bowl's edge sits this far below the lowest rim point, cm (a shallow wading edge). */
  edgeCm: 40,
  /** The lake bottom stays at least this far above the sea, cm. */
  bottomCm: 150,
  /** The water stops this far below the rim, cm. */
  marginCm: 10,
  /** Bank width past the bowl, grid cells, and how far its foot stands above the bowl's edge, cm. */
  bankCells: 5,
  bankLipCm: 90,
  /** Grid cells past the bowl the level search may look (the hollow can be wider than the bowl). */
  regionPad: 10,
  /** Keep the bowl only if the water covers at least this share of it, per cent. */
  minFillPct: 40,
  /** A lake needs at least this many wading points (water 90 cm deep or less). */
  shallowMin: 6,
  /** Lakes keep this many grid cells clear of the face edges. */
  edgeCells: 12,
  /** Level change per tick: at least minStepCm, else the gap / settleTicks (about 2-4 s to settle). */
  minStepCm: 4,
  settleTicks: 20,
};

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);

export interface Lake {
  readonly face: number;
  /** Bowl centre (grid point index on the face). */
  readonly ci: number;
  readonly cj: number;
  /** Bowl radius and level-search radius, grid cells. */
  readonly rCells: number;
  readonly regionCells: number;
  /** Water level now and the level it is heading to, cm above sea level (0 = dry). */
  level: number;
  target: number;
  /** Point indices (on the face) that hold this lake's level: the water and a one-cell shore band. */
  points: number[];
  /** Rivers keep this many cells clear past the bowl (default RIVERS.lakeCells; the Broken Crown's rim needs more). */
  readonly clearCells?: number;
  /** Held at its level whatever the ground does (the Riven Gorge's stream). */
  readonly fixed?: boolean;
  /** Step 93: lava (the Ember Caldera's), not water: deep like water in the rules, drawn as lava. */
  readonly lava?: boolean;
}

/** A tiny binary min-heap of (height, point) pairs, ties broken by point index: deterministic order. */
class Heap {
  private h: number[] = [];
  private k: number[] = [];
  get size(): number {
    return this.h.length;
  }
  private less(a: number, b: number): boolean {
    return this.h[a] < this.h[b] || (this.h[a] === this.h[b] && this.k[a] < this.k[b]);
  }
  private swap(a: number, b: number): void {
    const th = this.h[a]; this.h[a] = this.h[b]; this.h[b] = th;
    const tk = this.k[a]; this.k[a] = this.k[b]; this.k[b] = tk;
  }
  push(h: number, k: number): void {
    this.h.push(h);
    this.k.push(k);
    let n = this.h.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (!this.less(n, p)) break;
      this.swap(n, p);
      n = p;
    }
  }
  /** Pops the lowest; returns its point (its height in lastH). */
  lastH = 0;
  pop(): number {
    const k = this.k[0];
    this.lastH = this.h[0];
    const eh = this.h.pop() as number, ek = this.k.pop() as number;
    if (this.h.length) {
      this.h[0] = eh;
      this.k[0] = ek;
      let n = 0;
      for (;;) {
        const l = n * 2 + 1, r = l + 1;
        let m = n;
        if (l < this.h.length && this.less(l, m)) m = l;
        if (r < this.h.length && this.less(r, m)) m = r;
        if (m === n) break;
        this.swap(n, m);
        n = m;
      }
    }
    return k;
  }
}

/** The 6 mesh neighbours of a point on a face (4 grid steps and the mesh diagonal), -1 off the face. */
function neighbours(k: number, out: number[]): void {
  const i = k % S, j = (k / S) | 0;
  out[0] = i > 0 ? k - 1 : -1;
  out[1] = i < N ? k + 1 : -1;
  out[2] = j > 0 ? k - S : -1;
  out[3] = j < N ? k + S : -1;
  out[4] = i > 0 && j > 0 ? k - S - 1 : -1;
  out[5] = i < N && j < N ? k + S + 1 : -1;
}

const inRegion = (lake: Lake, k: number): boolean => {
  const di = (k % S) - lake.ci, dj = ((k / S) | 0) - lake.cj;
  return di * di + dj * dj <= lake.regionCells * lake.regionCells;
};

/** The lowest point of the bowl (on the face), ties to the lowest index. */
function bottomOf(hs: Int32Array, lake: Lake): number {
  let best = -1;
  const r = lake.rCells;
  for (let dj = -r; dj <= r; dj++)
    for (let di = -r; di <= r; di++) {
      if (di * di + dj * dj > r * r) continue;
      const k = pointIndex(lake.ci + di, lake.cj + dj);
      if (best < 0 || hs[k] < hs[best]) best = k;
    }
  return best;
}

/**
 * Fill and spill: floods the hollow from its lowest point, always taking the lowest point on the shore next; the water
 * level is the highest point taken so far. As soon as the next point is lower than that, the water has topped the rim
 * and would run away: that rim is the level. Reaching the sea or the edge of the search area also ends it there.
 * Returns the lake's resting level, cm (0: no lake holds here).
 */
export function restingLevel(hs: Int32Array, lake: Lake): number {
  const bottom = bottomOf(hs, lake);
  const hb = hs[bottom];
  if (hb <= 0) return 0;
  const seen = new Uint8Array(FACE_POINTS);
  const heap = new Heap();
  const nb = [0, 0, 0, 0, 0, 0];
  heap.push(hb, bottom);
  seen[bottom] = 1;
  let level = hb;
  while (heap.size) {
    const k = heap.pop();
    const h = heap.lastH;
    if (h < level || h <= 0 || !inRegion(lake, k)) break;
    level = h;
    neighbours(k, nb);
    for (const q of nb) {
      if (q < 0 || seen[q]) continue;
      seen[q] = 1;
      heap.push(hs[q], q);
    }
  }
  level -= LAKES.marginCm;
  return level - hb >= 30 ? level : 0;
}

/** The lake's water points at a level: joined to its bottom, below the level, inside the search area. */
function waterPoints(hs: Int32Array, lake: Lake, level: number): number[] {
  const out: number[] = [];
  if (level <= 0) return out;
  const bottom = bottomOf(hs, lake);
  if (hs[bottom] >= level) return out;
  const seen = new Uint8Array(FACE_POINTS);
  const stack = [bottom];
  seen[bottom] = 1;
  const nb = [0, 0, 0, 0, 0, 0];
  while (stack.length) {
    const k = stack.pop() as number;
    out.push(k);
    neighbours(k, nb);
    for (const q of nb) {
      if (q < 0 || seen[q] || hs[q] >= level || !inRegion(lake, q)) continue;
      seen[q] = 1;
      stack.push(q);
    }
  }
  return out;
}

/** Every planet's hill lakes, and the water level of each grid point they cover. */
export class LakeSet {
  readonly list: Lake[];
  /** Per face: the lake level (cm) at water and shore-band points, 0 elsewhere. */
  readonly level: Int32Array[];
  /** Per face: which lake (1-based) holds the level, 0 for none. */
  readonly owner: Uint8Array[];
  /** Points (face * FACE_POINTS + k) whose water changed since the walkers last looked (Units clears it). */
  readonly changed: number[] = [];
  /** The ground version the targets were last worked out for. */
  private seenVersion = -1;

  constructor(list: Lake[] = []) {
    this.list = list;
    this.level = [];
    this.owner = [];
    for (let f = 0; f < 6; f++) {
      this.level.push(new Int32Array(FACE_POINTS));
      this.owner.push(new Uint8Array(FACE_POINTS));
    }
  }

  /** Whether the point is under a lake's water (not just its shore band). */
  under(face: number, k: number, h: number): boolean {
    const l = this.level[face][k];
    return l > 0 && h < l;
  }

  /** Lays one lake's level onto its water points and a one-cell shore band round them. */
  paint(heights: Int32Array[], n: number): void {
    const lake = this.list[n];
    const lv = this.level[lake.face], ow = this.owner[lake.face];
    const base = lake.face * FACE_POINTS;
    for (const k of lake.points) if (ow[k] === n + 1) { lv[k] = 0; ow[k] = 0; this.changed.push(base + k); }
    const hs = heights[lake.face];
    const pts = waterPoints(hs, lake, lake.level);
    const band: number[] = [];
    const mark = new Uint8Array(FACE_POINTS);
    for (const k of pts) mark[k] = 1;
    const nb = [0, 0, 0, 0, 0, 0];
    for (const k of pts) {
      neighbours(k, nb);
      for (const q of nb) if (q >= 0 && !mark[q]) { mark[q] = 1; band.push(q); }
    }
    lake.points = pts.concat(band);
    for (const k of lake.points) {
      if (ow[k] !== 0 && ow[k] !== n + 1) continue;
      lv[k] = lake.level;
      ow[k] = n + 1;
      this.changed.push(base + k);
    }
  }

  /** Works out every lake's resting level for the ground now (after a spell or building moved it). */
  retarget(heights: Int32Array[], version: number): void {
    if (version === this.seenVersion) return;
    this.seenVersion = version;
    for (const lake of this.list) lake.target = lake.fixed ? lake.level : restingLevel(heights[lake.face], lake);
  }

  /** One tick: each lake rises or drains a step towards its resting level. */
  step(heights: Int32Array[], version: number): void {
    this.retarget(heights, version);
    for (let n = 0; n < this.list.length; n++) {
      const lake = this.list[n];
      let goal = lake.target;
      if (goal === lake.level) continue;
      if (goal === 0) goal = heights[lake.face][bottomOf(heights[lake.face], lake)];
      const gap = goal - lake.level;
      const stepCm = Math.max(LAKES.minStepCm, Math.trunc((gap < 0 ? -gap : gap) / LAKES.settleTicks));
      lake.level = gap > 0 ? Math.min(goal, lake.level + stepCm) : Math.max(goal, lake.level - stepCm);
      if (lake.target === 0 && lake.level <= goal) lake.level = 0;
      this.paint(heights, n);
    }
  }

  checksum(): number {
    let h = 0x811c9dc5;
    for (const lake of this.list) {
      h = Math.imul(h ^ lake.level, 0x01000193);
      h = Math.imul(h ^ lake.target, 0x01000193);
      h = Math.imul(h ^ lake.points.length, 0x01000193);
    }
    return h >>> 0;
  }
}

/** Squared distance between two sphere positions. */
function d2(a: readonly number[], b: readonly number[]): number {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
}

/** Statistics of the last lake carving (for tests and the debug overlay). */
export const lakeStats = { tried: 0, kept: 0, reverted: 0 };

/**
 * Carves the planet's hill lakes into the height grid (after everything else in generateTerrain) and returns them.
 * Uses its own random stream (from the seed), so the coasts, hills, villages and terraces stay as they were.
 */
export function carveLakes(heights: Int32Array[], seed: number, villages: readonly CubePoint[], first: Lake | null = null, firstM = 0, extra: { lakes: Lake[]; m: number }[] = [], keepOut: readonly { face: number; ci: number; cj: number; r: number }[] = []): LakeSet {
  const rng = new Rng((seed ^ 0x6c616b65) | 0);
  const L = LAKES;
  const want = L.count[0] + rng.nextInt(L.count[1] - L.count[0] + 1);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  // Metres to grid cells (a face edge is a quarter of the way round the planet).
  const cells = (metres: number): number => Math.trunc((metres * 4 * N * 1000 + 3141 * PLANET_RADIUS_M) / (2 * 3141 * PLANET_RADIUS_M));
  // Candidate sites: every 3rd point away from the face edges, on hill ground, well clear of the villages.
  const cands: { f: number; i: number; j: number }[] = [];
  const E = L.edgeCells;
  for (let f = 0; f < 6; f++)
    for (let j = E; j <= N - E; j += 3)
      for (let i = E; i <= N - E; i += 3) {
        const h = heights[f][pointIndex(i, j)];
        if (h < L.groundCm[0] || h > L.groundCm[1]) continue;
        const s = spherifyInt(cubePos(f, i, j));
        const far = um(45 + L.radiusM[1] + L.villageM);
        if (vpos.some((v) => d2(v, s) < far * far)) continue;
        cands.push({ f, i, j });
      }
  const list: Lake[] = [];
  const placed: { s: number[]; r: number }[] = [];
  // Natural landmarks: the Broken Crown's crater lake comes first; the others keep clear of its rim (firstM, metres).
  if (first) {
    list.push(first);
    placed.push({ s: spherifyInt(cubePos(first.face, first.ci, first.cj)), r: firstM });
  }
  // The Riven Gorge's stream lakes come next (on top of the planet's own count); the others keep clear by m metres.
  let more = 0;
  for (const e of extra)
    for (const l of e.lakes) {
      list.push(l);
      placed.push({ s: spherifyInt(cubePos(l.face, l.ci, l.cj)), r: e.m });
      more++;
    }
  lakeStats.tried = 0;
  lakeStats.kept = 0;
  lakeStats.reverted = 0;
  for (let tries = 0; tries < 200 && list.length < want + more && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const rM = L.radiusM[0] + rng.nextInt(L.radiusM[1] - L.radiusM[0] + 1);
    const depth = L.depthCm[0] + rng.nextInt(L.depthCm[1] - L.depthCm[0] + 1);
    const r = Math.max(3, cells(rM));
    const pad = r + L.regionPad + L.bankCells;
    if (c.i - pad < 2 || c.j - pad < 2 || c.i + pad > N - 2 || c.j + pad > N - 2) continue;
    // (Clear of the Steaming Springs: keepOut circles, cells, past the bowl and its banks.)
    if (keepOut.some((o) => o.face === c.f && (c.i - o.ci) ** 2 + (c.j - o.cj) ** 2 < (o.r + pad) ** 2)) continue;
    const s = spherifyInt(cubePos(c.f, c.i, c.j));
    if (placed.some((p) => d2(p.s, s) < um(p.r + rM + L.spacingM) * um(p.r + rM + L.spacingM))) continue;
    const hs = heights[c.f];
    // The rim: the ring just outside the bowl. Lakes sit on fairly level ground.
    let lo = Infinity, hi = -Infinity;
    for (let dj = -r - 2; dj <= r + 2; dj++)
      for (let di = -r - 2; di <= r + 2; di++) {
        const q = di * di + dj * dj;
        if (q <= r * r || q > (r + 2) * (r + 2)) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    lakeStats.tried++;
    if (lo < L.groundCm[0] - 200 || hi - lo > L.rimSpreadCm) continue;
    // Carve the bowl: a smooth dish from the edge height down to dep in the middle (only the shelf is ever raised).
    const saved: [number, number][] = [];
    let bowl = 0;
    const carve = (edge: number, dep: number): void => {
      for (const [k, h] of saved) hs[k] = h;
      saved.length = 0;
      bowl = 0;
      // Banks: past the bowl the ground eases down to the edge over a few cells (sloping grass, not a quarry wall).
      const B = L.bankCells;
      for (let dj = -r - B; dj <= r + B; dj++)
        for (let di = -r - B; di <= r + B; di++) {
          const q = di * di + dj * dj;
          if (q <= r * r || q > (r + B) * (r + B)) continue;
          const k = pointIndex(c.i + di, c.j + dj);
          // Share of the way out across the bank, 0..1024 (squared distances keep it integer), eased out: the bank
          // rises briskly from the water's edge and rounds off into the land above (no wide flat at water level).
          const a = Math.trunc(((q - r * r) * 1024) / ((r + B) * (r + B) - r * r));
          const e = 1024 - Math.trunc(((1024 - a) * (1024 - a)) / 1024);
          const t = edge + Math.trunc(((hs[k] - edge) * e) / 1024) + L.bankLipCm;
          if (hs[k] > t) {
            saved.push([k, hs[k]]);
            hs[k] = t;
          }
        }
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          const q = di * di + dj * dj;
          if (q > r * r) continue;
          bowl++;
          const k = pointIndex(c.i + di, c.j + dj);
          // Depth share 0 at the edge, 1 in the middle, squared: a shallow wading shelf, then the deep middle.
          const fr = Math.trunc(((r * r - q) * 1024) / (r * r));
          const t = edge - Math.trunc((dep * fr * fr) / (1024 * 1024));
          // (The outer shelf is shaped either way, raised too, so every lake has a wading edge.)
          if (hs[k] > t || fr < 360) {
            saved.push([k, hs[k]]);
            hs[k] = t;
          }
        }
    };
    let edge = lo - L.edgeCm;
    const dep = Math.min(depth, edge - L.bottomCm);
    if (dep < 150) continue;
    carve(edge, dep);
    const lake: Lake = { face: c.f, ci: c.i, cj: c.j, rCells: r, regionCells: r + L.regionPad, level: 0, target: 0, points: [] };
    let lv = restingLevel(hs, lake);
    // The rim's lowest point can be a closed dip: the water then stands higher. Shape the shelf again just under it.
    if (lv > edge + L.edgeCm * 2) {
      edge = lv - L.edgeCm + L.marginCm;
      carve(edge, dep + (edge - lo + L.edgeCm));
      lv = restingLevel(hs, lake);
    }
    const wp = lv > 0 ? waterPoints(hs, lake, lv) : [];
    const wet = wp.length;
    // Step 71: every lake keeps a wading edge (a hollow that filled up a steep-sided dip had none).
    let shallow = 0;
    for (const k of wp) if (lv - hs[k] <= 90) shallow++;
    if (wet * 100 < bowl * L.minFillPct || wet > bowl * 3 || shallow < L.shallowMin) {
      for (const [k, h] of saved) hs[k] = h;
      lakeStats.reverted++;
      continue;
    }
    lake.level = lv;
    lake.target = lv;
    list.push(lake);
    placed.push({ s, r: rM });
    lakeStats.kept++;
  }
  const set = new LakeSet(list);
  for (let n = 0; n < list.length; n++) set.paint(heights, n);
  return set;
}
