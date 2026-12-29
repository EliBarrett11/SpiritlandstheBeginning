/**
 * Step 194 (Elliott 2026-12-27: "when placing a Storehouse, the player needs to be able to see Food sources much
 * clearer"): while a Storehouse is placed, a soft shaft of warm light stands on every food source the player has found
 * (fruit, and herds where they were last seen), with a ring of light round its foot and its baskets floating over it.
 * The light stands taller than the trees and is mixed in, not added, so it shows in full daylight. Those within the
 * plot's reach burn bright and gold; the rest stay a calmer amber. One instanced draw; it fades in and out.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';

export interface FoodSource { id: string; p: readonly number[]; food: number; herd: boolean; near: boolean; /** Step 216: a herd's three grazing places are one source (its first: what is written there). */ of?: string }
const MOST = 64, TALL = 26;

export class FoodSigns {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly near = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
  private readonly u = { t: tsl.uniform(0), on: tsl.uniform(0) };
  private last = 0;
  /** How bright each source shows (0 pale .. 1 in reach), easing. */
  private readonly lit = new Map<string, number>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly y = new THREE.Vector3(0, 1, 0);
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    // An open tube, a little wider at the top: x round it, y up it (uv).
    const g = new THREE.CylinderGeometry(2.4, 3.6, TALL, 28, 1, true).translate(0, TALL / 2 - 0.3, 0);
    g.setAttribute('near', this.near);
    const near = tsl.attribute('near', 'float'), y = tsl.uv().y, a = tsl.uv().x.mul(Math.PI * 2), { t, on } = this.u;
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.name = 'food-signs';
    const rays = tsl.sin(a.mul(7).add(t.mul(0.5))).mul(tsl.sin(a.mul(11).sub(t.mul(0.33)))).mul(0.5).add(0.5);
    const fade = tsl.float(1).sub(y).pow(1.7), foot = tsl.smoothstep(tsl.float(0.05), tsl.float(0.015), y);
    const pulse = tsl.sin(t.mul(2.2).sub(y.mul(9))).mul(0.18).add(0.82);
    const strong = tsl.mix(tsl.float(0.68), tsl.float(1), near);
    mat.colorNode = tsl.mix(tsl.vec3(1.0, 0.66, 0.24), tsl.vec3(1.6, 0.8, 0.12), near).add(foot.mul(0.6));
    mat.opacityNode = fade.mul(rays.mul(0.45).add(0.55)).mul(pulse).mul(0.85).add(foot).mul(strong).clamp(0, 0.95).mul(on);
    this.mesh = new THREE.InstancedMesh(g, mat, MOST);
    this.mesh.count = 1;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.group.name = 'food-signs';
    this.group.visible = false;
    this.group.add(this.mesh);
  }

  /** The source's foot, on the ground. */
  foot(p: readonly number[], out = new THREE.Vector3()): THREE.Vector3 {
    out.set(p[0], p[1], p[2]).normalize();
    return out.multiplyScalar(R + Math.max(0, this.ground(out.x, out.y, out.z)));
  }

  /** Per frame: `list` null when no Storehouse is being placed. */
  update(list: readonly FoodSource[] | null, now: number): void {
    const dt = Math.min(0.1, Math.max(0, now - this.last)), { t, on } = this.u;
    this.last = now;
    on.value = Math.min(1, Math.max(0, on.value + (list ? dt : -dt) / 0.45));
    this.group.visible = on.value > 0;
    if (!this.group.visible) return this.lit.clear();
    t.value = now % 7200;
    if (!list) return;
    let n = 0;
    for (const s of list) {
      if (n >= MOST) break;
      const was = this.lit.get(s.id) ?? 0, k = was + ((s.near ? 1 : 0) - was) * Math.min(1, dt * 8);
      this.lit.set(s.id, k);
      this.foot(s.p, this.v);
      this.q.setFromUnitVectors(this.y, this.v.clone().normalize());
      this.mesh.setMatrixAt(n, this.m.compose(this.v, this.q, this.one));
      this.near.setX(n++, k);
    }
    this.mesh.count = Math.max(1, n);
    if (!n) this.group.visible = false;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.near.needsUpdate = true;
  }
}
