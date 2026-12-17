/**
 * Step 12a: how the land spells look. Reads the rules (World.units.spells) each frame and:
 *  - redraws the ground where it is moving, at most every REDO_MS (step 9b's incremental region redo), and stands
 *    trees and boulders on it again; grass, plants and small stones are placed again every GRASS_MS and at the end;
 *  - re-bakes the sea's height cube round a finished spell (and every SEA_MS while Sea's Hunger or a bridge out of
 *    the sea is moving), so depth, surf and foam follow the new coast;
 *  - plays the Spiritcaller's cast clips, rings the target with turquoise motes while the cast builds and sends a
 *    soft pulse into the ground when it lands; faint motes rise from praying Kin to their totem;
 *  - dust and soil puffs where ground rises, spray where it leaves the sea, dark grit where it sinks;
 *  - lava: the volcanic ground map (volcanic.ts), lava light in the shared fire light list, flames licking over hot
 *    lava, smoke, ash and sparks from the crater, burning trees.
 * All effects are CPU particles in the existing fire and spirit systems (no new draw calls but the ground map).
 */
import { BOLT_LOOK, lookColour, lookNum } from './spellLooks';
import * as THREE from 'three/webgpu';
import type { World } from '../sim/world';
import { SPHERE_UNITS } from '../sim/cube';
import { CALLER, DO_PRAY, KIN, ORDER_ACT, ORDER_CAST, type Unit } from '../sim/units';
import { LAND, SPELLS, SPELL_BRIDGE, SPELL_COUNT, SPELL_HUNGER, SPELL_LEVEL, SPELL_MIRE, SPELL_MOUNTAIN, SPELL_QUAKE, MAGIC, type Morph } from '../sim/spells';
import { T_FALLEN } from '../sim/wood';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import type { CallerView } from './caller';
import { volcanic } from './volcanic';

const REDO_MS = 130;
const GRASS_MS = 1000;
const REGROUND_MS = 500;
const SEA_MS = 1000;
/**
 * Whether the sea is also re-baked while a bite or a bridge is still moving (a 3-8 ms frame each second at closest
 * zoom, which missed frames there): off; the sea follows the new coast once, when the spell has finished.
 */
const SEA_DURING = false;
const SPIRIT = new THREE.Color(0.2, 1.0, 0.86);
const DUST0 = new THREE.Color(0.2, 0.15, 0.1);
const DUST1 = new THREE.Color(0.34, 0.29, 0.23);
const GRIT0 = new THREE.Color(0.08, 0.065, 0.05);
const GRIT1 = new THREE.Color(0.18, 0.16, 0.14);
const SPRAY0 = new THREE.Color(0.75, 0.8, 0.82);
const SPRAY1 = new THREE.Color(0.55, 0.6, 0.62);
const SMOKE0 = new THREE.Color(0.1, 0.09, 0.085);
const SMOKE1 = new THREE.Color(0.3, 0.29, 0.28);
const ASH0 = new THREE.Color(0.2, 0.19, 0.18);
/** Spell target ring radius (m) while the cast builds. */
const RING_M = [3, LAND.level.radiusCm / 100, LAND.hunger.radiusCm / 100, 8, LAND.quake.radiusCm / 100, LAND.mire.radiusCm / 100,
  3, 6.5, 4, LAND.wall.lengthCm / 200, LAND.tide.waveCm / 100, 7, LAND.star.radiusCm / 100,
  LAND.fever.radiusCm / 100, LAND.ward.radiusCm / 100, LAND.veil.radiusCm / 100, LAND.swift.radiusCm / 100, LAND.mend.radiusCm / 100, LAND.haven.radiusCm / 100, LAND.hush.radiusCm / 100,
  LAND.spear.pickCm / 100, LAND.embers.radiusCm / 100, LAND.sick.radiusCm / 100, LAND.howl.radiusCm / 100,
  LAND.call.radiusCm / 100, LAND.trance.radiusCm / 100, 1.5, LAND.bind.pickCm / 100, 4,
  LAND.step.takeCm / 100, LAND.gate.ringCm / 100, LAND.feather.radiusCm / 100, 3, 3, 3];
/** Sea re-bake radius (m) per spell. */
const SEA_R = [22, 18, 16, 24, 20, 10, 0, 0, 0, 14, 10, 10, 14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
/** Spell book: the Falling Star's fall (from how high and how far to the side, m) and its colours. */
const STAR_FROM_UP = 70;
const STAR_FROM_SIDE = 35;
const STAR_HOT = new THREE.Color(1.0, 0.55, 0.18);
const LEAF0 = new THREE.Color(0.12, 0.2, 0.06);
const LEAF1 = new THREE.Color(0.25, 0.34, 0.1);
/** Step 14e: mud bubbling on the Sinking Mire. */
const MUD0 = new THREE.Color(0.06, 0.055, 0.035);
const MUD1 = new THREE.Color(0.13, 0.12, 0.08);
/** Step 15c: the swarm's specks. */
const SWARM0 = new THREE.Color(0.03, 0.03, 0.025);
const SWARM1 = new THREE.Color(0.09, 0.08, 0.05);

export interface SpellViewDeps {
  world: World;
  ground: (x: number, y: number, z: number) => number;
  /** Redraw one face's region (grid box) of the ground; returns the spot it covers (world, m). */
  redoRegion: (face: number, i0: number, j0: number, i1: number, j1: number) => { x: number; y: number; z: number; r: number };
  /** Stand trees and boulders on the ground again near a spot; place grass, plants and stones again. */
  reground: (x: number, y: number, z: number, r: number) => void;
  replant: (x: number, y: number, z: number, r: number) => void;
  /** Re-bake the sea's height cube round a direction (radius m); whole: also work out lakes again first. */
  /** lakes: only work out the lakes again (the whole planet); else re-bake the sea's height cube round dir. */
  rebakeSea: (dir: readonly number[], radiusM: number, lakes: boolean) => void;
  fire: FireFx;
  callers: CallerView;
}

export class SpellView {
  private redoAt = -1e9;
  private grassAt = -1e9;
  private seaAt = -1e9;
  private readonly grassSpots: { x: number; y: number; z: number; r: number }[] = [];
  private finishedSeen = 0;
  private lastFinishedId = 0;
  private readonly castSeen = new Map<number, number>();
  private readonly morphSeen = new Set<number>();
  private readonly pulses: { at: THREE.Vector3; t: number; r: number }[] = [];
  private readonly craters: { at: THREE.Vector3; t: number }[] = [];
  private readonly burning = new Set<number>();
  /** Spell book: stars falling (id: where it lands), impacts glowing (where, age s), tides whose wave was drawn. */
  private readonly starsSeen = new Map<number, THREE.Vector3>();
  private readonly impacts: { at: THREE.Vector3; t: number }[] = [];
  private readonly waves: { at: THREE.Vector3; t: number }[] = [];
  private readonly tidesSeen = new Set<number>();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  /** Ground redo cost per spell (ms per redo, worst and count), for the build log. */
  readonly redoCost: { ms: number; worst: number; n: number }[] = Array.from({ length: SPELL_COUNT }, () => ({ ms: 0, worst: 0, n: 0 }));
  /** Sea re-bake and ground map paint costs (ms, worst). */
  seaWorst = 0;
  private readonly regroundSpots: { x: number; y: number; z: number; r: number }[] = [];
  private regroundAt = 0;
  private readonly seaQueue: { dir: number[]; r: number; lakes: boolean }[] = [];
  lavaWorst = 0;
  private time = 0;

  constructor(private readonly d: SpellViewDeps) {}

  /** A grid point's world position on the drawn ground (m). */
  private pointAt(p: number, out: THREE.Vector3, lift = 0): THREE.Vector3 {
    const g = this.d.world.units.graph;
    out.set(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).divideScalar(SPHERE_UNITS);
    const h = this.d.ground(out.x, out.y, out.z);
    return out.multiplyScalar(R + h + lift);
  }

  private dirAt(s: readonly number[], out: THREE.Vector3): THREE.Vector3 {
    out.set(s[0], s[1], s[2]).normalize();
    return out.multiplyScalar(R + this.d.ground(out.x, out.y, out.z));
  }

  update(now: number, dt: number, tick: number, fireSrc: FireSource[]): void {
    this.time += dt;
    const W = this.d.world;
    const S = W.units.spells;
    // ---- ground redo
    if (S.edits.length && now - this.redoAt > REDO_MS) {
      const t0 = performance.now();
      const box = new Map<number, number[]>();
      for (const e of S.edits) {
        const b = box.get(e.face);
        if (!b) box.set(e.face, [e.i0, e.j0, e.i1, e.j1]);
        else b.splice(0, 4, Math.min(b[0], e.i0), Math.min(b[1], e.j0), Math.max(b[2], e.i1), Math.max(b[3], e.j1));
      }
      S.edits.length = 0;
      for (const [face, [i0, j0, i1, j1]] of box) {
        const spot = this.d.redoRegion(face, i0, j0, i1, j1);
        this.regroundSpots.push(spot);
        this.grassSpots.push(spot);
      }
      const ms = performance.now() - t0;
      const spells = new Set(S.morphs.map((m) => m.spell));
      for (const s of spells) {
        const c = this.redoCost[s];
        c.ms += ms;
        c.n++;
        c.worst = Math.max(c.worst, ms);
      }
      this.redoAt = now;
    }
    const ending = S.finished.length && S.finished[S.finished.length - 1].id !== this.lastFinishedId;
    // Trees and boulders follow the ground every REGROUND_MS and at the end (each time re-sends every tree's place).
    if (this.regroundSpots.length && (now - this.regroundAt > REGROUND_MS || (ending && !S.edits.length))) {
      let sx = 0, sy = 0, sz = 0;
      for (const p of this.regroundSpots) {
        sx += p.x; sy += p.y; sz += p.z;
      }
      const n = this.regroundSpots.length;
      const c = { x: sx / n, y: sy / n, z: sz / n };
      let r = 0;
      for (const p of this.regroundSpots) r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) + p.r);
      this.d.reground(c.x, c.y, c.z, r);
      this.regroundSpots.length = 0;
      this.regroundAt = now;
    }
    if (this.grassSpots.length && (now - this.grassAt > GRASS_MS || (ending && !S.edits.length))) {
      for (const p of this.grassSpots) this.d.replant(p.x, p.y, p.z, p.r + 6);
      this.grassSpots.length = 0;
      this.grassAt = now;
    }
    // ---- the sea follows the coast
    if (ending && !S.edits.length) {
      for (const f of S.finished) {
        if (f.id <= this.lastFinishedId) continue;
        // The lakes (not after a mountain: it makes no water), then the re-bake: one a frame.
        const dir = f.at.map((x) => x / SPHERE_UNITS);
        if (f.spell !== SPELL_MOUNTAIN) this.seaQueue.push({ dir, r: SEA_R[f.spell], lakes: true });
        this.seaQueue.push({ dir, r: SEA_R[f.spell], lakes: false });
        if (f.spell === SPELL_MOUNTAIN) this.craters.push({ at: this.dirAt(f.at, new THREE.Vector3()).clone(), t: 0 });
      }
      this.lastFinishedId = S.finished[S.finished.length - 1].id;
    }
    void this.finishedSeen;
    const q = this.seaQueue.shift();
    if (q) {
      const t0 = performance.now();
      this.d.rebakeSea(q.dir, q.r, q.lakes);
      this.seaWorst = Math.max(this.seaWorst, performance.now() - t0);
    } else if (SEA_DURING && now - this.seaAt > SEA_MS) {
      for (const m of S.morphs) {
        if (m.spell !== SPELL_HUNGER && m.spell !== SPELL_BRIDGE) continue;
        const t0 = performance.now();
        this.d.rebakeSea(m.at.map((x) => x / SPHERE_UNITS), SEA_R[m.spell], false);
        this.seaWorst = Math.max(this.seaWorst, performance.now() - t0);
        this.seaAt = now;
      }
    }
    // ---- casting
    for (const u of W.units.list) if (u.type === CALLER) this.caster(u, now, dt);
    // ---- a spell lands: a pulse into the ground
    for (const m of S.morphs) {
      if (this.morphSeen.has(m.id)) continue;
      this.morphSeen.add(m.id);
      this.pulses.push({ at: this.dirAt(m.at, new THREE.Vector3()).clone(), t: 0, r: RING_M[m.spell] });
    }
    this.pulseFx(dt, fireSrc);
    // ---- the ground moving
    for (const m of S.morphs) this.morphFx(m, tick, dt);
    // ---- prayer motes
    this.prayers(dt);
    // ---- lava
    const t0 = performance.now();
    volcanic.update(now, S.lavaVersion, W.units.graph.pos, S.rock, S.lava.heat, LAND.lava.heat, S.rockPts, S.mire, S.mirePts);
    this.lavaWorst = Math.max(this.lavaWorst, performance.now() - t0);
    this.lavaFx(dt, fireSrc);
    this.mireFx(dt);
    this.starFx(tick, dt, fireSrc);
    this.waveFx(dt);
    this.wildFx();
    this.magicFx(dt, tick, fireSrc);
  }

  /** Spell book, Wildwood: a burst of leaves and soil where the young forest springs up. */
  private wildSeen = 0;
  private wildFx(): void {
    const S = this.d.world.units.spells;
    for (const w of S.wilds) {
      if (w.id <= this.wildSeen) continue;
      this.wildSeen = w.id;
      const at = this.dirAt(w.at, new THREE.Vector3()).clone();
      const r = LAND.wild.radiusCm / 100;
      const up = at.clone().normalize();
      const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      const e2 = up.clone().cross(e1);
      for (let k = 0; k < 70; k++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
        const q = at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d);
        const n = q.clone().normalize();
        q.copy(n.multiplyScalar(R + this.d.ground(n.x, n.y, n.z) + 0.2));
        if (k % 2) this.d.fire.puffs(q, 1, 0.5, 0.5, 1.6, LEAF0, LEAF1, 1.6, 2.2);
        else this.d.fire.puffs(q, 1, 0.4, 0.4, 1.2, DUST0, DUST1, 0.5, 0.6);
      }
    }
  }

  /** Spell book: the Falling Star: a burning rock and its trail coming down, then the blast where it lands. */
  private starFx(tick: number, dt: number, fireSrc: FireSource[]): void {
    const S = this.d.world.units.spells;
    const fire = this.d.fire;
    const now = new Set<number>();
    for (const st of S.stars) {
      now.add(st.id);
      const at = this.dirAt(st.at, new THREE.Vector3());
      this.starsSeen.set(st.id, at.clone());
      const up = at.clone().normalize();
      const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      const k = Math.min(1, Math.max(0, (tick - st.t0) / (st.lands - st.t0)));
      // Faster as it comes (k squared), from high up and to one side.
      const f = k * k;
      const p = at.clone().addScaledVector(up, STAR_FROM_UP * (1 - f)).addScaledVector(e1, STAR_FROM_SIDE * (1 - f));
      fire.licks(p, 3, 0.6, 0.9);
      fire.puffs(p, 1, 0.5, 0.9, 2.2, SMOKE0, SMOKE1, 0.2, 0.3);
      if (Math.random() < dt * 20) fire.sparks(p, 3, 3, 0.8);
      const s = 10 + 40 * f;
      fireSrc.push({ x: p.x, y: p.y, z: p.z, r: STAR_HOT.r * s, g: STAR_HOT.g * s, b: STAR_HOT.b * s, range: 30, flicker: 0.1, seed: st.id });
    }
    for (const [id, at] of this.starsSeen)
      if (!now.has(id)) {
        this.starsSeen.delete(id);
        this.impacts.push({ at, t: 0 });
        const up = at.clone().normalize();
        fire.blaze(at.clone().addScaledVector(up, 0.3), 10, 2.2);
        fire.sparks(at.clone().addScaledVector(up, 0.6), 60, 12, 2.2);
        for (let k = 0; k < 28; k++) {
          const a = (k / 28) * Math.PI * 2;
          const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
          const e2 = up.clone().cross(e1);
          const q = at.clone().addScaledVector(e1, Math.cos(a) * 5).addScaledVector(e2, Math.sin(a) * 5);
          fire.puffs(q, 2, 1.5, 1.4, 4, DUST0, DUST1, 1.2, 1.6);
        }
      }
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const m = this.impacts[i];
      m.t += dt;
      if (m.t > 6) {
        this.impacts.splice(i, 1);
        continue;
      }
      const up = m.at.clone().normalize();
      const k = Math.max(0, 1 - m.t / 6);
      if (Math.random() < dt * 6 * k) fire.puffs(m.at.clone().addScaledVector(up, 1), 1, 1.5, 1.2, 6, SMOKE0, SMOKE1, 1.6, 2.4);
      const s = m.t < 0.4 ? 120 * (1 - m.t / 0.4) + 20 : 20 * k;
      fireSrc.push({ x: m.at.x + up.x * 2, y: m.at.y + up.y * 2, z: m.at.z + up.z * 2, r: STAR_HOT.r * s, g: STAR_HOT.g * s, b: STAR_HOT.b * s, range: 26, flicker: 0.2, seed: i + 7 });
    }
  }

  /** Spell book: the Rushing Tide's wave: spray thrown out in a ring from the middle over half a second. */
  private waveFx(dt: number): void {
    const S = this.d.world.units.spells;
    const fire = this.d.fire;
    for (const t of S.tides) {
      if (this.tidesSeen.has(t.id)) continue;
      this.tidesSeen.add(t.id);
      this.waves.push({ at: this.dirAt(t.at, new THREE.Vector3()).clone(), t: 0 });
    }
    if (this.tidesSeen.size > 64) this.tidesSeen.clear();
    const rMax = LAND.tide.waveCm / 100;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      const t0 = w.t;
      w.t += dt;
      if (t0 > 0.8) {
        this.waves.splice(i, 1);
        continue;
      }
      const up = w.at.clone().normalize();
      const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      const e2 = up.clone().cross(e1);
      const r = rMax * Math.min(1, w.t / 0.6);
      const n = Math.ceil(dt * 160);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const q = w.at.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
        const d = q.clone().normalize();
        q.copy(d.multiplyScalar(R + this.d.ground(d.x, d.y, d.z) + 0.3));
        fire.puffs(q, 1, 0.6, 0.6, 1.4, SPRAY0, SPRAY1, 1.2, 1.8);
      }
    }
  }


  // ---------------------------------------------------------------- step 15c: Spirit Bolt, Stinging Swarm, Whirlwind
  /** Bolts seen in flight (id -> where they land), to burst where one has landed. */
  private readonly boltsSeen = new Map<number, THREE.Vector3>();
  /** Spirit Bolt landings still lighting the ground, and the trail's and sparks' leftover fractions of a mote. */
  private readonly boltHits: { at: THREE.Vector3; t: number; r: number }[] = [];
  private boltCarry = 0;
  private sparkCarry = 0;
  private readonly _m = new THREE.Vector3();
  private readonly _n = new THREE.Vector3();

  private magicFx(dt: number, tick: number, fireSrc: FireSource[]): void {
    const U = this.d.world.units;
    const fx = this.d.callers.fx;
    const fire = this.d.fire;
    // Bolts (their look is the BOLT_LOOK table): a bright core in a soft halo on a low
    // arc, a trail of spirit motes and falling sparks, its own light; where it lands a flash, a burst, a ring
    // racing out along the ground, dust and a fading light.
    const L = BOLT_LOOK, n = (k: string): number => lookNum(L, k);
    const core = lookColour(L.coreColour), halo = lookColour(L.haloColour), trail = lookColour(L.trailColour);
    const live = new Set<number>();
    for (const b of U.bolts) {
      live.add(b.id);
      const a = this.dirAt(b.from, this._m).clone().addScaledVector(this._m.clone().normalize(), 1.6);
      const z = this.dirAt(b.to, this._n).clone().addScaledVector(this._n.clone().normalize(), 0.4);
      if (!this.boltsSeen.has(b.id)) this.boltsSeen.set(b.id, z.clone());
      const k = Math.min(1, Math.max(0, (tick - b.t0 + 0.5) / Math.max(1, b.arrive - b.t0)));
      const head = a.clone().lerp(z, k).addScaledVector(z.clone().normalize(), Math.sin(k * Math.PI) * Math.min(n('arcMax'), a.distanceTo(z) * n('arc')));
      // Core and halo: one short-lived mote each a frame, so the head reads as a solid ball.
      if (n('coreSize') > 0) fx.spawn(head, new THREE.Vector3(), Math.max(0.03, dt * 1.5), n('coreSize'), 0, core.clone().multiplyScalar(n('coreGlow')), 0);
      if (n('haloSize') > 0) fx.spawn(head, new THREE.Vector3(), Math.max(0.03, dt * 1.5), n('haloSize'), 0, halo.clone().multiplyScalar(n('haloGlow')), 0);
      this.boltCarry += dt * n('trailRate');
      const sp = n('trailSpread');
      for (; this.boltCarry >= 1; this.boltCarry--) {
        const v = new THREE.Vector3((Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp);
        fx.spawn(head, v, n('trailLife') * (0.7 + Math.random() * 0.5), n('trailSize'), -n('trailSize'), trail.clone().multiplyScalar(n('trailGlow')), 1.5, 0);
      }
      this.sparkCarry += dt * n('sparkRate');
      for (; this.sparkCarry >= 1; this.sparkCarry--) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2);
        fx.spawn(head, v, 0.6 + Math.random() * 0.5, 0.035, 0, core.clone().multiplyScalar(2.5), 0.6, -6);
      }
      const li = n('light');
      fireSrc.push({ x: head.x, y: head.y, z: head.z, r: trail.r * li, g: trail.g * li, b: trail.b * li, range: n('lightRange'), flicker: 0.1, seed: b.id });
    }
    for (const [id, at] of this.boltsSeen) {
      if (live.has(id)) continue;
      this.boltsSeen.delete(id);
      const up = at.clone().normalize();
      if (n('flashSize') > 0) fx.spawn(at.clone().addScaledVector(up, 0.5), new THREE.Vector3(), 0.25, n('flashSize'), n('flashSize') * 2, core.clone().multiplyScalar(n('flashGlow')), 0);
      for (let i = 0; i < n('burst'); i++) {
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(n('burstSpeed') * (0.6 + Math.random() * 0.8)).addScaledVector(up, 2);
        fx.spawn(at, v, 0.5 + Math.random() * 0.5, 0.16, -0.2, trail.clone().multiplyScalar(2.2), 2.2, -2);
      }
      if (n('dust') > 0) fire.puffs(at, n('dust'), 1.6, n('dustSize'), 2.2, DUST0, DUST1, 0.5, 0.9);
      this.boltHits.push({ at: at.clone(), t: 0, r: MAGIC.bolt.radiusCm / 100 });
    }
    for (let i = this.boltHits.length - 1; i >= 0; i--) {
      const h = this.boltHits[i];
      if (h.t === 0) {
        // The ring: motes racing out along the ground to the edge of what it hurts.
        const up = h.at.clone().normalize();
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
        const e2 = up.clone().cross(e1);
        const m = n('ring');
        for (let q = 0; q < m; q++) {
          const ang = (q / m) * Math.PI * 2;
          const dir = e1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e2, Math.sin(ang));
          fx.spawn(h.at.clone().addScaledVector(up, 0.4), dir.multiplyScalar(h.r * n('ringSpeed')).addScaledVector(up, -0.6), 0.8, 0.22, -0.1, trail.clone().multiplyScalar(n('ringGlow')), 1.5, 0);
        }
      }
      h.t += dt;
      const life = n('impactTime');
      if (h.t > life) {
        this.boltHits.splice(i, 1);
        continue;
      }
      const up = h.at.clone().normalize();
      const s = Math.max(0, 1 - h.t / life) * n('impactLight');
      fireSrc.push({ x: h.at.x + up.x * 1.2, y: h.at.y + up.y * 1.2, z: h.at.z + up.z * 1.2, r: trail.r * s, g: trail.g * s, b: trail.b * s, range: h.r + 8, flicker: 0, seed: 7000 + i });
    }
    // Swarms: a restless haze of tiny dark specks over the spot.
    for (const sw of U.swarms) {
      const c = this.dirAt(sw.at, this._m).clone();
      const up = c.clone().normalize();
      const r = MAGIC.swarm.radiusCm / 100;
      const n = Math.min(10, Math.ceil(dt * 120));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
        const t1 = new THREE.Vector3(1, 0, 0).cross(up).normalize();
        const t2 = up.clone().cross(t1);
        const at = c.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).addScaledVector(up, 0.4 + Math.random() * 1.8);
        fire.puffs(at, 1, 0.3, 0.05, 0.5, SWARM0, SWARM1, 0.1, 0.4);
      }
    }
    // Whirlwinds: dust and torn leaves rising round a column that leans with its travel.
    for (const w of U.winds) {
      const c = this.dirAt(w.p, this._m).clone();
      const up = c.clone().normalize();
      const n = Math.min(14, Math.ceil(dt * 160));
      const t1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      if (t1.lengthSq() < 0.5) t1.set(1, 0, 0).cross(up).normalize();
      const t2 = up.clone().cross(t1);
      for (let i = 0; i < n; i++) {
        const h = Math.random() * 9;
        const rad = 0.5 + h * 0.32;
        const a = Math.random() * Math.PI * 2;
        const at = c.clone().addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad).addScaledVector(up, h);
        fire.puffs(at, 1, 0.4, 0.35 + h * 0.06, 0.9, DUST0, DUST1, 1.2, 1.6);
      }
    }
  }

  /** Step 14e: the mire bubbles now and then (a few low dark puffs a second over the live mud). */
  private mireFx(dt: number): void {
    const S = this.d.world.units.spells;
    const pts = S.mirePts;
    if (!pts.length) return;
    const n = Math.min(3, Math.ceil(dt * 8));
    for (let k = 0; k < n; k++) {
      const p = pts[Math.floor(Math.random() * pts.length)];
      if (!S.mire[p] || Math.random() > 0.5) continue;
      this.d.fire.puffs(this.pointAt(p, this.v, 0.02), 1, 0.9, 0.22, 1.4, MUD0, MUD1, 0.05, 0.12);
    }
  }

  private caster(u: Unit, now: number, dt: number): void {
    void now;
    const fx = this.d.callers.fx;
    if (u.order !== ORDER_CAST || u.castTick < 0 || u.spell < 0) return;
    const seen = this.castSeen.get(u.id);
    const target = this.dirAt(u.castAt, this.v).clone();
    if (seen !== u.castTick) {
      this.castSeen.set(u.id, u.castTick);
      this.d.callers.play(u.id, SPELLS[u.spell].big ? 'cast-big' : 'cast-small', target, u.spell);
    }
    // The ring of motes at the target, thickening as the cast builds.
    const k = Math.min(1, (this.d.world.tick - u.castTick) / SPELLS[u.spell].castTicks);
    const r = RING_M[u.spell];
    const up = target.clone().normalize();
    const e1 = new THREE.Vector3(0, 1, 0).cross(up);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0);
    e1.normalize();
    const e2 = up.clone().cross(e1);
    const n = Math.round(dt * (40 + 120 * k) * (r / 6 + 0.5));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const p = target.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
      const d = p.clone().normalize();
      p.copy(d.multiplyScalar(R + this.d.ground(d.x, d.y, d.z) + 0.15));
      fx.spawn(p, up.clone().multiplyScalar(0.3 + 0.6 * k), 1.1, 0.08 + 0.08 * k, -0.02, SPIRIT.clone().multiplyScalar(1.2 + 1.5 * k), 0.6, 0.2);
    }
  }

  private pulseFx(dt: number, fireSrc: FireSource[]): void {
    const fx = this.d.callers.fx;
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt;
      if (p.t > 1.2) {
        this.pulses.splice(i, 1);
        continue;
      }
      const up = p.at.clone().normalize();
      if (p.t < 0.15 + dt) {
        // An expanding ring of motes sinking into the ground.
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
        const e2 = up.clone().cross(e1);
        for (let k = 0; k < 90; k++) {
          const a = (k / 90) * Math.PI * 2;
          const dir = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
          fx.spawn(p.at.clone().addScaledVector(up, 0.4), dir.multiplyScalar(p.r * 1.4).addScaledVector(up, -0.6), 0.8, 0.22, -0.1, SPIRIT.clone().multiplyScalar(2.2), 1.5, 0);
        }
      }
      const s = Math.max(0, 1 - p.t / 1.2) * 18;
      fireSrc.push({ x: p.at.x + up.x * 1.2, y: p.at.y + up.y * 1.2, z: p.at.z + up.z * 1.2, r: SPIRIT.r * s, g: SPIRIT.g * s, b: SPIRIT.b * s, range: p.r + 8, flicker: 0, seed: i });
    }
  }

  private morphFx(m: Morph, tick: number, dt: number): void {
    const t = tick - m.t0;
    const fire = this.d.fire;
    // A few moving points a frame (the busiest spells about 25 puffs a second).
    const tries = Math.min(12, Math.ceil(dt * 60));
    for (let k = 0; k < tries; k++) {
      const i = Math.floor(Math.random() * m.pts.length);
      if (t < m.delay[i] || t > m.delay[i] + m.dur[i]) continue;
      const rise = m.h1[i] > m.h0[i];
      const at = this.pointAt(m.pts[i], this.w, 0.1);
      const h = (m.h0[i] + ((m.h1[i] - m.h0[i]) * (t - m.delay[i])) / m.dur[i]) / 100;
      if (Math.random() > 0.45) continue;
      if (m.spell === SPELL_QUAKE) {
        // Earthshake: thick dust thrown up from every crack, grit where the ground drops.
        fire.puffs(at, 2, 0.9, rise ? 0.7 : 0.45, 2.6, rise ? DUST0 : GRIT0, DUST1, 0.6, 1.0);
      } else if (m.spell === SPELL_MIRE) {
        fire.puffs(at, 1, 0.5, 0.3, 1.2, MUD0, MUD1, 0.15, 0.25);
      } else if (m.spell === SPELL_HUNGER || !rise) {
        // Sinking: dark grit falling in, and (round the rim) a little dust.
        fire.puffs(at, 1, 0.6, 0.35, 1.6, GRIT0, GRIT1, -0.3, 0.2);
      } else if (h < 0.3 && m.h0[i] < 0) {
        fire.puffs(at, 2, 0.5, 0.3, 1.2, SPRAY0, SPRAY1, 0.2, 1.4);
      } else {
        fire.puffs(at, 1, 0.7, m.spell === SPELL_MOUNTAIN ? 0.8 : 0.45, 2.2, DUST0, DUST1, 0.35, 0.8);
      }
    }
    void SPELL_LEVEL;
  }

  private moteAt = 0;
  private prayers(dt: number): void {
    this.moteAt += dt;
    if (this.moteAt < 0.1) return;
    this.moteAt = 0;
    const W = this.d.world;
    const fx = this.d.callers.fx;
    const totems = new Map<number, THREE.Vector3 | null>();
    for (const u of W.units.list) {
      if (u.type !== KIN || u.order !== ORDER_ACT || u.act !== DO_PRAY || !u.acting) continue;
      if (Math.random() > 0.08) continue;
      let to = totems.get(u.village);
      if (to === undefined) {
        const tp = W.units.totemOf(u.village);
        to = tp ? this.dirAt(tp, new THREE.Vector3()).clone() : null;
        totems.set(u.village, to);
      }
      if (!to) continue;
      const from = this.dirAt(u.p, this.v).clone();
      const up = from.clone().normalize();
      from.addScaledVector(up, 1.0);
      const top = to.clone().addScaledVector(to.clone().normalize(), 2.6);
      const life = 2.4;
      const vel = top.sub(from).divideScalar(life).addScaledVector(up, 0.25);
      fx.spawn(from, vel, life, 0.05, 0.01, SPIRIT.clone().multiplyScalar(0.7), 0, 0);
    }
  }

  private lavaFx(dt: number, fireSrc: FireSource[]): void {
    const W = this.d.world;
    const S = W.units.spells;
    const L = S.lava;
    const fire = this.d.fire;
    // Hot cells: light (a few, spread over the flow) and flames licking.
    const act = L.active;
    if (act.length) {
      const step = Math.max(1, Math.floor(act.length / 6));
      let n = 0;
      for (let k = 0; k < act.length && n < 6; k += step, n++) {
        const p = act[k];
        const h = L.heat[p] / LAND.lava.heat;
        if (h < 0.15) continue;
        const at = this.pointAt(p, this.v, 1.0);
        const s = h * h * 40 * Math.min(4, step) ** 0.5;
        fireSrc.push({ x: at.x, y: at.y, z: at.z, r: 1.0 * s, g: 0.38 * s, b: 0.08 * s, range: 14, flicker: 0.15, seed: p * 0.13 });
      }
      const licks = Math.min(6, Math.ceil(dt * 50));
      for (let k = 0; k < licks; k++) {
        const p = act[Math.floor(Math.random() * act.length)];
        const h = L.heat[p] / LAND.lava.heat;
        if (h < 0.6 || Math.random() > h) continue;
        fire.licks(this.pointAt(p, this.v, 0.05), 1, 1.0, 0.22 * h);
        if (Math.random() < 0.1) fire.puffs(this.v, 1, 0.8, 0.5, 3, SMOKE0, SMOKE1, 0.8, 0.8);
      }
    }
    // Craters: smoke, ash and sparks, strong while lava pours and fading as it cools.
    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.t += dt;
      const k = c.t < 40 ? 1 : Math.max(0, 1 - (c.t - 40) / 120);
      if (k <= 0) {
        this.craters.splice(i, 1);
        continue;
      }
      const up = c.at.clone().normalize();
      // A rising column (the puffs climb and spread), not a ball sitting on the crater.
      if (Math.random() < dt * 7 * k) fire.puffs(c.at.clone().addScaledVector(up, 1.5), 1, 1.2, 0.9, 7, SMOKE0, SMOKE1, 2.2, 3.5);
      if (Math.random() < dt * 4 * k) fire.puffs(c.at.clone().addScaledVector(up, 3), 1, 2, 0.4, 5, ASH0, SMOKE1, 0.6, 2);
      if (Math.random() < dt * 3 * k) fire.sparks(c.at.clone().addScaledVector(up, 0.8), 6, 7, 1.6);
      const s = 14 * k;
      fireSrc.push({ x: c.at.x + up.x * 0.5, y: c.at.y + up.y * 0.5, z: c.at.z + up.z * 0.5, r: 1.0 * s, g: 0.35 * s, b: 0.07 * s, range: 22, flicker: 0.2, seed: i * 3.1 });
    }
    // Trees set burning by lava: a fire as they fall.
    const Wd = W.woods;
    for (const k of Wd.active) {
      if (Wd.uprooted[k] !== 2 || Wd.state[k] !== T_FALLEN || this.burning.has(k)) continue;
      this.burning.add(k);
      const p = Wd.pos(k);
      fire.blaze(this.dirAt(p, this.v).clone(), 6, 1.1);
    }
    if (this.burning.size > 2000) this.burning.clear();
  }
}
