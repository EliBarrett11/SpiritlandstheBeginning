/**
 * Wasting Fever's look (step 59, the coordinator's design, Elliott's OK). She blows across her cupped palm (caller.ts):
 * a small sickly yellow-green cloud leaves it and rolls on a low arc to the target, growing as it goes; it lands in a
 * slow billow that fills the 10 m and hangs there low and murky while the rules' cloud lasts, faint spores glinting
 * in it, then thins away. The sick cough now and then: a little puff from the mouth, three coughs to a fit (their
 * crowd clip, 'cough', plays when they stand).
 *
 * All smoke through FireFx.cloud (not additive: murky), spores through the additive spawn. Every number and colour
 * is in FEVER_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { FEVER_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A cast under way: key (one per cast), her palm at the blow (null until she blows), the target, flight 0..1. */
export interface FeverFlight { key: number; palm: THREE.Vector3 | null; to: THREE.Vector3; k: number }
/** A cloud the rules have hanging: id, centre, radius (m), seconds since it landed, seconds left. */
export interface FeverCloud { id: number; at: THREE.Vector3; r: number; t: number; left: number }
/** A sick person: id, the head (m, world), which way they face (unit), the sickness's strength 0..1. */
export interface FeverSick { id: number; head: THREE.Vector3; face: THREE.Vector3; pow: number }

const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class FeverFx {
  readonly group = new THREE.Group();
  /** For the tools: puffs made last frame. */
  readonly counts = { puffs: 0 };
  private readonly flights = new Map<number, { from: THREE.Vector3; to: THREE.Vector3; k: number; puffT: number; seen: number }>();
  private readonly clouds = new Map<number, { up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; fillT: number; sporeT: number; burst: boolean; seen: number }>();
  private readonly coughs = new Map<number, { next: number; left: number; gap: number; seen: number }>();
  private frame = 0;
  private time = 0;
  private readonly cam = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'wasting-fever';
  }

  private n(k: string): number {
    return lookNum(FEVER_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, flights: FeverFlight[], clouds: FeverCloud[], sick: FeverSick[], fireSrc: FireSource[]): void {
    this.frame++;
    this.time += dt;
    this.cam.copy(camera.position);
    let puffs = 0;
    const c0 = lookColour(FEVER_LOOK.cloudColour), c1 = lookColour(FEVER_LOOK.cloudColour1);
    const spore = lookColour(FEVER_LOOK.sporeColour).clone().multiplyScalar(lookNum(FEVER_LOOK, 'sporeGlow'));
    // ---- the blown cloud: from her palm on a low arc to the target, growing as it goes
    for (const f of flights) {
      let F = this.flights.get(f.key);
      if (!F) {
        if (!f.palm) continue;
        F = { from: f.palm.clone(), to: this.onGround(f.to, 0.8, new THREE.Vector3()), k: f.k, puffT: 0, seen: this.frame };
        this.flights.set(f.key, F);
      }
      F.k = f.k;
      F.seen = this.frame;
    }
    for (const [key, F] of this.flights) {
      if (F.seen !== this.frame) {
        // The rules' cast is over: the cloud has landed (its billow is the cloud's burst).
        this.flights.delete(key);
        continue;
      }
      if (this.cam.distanceTo(F.to) > 260) continue;
      const e = smooth(0, 1, F.k);
      const at = new THREE.Vector3().lerpVectors(F.from, F.to, e);
      const up = at.clone().normalize();
      at.addScaledVector(up, Math.sin(Math.PI * e) * this.n('flightArc'));
      const dir = F.to.clone().sub(F.from).normalize();
      const speed = F.from.distanceTo(F.to) / 0.9;
      F.puffT += dt * this.n('flightPuffs');
      while (F.puffT > 1) {
        F.puffT -= 1;
        const size = this.n('flightSize') * (1 + 3 * e);
        this.fire.cloud(at.clone().add(new THREE.Vector3(rnd(0.3 + e), rnd(0.3 + e), rnd(0.3 + e))), dir.clone().multiplyScalar(speed * 0.25).add(new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3))), size, this.n('flightGrow'), 1.2 + Math.random() * 0.6, c0, c1, 0.05, 1.2);
        puffs++;
        if (Math.random() < 0.4) this.spawn(at.clone().add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), dir.clone().multiplyScalar(speed * 0.3), 0.6, 0.02, 0, spore.clone(), 1, 0.05);
      }
    }
    // ---- the cloud over the target: a billow as it lands, then it hangs low and murky, spores glinting in it
    for (const q of clouds) {
      let C = this.clouds.get(q.id);
      if (!C) {
        const up = q.at.clone().normalize();
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        C = { up, e1, e2, fillT: 0, sporeT: 0, burst: false, seen: this.frame };
        this.clouds.set(q.id, C);
      }
      C.seen = this.frame;
      const d = this.cam.distanceTo(q.at);
      if (d > 260) continue;
      const inDisc = (lift: number, out: THREE.Vector3): THREE.Vector3 => {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * q.r * 0.9;
        out.copy(q.at).addScaledVector(C!.e1, Math.cos(a) * rr).addScaledVector(C!.e2, Math.sin(a) * rr);
        return this.onGround(out, lift, out);
      };
      // Slow swirl round the middle, outward a little.
      const swirl = (p: THREE.Vector3): THREE.Vector3 => {
        const off = p.clone().sub(q.at);
        return new THREE.Vector3().crossVectors(C!.up, off).normalize().multiplyScalar(this.n('swirl')).addScaledVector(off.normalize(), 0.12);
      };
      const low = this.n('low');
      if (!C.burst) {
        C.burst = true;
        const n = Math.round(this.n('burstPuffs') * (d < 140 ? 1 : 0.5));
        for (let k = 0; k < n; k++) {
          const p = inDisc(0.2 + Math.random() * low, new THREE.Vector3());
          const out = p.clone().sub(q.at);
          out.addScaledVector(C.up, -out.dot(C.up)).normalize();
          this.fire.cloud(p.clone().lerp(this.onGround(q.at, 0.6, new THREE.Vector3()), 0.6), out.multiplyScalar(2.2 + Math.random() * 1.6).addScaledVector(C.up, 0.3), this.n('puffSize') * 0.8, this.n('puffGrow') * 1.6, this.n('puffLife'), c0, c1, 0.02, 1.6);
          puffs++;
        }
      }
      // Fewer puffs as it nears its end; none past it (the last ones thin away on their own).
      const fade = smooth(0, 1.2, q.left);
      C.fillT += dt * this.n('fillPuffs') * fade * (d < 140 ? 1 : 0.5);
      while (C.fillT > 1) {
        C.fillT -= 1;
        const high = Math.random() < 0.25;
        const p = inDisc(high ? low + Math.random() * low : 0.15 + Math.random() * low * 0.7, new THREE.Vector3());
        this.fire.cloud(p, swirl(p), this.n('puffSize') * (0.7 + Math.random() * 0.6), this.n('puffGrow'), this.n('puffLife') * (0.8 + Math.random() * 0.4), c0, c1, high ? 0.03 : -0.01, 0.8);
        puffs++;
      }
      if (d < 120) {
        C.sporeT += dt * this.n('spores') * fade;
        while (C.sporeT > 1) {
          C.sporeT -= 1;
          const p = inDisc(0.3 + Math.random() * low * 1.5, new THREE.Vector3());
          this.spawn(p, swirl(p).multiplyScalar(0.6).addScaledVector(C.up, 0.05), 1.2 + Math.random(), 0.018, 0, spore.clone(), 0.5, 0.02);
        }
      }
      const s = this.n('light') * fade * smooth(0, 0.5, q.t);
      if (s > 0.05) {
        const c = this.onGround(q.at, 1.5, new THREE.Vector3());
        fireSrc.push({ x: c.x, y: c.y, z: c.z, r: c0.r * s, g: c0.g * s, b: c0.b * s * 0.5, range: q.r + 4, flicker: 0, seed: q.id * 0.7 });
      }
    }
    for (const [id, C] of this.clouds) if (C.seen !== this.frame) this.clouds.delete(id);
    // ---- the sick: a fit of three coughs now and then, each a little puff from the mouth
    const cc = lookColour(FEVER_LOOK.coughColour);
    // (Step 176: and a thin haze that clings to head and shoulders all the while; shared out when many are sick.)
    const haze = Math.min(this.n('hazeRate'), this.n('hazeMost') / Math.max(1, sick.length)) * dt;
    for (const p of sick) {
      let K = this.coughs.get(p.id);
      if (!K) {
        K = { next: this.time + Math.random() * this.n('coughEvery'), left: 0, gap: 0, seen: this.frame };
        this.coughs.set(p.id, K);
      }
      K.seen = this.frame;
      const d = this.cam.distanceTo(p.head);
      if (d < 130 && Math.random() < haze) {
        const up = p.head.clone().normalize(), s = this.n('hazeSize') * (0.7 + Math.random() * 0.6);
        const at = p.head.clone().add(new THREE.Vector3(rnd(0.24), rnd(0.24), rnd(0.24))).addScaledVector(up, -0.15 - Math.random() * 0.35);
        this.fire.cloud(at, up.clone().multiplyScalar(0.22 + Math.random() * 0.16).add(new THREE.Vector3(rnd(0.08), rnd(0.08), rnd(0.08))), s, s * 1.1, this.n('hazeLife') * (0.7 + Math.random() * 0.6), cc, c1, 0.04, 0.6);
        puffs++;
        if (d < 60 && Math.random() < 0.5) this.spawn(at.clone(), up.multiplyScalar(0.3), 0.9, 0.014, 0, spore.clone(), 0.5, 0.04);
      }
      if (this.time < K.next || d > 90) continue;
      if (K.left === 0) K.left = 3;
      const mouth = p.head.clone().addScaledVector(p.face, 0.12);
      const s = this.n('coughSize') * (0.6 + 0.4 * p.pow);
      for (let k = 0; k < 3; k++)
        this.fire.cloud(mouth.clone().add(new THREE.Vector3(rnd(0.03), rnd(0.03), rnd(0.03))), p.face.clone().multiplyScalar(0.9 + Math.random() * 0.5).add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), s, s * 2, this.n('coughLife'), cc, c1, 0.05, 2.5);
      puffs += 3;
      K.left--;
      K.next = this.time + (K.left > 0 ? 0.3 + Math.random() * 0.1 : this.n('coughEvery') * (0.7 + Math.random() * 0.6));
    }
    if (this.frame % 60 === 0) for (const [id, K] of this.coughs) if (K.seen !== this.frame) this.coughs.delete(id);
    this.counts.puffs = puffs;
  }
}
