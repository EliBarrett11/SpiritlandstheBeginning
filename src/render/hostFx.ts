/**
 * Shadow Host's look (step 165). As she lowers her hands the light drains out of the ground at the target into a pool
 * of moving dark, with threads of it running there from her own shadow; then she raises her arms, and a warrior rises
 * out of the pool under each of eight columns of black smoke. To the player who called them they are shadows still,
 * edged with cold light (people.ts), trailing smoke as they run; to everyone else they look real. One blow, and the
 * smoke bursts and streams away.
 *
 * The threads are the shared strands (strands.ts), the smoke the fire's own; numbers and colours are in HOST_LOOK
 * (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { HOST_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { Wisps } from './wisps';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, length, mx_noise_float, smoothstep, uniform, varying, vec3 } = tsl as any;

/** A cast under way: key, her feet, the target, seconds into it, and how far they have risen 0..1. */
export interface HostCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** Where they rose: id, centre, seconds since. */
export interface HostLand { id: number; at: THREE.Vector3; t: number }
/** One of them: feet, their speed along the ground (m/s), whose, seconds since they rose, seconds left. */
export interface HostOne { id: number; feet: THREE.Vector3; vel: THREE.Vector3; own: boolean; t: number; left: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const FAR_M = 240, POOLS = 4, RINGS = 14, SPOKES = 48;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/** One pool of dark: a disc laid over the ground, its strength in its own uniform. */
interface Pool { mesh: THREE.Mesh; pos: THREE.BufferAttribute; k: N; key: string; seen: number }

export class HostFx {
  readonly group = new THREE.Group();
  readonly counts = { shades: 0 };
  private readonly S: Strands;
  private readonly smoke: Wisps;
  private readonly pools: Pool[] = [];
  private readonly uT = uniform(0);
  private t = 0;
  private frame = 0;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'shadow-host';
    this.S = new Strands('shadow-host', { core: lookColour(HOST_LOOK.darkColour), glow: lookColour(HOST_LOOK.darkColour), deep: lookColour(HOST_LOOK.darkColour), coreK: 1, glowK: 1, pace: 0.7 }, 3000);
    this.smoke = new Wisps('shadow-smoke', lookColour(HOST_LOOK.darkColour), lookColour(HOST_LOOK.smokeColour), 220);
    this.group.add(this.S.mesh, this.smoke.mesh);
  }

  /** Makes the first pool while the game loads, hidden (the first cast uses it), so the warm-up can build its pipelines. */
  prepare(): void {
    if (!this.pools.length) this.makePool().mesh.visible = false;
  }

  private num(k: string): number {
    return lookNum(HOST_LOOK, k);
  }

  private lift(x: THREE.Vector3, h: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + h);
  }

  private makePool(): Pool {
    const geo = new THREE.BufferGeometry(), n = RINGS * (SPOKES + 1), uv = new Float32Array(n * 2), idx: number[] = [];
    for (let i = 0; i < RINGS; i++) for (let j = 0; j <= SPOKES; j++) {
      const o = i * (SPOKES + 1) + j, a = (j / SPOKES) * Math.PI * 2, f = i / (RINGS - 1);
      uv[o * 2] = Math.cos(a) * f;
      uv[o * 2 + 1] = Math.sin(a) * f;
      if (i && j) idx.push(o - SPOKES - 2, o - SPOKES - 1, o - 1, o - 1, o - SPOKES - 1, o);
    }
    const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    geo.setAttribute('position', pos);
    geo.setAttribute('pU', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const uK = uniform(0), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const q: N = varying(attribute('pU', 'vec2')), d: N = length(q);
    // Dark that turns slowly on itself, its edge fingering outward; threads of cold light deep in it.
    const n1: N = mx_noise_float(vec3(q.mul(3.2), this.uT.mul(0.35))), n2: N = mx_noise_float(vec3(q.mul(7.5).add(n1), this.uT.mul(0.6)));
    const edge: N = smoothstep(1, 0.45, d.add(n1.mul(0.24)).add(n2.mul(0.1)));
    const c = lookColour(HOST_LOOK.darkColour), l = lookColour(HOST_LOOK.lightColour);
    const vein: N = smoothstep(0.018, 0, n2.add(n1.mul(0.4)).abs()).mul(smoothstep(0.05, 0.45, mx_noise_float(vec3(q.mul(1.7).add(9.1), this.uT.mul(0.5))))).mul(edge).mul(this.num('vein'));
    m.colorNode = vec3(c.r, c.g, c.b).add(vec3(l.r, l.g, l.b).mul(vein));
    m.opacityNode = edge.mul(smoothstep(float(1.02), float(0.9), d)).mul(uK).mul(0.93);
    m.fog = true;
    m.name = 'shadow-pool';
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    const p: Pool = { mesh, pos, k: uK, key: '', seen: -2 };
    this.pools.push(p);
    this.group.add(mesh);
    return p;
  }

  /** The pool for one cast (or the landing it became), laid over the ground at `at`. */
  private pool(key: string, at: THREE.Vector3, r: number, k: number): void {
    let p = this.pools.find((q) => q.key === key);
    if (!p) {
      p = this.pools.find((q) => q.seen < this.frame - 1);
      if (!p) {
        if (this.pools.length >= POOLS) return;
        p = this.makePool();
      }
      p.key = key;
      const up = at.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1), x = new THREE.Vector3();
      for (let i = 0; i < RINGS; i++) for (let j = 0; j <= SPOKES; j++) {
        const a = (j / SPOKES) * Math.PI * 2, f = (i / (RINGS - 1)) * r;
        this.lift(x.copy(at).addScaledVector(e1, Math.cos(a) * f).addScaledVector(e2, Math.sin(a) * f), 0.09);
        p.pos.setXYZ(i * (SPOKES + 1) + j, x.x, x.y, x.z);
      }
      p.pos.needsUpdate = true;
    }
    p.seen = this.frame;
    p.k.value = k;
    p.mesh.visible = k > 0.005;
  }

  /** dt: effect time (slowed with the game). pops: phantoms gone since the last frame. */
  update(dt: number, camera: THREE.Camera, casts: HostCast[], lands: HostLand[], people: HostOne[], pops: THREE.Vector3[]): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t;
    const S = this.S, cam = camera.position, light = lookColour(HOST_LOOK.lightColour), r = this.num('pool');
    S.begin(camera, this.t);
    for (const c of casts) {
      if (cam.distanceTo(c.to) > FAR_M) continue;
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1), far = c.feet.distanceTo(c.to);
      this.pool(`c${c.key}`, c.to, r, smooth(0.7, 2.1, c.t));
      // Threads of her shadow running over the ground to it.
      const head = smooth(0.35, 1.3, c.t), tail = smooth(1.3, 2.3, c.t);
      if (head > tail) for (let s = 0; s < 11; s++) {
        // (Each its own way: some run ahead, some straggle, thick and thin.)
        const n = 56, h1 = (s * 0.618) % 1, h2 = (s * 0.7549 + 0.3) % 1, q = (s - 5) / 5 + (h1 - 0.5) * 0.35, end = Math.min(1, head * (0.82 + 0.36 * h2)), from = Math.min(end, tail * (0.8 + 0.4 * h1));
        for (let i = 0; i < n; i++) {
          const f = from + (end - from) * (i / (n - 1)), a = f * far, mid = Math.sin(f * 3.14);
          const wander = 0.75 * Math.sin(a * (0.31 + 0.2 * h1) + s * 2.3 + this.t * 0.9) + 0.4 * Math.sin(a * (0.9 + 0.5 * h2) + s * 5.1 - this.t * 1.7) + 0.13 * Math.sin(a * 2.7 + s);
          this.lift(S.pts[i].copy(c.feet).lerp(c.to, f).addScaledVector(e2, q * (0.3 + mid * (1.4 + 1.6 * h2) + f * 2.4) + wander * mid), 0.12);
          S.wid[i] = (0.3 + 0.75 * h1) * (0.45 + 0.55 * Math.sin((i / (n - 1)) * 3.14)) * (0.8 + 0.35 * Math.sin(a * 1.3 + s * 3));
          S.str[i] = Math.max(0, Math.sin((i / (n - 1)) * 3.1416)) ** 0.5;
        }
        S.ribbon(n, s * 0.137, true);
      }
      // Smoke lifting off the pool, thicker as they come.
      const k = smooth(1, 2, c.t) * (0.35 + 0.65 * c.k);
      for (let i = 0; i < 2; i++) if (Math.random() < dt * 20 * k) {
        const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * r * 0.75;
        this.smoke.add(this.lift(c.to.clone().addScaledVector(e1, Math.cos(a) * q).addScaledVector(e2, Math.sin(a) * q), 1), up.clone().multiplyScalar(0.4 + 0.5 * c.k), 0.8, 1, 1.4, 0.7);
      }
    }
    for (const z of lands) if (z.t < 2 && cam.distanceTo(z.at) < FAR_M) this.pool(`c${z.id}`, z.at, r, 1 - smooth(0.4, 2, z.t));
    for (const p of this.pools) if (p.seen < this.frame) p.mesh.visible = false;
    let shades = 0;
    for (const p of people) {
      const d = cam.distanceTo(p.feet);
      shades++;
      if (d > 160) continue;
      const up = p.feet.clone().normalize();
      // Rising: black smoke that falls away from them, and a few cold sparks.
      if (p.t < 1.1) {
        // (Low about their legs, thinning as they stand: it must not hide them.)
        if (Math.random() < dt * 20 * (1.1 - p.t)) this.smoke.add(p.feet.clone().addScaledVector(up, 0.1 + 0.5 * Math.random()).add(new THREE.Vector3(rnd(0.35), rnd(0.35), rnd(0.35))), up.clone().multiplyScalar(0.35), 0.5, 0.6, 0.7, 0.65);
        if (Math.random() < dt * 14) this.spawn(p.feet.clone().addScaledVector(up, 0.3).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), up.clone().multiplyScalar(2.2), 0.8, 0.028, 0, light.clone().multiplyScalar(1.4), 0.8, 0);
      } else if (p.own && Math.random() < dt * (p.vel.length() > 0.5 ? this.num('trail') : this.num('trail') * 0.3) * (p.left < 5 ? 2 : 1))
        // (Only their own side sees the smoke come off them.)
        this.smoke.add(p.feet.clone().addScaledVector(up, 0.3 + Math.random() * 1.1).addScaledVector(p.vel, -0.06), up.clone().multiplyScalar(0.3), 0.5, 0.7, 0.9, 0.6);
    }
    // Struck, or their time up: the smoke bursts and streams away.
    for (const x of pops) {
      if (cam.distanceTo(x) > FAR_M) continue;
      const up = x.clone().normalize();
      for (let i = 0; i < 9; i++) this.smoke.add(x.clone().addScaledVector(up, 0.2 + i * 0.19).add(new THREE.Vector3(rnd(0.2), rnd(0.2), rnd(0.2))), new THREE.Vector3(rnd(1.6), rnd(1.6), rnd(1.6)).addScaledVector(up, 0.9), 0.75, 1.3, 0.9 + Math.random() * 0.7, 0.85);
      for (let i = 0; i < 16; i++) this.spawn(x.clone().addScaledVector(up, 0.3 + Math.random() * 1.4), new THREE.Vector3(rnd(3), rnd(3), rnd(3)).addScaledVector(up, 1), 0.5 + Math.random() * 0.4, 0.032, 0, light.clone().multiplyScalar(1.6), 2, 0);
    }
    this.smoke.update(dt, camera);
    this.counts.shades = shades;
    S.end();
  }
}
