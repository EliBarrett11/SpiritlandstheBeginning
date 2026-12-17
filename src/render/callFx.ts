/**
 * Call of Kin's look (step 28, the coordinator's design with Elliott's changes: a long-range orb, Wanderers only).
 * The orb: a slow golden spirit orb with a warm white heart and a soft halo, soft threads of light wound round it and
 * a lingering trail, drifting in a gentle arc from her hand to the target. The bloom: a warm flash where it lands and
 * a gentle golden wave rippling out over the ground to the call's edge. The called: each Wanderer the wave touches
 * kneels (kin.ts) in a soft column of light, golden spirit threads drifting from it to her; as it turns (takes her
 * colours) a warm flash and a shimmer of motes hide the change, and it rises and walks to her side.
 *
 * Every number and colour is in CALL_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import { CALL_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireSource } from './fireLight';

/** An orb in flight (id; from her hand; to the target on the ground; 0..1 of its flight). */
export interface CallOrb { id: number; from: THREE.Vector3; to: THREE.Vector3; k: number }
/** One being called (id; its feet; her (staff bead or feet), or null; seconds since called; turned: joined now). */
export interface Called { id: number; feet: THREE.Vector3; her: THREE.Vector3 | null; t: number; turned: boolean }

interface Wave { at: THREE.Vector3; up: THREE.Vector3; r: number; t: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class CallFx {
  private readonly last = new Map<number, { at: THREE.Vector3; up: THREE.Vector3 }>();
  private readonly waves: Wave[] = [];
  private readonly turned = new Set<number>();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    /** The radius of the call's wave (m). */
    private readonly radius: number,
  ) {}

  /** Where the orb is at k of its flight: along the great circle, lifted in a gentle arc. */
  static orbAt(from: THREE.Vector3, to: THREE.Vector3, k: number, out: THREE.Vector3): THREE.Vector3 {
    const L = CALL_LOOK;
    const d = from.distanceTo(to);
    const h = Math.min(lookNum(L, 'arcMax'), d * lookNum(L, 'arc'));
    const e = k * k * (3 - 2 * k) * 0.25 + k * 0.75; // a soft start and settle
    out.copy(from).lerp(to, e);
    const up = out.clone().normalize();
    const len = from.length() + (to.length() - from.length()) * e;
    return out.setLength(len).addScaledVector(up, 4 * h * e * (1 - e));
  }

  update(dt: number, orbs: CallOrb[], called: Called[], fireSrc: FireSource[]): void {
    const L = CALL_LOOK;
    const gold = lookColour(L.goldColour), warm = lookColour(L.warmColour), deep = lookColour(L.deepColour);
    const now = new Set<number>();
    // The orbs.
    for (const o of orbs) {
      now.add(o.id);
      const p = CallFx.orbAt(o.from, o.to, o.k, this.v).clone();
      const up = p.clone().normalize();
      const prev = this.last.get(o.id);
      const dir = prev ? p.clone().sub(prev.at) : new THREE.Vector3();
      this.last.set(o.id, { at: o.to.clone(), up: o.to.clone().normalize() });
      const breathe = 1 + 0.12 * Math.sin(performance.now() / 160 + o.id);
      // Heart and halo (a fresh glow each frame, gone the next).
      this.spawn(p, new THREE.Vector3(), Math.max(0.035, dt * 1.6), lookNum(L, 'orbSize') * breathe, 0, warm.clone().multiplyScalar(3.2), 0);
      this.spawn(p, new THREE.Vector3(), Math.max(0.035, dt * 1.6), lookNum(L, 'haloSize') * breathe, 0, gold.clone().multiplyScalar(0.55), 0);
      // Soft threads wound round it, each leaving a short ribbon of motes.
      const n = lookNum(L, 'threads'), tr = lookNum(L, 'threadRadius');
      const fwd = dir.lengthSq() > 1e-8 ? dir.clone().normalize() : new THREE.Vector3(1, 0, 0).cross(up).normalize();
      const s1 = new THREE.Vector3().crossVectors(fwd, up).normalize(), s2 = new THREE.Vector3().crossVectors(s1, fwd).normalize();
      const tt = performance.now() / 1000;
      for (let i = 0; i < n; i++) {
        const a = tt * (2.2 + 0.4 * i) + (i * Math.PI * 2) / n;
        const rr = tr * (0.8 + 0.2 * Math.sin(tt * 3 + i));
        const q = p.clone().addScaledVector(s1, Math.cos(a) * rr).addScaledVector(s2, Math.sin(a) * rr);
        const m = Math.max(1, Math.ceil(dt * 90));
        for (let j = 0; j < m; j++) this.spawn(q, new THREE.Vector3(rnd(0.05), rnd(0.05), rnd(0.05)), 0.55, 0.035, -0.02, (i % 2 ? gold : warm).clone().multiplyScalar(1.6), 0, 0);
      }
      // The trail: motes that linger and sink a little behind it.
      const m = Math.ceil(dt * lookNum(L, 'trailRate'));
      for (let j = 0; j < m; j++) {
        const q = p.clone().add(new THREE.Vector3(rnd(0.25), rnd(0.25), rnd(0.25)));
        this.spawn(q, up.clone().multiplyScalar(-0.15).add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), lookNum(L, 'trailLife') * (0.6 + Math.random() * 0.6), 0.05, -0.03, (Math.random() < 0.3 ? deep : gold).clone().multiplyScalar(1.3), 0.5, 0);
      }
      const li = lookNum(L, 'orbLight');
      fireSrc.push({ x: p.x, y: p.y, z: p.z, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: 14, flicker: 0.1, seed: 9100 + (o.id & 63) });
    }
    // An orb gone: it landed. The bloom and the wave.
    for (const [id, l] of this.last) {
      if (now.has(id)) continue;
      this.last.delete(id);
      const at = l.at.clone().setLength(l.at.length() + 0.15);
      this.spawn(at.clone().addScaledVector(l.up, 0.6), new THREE.Vector3(), 0.35, lookNum(L, 'bloom'), 3, warm.clone().multiplyScalar(4), 0);
      for (let k = 0; k < 60; k++) {
        const v = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(2 + Math.random() * 3).addScaledVector(l.up, 1.5);
        this.spawn(at.clone().addScaledVector(l.up, 0.6), v, 0.8 + Math.random() * 0.6, 0.05, 0, gold.clone().multiplyScalar(2.2), 2, -0.5);
      }
      this.waves.push({ at, up: l.up.clone(), r: 0, t: 0 });
    }
    for (let k = 0; k < this.waves.length; k++) {
      const wv = this.waves[k];
      wv.t += dt;
      const T = lookNum(L, 'waveTime');
      const e = Math.min(1, wv.t / T);
      const r = this.radius * (1 - (1 - e) * (1 - e));
      const fade = wv.t < T ? 1 : Math.max(0, 1 - (wv.t - T) / 0.6);
      if (fade <= 0) { this.waves.splice(k--, 1); continue; }
      const t1 = new THREE.Vector3(0, 1, 0).cross(wv.up);
      if (t1.lengthSq() < 0.1) t1.set(1, 0, 0).cross(wv.up);
      t1.normalize();
      const t2 = new THREE.Vector3().crossVectors(wv.up, t1);
      const n = Math.ceil(dt * lookNum(L, 'waveRate') * fade * (0.4 + 0.6 * r / this.radius));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, rr = r * (0.94 + Math.random() * 0.08);
        const q = this.v.copy(wv.at).addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr);
        q.setLength(R + Math.max(0, this.ground(q.x, q.y, q.z)) + 0.12);
        const out = this.w.copy(t1).multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
        this.spawn(q.clone(), out.clone().multiplyScalar(1.2).addScaledVector(wv.up, 0.3 + Math.random() * 0.5), 0.5 + Math.random() * 0.4, 0.06, 0.05, (Math.random() < 0.3 ? warm : gold).clone().multiplyScalar(1.5 * fade), 0.6, 0);
      }
      const li = lookNum(L, 'bloomLight') * fade * (1 - 0.6 * e);
      fireSrc.push({ x: wv.at.x + wv.up.x * 1.5, y: wv.at.y + wv.up.y * 1.5, z: wv.at.z + wv.up.z * 1.5, r: gold.r * li, g: gold.g * li, b: gold.b * li, range: this.radius * 1.6 + 6, flicker: 0.05, seed: 9200 + (k & 63) });
    }
    // The called: a soft column of light; threads drifting to her; a warm flash as each turns.
    for (const c of called) {
      const up = c.feet.clone().normalize();
      const H = lookNum(L, 'columnHeight');
      if (!c.turned) {
        const n = Math.ceil(dt * lookNum(L, 'columnRate'));
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, rr = 0.35 + Math.random() * 0.2;
          const t1 = new THREE.Vector3(1, 0, 0).cross(up).normalize(), t2 = up.clone().cross(t1);
          const q = c.feet.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).addScaledVector(up, Math.random() * H * 0.4);
          this.spawn(q, up.clone().multiplyScalar(0.9 + Math.random() * 0.6), 1.4, 0.05, 0.02, gold.clone().multiplyScalar(1.4), 0.2, 0);
        }
        this.spawn(c.feet.clone().addScaledVector(up, H * 0.45), new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.9, 0, gold.clone().multiplyScalar(0.28), 0);
        if (c.her && Math.random() < dt * lookNum(L, 'threadRate')) {
          // A wisp from its chest, drifting toward her (about two seconds' way), curving up.
          const from = c.feet.clone().addScaledVector(up, 1.0);
          const to = c.her.clone();
          const v = to.sub(from).multiplyScalar(1 / 2.2).addScaledVector(up, 0.6);
          this.spawn(from, v, 2.0, 0.045, 0.01, (Math.random() < 0.5 ? gold : warm).clone().multiplyScalar(1.6), 0, 0.2);
        }
      } else if (!this.turned.has(c.id)) {
        this.turned.add(c.id);
        const mid = c.feet.clone().addScaledVector(up, 0.9);
        this.spawn(mid, new THREE.Vector3(), 0.3, lookNum(L, 'turnFlash'), 2, warm.clone().multiplyScalar(3.5), 0);
        for (let k = 0; k < 40; k++) {
          const q = c.feet.clone().addScaledVector(up, Math.random() * 1.8).add(new THREE.Vector3(rnd(0.35), rnd(0.35), rnd(0.35)));
          this.spawn(q, up.clone().multiplyScalar(0.8 + Math.random()).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), 0.9 + Math.random() * 0.5, 0.045, 0, (Math.random() < 0.5 ? gold : warm).clone().multiplyScalar(2), 1, 0);
        }
        fireSrc.push({ x: mid.x, y: mid.y, z: mid.z, r: warm.r * 30, g: warm.g * 30, b: warm.b * 30, range: 8, flicker: 0, seed: 9300 + (c.id & 63) });
      }
    }
    // Forget turns long done.
    if (this.turned.size > 200) this.turned.clear();
  }

  /** For tools: orbs and waves live. */
  get counts(): { orbs: number; waves: number } {
    return { orbs: this.last.size, waves: this.waves.length };
  }
}
