/**
 * Step 7e: fire. The Emberthrower's flames in the palms, thrown fireballs (an arc, a trail, a burst where they land),
 * a flame trail on a swipe, and the Shade's ground fires. All particles, CPU-simulated, in two instanced meshes:
 * flames and embers (additive, bright, so the bloom carries the glow) and smoke (normal blending, soft, dark).
 * Step 8: they light their surroundings through the shared fire light list (fireLight.ts): palms, fireballs, ground fires.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';
import type { FireSource } from './fireLight';
import { farBoost } from './farFx';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { attribute, instanceColor, length, max: atLeast, positionWorld, sin, smoothstep, uv: uvNode, vec2 } = tsl as any;

interface Bit {
  x: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  grow: number;
  /** Colour at birth (hot) and at death (cool); upward pull (m/s2, buoyancy); drag. */
  c0: THREE.Color;
  c1: THREE.Color;
  up: number;
  drag: number;
  /** Smoke: which ragged shape (0..100) and how it lies (radians). Set as it is born. */
  seed?: number;
  turn?: number;
  /** Smoke: the ground under it, m from the planet's middle. */
  floor?: number;
}

interface Ball {
  x: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
}

interface Blaze {
  at: THREE.Vector3;
  t: number;
  life: number;
  size: number;
}

const HOT = new THREE.Color(5.5, 3.4, 1.2);
const WARM = new THREE.Color(3.2, 1.1, 0.25);
const DEEP = new THREE.Color(0.6, 0.12, 0.02);
const EMBER = new THREE.Color(4, 1.4, 0.3);
const SMOKE0 = new THREE.Color(0.16, 0.14, 0.12);
const SMOKE1 = new THREE.Color(0.32, 0.31, 0.3);

const Z = new THREE.Vector3(0, 0, 1);

class Particles {
  readonly mesh: THREE.InstancedMesh;
  readonly bits: Bit[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly q = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  /** Smoke: each puff's shape number, how solid it is now, the ground under it and how high it thins out over it (m). */
  private readonly puff: THREE.InstancedBufferAttribute | null = null;
  private frame = 0;
  constructor(readonly max: number, additive: boolean, name: string, private readonly floorAt: (p: THREE.Vector3) => number) {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide });
    const d = length(uvNode().sub(0.5)).mul(2);
    mat.colorNode = instanceColor;
    const g = new THREE.PlaneGeometry(1, 1);
    if (additive) mat.opacityNode = smoothstep(1, 0.0, d).pow(1.8);
    else {
      // A torn, wispy puff, never a clean disc: folds of waves bent by one another (cheap, no texture) eat into the
      // soft round shape from its edge, each puff from its own seed.
      this.puff = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('puff', this.puff);
      const seed = attribute('puff', 'vec4').x;
      const p = uvNode().sub(0.5).mul(2).add(vec2(seed, seed.mul(1.7)));
      const bend = vec2(sin(p.y.mul(3.1).add(seed)), sin(p.x.mul(2.7).add(seed.mul(2.3)))).mul(0.45);
      const w = p.add(bend);
      const coarse = sin(w.x.mul(3.6)).mul(sin(w.y.mul(4.1).add(1.3)));
      const fine = sin(w.x.mul(8.3).add(w.y.mul(3.7))).mul(sin(w.y.mul(9.1).sub(w.x.mul(2.9))));
      // It thins out as it nears the ground, so the ground never cuts it off in a straight line.
      const over = length(positionWorld).sub(attribute('puff', 'vec4').z).div(atLeast(attribute('puff', 'vec4').w, 0.01));
      const clear = smoothstep(0, 1, over);
      const body = d.oneMinus().add(coarse.mul(0.3)).add(fine.mul(0.08));
      mat.opacityNode = smoothstep(0, 1, body).mul(smoothstep(1, 0.7, d)).mul(attribute('puff', 'vec4').y).mul(clear);
    }
    mat.name = name;
    mat.fog = true;
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false;
    // Never zero instances (the pipeline would build the first time one appears: a hitch).
    this.mesh.count = 1;
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    this.mesh.name = name;
  }
  add(b: Bit): void {
    if (this.bits.length >= this.max - 1) this.bits.shift();
    if (this.puff) {
      b.seed = Math.random() * 100;
      b.turn = Math.random() * Math.PI * 2;
      b.floor = this.floorAt(b.x);
    }
    this.bits.push(b);
  }
  update(dt: number, camera: THREE.Camera, smoke: boolean): void {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.bits.splice(i, 1);
        continue;
      }
      const up = this.s.copy(b.x).normalize();
      b.v.multiplyScalar(Math.max(0, 1 - b.drag * dt)).addScaledVector(up, b.up * dt);
      b.x.addScaledVector(b.v, dt);
    }
    this.q.copy(camera.quaternion);
    this.frame++;
    let n = 1;
    for (const b of this.bits) {
      const k = b.age / b.life;
      const env = smoke ? Math.min(1, k * 4) * (1 - k) : Math.min(1, k * 10) * (1 - k) ** 1.2;
      // Step 17e: bigger far away (farFx.ts), so fire and smoke read from the planet view.
      const sz = (b.size + b.grow * b.age) * farBoost(camera.position, b.x);
      let q = this.q;
      if (this.puff) {
        // It turns slowly as it drifts, comes in softly and thins away (it used to shrink to nothing).
        q = this.spin.setFromAxisAngle(Z, b.turn! + (b.seed! > 50 ? 0.35 : -0.35) * b.age).premultiply(this.q);
        // (The ground may move under it and it drifts: looked up again every 16 frames.)
        if ((n + this.frame) % 16 === 0) b.floor = this.floorAt(b.x);
        this.puff.setXYZW(n, b.seed!, 0.7 * Math.min(1, k * 6) * Math.min(1, (1 - k) * 1.8), b.floor!, sz * 0.45);
      }
      this.m.compose(b.x, q, this.s.set(sz, sz, sz));
      this.mesh.setMatrixAt(n, this.m);
      this.c.copy(b.c0).lerp(b.c1, k).multiplyScalar(smoke ? 1 : env);
      this.mesh.setColorAt(n, this.c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.puff) this.puff.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export class FireFx {
  readonly group = new THREE.Group();
  private readonly floorAt = (p: THREE.Vector3): number => {
    const l = p.length() || 1;
    return R + Math.max(0, this.ground(p.x / l, p.y / l, p.z / l));
  };
  private readonly flames = new Particles(1400, true, 'fire-flames', this.floorAt);
  private readonly smoke = new Particles(800, false, 'fire-smoke', this.floorAt);
  private readonly balls: Ball[] = [];
  private readonly blazes: Blaze[] = [];
  private readonly t = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  /** Ground height (m above the planet radius) at a unit direction. */
  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.add(this.flames.mesh, this.smoke.mesh);
    this.group.name = 'fire';
  }
  get count(): number { return this.flames.bits.length + this.smoke.bits.length; }
  get fireballs(): number { return this.balls.length; }
  get blazesOn(): number { return this.blazes.length; }

  private rnd(s: number): THREE.Vector3 {
    return this.u.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(s);
  }

  private flame(x: THREE.Vector3, v: THREE.Vector3, size: number, life: number, up = 2.2): void {
    const hot = Math.random();
    this.flames.add({ x: x.clone(), v: v.clone(), age: 0, life, size, grow: -size / life * 0.7, c0: hot > 0.3 ? HOT : WARM, c1: DEEP, up, drag: 2.5 });
  }

  private smokePuff(x: THREE.Vector3, size: number, life: number): void {
    this.smoke.add({ x: x.clone(), v: this.rnd(0.3).clone(), age: 0, life, size, grow: size * 1.4, c0: SMOKE0, c1: SMOKE1, up: 0.9, drag: 1.2 });
  }

  /** Step 8: palms burning since the last update (for the light list). */
  private palms: { at: THREE.Vector3; s: number }[] = [];
  private lastPalms: { at: THREE.Vector3; s: number }[] = [];

  /** Step 8: this frame's fire lights: burning palms, fireballs in flight, ground fires. */
  lights(out: FireSource[]): void {
    let k = 0;
    for (const p of this.lastPalms) out.push({ x: p.at.x, y: p.at.y, z: p.at.z, r: 3.2 * p.s, g: 1.3 * p.s, b: 0.35 * p.s, range: 5, flicker: 0.35, seed: k++ * 1.7 });
    for (const b of this.balls) out.push({ x: b.x.x, y: b.x.y, z: b.x.z, r: 14, g: 5.5, b: 1.4, range: 9, flicker: 0.25, seed: k++ * 1.7 });
    for (const z of this.blazes) {
      const s = Math.min(1, z.t / 0.8) * Math.min(1, (z.life - z.t) / 1.5) * z.size;
      const up = this.t.copy(z.at).normalize();
      out.push({ x: z.at.x + up.x * 0.6, y: z.at.y + up.y * 0.6, z: z.at.z + up.z * 0.6, r: 22 * s, g: 8.5 * s, b: 2.2 * s, range: 11, flicker: 0.4, seed: k++ * 1.7 });
    }
  }

  /** Flames in a palm this frame (strength 0..1; dt for the rate). */
  palm(at: THREE.Vector3, strength: number, dt: number): void {
    if (strength > 0.05 && this.palms.length < 16) this.palms.push({ at: at.clone(), s: strength });
    const n = Math.random() < strength * dt * 70 ? 1 + (Math.random() < strength * 0.5 ? 1 : 0) : 0;
    for (let i = 0; i < n; i++) this.flame(this.t.copy(at).add(this.rnd(0.05)), this.rnd(0.2), 0.05 + 0.07 * strength, 0.35 + Math.random() * 0.25, 2.6);
    if (Math.random() < strength * dt * 1.5) this.smokePuff(this.t.copy(at).addScaledVector(at.clone().normalize(), 0.25), 0.08, 1.6);
  }

  /** A trail of flame along a swipe (the hand this frame). */
  trail(at: THREE.Vector3, dt: number): void {
    const n = Math.ceil(dt * 160);
    for (let i = 0; i < n; i++) this.flame(this.t.copy(at).add(this.rnd(0.08)), this.rnd(0.4), 0.09, 0.3 + Math.random() * 0.2, 1.5);
  }

  /** A fireball from a palm to a point (world): an arc of flight time flight s. */
  throw(from: THREE.Vector3, to: THREE.Vector3, flight = 0.9): void {
    const up = from.clone().normalize();
    // v so that x(t) = from + v t - 1/2 g up t^2 lands on to at t = flight (g = 9.8 along -up).
    const v = to.clone().sub(from).divideScalar(flight).addScaledVector(up, 0.5 * 9.8 * flight);
    this.balls.push({ x: from.clone(), v, t: 0 });
  }

  /** A fire on the ground (the Shade's), for life s. */
  blaze(at: THREE.Vector3, life = 8, size = 1): void {
    this.blazes.push({ at: at.clone(), t: 0, life, size });
  }

  /** Step 10b: something struck by fire smoulders: a few curls of smoke and sparks (no fire spreads). */
  smoulder(at: THREE.Vector3, n = 6): void {
    const up = at.clone().normalize();
    for (let i = 0; i < n; i++) this.smokePuff(at.clone().add(this.rnd(0.35)).addScaledVector(up, 0.2 + Math.random() * 0.4), 0.18, 2.2 + Math.random() * 1.6);
    for (let i = 0; i < n; i++) {
      const v = this.rnd(1.5).clone().addScaledVector(up, 1 + Math.random() * 1.5);
      this.flames.add({ x: at.clone().add(this.rnd(0.3)), v, age: 0, life: 0.6 + Math.random() * 0.6, size: 0.02, grow: 0, c0: EMBER, c1: DEEP, up: -3, drag: 0.8 });
    }
  }

  /**
   * Step 12a: soft puffs (normal blending) of a colour: dust and soil where the ground rises, spray where it leaves
   * the sea, smoke and ash over a crater. n puffs within spread m, size m, life s, rising at up m/s2.
   */
  puffs(at: THREE.Vector3, n: number, spread: number, size: number, life: number, c0: THREE.Color, c1: THREE.Color, up = 0.6, rise = 0.6): void {
    const nrm = this.t.copy(at).normalize().clone();
    for (let i = 0; i < n; i++) {
      const v = this.rnd(0.8).clone().addScaledVector(nrm, rise * (0.5 + Math.random()));
      this.smoke.add({ x: at.clone().add(this.rnd(spread * 2)).addScaledVector(nrm, Math.random() * 0.3), v, age: 0, life: life * (0.7 + 0.6 * Math.random()), size, grow: size * 1.2, c0, c1, up, drag: 1.4 });
    }
  }

  /** Step 27 (Sky Spear): one smoke puff of a colour with its own velocity (storm knot, dust ring): v m/s, size m,
   *  grow m/s, life s, up = pull up m/s2, drag per s. */
  cloud(at: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number, c0: THREE.Color, c1: THREE.Color, up = 0, drag = 1): void {
    this.smoke.add({ x: at.clone(), v: v.clone(), age: 0, life, size, grow, c0, c1, up, drag });
  }

  /** Step 12a: sparks (additive embers) thrown up from a point; speed m/s. */
  sparks(at: THREE.Vector3, n: number, speed = 6, life = 1.4): void {
    const up = this.t.copy(at).normalize().clone();
    for (let i = 0; i < n; i++) {
      const v = this.rnd(speed * 0.6).clone().addScaledVector(up, speed * (0.6 + Math.random() * 0.6));
      this.flames.add({ x: at.clone().add(this.rnd(0.6)), v, age: 0, life: life * (0.6 + Math.random() * 0.6), size: 0.03, grow: 0, c0: EMBER, c1: DEEP, up: -5, drag: 0.4 });
    }
  }

  /** Spell book batch 2: a soft glowing mote (additive) of a colour: velocity v (m/s), size m, life s, pull up m/s2. */
  glow(at: THREE.Vector3, v: THREE.Vector3, size: number, life: number, c0: THREE.Color, c1: THREE.Color, up = 0, drag = 1): void {
    this.flames.add({ x: at.clone(), v: v.clone(), age: 0, life, size, grow: 0, c0, c1, up, drag });
  }

  /** Step 12a: low flames licking over hot ground (lava): n flames within spread m. */
  licks(at: THREE.Vector3, n: number, spread: number, size = 0.25): void {
    for (let i = 0; i < n; i++) this.flame(this.t.copy(at).add(this.rnd(spread * 2)), this.rnd(0.3), size * (0.6 + Math.random() * 0.6), 0.4 + Math.random() * 0.4, 1.8);
  }

  /** A burst where a fireball lands. */
  burst(at: THREE.Vector3): void {
    const up = at.clone().normalize();
    for (let i = 0; i < 46; i++) {
      const v = this.rnd(7).clone().addScaledVector(up, 2 + Math.random() * 3);
      this.flame(at.clone().add(this.rnd(0.2)), v, 0.18 + Math.random() * 0.16, 0.45 + Math.random() * 0.35, 1);
    }
    for (let i = 0; i < 18; i++) {
      const v = this.rnd(9).clone().addScaledVector(up, 3 + Math.random() * 4);
      this.flames.add({ x: at.clone(), v, age: 0, life: 0.9 + Math.random() * 0.8, size: 0.025, grow: 0, c0: EMBER, c1: DEEP, up: -6, drag: 0.6 });
    }
    for (let i = 0; i < 10; i++) this.smokePuff(at.clone().add(this.rnd(0.8)).addScaledVector(up, 0.4), 0.4, 2.5 + Math.random() * 1.5);
    // A short fire where it landed.
    this.blaze(at, 2.5, 0.6);
  }

  update(dt: number, camera: THREE.Camera): void {
    this.lastPalms = this.palms;
    this.palms = [];
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.t += dt;
      const up = this.t.copy(b.x).normalize();
      b.v.addScaledVector(up, -9.8 * dt);
      b.x.addScaledVector(b.v, dt);
      // The ball: a hot core and a trail.
      for (let k = 0; k < 3; k++) this.flame(b.x.clone().add(this.rnd(0.12)), this.rnd(0.6), 0.2, 0.25 + Math.random() * 0.15, 0.5);
      if (Math.random() < dt * 20) this.smokePuff(b.x, 0.12, 1.2);
      const d = this.u.copy(b.x).normalize();
      const g = R + this.ground(d.x, d.y, d.z);
      if (b.x.length() <= g + 0.1 || b.t > 4) {
        this.burst(d.multiplyScalar(g + 0.1).clone());
        this.balls.splice(i, 1);
      }
    }
    for (let i = this.blazes.length - 1; i >= 0; i--) {
      const z = this.blazes[i];
      z.t += dt;
      if (z.t >= z.life) {
        this.blazes.splice(i, 1);
        continue;
      }
      const k = Math.min(1, z.t / 0.8) * Math.min(1, (z.life - z.t) / 1.5);
      const n = Math.random() < dt * 60 * k * z.size ? 2 : 0;
      for (let j = 0; j < n; j++) this.flame(this.t.copy(z.at).add(this.rnd(0.6 * z.size)), this.rnd(0.3), (0.16 + Math.random() * 0.14) * z.size, 0.5 + Math.random() * 0.4, 2.2);
      if (Math.random() < dt * 4 * k) this.smokePuff(this.t.copy(z.at).addScaledVector(z.at.clone().normalize(), 1.2), 0.3 * z.size, 3);
    }
    this.flames.update(dt, camera, false);
    this.smoke.update(dt, camera, true);
  }
}
