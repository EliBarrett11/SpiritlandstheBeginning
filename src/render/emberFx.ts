/**
 * Ember Rain's look (step 251, Elliott's plan): the sky becomes the underside of a great hearth. She strikes her staff and
 * sparks stream up from it; the daylight over the place turns to copper and a lid of smoke draws over it, coals breathing
 * in its cracks. Embers drift down first, then streaks of fire, and great burning coals that burst, bounce and roll. Fire
 * creeps through the grass from each and leaves it black. Then the lid burns through, ash falls like snow, and the land
 * slowly turns green again. The rules' storm, its stones and who burns are as they were. Graphics only.
 *
 * Its timing: emberRun.ts. The sky: emberLid.ts. What falls: emberDrops.ts, emberCoals.ts. The ground: emberGround.ts.
 */
import * as THREE from 'three/webgpu';
import { across } from './callGround';
import { Debris } from './debris';
import { otherDusks } from './eclipse';
import { CAST_S, FIRE_OUT, LAST, OVER, ash, copper, cover, drift, fallen, heat, hole, smooth, streaks } from './emberRun';
import { EmberCoals } from './emberCoals';
import { EmberDrops } from './emberDrops';
import { EmberGround } from './emberGround';
import { EmberLid, LIDS } from './emberLid';
import { EMBER_LOOK, lookColour, lookNum } from './spellLooks';
import { spellSight } from './spellSight';
import { BURNS } from './swell';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** An Ember Rain being cast (key per cast; the target; seconds into it; her staff's head). */
export interface EmberCast { key: number; at: THREE.Vector3; t: number; staff: THREE.Vector3 | null }
/** A storm the rules have going (id; centre; radius m; seconds since it began, seconds it lasts). */
export interface EmberStorm { id: number; at: THREE.Vector3; r: number; t: number; last: number }
/** A big coal falling (id; where it lands; 0..1 of its fall). */
export interface EmberClump { id: number; at: THREE.Vector3; k: number }
type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

interface Storm { key: number; id: number; at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; r: number; t: number; seed: number; high: number; lost: number; seen: boolean; sparks: number; flames: number; smoke: number; bare?: boolean }
interface Falling { to: THREE.Vector3; from: THREE.Vector3; k: number; size: number; axis: THREE.Vector3; seed: number; owed: number; storm: Storm | null }
interface Flash { at: THREE.Vector3; t: number }

/** Where in a storm's time a place burnt without one begins (s). */
const BARE = LAST - 3;
const SMOKE0 = new THREE.Color(0.05, 0.045, 0.04), SMOKE1 = new THREE.Color(0.16, 0.15, 0.14);
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class EmberFx {
  readonly group = new THREE.Group();
  readonly counts = { storms: 0, coals: 0 };
  private readonly lid = new EmberLid();
  private readonly drops = new EmberDrops(LIDS);
  private readonly coals: EmberCoals;
  private readonly soil: EmberGround;
  private readonly debris: Debris;
  private storms: Storm[] = [];
  private readonly falls = new Map<number, Falling>();
  private flashes: Flash[] = [];
  private time = 0;
  private warm = false;
  /** Heat haze for main.ts's shimmer: where (world), how high (m) and how strong (0..1); strength 0 = none. */
  readonly haze = { at: V(), height: 6, strength: 0 };
  private readonly q = new THREE.Quaternion();
  private readonly p = V();

  constructor(private readonly fire: FireFx, private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number, private readonly dayAt: (p: THREE.Vector3) => number) {
    this.coals = new EmberCoals(ground);
    this.soil = new EmberGround(ground, this.n('radius') * 1.35);
    this.debris = new Debris('ember', new THREE.Color(0.06, 0.045, 0.032), new THREE.Color(0.12, 0.1, 0.085), new THREE.Color(0.1, 0.12, 0.04), lookColour(EMBER_LOOK.flameColour), ground);
    this.group.add(this.soil.group, this.lid.group, this.drops.group, this.coals.group, this.debris.group);
    this.group.name = 'ember-rain';
  }
  /** Every part is drawn once behind the loading screen, so none is built at its first use. */
  prepare(on: boolean): void { this.warm = on; }

  private n(k: string): number { return lookNum(EMBER_LOOK, k); }
  private onGround(p: THREE.Vector3, lift: number, out = V()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + Math.max(0, this.ground(out.x, out.y, out.z)) + lift);
  }
  private inside(s: Storm, r: number): THREE.Vector3 {
    const a = Math.random() * 6.283, d = r * Math.sqrt(Math.random()), e2 = V().crossVectors(s.up, s.e1);
    return this.onGround(s.at.clone().addScaledVector(s.e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), 0);
  }
  private begun(key: number, id: number, where: THREE.Vector3, r: number, t: number): Storm {
    const at = this.onGround(where, 0), up = at.clone().normalize();
    const s: Storm = { key, id, at, up, e1: across(up)[0], r, t, seed: Math.random() * 50, high: this.n('skyHeight'), lost: 0, seen: true, sparks: 0, flames: 0, smoke: 0 };
    if (this.storms.length >= BURNS) { const o = this.storms.splice(Math.max(0, this.storms.findIndex((x) => x.bare)), 1)[0]; if (o.id) this.over.add(o.id); }
    this.storms.push(s);
    // (Its ground picture is whichever no other has: they keep their places by `slot`.)
    this.slots.set(s, Array.from({ length: BURNS }, (_, k) => k).find((k) => ![...this.slots].some(([o, i]) => i === k && this.storms.includes(o) && o !== s)) ?? 0);
    for (const o of this.slots.keys()) if (!this.storms.includes(o)) this.slots.delete(o);
    this.soil.clear(this.slots.get(s)!);
    return s;
  }
  /** Step 252: the Night Drake's breath: fire in the grass round `mid` with no storm over it, caught at p, `wide` m at once. `key`: one for each breath. */
  scorch(key: number, mid: THREE.Vector3, p: THREE.Vector3, wide: number): void {
    const id = -1e9 - key;
    let s = this.storms.find((x) => x.id === id);
    if (!s) { s = this.begun(id, id, mid, this.n('radius'), BARE); s.bare = true; }
    if (s.t < FIRE_OUT) this.soil.light(this.slots.get(s) ?? 0, s.at, p, s.t, wide, s.r * 1.15);
  }
  private readonly slots = new Map<Storm, number>();
  private readonly over = new Set<number>();

  /** dt: effect time (slowed with the game); realDt: wall time (smoke and fire particles live in it). */
  update(dt: number, camera: THREE.Camera, casts: EmberCast[], storms: EmberStorm[], clumps: EmberClump[], burning: THREE.Vector3[], fireSrc: FireSource[], realDt = dt): void {
    this.time += dt;
    const real = Math.min(realDt, 0.1), cam = camera.position;
    this.lid.begin(this.time, this.warm); this.drops.begin(this.warm); this.soil.begin(this.warm); this.coals.begin(this.time);
    otherDusks.length = 0;
    for (const s of this.storms) s.seen = false;
    for (const c of casts) {
      const s = this.storms.find((x) => x.key === c.key) ?? this.begun(c.key, 0, c.at, this.n('radius'), c.t - CAST_S);
      s.t = Math.min(0, c.t - CAST_S); s.seen = true;
      if (c.staff && cam.distanceTo(c.staff) < 120) this.stream(s, c, dt);
    }
    for (const id of this.over) if (!storms.some((s) => s.id === id)) this.over.delete(id);
    for (const z of storms) {
      if (this.over.has(z.id)) continue;
      let s = this.storms.find((x) => x.id === z.id);
      if (!s) {
        const at = this.onGround(z.at, 0);
        s = this.storms.find((x) => !x.id && x.at.distanceTo(at) < 4) ?? this.begun(-z.id, z.id, z.at, z.r, z.t);
        s.id = z.id; s.r = z.r;
        this.over.delete(z.id);
      }
      s.t = z.t; s.seen = true;
    }
    for (const s of this.storms) if (!s.seen) { if (s.id) s.t += dt; else s.lost += dt; }
    this.storms = this.storms.filter((s) => s.t < OVER && s.lost < 0.9);
    this.haze.strength = 0;
    // The two the player is nearest to have a sky; every one has its ground.
    const near = [...this.storms].filter((s) => !s.bare && s.t < LAST + 15).sort((a, b) => a.at.distanceTo(cam) - b.at.distanceTo(cam)).slice(0, LIDS);
    for (const s of this.storms) this.one(s, near.indexOf(s), real, cam, fireSrc);
    this.stones(clumps, dt, real, cam);
    for (const f of this.flashes) {
      f.t += dt;
      const k = Math.exp(-f.t / 0.16) * this.n('burstLight'), c = lookColour(EMBER_LOOK.flameColour);
      fireSrc.push({ x: f.at.x, y: f.at.y, z: f.at.z, r: c.r * k, g: c.g * k, b: c.b * k, range: 14, flicker: 0.2, seed: 8300 });
    }
    this.flashes = this.flashes.filter((f) => f.t < 0.6);
    // People on fire.
    for (const p of burning) {
      if (Math.random() < real * 30) this.fire.licks(p, 1, 0.3, 0.42);
      if (Math.random() < real * 7) this.fire.puffs(p, 1, 0.2, 0.3, 1.6, SMOKE0, SMOKE1, 0.6, 0.8);
    }
    this.coals.update(dt, this.warm, (x) => this.alight(x, 0.25));
    this.debris.day = 0.08 + 0.92 * (this.storms.length ? this.dayAt(this.storms[0].at) : 1);
    this.debris.update(dt, camera);
    this.counts.storms = this.storms.length; this.counts.coals = this.coals.list.length;
  }

  /** Sparks that stream from her staff's head up into the sky over the place. */
  private stream(s: Storm, c: EmberCast, dt: number): void {
    const from = c.staff!, to = s.at.clone().addScaledVector(s.up, s.high), way = to.sub(from), hot = lookColour(EMBER_LOOK.hotColour), flame = lookColour(EMBER_LOOK.flameColour);
    s.sparks += dt * this.n('streamRate') * smooth(0.05, 0.45, c.t);
    for (; s.sparks >= 1; s.sparks--) {
      // (It leaves slowly, is drawn up faster and faster, and gets there as it goes out.)
      const life = 0.8 + Math.random() * 0.6, drag = -2.6, aim = way.clone().add(V(rnd(4.5), rnd(4.5), rnd(4.5)));
      const v = aim.multiplyScalar(drag / (1 - Math.exp(-drag * life))).add(V(rnd(0.5), rnd(0.5), rnd(0.5)));
      this.spawn(from.clone().add(V(rnd(0.12), rnd(0.12), rnd(0.12))), v, life, 0.09 + Math.random() * 0.1, -0.05, (Math.random() < 0.35 ? hot : flame).clone().multiplyScalar(2.6), drag);
    }
  }

  private one(s: Storm, sky: number, real: number, cam: THREE.Vector3, fireSrc: FireSource[]): void {
    const t = s.t, gone = 1 - smooth(0, 0.8, s.lost), day = this.dayAt(s.at), slot = this.slots.get(s) ?? 0, hot = s.bare ? 0 : heat(t) * gone, d = cam.distanceTo(s.at);
    if (sky >= 0 && d < 260) {
      this.lid.put(sky, { at: s.at, up: s.up, e1: s.e1, high: s.high, r: s.r, cover: cover(t) * gone, hole: hole(t), heat: hot, light: 0.04 + 0.96 * day, seed: s.seed });
      this.drops.put(sky, { at: s.at, up: s.up, e1: s.e1, high: s.high, r: s.r, t, drift: drift(t) * gone, streaks: streaks(t), ash: ash(t), light: day, seed: s.seed });
    }
    const dim = s.bare ? 0 : copper(t) * gone;
    if (dim > 0.01 && spellSight.sees(s.at)) otherDusks.push({ at: s.at, r: s.r * 2, deep: dim * this.n('copper') * (0.25 + 0.75 * day), copper: true });
    if (t > -0.2) this.soil.put(slot, s.at, t, day, s.seed);
    // The coals' light on the land: broad from above, and restless.
    if (hot > 0.02 && hole(t) < 1) {
      const li = this.n('light') * hot * (1 - hole(t)) * (0.2 + 0.8 * (1 - day)), c = lookColour(EMBER_LOOK.flameColour), e2 = V().crossVectors(s.up, s.e1);
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + s.seed, x = this.p.copy(s.at).addScaledVector(s.e1, Math.cos(a) * s.r * 0.5).addScaledVector(e2, Math.sin(a) * s.r * 0.5).addScaledVector(s.up, 6.5);
        fireSrc.push({ x: x.x, y: x.y, z: x.z, r: c.r * li, g: c.g * li, b: c.b * li, range: s.r * 1.7 + 6 + 10 * (1 - day), flicker: 0.25, seed: 8100 + slot * 7 + k });
      }
    }
    if (d > 170 || !spellSight.sees(s.at)) return;
    const h = Math.min(1, (s.bare ? 0 : copper(t)) + 0.4 * smooth(1, 4, t) * (1 - smooth(LAST, FIRE_OUT, t))) * Math.min(1, Math.max(0, (90 - d) / 50));
    if (h * this.n('haze') > this.haze.strength) { this.haze.strength = h * this.n('haze'); this.haze.at.copy(s.at).addScaledVector(s.up, 3); this.haze.height = s.r * 1.2; }
    // Low flames along the creeping line, a little smoke from them, and sparks where the embers land.
    if (t > 0 && t < FIRE_OUT) {
      s.flames += real * this.n('creepFlames') * smooth(FIRE_OUT, FIRE_OUT - 2, t) * 9;
      for (; s.flames >= 1; s.flames--) {
        const x = this.soil.front(slot, s.at, t, V());
        if (!x) continue;
        this.fire.licks(x.addScaledVector(s.up, 0.12), 1, 0.1, 0.24);
        if (Math.random() < 0.06) this.fire.cloud(x, s.up.clone().multiplyScalar(1.4 + Math.random()).add(V(rnd(0.4), rnd(0.4), rnd(0.4))), 0.5, 0.9, 2.2 + Math.random(), SMOKE0, SMOKE1, 0.4, 0.4);
      }
      const rain = s.bare ? 0 : streaks(t);
      if (Math.random() < real * 55 * rain) {
        const x = this.inside(s, s.r), n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.spawn(x.clone().addScaledVector(s.up, 0.05), V(rnd(1.8), rnd(1.8), rnd(1.8)).addScaledVector(s.up, 1.2 + Math.random() * 2), 0.3 + Math.random() * 0.35, 0.045, -0.03, lookColour(EMBER_LOOK.flameColour).clone().multiplyScalar(2.6), 1, -7);
      }
      s.smoke += real * this.n('smokeRate') * rain;
      for (; s.smoke >= 1; s.smoke--) this.debris.plume(this.inside(s, s.r * 0.9).addScaledVector(s.up, 0.6), s.up.clone().multiplyScalar(2 + Math.random() * 1.5).add(V(rnd(0.6), rnd(0.6), rnd(0.6))), 1.1, 1.3, 2.6 + Math.random() * 1.4, 0.42, 0.9);
    }
  }

  /** Sets the grass alight at x, in every storm it lies in. */
  private alight(x: THREE.Vector3, wide: number): void {
    for (const s of this.storms) if (s.id && !s.bare && s.t > 0 && s.t < FIRE_OUT && s.at.distanceTo(x) < s.r * 1.3) { this.soil.light(this.slots.get(s) ?? 0, s.at, x, s.t, wide, s.r * 0.98); break; }
  }

  /** The rules' stones: great coals that break out of the lid, trailing fire and black smoke, and burst where they land. */
  private stones(clumps: EmberClump[], dt: number, real: number, cam: THREE.Vector3): void {
    for (const c of clumps) {
      let f = this.falls.get(c.id);
      if (!f) {
        const to = this.onGround(c.at, 0.1), storm = this.storms.filter((s) => s.id && !s.bare).sort((a, b) => a.at.distanceTo(to) - b.at.distanceTo(to))[0] ?? null, up = to.clone().normalize(), [e1, e2] = across(up);
        f = { to, from: to.clone().addScaledVector(up, storm ? storm.high : this.n('skyHeight')).addScaledVector(e1, 4 + rnd(1.5)).addScaledVector(e2, rnd(2)), k: 0, size: this.n('coalSize') * (0.75 + Math.random() * 0.5), axis: V(rnd(1), rnd(1), rnd(1)).normalize(), seed: Math.random() * 30, owed: 0, storm };
        this.falls.set(c.id, f);
        // It tears a rag of smoke and sparks out of the lid.
        if (cam.distanceTo(to) < 170) for (let i = 0; i < 9; i++) this.spawn(f.from.clone().add(V(rnd(0.8), rnd(0.8), rnd(0.8))), V(rnd(2), rnd(2), rnd(2)).addScaledVector(up, -4), 0.7 + Math.random() * 0.5, 0.08, -0.05, lookColour(EMBER_LOOK.flameColour).clone().multiplyScalar(2.6), 0.6, -5);
      }
      f.k = Math.max(f.k, c.k);
      const x = this.p.copy(f.from).lerp(f.to, fallen(f.k)), back = f.from.clone().sub(f.to).normalize();
      this.coals.falling(x, f.size, this.q.setFromAxisAngle(f.axis, f.k * 5 + f.seed), back, this.n('flagLong') * (0.35 + 0.65 * f.k), f.seed);
      f.owed += real * 34;
      for (; f.owed >= 1; f.owed--) this.debris.plume(x.clone().addScaledVector(back, 0.8 + Math.random() * 1.6), V(rnd(0.5), rnd(0.5), rnd(0.5)).addScaledVector(back, 1.5), 0.8, 1.2, 1.3 + Math.random() * 0.8, 0.75, 1.4);
    }
    for (const [id, f] of this.falls) {
      if (clumps.some((c) => c.id === id)) continue;
      this.falls.delete(id);
      this.land(f, cam);
    }
    void dt;
  }

  private land(f: Falling, cam: THREE.Vector3): void {
    const at = f.to, up = at.clone().normalize(), on = f.to.clone().sub(f.from);
    on.addScaledVector(up, -on.dot(up)).normalize();
    this.alight(at, 0.85);
    this.flashes.push({ at: at.clone().addScaledVector(up, 0.7), t: 0 });
    if (cam.distanceTo(at) > 200) return;
    const hot = lookColour(EMBER_LOOK.hotColour), flame = lookColour(EMBER_LOOK.flameColour);
    this.coals.burst(at, on, this.n('splashSpeed'), 8, 17, 13);
    this.debris.burst(at, 0.9, 9, 7, 5, 7, 5, 1.1);
    this.spawn(at.clone().addScaledVector(up, 0.4), V(), 0.16, 1, 5, hot.clone().multiplyScalar(2.6), 0);
    this.fire.licks(at.clone().addScaledVector(up, 0.3), 14, 0.7, 0.75);
    for (let i = 0; i < this.n('splash'); i++) {
      const v = V(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(this.n('splashSpeed') * (0.5 + Math.random())).addScaledVector(up, this.n('splashSpeed') * (0.3 + Math.random() * 0.8));
      this.spawn(at.clone().addScaledVector(up, 0.3), v, 0.5 + Math.random() * 0.8, 0.05 + Math.random() * 0.04, -0.03, (Math.random() < 0.35 ? hot : flame).clone().multiplyScalar(2.6), 0.9, -9);
    }
  }
}
