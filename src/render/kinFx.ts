/**
 * Step 7c: the Kin's small effects. Wood chips at an axe stroke, dust where a hammer or digging stick strikes and
 * under running feet, splashes and ripples when wading, a splash and bubbles when someone drowns, a puff where a
 * thrown body lands.
 *
 * Two instanced meshes, CPU-simulated:
 * - bits: small low-poly lumps (chips, dust, droplets, bubbles), each flying, falling, swelling or shrinking away;
 * - ripples: flat rings on the sea surface that spread and fade.
 * Both are capped; when full, the oldest goes.
 */
import * as THREE from 'three/webgpu';
import { R } from './terrainMath';

export type FxKind = 'chip' | 'dust' | 'dirt' | 'drop' | 'bubble' | 'puff' | 'needle' | 'leaf' | 'blood' | 'spark' | 'spirit' | 'grit' | 'cinder';

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  /** Seconds lived and to live; size now and its growth per second; gravity (m/s2 along -up); colour. */
  t: number;
  life: number;
  size: number;
  grow: number;
  g: number;
  drag: number;
  col: THREE.Color;
  /** Bubbles stop at the surface. */
  float: boolean;
  /** Step 25b: blood stays a few seconds as a small dark mark where it lands. */
  stain?: boolean;
}

interface Ripple {
  p: THREE.Vector3;
  t: number;
  life: number;
  r0: number;
  r1: number;
}

const BITS = 600;
const RIPPLES = 96;

const COLS: Record<FxKind, number> = {
  chip: 0xc9a777,
  dust: 0x9a8670,
  dirt: 0x6b5541,
  drop: 0xdfe8ec,
  bubble: 0xe6f0f2,
  puff: 0x8f7e69,
  // Step 9a: a tree falling (pine needles, birch leaves).
  needle: 0x47512b,
  leaf: 0x7c8636,
  // Step 25b: hit feedback (dark blood flecks, no gore; pale stone and wood chips off a blocked blow).
  blood: 0x4a0b08,
  spark: 0xd9ccb0,
  // Step 207: one won over by a Truthsinger: golden motes rising round them.
  spirit: 0xff9e1c,
  // Step 207: dust beaten out of hide and hair by a blow: a quick spray of specks that falls, no floating lumps.
  grit: 0xb09c82,
  // Step 207: glowing cinders off an Emberthrower's burning hand as it lands.
  cinder: 0xff6a12,
};

export class KinFx {
  readonly group = new THREE.Group();
  private readonly bits: Bit[] = [];
  private readonly ripples: Ripple[] = [];
  private readonly bitMesh: THREE.InstancedMesh;
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor() {
    const bitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    this.bitMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), bitMat, BITS);
    this.bitMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3), 3);
    this.bitMesh.count = 0;
    this.bitMesh.frustumCulled = false;
    this.bitMesh.name = 'kin-fx-bits';
    const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // A flat ring in the local x-z plane.
    const ring = new THREE.RingGeometry(0.86, 1, 28, 1);
    ring.rotateX(-Math.PI / 2);
    this.ringMesh = new THREE.InstancedMesh(ring, ringMat, RIPPLES);
    this.ringMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(RIPPLES * 3), 3);
    this.ringMesh.count = 0;
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 2;
    this.ringMesh.name = 'kin-fx-ripples';
    this.group.add(this.bitMesh, this.ringMesh);
  }

  get count(): number {
    return this.bits.length + this.ripples.length;
  }

  /** n bits of a kind at p, flung along dir (world, may be zero) with some spread, speed m/s. */
  burst(kind: FxKind, p: THREE.Vector3, n: number, dir: THREE.Vector3 | null, speed: number): void {
    const up = this.up.copy(p).normalize();
    for (let k = 0; k < n; k++) {
      if (this.bits.length >= BITS) this.bits.shift();
      const rnd = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2);
      const v = (dir ? dir.clone() : new THREE.Vector3()).multiplyScalar(speed * (0.6 + Math.random() * 0.6)).addScaledVector(rnd, speed * 0.45);
      const b: Bit = { p: p.clone(), v, t: 0, life: 1, size: 0.02, grow: 0, g: 9.8, drag: 0.5, col: new THREE.Color(COLS[kind]), float: false };
      switch (kind) {
        case 'chip':
          b.v.addScaledVector(up, 1.2 + Math.random() * 1.5);
          b.size = 0.012 + Math.random() * 0.014;
          b.life = 1.3 + Math.random() * 0.6;
          b.drag = 0.4;
          break;
        case 'dust':
        case 'puff':
        case 'dirt':
          // Soft lumps that swell, drift up a little and settle, then shrink away.
          b.v.multiplyScalar(0.4).addScaledVector(up, kind === 'dirt' ? 0.6 + Math.random() * 0.6 : 0.15 + Math.random() * 0.25);
          // Fine grit, not clouds (opaque lumps: kept small, 1-4 cm).
          b.size = kind === 'puff' ? 0.025 : kind === 'dirt' ? 0.022 : 0.016;
          b.grow = kind === 'dirt' ? 0 : kind === 'puff' ? 0.02 : 0.012;
          b.life = kind === 'dirt' ? 0.9 : 1.1 + Math.random() * 0.8;
          b.g = kind === 'dirt' ? 9.8 : -0.05;
          b.drag = kind === 'dirt' ? 0.5 : 2.2;
          b.col.offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
          break;
        case 'drop':
          b.v.addScaledVector(up, 1.4 + Math.random() * 1.8);
          b.size = 0.012 + Math.random() * 0.014;
          b.life = 0.7 + Math.random() * 0.4;
          b.drag = 0.2;
          break;
        case 'needle':
        case 'leaf':
          // Shaken off a falling crown: flung out, then drifting down slowly.
          b.v.multiplyScalar(0.7).addScaledVector(up, 0.4 + Math.random() * 1.2);
          b.size = kind === 'leaf' ? 0.018 + Math.random() * 0.012 : 0.008 + Math.random() * 0.008;
          b.life = 1.6 + Math.random() * 1.4;
          b.g = 1.6;
          b.drag = 2.6;
          b.col.offsetHSL(0, 0, (Math.random() - 0.5) * 0.1);
          break;
        case 'blood':
          // A few dark flecks thrown off the hit, falling to lie as a small mark for a few seconds.
          b.v.addScaledVector(up, 0.4 + Math.random() * 0.8);
          b.size = 0.008 + Math.random() * 0.01;
          b.life = 1.2;
          b.drag = 0.6;
          b.stain = true;
          b.col.offsetHSL(0, 0, (Math.random() - 0.5) * 0.04);
          break;
        case 'spark':
          // Chips off a shield: quick and light.
          b.v.addScaledVector(up, 0.6 + Math.random() * 0.8);
          b.size = 0.006 + Math.random() * 0.008;
          b.life = 0.45 + Math.random() * 0.25;
          b.drag = 0.8;
          break;
        case 'cinder':
          b.v.addScaledVector(up, 0.8 + Math.random() * 1.2);
          b.size = 0.004 + Math.random() * 0.007;
          b.life = 0.4 + Math.random() * 0.6;
          b.g = 1.2;
          b.drag = 2.2;
          b.col.multiplyScalar(2.6);
          break;
        case 'grit':
          b.v.addScaledVector(up, 0.3 + Math.random() * 0.7);
          b.size = 0.003 + Math.random() * 0.005;
          b.life = 0.35 + Math.random() * 0.3;
          b.g = 5;
          b.drag = 2.4;
          b.col.offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
          break;
        case 'spirit':
          // From all round the body, rising slowly, tiny and bright.
          b.p.addScaledVector(rnd.addScaledVector(up, -rnd.dot(up)).normalize(), 0.24 + Math.random() * 0.22).addScaledVector(up, (Math.random() - 0.5) * 0.5);
          b.v.multiplyScalar(0.3).addScaledVector(up, 0.25 + Math.random() * 0.5);
          b.size = 0.007 + Math.random() * 0.008;
          b.life = 1.1 + Math.random() * 1.1;
          b.g = -0.15;
          b.drag = 0.9;
          b.col.multiplyScalar(1.7);
          break;
        case 'bubble':
          b.v.multiplyScalar(0.2).addScaledVector(up, 0.5 + Math.random() * 0.5);
          b.size = 0.012 + Math.random() * 0.02;
          b.life = 1 + Math.random() * 0.8;
          b.g = 0;
          b.drag = 0.2;
          b.float = true;
          break;
      }
      this.bits.push(b);
    }
  }

  /** A ring spreading from r0 to r1 m on the sea surface at p (dropped onto the surface), over life s. */
  ripple(p: THREE.Vector3, r0: number, r1: number, life: number): void {
    if (this.ripples.length >= RIPPLES) this.ripples.shift();
    this.ripples.push({ p: p.clone().normalize().multiplyScalar(R + 0.012), t: 0, life, r0, r1 });
  }

  update(dt: number, ground: (x: number, y: number, z: number) => number): void {
    const up = this.up;
    let n = 0;
    const A = this.bitMesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i];
      b.t += dt;
      if (b.t >= b.life) continue;
      up.copy(b.p).normalize();
      b.v.addScaledVector(up, -b.g * dt).multiplyScalar(Math.max(0, 1 - b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      b.size += b.grow * dt;
      const r = b.p.length();
      if (b.float) {
        // Bubbles pop at the surface.
        if (r >= R) b.t = b.life;
      } else {
        const gr = R + Math.max(ground(up.x, up.y, up.z), b.col.getHex() === COLS.drop ? 0 : -1e9);
        if (r < gr + b.size * 0.5) {
          b.p.copy(up).multiplyScalar(gr + b.size * 0.5);
          b.v.multiplyScalar(0.2);
          // Droplets end where they hit the water; chips lie a moment then go.
          if (b.col.getHex() === COLS.drop) b.t = b.life;
          // Blood lies flat as a small mark, spreading a little, and fades after about 6 s.
          if (b.stain) {
            b.stain = false;
            b.v.set(0, 0, 0);
            b.g = 0;
            b.grow = 0.01;
            b.life = b.t + 6;
          }
        }
      }
      const fade = 1 - Math.max(0, (b.t - b.life * 0.6) / (b.life * 0.4));
      this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      this.s.setScalar(b.size * fade);
      this.m.compose(b.p, this.q, this.s).toArray(A, n * 16);
      this.bitMesh.setColorAt(n, b.col);
      this.bits[n] = b;
      n++;
    }
    this.bits.length = n;
    // Never zero: an empty mesh isn't drawn, so its shader would compile (a long frame) at the first dust puff.
    // A zero-size instance keeps it drawn and compiled from the start.
    if (n === 0) new THREE.Matrix4().makeScale(0, 0, 0).toArray(A, 0);
    this.bitMesh.count = Math.max(1, n);
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;
    let k = 0;
    const B = this.ringMesh.instanceMatrix.array as Float32Array;
    for (const rp of this.ripples) {
      rp.t += dt;
      if (rp.t >= rp.life) continue;
      const f = rp.t / rp.life;
      const rad = rp.r0 + (rp.r1 - rp.r0) * (1 - (1 - f) ** 2);
      up.copy(rp.p).normalize();
      this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      this.s.set(rad, 1, rad);
      this.m.compose(rp.p, this.q, this.s).toArray(B, k * 16);
      // Additive: the colour is the strength.
      this.ringMesh.setColorAt(k, this.c.setScalar(0.32 * (1 - f) * (1 - f)));
      this.ripples[k++] = rp;
    }
    this.ripples.length = k;
    if (k === 0) new THREE.Matrix4().makeScale(0, 0, 0).toArray(B, 0);
    this.ringMesh.count = Math.max(1, k);
    this.ringMesh.instanceMatrix.needsUpdate = true;
    if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
  }
}
