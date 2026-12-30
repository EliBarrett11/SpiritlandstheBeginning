/**
 * Spirit Step's look (step 166). She draws a ring of light round herself on the ground, six metres out: everyone of hers
 * inside it goes with her. A second ring opens where they are going. Light climbs round each of them in rising threads
 * while their bodies fill with it (people.ts); then every one of them is a streak of light that leaps up, arcs over the
 * land and comes down in the other ring, where they stand solid again as the light runs off them.
 *
 * The threads are the shared strands (strands.ts); numbers and colours are in STEP_LOOK (spellLooks.ts). Graphics only:
 * who goes and where they land is the rules'.
 */
import * as THREE from 'three/webgpu';
import { STEP_LOOK, lookColour, lookNum, type LookValues } from './spellLooks';
import { Strands } from './strands';
import { R } from './terrainMath';

/** A cast under way: key, her feet, the target, seconds into it, seconds until they go, and the feet of all who will. */
export interface StepCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; left: number; who: THREE.Vector3[] }
/** One just gone: where the rings lie, seconds since, and each one's way (feet before, feet after). */
export interface StepJump { from: THREE.Vector3; to: THREE.Vector3; t: number; ways: { a: THREE.Vector3; b: THREE.Vector3 }[] }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const FAR_M = 320;
/** Seconds a streak takes to reach the other ring, and how long it is (of the way). */
export const STEP_FLY = 0.45;
/** The same for those torn away by a Last Gathering (step 167): from all over the planet. */
export const GATHER_FLY = 1.7;
const TAIL = 0.42;
/** One who is stepping: how far they are light, how much of them is there, and whether it is a Last Gathering's ember light. */
export interface Stepping { light: number; there: number; ember?: boolean; /** Over the ground (m; under it: negative). */ y?: number; /** Leaping up out of the water. */ leap?: boolean }
/** The same as the number the people's shader reads (people.ts: 3 to 4 a Spirit Step, over 4 a Last Gathering). */
export const steppingVeil = (s: Stepping): number => (s.ember ? 4.02 + 0.98 * s.light : 3.01 + 0.99 * s.light);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/** How much one who is stepping is light (0 themselves .. 1 all light) and is there at all (0..1), `t` seconds after they
 *  went (before: negative). Shared with the figures (spellView.ts, kin.ts). */
export function stepBody(t: number, fly = STEP_FLY): { light: number; there: number } {
  if (t < 0) return { light: smooth(-1.1, -0.15, t), there: 1 - smooth(-0.14, 0, t) };
  return { light: 1 - smooth(fly + 0.1, fly + 1.1, t), there: smooth(fly - 0.08, fly + 0.14, t) };
}

export class StepFx {
  readonly group = new THREE.Group();
  readonly counts = { rings: 0, ways: 0 };
  private readonly S: Strands;
  private t = 0;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number, private readonly ringM: number, private readonly look: LookValues = STEP_LOOK, private readonly fly = STEP_FLY, /** They go up this high (m) into the sky, and come down out of it. */ private readonly sky = 0) {
    this.group.name = 'spirit-step';
    this.S = new Strands('spirit-step', { core: lookColour(look.coreColour), glow: lookColour(look.lightColour), deep: lookColour(look.deepColour), coreK: this.num('core'), glowK: this.num('glow'), pace: 1.6 }, 9000);
    this.group.add(this.S.mesh);
  }

  private num(k: string): number {
    return lookNum(this.look, k);
  }

  private lift(x: THREE.Vector3, h: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + h);
  }

  /** A ring on the ground: `drawn` of it so far (0..1), `k` its strength; two fine bands and a third that wanders between. */
  private ring(at: THREE.Vector3, drawn: number, k: number, seed: number, wide = 1): void {
    if (drawn <= 0.01 || k <= 0.01) return;
    this.counts.rings++;
    const S = this.S, up = at.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
    for (let b = 0; b < 3; b++) {
      const n = 96, spin = this.t * (b === 1 ? -0.5 : 0.35) + seed;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), a = spin + f * drawn * Math.PI * 2;
        const r = this.ringM * wide * (b === 0 ? 1 : b === 1 ? 0.93 : 0.965 + 0.05 * Math.sin(a * 9 + this.t * 2));
        this.lift(S.pts[i].copy(at).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), 0.1);
        S.wid[i] = b === 0 ? 0.26 : 0.11;
        // (Whole, it closes on itself; still being drawn, its head is brightest.)
        S.str[i] = k * (drawn >= 0.995 ? 1 : Math.min(1, f * 6) * (0.45 + 0.55 * f ** 3)) * (b === 0 ? 1 : 0.7);
      }
      S.ribbon(n, seed + b * 0.31, true);
    }
  }

  /** Threads climbing round someone, `k` 0..1. */
  private climb(feet: THREE.Vector3, k: number, seed: number): void {
    if (k <= 0.01) return;
    const S = this.S, up = feet.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
    for (let s = 0; s < 3; s++) {
      const n = 26, top = 0.3 + 2.1 * k;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), h = f * top, a = this.t * 5 + seed * 7 + s * 2.094 + h * 2.6, r = (0.85 - 0.4 * k) * (1 - 0.45 * f);
        S.pts[i].copy(feet).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r).addScaledVector(up, h + 0.05);
        S.wid[i] = 0.1;
        S.str[i] = k * Math.max(0, Math.sin(f * 3.1416)) ** 0.7;
      }
      S.ribbon(n, seed + s * 0.21);
    }
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: StepCast[], jumps: StepJump[]): void {
    this.t += dt;
    this.counts.rings = this.counts.ways = 0;
    const S = this.S, cam = camera.position, light = lookColour(this.look.lightColour), core = lookColour(this.look.coreColour);
    const near = (x: THREE.Vector3): boolean => cam.distanceTo(x) < FAR_M;
    S.begin(camera, this.t);
    for (const c of casts) {
      const up = c.feet.clone().normalize();
      if (near(c.feet)) {
        this.ring(c.feet, smooth(0.15, 0.9, c.t), 1, 0.3);
        c.who.forEach((x, i) => this.climb(x, smooth(1.2, 0.15, c.left), i * 0.37));
        // Sparks lifting off the ground inside the ring.
        if (Math.random() < dt * 46 * smooth(0.4, 1.4, c.t)) {
          const x = c.feet.clone().add(new THREE.Vector3(rnd(1), rnd(1), rnd(1)).cross(up).setLength(Math.sqrt(Math.random()) * this.ringM));
          this.spawn(this.lift(x, 0.1), up.clone().multiplyScalar(1.6 + Math.random() * 1.6), 0.9, 0.035, 0, light.clone().multiplyScalar(1.8), 0.4, 0);
        }
      }
      if (near(c.to)) this.ring(c.to, smooth(0.6, 1.5, c.t), 0.75, 0.7);
    }
    for (const j of jumps) {
      const out = 1 - smooth(0.05, 0.5, j.t), end = j.t - this.fly;
      if (this.ringM && near(j.from)) this.ring(j.from, 1, out, 0.3, 1 - 0.75 * smooth(0, 0.5, j.t)); // (it closes in where they stood)
      if (this.ringM && near(j.to)) this.ring(j.to, 1, end < 0 ? 0.75 : 1 - smooth(0.1, 1.1, end), 0.7, 1 + 0.18 * smooth(0, 0.5, end));
      // The streaks: up, over and down.
      const head = j.t / this.fly, tail = head - TAIL;
      const mid = new THREE.Vector3();
      if (this.sky && j.ways.length) { for (const w of j.ways) mid.add(w.b); mid.divideScalar(j.ways.length); }
      if (tail < 1) j.ways.forEach((w, q) => {
        this.counts.ways++;
        const d = w.a.distanceTo(w.b), high = Math.min(16, 3 + d * 0.22), n = 40, own = (q * 0.618) % 1, own2 = (q * 0.7549) % 1, // (they set out one after another and land together)
           wide = this.sky ? 0.3 + 0.25 * own : 0.42;
        if (this.sky && !near(w.b) && !near(w.a)) return;
        for (let i = 0; i < n; i++) {
          const f0 = Math.min(1, Math.max(0, tail + (head - tail) * (i / (n - 1)))), f = this.sky ? f0 ** (1 + 0.45 * own2) : f0, g = this.sky ? (f < 0.5 ? 0 : 1) : f, p = S.pts[i].copy(w.a).lerp(w.b, g);
          const la = w.a.length(), lb = w.b.length();
          // (Torn away by a Last Gathering: up into the sky where they stood, gone, and down out of its eye, fanning out to their places.)
          let up = high * 4 * f * (1 - f), seen = 1;
          if (this.sky) {
            const u = f < 0.5 ? f * 2 : 0, q2 = f < 0.5 ? 0 : f * 2 - 1;
            up = this.sky * (f < 0.5 ? 1.25 * u ** 1.5 : 1 - q2 ** 1.45);
            seen = f < 0.5 ? 1 - smooth(0.7, 0.96, u) : smooth(0.03, 0.16, q2);
            if (f >= 0.5) p.lerp(mid, 0.93 * (1 - q2) ** 1.15);
          }
          const l = p.length();
          p.multiplyScalar((la + (lb - la) * g + 1 + up) / l);
          // (Its head round, not cut square.)
          const e = i / (n - 1), h = Math.max(0, (e - 0.82) / 0.18);
          S.wid[i] = wide * (0.25 + 0.75 * e) * Math.sqrt(Math.max(0, 1 - h * h));
          S.str[i] = Math.min(1, (i / (n - 1)) * 1.6) * (1 - smooth(1, 1 + TAIL, head) * 0.6) * seen;
        }
        S.ribbon(n, q * 0.173);
        // A comet sheds sparks.
        if (this.sky && head < 1 && near(S.pts[n - 1]) && Math.random() < dt * 30) this.spawn(S.pts[n - 1].clone(), new THREE.Vector3(rnd(1.4), rnd(1.4), rnd(1.4)), 0.7 + Math.random() * 0.6, 0.05, 0, core.clone().multiplyScalar(2), 0.8, -2);
      });
      // Coming down: a splash of light round each.
      if (end >= 0 && end - dt < 0) for (const w of j.ways) {
        if (!near(w.b)) continue;
        const up = w.b.clone().normalize();
        for (let i = 0; i < 12; i++) {
          const v = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).cross(up).setLength(1.5 + Math.random() * 2.2).addScaledVector(up, 1 + Math.random() * 2);
          this.spawn(w.b.clone().addScaledVector(up, 0.3 + Math.random()), v, 0.5 + Math.random() * 0.4, 0.04, 0, (i % 3 ? light : core).clone().multiplyScalar(2), 1.5, -4);
        }
      }
      // And a few threads run off them as they stand solid again.
      if (end > 0 && end < 0.9 && near(j.to)) j.ways.forEach((w, q) => this.climb(w.b, 0.8 * (1 - smooth(0, 0.9, end)), q * 0.37));
    }
    S.end();
  }
}
