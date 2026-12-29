/**
 * Sea's Hunger: something old lives in the deep, and she calls it to feed. Sea water coils up her staff and pours into the
 * ground; a wet shape with its own cold light runs under the turf to the spot and circles there, and the sea wells up in
 * a ring of cracks (hungerGround.ts). Then its jaws of water rise round the rim and close over the middle
 * (hungerWater.ts), the land breaks into slabs that tip and go under (hungerSlabs.ts; the sinking itself is the rules'),
 * and where the waves meet the sea bursts up and rains down. The water turns as a whirlpool with torn homes and trees in
 * it (hungerFloat.ts), falls over the rim, and for a moment one eye looks up from below. Then it is calm. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { across } from './callGround';
import { Debris } from './debris';
import type { FireSource } from './fireLight';
import { Flotsam, type Pool } from './hungerFloat';
import { type BiteNow, setBites } from './hungerGround';
import { ARRIVE, FANGS, BURST, CAST_S, column, cracks, eye, foam, jaw, OVER, outline, POUR, pour, rain, runner, SHUT, smooth, SPENT, sunk, torn, wetAt, whirl } from './hungerRun';
import { CELLS, Slabs } from './hungerSlabs';
import { Drops, SeaSheets } from './hungerWater';
import { landUnder } from './landUnder';
import { shakeGate } from './shakeGate';
import { HUNGER_LOOK, lookColour, lookNum } from './spellLooks';
import type { Ground } from './swarmGround';
import { R } from './terrainMath';
import type { Land } from './windRun';

/** A bite the rules are taking: its middle (unit), its rim (m), seconds since the land began to sink. */
export interface HungerNow { id: number; at: THREE.Vector3; r: number; t: number }
/** Her cast: where she stands, her staff's stone, the spot (world), seconds since it began. */
export interface HungerCast { key: number; feet: THREE.Vector3; stone: THREE.Vector3; to: THREE.Vector3; r: number; t: number }

const SLOTS = 3, AROUND = 156, UP = 20, FAR = 260;
interface Bite {
  id: number; key: number; t: number; seen: boolean; at: THREE.Vector3; up: THREE.Vector3; x: THREE.Vector3; z: THREE.Vector3; r: number;
  from: THREE.Vector3 | null; shape: number; turn: number; land: Land; slabs: Slabs | null; wet: Float32Array; split: Uint8Array; pool: Pool; homes: THREE.Vector3[]; taken: Uint8Array; lip: Float32Array | null; burst: boolean; shut: boolean; owed: number; seed: number;
}
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const V = (): THREE.Vector3 => new THREE.Vector3();

export class HungerWorld {
  readonly group = new THREE.Group();
  readonly counts = { bites: 0, floats: 0 };
  /** How hard the ground shakes this frame (the owner clears it). */
  shake = 0;
  private readonly eye = new THREE.Vector3();
  /** The bites now, for those who are swept round before they go under (kin.ts). */
  readonly pools: Pool[] = [];
  private readonly water: SeaSheets;
  private readonly drops: Drops;
  private readonly debris: Debris;
  private readonly float = new Flotsam();
  private readonly slabs = Array.from({ length: SLOTS }, () => new Slabs());
  private readonly bites: Bite[] = [];
  private readonly white = lookColour(HUNGER_LOOK.foamColour).clone();
  private readonly light = lookColour(HUNGER_LOOK.glowColour).clone();
  private readonly soil = new THREE.Color();
  private readonly iris = lookColour(HUNGER_LOOK.eyeColour).clone();
  private time = 0;
  private warm = false;

  constructor(private readonly ground: Ground, private readonly dayAt: (p: THREE.Vector3) => number, private readonly sunAt: (out: THREE.Vector3) => void) {
    this.water = new SeaSheets(lookColour(HUNGER_LOOK.waterColour).clone(), lookColour(HUNGER_LOOK.deepColour).clone(), this.white);
    this.drops = new Drops(this.white);
    const lie = (x: number, y: number, z: number): number => { const h = ground(x, y, z); return h < 0 ? Math.max(h, -1.4) : h; };
    this.debris = new Debris('hunger', new THREE.Color(0.075, 0.052, 0.034), new THREE.Color(0.2, 0.16, 0.12), new THREE.Color(0.12, 0.17, 0.05), new THREE.Color(0, 0, 0), lie);
    this.group.name = 'seas-hunger';
    this.group.add(...this.slabs.map((s) => s.mesh), this.debris.group, this.float.group, this.water.mesh, this.drops.mesh);
  }
  private n(k: string): number { return lookNum(HUNGER_LOOK, k); }

  /** While the game loads: everything of it drawn once, so that the first bite does not wait for its shaders. */
  prepare(on: boolean): void {
    this.warm = on;
    for (const s of this.slabs) s.mesh.visible = on;
    for (const m of this.debris.group.children) m.visible = on;
  }

  private high(p: THREE.Vector3): number { const l = p.length(); return this.ground(p.x / l, p.y / l, p.z / l); }
  /** On the ground or the water, and `h` m up. */
  private onTop(p: THREE.Vector3, h: number): THREE.Vector3 { p.normalize(); return p.multiplyScalar(R + Math.max(0, this.ground(p.x, p.y, p.z)) + h); }
  /** The spot a round and d m out from a bite's middle, on the sphere of the sea. */
  private spot(B: Bite, a: number, d: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(B.up).multiplyScalar(R).addScaledVector(B.x, Math.cos(a) * d).addScaledVector(B.z, Math.sin(a) * d).normalize().multiplyScalar(R);
  }

  private begin(key: number, at: THREE.Vector3, r: number, t: number): Bite {
    const up = at.clone().normalize(), [x] = across(up), z = V().crossVectors(x, up), sea = up.clone().multiplyScalar(R);
    const B: Bite = {
      id: -1, key, t, seen: true, at: sea, up, x, z, r, from: null, shape: 0, turn: 0, land: landUnder(this.ground, up), slabs: null, wet: new Float32Array(CELLS.length), split: new Uint8Array(CELLS.length),
      pool: { at: sea, x, up, z, r, whirl: 0, t }, homes: [], taken: new Uint8Array(0), lip: null, burst: false, shut: false, owed: 0, seed: Math.random(),
    };
    this.bites.push(B);
    return B;
  }

  /** dt: effect time (slowed with the game). homes: those within so many m of a spot. */
  update(dt: number, camera: THREE.Camera, now: readonly HungerNow[], casts: readonly HungerCast[], homes: (at: THREE.Vector3, r: number) => THREE.Vector3[], fireSrc: FireSource[]): void {
    this.time += dt;
    const cam = this.eye.copy(camera.position);
    for (const B of this.bites) B.seen = false;
    for (const c of casts) {
      const B = this.bites.find((b) => b.key === c.key) ?? this.begin(c.key, c.to, c.r, c.t - CAST_S);
      if (B.id >= 0) continue;
      B.t = c.t - CAST_S; B.seen = true;
      B.from = c.feet.clone();
    }
    for (const q of now) {
      let B = this.bites.find((b) => b.id === q.id);
      if (!B) {
        const up = q.at.clone().normalize();
        B = this.bites.filter((b) => b.id < 0).sort((a, b) => a.up.distanceTo(up) - b.up.distanceTo(up))[0];
        if (!B || B.up.distanceTo(up) * R > 3) B = this.begin(-1, q.at, q.r, q.t);
        B.id = q.id;
        B.homes = homes(B.at, B.r); B.taken = new Uint8Array(B.homes.length);
        B.slabs = this.slabs.find((s) => !this.bites.some((b) => b.slabs === s)) ?? null;
        B.land = landUnder(this.ground, B.up);
        // (One found already done, such as after a game is loaded, is only water.)
        if (q.t > 3) { B.slabs = null; B.burst = B.shut = true; }
      }
      B.t = q.t; B.seen = true;
    }
    this.pools.length = 0;
    this.water.begin(this.time);
    const day = this.bites.length ? Math.max(...this.bites.map((b) => this.dayAt(b.at))) : 1, night = 1 - day;
    this.water.day.value = this.drops.day.value = 0.055 + 0.945 * day;
    this.debris.day = Math.max(0.07, day);
    this.sunAt(this.water.sun.value as THREE.Vector3);
    (this.water.glow.value as THREE.Color).copy(this.light).multiplyScalar(this.n('waterGlow') * night);
    (this.drops.glow.value as THREE.Color).copy(this.light).multiplyScalar(this.n('dropGlow') * night);
    const nows: BiteNow[] = [];
    for (let i = this.bites.length - 1; i >= 0; i--) {
      const B = this.bites[i];
      if (!B.seen) {
        B.t += dt;
        // A cast that never landed: the shape sinks away.
        if (B.id < 0 && B.t > 0.35) { this.bites.splice(i, 1); continue; }
        if (B.t > OVER) { if (B.slabs) B.slabs.mesh.visible = false; this.bites.splice(i, 1); continue; }
      }
      nows.push(this.one(B, dt, cam, night, fireSrc));
    }
    for (const c of casts) if (c.feet.distanceTo(cam) < 90) this.coil(c, dt);
    const dark = this.n('nightGlow') + (1 - this.n('nightGlow')) * day;
    if (nows.length) { const e = this.bites[0].land.deep; this.soil.setRGB(e[0] * 0.55, e[1] * 0.55, e[2] * 0.55); }
    setBites(nows, this.time, this.lit.copy(this.light).multiplyScalar(this.n('crackGlow') * dark), this.soil, this.eyeLit.copy(this.iris).multiplyScalar(this.n('eyeGlow') * (0.14 + 0.86 * day)));
    this.water.end(this.warm); this.drops.update(dt, this.warm); this.debris.update(dt, camera); this.float.update(dt, this.warm);
    this.counts.bites = this.bites.length; this.counts.floats = this.float.count;
  }
  private readonly lit = new THREE.Color();
  private readonly eyeLit = new THREE.Color();

  /** Where the shape under the turf is, at t. */
  private shapeAt(B: Bite, t: number): THREE.Vector3 {
    const w = runner(t), from = B.from ?? B.at, o = from.clone().sub(B.at), a0 = Math.atan2(o.dot(B.z), o.dot(B.x)), gate = this.spot(B, a0, B.r * w.out, V());
    if (w.way < 1) {
      // Not quite straight: it swims.
      const p = from.clone().lerp(gate, w.way), side = gate.clone().sub(from).cross(B.up).normalize();
      return this.onTop(p.addScaledVector(side, Math.sin(w.way * 7) * 0.8 * Math.sin(Math.PI * w.way)), 0);
    }
    return this.onTop(this.spot(B, a0 + w.turn, B.r * w.out, V()), 0);
  }

  private one(B: Bite, dt: number, cam: THREE.Vector3, night: number, fireSrc: FireSource[]): BiteNow {
    const t = B.t, near = B.at.distanceTo(cam) < FAR, landed = B.id >= 0, w = landed ? whirl(t) : 0;
    B.turn += dt * w * this.n('spin');
    B.pool.whirl = w; B.pool.t = t;
    if (landed && t > 0.6 && t < 8) this.pools.push(B.pool);
    const shape = B.from ? runner(t).k * (B.seen || landed ? 1 : 1 - smooth(-0.2, 0.3, t)) : 0;
    const head = this.shapeAt(B, t), tail = this.shapeAt(B, t - 0.3);
    if (near && shape > 0.3 && Math.random() < dt * 34) this.debris.burst(this.onTop(head.clone(), 0.05), 0.7, 2, 0, 2.4, 2.5, 0, 0);
    if (landed && near) {
      if (B.slabs) this.breakUp(B, dt);
      if (t < SPENT) this.jaws(B, dt);
      // (Felt only near by, and only where the player sees it.)
      const felt = Math.max(0, Math.min(1, (90 - this.eye.distanceTo(B.at)) / 60)) * shakeGate.felt(B.at);
      if (t > SHUT && !B.shut) { B.shut = true; this.shake = Math.max(this.shake, 0.9 * felt); }
      if (t < 1.5) this.shake = Math.max(this.shake, 0.22 * felt * smooth(-0.1, 0.4, t));
      if (t > BURST && t < BURST + 2.4) this.fountain(B, dt);
      if (pour(t) > 0.01) this.overRim(B, dt);
      this.feed(B);
    } else if (B.slabs) B.slabs.mesh.visible = false;
    const lit = this.n('light') * (shape * 0.35 + (landed ? cracks(t) * 0.7 + w * 0.8 + 0.4 * foam(t) : 0)) * night;
    if (lit > 0.02) { const p = (shape > 0.3 ? head : B.at).clone(); this.onTop(p, 1.2); fireSrc.push({ x: p.x, y: p.y, z: p.z, r: this.light.r * lit, g: this.light.g * lit, b: this.light.b * lit, range: B.r + 7, flicker: 0, seed: B.seed }); }
    return {
      at: B.at, e1: B.x, r: B.r, t, cracks: landed || B.seen ? cracks(t) : 0, torn: landed ? torn(t) : 0, wet: landed || B.seen ? wetAt(t) : 0, head, tail, shape,
      whirl: w, turn: B.turn, foam: landed ? foam(t) : 0, light: (0.25 + 0.75 * night) * Math.max(w, 0.7 * cracks(t)), rain: landed ? rain(t) : 0, eye: landed ? eye(t) : 0,
    };
  }

  /** The slabs of turf: they crack loose, tip in and go under with the land. */
  private breakUp(B: Bite, dt: number): void {
    const S = B.slabs!, p = V(), q = V(), s = V();
    S.place(B.at, B.x, B.up, B.z, B.land);
    S.how.value.y = smooth(0.4, 1.8, B.t);
    let any = false;
    for (const [i, c] of CELLS.entries()) {
      const d = Math.hypot(c.x, c.z), a = Math.atan2(c.z, c.x), k = sunk(d * B.r, B.r, B.t), own = Math.abs(Math.sin(i * 7.7));
      const loose = smooth(0.02 + 0.32 * d, 0.2 + 0.32 * d + 0.1 * own, B.t), out = d * B.r * (1 - 0.34 * k ** 1.5);
      this.spot(B, a, out, p);
      const h = this.high(p), wet = h < 0.1;
      if (wet) B.wet[i] += dt;
      const under = B.wet[i], gone = under > 2.1;
      if (gone || (!wet && B.t > 6)) { S.at[i].set(0, -50, 0, 0); S.tip[i].set(0, 1, 0, 0); continue; }
      any = true;
      // The land's own lean where it lies, from two spots beside it; more as it slides, the inner edge down.
      const slope = (da: number, dd: number, by: number): number => { this.spot(B, a + da, Math.max(0.1, out + dd), q); return (this.high(q) - h) / by; };
      const near = Math.max(0.6, out), sr = Math.max(-1.1, Math.min(1.1, slope(0, 0.7, 0.7))), sa = Math.max(-1.1, Math.min(1.1, slope(0.7 / near, 0, 0.7)));
      const tilt = sr * 0.8 + (0.1 + 0.85 * own) * k * (d > 0.1 ? 1 : 0.4) + Math.min(0.9, under * 0.55), roll = -sa * 0.8 + 0.7 * Math.sin(i * 3.1) * k;
      // (About the way across, and about the way out.)
      const ox = Math.cos(a), oz = Math.sin(a), wx = -oz * tilt + ox * roll, wz = ox * tilt + oz * roll, ang = Math.hypot(wx, wz);
      const y = Math.max(h, -0.35) + 0.16 * loose + 0.05 * loose * Math.sin(B.t * 38 + i * 2) * (1 - k) - 0.03 * (1 - loose) - 1.35 * under * under;
      p.multiplyScalar((R + y) / R).sub(B.at);
      S.at[i].set(p.dot(B.x), p.dot(B.up), p.dot(B.z), B.r * (1 - 0.35 * smooth(1.4, 2.1, under)));
      S.tip[i].set(ang > 1e-4 ? wx / ang : 1, 0, ang > 1e-4 ? wz / ang : 0, ang);
      if (!B.split[i] && loose > 0.4) { B.split[i] = 1; this.onTop(p.copy(this.spot(B, a, out, s)), 0.1); this.debris.burst(p, 1.6, 6, 1, 4.2, 4, 2, 0.9); }
      // Water slaps up as it goes in.
      if (B.split[i] === 1 && wet) {
        B.split[i] = 2;
        for (let j = 0; j < 16; j++) { this.spot(B, a + rnd(1.2 / near), out + rnd(1.2), s).multiplyScalar(1.0004); this.drops.add(s, V().copy(B.up).multiplyScalar(2 + Math.random() * 4.5).addScaledVector(B.x, rnd(2)).addScaledVector(B.z, rnd(2)), j % 5 ? 0.05 + Math.random() * 0.07 : 0.8, j % 5 === 0); }
      }
    }
    S.mesh.visible = any;
    if (!any) B.slabs = null;
  }

  /** The jaws: a ring of waves that stand up out of the cracks, bend over and meet. */
  private jaws(B: Bite, dt: number): void {
    const t = B.t, inn = V(), p0 = V(), crest: THREE.Vector3[] = [], fall = 6.5 * Math.max(0, t - SHUT + 0.2) ** 2;
    let line: [number, number][] = [], J = jaw(t, 0), base = 0;
    this.water.sheet(AROUND, UP, true, (i, j, p, a) => {
      const u = i / AROUND, v = j / (UP - 1), in1 = u * FANGS - Math.floor(u * FANGS) - 0.5;
      // (Each fang draws in to its own point.)
      const ang = (u - (in1 / FANGS) * 0.62 * v ** 2.4) * 6.2832;
      if (!j) {
        J = jaw(t, u); line = outline(J, UP - 1);
        this.spot(B, ang, J.foot * B.r, p0);
        base = Math.max(-0.4, this.high(p0) - 0.5);
        inn.copy(B.x).multiplyScalar(-Math.cos(ang)).addScaledVector(B.z, -Math.sin(ang));
      }
      const [x, y] = line[j], k = B.r / 10;
      this.spot(B, ang, J.foot * B.r, p0);
      // (Its face is never smooth: folds run up it.)
      const fold = 0.24 * Math.sin(ang * 21 + v * 5 - t * 7) * v + 0.13 * Math.sin(ang * 47 - v * 9 + t * 5) * v;
      p.copy(p0).multiplyScalar((R + base) / R).addScaledVector(inn, Math.min(J.foot * B.r - 0.15, (x + fold) * k)).addScaledVector(B.up, y * k - fall * v);
      const l = p.length(), low = R + 0.06 - 0.5 * (1 - v);
      if (l < low) p.multiplyScalar(low / l);
      a[0] = Math.cos(ang) * B.r; a[1] = Math.sin(ang) * B.r; a[2] = v * J.long; a[3] = J.white * (0.12 + 0.95 * v ** 2.2) + 0.32 * smooth(SHUT - 0.25, SPENT, t); a[4] = J.there * (1 - 0.42 * v ** 6);
      if (j === UP - 1 && i % 3 === 0) crest.push(p.clone());
    });
    // Spray torn off the crest, and off the foot as it breaks out of the ground.
    B.owed += dt * this.n('crestSpray') * (t < 1.9 ? 1 : 0);
    while (B.owed > 1) {
      B.owed -= 1;
      const p = crest[Math.floor(Math.random() * crest.length)], side = p.clone().sub(B.at).addScaledVector(B.up, -p.clone().sub(B.at).dot(B.up)).normalize(), rag = Math.random() < 0.3;
      const v = B.up.clone().multiplyScalar((t < 0.8 ? 3.5 : 0.5) + rnd(1.5)).addScaledVector(side, (t < 0.8 ? 1.4 : -3.5) + rnd(1.5)).addScaledVector(B.x, rnd(1)).addScaledVector(B.z, rnd(1));
      this.drops.add(p.addScaledVector(side, rnd(0.4)), v, rag ? 0.7 + Math.random() * 0.8 : 0.03 + 0.05 * Math.random(), rag);
    }
  }

  /** Where they meet: a column of water, thrown up and falling back as rain. */
  private fountain(B: Bite, dt: number): void {
    const t = B.t, C = column(t), s = B.r / 10;
    if (C.k > 0.01) this.water.sheet(34, 24, true, (i, j, p, a) => {
      const v = j / 23, ang = (i / 34) * 6.2832 + v * 0.9, lump = 1 + 0.2 * Math.sin(ang * 3 + v * 6 - t * 9) + 0.13 * Math.sin(ang * 7 - v * 11 + t * 13);
      const wide = C.wide * lump * (1 - 0.62 * smooth(0, 0.45, v) + 1.05 * v ** 3), y = C.high * v * (1 + 0.07 * (Math.sin(ang * 2 + B.seed * 6) + Math.sin(ang * 9 + t * 3) * 0.6 + Math.sin(ang * 4 - 1)) * v);
      p.copy(B.at).addScaledVector(B.x, Math.cos(ang) * wide * s).addScaledVector(B.z, Math.sin(ang) * wide * s).addScaledVector(B.up, y * s);
      a[0] = Math.cos(ang) * 1.7; a[1] = Math.sin(ang) * 1.7; a[2] = y * 0.8; a[3] = 0.3 + 0.45 * v; a[4] = C.k * (1 - 0.98 * v ** 2.6); // (its top is torn to strands and drops)
    });
    if (!B.burst) {
      B.burst = true;
      for (let i = 0; i < this.n('burstDrops'); i++) {
        const a = Math.random() * 6.2832, f = Math.random() ** 1.6, out = V().copy(B.x).multiplyScalar(Math.cos(a)).addScaledVector(B.z, Math.sin(a)), rag = i % 13 === 0, up = (17.5 - 9 * f) * (0.55 + 0.45 * Math.random());
        this.drops.add(B.at.clone().addScaledVector(out, (0.4 + 1.6 * f) * s).addScaledVector(B.up, 0.2), out.multiplyScalar(0.5 + 6.2 * f).addScaledVector(B.up, up).multiplyScalar(Math.sqrt(s)), rag ? 1 + 1.3 * Math.random() : 0.035 + 0.07 * Math.random() ** 2, rag, Math.random() * 0.55);
      }
      // The wave runs on, out over the rim.
      for (let i = 0; i < 260; i++) {
        const a = (i / 260) * 6.2832, out = V().copy(B.x).multiplyScalar(Math.cos(a)).addScaledVector(B.z, Math.sin(a)), rag = i % 4 === 0, p = this.onTop(this.spot(B, a, B.r * (0.95 + 0.3 * Math.random()), V()), 0.2);
        this.drops.add(p, out.multiplyScalar(2.5 + 3 * Math.random()).addScaledVector(B.up, 2.5 + 3.5 * Math.random()), rag ? 0.9 + Math.random() : 0.05 + 0.07 * Math.random(), rag, 0.1 + 0.3 * Math.random());
      }
    }
    // Its crown falls apart in spray all the while.
    if (C.k > 0.3) for (let i = Math.floor(dt * 260 + Math.random()); i > 0; i--) {
      const a = Math.random() * 6.2832, v = 0.55 + 0.5 * Math.random(), w = C.wide * (0.45 + 0.9 * v ** 3) * s, out = V().copy(B.x).multiplyScalar(Math.cos(a)).addScaledVector(B.z, Math.sin(a)), mist = i % 5 === 0;
      this.drops.add(B.at.clone().addScaledVector(out, w).addScaledVector(B.up, C.high * v * s), out.multiplyScalar(0.8 + 2.4 * Math.random()).addScaledVector(B.up, (27 - 26 * (t - BURST)) * v * 0.45 + 1.5 * Math.random()), mist ? 0.5 + 0.9 * Math.random() : 0.04 + 0.1 * Math.random() ** 2, mist);
    }
  }

  /** Water that pours back over the torn rim in streams, down whatever slope the bite has left, with mist at its foot. */
  private overRim(B: Bite, dt: number): void {
    const k = pour(B.t), n = 120, m = 12, p0 = V();
    // (The land has come to rest after four seconds: then its shape need not be asked for again.)
    if (!B.lip || B.t < 4.4) {
      B.lip ??= new Float32Array(n * (m + 1));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.2832, h = Array.from({ length: 12 }, (_, q) => this.high(this.spot(B, a, B.r * (1 + q * 0.055), p0)));
        // Its lip: as far out as it still falls.
        let e = 11;
        while (e > 2 && h[e] - h[e - 1] < 0.35) e--;
        const to = B.r * (1 + e * 0.055);
        B.lip[i * (m + 1)] = to;
        for (let j = 0; j < m; j++) B.lip[i * (m + 1) + 1 + j] = Math.max(0, this.high(this.spot(B, a, to + 0.5 - (to + 0.5 - B.r * 0.9) * (j / (m - 1)), p0)));
      }
    }
    const L = B.lip;
    this.water.sheet(n, m, true, (i, j, p, a) => {
      const ang = (i / n) * 6.2832, to = L[i * (m + 1)], top = L[i * (m + 1) + 1], v = j / (m - 1), h = L[i * (m + 1) + 1 + j];
      const flow = Math.sin(ang * 4 + B.seed * 9) * 0.5 + Math.sin(ang * 9 + B.seed * 31) * 0.38 + 0.12 * Math.sin(ang * 23) - 0.62 + 1.1 * k;
      // It leaps out from the rock a little on its way down.
      this.spot(B, ang + 0.02 * Math.sin(v * 9 + i), to + 0.5 - (to + 0.5 - B.r * 0.9) * v - 0.5 * Math.sin(v * 3.14), p).multiplyScalar((R + h + 0.05 + 0.42 * Math.sin(Math.min(1, v * 1.4) * 3.14) * Math.min(1, top * 0.4)) / R);
      a[0] = Math.cos(ang) * B.r * 1.2; a[1] = Math.sin(ang) * B.r * 1.2; a[2] = -v * (top + 4); a[3] = 0.3 + 0.36 * v;
      a[4] = top < 0.9 ? 0 : Math.max(0, Math.min(1, (flow - 0.12) * 1.8)) * smooth(0, 0.12, v) * (0.5 + 0.12 * k);
      if (j === m - 1 && a[4] > 0.45 && Math.random() < dt * 2.2 * k) this.drops.add(V().copy(p).multiplyScalar(1 + 0.2 / R), B.up.clone().multiplyScalar(0.8 + Math.random() * 1.5), 0.6 + 0.7 * Math.random(), true);
    });
  }

  /** What comes up on the water: leaves and sticks of the land, planks and thatch of the homes that went down. */
  private feed(B: Bite): void {
    if (B.t > 2.2 && B.owed >= 0 && B.t < 9) {
      B.owed = -1;
      const g = B.land.grass;
      for (let i = 0; i < 46 * g + 6; i++) this.float.add('leaf', B.pool);
      for (let i = 0; i < 16; i++) this.float.add('stick', B.pool);
    }
    for (const [i, h] of B.homes.entries()) {
      if (B.taken[i]) continue;
      const d = V().copy(h).sub(B.at).addScaledVector(B.up, -V().copy(h).sub(B.at).dot(B.up)).length();
      if (sunk(d, B.r, B.t) < 0.9 || B.t < 2) continue;
      B.taken[i] = 1;
      for (let j = 0; j < 22; j++) this.float.add(j % 5 < 2 ? 'straw' : 'plank', B.pool, h);
    }
  }

  /** Sea water coils up her staff, then pours down it into the ground. */
  private coil(c: HungerCast, dt: number): void {
    const t = c.t - CAST_S, grow = smooth(0.08, 0.5, c.t), down = smooth(POUR + 0.1, ARRIVE + 0.35, t), k = grow * (1 - smooth(ARRIVE + 0.1, ARRIVE + 0.5, t));
    if (k < 0.02) return;
    const up = c.feet.clone().normalize(), foot = c.stone.clone().addScaledVector(up, -c.stone.clone().sub(c.feet).dot(up) + 0.05), axis = c.stone.clone().sub(foot), [e1, e2] = across(up);
    for (let s = 0; s < 3; s++) this.water.sheet(7, 34, true, (i, j, p, a) => {
      const v = j / 33, y = Math.max(0, v * grow * 1.05 - down * 1.25 * (0.4 + v)), g = v * 7.5 + c.t * 5.5 + s * 2.094, r = (0.34 + 0.3 * Math.sin(v * 3.14)) * (1 + 0.5 * down * (1 - v)), th = (0.05 + 0.06 * Math.sin(Math.PI * v) ** 0.7) * k * (1 + 0.3 * Math.sin(v * 19 + c.t * 12));
      const q = (i / 7) * 6.2832, cx = Math.cos(g), cz = Math.sin(g), o = r + Math.cos(q) * th;
      p.copy(foot).addScaledVector(axis, y).addScaledVector(e1, cx * o).addScaledVector(e2, cz * o).addScaledVector(up, Math.sin(q) * th);
      a[0] = Math.cos(q) * 0.25 + s * 3; a[1] = Math.sin(q) * 0.25; a[2] = v * 5; a[3] = 0.35 + 0.35 * v; a[4] = 1;
    });
    if (Math.random() < dt * 60 * k) { const g = Math.random() * 6.283; this.drops.add(foot.clone().addScaledVector(axis, Math.random() * grow * (1 - down)).addScaledVector(e1, Math.cos(g) * 0.5).addScaledVector(e2, Math.sin(g) * 0.5), up.clone().multiplyScalar(rnd(0.8)).addScaledVector(e1, -Math.sin(g)).addScaledVector(e2, Math.cos(g)), 0.025 + 0.03 * Math.random()); }
  }
}
