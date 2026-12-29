/**
 * Spirit Bolt's look. Threads of light wind into her open palm; three spirit flames leap from it and weave round each
 * other to the target, their tails fraying to deep blue, fine sparks arcing between them. There they twist into one
 * point and go dark for an instant, then burst: jagged spikes of spirit fire, a thin front that bends the air and
 * flattens the grass, clods and torn turf thrown out, dust rolling after. It leaves a scorched crater whose cracks
 * pulse and cool, wisps rising off it, for some ten seconds.
 *
 * Every number and colour is in BOLT_LOOK (src/render/spellLooks.ts). Graphics only: the rules say where and when
 * (units.bolts, her cast); this draws it.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { type Blast, setBlasts } from './blast';
import { Debris } from './debris';
import { discGeometry, layDisc } from './groundDisc';
import { gradeU } from './post';
import { shakeGate } from './shakeGate';
import { MOST, SpiritFire } from './spiritFire';
import { BOLT_LOOK, lookColour, lookNum } from './spellLooks';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { float, length, max, mix, mx_noise_float, mx_worley_noise_vec2, sin, smoothstep, uniform, uv, vec2, vec3 } = tsl as any;

/** What the rules give for one bolt in flight this frame. */
export interface BoltNow {
  id: number;
  /** Start (her palm, or above her) and landing spot (world, m), and how far along it is (0..1). */
  from: THREE.Vector3;
  to: THREE.Vector3;
  k: number;
  /** Blast radius (m). */
  r: number;
}
/** Her cast under way: her, her palm, and how far into it (0..1). */
export interface BoltCast { id: number; palm: THREE.Vector3; to: THREE.Vector3; k: number }

interface Bead { x: THREE.Vector3; v: THREE.Vector3; age: number; run: number }
interface Flight { from: THREE.Vector3; to: THREE.Vector3; r: number; strands: Bead[][]; k: number; landed: boolean; carry: number; seed: number; arcs: Arc[]; arcT: number }
interface Arc { pts: THREE.Vector3[]; age: number; life: number }
interface Spike { dir: THREE.Vector3; side: THREE.Vector3; from: THREE.Vector3; len: number; w: number; wait: number; life: number; seed: number }
interface Hit { at: THREE.Vector3; up: THREE.Vector3; r: number; t: number; burst: boolean; spikes: Spike[]; slot: Slot; wisp: number; blast: Blast }
interface Slot { crater: THREE.Mesh; ring: THREE.Mesh; dark: THREE.Mesh; cu: CraterU; ru: RingU; du: { t: N }; hit: Hit | null }
interface CraterU { heat: N; there: N; seed: N; size: N; t: N; day: N }
interface RingU { t: N; seed: N; day: N }
interface Hand { palm: THREE.Vector3; to: THREE.Vector3; k: number; t: number; seed: number; seen: boolean }

const POOL = 6;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const rgb = (c: THREE.Color): N => vec3(c.r, c.g, c.b);

/** Burnt earth with a pale thrown-up lip, and cracks through it that glow. */
function craterMaterial(tint: THREE.Color, core: THREE.Color): { mat: THREE.Material; u: CraterU } {
  const u: CraterU = { heat: uniform(1), there: uniform(1), seed: uniform(0), size: uniform(6), t: uniform(0), day: uniform(1) };
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const q: N = uv().sub(0.5), p: N = q.mul(u.size).add(u.seed);
  const n1: N = mx_noise_float(p.mul(0.9)), n2: N = mx_noise_float(p.mul(3.3)), n3: N = mx_noise_float(p.mul(11));
  const d: N = length(q).mul(2).add(n1.mul(0.2)).add(n2.mul(0.1)).add(n3.mul(0.04));
  const inner: N = smoothstep(0.62, 0.4, d), lip: N = smoothstep(0.42, 0.56, d).mul(smoothstep(0.82, 0.6, d));
  const grit: N = n3.mul(0.5).add(n2.mul(0.35)).add(0.75);
  const soil: N = mix(vec3(0.15, 0.105, 0.065), vec3(0.018, 0.015, 0.016), inner).mul(grit).add(vec3(0.1, 0.075, 0.05).mul(lip).mul(n2.add(0.6))).mul(u.day);
  // Cracks: the seams between broken plates, drawn crooked, thinner further out.
  const w: N = mx_worley_noise_vec2(p.mul(1.15).add(vec2(n2, n1).mul(0.35)));
  const seam: N = w.y.sub(w.x);
  const reach: N = smoothstep(0.78, 0.15, d);
  const crack: N = smoothstep(reach.mul(0.11).add(0.004), 0, seam).mul(reach);
  const halo: N = smoothstep(0.34, 0, seam).mul(reach).mul(reach);
  // They pulse from the middle out, and cool from the rim in.
  const beat: N = sin(u.t.mul(4.2).sub(d.mul(7))).mul(0.3).add(0.7);
  const hot: N = smoothstep(d.mul(0.9).sub(0.15), d.mul(0.9).add(0.3), u.heat).mul(beat);
  const glow: N = mix(rgb(tint), rgb(core), smoothstep(0.75, 1, u.heat.mul(crack))).mul(crack.mul(2.2).add(halo.mul(0.4))).mul(hot);
  mat.colorNode = soil.mul(crack.mul(0.85).oneMinus()).add(glow);
  mat.opacityNode = max(smoothstep(0.92, 0.56, d).mul(0.94), crack.mul(hot)).mul(u.there);
  mat.fog = true;
  mat.name = 'bolt-crater';
  return { mat, u };
}

/** The front over the ground: a thin torn line of light with thin dust behind it. */
function ringMaterial(tint: THREE.Color, core: THREE.Color, dust: THREE.Color): { mat: THREE.Material; u: RingU } {
  const u: RingU = { t: uniform(0), seed: uniform(0), day: uniform(1) };
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const q: N = uv().sub(0.5), d: N = length(q).mul(2);
  const n: N = mx_noise_float(q.mul(16).add(u.seed)), m: N = mx_noise_float(q.mul(44).add(u.seed));
  const x: N = d.add(n.mul(0.035)).sub(u.t);
  // (The line is torn: bright in runs, gone between them.)
  const line: N = smoothstep(0.03, 0, x.abs()).mul(smoothstep(-0.15, 0.4, m.mul(0.6).add(n.mul(0.7))));
  const trail: N = smoothstep(-0.34, -0.02, x).mul(smoothstep(0.03, -0.02, x)).mul(n.mul(0.8).add(0.6).max(0));
  const left: N = u.t.oneMinus().max(0);
  mat.colorNode = mix(rgb(dust).mul(u.day), mix(rgb(tint), rgb(core), left.pow(2).mul(line).mul(0.6)), line.div(line.add(trail).max(0.01)));
  mat.opacityNode = line.mul(left.pow(1.2)).mul(u.day.mul(0.45).add(0.55)).add(trail.mul(0.62).mul(left.pow(0.7))).mul(smoothstep(1, 0.9, d)).min(1);
  mat.fog = true;
  mat.name = 'bolt-ring';
  return { mat, u };
}

/** The instant before the burst: a drop of dark that swallows the light, a thin bright rim falling into it. */
function darkMaterial(tint: THREE.Color): { mat: THREE.Material; u: { t: N } } {
  const u = { t: uniform(0) };
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const d: N = length(uv().sub(0.5)).mul(2), r: N = mix(float(0.85), float(0.22), u.t);
  const rim: N = smoothstep(0.1, 0, d.sub(r).abs()), hole: N = smoothstep(r, r.mul(0.55), d);
  mat.colorNode = rgb(tint).mul(rim.mul(2)).add(vec3(0.002, 0.006, 0.02));
  mat.opacityNode = max(rim.mul(0.9), hole.mul(0.92)).mul(smoothstep(0, 0.2, u.t));
  mat.fog = true;
  mat.name = 'bolt-dark';
  return { mat, u };
}

export class BoltFx {
  readonly group = new THREE.Group();
  /** For the tools: what is at work. */
  readonly counts = { flights: 0, hits: 0, points: 0 };
  private readonly flame: SpiritFire;
  private readonly debris: Debris;
  private readonly flights = new Map<number, Flight>();
  private readonly hands = new Map<number, Hand>();
  private readonly hits: Hit[] = [];
  private readonly pool: Slot[] = [];
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private time = 0;
  /** Camera thump to apply (m), read and reset by the caller each frame. */
  shake = 0;
  private readonly camPos = new THREE.Vector3();

  constructor(_fire: FireFx, private readonly spawn: (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void,
    private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'spirit-bolts';
    const L = BOLT_LOOK, g = this.n('flameGlow');
    const core = lookColour(L.coreColour).clone().multiplyScalar(g * 9), tint = lookColour(L.trailColour).clone().multiplyScalar(g), deep = lookColour(L.deepColour).clone().multiplyScalar(g * 0.6);
    this.flame = new SpiritFire('bolt-flame', { core, tint, deep }, 3000);
    this.debris = new Debris('bolt', lookColour(L.earthColour), lookColour(L.dustColour), lookColour(L.grassColour), tint.clone().multiplyScalar(0.5), ground);
    this.group.add(this.debris.group, this.flame.mesh);
    for (let i = 0; i < POOL; i++) {
      const c = craterMaterial(tint, core), r = ringMaterial(tint, core, lookColour(L.dustColour)), k = darkMaterial(tint);
      const slot: Slot = { crater: new THREE.Mesh(discGeometry(), c.mat), ring: new THREE.Mesh(discGeometry(), r.mat), dark: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), k.mat), cu: c.u, ru: r.u, du: k.u, hit: null };
      slot.crater.renderOrder = 3;
      slot.ring.renderOrder = 4;
      slot.dark.renderOrder = 7;
      for (const m of [slot.crater, slot.ring, slot.dark]) {
        m.visible = false;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.pool.push(slot);
    }
  }

  private n(k: string): number {
    return lookNum(BOLT_LOOK, k);
  }

  /** Where strand i of a bolt is at k (0..1), into out. */
  private strandAt(f: Flight, i: number, count: number, k: number, out: THREE.Vector3): THREE.Vector3 {
    const up = this.v.copy(f.to).normalize();
    const along = this.w.copy(f.to).sub(f.from);
    const dist = along.length();
    const arc = Math.sin(k * Math.PI) * Math.min(this.n('arcMax'), dist * this.n('arc'));
    out.copy(f.from).lerp(f.to, k).addScaledVector(up, arc);
    // The weave: round the path, wide in the middle, then faster and tighter into one point.
    const fwd = along.normalize();
    const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, fwd);
    const turn = f.seed + (i / count) * Math.PI * 2 + (k + 0.45 * k ** 6) * this.n('weaveTurns') * Math.PI * 2;
    const rad = this.n('weaveRadius') * Math.pow(Math.max(0, Math.sin(k * Math.PI)), 0.7) * (1 + 0.22 * Math.sin(k * 9 + i * 2.1 + f.seed));
    return out.addScaledVector(side, Math.cos(turn) * rad).addScaledVector(nrm, Math.sin(turn) * rad);
  }

  /** Other spells' fronts through the grass this frame. */
  others: readonly Blast[] = [];

  update(dt: number, camera: THREE.Camera, now: BoltNow[], fireSrc: FireSource[], casts: readonly BoltCast[] = []): void {
    this.time += dt;
    this.camPos.copy(camera.position);
    const L = BOLT_LOOK;
    const core = lookColour(L.coreColour), tint = lookColour(L.trailColour);
    this.flame.begin(camera, this.time);
    this.updateHands(dt, casts, fireSrc, tint);
    const count = Math.max(1, Math.round(this.n('strands')));
    const seen = new Set<number>();
    for (const b of now) {
      seen.add(b.id);
      let f = this.flights.get(b.id);
      if (!f) {
        f = { from: b.from.clone(), to: b.to.clone(), r: b.r, strands: Array.from({ length: count }, () => []), k: 0, landed: false, carry: 0, seed: Math.random() * 6.28, arcs: [], arcT: 0 };
        this.flights.set(b.id, f);
      }
      f.to.copy(b.to);
      this.fly(f, count, Math.max(f.k, b.k), dt);
      // Fine sparks shed behind the heads.
      f.carry += dt * this.n('sparkRate') * count;
      for (; f.carry >= 1; f.carry--) {
        const st = f.strands[Math.floor(Math.random() * count)], head = st[st.length - 1];
        if (head) this.spawn(head.x, new THREE.Vector3(rnd(2), rnd(2), rnd(2)).addScaledVector(head.v, 0.6), 0.3 + Math.random() * 0.4, 0.05, -0.05, tint.clone().multiplyScalar(2.4), 2, -4);
      }
      // Arcs jump from one to another, a new shape every few hundredths of a second.
      f.arcT -= dt;
      if (f.arcT <= 0 && count > 1 && f.k > 0.08) {
        f.arcT = 0.035;
        const i = Math.floor(Math.random() * count), a = f.strands[i], c = f.strands[(i + 1) % count];
        const ja = Math.max(0, a.length - 1 - Math.floor(Math.random() * 8)), jc = Math.max(0, c.length - 1 - Math.floor(Math.random() * 8));
        if (a[ja] && c[jc]) f.arcs.push({ pts: jag(a[ja].x, c[jc].x, 7, 0.16), age: 0, life: 0.07 });
      }
      const mid = this.strandAt(f, 0, 1, f.k, new THREE.Vector3()), li = this.n('light');
      fireSrc.push({ x: mid.x, y: mid.y, z: mid.z, r: tint.r * li, g: tint.g * li, b: tint.b * li, range: this.n('lightRange'), flicker: 0.15, seed: b.id });
    }
    // Landed: every bolt the rules no longer carry hits where it was going (all strands meet there at once).
    for (const [id, f] of this.flights) {
      if (seen.has(id) || f.landed) continue;
      this.fly(f, count, 1, dt);
      f.landed = true;
      this.land(f.to, f.r);
    }
    this.drawFlights(dt);
    this.updateHits(dt, camera, fireSrc, core, tint);
    this.flame.end();
    this.debris.update(dt, camera);
    this.counts.flights = this.flights.size;
    this.counts.hits = this.hits.length;
    this.counts.points = this.flame.n;
  }

  /** Lays the way since last frame (a fast bolt would draw a broken line otherwise). */
  private fly(f: Flight, count: number, k1: number, dt: number): void {
    const k0 = f.k, dist = f.from.distanceTo(f.to), steps = Math.min(40, Math.max(1, Math.ceil((k1 - k0) * dist * 2.2)));
    if (k1 <= k0) return;
    for (let s = 1; s <= steps; s++)
      for (let i = 0; i < count; i++) {
        const st = f.strands[i], x = this.strandAt(f, i, count, k0 + ((k1 - k0) * s) / steps, new THREE.Vector3());
        const last = st[st.length - 1];
        const run = last ? last.run + last.x.distanceTo(x) : 0, a = f.seed * 3 + i * 2.1;
        // What is left behind drifts: up a little, and in slow curls along it, so the tail winds and frays (never kinks).
        const v = new THREE.Vector3(Math.sin(run * 0.9 + a), Math.sin(run * 1.3 + a * 1.7), Math.sin(run * 1.1 + a * 2.3)).multiplyScalar(0.9).addScaledVector(this.v.copy(x).normalize(), 0.7);
        st.push({ x, v, age: (dt * (steps - s)) / steps, run });
      }
    f.k = k1;
  }

  private drawFlights(dt: number): void {
    const life = this.n('trailLife'), wide = this.n('ribbonWidth'), F = this.flame;
    for (const [id, f] of this.flights) {
      let any = false;
      f.strands.forEach((st, si) => {
        for (const b of st) {
          b.age += dt;
          b.x.addScaledVector(b.v, dt);
        }
        let cut = 0;
        while (cut < st.length && st[cut].age > life) cut++;
        if (cut) st.splice(0, cut);
        const n = Math.min(MOST, st.length);
        if (n < 2) return;
        any = true;
        const headRun = st[st.length - 1].run;
        for (let j = 0; j < n; j++) {
          const b = st[st.length - 1 - j], u = Math.min(1, b.age / life), back = headRun - b.run;
          F.pts[j].copy(b.x);
          F.down[j] = u;
          F.run[j] = b.run;
          // A sharp head, the fullest just behind it, spreading and thinning down the tail.
          F.wid[j] = f.landed ? wide * (0.8 + 0.5 * u) : wide * Math.min(1, 0.12 + Math.sqrt(back / 1.1)) * (0.85 + 0.55 * u);
        }
        F.ribbon(n, si * 0.37 + (f.seed % 1), 1);
        // The hot thread through it, near the head.
        const m = Math.min(n, 12);
        for (let j = 0; j < m; j++) {
          F.wid[j] = wide * 0.3 * (1 - j / m) * Math.min(1, 0.3 + j / 2);
          F.down[j] = 0;
        }
        if (!f.landed) F.ribbon(m, si * 0.37, 1.5);
      });
      for (let i = f.arcs.length - 1; i >= 0; i--) {
        const a = f.arcs[i];
        a.age += dt;
        if (a.age >= a.life) f.arcs.splice(i, 1);
        else this.thread(a.pts, 0.035, 1.2 * (1 - a.age / a.life));
      }
      if (f.landed && !any) this.flights.delete(id);
    }
  }

  /** A thin bright line through some points. */
  private thread(pts: readonly THREE.Vector3[], w: number, bright: number, down = 0): void {
    const F = this.flame, n = Math.min(MOST, pts.length);
    for (let j = 0; j < n; j++) {
      F.pts[j].copy(pts[j]);
      F.down[j] = down;
      F.run[j] = j * 0.1;
      F.wid[j] = w * (0.35 + 0.65 * Math.sin((Math.PI * (j + 0.5)) / n));
    }
    F.ribbon(n, 0.5, bright);
  }

  /** Her hand: threads of light wind in to the palm, then a ring opens from it as the flames leave. */
  private updateHands(dt: number, casts: readonly BoltCast[], fireSrc: FireSource[], tint: THREE.Color): void {
    for (const h of this.hands.values()) h.seen = false;
    for (const c of casts) {
      let h = this.hands.get(c.id);
      if (!h || h.t > 0) this.hands.set(c.id, (h = { palm: c.palm.clone(), to: c.to.clone(), k: 0, t: 0, seed: Math.random() * 6.28, seen: true }));
      h.palm.copy(c.palm);
      h.k = c.k;
      h.seen = true;
    }
    const F = this.flame, side = new THREE.Vector3(), over = new THREE.Vector3(), way = new THREE.Vector3(), p = new THREE.Vector3();
    for (const [id, h] of this.hands) {
      if (!h.seen) h.t += dt;
      const T = 0.32;
      if (h.t > T) { this.hands.delete(id); continue; }
      way.copy(h.to).sub(h.palm).normalize();
      side.crossVectors(way, p.copy(h.palm).normalize()).normalize();
      over.crossVectors(side, way);
      if (h.t === 0) {
        const n = 14, far = this.n('gatherRadius');
        for (let s = 0; s < 5; s++) {
          for (let j = 0; j < n; j++) {
            // From the palm (j 0) out along a spiral that winds tighter as the cast goes on.
            const q = j / (n - 1), a = h.seed + s * 1.257 + q * 3.4 + h.k * 5.5, r = far * q * (1.15 - 0.75 * h.k);
            F.pts[j].copy(h.palm).addScaledVector(side, Math.cos(a) * r).addScaledVector(over, Math.sin(a) * r).addScaledVector(way, -q * 0.35 * (1 - h.k));
            F.down[j] = q * 0.8;
            F.run[j] = q * far + h.k * 2;
            F.wid[j] = 0.09 * (1 - q * 0.6);
          }
          F.ribbon(n, s * 0.21, 0.5 + 0.8 * h.k);
        }
      } else {
        const k = h.t / T, n = 26, r = 0.12 + this.n('gatherRadius') * 1.25 * Math.sqrt(k);
        for (let j = 0; j < n; j++) {
          const a = (j / (n - 1)) * Math.PI * 2;
          F.pts[j].copy(h.palm).addScaledVector(way, 0.25 + k * 0.9).addScaledVector(side, Math.cos(a) * r).addScaledVector(over, Math.sin(a) * r);
          F.down[j] = 0.15 + 0.5 * k;
          F.run[j] = j * 0.2;
          F.wid[j] = 0.15 * (1 - 0.4 * k);
        }
        F.ribbon(n, 0.1, 1.2, k * 0.85);
      }
      const li = this.n('light') * 0.5 * (h.t === 0 ? 0.3 + 0.7 * h.k : (1 - h.t / T) ** 2);
      fireSrc.push({ x: h.palm.x, y: h.palm.y, z: h.palm.z, r: tint.r * li, g: tint.g * li, b: tint.b * li, range: 6, flicker: 0, seed: 7000 + id });
    }
  }

  /** The landing: a slot for its marks (the oldest gives way), and the spikes it will throw. */
  private land(at: THREE.Vector3, r: number): void {
    let slot = this.pool.find((p) => !p.hit);
    if (!slot) {
      const old = this.hits.reduce((a, b) => (a.t > b.t ? a : b));
      slot = old.slot;
      this.drop(old);
    }
    const up = at.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    const spikes: Spike[] = [], n = Math.round(this.n('spikes')), long = this.n('spikeLength');
    for (let i = 0; i < n; i++) {
      // One tall one straight up, the rest leaning out all round, long and short by turns.
      const a = (i / Math.max(1, n - 1)) * 6.283 + rnd(0.25), lean = i === 0 ? 0.06 : 0.45 + Math.random() * 0.75;
      const o = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
      const dir = up.clone().multiplyScalar(Math.cos(lean)).addScaledVector(o, Math.sin(lean)).normalize();
      spikes.push({
        dir, side: new THREE.Vector3().crossVectors(dir, up).normalize(), from: at.clone().addScaledVector(up, -0.25).addScaledVector(o, i === 0 ? 0 : 0.25 + Math.random() * 0.3),
        len: long * (i === 0 ? 1.35 : i % 2 ? 0.65 + Math.random() * 0.3 : 0.35 + Math.random() * 0.25), w: i === 0 ? 0.55 : 0.28 + Math.random() * 0.2,
        wait: i === 0 ? 0 : Math.random() * 0.05, life: 0.34 + Math.random() * 0.2, seed: Math.random(),
      });
    }
    const crater = this.n('craterSize');
    layDisc([slot.crater], at, crater, 0.07, this.ground);
    layDisc([slot.ring], at, r * this.n('shockRadius') * 2, 0.16, this.ground);
    slot.crater.visible = slot.ring.visible = false;
    slot.dark.position.copy(at).addScaledVector(up, 0.5);
    slot.dark.scale.setScalar(1.9);
    const s = Math.random() * 80;
    slot.cu.seed.value = slot.ru.seed.value = s;
    slot.cu.size.value = crater;
    const hit: Hit = { at: at.clone(), up, r, t: 0, burst: false, spikes, slot, wisp: 0, blast: { at: at.clone(), crater: crater * 0.4, burn: 0, front: 0, push: 0, bend: 0 } };
    slot.hit = hit;
    this.hits.push(hit);
  }

  private drop(h: Hit): void {
    h.slot.hit = null;
    h.slot.crater.visible = h.slot.ring.visible = h.slot.dark.visible = false;
    this.hits.splice(this.hits.indexOf(h), 1);
  }

  /** The burst itself, once the dark beat is over. */
  private burst(h: Hit, core: THREE.Color, tint: THREE.Color): void {
    const { at, up, r } = h, lift = at.clone().addScaledVector(up, 0.4);
    const still = new THREE.Vector3();
    // A small hard flash: people being thrown must still be seen.
    this.spawn(lift, still, 0.11, this.n('flashSize') * 0.5, this.n('flashSize') * 4, core.clone().multiplyScalar(this.n('flashGlow')), 0);
    this.spawn(lift, still, 0.2, this.n('flashSize'), this.n('flashSize'), tint.clone().multiplyScalar(this.n('flashGlow') * 0.25), 0);
    const sp = this.n('burstSpeed');
    for (let i = 0; i < this.n('burst'); i++) {
      const v = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(sp * (0.3 + Math.random() * 0.8)).addScaledVector(up, sp * (0.3 + Math.random() * 0.7));
      this.spawn(lift, v, 0.5 + Math.random() * 0.8, 0.05 + Math.random() * 0.05, -0.04, (Math.random() < 0.3 ? core : tint).clone().multiplyScalar(2.6), 1.2, -11);
    }
    this.debris.burst(at, r, Math.round(this.n('clods')), Math.round(this.n('tufts')), this.n('throwSpeed'), this.n('craterTime'), Math.round(this.n('dust')), this.n('dustSize'));
    // The thump: full within 15 m of the camera, gone by 60 m.
    const d = this.camPos.distanceTo(at);
    this.shake = Math.max(this.shake, this.n('shake') * Math.max(0, Math.min(1, (60 - d) / 45)) * shakeGate.felt(at));
  }

  private updateHits(dt: number, camera: THREE.Camera, fireSrc: FireSource[], core: THREE.Color, tint: THREE.Color): void {
    const beat = this.n('darkTime'), shockT = this.n('shockTime'), stay = this.n('craterTime'), cool = this.n('coolTime'), lightT = this.n('impactTime');
    // (What has no light of its own goes dark with the land: the grade's night, as the camera sees it.)
    const day = daylight(), F = this.flame, blasts: Blast[] = [];
    this.debris.day = day;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i], S = h.slot;
      h.t += dt;
      const t = h.t - beat;
      S.dark.visible = t < 0;
      if (t < 0) {
        S.du.t.value = h.t / beat;
        S.dark.quaternion.copy(camera.quaternion);
        continue;
      }
      if (!h.burst) {
        h.burst = true;
        this.burst(h, core, tint);
      }
      // The front, fast at first.
      const ks = Math.min(1, t / shockT), out = 1 - (1 - ks) ** 2.2, front = out * h.r * this.n('shockRadius');
      S.ring.visible = ks < 1;
      S.ru.t.value = out;
      // The crater: there at once, its cracks cooling, then gone into the ground.
      const gone = smooth(stay - 2.5, stay, t);
      S.crater.visible = t < stay;
      S.cu.t.value = this.time;
      S.cu.day.value = S.ru.day.value = day;
      S.cu.heat.value = Math.max(0, 1 - t / cool) ** 0.8;
      S.cu.there.value = 1 - gone;
      const b = h.blast;
      b.front = front;
      b.push = ks < 1 ? (1 - ks) ** 0.6 : 0;
      b.burn = 1 - gone;
      b.bend = ks < 1 ? this.n('airBend') * (1 - ks) : 0;
      blasts.unshift(b);
      // Spikes of spirit fire: they stab out, hang, and burn away from the tip.
      for (const s of h.spikes) {
        const k = (t - s.wait) / s.life;
        if (k <= 0 || k >= 1) continue;
        const len = s.len * (1 - (1 - Math.min(1, k * 2.6)) ** 3), n = 9;
        for (let j = 0; j < n; j++) {
          const q = j / (n - 1), kink = Math.sin(q * 7 + s.seed * 20) * 0.13 * s.len * q * (1 - q);
          F.pts[j].copy(s.from).addScaledVector(s.dir, q * len).addScaledVector(s.side, kink);
          F.down[j] = q * 0.75;
          F.run[j] = q * len + s.seed * 9;
          F.wid[j] = s.w * (1 - q) ** 0.75 * (1 + 0.5 * k) + 0.02;
        }
        F.ribbon(n, s.seed, 1.25, smooth(0.35, 1, k) * 0.95);
      }
      // Wisps lift off it while it is hot.
      if (t > 0.5 && t < cool) {
        h.wisp += dt * this.n('wisps') * (1 - t / cool);
        for (; h.wisp >= 1; h.wisp--) {
          const p = h.at.clone().add(new THREE.Vector3(rnd(1), rnd(1), rnd(1)).multiplyScalar(this.n('craterSize') * 0.24)).addScaledVector(h.up, 0.2);
          this.spawn(p, new THREE.Vector3(rnd(0.25), rnd(0.25), rnd(0.25)).addScaledVector(h.up, 0.5 + Math.random() * 0.6), 1.3 + Math.random() * 1.2, 0.06 + Math.random() * 0.06, -0.02, tint.clone().multiplyScalar(1.5), 0.5, 0.25);
        }
      }
      const s = Math.max(0, 1 - t / lightT) ** 2 * this.n('impactLight') + 2.2 * S.cu.heat.value;
      if (s > 0.05) fireSrc.push({ x: h.at.x + h.up.x * 1.3, y: h.at.y + h.up.y * 1.3, z: h.at.z + h.up.z * 1.3, r: tint.r * s, g: tint.g * s, b: tint.b * s, range: t < lightT ? h.r * 4 + 6 : 5, flicker: 0, seed: 9000 + i });
      if (t >= stay && ks >= 1 && t > lightT) this.drop(h);
    }
    setBlasts([...this.others, ...blasts], camera);
  }
}

/** How light the land is, 0.24 (night) .. 1, from the grade the picture has now. */
export function daylight(moonlit = gradeU.moonlit.value as number): number {
  return 1 - 0.76 * smooth(0, 0.3, moonlit);
}

/** A crooked line of n points from a to b, off it by up to `off` of its length. */
function jag(a: THREE.Vector3, b: THREE.Vector3, n: number, off: number): THREE.Vector3[] {
  const l = a.distanceTo(b) * off;
  return Array.from({ length: n }, (_, i) => {
    const p = a.clone().lerp(b, i / (n - 1));
    return i && i < n - 1 ? p.add(new THREE.Vector3(rnd(l), rnd(l), rnd(l))) : p;
  });
}
