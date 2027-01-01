/**
 * Step 156: thunderstorms: the lightning and the rainbow after. (The dark cloud, the rain and the wind are the front's
 * own: weather.ts, clouds.ts, rainFx.ts; the rainbow: rainbow.ts.)
 *
 * Lightning must never be mistaken for a Sky Spear: most of it stays inside the cloud (a flash that lights the cloud and
 * the land under it), and a bolt only ever comes down on the open sea or a high peak, away from people and buildings.
 * Dry lightning (step 289, Goldgrass) never comes down at all: it runs sideways out beyond the horizon, and dies out high up.
 * It is gentle: one flash at a time, at least GAP_S apart, and a setting turns it off. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { RainbowView } from './rainbow';
import { DRY_FLASH, FLASH, RED_FLASH, uFlash, uFlashTint } from './weather';
import { depthIn, type FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, float, mix, positionGeometry, pow, smoothstep, uniform, varying, vec3, vec4 } = TSL as any;

/** Seconds between two flashes: never less than the first, usually up to the second. */
export const GAP_S = [2.6, 7] as const;
/** How long a flash lasts (s): a stroke, a weaker second one, and its fading. */
export const FLASH_S = 0.75;
/** When a flash is at its brightest. */
const HOLD_S = 0.03;
/** The underside of the cloud (m above the sea). */
const CLOUD_M = 46;
/** Bolts come down only on sea deeper than the first or land higher than the second (m), this far from anyone (m). */
const SEA_M = -2, PEAK_M = 28, CLEAR_M = 32;
/** The most points of a bolt with its forks, and their ribbon's quads. */
const SEGMENTS = 420;
/** Dry lightning: its height (m above the sea), how long it takes to spread (s), and how high up the camera still sees it over the horizon (m). */
export const CRAWL = { high: 36, spread: 0.16, near: 110 } as const;

/** How bright a flash is `t` seconds after it began, 0..1. */
export function flashAt(t: number): number {
  if (t < 0 || t >= FLASH_S) return 0;
  const first = Math.min(1, t / 0.03) * Math.exp(-t * 9);
  const second = t < 0.17 ? 0 : 0.7 * Math.min(1, (t - 0.17) / 0.03) * Math.exp(-(t - 0.17) * 7);
  return Math.max(first, second) * Math.min(1, (FLASH_S - t) / 0.15);
}

/** Whether a bolt may come down on ground this high (m above the sea). */
export const boltMayHit = (h: number): boolean => h < SEA_M || h > PEAK_M;

export interface StormHooks {
  /** The ground's height above the sea (m) at a unit direction. */
  ground(x: number, y: number, z: number): number;
  /** Whether someone or a building stands within m metres of a unit direction. */
  taken(d: THREE.Vector3, m: number): boolean;
  /** How much of a front's fall is rain at a unit direction (0..1). */
  rain(d: THREE.Vector3): number;
}

const rnd = (k: number): number => (Math.random() * 2 - 1) * k;

export class StormView {
  readonly group = new THREE.Group();
  private readonly bolt: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly uBolt = uniform(0);
  readonly bow: RainbowView;
  private wait = 1.5;
  private t = FLASH_S;
  private strikes = false;
  private held = false;
  private count = 0;
  private crawls = false;
  private readonly at = new THREE.Vector3(0, 1, 0);
  private readonly hit = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();

  constructor(private readonly h: StormHooks, heights: THREE.CubeTexture) {
    this.group.name = 'storm';
    // The bolt: camera-facing ribbons, one per stretch (instances: start xyz + width, end xyz + width).
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(SEGMENTS * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(SEGMENTS * 4), 4);
    for (const x of [this.a, this.b]) x.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('boltFrom', this.a);
    g.setAttribute('to', this.b);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.name = 'storm bolt';
    const from: N = attribute('boltFrom', 'vec4'), to: N = attribute('to', 'vec4');
    const on = mix(from, to, positionGeometry.y);
    const view = (TSL as any).cameraPosition.sub(on.xyz);
    const side = (TSL as any).normalize((TSL as any).cross(to.xyz.sub(from.xyz), view));
    // At least about a pixel and a half wide, however far.
    const wide = (TSL as any).max(on.w, (TSL as any).length(view).mul(0.0011));
    m.positionNode = on.xyz.add(side.mul(positionGeometry.x.mul(wide)));
    const x: N = varying(positionGeometry.x);
    // (A stretch metres wide is the glow behind dry lightning: soft all round.)
    const broad = varying(smoothstep(4, 8, from.w)), y: N = varying(positionGeometry.y), soft = float(1).sub(x.mul(x)).sub(y.mul(2).sub(1).pow(2)).max(0).pow(2);
    const core = smoothstep(0.35, 0.05, abs(x)), glow = pow(float(1).sub(abs(x)).max(0), 2);
    const line = vec3(0.85, 0.92, 1.1).mul(core.mul(9)).add(vec3(0.35, 0.5, 1).mul(glow.mul(1.6)));
    m.colorNode = vec4(mix(line, vec3(0.5, 0.34, 0.85).mul(soft.mul(0.6)), broad).mul(this.uBolt), 1);
    this.bolt = new THREE.Mesh(g, m);
    this.bolt.name = 'storm bolt';
    this.bolt.renderOrder = 7;

    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.bow = new RainbowView(h, heights);
    this.group.add(this.bolt, this.bow.mesh);
  }

  /** Step 197: called at each flash (its thunder). */
  struck: (() => void) | null = null;

  /**
   * Per frame. `light`: 0 at the darkest night .. 1 by full day where the camera looks. `flashes`: the player's setting.
   */
  update(fronts: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3, sun: THREE.Vector3, light: number, flashes: boolean, dt: number): void {
    const storms = fronts.filter((f) => f.storm > 0.35);
    // (An ash storm's is red, and never leaves the cloud.)
    this.lightning(fronts.some((f) => Math.max(f.soot, f.dry) > 0.35) ? fronts.filter((f) => Math.max(f.storm, f.soot, f.dry) > 0.35) : storms, focus, camera, light, flashes, dt);
    this.bow.update(storms, focus, camera, sun, dt);
  }

  private lightning(storms: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3, light: number, flashes: boolean, dt: number): void {
    this.t = this.held && this.t < FLASH_S ? HOLD_S : this.t + dt;
    if (!flashes) this.t = FLASH_S;
    if (this.t >= FLASH_S && flashes && storms.length) {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.wait = GAP_S[0] + Math.random() * (GAP_S[1] - GAP_S[0]) - FLASH_S;
        this.strike(storms, focus, camera);
      }
    }
    const k = flashAt(this.t);
    // (A flash by night needs less light to be seen, and must not dazzle.)
    uFlash.value.set(this.at.x, this.at.y, this.at.z, k * (0.7 + 1.1 * light) * (this.crawls && this.strikes ? 0.3 : 1));
    this.uBolt.value = this.crawls ? k * (0.5 + 0.5 * light) : k;
    this.bolt.visible = k > 0.01 && this.strikes;
    // (Dry lightning spreads from where it began.)
    (this.bolt.geometry as THREE.InstancedBufferGeometry).instanceCount = this.crawls && !this.held ? Math.ceil(this.count * Math.min(1, this.t / CRAWL.spread)) : this.count;
  }

  /** Starts a flash in one of the storms on this side of the planet (the one looked at, mostly). */
  private strike(storms: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3): void {
    const c = this.tmp.copy(camera).normalize();
    const seen = storms.filter((f) => f.dir[0] * c.x + f.dir[1] * c.y + f.dir[2] * c.z > 0.2);
    if (!seen.length) return;
    const look = focus.toArray();
    const near = seen.reduce((a, b) => (depthIn(a, look) >= depthIn(b, look) ? a : b));
    const f = Math.random() < 0.75 ? near : seen[Math.floor(Math.random() * seen.length)];
    this.strikes = false;
    const red = f.soot > f.storm;
    this.crawls = f.dry > Math.max(f.storm, f.soot);
    uFlashTint.value.setRGB(...(red ? RED_FLASH : this.crawls ? DRY_FLASH : FLASH));
    if (this.crawls) this.crawl(f, focus, camera);
    else for (let k = 0; k < 6; k++) {
      this.spot(f, this.hit);
      if (k === 0) this.at.copy(this.hit);
      const h = this.h.ground(this.hit.x, this.hit.y, this.hit.z);
      if (red || !boltMayHit(h) || this.h.taken(this.hit, CLEAR_M)) continue;
      this.at.copy(this.hit);
      this.build(this.hit, Math.max(0, h));
      this.strikes = true;
      break;
    }
    this.t = 0;
    this.struck?.();
  }

  /** A place under a storm (unit), within three quarters of its radius. */
  private spot(f: FrontNow, out: THREE.Vector3): void {
    const a = Math.random() * Math.PI * 2, r = (Math.sqrt(Math.random()) * 0.75 * f.radiusM) / PLANET_RADIUS_M;
    out.fromArray(f.dir);
    this.e1.fromArray(f.way);
    this.e2.crossVectors(this.e1, out);
    out.addScaledVector(this.e1, Math.cos(a) * r).addScaledVector(this.e2, Math.sin(a) * r).normalize();
  }

  /** A jagged bolt from the cloud down to `d` (unit), `h` metres above the sea, with a few forks that die out. */
  private build(d: THREE.Vector3, h: number): void {
    this.count = 0;
    this.e1.set(0, 1, 0).cross(d);
    if (this.e1.lengthSq() < 1e-4) this.e1.set(1, 0, 0);
    this.e1.normalize();
    this.e2.crossVectors(d, this.e1);
    // (Over a high peak the cloud's underside is close: it always has some way to fall.)
    const foot = d.clone().multiplyScalar(PLANET_RADIUS_M + h), top = d.clone().multiplyScalar(PLANET_RADIUS_M + Math.max(CLOUD_M, h + 22)).addScaledVector(this.e1, rnd(9)).addScaledVector(this.e2, rnd(9));
    const main = this.jag(top, foot, 5, 0.17);
    this.line(main, 0.75, 0.4);
    for (let k = 0; k < 4; k++) {
      const i = Math.floor(main.length * (0.15 + Math.random() * 0.5)), from = main[i];
      const len = 6 + Math.random() * 9;
      const end = from.clone().addScaledVector(d, -len * 0.8).addScaledVector(this.e1, rnd(len)).addScaledVector(this.e2, rnd(len));
      this.line(this.jag(from, end, 3, 0.2), 0.32, 0.03);
    }
    this.a.needsUpdate = this.b.needsUpdate = true;
  }

  /**
   * Dry lightning: out beyond the horizon the camera faces, branches running sideways and drooping from one place, a
   * glow behind them. They die out high up: nothing comes down. From high up it is a flash in the cloud, as in any storm.
   */
  private crawl(f: FrontNow, focus: THREE.Vector3, camera: THREE.Vector3): void {
    const high = camera.length() - PLANET_RADIUS_M, at = this.hit;
    if (high > CRAWL.near) { this.spot(f, this.at); return; }
    const ahead = focus.clone().multiplyScalar(PLANET_RADIUS_M).sub(camera), c = this.tmp.copy(camera).normalize();
    ahead.addScaledVector(c, -ahead.dot(c)).normalize();
    const across = new THREE.Vector3().crossVectors(c, ahead);
    // As far from the camera as its horizon is, and as the horizon of a place that high: there it stands just over the land.
    const sink = Math.acos(PLANET_RADIUS_M / (PLANET_RADIUS_M + Math.max(1, high))) + Math.acos(PLANET_RADIUS_M / (PLANET_RADIUS_M + CRAWL.high));
    const a = rnd(0.33), m = sink * (0.74 + 0.1 * Math.random());
    const go = (k: number, out: THREE.Vector3): THREE.Vector3 => out.copy(c).multiplyScalar(Math.cos(k)).addScaledVector(ahead, Math.sin(k) * Math.cos(a)).addScaledVector(across, Math.sin(k) * Math.sin(a)).normalize();
    go(m, at);
    // (Its light on the land: this side of the horizon.)
    go(m * 0.62, this.at);
    this.strikes = true;
    this.count = 0;
    this.e2.copy(at);
    this.e1.copy(across).addScaledVector(at, -across.dot(at)).normalize();
    const from = at.clone().multiplyScalar(PLANET_RADIUS_M + CRAWL.high + rnd(3));
    const to = (p: THREE.Vector3, x: number, y: number): THREE.Vector3 => p.clone().addScaledVector(this.e1, x).addScaledVector(this.e2, y);
    this.line([to(from, -75, -2), to(from, 75, -2)], 42, 42);
    for (const side of [-1, 1]) {
      const arm = this.jag(from, to(from, side * (28 + Math.random() * 28), rnd(5) - 2), 5, 0.14);
      this.line(arm, 0.85, 0.2);
      for (let j = 0; j < 4; j++) {
        const root = arm[Math.floor(arm.length * (0.05 + 0.22 * j + Math.random() * 0.12))], l = 10 + Math.random() * 15;
        const twig = this.jag(root, to(root, side * l * (0.4 + Math.random() * 0.5), -l * (0.35 + Math.random() * 0.6)), 4, 0.17);
        this.line(twig, 0.45, 0.05);
        const end = twig[6 + Math.floor(Math.random() * 5)];
        this.line(this.jag(end, to(end, rnd(8), -4 - Math.random() * 7), 3, 0.2), 0.18, 0.02);
      }
    }
    // Nearest first, so that it spreads.
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array, p0 = A.slice(0, this.count * 4), p1 = B.slice(0, this.count * 4);
    const far = (n: number): number => (p0[n * 4 + 3] > 5 ? 0 : Math.hypot(p0[n * 4] - from.x, p0[n * 4 + 1] - from.y, p0[n * 4 + 2] - from.z));
    Array.from({ length: this.count }, (_, n) => n).sort((p, q) => far(p) - far(q)).forEach((n, k) => { A.set(p0.subarray(n * 4, n * 4 + 4), k * 4); B.set(p1.subarray(n * 4, n * 4 + 4), k * 4); });
    this.a.needsUpdate = this.b.needsUpdate = true;
  }

  private jag(a: THREE.Vector3, b: THREE.Vector3, depth: number, rough: number): THREE.Vector3[] {
    let pts = [a.clone(), b.clone()], amp = a.distanceTo(b) * rough;
    for (let n = 0; n < depth; n++, amp *= 0.55) {
      const next = [pts[0]];
      for (let i = 0; i + 1 < pts.length; i++) next.push(pts[i].clone().lerp(pts[i + 1], 0.5).addScaledVector(this.e1, rnd(amp)).addScaledVector(this.e2, rnd(amp)), pts[i + 1]);
      pts = next;
    }
    return pts;
  }

  private line(pts: readonly THREE.Vector3[], w0: number, w1: number): void {
    const n = pts.length - 1, A = this.a.array as Float32Array, B = this.b.array as Float32Array;
    for (let i = 0; i < n && this.count < SEGMENTS; i++, this.count++) {
      const p = pts[i], q = pts[i + 1], o = this.count * 4;
      A.set([p.x, p.y, p.z, w0 + ((w1 - w0) * i) / n], o);
      B.set([q.x, q.y, q.z, w0 + ((w1 - w0) * (i + 1)) / n], o);
    }
  }

  /** Tools: a flash now; `hold` keeps it at its brightest until the next call (for pictures on a slow machine). */
  flashNow(hold = false): void {
    this.wait = 0;
    this.t = FLASH_S;
    this.held = hold;
  }
  get info(): { flash: number; bolt: boolean; rainbow: RainbowView['info'] } {
    return { flash: uFlash.value.w, bolt: this.bolt.visible, rainbow: this.bow.info };
  }
}
