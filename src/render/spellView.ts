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
import { BoltFx, type BoltCast, type BoltNow, daylight } from './boltFx';
import { SpearFx, type SpearCast, type SpearHit, type Struck } from './spearFx';
import { ZAP_S, zapAt } from './spearRun';
import { EmberFx, type EmberCast, type EmberClump, type EmberStorm } from './emberFx';
import { type CallCast, CallFx, type CallOrb, type Called } from './callFx';
import { WindWorld, type WindCast, type WindHurt, type WindNow, type WindThrown } from './windWorld';
import { bare } from './fireRun';
import { MountainFx, REACH as MOUNTAIN_REACH, type MountainBomb, type MountainCast, type MountainNow } from './mountainFx';
import { LevelFx, type LevelCast, type LevelNow } from './levelFx';
import { RiseFx, type RiseCast, type RiseNow } from './riseFx';
import { gradeSun } from './mistLight';
import { HungerWorld, type HungerCast, type HungerNow } from './hungerWorld';
import { DrakeFx, type DrakeCast, type DrakeNow } from './drakeFx';
import { WyrmFx, type WyrmNow } from './wyrmFx';
import { SKY_RULES } from '../sim/skystone';
import { TranceFx, type HeadPose, type TranceCast, type TranceLand, type TranceOne } from './tranceFx';
import { WarFx, type EachWeapon, type WarCast, type WarHit, type WarLand, type WarOne } from './warFx';
import { paintAt } from './warRun';
import { HIGH } from './gatherRun';
import { GatherFx, type GatherCast } from './gatherFx';
import type { TerrainTextures } from './terrainTextures';
import { GATHER_LOOK } from './spellLooks';
import { GATHER_FLY, StepFx, stepBody, type StepJump, type Stepping } from './stepFx';
import { STEP_GONE, ownOf, stepBody as bodyThrough } from './stepRun';
import { StepWorld, type Figure, type StepScene } from './stepWorld';
import { HostFx, type HostCast, type HostLand, type HostOne, type Shadowed } from './hostFx';
import { shape } from './wildlife';
import { T_FULL } from '../sim/wood';
import { VeilFx, type VeilBank, type VeilCast, type VeilEnd, type VeilOne } from './veilFx';
import { setBlights, setHollows } from './blast';
import { coughAt } from './feverRun';
import { FeverFx, type FeverCloud, type FeverFlight, type FeverSick } from './feverFx';
import { SwarmFx, type SwarmCast, type SwarmChased, type SwarmCloud } from './swarmFx';
import { QuakeFx, type QuakeBuilding, type QuakeCast, type QuakeNow } from './quakeFx';
import { HUT, DESTROYED } from '../sim/buildings';
import { WardFx, type WardCast, type WardHit, type WardNow, type WardRing } from './wardFx';
const GUARDIANS = ['wardBison', 'wardLion', 'wardSerpent', 'wardOwl'] as const; // (Spirit Ward's, by tribe)
import * as THREE from 'three/webgpu';
import type { World } from '../sim/world';
import { SPHERE_UNITS } from '../sim/cube';
import { HEAD_RULES } from '../sim/heads';
import { HALL_RULES } from '../sim/hall';
import { ROLE_SHADE, ROLE_SHIELD, ALIVE, DEAD, DOWN, DROWNED, CALLER, DO_PRAY, KIN, ORDER_ACT, ORDER_CAST, ROLE_WANDERER, ROLE_EMBER, Units, type Unit } from '../sim/units';
import { LAND, SPELLS, SPELL_WIND, SPELL_BOLT, SPELL_BRIDGE, SPELL_CALL, SPELL_COUNT, SPELL_HUNGER, SPELL_LEVEL, SPELL_MIRE, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SPEAR, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HOST, SPELL_STEP, SPELL_WARD, SPELL_SICK, SPELL_SWARM, SPELL_DRAKE, SPELL_TRANCE, SPELL_VEIL, MAGIC, type Morph } from '../sim/spells';
import { T_FALLEN } from '../sim/wood';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import type { CallerView } from './caller';
import { volcanic } from './volcanic';
import { budget } from '../ui/budget';
import type { SeenGround } from './lastSeen';
import type { Fallen, Returned } from './passing';
import { spellSight } from './spellSight';
import { livingCaller } from '../ui/ownCaller';
import { PassingFx, type Wisp } from './passingFx';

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
/** Step 247: food's thread to a home being placed. */
const THREAD_FOOD = new THREE.Color(1.0, 0.66, 0.22);
const DUST0 = new THREE.Color(0.2, 0.15, 0.1);
const DUST1 = new THREE.Color(0.34, 0.29, 0.23);
const GRIT0 = new THREE.Color(0.08, 0.065, 0.05);
const GRIT1 = new THREE.Color(0.18, 0.16, 0.14);
const SPRAY0 = new THREE.Color(0.75, 0.8, 0.82);
const SPRAY1 = new THREE.Color(0.55, 0.6, 0.62);
const SMOKE0 = new THREE.Color(0.1, 0.09, 0.085);
const SMOKE1 = new THREE.Color(0.3, 0.29, 0.28);
/** Wasting Fever: seconds into her cast when she blows (caller.ts FEVER_CUE): the cloud leaves her palm then. */
const FEVER_BLOW = 0.9;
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
/** Mist Veil (step 159): the mist leaves her hand this many seconds into the cast (caller.ts VEIL_CUE). */
const VEIL_SEND = 1.0;
/** Night Drake (step 170): she sends it this many seconds into the cast (caller.ts DRAKE_CUE). */
const DRAKE_SEND = 1.9;
/** War Fever (step 164): her cry leaves her this many seconds into the cast (caller.ts WAR_CUE). */
const WAR_CRY = 1.02;

export interface SpellViewDeps {
  world: World;
  ground: (x: number, y: number, z: number) => number;
  /** Redraw one face's region (grid box) of the ground; returns the spot it covers (world, m). */
  redoRegion: (face: number, i0: number, j0: number, i1: number, j1: number) => { x: number; y: number; z: number; r: number };
  /** Step 219: the ground the player has seen change (left out: all of the rules' changes), and its lava, rock and mire. */
  edits?: { readonly face: number; readonly i0: number; readonly j0: number; readonly i1: number; readonly j1: number }[];
  lava?: SeenGround;
  /** Stand trees and boulders on the ground again near a spot; place grass, plants and stones again. */
  reground: (x: number, y: number, z: number, r: number) => void;
  replant: (x: number, y: number, z: number, r: number) => void;
  /** Re-bake the sea's height cube round a direction (radius m); whole: also work out lakes again first. */
  /** lakes: only work out the lakes again (the whole planet); else re-bake the sea's height cube round dir. */
  rebakeSea: (dir: readonly number[], radiusM: number, lakes: boolean) => void;
  fire: FireFx;
  /** The ground's rock textures (Last Gathering's stones). */
  textures: TerrainTextures | null;
  callers: CallerView;
  /** The tribes in this match (0..3). */
  tribes: readonly number[];
  /** Step 159: the village the player plays (its own veiled stay visible), and whether the player sees someone's place now. */
  viewer: () => number;
  seen: (u: { readonly point: number }) => boolean;
  /** War Fever: the blades of the weapons that glow (people.ts hotWeapons). */
  weapons: EachWeapon;
  /** Spirit Step: what someone looks like from far (people drawn now). */
  figure: (id: number) => Figure | null;
  /** Trance Song: where someone's head is as drawn (null: only their feet are known). */
  headPose: (id: number) => HeadPose | null;
  /** Step 258: those who have just died, as drawn. */
  leaving?: () => readonly Wisp[];
  /** The view camera (Spirit Bolt's trails face it). */
  camera: THREE.Camera;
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

  constructor(private readonly d: SpellViewDeps) {
    this.bolts = new BoltFx(d.fire, (x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground);
    this.spear = new SpearFx(d.fire, (x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground);
    this.bolts.group.add(this.spear.group);
    this.embers = new EmberFx(d.fire, (x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p));
    this.bolts.group.add(this.embers.group);
    this.wind = new WindWorld(d.ground, (p) => this.dayAt(p));
    this.bolts.group.add(this.wind.group);
    this.call = new CallFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, LAND.call.radiusCm / 100, LAND.call.kneelTicks / 10, d.callers.people?.a ?? null, d.tribes);
    this.bolts.group.add(this.call.group);
    this.ward = new WardFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, GUARDIANS.map((k, i) => (d.tribes.includes(i) ? shape(k) : null)), (p) => this.dayAt(p));
    this.bolts.group.add(this.ward.group);
    this.mountain = new MountainFx(d.fire, (x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p), (at, r) => this.standing(at, r).filter((s) => !s.high && s.r === 0.35).map((s) => s.at), (key, mid, p, wide) => this.embers.scorch(key, mid, p, wide));
    this.bolts.group.add(this.mountain.group);
    this.quake = new QuakeFx(d.fire, d.ground, (p) => this.dayAt(p), (at, r) => this.standing(at, r).filter((s) => !s.high && s.r === 0.35).map((s) => s.at));
    this.bolts.group.add(this.quake.group);
    this.level = new LevelFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground);
    this.bolts.group.add(this.level.group);
    this.rise = new RiseFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground);
    this.bolts.group.add(this.rise.group);
    this.hunger = new HungerWorld(d.ground, (p) => this.dayAt(p), (out) => out.copy(gradeSun.value as THREE.Vector3));
    this.bolts.group.add(this.hunger.group);
    this.fever = new FeverFx(d.ground, (p) => this.dayAt(p));
    this.bolts.group.add(this.fever.group);
    this.swarm = new SwarmFx(d.fire, d.ground);
    this.veil = new VeilFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p), (at, r) => this.standing(at, r), shape('mistWolf'));
    this.bolts.group.add(this.veil.group);
    this.trance = new TranceFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p));
    this.bolts.group.add(this.trance.group);
    this.drake = new DrakeFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, d.fire, (p) => this.dayAt(p), (key, mid, p, wide) => this.embers.scorch(key, mid, p, wide));
    this.wyrm = new WyrmFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p));
    this.bolts.group.add(this.drake.group, this.wyrm.group);
    this.war = new WarFx(d.fire, (x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, LAND.fever.radiusCm / 100, d.weapons);
    this.bolts.group.add(this.war.group);
    this.host = new HostFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, (p) => this.dayAt(p), (at, r) => this.shadowed(at, r));
    this.bolts.group.add(this.host.group);
    this.step = new StepWorld(LAND.step.takeCm / 100 + 0.3, d.ground, d.callers.people?.a ?? null, (p) => this.dayAt(p));
    this.bolts.group.add(this.step.group);
    this.torn = new StepFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, 0, GATHER_LOOK, GATHER_FLY, HIGH);
    this.gather = new GatherFx((x, v, life, size, grow, col, drag, up) => d.callers.fx.spawn(x, v, life, size, grow, col, drag, up), d.ground, d.textures, (p) => this.dayAt(p));
    this.bolts.group.add(this.torn.group, this.gather.group);
    this.bolts.group.add(this.swarm.group);
    this.passing = new PassingFx(d.ground, (v) => this.herPlace(v), (at) => spellSight.sees(at), d.viewer);
    const sp = d.world.units.spells.spears;
    this.spearSeen = sp.length ? sp[sp.length - 1].id : 0;
  }

  /** Step 258: the light of the dead. In a group of its own: what is unseen is never put in it, and the fog does not cut it. */
  readonly passing: PassingFx;
  /** Where a village's living Spiritcaller is drawn, else its Spirit Circle. */
  private herPlace(village: number): THREE.Vector3 | null {
    const U = this.d.world.units, u = livingCaller(U.list, village);
    if (u) return this.d.callers.feetOf(u.id) ?? this.dirAt(u.p, new THREE.Vector3());
    const c = U.circleCentreOf(village);
    return c ? this.dirAt(c, new THREE.Vector3()) : null;
  }
  /** The longest her return was away since she fell (ticks): the glimmer at the Circle grows as it nears. */
  private awaitedFrom = 0;
  /** A Spiritcaller has fallen, or is back (passing.ts); only what the player sees. */
  fell(f: Fallen): void { if (f.seen) this.passing.fell(this.atSea(f.at), f.village, f.by, f.milli > 0 && f.by >= 0); }
  returned(r: Returned): void {
    const c = this.d.world.units.circleCentreOf(r.village);
    if (r.seen) this.passing.back(this.atSea(c ?? r.at), this.atSea(r.at), r.village);
  }
  /** A place on the ground, or on the water over it. */
  atSea(p: readonly number[]): THREE.Vector3 {
    const at = this.dirAt(p, new THREE.Vector3());
    return at.length() < R ? at.setLength(R) : at;
  }

  private readonly first: THREE.Object3D[] = [];

  /**
   * While the game loads: makes the effects that were made on their first cast, for the warm-up. Those that throw a
   * shadow are drawn in the first frames, behind the loading screen, until prepared(): only a drawn frame builds those.
   */
  prepare(): void {
    this.first.push(...this.drake.prepare(this.d.camera), ...this.wyrm.prepare(), ...this.gather.prepare());
    this.host.prepare(true);
    this.quake.prepare(true);
    this.embers.prepare(true);
    this.mountain.prepare(true);
    this.ward.prepare(true);
    this.trance.prepare(true);
    this.fever.prepare(true);
    this.step.prepare(true);
    this.wind.prepare(true);
    this.hunger.prepare(true);
    this.passing.prepare(true);
  }

  prepared(): void {
    for (const o of this.first) o.visible = false;
    this.first.length = 0;
    this.drake.prepared();
    this.wyrm.prepared();
    this.ward.prepare(false);
    this.gather.ready(false);
    this.trance.prepare(false);
    this.host.prepare(false);
    this.quake.prepare(false);
    this.embers.prepare(false);
    this.mountain.prepare(false);
    this.fever.prepare(false);
    this.step.prepare(false);
    this.wind.prepare(false);
    this.hunger.prepare(false);
    this.passing.prepare(false);
  }

  /** Step 159: whether someone's veil closed over them just now (an enemy is still drawn, fading, for that long). */
  veilClosing(id: number): boolean {
    const t = this.veiledFrom.get(id);
    return t !== undefined && this.d.world.tick - t < 12;
  }

  /** What has a shadow near a spot: full trees, boulders, and people the player sees. */
  private shadowed(at: THREE.Vector3, r: number): Shadowed[] {
    const out: Shadowed[] = this.standing(at, r).map((s) => ({ at: s.at, r: s.high ? s.r : Math.max(0.9, s.r) }));
    for (const u of this.d.world.units.list) if (u.state === ALIVE && !u.inside && !u.phantomT && this.d.seen(u)) { const x = this.dirAt(u.p, new THREE.Vector3()); if (x.distanceTo(at) < r) out.push({ at: x, r: 0.4 }); }
    return out;
  }
  /** The trees and boulders standing within r metres of a place. */
  private standing(at: THREE.Vector3, r: number): { at: THREE.Vector3; r: number; high: number }[] {
    const out: { at: THREE.Vector3; r: number; high: number }[] = [], k = R / SPHERE_UNITS, T = this.d.world.trees, B = this.d.world.boulders, units = this.d.world.units;
    const near = (pos: Int32Array, n: number): THREE.Vector3 | null => {
      const x = pos[n * 3] * k, y = pos[n * 3 + 1] * k, z = pos[n * 3 + 2] * k, l = at.length() / R;
      return Math.hypot(x * l - at.x, y * l - at.y, z * l - at.z) < r ? new THREE.Vector3(x * l, y * l, z * l) : null;
    };
    for (let n = 0; n < T.count; n++) { const x = near(T.pos, n); if (x && units.woods.state[n] === T_FULL) out.push({ at: x, r: 0.35, high: 0 }); }
    for (let n = 0; n < B.count; n++) { const x = near(B.pos, n); if (x) out.push({ at: x, r: B.diamCm[n] / 200, high: B.diamCm[n] > 260 ? 0 : 1 }); }
    return out;
  }

  /** Step 159: how much it is day at a place (0 in full night .. 1), as the rules' night has it, and never lighter than the picture is (a match without the night rule still has a dark sky). */
  private dayAt(p: THREE.Vector3): number {
    const N = this.d.world.night;
    const k = SPHERE_UNITS / (p.length() || 1);
    return Math.min(N.on ? 1 - N.darkAt([p.x * k, p.y * k, p.z * k], this.d.world.tick) / 100 : 1, Math.max(0, (daylight() - 0.24) / 0.76));
  }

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

  /**
   * Where the sea is baked again after a land spell (each SEA_R round): its middle. Step 168: a Rising Path is up to
   * 60 m long, so spots all along it (only its far end was done, so its near end kept the old depth and surf).
   */
  private seaSpots(m: { id: number; spell: number; at: readonly number[] }): number[][] {
    const ramp = m.spell === SPELL_BRIDGE ? this.d.world.units.spells.ramps.find((r) => r.id === m.id) : undefined;
    if (!ramp) return [m.at.map((x) => x / SPHERE_UNITS)];
    const a = ramp.a.map((x) => x / SPHERE_UNITS), b = ramp.b.map((x) => x / SPHERE_UNITS);
    const n = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * R) / 18));
    return Array.from({ length: n + 1 }, (_, k) => {
      const d = a.map((x, i) => x + ((b[i] - x) * k) / n), l = Math.hypot(d[0], d[1], d[2]);
      return d.map((x) => x / l);
    });
  }

  /** Step 219: the coast round a spot is baked again, one a frame: ground that changed out of sight has now been seen. */
  rebake(dir: number[], r: number): void {
    this.seaQueue.push({ dir, r, lakes: true }, { dir, r, lakes: false });
  }

  /** alpha: how far into the next rules tick this frame is (0..1). */
  update(now: number, dt: number, tick: number, fireSrc: FireSource[], alpha = 0.5): void {
    this.time += dt;
    const W = this.d.world;
    const S = W.units.spells;
    // ---- ground redo
    const edits = this.d.edits ?? S.edits;
    if (edits.length && now - this.redoAt > REDO_MS) {
      const t0 = performance.now();
      const box = new Map<number, number[]>();
      for (const e of edits) {
        const b = box.get(e.face);
        if (!b) box.set(e.face, [e.i0, e.j0, e.i1, e.j1]);
        else b.splice(0, 4, Math.min(b[0], e.i0), Math.min(b[1], e.j0), Math.max(b[2], e.i1), Math.max(b[3], e.j1));
      }
      edits.length = 0;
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
    if (this.regroundSpots.length && (now - this.regroundAt > REGROUND_MS || (ending && !edits.length))) {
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
    if (this.grassSpots.length && (now - this.grassAt > GRASS_MS || (ending && !edits.length))) {
      for (const p of this.grassSpots) this.d.replant(p.x, p.y, p.z, p.r + 6);
      this.grassSpots.length = 0;
      this.grassAt = now;
    }
    // ---- the sea follows the coast
    if (ending && !edits.length) {
      for (const f of S.finished) {
        if (f.id <= this.lastFinishedId) continue;
        // The lakes (not after a mountain: it makes no water), then the re-bake: one a frame.
        const dir = f.at.map((x) => x / SPHERE_UNITS);
        if (f.spell !== SPELL_MOUNTAIN) this.seaQueue.push({ dir, r: SEA_R[f.spell], lakes: true });
        for (const d of this.seaSpots(f)) this.seaQueue.push({ dir: d, r: SEA_R[f.spell], lakes: false });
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
        // (A path: where it is rising now.)
        const spots = this.seaSpots(m);
        const k = Math.min(spots.length - 1, Math.max(0, Math.floor(((tick - m.t0) / m.end) * spots.length)));
        this.d.rebakeSea(spots[k], SEA_R[m.spell], false);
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
      // (Level Ground's own ring: levelFx.ts.)
      if (m.spell === SPELL_LEVEL) continue;
      if (m.spell === SPELL_BRIDGE || m.spell === SPELL_HUNGER || m.spell === SPELL_QUAKE || m.spell === SPELL_MOUNTAIN) continue;
      this.pulses.push({ at: this.dirAt(m.at, new THREE.Vector3()).clone(), t: 0, r: RING_M[m.spell] });
    }
    this.pulseFx(dt, fireSrc);
    // ---- the ground moving
    for (const m of S.morphs) this.morphFx(m, tick, dt);
    // ---- prayer motes
    this.prayers(dt);
    // ---- lava
    const t0 = performance.now();
    const L = this.d.lava;
    volcanic.rising = S.eruptions.map((e) => ({ at: this.dirAt(e.at, new THREE.Vector3()).normalize(), out: bare((tick + alpha - (e.heave - LAND.mountain.heaveTick)) / 10) * MOUNTAIN_REACH })).filter((m) => m.out < 9 * MOUNTAIN_REACH).map((m) => ({ x: m.at.x, y: m.at.y, z: m.at.z, out: m.out }));
    if (L) volcanic.update(now, L.version, W.units.graph.pos, L.rock, L.heat, LAND.lava.heat, L.rockPts, L.mire, L.mirePts);
    else volcanic.update(now, S.lavaVersion, W.units.graph.pos, S.rock, S.lava.heat, LAND.lava.heat, S.rockPts, S.mire, S.mirePts);
    this.lavaWorst = Math.max(this.lavaWorst, performance.now() - t0);
    this.lavaFx(dt, fireSrc);
    this.mireFx(dt);
    this.starFx(tick, dt, fireSrc);
    this.waveFx(dt);
    this.wildFx();
    this.magicFx(dt, tick, alpha, fireSrc);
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
  /** Spirit Bolt's look (src/render/boltFx.ts) and where each bolt in flight left from (her hand). */
  readonly bolts: BoltFx;
  private readonly boltFrom = new Map<number, THREE.Vector3>();
  /** Sky Spear's look (src/render/spearFx.ts; drawn inside bolts.group) and the last strike drawn. */
  readonly spear: SpearFx;
  /** The game's pace (1 normal, 0.25 Slow, 0 paused; main.ts sets it each frame): Spirit Bolt's and Sky Spear's
   *  timings follow it, so the workshop's Slow slows the strike and the landing too. */
  fxRate = 1;
  private spearSeen = 0;
  /** Whom a Sky Spear's lightning went into, and when it did (tick; each jump a little later). */
  private readonly zaps = new Map<number, number>();
  private zapNow = 0;
  /** How strongly the bones of those struck show now (main hands it to the people). */
  zapped(out: Map<number, number>): void {
    out.clear();
    for (const [id, from] of this.zaps) { const k = zapAt((this.zapNow - from) / 10); if (k > 0) out.set(id, k); if (this.zapNow - from > ZAP_S * 10) this.zaps.delete(id); }
  }
  private spearStrike(at: readonly number[], chain: readonly (readonly number[])[], tick: number): void {
    const W = this.d.world, U = W.units, near = (p: readonly number[], cm: number): Unit | null => {
      let best: Unit | null = null, bd = ((cm * SPHERE_UNITS) / (R * 100)) ** 2;
      for (const u of U.list) { if (u.inside || u.castTick >= 0) continue; const d = (u.p[0] - p[0]) ** 2 + (u.p[1] - p[1]) ** 2 + (u.p[2] - p[2]) ** 2; if (d < bd) { bd = d; best = u; } }
      return best;
    };
    const who = (u: Unit | null): Struck => () => (u && U.byId(u.id) ? this.dirAt(u.p, new THREE.Vector3()) : null);
    // (The rules strike someone where they stand: whoever is there now is the one.)
    const main = near(at, 40), jumps = chain.map((c) => ({ c, u: near(c, 40) }));
    if (main) this.zaps.set(main.id, tick);
    jumps.forEach((j, k) => { if (j.u) this.zaps.set(j.u.id, tick + 0.5 * (k + 1)); });
    let hit: SpearHit = main ? 'person' : 'ground';
    const close = (p: readonly number[], cm: number): boolean => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < (cm * SPHERE_UNITS) / (R * 100);
    if (!main) {
      if (this.d.world.buildings.list.some((b) => close(U.info(b).c, 30))) hit = 'building';
      else if (U.woods.active.some((k) => U.woods.uprooted[k] === 2 && close(U.woods.pos(k), 30))) hit = 'tree';
    }
    this.spear.strike(this.dirAt(at, new THREE.Vector3()), hit, main ? who(main) : null, jumps.map((j) => ({ at: this.dirAt(j.c, new THREE.Vector3()), who: who(j.u) })));
  }
  /** Ember Rain's look (src/render/emberFx.ts; drawn inside bolts.group). */
  readonly embers: EmberFx;
  /** Whirlwind's look (src/render/windWorld.ts; drawn inside bolts.group). */
  readonly wind: WindWorld;
  /** Those a Whirlwind has in the air (kin.ts; set by main.ts). */
  blown: () => WindThrown[] = () => [];
  /** Homes struck up to this tick have shed their thatch. */
  private tornAt = 0;
  /** Call of Kin's look (src/render/callFx.ts; particles and light only). */
  readonly call: CallFx;
  /** Spirit Ward's look (src/render/wardFx.ts; drawn inside bolts.group). */
  readonly ward: WardFx;
  /** Fire Mountain's look (src/render/mountainFx.ts; drawn inside bolts.group). */
  readonly mountain: MountainFx;
  /** Earthshake's look (src/render/quakeFx.ts; drawn inside bolts.group). */
  readonly quake: QuakeFx;
  /** Level Ground's look (src/render/levelFx.ts; drawn inside bolts.group). */
  readonly level: LevelFx;
  /** Sea's Hunger's look (src/render/hungerWorld.ts; drawn inside bolts.group). */
  readonly hunger: HungerWorld;
  /** Wasting Fever's look (src/render/feverFx.ts). */
  readonly fever: FeverFx;
  /** Step 159: everyone under a Mist Veil and the tick it closed over them. */
  readonly veiledFrom = new Map<number, number>();
  /** Step 164: everyone with War Fever and the tick it caught them. */
  private readonly feveredFrom = new Map<number, number>();
  private warLands: { id: number; at: THREE.Vector3; r: number; t0: number; tribe: number }[] = [];
  private warHitSeen = 0;
  /** War Fever's paint on someone (people.ts): from when it took them to when it ends (ticks). */
  feverPaint(id: number, until: number, now: number): number {
    return paintAt((now - (this.feveredFrom.get(id) ?? now)) / 10, (until - now) / 10);
  }
  /** Mist Veil's look (src/render/veilFx.ts). */
  readonly veil: VeilFx;
  /** Last Gathering's look (src/render/gatherFx.ts), and its people torn away (stepFx.ts). */
  readonly gather: GatherFx;
  readonly torn: StepFx;
  /** Spirit Step's look (src/render/stepFx.ts), and who is on one now (id -> light, there: kin.ts draws them so). */
  readonly step: StepWorld;
  readonly stepping = new Map<number, Stepping>();
  /** Shadow Host's look (src/render/hostFx.ts), and the last phantom's end shown. */
  readonly host: HostFx;
  private popSeen = -1;
  /** War Fever's look (src/render/warFx.ts). */
  readonly war: WarFx;
  /** Night Drake's look (src/render/drakeFx.ts). */
  readonly drake: DrakeFx;
  /** The Starwyrm's look (src/render/wyrmFx.ts): no spell, but drawn and hidden in the fog as they are. */
  readonly wyrm: WyrmFx;
  private readonly wyrmWas = new Map<number, { tick: number; from: number[]; at: number[]; foe: number }>();
  /** Trance Song's look (src/render/tranceFx.ts). */
  readonly trance: TranceFx;
  /** Stinging Swarm's look (src/render/swarmFx.ts). */
  readonly swarm: SwarmFx;
  /** Rising Path's look (src/render/riseFx.ts). */
  readonly rise: RiseFx;
  private readonly wardSeen = new WeakSet<object>();
  private readonly orbFrom = new Map<number, THREE.Vector3>();
  private readonly calling = new Map<number, { at: number; by: number }>();
  private readonly _m = new THREE.Vector3();
  private readonly _n = new THREE.Vector3();

  private magicFx(dt: number, tick: number, alpha: number, fireSrc: FireSource[]): void {
    const U = this.d.world.units;
    // Bolts: drawn by BoltFx (three weaving bolts, their trails and the landing); from her free hand when seen.
    const now: BoltNow[] = [];
    for (const b of U.bolts) {
      let from = this.boltFrom.get(b.id);
      if (!from) {
        from = this.d.callers.boltHand(b.caster)?.clone() ?? this.dirAt(b.from, this._m).clone().addScaledVector(this._m.clone().normalize(), 1.4);
        this.boltFrom.set(b.id, from);
      }
      const to = this.dirAt(b.to, this._n).clone().addScaledVector(this._n.clone().normalize(), 0.3);
      const k = Math.min(1, Math.max(0, (tick + alpha - b.t0) / Math.max(1, b.arrive - b.t0)));
      now.push({ id: b.id, from, to, k, r: MAGIC.bolt.radiusCm / 100 });
    }
    for (const id of this.boltFrom.keys()) if (!U.bolts.some((b) => b.id === id)) this.boltFrom.delete(id);
    const throws: BoltCast[] = [];
    for (const u of U.list) {
      if (u.type !== CALLER || u.order !== ORDER_CAST || u.spell !== SPELL_BOLT || u.castTick < 0) continue;
      const palm = this.d.callers.boltHand(u.id);
      if (palm) throws.push({ id: u.id, palm, to: this.dirAt(u.castAt, new THREE.Vector3()), k: Math.min(1, Math.max(0, (tick + alpha - u.castTick) / SPELLS[SPELL_BOLT].castTicks)) });
    }
    this.bolts.update(dt * this.fxRate, this.d.camera, now, fireSrc, throws);
    // Sky Spear: the storm over each cast (with her hand and staff for the lightning up it), a strike for each new one the rules made.
    this.zapNow = tick + alpha;
    const casts: SpearCast[] = [];
    for (const u of U.list) {
      if (u.order !== ORDER_CAST || u.spell !== SPELL_SPEAR || u.castTick < 0) continue;
      const left = Math.max(0, SPELLS[SPELL_SPEAR].castTicks - (tick + alpha - u.castTick)) / 10;
      casts.push({ key: u.id * 100000 + u.castTick, at: this.dirAt(u.castAt, new THREE.Vector3()), left, feet: this.dirAt(u.p, new THREE.Vector3()), palm: this.d.callers.boltHand(u.id), staff: this.d.callers.crystalOf(u.id) });
    }
    for (const sp of U.spells.spears) {
      if (sp.id <= this.spearSeen) continue;
      this.spearSeen = sp.id;
      this.spearStrike(sp.at, sp.chain, tick);
    }
    this.spear.update(dt * this.fxRate, this.d.camera, casts, fireSrc);
    // Ember Rain: the sky over each cast, the storms the rules have going, their big clumps, people on fire.
    const eCasts: EmberCast[] = [];
    const burning: THREE.Vector3[] = [];
    for (const u of U.list) {
      if (u.order === ORDER_CAST && u.spell === SPELL_EMBERS && u.castTick >= 0) {
        eCasts.push({ key: u.id * 100000 + u.castTick, at: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10, staff: this.d.callers.crystalOf(u.id) });
      }
      if (u.burnT > tick && (u.state === ALIVE || u.state === DOWN) && !u.inside) {
        const p = this.dirAt(u.p, new THREE.Vector3());
        burning.push(p.addScaledVector(p.clone().normalize(), u.state === DOWN ? 0.3 : 0.9));
      }
    }
    const storms: EmberStorm[] = U.spells.rains.map((r) => ({ id: r.id, at: this.dirAt(r.at, new THREE.Vector3()), r: (r.r * R) / SPHERE_UNITS, t: (tick + alpha - r.t0) / 10, last: (r.until - r.t0) / 10 }));
    const clumps: EmberClump[] = U.spells.stones.map((st) => ({ id: st.id, at: this.dirAt(st.at, new THREE.Vector3()), k: Math.min(1, Math.max(0, (tick + alpha - st.t0) / Math.max(1, st.lands - st.t0))) }));
    this.embers.update(dt * this.fxRate, this.d.camera, eCasts, storms, clumps, burning, fireSrc, dt);
    // Call of Kin: orbs in flight (from her hand as it opened), the called kneeling in light, each one as it turns.
    const orbs: CallOrb[] = [];
    for (const o of U.spells.orbs) {
      let from = this.orbFrom.get(o.id);
      if (!from) {
        const her = U.list.find((x) => x.type === CALLER && x.village === o.village && x.state === ALIVE);
        from = (her && this.d.callers.callHand(her.id)?.clone()) ?? this.dirAt(o.from, this._m).clone().addScaledVector(this._m.clone().normalize(), 1.4);
        this.orbFrom.set(o.id, from);
      }
      const to = this.dirAt(o.at, new THREE.Vector3());
      orbs.push({ id: o.id, from, to, k: Math.min(1, Math.max(0, (tick + alpha - o.t0) / Math.max(1, o.lands - o.t0))), time: (o.lands - o.t0) / 10, tribe: o.village % 4 });
    }
    for (const id of this.orbFrom.keys()) if (!U.spells.orbs.some((o) => o.id === id)) this.orbFrom.delete(id);
    const called: Called[] = [], cCasts: CallCast[] = [], now28 = tick + alpha;
    for (const u of U.list) {
      if (u.order === ORDER_CAST && u.spell === SPELL_CALL && u.castTick >= 0) {
        const palm = this.d.callers.callHand(u.id);
        if (palm) cCasts.push({ id: u.id, palm: palm.clone(), t: (now28 - u.castTick) / 10, cue: SPELLS[SPELL_CALL].castTicks / 10 });
      }
      if (u.callT) this.calling.set(u.id, { at: u.callT, by: u.callV });
      const c = this.calling.get(u.id);
      if (!c) continue;
      // (One who found no room in the tribe gets up a Wanderer still; a hut or the end of its glow ends it.)
      if (now28 - c.at > 50 || u.state !== ALIVE || u.inside || (!u.callT && u.role === ROLE_WANDERER)) { this.calling.delete(u.id); continue; }
      const her = u.callT ? U.list.find((x) => x.type === CALLER && x.village === c.by && x.state === ALIVE) : undefined;
      called.push({ id: u.id, feet: this.dirAt(u.p, new THREE.Vector3()), her: her ? this.d.callers.crystalOf(her.id) ?? this.dirAt(her.p, new THREE.Vector3()) : null, tribe: c.by % 4, left: (c.at - now28) / 10 });
    }
    for (const id of this.calling.keys()) if (!U.byId(id)) this.calling.delete(id);
    this.call.update(dt * this.fxRate, this.d.camera, cCasts, orbs, called, fireSrc);
    this.bolts.others = this.call.blasts;
    // Stinging Swarm: her cast from its first moment, the swarm while the rules have it, everyone it panicked (near it).
    {
      const ct = SPELLS[SPELL_SWARM].castTicks;
      const sChased: SwarmChased[] = [], sCasts: SwarmCast[] = [];
      for (const u of U.list) {
        if (u.order !== ORDER_CAST || u.spell !== SPELL_SWARM || u.castTick < 0) continue;
        const s = (tick + alpha - u.castTick) / 10;
        sCasts.push({ key: u.id * 100000 + u.castTick, t: s, lands: ct / 10, bead: this.d.callers.crystalOf(u.id), feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()) });
      }
      const sClouds: SwarmCloud[] = U.swarms.map((sw) => ({ id: sw.id, at: this.dirAt(sw.at, new THREE.Vector3()), r: sw.rCm / 100, t: (tick + alpha - sw.t0) / 10, left: (sw.until - tick - alpha) / 10 }));
      if (U.swarms.length) {
        const kr = ((Math.max(...U.swarms.map((sw) => sw.rCm)) + 900) * SPHERE_UNITS) / (R * 100);
        const near = (a: readonly number[], b: readonly number[]): boolean => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 <= kr * kr;
        for (const u of U.list) {
          if (u.fearT <= tick || u.state !== ALIVE || u.inside || !U.swarms.some((sw) => near(u.p, sw.at))) continue;
          const head = this.dirAt(u.p, new THREE.Vector3());
          head.addScaledVector(head.clone().normalize(), 1.55);
          sChased.push({ id: u.id, at: head, k: Math.min(1, (u.fearT - tick) / 20) });
        }
      }
      this.swarm.update(dt * this.fxRate, this.d.camera, sClouds, sChased, sCasts, fireSrc);
      if (this.swarm.blasts.length) this.bolts.others = [...this.swarm.blasts, ...this.call.blasts];
    }
    // Mist Veil (step 159): the gathering and the tongue of mist, the bank where it lands, everyone under it.
    {
      const ct = SPELLS[SPELL_VEIL].castTicks / 10, me = this.d.viewer();
      const vCasts: VeilCast[] = [], ones: VeilOne[] = [], ends: VeilEnd[] = [];
      for (const u of U.list) {
        if (u.order === ORDER_CAST && u.spell === SPELL_VEIL && u.castTick >= 0) {
          const s = (tick + alpha - u.castTick) / 10;
          vCasts.push({ key: u.id * 100000 + u.castTick, palm: this.d.callers.veilHand(u.id), feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()), t: s, k: Math.min(1, Math.max(0, (s - VEIL_SEND) / Math.max(0.1, ct - VEIL_SEND))) });
        }
        const own = u.tribe === me % 4;
        if (!U.veiled(u)) {
          if (this.veiledFrom.delete(u.id) && !u.inside && (own || this.d.seen(u))) ends.push({ feet: this.dirAt(u.p, new THREE.Vector3()), face: new THREE.Vector3(u.h[0], u.h[1], u.h[2]).normalize(), hit: u.swing >= 0 && tick - u.swing < 5 });
          continue;
        }
        if (!this.veiledFrom.has(u.id)) this.veiledFrom.set(u.id, tick);
        // (An enemy's mist is seen closing round them; after that nothing gives them away.)
        if (u.inside || (!own && (!this.veilClosing(u.id) || !this.d.seen(u)))) continue;
        const feet = this.dirAt(u.p, new THREE.Vector3()), up = feet.clone().normalize();
        const vel = new THREE.Vector3(u.h[0], u.h[1], u.h[2]);
        vel.addScaledVector(up, -vel.dot(up)).normalize().multiplyScalar(u.walking ? (u.speed * R * 10) / SPHERE_UNITS : 0);
        ones.push({ id: u.id, feet, vel, own, left: (u.veilT - tick - alpha) / 10 });
      }
      for (const id of this.veiledFrom.keys()) if (!U.byId(id)) this.veiledFrom.delete(id);
      const vBanks: VeilBank[] = [];
      for (const z of U.spells.zones) if (z.spell === SPELL_VEIL) vBanks.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), r: (z.r * R) / SPHERE_UNITS, t: (tick + alpha - z.t0) / 10 });
      this.veil.update(dt * this.fxRate, this.d.camera, vCasts, vBanks, ones, ends);
    }
    // Trance Song: her breath and the moths of her song, the great moth where it lands, everyone it holds.
    {
      const tCasts: TranceCast[] = [], tLands: TranceLand[] = [], ones: TranceOne[] = [];
      for (const u of U.list) {
        if (u.order === ORDER_CAST && u.spell === SPELL_TRANCE && u.castTick >= 0) {
          const s = (tick + alpha - u.castTick) / 10;
          tCasts.push({ key: u.id * 100000 + u.castTick, palm: this.d.callers.tranceHand(u.id), lips: this.d.callers.tranceLips(u.id), feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()), t: s });
        }
        if (u.tranceT <= tick || u.inside || (u.state !== ALIVE && u.state !== DOWN) || !this.d.seen(u)) continue;
        const feet = this.dirAt(u.p, new THREE.Vector3()), up = feet.clone().normalize();
        const face = new THREE.Vector3(u.h[0], u.h[1], u.h[2]);
        face.addScaledVector(up, -face.dot(up)).normalize();
        const her = U.list.find((x) => x.type === CALLER && x.tribe === u.tribe && x.state === ALIVE);
        ones.push({ id: u.id, feet, face, speed: u.walking ? (u.speed * R * 10) / SPHERE_UNITS : 0, head: this.d.headPose(u.id), her: her ? this.dirAt(her.p, new THREE.Vector3()) : null, busy: u.foeU > 0 || u.foeB > 0, t: (LAND.trance.ticks - (u.tranceT - tick) + alpha) / 10, left: (u.tranceT - tick - alpha) / 10 });
      }
      for (const z of U.spells.zones) if (z.spell === SPELL_TRANCE) tLands.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), r: (z.r * R) / SPHERE_UNITS, t: (tick + alpha - z.t0) / 10 });
      this.trance.update(dt * this.fxRate, this.d.camera, tCasts, tLands, ones, fireSrc);
      if (this.trance.blasts.length) this.bolts.others = [...this.trance.blasts, ...this.bolts.others];
    }
    // Night Drake (step 170): the dragon gathering behind her as she calls, then on the hunt.
    {
      const ct = SPELLS[SPELL_DRAKE].castTicks / 10, now = tick + alpha;
      const rCasts: DrakeCast[] = [], out: DrakeNow[] = [];
      for (const u of U.list) if (u.order === ORDER_CAST && u.spell === SPELL_DRAKE && u.castTick >= 0) {
        const s = (now - u.castTick) / 10;
        rCasts.push({ key: u.id * 100000 + u.castTick, village: u.village, feet: this.dirAt(u.p, new THREE.Vector3()), staff: this.d.callers.crystalOf(u.id), to: this.dirAt(u.castAt, new THREE.Vector3()), t: s, k: Math.min(1, Math.max(0, (s - DRAKE_SEND) / Math.max(0.1, ct - DRAKE_SEND))) });
      }
      for (const b of U.drakes) {
        const foe = b.foe ? U.byId(b.foe) : undefined;
        const breath = b.fireT >= 0 ? (now - b.fireT) / 10 : -1;
        out.push({
          id: b.id, village: b.village, at: this.dirAt(b.p, new THREE.Vector3()), to: new THREE.Vector3(b.h[0], b.h[1], b.h[2]).normalize(), foe: foe ? this.dirAt(foe.p, new THREE.Vector3()) : null, how: b.how,
          t: (now - b.t0) / 10, left: (b.until - now) / 10, struck: b.struck < 0 ? -1 : (now - b.struck) / 10, prey: b.prey, fire: breath * 10 < LAND.drake.fireTicks ? breath : -1, life: b.hp / LAND.drake.hp, hurt: b.hurt < 0 ? -1 : (now - b.hurt) / 10,
        });
      }
      this.drake.update(dt * this.fxRate, this.d.camera, rCasts, out, U.drakesDown.map((x) => x.id));
      this.drake.lights(fireSrc);
    }
    // The Starwyrm (step 300), from the Sky Stone's breaking on. (The rules keep only where it is: where it was is kept here.)
    {
      const out: WyrmNow[] = [], P = (p: readonly number[]): THREE.Vector3 => this.dirAt(p as [number, number, number], new THREE.Vector3());
      for (const w of U.wyrms) {
        let v = this.wyrmWas.get(w.id);
        if (!v) this.wyrmWas.set(w.id, (v = { tick, from: [...w.p], at: [...w.p], foe: w.foe }));
        if (v.tick !== tick) { v.from = v.at; v.at = [...w.p]; v.tick = tick; if (w.foe) v.foe = w.foe; }
        const foe = w.foe ? U.byId(w.foe) : undefined;
        out.push({ id: w.id, village: w.village, from: P(v.from), at: P(v.at), k: alpha, foe: foe ? P(foe.p) : null, rise: Math.min(1, 1 - (w.t0 - tick - alpha) / SKY_RULES.wyrm.hatchTicks), struck: w.struck < 0 ? -1 : (tick + alpha - w.struck) / 10, prey: v.foe });
      }
      for (const id of this.wyrmWas.keys()) if (!U.wyrms.some((w) => w.id === id)) this.wyrmWas.delete(id);
      this.wyrm.update(dt * this.fxRate, this.d.camera, out);
      this.wyrm.lights(fireSrc);
    }
    // War Fever (step 164): the beats and the cry, the rings where it lands, everyone it burns in.
    {
      const ct = SPELLS[SPELL_FEVER].castTicks / 10, now = tick + alpha;
      const wCasts: WarCast[] = [], wLands: WarLand[] = [], ones: WarOne[] = [], hits: WarHit[] = [];
      for (const u of U.list) {
        if (u.order === ORDER_CAST && u.spell === SPELL_FEVER && u.castTick >= 0) {
          const s = (now - u.castTick) / 10;
          wCasts.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()), t: s, k: Math.min(1, Math.max(0, (s - WAR_CRY) / Math.max(0.1, ct - WAR_CRY))) });
        }
        // (A blow one of them landed since the last frame.)
        if (u.hitT > this.warHitSeen && u.hitBy) { const by = U.byId(u.hitBy); if (by && by.feverT > tick && this.d.seen(u)) hits.push({ at: this.dirAt(u.p, new THREE.Vector3()), from: this.dirAt(by.p, new THREE.Vector3()) }); }
        if (u.feverT <= tick) {
          this.feveredFrom.delete(u.id);
          continue;
        }
        if (!this.feveredFrom.has(u.id)) this.feveredFrom.set(u.id, tick);
        if (u.inside || u.type === CALLER || (u.state !== ALIVE && u.state !== DOWN) || !this.d.seen(u) || U.hiddenFrom(u, this.d.viewer() % 4)) continue;
        const sw = u.swing >= 0 && u.role !== ROLE_EMBER ? (now - u.swing) / 10 : -1;
        ones.push({ id: u.id, feet: this.dirAt(u.p, new THREE.Vector3()), fwd: new THREE.Vector3(u.h[0], u.h[1], u.h[2]), t: (now - this.feveredFrom.get(u.id)!) / 10, left: (u.feverT - now) / 10, swing: sw < 0.6 ? sw : -1, armed: u.role === ROLE_SHIELD || u.role === ROLE_SHADE });
      }
      for (const id of this.feveredFrom.keys()) if (!U.byId(id)) this.feveredFrom.delete(id);
      for (const z of U.spells.zones) if (z.spell === SPELL_FEVER && !this.warLands.some((q) => q.id === z.id)) this.warLands.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), r: (z.r * R) / SPHERE_UNITS, t0: z.t0, tribe: z.village % 4 });
      // (Its drum and mask last longer than the rules keep it.)
      this.warLands = this.warLands.filter((q) => now >= q.t0 - 1 && now - q.t0 < 65);
      for (const q of this.warLands) wLands.push({ ...q, t: (now - q.t0) / 10 });
      this.warHitSeen = tick;
      this.war.update(dt * this.fxRate, this.d.camera, wCasts, wLands, ones, hits, fireSrc);
      if (this.war.blasts.length) this.bolts.others = [...this.war.blasts, ...this.bolts.others];
      if (this.spear.blasts.length) this.bolts.others = [...this.bolts.others, ...this.spear.blasts];
    }
    // Shadow Host (step 165): the pool of dark and the threads to it, the warriors rising, and any phantom's end.
    {
      const now = tick + alpha, me = this.d.viewer();
      const hCasts: HostCast[] = [], hLands: HostLand[] = [], ones: HostOne[] = [], gone: THREE.Vector3[] = [];
      for (const u of U.list) {
        if (u.order === ORDER_CAST && u.spell === SPELL_HOST && u.castTick >= 0) {
          const s = (now - u.castTick) / 10;
          hCasts.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()), t: s });
        }
        if (!u.phantomT || u.type === CALLER || u.state !== ALIVE || !this.d.seen(u)) continue;
        ones.push({ id: u.id, feet: this.dirAt(u.p, new THREE.Vector3()), face: new THREE.Vector3(u.h[0], u.h[1], u.h[2]), own: u.village === me, t: (now - (u.phantomT - LAND.host.ticks)) / 10, left: (u.phantomT - now) / 10 });
      }
      for (const z of U.spells.zones) if (z.spell === SPELL_HOST) hLands.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), t: (now - z.t0) / 10 });
      for (const p of U.pops) if (p.at > this.popSeen) gone.push(this.dirAt(p.p, new THREE.Vector3()));
      if (U.pops.length) this.popSeen = Math.max(this.popSeen, U.pops[U.pops.length - 1].at);
      this.host.update(dt * this.fxRate, this.d.camera, hCasts, hLands, ones, gone, fireSrc);
    }
    // Spirit Step (step 166): the pools, who drops through, their way under the ground, and their leap out (stepWorld.ts).
    {
      const ct = SPELLS[SPELL_STEP].castTicks / 10, now = tick + alpha, r = (LAND.step.takeCm / 100) * (SPHERE_UNITS / R);
      const scenes: StepScene[] = [], torn: StepJump[] = [], at = (p: readonly number[]): THREE.Vector3 => this.dirAt(p as [number, number, number], new THREE.Vector3());
      const facing = (u: { h: readonly number[] } | undefined, x: THREE.Vector3): THREE.Vector3 => { const n = x.clone().normalize(), f = u ? new THREE.Vector3(u.h[0], u.h[1], u.h[2]) : new THREE.Vector3(0, 1, 0); f.addScaledVector(n, -f.dot(n)); return f.lengthSq() < 1e-9 ? new THREE.Vector3(1, 0, 0) : f.normalize(); };
      this.stepping.clear();
      for (const u of U.list) {
        if (u.order !== ORDER_CAST || u.spell !== SPELL_STEP || u.castTick < 0) continue;
        const t = (now - u.castTick) / 10 - ct, ones: StepScene['ones'] = [];
        for (const q of U.list) {
          if (q.village !== u.village || q.role === ROLE_WANDERER || q.state !== ALIVE || q.inside || q.onTower) continue;
          if (Math.hypot(q.p[0] - u.p[0], q.p[1] - u.p[1], q.p[2] - u.p[2]) > r) continue;
          const b = bodyThrough(Math.min(-0.001, t), ownOf(q.id));
          ones.push({ id: q.id, a: at(q.p), b: null, now: null, figure: this.d.figure(q.id) });
          if (b.light > 0) this.stepping.set(q.id, b);
        }
        const from = at(u.p);
        scenes.push({ key: u.id, from, to: at(u.castAt), fwd: facing(u, from), t: Math.min(-0.001, t), ones });
      }
      const byId = new Map(U.jumps.length ? U.list.map((u) => [u.id, u] as const) : []);
      for (let i = U.jumps.length - 1; i >= 0; i--) { // (the newest first: one step of hers at a time)
        const j = U.jumps[i], t = Math.max(0, (now - j.at) / 10), far = j.spell === SPELL_GATHER;
        if (!j.who.length || t > (far ? GATHER_FLY + 1.35 : STEP_GONE)) continue;
        if (far) {
          const b: Stepping = { ...stepBody(t, GATHER_FLY), ember: true };
          for (const w of j.who) this.stepping.set(w.id, b);
          torn.push({ from: at(j.a), to: at(j.b), t, ways: j.who.map((w) => ({ a: at(w.a), b: at(w.b) })) });
          continue;
        }
        // (Whoever cast it goes with it: the same step as her cast's.)
        const her = j.who.map((w) => byId.get(w.id)).find((u) => u?.type === CALLER), from = at(j.who.find((w) => w.id === her?.id)?.a ?? j.a); // (j.a may be where she is now)
        for (const w of j.who) { const b = bodyThrough(t, ownOf(w.id)); if (b.light > 0 || b.y || !b.there) this.stepping.set(w.id, { ...b, leap: b.there > 0 && b.y !== 0 }); }
        if (scenes.some((q) => q.key === (her?.id ?? -j.at))) continue; // (she casts again already)
        scenes.push({ key: her?.id ?? -j.at, from, to: at(j.b), fwd: facing(her, from), t, ones: j.who.map((w) => { const u = byId.get(w.id), out = u && u.state === ALIVE && !u.inside; return { id: w.id, a: at(w.a), b: at(w.b), now: out ? at(u.p) : null, figure: this.d.figure(w.id) }; }) });
      }
      this.step.update(dt * this.fxRate, this.d.camera, scenes, fireSrc);
      setHollows([...this.step.hollows, ...this.host.hollows], this.step.ways);
      if (this.step.blasts.length) this.bolts.others = [...this.bolts.others, ...this.step.blasts];
      this.torn.update(dt * this.fxRate, this.d.camera, [], torn);
      // Last Gathering (step 167): her call, and the ring.
      const gCasts: GatherCast[] = [], G = U.gathering, gt = SPELLS[SPELL_GATHER].castTicks / 10;
      for (const u of U.list) if (u.order === ORDER_CAST && u.spell === SPELL_GATHER && u.castTick >= 0) {
        const t = (now - u.castTick) / 10;
        gCasts.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), t, k: Math.min(1, t / gt) });
      }
      const on = !!G && (G.winner === -1 || now - G.ended < 60);
      this.gather.update(dt * this.fxRate, this.d.camera, gCasts, on ? { id: G.t0, at: this.dirAt(G.at, new THREE.Vector3()), r: G.ringCm / 100, t: (now - G.t0) / 10, ended: G.winner === -1 ? -1 : (now - G.ended) / 10, wear: Math.min(1, Math.max(0, (now - G.t0 - LAND.gather.fightTicks) / 30)) } : null, fireSrc);
      if (this.gather.blasts.length) this.bolts.others = [...this.bolts.others, ...this.gather.blasts];
      this.mountain.shake = Math.max(this.mountain.shake, this.gather.shake); // (one shake for the picture)
    }
    // Whirlwinds: the storm, the dancer in it and all it carries (windWorld.ts).
    const tw: WindNow[] = U.winds.map((w) => ({
      id: w.id,
      at: this.dirAt(w.p, new THREE.Vector3()),
      dir: new THREE.Vector3(w.dir[0], w.dir[1], w.dir[2]).normalize(),
      s: Units.windStrength(w, tick) / 1000,
      t: (tick + alpha - w.t0) / 10,
      left: (w.until - tick - alpha) / 10,
      last: (w.until - w.t0) / 10,
    }));
    const gales: WindCast[] = [], tornHomes: WindHurt[] = [];
    for (const u of U.list) {
      if (u.order === ORDER_CAST && u.spell === SPELL_WIND && u.castTick >= 0) gales.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), to: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10, lands: SPELLS[SPELL_WIND].castTicks / 10 });
    }
    if (tw.length) for (const h of U.struckB) {
      if (h.how !== 'spell' || h.at <= this.tornAt) continue;
      const b = this.d.world.buildings.byId(h.b);
      if (b) tornHomes.push({ at: this.dirAt(U.info(b).c, new THREE.Vector3()), stone: b.type === 2 });
    }
    this.tornAt = tick;
    this.wind.update(dt * this.fxRate, this.d.camera, tw, gales, tornHomes, tw.length ? this.blown() : [], fireSrc);
    if (this.wind.blasts.length) this.bolts.others = [...this.bolts.others, ...this.wind.blasts];
    // Spirit Ward (step 30): the shimmer from her staff, the landing ring, each warded one's bubble, hits on them.
    const wards: WardNow[] = [], wCasts: WardCast[] = [], hits: WardHit[] = [];
    for (const u of U.list) {
      if (u.wardT > tick && u.state !== DEAD && u.state !== DROWNED && !u.inside)
        wards.push({ id: u.id, feet: this.dirAt(u.p, new THREE.Vector3()), t: (tick + alpha - (u.wardT - LAND.ward.ticks)) / 10, left: (u.wardT - tick - alpha) / 10, tribe: u.village % 4, down: u.state !== ALIVE });
      if (u.order === ORDER_CAST && u.spell === SPELL_WARD && u.castTick >= 0)
        wCasts.push({ key: u.id * 100000 + u.castTick, staff: this.d.callers.crystalOf(u.id), at: this.dirAt(u.castAt, new THREE.Vector3()), k: Math.min(1, Math.max(0, (tick + alpha - u.castTick) / SPELLS[SPELL_WARD].castTicks)), tribe: u.village % 4, feet: this.dirAt(u.p, new THREE.Vector3()) });
    }
    for (const h of U.wardHits) {
      if (this.wardSeen.has(h)) continue;
      this.wardSeen.add(h);
      const f = this.dirAt(h.from, new THREE.Vector3());
      hits.push({ id: h.id, from: f.addScaledVector(f.clone().normalize(), 1), spell: h.spell });
    }
    const rings: WardRing[] = [];
    for (const z of U.spells.zones) if (z.spell === SPELL_WARD) rings.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), r: LAND.ward.radiusCm / 100, t: (tick + alpha - z.t0) / 10, last: (z.until - z.t0) / 10, tribe: z.village % 4 });
    this.ward.update(dt * this.fxRate, this.d.camera, wards, wCasts, rings, hits, fireSrc);
    if (this.ward.blasts.length) this.bolts.others = [...this.ward.blasts, ...this.bolts.others];
    // Fire Mountain (step 31): cracks from her palm as she casts; the mountain rising, erupting; its lava bombs.
    const mCasts: MountainCast[] = [];
    for (const u of U.list)
      if (u.order === ORDER_CAST && u.spell === SPELL_MOUNTAIN && u.castTick >= 0)
        mCasts.push({ key: u.id * 100000 + u.castTick, palm: this.d.callers.mountainHand(u.id), at: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10, last: SPELLS[SPELL_MOUNTAIN].castTicks / 10 });
    const mounts: MountainNow[] = U.spells.eruptions.map((e) => ({
      id: e.id,
      at: this.dirAt(e.at, new THREE.Vector3()),
      t: (tick + alpha - (e.heave - LAND.mountain.heaveTick)) / 10,
      erupt: e.t0 >= 0 ? (tick + alpha - e.t0) / 10 : -1,
      last: (LAND.lava.pourTicks * e.pct) / 1000,
    }));
    const mBombs: MountainBomb[] = U.spells.bombs.map((b) => ({ id: b.id, from: this.dirAt(b.from, new THREE.Vector3()), to: this.dirAt(b.at, new THREE.Vector3()), k: Math.min(1, Math.max(0, (tick + alpha - b.t0) / Math.max(1, b.lands - b.t0))), fly: (b.lands - b.t0) / 10 }));
    // Earthshake (step 32): dust at her staff's slam; the waves, cracks and rifts; buildings shedding thatch.
    const qCasts: QuakeCast[] = [];
    for (const u of U.list)
      if (u.order === ORDER_CAST && u.spell === SPELL_QUAKE && u.castTick >= 0)
        qCasts.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), at: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10 });
    const LQ = LAND.quake;
    const qNow: QuakeNow[] = U.spells.quakes.map((q) => {
      const arms: THREE.Vector3[][] = [];
      for (let a = 0; a < q.arms.length; a++) {
        const end = a + 1 < q.arms.length ? q.arms[a + 1] : q.rift.length;
        const arm: THREE.Vector3[] = [];
        for (let i = q.arms[a]; i < end; i++) arm.push(this.pointAt(q.rift[i], new THREE.Vector3()));
        arms.push(arm);
      }
      return { id: q.id, at: this.dirAt(q.at, new THREE.Vector3()), t: (tick + alpha - q.t0) / 10, last: LQ.ticks / 10, riftAt: LQ.riftTick / 10, arms, r: (LQ.radiusCm * q.pct) / 10000, wave: LQ.waveTicks / 10 };
    });
    const near = (at: THREE.Vector3, r: number): QuakeBuilding[] => {
      const out: QuakeBuilding[] = [];
      for (const b of this.d.world.buildings.list) {
        if (b.state === DESTROYED) continue;
        const p = this.dirAt(U.info(b).c, new THREE.Vector3());
        if (p.distanceTo(at) < r) out.push({ at: p, thatch: b.type === HUT });
      }
      return out;
    };
    this.quake.update(dt * this.fxRate, this.d.camera, qCasts, qNow, near, fireSrc);
    // (After the Earthshake's, which clears the list of swells both write to.)
    this.mountain.update(dt * this.fxRate, this.d.camera, mCasts, mounts, mBombs, fireSrc, dt);
    // Step 258: the light of the dead (after the quake, which clears the list of what blows the grass).
    budget.measure('The dead', () => {
      const me = this.d.viewer(), left = U.callerReturn(me), circle = left >= 0 ? U.circleCentreOf(me) : null;
      this.awaitedFrom = left < 0 ? 0 : Math.max(this.awaitedFrom, left);
      this.passing.update(dt * this.fxRate, this.d.camera, this.d.leaving?.() ?? [], circle && left > 0 ? { at: this.dirAt(circle, new THREE.Vector3()), tribe: me, k: 1 - left / this.awaitedFrom } : null, fireSrc);
    });
    // Level Ground: the light from her staff, the rolling swells, the hanging stones, the pattern after.
    const LV = LAND.level;
    const lNow: LevelNow[] = [];
    for (const m of U.spells.morphs)
      if (m.spell === SPELL_LEVEL) lNow.push({ id: m.id, at: this.dirAt(m.at, new THREE.Vector3()), t: (tick + alpha - m.t0) / 10, last: m.end / 10, r: LV.radiusCm / 100, outer: (LV.radiusCm + LV.edgeCm) / 100, home: near(this.dirAt(m.at, new THREE.Vector3()), (LV.radiusCm + LV.edgeCm) / 100 + 3).length > 0 });
    const lCasts: LevelCast[] = [];
    for (const u of U.list) {
      if (u.type !== CALLER || u.order !== ORDER_CAST || u.spell !== SPELL_LEVEL || u.castTick < 0) continue;
      const foot = this.d.callers.levelStaff(u.id), stone = this.d.callers.crystalOf(u.id);
      if (foot && stone) lCasts.push({ id: u.id, stone, foot, to: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10, cue: SPELLS[SPELL_LEVEL].castTicks / 10, r: LV.radiusCm / 100, outer: (LV.radiusCm + LV.edgeCm) / 100 });
    }
    this.level.update(dt * this.fxRate, this.d.camera, lNow, lCasts, fireSrc);
    // Rising Path: the crack of light, the slabs, the water off them, the signs after.
    const rNow: RiseNow[] = [];
    for (let i = U.spells.ramps.length - 1; i >= 0 && rNow.length < 6; i--) {
      const q = U.spells.ramps[i], t = (tick + alpha - q.t0) / 10;
      if (t > 60) break;
      rNow.push({ id: q.id, a: new THREE.Vector3(...q.a), b: new THREE.Vector3(...q.b), ha: q.ha / 100, hb: q.hb / 100, t });
    }
    const rCasts: RiseCast[] = [];
    for (const u of U.list) {
      if (u.type !== CALLER || u.order !== ORDER_CAST || u.spell !== SPELL_BRIDGE || u.castTick < 0) continue;
      const foot = this.d.callers.riseStaff(u.id), stone = this.d.callers.crystalOf(u.id);
      if (foot && stone) rCasts.push({ id: u.id, stone, foot, to: this.dirAt(u.castAt, new THREE.Vector3()), t: (tick + alpha - u.castTick) / 10, cue: SPELLS[SPELL_BRIDGE].castTicks / 10 });
    }
    this.rise.cam.copy(this.d.camera.position);
    this.rise.update(dt * this.fxRate, this.d.camera, rNow, rCasts, fireSrc);
    // (Its slam is felt as a bolt's thump is.)
    this.bolts.shake = Math.max(this.bolts.shake, this.rise.shake);
    this.rise.shake = 0;
    // Wasting Fever (step 59): the cloud blown from her palm (after the blow, FEVER_BLOW s into the cast), the cloud
    // hanging over the target while the rules have it, and the sick coughing.
    const fFlights: FeverFlight[] = [];
    const ct = SPELLS[SPELL_SICK].castTicks;
    for (const u of U.list) {
      if (u.order !== ORDER_CAST || u.spell !== SPELL_SICK || u.castTick < 0) continue;
      const s = (tick + alpha - u.castTick) / 10;
      if (s < 0.3) continue;
      fFlights.push({ key: u.id * 100000 + u.castTick, palm: this.d.callers.feverHand(u.id), to: this.dirAt(u.castAt, new THREE.Vector3()), k: Math.min(1, (s - FEVER_BLOW) / Math.max(0.1, ct / 10 - FEVER_BLOW)) }); // (below 0: still in her hand)
    }
    const fClouds: FeverCloud[] = [];
    for (const z of U.spells.zones)
      if (z.spell === SPELL_SICK) fClouds.push({ id: z.id, at: this.dirAt(z.at, new THREE.Vector3()), r: (z.r * R) / SPHERE_UNITS, t: (tick + alpha - z.t0) / 10, left: (z.until - tick - alpha) / 10 });
    const fSick: FeverSick[] = [];
    for (const u of U.list) {
      if (u.sickT <= tick || u.state !== ALIVE || u.inside) continue;
      const head = this.dirAt(u.p, new THREE.Vector3());
      const up = head.clone().normalize();
      head.addScaledVector(up, 1.55);
      const face = new THREE.Vector3(u.h[0], u.h[1], u.h[2]);
      face.addScaledVector(up, -face.dot(up));
      if (face.lengthSq() < 1e-6) face.set(0, 1, 0).cross(up);
      fSick.push({ id: u.id, head, face: face.normalize(), pow: u.sickPow / 100, cough: coughAt(tick + alpha, u.id) });
    }
    const headOf = (id: number): THREE.Vector3 | null => { const u = U.list.find((x) => x.id === id); if (!u || u.state !== ALIVE || u.inside) return null; const h = this.dirAt(u.p, new THREE.Vector3()); return h.addScaledVector(h.clone().normalize(), 1.55); };
    this.fever.update(dt * this.fxRate, this.d.camera, fFlights, fClouds, fSick, fireSrc, headOf);
    setBlights(this.fever.blights);
    if (this.fever.blasts.length) this.bolts.others = [...this.fever.blasts, ...this.bolts.others];
    // Sea's Hunger: the shape under the turf, the jaws, the land going down, the whirlpool (hungerWorld.ts).
    const HG = LAND.hunger;
    const hNow: HungerNow[] = [];
    for (const m of U.spells.morphs)
      if (m.spell === SPELL_HUNGER) hNow.push({ id: m.id, at: this.dirAt(m.at, new THREE.Vector3()), r: (HG.radiusCm * m.pct) / 10000, t: (tick + alpha - m.t0) / 10 });
    const hCasts: HungerCast[] = [];
    for (const u of U.list) {
      if (u.type !== CALLER || u.order !== ORDER_CAST || u.spell !== SPELL_HUNGER || u.castTick < 0) continue;
      const stone = this.d.callers.crystalOf(u.id);
      if (stone) hCasts.push({ key: u.id * 100000 + u.castTick, feet: this.dirAt(u.p, new THREE.Vector3()), stone, to: this.dirAt(u.castAt, new THREE.Vector3()), r: HG.radiusCm / 100, t: (tick + alpha - u.castTick) / 10 });
    }
    this.hunger.update(dt * this.fxRate, this.d.camera, hNow, hCasts, (at, r) => near(at, r).map((h) => h.at), fireSrc);
    this.bolts.shake = Math.max(this.bolts.shake, this.hunger.shake);
    this.hunger.shake = 0;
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
    // The ring of motes at the target, thickening as the cast builds (not for Sky Spear: its storm knot is the warning; nor Level Ground: the turf itself stirs).
    if (u.spell === SPELL_SPEAR || u.spell === SPELL_EMBERS || u.spell === SPELL_LEVEL) return;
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
    // (Level Ground: its own calm mist and dust, levelFx.ts.)
    if (m.spell === SPELL_LEVEL) return;
    if (m.spell === SPELL_HUNGER) {
      // (Sea's Hunger's own: hungerWorld.ts.)
      return;
    }
    // (Rising Path's own: riseFx.ts.)
    if (m.spell === SPELL_BRIDGE) return;
    // A few moving points a frame (the busiest spells about 25 puffs a second).
    const tries = Math.min(12, Math.ceil(dt * 60));
    for (let k = 0; k < tries; k++) {
      const i = Math.floor(Math.random() * m.pts.length);
      if (t < m.delay[i] || t > m.delay[i] + m.dur[i]) continue;
      const rise = m.h1[i] > m.h0[i];
      const at = this.pointAt(m.pts[i], this.w, 0.1);
      const h = (m.h0[i] + ((m.h1[i] - m.h0[i]) * (t - m.delay[i])) / m.dur[i]) / 100;
      if (Math.random() > 0.45) continue;
      if (m.spell === SPELL_QUAKE || m.spell === SPELL_MOUNTAIN) continue; // (They have their own dust: quakeFx.ts, mountainFx.ts.)
      if (m.spell === SPELL_MIRE) {
        fire.puffs(at, 1, 0.5, 0.3, 1.2, MUD0, MUD1, 0.15, 0.25);
      } else if (!rise) {
        // Sinking: dark grit falling in, and (round the rim) a little dust.
        fire.puffs(at, 1, 0.6, 0.35, 1.6, GRIT0, GRIT1, -0.3, 0.2);
      } else if (h < 0.3 && m.h0[i] < 0) {
        fire.puffs(at, 2, 0.5, 0.3, 1.2, SPRAY0, SPRAY1, 0.2, 1.4);
      } else {
        fire.puffs(at, 1, 0.7, m.spell === SPELL_MOUNTAIN ? 0.8 : 0.45, 2.2, DUST0, DUST1, 0.35, 0.8);
      }
    }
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
      if (u.order !== ORDER_ACT || u.act !== DO_PRAY || !u.acting || (u.type !== KIN && u.actId >= HALL_RULES.actId)) continue;
      if (Math.random() > 0.08) continue;
      // Step 62: Kin praying at a Watcher Head send their motes to its eyes.
      const head = u.actId >= HEAD_RULES.idBase ? W.units.heads.byActId(u.actId) ?? W.units.springs.byActId(u.actId) : undefined;
      const key = head ? -1 - u.actId : u.village;
      let to = totems.get(key);
      if (to === undefined) {
        const tp = head ? head.p : W.units.totemOf(u.village);
        to = tp ? this.dirAt(tp, new THREE.Vector3()).clone() : null;
        totems.set(key, to);
      }
      if (!to) continue;
      const from = this.dirAt(u.p, this.v).clone();
      const up = from.clone().normalize();
      from.addScaledVector(up, 1.0);
      const top = to.clone().addScaledVector(to.clone().normalize(), head ? 3.3 : 2.6);
      const life = 2.4;
      const vel = top.sub(from).divideScalar(life).addScaledVector(up, 0.25);
      fx.spawn(from, vel, life, 0.05, 0.01, SPIRIT.clone().multiplyScalar(0.7), 0, 0);
    }
    // Step 247 (Elliott): spirit drifts from a Campfire with people at it to the homes it lights, more the fuller it is.
    for (const h of W.units.hearths.values()) {
      if (!h.folk || !h.homes.length || Math.random() > 0.12 + h.folk * 0.04) continue;
      const home = W.units.building(h.homes[Math.floor(Math.random() * h.homes.length)]);
      if (home) this.drift(h.centre, W.units.info(home).c, SPIRIT, 1.2, 2.6);
    }
    for (const t of this.threads) if (Math.random() < 0.8) this.drift(t.from, t.to, t.food ? THREAD_FOOD : SPIRIT, 1.4, 1.6);
  }
  /** Step 247: while a home is placed: from the Storehouse and the Campfire it would use to its plot (sphere points). */
  threads: { from: readonly number[]; to: readonly number[]; food: boolean }[] = [];

  /** A mote that rises and glides over the ground from one place to another. */
  private drift(a: readonly number[], b: readonly number[], colour: THREE.Color, h0: number, h1: number): void {
    const from = this.dirAt(a, new THREE.Vector3()), to = this.dirAt(b, new THREE.Vector3()), up = from.clone().normalize();
    from.addScaledVector(up, h0 + Math.random() * 0.5);
    to.addScaledVector(to.clone().normalize(), h1);
    const far = from.distanceTo(to), life = Math.max(1.6, far / 7), g = 0.3 + far / 30;
    // (Thrown up and falling back: it clears the ground's curve on the way.)
    const vel = to.sub(from).divideScalar(life).addScaledVector(up, (g * life) / 2 / Math.max(1, life / 3));
    this.d.callers.fx.spawn(from, vel, life, 0.06, 0.012, colour.clone().multiplyScalar(0.75), 0, -g / Math.max(1, life / 3));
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
        if (Math.random() < 0.06) this.mountain.vapour(this.v);
      }
      // Step 31: steam and thin smoke off the rivers as their edges cool.
      const steams = Math.min(3, Math.ceil(dt * 14));
      for (let k = 0; k < steams; k++) {
        const p = act[Math.floor(Math.random() * act.length)];
        const h = L.heat[p] / LAND.lava.heat;
        if (h < 0.15 || h > 0.75 || Math.random() > 0.6) continue;
        this.mountain.vapour(this.pointAt(p, this.v, 0.4));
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
      // (While it erupts its column is mountainFx.ts's; this is what the crater breathes out after it.)
      const late = Math.min(1, Math.max(0, (c.t - 24) / 8));
      if (Math.random() < dt * 4 * k * late) this.mountain.vapour(c.at.clone().addScaledVector(up, 1.5), 2.2);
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
