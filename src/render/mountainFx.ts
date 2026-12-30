/**
 * Fire Mountain's look (step 256, Elliott's plan): the land itself breaks open and a volcano is born. Her palm meets the
 * earth and a crack runs from it to the spot, birds burst up, the ground jumps. The land splits into slabs with light
 * between them, that ride up on the rising flanks and slide off. A moment of silence; then the top blows off: a shell of
 * squeezed air and a wall of dust race out and lay the grass flat. A rolling pillar of ash climbs, lit red from below,
 * lightning in it, and spreads into a dark roof. Burning rocks fly out and set the grass alight. At the end its foot
 * lifts off, ash falls like snow, and the rock cools with a last red glow in its cracks.
 *
 * When: fireRun.ts. The pillar: fireColumn.ts. Splits, crack, shell, lightning: fireGround.ts. The slabs: quakePlates.ts.
 * The lava rivers are the ground's own (terrainMaterial.ts), their flames and steam spellView's. The rules are as they
 * were. Every number and colour is in MOUNTAIN_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { otherWhirls } from './blast';
import { across } from './callGround';
import { Debris, Dust } from './debris';
import { otherDusks } from './eclipse';
import { EmberCoals } from './emberCoals';
import { COLUMNS, FireColumn } from './fireColumn';
import { Crack, Shell, Splits, Strokes } from './fireGround';
import { CAST_S, AFTER, HEAVE_S, PALM, RISE_S, TOP, ash, buried, foot, head, heat, hush, jumps, loose, pour, roof, run, slide, smooth, split, thin } from './fireRun';
import { landUnder } from './landUnder';
import { Birds } from './quakeBits';
import { PHOTO, PIECES, Plates } from './quakePlates';
import { shakeGate } from './shakeGate';
import { MOUNTAIN_LOOK, lookColour, lookNum } from './spellLooks';
import { spellSight } from './spellSight';
import { otherSwells } from './swell';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import type { GroundPhoto } from './groundPhoto';

/** A Fire Mountain cast under way (key; her free palm or null; the target; seconds since the cast began; its length). */
export interface MountainCast { key: number; palm: THREE.Vector3 | null; at: THREE.Vector3; t: number; last: number }
/** A Fire Mountain the rules have (id; centre; seconds since it began to rise; seconds since it erupted, < 0 before;
 *  seconds the eruption lasts). */
export interface MountainNow { id: number; at: THREE.Vector3; t: number; erupt: number; last: number }
/** A lava bomb in the air (id; the crater; where it lands; 0..1 of its flight; seconds it flies). */
export interface MountainBomb { id: number; from: THREE.Vector3; to: THREE.Vector3; k: number; fly: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;
type Scorch = (key: number, mid: THREE.Vector3, p: THREE.Vector3, wide: number) => void;

/** A crack, a jagged line on the ground: its points in the frame (m along, m across), how wide, and when it starts (0..1). */
interface Line { pts: [number, number][]; w: number; from: number }
interface Cast { from: THREE.Vector3; to: THREE.Vector3; way: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; long: number; lines: Line[]; t: number; end: number; birds: boolean; hop: number; grit: number; drawn: number; struck: boolean; licks: number; shot: boolean }
interface Mount {
  id: number; base: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; erupt: number; last: number; seed: number;
  plates: Plates | null; heaved: boolean; blown: boolean; owed: Record<string, number>; flash: number; flashAt: THREE.Vector3; next: number; arcs: THREE.Vector3[][];
}
interface Bomb { to: THREE.Vector3; from: THREE.Vector3; k: number; size: number; axis: THREE.Vector3; seed: number; owed: number; mount: number }

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const FLAKE = new THREE.Color(0.2, 0.19, 0.18), FLAKE1 = new THREE.Color(0.32, 0.3, 0.29);
/** How far out the slabs lie (m). */
export const REACH = 20;

export class MountainFx {
  readonly group = new THREE.Group();
  /** Camera shake this frame (main.ts takes the largest of the spells'). */
  shake = 0;
  /** Heat haze for main.ts's shimmer (like Ember Rain's). */
  readonly haze = { at: V(), height: 14, strength: 0 };
  /** How dim the light is round an erupting mountain the camera is near (0..1; main.ts lowers the exposure). */
  gloom = 0;
  /** For the tools: crack segments drawn, the light added last frame, mountains drawn. */
  readonly counts = { seg: 0, light: 0, mounts: 0 };
  /** Takes the picture the slabs' turf is drawn with (main.ts sets it). */
  photo: GroundPhoto | null = null;
  private readonly casts = new Map<number, Cast>();
  private readonly mounts: Mount[] = [];
  private readonly over = new Set<number>();
  private readonly bombs = new Map<number, Bomb>();
  private flashes: { at: THREE.Vector3; t: number }[] = [];
  private readonly column = new FireColumn();
  private readonly splits: Splits[];
  private readonly crack = new Crack();
  private readonly shell = new Shell();
  private readonly strokes = new Strokes();
  private readonly slabs = new Plates();
  private readonly birds = new Birds();
  private readonly coals: EmberCoals;
  private readonly debris: Debris;
  private readonly steam: Dust;
  private readonly cam = V();
  private readonly w = V();
  private readonly q = new THREE.Quaternion();
  private warm = false;
  private time = 0;

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly dayAt: (p: THREE.Vector3) => number,
    private readonly trees: (at: THREE.Vector3, r: number) => THREE.Vector3[],
    private readonly scorch: Scorch,
  ) {
    this.splits = Array.from({ length: COLUMNS }, () => new Splits(ground));
    this.coals = new EmberCoals(ground);
    this.debris = new Debris('mountain', new THREE.Color(0.075, 0.056, 0.04), new THREE.Color(0.3, 0.25, 0.19), new THREE.Color(0.12, 0.17, 0.05), lookColour(MOUNTAIN_LOOK.lavaColour).clone().multiplyScalar(0.7), ground);
    this.group.name = 'fire-mountain';
    this.steam = new Dust('mountain-steam', new THREE.Color(0.5, 0.49, 0.48), new THREE.Color(1, 0.3, 0.07), 150, ground);
    this.steam.lift = 1.1;
    this.group.add(...this.splits.map((s) => s.sheet.mesh), this.crack.mesh, this.slabs.mesh, this.birds.mesh, this.coals.group, this.debris.group, this.steam.mesh, this.column.group, this.shell.mesh, this.strokes.mesh);
  }
  /** Every part is drawn once behind the loading screen, so none is built at its first use. */
  prepare(on: boolean): void {
    this.warm = on;
    this.slabs.mesh.visible = this.birds.mesh.visible = this.shell.mesh.visible = this.steam.mesh.visible = on;
    for (const m of this.debris.group.children) m.visible = on;
  }

  private n(k: string): number { return lookNum(MOUNTAIN_LOOK, k); }
  private high(p: THREE.Vector3): number { const u = this.w.copy(p).normalize(); return R + Math.max(0, this.ground(u.x, u.y, u.z)); }
  private onGround(p: THREE.Vector3, lift: number, out = V()): THREE.Vector3 { const h = this.high(p); return out.copy(p).setLength(h + lift); }
  /** The spot a m along and b m across a mountain's frame, on the ground. */
  private spot(m: Mount, a: number, b: number, lift: number): THREE.Vector3 { return this.onGround(m.base.clone().addScaledVector(m.e1, a).addScaledVector(m.e2, b), lift); }
  private round(m: Mount, r: number, lift: number): THREE.Vector3 { const a = Math.random() * 6.283; return this.spot(m, Math.cos(a) * r, Math.sin(a) * r, lift); }
  private away(m: Mount, p: THREE.Vector3): THREE.Vector3 { const d = p.clone().sub(m.base); return d.addScaledVector(m.up, -d.dot(m.up)).normalize(); }
  private felt(p: THREE.Vector3): number { return Math.max(0, Math.min(1, (200 - this.cam.distanceTo(p)) / 120)) * shakeGate.felt(p); }
  /** Steam and thin smoke off lava that cools at a spot. */
  vapour(at: THREE.Vector3, big = 1): void { this.steam.add(at, V(rnd(0.5), rnd(0.5), rnd(0.5)), (1.5 + Math.random()) * big, 2.1 * big, (3.2 + Math.random() * 1.8) * Math.sqrt(big), 0.2 + Math.random() * 0.2, 0.5); }
  private light(src: FireSource[], p: THREE.Vector3, k: number, range: number, flicker: number, seed: number, g = 0.33, b = 0.06): void {
    if (k < 0.05 || !spellSight.sees(p)) return;
    src.push({ x: p.x, y: p.y, z: p.z, r: k, g: g * k, b: b * k, range, flicker, seed });
    this.counts.light += k;
  }

  /** dt: effect time (slowed with the game); realDt: wall time. */
  update(dt: number, camera: THREE.Camera, casts: MountainCast[], mounts: MountainNow[], bombs: MountainBomb[], fireSrc: FireSource[], realDt = dt): void {
    this.time += dt;
    this.cam.copy(camera.position);
    this.counts.light = 0;
    this.column.begin(this.time, this.warm); this.crack.begin(); this.strokes.begin(); this.coals.begin(this.time);
    for (const s of this.splits) s.sheet.mesh.visible = this.warm;
    this.shell.mesh.visible = this.warm;
    let gloom = 0;
    this.haze.strength = 0;
    for (const c of casts) this.cast(c);
    for (const [key, f] of this.casts) {
      if (!casts.some((c) => c.key === key)) { f.end = Math.max(0, f.end) + dt; if (f.end > 14) { this.casts.delete(key); continue; } }
      this.running(f, dt, fireSrc, key);
    }
    for (const id of this.over) if (!mounts.some((m) => m.id === id)) this.over.delete(id);
    for (const z of mounts) {
      if (this.over.has(z.id)) continue;
      const m = this.mounts.find((x) => x.id === z.id) ?? this.begin(z);
      m.t = z.t; m.last = z.last;
      m.erupt = z.erupt >= 0 ? z.erupt : -1;
    }
    for (let i = this.mounts.length - 1; i >= 0; i--) {
      const m = this.mounts[i];
      // (The rules let it go soon after it has done pouring: its clock runs on.)
      if (!mounts.some((z) => z.id === m.id)) { m.t += dt; if (m.erupt >= 0) m.erupt += dt; }
      if (m.t > RISE_S + m.last + AFTER) { if (m.plates) { m.plates.mesh.visible = false; m.plates = null; } this.mounts.splice(i, 1); }
    }
    // (Who gets a pillar: those still at work before those that are going out, then the nearest.)
    const far = (m: Mount): number => m.base.distanceTo(this.cam) + 400 * thin(m.erupt, m.last), near = [...this.mounts].sort((a, b) => far(a) - far(b));
    for (const m of this.mounts) gloom = Math.max(gloom, this.one(m, near.indexOf(m), dt, Math.min(realDt, 0.1), fireSrc));
    this.stones(bombs, dt, Math.min(realDt, 0.1), fireSrc);
    this.coals.update(dt, this.warm, () => undefined);
    const day = this.mounts.length ? this.dayAt(this.mounts[this.mounts.length - 1].base) : casts.length ? this.dayAt(casts[0].at) : 1;
    this.debris.day = 0.07 + 0.93 * day;
    this.debris.update(dt, camera);
    this.steam.day.value = 0.06 + 0.94 * day;
    this.steam.update(dt, camera);
    this.birds.update(dt, 0.1 + 0.9 * day, this.warm);
    this.crack.finish(this.warm); this.strokes.finish(this.warm);
    this.gloom += (gloom - this.gloom) * Math.min(1, realDt * 0.8);
    this.counts.seg = this.crack.count; this.counts.mounts = this.mounts.length;
  }

  // ---- her cast

  private cast(c: MountainCast): void {
    let f = this.casts.get(c.key);
    // (Her palm is on the ground only then.)
    if (!f && c.t < PALM - 0.1) return;
    if (!f) {
      const from = this.onGround(c.palm && c.palm.lengthSq() > 1 ? c.palm : c.at, 0), to = this.onGround(c.at, 0), up = from.clone().normalize();
      const d = to.clone().sub(from), long = Math.max(1, d.length()), way = d.addScaledVector(up, -d.dot(up)).normalize(), side = up.clone().cross(way), lines: Line[] = [];
      const line = (x: number, y: number, ang: number, len: number, w: number, start: number, forks: number, home: boolean): void => {
        const pts: [number, number][] = [[x, y]], step = 0.55, n = Math.max(2, Math.round(len / step));
        let a = ang;
        for (let i = 1; i <= n; i++) {
          a = ang + (a - ang) * 0.72 + rnd(0.85);
          x += Math.cos(a) * step; y += Math.sin(a) * step;
          // (The main one always comes back to its way.)
          if (home) y *= 0.86;
          pts.push([x, y]);
          if (forks > 0 && Math.random() < 0.2 && i < n - 2) line(x, y, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), 1.2 + Math.random() * 3.2, w * 0.5, start + (i / n) * (home ? 1 : 0.3), forks - 1, false);
        }
        lines.push({ pts, w, from: start });
      };
      line(0, 0, 0, long, this.n('castWidth'), 0, 2, true);
      line(0, 0.1, 0.3, long * 0.55, this.n('castWidth') * 0.6, 0, 1, true);
      for (let k = 0; k < 6; k++) line(0, 0, k * 1.05 + rnd(0.3), 1.5 + Math.random() * 2.3, this.n('castWidth') * 0.6, 0, k % 2, false);
      f = { from, to, way, side, up, long, lines, t: 0, end: -1, birds: false, hop: 0, grit: 0, drawn: 0, struck: false, licks: 0, shot: false };
      this.casts.set(c.key, f);
    }
    f.t = c.t; f.end = -1;
  }

  /** The crack as it runs: a black tear, white-hot at its tip, that cools behind it. */
  private running(f: Cast, dt: number, src: FireSource[], key: number): void {
    if (this.cam.distanceTo(f.from) > 220) return;
    const broken = f.end >= 0 && f.t < 2.3, k = f.end < 0 ? run(f.t) : broken ? run(f.t) : 1, cool = f.end < 0 ? 1 : Math.exp(-f.end / 3.2), dark = f.end < 0 ? 0.95 : 0.95 * (1 - smooth(6, 14, f.end));
    const a = V(), b = V(), put = (p: readonly [number, number], out: THREE.Vector3): THREE.Vector3 => this.onGround(out.copy(f.from).addScaledVector(f.way, p[0]).addScaledVector(f.side, p[1]), 0.05, out);
    // (What lies under the mountain goes with it.)
    const under = this.mounts.find((m) => m.t > 0.7 && m.base.distanceTo(f.to) < 6), gone = (p: THREE.Vector3): boolean => !!under && p.distanceTo(under.base) < REACH * smooth(0.7, 2, under.t);
    for (const l of f.lines) {
      const g = Math.min(1, Math.max(0, (k - l.from) * 1.0 / Math.max(0.2, 1 - l.from) * (l.from ? 2.2 : 1))), n = l.pts.length - 1, upto = g * n;
      if (g <= 0) continue;
      put(l.pts[0], a);
      for (let i = 0; i < upto; i++) {
        const last = Math.min(1, upto - i), p = l.pts[i], q = l.pts[i + 1];
        put([p[0] + (q[0] - p[0]) * last, p[1] + (q[1] - p[1]) * last], b);
        const wide = (j: number): number => l.w * (1 - 0.55 * (j / n)) * Math.min(1, (upto - j) / 2.5 + 0.12), hot = (j: number): number => cool * (0.62 + 0.55 * Math.exp(-(upto - j) / 4) + 0.12 * Math.sin(j * 1.3 - this.time * 9));
        if (!gone(b)) this.crack.add(a, b, f.up, wide(i), wide(i + 1), hot(i), hot(i + 1), dark);
        a.copy(b);
      }
    }
    if (f.end >= 0) return;
    const tip = put([f.long * k, 0], V()), up = tip.clone().normalize(), flame = lookColour(MOUNTAIN_LOOK.lavaColour);
    this.light(src, tip.clone().addScaledVector(up, 0.8), 9 * smooth(PALM - 0.05, PALM + 0.15, f.t), 9, 0.3, key % 97);
    this.calling(f, dt, src, key, up);
    // (The slabs' tops are painted from the land as it lies before it breaks: a moment later the rules have made it rock.)
    if (!f.shot && f.t > CAST_S - 0.5 && !this.mounts.some((m) => m.plates)) { f.shot = true; this.portrait(this.onGround(f.to, 0)); }
    // Grit and sparks leap out where it tears; the birds go up.
    f.grit += dt * (k > 0 && k < 1 ? 70 : 0);
    for (; f.grit > 1; f.grit--) {
      if (Math.random() < 0.5) this.debris.burst(tip.clone().add(V(rnd(0.4), rnd(0.4), rnd(0.4))), 0.4, 1, Math.random() < 0.35 ? 1 : 0, 3, 2.4, 0, 0);
      this.spawn(tip.clone().add(V(rnd(0.3), rnd(0.3), rnd(0.3))), V(rnd(1.4), rnd(1.4), rnd(1.4)).addScaledVector(up, 2 + Math.random() * 3.5), 0.4 + Math.random() * 0.5, 0.06, -0.04, flame.clone().multiplyScalar(2.4), 0.6, -8);
    }
    if (!f.birds && f.t > PALM + 0.25) {
      f.birds = true;
      for (const t of [...this.trees(f.to, 26), ...this.trees(f.from, 12)].sort(() => Math.random() - 0.5).slice(0, 7)) this.birds.burst(t, 4.6, 5 + Math.floor(Math.random() * 5), f.to);
    }
    // Flames stand in the fresh tear behind its tip.
    f.licks += dt * 60 * smooth(0.03, 0.15, k);
    if (!spellSight.sees(f.from)) f.licks = 0;
    for (; f.licks > 1; f.licks--) { const p = f.lines[0].pts, i = Math.min(p.length - 1, Math.floor(p.length * k * Math.sqrt(Math.random()))); this.fire.licks(put(p[i], V()), 1, 0.12, 0.42 + 0.3 * Math.random()); }
    // The ground at the spot jumps, harder and harder, and lifts a little.
    const j = jumps(f.t);
    if (j <= 0) return;
    this.shake = Math.max(this.shake, this.n('castShake') * j * this.felt(f.to));
    const upT = f.to.clone().normalize(), beat = Math.abs(Math.sin(f.t * 11));
    otherSwells.push({ at: f.to, e1: across(upT)[0], outer: 16, flat: 1, rings: [[(f.t * 9) % 14, 0.16 * j], [0, (0.18 + 0.2 * beat) * j]], seams: 0, shiver: j, mark: 0, press: 0, drawn: 0 });
    f.hop += dt * this.n('castDust') * j;
    for (; f.hop > 1; f.hop--) {
      const x = Math.random() * 6.283, d = Math.sqrt(Math.random()) * this.n('castDustR'), [e1, e2] = across(upT), p = this.onGround(f.to.clone().addScaledVector(e1, Math.cos(x) * d).addScaledVector(e2, Math.sin(x) * d), 0.05);
      if (Math.random() < 0.6) this.debris.burst(p, 0.3, 1, Math.random() < 0.3 ? 1 : 0, 2 + 1.6 * j, 2, 0, 0); else this.debris.plume(p, upT.clone().multiplyScalar(1.6), 0.7, 0.9, 0.9, 0.5 * j, 0);
    }
    this.light(src, f.to.clone().addScaledVector(upT, 0.4), 6 * j, 13, 0.4, (key % 97) + 3, 0.2, 0.04);
  }

  /** Round her: the daylight sinks, embers are drawn out of the land into her hand; then her palm strikes the earth. */
  private calling(f: Cast, dt: number, src: FireSource[], key: number, up: THREE.Vector3): void {
    const day = this.dayAt(f.from), pull = smooth(0.05, 0.5, f.t) * (1 - smooth(PALM - 0.12, PALM, f.t)), hit = Math.exp(-Math.max(0, f.t - PALM) / 0.28) * (f.t >= PALM ? 1 : 0), flame = lookColour(MOUNTAIN_LOOK.lavaColour), hot = lookColour(MOUNTAIN_LOOK.hotColour);
    const sunk = smooth(0, PALM, f.t) * (1 - smooth(CAST_S - 0.8, CAST_S, f.t));
    if (sunk > 0.01) otherDusks.push({ at: f.from, r: 11, deep: this.n('castDusk') * sunk * (0.3 + 0.7 * day), copper: true });
    const palm = f.from.clone().addScaledVector(up, 0.25), [e1, e2] = across(up);
    f.drawn += dt * this.n('castEmbers') * pull;
    for (; f.drawn > 1; f.drawn--) {
      const x = Math.random() * 6.283, d = 2.5 + Math.random() * 5, p = this.onGround(f.from.clone().addScaledVector(e1, Math.cos(x) * d).addScaledVector(e2, Math.sin(x) * d), 0.1 + Math.random() * 0.9), life = 0.45 + 0.35 * Math.random();
      const v = palm.clone().sub(p).multiplyScalar(1 / life), side = V().crossVectors(up, v).multiplyScalar(0.45);
      this.spawn(p, v.add(side).addScaledVector(up, 0.8), life, 0.035 + Math.random() * 0.035, -0.02, (Math.random() < 0.25 ? hot : flame).clone().multiplyScalar(2), 0.2, 0);
    }
    if (pull > 0) otherWhirls.push({ at: f.from, out: 8, push: -0.35 * pull, spin: 0.35 * pull });
    this.light(src, f.from.clone().addScaledVector(up, 0.7), 5 * pull + 46 * hit + 7 * smooth(PALM, PALM + 0.2, f.t), 7 + 6 * hit, 0.3, (key % 97) + 7, 0.24, 0.04);
    if (!f.struck && f.t >= PALM) {
      f.struck = true;
      this.debris.skirt(f.from, 0.8, 26, 8, 0.75, 0.75);
      this.debris.burst(f.from, 0.9, 20, 10, 5.5, 4, 1, 0.8);
      for (let i = 0; i < 70; i++) { const x = Math.random() * 6.283, v = e1.clone().multiplyScalar(Math.cos(x)).addScaledVector(e2, Math.sin(x)).multiplyScalar(2 + Math.random() * 7).addScaledVector(up, 1.5 + Math.random() * 5); this.spawn(palm.clone(), v, 0.4 + Math.random() * 0.7, 0.045, -0.03, (Math.random() < 0.3 ? hot : flame).clone().multiplyScalar(2.4), 0.5, -9.8); }
    }
    if (hit > 0.02) {
      const w = f.t - PALM;
      this.shake = Math.max(this.shake, 0.5 * hit * this.felt(f.from));
      otherWhirls.push({ at: f.from, out: 3 + 16 * w, push: hit, spin: 0 });
      otherSwells.push({ at: f.from, e1, outer: 11, flat: 1, rings: [[w * 15, 0.3 * hit]], seams: 0, shiver: hit, mark: 0, press: 0, drawn: 0 });
    }
  }

  /** The land's own colours round `base`, for the slabs. */
  private portrait(base: THREE.Vector3): void {
    if (this.cam.distanceTo(base) >= 260) return;
    this.photo?.take(this.slabs.photo, base, across(base.clone().normalize())[0], REACH * PHOTO);
    this.taken.copy(base);
  }

  // ---- the mountain

  private begin(z: MountainNow): Mount {
    const base = this.onGround(z.at, 0), up = base.clone().normalize(), [e1] = across(up), e2 = V().crossVectors(e1, up);
    if (this.mounts.length >= 4) { const o = this.mounts.shift()!; this.over.add(o.id); if (o.plates) o.plates.mesh.visible = false; }
    const m: Mount = { id: z.id, base, up, e1, e2, t: z.t, erupt: z.erupt, last: z.last, seed: (z.id * 0.618) % 1, plates: null, heaved: z.t > HEAVE_S + 0.5, blown: z.erupt > 1, owed: {}, flash: 0, flashAt: V(), next: 1.6, arcs: [] };
    const land = landUnder(this.ground, up);
    this.debris.colour(new THREE.Color(land.dust[0], land.dust[1], land.dust[2]));
    // Slabs of the land as it lies now, if it is seen from its start.
    const old = this.mounts.find((o) => o.plates);
    if (z.t < 0.6 && (!old || old.t > 6)) {
      if (old) old.plates = null;
      m.plates = this.slabs;
      if (this.taken.distanceTo(base) > 1.5) this.portrait(base);
      this.taken.set(0, 0, 0);
      this.slabs.place(base, e1, up, e2, land);
    }
    this.mounts.push(m);
    return m;
  }

  /** `rate` times a second. */
  private each(m: Mount, key: string, rate: number, dt: number, what: () => void): void {
    let o = (m.owed[key] ?? Math.random()) + rate * dt;
    for (let k = 0; o >= 1 && k < 40; o--, k++) what();
    m.owed[key] = Math.min(o, 1);
  }

  /** Draws one; gives how dim it makes the day for whoever is near. */
  private one(m: Mount, rank: number, dt: number, real: number, src: FireSource[]): number {
    const t = m.t, e = m.erupt, d = this.cam.distanceTo(m.base), day = this.dayAt(m.base), h = heat(t, m.last), quiet = 1 - hush(t);
    const lip = m.base.clone().setLength(this.high(m.base) + (e >= 0 ? 4.4 : 0.6)), flow = e >= 0 ? pour(e, m.last) : 0, seen = spellSight.sees(m.base);
    // Nothing of it under the fog, not even black against the sky (what has gone by unseen does not happen later).
    if (!seen) {
      m.heaved ||= t > HEAVE_S; m.blown ||= e > 0.3;
      if (m.plates) m.plates.mesh.visible = false;
      return 0;
    }
    if (rank < this.splits.length) this.splits[rank].put(this.onGround(m.base, 0), split(t), h * (0.45 + 0.55 * quiet), day, m.seed * 40, this.time);
    this.lay(m);
    if (d > 280) return 0;
    const flame = lookColour(MOUNTAIN_LOOK.lavaColour), hot = lookColour(MOUNTAIN_LOOK.hotColour);
    if (e < 0) {
      const k = smooth(0, 0.8, t) * quiet;
      this.shake = Math.max(this.shake, this.felt(m.base) * (this.n('riseShake') * smooth(0, 2, t) * quiet + this.n('heaveShake') * Math.exp(-(((t - HEAVE_S) / 0.15) ** 2))));
      this.light(src, lip.clone().addScaledVector(m.up, 2), this.n('riseLight') * smooth(0, 2, t) * quiet, 30, 0.35, m.id * 1.3, 0.24, 0.04);
      // Boulders and hot stones thrown off it, dust that pours out from under its foot.
      this.each(m, 'rock', 46 * k, dt, () => { const p = this.round(m, Math.sqrt(Math.random()) * REACH * 0.85, 0.4); this.debris.burst(p, 0.8, 1, Math.random() < 0.4 ? 1 : 0, 6 + Math.random() * 5, 6, 0, 0); });
      this.each(m, 'hot', 40 * k, dt, () => { const p = this.round(m, Math.sqrt(Math.random()) * REACH * 0.8, 0.3); this.spawn(p, this.away(m, p).multiplyScalar(2 + Math.random() * 3).addScaledVector(m.up, 4 + Math.random() * 6), 0.8 + Math.random() * 0.8, 0.09, -0.03, flame.clone().multiplyScalar(2.2), 0.2, -9.8); });
      this.each(m, 'dust', this.n('riseDust') * k, dt, () => { const p = this.round(m, REACH * (0.55 + 0.5 * Math.random()), 0.5); this.debris.plume(p, this.away(m, p).multiplyScalar(6 + Math.random() * 4).addScaledVector(m.up, 0.9), 2, 2.6, 2.2 + Math.random(), 0.8, 0.2); });
      if (!m.heaved && t >= HEAVE_S) {
        m.heaved = true;
        this.debris.skirt(m.base, REACH * 0.75, 34, 13, 2.2, 0.9);
        for (let i = 0; i < 9; i++) this.debris.burst(this.round(m, REACH * 0.8 * Math.sqrt(Math.random()), 0.3), 1.6, 5, 3, 8, 7, 2, 2);
      }
      if (t > 0.2 && t < 1.8) otherWhirls.push({ at: m.base, out: REACH + 8, push: 0.5 * smooth(0.2, 0.5, t) * (1 - smooth(1.2, 1.8, t)), spin: -0.01 });
      return 0;
    }
    if (!m.blown) { m.blown = true; this.blast(m, lip, flame, hot); }
    const b = Math.exp(-e / 0.4), glare = this.n('craterLight') * flow * (0.35 + 0.65 * (1 - day)) + this.n('blastLight') * b;
    this.light(src, lip.clone().addScaledVector(m.up, 5), glare, 50 + 14 * (1 - day), 0.35, m.id * 2.7, 0.32, 0.06);
    this.shake = Math.max(this.shake, this.felt(m.base) * (this.n('blastShake') * Math.exp(-e / 0.55) + this.n('eruptShake') * flow));
    // The shell of air, and the wind that lays the grass flat as it goes by.
    if (e < 0.6) this.shell.put(lip, 3 + 110 * (1 - Math.exp(-e * 2.6)), 0.3 * (1 - smooth(0.05, 0.6, e)));
    if (e < 3) otherWhirls.push({ at: m.base, out: 12 + 46 * (1 - Math.exp(-e * 2)), push: (1 - smooth(0.7, 3, e)) * smooth(0, 0.1, e), spin: -0.01 });
    const gone = thin(e, m.last);
    if (rank < COLUMNS) {
      this.sparksIn(m, dt, flow, lip, src);
      this.column.put(rank, { at: lip, up: m.up, e1: m.e1, t: e, head: head(e), roof: roof(e), foot: foot(e, m.last) - 3, thin: gone, heat: Math.min(1.5, flow + 0.9 * b), light: 0.045 + 0.955 * day, seed: m.seed, flash: this._f.set(m.flashAt.x, m.flashAt.y, m.flashAt.z, m.flash) });
    }
    const dim = roof(e) * (1 - gone);
    if (dim > 0.01) otherDusks.push({ at: m.base, r: 44, deep: dim * this.n('dusk') * (0.25 + 0.75 * day), copper: true });
    const near = Math.max(0, Math.min(1, (110 - d) / 60)) * flow * this.n('haze');
    if (near > this.haze.strength) { this.haze.strength = near; this.haze.at.copy(lip); }
    if (d < 230) this.pouring(m, lip, e, flow, dt, real, flame, hot);
    return dim * Math.max(0, Math.min(1, (160 - d) / 90));
  }
  private readonly _f = new THREE.Vector4();
  /** Where the last picture of the land was taken. */
  private readonly taken = new THREE.Vector3();

  private blast(m: Mount, lip: THREE.Vector3, flame: THREE.Color, hot: THREE.Color): void {
    if (this.cam.distanceTo(lip) > 260) return;
    for (let i = 0; i < 4; i++) this.fire.burst(lip.clone().addScaledVector(m.up, i * 1.6).add(V(rnd(1.4), rnd(1.4), rnd(1.4))));
    this.coals.burst(lip, m.up, 17, 34, 40, 9);
    this.debris.skirt(m.base, 17, 44, 17, 2.6, 1);
    this.debris.skirt(m.base, 21, 30, 24, 2, 0.8);
    this.debris.burst(lip, 3, 34, 6, 17, 8, 8, 3);
    for (let i = 0; i < 90; i++) { const v = V(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(5 + Math.random() * 9).addScaledVector(m.up, 8 + Math.random() * 15); this.spawn(lip.clone(), v, 1 + Math.random() * 1.3, 0.1 + Math.random() * 0.1, -0.04, (Math.random() < 0.4 ? hot : flame).clone().multiplyScalar(2.6), 0.35, -9.8); }
  }

  private pouring(m: Mount, lip: THREE.Vector3, e: number, flow: number, dt: number, real: number, flame: THREE.Color, hot: THREE.Color): void {
    // Lava thrown up out of the crater in gusts: heavy clots, and spray that shines.
    const gust = flow * (0.45 + 0.9 * Math.max(0, Math.sin(e * 2.1 + m.id) * Math.sin(e * 0.83)));
    this.each(m, 'clot', 7 * gust, dt, () => this.coals.burst(lip.clone().add(V(rnd(1.4), rnd(1.4), rnd(1.4))), m.up, 8 + Math.random() * 5, 1, 1, 4.5));
    this.each(m, 'spray', this.n('fountainRate') * gust, dt, () => {
      const v = V(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(1 + Math.random() * 2.8).addScaledVector(m.up, 7 + Math.random() * 9);
      this.spawn(lip.clone().add(V(rnd(1.2), rnd(1.2), rnd(1.2))), v, 1 + Math.random() * 0.8, 0.045 + Math.random() * 0.07, -0.02, (Math.random() < 0.15 ? hot : flame).clone().multiplyScalar(1.7), 0.12, -9.8);
    });
    this.each(m, 'lick', 26 * flow, real, () => this.fire.licks(lip.clone().add(V(rnd(2), rnd(2), rnd(2))), 1, 1.2, 1.1));
    // Slabs of dust that still roll down the flanks at first; steam and smoke along them later.
    this.each(m, 'roll', 16 * flow * (1 - smooth(1, 5, e)), real, () => { const p = this.round(m, 7 + Math.random() * 11, 0.6); this.debris.plume(p, this.away(m, p).multiplyScalar(7).addScaledVector(m.up, -1), 2, 2.4, 2.4, 0.8, 0.3); });
    const after = Math.max(0, 1 - smooth(m.last, m.last + 40, e));
    this.each(m, 'fume', 3.2 * after * smooth(4, 9, e), real, () => { const p = this.round(m, 3 + Math.random() * 13, 0.4); this.vapour(p); });
    // Ash like snow, over a wide ring, and round whoever looks.
    this.each(m, 'ash', this.n('ashRate') * ash(e, m.last), real, () => {
      const p = this.round(m, Math.sqrt(Math.random()) * this.n('ashRadius'), 4 + Math.random() * 12);
      if (p.distanceTo(this.cam) < 14) return; // (close by they are only smudges)
      this.fire.cloud(p, m.up.clone().multiplyScalar(-(0.9 + Math.random() * 0.8)).add(V(rnd(0.7), rnd(0.7), rnd(0.7))), 0.06 + Math.random() * 0.04, 0.01, 8, FLAKE, FLAKE1, 0, 0.05);
    });
  }

  /** Lightning in the pillar: often at first, then now and then; it jumps along the smoke's skin on the side one sees. */
  private sparksIn(m: Mount, dt: number, flow: number, lip: THREE.Vector3, src: FireSource[]): void {
    m.next -= dt * flow;
    m.flash *= Math.exp(-dt / 0.09);
    if (m.next <= 0 && flow > 0.2) {
      m.next = 0.35 + Math.random() * (m.erupt < 7 ? 0.9 : 2.2);
      m.flash = this.n('strokeGlow') * (0.7 + 0.6 * Math.random());
      const to = this.cam.clone().sub(lip), face = Math.atan2(to.dot(V().crossVectors(m.e1, m.up)), to.dot(m.e1)) + rnd(1.1), z = V().crossVectors(m.e1, m.up);
      const y0 = 7 + Math.random() * 12, y1 = Math.min(TOP - 1, y0 + 6 + Math.random() * 9), skin = (y: number): number => 5.2 + y * 0.19 + 4 * smooth(TOP - 11, TOP, y);
      const at = (y: number, a: number, r: number): THREE.Vector3 => lip.clone().addScaledVector(m.up, y).addScaledVector(m.e1, Math.cos(a) * r).addScaledVector(z, Math.sin(a) * r);
      const arc = (ya: number, yb: number, aa: number, n: number): THREE.Vector3[] => { let a = aa; return Array.from({ length: n }, (_, i) => { a += rnd(0.17); const y = ya + ((yb - ya) * i) / (n - 1) + rnd(0.5); return at(y, a, skin(y) + rnd(0.5)); }); };
      m.arcs = [arc(y0, y1, face, 15), arc((y0 + y1) / 2, y1 - 3 + rnd(3), face + rnd(0.3) + 0.35, 9)];
      m.flashAt.set(Math.cos(face) * skin(y0) * 0.55, (y0 + y1) / 2, Math.sin(face) * skin(y0) * 0.55);
    }
    if (m.flash < 0.05 || m.erupt < 0) return;
    // (It beats twice before it is gone.)
    const k = Math.min(1, m.flash / this.n('strokeGlow')) * (0.55 + 0.45 * Math.sin(this.time * 90));
    m.arcs.forEach((a, i) => this.strokes.line(a, i ? 0.13 : 0.2, k * (i ? 1 : 1.6), this.cam));
    this.light(src, lip.clone().addScaledVector(m.up, m.flashAt.y * 0.5), m.flash * 5, 46, 0, 8450 + m.id, 0.88, 1.5);
  }

  /** Every slab where it is now: up on the rising flank, sliding down it, tipping outward, ground into the rock at last. */
  private lay(m: Mount): void {
    const P = m.plates;
    if (!P) return;
    const t = m.t, far = REACH * 0.35 * slide(t);
    let any = false;
    PIECES.forEach((c, i) => {
      const f = Math.min(1, Math.hypot(c.x, c.z)), free = loose(f, t), sunk = buried(f, t);
      if (free <= 0.001 || sunk >= 0.999) { P.at[i].set(0, -60, 0, 0); return; }
      any = true;
      const l = Math.max(0.05, f), ux = c.x / l, uz = c.z / l, r = f * REACH + far * (0.5 + 0.8 * ((i * 0.618) % 1)) * smooth(0, 0.25, f), a = ux * r, b = uz * r, s = 1.5;
      const hi = (x: number, z: number): number => this.high(this._p.copy(m.base).addScaledVector(m.e1, x).addScaledVector(m.e2, z)), h0 = hi(a, b), gx = (hi(a + s, b) - hi(a - s, b)) / (2 * s), gz = (hi(a, b + s) - hi(a, b - s)) / (2 * s);
      const lim = (v: number): number => Math.max(-1.1, Math.min(1.1, v)), shiver = (t < RISE_S ? 0.06 : 0) * (1 - hush(t)), own = Math.sin(i * 7.7 + m.id), own2 = Math.sin(i * 3.3 + 1.7 * m.id);
      const kick = 0.34 * free * (1 - 0.5 * smooth(3, 6, t));
      const nx = lim(gx) * 0.92 + kick * own - ux * 0.16 * free + shiver * Math.sin(t * 37 + i * 4.7), nz = lim(gz) * 0.92 + kick * own2 - uz * 0.16 * free + shiver * Math.sin(t * 41 + i * 1.3);
      const h = h0 + (0.12 + 0.45 * ((i * 0.37) % 1)) * free + shiver * Math.sin(t * 47 + i * 2.1) - sunk * 2.2;
      const w = this._p.copy(m.base).addScaledVector(m.e1, a).addScaledVector(m.e2, b).setLength(h).sub(m.base);
      P.at[i].set(w.dot(m.e1), w.dot(m.up), w.dot(m.e2), REACH * (1.01 - 0.21 * free - 0.2 * sunk));
      const n = Math.hypot(nx, nz);
      if (n > 1e-4) P.tip[i].set(-nz / n, 0, nx / n, Math.atan(n)); else P.tip[i].set(0, 1, 0, 0);
    });
    P.mesh.visible = any || this.warm;
    if (!any && t > RISE_S) m.plates = null;
  }
  private readonly _p = V();

  // ---- burning rocks

  private stones(bombs: MountainBomb[], dt: number, real: number, src: FireSource[]): void {
    for (const b of bombs) {
      let f = this.bombs.get(b.id);
      if (!f) {
        const m = [...this.mounts].sort((x, y) => x.base.distanceTo(b.from) - y.base.distanceTo(b.from))[0];
        f = { to: this.onGround(b.to, 0.1), from: this.onGround(b.from, 4), k: 0, size: this.n('bombSize') * (0.75 + Math.random() * 0.6), axis: V(rnd(1), rnd(1), rnd(1)).normalize(), seed: Math.random() * 9, owed: 0, mount: m?.id ?? b.id };
        this.bombs.set(b.id, f);
      }
      f.k = Math.max(f.k, b.k);
      const x = this.along(f, f.k, V());
      if (this.cam.distanceTo(x) > 240 || !spellSight.sees(x)) continue;
      const back = this.along(f, Math.max(0, f.k - 0.03), V()).sub(x);
      if (back.lengthSq() < 1e-6) back.copy(x).normalize().negate();
      back.normalize();
      this.coals.falling(x, f.size, this.q.setFromAxisAngle(f.axis, f.k * 14 + f.seed), back, this.n('bombFlag'), f.seed);
      this.light(src, x, 5, 9, 0.3, b.id * 0.7);
      f.owed += real * this.n('trailRate');
      for (; f.owed >= 1; f.owed--) this.debris.plume(x.clone().addScaledVector(back, 0.7 + Math.random() * 1.6), V(rnd(0.4), rnd(0.4), rnd(0.4)), 0.8, 1.3, 1.8 + Math.random(), 0.7, 1.2);
    }
    for (const [id, f] of this.bombs) if (!bombs.some((b) => b.id === id)) { this.bombs.delete(id); this.land(f); }
    for (const f of this.flashes) { f.t += dt; this.light(src, f.at, this.n('bombLight') * (1 - Math.min(1, f.t / 0.8)) ** 2, 14, 0.3, 8480); }
    this.flashes = this.flashes.filter((f) => f.t < 0.8);
  }
  private along(f: Bomb, k: number, out: THREE.Vector3): THREE.Vector3 {
    const span = f.from.distanceTo(f.to), a = f.from.length(), b = f.to.length();
    return out.copy(f.from).lerp(f.to, k).setLength(a + (b - a) * k + 4 * (this.n('bombArc') + span * 0.3) * k * (1 - k));
  }

  /** One lands: it breaks, digs a hole and sets the grass alight. */
  private land(f: Bomb): void {
    const at = f.to, up = at.clone().normalize(), on = at.clone().sub(f.from);
    on.addScaledVector(up, -on.dot(up)).normalize();
    // (The burnt grass is kept in four quarters round each mountain.)
    const m = this.mounts.find((x) => x.id === f.mount);
    if (m && this.ground(up.x, up.y, up.z) > 0.2) {
      const d = this.away(m, at), quarter = Math.floor(((Math.atan2(d.dot(m.e2), d.dot(m.e1)) + Math.PI) / 6.2832) * 4) % 4, a = -Math.PI + (quarter + 0.5) * (Math.PI / 2);
      this.scorch(7e5 + m.id * 4 + quarter, this.spot(m, Math.cos(a) * 30, Math.sin(a) * 30, 0), at, 1.3);
    }
    if (this.cam.distanceTo(at) > 230 || !spellSight.sees(at)) return;
    this.flashes.push({ at: at.clone().addScaledVector(up, 1), t: 0 });
    this.shake = Math.max(this.shake, this.n('bombShake') * Math.max(0, 1 - this.cam.distanceTo(at) / 60) * shakeGate.felt(at));
    const flame = lookColour(MOUNTAIN_LOOK.lavaColour);
    this.coals.burst(at, on, 7, 7, 13, this.n('bombBurn') * 1.6);
    this.debris.burst(at, 1, 14, 9, 7, 8, 6, 1.3);
    this.fire.licks(at.clone().addScaledVector(up, 0.3), 12, 0.8, 0.8);
    this.fire.blaze(at.clone(), this.n('bombBurn'), 0.9);
    for (let i = 0; i < 26; i++) this.spawn(at.clone().addScaledVector(up, 0.3), V(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 3 + Math.random() * 5), 0.5 + Math.random() * 0.8, 0.07, -0.04, flame.clone().multiplyScalar(2.6), 0.6, -9.8);
  }
}
