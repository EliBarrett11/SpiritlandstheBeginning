/**
 * Trance Song's look (step 160): a song you can see. While she draws breath, fine strands of violet light wind up from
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
import * as tsl from 'three/tsl';
import { TRANCE_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, exp, float, mix, sin, uniform, varying, vec3 } = tsl as any;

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
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  /** Across (-1..1), strength, metres along, seed. */
  private readonly inf: THREE.BufferAttribute;
  private readonly idx: THREE.BufferAttribute;
  private readonly mesh: THREE.Mesh;
  private readonly uT = uniform(0);
  private readonly coils = new Map<number, Coil>();
  private readonly lands = new Map<number, number>();
  private readonly loose: Loose[] = [];
  private frame = 0;
  private n = 0;
  private ni = 0;
  private t = 0;
  private readonly cam = new THREE.Vector3();
  // One ribbon being built: points, half widths, strengths.
  private readonly pts: THREE.Vector3[] = Array.from({ length: 128 }, () => new THREE.Vector3());
  private readonly wid = new Float32Array(128);
  private readonly str = new Float32Array(128);

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'trance-song';
    this.pos = new THREE.BufferAttribute(new Float32Array(CAP * 2 * 3), 3);
    this.inf = new THREE.BufferAttribute(new Float32Array(CAP * 2 * 4), 4);
    this.idx = new THREE.BufferAttribute(new Uint32Array(CAP * 6), 1);
    for (const a of [this.pos, this.inf, this.idx]) a.setUsage(THREE.DynamicDrawUsage);
    this.geom.setAttribute('position', this.pos);
    this.geom.setAttribute('tI', this.inf);
    this.geom.setIndex(this.idx);
    this.geom.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geom, this.material());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.name = 'trance-song';
    this.group.add(this.mesh);
  }

  private material(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const I: N = varying(attribute('tI', 'vec4'));
    const x: N = I.x.abs();
    const core: N = exp(x.mul(x).mul(-90)), halo: N = x.mul(x).oneMinus().max(0).pow(2.2);
    // Beats of light running along it, no two strands together.
    const beat: N = sin(I.z.mul(2.6).sub(this.uT.mul(7)).add(I.w.mul(40))).mul(0.5).add(0.5);
    const beat2: N = sin(I.z.mul(6.1).sub(this.uT.mul(11)).add(I.w.mul(91))).mul(0.5).add(0.5);
    const b: N = beat.mul(beat).mul(0.7).add(beat2.mul(0.3));
    const c = lookColour(TRANCE_LOOK.coreColour), g = lookColour(TRANCE_LOOK.glowColour), d = lookColour(TRANCE_LOOK.deepColour);
    const glow: N = mix(vec3(d.r, d.g, d.b), vec3(g.r, g.g, g.b), b);
    m.colorNode = mix(glow.mul(lookNum(TRANCE_LOOK, 'glow')), vec3(c.r, c.g, c.b).mul(lookNum(TRANCE_LOOK, 'core')), core.mul(b.mul(0.75).add(0.1)));
    m.opacityNode = core.mul(b.mul(0.6).add(0.25)).add(halo.mul(b.mul(0.42).add(0.38))).mul(I.y).min(float(1));
    m.fog = true;
    m.name = 'trance-song';
    return m;
  }

  private num(k: string): number {
    return lookNum(TRANCE_LOOK, k);
  }

  private onGround(x: THREE.Vector3, lift: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + lift);
  }

  /** Writes the ribbon in pts[0..n): facing the camera, or (flat) lying on the ground. */
  private ribbon(n: number, seed: number, flat = false): void {
    if (n < 2 || this.n + n > CAP) return;
    const P = this.pos.array as Float32Array, I = this.inf.array as Float32Array, X = this.idx.array as Uint32Array;
    const tan = this.v1, side = this.v2, first = this.n;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      tan.copy(this.pts[Math.min(n - 1, i + 1)]).sub(this.pts[Math.max(0, i - 1)]);
      if (i) along += p.distanceTo(this.pts[i - 1]);
      if (flat) side.copy(p);
      else side.copy(this.cam).sub(p);
      side.cross(tan);
      const l = side.length();
      side.multiplyScalar(l > 1e-6 ? this.wid[i] / l : 0);
      const o = this.n * 6, q = this.n * 8;
      P[o] = p.x - side.x; P[o + 1] = p.y - side.y; P[o + 2] = p.z - side.z;
      P[o + 3] = p.x + side.x; P[o + 4] = p.y + side.y; P[o + 5] = p.z + side.z;
      I[q] = -1; I[q + 4] = 1;
      I[q + 1] = I[q + 5] = this.str[i];
      I[q + 2] = I[q + 6] = along;
      I[q + 3] = I[q + 7] = seed;
      this.n++;
      if (i) {
        const a = (first + i - 1) * 2;
        X[this.ni++] = a; X[this.ni++] = a + 1; X[this.ni++] = a + 2;
        X[this.ni++] = a + 2; X[this.ni++] = a + 1; X[this.ni++] = a + 3;
      }
    }
  }
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: TranceCast[], lands: TranceLand[], people: TranceOne[]): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t;
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.n = this.ni = 0;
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
          this.ribbon(n, s * 0.31 + 0.1);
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
        this.ribbon(n, s * 0.217 + 0.05);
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
        this.ribbon(n, w * 0.4 + 0.2, true);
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
      this.ribbon(n, L.seed);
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

    this.counts.points = this.n;
    this.counts.tranced = tranced;
    this.geom.setDrawRange(0, this.ni);
    this.mesh.visible = this.ni > 0;
    if (this.ni) for (const [a, k] of [[this.pos, this.n * 6], [this.inf, this.n * 8], [this.idx, this.ni]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, k);
      a.needsUpdate = true;
    }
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
      this.ribbon(n, S.seed + s * 0.5);
    }
  }
}
