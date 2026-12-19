/**
 * Sea's Hunger's look (step 60, the coordinator's design). The sinking is the rules' ground morph, rolling out from
 * the middle; this adds what the eye needs to read it as the sea eating the land:
 * - as it lands, a ring of dust bursts up along the rim where the land tears away;
 * - each point that starts to fall breaks: soil and stones tumble in, dust rolls;
 * - each point of dry land that drops under the sea throws up foam and spray rushing in toward the middle;
 * - while it sinks and for a few seconds after, the new water churns: foam circling the bowl, a whirl that slows and
 *   fades as the sea settles.
 *
 * Every number and colour is in HUNGER_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { HUNGER_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A point of the bite as it moves: where it is now, toward the middle (unit), how far it falls (m). */
export interface HungerPoint { at: THREE.Vector3; inward: THREE.Vector3; fall: number }
/** A bite: id, centre (on the ground, m), radius of its water (m), seconds since it landed, seconds the sinking takes. */
export interface HungerNow { id: number; at: THREE.Vector3; r: number; t: number; last: number }

const SOIL0 = new THREE.Color(0.22, 0.17, 0.11);
const SOIL1 = new THREE.Color(0.32, 0.26, 0.18);
const DUST0 = new THREE.Color(0.42, 0.37, 0.3);
const DUST1 = new THREE.Color(0.56, 0.52, 0.45);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export class HungerFx {
  /** For the tools: bursts this frame. */
  bursts = 0;
  private readonly bites = new Map<number, { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; r: number; t: number; last: number; foamT: number; rim: boolean; seen: boolean }>();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
  ) {}

  private n(k: string): number {
    return lookNum(HUNGER_LOOK, k);
  }

  /** A point starts to fall: the land breaks there, soil and stones tumble toward the middle. */
  start(p: HungerPoint, cam: THREE.Vector3): void {
    if (cam.distanceTo(p.at) > 180) return;
    this.bursts++;
    const up = p.at.clone().normalize();
    const big = Math.min(1, p.fall / 4);
    for (let k = 0; k < this.n('rockBits') * (0.3 + big); k++)
      this.fire.cloud(p.at.clone().add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), p.inward.clone().multiplyScalar(0.6 + Math.random() * 1.2).add(new THREE.Vector3(rnd(0.8), rnd(0.8), rnd(0.8))).addScaledVector(up, 0.8 + Math.random() * 1.6), 0.07 + Math.random() * 0.08, 0, 1.1, SOIL0, SOIL1, -9.8, 0.15);
    if (Math.random() < 0.5) this.fire.cloud(p.at.clone().addScaledVector(up, 0.3), new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)).addScaledVector(up, 0.3), 0.8, 1.2, 2.4, DUST0, DUST1, 0.08, 1);
  }

  /** Dry land drops under the sea at this point: foam and spray rush in over it toward the middle. */
  flood(p: HungerPoint, cam: THREE.Vector3): void {
    if (cam.distanceTo(p.at) > 180) return;
    this.bursts++;
    const up = p.at.clone().normalize();
    const water = lookColour(HUNGER_LOOK.waterColour), foam = lookColour(HUNGER_LOOK.foamColour);
    const at = p.at.clone().normalize().multiplyScalar(R + 0.1);
    for (let k = 0; k < this.n('sprayBits'); k++)
      this.fire.cloud(at.clone().add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), p.inward.clone().multiplyScalar(2 + Math.random() * 3).addScaledVector(up, 1 + Math.random() * 2.5), 0.25, 0.9, 1.0, foam, water, -6, 0.5);
    this.fire.cloud(at.clone().addScaledVector(up, 0.05), p.inward.clone().multiplyScalar(1.5), 0.9, 1.4, 2.2, foam, water, 0, 1.2);
  }

  /** Each frame: the rim tearing as each bite lands, then its water churning, a whirl that slows as the sea settles. */
  update(dt: number, cam: THREE.Vector3, now: HungerNow[], fireSrc: FireSource[]): void {
    for (const B of this.bites.values()) B.seen = false;
    for (const q of now) {
      let B = this.bites.get(q.id);
      if (!B) {
        const up = q.at.clone().normalize();
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        B = { at: q.at.clone(), up, e1, e2, r: q.r, t: q.t, last: q.last, foamT: 0, rim: false, seen: true };
        this.bites.set(q.id, B);
      }
      B.t = q.t;
      B.last = q.last;
      B.seen = true;
    }
    const water = lookColour(HUNGER_LOOK.waterColour), foam = lookColour(HUNGER_LOOK.foamColour), glow = lookColour(HUNGER_LOOK.glowColour);
    const churn = this.n('churn');
    for (const [id, B] of this.bites) {
      // The rules let it go when the ground is done: carry its clock on for the churning water.
      if (!B.seen) B.t += dt;
      if (B.t > B.last + churn) {
        this.bites.delete(id);
        continue;
      }
      const d = cam.distanceTo(B.at);
      if (d > 260) continue;
      const ring = (rr: number, lift: number): THREE.Vector3 => {
        const a = Math.random() * Math.PI * 2;
        const p = B.at.clone().addScaledVector(B.e1, Math.cos(a) * rr).addScaledVector(B.e2, Math.sin(a) * rr).normalize();
        return p.multiplyScalar(R + lift);
      };
      if (!B.rim) {
        // The rim tears: a ring of dust and a sea-blue flash of spirit light sinking into the ground.
        B.rim = true;
        const n = Math.round(this.n('rimPuffs') * (d < 140 ? 1 : 0.5));
        for (let k = 0; k < n; k++) {
          const p = ring(B.r * (0.95 + Math.random() * 0.15), 0);
          const dir = p.clone().normalize();
          p.copy(dir.multiplyScalar(R)).addScaledVector(dir, Math.max(0.2, 0));
          this.fire.cloud(p, B.up.clone().multiplyScalar(0.6 + Math.random() * 0.8), 0.9, 1.5, 2.8, DUST0, DUST1, 0.08, 1);
        }
        for (let k = 0; k < 80; k++) {
          const a = (k / 80) * Math.PI * 2;
          const p = B.at.clone().addScaledVector(B.e1, Math.cos(a) * B.r).addScaledVector(B.e2, Math.sin(a) * B.r).normalize().multiplyScalar(R + 1.5);
          this.spawn(p, B.up.clone().multiplyScalar(-1.2), 0.9, 0.18, -0.1, glow.clone().multiplyScalar(this.n('rimGlow')), 1.5, 0);
        }
      }
      // The new water churns: foam circling the bowl, fastest while it sinks, slowing as the sea settles.
      const w = smooth(0.4, 1.2, B.t) * (1 - smooth(B.last, B.last + churn, B.t));
      B.foamT += dt * this.n('foamRate') * w * (d < 140 ? 1 : 0.4);
      while (B.foamT > 1) {
        B.foamT -= 1;
        const rr = B.r * (0.2 + Math.random() * 0.75);
        const p = ring(rr, 0.08);
        const off = p.clone().sub(B.at);
        const tang = new THREE.Vector3().crossVectors(B.up, off).normalize();
        const spin = this.n('spin') * (B.t < B.last ? 1 : 1 - smooth(B.last, B.last + churn, B.t));
        this.fire.cloud(p, tang.multiplyScalar(spin * (0.6 + 0.4 * rr / B.r)).addScaledVector(off.normalize(), -0.3), 0.5 + Math.random() * 0.5, 0.5, 1.6, foam, water, 0, 0.3);
      }
      const s = this.n('light') * smooth(0, 0.3, B.t) * (1 - smooth(B.last * 0.5, B.last + 1, B.t));
      if (s > 0.05) {
        const c = B.at.clone().normalize().multiplyScalar(R + 2);
        fireSrc.push({ x: c.x, y: c.y, z: c.z, r: glow.r * s, g: glow.g * s, b: glow.b * s, range: B.r + 6, flicker: 0, seed: id * 0.37 });
      }
    }
  }
}
