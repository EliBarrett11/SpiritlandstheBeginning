/**
 * Shadow Host's look (steps 165, 245): she steals the shadows of the world and they stand up as warriors. Her own shadow
 * reaches out and lifts its arms, a small black moon slides over the place in a ring of cold fire and the daylight dims;
 * the shadows of trees, rocks and people near by come loose and run over the grass like ink into one pool, still as
 * black glass, with stars deep inside it. Hands grip its brim, and they climb out. To the player who called them they are
 * shadows still, bodies of smoke with cold eyes that leave dark footprints; to everyone else the dark runs off them and
 * they look real. One blow, and one splits open like an empty cloak and falls away in black rags and ash.
 *
 * When: hostRun.ts. On the ground: hostGround.ts. Moon and hands: hostShapes.ts. The dimmed light: eclipse.ts. Their
 * bodies: people.ts. Numbers and colours: HOST_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import type { Hollow } from './blast';
import { across } from './callGround';
import { setDusk, type Dusk } from './eclipse';
import type { FireSource } from './fireLight';
import { HostGround } from './hostGround';
import { CAST_S, CLIMB_S, OVER, RAGS_S, climbs, dusk, hands, herShadow, moon, ownOf, pool, rag, smooth, starts, stolen } from './hostRun';
import { BlackMoon, Hands } from './hostShapes';
import { HOST_LOOK, lookColour, lookNum } from './spellLooks';
import { spellSight } from './spellSight';
import { Strands } from './strands';
import { R } from './terrainMath';
import { Wisps } from './wisps';

/** A cast under way: key, her feet, the target, seconds into it. */
export interface HostCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number }
/** Where they rose: id, centre, seconds since. */
export interface HostLand { id: number; at: THREE.Vector3; t: number }
/** One of them: feet, the way it faces, whose, seconds since they rose, seconds left. */
export interface HostOne { id: number; feet: THREE.Vector3; face: THREE.Vector3; own: boolean; t: number; left: number }
/** Something near by that has a shadow to steal: where, how wide (m). */
export interface Shadowed { at: THREE.Vector3; r: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const FAR_M = 260, CALLS = 3, STEALS = 18, V = (): THREE.Vector3 => new THREE.Vector3();
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const own = (i: number, k: number): number => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

interface Call { key: number; id: number; at: THREE.Vector3; up: THREE.Vector3; feet: THREE.Vector3; side: THREE.Vector3; moonAt: THREE.Vector3; t: number; seen: number; lost: number; from: { at: THREE.Vector3; r: number; way: THREE.Vector3; h: number }[] }
interface Walker { feet: THREE.Vector3; face: THREE.Vector3; own: boolean; left: number; seen: number; walked: number; foot: number; since: number; go: number }
interface Burst { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; drains: boolean; seed: number }

export class HostFx {
  readonly group = new THREE.Group();
  readonly counts = { shades: 0, calls: 0, bursts: 0 };
  /** Where no plant stands: in the glass (blast.ts). */
  readonly hollows: Hollow[] = [];
  private readonly S: Strands;
  private readonly smoke: Wisps;
  private readonly soil: HostGround;
  private readonly moons: BlackMoon[];
  private readonly grips: Hands;
  private calls: Call[] = [];
  private bursts: Burst[] = [];
  private readonly walkers = new Map<number, Walker>();
  private t = 0;
  private frame = 0;
  private warm = false;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number, private readonly dayAt: (p: THREE.Vector3) => number = () => 1, private readonly shadowed: (at: THREE.Vector3, r: number) => Shadowed[] = () => []) {
    this.group.name = 'shadow-host';
    const dark = lookColour(HOST_LOOK.darkColour);
    this.S = new Strands('shadow-host', { core: dark, glow: dark, deep: dark, coreK: 1, glowK: 1, pace: 0.7 }, 9000);
    this.smoke = new Wisps('shadow-smoke', dark, lookColour(HOST_LOOK.smokeColour), 260);
    this.soil = new HostGround(ground, CALLS);
    this.moons = Array.from({ length: CALLS }, () => new BlackMoon());
    this.grips = new Hands(CALLS * 20);
    this.group.add(this.soil.group, this.S.mesh, this.smoke.mesh, this.grips.mesh, ...this.moons.map((m) => m.mesh));
  }

  /** While the game loads everything here is drawn once. */
  prepare(on: boolean): void { this.warm = on; }
  private n(k: string): number { return lookNum(HOST_LOOK, k); }
  private lift(x: THREE.Vector3, h: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + Math.max(0, this.ground(x.x / l, x.y / l, x.z / l)) + h);
  }

  private begun(key: number, id: number, to: THREE.Vector3, feet: THREE.Vector3, cam: THREE.Vector3): Call {
    const at = this.lift(to.clone(), 0), up = at.clone().normalize(), flat = at.clone().sub(cam);
    flat.addScaledVector(up, -flat.dot(up));
    if (flat.lengthSq() < 0.01) flat.copy(across(up)[0]);
    flat.normalize();
    // Whose shadows it takes: the nearest first, and none from the middle of the pool itself.
    const near = this.shadowed(at, 17).map((s) => ({ ...s, d: s.at.distanceTo(at) })).filter((s) => s.d > 2.5).sort((a, b) => a.d - b.d).slice(0, STEALS);
    const from = near.map((s, i) => { const way = at.clone().sub(s.at); way.addScaledVector(up, -way.dot(up)).normalize(); return { at: s.at.clone(), r: s.r, way, h: own(i, 5) }; });
    const c: Call = { key, id, at, up, feet: this.lift(feet.clone(), 0), side: V().crossVectors(flat, up), moonAt: at.clone().addScaledVector(up, this.n('high')).addScaledVector(flat, this.n('behind')), t: -CAST_S, seen: this.frame, lost: 0, from };
    this.calls.push(c);
    return c;
  }

  /** dt: effect time (slowed with the game). pops: phantoms gone since the last frame. */
  update(dt: number, camera: THREE.Camera, casts: readonly HostCast[], lands: readonly HostLand[], people: readonly HostOne[], pops: readonly THREE.Vector3[], fires: FireSource[] = []): void {
    this.frame++;
    this.t += dt;
    this.hollows.length = 0;
    const cam = V().setFromMatrixPosition(camera.matrixWorld), day = this.dayAt(cam), dusks: Dusk[] = [];
    this.S.begin(camera, this.t); this.soil.begin(this.warm); this.grips.begin();
    for (const m of this.moons) m.mesh.visible = this.warm;

    for (const c of this.calls) if (c.id >= 0) c.t += dt;
    for (const q of casts) {
      const c = this.calls.find((x) => x.key === q.key) ?? this.begun(q.key, -1, q.to, q.feet, cam);
      c.t = Math.min(0, q.t - CAST_S); c.seen = this.frame; c.feet.copy(this.lift(q.feet.clone(), 0));
    }
    for (const z of lands) {
      if (z.t > OVER) continue;
      let c = this.calls.find((x) => x.id === z.id);
      if (!c) {
        const p = this.lift(z.at.clone(), 0);
        c = this.calls.find((x) => x.id < 0 && x.at.distanceTo(p) < 3) ?? this.begun(-1 - z.id, z.id, z.at, z.at, cam);
        c.id = z.id;
        c.t = z.t;
      }
    }
    // (A cast broken off lets go of what it has.)
    for (const c of this.calls) if (c.id < 0 && c.seen < this.frame) c.lost += dt;
    this.calls = this.calls.filter((c) => c.t < OVER && c.lost < 0.8).slice(-CALLS);
    this.calls.forEach((c, i) => { if (cam.distanceTo(c.at) < FAR_M) this.call(c, i, dt, camera, day, dusks, fires); });
    setDusk(dusks);

    this.host(dt, cam, people);
    for (const x of pops) this.gone(x, cam, day);
    for (const b of this.bursts) { b.t += dt; this.rags(b); }
    this.bursts = this.bursts.filter((b) => b.t < RAGS_S);
    this.smoke.update(dt, camera);
    this.soil.marks.update(dt, this.warm);
    this.grips.end(this.warm);
    this.S.end();
    this.counts.shades = people.length; this.counts.calls = this.calls.length; this.counts.bursts = this.bursts.length;
  }

  private call(c: Call, i: number, dt: number, camera: THREE.Camera, day: number, dusks: Dusk[], fires: FireSource[]): void {
    const t = c.t, k = 1 - smooth(0, 0.7, c.lost), m = moon(t), wide = pool(t) * k, bright = this.n('nightGlow') + (1 - this.n('nightGlow')) * day;
    dusks.push({ at: c.at, r: this.n('duskReach'), deep: dusk(t) * k * this.n('dusk') * (0.35 + 0.65 * day) });
    this.moons[i].put(c.moonAt.clone().addScaledVector(c.side, m.way * 5.5).addScaledVector(c.up, -Math.abs(m.way) * 1.2), camera, this.n('moon'), m.way, m.there * k, day, this.t + c.key % 97);
    if (t < 0) this.soil.reach(i, c.feet, c.at, { ...herShadow(t), gone: Math.max(herShadow(t).gone, 1 - k) }, this.t);
    this.soil.pool(i, c.at, t < 0 ? stolen(t) : 1, this.n('pool') * wide, bright * k, day, smooth(0.5, 0.95, wide) * m.there, this.t);
    // (No grass stands in the glass; it comes up again as the pool closes.)
    if (wide > 0.05) this.hollows.push({ at: c.at, r: this.n('pool') * wide * 1.02 });
    if (c.lost === 0) this.steal(c, t);
    // Its cold light on the people and the grass round it.
    const lit = m.there * k * (0.5 + 0.5 * wide);
    if (lit > 0.02 && spellSight.sees(c.at)) { const l = lookColour(HOST_LOOK.lightColour), g = lit * (3 + 7 * (1 - day)), x = c.at.clone().addScaledVector(c.up, 2.4); fires.push({ x: x.x, y: x.y, z: x.z, r: l.r * g, g: l.g * g, b: l.b * g, range: 13, flicker: 0.06, seed: 3 + i }); }
    // Smoke stands low over the glass while they climb.
    if (t > -1 && t < 2 && Math.random() < dt * 9 * k) { const a = Math.random() * 6.28, q = Math.sqrt(Math.random()) * this.n('pool') * wide, [e1, e2] = across(c.up); this.smoke.add(this.lift(c.at.clone().addScaledVector(e1, Math.cos(a) * q).addScaledVector(e2, Math.sin(a) * q), 0.25), c.up.clone().multiplyScalar(0.35), 0.7, 0.8, 1.3, 0.4); }
  }

  /** The shadows of what stands near: each comes loose at its foot, stretches, and runs to the pool like spilt ink. */
  private steal(c: Call, t: number): void {
    const S = this.S, f0 = stolen(t);
    if (f0 <= 0 || f0 >= 1) return;
    const n = 26, side = V();
    c.from.forEach((s, j) => {
      const u = Math.min(1, Math.max(0, (f0 - s.h * 0.2) / 0.8)), head = smooth(0, 0.82, u) ** 1.3, tail = smooth(0.3, 1, u) ** 1.2, long = s.at.distanceTo(c.at);
      if (head - tail < 0.01) return;
      side.crossVectors(c.up, s.way);
      for (const [w0, off] of [[1, 0], [0.4, 0.5], [0.3, -0.6]]) {
        for (let i = 0; i < n; i++) {
          const e = i / (n - 1), f = tail + (head - tail) * e, mid = Math.sin(f * Math.PI), sway = (Math.sin(f * long * 0.55 + s.h * 9) * 0.8 + Math.sin(f * long * 1.4 - this.t * 2 + j) * 0.3 + off * (1.3 + s.r)) * mid;
          this.lift(S.pts[i].copy(s.at).lerp(c.at, f * 0.93).addScaledVector(side, sway), 0.11);
          // (Fat at the head, like a drop, and drawn out thin behind.)
          S.wid[i] = w0 * (0.2 + Math.min(1.6, 0.6 + s.r * 0.7) * (0.18 + 0.82 * e ** 1.6) * Math.sqrt(Math.max(0, 1 - Math.max(0, (e - 0.86) / 0.14) ** 2)));
          S.str[i] = Math.min(1, e * 5) * smooth(0, 0.08, u);
        }
        S.ribbon(n, (j * 0.137) % 1, true);
      }
    });
  }

  private host(dt: number, cam: THREE.Vector3, people: readonly HostOne[]): void {
    for (const p of people) {
      let w = this.walkers.get(p.id);
      if (!w) this.walkers.set(p.id, w = { feet: p.feet.clone(), face: p.face.clone(), own: p.own, left: p.left, seen: 0, walked: 0, foot: 1, since: 0, go: 0 });
      const went = w.feet.distanceTo(p.feet), h = ownOf(p.id), up = p.feet.clone().normalize(), d = cam.distanceTo(p.feet);
      w.feet.copy(p.feet); w.face.copy(p.face); w.left = p.left; w.seen = this.frame;
      if (d > 160) continue;
      const face = p.face.clone().addScaledVector(up, -p.face.dot(up)).normalize(), side = V().crossVectors(up, face);
      // Climbing out: two hands, then the dark streaming off its shoulders.
      if (p.t < CLIMB_S) {
        const g = hands(p.t, h), y = climbs(p.t, h);
        if (g.up > 0 && g.gone < 1) for (const m of [1, -1]) this.grips.put({ at: this.lift(p.feet.clone().addScaledVector(face, 0.42).addScaledVector(side, m * 0.27), 0.05), up, fwd: face, mirror: m, rise: g.up * (1 - g.gone), grip: g.grip, k: 1 });
        if (p.t > starts(h) + 0.4 && Math.random() < dt * 11) this.smoke.add(p.feet.clone().addScaledVector(up, Math.max(0.1, y + 1.5 * Math.random())).add(V().set(rnd(0.25), rnd(0.25), rnd(0.25))), up.clone().multiplyScalar(-0.5), 0.35, 0.45, 0.6, 0.55);
        continue;
      }
      if (!p.own) continue;
      // (Only their own side sees what comes off them, and the dark they tread into the grass.)
      // (How fast: from where it was; the rules move them ten times a second.)
      w.since += dt;
      if (went > 0.004 || w.since > 0.35) { w.go += (Math.min(6, went / Math.max(0.05, w.since)) - w.go) * 0.6; w.since = 0; }
      const v = w.go, vel = face.clone().multiplyScalar(v);
      if (Math.random() < dt * this.n('trail') * (v > 0.5 ? 1 : 0.25) * (p.left < 5 ? 1.6 : 1)) this.smoke.add(p.feet.clone().addScaledVector(up, 0.25 + Math.random() * 1.0).addScaledVector(vel, -0.09), up.clone().multiplyScalar(0.3).addScaledVector(vel, 0.15), 0.4, 0.7, 0.9, 0.5);
      if (v > 0.3 && went < 3) {
        w.walked += went;
        const stride = 0.6 + v * 0.12;
        // (None on the glass while it is open.)
        if (w.walked > stride && d < 90 && !this.hollows.some((q) => q.at.distanceTo(p.feet) < q.r)) { w.walked = 0; w.foot = -w.foot; this.soil.marks.put(p.feet, face, 0, 1.1, 1.5); this.soil.marks.put(p.feet, face, w.foot, 0.6, 3.2); }
      }
    }
    for (const [id, w] of this.walkers) if (w.seen < this.frame - 30) this.walkers.delete(id);
  }

  /** Struck, or its time is up. */
  private gone(x: THREE.Vector3, cam: THREE.Vector3, day: number): void {
    if (cam.distanceTo(x) > FAR_M) return;
    let who: Walker | null = null, best = 2.5;
    for (const w of this.walkers.values()) { const d = w.feet.distanceTo(x); if (w.seen < this.frame && d < best) { best = d; who = w; } }
    const at = this.lift((who?.feet ?? x).clone(), 0), up = at.clone().normalize(), done = !!who && who.left < 0.35, [e1] = across(up);
    if (who) { e1.copy(who.face).addScaledVector(up, -who.face.dot(up)).normalize(); this.walkers.forEach((w, id) => { if (w === who) this.walkers.delete(id); }); }
    this.soil.marks.put(at, e1, 0, done ? 1.5 : 2.6, done ? 1.4 : 3.2);
    // (Its own side has seen it sink into its own shadow already.)
    if (done && who!.own) return;
    if (this.bursts.length >= 12) this.bursts.shift();
    this.bursts.push({ at, up, e1, e2: up.clone().cross(e1), t: 0, drains: done, seed: Math.random() * 100 });
    const l = lookColour(HOST_LOOK.lightColour), g = 0.5 + 0.7 * day;
    for (let i = 0; i < 4; i++) this.smoke.add(at.clone().addScaledVector(up, 0.4 + i * 0.35).add(V().set(rnd(0.2), rnd(0.2), rnd(0.2))), V().set(rnd(1), rnd(1), rnd(1)).addScaledVector(up, 0.3), 0.6, 0.9, 0.7, 0.6);
    for (let i = 0; i < (done ? 5 : 30); i++) this.smoke.add(at.clone().addScaledVector(up, 0.3 + Math.random() * 1.4), V().set(rnd(3), rnd(3), rnd(3)).addScaledVector(up, 0.6), 0.06 + Math.random() * 0.1, 0, 0.7 + Math.random() * 0.8, 1);
    if (!done) for (let i = 0; i < 9; i++) this.spawn(at.clone().addScaledVector(up, 0.9 + Math.random() * 0.8), V().set(rnd(2.4), rnd(2.4), rnd(2.4)), 0.3 + Math.random() * 0.3, 0.024, 0, l.clone().multiplyScalar(1.6 * g), 1.4, -0.5);
  }

  /** An empty cloak splitting open: rags that swing out, hang, and fall into the ground. */
  private rags(b: Burst): void {
    const S = this.S, N0 = 12, n = 28, x = V(), out = V();
    for (let j = 0; j < N0; j++) {
      const a = (j / N0) * 6.283 + (own(j, b.seed) - 0.5) * 0.4, h = own(j, b.seed + 1), h2 = own(j, b.seed + 2), foot = 0.15 + 0.7 * h2, top = Math.min(1.75, foot + 0.6 + 0.8 * h), way = 0.5 + 0.9 * h;
      out.copy(b.e1).multiplyScalar(Math.cos(a) * 1.2).addScaledVector(b.e2, Math.sin(a));
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), r = rag(b.t, f, b.drains), flap = Math.sin(f * 5 + b.t * 9 + h * 6) * 0.14 * Math.min(1, b.t * 4) * r.k;
        x.copy(b.at).addScaledVector(out, 0.17 + r.out * way + flap * 0.6).addScaledVector(b.e1, Math.sin(a) * -flap).addScaledVector(b.e2, Math.cos(a) * flap);
        this.lift(S.pts[i].copy(x), 0.07 + (foot + (top - foot) * f) * r.high + (r.high > 0 ? 0.25 * Math.sin(Math.min(1, b.t * 2.4) * Math.PI) * f * h : 0));
        // (Broad like cloth at the shoulder, torn to a point below.)
        S.wid[i] = (0.16 + 0.2 * h2) * Math.max(0, Math.sin(Math.min(1, f * 0.97 + 0.015) * Math.PI)) ** 0.65 * (0.82 + 0.18 * Math.sin(f * 8 + h * 20) + 0.1 * Math.sin(f * 21 + h2 * 9)) * (0.35 + 0.65 * r.k);
        S.str[i] = r.k * 3;
      }
      S.ribbon(n, h, false);
    }
  }
}
