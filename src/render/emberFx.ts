/**
 * Ember Rain's look (step 27b, the coordinator's design approved by Elliott). The cast: a ring of ember sparks
 * whirls round her raised staff, then she slams it down; a hot red glow spreads in the sky over the target, the air
 * ripples with heat and the ground below flickers orange. The storm (6 s over a 12 m circle): burning embers and
 * fist-sized blobs of fire fall from the glowing sky, slowly at first, then thick and fast, each with a short streak
 * of flame; they hiss as they land; bigger clumps (the rules' stones) fall every half second trailing smoke and burst
 * in a splash of flame, spraying embers; small fires spring up and burn on a few seconds after; a column of black
 * smoke lit orange from below rises over it; warm flickering light on everything near. The end: the last embers
 * drift down, the sky glow fades, the smoke thins, and a blackened patch with glowing embers fades over 30 s.
 * People on fire (the rules' burnT) carry flames and smoke.
 *
 * Every number and colour is in EMBER_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { EMBER_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** An Ember Rain being cast (key per cast; the target; 0..1). */
export interface EmberCast { key: number; at: THREE.Vector3; k: number }
/** A storm the rules have going (id; centre; radius m; seconds since it began, seconds it lasts). */
export interface EmberStorm { id: number; at: THREE.Vector3; r: number; t: number; last: number }
/** A big clump falling (id; where it lands; 0..1 of its fall). */
export interface EmberClump { id: number; at: THREE.Vector3; k: number }

interface Ember { p0: THREE.Vector3; v: THREE.Vector3; t: number; life: number; w: number; big: boolean; fire: boolean }
interface Sky { key: number; at: THREE.Vector3; up: THREE.Vector3; r: number; glow: number; t: number; storm: boolean; end: number; carry: number; smoke: number; fires: number }
interface Clump { at: THREE.Vector3; from: THREE.Vector3; k: number; seen: boolean }
interface Patch { dark: THREE.Mesh; specks: THREE.Mesh; t: number; busy: boolean }

const MAX_SEG = 2000;
const PATCHES = 3;
const G = 9.8;

function patchMaterial(kind: 'dark' | 'specks'): THREE.MeshBasicNodeMaterial {
  const amp = tsl.uniform(1), seed = tsl.uniform(0), col = tsl.uniform(new THREE.Color(1, 0.4, 0.1));
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: kind === 'specks' ? THREE.AdditiveBlending : THREE.NormalBlending });
  const p = tsl.uv().sub(0.5);
  const d = tsl.length(p).mul(2);
  const a = tsl.atan(p.y, p.x);
  const rag = tsl.sin(a.mul(7).add(seed)).mul(0.06).add(tsl.sin(a.mul(13).add(seed.mul(2))).mul(0.04)).add(0.82);
  const inside = tsl.smoothstep(rag, rag.mul(0.55), d);
  if (kind === 'dark') {
    mat.colorNode = tsl.vec3(0.03, 0.025, 0.02);
    mat.opacityNode = inside.mul(0.88).mul(amp);
  } else {
    // Glowing embers: a speckle of small hot dots, twinkling, thicker toward the middle.
    const q = tsl.uv().mul(46).add(seed);
    const cell = tsl.fract(q).sub(0.5);
    const id = tsl.floor(q);
    const h = tsl.fract(tsl.sin(id.x.mul(127.1).add(id.y.mul(311.7))).mul(43758.5));
    const dot = tsl.smoothstep(tsl.float(0.22), tsl.float(0.05), tsl.length(cell)).mul(tsl.step(tsl.float(0.72), h));
    const tw = tsl.sin(tsl.time.mul(h.mul(3).add(1)).add(h.mul(30))).mul(0.35).add(0.65);
    mat.colorNode = col.mul(dot.mul(tw).mul(inside).mul(tsl.float(1.4).sub(d))).mul(amp);
  }
  mat.name = 'ember-patch-' + kind;
  PATCH_UNI.set(mat, { amp: amp as unknown as { value: number }, seed: seed as unknown as { value: number }, col: col as unknown as { value: THREE.Color } });
  return mat;
}
const PATCH_UNI = new WeakMap<THREE.Material, { amp: { value: number }; seed: { value: number }; col: { value: THREE.Color } }>();

const SMOKE0 = new THREE.Color(0.05, 0.045, 0.04);
const SMOKE1 = new THREE.Color(0.16, 0.15, 0.14);
const HISS0 = new THREE.Color(0.35, 0.34, 0.33);
const HISS1 = new THREE.Color(0.5, 0.5, 0.5);

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class EmberFx {
  readonly group = new THREE.Group();
  private readonly ribbon: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private seg = 0;
  private readonly embers: Ember[] = [];
  private readonly skies = new Map<number, Sky>();
  private readonly clumps = new Map<number, Clump>();
  private readonly patches: Patch[] = [];
  private readonly camPos = new THREE.Vector3();
  private realDt = 0;
  /** Heat haze for main.ts's shimmer: where (world), how high (m) and how strong (0..1); strength 0 = none. */
  readonly haze = { at: new THREE.Vector3(), height: 6, strength: 0 };
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _t = new THREE.Vector3();
  private readonly _v = new THREE.Vector3();
  private readonly _s0 = new THREE.Vector3();
  private readonly _s1 = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'ember-rain';
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 6 * 3);
    this.col = new Float32Array(MAX_SEG * 6 * 3);
    const uvs = new Float32Array(MAX_SEG * 6 * 2);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1)));
    mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.3));
    mat.name = 'ember-streaks';
    this.ribbon = new THREE.Mesh(g, mat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 5;
    this.group.add(this.ribbon);
    for (let i = 0; i < PATCHES; i++) {
      const plane = new THREE.PlaneGeometry(1, 1);
      const dark = new THREE.Mesh(plane, patchMaterial('dark'));
      const specks = new THREE.Mesh(plane, patchMaterial('specks'));
      dark.visible = specks.visible = false;
      dark.frustumCulled = specks.frustumCulled = false;
      dark.renderOrder = 3;
      specks.renderOrder = 4;
      this.group.add(dark, specks);
      this.patches.push({ dark, specks, t: 0, busy: false });
    }
  }

  private n(k: string): number {
    return lookNum(EMBER_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** A random spot in the circle (uniform over its area), on the ground. */
  private inCircle(s: Sky, r: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e1 = this._a.set(0, 1, 0).cross(s.up).normalize(), e2 = this._b.copy(s.up).cross(e1);
    const a = Math.random() * Math.PI * 2, d = r * Math.sqrt(Math.random());
    out.copy(s.at).addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d);
    return this.onGround(out, 0, out);
  }

  /** dt: effect time (slowed with the game); realDt: wall time (smoke and fire particles live in it). */
  update(dt: number, camera: THREE.Camera, casts: EmberCast[], storms: EmberStorm[], clumps: EmberClump[], burning: THREE.Vector3[], fireSrc: FireSource[], realDt = dt): void {
    this.camPos.copy(camera.position);
    this.realDt = Math.min(realDt, 0.1);
    this.seg = 0;
    const L = EMBER_LOOK;
    const hot = lookColour(L.hotColour), flame = lookColour(L.flameColour), deep = lookColour(L.deepColour), sky = lookColour(L.skyColour);
    // The sky over each cast, then over each storm (the same sky carries on from the cast to the storm).
    const live = new Set<number>();
    for (const c of casts) {
      live.add(c.key);
      let s = this.skies.get(c.key);
      if (!s) {
        const at = this.onGround(c.at, 0);
        s = { key: c.key, at, up: at.clone().normalize(), r: this.n('radius'), glow: 0, t: 0, storm: false, end: -1, carry: 0, smoke: 0, fires: 0 };
        this.skies.set(c.key, s);
      }
      s.glow = Math.max(s.glow, 0.25 + 0.5 * c.k);
    }
    for (const st of storms) {
      let s = this.skies.get(-st.id);
      if (!s) {
        // Take over the cast's sky over this spot, if there is one.
        let from: Sky | undefined;
        for (const x of this.skies.values()) if (!x.storm && x.key >= 0 && x.at.distanceTo(st.at) < 4) from = x;
        if (from) this.skies.delete(from.key);
        const at = this.onGround(st.at, 0);
        s = from ?? { key: 0, at, up: at.clone().normalize(), r: st.r, glow: 0, t: 0, storm: true, end: -1, carry: 0, smoke: 0, fires: 0 };
        s.key = -st.id;
        s.storm = true;
        s.r = st.r;
        this.skies.set(s.key, s);
        this.startPatch(s);
      }
      live.add(s.key);
      s.t = st.t;
      // Slowly at first, then thick and fast; the last few drift down.
      const ramp = Math.min(1, st.t / (st.last * 0.45)), tail = Math.max(0, Math.min(1, (st.last - st.t) / 0.8));
      s.glow = 0.75 + 0.25 * ramp;
      this.rain(s, dt, (0.12 + 0.88 * ramp * ramp) * (0.15 + 0.85 * tail), hot, flame);
    }
    let haze = 0;
    for (const [key, s] of this.skies) {
      if (!live.has(key)) {
        if (s.end < 0) s.end = 0;
        s.end += dt;
        s.glow = Math.max(0, s.glow - dt / (s.storm ? 1.5 : 0.3));
      }
      const smokeOn = s.storm && (s.end < 0 || s.end < 3);
      if (s.glow <= 0 && !smokeOn && s.end > 3) { this.skies.delete(key); continue; }
      this.skyFx(s, dt, sky, flame, fireSrc, smokeOn);
      const d = this.camPos.distanceTo(s.at);
      const h = s.glow * Math.max(0, Math.min(1, (90 - d) / 50));
      if (h > haze) {
        haze = h;
        this.haze.at.copy(s.at).addScaledVector(s.up, 3);
        this.haze.height = s.r * 1.2;
      }
    }
    this.haze.strength = haze * this.n('haze');
    // Big clumps from the rules: fall from high and to the side, trailing smoke; burst where they land.
    const seen = new Set<number>();
    for (const c of clumps) {
      seen.add(c.id);
      let k = this.clumps.get(c.id);
      if (!k) {
        const to = this.onGround(c.at, 0);
        const up = to.clone().normalize();
        const side = this._a.set(0, 1, 0).cross(up).normalize();
        k = { at: to, from: to.clone().addScaledVector(up, this.n('skyHeight')).addScaledVector(side, 3), k: 0, seen: true };
        this.clumps.set(c.id, k);
      }
      k.k = Math.max(k.k, c.k);
      this.clumpFx(k, flame, hot, deep);
    }
    for (const [id, k] of this.clumps) {
      if (seen.has(id)) continue;
      this.burst(k.at, hot, flame, fireSrc);
      this.clumps.delete(id);
    }
    this.emberStep(dt, hot, flame, deep);
    // People on fire.
    for (const p of burning) {
      if (Math.random() < this.realDt * 14) this.fire.licks(p, 1, 0.25, 0.32);
      if (Math.random() < this.realDt * 5) this.fire.puffs(p, 1, 0.2, 0.3, 1.6, SMOKE0, SMOKE1, 0.6, 0.8);
    }
    this.patchFx(dt);
    const g = this.ribbon.geometry;
    g.setDrawRange(0, this.seg * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.ribbon.visible = this.seg > 0;
  }

  /** The glowing sky, its warning light on the ground, and (in a storm) the smoke column lit from below. */
  private skyFx(s: Sky, dt: number, sky: THREE.Color, flame: THREE.Color, fireSrc: FireSource[], smokeOn: boolean): void {
    const H = this.n('skyHeight');
    const top = s.at.clone().addScaledVector(s.up, H);
    if (s.glow > 0) {
      // A red glow spreading under the sky: big soft additive blooms, many and wide.
      // Many overlapping soft blooms (dim each), so they read as one glowing sheet rather than balls.
      const n = Math.ceil(this.realDt * 80 * s.glow);
      for (let i = 0; i < n; i++) {
        const p = this.inCircle(s, s.r * (0.7 + 0.5 * s.glow)).addScaledVector(s.up, H + rnd(1));
        this.spawn(p, new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3)), 0.9, 4 + Math.random() * 1.5, 1, sky.clone().multiplyScalar(this.n('skyGlow') * s.glow * (0.6 + 0.4 * Math.random())), 0.5, 0);
      }
      // Dark churning cloud under it, so the glow reads against the day.
      if (Math.random() < this.realDt * 18 * s.glow) {
        const p = this.inCircle(s, s.r * 0.9).addScaledVector(s.up, H + 1 + rnd(1));
        this.fire.cloud(p, new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)), 2.5, 1.2, 1.4, SMOKE0, SMOKE1, 0, 0.6);
      }
      // The ground flickers orange: a warning, then the storm's light.
      const li = this.n('light') * s.glow * (0.8 + 0.2 * Math.sin(performance.now() / 70 + s.key)) * (s.storm ? 1 : 0.5);
      const lp = s.at.clone().addScaledVector(s.up, 4);
      fireSrc.push({ x: lp.x, y: lp.y, z: lp.z, r: flame.r * li, g: flame.g * li, b: flame.b * li, range: s.r * 2.5 + 10, flicker: 0.35, seed: 8100 + (s.key & 63) });
      fireSrc.push({ x: top.x, y: top.y, z: top.z, r: sky.r * li * 0.5, g: sky.g * li * 0.5, b: sky.b * li * 0.5, range: s.r * 2 + 10, flicker: 0.2, seed: 8200 + (s.key & 63) });
    }
    if (smokeOn) {
      // Black smoke rising in a column over it, lit orange low down; thinning out after the storm.
      const thin = s.end < 0 ? Math.min(1, s.t / 1.5) : Math.max(0, 1 - s.end / 3);
      s.smoke += this.realDt * this.n('smokeRate') * thin;
      for (; s.smoke >= 1; s.smoke--) {
        const p = this.inCircle(s, s.r * 0.6).addScaledVector(s.up, 1);
        this.fire.cloud(p, s.up.clone().multiplyScalar(3 + Math.random() * 2.5).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 1.6, 1.4, 4 + Math.random() * 2, SMOKE0, SMOKE1, 0.6, 0.15);
        if (Math.random() < 0.6) this.fire.glow(p, s.up.clone().multiplyScalar(2.5 + Math.random() * 2), 1.4, 1.2, flame.clone().multiplyScalar(0.5), flame.clone().multiplyScalar(0.05), 0.3, 0.3);
      }
    }
    void dt;
  }

  /** Embers and blobs falling over the circle at a rate (0..1 of the full storm). */
  private rain(s: Sky, dt: number, rate: number, hot: THREE.Color, flame: THREE.Color): void {
    s.carry += dt * this.n('emberRate') * rate;
    const H = this.n('skyHeight');
    const e1 = new THREE.Vector3(0, 1, 0).cross(s.up).normalize();
    for (; s.carry >= 1; s.carry--) {
      const land = this.inCircle(s, s.r);
      const blob = Math.random() < this.n('blobShare');
      const h = H * (0.8 + Math.random() * 0.3);
      const speed = this.n('fallSpeed') * (0.8 + Math.random() * 0.4);
      const t = h / speed;
      // A slight slant, the same way for the whole storm (as if on a wind).
      const slant = e1.clone().multiplyScalar(1.2 + rnd(0.4));
      const p0 = land.clone().addScaledVector(s.up, h).sub(slant.clone().multiplyScalar(t));
      const v = slant.addScaledVector(s.up, -speed + 0.5 * G * t * 0.25);
      this.embers.push({ p0, v, t: 0, life: t, w: blob ? this.n('blobWidth') : this.n('emberWidth'), big: blob, fire: blob && s.fires < this.n('groundFires') });
      if (blob && s.fires < this.n('groundFires')) s.fires++;
    }
    void hot; void flame;
  }

  private emberStep(dt: number, hot: THREE.Color, flame: THREE.Color, deep: THREE.Color): void {
    const streak = this.n('streak');
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.t += dt;
      const up = this._t.copy(e.p0).normalize();
      const at = (t: number, out: THREE.Vector3): THREE.Vector3 => out.copy(e.p0).addScaledVector(e.v, t).addScaledVector(up, -0.125 * G * t * t);
      if (e.t >= e.life) {
        const p = at(e.life, new THREE.Vector3());
        this.land(p, e, hot, flame);
        this.embers.splice(i, 1);
        continue;
      }
      // A short streak of flame behind the head (a white-hot head, orange, fading to deep red).
      const a = at(e.t, new THREE.Vector3()), b = at(Math.max(0, e.t - streak), new THREE.Vector3()), m = at(Math.max(0, e.t - streak * 0.35), new THREE.Vector3());
      const g = this.n('streakGlow') * (e.big ? 1.4 : 1);
      this.put([a, m, b], [e.w, e.w * 0.7, e.w * 0.2], hot, deep, g, flame);
      if (e.big && Math.random() < this.realDt * 6) this.fire.cloud(a, new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3)), 0.25, 0.6, 0.7, SMOKE0, SMOKE1, 0.3, 1);
    }
  }

  /** An ember lands: it hisses (a pale puff, a few sparks); some blobs leave a small fire. */
  private land(p: THREE.Vector3, e: Ember, hot: THREE.Color, flame: THREE.Color): void {
    const up = p.clone().normalize();
    if (Math.random() < (e.big ? 0.8 : 0.25)) this.fire.puffs(p, 1, 0.1, e.big ? 0.35 : 0.2, 0.8, HISS0, HISS1, 0.8, 0.8);
    const n = e.big ? 6 : 2;
    for (let i = 0; i < n; i++) this.spawn(p.clone().addScaledVector(up, 0.05), new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5)).addScaledVector(up, 1 + Math.random() * 2), 0.3 + Math.random() * 0.4, 0.03, -0.02, (Math.random() < 0.5 ? hot : flame).clone().multiplyScalar(2.2), 1, -7);
    if (e.fire) this.fire.blaze(p, this.n('fireLife') * (0.6 + Math.random() * 0.6), 0.45 + Math.random() * 0.3);
  }

  /** A big clump in the air: a burning ball with a smoky trail and a long streak. */
  private clumpFx(k: Clump, flame: THREE.Color, hot: THREE.Color, deep: THREE.Color): void {
    const p = this.clumpAt(k, k.k, new THREE.Vector3()), q = this.clumpAt(k, Math.max(0, k.k - 0.12), new THREE.Vector3());
    const W = this.n('clumpWidth');
    this.put([p, p.clone().lerp(q, 0.4), q], [W, W * 0.75, W * 0.25], hot, deep, this.n('streakGlow') * 1.8, flame);
    this.spawn(p, new THREE.Vector3(), Math.max(0.04, this.realDt * 1.5), W * 1.6, 0, flame.clone().multiplyScalar(3), 0);
    if (Math.random() < this.realDt * 30) this.fire.cloud(p, new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4)), 0.5, 1, 1.2, SMOKE0, SMOKE1, 0.4, 1);
    if (Math.random() < this.realDt * 40) this.fire.licks(p, 1, 0.2, 0.5);
  }
  private clumpAt(k: Clump, t: number, out: THREE.Vector3): THREE.Vector3 {
    // Accelerating fall (eased in) from its start to where it lands.
    return out.copy(k.from).lerp(k.at, t * t * 0.4 + t * 0.6);
  }

  /** A clump bursts: a splash of flame, embers sprayed out, smoke, a flash of light. */
  private burst(at: THREE.Vector3, hot: THREE.Color, flame: THREE.Color, fireSrc: FireSource[]): void {
    const up = at.clone().normalize();
    const lift = at.clone().addScaledVector(up, 0.4);
    this.spawn(lift, new THREE.Vector3(), 0.2, 1, 4, hot.clone().multiplyScalar(4), 0);
    this.fire.licks(at, 10, 0.8, 0.7);
    this.fire.blaze(at, this.n('fireLife'), 0.8);
    const sp = this.n('splashSpeed');
    for (let i = 0; i < this.n('splash'); i++) {
      const v = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(sp * (0.4 + Math.random() * 0.8)).addScaledVector(up, sp * (0.3 + Math.random() * 0.6));
      this.spawn(lift, v, 0.6 + Math.random() * 0.8, 0.05 + Math.random() * 0.05, -0.04, (Math.random() < 0.4 ? hot : flame).clone().multiplyScalar(2.5), 1.2, -8);
    }
    this.fire.puffs(at, 4, 0.5, 0.8, 2.2, SMOKE0, SMOKE1, 0.6, 1.2);
    const li = this.n('burstLight');
    fireSrc.push({ x: lift.x, y: lift.y, z: lift.z, r: flame.r * li, g: flame.g * li, b: flame.b * li, range: 14, flicker: 0.3, seed: 8300 });
  }

  private startPatch(s: Sky): void {
    const slot = this.patches.find((x) => !x.busy) ?? this.patches.reduce((a, b) => (a.t > b.t ? a : b));
    slot.busy = true;
    slot.t = -this.n('stormFor');
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.up);
    for (const [m, h] of [[slot.dark, 0.12], [slot.specks, 0.14]] as const) {
      m.position.copy(s.at).addScaledVector(s.up, h);
      m.quaternion.copy(q);
      m.scale.setScalar(s.r * 2.3);
      m.visible = true;
      PATCH_UNI.get(m.material as THREE.Material)!.seed.value = Math.random() * 6.28;
    }
  }

  private patchFx(dt: number): void {
    const T = this.n('patchTime');
    const flame = lookColour(EMBER_LOOK.flameColour);
    for (const p of this.patches) {
      if (!p.busy) continue;
      p.t += dt;
      // Darkens as the storm burns it (t < 0), then the embers in it fade.
      const burn = Math.min(1, 1 + p.t / this.n('stormFor'));
      const k = Math.max(0, p.t) / T;
      const du = PATCH_UNI.get(p.dark.material as THREE.Material)!, su = PATCH_UNI.get(p.specks.material as THREE.Material)!;
      du.amp.value = burn * (1 - k * k);
      su.amp.value = this.n('patchEmbers') * burn * Math.pow(Math.max(0, 1 - k), 2);
      su.col.value.copy(flame);
      if (k >= 1) {
        p.busy = false;
        p.dark.visible = p.specks.visible = false;
      }
    }
  }

  /** A camera-facing ribbon along pts (widths w), colour c0 at the head, through cm, to c1 at the tail. */
  private put(pts: THREE.Vector3[], w: number[], c0: THREE.Color, c1: THREE.Color, gain: number, cm: THREE.Color): void {
    const P = this.pos, C = this.col, cam = this.camPos;
    const t = this._t, view = this._v, s0 = this._s0, s1 = this._s1;
    const side = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      t.copy(q).sub(o);
      view.copy(cam).sub(p);
      return out.crossVectors(t, view).normalize().multiplyScalar(w[i] * 0.5);
    };
    const colAt = (f: number): [number, number, number] => {
      const a = f < 0.5 ? c0 : cm, b = f < 0.5 ? cm : c1, k = f < 0.5 ? f * 2 : f * 2 - 1, fade = 1 - f * 0.7;
      return [(a.r + (b.r - a.r) * k) * gain * fade, (a.g + (b.g - a.g) * k) * gain * fade, (a.b + (b.b - a.b) * k) * gain * fade];
    };
    const n = pts.length;
    side(0, s0);
    for (let j = 0; j + 1 < n && this.seg < MAX_SEG; j++) {
      side(j + 1, s1);
      const a = pts[j], b = pts[j + 1];
      const o = this.seg * 18;
      P.set([a.x - s0.x, a.y - s0.y, a.z - s0.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x - s1.x, b.y - s1.y, b.z - s1.z,
        b.x - s1.x, b.y - s1.y, b.z - s1.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x + s1.x, b.y + s1.y, b.z + s1.z], o);
      const [ra, ga, ba] = colAt(j / (n - 1)), [rb, gb, bb] = colAt((j + 1) / (n - 1));
      C.set([ra, ga, ba, ra, ga, ba, rb, gb, bb, rb, gb, bb, ra, ga, ba, rb, gb, bb], o);
      this.seg++;
      s0.copy(s1);
    }
  }

  /** For tools: skies, embers in the air, clumps, patches. */
  get counts(): { skies: number; embers: number; clumps: number; patches: number } {
    return { skies: this.skies.size, embers: this.embers.length, clumps: this.clumps.size, patches: this.patches.filter((p) => p.busy).length };
  }
}
