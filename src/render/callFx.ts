/**
 * Call of Kin's look: the tribe's ancestors welcome lost people home (Wanderers only, 60 m, as the rules have it).
 * Feathers of light wind in to her open hand and unfold into a spirit bird. It flies over on beating wings, shedding
 * feathers and lighting what is under it, comes round once over the place, folds its wings and dives, and bursts into
 * feathers. A wave of light runs out: the grass bows, golden flowers open behind it, and a ring of signs is drawn. A ring
 * of ancestors, tall and faint, rises and sways hand in hand. The called kneel, a thread of light from each heart to her;
 * signs in her tribe's colour spread over them from the heart (people.ts); feathers wrap round them, and they stand up as
 * her people, their first steps glowing. The ancestors bow and fade, and the flowers close.
 *
 * Every number and colour is in CALL_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { Ancestors } from './ancestors';
import type { Blast } from './blast';
import { daylight } from './boltFx';
import { across, CallFlowers, CallLight, Footprints } from './callGround';
import { type BirdPose, birdAt, BIRD_FEATHERS, Feathers, putBird } from './feathers';
import type { FireSource } from './fireLight';
import type { PeopleAssets } from './people';
import { smooth } from './levelFx';
import { uniform } from './sharedUniforms';
import { SpiritFire } from './spiritFire';
import { CALL_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/** Her cast: her open hand, seconds into it, and when she lets go (s). */
export interface CallCast { id: number; palm: THREE.Vector3; t: number; cue: number }
/** A bird in flight (id; from her hand; to the target on the ground; 0..1 of its flight; how long that takes, s). */
export interface CallOrb { id: number; from: THREE.Vector3; to: THREE.Vector3; k: number; time: number; tribe: number }
/** One being called: its feet; her (staff bead or feet), or null; her tribe; seconds until it joins (below 0: since). */
export interface Called { id: number; feet: THREE.Vector3; her: THREE.Vector3 | null; tribe: number; left: number }

interface Bird { at: THREE.Vector3; fwd: THREE.Vector3; up: THREE.Vector3; to: THREE.Vector3; beat: number; seen: boolean; shed: number; v: THREE.Vector3; tribe: number }
interface Call { id: number; at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; turn: number; tribe: number }
interface One { left: number; wrapped: boolean; flashed: boolean; step: THREE.Vector3; foot: number; seen: boolean }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const WRAP = 22, THREAD = 26;

/** The number people.ts draws a called one's signs by: over 6, a whole one for each tribe; the rest is how far they have
 *  spread (to 0.7) and then faded (to 1). left: seconds until it joins; kneel: how long it kneels; fade: s after. */
export function calledGlow(tribe: number, left: number, kneel: number, fade: number): number {
  const a = left > 0 ? 0.7 * smooth(0.05, 0.92, 1 - left / kneel) : 0.7 + 0.28 * Math.min(1, -left / fade);
  return left < -fade ? 0 : 6 + (tribe & 3) + 0.02 + 0.96 * a;
}

export class CallFx {
  readonly group = new THREE.Group();
  /** Where the grass bows (boltFx.ts hands them on with its own). */
  readonly blasts: Blast[] = [];
  /** Each called one's number for people.ts. */
  readonly glow = new Map<number, number>();
  private readonly birds = new Map<number, Bird>();
  private readonly calls: Call[] = [];
  private readonly ones = new Map<number, One>();
  private readonly feathers: Feathers;
  private readonly ancestors: Ancestors;
  private readonly light: CallLight;
  private readonly flowers: CallFlowers;
  private readonly prints: Footprints;
  private readonly threads: SpiritFire;
  private readonly uGlow = uniform(1);
  private time = 0;
  private ids = 0;

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    /** The radius of the call's wave (m), and how long the called kneel (s). */
    private readonly radius: number,
    private readonly kneel: number,
    /** The people (null: none loaded), and the tribes in this match: the ancestors are their shamans. */
    people: PeopleAssets | null,
    tribes: readonly number[],
  ) {
    const L = CALL_LOOK, gold = lookColour(L.goldColour), warm = lookColour(L.warmColour), deep = lookColour(L.deepColour);
    this.feathers = new Feathers('call-feathers', { warm, gold, deep }, 1500, ground);
    this.ancestors = new Ancestors(gold, warm, 3 * this.n('ancestors'), people, tribes);
    this.light = new CallLight(gold, warm, radius, ground);
    this.flowers = new CallFlowers(3 * this.n('flowers'), this.uGlow, ground);
    this.prints = new Footprints(gold, warm, 320, this.n('printLife'), this.uGlow, ground);
    const f = this.n('threadGlow');
    this.threads = new SpiritFire('call-threads', { core: warm.clone().multiplyScalar(f * 2.4), tint: gold.clone().multiplyScalar(f * 1.3), deep: deep.clone().multiplyScalar(f) }, 2000);
    this.group.name = 'call-of-kin';
    this.group.add(this.light.group, this.flowers.mesh, this.prints.mesh, this.threads.mesh, this.ancestors.group, this.feathers.mesh);
  }

  private n(k: string): number { return lookNum(CALL_LOOK, k); }

  /** For tools: birds and calls live. */
  get counts(): { orbs: number; waves: number } { return { orbs: this.birds.size, waves: this.calls.length }; }

  update(dt: number, camera: THREE.Camera, casts: CallCast[], orbs: CallOrb[], called: Called[], fireSrc: FireSource[]): void {
    this.time += dt;
    const day = daylight(), k = this.n('nightGlow') + (1 - this.n('nightGlow')) * day;
    this.uGlow.value = k;
    this.feathers.begin(this.time);
    this.threads.begin(camera, this.time);
    this.ancestors.begin(this.time);
    this.light.begin(this.time);
    this.blasts.length = 0;
    this.glow.clear();
    const gold = lookColour(CALL_LOOK.goldColour), warm = lookColour(CALL_LOOK.warmColour);
    for (const c of casts) this.gather(c, k, gold, fireSrc);
    this.fly(dt, orbs, k, gold, warm, fireSrc);
    this.land(dt, k, gold, fireSrc);
    this.join(called, k, gold, warm, fireSrc);
    this.feathers.step(dt, this.n('feather') * k);
    this.feathers.end();
    this.threads.end();
    this.ancestors.end();
    this.flowers.update(dt);
    this.prints.update(dt);
  }

  /** Small feathers wind in to her hand; the bird lies there folded just before she lets go. */
  private gather(c: CallCast, k: number, gold: THREE.Color, fireSrc: FireSource[]): void {
    const u = c.t / c.cue;
    if (u <= 0.12 || u >= 1) return;
    const up = c.palm.clone().normalize(), [e1, e2] = across(up), at = new THREE.Vector3(), out = new THREE.Vector3(), along = new THREE.Vector3(), n = this.n('gather');
    for (let i = 0; i < n; i++) {
      const s = smooth(0.12 + (0.42 * i) / n, 0.55 + (0.45 * i) / n, u);
      if (s <= 0 || s >= 1) continue;
      const w = i * 2.4 + s * 7.5, r = 1.7 * (1 - s) ** 1.1 + 0.05;
      out.copy(e1).multiplyScalar(Math.cos(w)).addScaledVector(e2, Math.sin(w));
      at.copy(c.palm).addScaledVector(out, r).addScaledVector(up, (((i * 0.37) % 1) - 0.65) * (1 - s) * 1.2 + 0.08);
      along.crossVectors(up, out).addScaledVector(out, -0.6).addScaledVector(up, 0.25);
      this.feathers.put(at, along, up, 0.46 * smooth(0, 0.2, s) * (1 - 0.45 * s), 0.1, this.n('feather') * 1.25 * k, 0, 0.2 + 0.6 * s, i * 0.17);
    }
    const b = smooth(0.72, 1, u);
    if (b > 0) this.putBird({ at: at.copy(c.palm).addScaledVector(up, 0.12), fwd: e1, up, beat: this.time * 14, fold: 0.8, span: this.n('span') * 0.2 * b, bright: this.n('bird') * k, gone: 0 });
    const li = this.n('birdLight') * 0.35 * smooth(0.3, 1, u);
    fireSrc.push({ x: c.palm.x, y: c.palm.y, z: c.palm.z, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: 7, flicker: 0.1, seed: 9050 + (c.id & 31) });
  }

  private putBird(q: BirdPose): void { putBird(q, this.feathers.put); }

  private fly(dt: number, orbs: CallOrb[], k: number, gold: THREE.Color, warm: THREE.Color, fireSrc: FireSource[]): void {
    for (const b of this.birds.values()) b.seen = false;
    const p = new THREE.Vector3(), ahead = new THREE.Vector3(), f = new THREE.Vector3(), g = new THREE.Vector3();
    const where = (o: CallOrb, u: number, out: THREE.Vector3): number => {
      const { circling } = birdAt(o.from, o.to, Math.min(1, u), out);
      // (Over a hill between: never through it.)
      const low = R + Math.max(0, this.ground(out.x, out.y, out.z)) + (circling ? 1.2 * (1 - circling) : 1.4 * smooth(0, 0.15, u));
      if (out.length() < low) out.setLength(low);
      return circling;
    };
    for (const o of orbs) {
      let b = this.birds.get(o.id);
      const w = where(o, o.k, p), step = 0.04 / Math.max(0.3, o.time);
      where(o, o.k + step, ahead);
      if (o.k + step > 1) { where(o, 1 - step, f); f.subVectors(p, f); } else f.subVectors(ahead, p);
      if (f.lengthSq() < 1e-8) f.copy(b?.fwd ?? o.to).normalize(); else f.normalize();
      const sky = p.clone().normalize();
      if (!b) {
        b = { at: p.clone(), fwd: f.clone(), up: sky.clone(), to: o.to.clone(), beat: 0.6, seen: true, shed: 0, v: new THREE.Vector3(), tribe: o.tribe };
        this.birds.set(o.id, b);
      }
      b.seen = true;
      if (dt > 0) b.v.subVectors(p, b.at).divideScalar(dt).clampLength(0, 40);
      // It leans into its turns: its back tips toward the way it bends.
      g.subVectors(f, b.fwd).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 5);
      b.fwd.copy(f);
      const back = sky.clone().addScaledVector(g, 0.3);
      back.addScaledVector(f, -back.dot(f)).normalize();
      b.up.lerp(back, 1 - Math.exp(-dt * 9)).addScaledVector(f, -b.up.dot(f)).normalize();
      b.at.copy(p);
      const out = smooth(0, 0.4 / Math.max(0.6, o.time), o.k), dive = smooth(0.62, 0.92, w), glide = smooth(0, 0.3, w) * (1 - dive);
      b.beat += dt * this.n('beat') * Math.PI * 2 * (1 - 0.55 * glide) * (1.5 - 0.5 * out);
      this.putBird({ at: p, fwd: b.fwd, up: b.up, beat: b.beat, fold: Math.max(dive, 0.75 * (1 - out)), span: this.n('span') * (0.2 + 0.8 * out), bright: this.n('bird') * k, gone: 0 });
      // A warm heart in its breast; feathers and sparks left behind.
      this.spawn(p, new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.55 * (0.3 + 0.7 * out), 0, gold.clone().multiplyScalar(0.7 * k), 0);
      b.shed += dt * this.n('shed') * out;
      const right = new THREE.Vector3().crossVectors(b.fwd, b.up);
      for (; b.shed >= 1; b.shed--) {
        const x = p.clone().addScaledVector(right, rnd(this.n('span') * 0.42)).addScaledVector(b.fwd, -0.3);
        this.feathers.throw(x, b.v.clone().multiplyScalar(0.25).add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7))), 0.2 + Math.random() * 0.2, 2 + Math.random() * 1.6, b.fwd.clone().negate());
        for (let j = 0; j < 4; j++) this.spawn(x.clone().add(new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3))), b.v.clone().multiplyScalar(0.1), 0.8 + Math.random() * 0.8, 0.035, -0.015, (j % 2 ? gold : warm).clone().multiplyScalar(1.6 * k), 1.2, -0.15);
      }
      const li = this.n('birdLight') * (0.4 + 0.6 * out);
      fireSrc.push({ x: p.x, y: p.y, z: p.z, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: 15, flicker: 0.08, seed: 9100 + (o.id & 63) });
    }
    for (const [id, b] of this.birds) if (!b.seen) { this.birds.delete(id); this.burst(b, k, gold, warm); }
  }

  /** It strikes the ground and is feathers. */
  private burst(b: Bird, k: number, gold: THREE.Color, warm: THREE.Color): void {
    const up = b.to.clone().normalize(), at = b.to.clone().addScaledVector(up, 0.4), [e1, e2] = across(up), v = new THREE.Vector3(), x = new THREE.Vector3();
    for (let i = 0; i < this.n('burst'); i++) {
      const w = i * 2.4 + rnd(0.3), high = Math.random() ** 0.9, out = 5 + Math.random() * 17;
      v.copy(e1).multiplyScalar(Math.cos(w)).addScaledVector(e2, Math.sin(w)).multiplyScalar(out * (1 - high * 0.55)).addScaledVector(up, 2.5 + 8 * high);
      this.feathers.throw(x.copy(at).addScaledVector(v, 0.03), v, 0.34 + Math.random() * 0.4, 1.9 + Math.random() * 2, v.clone().normalize());
    }
    this.spawn(at, new THREE.Vector3(), 0.3, 1.5, 4, warm.clone().multiplyScalar(2.6 * k), 0);
    for (let i = 0; i < 90; i++) {
      v.set(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(3 + Math.random() * 7).addScaledVector(up, 3);
      this.spawn(at, v, 0.9 + Math.random() * 1.1, 0.045, -0.01, (i % 3 ? gold : warm).clone().multiplyScalar(2.2 * k), 2.2, -0.5);
    }
    this.calls.push({ id: ++this.ids, at: b.to.clone(), up, e1, e2, t: 0, turn: Math.random() * 6, tribe: b.tribe });
    if (this.calls.length > 3) this.calls.shift();
    // The flowers open as the wave has passed.
    const T = this.n('waveTime');
    this.flowers.sow(b.to, this.radius * 0.97, this.n('flowers'), (d) => T * (1 - Math.sqrt(Math.max(0, 1 - d / this.radius))) + 0.12, this.n('flowerStay'), this.n('flowerSize'));
  }

  private land(dt: number, k: number, gold: THREE.Color, fireSrc: FireSource[]): void {
    const T = this.n('waveTime'), bowAt = this.kneel + 0.45, end = bowAt + 2.1, stand = new THREE.Vector3(), inw = new THREE.Vector3();
    for (let c = this.calls.length - 1; c >= 0; c--) {
      const q = this.calls[c];
      q.t += dt;
      if (q.t > end + 0.4) { this.calls.splice(c, 1); continue; }
      const e = Math.min(1, q.t / T), front = this.radius * (1 - (1 - e) ** 2), wave = q.t < T ? 1 : Math.max(0, 1 - (q.t - T) / 0.7), mark = smooth(0.1, 0.7, q.t) * (1 - smooth(end - 1.1, end, q.t));
      this.light.put(q.id % 3, q.id, q.at, front + (q.t > T ? (q.t - T) * 0.5 : 0), wave * this.n('wave') * k, mark * this.n('marks') * k);
      if (wave > 0) this.blasts.push({ at: q.at, crater: 0.01, burn: 0, front, push: this.n('bow') * wave * smooth(0, 0.12, q.t), bend: 0.05 * wave * (1 - e) });
      const li = this.n('landLight') * (wave * (1 - 0.6 * e) + 0.22 * mark);
      if (li > 0.05) fireSrc.push({ x: q.at.x + q.up.x * 1.8, y: q.at.y + q.up.y * 1.8, z: q.at.z + q.up.z * 1.8, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: this.radius * 1.6 + 5, flicker: 0.05, seed: 9200 + (q.id & 63) });
      // The ring: up one after another both ways round, slowly stepping round as they sway.
      const n = this.n('ancestors'), r = this.radius * this.n('ringAt'), away = 1 - smooth(end - 1.1, end, q.t);
      for (let i = 0; i < n; i++) {
        const late = (Math.min(i, n - i) / n) * 0.9, rise = smooth(0.35 + late, 1.35 + late, q.t);
        if (rise <= 0 || away <= 0) continue;
        const w = q.turn + (i / n) * Math.PI * 2 + 0.07 * q.t;
        stand.copy(q.at).addScaledVector(q.e1, Math.cos(w) * r).addScaledVector(q.e2, Math.sin(w) * r);
        stand.setLength(R + Math.max(0, this.ground(stand.x, stand.y, stand.z)) + 0.05);
        inw.subVectors(q.at, stand);
        this.ancestors.put(q.tribe, stand, inw, 0.92 + 0.16 * ((i * 0.618) % 1), i % 2 === 1, this.n('ancestor') * k * away, rise, smooth(bowAt, bowAt + 0.7, q.t), i * 0.55);
        if (Math.random() < dt * 3 * away) this.spawn(stand.clone().addScaledVector(q.up, Math.random() * 2.4).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), q.up.clone().multiplyScalar(0.5), 1.4, 0.035, 0, gold.clone().multiplyScalar(1.5 * k), 0.3, 0.1);
      }
    }
  }

  private join(called: Called[], k: number, gold: THREE.Color, warm: THREE.Color, fireSrc: FireSource[]): void {
    for (const o of this.ones.values()) o.seen = false;
    const at = new THREE.Vector3(), along = new THREE.Vector3(), out = new THREE.Vector3(), F = this.threads;
    for (const c of called) {
      const up = c.feet.clone().normalize(), [e1, e2] = across(up);
      let o = this.ones.get(c.id);
      if (!o) { o = { left: c.left, wrapped: false, flashed: c.left <= 0, step: c.feet.clone(), foot: 1, seen: true }; this.ones.set(c.id, o); }
      o.seen = true;
      o.left = c.left;
      const g = calledGlow(c.tribe, c.left, this.kneel, this.n('signFade'));
      if (g) this.glow.set(c.id, g);
      const x = -c.left, seed = (c.id * 0.618) % 1;
      // The thread from its heart to her.
      const th = smooth(0.25, 0.9, this.kneel - c.left) * (1 - smooth(-0.1, 0.5, x));
      if (th > 0 && c.her) {
        const from = c.feet.clone().addScaledVector(up, 0.95), far = from.distanceTo(c.her), reach = smooth(0.25, 1.1, this.kneel - c.left), side = new THREE.Vector3().subVectors(c.her, from).cross(up).normalize();
        const n = Math.max(2, Math.round(THREAD * reach));
        for (let i = 0; i < n; i++) {
          const u = (i / (THREAD - 1)), arc = Math.sin(Math.PI * u);
          F.pts[i].copy(from).lerp(c.her, u).addScaledVector(up, arc * (0.6 + far * (0.07 + 0.05 * seed)) + 0.05 * Math.sin(u * 19 - this.time * 5)).addScaledVector(side, arc * (seed - 0.5) * 2.4 + 0.14 * arc * Math.sin(u * 11 - this.time * 3.4 + seed * 9));
          F.down[i] = 0.18 + 0.3 * u;
          F.run[i] = u * far - this.time * 2;
          F.wid[i] = this.n('threadWide') * (0.55 + 0.45 * arc) * (i === n - 1 && reach < 1 ? 0.3 : 1);
        }
        F.ribbon(n, seed, 1.1 * th * k, 1 - th);
        const u = (this.time * 0.8 + seed) % 1;
        if (u < reach) this.spawn(F.pts[Math.min(n - 1, Math.floor(u * (THREAD - 1)))], new THREE.Vector3(), 0.3, 0.07, -0.03, warm.clone().multiplyScalar(1.6 * k * th), 0);
      }
      // Feathers wind up round it and close; it changes inside them; they are thrown off.
      if (!o.wrapped && x > -0.8) {
        const w = smooth(-0.8, -0.1, x);
        if (x > 0.28) {
          o.wrapped = true;
          if (x < 1) for (let i = 0; i < WRAP; i++) {
            const a = i * 2.4 + 0.28 * 7;
            out.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
            this.feathers.throw(at.copy(c.feet).addScaledVector(out, 0.45).addScaledVector(up, ((i + 0.5) / WRAP) * 1.8), out.clone().multiplyScalar(1.6 + Math.random() * 1.8).addScaledVector(up, 1 + Math.random() * 1.4), 0.4, 1.5 + Math.random() * 1.2, up);
          }
        } else for (let i = 0; i < WRAP; i++) {
          const a = i * 2.4 + x * 7, h = ((i + 0.5) / WRAP) * (1.35 + 0.45 * smooth(0, 0.28, x)) * w, r = 0.42 + 1.1 * (1 - w) ** 2;
          out.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
          along.crossVectors(up, out).multiplyScalar(0.75).addScaledVector(up, 0.8);
          this.feathers.put(at.copy(c.feet).addScaledVector(out, r).addScaledVector(up, h), along, out, 0.62 * w, 0.21, this.n('feather') * k * 1.1, 0, 0.15, i * 0.137);
        }
      }
      if (!o.flashed && x >= 0) {
        o.flashed = true;
        const mid = c.feet.clone().addScaledVector(up, 0.9);
        this.spawn(mid, new THREE.Vector3(), 0.3, this.n('turnFlash'), 1.6, gold.clone().multiplyScalar(1.6 * k), 0);
        for (let i = 0; i < 30; i++) this.spawn(at.copy(c.feet).addScaledVector(up, Math.random() * 1.8).add(new THREE.Vector3(rnd(0.35), rnd(0.35), rnd(0.35))).clone(), up.clone().multiplyScalar(0.8 + Math.random()).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 0.9 + Math.random() * 0.7, 0.04, 0, (i % 2 ? gold : warm).clone().multiplyScalar(1.8 * k), 1, 0);
      }
      const li = this.n('joinLight') * (x < 0 ? smooth(-1.6, 0, x) : 1 - smooth(0, 1.2, x));
      if (li > 0.05) fireSrc.push({ x: c.feet.x + up.x, y: c.feet.y + up.y, z: c.feet.z + up.z, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: 5, flicker: 0.05, seed: 9300 + (c.id & 63) });
      // Its first steps glow.
      if (x > 0 && c.feet.distanceTo(o.step) > this.n('stride')) {
        this.prints.press(c.feet, along.subVectors(c.feet, o.step), (o.foot = -o.foot), this.n('printSize'));
        o.step.copy(c.feet);
      }
    }
    for (const [id, o] of this.ones) if (!o.seen) this.ones.delete(id);
  }

  /** Feathers drawn at most by one bird (the tests hold it to its room). */
  static readonly birdFeathers = BIRD_FEATHERS;
}
