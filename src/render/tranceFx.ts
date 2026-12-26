/**
 * Trance Song's look (step 162): a song you can see. While she draws breath, fine strands of violet light wind up from
 * the ground round her; as she sings, five of them, side by side like strings, stream from her lifted hand and weave
 * over and under each other all the way to the target. There they burst apart into slow ripples running out over the
 * grass, and a strand settles round each enemy it takes: it winds about their head and shoulders as they sway, stays on
 * them while they fight for her, thins as the song fades and at last uncoils upward and is gone.
 *
 * All of it is one mesh of ribbons, built afresh each frame: a bright thin core in a soft glow, with beats of light
 * running along it. Strands face the camera; ripples lie on the ground. Every number and colour is in TRANCE_LOOK
 * (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { TRANCE_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { R } from './terrainMath';

/** A cast under way: key, her palm (null: not drawn), her feet, the target, seconds into it, and the flight 0..1 (0: not yet sung). */
export interface TranceCast { key: number; palm: THREE.Vector3 | null; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** Where it landed: id, centre, radius (m), seconds since. */
export interface TranceLand { id: number; at: THREE.Vector3; r: number; t: number }
/** Someone in the trance: feet, their speed along the ground (m/s), seconds since it took them, seconds left. */
export interface TranceOne { id: number; feet: THREE.Vector3; vel: THREE.Vector3; t: number; left: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

/** Points in all ribbons together. */
const CAP = 9000;
const FAR_M = 240;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

interface Coil { seed: number; seen: number; feet: THREE.Vector3; t: number; over: number; k: number }
interface Loose { from: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; up: THREE.Vector3; r: number; t: number; life: number; seed: number }

export class TranceFx {
  readonly group = new THREE.Group();
  /** For the tools: what was drawn last frame. */
  readonly counts = { points: 0, tranced: 0 };
  private readonly S: Strands;
  private readonly coils = new Map<number, Coil>();
  private readonly lands = new Map<number, number>();
  private readonly loose: Loose[] = [];
  private frame = 0;
  private t = 0;
  private readonly cam = new THREE.Vector3();
  private readonly pts: THREE.Vector3[];
  private readonly wid: Float32Array;
  private readonly str: Float32Array;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'trance-song';
    this.S = new Strands('trance-song', { core: lookColour(TRANCE_LOOK.coreColour), glow: lookColour(TRANCE_LOOK.glowColour), deep: lookColour(TRANCE_LOOK.deepColour), coreK: this.num('core'), glowK: this.num('glow') }, CAP);
    this.pts = this.S.pts;
    this.wid = this.S.wid;
    this.str = this.S.str;
    this.group.add(this.S.mesh);
  }

  private num(k: string): number {
    return lookNum(TRANCE_LOOK, k);
  }

  private onGround(x: THREE.Vector3, lift: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + lift);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: TranceCast[], lands: TranceLand[], people: TranceOne[]): void {
    this.frame++;
    this.t += dt;
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.S.begin(camera, this.t);
    const cam = this.cam, mote = lookColour(TRANCE_LOOK.glowColour);

    // ---- the cast
    for (const c of casts) {
      if (cam.distanceTo(c.feet) > FAR_M) continue;
      const up = c.feet.clone().normalize();
      const e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1);
      const palm = c.palm ?? c.feet.clone().addScaledVector(up, 1.5);
      if (c.k <= 0) {
        // Drawing breath: strands wind up round her from the ground and in to her hand.
        const on = smooth(0.1, 0.5, c.t);
        for (let s = 0; s < 3; s++) {
          const n = 30, turn = this.t * 2.2 + (s * 6.283) / 3;
          for (let i = 0; i < n; i++) {
            const f = i / (n - 1), a = turn + f * 5, r = (0.95 - 0.45 * f) * (1 - smooth(0.75, 1, f) * 0.9);
            const p = this.pts[i].copy(c.feet).addScaledVector(up, 0.12 + f * 1.45).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
            p.lerp(palm, smooth(0.6, 1, f));
            this.wid[i] = 0.09 + 0.12 * Math.sin(f * 3.14);
            this.str[i] = 0.75 * on * smooth(0, 0.3, f) * smooth(f - 0.25, f + 0.05, on * 1.1);
          }
          this.S.ribbon(n, s * 0.31 + 0.1);
        }
        continue;
      }
      // The song: five strands side by side, weaving; the head runs ahead, the tail lets go of her hand.
      const far = palm.distanceTo(c.to), head = Math.min(1, c.k), tail = Math.max(0, c.k * 1.35 - 0.62);
      const n = 72, strands = 5;
      const aim = c.to.clone().addScaledVector(c.to.clone().normalize(), 1.1);
      for (let s = 0; s < strands; s++) {
        const q = s - (strands - 1) / 2;
        for (let i = 0; i < n; i++) {
          const f = tail + (head - tail) * (i / (n - 1)), along = f * far;
          const open = smooth(0, 0.18, f) * (0.65 + 0.35 * Math.sin(f * 3.14)) * this.num('weave');
          const ph = along * 0.62 - this.t * 5.5;
          const p = this.pts[i].copy(palm).lerp(aim, f);
          // (Up over the ground between, in a low arc.)
          const l = p.length(), floor = R + this.ground(p.x / l, p.y / l, p.z / l) + 1.1 * smooth(0, 0.1, f);
          p.setLength(Math.max(l, floor) + Math.sin(f * 3.14) * far * 0.07);
          p.addScaledVector(up, open * (0.62 * Math.sin(ph + s * 1.26) + 0.2 * q * Math.sin(ph * 0.43)));
          p.addScaledVector(e2, open * (0.85 * Math.sin(ph * 0.71 + s * 2.1) + 0.42 * q));
          const e = i / (n - 1);
          this.wid[i] = this.num('strand') * (0.75 + 0.35 * Math.sin(along * 0.9 + s));
          this.str[i] = 0.95 * smooth(0, 0.35, e) * (1 - smooth(0.93, 1, e) * 0.7);
        }
        this.S.ribbon(n, s * 0.217 + 0.05);
        if (Math.random() < dt * 26) {
          const p = this.pts[Math.floor(n * (0.3 + 0.7 * Math.random()))];
          this.spawn(p.clone(), new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)), 0.7, 0.03, 0, mote.clone().multiplyScalar(1.2), 1, 0.3);
        }
      }
    }

    // ---- where it lands: slow ripples over the grass, strands thrown up and outward
    for (const z of lands) {
      const near = cam.distanceTo(z.at) < FAR_M;
      const up = z.at.clone().normalize();
      const e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
      if (!this.lands.has(z.id) && near && z.t < 1) {
        const k = this.num('burst');
        for (let i = 0; i < k; i++) {
          const a = (i / k) * 6.283 + rnd(0.25);
          this.loose.push({ from: z.at.clone(), e1: e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)), e2: e2.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, -Math.sin(a)), up, r: z.r * (0.6 + 0.4 * Math.random()), t: -Math.random() * 0.15, life: 1.5 + Math.random() * 0.6, seed: Math.random() });
        }
      }
      this.lands.set(z.id, this.frame);
      if (!near) continue;
      for (let w = 0; w < 3; w++) {
        const t = z.t - w * 0.34, g = t / 1.35;
        if (g <= 0 || g >= 1) continue;
        const r = z.r * (1 - (1 - g) ** 2.2), n = 97;
        for (let i = 0; i < n; i++) {
          const a = (i / (n - 1)) * 6.283;
          const rr = r * (1 + 0.035 * Math.sin(a * 5 + w * 2 + t * 3) + 0.02 * Math.sin(a * 11 - t * 5));
          this.onGround(this.pts[i].copy(z.at).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.16);
          this.wid[i] = 0.5 + 1.1 * g;
          this.str[i] = this.num('ripple') * (1 - g) ** 1.3 * smooth(0, 0.12, g) * (1 - 0.22 * w) * (0.65 + 0.35 * Math.sin(a * 3 + w * 1.9 + t * 2));
        }
        // (Its ends are the same point, so it closes.)
        this.wid[n - 1] = this.wid[0];
        this.str[n - 1] = this.str[0];
        this.S.ribbon(n, w * 0.4 + 0.2, true);
      }
    }
    for (const [id, f] of this.lands) if (f !== this.frame) this.lands.delete(id);
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const L = this.loose[i];
      L.t += dt;
      const g = L.t / L.life;
      if (g >= 1) {
        this.loose.splice(i, 1);
        continue;
      }
      if (g <= 0) continue;
      // Each an arc of light that leaps out from the middle, curls over and sinks.
      const n = 26, head = 1 - (1 - g) ** 2.4, tail = Math.max(0, head - 0.42 * (1 - g * 0.5));
      for (let j = 0; j < n; j++) {
        const f = tail + (head - tail) * (j / (n - 1)), e = j / (n - 1);
        const p = this.pts[j].copy(L.from).addScaledVector(L.e1, f * L.r).addScaledVector(L.e2, Math.sin(f * 4.4 + L.seed * 6) * 0.9 * f);
        this.onGround(p, 0.25 + Math.sin(Math.min(1, f) * 3.0) * (1.1 + 1.2 * L.seed) + 0.8 * (1 - f));
        this.wid[j] = this.num('strand') * 0.8;
        this.str[j] = 0.85 * Math.sin(e * 3.14) * (1 - g) ** 0.8;
      }
      this.S.ribbon(n, L.seed);
    }

    // ---- everyone it holds: a strand winding round head and shoulders
    let tranced = 0;
    for (const p of people) {
      let S = this.coils.get(p.id);
      if (!S) this.coils.set(p.id, (S = { seed: Math.random(), seen: 0, feet: new THREE.Vector3(), t: 0, over: 0, k: 0 }));
      S.seen = this.frame;
      S.t = p.t;
      S.feet.copy(p.feet).addScaledVector(p.vel, -0.06);
      S.over = 0;
      // Comes down over them in a moment; thins over the last seconds.
      S.k = smooth(0.15, 0.7, p.t) * (0.3 + 0.7 * smooth(0, 5, p.left));
      tranced++;
      this.coil(S, p.t);
      if (Math.random() < dt * this.num('motes') && cam.distanceTo(p.feet) < 90) {
        const up = p.feet.clone().normalize();
        this.spawn(p.feet.clone().addScaledVector(up, 1.2 + Math.random() * 0.8).add(new THREE.Vector3(rnd(0.35), rnd(0.35), rnd(0.35))), up.multiplyScalar(0.35), 0.9, 0.022, 0, mote.clone().multiplyScalar(0.9), 0.5, 0.2);
      }
    }
    // Let go: it uncoils upward and is gone.
    for (const [id, S] of this.coils) if (S.seen !== this.frame) {
      S.over += dt;
      if (S.over > 0.9) this.coils.delete(id);
      else this.coil(S, S.t + S.over);
    }

    this.counts.points = this.S.n;
    this.counts.tranced = tranced;
    this.S.end();
  }

  /** The strand round one person (S.over: seconds since it let go). */
  private coil(S: Coil, t: number): void {
    const d = this.cam.distanceTo(S.feet);
    if (d > FAR_M) return;
    const go = Math.min(1, S.over / 0.9), k = S.k * (1 - go) * this.num('coil');
    if (k < 0.01) return;
    const up = S.feet.clone().normalize();
    const e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
    const drop = 1 - smooth(0.1, 0.9, t), n = d < 60 ? 40 : 22, strands = d < 90 ? 2 : 1;
    // Sees further away than its own width would: widened with distance.
    const w = this.num('coilStrand') * Math.max(1, d / 45);
    for (let s = 0; s < strands; s++) {
      const dir = s ? -1 : 1, turn = this.t * (1.9 - 0.5 * s) * dir + S.seed * 6.28 + s * 2.6;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), a = turn + dir * f * (s ? 6.8 : 8.6);
        const r = (s ? 0.44 : 0.36) + 0.07 * Math.sin(f * 7 + this.t * 1.3 + S.seed * 9) + drop * 0.7 + go * 0.5 * f;
        const h = (s ? 1.02 : 1.28) + f * (s ? 0.62 : 0.68) + 0.05 * Math.sin(a * 2 + this.t * 2) + drop * (1.2 + f) + go * (0.6 + 1.8 * f);
        this.pts[i].copy(S.feet).addScaledVector(up, h).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
        this.wid[i] = w * (0.5 + 0.5 * Math.sin(f * 3.14));
        this.str[i] = k * Math.sin(f * 3.14) ** 0.7 * (s ? 0.7 : 1);
      }
      this.S.ribbon(n, S.seed + s * 0.5);
    }
  }
}
