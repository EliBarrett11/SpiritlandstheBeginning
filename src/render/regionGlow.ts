/**
 * The Food web (Elliott: "I should always see these regions when choosing to place a hut"): while a Hut or a Campfire is
 * placed, the land of the player's own Storehouses glows softly inside its border (territoryBorder.ts): gold where one more
 * may go, a dull red where none may. One mesh over the rules' grid; the ground under it is worked out a region a frame, the first time.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { PointGraph } from '../sim/units';
import { R } from './terrainMath';

const LIFT = 0.3, INSIDE = 0.17;

export class RegionGlow {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  /** Per grid point: how strong, and whether there is room (1) or not (0). */
  private readonly look: Float32Array;
  private readonly at: Int32Array;
  private version = -1;
  private key = '';
  private readonly done = new Set<number>();
  private readonly on = tsl.uniform(0);

  constructor(private readonly g: PointGraph, private readonly ground: (x: number, y: number, z: number) => number) {
    this.pos = new Float32Array(g.count * 3);
    this.look = new Float32Array(g.count * 2);
    this.at = new Int32Array(g.count).fill(-1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('look', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 0, 0]), 1));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    mat.name = 'region-glow';
    const look = tsl.attribute('look', 'vec2');
    mat.colorNode = tsl.mix(tsl.vec3(0.85, 0.2, 0.1), tsl.vec3(1.15, 0.72, 0.22), look.y);
    mat.opacityNode = look.x.mul(this.on);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'region-glow';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  /** Per frame: the regions to light (none: it fades), the region of every grid point, and which points may show. */
  update(open: readonly { source: number; room: boolean }[], region: ArrayLike<number>, version: number, shows: (point: number) => boolean, dt: number): void {
    this.on.value = Math.min(1, Math.max(0, this.on.value + (open.length ? dt : -dt) / 0.3));
    this.mesh.visible = this.on.value > 0;
    if (!open.length) return void (this.key = '');
    if (version !== this.version) {
      this.version = version;
      this.done.clear();
      this.at.fill(-1);
      this.key = '';
    }
    const key = open.map((o) => `${o.source}${o.room ? '+' : '-'}`).join();
    const next = open.find((o) => !this.done.has(o.source));
    if (key === this.key && !next) return;
    this.key = key;
    if (next) {
      this.lay(next.source, region);
      this.done.add(next.source);
    }
    this.draw(open.filter((o) => this.done.has(o.source)), region, shows);
  }

  /** The ground under a region and the points round it. */
  private lay(source: number, region: ArrayLike<number>): void {
    const g = this.g;
    const put = (p: number): void => {
      if (this.at[p] === this.version) return;
      this.at[p] = this.version;
      const x = g.pos[p * 3], y = g.pos[p * 3 + 1], z = g.pos[p * 3 + 2], l = Math.hypot(x, y, z), h = (R + Math.max(0, this.ground(x / l, y / l, z / l)) + LIFT) / l;
      this.pos[p * 3] = x * h; this.pos[p * 3 + 1] = y * h; this.pos[p * 3 + 2] = z * h;
    };
    for (let p = 0; p < g.count; p++) {
      if (region[p] !== source) continue;
      put(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) put(g.nList[k]);
    }
  }

  private draw(open: readonly { source: number; room: boolean }[], region: ArrayLike<number>, shows: (point: number) => boolean): void {
    const g = this.g, room = new Map(open.map((o) => [o.source, o.room])), mine = new Uint8Array(g.count), index: number[] = [];
    for (let p = 0; p < g.count; p++) if (room.has(region[p]) && shows(p)) mine[p] = 1;
    this.look.fill(0);
    for (let p = 0; p < g.count; p++) {
      if (!mine[p]) continue;
      // (Weaker towards the edge, so that the grid's steps do not show under the border.)
      let round = 1, all = 1;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++, all++) round += mine[g.nList[k]];
      this.look[p * 2] = (INSIDE * round) / all * (round < all ? 0.6 : 1);
      this.look[p * 2 + 1] = room.get(region[p]) ? 1 : 0;
    }
    // The points just outside take their neighbour's colour, so that the edge fades in one tint.
    for (let p = 0; p < g.count; p++) if (mine[p]) for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (!mine[g.nList[k]]) this.look[g.nList[k] * 2 + 1] = this.look[p * 2 + 1];
    for (let f = 0; f < g.idOf.length; f++) {
      const ids = g.idOf[f], side = Math.round(Math.sqrt(ids.length));
      for (let j = 0; j + 1 < side; j++)
        for (let i = 0; i + 1 < side; i++) {
          const a = ids[j * side + i], b = ids[j * side + i + 1], c = ids[(j + 1) * side + i], d = ids[(j + 1) * side + i + 1];
          if (mine[a] || mine[b] || mine[c] || mine[d]) index.push(a, b, d, a, d, c);
        }
    }
    const geo = this.mesh.geometry;
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(index.length ? index : [0, 0, 0]), 1));
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('look') as THREE.BufferAttribute).needsUpdate = true;
  }
}
