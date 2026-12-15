import * as THREE from 'three/webgpu';
import { WOODPILE } from '../sim/buildings';
import { ECONOMY } from '../sim/economy';
import { woodpileProgress } from './hutKit';
import type { World } from '../sim';
import {
  CAMPFIRE, CIRCLE, DESTROYED, FACING_DIRS, HUT, HEALTH_FULL, PROGRESS_FULL, SIZE_LARGE, STAGE_STARTS, hutCells, type Building, type PlaceResult,
} from '../sim/buildings';
import { TICKS_PER_SECOND } from '../sim/world';
import { hutLit } from '../sim/dayClock';
import { GRID_N } from '../sim/planetConstants';
import { hutFrame, hutScale } from './hutFrame';
export { findHutSpot, hutFrame, spawnHuts } from './hutFrame';
import type { HutTarget } from './buildings';
import { SITE_STRIDE } from './groundRules';
import { cubeToDir, dirToFace, type HeightField, R } from './terrainMath';

/**
 * Where a building stands (frame, plot stretch, nearest village): fixed once it is placed, so worked out once per
 * building (and again only if its plot changes, e.g. an upgrade), not every frame.
 */
interface Placed { face: number; cx16: number; cy16: number; facing: number; cells: number; type: number; dir: number[]; fwd: number[]; scale: number[]; tribe: number }
const placedCache = new Map<number, Placed>();

function placed(b: Building, villages: readonly number[][]): Placed {
  let c = placedCache.get(b.id);
  if (c && c.face === b.face && c.cx16 === b.cx16 && c.cy16 === b.cy16 && c.facing === b.facing && c.cells === b.cells.length && c.type === b.type) return c;
  const { dir, fwd } = hutFrame(b);
  let tribe = 0, best = -2;
  villages.forEach((v, k) => {
    const d = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
    if (d > best) {
      best = d;
      tribe = k;
    }
  });
  c = { face: b.face, cx16: b.cx16, cy16: b.cy16, facing: b.facing, cells: b.cells.length, type: b.type, dir, fwd, scale: b.type === HUT ? hutScale(b, R) : [1, 1], tribe };
  if (placedCache.size > 4096) placedCache.clear();
  placedCache.set(b.id, c);
  return c;
}

/** The rules' building list as the renderer sees it (stage, damage, fire, ruin time, tribe from the nearest village). */
export function hutTargets(world: World, villages: readonly number[][], alpha: number, override?: Partial<HutTarget>): HutTarget[] {
  const out: HutTarget[] = [];
  for (const b of world.buildings.list) {
    const { dir, fwd, tribe, scale } = placed(b, villages);
    const ruinS = b.state === DESTROYED ? (world.tick - b.destroyedTick + alpha) / TICKS_PER_SECOND : -1;
    out.push({
      key: b.id, dir, fwd, levelM: b.levelCm / 100,
      size: b.size, fromSize: b.fromSize,
      progress: b.progress / PROGRESS_FULL, finished: b.progress >= PROGRESS_FULL,
      damage: Math.min(3, Math.floor((HEALTH_FULL - b.health) / 250)),
      // Step 8: a Hut's fire burns while someone is home at night (the rules' clock); the Campfire and Circle are
      // round and not stretched to their plots.
      type: b.type,
      fire: b.fire / 1000, ruinS, tribe: tribe % 4, use: b.type === HUT ? (hutLit(b.id, world.clock.s) ? 0.5 : 0) : 1,
      scale,
      ...override,
    });
    // Step 9a: the woodpile shows its logs (the rules' count).
    if (b.type === WOODPILE) {
      const t = out[out.length - 1];
      t.progress = woodpileProgress(Math.min(ECONOMY.pileShown, world.woods.pile.get(b.id) ?? 0));
      t.finished = false;
      t.use = 0;
    }
  }
  return out;
}

/** The ground rules' building sites (trampled earth): one per building record. */
export function hutSites(world: World): Float32Array {
  const list = world.buildings.list;
  const out = new Float32Array(list.length * SITE_STRIDE);
  list.forEach((b, k) => {
    const { dir, fwd } = hutFrame(b);
    const large = b.size === SIZE_LARGE;
    // Step 8: the Campfire's worn ground reaches over its dance ground; the Circle's fills its ring.
    const [hw, hl] = b.type === CAMPFIRE ? [4.6, 7.5] : b.type === CIRCLE ? [5.2, 5.2] : b.type === WOODPILE ? [3.8, 2.9] : large ? [3.2, 6.2] : [3.0, 5.6];
    out.set([dir[0], dir[1], dir[2], fwd[0], fwd[1], fwd[2], hw, hl, (b.id * 0.6180339) % 1, 1], k * SITE_STRIDE);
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

/**
 * The placement ghost: the footprint's eight cells drawn on the ground, green where the plot may go, red where not,
 * and an arrow cell for the door side.
 */
export class PlacementGhost {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(9 * 4 * 3);
  private readonly col = new Float32Array(9 * 4 * 3);
  facing = 0;
  last: { face: number; i: number; j: number; result: PlaceResult } | null = null;

  constructor(private readonly hf: HeightField) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx: number[] = [];
    for (let q = 0; q < 9; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    g.setIndex(idx);
    const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** Moves the ghost to the grid point under `p` and checks the plot there. */
  update(world: World, p: THREE.Vector3 | null): void {
    if (!p) {
      this.mesh.visible = false;
      this.last = null;
      return;
    }
    const { face, i, j } = gridPointAt(p);
    const check = world.buildings.check(face, i, j, this.facing);
    this.last = { face, i, j, result: check.result };
    const ok = check.result === 'ok';
    const cells = hutCells(i, j, this.facing);
    const [di, dj] = FACING_DIRS[this.facing];
    const all = [...cells];
    // The door marker: half a cell in front of the footprint's front cells.
    let fi = 0, fj = 0;
    for (let k = 0; k < cells.length; k += 2) {
      fi += cells[k] + 0.5;
      fj += cells[k + 1] + 0.5;
    }
    fi = fi / 4 - 0.5 + di * 2.4;
    fj = fj / 4 - 0.5 + dj * 2.4;
    const d = [0, 0, 0];
    let q = 0;
    const corner = (s: number, t: number): void => {
      cubeToDir(face, Math.min(GRID_N, Math.max(0, s)), Math.min(GRID_N, Math.max(0, t)), d);
      const h = R + this.hf.groundDir(d[0], d[1], d[2]) + 0.12;
      this.pos.set([d[0] * h, d[1] * h, d[2] * h], q * 3);
      q++;
    };
    for (let k = 0; k < all.length; k += 2) {
      const ci = all[k], cj = all[k + 1];
      corner(ci + 0.06, cj + 0.06);
      corner(ci + 0.94, cj + 0.06);
      corner(ci + 0.94, cj + 0.94);
      corner(ci + 0.06, cj + 0.94);
    }
    corner(fi + 0.3, fj + 0.3);
    corner(fi + 0.7, fj + 0.3);
    corner(fi + 0.7, fj + 0.7);
    corner(fi + 0.3, fj + 0.7);
    for (let v = 0; v < 36; v++) {
      const door = v >= 32;
      this.col.set(door ? [1, 0.85, 0.3] : ok ? [0.2, 0.9, 0.3] : [0.95, 0.15, 0.1], v * 3);
    }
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

