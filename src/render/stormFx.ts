/**
 * Step 156: thunderstorms: the lightning and the rainbow after. (The dark cloud, the rain and the wind are the front's
 * own: weather.ts, clouds.ts, rainFx.ts.)
 *
 * Lightning must never be mistaken for a Sky Spear: most of it stays inside the cloud (a flash that lights the cloud and
 * the land under it), and a bolt only ever comes down on the open sea or a high peak, away from people and buildings.
 * It is gentle: one flash at a time, at least GAP_S apart, and a setting turns it off. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { uFlash } from './weather';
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
const SEGMENTS = 160;
const BOW_M = 46;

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
  private readonly bow: THREE.Mesh;
  private readonly uBow = uniform(0);
  private wait = 1.5;
  private t = FLASH_S;
  private strikes = false;
  private held = false;
  private count = 0;
  private readonly at = new THREE.Vector3(0, 1, 0);
  private readonly hit = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  constructor(private readonly h: StormHooks) {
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
    const core = smoothstep(0.35, 0.05, abs(x)), glow = pow(float(1).sub(abs(x)).max(0), 2);
    m.colorNode = vec4(vec3(0.85, 0.92, 1.1).mul(core.mul(9)).add(vec3(0.35, 0.5, 1).mul(glow.mul(1.6))).mul(this.uBolt), 1);
    this.bolt = new THREE.Mesh(g, m);
    this.bolt.name = 'storm bolt';
    this.bolt.renderOrder = 7;

    // The rainbow: a flat arch that always faces the camera, as a real one does.
    const ring = new THREE.RingGeometry(BOW_M * 0.86, BOW_M * 1.02, 72, 1, 0, Math.PI);
    const mb = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    mb.name = 'rainbow';
    const p: N = varying(positionGeometry.xy);
    const r = (TSL as any).length(p).div(BOW_M).sub(0.86).div(0.16);
    const band = (c: number, w: number): N => smoothstep(w, 0, abs(r.sub(c)));
    // Violet inside, red outside.
    const colour = vec3(band(0.76, 0.24).add(band(0.12, 0.16).mul(0.45)), band(0.52, 0.24), band(0.25, 0.24));
    const feet = smoothstep(0.02, 0.45, p.y.div(BOW_M));
    mb.colorNode = vec4(colour.mul(feet).mul(this.uBow), 1);
    this.bow = new THREE.Mesh(ring, mb);
    this.bow.name = 'rainbow';
    this.bow.renderOrder = 7;
    this.bow.matrixAutoUpdate = false;
    for (const o of [this.bolt, this.bow]) { o.frustumCulled = false; o.visible = false; this.group.add(o); }
  }

  /** Step 196: called at each flash (its thunder). */
  struck: (() => void) | null = null;

  /**
   * Per frame. `light`: 0 at the darkest night .. 1 by full day where the camera looks. `flashes`: the player's setting.
   */
  update(fronts: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3, sun: THREE.Vector3, light: number, flashes: boolean, dt: number): void {
    const storms = fronts.filter((f) => f.storm > 0.35);
    this.lightning(storms, focus, camera, light, flashes, dt);
    this.rainbow(storms, focus, camera, sun);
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
    uFlash.value.set(this.at.x, this.at.y, this.at.z, k * (0.7 + 1.1 * light));
    this.uBolt.value = k;
    this.bolt.visible = k > 0.01 && this.strikes;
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
    for (let k = 0; k < 6; k++) {
      this.spot(f, this.hit);
      if (k === 0) this.at.copy(this.hit);
      const h = this.h.ground(this.hit.x, this.hit.y, this.hit.z);
      if (!boltMayHit(h) || this.h.taken(this.hit, CLEAR_M)) continue;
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
    (this.bolt.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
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

  /** A rainbow behind the storm nearest the spot looked at, where the sun shines again on the last of its rain. */
  private rainbow(storms: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3, sun: THREE.Vector3): void {
    let k = 0;
    const d = this.tmp;
    if (storms.length) {
      const look = focus.toArray();
      const f = storms.reduce((a, b) => (depthIn(a, look) >= depthIn(b, look) ? a : b));
      d.fromArray(f.dir).addScaledVector(this.e1.fromArray(f.way), -(f.radiusM * 0.92) / PLANET_RADIUS_M).normalize();
      const up = sun.dot(d);
      // The sun must be up but not high (a real one sinks below the land once the sun stands above 42 degrees; ours stays a little longer).
      const low = Math.min(1, Math.max(0, (up - 0.08) / 0.15)) * Math.min(1, Math.max(0, (0.95 - up) / 0.25));
      const others = 1 - Math.min(1, Math.max(0, camera.length() - PLANET_RADIUS_M - 260) / 120);
      k = low * others * Math.min(1, (f.storm - 0.35) / 0.4);
      if (k > 0.01) k *= this.h.rain(d);
    }
    this.uBow.value = k * 0.34;
    this.bow.visible = k > 0.01;
    if (!this.bow.visible) return;
    const e3 = this.e2.copy(camera).addScaledVector(d, -camera.dot(d)).normalize();
    this.e1.crossVectors(d, e3);
    const h = Math.max(0, this.h.ground(d.x, d.y, d.z));
    this.basis.makeBasis(this.e1, d, e3).setPosition(d.x * (PLANET_RADIUS_M + h), d.y * (PLANET_RADIUS_M + h), d.z * (PLANET_RADIUS_M + h));
    this.bow.matrix.copy(this.basis);
    this.bow.matrixWorldNeedsUpdate = true;
  }

  /** Tools: a flash now; `hold` keeps it at its brightest until the next call (for pictures on a slow machine). */
  flashNow(hold = false): void {
    this.wait = 0;
    this.t = FLASH_S;
    this.held = hold;
  }
  get info(): { flash: number; bolt: boolean; rainbow: number } {
    return { flash: uFlash.value.w, bolt: this.bolt.visible, rainbow: this.uBow.value };
  }
}
