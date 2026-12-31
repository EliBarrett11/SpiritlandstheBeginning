import * as THREE from 'three/webgpu';
import { WOODPILE } from '../sim/buildings';
import { ECONOMY } from '../sim/economy';
import { SITEPILE_LOGS, woodpileProgress } from './hutKit';
import { marketProgress } from './storeKit';
import type { World } from '../sim';
import { FISHING, HUNTING } from '../sim/web';
import { sourceFrame } from './sourceFrame';
import {
  CAMPFIRE, CIRCLE, DESTROYED, FACING_DIRS, HUT, HEALTH_FULL, PROGRESS_FULL, SIZE_LARGE, STAGE_STARTS, type Building, type PlaceResult,
} from '../sim/buildings';
import { TICKS_PER_SECOND } from '../sim/world';
import { hutLit } from '../sim/dayClock';
import { hutFrame, hutScale, lodgeScale } from './hutFrame';
import { BALLOON_HUT, DOCK, isStore, isKinMade, isLodge, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, TOWER, foldSpot, typeCells } from '../sim/buildings';
import { SITEPILE_T } from './buildings';
/** Step 19: in a match, a Hut's light follows the local time where it stands (seconds since midnight there). */
let hutClock: ((dir: readonly number[]) => number) | null = null;
export function setHutClock(f: ((dir: readonly number[]) => number) | null): void {
  hutClock = f;
}

export { findHutSpot, hutFrame, spawnHuts } from './hutFrame';
import type { HutTarget } from './buildings';
import { SITE_STRIDE } from './groundRules';
import { dirToFace, gridToDir, type HeightField, R } from './terrainMath';

/**
 * Where a building stands (frame, plot stretch, tribe): fixed once it is placed, so worked out once per
 * building (and again only if its plot changes, e.g. an upgrade), not every frame.
 */
interface Placed { face: number; cx16: number; cy16: number; facing: number; cells: number; type: number; dir: number[]; fwd: number[]; scale: number[]; tribe: number }
const placedCache = new Map<number, Placed>();

function placed(b: Building, villages: readonly number[][]): Placed {
  let c = placedCache.get(b.id);
  if (c && c.face === b.face && c.cx16 === b.cx16 && c.cy16 === b.cy16 && c.facing === b.facing && c.cells === b.cells.length && c.type === b.type) return c;
  const { dir, fwd } = hutFrame(b);
  // Its builders' tribe, wherever it stands (an outpost may be nearer another village); without one, the nearest village's.
  let tribe = Math.max(0, b.village), best = b.village >= 0 ? 2 : -2;
  villages.forEach((v, k) => {
    const d = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
    if (d > best) {
      best = d;
      tribe = k;
    }
  });
  c = { face: b.face, cx16: b.cx16, cy16: b.cy16, facing: b.facing, cells: b.cells.length, type: b.type, dir, fwd, scale: b.type === HUT || b.type === DOCK ? hutScale(b, R) : isLodge(b.type) || b.type === BALLOON_HUT || isStore(b.type) ? lodgeScale(b, R) : [1, 1], tribe };
  if (placedCache.size > 4096) placedCache.clear();
  placedCache.set(b.id, c);
  return c;
}

/** Where the land has sunk away under a building (Sea's Hunger), it goes down with it and leans the way the land now slopes. */
function fallen(dir: readonly number[], levelM: number, ground: (x: number, y: number, z: number) => number): { levelM: number; tip: number[] } | null {
  const h = ground(dir[0], dir[1], dir[2]), drop = levelM - h;
  if (drop < 0.4) return null;
  const k = Math.min(1, (drop - 0.4) / 0.8), s = k * k * (3 - 2 * k);
  // The slope, from the heights 2 m to either side.
  const a = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], cross = (p: readonly number[], q: readonly number[]): number[] => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  let e = cross(a, dir);
  const l = Math.hypot(e[0], e[1], e[2]);
  e = e.map((x) => x / l);
  const g = cross(dir, e), step = 2 / R, at = (v: readonly number[], q: number): number => ground(dir[0] + v[0] * q, dir[1] + v[1] * q, dir[2] + v[2] * q);
  let se = (at(e, step) - at(e, -step)) / 4, sg = (at(g, step) - at(g, -step)) / 4;
  const steep = Math.hypot(se, sg), hold = (Math.min(steep, 0.75) / Math.max(steep, 1e-6)) * s;
  se *= hold; sg *= hold;
  return { levelM: levelM - drop * s, tip: dir.map((x, i) => x - e[i] * se - g[i] * sg) };
}

/** The rules' building list as the renderer sees it (stage, damage, fire, ruin time, tribe). isNow (step 219): in sight now; others show no life. */
export function hutTargets(world: World, villages: readonly number[][], alpha: number, override?: Partial<HutTarget>, ground?: (x: number, y: number, z: number) => number, isNow: (id: number) => boolean = () => true): HutTarget[] {
  const out: HutTarget[] = [];
  // Step 9b: births in the last 3 s swing their Hut's door hanging (strongest as the newborn steps out).
  const births = world.units.births;
  let pulses: Map<number, number> | null = null;
  for (let k = births.length - 1; k >= 0; k--) {
    const age = world.tick - births[k].tick + alpha;
    if (age > 30) break;
    pulses ??= new Map();
    pulses.set(births[k].hut, Math.max(pulses.get(births[k].hut) ?? 0, Math.min(1, age / 4) * (1 - age / 30)));
  }
  for (const b of world.buildings.list) {
    const { dir, fwd, tribe, scale } = placed(b, villages);
    const ruinS = b.state === DESTROYED ? (world.tick - b.destroyedTick + alpha) / TICKS_PER_SECOND : -1;
    const fell = ground && b.type !== DOCK ? fallen(dir, b.levelCm / 100, ground) : null;
    out.push({
      key: b.id, dir, fwd, levelM: fell ? fell.levelM : b.levelCm / 100, tip: fell?.tip, out: !!fell && (fell.levelM < 0 || b.levelCm / 100 - fell.levelM > 2.5),
      size: b.size, fromSize: b.fromSize,
      progress: b.progress / PROGRESS_FULL, finished: b.progress >= PROGRESS_FULL,
      damage: (HEALTH_FULL - b.health) / 250,
      // Step 8: a Hut's fire burns while someone is home at night (the rules' clock); the Campfire and Circle are
      // round and not stretched to their plots.
      type: b.type,
      fire: b.fire / 1000, ruinS, tribe: tribe % 4, use: !isNow(b.id) || (fell && (fell.levelM < 0 || b.levelCm / 100 - fell.levelM > 2.5)) ? 0 : b.type === HUT ? (hutLit(b.id, hutClock ? Math.floor(hutClock(dir)) % 86400 : world.clock.s) ? 0.5 : 0) : 1,
      scale, pulse: (isNow(b.id) && pulses?.get(b.id)) || 0,
      ...override,
    });
    // Step 9a: the woodpile shows its logs (the rules' count).
    if (b.type === WOODPILE) {
      const t = out[out.length - 1];
      t.progress = woodpileProgress(Math.min(ECONOMY.pileShown, world.woods.pile.get(b.id) ?? 0));
      t.finished = false;
      t.use = 0;
    }
    // A Storehouse's logs, the Food at its heart and a bay of its market for each trade route (another tribe's as last seen).
    if (isStore(b.type)) {
      const t = out[out.length - 1];
      t.logs = woodpileProgress(Math.min(ECONOMY.pileShown, world.woods.pile.get(b.id) ?? 0));
      t.heart = heartOf(world, b, dir);
      if (isNow(b.id)) routesSeen.set(b.id, tradesOf(world, b));
      t.trades = routesSeen.get(b.id) ?? [];
      t.stalls = marketProgress(t.trades.length);
    }
    // Step 9b: a Hut site's logs lie in a heap beside the plot (the rules' drop point), as many as are on site.
    if (isKinMade(b) && b.state !== DESTROYED && (b.kin > 0 || b.siteWood > 0) && ground) {
      const p = sitePileAt(world, b);
      out.push({
        key: -b.id - 1, type: SITEPILE_T, dir: p, fwd, levelM: ground(p[0], p[1], p[2]), size: 0, fromSize: -1,
        progress: woodpileProgress(Math.min(SITEPILE_LOGS, b.siteWood)), finished: false, damage: 0, fire: 0, ruinS: -1,
        tribe: tribe % 4, use: 0, scale: [1, 1],
      });
    }
  }
  return out;
}

const routesSeen = new Map<number, readonly number[]>(), hearts = new Map<number, number>();
/** The kinds of food its trade routes bring it, a bay of its market for each. */
function tradesOf(world: World, b: Building): number[] {
  const F = world.units.food;
  return F.routesAt(b.id).map((r) => F.grove(F.sourceOf(r.from === b.id ? r.to : r.from))?.kind ?? 0);
}
/** The kind of the Food Source a Storehouse stands on (web.ts), also when it is a ruin. */
function heartOf(world: World, b: Building, dir: readonly number[]): number {
  let k = hearts.get(b.id);
  if (k === undefined) {
    let best = 0;
    k = 0;
    for (const g of world.units.food.groves) {
      const d = (g.p[0] * dir[0] + g.p[1] * dir[1] + g.p[2] * dir[2]) / Math.hypot(g.p[0], g.p[1], g.p[2]);
      if (d > best) { best = d; k = g.kind; }
    }
    if (hearts.size > 4096) hearts.clear();
    hearts.set(b.id, k);
  }
  return k;
}

const pileDirs = new Map<number, number[]>();
/** Step 9b: the direction of a Hut site's log heap (fixed per site). */
function sitePileAt(world: World, b: Building): number[] {
  let d = pileDirs.get(b.id);
  if (d) return d;
  const v = world.units.info(b).drop;
  const l = Math.hypot(v[0], v[1], v[2]);
  d = [v[0] / l, v[1] / l, v[2] / l];
  if (pileDirs.size > 4096) pileDirs.clear();
  pileDirs.set(b.id, d);
  return d;
}

/** The ground rules' building sites (trampled earth): one per building record. */
export function hutSites(world: World): Float32Array {
  const list = world.buildings.list;
  // Step 270: the ground is worn too where a herd or a grove stands free (a fishing ground is sand).
  const free = world.units.food.groves.filter((g) => g.kind !== FISHING && !list.some((b) => b.face === g.face && b.i === g.i && b.j === g.j));
  // Step 280: and round a Spirit Spring, so that nothing grows over its pool.
  const springs = world.units.springs.list;
  const out = new Float32Array((list.length + free.length + springs.length) * SITE_STRIDE);
  springs.forEach((s, k) => {
    const up = new THREE.Vector3(...s.p).normalize(), z = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y).normalize();
    out.set([up.x, up.y, up.z, z.x, z.y, z.z, 4.5, 4.5, (s.id * 0.6180339) % 1, 0.9], (list.length + free.length + k) * SITE_STRIDE);
  });
  free.forEach((g, k) => {
    const F = sourceFrame(world.units.graph, g);
    out.set([F.up.x, F.up.y, F.up.z, F.z.x, F.z.y, F.z.z, g.kind === HUNTING ? 5.2 : 3.8, g.kind === HUNTING ? 5.6 : 4.2, (g.id * 0.6180339) % 1, 0.85], (list.length + k) * SITE_STRIDE);
  });
  list.forEach((b, k) => {
    const { dir, fwd } = hutFrame(b);
    const large = b.size === SIZE_LARGE;
    // Step 8: the Campfire's worn ground reaches over the ring they dance on; the Circle's fills its ring.
    // Step 10a: the lodges' worn ground fills their plots.
    const [hw, hl] = b.type === CAMPFIRE ? [5.4, 5.4] : b.type === CIRCLE ? [5.2, 5.2] : b.type === WOODPILE ? [3.8, 2.9]
      : b.type === TOWER ? [2.9, 2.9]
      // Step 16a: the Dock's worn ground is its shed half only (the pier stands in the water); the Balloon Hut's fills its plot.
      : b.type === DOCK ? [3.0, 2.8] : isStore(b.type) ? [6.6, 6.6] : b.type === BALLOON_HUT ? [4.2, 4.2]
            // Step 50: the big lodges' plots are 4 x 4 cells now; the Shade's a small Hut's.
      : b.type === LODGE_SHIELD ? [6.1, 6.1] : b.type === LODGE_EMBER || b.type === LODGE_TRUTH ? [5.9, 5.9] : b.type === LODGE_SHADE ? [2.6, 3.4]
      : large ? [3.2, 6.2] : [3.0, 5.6];
    // (Elliott: the Shade lodge has a path from its door like the others.)
    const strength = 1;
    out.set([dir[0], dir[1], dir[2], fwd[0], fwd[1], fwd[2], hw, hl, (b.id * 0.6180339) % 1, strength], k * SITE_STRIDE);
  });
  return out;
}

/** World positions of each building's centre on its plot (for refreshing the ground and grass around it). */
export function hutSpots(world: World): { x: number; y: number; z: number; r: number }[] {
  return world.buildings.list.map((b) => {
    const { dir } = hutFrame(b);
    const h = R + b.levelCm / 100;
    return { x: dir[0] * h, y: dir[1] * h, z: dir[2] * h, r: 16 };
  });
}

/** The grid point nearest a world position, and its face. */
export function gridPointAt(p: THREE.Vector3): { face: number; i: number; j: number } {
  const f = dirToFace(p.x, p.y, p.z, { face: 0, s: 0, t: 0 });
  return { face: f.face, i: Math.round(f.s), j: Math.round(f.t) };
}

/** Quads the ghost can draw: a footprint's cells (a large Hut has up to 12) and the door marker. */
const GHOST_QUADS = 40;

/**
 * The placement ghost: the footprint's cells drawn on the ground, green where the plot may go, red where not,
 * and an arrow cell for the door side. Step 9b: also the selected Hut's footprint (show), and the check can be
 * the village's (canPlaceHut: the village area too). The geometry is only rewritten when the spot changes.
 */
/** Step 16a: a Dock's ghost looks this many cells round the cursor for a spot that will do; step 242: every other building's too, not so far. */
const SNAP_CELLS = 6;
const SNAP_NEAR = 2;

export class PlacementGhost {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(GHOST_QUADS * 4 * 3);
  private readonly col = new Float32Array(GHOST_QUADS * 4 * 3);
  facing = 0;
  /** Step 10a: the building being placed (its footprint: a Hut's or a lodge's 3 x 3). */
  type = HUT;
  /** Where the plot goes (step 16a: a Dock may snap to a near spot and turn; `facing` is the plot's). */
  last: { face: number; i: number; j: number; facing: number; result: PlaceResult; snapped: boolean } | null = null;
  private key = '';

  constructor(private readonly hf: HeightField, opacity = 0.45) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx: number[] = [];
    for (let q = 0; q < GHOST_QUADS; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    g.setIndex(idx);
    const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** Moves the ghost to the grid point under `p` and checks the plot there (with `check`, else the rules' check). */
  update(world: World, p: THREE.Vector3 | null, check?: (face: number, i: number, j: number, facing: number) => PlaceResult): void {
    if (!p) {
      this.mesh.visible = false;
      this.last = null;
      this.key = '';
      return;
    }
    const { face, i, j } = gridPointAt(p);
    this.keepFacing(face, i, j);
    this.lastAt = [i, j];
    const key = `${face},${i},${j},${this.facing},${this.type},${world.buildings.version}`;
    if (key === this.key && this.mesh.visible) return;
    this.key = key;
    const test = (fc: number, fi: number, fj: number, f: number): PlaceResult => (check ? check(fc, fi, fj, f) : world.buildings.check(fc, fi, fj, f).result);
    let result = test(face, i, j, this.facing);
    let at = { face, i, j, facing: this.facing }, snapped = false;
    // Step 16a: placing help for a Dock: if the plot under the cursor won't do, the nearest one that will within
    // SNAP_CELLS (any straight facing, the player's own facing first) is shown instead.
    // Step 242: the other buildings keep their facing and look only a few steps round.
    if (result !== 'ok' && result !== 'circle') {
      const dock = this.type === DOCK, reach = dock ? SNAP_CELLS : SNAP_NEAR;
      let best = Infinity;
      const facings = dock ? [this.facing & 6, ...[0, 2, 4, 6].filter((f) => f !== (this.facing & 6))] : [this.facing];
      for (let di = -reach; di <= reach; di++)
        for (let dj = -reach; dj <= reach; dj++) {
          const d = di * di + dj * dj;
          if (d >= best || d > reach * reach) continue;
          for (const f of facings) {
            const to = foldSpot(face, i + di, j + dj, f);
            if (test(to.face, to.i, to.j, to.facing) === 'ok') {
              best = d;
              at = to;
              snapped = true;
              break;
            }
          }
        }
      if (snapped) result = 'ok';
    }
    this.last = { ...at, result, snapped };
    const ok = result === 'ok';
    this.draw(at.face, typeCells(this.type, at.i, at.j, at.facing), at.facing, ok ? [0.2, 0.9, 0.3] : [0.95, 0.15, 0.1]);
  }

  /** Step 254: the ghost on a plot already known to be good (the game chose it: beside a Food source). */
  put(at: { face: number; i: number; j: number; facing: number; result?: PlaceResult }): void {
    const result = at.result ?? 'ok', key = `put:${at.face},${at.i},${at.j},${at.facing},${this.type},${result}`;
    if (key === this.key && this.mesh.visible) return;
    this.key = key;
    this.last = { face: at.face, i: at.i, j: at.j, facing: at.facing, result, snapped: false };
    this.draw(at.face, typeCells(this.type, at.i, at.j, at.facing), at.facing, result === 'ok' ? [0.2, 0.9, 0.3] : [1, 0.35, 0.25]);
  }

  /** Step 242: the planet's faces each count their directions their own way: over a join the plot goes on facing the way it did. */
  private keepFacing(face: number, i: number, j: number): void {
    const was = this.lastFace;
    this.lastFace = face;
    if (was < 0 || was === face) return;
    const way = (fc: number, s: number, t: number, f: number): number[] => hutFrame({ face: fc, cx16: s * 16, cy16: t * 16, facing: f }).fwd;
    const from = way(was, this.lastAt[0], this.lastAt[1], this.facing);
    let best = this.facing, most = -2;
    for (let f = 0; f < 8; f++) {
      const w = way(face, i, j, f), c = w[0] * from[0] + w[1] * from[1] + w[2] * from[2];
      if (c > most + 1e-6) { most = c; best = f; }
    }
    this.facing = best;
  }
  private lastFace = -1;
  private lastAt: [number, number] = [0, 0];

  /** Step 9b: draws a footprint's outline (cells as i, j pairs) in one colour: the selected Hut's ring. */
  show(face: number, cells: readonly number[], facing: number, rgb: readonly number[]): void {
    const key = `show:${face},${cells.join(',')},${facing}`;
    if (key === this.key && this.mesh.visible) return;
    this.key = key;
    const has = (i: number, j: number): boolean => {
      for (let k = 0; k < cells.length; k += 2) if (cells[k] === i && cells[k + 1] === j) return true;
      return false;
    };
    const d = [0, 0, 0];
    let q = 0;
    const corner = (s: number, t: number): void => {
      gridToDir(face, s, t, d);
      const h = R + this.hf.groundDir(d[0], d[1], d[2]) + 0.1;
      this.pos[q * 3] = d[0] * h;
      this.pos[q * 3 + 1] = d[1] * h;
      this.pos[q * 3 + 2] = d[2] * h;
      q++;
    };
    const w = 0.09, o = -0.25;
    for (let k = 0; k < cells.length && q < (GHOST_QUADS - 1) * 4; k += 2) {
      const i = cells[k], j = cells[k + 1];
      // Each outside edge: a thin strip just outside the footprint.
      if (!has(i - 1, j)) { corner(i + o - w, j + o); corner(i + o, j + o); corner(i + o, j + 1 - o); corner(i + o - w, j + 1 - o); }
      if (!has(i + 1, j)) { corner(i + 1 - o, j + o); corner(i + 1 - o + w, j + o); corner(i + 1 - o + w, j + 1 - o); corner(i + 1 - o, j + 1 - o); }
      if (!has(i, j - 1)) { corner(i + o, j + o - w); corner(i + 1 - o, j + o - w); corner(i + 1 - o, j + o); corner(i + o, j + o); }
      if (!has(i, j + 1)) { corner(i + o, j + 1 - o); corner(i + 1 - o, j + 1 - o); corner(i + 1 - o, j + 1 - o + w); corner(i + o, j + 1 - o + w); }
    }
    for (let v = 0; v < q; v++) {
      this.col[v * 3] = rgb[0];
      this.col[v * 3 + 1] = rgb[1];
      this.col[v * 3 + 2] = rgb[2];
    }
    void facing;
    this.mesh.geometry.setDrawRange(0, (q / 4) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
    this.mesh.visible = true;
  }

  /**
   * Step 50 (Elliott: a diagonal Hut's selection outline was a staircase): the selected building's ring as a rectangle
   * square to the building itself (its frame, as it is drawn), just outside its plot, following the ground.
   */
  showBuilding(b: Pick<Building, 'face' | 'cx16' | 'cy16' | 'facing' | 'cells'>, rgb: readonly number[], part?: { cx: number; cz: number; hx: number; hz: number }): void {
    const key = `rect:${b.face},${b.cx16},${b.cy16},${b.facing},${b.cells.length}${part ? ',part' : ''}`;
    if (key === this.key && this.mesh.visible) return;
    this.key = key;
    const fr = hutFrame(b);
    const u = fr.dir, z = fr.fwd;
    const x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
    let hx = 0, hz = 0;
    const d = [0, 0, 0];
    for (let c = 0; c < b.cells.length; c += 2)
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        gridToDir(b.face, b.cells[c] + di, b.cells[c + 1] + dj, d);
        const v = [d[0] - u[0], d[1] - u[1], d[2] - u[2]];
        hx = Math.max(hx, Math.abs((v[0] * x[0] + v[1] * x[1] + v[2] * x[2]) * R));
        hz = Math.max(hz, Math.abs((v[0] * z[0] + v[1] * z[1] + v[2] * z[2]) * R));
      }
    // A diagonal plot is a staircase: its corners reach further out than the building (as hutScale).
    if (b.facing & 1) {
      hx *= 0.8;
      hz *= 0.8;
    }
    // Step 277: round a part of it only (a Storehouse's tower).
    const ox = part?.cx ?? 0, oz = part?.cz ?? 0;
    if (part) [hx, hz] = [part.hx, part.hz];
    const m = 0.25, w = 0.28, SEG = 6;
    let q = 0;
    const put = (a0: number, c0: number): void => {
      const a = a0 + ox, c = c0 + oz;
      const p = [u[0] * R + x[0] * a + z[0] * c, u[1] * R + x[1] * a + z[1] * c, u[2] * R + x[2] * a + z[2] * c];
      const l = Math.hypot(p[0], p[1], p[2]);
      const n = [p[0] / l, p[1] / l, p[2] / l];
      const h = R + this.hf.groundDir(n[0], n[1], n[2]) + 0.1;
      this.pos[q * 3] = n[0] * h;
      this.pos[q * 3 + 1] = n[1] * h;
      this.pos[q * 3 + 2] = n[2] * h;
      q++;
    };
    const ax = hx + m, az = hz + m;
    // Four sides, each in SEG pieces: inner edge on the rectangle, outer edge w further out.
    const sides: [number, number, number, number, number, number][] = [
      [-ax, -az, ax, -az, 0, -1], [ax, -az, ax, az, 1, 0], [ax, az, -ax, az, 0, 1], [-ax, az, -ax, -az, -1, 0],
    ];
    for (const [a0, c0, a1, c1, na, nc] of sides)
      for (let k = 0; k < SEG && q < (GHOST_QUADS - 1) * 4; k++) {
        const t0 = k / SEG, t1 = (k + 1) / SEG;
        const pa = a0 + (a1 - a0) * t0, pc = c0 + (c1 - c0) * t0, qa = a0 + (a1 - a0) * t1, qc = c0 + (c1 - c0) * t1;
        // The outer edge reaches out past the corners so the sides meet.
        const ea = (k === 0 ? -w : 0), eb = (k === SEG - 1 ? w : 0);
        const ta = (a1 - a0) / (Math.hypot(a1 - a0, c1 - c0) || 1), tc = (c1 - c0) / (Math.hypot(a1 - a0, c1 - c0) || 1);
        put(pa, pc);
        put(qa, qc);
        put(qa + na * w + ta * eb, qc + nc * w + tc * eb);
        put(pa + na * w + ta * ea, pc + nc * w + tc * ea);
      }
    for (let v = 0; v < q; v++) {
      this.col[v * 3] = rgb[0];
      this.col[v * 3 + 1] = rgb[1];
      this.col[v * 3 + 2] = rgb[2];
    }
    this.mesh.geometry.setDrawRange(0, (q / 4) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
    this.key = '';
  }

  private draw(face: number, cells: readonly number[], facing: number, rgb: readonly number[]): void {
    const [di, dj] = FACING_DIRS[facing & 7];
    const nc = Math.min(GHOST_QUADS - 1, cells.length >> 1);
    // The door marker: half a cell in front of the footprint (its centre, pushed out along the door side).
    let ci = 0, cj = 0;
    for (let k = 0; k < nc * 2; k += 2) {
      ci += cells[k] + 0.5;
      cj += cells[k + 1] + 0.5;
    }
    ci /= nc;
    cj /= nc;
    let reach = 0;
    for (let k = 0; k < nc * 2; k += 2) reach = Math.max(reach, (cells[k] + 0.5 - ci) * di + (cells[k + 1] + 0.5 - cj) * dj);
    const dl = Math.hypot(di, dj);
    const fi = ci - 0.5 + (di / dl) * (reach / dl + 0.9);
    const fj = cj - 0.5 + (dj / dl) * (reach / dl + 0.9);
    const d = [0, 0, 0];
    let q = 0;
    const corner = (s: number, t: number): void => {
      gridToDir(face, s, t, d);
      const h = R + this.hf.groundDir(d[0], d[1], d[2]) + 0.12;
      this.pos[q * 3] = d[0] * h;
      this.pos[q * 3 + 1] = d[1] * h;
      this.pos[q * 3 + 2] = d[2] * h;
      q++;
    };
    for (let k = 0; k < nc * 2; k += 2) {
      const a = cells[k], b = cells[k + 1];
      corner(a + 0.06, b + 0.06);
      corner(a + 0.94, b + 0.06);
      corner(a + 0.94, b + 0.94);
      corner(a + 0.06, b + 0.94);
    }
    corner(fi + 0.3, fj + 0.3);
    corner(fi + 0.7, fj + 0.3);
    corner(fi + 0.7, fj + 0.7);
    corner(fi + 0.3, fj + 0.7);
    for (let v = 0; v < q; v++) {
      const door = v >= q - 4;
      this.col[v * 3] = door ? 1 : rgb[0];
      this.col[v * 3 + 1] = door ? 0.85 : rgb[1];
      this.col[v * 3 + 2] = door ? 0.3 : rgb[2];
    }
    this.mesh.geometry.setDrawRange(0, (q / 4) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
    this.mesh.visible = true;
  }
}

/** The building nearest a world point (within 12 m), for the debug keys. */
export function hutNear(world: World, p: THREE.Vector3): Building | null {
  let best: Building | null = null, bd = 12;
  for (const b of world.buildings.list) {
    const { dir } = hutFrame(b);
    const d = Math.hypot(dir[0] * R - p.x, dir[1] * R - p.y, dir[2] * R - p.z);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

/** Progress (0..1000) still to go to the next stage. */
export function toNextStage(b: Building): number {
  for (const s of STAGE_STARTS) if (s > b.progress) return s - b.progress;
  return 0;
}

