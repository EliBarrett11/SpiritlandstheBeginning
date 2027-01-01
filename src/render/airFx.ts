import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { seaTime } from './sea';
import { fallAt } from './weather';
import { leafSheet } from './leafFall';
import { CUTOUT_LAYER } from './trees';
import { shareAt } from './weatherKinds';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, cameraPosition, cos, cross, cubeTexture, dot, float, floor, fract, length, max, mix, mod, normalize, positionGeometry, positionWorld, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } = TSL as any;

const R = PLANET_RADIUS_M;

/** A flat card, copied many times, with four random numbers each. */
export function cards(count: number, name = 'seed'): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const a = new Float32Array(count * 4);
  for (let k = 0; k < a.length; k++) { const s = Math.sin(k * 78.233 + 3.1) * 43758.5453; a[k] = s - Math.floor(s); }
  g.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = count;
  return g;
}

export function airMaterial(name: string): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.fog = false;
  m.name = name;
  return m;
}

/**
 * Step 109 (from step 101's rain): the box of air round the point looked at that rain, snow and sand fill. It moves with
 * the camera while what is in it stays where it is, and what leaves on one side comes in on the other.
 */
export class AirBox {
  readonly at = uniform(new THREE.Vector3());
  readonly e1 = uniform(new THREE.Vector3(1, 0, 0));
  readonly e2 = uniform(new THREE.Vector3(0, 1, 0));
  readonly up = uniform(new THREE.Vector3(0, 0, 1));
  /** How far the box has moved over the ground, in box widths. */
  readonly slide = uniform(new THREE.Vector2());
  readonly size = uniform(60);
  readonly tall = uniform(40);
  private readonly last = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private started = false;

  /** (Next time it starts afresh wherever the camera is.) */
  stop(): void {
    this.started = false;
  }

  /** `ground`: the ground's height there (m); `blow`: how far the wind carried what is in it since the last frame (m). */
  move(focus: THREE.Vector3, ground: number, size: number, tall: number, blow: THREE.Vector3 | null = null): void {
    const up = this.up.value, e1 = this.e1.value, e2 = this.e2.value, s = this.slide.value;
    if (!this.started) {
      e1.set(0, 1, 0);
      if (Math.abs(focus.y) > 0.9) e1.set(1, 0, 0);
      this.last.copy(focus);
      this.started = true;
    }
    // Carry the frame along the ground, and count how far the box slid over it.
    this.tmp.copy(focus).sub(this.last).multiplyScalar(R);
    if (blow) this.tmp.sub(blow);
    s.x = (s.x + this.tmp.dot(e1) / size) % 1;
    s.y = (s.y + this.tmp.dot(e2) / size) % 1;
    this.last.copy(focus);
    up.copy(focus);
    e1.addScaledVector(up, -e1.dot(up)).normalize();
    e2.crossVectors(up, e1);
    this.size.value = size;
    this.tall.value = tall;
    this.at.value.copy(focus).multiplyScalar(R + Math.max(0, ground) - 3);
  }

  /** The place in the box (-0.5..0.5 each way) of something with random numbers `xy`, and its foot on the box's floor. */
  spot(xy: N): { e: N; foot: N } {
    const e = fract(xy.sub(this.slide)).sub(0.5);
    return { e, foot: this.at.add(this.e1.mul(e.x.mul(this.size))).add(this.e2.mul(e.y.mul(this.size))) };
  }
}

/** The colour of what is in the air, by day and night. */
const lit = (c: THREE.Color, day: readonly number[], light: number): void => {
  c.setRGB(0.035 + day[0] * light, 0.045 + day[1] * light, 0.065 + day[2] * light);
};

const FLAKES = 6000, GRAINS = 4500;

/** Step 110: ash falls slower than snow, in bigger, darker, ragged flakes that wander more. */
const FLAKE = {
  snow: { day: [0.95, 0.97, 1], fall: 0.9, wander: 0.35, size: 1, blow: 1, alpha: 0.85 },
  ash: { day: [0.085, 0.078, 0.07], fall: 0.5, wander: 0.6, size: 1.9, blow: 0.6, alpha: 0.95 },
} as const;

/** Step 109: snow near the camera: soft flakes that wander down with the wind (Frostmoor, and high peaks elsewhere); step 110: or the Ashlands' ash. */
export class SnowView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly box = new AirBox();
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private readonly uAlpha = uniform(0);
  /** Flakes that fall between fronts, too (a share of them). */
  private readonly uAlways = uniform(0);
  /** A blizzard: its snow flies sideways, drawn out along the wind (0..1). */
  private readonly uDrive = uniform(0);
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  private readonly blow = new THREE.Vector3();

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture, private readonly what: 'snow' | 'ash' = 'snow') {
    const g = cards(FLAKES), m = airMaterial(what), F = FLAKE[what];
    const s: N = attribute('seed', 'vec4');
    const { e, foot } = this.box.spot(s.xy);
    const h = fract(s.z.sub(seaTime.mul(s.w.mul(0.5).add(F.fall)).div(this.box.tall)));
    const t = seaTime.mul(s.w.mul(0.6).add(0.7));
    const wander = vec2(sin(t.add(s.x.mul(40))), sin(t.mul(0.8).add(s.y.mul(40)))).mul(F.wander);
    const p0 = foot.add(this.box.up.mul(h.mul(this.box.tall))).add(this.box.e1.mul(wander.x)).add(this.box.e2.mul(wander.y));
    const dist = length(p0.sub(cameraPosition));
    const wide = max(s.w.mul(0.03).add(0.035), dist.mul(0.0021)).mul(F.size);
    const view = normalize(cameraPosition.sub(p0));
    const right = normalize(cross(this.box.up, view)), over = cross(view, right);
    const up = normalize(p0);
    const w = normalize(this.uWind.sub(up.mul(dot(up, this.uWind).add(0.22)))), across = normalize(cross(w, view));
    m.positionNode = p0.add(mix(right, across, this.uDrive).mul(positionGeometry.x.mul(wide))).add(mix(over, w, this.uDrive).mul(positionGeometry.y.sub(0.5).mul(wide).mul(this.uDrive.mul(s.w.mul(9).add(5)).add(1))));
    const share = shareAt(up, cubeTexture(heights, up).level(0).r)[what];
    const always = smoothstep(0.93, 0.931, s.w).mul(this.uAlways);
    const edge = smoothstep(0.5, 0.36, max(abs(e.x), abs(e.y)));
    const a = varying(max(fallAt(p0), always).mul(share).mul(edge).mul(smoothstep(1.2, 4, dist)).mul(this.uAlpha));
    const q: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)));
    // (Ash: dark flakes, some paler.)
    const tint: N = what === 'ash' ? varying(s.w.mul(s.w).mul(0.65).add(0.2)) : float(1);
    m.colorNode = vec4(this.uLight.mul(tint), a.mul(smoothstep(0.5, 0.15, length(q))));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = what;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** `snow`: how much falls where the camera looks (0..1); `calm`: the odd flake between fronts there (0..1). */
  update(focus: THREE.Vector3, altitude: number, snow: number, calm: number, wind: THREE.Vector3, light: number, dt: number, white = 0): void {
    const near = 1 - Math.min(1, Math.max(0, (altitude - 90) / 60));
    this.mesh.visible = Math.max(snow, calm) > 0.01 && near > 0 && this.amount > 0;
    if (!this.mesh.visible) return this.box.stop();
    this.blow.copy(wind).addScaledVector(focus, -wind.dot(focus)).multiplyScalar(dt * (0.7 + 1.5 * snow + 11 * white) * FLAKE[this.what].blow);
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(130, Math.max(30, altitude * 1.5)), Math.min(90, altitude * 1.05 + 8), this.blow);
    lit(this.uLight.value, FLAKE[this.what].day, light);
    this.uAlpha.value = FLAKE[this.what].alpha * near;
    this.uAlways.value = calm;
    this.uDrive.value = white;
    this.uWind.value.copy(wind);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(FLAKES * this.amount);
  }
}

/** Sand blows this fast (m/s). */
export const SAND_MS = 9;

/** (And a blizzard's: snow streaming low over the ground, `what` 'snow'.) Step 109: Sunscar's front: sand streaming low over the ground and flying off the dune crests, downwind. */
export class SandView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly box = new AirBox();
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private readonly uAlpha = uniform(0);
  private readonly blow = new THREE.Vector3();

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture, private readonly what: 'sand' | 'snow' = 'sand') {
    const g = cards(GRAINS), m = airMaterial(what === 'sand' ? 'blowing sand' : 'drifting snow');
    const s: N = attribute('seed', 'vec4');
    // (Some overtake the others: the box carries them all at one speed.)
    const extra = seaTime.mul(s.w.sub(0.5).mul(SAND_MS * 0.5)).div(this.box.size);
    const { e, foot } = this.box.spot(s.xy.add(vec2(dot(this.uWind, this.box.e1), dot(this.uWind, this.box.e2)).mul(extra)));
    const up = normalize(foot);
    const w = normalize(this.uWind.sub(up.mul(dot(up, this.uWind))));
    const high = (q: N): N => cubeTexture(heights, normalize(q)).level(0).r;
    const h = high(foot), h1 = high(up.mul(R).sub(w.mul(3.5))), h2 = high(up.mul(R).sub(w.mul(8)));
    // Just behind a crest the sand flies on at the crest's height, sinking and thinning as it goes.
    const crest = max(h1, h2.sub(0.5));
    const plume = smoothstep(0.35, 1.4, crest.sub(h));
    const lift = s.z.mul(s.z).mul(1.5).add(0.05);
    const p0 = up.mul(max(h, 0).add(R)).add(up.mul(max(crest.sub(h), 0).mul(plume).mul(0.85))).add(up.mul(lift));
    const dist = length(p0.sub(cameraPosition));
    // One in four is a wide soft wisp, the others thin streaks.
    const wisp = smoothstep(0.75, 0.751, s.w);
    const long = mix(s.w.mul(1.2).add(0.7), float(5), wisp), wide = max(mix(float(0.016), float(0.75), wisp), dist.mul(0.0009));
    const across = normalize(cross(w, cameraPosition.sub(p0)));
    m.positionNode = p0.add(across.mul(positionGeometry.x.mul(wide))).add(w.mul(positionGeometry.y.sub(0.5).mul(long)));
    const edge = smoothstep(0.5, 0.36, max(abs(e.x), abs(e.y)));
    // (In gusts: bands of thicker sand.)
    const x = dot(p0, w);
    const gust = sin(x.mul(0.13).sub(seaTime.mul(1.1)).add(sin(dot(p0, cross(up, w)).mul(0.11)).mul(2))).mul(0.4).add(0.6);
    const share = shareAt(up, h)[what].mul(smoothstep(0.2, 0.8, h));
    const a = varying(fallAt(p0).mul(share).mul(edge).mul(gust).mul(plume.mul(0.9).add(0.45)).mul(mix(float(0.5), float(0.17), wisp)).mul(smoothstep(1.5, 5, dist)).mul(this.uAlpha));
    const x1: N = varying(positionGeometry.x.mul(2)), y1: N = varying(positionGeometry.y);
    m.colorNode = vec4(this.uLight, a.mul(smoothstep(0, 0.35, y1)).mul(smoothstep(1, 0.6, y1)).mul(smoothstep(1, 0, abs(x1))));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = m.name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  update(focus: THREE.Vector3, altitude: number, sand: number, wind: THREE.Vector3, light: number, dt: number): void {
    const near = 1 - Math.min(1, Math.max(0, (altitude - 100) / 60));
    this.mesh.visible = sand > 0.01 && near > 0 && this.amount > 0;
    if (!this.mesh.visible) return this.box.stop();
    this.uWind.value.copy(wind);
    this.blow.copy(wind).addScaledVector(focus, -wind.dot(focus)).normalize().multiplyScalar(dt * SAND_MS);
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(140, Math.max(36, altitude * 1.7)), 1, this.blow);
    lit(this.uLight.value, this.what === 'sand' ? [0.92, 0.6, 0.34] : [0.95, 0.98, 1], light);
    this.uAlpha.value = near;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(GRAINS * this.amount);
  }
}

const WISPS = 40, DEVILS = 3, PUFFS = 80;
/** A steam wisp's life (s); a dust devil's height (m: far below a Whirlwind's 26) and pace (m/s). */
const WISP_S = 7;
export const DEVIL_M = 3.4;
const DEVIL_MS = 1.7;

interface Devil { at: THREE.Vector3; age: number; life: number; size: number }

/**
 * Step 109: steam rising off Greenwild's canopy after a downpour, and Sunscar's little dust devils between fronts.
 * `jungle` and `desert`: how much of each terrain a direction is (0..1; 0 where none may appear).
 */
export class PuffView {
  readonly group = new THREE.Group();
  amount = 1;
  readonly devils: Devil[] = [];
  private readonly steam: THREE.Mesh;
  private readonly dust: THREE.Mesh;
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly uSteam = uniform(0);
  private readonly uSteamLight = uniform(new THREE.Color());
  private readonly uDustLight = uniform(new THREE.Color());
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uNow = uniform(0);
  private readonly born = new Float32Array(WISPS).fill(-1e3);
  private now = 0;
  private wait = 2;
  private readonly tmp = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();

  constructor(private readonly env: { ground(x: number, y: number, z: number): number; jungle(d: THREE.Vector3): number; desert(d: THREE.Vector3): number }) {
    const g = cards(WISPS);
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(WISPS * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('spot', this.spots);
    const m = airMaterial('steam');
    {
      const s: N = attribute('seed', 'vec4'), q: N = attribute('spot', 'vec4');
      const age = this.uNow.sub(q.w).div(WISP_S).clamp(0, 1);
      const up = normalize(q.xyz);
      const p0 = q.xyz.add(up.mul(age.mul(5))).add(this.uWind.mul(age.mul(age).mul(4)));
      const view = normalize(cameraPosition.sub(p0));
      const right = normalize(cross(up, view)), over = cross(view, right);
      const size = mix(float(2.5), float(6.5), age).mul(s.x.mul(0.5).add(0.75));
      m.positionNode = p0.add(right.mul(positionGeometry.x.mul(size))).add(over.mul(positionGeometry.y.sub(0.5).mul(size).mul(1.3)));
      const c: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)));
      const a = varying(sin(age.mul(Math.PI)).mul(this.uSteam).mul(smoothstep(5, 14, length(cameraPosition.sub(p0)))));
      const sd: N = varying(s.y.mul(30));
      const torn = sin(c.x.mul(9).add(sd)).mul(sin(c.y.mul(11).sub(sd.mul(1.7)))).mul(0.12);
      m.colorNode = vec4(this.uSteamLight, smoothstep(0.5, 0.05, length(c).add(torn)).mul(a).mul(0.2));
    }
    this.steam = new THREE.Mesh(g, m);

    const g2 = cards(DEVILS * PUFFS);
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(DEVILS * PUFFS * 4), 4);
    this.from.setUsage(THREE.DynamicDrawUsage);
    g2.setAttribute('spot', this.from);
    const m2 = airMaterial('dust devil');
    {
      const s: N = attribute('seed', 'vec4'), q: N = attribute('spot', 'vec4');
      const y = fract(s.x.add(this.uNow.mul(s.z.mul(0.12).add(0.16))));
      const up = normalize(q.xyz);
      const e1 = normalize(cross(up, this.uWind)), e2 = cross(up, e1);
      const turn = s.y.mul(6.283).add(this.uNow.mul(float(8).sub(y.mul(3)))).sub(y.mul(4));
      const r = y.mul(y).mul(0.75).add(0.14).add(smoothstep(0.12, 0, y).mul(0.4)).mul(s.w.mul(0.4).add(0.8));
      // It leans and snakes a little.
      const lean = sin(this.uNow.mul(1.3).add(y.mul(3))).mul(y).mul(0.3);
      const p0 = q.xyz.add(up.mul(y.mul(DEVIL_M))).add(e1.mul(TSL.cos(turn as never) as N).mul(r)).add(e2.mul(sin(turn).mul(r).add(lean)));
      const view = normalize(cameraPosition.sub(p0));
      const right = normalize(cross(up, view)), over = cross(view, right);
      const size = y.mul(0.7).add(0.4);
      m2.positionNode = p0.add(right.mul(positionGeometry.x.mul(size))).add(over.mul(positionGeometry.y.sub(0.5).mul(size)));
      const c: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)));
      const a = varying(q.w.mul(smoothstep(0, 0.06, y)).mul(smoothstep(1, 0.5, y)).mul(0.4));
      m2.colorNode = vec4(this.uDustLight, smoothstep(0.5, 0.08, length(c)).mul(a));
    }
    this.dust = new THREE.Mesh(g2, m2);
    this.steam.name = 'steam';
    this.dust.name = 'dust devils';
    for (const x of [this.steam, this.dust]) { x.frustumCulled = false; x.renderOrder = 8; x.visible = false; this.group.add(x); }
  }

  /**
   * `steam` 0..1: wet jungle after its rain. `clear`: whether small dust devils may start (a clear warm day over Sunscar).
   */
  update(focus: THREE.Vector3, altitude: number, steam: number, clear: boolean, wind: THREE.Vector3, light: number, dt: number): void {
    this.now += dt;
    this.uNow.value = this.now;
    this.t1.copy(wind).addScaledVector(focus, -wind.dot(focus)).normalize();
    this.uWind.value.copy(this.t1);
    lit(this.uSteamLight.value, [0.62, 0.68, 0.68], light);
    lit(this.uDustLight.value, [0.7, 0.42, 0.23], light);
    this.steam.visible = steam > 0.02 && altitude < 150 && this.amount >= 0.5;
    this.uSteam.value = steam;
    if (this.steam.visible) this.placeSteam(focus, altitude);
    this.moveDevils(focus, altitude, clear && this.amount >= 0.5, dt);
  }

  private near(focus: THREE.Vector3, from: number, to: number): THREE.Vector3 {
    const p = this.tmp, a = Math.random() * Math.PI * 2, d = (from + (to - from) * Math.sqrt(Math.random())) / R;
    p.set(Math.cos(a), Math.sin(a), Math.sin(a * 2.7)).addScaledVector(focus, -(Math.cos(a) * focus.x + Math.sin(a) * focus.y + Math.sin(a * 2.7) * focus.z)).normalize();
    return p.multiplyScalar(d).add(focus).normalize();
  }

  private placeSteam(focus: THREE.Vector3, altitude: number): void {
    const a = this.spots.array as Float32Array;
    for (let k = 0, n = 0; k < WISPS && n < 2; k++) {
      if (this.now - this.born[k] < WISP_S) continue;
      n++;
      const p = this.near(focus, 0, Math.min(90, 18 + altitude * 0.8));
      if (this.env.jungle(p) < 0.6) continue;
      const g = this.env.ground(p.x, p.y, p.z);
      if (g < -0.3) continue;
      // From among the treetops, and some from the ground.
      p.multiplyScalar(R + g + (Math.random() < 0.7 ? 6 + Math.random() * 7 : 1));
      // (They do not all start at once.)
      this.born[k] = this.now + (this.born[k] < -100 ? Math.random() * WISP_S : 0);
      a.set([p.x, p.y, p.z, this.born[k]], k * 4);
      this.spots.needsUpdate = true;
    }
  }

  private moveDevils(focus: THREE.Vector3, altitude: number, on: boolean, dt: number): void {
    if (on && altitude < 110 && this.devils.length < DEVILS && (this.wait -= dt) <= 0) {
      this.wait = 3 + Math.random() * 7;
      const p = this.near(focus, 8, Math.min(60, 15 + altitude * 0.7));
      if (this.env.desert(p) > 0.8 && this.env.ground(p.x, p.y, p.z) > 0.6) this.devils.push({ at: p.clone(), age: 0, life: 10 + Math.random() * 10, size: 0.7 + Math.random() * 0.3 });
    }
    this.dust.visible = this.devils.length > 0;
    if (!this.dust.visible) return;
    const a = this.from.array as Float32Array;
    a.fill(0);
    for (let k = this.devils.length - 1; k >= 0; k--) {
      const d = this.devils[k];
      d.age += dt * (on ? 1 : 3);
      const p = d.at, wob = Math.sin(d.age * 0.9 + k * 2) * 0.8;
      this.tmp.crossVectors(p, this.uWind.value);
      p.addScaledVector(this.uWind.value, (DEVIL_MS * dt) / R).addScaledVector(this.tmp, (wob * dt) / R).normalize();
      const g = this.env.ground(p.x, p.y, p.z);
      // (It dies at the water and where the sand ends.)
      if (d.age < d.life - 1.5 && (g < 0.4 || this.env.desert(p) < 0.6)) d.life = d.age + 1.5;
      if (d.age >= d.life) { this.devils.splice(k, 1); continue; }
      const s = d.size * Math.min(1, d.age / 2, (d.life - d.age) / 1.5);
      for (let q = 0; q < PUFFS; q++) a.set([p.x * (R + g), p.y * (R + g), p.z * (R + g), s], (k * PUFFS + q) * 4);
    }
    this.from.needsUpdate = true;
  }
}

const SPARKS = 420, LEAVES = 1500, GALE_LEAVES = 6400, BANKS = 90;

/** Step 110: the Ashlands between fronts: small embers floating up off the dark ground and winking out. */
export class SparkView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly box = new AirBox();
  private readonly uCalm = uniform(0.6);
  private readonly uAlpha = uniform(0);
  private readonly blow = new THREE.Vector3();

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture) {
    const g = cards(SPARKS), m = airMaterial('floating embers');
    const s: N = attribute('seed', 'vec4');
    const { e, foot } = this.box.spot(s.xy);
    const up = normalize(foot);
    const h = cubeTexture(heights, up).level(0).r;
    // Each climbs from the ground, a few metres at most, wandering; then it is out, and starts again.
    const life = fract(s.z.add(seaTime.mul(s.w.mul(0.07).add(0.08))));
    const t = seaTime.mul(0.9).add(s.x.mul(40));
    const p0 = up.mul(max(h, 0).add(R).add(life.mul(s.w.mul(3.5).add(2))))
      .add(this.box.e1.mul(sin(t).mul(0.5))).add(this.box.e2.mul(sin(t.mul(0.73).add(s.y.mul(40))).mul(0.5)));
    const dist = length(p0.sub(cameraPosition));
    const size = max(s.w.mul(0.05).add(0.075), dist.mul(0.0032));
    const view = normalize(cameraPosition.sub(p0));
    const right = normalize(cross(up, view)), over = cross(view, right);
    m.positionNode = p0.add(right.mul(positionGeometry.x.mul(size))).add(over.mul(positionGeometry.y.sub(0.5).mul(size)));
    const edge = smoothstep(0.5, 0.36, max(abs(e.x), abs(e.y)));
    const flick = sin(seaTime.mul(s.w.mul(5).add(6)).add(s.x.mul(60))).mul(0.25).add(0.75);
    // (They come in patches, and fewer float while ash falls.)
    const patch = smoothstep(-0.1, 0.5, sin(foot.x.mul(0.09).add(foot.y.mul(0.05))).mul(sin(foot.z.mul(0.08).sub(foot.y.mul(0.06)))));
    const a = varying(shareAt(up, h).ash.mul(edge).mul(flick).mul(patch).mul(smoothstep(0, 0.08, life)).mul(smoothstep(1, 0.55, life))
      .mul(float(1).sub(fallAt(p0).mul(this.uCalm))).mul(smoothstep(1.5, 4, dist)).mul(this.uAlpha));
    const q: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)));
    const near = smoothstep(0.5, 0.05, length(q));
    m.colorNode = vec4(mix(vec3(1.5, 0.3, 0.04), vec3(2.4, 0.85, 0.16), near.mul(near)), near.mul(a));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'floating embers';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** `ash`: how much of the land about is Ashlands (0..1; 0 with the weather Off). */
  update(focus: THREE.Vector3, altitude: number, ash: number, wind: THREE.Vector3, light: number, dt: number, soot = 0): void {
    const near = 1 - Math.min(1, Math.max(0, (altitude - 60) / 50));
    // (An ash storm tears them along, and there are as many as between fronts.)
    this.uCalm.value = 0.6 * (1 - soot);
    this.mesh.visible = ash > 0.02 && near > 0 && this.amount >= 0.3;
    if (!this.mesh.visible) return this.box.stop();
    this.blow.copy(wind).addScaledVector(focus, -wind.dot(focus)).multiplyScalar(dt * (0.6 + 5 * soot));
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(110, Math.max(34, altitude * 1.6)), 1, this.blow);
    this.uAlpha.value = near * (1 - 0.35 * light) * (1 + 0.8 * soot);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(SPARKS * this.amount);
  }
}

/** Leaves blow this fast (m/s). */
const LEAF_MS = 5.5;

/** Step 110: Emberleaf's front: red and gold leaves blowing past, tumbling, some skipping along the ground. */
export class LeafView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly box = new AirBox();
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  /** Step 291: how much of a leaf gale blows here (0..1). */
  private readonly uGale = uniform(0);
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private readonly blow = new THREE.Vector3();

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture) {
    const g = cards(GALE_LEAVES);
    // (Cut out, not see-through: they hide what is behind them, so there is nothing to sort.)
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.4 });
    m.fog = false;
    m.name = 'blowing leaves';
    const s: N = attribute('seed', 'vec4');
    const extra = seaTime.mul(s.w.sub(0.5).mul(LEAF_MS * 0.8)).div(this.box.size);
    const { e, foot } = this.box.spot(s.xy.add(vec2(dot(this.uWind, this.box.e1), dot(this.uWind, this.box.e2)).mul(extra)));
    const up = normalize(foot);
    const h = cubeTexture(heights, up).level(0).r;
    const w = normalize(this.uWind.sub(up.mul(dot(up, this.uWind)))), side = cross(up, w);
    // Two in five skip along the ground; the others ride the wind up to treetop height, rising and dipping.
    const low = smoothstep(0.4, 0.401, s.z).oneMinus();
    const t = seaTime.add(s.x.mul(50));
    const hop = abs(sin(t.mul(s.w.add(1.6)))).mul(0.5).add(0.06);
    const ride = s.z.sub(0.4).mul(13).add(1).add(sin(t.mul(0.9)).mul(0.9)).max(0.3);
    // (In a gale they stream along together in winding rivers.)
    const along = dot(foot, w), river = sin(along.mul(0.16).sub(seaTime.mul(1.9)).add(sin(dot(foot, side).mul(0.12)).mul(2)));
    const p0 = up.mul(max(h, 0).add(R).add(mix(ride, hop, low))).add(side.mul(sin(t.mul(1.3)).mul(0.8))).add(side.mul(river.mul(4.6)).add(up.mul(river.add(1).mul(1.3).mul(low.oneMinus()))).mul(this.uGale));
    const dist = length(p0.sub(cameraPosition));
    const spin = t.mul(s.w.mul(3).add(3)), roll = t.mul(s.y.mul(2).add(2.2));
    const x = w.mul(cos(spin)).add(side.mul(sin(spin)));
    const y0 = side.mul(cos(spin)).sub(w.mul(sin(spin)));
    const y = y0.mul(cos(roll)).add(up.mul(sin(roll)));
    const edge = smoothstep(0.5, 0.4, max(abs(e.x), abs(e.y)));
    // How many are up at a place: by how hard the front blows there (each leaf has its own limit, so they come one by one).
    const blows = shareAt(up, h).ember.mul(fallAt(p0));
    const there = smoothstep(s.w.mul(0.75), s.w.mul(0.75).add(0.2), blows);
    const size = max(s.y.mul(0.14).add(0.24), dist.mul(0.0062)).mul(this.uGale.mul(0.4).add(1)).mul(edge).mul(there).mul(smoothstep(2, 5, dist));
    m.positionNode = p0.add(x.mul(positionGeometry.x.mul(size))).add(y.mul(positionGeometry.y.sub(0.5).mul(size)));
    const cell: N = varying(floor(s.w.mul(7919).fract().mul(15.99)));
    const c = floor(cell.add(0.5));
    const uv0: N = varying(positionGeometry.xy.add(vec2(0.5, 0)));
    const px: N = texture(leafSheet(), vec2(mod(c, 4).add(uv0.x), float(3).sub(floor(c.div(4))).add(uv0.y)).div(4));
    // (Its lit side flickers as it turns.)
    const glint = varying(sin(roll).mul(0.22).add(0.85));
    m.colorNode = vec4(px.rgb.mul(this.uLight).mul(glint), px.a);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'blowing leaves';
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(CUTOUT_LAYER);
    this.mesh.visible = false;
  }

  /** `leaves`: how hard an Emberleaf front blows about there (0..1). */
  update(focus: THREE.Vector3, altitude: number, leaves: number, wind: THREE.Vector3, light: number, dt: number, gale = 0): void {
    this.mesh.visible = leaves > 0.01 && altitude < 130 && this.amount > 0;
    if (!this.mesh.visible) return this.box.stop();
    this.uWind.value.copy(wind);
    this.blow.copy(wind).addScaledVector(focus, -wind.dot(focus)).normalize().multiplyScalar(dt * LEAF_MS * (1 + 0.9 * gale));
    this.uGale.value = gale;
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(140, Math.max(34, altitude * 1.6)), 1, this.blow);
    lit(this.uLight.value, [0.5 + 0.32 * gale, 0.46 + 0.2 * gale, 0.4], light);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round((LEAVES + (GALE_LEAVES - LEAVES) * gale) * this.amount);
  }
}

/** Step 110: ground this high (m) starts to wear the cloud, and wears it whole. */
export const CLOUD_CAP_M = [14, 26] as const;
const BANK_S = 16;

/**
 * Step 110: Stonecrown's front: cloud sitting on the peaks. Wide soft banks of it lie round the high ground and creep
 * over it with the wind. Each thins out where it meets the ground, so none is cut off by the rock, and all of them are
 * thin enough to see people through.
 */
export class PeakCloudView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly born = new Float32Array(BANKS).fill(-1e3);
  private readonly uNow = uniform(0);
  private readonly uAlpha = uniform(0);
  private readonly uLight = uniform(new THREE.Color());
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  private readonly tmp = new THREE.Vector3();
  private readonly uFocus = uniform(new THREE.Vector3());
  private readonly tmp2 = new THREE.Vector3();
  private now = 0;

  constructor(private readonly env: { ground(x: number, y: number, z: number): number; stone(d: THREE.Vector3): number }, heights: THREE.CubeTexture) {
    const g = cards(BANKS), m = airMaterial('peak cloud');
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(BANKS * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('spot', this.spots);
    const s: N = attribute('seed', 'vec4'), q: N = attribute('spot', 'vec4');
    const age = this.uNow.sub(q.w).div(BANK_S).clamp(0, 1);
    const up = normalize(q.xyz);
    const p0 = q.xyz.add(this.uWind.mul(age.sub(0.5).mul(14)));
    const view = normalize(cameraPosition.sub(p0));
    const right = normalize(cross(up, view)), over = cross(view, right);
    const size = s.x.mul(9).add(15);
    m.positionNode = p0.add(right.mul(positionGeometry.x.mul(size))).add(over.mul(positionGeometry.y.sub(0.5).mul(size).mul(0.62)));
    const c: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)));
    const a = varying(smoothstep(0, 0.3, age).mul(smoothstep(1, 0.7, age)).mul(fallAt(p0)).mul(this.uAlpha).mul(smoothstep(8, 22, length(cameraPosition.sub(p0))))
      // (The ground looked at stays clear.)
      .mul(smoothstep(8, 34, length(p0.sub(this.uFocus))).mul(0.75).add(0.25)));
    const sd: N = varying(s.y.mul(30));
    const torn = sin(c.x.mul(8).add(sd)).mul(sin(c.y.mul(9).sub(sd.mul(1.7)))).mul(0.1).add(sin(c.x.mul(19).sub(sd)).mul(sin(c.y.mul(17).add(sd))).mul(0.04));
    const clear = length(positionWorld).sub(R).sub(cubeTexture(heights, normalize(positionWorld)).level(0).r);
    m.colorNode = vec4(this.uLight, smoothstep(0.48, 0.02, length(c).add(torn)).mul(smoothstep(0, 5, clear)).mul(a));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'peak cloud';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** `cloud`: how much of a Stonecrown front is about (0..1). */
  update(focus: THREE.Vector3, altitude: number, cloud: number, wind: THREE.Vector3, light: number, dt: number): void {
    this.now += dt;
    this.uNow.value = this.now;
    // (Higher up the clouds themselves show.)
    const near = 1 - Math.min(1, Math.max(0, (altitude - 130) / 60));
    this.mesh.visible = cloud > 0.02 && near > 0 && this.amount >= 0.3;
    if (!this.mesh.visible) return;
    this.uWind.value.copy(wind).addScaledVector(focus, -wind.dot(focus)).normalize();
    this.uAlpha.value = 0.3 * near;
    this.uFocus.value.copy(focus).multiplyScalar(R + Math.max(0, this.env.ground(focus.x, focus.y, focus.z)));
    lit(this.uLight.value, [0.4, 0.43, 0.47], light);
    const n = Math.round(BANKS * this.amount), a = this.spots.array as Float32Array, p = this.tmp;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    const reach = Math.min(130, 35 + altitude) / R;
    for (let k = 0, tries = 0; k < n && tries < 16; k++) {
      if (this.now - this.born[k] < BANK_S) continue;
      tries++;
      // The higher of two spots: it gathers on the ridges and peaks.
      let h = -1;
      for (let i = 0; i < 2; i++) {
        const q = this.tmp2.set(focus.x + (Math.random() * 2 - 1) * reach, focus.y + (Math.random() * 2 - 1) * reach, focus.z + (Math.random() * 2 - 1) * reach).normalize();
        const g = this.env.ground(q.x, q.y, q.z);
        if (g > h) { h = g; p.copy(q); }
      }
      const cap = Math.min(1, Math.max(0, (h - CLOUD_CAP_M[0]) / (CLOUD_CAP_M[1] - CLOUD_CAP_M[0])));
      if (Math.random() > cap || this.env.stone(p) < 0.5) continue;
      p.multiplyScalar(R + h + 1 + Math.random() * 5);
      this.born[k] = this.now - (this.born[k] < -100 ? Math.random() * BANK_S * 0.6 : 0);
      a.set([p.x, p.y, p.z, this.born[k]], k * 4);
      this.spots.needsUpdate = true;
    }
  }
}
