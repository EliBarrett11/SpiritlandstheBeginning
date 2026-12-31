/**
 * Step 7b: units on the planet. Only the Kin exist so far. Pure integer rules at the 10 Hz clock.
 * Step 7b2: village life (idle Kin stand, stroll to places and talk in pairs and groups, inside their own village's
 * friendly area), the jog for every order and task, and calmer steering.
 *
 * Positions are integer points on the sphere of radius SPHERE_UNITS (about 1,722 units per metre; the ground's height
 * is not part of a unit's position: the renderer puts it on the drawn ground). A unit moves in the tangent plane and
 * is put back on the sphere with an integer square root. Headings are tangent vectors of length Q.
 *
 * Steering (each tick, in index order):
 *  - a wish: towards the unit's target (slowing in the last metre) or nothing when standing;
 *  - pushed aside by nearby units (a unit carrying a load pushes others harder and is pushed less, so people step
 *    aside for a carrier) and by trees, boulders and Hut walls (circles); two walkers meeting each keep to their right;
 *  - the wish is smoothed over a few ticks (no flip-flopping when two Kin meet), the heading turns towards it by at
 *    most TURN a tick, the speed changes by at most ACCEL a tick, and a sharp turn slows the unit down;
 *  - uphill is slower, from the integer slope between grid points along the heading;
 *  - it never steps onto water (below WATER_CM); a Kin living its village life never leaves the friendly area;
 *  - a standing Kin pressed by a crowd for a few ticks steps aside slowly, without turning (no jitter in place).
 * After everyone has moved, overlaps are pushed apart (twice), so no two bodies and no body and obstacle overlap.
 *
 * Village life (ORDER_WANDER, step 7b2). Each village keeps about 22 % of its Kin strolling, 40 % talking and the rest
 * standing: when a Kin's current thing ends it picks the one its village is shortest of.
 *  - Standing: 5-30 s (the renderer adds looking round and shifting weight).
 *  - Strolling: to a place (the village centre, the Campfire spot, a Hut door, the tree line, a shore), at least 8 m
 *    away, then a pause there. Only inside the friendly area: the village and 10 m round it, on dry ground well clear
 *    of the water line (no water within a grid cell) and of cliff edges (no step of over 1.5 m to a neighbouring
 *    point), joined to the centre. Enemy villages are far outside it.
 *  - Talking: a Kin joins a group with room within 10 m, or gathers 1-4 standing Kin within 8 m. The group stands in
 *    a loose ring facing its centre, 1.3-1.4 m apart; each member stays 10-40 s; the group picks who speaks in turns
 *    of 2-6 s. Two strollers passing head-on sometimes stop for a short chat.
 *
 * Lookups: every grid point of the cube (shared edge and corner points counted once) has an id, its sphere position
 * and its 8 neighbours. A unit keeps the id of its nearest point (found by walking downhill in distance from the last
 * one). Units are bucketed by that id each tick; points are about 3 m apart, so everyone within 3 m of a unit is in its
 * point's 3 x 3 neighbourhood. Obstacles are registered on every point near them, so a unit checks only its own point.
 */
import { SKY_NIGHT, SKY_STORM } from './skyKinds';
import { STORM_CHAIN, strengthOn } from './spellNature';
import type { Weather } from './weather';
import { cubePos, FACES, foldCell, foldPoint, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { FACE_POINTS, GRID_N, MATCH_SCALE, PLANET_RADIUS_M } from './planetConstants';
import { Rng } from './rng';
import { VILLAGE_DIAMETER_M, type Terrain } from './terrain';
import { CANE, CROWN, FERN, MANGROVE, PADDLE, PALM, SNAG, THORN, treeSpot, TREE_RULES, TREE_VARIANTS, type TreeList } from './trees';
import { GREENWILD, SUNSCAR } from './planetSettings';
import { DESERT_RULES, desertPoints } from './desert';
import { JUNGLE_RULES, junglePoints } from './jungle';
import { SAVANNA_RULES, savannaMarks, savannaPoints } from './savanna';
import { snowPoints, TUNDRA_RULES } from './tundra';
import { MIRE_RULES, mirePoints } from './mire';
import { STONE_RULES, stonePoints } from './highlands';
import { SHORE_RULES, shorePoints } from './shore';
import { ASH_RULES, ventPoints } from './ash';
import { markLeviathan } from './shoreMarks';
import { landmarkSpots } from './ease';
import { KIND_FOREST, KIND_NEEDLE, type BoulderList } from './boulders';
import { isLookout, isManned, isStore, STORE_HALF_CM, STORE_TOWER, BUILDING_RULES, byJoin, foldSpot, typeCells, CAMPFIRE, CIRCLE, DAMAGED, DESTROYED, FACING_DIRS, FINISHED, HEALTH_FULL, HUT, PLOT, PROGRESS_FULL, SIZE_LARGE, nearestFacing, type Building, type Buildings, type PlaceResult } from './buildings';
import { CLOCK, DayClock, hash32, inWindow } from './dayClock';
import { CAMPFIRE_LAYOUT, CIRCLE_LAYOUT, campfireSeats, circleStones, polarCm } from './gathering';
import { BUILD, COMBAT, COMBAT2, EASE, ECONOMY, FOOD, FORMATION, HERD, HOME_WAR, PATHING, START, TRADE, WAR, WEB } from './economy';
import { CARRY_WOOD, Food, HEAP_ID, linkKey, type Grove, type Heap, type Plant, type Route, type Trail } from './food';
import { BERRIES, FISHING, makeWeb } from './web';
import { SPRING_ID, SPRING_RULES, springActId, Springs } from './springs';
import { queueMaxOf, ringSpot } from './lodgeLine';
import { PathFinder, type Search } from './paths';
import { T_FULL, T_GONE, Woods } from './wood';
import { isLandSpell, LAND, MAGIC, MANA, SPELL_BOLT, SPELL_SWARM, SPELL_WIND, SPELL_FEATHER, SPELL_GATE, SPELL_DRAKE, SPELL_STEP, SPELL_GATHER, SPELL_BIND, SPELL_CALL, SPELL_COUNT, SPELL_FEVER, SPELL_HAVEN, SPELL_HOST, SPELL_MEND, SPELL_MOUNTAIN, SPELL_MIRROR, SPELL_SICK, SPELL_TRANCE, SPELL_SWIFT, SPELL_VEIL, SPELL_WARD, SPELLS, spellSpan, smooth1000, Spells, type ManaCounts, type ManaTaker } from './spells';
import { WOODPILE, isKinBuilt, isKinMade, isLodge, maxBuildersOf, LODGE_SHIELD, TOWER, DOCK, BALLOON_HUT, STOREHOUSE } from './buildings';
import { ERRAND_FIRE, ERRAND_MARK, ERRAND_STEAL, SCOUT, secretOf, SPY, type Mark, type Secret } from './scouting';
import { EXPLORE, Survey } from './explore';
import { HEAD_RULES, Heads, type HeadGift } from './heads';
import { HALL_RULES, hallChecksum, isBlessed, newHall, type Hall } from './hall';
import { newSkyStone, SKY_RULES, skyChecksum, skyStep, type SkyStone, type Wyrm } from './skystone';
import { BLOWHOLES, blowsAt, type BlowholeList } from './blowholes';
import { HOTSPRINGS, geyserBlows, type Geyser } from './hotsprings';
import { RIVERS } from './rivers';
import { BALLOON, BOAT, THEN_ASHORE, THEN_LAND, THEN_LAUNCH, THEN_NONE, VESSEL, Vessels, type Vessel } from './vessels';

const N = GRID_N;
const R = SPHERE_UNITS;
/** Sphere units from centimetres (floor). */
/** Step 45: the fighter grid's cell, and the margin a search adds for anyone who moved since the grid was filled. */
const FGRID_CM = 1200, FGRID_PAD_CM = 600;
const fKey = (x: number, y: number, z: number): number => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
export const unitsFromCm = (cm: number): number => Math.floor((cm * R) / (PLANET_RADIUS_M * 100));
/** Step 83: how close an enemy must be to see someone in jungle undergrowth (sphere units). */
const HIDE_U = Math.floor((JUNGLE_RULES.hideM * 100 * R) / (PLANET_RADIUS_M * 100));
/** Step 152: a Truthsinger's chant reach. */
const CHANT_U = Math.floor((COMBAT.chantCm * R) / (PLANET_RADIUS_M * 100));
/** Step 90: the same for the Mirefen's reeds and mist. */
const MIRE_HIDE_U = Math.floor((MIRE_RULES.hideM * 100 * R) / (PLANET_RADIUS_M * 100));
/** Sphere units from millimetres (floor). */
export const unitsFromMm = (mm: number): number => Math.floor((mm * R) / (PLANET_RADIUS_M * 1000));

export const KIN = 0;
/** Step 7d: the Spiritcaller (one per tribe; no village life; walks to orders, runs on long ones). */
export const CALLER = 1;
export const UNIT_TYPE_NAMES = ['Kin'] as const;

/** Step 7e: what a Kin was trained as (looks, props and clips only; no combat rules yet). The Wanderer has no tribe. */
export const ROLE_KIN = 0;
export const ROLE_SHIELD = 1;
export const ROLE_EMBER = 2;
export const ROLE_SINGER = 3;
export const ROLE_SHADE = 4;
export const ROLE_WANDERER = 5;
/** Step 209: nobody of a wild band stands or sits this near the middle of its camp (cm): the fire's place. */
export const WILD_FIRE_CM = 130;
/** Step 209: the steepest ground a camp may lie on, between any of the grid's points round it (cm a metre: 20 degrees). */
export const WILD_STEEP_CM = 36;
export const ROLE_NAMES = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade', 'Wanderer'] as const;

/** What a unit's body is doing (the renderer picks clips from this, the speed and `carrying`). */
export const IDLE = 0;
export const WALKING = 1;
export const RUNNING = 2;
export const ACTION_NAMES = ['idle', 'walking', 'running'] as const;

/** What a unit is told to do. ORDER_WANDER is village life; ORDER_TASK a trip with a purpose (back to life after). */
export const ORDER_NONE = 0;
export const ORDER_MOVE = 1;
export const ORDER_WANDER = 2;
export const ORDER_TASK = 3;
/** Step 7c: a debug action (walk to a place, then do the thing there until the next order). */
export const ORDER_ACT = 4;
/** Step 9a: a Chop order (to a tree, cutting, carrying logs to the woodpile, on to the next tree). */
export const ORDER_CHOP = 5;
/** Step 9b: building a Hut (a plot or a growing Hut): fell its trees, level, fetch wood, build. */
export const ORDER_BUILD = 6;
/** Step 9b: carrying a cancelled site's wood back to the woodpile. */
export const ORDER_HAUL = 7;
/** Step 10b: going to a lodge, waiting in its line or training inside (u.lodge). */
export const ORDER_TRAIN = 8;
/** Step 10b, warriors: attack a dummy (u.dummy), attack-move (to u.target, stopping for any dummy in range), guard a spot (u.guard). */
export const ORDER_ATTACK = 9;
export const ORDER_AMOVE = 10;
export const ORDER_GUARD = 11;
/** Step 12a: a Spiritcaller casting a spell (walking into range, then casting). */
export const ORDER_CAST = 12;
/** Step 130: sent inside a Hut (u.stay): walking to its door, then in there until told to come out. */
export const ORDER_STAY = 13;
/** Step 144: gathering food: to a grove, picking a basket, carrying it to a Storehouse, and back. */
export const ORDER_GATHER = 14;
/** A trader on its route between two Storehouses. */
export const ORDER_TRADE = 15;
export const ORDER_NAMES = ['none', 'move', 'village life', 'task', 'act', 'chop', 'build', 'haul', 'train', 'attack', 'attack-move', 'guard', 'cast', 'inside', 'gather', 'trade'] as const;
/** Step 10b: a trained warrior (Shieldbearer, Emberthrower, Truthsinger or Shade; not the debug Wanderer). */
export const isWarrior = (u: { role: number }): boolean => u.role >= ROLE_SHIELD && u.role <= ROLE_SHADE;
/** Step 10b: an idle warrior's drill: standing, practising, sitting (at night). */
export const DRILL_NONE = 0;
export const DRILL_PRACTICE = 1;
export const DRILL_SIT = 2;
/** Step 10b: dummy kinds (debug): a straw dummy, a Kin-dummy (drawn as a Kin; a chant seats it). */
export const DUMMY_STRAW = 0;
export const DUMMY_KIN = 1;
/** Step 10b: what last hit a dummy. */
export const HIT_MELEE = 1;
export const HIT_FIRE = 2;
/** Step 10b: a practice dummy (no health: it never falls). */
export interface Dummy {
  readonly id: number;
  readonly kind: number;
  readonly p: V;
  point: number;
  /** The tick the last blow landed (-1 none) and what it was (HIT_*); fireballs char it (0..WAR.charMax). */
  hit: number;
  hitKind: number;
  char: number;
  /** Seated by a chant until this tick (Kin-dummies). */
  sitUntil: number;
}
/** Step 10b: a lodge's line: the Kin (ids, the first one is inside or going in), its training, the rally point. */
export interface LodgeQueue {
  readonly lodge: number;
  readonly ids: number[];
  /** Step 135: the milli-mana the one inside needs and has had so far, and whether the lodge is switched off (it takes no mana). */
  need: number;
  got: number;
  off: boolean;
  rally: V | null;
  /** Warriors it has trained (each takes the next place in the yard or at the rally point). */
  made: number;
  /** Step 102: it calls the next idle Kin itself until this is switched off. */
  repeat: boolean;
}
/** Step 9a: a Chop order's job: to a tree's place, cutting, carrying a log to the woodpile, to a log on the ground. */
export const JOB_NONE = 0;
export const JOB_TREE = 1;
export const JOB_CUT = 2;
export const JOB_PILE = 3;
export const JOB_GROUND = 4;
/** Step 9b: builders' jobs. To a work place (levelling or building), levelling, building, to the woodpile for a log, a log to the site, waiting. */
export const JOB_LEVEL = 5;
export const JOB_WORK = 6;
export const JOB_FETCH = 7;
export const JOB_BRING = 8;
export const JOB_WAIT = 9;
/** Step 144: gathering: to a plant and picking there, a basket to the Storehouse (JOB_WAIT: nothing to pick just now). */
export const JOB_PICK = 10;
export const JOB_STORE = 11;
/** Step 146: hunting: to the animal, and striking it down. */
export const JOB_HUNT = 12;
export const JOB_NAMES = ['none', 'to tree', 'cutting', 'to woodpile', 'to log', 'levelling', 'building', 'fetching wood', 'bringing wood', 'waiting', 'picking', 'to Storehouse', 'hunting'] as const;
/** Step 9a: an order waiting in a unit's queue (Shift). Step 102: any other order too (the command, for this one unit). */
export type QueuedOrder =
  | { readonly kind: 'move'; readonly target: readonly [number, number, number] }
  | { readonly kind: 'chop'; readonly tree: number }
  | { readonly kind: 'order'; readonly cmd: UnitCommand };
/** Step 102: the orders that wait their turn when given with Shift (moves and chops did already). */
const LINE_UP: ReadonlySet<string> = new Set(['build', 'sendHome', 'attack', 'attackMove', 'guard', 'patrol', 'postTower', 'trainAt', 'pray', 'worship', 'crack', 'repair', 'craft', 'board', 'gather', 'lookout', 'steal']);
/** Step 176: the orders someone lying on the ground remembers and carries out once up. */
const WHEN_UP: ReadonlySet<string> = new Set([...LINE_UP, 'moveUnits', 'chop', 'stop', 'enterHut', 'holdGround', 'chant', 'cast', 'autoScout']);
/** Step 186: the commands (tests and workshops) that reach a Spiritcaller even in the middle of a cast. */
const MID_CAST: ReadonlySet<string> = new Set(['warp', 'heal', 'despawn', 'toggleCarry']);

/** Step 7c: what a unit is doing to its body. */
export const ALIVE = 0;
/** Thrown by a blast: flying to where the rules say it lands. */
export const FLYING = 1;
/** On the ground after a fall, getting up when stateT runs out. */
export const DOWN = 2;
/** Dead on the ground (gone after UNIT_RULES.deadTicks). */
export const DEAD = 3;
/** Drowned in deep water (gone after UNIT_RULES.drownTicks; no body). */
export const DROWNED = 4;
/** Step 176: on its feet, or thrown or knocked down and soon up again. */
export const inFight = (u: { readonly state: number }): boolean => u.state === ALIVE || u.state === FLYING || u.state === DOWN;
export const STATE_NAMES = ['alive', 'flying', 'down', 'dead', 'drowned'] as const;

/** Step 7c, debug actions (ORDER_ACT). */
export const DO_NONE = 0;
export const DO_CHOP = 1;
export const DO_BUILD = 2;
export const DO_LEVEL = 3;
export const DO_PRAY = 4;
export const DO_DANCE = 5;
export const DO_FIGHT = 6;
export const DO_FLEE = 7;
/** Step 144: picking food off a plant. */
export const DO_GATHER = 8;
/** Step 146: striking an animal down. */
export const DO_HUNT = 9;
/** Step 247: sitting at a Campfire, sent there (a Kin with nothing to do is in the evening routine instead: EVE_SEAT). */
export const DO_SIT = 10;
export const DO_NAMES = ['none', 'chop', 'build', 'level', 'pray', 'dance', 'fight', 'flee', 'gather', 'hunt', 'sit'] as const;
/** A sparring partner's reaction to a swing. */
export const REACT_BLOCK = 1;
export const REACT_FLINCH = 2;

/** Village life: what a Kin is doing (step 7b2). */
export const ACT_IDLE = 0;
export const ACT_STROLL = 1;
export const ACT_TALK = 2;
/** Step 8: the evening routine (at the Campfire, dancing, going home, inside, the night watch); see Unit.eve. */
export const ACT_EVENING = 3;
export const ACTIVITY_NAMES = ['standing', 'strolling', 'talking', 'evening'] as const;

/** Step 8, what a Kin in the evening routine is doing (Unit.eve). */
export const EVE_NONE = 0;
/** Sitting at a Campfire's log seat (u.hearth, u.seat), facing the fire, or on the way there. */
export const EVE_SEAT = 1;
/** Dancing beside it (u.act = DO_DANCE; acting once in its place). */
export const EVE_DANCE = 2;
/** Walking home to its Hut's door (u.hutId). */
export const EVE_HOME = 3;
/** Inside its Hut (not drawn, not in anyone's way) until the morning. */
export const EVE_INSIDE = 4;
export const EVE_NAMES = ['none', 'seat', 'dance', 'home', 'inside'] as const;

/** Length of heading vectors. */
export const Q = 1024;

/** cos x 1000 in 6 degree steps (sin k = COS60[(k + 45) % 60]); integer constants, no trig in the rules. */
const COS60 = [1000, 995, 978, 951, 914, 866, 809, 743, 669, 588, 500, 407, 309, 208, 105, 0, -105, -208, -309, -407, -500, -588, -669, -743, -809, -866, -914, -951, -978, -995, -1000, -995, -978, -951, -914, -866, -809, -743, -669, -588, -500, -407, -309, -208, -105, 0, 105, 208, 309, 407, 500, 588, 669, 743, 809, 866, 914, 951, 978, 995];

export const UNIT_RULES = {
  /** Every order and task: the jog at the Kin's match speed, 3.3 m/s (MATCH_SCALE; step 10b, from 2.5); units per tick. */
  walk: unitsFromCm(MATCH_SCALE.kinWalkCmPerTick),
  /** Step 10b: warriors' order speed (step 38: 3.3 m/s, the same as every unit) and the Shade's sneak (1.8 m/s). */
  warWalk: unitsFromCm(MATCH_SCALE.warriorWalkCmPerTick),
  sneak: unitsFromCm(MATCH_SCALE.sneakCmPerTick),
  /** Walking somewhere (village life, fetching, going to work): a brisk walk, 1.39 m/s (step 13a: the new people's
   *  brisk walk clip), each Kin within +-10 % (strollVar per cent). */
  stroll: unitsFromMm(139),
  strollVar: 10,
  /** Step 14a: village life (ORDER_WANDER, no task) strolls at the plain walk clip's pace, 0.87 m/s: each Kin's own
   *  brisk speed x leisureMm / 139 (so the +-10 % spread is kept). Fetching and going to work stay brisk. */
  leisureMm: 87,
  /** Body radius 0.3 m. */
  bodyR: unitsFromCm(30),
  /** Speed change per tick (full speed in 0.4 s). Step 17a tried 10 cm and 30-degree turns: crowds then shove each
   *  other harder in narrow wet places, so both stayed as they were. */
  accel: unitsFromCm(7),
  /** Most the heading turns in a tick: 20 degrees (180 degrees in 0.9 s). cos, sin x Q. */
  turnCos: 962,
  turnSin: 350,
  /** Extra room kept round other bodies, and round obstacles, when steering. */
  personalSpace: unitsFromCm(30),
  obstacleSpace: unitsFromCm(35),
  /** Two walkers closer than this, heading at each other, each keep to their right. */
  passWithin: unitsFromCm(300),
  /** Arrival: within this of the target, or within `arriveNear` and not getting closer for `stuckTicks`. */
  arrive: unitsFromCm(25),
  arriveNear: unitsFromCm(250),
  stuckTicks: 20,
  /** Slows down over the last metre. */
  slowWithin: unitsFromCm(100),
  /** Village life keeps off ground lower than this (the sea and lake shallows). */
  waterCm: 15,
  // ---- step 7c
  /** Water deeper than this kills any unit that ends up in it (walked, pushed, blasted or landed); shallower is waded. */
  deepCm: 90,
  /** Wading: speed in per cent (ground below sea level). */
  wadePct: 60,
  // ---- step 7d
  /** The Spiritcaller: she always moves at the Kin's jog (3.3 m/s, Elliott 2026-12-16), drawn with her walk clip;
   *  callerRunD2 only says which trips count as `running`. */
  callerWalk: unitsFromCm(MATCH_SCALE.kinWalkCmPerTick),
  callerRunD2: unitsFromCm(2500) * unitsFromCm(2500),
  /** Debug blast: radius; thrown flyMin..flyMax away (more near the centre) over flyTicks; within killR it kills. */
  blastR: unitsFromCm(600),
  flyMin: unitsFromCm(150),
  flyMax: unitsFromCm(450),
  flyTicks: 8,
  killR: unitsFromCm(120),
  /** Ticks on the ground before standing (the get-up clips take about 4 s of it); dead bodies stay deadTicks; drowning drownTicks. */
  downTicks: 60,
  deadTicks: 200,
  drownTicks: 15,
  /** Debug actions: places in a ring round the target, at least ringGap apart; fleeing runs fleeDist away. */
  ringGap: unitsFromCm(95),
  fleeDist: unitsFromCm(1500),
  /** Sparring: partners stand fightGap apart (fightDummy from a dummy) and swing every swingTicks; a block 2 times in 3. */
  fightGap: unitsFromCm(150),
  fightDummy: unitsFromCm(115),
  swingTicks: [24, 40],
  /** Builders add this much progress (of 1000) every buildEvery ticks (the 6b debug progress). */
  buildStep: 6,
  buildEvery: 30,
  /** Uphill: speed x (1000 - grade x uphillK / 1000) per mille, grade in per mille, never below minUphill. */
  uphillK: 700,
  minUphill: 450,
  /** A standing Kin pressed this hard (of Q) for pressTicks steps aside at sidestep units a tick, without turning. */
  pressAt: 512,
  pressTicks: 3,
  sidestep: unitsFromCm(2),
  /** Spacing of a group's places round its target (a loose cluster), and the jitter on each place. */
  groupSpacing: unitsFromCm(90),
  groupJitter: unitsFromCm(18),
  /** Hut footprint cells block walking as circles of this radius round each cell's centre. */
  hutCellR: unitsFromCm(175),
  /** A trunk blocks this radius. */
  trunkR: unitsFromCm(28),
  // ---- village life (step 7b2)
  /** Wanted shares of a village's Kin, per mille: strolling and talking (the rest stand). */
  shareStroll: 225,
  shareTalk: 400,
  /** Below share - slack (per mille), standing Kin are started early. */
  shareSlack: 15,
  /** Ticks: standing, the pause at a stroll's end, a talk, a passing chat, a speaker's turn ([min, max]). */
  idleTicks: [50, 300],
  pauseTicks: [50, 150],
  talkTicks: [100, 400],
  chatTicks: [50, 120],
  turnTicks: [20, 60],
  /** Friendly area: the village and this far round it; ground at least shoreCm above the water line; no step over cliffCm. */
  areaR: unitsFromCm((VILLAGE_DIAMETER_M / 2 + 10) * 100),
  shoreCm: 30,
  cliffCm: 150,
  /** Strolls go at least this far; the Campfire spot is this far from the centre. */
  strollMin: unitsFromCm(800),
  campfire: unitsFromCm(600),
  /** Talking: join a group within groupJoin, gather standing Kin within partnerR, ring radius by group size (cm). */
  groupJoin: unitsFromCm(1000),
  partnerR: unitsFromCm(800),
  ringCm: [0, 0, 65, 80, 95, 115],
  /** Two strollers within chatR, heading at each other: one chance in chatOdds of a chat; then chatCool ticks before the next. */
  chatR: unitsFromCm(250),
  chatOdds: 3,
  chatCool: 100,
  /** A talker more than this from its place in the ring walks back to it; walkers keep this far outside a ring. */
  slotSlack: unitsFromCm(20),
  talkArrive: unitsFromCm(8),
  ringSpace: unitsFromCm(45),
} as const;

/** Step 102: `queue` (Shift) lines an order up behind the one a unit has. */
export type UnitCommand = UnitOrder & { readonly queue?: boolean };
type UnitOrder =
  /** Spawns `count` Kin round a village (debug; later they are born in Huts). wander: start village life. */
  | { readonly kind: 'spawnKin'; readonly village: number; readonly count: number; readonly wander?: boolean }
  /** Step 7d: the village's Spiritcaller, 8 m from its centre. */
  | { readonly kind: 'spawnCaller'; readonly village: number }
  /** Sends units to a point (integer sphere position); they jog there and arrive as a loose cluster round it. */
  | { readonly kind: 'moveUnits'; readonly ids: readonly number[]; readonly target: readonly [number, number, number]; readonly queue?: boolean; readonly lineEnd?: readonly [number, number, number] }
  /**
   * Step 9a: Chop a tree (its index in the tree list). A group spreads over the trees round it, 2 per tree; each cuts
   * logs, carries them to its village's woodpile and goes on until no tree with room is near. queue: after the
   * current order (Shift).
   */
  | { readonly kind: 'chop'; readonly ids: readonly number[]; readonly tree: number; readonly queue?: boolean }
  /** Step 9a: Stop: stand where they are (a carried log is kept); the queue is cleared. */
  | { readonly kind: 'stop'; readonly ids: readonly number[] }
  /** A trip with a purpose (a stand-in for step 7c's work trips): jog to a place in the village 15-30 m away, then back to village life. */
  | { readonly kind: 'taskRun'; readonly ids: readonly number[] }
  /** Toggles carrying (debug: a log bundle on the shoulder). */
  | { readonly kind: 'toggleCarry'; readonly ids: readonly number[] }
  /** Village life on or off. */
  | { readonly kind: 'wander'; readonly ids: readonly number[]; readonly on: boolean }
  /**
   * Step 7c, debug: an action (DO_*) at a target (sphere position). The units take places in a ring round it (radius
   * ringCm, wider if they don't fit) facing it, and do the thing there: chop (the target is a trunk), build or level
   * (a Hut plot; building adds the 6b debug progress to Hut buildingId), pray, dance. Fight: pairs spar (by id), an odd
   * one spars a dummy at the target. Flee: each runs fleeDist straight away from the target. Changes nothing else.
   */
  | { readonly kind: 'act'; readonly ids: readonly number[]; readonly act: number; readonly target: readonly [number, number, number]; readonly ringCm?: number; readonly buildingId?: number }
  /** Step 7c, debug: a blast at a point (sphere position): every unit within blastR is thrown away from it. */
  | { readonly kind: 'blast'; readonly centre: readonly [number, number, number] }
  /** Step 7c, debug and tests: talk; the units stand where they are and start a talk group (village life). */
  | { readonly kind: 'talk'; readonly ids: readonly number[] }
  /** Step 7e, debug: Kin trained as a role (ROLE_*); they keep their body, face and hair. */
  | { readonly kind: 'train'; readonly ids: readonly number[]; readonly role: number }
  /** Step 7e, debug: a Shade takes the look of a Kin of another tribe (tribe -1 or its own: no disguise). */
  | { readonly kind: 'disguise'; readonly id: number; readonly tribe: number }
  /** Step 7e, debug: 'select as enemy' reveals a disguised Shade. */
  | { readonly kind: 'reveal'; readonly id: number }
  /**
   * Step 9b: a Hut plot for a village (5 wood, built by Kin). ids: the builders (up to 6, nearest first); none: the 3
   * nearest idle Kin of the village go. A Storehouse goes on a Food Source (`source`, or the one whose region the place is in).
   */
  | { readonly kind: 'placeHut'; readonly village: number; readonly face: number; readonly i: number; readonly j: number; readonly facing: number; readonly ids: readonly number[]; readonly type?: number; readonly source?: number }
  /** Step 9b: Kin sent to build a site. */
  | { readonly kind: 'build'; readonly ids: readonly number[]; readonly site: number }
  /** Step 9b: cancel a plot or unfinished Hut; its wood is carried back to the woodpile. */
  | { readonly kind: 'cancelSite'; readonly id: number }
  /** Step 130: people (Kin or warriors) go inside a finished Hut and stay there (at most BUILD.houses). */
  | { readonly kind: 'enterHut'; readonly ids: readonly number[]; readonly hut: number }
  /** Step 130: everyone sent inside a Hut comes out. */
  | { readonly kind: 'leaveHut'; readonly hut: number }
  /** Step 9b: the Busy village option (idle Kin help build, fetch wood, and chop when there is no wood). */
  | { readonly kind: 'setBusy'; readonly village: number; readonly on: boolean }
  /** Step 9b: the match start for a village: finished small Huts, Kin living in them, logs on the woodpile. */
  | { readonly kind: 'setupVillage'; readonly village: number; readonly huts: number; readonly kin: number; readonly wood: number; readonly store?: number }
  /** Step 10b: Kin sent to a finished lodge to train (they queue at its door; at most WAR.queueMax a lodge, extra refused). */
  | { readonly kind: 'trainAt'; readonly ids: readonly number[]; readonly lodge: number }
  /** Step 10b: the lodge's Train button: the nearest idle Kin of its village goes (count of them, default 1). */
  | { readonly kind: 'trainCall'; readonly lodge: number; readonly count?: number }
  /** Step 102: the lodge goes on training idle Kin by itself (on / off). */
  | { readonly kind: 'repeatTrain'; readonly lodge: number; readonly on: boolean }
  /** Step 135: the lodge takes mana for its training (on), or none: the one inside waits. */
  | { readonly kind: 'lodgeMana'; readonly lodge: number; readonly on: boolean }
  /** Step 148: Kin carry the logs of a heap (HEAP_ID and its id) to the nearest store. */
  | { readonly kind: 'gather'; readonly ids: readonly number[]; readonly grove: number }
  /** Elliott: sent home: to the nearest Spirit Circle of their tribe, where they are idle. */
  | { readonly kind: 'sendHome'; readonly ids: readonly number[] }
  /** Step 10b: cancel training: a Kin (id) in the line, or (id 0) the last one waiting, else the one inside. */
  | { readonly kind: 'cancelTrain'; readonly lodge: number; readonly id?: number }
  /** Step 10b: a lodge's rally point (null clears it: new warriors stand in its yard). */
  | { readonly kind: 'rally'; readonly lodge: number; readonly target: readonly [number, number, number] | null }
  /** Step 10b, warriors: attack a dummy; attack-move to a point; guard a spot; stand ground (on / off). */
  | { readonly kind: 'attack'; readonly ids: readonly number[]; readonly dummy?: number; readonly unit?: number; readonly building?: number }
  | { readonly kind: 'attackMove'; readonly ids: readonly number[]; readonly target: readonly [number, number, number] }
  /** Step 102: warriors walk between where they stand and a point, over and over, and fight what they meet. */
  | { readonly kind: 'patrol'; readonly ids: readonly number[]; readonly target: readonly [number, number, number] }
  /** (her, step 152: they guard their Spiritcaller, wherever she goes; the target is where she stands.) */
  | { readonly kind: 'guard'; readonly ids: readonly number[]; readonly target: readonly [number, number, number]; readonly her?: boolean }
  /** Step 14d: warriors sent to man a finished Watch Tower: the nearest climbs to its platform, the rest guard its foot. */
  | { readonly kind: 'postTower'; readonly ids: readonly number[]; readonly tower: number }
  /** Step 241 (Elliott): a Watch Tower calls the nearest of a kind to keep watch on it (role 1-4 the warriors, 0 the
   *  Spiritcaller); whoever is up stays until the new one is at the door. */
  | { readonly kind: 'towerCall'; readonly tower: number; readonly role: number }
  /** Step 241: whoever is up on a Watch Tower comes down, and whoever is on the way there is let go. */
  | { readonly kind: 'towerOut'; readonly tower: number }
  | { readonly kind: 'holdGround'; readonly ids: readonly number[]; readonly on: boolean }
  /** Step 10b: Shades sneak (1.8 m/s) or not. */
  | { readonly kind: 'sneak'; readonly ids: readonly number[]; readonly on: boolean }
  /** Step 154: Shades keep a lookout where they stand, hidden (on), or stop. */
  | { readonly kind: 'lookout'; readonly ids: readonly number[]; readonly on: boolean }
  /** Step 246: Shades explore by themselves (on), the unexplored land nearest their Spirit Circle first, until none is left
   *  that they can walk to; or stop. Any other order that moves them ends it too. */
  | { readonly kind: 'autoScout'; readonly ids: readonly number[]; readonly on: boolean }
  /** Step 154: the nearest of these Shades marks an enemy and those round it for its tribe (it comes nearer first if it must). */
  | { readonly kind: 'mark'; readonly ids: readonly number[]; readonly unit: number }
  /** Step 154: a disguised Shade steals what an enemy building can tell. */
  | { readonly kind: 'steal'; readonly ids: readonly number[]; readonly building: number }
  /** Step 10b, debug: a practice dummy at a point (DUMMY_*); every dummy removed. */
  | { readonly kind: 'placeDummy'; readonly target: readonly [number, number, number]; readonly dummy: number }
  | { readonly kind: 'clearDummies' }
  /** Step 12a: Kin kneel and pray at their village's Spirit Circle, or (step 208) at a Campfire of theirs (until another order). */
  | { readonly kind: 'pray'; readonly ids: readonly number[] }
  /** Step 247: people of any kind sit and dance at one of their Campfires (building id) until they are called away. */
  | { readonly kind: 'fireside'; readonly ids: readonly number[]; readonly fire: number }

  /** Step 62: Kin kneel and pray at a Watcher Head (by its id; refused while it sleeps). */
  | { readonly kind: 'worship'; readonly ids: readonly number[]; readonly head: number }
  /** Step 64: a Spiritcaller goes to the Hall of the First Ones and kneels at its altar (refused once her tribe was blessed). */
  | { readonly kind: 'hallPray'; readonly id: number }
  /** Step 65: Kin go to hammer at the Sky Stone. */
  | { readonly kind: 'crack'; readonly ids: readonly number[] }
  /** Step 12a: a Spiritcaller casts a spell (SPELL_*) at a point (she walks into range first; a charge is spent then). */
  /** (unit, step 152: a Spirit Bolt follows this enemy; without it, one right by the target.) */
  | { readonly kind: 'cast'; readonly id: number; readonly spell: number; readonly target: readonly [number, number, number]; readonly unit?: number }
  /** Step 12a: a spell's charging on or off for a tribe; debug: every spell of a tribe full. */
  | { readonly kind: 'spellCharge'; readonly village: number; readonly spell: number; readonly on: boolean }
  | { readonly kind: 'fillSpells'; readonly village: number }
  /** Spell Test Range: a tribe's spells never run out (on / off). */
  | { readonly kind: 'spellTest'; readonly village: number; readonly on: boolean }
  /** Step 25, Combat Arena: the combat overhaul's proposed rules (COMBAT2) on or off for everyone. */
  | { readonly kind: 'combatRules'; readonly on: boolean }
  /** Step 16b, debug (tests, sandbox): the village may also build anywhere in its old fixed area (friendly area + 20 m). */
  | { readonly kind: 'openLand'; readonly village: number; readonly on: boolean }
  /** Spell Test Range: people moved at once to stand round a point (they stop what they were doing). */
  | { readonly kind: 'warp'; readonly ids: readonly number[]; readonly target: readonly [number, number, number] }
  /** Spell Workshop: take people off the stage at once (no body), and set people's health (per cent of full). */
  | { readonly kind: 'despawn'; readonly ids: readonly number[] }
  /** Step 27, Spell Workshop: people (a Spiritcaller too) back to full health. */
  | { readonly kind: 'heal'; readonly ids: readonly number[] }
  /** Spell Test Range: new people of a village (ROLE_*) standing round a point, not in village life. */
  | { readonly kind: 'spawnAt'; readonly village: number; readonly target: readonly [number, number, number]; readonly count: number; readonly role: number }
  /** Step 11a: Truthsingers chant where they stand (until moved); a Shade sets fire to a building; Kin put out a
   *  burning building, then mend it (a damaged one: mend it at once). */
  | { readonly kind: 'chant'; readonly ids: readonly number[] }
  | { readonly kind: 'setFire'; readonly id: number; readonly building: number }
  | { readonly kind: 'repair'; readonly ids: readonly number[]; readonly building: number }
  /** Step 11a, debug: a test army (warriors of a role, ROLE_KIN for Kin) for a village, standing round a point. */
  | { readonly kind: 'spawnArmy'; readonly village: number; readonly role: number; readonly count: number; readonly at: readonly [number, number, number] }
  /** Step 16a: Kin go to a finished Dock or Balloon Hut and each make a canoe or balloon there. */
  | { readonly kind: 'craft'; readonly ids: readonly number[]; readonly building: number }
  /** Step 187: a Dock or Balloon Hut calls the nearest idle Kin (else working ones) to make `count` vessels. */
  | { readonly kind: 'yardCall'; readonly building: number; readonly count?: number }
  /** Step 187: a Kin making a vessel there (id; none: the last to begin) stops and goes back to village life. */
  | { readonly kind: 'yardCancel'; readonly building: number; readonly id?: number }
  /** Step 16a: units climb into a vessel (an empty one of another tribe becomes theirs). */
  | { readonly kind: 'board'; readonly ids: readonly number[]; readonly vessel: number }
  /** Step 16a: a vessel with people aboard goes somewhere (a canoe sent onto land goes ashore and its people walk there). */
  | { readonly kind: 'sail'; readonly village: number; readonly vessel: number; readonly target: readonly [number, number, number]; readonly building?: number }
  /** Step 16a: a balloon lands and its people get out; a canoe at the shore lets its people out. */
  | { readonly kind: 'land'; readonly village: number; readonly vessel: number }
  /** Step 16a (debug, tools): a finished vessel at a place (a canoe needs water deep enough to float it). */
  | { readonly kind: 'spawnVessel'; readonly village: number; readonly vkind: number; readonly at: readonly [number, number, number] };

export const UNIT_COMMAND_KINDS: ReadonlySet<string> = new Set(['spawnKin', 'moveUnits', 'chop', 'gather', 'sendHome', 'stop', 'taskRun', 'toggleCarry', 'wander', 'act', 'blast', 'talk', 'spawnCaller', 'train', 'disguise', 'reveal', 'placeHut', 'build', 'cancelSite', 'enterHut', 'leaveHut', 'setBusy', 'setupVillage', 'trainAt', 'trainCall', 'cancelTrain', 'repeatTrain', 'lodgeMana', 'fireside', 'rally', 'attack', 'attackMove', 'patrol', 'guard', 'postTower', 'towerCall', 'towerOut', 'holdGround', 'sneak', 'lookout', 'autoScout', 'mark', 'steal', 'placeDummy', 'clearDummies', 'pray', 'worship', 'hallPray', 'crack', 'cast', 'spellCharge', 'fillSpells', 'chant', 'setFire', 'repair', 'spawnArmy', 'spellTest', 'combatRules', 'openLand', 'warp', 'despawn', 'heal', 'spawnAt', 'craft', 'yardCall', 'yardCancel', 'board', 'sail', 'land', 'spawnVessel']);

/** What a village's (or a selection's) Kin are doing, for the interface. */
export interface WorkCounts { chopping: number; gathering: number; carrying: number; moving: number; idle: number; building: number; training: number; total: number }

/** Step 9b: where a Hut site's builders work, where its wood is put down and its door (sphere points), and its village. */
export interface SiteInfo {
  readonly c: V;
  readonly spots: V[];
  /** Step 56 (Elliott): where its levellers jump, inside the roped plot (a Dock's: its outer places, half is water). */
  readonly inner: V[];
  readonly drop: V;
  readonly door: V;
  readonly village: number;
  /** Step 277: half its plot, as the drawing measures it (units; hutFrame.ts lodgeScale). */
  readonly half: number;
}

export interface Unit {
  readonly id: number;
  readonly type: number;
  /** Step 11a: a converted unit changes tribe and village. */
  tribe: number;
  /** Step 7e: ROLE_* (a Kin's training). */
  role: number;
  /** Step 7e: a Shade's disguise, the tribe whose Kin it looks like (-1 none). */
  disguisedAs: number;
  /** Home village (the friendly area of its village life). */
  village: number;
  /** Seeds the look (body, skin, hair, beard, necklace, tunic tint): the same person for life, also once trained. */
  readonly appearance: number;
  /** Integer sphere position (on the sphere of radius SPHERE_UNITS). */
  readonly p: [number, number, number];
  /** Heading, tangent, length about Q. */
  readonly h: [number, number, number];
  /** Units per tick. */
  speed: number;
  action: number;
  carrying: boolean;
  /** The gait: true jogs (every order and task), false strolls (village life). */
  running: boolean;
  order: number;
  /** Where it is going (sphere position). */
  readonly target: [number, number, number];
  /** Village life: centre of home, what it is doing, whether it is on its way somewhere, and ticks left. */
  readonly home: [number, number, number];
  activity: number;
  walking: boolean;
  wait: number;
  /** Talking: its group (0 none), whether it is speaking now, and the speaker it listens to (unit id, 0 none). */
  group: number;
  speaking: boolean;
  listenTo: number;
  /** The point it turns to face while standing (a talk group's centre), or all zeros. */
  readonly face: [number, number, number];
  /** Its own stroll speed (units per tick). */
  readonly strollSpeed: number;
  /** The smoothed wish (length Q, or zero), ticks pressed by a crowd, and the tick before which it won't stop to chat. */
  readonly wh: [number, number, number];
  press: number;
  chatCool: number;
  /** A talker's next chance to walk back to its place. */
  retry: number;
  /** Nearest grid point id. */
  point: number;
  /** Closest it has been to its target, and ticks since that improved. */
  best: number;
  stuck: number;
  // ---- step 7c
  /** ALIVE, FLYING, DOWN, DEAD or DROWNED, and ticks left in it. */
  state: number;
  stateT: number;
  /** A throw: from, where it lands, and whether the blast killed it. */
  readonly from: [number, number, number];
  readonly land: [number, number, number];
  killed: boolean;
  /** Debug action (DO_*), whether it has arrived and is doing it, what it works on (a Hut id, else -1). */
  act: number;
  acting: boolean;
  actId: number;
  /** Sparring: partner (unit id, 0 = a dummy), the tick its last swing started (-1 none) and which (0 / 1), the tick
   * of its last reaction (-1 none) and which (REACT_*), and the earliest tick of its next swing. */
  foe: number;
  swing: number;
  swingKind: number;
  react: number;
  reactKind: number;
  nextSwing: number;
  /** Ground under it is below sea level (wading). */
  wading: boolean;
  /** Step 25 (the Combat Arena's new rules): nerve 0..100, and running from a fight it lost its nerve in. */
  nerve: number;
  routed: boolean;
  /** Step 25b (COMBAT2): the last blow that reached it: tick (-1 none), 1 a hit or 2 a shield block, and who struck. */
  hitT: number;
  hitKind: number;
  hitBy: number;
  /** Step 25b (COMBAT2): the side of its enemy it fights from (one of four, in the ground's frame; -1 none). */
  atSide: number;
  /** Step 12a, a Spiritcaller: the spell she is casting (-1 none), its target, and the tick the cast began (-1 walking into range). */
  spell: number;
  readonly castAt: [number, number, number];
  castTick: number;
  /**
   * Step 12b: the Kin took its job on its own from the village's work (1), not from an order of yours; a carrier
   * (fetching wood for u.site: not one of its builders); chopping for this site (building id, 0 none).
   */
  self: number;
  carrier: number;
  forSite: number;
  /** Step 12b: ticks on its way to a tree while still far from it, and where it stood at the last look (stuck: it gives the tree up). */
  stall: number;
  readonly stallP: [number, number, number];
  // ---- step 8
  /** The evening routine (EVE_*), its seat at the Campfire (-1 none) and the Hut it goes home to (building id, 0 none). */
  eve: number;
  seat: number;
  hutId: number;
  /** Step 247: the Campfire it sits or dances at, or is on its way to (building id, 0 none); its place there is `seat`. */
  hearth: number;
  // ---- step 9a
  /** A path (grid point ids, the goal last) and the next one to reach; null: straight to the target. */
  path: number[] | null;
  pathI: number;
  /** Step 17a: the path and path index last straightened from (a cache: straightening runs once per point passed). */
  losPath?: number[] | null;
  /** Step 204: the path point it was walking to before the last straightening. */
  losFrom?: number;
  losAt?: number;
  /** Step 17a: the search being waited for when the way ahead was last checked, and whether it was open. */
  pendFor?: Search | null;
  /** Step 230: its search found no way: it walks straight, and stops before deep water. */
  noWay?: boolean;
  /** Step 230: how often deep water beside its way held it up. */
  turns?: number;
  /** Step 230: the path point it must stand right on before it goes on (-1: none). */
  care?: number;
  pendClear?: boolean;
  /** Waiting for a search (stands meanwhile); the point it searched from, or (from the woodpile) the tree point to reverse to. */
  pend: Search | null;
  pendRev: number;
  /** Chop order: its job (JOB_*), tree, place at the tree (0 / 1), ticks of cutting, a ground log (id) it goes for. */
  job: number;
  tree: number;
  slot: number;
  work: number;
  groundId: number;
  /** The log on its shoulder: 0 none, 1 + species. */
  log: number;
  /** Step 144: the basket it carries (0 none, 1 + the terrain it grew in), the grove it works at (id, 0 none; step 146: HERD_ID + a herd's) and its plant there (or the animal). */
  basket: number;
  grove: number;
  plant: number;
  /** Step 144: the store (woodpile or Storehouse, building id) it is on its way to. */
  store: number;
  /** Step 9b: the Hut it builds (building id; 0 none), its home Hut (0 homeless), where a carried log goes (a site id; 0 the woodpile). */
  site: number;
  homeId: number;
  dest: number;
  /** Step 9b: moving into a new home: ticks left inside before coming back out (0 not moving in). */
  moveIn: number;
  /** Step 9b: the tick it was born (-1: it was there from the start). */
  born: number;
  /** Step 9b: a hauler's site (where the logs to carry back lie). */
  readonly anchor: [number, number, number];
  /** Orders queued with Shift (up to ECONOMY.queueMax). */
  readonly queue: QueuedOrder[];
  /** Step 102: on patrol: the other end of its beat (its post is the end it walks to); null: not on patrol. */
  patrol: V | null;
  // ---- step 10b
  /** A Kin in a lodge's line: that lodge (building id); a warrior: the lodge it trained at. 0 none. */
  lodge: number;
  /** Training inside its lodge, or (step 130) inside a Hut (hidden at the door; it neither pushes nor is pushed). */
  inside: boolean;
  /** Step 130: the Hut it was sent inside (building id, 0 none; order ORDER_STAY). */
  stay: number;
  /** Step 205: a Kin that ran home from attackers (ORDER_STAY too); it comes out when they are gone. */
  shelter: boolean;
  /** Step 205: the enemy home it is inside of, driving its people out (building id, 0 none; inside is true too). */
  storm: number;
  /** A warrior's place when idle (its rally point, yard spot or where it was last sent), and its guard spot. */
  readonly post: [number, number, number];
  readonly guard: [number, number, number];
  /** Stand ground: never moves by itself. */
  hold: boolean;
  /** Step 14d: the Watch Tower it was sent to man (building id, 0 none), and whether it stands on the platform now. */
  tower: number;
  onTower: boolean;
  /** A trader's route while it is on it, the Storehouse it lives at, whether it is on the way out, how far along it is (sphere units), ticks left at the market, and whether it is in its canoe. */
  way: Route | null;
  wayHome: number;
  wayOut: boolean;
  wayAt: number;
  wayStop: number;
  wayWet: boolean;
  /** Step 54 (Elliott): fireballs the tower still soaks before the one on it is hurt (refilled each time it climbs up). */
  towerSoak: number;
  /** The dummy it attacks (id, 0 none). */
  dummy: number;
  /** An idle warrior's drill (DRILL_*); a Truthsinger chanting; a Shade sneaking. */
  drill: number;
  chant: boolean;
  sneak: boolean;
  // ---- step 11a: fighting
  /** Health (0 .. hpMax) and the tick it was last hurt (-1 never). */
  hp: number;
  hurt: number;
  /** What it fights: an enemy unit (id) or building (id); 0 none. auto: it chose the enemy itself (let go past the
   *  leash); resume: the order it goes back to when the fight ends. */
  foeU: number;
  foeB: number;
  auto: boolean;
  resume: number;
  /** Earliest tick of its next shove. */
  shoveAt: number;
  /** A Truthsinger: chanting by order (stays until moved), and the tick before which it can't start again. */
  chantOn: boolean;
  chantCool: number;
  /** Listening to a Truthsinger (its id, 0 none) and for how many ticks. */
  listen: number;
  /** Listening: for how many ticks so far; otherwise the tick from which it can be caught again. A Truthsinger's: the tick from
   *  which its song takes its next listener (step 284). */
  listenT: number;
  /** The tick it changed tribe (-1 never: the renderer's shimmer), and the tick a disguised Shade was revealed. */
  converted: number;
  revealed: number;
  /** A Shade setting a fire: the building (id, 0 none). A Kin putting a fire out: that building (id, 0 none). */
  fireB: number;
  /** Step 154: what a Shade is going to do at fireB (ERRAND_*; for a mark, fireB is a unit's id). */
  errand: number;
  /** Step 154: a Shade keeping a lookout, the ticks it has stood still, and the tribes that have noticed it (bits). */
  lookout: boolean;
  lookT: number;
  noticed: number;
  /** Step 246: a Shade exploring by itself; the grid point it is going to (-1: none yet), where it set off for it, and how
   *  often it has stopped short of it; and the tick it last found nothing more to explore (-1 never). */
  scout: boolean;
  scoutTo: number;
  scoutFrom: [number, number, number];
  scoutTries: number;
  scouted: number;
  /** Step 234: an unmasked Shade running for safety: which try this is (0: not running). */
  bolt: number;
  douse: number;
  /** Step 152: the building it was sent to attack and turned from to fight off an attacker (back to it after; 0 none). */
  backB: number;
  /** Step 152: guarding its Spiritcaller: its place round her (-1 not); her guard spot moves with her. */
  guardSlot: number;
  /** Step 152: the Hut it came out of to defend (or from a fire): it goes back inside when all is calm (0 none). */
  backIn: number;
  /** Step 152: a Spirit Bolt being cast follows this enemy (0 none). */
  castU: number;
  /** Step 152: the village that last hurt her, and when (whoever fells a Spiritcaller takes mana from her tribe). */
  hitV: number;
  hitVT: number;
  /** A throw: its ticks in the air and on the ground; knock: rolls of a fight knock-down (0: the debug blast);
   *  the drop of the throw (cm, for fall damage). */
  flyN: number;
  downN: number;
  knock: number;
  fallCm: number;
  /** Step 29: damage taken on landing from a Whirlwind's throw (0 none). */
  throwDmg: number;
  /** Died thrown back (on its back), else forward. */
  deathBack: boolean;
  /** Where an automatic fight began: the unit gives up the chase past COMBAT.leashCm from here. */
  fightAt: [number, number, number];
  /** Spell book batch 2: the tick War Fever, Swift Wind and Mist Veil wear off (0: none). */
  feverT: number;
  swiftT: number;
  veilT: number;
  /** Step 30: the tick this one's Spirit Ward wears off (0: none): half damage from weapons and fireballs, no spell
   * knockback or throws, deaf to an enemy chant. */
  wardT: number;
  /** Spell book batch 3: the tick Wasting Fever and Dread Howl wear off (0: none); whether this one can still pass
   * the panic on (once), and where it runs from. */
  sickT: number;
  fearT: number;
  /** Step 59, Wasting Fever: the sickness's strength (100 from the cloud, less each catch), how many this one has
   * passed it to, and the tick until which one who got well cannot catch it again (0: never sick). */
  sickPow: number;
  sickN: number;
  /** Step 59: the village whose Spiritcaller cast the sickness this one has (Elliott: never her own tribe). */
  sickBy: number;
  sickImm: number;
  /** Step 27b: the tick an Ember Rain's fire on this person goes out (0: none); it burns till then. */
  burnT: number;
  /** Step 50 (Elliott): thrown by her own spell (a Spiritcaller): the landing and the fall hurt, but never kill. */
  ownThrow: boolean;
  /** Step 176: orders given while it was thrown or down, carried out once it is up. */
  later: UnitCommand[];
  /** Step 176: steady on its feet until this tick: shoves don't throw it (it has just got up). */
  steadyT: number;
  /** Step 28: Call of Kin: the tick this Wanderer, kneeling, joins village callV (0: not called). */
  callT: number;
  callV: number;
  /** Step 80: a wild man resting at its band's camp sits (kneels) facing the camp's middle (face). */
  wildSit: boolean;
  fearPass: number;
  fearFrom: [number, number, number];
  /** Spell book batch 4: the tick a Trance Song wears off (0: none; it fights for another tribe till then), and the
   * tick a phantom (Mirror Spirit, Shadow Host) vanishes (0: a real person). */
  tranceT: number;
  phantomT: number;
  /** Spell book batch 5: the tick Feather Walk wears off (0: none), and the tick it may go through a Spirit Gate again. */
  floatT: number;
  gateT: number;
  /** Spell book batch 6: in the Last Gathering's ring (fights there till it ends). */
  gathered: boolean;
  // ---- step 16a: canoes and balloons
  /** The vessel it sits in (id, 0 none) and its seat (0 front .. 4 back; -1 none). */
  vessel: number;
  vSeat: number;
  /** The vessel it is on its way to climb into (id, 0 none). */
  board: number;
  /** A Kin making a vessel: the Dock or Balloon Hut (building id, 0 none), and ticks of work done. */
  craft: number;
  craftT: number;
}

/** Spell book batch 5: a Spirit Gate (two linked rings) and a Night Drake (step 170: a dragon that hunts for her). */
export interface Gate {
  readonly id: number;
  readonly village: number;
  readonly a: V;
  readonly b: V;
  readonly t0: number;
  readonly until: number;
}
export interface Drake {
  readonly id: number;
  readonly village: number;
  /** Where it is (on the sphere; it flies above), the way it flies (unit, Q), where it roams to while it has no prey. */
  readonly p: V;
  readonly h: V;
  readonly goal: V;
  /** Whom it hunts (unit id, 0 none), and how: 0 to eat them, 1 to breathe fire over them. */
  foe: number;
  how: number;
  /** Resting until this tick; the tick it last caught someone (-1 never), and who that was. */
  rest: number;
  struck: number;
  prey: number;
  /** The tick its last breath of fire began (-1 never), and how many hunts it has begun. */
  fireT: number;
  hunts: number;
  hp: number;
  hurt: number;
  readonly t0: number;
  readonly until: number;
}

/** Step 9a: a woodpile, or (step 144) a finished Storehouse: where carriers put things down (drop) and which way it looks. */
/** Step 251: a place for a building. */
export interface Plot { readonly face: number; readonly i: number; readonly j: number; readonly facing: number }

export interface Store {
  readonly id: number;
  readonly village: number;
  readonly centre: V;
  readonly drop: V;
  readonly front: V;
  /** Keeps food too (a Storehouse, an Outpost). */
  readonly food: boolean;
}

/** Step 11a: a fireball in flight (two leave an Emberthrower's hands at once). */
export interface Ball {
  readonly id: number;
  /** The thrower (unit id) and its tribe. */
  readonly owner: number;
  readonly tribe: number;
  /** Where it leaves (the thrower's place), where it lands; the tick it leaves the hand and the tick it lands. */
  readonly from: V;
  readonly to: V;
  readonly t0: number;
  readonly at: number;
  /** -1 left hand, 1 right. */
  readonly side: number;
  /** Damage in per cent (War Fever: more). */
  readonly pct: number;
  /** Step 16a: height above the ground (cm) it leaves from and lands at (a balloon's basket; 0 on the ground or water). */
  readonly fromCm: number;
  readonly toCm: number;
  /** Step 212: the floor (cm over the sea) of the vessel it leaves from and of the one it is thrown at (none: the ground there). */
  readonly fromFloor?: number;
  readonly toFloor?: number;
  /** Step 265: thrown from a Watch Tower: the middle of its platform, where the thrower is seen (`fromFloor` is the platform
   *  then). For drawing only: the rules go on from `from`, the tower's foot. */
  readonly fromTop?: V;
  /** Step 170: thrown up at this Night Drake. */
  readonly drake?: number;
}
/** Step 11a: where a fireball landed (the renderer's burst and the small ground fire for 5 s). */
export interface Impact {
  readonly p: V;
  readonly at: number;
  /** Step 212: it burst this high (cm over the sea), at a canoe's or balloon's floor, not on the ground. */
  readonly floor?: number;
  /** Step 170: a Night Drake's breath, not a fireball: the ground fire alone, no blast. */
  readonly breath?: boolean;
}
/** Step 11a: a blow on its way (lands at tick at). */
interface Blow {
  readonly from: number;
  readonly to: number;
  readonly b: number;
  readonly at: number;
  readonly dmg: number;
  readonly shove: boolean;
}

/** Step 247: a Campfire and its places: the log seats first, then those who dance. */
export interface Hearth {
  readonly id: number;
  readonly village: number;
  readonly centre: V;
  readonly frame: { c: V; x: V; z: V };
  readonly spots: V[];
  /** Per place: who has it (unit id, 0 free). */
  readonly by: number[];
  /** Homes it reaches (building ids), and how many people sit and dance there now (counted once a second). */
  homes: number[];
  folk: number;
}

/** Step 247: the first places at a Campfire are its seats; the others dance. How near its place counts as there. */
const FIRE_SEATS = CAMPFIRE_LAYOUT.benchA.length * CAMPFIRE_LAYOUT.seatOff.length;
/** The dancers' places in the order they are taken (evenly round the ring). */
const DANCE_ORDER = [0, 4, 2, 6, 1, 5, 3, 7] as const;
const FIRE_NEAR_CM = 300;

/** Step 247: work a village has for its Kin: a site, a store's food or wood (`what`, CARRY_*), goods on the ground, or a route. */
interface Job {
  readonly b?: Building;
  readonly st?: Store;
  readonly heap?: Heap;
  readonly what: number;
  readonly want: number;
  readonly p: readonly number[];
  /** Step 251: the settlement it is work for (its Storehouse's id; 0: none). */
  readonly town: number;
}
const handKey = (store: number, what: number): number => store * 4 + what;

/** A finished Storehouse, the Food Source it stands on, the Huts in that one's region (plots too), first built first, and all the Storehouses of its tribe linked with it (itself too). */
export interface Settlement {
  readonly store: Building;
  readonly source: number;
  readonly village: number;
  readonly homes: Building[];
  readonly group: Settlement[];
}

/** A talk group (step 7b2). */
interface TalkGroup {
  readonly id: number;
  readonly village: number;
  readonly centre: [number, number, number];
  readonly members: Unit[];
  /** Unit id of the speaker, and ticks left in their turn. */
  speaker: number;
  turn: number;
  /** Ring orientation, 6 degree steps (turned to fit where the members stand when it changes size). */
  rot: number;
}

/** Step 29: a Whirlwind: where it is (p) and the way it heads now (dir); the cast's way (base, carried along) and its
 * side; how far it has strayed sideways from the cast's line (units); its wobble (ang, -4..4 of 10 degrees). */
export interface Wind { id: number; village: number; p: V; dir: V; base: V; o: V; side0: V; ang: number; t0: number; until: number }

/** cos and sin x 1000 of -40..40 degrees in 10 degree steps (index ang + 4). */
const WOBBLE: readonly (readonly [number, number])[] = [[766, -643], [866, -500], [940, -342], [985, -174], [1000, 0], [985, 174], [940, 342], [866, 500], [766, 643]];

// ---------------------------------------------------------------- small integer vector helpers
export type V = [number, number, number];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: readonly number[]): number => isqrt(dot(a, a));
/** a scaled to length l (a zero vector stays zero). */
function scaleTo(a: readonly number[], l: number): V {
  const n = len(a);
  if (n === 0) return [0, 0, 0];
  return [Math.round((a[0] * l) / n), Math.round((a[1] * l) / n), Math.round((a[2] * l) / n)];
}
/** The part of v along the sphere's surface at p (|p| about R). */
function tangent(v: readonly number[], p: readonly number[]): V {
  const s = Math.trunc(dot(v, p) / R);
  return [v[0] - Math.trunc((p[0] * s) / R), v[1] - Math.trunc((p[1] * s) / R), v[2] - Math.trunc((p[2] * s) / R)];
}
/** Puts a point back on the sphere. */
export function onSphere(p: readonly number[]): V {
  return scaleTo(p, R);
}
/** Cross product scaled down by R (for a tangent perpendicular to h at p: cross(p, h) / R has h's length). */
function crossR(a: readonly number[], b: readonly number[]): V {
  return [Math.trunc((a[1] * b[2] - a[2] * b[1]) / R), Math.trunc((a[2] * b[0] - a[0] * b[2]) / R), Math.trunc((a[0] * b[1] - a[1] * b[0]) / R)];
}
const dist2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};

// ---------------------------------------------------------------- the point graph
/** Every grid point once, with its sphere position, a face/index to read its height, and its neighbours. */
export class PointGraph {
  readonly count: number;
  readonly pos: Int32Array;
  readonly face: Uint8Array;
  readonly idx: Int32Array;
  /** Neighbour lists (CSR). */
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
  /** Per face, (N+1)^2: point id. */
  readonly idOf: Int32Array[];

  /** Step 242: the id of a grid point, also counted on past an edge of its face (over the join). */
  at(face: number, i: number, j: number): number {
    if (i >= 0 && j >= 0 && i <= N && j <= N) return this.idOf[face][pointIndex(i, j)];
    const p = foldPoint(face, i, j);
    return this.idOf[p.face][pointIndex(p.i, p.j)];
  }

  constructor() {
    const S = 2 * N + 1;
    const keyOf = (c: readonly number[]): number => ((c[0] + N) * S + (c[1] + N)) * S + (c[2] + N);
    const ids = new Map<number, number>();
    this.idOf = [];
    const face: number[] = [], idx: number[] = [], pos: number[] = [];
    for (let f = 0; f < 6; f++) {
      const t = new Int32Array((N + 1) * (N + 1));
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const c = cubePos(f, i, j);
          const k = keyOf(c);
          let id = ids.get(k);
          if (id === undefined) {
            id = face.length;
            ids.set(k, id);
            face.push(f);
            idx.push(pointIndex(i, j));
            pos.push(...spherifyInt(c));
          }
          t[pointIndex(i, j)] = id;
        }
      this.idOf.push(t);
    }
    this.count = face.length;
    this.face = Uint8Array.from(face);
    this.idx = Int32Array.from(idx);
    this.pos = Int32Array.from(pos);
    // Neighbours: the 8 round each copy of the point, in every face it lies on.
    const lists: number[][] = Array.from({ length: this.count }, () => []);
    for (let f = 0; f < 6; f++)
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const id = this.idOf[f][pointIndex(i, j)];
          const l = lists[id];
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              if (!di && !dj) continue;
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
              const nb = this.idOf[f][pointIndex(ii, jj)];
              if (!l.includes(nb)) l.push(nb);
            }
        }
    this.nStart = new Int32Array(this.count + 1);
    for (let k = 0; k < this.count; k++) this.nStart[k + 1] = this.nStart[k] + lists[k].length;
    this.nList = new Int32Array(this.nStart[this.count]);
    for (let k = 0; k < this.count; k++) this.nList.set(lists[k], this.nStart[k]);
  }

  /** The nearest point to sphere position p, walking from `start`. */
  nearest(p: readonly number[], start: number): number {
    let cur = start;
    let best = this.d2(cur, p);
    for (;;) {
      let next = cur;
      for (let k = this.nStart[cur]; k < this.nStart[cur + 1]; k++) {
        const nb = this.nList[k];
        const d = this.d2(nb, p);
        if (d < best) {
          best = d;
          next = nb;
        }
      }
      if (next === cur) return cur;
      cur = next;
    }
  }

  /** Nearest point from scratch: the face the position points into, then the walk. */
  locate(p: readonly number[]): number {
    let f = 0, bestDot = -Infinity;
    for (let k = 0; k < 6; k++) {
      const d = dot(p, FACES[k].n);
      if (d > bestDot) {
        bestDot = d;
        f = k;
      }
    }
    return this.nearest(p, this.idOf[f][pointIndex(N >> 1, N >> 1)]);
  }

  d2(id: number, p: readonly number[]): number {
    const x = this.pos[id * 3] - p[0], y = this.pos[id * 3 + 1] - p[1], z = this.pos[id * 3 + 2] - p[2];
    return x * x + y * y + z * z;
  }
}

/** Circles that block walking, registered on every point close enough to matter. */
class ObstacleMap {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  readonly r: number[] = [];
  private readonly at = new Map<number, number[]>();

  constructor(private readonly g: PointGraph) {}

  clear(): void {
    this.x.length = this.y.length = this.z.length = this.r.length = 0;
    this.at.clear();
  }

  /** Adds a circle at sphere position c (radius r): on every point whose 3 m cell it could reach. */
  add(c: readonly number[], r: number, startPoint: number): void {
    const id = this.x.length;
    this.x.push(c[0]);
    this.y.push(c[1]);
    this.z.push(c[2]);
    this.r.push(r);
    // Points within r + a body + steering room + half a cell's diagonal.
    const reach = r + UNIT_RULES.bodyR + UNIT_RULES.obstacleSpace + unitsFromCm(230);
    const reach2 = reach * reach;
    const first = this.g.nearest(c, startPoint);
    const seen = new Set<number>([first]);
    const queue = [first];
    while (queue.length) {
      const p = queue.pop() as number;
      let l = this.at.get(p);
      if (!l) this.at.set(p, (l = []));
      l.push(id);
      for (let k = this.g.nStart[p]; k < this.g.nStart[p + 1]; k++) {
        const nb = this.g.nList[k];
        if (seen.has(nb)) continue;
        seen.add(nb);
        if (this.g.d2(nb, c) <= reach2) queue.push(nb);
      }
    }
  }

  near(point: number): readonly number[] {
    return this.at.get(point) ?? EMPTY;
  }

  /** Spell book: circle `id` moves to c with radius r (it is put on the points round its new place; its old points
   * keep it too, which only costs a distance check there). */
  place(id: number, c: readonly number[], r: number, startPoint: number): void {
    this.x[id] = c[0]; this.y[id] = c[1]; this.z[id] = c[2];
    this.r[id] = r;
    const reach = r + UNIT_RULES.bodyR + UNIT_RULES.obstacleSpace + unitsFromCm(230);
    const first = this.g.nearest(c, startPoint);
    const seen = new Set<number>([first]);
    const queue = [first];
    while (queue.length) {
      const p = queue.pop() as number;
      let l = this.at.get(p);
      if (!l) this.at.set(p, (l = []));
      if (!l.includes(id)) l.push(id);
      for (let k = this.g.nStart[p]; k < this.g.nStart[p + 1]; k++) {
        const nb = this.g.nList[k];
        if (seen.has(nb)) continue;
        seen.add(nb);
        if (this.g.d2(nb, c) <= reach * reach) queue.push(nb);
      }
    }
  }
}
const EMPTY: readonly number[] = [];

const NO_PUSH: V = [0, 0, 0];
/** Step 207: the sides of an enemy, from the way one comes: cos and sin x Q, the nearest first (45 degrees apart). */
const ROUND: readonly (readonly [number, number])[] = [[1024, 0], [724, 724], [724, -724], [0, 1024], [0, -1024], [-724, 724], [-724, -724], [-1024, 0]];

/** How deep (cm, negative) a bed is so far out from the water's edge. */
function lineOf(bed: readonly (readonly [number, number])[], out: number): number {
  for (let k = 1; k < bed.length; k++) if (out <= bed[k][0]) return bed[k - 1][1] + Math.trunc(((bed[k][1] - bed[k - 1][1]) * (out - bed[k - 1][0])) / (bed[k][0] - bed[k - 1][0]));
  return bed[bed.length - 1][1];
}

// ---------------------------------------------------------------- the units
export class Units {
  readonly list: Unit[] = [];
  readonly graph = new PointGraph();
  /** Step 81: per point, 0 not desert, 1 Sunscar, 2 Sunscar near an oasis (desert.ts DESERT_RULES). */
  readonly dry: Uint8Array;
  /** Step 88: per point, 1 on a lookout (Table Rock's top), 2 by the Great Waterhole (Kin work faster). */
  readonly mark: Uint8Array;
  /** Step 83: per walking-graph point, 1 in jungle undergrowth (slower, sees less, hides). */
  readonly undergrowth: Uint8Array;
  /** Step 96: per walking-graph point on Stonecrown, 1 loose stone (slower), 2 open high ground (sees further). */
  readonly stone: Uint8Array;
  /** Step 98: per walking-graph point on Saltshore, 1 firm damp sand (quicker), 2 loose dune sand (slower), 3 dry beach. */
  readonly shore: Uint8Array;
  /** Step 85: per walking-graph point, 1 on open Goldgrass (quicker going). */
  readonly openGrass: Uint8Array;
  /** Step 86: per walking-graph point, 1 on Frostmoor snow (slower going). */
  readonly snow: Uint8Array;
  /** Step 90: per walking-graph point, 1 in the Mirefen's reeds and mist (slower on the mud, sees less, hides). */
  readonly mire: Uint8Array;
  /** Step 92: per walking-graph point, 1 on an Ashlands hot vent (it hurts to stand there). */
  readonly vent: Uint8Array;
  /** Step 25: the combat overhaul's proposed rules (COMBAT2: pairs, flanks, blocks, nerve ...); the Combat Arena only. */
  combat2 = false;
  private readonly rng: Rng;
  private readonly fixed: ObstacleMap;
  private readonly huts: ObstacleMap;
  /** Step 9a: fallen trunks (rebuilt when they change). */
  private readonly trunks: ObstacleMap;
  private readonly maps: ObstacleMap[];
  private trunkVersion = -1;
  private hutVersion = -1;
  /** Step 9a: trees as wood (states, logs, woodpiles), and paths over the grid. */
  readonly woods: Woods;
  readonly paths: PathFinder;
  /** Step 12a: mana, charging, the land spells and lava. */
  readonly spells: Spells;
  /** Step 62: the Watcher Heads (ancient sites: Kin pray there for spell charges). */
  readonly heads: Heads;
  /** Step 64: the Hall of the First Ones on its rock (null: no spot for it). */
  readonly hall: Hall | null;
  /** Step 65: the Sky Stone in its crater (null: no spot for it), and Starwyrms on the hunt. */
  readonly sky: SkyStone | null;
  readonly wyrms: Wyrm[] = [];
  /** Step 12a: uprooted trees, removed when their topple is over (tree, tick); buildings being wrecked (id, next step). */
  private readonly uprooting: [number, number][] = [];
  private readonly wrecks: [number, number][] = [];
  private pathLayout = -1;
  /** Spell book: where Wildwood looks for its next spare tree place. */
  private wildNext = 0;
  /** Per village: its woodpile (building id, where carriers put the log down). */
  readonly piles: (Store | null)[] = [];
  /** Step 144: per village, every place its wood can lie: the woodpile first, then its finished Storehouses (by id). */
  readonly stores: Store[][] = [];
  /** Step 144: every store by building id, and the standing search of each (made when first needed). */
  private readonly storeById = new Map<number, Store>();
  private readonly fields = new Map<number, Search>();
  /** Step 144: food: the groves and the Storehouses' baskets. */
  readonly food = new Food();
  /** Searches units are waiting on (released when the last has read its path). */
  private readonly searchRefs = new Map<Search, number>();
  private nextId = 1;
  /** Unit buckets by point (index into list, -1 ends), rebuilt each tick. */
  private readonly head: Int32Array;
  private readonly next: number[] = [];
  /** Step 45: each unit's point when bucketed (-1: not bucketed), and the points holding someone who moved this push pass. */
  private readonly bpt: number[] = [];
  private readonly dirty: Uint8Array;
  private readonly dirtyList: number[] = [];
  /** Ticks of steering and moving, for the budget overlay (counted by the caller). */
  version = 0;
  /** Ticks stepped. */
  private tickNo = 0;
  /** Step 7c: the ground mix's reach (units): about a grid step and a third. */
  private readonly cell: number;
  /** Step 247: the finished Campfires (by building id, in the order they were built) with the places at them. */
  readonly hearths = new Map<number, Hearth>();
  // ---- village life (step 7b2)
  /** Per point: the village whose friendly area it is in, or -1. */
  readonly safe: Int8Array;
  /** Per village: its friendly points (in order out from the centre), and its places to stroll to by kind. */
  private readonly safeList: number[][] = [];
  private readonly places: { centre: number[]; campfire: number[]; trees: number[]; shore: number[]; doors: number[] }[] = [];
  /** Talk groups, in the order they formed. */
  readonly groups = new Map<number, TalkGroup>();
  private nextGroup = 1;
  /** Per village: Kin living village life, standing / strolling / talking (kept up to date within a tick). */
  private lifeCount: number[][] = [];
  // ---- step 9b
  /** Per village: the Busy village option (1 on). */
  readonly busy: number[] = [];
  /** Step 102, per village: enemies its people killed (for the end screen). */
  readonly kills: number[] = [];
  /** Step 102, per village: logs its Kin cut, and spells its Spiritcaller cast. */
  readonly logsCut: number[] = [];
  readonly casts: number[] = [];
  /** Per point: bit v set where village v may place buildings (step 50: territories overlap and are shared). */
  readonly zone: Uint8Array;
  /** Step 50: scratch for spread(). */
  private readonly spreadRem: Int16Array;
  /** Step 16a: per point, bit v where village v's Docks may stand (BUILD.dockSteps out from its placing area). */
  readonly dockZone: Uint8Array;
  /** Step 16b: per point, bit v near village v's area (BUILD.towerSteps out): where the rival looks for outposts. Step
   *  50: Towers themselves may stand anywhere on the map. */
  readonly towerZone: Uint8Array;
  /** Step 16a: canoes and balloons. */
  readonly vessels: Vessels;
  /** Recent births (newest last, at most 32), for the renderer: the Kin, its Hut, the tick. */
  readonly births: { id: number; hut: number; tick: number }[] = [];
  /** Per Hut (building id): its residents, capacity, and the tribe's numbers per village (counted every housing pass). */
  readonly residents = new Map<number, number>();
  /** Per Hut, how many people are inside it at the moment. */
  readonly occupants = new Map<number, number>();
  readonly housing: number[] = [];
  /** Step 196: per village, how many of its people have a home. */
  readonly housed: number[] = [];
  readonly population: number[] = [];
  /** Step 43: each tribe's population limit (the match setup's choice; births stop there). */
  popCap: number = BUILD.popCap;
  /** Step 80: Call of Kin stops at the population limit (on in matches with wild men; off in the test range). */
  wildCap = false;
  /** Sites' places, by building id (fixed once placed). */
  private readonly infos = new Map<number, SiteInfo>();
  /** Buildings by id (rebuilt when the layout changes). */
  private readonly byBuilding = new Map<number, Building>();
  private byBuildingLayout = -1;

  constructor(
    private readonly terrain: Terrain,
    trees: TreeList,
    private readonly boulders: BoulderList,
    private readonly buildings: Buildings,
    seed: number,
    private readonly clock: DayClock = new DayClock(),
  ) {
    this.rng = new Rng((seed ^ 0x4b1e7) | 0);
    this.head = new Int32Array(this.graph.count).fill(-1);
    this.dirty = new Uint8Array(this.graph.count);
    {
      const g0 = this.graph, n0 = g0.nList[g0.nStart[0]];
      this.cell = Math.trunc((isqrt(dist2([g0.pos[0], g0.pos[1], g0.pos[2]], [g0.pos[n0 * 3], g0.pos[n0 * 3 + 1], g0.pos[n0 * 3 + 2]])) * 4) / 3);
    }
    // Step 81: which points are desert (and near an oasis), for the desert's twists.
    this.dry = desertPoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.desert);
    this.undergrowth = junglePoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages);
    this.mark = savannaMarks(this.graph.count, this.graph.face, this.graph.idx, terrain.savanna);
    // (Step 99: and by Leviathan's Rest.)
    markLeviathan(this.mark, this.graph.face, this.graph.idx, terrain.shoreMarks);
    this.openGrass = savannaPoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages);
    this.snow = snowPoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages);
    this.mire = mirePoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages, terrain.mire);
    this.vent = ventPoints(this.graph.count, this.graph.face, this.graph.idx, terrain.ash);
    this.fixed = new ObstacleMap(this.graph);
    this.huts = new ObstacleMap(this.graph);
    this.trunks = new ObstacleMap(this.graph);
    this.props = new ObstacleMap(this.graph);
    this.maps = [this.fixed, this.huts, this.trunks, this.props];
    this.woods = new Woods(trees, this.graph, (pt) => this.heightAt(pt));
    this.paths = new PathFinder(this.graph, (pt) => this.heightAt(pt), (pt) => this.wetAt(pt), (pt) => this.groundPct(pt), (pt) => this.wadesAt(pt), (a, b) => this.sinksBetween(a, b));
    const g = this.graph;
    const treePoints = new Set<number>();
    for (let k = 0; k < trees.count; k++) {
      const c = [trees.pos[k * 3], trees.pos[k * 3 + 1], trees.pos[k * 3 + 2]];
      const pt = g.idOf[trees.face[k]][pointIndex(trees.i[k], trees.j[k])];
      // Spell book: a spare place (Wildwood) blocks nothing until a tree grows there (same index as its tree).
      const spare = k >= trees.count - trees.wild;
      this.fixed.add(spare ? [0, 0, 0] : c, spare ? 0 : UNIT_RULES.trunkR, pt);
      if (!spare) treePoints.add(pt);
    }
    for (let k = 0; k < boulders.count; k++) {
      const c = [boulders.pos[k * 3], boulders.pos[k * 3 + 1], boulders.pos[k * 3 + 2]];
      // The part above ground is a little narrower than the stone (it is sunk).
      this.fixed.add(c, unitsFromCm(Math.floor((boulders.diamCm[k] * 42) / 100)), g.idOf[boulders.face[k]][pointIndex(boulders.i[k], boulders.j[k])]);
    }
    // Step 64: the Hall of the First Ones: its rock raised first (the heads keep away from it).
    this.hall = this.placeHall(trees, boulders);
    if (this.hall) {
      const H = this.hall, f = this.hallFrame();
      this.fixed.add(H.p, unitsFromCm(HALL_RULES.altarCm), H.point);
      for (let k = 0; k < HALL_RULES.pillars; k++) {
        const [x, z] = polarCm(HALL_RULES.ringCm, Math.trunc((k * 60) / HALL_RULES.pillars));
        const q = Units.local(f, x, z);
        this.fixed.add(q, unitsFromCm(HALL_RULES.pillarCm), g.nearest(q, H.point));
      }
      const N1 = N + 1, ix = g.idx[H.point];
      this.buildings.blockStone(g.face[H.point], ix % N1, Math.trunc(ix / N1), 5);
    }
    // Step 62: the Watcher Heads stand where nothing else does (placed after the trees and boulders), and block walking.
    this.heads = new Heads(this.placeHeads(), seed, this.terrain.villages.length);
    for (const h of this.heads.list) {
      this.fixed.add(h.p, unitsFromCm(HEAD_RULES.stoneCm), h.point);
      // Nothing is built over it or its kneeling rings (about 6 m round).
      const N1 = N + 1, ix = this.graph.idx[h.point];
      this.buildings.blockStone(this.graph.face[h.point], ix % N1, Math.trunc(ix / N1), 3);
    }
    // Step 65: the Sky Stone's crater, placed last (the heads and the Hall keep their spots), blocks building round it.
    this.sky = this.placeSky(trees, boulders);
    if (this.sky) {
      const S = this.sky;
      this.fixed.add(S.p, unitsFromCm(SKY_RULES.stoneCm), S.point);
      const N1 = N + 1, ix = g.idx[S.point];
      this.buildings.blockStone(g.face[S.point], ix % N1, Math.trunc(ix / N1), 3);
    }
    // Step 96: Stonecrown's loose stone and high ground (after the crater, which lowers some of it).
    this.stone = stonePoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages, terrain.highland);
    // Step 98: Saltshore's firm and loose sand.
    this.shore = shorePoints(this.graph.count, this.graph.face, this.graph.idx, terrain.map.kind, terrain.heights, terrain.villages);
    this.safe = new Int8Array(g.count).fill(-1);
    this.buildFriendlyAreas(treePoints);
    this.zone = new Uint8Array(g.count);
    this.dockZone = new Uint8Array(g.count);
    this.towerZone = new Uint8Array(g.count);
    this.spreadRem = new Int16Array(g.count);
    this.buildZones();
    // Step 64j: canoes can't pass the Needle Stacks: every point within a pillar's radius + 2.5 m is no water to sail.
    const reef = new Uint8Array(this.graph.count);
    for (let k = 0; k < boulders.count; k++) {
      if (boulders.kind[k] !== KIND_NEEDLE) continue;
      const c = [boulders.pos[k * 3], boulders.pos[k * 3 + 1], boulders.pos[k * 3 + 2]];
      const r = unitsFromCm(Math.trunc(boulders.diamCm[k] / 2) + 250);
      for (let pt = 0; pt < this.graph.count; pt++) if (dist2([this.graph.pos[pt * 3], this.graph.pos[pt * 3 + 1], this.graph.pos[pt * 3 + 2]], c) <= r * r) reef[pt] = 1;
    }
    this.vessels = new Vessels(this.graph, (pt) => this.heightAt(pt), (pt) => this.paths.blocked[pt] !== 0, reef, (pt) => this.footing(pt), (pt) => this.landRound(pt));
    this.spells = new Spells({
      graph: this.graph,
      heightAt: (pt) => this.heightAt(pt),
      setHeight: (pt, h) => this.putHeight(pt, h),
      groundChanged: (pts, final, before, ride) => this.groundChanged(pts, final, before, ride),
      lavaReached: (pt, v) => this.lavaReached(pt, v),
      lavaCooled: (pts) => { for (const pt of pts) this.paths.setHot(pt, false); },
      manaCounts: (v) => this.manaCounts(v),
      skyOver: (v) => {
        const her = this.list.find((u) => u.type === CALLER && u.village === v && u.state === ALIVE && !u.phantomT);
        // Step 163: and whether it is night there.
        return her ? this.skyAt(her.p) | (this.dayNight && this.dayNight.at(her.p, this.tickNo) >= 50 ? SKY_NIGHT : 0) : 0;
      },
      strengthAt: (spell, at) => this.strengthAt(spell, at),
      manaTakers: (v) => this.manaTakers(v),
      quake: (at, r, village, wave) => this.quake(at, r, village, wave),
      rift: (at, pts, village) => this.rift(at, pts, village),
      shoveOff: (a, b, r, d, v) => this.shoveOff(a, b, r, d, v),
      block: (pts, on) => { for (const pt of pts) this.paths.setHot(pt, on); },
      wave: (at, r, d, v) => this.wave(at, r, d, v),
      strike: (at, v) => this.starStrike(at, v),
      heave: (at, v) => this.heave(at, v),
      lavaBomb: (at, v) => this.lavaBomb(at, v),
      bombAim: (at, r, v, seed, fly) => this.bombAim(at, r, v, seed, fly),
      floodHurt: (flooded, hurt) => this.floodHurt(flooded, hurt),
      wildwood: (at, seed) => this.wildwood(at, seed),
      bless: (spell, v, at, r, until) => this.bless(spell, v, at, r, until),
      skySpear: (at, v) => this.skySpear(at, v),
      emberStone: (at, v) => this.emberStone(at, v),
      emberBurn: (at, r, v, ignite) => this.emberBurn(at, r, v, ignite),
      curse: (spell, v, at, r, until) => this.curse(spell, v, at, r, until),
      mind: (spell, v, at) => this.mind(spell, v, at),
      travel: (spell, v, from, at) => this.travel(spell, v, from, at),
      gather: (v) => this.gather(v),
    }, this.terrain.villages.length);
    for (let v = 0; v < this.terrain.villages.length; v++) {
      this.busy.push(1); // step 12b: Kin work on their own, on by default
      this.kills.push(0);
      this.logsCut.push(0);
      this.casts.push(0);
      this.housing.push(0);
      this.housed.push(0);
      this.population.push(0);
      this.kinPop.push(0);
      this.warPop.push([0, 0, 0, 0, 0]);
    }
  }

  // ---------------------------------------------------------------- step 12a: praying, casting, the ground changing
  /** Step 158: the match's weather (World sets it): the sky over a Spiritcaller, and over where a Sky Spear lands. */
  weather: Weather | null = null;
  /** Step 163: the match's day and night (World sets it): some spells charge faster in the dark. */
  dayNight: { at(p: readonly number[], tick: number): number } | null = null;

  /** Step 158: the sky over a place (SKY_ bits), `ahead` ticks from now. */
  skyAt(p: readonly number[], ahead = 0): number {
    const W = this.weather;
    if (!W) return 0;
    const g = this.graph, pt = g.nearest(p, g.locate(p));
    return W.skyAt([p[0], p[1], p[2]], this.tickNo + ahead, this.terrain.terrainAt(g.face[pt], g.idx[pt]), this.heightAt(pt));
  }

  /** Step 158: how strong a spell is on the ground at a place (per cent, spellNature.ts). */
  strengthAt(spell: number, at: readonly number[]): number {
    return strengthOn(spell, this.terrainOf(at));
  }

  /** Step 158: the terrain at a place (planetSettings.ts). */
  terrainOf(at: readonly number[]): number {
    const g = this.graph, pt = g.nearest(at, g.locate(at));
    return this.terrain.terrainAt(g.face[pt], g.idx[pt]);
  }

  /** Step 135: who makes a village's mana, by what they are doing (never a phantom or a Wanderer). */
  manaCounts(v: number): ManaCounts {
    const c: ManaCounts = { caller: 0, praying: 0, working: 0, resting: 0, idle: 0, homeless: 0, light: 0, warMoving: 0, warIdle: 0 };
    for (const u of this.list) {
      if (u.village !== v || u.state !== ALIVE || u.phantomT || u.role === ROLE_WANDERER) continue;
      if (u.type === CALLER) c.caller++;
      if (u.type !== KIN) continue;
      // Step 247: whoever lives in a home a fire lights gives its share of that light, wherever it is now.
      if (u.homeId) c.light += this.homeLight.get(u.homeId) ?? 0;
      if (isWarrior(u)) {
        // (Elliott: units resting at a Campfire give a little.)
        if (u.hearth && u.acting && this.sentToFire(u)) c.resting++;
        else if (u.walking) c.warMoving++;
        else c.warIdle++;
      } else if (this.prayingAt(u) && u.acting) {
        // Step 208: at prayer (once it kneels).
        c.praying++;
      } else if (this.atWork(u)) {
        // Step 196: someone with no home makes half as much.
        if (u.homeId) c.working++;
        else c.homeless++;
      } else if ((u.stay && u.inside) || (u.homeId && u.order === ORDER_WANDER)) c.resting++; // In a Hut, or at home in the village.
      else c.idle++;
    }
    const springs = this.springs.heldBy(v);
    if (springs) c.springs = springs;
    return c;
  }

  /** Step 135: a Kin on a job: chopping, building, hauling, crafting a vessel, at a Watcher Head, cracking the Sky Stone, dancing. */
  private atWork(u: Unit): boolean {
    if (u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_HAUL || u.order === ORDER_GATHER || u.order === ORDER_TRADE || this.staff.has(u.id) || u.craft) return true;
    if (u.order === ORDER_ACT) return u.act !== DO_FIGHT && u.act !== DO_FLEE;
    return u.order === ORDER_WANDER && u.eve === EVE_DANCE && u.acting;
  }

  /** Step 135: a village's lodges with a Kin training inside that are switched on. */
  manaTakers(v: number): ManaTaker[] {
    const out: ManaTaker[] = [];
    for (const q of this.lodgeQ.values()) {
      if (q.off || q.got >= q.need || !this.byId(q.ids[0] ?? 0)?.inside) continue;
      const b = this.building(q.lodge);
      if (!b || !this.lodgeReady(b) || this.villageOfSite(b) !== v) continue;
      out.push({ need: q.need - q.got, most: Math.ceil(q.need / WAR.trainMinTicks), give: (m) => (q.got += m) });
    }
    return out;
  }

  /** Step 12a: where a village's Spirit Circle totem stands (sphere position), or null (the renderer's prayer motes). */
  totemOf(v: number): V | null {
    const b = this.circleOf(v);
    if (!b) return null;
    const [tx, tz] = polarCm(CIRCLE_LAYOUT.totemR, CIRCLE_LAYOUT.totemA);
    return Units.local(this.siteFrame(b), tx, tz);
  }

  /** Step 12a: the middle of a village's Spirit Circle (sphere position), or null (right-click to pray). */
  circleCentreOf(v: number): V | null {
    const b = this.circleOf(v);
    return b ? this.siteFrame(b).c : null;
  }

  /** A village's Spirit Circle (finished), or undefined. */
  circleOf(v: number): Building | undefined {
    for (const b of this.buildings.list)
      if (b.type === CIRCLE && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && this.villageOfSite(b) === v) return b;
    return undefined;
  }

  /** Step 208: the Spirit Circle a Kin prays at or is on its way to for that (its id), or 0. */
  prayingAt(u: Unit): number {
    return u.type === KIN && u.order === ORDER_ACT && u.act === DO_PRAY && u.actId > 0 && u.actId < HEAD_RULES.idBase ? u.actId : 0;
  }

  /** Step 208: a village's Kin at prayer, or on their way there. */
  prayersOf(v: number): Unit[] {
    return this.list.filter((u) => u.village === v && u.state === ALIVE && this.prayingAt(u) !== 0);
  }

  /** Step 247 (Elliott: Kin pray by themselves): how many Kin of a village do, beside those its player sent. */
  prayersWanted(v: number): number {
    return Math.max(MANA.leastPrayers, Math.trunc((this.population[v] * MANA.prayPct) / 100));
  }

  /**
   * Once a second, by day: the Kin a village keeps at prayer at its Spirit Circle. When some are missing the nearest idle
   * ones go; the last few Kin are left alone. Too many:
   * the newest get up. Those sent by the player (`self` 0) stay whatever their number.
   */
  private callToPrayer(v: number): void {
    const own = this.prayersOf(v).filter((u) => u.self === 1);
    // (Elliott: by day; at night they sleep.)
    for (const u of own) if (this.homeTime(u)) this.goLife(u);
    const short = this.prayersWanted(v) - own.length;
    if (short < 0) for (const u of own.slice(short)) this.goLife(u);
    if (short <= 0) return;
    const c = this.circleCentreOf(v);
    if (!c) return;
    const kin = this.list.filter((u) => u.village === v && this.trainable(u) && this.prayingAt(u) === 0);
    const room = Math.min(short, kin.length - MANA.leaveKin);
    if (room <= 0) return;
    const can = kin.filter((u) => u.order === ORDER_WANDER && !this.staff.has(u.id) && !this.homeTime(u) && !u.vessel && !u.board && !u.craft && !u.log && !u.inside && !u.listen && !u.moveIn && u.sickT <= this.tickNo && u.fearT <= this.tickNo && !u.queue.length);
    can.sort((a, b) => dist2(a.p, c) - dist2(b.p, c) || a.id - b.id);
    const ids = can.slice(0, room).map((u) => u.id);
    if (!ids.length) return;
    this.pray(ids);
    for (const id of ids) {
      const u = this.byId(id)!;
      if (this.prayingAt(u)) u.self = 1;
    }
  }

  /**
   * Kin kneel and pray at their Spirit Circle: places in rings inside the horseshoe (1.6 and 2.6 m from its middle)
   * and round it (4.6 m out, every 1.2 m), about 1.1 m apart, facing the totem; the nearest Kin to the nearest place.
   */
  private pray(ids: readonly number[]): void {
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u));
    const byV = new Map<number, Unit[]>();
    for (const u of us) {
      const l = byV.get(u.village);
      if (l) l.push(u);
      else byV.set(u.village, [u]);
    }
    for (const [v, list] of byV) {
      const b = this.circleOf(v);
      if (!b) continue;
      const f = this.siteFrame(b);
      const [tx, tz] = polarCm(CIRCLE_LAYOUT.totemR, CIRCLE_LAYOUT.totemA);
      const totem = Units.local(f, tx, tz);
      // Places already taken by Kin praying here.
      const taken: V[] = [];
      for (const w of this.list) if (w.order === ORDER_ACT && w.act === DO_PRAY && w.actId === b.id && !list.includes(w)) taken.push([w.target[0], w.target[1], w.target[2]]);
      const slots: V[] = [];
      let start = this.graph.locate(f.c);
      for (const r of [160, 260, 460, 580, 700, 820, 940]) {
        const n = Math.max(3, Math.trunc((6283 * r) / 1000 / 110));
        for (let k = 0; k < n && slots.length < list.length + taken.length + 40; k++) {
          const a = Math.trunc((k * 60) / n);
          const [x, z] = polarCm(r, (a + (r === 160 ? 0 : 1)) % 60);
          // Not in front of the Spiritcaller's own place.
          if (r === 160 && z > 60) continue;
          const q = Units.local(f, x, z);
          const point = this.graph.nearest(q, start);
          start = point;
          if (!this.free(q, point, unitsFromCm(10)) || this.wetAt(point) < UNIT_RULES.waterCm) continue;
          if (taken.some((t) => dist2(t, q) < unitsFromCm(60) * unitsFromCm(60))) continue;
          slots.push(q);
        }
        if (slots.length >= list.length) break;
      }
      list.sort((a, b2) => dist2(a.p, f.c) - dist2(b2.p, f.c) || a.id - b2.id);
      const free = slots.map(() => true);
      for (const u of list) {
        let best = -1;
        for (let k = 0; k < slots.length; k++) if (free[k] && (best < 0 || dist2(u.p, slots[k]) < dist2(u.p, slots[best]))) best = k;
        if (best < 0) break;
        free[best] = false;
        this.clearWork(u, true);
        this.leaveLife(u);
        this.stopAct(u);
        u.self = 0;
        u.act = DO_PRAY;
        u.order = ORDER_ACT;
        u.running = true;
        u.actId = b.id;
        this.setTarget(u, slots[best]);
        this.seek(u, slots[best]);
        u.face[0] = totem[0]; u.face[1] = totem[1]; u.face[2] = totem[2];
      }
    }
  }

  // ---------------------------------------------------------------- step 62: Watcher Heads
  /**
   * Where the Watcher Heads stand: one between every pair of village sites (6 with 4 sites), about as far from both
   * (within fairCm) and as near the half-way point as can be (it is often sea), on dry, gentle ground with nothing
   * within a few metres, far from every village and from each other. With no such spot within searchCm, a second try
   * looks twice as far (villages half as far); a pair with none there either gets no head.
   */
  private placeHeads(): { point: number; p: [number, number, number]; pair: number }[] {
    const R2 = HEAD_RULES, g = this.graph;
    const at = (pt: number): V => [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const vs = this.terrain.villages.map((c) => at(g.idOf[c.face][pointIndex(c.i, c.j)]));
    const out: { point: number; p: [number, number, number]; pair: number }[] = [];
    const apart = unitsFromCm(R2.apartCm);
    const clear = unitsFromCm(450), fair = unitsFromCm(R2.fairCm), hallAway = unitsFromCm(4000);
    for (let a = 0; a < vs.length; a++)
      for (let b = a + 1; b < vs.length; b++)
        for (const wide of [1, 2]) {
          // A second, wider try (twice the search, villages half as far) when the first finds no spot.
          if (wide === 2 && out.some((o) => o.pair === a * 8 + b)) break;
          const search = unitsFromCm(R2.searchCm * wide), away = unitsFromCm(Math.trunc(R2.awayFromVillageCm / wide));
          const mid = onSphere([vs[a][0] + vs[b][0], vs[a][1] + vs[b][1], vs[a][2] + vs[b][2]]);
          // Every point about as far from both villages (within `fair`) and within `search` of the half-way point; the
          // nearest to it wins (the half-way point is often sea: then the nearest fair land).
          let best = -1, bestD = 0;
          for (let pt = 0; pt < g.count; pt++) {
            const p = at(pt);
            const d = dist2(p, mid);
            if (d > search * search || (best >= 0 && (d > bestD || (d === bestD && pt > best)))) continue;
            const h = this.heightAt(pt);
            if (h < 150 || this.wetAt(pt) < 150 || Math.abs(isqrt(dist2(p, vs[a])) - isqrt(dist2(p, vs[b]))) > fair) continue;
            let gentle = true;
            for (let n = g.nStart[pt]; gentle && n < g.nStart[pt + 1]; n++) {
              const hn = this.heightAt(g.nList[n]);
              if (hn < 100 || Math.abs(hn - h) > 120) gentle = false;
            }
            if (!gentle || !this.free(p, pt, clear)) continue;
            if (vs.some((v) => dist2(v, p) < away * away) || out.some((o) => dist2(o.p, p) < apart * apart)) continue;
          if (this.hall && dist2(this.hall.p, p) < hallAway * hallAway) continue;
            best = pt;
            bestD = d;
          }
          if (best >= 0) out.push({ point: best, p: at(best), pair: a * 8 + b });
        }
    return out;
  }

  /**
   * People kneel and pray round a Watcher Head (refused while it sleeps): places in rings round it about 1.1 m apart,
   * facing it; the nearest to the nearest place. Step 217 (Elliott): anyone of a tribe's, not only Kin: warriors and the
   * Spiritcaller pray as well as they do. Step 280: from SPRING_ID on, a Spirit Spring (refused to a tribe whose own it is
   * already, whole).
   */
  private worship(ids: readonly number[], headId: number): void {
    const spring = this.springs.list[headId - SPRING_ID], h = spring ?? this.heads.list[headId];
    if (!h || (!spring && !this.heads.awake(this.heads.list[headId]))) return;
    const list = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.role !== ROLE_WANDERER && !u.phantomT && !u.vessel && !this.casting(u) && (!spring || this.springs.wants(spring, u.village)));
    if (!list.length) return;
    const actId = HEAD_RULES.idBase + headId, g = this.graph;
    const c: V = [h.p[0], h.p[1], h.p[2]];
    const n0 = g.nList[g.nStart[h.point]];
    const z = scaleTo(tangent([g.pos[n0 * 3] - c[0], g.pos[n0 * 3 + 1] - c[1], g.pos[n0 * 3 + 2] - c[2]], c), Q);
    const f = { c, x: scaleTo(crossR(c, z), Q), z };
    const taken: V[] = [];
    for (const w of this.list) if (w.order === ORDER_ACT && w.act === DO_PRAY && w.actId === actId && !list.includes(w)) taken.push([w.target[0], w.target[1], w.target[2]]);
    const slots: V[] = [];
    let start = h.point;
    for (const r of spring ? SPRING_RULES.rings : HEAD_RULES.rings) {
      const n = Math.max(6, Math.trunc((6283 * r) / 1000 / 110));
      for (let k = 0; k < n; k++) {
        const [x, zz] = polarCm(r, Math.trunc((k * 60) / n));
        const q = Units.local(f, x, zz);
        const point = this.graph.nearest(q, start);
        start = point;
        if (!this.free(q, point, unitsFromCm(10)) || this.wetAt(point) < UNIT_RULES.waterCm) continue;
        if (taken.some((t) => dist2(t, q) < unitsFromCm(60) * unitsFromCm(60))) continue;
        slots.push(q);
      }
      if (slots.length >= list.length) break;
    }
    list.sort((a, b) => dist2(a.p, c) - dist2(b.p, c) || a.id - b.id);
    const free = slots.map(() => true);
    for (const u of list) {
      let best = -1;
      for (let k = 0; k < slots.length; k++) if (free[k] && (best < 0 || dist2(u.p, slots[k]) < dist2(u.p, slots[best]))) best = k;
      if (best < 0) break;
      free[best] = false;
      if (this.armedUnit(u)) {
        if (u.order === ORDER_CAST) this.endCast(u);
        this.leaveWar(u);
        this.setPost(u, slots[best]);
        u.walking = false;
      }
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      u.act = DO_PRAY;
      u.order = ORDER_ACT;
      u.running = true;
      u.actId = actId;
      this.setTarget(u, slots[best]);
      this.seek(u, slots[best]);
      u.face[0] = c[0]; u.face[1] = c[1]; u.face[2] = c[2];
    }
  }

  // ---------------------------------------------------------------- step 280: Spirit Springs
  /** The Spirit Springs (none until a match with food begins). */
  readonly springs = new Springs();

  /**
   * Lays out the Spirit Springs at the start of a match: each where the two tribes nearest to it have about as far to walk,
   * not too far, spread over the planet, and shared out evenly between the tribes. The ground there is made level.
   */
  placeSprings(sides: readonly number[]): void {
    const S = SPRING_RULES, g = this.graph, want = S.count[Math.min(4, sides.length)];
    if (!want) return this.springs.place([], this.terrain.villages.length);
    const u = unitsFromCm, at = (pt: number): V => [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const cm = (a: readonly number[], b: readonly number[]): number => Math.trunc((isqrt(dist2(a, b)) * 1000) / u(1000));
    const homes = sides.map((v) => this.villagePos(v)), walks = homes.map((c) => this.paths.walkFrom(g.nearest(c, g.locate(c))));
    const off: [readonly number[], number][] = [
      ...this.terrain.villages.map((_, v): [readonly number[], number] => [this.villagePos(v), S.villageCm]),
      ...this.food.groves.map((o): [readonly number[], number] => [o.p, S.foodCm]),
      ...[...this.heads.list, ...(this.sky ? [this.sky] : []), ...(this.hall ? [this.hall] : [])].map((o): [readonly number[], number] => [o.p, S.siteCm + (o === this.hall ? HALL_RULES.talusCm : 0)]),
      ...this.buildings.list.filter((b) => b.state !== DESTROYED).map((b): [readonly number[], number] => [this.info(b).c, S.siteCm]),
    ];
    const fixed = this.fixedGround([]);
    // Every place one could lie: its two nearest tribes (by the walk there; over water, a longer way as the bird flies).
    const cands: { pt: number; p: V; a: number; b: number; cost: number }[] = [];
    for (let pt = 0; pt < g.count; pt++) {
      if (fixed[pt] < 2 || this.heightAt(pt) < 150 || this.paths.blocked[pt]) continue;
      const p = at(pt);
      if (!this.free(p, pt, u(300)) || off.some(([q, r]) => dist2(p, q) < u(r) * u(r))) continue;
      const far = homes.map((c, k) => (walks[k][pt] >= 0 ? walks[k][pt] : 10000 + cm(p, c) * 2)), order = far.map((_, k) => k).sort((x, y) => far[x] - far[y] || x - y);
      const [a, b] = order;
      cands.push({ pt, p, a, b, cost: 4 * (far[b] - far[a]) + ((far[a] + far[b]) >> 1) });
    }
    const near = sides.map(() => 0), out: typeof cands = [];
    const rough = new Map<number, number>();
    const uneven = (pt: number): number => {
      let lo = Infinity, hi = -Infinity;
      if (!rough.has(pt)) {
        for (const [q] of Spells.disc(g, pt, at(pt), u(S.easeCm))) {
          const h = this.paths.isDry(q) && this.heightAt(q) >= FOOD.minHeightCm ? this.heightAt(q) : -10000; // (No shore is shaped.)
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        rough.set(pt, hi - lo);
      }
      return rough.get(pt)!;
    };
    while (out.length < want) {
      const scored = cands.map((c, k): [number, number] => {
        let gap: number = S.spreadCm;
        for (const o of out) gap = Math.min(gap, cm(o.p, c.p));
        return [gap < S.apartCm ? Infinity : c.cost + (S.spreadCm - gap) * 2 + S.shareCm * (near[c.a] + near[c.b]), k];
      }).filter((s) => s[0] < Infinity).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      // Of the best ones on even ground, one in the open: trees close by hide the pool.
      const even: [number, number][] = [];
      for (const [cost, k] of scored) {
        if (uneven(cands[k].pt) <= S.reliefCm) even.push([cost + S.treeCm * this.treesNear(cands[k].p, u(S.openCm)), k]);
        if (even.length >= S.choices) break;
      }
      const got = even.sort((x, y) => x[0] - y[0] || x[1] - y[1])[0];
      if (!got) break;
      const c = cands[got[1]];
      out.push(c);
      near[c.a]++;
      near[c.b]++;
    }
    const moved: number[] = [];
    for (const o of out) {
      const inner = u(S.flatCm), outer = u(S.easeCm), pts = Spells.disc(g, o.pt, o.p, outer);
      let sum = 0, n = 0;
      for (const [q, d] of pts) if (d <= inner) { sum += this.heightAt(q); n++; }
      const level = Math.trunc(sum / Math.max(1, n));
      for (const [q, d] of pts) {
        const h = this.heightAt(q), w = d <= inner ? 1000 : smooth1000(Math.trunc(((outer - d) * 1000) / (outer - inner)));
        this.putHeight(q, h + Math.trunc(((level - h) * w) / 1000));
        moved.push(q);
      }
      this.easedSpots.push(o.p);
      this.fixed.add(o.p, u(S.stoneCm), o.pt);
      const ix = g.idx[o.pt];
      this.buildings.blockStone(g.face[o.pt], ix % (N + 1), Math.trunc(ix / (N + 1)), 3);
    }
    this.paths.refreshPoints(moved);
    this.rebuildAreas(moved);
    this.springs.place(out.map((o) => ({ point: o.pt, p: o.p, turn: hash32(o.pt, 0x5b21) % 360 })), this.terrain.villages.length);
  }

  // ---------------------------------------------------------------- step 65: the Sky Stone and its Starwyrm
  /**
   * Where the Sky Stone lies: on dry, fairly even land as far from village sites 0 and 1 and about as far from the others (at least
   * awayFromVillageCm from each), away from the Hall and the Watcher Heads, with no tree or boulder in its crater. The
   * crater is dug there: a bowl depthCm deep out to bowlCm, then a low lip out to rimCm meeting the land.
   */
  private placeSky(trees: TreeList, boulders: BoulderList): SkyStone | null {
    const S = SKY_RULES, g = this.graph, vs0 = this.terrain.villages;
    if (vs0.length < 2) return null;
    const at = (pt: number): V => [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const vs = vs0.map((c) => at(g.idOf[c.face][pointIndex(c.i, c.j)]));
    const away = unitsFromCm(S.awayFromVillageCm), hallAway = unitsFromCm(S.awayFromHallCm), headAway = unitsFromCm(4000);
    const rim = unitsFromCm(S.rimCm);
    const cands: [number, number][] = [];
    for (let pt = 0; pt < g.count; pt++) {
      if (this.wetAt(pt) < S.dryCm) continue;
      const p = at(pt);
      let lo = Infinity, hi = 0;
      for (const v of vs) {
        const d = isqrt(dist2(v, p));
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      if (lo < away) continue;
      // Fairest between the first two sites (every match uses them), then as even as it can be for the rest.
      const pair = Math.abs(isqrt(dist2(vs[0], p)) - isqrt(dist2(vs[1], p)));
      if (this.hall && dist2(this.hall.p, p) < hallAway * hallAway) continue;
      if (this.heads.list.some((h) => dist2(h.p, p) < headAway * headAway)) continue;
      cands.push([pair * 30 + (hi - lo), pt]);
    }
    cands.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let best = -1, bestScore = 0;
    for (let k = 0; k < cands.length && k < S.tryBest; k++) {
      const pt = cands[k][1], p = at(pt);
      // The ground in the crater: all dry, not too rough.
      let lo = Infinity, hi = -Infinity;
      // The points within the rim, found by walking out over the grid from the middle.
      const near = [pt], seen = new Set<number>(near);
      for (let qi = 0; qi < near.length; qi++) {
        const q = near[qi], h = Math.min(this.heightAt(q), this.wetAt(q));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        for (let n = g.nStart[q]; n < g.nStart[q + 1]; n++) {
          const m = g.nList[n];
          if (seen.has(m)) continue;
          seen.add(m);
          if (dist2(at(m), p) <= rim * rim) near.push(m);
        }
      }
      if (lo < S.dryCm || hi - lo > S.roughCm) continue;
      let blocked = 0;
      for (let t = 0; t < trees.count - trees.wild; t++) if (dist2(p, [trees.pos[t * 3], trees.pos[t * 3 + 1], trees.pos[t * 3 + 2]]) < rim * rim) blocked++;
      for (let t = 0; t < boulders.count; t++) if (dist2(p, [boulders.pos[t * 3], boulders.pos[t * 3 + 1], boulders.pos[t * 3 + 2]]) < rim * rim) blocked++;
      // Fairness first: each tree or rock in it counts as 4 m of unfairness, and rough ground as 3 m for every metre
      // between its highest and lowest point.
      const score = cands[k][0] + unitsFromCm(blocked * 400 + (hi - lo) * 3) * 30;
      if (best < 0 || score < bestScore) {
        best = pt;
        bestScore = score;
      }
    }
    if (best < 0) return null;
    const c = at(best);
    const ref = this.heightAt(best);
    const pts: number[] = [], dCm: number[] = [];
    for (let pt = 0; pt < g.count; pt++) {
      const d = dist2(at(pt), c);
      if (d > rim * rim) continue;
      pts.push(pt);
      dCm.push(Math.trunc((isqrt(d) * PLANET_RADIUS_M * 100) / R));
    }
    pts.forEach((pt, k) => {
      const d = dCm[k], h0 = this.heightAt(pt);
      let h: number;
      if (d <= S.bowlCm) h = ref - S.depthCm + Math.trunc((S.depthCm * d * d) / (S.bowlCm * S.bowlCm));
      else {
        const t = Math.trunc(((d - S.bowlCm) * 1000) / (S.rimCm - S.bowlCm));
        h = ref + Math.trunc(((h0 - ref) * t) / 1000) + Math.trunc((S.lipCm * 4 * t * (1000 - t)) / 1_000_000);
      }
      this.terrain.setHeight({ face: g.face[pt], i: g.idx[pt] % (N + 1), j: Math.trunc(g.idx[pt] / (N + 1)) }, h);
    });
    return newSkyStone(best, c, Math.trunc(hash32(best, 0x5ca7) % 360), vs0.length);
  }

  /**
   * Step 65: Kin go to hammer at the Sky Stone (refused once it has hatched): places on rings round it about 1.1 m
   * apart, facing it; the nearest Kin to the nearest place.
   */
  private crack(ids: readonly number[]): void {
    const S = this.sky;
    if (!S || S.hatchedAt >= 0) return;
    const list = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u) && u.role === ROLE_KIN && !u.vessel);
    if (!list.length) return;
    const actId = SKY_RULES.actId, g = this.graph;
    const c: V = [S.p[0], S.p[1], S.p[2]];
    const n0 = g.nList[g.nStart[S.point]];
    const z = scaleTo(tangent([g.pos[n0 * 3] - c[0], g.pos[n0 * 3 + 1] - c[1], g.pos[n0 * 3 + 2] - c[2]], c), Q);
    const f = { c, x: scaleTo(crossR(c, z), Q), z };
    const taken: V[] = [];
    for (const w of this.list) if (w.order === ORDER_ACT && w.act === DO_CHOP && w.actId === actId && !list.includes(w)) taken.push([w.target[0], w.target[1], w.target[2]]);
    const slots: V[] = [];
    let start = S.point;
    for (const r of SKY_RULES.rings) {
      const n = Math.max(6, Math.trunc((6283 * r) / 1000 / 110));
      for (let k = 0; k < n; k++) {
        const [x, zz] = polarCm(r, Math.trunc((k * 60) / n));
        const q = Units.local(f, x, zz);
        const point = this.graph.nearest(q, start);
        start = point;
        if (!this.free(q, point, unitsFromCm(10)) || this.heightAt(point) < UNIT_RULES.waterCm) continue;
        if (taken.some((t) => dist2(t, q) < unitsFromCm(60) * unitsFromCm(60))) continue;
        slots.push(q);
      }
    }
    list.sort((a, b) => dist2(a.p, c) - dist2(b.p, c) || a.id - b.id);
    const free = slots.map(() => true);
    for (const u of list) {
      let best = -1;
      for (let k = 0; k < slots.length; k++) if (free[k] && (best < 0 || dist2(u.p, slots[k]) < dist2(u.p, slots[best]))) best = k;
      if (best < 0) break;
      free[best] = false;
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      u.act = DO_CHOP;
      u.order = ORDER_ACT;
      u.running = true;
      u.actId = actId;
      this.setTarget(u, slots[best]);
      this.seek(u, slots[best]);
      u.face[0] = c[0]; u.face[1] = c[1]; u.face[2] = c[2];
    }
  }

  /** Step 65: counts the Kin hammering at the Sky Stone; when it breaks, a Starwyrm hatches for the last tribe at it. */
  private skyTick(): void {
    const S = this.sky!, nv = this.terrain.villages.length;
    if (S.hatchedAt >= 0) return;
    const counts = new Array<number>(nv).fill(0);
    for (const u of this.list)
      if (u.order === ORDER_ACT && u.act === DO_CHOP && u.acting && u.state === ALIVE && u.actId === SKY_RULES.actId && u.village >= 0 && u.village < nv) counts[u.village]++;
    const who = skyStep(S, counts);
    if (who < 0) return;
    S.hatchedAt = this.tickNo;
    S.releasedBy = who;
    for (const u of this.list) if (u.order === ORDER_ACT && u.act === DO_CHOP && u.actId === SKY_RULES.actId && u.state === ALIVE) this.goLife(u);
    const W = SKY_RULES.wyrm, T = this.tickNo + W.hatchTicks;
    this.wyrms.push({ id: this.nextGate++, village: who, p: [S.p[0], S.p[1], S.p[2]], foe: 0, last: [S.p[0], S.p[1], S.p[2]], roam: [S.p[0], S.p[1], S.p[2]], rest: T, struck: -1, kills: 0, t0: T, until: T + W.ticks });
  }

  /** Whom a Starwyrm hunts: the enemies of its tribe (people, not Spiritcallers or Wanderers), out in the open. */
  private wyrmPrey(w: Wyrm, u: Unit): boolean {
    return u.village !== w.village && u.tribe !== w.village % 4 && u.type !== CALLER && u.role !== ROLE_WANDERER && u.state === ALIVE && !u.inside && !u.onTower && u.village >= 0;
  }

  /**
   * Step 65: each tick, Starwyrms hunt over the whole planet. A wyrm with no prey picks the nearest enemy at least farCm
   * from where it last struck (the nearest of all if none is that far), flies to it, and strikes: its prey dies, other
   * enemies round it are hurt and thrown, enemy buildings there catch fire.
   */
  private wyrmTick(): void {
    const T = this.tickNo, W = SKY_RULES.wyrm;
    for (let k = 0; k < this.wyrms.length; k++) {
      const w = this.wyrms[k];
      if (T >= w.until) {
        this.wyrms.splice(k--, 1);
        continue;
      }
      if (T < w.t0) continue;
      let foe = w.foe ? this.byId(w.foe) : undefined;
      if (!foe || !this.wyrmPrey(w, foe)) {
        foe = undefined;
        w.foe = 0;
        if (T >= w.rest) {
          const far = unitsFromCm(W.farCm);
          let bestFar: Unit | undefined, dFar = Infinity, bestAny: Unit | undefined, dAny = Infinity;
          for (const u of this.list) {
            if (!this.wyrmPrey(w, u)) continue;
            const d = dist2(u.p, w.p);
            if (d < dAny || (d === dAny && bestAny && u.id < bestAny.id)) { dAny = d; bestAny = u; }
            if (dist2(u.p, w.last) >= far * far && (d < dFar || (d === dFar && bestFar && u.id < bestFar.id))) { dFar = d; bestFar = u; }
          }
          foe = bestFar ?? bestAny;
          if (foe) w.foe = foe.id;
        }
      }
      let goal: V;
      if (foe) goal = foe.p;
      else {
        // Nothing to hunt: it roams the planet, flying to one far place after another.
        if (dist2(w.p, w.roam) <= unitsFromCm(W.strikeCm * 4) * unitsFromCm(W.strikeCm * 4)) {
          const pt = this.rng.nextInt(this.graph.count);
          w.roam[0] = this.graph.pos[pt * 3]; w.roam[1] = this.graph.pos[pt * 3 + 1]; w.roam[2] = this.graph.pos[pt * 3 + 2];
        }
        goal = w.roam;
      }
      const d = isqrt(dist2(w.p, goal));
      const step = unitsFromCm(W.cmPerTick);
      if (d > 0) {
        const n = onSphere(d <= step ? goal : [w.p[0] + Math.trunc(((goal[0] - w.p[0]) * step) / d), w.p[1] + Math.trunc(((goal[1] - w.p[1]) * step) / d), w.p[2] + Math.trunc(((goal[2] - w.p[2]) * step) / d)]);
        w.p[0] = n[0]; w.p[1] = n[1]; w.p[2] = n[2];
      }
      if (!foe || T < w.rest || dist2(w.p, foe.p) > unitsFromCm(W.strikeCm) * unitsFromCm(W.strikeCm)) continue;
      // The strike.
      const at: V = [foe.p[0], foe.p[1], foe.p[2]];
      this.hurtUnit(foe, 100000, null, w.p);
      const sp = unitsFromCm(W.splashCm);
      for (const u of this.list) {
        if (u === foe || !this.wyrmPrey(w, u) || dist2(u.p, at) >= sp * sp) continue;
        this.knock(u, at, unitsFromCm(400));
        this.hurtUnit(u, W.splashDmg, null, at);
      }
      const br = unitsFromCm(W.burnCm);
      for (const b of this.buildings.list) {
        if (b.state === DESTROYED || this.villageOfSite(b) === w.village) continue;
        const [, bc] = this.middleOf(b);
        if (dist2(bc, at) >= br * br) continue;
        const hp = COMBAT.buildingHp[b.type] ?? 0;
        if (hp) this.hurtBuilding(b, Math.trunc((hp * W.burnPermille) / 1000));
        if (b.fire === 0) this.buildings.apply({ kind: 'burn', id: b.id });
      }
      w.last[0] = at[0]; w.last[1] = at[1]; w.last[2] = at[2];
      w.foe = 0;
      w.struck = T;
      w.kills++;
      w.rest = T + W.restTicks;
    }
  }

  // ---------------------------------------------------------------- step 64: the Hall of the First Ones
  /**
   * Where the Hall stands and its rock: near the spot opposite village site 3 (about as far from sites 0, 1 and 2),
   * where no tree or boulder is within clearCm and the three sites are most nearly as far; the ground within footCm is
   * raised into a flat-topped rock riseCm above the highest ground (or sea) round it, its sides sheer cliffs.
   */
  private placeHall(trees: TreeList, boulders: BoulderList): Hall | null {
    const R3 = HALL_RULES, g = this.graph, vs0 = this.terrain.villages;
    if (vs0.length < 2) return null;
    const at = (pt: number): V => [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const vs = vs0.map((c) => at(g.idOf[c.face][pointIndex(c.i, c.j)]));
    const last = vs[vs.length - 1];
    const ideal = onSphere([-last[0], -last[1], -last[2]]);
    const fairOf = vs.length > 3 ? vs.slice(0, 3) : vs.slice(0, 2);
    const search = unitsFromCm(R3.searchCm), clear = unitsFromCm(R3.clearCm);
    let best = -1, bestScore = 0;
    for (let pt = 0; pt < g.count; pt++) {
      const p = at(pt);
      if (dist2(p, ideal) > search * search) continue;
      let blocked = 0;
      for (let k = 0; k < trees.count - trees.wild; k++) if (dist2(p, [trees.pos[k * 3], trees.pos[k * 3 + 1], trees.pos[k * 3 + 2]]) < clear * clear) blocked++;
      for (let k = 0; k < boulders.count; k++) if (dist2(p, [boulders.pos[k * 3], boulders.pos[k * 3 + 1], boulders.pos[k * 3 + 2]]) < clear * clear) blocked++;
      const ds = fairOf.map((v) => isqrt(dist2(v, p)));
      const spread = Math.max(...ds) - Math.min(...ds);
      const score = blocked * 1_000_000 + spread + Math.trunc(isqrt(dist2(p, ideal)) / 8);
      if (best < 0 || score < bestScore || (score === bestScore && pt < best)) {
        best = pt;
        bestScore = score;
      }
    }
    if (best < 0) return null;
    // The rock (step 64b, Elliott: more natural): a butte, not a cone. Its outline wanders (three smooth waves round
    // it, set by the spot); the top is flat where the pillars stand and rounds off at its edge; a sheer cliff drops
    // to a talus of scree that spreads out and eases into the land. Only the cliff is too steep to climb.
    const c = at(best);
    const n0 = g.nList[g.nStart[best]];
    const fz = scaleTo(tangent([g.pos[n0 * 3] - c[0], g.pos[n0 * 3 + 1] - c[1], g.pos[n0 * 3 + 2] - c[2]], c), Q);
    const fx = scaleTo(crossR(c, fz), Q);
    const rng = new Rng(hash32(best, 0x4a11));
    const wave = Array.from({ length: 6 }, () => rng.nextInt(2001) - 1000);
    // How far out each part reaches at a direction (cm): wobble -1000..1000 from the waves (cos/sin of 1-3 turns).
    const wobble = (x: number, z: number): number => {
      const r = isqrt(x * x + z * z);
      if (r === 0) return 0;
      const cs = Math.trunc((x * 1000) / r), sn = Math.trunc((z * 1000) / r);
      const c2 = Math.trunc((cs * cs - sn * sn) / 1000), s2 = Math.trunc((2 * cs * sn) / 1000);
      const c3 = Math.trunc((cs * c2 - sn * s2) / 1000), s3 = Math.trunc((sn * c2 + cs * s2) / 1000);
      return Math.trunc((wave[0] * cs + wave[1] * sn) / 2500 + (wave[2] * c2 + wave[3] * s2) / 2500 + (wave[4] * c3 + wave[5] * s3) / 4000);
    };
    const reach = unitsFromCm(R3.topCm + 300 + R3.talusCm + 700);
    const pts: number[] = [], loc: [number, number][] = [];
    let high = 0;
    for (let pt = 0; pt < g.count; pt++) {
      const p = at(pt);
      if (dist2(p, c) > reach * reach) continue;
      const dv: V = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      const toCm = (u: number): number => Math.trunc((u * PLANET_RADIUS_M * 100) / R);
      const lx = toCm(Math.trunc((dv[0] * fx[0] + dv[1] * fx[1] + dv[2] * fx[2]) / Q));
      const lz = toCm(Math.trunc((dv[0] * fz[0] + dv[1] * fz[1] + dv[2] * fz[2]) / Q));
      pts.push(pt);
      loc.push([lx, lz]);
      const cliffOut = R3.topCm + 300 + 300;
      if (lx * lx + lz * lz <= cliffOut * cliffOut) high = Math.max(high, this.heightAt(pt));
    }
    const top = high + R3.riseCm;
    pts.forEach((pt, k) => {
      const [lx, lz] = loc[k];
      const d = isqrt(lx * lx + lz * lz), w = wobble(lx, lz);
      const rTop = Math.max(R3.flatCm + 100, R3.topCm + Math.trunc((w * 300) / 1000));
      const rFoot = rTop + R3.talusCm + Math.trunc((w * 600) / 1000);
      const h0 = this.heightAt(pt);
      const jit = (hash32(pt, 0x7e1) % 101) - 50;
      let h: number;
      if (d <= R3.flatCm) h = top;
      else if (d <= rTop) h = top - Math.trunc((R3.edgeCm * (d - R3.flatCm) * (d - R3.flatCm)) / ((rTop - R3.flatCm) * (rTop - R3.flatCm)));
      else if (d <= rFoot) {
        // Past the top's edge the cliff drops at once (within one grid step, so no ledge on it can be climbed); at its
        // foot a talus of scree is heaped against it, easing out into the land.
        const u = 1000 - Math.trunc(((d - rTop) * 1000) / (rFoot - rTop));
        h = h0 + Math.trunc((R3.talusUpCm * u * u) / 1_000_000) + Math.trunc((jit * u) / 2000);
      } else return;
      this.terrain.setHeight({ face: g.face[pt], i: g.idx[pt] % (N + 1), j: Math.trunc(g.idx[pt] / (N + 1)) }, h);
    });
    return newHall(best, c, top, 0, vs0.length);
  }

  /** Step 64: the Hall's frame (its middle, and two directions along the ground). */
  private hallFrame(): { c: V; x: V; z: V } {
    const H = this.hall!, g = this.graph;
    const c: V = [H.p[0], H.p[1], H.p[2]];
    const n0 = g.nList[g.nStart[H.point]];
    const z = scaleTo(tangent([g.pos[n0 * 3] - c[0], g.pos[n0 * 3 + 1] - c[1], g.pos[n0 * 3 + 2] - c[2]], c), Q);
    return { c, x: scaleTo(crossR(c, z), Q), z };
  }

  /** Step 64: where a Spiritcaller kneels at the Hall's altar (sphere position), or null. */
  hallKneel(): V | null {
    return this.hall ? Units.local(this.hallFrame(), 0, HALL_RULES.kneelFromCm) : null;
  }

  /** Step 64: a Spiritcaller is told to pray at the Hall: she walks to its altar (if she can get up) and kneels. */
  private hallPray(id: number): void {
    const u = this.byId(id), H = this.hall;
    if (!H || !u || u.type !== CALLER || u.state !== ALIVE || u.phantomT || u.vessel || this.casting(u) || H.used[u.village]) return;
    const spot = this.hallKneel()!;
    this.clearWork(u, false);
    this.stopAct(u);
    if (u.order === ORDER_CAST) this.endCast(u);
    u.act = DO_PRAY;
    u.order = ORDER_ACT;
    u.running = true;
    u.actId = HALL_RULES.actId;
    this.setTarget(u, spot);
    this.seek(u, spot);
    u.face[0] = H.p[0]; u.face[1] = H.p[1]; u.face[2] = H.p[2];
  }

  /** Step 64: counts each Spiritcaller's prayer at the Hall (leaving starts it over); a full prayer blesses her. */
  private hallTick(): void {
    const H = this.hall!, R3 = HALL_RULES;
    const spot = this.hallKneel()!, near = unitsFromCm(R3.kneelCm);
    const seen = H.prayer.map(() => false);
    for (const u of this.list) {
      if (u.type !== CALLER || u.state !== ALIVE || u.order !== ORDER_ACT || u.act !== DO_PRAY || u.actId !== R3.actId) continue;
      const v = u.village;
      if (v < 0 || v >= H.prayer.length || H.used[v] || !u.acting || dist2(u.p, spot) > near * near) continue;
      seen[v] = true;
      H.prayer[v] += R3.every;
      if (H.prayer[v] < R3.prayTicks) continue;
      H.used[v] = true;
      H.blessed[v] = u.id;
      H.prayer[v] = 0;
      H.given.push({ village: v, tick: this.tickNo });
      if (H.given.length > 8) H.given.shift();
      // She rises, blessed.
      this.stopAct(u);
      u.order = ORDER_NONE;
      u.running = false;
      this.setTarget(u, u.p);
    }
    for (let v = 0; v < H.prayer.length; v++) if (!seen[v]) H.prayer[v] = 0;
  }

  /** Step 62: gifts from the Watcher Heads (newest last), for the interface and the renderer. */
  get headGifts(): readonly HeadGift[] {
    return this.heads.gifts;
  }

  /** Step 62: counts the Kin praying at each head; a filled prayer gives its tribe one charge; a head that falls asleep sends its Kin home. */
  private headTick(): void {
    const H = this.heads, S = this.springs;
    if (!H.list.length && !S.list.length) return;
    const nv = this.terrain.villages.length;
    const none = (): number[] => new Array<number>(nv).fill(0);
    const counts = H.list.map(none), at = S.list.map(none);
    for (const u of this.list) {
      if (u.order !== ORDER_ACT || u.act !== DO_PRAY || !u.acting || u.state !== ALIVE || u.actId < HEAD_RULES.idBase || u.village < 0 || u.village >= nv) continue;
      const h = H.byActId(u.actId), s = h ? undefined : S.byActId(u.actId);
      if (h) counts[h.id][u.village]++;
      else if (s) at[s.id][u.village]++;
    }
    const { gifts, slept } = H.step(this.tickNo, counts);
    for (const gft of gifts) this.spells.gift(gft.village, gft.spell);
    for (const id of slept) this.riseFrom(HEAD_RULES.idBase + id, -1);
    // Step 280: whoever won a Spirit Spring for their tribe goes back to their day (warriors stand there).
    S.step(this.tickNo, HEAD_RULES.every, at);
    for (const s of S.list) for (let v = 0; v < nv; v++) if (s.praying[v] && !S.wants(s, v)) this.riseFrom(springActId(s.id), v);
  }

  /** Everyone at prayer at an ancient site (its actId) gets up: of one village, or (-1) of all. */
  private riseFrom(actId: number, village: number): void {
    for (const u of this.list) if (u.order === ORDER_ACT && u.act === DO_PRAY && u.actId === actId && u.state === ALIVE && (village < 0 || u.village === village)) {
      if (this.armedUnit(u)) this.endPrayer(u);
      else this.goLife(u);
    }
  }

  /** Step 217: a warrior or a Spiritcaller gets up from a Watcher Head and stands there, ready (or on its next order). */
  private endPrayer(u: Unit): void {
    this.unwait(u);
    u.path = null;
    this.stopAct(u);
    u.order = ORDER_NONE;
    u.running = false;
    this.setTarget(u, u.p);
    this.setPost(u, u.p);
    this.nextOrder(u);
  }

  /** Step 217: the Watcher Head a warrior kneels at (its actId), or 0. Step 247: or the Campfire it was sent to. */
  private kneelsAtHead(u: Unit): number {
    if (isWarrior(u) && u.acting && this.sentToFire(u)) return u.actId;
    return u.order === ORDER_ACT && u.act === DO_PRAY && u.acting && isWarrior(u) && u.actId >= HEAD_RULES.idBase && u.actId < HALL_RULES.actId ? u.actId : 0;
  }

  /** Step 186 (Elliott): a Spiritcaller whose cast has begun (its charge spent). Until the spell is away she stands fast,
   * weapons, fire and the land don't touch her, and her orders wait; only another tribe's spell breaks it off (the
   * charge is then lost). */
  private casting(u: Unit | undefined): boolean {
    return !!u && u.type === CALLER && u.state === ALIVE && u.order === ORDER_CAST && u.castTick >= 0;
  }

  /** A Spiritcaller is told to cast: refused with no charge; otherwise she walks into range (if she must). */
  private castOrder(id: number, spell: number, target: readonly number[], unit = 0): void {
    const u = this.byId(id);
    if (!u || u.type !== CALLER || u.state !== ALIVE || u.phantomT || this.casting(u) || !(spell >= 0 && spell < SPELL_COUNT)) return;
    const T = this.spells.tribes[u.village];
    if (!T || T.charges[spell] <= 0 || !SPELLS[spell].ready) return;
    this.clearWork(u, false);
    this.stopAct(u);
    u.order = ORDER_CAST;
    u.spell = spell;
    u.castTick = -1;
    u.castAt[0] = target[0]; u.castAt[1] = target[1]; u.castAt[2] = target[2];
    u.castU = spell === SPELL_BOLT ? this.boltMark(u, unit, target) : 0;
    if (u.castU) this.followMark(u);
    u.eve = EVE_NONE;
    // Step 16a: from a vessel she casts only within range (she can't walk closer). Step 54: from a tower too.
    if ((u.vessel || u.onTower) && !this.inRange(u)) {
      this.endCast(u);
      return;
    }
    if (!this.inRange(u)) {
      this.setTarget(u, u.castAt);
      this.seek(u, u.castAt);
      u.walking = true;
      u.running = true;
    }
  }

  /** Step 152: whom a Spirit Bolt is meant for: the enemy picked, else the one nearest the target within lockCm (0 none). */
  private boltMark(u: Unit, unit: number, at: readonly number[]): number {
    const foe = unit ? this.byId(unit) : undefined;
    if (foe && this.fightable(foe) && this.hostile(u, foe)) return foe.id;
    let best = 0, bd = unitsFromCm(MAGIC.bolt.lockCm) * unitsFromCm(MAGIC.bolt.lockCm);
    for (const w of this.list) {
      const d = dist2(w.p, at);
      if (d < bd && this.fightable(w) && this.hostile(u, w) && !this.listensTo(w, u.tribe)) {
        bd = d;
        best = w.id;
      }
    }
    return best;
  }

  /** Step 152: the bolt's aim goes with its mark, until it is gone, hidden or (once she casts) too far off. */
  private followMark(u: Unit): void {
    const foe = this.byId(u.castU);
    const far = unitsFromCm(Math.trunc((this.spellRangeCm(u, u.spell) * 5) / 4));
    if (!foe || !(this.fightable(foe) || foe.state === FLYING) || !this.hostile(u, foe) || (u.castTick >= 0 && dist2(u.p, foe.p) > far * far)) {
      u.castU = 0;
      return;
    }
    u.castAt[0] = foe.p[0]; u.castAt[1] = foe.p[1]; u.castAt[2] = foe.p[2];
    if (u.castTick >= 0) {
      u.face[0] = foe.p[0]; u.face[1] = foe.p[1]; u.face[2] = foe.p[2];
    } else if (u.walking && !u.pend && (this.tickNo + u.id) % 5 === 0 && dist2(u.target, u.castAt) > unitsFromCm(200) * unitsFromCm(200)) {
      this.setTarget(u, u.castAt);
      this.seek(u, u.castAt);
    }
  }

  /** Step 54 (Elliott): a spell's range for her, half as far again from a Watch Tower (or a balloon, step 55). */
  spellRangeCm(u: Unit, spell: number): number {
    // Step 64: blessed at the Hall of the First Ones, her spells reach a quarter further.
    const r = isBlessed(this.hall, u.village, u.id) ? Math.trunc((SPELLS[spell].rangeCm * HALL_RULES.rangePct) / 100) : SPELLS[spell].rangeCm;
    return u.onTower || this.inBalloon(u) ? Math.trunc((r * LAND.perchRangePct) / 100) : r;
  }

  /** Step 55: aboard a balloon (not a canoe). */
  private inBalloon(u: Unit): boolean {
    if (!u.vessel) return false;
    const v = this.vessels.byId(u.vessel);
    return !!v && v.kind === BALLOON;
  }

  /** Within the spell's range of its target (a metre to spare). */
  private inRange(u: Unit): boolean {
    const r = unitsFromCm(this.spellRangeCm(u, u.spell) - 100);
    return dist2(u.p, u.castAt) <= r * r;
  }

  /** Casting Spiritcallers: in range she stops and the cast begins (a charge spent); when it ends, the spell lands. */
  private castTick(): void {
    const done: Unit[] = [];
    for (const u of this.list) {
      if (u.order !== ORDER_CAST || u.type !== CALLER) continue;
      if (u.state !== ALIVE) {
        this.endCast(u);
        continue;
      }
      if (u.castU) this.followMark(u);
      if (u.castTick < 0) {
        if (this.inRange(u)) {
          u.walking = false;
          u.running = false;
          this.unwait(u);
          u.path = null;
          this.setTarget(u, u.p);
          u.speed = 0;
          if (this.spells.hushed(u.village, u.p) || !this.spells.spend(u.village, u.spell)) {
            this.endCast(u);
            continue;
          }
          if (u.village < this.casts.length) this.casts[u.village]++;
          u.castTick = this.tickNo;
          u.face[0] = u.castAt[0]; u.face[1] = u.castAt[1]; u.face[2] = u.castAt[2];
        } else if (!u.walking && !u.pend) this.endCast(u); // could not get there
        continue;
      }
      if (this.tickNo - u.castTick >= SPELLS[u.spell].castTicks) {
        if (isLandSpell(u.spell)) this.spells.land(u.spell, u.village, u.p, u.castAt);
        else this.magic(u);
        this.endCast(u);
        // Step 186: then what she was told meanwhile.
        if (u.later.length && (u.state as number) === ALIVE) done.push(u);
      }
    }
    if (done.length) this.takeLater(done);
  }

  private endCast(u: Unit): void {
    // Step 54: from a tower she stays up there.
    u.order = u.tower && u.onTower ? ORDER_GUARD : ORDER_NONE;
    u.spell = -1;
    u.castTick = -1;
    u.castU = 0;
    u.walking = false;
    u.face[0] = u.face[1] = u.face[2] = 0;
  }

  // ---------------------------------------------------------------- step 15c: Spirit Bolt, Stinging Swarm, Whirlwind
  /** Bolts in flight: from her staff to the target, landing on tick `arrive`. */
  readonly bolts: { id: number; village: number; caster: number; from: V; to: V; t0: number; arrive: number; /** Step 152: the enemy it follows (none: 0). */ mark?: number }[] = [];
  /** Swarms: over `at` until tick `until`. */
  /** Swarms: where each is now (`at`, step 61: it creeps after her enemies), where it landed (`o`), and where it is going. */
  readonly swarms: { id: number; village: number; at: V; o: V; to: V; t0: number; until: number; /** Step 158: how far round it stings (cm). */ rCm: number }[] = [];
  /** Whirlwinds: at `p`, moving along `dir` (a tangent, length Q) until tick `until`. */
  readonly winds: Wind[] = [];
  /** Step 30: hits on Spirit Wards (the warded one, where the blow or spell came from, when; spell: a throw it
   * stopped), for the view's ripple. Not rules: the newest 32. */
  readonly wardHits: { id: number; from: V; tick: number; spell: boolean }[] = [];
  private magicId = 1;

  /** A cast of one of the three lands. */
  private magic(u: Unit): void {
    const at: V = [u.castAt[0], u.castAt[1], u.castAt[2]];
    // Spell book batch 2: a Hush over her fizzles it.
    if (this.spells.hushed(u.village, u.p)) {
      this.spells.broke(at);
      return;
    }
    const id = this.magicId++;
    // Step 158: how strong it is on this ground (a wider swarm, a whirlwind that goes on further).
    const pct = this.strengthAt(u.spell, at);
    if (u.spell === SPELL_BOLT) {
      const from: V = [u.p[0], u.p[1], u.p[2]];
      const cm = Math.trunc((isqrt(dist2(from, at)) * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
      this.bolts.push({ id, village: u.village, caster: u.id, from, to: at, t0: this.tickNo, arrive: this.tickNo + Math.max(1, Math.trunc(cm / MAGIC.bolt.speedCm)), mark: u.castU });
    } else if (u.spell === SPELL_SWARM) {
      this.swarms.push({ id, village: u.village, at, o: [at[0], at[1], at[2]], to: [at[0], at[1], at[2]], t0: this.tickNo, until: this.tickNo + MAGIC.swarm.ticks, rCm: Math.trunc((MAGIC.swarm.radiusCm * pct) / 100) });
    } else if (u.spell === SPELL_WIND) {
      let dir = scaleTo(tangent([at[0] - u.p[0], at[1] - u.p[1], at[2] - u.p[2]], at), Q);
      if (!len(dir)) dir = scaleTo(tangent([u.h[0], u.h[1], u.h[2]], at), Q);
      const side = scaleTo(crossR(at, dir), Q);
      this.winds.push({ id, village: u.village, p: at, dir: [dir[0], dir[1], dir[2]], base: dir, o: [at[0], at[1], at[2]], side0: side, ang: 0, t0: this.tickNo, until: this.tickNo + Math.trunc((MAGIC.wind.ticks * pct) / 100) });
    }
  }

  /** People (alive or down, not inside) within r (units) of c. */
  private peopleNear(c: readonly number[], r: number): Unit[] {
    const out: Unit[] = [];
    for (const u of this.list) if (this.fightable(u) && dist2(u.p, c) < r * r) out.push(u);
    return out;
  }

  /** Standing buildings whose plot is within r (units) of c (by its plot's middle). */
  private buildingsNear(c: readonly number[], r: number): Building[] {
    const out: Building[] = [];
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || b.progress <= 0) continue;
      const m = this.siteFrame(b).c;
      if (dist2(m, c) < r * r) out.push(b);
    }
    return out;
  }

  /** Step 269: a spell that moved has ended here: its caster sees the last of it. */
  private showEnd(spell: number, village: number, at: readonly number[]): void {
    const { cm, ticks } = spellSpan(spell);
    this.spells.show(spell, village, at, cm, ticks);
  }

  /** Each tick: bolts land, swarms sting, whirlwinds move and strike. */
  private magicTick(): void {
    const T = this.tickNo;
    for (let k = 0; k < this.bolts.length; k++) {
      const b = this.bolts[k];
      // Step 152: it bends after its mark.
      const mark = b.mark ? this.byId(b.mark) : undefined;
      if (mark && (this.fightable(mark) || mark.state === FLYING)) b.to = [mark.p[0], mark.p[1], mark.p[2]];
      else b.mark = 0;
      if (T < b.arrive) continue;
      this.bolts.splice(k--, 1);
      this.showEnd(SPELL_BOLT, b.village, b.to);
      const M = MAGIC.bolt;
      const R = unitsFromCm(M.radiusCm);
      const caster = this.byId(b.caster) ?? null;
      for (const u of this.peopleNear(b.to, R)) {
        const d = isqrt(dist2(u.p, b.to));
        const f = 1000 - Math.trunc((d * 600) / R); // 1000 at the middle, 400 at the edge
        const own = u.id === b.caster;
        if (own && this.casting(u)) continue; // (step 186: her own spells never break off her cast)
        const dmg = own ? 0 : Math.trunc((M.dmg * f) / 1000);
        // The weak fly far, the strong less: the throw shrinks with their health (a Kin throwCm at the middle).
        const thrownCm = Math.trunc((M.throwCm * f * (COMBAT.hp[0] + M.throwEven)) / (1000 * (this.hpMax(u) + M.throwEven)));
        // Step 136: one it kills is flung too, and dies where it lands (so the throw comes first).
        const dies = dmg >= u.hp;
        if (dies) this.fling(u, b.to, thrownCm);
        this.hurtUnit(u, dmg, caster && caster.state === ALIVE ? caster : null, b.to);
        if (!dies) this.fling(u, b.to, thrownCm);
        this.markOwn(u, own);
      }
      for (const bd of this.buildingsNear(b.to, R + unitsFromCm(200))) this.hurtBuilding(bd, M.buildingDmg);
    }
    for (let k = 0; k < this.swarms.length; k++) {
      const s = this.swarms[k];
      if (T >= s.until) {
        this.swarms.splice(k--, 1);
        this.showEnd(SPELL_SWARM, s.village, s.at);
        continue;
      }
      this.swarmTick(s, T);
    }
    for (let k = 0; k < this.winds.length; k++) {
      const w = this.winds[k];
      if (T >= w.until) {
        this.winds.splice(k--, 1);
        this.showEnd(SPELL_WIND, w.village, w.p);
        continue;
      }
      this.windTick(w, T);
    }
  }

  /** Step 29 (Elliott): a Whirlwind's strength (per mille): full at the start, weakening to fadeTo at its end. */
  static windStrength(w: { t0: number; until: number }, T: number): number {
    const M = MAGIC.wind;
    const t0 = w.t0 + M.formTicks;
    return 1000 - Math.trunc(((1000 - M.fadeTo) * Math.max(0, T - t0)) / Math.max(1, w.until - t0));
  }

  /**
   * Step 29: a Whirlwind's tick. It goes on the way it was cast, wobbling (a random walk of 10 degree turns every
   * turnEvery ticks, never more than 40 degrees off: never back) and pulled back toward the cast's line when it strays
   * more than strayCm to a side. It weakens as it goes: smaller, slower to throw, gentler on buildings. People near it
   * are drawn in; anyone it reaches is lifted and flung 8-15 m (less as it weakens) in a random way, hurt on landing
   * (more off a cliff; deep water drowns). Trees in it are torn out; buildings it passes are battered.
   */
  private windTick(w: Wind, T: number): void {
    const M = MAGIC.wind;
    // It forms first (the funnel comes down): nothing moves or is touched yet.
    if (T - w.t0 < M.formTicks) return;
    const age = T - w.t0 - M.formTicks, s = Units.windStrength(w, T);
    if (age > 0 && age % M.turnEvery === 0) {
      w.ang += ((Spells.hash(T, w.id ^ w.o[0] ^ (w.o[1] << 3)) >>> 0) % 3) - 1;
      const lat = Math.trunc(dot([w.p[0] - w.o[0], w.p[1] - w.o[1], w.p[2] - w.o[2]], w.side0) / Q);
      const L = unitsFromCm(M.strayCm);
      if (lat > L) w.ang = Math.min(w.ang, -1);
      else if (lat < -L) w.ang = Math.max(w.ang, 1);
      w.ang = Math.max(-4, Math.min(4, w.ang));
    }
    const [c, sn] = WOBBLE[w.ang + 4];
    const side = scaleTo(crossR(w.p, w.base), Q);
    const d = scaleTo([w.base[0] * c + side[0] * sn, w.base[1] * c + side[1] * sn, w.base[2] * c + side[2] * sn], Q);
    w.dir[0] = d[0]; w.dir[1] = d[1]; w.dir[2] = d[2];
    const step = unitsFromCm(M.speedCm);
    const np = onSphere([w.p[0] + Math.trunc((d[0] * step) / Q), w.p[1] + Math.trunc((d[1] * step) / Q), w.p[2] + Math.trunc((d[2] * step) / Q)]);
    const nb = scaleTo(tangent(w.base, np), Q);
    w.p[0] = np[0]; w.p[1] = np[1]; w.p[2] = np[2];
    if (len(nb)) { w.base[0] = nb[0]; w.base[1] = nb[1]; w.base[2] = nb[2]; }
    // Its reach shrinks as it weakens (to about half).
    const size = 500 + Math.trunc(s / 2);
    const core = unitsFromCm(Math.trunc((M.radiusCm * size) / 1000)), pull = unitsFromCm(Math.trunc((M.pullCm * size) / 1000));
    const pullStep = unitsFromCm(Math.trunc((M.pullStepCm * s) / 1000));
    for (const u of this.peopleNear(w.p, pull)) {
      if (u.state !== ALIVE && u.state !== DOWN) continue;
      if (u.vessel || u.inside || u.onTower || (this.isCasterOf(u, w.village) && this.casting(u))) continue;
      const d2 = dist2(u.p, w.p);
      if (d2 <= core * core) {
        // Caught: lifted, spun and flung a random way, hurt by the landing (throwDmg).
        const r = Spells.hash(T * 131 + u.id, w.id) >>> 0;
        const throwCm = Math.trunc(((M.throwMinCm + (r % (M.throwMaxCm - M.throwMinCm + 1))) * size) / 1000);
        const a = WOBBLE[(r >>> 8) % 9], back = ((r >>> 12) & 1) === 1 ? -1 : 1, swap = ((r >>> 13) & 1) === 1;
        const f = swap ? side : w.base, g = swap ? w.base : side;
        const away: V = [Math.trunc((f[0] * a[0] * back + g[0] * a[1]) / 1000), Math.trunc((f[1] * a[0] * back + g[1] * a[1]) / 1000), Math.trunc((f[2] * a[0] * back + g[2] * a[1]) / 1000)];
        this.knock(u, [u.p[0] - away[0], u.p[1] - away[1], u.p[2] - away[2]], unitsFromCm(throwCm));
        if ((u.state as number) !== FLYING) continue;
        u.knock = 3;
        u.flyN = M.flyTicks;
        u.stateT = M.flyTicks;
        u.throwDmg = Math.trunc((throwCm * M.landDmgPerM) / 100);
        if (u.vessel === 0 && u.type === CALLER) u.throwDmg = Math.trunc(u.throwDmg / 2);
        // Step 50 (Elliott): her own Whirlwind carries her up and the fall hurts, but it never kills her.
        this.credit(u, w.village);
        this.markOwn(u, this.isCasterOf(u, w.village));
      } else if (u.state === ALIVE && u.wardT <= T) {
        // Drawn in (a Spirit Ward holds its people where they stand).
        const to = scaleTo(tangent([w.p[0] - u.p[0], w.p[1] - u.p[1], w.p[2] - u.p[2]], u.p), pullStep);
        const q = onSphere([u.p[0] + to[0], u.p[1] + to[1], u.p[2] + to[2]]);
        u.p[0] = q[0]; u.p[1] = q[1]; u.p[2] = q[2];
        u.point = this.graph.nearest(u.p, u.point);
      }
    }
    const pt = this.graph.nearest(w.p, this.graph.locate(w.p));
    const Wd = this.woods;
    Wd.forNear(pt, w.p, unitsFromCm(Math.trunc((M.treeCm * size) / 1000)), (t) => {
      if (Wd.state[t] !== T_GONE && !Wd.uprooted[t]) this.uprootTree(t, w.p, false);
    });
    if (age % M.buildingEvery === 0) for (const b of this.buildingsNear(w.p, core + unitsFromCm(M.buildingReachCm))) this.hurtBuilding(b, Math.trunc((M.buildingDmg * s) / 1000));
  }

  /** Steepest rise from a point to a neighbour, cm per metre. */
  private steepAt(pt: number): number {
    const g = this.graph;
    const h = this.heightAt(pt);
    let worst = 0;
    for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) {
      const nb = g.nList[k];
      const dh = Math.abs(this.heightAt(nb) - h);
      const stepCm = Math.max(1, Math.trunc((isqrt(g.d2(nb, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]])) * PLANET_RADIUS_M * 100) / SPHERE_UNITS));
      worst = Math.max(worst, Math.trunc((dh * 100) / stepCm));
    }
    return worst;
  }

  /**
   * The ground moved on these points (a land spell, this tick): water for the paths, trees under water or on ground
   * too steep uprooted, buildings whose plot moved more than LAND.wreckCm wrecked. When a spell finishes, the friendly
   * areas and the places to stroll to are worked out again and paths through new water found again.
   */
  private groundChanged(pts: readonly number[], final: boolean, before: readonly number[], ride: readonly number[] = []): void {
    const riding = ride.length ? new Set(ride) : null;
    const movedNow = riding ? new Set(pts) : null;
    // Heights before the first change of any spell running (a building is wrecked by how far its ground moved).
    pts.forEach((p, k) => {
      if (!this.groundBase.has(p)) this.groundBase.set(p, before[k]);
    });
    if (pts.length) {
      this.paths.refreshPoints(pts);
      const near = new Set<number>(pts);
      const g = this.graph;
      for (const p of pts) for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) near.add(g.nList[k]);
      const W = this.woods;
      for (const p of near) {
        const pos = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
        W.forNear(p, pos, this.cell >> 1, (t) => {
          if (W.state[t] === T_GONE || W.uprooted[t]) return;
          const tp = W.point[t];
          if (this.wetAt(tp) < LAND.treeWetCm || this.steepAt(tp) > LAND.treeSteepCmPerM) this.uprootTree(t, null, false);
        });
      }
      // Buildings on ground that moved: wrecked in four damage steps half a second apart.
      // (Step 47: ground moved only by Level Ground carries them instead: the plot is flattened again at the middle
      // height of its corners; how far it was tilted on the way is kept for the damage when the spell ends.)
      for (const b of this.buildings.list) {
        if (b.state === DESTROYED || this.wrecks.some((w) => w[0] === b.id)) continue;
        let moved = 0, touched = false, allRide = !!riding && b.type !== DOCK, anyRide = false;
        const hs: number[] = [];
        for (let c = 0; c < b.cells.length; c += 2)
          for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const id = g.at(b.face, b.cells[c] + di, b.cells[c + 1] + dj);
            hs.push(this.heightAt(id));
            if (riding?.has(id)) anyRide = true;
            const base = this.groundBase.get(id);
            if (base === undefined) continue;
            touched = true;
            if (riding && !riding.has(id) && movedNow!.has(id)) allRide = false;
            moved = Math.max(moved, Math.abs(this.heightAt(id) - base));
          }
        if (allRide && anyRide) {
          hs.sort((x, y) => x - y);
          const tilt = hs[hs.length - 1] - hs[0];
          this.tilted.set(b.id, Math.max(this.tilted.get(b.id) ?? 0, tilt));
          this.buildings.apply({ kind: 'relevel', id: b.id, levelCm: hs[hs.length >> 1] });
          continue;
        }
        if (touched && moved > LAND.wreckCm) this.wrecks.push([b.id, this.tickNo]);
      }
    }
    if (final) {
      this.rebuildAreas(this.groundBase.keys());
      if (!this.spells.morphs.length) {
        this.groundBase.clear();
        // Step 47: a building tilted too far while it rode takes a little damage (never wrecked by it).
        for (const [id, tilt] of this.tilted) {
          const b = this.buildings.list.find((x) => x.id === id);
          if (b && tilt > LAND.level.tiltCm) this.hurtBuilding(b, LAND.level.tiltDmg);
        }
        this.tilted.clear();
      }
    }
  }
  private readonly groundBase = new Map<number, number>();
  /** Step 47: buildings riding Level Ground, by id: the most their plot was tilted (cm) on the way. */
  private readonly tilted = new Map<number, number>();

  /** A tree topples (uprooted or burnt): it stops blocking at once and is gone when its fall is over. */
  private uprootTree(t: number, from: readonly number[] | null, burn: boolean): void {
    const W = this.woods;
    W.uproot(t, this.tickNo, from, burn);
    this.buildings.clearTreeCell(W.trees.face[t], W.trees.i[t], W.trees.j[t]);
    this.dropTrunk(t);
    // Only the tree's point and its neighbours stop being blocked (not a whole re-layout of the paths).
    const g = this.graph;
    const pt = g.idOf[W.trees.face[t]][pointIndex(W.trees.i[t], W.trees.j[t])];
    const near = [pt];
    for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) near.push(g.nList[k]);
    this.paths.refreshPoints(near);
    this.uprooting.push([t, this.tickNo + 40]);
    // Choppers on it look for other work.
    for (const u of this.list) if (u.tree === t && (u.order === ORDER_CHOP || u.order === ORDER_HAUL)) u.tree = -1;
  }

  /** Toppled trees go; buildings being wrecked take their next damage step. */
  private uprootTick(): void {
    // Step 16b: a building finished or lost: the placing areas are worked out again (territory follows buildings).
    if (this.tickNo % 10 === 5 && this.zonesDue < 0) {
      let key = '';
      for (const b of this.buildings.list) {
        if (b.state === DESTROYED || b.type === WOODPILE) continue;
        if (b.progress < PROGRESS_FULL && b.fromSize < 0 && (b.kin === 1 || (b.type !== CIRCLE && b.type !== CAMPFIRE))) continue;
        if (this.villageOfSite(b) >= 0) key += (key ? ',' : '') + b.id;
      }
      if (key !== this.zoneKey) this.zonesDue = this.tickNo;
    }
    if (this.zonesDue >= 0 && this.tickNo >= this.zonesDue) {
      this.zonesDue = -1;
      this.buildZones();
    }
    for (let k = 0; k < this.uprooting.length; k++) {
      const [t, at] = this.uprooting[k];
      if (this.tickNo < at) continue;
      if (this.woods.state[t] !== T_GONE) this.woods.remove(t, this.tickNo);
      this.uprooting.splice(k--, 1);
    }
    for (let k = 0; k < this.wrecks.length; k++) {
      const w = this.wrecks[k];
      if (this.tickNo < w[1]) continue;
      const b = this.buildings.byId(w[0]);
      if (!b || b.state === DESTROYED) {
        this.wrecks.splice(k--, 1);
        continue;
      }
      this.buildings.apply({ kind: 'damage', id: b.id });
      w[1] = this.tickNo + 5;
    }
  }

  /** Lava fills a point: it blocks walking; trees near it burn and fall; buildings on it catch fire; Kin near it flee. */
  private lavaReached(pt: number, v: number): void {
    void v;
    const g = this.graph;
    this.paths.setHot(pt, true);
    const pos: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const W = this.woods;
    const burnR = unitsFromCm(LAND.lava.burnCm);
    W.forNear(pt, pos, burnR, (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t]) this.uprootTree(t, pos, true);
    });
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || b.fire > 0) continue;
      let on = false;
      for (let c = 0; c < b.cells.length && !on; c += 2)
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (g.at(b.face, b.cells[c] + di, b.cells[c + 1] + dj) === pt) on = true;
      if (on) this.buildings.apply({ kind: 'burn', id: b.id });
    }
    const flee = unitsFromCm(LAND.lava.fleeCm);
    const ids: number[] = [];
    for (const u of this.list)
      if (u.state === ALIVE && u.type === KIN && !(u.order === ORDER_ACT && u.act === DO_FLEE) && u.order !== ORDER_TRAIN && dist2(u.p, pos) < flee * flee) ids.push(u.id);
    if (ids.length) this.startAct({ kind: 'act', ids, act: DO_FLEE, target: pos });
  }

  // ---------------------------------------------------------------- spell book, batch 1
  /** A building's middle grid point and sphere position. */
  private middleOf(b: Building): [number, V] {
    const g = this.graph;
    const pt = g.idOf[b.face][pointIndex(b.i, b.j)];
    return [pt, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]]];
  }

  /** The caster's own Spiritcaller: spared by her own spell's throw. */
  private isCasterOf(u: Unit, village: number): boolean {
    return u.type === CALLER && u.village === village;
  }

  /** Step 136: thrown high through the air by a spell, tumbling (the Whirlwind's kind of throw): the further, the longer
   * and higher it flies. */
  private fling(u: Unit, src: readonly number[], cm: number, downTicks: number = this.lieTicks(u)): void {
    if (u.state !== ALIVE && u.state !== DOWN) return;
    this.knock(u, src, unitsFromCm(cm));
    if ((u.state as number) !== FLYING) return; // a Spirit Ward or a canoe held it
    u.knock = 3;
    u.flyN = u.stateT = COMBAT.flingTicks + Math.trunc(cm / COMBAT.flingCmPerTick);
    u.downN = downTicks;
  }

  /** Step 152: a village's spell struck a Spiritcaller: should she die of it soon, that village felled her. */
  private credit(u: Unit, v: number): void {
    if (u.type !== CALLER || v < 0 || v % 4 === u.tribe) return;
    u.hitV = v;
    u.hitVT = this.tickNo;
  }

  /** Step 50 (Elliott): a Spiritcaller thrown by her own spell: her landing and fall can hurt but never kill her. */
  private markOwn(u: Unit, own: boolean): void {
    if (own && u.state === FLYING) u.ownThrow = true;
  }

  /** Wall of Earth: people within r of the wall's line are pushed off to the side they stand on (dist away). */
  private shoveOff(a: readonly number[], b: readonly number[], r: number, dist: number, village: number): void {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L2 = dot(ab, ab);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || (this.isCasterOf(u, village) && this.casting(u))) continue;
      const ap = [u.p[0] - a[0], u.p[1] - a[1], u.p[2] - a[2]];
      const t = L2 ? Math.max(0, Math.min(1024, Math.trunc((dot(ap, ab) * 1024) / L2))) : 0;
      const c: V = [a[0] + Math.trunc((ab[0] * t) / 1024), a[1] + Math.trunc((ab[1] * t) / 1024), a[2] + Math.trunc((ab[2] * t) / 1024)];
      if (dist2(u.p, c) >= r * r) continue;
      // Standing right on the line: pushed out its left side (as seen along a to b).
      const src = dist2(u.p, c) < unitsFromCm(20) * unitsFromCm(20) ? (() => {
        const side = crossR(u.p, scaleTo(tangent(ab, u.p), Q));
        return [u.p[0] - side[0], u.p[1] - side[1], u.p[2] - side[2]];
      })() : c;
      this.knock(u, src, dist);
    }
  }

  /** Rushing Tide's wave: everyone within r (her own Spiritcaller spared) thrown away from `at`, further near the
   * middle; fires in buildings it reaches put out. */
  private wave(at: readonly number[], r: number, dist: number, village: number): void {
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || this.isCasterOf(u, village)) continue;
      const d2v = dist2(u.p, at);
      if (d2v >= r * r) continue;
      const d = isqrt(d2v);
      this.knock(u, at, Math.max(unitsFromCm(150), Math.trunc((dist * (r - d)) / r) + unitsFromCm(150)));
    }
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || b.fire === 0) continue;
      const [, c] = this.middleOf(b);
      if (dist2(c, at) < r * r) this.buildings.apply({ kind: 'douse', id: b.id, amount: 1000 });
    }
  }

  /** Falling Star lands: the near dead, the rest thrown; buildings hurt by distance and set burning near the middle. */
  /** Step 31: a Fire Mountain heaves up: everyone on it (not her) is thrown off outward and badly hurt (more near the
   * middle); buildings within ruinCm are wrecked outright; its trees are torn out. */
  private heave(at: readonly number[], village: number): void {
    const M = LAND.mountain;
    const R = unitsFromCm(M.radiusCm);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside) continue;
      const own = this.isCasterOf(u, village);
      if (own && this.casting(u)) continue;
      const d2v = dist2(u.p, at);
      if (d2v >= R * R) continue;
      const d = isqrt(d2v);
      const near = R - d; // 0 at the foot, R at the middle
      // Badly hurt: from heavePct of its health at the foot to twice that in the middle (a Kin can die near the top).
      // Step 50: she is thrown by her own mountain, never hurt by it.
      this.credit(u, village);
      if (!own) this.hurtUnit(u, Math.trunc((this.hpMax(u) * (M.heavePct + Math.trunc((M.heavePct * near) / R))) / 100), null, at);
      this.fling(u, d < unitsFromCm(30) ? [at[0] + 1, at[1], at[2]] : at, M.throwMinCm + Math.trunc(((M.throwMaxCm - M.throwMinCm) * near) / R), M.downTicks);
      this.markOwn(u, own);
    }
    const ruin = unitsFromCm(M.ruinCm);
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      const [, c] = this.middleOf(b);
      if (dist2(c, at) >= ruin * ruin) continue;
      const hp = COMBAT.buildingHp[b.type] ?? 0;
      if (hp) this.buildings.apply({ kind: 'hurt', id: b.id, amount: HEALTH_FULL * 4 });
      else if (!this.wrecks.some((w) => w[0] === b.id)) this.wrecks.push([b.id, this.tickNo]);
    }
    const W = this.woods, g = this.graph;
    const torn: number[] = [];
    W.forNear(g.nearest(at, g.locate(at)), at, R, (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t]) torn.push(t);
    });
    torn.sort((a, b) => a - b);
    for (const t of torn) this.uprootTree(t, at, false);
  }

  /** Step 31: a lava bomb lands: people within bombHitCm (not her) hurt and thrown; buildings within bombFireCm hurt
   * and set burning; trees there set burning. */
  private lavaBomb(at: readonly number[], village: number): void {
    const LV = LAND.lava;
    const r = unitsFromCm(LV.bombHitCm);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || dist2(u.p, at) > r * r) continue;
      const own = this.isCasterOf(u, village);
      if (own && this.casting(u)) continue;
      this.credit(u, village);
      if (!own) this.hurtUnit(u, LV.bombDmg, null, at);
      this.fling(u, at, LV.bombKnockCm);
      this.markOwn(u, own);
    }
    const fr = unitsFromCm(LV.bombFireCm);
    for (const b of this.buildings.list) {
      if (!this.hittable(b)) continue;
      const br = fr + this.bRadius(b);
      if (dist2(this.info(b).c, at) > br * br) continue;
      this.hurtBuilding(b, LV.bombHurt);
      if (isKinBuilt(b.type) && b.fire === 0 && b.state !== DESTROYED) this.buildings.apply({ kind: 'burn', id: b.id });
    }
    const W = this.woods, g = this.graph;
    const burn: number[] = [];
    W.forNear(g.nearest(at, g.locate(at)), at, fr, (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t]) burn.push(t);
    });
    burn.sort((a, b) => a - b);
    for (const t of burn) this.uprootTree(t, at, true);
  }

  private starStrike(at: readonly number[], village: number): void {
    const S = LAND.star;
    const kill = unitsFromCm(S.killCm), thr = unitsFromCm(S.throwCm);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || this.isCasterOf(u, village)) continue;
      const d2v = dist2(u.p, at);
      if (d2v >= thr * thr) continue;
      const d = isqrt(d2v);
      this.credit(u, village);
      this.knock(u, at, unitsFromCm(300) + Math.trunc((unitsFromCm(900) * (thr - d)) / thr));
      if (d < kill) u.killed = true;
      else this.hurtUnit(u, Math.trunc((COMBAT.hp[ROLE_KIN] * (thr - d)) / (2 * thr)), null, at);
    }
    const hr = unitsFromCm(S.hurtCm), fr = unitsFromCm(S.fireCm);
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      const [, c] = this.middleOf(b);
      const d2v = dist2(c, at);
      if (d2v >= hr * hr) continue;
      const d = isqrt(d2v);
      const hp = COMBAT.buildingHp[b.type] ?? 0;
      if (hp) this.hurtBuilding(b, Math.trunc((hp * (S.hurtFar + Math.trunc(((S.hurtNear - S.hurtFar) * (hr - d)) / hr))) / 1000));
      if (d < fr && b.fire === 0) this.buildings.apply({ kind: 'burn', id: b.id });
    }
    const W = this.woods;
    const pt = this.graph.nearest(at, this.graph.locate(at));
    W.forNear(pt, at, unitsFromCm(S.radiusCm + 200), (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t]) this.uprootTree(t, at, true);
    });
  }

  /**
   * Wildwood: young pines and birches spring up on open ground within LAND.wild.radiusCm of `at`: up to two a grid
   * point (spots fixed by a hash of the point and the cast), not in water, on lava, on steep ground, in a building's
   * plot, or too close to a trunk, a boulder or anyone standing there. Each takes a spare place in the tree list.
   */
  private wildwood(at: readonly number[], seed: number): void {
    const g = this.graph;
    const Wd = LAND.wild;
    const r = unitsFromCm(Wd.radiusCm);
    const centre = g.nearest(at, g.locate(at));
    let grown = 0;
    for (const [p] of Spells.disc(g, centre, at, r)) {
      if (this.wetAt(p) < TREE_RULES.minHeightCm || this.spells.lava.vol[p] > 0 || this.spells.flooded(p) || this.steepAt(p) > Wd.steepCmPerM) continue;
      const f = g.face[p];
      const i0 = g.idx[p] % (GRID_N + 1), j0 = Math.trunc(g.idx[p] / (GRID_N + 1));
      for (let k = 0; k < Wd.perPoint; k++) {
        const h = Spells.hash(p, seed * 7 + k);
        // The cell to this point's lower-left or upper-right, and a spot in it.
        const i = Math.min(GRID_N - 1, Math.max(0, i0 - (k & 1))), j = Math.min(GRID_N - 1, Math.max(0, j0 - (k & 1)));
        const u = (h >>> 3) & 255, v = (h >>> 11) & 255;
        const spot = treeSpot(this.terrain, f, i, j, u, v);
        if (dist2(spot.pos, at) > r * r || spot.hCm < TREE_RULES.minHeightCm) continue;
        if (!this.free(spot.pos, p, unitsFromCm(Wd.gapCm)) || this.crowded(spot.pos, unitsFromCm(90))) continue;
        if (this.inPlot(spot.pos, p)) continue;
        // Step 81: the desert grows its own (ironthorn, a palm now and then). Step 83: the jungle too.
        const land = this.terrain.terrainAt(f, pointIndex(i, j));
        const species = land === SUNSCAR ? ((h >>> 19) % 4 === 0 ? PALM : THORN) : land === GREENWILD ? [CROWN, FERN, FERN, PADDLE, CANE][(h >>> 19) % 5] : (h >>> 19) % 3 === 0 ? 1 : 0;
        if (!this.growTree(f, i, j, u, v, spot, species, (h >>> 21) % TREE_VARIANTS, Wd.sizeMin + ((h >>> 5) % (Wd.sizeMax - Wd.sizeMin + 1)))) return;
        grown++;
        if (grown >= Wd.most) break;
      }
      if (grown >= Wd.most) break;
    }
    // The paths see the new trunks.
    if (grown) this.pathLayout = -1;
  }

  /** A full tree in a spare place of the list, at a spot in cell (f, i, j); false if there is no place left. */
  private growTree(f: number, i: number, j: number, u: number, v: number, spot: { readonly pos: readonly number[]; readonly hCm: number }, species: number, variant: number, size: number): boolean {
    const W = this.woods, T = W.trees, t = W.spare(this.wildNext);
    if (t < 0) return false;
    this.wildNext = t + 1;
    T.face[t] = f; T.i[t] = i; T.j[t] = j; T.u[t] = u; T.v[t] = v;
    T.species[t] = species;
    T.variant[t] = variant;
    T.size[t] = size;
    T.pos[t * 3] = spot.pos[0]; T.pos[t * 3 + 1] = spot.pos[1]; T.pos[t * 3 + 2] = spot.pos[2];
    T.groundCm[t] = spot.hCm;
    const pt = this.graph.idOf[f][pointIndex(i + (u >= 128 ? 1 : 0), j + (v >= 128 ? 1 : 0))];
    W.grow(t, pt, this.tickNo);
    this.fixed.place(t, spot.pos, UNIT_RULES.trunkR, pt);
    return true;
  }

  /** Trees with wood within r of p. */
  private treesNear(p: readonly number[], r: number): number {
    let n = 0;
    this.woods.forNear(this.pointOf(p), p, r, (t) => { if (this.woods.hasWork(t)) n++; });
    return n;
  }

  /**
   * Step 247: a small wood of `want` trees between lo and hi (cm) from p, on open ground where fewest homes would fit, of
   * the kinds that grow nearest to it. `off`: places it keeps away from.
   */
  private plantWood(p: readonly number[], lo: number, hi: number, want: number, off: readonly V[], room: Uint8Array): void {
    const g = this.graph, S = START, T = this.woods.trees, r = unitsFromCm(S.radiusCm), clear = unitsFromCm(S.radiusCm + 700) ** 2, low = unitsFromCm(lo);
    const start = this.pointOf(p), reach = this.paths.reachFrom(start);
    const ok = (q: number): boolean => this.wetAt(q) >= TREE_RULES.minHeightCm && this.steepAt(q) <= S.steepCmPerM && !this.paths.blocked[q] && reach[q] > 0;
    let best = -1, bs = -Infinity;
    for (const [q, d] of Spells.disc(g, start, p, unitsFromCm(hi))) {
      if (d < low || !ok(q)) continue;
      const c: V = [g.pos[q * 3], g.pos[q * 3 + 1], g.pos[q * 3 + 2]];
      if (off.some((o) => dist2(o, c) < clear)) continue;
      let open = 0;
      for (const [k] of Spells.disc(g, q, c, r)) if (ok(k)) open++;
      const score = Math.min(open, 40) * 100 - room[q] * 10;
      if (score > bs) { bs = score; best = q; }
    }
    if (best < 0) return;
    const c: V = [g.pos[best * 3], g.pos[best * 3 + 1], g.pos[best * 3 + 2]];
    // The ordinary trees nearest to it are what grows here.
    const kinds: [number, number][] = [];
    for (let t = 0; t < this.woods.wildFrom; t++) if (this.woods.state[t] === T_FULL && this.woods.logMax(t) === ECONOMY.logsPerTree && !T.giant[t] && T.species[t] !== MANGROVE && T.species[t] !== SNAG) kinds.push([dist2([T.pos[t * 3], T.pos[t * 3 + 1], T.pos[t * 3 + 2]], c), t]);
    kinds.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    kinds.length = Math.min(kinds.length, 12);
    if (!kinds.length) return;
    let left = want;
    const spots: V[] = [], gap = unitsFromCm(S.gapCm) ** 2;
    for (const [q] of Spells.disc(g, best, c, r)) {
      if (!ok(q)) continue;
      const f = g.face[q], i0 = g.idx[q] % (GRID_N + 1), j0 = Math.trunc(g.idx[q] / (GRID_N + 1));
      for (let k = 0; k < 4 && left > 0; k++) {
        const h = Spells.hash(q, 247 * 7 + k);
        const i = Math.min(GRID_N - 1, Math.max(0, i0 - (k & 1))), j = Math.min(GRID_N - 1, Math.max(0, j0 - (k >> 1))), u = (h >>> 3) & 255, v = (h >>> 11) & 255;
        const spot = treeSpot(this.terrain, f, i, j, u, v);
        if (spot.hCm < TREE_RULES.minHeightCm || spots.some((s) => dist2(s, spot.pos) < gap) || !this.free(spot.pos, q, unitsFromCm(30)) || this.inPlot(spot.pos, q)) continue;
        const like = kinds[(h >>> 19) % kinds.length][1];
        if (!this.growTree(f, i, j, u, v, spot, T.species[like], (h >>> 21) % TREE_VARIANTS, T.size[like])) return;
        spots.push([spot.pos[0], spot.pos[1], spot.pos[2]]);
        left--;
      }
    }
    this.pathLayout = -1;
  }

  /** Spell book: whether a spot is inside a standing building's plot (Wildwood never grows there). */
  private inPlot(p: readonly number[], pt: number): boolean {
    void p;
    const g = this.graph;
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      for (let c = 0; c < b.cells.length; c += 2)
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (g.at(b.face, b.cells[c] + di, b.cells[c + 1] + dj) === pt) return true;
    }
    return false;
  }

  /** Spell book batch 2: War Fever, Mist Veil or Swift Wind on everyone of village v's within r of `at` (Mist Veil
   * not on the Spiritcaller). */
  private bless(spell: number, v: number, at: readonly number[], r: number, until: number): void {
    if (spell === SPELL_WARD) return this.ward(v, at, r, until);
    for (const u of this.list) {
      if (u.village !== v || u.role === ROLE_WANDERER || !this.fightable(u) || dist2(u.p, at) > r * r) continue;
      if (spell === SPELL_FEVER) u.feverT = until;
      else if (spell === SPELL_SWIFT) u.swiftT = until;
      else if (spell === SPELL_VEIL && u.type !== CALLER) u.veilT = until;
    }
  }

  /** Step 30: Spirit Ward on up to LAND.ward.max of village v's people nearest `at` within r (never the Spiritcaller,
   * never a phantom); anyone of theirs sitting to listen to an enemy chant is freed. */
  private ward(v: number, at: readonly number[], r: number, until: number): void {
    const pick: [number, Unit][] = [];
    for (const u of this.list) {
      if (u.village !== v || u.type === CALLER || u.phantomT || u.role === ROLE_WANDERER || u.inside || u.vessel) continue;
      if (!(this.fightable(u) || u.state === FLYING)) continue;
      const d = dist2(u.p, at);
      if (d <= r * r) pick.push([d, u]);
    }
    pick.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
    for (let k = 0; k < pick.length && k < LAND.ward.max; k++) pick[k][1].wardT = until;
  }

  /** Step 30: under a Spirit Ward now? */
  warded(u: Unit): boolean {
    return u.wardT > this.tickNo;
  }

  private wardHit(u: Unit, from: readonly number[], spell: boolean): void {
    // (A held throw, as from a Whirlwind's core, sparks every few ticks, not every tick.)
    if (spell) for (let k = this.wardHits.length - 1; k >= 0 && this.wardHits[k].tick > this.tickNo - 4; k--) if (this.wardHits[k].id === u.id && this.wardHits[k].spell) return;
    this.wardHits.push({ id: u.id, from: [from[0], from[1], from[2]], tick: this.tickNo, spell });
    if (this.wardHits.length > 32) this.wardHits.shift();
  }

  /** Spell book batch 3: the Sky Spear strikes the person nearest `at` within reach (not her): huge damage and knocked
   * flat; it chains on to up to chainN people near (half-ish damage, knocked down twitching). With no one there, the
   * nearest building burns, else the nearest tree. Returns where it struck and the chained people's spots. */
  private skySpear(at: readonly number[], v: number): { at: readonly number[]; chain: (readonly number[])[] } {
    const S = LAND.spear;
    const pick = unitsFromCm(S.pickCm);
    const caster = this.list.find((u) => this.isCasterOf(u, v) && u.state === ALIVE) ?? null;
    const near = (c: readonly number[], r: number, skip: Set<number>): Unit | undefined => {
      let best: Unit | undefined, bd = r * r;
      for (const u of this.list) {
        if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || this.isCasterOf(u, v) || skip.has(u.id)) continue;
        const d = dist2(u.p, c);
        if (d < bd || (d === bd && best && u.id < best.id)) {
          bd = d;
          best = u;
        }
      }
      return best;
    };
    // Step 170: a Night Drake of another tribe overhead takes it.
    const high = unitsFromCm(LAND.drake.spearCm), drake = this.drakes.find((b) => b.village !== v && dist2(b.p, at) <= high * high);
    if (drake) {
      this.hurtDrake(drake, S.dmg);
      return { at: [drake.p[0], drake.p[1], drake.p[2]], chain: [] };
    }
    const struck = new Set<number>();
    const best = near(at, pick, struck);
    let hit: readonly number[] = at;
    const chain: (readonly number[])[] = [];
    if (best) {
      hit = [best.p[0], best.p[1], best.p[2]];
      struck.add(best.id);
      this.hurtUnit(best, S.dmg, caster, hit);
      // Knocked flat where it stands (not thrown): a short fall.
      if (best.state === ALIVE || best.state === DOWN) this.knock(best, hit, 0);
      // The chain: each jump from the last one hit to the nearest not yet struck.
      let from = hit;
      // Step 158: in a thunderstorm it jumps on to more.
      const jumps = this.skyAt(hit) & SKY_STORM ? STORM_CHAIN : S.chainN;
      for (let k = 0; k < jumps; k++) {
        const n = near(from, unitsFromCm(S.chainCm), struck);
        if (!n) break;
        struck.add(n.id);
        const p: readonly number[] = [n.p[0], n.p[1], n.p[2]];
        chain.push(p);
        this.hurtUnit(n, S.chainDmg, caster, from);
        if (n.state === ALIVE || n.state === DOWN) this.knock(n, p, 0);
        from = p;
      }
    } else {
      let bb: Building | undefined, bbd = Infinity;
      for (const b of this.buildings.list) {
        if (!this.hittable(b)) continue;
        const c = this.info(b).c, r = this.bRadius(b) + pick;
        const d = dist2(c, at);
        if (d <= r * r && d < bbd) {
          bbd = d;
          bb = b;
        }
      }
      if (bb) {
        hit = this.info(bb).c;
        this.hurtBuilding(bb, Math.trunc(((COMBAT.buildingHp[bb.type] ?? 0) * S.hurtPct) / 100));
        if (isKinBuilt(bb.type) && bb.fire === 0) this.buildings.apply({ kind: 'burn', id: bb.id });
      } else {
        // A tree: it burns and falls.
        const W = this.woods;
        let bt = -1, btd = pick * pick;
        const g = this.graph;
        W.forNear(g.nearest(at, g.locate(at)), at, pick, (t, d) => {
          if (W.state[t] === T_GONE || W.uprooted[t]) return;
          if (d < btd || (d === btd && t < bt)) {
            btd = d;
            bt = t;
          }
        });
        if (bt >= 0) {
          const tp = W.pos(bt);
          hit = [tp[0], tp[1], tp[2]];
          this.uprootTree(bt, hit, true);
        }
      }
    }
    return { at: hit, chain };
  }

  /** Spell book batch 3: an Ember Rain stone lands: people near it burned and thrown, a building it hits burns. */
  private emberStone(at: readonly number[], v: number): void {
    const E = LAND.embers;
    const r = unitsFromCm(E.hitCm);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || dist2(u.p, at) > r * r) continue;
      const own = this.isCasterOf(u, v);
      if (own && this.casting(u)) continue;
      this.credit(u, v);
      if (!own) this.hurtUnit(u, E.dmg, null, at);
      this.fling(u, at, E.knockCm);
      this.markOwn(u, own);
    }
    for (const b of this.buildings.list) {
      if (!this.hittable(b)) continue;
      const br = this.bRadius(b);
      if (dist2(this.info(b).c, at) > br * br) continue;
      this.hurtBuilding(b, E.hurt);
      if (isKinBuilt(b.type) && b.fire === 0) this.buildings.apply({ kind: 'burn', id: b.id });
    }
  }

  /** Step 27b: Ember Rain's fire over its circle: everyone in it (not her) catches fire and, but a Spiritcaller, runs
   * in a panic from the middle; ignite: buildings in it and trees in it burn. */
  private emberBurn(at: readonly number[], r: number, v: number, ignite: boolean): void {
    const E = LAND.embers, T = this.tickNo;
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || this.isCasterOf(u, v) || dist2(u.p, at) > r * r) continue;
      u.burnT = T + E.burnTicks;
      // Step 136: it runs from the middle for as long as it burns, and panicTicks more (no order holds it).
      if (u.type !== CALLER && this.fightable(u)) {
        this.frighten(u, at, Math.max(u.fearT, u.burnT + E.panicTicks));
        u.fearPass = 0;
      }
    }
    if (!ignite) return;
    for (const b of this.buildings.list) {
      if (!this.hittable(b)) continue;
      const br = r + this.bRadius(b);
      if (dist2(this.info(b).c, at) > br * br) continue;
      if (isKinBuilt(b.type) && b.fire === 0) this.buildings.apply({ kind: 'burn', id: b.id });
    }
    const W = this.woods, g = this.graph;
    const burn: number[] = [];
    W.forNear(g.nearest(at, g.locate(at)), at, r, (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t]) burn.push(t);
    });
    burn.sort((a, b) => a - b);
    for (const t of burn) this.uprootTree(t, at, true);
  }

  /** Spell book batch 3: Dread Howl on village v's enemies within r of `at` (never a Spiritcaller); step 59: Wasting
   * Fever on everyone within r of `at` but village v's own (never a Spiritcaller; Wanderers too). */
  private curse(spell: number, v: number, at: readonly number[], r: number, until: number): void {
    for (const u of this.list) {
      if (spell === SPELL_SICK) {
        if (dist2(u.p, at) <= r * r) this.catchSick(u, 100, v);
        continue;
      }
      if (u.village === v || u.type === CALLER || u.role === ROLE_WANDERER || !this.fightable(u) || dist2(u.p, at) > r * r) continue;
      this.frighten(u, at, until);
    }
  }

  /** Step 59: whether this one can fall sick now with village by's fever (alive, out in the open, not of village by,
   * not a Spiritcaller or a phantom, not sick already, not just recovered). */
  private canSicken(u: Unit, by: number): boolean {
    return u.state === ALIVE && u.village !== by && u.type !== CALLER && !u.inside && u.eve !== EVE_INSIDE && !u.phantomT && u.sickT === 0 && u.sickImm <= this.tickNo;
  }

  /** Step 59: village by's Wasting Fever takes hold at strength pow: a Kin on the village's work drops it (and its log). */
  catchSick(u: Unit, pow: number, by: number): void {
    if (!this.canSicken(u, by) || pow <= 0) return;
    u.sickT = this.tickNo + LAND.sick.ticks;
    u.sickPow = pow;
    u.sickN = 0;
    u.sickBy = by;
    this.sickStopWork(u);
  }

  /** Step 59: the sick cannot work: a Kin chopping, building or hauling goes back to village life. */
  private sickStopWork(u: Unit): void {
    if (u.type === KIN && !isWarrior(u) && (u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_HAUL || u.order === ORDER_GATHER)) this.goLife(u);
  }

  /** Step 59: sick in the open: true when this one is (sick or) still sick. */
  sick(u: Unit): boolean {
    return u.sickT > this.tickNo;
  }

  /** Step 59: each tick for a sick person: health drains, it spreads, it runs its course (faster by a Campfire or
   * praying at a Spirit Circle), and the one who is well again cannot catch it for a while. */
  private sickTick(u: Unit): void {
    const T = this.tickNo, S = LAND.sick;
    if ((T + u.id) % S.passEvery === 0) {
      // Resting by a lit Campfire, or praying at a Spirit Circle: the sickness runs restX times as fast.
      if (this.sickRests(u)) u.sickT = Math.max(T, u.sickT - (S.restX - 1) * S.passEvery);
      this.sickStopWork(u);
    }
    if (u.sickT <= T) {
      u.sickT = 0;
      u.sickPow = 0;
      u.sickBy = -1;
      u.sickImm = T + S.immuneTicks;
      return;
    }
    // Health: at full strength hurtPct per cent of a Kin's full health over the whole sickness, 1 at a time.
    const every = Math.max(1, Math.trunc((S.ticks * 10000) / (COMBAT.hp[0] * S.hurtPct * u.sickPow)));
    if ((T + u.id) % every === 0) {
      this.hurtUnit(u, 1, null, u.p);
      if (u.state !== ALIVE) return;
    }
    // It spreads to the nearest well person close by, weaker each catch.
    if ((T + u.id) % S.passEvery === 0 && u.sickN < S.passMax && u.sickPow >= S.passMin) {
      const pr = unitsFromCm(S.passCm);
      let best: Unit | null = null, bd = pr * pr + 1;
      for (const w of this.list) {
        if (w === u || !this.canSicken(w, u.sickBy)) continue;
        const d = dist2(w.p, u.p);
        if (d < bd) {
          bd = d;
          best = w;
        }
      }
      if (best) {
        u.sickN++;
        this.catchSick(best, Math.trunc((u.sickPow * S.passPct) / 100), u.sickBy);
      }
    }
  }

  /** Step 59: within campfireCm of a lit Campfire, or praying at a Spirit Circle. */
  private sickRests(u: Unit): boolean {
    if (u.order === ORDER_ACT && u.act === DO_PRAY && u.acting) return true;
    const r = unitsFromCm(LAND.sick.campfireCm);
    for (const b of this.buildings.list)
      if (b.type === CAMPFIRE && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && dist2(this.info(b).c, u.p) <= r * r) return true;
    return false;
  }

  private frighten(u: Unit, from: readonly number[], until: number): void {
    u.fearT = until;
    u.fearPass = 1;
    u.fearFrom[0] = from[0]; u.fearFrom[1] = from[1]; u.fearFrom[2] = from[2];
  }

  /** Each tick for a frightened person: passes it on; runs. True: it is panicking (no fighting). */
  private curseTick(u: Unit): boolean {
    const T = this.tickNo;
    if (u.fearT <= T) return false;
    // Step 136: a warrior on fire doesn't walk back into it afterwards: its place is where it ran to.
    if (u.burnT > T && isWarrior(u)) this.setPost(u, u.p);
    if (u.fearPass && (T + u.id) % 5 === 0) {
      const pr = unitsFromCm(LAND.howl.passCm);
      for (const w of this.list)
        if (w !== u && w.village === u.village && w.type !== CALLER && w.fearT <= T && w.state === ALIVE && !w.inside && dist2(w.p, u.p) <= pr * pr) {
          this.frighten(w, u.fearFrom, T + LAND.howl.ticks);
          u.fearPass = 0;
          break;
        }
    }
    if (!(u.order === ORDER_ACT && u.act === DO_FLEE)) {
      u.foeU = u.foeB = u.fireB = 0;
      u.auto = false;
      if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
      this.flee(u, u.fearFrom);
    }
    return true;
  }

  /** Step 61 (Elliott): a Stinging Swarm flies about after crowds of her enemies (never far from where it landed);
   * every enemy it passes through runs off a random way in a panic for a while. No damage; never her own tribe. */
  private swarmTick(s: { id: number; village: number; at: V; o: V; to: V; t0: number; rCm: number }, T: number): void {
    const M = MAGIC.swarm;
    const foe = (u: Unit): boolean => u.village !== s.village && !u.phantomT;
    const roam = unitsFromCm(M.roamCm);
    if ((T - s.t0) % M.seekEvery === 0) {
      // The enemy with the most calm enemies round it within seekCm (nearer first on a tie; the panicking don't count,
      // so it goes on to the next crowd); none: a seeded spot within roamCm of where it landed.
      const near = this.peopleNear(s.at, unitsFromCm(M.seekCm)).filter((u) => foe(u) && u.state === ALIVE && u.fearT <= T && !u.inside && dist2(u.p, s.o) <= roam * roam);
      const kr = unitsFromCm(M.knotCm);
      let best: Unit | null = null, bn = -1, bd = 0;
      for (const u of near) {
        let n = 0;
        for (const w of near) if (dist2(w.p, u.p) <= kr * kr) n++;
        const d = dist2(u.p, s.at);
        if (n > bn || (n === bn && d < bd)) {
          bn = n;
          bd = d;
          best = u;
        }
      }
      if (best) s.to = [best.p[0], best.p[1], best.p[2]];
      else if (dist2(s.to, s.at) <= unitsFromCm(M.speedCm * 2) ** 2 || (T - s.t0) % (M.seekEvery * 4) === 0) {
        const h = Spells.hash(T, s.id);
        const r = [((h & 0x3ff) - 512) * 64, (((h >>> 10) & 0x3ff) - 512) * 64, (((h >>> 20) & 0x3ff) - 512) * 64];
        const d = scaleTo(tangent(r, s.o), Math.trunc((roam * (40 + ((h >>> 5) % 60))) / 100));
        if (len(d)) s.to = onSphere([s.o[0] + d[0], s.o[1] + d[1], s.o[2] + d[2]]);
      }
    }
    // Fly toward it, held within roamCm of where it landed.
    const step = unitsFromCm(M.speedCm);
    const d = [s.to[0] - s.at[0], s.to[1] - s.at[1], s.to[2] - s.at[2]];
    const dl = isqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
    if (dl > step) {
      const mv = scaleTo(tangent(d, s.at), step);
      const next = onSphere([s.at[0] + mv[0], s.at[1] + mv[1], s.at[2] + mv[2]]);
      if (dist2(next, s.o) <= roam * roam) s.at = next;
    }
    if ((T - s.t0) % M.every !== 0) return;
    const fr = unitsFromCm(M.fleeCm);
    for (const u of this.peopleNear(s.at, unitsFromCm(s.rCm))) {
      if (!foe(u) || u.state !== ALIVE || u.type === CALLER || u.fearT > T) continue;
      // Step 152: those in a canoe or a balloon leap out of it (all but a Spiritcaller).
      if (u.vessel) {
        const h = Spells.hash(T * 7 + u.id, s.id);
        const side = scaleTo(tangent([((h & 0x3ff) - 512) * 64, (((h >>> 10) & 0x3ff) - 512) * 64, (((h >>> 20) & 0x3ff) - 512) * 64], u.p), unitsFromCm(100));
        this.knock(u, [u.p[0] - side[0], u.p[1] - side[1], u.p[2] - side[2]], unitsFromCm(M.leapCm), false, true);
        if (u.vessel) continue; // (a Spirit Ward kept it calm)
      }
      // Panic: runs a random way (its own, seeded) for panicTicks (no passing it on).
      const h = Spells.hash(T * 7 + u.id, s.id);
      const r = [((h & 0x3ff) - 512) * 64, (((h >>> 10) & 0x3ff) - 512) * 64, (((h >>> 20) & 0x3ff) - 512) * 64];
      let away = scaleTo(tangent(r, u.p), fr);
      if (!len(away)) away = scaleTo(tangent([u.h[0], u.h[1], u.h[2]], u.p), fr);
      u.fearT = T + M.panicTicks;
      u.fearPass = 0;
      u.fearFrom[0] = u.p[0] - away[0]; u.fearFrom[1] = u.p[1] - away[1]; u.fearFrom[2] = u.p[2] - away[2];
      this.stopAct(u);
      u.order = ORDER_NONE;
    }
  }

  /** Spell book batch 4: the mind spells land. */
  private mind(spell: number, v: number, at: readonly number[]): void {
    const T = this.tickNo;
    if (spell === SPELL_CALL) {
      const r = unitsFromCm(LAND.call.radiusCm);
      // Step 28: the Wanderers in the wave stop, face her and kneel; kneelTicks later they join (callTick).
      const her = this.list.find((c) => c.type === CALLER && c.village === v && c.state === ALIVE && !c.phantomT);
      for (const u of this.list) {
        if (u.role !== ROLE_WANDERER || u.state !== ALIVE || u.callT || u.vessel || dist2(u.p, at) > r * r) continue;
        this.clearWork(u, true);
        this.leaveLife(u);
        this.stopAct(u);
        this.dropFight(u);
        u.order = ORDER_NONE;
        u.walking = false;
        u.speed = 0;
        u.callT = T + LAND.call.kneelTicks;
        u.callV = v;
        u.wildSit = false;
        this.setTarget(u, u.p);
        const f = her ? her.p : at;
        u.face[0] = f[0]; u.face[1] = f[1]; u.face[2] = f[2];
      }
    } else if (spell === SPELL_TRANCE) {
      // Step 162: wider on ground that suits it.
      const r = Math.trunc((unitsFromCm(LAND.trance.radiusCm) * this.strengthAt(SPELL_TRANCE, at)) / 100);
      for (const u of this.list) {
        if (u.village === v || u.type === CALLER || u.role === ROLE_WANDERER || u.phantomT || !this.fightable(u) || dist2(u.p, at) > r * r) continue;
        this.dropFight(u);
        u.tranceT = T + LAND.trance.ticks;
        u.tribe = v % 4;
        u.disguisedAs = -1;
      }
    } else if (spell === SPELL_BIND) {
      const r = unitsFromCm(LAND.bind.pickCm);
      let best: Unit | undefined, bd = r * r;
      for (const u of this.list) {
        if (u.village === v || u.type === CALLER || u.role === ROLE_WANDERER || u.phantomT || !this.fightable(u)) continue;
        const d = dist2(u.p, at);
        if (d < bd || (d === bd && best && u.id < best.id)) {
          bd = d;
          best = u;
        }
      }
      if (best) this.convert(best, v);
    } else if (spell === SPELL_MIRROR) {
      const spot = this.placesAround(onSphere(at), 1)[0];
      if (!spot) return;
      const [p, point] = spot;
      const c = this.list.find((u) => u.type === CALLER && u.village === v && !u.phantomT);
      const h = c ? c.h : scaleTo(tangent(this.basis(p)[0], p), Q);
      const m = this.newUnit(v, p, [h[0], h[1], h[2]], point, false, CALLER);
      m.phantomT = T + LAND.mirror.ticks;
    } else if (spell === SPELL_HOST) {
      const H = LAND.host;
      let k = 0;
      // Step 165: two more on ground that suits it.
      const more = this.strengthAt(SPELL_HOST, at) > 100 ? H.frost : 0, shields = H.shield + (more >> 1);
      for (const [p, point] of this.placesAround(onSphere(at), H.shield + H.ember + more)) {
        const e = this.basis(p);
        const u = this.newUnit(v, p, scaleTo(tangent(e[0], p), Q), point, false);
        u.role = k++ < shields ? ROLE_SHIELD : ROLE_EMBER;
        u.hp = this.hpMax(u);
        u.phantomT = T + H.ticks;
      }
    }
  }

  /** Spell book batch 5: the travel spells land. */
  private travel(spell: number, v: number, from: readonly number[], at: readonly number[]): void {
    const T = this.tickNo;
    if (spell === SPELL_STEP) {
      const r = unitsFromCm(LAND.step.takeCm);
      const ids = this.list.filter((u) => u.village === v && u.role !== ROLE_WANDERER && u.state === ALIVE && !u.inside && !u.onTower && dist2(u.p, from) <= r * r).map((u) => u.id);
      const was = ids.map((id) => [...this.byId(id)!.p] as V);
      this.warp(ids, at);
      this.jump(from, at, ids.map((id, k) => ({ id, a: was[k], b: [...this.byId(id)!.p] as V })));
    } else if (spell === SPELL_GATE) {
      this.gates.push({ id: this.nextGate++, village: v, a: onSphere(from), b: onSphere(at), t0: T, until: T + LAND.gate.ticks });
    } else if (spell === SPELL_FEATHER) {
      const r = unitsFromCm(LAND.feather.radiusCm);
      for (const u of this.list) if (u.village === v && u.role !== ROLE_WANDERER && this.fightable(u) && dist2(u.p, at) <= r * r) u.floatT = T + LAND.feather.ticks;
    } else if (spell === SPELL_DRAKE) {
      const c = onSphere(at);
      this.drakes.push({ id: this.nextGate++, village: v, p: [c[0], c[1], c[2]], h: scaleTo(tangent([at[0] - from[0], at[1] - from[1], at[2] - from[2]], c), Q), goal: [c[0], c[1], c[2]], foe: 0, how: 0, rest: T + LAND.drake.firstTicks, struck: -1, prey: 0, fireT: -1, hunts: 0, hp: LAND.drake.hp, hurt: -1, t0: T, until: T + Math.trunc((LAND.drake.ticks * this.strengthAt(SPELL_DRAKE, at)) / 100) });
    }
  }

  private nextGate = 1;

  /**
   * The Last Gathering (step 167; spell book batch 6). Its ring stands on open ground as near as can be to halfway
   * between the caster's village and the nearest other. Every tribe's people (not Wanderers), wherever they are, are
   * put down inside it on their own side, and fight; nobody leaves it. After LAND.gather.fightTicks the ring itself
   * starts to wear them all down, so it always ends. The last tribe standing in it wins the match (match.ts).
   */
  private gather(v: number): void {
    if (this.gathering && this.gathering.winner === -1) return;
    const n = this.terrain.villages.length;
    const home = this.villagePos(v % n);
    let other = -1, od = Infinity;
    for (let w = 0; w < n; w++) {
      // (Only a tribe that still has somebody.)
      if (w === v % n || !this.list.some((u) => u.village === w && this.gatherable(u))) continue;
      const d = dist2(this.villagePos(w), home);
      if (d < od) {
        od = d;
        other = w;
      }
    }
    if (other < 0) return;
    const there = this.villagePos(other);
    const all = this.list.filter((u) => this.gatherable(u)).length;
    const ringCm = Math.min(LAND.gather.ringMaxCm, Math.max(LAND.gather.ringCm, 1000 + all * LAND.gather.perManCm));
    const at = this.openGround(onSphere([(home[0] + there[0]) >> 1, (home[1] + there[1]) >> 1, (home[2] + there[2]) >> 1]), unitsFromCm(ringCm));
    this.gathering = { at, village: v, t0: this.tickNo, winner: -1, ended: -1, ringCm };
    const ways: { id: number; a: V; b: V }[] = [];
    for (let w = 0; w < n; w++) this.pullIn(w, this.list.filter((u) => u.village === w && this.gatherable(u)), ways);
    this.jump(at, at, ways, SPELL_GATHER);
  }

  private gatherable(u: Unit): boolean {
    return u.role !== ROLE_WANDERER && u.state === ALIVE && !u.phantomT && !u.gathered && u.village >= 0 && u.village < this.terrain.villages.length;
  }

  /** The dry, clear ground nearest to `mid` with room for a ring of radius r (units), or the best there is. */
  private openGround(mid: V, r: number): V {
    const e = this.basis(mid), step = Math.trunc(r / 2);
    let best = mid, most = -1, start = this.graph.locate(mid);
    const spots = Units.hexSlots(40, Math.trunc(r / 3)).filter(([a, b]) => a * a + b * b <= r * r);
    for (const [a, b] of Units.hexSlots(120, step).slice(0, 120)) {
      const c = this.offset(mid, e, a, b), ce = this.basis(c);
      start = this.graph.nearest(c, start);
      let good = 0, q = start;
      for (const [x, y] of spots) {
        const p = this.offset(c, ce, x, y);
        q = this.graph.nearest(p, q);
        if (this.free(p, q, 0)) good++;
      }
      if (good > most) {
        most = good;
        best = c;
      }
      if (good * 100 >= spots.length * LAND.gather.openPct) break; // (nearest first: near enough to all of it is good enough)
    }
    return best;
  }

  /** Puts these people of village w down in the ring, on their own side, from wherever they are. */
  private pullIn(w: number, us: readonly Unit[], ways: { id: number; a: V; b: V }[]): void {
    const G = this.gathering;
    if (!G || !us.length) return;
    const { at } = G, home = this.villagePos(w), side = unitsFromCm(Math.trunc((G.ringCm * LAND.gather.sidePct) / 100));
    const was = us.map((u) => [u.p[0], u.p[1], u.p[2]] as V);
    for (const u of us) {
      // Out of boats, Huts, lodges and towers first.
      if (u.vessel) this.unseat(u);
      u.stay = u.backIn = u.tower = u.storm = 0;
      u.shelter = false;
      u.inside = u.onTower = false;
      this.leaveWar(u);
      u.queue.length = 0;
    }
    let dir = scaleTo(tangent([home[0] - at[0], home[1] - at[1], home[2] - at[2]], at), Q);
    if (!len(dir)) dir = scaleTo(tangent(this.basis(at)[0], at), Q);
    const ids = us.map((u) => u.id);
    this.warp(ids, onSphere([at[0] + Math.trunc((dir[0] * side) / Q), at[1] + Math.trunc((dir[1] * side) / Q), at[2] + Math.trunc((dir[2] * side) / Q)]));
    us.forEach((u, k) => {
      u.gathered = true;
      u.sickT = u.fearT = u.tranceT = 0;
      u.tribe = u.village % 4;
      ways.push({ id: u.id, a: was[k], b: [u.p[0], u.p[1], u.p[2]] });
    });
  }

  /** The Last Gathering each tick: everyone in it takes on the nearest enemy; it ends when one tribe (or none) is left. */
  private gatherTick(): void {
    const G = this.gathering;
    if (!G || G.winner !== -1) return;
    const T = this.tickNo, age = T - G.t0;
    const left = new Set<number>();
    const seek = unitsFromCm(LAND.gather.seekCm), ring = unitsFromCm(G.ringCm);
    // Anyone who was in the air or flat on their back when it began comes too.
    if (age < LAND.gather.lateTicks && age % 5 === 0)
      for (let w = 0; w < this.terrain.villages.length; w++) {
        const ways: { id: number; a: V; b: V }[] = [];
        this.pullIn(w, this.list.filter((u) => u.village === w && this.gatherable(u)), ways);
        if (ways.length) this.jump(G.at, G.at, ways, SPELL_GATHER);
      }
    const wear = age > LAND.gather.fightTicks && age % 10 === 0;
    for (const u of this.list) {
      if (!u.gathered) continue;
      if (u.state !== ALIVE && u.state !== DOWN && u.state !== FLYING) {
        u.gathered = false;
        continue;
      }
      if (wear && u.state === ALIVE) {
        this.hurtUnit(u, Math.max(1, Math.trunc((this.hpMax(u) * LAND.gather.wearPct) / 100)), null, G.at);
        if (u.state !== ALIVE) continue;
      }
      left.add(u.tribe);
      if (u.state !== ALIVE) continue;
      const d2v = dist2(u.p, G.at);
      if (d2v > ring * ring) {
        // Nobody leaves: back a step or two inside.
        const d = isqrt(d2v), k = ring - unitsFromCm(150);
        this.warp([u.id], onSphere([0, 1, 2].map((i) => G.at[i] + Math.trunc(((u.p[i] - G.at[i]) * k) / d))));
        continue;
      }
      if (age < LAND.gather.holdTicks || u.foeU || (T + u.id) % COMBAT.scanTicks !== 0) continue;
      const f = this.nearestEnemy(u, u.p, seek);
      if (f) {
        if (u.order === ORDER_ACT && u.act === DO_FLEE) this.stopAct(u);
        this.autoFight(u, f);
      }
    }
    if (left.size > 1) return;
    G.winner = left.size ? [...left][0] : -2;
    G.ended = T;
    for (const u of this.list) {
      if (!u.gathered) continue;
      u.gathered = false;
      if (u.state === ALIVE && u.type === KIN && !isWarrior(u) && !u.foeU) this.goLife(u);
    }
  }

  private jump(a: readonly number[], b: readonly number[], who: readonly { id: number; a: V; b: V }[] = [], spell = SPELL_STEP): void {
    this.jumps.push({ a: [a[0], a[1], a[2]], b: [b[0], b[1], b[2]], at: this.tickNo, who, spell });
    if (this.jumps.length > 32) this.jumps.shift();
  }

  /** Each tick: Spirit Gates take those of theirs who step in to the other ring; Night Drakes hunt. */
  private travelTick(): void {
    const T = this.tickNo;
    for (let k = 0; k < this.gates.length; k++) {
      const g = this.gates[k];
      if (T >= g.until) {
        this.gates.splice(k--, 1);
        continue;
      }
      const r = unitsFromCm(LAND.gate.ringCm);
      for (const u of this.list) {
        if (u.village !== g.village || u.state !== ALIVE || u.inside || u.gateT > T || this.casting(u)) continue;
        const inA = dist2(u.p, g.a) <= r * r, inB = !inA && dist2(u.p, g.b) <= r * r;
        if (!inA && !inB) continue;
        const to = inA ? g.b : g.a;
        this.warp([u.id], to);
        u.gateT = T + LAND.gate.againTicks;
        this.jump(inA ? g.a : g.b, to);
      }
    }
    for (let k = 0; k < this.drakes.length; k++) {
      const b = this.drakes[k];
      if (T < b.until && b.hp > 0) {
        this.drakeTick(b);
        continue;
      }
      this.showEnd(SPELL_DRAKE, b.village, b.p);
      if (b.hp <= 0) {
        this.drakesDown.push({ id: b.id, p: [b.p[0], b.p[1], b.p[2]], at: T });
        if (this.drakesDown.length > 8) this.drakesDown.shift();
      }
      this.drakes.splice(k--, 1);
    }
  }

  /** A Night Drake's tick: it picks someone out, runs them down and eats them, or breathes fire along the ground over
   * them; then roams on till it is ready again. Emberthrowers it threatens shoot at it. */
  private drakeTick(b: Drake): void {
    const T = this.tickNo, D = LAND.drake;
    const breathing = b.fireT >= 0 && T < b.fireT + D.fireTicks;
    let foe = b.foe ? this.byId(b.foe) : undefined;
    if (!breathing && (!foe || !this.preyOf(b, foe))) {
      foe = undefined;
      b.foe = 0;
      if (T >= b.rest) foe = this.drakePrey(b);
    }
    if (foe && !breathing) {
      // They run for it.
      if ((T + b.id) % 5 === 0 && this.fightable(foe)) {
        this.frighten(foe, b.p, T + 12);
        foe.fearPass = 0;
      }
      const d = isqrt(dist2(b.p, foe.p));
      if (b.how === 1 && d <= unitsFromCm(D.fireFromCm)) {
        this.turnDrake(b, foe.p);
        b.fireT = T;
        this.drakeOn(b, D.fireCm);
        this.drakeFire(b);
        return;
      }
      this.turnDrake(b, foe.p);
      this.drakeOn(b, Math.min(D.huntCm, Math.max(1, Math.trunc((d * PLANET_RADIUS_M * 100) / SPHERE_UNITS))));
      if (b.how === 0 && dist2(b.p, foe.p) <= unitsFromCm(D.biteCm) * unitsFromCm(D.biteCm)) {
        // Snatched up in its jaws: gone in a moment.
        if (foe.village >= 0 && b.village < this.kills.length) this.kills[b.village]++;
        this.hurtUnit(foe, 100000, null, b.p);
        if (foe.state === DEAD) foe.stateT = D.eatTicks;
        b.prey = foe.id;
        b.struck = T;
        this.drakeRests(b);
      }
    } else if (breathing) {
      this.drakeOn(b, D.fireCm);
      this.drakeFire(b);
      if (T + 1 >= b.fireT + D.fireTicks) this.drakeRests(b);
    } else {
      // Roaming: on from place to place, a long way round.
      const near = unitsFromCm(D.roamCm) >> 3;
      if (dist2(b.p, b.goal) <= near * near) {
        const side = scaleTo(crossR(b.p, b.h), Q), w = this.rng.nextInt(141) - 70, far = unitsFromCm(D.roamCm);
        const to = scaleTo([b.h[0] * 100 + side[0] * w, b.h[1] * 100 + side[1] * w, b.h[2] * 100 + side[2] * w], Q);
        const g = onSphere([b.p[0] + Math.trunc((to[0] * far) / Q), b.p[1] + Math.trunc((to[1] * far) / Q), b.p[2] + Math.trunc((to[2] * far) / Q)]);
        b.goal[0] = g[0]; b.goal[1] = g[1]; b.goal[2] = g[2];
      }
      this.turnDrake(b, b.goal);
      this.drakeOn(b, D.cruiseCm);
    }
    this.shootDrake(b);
  }

  private drakeRests(b: Drake): void {
    b.foe = 0;
    b.rest = this.tickNo + LAND.drake.restTicks;
    // (On the way it was flying.)
    const far = unitsFromCm(LAND.drake.roamCm), g = onSphere([b.p[0] + Math.trunc((b.h[0] * far) / Q), b.p[1] + Math.trunc((b.h[1] * far) / Q), b.p[2] + Math.trunc((b.h[2] * far) / Q)]);
    b.goal[0] = g[0]; b.goal[1] = g[1]; b.goal[2] = g[2];
  }

  private turnDrake(b: Drake, to: readonly number[]): void {
    const h = scaleTo(tangent([to[0] - b.p[0], to[1] - b.p[1], to[2] - b.p[2]], b.p), Q);
    if (len(h)) {
      b.h[0] = h[0]; b.h[1] = h[1]; b.h[2] = h[2];
    }
  }

  /** On by cm along its heading. */
  private drakeOn(b: Drake, cm: number): void {
    const s = unitsFromCm(cm), n = onSphere([b.p[0] + Math.trunc((b.h[0] * s) / Q), b.p[1] + Math.trunc((b.h[1] * s) / Q), b.p[2] + Math.trunc((b.h[2] * s) / Q)]);
    b.p[0] = n[0]; b.p[1] = n[1]; b.p[2] = n[2];
    const h = scaleTo(tangent(b.h, b.p), Q);
    if (len(h)) {
      b.h[0] = h[0]; b.h[1] = h[1]; b.h[2] = h[2];
    }
  }

  /** Its next prey: anyone it can see within seekCm, as chance has it (so it ranges about); else the nearest there is. */
  private drakePrey(b: Drake): Unit | undefined {
    const D = LAND.drake, r = unitsFromCm(D.seekCm), near: Unit[] = [];
    let far: Unit | undefined, bd = Infinity;
    for (const u of this.list) {
      if (!this.preyOf(b, u)) continue;
      const d = dist2(u.p, b.p);
      if (d <= r * r) near.push(u);
      if (d < bd || (d === bd && far && u.id < far.id)) {
        bd = d;
        far = u;
      }
    }
    const foe = near.length ? near[this.rng.nextInt(near.length)] : far;
    if (!foe) return undefined;
    b.foe = foe.id;
    // Fire over a knot of them, every other time; else it wants to eat.
    const c = unitsFromCm(D.knotCm);
    let n = 0;
    for (const u of near) if (dist2(u.p, foe.p) <= c * c) n++;
    b.how = n >= D.knot && b.hunts % 2 === 1 ? 1 : 0;
    b.hunts++;
    return foe;
  }

  /** One tick of its breath: the ground ahead of and under it burns, and whoever is there (not her). */
  private drakeFire(b: Drake): void {
    const D = LAND.drake, T = this.tickNo, a = unitsFromCm(D.aheadCm), r = unitsFromCm(D.flameCm);
    // (The flame takes a moment to come down.)
    if (T < b.fireT + D.reachTicks) return;
    const at = onSphere([b.p[0] + Math.trunc((b.h[0] * a) / Q), b.p[1] + Math.trunc((b.h[1] * a) / Q), b.p[2] + Math.trunc((b.h[2] * a) / Q)]);
    if ((T - b.fireT) % 3 === 0) this.impacts.push({ p: at, at: T, breath: true });
    for (const u of [...this.list]) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || this.isCasterOf(u, b.village) || dist2(u.p, at) > r * r || this.altOf(u) > VESSEL.hitCm) continue;
      this.hurtUnit(u, D.flameDmg, null, b.p);
      if (u.state !== ALIVE && u.state !== DOWN) continue;
      u.burnT = Math.max(u.burnT, T + LAND.embers.burnTicks);
      if (u.type !== CALLER && this.fightable(u)) {
        this.frighten(u, b.p, Math.max(u.fearT, T + LAND.embers.panicTicks));
        u.fearPass = 0;
      }
    }
    for (const h of this.buildings.list) {
      if (!this.hittable(h) || h.village === b.village) continue;
      const br = r + this.bRadius(h);
      if (dist2(this.info(h).c, at) > br * br) continue;
      this.hurtBuilding(h, D.flameHut);
      if (isKinBuilt(h.type) && h.health * 100 <= HEALTH_FULL * COMBAT.ballBurnPct) this.buildings.apply({ kind: 'burn', id: h.id });
    }
  }

  /** Emberthrowers of the other tribes with nothing better to do throw at it as it comes within reach. */
  private shootDrake(b: Drake): void {
    const D = LAND.drake, T = this.tickNo, r = unitsFromCm(D.shotCm);
    for (const u of this.list) {
      if (u.role !== ROLE_EMBER || u.type !== KIN || u.state !== ALIVE || u.inside || u.phantomT || u.village === b.village || u.tribe === b.village % 4) continue;
      if (u.foeU || u.foeB || u.fireB || u.listen || u.fearT > T || T < u.nextSwing || (u.speed > 0 && !u.vessel) || dist2(u.p, b.p) > r * r) continue;
      const fly = Math.max(2, Math.trunc(isqrt(dist2(u.p, b.p)) / unitsFromCm(COMBAT.fireCmPerTick)) + 1), lead = COMBAT.fireLeave + fly;
      const on = unitsFromCm((b.foe ? D.huntCm : D.cruiseCm) * lead);
      const to = onSphere([b.p[0] + Math.trunc((b.h[0] * on) / Q), b.p[1] + Math.trunc((b.h[1] * on) / Q), b.p[2] + Math.trunc((b.h[2] * on) / Q)]);
      const dir = scaleTo(tangent([to[0] - u.p[0], to[1] - u.p[1], to[2] - u.p[2]], u.p), Q);
      if (len(dir) && !u.vessel) {
        u.h[0] = dir[0]; u.h[1] = dir[1]; u.h[2] = dir[2];
      }
      u.swing = T;
      u.swingKind = 1;
      u.nextSwing = T + COMBAT.fireTicks + this.rng.nextInt(4);
      for (const s of [-1, 1]) this.balls.push({ id: this.nextBall++, owner: u.id, tribe: u.tribe, from: [u.p[0], u.p[1], u.p[2]], to, t0: T + COMBAT.fireLeave, at: T + lead, side: s, pct: this.ballPct(u), fromCm: this.altOf(u), toCm: D.highCm, drake: b.id, ...this.leavesFrom(u) });
    }
  }

  private hurtDrake(b: Drake, dmg: number): void {
    b.hp -= dmg;
    b.hurt = this.tickNo;
  }

  /** Whom a Night Drake hunts: the enemies of its tribe (people, not Spiritcallers or Wanderers), out in the open, that it can see. */
  private preyOf(b: Drake, u: Unit): boolean {
    return u.village !== b.village && u.tribe !== b.village % 4 && u.type !== CALLER && u.role !== ROLE_WANDERER && u.state === ALIVE && !u.inside && !u.onTower && !u.phantomT && !this.hiddenFrom(u, b.village % 4);
  }

  /** Out of any fight, work or chant (a mind spell takes it). */
  private dropFight(u: Unit): void {
    if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
    if (u.listen) {
      u.listen = 0;
      u.listenT = 0;
    }
    u.foeU = u.foeB = u.fireB = 0;
    u.backB = 0;
    u.auto = false;
    u.acting = false;
    if (u.type === KIN && !isWarrior(u)) {
      this.clearWork(u, true);
      this.stopAct(u);
      this.leaveLife(u);
    }
    u.order = ORDER_NONE;
    this.setTarget(u, u.p);
  }

  /** Joins village v for good (a Truthsinger's convert, Soul Bind, Call of Kin): a Wanderer becomes a Kin. */
  private convert(f: Unit, v: number): void {
    this.dropFight(f);
    if (f.role === ROLE_WANDERER) f.role = ROLE_KIN;
    f.tribe = v % 4;
    f.village = v;
    f.tranceT = 0;
    f.disguisedAs = -1;
    f.scout = false;
    f.converted = this.tickNo;
    f.homeId = 0;
    f.lodge = 0;
    f.hutId = 0;
    const c = this.villagePos(v % this.terrain.villages.length);
    f.home[0] = c[0]; f.home[1] = c[1]; f.home[2] = c[2];
    this.conversions++;
    if (f.type === KIN && !isWarrior(f)) this.goLife(f);
    else this.setPost(f, f.p);
  }

  /** Step 162: the song has just taken them: they stand and sway a moment before they turn on their own. */
  swaying(u: Unit): boolean {
    return u.tranceT - this.tickNo > LAND.trance.ticks - LAND.trance.swayTicks;
  }

  /** Each tick for one in a trance: fights the nearest enemy of its new side; when it wears off, back to its own. */
  private tranceTick(u: Unit): void {
    const T = this.tickNo;
    if (u.tranceT <= T) {
      u.tranceT = 0;
      u.tribe = u.village % 4;
      this.dropFight(u);
      if (u.type === KIN && !isWarrior(u)) this.goLife(u);
      return;
    }
    if (this.swaying(u)) return;
    if (!u.foeU && !u.foeB && (T + u.id) % COMBAT.scanTicks === 0) {
      const f = this.nearestEnemy(u, u.p, unitsFromCm(LAND.trance.seekCm));
      if (f) this.autoFight(u, f);
    }
  }

  /** A phantom is gone (hit, or its time is up): no body. */
  private vanish(u: Unit): void {
    this.clearWork(u, true);
    this.leaveLife(u);
    this.stopAct(u);
    this.leaveWar(u);
    u.foeU = u.foeB = u.fireB = 0;
    u.order = ORDER_NONE;
    u.speed = 0;
    u.walking = false;
    u.hp = 0;
    u.state = DROWNED;
    u.stateT = 1;
    this.pops.push({ p: [u.p[0], u.p[1], u.p[2]], at: this.tickNo });
    if (this.pops.length > 32) this.pops.shift();
  }

  /** Rushing Tide: a building standing in the water loses `hurt` health steps. */
  private floodHurt(flooded: (pt: number) => boolean, hurt: number): void {
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || !isKinBuilt(b.type)) continue;
      const [pt] = this.middleOf(b);
      if (flooded(pt)) {
        this.buildings.apply({ kind: 'hurt', id: b.id, amount: hurt });
        this.buildingHurt.set(b.id, this.tickNo);
      }
    }
  }

  /** After a land spell: the friendly areas, placing areas and places to stroll to again; paths through new water redone. */
  private rebuildAreas(changed: Iterable<number>): void {
    // Only the villages the change reaches (their area and a margin) are worked out again, the rest are kept.
    const g = this.graph;
    const W = this.woods;
    const reach = UNIT_RULES.areaR + unitsFromCm(1500);
    const centres = this.terrain.villages.map((_, v) => this.villagePos(v));
    const hit = new Set<number>();
    for (const p of changed) for (let v = 0; v < centres.length; v++) if (!hit.has(v) && g.d2(p, centres[v]) <= reach * reach) hit.add(v);
    if (hit.size) {
      const treePoints = new Set<number>();
      for (let t = 0; t < W.count; t++) if (W.state[t] !== T_GONE && !W.uprooted[t]) treePoints.add(g.idOf[W.trees.face[t]][pointIndex(W.trees.i[t], W.trees.j[t])]);
      this.clearOutposts();
      for (const v of [...hit].sort((a, b) => a - b)) {
        for (const p of this.safeList[v] ?? []) if (this.safe[p] === v) this.safe[p] = -1;
        this.buildFriendlyArea(v, treePoints);
      }
      // The placing areas follow on the next tick (spread out); the doors and the Campfire's place are added back by
      // refreshHuts.
      this.zonesDue = this.tickNo + 1;
      this.hutVersion = -1;
    }
    // Paths through new water are found again (the changed points' blocking was refreshed as they moved).
    const B = this.paths.blocked;
    for (const u of this.list) {
      const path = u.path;
      if (!path || u.state !== ALIVE) continue;
      for (let k = u.pathI; k < path.length - 1; k++)
        if (B[path[k]]) {
          this.seek(u, u.target);
          break;
        }
    }
  }
  /** Step 12a: the tick the placing areas are worked out again (after a land spell), or -1. */
  private zonesDue = -1;

  /**
   * Each village's placing area. Step 16b (Elliott): territory grows from what a village has built: every point within
   * BUILD.areaSteps steps of its Spirit Circle or of any of its finished buildings (land above the water line), so a
   * base spreads as far as its buildings stay close together; the first village to reach a point keeps it. A village
   * with no building yet (tests, a bare world) has its friendly area instead. Watch Towers may also go further out:
   * within BUILD.towerSteps of the area (towerZone), to start a new base there.
   */
  private buildZones(): void {
    const g = this.graph;
    const V = this.terrain.villages.length;
    this.zone.fill(0);
    this.towerZone.fill(0);
    // Step 50 (Elliott): each village's own area, worked out on its own: territories may overlap and are shared. Seeds
    // with a reach (grid steps): the Spirit Circle (the village centre) circleSteps, a Watch Tower towerAreaSteps, any
    // other finished building areaSteps (step 216: a Storehouse too, so homes can be built beside food).
    const seeds: number[][] = Array.from({ length: V }, () => []);
    const ids: number[] = [];
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || b.type === WOODPILE) continue;
      if (b.progress < PROGRESS_FULL && b.fromSize < 0 && (b.kin === 1 || (b.type !== CIRCLE && b.type !== CAMPFIRE))) continue;
      const v = this.villageOfSite(b);
      if (v < 0 || v >= V) continue;
      ids.push(b.id);
      // Step 57 (Elliott): the Spirit Circle's large area spreads from where it stands (the first one: the village centre).
      const p = b.type === CIRCLE && b.kin !== 1 ? this.graph.locate(this.villagePos(v)) : this.pointOf(this.info(b).c);
      if (p >= 0) seeds[v].push(p, b.type === CIRCLE ? BUILD.circleSteps : isLookout(b.type) ? BUILD.towerAreaSteps : BUILD.areaSteps);
    }
    this.zoneKey = ids.join(',');
    for (let v = 0; v < V; v++) {
      // (A world with no village set up has its friendly area instead.)
      if (!seeds[v].length && !this.circleOf(v)) {
        for (let p = 0; p < g.count; p++) if (this.safe[p] === v) seeds[v].push(p, BUILD.areaSteps);
      }
      // Debug: villages with their old fixed area open (friendly area as a seed).
      if (this.openLand[v]) for (let p = 0; p < g.count; p++) if (this.safe[p] === v) seeds[v].push(p, BUILD.areaSteps);
      this.spread(this.zone, v, seeds[v], true);
      // Watch Towers (the rival's outposts look here): up to towerSteps out from the area.
      const out: number[] = [];
      for (let p = 0; p < g.count; p++) if (this.zone[p] & (1 << v)) out.push(p, BUILD.towerSteps);
      this.spread(this.towerZone, v, out, true);
    }
    this.buildDockZones();
  }

  /** Each grid step's length, cm (index as graph.nList; 0 = not worked out yet). */
  private edgeRunCache: Int32Array | null = null;
  private get edgeRun(): Int32Array {
    return (this.edgeRunCache ??= new Int32Array(this.graph.nList.length));
  }

  /** Step 16b: the finished buildings standing when the areas were last worked out (ids), to notice a change. */
  /** Step 50: public so the placing border knows when to rebuild. */
  zoneKey = '';
  /** Step 16b, debug: villages whose old fixed area is open to building as well ('openLand'). */
  readonly openLand: boolean[] = [];

  /**
   * Step 16a: each village's Dock area: points its Kin can walk to (no deep water, no slope steeper than the paths
   * allow) within BUILD.dockSteps of its friendly area. Most coasts near a village are cliffs, so the nearest beach
   * can be 100 m or more away.
   */
  /**
   * Step 50: marks village v's bit on every point within reach of a seed (pairs: point, reach in grid steps; land only
   * when dry), nearest-reach first so the longest reach wins where two meet.
   */
  private spread(out: Uint8Array, v: number, seeds: readonly number[], dry: boolean): void {
    const g = this.graph;
    const bit = 1 << v;
    const rem = this.spreadRem;
    rem.fill(-1);
    let top = 0;
    for (let k = 1; k < seeds.length; k += 2) top = Math.max(top, seeds[k]);
    const buckets: number[][] = Array.from({ length: top + 1 }, () => []);
    for (let k = 0; k < seeds.length; k += 2) {
      const p = seeds[k], r = seeds[k + 1];
      if (r > rem[p]) {
        rem[p] = r;
        buckets[r].push(p);
      }
    }
    for (let r = top; r >= 0; r--)
      for (const p of buckets[r]) {
        if (rem[p] !== r) continue;
        if (dry && this.wetAt(p) < UNIT_RULES.waterCm) continue;
        out[p] |= bit;
        if (r === 0) continue;
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
          const nb = g.nList[k];
          if (rem[nb] >= r - 1) continue;
          rem[nb] = r - 1;
          buckets[r - 1].push(nb);
        }
      }
  }

  /**
   * Step 16a: each village's Dock area: points its Kin can walk to (no deep water, no slope steeper than the paths
   * allow) within BUILD.dockSteps of its placing area (step 50: per village, as bits). Most coasts near a village are
   * cliffs, so the nearest beach can be 100 m or more away.
   */
  private buildDockZones(): void {
    const g = this.graph;
    const er = this.edgeRun;
    const dist = new Int16Array(g.count);
    this.dockZone.fill(0);
    for (let v = 0; v < this.terrain.villages.length; v++) {
      const bit = 1 << v;
      dist.fill(-1);
      const q: number[] = [];
      for (let p = 0; p < g.count; p++)
        if (this.zone[p] & bit) {
          this.dockZone[p] |= bit;
          dist[p] = 0;
          q.push(p);
        }
      for (let n = 0; n < q.length; n++) {
        const p = q[n];
        if (dist[p] >= BUILD.dockSteps) continue;
        const hp = this.heightAt(p);
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
          const nb = g.nList[k];
          if (dist[nb] >= 0) continue;
          const hn = this.heightAt(nb);
          if (hn < -PATHING.deepCm) continue;
          // (Each step's length in cm is worked out once and kept: the grid never moves.)
          let run = er[k];
          if (run === 0) {
            run = Math.max(1, Math.trunc((isqrt(dist2([g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]], [g.pos[nb * 3], g.pos[nb * 3 + 1], g.pos[nb * 3 + 2]])) * PLANET_RADIUS_M * 100) / R));
            er[k] = run;
          }
          if (Math.trunc((Math.abs(hn - hp) * 1000) / run) > PATHING.maxGradePerMille) continue;
          dist[nb] = dist[p] + 1;
          this.dockZone[nb] |= bit;
          q.push(nb);
        }
      }
    }
  }

  /**
   * The friendly area of each village (step 7b2): grid points joined to the village centre, within areaR of it, on
   * ground at least shoreCm above the water line with no water at a neighbouring point, and no neighbour more than
   * cliffCm higher or lower. Also its places: the centre, the Campfire spot, the tree line (friendly points next to a
   * tree) and the shore (friendly points next to ground too low to be friendly).
   */
  private buildFriendlyAreas(treePoints: ReadonlySet<number>): void {
    for (let v = 0; v < this.terrain.villages.length; v++) this.buildFriendlyArea(v, treePoints);
  }

  /** Whether village life may walk a point: dry, no cliff beside it. */
  private lifeGround(pt: number): boolean {
    const g = this.graph, RU = UNIT_RULES, h = this.heightAt(pt);
    if (this.wetAt(pt) < RU.waterCm + RU.shoreCm) return false;
    for (let n = g.nStart[pt]; n < g.nStart[pt + 1]; n++) {
      const nb = g.nList[n];
      if (this.wetAt(nb) < RU.waterCm || Math.abs(this.heightAt(nb) - h) > RU.cliffCm) return false;
    }
    return true;
  }

  /** Step 196: friendly ground round the homes that stand outside a village's own area (grid points), and how far it reaches. */
  private readonly outpost = new Set<number>();
  private readonly outR = unitsFromCm(1500);
  private clearOutposts(): void {
    for (const p of this.outpost) this.safe[p] = -1;
    this.outpost.clear();
  }
  private addOutpost(door: number, v: number): void {
    const g = this.graph, list = [door];
    if (!this.lifeGround(door)) return;
    this.safe[door] = v;
    this.outpost.add(door);
    for (let q = 0; q < list.length; q++) {
      const pt = list[q];
      for (let n = g.nStart[pt]; n < g.nStart[pt + 1]; n++) {
        const nb = g.nList[n];
        if (this.safe[nb] !== -1 || g.d2(nb, [g.pos[door * 3], g.pos[door * 3 + 1], g.pos[door * 3 + 2]]) > this.outR * this.outR || !this.lifeGround(nb)) continue;
        this.safe[nb] = v;
        this.outpost.add(nb);
        list.push(nb);
        if (list.length % 6 === 0) this.places[v].doors.push(nb); // (Places to stroll to.)
      }
    }
  }

  /** One village's friendly area (its safe points must be -1 first). */
  private buildFriendlyArea(v: number, treePoints: ReadonlySet<number>): void {
    const g = this.graph;
    const RU = UNIT_RULES;
    const H = (pt: number): number => this.heightAt(pt);
    const okGround = (pt: number): boolean => this.lifeGround(pt);
    const areaR2 = RU.areaR * RU.areaR;
    {
      const c = this.villagePos(v);
      const start = g.locate(c);
      const list: number[] = [];
      const shore: number[] = [], treeLine: number[] = [];
      if (okGround(start)) {
        this.safe[start] = v;
        list.push(start);
        for (let q = 0; q < list.length; q++) {
          const pt = list[q];
          for (let n = g.nStart[pt]; n < g.nStart[pt + 1]; n++) {
            const nb = g.nList[n];
            if (this.safe[nb] !== -1 || g.d2(nb, c) > areaR2 || !okGround(nb)) continue;
            this.safe[nb] = v;
            list.push(nb);
          }
        }
      }
      for (const pt of list) {
        let nearTree = treePoints.has(pt), nearLow = false;
        for (let n = g.nStart[pt]; n < g.nStart[pt + 1]; n++) {
          const nb = g.nList[n];
          if (treePoints.has(nb)) nearTree = true;
          if (H(nb) < RU.waterCm + RU.shoreCm + 40) nearLow = true;
        }
        if (nearTree) treeLine.push(pt);
        if (nearLow) shore.push(pt);
      }
      const e = this.basis(c);
      const fire = g.nearest(this.offset(c, e, RU.campfire, 0), start);
      this.safeList[v] = list;
      this.places[v] = { centre: [start], campfire: this.safe[fire] === v ? [fire] : [], trees: treeLine, shore, doors: [] };
    }
  }

  byId(id: number): Unit | undefined {
    for (const u of this.list) if (u.id === id) return u;
    return undefined;
  }

  /** Ground height (cm) at a point id. */
  private heightAt(point: number): number {
    return this.terrain.heights[this.graph.face[point]][this.graph.idx[point]];
  }

  /** Step 65: height above the water at a point id (a hill lake's level there, else the sea), cm; below 0 is water. */
  private wetAt(point: number): number {
    return this.terrain.wet(this.graph.face[point], this.graph.idx[point]);
  }

  /** Sphere position of a village centre. */
  villagePos(village: number): V {
    const v: CubePoint = this.terrain.villages[village % this.terrain.villages.length];
    return spherifyInt(cubePos(v.face, v.i, v.j));
  }

  /** Two tangent directions at p (length Q). */
  private basis(p: readonly number[]): [V, V] {
    const ax: V = Math.abs(p[1]) < (R * 9) / 10 ? [0, R, 0] : [R, 0, 0];
    const e1 = scaleTo(crossR(p, ax), Q);
    const e2 = scaleTo(crossR(p, e1), Q);
    return [e1, e2];
  }

  /** p moved by (a, b) units along the tangent basis, back on the sphere. */
  private offset(p: readonly number[], e: [V, V], a: number, b: number): V {
    return onSphere([
      p[0] + Math.trunc((e[0][0] * a + e[1][0] * b) / Q),
      p[1] + Math.trunc((e[0][1] * a + e[1][1] * b) / Q),
      p[2] + Math.trunc((e[0][2] * a + e[1][2] * b) / Q),
    ]);
  }

  /** Whether a body could stand at p (dry ground, clear of obstacles). */
  private free(p: readonly number[], point: number, margin: number, wet = false): boolean {
    // Step 7c: orders may stand in shallow water (wet), never in deep.
    if (wet ? this.deep(p, point) : this.wetAt(point) < UNIT_RULES.waterCm) return false;
    for (const map of this.maps)
      for (const o of map.near(point)) {
        const rr = map.r[o] + UNIT_RULES.bodyR + margin;
        if (dist2(p, [map.x[o], map.y[o], map.z[o]]) < rr * rr) return false;
      }
    return true;
  }

  /**
   * Step 168: the place someone sent to q stands (p: its grid point): q itself, or the nearest free place round it when
   * a tree or wall is in the way. `dry` (the order was to dry land): not in the water either, so a big group sent to a
   * narrow strip or a shore packs in on the land; `taken` holds the places given out so far. q if there is none.
   */
  private standBy(q: V, pt: number, e: [V, V], dry: boolean, taken: V[]): V {
    const ok = (a: V, p: number): boolean => this.free(a, p, 0, true) && !(dry && this.below(a, p, 0));
    if (ok(q, pt)) {
      taken.push(q);
      return q;
    }
    const gap = 2 * UNIT_RULES.bodyR;
    let wet: V | null = null;
    for (const [x, y] of Units.standSlots) {
      const a = this.offset(q, e, x, y), p = this.graph.nearest(a, pt);
      if (!this.free(a, p, 0, true)) continue;
      wet ??= a;
      if (dry && (this.below(a, p, 0) || taken.some((b) => dist2(a, b) < gap * gap))) continue;
      taken.push(a);
      return a;
    }
    return wet ?? q;
  }

  /** Places in a hex pattern round a centre, nearest first (a, b offsets in units along the basis). */
  private static hexSlots(count: number, spacing: number): [number, number][] {
    const out: [number, number, number][] = [];
    const ring = 2 + isqrt(count) * 2;
    for (let b = -ring; b <= ring; b++)
      for (let a = -ring; a <= ring; a++) {
        const x = Math.trunc(((2 * a + b) * spacing) / 2);
        const y = Math.trunc((b * spacing * 866) / 1000);
        out.push([x, y, x * x + y * y]);
      }
    out.sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0]);
    return out.map(([x, y]) => [x, y]);
  }
  /** Step 168: standBy's places to try: up to about 11 m off. */
  private static readonly standSlots = Units.hexSlots(30, unitsFromCm(90));

  private newUnit(village: number, p: V, h: V, point: number, life: boolean, type = KIN): Unit {
    const centre = this.villagePos(village);
    const u: Unit = {
      id: this.nextId++,
      type,
      tribe: village % 4,
      role: ROLE_KIN, disguisedAs: -1,
      village,
      appearance: this.rng.nextInt(0x40000000),
      p, h, speed: 0, action: IDLE, carrying: false, running: false,
      order: life ? ORDER_WANDER : ORDER_NONE,
      target: [p[0], p[1], p[2]],
      home: [centre[0], centre[1], centre[2]],
      activity: ACT_IDLE,
      walking: false,
      // Spread the first choices over the first 10 s.
      wait: life ? this.rng.nextInt(100) : 0,
      group: 0, speaking: false, listenTo: 0,
      face: [0, 0, 0],
      strollSpeed: type === CALLER ? UNIT_RULES.callerWalk : Math.trunc((UNIT_RULES.stroll * (100 - UNIT_RULES.strollVar + this.rng.nextInt(2 * UNIT_RULES.strollVar + 1))) / 100),
      wh: [0, 0, 0], press: 0, chatCool: 0, retry: 0,
      point, best: 0, stuck: 0,
      state: ALIVE, stateT: 0, from: [0, 0, 0], land: [0, 0, 0], killed: false,
      act: DO_NONE, acting: false, actId: -1, foe: 0, swing: -1, swingKind: 0, react: -1, reactKind: 0, nextSwing: 0, wading: false, nerve: 100, routed: false, hitT: -1, hitKind: 0, hitBy: 0, atSide: -1,
      eve: EVE_NONE, seat: -1, hutId: 0, hearth: 0,
      path: null, pathI: 0, pend: null, pendRev: -1, job: JOB_NONE, tree: -1, slot: -1, work: 0, groundId: 0, log: 0, basket: 0, grove: 0, plant: -1, store: 0,
      site: 0, homeId: 0, dest: 0, moveIn: 0, born: -1, anchor: [0, 0, 0], queue: [], patrol: null,
      lodge: 0, inside: false, stay: 0, shelter: false, storm: 0, post: [p[0], p[1], p[2]], guard: [0, 0, 0], hold: false, tower: 0, onTower: false, towerSoak: 0, dummy: 0, drill: DRILL_NONE, chant: false, sneak: false,
      spell: -1, castAt: [0, 0, 0], castTick: -1, self: 0, carrier: 0, forSite: 0, stall: 0, stallP: [0, 0, 0],
      hp: type === CALLER ? COMBAT.callerHp : COMBAT.hp[ROLE_KIN], hurt: -1, foeU: 0, foeB: 0, auto: false, resume: ORDER_NONE, shoveAt: 0,
      chantOn: false, chantCool: 0, listen: 0, listenT: 0, converted: -1, revealed: -1, fireB: 0, errand: ERRAND_FIRE, lookout: false, lookT: 0, noticed: 0, scout: false, scoutTo: -1, scoutFrom: [0, 0, 0], scoutTries: 0, scouted: -1, bolt: 0, douse: 0, backB: 0, guardSlot: -1, backIn: 0, castU: 0, hitV: -1, hitVT: 0,
      flyN: UNIT_RULES.flyTicks, downN: UNIT_RULES.downTicks, knock: 0, fallCm: 0, throwDmg: 0, deathBack: false, fightAt: [0, 0, 0],
      feverT: 0, swiftT: 0, veilT: 0, wardT: 0, sickT: 0, sickPow: 0, sickN: 0, sickBy: -1, sickImm: 0, fearT: 0, burnT: 0, ownThrow: false, later: [], steadyT: 0, callT: 0, callV: 0, wildSit: false, fearPass: 0, fearFrom: [0, 0, 0], tranceT: 0, phantomT: 0, floatT: 0, gateT: 0, gathered: false,
      vessel: 0, vSeat: -1, board: 0, craft: 0, craftT: 0,
      way: null, wayHome: 0, wayOut: false, wayAt: 0, wayStop: 0, wayWet: false,
    };
    this.list.push(u);
    return u;
  }

  apply(cmd: UnitCommand): void {
    // Step 16a: people sitting in a vessel take no orders of their own (the vessel takes them), except an
    // Emberthrower's order to attack.
    const all = (cmd as { ids?: readonly number[] }).ids;
    if (all && cmd.kind !== 'board' && all.some((id) => this.byId(id)?.vessel)) {
      const keep = all.filter((id) => {
        const u = this.byId(id);
        return !u || !u.vessel || (cmd.kind === 'attack' && u.role === ROLE_EMBER);
      });
      cmd = { ...cmd, ids: keep } as UnitCommand;
    }
    // Step 162: someone in a trance hears only the song: no order from their own tribe reaches them.
    const sent = (cmd as { ids?: readonly number[] }).ids;
    if (sent && sent.some((id) => this.byId(id)?.tranceT)) cmd = { ...cmd, ids: sent.filter((id) => !this.byId(id)?.tranceT) } as UnitCommand;
    this.keepForLater(cmd);
    // Step 186 (Elliott): nothing her own player orders breaks off a cast: she does it once the spell is away.
    const told = (cmd as { ids?: readonly number[] }).ids;
    if (told && !MID_CAST.has(cmd.kind) && told.some((id) => this.casting(this.byId(id)))) cmd = { ...cmd, ids: told.filter((id) => !this.casting(this.byId(id))) } as UnitCommand;
    // Step 12b: an order of yours: those Kin are no longer on a job they took on their own.
    let ids = (cmd as { ids?: readonly number[] }).ids;
    if (ids && cmd.kind !== 'despawn' && ids.some((id) => { const u = this.byId(id); return !!u && this.afloat(u); })) {
      // (Nobody can call a trader out of its canoe.)
      ids = ids.filter((id) => { const u = this.byId(id); return !u || !this.afloat(u); });
      if (!ids.length) return;
      cmd = { ...cmd, ids } as UnitCommand;
    }
    this.freed.clear();
    if (ids) for (const id of ids) {
      const u = this.byId(id);
      if (!u) continue;
      // Step 102: a job it took on its own makes no queue: your Shift order starts now.
      if (u.self) this.freed.add(id);
      u.self = 0;
      u.backIn = 0;
    }
    const now = this.lineUp(cmd);
    if (!now) return;
    cmd = now;
    switch (cmd.kind) {
      case 'spawnCaller': {
        // Step 57: by a Spirit Circle the Kin built (the first one stands by the village centre).
        const built = this.circleOf(cmd.village % this.terrain.villages.length);
        const centre = built && built.kin === 1 ? this.siteFrame(built).c : this.villagePos(cmd.village);
        const e = this.basis(centre);
        const v = cmd.village % this.terrain.villages.length;
        let start = this.graph.locate(centre);
        for (const [a, b] of Units.hexSlots(40, unitsFromCm(110))) {
          const p = this.offset(centre, e, unitsFromCm(800) + a, b);
          const point = this.graph.nearest(p, start);
          start = point;
          if (!this.free(p, point, unitsFromCm(10)) || this.crowded(p, 2 * UNIT_RULES.bodyR + unitsFromCm(10))) continue;
          this.newUnit(v, p, scaleTo(tangent(e[0], p), Q), point, false, CALLER);
          break;
        }
        break;
      }
      case 'spawnKin': {
        const centre = this.villagePos(cmd.village);
        const e = this.basis(centre);
        const v = cmd.village % this.terrain.villages.length;
        if (cmd.wander && this.safeList[v].length) {
          // Village life: spread over the whole friendly area, not packed into the centre.
          const pts = this.safeList[v];
          let made = 0;
          for (let tries = 0; made < cmd.count && tries < cmd.count * 40; tries++) {
            const pt = pts[this.rng.nextInt(pts.length)];
            const base = [this.graph.pos[pt * 3], this.graph.pos[pt * 3 + 1], this.graph.pos[pt * 3 + 2]];
            const p = this.offset(base, this.basis(base), this.jitter(unitsFromCm(140)), this.jitter(unitsFromCm(140)));
            const point = this.graph.nearest(p, pt);
            if (this.safe[point] !== v || !this.free(p, point, unitsFromCm(10)) || this.crowded(p, unitsFromCm(100))) continue;
            const h = scaleTo(tangent([e[0][0] * this.jitter(8) + e[1][0] * this.jitter(8), e[0][1] * this.jitter(8) + e[1][1] * this.jitter(8), e[0][2] * this.jitter(8) + e[1][2] * this.jitter(8)], p), Q);
            this.newUnit(v, p, len(h) ? h : scaleTo(tangent(e[0], p), Q), point, true);
            made++;
          }
          break;
        }
        const slots = Units.hexSlots(cmd.count * 3 + 30, unitsFromCm(110));
        let made = 0;
        let start = this.graph.locate(centre);
        for (const [a, b] of slots) {
          if (made >= cmd.count) break;
          const p = this.offset(centre, e, a + this.jitter(unitsFromCm(20)), b + this.jitter(unitsFromCm(20)));
          const point = this.graph.nearest(p, start);
          start = point;
          if (!this.free(p, point, unitsFromCm(10)) || this.crowded(p, 2 * UNIT_RULES.bodyR + unitsFromCm(10))) continue;
          const h = scaleTo(tangent([e[0][0] * 3 + e[1][0] * this.jitter(4), e[0][1] * 3 + e[1][1] * this.jitter(4), e[0][2] * 3 + e[1][2] * this.jitter(4)], p), Q);
          this.newUnit(v, p, h, point, !!cmd.wander);
          made++;
        }
        break;
      }
      case 'moveUnits': {
        const t = onSphere(cmd.target);
        const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE);
        // Step 10b: a group with warriors in it ends in a formation (Shieldbearers in front), facing the way it moved.
        // Step 17a: a right-drag gives the front line (target = its middle, lineEnd = one end): any group lines up on it.
        if (us.some(isWarrior) || (cmd.lineEnd && us.length > 1)) {
          this.formationMove(us, t, !!cmd.queue, ORDER_MOVE, cmd.lineEnd ? onSphere(cmd.lineEnd) : null);
          break;
        }
        // Step 17a: a close-knit group sent further than it is wide keeps its shape (each to its own place in it).
        if (us.length > 1 && !cmd.queue && this.keepShape(us, t)) break;
        // Nearest unit takes the nearest place (fewer crossings), ties by id.
        us.sort((a, b) => dist2(a.p, t) - dist2(b.p, t) || a.id - b.id);
        const e = this.basis(t);
        const slots = Units.hexSlots(us.length * 2 + 12, UNIT_RULES.groupSpacing);
        let start = this.graph.locate(t);
        // Step 168: sent to dry land, nobody's place is in the water.
        const dry = !this.below(t, this.graph.nearest(t, start), 0);
        let s = 0;
        const started: Unit[] = [];
        for (const u of us) {
          let p: V = t;
          while (s < slots.length) {
            const [a, b] = slots[s++];
            const q = this.offset(t, e, a + this.jitter(UNIT_RULES.groupJitter), b + this.jitter(UNIT_RULES.groupJitter));
            const point = this.graph.nearest(q, start);
            start = point;
            if (this.free(q, point, 0, true) && !(dry && this.below(q, point, 0))) {
              p = q;
              break;
            }
          }
          // Step 9a: Shift queues it after a running order (up to queueMax); otherwise it starts now.
          if (cmd.queue && this.waits(u)) {
            if (u.queue.length < ECONOMY.queueMax) u.queue.push({ kind: 'move', target: p });
            continue;
          }
          this.startMove(u, p);
          started.push(u);
        }
        // Step 9a: one search from the target serves the whole group.
        if (started.length) this.groupPath(started, t);
        break;
      }
      case 'chop':
        this.chopCommand(cmd);
        break;
      case 'stop':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u || u.state !== ALIVE) continue;
          this.clearWork(u, false);
          this.stopAct(u);
          this.leaveLife(u);
          this.leaveWar(u);
          u.craft = u.craftT = 0;
          u.order = ORDER_NONE;
          u.running = false;
          this.setTarget(u, u.p);
          this.setPost(u, u.p);
        }
        break;
      case 'taskRun':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u || u.state !== ALIVE) continue;
          this.clearWork(u, true);
          this.stopAct(u);
          const v = u.village % this.terrain.villages.length;
          const t = this.pickPlace(u, v, unitsFromCm(1500), unitsFromCm(3000));
          if (!t) continue;
          this.leaveLife(u);
          this.setTarget(u, t);
          u.order = ORDER_TASK;
          u.running = true;
        }
        break;
      case 'toggleCarry':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (u) u.carrying = !u.carrying;
        }
        break;
      case 'act':
        this.startAct(cmd);
        break;
      case 'blast':
        this.blast(cmd.centre);
        break;
      case 'train':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (u && u.type === KIN && cmd.role >= ROLE_KIN && cmd.role <= ROLE_WANDERER) {
            if (u.hearth && u.order === ORDER_WANDER) this.endEvening(u);
            u.role = cmd.role;
            u.disguisedAs = -1;
            u.hp = this.hpMax(u);
          }
        }
        break;
      case 'disguise': {
        const u = this.byId(cmd.id);
        if (!u || u.role !== ROLE_SHADE || u.state !== ALIVE) break;
        const as = cmd.tribe >= 0 && cmd.tribe < 4 && cmd.tribe !== u.tribe ? cmd.tribe : -1;
        // Step 234: just unmasked, it must get away first.
        if (as < 0 || this.mayDisguise(u)) u.disguisedAs = as;
        break;
      }
      case 'reveal': {
        const u = this.byId(cmd.id);
        if (u) this.unmask(u);
        break;
      }
      case 'placeHut':
        this.placeHut(cmd);
        break;
      case 'sendHome':
        this.sendHome(cmd.ids);
        break;
      case 'build': {
        const b = this.buildings.byId(cmd.site);
        if (b && this.siteOpen(b)) this.sendBuilders(b, cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u)), true);
        break;
      }
      case 'cancelSite':
        this.cancelSite(cmd.id);
        break;
      case 'enterHut':
        this.enterHut(cmd.ids, cmd.hut);
        break;
      case 'leaveHut':
        for (const u of this.list) if (u.stay === cmd.hut && u.order === ORDER_STAY) this.comeOut(u);
        break;
      case 'setBusy':
        if (cmd.village >= 0 && cmd.village < this.busy.length) this.busy[cmd.village] = cmd.on ? 1 : 0;
        break;
      case 'setupVillage':
        this.setupVillage(cmd);
        break;
      case 'trainAt':
      case 'trainCall':
      case 'cancelTrain':
      case 'repeatTrain':
      case 'lodgeMana':
      case 'rally':
      case 'attack':
      case 'attackMove':
      case 'patrol':
      case 'guard':
      case 'postTower':
      case 'towerCall':
      case 'towerOut':
      case 'holdGround':
      case 'sneak':
      case 'autoScout':
      case 'lookout':
      case 'mark':
      case 'steal':
      case 'placeDummy':
      case 'clearDummies':
        this.warCommand(cmd);
        break;
      case 'pray':
        this.pray(cmd.ids);
        break;
      case 'fireside':
        this.fireside(cmd.ids, cmd.fire);
        break;
      case 'gather':
        this.gatherCommand(cmd.ids, cmd.grove);
        break;
      case 'worship':
        this.worship(cmd.ids, cmd.head);
        break;
      case 'hallPray':
        this.hallPray(cmd.id);
        break;
      case 'crack':
        this.crack(cmd.ids);
        break;
      case 'cast':
        this.castOrder(cmd.id, cmd.spell, cmd.target, cmd.unit ?? 0);
        break;
      case 'spellCharge':
        this.spells.toggle(cmd.village, cmd.spell, cmd.on);
        break;
      case 'spellTest':
        this.spells.setUnlimited(cmd.village, cmd.on);
        break;
      case 'combatRules':
        this.combat2 = cmd.on;
        this.arenaStats.blocks = this.arenaStats.flanks = this.arenaStats.backstabs = this.arenaStats.firstStrikes = this.arenaStats.routs = 0;
        for (const u of this.list) {
          u.nerve = 100;
          u.routed = false;
        }
        break;
      case 'openLand':
        if (cmd.village >= 0 && cmd.village < this.terrain.villages.length) {
          while (this.openLand.length <= cmd.village) this.openLand.push(false);
          this.openLand[cmd.village] = cmd.on;
          this.buildZones();
        }
        break;
      case 'warp':
        this.warp(cmd.ids, cmd.target);
        break;
      case 'heal':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (u && (u.state === ALIVE || u.state === DOWN)) u.hp = this.hpMax(u);
        }
        break;
      case 'despawn':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u || u.type === CALLER || u.state === DROWNED) continue;
          this.clearWork(u, true);
          this.leaveLife(u);
          this.stopAct(u);
          this.leaveWar(u);
          u.foeU = u.foeB = u.fireB = 0;
          u.order = ORDER_NONE;
          u.speed = 0;
          u.walking = false;
          u.hp = 0;
          u.state = DROWNED;
          u.stateT = 1;
        }
        break;
      case 'spawnAt':
        this.spawnAt(cmd.village, cmd.target, cmd.count, cmd.role);
        break;
      case 'fillSpells':
        this.spells.fill(cmd.village);
        break;
      case 'chant':
      case 'setFire':
      case 'repair':
      case 'spawnArmy':
        this.fightCommand(cmd);
        break;
      case 'craft':
      case 'yardCall':
      case 'yardCancel':
      case 'board':
      case 'sail':
      case 'land':
      case 'spawnVessel':
        this.vesselCommand(cmd);
        break;
      case 'talk': {
        const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && !isWarrior(u));
        for (const u of us) {
          this.clearWork(u, true);
          this.stopAct(u);
          if (u.order !== ORDER_WANDER) this.enterLife(u);
        }
        // The first starts a group with those standing near; the rest join it (startTalk gathers within partnerR).
        for (const u of us) if (!u.group) this.startTalk(u);
        break;
      }
      case 'wander':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          // Step 10b: warriors never join village life.
          if (!u || u.state !== ALIVE || (cmd.on && isWarrior(u))) continue;
          // Step 9a: back to village life drops a carried log; off (stand) keeps it.
          this.clearWork(u, cmd.on);
          this.stopAct(u);
          if (cmd.on) {
            if (u.order !== ORDER_WANDER) this.goLife(u);
          } else {
            this.leaveLife(u);
            u.order = ORDER_NONE;
          }
        }
        break;
    }
  }

  // ---------------------------------------------------------------- step 9a: orders, paths and wood
  /** Has an order running (a Shift order waits for it). */
  private ordered(u: Unit): boolean {
    return u.order === ORDER_MOVE || u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_HAUL || u.order === ORDER_GATHER || (u.order === ORDER_TASK && u.queue.length > 0);
  }

  /** Step 176: whoever is thrown or down takes the order once up (a new order replaces those kept, unless Shift). Step
   * 186: a Spiritcaller in the middle of a cast, once it is done. */
  private keepForLater(cmd: UnitCommand): void {
    if (MID_CAST.has(cmd.kind)) return;
    const ids = cmd.kind === 'cast' || cmd.kind === 'hallPray' ? [cmd.id] : (cmd as { ids?: readonly number[] }).ids;
    if (!ids) return;
    const up = WHEN_UP.has(cmd.kind);
    for (const id of ids) {
      const u = this.byId(id);
      if (!u || !((up && (u.state === FLYING || u.state === DOWN)) || this.casting(u))) continue;
      if (!(cmd as { queue?: boolean }).queue) u.later.length = 0;
      if (u.later.length < ECONOMY.queueMax) u.later.push(cmd);
    }
  }

  /** Step 176: those just up carry out the orders kept for them, everyone with the same order together. */
  private takeLater(up: readonly Unit[]): void {
    const kept = new Map<UnitCommand, number[]>();
    for (const u of up) {
      for (const c of u.later) {
        const ids = kept.get(c);
        if (ids) ids.push(u.id);
        else kept.set(c, [u.id]);
      }
      u.later.length = 0;
    }
    for (const [c, ids] of kept) this.apply(c.kind === 'cast' || c.kind === 'hallPray' ? c : ({ ...c, ids } as UnitCommand));
  }

  /** Step 102: ids whose own job (not your order) the command being applied ends. */
  private readonly freed = new Set<number>();

  /** Step 102: whether a Shift order waits behind what this unit is doing (an order of yours that comes to an end). */
  private waits(u: Unit): boolean {
    if (this.freed.has(u.id) || u.patrol || u.craft || u.board || u.scout) return false;
    return this.ordered(u) || u.order === ORDER_AMOVE || u.order === ORDER_TRAIN || (u.order === ORDER_ATTACK && !(u.auto && u.resume === ORDER_GUARD));
  }

  /**
   * Step 102: Shift with any other order: the units still busy with yours queue it (each its own place near a target);
   * the rest take it now. Returns the command for those, or null when nobody is left.
   */
  private lineUp(cmd: UnitCommand): UnitCommand | null {
    // Step 234: an order to one Shade.
    if (cmd.kind === 'setFire' && cmd.queue) {
      const u = this.byId(cmd.id);
      if (!u || u.state !== ALIVE || !this.waits(u)) return { ...cmd, queue: false };
      if (u.queue.length < ECONOMY.queueMax) u.queue.push({ kind: 'order', cmd: { ...cmd, queue: false } });
      return null;
    }
    if (!cmd.queue || !LINE_UP.has(cmd.kind)) return cmd;
    const now: number[] = [];
    let k = 0;
    for (const id of (cmd as { ids: readonly number[] }).ids) {
      const u = this.byId(id);
      if (!u || u.state !== ALIVE) continue;
      if (!this.waits(u)) {
        now.push(id);
        continue;
      }
      if (u.queue.length >= ECONOMY.queueMax) continue;
      const one = { ...cmd, ids: [id], queue: false } as UnitCommand;
      const at = (cmd as { target?: readonly [number, number, number] }).target;
      u.queue.push({ kind: 'order', cmd: at ? ({ ...one, target: this.spotNear(onSphere(at), k++, 130) } as UnitCommand) : one });
    }
    return now.length ? ({ ...cmd, ids: now, queue: false } as UnitCommand) : null;
  }

  /** Step 102: starts the next order in the queue; false if there is none. */
  private nextOrder(u: Unit): boolean {
    const next = u.queue.shift();
    if (!next) return false;
    this.startOrder(u, next);
    return true;
  }

  /** Ends any work: out of its tree's place, no path, the queue cleared (unless kept); a carried log dropped if asked. */
  private clearWork(u: Unit, dropLog: boolean, keepQueue = false): void {
    if (u.tree >= 0) this.woods.release(u.tree, u.id);
    if (u.groundId) {
      const g = this.woods.ground.find((x) => x.id === u.groundId);
      if (g && g.claim === u.id) g.claim = 0;
    }
    this.unwait(u);
    u.path = null;
    u.pathI = 0;
    u.job = JOB_NONE;
    u.tree = -1;
    u.slot = -1;
    u.work = 0;
    u.groundId = 0;
    u.site = 0;
    u.dest = 0;
    u.carrier = 0;
    u.forSite = 0;
    u.store = 0;
    this.leavePost(u.id);
    // Step 144: out of its place at the grove. 
    if (u.grove) {
      u.grove = 0;
      u.plant = -1;
    }
    if (u.basket) {
      u.basket = 0;
      u.carrying = u.log > 0;
    }
    if (!keepQueue) u.queue.length = 0;
    if (dropLog && u.log) {
      this.woods.drop(u.state === FLYING ? u.land : u.p, u.log - 1);
      u.log = 0;
      u.carrying = false;
    }
  }

  /** Stops waiting for a search (the search is released when nobody waits on it). */
  private unwait(u: Unit): void {
    const s = u.pend;
    u.pend = null;
    u.pendRev = -1;
    u.noWay = false;
    u.turns = 0;
    u.care = -1;
    if (!s) return;
    const n = (this.searchRefs.get(s) ?? 1) - 1;
    if (n > 0) this.searchRefs.set(s, n);
    else {
      this.searchRefs.delete(s);
      if (!this.isField(s)) this.paths.release(s);
    }
  }

  private wait(u: Unit, s: Search, rev = -1): void {
    this.unwait(u);
    u.pend = s;
    u.pendRev = rev;
    u.path = null;
    u.pathI = 0;
    this.searchRefs.set(s, (this.searchRefs.get(s) ?? 0) + 1);
  }

  /** A Move: jog to p (a path comes next); keeps a carried log. */
  private startMove(u: Unit, p: readonly number[], keepQueue = false): void {
    this.clearWork(u, false, keepQueue);
    this.stopAct(u);
    this.leaveLife(u);
    this.leaveWar(u);
    this.setPost(u, p);
    this.setTarget(u, p);
    u.craft = u.craftT = 0; // step 187: sent elsewhere, it makes no vessel
    u.order = ORDER_MOVE;
    // Step 7d: a Spiritcaller walks, and runs only to a place more than 25 m away.
    u.running = u.type !== CALLER || dist2(u.p, p) > UNIT_RULES.callerRunD2;
  }

  /** The grid point a search should end on for a sphere position. */
  private pointOf(p: readonly number[], near = -1): number {
    return this.graph.nearest(p, near >= 0 ? near : this.graph.locate(p));
  }

  /** One search from the goal for a group (each then walks its path, and the last bit to its own place). */
  private groupPath(us: Unit[], goal: readonly number[]): void {
    const s = this.paths.request(this.pointOf(goal), us.map((u) => u.point));
    for (const u of us) this.wait(u, s);
  }

  /** A path for one unit to a sphere position (straight if it is close). */
  private seek(u: Unit, goal: readonly number[], maxPoints: number = PATHING.maxPoints): void {
    // Spell book batch 5: Feather Walk goes straight, over water and cliffs.
    if (u.floatT > this.tickNo || dist2(u.p, goal) < unitsFromCm(600) * unitsFromCm(600)) {
      this.unwait(u);
      u.path = null;
      return;
    }
    this.wait(u, this.paths.request(this.pointOf(goal, u.point), [u.point], maxPoints));
  }

  /** A store's standing search (from its drop point outwards), started when first needed. */
  private field(st: Store): Search {
    let f = this.fields.get(st.id);
    if (!f) {
      f = this.paths.request(this.pointOf(st.drop), [], PATHING.pileMaxPoints);
      this.fields.set(st.id, f);
    }
    return f;
  }

  private isField(s: Search): boolean {
    for (const f of this.fields.values()) if (f === s) return true;
    return false;
  }

  /** Step 144: village v's store nearest to p (of those `ok` takes), or null. With no Storehouse: its woodpile. */
  private nearStore(v: number, p: readonly number[], ok?: (st: Store) => boolean): Store | null {
    let best: Store | null = null, bd = Infinity;
    for (const st of this.stores[v % Math.max(1, this.stores.length)] ?? []) {
      if (ok && !ok(st)) continue;
      const d = dist2(st.drop, p);
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  /** To the nearest store with a log (step 144: the woodpile or a Storehouse); `st`: to that one. */
  private pileTrip(u: Unit, st?: Store): void {
    const v = u.village % Math.max(1, this.piles.length);
    // (Step 203: one that chops for a store brings the log there.)
    const pile = st ?? this.storeById.get(this.posts.get(u.id)?.store ?? 0) ?? this.nearStore(v, u.p);
    u.job = JOB_PILE;
    u.act = DO_NONE;
    u.acting = false;
    u.running = true;
    if (!pile) {
      // No woodpile (a village without room for one): the log goes on the ground at home.
      this.setTarget(u, this.villagePos(v));
      this.seek(u, u.target);
      return;
    }
    this.toStore(u, pile);
  }

  /** The way to a store (its standing search gives it; a unit outside that gets a search of its own). */
  private toStore(u: Unit, pile: Store): void {
    u.store = pile.id;
    // Carriers spread along the pile's front (by id), so they don't all aim at one spot.
    const off = ((u.id * 7) % 5) - 2;
    const sideQ = scaleTo(crossR(pile.drop, pile.front), Q);
    const t = onSphere([pile.drop[0] + Math.trunc((sideQ[0] * unitsFromCm(45) * off) / Q), pile.drop[1] + Math.trunc((sideQ[1] * unitsFromCm(45) * off) / Q), pile.drop[2] + Math.trunc((sideQ[2] * unitsFromCm(45) * off) / Q)]);
    this.setTarget(u, t);
    const f = this.field(pile);
    if (f.done) {
      const path = f.pathFrom(u.point);
      if (path) {
        this.unwait(u);
        u.path = path;
        u.pathI = 0;
      } else this.seek(u, t);
    } else this.wait(u, f);
  }

  /** Away from the store it stands at to grid point `to`: the store's search, reversed. False if that gives no way. */
  private fromStore(u: Unit, to: number): boolean {
    const st = this.nearStore(u.village, u.p);
    const f = st ? this.fields.get(st.id) : undefined;
    if (!st || !f || !f.done || dist2(u.p, st.drop) >= unitsFromCm(800) * unitsFromCm(800)) return false;
    const back = f.pathFrom(to);
    if (!back) return false;
    this.unwait(u);
    back.pop();
    back.reverse();
    back.push(to);
    u.path = back;
    u.pathI = 0;
    return true;
  }

  /** Takes a place at tree t and walks there (by path unless near); false if it has no room. */
  private goTree(u: Unit, t: number, path = true): boolean {
    const k = this.woods.claim(t, u.id, u.p);
    if (k < 0) return false;
    if (u.tree >= 0 && u.tree !== t) this.woods.release(u.tree, u.id);
    u.tree = t;
    u.slot = k;
    u.job = JOB_TREE;
    u.act = DO_CHOP;
    u.acting = false;
    u.running = true;
    u.work = 0;
    const spot = this.woods.place(t, k);
    this.setTarget(u, spot);
    const cp = this.woods.cutPoint(t);
    u.face[0] = cp[0]; u.face[1] = cp[1]; u.face[2] = cp[2];
    if (!path) {
      this.unwait(u);
      u.path = null;
      return true;
    }
    // From the woodpile: the woodpile's search, reversed.
    if (this.fromStore(u, this.woods.point[t])) return true;
    this.seek(u, spot);
    return true;
  }

  /** The order is done: the next queued order, else back to village life. */
  private orderDone(u: Unit): void {
    const post = this.posts.get(u.id), last = post ? handKey(post.store, post.what) : 0;
    this.clearWork(u, false, true);
    u.act = DO_NONE;
    u.acting = false;
    u.face[0] = u.face[1] = u.face[2] = 0;
    const next = u.queue.shift();
    if (next) {
      this.startOrder(u, next);
      return;
    }
    // Step 12b: back to the village's work first; village life only when there is none for it.
    if (this.findJob(u, last)) {
      // (It goes on with the work it did: it counts there all the while.)
      const now = this.posts.get(u.id);
      if (post?.on && now && handKey(now.store, now.what) === last) now.on = true;
      return;
    }
    this.goLife(u);
  }

  /** Back to village life: at once inside the friendly area, else a jog home first (a task run ends in village life). */
  private goLife(u: Unit): void {
    if (u.vessel || u.role === ROLE_WANDERER) {
      u.order = ORDER_NONE;
      return;
    }
    u.self = 0;
    this.clearWork(u, true);
    this.stopAct(u);
    if (u.order === ORDER_WANDER) return;
    const v = u.village % this.terrain.villages.length;
    // Step 196: someone who lives in another settlement goes back there.
    if (u.type === KIN && u.homeId && this.homeFar(u)) return this.walkHome(u);
    if (this.safe[u.point] === v || u.type !== KIN) {
      u.order = ORDER_NONE;
      this.enterLife(u);
      return;
    }
    const t = this.pickPlace(u, v, 0, R) ?? this.villagePos(v);
    this.leaveLife(u);
    this.setTarget(u, t);
    u.order = ORDER_TASK;
    u.running = true;
    this.seek(u, t);
  }

  /** Starts a queued order. */
  private startOrder(u: Unit, o: QueuedOrder): void {
    if (o.kind === 'order') {
      // Step 102: any other order: given to this unit alone, with the rest of its queue kept behind it.
      const rest = u.queue.slice();
      this.clearWork(u, false);
      this.stopAct(u);
      this.leaveLife(u);
      u.order = ORDER_NONE;
      this.apply(o.cmd);
      if (u.state !== ALIVE) return;
      for (const q of rest) u.queue.push(q);
      // It could not be done (the site is finished, the enemy is dead): on to the next.
      if (u.order !== ORDER_NONE && u.order !== ORDER_WANDER && !u.self) return;
      if (!this.nextOrder(u) && u.order === ORDER_NONE && !isWarrior(u)) this.orderDone(u);
      return;
    }
    if (o.kind === 'move') {
      this.startMove(u, o.target, true);
      this.seek(u, o.target);
      return;
    }
    const W = this.woods;
    const t = W.room(o.tree) ? o.tree : o.tree >= 0 && o.tree < W.count ? W.nearestWithRoom(o.tree, unitsFromCm(ECONOMY.groupSpreadCm), u.id) : -1;
    if (t < 0 || u.type !== KIN || isWarrior(u)) {
      this.orderDone(u);
      return;
    }
    this.clearWork(u, false, true);
    this.stopAct(u);
    this.leaveLife(u);
    u.order = ORDER_CHOP;
    if (u.log) {
      u.tree = t;
      this.pileTrip(u);
    } else if (!this.goTree(u, t)) this.orderDone(u);
  }

  /** The Chop command: a group spreads over the trees round the ordered one, 2 per tree; carriers deliver first. */
  private chopCommand(cmd: Extract<UnitCommand, { kind: 'chop' }>): void {
    const W = this.woods;
    if (!(cmd.tree >= 0 && cmd.tree < W.count)) return;
    const t0 = cmd.tree;
    const c0 = W.pos(t0);
    const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u));
    us.sort((a, b) => dist2(a.p, c0) - dist2(b.p, c0) || a.id - b.id);
    const now: Unit[] = [];
    for (const u of us) {
      if (cmd.queue && this.waits(u)) {
        if (u.queue.length < ECONOMY.queueMax) u.queue.push({ kind: 'chop', tree: t0 });
        continue;
      }
      now.push(u);
    }
    if (!now.length) return;
    const trees = W.workNear(t0, unitsFromCm(ECONOMY.groupSpreadCm));
    const walkers: Unit[] = [];
    let k = 0;
    for (const u of now) {
      this.clearWork(u, false, !!cmd.queue);
      this.stopAct(u);
      this.leaveLife(u);
      u.order = ORDER_CHOP;
      if (u.log) {
        // Carrying a log: to the woodpile first, then to the ordered tree (or one near it).
        u.tree = t0;
        this.pileTrip(u);
        continue;
      }
      // Step 64h: a Chop order on the Old Giant gathers the logs it dropped first (it can't be felled).
      if (t0 === W.trees.old) {
        u.tree = t0;
        if (this.groundNear(u, c0)) continue;
        u.tree = -1;
      }
      while (k < trees.length && !W.room(trees[k])) k++;
      if (k >= trees.length || !this.goTree(u, trees[k], false)) {
        this.orderDone(u);
        continue;
      }
      walkers.push(u);
    }
    if (walkers.length) {
      // Far ones share a search to the ordered tree; the last few metres to their own trees are walked straight.
      const far = walkers.filter((u) => dist2(u.p, c0) >= unitsFromCm(600) * unitsFromCm(600));
      if (far.length) this.groupPath(far, c0);
    }
  }

  /** Each tick, before moving: paths that are ready, and the Chop orders' work. */
  private workTick(): void {
    const W = this.woods;
    // Paths that came back.
    for (const u of this.list) {
      const s = u.pend;
      // (Step 230: a long search goes on for the others of its group.)
      if (!s || !(s.done || (s.slow && u.pendRev < 0 && s.reached(u.point)))) continue;
      let path: number[] | null = null;
      if (u.pendRev >= 0) {
        const back = s.pathFrom(u.pendRev);
        if (back) {
          back.pop();
          back.reverse();
          back.push(u.pendRev);
          path = back;
        }
      } else path = s.pathFrom(u.point) ?? (this.reachedNear(s, u.point));
      const field = this.isField(s);
      this.unwait(u);
      if (path) {
        u.path = path;
        u.pathI = 0;
      } else if (field) {
        // Outside the woodpile's search: a search of its own.
        this.wait(u, this.paths.request(s.goal, [u.point]));
      }
      // (No path at all: it walks straight, but stops before water: step 230.)
      else u.noWay = true;
    }
    for (const u of this.list) {
      const build = u.order === ORDER_BUILD;
      if ((u.order !== ORDER_CHOP && !build && u.order !== ORDER_HAUL) || u.state !== ALIVE || u.pend) continue;
      if (u.job === JOB_TREE || u.job === JOB_CUT) {
        const t = u.tree;
        const k = W.hasWork(t) ? W.claim(t, u.id, u.p) : -1;
        if (k < 0 && build) {
          // Step 9b: a plot's tree is done (or taken): the builder's next thing.
          this.buildNext(u);
          continue;
        }
        if (k < 0) {
          // Its tree is used up (or taken): the nearest with room near it, else the order is done.
          // Step 102: with more orders queued (or stocking wood on its own), one tree is enough.
          const n = t >= 0 && !(this.oneTree(u) && !W.hasWork(t)) ? W.nearestWithRoom(t, unitsFromCm(ECONOMY.nextTreeCm), u.id) : -1;
          if (n < 0 || !this.goTree(u, n, dist2(u.p, W.pos(n)) > unitsFromCm(900) * unitsFromCm(900))) this.orderDone(u);
          continue;
        }
        // Step 12b: on its way, still far from the tree, and not 2 m further on after 10 s: it can't get there. The
        // tree is left alone for a while (badTrees) and the Kin does its next thing.
        // Step 17a: also near the tree but not at its place (a place it cannot stand on: it would come and go for ever).
        if (u.job === JOB_TREE && dist2(u.p, u.target) > unitsFromCm(60) * unitsFromCm(60)) {
          if (u.stall === 0) {
            u.stallP[0] = u.p[0]; u.stallP[1] = u.p[1]; u.stallP[2] = u.p[2];
          }
          if (++u.stall >= BUILD.stuckTicks && dist2(u.p, u.stallP) >= unitsFromCm(200) * unitsFromCm(200)) u.stall = 0;
          else if (u.stall >= BUILD.stuckTicks) {
            this.badTrees.set(t, this.tickNo + BUILD.badTreeTicks);
            W.release(t, u.id);
            u.tree = -1;
            u.stall = 0;
            if (build) this.buildNext(u);
            else this.orderDone(u);
            continue;
          }
        } else if (dist2(u.p, u.target) <= unitsFromCm(60) * unitsFromCm(60)) u.stall = 0; // step 17a: only once really there
        u.slot = k;
        const spot = W.place(t, k);
        const cp = W.cutPoint(t);
        u.face[0] = cp[0]; u.face[1] = cp[1]; u.face[2] = cp[2];
        if (u.job === JOB_CUT) {
          // The tree fell (the place moved to the trunk): a few steps there.
          if (dist2(u.p, spot) > unitsFromCm(60) * unitsFromCm(60)) {
            u.job = JOB_TREE;
            u.acting = false;
            this.setTarget(u, spot);
            u.path = null;
            continue;
          }
          // Step 81: by an oasis Kin work a tenth faster (an extra tick of work every tenth tick).
          // (Step 88: and by the Great Waterhole; step 99: and by Leviathan's Rest.)
          if ((this.dry[u.point] === 2 || this.mark[u.point] === 2) && this.tickNo % 10 === 0) u.work++;
          if (++u.work >= ECONOMY.cutTicks) {
            u.work = 0;
            const species = W.cut(t, u.p, this.tickNo);
            if (u.village < this.logsCut.length) this.logsCut[u.village]++;
            u.log = species + 1;
            u.carrying = true;
            W.release(t, u.id);
            this.deliverTrip(u);
          }
        } else if (dist2(u.target, spot) > unitsFromCm(30) * unitsFromCm(30)) {
          // Its place moved (the tree fell): keep the path, aim at the new place.
          u.target[0] = spot[0]; u.target[1] = spot[1]; u.target[2] = spot[2];
        }
      } else if (u.job === JOB_GROUND) {
        const g = W.ground.find((x) => x.id === u.groundId);
        if (!g || g.claim !== u.id) this.afterPile(u);
      }
    }
  }

  /** The nearest point a search reached among a point and its neighbours (a unit standing in a blocked spot). */
  private reachedNear(s: Search, pt: number): number[] | null {
    const g = this.graph;
    for (let n = g.nStart[pt]; n < g.nStart[pt + 1]; n++) {
      const p = s.pathFrom(g.nList[n]);
      if (p) return [g.nList[n], ...p];
    }
    // Step 10b: pressed against a building (or between two), its neighbours can all be blocked too: up to four rings
    // further, the first reached point (in ring order, then by id) starts the path.
    let ring = [pt];
    const seen = new Set<number>(ring);
    for (let r = 0; r < 4; r++) {
      const next: number[] = [];
      for (const a of ring)
        for (let n = g.nStart[a]; n < g.nStart[a + 1]; n++) {
          const nb = g.nList[n];
          if (seen.has(nb)) continue;
          seen.add(nb);
          next.push(nb);
        }
      next.sort((a, b) => g.d2(a, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]]) - g.d2(b, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]]) || a - b);
      if (r > 0)
        for (const q of next) {
          const p = s.pathFrom(q);
          if (p) return [q, ...p];
        }
      ring = next;
    }
    return null;
  }

  /** At the woodpile, or after losing a ground log: a dropped log near its tree, the same tree, the nearest with room, or done. */
  private afterPile(u: Unit): void {
    if (u.order === ORDER_HAUL) return this.afterHaul(u);
    if (u.order === ORDER_BUILD) return this.buildNext(u);
    const W = this.woods;
    const t = u.tree;
    if (t < 0) return this.orderDone(u);
    // Step 102: a Kin stocking the woodpile on its own looks at the village's work again after every log.
    if (u.self || (this.oneTree(u) && !W.hasWork(t))) return this.orderDone(u);
    const near = unitsFromCm(ECONOMY.nextTreeCm);
    if (this.groundNear(u, W.pos(t))) return;
    const n = W.room(t, u.id) ? t : W.nearestWithRoom(t, near, u.id);
    if (n < 0 || !this.goTree(u, n)) this.orderDone(u);
  }

  /** Step 102: a Chop order that ends with its tree (something waits behind it, or it was the Kin's own idea). */
  private oneTree(u: Unit): boolean {
    return u.order === ORDER_CHOP && (u.queue.length > 0 || u.self === 1);
  }

  /** A dropped log near c (within nextTreeCm, unclaimed, lowest id): the Kin sets out to pick it up. False if none. */
  private groundNear(u: Unit, c: readonly number[]): boolean {
    const near = unitsFromCm(ECONOMY.nextTreeCm);
    let gl = null;
    for (const g of this.woods.ground) if (!g.claim && dist2(g.p, c) <= near * near && (!gl || g.id < gl.id)) gl = g;
    if (!gl) return false;
    gl.claim = u.id;
    u.groundId = gl.id;
    u.job = JOB_GROUND;
    u.act = DO_NONE;
    u.running = true;
    this.setTarget(u, gl.p);
    this.seek(u, gl.p);
    return true;
  }

  /** A Chop order's walk ended: start cutting, put the log on the woodpile, or pick up a ground log. */
  private chopArrived(u: Unit): void {
    const W = this.woods;
    u.running = false;
    if (u.job === JOB_TREE) {
      if (!W.hasWork(u.tree) || W.claim(u.tree, u.id, u.p) < 0) return; // workTick finds it another
      u.job = JOB_CUT;
      u.act = DO_CHOP;
      u.acting = true;
      u.speed = 0;
      return;
    }
    if (u.job === JOB_PILE) {
      const pile = this.storeById.get(u.store);
      // Step 144: its Storehouse is gone: to the next.
      if (u.log && !pile && this.nearStore(u.village, u.p)) return this.pileTrip(u);
      if (u.log) {
        if (pile) W.deliver(pile.id, u.tribe);
        else W.drop(u.p, u.log - 1);
        u.log = 0;
        u.carrying = false;
      }
      this.afterPile(u);
      return;
    }
    if (u.job === JOB_GROUND) {
      const g = W.ground.find((x) => x.id === u.groundId);
      const s = g && g.claim === u.id ? W.pickUp(g.id) : -1;
      u.groundId = 0;
      if (s >= 0) {
        u.log = s + 1;
        u.carrying = true;
        if (u.order === ORDER_HAUL) this.pileTrip(u);
        else this.deliverTrip(u);
      } else this.afterPile(u);
      return;
    }
    if (u.job === JOB_BRING) {
      // Step 9b: a log put down on its site (or the woodpile, if the site is gone or has all it needs now).
      const b = this.byBuilding.get(u.dest);
      if (u.log && b && (this.siteOpen(b) || this.repairable(b)) && this.needOf(b) >= 0) {
        b.siteWood++;
        if (b.incoming > 0) b.incoming--; // here now, no longer on its way
        this.buildings.version++;
        u.log = 0;
        u.carrying = false;
        u.dest = 0;
        this.afterPile(u);
      } else if (u.log) {
        u.dest = 0;
        this.pileTrip(u);
      } else this.afterPile(u);
      return;
    }
    if (u.order !== ORDER_BUILD) return;
    if (u.job === JOB_FETCH) {
      // At the woodpile: a log for the site, if there is one.
      const pile = this.storeById.get(u.store);
      const b = this.byBuilding.get(u.site);
      if (pile && b && this.takeWood(pile)) {
        u.log = 1 + (u.id & 1);
        u.carrying = true;
        u.dest = b.id;
        this.bringTrip(u, b);
      } else this.buildNext(u);
      return;
    }
    if (u.job === JOB_LEVEL || u.job === JOB_WORK) {
      const b = this.byBuilding.get(u.site);
      if (!b) return this.buildNext(u);
      u.act = u.job === JOB_LEVEL ? DO_LEVEL : DO_BUILD;
      u.acting = true;
      u.speed = 0;
      return;
    }
    if (u.job === JOB_WAIT) {
      u.acting = false;
      u.speed = 0;
      u.work = 1; // standing at the site
    }
  }

  /** Fallen trunks block walking (redone when they change); the paths' blocked points follow the building layout. */
  private refreshWood(): void {
    if (this.trunkVersion !== this.woods.trunkVersion) {
      this.trunkVersion = this.woods.trunkVersion;
      this.trunks.clear();
      this.woods.trunkCircles((c, r, pt) => this.trunks.add(c, r, pt));
    }
    // Step 9b: a Kin-built plot blocks walking only once building starts (its trees and digging come first); a dug-out
    // tree no longer does.
    let blocking = 0;
    for (const b of this.buildings.list) if (this.blocks(b)) blocking++;
    const key = this.buildings.layoutVersion * 4096 + blocking * 64 + (this.goneSeen & 63);
    if (this.pathLayout !== key) {
      this.pathLayout = key;
      this.paths.setBlocked(this.buildings.list.filter((b) => this.blocks(b)), this.fixed, UNIT_RULES.bodyR);
      // The woodpiles' searches are redone with the new layout (units waiting on them wait on the new ones).
      for (const id of [...this.fields.keys()].sort((a, b) => a - b)) {
        const f = this.fields.get(id) as Search;
        this.fields.delete(id);
        const st = this.storeById.get(id);
        if (!st) {
          // Step 144: the Storehouse is gone: those waiting find their own way (and another store when they get there).
          for (const u of this.list) if (u.pend === f) this.seek(u, u.target);
          this.paths.release(f);
          continue;
        }
        const nf = this.field(st);
        for (const u of this.list) if (u.pend === f) this.wait(u, nf, u.pendRev);
        this.paths.release(f);
      }
      // Step 9b: a path that now runs through a building (a plot whose building started) is found again.
      const B = this.paths.blocked;
      for (const u of this.list) {
        const path = u.path;
        if (!path) continue;
        for (let k = u.pathI; k < path.length - 1; k++)
          if (B[path[k]]) {
            this.seek(u, u.target);
            break;
          }
      }
    }
  }

  // ---------------------------------------------------------------- step 9b: Hut sites, housing, births and growth
  /** Whether a building blocks walking: a Kin-built plot only once building has started. */
  private blocks(b: Building): boolean {
    return !(b.kin && b.state === PLOT && b.fromSize < 0);
  }

  /** Dug-out trees so far (their trunks stop blocking; the paths are redone). */
  private goneSeen = 0;

  /** A site Kin are building: a Kin-built Hut not yet finished (a new one, or one growing); step 10a: or a lodge. */
  siteOpen(b: Building): boolean {
    return isKinMade(b) && b.kin === 1 && b.state !== DESTROYED && b.progress < PROGRESS_FULL;
  }

  /** Logs a site still needs beyond those on it, used, and on their way. */
  siteShort(b: Building): number {
    return b.woodNeed - b.woodUsed - b.siteWood - b.incoming;
  }

  /** Step 12b: a finished Kin-built building that is damaged (not burning): it is mended with wood. */
  repairable(b: Building): boolean {
    return isKinBuilt(b.type) && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && b.fromSize < 0 && b.health < HEALTH_FULL && b.fire === 0;
  }

  /** Step 12b: logs a site (or a repair) still needs beyond those on it and on their way (reservations included). */
  needOf(b: Building): number {
    if (this.siteOpen(b)) return this.siteShort(b);
    if (this.repairable(b)) return Math.trunc((HEALTH_FULL - b.health - b.mend + BUILD.repairPerLog - 1) / BUILD.repairPerLog) - b.siteWood - b.incoming;
    return 0;
  }

  /** Step 12b: most builders a site takes (a repair: half the building's). */
  maxCrew(b: Building): number {
    const m = maxBuildersOf(b.type, b.size);
    return this.siteOpen(b) ? m : Math.max(1, m >> 1);
  }

  /** Step 12b: whether builders can do something at a site now (fell its trees, level, build with the wood there, mend). */
  canWork(b: Building): boolean {
    if (!this.siteOpen(b)) return this.repairable(b) && (b.siteWood > 0 || b.mend > 0);
    const W = this.woods;
    if (b.levelWork === 0 && b.trees.length) {
      for (const t of b.trees) if (W.hasWork(t) && W.room(t)) return true;
      for (const t of b.trees) if (W.hasWork(t)) return false;
    }
    if (b.levelWork < b.levelNeed) return true;
    return this.buildings.woodReady(b);
  }

  /** Step 12b: the tribe's logs not yet promised to a Kin on its way to fetch one. Step 254: one number for the whole tribe, wherever they lie. */
  pileFree(v: number): number {
    let n = 0;
    for (const st of this.stores[v % Math.max(1, this.stores.length)] ?? []) n += (this.woods.pile.get(st.id) ?? 0) - (this.storeRes.get(st.id) ?? 0);
    return n;
  }
  /** Step 254: a log of the tribe's, taken at this store: off its own pile, or off the tribe's largest; false if there is none. */
  private takeWood(st: Store): boolean {
    const W = this.woods, n = (q: Store): number => W.pile.get(q.id) ?? 0;
    let from = st;
    if (!n(st)) for (const q of this.stores[st.village]) if (n(q) > n(from)) from = q;
    return W.take(from.id, st.village & 3);
  }
  /** Per store: Kin on their way to it for a log (recounted each tick, added to as they set out). */
  private readonly storeRes = new Map<number, number>();

  /** Step 12b: the nearest loose log (unclaimed, on the ground) within r of p, or null. */
  private looseLog(p: readonly number[], r: number): { id: number; p: V; claim: number } | null {
    let best = null, bd = r * r;
    for (const g of this.woods.ground) {
      if (g.claim) continue;
      const d = dist2(g.p, p);
      if (d < bd || (d === bd && best && g.id < best.id)) {
        bd = d;
        best = g;
      }
    }
    return best as { id: number; p: V; claim: number } | null;
  }

  /** Step 12b: trees a Kin could not get to, and the tick until which they are left alone. */
  private readonly badTrees = new Map<number, number>();
  private badTree(t: number): boolean {
    const until = this.badTrees.get(t);
    if (until === undefined) return false;
    if (until > this.tickNo) return true;
    this.badTrees.delete(t);
    return false;
  }

  /** Step 12b: the nearest tree (standing, or a fallen trunk still being cut) with room near p within r, not a plot's. */
  private treeFor(p: readonly number[], r: number, region = 0): number {
    let best = -1, bd = Infinity;
    const W = this.woods, T = W.trees, R = this.food.region;
    W.forNear(this.pointOf(p), p, r, (t, d) => {
      if (W.cleared[t] || !W.hasWork(t) || !W.room(t) || this.badTree(t) || (region && R[this.graph.idOf[T.face[t]][pointIndex(T.i[t], T.j[t])]] !== region)) return;
      if (d < bd || (d === bd && t < best)) {
        bd = d;
        best = t;
      }
    });
    return best;
  }

  /** People a home has places for now (0 until it is first finished). A Storehouse is a home too, with one place more for each trade route. */
  capOf(b: Building): number {
    if (b.state === DESTROYED || (b.fromSize < 0 && b.progress < PROGRESS_FULL)) return 0;
    if (b.type === STOREHOUSE) return this.food.on ? FOOD.places + (this.routesOf.get(b.id) ?? 0) : 0;
    return b.type === HUT ? BUILD.houses[Units.livedSize(b)] : 0;
  }
  /** Per Storehouse: the trade routes it has now. */
  private readonly routesOf = new Map<number, number>();

  /** Step 130: the size a Hut lives at (a growing Hut: the size it grows from). */
  static livedSize(b: Building): number {
    return b.fromSize >= 0 ? b.fromSize : b.size;
  }

  /** Step 130: how many were sent inside a Hut (or are on their way in). */
  staying(hut: number): number {
    let n = 0;
    for (const u of this.list) if (u.stay === hut && u.order === ORDER_STAY && u.state === ALIVE && !u.shelter) n++;
    return n;
  }

  /** Step 205: how many warriors guard a home (or are on their way in). */
  guards(hut: number): number {
    let n = 0;
    for (const u of this.list) if (u.stay === hut && u.order === ORDER_STAY && u.state === ALIVE && isWarrior(u)) n++;
    return n;
  }

  /** Step 247: per home (building id): the light it has (hundredths of a full fire's), as last looked at (once a second). */
  readonly homeLight = new Map<number, number>();

  // ---------------------------------------------------------------- the Food web
  // (Elliott, https://claude.ai/artifact/331ieNuqeKXMKsTNi5fGBo.) Every Food Source takes one building, a Storehouse. The land
  // nearest to it is its region: whoever holds it may build homes there. Storehouses of a tribe at linked sources make one
  // group: each allows FOOD.huts Huts, in any region of the group.
  /** Every Food Source's number. */
  sources(): number[] {
    return this.food.groves.map((g) => g.id);
  }
  /** The building that holds a Food Source (a plot does too), or undefined. */
  holder(source: number): Building | undefined {
    const id = this.food.held.get(source), b = id ? this.building(id) : undefined;
    return b && b.state !== DESTROYED ? b : undefined;
  }
  /** The Food Source whose region a place lies in (0: no food in this match). */
  regionAt(p: readonly number[]): number {
    return this.food.on ? this.food.region[this.pointOf(p)] : 0;
  }
  /** Village v's finished Storehouse at a Food Source, or undefined. */
  keeps(v: number, source: number): Building | undefined {
    const b = this.holder(source);
    return b && b.progress >= PROGRESS_FULL && this.villageOfSite(b) === v ? b : undefined;
  }
  /** Whether a Food Source can take village v's Storehouse: 'ok', 'taken', or what is wrong with its ground. */
  sourceFree(v: number, source: number): PlaceResult {
    const g = this.food.grove(source);
    return g ? this.canPlaceHut(v, g.face, g.i, g.j, g.facing, STOREHOUSE) : 'source';
  }

  /** The settlements as the buildings stand: per finished Storehouse its homes, first built first, and the group it is linked with. */
  private settleKey = '';
  private readonly settled = new Map<number, Settlement>();
  private readonly homeOf = new Map<number, Settlement>();
  private settleUp(): void {
    const key = `${this.buildings.layoutVersion}.${this.buildings.stateVersion}.${this.food.links}`;
    if (key === this.settleKey) return;
    this.settleKey = key;
    this.settled.clear();
    this.homeOf.clear();
    if (!this.food.on) return;
    const at = new Map<number, Settlement>();
    for (const g of this.food.groves) {
      const b = this.holder(g.id);
      if (!b || b.progress < PROGRESS_FULL) continue;
      const S: Settlement = { store: b, source: g.id, village: this.villageOfSite(b), homes: [], group: [] };
      this.settled.set(b.id, S);
      at.set(g.id, S);
    }
    for (const S of at.values()) {
      if (S.group.length) continue;
      const group = [S];
      for (let k = 0; k < group.length; k++)
        for (const id of this.food.grove(group[k].source)!.links) {
          const o = at.get(id);
          if (o && o.village === S.village && !group.includes(o)) group.push(o);
        }
      for (const o of group) o.group.push(...group);
    }
    for (const b of this.buildings.list) {
      const S = b.type === HUT && b.state !== DESTROYED ? at.get(this.regionAt(this.info(b).c)) : undefined;
      if (!S || S.village !== this.villageOfSite(b)) continue;
      S.homes.push(b);
      this.homeOf.set(b.id, S);
    }
  }
  /** A finished Storehouse's settlement (its building id), or undefined. */
  settlement(store: number): Settlement | undefined {
    this.settleUp();
    return this.settled.get(store);
  }
  /** The settlement a home belongs to (a Storehouse's own too), or undefined: nobody of its tribe holds the Food there. */
  settlementOf(home: number): Settlement | undefined {
    this.settleUp();
    return this.homeOf.get(home) ?? this.settled.get(home);
  }
  /** The Huts of the Storehouses linked with one, plots counted, and how many they allow. */
  hutsOf(store: number): { n: number; of: number } {
    const S = this.settlement(store);
    let n = 0;
    for (const o of S?.group ?? []) n += o.homes.length;
    return { n, of: (S?.group.length ?? 0) * FOOD.huts };
  }
  /** What a village has in all: its Huts, and how many its Storehouses allow. */
  hutsAll(v: number): { n: number; of: number } {
    this.settleUp();
    let n = 0, of = 0;
    for (const S of this.settled.values()) if (S.village === v) { n += S.homes.length; of += FOOD.huts; }
    return { n, of };
  }

  /** Elliott: the first bigger homes are cheap, and each makes the next in the same region dearer. */
  growCost(b: Building): number {
    const homes = this.settlementOf(b.id)?.homes ?? (this.food.on ? [b] : this.looseHomes(this.villageOfSite(b))), W = BUILD.growWood;
    let steps = 0;
    for (const h of homes) steps += h.size;
    return steps < W.length ? W[steps] : W[W.length - 1] + (steps - W.length + 1) * BUILD.growWoodMore;
  }

  /** The home a settlement's Kin make bigger next: a full one, the smallest first, then the first built; undefined: none. */
  nextGrowth(S: { readonly homes: readonly Building[] }): Building | undefined {
    let best: Building | undefined;
    for (const b of S.homes) if (this.canGrow(b) && b.state === FINISHED && (this.residents.get(b.id) ?? 0) >= this.capOf(b) && (!best || b.size < best.size)) best = b;
    return best;
  }

  /** A match without Food Sources: all of a village's Huts together. */
  private looseHomes(v: number): Building[] {
    return this.buildings.list.filter((b) => b.type === HUT && b.state !== DESTROYED && this.villageOfSite(b) === v);
  }

  /** Once a second (Elliott: Kin decide it, not the player): with no building short of Wood, and enough of it, the cheapest home is made bigger. */
  private growTick(v: number): void {
    for (const b of this.workSites(v)) if (this.needOf(b) > 0 || b.fromSize >= 0) return;
    let best: Building | undefined, cost = Infinity;
    for (const S of this.settled.values()) {
      const b = S.village === v ? this.nextGrowth(S) : undefined, c = b ? this.growCost(b) : Infinity;
      if (c < cost) { cost = c; best = b; }
    }
    if (!this.food.on && (best = this.nextGrowth({ homes: this.looseHomes(v) }))) cost = this.growCost(best);
    if (!best || this.pileFree(v) < cost + BUILD.growKeep) return;
    const st = this.nearStore(v, this.info(best).c);
    if (!st) return;
    for (let k = 0; k < cost; k++) if (this.takeWood(st)) this.woods.builtIn++;
    if (!this.buildings.startGrowth(best)) return;
    // It is built with the same wood whatever it cost; what it cost less or more stays counted as built in.
    best.siteWood = best.woodNeed;
    this.woods.builtIn -= best.woodNeed;
  }

  /** The Campfire that lights a home: one in its region, or null. */
  homeFire(b: Building, v: number): Hearth | null {
    const mine = this.regionAt(this.info(b).c);
    for (const h of this.hearths.values()) if (h.village === v && (this.food.on ? this.regionAt(h.centre) === mine : true)) return h;
    return null;
  }
  /** Whether a village's Campfire stands in the region a building is in. */
  litAt(v: number, source: number): boolean {
    return this.buildings.list.some((b) => b.type === CAMPFIRE && b.state !== DESTROYED && this.villageOfSite(b) === v && this.regionAt(this.info(b).c) === source);
  }

  /** What a home's birth bar gains a second (of BUILD.birthFull) while it raises a child. */
  birthGain(): number {
    return Math.trunc((BUILD.birthFull * 10) / BUILD.childTicks);
  }

  /** Whether a home raises a child now: a family lives there, it is not on fire, and there is a free place, in it or in another home of its tribe. */
  raises(b: Building, v: number): boolean {
    const n = this.residents.get(b.id) ?? 0;
    return n >= BUILD.family && b.fire === 0 && this.population[v] < this.popCap && (this.food.on ? this.housed[v] < this.housing[v] && !!this.settlementOf(b.id) : n < this.capOf(b));
  }

  /** Whether someone at a grid point can walk to a building's door (nobody moves to a home over the sea by themselves). */
  private oneLand(point: number, b: Building): boolean {
    const L = this.paths.lands(this.terrain.version), g = this.graph, to = L[this.pointOf(this.info(b).door)];
    if (L[point] >= 0) return L[point] === to;
    // (At the water's edge the nearest point may lie in it.)
    for (let k = g.nStart[point]; k < g.nStart[point + 1]; k++) if (L[g.nList[k]] === to && to >= 0) return true;
    return false;
  }

  /** Step 130: whether a Hut's growth can start (finished, not yet large, not burning). */
  canGrow(b: Building): boolean {
    return b.type === HUT && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && b.fromSize < 0 && b.size < SIZE_LARGE && b.fire === 0;
  }

  /**
   * Step 130: people go inside a finished Hut of their village, the nearest first, while it has beds. Step 205 (Elliott):
   * warriors guard it: they go before Kin, and live there from now on.
   */
  private enterHut(ids: readonly number[], hut: number): void {
    const b = this.building(hut);
    if (!b || b.type !== HUT || b.fire > 0) return;
    const cap = this.capOf(b);
    const v = this.villageOfSite(b), door = this.info(b).door;
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && u.role !== ROLE_WANDERER && u.village === v && !u.vessel && !u.inside && !(u.order === ORDER_STAY && u.stay === hut));
    us.sort((a, z) => (isWarrior(a) ? 0 : 1) - (isWarrior(z) ? 0 : 1) || dist2(a.p, door) - dist2(z.p, door) || a.id - z.id);
    for (const u of us) {
      if ((isWarrior(u) ? this.guards(hut) : this.staying(hut)) >= cap) break;
      this.warOrder(u, ORDER_STAY);
      u.tower = 0;
      u.moveIn = 0;
      u.stay = b.id;
      u.shelter = false;
      this.setPost(u, door);
      if (!isWarrior(u)) continue;
      u.disguisedAs = -1;
      this.liveIn(u, b);
      // A Kin you had sent inside makes room.
      if (this.staying(hut) > cap) {
        const k = this.list.find((w) => w.stay === hut && w.order === ORDER_STAY && !isWarrior(w) && !w.shelter);
        if (k) this.comeOut(k);
      }
    }
  }

  /** Step 205: a guard lives in the home it guards. When that is full, a Kin of it moves to the guard's old home. */
  private liveIn(u: Unit, b: Building): void {
    if (u.homeId === b.id) return;
    const old = u.homeId ? this.building(u.homeId) : undefined;
    const folk = this.list.filter((w) => w.homeId === b.id && w.type === KIN && w.state !== DEAD && w.state !== DROWNED);
    u.homeId = b.id;
    if (folk.length < this.capOf(b)) return;
    const rank = (w: Unit): number => (isWarrior(w) ? (w.stay === b.id ? 2 : 1) : 0);
    const out = folk.sort((a, z) => rank(a) - rank(z) || a.id - z.id)[0];
    out.homeId = 0;
    if (out.stay === b.id && out.order === ORDER_STAY) this.comeOut(out);
    if (out.order === ORDER_WANDER && out.hutId === b.id && (out.eve === EVE_INSIDE || out.eve === EVE_HOME)) this.endEvening(out);
    if (old && this.capOf(old) && old.fire === 0) this.settle(out, old);
  }

  /** Step 130: out of a Hut's door: a Kin back to village life, a warrior a few steps away, ready. */
  private comeOut(u: Unit): void {
    const door: V = [u.post[0], u.post[1], u.post[2]];
    u.stay = 0;
    u.shelter = false;
    u.inside = false;
    if (isWarrior(u)) return this.startMove(u, this.spotNear(door, 1 + (u.id % 6), 130));
    u.order = ORDER_NONE;
    this.goLife(u);
  }

  /** Step 130, each tick: those sent into Huts walk to the door and go in; a Hut that burns or falls lets them out. */
  private stayTick(): void {
    for (const u of this.list) {
      if (!u.stay) continue;
      if (u.state !== ALIVE || u.order !== ORDER_STAY) {
        u.stay = 0;
        u.shelter = false;
        if (u.order !== ORDER_TRAIN) u.inside = false;
        continue;
      }
      const b = this.building(u.stay);
      if (!b || !this.capOf(b) || b.fire > 0 || this.villageOfSite(b) !== u.village) {
        const sent = !u.shelter;
        this.comeOut(u);
        if (sent && b && b.fire > 0) u.backIn = b.id;
        continue;
      }
      if (u.inside) continue;
      const door = this.info(b).door;
      if (u.sickT <= this.tickNo && dist2(u.p, door) <= unitsFromCm(80) * unitsFromCm(80)) {
        u.inside = true;
        u.speed = 0;
        u.walking = false;
        this.unwait(u);
        u.path = null;
      } else if (!u.walking && !u.pend) {
        this.setTarget(u, door);
        u.walking = true;
        u.running = true;
        this.seek(u, door);
      }
    }
  }

  /** A building by id (the map follows the layout). */
  building(id: number): Building | undefined {
    if (this.byBuildingLayout !== this.buildings.layoutVersion) {
      this.byBuildingLayout = this.buildings.layoutVersion;
      this.byBuilding.clear();
      for (const b of this.buildings.list) this.byBuilding.set(b.id, b);
    }
    return this.byBuilding.get(id);
  }

  /** A site's work places, wood drop, door and village (worked out once). */
  info(b: Building): SiteInfo {
    let s = this.infos.get(b.id);
    if (s) return s;
    const f = this.siteFrame(b);
    const g = this.graph;
    let hx = 0, hz = 0;
    for (let k = 0; k < b.cells.length; k += 2)
      for (let dj = 0; dj <= 1; dj++)
        for (let di = 0; di <= 1; di++) {
          const id = g.at(b.face, b.cells[k] + di, b.cells[k + 1] + dj);
          const d = [g.pos[id * 3] - f.c[0], g.pos[id * 3 + 1] - f.c[1], g.pos[id * 3 + 2] - f.c[2]];
          hx = Math.max(hx, Math.abs(Math.trunc(dot(d, f.x) / Q)));
          hz = Math.max(hz, Math.abs(Math.trunc(dot(d, f.z) / Q)));
        }
    const half = b.facing & 1 ? Math.trunc((Math.min(hx, hz) * 7071) / 10000) : Math.min(hx, hz);
    if (b.facing & 1) {
      // A diagonal plot is a staircase: its corners reach further out than its walls.
      hx = Math.trunc((hx * 4) / 5);
      hz = Math.trunc((hz * 4) / 5);
    }
    const at = (a: number, c: number): V => onSphere([
      f.c[0] + Math.trunc((f.x[0] * a + f.z[0] * c) / Q),
      f.c[1] + Math.trunc((f.x[1] * a + f.z[1] * c) / Q),
      f.c[2] + Math.trunc((f.x[2] * a + f.z[2] * c) / Q),
    ]);
    const m = unitsFromCm(85);
    s = {
      c: f.c,
      // Step 16a: a Dock's builders all stand on its shore half (its front half is over the water).
      spots: b.type === DOCK ? [at(-(hx + m), -Math.trunc(hz / 8)), at(hx + m, -Math.trunc(hz / 8)), at(-(hx + m), -Math.trunc((hz * 2) / 3)), at(hx + m, -Math.trunc((hz * 2) / 3)), at(0, -(hz + m)), at(-(hx >> 1), -(hz + m))] : [at(-(hx + m), hz >> 2), at(hx + m, hz >> 2), at(-(hx + m), -Math.trunc(hz / 3)), at(hx + m, -Math.trunc(hz / 3)), at(0, hz + m), at(0, -(hz + m)),
        // Step 10a: a lodge takes 8 builders: two more places, at its back corners.
        ...(isLodge(b.type) || b.type === CIRCLE ? [at(-(hx + m) + (hx >> 1), -(hz + m)), at(hx + m - (hx >> 1), -(hz + m))] : [])],
      inner: b.type === DOCK ? [] : (() => {
        const a = Math.trunc((hx * 11) / 20), c = Math.trunc((hz * 11) / 20), c3 = Math.trunc(hz / 5);
        return [at(-a, c), at(a, c), at(-a, -c), at(a, -c), at(0, c3), at(0, -c3), ...(isLodge(b.type) || b.type === CIRCLE ? [at(-a, 0), at(a, 0)] : [])];
      })(),
      drop: at(-(hx + unitsFromCm(115)), -Math.trunc((hz * 11) / 20)),
      door: at(0, hz + unitsFromCm(110)),
      village: b.village >= 0 ? b.village : this.villageOf(f.c),
      half,
    };
    this.infos.set(b.id, s);
    return s;
  }

  /** The village a building belongs to. */
  villageOfSite(b: Building): number {
    return b.village >= 0 ? b.village : this.info(b).village;
  }

  /** Builders of each site this tick: all of them, those levelling, those building (at it). */
  private readonly crewAll = new Map<number, number>();
  private readonly crewLevel = new Map<number, number>();
  private readonly crewWork = new Map<number, number>();

  /** Builders a site has now. */
  crewOf(id: number): number {
    return this.crewAll.get(id) ?? 0;
  }

  /** Whether a Hut plot (step 10a: or a lodge's, by type) can go here for village v (the rules' checks, the village area); 'ok' if it can. */
  canPlaceHut(v: number, face: number, i: number, j: number, facing: number, type = HUT): PlaceResult {
    // Step 57 (Elliott): one Spirit Circle a village at a time (standing or being built).
    if (type === CIRCLE && this.buildings.list.some((b) => b.type === CIRCLE && b.state !== DESTROYED && this.villageOfSite(b) === v)) return 'circle';
    const c = this.buildings.check(face, i, j, facing, true, type);
    if (c.result !== 'ok') return c.result;
    const g = this.graph;
    // Step 16a: a Dock's shore half (its first four cells) must be in the village's Dock area (further out than for the rest).
    // Step 50 (Elliott): a Watch Tower may stand anywhere on the map (to claim land away from home).
    if (type === TOWER) return 'ok';
    const p = g.at(face, i, j);
    if (this.food.on) {
      // The Food web: a Storehouse stands on a Food Source nobody holds, anywhere; nothing else is built on one.
      if (type === STOREHOUSE) {
        const s = this.food.grove(this.food.region[p]);
        return !s || s.point !== p ? 'source' : this.holder(s.id) ? 'taken' : s.bare ? 'water' : 'ok';
      }
      const keep = unitsFromCm(WEB.keepCm) ** 2;
      for (const s of this.food.groves) for (let k = 0; k < c.cells.length; k += 2) if (dist2(s.p, this.wayPts([g.at(face, c.cells[k], c.cells[k + 1])])[0]) < keep) return 'keep';
      // Homes and Campfires: in a region of its own, as many as the linked Storehouses allow, and one fire each.
      if (type === HUT || type === CAMPFIRE) {
        const own = this.keeps(v, this.food.region[p]);
        if (!own) return 'region';
        if (type === CAMPFIRE) return this.litAt(v, this.food.region[p]) ? 'lit' : 'ok';
        const h = this.hutsOf(own.id);
        return h.n < h.of ? 'ok' : 'full';
      }
      // Anything else: in a region of its own too, or in its area.
      if (type !== DOCK && this.keeps(v, this.food.region[p])) return 'ok';
    } else if (type === STOREHOUSE) {
      // Step 144: not on land that is another tribe's and not yours.
      for (let k = 0; k < c.cells.length; k += 2)
        for (let dj = 0; dj <= 1; dj++) for (let di = 0; di <= 1; di++) {
          const z = this.zone[g.at(face, c.cells[k] + di, c.cells[k + 1] + dj)];
          if (z && !(z & (1 << v))) return 'area';
        }
      return 'ok';
    }
    const zone = type === DOCK ? this.dockZone : this.zone;
    const n = type === DOCK ? 8 : c.cells.length;
    const bit = 1 << v;
    for (let k = 0; k < n; k += 2)
      for (let dj = 0; dj <= 1; dj++) for (let di = 0; di <= 1; di++) if (!(zone[g.at(face, c.cells[k] + di, c.cells[k + 1] + dj)] & bit)) return 'area';
    return 'ok';
  }

  /** Step 242: whether a plot here lies on a slope the Kin cut and fill first (it takes them longer). */
  slopeAt(face: number, i: number, j: number, facing: number, type: number): boolean {
    if (type === DOCK) return false;
    const cells = typeCells(type, i, j, facing);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < cells.length; k += 2)
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const h = this.heightAt(this.graph.at(face, cells[k] + di, cells[k + 1] + dj));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    return hi - lo > BUILDING_RULES.maxRangeCm;
  }

  /** The grid point before a building's (or a plot's) door. */
  doorPoint(q: Plot, type = HUT): number {
    const [di, dj] = FACING_DIRS[q.facing], n = type === STOREHOUSE ? 4 : 2;
    return this.graph.at(q.face, q.i + n * di, q.j + n * dj);
  }

  /** Changes with the land and with every building that is in the way. */
  readonly landState = (): string => `${this.terrain.version}.${this.pathLayout}`;
  private wayPts(way: readonly number[]): V[] {
    return way.map((p): V => [this.graph.pos[p * 3], this.graph.pos[p * 3 + 1], this.graph.pos[p * 3 + 2]]);
  }

  private placeHut(cmd: Extract<UnitCommand, { kind: 'placeHut' }>): Building | null {
    const v = cmd.village;
    if (!(v >= 0 && v < this.terrain.villages.length)) return null;
    const type = cmd.type ?? HUT;
    // (A Storehouse stands on a Food Source as that lies: wherever in its region it was put.)
    const src = type === STOREHOUSE && this.food.on ? this.food.grove(cmd.source ?? this.food.region[this.graph.at(cmd.face, cmd.i, cmd.j)]) : undefined;
    const { face, i, j, facing } = src ?? cmd;
    if (this.canPlaceHut(v, face, i, j, facing, type) !== 'ok') return null;
    const b = this.buildings.placeSite(face, i, j, facing, v, type);
    if (typeof b === 'string') return null;
    this.building(b.id);
    if (src) this.holdSource(b, src.id);
    // Trees standing on the plot or its walkway: marked; the builders fell them first.
    const cells = this.buildings.treeCells(b.face, b.cells);
    if (cells.length) {
      const want = new Set<number>();
      for (let k = 0; k < cells.length; k += 2) {
        const at = foldCell(b.face, cells[k], cells[k + 1]);
        want.add((at.face * N + at.j) * N + at.i);
      }
      const T = this.woods.trees;
      const c = this.info(b).c;
      this.woods.forNear(this.pointOf(c), c, unitsFromCm(1400), (t) => {
        if (want.has((T.face[t] * N + T.j[t]) * N + T.i[t]) && this.woods.state[t] !== T_GONE) b.trees.push(t);
      });
      b.trees.sort((a, z) => a - z);
      for (const t of b.trees) this.woods.mark(t, true);
    }
    let us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u) && u.village === v);
    if (cmd.queue && us.length) {
      // Step 102: Shift: builders still busy with your last order come to this plot after it.
      for (const u of us) if (this.waits(u) && u.queue.length < ECONOMY.queueMax) u.queue.push({ kind: 'order', cmd: { kind: 'build', ids: [u.id], site: b.id } });
      us = us.filter((u) => !this.waits(u));
      if (!us.length) return b;
    }
    if (!us.length) {
      // None of your Kin selected: the nearest idle ones go.
      const c = this.info(b).c;
      const idle = this.list.filter((u) => u.village === v && this.trainable(u) && !u.log && !this.booked(u) && !this.staff.get(u.id)?.core && (u.order === ORDER_WANDER || u.order === ORDER_NONE || this.idles(u)));
      idle.sort((a, z) => dist2(a.p, c) - dist2(z.p, c) || a.id - z.id);
      us = idle.slice(0, BUILD.autoBuilders);
    }
    this.sendBuilders(b, us);
    return b;
  }

  /** A Storehouse holds the Food Source it stands on. */
  private holdSource(b: Building, source: number): void {
    this.food.held.set(source, b.id);
    this.food.links++;
    this.food.version++;
  }

  /** Sends Kin to build a site (nearest first, up to the most a Hut, or a lodge, takes). */
  private sendBuilders(b: Building, us: Unit[], skipOwn = false): void {
    const c = this.info(b).c;
    // (Elliott: only Kin do Kin's work.)
    const list = us.filter((u) => this.trainable(u) && !(skipOwn && u.order === ORDER_BUILD && u.site === b.id));
    list.sort((a, z) => dist2(a.p, c) - dist2(z.p, c) || a.id - z.id);
    let room = this.maxCrew(b) - this.crewOf(b.id);
    for (const u of list) {
      if (room <= 0) break;
      room--;
      this.crewAll.set(b.id, this.crewOf(b.id) + 1);
      const log = u.log;
      this.clearWork(u, false);
      this.stopAct(u);
      this.leaveLife(u);
      u.order = ORDER_BUILD;
      u.site = b.id;
      u.running = true;
      u.log = log;
      this.buildNext(u);
    }
  }

  /** A builder's next thing: its log to the site, the plot's trees, levelling, wood from the woodpile, building, or waiting. */
  private buildNext(u: Unit): void {
    const b = this.building(u.site);
    u.act = DO_NONE;
    u.acting = false;
    u.work = 0;
    // Step 12b: a carrier (one log for a site) goes back to the village's work once its log is down (or it lost its way).
    if (u.carrier && !u.log) return this.orderDone(u);
    if (!u.log) u.forSite = 0;
    const mending = !!b && !this.siteOpen(b) && this.repairable(b);
    if (!b || (!this.siteOpen(b) && !mending)) {
      if (u.log) {
        // The site is done or gone: the log goes back on the woodpile.
        const at = b ? this.info(b).drop : u.p;
        this.clearWork(u, false, true);
        u.order = ORDER_HAUL;
        u.anchor[0] = at[0]; u.anchor[1] = at[1]; u.anchor[2] = at[2];
        this.pileTrip(u);
        return;
      }
      return this.orderDone(u);
    }
    if (u.log) {
      if (this.needOf(b) + (this.countedFor(u) === b.id ? 1 : 0) > 0) {
        if (this.countedFor(u) !== b.id) b.incoming++;
        u.forSite = 0;
        u.dest = b.id;
        return this.bringTrip(u, b);
      }
      u.dest = 0;
      u.forSite = 0;
      if (isStore(b.type)) return this.layLog(u, b);
      // (A carrier: the log goes on the woodpile, then it goes back to the work.)
      return this.pileTrip(u);
    }
    if (mending) {
      // Step 12b: a repair takes half the builders: a growing Hut damaged on the way finishes into a repair with its
      // whole growth crew, so the ones over the most go back to the work list.
      if (this.crewOf(b.id) > this.maxCrew(b)) {
        this.crewAll.set(b.id, this.crewOf(b.id) - 1);
        return this.orderDone(u);
      }
      // A repair: mend with the wood there, else get some.
      if (b.siteWood > 0 || b.mend > 0) return this.toSpot(u, b, JOB_WORK);
      if (this.needOf(b) > 0 && this.supplyTrip(u, b, true)) return;
      return this.waitAt(u, b);
    }
    const W = this.woods;
    if (b.levelWork === 0 && b.trees.length) {
      let left = false;
      for (const t of b.trees) {
        if (!W.hasWork(t)) continue;
        left = true;
        if (W.room(t, u.id) && this.goTree(u, t)) return;
      }
      if (left) return this.waitAt(u, b);
    }
    const short = this.siteShort(b);
    // Step 12b: half the crew (at most) fetch the site's wood while the rest level (or build, below).
    const halfFetch = (): boolean => {
      if (short <= 0) return false;
      let fetching = 0;
      for (const w of this.list) if (w.site === b.id && w.order === ORDER_BUILD && !w.carrier && (w.job === JOB_FETCH || w.job === JOB_BRING || w.job === JOB_GROUND)) fetching++;
      return fetching * 2 < this.crewOf(b.id) && this.supplyTrip(u, b, false);
    };
    if (b.levelWork < b.levelNeed) {
      if (halfFetch()) return;
      return this.toSpot(u, b, JOB_LEVEL);
    }
    if (!this.buildings.woodReady(b)) {
      // Step 12b: no wood to build with: the builders get it themselves (woodpile, a loose log, else a tree near the site).
      if (short > 0 && this.supplyTrip(u, b, true)) return;
      return this.waitAt(u, b);
    }
    // (Only wood already cut: no chopping while there is building to do.)
    if (halfFetch()) return;
    return this.toSpot(u, b, JOB_WORK);
  }

  /** Step 12b: the site a Kin's wood (on its way, or being cut) is counted for in its incoming, or 0. */
  private countedFor(u: Unit): number {
    if (u.forSite && !u.log && (u.job === JOB_TREE || u.job === JOB_CUT)) return u.forSite;
    if (u.forSite && u.log) return u.forSite;
    if (u.dest && (u.job === JOB_FETCH || u.job === JOB_GROUND || (u.job === JOB_BRING && u.log))) return u.dest;
    return 0;
  }

  /**
   * Step 12b: sets out for one log for site b, reserving it: a free log on the woodpile, else the nearest loose log
   * near the site, else (chop) a tree near the site, cut and carried straight there. False if there is none.
   */
  private supplyTrip(u: Unit, b: Building, chop: boolean): boolean {
    const v = u.village % this.terrain.villages.length;
    const c = this.info(b).c;
    const st = this.pileFree(v) > 0 ? this.nearStore(v, c) : null;
    if (st) {
      this.storeRes.set(st.id, (this.storeRes.get(st.id) ?? 0) + 1);
      b.incoming++;
      this.fetchTrip(u, b, st);
      return true;
    }
    const g = this.looseLog(c, unitsFromCm(BUILD.looseLogCm));
    if (g) {
      g.claim = u.id;
      b.incoming++;
      u.groundId = g.id;
      u.dest = b.id;
      u.job = JOB_GROUND;
      u.act = DO_NONE;
      u.acting = false;
      u.running = true;
      this.setTarget(u, g.p);
      this.seek(u, g.p);
      return true;
    }
    // (Chopping for a site is part of Kin working on their own: with the switch off, builders wait for wood as in 9b.)
    if (!chop || !this.busy[v]) return false;
    const t = this.siteTree(b);
    if (t < 0 || !this.goTree(u, t)) return false;
    u.forSite = b.id;
    b.incoming++;
    return true;
  }

  /** To a work place at the site (spread by the builders' order), to level or build. */
  private toSpot(u: Unit, b: Building, job: number): void {
    const s = this.info(b);
    let rank = 0;
    for (const w of this.list) if (w !== u && w.site === b.id && w.order === ORDER_BUILD && w.id < u.id) rank++;
    // Step 56: levellers jump inside the plot's rope; the rest work round it.
    const list = job === JOB_LEVEL && s.inner.length ? s.inner : s.spots;
    const spot = list[rank % list.length];
    u.job = job;
    u.act = DO_NONE;
    u.acting = false;
    u.face[0] = s.c[0]; u.face[1] = s.c[1]; u.face[2] = s.c[2];
    u.running = dist2(u.p, spot) > unitsFromCm(800) * unitsFromCm(800);
    this.setTarget(u, spot);
    this.seek(u, spot);
  }

  /** Nothing to do at the site yet (trees being felled by others, no wood): stand at a work place and look again soon. */
  private waitAt(u: Unit, b: Building): void {
    this.toSpot(u, b, JOB_WAIT);
    u.work = 0;
  }

  /** To a store for a log for the site (the one nearest the site that has some). */
  private fetchTrip(u: Unit, b: Building, st: Store): void {
    this.pileTrip(u, st);
    u.job = JOB_FETCH;
    u.dest = b.id;
  }

  /** A log to the site's wood pile (carriers spread along it). */
  private bringTrip(u: Unit, b: Building): void {
    const s = this.info(b);
    u.job = JOB_BRING;
    u.act = DO_NONE;
    u.acting = false;
    u.running = true;
    u.face[0] = u.face[1] = u.face[2] = 0;
    const off = ((u.id * 5) % 3) - 1;
    const e = this.basis(s.drop);
    const t = this.offset(s.drop, e, off * unitsFromCm(50), 0);
    this.setTarget(u, t);
    this.seek(u, t);
  }

  /** Step 144: a Storehouse is often far from any store: a log its site has no use for (its plot's trees) is laid beside it, and goes in when it is finished. */
  private layLog(u: Unit, b: Building): void {
    const s = this.info(b);
    this.woods.drop(s.spots[this.woods.ground.length % s.spots.length], u.log - 1);
    u.log = 0;
    u.carrying = false;
    this.buildNext(u);
  }

  /** A cut log: to the nearest site that needs wood (its own site for a builder), else the woodpile. */
  private deliverTrip(u: Unit): void {
    let site: Building | null = null;
    const counted = this.countedFor(u);
    if (u.order === ORDER_BUILD) {
      // A builder's (or a carrier's) log: to its own site while that still needs it.
      const own = this.building(u.site);
      if (own && (this.siteOpen(own) || this.repairable(own)) && this.needOf(own) + (counted === own.id ? 1 : 0) > 0) site = own;
      else if (own && isStore(own.type) && this.siteOpen(own) && !counted) return this.layLog(u, own);
    }
    if (!site && (u.order === ORDER_CHOP || u.order === ORDER_BUILD)) {
      // Step 12b: an ordered chopper's log goes to the needy site of its village nearest its tree, however far
      // (an unfinished one before a repair); only when none needs wood, to the woodpile.
      const v = u.village % this.terrain.villages.length;
      const from = u.tree >= 0 ? this.woods.pos(u.tree) : u.p;
      let bd = Infinity, rank = 2;
      for (const b of this.buildings.list) {
        if (this.villageOfSite(b) !== v) continue;
        const r = this.siteOpen(b) ? 0 : this.repairable(b) ? 1 : 2;
        if (r > 1 || r > rank || this.needOf(b) + (counted === b.id ? 1 : 0) <= 0) continue;
        const d = dist2(this.info(b).c, from);
        if (r < rank || d < bd) {
          bd = d;
          rank = r;
          site = b;
        }
      }
    }
    if (site) {
      if (counted !== site.id) {
        site.incoming++;
        const old = counted ? this.building(counted) : null;
        if (old) old.incoming--;
      }
      u.forSite = 0;
      u.groundId = 0;
      u.dest = site.id;
      this.bringTrip(u, site);
      return;
    }
    if (counted) {
      const old = this.building(counted);
      if (old) old.incoming--;
    }
    u.forSite = 0;
    u.dest = 0;
    this.pileTrip(u);
  }

  /** A hauler: the nearest log left lying at its site to the woodpile; when none is left, done. */
  private afterHaul(u: Unit): void {
    const W = this.woods;
    const r = unitsFromCm(BUILD.haulReachCm);
    let gl = null;
    for (const g of W.ground) if (!g.claim && dist2(g.p, u.anchor) <= r * r && (!gl || g.id < gl.id)) gl = g;
    if (!gl) return this.orderDone(u);
    gl.claim = u.id;
    u.groundId = gl.id;
    u.job = JOB_GROUND;
    u.act = DO_NONE;
    u.running = true;
    this.setTarget(u, gl.p);
    this.seek(u, gl.p);
  }

  /** Cancels a site: its wood is put down beside it in small piles and its builders carry it back to the woodpile. */
  private cancelSite(id: number): void {
    const b = this.building(id);
    if (!b || !this.siteOpen(b)) return;
    const s = this.info(b);
    const crew = this.list.filter((u) => u.order === ORDER_BUILD && u.site === id);
    for (const t of b.trees) if (this.woods.state[t] !== T_GONE) this.woods.mark(t, false);
    const logs = this.buildings.cancelSite(b);
    const e = this.basis(s.drop);
    for (let k = 0; k < logs; k++) {
      // Small piles of up to three logs, a metre apart.
      const p = this.offset(s.drop, e, unitsFromCm(100) * (Math.trunc(k / 3) - 1), unitsFromCm(30) * ((k % 3) - 1));
      this.woods.drop(p, k & 1);
    }
    if (b.fromSize < 0 && b.progress < PROGRESS_FULL) this.infos.delete(id);
    for (const u of crew) {
      const log = u.log;
      this.clearWork(u, false);
      this.stopAct(u);
      u.order = ORDER_HAUL;
      u.anchor[0] = s.drop[0]; u.anchor[1] = s.drop[1]; u.anchor[2] = s.drop[2];
      u.log = log;
      if (log) this.pileTrip(u);
      else this.afterHaul(u);
    }
  }

  /** The match start: finished small Huts round the centre (none at a bare start), Kin living in them, logs in store. */
  private setupVillage(cmd: Extract<UnitCommand, { kind: 'setupVillage' }>): void {
    const v = cmd.village;
    if (!(v >= 0 && v < this.terrain.villages.length)) return;
    const c = this.terrain.villages[v];
    const huts: Building[] = [];
    const taken: [number, number][] = [];
    for (let ring = 4; ring <= 14 && huts.length < cmd.huts; ring++)
      for (let a = 0; a < 8 * ring && huts.length < cmd.huts; a++) {
        // Round the square ring, starting from a different side each ring.
        const side = Math.trunc(a / (2 * ring)), k = a % (2 * ring);
        const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
        const pi = c.i + di, pj = c.j + dj;
        if (taken.some(([ti, tj]) => Math.max(Math.abs(ti - pi), Math.abs(tj - pj)) < 6)) continue;
        const at = foldSpot(c.face, pi, pj, nearestFacing(-di, -dj));
        if (this.buildings.check(at.face, at.i, at.j, at.facing, false, HUT, true).result !== 'ok' || this.canPlaceHut(v, at.face, at.i, at.j, at.facing) !== 'ok') continue;
        const b = this.buildings.place({ kind: 'place', ...at, progress: PROGRESS_FULL });
        if (typeof b === 'string') continue;
        b.village = v;
        huts.push(b);
        taken.push([pi, pj]);
        // Step 16b: each Hut adds land round it (the next may go beside it).
        this.buildZones();
      }
    const before = this.list.length;
    this.apply({ kind: 'spawnKin', village: v, count: cmd.kin, wander: true });
    let k = 0;
    for (let n = before; n < this.list.length; n++) {
      // Step 196: shared out evenly, so every home has a family and a free place.
      const h = k < huts.length * BUILD.houses[0] ? huts[k % huts.length] : undefined;
      if (h) this.list[n].homeId = h.id;
      k++;
    }
    this.refreshHuts();
    // Step 221: `store` 0 leaves the logs on the woodpile: the tribe builds its own Storehouse.
    const store = cmd.store === 0 ? this.piles[v] : this.startStore(v);
    if (store && cmd.wood > 0) this.woods.addStart(store.id, v & 3, cmd.wood);
  }

  /**
   * Step 194 (Elliott 2026-12-27: a starting Storehouse instead of the starting stockpile): the village's woodpile gives
   * way to a finished Storehouse near the centre, its open front looking at it, further from its neighbours than fire
   * jumps where there is room for that. With no room for one the woodpile stays.
   */
  private startStore(v: number): Store | null {
    const pile = this.piles[v], c = this.terrain.villages[v];
    if (!pile || pile.food) return pile;
    const others = this.buildings.list.filter((b) => b.id !== pile.id), wide = unitsFromCm(COMBAT.spreadCm + 100);
    for (const gap of [wide, 0])
      for (let ring = 4; ring <= 12; ring++)
        for (let a = 0; a < 8 * ring; a++) {
          const side = Math.trunc(a / (2 * ring)), k = a % (2 * ring);
          const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
          const { face, i, j, facing } = foldSpot(c.face, c.i + di, c.j + dj, nearestFacing(-di, -dj));
          if (this.canPlaceHut(v, face, i, j, facing, STOREHOUSE) !== 'ok' || this.buildings.check(face, i, j, facing, false, STOREHOUSE, true).result !== 'ok') continue;
          const b = this.buildings.place({ kind: 'place', type: STOREHOUSE, face, i, j, facing, progress: PROGRESS_FULL });
          if (typeof b === 'string') continue;
          const at = this.siteFrame(b).c, r = this.bRadius(b);
          if (gap && others.some((o) => dist2(this.siteFrame(o).c, at) < (this.bRadius(o) + r + gap) ** 2)) {
            this.buildings.apply({ kind: 'remove', id: b.id });
            continue;
          }
          b.village = v;
          this.woods.moveStore(pile.id, b.id);
          this.buildings.apply({ kind: 'remove', id: pile.id });
          this.refreshHuts();
          return this.stores[v][0] ?? null;
        }
    return pile;
  }

  /** Step 196: gives a person a home. A Kin with nothing to do goes there now; anyone else just lives there from now on. */
  private settle(u: Unit, b: Building): void {
    u.homeId = b.id;
    if (isWarrior(u) || u.order !== ORDER_WANDER || u.eve !== EVE_NONE || u.moveIn || u.activity === ACT_TALK) return;
    const r = unitsFromCm(2500);
    if (this.homeFar(u) || dist2(u.p, this.info(b).door) > r * r) this.walkHome(u);
    else this.moveIn(u, b);
  }

  /** Step 196: whether a person's home stands in another settlement than the one it is in. */
  private homeFar(u: Unit): boolean {
    const b = u.homeId ? this.building(u.homeId) : undefined;
    if (!b || !this.capOf(b)) return false;
    const door = this.info(b).door, r = unitsFromCm(6000), there = this.outpost.has(this.pointOf(door));
    return there !== this.outpost.has(u.point) || (there && dist2(u.p, door) > r * r);
  }

  /** Step 196: along the paths to its own home's door, then village life there. */
  private walkHome(u: Unit): void {
    const door = this.info(this.building(u.homeId)!).door;
    this.leaveLife(u);
    this.setTarget(u, door);
    u.order = ORDER_TASK;
    u.walking = true;
    u.running = true;
    this.seek(u, door);
  }

  /** Moves a Kin into a Hut near by: it walks to the door and goes in for a moment. */
  private moveIn(u: Unit, b: Building): void {
    u.homeId = b.id;
    this.leaveGroup(u);
    this.setActivity(u, ACT_EVENING);
    u.eve = EVE_HOME;
    u.hutId = b.id;
    u.walking = true;
    u.running = false;
    u.moveIn = BUILD.moveInTicks;
    u.face[0] = u.face[1] = u.face[2] = 0;
    this.setTarget(u, this.info(b).door);
  }

  /** A new Kin steps out of a full Hut's door (an adult; its look from the seeded random stream). */
  private birth(b: Building, v: number): Unit {
    const s = this.info(b);
    const out = scaleTo(tangent([s.door[0] - s.c[0], s.door[1] - s.c[1], s.door[2] - s.c[2]], s.door), Q);
    const at = this.offset(s.door, [out, scaleTo(crossR(s.door, out), Q)], -unitsFromCm(60), 0);
    const u = this.newUnit(v, at, len(out) ? out : scaleTo(tangent([R, 0, 0], at), Q), this.pointOf(at), true);
    u.born = this.tickNo;
    u.wait = 20;
    this.births.push({ id: u.id, hut: b.id, tick: this.tickNo });
    if (this.births.length > 32) this.births.shift();
    return u;
  }

  /** Each tick: sites' trees, levelling and building; builders waiting look again. */
  private buildTick(): void {
    const W = this.woods;
    this.crewAll.clear();
    this.crewLevel.clear();
    this.crewWork.clear();
    for (const b of this.buildings.list) b.incoming = 0;
    this.storeRes.clear();
    for (const u of this.list) {
      if (u.state !== ALIVE) continue;
      // Step 12b: wood on its way to a site, and woodpile logs promised to fetchers (the reservations).
      const to = this.countedFor(u);
      if (to) {
        const b = this.building(to);
        if (b) b.incoming++;
      }
      if (u.job === JOB_FETCH && u.order === ORDER_BUILD) this.storeRes.set(u.store, (this.storeRes.get(u.store) ?? 0) + 1);
      if (u.order !== ORDER_BUILD || !u.site || u.carrier) continue;
      this.crewAll.set(u.site, (this.crewAll.get(u.site) ?? 0) + 1);
      if (u.acting && u.job === JOB_LEVEL) this.crewLevel.set(u.site, (this.crewLevel.get(u.site) ?? 0) + 1);
      if (u.acting && u.job === JOB_WORK) this.crewWork.set(u.site, (this.crewWork.get(u.site) ?? 0) + 1);
    }
    for (const b of this.buildings.list) {
      if (!this.siteOpen(b)) {
        if (this.crewWork.has(b.id)) this.mendTick(b);
        continue;
      }
      if (b.levelWork === 0 && b.trees.length) {
        let left = false;
        for (const t of b.trees) if (W.hasWork(t)) left = true;
        if (left) continue;
        // Felled: the stumps are dug out as the levelling starts.
        for (const t of b.trees) {
          if (W.state[t] !== T_GONE) W.remove(t, this.tickNo);
          this.buildings.clearTreeCell(W.trees.face[t], W.trees.i[t], W.trees.j[t]);
          this.dropTrunk(t);
        }
        b.trees.length = 0;
        this.goneSeen++;
      }
      if (b.levelWork < b.levelNeed) {
        const crew = this.crewLevel.get(b.id) ?? 0;
        if (!crew) continue;
        b.levelWork = Math.min(b.levelNeed, b.levelWork + crew);
        const step = Math.trunc((b.levelWork * b.levelSteps) / b.levelNeed);
        if (step > b.levelStep) this.buildings.levelSite(b, step);
        if (b.levelWork >= b.levelNeed) for (const u of this.list) if (u.site === b.id && u.order === ORDER_BUILD && u.job === JOB_LEVEL) this.buildNext(u);
        continue;
      }
      const crew = this.crewWork.get(b.id) ?? 0;
      // (Step 81: by an oasis, one more builder's worth of work every tenth tick.)
      if (crew && this.tickNo % 10 === 0 && (this.dry[this.graph.idOf[b.face][pointIndex(b.i, b.j)]] === 2 || this.mark[this.graph.idOf[b.face][pointIndex(b.i, b.j)]] === 2)) this.buildings.workSite(b, crew);
      if (crew && !this.buildings.workSite(b, crew))
        for (const u of this.list) if (u.site === b.id && u.order === ORDER_BUILD && u.job === JOB_WORK) this.buildNext(u);
      if (b.progress >= PROGRESS_FULL)
        // Finished: the builders go back to village life (homeless Kin move in at the next housing look).
        for (const u of this.list) if (u.site === b.id && u.order === ORDER_BUILD) this.buildNext(u);
    }
    // Builders standing and waiting look again once a second, each on its own tick (step 10a: spread over the second).
    const slot = this.tickNo % 10;
    for (const u of this.list) if (u.id % 10 === slot && u.order === ORDER_BUILD && u.job === JOB_WAIT && u.work && !u.pend) this.buildNext(u);
  }

  /** Step 12b: a repair's builders at work: each log on the site mends repairPerLog health, at the crew's rate. */
  private mendTick(b: Building): void {
    const done = () => {
      for (const u of this.list) if (u.site === b.id && u.order === ORDER_BUILD) this.buildNext(u);
    };
    if (!this.repairable(b)) return done();
    if (b.mend <= 0) {
      if (b.siteWood <= 0) {
        for (const u of this.list) if (u.site === b.id && u.order === ORDER_BUILD && u.job === JOB_WORK) this.buildNext(u);
        return;
      }
      b.siteWood--;
      this.woods.builtIn++; // worked into the repair
      b.mend += BUILD.repairPerLog;
    }
    const crew = this.crewWork.get(b.id) ?? 0;
    const gain = Math.min(b.mend, HEALTH_FULL - b.health, Math.max(1, Math.trunc((BUILD.crewRate[Math.min(crew, BUILD.crewRate.length - 1)] * BUILD.repairRate) / 100)));
    b.health += gain;
    b.mend -= gain;
    this.buildings.version++;
    if (b.health >= HEALTH_FULL) {
      b.health = HEALTH_FULL;
      b.mend = 0;
      if (b.state === DAMAGED) {
        b.state = FINISHED;
        this.buildings.stateVersion++;
      }
      done();
    }
  }

  /** A dug-out tree's trunk no longer blocks walking (trees are the first obstacles in the fixed map, by index). */
  private dropTrunk(t: number): void {
    const F = this.fixed;
    if (t < F.x.length) {
      F.x[t] = 0; F.y[t] = 0; F.z[t] = 0;
      F.r[t] = 0;
    }
  }

  /**
   * Every second. Step 196 (Elliott): everyone but the Spiritcaller lives in a home, warriors too. Homeless people take
   * the free places first; then a home with nobody gets a family from the fullest one; a home with a family and a free
   * place raises a child to live there; a full, cared for home grows bigger.
   */
  private houseTick(): void {
    const nv = this.terrain.villages.length;
    for (let v = 0; v < nv; v++) {
      this.housing[v] = this.housed[v] = this.population[v] = this.kinPop[v] = 0;
      this.warPop[v].fill(0);
    }
    this.residents.clear();
    this.occupants.clear();
    const homeless: Unit[] = [];
    for (const u of this.list) {
      // Step 80: wild men (Wanderers) belong to no tribe: they count for nobody until they are called.
      if (u.type !== KIN || u.state === DEAD || u.state === DROWNED || u.role === ROLE_WANDERER || u.phantomT) continue; // (Step 165: nor a Shadow Host.)
      const v = u.village % nv;
      this.population[v]++;
      if (isWarrior(u)) this.warPop[v][u.role]++;
      else this.kinPop[v]++;
      // Who is inside a Hut at the moment, whoever lives there.
      const at = u.stay && u.inside ? u.stay : u.eve === EVE_INSIDE ? u.hutId : 0;
      if (at) this.occupants.set(at, (this.occupants.get(at) ?? 0) + 1);
      const b = u.homeId ? this.building(u.homeId) : undefined;
      if (!b || !this.capOf(b) || this.villageOfSite(b) !== u.village) {
        u.homeId = 0;
        if (u.state === ALIVE) homeless.push(u);
        continue;
      }
      this.residents.set(b.id, (this.residents.get(b.id) ?? 0) + 1);
      this.housed[v]++;
    }
    const homes: Building[] = [];
    for (const b of this.buildings.list) {
      const cap = this.capOf(b);
      if (!cap) continue;
      homes.push(b);
      this.housing[this.villageOfSite(b) % nv] += cap;
    }
    // The homeless take the nearest free place.
    for (const u of homeless) {
      const v = u.village % nv;
      if (this.housed[v] >= this.housing[v]) continue;
      let best: Building | null = null, bd = Infinity;
      for (const b of homes) {
        if (b.fire > 0 || (this.residents.get(b.id) ?? 0) >= this.capOf(b) || this.villageOfSite(b) !== u.village || !this.oneLand(u.point, b)) continue;
        // (A Storehouse is for Kin: they take it first, warriors only when there is no other place.)
        const d = b.type !== STOREHOUSE ? dist2(this.info(b).door, u.p) : isWarrior(u) ? 1e15 : dist2(this.info(b).door, u.p) >> 2;
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (!best) continue;
      this.residents.set(best.id, (this.residents.get(best.id) ?? 0) + 1);
      this.housed[v]++;
      this.settle(u, best);
    }
    for (const b of homes) if (b.type !== STOREHOUSE) this.foundFamily(b, homes);
    if (this.food.on) this.staffTick(homes);
    this.homesTick(homes);
    if (!this.food.on) {
      for (let v = 0; v < this.terrain.villages.length; v++) if (this.busy[v]) this.growTick(v);
      return;
    }
    this.townTick(homes);
    for (const v of this.food.sides) if (this.busy[v]) this.growTick(v);
  }

  /** Who works at a Storehouse (unit id): which one, the trade route it walks (linkKey; 0 none), and whether it always stays there. */
  readonly staff = new Map<number, { readonly store: number; readonly route: number; readonly core: boolean }>();
  /**
   * Once a second (Elliott: Kin work the nearest Storehouse by living there): a free place in a Storehouse, or one a warrior has,
   * goes to the nearest Kin of a Hut. Of those who live there one walks each trade route, FOOD.staff always work the Food, and
   * the rest do too when there is nothing to build.
   */
  private staffTick(homes: readonly Building[]): void {
    this.staff.clear();
    const in_ = new Map<number, Unit[]>();
    for (const u of this.list) if (u.homeId && u.type === KIN && u.state !== DEAD && u.state !== DROWNED && !u.phantomT) {
      const l = in_.get(u.homeId);
      if (l) l.push(u);
      else in_.set(u.homeId, [u]);
    }
    for (const b of homes) {
      if (b.type !== STOREHOUSE || b.fire > 0 || this.unsafe(b.id)) continue;
      const v = this.villageOfSite(b), cap = this.capOf(b), folk = in_.get(b.id) ?? [], door = this.info(b).door;
      const kin = folk.filter((u) => u.role === ROLE_KIN);
      const routes = this.food.routesAt(b.id).filter((r) => !r.cut), least = FOOD.staff + routes.length;
      if (kin.length < cap) {
        let best: Unit | undefined, bd = Infinity;
        for (const h of homes) {
          // (Past those it always needs, only from homes that keep a family.)
          if (h.type !== HUT || this.villageOfSite(h) !== v || (kin.length >= least && (this.residents.get(h.id) ?? 0) <= BUILD.family)) continue;
          for (const u of in_.get(h.id) ?? []) {
            if (u.role !== ROLE_KIN || u.state !== ALIVE || u.stay || u.order === ORDER_TRAIN || u.vessel || u.craft || !this.oneLand(u.point, b)) continue;
            // (One with nothing to do rather than one at work.)
            const d = dist2(this.info(h).door, door) * (u.order === ORDER_WANDER ? 1 : 2);
            if (d < bd) { bd = d; best = u; }
          }
        }
        if (best) {
          const from = best.homeId, out = folk.length >= cap ? folk.find((u) => u.role !== ROLE_KIN) : undefined;
          if (out) out.homeId = from;
          else {
            this.residents.set(from, (this.residents.get(from) ?? 1) - 1);
            this.residents.set(b.id, (this.residents.get(b.id) ?? 0) + 1);
          }
          this.settle(best, b);
          kin.push(best);
        }
      }
      // Traders first, then those who always stay. (Whoever its player sent elsewhere is passed over.)
      const away = (u: Unit): number => (u.state !== ALIVE || (this.staffBusy(u) && u.self === 0) || u.order === ORDER_TRAIN || u.vessel ? 1 : 0);
      kin.sort((x, y) => away(x) - away(y) || (x.way ? 0 : 1) - (y.way ? 0 : 1) || (x.eve === EVE_INSIDE ? 0 : 1) - (y.eve === EVE_INSIDE ? 0 : 1) || x.id - y.id);
      const free = [...kin];
      for (const r of routes) {
        const k = free.findIndex((u) => u.way?.id === r.id && u.wayHome === b.id), n = k >= 0 ? k : free.findIndex((u) => !u.way);
        if (n < 0) continue;
        const [u] = free.splice(n, 1);
        this.staff.set(u.id, { store: b.id, route: r.id, core: true });
      }
      free.forEach((u, n) => this.staff.set(u.id, { store: b.id, route: 0, core: n < FOOD.staff }));
      // (Who belongs here now and cuts Wood of its own accord comes in from it.)
      for (const u of kin) if (u.order === ORDER_CHOP && u.self === 1 && !u.log && u.state === ALIVE && this.staff.get(u.id)?.core) {
        this.clearWork(u, false);
        this.goLife(u);
        this.goHome(u);
      }
    }
  }
  private staffBusy(u: Unit): boolean {
    return u.order !== ORDER_WANDER && u.order !== ORDER_TRADE;
  }

  /** Once a second, every home: its light, and a child where a family has a free place. A home whose tribe lost the Food there stays, but raises none. */
  private homesTick(homes: readonly Building[]): void {
    const nv = this.terrain.villages.length;
    for (const id of this.homeLight.keys()) if (!this.building(id)) this.homeLight.delete(id);
    for (const h of this.hearths.values()) h.homes.length = 0;
    for (const b of homes) {
      const v = this.villageOfSite(b) % nv, fire = this.homeFire(b, v);
      if (fire) fire.homes.push(b.id);
      this.homeLight.set(b.id, fire ? 100 : 0);
      if (!this.raises(b, v)) continue;
      b.birthT = Math.min(b.birthT + this.birthGain(), BUILD.birthFull);
      if (b.birthT < BUILD.birthFull) continue;
      b.birthT = 0;
      const child = this.birth(b, v);
      this.population[v]++;
      this.kinPop[v]++;
      // (Its own home is full: it takes a free place in another.)
      if ((this.residents.get(b.id) ?? 0) >= this.capOf(b)) continue;
      child.homeId = b.id;
      this.housed[v]++;
      this.residents.set(b.id, (this.residents.get(b.id) ?? 0) + 1);
    }
    // A growing home: those who live there and have nothing else to do build it.
    for (const b of homes) {
      if (b.fromSize < 0 || !this.siteOpen(b) || !this.canWork(b)) continue;
      const want = BUILD.growBuilders - this.crewOf(b.id), us: Unit[] = [];
      if (want > 0) for (const u of this.list) if (us.length < want && u.homeId === b.id && this.isFree(u) && !this.staff.get(u.id)) us.push(u);
      if (!us.length) continue;
      for (const u of us) u.self = 1;
      this.sendBuilders(b, us);
      for (const u of us) u.self = 1;
    }
  }

  // ---------------------------------------------------------------- step 251: settlements
  /** Per home (building id): the Storehouse whose settlement it belongs to: where its Kin work first. */
  private readonly homeTown = new Map<number, number>();
  /** Per Storehouse: its settlement's own Kin, how many of them have nothing to do, and the helpers at its wood. */
  private readonly towns = new Map<number, { own: number; idle: number; wood: number }>();
  /** Per village: where its tribe has seen enemies of late, and until when a way past there counts as unsafe. */
  private readonly dangers: { p: V; until: number }[][] = [];

  /** Step 251: the settlement a Kin belongs to: its home's (a Storehouse's id; 0: none). */
  townOf(u: Unit): number {
    return u.homeId ? this.homeTown.get(u.homeId) ?? 0 : 0;
  }

  /** The settlement a place belongs to: village v's finished Storehouse in its region (its id), or 0. */
  townAt(v: number, p: readonly number[]): number {
    return this.keeps(v, this.regionAt(p))?.id ?? 0;
  }

  /** Once a second: which settlement each home belongs to, who lives and helps there, and where enemies were seen. */
  private townTick(homes: readonly Building[]): void {
    this.homeTown.clear();
    this.towns.clear();
    for (const list of this.stores) for (const st of list) if (st.food) this.towns.set(st.id, { own: 0, idle: 0, wood: 0 });
    for (const b of homes) this.homeTown.set(b.id, this.settlementOf(b.id)?.store.id ?? 0);
    for (const u of this.list) {
      if (u.type !== KIN || u.role !== ROLE_KIN || u.state !== ALIVE || u.phantomT) continue;
      const mine = this.townOf(u), T = this.towns.get(mine);
      if (T) {
        T.own++;
        if (this.isFree(u)) T.idle++;
      }
      const post = this.posts.get(u.id), at = post ? this.storeById.get(post.store) : undefined;
      const to = at ? this.towns.get(at.id) : undefined;
      if (to && to !== T) to.wood++;
    }
    for (const v of this.food.sides) {
      const D = (this.dangers[v] ??= []);
      for (let k = D.length - 1; k >= 0; k--) if (D[k].until <= this.tickNo) D.splice(k, 1);
      // (With a single settlement nobody asks.)
      if ((this.stores[v] ?? []).length < 2) continue;
      const near = (unitsFromCm(BUILD.dangerCm) >> 1) ** 2;
      for (const w of this.list) {
        if (w.state !== ALIVE || w.village === v || !isWarrior(w) || w.role === ROLE_WANDERER || w.tribe === (v & 3) || w.disguisedAs === (v & 3) || w.inside || this.hiddenFrom(w, v & 3) || !this.sees(v & 3, w.point)) continue;
        const d = D.find((x) => dist2(x.p, w.p) <= near);
        if (d) d.until = this.tickNo + BUILD.dangerTicks;
        else if (D.length < BUILD.dangers) D.push({ p: [w.p[0], w.p[1], w.p[2]], until: this.tickNo + BUILD.dangerTicks });
      }
    }
  }

  /** Step 251 (Elliott: when it is safe): whether nobody of village v has seen an enemy near the way between two places in the last minute. */
  safeWay(v: number, a: readonly number[], b: readonly number[]): boolean {
    const D = this.dangers[v] ?? [], near = unitsFromCm(BUILD.dangerCm) ** 2;
    if (!D.length) return true;
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], long = Math.max(1, dist2(a, b));
    return D.every(({ p, until }) => {
      if (until <= this.tickNo) return true;
      const k = Math.max(0, Math.min(1000, Math.trunc((((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) * 1000) / long)));
      return dist2(onSphere([a[0] + Math.trunc((ab[0] * k) / 1000), a[1] + Math.trunc((ab[1] * k) / 1000), a[2] + Math.trunc((ab[2] * k) / 1000)]), p) > near;
    });
  }

  /** Whether a Kin may take a job of another settlement: it is short of hands, and the way there is safe. */
  private mayHelp(u: Unit, v: number, j: Job, mine: number): boolean {
    const far = dist2(j.p, u.p) > unitsFromCm(BUILD.nearCm) ** 2;
    if (mine && j.town && j.town !== mine) {
      const T = this.towns.get(j.town);
      if (j.st && T && (T.idle > 0 || T.own >= BUILD.ownKin || (!this.worksFor(u.id, j.st.id, j.what) && T.wood >= BUILD.helpers))) return false;
      return !far || this.safeWay(v, u.p, j.p);
    }
    return !far || j.b !== undefined || this.safeWay(v, u.p, j.p);
  }

  // ---------------------------------------------------------------- step 203: trade trails (step 251: along the routes)
  /** Once a second trails fade; one whose route lives stays at least a little worn. */
  private trailTick(): void {
    if (this.tickNo % 10) return;
    const T = this.food.trails, R = this.food.routes;
    for (let k = T.length - 1; k >= 0; k--) {
      const t = T[k], lives = [...R.values()].some((r) => r.pts === t.pts && !r.cut);
      t.wear = Math.max(lives ? TRADE.trailLeast : 0, t.wear - TRADE.trailFade);
      if (t.wear <= 0) T.splice(k, 1);
    }
  }

  /** The trail of a route whose two ends stand. */
  private trailOf(r: Route): Trail | null {
    if (r.cut) return null;
    let t = this.food.trails.find((x) => x.pts === r.pts);
    if (!t) this.food.trails.push((t = { id: this.food.nextTrail++, village: r.village, a: r.from, b: r.to, pts: r.pts, wet: r.wet, wear: TRADE.trailLeast }));
    return t;
  }

  /** Step 196: a home with too few people for a family gets Kin from the fullest home that can spare them (the nearest of those). */
  private foundFamily(b: Building, homes: readonly Building[]): void {
    const n = this.residents.get(b.id) ?? 0, need = BUILD.family - n;
    if (need <= 0 || b.fire > 0) return;
    const v = this.villageOfSite(b), door = this.info(b).door;
    let from: Building | null = null, most = 0, bd = Infinity;
    for (const h of homes) {
      const r = this.residents.get(h.id) ?? 0;
      if (h === b || h.type === STOREHOUSE || r - need < BUILD.family || this.villageOfSite(h) !== v || !this.oneLand(this.pointOf(this.info(h).door), b)) continue;
      const full = Math.trunc((r * 1000) / this.capOf(h)), d = dist2(this.info(h).door, door);
      if (full > most || (full === most && d < bd)) {
        most = full;
        bd = d;
        from = h;
      }
    }
    if (!from) return;
    const id = from.id;
    const us = this.list.filter((u) => u.homeId === id && u.type === KIN && u.state === ALIVE && !isWarrior(u) && !u.stay);
    if (us.length < need) return;
    const busy = (u: Unit): number => (u.order === ORDER_WANDER ? 0 : 1);
    us.sort((x, y) => busy(x) - busy(y) || x.id - y.id);
    for (const u of us.slice(0, need)) this.settle(u, b);
    this.residents.set(id, (this.residents.get(id) ?? 0) - need);
    this.residents.set(b.id, n + need);
  }

  /**
   * Step 12b: Kin work on their own. Every tick, the free Kin whose tick slot it is (one look every jobEvery ticks
   * each, by id: the 10a spread) look over their village's work and take the most useful job (findJob).
   */
  private jobTick(): void {
    const nv = this.terrain.villages.length;
    let any = false;
    for (let v = 0; v < nv; v++) any ||= !!this.busy[v];
    if (!any) return;
    this.workKey = -1;
    const slot = this.tickNo % BUILD.jobEvery;
    for (const u of this.list) {
      if (u.id % BUILD.jobEvery !== slot || !this.isFree(u)) continue;
      this.findJob(u);
    }
  }

  /**
   * Step 12b: a Kin with nothing to do: in village life, no order, no log, not moving in. Step 247: at any hour, wherever it
   * is (at a fire or at home too): it is up as soon as there is work.
   */
  isFree(u: Unit): boolean {
    return u.type === KIN && u.role === ROLE_KIN && u.state === ALIVE && u.order === ORDER_WANDER && !u.log && !u.moveIn && !this.booked(u) && !u.listen && u.sickT <= this.tickNo && u.fearT <= this.tickNo;
  }

  /** Per village, this tick's work: unfinished sites (incl. growing Huts) first, then damaged buildings to repair. */
  private workSites(v: number): Building[] {
    if (this.workKey !== this.tickNo) {
      this.workKey = this.tickNo;
      const nv = this.terrain.villages.length;
      for (let k = 0; k < nv; k++) (this.workList[k] ??= []).length = 0;
      for (const b of this.buildings.list) if (this.siteOpen(b)) this.workList[this.villageOfSite(b) % nv].push(b);
      for (const b of this.buildings.list) if (this.repairable(b)) this.workList[this.villageOfSite(b) % nv].push(b);
    }
    return this.workList[v] ?? [];
  }
  private readonly workList: Building[][] = [];
  private workKey = -1;

  /**
   * Step 247 (Elliott: Kin fill the jobs themselves, the player never sets numbers): the job a Kin takes (true if there was
   * one). Building, repairs, food, wood and carrying count the same: it goes where the fewest of the hands wanted are,
   * and rather near by. So each job gets some of them when there are too few Kin; what is full wants nobody.
   * `last`: the store and goods it has just worked for: it stays with those unless another job needs it clearly more.
   */
  findJob(u: Unit, last = 0): boolean {
    // 13a-fix: a Kin in a lodge's line is never taken out of it for the village's work.
    if (u.type !== KIN || u.state !== ALIVE || isWarrior(u) || u.role === ROLE_WANDERER || u.order === ORDER_TRAIN) return false;
    // Step 59: the sick cannot work.
    if (u.sickT > this.tickNo || u.log) return false;
    const v = u.village % this.terrain.villages.length;
    if (!this.busy[v]) return false;
    // (Elliott's order: who works a Storehouse stays there; then building, then the rest of those who live there; then Wood.)
    const S = this.staff.get(u.id);
    if (S?.core) return false;
    const town = this.townOf(u);
    for (const wood of S ? [false] : [false, true]) {
      const list: { j: Job; score: number }[] = [];
      for (const j of this.jobsOf(v)) {
        if ((j.st !== undefined) !== wood) continue;
        const hands = j.b ? this.crewOf(j.b.id) + j.b.incoming : j.heap ? 0 : this.hands.get(handKey(j.st!.id, j.what)) ?? 0;
        if (!j.b && hands >= j.want) continue;
        const mine = last !== 0 && j.st !== undefined && handKey(j.st.id, j.what) === last, away = town && j.town && j.town !== town ? BUILD.awayScore : 0;
        list.push({ j, score: Math.trunc((1000 * hands) / j.want) + Math.trunc((isqrt(dist2(j.p, u.p)) * BUILD.farScore) / unitsFromCm(10000)) - (mine ? BUILD.staysScore : 0) + away });
      }
      list.sort((a, b) => a.score - b.score);
      if (list.some(({ j }) => this.mayHelp(u, v, j, town) && (j.b ? this.siteJob(u, v, j.b) : j.heap ? this.fetchHeap(u, v, j.heap) : this.stockFor(u, j.st!, j.what)))) return true;
    }
    return false;
  }

  /** A village's work, looked over again twice a second: what there is, where, and how many hands it could use. */
  private jobsOf(v: number): Job[] {
    const old = this.jobs[v];
    if (old && this.tickNo - old.at < 5 && old.layout === this.buildings.layoutVersion * 65536 + this.buildings.stateVersion) return old.list;
    const list: Job[] = [];
    for (const b of this.workSites(v)) list.push({ b, what: 0, want: this.maxCrew(b), p: this.info(b).c, town: b.type === STOREHOUSE ? b.id : this.townAt(v, this.info(b).c) });
    if (this.food.on) {
      for (const h of this.food.heaps) list.push({ heap: h, what: 0, want: 1, p: h.p, town: this.townAt(v, h.p) });
      const logs = this.logHands(v);
      if (logs) for (const st of this.stores[v] ?? []) list.push({ st, what: CARRY_WOOD, want: logs, p: st.drop, town: st.food ? st.id : 0 });
    }
    this.jobs[v] = { at: this.tickNo, layout: this.buildings.layoutVersion * 65536 + this.buildings.stateVersion, list };
    return list;
  }
  private readonly jobs: { at: number; layout: number; list: Job[] }[] = [];

  /** A job at one of the village's sites: building, or getting what is needed for it; false if there is nothing to do there. */
  private siteJob(u: Unit, v: number, b: Building): boolean {
    if (this.canWork(b) && this.crewOf(b.id) < this.maxCrew(b)) {
      this.takeJob(u, b, false);
      this.sendBuilders(b, [u]);
      return true;
    }
    // Fetch, else chop, for a site that still needs wood (reservations counted).
    if (this.needOf(b) <= 0 || !this.canSupply(v, b)) return false;
    this.takeJob(u, b, true);
    if (!this.supplyTrip(u, b, true)) this.goLife(u);
    return true;
  }

  /** Elliott: an idle Kin, free to train: no job, no order and no place at a Storehouse; those at prayer of their own accord too. */
  idles(u: Unit): boolean {
    return !u.log && !u.vessel && !this.booked(u) && !this.staff.has(u.id) && (u.order === ORDER_WANDER || u.order === ORDER_NONE || (u.self === 1 && this.prayingAt(u) !== 0));
  }
  /** Step 102: village v's Kin with no job and no order (not counting `but`). */
  idleKin(v: number, but?: Unit): number {
    let n = 0;
    for (const u of this.list) if (u !== but && u.village === v && this.trainable(u) && this.idles(u)) n++;
    return n;
  }

  /** Step 203: Kin at work for one store: which one, and at what (CARRY_*); step 254: `on` once it has its first load. */
  private readonly posts = new Map<number, { readonly store: number; readonly what: number; on: boolean }>();
  /** Step 247: how many there are, by handKey. */
  private readonly hands = new Map<number, number>();
  private takePost(id: number, store: number, what: number): void {
    this.leavePost(id);
    this.posts.set(id, { store, what, on: false });
    const k = handKey(store, what);
    this.hands.set(k, (this.hands.get(k) ?? 0) + 1);
  }
  /** Whether a Kin works for this store of its own accord, at this (CARRY_*). */
  worksFor(id: number, store: number, what: number): boolean {
    const p = this.posts.get(id);
    return !!p && p.store === store && p.what === what;
  }
  private leavePost(id: number): void {
    const p = this.posts.get(id);
    if (!p) return;
    this.posts.delete(id);
    const k = handKey(p.store, p.what), n = (this.hands.get(k) ?? 1) - 1;
    if (n > 0) this.hands.set(k, n);
    else this.hands.delete(k);
  }

  /** The tree to chop for a store, looked up again after treeEvery ticks or when it has no room left (as siteTree). */
  private storeTree(st: Store): number {
    const k = this.treeCache.get(-st.id);
    if (k && this.tickNo - k[0] < BUILD.treeEvery && (k[1] < 0 || (this.woods.hasWork(k[1]) && this.woods.room(k[1]) && !this.badTree(k[1])))) return k[1];
    // (Elliott: only trees of its own region.)
    const s = this.food.sourceOf(st.id), t = this.treeFor(st.drop, unitsFromCm(BUILD.chopForSiteCm), s);
    this.treeCache.set(-st.id, [this.tickNo, t]);
    return t;
  }

  /** Sends u to gather or chop for one store, if it has room and there is something near it. */
  private stockFor(u: Unit, st: Store, what: number): boolean {
    const t = this.storeTree(st);
    if (t < 0) return false;
    this.clearWork(u, false);
    this.stopAct(u);
    this.leaveLife(u);
    u.order = ORDER_CHOP;
    u.self = 1;
    if (!this.goTree(u, t)) {
      this.goLife(u);
      return true;
    }
    this.takePost(u.id, st.id, what);
    return true;
  }

  /**
   * Step 204: how open the land is, by grid point: the per cent of the Hut plots within EASE.roomCells cells each way that
   * could be built on (trees would be felled), now or, counted for less, once its slopes were eased and its loose boulders
   * cleared (easeGround, clearStones). Every second cell is looked at; land past a face's edge counts as none.
   */
  private buildingRoom(fixed: Uint8Array): Uint8Array {
    const out = new Uint8Array(this.graph.count), n = (N >> 1) + 1, r = (EASE.roomCells + 1) >> 1, w = n + 1;
    const all = (2 * r + 1) * (2 * r + 1);
    for (let f = 0; f < 6; f++) {
      const ids = this.graph.idOf[f], hs = this.terrain.heights[f];
      // How many fit in the rectangle from the corner to each cell: now, and with the slopes eased.
      const now = new Int32Array(w * w), then = new Int32Array(w * w);
      // The lowest and highest ground within reach of each cell, along the rows, then down the columns.
      const lo = new Int32Array(n * n), hi = new Int32Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const got = i * 2 < N && j * 2 < N ? this.buildings.check(f, i * 2, j * 2, 0, true, HUT, true).result : 'edge';
          const ok = got === 'ok' ? 1 : 0;
          const could = ok || ((got === 'steep' || got === 'level' || got === 'boulder') && fixed[ids[j * 2 * (N + 1) + i * 2]] > 1) ? 1 : 0;
          const k = (j + 1) * w + i + 1;
          now[k] = ok + now[k - 1] + now[k - w] - now[k - w - 1];
          then[k] = could + then[k - 1] + then[k - w] - then[k - w - 1];
          let a = Infinity, b = -Infinity;
          for (let x = Math.max(0, i - r); x <= Math.min(n - 1, i + r); x++) {
            const h = hs[j * 2 * (N + 1) + x * 2];
            a = Math.min(a, h);
            b = Math.max(b, h);
          }
          lo[j * n + i] = a;
          hi[j * n + i] = b;
        }
      const share = new Uint8Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), c = Math.max(0, j - r), d = Math.min(n, j + r + 1);
          const within = (s: Int32Array): number => Math.trunc((100 * (s[d * w + b] - s[c * w + b] - s[d * w + a] + s[c * w + a])) / all);
          let low = Infinity, high = -Infinity;
          for (let y = c; y < d; y++) {
            low = Math.min(low, lo[y * n + i]);
            high = Math.max(high, hi[y * n + i]);
          }
          const drop = high - Math.max(low, 0);
          const eased = drop > EASE.reliefCm[1] ? 0 : Math.trunc((within(then) * (drop > EASE.reliefCm[0] ? EASE.countPct >> 1 : EASE.countPct)) / 100);
          share[j * n + i] = Math.max(within(now), eased);
        }
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) out[ids[j * (N + 1) + i]] = share[(j >> 1) * n + (i >> 1)];
    }
    return out;
  }

  /**
   * Step 204: by grid point, how many steps (up to EASE.keepSteps) it lies from ground that keeps its shape when slopes are
   * eased: water and its banks, cliffs, landmarks (standing rocks too), homes and the old stones.
   */
  private fixedGround(keep: readonly V[], homesToo = true, shore = false): Uint8Array {
    const g = this.graph, out = new Uint8Array(g.count).fill(EASE.keepSteps), q: number[] = [];
    const things = [...keep, ...this.heads.list.map((h) => h.p), ...(this.hall ? [this.hall.p] : []), ...(this.sky ? [this.sky.p] : [])];
    const far = unitsFromCm(EASE.thingCm) ** 2, home = unitsFromCm(EASE.homeCm) ** 2;
    const homes = homesToo ? this.terrain.villages.map((_, v) => this.villagePos(v)) : [];
    const B = this.boulders, rock = new Uint8Array(g.count);
    for (const s of landmarkSpots(this.terrain)) {
      const id = g.idOf[s.face][pointIndex(s.i, s.j)];
      for (const [p] of Spells.disc(g, id, [g.pos[id * 3], g.pos[id * 3 + 1], g.pos[id * 3 + 2]], (s.r + EASE.markCells) * this.cell)) rock[p] = 1;
    }
    for (let k = 0; k < B.count; k++) if (!this.looseStone(k)) rock[g.idOf[B.face[k]][pointIndex(B.i[k], B.j[k])]] = 1;
    for (let p = 0; p < g.count; p++) {
      const h = this.heightAt(p), pos = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
      // (`shore`: only for a cove, which moves low ground and the sea's edge too.)
      let keep = (!shore && h < FOOD.minHeightCm) || this.wetAt(p) !== h || this.mark[p] !== 0 || rock[p] === 1;
      for (let k = g.nStart[p]; !keep && !shore && k < g.nStart[p + 1]; k++) keep = Math.abs(this.heightAt(g.nList[k]) - h) > EASE.cliffCm;
      if (keep || things.some((c) => dist2(c, pos) < far) || homes.some((c) => dist2(c, pos) < home)) {
        out[p] = 0;
        q.push(p);
      }
    }
    for (let n = 0; n < q.length; n++) {
      const d = out[q[n]] + 1;
      for (let k = g.nStart[q[n]]; k < g.nStart[q[n] + 1]; k++) {
        const b = g.nList[k];
        if (d < out[b]) {
          out[b] = d;
          q.push(b);
        }
      }
    }
    return out;
  }

  /**
   * Step 204: eases the slopes round a food source, so that homes find room beside it: the lumps are smoothed and the hill
   * lowered towards its middle height, less and less towards EASE.outerCm. What was there before goes into `was`.
   */
  private easeGround(at: readonly number[], fixed: Uint8Array, was: Map<number, number>, innerCm: number = EASE.innerCm, outerCm: number = EASE.outerCm): void {
    const g = this.graph, inner = unitsFromCm(innerCm), outer = unitsFromCm(outerCm);
    const pts: number[] = [], weight: number[] = [], h = new Map<number, number>();
    let sum = 0, n = 0, lo = Infinity, hi = -Infinity;
    for (const [p, d] of Spells.disc(g, g.nearest(at, g.locate(at)), at, outer)) {
      const y = this.heightAt(p);
      h.set(p, y);
      if (!fixed[p]) continue;
      const near = d <= inner ? 1000 : Math.trunc(((outer - d) * 1000) / (outer - inner));
      pts.push(p);
      weight.push(Math.min(smooth1000(near), Math.trunc((fixed[p] * 1000) / EASE.keepSteps)));
      if (d > inner) continue;
      sum += y;
      n++;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    if (!n) return;
    const mid = Math.trunc(sum / n), keep = Math.min(1000, Math.max(EASE.leastKeep, Math.trunc((EASE.toCm * 1000) / Math.max(1, hi - lo))));
    let from = h;
    for (let k = 0; k < EASE.smooth; k++) {
      const next = new Map(from);
      for (const p of pts) {
        let s = 0, c = 0;
        for (let e = g.nStart[p]; e < g.nStart[p + 1]; e++) {
          const y = from.get(g.nList[e]);
          if (y === undefined) continue;
          s += y;
          c++;
        }
        if (c) next.set(p, (from.get(p)! + Math.trunc(s / c)) >> 1);
      }
      from = next;
    }
    const moved: number[] = [];
    pts.forEach((p, k) => {
      const y = h.get(p)!, to = mid + Math.trunc(((from.get(p)! - mid) * keep) / 1000);
      const z = Math.max(FOOD.minHeightCm, y + Math.trunc(((to - y) * weight[k]) / 1000));
      if (z === y) return;
      if (!was.has(p)) was.set(p, y);
      this.putHeight(p, z);
      moved.push(p);
    });
    this.paths.refreshPoints(moved);
  }

  /** Step 247: the slopes round each start are eased (START), but for the ground its first buildings stand on. */
  private easeStarts(sides: readonly number[], keep: readonly V[], eased: Set<number>): void {
    const built = this.buildings.list.filter((x) => x.state !== DESTROYED).map((x) => this.info(x).c);
    const fixed = this.fixedGround([...keep, ...built], false), was = new Map<number, number>();
    for (const v of sides) {
      this.easeGround(this.villagePos(v), fixed, was, START.innerCm, START.outerCm);
      this.startSpots.push(this.villagePos(v));
    }
    for (const p of was.keys()) eased.add(p);
  }
  /** Step 247: the starts whose slopes were eased (START.outerCm round each): the renderer draws the ground there again. */
  readonly startSpots: V[] = [];

  /** Step 204: the loose boulders taken away beside food (numbers in the boulder list; the renderer hides them). */
  readonly clearedStones: number[] = [];

  /** Where slopes were eased (EASE.outerCm round each): the renderer draws the ground there again. */
  readonly easedSpots: V[] = [];

  /** A single boulder lying in a meadow, on high ground, at a cliff or in a forest: no landmark, nothing resting on it. */
  private looseStone(k: number): boolean {
    return this.boulders.kind[k] <= KIND_FOREST && this.boulders.liftCm[k] === 0;
  }

  /** Step 204: takes the loose boulders round a food source away (one in EASE.stoneKept stays, so it looks natural). */
  private clearStones(at: readonly number[]): void {
    const B = this.boulders, r = unitsFromCm(EASE.stoneCm);
    for (let k = 0; k < B.count; k++) {
      if (k % EASE.stoneKept === 0 || !this.looseStone(k) || dist2([B.pos[k * 3], B.pos[k * 3 + 1], B.pos[k * 3 + 2]], at) > r * r) continue;
      // (Its circle in the obstacle map comes after the trees'.)
      const F = this.fixed, o = this.woods.trees.count + k;
      if (!F.r[o]) continue;
      F.r[o] = F.x[o] = F.y[o] = F.z[o] = 0;
      this.buildings.clearStone(B.face[k], B.i[k], B.j[k]);
      this.clearedStones.push(k);
    }
  }

  /** The Storehouse a tribe begins with stands on its own Food Source, in place of its woodpile (and holds its logs). */
  private startAtSource(v: number): void {
    const g = this.food.groves.find((o) => o.owner === v), old = this.piles[v];
    if (!g || this.keeps(v, g.id)) return;
    if (this.buildings.check(g.face, g.i, g.j, g.facing, true, STOREHOUSE).result !== 'ok') return;
    const b = this.buildings.place({ kind: 'place', type: STOREHOUSE, face: g.face, i: g.i, j: g.j, facing: g.facing, progress: PROGRESS_FULL });
    if (typeof b === 'string') return;
    b.village = v;
    this.holdSource(b, g.id);
    if (old) {
      this.storeOf.delete(old.id);
      this.woods.moveStore(old.id, b.id);
      this.buildings.apply({ kind: 'remove', id: old.id });
    }
    this.refreshHuts();
  }

  /** A tree on a plot as a match begins is gone. */
  private fellAt(face: number, i: number, j: number): void {
    const at = foldCell(face, i, j), T = this.woods.trees;
    for (let t = 0; t < T.count; t++) {
      if (T.face[t] !== at.face || T.i[t] !== at.i || T.j[t] !== at.j) continue;
      this.woods.remove(t, this.tickNo);
      this.dropTrunk(t);
      this.goneSeen++;
    }
    this.buildings.clearTreeCell(at.face, at.i, at.j);
  }

  private putHeight(p: number, h: number): void {
    const k = this.graph.idx[p];
    this.terrain.setHeight({ face: this.graph.face[p], i: k % (N + 1), j: Math.trunc(k / (N + 1)) }, h);
  }

  // ---------------------------------------------------------------- the Food Sources
  /** Which way a Storehouse at a point must face to have its back to the sea close behind it, or -1. */
  private shoreFacing(p: number): number {
    const g = this.graph, f = g.face[p], i = g.idx[p] % (N + 1), j = Math.trunc(g.idx[p] / (N + 1));
    if (i < 9 || j < 9 || i > N - 9 || j > N - 9 || this.heightAt(p) > WEB.shoreRiseCm || !this.paths.isDry(p)) return -1;
    let best = -1, most = 5;
    for (let k = 0; k < 8; k += 2) { // (Straight ways only: its plot is square.)
      const [di, dj] = FACING_DIRS[k];
      let wet = 0, ahead = 0;
      for (let n = 5; n <= 7; n++) for (let m = -1; m <= 1; m++) {
        const q = g.at(f, i - di * n + dj * m, j - dj * n + di * m);
        if (this.heightAt(q) < -30) wet++;
      }
      for (let n = 3; n <= 5; n++) if (this.paths.isDry(g.at(f, i + di * n, j + dj * n))) ahead++;
      if (ahead === 3 && wet >= most) { if (wet > most || best < 0) best = k; most = wet; }
    }
    return best;
  }
  /** Which way each fishing source faces (by grid point), once its shore is shaped. */
  private readonly coves = new Map<number, number>();
  /**
   * Step 270: shapes the shore at a fishing source into a sandy bay: level ground for the Storehouse low over the sea, a
   * beach to both sides, clear shallows full of fish as far as WEB.shoalCm out, and at one end of the beach a steeper bed
   * where a Dock fits. It runs gently into the land and the sea floor all round. False, and nothing changed: something
   * stands there, or it does not fit.
   */
  private cove(p: number, fixed: Uint8Array, eased: Set<number>, fits: (p: number, facing: number) => boolean): boolean {
    const facing = this.shoreFacing(p);
    if (facing < 0) return false;
    const g = this.graph, f = g.face[p], i = g.idx[p] % (N + 1), j = Math.trunc(g.idx[p] / (N + 1)), [di, dj] = FACING_DIRS[facing];
    const { coveCm, bayCm, beachCm, shoalCm, fadeCm, landCm, dockCm, SHOAL_BED, DOCK_BED } = WEB, half = 150;
    const each = (f2: (q: number, a: number, b: number) => void): void => {
      // (Centimetres from the plot's middle: ahead of it, and to its right.)
      for (let y = -17; y <= 17; y++) for (let x = -17; x <= 17; x++) {
        const q = g.at(f, i + x, j + y);
        if (q >= 0) f2(q, ((2 * x - 1) * di + (2 * y - 1) * dj) * half, ((2 * x - 1) * dj - (2 * y - 1) * di) * half);
      }
    };
    // The Dock's end of the beach: where the land is lower.
    let low = 0;
    each((q, a, b) => { if (a < 0 && a > -2000 && Math.abs(b) > 1200 && Math.abs(b) < 2600) low += b > 0 ? Math.max(-300, this.heightAt(q)) : -Math.max(-300, this.heightAt(q)); });
    const end = low <= 0 ? 1 : -1, was = new Map<number, number>(), to = new Map<number, number>();
    let ok = true;
    each((q, a, b) => {
      const w = Math.abs(b), away = Math.max(0, a - landCm, -a - (bayCm + shoalCm + 1000)) + Math.max(0, w - beachCm);
      if (away >= fadeCm) return;
      const core = w <= 1100 && a >= -1100 && a <= 1200;
      if (!fixed[q]) {
        if (core || (w <= 900 && a < 0 && a > -2000)) ok = false;
        return;
      }
      const h = this.heightAt(q);
      // (The water's edge bends in towards the Storehouse; `s`: how far inland of it.)
      const s = a + bayCm + Math.trunc((450 * Math.min(beachCm, w) * Math.min(beachCm, w)) / (beachCm * beachCm));
      let level: number;
      if (core) level = coveCm;
      else if (s >= 0) level = Math.min(coveCm, 6 + Math.trunc((s * 13) / 100));
      else {
        const d = Math.min(1000, Math.max(0, Math.trunc(((b * end - dockCm + 300) * 1000) / 300)));
        level = Math.trunc((lineOf(SHOAL_BED, -s) * (1000 - d) + lineOf(DOCK_BED, -s) * d) / 1000);
        if (-s > shoalCm) level = Math.min(level, h);
      }
      // (From the Storehouse's ground down to the beach and the water it slopes gently: a step would be grass, not sand.)
      const off = Math.max(0, w - 1100, -1100 - a);
      if (!core && off < 800) level = Math.max(level, coveCm - Math.trunc((off * 22) / 100));
      const z = h + Math.trunc(((level - h) * smooth1000(Math.trunc(((fadeCm - away) * 1000) / fadeCm))) / 1000);
      if (z !== h) { was.set(q, h); to.set(q, z); }
    });
    if (!ok) return false;
    for (const [q, z] of to) this.putHeight(q, z);
    this.paths.refreshPoints([...to.keys()]);
    if (fits(p, facing)) {
      for (const [q, z] of to) {
        eased.add(q);
        if (z < FOOD.minHeightCm) this.fellAt(g.face[q], g.idx[q] % (N + 1), Math.trunc(g.idx[q] / (N + 1)));
      }
      this.coves.set(p, facing);
      const spot = (n: number): V => { const q = g.at(f, i - di * n, j - dj * n) * 3; return [g.pos[q], g.pos[q + 1], g.pos[q + 2]]; };
      this.easedSpots.push(spot(0), spot(6));
      return true;
    }
    for (const [q, h] of was) this.putHeight(q, h);
    this.paths.refreshPoints([...was.keys()]);
    return false;
  }
  /** Which way a Storehouse away from the water faces: over the gentlest ground (to the Spirit Circle at a start). */
  private openFacing(p: number, owner: number): number {
    const g = this.graph, f = g.face[p], i = g.idx[p] % (N + 1), j = Math.trunc(g.idx[p] / (N + 1)), h = this.heightAt(p), c = owner >= 0 ? this.villagePos(owner) : null;
    let best = 0, bs = Infinity;
    for (let k = 0; k < 8; k += 1) {
      const [di, dj] = FACING_DIRS[k];
      if (di && dj) continue;
      let s = 0;
      for (let n = 3; n <= 7; n++) {
        const q = g.at(f, i + di * n, j + dj * n);
        s += Math.abs(this.heightAt(q) - h) + (this.paths.isDry(q) ? 0 : 2000) + (this.paths.blocked[q] ? 300 : 0);
        if (c && n === 5) s += Math.trunc(isqrt(dist2(this.wayPts([q])[0], c)) / unitsFromCm(1)) * 2;
      }
      if (s < bs) { bs = s; best = k; }
    }
    return best;
  }

  /** Lays out the Food web (World, at the start of a match with food). `keep`: what else stands on the ground as it is. */
  placeGroves(sides: readonly number[], keep: readonly V[] = []): void {
    this.refreshHuts();
    const g = this.graph, N1 = N + 1;
    const eased = new Set<number>();
    this.easeStarts(sides, keep, eased);
    const fixed = this.fixedGround(keep), beach = this.fixedGround(keep, true, true), room = this.buildingRoom(fixed);
    const plotAt = (p: number, facing = 0): boolean => this.buildings.check(g.face[p], g.idx[p] % N1, Math.trunc(g.idx[p] / N1), facing, true, STOREHOUSE).result === 'ok';
    const posOf = (p: number): V => this.wayPts([p])[0];
    const clear = unitsFromCm(1300) ** 2, built = this.buildings.list.filter((b) => b.state !== DESTROYED && b.type !== WOODPILE).map((b) => this.info(b).c);
    const web = makeWeb(sides, {
      graph: g,
      villagePos: (v) => this.villagePos(v),
      walkFrom: (p) => this.paths.walkFrom(p),
      siteAt: (p) => plotAt(p) && built.every((c) => dist2(posOf(p), c) >= clear),
      dry: (p) => this.paths.isDry(p),
      shoreFacing: (p) => (built.every((c) => dist2(posOf(p), c) >= clear) ? this.shoreFacing(p) : -1),
      cove: (p) => this.cove(p, beach, eased, (q, facing) => plotAt(q, facing)),
      trees: (p, cm) => this.treesNear(p, unitsFromCm(cm)),
      roomAt: (p) => room[p],
      ease: (p) => {
        const was = new Map<number, number>();
        this.easeGround(posOf(p), fixed, was);
        if (plotAt(p)) {
          for (const q of was.keys()) eased.add(q);
          this.easedSpots.push(posOf(p));
          return;
        }
        for (const [q, h] of was) this.putHeight(q, h);
        this.paths.refreshPoints([...was.keys()]);
      },
    });
    // (The trees stay where they stand, and no building is near.)
    this.rebuildAreas(eased);
    const links = web.sources.map((): number[] => []);
    for (const l of web.links) {
      links[l.a].push(l.b + 1);
      links[l.b].push(l.a + 1);
    }
    const groves = web.sources.map((o, k): Grove => {
      const face = g.face[o.point], i = g.idx[o.point] % N1, j = Math.trunc(g.idx[o.point] / N1);
      const facing = o.kind === FISHING ? this.coves.get(o.point) ?? -1 : -1;
      const c: V = [0, 0, 0];
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const q = g.at(face, i + di, j + dj) * 3;
        c[0] += g.pos[q]; c[1] += g.pos[q + 1]; c[2] += g.pos[q + 2];
      }
      const p = onSphere([c[0] >> 2, c[1] >> 2, c[2] >> 2]), plants: Plant[] = [];
      const around = (rCm: number, a: number): V => {
        const [x, z] = polarCm(rCm, a % 60);
        return this.offset(p, this.basis(p), unitsFromCm(x), unitsFromCm(z));
      };
      if (o.kind === BERRIES)
        for (const r of FOOD.ringsCm)
          for (let a = 0; a < 60 && plants.length < FOOD.plants; a += FOOD.ringStep) {
            const at = around(r, a + o.point * 7);
            if (plants.every((q) => dist2(q.p, at) >= unitsFromCm(FOOD.apartPlantCm) ** 2)) plants.push({ p: at, stand: around(r + 90, a + o.point * 7) });
          }
      return { id: k + 1, owner: o.owner, p, point: o.point, face, i, j, facing: facing >= 0 ? facing : this.openFacing(o.point, o.owner), kind: o.kind === FISHING && facing < 0 ? BERRIES : o.kind, terrain: this.terrain.terrainAt(face, g.idx[o.point]), plants, links: links[k], bare: false };
    });
    this.food.begin(sides, groves, Uint8Array.from(web.region, (k) => k + 1));
    this.food.overWater.clear();
    for (const l of web.links) if (l.water) this.food.overWater.add(linkKey(l.a + 1, l.b + 1));
    for (const o of groves) {
      this.clearStones(o.p);
      // (Every source lies in a glade as big as its Storehouse.)
      for (let k = 0, cells = this.buildings.treeCells(o.face, typeCells(STOREHOUSE, o.i, o.j, o.facing)); k < cells.length; k += 2) this.fellAt(o.face, cells[k], cells[k + 1]);
      // (Nothing grows where its jetties go.)
      if (o.kind === FISHING) {
        const [di, dj] = FACING_DIRS[o.facing];
        for (let n = 3; n <= 8; n++) for (let m = -2; m <= 2; m++) this.fellAt(o.face, o.i - di * n + dj * m, o.j - dj * n + di * m);
      }
    }
    for (const v of sides) this.startAtSource(v);
    this.food.herds.place(groves, {
      graph: g,
      open: (p) => {
        const c = posOf(p);
        return this.free(c, p, unitsFromCm(30)) && !this.below(c, p, HERD.wadeCm);
      },
      step: (a, b) => this.paths.canStep(a, b),
      around: (c, rCm, a) => {
        const [x, z] = polarCm(rCm, a % 60);
        return this.offset(c, this.basis(c), unitsFromCm(x), unitsFromCm(z));
      },
      // (Above the water, a hill lake's or a stream's too.)
      heightAt: (p) => this.wetAt(p),
      dry: (c, p) => !this.below(c, p, HERD.wadeCm),
    });
    const pts: number[] = [];
    for (const k of this.clearedStones) {
      const pt = g.idOf[this.boulders.face[k]][pointIndex(this.boulders.i[k], this.boulders.j[k])];
      pts.push(pt);
      for (let e = g.nStart[pt]; e < g.nStart[pt + 1]; e++) pts.push(g.nList[e]);
    }
    this.paths.refreshPoints(pts);
    // Step 247: wood within reach of every start, and by the other sources.
    const food = groves.map((o) => o.p);
    for (const v of sides) {
      const at = this.villagePos(v), short = START.trees - this.treesNear(at, unitsFromCm(START.reachCm));
      if (short > 0) this.plantWood(at, START.woodCm[0], START.woodCm[1], short, food, room);
    }
    for (const o of groves) {
      const short = o.owner < 0 ? START.foodTrees - this.treesNear(o.p, unitsFromCm(START.foodReachCm)) : 0;
      if (short > 0) this.plantWood(o.p, START.foodWoodCm[0], START.foodWoodCm[1], short, food, room);
    }
  }

  /** Whether a village has a finished Storehouse (nobody can gather without one). */
  storehouses(v: number): number {
    return (this.stores[v] ?? []).filter((st) => st.food).length;
  }
  hasStorehouse(v: number): boolean {
    return (this.stores[v] ?? []).some((st) => st.food);
  }

  /** Step 254: Kin at wood for each Storehouse: fewer once there is plenty of it. */
  private logHands(v: number): number {
    const n = this.woods.wood[v & 3];
    return n < BUILD.woodPlenty[0] ? BUILD.woodHands : n < BUILD.woodPlenty[1] ? BUILD.woodHands >> 1 : 0;
  }

  /** Grove places a Kin could not get to, and the tick until which that grove is left alone (by village and grove). */
  private readonly badGroves = new Map<number, number>();

  /** The Gather command: Kin fetch logs from a heap. */
  private gatherCommand(ids: readonly number[], grove: number): void {
    const heap = this.food.heap(grove - HEAP_ID);
    if (!heap) return;
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && u.role !== ROLE_WANDERER && !isWarrior(u) && !!this.nearStore(u.village, heap.p));
    us.sort((a, b) => dist2(a.p, heap.p) - dist2(b.p, heap.p) || a.id - b.id);
    for (const u of us) {
      this.beginFood(u, true);
      this.toHeap(u, heap);
    }
  }

  private beginFood(u: Unit, keepLook: boolean): void {
    this.clearWork(u, keepLook);
    this.stopAct(u);
    this.leaveLife(u);
    if (keepLook) this.leaveWar(u);
    u.order = ORDER_GATHER;
    u.running = true;
  }

  /** To its own side of an animal. */
  private toBeast(u: Unit, p: readonly number[]): void {
    const [x, z] = polarCm(120, (u.id * 17) % 60);
    const by = this.offset(p, this.basis(p), unitsFromCm(x), unitsFromCm(z));
    const at = this.deep(by, this.pointOf(by)) ? p : by;
    u.face[0] = p[0]; u.face[1] = p[1]; u.face[2] = p[2];
    this.setTarget(u, at);
    this.seek(u, at);
  }

  private carryHome(u: Unit, st: Store): void {
    u.act = DO_NONE;
    u.acting = false;
    u.work = 0;
    u.carrying = true;
    u.job = JOB_STORE;
    u.running = true;
    u.face[0] = u.face[1] = u.face[2] = 0;
    this.toStore(u, st);
  }

  /** Its walk ended: at the heap, or at the Storehouse with a log. */
  private gatherArrived(u: Unit): void {
    u.running = false;
    u.speed = 0;
    if (u.job === JOB_PICK) {
      u.act = DO_GATHER;
      u.acting = true;
      u.work = 0;
      return;
    }
    if (u.job !== JOB_STORE) return;
    if (u.log) {
      if (!this.storeById.has(u.store)) {
        const st = this.nearStore(u.village, u.p);
        if (st) return this.toStore(u, st);
        this.woods.drop(u.p, u.log - 1);
      } else this.woods.deliver(u.store, u.tribe);
      u.log = 0;
    }
    u.carrying = false;
    // Back to the heap while there is something on it.
    const heap = this.food.heap(u.grove - HEAP_ID);
    if (heap && !u.queue.length) return this.toHeap(u, heap);
    this.orderDone(u);
  }

  /** Each tick: those who fetch from a heap. */
  private pickTick(): void {
    for (const u of this.list) if (u.order === ORDER_GATHER && u.state === ALIVE && !u.pend && u.job !== JOB_STORE) this.loadTick(u);
  }

  // ---------------------------------------------------------------- step 148: goods on the ground, carriers
  /** The heap a unit fetches from, or undefined. */
  heapOf(u: Unit): Heap | undefined {
    return u.order === ORDER_GATHER ? this.food.heap(u.grove - HEAP_ID) : undefined;
  }
  /** How many more loads there are on a heap for village v than Kin of it on their way there. */
  private heapLoads(h: Heap, v: number, but: Unit): number {
    let n = h.logs.length;
    for (const w of this.list) if (w !== but && w.village === v && w.job === JOB_PICK && w.grove === HEAP_ID + h.id && w.order === ORDER_GATHER) n--;
    return n;
  }

  /** A Kin with nothing to do fetches goods lying near one of its stores; false if there is nothing for it. */
  private fetchHeap(u: Unit, v: number, h: Heap): boolean {
    if ((this.badGroves.get(v * 16777216 + HEAP_ID + h.id) ?? 0) > this.tickNo || !this.food.heaps.includes(h)) return false;
    const st = this.nearStore(v, h.p), reach = unitsFromCm(FOOD.heapReachCm);
    if (!st || dist2(st.drop, h.p) > reach * reach || this.heapLoads(h, v, u) <= 0) return false;
    this.beginFood(u, false);
    u.self = 1;
    this.toHeap(u, h);
    return true;
  }

  /** To a heap for a load, whoever else is on the way (it is nearer); nothing it could take: done. */
  private toHeap(u: Unit, h: Heap): void {
    if (!h.logs.length) return this.orderDone(u);
    this.toLoad(u, HEAP_ID + h.id, h.p);
  }

  private toLoad(u: Unit, grove: number, p: readonly number[]): void {
    u.grove = grove;
    u.plant = 0;
    u.job = JOB_PICK;
    u.act = DO_NONE;
    u.acting = false;
    u.work = 0;
    u.stall = 0;
    u.running = true;
    this.toBeast(u, p);
  }

  // ---------------------------------------------------------------- the trade routes
  /**
   * Elliott: linked Storehouses of one tribe join by themselves. Routes come and go with their Storehouses; and, one now and then,
   * the way is laid out again when the land was changed.
   */
  private routeTick(): void {
    const F = this.food, land = this.landState();
    if (this.tickNo % 10 === 3 && this.routeKey !== `${this.buildings.layoutVersion}.${this.buildings.stateVersion}.${F.held.size}`) {
      this.routeKey = `${this.buildings.layoutVersion}.${this.buildings.stateVersion}.${F.held.size}`;
      const want = new Map<number, [Building, Building]>();
      for (const g of F.groves) {
        const a = this.holder(g.id), v = a ? this.villageOfSite(a) : -1;
        if (!a || !this.keeps(v, g.id)) continue;
        for (const id of g.links) {
          const b = id > g.id ? this.keeps(v, id) : undefined;
          if (b) want.set(linkKey(g.id, id), [a, b]);
        }
      }
      for (const [k, r] of F.routes) {
        const w = want.get(k);
        if (w && w[0].id === r.from && w[1].id === r.to) continue;
        F.routes.delete(k);
        F.links++;
        F.version++;
      }
      for (const [k, [a, b]] of want) if (!F.routes.has(k)) {
        F.routes.set(k, { id: k, village: this.villageOfSite(a), from: a.id, to: b.id, pts: [], at: [], wet: [], metres: 0, cut: true, seen: '' });
        F.links++;
        F.version++;
      }
    }
    let looked = false;
    for (const r of F.routes.values()) {
      if (!looked && r.seen !== land && (r.seen === '' || this.tickNo % TRADE.lookEvery === 0)) {
        looked = true;
        r.seen = land;
        if (r.cut || !this.wayOpen(r)) this.layRoute(r);
      }
      if (this.tickNo % 10 === 0) this.trailOf(r);
    }
    if (this.routesSeen !== F.version) {
      this.routesSeen = F.version;
      this.routesOf.clear();
      for (const r of F.routes.values()) if (!r.cut) for (const id of [r.from, r.to]) this.routesOf.set(id, (this.routesOf.get(id) ?? 0) + 1);
    }
  }
  private routeKey = '';
  private routesSeen = -1;

  /** The way between two Storehouses' doors: on foot where it can be, over the water where it must. */
  private layRoute(r: Route): void {
    const a = this.building(r.from)!, b = this.building(r.to)!;
    const way = this.paths.mixedWay(this.doorPoint(a, a.type), this.doorPoint(b, b.type), TRADE.waterCost);
    if (r.cut !== !way) { this.food.version++; this.food.links++; }
    r.cut = !way;
    if (!way) return;
    let pts = [this.info(a).door, ...this.wayPts(way), this.info(b).door];
    const wet = [false, ...way.map((p) => this.paths.afloat(p)), false];
    // (The grid's corners rounded off.)
    for (let n = 0; n < 3; n++) pts = pts.map((p, k): V => (k === 0 || k === pts.length - 1 ? p : onSphere([0, 1, 2].map((x) => (pts[k - 1][x] + 2 * p[x] + pts[k + 1][x]) >> 2))));
    const at = [0];
    for (let k = 1; k < pts.length; k++) at.push(at[k - 1] + isqrt(dist2(pts[k], pts[k - 1])));
    r.pts = pts;
    r.wet = wet;
    r.at = at;
    r.metres = Math.trunc(at[at.length - 1] / unitsFromCm(100));
    this.food.version++;
  }

  /** Whether a route's old way still is one. */
  private wayOpen(r: Route): boolean {
    const g = this.graph, ps = r.pts.map((p) => g.nearest(p, g.locate(p)));
    return ps.every((p, k) => k === 0 || k === ps.length - 1 || (r.wet[k] ? this.paths.afloat(p) || this.paths.isDry(p) : !this.paths.blocked[p] && !this.paths.afloat(p)));
  }

  /** Whether someone is out on the water in a trader's canoe: nobody can order, strike or push it. */
  afloat(u: Unit): boolean {
    return u.way !== null && u.wayWet;
  }

  /**
   * Each tick: the traders. One who lives at a Storehouse with a route carries a load from its door to the other one and one back,
   * all day long; over water in a small canoe. It keeps to the route: nobody needs to find it a way.
   */
  private tradeTick(): void {
    for (const u of this.list) {
      const r = u.way;
      if (!r) {
        const S = u.order === ORDER_WANDER && u.eve === EVE_INSIDE && (this.tickNo + u.id) % 10 === 0 ? this.staff.get(u.id) : undefined;
        if (!S?.route || u.hutId !== S.store || u.state !== ALIVE || this.homeTime(u) || this.unsafe(S.store)) continue;
        const to = this.food.routes.get(S.route);
        if (!to || to.cut || !this.safeWay(u.village, to.pts[0], to.pts[to.pts.length - 1])) continue;
        this.leaveLife(u);
        this.clearWork(u, false);
        u.order = ORDER_TRADE;
        u.self = 1;
        u.way = to;
        u.wayHome = S.store;
        u.wayOut = true;
        u.wayAt = to.from === S.store ? 0 : to.at[to.at.length - 1];
        u.wayStop = 0;
        u.carrying = true;
        u.basket = 1 + (this.food.grove(this.food.sourceOf(S.store))?.terrain ?? 0);
        continue;
      }
      if (u.order !== ORDER_TRADE || u.state !== ALIVE) {
        u.way = null;
        u.wayWet = false;
        continue;
      }
      // (Its route is no more, a Storehouse at one end having fallen: back to life, once ashore.)
      if (!u.wayWet && this.food.routes.get(r.id) !== r) {
        u.basket = 0;
        u.carrying = false;
        this.tradeDone(u);
        continue;
      }
      const long = r.at[r.at.length - 1], fwd = (u.wayHome === r.from) === u.wayOut;
      if (u.wayStop > 0) {
        u.speed = 0;
        u.action = IDLE;
        if (--u.wayStop > 0) continue;
        if (!u.wayOut) { this.tradeDone(u); continue; }
        u.wayOut = false;
        u.basket = 1 + (this.food.grove(this.food.sourceOf(u.wayHome === r.from ? r.to : r.from))?.terrain ?? 0);
        u.carrying = true;
        continue;
      }
      const step = unitsFromCm(u.wayWet ? TRADE.paddleCm : TRADE.walkCm);
      u.wayAt = Math.max(0, Math.min(long, u.wayAt + (fwd ? step : -step)));
      let k = 1;
      while (k < r.at.length - 1 && r.at[k] < u.wayAt) k++;
      const a = r.pts[k - 1], b = r.pts[k], leg = Math.max(1, r.at[k] - r.at[k - 1]), t = u.wayAt - r.at[k - 1];
      // (Those who come keep to one side, those who go to the other.)
      const on = onSphere([a[0] + Math.trunc(((b[0] - a[0]) * t) / leg), a[1] + Math.trunc(((b[1] - a[1]) * t) / leg), a[2] + Math.trunc(((b[2] - a[2]) * t) / leg)]);
      const h = scaleTo(tangent(fwd ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] : [a[0] - b[0], a[1] - b[1], a[2] - b[2]], on), Q), side = scaleTo(crossR(h, on), unitsFromCm(55));
      const p = onSphere([on[0] + side[0], on[1] + side[1], on[2] + side[2]]);
      u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
      u.point = this.graph.nearest(p, this.graph.locate(p));
      // (In the canoe from the last dry step to the first: a stretch with one end in the water is water too.)
      u.wayWet = r.wet[k] || r.wet[k - 1] || this.deep(u.p, u.point);
      if (len(h)) this.turnTowards(u, h);
      u.speed = step;
      u.running = false;
      u.action = u.wayWet ? IDLE : WALKING;
      if (u.wayAt !== (fwd ? long : 0)) continue;
      u.basket = 0;
      u.carrying = false;
      u.wayStop = TRADE.stopTicks;
      const T = this.trailOf(r);
      if (T) T.wear = Math.min(TRADE.trailMax, T.wear + TRADE.trailLoad);
    }
  }
  /** Back at its own door: in again. */
  private tradeDone(u: Unit): void {
    u.way = null;
    u.wayWet = false;
    this.goLife(u);
    this.goHome(u);
  }

  /** Elliott: sent home: to the nearest Spirit Circle of its tribe, idle from then on. */
  private sendHome(ids: readonly number[]): void {
    let k = 0;
    for (const id of ids) {
      const u = this.byId(id);
      if (!u || u.state !== ALIVE || u.type !== KIN || u.role === ROLE_WANDERER || u.vessel) continue;
      const c = this.circleCentreOf(u.village) ?? this.villagePos(u.village), to = this.spotNear(c, 8 + (k++ % 24), 150);
      if (isWarrior(u)) { this.startMove(u, to); this.seek(u, to); continue; }
      this.clearWork(u, true);
      this.stopAct(u);
      this.leaveLife(u);
      this.setTarget(u, to);
      u.order = ORDER_TASK;
      u.self = 0;
      u.walking = true;
      u.running = true;
      this.seek(u, to);
    }
  }

  /** Each tick: old heaps go, and routes that lost an end. */
  private goodsTick(): void {
    const F = this.food;
    this.trailTick();
    for (let k = F.heaps.length - 1; k >= 0; k--) {
      const h = F.heaps[k];
      for (let n = h.logs.length - 1; n >= 0; n--) if (!this.woods.ground.some((g) => g.id === h.logs[n])) h.logs.splice(n, 1);
      const gone = this.tickNo >= h.until || k < F.heaps.length - FOOD.heaps || this.deep(h.p, h.point);
      if (!gone && h.logs.length) continue;
      for (const id of h.logs) if (!this.woods.ground.find((g) => g.id === id)!.claim && this.woods.pickUp(id) >= 0) this.woods.lostWood++;
      F.heaps.splice(k, 1);
      F.version++;
    }
    this.routeTick();
    // Step 254: a source whose building is gone is free again.
    for (const [s, id] of F.held) {
      const b = this.building(id);
      if (b && b.state !== DESTROYED) continue;
      F.held.delete(s);
      F.links++;
      F.version++;
    }
  }

  /** Each tick: one on its way to a heap, or taking a log there. */
  private loadTick(u: Unit): void {
    const h = this.heapOf(u);
    if (!h) return this.orderDone(u);
    if (!u.acting) {
      if (u.stall === 0) { u.stallP[0] = u.p[0]; u.stallP[1] = u.p[1]; u.stallP[2] = u.p[2]; }
      if (++u.stall < BUILD.stuckTicks) return;
      const moved = dist2(u.p, u.stallP) >= unitsFromCm(200) * unitsFromCm(200);
      u.stall = 0;
      if (moved) return;
      // Something in the way (a building that went up on its path): it looks for a way from here, once.
      if (!u.plant) {
        u.plant = 1;
        return this.seek(u, u.target);
      }
      this.badGroves.set(u.village * 16777216 + u.grove, this.tickNo + BUILD.badTreeTicks);
      return this.orderDone(u);
    }
    if (++u.work < FOOD.heapPick) return;
    const pile = this.nearStore(u.village, u.p);
    const id = pile ? h.logs.find((x) => !this.woods.ground.find((g) => g.id === x)?.claim) : undefined;
    if (!pile || id === undefined) return this.orderDone(u);
    h.logs.splice(h.logs.indexOf(id), 1);
    const s = this.woods.pickUp(id);
    if (s < 0) return this.orderDone(u);
    this.carryLog(u, pile, s);
  }

  private carryLog(u: Unit, st: Store, species: number): void {
    this.carryHome(u, st);
    u.log = species + 1;
  }

  /** Step 12b: whether a log can be got for site b: a free one on village v's woodpile, a loose one, or a tree near it. */
  canSupply(v: number, b: Building): boolean {
    if (this.pileFree(v) > 0) return true;
    const c = this.info(b).c;
    return !!this.looseLog(c, unitsFromCm(BUILD.looseLogCm)) || this.siteTree(b) >= 0;
  }

  /**
   * Step 12b: the tree to chop for site b: the nearest with room (within chopForSiteCm by the grid search, else the
   * nearest anywhere). Looked up again after treeEvery ticks, or when the one found has no room left.
   */
  private siteTree(b: Building): number {
    const k = this.treeCache.get(b.id);
    if (k && this.tickNo - k[0] < BUILD.treeEvery && (k[1] < 0 || this.woods.room(k[1]))) return k[1];
    const c = this.info(b).c;
    let t = this.treeFor(c, unitsFromCm(BUILD.chopForSiteCm));
    if (t < 0) {
      const W = this.woods;
      const P = W.trees.pos;
      let bd = Infinity;
      for (let n = 0; n < W.count; n++) {
        if (W.cleared[n] || !W.hasWork(n) || !W.room(n) || this.badTree(n)) continue;
        const x = P[n * 3] - c[0], y = P[n * 3 + 1] - c[1], z = P[n * 3 + 2] - c[2];
        const d = x * x + y * y + z * z;
        if (d < bd) {
          bd = d;
          t = n;
        }
      }
    }
    this.treeCache.set(b.id, [this.tickNo, t]);
    return t;
  }
  private readonly treeCache = new Map<number, [number, number]>();

  /** Step 12b: out of village life (or a finished order) onto a job of its own for site b (a builder or a carrier). */
  private takeJob(u: Unit, b: Building, carrier: boolean): void {
    u.self = 1;
    if (!carrier) return; // sendBuilders takes it from here
    this.clearWork(u, false);
    this.stopAct(u);
    this.leaveLife(u);
    u.order = ORDER_BUILD;
    u.site = b.id;
    u.carrier = 1;
    u.running = true;
  }

  /** Units (Kin) with each Chop job, carrying, moving, idle: for the interface (only the ids in only, when given). */
  workCounts(village: number, only?: ReadonlySet<number>, out: WorkCounts = { chopping: 0, gathering: 0, carrying: 0, moving: 0, idle: 0, building: 0, training: 0, total: 0 }): WorkCounts {
    const c = out;
    c.chopping = c.carrying = c.moving = c.idle = c.total = c.building = c.training = c.gathering = 0;
    for (const u of this.list) {
      if (u.village !== village || u.type !== KIN || u.state !== ALIVE || isWarrior(u) || u.role === ROLE_WANDERER) continue;
      if (only && !only.has(u.id)) continue;
      c.total++;
      if (u.order === ORDER_GATHER || u.order === ORDER_TRADE || (this.staff.has(u.id) && u.order === ORDER_WANDER)) c.gathering++;
      else if (u.craft) c.building++;
      else if (u.log) c.carrying++;
      else if (u.order === ORDER_BUILD || u.order === ORDER_HAUL) c.building++;
      else if (u.order === ORDER_CHOP) c.chopping++;
      else if (u.order === ORDER_MOVE || u.order === ORDER_TASK) c.moving++;
      else if (u.order === ORDER_TRAIN) c.training++;
      // Step 12b: idle means no job and no order (village life, or nothing at all).
      else if (u.order === ORDER_WANDER || u.order === ORDER_NONE) c.idle++;
    }
    return c;
  }

  // ---------------------------------------------------------------- step 10b: training, warrior orders, dummies
  /** Lodge lines by lodge id (in the order they were first used). */
  readonly lodgeQ = new Map<number, LodgeQueue>();
  /** Practice dummies (debug), and blows on their way to them (a fireball in the air). */
  readonly dummies: Dummy[] = [];
  private readonly hitsDue: { d: number; at: number; kind: number }[] = [];
  private nextDummy = 1;
  private readonly props: ObstacleMap;
  /** A lodge's door, the way out of it, its yard and (Shieldbearers) its training posts, by building id. */
  private readonly lodgeSpots = new Map<number, { door: V; inPt: V; out: V; side: V; yard: V; posts: V[]; }>();
  /** Per village: Kin (not trained) and warriors of each kind (index ROLE_*), counted every housing pass. */
  readonly kinPop: number[] = [];
  readonly warPop: number[][] = [];

  /** The warrior a finished lodge trains (ROLE_*). */
  static lodgeRole(type: number): number {
    return type - LODGE_SHIELD + ROLE_SHIELD;
  }

  /** A lodge that can train: finished and standing. */
  lodgeReady(b: Building): boolean {
    return isLodge(b.type) && b.progress >= PROGRESS_FULL && b.state !== DESTROYED && b.fromSize < 0;
  }

  /** Step 10b: a lodge's line (empty if none). */
  queueOf(lodge: number): LodgeQueue | undefined {
    return this.lodgeQ.get(lodge);
  }

  private makeQueue(lodge: number): LodgeQueue {
    let q = this.lodgeQ.get(lodge);
    if (!q) {
      q = { lodge, ids: [], need: 0, got: 0, off: false, rally: null, made: 0, repeat: false };
      this.lodgeQ.set(lodge, q);
    }
    return q;
  }

  /** A lodge's door (where Kin go in, on the plot's edge), its yard and training posts. */
  lodgePlaces(b: Building): { door: V; inPt: V; out: V; side: V; yard: V; posts: V[]; } {
    let s = this.lodgeSpots.get(b.id);
    if (s) return s;
    const f = this.siteFrame(b);
    const d0 = this.info(b).door;
    const k = Math.max(0, Math.min(3, b.type - LODGE_SHIELD));
    const out = scaleTo(tangent(f.z, d0), Q), side = scaleTo(tangent(f.x, d0), Q);
    const at = (p: readonly number[], a: number, c: number): V => this.offset(p, [side, out], unitsFromCm(a), unitsFromCm(c));
    const door = at(d0, WAR.doorXCm[k], 0);
    s = {
      door, inPt: at(door, 0, -150), out, side,
      // The yard: in front and to the left of the door (the line runs straight out from the door).
      yard: at(d0, -520, 380),
      posts: [Units.local(f, 245, -200), Units.local(f, 250, 160)],
    };
    this.lodgeSpots.set(b.id, s);
    return s;
  }

  /** The walkable grid point nearest p (its own, or the nearest within three rings), for a search's goal. */
  private openPoint(p: readonly number[]): number {
    const g = this.graph, B = this.paths.blocked;
    const start = this.pointOf(p);
    if (!B[start]) return start;
    let ring = [start];
    const seen = new Set(ring);
    for (let r = 0; r < 3; r++) {
      let best = -1, bd = Infinity;
      const next: number[] = [];
      for (const a of ring)
        for (let n = g.nStart[a]; n < g.nStart[a + 1]; n++) {
          const nb = g.nList[n];
          if (seen.has(nb)) continue;
          seen.add(nb);
          next.push(nb);
          const d = g.d2(nb, p);
          if (!B[nb] && (d < bd || (d === bd && nb < best))) {
            bd = d;
            best = nb;
          }
        }
      if (best >= 0) return best;
      ring = next;
    }
    return start;
  }

  /** The k-th waiting place in a lodge's line (0 next to the door), round the lodge's walls (13a-fix), and the place it faces. */
  private lineSpot(b: Building, k: number): { at: V; face: V } {
    const f = this.siteFrame(b);
    const s = ringSpot(this.plotHalfCm(b, f), (b.facing & 1) === 1, WAR.doorXCm[Math.max(0, Math.min(3, b.type - LODGE_SHIELD))], k);
    return { at: Units.local(f, s.x, s.z), face: Units.local(f, s.fx, s.fz) };
  }

  /** 13a-fix: half the width of a lodge's (square) plot in the grid's axes (cm), from its cells' corners. */
  private plotHalfCm(b: Building, f: { c: V; x: V; z: V }): number {
    let h = this.plotHalf.get(b.id);
    if (h !== undefined) return h;
    const g = this.graph;
    let far = 0;
    for (let k = 0; k < b.cells.length; k += 2)
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const id = g.at(b.face, b.cells[k] + di, b.cells[k + 1] + dj);
        const d = [g.pos[id * 3] - f.c[0], g.pos[id * 3 + 1] - f.c[1], g.pos[id * 3 + 2] - f.c[2]];
        far = Math.max(far, Math.abs(Math.trunc(dot(d, f.x) / Q)), Math.abs(Math.trunc(dot(d, f.z) / Q)));
      }
    // A diagonal plot's corner is on the lodge's axes, sqrt 2 times its half-width out.
    if (b.facing & 1) far = Math.trunc((far * 724) / 1024);
    h = Math.trunc((far * PLANET_RADIUS_M * 100) / R);
    this.plotHalf.set(b.id, h);
    return h;
  }
  private readonly plotHalf = new Map<number, number>();

  /** A free place round c: the n-th of a hex pattern (spacing cm), skipping blocked ones. */
  private spotNear(c: V, n: number, spacingCm: number): V {
    const slots = Units.hexSlots(n + 24, unitsFromCm(spacingCm));
    const e = this.basis(c);
    let start = this.pointOf(c);
    for (let k = n; k < slots.length; k++) {
      const q = this.offset(c, e, slots[k][0], slots[k][1]);
      const pt = this.graph.nearest(q, start);
      start = pt;
      if (this.free(q, pt, unitsFromCm(10))) return q;
    }
    return c;
  }

  /** Out of any warrior order or stance (and, for a Kin, out of a lodge's line). */
  private leaveWar(u: Unit): void {
    u.dummy = 0;
    u.patrol = null;
    // Step 11a: moving a chanting Truthsinger interrupts the chant (its cooldown starts); out of any fight.
    if (u.chant && u.role === ROLE_SINGER) u.chantCool = this.tickNo + COMBAT.chantCool;
    u.chantOn = false;
    u.foeU = u.foeB = u.fireB = 0;
    u.errand = ERRAND_FIRE;
    u.bolt = 0;
    u.scout = false;
    this.endLookout(u);
    u.backB = 0;
    u.guardSlot = -1;
    u.auto = false;
    u.chant = false;
    u.drill = DRILL_NONE;
    u.hold = false;
    u.inside = false;
    u.storm = 0;
    if (!isWarrior(u)) u.lodge = 0;
  }

  private endLookout(u: Unit): void {
    u.lookout = false;
    u.lookT = 0;
    u.noticed = 0;
  }

  /** A warrior's place when idle. */
  private setPost(u: Unit, p: readonly number[]): void {
    u.post[0] = p[0]; u.post[1] = p[1]; u.post[2] = p[2];
  }

  /** Top speed on an order: every unit 3.3 m/s (step 38), a sneaking Shade 1.8 m/s; walking somewhere 1.39 m/s; village life 0.87 m/s (14a). */
  private topSpeed(u: Unit): number {
    const v = this.baseSpeed(u);
    let f = u.swiftT > this.tickNo ? Math.trunc((v * LAND.swift.speedPct) / 100) : v;
    if (this.tremors.length && this.onTremor(u)) f = Math.trunc((f * LAND.mountain.slowPct) / 100);
    // Step 59: the sick walk slower.
    return u.sickT > this.tickNo ? Math.trunc((f * LAND.sick.slowPct) / 100) : f;
  }

  /** Step 136: the ground bucking under a Fire Mountain, from the start of its cast until it stops erupting: where, how
   * far, whose. Worked out afresh each tick from the casters and the mountains. */
  private readonly tremors: { at: readonly number[]; r2: number; village: number }[] = [];
  private tremorTick(): void {
    this.tremors.length = 0;
    const r = unitsFromCm(LAND.mountain.slowCm), r2 = r * r;
    for (const u of this.list)
      if (u.type === CALLER && u.state === ALIVE && u.order === ORDER_CAST && u.spell === SPELL_MOUNTAIN && u.castTick >= 0) this.tremors.push({ at: u.castAt, r2, village: u.village });
    for (const e of this.spells.eruptions) if (e.until < 0 || this.tickNo < e.until) this.tremors.push({ at: e.at, r2, village: e.village });
  }
  private onTremor(u: Unit): boolean {
    for (const t of this.tremors) if (dist2(u.p, t.at) < t.r2 && !this.isCasterOf(u, t.village)) return true;
    return false;
  }

  /** Step 136: whom a Fire Mountain's lava bomb is aimed at: one of its enemies out in the open within r of `at` (by
   * the seed), and where they will be when it lands. Null: no one there. */
  private bombAim(at: readonly number[], r: number, village: number, seed: number, fly: number): V | null {
    const foes = this.list.filter((u) => u.village !== village && u.role !== ROLE_WANDERER && !u.phantomT && !u.vessel && (u.state === ALIVE || u.state === DOWN) && !u.inside && u.eve !== EVE_INSIDE && dist2(u.p, at) <= r * r);
    if (!foes.length) return null;
    const u = foes[seed % foes.length];
    if (u.state !== ALIVE || u.speed <= 0) return [u.p[0], u.p[1], u.p[2]];
    return onSphere([u.p[0] + Math.trunc((u.h[0] * u.speed * fly) / Q), u.p[1] + Math.trunc((u.h[1] * u.speed * fly) / Q), u.p[2] + Math.trunc((u.h[2] * u.speed * fly) / Q)]);
  }

  private baseSpeed(u: Unit): number {
    if (u.sneak) return UNIT_RULES.sneak;
    // 14e: the Spiritcaller walks everywhere at the Kin's jog.
    // Step 64: blessed at the Hall, faster.
    if (u.type === CALLER) return isBlessed(this.hall, u.village, u.id) ? Math.trunc((UNIT_RULES.callerWalk * HALL_RULES.speedPct) / 100) : UNIT_RULES.callerWalk;
    if (!u.running) return u.order === ORDER_WANDER ? Math.trunc((u.strollSpeed * UNIT_RULES.leisureMm) / 139) : u.strollSpeed;
    // Step 11a: a disguised Shade moves at Kin speed.
    return isWarrior(u) && u.disguisedAs < 0 ? UNIT_RULES.warWalk : UNIT_RULES.walk;
  }

  /** Reach of a warrior's attack (units). */
  private reach(u: Unit): number {
    return unitsFromCm(WAR.rangeCm[u.role - ROLE_SHIELD]);
  }

  private dummyById(id: number): Dummy | undefined {
    for (const d of this.dummies) if (d.id === id) return d;
    return undefined;
  }

  /** The nearest dummy within r of p (ties by id), or undefined. */
  private nearestDummy(p: readonly number[], r: number): Dummy | undefined {
    let best: Dummy | undefined, bd = r * r;
    for (const d of this.dummies) {
      const d2v = dist2(p, d.p);
      if (d2v <= bd && (!best || d2v < bd || d.id < best.id)) {
        bd = d2v;
        best = d;
      }
    }
    return best;
  }

  /** Dummies block walking (redone when they change). */
  private refreshDummies(): void {
    this.props.clear();
    for (const d of this.dummies) this.props.add(d.p, unitsFromCm(d.kind === DUMMY_KIN ? WAR.kinDummyCm : WAR.dummyCm), d.point);
  }

  /** The warriors among some ids (alive, of any village). */
  /** Step 14d: a finished, standing Watch Tower (step 277: or Storehouse, for its tower). */
  towerReady(b: Building): boolean {
    return isManned(b.type) && b.progress >= PROGRESS_FULL && b.state !== DESTROYED;
  }

  /** Step 277: the platform whoever keeps watch stands on: its middle, and how high it is over the plot (cm). */
  platform(b: Building): { c: V; deckCm: number } {
    if (b.type !== STOREHOUSE) return { c: this.info(b).c, deckCm: WAR.towerDeckCm };
    const { x, z, pct } = this.storeTower(b), k = this.storeScale(b);
    return { c: Units.local(this.siteFrame(b), Math.trunc((x * k) / 1000), Math.trunc((z * k) / 1000)), deckCm: Math.trunc((WAR.towerDeckCm * pct) / 100) };
  }

  private storeTower(b: Building): { x: number; z: number; pct: number } {
    return this.food.grove(this.food.sourceOf(b.id))?.kind === FISHING ? STORE_TOWER.fish : STORE_TOWER.court;
  }

  /** How large a Storehouse is drawn on its plot (thousandths; hutFrame.ts lodgeScale). */
  private storeScale(b: Building): number {
    return Math.max(750, Math.min(1150, Math.trunc((this.info(b).half * 1000) / unitsFromCm(STORE_HALF_CM))));
  }

  /**
   * Step 277: where people climb up: a Watch Tower's door, or beside the plot next to a Storehouse's tower (the side, else
   * behind it), dry and with a way there from the Storehouse's door; else that door.
   */
  towerFoot(b: Building): V {
    const s = this.info(b);
    if (b.type !== STOREHOUSE) return s.door;
    const land = this.paths.reachFrom(this.pointOf(s.door)), f = this.siteFrame(b), t = this.storeTower(b), k = this.storeScale(b);
    const out = Math.trunc((STORE_HALF_CM * k) / 1000) + 110, x = Math.trunc((t.x * k) / 1000), z = Math.trunc((t.z * k) / 1000);
    for (const [a, c] of [[out, z], [out, z >> 1], [x, -out], [out, 0]]) {
      const p = Units.local(f, a, c), point = this.pointOf(p);
      if (land[point] === 1 && this.free(p, point, unitsFromCm(10))) return p;
    }
    return s.door;
  }

  /** Step 241: which kind someone counts as for a Watch Tower: 1-4 the warriors, 0 the Spiritcaller, -1 nobody it takes. */
  towerKind(u: Unit): number {
    return u.type === CALLER ? 0 : isWarrior(u) ? u.role : -1;
  }

  /** Step 241: who is up on a Watch Tower, and who is on the way to it. */
  towerFolk(tower: number): Unit[] {
    return tower > 0 ? this.list.filter((u) => u.tower === tower && u.state === ALIVE) : [];
  }

  /** Step 241: those of a kind that a Watch Tower may call: not in a fight, a home, a lodge, a vessel, or on a tower already. */
  towerAble(b: Building, role: number): Unit[] {
    const v = this.villageOfSite(b);
    return this.list.filter((u) => u.village === v && u.state === ALIVE && this.towerKind(u) === role && !u.tower && !u.onTower && !u.inside && !u.vessel && !u.phantomT && !u.listen && !u.foeU && !u.foeB && !u.fireB && !this.casting(u));
  }

  /**
   * Step 241 (Elliott): whom a Watch Tower calls: the nearest idle one of the kind that can walk there; with none idle the
   * nearest busy one (as a lodge does with Kin). A Shade in disguise or on its Lookout is busy.
   */
  towerPick(b: Building, role: number): Unit | null {
    const able = this.towerAble(b, role);
    if (!able.length) return null;
    const door = this.towerFoot(b), land = this.paths.reachFrom(this.pointOf(door));
    const busy = (u: Unit): number => (u.order !== ORDER_NONE || u.board || u.lookout || u.chantOn || u.disguisedAs >= 0 ? 1 : 0);
    return able.filter((u) => land[u.point] === 1).sort((a, z) => busy(a) - busy(z) || dist2(a.p, door) - dist2(z.p, door) || a.id - z.id)[0] ?? null;
  }

  /** Step 54: the Spiritcaller on her way up a Watch Tower. */
  private herToTower(her: Unit, tower: number, door: V): void {
    this.clearWork(her, true);
    this.stopAct(her);
    if (her.order === ORDER_CAST) this.endCast(her);
    her.foeU = 0;
    her.foeB = 0;
    her.order = ORDER_GUARD;
    her.guard[0] = door[0]; her.guard[1] = door[1]; her.guard[2] = door[2];
    her.tower = tower;
    her.walking = false;
  }

  /** Step 241: down from a Watch Tower to a place at its foot, or no longer on the way to it; then idle. A fight goes on. */
  private leaveTower(u: Unit): void {
    const up = u.onTower, door: V = [u.guard[0], u.guard[1], u.guard[2]];
    if (this.towerFight(u)) return this.offTower(u);
    this.offTower(u);
    this.formationMove([u], up ? this.spotNear(door, 3, 130) : [u.p[0], u.p[1], u.p[2]], false, ORDER_MOVE);
  }

  private warriorsOf(ids: readonly number[]): Unit[] {
    return ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && isWarrior(u));
  }

  private warCommand(cmd: UnitCommand): void {
    switch (cmd.kind) {
      case 'trainAt': {
        const b = this.building(cmd.lodge);
        if (!b || !this.lodgeReady(b)) return;
        this.enqueue(b, cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u));
        break;
      }
      case 'trainCall': {
        const b = this.building(cmd.lodge);
        if (!b || !this.lodgeReady(b)) return;
        const v = this.villageOfSite(b);
        const door = this.lodgePlaces(b).door;
        // The nearest idle Kin; with none idle, the nearest working one (13a-fix: its job ends, a carried log is
        // dropped where it stands). Never one already in a lodge's line.
        const free = this.list.filter((u) => u.village === v && this.trainable(u) && u.order !== ORDER_TRAIN && u.order !== ORDER_STAY && !this.booked(u));
        const idle = free.filter((u) => !u.log && (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.moveIn);
        const near = (a: Unit, z: Unit): number => dist2(a.p, door) - dist2(z.p, door) || a.id - z.id;
        idle.sort(near);
        // Step 102 (+5): more asked for than are idle: working ones make up the number.
        const count = Math.max(1, cmd.count ?? 1);
        const pick = idle.length >= count ? idle : [...idle, ...free.filter((u) => !idle.includes(u)).sort(near)];
        this.enqueue(b, pick.slice(0, count));
        break;
      }
      case 'repeatTrain': {
        const b = this.building(cmd.lodge);
        if (b && this.lodgeReady(b)) this.makeQueue(cmd.lodge).repeat = cmd.on;
        break;
      }
      case 'lodgeMana': {
        const b = this.building(cmd.lodge);
        if (b && this.lodgeReady(b)) this.makeQueue(cmd.lodge).off = !cmd.on;
        break;
      }
      case 'cancelTrain': {
        const q = this.lodgeQ.get(cmd.lodge);
        if (!q || !q.ids.length) return;
        let id = cmd.id ?? 0;
        if (!id) id = q.ids[q.ids.length - 1];
        const k = q.ids.indexOf(id);
        if (k < 0) return;
        const u = this.byId(id);
        q.ids.splice(k, 1);
        if (k === 0) q.got = q.need = 0;
        if (u && u.order === ORDER_TRAIN) {
          // Back to village life (the one inside steps out of the door as a Kin again).
          u.inside = false;
          u.lodge = 0;
          u.order = ORDER_NONE;
          this.goLife(u);
        }
        break;
      }
      case 'rally': {
        const b = this.building(cmd.lodge);
        if (!b || !isLodge(b.type)) return;
        this.makeQueue(cmd.lodge).rally = cmd.target ? onSphere(cmd.target) : null;
        break;
      }
      case 'attack': {
        // Step 11a: an enemy unit or building.
        if (cmd.unit || cmd.building) {
          this.attackOrder(cmd.ids, cmd.unit ?? 0, cmd.building ?? 0);
          break;
        }
        const d = this.dummyById(cmd.dummy ?? 0);
        if (!d) return;
        for (const u of this.warriorsOf(cmd.ids)) {
          this.warOrder(u, ORDER_ATTACK);
          u.dummy = d.id;
        }
        break;
      }
      case 'attackMove': {
        const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE);
        if (us.length) this.formationMove(us, onSphere(cmd.target), false, ORDER_AMOVE);
        break;
      }
      case 'patrol': {
        const us = this.warriorsOf(cmd.ids).filter((u) => !u.vessel);
        if (!us.length) return;
        const from = us.map((u): V => [u.p[0], u.p[1], u.p[2]]);
        this.formationMove(us, onSphere(cmd.target), false, ORDER_AMOVE);
        us.forEach((u, k) => (u.patrol = from[k]));
        break;
      }
      case 'guard': {
        const t = onSphere(cmd.target);
        const us = this.warriorsOf(cmd.ids);
        if (cmd.her) {
          this.guardHer(us);
          break;
        }
        // Each guards its own place round the spot (a loose cluster).
        us.sort((a, b) => dist2(a.p, t) - dist2(b.p, t) || a.id - b.id);
        us.forEach((u, k) => {
          this.warOrder(u, ORDER_GUARD);
          const g = this.spotNear(t, k, 130);
          u.guard[0] = g[0]; u.guard[1] = g[1]; u.guard[2] = g[2];
          this.setPost(u, g);
        });
        break;
      }
      case 'postTower': {
        const b = this.building(cmd.tower);
        if (!b || !this.towerReady(b)) return;
        const door = this.towerFoot(b);
        const us = this.warriorsOf(cmd.ids);
        us.sort((a, z) => dist2(a.p, door) - dist2(z.p, door) || a.id - z.id);
        // Step 54 (Elliott): a Spiritcaller of the tower's village climbs in (first; whoever was up comes down to its foot).
        const her = cmd.ids.map((id) => this.byId(id)).find((u): u is Unit => !!u && u.type === CALLER && u.state === ALIVE && u.village === this.villageOfSite(b) && !u.vessel && !u.phantomT);
        if (her) {
          for (const w of this.list)
            if (w.tower === b.id && w !== her) {
              w.tower = 0;
              w.onTower = false;
              const g = this.spotNear(door, 1, 130);
              w.guard[0] = g[0]; w.guard[1] = g[1]; w.guard[2] = g[2];
              this.setPost(w, g);
            }
          for (const o of this.list) if (o !== her && o.type === CALLER && o.tower === b.id) o.tower = 0;
          this.herToTower(her, b.id, door);
        }
        const manned = !!her || this.list.some((w) => w.tower === b.id && w.state === ALIVE && (w.order === ORDER_GUARD || this.towerFight(w)) && !us.includes(w));
        us.forEach((u, k) => {
          this.warOrder(u, ORDER_GUARD);
          const up = k === 0 && !manned;
          const g = up ? door : this.spotNear(door, k, 130);
          u.guard[0] = g[0]; u.guard[1] = g[1]; u.guard[2] = g[2];
          u.tower = up ? b.id : 0;
          this.setPost(u, g);
        });
        break;
      }
      case 'towerCall': {
        const b = this.building(cmd.tower);
        if (!b || !this.towerReady(b) || this.towerFolk(b.id).some((w) => this.towerKind(w) === cmd.role)) return;
        const u = this.towerPick(b, cmd.role);
        if (!u) return;
        for (const w of this.towerFolk(b.id)) if (!w.onTower) this.leaveTower(w);
        const door = this.towerFoot(b);
        if (u.type === CALLER) {
          this.herToTower(u, b.id, door);
          break;
        }
        this.warOrder(u, ORDER_GUARD);
        u.guard[0] = door[0]; u.guard[1] = door[1]; u.guard[2] = door[2];
        u.tower = b.id;
        this.setPost(u, door);
        break;
      }
      case 'towerOut':
        for (const w of this.towerFolk(cmd.tower)) if (!this.casting(w)) this.leaveTower(w); // (step 186: not before her spell is away)
        break;
      case 'holdGround':
        for (const u of this.warriorsOf(cmd.ids)) {
          this.warOrder(u, ORDER_NONE);
          u.hold = cmd.on;
          u.walking = false;
          this.setTarget(u, u.p);
          this.setPost(u, u.p);
        }
        break;
      case 'sneak':
        for (const u of this.warriorsOf(cmd.ids)) if (u.role === ROLE_SHADE) u.sneak = cmd.on;
        break;
      case 'lookout':
        for (const u of this.warriorsOf(cmd.ids)) {
          if (u.role !== ROLE_SHADE || u.listen || u.lookout === cmd.on) continue;
          this.warOrder(u, ORDER_NONE);
          this.setTarget(u, u.p);
          this.setPost(u, u.p);
          u.lookout = u.hold = cmd.on;
        }
        break;
      case 'autoScout':
        for (const u of this.warriorsOf(cmd.ids)) {
          if (u.role !== ROLE_SHADE || u.listen || u.scout === cmd.on) continue;
          this.formationMove([u], [u.p[0], u.p[1], u.p[2]], false, ORDER_MOVE);
          u.sneak = false;
          if (cmd.on) this.beginScout(u);
        }
        break;
      case 'mark': {
        const foe = this.byId(cmd.unit);
        if (!foe || !this.fightable(foe)) return;
        const u = this.warriorsOf(cmd.ids).filter((w) => w.role === ROLE_SHADE && !w.listen && this.hostile(w, foe)).sort((a, b) => dist2(a.p, foe.p) - dist2(b.p, foe.p) || a.id - b.id)[0];
        if (!u) return;
        // From where it stands if it can (a Lookout stays hidden).
        if (this.canMark(u, foe)) this.placeMark(u, foe);
        else this.errand(u, ERRAND_MARK, foe.id);
        break;
      }
      case 'steal': {
        const b = this.building(cmd.building);
        if (!b) return;
        for (const u of this.warriorsOf(cmd.ids)) if (u.role === ROLE_SHADE && u.disguisedAs >= 0 && !u.listen && this.stealable(u, b)) this.errand(u, ERRAND_STEAL, b.id);
        break;
      }
      case 'placeDummy': {
        if (this.dummies.length >= WAR.dummiesMax) return;
        const p = onSphere(cmd.target);
        const point = this.pointOf(p);
        if (this.deep(p, point)) return;
        this.dummies.push({ id: this.nextDummy++, kind: cmd.dummy === DUMMY_KIN ? DUMMY_KIN : DUMMY_STRAW, p, point, hit: -1, hitKind: 0, char: 0, sitUntil: -1 });
        this.refreshDummies();
        break;
      }
      case 'clearDummies':
        this.dummies.length = 0;
        this.hitsDue.length = 0;
        this.refreshDummies();
        break;
    }
  }

  /** Step 152: warriors guard their Spiritcaller: each takes a free place in rings round her, the nearest first. */
  private guardHer(us: Unit[]): void {
    const her = us.length ? this.callerOf(us[0].village) : undefined;
    if (!her) return;
    us = us.filter((u) => u.village === her.village && !u.vessel);
    us.sort((a, b) => dist2(a.p, her.p) - dist2(b.p, her.p) || a.id - b.id);
    const taken = new Set<number>();
    for (const w of this.list) if (w.guardSlot >= 0 && w.village === her.village && w.state === ALIVE && !us.includes(w)) taken.add(w.guardSlot);
    let k = 0;
    for (const u of us) {
      while (taken.has(k)) k++;
      this.warOrder(u, ORDER_GUARD);
      u.guardSlot = k++;
      this.guardSpot(u, her, true);
    }
  }

  /** A village's living Spiritcaller, or undefined. */
  private callerOf(v: number): Unit | undefined {
    return this.list.find((c) => c.type === CALLER && c.village === v && c.state === ALIVE && !c.phantomT);
  }

  private guardRing: [number, number][] = [];
  /** Step 152: a guard's spot goes with her (once she is guardStepCm from where it was worked out). While she is
   *  fallen or aboard a vessel it stays where it was. */
  private guardSpot(u: Unit, her: Unit | undefined, first = false): void {
    if (!her || her.vessel) return;
    // (The middle place is hers.)
    while (this.guardRing.length <= u.guardSlot + 1) this.guardRing = Units.hexSlots(this.guardRing.length + 40, unitsFromCm(WAR.guardHerCm));
    const [a, b] = this.guardRing[u.guardSlot + 1];
    const g = this.offset(her.p, this.basis(her.p), a, b), pt = this.pointOf(g, her.point);
    const step = unitsFromCm(WAR.guardStepCm);
    if (!first && dist2(g, u.guard) < step * step) return;
    const s = this.free(g, pt, unitsFromCm(10)) && !this.deep(g, pt) ? g : her.p;
    u.guard[0] = s[0]; u.guard[1] = s[1]; u.guard[2] = s[2];
    this.setPost(u, s);
  }

  /** A Kin that can go and train (not a warrior, not the Spiritcaller). */
  /**
   * Step 212: making a canoe or a balloon, or on the way to climb into one: it stands there without an order, so the
   * lodges, new buildings and fires took it for an idle Kin and called it away, and its vessel was never made.
   */
  private booked(u: Unit): boolean {
    return u.craft !== 0 || u.board !== 0;
  }

  private trainable(u: Unit): boolean {
    return u.type === KIN && u.role === ROLE_KIN && u.state === ALIVE;
  }

  /** Kin join a lodge's line (nearest the door first); past WAR.queueMax they are refused. Returns how many joined. */
  private enqueue(b: Building, us: Unit[]): number {
    const q = this.makeQueue(b.id);
    const v = this.villageOfSite(b);
    const door = this.lodgePlaces(b).door;
    const list = us.filter((u) => this.trainable(u) && u.village === v && !(u.order === ORDER_TRAIN && u.lodge === b.id));
    list.sort((a, z) => dist2(a.p, door) - dist2(z.p, door) || a.id - z.id);
    let n = 0;
    for (const u of list) {
      if (q.ids.length >= queueMaxOf(b.type - LODGE_SHIELD)) break;
      this.clearWork(u, true);
      this.stopAct(u);
      this.leaveLife(u);
      this.leaveWar(u);
      u.moveIn = 0;
      u.self = 0;
      // (Step 152: called away and back within one tick it still has its old place; two would send it to and fro for good.)
      const old = q.ids.indexOf(u.id);
      if (old >= 0) {
        q.ids.splice(old, 1);
        if (old === 0) q.got = q.need = 0;
      }
      u.order = ORDER_TRAIN;
      u.lodge = b.id;
      q.ids.push(u.id);
      this.lineTarget(u, b, q.ids.length - 1);
      n++;
    }
    return n;
  }

  /** Where a Kin stands in a lodge's line (k: its place; 0 goes to the door), facing the door. */
  private lineTarget(u: Unit, b: Building, k: number): void {
    const P = this.lodgePlaces(b);
    const w = k === 0 ? null : this.lineSpot(b, k - 1);
    const spot = w ? w.at : P.door;
    const look = w ? w.face : P.inPt;
    u.face[0] = look[0]; u.face[1] = look[1]; u.face[2] = look[2];
    const here = dist2(u.p, spot);
    // The same place: walking there, or close enough (one that stopped short, blocked, finds a path again).
    if (dist2(u.target, spot) <= unitsFromCm(10) * unitsFromCm(10) && (u.walking || u.pend || here <= UNIT_RULES.arriveNear * UNIT_RULES.arriveNear)) return;
    this.setTarget(u, spot);
    u.walking = true;
    const far = here > unitsFromCm(400) * unitsFromCm(400);
    u.running = far;
    // From afar: a path to the open ground next to its place (the ring is on the plot's edge, which blocks paths).
    if (far) this.wait(u, this.paths.request(this.openPoint(spot), [u.point]));
    else {
      this.unwait(u);
      u.path = null;
    }
  }

  /** Each tick: the lodges' lines move up, Kin go in, training runs, and warriors come out. */
  private trainTick(): void {
    for (const q of this.lodgeQ.values()) {
      const b = this.building(q.lodge);
      const ok = !!b && this.lodgeReady(b);
      for (let k = q.ids.length - 1; k >= 0; k--) {
        const u = this.byId(q.ids[k]);
        if (ok && u && u.state === ALIVE && u.order === ORDER_TRAIN && u.lodge === q.lodge) continue;
        // Out of the line (another order, gone, or the lodge is gone).
        q.ids.splice(k, 1);
        if (k === 0) q.got = q.need = 0;
        // 13a-fix: one sent on to another lodge's line stays in that one.
        if (u && !(u.order === ORDER_TRAIN && u.lodge !== q.lodge)) {
          u.inside = false;
          if (u.order === ORDER_TRAIN) {
            u.lodge = 0;
            u.order = ORDER_NONE;
            this.goLife(u);
          }
        }
      }
      if (!ok || !b) {
        this.lodgeQ.delete(q.lodge);
        continue;
      }
      const head = q.ids.length ? this.byId(q.ids[0]) : undefined;
      if (head && head.inside) {
        if (q.got >= q.need) {
          q.ids.shift();
          this.graduate(head, q, b);
        }
      } else if (head && !head.walking && head.sickT <= this.tickNo && dist2(head.p, this.lodgePlaces(b).door) <= UNIT_RULES.arriveNear * UNIT_RULES.arriveNear) {
        // (Step 59: a sick Kin waits at the door till it is well.)
        // At the door: in it goes (it fades in the doorway) and trains.
        head.inside = true;
        head.speed = 0;
        head.walking = false;
        this.unwait(head);
        head.path = null;
        q.need = WAR.trainMana[b.type - LODGE_SHIELD] * 1000;
        q.got = 0;
      }
      if (q.repeat && (this.tickNo + q.lodge) % 10 === 0) this.recruit(q, b);
      for (let k = 0; k < q.ids.length; k++) {
        const u = this.byId(q.ids[k]) as Unit;
        if (!u.inside) this.lineTarget(u, b, k);
      }
    }
  }

  /**
   * Step 102: a lodge on repeat keeps one Kin waiting behind the one inside: the nearest idle one, else the nearest on a job of its own; the last few Kin of a village are left alone.
   */
  private recruit(q: LodgeQueue, b: Building): void {
    if (q.ids.length >= WAR.repeatLine) return;
    const v = this.villageOfSite(b);
    const kin = this.list.filter((u) => u.village === v && this.trainable(u) && u.order !== ORDER_TRAIN && u.order !== ORDER_STAY && !u.vessel && !this.booked(u));
    if (kin.length <= WAR.repeatLeave) return;
    const idle = kin.filter((u) => !u.moveIn && u.sickT <= this.tickNo && this.idles(u));
    const from = idle.length ? idle : kin.filter((u) => u.self === 1 && !u.log && (u.order === ORDER_BUILD || u.order === ORDER_CHOP));
    const door = this.lodgePlaces(b).door;
    let best: Unit | null = null, bd = Infinity;
    for (const u of from) {
      const d = dist2(u.p, door);
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    if (best) this.enqueue(b, [best]);
  }

  /** Training done: the Kin comes out of the door as the lodge's warrior (the same person and id), to the rally point or the yard. */
  private graduate(u: Unit, q: LodgeQueue, b: Building): void {
    const P = this.lodgePlaces(b);
    u.inside = false;
    u.role = Units.lodgeRole(b.type);
    u.disguisedAs = -1;
    u.hp = this.hpMax(u);
    u.lodge = b.id;
    u.hold = false;
    u.sneak = false;
    u.drill = DRILL_NONE;
    u.wait = Math.trunc(this.between(WAR.restTicks) / 10);
    const n = q.made++;
    const to = q.rally ? this.spotNear(q.rally, n % 24, 130) : this.spotNear(P.yard, n % 24, 130);
    this.startMove(u, to, true); // step 102: orders queued behind its training come after this walk
    this.seek(u, to);
    const f = this.offset(to, [P.side, P.out], 0, unitsFromCm(1000));
    u.face[0] = f[0]; u.face[1] = f[1]; u.face[2] = f[2];
  }

  /** Step 102: at one end of its beat: back to the other. */
  private turnBack(u: Unit): void {
    const to = u.patrol as V;
    u.patrol = [u.post[0], u.post[1], u.post[2]];
    this.setPost(u, to);
    this.setTarget(u, to);
    u.walking = true;
    u.running = true;
    this.seek(u, to);
  }

  /** A warrior takes an order of its own (attack, attack-move, guard, stand). */
  private warOrder(u: Unit, order: number): void {
    this.clearWork(u, true);
    this.stopAct(u);
    this.leaveLife(u);
    this.leaveWar(u);
    u.order = order;
    u.walking = false;
    u.running = false;
  }

  /**
   * A group move ending in a loose block, facing the way it moved: Shieldbearers in the front rows, then
   * Emberthrowers, Truthsingers and Shades (any Kin with them at the back). Each row takes its units left to right by
   * where they stand across the way, so few paths cross. `order` is ORDER_MOVE, or ORDER_AMOVE for the warriors.
   */
  /**
   * Step 17a: a group whose people all stand within FORMATION.keepM of their middle, sent further than that, keeps
   * its shape: each goes to its own offset from the target (a blocked one to the nearest free place). False when the
   * group is too spread out (the caller packs it round the target instead).
   */
  private keepShape(us: Unit[], t: V): boolean {
    const n = us.length;
    let cx = 0, cy = 0, cz = 0;
    for (const u of us) {
      cx += u.p[0];
      cy += u.p[1];
      cz += u.p[2];
    }
    const c = onSphere([Math.trunc(cx / n), Math.trunc(cy / n), Math.trunc(cz / n)]);
    const keep = unitsFromCm(FORMATION.keepM * 100);
    let spread = 0;
    for (const u of us) spread = Math.max(spread, dist2(u.p, c));
    if (spread > keep * keep || dist2(c, t) < spread * 4) return false;
    const sorted = [...us].sort((a, b) => a.id - b.id);
    let start = this.pointOf(t);
    const started: Unit[] = [];
    const dry = !this.below(t, start, 0), taken: V[] = [];
    for (const u of sorted) {
      let q = onSphere([t[0] + u.p[0] - c[0], t[1] + u.p[1] - c[1], t[2] + u.p[2] - c[2]]);
      const pt = this.graph.nearest(q, start);
      start = pt;
      q = this.standBy(q, pt, this.basis(q), dry, taken);
      this.startMove(u, q);
      started.push(u);
    }
    this.groupPath(started, t);
    return true;
  }

  private formationMove(us: Unit[], t: V, queue: boolean, order: number, lineEnd: V | null = null): void {
    const n = us.length;
    let cx = 0, cy = 0, cz = 0;
    for (const u of us) {
      cx += u.p[0];
      cy += u.p[1];
      cz += u.p[2];
    }
    const c = onSphere([Math.trunc(cx / n), Math.trunc(cy / n), Math.trunc(cz / n)]);
    let dir = scaleTo(tangent([t[0] - c[0], t[1] - c[1], t[2] - c[2]], t), Q);
    if (len(dir) < Q / 2) dir = scaleTo(tangent(us[0].h, t), Q);
    if (len(dir) < Q / 2) dir = this.basis(t)[0];
    let side = scaleTo(crossR(t, dir), Q);
    const colU0 = unitsFromCm(WAR.colCm);
    let lineCols = 0;
    if (lineEnd) {
      // Step 17a: the drawn front line: its direction is the side, the front faces away from where the group stands.
      const along = tangent([lineEnd[0] - t[0], lineEnd[1] - t[1], lineEnd[2] - t[2]], t);
      if (len(along) * 2 >= colU0) {
        side = scaleTo(along, Q);
        let d2 = scaleTo(crossR(side, t), Q);
        if (dot(d2, [t[0] - c[0], t[1] - c[1], t[2] - c[2]]) < 0) d2 = [-d2[0], -d2[1], -d2[2]];
        dir = d2;
        side = scaleTo(crossR(t, dir), Q);
        lineCols = Math.trunc((len(along) * 2) / colU0) + 1;
      }
    }
    const rank = (u: Unit): number => (isWarrior(u) ? u.role : 9);
    const sorted = [...us].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    const cols = lineCols ? Math.max(1, Math.min(n, lineCols)) : Math.min(n, Math.max(3, isqrt(2 * n - 1) + 1));
    const rows = Math.trunc((n + cols - 1) / cols);
    const colU = unitsFromCm(WAR.colCm), rowU = unitsFromCm(WAR.rowCm), jit = unitsFromCm(WAR.jitterCm);
    const lat = (u: Unit): number => dot([u.p[0] - t[0], u.p[1] - t[1], u.p[2] - t[2]], side);
    const started: Unit[] = [];
    let start = this.pointOf(t);
    const dry = !this.below(t, start, 0), taken: V[] = [];
    for (let r = 0; r < rows; r++) {
      const row = sorted.slice(r * cols, (r + 1) * cols);
      row.sort((a, b) => lat(a) - lat(b) || a.id - b.id);
      const m = row.length;
      for (let k = 0; k < m; k++) {
        const u = row[k];
        const a = Math.trunc(((2 * k - (m - 1)) * colU) / 2) + this.jitter(jit);
        const b = Math.trunc(((rows - 1 - 2 * r) * rowU) / 2) + this.jitter(jit);
        let q = this.offset(t, [side, dir], a, b);
        const pt = this.graph.nearest(q, start);
        start = pt;
        // Blocked (a tree, a wall; step 168: or in the water): the nearest free place round it.
        q = this.standBy(q, pt, [side, dir], dry, taken);
        if (queue && this.waits(u)) {
          if (u.queue.length < ECONOMY.queueMax) u.queue.push({ kind: 'move', target: q });
          continue;
        }
        this.startMove(u, q);
        if (isWarrior(u) && order !== ORDER_MOVE) {
          u.order = order;
          u.walking = true;
        }
        const f = this.offset(q, [side, dir], 0, unitsFromCm(1000));
        u.face[0] = f[0]; u.face[1] = f[1]; u.face[2] = f[2];
        started.push(u);
      }
    }
    if (started.length) this.groupPath(started, t);
  }

  /** A warrior at a dummy: closes in (if it may move) until in reach, then strikes, throws or chants. */
  private engage(u: Unit, d: Dummy, mayMove: boolean): void {
    const r = this.reach(u);
    if (dist2(u.p, d.p) > r * r) {
      u.acting = false;
      u.chant = false;
      if (!mayMove) return;
      if (!u.walking || dist2(u.target, d.p) > unitsFromCm(30) * unitsFromCm(30)) {
        this.setTarget(u, d.p);
        u.walking = true;
        u.running = true;
        if (dist2(u.p, d.p) > unitsFromCm(1200) * unitsFromCm(1200)) this.seek(u, d.p);
        else {
          this.unwait(u);
          u.path = null;
        }
      }
      return;
    }
    if (u.walking) {
      u.walking = false;
      this.unwait(u);
      u.path = null;
      this.setTarget(u, u.p);
    }
    u.running = false;
    u.acting = true;
    u.face[0] = d.p[0]; u.face[1] = d.p[1]; u.face[2] = d.p[2];
    if (u.role === ROLE_SINGER) {
      u.chant = true;
      return;
    }
    if (this.tickNo >= u.nextSwing) this.strike(u, d);
  }

  /** A blow, a thrown fireball or a club: it lands on the dummy a few ticks later (a fireball after its flight). */
  private strike(u: Unit, d: Dummy): void {
    const k = u.role - ROLE_SHIELD;
    u.swing = this.tickNo;
    u.swingKind = u.role === ROLE_EMBER ? 1 : this.rng.nextInt(2);
    u.nextSwing = this.tickNo + WAR.attackTicks[k] + this.rng.nextInt(5);
    const fire = u.role === ROLE_EMBER;
    const fly = fire ? WAR.fireLeave + Math.trunc(isqrt(dist2(u.p, d.p)) / unitsFromCm(WAR.fireCmPerTick)) + 1 : WAR.meleeLand;
    this.hitsDue.push({ d: d.id, at: this.tickNo + fly, kind: fire ? HIT_FIRE : HIT_MELEE });
  }

  /** Step 152: on guard, but fighting an enemy that it took on itself (a warrior in a tower stays up there for it). */
  private towerFight(u: Unit): boolean {
    return u.order === ORDER_ATTACK && u.auto && u.resume === ORDER_GUARD;
  }

  /** Each tick, before moving: blows landing, warriors' orders, chants, and idle warriors' practice. */
  private warTick(): void {
    const T = this.tickNo;
    if (this.hitsDue.length) {
      let w = 0;
      for (const h of this.hitsDue) {
        if (h.at > T) {
          this.hitsDue[w++] = h;
          continue;
        }
        const d = this.dummyById(h.d);
        if (!d) continue;
        d.hit = h.at;
        d.hitKind = h.kind;
        if (h.kind === HIT_FIRE) d.char = Math.min(WAR.charMax, d.char + 1);
      }
      this.hitsDue.length = w;
    }
    const night = inWindow(this.clock.s, CLOCK.homeFire, CLOCK.dawn);
    const herOf = new Map<number, Unit | null>();
    for (const u of this.list) {
      // Step 14d: a warrior sent to a tower stands on its platform once at its door (until any other order).
      // Step 54: the Spiritcaller stays up there while she casts from it.
      if (u.tower && (u.state !== ALIVE || (u.order !== ORDER_GUARD && !this.towerFight(u) && !(u.type === CALLER && u.order === ORDER_CAST && u.onTower)))) u.tower = 0;
      if (u.tower) {
        const b = this.building(u.tower);
        if (!b || !this.towerReady(b)) u.tower = 0;
      }
      let up = u.tower > 0 && dist2(u.p, u.guard) <= unitsFromCm(80) * unitsFromCm(80);
      if (up && !u.onTower) {
        // Step 241: whoever kept watch comes down now that this one is here (her spell goes off first).
        const was = this.list.find((w) => w !== u && w.onTower && w.tower === u.tower && w.state === ALIVE);
        if (was && this.casting(was)) up = false;
        else {
          if (was) this.leaveTower(was);
          u.towerSoak = COMBAT.towerSoak;
        }
      }
      u.onTower = up;
      // Step 54: the Spiritcaller sent to a tower walks to its door and climbs up (no drill or dummies for her).
      if (u.type === CALLER && u.tower && u.state === ALIVE && u.order === ORDER_GUARD) {
        if (!u.onTower && (!u.walking || dist2(u.target, u.guard) > 0)) {
          this.setTarget(u, u.guard);
          u.walking = true;
          u.running = true;
          this.seek(u, u.guard);
        }
        if (u.onTower) u.walking = false;
        continue;
      }
      if (u.state !== ALIVE || !isWarrior(u) || u.inside) continue;
      // Step 152: a guard of the Spiritcaller goes where she goes.
      if (u.guardSlot >= 0 && (T + u.id) % 5 === 0) {
        let her = herOf.get(u.village);
        if (her === undefined) herOf.set(u.village, (her = this.callerOf(u.village) ?? null));
        this.guardSpot(u, her ?? undefined);
      }
      // Step 11a: fighting enemies, listening to a chant or setting a fire: fightTick has it.
      if (u.foeU || u.foeB || u.fireB || u.listen) continue;
      if (u.order === ORDER_ATTACK) {
        const d = this.dummyById(u.dummy);
        if (!d) {
          this.warOrder(u, ORDER_NONE);
          this.setTarget(u, u.p);
          this.setPost(u, u.p);
        } else this.engage(u, d, true);
      } else if (u.order === ORDER_AMOVE) {
        if ((T + u.id) % WAR.scanEvery === 0) {
          const d = this.nearestDummy(u.p, this.reach(u));
          if (d) {
            u.order = ORDER_ATTACK;
            u.dummy = d.id;
            this.engage(u, d, true);
          }
        }
      } else if (u.order === ORDER_GUARD) this.guardTick(u);
      // (Step 284: not one told to sing: its drill broke the song off after a few seconds.)
      else if (u.order === ORDER_NONE && !u.chantOn) {
        if (u.hold) {
          // Stand ground: strikes whatever comes within reach, never takes a step.
          const d = this.nearestDummy(u.p, this.reach(u));
          if (d) this.engage(u, d, false);
          else {
            u.acting = false;
            u.chant = false;
          }
        } else this.drillTick(u, night);
      }
      if (u.chant)
        for (const d of this.dummies)
          if (d.kind === DUMMY_KIN && dist2(d.p, u.p) <= unitsFromCm(WAR.chantCm) * unitsFromCm(WAR.chantCm)) d.sitUntil = T + WAR.sitTicks;
    }
  }

  /** Guard: strikes a dummy within reach of its spot's ring (WAR.guardCm), never further than that from the spot; else back to it. */
  private guardTick(u: Unit): void {
    const G = unitsFromCm(WAR.guardCm);
    const d = this.nearestDummy(u.guard, G + this.reach(u));
    const away = dist2(u.p, u.guard);
    if (d && (dist2(u.p, d.p) <= this.reach(u) * this.reach(u) || (away <= G * G && dist2(d.p, u.guard) <= G * G))) {
      this.engage(u, d, true);
      return;
    }
    u.acting = false;
    u.chant = false;
    if (away > unitsFromCm(60) * unitsFromCm(60)) {
      if (!u.walking || dist2(u.target, u.guard) > 0) {
        this.setTarget(u, u.guard);
        u.walking = true;
        u.running = true;
        if (away > unitsFromCm(1200) * unitsFromCm(1200)) this.seek(u, u.guard);
        else {
          this.unwait(u);
          u.path = null;
        }
      }
    }
  }

  /**
   * An idle warrior (once a second, on its own tick): stays at its place (rally point, yard, where it was sent), day
   * and night (step 185, Elliott: the player finds them where they were left; they went to their lodge's training posts
   * and gathered there at night). Now and then it practises on the spot: Emberthrowers with fire in hand, Truthsingers
   * with drum and rattle, Shades crouched and watching. From 22:00 to dawn one in three sits. It only walks to get back
   * to its place, after a fight or when thrown or pushed off it.
   */
  private drillTick(u: Unit, night: boolean): void {
    const T = this.tickNo;
    if (u.drill === DRILL_PRACTICE && !u.walking && T >= u.nextSwing && u.role !== ROLE_SINGER && u.role !== ROLE_SHADE) {
      u.swing = T;
      u.swingKind = this.rng.nextInt(2);
      u.nextSwing = T + this.between(WAR.drillHit);
    }
    if ((T + u.id) % 10 !== 0 || u.walking) return;
    const slack = unitsFromCm(WAR.postSlackCm);
    const away = dist2(u.p, u.post);
    if (away > slack * slack) {
      this.setTarget(u, u.post);
      u.walking = true;
      u.running = false;
      u.acting = false;
      u.chant = false;
      if (u.drill === DRILL_SIT) u.drill = DRILL_NONE;
      if (away > unitsFromCm(1500) * unitsFromCm(1500)) this.seek(u, u.post);
      return;
    }
    // Step 234: in disguise it stands about like the Kin it plays.
    if (u.disguisedAs >= 0) {
      u.drill = DRILL_NONE;
      return;
    }
    if (night) {
      u.drill = u.id % WAR.sitOdds === 0 ? DRILL_SIT : DRILL_NONE;
      u.chant = false;
      return;
    }
    if (u.drill === DRILL_SIT) u.drill = DRILL_NONE;
    if (--u.wait > 0) return;
    if (u.drill === DRILL_PRACTICE) {
      u.drill = DRILL_NONE;
      u.wait = Math.trunc(this.between(WAR.restTicks) / 10);
    } else {
      u.drill = DRILL_PRACTICE;
      u.wait = Math.trunc(this.between(WAR.drillTicks) / 10);
      u.nextSwing = T + this.between(WAR.drillHit);
    }
    u.chant = u.drill === DRILL_PRACTICE && u.role === ROLE_SINGER;
  }

  /** Step 10b: a village's warriors of each kind (index ROLE_*; 0 unused) and in all. For the interface and tests. */
  warCounts(village: number): number[] {
    const c = [0, 0, 0, 0, 0];
    for (const u of this.list) if (u.village === village && u.state === ALIVE && isWarrior(u)) {
      c[u.role]++;
      c[0]++;
    }
    return c;
  }

  // ---------------------------------------------------------------- step 7c: actions, blasts, water
  /** Ground height (cm) under p: a tent-weighted mix of its grid point and the neighbours (smoother than the point). */
  groundCm(p: readonly number[], point: number, wet = false): number {
    // (No temporary arrays or closures: this runs for every walking unit, every tick.)
    const g = this.graph;
    let sw = 0, sh = 0;
    for (let n = g.nStart[point] - 1; n < g.nStart[point + 1]; n++) {
      const q = n < g.nStart[point] ? point : g.nList[n];
      const x = p[0] - g.pos[q * 3], y = p[1] - g.pos[q * 3 + 1], z = p[2] - g.pos[q * 3 + 2];
      const w = Math.max(0, this.cell - isqrt(x * x + y * y + z * z));
      sw += w;
      sh += w * (wet ? this.wetAt(q) : this.heightAt(q));
    }
    return sw ? Math.trunc(sh / sw) : wet ? this.wetAt(point) : this.heightAt(point);
  }

  /** Step 168: walking speed on a point's ground when it is dry (% of the usual; the same as step() walks them at). */
  private groundPct(pt: number): number {
    if (this.dry[pt] && this.dry[pt] !== 4) return DESERT_RULES.walkPct;
    if (this.undergrowth[pt]) return JUNGLE_RULES.walkPct;
    if (this.openGrass[pt]) return SAVANNA_RULES.walkPct;
    if (this.snow[pt]) return TUNDRA_RULES.walkPct;
    if (this.mire[pt] === 1) return MIRE_RULES.walkPct;
    if (this.stone[pt] === 1) return STONE_RULES.screePct;
    if (this.shore[pt] === 2) return SHORE_RULES.loosePct;
    if (this.shore[pt] === 1) return SHORE_RULES.firmPct;
    return 100;
  }

  /** Step 168: whether someone standing right on a grid point wades (not on the Lily Lagoon's pads). */
  private wadesAt(pt: number): boolean {
    if (this.mire[pt] === 2) return false;
    const P = this.graph.pos;
    return this.below([P[pt * 3], P[pt * 3 + 1], P[pt * 3 + 2]], pt, 0);
  }

  /** Step 230: whether the water gets too deep halfway between two neighbouring points (a ford's corner: both can be
   *  stood on, the middle can't), with a hand's width to spare. */
  private sinksBetween(a: number, b: number): boolean {
    const P = this.graph.pos;
    for (let k = 1; k <= 3; k++) {
      const p = onSphere([0, 1, 2].map((c) => Math.trunc((P[a * 3 + c] * (4 - k) + P[b * 3 + c] * k) / 4)) as V);
      if (this.below(p, k < 3 ? a : b, 10 - UNIT_RULES.deepCm)) return true;
    }
    return false;
  }

  /** Whether p (on grid point point) is in deep water. */
  deep(p: readonly number[], point: number): boolean {
    return this.below(p, point, -UNIT_RULES.deepCm);
  }

  /**
   * groundCm(p, point) < cm, exactly. Step 10b: the mix can't be lower than its lowest point, so where the point and
   * its neighbours are all at or above cm (nearly everywhere) the answer is no without the nine square roots (every
   * unit asks this every tick).
   */
  private below(p: readonly number[], point: number, cm: number): boolean {
    const g = this.graph;
    // Step 65: by the height above the water (a hill lake's own level, else the sea).
    let low = this.wetAt(point) < cm;
    for (let n = g.nStart[point]; !low && n < g.nStart[point + 1]; n++) low = this.wetAt(g.nList[n]) < cm;
    return low && this.groundCm(p, point, true) < cm;
  }

  private stopAct(u: Unit): void {
    if (u.hearth) this.leaveHearth(u);
    u.act = DO_NONE;
    u.acting = false;
    u.actId = -1;
    u.foe = 0;
    u.swing = u.react = -1;
  }

  private startAct(cmd: Extract<UnitCommand, { kind: 'act' }>): void {
    const RU = UNIT_RULES;
    const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE);
    if (!us.length) return;
    const t = onSphere(cmd.target);
    const e = this.basis(t);
    for (const u of us) {
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      u.act = cmd.act;
      u.order = ORDER_ACT;
      u.running = true;
    }
    if (cmd.act === DO_FLEE) {
      for (const u of us) {
        let away = scaleTo(tangent([u.p[0] - t[0], u.p[1] - t[1], u.p[2] - t[2]], u.p), Q);
        if (!len(away)) away = [-u.h[0], -u.h[1], -u.h[2]];
        this.setTarget(u, onSphere([u.p[0] + Math.trunc((away[0] * RU.fleeDist) / Q), u.p[1] + Math.trunc((away[1] * RU.fleeDist) / Q), u.p[2] + Math.trunc((away[2] * RU.fleeDist) / Q)]));
      }
      return;
    }
    // A ring of places round the target, each facing it, nearest unit to the nearest place.
    const place = (n: number, rCm: number, k: number): V => {
      const r = Math.max(unitsFromCm(rCm), Math.trunc((n * RU.ringGap * 1000) / 6283));
      const a = Math.trunc((k * 60) / n) % 60;
      return this.offset(t, e, Math.trunc((r * COS60[a]) / 1000), Math.trunc((r * COS60[(a + 45) % 60]) / 1000));
    };
    if (cmd.act === DO_FIGHT) {
      // Pairs by id spar face to face along the line between them; an odd one out spars the dummy at the target.
      us.sort((a, b) => a.id - b.id);
      for (let k = 0; k + 1 < us.length; k += 2) {
        const a = us[k], b = us[k + 1];
        const mid = onSphere([(a.p[0] + b.p[0]) >> 1, (a.p[1] + b.p[1]) >> 1, (a.p[2] + b.p[2]) >> 1]);
        let dir = scaleTo(tangent([b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]], mid), Q);
        if (!len(dir)) dir = scaleTo(tangent(e[0], mid), Q);
        const h = RU.fightGap >> 1;
        this.setTarget(a, onSphere([mid[0] - Math.trunc((dir[0] * h) / Q), mid[1] - Math.trunc((dir[1] * h) / Q), mid[2] - Math.trunc((dir[2] * h) / Q)]));
        this.setTarget(b, onSphere([mid[0] + Math.trunc((dir[0] * h) / Q), mid[1] + Math.trunc((dir[1] * h) / Q), mid[2] + Math.trunc((dir[2] * h) / Q)]));
        a.foe = b.id;
        b.foe = a.id;
        a.face[0] = b.target[0]; a.face[1] = b.target[1]; a.face[2] = b.target[2];
        b.face[0] = a.target[0]; b.face[1] = a.target[1]; b.face[2] = a.target[2];
        a.nextSwing = this.tickNo + 10;
        b.nextSwing = this.tickNo + 10 + RU.swingTicks[0];
      }
      if (us.length % 2) {
        const u = us[us.length - 1];
        this.setTarget(u, place(1, 115, 0));
        u.face[0] = t[0]; u.face[1] = t[1]; u.face[2] = t[2];
        u.nextSwing = this.tickNo + 10;
      }
      return;
    }
    const n = us.length;
    const ringCm = cmd.ringCm ?? 250;
    const slots = Array.from({ length: n }, (_, k) => place(n, ringCm, k));
    const free = slots.map(() => true);
    us.sort((a, b) => a.id - b.id);
    for (const u of us) {
      let best = -1;
      for (let k = 0; k < n; k++) if (free[k] && (best < 0 || dist2(u.p, slots[k]) < dist2(u.p, slots[best]))) best = k;
      free[best] = false;
      this.setTarget(u, slots[best]);
      u.face[0] = t[0]; u.face[1] = t[1]; u.face[2] = t[2];
      u.actId = cmd.buildingId ?? -1;
    }
  }

  /** Throws every standing unit within blastR away from c: where it lands is decided here, now. */
  private blast(c: readonly number[]): void {
    const RU = UNIT_RULES;
    for (const u of this.list) {
      if (u.state !== ALIVE && u.state !== DOWN) continue;
      const d2v = dist2(u.p, c);
      if (d2v >= RU.blastR * RU.blastR) continue;
      const d = isqrt(d2v);
      let dir = scaleTo(tangent([u.p[0] - c[0], u.p[1] - c[1], u.p[2] - c[2]], u.p), Q);
      if (!len(dir)) dir = [-u.h[0], -u.h[1], -u.h[2]];
      const fly = RU.flyMin + Math.trunc(((RU.flyMax - RU.flyMin) * (RU.blastR - d)) / RU.blastR);
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      u.order = ORDER_NONE;
      u.running = false;
      u.speed = 0;
      u.state = FLYING;
      u.stateT = RU.flyTicks;
      u.flyN = RU.flyTicks;
      u.downN = RU.downTicks;
      u.knock = 0;
      u.fallCm = 0;
      u.killed = d < RU.killR;
      u.from[0] = u.p[0]; u.from[1] = u.p[1]; u.from[2] = u.p[2];
      const l = onSphere([u.p[0] + Math.trunc((dir[0] * fly) / Q), u.p[1] + Math.trunc((dir[1] * fly) / Q), u.p[2] + Math.trunc((dir[2] * fly) / Q)]);
      u.land[0] = l[0]; u.land[1] = l[1]; u.land[2] = l[2];
    }
  }

  /**
   * Step 14e: an Earthshake knocks everyone standing within r of `at` off their feet (they drop what they were doing
   * and get up after LAND.quake.downTicks). Friend and foe alike.
   */
  private quake(at: readonly number[], r: number, village = -1, wave = 0): void {
    const Q = LAND.quake;
    const last = (wave + 1) * Q.waveTicks >= Q.ticks;
    // Step 32: near the middle the shaking hurts (each wave); everyone standing in it is thrown down again.
    const cr = unitsFromCm(Q.centreCm);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || this.isCasterOf(u, village) || dist2(u.p, at) >= cr * cr) continue;
      this.credit(u, village);
      this.hurtUnit(u, Math.max(1, Math.trunc((this.hpMax(u) * Q.centrePct) / 100)), null, at);
    }
    // Buildings shake: heavy damage at the middle, less toward the edge.
    for (const b of this.buildings.list) {
      if (!this.hittable(b)) continue;
      const d2 = dist2(this.info(b).c, at);
      if (d2 >= r * r) continue;
      const d = isqrt(d2);
      this.hurtBuilding(b, Q.buildEdgeDmg + Math.trunc(((Q.buildDmg - Q.buildEdgeDmg) * (r - d)) / r));
    }
    // Trees topple, a few each wave.
    const W = this.woods, g = this.graph;
    const fall: number[] = [];
    W.forNear(g.nearest(at, g.locate(at)), at, r, (t) => {
      if (W.state[t] !== T_GONE && !W.uprooted[t] && Spells.hash(t * 7 + wave, at[0] & 0xffff) % 100 < Q.treePct) fall.push(t);
    });
    fall.sort((a, b) => a - b);
    for (const t of fall) this.uprootTree(t, at, false);
    for (const u of this.list) {
      // Step 50 (Elliott): her own quake throws her down too (it never hurts her).
      if (u.state !== ALIVE || u.inside || dist2(u.p, at) >= r * r || (this.isCasterOf(u, village) && this.casting(u))) continue;
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      if (u.order === ORDER_CAST) this.endCast(u);
      // Step 11a: a chant stops, a listener wakes; a fighter gets up still fighting (as after a knock-down).
      if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
      u.listen = 0;
      u.listenT = 0;
      u.knock = 0;
      u.fallCm = 0;
      // (Step 32: down a moment, up, and down again at the next wave. Step 176: after the last one they lie a beat.)
      u.downN = last ? this.lieTicks(u) : Q.downTicks;
      if (!(u.foeU || u.foeB)) u.order = ORDER_NONE;
      u.running = false;
      u.walking = false;
      this.unwait(u);
      u.path = null;
      this.setTarget(u, u.p);
      u.speed = 0;
      u.state = DOWN;
      u.stateT = u.downN;
    }
  }

  /** Step 32: an Earthshake's rifts open: any building with its middle near the quake's middle or near a rift is split
   * and destroyed; anyone standing on a rift falls in (badly hurt, down). */
  private rift(at: readonly number[], pts: readonly number[], village: number): void {
    const Q = LAND.quake, g = this.graph;
    const core = unitsFromCm(Q.coreCm), rr = unitsFromCm(Q.riftCm);
    const P = pts.map((p): [number, number, number] => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]]);
    const nearRift = (c: readonly number[], extra: number): boolean => {
      const r2 = (rr + extra) * (rr + extra);
      for (const q of P) if (dist2(c, q) < r2) return true;
      return false;
    };
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      const [, c] = this.middleOf(b);
      const br = this.bRadius(b);
      if (dist2(c, at) >= (core + br) * (core + br) && !nearRift(c, br)) continue;
      const hp = COMBAT.buildingHp[b.type] ?? 0;
      if (hp) this.buildings.apply({ kind: 'hurt', id: b.id, amount: HEALTH_FULL * 4 });
      else if (!this.wrecks.some((w) => w[0] === b.id)) this.wrecks.push([b.id, this.tickNo]);
    }
    const fallR = unitsFromCm(150);
    for (const u of this.list) {
      if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || this.isCasterOf(u, village)) continue;
      let on = false;
      for (const q of P) if (dist2(u.p, q) < fallR * fallR) { on = true; break; }
      if (on) this.credit(u, village);
      if (on) this.hurtUnit(u, Math.trunc((this.hpMax(u) * Q.fallPct) / 100), null, at);
    }
  }

  /** Free standing places round a point (hex rings 1.1 m apart), nearest first: [position, grid point]. */
  private placesAround(target: readonly number[], n: number): [V, number][] {
    const c = onSphere(target);
    const e = this.basis(c);
    const out: [V, number][] = [];
    let start = this.graph.locate(c);
    for (const [a, b] of Units.hexSlots(n * 3 + 30, unitsFromCm(110))) {
      if (out.length >= n) break;
      const p = this.offset(c, e, a, b);
      const point = this.graph.nearest(p, start);
      start = point;
      if (!this.free(p, point, unitsFromCm(10)) || this.deep(p, point)) continue;
      if (this.crowded(p, 2 * UNIT_RULES.bodyR + unitsFromCm(10)) || out.some(([q]) => dist2(q, p) < 4 * UNIT_RULES.bodyR * UNIT_RULES.bodyR)) continue;
      out.push([p, point]);
    }
    return out;
  }

  /** Spell Test Range (and later Spirit Step): living people are put down round a point at once, standing. */
  private warp(ids: readonly number[], target: readonly number[]): void {
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && !u.inside && !u.onTower);
    // Out of the way first, so they don't count as crowding their own new places.
    const away = us.map((u) => [u.p[0], u.p[1], u.p[2]] as V);
    for (const u of us) u.p[0] = u.p[1] = u.p[2] = 0;
    const places = this.placesAround(target, us.length);
    us.forEach((u, k) => {
      const [p, point] = places[k] ?? [away[k], u.point];
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      if (u.order === ORDER_CAST) {
        this.endCast(u);
        u.later.length = 0;
      }
      u.order = ORDER_NONE;
      u.running = false;
      u.walking = false;
      this.unwait(u);
      u.path = null;
      u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
      u.point = point;
      u.post[0] = p[0]; u.post[1] = p[1]; u.post[2] = p[2];
      this.setTarget(u, p);
      u.speed = 0;
    });
  }

  /** Spell Test Range: count new people of village v (role ROLE_*) round a point, standing (not in village life). */
  private spawnAt(v: number, target: readonly number[], count: number, role: number): void {
    if (!(v >= 0 && v < this.terrain.villages.length) || !(count > 0) || !(role >= ROLE_KIN && role <= ROLE_WANDERER)) return;
    const c = onSphere(target);
    const e = this.basis(c);
    for (const [p, point] of this.placesAround(c, Math.min(count, 60))) {
      const h = scaleTo(tangent([c[0] - p[0] + e[0][0], c[1] - p[1] + e[0][1], c[2] - p[2] + e[0][2]], p), Q);
      const u = this.newUnit(v, p, len(h) ? h : scaleTo(tangent(e[0], p), Q), point, false);
      u.role = role;
      u.hp = this.hpMax(u);
    }
  }

  // ---------------------------------------------------------------- step 80: wild men (used by wild.ts)
  /** Step 80: a band of wild men (Wanderers: no tribe) put down round a point, standing; their ids. */
  wildSpawn(v: number, target: readonly number[], count: number): number[] {
    const c = onSphere(target);
    const e = this.basis(c);
    const ids: number[] = [];
    // (Step 209: the middle stays free for the fire.)
    const fire = unitsFromCm(WILD_FIRE_CM), places = this.placesAround(c, Math.min(count, 12) + 7).filter(([p]) => dist2(p, c) >= fire * fire);
    for (const [p, point] of places.slice(0, Math.min(count, 12))) {
      const h = scaleTo(tangent([c[0] - p[0] + e[0][0], c[1] - p[1] + e[0][1], c[2] - p[2] + e[0][2]], p), Q);
      const u = this.newUnit(v, p, len(h) ? h : scaleTo(tangent(e[0], p), Q), point, false);
      u.role = ROLE_WANDERER;
      u.hp = this.hpMax(u);
      ids.push(u.id);
    }
    return ids;
  }

  /** Step 80: a band walks (or runs) together to a place round `target` (one path search for them all). */
  wildWalk(ids: readonly number[], target: readonly number[], run: boolean): void {
    const t = onSphere(target);
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.role === ROLE_WANDERER && !u.callT && !u.vessel);
    if (!us.length) return;
    us.sort((a, b) => dist2(a.p, t) - dist2(b.p, t) || a.id - b.id);
    const e = this.basis(t);
    const slots = Units.hexSlots(us.length * 2 + 12, unitsFromCm(170));
    const fire = unitsFromCm(WILD_FIRE_CM);
    let start = this.graph.locate(t);
    let s = 0;
    for (const u of us) {
      let p: V = t;
      while (s < slots.length) {
        const [a, b] = slots[s++];
        const q = this.offset(t, e, a + this.jitter(UNIT_RULES.groupJitter), b + this.jitter(UNIT_RULES.groupJitter));
        const point = this.graph.nearest(q, start);
        start = point;
        if (dist2(q, t) >= fire * fire && this.free(q, point, 0)) {
          p = q;
          break;
        }
      }
      u.wildSit = false;
      this.startMove(u, p);
      u.running = run;
    }
    this.groupPath(us, t);
  }

  /** Step 80: whether a camp could be at p: dry ground, clear of trees, rocks and buildings. */
  wildSpotOk(p: readonly number[]): boolean {
    const c = onSphere(p);
    const point = this.graph.nearest(c, this.graph.locate(c));
    return this.free(c, point, unitsFromCm(150)) && !this.deep(c, point) && !this.paths.blocked[point] && this.gentle(point);
  }

  /** Step 209: no steep ground or cliff edge at a point or between the points next to it (about 6 m round). */
  private gentle(point: number): boolean {
    const g = this.graph;
    const flat = (a: number): boolean => {
      const h = this.heightAt(a), p = [g.pos[a * 3], g.pos[a * 3 + 1], g.pos[a * 3 + 2]];
      for (let k = g.nStart[a]; k < g.nStart[a + 1]; k++) {
        const n = g.nList[k], dh = Math.abs(this.heightAt(n) - h);
        const m = unitsFromCm(Math.trunc((dh * 100) / WILD_STEEP_CM));
        if (dist2([g.pos[n * 3], g.pos[n * 3 + 1], g.pos[n * 3 + 2]], p) < m * m) return false;
      }
      return true;
    };
    if (!flat(point)) return false;
    for (let k = g.nStart[point]; k < g.nStart[point + 1]; k++) if (!flat(g.nList[k])) return false;
    return true;
  }

  /** Step 80: a wild man sits (kneels) facing a point, or gets up. */
  wildRest(u: Unit, sit: boolean, face: readonly number[]): void {
    if (u.state !== ALIVE || u.role !== ROLE_WANDERER || u.callT || u.walking) return;
    u.wildSit = sit;
    if (sit) { u.face[0] = face[0]; u.face[1] = face[1]; u.face[2] = face[2]; }
  }

  /** Ends a unit's life in deep water: the drown (no body). */
  private drown(u: Unit): void {
    this.clearWork(u, true);
    this.leaveLife(u);
    this.stopAct(u);
    u.order = ORDER_NONE;
    u.speed = 0;
    u.state = DROWNED;
    u.stateT = UNIT_RULES.drownTicks;
    u.hp = 0;
    u.listen = 0;
    if (u.type === CALLER && !u.phantomT) this.callerDied(u);
    if (this.combat2) this.lossNear(u);
  }

  /** Thrown, down, dead and drowned units: the throw, landing, getting up, and removal. Before moving. */
  private bodyTick(): void {
    const RU = UNIT_RULES;
    const up: Unit[] = [];
    for (const u of this.list) {
      if (u.state === ALIVE) continue;
      if (u.state === FLYING) {
        const N = u.flyN;
        const k = N - u.stateT + 1;
        const np = onSphere([u.from[0] + Math.trunc(((u.land[0] - u.from[0]) * k) / N), u.from[1] + Math.trunc(((u.land[1] - u.from[1]) * k) / N), u.from[2] + Math.trunc(((u.land[2] - u.from[2]) * k) / N)]);
        u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
        u.point = this.graph.nearest(u.p, u.point);
        if (--u.stateT > 0) continue;
        // Landed.
        // Step 29: flung by a Whirlwind: the landing hurts (not in deep water: that drowns).
        // Step 50 (Elliott): a Spiritcaller thrown by her own spell is hurt by the landing but left with 1 at least.
        const floor = u.ownThrow ? Math.min(u.hp, 1) : -Infinity;
        if (u.throwDmg && !this.deep(u.p, u.point) && !u.killed) {
          u.hp = Math.max(floor, u.hp - u.throwDmg);
          u.hurt = this.tickNo;
          if (u.hp <= 0) u.killed = true;
        }
        u.throwDmg = 0;
        // Step 11a: off a cliff, a drop of over 4 m hurts (10 a metre).
        if (!this.deep(u.p, u.point) && !u.killed && u.fallCm > COMBAT.fallCm) {
          u.hp = Math.max(floor, u.hp - Math.trunc((u.fallCm * COMBAT.fallPerM) / 100));
          u.hurt = this.tickNo;
          if (u.hp <= 0) u.killed = true;
        }
        u.ownThrow = false;
        if (this.deep(u.p, u.point) && !(u.floatT > this.tickNo)) this.drown(u);
        else if (u.killed) {
          u.state = DEAD;
          u.stateT = RU.deadTicks;
          u.hp = 0;
          if (u.type === CALLER && !u.phantomT) this.callerDied(u);
        } else {
          u.state = DOWN;
          u.stateT = u.downN;
        }
      } else if (--u.stateT <= 0) {
        if (u.state === DOWN) {
          u.state = ALIVE;
          // Step 11a: a fighter gets up still fighting; warriors stand where they landed.
          // (Step 211: so does the Spiritcaller; on her way somewhere, she walks on.)
          if (this.safe[u.point] === u.village && !u.foeU && !u.foeB && u.type === KIN && !isWarrior(u)) this.enterLife(u);
          else if (u.type === KIN && !isWarrior(u) && !u.foeU && !u.foeB) this.goLife(u);
          u.steadyT = this.tickNo + COMBAT.steadyTicks;
          if (u.later.length) up.push(u);
        }
      }
    }
    if (up.length) this.takeLater(up);
    // The dead and drowned are gone when their time is up.
    let w = 0;
    for (const u of this.list) if (!((u.state === DEAD || u.state === DROWNED) && u.stateT <= 0)) this.list[w++] = u;
    this.list.length = w;
  }

  /** Debug actions: on arrival the unit does the thing; builders add progress; sparring partners trade swings. */
  private actTick(): void {
    const RU = UNIT_RULES;
    for (const u of this.list) {
      if (u.order !== ORDER_ACT || !u.acting || u.state !== ALIVE) continue;
      if (u.act === DO_BUILD && u.actId >= 0 && (this.tickNo + u.id) % RU.buildEvery === 0)
        this.buildings.apply({ kind: 'advance', id: u.actId, amount: RU.buildStep });
      if (u.act !== DO_FIGHT || this.tickNo < u.nextSwing) continue;
      const w = u.foe ? this.byId(u.foe) : undefined;
      if (u.foe && (!w || w.state !== ALIVE || !w.acting || w.act !== DO_FIGHT)) continue;
      // A swing; the partner blocks (2 in 3) or flinches when it lands (6 ticks in), and swings back after.
      u.swing = this.tickNo;
      u.swingKind = this.rng.nextInt(2);
      u.nextSwing = this.tickNo + this.between(RU.swingTicks as unknown as [number, number]) * (w ? 2 : 1);
      if (w) {
        w.react = this.tickNo + 6;
        w.reactKind = this.rng.nextInt(3) < 2 ? REACT_BLOCK : REACT_FLINCH;
        w.nextSwing = Math.max(w.nextSwing, this.tickNo + this.between(RU.swingTicks as unknown as [number, number]));
      }
    }
  }

  private jitter(r: number): number {
    return this.rng.nextInt(2 * r + 1) - r;
  }

  private crowded(p: readonly number[], r: number): boolean {
    const r2 = r * r;
    for (const u of this.list) if (dist2(u.p, p) < r2) return true;
    return false;
  }

  private setTarget(u: Unit, t: readonly number[]): void {
    u.target[0] = t[0]; u.target[1] = t[1]; u.target[2] = t[2];
    u.best = isqrt(dist2(u.p, t));
    u.stuck = 0;
  }

  // ---------------------------------------------------------------- village life
  private count(u: Unit, d: number): void {
    if (u.order === ORDER_WANDER && this.lifeCount.length) this.lifeCount[u.village % this.lifeCount.length][u.activity] += d;
  }

  private setActivity(u: Unit, a: number): void {
    this.count(u, -1);
    u.activity = a;
    this.count(u, 1);
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + this.rng.nextInt(hi - lo + 1);
  }

  /** Starts village life (standing, about to choose). */
  private enterLife(u: Unit): void {
    // Step 10b: warriors never join village life: they stand (and practise) where they are. Step 16a: nor does anyone aboard.
    // Step 80: nor do wild men (they have no village).
    // Step 211: nor does the Spiritcaller (thrown over at home, she got up and strolled about the village).
    if (isWarrior(u) || u.type === CALLER || u.vessel || u.role === ROLE_WANDERER) {
      u.order = ORDER_NONE;
      u.running = false;
      u.walking = false;
      return;
    }
    u.order = ORDER_WANDER;
    u.running = false;
    u.walking = false;
    u.activity = ACT_IDLE;
    this.count(u, 1);
    u.wait = this.between(UNIT_RULES.pauseTicks);
  }

  /** Leaves village life (an order or a task): out of any talk group. */
  private leaveLife(u: Unit): void {
    if (u.order !== ORDER_WANDER) return;
    // Step 8: out of any evening place too.
    if (u.eve !== EVE_NONE) {
      this.leavePlace(u);
      u.eve = EVE_NONE;
      u.hutId = 0;
    }
    this.leaveGroup(u);
    this.count(u, -1);
    u.activity = ACT_IDLE;
    u.walking = false;
    u.face[0] = u.face[1] = u.face[2] = 0;
  }

  /**
   * A place to go: the village centre, the Campfire spot, a Hut door, the tree line or a shore, picked by kind and
   * then by point, between minD and maxD from the unit (as the crow flies), in the friendly area and free.
   */
  private pickPlace(u: Unit, v: number, minD: number, maxD: number): V | null {
    const P = this.places[v];
    // Step 8: after dusk village life keeps away from the Campfire and the centre (the fire's company is there).
    const night = inWindow(this.clock.s, CLOCK.dusk, CLOCK.dawn);
    const kinds = (night ? [P.doors, P.trees, P.shore] : [P.centre, P.campfire, P.doors, P.trees, P.shore]).filter((l) => l.length);
    if (!kinds.length) return null;
    for (let tries = 0; tries < 10; tries++) {
      const l = kinds[this.rng.nextInt(kinds.length)];
      const pt = l[this.rng.nextInt(l.length)];
      const base = [this.graph.pos[pt * 3], this.graph.pos[pt * 3 + 1], this.graph.pos[pt * 3 + 2]];
      const t = this.offset(base, this.basis(base), this.jitter(unitsFromCm(100)), this.jitter(unitsFromCm(100)));
      const d2v = dist2(t, u.p);
      if (d2v < minD * minD || d2v > maxD * maxD) continue;
      const point = this.graph.nearest(t, pt);
      if (this.safe[point] !== v || !this.free(t, point, unitsFromCm(20))) continue;
      // Step 196: nobody strolls from one settlement to another.
      const out = this.outpost.has(point);
      if (this.safe[u.point] === v && (out !== this.outpost.has(u.point) || (out && d2v > this.outR * this.outR * 4))) continue;
      return t;
    }
    return null;
  }

  /** What next, when a Kin's current thing ends: whatever its village is shortest of (talking, strolling, standing). */
  private choose(u: Unit, notTalk: boolean): void {
    // Step 8: someone in the evening routine whose place was taken away.
    if (u.activity === ACT_EVENING) return this.homeTime(u) && u.homeId ? this.goHome(u) : this.endEvening(u);
    // Step 196: someone whose home is in another settlement sets off for it (again after a minute, if the way was cut off).
    if (this.tickNo >= u.retry && this.homeFar(u)) {
      u.retry = this.tickNo + 600;
      return this.walkHome(u);
    }
    const RU = UNIT_RULES;
    const v = u.village % this.lifeCount.length;
    const c = this.lifeCount[v];
    const n = c[0] + c[1] + c[2];
    const dS = RU.shareStroll * n - c[ACT_STROLL] * 1000;
    const dT = notTalk ? -1 : RU.shareTalk * n - c[ACT_TALK] * 1000;
    if (dT > 0 && dT >= dS && this.startTalk(u)) return;
    if (dS > 0 && this.startStroll(u)) return;
    if (dT > 0 && this.startTalk(u)) return;
    u.walking = false;
    this.setActivity(u, ACT_IDLE);
    u.wait = this.between(RU.idleTicks);
  }

  private startStroll(u: Unit): boolean {
    const t = this.pickPlace(u, u.village % this.places.length, UNIT_RULES.strollMin, UNIT_RULES.areaR * 2);
    if (!t) return false;
    this.setTarget(u, t);
    u.walking = true;
    u.face[0] = u.face[1] = u.face[2] = 0;
    this.setActivity(u, ACT_STROLL);
    return true;
  }

  /** Joins a group with room nearby, or gathers standing Kin nearby into a new one (2-5 people). */
  private startTalk(u: Unit): boolean {
    const RU = UNIT_RULES;
    let best: TalkGroup | null = null;
    let bd = RU.groupJoin * RU.groupJoin;
    for (const g of this.groups.values()) {
      if (g.village !== u.village || g.members.length >= 5) continue;
      const d = dist2(g.centre, u.p);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    if (best) {
      this.join(u, best, this.between(RU.talkTicks));
      return true;
    }
    // Group size: 2 (about half), 3, 4 or 5.
    const r = this.rng.nextInt(100);
    const size = r < 45 ? 2 : r < 70 ? 3 : r < 90 ? 4 : 5;
    const cand: [number, Unit][] = [];
    const pr2 = RU.partnerR * RU.partnerR;
    for (const w of this.list) {
      if (w === u || w.order !== ORDER_WANDER || w.village !== u.village || w.activity !== ACT_IDLE || w.walking) continue;
      const d = dist2(w.p, u.p);
      if (d < pr2) cand.push([d, w]);
    }
    if (!cand.length) return false;
    cand.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
    // No more founders than the village's talk share has room for (a big group at once overshoots it).
    const c = this.lifeCount[u.village % this.lifeCount.length];
    const n = c[0] + c[1] + c[2];
    const room = Math.trunc(((RU.shareTalk + RU.shareSlack) * n) / 1000) - c[ACT_TALK];
    const take = Math.min(size - 1, Math.max(1, room - 1));
    const founders = [u, ...cand.slice(0, take).map(([, w]) => w)];
    const sum = [0, 0, 0];
    for (const f of founders) for (let k = 0; k < 3; k++) sum[k] += f.p[k];
    let centre = onSphere(sum.map((s) => Math.trunc(s / founders.length)));
    if (this.safe[this.graph.nearest(centre, u.point)] !== u.village) centre = [u.p[0], u.p[1], u.p[2]];
    const g = this.newGroup(u.village, centre, u.id);
    for (const f of founders) this.join(f, g, this.between(RU.talkTicks));
    return true;
  }

  private newGroup(village: number, centre: V, speaker: number): TalkGroup {
    const g: TalkGroup = { id: this.nextGroup++, village, centre, members: [], speaker, turn: this.between(UNIT_RULES.turnTicks), rot: this.rng.nextInt(60) };
    this.groups.set(g.id, g);
    return g;
  }

  private join(u: Unit, g: TalkGroup, ticks: number): void {
    this.leaveGroup(u);
    g.members.push(u);
    u.group = g.id;
    u.wait = ticks;
    u.face[0] = g.centre[0]; u.face[1] = g.centre[1]; u.face[2] = g.centre[2];
    this.setActivity(u, ACT_TALK);
    this.ringsToFix.add(g);
  }

  /** Places round the ring (radius by size, evenly spaced from the group's own turn), nearest member first. */
  private reslot(g: TalkGroup): void {
    const n = g.members.length;
    if (n < 2) return;
    const r = unitsFromCm(UNIT_RULES.ringCm[Math.min(5, n)]);
    const e = this.basis(g.centre);
    // Each turn of the ring (within one place's spacing), members to places nearest first; keep the turn with the
    // least walking (so nobody crosses the ring to swap sides).
    const fit = (rot: number): [Unit, V][] => {
      const free = [...g.members];
      const out: [Unit, V][] = [];
      for (let k = 0; k < n; k++) {
        const a = (rot + Math.trunc((k * 60) / n)) % 60;
        const slot = this.offset(g.centre, e, Math.trunc((r * COS60[a]) / 1000), Math.trunc((r * COS60[(a + 45) % 60]) / 1000));
        let bi = 0;
        for (let i = 1; i < free.length; i++) if (dist2(free[i].p, slot) < dist2(free[bi].p, slot)) bi = i;
        out.push([free.splice(bi, 1)[0], slot]);
      }
      return out;
    };
    let best: [Unit, V][] = [], bestCost = Infinity;
    for (let d = 0; d < Math.trunc(60 / n); d += 2) {
      const f = fit((g.rot + d) % 60);
      let cost = 0;
      for (const [m, slot] of f) {
        cost += isqrt(dist2(m.p, slot));
        // A place in a tree, a boulder or a Hut wall, or outside the friendly area, can't be stood on: a big cost.
        const pt = this.graph.nearest(slot, m.point);
        if (this.safe[pt] !== g.village || !this.free(slot, pt, 0)) cost += UNIT_RULES.areaR;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = f;
        g.rot = (g.rot + d) % 60;
      }
    }
    for (const [m, slot] of best) {
      this.setTarget(m, slot);
      m.walking = dist2(m.p, slot) > UNIT_RULES.talkArrive * UNIT_RULES.talkArrive;
    }
  }

  /** Rings that lost members this tick (in the order they did): re-seated once, before moving. */
  private readonly ringsToFix = new Set<TalkGroup>();

  private fixRings(): void {
    for (const g of this.ringsToFix) if (this.groups.get(g.id) === g && g.members.length >= 2) this.reslot(g);
    this.ringsToFix.clear();
  }

  /** Out of its talk group; a group left with one member breaks up, a bigger one closes its ring up. */
  private leaveGroup(u: Unit): void {
    const g = this.groups.get(u.group);
    u.group = 0;
    u.speaking = false;
    u.listenTo = 0;
    u.face[0] = u.face[1] = u.face[2] = 0;
    if (!g) return;
    g.members.splice(g.members.indexOf(u), 1);
    if (g.members.length < 2) {
      for (const m of g.members) {
        m.group = 0;
        m.speaking = false;
        m.listenTo = 0;
        m.face[0] = m.face[1] = m.face[2] = 0;
        m.walking = false;
      }
      this.groups.delete(g.id);
      // The one left looks for other company, or stands.
      for (const m of g.members) this.choose(m, false);
    } else {
      if (g.speaker === u.id) {
        g.speaker = g.members[this.rng.nextInt(g.members.length)].id;
        g.turn = this.between(UNIT_RULES.turnTicks);
      }
      // The rest close the ring up (turned to fit where they stand: a step or two each). Step 10b: once, after the
      // tick's orders and village life (at sunset many leave a ring in the same tick; it was re-seated for each).
      this.ringsToFix.add(g);
    }
  }

  // ---------------------------------------------------------------- step 8: the evening routine
  /** Whether the clock sends a Kin with nothing to do home for the night (its own times come from its appearance). */
  private homeTime(u: Unit): boolean {
    const h = hash32(u.appearance, 0xf1e5);
    return inWindow(this.clock.s, CLOCK.homeOthers + ((h >>> 11) % CLOCK.homeOthersSpread), CLOCK.dawn + ((h >>> 13) % CLOCK.dawnSpread));
  }

  /** Out of its place at a Campfire. */
  private leaveHearth(u: Unit): void {
    const h = this.hearths.get(u.hearth);
    if (h && h.by[u.seat] === u.id) h.by[u.seat] = 0;
    u.hearth = 0;
    u.seat = -1;
  }

  /** Out of whatever evening place it holds (a seat, a dance). */
  private leavePlace(u: Unit): void {
    if (u.hearth) this.leaveHearth(u);
    if (u.eve === EVE_DANCE) {
      u.act = DO_NONE;
      u.acting = false;
    }
  }

  /** Into the evening activity (out of any village-life talk). */
  private toEvening(u: Unit): void {
    if (u.group) this.leaveGroup(u);
    if (u.activity !== ACT_EVENING) this.setActivity(u, ACT_EVENING);
    u.running = false;
  }

  // ---------------------------------------------------------------- step 247: the Campfires
  /** Whether a unit is still at the Campfire it has a place at, or on the way there. */
  private atHearth(u: Unit): boolean {
    return u.state === ALIVE && ((u.order === ORDER_WANDER && (u.eve === EVE_SEAT || u.eve === EVE_DANCE)) || this.sentToFire(u));
  }
  /** Whether its player sent it to a Campfire (it stays until it is called away). */
  sentToFire(u: Unit): boolean {
    return u.hearth !== 0 && u.order === ORDER_ACT && (u.act === DO_SIT || u.act === DO_DANCE);
  }

  /** The free place at a Campfire nearest to p, or -1. */
  private freeSpot(h: Hearth, p: readonly number[]): number {
    const n = h.by.filter((id) => id !== 0).length;
    if (n >= BUILD.fireFolk) return -1;
    // (Some sit, some dance: every second one.)
    // (Dancers spread out round the ring; where its ground won't do, all sit.)
    if ((n & 1) === 1 && this.ringOpen(h)) {
      for (const o of DANCE_ORDER) if (!h.by[FIRE_SEATS + o]) return FIRE_SEATS + o;
    }
    let best = -1, bd = Infinity;
    for (let k = 0; k < FIRE_SEATS; k++) {
      if (h.by[k]) continue;
      const d = dist2(h.spots[k], p);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  /** A place on the ring the dancers go round a Campfire on, at an angle (60000 = once round). */
  private onRing(h: Hearth, angle: number): V {
    const L = CAMPFIRE_LAYOUT, a = ((angle % 60000) + 60000) % 60000, k = Math.trunc(a / 1000), f = a % 1000;
    const [x0, z0] = polarCm(L.danceR * 10, k), [x1, z1] = polarCm(L.danceR * 10, k + 1);
    // (Tenths of a centimetre, so the walk is smooth.)
    const u = unitsFromCm(1), x = Math.trunc(((x0 * (1000 - f) + x1 * f) * u) / 10000), z = Math.trunc(((z0 * (1000 - f) + z1 * f) * u) / 10000);
    const F = h.frame;
    return onSphere([
      F.c[0] + Math.trunc((F.x[0] * x + F.z[0] * z) / Q),
      F.c[1] + Math.trunc((F.x[1] * x + F.z[1] * z) / Q),
      F.c[2] + Math.trunc((F.x[2] * x + F.z[2] * z) / Q),
    ]);
  }
  /** Whether the whole ring round a Campfire can be danced on: dry, and nothing stands on it. */
  private ringOpen(h: Hearth): boolean {
    for (let k = 0; k < 24; k++) {
      const p = this.onRing(h, k * 2500), at = this.pointOf(p, this.graph.nearest(h.centre, this.graph.locate(h.centre)));
      if (this.deep(p, at) || !this.free(p, at, unitsFromCm(30))) return false;
    }
    return true;
  }
  /** Each tick (Elliott: round the fire, not in front of it): the dancers go round it together, evenly spread (u.work: how far one has come). */
  private danceTick(): void {
    const L = CAMPFIRE_LAYOUT;
    for (const h of this.hearths.values())
      for (let k = FIRE_SEATS; k < h.by.length; k++) {
        const u = h.by[k] ? this.byId(h.by[k]) : undefined;
        if (!u || u.hearth !== h.id || u.seat !== k || u.act !== DO_DANCE || !u.acting || !this.atHearth(u)) continue;
        // One who joins late hurries (or lingers) a little until it is in its place among the others.
        const lag = ((((this.tickNo * L.danceStep - u.work) % 60000) + 90000) % 60000) - 30000;
        const work = (u.work + L.danceStep + Math.max(-60, Math.min(60, lag))) % 60000;
        const from = Math.trunc(((k - FIRE_SEATS) * 60000) / BUILD.fireFolk), p = this.onRing(h, from + work), at = this.pointOf(p, u.point);
        if (this.deep(p, at)) continue;
        const dir = tangent([p[0] - u.p[0], p[1] - u.p[1], p[2] - u.p[2]], p);
        if (len(dir)) { const f = scaleTo(dir, Q); u.h[0] = f[0]; u.h[1] = f[1]; u.h[2] = f[2]; }
        u.work = work;
        u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
        u.point = at;
      }
  }

  /** Gives a unit place k at a Campfire and sets it on its way. */
  private toSpotAt(u: Unit, h: Hearth, k: number): void {
    h.by[k] = u.id;
    u.hearth = h.id;
    u.seat = k;
    const at = h.centre;
    this.setTarget(u, h.spots[k]);
    this.seek(u, h.spots[k]);
    u.face[0] = at[0]; u.face[1] = at[1]; u.face[2] = at[2];
  }

  /** Once a second: who sits and dances at each Campfire is counted (Elliott: Kin do not use it; others rest there when they are sent). */
  private hearthTick(): void {
    if (!this.hearths.size) return;
    const near = unitsFromCm(FIRE_NEAR_CM) ** 2, at = new Map<number, Unit>();
    for (const u of this.list) {
      if (!u.hearth) continue;
      if (this.atHearth(u)) at.set(u.id, u);
      else this.leaveHearth(u);
    }
    for (const h of this.hearths.values()) {
      h.folk = 0;
      for (let k = 0; k < h.by.length; k++) {
        const u = h.by[k] ? at.get(h.by[k]) : undefined;
        if (!u || u.hearth !== h.id || u.seat !== k) h.by[k] = 0;
        else if (k >= FIRE_SEATS ? u.acting : dist2(u.p, h.spots[k]) <= near) h.folk++;
      }
    }
  }

  /** The player sends people (anyone but Kin and the Spiritcaller) to a Campfire: they take the free places there and rest. */
  private fireside(ids: readonly number[], fire: number): void {
    const h = this.hearths.get(fire);
    if (!h) return;
    const us = ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && isWarrior(u) && u.role !== ROLE_WANDERER && !u.phantomT && !u.vessel && u.village === h.village && !(u.hearth === h.id && this.sentToFire(u)));
    us.sort((a, b) => dist2(a.p, h.centre) - dist2(b.p, h.centre) || a.id - b.id);
    for (const u of us) {
      if (u.hearth) this.leavePlace(u);
      const k = this.freeSpot(h, u.p);
      if (k < 0) break;
      if (isWarrior(u)) {
        this.leaveWar(u);
        this.setPost(u, h.spots[k]);
        u.walking = false;
      }
      this.clearWork(u, true);
      this.leaveLife(u);
      this.stopAct(u);
      u.self = 0;
      u.act = k < FIRE_SEATS ? DO_SIT : DO_DANCE;
      u.work = 0;
      u.order = ORDER_ACT;
      u.running = true;
      u.actId = h.id;
      this.toSpotAt(u, h, k);
    }
  }

  /** Home: walks to its Hut's door (the homeless stay out). */
  private goHome(u: Unit): void {
    const home = u.homeId ? this.building(u.homeId) : undefined;
    if (!home) return;
    if (this.homeFar(u)) return this.walkHome(u);
    this.toEvening(u);
    this.leavePlace(u);
    if (u.group) this.leaveGroup(u);
    const id = home.id;
    u.hutId = id;
    u.eve = EVE_HOME;
    u.walking = true;
    u.face[0] = u.face[1] = u.face[2] = 0;
    const door = this.info(home).door;
    this.setTarget(u, door);
    // A long way home (more than 20 m) at a jog; otherwise a stroll.
    u.running = dist2(u.p, door) > unitsFromCm(2000) * unitsFromCm(2000);
  }

  /** Morning (or the clock set back): out of the evening routine into village life (out of the Hut door). */
  private endEvening(u: Unit): void {
    u.moveIn = 0;
    this.leavePlace(u);
    if (u.group) this.leaveGroup(u);
    u.eve = EVE_NONE;
    u.hutId = 0;
    u.walking = false;
    u.running = false;
    u.face[0] = u.face[1] = u.face[2] = 0;
    this.setActivity(u, ACT_IDLE);
    u.wait = this.between(UNIT_RULES.pauseTicks);
  }

  /** Each tick, before the life timers: at night Kin with nothing to do go home, in the morning they come out. */
  private eveningTick(): void {
    for (const u of this.list) {
      if (u.order !== ORDER_WANDER || u.state !== ALIVE || u.type !== KIN || u.hearth) continue;
      if ((this.homeTime(u) || this.staff.get(u.id)?.store === u.homeId) && u.homeId) {
        u.moveIn = 0;
        // (Step 205: not while enemies are at its home.)
        if (u.eve !== EVE_HOME && u.eve !== EVE_INSIDE && u.activity !== ACT_TALK && !this.unsafe(u.homeId)) this.goHome(u);
        continue;
      }
      // Step 9b: moving into a new home: in at the door, a moment inside, then back out to village life.
      if (u.moveIn) {
        if (u.eve === EVE_INSIDE && --u.moveIn <= 0) this.endEvening(u);
        else if (u.eve !== EVE_HOME && u.eve !== EVE_INSIDE) u.moveIn = 0;
      } else if (u.eve !== EVE_NONE) this.endEvening(u);
    }
    // (Step 211, Elliott: the Spiritcaller has no evening of her own; she stays where her player left her.)
  }

  /** Before moving: counts, speakers' turns, and each life Kin's timer. */
  private lifeTick(): void {
    const nv = this.terrain.villages.length;
    this.lifeCount = Array.from({ length: nv }, () => [0, 0, 0, 0]);
    for (const u of this.list) this.count(u, 1);
    for (const g of this.groups.values()) {
      if (--g.turn <= 0) {
        const i = g.members.findIndex((m) => m.id === g.speaker);
        g.speaker = g.members[(i + 1 + this.rng.nextInt(g.members.length - 1)) % g.members.length].id;
        g.turn = this.between(UNIT_RULES.turnTicks);
      }
      for (const m of g.members) {
        m.speaking = m.id === g.speaker && !m.walking;
        m.listenTo = m.id === g.speaker ? 0 : g.speaker;
      }
    }
    this.eveningTick();
    // A village well short of strollers or talkers starts a standing Kin early (a few a tick), so the shares hold.
    const RU = UNIT_RULES;
    for (let v = 0; v < nv; v++) {
      const c = this.lifeCount[v];
      const n = c[0] + c[1] + c[2];
      if (!n || !c[ACT_IDLE]) continue;
      for (let tries = 0; tries < 3; tries++) {
        const lowS = c[ACT_STROLL] * 1000 < (RU.shareStroll - RU.shareSlack) * n;
        const lowT = c[ACT_TALK] * 1000 < (RU.shareTalk - RU.shareSlack) * n;
        if (!lowS && !lowT) break;
        const u = this.list[this.rng.nextInt(this.list.length)];
        if (u.order !== ORDER_WANDER || u.village !== v || u.activity !== ACT_IDLE || u.walking) continue;
        if (lowT) this.startTalk(u);
        else this.startStroll(u);
      }
    }
    for (const u of this.list) {
      if (u.order !== ORDER_WANDER) continue;
      if (u.activity === ACT_TALK) {
        if (--u.wait <= 0) {
          this.leaveGroup(u);
          this.choose(u, true);
        } else if (!u.walking && this.tickNo >= u.retry && dist2(u.p, u.target) > UNIT_RULES.slotSlack * UNIT_RULES.slotSlack) {
          // Pushed off its place in the ring (a passer-by): back to it (not more often than once in 3 s).
          u.walking = true;
          u.best = isqrt(dist2(u.p, u.target));
          u.stuck = 0;
          u.retry = this.tickNo + 30;
        }
      } else if (u.activity === ACT_IDLE && !u.walking) {
        if (u.wait > 0) u.wait--;
        else this.choose(u, false);
      }
    }
  }

  /** Arrived (or as close as it gets): a stroll ends in a pause there; a talker stands in its place (or gives up). */
  private arrived(u: Unit): void {
    u.walking = false;
    if (u.activity === ACT_EVENING) {
      // Step 8: a dancer starts dancing; someone at their Hut's door goes inside.
      if (u.eve === EVE_DANCE) u.acting = true;
      else if (u.eve === EVE_HOME) {
        u.eve = EVE_INSIDE;
        u.speed = 0;
        u.running = false;
      }
      return;
    }
    if (u.activity === ACT_TALK && dist2(u.p, u.target) > 9 * UNIT_RULES.slotSlack * UNIT_RULES.slotSlack) {
      // Couldn't get to its place in the ring (blocked): it gives up on the group.
      this.leaveGroup(u);
      this.choose(u, true);
    } else if (u.activity === ACT_STROLL) {
      this.setActivity(u, ACT_IDLE);
      u.wait = this.between(UNIT_RULES.pauseTicks);
    }
  }

  /** Two strollers meeting head-on: sometimes they stop for a short chat. */
  private maybeChat(u: Unit, w: Unit, d2v: number): void {
    const RU = UNIT_RULES;
    if (u.order !== ORDER_WANDER || w.order !== ORDER_WANDER || u.activity !== ACT_STROLL || w.activity !== ACT_STROLL) return;
    if (u.village !== w.village || d2v > RU.chatR * RU.chatR || this.tickNo < u.chatCool || this.tickNo < w.chatCool) return;
    if (dot(u.h, w.h) > -((Q * Q) >> 1)) return;
    u.chatCool = w.chatCool = this.tickNo + RU.chatCool;
    if (this.rng.nextInt(RU.chatOdds) !== 0) return;
    const c = this.lifeCount[u.village % this.lifeCount.length];
    if ((c[ACT_TALK] + 2) * 1000 > (RU.shareTalk + RU.shareSlack) * (c[0] + c[1] + c[2])) return;
    const centre = onSphere([(u.p[0] + w.p[0]) >> 1, (u.p[1] + w.p[1]) >> 1, (u.p[2] + w.p[2]) >> 1]);
    const g = this.newGroup(u.village, centre, u.id);
    this.join(u, g, this.between(RU.chatTicks));
    this.join(w, g, this.between(RU.chatTicks));
  }

  /** Step 8: a building's middle (sphere) and local frame: x across, z the way it faces (tangents, length Q). */
  private siteFrame(b: Building): { c: V; x: V; z: V } {
    const g = this.graph;
    const sum = [0, 0, 0];
    let n = 0;
    for (let k = 0; k < b.cells.length; k += 2)
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const id = g.at(b.face, b.cells[k] + di, b.cells[k + 1] + dj);
        sum[0] += g.pos[id * 3]; sum[1] += g.pos[id * 3 + 1]; sum[2] += g.pos[id * 3 + 2];
        n++;
      }
    const c = onSphere([Math.trunc(sum[0] / n), Math.trunc(sum[1] / n), Math.trunc(sum[2] / n)]);
    const [fi, fj] = FACING_DIRS[b.facing];
    // Step 242: by a join of the planet's faces the grid bends: the way it faces is the mean of both sides (as hutFrame).
    const m = byJoin(b.i, b.j) ? 2 : 0, a = g.at(b.face, b.i - fi * m, b.j - fj * m), e = g.at(b.face, b.i + fi * (m || 1), b.j + fj * (m || 1));
    const z = scaleTo(tangent([g.pos[e * 3] - g.pos[a * 3], g.pos[e * 3 + 1] - g.pos[a * 3 + 1], g.pos[e * 3 + 2] - g.pos[a * 3 + 2]], c), Q);
    const x = scaleTo(crossR(c, z), Q);
    return { c, x, z };
  }

  /** A local point (cm across, cm along) of a site frame, on the sphere. */
  private static local(f: { c: V; x: V; z: V }, xCm: number, zCm: number): V {
    const a = unitsFromCm(xCm), b = unitsFromCm(zCm);
    return onSphere([
      f.c[0] + Math.trunc((f.x[0] * a + f.z[0] * b) / Q),
      f.c[1] + Math.trunc((f.x[1] * a + f.z[1] * b) / Q),
      f.c[2] + Math.trunc((f.x[2] * a + f.z[2] * b) / Q),
    ]);
  }

  /** Step 8: the village whose Campfire or friendly area a sphere point belongs to (nearest centre), or -1. */
  private villageOf(p: readonly number[]): number {
    const pt = this.graph.nearest(p, this.graph.locate(p));
    if (this.safe[pt] >= 0) return this.safe[pt];
    let best = -1, bd = 4 * UNIT_RULES.areaR * UNIT_RULES.areaR;
    for (let v = 0; v < this.terrain.villages.length; v++) {
      const d = dist2(p, this.villagePos(v));
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  private refreshHuts(): void {
    // Step 9b: progress alone (every builder's tick) changes nothing here; a building's state, size or the layout does.
    const key = this.buildings.layoutVersion * 65536 + this.buildings.stateVersion;
    if (this.hutVersion === key) return;
    this.hutVersion = key;
    this.huts.clear();
    this.clearOutposts();
    for (const P of this.places) P.doors.length = 0;
    const nv = this.terrain.villages.length;
    const old = new Map(this.hearths);
    this.hearths.clear();
    this.piles.length = 0;
    this.stores.length = 0;
    this.storeById.clear();
    for (let v = 0; v < nv; v++) {
      this.stores.push([]);
      this.piles.push(null);
    }
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      if ((b.type === CAMPFIRE || b.type === CIRCLE) && b.progress >= PROGRESS_FULL) {
        // Step 8: what blocks walking is the fire ring and the seats, or the stones and the totem; not the plot.
        const f = this.siteFrame(b);
        // Step 57: one the Kin built belongs to the village that built it.
        const v = b.kin === 1 ? b.village : this.villageOf(f.c);
        const near = this.graph.nearest(f.c, this.graph.locate(f.c));
        if (b.type === CAMPFIRE) {
          const L = CAMPFIRE_LAYOUT;
          this.huts.add(f.c, unitsFromCm(L.blockR), near);
          // Each log seat blocks as one circle (two small ones left a gap a body squeezed into).
          for (const a of L.benchA) {
            const [x, z] = polarCm(L.benchR, a);
            this.huts.add(Units.local(f, x, z), unitsFromCm(40), near);
          }
          const [bx, bz] = polarCm(L.bannerR, L.bannerA);
          this.huts.add(Units.local(f, bx, bz), unitsFromCm(15), near);
          if (v < 0) continue;
          const spots = campfireSeats().map((s) => Units.local(f, s.x, s.z));
          for (let k = 0; k < BUILD.fireFolk; k++) {
            const [x, z] = polarCm(L.danceR, Math.trunc((k * 60) / BUILD.fireFolk));
            spots.push(Units.local(f, x, z));
          }
          const prev = old.get(b.id);
          this.hearths.set(b.id, { id: b.id, village: v, centre: f.c, frame: f, spots, by: prev ? prev.by : spots.map(() => 0), homes: prev ? prev.homes : [], folk: prev ? prev.folk : 0 });
        } else {
          const L = CIRCLE_LAYOUT;
          for (const s of circleStones()) this.huts.add(Units.local(f, s.x, s.z), unitsFromCm(L.stoneBlockR), near);
          const [tx, tz] = polarCm(L.totemR, L.totemA);
          this.huts.add(Units.local(f, tx, tz), unitsFromCm(L.totemBlockR), near);
        }
        continue;
      }
      const at = (i: number, j: number): number => this.graph.at(b.face, i, j);
      for (let k = 0; k < b.cells.length && this.blocks(b); k += 2) {
        const i = b.cells[k], j = b.cells[k + 1];
        const c: V = [0, 0, 0];
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const id = at(i + di, j + dj);
          c[0] += this.graph.pos[id * 3]; c[1] += this.graph.pos[id * 3 + 1]; c[2] += this.graph.pos[id * 3 + 2];
        }
        this.huts.add(onSphere(c), UNIT_RULES.hutCellR, at(i, j));
      }
      // Step 10b: the cells' circles leave a pocket at each inner corner (a body fits between four of them, 2.1 m
      // from each middle); a Kin pushed in there was stuck with no path out. Each corner shared by four cells of the
      // building gets a circle too, and (a diagonal Hut's staircase) each inner corner of three a smaller one.
      if (this.blocks(b) && b.cells.length >= 6) {
        const has = new Set<number>();
        for (let k = 0; k < b.cells.length; k += 2) has.add(b.cells[k + 1] * (N + 1) + b.cells[k]);
        const done = new Set<number>();
        for (let k = 0; k < b.cells.length; k += 2)
          for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const i = b.cells[k] + di, j = b.cells[k + 1] + dj;
            const key = j * (N + 1) + i;
            if (done.has(key)) continue;
            done.add(key);
            const n = (has.has(key) ? 1 : 0) + (has.has(key - 1) ? 1 : 0) + (has.has(key - (N + 1)) ? 1 : 0) + (has.has(key - (N + 1) - 1) ? 1 : 0);
            if (n < 3) continue;
            const id = at(i, j);
            this.huts.add([this.graph.pos[id * 3], this.graph.pos[id * 3 + 1], this.graph.pos[id * 3 + 2]], n === 4 ? UNIT_RULES.hutCellR : unitsFromCm(90), id);
          }
      }
      if (b.type === WOODPILE) {
        // Step 9a: the village's woodpile; carriers put their logs down in front of it.
        const f = this.siteFrame(b);
        const v = this.villageOf(f.c);
        if (v >= 0 && !this.piles[v]) {
          const st: Store = { id: b.id, village: v, centre: f.c, front: f.z, drop: Units.local(f, 0, 150 + ECONOMY.pileDropCm), food: false };
          this.piles[v] = st;
          this.stores[v].unshift(st);
          this.storeById.set(b.id, st);
        }
        continue;
      }
      if (isStore(b.type) && b.progress >= PROGRESS_FULL) {
        // Step 144: a Storehouse: things are put down at its open front.
        const f = this.siteFrame(b), v = this.villageOfSite(b);
        if (v >= 0 && v < nv) {
          const st: Store = { id: b.id, village: v, centre: f.c, front: f.z, drop: this.info(b).door, food: true };
          this.stores[v].push(st);
          this.piles[v] ??= st;
          this.storeById.set(b.id, st);
          if (!this.woods.pile.has(b.id)) {
            // Just finished: the logs laid round it go in.
            this.woods.pile.set(b.id, 0);
            const r = unitsFromCm(FOOD.logsRoundCm);
            for (const g of [...this.woods.ground])
              if (!g.claim && dist2(g.p, f.c) <= r * r && this.woods.pickUp(g.id) >= 0) this.woods.deliver(b.id, v);
          }
          this.storeOf.set(b.id, st);
        }
      }
      // The door: two grid points out from the plot's middle the way it faces (a place to stroll to).
      const [di, dj] = FACING_DIRS[b.facing];
      const n = b.type === STOREHOUSE ? 4 : 2, ii = b.i + n * di, jj = b.j + n * dj;
      const door = at(ii, jj);
      const hers = this.villageOfSite(b);
      if ((b.type === HUT || b.type === STOREHOUSE) && b.progress >= PROGRESS_FULL && this.safe[door] === -1 && hers >= 0 && hers < nv) this.addOutpost(door, hers);
      const v = this.safe[door];
      if (v >= 0) this.places[v].doors.push(door);
    }
  }

  /** Step 144: Storehouses that stood (building id), to notice one that was destroyed. */
  private readonly storeOf = new Map<number, Store>();

  /** Step 144: a destroyed Storehouse: part of the wood that lay there lies about in front of it as logs, the rest is lost. */
  private lostStores(): void {
    for (const [id, st] of this.storeOf) {
      if (this.storeById.has(id)) continue;
      this.storeOf.delete(id);
      this.food.version++;
      const n = this.woods.lose(id, st.village & 3);
      const lie = Math.min(FOOD.spillMax, Math.trunc((n * FOOD.spillPct) / 100));
      this.woods.lostWood += n - lie;
      const e = this.basis(st.drop);
      const logs: number[] = [];
      for (let k = 0; k < lie; k++) {
        this.woods.drop(this.offset(st.drop, e, unitsFromCm(95) * ((k % 6) - 2), unitsFromCm(60) * (Math.trunc(k / 6) - 1)), k & 1);
        logs.push(this.woods.ground[this.woods.ground.length - 1].id);
      }
      // Step 148: in a heap: anyone's.
      this.food.spill(st.drop, this.pointOf(st.drop), logs, this.tickNo);
    }
  }

  private bucket(): void {
    // Step 7c: clear the points filled last time (units can be removed, or thrown off their point, in between).
    for (const pt of this.filled) this.head[pt] = -1;
    this.filled.length = 0;
    this.next.length = this.list.length;
    this.bpt.length = this.list.length;
    for (let k = 0; k < this.list.length; k++) {
      const u = this.list[k];
      this.bpt[k] = -1;
      // Step 7c: bodies on the ground or in the air don't push or block.
      // Step 8: nor does anyone inside a Hut.
      if (u.state !== ALIVE || u.eve === EVE_INSIDE || u.inside || u.vessel || u.way) continue;
      this.bpt[k] = u.point;
      if (this.head[u.point] < 0) this.filled.push(u.point);
      this.next[k] = this.head[u.point];
      this.head[u.point] = k;
    }
  }
  private readonly filled: number[] = [];

  /**
   * Step 45: forNear for only the units listed after index k (o > k). bucket() puts each point's units in falling index
   * order, so each point's list stops at the first index not above k: the same calls, in the same order, as forNear
   * with a callback that returns at once for o <= k.
   */
  private forNearAfter(point: number, k: number, fn: (o: number) => void): void {
    const g = this.graph, head = this.head, next = this.next;
    for (let o = head[point]; o > k; o = next[o]) fn(o);
    for (let n = g.nStart[point]; n < g.nStart[point + 1]; n++) for (let o = head[g.nList[n]]; o > k; o = next[o]) fn(o);
  }

  /** Calls fn(index) for every unit on point `point` and its neighbours. */
  private forNear(point: number, fn: (k: number) => void): void {
    const g = this.graph;
    for (let k = this.head[point]; k >= 0; k = this.next[k]) fn(k);
    for (let n = g.nStart[point]; n < g.nStart[point + 1]; n++) for (let k = this.head[g.nList[n]]; k >= 0; k = this.next[k]) fn(k);
  }

  /** Step 9a: the path point being walked to (set by followPath). */
  private readonly aim: V = [0, 0, 0];

  /**
   * Step 9a: on a path, the next point to walk to (into aim): a point is passed within PATHING.passCm, or once the unit
   * is nearer the point after it than that point is. False when the path is done (then the target itself).
   */
  private followPath(u: Unit): boolean {
    const path = u.path as number[];
    const P = this.graph.pos;
    const pass = unitsFromCm(PATHING.passCm);
    while (u.pathI < path.length) {
      const q = path[u.pathI];
      const x = u.p[0] - P[q * 3], y = u.p[1] - P[q * 3 + 1], z = u.p[2] - P[q * 3 + 2];
      const dq = x * x + y * y + z * z;
      // (Step 230: back on its way beside deep water: right onto the point first, not past its corner.)
      const care = u.care === u.pathI;
      let passed = dq < (care ? unitsFromCm(40) ** 2 : pass * pass);
      if (!care && !passed && u.pathI + 1 < path.length) {
        const r = path[u.pathI + 1];
        const ax = u.p[0] - P[r * 3], ay = u.p[1] - P[r * 3 + 1], az = u.p[2] - P[r * 3 + 2];
        const bx = P[q * 3] - P[r * 3], by = P[q * 3 + 1] - P[r * 3 + 1], bz = P[q * 3 + 2] - P[r * 3 + 2];
        passed = ax * ax + ay * ay + az * az < bx * bx + by * by + bz * bz;
      }
      if (!passed) break;
      u.pathI++;
      u.best = 1 << 30;
      u.stuck = 0;
    }
    // Step 17a: straightened: aim at the furthest of the next few path points that a straight walk reaches.
    if ((u.losPath !== path || u.losAt !== u.pathI) && u.pathI < path.length - 1) {
      const look = Math.min(PATHING.lookAhead, path.length - 1 - u.pathI);
      // Step 168: a straight line never crosses slower ground, or ground nearer deep water, than the path does.
      const cost = this.paths.costPct;
      u.losFrom = undefined;
      const most: number[] = [Math.max(cost[u.point], cost[path[u.pathI]])];
      for (let k = 1; k <= look; k++) most.push(Math.max(most[k - 1], cost[path[u.pathI + k]]));
      for (let k = look; k >= 1; k--)
        if (this.paths.clearLine(u.point, path[u.pathI + k], 2 * k + 3, false, most[k])) {
          u.losFrom = u.pathI;
          u.pathI += k;
          u.best = 1 << 30;
          u.stuck = 0;
          break;
        }
      u.losPath = path;
      u.losAt = u.pathI;
    }
    // The last point: once the target itself is nearer than it, go straight for the target.
    if (u.pathI >= path.length || (u.pathI === path.length - 1 && dist2(u.p, u.target) < pass * pass * 4)) {
      u.path = null;
      u.best = isqrt(dist2(u.p, u.target));
      u.stuck = 0;
      return false;
    }
    const q = path[u.pathI];
    this.aim[0] = P[q * 3]; this.aim[1] = P[q * 3 + 1]; this.aim[2] = P[q * 3 + 2];
    return true;
  }

  /** Turns the heading towards wish (length Q) by at most the turn limit; returns the cosine (x Q x Q) between them. */
  private turnTowards(u: Unit, w: V): number {
    const RU = UNIT_RULES;
    const c = dot(u.h, w);
    if (c >= RU.turnCos * Q) {
      u.h[0] = w[0]; u.h[1] = w[1]; u.h[2] = w[2];
    } else {
      let perp = tangent([w[0] - Math.trunc((u.h[0] * c) / (Q * Q)), w[1] - Math.trunc((u.h[1] * c) / (Q * Q)), w[2] - Math.trunc((u.h[2] * c) / (Q * Q))], u.p);
      if (len(perp) < 8) perp = crossR(u.p, u.h);
      perp = scaleTo(perp, Q);
      const nh = scaleTo(tangent([u.h[0] * RU.turnCos + perp[0] * RU.turnSin, u.h[1] * RU.turnCos + perp[1] * RU.turnSin, u.h[2] * RU.turnCos + perp[2] * RU.turnSin], u.p), Q);
      u.h[0] = nh[0]; u.h[1] = nh[1]; u.h[2] = nh[2];
    }
    return c;
  }

  step(): void {
    // Step 65: a hill lake rose or drained: its deep water is worked out again for walking.
    const lc = this.terrain.lakes.changed;
    if (lc.length) {
      const pts: number[] = [];
      for (const gk of lc) {
        const id = this.graph.idOf[(gk / FACE_POINTS) | 0][gk % FACE_POINTS];
        if (id >= 0) pts.push(id);
      }
      lc.length = 0;
      this.paths.refreshPoints(pts);
    }
    this.refreshHuts();
    if (this.storeOf.size) this.lostStores();
    this.refreshWood();
    this.tremorTick();
    this.woods.step(this.tickNo);
    if (this.food.on && this.tickNo % 10 === 0) this.food.step((g) => this.heightAt(g.point) > 0);
    this.blowholeTick();
    this.geyserTick();
    this.paths.step();
    this.bodyTick();
    // Step 16a: vessels are made, boarded, moved and left; people aboard follow their seats.
    this.vesselTick();
    this.bucket();
    this.lifeTick();
    this.actTick();
    if (this.tickNo % HEAD_RULES.every === 0) this.headTick();
    if (this.hall && this.tickNo % HALL_RULES.every === 0) this.hallTick();
    if (this.sky && this.tickNo % SKY_RULES.every === 0) this.skyTick();
    if (this.wyrms.length) this.wyrmTick();
    this.workTick();
    if (this.hearths.size) this.danceTick();
    if (this.food.on) {
      this.food.herds.step(this.tickNo);
      this.goodsTick();
      this.pickTick();
      this.tradeTick();
    }
    // Step 9b: Hut sites, then (once a second) housing, births and growth, and the Busy village option.
    this.buildTick();
    if (this.tickNo % 10 === 5) {
      this.hearthTick();
      this.houseTick();
    }
    this.jobTick();
    if (this.tickNo % 10 === 5) for (const v of this.food.sides) if (this.busy[v]) this.callToPrayer(v);
    // Step 10b: the lodges' lines and training, then the warriors.
    if (this.lodgeQ.size) this.trainTick();
    this.stayTick();
    this.warTick();
    // Step 11a: blows, fireballs, fights, chants, Shades' fires, burning buildings, healing.
    this.fightTick();
    // Step 12a: casting, then the land spells and lava (the ground moves before anyone walks on it this tick).
    this.castTick();
    this.magicTick();
    this.spells.step(this.tickNo);
    this.uprootTick();
    if (this.ringsToFix.size) this.fixRings();
    const RU = UNIT_RULES;
    const list = this.list;
    // ---- decide and move
    for (let k = 0; k < list.length; k++) {
      const u = list[k];
      if (u.way) continue; // (A trader keeps to its route: tradeTick.)
      // Step 16a: someone sitting in a vessel moves with it (vesselTick).
      if (u.state !== ALIVE || u.eve === EVE_INSIDE || u.inside || u.listen || u.vessel) {
        u.action = IDLE;
        u.speed = 0;
        continue;
      }
      let goal: V = [0, 0, 0];
      let want = 0;
      let shuffleIn: V | null = null;
      // Step 7c: the last metre and a half to an action's place (beside a trunk, a wall): obstacles only push on contact.
      let obstacleSpace: number = RU.obstacleSpace;
      const life = u.order === ORDER_WANDER;
      const chopWalk = (u.order === ORDER_CHOP && u.job !== JOB_CUT) ||
        ((u.order === ORDER_BUILD || u.order === ORDER_HAUL) && !u.acting && u.job !== JOB_CUT && !(u.job === JOB_WAIT && u.work)) ||
        (u.order === ORDER_GATHER && !u.acting && u.job !== JOB_WAIT);
      // Step 10b: the line at a lodge and the warriors' own orders walk while u.walking (so does an idle warrior going back to its place).
      const warWalk = u.walking && (u.order >= ORDER_TRAIN || (u.order === ORDER_NONE && isWarrior(u)));
      const moving = u.order === ORDER_MOVE || u.order === ORDER_TASK || (u.order === ORDER_ACT && !u.acting) || (life && u.walking) || chopWalk || warWalk;
      // Step 9a: waiting for its path (a tick or two): it stands.
      if (moving && u.pend) {
        // Step 17a: an order answers at once: while its path is worked out (a big group's can take a few ticks), it
        // sets off straight towards the target (the walk never steps into deep water; the path takes over when ready).
        const to = tangent([u.target[0] - u.p[0], u.target[1] - u.p[1], u.target[2] - u.p[2]], u.p);
        // Only where the way ahead (the next ~18 m towards the target) is open ground, checked once a search.
        if (u.pendFor !== u.pend || (u.pend.slow && (this.tickNo + u.id) % 40 === 0)) {
          u.pendFor = u.pend;
          u.pendClear = this.paths.clearLine(u.point, this.pointOf(u.target, u.point), 6, true);
        }
        if ((u.order === ORDER_MOVE || u.order === ORDER_AMOVE) && u.pendClear && len(to) > RU.arriveNear) {
          goal = scaleTo(to, Q);
          want = this.topSpeed(u);
        }
      } else if (moving && u.path && this.followPath(u)) {
        const to = tangent([this.aim[0] - u.p[0], this.aim[1] - u.p[1], this.aim[2] - u.p[2]], u.p);
        const d = len(to);
        if (d + unitsFromCm(5) < u.best) {
          u.best = d;
          u.stuck = 0;
        } else u.stuck++;
        // Step 204: a Kin at work held up on a straightened stretch (a wall's corner or a trunk beside the line): point by
        // point there, from the nearest one it cut out. (Not armies: a crowd's own jostling would send them back.)
        if (u.stuck > RU.stuckTicks && u.losFrom !== undefined && u.losFrom < u.pathI && u.losPath === u.path && u.type === KIN && !isWarrior(u)) {
          let near = u.losFrom, nd = Infinity;
          for (let k = u.losFrom; k < u.pathI; k++) {
            const dk = this.graph.d2(u.path[k], u.p);
            if (dk < nd) { nd = dk; near = k; }
          }
          u.pathI = u.losAt = near;
          u.losFrom = undefined;
          u.best = 1 << 30;
          u.stuck = 0;
        }
        // A path point it cannot get to (a crowd, a trunk): skip it.
        if (u.stuck > RU.stuckTicks * 3) {
          u.pathI++;
          u.best = 1 << 30;
          u.stuck = 0;
        }
        goal = scaleTo(to, Q);
        want = this.topSpeed(u);
      } else if (moving) {
        const to = tangent([u.target[0] - u.p[0], u.target[1] - u.p[1], u.target[2] - u.p[2]], u.p);
        const d = len(to);
        if (d + unitsFromCm(5) < u.best) {
          u.best = d;
          u.stuck = 0;
        } else u.stuck++;
        // A talker goes right to its place in the ring (others stop within RU.arrive of where they were sent).
        // Talkers and actions go right to their place (others stop within RU.arrive of where they were sent).
        const precise = (life && (u.activity === ACT_TALK || u.activity === ACT_EVENING)) || u.order === ORDER_ACT || ((u.order === ORDER_CHOP || u.order === ORDER_BUILD) && u.job === JOB_TREE) ||
          (u.order === ORDER_BUILD && (u.job === JOB_LEVEL || u.job === JOB_WORK)) || u.order === ORDER_TRAIN || u.order === ORDER_STAY || (u.order === ORDER_GATHER && u.job === JOB_PICK);
        const arriveR = precise ? RU.talkArrive : RU.arrive;
        // 13a-fix: the line's places ring the lodge's walls: like a builder's, the last stretch there is pushed only on contact.
        if ((u.order === ORDER_ACT || u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_TRAIN || u.order === ORDER_STAY || u.order === ORDER_GATHER) && d < RU.arriveNear / 2) obstacleSpace = 0;
        if (d <= arriveR || (d <= RU.arriveNear && u.stuck > RU.stuckTicks) || u.stuck > RU.stuckTicks * 6) {
          // Arrived (or as close as the crowd lets it).
          if (u.order === ORDER_MOVE) {
            // Step 9a: a Move ends standing where it was sent (or the next queued order).
            u.order = ORDER_NONE;
            u.running = false;
            const next = u.queue.shift();
            if (next) this.startOrder(u, next);
          } else if (u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_HAUL) this.chopArrived(u);
          else if (u.order === ORDER_GATHER) this.gatherArrived(u);
          else if (warWalk) {
            // Step 10b: in its place in the line, at the dummy, its guard spot or its post; an attack-move ends standing.
            u.walking = false;
            u.running = false;
            this.unwait(u);
            u.path = null;
            if (u.order === ORDER_AMOVE) {
              if (u.patrol) this.turnBack(u);
              else {
                u.order = ORDER_NONE;
                this.nextOrder(u); // step 102
              }
            }
          }
          else if (u.order === ORDER_TASK) {
            const next = u.queue.shift();
            if (next) this.startOrder(u, next);
            else this.enterLife(u);
          }
          else if (u.order === ORDER_ACT) {
            // Step 7c: there; flee ends (back to village life at home, else stands), the rest start their action.
            u.running = false;
            if (u.act === DO_FLEE) {
              this.stopAct(u);
              u.order = ORDER_NONE;
              if (this.safe[u.point] === u.village && !(u.routed && isWarrior(u))) this.enterLife(u);
            } else u.acting = true;
          } else this.arrived(u);
        } else if (precise && d < 2 * RU.slotSlack) {
          // The last few steps into a ring place: shuffle straight in (a slow walker circles a spot it can't turn onto).
          shuffleIn = scaleTo(to, Math.min(d, 2 * RU.sidestep));
        } else {
          goal = scaleTo(to, Q);
          const top = this.topSpeed(u);
          want = d < RU.slowWithin ? Math.max(Math.trunc(top / 4), Math.trunc((top * d) / RU.slowWithin)) : top;
        }
      }
      // Avoidance: other bodies and obstacles push the wish aside; two walkers meeting keep to their right.
      const push: V = [0, 0, 0];
      const reach0 = 2 * RU.bodyR + RU.personalSpace;
      // Step 207: an army running in to a fight opens out: more room round each one, but not from the enemy it goes for.
      const wide = want > 0 && u.order === ORDER_ATTACK && u.foeU ? unitsFromCm(COMBAT.runInCm) : 0;
      // Step 45 (cost only, same order): the units on its point, then on each neighbour (forNear, without a callback).
      const P0 = u.point, nS = this.graph.nStart, nL = this.graph.nList, hd = this.head, nx = this.next;
      for (let n = nS[P0] - 1; n < nS[P0 + 1]; n++) {
        for (let o = hd[n < nS[P0] ? P0 : nL[n]]; o >= 0; o = nx[o]) {
            if (o === k) continue;
            const w = list[o];
            const dx = u.p[0] - w.p[0], dy = u.p[1] - w.p[1], dz = u.p[2] - w.p[2];
            const d2v = dx * dx + dy * dy + dz * dz;
            if (want > 0 && w.speed > 0 && d2v < RU.passWithin * RU.passWithin) {
              // Ahead of u and coming the other way: a sidestep to u's right (crossR(h, p) points right of the heading).
              if (-(u.h[0] * dx + u.h[1] * dy + u.h[2] * dz) > 0 && dot(u.h, w.h) < 0) {
                const right = scaleTo(crossR(u.h, u.p), Q);
                const s = Math.trunc(((RU.passWithin - isqrt(d2v)) * Q) / (2 * RU.passWithin));
                push[0] += Math.trunc((right[0] * s) / Q);
                push[1] += Math.trunc((right[1] * s) / Q);
                push[2] += Math.trunc((right[2] * s) / Q);
              }
              this.maybeChat(u, w, d2v);
            }
            const reach = wide > reach0 && w.id !== u.foeU && w.foeU !== u.id ? wide : reach0;
            if (d2v >= reach * reach) continue;
            const d = isqrt(d2v);
            // Strength 0..Q as the gap closes; a carrier pushes twice as hard, and is pushed at a third.
            let s = Math.trunc(((reach - d) * Q) / reach);
            if (w.carrying && !u.carrying) s *= 2;
            if (u.carrying && !w.carrying) s = Math.trunc(s / 3);
            // A unit that is just standing gives way to one that is walking.
            if (!moving && w.speed > 0) s = Math.trunc((s * 3) / 2);
            if (d === 0) {
              push[0] += o < k ? s : -s;
              continue;
            }
            push[0] += Math.trunc((dx * s) / d);
            push[1] += Math.trunc((dy * s) / d);
            push[2] += Math.trunc((dz * s) / d);
        }
      }
      // Obstacles: pushed out, and steered round one that lies ahead.
      const ahead: V = [u.p[0] + Math.trunc((u.h[0] * RU.bodyR * 3) / Q), u.p[1] + Math.trunc((u.h[1] * RU.bodyR * 3) / Q), u.p[2] + Math.trunc((u.h[2] * RU.bodyR * 3) / Q)];
      for (const map of this.maps)
        for (const o of map.near(u.point)) {
          const cx = map.x[o], cy = map.y[o], cz = map.z[o];
          const reachO = map.r[o] + RU.bodyR + obstacleSpace;
          // Step 18: the body (weight 2), then the spot ahead (weight 1), with no arrays made per obstacle.
          for (let wgt = 2; wgt >= 1; wgt--) {
            const q = wgt === 2 ? u.p : ahead;
            const dx = q[0] - cx, dy = q[1] - cy, dz = q[2] - cz;
            const d2v = dx * dx + dy * dy + dz * dz;
            if (d2v >= reachO * reachO) continue;
            const d = Math.max(1, isqrt(d2v));
            const s = Math.trunc(((reachO - d) * Q * 2 * wgt) / reachO);
            push[0] += Math.trunc((dx * s) / d);
            push[1] += Math.trunc((dy * s) / d);
            push[2] += Math.trunc((dz * s) / d);
          }
        }
      // Walkers keep out of talk rings (they don't cut through a group).
      if (want > 0)
        for (const g of this.groups.values()) {
          if (g.id === u.group || g.village !== u.village) continue;
          const reachG = unitsFromCm(RU.ringCm[Math.min(5, g.members.length)]) + RU.bodyR + RU.ringSpace;
          const dx = u.p[0] - g.centre[0], dy = u.p[1] - g.centre[1], dz = u.p[2] - g.centre[2];
          const d2v = dx * dx + dy * dy + dz * dz;
          if (d2v >= reachG * reachG) continue;
          const d = Math.max(1, isqrt(d2v));
          const s = Math.trunc(((reachG - d) * Q * 2) / reachG);
          push[0] += Math.trunc((dx * s) / d);
          push[1] += Math.trunc((dy * s) / d);
          push[2] += Math.trunc((dz * s) / d);
        }
      const pushT = tangent(push, u.p);
      const pushL = len(pushT);
      let step: V | null = null;
      if (want > 0) {
        // Smooth the wish over a few ticks (no flip-flopping between two ways round someone), then turn towards it.
        const wish = scaleTo([goal[0] + pushT[0], goal[1] + pushT[1], goal[2] + pushT[2]], Q);
        const sm = len(u.wh) ? scaleTo(tangent([u.wh[0] + wish[0] * 2, u.wh[1] + wish[1] * 2, u.wh[2] + wish[2] * 2], u.p), Q) : wish;
        u.wh[0] = sm[0]; u.wh[1] = sm[1]; u.wh[2] = sm[2];
        u.press = 0;
        if (len(sm) > 0) {
          const c = this.turnTowards(u, sm);
          // A sharp turn slows it right down (people turn on the spot, they don't drive round in circles).
          if (c < RU.turnCos * Q) want = c < 0 ? Math.trunc(want / 5) : Math.trunc((want * (Q + Math.trunc(c / Q))) / (2 * Q));
        }
      } else {
        u.wh[0] = u.wh[1] = u.wh[2] = 0;
        // Standing: a talker turns to face its group; a Kin pressed by a crowd for a while steps aside, without turning.
        if (u.face[0] || u.face[1] || u.face[2]) {
          const f = scaleTo(tangent([u.face[0] - u.p[0], u.face[1] - u.p[1], u.face[2] - u.p[2]], u.p), Q);
          if (len(f) && dot(u.h, f) < 1000 * Q) this.turnTowards(u, f);
        }
        u.press = pushL > RU.pressAt ? u.press + 1 : 0;
        // Step 10b: standing ground never gives way.
        if (u.press >= RU.pressTicks && !u.hold && !this.casting(u)) step = scaleTo(pushT, RU.sidestep);
      }
      // Uphill is slower.
      if (want > 0) {
        const g = this.graph;
        let bestNb = -1, bestDot = 0;
        for (let n = g.nStart[u.point]; n < g.nStart[u.point + 1]; n++) {
          const nb = g.nList[n];
          const dd = (g.pos[nb * 3] - g.pos[u.point * 3]) * u.h[0] + (g.pos[nb * 3 + 1] - g.pos[u.point * 3 + 1]) * u.h[1] + (g.pos[nb * 3 + 2] - g.pos[u.point * 3 + 2]) * u.h[2];
          if (dd > bestDot) {
            bestDot = dd;
            bestNb = nb;
          }
        }
        if (bestNb >= 0) {
          const distCm = Math.max(1, Math.trunc((isqrt(dist2([g.pos[bestNb * 3], g.pos[bestNb * 3 + 1], g.pos[bestNb * 3 + 2]], [g.pos[u.point * 3], g.pos[u.point * 3 + 1], g.pos[u.point * 3 + 2]])) * PLANET_RADIUS_M * 100) / R));
          const grade = Math.trunc(((this.heightAt(bestNb) - this.heightAt(u.point)) * 1000) / distCm);
          if (grade > 0) want = Math.trunc((want * Math.max(RU.minUphill, 1000 - Math.trunc((grade * RU.uphillK) / 1000))) / 1000);
        }
      }
      // Step 7c: wading (ground below sea level) is slower.
      // (Step 91: not on the Lily Lagoon's giant pads, which bear a person: walked at full speed.)
      u.wading = !(u.floatT > this.tickNo) && this.mire[u.point] !== 2 && (this.below(u.p, u.point, 0) || this.spells.flooded(u.point));
      if (u.wading) want = Math.trunc((want * RU.wadePct) / 100);
      // Dune sand (step 81; not a salt pan's crust), jungle undergrowth (83), snow (86), the Mirefen's mud (90), loose
      // stone (96) and loose shore sand (98) are slower going; open savanna grass (85) and firm shore sand quicker.
      else {
        const pct = this.groundPct(u.point);
        if (pct !== 100) want = Math.trunc((want * pct) / 100);
      }
      // Speed changes smoothly.
      if (u.speed < want) u.speed = Math.min(want, u.speed + RU.accel);
      else u.speed = Math.max(want, u.speed - Math.trunc((RU.accel * 3) / 2));
      if (shuffleIn) step = shuffleIn;
      if (u.speed > 0 && !step) step = [Math.trunc((u.h[0] * u.speed) / Q), Math.trunc((u.h[1] * u.speed) / Q), Math.trunc((u.h[2] * u.speed) / Q)];
      if (step) {
        const np = onSphere([u.p[0] + step[0], u.p[1] + step[1], u.p[2] + step[2]]);
        const point = this.graph.nearest(np, u.point);
        if (this.deep(np, point) || (life && this.safe[point] !== u.village)) {
          // Never walks into deep water (step 7c: shallow water is waded), and village life never leaves the friendly
          // area: stop (a stroller stands instead).
          u.speed = 0;
          if (life && u.walking) this.arrived(u);
          // Step 230: with no way there on foot, its walk ends at the water.
          if (u.noWay) u.stuck = RU.stuckTicks * 6;
          // Step 230: held up by deep water beside its way (a ford, pushed off it): from the nearest point of the way on.
          if (u.path && u.pathI < u.path.length) {
            let near = u.pathI, nd = this.graph.d2(u.path[near], u.p);
            for (let k = Math.max(0, u.pathI - 2 * PATHING.lookAhead); k < u.pathI; k++) {
              const dk = this.graph.d2(u.path[k], u.p);
              if (dk < nd) { nd = dk; near = k; }
            }
            // (Held up there again and again: no way after all.)
            if ((near < u.pathI || u.care !== near) && (u.turns = (u.turns ?? 0) + 1) > 40) {
              u.path = null;
              u.noWay = true;
            } else if (near < u.pathI || u.care !== near) {
              u.pathI = u.losAt = u.care = near;
              u.losPath = u.path;
              u.losFrom = undefined;
              u.best = 1 << 30;
              u.stuck = 0;
            }
          }
        } else {
          u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
          u.point = point;
        }
      }
      u.action = u.speed === 0 ? IDLE : u.running ? RUNNING : WALKING;
    }
    // ---- push overlaps apart. Each pass: out of obstacles first (those units are pinned), then bodies apart (a
    // pinned body does not move; a carrier moves a quarter as much as the other). Up to eight passes untangle a jam
    // (most ticks need one or two). A Kin in village life is not pushed out of its friendly area.
    const minD = 2 * RU.bodyR;
    const pinned = new Uint8Array(list.length);
    // Step 18 (cost only, same result): a pair is checked again only if one of the two moved since it was last
    // checked (`cur`: moved in the last pass or so far in this one), and only someone who moved is checked against
    // the obstacles again. A pair that neither moved since cannot have changed, so the result is the same as checking
    // everyone every pass; a crowd that has settled no longer costs eight full passes.
    let cur = new Uint8Array(list.length).fill(1);
    let nxt = new Uint8Array(list.length);
    // Step 45 (cost only, same result): the points holding someone who moved (cur), so a unit that has not moved and
    // has nobody who moved on its point or the points round it skips its pair checks (they would all be skipped).
    const dirty = this.dirty, dl = this.dirtyList, bpt = this.bpt, g = this.graph;
    const setDirty = (k: number): void => {
      const q = bpt[k];
      if (q >= 0 && !dirty[q]) { dirty[q] = 1; dl.push(q); }
    };
    const nearDirty = (q: number): boolean => {
      if (dirty[q]) return true;
      for (let n = g.nStart[q]; n < g.nStart[q + 1]; n++) if (dirty[g.nList[n]]) return true;
      return false;
    };
    const mark = (k: number): void => {
      cur[k] = 1;
      nxt[k] = 1;
      setDirty(k);
    };
    const shove = (u: Unit, by: Unit, k: number, np: V): void => {
      if (u.order === ORDER_WANDER && this.safe[this.graph.nearest(np, u.point)] !== u.village) return;
      if (u.p[0] === np[0] && u.p[1] === np[1] && u.p[2] === np[2]) return;
      // Step 230: one's own side pushes nobody under (enemies do, and blows and spells throw people in).
      if (by.village === u.village && this.deep(np, u.point) && !(u.floatT > this.tickNo)) return;
      u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
      mark(k);
    };
    for (let pass = 0; pass < 8; pass++) {
      for (let k = 0; k < list.length; k++) {
        const u = list[k];
        if (!cur[k]) continue; // not moved: the same obstacles, the same pin, the same point
        pinned[k] = 0;
        if (u.state !== ALIVE || u.eve === EVE_INSIDE || u.inside || u.vessel || u.way) continue;
        for (const map of this.maps)
          for (const o of map.near(u.point)) {
            const cx = map.x[o], cy = map.y[o], cz = map.z[o];
            const rr = map.r[o] + RU.bodyR;
            const dx = u.p[0] - cx, dy = u.p[1] - cy, dz = u.p[2] - cz;
            const d2v = dx * dx + dy * dy + dz * dz;
            if (d2v >= (rr + 4) * (rr + 4)) continue;
            pinned[k] = 1;
            if (d2v >= rr * rr) continue;
            const d = Math.max(1, isqrt(d2v));
            const out = rr - d + 2;
            const np = onSphere([u.p[0] + Math.trunc((dx * out) / d), u.p[1] + Math.trunc((dy * out) / d), u.p[2] + Math.trunc((dz * out) / d)]);
            if (np[0] !== u.p[0] || np[1] !== u.p[1] || np[2] !== u.p[2]) mark(k);
            u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
          }
        u.point = this.graph.nearest(u.p, u.point);
        // Step 7c: someone doing an action holds its place (others step round it).
        if ((u.order === ORDER_ACT && u.acting) || (u.order === ORDER_CHOP && u.job === JOB_CUT) || (u.order === ORDER_BUILD && (u.acting || u.job === JOB_CUT)) || (u.order === ORDER_GATHER && u.acting)) pinned[k] = 1;
        // Step 8: so do the dancers and those sitting at the fire.
        if ((u.eve === EVE_DANCE && u.acting) || (u.eve === EVE_SEAT && !u.walking) || (u.acting && this.sentToFire(u))) pinned[k] = 1;
        // Step 10b: a warrior standing its ground, or striking a dummy, holds its place.
        if ((u.hold && !u.walking) || (u.order === ORDER_ATTACK && u.acting) || this.casting(u)) pinned[k] = 1;
      }
      this.bucket();
      for (const q of dl) dirty[q] = 0;
      dl.length = 0;
      for (let k = 0; k < list.length; k++) if (cur[k]) setDirty(k);
      let moved = 0;
      for (let k = 0; k < list.length; k++) {
        const u = list[k];
        if (u.state !== ALIVE || u.eve === EVE_INSIDE || u.inside || u.vessel || u.way) continue;
        if (!cur[k] && !nearDirty(u.point)) continue;
        this.forNearAfter(u.point, k, (o) => {
          if (o <= k || (!cur[k] && !cur[o])) return;
          const w = list[o];
          const dx = w.p[0] - u.p[0], dy = w.p[1] - u.p[1], dz = w.p[2] - u.p[2];
          const d2v = dx * dx + dy * dy + dz * dz;
          if (d2v >= minD * minD) return;
          let d = isqrt(d2v);
          let nx = dx, ny = dy, nz = dz;
          if (d === 0) {
            let n: V = scaleTo(crossR(u.p, u.h), Q);
            d = Q;
            if (len(n) === 0) n = [Q, 0, 0];
            nx = n[0]; ny = n[1]; nz = n[2];
          }
          const over = minD - isqrt(d2v) + 2;
          // Share of the push that u takes, in quarters.
          let shareU = u.carrying === w.carrying ? 2 : u.carrying ? 1 : 3;
          if (pinned[k] && !pinned[o]) shareU = 0;
          else if (pinned[o] && !pinned[k]) shareU = 4;
          const mu = Math.trunc((over * shareU) / 4), mw = over - mu;
          if (mu) shove(u, w, k, onSphere([u.p[0] - Math.trunc((nx * mu) / d), u.p[1] - Math.trunc((ny * mu) / d), u.p[2] - Math.trunc((nz * mu) / d)]));
          if (mw) shove(w, u, o, onSphere([w.p[0] + Math.trunc((nx * mw) / d), w.p[1] + Math.trunc((ny * mw) / d), w.p[2] + Math.trunc((nz * mw) / d)]));
          moved++;
        });
      }
      // Points: everyone after the first pass (as before); after that only those who moved (the walk to the nearest
      // point from where it already is gives the same point).
      for (let k = 0; k < list.length; k++) if (pass === 0 || nxt[k]) list[k].point = this.graph.nearest(list[k].p, list[k].point);
      if (!moved) break;
      this.bucket();
      const t = cur;
      cur = nxt;
      nxt = t;
      nxt.fill(0);
    }
    // Step 7c: a unit that ends the tick in deep water (pushed there, or the ground changed under it) drowns.
    for (const u of list) if ((u.state === ALIVE || u.state === DOWN) && !(u.floatT > this.tickNo) && !u.vessel && !this.afloat(u) && this.deep(u.p, u.point)) this.drown(u);
    // Step 14e: a unit on live mire is swallowed (it drowns in the mud), and that patch of mud is spent.
    if (this.spells.mirePts.length)
      for (const u of list)
        if ((u.state === ALIVE || u.state === DOWN) && !(u.floatT > this.tickNo) && !u.vessel && this.spells.mireAt(u.point)) {
          this.spells.spendMire(u.point);
          this.drown(u);
        }
    // Step 92: an Ashlands hot vent scalds whoever stands on it (not a balloon's crew, not someone afloat).
    if (this.tickNo % ASH_RULES.ventEveryTicks === 0 && this.vent.includes(1))
      for (const u of list)
        if (u.state === ALIVE && u.point >= 0 && this.vent[u.point] && !u.vessel && !(u.floatT > this.tickNo) && !this.casting(u)) this.hurtUnit(u, ASH_RULES.ventHurt, null, u.p);
    if (this.ringsToFix.size) this.fixRings();
    this.tickNo++;
    this.version++;
  }

  // ---------------------------------------------------------------- step 16a: canoes and balloons

  /** How high above the ground (cm) someone is: a balloon's basket (0 on the ground, on the water, or not aboard). */
  altOf(u: Unit): number {
    if (!u.vessel) return 0;
    const v = this.vessels.byId(u.vessel);
    if (!v || v.kind !== BALLOON) return 0;
    return Math.max(0, v.altCm - Math.max(0, this.heightAt(v.point)));
  }

  /** A finished Dock or Balloon Hut that can make vessels. */
  yardReady(b: Building | undefined): b is Building {
    return !!b && (b.type === DOCK || b.type === BALLOON_HUT) && b.progress >= PROGRESS_FULL && b.state !== DESTROYED;
  }

  /** Where a Kin making a vessel stands (just outside the plot, which paths can't cross): behind a Dock's shed, at a Balloon Hut's ramp. */
  private yardSpot(b: Building): V {
    const f = this.siteFrame(b);
    return b.type === DOCK ? Units.local(f, 0, -(this.plotHalfCm(b, f) + 120)) : Units.local(f, 0, this.plotHalfCm(b, f) + 120);
  }

  /** Step 187: the Kin making a vessel at a Dock or Balloon Hut (or on the way to), the furthest on first. */
  makersAt(building: number): Unit[] {
    return this.list.filter((u) => u.craft === building && u.state === ALIVE).sort((a, b) => b.craftT - a.craftT || (a.order === ORDER_NONE ? 0 : 1) - (b.order === ORDER_NONE ? 0 : 1) || a.id - b.id);
  }

  /** Step 187: how many more vessels can be begun at a Dock or Balloon Hut now (the yard's most, and the tribe's). */
  yardRoom(b: Building): number {
    const v = this.villageOfSite(b);
    let here = 0, all = 0;
    for (const u of this.list) {
      if (!u.craft || u.state !== ALIVE || u.village !== v) continue;
      all++;
      if (u.craft === b.id) here++;
    }
    return Math.max(0, Math.min(VESSEL.yardMost - here, VESSEL.perTribe - this.vessels.countOf(v) - all));
  }

  /** Sends a Kin to a Dock or Balloon Hut to make a vessel. */
  private sendMaker(u: Unit, b: Building): void {
    const spot = this.yardSpot(b);
    this.startMove(u, spot);
    // (A Dock can stand well away from the village: a longer search.)
    this.seek(u, spot, VESSEL.walkSearch);
    u.craft = b.id;
    u.craftT = 0;
    u.board = 0;
  }

  private vesselCommand(cmd: UnitCommand): void {
    const VS = this.vessels;
    switch (cmd.kind) {
      case 'craft': {
        const b = this.building(cmd.building);
        if (!this.yardReady(b)) return;
        // (Step 187: as many as there is room for; those already at it here go on with theirs.)
        let room = this.yardRoom(b);
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u || u.state !== ALIVE || u.type !== KIN || isWarrior(u) || u.role === ROLE_WANDERER || u.inside || u.listen || u.vessel) continue;
          if (u.craft === b.id || room <= 0) continue;
          if (u.village !== b.village && b.village >= 0) continue;
          this.sendMaker(u, b);
          room--;
        }
        return;
      }
      case 'yardCall': {
        const b = this.building(cmd.building);
        if (!this.yardReady(b)) return;
        const v = this.villageOfSite(b), spot = this.yardSpot(b);
        const free = this.list.filter((u) => u.village === v && this.trainable(u) && !u.craft && !u.board && !u.vessel && !u.inside && !u.listen && !u.moveIn && u.sickT <= this.tickNo && u.order !== ORDER_TRAIN && u.order !== ORDER_STAY);
        // The nearest idle Kin; then those on jobs of their own; then the rest (as a lodge's Train does).
        const rank = (u: Unit): number => (!u.log && (u.order === ORDER_WANDER || u.order === ORDER_NONE) ? 0 : u.self && !u.log ? 1 : 2);
        const by = free.map((u) => ({ u, r: rank(u), d: dist2(u.p, spot) })).sort((a, z) => a.r - z.r || a.d - z.d || a.u.id - z.u.id);
        for (const { u } of by.slice(0, Math.min(Math.max(1, cmd.count ?? 1), this.yardRoom(b)))) this.sendMaker(u, b);
        return;
      }
      case 'yardCancel': {
        const at = this.makersAt(cmd.building);
        const u = cmd.id ? at.find((w) => w.id === cmd.id) : at[at.length - 1];
        if (!u) return;
        u.craft = u.craftT = 0;
        this.goLife(u);
        return;
      }
      case 'board': {
        const v = VS.byId(cmd.vessel);
        if (!v || v.gone >= 0) return;
        const bp = VS.boardPoint(v);
        if (bp < 0) return;
        const at = VS.posOf(bp);
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u || u.state !== ALIVE || u.role === ROLE_WANDERER || u.inside || u.listen || u.vessel) continue;
          // Someone else's vessel can be taken only while it is empty.
          if (v.village !== u.village && VS.aboard(v) > 0) continue;
          this.startMove(u, at);
          this.seek(u, at, VESSEL.walkSearch);
          u.board = v.id;
          u.craft = 0;
        }
        return;
      }
      case 'sail': {
        const v = VS.byId(cmd.vessel);
        if (!v || v.gone >= 0 || v.village !== cmd.village || VS.aboard(v) === 0) return;
        if (!cmd.building || !this.siege(v, this.building(cmd.building))) VS.sail(v, onSphere(cmd.target));
        return;
      }
      case 'land': {
        const v = VS.byId(cmd.vessel);
        if (!v || v.gone >= 0 || v.village !== cmd.village || VS.aboard(v) === 0) return;
        if (v.kind === BALLOON) VS.send(v, v.p, THEN_LAND);
        else if (VS.shorePoint(v) >= 0) {
          VS.halt(v);
          this.emptyVessel(v, null);
        }
        return;
      }
      case 'spawnVessel': {
        const t = onSphere(cmd.at);
        const pt = this.pointOf(t);
        if (cmd.vkind === BOAT && !VS.floats(pt)) return;
        const e = this.basis(t);
        VS.make(cmd.vkind === BALLOON ? BALLOON : BOAT, cmd.village % this.terrain.villages.length, t, scaleTo(e[0], Q), pt, 0, this.tickNo);
        return;
      }
      default:
    }
  }

  /** Step 152: a vessel comes within range of an enemy building and its Emberthrowers throw at it. False: it can't. */
  private siege(v: Vessel, b: Building | undefined): boolean {
    if (!this.hittable(b) || this.villageOfSite(b) === v.village) return false;
    const VS = this.vessels;
    const embers = v.seats.filter((id) => id && this.byId(id)?.role === ROLE_EMBER);
    if (!embers.length) return false;
    const c = this.info(b).c;
    const far = unitsFromCm(COMBAT.fireRangeCm) + this.bRadius(b);
    if (dist2(v.p, c) > far * far) {
      // (Three quarters of the way out to its range, on the side it comes from.)
      const near = unitsFromCm((COMBAT.fireRangeCm * 3) >> 2) + this.bRadius(b);
      let to: V;
      if (v.kind === BALLOON) {
        const d = scaleTo(tangent([v.p[0] - c[0], v.p[1] - c[1], v.p[2] - c[2]], c), near);
        to = onSphere([c[0] + d[0], c[1] + d[1], c[2] + d[2]]);
      } else {
        const path = VS.search(v.point, (pt) => VS.floats(pt) && this.graph.d2(pt, c) <= near * near, (pt) => VS.floats(pt), VESSEL.searchMax);
        if (!path || !path.length) return false;
        to = VS.posOf(path[path.length - 1]);
      }
      if (!VS.sail(v, to)) return false;
    } else VS.halt(v);
    this.attackOrder(embers, 0, b.id);
    return true;
  }

  /** Each tick (before anyone walks): vessels made, boarded and moved; people aboard follow their seats; empty ones fall apart. */
  private vesselTick(): void {
    const T = this.tickNo;
    const VS = this.vessels;
    if (!VS.list.length && !this.list.some((u) => u.craft || u.board)) return;
    if (T % 10 === 5) this.cutForYards();
    for (const u of this.list) {
      if (u.craft) this.craftTick(u);
      if (u.board) this.boardTick(u);
    }
    VS.step(T);
    for (const v of VS.list) {
      if (v.gone >= 0) continue;
      for (let k = 0; k < v.seats.length; k++) {
        const id = v.seats[k];
        if (!id) continue;
        const u = this.byId(id);
        if (!u || u.vessel !== v.id || u.state !== ALIVE) {
          v.seats[k] = 0;
          if (u && u.vessel === v.id) this.unseat(u);
          continue;
        }
        const p = VS.seatPos(v, k);
        u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
        u.h[0] = v.h[0]; u.h[1] = v.h[1]; u.h[2] = v.h[2];
        u.point = this.graph.nearest(p, v.point);
        u.speed = 0;
        u.action = IDLE;
      }
      if (VS.aboard(v) > 0) v.emptySince = -1;
      else {
        // Step 212 (Elliott): by its tribe's own Dock or Balloon Hut it never falls apart; the time runs only away from there.
        if (v.emptySince < 0 || ((T + v.id) % 10 === 0 && this.atHome(v))) v.emptySince = T;
        // (Step 152: not while someone is on the way to climb in.)
        if (T - v.emptySince >= VESSEL.decayTicks && !this.list.some((u) => u.board === v.id)) VS.wreck(v, T);
      }
      if (v.arrived) {
        v.arrived = false;
        const then = v.then;
        v.then = THEN_NONE;
        if (then === THEN_LAUNCH) this.emptyVessel(v, null, true);
        else if (then === THEN_ASHORE) this.emptyVessel(v, [v.ashore[0], v.ashore[1], v.ashore[2]]);
        else if (then === THEN_LAND) this.emptyVessel(v, null);
      }
    }
  }

  /** Step 212: an empty vessel by a finished Dock (a canoe) or Balloon Hut (a balloon) of the tribe it belongs to, or still where its maker left it. */
  atHome(v: Vessel): boolean {
    const near = unitsFromCm(VESSEL.homeCm), type = v.kind === BOAT ? DOCK : BALLOON_HUT;
    for (const b of this.buildings.list) {
      if (b.type !== type || !this.yardReady(b) || this.villageOfSite(b) !== v.village) continue;
      if ((!v.used && v.home === b.id) || dist2(this.info(b).c, v.p) <= near * near) return true;
    }
    return false;
  }

  /** A Kin making a vessel: walks to the yard, works there, then takes the new vessel out to a free place. */
  private craftTick(u: Unit): void {
    const b = this.building(u.craft);
    if (!this.yardReady(b) || u.state !== ALIVE || u.vessel || (u.order !== ORDER_MOVE && u.order !== ORDER_NONE)) {
      u.craft = 0;
      u.craftT = 0;
      return;
    }
    if (u.order === ORDER_MOVE) return;
    const spot = this.yardSpot(b);
    if (dist2(u.p, spot) > unitsFromCm(450) * unitsFromCm(450)) {
      // Could not get there.
      u.craft = 0;
      u.craftT = 0;
      return;
    }
    const kind = b.type === DOCK ? BOAT : BALLOON;
    if (u.craftT === 0) {
      u.face[0] = this.info(b).c[0]; u.face[1] = this.info(b).c[1]; u.face[2] = this.info(b).c[2];
    }
    if (this.vessels.countOf(u.village) >= VESSEL.perTribe) {
      u.craft = 0;
      u.craftT = 0;
      return this.goLife(u);
    }
    // Step 152: it takes wood, which comes to the yard a log at a time while someone works there; a vessel is finished
    // once there is enough for it (they wait). What is over stays at the yard for the next one.
    // Step 212: one that waits for its last logs looks every tick, or the builders got them first for minutes on end.
    const waits = u.craftT + 1 >= VESSEL.craftTicks[kind];
    if (waits || this.tickNo % 10 === 0) this.stockYard(b, u.village, VESSEL.wood[kind]);
    if (waits) {
      const has = this.yardWood.get(b.id) ?? 0;
      if (has < VESSEL.wood[kind]) return;
      this.yardWood.set(b.id, has - VESSEL.wood[kind]);
    }
    if (++u.craftT < VESSEL.craftTicks[kind]) return;
    u.craft = 0;
    u.craftT = 0;
    const VS = this.vessels;
    const f = this.siteFrame(b);
    let v: Vessel;
    if (kind === BOAT) {
      // Off the end of the pier, then along the shore to a free mooring.
      const tip = this.pointOf(Units.local(f, 0, this.plotHalfCm(b, f)));
      const start = VS.floatNear(tip);
      if (start < 0) return this.goLife(u);
      v = VS.make(BOAT, u.village, VS.posOf(start), f.z, start, b.id, this.tickNo);
      this.seat(u, v, 2);
      const moor = VS.mooring(start, v);
      if (moor >= 0 && moor !== start && VS.send(v, VS.posOf(moor), THEN_LAUNCH)) return;
      this.emptyVessel(v, null, true);
    } else {
      // Up off the deck, and down again on open ground near by, clear of other balloons.
      v = VS.make(BALLOON, u.village, f.c, f.z, this.pointOf(f.c), b.id, this.tickNo);
      this.seat(u, v, 0); // (step 152: it sat on a third seat, which the basket then kept)
      const spot = this.balloonPark(f.c, v);
      if (spot >= 0 && VS.send(v, VS.posOf(spot), THEN_LAUNCH)) return;
      this.emptyVessel(v, null, true);
    }
  }

  /** Step 152: logs waiting at each Dock and Balloon Hut (building id) for the vessels made there. */
  readonly yardWood = new Map<number, number>();

  /**
   * Step 187: once a second: the logs a tribe's vessels still need beyond what lies in its stores. A few Kin cut them
   * (idle ones, else ones on jobs of their own), day or night; stockYard then takes them to the yard. Before, nobody
   * did: with an empty woodpile the makers stood at the yard for ever.
   */
  private cutForYards(): void {
    for (let v = 0; v < this.terrain.villages.length; v++) {
      if (!this.busy[v]) continue;
      let short = 0;
      let at: Building | null = null;
      for (const b of this.buildings.list) {
        if (!this.yardReady(b) || this.villageOfSite(b) !== v) continue;
        const n = this.makersAt(b.id).length * VESSEL.wood[b.type === DOCK ? BOAT : BALLOON] - (this.yardWood.get(b.id) ?? 0);
        if (n <= 0) continue;
        short += n;
        at ??= b;
      }
      if (!at) continue;
      short -= this.woods.wood[v & 3];
      for (const u of this.list) if (u.village === v && u.self === 1 && u.order === ORDER_CHOP && u.state === ALIVE) short--;
      if (short <= 0) continue;
      const pile = this.nearStore(v, this.info(at).c);
      if (!pile) continue;
      const can = this.list.filter((u) => u.village === v && this.trainable(u) && !u.log && !u.basket && !u.craft && !u.board && !u.vessel && !u.inside && !u.listen && !u.moveIn && u.sickT <= this.tickNo && (u.order === ORDER_WANDER || (u.self === 1 && u.order === ORDER_BUILD)));
      const by = can.map((u) => ({ u, r: u.order === ORDER_WANDER ? 0 : 1, d: dist2(u.p, pile.drop) })).sort((a, z) => a.r - z.r || a.d - z.d || a.u.id - z.u.id);
      let n = Math.min(short, VESSEL.cutters);
      for (const { u } of by) {
        if (n <= 0) break;
        const t = this.treeFor(pile.drop, unitsFromCm(BUILD.chopForSiteCm));
        if (t < 0) break;
        this.clearWork(u, false);
        this.stopAct(u);
        this.leaveLife(u);
        u.order = ORDER_CHOP;
        u.self = 1;
        if (!this.goTree(u, t)) this.goLife(u);
        n--;
      }
    }
  }

  /** One log more for the yard from the nearest store that has one (before the builders get it), while it has not enough for all its makers. */
  private stockYard(b: Building, v: number, each: number): void {
    const has = this.yardWood.get(b.id) ?? 0;
    let makers = 0;
    for (const u of this.list) if (u.craft === b.id && u.order === ORDER_NONE) makers++;
    if (has >= makers * each) return;
    const st = this.nearStore(v, this.info(b).c);
    if (!st || !this.takeWood(st)) return;
    this.woods.builtIn++;
    this.yardWood.set(b.id, has + 1);
  }

  /** A dry place 10-25 m from c, clear of buildings and of other balloons (a grid point), or -1. */
  private balloonPark(c: readonly number[], self: Vessel): number {
    const VS = this.vessels;
    const lo = unitsFromCm(1000), hi = unitsFromCm(2500), gap = unitsFromCm(VESSEL.mooringGapCm);
    const path = VS.search(this.pointOf(c), (pt) => {
      const p = VS.posOf(pt);
      const d = dist2(p, c);
      if (d < lo * lo || d > hi * hi || !VS.dry(pt) || this.hutAt(pt)) return false;
      for (const o of VS.list) if (o !== self && o.gone < 0 && dist2(o.target ?? o.p, p) < gap * gap) return false;
      return true;
    }, () => true, 3000);
    if (!path) return -1;
    return path.length ? path[path.length - 1] : -1;
  }

  /** Whether a building's plot covers this grid point. */
  private hutAt(pt: number): boolean {
    const g = this.graph;
    const face = g.face[pt], idx = g.idx[pt];
    const i = idx % (N + 1), j = Math.trunc(idx / (N + 1));
    return this.buildings.occupiedAt(face, i, j) || this.buildings.occupiedAt(face, i - 1, j) || this.buildings.occupiedAt(face, i, j - 1) || this.buildings.occupiedAt(face, i - 1, j - 1);
  }

  /** On its way to climb in: once close, it sits in the first free seat (an empty vessel of another tribe becomes its tribe's). */
  private boardTick(u: Unit): void {
    const VS = this.vessels;
    const v = VS.byId(u.board);
    if (!v || v.gone >= 0 || u.state !== ALIVE || u.vessel || (u.order !== ORDER_MOVE && u.order !== ORDER_NONE)) {
      u.board = 0;
      return;
    }
    const bp = VS.boardPoint(v);
    if (bp < 0) {
      u.board = 0;
      return;
    }
    const near = unitsFromCm(VESSEL.boardCm);
    const close = dist2(u.p, VS.posOf(bp)) <= near * near || (v.kind === BOAT && dist2(u.p, v.p) <= unitsFromCm(VESSEL.shoreCm + VESSEL.boardCm) * unitsFromCm(VESSEL.shoreCm + VESSEL.boardCm));
    if (!close) {
      if (u.order === ORDER_NONE) u.board = 0; // got as near as it could
      return;
    }
    const k = v.seats.indexOf(0);
    if (k < 0 || (v.village !== u.village && VS.aboard(v) > 0)) {
      u.board = 0;
      if (u.order === ORDER_MOVE) this.halt(u);
      return;
    }
    if (v.village !== u.village) {
      // Stolen: it is theirs now.
      v.village = u.village;
      VS.version++;
    }
    v.used = true;
    this.seat(u, v, k);
  }

  /** Stops where it stands (no order). */
  private halt(u: Unit): void {
    u.order = ORDER_NONE;
    u.walking = false;
    u.running = false;
    this.unwait(u);
    u.path = null;
    this.setTarget(u, u.p);
  }

  /** Sits u in seat k of v. */
  private seat(u: Unit, v: Vessel, k: number): void {
    this.clearWork(u, true);
    this.stopAct(u);
    this.leaveLife(u);
    this.leaveWar(u);
    this.halt(u);
    u.queue.length = 0;
    u.speed = 0;
    u.tower = 0;
    u.onTower = false;
    u.hold = true;
    u.vessel = v.id;
    u.vSeat = k;
    u.board = 0;
    u.craft = 0;
    u.face[0] = u.face[1] = u.face[2] = 0;
    v.seats[k] = u.id;
    v.emptySince = -1;
    const p = this.vessels.seatPos(v, k);
    u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
    u.point = this.graph.nearest(p, v.point);
  }

  /** Takes u out of its vessel where it is (the caller puts it somewhere). */
  private unseat(u: Unit): void {
    const v = this.vessels.byId(u.vessel);
    if (v) for (let k = 0; k < v.seats.length; k++) if (v.seats[k] === u.id) v.seats[k] = 0;
    u.vessel = 0;
    u.vSeat = -1;
    u.hold = false;
    // A body left over deep water sinks.
    if (u.state === DEAD && this.deep(u.p, u.point)) u.state = DROWNED;
  }

  /** Where people step out of a vessel: a canoe's shore, beside a landed balloon. -1: nowhere (they stay aboard). */
  private landingPoint(v: Vessel): number {
    if (v.kind === BALLOON) return v.grounded ? v.point : -1;
    return this.vessels.shorePoint(v);
  }

  /**
   * Step 238: whether someone put on a grid point stands there, with a hand's width to spare: people drown by the mix of
   * heights round them, so on a cliff's edge or a steep bank the point itself can be dry and still drown them.
   */
  private footing(pt: number): boolean {
    return !this.paths.blocked[pt] && !this.below(this.vessels.posOf(pt), pt, VESSEL.wadeCm - PATHING.deepCm);
  }

  /** Step 238: every point one can walk to from here (kept for the rest of the tick: a fleet is often sent to one shore). */
  private landRound(pt: number): Uint8Array {
    if (this.landAt.tick !== this.tickNo) this.landAt = { tick: this.tickNo, all: [] };
    const known = this.landAt.all.find((r) => r[pt]);
    if (known) return known;
    const r = this.paths.reachFrom(pt);
    this.landAt.all.push(r);
    return r;
  }
  private landAt: { tick: number; all: Uint8Array[] } = { tick: -1, all: [] };

  /**
   * Step 152: where n people climb out of a canoe: each on a grid point of its own, clear of the deep (packed on the one
   * nearest point, they pushed each other off the edge and drowned). Step 238: only up ground they could have walked.
   */
  private wadeOut(lp: number, n: number): number[] {
    const g = this.graph, out: number[] = [], seen = new Set<number>([lp]), q = [lp];
    for (let k = 0; k < q.length && k < 400 && out.length < n; k++) {
      if (this.footing(q[k])) out.push(q[k]);
      for (let e = g.nStart[q[k]]; e < g.nStart[q[k] + 1]; e++) {
        const nb = g.nList[e];
        if (seen.has(nb) || !this.vessels.walkable(nb) || !this.paths.canStep(q[k], nb)) continue;
        seen.add(nb);
        q.push(nb);
      }
    }
    return out.length ? out : [lp];
  }

  /**
   * Everyone gets out (a canoe at the shore, a landed balloon). walkTo: where they then walk (sent ashore); else they
   * stand there. maker: the Kin who made it goes back to its day.
   */
  private emptyVessel(v: Vessel, walkTo: V | null, maker = false): void {
    let lp = this.landingPoint(v);
    if (lp < 0) {
      // Step 238: no shore here one could climb: they stay aboard. (Whoever made it steps back onto the Dock's landward side.)
      const b = maker ? this.building(v.home) : undefined;
      if (!b) return;
      lp = this.pointOf(this.yardSpot(b));
    }
    const at = this.vessels.posOf(lp);
    const e = this.basis(at);
    const slots = Units.hexSlots(6, UNIT_RULES.groupSpacing);
    const ashore = v.kind === BOAT ? this.wadeOut(lp, v.seats.length) : [];
    let n = 0;
    const walk: number[] = [];
    for (let k = 0; k < v.seats.length; k++) {
      const u = this.byId(v.seats[k]);
      if (!u) continue;
      v.seats[k] = 0;
      if (u.vessel !== v.id) continue;
      this.unseat(u);
      // Beside a balloon's basket (it stands where the balloon is); at a canoe's shore point.
      const [a, b] = slots[Math.min(slots.length - 1, n++)];
      const side = v.kind === BALLOON ? unitsFromCm(160) : 0;
      const p = this.offset(at, e, a + side, b);
      const pt = this.graph.nearest(p, lp);
      const here = v.kind === BOAT ? this.vessels.posOf(ashore[Math.min(ashore.length - 1, n - 1)]) : this.deep(p, pt) ? at : p;
      u.p[0] = here[0]; u.p[1] = here[1]; u.p[2] = here[2];
      u.point = this.graph.nearest(here, lp);
      if (this.casting(u)) {
        // Step 186: put ashore mid-cast she casts on, and walks after.
        this.setTarget(u, u.p);
        if (walkTo) u.later = [{ kind: 'moveUnits', ids: [u.id], target: this.offset(walkTo, this.basis(walkTo), a, b) }];
        continue;
      }
      this.halt(u);
      if (maker) this.goLife(u);
      else if (walkTo) walk.push(u.id);
      else if (u.type === KIN && !isWarrior(u)) this.goLife(u);
    }
    // Step 238: they walk on as any group does (each to a place it can stand on).
    if (walkTo && walk.length) this.apply({ kind: 'moveUnits', ids: walk, target: walkTo });
    this.vessels.version++;
  }

  /** The closest two bodies come (centre distance, units), and the deepest any body is inside an obstacle (units). For tests. */
  // ---------------------------------------------------------------- step 11a: fighting

  /** Fireballs in flight, blows on their way, where fireballs landed (last 5 s), Kin and warriors converted so far. */
  readonly balls: Ball[] = [];
  private readonly blows: Blow[] = [];
  readonly impacts: Impact[] = [];
  /** Spell book batch 4: phantoms that vanished (where, when), for the view's puff. */
  readonly pops: Impact[] = [];
  /** Spell book batch 5: Spirit Gates open, Night Drakes hunting, and people moved by a Spirit Step or a Gate (from,
   * to, when) for the view's flash at both ends. */
  readonly gates: Gate[] = [];
  readonly drakes: Drake[] = [];
  /** Step 170: Night Drakes shot down lately (for the drawing). */
  readonly drakesDown: { readonly id: number; readonly p: V; readonly at: number }[] = [];
  readonly jumps: { readonly a: V; readonly b: V; readonly at: number; /** Step 166: which spell (SPELL_STEP, SPELL_GATHER), and everyone it took with each one's own way. */ readonly spell: number; readonly who: readonly { id: number; a: V; b: V }[] }[] = [];
  /** Spell book batch 6: the Last Gathering (its ring's middle, who cast it, when, the winning tribe: -1 not yet,
   * -2 nobody left), or null. */
  gathering: { readonly at: V; readonly village: number; readonly t0: number; winner: number; ended: number; readonly ringCm: number } | null = null;
  conversions = 0;
  private nextBall = 1;
  /** Spiritcallers coming back: village and tick. */
  private readonly callerBack: { village: number; at: number }[] = [];
  /** Step 152: mana taken by felling a Spiritcaller (milli-mana; the newest 8, for the interface's messages). */
  readonly plunders: { by: number; from: number; milli: number; at: number }[] = [];
  /** Step 16b: how many times each village's Spiritcaller has died. */
  readonly callerDeaths: number[] = [];

  /** Step 15b: ticks until a village's fallen Spiritcaller comes back, or -1 (none on the way). */
  callerReturn(v: number): number {
    for (const c of this.callerBack) if (c.village === v) return Math.max(0, c.at - this.tickNo);
    return -1;
  }
  /** Bodies that can be fought this tick (alive or down, outside), and the armed among them (warriors, Spiritcallers). */
  private fighters: Unit[] = [];
  private armed: Unit[] = [];
  /**
   * Step 45: the fighters in a coarse 3D grid (cells FGRID_CM wide), filled with fighters and armed each tick, so an
   * enemy search looks at the units near it, not all 800. Searches add FGRID_PAD_CM for anyone who moved since.
   * Every search keeps its exact rule (nearest, ties by the lower id), so the result does not depend on the order.
   */
  private readonly fGrid = new Map<number, Unit[]>();
  private readonly fArmed = new Set<Unit>();
  private fCell = 1;
  private fillFighterGrid(): void {
    for (const a of this.fGrid.values()) a.length = 0;
    this.fArmed.clear();
    this.fCell = unitsFromCm(FGRID_CM);
    const C = this.fCell;
    for (const w of this.fighters) {
      const k = fKey(Math.floor(w.p[0] / C), Math.floor(w.p[1] / C), Math.floor(w.p[2] / C));
      let a = this.fGrid.get(k);
      if (!a) this.fGrid.set(k, (a = []));
      a.push(w);
    }
    for (const w of this.armed) this.fArmed.add(w);
  }
  /** Calls fn for every fighter whose grid cell lies within r (+ the pad) of p. */
  private nearFighters(p: readonly number[], r: number, fn: (w: Unit) => void): void {
    const C = this.fCell, R2 = r + unitsFromCm(FGRID_PAD_CM);
    const x0 = Math.floor((p[0] - R2) / C), x1 = Math.floor((p[0] + R2) / C);
    const y0 = Math.floor((p[1] - R2) / C), y1 = Math.floor((p[1] + R2) / C);
    const z0 = Math.floor((p[2] - R2) / C), z1 = Math.floor((p[2] + R2) / C);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const a = this.fGrid.get(fKey(x, y, z));
      if (a) for (const w of a) fn(w);
    }
  }
  /** Step 25 (COMBAT2): melee attackers per enemy this tick, and each village's living Spiritcaller. */
  private pairs = new Map<number, number>();
  private callers = new Map<number, Unit>();
  /** Step 25: what the new rules did since the last 'combatRules' command (the Combat Arena's result line). */
  readonly arenaStats = { blocks: 0, flanks: 0, backstabs: 0, firstStrikes: 0, routs: 0 };
  /** Buildings' reach from their centre (units), worked out once. */
  private readonly bRad = new Map<number, number>();
  /** Each building's last tick hit (the interface's under-attack ping). */
  readonly buildingHurt = new Map<number, number>();
  /** Step 233: what struck buildings in the last second, for drawing only: no rule reads it. The tick, the building, where it
   *  came from (null: from nowhere, as an earthquake), how much of the building's health it took (per 1000), and what it was. */
  readonly struckB: { at: number; b: number; from: readonly number[] | null; cost: number; how: 'blow' | 'fire' | 'spell' | 'inside' }[] = [];

  /** Full health. */
  hpMax(u: Unit): number {
    return u.type === CALLER ? COMBAT.callerHp : COMBAT.hp[u.role] ?? COMBAT.hp[0];
  }

  /** Whether a is b's enemy: another tribe, not a Wanderer; a Shade disguised as a's tribe is not seen as one. */
  hostile(a: Unit, b: Unit): boolean {
    if (a.tribe === b.tribe || a.role === ROLE_WANDERER || b.role === ROLE_WANDERER) return false;
    // Spell book batch 2: someone under a Mist Veil is not seen.
    // Step 152: but a Truthsinger feels one within its chant.
    if (this.veiled(b) && !(a.role === ROLE_SINGER && dist2(a.p, b.p) <= CHANT_U * CHANT_U)) return false;
    // Step 154: nor a Shade on its Lookout, until someone of that tribe has noticed it.
    if (this.onLookout(b, a.tribe)) return false;
    // Step 68: in a waterfall's spray or (step 69) wading in a reed bed, unseen until they attack.
    if (this.cover && this.cover[b.point] === 1 && this.tickNo - b.swing > RIVERS.mistRevealTicks) return false;
    // Step 83: in jungle undergrowth, unseen from further than a few metres until they attack.
    if (b.point >= 0 && this.undergrowth[b.point] === 1 && this.tickNo - b.swing > RIVERS.mistRevealTicks && dist2(a.p, b.p) > HIDE_U * HIDE_U) return false;
    // Step 90: the same in the Mirefen's reeds and mist.
    if (b.point >= 0 && this.mire[b.point] === 1 && this.tickNo - b.swing > RIVERS.mistRevealTicks && dist2(a.p, b.p) > MIRE_HIDE_U * MIRE_HIDE_U) return false;
    return !(b.role === ROLE_SHADE && b.disguisedAs === a.tribe);
  }

  /** Whether a tribe cannot see someone standing in plain sight: under a Mist Veil (step 159), or a Shade on its Lookout. */
  hiddenFrom(u: Unit, tribe: number): boolean {
    return (u.tribe !== tribe && this.veiled(u)) || this.onLookout(u, tribe);
  }

  /** Step 159: under a Mist Veil now (the dead are seen again). */
  veiled(u: Unit): boolean {
    return u.veilT > this.tickNo && u.state !== DEAD && u.state !== DROWNED;
  }

  /** Step 154: whether a Shade on its Lookout is hidden from a tribe. */
  private onLookout(u: Unit, tribe: number): boolean {
    return u.lookout && u.tribe !== tribe && u.lookT >= SCOUT.settleTicks && !((u.noticed >> tribe) & 1);
  }

  /** Step 279 (Elliott): sitting before a Truthsinger of this tribe. Its own side lets them be until they have turned, unless its
   *  player sends someone at them after they sat down. */
  listensTo(t: Unit, tribe: number): boolean {
    return t.listen > 0 && t.state === ALIVE && this.byId(t.listen)?.tribe === tribe;
  }

  /** Step 279: whether a's side spares t: it listens to a's tribe, and a was not sent at it since it sat down. */
  private spares(a: Unit | null, tribe: number, t: Unit): boolean {
    return this.listensTo(t, tribe) && !(a && !a.auto && a.foeU === t.id && a.order === ORDER_ATTACK);
  }

  private fightable(u: Unit): boolean {
    return (u.state === ALIVE || u.state === DOWN) && !u.inside && u.eve !== EVE_INSIDE && !u.wayWet;
  }

  private armedUnit(u: Unit): boolean {
    return u.type === CALLER || isWarrior(u);
  }

  /** A building's reach from its centre (half the plot, units). */
  private bRadius(b: Building): number {
    let r = this.bRad.get(b.id);
    if (r === undefined) {
      r = unitsFromCm(this.plotHalfCm(b, this.siteFrame(b)));
      this.bRad.set(b.id, r);
    }
    return r;
  }

  /** A building that fighting can hurt. */
  private hittable(b: Building | undefined): b is Building {
    return !!b && b.state !== DESTROYED && b.type !== WOODPILE && (COMBAT.buildingHp[b.type] ?? 0) > 0 && b.progress > 0;
  }

  /** Melee reach (units, centre to centre). */
  private meleeReach(u: Unit): number {
    // (Step 211: standing her ground she can't step in, so she reaches whoever can reach her.)
    return unitsFromCm(u.type === CALLER ? (this.stands(u) ? COMBAT.callerStillCm : COMBAT.callerCm) : COMBAT.meleeCm[u.role] ?? COMBAT.meleeCm[0]);
  }

  /** Extra range from standing higher (cm): +1 m per 2 m, at most +4 m. */
  private heightBonusCm(from: number, to: number): number {
    return Math.max(0, Math.min(COMBAT.heightMaxCm, (this.heightAt(from) - this.heightAt(to)) >> 1));
  }

  /** How far u attacks a target on grid point `at` from (units): fireballs (with the height bonus), the chant, or melee. */
  private attackReach(u: Unit, at: number, singerChants: boolean): number {
    if (u.role === ROLE_EMBER) return unitsFromCm(COMBAT.fireRangeCm + (this.altOf(u) > 0 || u.onTower ? COMBAT.heightMaxCm : this.heightBonusCm(u.point, at)));
    if (u.role === ROLE_SINGER && singerChants) return unitsFromCm(COMBAT.chantCm - 50);
    return this.meleeReach(u);
  }

  /** The nearest enemy body within r of p (ties by id), optionally only the armed ones. */
  private nearestEnemy(u: Unit, p: readonly number[], r: number, armedOnly = false): Unit | undefined {
    let best: Unit | undefined, bd = r * r;
    this.nearFighters(p, r, (w) => {
      if (armedOnly && !this.fArmed.has(w)) return;
      if (w === u || !this.fightable(w) || !this.hostile(u, w)) return;
      if (w.vessel && u.role !== ROLE_EMBER) return;
      // Step 152: nobody breaks in on those their own Truthsinger is winning over.
      if (this.listensTo(w, u.tribe)) return;
      const d = dist2(p, w.p);
      if (d < bd || (d === bd && best && w.id < best.id)) {
        bd = d;
        best = w;
      }
    });
    return best;
  }

  private fightCommand(cmd: UnitCommand): void {
    switch (cmd.kind) {
      case 'chant':
        for (const u of this.warriorsOf(cmd.ids)) {
          if (u.role !== ROLE_SINGER || u.listen) continue;
          this.warOrder(u, ORDER_NONE);
          this.setTarget(u, u.p);
          this.setPost(u, u.p);
          u.chantOn = true;
        }
        break;
      case 'setFire': {
        const u = this.byId(cmd.id);
        const b = this.building(cmd.building);
        if (!u || u.state !== ALIVE || u.role !== ROLE_SHADE || u.listen || !b || !isKinBuilt(b.type) || b.state === DESTROYED || b.progress <= 0) return;
        this.errand(u, ERRAND_FIRE, b.id);
        break;
      }
      case 'repair': {
        const b = this.building(cmd.building);
        if (!b || b.state === DESTROYED) return;
        const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u && u.state === ALIVE && u.type === KIN && !isWarrior(u) && !u.listen);
        if (!us.length) return;
        if (b.fire > 0) {
          // Putting it out: they stand round it (the 7c ring) and beat the fire down; then they mend it.
          this.startAct({ kind: 'act', ids: us.map((u) => u.id), act: DO_BUILD, target: this.info(b).c, ringCm: Math.trunc((this.bRadius(b) * PLANET_RADIUS_M * 100) / R) + 90 });
          for (const u of us) u.douse = b.id;
        } else this.apply({ kind: 'build', ids: us.map((u) => u.id), site: b.id });
        break;
      }
      case 'spawnArmy': {
        const v = cmd.village % this.terrain.villages.length;
        const t = onSphere(cmd.at);
        const e = this.basis(t);
        let start = this.graph.locate(t);
        let made = 0;
        for (const [a, b] of Units.hexSlots(cmd.count * 3 + 30, unitsFromCm(130))) {
          if (made >= cmd.count) break;
          const p = this.offset(t, e, a, b);
          const point = this.graph.nearest(p, start);
          start = point;
          if (this.deep(p, point) || !this.free(p, point, unitsFromCm(10)) || this.crowded(p, 2 * UNIT_RULES.bodyR + unitsFromCm(10))) continue;
          const u = this.newUnit(v, p, scaleTo(tangent(e[0], p), Q), point, false);
          if (cmd.role > ROLE_KIN && cmd.role <= ROLE_SHADE) u.role = cmd.role;
          u.hp = this.hpMax(u);
          this.setPost(u, p);
          made++;
        }
        break;
      }
    }
  }

  /** The attack order on an enemy unit or building (any fighter; a disguised Shade can't attack). */
  private attackOrder(ids: readonly number[], unit: number, building: number): void {
    const foe = unit ? this.byId(unit) : undefined;
    const b = building ? this.building(building) : undefined;
    if (unit && (!foe || !this.fightable(foe))) return;
    if (building && !this.hittable(b)) return;
    for (const id of ids) {
      const u = this.byId(id);
      if (!u || u.state !== ALIVE || u.listen || u.role === ROLE_WANDERER || (u.role === ROLE_SHADE && u.disguisedAs >= 0)) continue;
      if (foe && (foe === u || foe.tribe === u.tribe)) continue;
      if (u.type === KIN && !isWarrior(u)) {
        this.clearWork(u, true);
        this.stopAct(u);
        this.leaveLife(u);
      }
      this.warOrder(u, ORDER_ATTACK);
      u.foeU = foe ? foe.id : 0;
      u.foeB = foe ? 0 : (b as Building).id;
      u.auto = false;
      u.resume = ORDER_NONE;
    }
  }

  /**
   * Step 185: whether u may take on this enemy by itself. An idle warrior only takes one that is near its place, or that
   * it can strike from where it stands, so it is never drawn away from where the player left it.
   */
  private nearPost(u: Unit, foe: Unit): boolean {
    // Step 211: a Spiritcaller on her way keeps going; idle, she only takes one she can strike without a step.
    if (u.type === CALLER && !u.gathered) {
      if (u.order === ORDER_MOVE) return false;
      if (u.order === ORDER_GUARD || u.order === ORDER_AMOVE) return true;
      const r = unitsFromCm(COMBAT.callerStillCm);
      return dist2(foe.p, u.p) <= r * r;
    }
    if (u.order !== ORDER_NONE || !isWarrior(u)) return true;
    const leash = unitsFromCm(COMBAT.leashCm), reach = this.attackReach(u, foe.point, false);
    return dist2(foe.p, u.post) <= leash * leash || dist2(foe.p, u.p) <= reach * reach;
  }

  /**
   * Step 211 (Elliott: "the Shaman should not move on her own"): a Spiritcaller with no order to fight stands her ground:
   * she strikes back at whoever comes within reach and never takes a step after them. Sent to attack, to guard or on an
   * attack-move she walks as told; in a Last Gathering everyone goes for everyone.
   */
  private stands(u: Unit): boolean {
    if (u.type !== CALLER || u.gathered) return false;
    return u.order === ORDER_NONE || (u.order === ORDER_ATTACK && u.auto && u.resume !== ORDER_GUARD && u.resume !== ORDER_AMOVE);
  }

  /** Takes on an enemy it found itself; it goes back to `resume` (its order before) when the fight ends. */
  private autoFight(u: Unit, foe: Unit): void {
    if (this.casting(u) || this.listensTo(foe, u.tribe)) return;
    // Step 16a: only Emberthrowers fight from a vessel, and only they can reach someone in one.
    if ((u.vessel || foe.vessel) && u.role !== ROLE_EMBER) return;
    const resume = u.order === ORDER_ATTACK ? u.resume : u.order;
    if (u.order !== ORDER_ATTACK || !u.auto) {
      // Step 185: an idle warrior defends its place: one fight after another never leads it away from there.
      const from = u.order === ORDER_NONE && isWarrior(u) ? u.post : u.p;
      u.fightAt[0] = from[0]; u.fightAt[1] = from[1]; u.fightAt[2] = from[2];
    }
    const hold = u.hold;
    // Step 152: sent to attack a building: back to it once this one is dealt with.
    if (u.order === ORDER_ATTACK && u.foeB && !u.auto) u.backB = u.foeB;
    if (u.type === KIN && !isWarrior(u)) {
      this.clearWork(u, true);
      this.stopAct(u);
      this.leaveLife(u);
    }
    u.dummy = 0;
    u.drill = DRILL_NONE;
    u.order = ORDER_ATTACK;
    u.foeU = foe.id;
    u.foeB = 0;
    u.atSide = -1;
    u.auto = true;
    u.resume = resume;
    u.hold = hold;
  }

  /** The fight is over (the enemy fell, fled past the leash, was converted, or the building fell). */
  private endFight(u: Unit): void {
    const resume = u.resume, auto = u.auto, hold = u.hold;
    // Sent by its player and the foe is down: it takes on the next enemy close by, still on that order.
    if (!auto && u.foeU && !hold && u.type !== CALLER && u.state === ALIVE && this.armedUnit(u) && u.role !== ROLE_SINGER) {
      const r = unitsFromCm(COMBAT.scanCm);
      const next = (this.melee(u) ? this.pairEnemy(u, r, null) : undefined) ?? this.nearestEnemy(u, u.p, r);
      if (next && next.id !== u.foeU) {
        u.foeU = next.id;
        u.foeB = 0;
        return;
      }
    }
    const back = u.backB ? this.building(u.backB) : undefined;
    u.backB = 0;
    u.foeU = u.foeB = u.fireB = 0;
    u.atSide = -1;
    u.auto = false;
    u.acting = false;
    u.chant = u.chantOn;
    if (auto && u.state === ALIVE && this.hittable(back)) {
      u.order = ORDER_ATTACK;
      u.foeB = back.id;
      u.resume = ORDER_NONE;
      return;
    }
    u.walking = false;
    this.unwait(u);
    u.path = null;
    if (u.type === KIN && !isWarrior(u)) {
      u.order = ORDER_NONE;
      if (u.state === ALIVE && this.nextOrder(u)) return; // step 102
      this.goLife(u);
      return;
    }
    u.order = auto ? resume : ORDER_NONE;
    u.hold = hold;
    if (u.order === ORDER_AMOVE || (u.order === ORDER_MOVE && u.role === ROLE_SINGER)) {
      // On to where it was sent.
      this.setTarget(u, u.post);
      u.walking = true;
      u.running = true;
      this.seek(u, u.post);
    } else if (u.order !== ORDER_GUARD) {
      if (u.order !== ORDER_NONE) u.order = ORDER_NONE;
      this.setTarget(u, u.p);
      if (!auto) this.setPost(u, u.p);
      if (u.state === ALIVE) this.nextOrder(u); // step 102
    }
  }

  /** Damage to a unit from an attacker (null: fire, a fall). Its death, a Truthsinger's chant interrupted, a Kin's answer. */
  private hurtUnit(t: Unit, dmg: number, from: Unit | null, src: readonly number[], weapon = false): void {
    if (!(this.fightable(t) || t.state === FLYING) || dmg <= 0) return;
    if (t.phantomT) return this.vanish(t);
    // Step 186: mid-cast only spells hurt her.
    if (weapon && this.casting(t)) return;
    // Step 30: a Spirit Ward ripples where it is struck; weapons and fireballs do half.
    if (t.wardT > this.tickNo) {
      this.wardHit(t, src, !weapon);
      if (weapon) dmg = Math.max(1, Math.trunc((dmg * LAND.ward.keepPct) / 100));
    }
    if (this.spells.zones.length && this.spells.inZone(SPELL_HAVEN, t.village, t.p)) dmg = Math.max(1, Math.trunc((dmg * LAND.haven.keepPct) / 100));
    // Step 64: blessed at the Hall, she takes a third less.
    if (t.type === CALLER && isBlessed(this.hall, t.village, t.id)) dmg = Math.max(1, Math.trunc((dmg * HALL_RULES.hurtPct) / 100));
    t.hp -= dmg;
    t.hurt = this.tickNo;
    if (from && from.tribe !== t.tribe) {
      t.hitV = from.village;
      t.hitVT = this.tickNo;
    }
    if (t.chant && t.role === ROLE_SINGER) this.stopChant(t);
    if (t.hp <= 0 && !t.killed && from && this.hostile(t, from) && from.village < this.kills.length) this.kills[from.village]++;
    if (t.hp <= 0 && t.state === FLYING) {
      t.killed = true;
      t.deathBack = true;
      return;
    }
    if (t.hp <= 0) {
      const toward = [src[0] - t.p[0], src[1] - t.p[1], src[2] - t.p[2]];
      this.kill(t, dot(toward, t.h) > 0);
      return;
    }
    if (t.routed) return;
    // Step 279: a Truthsinger struck by another turns on it.
    if (from && from.role === ROLE_SINGER && t.role === ROLE_SINGER && t.auto && t.foeU !== from.id && t.state === ALIVE && this.hostile(t, from)) t.foeU = from.id;
    // A Kin that is hit hits back.
    if (from && t.type === KIN && !isWarrior(t) && t.role !== ROLE_WANDERER && t.state === ALIVE && !t.listen && (t.order !== ORDER_ATTACK || (t.foeB > 0 && !t.auto)) && this.hostile(t, from)) {
      // Step 149 (Elliott; step 25b in the arena): Kin stand and fight; only spells make them run.
      this.autoFight(t, from);
    }
    // A warrior or Spiritcaller hit while not fighting anyone (step 152: or while attacking a building) turns on the one who hit it.
    if (from && this.armedUnit(t) && t.state === ALIVE && !t.listen && !t.fireB && !t.bolt && !t.scout && !t.foeU && t.spell < 0 && this.hostile(t, from) && !(t.role === ROLE_SHADE && t.disguisedAs >= 0) && this.nearPost(t, from))
      this.autoFight(t, from);
  }

  /** Dies where it stands (back: thrown on its back). */
  private kill(u: Unit, back: boolean): void {
    this.clearWork(u, true);
    this.leaveLife(u);
    this.stopAct(u);
    if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
    this.leaveWar(u);
    u.listen = 0;
    u.listenT = 0;
    u.order = ORDER_NONE;
    u.speed = 0;
    u.walking = false;
    u.hp = 0;
    u.state = DEAD;
    u.stateT = COMBAT.bodyTicks;
    u.deathBack = back;
    if (u.type === CALLER && !u.phantomT) this.callerDied(u);
    if (this.combat2) this.lossNear(u);
  }

  private callerDied(u: Unit): void {
    // Step 64: the Hall's blessing lasts until she dies.
    if (this.hall && this.hall.blessed[u.village] === u.id) this.hall.blessed[u.village] = -1;
    // Step 16b: each death keeps her away twice as long as the last (so killing Kin and warriors wins matches).
    // Step 152: whoever felled her takes a quarter of her tribe's mana.
    if (u.hitV >= 0 && this.tickNo - u.hitVT <= COMBAT.plunderTicks) {
      const milli = this.spells.plunder(u.village, u.hitV, COMBAT.plunderPct);
      if (milli > 0) {
        this.plunders.push({ by: u.hitV, from: u.village, milli, at: this.tickNo });
        if (this.plunders.length > 8) this.plunders.shift();
      }
    }
    while (this.callerDeaths.length <= u.village) this.callerDeaths.push(0);
    this.callerBack.push({ village: u.village, at: this.tickNo + this.callerWait(u.village) });
    this.callerDeaths[u.village]++;
  }

  /** Step 16b: how long (ticks) village v's Spiritcaller would stay away if she died now. */
  callerWait(v: number): number {
    const n = this.callerDeaths[v] ?? 0;
    let t = COMBAT.callerBack;
    for (let k = 0; k < n && t < COMBAT.callerBackMax; k++) t *= 2;
    return Math.min(COMBAT.callerBackMax, t);
  }

  /** Step 54: down from a tower (its order ends; a fight goes on). */
  private offTower(u: Unit): void {
    u.tower = 0;
    u.onTower = false;
    if (u.order === ORDER_GUARD) u.order = ORDER_NONE;
    else if (this.towerFight(u)) u.resume = ORDER_NONE;
    else if (u.order === ORDER_CAST) this.endCast(u);
  }

  /** Step 54: a melee enemy pulls someone out of a tower: down at its door, knocked over. */
  private pullOut(u: Unit, by: Unit): void {
    if (this.casting(u)) return; // (step 186: not before her spell is away)
    this.offTower(u);
    this.knock(u, by.p, unitsFromCm(COMBAT.pullOutCm), true);
  }

  /** Steps 68-69: per walking-graph point, 1 in a waterfall's spray or a reed bed: cover (set by the World). */
  cover: Uint8Array | null = null;
  /** Step 64i: the shore's blowholes (set by the World after it makes them; none in a bare Units). */
  blowholes: BlowholeList | null = null;
  /** Step 72: the Steaming Springs: per walking-graph point, 1 in a hot pool (heals); and its geysers (set by the World). */
  hotPool: Uint8Array | null = null;
  geysers: readonly Geyser[] = [];

  /** Step 72: on a geyser's eruption, everyone on or beside its vent is thrown away from it (a Spirit Ward stops it). */
  private geyserTick(): void {
    if (!this.geysers.length) return;
    const reach = unitsFromCm(HOTSPRINGS.reachCm), knock = unitsFromCm(HOTSPRINGS.knockCm);
    for (const g of this.geysers) {
      if (!geyserBlows(g, this.tickNo)) continue;
      const v = g.pos;
      for (const u of this.list) {
        if ((u.state !== ALIVE && u.state !== DOWN) || u.vessel || this.casting(u) || dist2(u.p, v) > reach * reach) continue;
        // Right on the vent there is no "away": thrown the way they face (backwards off it).
        const src = dist2(u.p, v) < unitsFromCm(30) * unitsFromCm(30) ? [u.p[0] + u.h[0], u.p[1] + u.h[1], u.p[2] + u.h[2]] : v;
        this.knock(u, src, knock);
      }
    }
  }

  /** Step 64i: on a blowhole's blast, everyone on or right by its vent is thrown away from it (a Spirit Ward stops it). */
  private blowholeTick(): void {
    const b = this.blowholes;
    if (!b) return;
    const reach = unitsFromCm(BLOWHOLES.reachCm), knock = unitsFromCm(BLOWHOLES.knockCm);
    for (let k = 0; k < b.count; k++) {
      if (!blowsAt(b, k, this.tickNo)) continue;
      const v = [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]];
      for (const u of this.list) {
        if ((u.state !== ALIVE && u.state !== DOWN) || u.vessel || this.casting(u) || dist2(u.p, v) > reach * reach) continue;
        // Right on the vent there is no "away": thrown inland, away from a point a metre out to sea.
        const off = unitsFromCm(100);
        const src = dist2(u.p, v) < unitsFromCm(40) * unitsFromCm(40) ? [v[0] + Math.trunc((b.sea[k * 3] * off) / 1024), v[1] + Math.trunc((b.sea[k * 3 + 1] * off) / 1024), v[2] + Math.trunc((b.sea[k * 3 + 2] * off) / 1024)] : v;
        this.knock(u, src, knock);
      }
    }
  }

  /** Step 176: how long someone knocked over now stays down. */
  private lieTicks(u: Unit): number {
    return COMBAT.knockDown + (Math.imul(u.id, 7) + this.tickNo) % (COMBAT.knockDownMore + 1);
  }

  /** Knocked over: thrown dist (units) away from src, rolling once or twice, then up again. */
  private knock(u: Unit, src: readonly number[], dist: number, weapon = false, out = false): void {
    if (u.state !== ALIVE && u.state !== DOWN) return;
    // Step 186: mid-cast only spells throw her.
    // Step 212 (Elliott): but out of a balloon a fireball always throws her, mid-cast too.
    if (weapon && this.casting(u) && !this.inBalloon(u)) return;
    // Step 30: a Spirit Ward stops every spell's knockback and throw (it sparks).
    if (!weapon && u.wardT > this.tickNo) return this.wardHit(u, src, true);
    // Step 16a: a blast knocks the weak out of a vessel (into the water, or a long fall from a balloon); a Shieldbearer
    // or the Spiritcaller holds on.
    let dropCm = 0, aloft = false;
    // Step 54 (Elliott): a push knocks someone off a tower's platform (the fall hurts like any other).
    if (u.onTower) {
      const b = this.building(u.tower);
      dropCm = b ? this.platform(b).deckCm : WAR.towerDeckCm;
      this.offTower(u);
    }
    if (u.vessel) {
      // Step 55 (Elliott): the Spiritcaller is knocked out of a balloon too (and falls); she still holds on in a canoe.
      // Step 152: `out`: nobody holds on (a Stinging Swarm).
      if (!out && (u.role === ROLE_SHIELD || (u.type === CALLER && !this.inBalloon(u)))) return;
      dropCm = this.altOf(u);
      aloft = dropCm > 0;
      this.unseat(u);
    }
    let dir = scaleTo(tangent([u.p[0] - src[0], u.p[1] - src[1], u.p[2] - src[2]], u.p), Q);
    if (!len(dir)) dir = [-u.h[0], -u.h[1], -u.h[2]];
    this.clearWork(u, true);
    this.leaveLife(u);
    // Step 217: thrown from its prayers: a warrior or a Spiritcaller gets up with nothing to do.
    if (u.order === ORDER_ACT && (u.act === DO_PRAY || u.hearth) && this.armedUnit(u)) u.order = ORDER_NONE;
    this.stopAct(u);
    if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
    const keep = { foeU: u.foeU, foeB: u.foeB, auto: u.auto, resume: u.resume, order: u.order };
    u.listen = 0;
    u.listenT = 0;
    u.speed = 0;
    u.walking = false;
    u.state = FLYING;
    u.ownThrow = false;
    const rolls = dist >= unitsFromCm(COMBAT.twoRollsCm) ? 2 : 1;
    u.knock = rolls;
    u.flyN = COMBAT.knockFly + (rolls - 1) * COMBAT.rollExtra;
    u.downN = this.lieTicks(u);
    // Step 212: out of a balloon the fall takes as long as a fall does (0.45 s for a metre, 2.2 s for 24), then they slide out.
    if (aloft) u.flyN = Math.max(u.flyN, Math.trunc((isqrt(Math.trunc((dropCm * 200) / 981)) * 4) / 3));
    u.stateT = u.flyN;
    u.killed = false;
    u.from[0] = u.p[0]; u.from[1] = u.p[1]; u.from[2] = u.p[2];
    const l = onSphere([u.p[0] + Math.trunc((dir[0] * dist) / Q), u.p[1] + Math.trunc((dir[1] * dist) / Q), u.p[2] + Math.trunc((dir[2] * dist) / Q)]);
    u.land[0] = l[0]; u.land[1] = l[1]; u.land[2] = l[2];
    u.fallCm = this.heightAt(u.point) - this.heightAt(this.graph.nearest(l, u.point)) + dropCm;
    // A fighter gets up still fighting; anyone else gets up and goes on with its day.
    if (keep.foeU || keep.foeB) {
      u.foeU = keep.foeU; u.foeB = keep.foeB; u.auto = keep.auto; u.resume = keep.resume; u.order = keep.order;
    } else if (u.type === KIN && !isWarrior(u)) u.order = ORDER_NONE;
    // Step 188 (Elliott): an idle warrior stays where it lands; it does not walk back to where it stood.
    else if (isWarrior(u) && u.order === ORDER_NONE) this.setPost(u, u.land);
  }

  /** A Kin runs from an enemy (the 7c flee: 15 m straight away), then back to its day. */
  private flee(u: Unit, from: readonly number[]): void {
    if (u.vessel) return;
    this.clearWork(u, true);
    this.leaveLife(u);
    this.stopAct(u);
    u.order = ORDER_ACT;
    u.act = DO_FLEE;
    u.running = true;
    let away = scaleTo(tangent([u.p[0] - from[0], u.p[1] - from[1], u.p[2] - from[2]], u.p), Q);
    if (!len(away)) away = [-u.h[0], -u.h[1], -u.h[2]];
    const RU = UNIT_RULES;
    this.setTarget(u, onSphere([u.p[0] + Math.trunc((away[0] * RU.fleeDist) / Q), u.p[1] + Math.trunc((away[1] * RU.fleeDist) / Q), u.p[2] + Math.trunc((away[2] * RU.fleeDist) / Q)]));
  }

  /** Damage to a building (in health points of its type). */
  private hurtBuilding(b: Building, dmg: number, from: readonly number[] | null = null, how: 'blow' | 'fire' | 'spell' = 'spell'): void {
    const hp = COMBAT.buildingHp[b.type] ?? 0;
    if (!hp || dmg <= 0) return;
    if (b.village >= 0 && this.spells.zones.length && this.spells.inZone(SPELL_HAVEN, b.village, this.info(b).c)) dmg = Math.max(1, Math.trunc((dmg * LAND.haven.keepPct) / 100));
    const cost = Math.max(1, Math.trunc((dmg * HEALTH_FULL + hp - 1) / hp));
    this.buildings.apply({ kind: 'hurt', id: b.id, amount: cost });
    this.buildingHurt.set(b.id, this.tickNo);
    this.struckB.push({ at: this.tickNo, b: b.id, from: from && [from[0], from[1], from[2]], cost, how });
  }

  private stopChant(s: Unit): void {
    s.chant = false;
    s.chantOn = false;
    s.chantCool = this.tickNo + COMBAT.chantCool;
  }

  /** Walks to (or keeps) a place to fight from: near the target, on the attacker's side of it. */
  private closeIn(u: Unit, tp: readonly number[], stayU: number, side: readonly number[] = u.p): void {
    let dir = scaleTo(tangent([side[0] - tp[0], side[1] - tp[1], side[2] - tp[2]], tp), Q);
    if (!len(dir)) dir = [-u.h[0], -u.h[1], -u.h[2]];
    const spot = onSphere([tp[0] + Math.trunc((dir[0] * stayU) / Q), tp[1] + Math.trunc((dir[1] * stayU) / Q), tp[2] + Math.trunc((dir[2] * stayU) / Q)]);
    // Step 205: no nearer for a while (a home or a rock in the straight way): round it, along the paths.
    const near = dist2(u.p, spot) <= unitsFromCm(1200) * unitsFromCm(1200);
    const blocked = near && u.walking && !u.path && !u.pend && u.stuck >= 15;
    const same = unitsFromCm(near && (u.path || u.pend) ? 200 : 60);
    if (u.walking && !blocked && dist2(u.target, spot) <= same * same) return;
    this.setTarget(u, spot);
    u.walking = true;
    u.running = true;
    u.acting = false;
    if (!near || blocked) this.seek(u, spot);
    else {
      this.unwait(u);
      u.path = null;
    }
  }

  private stand(u: Unit, face: readonly number[]): void {
    if (u.walking) {
      u.walking = false;
      this.unwait(u);
      u.path = null;
      this.setTarget(u, u.p);
    }
    u.running = false;
    u.acting = true;
    u.face[0] = face[0]; u.face[1] = face[1]; u.face[2] = face[2];
  }

  /** One fighting unit's tick: close in, keep away (Emberthrowers), strike, throw, chant. */
  private fightOn(u: Unit): void {
    const T = this.tickNo;
    let foe = u.foeU ? this.byId(u.foeU) : undefined;
    // Step 152: while others still listen to it, a Truthsinger whose first listener is won over (or gone) sings on to them.
    if (u.role === ROLE_SINGER && u.chant && foe?.listen !== u.id && (u.auto || !foe || !this.fightable(foe) || !this.hostile(u, foe) || this.listensTo(foe, u.tribe))) {
      const l = this.list.find((w) => w.listen === u.id && w.state === ALIVE);
      if (l) {
        foe = l;
        u.foeU = l.id;
        u.foeB = 0;
      }
    }
    // Step 279: nobody strikes someone listening to a Truthsinger of their own side.
    if (foe && foe.listen !== u.id && (u.auto || u.role === ROLE_SINGER) && this.listensTo(foe, u.tribe)) return this.endFight(u);
    const b = u.foeB ? this.building(u.foeB) : undefined;
    // Step 152: up in a tower it stays there, whatever comes.
    const hold = u.hold || u.onTower || this.stands(u);
    // (A foe thrown through the air is still the foe: wait for it to land.)
    if (u.foeU && (!foe || !(foe.state === FLYING || this.fightable(foe)) || !this.hostile(u, foe))) return this.endFight(u);
    if (u.foeB && !this.hittable(b)) return this.endFight(u);
    if (u.role === ROLE_SHADE && u.disguisedAs >= 0 && !this.combat2) return this.endFight(u);
    if (((foe && foe.vessel) || u.vessel) && u.role !== ROLE_EMBER) return this.endFight(u);
    // Step 25 (step 155: every match): a unit that chose its own enemy leaves one swarmed by too many for a free one near it.
    if (foe && u.auto && !hold && this.melee(u) && (T + u.id) % 10 === 0 && (this.pairs.get(foe.id) ?? 0) > COMBAT2.pairMax) {
      const other = this.pairEnemy(u, unitsFromCm(COMBAT.scanCm), foe);
      if (other) {
        this.pairs.set(foe.id, (this.pairs.get(foe.id) ?? 1) - 1);
        this.pairs.set(other.id, (this.pairs.get(other.id) ?? 0) + 1);
        u.foeU = other.id;
        return;
      }
    }
    // Step 183: with a throw ready, an Emberthrower that chose its own enemy looks again for the best one.
    if (foe && u.auto && u.role === ROLE_EMBER && !u.vessel && !u.onTower && T >= u.nextSwing) {
      const f = this.fireAt(u);
      if (f) {
        foe = f;
        u.foeU = f.id;
      }
    }
    // Step 205: a home with people in it is stormed first.
    if (b && !u.vessel && !hold && this.stormAt(u, b)) return;
    const tp = foe ? foe.p : this.info(b as Building).c;
    const tPoint = foe ? foe.point : this.pointOf(tp, u.point);
    const d2v = dist2(u.p, tp);
    // Step 207: enough of its side at this enemy already: it waits its turn a few steps back.
    if (foe && !this.combat2 && this.waitTurn(u, foe, d2v)) return;
    // An automatic fight ends when the enemy gets far away, or the chase has led far from where it began.
    const leash2 = unitsFromCm(COMBAT.leashCm) * unitsFromCm(COMBAT.leashCm);
    // (Step 152: from a tower, as far as it can throw.)
    // (Step 185: away from its place, an idle warrior still fights whoever is right beside it.)
    const beside = !!foe && u.resume === ORDER_NONE && !u.backB && isWarrior(u) && d2v <= this.attackReach(u, tPoint, false) ** 2;
    if (u.auto && !u.gathered && ((d2v > leash2 && !u.onTower) || (dist2(u.p, u.fightAt) > leash2 && !beside))) return this.endFight(u); // (step 167: nobody gives up in a Last Gathering)
    // Step 152: with an enemy at arm's length an Emberthrower strikes it (a fire swipe).
    if (u.role === ROLE_EMBER && !u.vessel && !u.onTower) {
      const close = this.nearestEnemy(u, u.p, this.meleeReach(u) + unitsFromCm(COMBAT.swipeCm));
      if (close && close.state === ALIVE && !close.vessel && !close.onTower) {
        this.stand(u, close.p);
        if (T - u.swing >= COMBAT.meleeTicks[ROLE_EMBER]) this.swipe(u, close);
        return;
      }
    }
    // Step 152: they keep out of a Truthsinger's chant: away from it at a run, throwing when a throw is ready.
    if (u.role === ROLE_EMBER && !hold && this.keepOff(u)) return;
    // Emberthrowers step back from melee enemies between throws (step 179: a throw that is ready goes first).
    if (u.role === ROLE_EMBER && !hold && T < u.nextSwing && !(u.swing >= 0 && T - u.swing <= COMBAT.fireLeave)) {
      if (this.behindLine(u)) return;
      const near = this.nearestEnemy(u, u.p, unitsFromCm(COMBAT.kiteCm), true);
      if (near && near.role !== ROLE_EMBER && near.state === ALIVE) {
        this.closeIn(u, near.p, unitsFromCm(COMBAT.kiteToCm));
        // It backs off at a walk, so a determined chaser still catches it (a few free throws, not an endless chase).
        u.running = false;
        return;
      }
    }
    const singer = u.role === ROLE_SINGER;
    if (singer && foe && u.auto && !this.singerOn(u, foe)) return;
    const chantNow = singer && !!foe && T >= u.chantCool && foe.type !== CALLER && foe.role !== ROLE_SINGER;
    const extra = b ? this.bRadius(b) : 0;
    // (One listening to it is in reach wherever it sits.)
    const reach = chantNow && foe?.listen === u.id ? 2 * CHANT_U : this.attackReach(u, tPoint, chantNow) + extra;
    if (d2v > reach * reach) {
      u.chant = u.chantOn;
      if (hold) {
        if (u.auto) this.endFight(u);
        else u.acting = false;
        return;
      }
      const ranged = u.role === ROLE_EMBER || chantNow;
      // Step 207: to a free side of the enemy.
      if (foe && !ranged && !this.combat2 && this.goRound(u, foe, d2v)) return;
      this.closeIn(u, tp, ranged ? Math.trunc((reach * 3) / 4) : Math.max(extra + unitsFromCm(60), Math.trunc((reach * 2) / 3)));
      return;
    }
    // Step 25b (COMBAT2): melee spreads round its enemy, one on each side (front, right, back, left).
    if (this.combat2 && foe && foe.state === ALIVE && !this.stands(u) && this.melee(u)) {
      // Mid-swing it holds its place (a step would cut the swing short).
      const swinging = u.swing >= 0 && T - u.swing <= COMBAT.meleeLand + 2;
      if (!swinging && (u.atSide < 0 || (T + u.id) % 5 === 0)) u.atSide = this.pickSide(u, foe);
      const stay = unitsFromCm(u.type === CALLER ? COMBAT2.callerStandCm : COMBAT2.standCm[u.role] ?? COMBAT2.standCm[0]);
      // Step 25c: in place (standing within its stand distance plus a little), it holds and fights: whoever arrives
      // adapts, so engaged fighters never chase each other round. Arriving, it goes face to face on the line to an
      // enemy that is moving or fighting it back, else to a free side of it.
      const d = isqrt(d2v);
      const mutualFoe = foe.foeU === u.id && this.melee(foe) && foe.order === ORDER_ATTACK;
      // Four already round it: it waits a few steps back, ready, for a place (or another enemy).
      if (u.atSide < 0 && !mutualFoe && !swinging) {
        if (d > unitsFromCm(COMBAT2.waitCm + 60)) this.closeIn(u, foe.p, unitsFromCm(COMBAT2.waitCm));
        else {
          this.stand(u, tp);
          u.acting = false;
        }
        return;
      }
      const inPlace = u.acting && !u.walking && d <= stay + unitsFromCm(COMBAT2.slackCm);
      if (!swinging && !inPlace) {
        let sd: V;
        if (foe.walking || mutualFoe) {
          sd = scaleTo(tangent([u.p[0] - foe.p[0], u.p[1] - foe.p[1], u.p[2] - foe.p[2]], foe.p), Q);
          if (!len(sd)) sd = this.sideDir(foe, 0);
        } else sd = this.sideDir(foe, u.atSide < 0 ? 0 : u.atSide);
        const spot = onSphere([foe.p[0] + Math.trunc((sd[0] * stay) / Q), foe.p[1] + Math.trunc((sd[1] * stay) / Q), foe.p[2] + Math.trunc((sd[2] * stay) / Q)]);
        if (dist2(u.p, spot) > unitsFromCm(COMBAT2.arriveCm) * unitsFromCm(COMBAT2.arriveCm)) {
          this.closeAt(u, spot);
          return;
        }
      }
    }
    this.stand(u, tp);
    // Step 54 (Elliott): no blow reaches someone up in a tower; a melee enemy at its door goes in and pulls them out.
    if (foe && foe.onTower && this.melee(u)) {
      if (T >= u.nextSwing) {
        u.swing = T;
        u.swingKind = 2;
        u.nextSwing = T + COMBAT.meleeTicks[0];
        this.pullOut(foe, u);
      }
      return;
    }
    if (chantNow) {
      u.chant = true;
      return;
    }
    if (foe && foe.state === FLYING) return;
    // Step 25c (COMBAT2): it turns to its enemy on the spot first, then swings (or throws).
    if (this.combat2 && T >= u.nextSwing) {
      const f = scaleTo(tangent([tp[0] - u.p[0], tp[1] - u.p[1], tp[2] - u.p[2]], u.p), Q);
      if (len(f) && dot(u.h, f) < COMBAT2.faceCos * Q) return;
    }
    if (T >= u.nextSwing) this.attackNow(u, foe, b, tp);
  }

  /** Step 152: an Emberthrower's blow at an enemy beside it: weak, and its next fireballs are no sooner for it. */
  private swipe(u: Unit, foe: Unit): void {
    const T = this.tickNo;
    u.swing = T;
    u.swingKind = 0;
    u.veilT = 0;
    const table = this.combat2 ? COMBAT2.meleeDmg : COMBAT.meleeDmg;
    const dmg = u.phantomT ? 0 : u.feverT > T ? Math.trunc((table[ROLE_EMBER] * LAND.fever.dmgPct) / 100) : table[ROLE_EMBER];
    this.blows.push({ from: u.id, to: foe.id, b: 0, at: T + COMBAT.meleeLand, dmg, shove: false });
  }

  /**
   * Step 207: those fighting on the spot ease apart (COMBAT.roomCm), so that a battle is many fights and not one knot.
   * Someone in a fight goes round its enemy, never nearer to it or away from it; two who fight each other are moved
   * off together. Nobody moves in the middle of a swing, nor into deep water, nor off its post.
   */
  private makeRoom(): void {
    const T = this.tickNo, room = unitsFromCm(COMBAT.roomCm), most = unitsFromCm(COMBAT.roomStepCm);
    if (!room) return;
    const push = this.roomPush;
    push.clear();
    const engaged: Unit[] = [];
    for (const u of this.fighters) if (u.state === ALIVE && u.order === ORDER_ATTACK && u.foeU && !u.walking && !u.vessel && !u.onTower && !u.hold && !u.listen && !this.casting(u) && !this.stands(u)) engaged.push(u);
    for (const u of engaged) {
      let x = 0, y = 0, z = 0;
      this.nearFighters(u.p, room, (w) => {
        if (w === u || w.state !== ALIVE || w.id === u.foeU || w.foeU === u.id || w.vessel || w.onTower) return;
        const dx = u.p[0] - w.p[0], dy = u.p[1] - w.p[1], dz = u.p[2] - w.p[2];
        const d2v = dx * dx + dy * dy + dz * dz;
        if (d2v >= room * room || !d2v) return;
        const d = isqrt(d2v), over = room - d;
        x += Math.trunc((dx * over) / d);
        y += Math.trunc((dy * over) / d);
        z += Math.trunc((dz * over) / d);
      });
      if (x || y || z) push.set(u.id, tangent([x, y, z], u.p));
    }
    if (!push.size) return;
    for (const u of engaged) {
      if (u.swing >= 0 && T - u.swing <= COMBAT.meleeLand + 1) continue;
      let p = push.get(u.id) ?? NO_PUSH;
      const foe = this.byId(u.foeU);
      if (foe && this.melee(u)) {
        const mine = scaleTo(tangent([u.p[0] - foe.p[0], u.p[1] - foe.p[1], u.p[2] - foe.p[2]], u.p), Q);
        const along = (v: readonly number[]): number => Math.trunc(dot(v, mine) / Q);
        const theirs = foe.foeU === u.id ? push.get(foe.id) ?? NO_PUSH : NO_PUSH;
        // Its own push to and from the enemy is left out; the two of them share what pushes them both that way.
        const a = along(p), d = isqrt(dist2(u.p, foe.p));
        const k = (foe.foeU === u.id ? Math.trunc((a + along(theirs)) / 2) : a > 0 && d < Math.trunc((this.meleeReach(u) * 4) / 5) ? a : 0) - a;
        p = [p[0] + Math.trunc((mine[0] * k) / Q), p[1] + Math.trunc((mine[1] * k) / Q), p[2] + Math.trunc((mine[2] * k) / Q)];
      }
      const l = len(p);
      if (l < 2 * most) continue; // (near enough: no shuffling)
      const s = scaleTo(p, Math.min(most, l >> 2));
      const np = onSphere([u.p[0] + s[0], u.p[1] + s[1], u.p[2] + s[2]]);
      const point = this.graph.nearest(np, u.point);
      if (this.deep(np, point)) continue;
      u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
      u.point = point;
    }
  }
  private readonly roomPush = new Map<number, V>();
  /** Step 207: how many strike at each enemy hand to hand. */
  private readonly strikers = new Map<number, number>();

  /** Step 207: strikersMax round one enemy at once (and the one it fights itself); the rest stand ready behind them. */
  private waitTurn(u: Unit, foe: Unit, d2v: number): boolean {
    if (u.acting || !this.melee(u) || u.hold || this.stands(u) || u.onTower || u.vessel || foe.foeU === u.id || (this.strikers.get(foe.id) ?? 0) < COMBAT.strikersMax) return false;
    const wait = unitsFromCm(COMBAT.turnCm), far = unitsFromCm(COMBAT.turnCm + 60);
    if (d2v > unitsFromCm(COMBAT.roundCm) ** 2) return false;
    if (d2v > far * far) this.closeIn(u, foe.p, wait);
    else {
      this.stand(u, foe.p);
      u.acting = false;
    }
    return true;
  }

  /**
   * Step 207: someone on the way into a fight goes to the side of its enemy with room on it, the nearest first. False:
   * the side it comes from is as good as any (or it is there).
   */
  private goRound(u: Unit, foe: Unit, d2v: number): boolean {
    const near = unitsFromCm(COMBAT.roundCm);
    if (d2v > near * near) return false;
    const stay = Math.trunc((this.meleeReach(u) * 2) / 3), clear = unitsFromCm(COMBAT.clearCm);
    const f = scaleTo(tangent([u.p[0] - foe.p[0], u.p[1] - foe.p[1], u.p[2] - foe.p[2]], foe.p), Q);
    if (!len(f)) return false;
    const r = scaleTo(crossR(foe.p, f), Q);
    const around: Unit[] = [];
    this.nearFighters(foe.p, stay + clear, (w) => {
      if (w !== u && w !== foe && w.state === ALIVE && !w.vessel && !w.onTower && dist2(w.p, foe.p) < (stay + clear) ** 2) around.push(w);
    });
    if (!around.length) return false;
    let best = -1, bd = -1, spot: V = [0, 0, 0];
    for (let k = 0; k < ROUND.length; k++) {
      const [c, s] = ROUND[k];
      const x = (j: number): number => foe.p[j] + Math.trunc((((f[j] * c + r[j] * s) / Q) * stay) / Q);
      const q = onSphere([x(0), x(1), x(2)]);
      let d = clear * clear;
      for (const w of around) d = Math.min(d, dist2(w.p, q));
      // (A side further round must be clearly better.)
      if (d > bd + (bd >> 2)) {
        bd = d;
        best = k;
        spot = q;
      }
      if (d >= clear * clear) break;
    }
    if (best <= 0) return false;
    if (dist2(u.p, spot) <= unitsFromCm(40) * unitsFromCm(40)) return false;
    this.closeAt(u, spot);
    return true;
  }

  /** Step 183: busy hand to hand (its enemy within arm's reach): its shield is turned to that one, not to the fire. */
  private pinned(t: Unit): boolean {
    if (t.role !== ROLE_SHIELD || t.order !== ORDER_ATTACK || !t.foeU) return false;
    const f = this.byId(t.foeU), r = unitsFromCm(COMBAT.pinCm);
    return !!f && f.state === ALIVE && this.melee(f) && dist2(f.p, t.p) <= r * r;
  }

  /** Step 183: a melee enemy near and Shieldbearers of its own about: the Emberthrower runs to behind the nearest one. True: it runs. */
  private behindLine(u: Unit): boolean {
    const near = this.nearestEnemy(u, u.p, unitsFromCm(COMBAT.wardCm), true);
    if (!near || !this.melee(near) || near.state !== ALIVE || near.type === CALLER) return false;
    const r = unitsFromCm(COMBAT.lineCm);
    let s: Unit | undefined, bd = r * r;
    this.nearFighters(u.p, r, (w) => {
      if (w.role !== ROLE_SHIELD || w.tribe !== u.tribe || w.state !== ALIVE || w.vessel || w.onTower || w.phantomT) return;
      const d = dist2(u.p, w.p);
      if (d < bd || (d === bd && s && w.id < s.id)) {
        bd = d;
        s = w;
      }
    });
    if (!s) return false;
    // Straight past the Shieldbearer as seen from the enemy, so that it stands between the two.
    this.closeIn(u, near.p, isqrt(dist2(s.p, near.p)) + unitsFromCm(COMBAT.behindCm), s.p);
    return true;
  }

  /** Step 183: whom an Emberthrower throws at when it chooses itself: an enemy close by first, else the one nearest to falling. */
  private fireAt(u: Unit): Unit | undefined {
    const close = this.nearestEnemy(u, u.p, unitsFromCm(COMBAT.kiteCm));
    if (close) return close;
    const r = Math.min(this.attackReach(u, u.point, false), unitsFromCm(COMBAT.leashCm));
    let best: Unit | undefined, bh = Infinity, bd = 0;
    this.nearFighters(u.p, r, (w) => {
      if (w === u || w.vessel || w.listen || w.onTower || !this.fightable(w) || !this.hostile(u, w) || this.unseen(u, w)) return;
      const d = dist2(u.p, w.p);
      if (d > r * r) return;
      let hp = w.hp;
      // Step 284 (Elliott): a Truthsinger that is singing before all others, to break its song.
      if (w.role === ROLE_SINGER && w.chant) hp -= 1000;
      if (hp < bh || (hp === bh && best && (d < bd || (d === bd && w.id < best.id)))) {
        bh = hp;
        bd = d;
        best = w;
      }
    });
    return best;
  }

  /** Step 279: whether a Truthsinger could sing to this one now (in reach or not). */
  private canHear(u: Unit, w: Unit): boolean {
    return w.state === ALIVE && !w.listen && w.listenT <= this.tickNo && !w.vessel && !w.onTower && w.type !== CALLER && w.role !== ROLE_SINGER && w.wardT <= this.tickNo && w.feverT <= this.tickNo && this.fightable(w) && this.hostile(u, w) && !this.unseen(u, w);
  }

  /**
   * Step 279 (Elliott): whom a Truthsinger that chooses for itself goes to within r: an enemy Truthsinger that is singing
   * (to break its song; one goes for each), else the nearest who can hear it (those trading blows last), else any
   * enemy Truthsinger. `on`: only those ahead of it, on its way somewhere, and only to sing.
   */
  private singerPick(u: Unit, r: number, on = false): Unit | undefined {
    let song: Unit | undefined, sd = Infinity, ear: Unit | undefined, ed = Infinity, idle: Unit | undefined, nd = Infinity;
    const r2 = r * r, less = (d: number, bd: number, w: Unit, b: Unit | undefined): boolean => d < bd || (d === bd && !!b && w.id < b.id);
    this.nearFighters(u.p, r, (w) => {
      if (w.tribe === u.tribe) return;
      const d = dist2(u.p, w.p);
      if (d > r2) return;
      if (w.role === ROLE_SINGER) {
        if (on || w.vessel || w.onTower || !this.fightable(w) || !this.hostile(u, w) || this.unseen(u, w)) return;
        if (w.chant && less(d, sd, w, song) && !this.fighters.some((x) => x !== u && x.role === ROLE_SINGER && x.tribe === u.tribe && x.foeU === w.id && x.state === ALIVE)) {
          sd = d;
          song = w;
        }
        if (less(d, nd, w, idle)) {
          nd = d;
          idle = w;
        }
      } else if (this.canHear(u, w)) {
        if (on && dot(u.h, [w.p[0] - u.p[0], w.p[1] - u.p[1], w.p[2] - u.p[2]]) <= 0) return;
        const busy = this.atBlows(w);
        if (busy && on) return;
        const score = d + (busy ? r2 : 0);
        if (less(score, ed, w, ear)) {
          ed = score;
          ear = w;
        }
      }
    });
    return song ?? ear ?? idle;
  }

  /** Step 279: a Truthsinger on an enemy it chose itself. False: it has done what there is to do this tick. */
  private singerOn(u: Unit, foe: Unit): boolean {
    const T = this.tickNo, far = CHANT_U * CHANT_U;
    if (foe.role === ROLE_SINGER) {
      // The other's song is broken: back to its own, when it is ready and someone is near to hear it.
      if (!foe.chant && T >= u.chantCool && (T + u.id) % COMBAT.scanTicks === 0) {
        const f = this.singerPick(u, CHANT_U);
        if (f && f.role !== ROLE_SINGER && !this.atBlows(f)) u.foeU = f.id;
      }
      return true;
    }
    if (foe.type === CALLER || foe.listen === u.id) return true;
    // On its way somewhere it only stops for those in reach of its song, and it runs after nobody.
    if (u.resume === ORDER_MOVE && (T < u.chantCool || dist2(u.p, foe.p) > far || !this.canHear(u, foe))) {
      this.endFight(u);
      return false;
    }
    // Interrupted: it stays where it is until it can sing again, and does not go and push people about.
    if (T < u.chantCool && dist2(u.p, foe.p) <= far) {
      const r = this.meleeReach(u);
      if (dist2(u.p, foe.p) <= r * r) return true;
      this.stand(u, foe.p);
      u.acting = false;
      return false;
    }
    return true;
  }

  /** Step 152: an enemy Truthsinger near: the Emberthrower turns on it, and runs from it between throws. True: it runs (or finishes its throw). */
  private keepOff(u: Unit): boolean {
    const T = this.tickNo;
    let s: Unit | undefined, bd = unitsFromCm(COMBAT.singerCm) * unitsFromCm(COMBAT.singerCm);
    this.nearFighters(u.p, unitsFromCm(COMBAT.singerCm), (w) => {
      if (w.role !== ROLE_SINGER || !inFight(w) || w.vessel || !this.hostile(u, w)) return;
      const d = dist2(u.p, w.p);
      if (d < bd || (d === bd && s && w.id < s.id)) {
        bd = d;
        s = w;
      }
    });
    if (!s) return false;
    // (Its fight moves with it: it must not go back to its place through the chant.)
    u.fightAt[0] = u.p[0]; u.fightAt[1] = u.p[1]; u.fightAt[2] = u.p[2];
    if (u.swing >= 0 && T - u.swing <= COMBAT.fireLeave) return true;
    if (u.auto) u.foeU = s.id;
    // A step outside the chant and ready: one more throw first.
    const safe = CHANT_U + unitsFromCm(50);
    if (T >= u.nextSwing && bd > safe * safe) return false;
    this.closeIn(u, s.p, unitsFromCm(COMBAT.singerToCm));
    return true;
  }

  /** A blow, a shove or a pair of fireballs. */
  private attackNow(u: Unit, foe: Unit | undefined, b: Building | undefined, tp: readonly number[]): void {
    const T = this.tickNo;
    u.swing = T;
    // Spell book batch 2: attacking ends a Mist Veil; War Fever hits harder and faster.
    u.veilT = 0;
    const fever = u.feverT > T;
    const pace = (n: number): number => (fever ? Math.trunc((n * LAND.fever.ratePct) / 100) : n);
    if (u.role === ROLE_EMBER) {
      u.swingKind = 1;
      u.nextSwing = T + pace(COMBAT.fireTicks + this.rng.nextInt(4));
      this.throwFire(u, foe, tp);
      return;
    }
    const k = u.type === CALLER ? -1 : u.role;
    const canShove = !!foe && (k === ROLE_KIN || k === ROLE_SHIELD) && T >= u.shoveAt && foe.state === ALIVE && T >= foe.steadyT;
    const shove = canShove && this.rng.nextInt(COMBAT.shoveOdds) === 0;
    u.swingKind = shove ? 2 : this.rng.nextInt(2);
    if (shove) u.shoveAt = T + COMBAT.shoveTicks;
    const table = this.combat2 ? COMBAT2.meleeDmg : COMBAT.meleeDmg;
    let base = shove ? COMBAT.shoveDmg[k === ROLE_SHIELD ? 1 : 0] : k < 0 ? COMBAT.callerDmg : table[k] ?? table[0];
    // Step 25 (COMBAT2): a Shade's first blow out of its disguise, which ends it.
    if (this.combat2 && u.role === ROLE_SHADE && u.disguisedAs >= 0) {
      base = Math.trunc((base * COMBAT2.shadeFirstPct) / 100);
      u.disguisedAs = -1;
      u.revealed = T;
      this.arenaStats.firstStrikes++;
    }
    const dmg = u.phantomT ? 0 : fever ? Math.trunc((base * LAND.fever.dmgPct) / 100) : base;
    u.nextSwing = T + pace((k < 0 ? COMBAT.callerTicks : COMBAT.meleeTicks[k] ?? 12) + this.rng.nextInt(4));
    this.blows.push({ from: u.id, to: foe ? foe.id : 0, b: foe ? 0 : (b as Building).id, at: T + COMBAT.meleeLand, dmg, shove });
  }

  /** Two fireballs at a target, aimed where it will be (it can still dodge). */
  private throwFire(u: Unit, foe: Unit | undefined, tp: readonly number[]): void {
    const T = this.tickNo;
    const speed = unitsFromCm(COMBAT.fireCmPerTick);
    // Step 212: up to a balloon or down from one is further to fly, and a vessel under way is led like a runner.
    const mine = u.vessel ? this.vessels.byId(u.vessel) : undefined, theirs = foe?.vessel ? this.vessels.byId(foe.vessel) : undefined;
    const up = unitsFromCm(Math.abs(this.levelOf(u.point, mine) - this.levelOf(foe ? foe.point : u.point, theirs)));
    const fly = Math.max(2, Math.trunc((isqrt(dist2(u.p, tp) + (mine || theirs ? up * up : 0)) + speed - 1) / speed));
    const lead = COMBAT.fireLeave + fly;
    let aim: V = [tp[0], tp[1], tp[2]];
    if (theirs && theirs.speed > 0)
      aim = onSphere([aim[0] + Math.trunc((theirs.h[0] * theirs.speed * lead) / Q), aim[1] + Math.trunc((theirs.h[1] * theirs.speed * lead) / Q), aim[2] + Math.trunc((theirs.h[2] * theirs.speed * lead) / Q)]);
    const go = mine ? mine.speed * COMBAT.fireLeave : 0;
    const from: V = go ? onSphere([u.p[0] + Math.trunc(((mine as Vessel).h[0] * go) / Q), u.p[1] + Math.trunc(((mine as Vessel).h[1] * go) / Q), u.p[2] + Math.trunc(((mine as Vessel).h[2] * go) / Q)]) : [u.p[0], u.p[1], u.p[2]];
    if (foe && foe.state === ALIVE && foe.speed > 0)
      aim = onSphere([aim[0] + Math.trunc((foe.h[0] * foe.speed * lead) / Q), aim[1] + Math.trunc((foe.h[1] * foe.speed * lead) / Q), aim[2] + Math.trunc((foe.h[2] * foe.speed * lead) / Q)]);
    let dir = scaleTo(tangent([aim[0] - u.p[0], aim[1] - u.p[1], aim[2] - u.p[2]], u.p), Q);
    if (!len(dir)) dir = [u.h[0], u.h[1], u.h[2]];
    const side = scaleTo(crossR(u.p, dir), unitsFromCm(COMBAT.twinCm));
    for (const s of [-1, 1]) {
      const to = onSphere([aim[0] + s * side[0], aim[1] + s * side[1], aim[2] + s * side[2]]);
      this.balls.push({ id: this.nextBall++, owner: u.id, tribe: u.tribe, from, to, t0: T + COMBAT.fireLeave, at: T + lead, side: s, pct: this.ballPct(u), fromCm: this.altOf(u), toCm: foe ? this.altOf(foe) : 0, toFloor: theirs?.altCm, ...this.leavesFrom(u) });
    }
  }

  /** Where a fireball is seen to leave: off a vessel's floor (step 212), or from the top of a Watch Tower (step 265, Elliott). */
  private leavesFrom(u: Unit): Pick<Ball, 'fromFloor' | 'fromTop'> {
    const b = u.onTower ? this.building(u.tower) : undefined;
    if (b) {
      const top = this.platform(b);
      return { fromFloor: b.levelCm + top.deckCm, fromTop: top.c };
    }
    return { fromFloor: u.vessel ? this.vessels.byId(u.vessel)?.altCm : undefined };
  }

  /** Step 212: how high (cm over the sea) someone at a grid point is: on their vessel's floor, else on the ground. */
  private levelOf(pt: number, v: Vessel | undefined): number {
    return v ? v.altCm : Math.max(0, this.heightAt(pt));
  }

  /** A fireball lands: damage and splash, knock-backs, buildings hit catch fire. Step 179 (Elliott): never to the
   *  thrower's own tribe, its people or its buildings (spells still hurt them). */
  private landBall(ball: Ball): void {
    const T = this.tickNo;
    const owner = this.byId(ball.owner);
    const c = ball.to;
    if (ball.drake) {
      const b = this.drakes.find((x) => x.id === ball.drake), hr = unitsFromCm(LAND.drake.hitCm);
      if (b && dist2(b.p, c) <= hr * hr) this.hurtDrake(b, Math.trunc(((COMBAT.ballDmg + COMBAT.ballSplash) * ball.pct) / 100));
      return;
    }
    this.impacts.push({ p: c, at: T, floor: ball.toFloor });
    const dR = unitsFromCm(COMBAT.directCm), sR = unitsFromCm(COMBAT.splashCm);
    for (const t of this.fighters) {
      // A body the twin ball knocked over this same tick is still hit.
      const justThrown = t.state === FLYING && t.knock > 0 && t.stateT === t.flyN;
      if (t.tribe === ball.tribe || !(this.fightable(t) || justThrown) || (t.state === FLYING && !justThrown)) continue;
      const d2v = dist2(justThrown ? t.from : t.p, c);
      if (d2v > sR * sR || this.spares(owner ?? null, ball.tribe, t)) continue;
      // Step 16a: a ball thrown up at a balloon misses the ground under it, and one thrown at the ground misses a balloon.
      if (Math.abs(this.altOf(t) - ball.toCm) > VESSEL.hitCm) continue;
      // Step 54 (Elliott): the tower soaks the first few fireballs at someone on it.
      if (t.onTower && t.towerSoak > 0) {
        if (ball.pct > 0) t.towerSoak--;
        continue;
      }
      const d = isqrt(d2v);
      const bSplash = this.combat2 ? COMBAT2.ballSplash : COMBAT.ballSplash, bDmg = this.combat2 ? COMBAT2.ballDmg : COMBAT.ballDmg;
      let dmg = Math.trunc(((Math.trunc((bSplash * (sR - d)) / sR) + (d <= dR ? bDmg : 0)) * ball.pct) / 100);
      // The shield takes part of a fireball from the front.
      const pinned = this.pinned(t);
      if (pinned) dmg = Math.trunc((dmg * COMBAT.pinnedPct) / 100);
      else if (t.role === ROLE_SHIELD && dot([ball.from[0] - t.p[0], ball.from[1] - t.p[1], ball.from[2] - t.p[2]], t.h) > 0) dmg = Math.trunc((dmg * (100 - (this.combat2 ? COMBAT2.shieldPct : COMBAT.shieldPct))) / 100);
      this.hurtUnit(t, dmg, owner && owner.state === ALIVE ? owner : null, ball.from, true);
      // Step 49 (Elliott): a Shieldbearer stands firm under fireballs; only one nearly dead (hp at or under
      // COMBAT.reelPct of full) is knocked back.
      const firm = t.role === ROLE_SHIELD && t.hp * 100 > this.hpMax(t) * COMBAT.reelPct;
      if ((t.state === ALIVE || t.state === DOWN) && ball.pct > 0 && !firm) {
        const kn = unitsFromCm(COMBAT.knockCm[0]) + Math.trunc(((unitsFromCm(COMBAT.knockCm[1]) - unitsFromCm(COMBAT.knockCm[0])) * (sR - d)) / sR);
        this.knock(t, d < unitsFromCm(10) ? ball.from : c, kn, true);
      }
    }
    for (const b of this.buildings.list) {
      if (!this.hittable(b) || ball.toCm > VESSEL.hitCm || this.villageOfSite(b) % 4 === ball.tribe) continue;
      const r = this.bRadius(b) + unitsFromCm(50);
      if (dist2(this.info(b).c, c) > r * r) continue;
      if (!ball.pct) continue;
      // Step 205: fireballs do nothing to a home with people in it (its guards know it was hit): it is stormed first.
      if (this.capOf(b) && this.list.some((w) => w.state === ALIVE && this.homeInside(w) === b.id)) {
        this.buildingHurt.set(b.id, T);
        this.struckB.push({ at: T, b: b.id, from: ball.from, cost: 0, how: 'fire' });
        continue;
      }
      this.hurtBuilding(b, Math.trunc(((COMBAT.ballDmg + COMBAT.ballSplash) * COMBAT.ballBuildingPct * ball.pct) / 10000), ball.from, 'fire');
      // Step 136: fireballs wear it down first; it only catches fire once badly damaged.
      if (isKinBuilt(b.type) && b.health * 100 <= HEALTH_FULL * COMBAT.ballBurnPct) this.buildings.apply({ kind: 'burn', id: b.id });
    }
  }

  // ---------------------------------------------------------------- step 25: the proposed rules (COMBAT2)
  /** Fights hand to hand (not an Emberthrower or a Truthsinger). */
  private melee(u: Unit): boolean {
    return u.role !== ROLE_EMBER && u.role !== ROLE_SINGER;
  }

  /** Melee attackers per enemy, and each village's Spiritcaller. */
  private pairTick(): void {
    this.pairs.clear();
    this.strikers.clear();
    this.callers.clear();
    for (const u of this.fighters) {
      if (u.state !== ALIVE) continue;
      if (u.type === CALLER) this.callers.set(u.village, u);
      if (u.order === ORDER_ATTACK && u.foeU && this.melee(u)) {
        this.pairs.set(u.foeU, (this.pairs.get(u.foeU) ?? 0) + 1);
        if (u.acting && !u.walking) this.strikers.set(u.foeU, (this.strikers.get(u.foeU) ?? 0) + 1);
      }
    }
  }

  /** Step 183: whether u is a Shieldbearer and w is after an Emberthrower of its tribe. */
  private afterEmber(u: Unit, w: Unit): boolean {
    if (u.role !== ROLE_SHIELD || w.order !== ORDER_ATTACK || !w.foeU) return false;
    const e = this.byId(w.foeU);
    return !!e && e.role === ROLE_EMBER && e.tribe === u.tribe;
  }

  /** The nearest enemy within r that fewer than pairMax melee attackers have chosen (not `not`). */
  private pairEnemy(u: Unit, r: number, not: Unit | null): Unit | undefined {
    let best: Unit | undefined, bd = Infinity;
    this.nearFighters(u.p, r, (w) => {
      if (w === u || w === not || !this.fightable(w) || !this.hostile(u, w) || w.vessel || this.listensTo(w, u.tribe)) return;
      // Step 183: whoever goes for one of their Emberthrowers comes before all others.
      const saves = this.afterEmber(u, w);
      let n = this.pairs.get(w.id) ?? 0;
      if (n >= COMBAT2.pairMax) return;
      if (saves) n = 0;
      const d = Math.trunc(dist2(u.p, w.p) / (saves ? 4 : 1));
      if (d > r * r) return;
      // Enemies nobody is fighting yet first, then the least swarmed, then the nearest.
      const score = n * (r * r + 1) + d;
      if (score < bd || (score === bd && best && w.id < best.id)) {
        bd = score;
        best = w;
      }
    });
    return best;
  }

  /** Side k of a unit, in the ground's own fixed frame at it (so the four places don't swing round as it turns, and
   *  two units fighting each other choose opposite sides): a tangent direction of length Q. */
  private sideDir(t: Unit, k: number): V {
    const [f, r] = this.basis(t.p);
    return k === 0 ? f : k === 1 ? r : k === 2 ? [-f[0], -f[1], -f[2]] : [-r[0], -r[1], -r[2]];
  }

  /** The free side of foe nearest to where u stands now (one attacker a side). */
  private pickSide(u: Unit, foe: Unit): number {
    // The side a unit stands on now (the four sides' nearest to its bearing from foe).
    const bearing = (w: Unit): number => {
      const to: V = [w.p[0] - foe.p[0], w.p[1] - foe.p[1], w.p[2] - foe.p[2]];
      let k0 = 0, kd = -Infinity;
      for (let k = 0; k < 4; k++) {
        const d = dot(this.sideDir(foe, k), to);
        if (d > kd) {
          kd = d;
          k0 = k;
        }
      }
      return k0;
    };
    const mutual = (w: Unit): boolean => foe.foeU === w.id && this.melee(foe) && foe.order === ORDER_ATTACK;
    if (mutual(u)) return bearing(u);
    let taken = 0;
    for (const w of this.fighters) {
      if (w === u || w.foeU !== foe.id || w.state !== ALIVE || w.order !== ORDER_ATTACK || !this.melee(w)) continue;
      // Foe's own enemy stands face to face with it: that side is taken.
      if (mutual(w)) taken |= 1 << bearing(w);
      else if (w.atSide >= 0) taken |= 1 << w.atSide;
    }
    // It keeps its side while nobody else has it (no circling).
    if (u.atSide >= 0 && !(taken & (1 << u.atSide))) return u.atSide;
    // All four sides taken: it waits (-1).
    if (taken === 15) return -1;
    const to: V = [u.p[0] - foe.p[0], u.p[1] - foe.p[1], u.p[2] - foe.p[2]];
    let best = u.atSide >= 0 ? u.atSide : 0, bd = -Infinity;
    for (let k = 0; k < 4; k++) {
      if (taken & (1 << k)) continue;
      const d = dot(this.sideDir(foe, k), to);
      if (d > bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  /** Walks to a fighting place (as closeIn, to an exact spot). */
  private closeAt(u: Unit, spot: V): void {
    if (u.walking && dist2(u.target, spot) <= unitsFromCm(40) * unitsFromCm(40)) return;
    this.setTarget(u, spot);
    u.walking = true;
    u.running = true;
    u.acting = false;
    if (dist2(u.p, spot) > unitsFromCm(1200) * unitsFromCm(1200)) this.seek(u, spot);
    else {
      this.unwait(u);
      u.path = null;
    }
  }

  /** A Shade's pick: the nearest Emberthrower or Truthsinger within r. */
  private softEnemy(u: Unit, r: number): Unit | undefined {
    let best: Unit | undefined, bd = r * r;
    this.nearFighters(u.p, r, (w) => {
      if (!this.fArmed.has(w)) return;
      if ((w.role !== ROLE_EMBER && w.role !== ROLE_SINGER) || !this.hostile(u, w) || w.vessel || this.listensTo(w, u.tribe)) return;
      const d = dist2(u.p, w.p);
      if (d < bd || (d === bd && best && w.id < best.id)) {
        bd = d;
        best = w;
      }
    });
    return best;
  }

  /** A blow's damage under the new rules: flank and back, the shield's block, wading, the high ground. */
  private blowMods(a: Unit, t: Unit, shove: boolean, dmg: number): number {
    const C = COMBAT2;
    const to = scaleTo(tangent([a.p[0] - t.p[0], a.p[1] - t.p[1], a.p[2] - t.p[2]], t.p), Q);
    const f = len(to) ? Math.trunc(dot(to, t.h) / Q) : Q;
    if (f < -(Q >> 1)) {
      dmg = Math.trunc((dmg * C.backPct) / 100);
      this.arenaStats.backstabs++;
      this.shaken(t, C.backHit);
    } else if (f <= Q >> 1) {
      dmg = Math.trunc((dmg * C.sidePct) / 100);
      this.arenaStats.flanks++;
    } else if (!shove && t.role === ROLE_SHIELD && t.type !== CALLER && this.rng.nextInt(C.blockOdds) === 0) {
      this.arenaStats.blocks++;
      t.hurt = this.tickNo;
      t.hitT = this.tickNo;
      t.hitKind = 2;
      t.hitBy = a.id;
      return 0;
    }
    if (a.wading) dmg = Math.trunc((dmg * C.wadePct) / 100);
    if (this.heightAt(a.point) - this.heightAt(t.point) >= C.uphillCm) dmg = Math.trunc((dmg * C.uphillPct) / 100);
    t.hitT = this.tickNo;
    t.hitKind = 1;
    t.hitBy = a.id;
    return Math.max(1, dmg);
  }

  /** A fireball's strength in per cent: none from a phantom, War Fever, half when thrown wading (new rules). */
  private ballPct(u: Unit): number {
    const pct = u.phantomT ? 0 : u.feverT > this.tickNo ? LAND.fever.dmgPct : 100;
    return this.combat2 && u.wading ? Math.trunc((pct * COMBAT2.wadePct) / 100) : pct;
  }

  /** Loses nerve (scaled by role; less for units sent to attack); breaks at 0. A chanting Truthsinger never does. */
  private shaken(u: Unit, n: number): void {
    if (!this.combat2 || !COMBAT2.nerveOn || u.state !== ALIVE || u.type === CALLER || u.role === ROLE_WANDERER || u.routed) return;
    if (u.role === ROLE_SINGER && u.chant) return;
    let pct = COMBAT2.dropPct[u.role] ?? 100;
    if (u.order === ORDER_ATTACK && !u.auto) pct = Math.trunc((pct * COMBAT2.orderedPct) / 100);
    u.nerve = Math.max(0, u.nerve - Math.max(1, Math.trunc((n * pct) / 100)));
    if (u.nerve === 0) this.rout(u);
  }

  /** Breaks: drops its fight and runs from the nearest enemy. */
  private rout(u: Unit): void {
    u.routed = true;
    this.arenaStats.routs++;
    const f = this.nearestEnemy(u, u.p, unitsFromCm(COMBAT2.nearCm), true) ?? this.nearestEnemy(u, u.p, unitsFromCm(COMBAT2.nearCm));
    if (u.chant && u.role === ROLE_SINGER) this.stopChant(u);
    u.foeU = u.foeB = u.fireB = 0;
    u.auto = false;
    u.hold = false;
    u.resume = ORDER_NONE;
    this.flee(u, f ? f.p : u.p);
  }

  /** Someone died: friends near it lose nerve; a Spiritcaller's death shakes her whole village. */
  private lossNear(u: Unit): void {
    const R2 = unitsFromCm(COMBAT2.friendCm) * unitsFromCm(COMBAT2.friendCm);
    for (const w of this.list) {
      if (w === u || w.village !== u.village || w.state !== ALIVE) continue;
      if (u.type === CALLER) this.shaken(w, COMBAT2.callerDies);
      else if (dist2(w.p, u.p) <= R2) this.shaken(w, COMBAT2.friendDies);
    }
  }

  /** Once a second: outnumbered 2 to 1 drains nerve; calm, its Spiritcaller near and home ground bring it back. */
  private nerveTick(u: Unit): void {
    if (u.type === CALLER || u.role === ROLE_WANDERER || u.listen || u.vessel) return;
    const C = COMBAT2;
    const R2 = unitsFromCm(C.nearCm) * unitsFromCm(C.nearCm);
    let foes = 0, friends = 0, nearest: Unit | undefined, nd = R2 + 1;
    for (const w of this.fighters) {
      if (w.state !== ALIVE || w.listen) continue;
      const d = dist2(w.p, u.p);
      if (d > R2) continue;
      if (w.village === u.village) friends++;
      else if (this.hostile(u, w) && (this.armedUnit(w) || w.order === ORDER_ATTACK)) {
        foes++;
        if (d < nd) {
          nd = d;
          nearest = w;
        }
      }
    }
    if (foes > 0 && foes >= 2 * friends) this.shaken(u, C.outnumbered);
    let gain = foes === 0 ? C.calm : 0;
    const c = this.callers.get(u.village);
    if (c && dist2(c.p, u.p) <= unitsFromCm(C.callerCm) * unitsFromCm(C.callerCm)) gain += C.callerNear;
    if (this.zone[u.point] & (1 << u.village)) gain += C.home;
    if (u.state !== ALIVE) return;
    u.nerve = Math.min(100, u.nerve + gain);
    if (u.routed) {
      if (u.nerve >= C.rallyAt) u.routed = false;
      else if (nearest && !(u.order === ORDER_ACT && u.act === DO_FLEE)) this.flee(u, nearest.p);
    }
  }

  /** Step 207: the hand-to-hand blows that landed in the last second (tick, striker, struck, a shove), for drawing only: no rule reads it. */
  readonly struck: { at: number; from: number; to: number; shove: boolean }[] = [];

  /** Blows that land this tick (if the target is still in reach). */
  private landBlows(): void {
    const T = this.tickNo;
    while (this.struck.length && this.struck[0].at < T - 10) this.struck.shift();
    while (this.struckB.length && this.struckB[0].at < T - 10) this.struckB.shift();
    let w = 0;
    for (const h of this.blows) {
      if (h.at > T) {
        this.blows[w++] = h;
        continue;
      }
      const a = this.byId(h.from);
      if (!a || a.state !== ALIVE) continue;
      if (h.to) {
        const t = this.byId(h.to);
        if (!t || !this.fightable(t) || t.state === FLYING) continue;
        const r = this.meleeReach(a) + unitsFromCm(100);
        if (dist2(a.p, t.p) > r * r || this.spares(a, a.tribe, t)) continue;
        this.struck.push({ at: T, from: a.id, to: t.id, shove: h.shove });
        this.hurtUnit(t, this.combat2 ? this.blowMods(a, t, h.shove, h.dmg) : h.dmg, a, a.p, true);
        if (h.shove && !a.phantomT && t.state === ALIVE && this.tickNo >= t.steadyT) { // (step 165: a shadow has no weight to shove with; step 176: nor anyone lying or just up)
          const lo = unitsFromCm(COMBAT.shoveCm[0]), hi = unitsFromCm(COMBAT.shoveCm[1]);
          this.knock(t, a.p, a.role === ROLE_SHIELD ? lo + this.rng.nextInt(hi - lo + 1) : lo, true);
        }
      } else {
        const b = this.building(h.b);
        if (this.hittable(b)) this.hurtBuilding(b, Math.max(1, Math.trunc((h.dmg * COMBAT.meleeBuildingPct) / 100)), a.p, 'blow');
      }
    }
    this.blows.length = w;
  }

  /** A Truthsinger's chant: enemies within reach (not Truthsingers or Spiritcallers) sit and listen, up to six. */
  private chantTick(listeners: Map<number, number>): void {
    const R2 = unitsFromCm(COMBAT.chantCm) * unitsFromCm(COMBAT.chantCm);
    for (const s of this.list) {
      if (s.role !== ROLE_SINGER || s.state !== ALIVE || s.inside || s.listen || s.vessel) continue;
      if (!s.chant && !(s.chantOn && this.tickNo >= s.chantCool && !s.walking)) continue;
      if (s.walking) {
        this.stopChant(s);
        continue;
      }
      s.chant = true;
      let n = listeners.get(s.id) ?? 0;
      if (n < COMBAT.listenMax && this.tickNo >= s.listenT) {
        // Step 284: fighters sit down before Kin (in the order of the list, so that singers side by side share a crowd out).
        let best: Unit | undefined;
        for (const f of this.fighters) {
          if (f.state !== ALIVE || f.listen || f.vessel || f.type === CALLER || f.role === ROLE_SINGER || f.wardT > this.tickNo || f.feverT > this.tickNo || f.listenT > this.tickNo) continue;
          // (Step 152: whatever its orders, it stops and listens; only one trading blows does not hear.)
          if (dist2(f.p, s.p) > R2 || !this.hostile(s, f) || this.atBlows(f)) continue;
          if (this.armedUnit(f)) {
            best = f;
            break;
          }
          best ??= f;
        }
        if (best) {
          this.startListen(best, s);
          s.listenT = this.tickNo + COMBAT.listenGap;
          n++;
        }
      }
      listeners.set(s.id, n);
      // Nobody left to sing to (and not chanting by order): it stops.
      if (n === 0 && !s.chantOn && !s.foeU && !s.dummy) s.chant = false;
    }
  }

  /** Step 152: trading blows with an enemy beside it (not a Truthsinger). */
  private atBlows(f: Unit): boolean {
    const foe = f.foeU ? this.byId(f.foeU) : undefined;
    // (One knocked down or in the air is still in the fight.)
    if (!foe || foe.role === ROLE_SINGER || foe.hp <= 0 || foe.inside) return false;
    const T = this.tickNo, mine = f.swing >= 0 && T - f.swing <= COMBAT.blowsTicks, theirs = foe.foeU === f.id && foe.swing >= 0 && T - foe.swing <= COMBAT.blowsTicks;
    if (!mine && !theirs) return false;
    return dist2(f.p, foe.p) <= unitsFromCm(COMBAT.blowsCm) * unitsFromCm(COMBAT.blowsCm);
  }

  private startListen(f: Unit, s: Unit): void {
    f.veilT = 0;
    const scout = f.scout;
    this.clearWork(f, true);
    this.leaveLife(f);
    this.stopAct(f);
    this.leaveWar(f);
    // (Step 246: let go, a scout goes on.)
    f.scout = scout;
    f.order = ORDER_NONE;
    f.walking = false;
    f.speed = 0;
    f.listen = s.id;
    f.listenT = 0;
    // Step 279: whoever of the singer's side was after it lets go of it (fightOn), also those sent.
    for (const w of this.fighters)
      if (w.foeU === f.id && w.tribe === s.tribe && w.role !== ROLE_SINGER && w.order === ORDER_ATTACK && !w.auto) {
        w.auto = true;
        this.setPost(w, w.p);
      }
    this.setTarget(f, f.p);
    f.face[0] = s.p[0]; f.face[1] = s.p[1]; f.face[2] = s.p[2];
  }

  /** Step 28: one called by Call of Kin kneels, facing her; then joins her tribe, rises and walks to her side. */
  private callTick(u: Unit): void {
    const her = this.list.find((c) => c.type === CALLER && c.village === u.callV && c.state === ALIVE && !c.phantomT);
    if (her) { u.face[0] = her.p[0]; u.face[1] = her.p[1]; u.face[2] = her.p[2]; }
    if (this.tickNo < u.callT) return;
    u.callT = 0;
    u.hold = false;
    // Step 80: never past the tribe's population limit; anyone left over stays wild (and gets up again).
    const v = u.callV % this.terrain.villages.length;
    if (this.wildCap && (this.population[v] ?? 0) >= this.popCap) return;
    this.convert(u, u.callV);
    if (this.population[v] !== undefined) this.population[v]++;
    if (!her) return;
    // To her side: a few metres from her, on the side it comes from.
    const d = tangent([u.p[0] - her.p[0], u.p[1] - her.p[1], u.p[2] - her.p[2]], her.p);
    const off = len(d) ? scaleTo(d, unitsFromCm(LAND.call.sideCm)) : [0, 0, 0];
    this.apply({ kind: 'moveUnits', ids: [u.id], target: [her.p[0] + off[0], her.p[1] + off[1], her.p[2] + off[2]] });
  }

  /** A listener: converted after 8 s (Kin) or 14 s (warriors); released if the chant stops. */
  private listenTick(f: Unit): void {
    const s = this.byId(f.listen);
    if (!s || s.state !== ALIVE || !s.chant || f.wardT > this.tickNo || f.feverT > this.tickNo) {
      f.listen = 0;
      f.listenT = this.tickNo + COMBAT.wakeTicks; // step 284: deaf to any song until then
      if (f.type === KIN && !isWarrior(f)) this.goLife(f);
      return;
    }
    f.face[0] = s.p[0]; f.face[1] = s.p[1]; f.face[2] = s.p[2];
    if (++f.listenT < (isWarrior(f) ? COMBAT.convertWarrior : COMBAT.convertKin)) return;
    // Converted: the singer's tribe and village from now on.
    f.listen = 0;
    f.listenT = 0;
    f.tribe = s.tribe;
    f.village = s.village;
    f.disguisedAs = -1;
    f.scout = false;
    f.converted = this.tickNo;
    f.homeId = 0;
    f.lodge = 0;
    f.hutId = 0;
    const c = this.villagePos(s.village % this.terrain.villages.length);
    f.home[0] = c[0]; f.home[1] = c[1]; f.home[2] = c[2];
    this.conversions++;
    if (f.type === KIN && !isWarrior(f)) this.goLife(f);
    else {
      f.order = ORDER_NONE;
      this.setTarget(f, f.p);
      this.setPost(f, f.p);
    }
  }

  /** Step 234: twelve directions round a point (sine, cosine, of 1000), straight on first, then to both sides in turn. */
  private static readonly ROUND: readonly (readonly [number, number])[] = [
    [0, 1000], [500, 866], [-500, 866], [866, 500], [-866, 500], [1000, 0], [-1000, 0], [866, -500], [-866, -500], [500, -866], [-500, -866], [0, -1000],
  ];

  /** Step 234: where a Shade lights a building: against its back wall, or as near to that as there is room. */
  private backOf(b: Building): V | null {
    const I = this.info(b), c = I.c, back = scaleTo(tangent([c[0] - I.door[0], c[1] - I.door[1], c[2] - I.door[2]], c), Q);
    if (!len(back)) return null;
    const e: [V, V] = [scaleTo(crossR(c, back), Q), back], r = this.bRadius(b) + unitsFromCm(90);
    for (const [x, y] of Units.ROUND) {
      const q = this.offset(c, e, Math.trunc((x * r) / 1000), Math.trunc((y * r) / 1000));
      if (this.free(q, this.pointOf(q), 0)) return q;
    }
    return null;
  }

  /**
   * A Shade setting a fire: step 234 (Elliott): it goes round behind the building, kneels 6 s, and it burns. In disguise
   * it also learns what the building can tell, keeps the disguise, and slips away to stand among the people near by.
   */
  private setFireTick(u: Unit): void {
    const b = this.building(u.fireB);
    if (!b || b.state === DESTROYED) return this.endFight(u);
    const c = this.info(b).c;
    if (b.fire > 0) {
      // Someone else's fire: it is no place to be.
      const near = unitsFromCm(SPY.blendCm[0]);
      return dist2(u.p, c) < near * near ? this.slipAway(u, b) : this.endFight(u);
    }
    const spot = this.backOf(b), off = unitsFromCm(u.work > 0 ? 200 : 100), reach = this.bRadius(b) + unitsFromCm(250);
    const there = !spot || dist2(u.p, spot) <= off * off;
    if (!there || dist2(u.p, c) > reach * reach) {
      if (u.work > 0) u.work = 0;
      const to = spot ?? c, same = unitsFromCm(60);
      if (u.walking && dist2(u.target, to) <= same * same) return;
      // (Each time it stops short it tries again; with no way there it gives up.)
      if (--u.work < -SPY.tries) return this.endFight(u);
      this.setTarget(u, to);
      u.walking = true;
      u.running = true;
      u.acting = false;
      this.wait(u, this.paths.request(this.pointOf(to, u.point), [u.point]));
      return;
    }
    if (u.work < 0) u.work = 0;
    this.stand(u, c);
    if (++u.work < COMBAT.setFireTicks) return;
    u.veilT = 0;
    // Step 267 (Elliott): only the building it was sent to burns.
    this.buildings.apply({ kind: 'burn', id: b.id, lone: true });
    this.buildingHurt.set(b.id, this.tickNo);
    u.work = 0;
    if (u.disguisedAs >= 0 && this.stealable(u, b)) this.learn(u, b);
    this.slipAway(u, b);
  }

  /** Step 234: its fire lit, a disguised Shade walks off and stands about near by, by its "own" people for choice. */
  private slipAway(u: Unit, b: Building): void {
    this.endFight(u);
    if (u.disguisedAs < 0 || u.order !== ORDER_NONE || u.state !== ALIVE) return;
    const at = this.blendSpot(u, b);
    if (at) this.runTo(u, at);
  }

  private runTo(u: Unit, at: V): void {
    this.startMove(u, at);
    this.groupPath([u], at);
  }

  private blendSpot(u: Unit, b: Building): V | null {
    const c = this.info(b).c, e = this.basis(c), far = unitsFromCm(SPY.blendCm[SPY.blendCm.length - 1] + 4600), by = unitsFromCm(SPY.beside), hot = unitsFromCm(1000);
    const about = this.list.filter((w) => w !== u && w.state === ALIVE && !w.inside && w.eve !== EVE_INSIDE && dist2(w.p, c) <= far * far);
    const kin = about.filter((w) => w.tribe === u.disguisedAs && w.role === ROLE_KIN), eyes = about.filter((w) => w.tribe !== u.tribe && w.role === ROLE_SHADE && w.disguisedAs < 0 && !w.onTower);
    const fires = this.buildings.list.filter((o) => o.fire > 0 && o.state !== DESTROYED).map((o) => this.info(o).c);
    const spotR = unitsFromCm(COMBAT.spotCm + 200);
    let best: V | null = null, bs = Infinity;
    for (const cm of SPY.blendCm)
      for (const [x, y] of Units.ROUND) {
        const r = unitsFromCm(cm), q = this.offset(c, e, Math.trunc((x * r) / 1000), Math.trunc((y * r) / 1000)), pt = this.pointOf(q);
        if (!this.free(q, pt, unitsFromCm(20)) || this.crowded(q, 2 * UNIT_RULES.bodyR + unitsFromCm(60))) continue;
        if (fires.some((f) => dist2(f, q) < hot * hot)) continue;
        let s = isqrt(dist2(u.p, q));
        if (!kin.some((w) => dist2(w.p, q) < by * by)) s += unitsFromCm(1200);
        if (eyes.some((w) => dist2(w.p, q) < spotR * spotR)) s += unitsFromCm(5000);
        if (s < bs) {
          bs = s;
          best = q;
        }
      }
    return best;
  }

  /** Step 234: whether a Shade may put on a disguise now (one just unmasked must get away first). */
  mayDisguise(u: Unit): boolean {
    return u.role === ROLE_SHADE && u.state === ALIVE && !u.bolt && !u.listen && !(u.revealed >= 0 && this.tickNo - u.revealed < SPY.shakenTicks);
  }

  /** Step 234 (Elliott): a disguised Shade is found out: it runs for a safe place and hides there (out in the open country it hides where it is). */
  private unmask(u: Unit): void {
    if (u.disguisedAs < 0) return;
    u.disguisedAs = -1;
    u.revealed = this.tickNo;
    if (u.role === ROLE_SHADE && u.state === ALIVE && !u.listen && !u.vessel && !u.inside && !u.callT && !u.scout && !this.combat2) {
      if (this.safeAt(u, u.p, SPY.safeCm)) this.apply({ kind: 'lookout', ids: [u.id], on: true });
      else this.boltOff(u, 1);
    }
  }

  private boltOff(u: Unit, attempt: number): void {
    const home = this.villagePos(u.village % this.terrain.villages.length);
    const at = (attempt < SPY.tries - 1 ? this.refuge(u, home) : null) ?? this.standBy(home, this.pointOf(home), this.basis(home), true, []);
    this.runTo(u, at);
    u.sneak = false;
    u.bolt = attempt;
  }

  /** Step 234: whether p is well away from every other tribe's buildings and people. */
  private safeAt(u: Unit, p: readonly number[], cm: number): boolean {
    const r = unitsFromCm(cm), a = unitsFromCm(SPY.peopleCm);
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED || dist2(this.info(b).c, p) > r * r) continue;
      const v = this.villageOfSite(b);
      if (v >= 0 && v !== u.village) return false;
    }
    return !this.list.some((w) => w.tribe !== u.tribe && w.state === ALIVE && !w.inside && w.role !== ROLE_WANDERER && dist2(w.p, p) <= a * a);
  }

  /** Step 234: the nearest ring round a Shade with a safe place on it, and of those the place nearest home. */
  private refuge(u: Unit, home: readonly number[]): V | null {
    const e = this.basis(u.p);
    for (const cm of SPY.refugeCm) {
      const r = unitsFromCm(cm);
      let best: V | null = null, bd = Infinity;
      for (const [x, y] of Units.ROUND) {
        const q = this.offset(u.p, e, Math.trunc((x * r) / 1000), Math.trunc((y * r) / 1000)), d = dist2(q, home);
        if (d >= bd || !this.free(q, this.pointOf(q), unitsFromCm(10)) || !this.safeAt(u, q, SPY.safeCm)) continue;
        bd = d;
        best = q;
      }
      if (best) return best;
    }
    return null;
  }

  /** Step 234, each tick, a Shade on the run: once it stops somewhere safe it hides there; else it runs on, in the end home. */
  private boltTick(u: Unit): void {
    if (u.state !== ALIVE || u.order === ORDER_MOVE) return;
    if (u.order !== ORDER_NONE || u.listen || u.vessel) {
      u.bolt = 0;
      return;
    }
    if (u.bolt < SPY.tries && !this.safeAt(u, u.p, SPY.safeCm - 1000)) return this.boltOff(u, u.bolt + 1);
    u.bolt = 0;
    this.apply({ kind: 'lookout', ids: [u.id], on: true });
  }

  /** Step 154: enemies each tribe follows, and what it has learnt of others (scouting.ts). */
  readonly marks: Mark[] = [];
  readonly secrets: Secret[] = [];

  /** What a Shade is sent to do at a building or an enemy (ERRAND_*). */
  private errand(u: Unit, what: number, id: number): void {
    this.warOrder(u, ORDER_ATTACK);
    u.fireB = id;
    u.errand = what;
    u.work = 0;
  }

  /** Whether a building can tell a Shade something: another tribe's, finished, of a kind that holds a secret. */
  stealable(u: { village: number }, b: Building): boolean {
    return secretOf(b.type) >= 0 && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && this.villageOfSite(b) >= 0 && this.villageOfSite(b) !== u.village;
  }

  private canMark(u: Unit, foe: Unit): boolean {
    const r = unitsFromCm(u.lookT >= SCOUT.settleTicks ? SCOUT.markLookoutCm : SCOUT.markCm);
    return dist2(u.p, foe.p) <= r * r;
  }

  /** The enemy and those of its tribe round it, nearest first. */
  private placeMark(u: Unit, foe: Unit): void {
    const r = unitsFromCm(SCOUT.markGroupCm);
    const ids = this.list
      .filter((w) => w === foe || (w.tribe === foe.tribe && this.fightable(w) && this.hostile(u, w) && dist2(w.p, foe.p) <= r * r))
      .sort((a, b) => dist2(a.p, foe.p) - dist2(b.p, foe.p) || a.id - b.id)
      .slice(0, SCOUT.markMax)
      .map((w) => w.id);
    const old = this.marks.findIndex((k) => k.by === u.id);
    if (old >= 0) this.marks.splice(old, 1);
    this.marks.push({ tribe: u.tribe, by: u.id, ids, until: this.tickNo + SCOUT.markTicks });
  }

  /** A Shade on its way to mark someone or steal a secret. */
  private scoutErrand(u: Unit): void {
    if (u.errand === ERRAND_MARK) {
      const foe = this.byId(u.fireB);
      if (!foe || !this.fightable(foe) || !this.hostile(u, foe)) return this.endFight(u);
      if (!this.canMark(u, foe)) return this.closeIn(u, foe.p, unitsFromCm(SCOUT.markCm - 300));
      this.placeMark(u, foe);
      return this.endFight(u);
    }
    const b = this.building(u.fireB);
    if (!b || !this.stealable(u, b) || u.disguisedAs < 0) return this.endFight(u);
    const c = this.info(b).c, r = this.bRadius(b) + unitsFromCm(90), near = r + unitsFromCm(60);
    if (dist2(u.p, c) > near * near) {
      u.work = 0;
      return this.closeIn(u, c, r);
    }
    this.stand(u, c);
    if (++u.work < SCOUT.stealTicks) return;
    this.learn(u, b);
    u.work = 0;
    this.endFight(u);
  }

  /** Its tribe knows what this building tells, for a while. */
  private learn(u: Unit, b: Building): void {
    const of = this.villageOfSite(b), kind = secretOf(b.type), until = this.tickNo + SCOUT.secretTicks;
    const known = this.secrets.find((k) => k.tribe === u.tribe && k.of === of && k.kind === kind);
    if (known) known.until = until;
    else this.secrets.push({ tribe: u.tribe, of, kind, until });
  }

  /** Step 246: what a tribe has ever seen of the land (per grid point; set by the world: vision.ts). */
  explored: ((tribe: number) => Uint8Array) | null = null;
  /** Step 246: the land the scouts of each village are exploring (one for each piece of land they stand on). */
  private readonly surveys: Survey[] = [];

  /** The Spirit Circle of a village, or the middle of the village while it has none. */
  private circlePos(v: number): V {
    const b = this.circleOf(v), c = b ? this.info(b).c : this.villagePos(v % this.terrain.villages.length);
    return [c[0], c[1], c[2]];
  }

  private beginScout(u: Unit): void {
    u.scout = true;
    u.scoutTo = -1;
    u.scoutTries = 0;
    u.scouted = -1;
  }

  private surveyFor(u: Unit): Survey {
    const g = this.graph, mine = (p: number): Survey | undefined => this.surveys.find((x) => x.village === u.village && x.seen[p] === 1);
    let s = mine(u.point);
    // (On a point nobody can stop on, a trunk's or a ledge's: the land beside it.)
    for (let k = g.nStart[u.point]; !s && k < g.nStart[u.point + 1]; k++) s = mine(g.nList[k]);
    if (!s) {
      s = new Survey(this.graph, this.paths, u.village, u.point, this.circlePos(u.village), this.tickNo);
      this.surveys.push(s);
    }
    return s;
  }

  /**
   * Step 246 (Elliott), each tick: Shades exploring by themselves. One looks for its next place a tick at most, so many
   * scouts cost no more than one. They don't fight: hit, held up or knocked down, they go on with their search.
   */
  private exploreTick(): void {
    const T = this.tickNo, known = this.explored;
    let any = false;
    for (const u of this.list) any = any || u.scout;
    if (!any || !known) {
      this.surveys.length = 0;
      return;
    }
    // (A Survey no scout uses any more goes; of those still being made, one goes on.)
    for (let k = this.surveys.length - 1; k >= 0; k--) if (!this.list.some((u) => u.scout && u.village === this.surveys[k].village)) this.surveys.splice(k, 1);
    this.surveys.find((s) => !s.done)?.step();
    let picked = false;
    for (const u of this.list) {
      if (!u.scout) continue;
      if (u.vessel || u.state === DEAD || u.state === DROWNED) {
        u.scout = false;
        continue;
      }
      if (u.state !== ALIVE || u.listen || u.callT || u.tranceT || u.fearT > T || picked) continue;
      const exp = known(u.tribe), to = u.scoutTo, going = u.order === ORDER_MOVE;
      // Held up on its way (a tight corner by the water): it counts as having stopped short.
      let held = false;
      if (going && !u.pend) {
        if (u.stall === 0) { u.stallP[0] = u.p[0]; u.stallP[1] = u.p[1]; u.stallP[2] = u.p[2]; }
        const far = unitsFromCm(EXPLORE.heldCm);
        if (++u.stall >= EXPLORE.heldTicks) {
          held = dist2(u.p, u.stallP) < far * far;
          u.stall = 0;
        }
      }
      if (to >= 0 && going && !u.noWay && !held) {
        // On its way: on to the next place once this one is seen and it has come a good way.
        const leg = unitsFromCm(EXPLORE.legCm);
        if ((T + u.id) % EXPLORE.every !== 0 || !exp[to] || dist2(u.p, u.scoutFrom) < leg * leg) continue;
      } else if (to >= 0 && !exp[to] && (u.noWay || ++u.scoutTries >= EXPLORE.tries)) {
        this.surveyFor(u).giveUp(to);
      }
      picked = true;
      u.stall = 0;
      this.scoutOn(u, exp);
    }
  }

  /** Sends a scout to its next place, or home when there is none. */
  private scoutOn(u: Unit, explored: Uint8Array): void {
    const s = this.surveyFor(u), others: number[][] = [], P = this.graph.pos;
    for (const w of this.list) if (w !== u && w.scout && w.tribe === u.tribe && w.scoutTo >= 0) others.push([P[w.scoutTo * 3], P[w.scoutTo * 3 + 1], P[w.scoutTo * 3 + 2]]);
    const to = s.next(u.p, explored, others);
    if (to < 0) {
      if (!s.done) return;
      // Land may have been raised or a slope levelled since: looked at once more.
      if (this.tickNo - s.born > EXPLORE.freshTicks) {
        this.surveys.splice(this.surveys.indexOf(s), 1);
        return;
      }
      const home = this.circlePos(u.village);
      this.runTo(u, this.standBy(home, this.pointOf(home), this.basis(home), true, []));
      u.scouted = this.tickNo;
      return;
    }
    const tries = to === u.scoutTo ? u.scoutTries : 0;
    this.runTo(u, [P[to * 3], P[to * 3 + 1], P[to * 3 + 2]]);
    u.scout = true;
    u.scoutTo = to;
    u.scoutTries = tries;
    u.scoutFrom[0] = u.p[0]; u.scoutFrom[1] = u.p[1]; u.scoutFrom[2] = u.p[2];
  }

  /** Step 154, each tick: Lookouts settle while they stand still; marks and secrets run out. */
  private scoutTick(): void {
    const T = this.tickNo;
    this.exploreTick();
    for (const u of this.list) {
      if (u.bolt) this.boltTick(u);
      if (!u.lookout) continue;
      if (u.state !== ALIVE || u.role !== ROLE_SHADE || u.order !== ORDER_NONE || u.listen || u.fearT > T) {
        this.endLookout(u);
        u.hold = false;
      } else u.lookT = u.speed > 0 ? 0 : Math.min(SCOUT.settleTicks, u.lookT + 1);
    }
    for (let k = this.marks.length - 1; k >= 0; k--) {
      const m = this.marks[k];
      m.ids = m.ids.filter((id) => {
        const w = this.byId(id);
        return !!w && w.tribe !== m.tribe && w.state !== DEAD && w.state !== DROWNED;
      });
      if (T >= m.until || !m.ids.length) this.marks.splice(k, 1);
    }
    for (let k = this.secrets.length - 1; k >= 0; k--) if (T >= this.secrets[k].until) this.secrets.splice(k, 1);
  }

  /** Step 154: who has noticed each Lookout: enemies close by, from further their Shades and whoever is up on a Watch Tower. */
  private noticeLookouts(): void {
    for (const u of this.list) {
      if (!u.lookout) continue;
      let bits = 0;
      this.nearFighters(u.p, unitsFromCm(SCOUT.noticeTowerCm + SCOUT.keepCm), (w) => {
        if (w.tribe === u.tribe || w.role === ROLE_WANDERER || w.state !== ALIVE || (bits >> w.tribe) & 1) return;
        const cm = w.onTower ? SCOUT.noticeTowerCm : w.role === ROLE_SHADE && w.disguisedAs < 0 ? SCOUT.noticeShadeCm : SCOUT.noticeCm;
        const r = unitsFromCm(cm + ((u.noticed >> w.tribe) & 1 ? SCOUT.keepCm : 0));
        if (dist2(w.p, u.p) <= r * r) bits |= 1 << w.tribe;
      });
      u.noticed = bits;
    }
  }

  /** Step 251: whether a tribe sees a point now (set by the world). */
  sees: (tribe: number, point: number) => boolean = () => true;
  /** Step 157: whether a tribe sees a point now (set in matches with night: nobody throws at what is hidden in the dark). */
  seenBy: ((tribe: number, point: number) => boolean) | null = null;
  /** Step 157: an enemy further off than a warrior looks for a fight, and out of the tribe's sight. */
  private unseen(u: Unit, f: Unit): boolean {
    const r = unitsFromCm(COMBAT.scanCm);
    return !!this.seenBy && dist2(f.p, u.p) > r * r && !this.seenBy(u.tribe, f.point);
  }

  /** Step 234: how far someone up on a Watch Tower at p sees now (cm; set by the world: less by night). */
  towerSightCm: (p: readonly number[]) => number = () => COMBAT.spotTowerCm;

  /** Step 152: a Shade that isn't disguised itself sees through any enemy Shade's disguise near it (much further from a Watch Tower). */
  private spotShades(): void {
    const hidden = this.fighters.filter((u) => u.role === ROLE_SHADE && u.disguisedAs >= 0 && u.state === ALIVE);
    if (!hidden.length) return;
    for (const s of this.list) {
      if (s.role !== ROLE_SHADE || s.disguisedAs >= 0 || s.state !== ALIVE || s.listen || (s.inside && !this.guardsHome(s))) continue;
      // Step 234 (Elliott): up on a Watch Tower it unmasks whoever comes within the tower's sight.
      const r = unitsFromCm(s.onTower ? this.towerSightCm(s.p) : s.inside ? HOME_WAR.spotCm : COMBAT.spotCm);
      for (const h of hidden) {
        if (h.disguisedAs < 0 || h.tribe === s.tribe || dist2(h.p, s.p) > r * r) continue;
        this.unmask(h);
      }
    }
  }

  /** Step 152: each Hut's last tick in trouble (an armed enemy at its door). */
  private readonly alarms = new Map<number, number>();
  /**
   * Step 152, step 205 (Elliott): what those inside a home do when enemies come. Kin stay in shelter. Of its guards,
   * Shieldbearers charge out at attackers near it, Truthsingers come out to win them over, and both go back in when all
   * is calm; Emberthrowers throw from inside (fightTick), Shades keep watch. A fire brings everyone out.
   */
  private hutAlarm(): void {
    const T = this.tickNo, H = HOME_WAR;
    const near = new Map<number, Unit | null>();
    for (const u of this.list) {
      if (u.state !== ALIVE || u.type !== KIN) continue;
      const hut = this.homeInside(u);
      if (!hut) {
        if (u.backIn) this.backInside(u);
        continue;
      }
      const b = this.building(hut);
      if (!b) continue;
      if (b.fire > 0) {
        if (u.order !== ORDER_STAY) this.endEvening(u);
        continue; // (Those who stay come out in stayTick.)
      }
      const door = this.info(b).door;
      let foe = near.get(hut);
      if (foe === undefined) {
        foe = this.nearestEnemy(u, door, unitsFromCm(H.calmCm), true) ?? null;
        near.set(hut, foe);
        if (foe) this.alarms.set(hut, T);
      }
      if (u.shelter) {
        if (!foe && T - (this.alarms.get(hut) ?? -1000) >= H.calmTicks) this.comeOut(u);
        continue;
      }
      if (!foe || !this.guardsHome(u)) continue;
      let go: Unit | undefined;
      if (u.role === ROLE_SHIELD) go = this.raiderNear(u, door, unitsFromCm(T - (this.buildingHurt.get(hut) ?? -1000) <= 10 ? H.chargeHitCm : H.chargeCm));
      else if (u.role === ROLE_SINGER && T >= u.chantCool) go = this.raiderNear(u, door, unitsFromCm(H.singCm), true);
      if (!go) continue;
      this.comeOut(u);
      u.order = ORDER_NONE;
      u.backIn = hut;
      this.autoFight(u, go);
    }
  }

  /** Step 205: the home someone is inside of now (0 none). */
  private homeInside(u: Unit): number {
    return u.order === ORDER_STAY ? (u.inside ? u.stay : 0) : u.eve === EVE_INSIDE ? u.hutId || u.homeId : 0;
  }

  /** Step 205: a warrior inside the home it guards. */
  guardsHome(u: Unit): boolean {
    return u.inside && u.order === ORDER_STAY && isWarrior(u);
  }

  /** Step 205: enemies went into this home a short while ago: nobody goes back there yet. */
  private unsafe(home: number): boolean {
    return this.tickNo < (this.storms.get(home)?.until ?? 0);
  }

  /** Step 205: a Kin without an order runs home from attackers and shelters there, when its door is near and not behind them. */
  private runHome(u: Unit): boolean {
    const H = HOME_WAR, b = u.homeId ? this.building(u.homeId) : undefined;
    if (!b || !this.capOf(b) || b.fire > 0 || this.unsafe(b.id) || u.vessel || u.gathered) return false;
    const door = this.info(b).door, d = dist2(u.p, door), far = unitsFromCm(H.shelterCm);
    if (d > far * far) return false;
    const f = this.nearestEnemy(u, u.p, unitsFromCm(H.fearCm), true);
    if (!f || dist2(f.p, door) <= d) return false;
    this.warOrder(u, ORDER_STAY);
    u.tower = 0;
    u.moveIn = 0;
    u.stay = b.id;
    u.shelter = true;
    this.setPost(u, door);
    return true;
  }

  // ---------------------------------------------------------------- step 205: storming a home
  /** Per home being stormed: who is inside (0: nobody just now), the tick the next of its people is driven out, and until when nobody goes back in. */
  readonly storms = new Map<number, { by: number; next: number; until: number }>();

  /** The people in a home whom u's side can drive out: its guards first. */
  private folkInside(b: Building, u: Unit): Unit[] {
    return this.list.filter((w) => w.state === ALIVE && w.type === KIN && this.homeInside(w) === b.id && this.hostile(u, w)).sort((a, z) => (isWarrior(a) ? 0 : 1) - (isWarrior(z) ? 0 : 1) || a.id - z.id);
  }

  /** An attacker of a home with people in it: the first at the door goes in, the others wait round it. False: nobody is in there. */
  private stormAt(u: Unit, b: Building): boolean {
    const T = this.tickNo, H = HOME_WAR;
    if (!this.capOf(b) || b.fire > 0 || u.gathered) return false;
    const S = this.storms.get(b.id), open = !S || !S.by;
    if (open && !this.folkInside(b, u).length) return false;
    const door = this.info(b).door, d = dist2(u.p, door), at = unitsFromCm(open ? H.doorCm : H.waitCm);
    if (d > at * at) {
      // (Along the paths: the home itself often stands in the straight way to its door.)
      if (!(u.walking && dist2(u.target, door) <= unitsFromCm(20) ** 2)) {
        this.setTarget(u, door);
        u.walking = true;
        u.running = true;
        u.acting = false;
        this.seek(u, door);
      }
      return true;
    }
    if (!open) {
      this.stand(u, door);
      u.acting = false;
      return true;
    }
    if (S) S.by = u.id;
    else this.storms.set(b.id, { by: u.id, next: T + H.stormTicks, until: T + H.stormTicks });
    u.storm = b.id;
    u.inside = true;
    u.speed = 0;
    u.walking = u.running = u.acting = false;
    this.unwait(u);
    u.path = null;
    return true;
  }

  /** Each tick: whoever is inside an enemy home drives one of its people out every stormTicks, and comes out when it is empty. */
  private stormTick(): void {
    const T = this.tickNo, H = HOME_WAR;
    for (const [id, S] of this.storms) {
      const b = this.building(id), u = S.by ? this.byId(S.by) : undefined;
      if (!S.by) {
        if (T >= S.until && T >= S.next) this.storms.delete(id);
        continue;
      }
      const on = !!u && u.state === ALIVE && u.storm === id && u.inside && u.order === ORDER_ATTACK && u.foeB === id && this.hittable(b) && b.fire === 0;
      const folk = on ? this.folkInside(b, u) : [];
      if (!on || !folk.length) {
        S.by = 0;
        if (u && u.storm === id) {
          u.storm = 0;
          if (u.order !== ORDER_TRAIN && u.order !== ORDER_STAY) u.inside = false;
        }
        continue;
      }
      S.until = T + H.unsafeTicks;
      if (T < S.next) continue;
      S.next = T + H.stormTicks;
      this.buildingHurt.set(id, T);
      this.struckB.push({ at: T, b: id, from: null, cost: 0, how: 'inside' });
      this.driveOut(folk[0], b, u);
    }
  }

  /** Someone is thrown out of the door of their home, and fights whoever is there; attackers waiting outside turn on them. */
  private driveOut(p: Unit, b: Building, by: Unit): void {
    const guard = p.order === ORDER_STAY && !p.shelter, door = this.info(b).door, r = unitsFromCm(HOME_WAR.fightCm);
    if (p.order === ORDER_STAY) this.comeOut(p);
    else this.endEvening(p);
    if (isWarrior(p)) {
      p.order = ORDER_NONE;
      this.setPost(p, door);
    }
    const foe = this.nearestEnemy(p, door, r, true);
    if (foe && !(p.role === ROLE_SINGER && (foe.role === ROLE_SINGER || foe.type === CALLER))) this.autoFight(p, foe);
    this.knock(p, this.info(b).c, unitsFromCm(HOME_WAR.throwCm), true);
    if (guard) p.backIn = b.id;
    let n = 0;
    for (const w of this.armed) {
      if (n >= HOME_WAR.setOn || w === by || w.order !== ORDER_ATTACK || w.foeB !== b.id || w.storm || dist2(w.p, door) > r * r) continue;
      this.autoFight(w, p);
      n++;
    }
  }

  /** The nearest armed enemy (no Truthsinger) within r of p. */
  private raiderNear(u: Unit, p: readonly number[], r: number, noCaller = false): Unit | undefined {
    let best: Unit | undefined, bd = r * r;
    this.nearFighters(p, r, (w) => {
      if (!this.fArmed.has(w) || w.role === ROLE_SINGER || (noCaller && w.type === CALLER) || w.vessel || w.onTower || !this.fightable(w) || !this.hostile(u, w) || this.listensTo(w, u.tribe)) return;
      const d = dist2(p, w.p);
      if (d < bd || (d === bd && best && w.id < best.id)) {
        bd = d;
        best = w;
      }
    });
    return best;
  }

  /** Step 152: one that came out to defend its Hut goes back in when it has been calm for calmTicks. */
  private backInside(u: Unit): void {
    const b = this.building(u.backIn);
    if (!b || b.state === DESTROYED || this.villageOfSite(b) !== u.village) {
      u.backIn = 0;
      return;
    }
    if (b.fire > 0 || this.unsafe(b.id) || this.tickNo - (this.buildingHurt.get(b.id) ?? -1000) < HOME_WAR.calmTicks) return;
    if (u.listen || u.foeU || (u.order !== ORDER_WANDER && u.order !== ORDER_NONE)) return;
    if (this.raiderNear(u, this.info(b).door, unitsFromCm(HOME_WAR.chargeCm))) {
      this.alarms.set(b.id, this.tickNo);
      return;
    }
    if (this.tickNo - (this.alarms.get(b.id) ?? -1000) < (isWarrior(u) ? HOME_WAR.guardCalm : HOME_WAR.calmTicks)) return;
    u.backIn = 0;
    this.enterHut([u.id], b.id);
  }

  /** Step 152: a fire that has taken hold is seen: up to dousers idle Kin near it come and put it out, unasked. */
  private fireWatch(): void {
    for (const b of this.buildings.list) {
      if (b.fire < COMBAT.douseAt || b.state === DESTROYED || !isKinBuilt(b.type)) continue;
      const v = this.villageOfSite(b), c = this.info(b).c, r = unitsFromCm(COMBAT.douseCm);
      let there = 0;
      const near: Unit[] = [];
      for (const u of this.list) {
        if (u.village !== v || u.state !== ALIVE) continue;
        if (u.douse === b.id) there++;
        else if (this.trainable(u) && (u.order === ORDER_WANDER || u.order === ORDER_NONE || u.self === 1) && !u.log && !u.basket && !u.inside && !u.vessel && !this.booked(u) && !u.listen && u.sickT <= this.tickNo && u.fearT <= this.tickNo && dist2(u.p, c) <= r * r) near.push(u);
      }
      if (there || !near.length || this.raiderNear(near[0], c, unitsFromCm(COMBAT.fleeCm))) continue;
      near.sort((a, z) => dist2(a.p, c) - dist2(z.p, c) || a.id - z.id);
      const us = near.slice(0, COMBAT.dousers);
      for (const u of us) if (u.eve === EVE_INSIDE) this.endEvening(u);
      this.startAct({ kind: 'act', ids: us.map((u) => u.id), act: DO_BUILD, target: c, ringCm: Math.trunc((this.bRadius(b) * PLANET_RADIUS_M * 100) / R) + 90 });
      for (const u of us) {
        u.douse = b.id;
        u.self = 1;
      }
    }
  }

  /** Fire spreads between buildings within 3 m (edge to edge), once a second; step 267: a Shade's fire never does. */
  private spreadFire(): void {
    const list = this.buildings.list;
    const gap = unitsFromCm(COMBAT.spreadCm);
    for (const a of list) {
      if (a.fire < 200 || a.lone || a.state === DESTROYED) continue;
      const ca = this.info(a).c, ra = this.bRadius(a);
      for (const b of list) {
        if (b === a || b.fire > 0 || b.state === DESTROYED || !isKinBuilt(b.type) || b.progress <= 0) continue;
        const r = ra + this.bRadius(b) + gap;
        if (dist2(ca, this.info(b).c) > r * r) continue;
        if (this.rng.nextInt(COMBAT.spreadOdds) === 0) this.buildings.apply({ kind: 'burn', id: b.id });
      }
    }
  }

  /** Each tick, after the warriors' own orders: everything fighting. */
  private fightTick(): void {
    const T = this.tickNo;
    if (this.gates.length || this.drakes.length) this.travelTick();
    if (this.gathering) this.gatherTick();
    // Step 31: lava kills anyone who touches it, at once (wards and havens are no help).
    const LA = this.spells.lava;
    if (LA.active.length)
      for (const u of this.list) {
        if ((u.state !== ALIVE && u.state !== DOWN) || u.inside || u.vessel || u.onTower || u.phantomT) continue;
        const pt = u.point;
        // Step 50 (Elliott): a Spiritcaller walks through her own lava unharmed.
        if (pt >= 0 && LA.vol[pt] > 0 && LA.heat[pt] > 0 && !this.isCasterOf(u, LA.own[pt] - 1)) {
          u.burnT = T + 30;
          this.kill(u, false);
        }
      }
    this.fighters = this.list.filter((u) => this.fightable(u));
    this.armed = this.fighters.filter((u) => this.armedUnit(u) && u.state === ALIVE);
    this.fillFighterGrid();
    this.pairTick();
    this.stormTick();
    this.landBlows();
    if (this.balls.length && this.balls.some((b) => b.at <= T)) {
      const landing = this.balls.filter((b) => b.at <= T);
      const flying = this.balls.filter((b) => b.at > T);
      this.balls.length = 0;
      this.balls.push(...flying);
      for (const b of landing) this.landBall(b);
    }
    while (this.impacts.length && this.impacts[0].at < T - 50) this.impacts.shift();
    // Listeners per singer this tick.
    const listeners = new Map<number, number>();
    for (const u of this.list) if (u.listen && u.state === ALIVE) listeners.set(u.listen, (listeners.get(u.listen) ?? 0) + 1);
    const scanR = unitsFromCm(COMBAT.scanCm), fleeR = unitsFromCm(COMBAT.fleeCm);
    for (const u of this.list) {
      if (u.state === ALIVE && (u.inside || u.eve === EVE_INSIDE)) {
        // Step 201: people heal in a home too, twice as fast in a large one.
        const h = (T + u.id) % 10 === 0 && u.hp < this.hpMax(u) && T - u.hurt >= COMBAT.healAfter ? this.building(u.eve === EVE_INSIDE ? u.hutId : u.stay) : undefined;
        if (h && this.capOf(h)) u.hp = Math.min(this.hpMax(u), u.hp + BUILD.homeHeal[Units.livedSize(h)]);
        // Step 205: an Emberthrower on guard throws from inside.
        if (u.role === ROLE_EMBER && u.order === ORDER_STAY && T >= u.nextSwing && (T + u.id) % COMBAT.scanTicks === 0) {
          const f = this.fireAt(u);
          if (f) this.attackNow(u, f, undefined, f.p);
        }
      }
      if (u.state !== ALIVE || u.inside || u.eve === EVE_INSIDE) continue;
      // Healing: 1 a second after 10 s unhurt.
      if ((T + u.id) % 10 === 0 && u.hp < this.hpMax(u) && T - u.hurt >= COMBAT.healAfter) u.hp++;
      // Step 72: a hot pool heals fast (hurt or not).
      if (this.hotPool && this.hotPool[u.point] === 1 && (T + u.id) % HOTSPRINGS.healEvery === 0 && u.hp < this.hpMax(u)) u.hp++;
      // Spell book batch 2: Mending Rain heals its tribe's people to full over its time.
      if (this.spells.zones.length && u.hp < this.hpMax(u) && this.spells.inZone(SPELL_MEND, u.village, u.p))
        u.hp = Math.min(this.hpMax(u), u.hp + Math.trunc((this.hpMax(u) + LAND.mend.ticks - 1) / LAND.mend.ticks));
      if (u.sickT && this.spells.zones.length && this.spells.inZone(SPELL_MEND, u.village, u.p)) {
        u.sickT = 0;
        u.sickPow = 0;
        u.sickBy = -1;
        u.sickImm = T + LAND.sick.immuneTicks;
      }
      // Spell book batch 4: phantoms vanish when their time is up; a trance runs its course.
      if (u.phantomT && T >= u.phantomT) {
        this.vanish(u);
        continue;
      }
      if (u.tranceT) this.tranceTick(u);
      if (this.combat2 && COMBAT2.nerveOn && (T + u.id) % 10 === 7) this.nerveTick(u);
      // Step 27b: Ember Rain's fire on a person burns till it goes out.
      if (u.burnT > T && (T + u.id) % LAND.embers.burnEvery === 0) {
        this.hurtUnit(u, LAND.embers.burnDmg, null, u.p);
        if (u.state !== ALIVE) continue;
      }
      // Step 59: Wasting Fever: its cloud while it hangs, and the sickness.
      if (u.sickT === 0 && this.spells.zones.length) {
        const by = this.spells.sickCloudBy(u.p, u.village);
        if (by >= 0) this.catchSick(u, 100, by);
      }
      if (u.sickT) {
        this.sickTick(u);
        if (u.state !== ALIVE) continue;
      }
      // Spell book batch 3: panic.
      if (u.fearT > T && this.curseTick(u)) continue;
      if (u.callT) {
        this.callTick(u);
        continue;
      }
      if (u.listen) {
        this.listenTick(u);
        continue;
      }
      if (u.fireB) {
        if (u.errand === ERRAND_FIRE) this.setFireTick(u);
        else this.scoutErrand(u);
        continue;
      }
      if (u.order === ORDER_ATTACK && (u.foeU || u.foeB)) {
        this.fightOn(u);
        continue;
      }
      // Douse: Kin round a burning building beat the fire down; when it is out they mend it.
      if (u.douse) {
        const b = this.building(u.douse);
        if (u.order !== ORDER_ACT || u.act !== DO_BUILD) u.douse = 0;
        else
        if (!b || b.state === DESTROYED) {
          u.douse = 0;
          this.goLife(u);
        } else if (b.fire > 0) {
          if (u.acting) this.buildings.apply({ kind: 'douse', id: b.id, amount: COMBAT.douse });
        } else {
          const id = b.id, own = u.self === 1;
          u.douse = 0;
          this.goLife(u);
          // (Step 152: one that came unasked goes back to its day; idle Kin mend it as they do any damage.)
          if (!own) this.apply({ kind: 'build', ids: [u.id], site: id });
        }
        if (u.douse) continue;
      }
      if ((T + u.id) % COMBAT.scanTicks !== 0) continue;
      if (u.vessel && u.role !== ROLE_EMBER) continue;
      if (u.routed) continue;
      // Step 54: up in a tower she stays there and casts.
      if (u.type === CALLER && u.onTower) continue;
      if (this.armedUnit(u)) {
        // Warriors and Spiritcallers take on enemies near them: idle (stand ground: only within reach), on guard
        // (near the spot), on attack-move. Not while casting, chanting by order, or disguised.
        // Under a Mist Veil they wait unseen until ordered (attacking ends the veil); step 159: attack-moving is such an order.
        if (u.spell >= 0 || (u.role === ROLE_SHADE && u.disguisedAs >= 0 && !this.combat2) || u.lookout || u.bolt || u.scout || (u.veilT > T && u.order !== ORDER_AMOVE) || this.swaying(u)) continue;
        // Step 217: back to its prayers once no enemy is near.
        const next = u.order === ORDER_NONE && isWarrior(u) ? u.queue[0] : undefined;
        if (next?.kind === 'order' && (next.cmd.kind === 'worship' || next.cmd.kind === 'fireside') && !this.nearestEnemy(u, u.p, scanR)) {
          this.nextOrder(u);
          continue;
        }
        // Step 217: a warrior at prayer gets up to meet an enemy, and kneels again once that is done.
        const head = this.kneelsAtHead(u);
        if (head) {
          const near = this.nearestEnemy(u, u.p, scanR);
          if (!near || this.unseen(u, near)) continue;
          const back: UnitCommand = this.sentToFire(u) ? { kind: 'fireside', ids: [u.id], fire: head } : { kind: 'worship', ids: [u.id], head: head - HEAD_RULES.idBase };
          this.stopAct(u);
          u.order = ORDER_NONE;
          this.setPost(u, u.p);
          u.queue.unshift({ kind: 'order', cmd: back });
        }
        const o = u.order;
        // Step 279 (Elliott): on its way somewhere a Truthsinger stops when an enemy ahead comes in reach of its song, and goes on after.
        if (o === ORDER_MOVE && u.role === ROLE_SINGER && !u.chant && T >= u.chantCool && !u.tower && !u.board) {
          const f = this.singerPick(u, CHANT_U - unitsFromCm(100), true);
          if (f) this.autoFight(u, f);
          continue;
        }
        if (o !== ORDER_NONE && o !== ORDER_GUARD && o !== ORDER_AMOVE) continue;
        if (u.role === ROLE_SINGER) {
          // A Truthsinger chants at enemies near it rather than fighting.
          if (u.chant) continue;
          const still = u.hold || u.onTower;
          const f = this.singerPick(u, still ? unitsFromCm(COMBAT.chantCm) : scanR);
          if (f && (f.role === ROLE_SINGER ? !still : T >= u.chantCool) && this.nearPost(u, f)) this.autoFight(u, f);
          continue;
        }
        const still = u.hold || this.stands(u);
        let f = still || u.onTower ? this.nearestEnemy(u, u.p, this.attackReach(u, u.point, false))
          : o === ORDER_GUARD ? this.nearestEnemy(u, u.guard, unitsFromCm(WAR.guardCm) + this.attackReach(u, u.point, false))
          : this.nearestEnemy(u, u.p, Math.max(scanR, u.role === ROLE_EMBER ? this.attackReach(u, u.point, false) : 0));
        if (f && this.unseen(u, f)) f = undefined;
        // Step 25: melee spreads out, enemies nobody is fighting first (step 155, Elliott: in every match; everyone took
        // the nearest, so whole armies chased one man). COMBAT2: a disguised Shade goes for the soft back line.
        if (f && !still && o !== ORDER_GUARD) {
          if (this.combat2 && u.role === ROLE_SHADE && u.disguisedAs >= 0) f = this.softEnemy(u, scanR) ?? f;
          else if (this.melee(u)) f = this.pairEnemy(u, scanR, null) ?? f;
        }
        if (f && this.nearPost(u, f)) {
          this.autoFight(u, f);
          if (this.melee(u)) this.pairs.set(f.id, (this.pairs.get(f.id) ?? 0) + 1);
        }
      } else if (u.type === KIN && u.role === ROLE_KIN) {
        // Step 149 (Elliott): Kin join a fight close by (not those on your orders: moving, working).
        if (u.order === ORDER_ACT || u.order === ORDER_TRAIN || u.order === ORDER_STAY || u.order === ORDER_MOVE || (this.ordered(u) && u.self === 0)) continue;
        if (!this.combat2 && this.runHome(u)) continue;
        // (Not from Truthsingers: Kin stop to hear them.)
        if (this.combat2) {
          // Step 25b (COMBAT2): Kin stand and fight the enemies that come near (Truthsingers are listened to).
          const near = this.nearestEnemy(u, u.p, fleeR);
          const f = near && near.role !== ROLE_SINGER ? this.pairEnemy(u, fleeR, null) ?? near : undefined;
          if (f && f.role !== ROLE_SINGER) {
            this.autoFight(u, f);
            this.pairs.set(f.id, (this.pairs.get(f.id) ?? 0) + 1);
          }
          continue;
        }
        const f = this.nearestEnemy(u, u.p, fleeR, true);
        // (Step 234: nor after an unmasked Shade that runs: warriors do that. It ran for ever with the same Kin at its heels.)
        if (f && f.role !== ROLE_SINGER && !f.bolt) this.autoFight(u, f);
      }
    }
    this.makeRoom();
    this.chantTick(listeners);
    if (T % 5 === 1) {
      if (!this.combat2) this.spotShades();
      this.hutAlarm();
      this.noticeLookouts();
    }
    this.scoutTick();
    if (T % 10 === 3) this.spreadFire();
    if (T % 10 === 6) this.fireWatch();
    for (let k = this.callerBack.length - 1; k >= 0; k--) {
      const c = this.callerBack[k];
      if (c.at > T) continue;
      // Step 152: with no Spirit Circle standing she waits, and comes back as soon as one is built.
      if (!this.circleOf(c.village)) continue;
      this.callerBack.splice(k, 1);
      this.apply({ kind: 'spawnCaller', village: c.village });
    }
  }

  overlapReport(): { minPair: number; worstObstacle: number } {
    let minPair = Infinity, worstObstacle = 0;
    this.bucket();
    for (let k = 0; k < this.list.length; k++) {
      const u = this.list[k];
      this.forNear(u.point, (o) => {
        if (o > k) minPair = Math.min(minPair, isqrt(dist2(u.p, this.list[o].p)));
      });
      for (const map of this.maps)
        for (const o of map.near(u.point)) {
          const d = isqrt(dist2(u.p, [map.x[o], map.y[o], map.z[o]]));
          worstObstacle = Math.max(worstObstacle, map.r[o] + UNIT_RULES.bodyR - d);
        }
    }
    return { minPair, worstObstacle };
  }

  /** Kin in village life per activity (standing, strolling, talking), all villages. For tests and the overlay. */
  lifeShares(): number[] {
    const c = [0, 0, 0, 0];
    for (const u of this.list) if (u.order === ORDER_WANDER) c[u.activity]++;
    return c;
  }

  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.list.length);
    for (const u of this.list) {
      mix(u.id); mix(u.p[0]); mix(u.p[1]); mix(u.p[2]); mix(u.h[0]); mix(u.h[1]); mix(u.h[2]);
      mix(u.speed); mix(u.action); mix(u.order); mix(u.wait); mix(u.carrying ? 1 : 0); mix(u.running ? 1 : 0); mix(u.appearance);
      mix(u.activity); mix(u.group); mix(u.speaking ? 1 : 0);
      mix(u.eve); mix(u.seat); mix(u.hutId); mix(u.hearth);
      mix(u.state); mix(u.stateT); mix(u.act); mix(u.acting ? 1 : 0); mix(u.swing); mix(u.react);
      mix(u.role); mix(u.disguisedAs);
      mix(u.job); mix(u.tree); mix(u.slot); mix(u.work); mix(u.log); mix(u.groundId); mix(u.queue.length);
      if (u.patrol) { mix(u.patrol[0]); mix(u.patrol[1]); mix(u.patrol[2]); }
      mix(u.site); mix(u.homeId); mix(u.dest); mix(u.moveIn); mix(u.born);
      mix(u.path ? u.pathI : -1); mix(u.path ? u.path.length : -1); mix(u.pend ? u.pend.id : 0);
      mix(u.lodge); mix(u.inside ? 1 : 0); mix(u.stay); mix(u.shelter ? 1 : 0); mix(u.storm); mix(u.hold ? 1 : 0); mix(u.tower); mix(u.onTower ? 1 : 0); mix(u.towerSoak); mix(u.dummy); mix(u.drill); mix(u.chant ? 1 : 0); mix(u.sneak ? 1 : 0); mix(u.walking ? 1 : 0);
      mix(u.fightAt[0]); mix(u.fightAt[1]); mix(u.fightAt[2]); mix(u.guard[0]); mix(u.nextSwing);
      mix(u.spell); mix(u.castTick);
      mix(u.self); mix(u.carrier); mix(u.forSite); mix(u.stall); mix(u.stallP[0]);
      mix(u.hp); mix(u.hurt); mix(u.foeU); mix(u.foeB); mix(u.auto ? 1 : 0); mix(u.resume); mix(u.shoveAt); mix(u.chantOn ? 1 : 0); mix(u.chantCool);
      mix(u.listen); mix(u.listenT); mix(u.tribe); mix(u.village); mix(u.fireB); mix(u.errand); if (u.lookout) { mix(u.lookT); mix(u.noticed); } if (u.scout) { mix(u.scoutTo); mix(u.scoutTries); } mix(u.bolt); mix(u.douse); mix(u.backB); mix(u.guardSlot); mix(u.backIn); mix(u.castU); mix(u.hitV); mix(u.knock); mix(u.fallCm); mix(u.throwDmg); mix(u.fightAt[0]); mix(u.fightAt[1]); mix(u.fightAt[2]);
      mix(u.ownThrow ? 1 : 0); mix(u.later.length); mix(u.steadyT); mix(u.feverT); mix(u.swiftT); mix(u.veilT); mix(u.wardT); mix(u.sickT); mix(u.sickPow); mix(u.sickN); mix(u.sickBy); mix(u.sickImm); mix(u.fearT); mix(u.burnT); mix(u.callT); mix(u.callV); mix(u.wildSit ? 1 : 0); mix(u.fearPass); mix(u.tranceT); mix(u.phantomT); mix(u.floatT); mix(u.gateT); mix(u.gathered ? 1 : 0);
      if (u.way) { mix(u.way.id); mix(u.wayAt); mix(u.wayStop); mix(u.wayOut ? 1 : 0); }
      if (u.order === ORDER_GATHER || u.basket) { mix(u.basket); mix(u.grove); mix(u.plant); mix(u.store); }
      mix(u.vessel); mix(u.vSeat); mix(u.board); mix(u.craft); mix(u.craftT);
      mix(u.nerve); mix(u.routed ? 1 : 0); mix(u.hitT); mix(u.hitKind); mix(u.hitBy); mix(u.atSide);
    }
    mix(this.combat2 ? 1 : 0);
    for (const [id, S] of this.storms) { mix(id); mix(S.by); mix(S.next); mix(S.until); }
    for (const m of this.marks) { mix(m.tribe); mix(m.by); mix(m.until); for (const id of m.ids) mix(id); }
    for (const k of this.secrets) { mix(k.tribe); mix(k.of); mix(k.kind); mix(k.until); }
    this.vessels.checksum(mix);
    for (const [id, n] of this.yardWood) { mix(id); mix(n); }
    mix(this.balls.length);
    for (const b of this.balls) { mix(b.id); mix(b.to[0]); mix(b.to[1]); mix(b.to[2]); mix(b.at); }
    mix(this.blows.length);
    for (const b of this.blows) { mix(b.to); mix(b.b); mix(b.at); mix(b.dmg); }
    mix(this.conversions);
    for (const c of this.callerBack) { mix(c.village); mix(c.at); }
    for (const n of this.callerDeaths) mix(n);
    for (const h of this.hearths.values()) { mix(h.id); mix(h.folk); for (const id of h.by) mix(id); }
    for (const [id, n] of this.homeLight) { mix(id); mix(n); }
    for (const o of this.openLand) mix(o ? 1 : 0);
    mix(this.bolts.length); for (const b of this.bolts) { mix(b.id); mix(b.arrive); mix(b.to[0]); }
    mix(this.swarms.length); for (const sw of this.swarms) { mix(sw.id); mix(sw.until); mix(sw.at[0]); mix(sw.at[1]); mix(sw.at[2]); mix(sw.to[0]); }
    mix(this.winds.length); for (const wd of this.winds) { mix(wd.id); mix(wd.until); mix(wd.p[0]); mix(wd.p[1]); mix(wd.p[2]); mix(wd.ang); mix(wd.base[0]); }
    mix(this.magicId);
    this.spells.checksum(mix);
    this.heads.checksum(mix);
    this.springs.checksum(mix);
    hallChecksum(this.hall, mix);
    skyChecksum(this.sky, mix);
    for (const w of this.wyrms) { mix(w.id); mix(w.p[0]); mix(w.p[1]); mix(w.p[2]); mix(w.foe); mix(w.rest); mix(w.kills); mix(w.roam[0]); }
    if (this.gathering) { mix(this.gathering.at[0]); mix(this.gathering.winner); mix(this.gathering.t0); }
    for (const g of this.gates) { mix(g.id); mix(g.until); mix(g.a[0]); mix(g.b[0]); }
    for (const b of this.drakes) { mix(b.id); mix(b.p[0]); mix(b.p[1]); mix(b.p[2]); mix(b.foe); mix(b.rest); mix(b.hp); mix(b.fireT); }
    mix(this.badTrees.size);
    mix(this.uprooting.length);
    mix(this.wrecks.length);
    for (const q of this.lodgeQ.values()) {
      if (q.repeat) mix(-7);
      if (q.off) mix(-8);
      mix(q.lodge); mix(q.need); mix(q.got); mix(q.made); mix(q.ids.length);
      for (const id of q.ids) mix(id);
      mix(q.rally ? q.rally[0] : 0); mix(q.rally ? q.rally[1] : 0);
    }
    for (const d of this.dummies) {
      mix(d.id); mix(d.kind); mix(d.p[0]); mix(d.p[1]); mix(d.p[2]); mix(d.hit); mix(d.hitKind); mix(d.char); mix(d.sitUntil);
    }
    mix(this.hitsDue.length);
    mix(this.woods.checksum());
    mix(this.groups.size);
    for (const b of this.busy) mix(b);
    this.food.checksum(mix);
    for (const n of this.kills) mix(n);
    mix(this.births.length);
    mix(this.rng.getState());
    return h >>> 0;
  }
}
