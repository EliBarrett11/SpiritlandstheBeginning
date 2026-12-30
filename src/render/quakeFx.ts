/**
 * Earthshake's look: something enormous turns over in its sleep under the land. As she lifts her staff pebbles rise and
 * hang trembling round her, birds burst out of the trees and a long back rolls through the ground from her to the spot.
 * The staff strikes: the shocks run out as swells of real ground, the land breaks into thick plates that lean and grind,
 * stones hop and dust is shaken out of the roofs. At three seconds the rules' rifts tear open: plates tip in, roots snap
 * across the gap, a glow far below lights the dust from underneath. After: the plates settle, stones trickle, dust hangs
 * and drifts, and the plates sink back into the land and leave dark lines that fade (the rifts are the ground's own).
 *
 * When: quakeRun.ts. The ground and grass: quakeGround.ts. The plates: quakePlates.ts. Birds and roots: quakeBits.ts.
 * Every number and colour is in QUAKE_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { otherWhirls } from './blast';
import { across } from './callGround';
import { Debris } from './debris';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { landUnder } from './landUnder';
import { Birds, type Root, Roots } from './quakeBits';
import { type QuakeLand, setQuakes, setSeeds } from './quakeGround';
import type { GroundPhoto } from './groundPhoto';
import { PHOTO, PIECES, Plates } from './quakePlates';
import { back, bare, cracked, crests, heat, LAST, LIE, loose, OVER, RIFT_S, scars, settled, shaking, sinking, SLAM, smooth, SNAP, SUNK, WAVE_S } from './quakeRun';
import { shakeGate } from './shakeGate';
import { lookColour, lookNum, QUAKE_LOOK } from './spellLooks';
import { spellSight } from './spellSight';
import { otherSwells, QUAKES, type Swell } from './swell';
import { R } from './terrainMath';
import type { Land } from './windRun';

/** An Earthshake cast under way (key; her feet; the target; seconds since the cast began). */
export interface QuakeCast { key: number; feet: THREE.Vector3; at: THREE.Vector3; t: number }
/** An Earthshake the rules have (id; centre; seconds since it began; how long it shakes; when the rifts open (s);
 *  each rift arm as points on the ground, in order; the shaking's reach m; seconds between waves). */
export interface QuakeNow { id: number; at: THREE.Vector3; t: number; last: number; riftAt: number; arms: THREE.Vector3[][]; r: number; wave: number }
/** A building near a quake (where; whether its roof is thatch). */
export interface QuakeBuilding { at: THREE.Vector3; thatch: boolean }

const MAX_SEG = 2400;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const THATCH = new THREE.Color(0.55, 0.45, 0.25), THATCH1 = new THREE.Color(0.42, 0.34, 0.18), PLANK = new THREE.Color(0.3, 0.2, 0.12), PLANK1 = new THREE.Color(0.22, 0.15, 0.09);
const DUST0 = new THREE.Color(0.34, 0.29, 0.22), DUST1 = new THREE.Color(0.52, 0.47, 0.4);

/** A strip of flat quads on the ground, rebuilt every frame (additive glow, or a dark scar). */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly a: Float32Array;
  n = 0;
  private readonly side = new THREE.Vector3();
  constructor(glow: boolean, name: string) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 18);
    this.col = new Float32Array(MAX_SEG * 18);
    this.a = new Float32Array(MAX_SEG * 6);
    const uvs = new Float32Array(MAX_SEG * 12);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending });
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1)));
    if (glow) mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.8).add(across.pow(8)));
    else {
      // A dark ragged scar: darkest down its middle, its edges soft.
      mat.colorNode = tsl.attribute('color', 'vec3');
      mat.opacityNode = tsl.attribute('alpha', 'float').mul(tsl.smoothstep(tsl.float(0), tsl.float(0.55), across));
    }
    mat.name = name;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = glow ? 5 : 4;
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, w: number, c: THREE.Color, k: number, alpha: number): void {
    if (this.n >= MAX_SEG) return;
    const side = this.side.subVectors(b, a).cross(up);
    if (side.lengthSq() < 1e-8) return;
    side.normalize().multiplyScalar(w * 0.5);
    const o = this.n * 18, P = this.pos;
    const set = (i: number, p: THREE.Vector3, sgn: number): void => {
      P[o + i * 3] = p.x + side.x * sgn;
      P[o + i * 3 + 1] = p.y + side.y * sgn;
      P[o + i * 3 + 2] = p.z + side.z * sgn;
    };
    set(0, a, -1); set(1, a, 1); set(2, b, -1); set(3, b, -1); set(4, a, 1); set(5, b, 1);
    for (let i = 0; i < 6; i++) {
      this.col[o + i * 3] = c.r * k;
      this.col[o + i * 3 + 1] = c.g * k;
      this.col[o + i * 3 + 2] = c.b * k;
      this.a[this.n * 6 + i] = alpha;
    }
    this.n++;
  }
  finish(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}

/** What one plate is at: how far out (0..1), its own chance, the nearest rift (m, and which way), whether a home stands on it. */
interface Piece { f: number; own: number; rift: number; to: number; house: boolean; h: number; gx: number; gz: number; split: boolean; fell: number }
interface Quake {
  id: number; at: THREE.Vector3; up: THREE.Vector3; x: THREE.Vector3; z: THREE.Vector3; r: number; t: number; land: Land; look: QuakeLand; plates: Plates | null; pieces: Piece[];
  arms: THREE.Vector3[][]; roots: Root[]; still: boolean; wave: number; torn: boolean; dust: number; stones: number; plume: number; trickle: number;
}
interface Cast { feet: THREE.Vector3; t: number; hung: boolean; birds: boolean; slammed: boolean; owed: number }
const V = (): THREE.Vector3 => new THREE.Vector3();

export class QuakeFx {
  readonly group = new THREE.Group();
  /** Camera shake this frame (main.ts takes the largest of the spells'). */
  shake = 0;
  /** Quakes shaking now, for the building view (where, reach m, strength 0..1). */
  readonly shakers: { at: THREE.Vector3; r: number; k: number }[] = [];
  /** For the tools. */
  readonly counts = { quakes: 0, plates: 0 };
  /** Takes the pictures the plates' turf is drawn with (main.ts sets it). */
  photo: GroundPhoto | null = null;
  private readonly quakes: Quake[] = [];
  /** Those that gave way to a newer one: the rules hold them a while yet, and they may not begin again. */
  private readonly gone = new Set<number>();
  private readonly casts = new Map<number, Cast>();
  private readonly slabs = Array.from({ length: QUAKES }, () => new Plates());
  private readonly birds = new Birds();
  private readonly roots = new Roots();
  private readonly debris: Debris;
  private readonly eye = V();
  private readonly hot = lookColour(QUAKE_LOOK.riftColour).clone();
  private readonly lit = new THREE.Color();
  private readonly soil = new THREE.Color();
  private warm = false;
  private time = 0;

  constructor(
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly dayAt: (p: THREE.Vector3) => number,
    private readonly trees: (at: THREE.Vector3, r: number) => THREE.Vector3[],
  ) {
    setSeeds(PIECES.map((p) => p.seed));
    this.debris = new Debris('quake', new THREE.Color(0.075, 0.054, 0.036), new THREE.Color(0.3, 0.24, 0.17), new THREE.Color(0.12, 0.17, 0.05), this.hot.clone().multiplyScalar(this.n('dustGlow')), ground);
    this.debris.ownLight = 0;
    this.group.name = 'earthshake';
    this.group.add(...this.slabs.map((s) => s.mesh), this.birds.mesh, this.roots.mesh, this.debris.group);
  }
  /** While the game loads: everything of it drawn once, so that the first quake does not wait for its shaders. */
  prepare(on: boolean, camera?: THREE.Camera): void {
    this.warm = on;
    for (const s of this.slabs) s.mesh.visible = on;
    if (on && camera) { const at = this.onGround(camera.position, 0); this.photo?.take(this.slabs[0].photo, at, across(at.clone().normalize())[0], 60); }
    for (const m of this.debris.group.children) m.visible = on;
    this.birds.mesh.visible = this.roots.mesh.visible = on;
  }
  private n(k: string): number { return lookNum(QUAKE_LOOK, k); }
  private onGround(p: THREE.Vector3, lift: number, out = V()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }
  /** The place a and b m from a quake's middle along its two directions (on the ground, and `lift` m up). */
  private spot(q: Quake, a: number, b: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    return this.onGround(out.copy(q.at).addScaledVector(q.x, a).addScaledVector(q.z, b), lift, out);
  }
  private high(q: Quake, a: number, b: number): number {
    const p = this._h.copy(q.at).addScaledVector(q.x, a).addScaledVector(q.z, b).normalize();
    return R + this.ground(p.x, p.y, p.z);
  }
  private readonly _h = V();

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: QuakeCast[], quakes: QuakeNow[], buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[], fireSrc: FireSource[]): void {
    this.time += dt;
    this.eye.copy(camera.position);
    this.shakers.length = 0;
    otherSwells.length = 0;
    otherWhirls.length = 0;
    this.roots.begin();
    for (const k of this.casts.keys()) if (!casts.some((c) => c.key === k)) this.casts.delete(k);
    for (const c of casts) this.cast(c, dt);
    for (const id of this.gone) if (!quakes.some((q) => q.id === id)) this.gone.delete(id);
    for (const q of quakes) {
      if (this.gone.has(q.id)) continue;
      let Q = this.quakes.find((x) => x.id === q.id);
      if (!Q) this.quakes.push((Q = this.begin(q, buildings)));
      Q.t = q.t;
    }
    const day = this.quakes.length ? Math.max(...this.quakes.map((q) => this.dayAt(q.at))) : casts.length ? this.dayAt(casts[0].feet) : 1;
    for (let i = this.quakes.length - 1; i >= 0; i--) {
      const q = this.quakes[i];
      // (The rules let it go when it has done shaking: its clock runs on.)
      if (!quakes.some((x) => x.id === q.id)) q.t += dt;
      if (q.t > OVER) { if (q.plates) q.plates.mesh.visible = false; this.quakes.splice(i, 1); continue; }
      this.one(q, dt, day, buildings, fireSrc);
    }
    if (this.quakes.length) { const e = this.quakes[0].land.deep; this.soil.setRGB(e[0] * 0.55, e[1] * 0.55, e[2] * 0.55); }
    setQuakes(this.quakes.map((q) => q.look), this.lit.copy(this.hot).multiplyScalar(this.n('riftGlow') * (0.45 + 0.55 * day)), this.soil);
    this.debris.day = 0.06 + 0.94 * day;
    this.debris.update(dt, camera);
    this.birds.update(dt, 0.1 + 0.9 * day, this.warm);
    this.roots.finish(this.warm);
    this.counts.quakes = this.quakes.length;
    this.counts.plates = this.quakes.filter((q) => q.plates).length;
  }

  private felt(p: THREE.Vector3): number { return Math.max(0, Math.min(1, (150 - this.eye.distanceTo(p)) / 95)) * shakeGate.felt(p); }

  /** Her cast: pebbles that hang, birds, the back that rolls through the land, the strike. */
  private cast(c: QuakeCast, dt: number): void {
    let C = this.casts.get(c.key);
    if (!C) this.casts.set(c.key, (C = { feet: c.feet, t: 0, hung: false, birds: false, slammed: false, owed: 0 }));
    const near = this.eye.distanceTo(c.feet) < 170 || this.eye.distanceTo(c.at) < 170;
    if (!near) return;
    const up = c.feet.clone().normalize();
    if (!C.hung && c.t > 0.1) { C.hung = true; if (c.t < 0.8) this.debris.hang(c.feet, 2.8, 54, 0.62, SLAM - c.t, 5); }
    if (!C.birds && c.t > 0.55) {
      C.birds = true;
      const all = [...this.trees(c.at, 24), ...this.trees(c.feet, 14)].sort(() => Math.random() - 0.5).slice(0, 7);
      for (const t of all) this.birds.burst(t, 4.6, 5 + Math.floor(Math.random() * 5), c.at);
    }
    const b = back(c.t), way = c.at.clone().sub(c.feet), long = way.length();
    if (b.high > 0.01 && long > 2) {
      way.divideScalar(long);
      const side = up.clone().cross(way);
      // A little to and fro, as something alive goes.
      const place = (d: number): THREE.Vector3 => this.onGround(c.feet.clone().addScaledVector(way, Math.max(0, d)).addScaledVector(side, Math.sin(d * 0.55) * 0.7 * Math.min(1, d / 4)), 0);
      const h = this.n('backHigh') * b.high, d = 1.2 + b.way * (long - 1.2), e1 = across(up)[0];
      const swell = (at: THREE.Vector3, rings: [number, number][]): Swell => ({ at, e1, outer: 4, flat: 1, rings, seams: 0, shiver: 0.6 * b.high, mark: 0, press: 0, drawn: 0 });
      const head = place(d);
      otherSwells.push(swell(head, [[0.9, h * 0.6], [0, h * 0.5]]), swell(place(d - 2.6), [[0.4, h * 0.6]]));
      C.owed += dt * 46;
      while (C.owed > 1) { C.owed -= 1; this.debris.burst(place(d + rnd(1)).addScaledVector(side, rnd(1.5)), 0.5, 1, C.owed > 1 ? 0 : 1, 1.8, 2.5, 0, 0); if (Math.random() < 0.35) this.debris.plume(head.clone().addScaledVector(side, rnd(1.6)), up.clone().multiplyScalar(0.7), 0.7, 0.9, 1.6, 0.5, 0); }
    }
    if (!C.slammed && c.t >= SLAM) {
      C.slammed = true;
      const foot = this.onGround(c.feet.clone().addScaledVector(way.clone().normalize(), 0.55), 0.1);
      this.debris.skirt(foot, 0.4, 30, 8, 0.8);
      this.debris.burst(foot, 0.7, 26, 6, 3.6, 4, 6, 0.8);
      this.shake = Math.max(this.shake, this.n('slamShake') * this.felt(foot));
    }
  }

  private begin(q: QuakeNow, buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[]): Quake {
    const at = this.onGround(q.at, 0), up = at.clone().normalize(), [x] = across(up), z = V().crossVectors(x, up), r = q.r * this.n('reach');
    const Q: Quake = {
      id: q.id, at, up, x, z, r, t: q.t, land: landUnder(this.ground, up), plates: null, pieces: [], arms: q.arms.filter((a) => a.length > 0), roots: [], still: false, wave: -1, torn: q.t > RIFT_S + 1, dust: 0, stones: 0, plume: 0, trickle: 0,
      look: { at, e1: x, r, cracked: 0, bare: 0, scars: 0, heat: 0, gx: 0, gz: 0, plates: new Float32Array(PIECES.length * 4) },
    };
    const s = r * 0.8;
    Q.look.gx = (this.high(Q, s, 0) - this.high(Q, -s, 0)) / (2 * s);
    Q.look.gz = (this.high(Q, 0, s) - this.high(Q, 0, -s)) / (2 * s);
    // (More at once than there are plates for: the oldest gives way.)
    if (this.quakes.length >= QUAKES) { const o = this.quakes.shift()!; this.gone.add(o.id); if (o.plates) o.plates.mesh.visible = false; }
    Q.plates = this.slabs.find((p) => !this.quakes.some((o) => o.plates === p)) ?? null;
    if (Q.plates) { Q.plates.place(at, x, up, z, Q.land); if (this.eye.distanceTo(at) < 230) this.photo?.take(Q.plates.photo, at, x, r * PHOTO); }
    this.debris.colour(new THREE.Color(Q.land.dust[0], Q.land.dust[1], Q.land.dust[2]).lerp(new THREE.Color(0.255, 0.215, 0.165), Q.land.rock * 0.75)); // (over bare rock too: earth's dust, not steam)
    const flat = (p: THREE.Vector3): [number, number] => { const o = p.clone().sub(at); return [o.dot(x), o.dot(z)]; };
    const rifts = q.arms.flat().map(flat), homes = buildings(at, r + 3).map((b) => flat(b.at));
    Q.pieces = PIECES.map((c, i) => {
      const a = c.x * r, b = c.z * r;
      let best = 99, to = 0;
      for (const [u, v] of rifts) { const d = Math.hypot(u - a, v - b); if (d < best) { best = d; to = Math.atan2(v - b, u - a); } }
      return { f: Math.hypot(c.x, c.z), own: Math.abs(Math.sin(i * 12.9898 + q.id * 3.1) * 43.7) % 1, rift: best, to, house: homes.some(([u, v]) => Math.hypot(u - a, v - b) < 3.4), h: 0, gx: 0, gz: 0, split: q.t > 2, fell: best < this.n('riftWide') ? RIFT_S + 0.12 + 0.35 * best : 99 };
    });
    // Roots from lip to lip, across each arm.
    for (const arm of q.arms) for (let i = 1; i < arm.length - 1 && Q.roots.length < 22; i++) {
      const along = arm[i + 1].clone().sub(arm[i - 1]);
      if (along.length() > 5) continue;
      const side = along.cross(up).normalize();
      for (let k = 0; k < 2; k++) {
        const m = arm[i].clone().addScaledVector(up.clone().cross(side), rnd(0.7)), w = 1.5 + 0.5 * Math.random();
        Q.roots.push({ a: m.clone().addScaledVector(side, w), b: m.clone().addScaledVector(side, -w), up, own: Math.random(), snap: SNAP(Math.random()), w: 0.022 + 0.045 * Math.random() ** 2 });
      }
    }
    return Q;
  }

  private one(q: Quake, dt: number, day: number, buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[], fireSrc: FireSource[]): void {
    const t = q.t, k = shaking(t), d = this.eye.distanceTo(q.at), near = d < 230, up = q.up, L = q.look, rings = crests(t, q.r);
    if (t < LAST) this.shakers.push({ at: q.at, r: q.r + 3, k });
    let shake = this.n('rollShake') * k * this.felt(q.at);
    L.cracked = cracked(t); L.bare = bare(t); L.scars = scars(t); L.heat = heat(t);
    if (rings.length) {
      otherSwells.push({ at: q.at, e1: q.x, outer: q.r + 4, flat: q.r, rings: rings.map(([a, h]) => [a, h * this.n('waveHigh')]), seams: 0, shiver: k * 0.9, mark: 0, press: 0, drawn: 0 });
      // The trees and the grass whip in and out with it.
      const s = Math.sin(this.time * 10.5);
      otherWhirls.push({ at: q.at, out: q.r + 7, push: Math.abs(s) * k * this.n('whip'), spin: s > 0 ? 0 : -0.01 });
    }
    this.lay(q, rings);
    if (q.t > RIFT_S && q.t < SUNK && near) for (const r of q.roots) {
      const a = this.onGround(r.a, 0.02), b = this.onGround(r.b, 0.02);
      this.roots.add({ ...r, a, b }, t, sinking(t));
    }
    if (!q.torn && t >= RIFT_S) {
      q.torn = true;
      shake = Math.max(shake, this.n('riftShake') * this.felt(q.at));
      if (near) for (const arm of q.arms) for (const p of arm) {
        const g = this.onGround(p, 0.2);
        this.debris.burst(g, 1, 3, 1, 5.2, 4.5, 0, 0);
        for (let i = 0; i < 2; i++) this.debris.plume(g.clone().add(V().set(rnd(0.8), rnd(0.8), rnd(0.8))), up.clone().multiplyScalar(5 + Math.random() * 5).add(V().set(rnd(2), rnd(2), rnd(2))), 1.6, 2.5, 3 + Math.random() * 1.8, 0.8, 0.8);
      }
    }
    this.shake = Math.max(this.shake, shake);
    if (spellSight.sees(q.at) && L.heat > 0.02 && near) {
      // The glow on whoever stands near: one light in the middle, one down each arm.
      const s = this.n('riftLight') * L.heat * (0.2 + 0.8 * (1 - day));
      const spots = [q.at, ...q.arms.filter((a) => a.length > 4).slice(0, 3).map((a) => a[Math.floor(a.length * 0.6)])];
      for (const [i, p] of spots.entries()) { const at = p.clone().normalize().multiplyScalar(q.at.length() + 0.5); fireSrc.push({ x: at.x, y: at.y, z: at.z, r: s * this.hot.r, g: s * this.hot.g, b: s * this.hot.b, range: 9, flicker: 0.35, seed: q.id * 0.7 + i }); }
    }
    if (!near) return;
    const any = (f: number, out: THREE.Vector3, lift = 0.1): THREE.Vector3 => { const a = Math.random() * 6.283, e = Math.sqrt(Math.random()) * q.r * f; return this.spot(q, Math.cos(a) * e, Math.sin(a) * e, lift, out); };
    const each = (key: 'dust' | 'stones' | 'plume' | 'trickle', rate: number, go: () => void): void => { q[key] += dt * rate; while (q[key] > 1) { q[key] -= 1; go(); } };
    if (t < LAST) {
      // Dust that runs with the crests, stones that hop, crumbs off the edges of the plates.
      each('dust', this.n('dustRate') * Math.min(1, rings.length), () => { const [e, h] = rings[Math.floor(Math.random() * rings.length)], a = Math.random() * 6.283, p = this.spot(q, Math.cos(a) * e, Math.sin(a) * e, 0.4, V()); this.debris.plume(p, p.clone().sub(q.at).normalize().multiplyScalar(3.5).addScaledVector(up, 1), 1.2, 1.7, 1.6 + Math.random(), 0.55 * h, 0); });
      each('stones', this.n('stoneRate') * k, () => this.debris.burst(any(1, V()), 0.7, 2, Math.random() < 0.25 ? 1 : 0, 2.6, 2.6, 0, 0));
      const wave = Math.floor(t / WAVE_S);
      if (wave !== q.wave) { q.wave = wave; this.shed(q, buildings); }
    }
    // Out of the rifts, lit from below while they are hot; then thin dust that hangs and drifts.
    if (t > RIFT_S && t < RIFT_S + 9) each('plume', this.n('plumeRate') * (1 - (t - RIFT_S) / 9), () => { const arm = q.arms[Math.floor(Math.random() * q.arms.length)], p = this.onGround(arm[Math.floor(Math.random() * arm.length)], 1); this.debris.plume(p, up.clone().multiplyScalar(3.4 + 3 * Math.random()).add(V().set(rnd(0.8), rnd(0.8), rnd(0.8))), 1.9, 2.1, 3 + Math.random() * 2, 0.4, 0.9); });
    else if (t > LAST && t < LAST + 16) each('plume', 2.2 * (1 - (t - LAST) / 16), () => this.debris.plume(any(1.05, V(), 0.9), q.x.clone().multiplyScalar(0.8).addScaledVector(up, 0.25), 2.2, 1, 6, 0.26, 0));
    // Loose stones that trickle down the edges.
    if (t > RIFT_S + 1 && t < LAST + 14) each('trickle', 9 * (1 - (t - RIFT_S - 1) / (LAST + 13 - RIFT_S)), () => { const r = q.roots[Math.floor(Math.random() * q.roots.length)]; if (r) this.debris.burst(this.onGround(Math.random() < 0.5 ? r.a : r.b, 0.05), 0.3, 1, 0, 0.9, 3, 0, 0); });
  }

  /** Every plate where it is now: on the land's own lean, lifted and tilted as it grinds, tipping into a rift, sinking at the end. */
  private lay(q: Quake, rings: readonly [number, number][]): void {
    const P = q.plates, t = q.t, out = q.look.plates;
    if (!P) return;
    if (t > SUNK) { P.mesh.visible = false; out.fill(0); q.plates = null; return; }
    if (q.still && t < LIE) return;
    const calm = settled(t), sunk = sinking(t), k = shaking(t), s = q.r * 0.085, g = s * 0.72;
    let any = false;
    PIECES.forEach((c, i) => {
      const p = q.pieces[i], a = c.x * q.r, b = c.z * q.r, free = loose(p.f, t);
      const none = (w: number): void => { P.at[i].set(0, -60, 0, 0); out.set([0, 0, 0, w], i * 4); };
      if (p.house || free <= 0.001) { none(0); return; }
      // (Also one whose ground has gone from under it.)
      if (p.fell > 90 && t > RIFT_S + 0.3 && t < LAST + 1 && p.h && this.high(q, a, b) < p.h - 1.3) p.fell = t;
      const down = Math.max(0, t - p.fell);
      if (!down && t < LAST + 1 && (t < RIFT_S || p.rift > this.n('riftWide') + 1.6 || !p.h)) {
        const h = this.high(q, a, b), low = h - 0.6, at = (u: number, v: number): number => Math.max(low, this.high(q, a + u, b + v)), hx = at(s, 0), lx = at(-s, 0), hz = at(0, s), lz = at(0, -s), c1 = at(g, g), c2 = at(g, -g), c3 = at(-g, g), c4 = at(-g, -g);
        const lim = (v: number): number => Math.max(-0.5, Math.min(0.5, v));
        p.gx = lim(((hx - lx) * s + (c1 + c2 - c3 - c4) * g) / (2 * s * s + 4 * g * g)); p.gz = lim(((hz - lz) * s + (c1 - c2 + c3 - c4) * g) / (2 * s * s + 4 * g * g));
        const mid = (h + hx + lx + hz + lz + c1 + c2 + c3 + c4) / 9, u = p.gx, v = p.gz;
        // (High enough that the land's own lumps do not stand through it.)
        p.h = mid + Math.min(0.8, Math.max(0, h - mid, hx - mid - u * s, lx - mid + u * s, hz - mid - v * s, lz - mid + v * s, c1 - mid - (u + v) * g, c2 - mid - (u - v) * g, c3 - mid + (u - v) * g, c4 - mid + (u + v) * g));
      }
      if (p.h < R + 0.05) { none(0); return; }
      any = true;
      const m = Math.sin(i * 7.7 + q.id), n = Math.sin(i * 3.3 + 1.7 * q.id), lean = this.n('lean') * free * calm;
      let h = p.h + (0.05 + 0.24 * p.own * calm) * free, gx = p.gx * 0.9 + lean * m, gz = p.gz * 0.9 + lean * n;
      // Grinding: each on its own beat, hardest as a shock goes under it.
      h += 0.05 * k * Math.sin(t * 31 + i * 2.1); gx += 0.07 * k * Math.sin(t * 23 + i * 4.7); gz += 0.07 * k * Math.sin(t * 27 + i * 1.3);
      const e = Math.max(0.1, p.f * q.r);
      for (const [far, high] of rings) { const u = (e - far) / 2, w = Math.exp(-u * u) * high * this.n('waveHigh'); h += w; gx -= (w * u * a) / e; gz -= (w * u * b) / e; }
      // Those at a rift's lip lean in over it; those over it tip and go down.
      const lip = p.rift < this.n('riftWide') + 1.5 ? smooth(RIFT_S, RIFT_S + 0.7, t) * 0.2 : 0, tip = lip + Math.min(1.3, down * 1.5);
      gx -= Math.cos(p.to) * tip; gz -= Math.sin(p.to) * tip;
      h -= 4.2 * down * down + sunk * 0.42;
      const fell = p.h - h > 4.6;
      if (fell) { none(-1); return; }
      // Its plane for the grass and those who stand on it; then the plate itself in the quake's own frame.
      if (down > 0.12) out.set([0, 0, 0, -1], i * 4); else out.set([gx, gz, h - gx * a - gz * b, 1], i * 4);
      const w = this._w.copy(q.at).addScaledVector(q.x, a).addScaledVector(q.z, b).normalize().multiplyScalar(h).sub(q.at);
      P.at[i].set(w.dot(q.x), w.dot(q.up) + 0.012, w.dot(q.z), q.r * (0.86 + 0.14 * free) * (1 - 0.5 * smooth(0.7, 1.05, down)));
      const lx = gx - a / R, lz = gz - b / R, l = Math.hypot(lx, lz);
      if (l > 1e-4) P.tip[i].set(-lz / l, 0, lx / l, Math.atan(l)); else P.tip[i].set(0, 1, 0, 0);
      if (!p.split && free > 0.35) { p.split = true; if (Math.random() < 0.7) this.debris.burst(this.spot(q, a, b, 0.2, this._w), q.r * 0.1, 3, 1, 3.4, 3.5, 1, 0.9); }
    });
    q.still = t > LAST + 2.2;
    P.mesh.visible = any;
  }
  private readonly _w = V();

  /** Dust, thatch and planks shaken out of the roofs with each shock. */
  private shed(q: Quake, buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[]): void {
    for (const b of buildings(q.at, q.r + 3)) {
      const u = b.at.clone().normalize(), top = this.onGround(b.at, 2.6);
      for (let k = 0; k < this.n('shedBits'); k++) {
        const thatch = b.thatch && Math.random() < 0.7;
        this.fire.cloud(top.clone().add(V().set(rnd(1.4), rnd(1.4), rnd(1.4))), V().set(rnd(2), rnd(2), rnd(2)).addScaledVector(u, 0.5 + Math.random()), thatch ? 0.09 : 0.12, 0, 1.6, thatch ? THATCH : PLANK, thatch ? THATCH1 : PLANK1, thatch ? -4 : -9.8, thatch ? 1.2 : 0.1);
      }
      for (let k = 0; k < 5; k++) this.debris.plume(top.clone().add(V().set(rnd(1.6), rnd(1.6), rnd(1.6))), V().set(rnd(1.4), rnd(1.4), rnd(1.4)).addScaledVector(u, -0.6), 0.9, 1.1, 2.2, 0.55, 0);
      this.fire.cloud(this.onGround(b.at, 0.4), u.clone().multiplyScalar(0.6), 1.2, 1.2, 2.5, DUST0, DUST1, 0.1, 1);
    }
  }
}
