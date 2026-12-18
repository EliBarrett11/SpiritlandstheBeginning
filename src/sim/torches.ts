/**
 * Step 21: torch posts and braziers, so a village glows at night. Pure, integer-only, deterministic.
 *
 *  - Door posts: when a building the Kin build (Hut, lodge, Watch Tower, Balloon Hut) stands finished, its builders
 *    have set two torch posts at the corners of its door side.
 *  - Path braziers: a building far enough from its village's Campfire gets a brazier half-way along the way between
 *    them (the path its Kin walk most), unless another post already stands close by or the spot is taken or wet.
 *  - Lit or out: an enemy (any living person of another tribe, Wanderers aside) close to a post puts it out; one of the
 *    tribe's own Kin passing close by lights it again (only while no enemy is near). Posts go with their building.
 *
 * Nothing here changes how anyone moves or works (no detours, no random draws): the posts only show the village and
 * can be put out, so matches and the AI duels play exactly as before. Day or night is the renderer's business: the
 * rules keep the posts lit all day, the renderer only draws their flames when it is dark.
 */
import { pointIndex, SPHERE_UNITS } from './cube';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { BALLOON_HUT, CAMPFIRE, DESTROYED, DAMAGED, FACING_DIRS, FINISHED, HUT, isLodge, TOWER, type Building, type Buildings } from './buildings';
import { ALIVE, ROLE_KIN, ROLE_WANDERER, type Unit, type Units } from './units';
import type { Terrain } from './terrain';

export const DOOR_POST = 0;
export const PATH_BRAZIER = 1;

export const TORCH_RULES = {
  /** Ticks between checks (lit or out, new posts). */
  every: 5,
  /** An enemy this close (m) puts a post out. */
  quenchM: 3,
  /** One of the tribe's own Kin this close (m) lights it again. */
  relightM: 4,
  /** A building at least this many grid steps (~3 m each) from its Campfire gets a path brazier (twice as far: two). */
  pathMinSteps: 4,
  /** No brazier within this many grid steps of another brazier (2 of a door post). */
  spacingSteps: 3,
  /** Tribes (as vision.ts). */
  tribes: 4,
} as const;

export interface TorchPost {
  readonly id: number;
  readonly kind: number;
  /** The building it belongs to. */
  readonly building: number;
  readonly village: number;
  readonly tribe: number;
  readonly face: number;
  readonly i: number;
  readonly j: number;
  /** Integer sphere position (radius SPHERE_UNITS) of its grid point. */
  readonly p: readonly [number, number, number];
  /** 1 burning, 0 out. */
  lit: number;
  /** Tick it was last put out (-1 never). */
  outTick: number;
}

const torchKinds = (type: number): boolean => type === HUT || isLodge(type) || type === TOWER || type === BALLOON_HUT;

/** Integer sphere units of m metres. */
const unitsOfM = (m: number): number => Math.trunc((SPHERE_UNITS * m) / PLANET_RADIUS_M);

/**
 * The two door-side corner points (i, j pairs) of a footprint: of all the cells' corner points, those furthest along
 * the facing (within one step, for diagonals), the two furthest apart across it.
 */
export function doorCorners(cells: readonly number[], facing: number): number[] {
  const [fi, fj] = FACING_DIRS[facing & 7];
  let best = -1e9;
  const pts: number[] = [];
  for (let k = 0; k < cells.length; k += 2)
    for (let b = 0; b <= 1; b++)
      for (let a = 0; a <= 1; a++) {
        const pi = cells[k] + a, pj = cells[k + 1] + b;
        pts.push(pi, pj);
        const s = pi * fi + pj * fj;
        if (s > best) best = s;
      }
  const diag = fi !== 0 && fj !== 0;
  let lo = 1e9, hi = -1e9, loK = -1, hiK = -1;
  for (let k = 0; k < pts.length; k += 2) {
    const s = pts[k] * fi + pts[k + 1] * fj;
    if (s < best - (diag ? 1 : 0)) continue;
    const across = pts[k + 1] * fi - pts[k] * fj;
    if (across < lo) { lo = across; loK = k; }
    if (across > hi) { hi = across; hiK = k; }
  }
  if (loK < 0) return [];
  if (loK === hiK) return [pts[loK], pts[loK + 1]];
  return [pts[loK], pts[loK + 1], pts[hiK], pts[hiK + 1]];
}

const cellKey = (x: number, y: number, z: number): number => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);

export class Torches {
  readonly list: TorchPost[] = [];
  /** Bumped when a post is added, removed, lit or put out (the renderer redraws). */
  version = 0;
  private nextId = 1;
  private seenState = -1;
  private readonly withPosts = new Set<number>();
  private readonly grid = new Map<number, Unit[]>();

  constructor(private readonly terrain: Terrain) {}

  /** One rules tick. */
  step(tick: number, buildings: Buildings, units: Units): void {
    if (tick % TORCH_RULES.every !== 0) return;
    if (buildings.stateVersion !== this.seenState) {
      this.seenState = buildings.stateVersion;
      this.sync(buildings, units);
    }
    this.light(tick, units);
  }

  /** New posts for finished buildings; posts of buildings that are gone go with them. */
  private sync(buildings: Buildings, units: Units): void {
    let changed = false;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const b = buildings.byId(this.list[k].building);
      if (!b || b.state === DESTROYED) {
        this.withPosts.delete(this.list[k].building);
        this.list.splice(k, 1);
        changed = true;
      }
    }
    for (const b of buildings.list) {
      if (!torchKinds(b.type) || this.withPosts.has(b.id)) continue;
      if (b.state !== FINISHED && b.state !== DAMAGED) continue;
      const v = units.villageOfSite(b);
      if (v < 0) continue;
      this.withPosts.add(b.id);
      const dc = doorCorners(b.cells, b.facing);
      for (let k = 0; k < dc.length; k += 2) this.add(DOOR_POST, b, v, b.face, dc[k], dc[k + 1], units);
      this.pathBrazier(b, v, buildings, units);
      changed = true;
    }
    if (changed) this.version++;
  }

  private add(kind: number, b: Building, v: number, face: number, i: number, j: number, units: Units): boolean {
    const g = units.graph;
    if (i < 0 || j < 0 || i > GRID_N || j > GRID_N) return false;
    const pid = g.idOf[face][pointIndex(i, j)];
    if (pid === undefined || pid < 0) return false;
    if (this.terrain.heightAt(face, i, j) <= 0) return false;
    this.list.push({
      id: this.nextId++, kind, building: b.id, village: v, tribe: v % TORCH_RULES.tribes, face, i, j,
      p: [g.pos[pid * 3], g.pos[pid * 3 + 1], g.pos[pid * 3 + 2]], lit: 1, outTick: -1,
    });
    return true;
  }

  /** A brazier half-way between a building and its village's Campfire (same face only), if the spot suits. */
  private pathBrazier(b: Building, v: number, buildings: Buildings, units: Units): void {
    if (b.type === TOWER) return;
    let fire: Building | null = null;
    for (const c of buildings.list) if (c.type === CAMPFIRE && c.state !== DESTROYED && c.face === b.face && units.villageOfSite(c) === v) { fire = c; break; }
    if (!fire) return;
    const steps = Math.max(Math.abs(b.i - fire.i), Math.abs(b.j - fire.j));
    if (steps < TORCH_RULES.pathMinSteps) return;
    // Long ways get two (a third and two thirds of the way), short ones one (half-way).
    const parts = steps >= 2 * TORCH_RULES.pathMinSteps ? 3 : 2;
    for (let k = 1; k < parts; k++) {
      const mi = fire.i + Math.trunc(((b.i - fire.i) * k) / parts), mj = fire.j + Math.trunc(((b.j - fire.j) * k) / parts);
      this.brazierAt(b, v, mi, mj, buildings, units);
    }
  }

  private brazierAt(b: Building, v: number, mi: number, mj: number, buildings: Buildings, units: Units): void {
    // Free ground: none of the four cells round the point taken by a plot.
    for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) if (buildings.occupiedAt(b.face, mi + di, mj + dj)) return;
    for (const t of this.list) {
      if (t.face !== b.face) continue;
      const d = Math.max(Math.abs(t.i - mi), Math.abs(t.j - mj));
      if (d < (t.kind === PATH_BRAZIER ? TORCH_RULES.spacingSteps : 2)) return;
    }
    this.add(PATH_BRAZIER, b, v, b.face, mi, mj, units);
  }

  /** Put out by enemies close by; lit again by the tribe's own Kin. */
  private light(tick: number, units: Units): void {
    if (!this.list.length) return;
    const q = unitsOfM(TORCH_RULES.quenchM), r = unitsOfM(TORCH_RULES.relightM);
    const q2 = q * q, r2 = r * r;
    let changed = false;
    // Step 45 (cost only, same result): the people in a coarse grid (cells r wide), so each post looks only at the
    // cells round it, not at all 800. Who is near is the same; the answer (any enemy / any friend) has no order.
    const grid = this.grid;
    for (const a of grid.values()) a.length = 0;
    for (const u of units.list) {
      if (u.state !== ALIVE || u.role === ROLE_WANDERER) continue;
      const k = cellKey(Math.floor(u.p[0] / r), Math.floor(u.p[1] / r), Math.floor(u.p[2] / r));
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(u);
    }
    for (const t of this.list) {
      let enemy = false, friend = false;
      const [px, py, pz] = t.p;
      const cx = Math.floor(px / r), cy = Math.floor(py / r), cz = Math.floor(pz / r);
      for (let ix = cx - 1; ix <= cx + 1 && !enemy; ix++) for (let iy = cy - 1; iy <= cy + 1 && !enemy; iy++) for (let iz = cz - 1; iz <= cz + 1 && !enemy; iz++) {
      const cell = grid.get(cellKey(ix, iy, iz));
      if (!cell) continue;
      for (const u of cell) {
        const dx = u.p[0] - px;
        if (dx > r || dx < -r) continue;
        const dy = u.p[1] - py;
        if (dy > r || dy < -r) continue;
        const dz = u.p[2] - pz;
        if (dz > r || dz < -r) continue;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (u.tribe !== t.tribe) {
          if (d2 <= q2) { enemy = true; break; }
        } else if (u.role === ROLE_KIN && d2 <= r2) friend = true;
      }
      }
      if (enemy && t.lit) {
        t.lit = 0;
        t.outTick = tick;
        changed = true;
      } else if (!enemy && friend && !t.lit) {
        t.lit = 1;
        changed = true;
      }
    }
    if (changed) this.version++;
  }

  /** Posts standing and burning. */
  litCount(): number {
    let n = 0;
    for (const t of this.list) n += t.lit;
    return n;
  }

  checksum(mix: (v: number) => void): void {
    mix(this.list.length);
    for (const t of this.list) {
      mix(t.id);
      mix(t.building);
      mix(t.face * 65536 + t.i * 256 + t.j);
      mix(t.lit);
      mix(t.outTick);
    }
  }
}
