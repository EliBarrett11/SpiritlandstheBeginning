/**
 * What a Whirlwind carries: leaves, sticks and clods off the ground, thatch and planks off homes. The storm draws each
 * in, whirls it up round itself and throws it out at the top; when the storm ends everything hangs for a moment and then
 * rains down, the leaves last. Solid and lit like everything else. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Ground } from './swarmGround';
import { R } from './terrainMath';
import { HANG_S, radiusAt, type Land } from './windRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { mix, mx_noise_float, positionLocal, smoothstep, vec3 } = tsl as any;

export type Kind = 'leaf' | 'straw' | 'stick' | 'plank' | 'clod';
const KINDS: Kind[] = ['leaf', 'straw', 'stick', 'plank', 'clod'];
const CAP: Record<Kind, number> = { leaf: 340, straw: 170, stick: 80, plank: 60, clod: 130 };
/** How the air holds it back as it falls (1/s), how fast it falls (m/s²). */
const FALL: Record<Kind, readonly [number, number]> = { leaf: [2.6, 4.2], straw: [1.5, 7], stick: [0.35, 11], plank: [0.2, 12], clod: [0.12, 13] };

/** Where a storm is, for what it carries. */
export interface Carrier { foot: THREE.Vector3; x: THREE.Vector3; up: THREE.Vector3; z: THREE.Vector3; size: number; middle: (y: number) => readonly [number, number]; k: number; pace: number; e: number }

interface Bit {
  kind: Kind; storm: Carrier | null; hang: number;
  a: number; y: number; off: number; far: number; climb: number; top: number;
  x: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; spin: number; size: THREE.Vector3; hue: THREE.Color; age: number; lay: number; seed: number;
}
const rnd = (s: number): number => (Math.random() * 2 - 1) * s, up = new THREE.Vector3(), turn = new THREE.Quaternion(), was = new THREE.Vector3();

function leaf(): THREE.BufferGeometry {
  // A leaf folded along its middle and curled up at its tip.
  const p = [[0, 0, -0.5], [0.24, 0.07, -0.1], [0.2, 0.1, 0.2], [0, 0.12, 0.55], [-0.2, 0.1, 0.2], [-0.24, 0.07, -0.1], [0, 0, 0]], t = [[0, 1, 6], [1, 2, 6], [2, 3, 6], [3, 4, 6], [4, 5, 6], [5, 0, 6]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.flatMap((f) => f.flatMap((i) => p[i])), 3));
  g.computeVertexNormals();
  return g;
}
function straw(): THREE.BufferGeometry {
  const v: number[] = [];
  for (let k = 0; k < 7; k++) {
    const x = rnd(0.13), y = rnd(0.07), a = rnd(0.28), l = 0.36 + Math.random() * 0.16, w = 0.016, dx = Math.sin(a) * l, dz = Math.cos(a) * l;
    v.push(x - dx - w, y, -dz, x - dx + w, y, -dz, x + dx + w, y + 0.03, dz, x - dx - w, y, -dz, x + dx + w, y + 0.03, dz, x + dx - w, y + 0.03, dz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
function clod(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1), a = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = 1 + 0.26 * Math.sin(x * 17 + z * 11) + 0.2 * Math.sin(y * 23 - x * 13); a.setXYZ(i, x * k, y * k * 0.72, z * k); }
  g.computeVertexNormals();
  return g;
}
function plank(): THREE.BufferGeometry {
  // Split at one end.
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 4), a = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) if (a.getZ(i) > 0.45) a.setZ(i, 0.5 - 0.22 * Math.abs(Math.sin(a.getX(i) * 9 + 1)));
  g.computeVertexNormals();
  return g;
}
export const HUES: Record<Kind, readonly string[]> = {
  leaf: ['#5d7a2c', '#7d8c34', '#a08a36', '#8a5a26', '#3f5f26'], straw: ['#b89a5c', '#9c7f45', '#cdb478'], stick: ['#4a3524', '#5e4630', '#3a2a1e'], plank: ['#7a5a3a', '#64482d', '#8e6d49'], clod: ['#ffffff'],
};

export const shapeOf = (k: Kind): THREE.BufferGeometry => (k === 'leaf' ? leaf() : k === 'straw' ? straw() : k === 'stick' ? new THREE.CylinderGeometry(0.5, 0.36, 1, 5, 1).rotateX(Math.PI / 2) : k === 'plank' ? plank() : clod());

export class WindLitter {
  readonly group = new THREE.Group();
  private readonly mesh = {} as Record<Kind, THREE.InstancedMesh>;
  private readonly bits: Bit[] = [];
  private readonly n = {} as Record<Kind, number>;
  private readonly m = new THREE.Matrix4();
  /** What just came down, and where (for the patter's dust). */
  landed = 0;

  constructor(private readonly ground: Ground) {
    for (const k of KINDS) {
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: k === 'leaf' || k === 'straw' ? THREE.DoubleSide : THREE.FrontSide });
      mat.name = 'wind-' + k;
      const grain: N = mx_noise_float(positionLocal.mul(k === 'plank' || k === 'stick' ? vec3(9, 9, 1.2) : vec3(4)));
      mat.colorNode = mix(vec3(0.62), vec3(1.25), smoothstep(-0.5, 0.5, grain));
      const mesh = new THREE.InstancedMesh(shapeOf(k), mat, CAP[k]);
      mesh.name = 'wind-' + k;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.count = 1;
      mesh.visible = false;
      this.mesh[k] = mesh; this.n[k] = 0;
      this.group.add(mesh);
    }
    this.group.name = 'wind-litter';
  }
  get count(): number { return this.bits.length; }

  private make(kind: Kind, land: Land): Bit | null {
    if (this.n[kind] >= CAP[kind]) return null;
    this.n[kind]++;
    const r = Math.random(), size = kind === 'leaf' ? new THREE.Vector3().setScalar(0.13 + 0.14 * r) : kind === 'straw' ? new THREE.Vector3(1, 1, 1).multiplyScalar(0.6 + 0.8 * r)
      : kind === 'stick' ? new THREE.Vector3(0.05 + 0.05 * r, 0.05 + 0.05 * r, 0.5 + 1.3 * Math.random()) : kind === 'plank' ? new THREE.Vector3(0.14 + 0.1 * r, 0.035, 0.7 + 1.1 * Math.random()) : new THREE.Vector3(0.1 + 0.2 * r * r, 0.1 + 0.16 * r * r, 0.1 + 0.2 * r * r);
    const hue = new THREE.Color(HUES[kind][Math.floor(Math.random() * HUES[kind].length)]);
    if (kind === 'clod') hue.setRGB(land.deep[0] * 1.6, land.deep[1] * 1.6, land.deep[2] * 1.6);
    return { kind, storm: null, hang: 0, a: 0, y: 0, off: 0, far: 0, climb: 0, top: 0, x: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion().setFromAxisAngle(up.set(rnd(1), rnd(1), rnd(1)).normalize().clone(), Math.random() * 6), axis: new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), spin: 3 + Math.random() * 9, size, hue, age: 0, lay: 4 + Math.random() * 6, seed: Math.random() };
  }

  /** A storm lifts one from the ground near its foot, or from a place (a home it tears at). */
  lift(kind: Kind, s: Carrier, land: Land, from?: THREE.Vector3): void {
    const b = this.make(kind, land);
    if (!b) return;
    b.storm = s; b.off = Math.random() ** 1.5 * 1.9; b.climb = (kind === 'leaf' || kind === 'straw' ? 3.4 : 2.4) * (0.6 + Math.random() * 0.8); b.top = 7 + Math.random() * 17;
    if (from) {
      const d = from.clone().sub(s.foot).divideScalar(s.size), x = d.dot(s.x), z = d.dot(s.z);
      b.y = Math.max(0.2, d.dot(s.up)); b.a = Math.atan2(z, x); b.far = Math.max(0, Math.hypot(x, z) - radiusAt(b.y, 0) - b.off);
    } else { b.a = Math.random() * 6.283; b.y = 0.05; b.far = 1.5 + Math.random() * 4.5; }
    this.bits.push(b);
  }

  update(dt: number): void {
    this.landed = 0;
    if (!this.bits.length && !KINDS.some((k) => this.mesh[k].visible)) return;
    for (const b of this.bits) {
      b.age += dt;
      if (b.storm) this.ride(b, b.storm, dt); else if (b.lay > 0 && b.hang > -1) this.fall(b, dt); else b.lay -= dt;
    }
    const at = {} as Record<Kind, number>;
    for (const k of KINDS) at[k] = 0;
    for (let i = this.bits.length - 1; i >= 0; i--) if (this.bits[i].lay < -1) { this.n[this.bits[i].kind]--; this.bits.splice(i, 1); }
    for (const b of this.bits) {
      const k = Math.min(1, b.age * 3) * Math.min(1, Math.max(0, 1 + b.lay)), mesh = this.mesh[b.kind], i = at[b.kind]++;
      mesh.setMatrixAt(i, this.m.compose(b.x, b.q, was.copy(b.size).multiplyScalar(Math.max(0.001, k))));
      mesh.setColorAt(i, b.hue);
    }
    for (const k of KINDS) { const mesh = this.mesh[k]; mesh.count = Math.max(1, at[k]); mesh.visible = at[k] > 0; if (at[k]) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; } }
  }

  /** Round and up with the storm. */
  private ride(b: Bit, s: Carrier, dt: number): void {
    const pace = s.e > 0 ? Math.max(0, 1 - s.e * 2.2) : s.pace;
    was.copy(b.x);
    b.far *= Math.exp(-dt * 1.5 * pace);
    b.y += b.climb * dt * pace * (b.far > 1.5 ? 0.25 : 1);
    const r = radiusAt(b.y, s.k) + b.off + b.far, [mx, mz] = s.middle(b.y), w = (9.5 / (r + 1.2)) * pace;
    // (The way the storm itself turns.)
    b.a -= w * dt;
    b.x.copy(s.foot).addScaledVector(s.x, (Math.cos(b.a) * r + mx) * s.size).addScaledVector(s.z, (Math.sin(b.a) * r + mz) * s.size).addScaledVector(s.up, (b.y + 0.3 * Math.sin(b.age * 5 + b.seed * 9)) * s.size);
    this.above(b);
    b.q.premultiply(turn.setFromAxisAngle(b.axis, b.spin * dt * (0.25 + 0.75 * pace))).normalize();
    const done = s.e > HANG_S + b.seed * 0.35, out = s.e <= 0 && b.y > b.top;
    if (!done && !out) return;
    b.storm = null;
    if (out) b.v.copy(b.x).sub(was).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 11).addScaledVector(s.x, Math.cos(b.a) * 3).addScaledVector(s.z, Math.sin(b.a) * 3).addScaledVector(s.up, 1.5);
    else b.v.set(rnd(0.8), rnd(0.8), rnd(0.8));
  }

  private above(b: Bit): boolean {
    up.copy(b.x).normalize();
    const h = this.ground(up.x, up.y, up.z), low = R + Math.max(0, h) + (b.kind === 'leaf' ? 0.04 : b.size.y * 0.4);
    if (b.x.length() >= low) return false;
    b.x.copy(up).multiplyScalar(low);
    if (h < 0) b.lay = Math.min(b.lay, 1.2);
    return true;
  }

  private fall(b: Bit, dt: number): void {
    const [drag, g] = FALL[b.kind];
    up.copy(b.x).normalize();
    b.v.addScaledVector(up, -g * dt).multiplyScalar(Math.max(0, 1 - drag * dt));
    b.x.addScaledVector(b.v, dt);
    // Leaves swing from side to side on the way down.
    if (b.kind === 'leaf') b.x.addScaledVector(was.copy(b.axis).cross(up), Math.cos(b.age * 3.1 + b.seed * 9) * 1.3 * dt);
    b.q.premultiply(turn.setFromAxisAngle(b.axis, b.spin * dt * (b.kind === 'leaf' ? 0.4 : 0.8))).normalize();
    if (!this.above(b)) return;
    if (-b.v.dot(up) > 3 && b.kind !== 'leaf' && b.kind !== 'straw' && b.hang === 0) { b.v.addScaledVector(up, -b.v.dot(up) * 1.28).multiplyScalar(0.55); b.spin *= 0.5; b.hang = 0.5; this.landed++; return; }
    // Down: it lies flat.
    b.hang = -2; this.landed++;
    b.q.setFromUnitVectors(was.set(0, 1, 0), up).multiply(turn.setFromAxisAngle(was.set(0, 1, 0), b.seed * 6.283));
  }
}
