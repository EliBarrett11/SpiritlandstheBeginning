/**
 * Whirlwind: the wind is a dancer and the tornado her whirling skirt. Ribbons of wind race from the Shaman to the spot; a
 * cloud sinks over it, dust climbs, and the two meet (windStorm.ts) with a ring of dust over the ground. It goes where
 * the rules take it and shows the dancer now and then (windRun.ts), in the colours of the land it crosses; grass and
 * trees lean in to it (blast.ts), it leaves a scar (windTrack.ts) and carries what it tears up (windLitter.ts). At its
 * end she bows, it comes apart, and everything rains down. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { type Blast, setWhirls, type Whirl } from './blast';
import { across } from './callGround';
import { Dust } from './debris';
import type { FireSource } from './fireLight';
import { ashAt, desertAt, tundraAt } from './groundcover';
import { WIND_LOOK, lookColour, lookNum } from './spellLooks';
import type { Ground } from './swarmGround';
import { dirToFace, R } from './terrainMath';
import { WindLitter, type Carrier, type Kind } from './windLitter';
import { WindRibbons } from './windRibbons';
import { STORMS, WindStorm } from './windStorm';
import { WindTrack, scarAt } from './windTrack';
import { END_S, FORM_S, TALL, dancerAt, ending, forming, landAt, pose, radiusAt, sizeAt, smooth, type Land } from './windRun';

/** A storm the rules have going: where it stands (unit), which way it goes, how strong (0..1), seconds since it was cast, seconds left, seconds in all. */
export interface WindNow { id: number; at: THREE.Vector3; dir: THREE.Vector3; s: number; t: number; left: number; last: number }
/** Her cast: where she stands and where it goes (world), seconds since it began, and how long it takes. */
export interface WindCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; lands: number }
/** A home the storm has just torn at. */
export interface WindHurt { at: THREE.Vector3; stone: boolean }
/** Someone it has thrown, in the air (chest, world). */
export interface WindThrown { id: number; at: THREE.Vector3 }

/** When she lets the wind go (caller.ts: WIND_CUE), how long the ribbons take to the spot (s); beyond FAR_M nothing small is drawn. */
const SEND_S = 0.92, RACE_S = 0.6, FAR_M = 170;
const FACE = { face: 0, s: 0, t: 0 };
const mixLand = (a: Land, b: Land, k: number): void => { a.rock += (b.rock - a.rock) * k; for (let i = 0; i < 3; i++) { a.dust[i] += (b.dust[i] - a.dust[i]) * k; a.deep[i] += (b.deep[i] - a.deep[i]) * k; } a.water += (b.water - a.water) * k; a.snow += (b.snow - a.snow) * k; a.grass += (b.grass - a.grass) * k; };

/** A rope of wind that winds up round the storm. */
interface Rope { a: number; y: number; up: number; long: number; off: number; age: number; life: number; seed: number }

class Storm implements Carrier {
  now: WindNow | null = null;
  e = 0; // seconds since the rules let it go
  t = 0;
  size = 1; s = 1; turn = 0; climb = 0; seed = 0; flash = 0; bow = 0; k = 0; face = 0; pace = 0; owed = 0; joined = false;
  readonly foot = new THREE.Vector3();
  readonly up = new THREE.Vector3(0, 1, 0);
  readonly x = new THREE.Vector3(1, 0, 0);
  readonly z = new THREE.Vector3(0, 0, 1);
  readonly lean = new THREE.Vector3();
  readonly spark = new THREE.Vector4();
  readonly ropes: Rope[] = [];
  low!: Land;
  high!: Land;
  /** The middle of it at height y (windStorm.ts: middleNode). */
  middle = (y: number): readonly [number, number] => {
    const h = Math.max(0, y), b = 0.62 * Math.min(1, h / 8), l = (h / TALL) ** 1.4, n = this.t * 0.8 + this.seed * 6;
    return [this.lean.dot(this.x) * l + Math.sin(h * 0.23 + n) * b, this.lean.dot(this.z) * l + Math.sin(h * 0.19 + n * 1.3 + 2) * b];
  };
}
interface Gale { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; lands: number; seen: boolean }

export class WindWorld {
  readonly group = new THREE.Group();
  readonly counts = { twisters: 0, pieces: 0, ribbons: 0 };
  /** The ring of dust as it touches the ground (blast.ts), this frame. */
  readonly blasts: Blast[] = [];
  private readonly storm = new WindStorm();
  private readonly ribbons = new WindRibbons(40);
  private readonly tracks: WindTrack[];
  private readonly litter: WindLitter;
  private readonly dust: Dust;
  private readonly list = Array.from({ length: STORMS }, () => new Storm());
  private readonly gales: Gale[] = [];
  private readonly rings: { at: THREE.Vector3; age: number }[] = [];
  private readonly trails = new Map<number, number>();
  private t = 0;
  private warm = false;

  constructor(private readonly ground: Ground, private readonly dayAt: (p: THREE.Vector3) => number) {
    this.tracks = Array.from({ length: STORMS }, () => new WindTrack(ground));
    this.litter = new WindLitter(ground);
    this.dust = new Dust('wind-dust', new THREE.Color(0.3, 0.22, 0.15), new THREE.Color(0, 0, 0), 150, ground);
    this.group.name = 'whirlwinds';
    this.group.add(...this.tracks.map((t) => t.mesh), this.storm.group, this.ribbons.mesh, this.litter.group, this.dust.mesh);
  }

  /** While the game loads: everything of it drawn once, so that the first storm does not wait for its shaders. */
  prepare(on: boolean): void {
    this.warm = on;
    this.dust.mesh.visible = on;
    for (const m of this.litter.group.children) m.visible = on;
    for (const t of this.tracks) t.mesh.visible = on;
  }

  private high(dir: THREE.Vector3): number { return this.ground(dir.x, dir.y, dir.z); }

  /** What the ground gives here: sand, snow, ash, bare rock (steep). */
  private land(u: THREE.Vector3): Land {
    const h = this.high(u), f = dirToFace(u.x, u.y, u.z, FACE), [e1, e2] = across(u), q = new THREE.Vector3();
    const slope = Math.max(...[e1, e2].map((e) => { q.copy(u).addScaledVector(e, 1.5 / R).normalize(); return Math.abs(this.high(q) - h) / 1.5; }));
    return landAt(h, { sand: desertAt(f.face, f.s, f.t), snow: 0.75 * tundraAt(f.face, f.s, f.t), ash: ashAt(f.face, f.s, f.t), rock: smooth(0.7, 1.3, slope), red: 0 });
  }
  private onGround(p: THREE.Vector3, h: number): THREE.Vector3 { p.normalize(); return p.multiplyScalar(R + Math.max(0, this.high(p)) + h); }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, winds: readonly WindNow[], casts: readonly WindCast[], hurt: readonly WindHurt[], thrown: readonly WindThrown[], fireSrc: FireSource[]): void {
    this.t += dt;
    this.blasts.length = 0;
    this.storm.begin(this.warm);
    const eye = camera.position;
    for (const w of winds) {
      let S = this.list.find((q) => q.now?.id === w.id);
      if (!S) {
        S = this.list.find((q) => !q.now) ?? this.list.filter((q) => q.e > 0).sort((a, b) => b.e - a.e)[0];
        if (!S) continue;
        S.e = 0; S.seed = (w.id * 0.618) % 1; S.turn = S.climb = S.owed = 0; S.lean.set(0, 0, 0); S.ropes.length = 0; S.joined = w.t > FORM_S + 0.5; S.size = 1;
        S.up.copy(w.at).normalize(); S.foot.copy(S.up).multiplyScalar(R + Math.max(0, this.high(S.up)));
        S.x.copy(across(S.up)[0]);
        S.low = this.land(S.up); S.high = this.land(S.up);
        const oldest = this.tracks.find((t) => !t.cuts.length) ?? this.tracks.reduce((a, b) => (a.cuts[a.cuts.length - 1].age > b.cuts[b.cuts.length - 1].age ? a : b));
        oldest.clear(w.id);
      }
      S.now = w; S.t = w.t; S.s = w.s;
    }
    const day = this.dayAt(eye), first = this.list.find((S) => S.now && S.e === 0) ?? this.list.find((S) => S.now);
    this.ribbons.begin(dt, first ? this.dayAt(first.foot) : day);
    this.dust.day.value = 0.06 + 0.94 * (first ? this.dayAt(first.foot) : day);
    if (first) { const c = first.low; this.dust.earth.value.setRGB(c.dust[0] * 0.6 + c.deep[0] * 0.4, c.dust[1] * 0.6 + c.deep[1] * 0.4, c.dust[2] * 0.6 + c.deep[2] * 0.4); }
    this.counts.twisters = 0;
    const whirls: Whirl[] = [];
    for (const [i, S] of this.list.entries()) {
      if (!S.now) continue;
      if (!winds.includes(S.now)) { S.e += dt; S.t += dt; if (S.e > END_S) { S.now = null; S.e = 0; continue; } }
      this.counts.twisters++;
      this.draw(i, S, S.now, dt, camera, fireSrc);
      const near = S.foot.distanceTo(eye) < FAR_M, grip = smooth(0.3, 1, S.t) * (1 - smooth(0.4, 1.8, S.e));
      whirls.push({ at: S.foot, out: 14 * S.size, push: grip, spin: 0.45 });
      if (near) { this.feed(S, dt, hurt); this.rope(S, dt, eye); }
      const track = this.tracks.find((t) => t.key === S.now!.id);
      if (track && S.e === 0 && S.t > FORM_S * 0.8) track.lay(S.up, S.size, S.low);
    }
    this.cast(dt, eye, casts, whirls);
    // The ring where it struck the ground.
    for (const r of this.rings) { r.age += dt; const k = 1 - smooth(0.25, 0.9, r.age); if (k > 0) this.blasts.push({ at: r.at, crater: 0, burn: 0, front: 2 + r.age * 15, push: k, bend: 0.16 * k }); }
    while (this.rings.length && this.rings[0].age > 1) this.rings.shift();
    this.trail(dt, thrown, eye);
    const flat: THREE.Vector4[] = [], all = this.tracks.flatMap((t) => t.cuts.map((c) => ({ c, k: scarAt(c.age, c.water) }))).filter((q) => q.k > 0.01 && q.c.water < 0.5), step = Math.max(1, Math.ceil(all.length / 26));
    for (let i = 0; i < all.length; i += step) { const { c, k } = all[i], p = this.onGround(c.at.clone(), 0); flat.push(new THREE.Vector4(p.x, p.y, p.z, k)); }
    setWhirls(whirls, flat, this.t);
    for (const t of this.tracks) if (t.cuts.length) t.update(dt, this.dayAt(this.onGround(t.cuts[t.cuts.length - 1].at.clone(), 0)));
    this.litter.update(dt);
    this.dust.update(dt, camera);
    this.ribbons.end(this.warm);
    this.counts.pieces = this.litter.count;
  }

  private draw(i: number, S: Storm, w: WindNow, dt: number, camera: THREE.Camera, fireSrc: FireSource[]): void {
    // Where it stands: smoothed (the rules move it in steps), on the drawn ground.
    if (!S.e) S.up.lerp(w.at.clone().normalize(), Math.min(1, dt * 7)).normalize();
    S.foot.lerp(this.onGround(S.up.clone(), 0), Math.min(1, dt * 9));
    S.x.addScaledVector(S.up, -S.x.dot(S.up)).normalize();
    S.z.crossVectors(S.x, S.up);
    S.size += (sizeAt(S.s) - S.size) * Math.min(1, dt * 3);
    const day = this.dayAt(S.foot), night = 1 - day, form = forming(S.t), end = ending(S.e);
    S.bow = end.bow;
    S.k = dancerAt(S.t, w.last, S.e);
    // It spins up as it forms and down as she bows.
    S.pace = smooth(0, 0.9, S.t) * (1 - 0.88 * smooth(0, 1.2, S.e));
    S.turn += dt * lookNum(WIND_LOOK, 'spin') * S.pace * (1.25 - 0.35 * S.size);
    S.climb += dt * lookNum(WIND_LOOK, 'climb') * S.pace;
    // The land's colours come up through it slowly.
    mixLand(S.low, this.land(S.up), Math.min(1, dt * 1.6)); mixLand(S.high, S.low, Math.min(1, dt * 0.55));
    S.lean.lerp(w.dir.clone().multiplyScalar(S.e ? 0 : 3.6 * smooth(1, 3, S.t)), Math.min(1, dt * 0.9));
    if (!S.joined && S.t > FORM_S * 0.82) { S.joined = true; this.rings.push({ at: S.foot.clone(), age: 0 }); this.skirt(S, 34, 7, 2.1); }
    // She looks toward the one who watches, more or less, swaying as she turns.
    const eye = camera.position.clone().sub(S.foot), want = Math.atan2(eye.dot(S.x), eye.dot(S.z)) + 0.35 * Math.sin(S.t * 0.9 + S.seed * 6) * (1 - S.bow);
    const turned = Math.atan2(Math.sin(want - S.face), Math.cos(want - S.face)) * Math.min(1, S.k < 0.05 ? 1 : dt * 4), lift = 0.75 * Math.min(0.9, Math.max(0, Math.atan2(eye.dot(S.up) - 16 * S.size, Math.hypot(eye.dot(S.x), eye.dot(S.z)))));
    S.face += turned;
    // Dry sparks, by night most of all.
    if (S.flash <= 0 && !S.e && S.t > 1.2 && Math.random() < dt * (0.35 + 1.7 * night)) {
      const a = Math.random() * 6.283, y = 2 + Math.random() * 16, r = 1 + 0.12 * y;
      S.spark.set(Math.cos(a) * r, y, Math.sin(a) * r, 0); S.flash = 0.16 + 0.14 * Math.random();
    }
    S.flash -= dt;
    S.spark.w = S.flash > 0 ? (0.3 + 0.7 * night) * (0.5 + 0.5 * Math.sin(S.flash * 90)) * Math.min(1, S.flash * 14) : 0;
    this.storm.put(i, {
      foot: S.foot, x: S.x, up: S.up, z: S.z, size: S.size, lean: [S.lean.dot(S.x), S.lean.dot(S.z)], snake: S.t * 0.8 + S.seed * 6, turn: S.turn, climb: S.climb,
      tip: form.tip, rise: form.rise + (S.t > 0.95 ? 99 : 0), cloud: form.cloud * end.cloud, dancer: S.k, gone: end.gone, light: day, land: S.low, high: S.high,
      pose: pose(S.t, S.face, S.bow, lift), seed: S.seed, flash: [S.spark.x, S.spark.y, S.spark.z, S.spark.w],
    });
    const lit = lookNum(WIND_LOOK, 'sparkLight') * S.spark.w * night + 1.6 * night * form.cloud * (1 - end.gone);
    if (lit > 0.03) { const c = lookColour(WIND_LOOK.glowColour), p = S.foot.clone().addScaledVector(S.up, 2.4 * S.size); fireSrc.push({ x: p.x, y: p.y, z: p.z, r: c.r * lit, g: c.g * lit, b: c.b * lit, range: 16, seed: 9700 + i, flicker: 0 }); }
  }

  /** Dust rolling out from its foot. */
  private skirt(S: Storm, n: number, v: number, size: number): void {
    for (let i = 0; i < n; i++) {
      const a = ((i + Math.random()) / n) * 6.283, d = S.x.clone().multiplyScalar(Math.cos(a)).addScaledVector(S.z, Math.sin(a));
      this.dust.add(this.onGround(S.foot.clone().addScaledVector(d, 1.6), 0.4), d.multiplyScalar(v * (0.7 + Math.random() * 0.6)).addScaledVector(S.up, 0.4), size * (0.6 + Math.random() * 0.6), size * 0.9, 1 + Math.random() * 1.2, 0.75, 0);
    }
  }

  /** What it lifts: off the ground it stands on, and off a home it tears at. */
  private feed(S: Storm, dt: number, hurt: readonly WindHurt[]): void {
    if (S.e > 0) return;
    const L = S.low, go = smooth(0.2, 0.8, S.t) * lookNum(WIND_LOOK, 'leaves'), dry = 1 - L.water, some = (kind: Kind, rate: number): void => { if (Math.random() < rate * dt) this.litter.lift(kind, S, L); };
    // (More than one a frame when many are due.)
    for (let k = 0; k < 3; k++) { some('leaf', go * (3 + 13 * L.grass) * dry / 1); some('clod', go * 3 * dry); some('stick', go * 0.9 * dry * (1 - L.snow)); }
    for (const h of hurt) {
      if (h.at.distanceTo(S.foot) > 14) continue;
      const u = h.at.clone().normalize();
      for (let k = 0; k < 16; k++) {
        const from = h.at.clone().addScaledVector(u, 1.4 + Math.random() * 2.4).addScaledVector(S.x, (Math.random() - 0.5) * 4).addScaledVector(S.z, (Math.random() - 0.5) * 4);
        this.litter.lift(h.stone ? (k % 4 ? 'clod' : 'plank') : k % 4 ? 'straw' : 'plank', S, L, from);
      }
    }
  }

  /** Ropes of wind that wind up round it. */
  private rope(S: Storm, dt: number, eye: THREE.Vector3): void {
    if (S.e === 0 && S.t > 0.7 && S.ropes.length < 13 && Math.random() < dt * 8) S.ropes.push({ a: Math.random() * 6.283, y: 0.4 + Math.random() * 13, up: 1.5 + Math.random() * 5, long: 2.4 + Math.random() * 3.4, off: 0.15 + Math.random() * 0.9, age: 0, life: 1.6 + Math.random() * 1.6, seed: Math.random() });
    const out = new THREE.Vector3(), way = eye.clone().sub(S.foot).normalize();
    for (let i = S.ropes.length - 1; i >= 0; i--) {
      const r = S.ropes[i];
      r.age += dt; r.a -= dt * 2.6 * S.pace;
      if (r.age > r.life) { S.ropes.splice(i, 1); continue; }
      const k = Math.sin((Math.PI * r.age) / r.life) ** 0.6 * (1 - ending(S.e).gone), y0 = r.y + r.up * r.age * 0.8;
      const at = (u: number, q: THREE.Vector3): void => {
        const y = y0 + (u - 0.5) * r.up, w = radiusAt(y, S.k) + r.off, a = r.a - u * r.long, [mx, mz] = S.middle(y);
        q.copy(S.foot).addScaledVector(S.x, (Math.cos(a) * w + mx) * S.size).addScaledVector(S.z, (Math.sin(a) * w + mz) * S.size).addScaledVector(S.up, y * S.size);
      };
      // (Those behind it are hidden by it.)
      this.ribbons.add(eye, r.seed, (0.1 + 0.28 * r.seed) * S.size, at, (u) => { const a = r.a - u * r.long; out.copy(S.x).multiplyScalar(Math.cos(a)).addScaledVector(S.z, Math.sin(a)); return k * 0.55 * smooth(-0.15, 0.45, out.dot(way)); });
    }
  }

  /** Her cast: the wind streams off her as she spins, then races along the ground to the spot, laying the grass over. */
  private cast(dt: number, eye: THREE.Vector3, casts: readonly WindCast[], whirls: Whirl[]): void {
    for (const g of this.gales) g.seen = false;
    for (const c of casts) {
      let g = this.gales.find((q) => q.key === c.key);
      if (!g) { g = { key: c.key, feet: c.feet.clone(), to: c.to.clone(), t: c.t, lands: c.lands, seen: true }; this.gales.push(g); }
      g.feet.copy(c.feet); g.t = c.t; g.seen = true;
    }
    for (let i = this.gales.length - 1; i >= 0; i--) {
      const g = this.gales[i];
      if (!g.seen) { g.t += dt; if (g.t < g.lands - 0.35 || g.t > SEND_S + RACE_S + 0.6) { this.gales.splice(i, 1); continue; } }
      if (Math.min(g.feet.distanceTo(eye), g.to.distanceTo(eye)) > 90) continue;
      const up = g.feet.clone().normalize(), [e1, e2] = across(up), spin = smooth(0.05, 0.3, g.t) * (1 - smooth(SEND_S, SEND_S + 0.35, g.t));
      if (spin > 0.01) {
        for (let k = 0; k < 7; k++) {
          const s = (k * 0.618) % 1, off = k * 0.9;
          this.ribbons.add(eye, s, 0.09 + 0.05 * s, (u, q) => {
            const a = -(g.t * 9.5 + off + u * (3 + 1.5 * s)), r = 0.75 + 0.75 * s + 0.5 * (1 - u) + 0.7 * (1 - spin), y = 0.15 + ((s * 2.1 + g.t * 0.9) % 2.2) + (u - 0.5) * 0.7;
            q.copy(g.feet).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r).addScaledVector(up, y);
          }, () => spin);
        }
        whirls.push({ at: g.feet, out: 3.4, push: spin * 0.75, spin: 0.7 });
      }
      const f = (g.t - SEND_S) / RACE_S;
      if (f <= 0 || f > 1.5) continue;
      const far = g.feet.distanceTo(g.to), side = g.to.clone().sub(g.feet).cross(up).normalize(), going = 1 - smooth(1.05, 1.45, f);
      const on = (x: number, s: number, k: number, q: THREE.Vector3): void => {
        // Out of her hand, low over the ground, winding round one another, and round the spot at the last.
        const c = Math.min(1, x), weave = Math.sin(c * (5 + 3 * s) + k * 1.7 + g.t * 2) * (0.35 + 0.9 * s) * Math.sin(Math.PI * Math.min(1, c * 1.1));
        q.copy(g.feet).lerp(g.to, c).addScaledVector(side, weave);
        this.onGround(q, 0.3 + 0.5 * s + 0.9 * (1 - smooth(0, 0.3, c)) + 0.2 * Math.sin(c * 11 + k));
        if (x > 1) { const a = -(x - 1) * 14 + k, r = Math.min(1, (x - 1) * 6) * (1 + s * 1.6); q.addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r).addScaledVector(up, (x - 1) * 5); }
      };
      for (let k = 0; k < 9; k++) {
        const s = (k * 0.618) % 1, head = f * 1.12 - s * 0.14, long = Math.min(0.55, 5.5 / Math.max(4, far) + 0.18);
        this.ribbons.add(eye, s + 0.3, 0.12 + 0.12 * s, (u, q) => on(Math.max(0, head - long * (1 - u)), s, k, q), () => going * 0.95);
      }
      const q = new THREE.Vector3();
      on(Math.min(1, f), 0.2, 0, q);
      whirls.push({ at: q.clone(), out: 3.2, push: going * 0.95, spin: -0.001 });
      if (f < 1.05 && Math.random() < dt * 40) this.dust.add(this.onGround(q.addScaledVector(side, (Math.random() - 0.5) * 1.6), 0.25), g.to.clone().sub(g.feet).normalize().multiplyScalar(5), 0.4 + Math.random() * 0.4, 0.8, 0.8 + Math.random() * 0.6, 0.55, 0);
    }
  }

  /** Those it throws trail dust through the air. */
  private trail(dt: number, thrown: readonly WindThrown[], eye: THREE.Vector3): void {
    for (const p of thrown) {
      if (p.at.distanceTo(eye) > 80) continue;
      const owed = (this.trails.get(p.id) ?? 0) + dt * 15;
      if (owed >= 1) this.dust.add(p.at, new THREE.Vector3(), 0.45 + Math.random() * 0.3, 0.75, 0.9 + Math.random() * 0.5, 0.6, 0);
      this.trails.set(p.id, owed % 1);
    }
    if (!thrown.length) this.trails.clear();
  }
}
