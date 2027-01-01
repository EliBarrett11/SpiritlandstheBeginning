/**
 * The computer rival (step 15a; step 16b makes it play like a real player). It plays a village through the same
 * commands a player issues (world.issue), so a match with it replays and stays in lockstep like any other. Pure and
 * deterministic like the rules: integers only, no randomness, no clocks (test/rival15a.test.ts checks the folder like
 * the sim's purity test).
 *
 * It plays fair: it knows the map (where the villages are, as any player does) but picks its targets only from what
 * its tribe sees now (World.vision), and its Spiritcaller casts only at what it sees. What it has seen of its foe's
 * army it remembers for a while (a player does too).
 *
 * Each "think" (every thinkTicks, a different tick for each village) it:
 *  1. keeps a few Kin praying, and picks which spells to charge for the state of the game (step 16b);
 *  2. builds: Huts when nearly full, its lodges, then Watch Towers that open land for outposts (one toward its foe
 *     is its forward base, with a lodge and Huts of its own), and more Huts spread over its bases (16b);
 *  3. trains warriors: a share of its people, more when it has seen a big enemy army (16b);
 *  4. defends every base: warriors at home go at enemies seen near any of its bases, and a wave out comes back if
 *     home is in real danger (16b);
 *  5. attacks in waves that gather at the forward base, march along a land route, fight what they meet, raze what
 *     they see, and fall back when clearly beaten (16b);
 *  6. keeps its Spiritcaller safe behind its warriors, pulling her back when hurt or exposed (her deaths keep her
 *     away longer each time), and casts the spell that does the most good now: harm to enemy knots, Huts and lodges,
 *     her own fighters' help, an escape, Wanderers called in; never on its own people (16b).
 */
import { chargePct } from '../sim/spellNature';
import { SKY_STORM } from '../sim/skyKinds';
import type { World } from '../sim/world';
import { isqrt, pointIndex } from '../sim/cube';
import { BALLOON_HUT, CAMPFIRE, CIRCLE, DESTROYED, DOCK, HUT, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, foldSpot, nearestFacing, isStore, PROGRESS_FULL, STOREHOUSE, TOWER, WOODPILE, type Building } from '../sim/buildings';
import { BUILD, COMBAT } from '../sim/economy';
import { HEAP_ID } from '../sim/food';
import { GRID_N } from '../sim/planetConstants';
import { SKY_RULES } from '../sim/skystone';
import { ALIVE, CALLER, DO_CHOP, DO_PRAY, EVE_INSIDE, inFight, isWarrior, KIN, ORDER_STAY, ORDER_ACT, ORDER_AMOVE, ORDER_ATTACK, ORDER_BUILD, ORDER_CAST, ORDER_CHOP, ORDER_GUARD, ORDER_MOVE, ORDER_NONE, ORDER_TRAIN, ORDER_WANDER, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER, onSphere, unitsFromCm, type Unit } from '../sim/units';
import { WILD } from '../sim/wild';
import {
  LAND, MAGIC, SPELL_BOLT, SPELL_BRIDGE, SPELL_CALL, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HAVEN, SPELL_HOST, SPELL_HOWL, SPELL_HUSH, SPELL_MEND, SPELL_MIRE, SPELL_MOUNTAIN, SPELL_QUAKE,
  SPELL_DRAKE, SPELL_HUNGER, SPELL_SICK, SPELL_SPEAR, SPELL_STAR, SPELL_STEP, SPELL_SWARM, SPELL_SWIFT, SPELL_TRANCE, SPELL_VEIL, SPELL_WARD, SPELL_WIND, SPELLS, LIVE_SPELLS, unitsCm,
  isGreat, Spells,
} from '../sim/spells';
import { VISION } from '../sim/vision';
import { CLOCK, inWindow } from '../sim/dayClock';
import { NIGHT } from '../sim/night';
import { SECRET_ARMY, SECRET_SPELLS, SECRET_STORES } from '../sim/scouting';
import { Spies } from './spies';
import { Seeker } from './seek';
import { Hunt } from './hunt';
import { Band } from './band';
import { NATURES, planned, type Character, type Plan, type Tune } from './nature';
import { findCrossing, type Crossing } from './crossing';
import { HEAD_RULES } from '../sim/heads';
import { SPRING_ID, SPRING_RULES, type Spring } from '../sim/springs';
import { BALLOON, BOAT, VESSEL, type Vessel } from '../sim/vessels';

/**
 * Step 298 (Elliott): six difficulties (their names: LEVEL_NAMES in src/sim/matchOptions.ts). Gentle and Normal are the
 * Easy and Normal of before, Ruthless the Hard of before with a larger village and army; Easy and Hard stand between them. Every one plays by the player's rules, decides at most once
 * a second and takes a player's time to notice an attack; Spirit's Wrath plays as Ruthless does, and alone has an advantage (WRATH_GIFT).
 */
export const GENTLE = 0;
export const EASY = 1;
export const NORMAL = 2;
export const HARD = 3;
export const RUTHLESS = 4;
export const WRATH = 5;

/**
 * The tuning per difficulty. Times in ticks (10 a second).
 * freeHomes: it builds another home while fewer places than this are free (step 196);
 * prayers: how many of its people it sends to pray beside those who go by themselves (per cent, step 247; a nature's plan);
 * towers: Watch Towers it builds (each opens land for an outpost); forward: it builds a forward base toward its foe;
 * charging: how many spells it charges at once; spells: the spells it knows how to use (its book); careful: per cent
 * of her health below which the Spiritcaller is pulled back; outnumbered: a wave falls back when the enemies round it
 * are more than this per cent of it.
 * storesAt: how many people it has when it builds each Storehouse on a Food Source (Gentle lives mostly on its first).
 * Step 154: shades: how many Shades it keeps (spies.ts), and shadeAt: how many people it has when it builds their lodge.
 * Step 267: look: how likely it is to pick out a disguised Shade it sees (per thousand, each second; it clicks on a suspect
 *  as a player would): one that stands or walks about among its buildings, near one of them that burns, and kneeling to light one.
 * Step 157: nightRaids: its waves set off so as to arrive in the dark, and more of its warriors stay home by night.
 * Step 148: raids: from its second wave on it goes for a Storehouse first (step 276: they win the match).
 * crewAfter: how long a building of its stands without builders before it sends some (ticks); sitePct: the share of its
 * warriors (per cent) that guards its Kin at the Sky Stone and the Watcher Heads.
 * Step 39: the first wave twice as late and waves 1.5 times further apart (Gentle 20 / 9, Normal 15 / 7.5, Ruthless 12 / 6
 * minutes), to fit the slower births.
 */
const TUNES = [
  {
    thinkTicks: 30, firstWave: 12000, waveEvery: 5400, waveStart: 4, waveGrow: 2, waveMax: 16, sites: 1, maxHuts: 12, freeHomes: 3, armyPct: 25, armyMax: 20, prayers: 0, heads: 4, sky: 0, crewAfter: 3000, sitePct: 0,
    shades: 0, shadeAt: 0, look: [3, 20, 30], lodges: [LODGE_SHIELD, LODGE_EMBER], mix: [0, 75, 25, 0, 0], towers: 1, forward: false, ferry: 4, raids: false, nightRaids: false, charging: 2, careful: 25, outnumbered: 250, train: 1, storesAt: [0, 32, 70],
    spells: [SPELL_BOLT, SPELL_MIRE, SPELL_SWARM, SPELL_MEND],
  },
  {
    thinkTicks: 25, firstWave: 10500, waveEvery: 4950, waveStart: 5, waveGrow: 2, waveMax: 20, sites: 2, maxHuts: 18, freeHomes: 4, armyPct: 30, armyMax: 30, prayers: 0, heads: 4, sky: 4, crewAfter: 3000, sitePct: 15,
    shades: 1, shadeAt: 45, look: [5, 35, 55], lodges: [LODGE_SHIELD, LODGE_EMBER], mix: [0, 68, 32, 0, 0], towers: 2, forward: true, ferry: 5, raids: true, nightRaids: false, charging: 2, careful: 32, outnumbered: 210, train: 1, storesAt: [0, 28, 52, 80],
    spells: [SPELL_BOLT, SPELL_MIRE, SPELL_SWARM, SPELL_MEND, SPELL_FEVER, SPELL_SPEAR, SPELL_CALL, SPELL_QUAKE, SPELL_BRIDGE],
  },
  {
    thinkTicks: 20, firstWave: 9000, waveEvery: 4500, waveStart: 6, waveGrow: 2, waveMax: 24, sites: 2, maxHuts: 24, freeHomes: 6, armyPct: 35, armyMax: 40, prayers: 0, heads: 5, sky: 8, crewAfter: 3000, sitePct: 25,
    shades: 2, shadeAt: 34, look: [8, 50, 80], lodges: [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH], mix: [0, 55, 30, 15, 0], towers: 3, forward: true, ferry: 6, raids: true, nightRaids: true, charging: 2, careful: 40, outnumbered: 170, train: 2, storesAt: [0, 24, 40, 62, 90],
    spells: [SPELL_BOLT, SPELL_SWARM, SPELL_MIRE, SPELL_QUAKE, SPELL_FEVER, SPELL_MEND, SPELL_SPEAR, SPELL_CALL, SPELL_HOWL, SPELL_WIND, SPELL_STEP, SPELL_VEIL, SPELL_BRIDGE,
      SPELL_EMBERS, SPELL_MOUNTAIN, SPELL_DRAKE],
  },
  {
    thinkTicks: 15, firstWave: 8400, waveEvery: 4200, waveStart: 7, waveGrow: 2, waveMax: 26, sites: 2, maxHuts: 27, freeHomes: 7, armyPct: 38, armyMax: 46, prayers: 0, heads: 5, sky: 9, crewAfter: 3000, sitePct: 25,
    shades: 2, shadeAt: 31, look: [12, 70, 115], lodges: [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH], mix: [0, 52, 30, 18, 0], towers: 4, forward: true, ferry: 7, raids: true, nightRaids: true, charging: 2, careful: 45, outnumbered: 160, train: 2, storesAt: [0, 22, 36, 54, 76],
    spells: [SPELL_BOLT, SPELL_SWARM, SPELL_MIRE, SPELL_QUAKE, SPELL_FEVER, SPELL_MEND, SPELL_SPEAR, SPELL_CALL, SPELL_HOWL, SPELL_WIND, SPELL_STEP, SPELL_VEIL, SPELL_BRIDGE,
      SPELL_EMBERS, SPELL_MOUNTAIN, SPELL_DRAKE, SPELL_WARD, SPELL_HAVEN, SPELL_SICK, SPELL_TRANCE],
  },
  {
    thinkTicks: 10, firstWave: 7200, waveEvery: 3600, waveStart: 8, waveGrow: 3, waveMax: 30, sites: 3, maxHuts: 36, freeHomes: 10, armyPct: 46, armyMax: 70, prayers: 0, heads: 6, sky: 10, crewAfter: 3000, sitePct: 25,
    shades: 2, shadeAt: 28, look: [16, 90, 150], lodges: [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH], mix: [0, 50, 30, 20, 0], towers: 5, forward: true, ferry: 8, raids: true, nightRaids: true, charging: 4, careful: 50, outnumbered: 140, train: 3, storesAt: [0, 20, 30, 44, 60, 78, 95],
    spells: [
      SPELL_BOLT, SPELL_SWARM, SPELL_MIRE, SPELL_QUAKE, SPELL_FEVER, SPELL_MEND, SPELL_SPEAR, SPELL_CALL, SPELL_HOWL, SPELL_WIND, SPELL_STEP,
      SPELL_EMBERS, SPELL_STAR, SPELL_WARD, SPELL_HAVEN, SPELL_SICK, SPELL_TRANCE, SPELL_DRAKE, SPELL_HUSH, SPELL_SWIFT, SPELL_MOUNTAIN,
      SPELL_HUNGER, SPELL_VEIL, SPELL_HOST, SPELL_GATHER, SPELL_BRIDGE,
    ],
  },
] as const;
export const RIVAL: readonly Tune[] = [...TUNES, TUNES[RUTHLESS]];

/** Which lodge trains which role. */
const LODGE_OF_ROLE = [-1, LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE];
/** Enemies within this of the village centre are met (cm); of an outpost's tower. */
const DEFEND_CM = 4500;
const OUTPOST_DEFEND_CM = 3000;
/** Warriors within this of their own base count as at home (cm). */
const HOME_CM = 4000;
/** A tower further than this from the village centre is an outpost (cm). */
const OUTPOST_CM = 3500;
/** Step 205: with this many warriors it puts guards in homes. */
const GUARD_LEAST = 9;
/** A wave marches in legs this long (cm), within the paths' search reach. */
const LEG_CM = 8000;
/** How far aside a waypoint steps when asked to (cm). */
const DETOUR_CM = 3000;
/** Route stops every this many grid points (about 3 m each: about 60 m). */
const ROUTE_STEP = 20;
/** A route step may not climb more than this between neighbouring points (cm: about 35 degrees over 3 m). */
const ROUTE_CLIMB_CM = 210;
/**
 * Water deeper than this is not on a route (cm below sea level). A route first keeps to dry ground or ankle-deep
 * water (16b: a wave crowding through a strait nearly as deep as the paths' wading limit got stuck or pushed under);
 * only if there is none does it wade as deep as the paths do.
 */
const ROUTE_DEEP_CM = [-30, -65, -90];
/**
 * Terrain types P11: what each step of a land route costs on a planet with the new terrains: ordinary ground, ground
 * that slows walkers (85 % speed: 100/85 of the cost), open savanna grass (110 %), and a frozen lake (kept off unless
 * the way round is more than about four times as long).
 */
export const ROUTE_COST = { base: 100, slow: 118, fast: 91, frozen: 450, vent: 900 };
/** Water a wave can really walk through: a strait deeper than this (but within the paths' -90 cm) stops a crowd. */
const WALK_DEEP_CM = -65;
/** A flight lands this far from the foe's village centre (cm), on the side nearest home. */
const LAND_CM = 4000;
/** Step 152: canoes land no further than this from it, on a shore its people can be reached from. */
const SHORE_CM = 11000;
/** Its canoes lie within this of its base (cm); it makes vessels from this long before a wave; and it gives its Dock this long to
 * be built before it builds a Balloon Hut instead (ticks). */
const DOCK_NEAR_CM = 20000;
const CRAFT_AHEAD = 1500;
const DOCK_TICKS = 6000;
const DOCK_CREW_EVERY = 600;
/** Step 130: people for each lodge after the first, and before its Watch Towers. */
const LODGE_PEOPLE = 18;
const TOWER_PEOPLE = 30;
/** Step 130: at most this share of its Kin (per cent) at the Watcher Heads and the Sky Stone together: the rest work, and live at home. */
const AWAY_PCT = 12;
const AWAY_LEAST = 3;
/** Step 267: a number below 10,000 from three others, evenly spread (the rivals have no dice of their own). */
function chance(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b, 0xc2b2ae35) ^ Math.imul(c, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) % 10000;
}
/** Step 267: a stranger is noticed this near its buildings, and suspected of a fire this near it (cm); one in a third tribe's clothes so many times sooner. */
const YARD_CM = 4500;
const LOOK_CM = 4000;
const STRANGER = 4;
/** Step 154: at most one Shade trained in this long (ticks): lost ones don't drain its Kin. */
const SHADE_EVERY = 900;
/**
 * Kin at the Sky Stone and the Watcher Heads: they run home from armed enemies this near (cm) and nobody goes back for this long
 * (ticks); enemies seen this lately (ticks) near a site keep them away too. With fewer Kin than this they all come home.
 */
const SITE_DANGER_CM = 4000;
const SITE_SHUN = 1200;
const SITE_MEMORY = 900;
const SITE_LEAST_KIN = 9;
const SITE_GUARDS = 6;
/**
 * Step 280: Spirit Springs: from this tick on (by difficulty) it looks this often whether it wants one, sends so many people,
 * and gives them so long; warriors kneel once they are all this near it (cm).
 */
const SPRING_FROM = [4800, 3600, 2400, 1900, 1500, 1500];
const SPRING_EVERY = [1200, 800, 450, 300, 200, 200];
const SPRING_BAND = 5;
const SPRING_TICKS = 2400;
const SPRING_NEAR_CM = 1800;
/**
 * A sea between it and its foe: it raises Rising Paths across a narrow one (at most this much water, in grid steps of about 3 m)
 * from this tick on, and across a wider one from the later tick, after its first canoes (step 294: 12 minutes, it was 20).
 */
const NARROW_STEPS = 16;
const BRIDGE_FROM = 4800;
const BRIDGE_WIDE_FROM = 7200;
/** Step 294: one path gets this far over (grid steps); over a wide sea she sets out with enough of them for it, or with all she can hold. */
const BRIDGE_STEPS = 14;
/** She is on the spot within this (cm); each path reaches this far (cm), a little less than the spell does. */
const BRIDGE_AT_CM = 250;
const BRIDGE_REACH_CM = 5700;
/** Bands (Lion's raiders above all): so many warriors; a feint is out this long before its wave leaves (ticks). */
const BAND_SIZE = 5;
const FEINT_LEAD = 400;
/** It answers an army it has seen at least this many of. */
const ANSWER_LEAST = 4;
/** With three or four tribes: how often it asks itself whom to fight (ticks), and how much of a grudge stays by then (per cent). */
const CHOOSE_EVERY = 600;
const GRUDGE_KEEP_PCT = 85;
/** How long it takes to notice an attack on a base (ticks), by difficulty (step 298: never less than a player's second). */
export const NOTICE = [70, 45, 25, 15, 10, 10];
/** People of its foe it saw are remembered this long (ticks: 10 min). */
const KNOWN_TICKS = 6000;
/** Its army counts as far the stronger from this many per cent of what it last saw of its foe's: it then waits for nothing. */
const STRONG_PCT = 200;
/** Kin always kept working (not sent to train). */
const KEEP_KIN = 6;
/** Step 62: Watcher Heads further than this from home (cm) are left alone. */
const HEAD_REACH_CM = 25000;
/** What it remembers of the enemy army: the most warriors seen at once, forgotten after this many ticks (5 min). */
const MEMORY_TICKS = 3000;
/** The spells charged are looked at again this often (ticks, 30 s). */
const CHARGE_EVERY = 300;
/** Step 208: from this minute on it saves up for a great spell. */
const SAVE_FROM = 8;
/** Step 294: ... its turn among them: worth one more for every 30 s it was not cast, from this tick on, up to so much. */
const GREAT_FROM = 4800;
const LONGING_MAX = 40;
/**
 * Step 294: a great spell on a place is worth it from this much good on: what stands there (by kind) and who (armed or not), less
 * twice what its own people there are worth.
 */
const PLACE_WORTH = { store: 45, lodge: 25, home: 18, armed: 6, unarmed: 3, own: 10 };
const PLACE_LEAST = 36;
/** Its people clear out of the way of a Fire Mountain (cm from its middle), and stay out of it so long (ticks); she keeps further off (bombs). */
const CLEAR_CM = 2800;
const CLEAR_TICKS = 260;
/** ... and before she casts a great spell on a place they stand in, they get so long to leave it (ticks); again only after the second. */
const CLEAR_FIRST = 60;
const CLEAR_AGAIN = 400;
const CLEAR_HER_CM = 5000;
/**
 * Step 294: she goes with the wave: it waits for her where it gathers (at most so long, ticks), and at each stop on its way while she is
 * further behind than this (cm). Further off than ROUTED_CM she follows the land route, looked for again this often (ticks).
 */
const MUSTER_CM = 2500;
const MUSTER_TICKS = 1200;
const BEHIND_MAX_CM = 4500;
const STOP_WAIT = 500;
const ROUTED_CM = 6000;
const ROUTED_EVERY = 100;
const HER_STEP_CM = 500;
/** With so many of her warriors this near (cm) she walks this much further (cm) to cast a great spell on a place. */
const ESCORT = 4;
const ESCORT_CM = 2500;
const ESCORT_WALK_CM = 2000;
/** With a great spell for buildings in hand this long (ticks), a wave leaves with this share of its usual number (per cent). */
const GREAT_HELD = 300;
const GREAT_WAVE_PCT = 60;
/** Step 158: how far ahead it reads the sky (ticks: a minute). */
const STORM_AHEAD = 600;
/** Terrain types P11: when it sends Kin to a far grove for wood (fetchWood). */
export const WOOD_RULES = {
  everyTicks: 600,
  /** Free logs on its woodpile below which it looks further afield. */
  pileLow: 3,
  /** Fewer than nearTrees trees with wood within nearCm of home (the village floor is bare to 55 m) is "short". */
  nearCm: 8000,
  nearTrees: 12,
  reachCm: 16000,
  groveCm: 1500,
  choppers: 4,
};
/** Step 145: it looks for a place for another Storehouse after this long (ticks); once it is this many Huts short of all it may have. */
const STORE_EVERY = 300;
/** Step 276: with its time running it looks this often (ticks), sends this many builders, and keeps this far (cm) from enemy warriors it sees. */
const LAST_EVERY = 30;
const LAST_CREW = 6;
const LAST_CLEAR_CM = 3000;
/** ... and an enemy at its last Storehouse counts for this many elsewhere. */
const LAST_WEIGHT = 3;
const FOOD_AHEAD = 2;
/** The Kin it keeps from training: so many, and so many for each Storehouse. */
const KIN_FREE = 6, KIN_A_STORE = 6;
/** So many people before that it sends a Kin to look at the place. */
const SCOUT_AHEAD = 5;
/** Step 148: how often it looks for goods lying about (ticks), how far from its Storehouses, and how many Kin it sends. */
const GOODS_EVERY = 100;
const GOODS_CM = 9000;
const GOODS_CREW = 4;
/** Step 194: a Storehouse this near the middle of its village (cm) is the village's own, not an outlying one. */
const HOME_STORE_CM = 3500;
/** Step 148: ticks a foe's Storehouse stands before it knows of it unseen. */
const FOUND_TICKS = 2400;
const STORE_CREW = 3;
/** Step 159: a Mist Veil is for at least this many of a wave, with the enemy seen within this of it (cm). */
const VEIL_WAVE = 5;
const VEIL_AHEAD_CM = 4000;
/** Her escort: she keeps this far behind her warriors' middle (cm), and is in danger with enemy warriors this near. */
const BEHIND_CM = 900;
const DANGER_CM = 1400;
/** Its forward base stays at least this far from its foe's village centre (cm). */
const FORWARD_GAP_CM = 8000;
/** Waves keep this far from live mud they see (cm). */
const MIRE_KEEP_CM = 1000;
/** A wave member that has neither moved nor fought for this long (ticks) is stuck and leaves the wave. */
const STUCK_TICKS = 450;
/** A wave that has not reached its route stop in this long goes on to the next (ticks: 75 s). */
const STOP_TICKS = 750;
/**
 * Step 157: a wave that is ready waits up to this long (ticks) to reach its foe in the dark; the walk is reckoned from the
 * distance at this pace (cm a tick: a wave waits for its stragglers, so well under a walk) and this per cent of detour.
 */
const NIGHT_WAIT = 3000;
const MARCH_CM = 26;
/** ... and it must have been dark there for this long (ticks): waves that make good time still come after dusk. */
const DUSK_SPARE = 300;
const MARCH_DETOUR_PCT = 130;
/** A wave out longer than this (ticks, 8 min) comes home. */
const WAVE_TICKS = 4800;
/** Step 80: wild men it saw are remembered this long (ticks), unless it sees that they have gone (step 268: as a player's mark
 * on the map is; it looks for them itself, seek.ts); it fetches those within WILD_TRIP_CM of home, walking
 * her to within WILD_CLOSE_CM of them (her own eyes must see them to cast). */
const WILD_MEMORY_TICKS = 6000;
const WILD_TRIP_CM = 13500;
/** ... and as far as this for a large band. */
const WILD_FAR_CM = 19000;
/** Step 209: until this minute people called in count for more than anything else it could charge. */
const WILD_EARLY_MIN = 12;
const WILD_CLOSE_CM = 2000;

/** On its way where it was sent, or still waiting for the way there (told again, it would begin to look for it anew: step 294). */
const goes = (u: Unit): boolean => u.order === ORDER_MOVE && (u.walking || !!u.pend);

type V = readonly [number, number, number] | readonly number[];
const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
const r2 = (cm: number): number => unitsFromCm(cm) * unitsFromCm(cm);

/** What a rival did, for the runner and the tests. */
export interface RivalLog {
  placed: number[];
  trained: number;
  waves: number;
  casts: number[];
  defends: number;
  /** Attacks on enemy buildings ordered. */
  raids: number;
  /** Legs of a march ordered. */
  legs: number;
  /** Step 16b: outposts (towers away from home) placed, waves pulled back, times the Spiritcaller was pulled back,
   *  waves recalled to defend, and the spells it switched on for charging. */
  outposts: number;
  retreats: number;
  saves: number;
  recalls: number;
  charged: number[];
  /** Balloons sent over the water with warriors aboard. */
  flights: number;
  /** Terrain types P11: Kin sent to a far grove for wood. */
  woodTrips?: number;
  /** Plans changed, feints, and foes changed for a grudge. */
  plans: number;
  feints: number;
  /** Step 205: warriors sent to guard homes. */
  guards: number;
  grudges: number;
}

/** A cast it could make now and how much good it would do. */
interface CastPlan {
  spell: number;
  at: [number, number, number];
  value: number;
}

export class Rival {
  /** The numbers it plays by: its difficulty's, changed by its plan when it has a character (nature.ts). */
  tune: Tune;
  /** Its plan now (null: none, the difficulty alone). */
  plan: Plan | null = null;
  readonly log: RivalLog;
  private nextWave: number;
  private waveSize: number;
  /** Ids of the warriors on the current wave. */
  private readonly onWave = new Set<number>();
  /** The route stop the wave was last sent to (-1 a fight, -2 - id a building) and when it got that stop. */
  private goal = -1;
  private stopAt = 0;
  /** The wave's land route to the foe (sphere positions about ROUTE_STEP points apart) and the next stop on it. */
  private route: [number, number, number][] = [];
  private stop = 0;
  /** Each wave member's position at the last think (stalled: moved less than a metre). */
  private readonly lastPos = new Map<number, number>();
  /** Step 16b: the tick each wave member last moved or fought. */
  private readonly movedAt = new Map<number, number>();
  /** Step 16b: whether its waves must fly (no route a wave can walk: null not yet known) and when that was found. */
  private ferryNeed: boolean | null = null;
  private ferryAt = 0;
  /** Step 152: the way by canoe to its foe: where a Dock can stand (or stands) and where canoes land (null: none). */
  private sea: { plot: { face: number; i: number; j: number; facing: number } | null; land: [number, number, number] } | null = null;
  /** The tick it placed its Dock (-1 never). */
  private dockAt = -1;
  /** Balloons (step 152: or canoes) on a flight: vessel id -> stage (0 boarding, 1 flying, 2 landing) and the tick it got that stage. */
  private readonly flying = new Map<number, { stage: number; at: number }>();
  /** Where the current flight lands (dry ground on the foe's side), or null. */
  private landAt: [number, number, number] | null = null;
  /** Its Spiritcaller flew over with a wave (she follows it there and falls back to where it landed). */
  private callerFlew = false;
  /** Cost of the last route search (points visited), for the runner. */
  routePoints = 0;
  /** Round-robin start for the placing search (spreads the village). */
  private spin = 0;
  /** Step 16b: the most enemy warriors seen at once lately, and when; where the enemy Spiritcaller was last seen. */
  private seenArmy = 0;
  private seenAt = -MEMORY_TICKS;
  /** The tick its spells' charging was last looked at. */
  private chargeAt = -CHARGE_EVERY;
  /** Ticks when it last cast each spell (it spreads its casts out a little). */
  private readonly castAt: number[] = [];
  /** The tick the wave was pulled back (it waits before the next). */
  private retreatAt = -10000;
  /** Step 157: since when the next wave has been waiting for the dark (-1: it isn't). */
  private darkWait = -1;
  /** The tick the wave out set off. */
  private waveAt = 0;
  /** Towers placed so far (outposts), to turn each new one a different way. */
  private towersPlaced = 0;
  /** Step 62: per Watcher Head, whether its Kin can walk there from home (worked out now and then: spells move land). */
  private headReach: boolean[] = [];
  private headReachAt = -1e9;
  private skyReach = false;
  private skyReachAt = -1e9;
  /** Step 145: when it last looked for a place for a Storehouse. */
  private storeAt = -STORE_EVERY;
  /** Step 148: its foe's Storehouses (building ids) and the tick it knows of each: it sees it, or it has stood for FOUND_TICKS
   *  (as it knows its foe's village without scouting); and the one the wave out goes for first (0 none). */
  private readonly spotted = new Map<number, number>();
  private raid = 0;
  /** The Kin it sent to look at a grove. */
  private scout = 0;
  /** Step 80: wild men it has seen: id -> where and when. */
  private readonly wildMem = new Map<number, { p: [number, number, number]; point: number; at: number }>();
  private seeker: Seeker | null = null;

  /** Where it last saw its foe's people: id -> where, when, and whether armed. */
  private readonly known = new Map<number, { p: [number, number, number]; at: number; armed: boolean; role: number }>();
  /** Until when its Kin keep away from a site (by its grid point), and its warriors on guard there. */
  private readonly shun = new Map<number, number>();
  private readonly siteGuards = new Set<number>();
  /** Since when each unfinished building has had no builders. */
  private readonly bareSince = new Map<number, number>();
  /** The sea between it and its foe, when its waves can't walk there. */
  private crossing: Crossing | null = null;
  /** Looking for its foe's last people. */
  readonly hunt: Hunt;
  /** A few warriors sent apart from its waves: after working Kin, or as a feint. */
  readonly band: Band;
  private bandAt = 0;
  /** The next wave has its feint out, and waits until this tick. */
  private feinted = false;
  private holdUntil = 0;
  /** The wave out: who went, and its tribe's kills when it left; waves in a row that failed. */
  private waveIds: number[] = [];
  private waveKills = 0;
  private failed = 0;
  private planNo = 0;
  /** What each other tribe has done to it (step by step forgotten), and when it last looked whom to fight. */
  private readonly grudge = new Map<number, number>();
  private chooseAt = 0;
  /** Since when it has seen enemies at one of its bases (-1: none). */
  private alarmAt = -1;

  /** Step 154: its Shades. */
  readonly spies: Spies;
  /** The next tick it may train one. */
  private shadeAt = 0;

  /** The village it is fighting now (step 40: in a match of more than two it turns on another side when this one is out). */
  foe: number;

  constructor(private readonly world: World, readonly village: number, readonly level: number, foe: number, readonly character: Character | null = null) {
    this.foe = foe;
    this.level = Math.max(GENTLE, Math.min(WRATH, level));
    this.tune = RIVAL[this.level];
    if (character) this.follow(character.plan);
    const self = this;
    this.band = new Band({ world, village, enemiesIn: (a, r) => self.enemiesIn(a, r), buildingNear: (a, r) => self.bestSeenBuilding(a, r) });
    this.spies = new Spies({ world, village, get foe() { return self.foe; }, findRoute: (a, b) => self.findRoute(a, b), enemiesIn: (a, r) => self.enemiesIn(a, r), pos: (b) => self.bPos(b) }, level >= RUTHLESS);
    this.hunt = new Hunt({
      world, village, known: this.known, get foe() { return self.foe; }, findRoute: (a, b) => self.findRoute(a, b), enemiesIn: (a, r) => self.enemiesIn(a, r), buildingNear: (a, r) => self.bestSeenBuilding(a, r),
      stores: () => [...self.spotted].filter(([id, at]) => at <= world.tick && self.raidable(id)).map(([id]) => self.bPos(world.buildings.byId(id)!)),
    });
    this.nextWave = this.tune.firstWave;
    this.waveSize = this.tune.waveStart;
    this.log = { placed: [], trained: 0, waves: 0, casts: SPELLS.map(() => 0), defends: 0, raids: 0, legs: 0, outposts: 0, retreats: 0, saves: 0, recalls: 0, charged: [], flights: 0, plans: 0, feints: 0, guards: 0, grudges: 0 };
  }

  get tribe(): number {
    return this.village % VISION.tribes;
  }

  /** Call once a tick, before world.step(): thinks on its own ticks. */
  step(): void {
    const w = this.world;
    if ((w.tick + this.village * 7) % this.tune.thinkTicks !== 0) return;
    // (Step 276: out of the match, its people only defend themselves.)
    if (w.match.isOut(this.village)) return;
    this.retarget();
    const mine = this.people();
    this.remember();
    this.remindGrudges();
    this.reckon();
    this.pray(mine);
    this.tendFires(mine);
    this.watchSites(mine);
    this.seekSprings(mine);
    this.worship(mine);
    this.crackStone(mine);
    this.charge(mine);
    this.build(mine);
    this.goods(mine);
    this.craft(mine);
    this.train(mine);
    if (mine.shades.length) this.spies.step(mine.shades);
    this.suspect();
    this.ferryTick();
    this.band.step();
    const defending = this.defend(mine);
    if (!defending) {
      this.manTowers(mine);
      this.guardHomes(mine);
      this.attack(mine);
      this.sendBand(mine);
    }
    const busy = this.guardCaller(mine);
    if (!busy && !this.bridge(mine)) {
      this.bringHome(mine);
      // (Step 294: not both: the walk to the Wanderers called her off the spell she had just been told to cast.)
      if (!this.cast(mine)) this.fetchWild(mine);
    }
    this.fetchWood(mine);
    this.crewSites(mine);
    this.seekWild(mine);
  }

  // ---------------------------------------------------------------- its character: plans and grudges
  /** Takes up one of its nature's plans. */
  private follow(k: number): void {
    const plans = NATURES[this.character!.nature].plans;
    this.planNo = k % plans.length;
    this.plan = plans[this.planNo];
    this.tune = planned(RIVAL[this.level], this.plan, this.level);
    this.failed = 0;
  }

  /** The next of its plans: the last one failed, or was only for the start. The next wave comes in its time. */
  private changePlan(): void {
    this.follow(this.planNo + 1);
    this.log.plans++;
    this.nextWave = Math.max(this.nextWave, this.world.tick + Math.trunc(this.tune.waveEvery / 2));
    this.waveSize = Math.max(this.waveSize, Math.min(this.tune.waveStart, this.tune.waveMax));
  }

  /**
   * How the last wave went, once none of it is left out there: it failed when it lost more people than it killed twice
   * over. After two failures in a row (Gentle never learns) it changes its plan.
   */
  private reckon(): void {
    if (!this.plan) return;
    const w = this.world, U = w.units;
    if (this.plan.until && w.tick > this.plan.until && !this.onWave.size && !this.hunt.on) return this.changePlan();
    if (!this.waveIds.length || this.onWave.size || this.hunt.on) return;
    const lost = this.waveIds.filter((id) => { const u = U.byId(id); return !u || !inFight(u); }).length;
    this.failed = lost >= 3 && ((U.kills[this.village] ?? 0) - this.waveKills) * 2 < lost ? this.failed + 1 : 0;
    this.waveIds = [];
    if (this.level > GENTLE && this.failed >= 2) this.changePlan();
  }

  /** Who has hurt it lately. */
  private remindGrudges(): void {
    const w = this.world, M = w.match;
    if (!this.character || M.sides.length < 3) return;
    for (const u of w.units.list) if (u.village === this.village && u.hitV >= 0 && u.hitV !== this.village && u.hitVT > w.tick - this.tune.thinkTicks) this.grudge.set(u.hitV, (this.grudge.get(u.hitV) ?? 0) + (u.type === CALLER ? 6 : 1));
    if (w.tick - this.chooseAt < CHOOSE_EVERY) return;
    this.chooseAt = w.tick;
    for (const [v, n] of this.grudge) this.grudge.set(v, Math.trunc((n * GRUDGE_KEEP_PCT) / 100));
    if (this.onWave.size || this.hunt.on || this.band.ids.length || this.flying.size) return;
    const home = w.units.villagePos(this.village), pop = w.units.population;
    const left = M.sides.filter((v, k) => v !== this.village && M.outAt[k] < 0);
    if (left.length < 2) return;
    const mean = Math.trunc(left.reduce((n, v) => n + pop[v], pop[this.village]) / (left.length + 1));
    // Nearness, what it owes them, and the one growing too great for everybody; it keeps to its foe unless another is clearly better.
    const score = (v: number): number => {
      const m = Math.trunc(isqrt(d2(w.units.villagePos(v), home)) / unitsFromCm(100));
      return -Math.trunc(m / 4) + Math.min(120, this.grudge.get(v) ?? 0) + (this.level > GENTLE && pop[v] * 2 > mean * 3 ? 40 : 0) + (v === this.foe ? 20 : 0);
    };
    const next = left.map((v) => ({ v, s: score(v) })).sort((a, b) => b.s - a.s || a.v - b.v)[0].v;
    if (next !== this.foe) {
      this.turnOn(next);
      this.log.grudges++;
    }
  }

  /** Its mix of warriors, leaning to what beats the army it has seen: Shieldbearers cut Emberthrowers down, whose fire reaches Truthsingers, whose song takes Shieldbearers. */
  private answerMix(): readonly number[] {
    const mix = this.tune.mix;
    if (!this.plan || this.level <= EASY) return mix;
    const seen = [0, 0, 0, 0, 0];
    for (const k of this.known.values()) if (k.armed && this.world.tick - k.at < MEMORY_TICKS) seen[k.role]++;
    const all = seen[ROLE_SHIELD] + seen[ROLE_EMBER] + seen[ROLE_SINGER];
    if (all < ANSWER_LEAST) return mix;
    const lean = this.level >= RUTHLESS ? 60 : this.level === HARD ? 45 : 30, out = [...mix];
    out[ROLE_SHIELD] += Math.trunc((lean * seen[ROLE_EMBER]) / all);
    if (out[ROLE_EMBER] || this.tune.lodges.includes(LODGE_EMBER)) out[ROLE_EMBER] += Math.trunc((lean * seen[ROLE_SINGER]) / all);
    // (Half as much: too many singers fall to the first fireballs.)
    if (out[ROLE_SINGER] || this.tune.lodges.includes(LODGE_TRUTH)) out[ROLE_SINGER] += Math.trunc((lean * seen[ROLE_SHIELD]) / all / 2);
    const sum = out.reduce((a, b) => a + b, 0);
    return out.map((n) => Math.trunc((n * 100) / sum));
  }

  /** Warriors at home that nobody needs just now. */
  private idleWarriors(m: { warriors: Unit[] }): Unit[] {
    const home = this.world.units.villagePos(this.village);
    return m.warriors.filter((u) => !this.out(u.id) && !u.foeU && !u.foeB && !u.onTower && !u.tower && u.order !== ORDER_ATTACK && d2(u.p, home) < r2(HOME_CM)).sort((a, b) => a.id - b.id);
  }

  /** A band goes after the Kin that work away from its foe's village: at the Sky Stone, a Storehouse, a grove or where it saw some. */
  private sendBand(m: { warriors: Unit[] }): void {
    const w = this.world, every = this.plan?.bandsEvery;
    if (!every || this.level <= EASY || this.band.ids.length || this.hunt.on || this.needFerry() || w.tick < Math.trunc(this.tune.firstWave / 2) || w.tick - this.bandAt < every) return;
    const idle = this.idleWarriors(m);
    if (idle.length < BAND_SIZE + 3) return;
    this.bandAt = w.tick;
    const at = this.softSpot(w.units.villagePos(this.village));
    const route = at ? this.findRoute(undefined, at) : [];
    if (route.length) this.band.begin(idle.slice(0, BAND_SIZE).map((u) => u.id), route);
  }

  /** A place of its foe's away from its village where few warriors were seen, the nearest to `from` (each time the next kind of place). */
  private softSpot(from: V): V | null {
    const w = this.world, U = w.units, home = U.villagePos(this.foe);
    const list: V[] = [];
    for (const k of this.known.values()) if (!k.armed && d2(k.p, home) > r2(DEFEND_CM)) list.push(k.p);
    for (const [id, at] of this.spotted) if (at <= w.tick && this.raidable(id)) list.push(this.bPos(w.buildings.byId(id)!));
    if (U.sky && U.sky.hatchedAt < 0 && w.tick > 4800) list.push(U.sky.p);
    if (U.food.on) for (const g of U.food.groves) if (g.owner === this.foe) list.push(g.p);
    const calm = list.filter((p) => ![...this.known.values()].some((k) => k.armed && w.tick - k.at < SITE_MEMORY && d2(k.p, p) < r2(SITE_DANGER_CM)));
    calm.sort((a, b) => d2(a, from) - d2(b, from) || a[0] - b[0] || a[1] - b[1]);
    return calm.length ? calm[this.band.sent % Math.min(3, calm.length)] : null;
  }

  /** A part of the wave goes ahead to another place; the rest wait a while. False when there is no such place. */
  private feint(ready: Unit[]): boolean {
    const n = Math.max(4, Math.trunc(ready.length / 4));
    if (!this.plan?.feint || this.feinted || this.band.ids.length || this.needFerry() || ready.length - n < this.waveSize || ready.length < 12) return false;
    if (this.level <= EASY || (this.level < RUTHLESS && this.log.waves % 2 === 0)) return false;
    const at = this.softSpot(this.world.units.villagePos(this.foe));
    const route = at ? this.findRoute(this.middle(ready), at) : [];
    if (!route.length) return false;
    this.band.begin(ready.slice(-n).map((u) => u.id), route);
    this.feinted = true;
    this.holdUntil = this.world.tick + FEINT_LEAD;
    this.log.feints++;
    return true;
  }

  /** Its finished Watch Towers near home each get someone up on them (Emberthrowers first), with warriors to spare. */
  private manTowers(m: { warriors: Unit[] }): void {
    const w = this.world, U = w.units;
    if (!this.plan || this.level === GENTLE || m.warriors.length < 6 || w.tick % 200 >= this.tune.thinkTicks) return;
    const manned = new Set(m.warriors.map((u) => u.tower));
    const b = this.ownBuildings().find((x) => x.type === TOWER && U.towerReady(x) && !manned.has(x.id));
    if (!b || manned.size > Math.trunc(m.warriors.length / 5)) return;
    const at = this.bPos(b);
    const u = this.idleWarriors(m).sort((a, z) => (a.role === ROLE_EMBER ? 0 : 1) - (z.role === ROLE_EMBER ? 0 : 1) || d2(a.p, at) - d2(z.p, at) || a.id - z.id)[0];
    if (u) w.issue({ kind: 'postTower', ids: [u.id], tower: b.id });
  }

  /**
   * Step 205: with warriors to spare it puts a guard in some of its homes: those of its outposts first, then those at
   * home nearest its foe; an Emberthrower for choice, and now and then a Shade.
   */
  private guardHomes(m: { warriors: Unit[]; shades: Unit[] }): void {
    const w = this.world, U = w.units;
    if (this.level <= EASY || m.warriors.length < GUARD_LEAST || w.tick % 300 >= this.tune.thinkTicks) return;
    const mine = U.list.filter((u) => u.village === this.village && u.state === ALIVE && u.order === ORDER_STAY && isWarrior(u));
    if (mine.length >= Math.trunc(m.warriors.length / 6)) return;
    const foe = U.villagePos(this.foe), posts = [...this.outposts(), ...this.settlements()].map((o) => this.bPos(o));
    const away = (b: Building): number => (posts.some((p) => d2(p, this.bPos(b)) < r2(OUTPOST_DEFEND_CM)) ? 0 : 1);
    const b = this.ownBuildings()
      .filter((x) => U.capOf(x) > 0 && x.fire === 0 && !U.guards(x.id))
      .sort((a, z) => away(a) - away(z) || d2(this.bPos(a), foe) - d2(this.bPos(z), foe) || a.id - z.id)[0];
    if (!b) return;
    const at = this.bPos(b), rank = (u: Unit): number => (u.role === ROLE_EMBER ? 0 : u.role === ROLE_SHIELD ? 1 : 2);
    const shade = m.shades.length > 1 && !mine.some((u) => u.role === ROLE_SHADE) ? m.shades.find((u) => !u.fireB && !u.lookout && u.disguisedAs < 0 && !u.foeU) : undefined;
    const u = shade ?? this.idleWarriors(m).sort((a, z) => rank(a) - rank(z) || d2(a.p, at) - d2(z.p, at) || a.id - z.id)[0];
    if (!u) return;
    w.issue({ kind: 'enterHut', ids: [u.id], hut: b.id });
    this.log.guards++;
  }

  /**
   * Step 40: in a match, when its foe is out (or not playing), it turns on the nearest side still in (ties: the lower
   * village). Its route, landing spot and what it knew of the old foe's army are forgotten; a wave out marches on.
   */
  private retarget(): void {
    const M = this.world.match;
    if (!M.sides.length || !M.sides.includes(this.village)) return;
    const k = M.sides.indexOf(this.foe);
    if (k >= 0 && M.outAt[k] < 0) return;
    const left = M.sides.filter((v, j) => v !== this.village && M.outAt[j] < 0);
    if (!left.length) return;
    const next = nearestSide(this.world, this.village, left);
    if (next !== this.foe) this.turnOn(next);
  }

  /** Another side is its foe from now on: what it knew of the old one is forgotten. */
  private turnOn(next: number): void {
    this.foe = next;
    this.route = [];
    this.stop = 0;
    this.goal = -1;
    this.ferryNeed = null;
    this.landAt = null;
    this.seenArmy = 0;
    this.known.clear();
    this.hunt.end();
  }

  /**
   * Step 267 (Elliott: it spots Shades as a player would): of the disguised Shades its tribe can see, it may pick one out by what
   * it does: strolling about among its homes seldom, near a fire often, kneeling to light one most of all.
   */
  private suspect(): void {
    const w = this.world, [stroll, fire, kneel] = this.tune.look;
    let mine: Building[] | null = null;
    for (const u of w.units.list) {
      if (u.role !== ROLE_SHADE || u.disguisedAs < 0 || u.tribe === this.tribe || u.state !== ALIVE || u.inside || u.vessel || !w.vision.sees(this.tribe, u.point)) continue;
      mine ??= this.ownBuildings();
      let odds = 0;
      for (const b of mine) {
        const d = d2(u.p, this.bPos(b));
        if (u.fireB === b.id && u.work > 0) odds = Math.max(odds, kneel);
        else if (b.fire > 0 && d <= r2(LOOK_CM)) odds = Math.max(odds, fire);
        else if (d <= r2(YARD_CM)) odds = Math.max(odds, u.disguisedAs === this.tribe ? stroll : stroll * STRANGER);
      }
      if (odds && chance(w.seed, u.id, w.tick) < odds * this.tune.thinkTicks) w.issue({ kind: 'reveal', id: u.id });
    }
  }

  // ---------------------------------------------------------------- what it has
  private people(): { kin: Unit[]; warriors: Unit[]; shades: Unit[]; caller: Unit | null } {
    // (Step 154: Shades scout and spy; they don't march with the others.)
    const kin: Unit[] = [], warriors: Unit[] = [], shades: Unit[] = [];
    let caller: Unit | null = null;
    for (const u of this.world.units.list) {
      // (Step 152: one making a canoe or a balloon is left to finish it.)
      if (u.village !== this.village || u.state !== ALIVE || u.phantomT || u.craft) continue;
      if (u.type === CALLER) caller = u;
      // (Step 205: nor are the guards of a home called away.)
      else if (u.type === KIN && isWarrior(u) && (u.order === ORDER_STAY || u.backIn)) continue;
      else if (u.type === KIN && isWarrior(u)) (u.role === ROLE_SHADE ? shades : warriors).push(u);
      else if (u.type === KIN && u.role === ROLE_KIN) kin.push(u);
    }
    return { kin, warriors, shades, caller };
  }

  private ownBuildings(): Building[] {
    const U = this.world.units;
    return this.world.buildings.list.filter((b) => b.state !== DESTROYED && U.villageOfSite(b) === this.village);
  }

  /** The point of a building's plot corner (for sight and distances). */
  private pointOf(b: Building): number {
    return this.world.units.graph.idOf[b.face][pointIndex(b.i, b.j)];
  }

  private posOf(p: number): [number, number, number] {
    const g = this.world.units.graph;
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  private bPos(b: Building): [number, number, number] {
    return this.posOf(this.pointOf(b));
  }

  /** Step 16b: its finished towers away from home (outposts), nearest its foe first. */
  private outposts(): Building[] {
    const home = this.world.units.villagePos(this.village);
    const foe = this.world.units.villagePos(this.foe);
    return this.ownBuildings()
      .filter((b) => b.type === TOWER && b.progress >= PROGRESS_FULL && d2(this.bPos(b), home) > r2(OUTPOST_CM))
      .sort((a, b) => d2(this.bPos(a), foe) - d2(this.bPos(b), foe) || a.id - b.id);
  }

  private hasFood(b: Building): boolean {
    return this.world.units.food.sourceOf(b.id) > 0;
  }

  /** Its finished Storehouses away from home: enemies there are met as at home. */
  private settlements(): Building[] {
    const U = this.world.units, home = U.villagePos(this.village);
    return this.ownBuildings().filter((b) => b.type === STOREHOUSE && b.progress >= PROGRESS_FULL && d2(this.bPos(b), home) > r2(OUTPOST_CM) && this.hasFood(b));
  }

  /** Its forward base: the outpost nearest its foe, if it is nearer the foe than home is. */
  private forwardBase(): Building | null {
    // (Waves that fly gather at home, by the Balloon Hut.)
    if (!this.tune.forward || this.needFerry()) return null;
    const o = this.outposts()[0];
    if (!o) return null;
    const U = this.world.units;
    const foe = U.villagePos(this.foe);
    return d2(this.bPos(o), foe) < d2(U.villagePos(this.village), foe) ? o : null;
  }

  // ---------------------------------------------------------------- what it knows of its foe
  /** The enemy army it sees now, kept in mind for a while. */
  private remember(): void {
    const seen = this.enemiesIn(null, 0), now = seen.filter((u) => isWarrior(u)).length;
    const t = this.world.tick, V2 = this.world.vision, g = this.world.units.graph;
    // Its foe's people, where it last saw each: forgotten when it looks there again and they are gone.
    const ids = new Set(seen.map((u) => u.id));
    for (const [id, k] of this.known) if (!ids.has(id) && (t - k.at > KNOWN_TICKS || V2.sees(this.tribe, g.nearest(k.p, g.locate(k.p))))) this.known.delete(id);
    for (const u of seen) if (u.village === this.foe && u.type === KIN) this.known.set(u.id, { p: [u.p[0], u.p[1], u.p[2]], at: t, armed: isWarrior(u), role: u.role });
    // Step 154: stolen secrets: how many warriors its foe really has, and where its Storehouses stand.
    if (this.knows(SECRET_ARMY)) {
      this.seenArmy = this.world.units.warCounts(this.foe)[0];
      this.seenAt = t;
      return;
    }
    if (now >= this.seenArmy || t - this.seenAt > MEMORY_TICKS) {
      this.seenArmy = now;
      this.seenAt = t;
    }
  }

  /** Step 154: whether it has a secret of its foe's (SECRET_*). */
  private knows(kind: number): boolean {
    return this.world.units.secrets.some((k) => k.tribe === this.tribe && k.of === this.foe && k.kind === kind);
  }

  /** Enemies it sees now (within r cm of a point, or anywhere when `at` is null): people of other tribes, not Wanderers,
   *  not phantoms it can tell apart (it takes them as real, as a player would). */
  private enemiesIn(at: V | null, rCm: number): Unit[] {
    const V2 = this.world.vision;
    const r = unitsFromCm(rCm);
    const out: Unit[] = [];
    // Step 154: those its Shades have marked too, wherever they are.
    const marked = new Set(this.world.units.marks.flatMap((k) => (k.tribe === this.tribe ? k.ids : [])));
    for (const u of this.world.units.list) {
      if (u.state !== ALIVE || u.tribe === this.tribe || u.role === ROLE_WANDERER || u.point < 0) continue;
      if (u.role === ROLE_SHADE && u.disguisedAs >= 0) continue; // a disguised Shade looks like one of theirs
      if (at && d2(u.p, at) > r * r) continue;
      if (this.world.units.hiddenFrom(u, this.tribe)) continue;
      if (!V2.sees(this.tribe, u.point) && !marked.has(u.id)) continue;
      out.push(u);
    }
    return out;
  }

  private enemiesNear(at: V, rCm: number): Unit[] {
    return this.enemiesIn(at, rCm);
  }

  // ---------------------------------------------------------------- 1b. Watcher Heads (step 62)
  /** Step 130: how many more Kin may go to the Watcher Heads and the Sky Stone (AWAY_PCT). */
  private spareHands(m: { kin: Unit[] }): number {
    const away = m.kin.filter((u) => u.order === ORDER_ACT && ((u.act === DO_PRAY && u.actId >= HEAD_RULES.idBase) || (u.act === DO_CHOP && u.actId === SKY_RULES.actId))).length;
    return Math.max(0, Math.max(AWAY_LEAST, Math.trunc((m.kin.length * AWAY_PCT) / 100)) - away);
  }

  /**
   * With Kin to spare, it sends tune.heads of them to pray at the nearest awake Watcher Head it can walk to, within
   * HEAD_REACH_CM of home, where no other tribe is praying (it leaves a contested head alone). One head at a time.
   */
  private worship(m: { kin: Unit[] }): void {
    const H = this.world.units.heads;
    if (this.hunt.on || !H.list.length || m.kin.length < KEEP_KIN + 8) return;
    const at = m.kin.filter((u) => u.order === ORDER_ACT && u.act === DO_PRAY && !!H.byActId(u.actId));
    if (at.length >= this.tune.heads) return;
    if (this.world.tick - this.headReachAt > 3000) {
      this.headReachAt = this.world.tick;
      this.headReach = this.reachable(H.list.map((h) => h.point));
    }
    const home = this.world.units.villagePos(this.village);
    const busyHead = at.length ? H.byActId(at[0].actId) : undefined;
    const head = busyHead && H.awake(busyHead) && !this.siteDanger(busyHead.point, busyHead.p) ? busyHead : H.list
      .filter((h) => H.awake(h) && !this.siteDanger(h.point, h.p) && this.headReach[h.id] && d2(h.p, home) < r2(HEAD_REACH_CM) && h.praying.every((n, v) => v === this.village || n === 0))
      .sort((a, b) => d2(a.p, home) - d2(b.p, home) || a.id - b.id)[0];
    if (!head) return;
    const idle = m.kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log).sort((a, b) => a.id - b.id);
    const ids = idle.slice(0, Math.min(this.tune.heads - at.length, this.spareHands(m))).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'worship', ids, head: head.id });
  }

  // ---------------------------------------------------------------- 1d. Spirit Springs (step 280)
  /** Whose each spring was when its own people last saw it (-1 nobody's), and the party out for one now. */
  private readonly springOf = new Map<number, number>();
  private springReach: boolean[] = [];
  private springReachAt = -1e9;
  private party: { spring: number; ids: number[]; since: number; go: boolean } | null = null;
  private springAt = 0;

  /**
   * It sends a party to the Spirit Spring nearest home that is not its own, as far as it knows, or that is being prayed away
   * from it: warriors it has to spare (who fight for it), else Kin, only to one it believes nobody holds. One at a time.
   */
  private seekSprings(m: { kin: Unit[]; warriors: Unit[] }): void {
    const w = this.world, U = w.units, S = U.springs, T = w.tick;
    if (!S.list.length) return;
    for (const s of S.list) {
      // (Its own it always feels.)
      if (S.holder(s) === this.village || w.vision.sees(this.tribe, s.point)) this.springOf.set(s.id, S.holder(s));
      else if (this.springOf.get(s.id) === this.village) this.springOf.set(s.id, -1);
    }
    const P = this.party;
    if (P) {
      const s = S.list[P.spring];
      P.ids = P.ids.filter((id) => { const u = U.byId(id); return !!u && inFight(u) && u.village === this.village; });
      const us = P.ids.map((id) => U.byId(id)!), armed = us.some(isWarrior);
      if (!us.length || !S.wants(s, this.village) || T - P.since > SPRING_TICKS || this.hunt.on) {
        const home = U.villagePos(this.village), back = us.filter((u) => isWarrior(u) && !u.foeU).map((u) => u.id);
        if (back.length) w.issue({ kind: 'moveUnits', ids: back, target: [home[0], home[1], home[2]] });
        if (us.length < 2 && S.wants(s, this.village)) this.shun.set(s.point, T + SITE_SHUN);
        this.party = null;
      } else if (armed && !P.go) {
        // Warriors fight their way there, then kneel.
        if (us.every((u) => d2(u.p, s.p) < r2(SPRING_NEAR_CM) || u.foeU) && us.some((u) => !u.foeU)) {
          P.go = true;
          w.issue({ kind: 'worship', ids: P.ids, head: SPRING_ID + s.id });
        } else {
          const idle = us.filter((u) => u.order === ORDER_NONE && !u.foeU).map((u) => u.id);
          if (idle.length) w.issue({ kind: 'attackMove', ids: idle, target: [s.p[0], s.p[1], s.p[2]] });
        }
      } else if (P.go) {
        const idle = us.filter((u) => u.order === ORDER_NONE && !u.foeU && !u.queue.length).map((u) => u.id);
        if (idle.length) w.issue({ kind: 'worship', ids: idle, head: SPRING_ID + s.id });
      }
      return;
    }
    if (this.hunt.on || T < SPRING_FROM[this.level] || T - this.springAt < SPRING_EVERY[this.level] || m.kin.length < KEEP_KIN + 6) return;
    if (T - this.springReachAt > 3000) {
      this.springReachAt = T;
      // (The pool itself is no place to stand: the ground beside it.)
      const g = U.graph, by = S.list.map((s) => Spells.disc(g, s.point, s.p, unitsFromCm(SPRING_RULES.rings[1])).map(([p]) => p));
      const seen = this.reachable(by.flat());
      let k = 0;
      this.springReach = by.map((ps) => ps.map(() => seen[k++]).some(Boolean));
    }
    this.springAt = T;
    const home = U.villagePos(this.village);
    const mine = (s: Spring): boolean => S.holder(s) === this.village;
    const wanted = S.list.filter((s) => this.springReach[s.id] && (mine(s) ? s.pressed >= 0 && T - s.pressed < 100 : true)).sort((a, b) => d2(a.p, home) - d2(b.p, home) || a.id - b.id);
    const idle = this.level === GENTLE ? [] : this.idleWarriors(m);
    for (const s of wanted) {
      if ((this.shun.get(s.point) ?? 0) > T) continue;
      if (idle.length >= SPRING_BAND) {
        const ids = idle.sort((a, b) => d2(a.p, s.p) - d2(b.p, s.p) || a.id - b.id).slice(0, SPRING_BAND).map((u) => u.id);
        this.party = { spring: s.id, ids, since: T, go: false };
        w.issue({ kind: 'attackMove', ids, target: [s.p[0], s.p[1], s.p[2]] });
        return;
      }
      if (mine(s) || (this.springOf.get(s.id) ?? -1) >= 0 || this.siteDanger(s.point, s.p)) continue;
      const kin = m.kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log).sort((a, b) => d2(a.p, s.p) - d2(b.p, s.p) || a.id - b.id).slice(0, Math.min(SPRING_BAND, this.spareHands(m)));
      if (kin.length < 2) return;
      this.party = { spring: s.id, ids: kin.map((u) => u.id), since: T, go: true };
      w.issue({ kind: 'worship', ids: this.party.ids, head: SPRING_ID + s.id });
      return;
    }
  }

  // ---------------------------------------------------------------- 1c. the Sky Stone (step 65)
  /**
   * From minute 8, with Kin to spare, it sends tune.sky of them (none on Gentle) to hammer at the Sky Stone if they can walk to it and
   * no other tribe is at it (it leaves a contested stone alone; work done stays).
   */
  private crackStone(m: { kin: Unit[] }): void {
    const S = this.world.units.sky;
    if (!S || !this.tune.sky || S.hatchedAt >= 0 || this.world.tick < 4800 || m.kin.length < KEEP_KIN + 12) return;
    if (S.hammering.some((n, v) => v !== this.village && n > 0) || this.siteDanger(S.point, S.p)) return;
    if (this.world.tick - this.skyReachAt > 3000) {
      this.skyReachAt = this.world.tick;
      this.skyReach = this.reachable([S.point])[0];
    }
    if (!this.skyReach) return;
    const at = m.kin.filter((u) => u.order === ORDER_ACT && u.act === DO_CHOP && u.actId === SKY_RULES.actId);
    if (at.length >= this.tune.sky) return;
    const idle = m.kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log).sort((a, b) => a.id - b.id);
    const ids = idle.slice(0, Math.min(this.tune.sky - at.length, this.spareHands(m))).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'crack', ids });
  }

  /** Its Kin at a site away from home (the Sky Stone or a Watcher Head), or on their way there. */
  private atSite(u: Unit): boolean {
    return u.order === ORDER_ACT && ((u.act === DO_PRAY && u.actId >= HEAD_RULES.idBase) || (u.act === DO_CHOP && u.actId === SKY_RULES.actId));
  }

  /** Whether its Kin keep away from a site: armed enemies seen near it a short while ago, or it was driven off. */
  private siteDanger(point: number, at: V): boolean {
    const w = this.world;
    if ((this.shun.get(point) ?? 0) > w.tick) return true;
    const r = r2(SITE_DANGER_CM);
    if ([...this.known.values()].some((k) => k.armed && w.tick - k.at < SITE_MEMORY && d2(k.p, at) < r)) return true;
    return this.enemiesNear(at, SITE_DANGER_CM).some((u) => isWarrior(u) || u.type === CALLER);
  }

  /**
   * Its Kin at the Sky Stone and the Watcher Heads: they run home from armed enemies their guards can't hold (Gentle sees them
   * only when they are close), and come home when hardly any Kin are left. A few warriors stand guard with them.
   */
  private watchSites(m: { kin: Unit[]; warriors: Unit[] }): void {
    const w = this.world, U = w.units, home = U.villagePos(this.village);
    const sites = new Map<number, { point: number; p: V; ids: number[] }>();
    for (const u of m.kin) {
      if (!this.atSite(u)) continue;
      const at = u.act === DO_CHOP ? U.sky : U.heads.byActId(u.actId) ?? U.springs.byActId(u.actId);
      if (!at) continue;
      if (!sites.has(at.point)) sites.set(at.point, { point: at.point, p: at.p, ids: [] });
      sites.get(at.point)!.ids.push(u.id);
    }
    const guards = m.warriors.filter((u) => this.siteGuards.has(u.id));
    this.siteGuards.clear();
    const goHome = (ids: number[]): void => void w.issue({ kind: 'moveUnits', ids, target: [home[0], home[1], home[2]] });
    const near = this.tune.sitePct ? SITE_DANGER_CM : SITE_DANGER_CM >> 1;
    let main: { point: number; p: V; ids: number[] } | null = null;
    for (const s of sites.values()) {
      const kin = s.ids.map((id) => U.byId(id)!);
      const foes = this.enemiesIn(null, 0).filter((e) => (isWarrior(e) || e.type === CALLER) && (d2(e.p, s.p) < r2(near) || kin.some((u) => d2(e.p, u.p) < r2(near)))).length;
      if (foes > guards.filter((u) => d2(u.p, s.p) < r2(SITE_DANGER_CM)).length || m.kin.length < SITE_LEAST_KIN) {
        goHome(s.ids);
        this.shun.set(s.point, w.tick + SITE_SHUN);
      } else if (!main || s.ids.length > main.ids.length) main = s;
    }
    const want = main && !this.hunt.on ? Math.min(SITE_GUARDS, Math.trunc((m.warriors.length * this.tune.sitePct) / 100)) : 0;
    if (!main || !want) {
      const back = guards.filter((u) => !u.foeU && d2(u.p, home) > r2(HOME_CM)).map((u) => u.id);
      if (back.length) goHome(back);
      return;
    }
    const at = main.p;
    const free = m.warriors.filter((u) => guards.includes(u) || (!this.out(u.id) && !u.foeU && !u.foeB && !u.onTower && u.order !== ORDER_ATTACK));
    const post = free.sort((a, b) => (guards.includes(a) ? 0 : 1) - (guards.includes(b) ? 0 : 1) || d2(a.p, at) - d2(b.p, at) || a.id - b.id).slice(0, want);
    for (const u of post) this.siteGuards.add(u.id);
    const go = post.filter((u) => u.order !== ORDER_GUARD && !u.foeU).map((u) => u.id);
    if (go.length) w.issue({ kind: 'guard', ids: go, target: [at[0], at[1], at[2]] });
  }

  /** On a wave, on the hunt or on guard at a site. */
  private out(id: number): boolean {
    return this.onWave.has(id) || this.hunt.has(id) || this.siteGuards.has(id) || this.band.has(id) || (this.party?.ids.includes(id) ?? false);
  }

  /** Step 62: which of these points its Kin can walk to from home (wading the shallows, as the routes do). */
  private reachable(points: readonly number[]): boolean[] {
    const U = this.world.units, g = U.graph, H = this.world.terrain.heights;
    const h = (p: number): number => H[g.face[p]][g.idx[p]];
    const home = U.villagePos(this.village);
    const start = g.nearest(home, g.locate(home));
    const seen = new Uint8Array(g.count);
    const q = new Int32Array(g.count);
    let head = 0, tail = 0;
    q[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const p = q[head++], hp = h(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (seen[n]) continue;
        const hn = h(n);
        if (hn < ROUTE_DEEP_CM[0] || Math.abs(hn - hp) > ROUTE_CLIMB_CM) continue;
        seen[n] = 1;
        q[tail++] = n;
      }
    }
    return points.map((p) => seen[p] === 1);
  }

  // ---------------------------------------------------------------- 1. prayers and charging
  private pray(m: { kin: Unit[]; warriors: Unit[] }): void {
    // Step 247: the rules keep a share of every tribe's Kin at prayer; a nature that lives by its spells sends some more.
    const U = this.world.units, want = Math.trunc(((m.kin.length + m.warriors.length) * this.tune.prayers) / 100);
    if (!want || this.world.tick % 100 >= this.tune.thinkTicks || m.kin.length < KEEP_KIN * 3) return;
    const c = U.circleCentreOf(this.village), short = want - U.prayersOf(this.village).filter((u) => !u.self).length;
    if (!c || short <= 0) return;
    const ids = m.kin.filter((u) => U.isFree(u)).sort((a, b) => d2(a.p, c) - d2(b.p, c) || a.id - b.id).slice(0, short).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'pray', ids });
  }

  /** Step 247: from Normal up, warriors with nothing to do sit at the fires its own Kin don't fill (Ruthless: all it has room for). */
  private tendFires(m: { warriors: Unit[] }): void {
    if (this.level === GENTLE || this.world.tick % 100 >= this.tune.thinkTicks) return;
    const U = this.world.units, full = this.level >= RUTHLESS ? BUILD.fireFolk : BUILD.fireFolk >> 1;
    const free = this.idleWarriors(m).filter((u) => u.order === ORDER_NONE && !u.hearth);
    for (const h of U.hearths.values()) {
      if (h.village !== this.village || !h.homes.length || !free.length) continue;
      const short = full - h.by.filter((id) => id).length;
      if (short > 0) this.world.issue({ kind: 'fireside', ids: free.splice(0, short).map((u) => u.id), fire: h.id });
    }
  }

  /**
   * Step 16b: which spells to charge now. Each spell it knows gets a worth for the state of the game (how long it has
   * gone, what it has seen, how strong it is), and the best `charging` are switched on; the rest off (mana is shared
   * between the spells switched on, so a few at a time charge sooner).
   */
  private charge(m: { kin: Unit[]; warriors: Unit[]; caller: Unit | null }): void {
    const w = this.world;
    if (w.tick - this.chargeAt < CHARGE_EVERY) return;
    this.chargeAt = w.tick;
    const T = w.units.spells.tribes[this.village];
    if (!T) return;
    const clock = Math.trunc(w.tick / 600);
    const army = m.warriors.length;
    const foeArmy = this.seenArmy;
    const wanderers = this.wanderersSeen(null, 0).length + this.wildMem.size;
    const foeCaller = this.enemiesIn(null, 0).some((u) => u.type === CALLER);
    const deaths = w.units.callerDeaths[this.village] ?? 0;
    const foeT = w.units.spells.tribes[this.foe];
    const threat = !!foeT && this.knows(SECRET_SPELLS) && [SPELL_SPEAR, SPELL_EMBERS, SPELL_MOUNTAIN].some((s) => foeT.charges[s] > 0);
    // Step 158: the sky over its Spiritcaller, now or within a minute (a spell it helps is worth charging, one it hinders less).
    const sky = m.caller ? w.units.skyAt(m.caller.p) | w.units.skyAt(m.caller.p, STORM_AHEAD >> 1) | w.units.skyAt(m.caller.p, STORM_AHEAD) : 0;
    const loves = this.plan?.loves ?? [];
    const worth = (s: number): number => {
      // (What its plan loves, it charges sooner and before the rest.)
      // Step 208: a great spell takes long, so one well on its way is seen through.
      const v = loved(s), pct = chargePct(s, sky), under = v && isGreat(s) ? 10 + Math.trunc((T.stored[s] * 40) / (SPELLS[s].cost * 1000)) + this.longing(s) : 0;
      return !v || pct === 100 ? v + under : (pct > 100 ? v + 25 : Math.trunc((v * pct) / 100)) + under;
    };
    const loved = (s: number): number => {
      const k = loves.indexOf(s), v = plain(s, k < 0 ? clock : clock + 5);
      return v && k >= 0 ? v + 24 - k * 4 : v;
    };
    const plain = (s: number, minutes: number): number => {
      switch (s) {
        case SPELL_BRIDGE: return this.needFerry() && this.crossing ? (this.narrowSea() || minutes >= 7 ? 90 : 0) : 0;
        case SPELL_BOLT: return minutes < 8 ? 60 : 30;
        case SPELL_SWARM: return 10; // step 61: no damage now (it scatters); charged only when little else is worth it
        case SPELL_MIRE: return 50 + Math.min(40, foeArmy * 4);
        case SPELL_QUAKE: return minutes >= 5 ? 50 : 10;
        case SPELL_FEVER: return army >= 6 ? 45 + army : 5;
        case SPELL_MEND: return army >= 6 ? 35 : 10;
        case SPELL_SPEAR: return foeCaller ? 60 : 25;
        case SPELL_CALL: return !wanderers ? 0 : minutes < WILD_EARLY_MIN ? 75 : 55;
        case SPELL_HOWL: return foeArmy >= 6 ? 40 : 15;
        case SPELL_WIND: return minutes >= 10 ? 38 : 12;
        case SPELL_STEP: return deaths ? 30 + deaths * 10 : 15;
        case SPELL_EMBERS: return minutes >= 7 ? 50 : 5;
        case SPELL_STAR: return minutes >= 18 ? 48 : 0;
        // Step 154: a big spell its foe holds ready (a stolen secret): a ward against it.
        case SPELL_WARD: return threat ? 55 : foeArmy >= 8 ? 30 : 5;
        case SPELL_VEIL: return army >= 6 && this.onWave.size ? 34 : army >= 6 ? 26 : 0;
        case SPELL_HAVEN: return army >= 12 ? 32 : 0;
        case SPELL_HOST: return foeArmy >= 6 && minutes >= 10 ? 32 : 0;
        case SPELL_SICK: return foeArmy >= 8 ? 36 : 10;
        case SPELL_TRANCE: return foeArmy >= 6 ? 34 : 0;
        case SPELL_DRAKE: return minutes >= 12 ? 45 : 0;
        case SPELL_HUSH: return foeCaller && minutes >= 10 ? 28 : 0;
        case SPELL_SWIFT: return army >= 10 ? 20 : 0;
        case SPELL_MOUNTAIN: return minutes >= 12 ? 46 : 0;
        case SPELL_HUNGER: return minutes >= 20 ? 20 : 0;
        // Step 167: the end of it all, once it is clearly the stronger.
        case SPELL_GATHER: return minutes >= 18 && army >= 12 && army * 10 > foeArmy * 14 ? 44 : 0;
        default: return 0;
      }
    };
    // A spell that is full (step 208: a great one, once one is ready) gives way to one that is not; ties by the book's order.
    const ranked = [...this.tune.spells]
      .filter((s) => SPELLS[s].ready && LIVE_SPELLS.includes(s))
      .map((s) => ({ s, v: T.charges[s] >= (isGreat(s) ? 1 : SPELLS[s].max) ? -1 : worth(s) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v || a.s - b.s);
    // Step 208: one great spell at a time, the best: shared out between several none would ever be ready. And
    // from minute SAVE_FROM on (step 282) all it charges at once beside it: they leave it enough now.
    const great = clock >= SAVE_FROM ? ranked.find((x) => isGreat(x.s))?.s : undefined;
    const small = ranked.filter((x) => !isGreat(x.s)).slice(0, this.tune.charging);
    const want = new Set([...small.map((x) => x.s), ...(great === undefined ? [] : [great])]);
    for (const s of this.tune.spells) {
      const on = want.has(s);
      if (T.on[s] === on) continue;
      w.issue({ kind: 'spellCharge', village: this.village, spell: s, on });
      if (on) this.log.charged.push(s);
    }
  }

  /** Step 294: a great spell is worth more the longer it has not cast it, so that each of them has its turn. */
  private longing(s: number): number {
    return Math.min(LONGING_MAX, Math.trunc((this.world.tick - (this.castAt[s] ?? GREAT_FROM)) / 300));
  }

  // ---------------------------------------------------------------- 2. building
  private build(m: { kin: Unit[]; warriors: Unit[] }): void {
    const U = this.world.units;
    const own = this.ownBuildings();
    // (Step 276: with no Storehouse nothing else counts.)
    if (this.heart(own) && this.savesWood(m.warriors.length)) return;
    const sites = own.filter((b) => b.progress < PROGRESS_FULL && (b.type === HUT || isStore(b.type) || b.type === CAMPFIRE || (b.type >= LODGE_SHIELD && b.type <= TOWER))).length;
    // (Step 247: no more at once than its Kin can build beside the food and the wood.)
    const most = Math.min(this.tune.sites, 1 + Math.trunc(m.kin.length / 10)) + (m.kin.length >= 30 ? 1 : 0);
    if (m.kin.length < 2 || this.storehouse(m, own, sites < most)) return;
    // A Storehouse in whose region there is room for one more Hut. (Its Kin make the homes bigger by themselves.)
    const room = this.roomyStore(own);
    if (sites >= most) return;
    const count = (t: number): number => own.filter((b) => b.type === t).length;
    const huts = count(HUT);
    const v = this.village;
    // Step 196: everyone needs a home, and children come only to free places; homes going up count as built.
    const coming = own.filter((b) => b.type === HUT && b.progress < PROGRESS_FULL && b.fromSize < 0).length * BUILD.houses[0];
    // (Step 209: and early on, for the Wanderers it means to call.)
    const called = this.world.tick < WILD_EARLY_MIN * 600 && this.wildMem.size ? WILD.homeSize : 0;
    const free = U.housing[v] - U.population[v] + coming - called, capped = U.housing[v] + coming >= U.popCap;
    const full = free < (this.tune.freeHomes + 1) >> 1 && !capped;
    const homes = !U.food.on || !!room;
    let type = -1;
    let anchor: Building | null = null;
    // Step 201: homes no Campfire lights get one.
    const bare = this.bareHomes(own);
    if (bare) [type, anchor] = bare;
    else if ((full || (room && !coming && !capped && count(this.tune.lodges[0]) > 0)) && homes && huts < this.tune.maxHuts) type = HUT;
    else {
      // Step 130: the first lodge at once, each other one as the tribe grows.
      for (const [k, t] of this.tune.lodges.entries()) if (count(t) === 0 && U.population[v] >= LODGE_PEOPLE * k) { type = t; break; }
      // Step 154: the Shades' lodge.
      if (type < 0 && this.tune.shades && !count(LODGE_SHADE) && U.population[v] >= this.tune.shadeAt) type = LODGE_SHADE;
      // No way over land to the foe that a wave can walk: a Dock, to take it over by canoe (step 152), or a Balloon Hut,
      // to fly it over (16b), where canoes can't get there or the Dock is not up after DOCK_TICKS.
      if (type < 0 && this.needFerry() && !this.narrowSea()) {
        if (this.sea?.plot && !count(DOCK) && (this.dockAt < 0 || (this.world.tick - this.dockAt > DOCK_TICKS && !count(BALLOON_HUT)))) type = DOCK;
        else if (count(BALLOON_HUT) === 0 && !this.dock() && (!this.sea || this.world.tick - this.dockAt > DOCK_TICKS)) type = BALLOON_HUT;
      }
      // Watch Towers: each opens land for an outpost. The first faces its foe (the forward base), the next turn aside.
      if (type < 0 && count(TOWER) < this.tune.towers && huts >= 4 && U.population[v] >= TOWER_PEOPLE && !own.some((b) => b.type === TOWER && b.progress < PROGRESS_FULL)) type = TOWER;
      // The forward base gets a lodge of its own (the role its army lacks most), then a Hut.
      const fwd = this.forwardBase();
      if (type < 0 && fwd) {
        const near = own.filter((b) => b !== fwd && d2(this.bPos(b), this.bPos(fwd)) < r2(3500));
        if (!near.some((b) => b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE)) {
          type = this.tune.lodges[Math.min(this.tune.lodges.length - 1, 1)];
          anchor = fwd;
        } else if (homes && !near.some((b) => b.type === HUT) && huts < this.tune.maxHuts) {
          type = HUT;
          anchor = fwd;
        }
      }
      if (type < 0 && homes && huts < this.tune.maxHuts && free < this.tune.freeHomes && !capped) type = HUT;
    }
    if (type < 0) return;
    // Huts spread over the bases (an outpost with no Hut first).
    if (type === HUT && !anchor && !U.food.on) {
      for (const o of this.outposts()) {
        if (!own.some((b) => b.type === HUT && d2(this.bPos(b), this.bPos(o)) < r2(3000))) {
          anchor = o;
          break;
        }
      }
    }
    if (type === HUT && room) anchor = room;
    const spot = type === TOWER ? this.towerPlot() : type === DOCK ? this.dockPlot() : this.findPlot(type, anchor) ?? (type === HUT && anchor && !U.food.on ? this.findPlot(type) : null);
    if (type === DOCK) this.dockAt = this.world.tick;
    if (!spot) return;
    this.world.issue({ kind: 'placeHut', village: v, face: spot.face, i: spot.i, j: spot.j, facing: spot.facing, ids: [], type });
    this.log.placed.push(type);
    if (type === TOWER) {
      this.towersPlaced++;
      this.log.outposts++;
    }
  }

  /**
   * Step 145: a Storehouse beside a grove once it has the people, and another as it grows (storesAt). A grove it has not
   * seen yet is looked at first, by one Kin. True when it placed one (more: whether it may begin another building now).
   */
  private storehouse(m: { kin: Unit[] }, own: readonly Building[], more: boolean): boolean {
    const w = this.world, U = w.units, v = this.village;
    if (!U.food.on || w.tick - this.storeAt < (w.match.timeLeft(v, w.tick) >= 0 ? LAST_EVERY : STORE_EVERY)) return false;
    const stores = own.filter((b) => isStore(b.type));
    // Step 276: its time is running: every hand to a new one, wherever no enemy stands.
    const last = w.match.timeLeft(v, w.tick) >= 0;
    this.storeAt = w.tick;
    // Kin for it: idle ones, else those on a job they took by themselves.
    const idle = (u: Unit): number => (u.order === ORDER_WANDER || u.order === ORDER_NONE ? 0 : 1);
    const free = m.kin.filter((u) => (!idle(u) || u.self === 1) && !u.log && !u.basket && !u.vessel && !u.inside);
    // One not finished yet: it is far from home, so its builders are sent.
    const site = stores.find((b) => b.progress < PROGRESS_FULL);
    if (site) {
      const at = this.bPos(site), n = (last ? LAST_CREW : STORE_CREW) - U.crewOf(site.id);
      const ids = free.sort((a, b) => d2(a.p, at) - d2(b.p, at) || a.id - b.id).slice(0, Math.max(0, n)).map((u) => u.id);
      if (ids.length) w.issue({ kind: 'build', ids, site: site.id });
      this.storeAt -= n > ids.length ? STORE_EVERY - 50 : 0;
      return false;
    }
    const heart = this.heart(own), H = U.hutsAll(v);
    // Another one once it has the people for it and nearly all the Huts the others allow.
    const at = heart ? this.tune.storesAt[stores.length] : 0;
    if (at === undefined || U.population[v] < at - SCOUT_AHEAD || (heart && H.n < H.of - FOOD_AHEAD && this.roomyStore(own))) return false;
    // (The first goes up at once, whatever else is being built: without it no child comes.)
    if (!more && heart) return false;
    const home = U.villagePos(v), foe = U.villagePos(this.foe);
    // Its own first, then those linked with one it has, the nearest that is not deep in its foe's half.
    const linked = new Set(U.food.groves.filter((g) => U.keeps(v, g.id)).flatMap((g) => [...g.links]));
    const groves = U.food.groves
      .filter((g) => U.sourceFree(v, g.id) === 'ok' && (last ? !this.enemiesNear(g.p, LAST_CLEAR_CM).some((u) => isWarrior(u)) : g.owner === v || (g.owner < 0 && d2(g.p, home) * 2 < d2(g.p, foe) * 3)))
      .sort((a, b) => (a.owner === v ? 0 : 1) - (b.owner === v ? 0 : 1) || (linked.has(a.id) ? 0 : 1) - (linked.has(b.id) ? 0 : 1) || d2(a.p, home) - d2(b.p, home) || a.id - b.id);
    const g = groves[0];
    if (!g) return false;
    if (!w.vision.knows(this.tribe, g.point)) {
      if (U.byId(this.scout)?.order === ORDER_MOVE) return false;
      const scout = free.sort((a, b) => idle(a) - idle(b) || a.id - b.id)[0];
      if (!scout) return false;
      this.scout = scout.id;
      w.issue({ kind: 'moveUnits', ids: [scout.id], target: [g.p[0], g.p[1], g.p[2]] });
      return false;
    }
    if (U.population[v] < at) return false;
    w.issue({ kind: 'placeHut', village: v, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: g.id });
    this.log.placed.push(STOREHOUSE);
    return true;
  }

  /** A region with three homes or more and no Campfire, nor one being built there: that building; null when there is none. */
  private bareHomes(own: readonly Building[]): [number, Building] | null {
    const U = this.world.units, v = this.village;
    for (const b of own) {
      const S = b.type === STOREHOUSE ? U.settlement(b.id) : undefined;
      if (S && S.homes.length >= 3 && !U.litAt(v, S.source) && !this.noFire.has(b.id)) return [CAMPFIRE, b];
    }
    return null;
  }
  /** Storehouses with no place for a Campfire round them. */
  private readonly noFire = new Set<number>();

  /** Whether it has a Storehouse, standing or being built. */
  private heart(own: readonly Building[]): boolean {
    return own.some((b) => b.type === STOREHOUSE);
  }
  /** Its Storehouse nearest home whose group allows one more Hut, with room for it in its region; or null. */
  private roomyStore(own: readonly Building[]): Building | null {
    const U = this.world.units, home = U.villagePos(this.village);
    return own
      .filter((b) => { const h = b.type === STOREHOUSE && !this.cramped.has(b.id) ? U.hutsOf(b.id) : undefined; return !!h && h.n < h.of; })
      .sort((a, b) => d2(this.bPos(a), home) - d2(this.bPos(b), home) || a.id - b.id)[0] ?? null;
  }
  /** Storehouses with no plot for a home left round them. */
  private readonly cramped = new Set<number>();
  /**
   * A plot for a building of this type: round the village centre (or round `anchor`, an outpost's tower) in square
   * rings (Huts close in, lodges further out), the first that the rules allow. At most 600 tries a think.
   */
  findPlot(type: number, anchor: Building | null = null): { face: number; i: number; j: number; facing: number } | null {
    const U = this.world.units;
    const c = anchor ? { face: anchor.face, i: anchor.i, j: anchor.j } : this.world.terrain.villages[this.village];
    const r0 = anchor ? 3 : type === HUT ? 5 : type === TOWER ? 9 : 7;
    const r1 = anchor ? (anchor.type === STOREHOUSE ? 15 : 12) : 22;
    let tries = 0;
    this.spin = (this.spin + 3) % 4;
    for (let ring = r0; ring <= r1; ring++) {
      for (let a = 0; a < 8 * ring; a++) {
        const side = (Math.trunc(a / (2 * ring)) + this.spin) % 4, k = a % (2 * ring);
        const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
        // Every other cell only (plots need room between them anyway).
        if ((di + dj) & 1) continue;
        const pi = c.i + di, pj = c.j + dj;
        if (++tries > 600) break;
        // (Step 242: past an edge of the face: over the join.)
        const at = foldSpot(c.face, pi, pj, nearestFacing(-di, -dj));
        if (U.canPlaceHut(this.village, at.face, at.i, at.j, at.facing, type) === 'ok') return at;
      }
    }
    // (Nowhere there: it builds elsewhere.)
    if (anchor?.type === STOREHOUSE) (type === CAMPFIRE ? this.noFire : this.cramped).add(anchor.id);
    return null;
  }

  /**
   * Step 16b: where its next Watch Tower goes: the plot its rules allow (round home and each outpost) that reaches
   * furthest toward the way it is growing: its foe first (the forward base), then aside left and right of that line
   * (outposts on free land). Only plots at least OUTPOST_CM out from the village centre count as new ground.
   */
  private towerPlot(): { face: number; i: number; j: number; facing: number } | null {
    const U = this.world.units;
    const home = U.villagePos(this.village);
    const foe = U.villagePos(this.foe);
    const k = this.towersPlaced % 3;
    // The way: toward the foe, or toward the foe turned 70 degrees left or right (home x foe gives the side).
    let goal: [number, number, number] = [foe[0], foe[1], foe[2]];
    // The forward base goes along its land route to the foe (about a third of the way), not across the sea.
    if (!k) {
      const route = this.findRoute();
      if (route.length >= 3) goal = route[Math.trunc((route.length * 2) / 3)];
    }
    if (k) {
      const dx = foe[0] - home[0], dy = foe[1] - home[1], dz = foe[2] - home[2];
      const sx = home[1] * dz - home[2] * dy, sy = home[2] * dx - home[0] * dz, sz = home[0] * dy - home[1] * dx;
      const sl = Math.max(1, isqrt(sx * sx + sy * sy + sz * sz));
      const L = isqrt(dx * dx + dy * dy + dz * dz);
      const s = k === 1 ? 1 : -1;
      goal = onSphere([home[0] + Math.trunc(dx / 3) + Math.trunc((sx * L * s) / sl), home[1] + Math.trunc(dy / 3) + Math.trunc((sy * L * s) / sl), home[2] + Math.trunc(dz / 3) + Math.trunc((sz * L * s) / sl)]);
    }
    // Every point where its towers may stand beyond its area (BUILD.towerSteps out), nearest the goal first.
    const g = U.graph;
    const v = this.village;
    const cand: { p: number; d: number }[] = [];
    for (let p = 0; p < g.count; p++) {
      if (!(U.towerZone[p] & (1 << v)) || U.zone[p] & (1 << v)) continue;
      const at = this.posOf(p);
      if (d2(at, home) < r2(OUTPOST_CM) || d2(at, foe) < r2(FORWARD_GAP_CM)) continue;
      cand.push({ p, d: d2(at, goal) });
    }
    cand.sort((a, b) => a.d - b.d || a.p - b.p);
    let best: { face: number; i: number; j: number; facing: number } | null = null;
    for (let k = 0; k < cand.length && k < 80 && !best; k++) {
      const p = cand[k].p;
      const face = g.face[p], idx = g.idx[p];
      const i = idx % (GRID_N + 1), j = Math.trunc(idx / (GRID_N + 1));
      if (i < 1 || j < 1 || i >= GRID_N - 1 || j >= GRID_N - 1) continue;
      for (const facing of [0, 2, 4, 6]) {
        if (U.canPlaceHut(v, face, i, j, facing, TOWER) === 'ok') {
          best = { face, i, j, facing };
          break;
        }
      }
    }
    return best;
  }

  /**
   * A building of its own that has stood without builders for tune.crewAfter gets some: lodges first, then towers and Huts.
   * (Kin looking for work by themselves often leave one for many minutes, while the wood for it lies in the store.)
   */
  private crewSites(m: { kin: Unit[] }): void {
    const w = this.world, U = w.units;
    const rank = (b: Building): number => (b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE ? 0 : b.type === TOWER ? 1 : 2);
    const bare: Building[] = [];
    for (const b of this.ownBuildings()) {
      if (b.progress >= PROGRESS_FULL || b.type === WOODPILE || b.type === CIRCLE || isStore(b.type) || b.type === DOCK || U.crewOf(b.id) >= 2) this.bareSince.delete(b.id);
      else if (!this.bareSince.has(b.id)) this.bareSince.set(b.id, w.tick);
      else if (w.tick - this.bareSince.get(b.id)! >= this.tune.crewAfter) bare.push(b);
    }
    const b = bare.sort((a, z) => rank(a) - rank(z) || a.id - z.id)[0];
    if (!b) return;
    const at = this.bPos(b);
    const idle = (u: Unit): number => (u.order === ORDER_WANDER || u.order === ORDER_NONE ? 0 : 1);
    const ids = m.kin
      .filter((u) => (!idle(u) || (u.self === 1 && u.order !== ORDER_BUILD)) && !u.log && !u.basket && !u.vessel && !u.inside)
      .sort((a, z) => idle(a) - idle(z) || d2(a.p, at) - d2(z.p, at) || a.id - z.id)
      .slice(0, STORE_CREW - U.crewOf(b.id))
      .map((u) => u.id);
    if (!ids.length) return;
    w.issue({ kind: 'build', ids, site: b.id });
    this.bareSince.set(b.id, w.tick);
  }

  // ---------------------------------------------------------------- 3. training
  private train(m: { kin: Unit[]; warriors: Unit[]; shades: Unit[] }): void {
    const w = this.world;
    const own = this.ownBuildings();
    const training = m.kin.filter((u) => u.order === ORDER_TRAIN).length;
    const people = m.kin.length + m.warriors.length;
    // Step 154: its Shades, one at a time.
    const den = m.shades.length < this.tune.shades && w.tick >= this.shadeAt && training < this.tune.train && m.kin.length > KEEP_KIN * 2 ? own.find((b) => b.type === LODGE_SHADE && b.progress >= PROGRESS_FULL) : undefined;
    if (den) {
      this.shadeAt = w.tick + SHADE_EVERY;
      w.issue({ kind: 'trainCall', lodge: den.id, count: 1 });
      this.log.trained++;
      return;
    }
    // Its share of its people, and more when it has lately seen a big enemy army (as many again, and a few).
    const share = Math.trunc((people * this.tune.armyPct) / 100);
    const answer = this.seenArmy && w.tick - this.seenAt < MEMORY_TICKS ? this.seenArmy + 4 : 0;
    const want = Math.min(this.tune.armyMax, Math.max(share, answer));
    // Step 247: food and wood need hands: until an enemy army is about, enough Kin for every Storehouse stay Kin.
    const hands = answer ? KEEP_KIN : KIN_FREE + KIN_A_STORE * own.filter((b) => isStore(b.type) && b.progress >= PROGRESS_FULL).length;
    if (m.kin.length - training <= hands) return;
    if (m.warriors.length + training >= want || m.kin.length - training <= KEEP_KIN || training >= this.tune.train) return;
    // The role furthest below its share of the mix, that has a finished lodge (the forward base's first).
    const mix = this.answerMix();
    let pick = -1, gap = 0;
    for (let r = ROLE_SHIELD; r <= ROLE_SHADE; r++) {
      if (!mix[r]) continue;
      if (!own.some((b) => b.type === LODGE_OF_ROLE[r] && b.progress >= PROGRESS_FULL)) continue;
      const have = m.warriors.filter((u) => u.role === r).length;
      const g = Math.trunc(((m.warriors.length + 1) * mix[r]) / 100) - have;
      if (pick < 0 || g > gap) {
        pick = r;
        gap = g;
      }
    }
    if (pick < 0) return;
    const fwd = this.forwardBase();
    const lodges = own.filter((b) => b.type === LODGE_OF_ROLE[pick] && b.progress >= PROGRESS_FULL);
    if (fwd) lodges.sort((a, b) => d2(this.bPos(a), this.bPos(fwd)) - d2(this.bPos(b), this.bPos(fwd)) || a.id - b.id);
    w.issue({ kind: 'trainCall', lodge: lodges[0].id, count: 1 });
    this.log.trained++;
  }

  // ---------------------------------------------------------------- 4. defending
  /** Every base it has: the village centre (and its reach) and each outpost's tower. */
  private bases(): { at: [number, number, number]; rCm: number }[] {
    const home = this.world.units.villagePos(this.village);
    return [{ at: [home[0], home[1], home[2]], rCm: DEFEND_CM }, ...[...this.outposts(), ...this.settlements()].map((o) => ({ at: this.bPos(o), rCm: OUTPOST_DEFEND_CM }))];
  }

  private defend(m: { warriors: Unit[] }): boolean {
    // The base under the worst threat (most armed enemies seen near it).
    let worst: { at: [number, number, number]; foes: Unit[] } | null = null, most = 0;
    // Step 276: its last Storehouse (or the one it builds against time) before any other place.
    const stores = this.ownBuildings().filter((b) => b.type === STOREHOUSE);
    const last = stores.length === 1 ? [{ at: this.bPos(stores[0]), rCm: OUTPOST_DEFEND_CM, weight: LAST_WEIGHT }] : [];
    for (const b of [...last, ...this.bases().map((o) => ({ ...o, weight: 1 }))]) {
      const foes = this.enemiesNear(b.at, b.rCm).filter((u) => u.type === CALLER || isWarrior(u));
      if (foes.length * b.weight <= most) continue;
      most = foes.length * b.weight;
      worst = { at: b.at, foes };
    }
    if (!worst) {
      this.alarmAt = -1;
      return false;
    }
    // Nobody notices at once: Gentle least of all.
    if (this.alarmAt < 0) this.alarmAt = this.world.tick;
    if (this.plan && this.world.tick - this.alarmAt < NOTICE[this.level]) return false;
    const at = worst.at;
    const ids = m.warriors.filter((u) => !this.out(u.id) && u.order !== ORDER_ATTACK && !u.foeU && !u.foeB && !u.onTower).map((u) => u.id);
    // Real danger at home (more of them than it has at home): the wave out comes back.
    const atHome = m.warriors.filter((u) => !this.out(u.id)).length;
    if (this.onWave.size && worst.foes.length > atHome + 2 && !this.needFerry()) {
      const wave = [...this.onWave].filter((id) => this.world.units.byId(id)?.type === KIN);
      if (wave.length) {
        this.world.issue({ kind: 'attackMove', ids: wave, target: at });
        this.onWave.clear();
        this.log.recalls++;
      }
    }
    if (this.hunt.on && worst.foes.length > atHome + 2 && !this.needFerry()) this.endHunt(at);
    // Nobody free to send: the waves and the rest go on as they were.
    if (!ids.length) return false;
    worst.foes.sort((a, b) => d2(a.p, at) - d2(b.p, at) || a.id - b.id);
    const f = worst.foes[0];
    this.world.issue({ kind: 'attackMove', ids, target: [f.p[0], f.p[1], f.p[2]] });
    this.log.defends++;
    return true;
  }

  // ---------------------------------------------------------------- 4b. balloons (16b)
  /**
   * Whether its waves must fly: no land route it can walk to the foe (only one through a strait too deep for a crowd,
   * or none). Gentle too, since step 294 (it never crossed). Found again every 5 minutes (land spells change the ground).
   */
  private needFerry(): boolean {
    if (!this.tune.ferry) return false;
    const w = this.world;
    if (this.ferryNeed === null || w.tick - this.ferryAt > 3000) {
      this.ferryNeed = this.routeThrough(undefined, WALK_DEEP_CM, w.units.villagePos(this.foe)).length === 0;
      this.ferryAt = w.tick;
      this.sea = this.ferryNeed ? this.seaWay() : null;
      this.crossing = this.ferryNeed ? findCrossing(w, w.units.villagePos(this.village), w.units.villagePos(this.foe)) : null;
    }
    return this.ferryNeed;
  }

  /** Whether it means to raise Rising Paths over the sea to its foe now. */
  private bridges(): boolean {
    const x = this.needFerry() ? this.crossing : null;
    return !!x && this.world.tick >= (x.water <= NARROW_STEPS ? BRIDGE_FROM : BRIDGE_WIDE_FROM);
  }

  /** Whether the sea is so narrow that it needs no Dock or Balloon Hut. */
  private narrowSea(): boolean {
    return this.needFerry() && !!this.crossing && this.crossing.water <= NARROW_STEPS && this.tune.spells.includes(SPELL_BRIDGE);
  }

  /** Its Spiritcaller goes to the shore and raises a Rising Path over the next gap. True while she is on it. */
  private bridge(m: { caller: Unit | null }): boolean {
    const w = this.world, c = m.caller, T = w.units.spells.tribes[this.village];
    if (!c || !T || !this.tune.spells.includes(SPELL_BRIDGE) || T.charges[SPELL_BRIDGE] <= 0 || !this.bridges() || this.flying.size) return false;
    if (c.order === ORDER_CAST || c.vessel || c.board || (this.callerFlew && this.onWave.size && !this.hunt.on)) return false;
    // (Step 294: the last path is still rising: she waits for it, and goes on from its end.)
    if (w.tick < this.pathUntil) return true;
    // (Step 294: left over there by a wave that is gone, she raises the way home.)
    if (this.callerFlew && w.tick - this.homeWayAt > 600) {
      this.homeWayAt = w.tick;
      this.homeWay = findCrossing(w, c.p, w.units.villagePos(this.village));
    }
    const x = this.callerFlew ? this.homeWay : this.crossing;
    if (!x) return false;
    const need = Math.min(SPELLS[SPELL_BRIDGE].max, Math.ceil(x.water / BRIDGE_STEPS));
    if (T.charges[SPELL_BRIDGE] < need && w.tick - this.pathUntil > STUCK_TICKS) return false;
    if (d2(c.p, x.from) > r2(BRIDGE_AT_CM)) {
      if (!goes(c)) w.issue({ kind: 'moveUnits', ids: [c.id], target: x.from });
      return true;
    }
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_BRIDGE, target: this.waypointFrom(c.p, x.to, BRIDGE_REACH_CM) });
    this.log.casts[SPELL_BRIDGE]++;
    // (It looks again once the path stands.)
    this.pathUntil = w.tick + SPELLS[SPELL_BRIDGE].castTicks + LAND.bridge.riseTicks * 2;
    this.ferryAt = this.pathUntil - 3001;
    this.homeWayAt = this.pathUntil - 601;
    return true;
  }
  /** When the Rising Path she raised last stands. */
  private pathUntil = -1e9;
  /** The sea between her and home, when she is on the far side, and when that was found. */
  private homeWay: Crossing | null = null;
  private homeWayAt = -1e9;

  /** Its finished Dock. */
  private dock(): Building | undefined {
    return this.ownBuildings().find((b) => b.type === DOCK && b.progress >= PROGRESS_FULL);
  }

  /** Step 152: what carries its waves over the water: canoes from its Dock, or else balloons. */
  private ferryKind(): number {
    return this.sea && this.dock() ? BOAT : BALLOON;
  }

  /** Its vessels of that kind that are whole. */
  private fleet(kind: number): Vessel[] {
    return this.world.units.vessels.list.filter((v) => v.village === this.village && v.kind === kind && v.gone < 0);
  }

  /** Step 152: empty ones a wave can climb into now, near enough to its base (a Dock stands further out than a Balloon Hut). */
  private moored(kind: number, home: V): Vessel[] {
    const VS = this.world.units.vessels;
    const near = r2(kind === BOAT ? DOCK_NEAR_CM : 9000);
    return this.fleet(kind).filter((v) => VS.aboard(v) === 0 && !this.flying.has(v.id) && d2(v.p, home) < near && VS.boardPoint(v) >= 0);
  }

  /** Step 152: a Dock of its own (or the nearest place for one) from which canoes reach a shore on its foe's side, or null. */
  private seaWay(): Rival['sea'] {
    const U = this.world.units, VS = U.vessels, g = U.graph;
    const own = this.ownBuildings().find((b) => b.type === DOCK);
    const plot = own ? null : this.dockPlot();
    const at = own ?? plot;
    if (!at) return null;
    const start = VS.floatNear(g.idOf[at.face][pointIndex(at.i, at.j)]);
    if (start < 0) return null;
    const water = new Uint8Array(g.count);
    const q = [start];
    water[start] = 1;
    for (let k = 0; k < q.length; k++)
      for (let n = g.nStart[q[k]]; n < g.nStart[q[k] + 1]; n++) {
        const p = g.nList[n];
        if (water[p] || !VS.floats(p)) continue;
        water[p] = 1;
        q.push(p);
      }
    const land = this.landingSpot(water);
    return land ? { plot, land } : null;
  }

  /** Step 152: the plot for a Dock nearest its village that the rules allow. */
  private dockPlot(): { face: number; i: number; j: number; facing: number } | null {
    const U = this.world.units, g = U.graph;
    const home = U.villagePos(this.village), bit = 1 << this.village;
    const cand: { p: number; d: number }[] = [];
    for (let p = 0; p < g.count; p++) if (U.dockZone[p] & bit) cand.push({ p, d: d2(this.posOf(p), home) });
    cand.sort((a, b) => a.d - b.d || a.p - b.p);
    for (const { p } of cand) {
      const face = g.face[p], idx = g.idx[p];
      const i = idx % (GRID_N + 1), j = Math.trunc(idx / (GRID_N + 1));
      if (i < 1 || j < 1 || i >= GRID_N - 1 || j >= GRID_N - 1) continue;
      for (const facing of [0, 2, 4, 6]) if (U.canPlaceHut(this.village, face, i, j, facing, DOCK) === 'ok') return { face, i, j, facing };
    }
    return null;
  }

  /** Step 152: its Dock stands far from home, where Kin looking for work seldom come: it sends its builders. */
  private crewDock(kin: readonly Unit[]): void {
    const U = this.world.units;
    const site = this.ownBuildings().find((b) => b.type === DOCK && b.progress < PROGRESS_FULL);
    if (!site || this.world.tick - this.dockAt < DOCK_CREW_EVERY || this.world.tick % DOCK_CREW_EVERY >= this.tune.thinkTicks) return;
    const at = this.bPos(site), n = STORE_CREW - U.crewOf(site.id);
    const free = kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE || u.self === 1) && !u.log && !u.basket && !u.vessel && !u.inside && !u.craft);
    const ids = free.sort((a, b) => d2(a.p, at) - d2(b.p, at) || a.id - b.id).slice(0, Math.max(0, n)).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'build', ids, site: site.id });
  }

  /** Whether it saves its wood for vessels now: a wave over the water is due soon, and there are warriors for it. */
  private savesWood(warriors: number): boolean {
    return this.needFerry() && this.world.tick >= this.nextWave - CRAFT_AHEAD * 2 && warriors >= this.waveSize && !this.flying.size && !!(this.dock() ?? this.ownBuildings().find((b) => b.type === BALLOON_HUT && b.progress >= PROGRESS_FULL));
  }

  /** How many vessels a wave needs. */
  private vesselsWanted(kind: number, warriors: number): number {
    const go = Math.max(this.waveSize, Math.min(this.tune.waveMax, warriors >> 1));
    return Math.min(kind === BOAT ? Math.ceil(go / VESSEL.seats[BOAT]) + 1 : this.tune.ferry, VESSEL.perTribe);
  }

  /**
   * Kin make balloons at its finished Balloon Hut up to `ferry`, or canoes at its Dock for a whole wave. Step 152: they
   * take wood and fall apart when left empty, so only shortly before a wave, and with an army to fill them.
   */
  private craft(m: { kin: Unit[]; warriors: Unit[] }): void {
    if (!this.needFerry()) return;
    const w = this.world;
    this.crewDock(m.kin);
    const kind = this.ferryKind();
    const hut = kind === BOAT ? this.dock() : this.ownBuildings().find((b) => b.type === BALLOON_HUT && b.progress >= PROGRESS_FULL);
    if (!hut || w.tick < this.nextWave - CRAFT_AHEAD || m.warriors.length < this.waveSize) return;
    const making = w.units.list.filter((u) => u.craft === hut.id).length;
    const want = this.vesselsWanted(kind, m.warriors.length);
    // (Step 247: its homes take what wood there is, so it does not wait for a full pile: the yard's logs come first.)
    if (making >= 4 || this.fleet(kind).length + making >= want || m.kin.length <= KEEP_KIN + 2) return;
    // (Step 130: with nobody idle, one on a job it took by itself.)
    const idle = (k: Unit): number => (k.order === ORDER_WANDER || k.order === ORDER_NONE ? 0 : 1);
    const u = m.kin.filter((k) => (!idle(k) || k.self === 1) && !k.log && !k.inside && !k.vessel && !k.craft && k.order !== ORDER_STAY && k.order !== ORDER_TRAIN).sort((a, b) => idle(a) - idle(b) || a.id - b.id)[0];
    if (u) this.world.issue({ kind: 'craft', ids: [u.id], building: hut.id });
  }

  /**
   * Dry ground on the foe's own land (where a wave can walk to its village) about LAND_CM from its centre, on the side
   * nearest home: where a flight lands. Step 152: water (points canoes can reach): a shore they can land at.
   */
  private landingSpot(water?: Uint8Array): [number, number, number] | null {
    const U = this.world.units;
    const g = U.graph;
    const H = this.world.terrain.heights;
    const h = (p: number): number => H[g.face[p]][g.idx[p]];
    const foe = U.villagePos(this.foe);
    const home = U.villagePos(this.village);
    const from = g.nearest(foe, g.locate(foe));
    const seen = new Uint8Array(g.count);
    const q = [from];
    seen[from] = 1;
    let best = -1, bestD = 0;
    const lo = r2(LAND_CM - 1000), hi = r2(water ? SHORE_CM : LAND_CM + 1000);
    const lands = (p: number): boolean => {
      if (!water) return h(p) > 60;
      // (Step 238: and one its people can climb out on.)
      if (U.vessels.foothold(p)) for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (water[g.nList[k]]) return true;
      return false;
    };
    for (let head = 0; head < q.length && q.length < 12000; head++) {
      const p = q[head];
      const pp = this.posOf(p);
      const df = d2(pp, foe);
      if (df > hi) continue;
      if (df >= lo && lands(p)) {
        // (Canoes: the shore nearest the foe, for a short march.)
        const dh = water ? df : d2(pp, home);
        if (best < 0 || dh < bestD) {
          best = p;
          bestD = dh;
        }
      }
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (seen[n] || h(n) < WALK_DEEP_CM || Math.abs(h(n) - h(p)) > ROUTE_CLIMB_CM) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
    return best < 0 ? null : this.posOf(best);
  }

  /** Balloons (or canoes) on a flight: when full (or after a wait) off they go; over the landing spot they land; empty, done. */
  private ferryTick(): void {
    const w = this.world;
    const VS = w.units.vessels;
    for (const [id, f] of [...this.flying]) {
      const v = VS.byId(id);
      if (!v || v.gone >= 0 || !this.landAt) {
        this.flying.delete(id);
        continue;
      }
      const n = VS.aboard(v);
      if (f.stage === 0) {
        if (n >= v.seats.length || (n > 0 && w.tick - f.at > (v.kind === BOAT ? 900 : 300))) {
          w.issue({ kind: 'sail', village: this.village, vessel: id, target: this.landAt });
          this.flying.set(id, { stage: 1, at: w.tick });
          this.log.flights++;
        } else if (w.tick - f.at > (v.kind === BOAT ? 1200 : 600)) this.flying.delete(id);
      } else if (f.stage === 1) {
        if (n === 0) this.flying.delete(id);
        else if (!v.target || d2(v.p, this.landAt) < r2(1500) || w.tick - f.at > 2400) {
          w.issue({ kind: 'land', village: this.village, vessel: id });
          this.flying.set(id, { stage: 2, at: w.tick });
        }
      } else if (n === 0 || w.tick - f.at > 600) this.flying.delete(id);
    }
    // Step 152: anyone left sitting in one that is on no trip gets out (a canoe far from land goes home first).
    for (const v of w.units.vessels.list) {
      if (v.village !== this.village || v.gone >= 0 || v.target || this.flying.has(v.id) || !VS.aboard(v)) continue;
      const home = w.units.villagePos(this.village);
      if (v.kind === BALLOON || VS.shorePoint(v) >= 0) w.issue({ kind: 'land', village: this.village, vessel: v.id });
      else w.issue({ kind: 'sail', village: this.village, vessel: v.id, target: [home[0], home[1], home[2]] });
    }
    // Those who were to board but never got in leave the wave.
    if (!this.flying.size) return;
    for (const id of [...this.onWave]) {
      const u = w.units.byId(id);
      if (u && !u.vessel && !u.board && d2(u.p, this.landAt!) > r2(6000) && [...this.flying.values()].every((f) => f.stage > 0)) this.onWave.delete(id);
    }
  }

  /** Puts ready warriors on its empty balloons at home (or canoes at its Dock), as many as each holds; returns those sent to board. */
  private boardFlight(ready: Unit[], home: V, caller: Unit | null): number[] {
    const w = this.world;
    const kind = this.ferryKind();
    const free = this.moored(kind, home);
    const ids: number[] = [];
    const seats = VESSEL.seats[kind === BOAT ? 0 : 1];
    // From Easy up they send their Spiritcaller along when she is well (in the first one, its other seats taken by guards).
    const her = this.tune.forward && caller && !caller.vessel && caller.order !== ORDER_CAST && caller.hp * 100 >= COMBAT.callerHp * 80 && d2(caller.p, home) < r2(9000) ? caller : null;
    // (Step 152: one still over there from the last flight joins this one's wave when it lands.)
    this.callerFlew = this.callerFlew && !!caller && d2(caller.p, home) >= r2(9000);
    if (her && free.length && ready.length) {
      const v = free.shift()!;
      const guards = ready.slice(0, seats - 1).map((u) => u.id);
      w.issue({ kind: 'board', ids: [her.id, ...guards], vessel: v.id });
      this.flying.set(v.id, { stage: 0, at: w.tick });
      ids.push(...guards);
      this.callerFlew = true;
    }
    for (const v of free) {
      const two = ready.slice(ids.length, ids.length + seats).map((u) => u.id);
      if (!two.length) break;
      w.issue({ kind: 'board', ids: two, vessel: v.id });
      this.flying.set(v.id, { stage: 0, at: w.tick });
      ids.push(...two);
    }
    return ids;
  }

  // ---------------------------------------------------------------- 5. waves
  /** Its foe has an army after all, or it is needed at home: the hunters come back to `to`. */
  private endHunt(to: V): void {
    const ids = this.hunt.ids();
    this.hunt.end();
    if (!this.needFerry()) this.onWave.clear();
    if (ids.length && !this.needFerry()) this.world.issue({ kind: 'attackMove', ids, target: [to[0], to[1], to[2]] });
    this.nextWave = Math.min(this.nextWave, this.world.tick + 1200);
  }

  /** The wave out goes on the hunt. */
  private toHunt(): void {
    if (this.hunt.on) this.hunt.join([...this.onWave]);
    else this.hunt.begin([...this.onWave]);
    if (this.needFerry()) this.onWave.clear();
  }

  /** The hunt for its foe's last people: those out go on, and new warriors at home follow in parties of their own. */
  private huntOn(m: { warriors: Unit[] }, home: V): void {
    if (!this.hunt.step()) return this.endHunt(home);
    // Over the water its next waves go on as ever, and join when they get there.
    if (this.needFerry()) {
      if (!this.hunt.ids().length) this.hunt.end();
      return;
    }
    if (this.hunt.room) {
      // (Step 294: at its forward base or in its village: most of an army stood idle there while five men hunted.)
      const village = this.world.units.villagePos(this.village);
      const free = m.warriors.filter((u) => !this.out(u.id) && !u.foeU && !u.foeB && !u.onTower && u.order !== ORDER_ATTACK && (d2(u.p, home) < r2(HOME_CM) || d2(u.p, village) < r2(HOME_CM))).sort((a, b) => a.id - b.id);
      if (free.length >= this.tune.waveStart + 3) this.hunt.join(free.slice(3).map((u) => u.id));
    }
    this.onWave.clear();
    for (const id of this.hunt.first()) this.onWave.add(id);
    if (!this.hunt.ids().length) this.endHunt(home);
  }

  private attack(m: { warriors: Unit[]; caller: Unit | null }): void {
    const w = this.world;
    const U = w.units;
    for (const id of [...this.onWave]) {
      const u = U.byId(id);
      if (!u || !inFight(u)) this.onWave.delete(id);
    }
    const homeV = U.villagePos(this.village);
    const fwd = this.forwardBase();
    const home: [number, number, number] = fwd ? this.bPos(fwd) : [homeV[0], homeV[1], homeV[2]];
    if (this.hunt.on) {
      this.huntOn(m, home);
      if (!this.needFerry()) return;
    }
    const stores = this.knows(SECRET_STORES);
    // Step 148: a raid goes for a Storehouse first, and from there on to the village.
    for (const b of w.buildings.list) {
      if (!isStore(b.type) || b.state === DESTROYED || U.villageOfSite(b) !== this.foe) continue;
      // Step 276: the ones everyone is shown.
      if (w.match.shown.includes(b.id)) {
        this.spotted.set(b.id, Math.min(w.tick, this.spotted.get(b.id) ?? w.tick));
        continue;
      }
      if (b.progress < PROGRESS_FULL) continue;
      // (Step 194: the one in the middle of the village is no raid: the way to it is the attack on the village.)
      if (d2(this.bPos(b), U.villagePos(this.foe)) < r2(HOME_STORE_CM)) continue;
      if (!this.spotted.has(b.id)) this.spotted.set(b.id, w.tick + FOUND_TICKS);
      if (stores || w.vision.sees(this.tribe, this.pointOf(b))) this.spotted.set(b.id, Math.min(w.tick, this.spotted.get(b.id)!));
    }
    // Step 276: its foe's last Storehouse goes before any other place: a wave on its way turns to it.
    const prizeId = this.lastStore();
    if (prizeId && this.raid !== prizeId && this.onWave.size && !this.flying.size) {
      const out = [...this.onWave].map((id) => U.byId(id)!).filter((u) => u.type === KIN);
      const route = out.length ? this.findRoute(this.middle(out), this.bPos(w.buildings.byId(prizeId)!)) : [];
      if (route.length) {
        this.raid = prizeId;
        this.route = route;
        this.stop = 0;
        this.goal = -1;
        this.stopAt = w.tick;
      }
    }
    if (this.raid && !this.raidable(this.raid)) {
      this.raid = 0;
      const out = [...this.onWave].map((id) => U.byId(id)!).filter((u) => u.type === KIN);
      if (out.length) this.route = this.findRoute(this.middle(out));
      this.stop = 0;
      this.goal = -1;
      this.stopAt = w.tick;
    }
    const target = this.raid ? this.bPos(this.world.buildings.byId(this.raid)!) : U.villagePos(this.foe);
    // A wave out there. Searches give up beyond about 150 m (units then walk straight and stop at a steep hill or walk
    // into deep water), so a wave marches along its land route (see route()) stop by stop, about 60 m at a time.
    const fighters = [...this.onWave].map((id) => U.byId(id)!).filter((u) => u.type === KIN);
    // A flight on its way: the wave gathers where it lands and goes on from there when all are down.
    if (this.flying.size) {
      for (const u of fighters) this.movedAt.set(u.id, w.tick);
      return;
    }
    // Over the water (it flew), a wave cannot walk home: it fights on to the end.
    const over = this.needFerry();
    // What is left of a wave too small to do anything (or one out far too long) comes back and joins the next.
    if (fighters.length && !over && (fighters.length < Math.max(3, Math.trunc(this.waveSize / 4)) || w.tick - this.waveAt > WAVE_TICKS)) {
      w.issue({ kind: 'moveUnits', ids: fighters.map((u) => u.id), target: home });
      this.onWave.clear();
      return;
    }
    // Over the water the few left of a wave fight on as they can, so the next one can come.
    if (over && fighters.length && fighters.length < Math.max(3, Math.trunc(this.waveSize / 3))) return this.toHunt();
    if (fighters.length) {
      // Clearly beaten: the enemies round the wave far outnumber it: back to its base (the Spiritcaller too).
      const centre = this.middle(fighters);
      const foes = this.enemiesNear(centre, 2500).filter((u) => isWarrior(u)).length;
      if (!over && foes * 100 > fighters.length * this.tune.outnumbered && foes >= 3) {
        const ids = [...this.onWave];
        w.issue({ kind: 'moveUnits', ids, target: home });
        this.onWave.clear();
        this.log.retreats++;
        this.retreatAt = w.tick;
        this.nextWave = Math.max(this.nextWave, w.tick + this.tune.waveEvery);
        return;
      }
      // Step 294: its own Fire Mountain rises there: back from it, and nobody is sent in until the worst is over.
      if (this.blast && w.tick < this.blast.until && d2(centre, this.blast.at) < r2(CLEAR_HER_CM)) {
        this.clearOut(fighters.filter((u) => !goes(u)), m.caller?.p ?? home);
        for (const u of fighters) this.movedAt.set(u.id, w.tick);
        this.stopAt = w.tick;
        return;
      }
      // Their Spiritcaller close to the wave (come to cast on it): everyone who isn't already on her goes for her.
      const ec = this.enemiesIn(null, 0).find((u) => u.type === CALLER && fighters.some((f) => d2(f.p, u.p) < r2(3500)));
      if (ec) {
        const ids = fighters.filter((u) => u.foeU !== ec.id).map((u) => u.id);
        if (ids.length) w.issue({ kind: 'attack', ids, unit: ec.id });
        return;
      }
      const fighting = (u: Unit): boolean => !!u.foeU || !!u.foeB || !!u.fireB || u.order === ORDER_ATTACK || u.order === ORDER_CAST;
      // Who has not moved (nor fought) for a long while is stuck: it leaves the wave.
      const m1 = unitsFromCm(100);
      for (const u of fighters) {
        const was = this.lastPos.get(u.id);
        if (was === undefined || d2(u.p, this.posOf(was)) > m1 * m1 || fighting(u)) this.movedAt.set(u.id, w.tick);
        this.lastPos.set(u.id, u.point);
        if (w.tick - (this.movedAt.get(u.id) ?? w.tick) > STUCK_TICKS) {
          this.onWave.delete(u.id);
          this.movedAt.delete(u.id);
        }
      }
      const wave = fighters.filter((u) => this.onWave.has(u.id));
      if (!wave.length) return;
      // The wave moves as one body: every order goes to all of it that is not busy fighting, from its middle.
      const mid = this.middle(wave);
      const free = wave.filter((u) => !fighting(u));
      const ids = free.map((u) => u.id);
      const standing = free.filter((u) => !(u.walking || u.path || u.pend)).map((u) => u.id);
      // Enemy fighters it sees round it come first.
      const near = this.enemiesNear(mid, 3000).sort((a, z) => d2(a.p, mid) - d2(z.p, mid) || a.id - z.id);
      const foe = near.find((u) => isWarrior(u) || u.type === CALLER);
      if (foe) {
        if (ids.length) w.issue({ kind: 'attackMove', ids, target: this.clearOfMire(mid, foe.p) });
        this.goal = -1;
        return;
      }
      // Some still fighting (a building, a straggler): the rest wait for them.
      if (free.length < wave.length) return;
      // (Or as near as it can get.)
      const there = d2(mid, target) <= r2(2500) || (this.stop >= this.route.length - 1 && w.tick - this.stopAt > STOP_TICKS * 2);
      // Then buildings (towers and lodges before Huts).
      const prize = this.raid && there ? this.world.buildings.byId(this.raid)! : null;
      const b = prize && w.vision.sees(this.tribe, this.pointOf(prize)) ? prize : this.bestSeenBuilding(mid, there ? 9000 : 4000);
      if (b) {
        w.issue({ kind: 'attack', ids, building: b.id });
        if (this.goal !== -2 - b.id) this.log.raids++;
        this.goal = -2 - b.id;
        return;
      }
      // Near the end: any of theirs it sees anywhere (their last Kin) are hunted down.
      const prey = near[0] ?? (there || !this.route.length ? this.enemiesIn(null, 0).sort((a, z) => d2(a.p, mid) - d2(z.p, mid) || a.id - z.id)[0] : undefined);
      if (prey) {
        w.issue({ kind: 'attackMove', ids, target: this.clearOfMire(mid, prey.p) });
        this.goal = -1;
        return;
      }
      if (there) {
        // Nothing left to see at a Storehouse it raided: on to the next it knows of (step 276), else to the village. In the
        // village: the hunt for the rest.
        if (this.raid) {
          const next = [...this.spotted].filter(([id, when]) => id !== this.raid && when <= w.tick && this.raidable(id)).map(([id]) => id)
            .sort((a, z) => d2(this.bPos(w.buildings.byId(a)!), mid) - d2(this.bPos(w.buildings.byId(z)!), mid) || a - z)[0] ?? 0;
          const way = next ? this.findRoute(mid, this.bPos(w.buildings.byId(next)!)) : [];
          this.raid = way.length ? next : 0;
          this.route = way.length ? way : this.findRoute(mid);
          this.stop = 0;
          this.goal = -1;
          this.stopAt = w.tick;
          return;
        }
        this.toHunt();
        return;
      }
      // On along the route: the next stop once over half the wave stands near this one (or it has been at it long
      // enough that the rest are stuck); stops behind its middle are skipped.
      const at = (q: V, cm: number): number => wave.filter((u) => d2(u.p, q) < r2(cm)).length;
      // (Step 294: not while she is far behind.)
      const her = m.caller, late = this.level > GENTLE && !!her && !her.vessel && her.hp * 100 >= COMBAT.callerHp * this.tune.careful && d2(her.p, mid) > r2(BEHIND_MAX_CM) && w.tick - this.stopAt < STOP_WAIT;
      while (
        !late && this.stop < this.route.length - 1 &&
        (at(this.route[this.stop], 2000) * 2 > wave.length || d2(mid, this.route[this.stop]) < r2(1500) || w.tick - this.stopAt > STOP_TICKS)
      ) {
        this.stop++;
        this.stopAt = w.tick;
      }
      const goal = this.stop < this.route.length ? this.route[this.stop] : target;
      const to = this.clearOfMire(mid, goal);
      // A new stop: everyone goes. Otherwise only those standing about are sent on (so walkers keep their paths).
      if (this.goal !== this.stop) {
        w.issue({ kind: 'attackMove', ids, target: to });
        this.goal = this.stop;
        this.log.legs++;
      } else if (standing.length) w.issue({ kind: 'attackMove', ids: standing, target: to });
      return;
    }
    // A full army does not wait for the wave timer (a player at the cap goes and uses it).
    const maxed = m.warriors.length >= Math.min(this.tune.armyMax, this.tune.waveMax + 6);
    // Nor does one far stronger than what it lately saw of its foe's.
    const fresh = w.tick - this.seenAt < MEMORY_TICKS;
    const strong = this.log.waves > 0 && fresh && m.warriors.length >= this.waveSize && m.warriors.length * 100 >= this.seenArmy * STRONG_PCT;
    // Step 294: nor one whose Spiritcaller has had a great spell in hand for a while: a smaller wave takes her there.
    const great = this.level > GENTLE && !!m.caller && this.holdsGreat() && w.tick - this.waveAt > this.tune.waveEvery >> 1 && w.tick >= Math.trunc(this.tune.firstWave / 2);
    const size = great ? Math.max(this.tune.waveStart, Math.trunc((this.waveSize * GREAT_WAVE_PCT) / 100)) : this.waveSize;
    if (w.tick < this.holdUntil || (w.tick < this.nextWave && !maxed && !great && !(strong && w.tick - this.waveAt > this.tune.waveEvery >> 1)) || w.tick - this.retreatAt < 1200) return;
    // Warriors gather at the forward base (or home) first; the wave goes when enough stand there and it does not
    // expect to be badly outnumbered (by what it last saw of the enemy army).
    const hr = r2(HOME_CM);
    let free = m.warriors.filter((u) => !this.out(u.id) && u.order !== ORDER_ATTACK && !u.foeU && !u.foeB && u.order !== ORDER_TRAIN && !u.onTower);
    // Step 157: by night a quarter of them keep watch in the village (not at the forward base, nor on the wave).
    if (this.tune.nightRaids && w.night.at(homeV, w.tick) >= NIGHT.darkPct) {
      const watch = [...free].sort((a, b) => a.id - b.id).slice(0, Math.trunc(free.length / 4));
      const off = watch.filter((u) => d2(u.p, homeV) >= hr && !goes(u)).map((u) => u.id);
      if (off.length) w.issue({ kind: 'moveUnits', ids: off, target: [homeV[0], homeV[1], homeV[2]] });
      const kept = new Set(watch);
      free = free.filter((u) => !kept.has(u));
    }
    const ready = free.filter((u) => d2(u.p, home) < hr);
    // Everyone free gathers there (from home, other outposts, a wave that came back).
    const far = free.filter((u) => d2(u.p, home) >= hr && !goes(u)).map((u) => u.id);
    if (far.length) w.issue({ kind: 'moveUnits', ids: far, target: home });
    const expect = w.tick - this.seenAt < MEMORY_TICKS ? this.seenArmy : 0;
    if (ready.length < size || (expect * 100 > ready.length * this.tune.outnumbered * (great ? 2 : 1) && ready.length < this.tune.waveMax)) return;
    // Step 157: it would rather come in the dark, and waits a while for it.
    const due = this.darkWait < 0 ? w.tick : this.darkWait;
    if (this.tune.nightRaids && w.night.on && !strong && !this.needFerry() && !this.arrivesInDark(home, target) && w.tick - due < NIGHT_WAIT) {
      this.darkWait = due;
      return;
    }
    ready.sort((a, b) => a.id - b.id);
    if (!this.needFerry() && this.musters(m.caller, home)) return;
    this.musterAt = -1;
    if (this.feint(ready)) return;
    // A few stay home when it has many.
    const keep = Math.trunc(ready.length / 5);
    const ids = ready.slice(keep).map((u) => u.id);
    this.goal = 0;
    this.stop = 0;
    let sent = ids;
    if (this.needFerry()) {
      // Over the water: by balloon to dry ground on their side (step 152: or by canoe to a shore), then on foot from there.
      const kind = this.ferryKind();
      this.landAt = kind === BOAT ? this.sea!.land : this.landingSpot();
      const fit = this.moored(kind, home).reduce((n, v) => n + v.seats.length, 0);
      if (!this.landAt || fit < Math.min(this.waveSize, this.tune.ferry)) return;
      sent = this.boardFlight(ready.slice(keep), home, m.caller);
      if (!sent.length) return;
      this.route = this.findRoute(this.landAt);
    } else {
      // From its second wave on, a Storehouse it has seen (step 276: they win the match; every other wave before): the one nearest its base.
      const raids = great || (this.tune.raids && (this.log.waves || this.plan?.raids === 'all')) ? [...this.spotted].filter(([id, at]) => at <= w.tick && this.raidable(id)).map(([id]) => id) : [];
      const at = (id: number): number => d2(this.bPos(w.buildings.byId(id)!), home);
      this.raid = prizeId || (raids.sort((a, b) => at(a) - at(b) || a - b)[0] ?? 0);
      this.route = this.findRoute(home, this.raid ? this.bPos(w.buildings.byId(this.raid)!) : undefined);
      if (this.raid && !this.route.length) {
        this.raid = 0;
        this.route = this.findRoute(home);
      }
    }
    this.stopAt = w.tick;
    this.lastPos.clear();
    this.movedAt.clear();
    for (const id of sent) this.movedAt.set(id, w.tick);
    if (!this.flying.size) w.issue({ kind: 'attackMove', ids, target: this.route.length ? this.route[0] : [target[0], target[1], target[2]] });
    for (const id of sent) this.onWave.add(id);
    this.log.waves++;
    this.feinted = false;
    this.waveIds = [...sent];
    this.waveKills = U.kills[this.village] ?? 0;
    this.waveAt = w.tick;
    // (The time spent waiting for the dark counts towards the next wave, up to half the time between two.)
    this.nextWave = Math.max(due + this.tune.waveEvery, w.tick + Math.trunc(this.tune.waveEvery / 2));
    this.darkWait = -1;
    this.waveSize = Math.min(this.tune.waveMax, this.waveSize + this.tune.waveGrow);
  }

  /** Step 157: whether a wave leaving now gets there in the dark. */
  private arrivesInDark(from: V, to: V): boolean {
    const w = this.world, m = Math.trunc(isqrt(Math.trunc(d2(from, to))) / unitsFromCm(100));
    const walk = Math.trunc((m * MARCH_DETOUR_PCT) / MARCH_CM);
    return w.night.at(to, w.tick + walk) >= NIGHT.darkPct && w.night.at(to, w.tick + Math.max(0, walk - DUSK_SPARE)) >= NIGHT.darkPct;
  }

  /** Step 276: its foe's last Storehouse, or the one it is building against time, when everyone is shown it (its id), else 0. */
  private lastStore(): number {
    return this.world.match.shown.find((id) => this.raidable(id)) ?? 0;
  }

  /** Step 148: a Storehouse of its foe that still stands. */
  private raidable(id: number): boolean {
    const b = this.world.buildings.byId(id);
    return !!b && b.state !== DESTROYED && this.world.units.villageOfSite(b) === this.foe;
  }

  /** Step 148: goods it sees lying about are fetched (not where enemy fighters are). */
  private goods(m: { kin: Unit[] }): void {
    const w = this.world, F = w.units.food;
    const stores = this.ownBuildings().filter((b) => b.type === STOREHOUSE && b.progress >= PROGRESS_FULL);
    if (!F.on || !stores.length || w.tick % GOODS_EVERY >= this.tune.thinkTicks) return;
    const reach = r2(GOODS_CM);
    for (const h of F.heaps) {
      if (h.logs.length < 4 || !w.vision.sees(this.tribe, h.point)) continue;
      if (!stores.some((b) => d2(this.bPos(b), h.p) < reach) || this.enemiesNear(h.p, 3000).some((u) => isWarrior(u))) continue;
      if (m.kin.some((u) => u.grove === HEAP_ID + h.id)) continue;
      const ids = m.kin
        .filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE || u.self === 1) && !u.log && !u.basket && !u.vessel && !u.inside)
        .sort((a, b) => d2(a.p, h.p) - d2(b.p, h.p) || a.id - b.id)
        .slice(0, GOODS_CREW)
        .map((u) => u.id);
      if (ids.length) w.issue({ kind: 'gather', ids, grove: HEAP_ID + h.id });
      break;
    }
  }

  /**
   * Step 16b: a way round the live Sinking Mire it sees. If the straight walk from `from` to `to` passes within
   * MIRE_KEEP_CM of seen live mud, a point aside (15 m, then 30 m, either side of the nearest mud) whose two legs
   * are clear; else `to` as it is.
   */
  private clearOfMire(from: V, to: V): [number, number, number] {
    const S = this.world.units.spells;
    const end: [number, number, number] = [to[0], to[1], to[2]];
    if (!S.mirePts.length) return end;
    const mud: [number, number, number][] = [];
    for (let k = 0; k < S.mirePts.length; k += 3) {
      const p = S.mirePts[k];
      if (S.mireAt(p) && this.world.vision.sees(this.tribe, p)) mud.push(this.posOf(p));
    }
    if (!mud.length) return end;
    const keep = r2(MIRE_KEEP_CM);
    const near = (a: V, b: V): [number, number, number] | null => {
      // Closest point of segment a-b to each bit of mud (integers: the projection's fraction in per mille).
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const L2 = Math.max(1, dx * dx + dy * dy + dz * dz);
      for (const m of mud) {
        const t = Math.max(0, Math.min(1000, Math.trunc((((m[0] - a[0]) * dx + (m[1] - a[1]) * dy + (m[2] - a[2]) * dz) * 1000) / L2)));
        const q = [a[0] + Math.trunc((dx * t) / 1000), a[1] + Math.trunc((dy * t) / 1000), a[2] + Math.trunc((dz * t) / 1000)];
        if (d2(q, m) < keep) return m;
      }
      return null;
    };
    const hit = near(from, to);
    if (!hit) return end;
    for (const side of [1, -1, 2, -2]) {
      const way = this.waypoint(hit, to, 0);
      const dx = way[0] - hit[0], dy = way[1] - hit[1], dz = way[2] - hit[2];
      const sx = hit[1] * dz - hit[2] * dy, sy = hit[2] * dx - hit[0] * dz, sz = hit[0] * dy - hit[1] * dx;
      const sl = Math.max(1, isqrt(sx * sx + sy * sy + sz * sz));
      const off = unitsCm(1500) * side;
      const aside = onSphere([hit[0] + Math.trunc((sx * off) / sl), hit[1] + Math.trunc((sy * off) / sl), hit[2] + Math.trunc((sz * off) / sl)]);
      if (!near(from, aside) && d2(aside, hit) > keep) return aside;
    }
    // No clear way round: wait short of it (on its near side).
    return this.waypointFrom(hit, from, MIRE_KEEP_CM + 500);
  }

  /** The middle of some people (their mean position, on the sphere). */
  private middle(us: Unit[]): [number, number, number] {
    let x = 0, y = 0, z = 0;
    for (const u of us) {
      x += u.p[0];
      y += u.p[1];
      z += u.p[2];
    }
    const n = Math.max(1, us.length);
    return onSphere([Math.trunc(x / n), Math.trunc(y / n), Math.trunc(z / n)]);
  }

  /**
   * A point LEG_CM from `from` towards `to` (or `to` if nearer), moved sideways by `side` x DETOUR_CM (a way round),
   * on the sphere.
   */
  waypoint(from: V, to: V, side: number): [number, number, number] {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const L = isqrt(dx * dx + dy * dy + dz * dz);
    const leg = unitsCm(LEG_CM);
    if (L <= leg && side === 0) return [to[0], to[1], to[2]];
    const k = Math.min(L, leg);
    let q = [from[0] + Math.trunc((dx * k) / Math.max(1, L)), from[1] + Math.trunc((dy * k) / Math.max(1, L)), from[2] + Math.trunc((dz * k) / Math.max(1, L))];
    if (side) {
      // Sideways: from x (to - from), scaled to DETOUR_CM.
      const sx = from[1] * dz - from[2] * dy, sy = from[2] * dx - from[0] * dz, sz = from[0] * dy - from[1] * dx;
      const sl = Math.max(1, isqrt(sx * sx + sy * sy + sz * sz));
      const off = unitsCm(DETOUR_CM) * side;
      q = [q[0] + Math.trunc((sx * off) / sl), q[1] + Math.trunc((sy * off) / sl), q[2] + Math.trunc((sz * off) / sl)];
    }
    return onSphere(q);
  }

  /**
   * A land route from `fromPos` (home by default) to the foe's village: a breadth-first search over the grid points
   * from the foe's centre, through ground no deeper than the paths wade and no steeper than they climb, until it
   * reaches the start; then every ROUTE_STEP-th point back. Empty if there is none (an island apart): then the wave
   * goes straight.
   */
  findRoute(fromPos?: V, goal: V = this.world.units.villagePos(this.foe)): [number, number, number][] {
    for (const deep of ROUTE_DEEP_CM) {
      const r = this.routeThrough(fromPos, deep, goal);
      if (r.length) return r;
    }
    return [];
  }

  private routeThrough(fromPos: V | undefined, deepCm: number, goal: V): [number, number, number][] {
    const T = this.world.terrain;
    if (T.desert || T.jungle || T.savanna || T.tundra || T.mire || T.ash) return this.routeByCost(fromPos, deepCm, goal);
    const U = this.world.units;
    const g = U.graph;
    const H = this.world.terrain.heights;
    const h = (p: number): number => H[g.face[p]][g.idx[p]];
    const start = fromPos ?? U.villagePos(this.village);
    const from = g.nearest(goal, g.locate(goal));
    const to = g.nearest(start, g.locate(start));
    const parent = new Int32Array(g.count).fill(-1);
    const q = new Int32Array(g.count);
    let head = 0, tail = 0;
    q[tail++] = from;
    parent[from] = from;
    let found = false;
    while (head < tail) {
      const p = q[head++];
      if (p === to) {
        found = true;
        break;
      }
      const hp = h(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (parent[n] >= 0) continue;
        const hn = h(n);
        if (hn < deepCm || Math.abs(hn - hp) > ROUTE_CLIMB_CM) continue;
        parent[n] = p;
        q[tail++] = n;
      }
    }
    this.routePoints = tail;
    if (!found) return [];
    const out: [number, number, number][] = [];
    let n = 0;
    for (let p = parent[to]; p !== from; p = parent[p]) if (++n % ROUTE_STEP === 0) out.push(this.posOf(p));
    out.push(this.posOf(from));
    return out;
  }

  /**
   * Terrain types P11 (step 89): on a planet with the new terrains the land route weighs the ground: slow ground (dune
   * sand, undergrowth, snow) costs more, open savanna grass less, and frozen lakes far more (a land spell cracks them
   * under an army: it goes round when it can). A cheapest-path search (integer costs, ties by point) over the same
   * points the breadth-first search walks; classic planets keep that search exactly.
   */
  private routeByCost(fromPos: V | undefined, deepCm: number, goal: V): [number, number, number][] {
    const U = this.world.units;
    const T = this.world.terrain;
    const g = U.graph;
    const H = T.heights;
    const h = (p: number): number => H[g.face[p]][g.idx[p]];
    const start = fromPos ?? U.villagePos(this.village);
    const from = g.nearest(goal, g.locate(goal));
    const to = g.nearest(start, g.locate(start));
    const C = ROUTE_COST;
    const cost = (p: number): number => {
      const f = g.face[p], k = g.idx[p];
      if (T.ice && T.lakes.level[f][k] > 0 && H[f][k] < T.lakes.level[f][k] && T.ice.frozen(f, k)) return C.frozen;
      // Step 92: round the Ashlands' hot vents.
      if (U.vent[p]) return C.vent;
      if (U.dry[p] && U.dry[p] !== 4) return C.slow;
      if (U.undergrowth[p] || U.snow[p] || U.mire[p] === 1 || U.stone[p] === 1 || U.shore[p] === 2) return C.slow;
      if (U.openGrass[p] || U.shore[p] === 1) return C.fast;
      return C.base;
    };
    const dist = new Int32Array(g.count).fill(0x7fffffff);
    const parent = new Int32Array(g.count).fill(-1);
    // A binary heap of (cost, point), ordered by cost then point.
    const hc: number[] = [], hp: number[] = [];
    const push = (c: number, p: number): void => {
      let i = hc.length;
      hc.push(c);
      hp.push(p);
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (hc[up] < c || (hc[up] === c && hp[up] < p)) break;
        hc[i] = hc[up];
        hp[i] = hp[up];
        i = up;
      }
      hc[i] = c;
      hp[i] = p;
    };
    const pop = (): void => {
      const lc = hc.pop()!, lp = hp.pop()!;
      if (!hc.length) return;
      let i = 0;
      for (;;) {
        let m = 2 * i + 1;
        if (m >= hc.length) break;
        if (m + 1 < hc.length && (hc[m + 1] < hc[m] || (hc[m + 1] === hc[m] && hp[m + 1] < hp[m]))) m++;
        if (lc < hc[m] || (lc === hc[m] && lp < hp[m])) break;
        hc[i] = hc[m];
        hp[i] = hp[m];
        i = m;
      }
      hc[i] = lc;
      hp[i] = lp;
    };
    dist[from] = 0;
    parent[from] = from;
    push(0, from);
    let found = false, seen = 0;
    while (hc.length) {
      const c = hc[0], p = hp[0];
      pop();
      if (c > dist[p]) continue;
      seen++;
      if (p === to) {
        found = true;
        break;
      }
      const hgt = h(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        const hn = h(n);
        if ((hn < deepCm && !(T.ice && T.wet(g.face[n], g.idx[n]) >= 0)) || Math.abs(hn - hgt) > ROUTE_CLIMB_CM) continue;
        const nc = c + cost(n);
        if (nc < dist[n] || (nc === dist[n] && p < parent[n])) {
          dist[n] = nc;
          parent[n] = p;
          push(nc, n);
        }
      }
    }
    this.routePoints = seen;
    if (!found) return [];
    const out: [number, number, number][] = [];
    let n = 0;
    for (let p = parent[to]; p !== from; p = parent[p]) if (++n % ROUTE_STEP === 0) out.push(this.posOf(p));
    out.push(this.posOf(from));
    return out;
  }

  /** Enemy buildings (standing, hittable) whose plot its tribe sees now, within r (cm) of a point. */
  private seenBuildings(at: V, rCm: number): Building[] {
    const U = this.world.units;
    const r = r2(rCm);
    const out: Building[] = [];
    for (const b of this.world.buildings.list) {
      // (Not the Spirit Circle, nor what cannot be hit: woodpiles, bare plots.)
      if (b.state === DESTROYED || b.type === CIRCLE || b.type === WOODPILE || b.progress <= 0 || !((COMBAT.buildingHp[b.type] ?? 0) > 0)) continue;
      const v = U.villageOfSite(b);
      if (v < 0 || v % VISION.tribes === this.tribe) continue;
      const p = this.pointOf(b);
      if (!this.world.vision.sees(this.tribe, p)) continue;
      if (d2(this.posOf(p), at) > r) continue;
      out.push(b);
    }
    return out;
  }

  /** The enemy building to raze first near a point: towers, then lodges and homes full of people, before other Huts, then the nearest (ties by id). */
  private bestSeenBuilding(at: V, rCm: number): Building | null {
    // Step 205: a home whose people hide inside is worth a lodge.
    const U = this.world.units, full = new Set<number>();
    for (const u of U.list) if (u.village !== this.village && (u.shelter || u.eve === EVE_INSIDE)) full.add(u.shelter ? u.stay : u.hutId);
    // (Step 276: a Storehouse before all: they win the match.)
    const rank = (b: Building): number => (b.type === STOREHOUSE ? -1 : b.type === TOWER ? 0 : (b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE) || full.has(b.id) ? 1 : 2);
    const list = this.seenBuildings(at, rCm).sort((a, b) => rank(a) - rank(b) || d2(this.bPos(a), at) - d2(this.bPos(b), at) || a.id - b.id);
    return list[0] ?? null;
  }

  // ---------------------------------------------------------------- 6. the Spiritcaller
  /**
   * Step 16b: keeps her alive. Hurt below `careful` per cent, or with enemy warriors near and too few of hers to shield
   * her, she goes back to the nearest base (by Spirit Step if she has it); with a wave out she follows it a little
   * behind its middle. Returns true when she has been given an order this think (no cast then).
   */
  private guardCaller(m: { warriors: Unit[]; kin: Unit[]; caller: Unit | null }): boolean {
    const c = m.caller;
    const w = this.world;
    if (!c) this.callerFlew = false;
    if (!c || c.order === ORDER_CAST || c.vessel || c.board) return !!c;
    const hpPct = Math.trunc((c.hp * 100) / COMBAT.callerHp);
    const danger = this.enemiesNear(c.p, DANGER_CM).filter((u) => isWarrior(u));
    const guards = m.warriors.filter((u) => d2(u.p, c.p) < r2(DANGER_CM)).length;
    const homeV = w.units.villagePos(this.village);
    const bases = this.bases();
    bases.sort((a, b) => d2(a.at, c.p) - d2(b.at, c.p));
    const homeNear = d2(c.p, homeV) < r2(HOME_CM);
    // (Step 152: not while the flight she is to board still waits for her.)
    if (homeNear && !this.flying.size) this.callerFlew = false;
    // Step 152: told to board, on her way to it or across the water: nothing else until they have all landed.
    if (this.callerFlew && this.flying.size) return true;
    // Over the water with a wave she falls back to where it landed (unless Spirit Step can take her home).
    const away = this.callerFlew && !!this.landAt;
    const safe = away ? this.landAt! : bases[0].at;
    const T0 = w.units.spells.tribes[this.village];
    const canStep = !!T0 && T0.charges[SPELL_STEP] > 0 && this.tune.spells.includes(SPELL_STEP) && d2(c.p, homeV) < r2(SPELLS[SPELL_STEP].rangeCm);
    if (away && !this.onWave.size && canStep) {
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_STEP, target: [homeV[0], homeV[1], homeV[2]] });
      this.log.casts[SPELL_STEP]++;
      return true;
    }
    const exposed = danger.length > 0 && guards < danger.length + 1;
    // Step 294: out of reach of her own Fire Mountain's bombs.
    if (this.blast && w.tick < this.blast.until && this.blast.cm === CLEAR_CM && d2(c.p, this.blast.at) < r2(CLEAR_HER_CM)) {
      if (!goes(c)) w.issue({ kind: 'moveUnits', ids: [c.id], target: this.beyond(this.blast.at, c.p, CLEAR_HER_CM + 300) });
      return true;
    }
    if (hpPct < this.tune.careful || exposed) {
      if (d2(c.p, safe) < r2(1500) && d2(c.p, homeV) < r2(1500)) return false; // already home: fight from there
      // Spirit Step home if it is charged and she is far out; else walk.
      const T = w.units.spells.tribes[this.village];
      if (T && T.charges[SPELL_STEP] > 0 && this.tune.spells.includes(SPELL_STEP) && d2(c.p, homeV) < r2(SPELLS[SPELL_STEP].rangeCm) && d2(c.p, homeV) > r2(3000)) {
        w.issue({ kind: 'cast', id: c.id, spell: SPELL_STEP, target: [homeV[0], homeV[1], homeV[2]] });
        this.log.casts[SPELL_STEP]++;
      } else if (!goes(c)) {
        w.issue({ kind: 'moveUnits', ids: [c.id], target: safe });
      }
      this.log.saves++;
      return true;
    }
    // With a wave out: a little behind its middle (on the side of home), never in front.
    const wave = [...this.onWave].map((id) => w.units.byId(id)).filter((u): u is Unit => !!u && u.type === KIN);
    if (wave.length >= 3 && (!this.needFerry() || this.callerFlew)) {
      const mid = this.middle(wave);
      const back = this.waypointFrom(mid, safe, BEHIND_CM);
      if (d2(c.p, back) > r2(800)) {
        this.walkHer(c, back);
        return false; // she may still cast from where she is
      }
    }
    return false;
  }

  /** Step 294: she walks to a place, by the land route when it is far (a straight walk ends at the first cliff or shore). */
  private walkHer(c: Unit, to: V): void {
    const w = this.world;
    let at: V = to;
    if (d2(c.p, to) > r2(ROUTED_CM)) {
      if (w.tick < this.herRouteAt && goes(c)) return;
      const way = this.findRoute(c.p, to);
      // (No such way: the walkers' own long search finds what there is, and takes its time.)
      this.herRouteAt = w.tick + (way.length ? ROUTED_EVERY : ROUTED_EVERY * 4);
      at = way[0] ?? to;
    } else if (goes(c) && d2(c.target, to) < r2(HER_STEP_CM)) return;
    w.issue({ kind: 'moveUnits', ids: [c.id], target: [at[0], at[1], at[2]] });
  }
  private herRouteAt = 0;
  /** Since when a wave that is ready waits for her (-1: none does). */
  private musterAt = -1;

  /** Whether a wave about to leave from `home` still waits for her; she is called there. Gentle never does. */
  private musters(c: Unit | null, home: V): boolean {
    const w = this.world;
    if (!c || this.level === GENTLE || c.vessel || c.board || d2(c.p, home) < r2(MUSTER_CM) || c.hp * 100 < COMBAT.callerHp * this.tune.careful) return false;
    if (this.musterAt < 0) this.musterAt = w.tick;
    if (w.tick - this.musterAt > MUSTER_TICKS) return false;
    if (c.order !== ORDER_CAST) this.walkHer(c, home);
    return true;
  }

  /** Step 211: a Spiritcaller no longer walks home by herself at nightfall, so a rival calls hers in: at night, idle, far
   * out and with no wave to follow. */
  private bringHome(m: { caller: Unit | null }): void {
    const c = m.caller, w = this.world;
    if (!c || c.order !== ORDER_NONE || c.vessel || c.board || c.onTower || this.onWave.size || this.flying.size) return;
    if (!inWindow(w.clock.s, CLOCK.dusk, CLOCK.dawn)) return;
    const home = w.units.villagePos(this.village);
    if (d2(c.p, home) < r2(HOME_CM)) return;
    // (Not from a camp she has just walked out to, with the Call of Kin ready: she calls them first.)
    const T = w.units.spells.tribes[this.village];
    if (T && T.charges[SPELL_CALL] > 0 && [...this.wildMem.values()].some((x) => d2(x.p, c.p) <= r2(WILD_CLOSE_CM + 300))) return;
    w.issue({ kind: 'moveUnits', ids: [c.id], target: [home[0], home[1], home[2]] });
  }

  /** A point `cm` from `from` toward `to` (or `to` if nearer). */
  private waypointFrom(from: V, to: V, cm: number): [number, number, number] {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const L = isqrt(dx * dx + dy * dy + dz * dz);
    const k = Math.min(L, unitsCm(cm));
    return onSphere([from[0] + Math.trunc((dx * k) / Math.max(1, L)), from[1] + Math.trunc((dy * k) / Math.max(1, L)), from[2] + Math.trunc((dz * k) / Math.max(1, L))]);
  }

  // ---------------------------------------------------------------- 7. spells
  /**
   * Step 80: with Call of Kin charged and no wave out, its Spiritcaller walks out to wild men it has seen near home
   * (cast() then calls them once she sees them).
   */
  /**
   * Terrain types P11 (step 89): on a planet with the new terrains, wood can run short near home (the desert and the
   * savanna grow few trees). When its woodpile is nearly empty, a site still wants wood and few trees stand near home, it
   * sends a few idle Kin to chop in the richest grove within reach (the most trees with wood left near one spot), and
   * they stock the woodpile from there. Every WOOD_RULES.everyTicks at most.
   */
  private fetchWood(m: { kin: Unit[] }): void {
    const w = this.world;
    const T = w.terrain;
    if (!(T.desert || T.jungle || T.savanna || T.tundra || T.mire || T.ash)) return;
    if (w.tick - this.woodAt < WOOD_RULES.everyTicks) return;
    const U = w.units;
    if (U.pileFree(this.village) >= WOOD_RULES.pileLow) return;
    if (!this.ownBuildings().some((b) => b.progress < PROGRESS_FULL && b.type !== WOODPILE && b.type !== CIRCLE && U.needOf(b) > 0)) return;
    const W = U.woods;
    const home = U.villagePos(this.village);
    const g = U.graph;
    const hp = g.nearest(home, g.locate(home));
    let near = 0;
    W.forNear(hp, home, unitsCm(WOOD_RULES.nearCm), (t) => {
      if (W.hasWork(t)) near++;
    });
    if (near >= WOOD_RULES.nearTrees) return;
    this.woodAt = w.tick;
    // Every tree with wood within reach, then the one with the most such trees round it (ties: nearer home, then id).
    const trees: number[] = [];
    W.forNear(hp, home, unitsCm(WOOD_RULES.reachCm), (t) => {
      if (W.hasWork(t) && W.room(t)) trees.push(t);
    });
    if (!trees.length) return;
    trees.sort((a, b) => a - b);
    const gr = r2(WOOD_RULES.groveCm);
    let best = -1, bn = -1, bd = 0;
    for (const t of trees) {
      const c = W.pos(t);
      let n = 0;
      for (const o of trees) if (d2(W.pos(o), c) <= gr) n++;
      const d = d2(c, home);
      if (n > bn || (n === bn && d < bd)) {
        best = t;
        bn = n;
        bd = d;
      }
    }
    // Idle Kin first, then Kin on their way to a lone tree for a site (empty-handed): they stock the pile from the grove.
    const idle = m.kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log).sort((a, b) => a.id - b.id);
    const fetching = m.kin.filter((u) => (u.order === ORDER_BUILD || (u.order === ORDER_CHOP && u.self === 1)) && u.tree >= 0 && !u.log).sort((a, b) => a.id - b.id);
    const ids = [...idle.slice(0, Math.max(0, idle.length - KEEP_KIN)), ...fetching].slice(0, WOOD_RULES.choppers).map((u) => u.id);
    if (!ids.length) return;
    w.issue({ kind: 'chop', ids, tree: best });
    this.log.woodTrips = (this.log.woodTrips ?? 0) + 1;
  }
  private woodAt = -1e9;

  private fetchWild(m: { caller: Unit | null }): void {
    const w = this.world, c = m.caller;
    if (!c || c.order === ORDER_CAST || c.vessel || c.board || this.onWave.size) return;
    const T = w.units.spells.tribes[this.village];
    // (Gentle never charges Call of Kin, but uses the one it starts with.)
    if (!T || T.charges[SPELL_CALL] <= 0) return;
    const home = w.units.villagePos(this.village);
    let best: [number, number, number] | null = null, bestD = 0;
    for (const x of this.wildNear(home)) {
      const d = d2(x.p, c.p);
      if (!best || d < bestD) { best = x.p; bestD = d; }
    }
    if (!best || bestD <= r2(WILD_CLOSE_CM + 300)) return;
    if (goes(c)) return;
    w.issue({ kind: 'moveUnits', ids: [c.id], target: this.waypointFrom(best, c.p, WILD_CLOSE_CM) });
  }

  /** Those it remembers that are worth the walk from home: near enough, or a large band. */
  private wildNear(home: V): { p: [number, number, number] }[] {
    const all = [...this.wildMem.values()];
    return all.filter((x) => {
      const far = d2(x.p, home);
      return far <= r2(WILD_TRIP_CM) || (far <= r2(WILD_FAR_CM) && all.filter((o) => d2(o.p, x.p) <= r2(LAND.call.radiusCm)).length >= WILD.midMin);
    });
  }

  /** Step 268: what it knows of the Wanderers is what its people see, as for a player; with none known, one Kin goes looking. */
  private seekWild(m: { kin: Unit[] }): void {
    const w = this.world;
    if (!w.wild.level) return;
    for (const u of this.wanderersSeen(null, 0)) this.wildMem.set(u.id, { p: [u.p[0], u.p[1], u.p[2]], point: u.point, at: w.tick });
    for (const [id, x] of this.wildMem) if (w.tick - x.at > WILD_MEMORY_TICKS || (x.at < w.tick && w.vision.sees(this.tribe, x.point))) this.wildMem.delete(id);
    const T = w.units.spells.tribes[this.village];
    if (!T || (T.charges[SPELL_CALL] <= 0 && !this.tune.spells.includes(SPELL_CALL))) return;
    const idle = (u: Unit): number => (u.order === ORDER_WANDER || u.order === ORDER_NONE ? 0 : 1);
    const free = m.kin.filter((u) => (!idle(u) || u.self === 1) && !u.log && !u.basket && !u.vessel && !u.inside).sort((a, b) => idle(a) - idle(b) || a.id - b.id);
    this.seeker ??= new Seeker(w, this.village);
    this.seeker.step(this.wildNear(w.units.villagePos(this.village)).length > 0, w.units.population[this.village], free);
  }

  /** Wanderers it sees (within r cm of a point, or anywhere). */
  private wanderersSeen(at: V | null, rCm: number): Unit[] {
    const out: Unit[] = [];
    for (const u of this.world.units.list) {
      if (u.state !== ALIVE || u.role !== ROLE_WANDERER || u.point < 0) continue;
      if (at && d2(u.p, at) > r2(rCm)) continue;
      if (!this.world.vision.sees(this.tribe, u.point)) continue;
      out.push(u);
    }
    return out;
  }

  /**
   * Step 16b: every charged spell it knows is weighed against what it sees from where she stands (in her reach), and
   * the one that does the most good is cast. Harmful spells never land where its own people or buildings would be
   * caught (friendly fire is on).
   */
  private cast(m: { warriors: Unit[]; kin: Unit[]; caller: Unit | null }): boolean {
    const c = m.caller;
    const w = this.world;
    if (!c || c.order === ORDER_CAST) return false;
    const T = w.units.spells.tribes[this.village];
    if (!T) return false;
    // Step 279: those listening to one of its Truthsingers are as good as its own: no spell goes at them.
    const near = this.enemiesNear(c.p, 3200), turning = near.filter((u) => w.units.listensTo(u, this.tribe));
    const own = [...m.warriors, ...m.kin, c, ...turning];
    const ownB = this.ownBuildings();
    const ownNear = (at: V, rCm: number): number => {
      const r = r2(rCm + 200);
      return own.filter((u) => d2(u.p, at) < r).length;
    };
    const ownBNear = (at: V, rCm: number): boolean => ownB.some((b) => d2(this.bPos(b), at) < r2(rCm + 600));
    const reach = (s: number): number => SPELLS[s].rangeCm;
    const seen = near.filter((u) => !turning.includes(u));
    const armed = seen.filter((u) => isWarrior(u) || u.type === CALLER);
    const weight = (u: Unit): number => (u.type === CALLER ? 5 : isWarrior(u) ? 2 : 1);
    /** The enemy knot within reach of her worth most for a circle of rCm: its middle (an enemy's place) and its worth. */
    const knot = (s: number, rCm: number, armedOnly: boolean): { at: [number, number, number]; v: number } | null => {
      let best: { at: [number, number, number]; v: number } | null = null;
      const pool = armedOnly ? armed : seen;
      for (const f of pool) {
        if (d2(f.p, c.p) > r2(reach(s))) continue;
        let v = 0;
        for (const o of seen) if (d2(o.p, f.p) < r2(rCm)) v += weight(o);
        if (!best || v > best.v) best = { at: [f.p[0], f.p[1], f.p[2]], v };
      }
      return best;
    };
    const plans: CastPlan[] = [];
    const have = (s: number): boolean => T.charges[s] > 0 && this.tune.spells.includes(s) && w.tick - (this.castAt[s] ?? -1000) > 30;
    const harm = (s: number, rCm: number, min: number, armedOnly = true, bonus = 0, mayHit = 0): void => {
      if (!have(s)) return;
      // Step 158: on ground that makes it stronger it reaches further and does more.
      let k = knot(s, rCm, armedOnly);
      const pct = k ? w.units.strengthAt(s, k.at) : 100;
      if (pct > 100) {
        rCm = Math.trunc((rCm * pct) / 100);
        k = knot(s, rCm, armedOnly);
      }
      // (Step 61: a Stinging Swarm never touches its own tribe, so it may go into a fight.)
      // Step 294: nor do the songs and the sickness; and a great spell may catch a few of its own, when it catches far more of theirs.
      if (!k || k.v < min) return;
      const caught = s === SPELL_SWARM || s === SPELL_TRANCE || s === SPELL_SICK ? 0 : ownNear(k.at, rCm);
      if (caught > mayHit || (caught && k.v < min + caught * 4)) return;
      // Step 29: a Whirlwind runs on about 48 m past its target: not if its own people stand on that way.
      if (s === SPELL_WIND) {
        const dx = k.at[0] - c.p[0], dy = k.at[1] - c.p[1], dz = k.at[2] - c.p[2];
        const l = isqrt(dx * dx + dy * dy + dz * dz) || 1;
        for (const m of pct > 100 ? [1500, 3000, 4500, 6000] : [1500, 3000, 4500]) {
          const step = unitsFromCm(m);
          const p = onSphere([k.at[0] + Math.trunc((dx * step) / l), k.at[1] + Math.trunc((dy * step) / l), k.at[2] + Math.trunc((dz * step) / l)]);
          if (ownNear(p, MAGIC.wind.pullCm + 900) > 0) return;
        }
      }
      plans.push({ spell: s, at: k.at, value: Math.trunc((k.v * 10 * pct) / 100) + bonus - caught * 20 });
    };
    harm(SPELL_BOLT, MAGIC.bolt.radiusCm, 2, true);
    // Step 61: a Stinging Swarm does no damage; it scatters a crowd. Kept to save her when enemies close in on her
    // (scattering raids at home or fights in the field let the enemy's warriors live on: Hard stopped crushing Easy).
    if (seen.filter((u) => d2(u.p, c.p) < r2(800)).length >= 3) harm(SPELL_SWARM, MAGIC.swarm.radiusCm, 3, false);
    harm(SPELL_MIRE, LAND.mire.radiusCm, 6, true, 10);
    harm(SPELL_HOWL, LAND.howl.radiusCm, 6, true);
    // Step 59: Wasting Fever never touches its own tribe; best on a crowd (it spreads), Kin included.
    harm(SPELL_SICK, LAND.sick.radiusCm, 6, false);
    harm(SPELL_EMBERS, LAND.embers.radiusCm, 8, false, 20, 3);
    harm(SPELL_WIND, MAGIC.wind.pullCm + 500, 6, false, 5); // step 29: it draws people in from pullCm
    harm(SPELL_TRANCE, LAND.trance.radiusCm, 6, true, 10);
    harm(SPELL_DRAKE, LAND.drake.knotCm, 8, false, 15, 3);
    // Sky Spear: the enemy Spiritcaller above all, else a lone warrior.
    if (have(SPELL_SPEAR)) {
      const t = armed.filter((u) => d2(u.p, c.p) < r2(reach(SPELL_SPEAR))).sort((a, b) => weight(b) - weight(a) || a.id - b.id)[0];
      // Step 158: in a thunderstorm it jumps on to more. With one on its way the last charge waits for it, but for an enemy Spiritcaller.
      const storm = !!t && (w.units.skyAt(t.p) & SKY_STORM) !== 0;
      const wait = !!t && !storm && t.type !== CALLER && T.charges[SPELL_SPEAR] < 2 && ((w.units.skyAt(t.p, STORM_AHEAD >> 1) | w.units.skyAt(t.p, STORM_AHEAD)) & SKY_STORM) !== 0;
      if (t && !wait && ownNear(t.p, LAND.spear.pickCm) === 0) plans.push({ spell: SPELL_SPEAR, at: [t.p[0], t.p[1], t.p[2]], value: weight(t) * 14 + (storm ? 20 : 0) });
    }
    // Step 165: a Shadow Host between it and a band of armed enemies coming at it: they spend their blows on smoke.
    if (have(SPELL_HOST) && armed.length >= 5) {
      const mid = this.middle(armed), at = onSphere([(mid[0] * 2 + c.p[0]) / 3, (mid[1] * 2 + c.p[1]) / 3, (mid[2] * 2 + c.p[2]) / 3].map(Math.trunc) as V);
      if (d2(at, c.p) < r2(reach(SPELL_HOST))) plans.push({ spell: SPELL_HOST, at, value: armed.length * 7 });
    }
    // Step 167: the Last Gathering, while its warriors clearly outnumber everyone else's put together.
    if (have(SPELL_GATHER) && !(w.units.gathering && w.units.gathering.winner === -1)) {
      const theirs = w.units.list.filter((u) => u.village !== this.village && u.state === ALIVE && !u.phantomT && isWarrior(u)).length;
      if (m.warriors.length >= 12 && m.warriors.length * 10 > theirs * 14) plans.push({ spell: SPELL_GATHER, at: [c.p[0], c.p[1], c.p[2]], value: 90 });
    }
    // Hush on the enemy Spiritcaller in reach.
    if (have(SPELL_HUSH)) {
      const ec = armed.find((u) => u.type === CALLER && d2(u.p, c.p) < r2(reach(SPELL_HUSH)));
      if (ec) plans.push({ spell: SPELL_HUSH, at: [ec.p[0], ec.p[1], ec.p[2]], value: 45 });
    }
    // Earthshake, Falling Star, Fire Mountain, Ember Rain, Sea's Hunger (step 60) on the enemy buildings it sees (and, step 294, whoever is there).
    const escorted = m.warriors.filter((u) => d2(u.p, c.p) < r2(ESCORT_CM)).length >= ESCORT;
    let clear: { at: [number, number, number]; good: number; cm: number } | null = null;
    for (const [s, r0, least] of [[SPELL_QUAKE, LAND.quake.radiusCm, PLACE_LEAST], [SPELL_HUNGER, LAND.hunger.radiusCm + LAND.hunger.beachCm, PLACE_LEAST + 12], [SPELL_STAR, LAND.star.rimOutCm, 18], [SPELL_MOUNTAIN, LAND.mountain.ruinCm, PLACE_LEAST + 4], [SPELL_EMBERS, LAND.embers.radiusCm, PLACE_LEAST]] as const) {
      if (!have(s)) continue;
      const big = s === SPELL_MOUNTAIN;
      // (A Fire Mountain or an Earthshake may rise under an army too.)
      const spots = this.seenBuildings(c.p, reach(s) + (escorted ? ESCORT_WALK_CM : 0)).map((b) => this.bPos(b));
      if (big || s === SPELL_QUAKE) for (const u of armed) if (d2(u.p, c.p) < r2(reach(s)) && d2(u.p, c.p) > r2(big ? 2200 : 800)) spots.push([u.p[0], u.p[1], u.p[2]]);
      for (const at of spots) {
        const pct = w.units.strengthAt(s, at), rCm = Math.trunc((r0 * pct) / 100);
        // (A mountain's lava and bombs reach further than its foot.)
        if (ownBNear(at, big ? rCm + 1700 : rCm)) continue;
        const good = this.placeWorth(at, rCm), caught = ownNear(at, rCm), lost = caught * PLACE_WORTH.own * 2;
        if (good - lost < least) {
          // Worth it but for its own warriors there: they are called back first.
          if (good >= least && (!clear || good > clear.good) && caught === m.warriors.filter((u) => d2(u.p, at) < r2(rCm + 200)).length) clear = { at, good, cm: rCm + 400 };
          continue;
        }
        plans.push({ spell: s, at, value: Math.trunc((good * pct) / 100) - lost + (big ? 60 : 20) });
      }
    }
    if (clear && w.tick - this.clearAt > CLEAR_AGAIN && d2(clear.at, c.p) < r2(3500)) {
      this.clearAt = w.tick;
      this.blast = { at: clear.at, until: w.tick + CLEAR_FIRST, cm: clear.cm };
      this.clearOut(m.warriors, c.p);
    }
    // Help for its own fighters: War Fever, Mending Rain, Spirit Haven, Spirit Ward, Swift Wind.
    const busy = m.warriors.filter((u) => (u.foeU || u.foeB) && d2(u.p, c.p) < r2(2500));
    if (busy.length >= 4) {
      const mid = this.middle(busy);
      const near = (rCm: number): Unit[] => m.warriors.filter((u) => d2(u.p, mid) < r2(rCm));
      if (have(SPELL_FEVER)) plans.push({ spell: SPELL_FEVER, at: mid, value: near(LAND.fever.radiusCm).length * 8 });
      if (have(SPELL_MEND)) {
        const lost = near(LAND.mend.radiusCm).reduce((n, u) => n + Math.max(0, COMBAT.hp[u.role] - u.hp), 0);
        if (lost >= 120) plans.push({ spell: SPELL_MEND, at: mid, value: Math.trunc(lost / 6) });
      }
      if (have(SPELL_HAVEN)) plans.push({ spell: SPELL_HAVEN, at: mid, value: near(LAND.haven.radiusCm).length * 7 });
      if (have(SPELL_WARD) && armed.some((u) => u.role === ROLE_EMBER)) plans.push({ spell: SPELL_WARD, at: mid, value: near(LAND.ward.radiusCm).length * 7 });
    }
    // Step 159: Mist Veil over a wave about to come up against the enemy, so it closes in unseen (its attack ends it).
    if (have(SPELL_VEIL)) {
      const wave = [...this.onWave].map((id) => w.units.byId(id)).filter((u): u is Unit => !!u && u.type === KIN && u.state === ALIVE && !u.foeU && !u.foeB && u.veilT <= w.tick);
      if (wave.length >= VEIL_WAVE) {
        const mid = this.middle(wave), under = wave.filter((u) => d2(u.p, mid) < r2(LAND.veil.radiusCm)).length;
        const ahead = this.enemiesNear(mid, VEIL_AHEAD_CM).filter((u) => isWarrior(u)).length + this.seenBuildings(mid, VEIL_AHEAD_CM).length;
        if (under >= VEIL_WAVE && ahead > 0 && d2(mid, c.p) < r2(reach(SPELL_VEIL))) plans.push({ spell: SPELL_VEIL, at: mid, value: under * 6 });
      }
    }
    if (have(SPELL_SWIFT)) {
      const wave = [...this.onWave].map((id) => w.units.byId(id)).filter((u): u is Unit => !!u && u.type === KIN && u.order === ORDER_AMOVE);
      if (wave.length >= 8 && !armed.length) {
        const mid = this.middle(wave);
        if (d2(mid, c.p) < r2(reach(SPELL_SWIFT))) plans.push({ spell: SPELL_SWIFT, at: mid, value: 30 });
      }
    }
    // Call of Kin: Wanderers in reach join the tribe.
    if (T.charges[SPELL_CALL] > 0) {
      let best: CastPlan | null = null;
      for (const u of this.wanderersSeen(c.p, reach(SPELL_CALL))) {
        const n = this.wanderersSeen(u.p, LAND.call.radiusCm).length;
        if (!best || n * 25 > best.value) best = { spell: SPELL_CALL, at: [u.p[0], u.p[1], u.p[2]], value: n * 25 };
      }
      if (best) plans.push(best);
    }
    if (!plans.length) return false;
    if (this.plan) for (const p of plans) if (this.plan.loves.includes(p.spell)) p.value = Math.trunc((p.value * 13) / 10);
    plans.sort((a, b) => b.value - a.value || a.spell - b.spell);
    const p = plans[0];
    w.issue({ kind: 'cast', id: c.id, spell: p.spell, target: p.at });
    this.log.casts[p.spell]++;
    this.castAt[p.spell] = w.tick;
    if (p.spell === SPELL_MOUNTAIN || p.spell === SPELL_QUAKE) {
      const big = p.spell === SPELL_MOUNTAIN;
      this.blast = { at: p.at, until: w.tick + (big ? CLEAR_TICKS : LAND.quake.ticks), cm: big ? CLEAR_CM : LAND.quake.radiusCm + 400 };
      this.clearOut(m.warriors, c.p);
    }
    return true;
  }

  /** Step 294: where its Fire Mountain is rising, and until when its people keep away. */
  private blast: { at: [number, number, number]; until: number; cm: number } | null = null;
  private clearAt = -CLEAR_AGAIN;

  /** Its warriors within reach of its own Fire Mountain run out of it, towards `to`. */
  private clearOut(us: readonly Unit[], to: V): void {
    const B = this.blast!;
    const ids = us.filter((u) => !u.inside && !u.vessel && d2(u.p, B.at) < r2(B.cm)).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'moveUnits', ids, target: this.beyond(B.at, to, B.cm + 500) });
  }

  /** The point `cm` from `from` on the way to `to`, or past it. */
  private beyond(from: V, to: V, cm: number): [number, number, number] {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], L = Math.max(1, isqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2])), k = unitsCm(cm);
    return onSphere([from[0] + Math.trunc((d[0] * k) / L), from[1] + Math.trunc((d[1] * k) / L), from[2] + Math.trunc((d[2] * k) / L)]);
  }

  /** What a great spell on a place would do to others there (PLACE_WORTH), as far as it sees. */
  private placeWorth(at: V, rCm: number): number {
    const P = PLACE_WORTH;
    let n = 0;
    for (const b of this.seenBuildings(at, rCm)) n += isStore(b.type) ? P.store : b.type >= LODGE_SHIELD && b.type <= TOWER ? P.lodge : P.home;
    for (const u of this.enemiesNear(at, rCm)) n += isWarrior(u) || u.type === CALLER ? P.armed : P.unarmed;
    return n;
  }

  /** Since when it has had a great spell for buildings in hand (-1: it has none). */
  private heldSince = -1;
  /** Whether it has had one long enough to go out and use it. */
  private holdsGreat(): boolean {
    const T = this.world.units.spells.tribes[this.village];
    const has = !!T && [SPELL_MOUNTAIN, SPELL_QUAKE].some((s) => T.charges[s] > 0 && this.tune.spells.includes(s));
    if (!has) this.heldSince = -1;
    else if (this.heldSince < 0) this.heldSince = this.world.tick;
    return has && this.world.tick - this.heldSince >= GREAT_HELD;
  }
}

/** Step 40: of `sides`, the village nearest village `v` (straight line between centres; ties: the lower village). */
export function nearestSide(world: World, v: number, sides: readonly number[]): number {
  const U = world.units;
  const at = U.villagePos(v);
  let best = -1, bestD = 0;
  for (const s of sides) {
    if (s === v) continue;
    const d = d2(U.villagePos(s), at);
    if (best < 0 || d < bestD || (d === bestD && s < best)) { best = s; bestD = d; }
  }
  return best;
}
