/**
 * Rising Path's look: she wakes the old stone under the world and hauls it up, slab by slab. Earthy gold, heavy, loud.
 * As she sweeps her staff low, gold light and grit trail behind it; as she heaves it up the earth splits at her feet and a
 * crack of light races to the target, tearing the turf, or shining up through a sea that domes over it (pathGround.ts).
 * Then great slabs burst up one row after another, tilt, and drop into place (pathSlabs.ts): soil and torn turf fly off
 * on land; at sea the water pours off both edges, boils round the rock and runs out in waves. The last slabs slam down
 * at the far end, and signs carved along both edges light up from there back to her, then fade as the stone breaks up.
 *
 * Every number and colour is in RISE_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { daylight } from './boltFx';
import { Debris, Dust } from './debris';
import type { FireSource } from './fireLight';
import { smooth } from './levelFx';
import { DRY, EACH, halfAt, type PathNow, pointOn, RUN, setPaths, sideOf } from './pathGround';
import { Falls, landsAt, layout, risen, type Slab, slabPose, Slabs } from './pathSlabs';
import { RISE_LOOK, lookColour, lookNum } from './spellLooks';
import { shakeGate } from './shakeGate';
import { SpiritFire } from './spiritFire';
import { LAND } from '../sim/spells';
import { R } from './terrainMath';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A path the rules have made: its ends (which way from the planet's middle), the ground's height there (m), s since it began to rise. */
export interface RiseNow { id: number; a: THREE.Vector3; b: THREE.Vector3; ha: number; hb: number; t: number }
/** Her cast: her staff's stone and its foot, where it goes, seconds into it, and when she heaves it up (s). */
export interface RiseCast { id: number; stone: THREE.Vector3; foot: THREE.Vector3; to: THREE.Vector3; t: number; cue: number }

interface Path { id: number; now: PathNow; L: number; slabs: Slab[]; bare: number[]; state: Uint8Array; edge: number[][]; slammed: boolean; mote: number; spray: number; way: THREE.Vector3 }
interface Crack { pts: THREE.Vector3[]; run: number[]; seed: number; t: number; time: number; delay: number; wide: number }
interface Staff { t: number; gone: number; seen: boolean; split: boolean; grit: number; past: { stone: THREE.Vector3; foot: THREE.Vector3; t: number }[] }

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
/** Metres between the columns of the falling water. */
const STEP = 0.55;

export class RiseFx {
  readonly group = new THREE.Group();
  /** For the tools: what is at work. */
  readonly counts = { paths: 0, cracks: 0 };
  /** How hard the ground shakes this frame (the owner clears it). */
  shake = 0;
  private readonly flame: SpiritFire;
  private readonly debris: Debris;
  private readonly foam: Dust;
  private readonly slabs = new Slabs();
  private readonly falls: Falls;
  private readonly paths = new Map<number, Path>();
  private readonly done = new Set<number>();
  private readonly staffs = new Map<number, Staff>();
  private cracks: Crack[] = [];
  private readonly tint: THREE.Color;
  private readonly stone: THREE.Color;
  private readonly lit = new THREE.Color();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private time = 0;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'rising-path';
    const L = RISE_LOOK, g = this.n('glow');
    this.tint = lookColour(L.goldColour).clone().multiplyScalar(g);
    this.stone = lookColour(L.stoneColour).clone();
    // (Bits that fall in the sea lie on nothing: they sink out of sight.)
    const over = (x: number, y: number, z: number): number => { const h = ground(x, y, z); return h < 0 ? Math.max(h, -1.2) : h; };
    const sea = (x: number, y: number, z: number): number => Math.max(0, ground(x, y, z));
    this.flame = new SpiritFire('path-light', { core: lookColour(L.coreColour).clone().multiplyScalar(this.n('fireGlow') * 5), tint: lookColour(L.goldColour).clone().multiplyScalar(this.n('fireGlow')), deep: lookColour(L.deepColour).clone().multiplyScalar(this.n('fireGlow') * 0.8) }, 1500);
    this.debris = new Debris('path', lookColour(L.earthColour), lookColour(L.dustColour), lookColour(L.grassColour), this.tint.clone().multiplyScalar(0.4), over);
    this.foam = new Dust('path-spray', lookColour(L.foamColour), this.tint.clone().multiplyScalar(0.15), 200, sea);
    this.falls = new Falls(lookColour(L.waterColour), lookColour(L.foamColour));
    this.group.add(this.debris.group, this.slabs.mesh, this.falls.mesh, this.foam.mesh, this.flame.mesh);
  }

  private n(k: string): number {
    return lookNum(RISE_LOOK, k);
  }

  private h(p: THREE.Vector3): number {
    const l = p.length();
    return this.ground(p.x / l, p.y / l, p.z / l);
  }

  /** Onto the ground or the sea's surface, and `lift` m up. */
  private onTop(p: THREE.Vector3, lift: number): THREE.Vector3 {
    p.normalize();
    return p.multiplyScalar(R + Math.max(0, this.ground(p.x, p.y, p.z)) + lift);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, paths: readonly RiseNow[], casts: readonly RiseCast[], fireSrc: FireSource[]): void {
    this.time += dt;
    const day = daylight();
    this.debris.day = day;
    this.foam.day.value = this.falls.day.value = Math.max(0.1, day);
    this.flame.begin(camera, this.time);
    this.slabs.begin();
    this.falls.begin(this.time);
    this.cast(dt, casts, fireSrc);
    const all = this.n('stoneTime') + RUN + EACH;
    for (const q of paths) {
      if (q.t > all || this.done.has(q.id)) continue;
      let P = this.paths.get(q.id);
      if (!P) this.paths.set(q.id, (P = this.begin(q)));
      P.now.t = q.t;
    }
    const nows: PathNow[] = [];
    for (const [id, P] of this.paths) {
      if (P.now.t > all || !paths.some((q) => q.id === id)) { this.paths.delete(id); this.done.add(id); continue; }
      this.one(P, dt, fireSrc);
      nows.push(P.now);
    }
    this.drawCracks(dt);
    // (Softer by night: against the dark the full light burns out to white.)
    setPaths(nows, this.time, this.lit.copy(this.tint).multiplyScalar(this.n('nightGlow') + (1 - this.n('nightGlow')) * day), this.stone);
    this.debris.update(dt, camera);
    this.foam.update(dt, camera);
    this.slabs.end();
    this.falls.end();
    this.flame.end();
    this.counts.paths = this.paths.size;
    this.counts.cracks = this.cracks.length;
  }

  /** The height of its top s m along (m). */
  private top(p: PathNow, s: number, L: number): number {
    return Math.max(p.ha + ((p.hb - p.ha) * s) / L, LAND.bridge.minCm / 100);
  }

  private begin(q: RiseNow): Path {
    const a = q.a.clone().normalize().multiplyScalar(R), b = q.b.clone().normalize().multiplyScalar(R), L = a.distanceTo(b);
    const now: PathNow = { a, b, ha: q.ha, hb: q.hb, t: q.t, stone: 1, head: 0, crack: 0, drawn: 0, signs: 0, embers: 0, wet: [0, 0] };
    const slabs = layout(L, this.n('slabHigh'), this.n('slabThick'));
    const bare = slabs.map((k) => this.h(pointOn(now, k.s, k.w, this.v)));
    // The falling water: what the ground was along each edge.
    const cols = Math.floor(L / STEP), edge = [-1, 1].map((side) => Array.from({ length: cols + 1 }, (_, i) => this.h(pointOn(now, i * STEP, side * halfAt(i * STEP, L), this.v))));
    const under = slabs.filter((_, i) => bare[i] < -0.1);
    if (under.length) now.wet = [Math.min(...under.map((k) => k.s - k.len / 2)), Math.max(...under.map((k) => k.s + k.len / 2))];
    const P: Path = { id: q.id, now, L, slabs, bare, state: new Uint8Array(slabs.length), edge, slammed: q.t > RUN + EACH + 0.3, mote: 0, spray: 0, way: sideOf(now, new THREE.Vector3()).clone() };
    if (q.t < 1) this.race(a, b, L);
    return P;
  }

  private one(P: Path, dt: number, fireSrc: FireSource[]): void {
    const { now: p, L, slabs, state } = P, t = p.t, last = RUN + EACH, after = t - last, day = daylight();
    p.head = (L + 3) * Math.min(1, t / this.n('crackTime'));
    p.crack = this.n('crackGlow') * (1 - smooth(last - 0.6, last, t));
    p.embers = this.n('embers');
    p.drawn = after > 0.12 ? smooth(0.12, 0.12 + this.n('signDraw'), after) : 0;
    p.signs = this.n('signGlow') * (1 - smooth(this.n('signTime') * 0.55, this.n('signTime'), after));
    p.stone = 1 - smooth(this.n('stoneTime') * 0.45, this.n('stoneTime'), after);
    const slope = (p.hb - p.ha) / L, stay = this.n('slabStay');
    // ---- the slabs
    for (let i = 0; i < slabs.length; i++) {
      const q = slabs[i], x = t - (q.s / L) * RUN, bare = P.bare[i], top = this.top(p, q.s, L), wet = bare < -0.1;
      const pose = slabPose(q, x, stay);
      if (!pose) continue;
      let h = bare + (top - bare) * risen(x);
      if (x > EACH) {
        // It rides the ground, unless another spell has moved that since.
        const g = this.h(pointOn(p, q.s, q.w, this.v));
        if (Math.abs(g - top) > 0.5 && x > EACH + 0.5) continue;
        h = x > EACH + 0.5 ? g : top;
      }
      // (From the sea bed it has farther to come: it breaks the surface when the light has shown where.)
      this.slabs.add(p, q, h + pose.up, pose.tilt, slope, x - EACH, wet ? 1 - smooth(1, DRY, x - EACH) : 0, p.embers, p.drawn, p.signs);
      const at = this.v;
      if (!(state[i] & 1) && h + pose.up > Math.max(bare, 0) - 0.1) {
        state[i] |= 1;
        pointOn(p, q.s, q.w, at).multiplyScalar((R + Math.max(bare, 0)) / R);
        if (x < EACH) {
          if (wet) this.splash(at, 2.6, Math.round(this.n('spray')), 5);
          else this.debris.burst(at.clone(), q.wid * 0.8, Math.round(this.n('rocks')), Math.round(this.n('turf')), 5.2, 3, Math.round(this.n('burstDust')), this.n('dustSize'));
          for (let k = 0; k < this.n('motes'); k++) this.spawn(at.clone().add(new THREE.Vector3(rnd(1), rnd(1), rnd(1))), at.clone().normalize().multiplyScalar(1.2 + Math.random() * 2.4).add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7))), 0.8 + Math.random() * 0.9, 0.05, 0.01, this.tint.clone().multiplyScalar(this.n('moteGlow')), 0.8, -0.4);
        }
      }
      if (!(state[i] & 2) && x >= landsAt(q)) {
        state[i] |= 2;
        if (x < landsAt(q) + 0.4 && !q.last) {
          // Dust and grit pressed out of the seams as it drops home.
          pointOn(p, q.s, q.w, at).multiplyScalar((R + top) / R);
          if (!wet) this.debris.skirt(at.clone(), q.wid * 0.55, 4, 1.8, this.n('dustSize') * 0.6, 0.45);
          this.jolt(at, 0.12);
        }
      }
    }
    // ---- the last ones slam home
    if (!P.slammed && t >= last + 0.02) {
      P.slammed = true;
      const s = L - 1.2, at = pointOn(p, s, 0, new THREE.Vector3()), low = this.h(at), wet = low < -0.1;
      at.multiplyScalar((R + Math.max(low, 0)) / R);
      if (after < 0.5) {
        this.debris.skirt(at, 3.4, Math.round(this.n('slamDust')), this.n('slamSpeed'), this.n('dustSize') * 1.2, 0.5 + 0.25 * day);
        this.debris.burst(at, 3.6, wet ? 8 : 22, wet ? 0 : 12, 6.5, 5, 0, 1);
        if (wet) this.splash(at, 4.6, 40, 7);
        this.jolt(at, 1);
      }
    }
    // ---- the water: off both edges while the rock comes up out of it, thinning as it runs dry
    let wet = 0;
    for (const side of [0, 1]) {
      let join = false;
      this.w.copy(P.way).multiplyScalar(side ? 1 : -1);
      for (let i = 0; i < P.edge[side].length; i++) {
        const bare = P.edge[side][i], s = Math.min(L, i * STEP), x = t - (s / L) * RUN;
        if (bare > -0.1 || x < 0.1 || x > EACH + this.n('fallTime')) { join = false; continue; }
        const top = this.top(p, s, L), h = bare + (top - bare) * risen(x) + this.n('slabHigh') * 0.75 * smooth(0.2, 0.7, x) * (1 - smooth(EACH * 0.68, EACH * 0.95, x));
        const flow = smooth(0.15, 0.5, x) * (1 - smooth(EACH * 0.7, EACH + this.n('fallTime'), x + 0.7 * Math.sin(s * 1.7) + 0.5 * Math.sin(s * 4.1 + side)));
        if (h < 0.12 || flow <= 0) { join = false; continue; }
        pointOn(p, s, (side ? 1 : -1) * (halfAt(s, L) + 0.05), this.v);
        this.falls.column(this.v, this.w, h, 0.35 + 0.42 * h, s + side * 100, flow, join);
        join = true;
        wet += flow;
      }
    }
    P.spray += dt * this.n('footSpray') * Math.min(60, wet) * 0.1;
    for (; P.spray >= 1; P.spray--) {
      const x = Math.min(t, EACH + RUN * 0.6) - Math.random() * 1.6, s = Math.max(0, Math.min(L, (x / RUN) * L)), side = Math.random() < 0.5 ? -1 : 1;
      if ((P.edge[side > 0 ? 1 : 0][Math.floor(s / STEP)] ?? 1) > -0.1) continue;
      const at = pointOn(p, s, side * (halfAt(s, L) + 1 + Math.random() * 1.2), this.v);
      this.foam.add(at.multiplyScalar((R + 0.3) / R), this.w.copy(P.way).multiplyScalar(side * (1.2 + Math.random())).addScaledVector(at, (0.7 + Math.random()) / R), 0.8 + Math.random() * 0.6, 1.1, 1.1 + Math.random() * 0.9, 0.55, 0);
    }
    // ---- light: with the front as it goes, then over the signs
    const front = Math.min(1, Math.max(0, (t - 0.4) / RUN)), going = 1 - smooth(last, last + 0.8, t);
    const lights: [number, number][] = [[front * L, this.n('light') * smooth(0, 0.4, t) * going]];
    if (t < this.n('crackTime') + 0.4) lights.push([Math.min(L, p.head), this.n('light') * 0.7 * (1 - smooth(this.n('crackTime'), this.n('crackTime') + 0.4, t))]);
    if (after > 0) lights.push([L * (1 - 0.5 * p.drawn), this.n('light') * (0.35 * (p.signs / this.n('signGlow')) + 1.4 * Math.exp(-(((after - 0.08) / 0.18) ** 2)))]);
    lights.forEach(([s, li], k) => {
      if (li < 0.05) return;
      const at = pointOn(p, s, 0, this.v), hi = Math.max(0, this.h(at)) + 1.6;
      at.multiplyScalar((R + hi) / R);
      fireSrc.push({ x: at.x, y: at.y, z: at.z, r: this.tint.r * li, g: this.tint.g * li, b: this.tint.b * li, range: 13, flicker: 0.05, seed: P.id * 3 + k });
    });
    // Gold motes lift off the signs.
    P.mote += after > 0 ? (dt * this.n('signMotes') * L * p.signs) / (30 * this.n('signGlow')) : 0;
    for (; P.mote >= 1; P.mote--) {
      const s = L * (1 - Math.random() * p.drawn), at = pointOn(p, s, (Math.random() < 0.5 ? -1 : 1) * (halfAt(s, L) - 0.5), this.v);
      this.onTop(at, 0.1);
      this.spawn(at.clone(), at.clone().normalize().multiplyScalar(0.3 + Math.random() * 0.4).add(new THREE.Vector3(rnd(0.12), rnd(0.12), rnd(0.12))), 1.5 + Math.random() * 1.2, 0.04, 0.01, this.tint.clone().multiplyScalar(this.n('moteGlow')), 0.4, 0.05);
    }
  }

  private jolt(at: THREE.Vector3, k: number): void {
    this.shake = Math.max(this.shake, this.n('shake') * k * Math.max(0, Math.min(1, (70 - this.cam.distanceTo(at)) / 50)) * shakeGate.felt(at));
  }
  /** Where the camera is (for how much of a jolt is felt). */
  readonly cam = new THREE.Vector3();

  /** Water thrown up round a spot: n puffs of spray, at about v m/s. */
  private splash(at: THREE.Vector3, r: number, n: number, v: number): void {
    const up = at.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, d = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)), high = Math.random();
      this.foam.add(at.clone().addScaledVector(d, r * (0.4 + 0.6 * Math.random())).addScaledVector(up, 0.3), d.multiplyScalar(v * 0.45 * (1.2 - high)).addScaledVector(up, v * high * 1.1), 0.7 + Math.random() * 0.9, 1.8, 0.4 + Math.random() * 0.5, 0.42, 0.3);
    }
  }

  // ---- her staff

  private cast(dt: number, casts: readonly RiseCast[], fireSrc: FireSource[]): void {
    for (const s of this.staffs.values()) s.seen = false;
    for (const c of casts) {
      let s = this.staffs.get(c.id);
      if (!s || c.t < s.t - 0.2) this.staffs.set(c.id, (s = { t: c.t, gone: 0, seen: true, split: false, grit: 0, past: [] }));
      s.seen = true;
      s.gone = 0;
      s.t = c.t;
      s.past.unshift({ stone: c.stone.clone(), foot: c.foot.clone(), t: this.time });
      const on = smooth(0.15, 0.6, c.t), heave = smooth(c.cue - 0.45, c.cue, c.t);
      // Grit streams along the ground behind the lower end.
      const low = c.stone.length() < c.foot.length() ? c.stone : c.foot;
      s.grit += dt * this.n('gritRate') * on;
      for (; s.grit >= 1; s.grit--) {
        const at = this.onTop(low.clone().add(new THREE.Vector3(rnd(0.35), rnd(0.35), rnd(0.35))), 0.05), up = at.clone().normalize();
        const back = s.past.length > 4 ? s.past[4][low === c.stone ? 'stone' : 'foot'].clone().sub(low).multiplyScalar(1.5) : new THREE.Vector3();
        if (Math.random() < 0.12) this.debris.skirt(at, 0.15, 1, 0.7, 0.55, 0.4);
        if (Math.random() < 0.3) this.debris.burst(at, 0.2, 1, 0, 1.4 + 1.6 * heave, 1.6, 0, 1);
        else this.spawn(at, back.addScaledVector(up, 0.5 + Math.random() * 1.2 * (0.5 + heave)), 0.6 + Math.random() * 0.7, 0.05, 0.01, this.tint.clone().multiplyScalar(this.n('moteGlow')), 0.8, -0.3);
      }
      if (!s.split && c.t > c.cue - 0.12) {
        s.split = true;
        const feet = this.onTop(c.stone.clone().lerp(c.foot, 0.5), 0), aim = this.toward(feet, c.to);
        this.split(feet, aim);
        this.debris.burst(feet.clone().addScaledVector(aim, 0.9), 0.9, 12, 5, 3.6, 4, 5, 0.9);
      }
      const li = this.n('light') * 0.5 * on * (0.7 + 0.6 * heave), m = c.stone.clone().lerp(c.foot, 0.5);
      fireSrc.push({ x: m.x, y: m.y, z: m.z, r: this.tint.r * li, g: this.tint.g * li, b: this.tint.b * li, range: 5.5, flicker: 0.05, seed: 8300 + c.id });
    }
    const F = this.flame;
    for (const [id, s] of this.staffs) {
      if (!s.seen) s.gone += dt;
      if (s.gone > 0.8) { this.staffs.delete(id); continue; }
      while (s.past.length && (this.time - s.past[s.past.length - 1].t > this.n('sweep') || s.past.length > 70)) s.past.pop();
      const on = smooth(0.15, 0.6, s.t) * Math.max(0, 1 - s.gone / 0.5);
      if (on < 0.02 || s.past.length < 4) continue;
      // What its two ends, and the wood between, leave in the air.
      for (const [q, bright] of [[0, 1], [0.35, 0.5], [1, 0.95]] as const) {
        for (let j = 0; j < s.past.length; j++) {
          const k = j / (s.past.length - 1);
          F.pts[j].copy(s.past[j].stone).lerp(s.past[j].foot, q);
          F.wid[j] = this.n('staffWidth') * (0.5 + bright * 0.8) * (1 - k * 0.6);
          F.down[j] = 0.1 + 0.85 * k;
          F.run[j] = k * 1.6;
        }
        F.ribbon(s.past.length, 0.2 + q * 0.6, bright * on, 0.1);
      }
      // And light runs along the staff itself.
      const now = s.past[0], n = 14;
      for (let j = 0; j < n; j++) {
        const k = j / (n - 1);
        F.pts[j].copy(now.stone).lerp(now.foot, k).add(this.v.set(Math.sin(k * 14 - s.t * 11), Math.cos(k * 11 + s.t * 9), Math.sin(k * 9 + s.t * 13)).multiplyScalar(0.05));
        F.wid[j] = this.n('staffWidth');
        F.down[j] = 0.15 + 0.4 * k;
        F.run[j] = k * 2.2;
      }
      F.ribbon(n, 0.45, 0.9 * on, 0.1);
    }
  }

  private toward(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
    const up = from.clone().normalize(), d = to.clone().normalize().sub(up);
    return d.addScaledVector(up, -d.dot(up)).normalize();
  }

  /** Short jagged cracks open round her feet, most of them toward the target. */
  private split(at: THREE.Vector3, aim: THREE.Vector3): void {
    const up = at.clone().normalize(), across = aim.clone().cross(up);
    for (let k = 0; k < this.n('splits'); k++) {
      const a = ((k + 0.5) / this.n('splits') - 0.5) * 5 + rnd(0.25), far = (1.3 + Math.random() * 1.5) * (1.25 - Math.abs(a) * 0.2), n = 12, pts: THREE.Vector3[] = [], run: number[] = [];
      let bend = 0;
      for (let j = 0; j < n; j++) {
        const d = 0.25 + (far * j) / (n - 1);
        if (j % 2) bend += rnd(0.3);
        pts.push(this.onTop(at.clone().addScaledVector(aim, Math.cos(a + bend * 0.5) * d).addScaledVector(across, Math.sin(a + bend * 0.5) * d), 0.1));
        run.push(d);
      }
      this.cracks.push({ pts, run, seed: Math.random(), t: 0, time: 0.22, delay: Math.random() * 0.08, wide: 0.11 });
    }
  }

  /** The crack of light that races along the whole line: a few crooked strands, over the grass and over the sea. */
  private race(a: THREE.Vector3, b: THREE.Vector3, L: number): void {
    const n = Math.max(8, Math.min(100, Math.round(L / 0.55))), S = this.n('strands');
    for (let k = 0; k < S; k++) {
      const p1 = Math.random() * 6, p2 = Math.random() * 6, off = (k - (S - 1) / 2) * 0.5, pts: THREE.Vector3[] = [], run: number[] = [];
      for (let j = 0; j < n; j++) {
        const s = (L * j) / (n - 1), jag = (j % 2 ? 1 : -1) * 0.13;
        const p = pointOn({ a, b }, s, (off + Math.sin(s * 0.9 + p1) * 0.3 + Math.sin(s * 2.1 + p2) * 0.18 + jag) * Math.min(1, s / 3), new THREE.Vector3());
        pts.push(this.onTop(p, 0.14));
        run.push(s);
      }
      this.cracks.push({ pts, run, seed: Math.random(), t: 0, time: this.n('crackTime'), delay: k * 0.03, wide: this.n('crackWidth') });
    }
  }

  private drawCracks(dt: number): void {
    const F = this.flame, stay = this.n('crackStay');
    for (const c of this.cracks) {
      c.t += dt;
      const t = c.t - c.delay, n = c.pts.length;
      if (t <= 0) continue;
      const m = Math.min(n, Math.floor(Math.min(1, t / c.time) * (n - 1)) + 1);
      if (m < 2) continue;
      for (let j = 0; j < m; j++) {
        const i = m - 1 - j;
        F.pts[j].copy(c.pts[i]);
        F.wid[j] = c.wide * (0.7 + 0.4 * Math.sin(c.run[i] * 3.7 + c.seed * 9));
        F.down[j] = 0.08 + 0.6 * (j / Math.max(1, m - 1));
        F.run[j] = c.run[i];
      }
      F.ribbon(m, c.seed, 1.15, smooth(c.time, c.time + stay, t));
    }
    this.cracks = this.cracks.filter((c) => c.t - c.delay < c.time + stay);
  }
}
