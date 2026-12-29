/**
 * War Fever's look (Elliott's new look): the earth becomes a war drum and its beat gets into their blood. Each beat of
 * her fist strikes the ground: dust, stones and grass jump, red-hot cracks spread from her feet. Her cry runs over the
 * grass as a wall of fire, the air bending before it. Where it lands the great drum of ember light opens under her
 * fighters, a horned war mask of fire rises over them, roars, and breaks apart onto them. Their war paint burns
 * (people.ts), their weapons are red-hot and drip flame, their eyes burn, their breath smokes, their feet leave glowing
 * prints; every swing leaves a burning arc and every blow throws sparks. All of it beats like one heart (warRun.ts).
 *
 * The ground: warGround.ts; the mask: warMask.ts; the arcs: strands.ts; every number and colour: WAR_LOOK
 * (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Blast } from './blast';
import { daylight } from './boltFx';
import { across, Footprints } from './callGround';
import { Debris } from './debris';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { warBeat, warLight } from './people';
import { WAR_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { R } from './terrainMath';
import { WarGround, WAR_SPOTS } from './warGround';
import { WarMask } from './warMask';
import { heartbeat, maskAt, MASK_BREAK, MASK_GONE, PAINT_FROM, PAINT_S, WAR_BEATS } from './warRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, mix, mx_noise_float, pow, smoothstep, uniform, uv, varying, vec3 } = tsl as any;

/** A cast under way: key, her feet, the target, seconds into it, and the cry's flight 0..1. */
export interface WarCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** Where it lands: id, centre, radius (m), seconds since, whose it is (tribe). */
export interface WarLand { id: number; at: THREE.Vector3; r: number; t: number; tribe: number }
/** Someone fevered: feet, the way they face, seconds since it took them, seconds left, seconds since their last blow (-1: none lately), whether they hold a weapon that glows. */
export interface WarOne { id: number; feet: THREE.Vector3; fwd: THREE.Vector3; t: number; left: number; swing: number; armed: boolean }
/** A blow one of them landed this frame: on whom (feet), and from where. */
export interface WarHit { at: THREE.Vector3; from: THREE.Vector3 }
export type EachWeapon = (each: (from: THREE.Vector3, to: THREE.Vector3) => void) => void;

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const FAR_M = 240, LICKS = 900;
const SMOKE1 = new THREE.Color(0.16, 0.15, 0.14), DUST0 = new THREE.Color(0.3, 0.2, 0.13);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
/** Seeded 0..1 for one person. */
const seedOf = (id: number): number => { const v = Math.sin(id * 78.233 + 3.1) * 43758.5453; return v - Math.floor(v); };

/** The way a blade's tip has gone, newest last. */
interface Trail { tip: THREE.Vector3; base: THREE.Vector3; path: { a: THREE.Vector3; t: number; k: number }[]; seen: boolean; seed: number }

export class WarFx {
  readonly group = new THREE.Group();
  readonly blasts: Blast[] = [];
  readonly counts = { points: 0, fevered: 0 };
  private readonly licks: { x: THREE.Vector3; v: THREE.Vector3; h: number; age: number; life: number; seed: number }[] = [];
  private readonly S: Strands;
  private readonly flames: THREE.InstancedMesh;
  private readonly soil: WarGround;
  private readonly masks: WarMask[];
  private readonly debris: Debris;
  private readonly prints: Footprints;
  private readonly uPrint: N = uniform(1);
  private trails: Trail[] = [];
  private readonly casts = new Map<number, { beats: number; feet: THREE.Vector3; t: number; seen: number }>();
  private readonly lands = new Map<number, { side: THREE.Vector3; burst: boolean; hit: boolean; seen: number }>();
  private readonly ones = new Map<number, { step: THREE.Vector3; foot: number; breath: number; poured: boolean; seen: number }>();
  private t = 0;
  private frame = 0;

  constructor(private readonly fire: FireFx, private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number, radius: number, private readonly weapons: EachWeapon) {
    this.group.name = 'war-fever';
    this.S = new Strands('war-fever', { core: lookColour(WAR_LOOK.coreColour), glow: lookColour(WAR_LOOK.glowColour), deep: lookColour(WAR_LOOK.deepColour), coreK: 1.2, glowK: 0.42, pace: 1.6 }, 9000);
    this.flames = this.makeFlames();
    this.soil = new WarGround(ground, radius);
    this.masks = Array.from({ length: WAR_SPOTS }, () => new WarMask());
    this.debris = new Debris('war', new THREE.Color(0.14, 0.09, 0.06), DUST0, new THREE.Color(0.12, 0.2, 0.06), lookColour(WAR_LOOK.deepColour).clone().multiplyScalar(0.5), ground);
    this.prints = new Footprints(lookColour(WAR_LOOK.deepColour), lookColour(WAR_LOOK.glowColour), 400, this.num('printLife'), this.uPrint, ground);
    this.prints.mesh.name = 'war-prints';
    this.group.add(this.soil.group, this.S.mesh, this.flames, ...this.masks.map((m) => m.mesh), this.debris.group, this.prints.mesh);
  }

  private num(k: string): number { return lookNum(WAR_LOOK, k); }

  private onGround(x: THREE.Vector3, lift: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + Math.max(0, this.ground(x.x / l, x.y / l, x.z / l)) + lift);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: readonly WarCast[], lands: readonly WarLand[], people: readonly WarOne[], hits: readonly WarHit[], fires: FireSource[]): void {
    this.t += dt;
    this.frame++;
    this.blasts.length = 0;
    const S = this.S, cam = camera.position, hot = lookColour(WAR_LOOK.glowColour), light = Math.min(1, Math.max(0, (daylight() - 0.24) / 0.76)), dark = 1 - light;
    warLight.value = 0.42 + 0.58 * light;
    this.uPrint.value = 0.35 + 0.65 * light;
    this.debris.day = daylight();
    this.debris.update(dt, camera);
    this.prints.update(dt);
    this.soil.begin(this.t);
    for (const m of this.masks) m.mesh.visible = false;
    S.begin(camera, this.t);
    const lamp = (p: THREE.Vector3, k: number, range: number, seed: number): void => { fires.push({ x: p.x, y: p.y, z: p.z, r: hot.r * k, g: hot.g * k * 1.25, b: hot.b * k, range, flicker: 0.22, seed }); };

    // ---- her cast: the beats, the cracks, the wall of fire
    let slot = 0;
    for (const c of casts) {
      let C = this.casts.get(c.key);
      if (!C) this.casts.set(c.key, (C = { beats: 0, feet: this.onGround(c.feet.clone(), 0), t: 0, seen: 0 }));
      C.t = c.t; C.seen = this.frame;
      if (cam.distanceTo(c.feet) > FAR_M) continue;
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1);
      while (C.beats < WAR_BEATS.length && c.t >= WAR_BEATS[C.beats]) {
        const n = ++C.beats;
        this.debris.burst(C.feet, 1.5 + n * 0.7, 10 + n * 7, 5 + n * 3, 2.4 + n * 0.6, 6, 4 + n * 2, 0.42);
        for (let i = 0; i < 16 * n; i++) { const a = rnd(3.14), r = 0.4 + Math.random() * 2.4; this.spark(this.onGround(C.feet.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), 0.05), up, 2.6, hot); }
      }
      if (c.k <= 0) continue;
      // The cry: a wall of fire on the front of it, a lower one behind, the air bending before them.
      const far = c.feet.distanceTo(c.to), r = Math.max(0.8, far * c.k), spread = 0.72 - 0.26 * c.k, k = smooth(0, 0.12, c.k);
      this.soil.wall(C.feet, e1, e2, r, -spread, spread, 1.5 + 1.5 * c.k, 0.28, k, 3.1);
      this.soil.wall(C.feet, e1, e2, Math.max(0.5, r - 1.5), -spread * 0.9, spread * 0.9, 1 + 0.6 * c.k, 0.2, k * 0.7, 9.4);
      const front = C.feet.clone().addScaledVector(e1, r - 3.2);
      this.blasts.push({ at: this.onGround(front, 0), crater: 0.01, burn: 0, front: 3.8, push: 0.95, bend: 0.1 });
      lamp(this.onGround(C.feet.clone().addScaledVector(e1, r), 1.2), (1.2 + 3 * dark) * k, 12, 9501);
      for (let i = 0; i < 26; i++) if (Math.random() < dt * 60) {
        const a = rnd(spread), on = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)), x = this.onGround(C.feet.clone().addScaledVector(on, r - Math.random() * 1.5), 0.1);
        if (i < 9) this.flame(x, on.multiplyScalar(8).addScaledVector(up, 1 + Math.random()), 0.18 + Math.random() * 0.34 * c.k);
        else if (i < 22) this.flame(x, up.clone().multiplyScalar(0.3), 0.05 + Math.random() * 0.1);
        else this.spark(x, up, 4, hot);
        if (i === 13) this.debris.skirt(x, 0.4, 1, 1.5, 0.7, 0.4);
      }
    }
    for (const [key, C] of this.casts) {
      if (C.seen !== this.frame) C.t += dt;
      if (C.t > 6) { this.casts.delete(key); continue; }
      const b1 = C.t - WAR_BEATS[0], b2 = C.t - WAR_BEATS[1];
      if (b1 < 0 || cam.distanceTo(C.feet) > FAR_M) continue;
      const kick = Math.exp(-b1 / 0.18) + (b2 > 0 ? Math.exp(-b2 / 0.18) : 0);
      if (slot < WAR_SPOTS) this.soil.crack(slot++, C.feet, 2.1 * (1 - Math.exp(-b1 / 0.07)) + (b2 > 0 ? 1.8 * (1 - Math.exp(-b2 / 0.08)) : 0), Math.min(1, 0.75 + 0.5 * kick) * (1 - smooth(1.6, 5, C.t)), light, seedOf(key) * 9, this.t);
      for (const b of [b1, b2]) if (b > 0 && b < 0.6) this.blasts.push({ at: C.feet, crater: 0.01, burn: 0, front: 5 * (1 - Math.exp(-b * 6)), push: 0.95 * (1 - b / 0.6), bend: 0.045 * (1 - b / 0.6) });
      if (dark > 0.05 && C.t < 5) lamp(C.feet.clone().addScaledVector(C.feet.clone().normalize(), 0.8), dark * (0.8 + 1.8 * kick) * (1 - smooth(1.6, 5, C.t)), 8, 9502);
    }

    // ---- where it lands: the drum, the ring of fire, the mask
    slot = 0;
    for (const z of lands) {
      if (cam.distanceTo(z.at) > FAR_M || slot >= WAR_SPOTS) continue;
      const up = z.at.clone().normalize(), at = this.onGround(z.at.clone(), 0), [e1, e2] = across(up), last = 6.5;
      let L = this.lands.get(z.id);
      if (!L) {
        // It turns its face to whoever looks on.
        const to = cam.clone().sub(at); to.addScaledVector(up, -to.dot(up)).normalize();
        this.lands.set(z.id, (L = { side: up.clone().cross(to).normalize(), burst: false, hit: false, seen: 0 }));
      }
      L.seen = this.frame;
      const open = 1 - (1 - Math.min(1, z.t / 0.45)) ** 2.2, blow = Math.exp(-z.t / 0.25) + (z.t > MASK_BREAK ? Math.exp(-(z.t - MASK_BREAK) / 0.3) : 0) + 0.8 * maskAt(z.t).jaw * (1 - smooth(MASK_BREAK, MASK_BREAK + 0.2, z.t));
      this.soil.drum(slot, at, open * 1.02, (this.num('drumLight') + 0.55 * blow) * (1 - smooth(3.4, last, z.t)), light, z.tribe, z.t);
      const k = 1 - smooth(0.35, 1.25, z.t);
      if (k > 0) {
        this.soil.wall(at, e1, e2, Math.max(0.5, z.r * open * 0.98), 0, 6.2832, (1.1 + 1.5 * Math.sin(Math.min(1, z.t / 0.7) * 3.14)) * (0.35 + 0.65 * k), 0.12, k, 5.7);
        this.blasts.push({ at, crater: 0.01, burn: 0, front: z.r * open, push: 0.9 * k, bend: 0.1 * k });
      }
      if (!L.hit) { L.hit = true; if (z.t < 0.5) this.debris.skirt(at, z.r * 0.4, 18, 5, 0.9, 0.5); }
      const M = maskAt(z.t);
      if (z.t < MASK_GONE) {
        const size = this.num('maskSize'), high = this.num('maskHigh') + 0.5 * M.jaw, fwd = L.side.clone().cross(up);
        // (Its face a little down, toward them and the camera; it throws its head back to roar.)
        const tilt = -0.1 + 0.34 * M.jaw * (1 - M.apart), u2 = up.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(fwd, -Math.sin(tilt)), f2 = L.side.clone().cross(u2);
        const mid = at.clone().addScaledVector(up, high - (1 - M.up) * size * 1.15);
        this.masks[slot].put(mid, L.side, u2, f2, size * (0.82 + 0.18 * M.up + 0.05 * M.jaw), high, Math.max(0.02, M.up), M.jaw, M.apart, this.t, light);
        lamp(at.clone().addScaledVector(up, 4), (0.8 + 4 * dark) * M.up * (1 + M.jaw) * (1 - M.apart), 19, 9510 + slot);
        // Fire streams up off its brow, horns and jaw; at its roar it pours out of its mouth.
        if (M.apart <= 0) for (let i = 0; i < 9; i++) if (Math.random() < dt * 60 * M.up) {
          const a = Math.random() * 6.283, x = mid.clone().addScaledVector(L.side, Math.cos(a) * size * (0.36 + (Math.sin(a) > 0.4 ? 0.2 : 0))).addScaledVector(u2, Math.sin(a) * size * 0.45).addScaledVector(f2, size * 0.08);
          this.flame(x, up.clone().multiplyScalar(2.5), 0.45 + Math.random() * 0.75);
          if (i < 4) this.spark(x, up, 3, hot);
        }
        if (M.jaw > 0.5 && M.apart <= 0) for (let i = 0; i < 6; i++) if (Math.random() < dt * 60)
          this.flame(mid.clone().addScaledVector(u2, -size * 0.27).addScaledVector(f2, size * 0.25).addScaledVector(L.side, rnd(size * 0.12)), f2.clone().multiplyScalar(6 + Math.random() * 4).addScaledVector(L.side, rnd(2.5)).addScaledVector(u2, -1 - Math.random() * 2), 0.5 + Math.random() * 0.6);
        // The roar shakes the air out in rings.
        if (M.jaw > 0.3 && M.apart <= 0) this.blasts.push({ at, crater: 0.01, burn: 0, front: ((z.t * 13) % 6) + 2.5, push: 0.5, bend: 0.05 });
      }
      if (z.t >= MASK_BREAK && !L.burst) {
        L.burst = true;
        if (z.t < MASK_BREAK + 0.4) for (let i = 0; i < 90; i++) {
          const a = Math.random() * 6.283, r = Math.random() * 2.6, x = at.clone().addScaledVector(up, 3.4 + Math.random() * 4).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
          this.spawn(x, e1.clone().multiplyScalar(Math.cos(a) * 4).addScaledVector(e2, Math.sin(a) * 4).addScaledVector(up, 1 + rnd(2.5)), 0.8 + Math.random() * 0.7, 0.05 + Math.random() * 0.05, 0, hot.clone().multiplyScalar(2.4), 0.7, -7);
        }
      }
      slot++;
    }
    for (const [id, L] of this.lands) if (L.seen !== this.frame) this.lands.delete(id);

    // ---- the fevered
    let n = 0, near = 1e9, left = 0;
    const lamps: { d: number; p: THREE.Vector3; k: number; id: number }[] = [];
    for (const p of people) {
      n++;
      const d = cam.distanceTo(p.feet);
      if (d < near) { near = d; left = p.left; }
      if (d > 170) continue;
      let o = this.ones.get(p.id);
      if (!o) this.ones.set(p.id, (o = { step: p.feet.clone(), foot: 1, breath: Math.random(), poured: p.t > 1, seen: 0 }));
      o.seen = this.frame;
      const up = p.feet.clone().normalize(), e1 = p.fwd.clone().addScaledVector(up, -p.fwd.dot(up)).normalize(), e2 = up.clone().cross(e1), seed = seedOf(p.id), k = smooth(PAINT_FROM, PAINT_FROM + PAINT_S, p.t) * smooth(0, 4.5, p.left);
      // The mask's fire comes down into them: two strands wind down round each and sink in.
      const g = (p.t - MASK_BREAK + 0.15 - seed * 0.2) / 0.85;
      if (g > 0 && g < 1) for (let s = 0; s < 2; s++) {
        const m = 30, head = 1 - (1 - g) ** 1.7, tail = Math.max(0, head * 1.5 - 0.6);
        for (let i = 0; i < m; i++) {
          const f = tail + (head - tail) * (i / (m - 1)), a = f * 9 + s * 3.14 + seed * 6.28, r = 0.95 - 0.68 * f;
          S.pts[i].copy(p.feet).addScaledVector(up, 5.2 - f * 4.1).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
          S.wid[i] = 0.2 * Math.max(1, d / 45) * (0.4 + 0.6 * Math.sin((i / (m - 1)) * 3.14));
          S.str[i] = Math.sin((i / (m - 1)) * 3.1416) * (1 - smooth(0.75, 1, g));
        }
        S.ribbon(m, seed + s * 0.5);
      }
      // Bare fists: a burning arc before them (weapons leave their own, below).
      if (!p.armed && p.swing >= 0.05 && p.swing < 0.45 && d < 110) {
        const q = (p.swing - 0.05) / 0.4, m = 20, flip = seed > 0.5 ? 1 : -1, head = smooth(0, 0.45, q), tail = Math.max(0, q * 1.5 - 0.5);
        for (let i = 0; i < m; i++) {
          const f = tail + (head - tail) * (i / (m - 1)), a = (1.15 - 2.3 * f) * flip;
          S.pts[i].copy(p.feet).addScaledVector(up, 1.65 - 0.6 * f + 0.15 * Math.sin(f * 3.14)).addScaledVector(e1, Math.cos(a) * 0.85).addScaledVector(e2, Math.sin(a) * 0.85);
          S.wid[i] = 0.17 * (0.35 + 0.65 * (i / (m - 1)));
          S.str[i] = (i / (m - 1)) ** 1.4 * (1 - q) ** 0.7;
        }
        S.ribbon(m, seed + 0.3);
      }
      if (d < 120 && Math.random() < dt * this.num('burns') * k)
        this.flame(p.feet.clone().addScaledVector(up, 1.1 + Math.random() * 0.45).addScaledVector(e1, -0.1 + rnd(0.12)).addScaledVector(e2, rnd(0.24)), up.clone().multiplyScalar(0.7).addScaledVector(e1, -0.5), 0.1 + Math.random() * 0.12);
      if (d < 100 && Math.random() < dt * this.num('sparks') * (p.left < 5 ? 3 : k))
        this.spark(p.feet.clone().addScaledVector(up, 0.4 + Math.random() * 1.2).addScaledVector(e1, rnd(0.25)).addScaledVector(e2, rnd(0.25)), up, p.left < 5 ? 0.7 : 1.1, p.left < 5 ? lookColour(WAR_LOOK.deepColour) : hot);
      // Their breath smokes.
      o.breath += dt * this.num('breath');
      if (o.breath > 1 && d < 60 && k > 0.3) {
        o.breath = Math.random() * 0.2;
        const c0 = SMOKE1.clone().multiplyScalar(0.25 + 0.75 * light), mouth = p.feet.clone().addScaledVector(up, 1.58).addScaledVector(e1, 0.2);
        for (let i = 0; i < 3; i++) this.fire.cloud(mouth.clone(), e1.clone().multiplyScalar(0.9 + 0.25 * i).addScaledVector(up, 0.25), 0.06 + i * 0.025, 0.26, 0.7, c0, c0, 0.2, 1.5);
        this.spark(mouth, e1, 0.8, hot);
      }
      // Glowing prints.
      if (p.feet.distanceTo(o.step) > this.num('stride')) {
        if (k > 0.25 && d < 120 && p.feet.distanceTo(o.step) < 3) this.prints.press(p.feet, p.feet.clone().sub(o.step), (o.foot = -o.foot), 0.34);
        o.step.copy(p.feet);
      }
      if (dark > 0.05 && k > 0.05) lamps.push({ d, p: p.feet.clone().addScaledVector(up, 2.5), k: k * dark, id: p.id });
    }
    for (const [id, o] of this.ones) if (o.seen !== this.frame) this.ones.delete(id);
    const beat = n ? heartbeat(left) : 0;
    warBeat.value = beat;
    lamps.sort((a, b) => a.d - b.d);
    for (const l of lamps.slice(0, 10)) lamp(l.p, l.k * this.num('lamp') * (0.6 + 0.6 * beat), 6.5, 9520 + (l.id & 63));

    if (n) this.blades(dt, cam, hot);
    else this.trails.length = 0;
    // ---- a blow that lands: sparks and embers fly on from it
    for (const h of hits) {
      if (cam.distanceTo(h.at) > 130) continue;
      const up = h.at.clone().normalize(), on = h.at.clone().sub(h.from); on.addScaledVector(up, -on.dot(up)).normalize();
      const x = h.at.clone().addScaledVector(up, 1.2).addScaledVector(on, -0.3);
      this.fire.glow(x, new THREE.Vector3(), 0.75, 0.14, hot.clone().multiplyScalar(1.6), hot.clone().multiplyScalar(0.2));
      for (let i = 0; i < 22; i++) this.spawn(x.clone(), on.clone().multiplyScalar(1.5 + Math.random() * 4).addScaledVector(up, Math.random() * 3.4).add(new THREE.Vector3(rnd(2.2), rnd(2.2), rnd(2.2))), 0.35 + Math.random() * 0.55, 0.022 + Math.random() * 0.03, 0, hot.clone().multiplyScalar(2.6), 1, -9);
      for (let i = 0; i < 3; i++) this.flame(x.clone().addScaledVector(up, rnd(0.2)), on.clone().multiplyScalar(2 + rnd(1)).addScaledVector(up, 1), 0.16 + Math.random() * 0.16);
    }
    this.lick(dt, camera);
    this.counts.points = S.n;
    this.counts.fevered = n;
    S.end();
  }

  /** The weapons: flames off the blade, and behind a swing the arc its tip has gone. */
  private blades(dt: number, cam: THREE.Vector3, hot: THREE.Color): void {
    const S = this.S;
    for (const T of this.trails) T.seen = false;
    this.weapons((base, tip) => {
      if (cam.distanceTo(tip) > 110) return;
      let T: Trail | null = null, best = 1.3;
      for (const q of this.trails) { if (q.seen) continue; const d = q.tip.distanceTo(tip) + q.base.distanceTo(base); if (d < best) { best = d; T = q; } }
      if (!T) this.trails.push((T = { tip: tip.clone(), base: base.clone(), path: [], seen: true, seed: Math.random() }));
      const v = dt > 0 ? T.tip.distanceTo(tip) / dt : 0;
      T.seen = true;
      T.path.push({ a: tip.clone(), t: this.t, k: smooth(3.5, 8, v) });
      if (Math.random() < dt * this.num('bladeBurns') * (1 + smooth(3, 8, v) * 2)) {
        const up = tip.clone().normalize();
        this.flame(base.clone().lerp(tip, 0.25 + 0.75 * Math.random()), up.clone().multiplyScalar(0.8).add(tip.clone().sub(T.tip).multiplyScalar(dt > 0 ? 0.2 / dt : 0)), 0.09 + Math.random() * 0.1);
        if (Math.random() < 0.3) this.spark(tip.clone(), up, 0.7, hot);
      }
      T.tip.copy(tip); T.base.copy(base);
    });
    this.trails = this.trails.filter((T) => T.seen);
    for (const T of this.trails) {
      while (T.path.length && T.path[0].t < this.t - 0.26) T.path.shift();
      const P = T.path, m = Math.min(40, P.length);
      if (m < 4 || !P.some((q) => q.k > 0.1)) continue;
      for (let i = 0; i < m; i++) {
        const q = P[P.length - m + i], f = i / (m - 1);
        S.pts[i].copy(q.a); S.wid[i] = 0.05 + 0.2 * f; S.str[i] = q.k * f ** 1.2 * 1.3;
      }
      S.ribbon(m, T.seed);
    }
  }

  /** A tongue of flame starts at x: h metres tall, moving with v. */
  private flame(x: THREE.Vector3, v: THREE.Vector3, h: number): void {
    if (this.licks.length < LICKS) this.licks.push({ x: x.clone(), v: v.clone(), h: h * 2.6, age: 0, life: 0.35 + Math.random() * 0.3, seed: Math.random() });
  }

  /** The tongues lick upward, waver and tear off: upright squares turned to the camera, their shape made by noise. */
  private lick(dt: number, camera: THREE.Camera): void {
    const M = this.flames, info = M.geometry.getAttribute('fL') as THREE.InstancedBufferAttribute, up = new THREE.Vector3(), side = new THREE.Vector3(), to = new THREE.Vector3(), at = new THREE.Vector3(), m = new THREE.Matrix4();
    let n = 0;
    for (let k = this.licks.length - 1; k >= 0; k--) {
      const f = this.licks[k];
      f.age += dt;
      if (f.age >= f.life) {
        this.licks.splice(k, 1);
        continue;
      }
      f.v.multiplyScalar(Math.max(0, 1 - 3 * dt));
      f.x.addScaledVector(f.v, dt);
      up.copy(f.x).normalize();
      to.copy(camera.position).sub(f.x);
      side.copy(up).cross(to).normalize();
      to.copy(side).cross(up);
      const w = f.h * 0.46;
      m.makeBasis(side.multiplyScalar(w), at.copy(up).multiplyScalar(f.h), to);
      m.setPosition(at.copy(f.x).addScaledVector(up, f.h * 0.42 - 0.15));
      M.setMatrixAt(n, m);
      info.setXY(n++, f.age / f.life, f.seed);
    }
    M.count = n;
    M.visible = n > 0;
    M.instanceMatrix.needsUpdate = info.needsUpdate = true;
  }

  private makeFlames(): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const info = new THREE.InstancedBufferAttribute(new Float32Array(LICKS * 2), 2);
    info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fL', info);
    const I: N = varying(attribute('fL', 'vec2')), p: N = uv(), y: N = p.y, age: N = I.x, seed: N = I.y;
    const run: N = age.mul(1.9), n1: N = mx_noise_float(vec3(p.x.mul(2.2).add(seed.mul(37)), y.mul(2.4).sub(run), seed.mul(19)));
    const n2: N = mx_noise_float(vec3(p.x.mul(6).add(seed.mul(71)), y.mul(5).sub(run.mul(2.2)), seed.mul(53)));
    // A tongue: round at its foot, drawn to a point, bent about more the higher it goes.
    const x: N = p.x.sub(0.5).mul(2).add(n1.mul(y).mul(1.15)).abs();
    const half: N = pow(y.oneMinus().max(0), float(0.75)).mul(smoothstep(-0.05, 0.3, y)).mul(0.6);
    const body: N = half.sub(x).add(n2.mul(0.2)).sub(age.mul(age).mul(0.55).mul(y.add(0.35)));
    const thick: N = smoothstep(0, 0.3, body).mul(smoothstep(0, 0.08, y));
    const c = lookColour(WAR_LOOK.flameCore), f = lookColour(WAR_LOOK.flameColour), d = lookColour(WAR_LOOK.emberMid);
    const hot: N = smoothstep(0.12, 0.5, body).mul(y.oneMinus().max(0));
    mat.colorNode = mix(mix(vec3(d.r, d.g, d.b), vec3(f.r, f.g, f.b), smoothstep(0.02, 0.32, body)), vec3(c.r, c.g, c.b), hot).mul(hot.mul(hot).mul(1.8).add(1));
    mat.opacityNode = thick.mul(0.92).mul(smoothstep(1, 0.75, age));
    mat.name = 'war-fever-flames';
    const M = new THREE.InstancedMesh(g, mat, LICKS);
    M.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    M.name = mat.name;
    M.frustumCulled = false;
    M.renderOrder = 9;
    M.count = 0;
    M.visible = false;
    return M;
  }

  private spark(x: THREE.Vector3, up: THREE.Vector3, rise: number, col: THREE.Color): void {
    this.spawn(x.addScaledVector(up, 0.1), up.clone().multiplyScalar(rise * (0.6 + 0.6 * Math.random())).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 0.5 + Math.random() * 0.5, 0.028 + Math.random() * 0.015, 0, col.clone().multiplyScalar(2.2), 1, 0.4);
  }
}
