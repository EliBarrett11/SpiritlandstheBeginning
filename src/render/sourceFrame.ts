/**
 * Step 270: a Food Source's own ground frame in metres: x across, z ahead (the way its Storehouse faces; a fishing one's
 * water lies at -z), so that what stands round it lines up with the building that goes up there. Drawing only.
 */
import * as THREE from 'three/webgpu';
import { FACING_DIRS } from '../sim/buildings';
import type { Grove } from '../sim/food';
import { R } from './terrainMath';

interface Graph { readonly pos: ArrayLike<number>; at(face: number, i: number, j: number): number }

export class SourceFrame {
  readonly up: THREE.Vector3;
  readonly x: THREE.Vector3;
  readonly z: THREE.Vector3;
  constructor(up: THREE.Vector3, ahead: THREE.Vector3) {
    this.up = up.normalize();
    this.z = ahead.addScaledVector(up, -ahead.dot(up)).normalize();
    this.x = this.up.clone().cross(this.z).normalize();
  }
  /** The unit direction of a place. */
  dir(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.up).addScaledVector(this.x, x / R).addScaledVector(this.z, z / R).normalize();
  }
}

export function sourceFrame(graph: Graph, g: Grove): SourceFrame {
  const [di, dj] = FACING_DIRS[Math.max(0, g.facing)], at = (n: number): THREE.Vector3 => {
    const q = graph.at(g.face, g.i + di * n, g.j + dj * n) * 3;
    return new THREE.Vector3(graph.pos[q], graph.pos[q + 1], graph.pos[q + 2]).normalize();
  };
  return new SourceFrame(new THREE.Vector3(g.p[0], g.p[1], g.p[2]).normalize(), at(3).sub(at(-3)));
}
