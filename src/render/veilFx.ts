/**
 * Mist Veil's look (step 159). As her free hand gathers, thin mist rises off the ground and winds up her arm; she draws
 * the hand down before her face, then sends it out: a low tongue of mist runs over the grass to the target, spreading
 * as it goes, and breaks there into a bank that rolls out over the 12 m, hangs a few seconds and closes round her
 * people in it. The veiled of the player's own tribe stay on screen as pale shapes, half gone, mist curling round
 * their legs and streaming off them as they move; an enemy's fade away altogether. When it runs out the mist lifts off
 * them; when they strike it is torn apart.
 *
 * All of it is one instanced layer of soft quads (a baked, tiling noise drifts through each, so no two look alike and
 * nothing is a round puff), thinned where it meets the ground so no edge shows, and lit by the time of day where it is.
 * Every number and colour is in VEIL_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { VEIL_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, cos, dot, fract, length, mix, normalize, positionGeometry, sin, smoothstep, texture, uniform, varying, vec2, vec3 } = tsl as any;

/** A cast under way: key, her palm (null: not drawn), her feet, the target, seconds into it, and the flight 0..1 (0: not yet sent). */
export interface VeilCast { key: number; palm: THREE.Vector3 | null; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** The bank where it landed: id, centre, radius (m), seconds since it landed. */
export interface VeilBank { id: number; at: THREE.Vector3; r: number; t: number }
/** Someone under the veil: feet, their speed along the ground (m/s), whether they stay visible (the player's tribe), seconds left. */
export interface VeilOne { id: number; feet: THREE.Vector3; vel: THREE.Vector3; own: boolean; left: number }
/** Someone whose veil has just ended: where they stand, and whether by striking a blow. */
export interface VeilEnd { feet: THREE.Vector3; hit: boolean }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const CAP = 900;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

interface Wisp { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; alpha: number; turn: number; spin: number; seed: number; g: number; drag: number; up: number; light: number }
interface Shroud { t: number; seed: number; seen: number; trailT: number }

/** Tiling cloud noise, 128 x 128 (four octaves, wrapping), in one channel. */
function noiseTile(): THREE.DataTexture {
  const S = 128, d = new Uint8Array(S * S * 4), hash = (x: number, y: number, o: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7 + o * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  let lo = 1, hi = 0;
  const f = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, a = 0.5;
    for (let o = 0, n = 4; o < 4; o++, n *= 2, a *= 0.55) {
      const u = (x / S) * n, w = (y / S) * n, i = Math.floor(u), j = Math.floor(w);
      const s = (u - i) ** 2 * (3 - 2 * (u - i)), t = (w - j) ** 2 * (3 - 2 * (w - j));
      const h = (p: number, q: number): number => hash((i + p) % n, (j + q) % n, o);
      v += a * ((h(0, 0) * (1 - s) + h(1, 0) * s) * (1 - t) + (h(0, 1) * (1 - s) + h(1, 1) * s) * t);
    }
    f[y * S + x] = v;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  for (let k = 0; k < S * S; k++) {
    const b = Math.round(((f[k] - lo) / (hi - lo)) * 255);
    d.set([b, b, b, 255], k * 4);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class VeilFx {
  readonly group = new THREE.Group();
  /** For the tools: what was drawn last frame. */
  readonly counts = { wisps: 0, veiled: 0 };
  private readonly wisps: Wisp[] = [];
  private readonly shrouds = new Map<number, Shroud>();
  private readonly casts = new Map<number, { palm: THREE.Vector3; gatherT: number; runT: number; k: number; seen: number }>();
  private readonly banks = new Map<number, { hangT: number; seen: number }>();
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly c: THREE.InstancedBufferAttribute;
  private readonly mesh: THREE.Mesh;
  private readonly uRight = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uUp = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uT = uniform(0);
  private frame = 0;
  private n = 0;

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    /** How bright the day is at a place, 0..1. */
    private readonly day: (p: THREE.Vector3) => number,
  ) {
    this.group.name = 'mist-veil';
    const q = new THREE.PlaneGeometry(2, 2);
    this.geom.setAttribute('position', q.attributes.position);
    this.geom.setIndex(q.index);
    const at = (name: string): THREE.InstancedBufferAttribute => {
      const x = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
      x.setUsage(THREE.DynamicDrawUsage);
      this.geom.setAttribute(name, x);
      return x;
    };
    this.a = at('vA'); // centre, half size
    this.b = at('vB'); // strength, turn, seed, light
    this.c = at('vC'); // ground height there (m from the planet's middle), height over width
    this.geom.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geom, this.material());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = 'mist-veil';
    this.group.add(this.mesh);
  }

  private material(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const A: N = attribute('vA', 'vec4'), B: N = attribute('vB', 'vec4'), C: N = attribute('vC', 'vec4');
    const p: N = positionGeometry; // (positionLocal is replaced by positionNode.)
    const world: N = A.xyz.add(this.uRight.mul(p.x.mul(A.w))).add(this.uUp.mul(p.y.mul(A.w).mul(C.y)));
    m.positionNode = world;
    const vW: N = varying(world), vQ: N = varying(p.xy), vB: N = varying(B), vG: N = varying(C.x), vUp: N = varying(normalize(A.xyz));
    // Leaning a little either way; two layers of the noise, drawn out along the ground, drift through it at different speeds.
    const cs: N = cos(vB.y), sn: N = sin(vB.y);
    const q: N = vec2(vQ.x.mul(cs).sub(vQ.y.mul(sn)), vQ.x.mul(sn).add(vQ.y.mul(cs)));
    const tile = noiseTile();
    const off: N = vec2(fract(vB.z.mul(7.13)), fract(vB.z.mul(3.71)));
    const u1: N = q.mul(vec2(0.13, 0.27)).add(off).add(vec2(this.uT.mul(0.03), this.uT.mul(-0.012)));
    const n1: N = texture(tile, u1).r;
    // (The second is bent by the first, so it curls.)
    const n2: N = texture(tile, q.mul(vec2(0.34, 0.66)).add(off.yx).add(vec2(this.uT.mul(-0.04), this.uT.mul(0.02))).add(n1.mul(0.22))).r;
    const n: N = n1.mul(0.55).add(n2.mul(0.45));
    const d: N = length(vQ);
    // Soft from the middle out, torn into wisps by the noise.
    const soft: N = d.mul(d).oneMinus().max(0);
    const body: N = soft.mul(soft).mul(smoothstep(0.3, 0.82, n.add(soft.mul(0.12))));
    // Thinned to nothing where it sinks into the ground.
    const h: N = dot(vW, vUp).sub(vG);
    const alpha: N = body.mul(vB.x).mul(smoothstep(-0.05, lookNum(VEIL_LOOK, 'groundFade'), h));
    const lit = lookColour(VEIL_LOOK.mistColour), shade = lookColour(VEIL_LOOK.shadeColour);
    // Brighter where it billows up into the light, cooler in its folds and underneath.
    const above: N = texture(tile, u1.add(vec2(0.012, 0.045))).r;
    const top: N = smoothstep(0.1, 0.95, n1.sub(above).mul(1.9).add(vQ.y.mul(0.3)).add(0.5).add(n2.sub(0.5).mul(0.5)));
    m.colorNode = mix(vec3(shade.r, shade.g, shade.b), vec3(lit.r, lit.g, lit.b), top).mul(vB.w);
    m.opacityNode = alpha;
    m.fog = true;
    m.name = 'mist-veil';
    return m;
  }

  private num(k: string): number {
    return lookNum(VEIL_LOOK, k);
  }

  private light(p: THREE.Vector3): number {
    const d = this.day(p);
    return this.num('night') + (this.num('dayLight') - this.num('night')) * d;
  }

  private groundR(p: THREE.Vector3): number {
    const l = p.length() || 1;
    return R + this.ground(p.x / l, p.y / l, p.z / l);
  }

  /** A wisp let go at x (world), at v m/s. */
  private puff(x: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number, alpha: number, drag = 1.6, up = 0): void {
    if (this.wisps.length >= CAP - 200) this.wisps.shift();
    this.wisps.push({ x: x.clone(), v: v.clone(), age: 0, life, size, grow, alpha, turn: rnd(0.4), spin: rnd(0.12), seed: Math.random(), g: this.groundR(x), drag, up, light: this.light(x) });
  }

  private draw(x: THREE.Vector3, size: number, tall: number, alpha: number, turn: number, seed: number, light: number, g: number): void {
    if (this.n >= CAP || alpha < 0.004) return;
    const o = this.n++ * 4;
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array, C = this.c.array as Float32Array;
    A[o] = x.x; A[o + 1] = x.y; A[o + 2] = x.z; A[o + 3] = size;
    B[o] = alpha; B[o + 1] = turn; B[o + 2] = seed; B[o + 3] = light;
    C[o] = g; C[o + 1] = tall;
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: VeilCast[], banks: VeilBank[], people: VeilOne[], ends: VeilEnd[]): void {
    this.frame++;
    this.uT.value += dt;
    const e = camera.matrixWorld.elements, cam = camera.position;
    this.uRight.value.set(e[0], e[1], e[2]).normalize();
    this.uUp.value.set(e[4], e[5], e[6]).normalize();
    this.n = 0;
    const glint = lookColour(VEIL_LOOK.beadColour);

    // ---- the cast: mist off the ground winding up to her palm; then the tongue running out over the grass
    for (const c of casts) {
      let S = this.casts.get(c.key);
      if (!S) this.casts.set(c.key, (S = { palm: (c.palm ?? c.feet).clone(), gatherT: 0, runT: 0, k: 0, seen: 0 }));
      S.seen = this.frame;
      if (c.palm) S.palm.copy(c.palm);
      if (cam.distanceTo(c.feet) > 260) continue;
      const up = c.feet.clone().normalize();
      const e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1);
      if (c.k <= 0) {
        S.gatherT += dt * this.num('gather') * smooth(0.05, 0.3, c.t);
        while (S.gatherT > 1) {
          S.gatherT -= 1;
          const a = Math.random() * 6.28, rr = 0.5 + Math.random() * 1.3;
          const x = c.feet.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).addScaledVector(up, 0.15 + Math.random() * 0.25);
          const to = S.palm.clone().sub(x);
          const v = to.multiplyScalar(0.9).addScaledVector(e2.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, -Math.sin(a)), 1.1);
          this.puff(x, v, 0.32 + Math.random() * 0.2, 0.25, 0.8 + Math.random() * 0.4, 0.5, 0.8);
        }
        continue;
      }
      const from = c.feet.clone().addScaledVector(e1, 0.9);
      const far = from.distanceTo(c.to), wide = 0.4 + 1.9 * c.k;
      S.runT += dt * this.num('run');
      while (S.runT > 1) {
        S.runT -= 1;
        // (Anywhere it ran through since the last frame, so it has no gaps.)
        const k = S.k + (c.k - S.k) * Math.random();
        const x = from.clone().lerp(c.to, smooth(0, 1, k) * 0.6 + k * 0.4).addScaledVector(e2, rnd(wide)).addScaledVector(e1, rnd(0.8));
        const g = this.groundR(x);
        x.setLength(g + 0.15 + Math.random() ** 2 * 0.8);
        this.puff(x, e1.clone().multiplyScalar((far / 0.7) * 0.32 + rnd(1)).addScaledVector(e2, rnd(0.8)), 0.45 + 0.5 * c.k + Math.random() * 0.5, 0.75, 1.0 + Math.random() * 1.3, 0.2 + Math.random() * 0.3, 2.2, 0.06);
      }
      S.k = c.k;
    }
    for (const [k, S] of this.casts) if (S.seen !== this.frame) this.casts.delete(k);

    // ---- the bank: rolls out from the middle, hangs, thins
    for (const b of banks) {
      let S = this.banks.get(b.id);
      const up = b.at.clone().normalize();
      const e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
      const near = cam.distanceTo(b.at) < 260;
      if (!S) {
        this.banks.set(b.id, (S = { hangT: 0, seen: 0 }));
        if (near && b.t < 1.5) {
          const n = this.num('burst');
          for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.28 + rnd(0.12), s = 0.08 + 0.92 * Math.sqrt(Math.random());
            const out = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
            const x = b.at.clone().addScaledVector(out, 0.5 + Math.random());
            x.setLength(this.groundR(x) + 0.25 + Math.random() * 0.7);
            // (Drag 1.7: it comes to rest speed / 1.7 further out.)
            // Its front rolls up highest; all of it turns a little as it goes.
            const round = up.clone().cross(out).multiplyScalar(1.4 + 1.2 * s);
            this.puff(x, out.multiplyScalar(b.r * 1.5 * s).add(round).addScaledVector(up, 0.1 + Math.random() * 0.35 + 0.35 * s * s), 0.6 + Math.random() * 0.7, 0.5, 2.0 + Math.random() * 2.2, 0.22 + Math.random() * 0.3, 1.7);
          }
        }
      }
      S.seen = this.frame;
      if (!near) continue;
      S.hangT += dt * this.num('hang') * smooth(0.1, 0.6, b.t) * (1 - smooth(1.6, 3.6, b.t));
      while (S.hangT > 1) {
        S.hangT -= 1;
        const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * b.r * 0.95;
        const x = b.at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr);
        x.setLength(this.groundR(x) + 0.2 + Math.random() * 1.2);
        this.puff(x, e1.clone().multiplyScalar(-Math.sin(a) * 0.9).addScaledVector(e2, Math.cos(a) * 0.9).addScaledVector(up, 0.08), 0.8 + Math.random() * 0.8, 0.3, 2.0 + Math.random() * 1.6, 0.16 + Math.random() * 0.2, 0.3);
      }
    }
    for (const [k, S] of this.banks) if (S.seen !== this.frame) this.banks.delete(k);

    // ---- the veiled
    let veiled = 0;
    for (const p of people) {
      let S = this.shrouds.get(p.id);
      if (!S) this.shrouds.set(p.id, (S = { t: 0, seed: Math.random(), seen: 0, trailT: Math.random() }));
      S.t += dt;
      S.seen = this.frame;
      veiled++;
      const d = cam.distanceTo(p.feet);
      if (d > 260) continue;
      // An enemy's mist closes over them and goes with them; the player's own keep theirs, thinning as it runs out.
      const closing = smooth(0, 0.8, S.t);
      const k = p.own ? closing * (0.45 + 0.55 * smooth(0, 3, p.left)) : closing * (1 - smooth(0.7, 1.5, S.t));
      if (k <= 0.01) continue;
      const up = p.feet.clone().normalize(), g = this.groundR(p.feet), light = this.light(p.feet);
      const e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
      const rings = d < 90 ? 5 : 3;
      for (let i = 0; i < rings; i++) {
        const f = i / rings, w = 1 + f * 0.7;
        const a = this.uT.value * (0.55 + 0.5 * f) * (i % 2 ? -1 : 1) + S.seed * 6.28 + i * 2.4;
        const h = 0.22 + 1.35 * f + 0.1 * Math.sin(this.uT.value * 0.9 + i * 1.7 + S.seed * 9);
        const out = 0.34 - 0.12 * f;
        const x = p.feet.clone().addScaledVector(e1, Math.cos(a) * out).addScaledVector(e2, Math.sin(a) * out).addScaledVector(up, h).addScaledVector(p.vel, -0.1 * w);
        this.draw(x, (0.86 - 0.3 * f) * this.num('shroudSize'), 0.75 + 0.35 * f, k * this.num('shroud') * (1 - 0.45 * f), a * 0.35, S.seed + i * 0.13, light, g);
      }
      // Moving, it streams off them low along the ground.
      const speed = p.vel.length();
      if (p.own && speed > 0.5 && d < 120) {
        S.trailT += dt * this.num('trail') * Math.min(1, speed / 3);
        while (S.trailT > 1) {
          S.trailT -= 1;
          this.puff(p.feet.clone().addScaledVector(up, 0.2 + Math.random() * 0.7).add(new THREE.Vector3(rnd(0.2), rnd(0.2), rnd(0.2))), p.vel.clone().multiplyScalar(0.25), 0.34 + Math.random() * 0.2, 0.35, 0.8 + Math.random() * 0.6, 0.34 * k, 1.5);
        }
      }
    }
    for (const [id, S] of this.shrouds) if (S.seen !== this.frame) this.shrouds.delete(id);
    // Over: torn apart by a blow, or lifting off.
    for (const { feet, hit } of ends) {
      if (cam.distanceTo(feet) > 200) continue;
      const up = feet.clone().normalize();
      const n = hit ? this.num('tear') : this.num('lift');
      for (let i = 0; i < n; i++) {
        const out = new THREE.Vector3(rnd(1), rnd(1), rnd(1));
        out.addScaledVector(up, -out.dot(up)).normalize();
        const x = feet.clone().addScaledVector(up, 0.3 + Math.random() * 1.3).addScaledVector(out, 0.25);
        this.puff(x, hit ? out.clone().multiplyScalar(3 + Math.random() * 2) : out.clone().multiplyScalar(0.35).addScaledVector(up, 0.5), 0.4 + Math.random() * 0.25, hit ? 0.9 : 0.5, (hit ? 0.6 : 1.2) + Math.random() * 0.5, 0.5, hit ? 3 : 0.6);
        if (hit && i % 2 === 0) this.spawn(x, out.multiplyScalar(4).addScaledVector(up, 1), 0.35, 0.03, 0, glint.clone().multiplyScalar(1.6), 2, 0);
      }
    }

    // ---- the loose wisps
    for (let i = this.wisps.length - 1; i >= 0; i--) {
      const w = this.wisps[i];
      w.age += dt;
      if (w.age >= w.life) {
        this.wisps.splice(i, 1);
        continue;
      }
      const l = w.x.length();
      w.v.multiplyScalar(Math.max(0, 1 - w.drag * dt)).addScaledVector(w.x, (w.up * dt) / l);
      w.x.addScaledVector(w.v, dt);
      // Running over the ground it rides up and down with it.
      if (this.frame % 4 === i % 4) {
        const g = this.groundR(w.x);
        w.x.setLength(w.x.length() + (g - w.g));
        w.g = g;
      }
      const q = w.age / w.life;
      this.draw(w.x, w.size + w.grow * w.age, 0.72, w.alpha * smooth(0, 0.18, q) * (1 - smooth(0.4, 1, q)), w.turn + w.spin * w.age, w.seed, w.light, w.g);
    }
    this.counts.wisps = this.n;
    this.counts.veiled = veiled;
    this.geom.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n)
      for (const x of [this.a, this.b, this.c]) {
        x.clearUpdateRanges();
        x.addUpdateRange(0, this.n * 4);
        x.needsUpdate = true;
      }
  }
}
