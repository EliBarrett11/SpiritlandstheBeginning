import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, varying } from 'three/tsl';
import { outlineMask } from './post';
import { R } from './terrainMath';
import type { Food, Heap } from '../sim/food';

/** Baskets drawn for a heap at most, and one for this many of the rules' baskets. */
const MOST = 9;
const PER = 3;
const MAX = 256;

/** Baskets lying at a heap with this much food. */
export const basketsShown = (food: number): number => (food <= 0 ? 0 : Math.min(MOST, Math.ceil(food / PER)));

/** A woven basket heaped with fruit, its foot at the origin (y up, metres). */
export function basketGeometry(): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, colour: (k: number, y: number) => readonly [number, number, number]): THREE.BufferGeometry => {
    const P = g.attributes.position as THREE.BufferAttribute, c = new Float32Array(P.count * 3);
    for (let k = 0; k < P.count; k++) c.set(colour(k, P.getY(k)), k * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const wall: THREE.Vector2[] = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.15, 0)];
  // Woven rows: the side goes in and out as it rises, then over the rim and in.
  for (let k = 0; k <= 9; k++) wall.push(new THREE.Vector2(0.155 + 0.075 * (k / 9) + (k % 2 ? 0.007 : 0), 0.02 + 0.25 * (k / 9)));
  wall.push(new THREE.Vector2(0.225, 0.285), new THREE.Vector2(0.2, 0.25));
  const parts = [paint(new THREE.LatheGeometry(wall, 14), (k, y) => {
    const d = 0.75 + 0.35 * ((k * 0.618) % 1) + (y > 0.26 ? 0.15 : 0);
    return [0.34 * d, 0.2 * d, 0.085 * d];
  })];
  for (let f = 0; f < 11; f++) {
    const a = f * 2.4, d = 0.16 * Math.sqrt((f + 0.2) / 11), s = 0.75 + 0.5 * ((f * 0.618) % 1);
    const g = new THREE.LatheGeometry([new THREE.Vector2(0.001, -0.052), new THREE.Vector2(0.045, -0.026), new THREE.Vector2(0.052, 0), new THREE.Vector2(0.045, 0.026), new THREE.Vector2(0.001, 0.052)], 7);
    g.translate(Math.cos(a) * d, 0.3 - d * d * 2.2, Math.sin(a) * d);
    parts.push(paint(g, () => (f % 3 ? [0.42 * s, 0.05 * s, 0.03 * s] : [0.5 * s, 0.2 * s, 0.03 * s])));
  }
  const all = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  return all;
}

/**
 * Step 148: food lying on the ground (the rules' heaps, src/sim/food.ts): baskets, some of them tipped over, fewer as they
 * are carried off. (A heap's logs are the woods' own ground logs, drawn with those.) One draw for all of them.
 */
export class HeapView {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly y = new THREE.Vector3(0, 1, 0);
  private readonly e = new THREE.Euler();
  private frame = 0;
  /** Step 182: per basket, 1 where it lies in the heap under the cursor (for the line round it), and that heap. */
  private readonly hl = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
  private hoverId = -1;
  /** Whether there were heaps when it last looked. */
  private shown = false;

  constructor(private readonly food: Food, private readonly ground: (x: number, y: number, z: number) => number, private readonly sees: (point: number) => boolean) {
    this.group.name = 'goods';
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    mat.name = 'goods';
    mat.mrtNode = outlineMask(varying(attribute('hl', 'float')));
    this.mesh = new THREE.InstancedMesh(basketGeometry(), mat, MAX);
    this.mesh.geometry.setAttribute('hl', this.hl);
    this.mesh.name = 'goods';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // One, too small to see, so that its shader is ready with the rest (warmPipelines).
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.group.add(this.mesh);
  }

  private place(h: Heap, k: number, at: number): void {
    // The first in the middle, the rest round it; every third one on its side.
    const a = h.id * 1.7 + k * 2.4, d = k ? 0.42 + 0.16 * (k % 3) : 0, tipped = k % 3 === 2;
    this.up.set(h.p[0], h.p[1], h.p[2]).normalize();
    this.side.set(Math.cos(a) * d, 0, Math.sin(a) * d).applyQuaternion(this.q.setFromUnitVectors(this.y, this.up));
    this.up.multiplyScalar(R).add(this.side).normalize();
    this.p.copy(this.up).multiplyScalar(R + this.ground(this.up.x, this.up.y, this.up.z) + (tipped ? 0.19 : -0.01));
    this.q.setFromUnitVectors(this.y, this.up).multiply(this.turn.setFromEuler(this.e.set(tipped ? 1.45 : 0, a * 3, 0, 'YXZ')));
    this.mesh.setMatrixAt(at, this.m.compose(this.p, this.q, this.s.setScalar(1.15 + 0.15 * ((k * 0.618) % 1))));
  }

  /** Step 182: the heap under the cursor (-1: none). */
  hover(id: number): void {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.frame = 0;
  }

  /** Placed again a few times a second: they change, come in and out of sight, and the ground can move. */
  update(): void {
    if (this.frame++ % 10 || (!this.food.heaps.length && !this.shown)) return;
    this.shown = this.food.heaps.length > 0;
    let n = 0;
    for (const h of this.food.heaps) {
      if (!this.sees(h.point)) continue;
      for (let k = basketsShown(h.food) - 1; k >= 0 && n < MAX; k--) {
        this.hl.setX(n, h.id === this.hoverId ? 1 : 0);
        this.place(h, k, n++);
      }
    }
    this.mesh.count = n;
    this.hl.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
