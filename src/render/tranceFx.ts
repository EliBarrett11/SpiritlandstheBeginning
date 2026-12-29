/**
 * Trance Song's look: the song is a great moth of moonlight, and they follow it like a dream. Moths rise out of the grass
 * round her as she draws breath; her notes leave her hand as moths and stream over the bowing grass to the spot, where
 * they become one great moth. It beats its wings three times: rings of light run out, dust sinks on everyone under it and
 * the pattern of its wings is pressed into the grass. Then it comes apart, and one small moth settles over the eyes of
 * each it has taken; a thread of light drifts from it toward her for as long as they fight for her. In the last seconds
 * it flickers, lifts off and crumbles to silver dust.
 *
 * When: tranceRun.ts. Shape: mothShape.ts. Drawn by moths.ts, tranceGround.ts, strands.ts. Numbers and colours:
 * TRANCE_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import type { Blast } from './blast';
import { across } from './callGround';
import type { FireSource } from './fireLight';
import { Moths, type Moth } from './moths';
import { perch } from './mothShape';
import { TRANCE_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { R } from './terrainMath';
import { TranceGround } from './tranceGround';
import { APART, BEATS, CAST_S, CRUMBLE_S, DUST, GONE, OVER, SING, SUNG, FLIGHT, apart, flap, flown, hold, lift, pressed, ring, settles, smooth, woven } from './tranceRun';

/** Where a head is: its middle, its crown's way, the way it looks, and the hand that strikes. */
export interface HeadPose { at: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; hand: THREE.Vector3 }
/** A cast under way: key, her palm and lips (null: not drawn), her feet, the target, seconds into it. */
export interface TranceCast { key: number; palm: THREE.Vector3 | null; lips: THREE.Vector3 | null; feet: THREE.Vector3; to: THREE.Vector3; t: number }
/** Where it landed: id, centre, radius (m), seconds since. */
export interface TranceLand { id: number; at: THREE.Vector3; r: number; t: number }
/** Someone in the trance: feet, the way they face, their speed (m/s), seconds since it took them, seconds left; their head as drawn; where she is. */
export interface TranceOne { id: number; feet: THREE.Vector3; face: THREE.Vector3; speed: number; t: number; left: number; head: HeadPose | null; her: THREE.Vector3 | null; busy: boolean }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;
const CALLS = 3, FAR_M = 260, V = (): THREE.Vector3 => new THREE.Vector3();
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const own = (i: number, k: number): number => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

/** One song, from her breath till the pattern has faded. */
interface Song { key: number; id: number; at: THREE.Vector3; up: THREE.Vector3; r: number; t: number; feet: THREE.Vector3; palm: THREE.Vector3 | null; fwd: THREE.Vector3; back: THREE.Vector3; flat: THREE.Vector3; mid: THREE.Vector3; beat: number; seen: number }
interface One { id: number; t: number; left: number; h: number; seen: number; gone: number; head: HeadPose; feet: THREE.Vector3; from: THREE.Vector3 | null; on: number; her: THREE.Vector3 | null; drift: THREE.Vector3; busy: boolean; speed: number; high: number }

export class TranceFx {
  readonly group = new THREE.Group();
  /** For the tools: what was drawn last frame. */
  readonly counts = { moths: 0, songs: 0, tranced: 0 };
  /** What it does to the grass (blast.ts). */
  readonly blasts: Blast[] = [];
  private readonly small: Moths;
  private readonly great: Moths;
  private readonly soil: TranceGround;
  private readonly S: Strands;
  private songs: Song[] = [];
  private readonly ones = new Map<number, One>();
  private frame = 0;
  private now = 0;
  private warm = false;
  private readonly M: Moth = { at: V(), size: 1, fwd: V(), up: V(), flap: 0, crumble: 0, glow: 1, own: 0, solid: 1 };

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number, private readonly dayAt: (p: THREE.Vector3) => number = () => 1) {
    this.group.name = 'trance-song';
    this.small = new Moths('trance-moths', this.n('moths') * CALLS + 160, false);
    this.great = new Moths('trance-great', CALLS, true);
    this.soil = new TranceGround(ground, CALLS);
    this.S = new Strands('trance-threads', { core: lookColour(TRANCE_LOOK.silverColour), glow: lookColour(TRANCE_LOOK.glowColour), deep: lookColour(TRANCE_LOOK.duskColour), coreK: 1.3, glowK: 1, pace: 0.5 }, 4000);
    this.group.add(this.soil.group, this.S.mesh, this.great.mesh, this.small.mesh);
  }
  /** While the game loads everything here is drawn once. */
  prepare(on: boolean): void { this.warm = on; }
  private n(k: string): number { return lookNum(TRANCE_LOOK, k); }
  private onGround(p: THREE.Vector3, high: number): THREE.Vector3 {
    const l = p.length() || 1;
    return p.setLength(R + Math.max(0, this.ground(p.x / l, p.y / l, p.z / l)) + high);
  }
  /** Not lower than this over the ground. */
  private above(p: THREE.Vector3, high: number): THREE.Vector3 {
    const l = p.length() || 1, h = R + Math.max(0, this.ground(p.x / l, p.y / l, p.z / l)) + high;
    return l < h ? p.setLength(h) : p;
  }

  private begun(key: number, id: number, to: THREE.Vector3, feet: THREE.Vector3, r: number, cam: THREE.Vector3): Song {
    const at = this.onGround(to.clone(), 0), up = at.clone().normalize(), flat = at.clone().sub(cam);
    flat.addScaledVector(up, -flat.dot(up));
    if (flat.lengthSq() < 0.01) flat.copy(across(up)[0]);
    flat.normalize();
    // It hangs in the air over the far side of them, tipped so that the player sees its wings, and them below it.
    const a = this.n('tip'), back = up.clone().multiplyScalar(Math.cos(a)).addScaledVector(flat, -Math.sin(a)), fwd = flat.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
    const s: Song = { key, id, at, up, r, t: -CAST_S, feet: feet.clone(), palm: null, fwd, back, flat, mid: at.clone().addScaledVector(up, this.n('high')).addScaledVector(flat, this.n('behind')), beat: 0, seen: this.frame };
    this.songs.push(s);
    return s;
  }
  /** A place on the great moth (x, z of a moth 2 across) as it is now. */
  private perched(s: Song, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const a = flap(s.t) * (Math.abs(x) * 0.75 + 0.6), k = this.n('great'), side = V().crossVectors(s.back, s.fwd);
    return out.copy(s.mid).addScaledVector(s.up, lift(s.t)).addScaledVector(side, x * Math.cos(a) * k).addScaledVector(s.back, Math.abs(x) * Math.sin(a) * k).addScaledVector(s.fwd, z * k);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: readonly TranceCast[], lands: readonly TranceLand[], people: readonly TranceOne[], fires: FireSource[]): void {
    this.frame++;
    this.now += dt;
    this.blasts.length = 0;
    const cam = V().setFromMatrixPosition(camera.matrixWorld), day = this.dayAt(cam), glow = lookColour(TRANCE_LOOK.glowColour), silver = lookColour(TRANCE_LOOK.silverColour);
    this.small.begin(this.now, day); this.great.begin(this.now, day); this.soil.begin(this.warm); this.S.begin(camera, this.now);

    // ---- each song from her breath on
    for (const s of this.songs) s.t += dt;
    for (const c of casts) {
      const s = this.songs.find((x) => x.key === c.key) ?? this.begun(c.key, -1, c.to, c.feet, 6, cam);
      s.t = c.t - CAST_S; s.feet.copy(c.feet); s.seen = this.frame;
      if (c.palm) (s.palm ??= V()).copy(c.palm);
      if (cam.distanceTo(c.feet) < 120) this.breath(dt, c, day);
    }
    for (const z of lands) {
      let s = this.songs.find((x) => x.id === z.id);
      if (!s) {
        const p = this.onGround(z.at.clone(), 0);
        s = this.songs.find((x) => x.id < 0 && x.at.distanceTo(p) < 3) ?? this.begun(-1 - z.id, z.id, z.at, z.at, z.r, cam);
        s.id = z.id;
        if (s.t < 0 || Math.abs(s.t - z.t) > 0.4) s.t = z.t;
      }
      s.r = z.r;
    }
    // (A cast broken off: its moths are let go.)
    this.songs = this.songs.filter((s) => s.t < OVER && (s.id >= 0 || s.seen === this.frame || s.t < 0.3)).slice(-CALLS);
    this.songs.forEach((s, i) => this.song(s, i, dt, cam, day, fires));

    // ---- everyone it holds
    let tranced = 0;
    for (const p of people) {
      let o = this.ones.get(p.id);
      if (!o) {
        o = { id: p.id, t: p.t, left: p.left, h: own(p.id, 3), seen: 0, gone: 0, head: { at: V(), up: V(), fwd: V(), hand: V() }, feet: V(), from: null, on: p.t > 3 ? 1 : 0, her: null, drift: V(), busy: false, speed: 0, high: 0 };
        this.ones.set(p.id, o);
      }
      tranced++;
      o.seen = this.frame; o.t = p.t; o.left = p.left; o.gone = 0; o.busy = p.busy; o.speed = p.speed;
      o.feet.copy(p.feet);
      const up = p.feet.clone().normalize();
      if (p.head) { o.head.at.copy(p.head.at); o.head.up.copy(p.head.up); o.head.fwd.copy(p.head.fwd); o.head.hand.copy(p.head.hand); }
      else { o.head.up.copy(up); o.head.fwd.copy(p.face); o.head.at.copy(p.feet).addScaledVector(up, 1.62); o.head.hand.copy(p.feet).addScaledVector(up, 1.1).addScaledVector(p.face, 0.4); }
      if (p.her) (o.her ??= V()).copy(p.her);
    }
    let lamps = 0;
    for (const o of [...this.ones.values()].sort((a, b) => a.feet.distanceToSquared(cam) - b.feet.distanceToSquared(cam))) {
      if (o.seen !== this.frame) { o.gone += dt; if (o.gone > CRUMBLE_S) { this.ones.delete(o.id); continue; } }
      const d = cam.distanceTo(o.feet);
      if (d > FAR_M) continue;
      const on = this.mask(o, dt, d, day);
      if (on > 0.3 && day < 0.7 && lamps < 10) {
        lamps++;
        const li = this.n('maskLight') * on * (1 - day), p = o.head.at;
        fires.push({ x: p.x + o.head.fwd.x * 0.5, y: p.y + o.head.fwd.y * 0.5, z: p.z + o.head.fwd.z * 0.5, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 4.5, flicker: 0, seed: 8600 + (o.id % 97) });
      }
    }
    void silver;
    this.counts.songs = this.songs.length; this.counts.tranced = tranced;
    this.counts.moths = this.small.end(this.warm); this.great.end(this.warm); this.S.end();
  }

  /** She draws breath: moonlight gathers at her lips and in her hand. */
  private breath(dt: number, c: TranceCast, day: number): void {
    const glow = lookColour(TRANCE_LOOK.glowColour), silver = lookColour(TRANCE_LOOK.silverColour), k = smooth(0.1, 0.5, c.t), up = c.feet.clone().normalize(), way = c.to.clone().sub(c.feet).normalize(), bright = 0.7 + 0.6 * day;
    if (c.lips) for (let i = Math.floor(dt * 70 * k + Math.random()); i > 0; i--) {
      const sung = c.t > CAST_S + SING - 0.1;
      if (sung) this.spawn(c.lips.clone(), way.clone().multiplyScalar(1.2 + Math.random()).add(V().set(rnd(0.3), rnd(0.3), rnd(0.3))), 0.5, 0.03, 0.02, (i % 2 ? glow : silver).clone().multiplyScalar(bright), 2, -0.2);
      else { const from = c.lips.clone().add(V().set(rnd(0.5), rnd(0.5), rnd(0.5))).addScaledVector(way, 0.4); this.spawn(from, c.lips.clone().sub(from).multiplyScalar(2.6), 0.38, 0.02, 0, (i % 3 ? glow : silver).clone().multiplyScalar(bright), 0, 0); }
    }
    if (c.palm && Math.random() < dt * 60 * k) this.spawn(c.palm.clone().add(V().set(rnd(0.12), rnd(0.12), rnd(0.12))), up.multiplyScalar(0.5), 0.6, 0.025, 0, glow.clone().multiplyScalar(bright), 1, -0.1);
  }

  private song(s: Song, slot: number, dt: number, cam: THREE.Vector3, day: number, fires: FireSource[]): void {
    if (Math.min(cam.distanceTo(s.at), cam.distanceTo(s.feet)) > FAR_M) return;
    const t = s.t, n = this.n('moths'), M = this.M, glow = lookColour(TRANCE_LOOK.glowColour), silver = lookColour(TRANCE_LOOK.silverColour), [e1, e2] = across(s.up), her = s.feet.clone().normalize(), night = 1 - day;
    const palm = s.palm ?? s.feet.clone().addScaledVector(her, 1.5), wov = woven(t), gone = apart(t), G = this.n('great'), p = V(), q = V(), x0 = V();

    // ---- the small moths
    for (let i = 0; i < n; i++) {
      const h = own(i, 1), h2 = own(i, 2), h3 = own(i, 3), h4 = own(i, 4);
      const early = i % 6 === 0, dep = early ? h * 0.35 : h, u = flown(t, dep), size = this.n('small') * (0.7 + 0.7 * h2);
      const where = (tt: number, out: THREE.Vector3): number => {
        const v = flown(tt, dep);
        if (v <= 0) {
          // Up out of the grass and round her, to her hand.
          if (!early) return 0;
          const c = tt + CAST_S, k = smooth(h2 * 0.25, h2 * 0.25 + 0.6, c), a = h3 * 6.283 + c * (3.2 + h4), r = (1.5 - 0.9 * k) * (0.7 + 0.5 * h4);
          out.copy(s.feet).addScaledVector(her, 0.15 + k * (1.5 + 0.5 * h3)).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r).lerp(palm, smooth(SING + dep * (SUNG - SING) - 0.18, SING + dep * (SUNG - SING), tt));
          return smooth(h2 * 0.25, h2 * 0.25 + 0.2, c);
        }
        const [px, pz] = perch(i, n);
        // (Its place on the great one; as that comes apart it lets go and is carried outward and up.)
        this.perched(s, px, pz, x0);
        if (v < 1) {
          const e = v * v * (3 - 2 * v), bow = Math.sin(Math.PI * v), a = h3 * 6.283 + v * 7, far = palm.distanceTo(x0);
          out.copy(palm).lerp(x0, e).addScaledVector(s.up, bow * (0.05 * far + 0.5 + Math.sin(a) * (0.35 + 0.6 * h4))).addScaledVector(q.crossVectors(s.up, x0).cross(palm).normalize(), 0);
          out.addScaledVector(e1, Math.cos(a) * bow * (0.3 + 0.9 * h4)).addScaledVector(e2, Math.sin(a * 0.8) * bow * (0.3 + 0.9 * h2));
          this.above(out, 0.5 + h4);
          return smooth(0, 0.08, v);
        }
        const go = Math.max(0, tt - APART - h * (GONE - APART) * 0.9);
        out.copy(x0);
        if (go > 0) {
          const a = h3 * 6.283 + go * (1.6 + h4 * 1.4), sp = (1 - Math.exp(-go * 1.1));
          out.addScaledVector(q.copy(x0).sub(s.mid).normalize(), sp * (1.5 + 2.5 * h4)).addScaledVector(s.up, sp * (0.4 + 2.6 * h2) + 0.25 * Math.sin(go * 7 + h * 30)).addScaledVector(e1, (Math.cos(a) - Math.cos(h3 * 6.283)) * 0.9).addScaledVector(e2, (Math.sin(a) - Math.sin(h3 * 6.283)) * 0.9);
        }
        return 1;
      };
      const there = where(t, p);
      if (there <= 0) continue;
      const go = t - APART - h * (GONE - APART) * 0.9, sat = u >= 1 && go <= 0;
      if (sat) {
        // Part of the great one: it goes into the weave of its wing.
        const fade = 1 - smooth(0.05, 0.35, t - (SING + dep * (SUNG - SING) + FLIGHT));
        if (fade <= 0) continue;
        M.at.copy(p); M.fwd.copy(s.fwd); M.up.copy(s.back); M.flap = flap(t); M.solid = fade; M.crumble = 0;
      } else {
        const end = 1.0 + h2 * (DUST - GONE - 1);
        if (go > end + 0.7) continue;
        where(t + 0.03, q);
        M.fwd.copy(q).sub(p);
        M.up.copy(p).normalize();
        if (M.fwd.lengthSq() < 1e-8) M.fwd.copy(s.fwd);
        M.fwd.normalize();
        M.up.addScaledVector(M.fwd, -M.up.dot(M.fwd) * 0.9999).normalize();
        M.at.copy(p); M.flap = 0.25 + 0.8 * Math.sin(this.now * (24 + 10 * h2) + h * 50); M.solid = there; M.crumble = go > 0 ? smooth(end, end + 0.7, go) : 0;
      }
      M.size = size; M.own = h3; M.glow = 1 + 0.6 * night;
      this.small.put(M);
      if (!sat && Math.random() < dt * (u > 0 && u < 1 ? 9 : 2)) this.spawn(p.clone(), V().set(rnd(0.3), rnd(0.3), rnd(0.3)), 0.7, 0.018, 0, (h4 < 0.4 ? silver : glow).clone().multiplyScalar(0.7 + 0.5 * day), 1, 0.25);
    }
    // The grass bows under the stream as it passes.
    const head = (t - SING) / (FLIGHT + 0.25);
    if (head > 0 && head < 1.15) {
      const at = this.onGround(s.feet.clone().lerp(s.at, Math.min(1, head)), 0);
      this.blasts.push({ at, crater: 0.01, burn: 0, front: 1.2 + 1.6 * ((t * 5) % 1), push: 0.7 * (1 - Math.max(0, head - 0.9) * 4), bend: 0 });
    }

    // ---- the great one
    if (wov > 0 && gone < 1) {
      M.at.copy(s.mid).addScaledVector(s.up, lift(t)); M.size = G; M.fwd.copy(s.fwd); M.up.copy(s.back); M.flap = flap(t); M.crumble = Math.max(1 - wov, gone); M.glow = 0.9 + 0.35 * BEATS.reduce((k, b) => k + (t > b ? Math.exp(-(t - b) * 4) : 0), 0); M.own = (s.key * 0.37) % 1; M.solid = 1;
      if (M.crumble < 0.001) M.crumble = 0;
      this.great.put(M);
    }
    // Each beat: a front through the grass, dust shaken off its wings.
    let latest = -1;
    BEATS.forEach((b, i) => { if (t > b) latest = i; });
    if (latest >= 0) {
      const g = t - BEATS[latest], r = ring(t, latest);
      if (r.k > 0.01) this.blasts.push({ at: s.at, crater: 0.01, burn: 0, front: r.out * (s.r + 4), push: 0.95 * r.k, bend: 0.03 * r.k });
      if (g < 0.5) for (let i = Math.floor(dt * this.n('dust') * (1 - g * 1.6) + Math.random()); i > 0; i--) {
        const [x, z] = perch(Math.floor(Math.random() * 999), 999);
        this.perched(s, x * 0.95, z, p);
        this.spawn(p.clone(), s.up.clone().multiplyScalar(-1.2 - Math.random() * 2.2).add(V().set(rnd(0.8), rnd(0.8), rnd(0.8))), 1.6 + Math.random() * 1.4, 0.035 + 0.04 * Math.random() ** 3, 0, (i % 3 ? glow : silver).clone().multiplyScalar(0.75 + 0.55 * day), 1.1, 0.2);
      }
    }
    const pr = pressed(t);
    this.soil.put(slot, s.at, s.flat, this.n('across') * (s.r / 6), pr, [0, 1, 2].map((i) => { const r = ring(t, i); return r.k > 0 ? r.out * (s.r + 5) : 0; }), day, this.now);
    // Its light on them, most by night.
    const li = this.n('greatLight') * (0.1 + 0.9 * night) * Math.max(wov * (1 - gone), 0.4 * pr.k * pr.drawn);
    if (li > 0.3) fires.push({ x: s.at.x + s.up.x * 3.4, y: s.at.y + s.up.y * 3.4, z: s.at.z + s.up.z * 3.4, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 16, flicker: 0, seed: 8590 + slot });
    if (t < 0 && s.palm) { const l2 = this.n('greatLight') * 0.4 * night * smooth(-CAST_S, -0.7, t); if (l2 > 0.3) fires.push({ x: palm.x, y: palm.y, z: palm.z, r: glow.r * l2, g: glow.g * l2, b: glow.b * l2, range: 8, flicker: 0, seed: 8596 }); }
  }

  /** The moth over one person's eyes: on its way there, sitting, or let go. How much it is there. */
  private mask(o: One, dt: number, d: number, day: number): number {
    const M = this.M, H = o.head, st = settles(o.t, o.h), up = o.feet.clone().normalize(), glow = lookColour(TRANCE_LOOK.glowColour), silver = lookColour(TRANCE_LOOK.silverColour);
    const way = Math.max(o.on, st.way), shut = Math.max(o.on, st.shut);
    if (shut >= 0.999) o.on = 1; // (a second song on one already held: it stays)
    if (way <= 0) { o.from = null; return 0; }
    if (!o.from) {
      let near: Song | null = null;
      for (const s of this.songs) if (!near || s.at.distanceTo(o.feet) < near.at.distanceTo(o.feet)) near = s;
      const [x, z] = perch(o.id * 7 + 3, 999);
      o.from = near && near.at.distanceTo(o.feet) < 14 && near.t < GONE ? this.perched(near, x, z, V()) : H.at.clone().addScaledVector(up, 2.5);
    }
    const seat = H.at.clone().addScaledVector(H.fwd, this.n('maskOut')).addScaledVector(H.up, -0.05), wide = this.n('mask') * Math.max(1, d / 55);
    // Its nose up along the brow, its back to the world: the wings close round the head.
    let k = 1, crumble = 0;
    const flutter = 0.35 + 0.7 * Math.sin(this.now * 30 + o.h * 50);
    if (o.gone > 0) {
      // Let go: up off the face, and to dust.
      const g = o.gone;
      M.at.copy(seat).addScaledVector(up, 0.9 * g * g + 0.3 * g).addScaledVector(H.fwd, 0.25 * Math.sin(g * 5) * Math.min(1, g * 3));
      M.fwd.copy(H.up).addScaledVector(H.fwd, 0.8 * smooth(0, 0.3, g)).normalize(); M.up.copy(H.fwd).addScaledVector(up, smooth(0, 0.3, g));
      M.flap = -0.8 * (1 - smooth(0, 0.15, g)) + flutter * smooth(0, 0.2, g);
      crumble = smooth(0.45, CRUMBLE_S * 0.95, g);
      if (Math.random() < dt * 40) this.spawn(M.at.clone().add(V().set(rnd(0.2), rnd(0.2), rnd(0.2))), up.clone().multiplyScalar(-0.2), 1, 0.018, 0, silver.clone().multiplyScalar(0.8 + 0.5 * day), 0.6, 0.3);
    } else {
      const w = way, bow = Math.sin(Math.PI * w);
      M.at.copy(o.from).lerp(seat, w).addScaledVector(up, bow * 0.5 * Math.sin(w * 9 + o.h * 9)).addScaledVector(H.fwd, bow * 0.8);
      const turn = smooth(0.6, 1, w);
      M.fwd.copy(seat).sub(o.from).normalize().lerp(H.up, turn).normalize();
      M.up.copy(up).lerp(H.fwd, turn);
      k = hold(o.left, o.h);
      // (Sitting, it opens and closes its wings a little, slowly.)
      M.flap = flutter * (1 - shut) + (this.n('shut') + 0.12 * Math.sin(this.now * 2.1 + o.h * 40) + (1 - k) * 0.5) * shut;
      crumble = Math.max(0, (1 - k) * 0.5);
    }
    M.up.addScaledVector(M.fwd, -M.up.dot(M.fwd)).normalize();
    M.size = wide * (0.75 + 0.25 * way); M.crumble = crumble; M.own = o.h; M.solid = 1; M.glow = 1.15 + 0.9 * (1 - day);
    this.small.put(M);
    if (o.gone > 0) return (1 - crumble) * 0.7;

    // ---- the thread that drifts from it toward her
    if (o.her && d < 130 && shut > 0) {
      const to = o.her.clone().sub(seat), far = to.length(), long = Math.min(this.n('thread'), far * 0.8), N = d < 60 ? 22 : 12, S = this.S;
      to.addScaledVector(up, -to.dot(up)).normalize();
      if (o.drift.lengthSq() < 0.01) o.drift.copy(to); else o.drift.lerp(to, 1 - Math.exp(-dt * 2));
      const side = V().crossVectors(up, o.drift).normalize(), root = H.at.clone().addScaledVector(H.up, 0.1).addScaledVector(H.fwd, -0.05);
      for (let i = 0; i < N; i++) {
        const f = i / (N - 1), a = this.now * 1.7 - f * 7 + o.h * 20;
        S.pts[i].copy(root).addScaledVector(o.drift, f * long).addScaledVector(up, 0.55 * f + 0.3 * Math.sin(a) * f).addScaledVector(side, 0.42 * Math.sin(a * 0.8 + 2) * f);
        S.wid[i] = 0.045 * Math.max(1, d / 45) * (1 - 0.6 * f);
        S.str[i] = shut * k * 0.7 * (1 - f) ** 1.1 * smooth(0, 0.06, f);
      }
      S.ribbon(N, o.h);
    }
    // ---- dust off the hand that strikes and the feet that walk
    if (d < 100 && shut > 0) {
      const bright = 0.7 + 0.5 * day;
      if (o.busy && Math.random() < dt * this.n('handDust')) this.spawn(H.hand.clone().add(V().set(rnd(0.08), rnd(0.08), rnd(0.08))), V().set(rnd(0.15), rnd(0.15), rnd(0.15)), 0.8, 0.02, 0, (Math.random() < 0.4 ? silver : glow).clone().multiplyScalar(bright), 0.8, 0.25);
      if (o.speed > 0.3 && Math.random() < dt * this.n('footDust')) this.spawn(o.feet.clone().addScaledVector(up, 0.08 + 0.2 * Math.random()).add(V().set(rnd(0.18), rnd(0.18), rnd(0.18))), up.clone().multiplyScalar(0.25), 1.3, 0.02, 0, (Math.random() < 0.3 ? silver : glow).clone().multiplyScalar(bright), 0.8, -0.05);
      if (Math.random() < dt * 2) this.spawn(seat.clone().add(V().set(rnd(0.2), rnd(0.2), rnd(0.2))), up.clone().multiplyScalar(-0.15), 1.1, 0.014, 0, silver.clone().multiplyScalar(bright), 0.5, 0.15);
    }
    return shut * k;
  }
}
