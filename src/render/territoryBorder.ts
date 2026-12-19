/**
 * Step 50 (Elliott): while placing a building, a faint glowing border in your tribe's colour round the land you may
 * build on (Units.zone, your village's bit). The border runs along the grid between your outermost points, lifted a
 * little off the ground, as camera-facing glow quads (the quake's Ribbon), breathing slowly. Rebuilt only when the
 * territory changes or the mode starts; recoloured each frame while shown (a few hundred quads at most).
 */
import * as THREE from 'three/webgpu';
import { Ribbon } from './quakeFx';
import { R } from './terrainMath';
import { SPHERE_UNITS } from '../sim/cube';
import { TRIBE_COLOURS } from './standins';

export const BORDER_LOOK = {
  /** Lift off the ground (m), width (m), brightness and its slow breathing. */
  lift: 0.25,
  width: 0.35,
  glow: 0.9,
  breathe: 0.3,
  breatheHz: 0.5,
};

interface GraphLike {
  readonly count: number;
  readonly pos: Int32Array;
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
}

export class TerritoryBorder {
  readonly group = new THREE.Group();
  private readonly ribbon = new Ribbon(true, 'territory-border');
  private segs: THREE.Vector3[] = [];
  private key = '';
  private readonly col = new THREE.Color();
  private readonly up = new THREE.Vector3();
  /** Border pieces drawn last frame (for the tools). */
  shown = 0;

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.add(this.ribbon.mesh);
    this.group.name = 'territory-border';
    this.ribbon.mesh.renderOrder = 4;
  }

  private world(g: GraphLike, p: number): THREE.Vector3 {
    const v = new THREE.Vector3(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).divideScalar(SPHERE_UNITS).normalize();
    return v.multiplyScalar(R + Math.max(0, this.ground(v.x, v.y, v.z)) + BORDER_LOOK.lift);
  }

  /** The border's pieces: between neighbouring points of the territory that each touch land outside it. */
  private rebuild(g: GraphLike, zone: Uint8Array, bit: number): void {
    const edge = new Uint8Array(g.count);
    for (let p = 0; p < g.count; p++) {
      if (!(zone[p] & bit)) continue;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++)
        if (!(zone[g.nList[k]] & bit)) {
          edge[p] = 1;
          break;
        }
    }
    const segs: THREE.Vector3[] = [];
    const at = new Map<number, THREE.Vector3>();
    const wp = (p: number): THREE.Vector3 => {
      let v = at.get(p);
      if (!v) at.set(p, (v = this.world(g, p)));
      return v;
    };
    for (let p = 0; p < g.count; p++) {
      if (!edge[p]) continue;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (nb > p && edge[nb]) segs.push(wp(p), wp(nb));
      }
    }
    this.segs = segs;
  }

  /** on: placing a building now. key: the rules' territory key (changes when the territory may have). */
  update(on: boolean, g: GraphLike, zone: Uint8Array, village: number, tribe: number, key: string, now: number, camera: THREE.Camera): void {
    this.ribbon.n = 0;
    this.shown = 0;
    if (on) {
      const k = `${key}|${village}`;
      if (k !== this.key) {
        this.key = k;
        this.rebuild(g, zone, 1 << village);
      }
      const L = BORDER_LOOK;
      const b = L.glow * (1 - L.breathe + L.breathe * (0.5 + 0.5 * Math.sin(now * Math.PI * 2 * L.breatheHz)));
      this.col.setHex(TRIBE_COLOURS[tribe & 3]);
      const cam = camera.position;
      for (let s = 0; s + 1 < this.segs.length; s += 2) {
        const a = this.segs[s], c = this.segs[s + 1];
        this.up.copy(cam).sub(a).normalize();
        this.ribbon.quad(a, c, this.up, L.width, this.col, b, 1);
      }
      this.shown = this.ribbon.n;
    }
    this.ribbon.finish();
  }
}
