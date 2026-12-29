/**
 * Mist Veil's look. The breath of the land comes to her as living mist: threads of it wind up her arm as her free hand
 * gathers; she draws the hand down before her face, and out of the mist at her feet a pack of wolves made of it breaks
 * and runs low over the ground to her people (mistWolves.ts, veilRun.ts), leaving dew. They run once round and are gone,
 * and behind them a deep bank of mist rises, turning, with signs adrift in it (mistBank.ts). It closes round each from
 * the feet up: the player's own go on as silver ghosts, mist trailing from them and dew where they step; an enemy's fade
 * away altogether. When it runs out it slides off them into the ground; a blow bursts it in the shape of a leaping wolf.
 *
 * Its loose wisps are one instanced layer of soft quads (a baked, tiling noise drifts through each), thinned where they
 * meet the ground and lit by the time of day where they are. Every number and colour is in VEIL_LOOK. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { daylight } from './boltFx';
import { across, Footprints } from './callGround';
import { Dew, MistBank } from './mistBank';
import { mistTint } from './mistLight';
import { MistWolves } from './mistWolves';
import { veilLight } from './people';
import { SpiritFire } from './spiritFire';
import { VEIL_LOOK, lookColour, lookNum } from './spellLooks';
import { onWay, packSpeed, packWays, past, type InWay, type WolfWay } from './veilRun';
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
/** Someone whose veil has just ended: where they stand, which way they face, and whether by striking a blow. */
export interface VeilEnd { feet: THREE.Vector3; face: THREE.Vector3; hit: boolean }
/** What stands near a place: trees and rocks (m, world), how wide, and how high a rock is (0: a tree). */
export type Around = (at: THREE.Vector3, r: number) => { at: THREE.Vector3; r: number; high: number }[];

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const CAP = 1300;
/** The pack breaks out of the mist this long into the cast (s); a wolf's stride (m, of its own size) and its leap (m). */
const BREAK = 0.62, STRIDE = 2.7, LEAP = 1.15;
/** How long a bank lives (s). */
const BANK_LIFE = 7;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

interface Wisp { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; alpha: number; turn: number; spin: number; seed: number; g: number; drag: number; up: number; light: number }
interface Shroud { t: number; seed: number; seen: number; trailT: number; walked: number; foot: number }
interface Wolf { way: WolfWay; s: number; v: number; stride: number; leap: number; there: number; at: THREE.Vector3; fwd: THREE.Vector3; shed: number; wet: number; seed: number; size: number; hop: number }
/** A pack under way: the target and its ground plane, the wolves, what is in their way, and whether the cast was broken off. */
interface Pack { key: number; to: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; speed: number; wolves: Wolf[]; ways: InWay[]; landed: boolean; lost: boolean }
interface Leaper { at: THREE.Vector3; fwd: THREE.Vector3; t: number; seed: number }
interface Bank { id: number; at: THREE.Vector3; r: number; t: number; burst: boolean; hangT: number }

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
  readonly counts = { wisps: 0, veiled: 0, wolves: 0, banks: 0 };
  private readonly wisps: Wisp[] = [];
  private readonly shrouds = new Map<number, Shroud>();
  private readonly casts = new Map<number, { palm: THREE.Vector3; gatherT: number; seen: number; pack: Pack | null }>();
  private readonly packs: Pack[] = [];
  private readonly leapers: Leaper[] = [];
  private readonly banks: (Bank | null)[] = [null, null, null];
  private readonly known = new Set<number>();
  private readonly bank: MistBank;
  private readonly wolves: MistWolves;
  private readonly dew: Dew;
  private readonly prints: Footprints;
  private readonly threads: SpiritFire;
  private readonly uDew = uniform(1);
  private readonly uPrint = uniform(1);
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
    private readonly around: Around,
    wolf: THREE.BufferGeometry,
  ) {
    this.group.name = 'mist-veil';
    this.bank = new MistBank(ground);
    this.wolves = new MistWolves(wolf);
    this.dew = new Dew(420, this.uDew, ground);
    const dew = lookColour(VEIL_LOOK.dewColour), thread = lookColour(VEIL_LOOK.threadColour), f = this.num('thread');
    this.prints = new Footprints(dew.clone().multiplyScalar(0.5), dew, 200, 5, this.uPrint, ground);
    this.prints.mesh.name = 'veil-prints';
    this.threads = new SpiritFire('veil-threads', { core: thread.clone().multiplyScalar(f * 1.7), tint: thread.clone().multiplyScalar(f), deep: lookColour(VEIL_LOOK.shadeColour).clone().multiplyScalar(f * 0.7) }, 1600);
    this.group.add(this.bank.group, this.wolves.group, this.dew.mesh, this.prints.mesh, this.threads.mesh);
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
    const body: N = soft.mul(soft).mul(smoothstep(0.36, 0.84, n.add(soft.mul(0.1))));
    // Thinned to nothing where it sinks into the ground.
    const h: N = dot(vW, vUp).sub(vG);
    const alpha: N = body.mul(vB.x).mul(smoothstep(-0.05, lookNum(VEIL_LOOK, 'groundFade'), h));
    const lit = lookColour(VEIL_LOOK.mistColour), shade = lookColour(VEIL_LOOK.shadeColour);
    // Brighter where it billows up into the light, cooler in its folds and underneath.
    const above: N = texture(tile, u1.add(vec2(0.012, 0.045))).r;
    const top: N = smoothstep(0.1, 0.95, n1.sub(above).mul(1.9).add(vQ.y.mul(0.3)).add(0.5).add(n2.sub(0.5).mul(0.5)));
    m.colorNode = mix(vec3(shade.r, shade.g, shade.b), vec3(lit.r, lit.g, lit.b), top).mul(mistTint(vB.w));
    m.opacityNode = alpha;
    m.fog = true;
    m.name = 'mist-veil';
    return m;
  }

  private num(k: string): number {
    return lookNum(VEIL_LOOK, k);
  }

  private light(p: THREE.Vector3): number {
    // (The night of the rules at that place, and the dark the picture is graded to now.)
    const d = Math.min(this.day(p), Math.max(0, (daylight() - 0.24) / 0.76));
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

  /** Threads of mist wind up from the ground round her to her palm, and are drawn in as she sends the pack. */
  private wind(c: VeilCast, palm: THREE.Vector3, now: number): void {
    const up = c.feet.clone().normalize(), [e1, e2] = across(up), n = this.num('threads'), F = this.threads, POINTS = 26, there = smooth(0.05, 0.3, c.t);
    const h = palm.clone().sub(c.feet).dot(up), aside = palm.clone().sub(c.feet).addScaledVector(up, -h);
    for (let i = 0; i < n; i++) {
      // Each grows up out of the grass, and its foot follows it into her hand.
      const grow = smooth(0.08 + 0.03 * i, 0.55 + 0.03 * i, c.t), gone = smooth(0.8, 1.25, c.t);
      if (grow <= gone || grow <= 0.02) continue;
      const a0 = (i / n) * 6.28 + 0.5 * Math.sin(i * 5.1), wide = 0.8 + 0.7 * ((i * 0.618) % 1), turns = 5 + 2.5 * ((i * 0.37) % 1);
      let run = 0;
      for (let k = 0; k < POINTS; k++) {
        const u = grow + (gone - grow) * (k / (POINTS - 1)), a = a0 + u * turns + now * 0.9, r = wide * (1 - u) ** 1.6 + 0.13 * Math.sin(Math.PI * u) + 0.02;
        const q = F.pts[k].copy(c.feet).addScaledVector(aside, u ** 1.5).addScaledVector(up, 0.08 + (h - 0.08) * u ** 1.25).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
        if (k) run += q.distanceTo(F.pts[k - 1]);
        F.wid[k] = 0.05 * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.15 + (k / POINTS) * 0.85)));
        F.down[k] = (k / (POINTS - 1)) * 0.85;
        F.run[k] = run;
      }
      F.ribbon(POINTS, i * 0.17 + 0.05, there * (0.4 + 0.6 * this.light(c.feet)), gone * 0.6);
    }
  }

  /** The pack breaks out of the mist at her feet. */
  private breakOut(c: VeilCast): Pack {
    const up = c.to.clone().normalize(), [e1, e2] = across(up), flat = c.feet.clone().sub(c.to), sx = flat.dot(e1), sy = flat.dot(e2), far = Math.hypot(sx, sy), size = this.num('wolfSize');
    const ways: InWay[] = this.around(c.to.clone().add(c.feet).multiplyScalar(0.5), far / 2 + 9).map((o) => { const d = o.at.clone().sub(c.to); return { x: d.dot(e1), y: d.dot(e2), r: o.r, high: o.high }; });
    const wolves = packWays(sx, sy, 6, this.num('wolves')).map((way, i): Wolf => ({ way, s: 0, v: 0, stride: i * 0.37, leap: 0, there: 0, at: new THREE.Vector3(), fwd: new THREE.Vector3(), shed: Math.random(), wet: 0, seed: (i * 0.618) % 1, size: size * (i ? 0.84 + 0.2 * ((i * 0.77) % 1) : 1.12), hop: way.all * (0.25 + 0.5 * ((i * 0.53) % 1)) }));
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28, [f1, f2] = across(c.feet.clone().normalize()), out = f1.clone().multiplyScalar(Math.cos(a)).addScaledVector(f2, Math.sin(a));
      const x = c.feet.clone().addScaledVector(out, 0.4 + Math.random());
      this.puff(x.setLength(this.groundR(x) + 0.2 + Math.random() * 0.4), out.multiplyScalar(1.6), 0.5 + Math.random() * 0.4, 0.6, 1 + Math.random() * 0.8, 0.3, 2);
    }
    return { key: c.key, to: c.to.clone(), e1, e2, t: 0, speed: packSpeed(far), wolves, ways, landed: false, lost: false };
  }

  /** The packs run. */
  private run(dt: number): void {
    const q = { x: 0, y: 0 }, x = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = this.packs.length - 1; i >= 0; i--) {
      const P = this.packs[i];
      P.t += dt;
      let left = 0;
      for (const w of P.wolves) {
        if (P.t < w.way.late) { left++; continue; }
        // It gathers speed out of a crouch; round her people it runs a little slower.
        const want = w.s < w.way.straight ? P.speed : Math.min(P.speed, 15);
        w.v += (want - w.v) * (1 - Math.exp(-dt * 7));
        w.s += w.v * dt;
        const ends = w.way.all - w.s;
        w.there = P.lost ? w.there - dt * 3 : Math.min(smooth(0, 0.28, P.t - w.way.late), smooth(0, 6.5, ends));
        if (w.there <= 0 || ends <= 0) continue;
        left++;
        onWay(w.way, w.s, q);
        const over = past(q, P.ways), hop = Math.max(over, smooth(2.4, 0, Math.abs(w.s - w.hop)));
        w.leap += (hop - w.leap) * (1 - Math.exp(-dt * 16));
        x.copy(P.to).addScaledVector(P.e1, q.x).addScaledVector(P.e2, q.y);
        const g = this.groundR(x), high = Math.max(0, LEAP * w.leap * w.leap - 0.02);
        x.setLength(Math.max(g, R) + high);
        up.copy(x).normalize();
        if (w.at.lengthSq() > 0 && dt > 0) {
          fwd.copy(x).sub(w.at);
          if (fwd.lengthSq() > 1e-6) { fwd.normalize(); w.fwd.lengthSq() ? w.fwd.lerp(fwd, 1 - Math.exp(-dt * 18)).normalize() : w.fwd.copy(fwd); }
        }
        w.at.copy(x);
        if (!w.fwd.lengthSq()) continue;
        side.crossVectors(up, w.fwd).normalize();
        up.crossVectors(w.fwd, side).normalize();
        w.stride += (w.v * dt) / (STRIDE * w.size);
        const light = this.light(x);
        this.wolves.put({ feet: x, fwd: w.fwd, up, size: w.size, stride: w.stride, leap: smooth(0.25, 0.8, w.leap), there: w.there, bright: this.num('wolf'), light, seed: w.seed });
        // Mist streams off it, and the grass is wet where it ran.
        w.shed += dt * this.num('shed') * w.there;
        for (; w.shed >= 1; w.shed--) this.puff(x.clone().addScaledVector(w.fwd, -0.5 - Math.random() * 0.8 * w.size).addScaledVector(up, 0.2 + Math.random() * 0.6 * w.size).addScaledVector(side, rnd(0.25)), w.fwd.clone().multiplyScalar(w.v * 0.3), 0.3 + Math.random() * 0.3, 0.65, 0.8 + Math.random() * 1, 0.2 + Math.random() * 0.22, 2);
        w.wet += w.v * dt;
        if (w.wet > 1.5) { w.wet = 0; this.dew.lay(x, 2 + Math.random(), 6 + Math.random() * 3); }
      }
      if (!left) this.packs.splice(i, 1);
    }
  }

  /** Wolves that leap out of a veil torn by a blow. */
  private leaping(dt: number): void {
    for (let i = this.leapers.length - 1; i >= 0; i--) {
      const L = this.leapers[i], life = 0.75;
      L.t += dt;
      const u = L.t / life;
      if (u >= 1) { this.leapers.splice(i, 1); continue; }
      const up = L.at.clone().normalize(), x = L.at.clone().addScaledVector(L.fwd, 0.2 + 5 * (1 - (1 - u) ** 1.7)), pitch = 0.45 - 0.95 * u;
      x.setLength(Math.max(this.groundR(x), R) + 0.35 + 1.5 * Math.sin(Math.PI * Math.min(1, 0.15 + u * 0.8)));
      const f = L.fwd.clone().addScaledVector(up, pitch).normalize(), side = new THREE.Vector3().crossVectors(up, f).normalize();
      this.wolves.put({ feet: x, fwd: f, up: new THREE.Vector3().crossVectors(f, side), size: this.num('wolfSize') * (0.75 + 0.5 * u), stride: 0, leap: 1, there: smooth(0, 0.12, u) * (1 - smooth(0.45, 1, u)), bright: this.num('wolf'), light: this.light(x), seed: L.seed });
      if (Math.random() < dt * 40) this.puff(x, L.fwd.clone().multiplyScalar(2), 0.35, 0.8, 0.8, 0.35, 2.5);
    }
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

    const now = this.uT.value as number;
    this.wolves.begin(now);
    this.bank.begin(now, camera);
    this.threads.begin(camera, now);
    const lightHere = this.light(cam);
    veilLight.value = 0.12 + 0.88 * Math.max(0, (daylight() - 0.24) / 0.76);
    this.uDew.value = this.num('dew') * (0.25 + 0.95 * lightHere);
    this.uPrint.value = this.num('step') * (0.25 + 0.75 * lightHere);

    // ---- the cast: threads and wisps of mist winding up to her palm; then the pack breaks out of it
    for (const c of casts) {
      let S = this.casts.get(c.key);
      if (!S) this.casts.set(c.key, (S = { palm: (c.palm ?? c.feet).clone(), gatherT: 0, seen: 0, pack: null }));
      S.seen = this.frame;
      if (c.palm) S.palm.copy(c.palm);
      if (cam.distanceTo(c.feet) > 260) continue;
      this.wind(c, S.palm, now);
      const up = c.feet.clone().normalize(), [e1, e2] = across(up);
      S.gatherT += dt * this.num('gather') * smooth(0.05, 0.3, c.t) * (1 - smooth(0.9, 1.15, c.t));
      while (S.gatherT > 1) {
        S.gatherT -= 1;
        const a = Math.random() * 6.28, rr = 0.5 + Math.random() * 1.3;
        const x = c.feet.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).addScaledVector(up, 0.15 + Math.random() * 0.25);
        const v = S.palm.clone().sub(x).multiplyScalar(0.8).addScaledVector(e2, Math.cos(a) * 1.1).addScaledVector(e1, -Math.sin(a) * 1.1);
        this.puff(x, v, 0.3 + Math.random() * 0.2, 0.25, 0.8 + Math.random() * 0.4, 0.4, 0.8);
      }
      if (!S.pack && c.t >= BREAK && c.t < 2) this.packs.push((S.pack = this.breakOut(c)));
    }
    for (const [k, S] of this.casts) {
      if (S.seen === this.frame) continue;
      // (Broken off before it took hold: the pack is blown away.)
      if (S.pack && !S.pack.landed && !banks.some((b) => b.at.distanceTo(S.pack!.to) < 1)) S.pack.lost = true;
      this.casts.delete(k);
    }
    this.run(dt);

    // ---- the bank: rises behind the pack, turns, thins
    for (const b of banks) {
      if (this.known.has(b.id)) continue;
      this.known.add(b.id);
      for (const p of this.packs) if (p.to.distanceTo(b.at) < 1) p.landed = true;
      if (b.t > 3) continue;
      const free = this.banks.findIndex((x) => !x), slot = free >= 0 ? free : this.banks.reduce((o, x, i) => (x!.t > this.banks[o]!.t ? i : o), 0);
      this.banks[slot] = { id: b.id, at: b.at.clone(), r: b.r, t: b.t, burst: false, hangT: 0 };
    }
    this.counts.banks = 0;
    this.banks.forEach((b, i) => {
      if (!b) return;
      b.t += dt;
      if (b.t > BANK_LIFE) { this.banks[i] = null; return; }
      if (cam.distanceTo(b.at) > 320) return;
      this.counts.banks++;
      const light = this.light(b.at), up = b.at.clone().normalize(), [e1, e2] = across(up);
      this.bank.put(i, b.id, b.at, b.r, smooth(0.15, 1.7, b.t) * (1 - 0.45 * smooth(4.4, BANK_LIFE, b.t)), smooth(0.15, 0.8, b.t) * (1 - smooth(3.9, BANK_LIFE, b.t)), b.t * 0.55 + 0.7 * smooth(0, 1.6, b.t), light);
      if (!b.burst && b.t > 0.3) {
        b.burst = true;
        const n = this.num('burst');
        for (let k = 0; k < n; k++) {
          const a = (k / n) * 6.28 + rnd(0.12), far = 0.3 + 0.7 * Math.sqrt(Math.random());
          const out = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)), x = b.at.clone().addScaledVector(out, b.r * 0.5 * far);
          x.setLength(this.groundR(x) + 0.2 + Math.random() * 0.6);
          // (Drag 1.7: it comes to rest speed / 1.7 further out; all of it turns the way the pack ran.)
          const round = e2.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, -Math.sin(a));
          this.puff(x, out.multiplyScalar(b.r * 0.85 * far).addScaledVector(round, 2.6).addScaledVector(up, 0.2 + Math.random() * 0.4), 0.7 + Math.random() * 0.7, 0.45, 2 + Math.random() * 2.2, 0.08 + Math.random() * 0.2, 1.7);
        }
      }
      b.hangT += dt * this.num('hang') * smooth(0.5, 1.2, b.t) * (1 - smooth(3, 5, b.t));
      while (b.hangT > 1) {
        b.hangT -= 1;
        const a = Math.random() * 6.28, rr = b.r * (0.7 + 0.45 * Math.random());
        const x = b.at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr);
        x.setLength(this.groundR(x) + 0.15 + Math.random() * 0.5);
        this.puff(x, e2.clone().multiplyScalar(Math.cos(a) * 1.3).addScaledVector(e1, -Math.sin(a) * 1.3), 0.7 + Math.random() * 0.7, 0.3, 2 + Math.random() * 1.6, 0.08 + Math.random() * 0.16, 0.3);
      }
    });

    // ---- the veiled
    let veiled = 0;
    for (const p of people) {
      let S = this.shrouds.get(p.id);
      if (!S) this.shrouds.set(p.id, (S = { t: 0, seed: Math.random(), seen: 0, trailT: Math.random(), walked: 0, foot: 1 }));
      S.t += dt;
      S.seen = this.frame;
      veiled++;
      const d = cam.distanceTo(p.feet);
      if (d > 260) continue;
      // An enemy's mist closes over them and goes with them; the player's own keep theirs, thinning as it runs out.
      const closing = p.own ? smooth(0.35, 1.3, S.t) : smooth(0, 0.8, S.t);
      const k = p.own ? closing * (0.45 + 0.55 * smooth(0, 3, p.left)) : closing * (1 - smooth(0.7, 1.5, S.t));
      if (k <= 0.01) continue;
      const up = p.feet.clone().normalize(), g = this.groundR(p.feet), light = this.light(p.feet);
      const [e1, e2] = across(up);
      const rings = d < 90 ? 5 : 3;
      for (let i = 0; i < rings; i++) {
        const f = i / rings, w = 1 + f * 0.7;
        const a = this.uT.value * (0.55 + 0.5 * f) * (i % 2 ? -1 : 1) + S.seed * 6.28 + i * 2.4;
        const h = 0.22 + 1.35 * f + 0.1 * Math.sin(this.uT.value * 0.9 + i * 1.7 + S.seed * 9);
        const out = 0.34 - 0.12 * f;
        const x = p.feet.clone().addScaledVector(e1, Math.cos(a) * out).addScaledVector(e2, Math.sin(a) * out).addScaledVector(up, h).addScaledVector(p.vel, -0.1 * w);
        this.draw(x, (0.86 - 0.3 * f) * this.num('shroudSize'), 0.75 + 0.35 * f, k * this.num('shroud') * (1 - 0.45 * f), a * 0.35, S.seed + i * 0.13, light, g);
      }
      // Moving, it streams off them low along the ground, and the grass they tread on is wet with dew.
      const speed = p.vel.length();
      if (p.own && S.t > 1 && speed > 0.3 && d < 110) {
        S.walked += speed * dt;
        if (S.walked > 0.72) {
          S.walked = 0;
          S.foot = -S.foot;
          this.prints.press(p.feet, p.vel, S.foot, 0.36);
          if (S.foot > 0) this.dew.lay(p.feet, 1.1, 4.5);
        }
      }
      if (p.own && speed > 0.5 && d < 120) {
        S.trailT += dt * this.num('trail') * Math.min(1, speed / 3);
        while (S.trailT > 1) {
          S.trailT -= 1;
          this.puff(p.feet.clone().addScaledVector(up, 0.2 + Math.random() * 0.7).add(new THREE.Vector3(rnd(0.2), rnd(0.2), rnd(0.2))), p.vel.clone().multiplyScalar(0.25), 0.34 + Math.random() * 0.2, 0.35, 0.8 + Math.random() * 0.6, 0.34 * k, 1.5);
        }
      }
    }
    for (const [id, S] of this.shrouds) if (S.seen !== this.frame) this.shrouds.delete(id);
    // Over: torn apart by a blow in the shape of a leaping wolf, or sliding off into the ground.
    for (const { feet, face, hit } of ends) {
      if (cam.distanceTo(feet) > 200) continue;
      const up = feet.clone().normalize(), fwd = face.clone().addScaledVector(up, -face.dot(up)).normalize();
      if (hit) this.leapers.push({ at: feet.clone(), fwd, t: 0, seed: Math.random() });
      const n = hit ? this.num('tear') : this.num('lift');
      for (let i = 0; i < n; i++) {
        const out = new THREE.Vector3(rnd(1), rnd(1), rnd(1));
        out.addScaledVector(up, -out.dot(up)).normalize();
        const x = feet.clone().addScaledVector(up, 0.3 + Math.random() * 1.3).addScaledVector(out, 0.25);
        if (hit) this.puff(x, out.clone().multiplyScalar(2.5 + Math.random() * 3.5).addScaledVector(fwd, 2.5).addScaledVector(up, rnd(1.2)), 0.34 + Math.random() * 0.28, 1.0, 0.55 + Math.random() * 0.6, 0.5, 3);
        else this.puff(x, out.clone().multiplyScalar(0.4).addScaledVector(up, -0.5 - Math.random() * 0.5), 0.36 + Math.random() * 0.25, 0.45, 1.3 + Math.random() * 0.7, 0.42, 0.5);
        if (hit && i % 2 === 0) this.spawn(x, out.multiplyScalar(4).addScaledVector(up, 1), 0.4, 0.03, 0, glint.clone().multiplyScalar(1.6), 2, 0);
      }
    }
    this.leaping(dt);
    this.dew.update(dt);
    this.prints.update(dt);
    this.threads.end();
    this.wolves.end();
    this.counts.wolves = this.wolves.count;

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
