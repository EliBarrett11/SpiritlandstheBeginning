/**
 * Wisps of dark smoke (step 163 on), for the spells of shadow: torn shreds that turn, draw out and thin away, their
 * shape made by noise, where the fire's own round puffs would show as dots. One instanced mesh of squares facing the
 * camera. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, length, mix, mx_noise_float, smoothstep, uv, varying, vec2, vec3 } = tsl as any;

interface Wisp { x: THREE.Vector3; v: THREE.Vector3; size: number; grow: number; age: number; life: number; k: number; seed: number; turn: number }

export class Wisps {
  readonly mesh: THREE.InstancedMesh;
  private readonly list: Wisp[] = [];
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  /** dark: the smoke; edge: what its thin parts take on. */
  constructor(name: string, dark: THREE.Color, edge: THREE.Color, private readonly cap: number) {
    const g = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('wI', this.info);
    const I: N = varying(attribute('wI', 'vec3')), age: N = I.x, seed: N = I.y;
    const p: N = uv().mul(2).sub(1), r: N = length(p);
    const n1: N = mx_noise_float(vec3(p.mul(1.5).add(vec2(seed.mul(41), seed.mul(17))), age.mul(0.9)));
    const n2: N = mx_noise_float(vec3(p.mul(4.2).add(n1.mul(1.3)).add(seed.mul(63)), age.mul(1.7)));
    const body: N = float(0.95).sub(r).add(n1.mul(0.75)).add(n2.mul(0.35)).sub(age.mul(0.55));
    const thick: N = smoothstep(0, 0.75, body).mul(smoothstep(1, 0.7, r));
    mat.colorNode = mix(vec3(edge.r, edge.g, edge.b), vec3(dark.r, dark.g, dark.b), smoothstep(0.05, 0.6, thick));
    mat.opacityNode = thick.mul(I.z).mul(smoothstep(0, 0.12, age)).mul(smoothstep(1, 0.55, age));
    mat.fog = true;
    mat.name = name;
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** One at x: v m/s, size m, grow m/s, life s, k how thick 0..1. */
  add(x: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number, k: number): void {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push({ x: x.clone(), v: v.clone(), size, grow, age: 0, life, k, seed: Math.random(), turn: (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.8) });
  }

  update(dt: number, camera: THREE.Camera): void {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      w.age += dt;
      if (w.age >= w.life) this.list.splice(i, 1);
    }
    for (const w of this.list) {
      w.v.multiplyScalar(Math.max(0, 1 - 1.4 * dt));
      w.x.addScaledVector(w.v, dt);
      this.spin.setFromAxisAngle(Z, w.seed * 6.28 + w.turn * w.age);
      this.q.copy(camera.quaternion).multiply(this.spin);
      this.mesh.setMatrixAt(n, this.m.compose(w.x, this.q, this.s.setScalar((w.size + w.grow * w.age) * 1.5)));
      this.info.setXYZ(n++, w.age / w.life, w.seed, w.k);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}
const Z = new THREE.Vector3(0, 0, 1);
