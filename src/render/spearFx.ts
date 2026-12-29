/**
 * Sky Spear's look (Elliott's new look): she thrusts her staff to the sky and lightning climbs it and leaps up; a
 * thunderhead boils open over the target, the land darkens and the grass is pressed flat; a giant arm of storm cloud
 * reaches out of it with a spear of white fire, draws back and hurls it. A blink of darkness, then the strike: a column
 * that flickers with new branches each time, hard shadows thrown over the land, the air bent by its front. The spear
 * stands quivering in the ground, then bursts. Lightning leaps from one to the next, their bones showing through them
 * (people.ts); a tree is split down its middle, a roof blown open; a branching figure is burnt into the earth, and a
 * short rain falls as the cloud thins.
 *
 * Timing: spearRun.ts; the storm and its arm: spearStorm.ts; the spear and the split tree: spearShape.ts; the ground and
 * the rain: spearGround.ts; every number and colour: SPEAR_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Blast } from './blast';
import { daylight } from './boltFx';
import { across } from './callGround';
import { Debris } from './debris';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { shakeGate } from './shakeGate';
import { SpearGround } from './spearGround';
import { CLOUD_GONE, DRAWN, SHOULDER, SPEAR_M, STANDS_S, ZAP_S, spearAt, stormAt, strokeAt } from './spearRun';
import { BrokenRoofs, SPEAR_DRAWN, Spears, SplitStumps } from './spearShape';
import { CLOUD, SpearStorm, STORMS } from './spearStorm';
import { SPEAR_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/** A Sky Spear being cast this frame: who (a key per cast), over where, seconds until it lands, her feet, her hand and her staff tip. */
export interface SpearCast { key: number; at: THREE.Vector3; left: number; feet: THREE.Vector3; palm: THREE.Vector3 | null; staff: THREE.Vector3 | null }
/** Someone the lightning went into: where they are now (they fall), or null once they are gone. */
export type Struck = () => THREE.Vector3 | null;
/** What it struck. */
export type SpearHit = 'person' | 'building' | 'tree' | 'ground';

interface Line { pts: THREE.Vector3[]; w: number[] }
interface Storm {
  key: number; at: THREE.Vector3; up: THREE.Vector3; side: THREE.Vector3; t: number; struck: boolean; seen: boolean; seed: number; turn: number;
  /** The strike: its shapes, the arcs, whom it went into, what it has done so far. */
  shapes: Line[][]; ground: Line[]; jumps: Line[]; arcT: number; chain: { at: THREE.Vector3; who: Struck }[]; main: Struck | null; burst: boolean;
  staff: THREE.Vector3 | null; flash: [THREE.Vector4, THREE.Vector4]; flashT: number; dust: number; leaders: Line[]; stones: boolean;
}

const MAX_SEG = 5200;
const DUST0 = new THREE.Color(0.22, 0.18, 0.14), DUST1 = new THREE.Color(0.36, 0.32, 0.27), SMOKE0 = new THREE.Color(0.05, 0.047, 0.045), SMOKE1 = new THREE.Color(0.2, 0.19, 0.19);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const rv = (s: number): THREE.Vector3 => new THREE.Vector3(rnd(s), rnd(s), rnd(s));
const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export class SpearFx {
  readonly group = new THREE.Group();
  /** The air and grass it pushes, for boltFx's list. */
  readonly blasts: Blast[] = [];
  /** Camera shake to apply (m), and the white (or, below 0, the dark) over the screen: read by main.ts each frame. */
  shake = 0;
  flash = 0;
  /** The strike's own light while it is there: main.ts gives it the shadows (or adds it to the rest). */
  sun: FireSource | null = null;
  private readonly ribbon: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly storms: Storm[] = [];
  private readonly storm = new SpearStorm();
  private readonly spears = new Spears(STORMS);
  private readonly soil: SpearGround;
  private readonly stumps: SplitStumps;
  private readonly roofs: BrokenRoofs;
  /** The top of the roof over a spot, while the building stands (main.ts gives it). */
  roofTop: (at: THREE.Vector3) => THREE.Vector3 | null = () => null;
  private readonly debris: Debris;
  private readonly splinters: Debris;
  private readonly smoking: { who: Struck; t: number; main: boolean; last: THREE.Vector3 }[] = [];
  private seg = 0;
  /** (By night its light would swallow everything near it.) */
  private lit = 1;
  /** Daylight, 0..1: by night the strike's light is a colder blue. */
  private day = 1;
  private t = 0;
  private readonly camPos = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'sky-spear';
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 18);
    this.col = new Float32Array(MAX_SEG * 18);
    const uvs = new Float32Array(MAX_SEG * 12);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // White-hot in the middle, its glow falling off softly to the sides.
    const x = tsl.abs(tsl.uv().y.mul(2).sub(1)), core = tsl.smoothstep(0.2, 0.06, x), halo = x.oneMinus().max(0).pow(2.6), tint = tsl.attribute('color', 'vec3');
    const c = lookColour(SPEAR_LOOK.coreColour);
    mat.colorNode = tint.mul(halo.mul(0.55)).add(tsl.vec3(c.r, c.g, c.b).mul(tint.b).mul(core.mul(2.6)));
    mat.name = 'spear-ribbon';
    this.ribbon = new THREE.Mesh(g, mat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 9; // (the cloud hides where it comes from)
    this.soil = new SpearGround(ground, STORMS);
    this.stumps = new SplitStumps(3, this.n('stumpTime'));
    this.roofs = new BrokenRoofs(3, this.n('roofTime'));
    const k = (n: string): THREE.Color => lookColour(SPEAR_LOOK[n]);
    this.debris = new Debris('spear', k('soilColour'), k('dustColour'), k('grassColour'), k('glowColour'), ground);
    this.splinters = new Debris('spear-wood', k('woodColour'), k('dustColour'), k('strawColour'), k('glowColour'), ground);
    this.group.add(this.ribbon, this.soil.group, this.stumps.group, this.roofs.group, this.storm.group, this.spears.group, this.debris.group, this.splinters.group);
  }

  private n(k: string): number { return lookNum(SPEAR_LOOK, k); }

  /** A point on the drawn ground under p, lifted by `lift` m. */
  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + Math.max(0, this.ground(out.x, out.y, out.z)) + lift);
  }

  /** A jagged line from a to b (each half bent again), widths w0 at a to w1 at b. */
  private jag(a: THREE.Vector3, b: THREE.Vector3, rough: number, depth: number, w0: number, w1: number): Line {
    let pts = [a.clone(), b.clone()], amp = a.distanceTo(b) * rough;
    const dir = b.clone().sub(a).normalize();
    for (let d = 0; d < depth; d++) {
      const next: THREE.Vector3[] = [pts[0]];
      for (let i = 0; i + 1 < pts.length; i++) {
        const m = pts[i].clone().add(pts[i + 1]).multiplyScalar(0.5), off = rv(1);
        off.addScaledVector(dir, -off.dot(dir));
        next.push(m.addScaledVector(off, amp), pts[i + 1]);
      }
      pts = next;
      // (A thick channel bends broadly; only thin ones have a fine jitter.)
      amp *= w0 > 0.5 ? 0.42 : 0.55;
    }
    return { pts, w: pts.map((_, i) => w0 + ((w1 - w0) * i) / (pts.length - 1)) };
  }

  /** Twigs off a line, and twigs off those: down and out, thinner each time. */
  private branch(l: Line, out: Line[], many: number, len: number, down: THREE.Vector3, deep = 0): void {
    for (let f = 0; f < many; f++) {
      const i = Math.floor(l.pts.length * (0.12 + 0.8 * ((f + Math.random()) / many))), from = l.pts[i], w = l.w[i] * (deep ? 0.5 : 0.4), reach = len * (0.45 + Math.random() * 0.85);
      const way = rv(1); way.addScaledVector(down, -way.dot(down)).normalize().addScaledVector(down, 0.35 + Math.random() * 0.9).normalize();
      const end = from.clone().addScaledVector(way, reach), h = end.length() - R - this.ground(end.x / end.length(), end.y / end.length(), end.z / end.length());
      if (h < 0.05) this.onGround(end, 0.05, end);
      const b = this.jag(from, end, 0.2, deep ? 3 : 4, w, w * 0.12);
      out.push(b);
      if (deep < 1) this.branch(b, out, 3, len * 0.42, down, deep + 1);
    }
  }

  /** One shape of the bolt: the great channel from the cloud to the ground, a thinner one wound about it, and their branches. */
  private boltShape(s: Storm): Line[] {
    const W = this.n('mainWidth'), top = this.place(s, CLOUD.off + 2 + rnd(1), CLOUD.high - 0.5), down = s.at.clone().sub(top).normalize();
    const main = this.jag(top, s.at, 0.075, 6, W, W * 0.6), out: Line[] = [main];
    out.push(this.jag(top.clone().add(rv(1.4)), s.at, 0.1, 6, W * 0.3, W * 0.2));
    this.branch(main, out, Math.round(this.n('forks')), this.n('forkLength'), down);
    return out;
  }

  /** A crackling arc from a to b that keeps above the ground, bowed up by `bow` m. */
  private arc(a: THREE.Vector3, b: THREE.Vector3, lift: number, w: number, bow = 0, rough = 0.16): Line {
    const l = this.jag(a, b, rough, 5, w, w * 0.6), up = a.clone().normalize();
    for (let i = 1; i + 1 < l.pts.length; i++) {
      const p = l.pts[i].addScaledVector(up, bow * Math.sin((i / (l.pts.length - 1)) * Math.PI)), d = p.length();
      if (d - R - this.ground(p.x / d, p.y / d, p.z / d) < lift) this.onGround(p, lift + Math.random() * 0.12, p);
    }
    return l;
  }

  private open(key: number, at: THREE.Vector3, t: number): Storm {
    const p = this.onGround(at, 0), up = p.clone().normalize();
    // Across the picture as the player sees it now, so that the throw is seen from its side.
    const side = this.right.clone(); side.addScaledVector(up, -side.dot(up));
    if (side.lengthSq() < 0.01) side.copy(across(up)[0]); else side.normalize();
    const zero = (): THREE.Vector4 => new THREE.Vector4();
    const s: Storm = { key, at: p, up, side, t, struck: false, seen: true, seed: Math.random(), turn: Math.random() * 6, shapes: [], ground: [], jumps: [], arcT: 0, chain: [], main: null, burst: false, staff: null, flash: [zero(), zero()], flashT: 0, dust: 0, leaders: [], stones: false };
    if (this.storms.length >= STORMS) this.storms.splice(this.storms.reduce((o, x, i, all) => (x.t > all[o].t ? i : o), 0), 1);
    this.storms.push(s);
    return s;
  }
  private readonly right = new THREE.Vector3(1, 0, 0);
  /** The place x along the picture and y above the spot, in the storm's own sizes. */
  private place(s: Storm, x: number, y: number): THREE.Vector3 { return s.at.clone().addScaledVector(s.side, x * DRAWN).addScaledVector(s.up, y * DRAWN); }

  /** Called when the rules' strike happens: at (what it struck), whom it went into, and whom it jumped to. */
  strike(at: THREE.Vector3, hit: SpearHit, main: Struck | null, chain: { at: THREE.Vector3; who: Struck }[]): void {
    const p = this.onGround(at, 0);
    let s: Storm | null = null, best = 14 * 14;
    for (const x of this.storms) { const d = x.at.distanceToSquared(p); if (!x.struck && d < best) { best = d; s = x; } }
    s ??= this.open(-1, p, 0);
    // (It lands on the one it struck, wherever they have moved to.)
    s.at.copy(p); s.up.copy(p).normalize();
    s.struck = true; s.t = 0;
    s.main = main;
    s.chain = chain.map((c) => ({ at: this.onGround(c.at, 0.9), who: c.who }));
    for (let i = 0; i < Math.round(this.n('flickers')); i++) s.shapes.push(this.boltShape(s));
    if (main) this.smoking.push({ who: main, t: 0, main: true, last: p.clone() });
    for (const c of s.chain) this.smoking.push({ who: c.who, t: 0, main: false, last: c.at.clone() });
    this.land(s, hit);
  }

  /** The moment it lands: earth, sparks, the front, the scar; splinters and burning straw from what it struck. */
  private land(s: Storm, hit: SpearHit): void {
    const core = lookColour(SPEAR_LOOK.coreColour), glow = lookColour(SPEAR_LOOK.glowColour), gold = lookColour(SPEAR_LOOK.sparkColour), { at, up } = s, lift = at.clone().addScaledVector(up, 0.4);
    this.spawn(lift, new THREE.Vector3(), 0.11, 1, 8, core.clone().multiplyScalar(this.n('ballGlow') * this.lit), 0);
    this.spawn(lift, new THREE.Vector3(), 0.26, 1.6, 6, glow.clone().multiplyScalar(this.n('ballGlow') * 0.25), 0);
    const sp = this.n('sparkSpeed');
    for (let i = 0; i < this.n('sparks'); i++) {
      const v = rv(1).normalize().multiplyScalar(sp * (0.25 + Math.random())).addScaledVector(up, sp * (0.25 + Math.random() * 0.8));
      this.spawn(lift, v, 0.5 + Math.random() * 1.1, 0.035 + Math.random() * 0.055, -0.03, (i % 3 ? core : i % 2 ? glow : gold).clone().multiplyScalar(3), 1.1, -10);
    }
    const wet = this.ground(up.x, up.y, up.z) < 0;
    if (!wet) {
      this.debris.burst(at, 1.8, Math.round(this.n('stones') * 1.6), 26, 8.5, 9, 18, 1.5);
      this.debris.skirt(at, 1.2, 26, 13, 1.5, 0.75);
      this.soil.scar(at);
    }
    if (hit === 'tree' || hit === 'building') {
      const roof = hit === 'building', top = roof ? this.roofTop(at) : null, from = top ?? at.clone().addScaledVector(up, roof ? 3.4 : 2.2);
      if (!roof) this.stumps.put(at);
      if (top) this.roofs.put(top, () => this.roofTop(at) !== null);
      this.splinters.burst(from, roof ? 3 : 0.9, roof ? 34 : 30, roof ? 70 : 60, roof ? 9 : 10, 12, roof ? 16 : 6, 1.5);
      for (let i = 0; i < 70; i++) this.spawn(from.clone().add(rv(roof ? 1.6 : 0.6)), rv(1).normalize().multiplyScalar(3 + Math.random() * 8).addScaledVector(up, 4 + Math.random() * 6), 0.9 + Math.random() * 1.3, 0.05 + Math.random() * 0.07, -0.03, gold.clone().multiplyScalar(2.2), 0.9, -8);
      this.fire.puffs(from, 12, roof ? 2 : 0.8, 1.2, 3.5, SMOKE0, SMOKE1, 1.6, 1.6);
      if (roof) { this.fire.blaze(from, 9, 1.5); this.fire.blaze(from.clone().add(rv(0.7)), 6, 1.1); }
    }
    this.fire.puffs(at, 8, 0.7, 1, 2.6, DUST0, DUST1, 0.8, 1.5);
    const d = this.camPos.distanceTo(at);
    this.shake = Math.max(this.shake, this.n('shake') * Math.max(0, Math.min(1, (90 - d) / 65)) * shakeGate.felt(at));
  }

  /** The standing spear flies apart into lightning. */
  private shatter(s: Storm): void {
    const core = lookColour(SPEAR_LOOK.coreColour), glow = lookColour(SPEAR_LOOK.glowColour), pose = spearAt(STANDS_S)!;
    const tip = this.place(s, pose.tip[0], pose.tip[1]), back = s.side.clone().multiplyScalar(-pose.dir[0]).addScaledVector(s.up, -pose.dir[1]);
    for (let i = 0; i < 150; i++) {
      const y = (1 + Math.random() * (SPEAR_M - 1)) * SPEAR_DRAWN, out = rv(1); out.addScaledVector(back, -out.dot(back)).normalize();
      this.spawn(tip.clone().addScaledVector(back, y), out.multiplyScalar(1.5 + Math.random() * 6).addScaledVector(s.up, 1 + Math.random() * 3), 0.6 + Math.random() * 1.2, 0.04 + Math.random() * 0.06, -0.025, (i % 2 ? core : glow).clone().multiplyScalar(2.4), 2.2, -5);
    }
    for (let i = 0; i < 9; i++) { const y = (1 + i) * SPEAR_DRAWN; this.spawn(tip.clone().addScaledVector(back, y), new THREE.Vector3(), 0.16, 0.8, 5, glow.clone().multiplyScalar(1.4), 0); }
    s.arcT = 0;
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: SpearCast[], fireSrc: FireSource[]): void {
    this.t += dt;
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    const day = daylight();
    this.seg = 0;
    this.lit = 0.45 + 0.55 * day;
    this.day = day;
    this.flash = 0;
    this.sun = null;
    this.blasts.length = 0;
    this.storm.begin(this.t); this.spears.begin(this.t); this.soil.begin(dt, this.t, day);
    this.debris.day = this.splinters.day = day;
    for (const s of this.storms) s.seen = false;
    for (const c of casts) {
      let s = this.storms.find((x) => x.key === c.key && !x.struck);
      if (!s) { if (this.storms.some((x) => x.key === c.key)) continue; s = this.open(c.key, c.at, -c.left); }
      s.seen = true;
      s.t = Math.max(s.t, -c.left);
      s.staff = c.staff?.clone() ?? null;
      this.castFx(s, c, dt, fireSrc);
    }
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const s = this.storms[i];
      if (s.struck) s.t += dt;
      // (Broken off: it thins away at once.)
      else if (!s.seen) { s.struck = true; s.burst = true; s.t = 3; s.shapes = []; }
      if (s.t > CLOUD_GONE) { this.storms.splice(i, 1); continue; }
      this.stormFx(s, i, dt, day, fireSrc);
      if (s.struck && s.shapes.length) this.strikeFx(s, i, dt, fireSrc);
    }
    this.smokeFx(dt);
    this.debris.update(dt, camera);
    this.splinters.update(dt, camera);
    this.stumps.update(dt);
    this.roofs.update(dt);
    const g = this.ribbon.geometry;
    g.setDrawRange(0, this.seg * 6);
    for (const a of ['position', 'color'] as const) { const b = g.attributes[a] as THREE.BufferAttribute; b.clearUpdateRanges(); if (this.seg) { b.addUpdateRange(0, this.seg * 18); b.needsUpdate = true; } }
    this.ribbon.visible = this.seg > 0;
  }

  /** Her part: lightning winds up the staff and leaps from its tip to the cloud; stones float up round her feet. */
  private castFx(s: Storm, c: SpearCast, dt: number, fireSrc: FireSource[]): void {
    const glow = lookColour(SPEAR_LOOK.glowColour), deep = lookColour(SPEAR_LOOK.deepColour), core = lookColour(SPEAR_LOOK.coreColour), k = smooth(-0.55, -0.25, s.t);
    if (!s.stones) { s.stones = true; if (this.ground(s.up.x, s.up.y, s.up.z) > 0) this.debris.hang(this.onGround(c.feet, 0), 2, Math.round(this.n('stones')), 1.1, 0.75, 5); }
    if (!c.staff) return;
    const foot = this.onGround(c.feet, 0.05), low = c.palm && c.palm.distanceTo(foot) < 3 ? c.palm : foot.clone().lerp(c.staff, 0.55);
    // Up the staff from the ground through her hand.
    for (let j = 0; j < 3; j++) { const a = this.jag(low.clone().add(rv(0.06)), c.staff, 0.07, 4, 0.05, 0.11); this.put(a, glow, deep, 1.5 * k * (0.5 + Math.random())); }
    for (let j = 0; j < 4; j++) { const a = Math.random() * 6.28, [e1, e2] = across(s.up), from = this.onGround(foot.clone().addScaledVector(e1, Math.cos(a) * 1.5).addScaledVector(e2, Math.sin(a) * 1.5), 0.05); this.put(this.arc(from, low, 0.04, 0.035, 0, 0.2), glow, deep, 1.1 * k * Math.random()); }
    // From its tip into the sky, once the staff is up.
    if (s.t > -0.36) {
      const top = this.place(s, CLOUD.off, CLOUD.high - 1.5), f = 0.6 + Math.random() * 0.7;
      const a = this.jag(c.staff, top, 0.06, 6, 0.06, 0.2), all: Line[] = [a];
      this.branch(a, all, 3, 2.6, c.staff.clone().sub(top).normalize(), 1);
      for (const l of all) this.put(l, glow, deep, 1.1 * f);
      for (let j = 0; j < dt * 160; j++) this.spawn(c.staff, rv(3).addScaledVector(s.up, 1.5), 0.25 + Math.random() * 0.3, 0.035, 0, core.clone().multiplyScalar(2.6), 2, -4);
    }
    const li = 26 * k * (0.7 + Math.random() * 0.5);
    fireSrc.push({ x: c.staff.x, y: c.staff.y, z: c.staff.z, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 13, flicker: 0, seed: 7000 });
  }

  /** The cloud, its arm, the spear, the shadow on the land, the threads reaching up, the rain. */
  private stormFx(s: Storm, i: number, dt: number, day: number, fireSrc: FireSource[]): void {
    const t = s.t, pose = stormAt(t), glow = lookColour(SPEAR_LOOK.glowColour), deep = lookColour(SPEAR_LOOK.deepColour), spear = s.struck && !s.shapes.length ? null : spearAt(t);
    s.turn += dt * (0.5 + 1.4 * Math.max(0, 1 - Math.max(0, t) / 2.5));
    // Flashes inside: often while it builds, then less and less.
    s.flashT -= dt;
    if (s.flashT <= 0) {
      const f = s.flash[Math.random() < 0.5 ? 0 : 1], p = this.place(s, CLOUD.off + rnd(6.5), CLOUD.high + rnd(1.6)).addScaledVector(new THREE.Vector3().crossVectors(s.side, s.up), rnd(5) * DRAWN);
      f.set(p.x, p.y, p.z, (0.8 + Math.random() * 1.5) * pose.thick);
      s.flashT = t < 0.2 ? 0.05 + Math.random() * 0.06 : 0.12 + Math.random() * (0.25 + t * 0.16);
    }
    for (const f of s.flash) f.w *= Math.exp(-dt * 9);
    const lit = s.flash[0].w + s.flash[1].w, aim = spear ? s.side.clone().multiplyScalar(spear.dir[0]).addScaledVector(s.up, spear.dir[1]) : s.up.clone().negate().addScaledVector(s.side, 0.1).normalize();
    this.storm.put(i, { at: s.at, up: s.up, side: s.side, cloud: pose.cloud, thick: pose.thick, arm: pose.arm, open: pose.open, shoulder: SHOULDER, elbow: pose.elbow, hand: pose.hand, aim: spear ? spear.dir : [0.1, -1], turn: s.turn, seed: s.seed, light: day, flash: s.flash, spear: spear ? spear.k * (t < -0.08 ? 1 : 0.35) : 0 });
    this.soil.shade(i, s.at, this.n('stormShade') * pose.cloud * pose.thick * (1 - 0.35 * Math.min(1, lit)), 0.35 + 0.65 * pose.cloud, this.t);
    // Its light on the land under it.
    if (lit > 0.08) { const p = this.place(s, CLOUD.off, 11), k = lit * this.n('cloudLight'); fireSrc.push({ x: p.x, y: p.y, z: p.z, r: glow.r * k, g: glow.g * k, b: glow.b * k, range: 30, flicker: 0, seed: 7300 + i }); }
    if (spear) {
      const tip = this.place(s, ...spear.tip), dir = aim.clone().addScaledVector(s.side, spear.quiver).normalize(), back = dir.clone().negate();
      this.spears.put(i, tip, dir, spear.k, this.camPos);
      // Lightning crawls over it, and streams from it as it flies.
      for (let j = 0; j < 3; j++) { const a = 0.4 + Math.random() * 3.4, b = a + 1 + Math.random() * 2; this.put(this.jag(tip.clone().addScaledVector(back, a).add(rv(0.2)), tip.clone().addScaledVector(back, Math.min(SPEAR_M * SPEAR_DRAWN, b)).add(rv(0.2)), 0.16, 4, 0.08, 0.03), glow, deep, 1.6 * spear.k * Math.random()); }
      const li = this.n('spearLight') * spear.k * (0.85 + Math.random() * 0.3), m = tip.clone().addScaledVector(back, 3);
      fireSrc.push({ x: m.x, y: m.y, z: m.z, r: glow.r * li, g: glow.g * li, b: glow.b * li * 1.1, range: 30, flicker: 0, seed: 7400 + i });
      if (t < 0 && t > -0.09) this.put({ pts: [tip.clone().addScaledVector(back, 11), tip], w: [0.04, 0.42] }, deep, glow, 1.4);
    }
    if (t < 0) {
      // The cold breath of the cloud presses the grass down; threads of light feel their way up from the ground.
      const wind = ((t + 0.6) % 0.3) / 0.3;
      this.blasts.push({ at: s.at, crater: 0, burn: 0, front: 1.5 + 9 * wind, push: 0.7 * pose.cloud * (1 - wind), bend: 0 });
      s.arcT -= dt;
      if (s.arcT <= 0) {
        s.arcT = 0.05;
        const [e1, e2] = across(s.up);
        s.leaders = Array.from({ length: 7 }, (_, j) => { const a = j * 0.9 + rnd(0.5), r = 0.4 + Math.random() * 3.2, p = this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), 0.02); return this.jag(p, p.clone().addScaledVector(s.up, (0.8 + Math.random() * 2.6) * smooth(-0.5, -0.05, t)).add(rv(0.4)), 0.13, 4, 0.07, 0.01); });
      }
      for (const l of s.leaders) this.put(l, glow, deep, 1.3 * smooth(-0.5, -0.2, t));
      s.dust += dt * 26;
      for (; s.dust >= 1; s.dust--) { const [e1, e2] = across(s.up), a = Math.random() * 6.28, w = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)); this.fire.cloud(this.onGround(s.at.clone().addScaledVector(w, 2 + Math.random() * 2), 0.3), w.multiplyScalar(5), 0.4, 1.1, 1.1, DUST0, DUST1, 0.1, 1.8); }
      // One blink of darkness before the light.
      const near = Math.max(0, Math.min(1, (150 - this.camPos.distanceTo(s.at)) / 100));
      if (t > -0.09) this.flash = Math.min(this.flash, -this.n('blink') * near);
    }
    this.soil.pour(i, s.at, s.side, smooth(0.5, 1.3, t) * (1 - smooth(3.6, 5.6, t)), lit * 0.35, day);
  }

  /** The strokes, the light with its shadows, the front, the arcs over the ground and from one to the next. */
  private strikeFx(s: Storm, i: number, dt: number, fireSrc: FireSource[]): void {
    const glow = lookColour(SPEAR_LOOK.glowColour), deep = lookColour(SPEAR_LOOK.deepColour), t = s.t, { i: si, b } = strokeAt(t, s.shapes.length);
    if (b > 0) {
      for (const l of s.shapes[si]) this.put(l, glow, deep, b * this.n('boltGlow'));
      const li = this.n('light') * b * this.lit, p = this.place(s, -0.8, 6.5), sun: FireSource = { x: p.x, y: p.y, z: p.z, r: (0.4 + 0.46 * this.day) * li, g: (0.5 + 0.32 * this.day) * li, b: li, range: this.n('lightRange'), flicker: 0, seed: 7100 + i };
      if (this.sun) fireSrc.push(sun); else this.sun = sun;
      const far = this.camPos.distanceTo(s.at);
      if (t > 0) this.flash = Math.max(this.flash, this.n('screenFlash') * b * (t < 0.12 ? 1 : 0.3) * Math.max(0, Math.min(1, (170 - far) / 120)));
    }
    if (t < 1.1) this.blasts.push({ at: s.at, crater: 2.1, burn: 1, front: 26 * (1 - Math.exp(-t * 2.6)), push: Math.max(0, 1 - t / 0.9), bend: this.n('bend') * Math.max(0, 1 - t / 0.55) });
    else this.blasts.push({ at: s.at, crater: 2.1, burn: 1 - smooth(4, 6, t), front: 0, push: 0, bend: 0 });
    if (!s.burst && t >= STANDS_S) { s.burst = true; this.shatter(s); }
    const AT = this.n('arcTime');
    if (t >= AT) return;
    s.arcT -= dt;
    if (s.arcT <= 0) {
      s.arcT = 0.045;
      const [e1, e2] = across(s.up), body = (w: Struck, o: THREE.Vector3): THREE.Vector3 => { const p = w(); return p ? p.addScaledVector(s.up, 0.35 + Math.random() * 0.4).add(rv(0.2)) : o.clone(); };
      s.ground = [];
      for (let g = 0; g < this.n('groundArcs'); g++) {
        const a = Math.random() * 6.28, len = this.n('groundArcLength') * (0.4 + Math.random() * 0.8);
        const near = 0.5 + Math.random() * 0.6, l = this.arc(this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * near).addScaledVector(e2, Math.sin(a) * near), 0.08), this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * len).addScaledVector(e2, Math.sin(a) * len), 0.06), 0.06, 0.14);
        s.ground.push(l);
        this.branch(l, s.ground, 2, 1.1, s.up.clone().negate(), 1);
      }
      s.jumps = [];
      let from = s.main ? body(s.main, this.onGround(s.at, 0.9)) : this.onGround(s.at, 1);
      s.chain.forEach((c, k) => {
        // Each jump starts a little after the one before, and is a rope of three arcs, one of them thick.
        if (t < k * 0.05) return;
        const to = body(c.who, c.at), l = from.distanceTo(to), first = s.jumps.length;
        const w = Math.min(0.36, 0.09 * l);
        for (let j = 0; j < 3; j++) s.jumps.push(this.arc(from, to, 0.15, j ? w * 0.3 : w, l * (0.1 + 0.1 * j) * (0.6 + Math.random() * 0.7), 0.1 + 0.05 * j));
        this.branch(s.jumps[first], s.jumps, 5, 1.3, s.up.clone().negate(), 1);
        from = to;
      });
      if (s.burst && t < STANDS_S + 0.25) { const top = this.place(s, 0, 1), k = s.ground; for (let j = 0; j < 7; j++) { const p = top.clone().addScaledVector(s.up, Math.random() * 7); const w = rv(2.6), l = this.jag(p.clone().sub(w), p.clone().add(w), 0.16, 4, 0.1, 0.1); l.w = l.w.map((x, q) => x * Math.sin((q / (l.w.length - 1)) * Math.PI)); k.push(l); } }
    }
    const fade = 1 - smooth(AT * 0.55, AT, t), f = fade * (0.55 + 0.6 * Math.random());
    for (const l of s.ground) this.put(l, glow, deep, 1.1 * f);
    for (const l of s.jumps) this.put(l, glow, deep, this.n('jumpGlow') * f);
    s.chain.forEach((c, k) => {
      if (t < k * 0.05) return;
      const p = c.who() ?? c.at, li = 26 * f;
      fireSrc.push({ x: p.x + s.up.x, y: p.y + s.up.y, z: p.z + s.up.z, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 11, flicker: 0, seed: 7200 + k });
    });
  }

  /** Those it went into: small arcs run over them while it sits in them, then they smoke and now and then spark. */
  private smokeFx(dt: number): void {
    const glow = lookColour(SPEAR_LOOK.glowColour), deep = lookColour(SPEAR_LOOK.deepColour), core = lookColour(SPEAR_LOOK.coreColour), T = this.n('smokeTime');
    for (let i = this.smoking.length - 1; i >= 0; i--) {
      const w = this.smoking[i], end = w.main ? T : T * 0.6;
      w.t += dt;
      if (w.t > end) { this.smoking.splice(i, 1); continue; }
      const p = w.who(); if (p) w.last.copy(p);
      const up = w.last.clone().normalize(), left = 1 - w.t / end;
      if (Math.random() < dt * (w.t < ZAP_S ? 45 : 7 * left)) {
        const a = w.last.clone().addScaledVector(up, 0.2 + Math.random() * 0.7).add(rv(0.3));
        this.put(this.jag(a, a.clone().add(rv(0.55)), 0.28, 3, 0.09, 0.03), glow, deep, 1.6);
        this.spawn(a, rv(2).addScaledVector(up, 1.8), 0.3 + Math.random() * 0.3, 0.03, 0, core.clone().multiplyScalar(2.4), 1.5, -7);
      }
      if (w.t > 0.2 && Math.random() < dt * (w.main ? 13 : 6) * left) this.fire.puffs(w.last.clone().addScaledVector(up, 0.4), 1, 0.25, 0.3, 2.2, SMOKE0, SMOKE1, 0.5, 0.7);
    }
  }

  /** A ribbon along a line, facing the camera: colour c0 at its start to c1 at its end, brightness gain. */
  private put(l: Line, c0: THREE.Color, c1: THREE.Color, gain: number): void {
    gain *= this.lit;
    if (gain <= 0.01) return;
    const P = this.pos, C = this.col, t = this._t, view = this._v, s0 = this._s0, s1 = this._s1, { pts, w } = l, n = pts.length;
    const side = (i: number, out: THREE.Vector3): void => {
      t.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]);
      view.copy(this.camPos).sub(pts[i]);
      // (Never thinner than a hair on the screen, so far away it does not break into dots.)
      out.crossVectors(t, view).normalize().multiplyScalar(Math.max(w[i], view.length() * 0.0016) * 1.6);
    };
    side(0, s0);
    for (let j = 0; j + 1 < n && this.seg < MAX_SEG; j++) {
      side(j + 1, s1);
      const a = pts[j], b = pts[j + 1], o = this.seg * 18;
      P.set([a.x - s0.x, a.y - s0.y, a.z - s0.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x - s1.x, b.y - s1.y, b.z - s1.z, b.x - s1.x, b.y - s1.y, b.z - s1.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x + s1.x, b.y + s1.y, b.z + s1.z], o);
      const at = (f: number): [number, number, number] => [(c0.r + (c1.r - c0.r) * f) * gain, (c0.g + (c1.g - c0.g) * f) * gain, (c0.b + (c1.b - c0.b) * f) * gain], A = at(j / (n - 1)), B = at((j + 1) / (n - 1));
      C.set([...A, ...A, ...B, ...B, ...A, ...B], o);
      this.seg++;
      s0.copy(s1);
    }
  }
  private readonly _t = new THREE.Vector3();
  private readonly _v = new THREE.Vector3();
  private readonly _s0 = new THREE.Vector3();
  private readonly _s1 = new THREE.Vector3();

  /** For tools: storms and scars alive. */
  get counts(): { knots: number; strikes: number; scars: number } {
    return { knots: this.storms.filter((s) => !s.struck).length, strikes: this.storms.filter((s) => s.struck).length, scars: this.soil.burning };
  }
}
