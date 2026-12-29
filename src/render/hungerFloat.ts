/**
 * What floats where Sea's Hunger has fed: planks and thatch of drowned homes, sticks and leaves. They circle with the
 * whirlpool, are drawn in and pulled under; some come up again when it has gone quiet, drift, and sink in the end.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { dip, smooth } from './hungerRun';
import { HUES, shapeOf, type Kind } from './windLitter';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { mix, mx_noise_float, positionLocal, smoothstep, vec3 } = tsl as any;
type Raft = Exclude<Kind, 'clod'>;
const KINDS: Raft[] = ['leaf', 'straw', 'stick', 'plank'], CAP: Record<Raft, number> = { leaf: 160, straw: 90, stick: 60, plank: 90 };

/** The water a piece is on: its middle at sea level, two directions along it and up; its rim (m); how hard it turns (0..1). */
export interface Pool { at: THREE.Vector3; x: THREE.Vector3; up: THREE.Vector3; z: THREE.Vector3; r: number; whirl: number; t: number }
interface Bit { kind: Raft; pool: Pool; a: number; d: number; y: number; under: number; size: THREE.Vector3; turn: number; spin: number; seed: number; age: number; life: number; hue: THREE.Color }

const up = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

export class Flotsam {
  readonly group = new THREE.Group();
  private readonly mesh = {} as Record<Raft, THREE.InstancedMesh>;
  private readonly bits: Bit[] = [];
  constructor() {
    for (const k of KINDS) {
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, side: k === 'leaf' || k === 'straw' ? THREE.DoubleSide : THREE.FrontSide });
      mat.name = 'hunger-' + k;
      const grain: N = mx_noise_float(positionLocal.mul(k === 'plank' || k === 'stick' ? vec3(9, 9, 1.2) : vec3(4)));
      // (Soaked: darker than dry.)
      mat.colorNode = mix(vec3(0.42), vec3(0.85), smoothstep(-0.5, 0.5, grain));
      const mesh = new THREE.InstancedMesh(shapeOf(k), mat, CAP[k]);
      mesh.name = 'hunger-' + k;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.setMatrixAt(0, m.makeScale(0, 0, 0));
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 6;
      mesh.count = 1;
      mesh.visible = false;
      this.mesh[k] = mesh;
      this.group.add(mesh);
    }
    this.group.name = 'hunger-flotsam';
  }
  get count(): number { return this.bits.length; }
  /** One comes up at `at` (world), or anywhere on the water. */
  add(kind: Raft, pool: Pool, at?: THREE.Vector3): void {
    if (this.bits.reduce((n, b) => n + (b.kind === kind ? 1 : 0), 0) >= CAP[kind]) return;
    const r = Math.random(), hues = HUES[kind];
    let a = Math.random() * 6.283, d = pool.r * (0.3 + 0.6 * Math.sqrt(Math.random()));
    if (at) { p.copy(at).sub(pool.at); const x = p.dot(pool.x), z = p.dot(pool.z); a = Math.atan2(z, x) + (Math.random() - 0.5) * 0.4; d = Math.min(pool.r * 0.92, Math.hypot(x, z) * (0.7 + 0.4 * Math.random())); }
    const size = kind === 'leaf' ? new THREE.Vector3().setScalar(0.14 + 0.14 * r) : kind === 'straw' ? new THREE.Vector3().setScalar(0.8 + 0.9 * r)
      : kind === 'stick' ? new THREE.Vector3(0.07 + 0.09 * r, 0.07 + 0.09 * r, 0.7 + 1.6 * Math.random()) : new THREE.Vector3(0.16 + 0.12 * r, 0.05, 0.9 + 1.4 * Math.random());
    this.bits.push({ kind, pool, a, d, y: -1.2, under: 0, size, turn: Math.random() * 6.283, spin: (Math.random() - 0.5) * 1.6, seed: Math.random(), age: 0, life: 16 + Math.random() * 16, hue: new THREE.Color(hues[Math.floor(Math.random() * hues.length)]) });
  }
  update(dt: number, warm: boolean): void {
    const n = { leaf: 0, straw: 0, stick: 0, plank: 0 };
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i], P = b.pool, f = b.d / P.r;
      b.age += dt;
      if (b.age > b.life + 2.5) { this.bits.splice(i, 1); continue; }
      const w = P.whirl;
      b.a -= dt * (w * 1.9 / (f + 0.22) + 0.02 * (b.seed - 0.3));
      b.d += dt * (-w * (0.35 + 0.9 * (1 - f)) * (0.6 + b.seed) + (1 - w) * 0.16 * (1 - f));
      if (b.under <= 0 && w > 0.12 && b.d < P.r * 0.1) { b.under = 1; }
      // Pulled under; it comes up again further out when the water is quiet.
      if (b.under > 0) { b.y -= dt * 5; b.d = Math.max(0.3, b.d); if (w < 0.08) { b.under = 0; b.y = -1.5; b.d = P.r * (0.2 + 0.5 * b.seed); } }
      const rest = b.age > b.life ? -(b.age - b.life) * 0.5 : 0;
      if (b.under <= 0) b.y += (rest + 0.02 * Math.sin(b.age * 2.1 + b.seed * 9) - b.y) * Math.min(1, dt * 2.6);
      p.copy(P.at).addScaledVector(P.x, Math.cos(b.a) * b.d).addScaledVector(P.z, Math.sin(b.a) * b.d).normalize();
      up.copy(p);
      p.multiplyScalar(R + dip(b.d, P.r, w) + b.y);
      b.turn += b.spin * dt * (0.2 + w);
      // It leans into the slope of the whirlpool.
      const lean = Math.atan(((dip(b.d + 0.2, P.r, w) - dip(Math.max(0, b.d - 0.2), P.r, w)) / 0.4)) + 0.1 * Math.sin(b.age * 1.7 + b.seed * 5) * (0.3 + w);
      q.setFromUnitVectors(Y, up).multiply(qa.setFromAxisAngle(s.set(-Math.sin(b.a), 0, Math.cos(b.a)), lean)).multiply(qa.setFromAxisAngle(Y, b.turn));
      if (b.under > 0) q.multiply(qa.setFromAxisAngle(X, Math.min(1.3, -b.y * 0.5)));
      const mesh = this.mesh[b.kind], j = n[b.kind]++;
      mesh.setMatrixAt(j, m.compose(p, q, s.copy(b.size)));
      mesh.setColorAt(j, b.hue);
    }
    for (const k of KINDS) { const mesh = this.mesh[k]; mesh.count = Math.max(1, n[k]); mesh.visible = n[k] > 0 || warm; if (n[k]) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; } }
  }
}
void smooth;
