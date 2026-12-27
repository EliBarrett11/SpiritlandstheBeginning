/**
 * Last Gathering's look (step 167). She calls with her staff held up in both hands: threads of ember light climb from
 * the ground all round her and twist together into a rope that goes straight up into a darkening sky. Then everyone in
 * the world is torn away as a streak of light (stepFx.ts, in this spell's colours), and between the villages a ring of
 * great standing stones heaves up out of the ground, their carved channels filling with fire. A curtain of light hangs
 * between the stones: nobody leaves. When the fight has gone on too long the curtain burns red and high. When one tribe
 * is left the light goes up in one last sheet, and the stones sink back.
 *
 * The stones are cut from noise with the ground's own rock textures (watcherHeads.ts); numbers and colours are in
 * GATHER_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { GATHER_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { stoneMaterial } from './watcherHeads';
import type { FireFx } from './fire';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, mix, mx_noise_float, smoothstep, uniform, varying, vec3 } = tsl as any;

/** Her call: key, her feet, seconds into it, and how far along 0..1. */
export interface GatherCast { key: number; feet: THREE.Vector3; t: number; k: number }
/** The ring: its middle, radius (m), seconds since it rose, seconds since it was decided (-1: still on), and how hard it wears them down 0..1. */
export interface GatherRing { id: number; at: THREE.Vector3; r: number; t: number; ended: number; wear: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const SHAPES = 5, STONES = 26, WALL_N = 192;
/** Seconds: the stones are up by RISE after the last starts; the end takes SINK. */
const RISE = 1.1, SINK = 3.2;
const DUST0 = new THREE.Color(0.36, 0.31, 0.24), DUST1 = new THREE.Color(0.5, 0.45, 0.37);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/**
 * One standing stone (metres; its foot at the origin, +z the face toward the ring's middle): a tall, tapering, slightly
 * leaning slab, chipped at its edges and broken unevenly across the top, with a channel winding up its inner face.
 */
export function gatherStone(seed: number): THREE.BufferGeometry {
  const H = 4.1 + ((seed * 37) % 11) * 0.12, W = 0.84 + ((seed * 13) % 7) * 0.035, D = 0.44 + ((seed * 7) % 5) * 0.03;
  const g = new THREE.BoxGeometry(2, 1, 2, 22, 64, 10), p = g.attributes.position as THREE.BufferAttribute;
  const carve = new Float32Array(p.count), glow = new Float32Array(p.count);
  const vn = (x: number, y: number, z: number): number => valueNoise(x + seed * 9.7, y + seed * 3.1, z + 5.3) - 0.5;
  const lean = ((seed * 29) % 9 - 4) * 0.012;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), z = p.getZ(i);
    const f = p.getY(i) + 0.5;
    // Corners worn round: from the square toward a superellipse, more at the top.
    const pw = 5 - 2.2 * f, l = (Math.abs(x) ** pw + Math.abs(z) ** pw) ** (1 / pw), top = f > 0.999, box = Math.max(Math.abs(x), Math.abs(z), 1e-4);
    if (l > 1e-4) { x *= box / l; z *= box / l; }
    const taper = (1.12 - 0.38 * f ** 1.7) * (1 + 0.1 * Math.sin(f * 5 + seed));
    // The break across the top: higher at one side.
    const cut = 1 - 0.09 * (0.5 + 0.5 * Math.sin(x * 1.6 + seed * 2.1)) - 0.07 * (vn(x * 2, z * 2, 1) + 0.5);
    const y = -0.8 + (H + 0.8) * Math.min(f, 1) * (f > 0.5 ? 1 - (1 - cut) * ((f - 0.5) * 2) : 1);
    let px = x * W * taper, pz = z * D * taper;
    const big = vn(px * 1.3, y * 1.1, pz * 1.3) * 0.26 + vn(px * 4.1, y * 3.4, pz * 4.1) * 0.09 + vn(px * 11, y * 9, pz * 11) * 0.03;
    const n = Math.hypot(px, pz) || 1;
    // (The broken top is the same outline drawn in to its middle, or it would stand out like a cap.)
    const e = top ? Math.min(1, box) : 1;
    px += (px / n) * big * e; pz += (pz / n) * big * e;
    // The channel: a line that winds up the inner face, branching at three heights into short arms.
    if (z > 0.5 && y > 0.35 && y < H * 0.86) {
      const c = 0.17 * Math.sin(y * 2.3 + seed) + 0.06 * Math.sin(y * 6.1);
      let d = Math.abs(px - c);
      for (let b = 0; b < 3; b++) {
        const yb = H * (0.24 + 0.2 * b), side = (b + seed) % 2 ? 1 : -1, along = (px - c) * side;
        if (along > 0 && along < 0.34) d = Math.min(d, Math.abs(y - yb - along * 0.9) * 0.75);
      }
      const w = 1 - Math.min(1, d / 0.055);
      const s = Math.max(0, w);
      pz -= 0.05 * Math.min(1, s * 1.6);
      carve[i] = Math.min(1, Math.max(0, 1 - d / 0.1)) * 0.8;
      glow[i] = s;
    }
    p.setXYZ(i, px + lean * y * y * 0.6, y, pz);
  }
  g.setAttribute('carve', new THREE.BufferAttribute(carve, 1));
  g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  g.computeVertexNormals();
  return g;
}

export class GatherFx {
  readonly group = new THREE.Group();
  /** How much the day darkens (0..1) while she calls and while it is on. */
  gloom = 0;
  readonly counts = { stones: 0 };
  private readonly S: Strands;
  private readonly uGlow = uniform(0);
  private readonly uT = uniform(0);
  private readonly uWall = uniform(0);
  private readonly uWear = uniform(0);
  private readonly uHigh = uniform(1);
  private ring: THREE.Group | null = null;
  private stones: { m: THREE.Mesh; foot: THREE.Vector3; up: THREE.Vector3; t0: number; h: number }[] = [];
  private shapes: THREE.BufferGeometry[] | null = null;
  private ringId = -1;
  private t = 0;

  constructor(
    private readonly fire: Pick<FireFx, 'puffs' | 'glow'>,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly tex: TerrainTextures | null,
  ) {
    this.group.name = 'last-gathering';
    this.S = new Strands('last-gathering', { core: lookColour(GATHER_LOOK.coreColour), glow: lookColour(GATHER_LOOK.lightColour), deep: lookColour(GATHER_LOOK.deepColour), coreK: this.num('core'), glowK: this.num('glow'), pace: 1.9 }, 4000);
    this.group.add(this.S.mesh);
  }

  /**
   * Builds one stone and the curtain while the game loads and keeps them, so the warm-up can build their pipelines (a
   * ring's own materials go with it, and the pipelines with the last of them). Returned to be hidden after the first frames.
   */
  prepare(): THREE.Object3D[] {
    if (this.ring || this.group.getObjectByName('gathering-kept')) return [];
    this.build(new THREE.Vector3(0, R, 0), 10);
    const kept = this.ring! as THREE.Group;
    kept.remove(...this.stones.slice(1).map((s) => s.m));
    kept.name = 'gathering-kept';
    this.ring = null;
    this.stones = [];
    return [kept];
  }

  private num(k: string): number {
    return lookNum(GATHER_LOOK, k);
  }

  private lift(x: THREE.Vector3, h: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + h);
  }

  /** The stones and the curtain between them, for a ring of radius r round `at`. */
  private build(at: THREE.Vector3, r: number): void {
    const G = new THREE.Group(), up = at.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
    this.shapes ??= Array.from({ length: SHAPES }, (_, i) => gatherStone(i + 1));
    const light = lookColour(GATHER_LOOK.lightColour), red = lookColour(GATHER_LOOK.wearColour), core = lookColour(GATHER_LOOK.coreColour);
    const c3 = (c: THREE.Color): N => vec3(c.r, c.g, c.b);
    const mat = this.tex ? stoneMaterial(this.tex, this.uGlow) : new THREE.MeshStandardNodeMaterial({ color: 0x6b655a, roughness: 0.95 });
    mat.emissiveNode = mix(c3(light), c3(red), this.uWear).mul(attribute('glow', 'float')).mul(this.uGlow);
    mat.name = 'gathering-stone';
    const n = Math.max(STONES, Math.round((Math.PI * 2 * r) / 4.6));
    this.stones = [];
    for (let k = 0; k < n; k++) {
      const j = (k * 7919) % 101 / 101 - 0.5, a = ((k + j * 0.25) / n) * Math.PI * 2, rr = r + 0.6 + j * 0.5;
      const foot = this.lift(at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0), u = foot.clone().normalize();
      const m = new THREE.Mesh(this.shapes[(k * 3) % SHAPES], mat), z = at.clone().sub(foot);
      z.addScaledVector(u, -z.dot(u)).normalize();
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u.clone().cross(z), u, z));
      m.rotateY(j * 0.35);
      const s = 0.88 + 0.32 * (((k * 31) % 17) / 17);
      m.scale.set(s, s * (0.92 + ((k * 13) % 7) * 0.03), s);
      m.castShadow = m.receiveShadow = true;
      G.add(m);
      // They come up one after another, both ways round from the far side.
      this.stones.push({ m, foot, up: u, t0: 0.15 + (Math.min(k, n - k) / n) * 1.5, h: 5.2 * s });
    }
    // The curtain.
    const pos = new Float32Array((WALL_N + 1) * 2 * 3), uvw = new Float32Array((WALL_N + 1) * 2 * 2), idx: number[] = [], x = new THREE.Vector3();
    for (let i = 0; i <= WALL_N; i++) {
      const a = (i / WALL_N) * Math.PI * 2;
      this.lift(x.copy(at).addScaledVector(e1, Math.cos(a) * (r + 0.6)).addScaledVector(e2, Math.sin(a) * (r + 0.6)), -0.15);
      const u = x.clone().normalize();
      for (let v = 0; v < 2; v++) {
        const o = i * 2 + v, q = x.clone().addScaledVector(u, v * 9);
        pos.set([q.x, q.y, q.z], o * 3);
        uvw.set([(i / WALL_N) * Math.PI * 2 * r, v * 9], o * 2);
      }
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    wg.setAttribute('wU', new THREE.BufferAttribute(uvw, 2));
    wg.setIndex(idx);
    const wm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const q: N = varying(attribute('wU', 'vec2'));
    // Long tongues of light rising along it, dense at the ground, thinning out upward.
    const n1: N = mx_noise_float(vec3(q.x.mul(0.55), q.y.mul(0.16).sub(this.uT.mul(0.55)), this.uT.mul(0.12))), n2: N = mx_noise_float(vec3(q.x.mul(2.6), q.y.mul(0.5).sub(this.uT.mul(1.5)), 3.7));
    const high: N = this.uHigh.mul(n1.mul(0.9).add(1.15)).max(0.05), h: N = q.y.div(high);
    const body: N = smoothstep(1, 0, h).pow(1.7).mul(n2.mul(0.55).add(0.6).max(0)).mul(0.75).add(smoothstep(0.16, 0, q.y.sub(0.2)).mul(1.1));
    wm.colorNode = mix(mix(c3(light), c3(red), this.uWear), c3(core), smoothstep(0.35, 0, h).mul(0.45)).mul(body).mul(smoothstep(9, 5.5, q.y)).mul(this.uWall);
    wm.opacityNode = float(1);
    wm.fog = false;
    wm.name = 'gathering-curtain';
    const wall = new THREE.Mesh(wg, wm);
    wall.frustumCulled = false;
    wall.renderOrder = 4;
    G.add(wall);
    this.group.add(G);
    this.ring = G;
  }

  private clear(): void {
    if (!this.ring) return;
    this.group.remove(this.ring);
    this.ring.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      (m.material as THREE.Material).dispose();
      if (!this.shapes!.includes(m.geometry)) m.geometry.dispose();
    });
    this.ring = null;
    this.stones = [];
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: GatherCast[], ring: GatherRing | null): void {
    this.t += dt;
    this.uT.value = this.t;
    const S = this.S, light = lookColour(GATHER_LOOK.lightColour), core = lookColour(GATHER_LOOK.coreColour);
    let gloom = 0;
    S.begin(camera, this.t);
    for (const c of casts) {
      gloom = Math.max(gloom, smooth(0.5, 3.5, c.t));
      // Threads from the ground round her, up and together into one rope, on into the sky.
      const up = c.feet.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
      const k = smooth(0.4, 2.6, c.t), top = 2.6 + 62 * smooth(1.6, 4.4, c.t) ** 2;
      for (let s = 0; s < 18; s++) {
        // (Each creeps in along the ground, winding, then climbs close about her and joins the rope over her head.)
        const n = 84, h1 = (s * 0.618) % 1, h2 = (s * 0.7549 + 0.3) % 1, r0 = 5.5 + 4.5 * h1, inn = 1.15 + 0.35 * h2, G = 0.42;
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1), a0 = (s / 18) * 6.2832 + h2 * 0.3 + this.t * 0.35;
          if (f < G) {
            const q = f / G, from = 1 - smooth(0, 1.9, c.t), rr = inn + (r0 - inn) * (1 - q) ** 1.5, a = a0 + 2.4 * q * q + 0.16 * Math.sin(q * 9 + s * 2.1 + this.t * 1.3);
            this.lift(S.pts[i].copy(c.feet).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.07 + 0.1 * q * q);
            S.wid[i] = 0.05 + 0.07 * q;
            // (They start far out and run in.)
            S.str[i] = Math.min(1, q * 3) * (1 - smooth(1 - from, 1 - from + 0.12, q));
          } else {
            const q = (f - G) / (1 - G), h = q * q * top * k + 0.17, close = smooth(1.2, 5, h);
            const a = a0 + 2.4 + 0.16 * Math.sin(9 + s * 2.1 + this.t * 1.3) + h * 0.75 * (1 - 0.55 * close), rr = inn * (1 - close) + (0.2 + 0.13 * Math.sin(h * 0.7 + s * 2 - this.t * 3)) * close;
            S.pts[i].copy(c.feet).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).addScaledVector(up, h);
            S.wid[i] = 0.1 + 0.05 * close + h * 0.004;
            S.str[i] = k * (1 - smooth(0.75, 1, q));
          }
        }
        S.ribbon(n, s * 0.137);
      }
      if (Math.random() < dt * 60 * k) {
        const x = c.feet.clone().addScaledVector(e1, rnd(3.4)).addScaledVector(e2, rnd(3.4));
        this.spawn(this.lift(x, 0.1), up.clone().multiplyScalar(2.5 + Math.random() * 3).addScaledVector(c.feet.clone().sub(x), 0.5), 1.1, 0.045, 0, light.clone().multiplyScalar(2), 0.3, 0);
      }
    }
    S.end();
    if (ring && ring.id !== this.ringId) {
      this.clear();
      this.ringId = ring.id;
      if (ring.ended < SINK) this.build(ring.at, ring.r);
    }
    if (!ring && this.ring) this.clear();
    if (ring && this.ring) {
      const done = ring.ended >= 0 ? ring.ended : 0, over = ring.ended >= 0;
      gloom = Math.max(gloom, over ? 1 - smooth(0, 2, done) : 1);
      for (const s of this.stones) {
        const x = Math.min(1, Math.max(0, (ring.t - s.t0) / RISE)), up = 1 - (1 - x) ** 3, down = over ? smooth(1.1, SINK, done) : 0;
        s.m.position.copy(s.foot).addScaledVector(s.up, -s.h * (1 - up) - s.h * down);
        s.m.visible = up > 0 && down < 1;
        // Earth thrown up as each one comes, and as it goes.
        if ((x > 0 && x < 1) || (down > 0 && down < 0.95)) {
          if (Math.random() < dt * 26) this.fire.puffs(this.lift(s.foot.clone().add(new THREE.Vector3(rnd(0.9), rnd(0.9), rnd(0.9))), 0.2), 1, 0.4, 0.95, 1.5, DUST0, DUST1, 0.4, 0.5);
          if (x < 0.6 && !over && Math.random() < dt * 30) this.spawn(this.lift(s.foot.clone().add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), 0.2), s.up.clone().multiplyScalar(3 + Math.random() * 3).add(new THREE.Vector3(rnd(2), rnd(2), rnd(2))), 1, 0.07, 0, DUST0, 0.1, -9);
        }
      }
      const on = smooth(1.2, 2.6, ring.t), last = over ? 1 - smooth(0.25, 1.3, done) : 1, flare = over ? smooth(0, 0.25, done) * last : 0;
      this.uWear.value = over ? this.uWear.value : ring.wear;
      this.uWall.value = on * last * (this.num('curtain') * (1 + 0.6 * this.uWear.value) + 1.6 * flare);
      this.uHigh.value = 1.5 + 2.6 * this.uWear.value + 5 * flare;
      this.uGlow.value = this.num('stoneGlow') * smooth(0.9, 2.2, ring.t) * (0.8 + 0.2 * Math.sin(this.t * 2.4)) * (over ? 1 - smooth(0.6, 1.6, done) : 1);
      // Embers off the curtain.
      if (on * last > 0.1 && camera.position.distanceTo(ring.at) < 220) {
        const up = ring.at.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
        const want = dt * (this.num('embers') * (1 + ring.wear) + 300 * flare);
        for (let i = 0; i < Math.floor(want) + (Math.random() < want % 1 ? 1 : 0); i++) {
          const a = Math.random() * 6.2832;
          this.spawn(this.lift(ring.at.clone().addScaledVector(e1, Math.cos(a) * (ring.r + 0.6)).addScaledVector(e2, Math.sin(a) * (ring.r + 0.6)), 0.2), up.clone().multiplyScalar(1 + Math.random() * 2.2).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), 1.6, 0.04, 0, (i % 3 ? light : core).clone().multiplyScalar(1.6), 0.3, 0);
        }
      }
      if (over && done > SINK) this.clear();
    }
    this.gloom += (gloom - this.gloom) * (1 - Math.exp(-dt * 1.6));
    this.counts.stones = this.stones.length;
  }
}
