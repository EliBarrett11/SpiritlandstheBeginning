/**
 * Step 12a: mana, charging and the four land spells (Land Bridge, Level Ground, Sea's Hunger, Fire Mountain), with the
 * Fire Mountain's lava. Pure rules: integers only, no float trig or square roots, seeded nothing (no randomness at all).
 *
 * Mana (step 208): everyone adds to a tribe's spirit by what they are doing (MANA), Kin at prayer by far the most, and
 * mana grows with its square root: four times the people make twice the mana. It is spent as it comes (step 135): half
 * on the spells switched on for charging, half on the lodges training, equal shares on each side. Each spell has a top
 * charging speed (SpellInfo.pace), so a great spell takes its time whatever is put into it; what it can't take goes to
 * the others, and what nothing can take is lost. Spending a charge casts once.
 *
 * A land spell is a set of grid points, each with a start height, an end height, a delay and a duration: the heights
 * move a little every tick (smoothstep), so the drawn ground morphs instead of popping. Everything that depends on
 * the ground (water, paths, trees, buildings, friendly areas) is told which points changed (SpellHost.groundChanged).
 */
import { isqrt, SPHERE_UNITS } from './cube';
import { MAX_HEIGHT_CM, MIN_HEIGHT_CM } from './terrain';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import type { PointGraph } from './units';
import { chargeRates } from './spellNature';

export const SPELL_BRIDGE = 0;
export const SPELL_LEVEL = 1;
export const SPELL_HUNGER = 2;
export const SPELL_MOUNTAIN = 3;
/** Step 14e: the ground shakes and cracks (wrecks buildings, knocks people down, uproots trees). */
export const SPELL_QUAKE = 4;
/** Step 14e: a patch of sucking mud; each grid point of it swallows the first one to step on it. */
export const SPELL_MIRE = 5;
/** Step 15c: Spirit Bolt (a bolt of spirit fire), Stinging Swarm (insects that fly about 25 s), Whirlwind (travels on 12 s). */
export const SPELL_BOLT = 6;
export const SPELL_SWARM = 7;
export const SPELL_WIND = 8;
/** Spell book batch 1: a line of raised earth for 60 s. */
export const SPELL_WALL = 9;
/** Spell book batch 1: a wave throws people back, then shallow water stands on the low ground for 45 s. */
export const SPELL_TIDE = 10;
/** Spell book batch 1: young forest springs up. */
export const SPELL_WILD = 11;
/** Spell book batch 1: a rock falls from the sky: crater, wrecked buildings, people thrown. */
export const SPELL_STAR = 12;
/** Spell book batch 2, blessings: War Fever, Spirit Ward, Mist Veil, Swift Wind, Mending Rain, Spirit Haven, Hush. */
export const SPELL_FEVER = 13;
export const SPELL_WARD = 14;
export const SPELL_VEIL = 15;
export const SPELL_SWIFT = 16;
export const SPELL_MEND = 17;
export const SPELL_HAVEN = 18;
export const SPELL_HUSH = 19;
/** Spell book batch 3, strikes: Sky Spear, Ember Rain, Wasting Fever, Dread Howl. */
export const SPELL_SPEAR = 20;
export const SPELL_EMBERS = 21;
export const SPELL_SICK = 22;
export const SPELL_HOWL = 23;
/** Spell book batch 4, mind: Call of Kin, Trance Song, Mirror Spirit, Soul Bind, Shadow Host. */
export const SPELL_CALL = 24;
export const SPELL_TRANCE = 25;
export const SPELL_MIRROR = 26;
export const SPELL_BIND = 27;
export const SPELL_HOST = 28;
/** Spell book batch 5, travel: Spirit Step, Spirit Gate, Feather Walk, Night Drake. */
export const SPELL_STEP = 29;
export const SPELL_GATE = 30;
export const SPELL_FEATHER = 31;
export const SPELL_DRAKE = 32;
/** Spell book batch 6, the great spells: Last Gathering, Swallowed Sun. */
export const SPELL_GATHER = 33;
export const SPELL_SUN = 34;
export const SPELL_COUNT = 35;

/**
 * Spell book: the pages of the spell bar (each at most 6 spells, keys Q W E R T Y on the open page).
 */
export const SPELL_PAGES = ['Shape the land', "Earth's wrath", 'Strike', 'Curse', 'Mind', 'War', 'Travel and great'] as const;

/**
 * The tuning table. Step 282 (Elliott: several spells charge together, two volcanoes and regular others in a match): what
 * most cost was halved (Fire Mountain, Night Drake a little more; the Last Gathering not), and `pace` kept, so one spell
 * alone comes no sooner than its top speed lets it. Costs in mana per charge; ranges in cm from the Spiritcaller; cast times in ticks. `page` is the
 * spell bar page, `ready` false keeps a spell out of the bar and refuses its cast (a place kept for later), `icon` its
 * place in the U2 icon atlas (-1: none yet, a drawn mark `mark` stands in), `effect` the tooltip line.
 */
export interface SpellInfo {
  readonly name: string;
  readonly cost: number;
  /** Step 208: its top charging speed: the fewest seconds a charge takes, however much mana there is. */
  readonly pace: number;
  readonly max: number;
  readonly rangeCm: number;
  readonly castTicks: number;
  readonly big: boolean;
  readonly page: number;
  readonly ready: boolean;
  readonly icon: number;
  readonly mark: string;
  readonly effect: string;
}
export const SPELLS: readonly SpellInfo[] = [
  { name: 'Rising Path', cost: 180, pace: 60, max: 4, rangeCm: 6000, castTicks: 15, big: false, page: 0, ready: true, icon: 0, mark: '',
    effect: 'Raises a walkable path about 5 m wide from her feet to the target, up to 60 m: a smooth ramp up or down between the two, standing just above the water where it crosses the sea, its sides banked into the land. Joins islands; anyone can walk it, enemies too.' },
  { name: 'Level Ground', cost: 120, pace: 45, max: 4, rangeCm: 2500, castTicks: 12, big: false, page: 0, ready: true, icon: 1, mark: '',
    effect: 'The ground 16 m across flows gently to its average height over 4 s, its edge blending into the land: good building land. People, trees and buildings ride with it unharmed (a building tilted on the way takes a little damage). It smooths Earthshake scars too, but never its deep rifts.' },
  { name: "Sea's Hunger", cost: 800, pace: 180, max: 2, rangeCm: 2500, castTicks: 14, big: true, page: 0, ready: true, icon: 2, mark: '',
    effect: 'The land 20 m across tears at its rim and sinks under the sea over about 4 s, from the middle out: deep water in the middle, a shallow wading rim, a beach at the edge; inland it leaves a lake. Buildings on it sink and are wrecked, trees topple in, and anyone left in the deep water drowns. For good; friend or foe.' },
  { name: 'Fire Mountain', cost: 3200, pace: 600, max: 1, rangeCm: 3000, castTicks: 25, big: true, page: 1, ready: true, icon: 3, mark: '',
    effect: 'The ground bucks (people near stumble and slow), then heaves up into a volcano 40 m across, flinging and badly hurting everyone on it and wrecking its buildings. It erupts for 20 s: lava pours down every side, killing anyone it touches and burning what it reaches, and lava bombs crash down far around, some of them right on your enemies. It cools to black rock.' },
  { name: 'Earthshake', cost: 1500, pace: 300, max: 2, rangeCm: 3000, castTicks: 15, big: true, page: 1, ready: true, icon: 7, mark: '',
    effect: 'The ground quakes for 8 s, 20 m across: people are thrown off their feet again and again and drop what they carry, those at the middle are hurt, buildings take heavy damage and trees topple. Deep jagged rifts tear open at the middle and split any building there for good; the land is left rough and broken.' },
  { name: 'Sinking Mire', cost: 500, pace: 120, max: 3, rangeCm: 2500, castTicks: 15, big: false, page: 1, ready: true, icon: 8, mark: '',
    effect: 'A patch of sucking mud about 14 m across, for 3 minutes. Anyone who steps on it is swallowed, and that bit of mud is spent. Friend or foe.' },
  { name: 'Spirit Bolt', cost: 90, pace: 30, max: 4, rangeCm: 2800, castTicks: 2, big: false, page: 2, ready: true, icon: 4, mark: '',
    effect: 'Three bolts of spirit fire leap from her hand, weave round each other and crash down together: a Kin hit square dies, everyone near is flung high through the air (a Kin up to 12 m, a Shieldbearer about 7), buildings are scorched.' },
  { name: 'Stinging Swarm', cost: 350, pace: 90, max: 3, rangeCm: 2500, castTicks: 16, big: false, page: 3, ready: true, icon: 5, mark: '',
    effect: 'A swarm of stinging insects 9 m across flies about for 25 s, darting after crowds of your enemies (never more than 25 m from where it landed). Every enemy it passes through drops what they are doing and runs off in a panic, each a random way, for 6 s: large groups scatter in all directions. No damage; buildings are untouched and your own tribe is never touched.' },
  { name: 'Whirlwind', cost: 600, pace: 150, max: 2, rangeCm: 3000, castTicks: 12, big: true, page: 2, ready: true, icon: 6, mark: '',
    effect: 'A tornado forms at the target and wanders on the way it was cast for 16 s (about 48 m), weakening as it goes: people near it are drawn in, anyone it reaches is lifted and flung 8 to 15 m (a Kin usually dies, a Shieldbearer is badly hurt; deep water drowns, cliffs hurt more), trees are torn out and buildings it passes are wrecked. Friendly fire is on.' },
  { name: 'Wall of Earth', cost: 300, pace: 90, max: 3, rangeCm: 2500, castTicks: 15, big: false, page: 0, ready: true, icon: -1, mark: '▬',
    effect: 'A wall of earth about 20 m long and 3 m tall rises across the line from her to the target. No one can cross it; it sinks back after 60 s.' },
  { name: 'Rushing Tide', cost: 650, pace: 150, max: 2, rangeCm: 2500, castTicks: 30, big: true, page: 0, ready: true, icon: -1, mark: '≈',
    effect: 'A wave bursts out from the target and throws people back, then shallow water stands on the low ground about 16 m across for 45 s: people wade at half speed and stop working, and buildings in it are slowly damaged.' },
  { name: 'Wildwood', cost: 400, pace: 120, max: 2, rangeCm: 2500, castTicks: 30, big: true, page: 0, ready: true, icon: -1, mark: '♣',
    effect: 'Dense young forest springs up about 15 m across: it blocks building plots and walking until it is felled (and it is wood).' },
  { name: 'Falling Star', cost: 2000, pace: 330, max: 1, rangeCm: 3000, castTicks: 30, big: true, page: 1, ready: true, icon: -1, mark: '✶',
    effect: 'A burning rock falls from the sky 2 s after the cast: a crater about 12 m across, buildings in it wrecked and those near badly damaged, people thrown and killed near the middle.' },
  { name: 'War Fever', cost: 400, pace: 100, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 5, ready: true, icon: -1, mark: '⚔',
    effect: 'A war cry rolls out over 16 m: your people in it hit 50% harder and 30% faster for 30 s, and no enemy Truthsinger can sway them.' },
  { name: 'Spirit Ward', cost: 500, pace: 120, max: 2, rangeCm: 2500, castTicks: 9, big: false, page: 5, ready: true, icon: -1, mark: '◯',
    effect: 'Up to 10 of your people within 5 m of the target (not the Spiritcaller) are warded for 30 s: half damage from weapons and fireballs, no spell can throw them, and enemy chants cannot sway them.' },
  { name: 'Mist Veil', cost: 300, pace: 75, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 5, ready: true, icon: -1, mark: '☁',
    effect: 'Mist rolls out over 12 m and closes round your people in it (not the Spiritcaller): enemies cannot see or attack them for 30 s, or until they attack or set a fire. Move them and they slip past unseen; attack-move and they strike from hiding. Spells still hit them, and an enemy Truthsinger senses them close by.' },
  { name: 'Swift Wind', cost: 225, pace: 60, max: 3, rangeCm: 2500, castTicks: 10, big: false, page: 5, ready: true, icon: -1, mark: '»',
    effect: 'Your people within 8 m of the target move 60% faster for 30 s.' },
  { name: 'Mending Rain', cost: 400, pace: 100, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 5, ready: true, icon: -1, mark: '✚',
    effect: 'A soft rain 20 m across for 5 s: your people in it heal to full.' },
  { name: 'Spirit Haven', cost: 650, pace: 150, max: 1, rangeCm: 2500, castTicks: 30, big: true, page: 5, ready: true, icon: -1, mark: '⌂',
    effect: 'A zone 15 m across for 45 s where your people and buildings take half damage.' },
  { name: 'Hush', cost: 650, pace: 150, max: 1, rangeCm: 3000, castTicks: 15, big: false, page: 3, ready: true, icon: -1, mark: '∅',
    effect: 'For 30 s no enemy Spiritcaller can cast while standing inside a circle 15 m across.' },
  { name: 'Sky Spear', cost: 450, pace: 120, max: 3, rangeCm: 3000, castTicks: 6, big: false, page: 2, ready: true, icon: -1, mark: 'ϟ',
    effect: 'Lightning from a storm knot she calls down strikes the person nearest the target (killing anyone but a Spiritcaller, who is left close to dead) and jumps on to up to three people near, hurting and stunning them; with no one there it badly damages and burns a building, or sets a tree alight.' },
  { name: 'Ember Rain', cost: 1600, pace: 300, max: 1, rangeCm: 3000, castTicks: 10, big: true, page: 2, ready: true, icon: -1, mark: '☄',
    effect: 'Fire rains on a circle 24 m across (three Huts close together) for 9 s: everyone in it catches fire and runs in a blind panic, still burning for 2 or 3 s after they get out (a Kin dies in about 3 s, a Shieldbearer in about 6); big clumps of fire blast people off their feet; buildings and trees in it burn.' },
  { name: 'Wasting Fever', cost: 600, pace: 140, max: 2, rangeCm: 2500, castTicks: 18, big: false, page: 3, ready: true, icon: -1, mark: '☣',
    effect: 'She blows a sickly cloud 10 m across onto the target; it hangs there 5 s. Anyone caught falls sick for about 40 s (never your own tribe): they cough, walk slower, lose health (the weakest Kin can die) and cannot work or train. It spreads to their people standing close, weaker with each catch, so it fades out. A Campfire or praying at the Spirit Circle speeds recovery, and the recovered cannot catch it again for a while.' },
  { name: 'Dread Howl', cost: 500, pace: 120, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 3, ready: true, icon: -1, mark: '☠',
    effect: 'Enemies within 10 m panic and run for 12 s, dropping what they were doing; each can pass the panic once to one of their own beside them.' },
  { name: 'Call of Kin', cost: 225, pace: 60, max: 3, rangeCm: 6000, castTicks: 12, big: false, page: 4, ready: true, icon: -1, mark: '☼',
    effect: 'A slow golden spirit orb drifts out to the target, up to 60 m away, and blooms into a wave of light 20 m across: every grey Wanderer it touches kneels, takes your colours, bows and walks to her side. Only Wanderers: it never touches enemy people or buildings.' },
  { name: 'Trance Song', cost: 800, pace: 180, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 4, ready: true, icon: -1, mark: '♫',
    effect: 'A song rolls out over 12 m: every enemy in it (never a Spiritcaller) sways, takes your colours and turns on their own side for 30 s, then goes back. They choose whom to fight: neither you nor their own tribe can order them.' },
  { name: 'Mirror Spirit', cost: 300, pace: 75, max: 2, rangeCm: 2500, castTicks: 10, big: false, page: 4, ready: true, icon: -1, mark: '⚇',
    effect: 'A phantom copy of your Spiritcaller appears at the target for 40 s. Send it where you like; enemies take it for her; one hit and it is gone. It cannot cast.' },
  { name: 'Soul Bind', cost: 1000, pace: 210, max: 1, rangeCm: 2000, castTicks: 30, big: true, page: 4, ready: true, icon: -1, mark: '∞',
    effect: 'The enemy person nearest the target (within 4 m, never a Spiritcaller) joins your tribe for good.' },
  { name: 'Shadow Host', cost: 1000, pace: 210, max: 1, rangeCm: 2500, castTicks: 30, big: true, page: 4, ready: true, icon: -1, mark: '♞',
    effect: 'Eight shadow warriors (5 Shieldbearers, 3 Emberthrowers) rise from the ground at the target for 40 s under your orders. Enemies see real warriors and fight them, but they do no harm: one hit and each is smoke.' },
  { name: 'Spirit Step', cost: 600, pace: 140, max: 2, rangeCm: 8000, castTicks: 20, big: false, page: 6, ready: true, icon: -1, mark: '⇝',
    effect: 'She and your people within 6 m of her turn to light and appear at the target, up to 80 m away: over water, over cliffs, out of a lost fight.' },
  { name: 'Spirit Gate', cost: 800, pace: 180, max: 1, rangeCm: 6000, castTicks: 30, big: true, page: 6, ready: true, icon: -1, mark: '◎',
    effect: 'Two linked rings for 60 s, one at her feet and one at the target (up to 60 m): any of yours who steps into one comes out of the other.' },
  { name: 'Feather Walk', cost: 400, pace: 100, max: 2, rangeCm: 2500, castTicks: 15, big: false, page: 6, ready: true, icon: -1, mark: '❦',
    effect: 'Your people within 8 m of the target float just above the ground for 30 s: they walk straight over water and cliffs. Over deep water when it ends, they drown.' },
  { name: 'Night Drake', cost: 2800, pace: 480, max: 1, rangeCm: 3000, castTicks: 30, big: true, page: 6, ready: true, icon: -1, mark: '🜲',
    effect: 'A great dragon of shadow comes out of the sky and hunts enemy people all round the planet for 3 and a half minutes. It snatches them up and eats them, or breathes fire along the ground over a group (your own people burn too). They run, but it is faster. It never eats a Spiritcaller, and people indoors, on a Watch Tower or under a Mist Veil are safe from its jaws. About 40 fireballs or 4 Sky Spears bring it down.' },
  { name: 'Last Gathering', cost: 20000, pace: 1200, max: 1, rangeCm: 100000, castTicks: 50, big: true, page: 6, ready: true, icon: -1, mark: '⨀',
    effect: "Everyone of every tribe is torn away into a ring of standing stones between the villages, and nobody leaves it. The last tribe standing wins the match." },
  { name: 'Swallowed Sun', cost: 14000, pace: 900, max: 1, rangeCm: 100000, castTicks: 50, big: true, page: 6, ready: true, icon: -1, mark: '◐',
    effect: 'The sun goes dark for 60 s: every other tribe sees half as far and earns half the mana.' },
];
export const SPELL_NAMES: readonly string[] = SPELLS.map((s) => s.name);
/** Step 15c: Spirit Bolt, Stinging Swarm and Whirlwind are cast by the units' rules (magic); every other spell lands
 * through Spells.land (the ground, blessings, strikes, mind, travel, great). */
export const isLandSpell = (s: number): boolean => s !== SPELL_BOLT && s !== SPELL_SWARM && s !== SPELL_WIND;

/**
 * Step 15c: the three spells that act on people. Lengths in cm, times in ticks, damage in health points (a Kin has
 * COMBAT.hp[0]).
 *  - bolt: flies at speedCm a tick; where it lands everyone within radiusCm takes dmg (less towards the edge: a Kin
 *    hit square dies) and is flung high up to throwCm away, less the stronger they are (throwCm x (a Kin's health + throwEven) /
 *    (theirs + throwEven): at the middle a Kin 12 m, an Emberthrower 10, a Shieldbearer 7, a Spiritcaller 4);
 *    buildings within reach take buildingDmg. Step 152: it follows an enemy within lockCm of where it was aimed.
 *  - swarm (step 61, Elliott's rules): a swarm radiusCm round flies about for `ticks` at speedCm a tick: every
 *    seekEvery ticks it heads for the thickest knot of her enemies within seekCm (none: a seeded spot to wander to),
 *    never more than roamCm from where it landed. Every `every` ticks each of her enemies in it that isn't already
 *    panicking drops what it does and carries and runs a random way (fleeCm on) for panicTicks; warriors break off.
 *    No damage. An enemy Spiritcaller keeps her head. Her own tribe is never touched.
 *  - wind (step 29): forms at the target for formTicks (nothing happens yet), then travels on (away from her) speedCm a tick for `ticks`, wobbling up to
 *    40 degrees either way of the cast's line (never more than strayCm aside), weakening to fadeTo per mille (its reach
 *    shrinks to about half). People within pullCm are drawn in pullStepCm a tick; anyone within radiusCm is lifted and
 *    flung throwMinCm..throwMaxCm a random way (flyTicks in the air) and takes landDmgPerM a metre thrown on landing;
 *    trees within treeCm are torn out; buildings within buildingReachCm take buildingDmg every buildingEvery ticks.
 */
export const MAGIC = {
  bolt: { lockCm: 150, speedCm: 450, radiusCm: 320, dmg: 66, throwCm: 1200, throwEven: 70, buildingDmg: 35 },
  // (Step 152: leapCm: how far people in a canoe or a balloon leap out of it.)
  swarm: { leapCm: 250, radiusCm: 450, ticks: 250, every: 2, speedCm: 25, seekCm: 1500, seekEvery: 10, knotCm: 400, roamCm: 2500, panicTicks: 60, fleeCm: 500 },
  /** Step 29 (Elliott: it travels a fair way, weakening, generally the way it was cast, never back or far aside). */
  wind: { formTicks: 10, radiusCm: 200, treeCm: 450, pullCm: 650, pullStepCm: 22, ticks: 170, speedCm: 30, fadeTo: 300, turnEvery: 6, strayCm: 900, throwMinCm: 800, throwMaxCm: 1500, flyTicks: 16, landDmgPerM: 7, buildingEvery: 5, buildingReachCm: 300, buildingDmg: 170 },
} as const;

/**
 * Step 208 (Elliott: "the most destructive spells ... feel properly earned"): a tribe's spirit is the sum of what its people
 * give (hundredths; a Kin living an ordinary day gives 100, one at prayer many times that; step 247: whoever lives in a home
 * a Campfire lights gives up to 100 more, by how full the fire is), and its mana a minute is
 * the Spiritcaller's own plus rootMilli times the spirit's square root. So prayer makes most of it, and four times the
 * people make twice the mana.
 */
export const MANA = {
  /** The Spiritcaller's own (milli-mana a minute), while she lives. */
  callerMilli: 80_000,
  /** Step 280: each Spirit Spring a tribe holds (milli-mana a minute): the same for every tribe, so worth most to a small one. */
  springMilli: 120_000,
  /** Milli-mana a minute for each whole step of the root of spirit (100 Kin living an ordinary day: ten steps). */
  rootMilli: 48_000,
  /** A Kin at prayer at a Spirit Circle. */
  pray: 2000,
  /** A Kin with a home, at work or resting; one with no home gives half (at prayer too). */
  busy: 100,
  /** A warrior on the move. */
  warMove: 35,
  /** Anyone idle: a Kin with nothing to do, a warrior standing. */
  idle: 25,
  /** What a tribe starts with, once: it goes to the first spells or lodges that ask for mana, as fast as they can take it. */
  startMilli: 300_000,
  /** Step 278: the great spells start charging this far into the match (5 minutes), for every tribe alike: saving for one
   * alone, the first comes at about minute 10. */
  greatFromTick: 3000,
  /** Elliott: idle Kin pray by themselves, by day: of every 100 people so many, and at least this many. */
  prayPct: 20,
  leastPrayers: 2,
  /** With no more Kin than this nobody is called to prayer. */
  leaveKin: 6,
} as const;

/** Step 208: the great spells: a Watcher Head gives greatPct per cent of one's mana, not a charge of it. */
export const isGreat = (s: number): boolean => SPELLS[s].cost >= GREAT_COST;
const GREAT_COST = 1500;
export const GREAT_PCT = 25;
/** The mana a Watcher Head's gift of a spell is worth. */
export const giftMana = (s: number): number => (isGreat(s) ? Math.trunc((SPELLS[s].cost * GREAT_PCT) / 100) : SPELLS[s].cost);

/** Step 135: who makes a tribe's mana (counted once a second). */
export interface ManaCounts {
  caller: number;
  /** Step 208: Kin kneeling at the Spirit Circle. */
  praying: number;
  /** Kin at work, resting in Huts, and neither. */
  working: number;
  resting: number;
  idle: number;
  /** Step 196: Kin at work who have no home (half as much). */
  homeless: number;
  /** Step 247: what people give for the light of the homes they live in, summed (100 each at a full fire). */
  light: number;
  /** Warriors on the move, and standing. */
  warMoving: number;
  warIdle: number;
  /** Step 280: Spirit Springs it holds. */
  springs?: number;
}
/** Step 135: a lodge with a Kin training inside: the milli-mana it still wants, and the most it can take in a tick. */
export interface ManaTaker {
  readonly need: number;
  readonly most: number;
  give(milli: number): void;
}

/**
 * Step 135: shares `amount` equally between takers that want at most wants[k]; what one can't take goes to the others.
 * Returns what each gets (integers; the remainder to the first ones). Their sum is `amount`, or all the wants.
 */
export function shareOut(amount: number, wants: readonly number[]): number[] {
  const got = wants.map(() => 0);
  let left = amount;
  for (;;) {
    const open: number[] = [];
    for (let k = 0; k < wants.length; k++) if (got[k] < wants[k]) open.push(k);
    if (!open.length || left <= 0) return got;
    const share = Math.trunc(left / open.length);
    let rem = left - share * open.length;
    for (const k of open) {
      const g = Math.min(wants[k] - got[k], share + (rem > 0 ? 1 : 0));
      if (rem > 0) rem--;
      got[k] += g;
      left -= g;
    }
  }
}

/** The land spells' shapes (cm) and times (ticks). */
export const LAND = {
  /** Step 54 (Elliott): from a Watch Tower (and step 55: a balloon) her spells reach half as far again (%). */
  perchRangePct: 150,
  /** Step 48, Rising Path (Elliott: reach far enough to join nearby islands, a smooth ramp up or down from her to the
   * target): a straight ramp between the ground at her feet and at the target (never below minCm where it crosses
   * water). Step 168 (Elliott: wider, with sharp edges instead of round ones; 7.5 m after trying 10): its top is level right out
   * to halfWidthCm each side of the line (7.5 m across; it was 5), then the sides drop steeply (slopeCmPerM, at most
   * skirtCm out); the ends are square and run out gently (endCmPerM over endCm). The rules' grid is 3 m, so its top is
   * marginCm wider: all of the drawn top is dry, safe ground. The drawn edge is exact (HeightField, terrainMath.ts).
   * It rolls out from her end (each point eachTicks; all done by riseTicks). */
  bridge: { halfWidthCm: 375, marginCm: 100, skirtCm: 400, minCm: 120, slopeCmPerM: 250, endCm: 400, endCmPerM: 45, riseTicks: 50, eachTicks: 15 },
  /** Step 47, Level Ground: a disc radiusCm across flows to the average height of its middle (rift points kept), the
   * edge blending out over edgeCm; it rolls out from the middle in waves (each point eachTicks; all done by ticks).
   * Buildings ride with the ground; one whose plot was tilted more than tiltCm on the way takes tiltDmg (hit points; a Hut has 600). */
  level: { radiusCm: 550, edgeCm: 250, ticks: 40, eachTicks: 18, tiltCm: 40, tiltDmg: 90 },
  /** Step 60 (Elliott OK'd the design): sinks over about 4 s, from the middle out. */
  hunger: { radiusCm: 1000, coreCm: 400, beachCm: 400, deepCm: -700, rimCm: -120, beachTopCm: 40, ticks: 40, eachTicks: 16 },
  /** Step 31: rises in `ticks`; at heaveTick everyone on it is thrown off (throwMin-Max cm, more near the middle) and
   * hurt (heavePct of their health at the foot, twice that in the middle), buildings within ruinCm are wrecked outright and its trees torn out.
   * Step 136 (too easy to dodge): from the start of the cast until it stops erupting everyone within slowCm moves at
   * slowPct; the heave flings them high but not clear of the slopes, and they lie there downTicks. */
  mountain: { radiusCm: 2000, heightCm: 2100, craterCm: 450, craterDepthCm: 500, ticks: 30, heaveTick: 8, heavePct: 35, throwMinCm: 400, throwMaxCm: 900, downTicks: 20, ruinCm: 1800, slowCm: 2500, slowPct: 75 },
  /** Lava: volume (cm, summed over the cells it fills), what each cell keeps, how often it flows (ticks), how long
   * the crater pours (ticks), how hot a new cell is (1 heat a tick of cooling: about 2 minutes) and how soon after
   * its last inflow a cell starts to cool. */
  // Step 31: it pours from up to `sources` points round the rim at once (every side), for 20 s; cools in about a minute.
  // Lava bombs: every bombEvery ticks while it pours, one lands bombMin-Max cm from the middle (bombFly ticks in the
  // air), bombDmg to people within bombHitCm (thrown), buildings and trees within bombFireCm hurt and set burning.
  lava: { volumeCm: 16000, keepCm: 60, flowEvery: 6, pourTicks: 200, heat: 600, coolAfter: 30, fleeCm: 1000, burnCm: 250, sources: 8,
    bombEvery: 3, bombMinCm: 2200, bombMaxCm: 4600, bombFly: 14, bombDmg: 140, bombHitCm: 300, bombFireCm: 400, bombHurt: 250, bombKnockCm: 500,
    // Step 136: every bombAimEvery-th bomb comes down on one of her enemies within bombAimCm (where they will be).
    bombAimEvery: 12, bombAimCm: 3500 },
  /** Step 14e, Earthshake: the shaken disc (cm), how far each point is thrown up or down at most (cm), how long the
   * whole quake runs and each point takes (ticks), and how far out people are knocked down (cm). Each point's rise or
   * fall is a fixed hash of its id and the cast (no randomness), smaller towards the edge, rippling out from the middle. */
  // Step 32 (Elliott): 8 s over a 20 m circle in waves (every waveTicks everyone standing in it is thrown down again;
  // within centreCm they lose centrePct of their health a wave); buildings take buildDmg a wave at the middle, falling
  // to buildEdgeDmg at the edge; a tree topples at each wave with treePct% chance. At riftTick deep jagged rifts tear
  // open from the middle (riftArms arms, riftLenCm long, riftDepthCm deep, their lips raised lipCm): for good. Any
  // building with its middle within coreCm of the middle, or within riftCm of a rift point, is split and destroyed;
  // anyone standing on a rift falls in (fallPct of their health).
  // Step 176: downTicks between waves; after the last wave they lie as long as after any knock-down.
  quake: { radiusCm: 1000, ampCm: 140, ticks: 80, eachTicks: 14, knockCm: 1000, waveTicks: 15, centreCm: 400, centrePct: 8,
    buildDmg: 150, buildEdgeDmg: 30, treePct: 18, riftTick: 30, riftArms: 3, riftLenCm: 950, riftStepCm: 140, riftDepthCm: 420,
    lipCm: 70, coreCm: 500, riftCm: 250, fallPct: 45, downTicks: 11 },
  /** Step 14e, Sinking Mire; 16b (Elliott): a small square patch about a building's size: `half` grid steps each side
   * of the middle point (3 x 3 points, about 6-9 m across; radiusCm is its rough reach, for aiming rings and the AI).
   * The ground sinks a little (cm) over `ticks`; the mud swallows whoever stands on it, and the whole patch dissolves
   * once it has swallowed `swallow` people or after lastTicks (60 s). */
  mire: { radiusCm: 450, half: 1, sinkCm: 35, ticks: 20, lastTicks: 600, swallow: 10 },
  /** Spell book, Wall of Earth: a line across her line of sight at the target (cm), its crest above the ground (cm),
   * the ends' taper (cm), how long it takes to rise from the middle out and each point (ticks), how long it stands
   * (60 s), how long it takes to sink, and how far people standing on it are pushed off (cm). */
  wall: { lengthCm: 2000, coreCm: 230, heightCm: 320, taperCm: 250, riseTicks: 15, eachTicks: 10, lastTicks: 600, sinkTicks: 30, shoveCm: 400 },
  /** Spell book, Rushing Tide: the wave throws people within waveCm (cm) up to throwCm away; then water stands riseCm
   * above the target's ground on every lower point within radiusCm, for lastTicks (45 s); buildings in it lose
   * hurtEvery-tick health steps (HEALTH_FULL is 1000) of hurt each. */
  tide: { radiusCm: 1600, waveCm: 900, throwCm: 600, riseCm: 110, lastTicks: 450, hurtEvery: 10, hurt: 4 },
  /** Spell book, Wildwood: young trees within radiusCm (cm), up to perPoint a grid point and `most` a cast, at least
   * gapCm from any trunk or body, not on ground steeper than steepCmPerM; their size (age, 0..255) in a young range. */
  wild: { radiusCm: 750, perPoint: 2, most: 60, gapCm: 30, steepCmPerM: 70, sizeMin: 35, sizeMax: 80 },
  /** Spell book, Falling Star: it lands delayTicks after the cast (2 s); a crater (radius, depth, rim height, rim's
   * outer edge, cm; it forms over ticks); people within killCm die, within throwCm are thrown; buildings within
   * hurtCm take up to hurtNear health (their type's points, COMBAT.buildingHp) at the middle down to hurtFar at the
   * edge, and catch fire within fireCm. */
  star: { delayTicks: 20, radiusCm: 600, depthCm: 260, rimCm: 90, rimOutCm: 900, ticks: 6, killCm: 450, throwCm: 1400, hurtCm: 1400, hurtNear: 400, hurtFar: 60, fireCm: 1000 },
  /** Spell book batch 2, blessings: each a circle (radius, cm) round the target lasting ticks. People-blessings (War
   * Fever, Mist Veil, Swift Wind) stay on the people who were inside when it landed; the rest are zones. War Fever's
   * blows do dmgPct of their damage and come every ratePct of the time; Swift Wind's speed is speedPct; Mending Rain
   * heals everyone of yours in it to full over its time; Spirit Haven halves damage (keepPct). */
  fever: { radiusCm: 800, ticks: 300, dmgPct: 150, ratePct: 77 },
  /** Step 30: Spirit Ward: up to `max` of her people nearest the target within radius (not her) carry a ward for
   * `ticks`: weapons and fireballs do keepPct; no spell knockback or throw; deaf to an enemy chant. The ring on the
   * ground lasts ringTicks. */
  ward: { radiusCm: 500, ticks: 300, max: 10, keepPct: 50, ringTicks: 20 },
  /** Step 159, Mist Veil: everyone of hers in it (not her) is unseen (Units.hiddenFrom) for `ticks`, or until they attack,
   * set a fire or are caught by a Truthsinger's chant. The mist hangs on the spot for bankTicks (a look only). */
  veil: { radiusCm: 600, ticks: 300, bankTicks: 40 },
  swift: { radiusCm: 800, ticks: 300, speedPct: 160 },
  mend: { radiusCm: 1000, ticks: 50 },
  haven: { radiusCm: 750, ticks: 450, keepPct: 50 },
  hush: { radiusCm: 750, ticks: 300 },
  /** Spell book batch 3. Sky Spear (Elliott 2026-12-17): the person nearest the target within pickCm takes dmg (kills
   * anyone but a Spiritcaller, who is left close to dead) and is knocked flat; the lightning jumps on to up to
   * chainN more people within chainCm of it (friend or foe, not her), each taking chainDmg and knocked down
   * twitching; with no one there the nearest building within its reach + pickCm loses hurtPct per cent of its
   * health and burns, else the nearest tree within pickCm burns and falls.
   * Ember Rain (step 50: 9 s, Elliott): stones land every everyTicks for lastTicks over radiusCm, falling fallTicks; each does dmg to people
   * within hitCm (thrown knockCm), and hurt points to buildings it hits, which burn. Dread Howl: enemies within radiusCm flee for ticks; each passes it once to one of theirs within passCm. */
  spear: { pickCm: 400, dmg: 270, chainN: 3, chainCm: 600, chainDmg: 75, hurtPct: 60 },
  embers: { radiusCm: 1200, lastTicks: 90, burnEvery: 2, burnDmg: 5, burnTicks: 25, panicTicks: 15, igniteAt: 10, everyTicks: 3, fallTicks: 8, hitCm: 250, dmg: 25, knockCm: 300, hurt: 25 },
  /** Step 59, Wasting Fever (replaces Sinking Mire; Elliott 2026-12-19): a sickly cloud radiusCm round the target
   * hangs for cloudTicks; anyone in it (never her own tribe, never a Spiritcaller) falls sick for ticks at full strength (100).
   * The sick lose health all along: at full strength hurtPct per cent of a Kin's full health over the whole sickness
   * (the weakest Kin can die), less as the strength falls; they walk at slowPct, cannot work or train. Every passEvery
   * ticks a sick one at strength passMin or more passes it to the nearest well person within passCm (not of her tribe), at
   * most passMax times, at passPct of its own strength, so it fades out. Within campfireCm of a lit Campfire, or
   * praying at a Spirit Circle, the sickness runs restX times as fast; once well (or cured by Mending Rain) one cannot
   * catch it again for immuneTicks. */
  sick: { radiusCm: 500, cloudTicks: 50, ticks: 400, hurtPct: 80, slowPct: 70, passEvery: 10, passCm: 150, passMax: 2, passPct: 60, passMin: 30, campfireCm: 800, restX: 3, immuneTicks: 200 },
  howl: { radiusCm: 1000, ticks: 120, passCm: 250 },
  /** Spell book batch 4. Call of Kin: Wanderers within radiusCm. Trance Song: enemies within radiusCm for ticks.
   * Mirror Spirit and Shadow Host: phantoms for ticks (the host: shield + ember warriors). Soul Bind: the enemy
   * nearest the target within pickCm. */
  /** Step 28: Call of Kin is an orb that flies cmPerTick (at least minTicks); Wanderers within radiusCm of where it
   * lands kneel for kneelTicks, then join her tribe and walk to her side (sideCm from her). */
  call: { radiusCm: 1000, cmPerTick: 150, minTicks: 10, kneelTicks: 25, sideCm: 300 },
  /** Step 162: first they sway for swayTicks; then each goes for the nearest of its old side within seekCm. */
  trance: { radiusCm: 600, ticks: 300, swayTicks: 12, seekCm: 1800 },
  mirror: { ticks: 400 },
  bind: { pickCm: 400 },
  /** Step 165: frost of them more (a Shieldbearer and an Emberthrower) where the ground suits it. */
  host: { ticks: 400, shield: 5, ember: 3, frost: 2 },
  /** Spell book batch 5. Spirit Step: her people within takeCm go with her. Spirit Gate: rings of ringCm for ticks;
   * one who goes through can't again for againTicks. Feather Walk: radiusCm, ticks. */
  step: { takeCm: 600 },
  gate: { ringCm: 150, ticks: 600, againTicks: 30 },
  feather: { radiusCm: 800, ticks: 300 },
  /** (Step 170: a dragon. It hunts for ticks in all, resting restTicks between; picks from those within seekCm; roams
   * roamCm at a time. cruiseCm, huntCm, fireCm: how fast it flies (cm a tick). It eats whoever it gets within biteCm of
   * (eatTicks: how long they are seen in its jaws). Over a knot of people (knot of them within knotCm), every other hunt,
   * it breathes fire for fireTicks from fireFromCm off, which reaches the ground after reachTicks: aheadCm ahead of it, flameCm round, flameDmg a tick to people and
   * flameHut to buildings. hp: the Emberthrowers' fireballs that come within hitCm of it wear it down, thrown from up to
   * shotCm at one highCm up; a Sky Spear within spearCm of it takes a quarter.) */
  drake: { ticks: 2100, firstTicks: 15, restTicks: 55, seekCm: 7000, roamCm: 6000, cruiseCm: 85, huntCm: 115, fireCm: 80, biteCm: 160, eatTicks: 13, knot: 3, knotCm: 500, fireFromCm: 1400, fireTicks: 18, reachTicks: 4, aheadCm: 600, flameCm: 230, flameDmg: 11, flameHut: 14, hp: 1080, hitCm: 500, shotCm: 1900, highCm: 800, spearCm: 1200 },
  /** Spell book batch 6. Last Gathering: the stone ring's least radius (cm), how far they look for a foe (cm). Swallowed Sun: how long (ticks), and what the others
   * keep of their sight and income (per cent). */
  /** (Step 167: the ring grows with the people in it, perManCm each, up to ringMaxCm; openPct of it must be clear, dry
   * ground; each side stands sidePct of its radius out. They stand for holdTicks before
   * they go for each other. After fightTicks everyone in it loses wearPct of full health a
   * second. Those in the air at the start are pulled in for lateTicks more.) */
  gather: { ringCm: 1800, perManCm: 6, ringMaxCm: 3600, sidePct: 58, seekCm: 7500, openPct: 92, holdTicks: 22, fightTicks: 1200, wearPct: 2, lateTicks: 50 },
  sun: { ticks: 600, sightPct: 50, incomePct: 50 },
  /** Ground steeper than this (cm of rise per metre: about 40 degrees) uproots a tree. */
  treeSteepCmPerM: 85,
  /** Trees on ground below this (cm) are uprooted (under water). */
  treeWetCm: 15,
  /** A building whose plot moved more than this (cm) is wrecked. */
  wreckCm: 50,
} as const;

const UPM = SPHERE_UNITS / PLANET_RADIUS_M; // sphere units per metre (about 1722)
/** Centimetres to sphere units. */
export const unitsCm = (cm: number): number => Math.floor((cm * SPHERE_UNITS) / (PLANET_RADIUS_M * 100));
/** Sphere units to centimetres. */
const cmOf = (units: number): number => Math.floor((units * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
void UPM;

/** Integer smoothstep on 0..1000. */
/** Step 32: 16 compass directions (x 1000), for integer walks. */
const DIR16: readonly (readonly [number, number])[] = [[1000, 0], [924, 383], [707, 707], [383, 924], [0, 1000], [-383, 924], [-707, 707], [-924, 383], [-1000, 0], [-924, -383], [-707, -707], [-383, -924], [0, -1000], [383, -924], [707, -707], [924, -383]];
export const smooth1000 = (s: number): number => Math.trunc((s * s * (3000 - 2 * s)) / 1_000_000);
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** Per tribe: each spell's stored mana, charges and switch, and the income last worked out. */
export interface TribeMagic {
  /** What is left of the mana it started with (milli-mana). */
  start: number;
  readonly stored: number[];
  readonly charges: number[];
  readonly on: boolean[];
  /** Step 135: milli-mana a minute. */
  income: number;
  /** Step 298: what it makes, per cent of what others would (100 but for Spirit's Wrath). */
  pct: number;
  carry: number;
  /** Who it comes from. */
  from: ManaCounts;
  /** Step 158: how fast each spell charges under the sky over her (per cent; 100 as ever), and that sky (SKY_ bits). */
  rate: readonly number[];
  sky: number;
  /** Spells charging and lodges training in the last tick. */
  charging: number;
  training: number;
  /** Step 208, for the interface: what each spell, and the lodges together, took in the last tick (milli-mana), and what nothing could take. */
  readonly gain: number[];
  lodgeGain: number;
  lost: number;
  /** Spell Test Range: casts spend nothing. */
  unlimited: boolean;
}

/** A land change in progress. */
export interface Morph {
  readonly id: number;
  readonly spell: number;
  readonly village: number;
  readonly t0: number;
  readonly pts: number[];
  readonly h0: number[];
  readonly h1: number[];
  readonly delay: number[];
  readonly dur: number[];
  readonly end: number;
  /** The spell's centre (sphere position) and, for the bridge, its start. */
  readonly at: readonly [number, number, number];
  readonly from: readonly [number, number, number];
  /** Step 158: how strong the ground there makes it (per cent). */
  readonly pct: number;
}

/** Step 168: a Rising Path's line: from a to b (sphere positions), the ground's height at each end (cm). */
export interface RampLine {
  readonly a: readonly [number, number, number];
  readonly b: readonly [number, number, number];
  readonly ha: number;
  readonly hb: number;
}
/** Step 168: a Rising Path in the world, for drawing its exact edges (`t0`, `end`: its rise, ticks from t0). */
export interface PathRamp extends RampLine {
  /** The land change that made it (Morph.id). */
  readonly id: number;
  readonly t0: number;
  readonly end: number;
}

/** Lava: per grid point its depth (cm), heat (0 cold) and the tick it last flowed in. */
export interface LavaField {
  readonly vol: Int32Array;
  readonly heat: Int16Array;
  readonly fed: Int32Array;
  /** Step 50: per point, the village (+1) whose Fire Mountain's lava reached it (0: none); she is safe in her own. */
  readonly own: Int8Array;
  /** Hot points, in the order they filled. */
  readonly active: number[];
}

/** A pour of lava from a Fire Mountain's crater. */
interface Pour {
  readonly source: number;
  left: number;
  readonly until: number;
  readonly village: number;
}

/** What the spells need from the rest of the rules. */
export interface SpellHost {
  readonly graph: PointGraph;
  heightAt(pt: number): number;
  setHeight(pt: number, h: number): void;
  /** Points whose height changed this tick, their heights before (final: a spell finished). */
  groundChanged(pts: readonly number[], final: boolean, before: readonly number[], ride?: readonly number[]): void;
  /** A point just filled with lava. */
  lavaReached(pt: number, village: number): void;
  /** Lava cooled on these points (the paths open again). */
  lavaCooled(pts: readonly number[]): void;
  /** Step 135: who makes a tribe's mana, and its lodges training now (those switched off left out). */
  manaCounts(v: number): ManaCounts;
  /** Step 158: the sky over the tribe's Spiritcaller (SKY_ bits, weather.ts skyAt; 0 with none alive). */
  skyOver(v: number): number;
  /** Step 158: how strong a spell is on the ground at a place (per cent, spellNature.ts). */
  strengthAt(spell: number, at: readonly number[]): number;
  manaTakers(v: number): readonly ManaTaker[];
  /** Step 14e / 32: an Earthshake wave at `at`: people within r (sphere units) are knocked down (and hurt near the
   * middle), its buildings shaken and trees toppled (wave n of the quake). */
  quake(at: readonly number[], r: number, village: number, wave: number): void;
  /** Step 32: an Earthshake's rifts open (grid points): what stands on them is split. */
  rift(at: readonly number[], pts: readonly number[], village: number): void;
  /** Spell book: people within r (sphere units) of the segment a-b are pushed off it, dist (units) to its side. */
  shoveOff(a: readonly number[], b: readonly number[], r: number, dist: number, village: number): void;
  /** Spell book: points that cannot be walked (a wall) or can again. */
  block(pts: readonly number[], on: boolean): void;
  /** Spell book: a wave (Rushing Tide) at `at`: people within r thrown up to dist away (units), building fires put out;
   * `village` the caster's (her Spiritcaller is spared). */
  wave(at: readonly number[], r: number, dist: number, village: number): void;
  /** Spell book: a Falling Star lands at `at` (people killed, thrown; buildings hurt and set burning). */
  strike(at: readonly number[], village: number): void;
  /** Spell book: Wildwood grows young trees round `at` (seed: the cast's, for the spots). */
  wildwood(at: readonly number[], seed: number): void;
  /** Spell book batch 2: a blessing on people lands: everyone of `village`'s within r (sphere units) of `at` (War
   * Fever, Mist Veil, Swift Wind: not the Spiritcaller for Mist Veil) carries it until `until`. */
  bless(spell: number, village: number, at: readonly number[], r: number, until: number): void;
  /** Spell book batch 3: a Sky Spear strikes near `at`: returns where it struck (a person, a building, a tree or the
   * ground) and where the lightning jumped on to (the chained people). */
  skySpear(at: readonly number[], village: number): { at: readonly number[]; chain: (readonly number[])[] };
  /** Step 136: the spot to aim a Fire Mountain's lava bomb at (an enemy of `village` within r of `at`), or null. */
  bombAim(at: readonly number[], r: number, village: number, seed: number, fly: number): readonly number[] | null;
  /** Spell book batch 3: an Ember Rain stone lands at `at`. */
  emberStone(at: readonly number[], village: number): void;
  /** Step 27b: Ember Rain's fire over its circle (centre, radius in sphere units) this tick: everyone in it catches
   * fire and panics; ignite: buildings and trees in it burn too. */
  emberBurn(at: readonly number[], r: number, village: number, ignite: boolean): void;
  /** Spell book batch 3: Dread Howl (afraid) on the enemies of `village` within r of `at`; step 59: Wasting Fever
   * (sick) on everyone within r of `at` but `village`'s own (never a Spiritcaller). */
  curse(spell: number, village: number, at: readonly number[], r: number, until: number): void;
  /** Spell book batch 4: a mind spell (Call of Kin, Trance Song, Mirror Spirit, Soul Bind, Shadow Host) lands. */
  mind(spell: number, village: number, at: readonly number[]): void;
  /** Spell book batch 5: a travel spell lands (from: where she stands). */
  travel(spell: number, village: number, from: readonly number[], at: readonly number[]): void;
  /** Spell book batch 6: the Last Gathering begins (cast by `village`). */
  gather(village: number): void;
  /** Step 31: a Fire Mountain heaves up at `at` (everyone on it thrown off and hurt, its buildings wrecked). */
  heave(at: readonly number[], village: number): void;
  /** Step 31: a lava bomb lands at `at`. */
  lavaBomb(at: readonly number[], village: number): void;
  /** Spell book: flooded buildings take hurt (health steps) where any of their points is under the tide. */
  floodHurt(flooded: (pt: number) => boolean, hurt: number): void;
}

/** Spell book: a Wall of Earth standing: its points, how much each was raised (cm), when it sinks, its ends. */
export interface Wall {
  readonly pts: number[];
  readonly add: number[];
  readonly until: number;
  readonly a: readonly [number, number, number];
  readonly b: readonly [number, number, number];
}

/** Spell book batch 2: a blessing's circle on the ground (sphere position, radius in sphere units), whose, until when. */
export interface Zone {
  readonly id: number;
  readonly spell: number;
  readonly village: number;
  readonly at: readonly [number, number, number];
  readonly r: number;
  readonly t0: number;
  readonly until: number;
}

/** Step 269: sight a spell gives the tribe that cast it (Elliott): what is within `cm` of `at`, until tick `until`. */
export interface SpellSight {
  readonly village: number;
  readonly spell: number;
  readonly at: readonly [number, number, number];
  /** The grid point at its middle. */
  readonly point: number;
  cm: number;
  until: number;
  /** A Sinking Mire's patch: its sight goes when the mud does (0: none). */
  readonly patch: number;
}
/** How far past a spell's own reach its caster sees, and how long after its end (so its last moment is seen too). */
export const SPELL_SIGHT = { marginCm: 600, tailTicks: 20 } as const;

/** Spell book batch 2: the blessings that are zones on the ground (the rest stay on people). */
const BLESS: Readonly<Record<number, { readonly radiusCm: number; readonly ticks: number }>> = {
  [SPELL_FEVER]: LAND.fever, [SPELL_WARD]: LAND.ward, [SPELL_VEIL]: LAND.veil, [SPELL_SWIFT]: LAND.swift,
  [SPELL_MEND]: LAND.mend, [SPELL_HAVEN]: LAND.haven, [SPELL_HUSH]: LAND.hush,
};
/**
 * Step 269: how far a spell reaches from its middle (cm) and how long it is at work (ticks), for its caster's sight. What
 * changes the land for good counts until the land has settled. Spells that move (bolts, swarms, whirlwinds, drakes, orbs),
 * the volcano and the ring of the Last Gathering are followed as they go (spellSight.ts); the Swallowed Sun has no place.
 */
export function spellSpan(spell: number, pct = 100): { cm: number; ticks: number } {
  const wide = (cm: number): number => Math.trunc((cm * Math.max(100, pct)) / 100);
  const B = BLESS[spell];
  if (B) return { cm: B.radiusCm, ticks: wide(B.ticks) };
  switch (spell) {
    case SPELL_BRIDGE: return { cm: LAND.bridge.halfWidthCm + LAND.bridge.skirtCm, ticks: LAND.bridge.riseTicks };
    case SPELL_LEVEL: return { cm: LAND.level.radiusCm + LAND.level.edgeCm, ticks: LAND.level.ticks };
    case SPELL_HUNGER: return { cm: wide(LAND.hunger.radiusCm + LAND.hunger.beachCm), ticks: LAND.hunger.ticks };
    case SPELL_MOUNTAIN: return { cm: LAND.lava.bombMaxCm, ticks: LAND.mountain.ticks };
    case SPELL_QUAKE: return { cm: wide(LAND.quake.radiusCm), ticks: LAND.quake.ticks };
    case SPELL_MIRE: return { cm: LAND.mire.radiusCm, ticks: LAND.mire.lastTicks };
    case SPELL_BOLT: return { cm: MAGIC.bolt.throwCm, ticks: 10 };
    case SPELL_SWARM: return { cm: wide(MAGIC.swarm.radiusCm), ticks: 0 };
    case SPELL_WIND: return { cm: MAGIC.wind.throwMaxCm, ticks: 0 };
    case SPELL_WALL: return { cm: LAND.wall.coreCm + LAND.wall.shoveCm, ticks: LAND.wall.lastTicks + LAND.wall.sinkTicks };
    case SPELL_TIDE: return { cm: LAND.tide.radiusCm, ticks: LAND.tide.lastTicks };
    case SPELL_WILD: return { cm: LAND.wild.radiusCm, ticks: 40 };
    case SPELL_STAR: return { cm: LAND.star.throwCm, ticks: LAND.star.delayTicks + LAND.star.ticks + 10 };
    case SPELL_SPEAR: return { cm: LAND.spear.pickCm + LAND.spear.chainCm, ticks: 15 };
    case SPELL_EMBERS: return { cm: wide(LAND.embers.radiusCm), ticks: LAND.embers.lastTicks + LAND.embers.burnTicks };
    case SPELL_SICK: return { cm: LAND.sick.radiusCm, ticks: LAND.sick.ticks };
    case SPELL_HOWL: return { cm: LAND.howl.radiusCm, ticks: LAND.howl.ticks };
    case SPELL_CALL: return { cm: LAND.call.radiusCm, ticks: LAND.call.kneelTicks };
    case SPELL_TRANCE: return { cm: wide(LAND.trance.radiusCm), ticks: LAND.trance.ticks };
    case SPELL_BIND: return { cm: LAND.bind.pickCm, ticks: 20 };
    case SPELL_STEP: return { cm: LAND.step.takeCm, ticks: 20 };
    case SPELL_GATE: return { cm: LAND.gate.ringCm, ticks: LAND.gate.ticks };
    case SPELL_FEATHER: return { cm: LAND.feather.radiusCm, ticks: LAND.feather.ticks };
    case SPELL_DRAKE: return { cm: LAND.drake.fireFromCm, ticks: 20 };
    // Phantoms and shadow warriors are the caster's own people: they see for themselves.
    default: return { cm: 500, ticks: 20 };
  }
}

export const isBlessing = (spell: number): boolean => BLESS[spell] !== undefined;

const near = (a: readonly number[], b: readonly number[], r: number): boolean => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z <= r * r;
};

/** Height edits for the renderer (a box per face per tick it changed), read and cleared by the renderer. */
export interface GroundEdit {
  readonly face: number;
  i0: number;
  j0: number;
  i1: number;
  j1: number;
}

export class Spells {
  readonly tribes: TribeMagic[] = [];
  readonly morphs: Morph[] = [];
  readonly lava: LavaField;
  /** Per point: 1 volcanic rock (a Fire Mountain's cone), 2 cooled lava. The ground material shows it. */
  readonly rock: Uint8Array;
  /** Step 47: per point, 1 where an Earthshake rift was torn (Level Ground leaves these deep cracks for good). */
  readonly riftMark: Uint8Array;
  /** Step 168: the Rising Paths so far, and per point the last one laid over it (its number in `ramps` + 1; 0 none) with
   * the ground's height before and after it (cm). Only for drawing (sharp edges between the grid's 3 m points). */
  readonly ramps: PathRamp[] = [];
  readonly rampOf: Uint16Array;
  readonly rampH0: Int32Array;
  readonly rampH1: Int32Array;
  /** Every point rock has ever been set on, in order (the renderer paints only these, not the whole grid). */
  readonly rockPts: number[] = [];
  private readonly pours: Pour[] = [];
  /** Step 14e: per point, the tick its mire dries up (0: no mire). */
  readonly mire: Int32Array;
  /** Points with live mire, in the order they were made. */
  readonly mirePts: number[] = [];
  /** Step 16b: per point, the mire patch it belongs to (its id; 0 none), and each live patch: its points and how many
   *  it has swallowed. */
  readonly mireOf: Int32Array;
  readonly mirePatches: { id: number; pts: number[]; eaten: number }[] = [];
  /** Spell book: walls standing (they sink back when their time is up). */
  readonly walls: Wall[] = [];
  /** Spell book, Rushing Tide: per point, the tick its water drains (0 none) and the water's surface (cm). */
  readonly flood: Int32Array;
  readonly floodTop: Int32Array;
  /** Points under the tide, in the order they flooded; the tides (centre, surface cm, radius units, until) for the view. */
  readonly floodPts: number[] = [];
  readonly tides: { readonly id: number; readonly at: readonly [number, number, number]; readonly topCm: number; readonly until: number; readonly t0: number }[] = [];
  /** Spell book, Wildwood: the last casts (for the view's burst of leaves). */
  readonly wilds: { readonly id: number; readonly at: readonly [number, number, number]; readonly tick: number }[] = [];
  /** Spell book, Falling Star: stars on their way down (where, when they land, whose). */
  readonly stars: { readonly id: number; readonly at: readonly [number, number, number]; readonly lands: number; readonly t0: number; readonly village: number }[] = [];
  /** Spell book batch 2: every blessing's circle while it lasts (people-blessings too, for the view's ring). */
  readonly zones: Zone[] = [];
  /** Spell book batch 2: spells and fireballs that broke on a Spirit Ward (where, when), for the view's flash. */
  readonly breaks: { readonly at: readonly [number, number, number]; readonly tick: number }[] = [];
  /** Spell book batch 3: Sky Spears struck (where, when), Ember Rains falling and their stones in the air. */
  readonly spears: { readonly id: number; readonly at: readonly [number, number, number]; readonly tick: number; readonly chain: readonly (readonly number[])[] }[] = [];
  readonly rains: { readonly id: number; readonly village: number; readonly pts: number[]; readonly t0: number; readonly until: number; readonly at: readonly [number, number, number]; readonly r: number }[] = [];
  /** Step 28: Call of Kin orbs in flight (from where she stood to the target; lands on tick `lands`). */
  readonly orbs: { readonly id: number; readonly village: number; readonly from: readonly [number, number, number]; readonly at: readonly [number, number, number]; readonly t0: number; readonly lands: number }[] = [];
  readonly stones: { readonly id: number; readonly at: readonly [number, number, number]; readonly t0: number; readonly lands: number; readonly village: number }[] = [];
  /** Step 31: Fire Mountains: heaving (heave tick), erupting (from t0, the pour's start, until), their bombs' landing
   * spots (grid points 22-46 m out). */
  /** Step 32: Earthshakes under way (their waves and rifts) and, after, their rifts for the view (grid points along
   * each arm in order; `arms` = where each arm starts in `rift`). Kept riftKeep ticks after the end. */
  readonly quakes: { readonly id: number; readonly village: number; readonly at: readonly [number, number, number]; readonly t0: number; readonly until: number; readonly rift: number[]; readonly arms: number[]; readonly pct: number }[] = [];
  readonly eruptions: { readonly id: number; readonly village: number; readonly at: readonly [number, number, number]; readonly heave: number; t0: number; until: number; ring: number[]; readonly pct: number }[] = [];
  /** Step 31: lava bombs in the air (from the crater to `at`). */
  readonly bombs: { readonly id: number; readonly village: number; readonly from: readonly [number, number, number]; readonly at: readonly [number, number, number]; readonly t0: number; readonly lands: number }[] = [];
  /** Spell book batch 6: a Swallowed Sun (whose, from when, until when), or null. */
  sun: { readonly village: number; readonly t0: number; readonly until: number } | null = null;
  /** Batch 6: whether a Swallowed Sun darkens `village`'s side now (another tribe cast it). */
  darkFor(village: number): boolean {
    return !!this.sun && this.sun.village !== village && this.tick < this.sun.until;
  }
  /** Step 269: what spells let their casters see now (spellSight.ts makes eyes of them; derived, like all sight). */
  readonly sights: SpellSight[] = [];

  /** Step 269: a spell shows its caster's tribe the ground round `at` for `ticks` (and a moment longer). */
  show(spell: number, village: number, at: readonly number[], cm: number, ticks: number, patch = 0): void {
    const g = this.host.graph;
    this.sights.push({ village, spell, at: [at[0], at[1], at[2]], point: g.nearest(at, g.locate(at)), cm: cm + SPELL_SIGHT.marginCm, until: this.tick + ticks + SPELL_SIGHT.tailTicks, patch });
  }

  /** Step 269: the same along a line from a to b, with a look every 8 m or so. */
  private showLine(spell: number, village: number, a: readonly number[], b: readonly number[], cm: number, ticks: number): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], long = cmOf(isqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]));
    const n = Math.max(1, Math.trunc((long + 799) / 800));
    for (let k = 0; k <= n; k++) this.show(spell, village, [0, 1, 2].map((x) => a[x] + Math.trunc((d[x] * k) / n)), cm, ticks);
  }

  /** Step 269: the sight of a spell that has just landed. */
  private showLanded(spell: number, village: number, from: readonly number[], at: readonly number[], pct: number): void {
    const { cm, ticks } = spellSpan(spell, pct);
    if (spell === SPELL_SUN || spell === SPELL_GATHER || spell === SPELL_CALL) return; // (no place, or followed)
    if (spell === SPELL_BRIDGE) {
      const r = Spells.ramp(this.host.graph, (p) => this.host.heightAt(p), from, at);
      if (r) this.showLine(spell, village, r.a, r.b, cm, ticks);
    } else if (spell === SPELL_WALL) {
      const [a, b] = Spells.wallEnds(from, at);
      this.showLine(spell, village, a, b, cm, ticks);
    } else {
      this.show(spell, village, at, cm, ticks);
      if (spell === SPELL_GATE) this.show(spell, village, from, cm, ticks);
    }
  }

  /**
   * Step 269: sights whose spell is over go. A Fire Mountain is watched while it heaves and erupts, then as far out as
   * its lava still glows, and no longer once the last of it is cold.
   */
  private sightTick(): void {
    let w = 0;
    for (const s of this.sights) {
      if (s.spell === SPELL_MOUNTAIN && this.tick % 10 === 0) {
        const erupting = this.eruptions.some((e) => (e.t0 < 0 || this.tick < e.until) && near(e.at, s.at, 0));
        let far = -1;
        if (!erupting) {
          const g = this.host.graph, most = unitsCm(LAND.lava.bombMaxCm * 2);
          let d2 = -1;
          for (const p of this.lava.active) {
            if (this.lava.own[p] > 0 && this.lava.own[p] !== s.village + 1) continue; // (another's, close by)
            const d = g.d2(p, s.at);
            if (d > d2 && d <= most * most) d2 = d;
          }
          if (d2 >= 0) far = cmOf(isqrt(d2));
        }
        if (erupting || far >= 0) s.until = this.tick + SPELL_SIGHT.tailTicks;
        if (far >= 0) s.cm = far + SPELL_SIGHT.marginCm; // (it may still be running on)
      }
      if (s.patch && !this.mirePatches.some((m) => m.id === s.patch)) s.until = Math.min(s.until, this.tick + SPELL_SIGHT.tailTicks);
      if (s.until > this.tick) this.sights[w++] = s;
    }
    this.sights.length = w;
  }

  /** Height boxes changed since the renderer last looked. */
  readonly edits: GroundEdit[] = [];
  /** Bumped when lava or rock changes (the renderer redraws the volcanic ground). */
  lavaVersion = 0;
  /** Bumped for anything the interface shows (charges, mana). */
  version = 0;
  /** Morphs that finished (the renderer's sea and grass catch up), with the tick they ended. */
  readonly finished: { id: number; spell: number; at: readonly number[]; tick: number }[] = [];
  private nextId = 1;
  private tick = 0;

  constructor(private readonly host: SpellHost, villages: number) {
    const n = host.graph.count;
    this.lava = { vol: new Int32Array(n), heat: new Int16Array(n), fed: new Int32Array(n), own: new Int8Array(n), active: [] };
    this.rock = new Uint8Array(n);
    this.riftMark = new Uint8Array(n);
    this.rampOf = new Uint16Array(n);
    this.rampH0 = new Int32Array(n);
    this.rampH1 = new Int32Array(n);
    this.mire = new Int32Array(n);
    this.mireOf = new Int32Array(n);
    this.flood = new Int32Array(n);
    this.floodTop = new Int32Array(n);
    const zeros = (): number[] => Array.from({ length: SPELL_COUNT }, () => 0);
    for (let v = 0; v < villages; v++)
      this.tribes.push({ start: MANA.startMilli, stored: zeros(), charges: zeros(), on: Array.from({ length: SPELL_COUNT }, () => false), income: 0, pct: 100, carry: 0, from: { caller: 0, praying: 0, working: 0, resting: 0, idle: 0, homeless: 0, light: 0, warMoving: 0, warIdle: 0 }, rate: chargeRates(0), sky: 0, charging: 0, training: 0, gain: zeros(), lodgeGain: 0, lost: 0, unlimited: false });
  }

  // ---------------------------------------------------------------- mana and charging
  /** Step 208: a tribe's spirit (hundredths): what its people give, by what they are doing. */
  static spirit(c: ManaCounts): number {
    return MANA.pray * c.praying + MANA.busy * (c.working + c.resting) + (MANA.busy >> 1) * c.homeless
      + c.light + MANA.warMove * c.warMoving + MANA.idle * (c.idle + c.warIdle);
  }

  /** What a tribe makes (milli-mana a minute): the Spiritcaller's own, its Spirit Springs' and the root of its spirit. */
  static income(c: ManaCounts): number {
    return MANA.callerMilli * c.caller + MANA.springMilli * (c.springs ?? 0) + Math.trunc((MANA.rootMilli * isqrt(Spells.spirit(c) * 10_000)) / 1000);
  }

  /** Switches a spell's charging on or off (what it has gathered so far stays). */
  toggle(v: number, spell: number, on: boolean): void {
    const T = this.tribes[v];
    if (!T || spell < 0 || spell >= SPELL_COUNT || T.on[spell] === on) return;
    T.on[spell] = on;
    this.version++;
  }

  /** Step 278: the tick the great spells start charging at (the tests of charging set 0). */
  greatFrom: number = MANA.greatFromTick;

  /** Step 278: the seconds until the great spells start charging (0: they do). */
  greatWait(): number {
    return Math.max(0, Math.ceil((this.greatFrom - this.tick) / 10));
  }

  /** Step 298: a tribe makes its mana at this per cent from now on. */
  favour(v: number, pct: number): void {
    const T = this.tribes[v];
    if (T) T.pct = pct;
  }

  /** One tick of mana for every tribe (its people are counted once a second). */
  private manaTick(): void {
    for (let v = 0; v < this.tribes.length; v++) {
      const T = this.tribes[v];
      if (this.tick % 10 === 0) {
        T.from = this.host.manaCounts(v);
        const full = Math.trunc((Spells.income(T.from) * T.pct) / 100);
        const inc = this.darkFor(v) ? Math.trunc((full * LAND.sun.incomePct) / 100) : full;
        if (inc !== T.income) this.version++;
        T.income = inc;
        // Step 158: the sky over her.
        const sky = this.host.skyOver(v);
        if (sky !== T.sky) {
          T.sky = sky;
          T.rate = chargeRates(sky);
          this.version++;
        }
      }
      const sum = T.income + T.carry;
      T.carry = sum % 600;
      this.give(T, Math.trunc(sum / 600), this.host.manaTakers(v));
    }
  }

  /**
   * Step 135: spends g milli-mana (and what is left of the starting mana) as it comes: half to the spells charging and
   * half to the lodges training, all to one side when the other wants none (or has all it can take). The rest is lost,
   * except the starting mana, which waits.
   */
  give(T: TribeMagic, g: number, lodges: readonly ManaTaker[] = []): void {
    const charging: number[] = [];
    const early = this.tick < this.greatFrom;
    for (let s = 0; s < SPELL_COUNT; s++) if (T.on[s] && T.charges[s] < SPELLS[s].max && !(early && isGreat(s))) charging.push(s);
    if (T.charging !== charging.length || T.training !== lodges.length) this.version++;
    T.charging = charging.length;
    T.training = lodges.length;
    T.gain.fill(0);
    T.lodgeGain = 0;
    T.lost = g;
    if (!charging.length && !lodges.length) return;
    // (Step 158: a spell the sky helps makes more of each share, one it hinders less.)
    const left = charging.map((s) => (SPELLS[s].max - T.charges[s]) * SPELLS[s].cost * 1000 - T.stored[s]);
    // Step 208: none takes more in a tick than its top charging speed (before the sky's help, which quickens that too).
    const spellWants = left.map((n, k) => Math.min(Spells.most(charging[k]), T.rate[charging[k]] === 100 ? n : Math.trunc((n * 100 + T.rate[charging[k]] - 1) / T.rate[charging[k]])));
    const lodgeWants = lodges.map((l) => Math.max(0, Math.min(l.need, l.most)));
    const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);
    const all = g + T.start;
    // Two sides sharing equally, each up to all it wants.
    const [toSpells, toLodges] = shareOut(all, [sum(spellWants), sum(lodgeWants)]);
    shareOut(toSpells, spellWants).forEach((m, k) => {
      const s = charging[k], cost = SPELLS[s].cost * 1000;
      T.gain[s] = Math.min(left[k], Math.trunc((m * T.rate[s]) / 100));
      T.stored[s] += T.gain[s];
      while (T.stored[s] >= cost && T.charges[s] < SPELLS[s].max) {
        T.stored[s] -= cost;
        T.charges[s]++;
        this.version++;
      }
    });
    shareOut(toLodges, lodgeWants).forEach((m, k) => lodges[k].give(m));
    T.lodgeGain = toLodges;
    const over = all - toSpells - toLodges;
    T.lost = Math.max(0, over - T.start);
    T.start = Math.min(T.start, over);
  }

  /** Step 208: the most mana a spell can take in a tick (milli-mana). */
  static most(s: number): number {
    return Math.ceil((SPELLS[s].cost * 100) / SPELLS[s].pace);
  }

  /** Spends a charge; false if there is none (or the spell is not in the book yet). Unlimited: never runs out. */
  spend(v: number, spell: number): boolean {
    const T = this.tribes[v];
    if (!T || !SPELLS[spell]?.ready || !(T.charges[spell] > 0)) return false;
    if (T.unlimited) return true;
    T.charges[spell]--;
    this.version++;
    return true;
  }

  /**
   * Step 152: pct per cent of tribe v's mana (its charges at their cost, what is gathering, what it started with) goes
   * to tribe `to`, which spends it on whatever it charges or trains next. Returns how much (milli-mana).
   */
  plunder(v: number, to: number, pct: number): number {
    const T = this.tribes[v], W = this.tribes[to];
    if (!T || !W || T === W || T.unlimited) return 0;
    let got = 0;
    for (let s = 0; s < SPELL_COUNT; s++) {
      const cost = SPELLS[s].cost * 1000, all = T.charges[s] * cost + T.stored[s];
      if (all <= 0 || cost <= 0) continue;
      const cut = Math.trunc((all * pct) / 100);
      T.charges[s] = Math.trunc((all - cut) / cost);
      T.stored[s] = (all - cut) % cost;
      got += cut;
    }
    const cut = Math.trunc((T.start * pct) / 100);
    T.start -= cut;
    got += cut;
    W.start += got;
    this.version++;
    return got;
  }

  /** Step 62: a Watcher Head gives a tribe one charge of a spell (on top of what it has, even past its most). Step 208: of a
   *  great spell only a part of its mana (while one is held ready, up to the last of the next). */
  gift(v: number, spell: number): void {
    const T = this.tribes[v];
    if (!T || !SPELLS[spell]) return;
    if (isGreat(spell)) {
      const cost = SPELLS[spell].cost * 1000;
      T.stored[spell] += giftMana(spell) * 1000;
      if (T.stored[spell] >= cost && T.charges[spell] < SPELLS[spell].max) {
        T.stored[spell] -= cost;
        T.charges[spell]++;
      }
      T.stored[spell] = Math.min(T.stored[spell], cost - 1);
    } else T.charges[spell]++;
    this.version++;
  }

  /** Spell Test Range: a tribe's spells never run out (every one full, a cast spends nothing). */
  setUnlimited(v: number, on: boolean): void {
    const T = this.tribes[v];
    if (!T) return;
    T.unlimited = on;
    if (on) this.fill(v);
    this.version++;
  }

  /** Debug: every spell of a tribe full. */
  fill(v: number): void {
    const T = this.tribes[v];
    if (!T) return;
    for (let s = 0; s < SPELL_COUNT; s++) {
      T.charges[s] = SPELLS[s].max;
      T.stored[s] = 0;
    }
    this.version++;
  }

  // ---------------------------------------------------------------- casting the land spells
  /**
   * A cast lands: the spell's change of the ground starts now. `from` is where the Spiritcaller stands, `at` the
   * target (sphere positions). Returns the morph (null if nothing would change).
   */
  land(spell: number, village: number, from: readonly number[], at: readonly number[]): Morph | null {
    // Batch 2: a Hush over the caster fizzles the spell.
    if (this.hushed(village, from)) {
      this.broke(at);
      return null;
    }
    // Step 158: how strong it is on this ground (per cent).
    const pct = this.host.strengthAt(spell, at);
    if (spell !== SPELL_MIRE) this.showLanded(spell, village, from, at, pct);
    if (spell === SPELL_SPEAR) {
      const hit = this.host.skySpear(at, village);
      this.spears.push({ id: this.nextId++, at: [hit.at[0], hit.at[1], hit.at[2]], tick: this.tick, chain: hit.chain.map((c) => [c[0], c[1], c[2]]) });
      if (this.spears.length > 16) this.spears.shift();
      return null;
    }
    if (spell === SPELL_EMBERS) {
      const g = this.host.graph;
      const r = unitsCm(Math.trunc((LAND.embers.radiusCm * pct) / 100));
      const pts = Spells.disc(g, g.nearest(at, g.locate(at)), at, r).map(([p]) => p);
      if (pts.length) this.rains.push({ id: this.nextId++, village, pts, t0: this.tick, until: this.tick + LAND.embers.lastTicks, at: [at[0], at[1], at[2]], r });
      return null;
    }
    if (spell === SPELL_SICK) {
      // Step 59: the cloud hangs over the spot for cloudTicks; anyone in it while it hangs falls sick (units.ts).
      this.zones.push({ id: this.nextId++, spell, village, at: [at[0], at[1], at[2]], r: unitsCm(LAND.sick.radiusCm), t0: this.tick, until: this.tick + LAND.sick.cloudTicks });
      this.host.curse(spell, village, at, unitsCm(LAND.sick.radiusCm), this.tick + LAND.sick.ticks);
      return null;
    }
    if (spell === SPELL_HOWL) {
      const C = LAND.howl;
      this.zones.push({ id: this.nextId++, spell, village, at: [at[0], at[1], at[2]], r: unitsCm(C.radiusCm), t0: this.tick, until: this.tick + 20 });
      this.host.curse(spell, village, at, unitsCm(C.radiusCm), this.tick + C.ticks);
      return null;
    }
    if (spell === SPELL_GATHER) {
      this.host.gather(village);
      return null;
    }
    if (spell === SPELL_SUN) {
      this.sun = { village, t0: this.tick, until: this.tick + LAND.sun.ticks };
      this.version++;
      return null;
    }
    if (spell >= SPELL_STEP && spell <= SPELL_DRAKE) {
      const r = spell === SPELL_FEATHER ? LAND.feather.radiusCm : spell === SPELL_STEP ? LAND.step.takeCm : 300;
      this.zones.push({ id: this.nextId++, spell, village, at: [at[0], at[1], at[2]], r: unitsCm(r), t0: this.tick, until: this.tick + 20 });
      this.host.travel(spell, village, from, at);
      return null;
    }
    if (spell === SPELL_CALL) {
      // Step 28: an orb: slow, so it flies a while before the call lands (a tick per cmPerTick of the way).
      const x = at[0] - from[0], y = at[1] - from[1], z = at[2] - from[2];
      const cm = Math.floor((isqrt(x * x + y * y + z * z) * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
      const fly = Math.max(LAND.call.minTicks, Math.floor((cm + LAND.call.cmPerTick - 1) / LAND.call.cmPerTick));
      this.orbs.push({ id: this.nextId++, village, from: [from[0], from[1], from[2]], at: [at[0], at[1], at[2]], t0: this.tick, lands: this.tick + fly });
      return null;
    }
    if (spell >= SPELL_CALL && spell <= SPELL_HOST) {
      const r = spell === SPELL_CALL ? LAND.call.radiusCm : spell === SPELL_TRANCE ? LAND.trance.radiusCm : 300;
      this.zones.push({ id: this.nextId++, spell, village, at: [at[0], at[1], at[2]], r: Math.trunc((unitsCm(r) * pct) / 100), t0: this.tick, until: this.tick + 20 });
      this.host.mind(spell, village, at);
      return null;
    }
    const B = BLESS[spell];
    if (B) {
      // Step 159: Mist Veil lasts longer on ground that suits it (pct; 100 for the rest).
      const r = unitsCm(B.radiusCm), until = this.tick + Math.trunc((B.ticks * pct) / 100);
      // (Step 30: a Spirit Ward lives on its people; its circle on the ground is only the landing's.)
      this.zones.push({ id: this.nextId++, spell, village, at: [at[0], at[1], at[2]], r, t0: this.tick, until: spell === SPELL_WARD ? this.tick + LAND.ward.ringTicks : spell === SPELL_VEIL ? this.tick + LAND.veil.bankTicks : until });
      if (spell === SPELL_FEVER || spell === SPELL_VEIL || spell === SPELL_SWIFT || spell === SPELL_WARD) this.host.bless(spell, village, at, r, until);
      return null;
    }
    if (spell === SPELL_QUAKE) {
      const r = Spells.rift(this.host.graph, at, this.nextId, pct);
      for (const p of r.pts) this.riftMark[p] = 1;
      this.quakes.push({ id: this.nextId, village, at: [at[0], at[1], at[2]], t0: this.tick, until: this.tick + LAND.quake.ticks, rift: r.pts, arms: r.arms, pct });
      // The first wave at once; the rest every waveTicks (bookTick).
      this.host.quake(at, unitsCm(Math.trunc((LAND.quake.knockCm * pct) / 100)), village, 0);
    }
    const before = (p: number): number => this.host.heightAt(p);
    const shape = Spells.shape(this.host.graph, before, spell, from, at, this.nextId, (p) => this.riftMark[p] === 1, pct);
    if (spell === SPELL_MIRE) {
      // The mud is there at once (the ground sinks under it over the next two seconds); land only, not under water.
      const g = this.host.graph;
      const until = this.tick + LAND.mire.lastTicks;
      const patch = { id: this.nextId++, pts: [] as number[], eaten: 0 };
      for (const p of Spells.square(g, g.nearest(at, g.locate(at)), LAND.mire.half)) {
        if (this.host.heightAt(p) < 0) continue;
        if (this.mire[p] === 0) this.mirePts.push(p);
        this.mire[p] = until;
        this.mireOf[p] = patch.id;
        patch.pts.push(p);
      }
      if (patch.pts.length) {
        this.mirePatches.push(patch);
        const span = spellSpan(SPELL_MIRE);
        this.show(SPELL_MIRE, village, at, span.cm, span.ticks, patch.id);
      }
      this.lavaVersion++;
    }
    if (spell === SPELL_TIDE) this.tide(village, at);
    if (spell === SPELL_WILD) {
      this.host.wildwood(at, this.nextId);
      this.wilds.push({ id: this.nextId++, at: [at[0], at[1], at[2]], tick: this.tick });
      if (this.wilds.length > 16) this.wilds.shift();
    }
    if (spell === SPELL_STAR) this.stars.push({ id: this.nextId, at: [at[0], at[1], at[2]], lands: this.tick + LAND.star.delayTicks, t0: this.tick, village });
    if (!shape.pts.length) return null;
    const end = shape.delay.reduce((m, d, k) => Math.max(m, d + shape.dur[k]), 0);
    const m: Morph = { id: this.nextId++, spell, village, t0: this.tick, ...shape, end, at: [at[0], at[1], at[2]], from: [from[0], from[1], from[2]], pct };
    this.morphs.push(m);
    if (spell === SPELL_BRIDGE) this.markRamp(from, at, m, before);
    if (spell === SPELL_WALL) {
      const [a, b] = Spells.wallEnds(from, at);
      const W = LAND.wall;
      this.walls.push({ pts: [...shape.pts], add: shape.pts.map((_, k) => shape.h1[k] - shape.h0[k]), until: this.tick + W.lastTicks, a, b });
      this.host.shoveOff(a, b, unitsCm(W.coreCm + 60), unitsCm(W.shoveCm), village);
      this.host.block(shape.pts, true);
    }
    if (spell === SPELL_MOUNTAIN) {
      this.eruptions.push({ id: m.id, village, at: [at[0], at[1], at[2]], heave: this.tick + LAND.mountain.heaveTick, t0: -1, until: -1, ring: [], pct });
      for (const p of shape.pts)
        if (this.rock[p] === 0) {
          this.rock[p] = 1;
          this.rockPts.push(p);
        }
      this.lavaVersion++;
    }
    return m;
  }

  /** Step 168: a Rising Path's line from her feet towards the target (as far as it reaches), or null where there is none. */
  static ramp(g: PointGraph, H: (pt: number) => number, from: readonly number[], at: readonly number[]): RampLine | null {
    const x = at[0] - from[0], y = at[1] - from[1], z = at[2] - from[2];
    const L = isqrt(x * x + y * y + z * z), maxL = unitsCm(SPELLS[SPELL_BRIDGE].rangeCm);
    if (L === 0) return null;
    const far = L > maxL;
    const a: [number, number, number] = [from[0], from[1], from[2]];
    const b: [number, number, number] = far ? [a[0] + Math.trunc((x * maxL) / L), a[1] + Math.trunc((y * maxL) / L), a[2] + Math.trunc((z * maxL) / L)] : [at[0], at[1], at[2]];
    return { a, b, ha: H(g.nearest(a, g.locate(a))), hb: H(g.nearest(b, g.locate(b))) };
  }

  /**
   * Step 168: calls fn for every point within `wide` of the line's sides and `past` of its ends (a search out from its
   * start): how far along it is (0..1024), how far to the side and how far past an end (sphere units).
   */
  static alongRamp(g: PointGraph, line: RampLine, wide: number, past: number, fn: (p: number, tc: number, side: number, past: number) => void): void {
    const A = line.a;
    const ab = [line.b[0] - A[0], line.b[1] - A[1], line.b[2] - A[2]];
    const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], L = isqrt(L2);
    const first = g.nearest(A, g.locate(A));
    const seen = new Set<number>([first]);
    const q = [first];
    for (let n = 0; n < q.length; n++) {
      const p = q[n];
      const px = g.pos[p * 3] - A[0], py = g.pos[p * 3 + 1] - A[1], pz = g.pos[p * 3 + 2] - A[2];
      // t in 1/1024 of the line.
      const tn = Math.trunc(((px * ab[0] + py * ab[1] + pz * ab[2]) * 1024) / L2);
      const cx = px - Math.trunc((ab[0] * tn) / 1024), cy = py - Math.trunc((ab[1] * tn) / 1024), cz = pz - Math.trunc((ab[2] * tn) / 1024);
      const side = isqrt(cx * cx + cy * cy + cz * cz);
      const over = Math.trunc(((tn < 0 ? -tn : tn > 1024 ? tn - 1024 : 0) * L) / 1024);
      if (n > 0 && (side > wide || over > past)) continue;
      fn(p, clamp(tn, 0, 1024), side, over);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (seen.has(nb)) continue;
        seen.add(nb);
        q.push(nb);
      }
    }
  }

  /** Step 168: notes a Rising Path and the ground it runs over, so its edges can be drawn exactly. */
  private markRamp(from: readonly number[], at: readonly number[], m: Morph, H: (pt: number) => number): void {
    const line = Spells.ramp(this.host.graph, H, from, at);
    if (!line || this.ramps.length >= 65535) return;
    this.ramps.push({ ...line, id: m.id, t0: m.t0, end: m.end });
    const B = LAND.bridge, n = this.ramps.length;
    // Two cells more than it changes: the drawn ground curves that far past a changed point.
    const more = 700;
    Spells.alongRamp(this.host.graph, line, unitsCm(B.halfWidthCm + B.marginCm + B.skirtCm + more), unitsCm(B.endCm + more), (p) => {
      this.rampOf[p] = this.riftMark[p] ? 0 : n;
      this.rampH0[p] = this.rampH1[p] = H(p);
    });
    m.pts.forEach((p, k) => { this.rampH1[p] = m.h1[k]; });
  }

  /**
   * The points a spell changes, with their start and end heights, delays and durations. Pure: the targeting
   * preview uses it too. Step 158, pct: how strong it is on this ground (Sea's Hunger and Earthshake reach that much wider).
   */
  static shape(g: PointGraph, H: (pt: number) => number, spell: number, from: readonly number[], at: readonly number[], seed = 0, keep: (pt: number) => boolean = () => false, pct = 100): { pts: number[]; h0: number[]; h1: number[]; delay: number[]; dur: number[] } {
    const out = { pts: [] as number[], h0: [] as number[], h1: [] as number[], delay: [] as number[], dur: [] as number[] };
    const add = (p: number, h1: number, delay: number, dur: number): void => {
      const h0 = H(p);
      const h = clamp(h1, MIN_HEIGHT_CM, MAX_HEIGHT_CM);
      if (h === h0) return;
      out.pts.push(p); out.h0.push(h0); out.h1.push(h); out.delay.push(delay); out.dur.push(Math.max(1, dur));
    };
    if (spell === SPELL_BRIDGE) {
      const line = Spells.ramp(g, H, from, at);
      if (!line) return out;
      const B = LAND.bridge;
      Spells.alongRamp(g, line, unitsCm(B.halfWidthCm + B.marginCm + B.skirtCm), unitsCm(B.endCm), (p, tc, side, past) => {
        if (keep(p)) return;
        // Step 48: the top is a straight ramp between the ground at her feet and at the target (up or down), at least
        // minCm above the sea; the ground is cut or filled to it, and the sides and ends bank to the land.
        const s = Math.max(line.ha + Math.trunc(((line.hb - line.ha) * tc) / 1024), B.minCm);
        const over = cmOf(side) - B.halfWidthCm - B.marginCm;
        const off = (over > 0 ? Math.trunc((over * B.slopeCmPerM) / 100) : 0) + Math.trunc((cmOf(past) * B.endCmPerM) / 100);
        const h0 = H(p);
        const want = h0 < s - off ? s - off : h0 > s + off ? s + off : h0;
        if (want !== h0) add(p, want, Math.trunc((tc * (B.riseTicks - B.eachTicks)) / 1024), B.eachTicks);
      });
      return out;
    }
    if (spell === SPELL_TIDE || spell === SPELL_WILD) return out;
    const centre = g.nearest(at, g.locate(at));
    if (spell === SPELL_WALL) {
      // Points within coreCm of the line rise heightCm (less over the last taperCm of each end), from the middle out.
      const W = LAND.wall;
      const [a, b] = Spells.wallEnds(from, at);
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
      const half = unitsCm(W.lengthCm >> 1), core = unitsCm(W.coreCm);
      for (const [p, dc] of Spells.disc(g, centre, at, half + core)) {
        const px = g.pos[p * 3] - a[0], py = g.pos[p * 3 + 1] - a[1], pz = g.pos[p * 3 + 2] - a[2];
        const t = L2 ? clamp(Math.trunc(((px * ab[0] + py * ab[1] + pz * ab[2]) * 1024) / L2), 0, 1024) : 512;
        const cx = px - Math.trunc((ab[0] * t) / 1024), cy = py - Math.trunc((ab[1] * t) / 1024), cz = pz - Math.trunc((ab[2] * t) / 1024);
        if (cx * cx + cy * cy + cz * cz > core * core) continue;
        // Along the wall from its nearer end (cm): the taper.
        const endCm = Math.trunc((Math.min(t, 1024 - t) * W.lengthCm) / 1024);
        const k = endCm >= W.taperCm ? 1000 : smooth1000(Math.trunc((endCm * 1000) / W.taperCm));
        const h = Math.trunc((W.heightCm * k) / 1000);
        if (h < 30) continue;
        add(p, H(p) + h, Math.trunc((cmOf(dc) * (W.riseTicks - W.eachTicks)) / (W.lengthCm >> 1)), W.eachTicks);
      }
      return out;
    }
    if (spell === SPELL_STAR) {
      // A bowl depthCm deep to radiusCm, a raised rim falling away to rimOutCm; all at once when the star lands.
      const S = LAND.star;
      for (const [p, d] of Spells.disc(g, centre, at, unitsCm(S.rimOutCm))) {
        const dc = cmOf(d);
        let dh: number;
        if (dc <= S.radiusCm) {
          const k = Math.trunc((dc * 1000) / S.radiusCm);
          dh = -Math.trunc((S.depthCm * (1000 * 1000 - k * k)) / 1_000_000) + Math.trunc((S.rimCm * k * k) / 1_000_000);
        } else dh = Math.trunc((S.rimCm * smooth1000(Math.trunc(((S.rimOutCm - dc) * 1000) / (S.rimOutCm - S.radiusCm)))) / 1000);
        const h0 = H(p);
        // Never dug below the sea floor by more than the bowl; the sea fills a crater by the shore.
        add(p, h0 + dh, S.delayTicks, S.ticks);
      }
      return out;
    }
    if (spell === SPELL_QUAKE) {
      // Each point jumps up or down by a fixed hash of (point, cast): full at the middle, nothing at the edge; the
      // shaking reaches the edge over the quake's time. Lumps and cracks, not a smooth shape.
      const Q = LAND.quake, qr = Math.trunc((Q.radiusCm * pct) / 100);
      // Step 32: the rifts (deep, for good) and their raised lips; the rest lumps and steps.
      const rift = new Set(Spells.rift(g, at, seed, pct).pts);
      const lip = new Set<number>();
      for (const p of rift) for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (!rift.has(g.nList[k])) lip.add(g.nList[k]);
      for (const p of rift) add(p, H(p) - Q.riftDepthCm + (Spells.hash(p, seed + 3) % 90), Q.riftTick, 6);
      for (const [p, d] of Spells.disc(g, centre, at, unitsCm(qr))) {
        if (rift.has(p)) continue;
        const dc = cmOf(d);
        if (lip.has(p)) {
          add(p, H(p) + Q.lipCm - (Spells.hash(p, seed + 5) % 50), Q.riftTick, 6);
          continue;
        }
        const w = smooth1000(clamp(Math.trunc(((qr - dc) * 1000) / qr), 0, 1000));
        const r = (Spells.hash(p, seed) % 2001) - 1000; // -1000..1000
        // Mostly small, sometimes a big step: cube-ish curve keeps the sign.
        const big = Math.trunc((r * Math.abs(r)) / 1000);
        add(p, H(p) + Math.trunc((((Q.ampCm * big) / 1000) * w) / 1000), Math.trunc((dc * (Q.ticks - Q.eachTicks)) / qr), Q.eachTicks);
      }
      return out;
    }
    if (spell === SPELL_MIRE) {
      // A shallow bowl: the middle sinks sinkCm, the edge not at all (never below the sea).
      const M = LAND.mire;
      for (const p of Spells.square(g, centre, M.half)) {
        const h0 = H(p);
        if (h0 < 0) continue;
        // (Square patch, 16b: the middle sinks sinkCm, the rest half that.)
        const w = p === centre ? 1000 : 500;
        add(p, Math.max(5, h0 - Math.trunc((M.sinkCm * w) / 1000)), 0, M.ticks);
      }
      return out;
    }
    const wide = (cm: number): number => Math.trunc((cm * pct) / 100);
    const R = spell === SPELL_LEVEL ? LAND.level.radiusCm + LAND.level.edgeCm : spell === SPELL_HUNGER ? wide(LAND.hunger.radiusCm) + LAND.hunger.beachCm : LAND.mountain.radiusCm;
    const disc = Spells.disc(g, centre, at, unitsCm(R));
    if (spell === SPELL_LEVEL) {
      // Step 47: the average height of the middle (rift points left out: they stay as they are, for good).
      const Lv = LAND.level;
      const outer = Lv.radiusCm + Lv.edgeCm;
      let sum = 0, n = 0;
      for (const [p, d] of disc) if (d <= unitsCm(Lv.radiusCm) && !keep(p)) { sum += H(p); n++; }
      if (!n) return out;
      const mean = Math.trunc(sum / n);
      for (const [p, d] of disc) {
        if (keep(p)) continue;
        const dc = cmOf(d);
        const w = dc <= Lv.radiusCm ? 1000 : smooth1000(clamp(Math.trunc(((outer - dc) * 1000) / Lv.edgeCm), 0, 1000));
        const h0 = H(p);
        // Rolling out from the middle: each point starts a little after the one inside it.
        add(p, h0 + Math.trunc(((mean - h0) * w) / 1000), Math.trunc((dc * (Lv.ticks - Lv.eachTicks)) / outer), Lv.eachTicks);
      }
      return out;
    }
    if (spell === SPELL_HUNGER) {
      const S = LAND.hunger, core = wide(S.coreCm), rim = wide(S.radiusCm);
      const outer = rim + S.beachCm;
      for (const [p, d] of disc) {
        const dc = cmOf(d);
        let prof: number;
        if (dc <= core) prof = S.deepCm;
        else if (dc <= rim) prof = S.deepCm + Math.trunc(((S.rimCm - S.deepCm) * (dc - core)) / (rim - core));
        else prof = S.rimCm + Math.trunc(((S.beachTopCm - S.rimCm) * (dc - rim)) / S.beachCm);
        const h0 = H(p);
        // The beach: a gentle slope up to the land, never above it.
        if (prof < h0) add(p, prof, Math.trunc((dc * (S.ticks - S.eachTicks)) / outer), S.eachTicks);
      }
      return out;
    }
    // Fire Mountain: a cone (concave flanks) with a crater, added to the ground.
    for (const [p, d] of disc) {
      const add2 = Spells.coneCm(cmOf(d));
      if (add2 > 0) add(p, H(p) + add2, 0, LAND.mountain.ticks);
    }
    return out;
  }

  /** Spell book: a wall's two ends (sphere positions): lengthCm long, across the line from `from` to `at`, centred on `at`. */
  static wallEnds(from: readonly number[], at: readonly number[]): [[number, number, number], [number, number, number]] {
    const R = SPHERE_UNITS;
    // The way she looks, flat on the ground at the target, and the way across it (both tangents at `at`).
    let d = [at[0] - from[0], at[1] - from[1], at[2] - from[2]];
    const s = Math.trunc((d[0] * at[0] + d[1] * at[1] + d[2] * at[2]) / R);
    d = [d[0] - Math.trunc((at[0] * s) / R), d[1] - Math.trunc((at[1] * s) / R), d[2] - Math.trunc((at[2] * s) / R)];
    if (isqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) < 64) d = Math.abs(at[0]) < (R >> 1) ? [R, 0, 0] : [0, R, 0];
    let w = [at[1] * d[2] - at[2] * d[1], at[2] * d[0] - at[0] * d[2], at[0] * d[1] - at[1] * d[0]].map((x) => Math.trunc(x / R));
    const wl = isqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) || 1;
    const half = unitsCm(LAND.wall.lengthCm >> 1);
    w = w.map((x) => Math.trunc((x * half) / wl));
    const on = (p: number[]): [number, number, number] => {
      const l = isqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1;
      return [Math.trunc((p[0] * R) / l), Math.trunc((p[1] * R) / l), Math.trunc((p[2] * R) / l)];
    };
    return [on([at[0] - w[0], at[1] - w[1], at[2] - w[2]]), on([at[0] + w[0], at[1] + w[1], at[2] + w[2]])];
  }

  /** Spell book, Rushing Tide: the wave, then water on every point within radiusCm lower than the target's ground plus riseCm. */
  private tide(village: number, at: readonly number[]): void {
    const T = LAND.tide;
    const g = this.host.graph;
    this.host.wave(at, unitsCm(T.waveCm), unitsCm(T.throwCm), village);
    const centre = g.nearest(at, g.locate(at));
    const top = Math.max(0, this.host.heightAt(centre)) + T.riseCm;
    const until = this.tick + T.lastTicks;
    for (const [p] of Spells.disc(g, centre, at, unitsCm(T.radiusCm))) {
      const h = this.host.heightAt(p);
      if (h >= top || h < 0) continue;
      if (this.flood[p] === 0) this.floodPts.push(p);
      this.flood[p] = until;
      this.floodTop[p] = Math.max(this.floodTop[p], top);
    }
    this.tides.push({ id: this.nextId, at: [at[0], at[1], at[2]], topCm: top, until, t0: this.tick });
    this.lavaVersion++;
  }

  /** Spell book: water from a Rushing Tide on this point now? */
  /** Batch 2: whether a blessing `spell` of `village`'s covers position p. */
  inZone(spell: number, village: number, p: readonly number[]): boolean {
    for (const z of this.zones) if (z.spell === spell && z.village === village && near(z.at, p, z.r)) return true;
    return false;
  }

  /** Step 59: the village of a Wasting Fever cloud hanging over position p now that is not village v's own (-1: none). */
  sickCloudBy(p: readonly number[], v: number): number {
    for (const z of this.zones) if (z.spell === SPELL_SICK && z.village !== v && near(z.at, p, z.r)) return z.village;
    return -1;
  }

  /** Batch 2: whether another tribe's Hush covers position p (a Spiritcaller there cannot cast). */
  hushed(village: number, p: readonly number[]): boolean {
    for (const z of this.zones) if (z.spell === SPELL_HUSH && z.village !== village && near(z.at, p, z.r)) return true;
    return false;
  }

  /** Batch 2: a spell fizzled under a Hush at `at` (the view flashes). */
  broke(at: readonly number[]): void {
    this.breaks.push({ at: [at[0], at[1], at[2]], tick: this.tick });
    if (this.breaks.length > 16) this.breaks.shift();
  }

  flooded(p: number): boolean {
    return this.flood[p] > this.tick;
  }

  /** Spell book: walls sink when their time is up; the tide drains; stars land. */
  private bookTick(): void {
    // Step 32: Earthshakes: a wave every waveTicks while it lasts; the rifts open at riftTick.
    const Q = LAND.quake;
    for (let k = 0; k < this.quakes.length; k++) {
      const q = this.quakes[k];
      const t = this.tick - q.t0;
      if (t > 0 && this.tick < q.until && t % Q.waveTicks === 0) this.host.quake(q.at, unitsCm(Math.trunc((Q.knockCm * q.pct) / 100)), q.village, Math.trunc(t / Q.waveTicks));
      if (t === Q.riftTick) this.host.rift(q.at, q.rift, q.village);
      if (this.tick > q.until + 600) this.quakes.splice(k--, 1);
    }
    // Step 31: Fire Mountains heave (everyone on them thrown off), then while they erupt bombs fly out and land.
    const LV = LAND.lava, g = this.host.graph;
    for (let k = 0; k < this.eruptions.length; k++) {
      const e = this.eruptions[k];
      if (this.tick === e.heave) this.host.heave(e.at, e.village);
      if (e.t0 >= 0 && this.tick < e.until && (this.tick - e.t0) % LV.bombEvery === 0 && e.ring.length) {
        const h = Spells.hash(this.tick * 7 + e.id, e.id * 31 + 5);
        const p = e.ring[h % e.ring.length];
        const fly = LV.bombFly + ((h >>> 10) % 7);
        const aim = Math.trunc((this.tick - e.t0) / LV.bombEvery) % LV.bombAimEvery === 0 ? this.host.bombAim(e.at, unitsCm(LV.bombAimCm), e.village, h >>> 4, fly) : null;
        this.bombs.push({ id: this.nextId++, village: e.village, from: e.at, at: aim ? [aim[0], aim[1], aim[2]] : [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]], t0: this.tick, lands: this.tick + fly });
      }
      if (e.t0 >= 0 && this.tick > e.until + 30) this.eruptions.splice(k--, 1);
    }
    for (let k = 0; k < this.bombs.length; k++) {
      const b = this.bombs[k];
      if (this.tick < b.lands) continue;
      this.bombs.splice(k--, 1);
      this.host.lavaBomb(b.at, b.village);
    }
    for (let k = 0; k < this.walls.length; k++) {
      const w = this.walls[k];
      if (this.tick < w.until) continue;
      this.walls.splice(k--, 1);
      this.host.block(w.pts, false);
      const h0 = w.pts.map((p) => this.host.heightAt(p));
      const h1 = w.pts.map((_, i) => clamp(h0[i] - w.add[i], MIN_HEIGHT_CM, MAX_HEIGHT_CM));
      const pts: number[] = [], a: number[] = [], b: number[] = [];
      w.pts.forEach((p, i) => {
        if (h1[i] !== h0[i]) {
          pts.push(p); a.push(h0[i]); b.push(h1[i]);
        }
      });
      if (pts.length) {
        const at: [number, number, number] = [(w.a[0] + w.b[0]) >> 1, (w.a[1] + w.b[1]) >> 1, (w.a[2] + w.b[2]) >> 1];
        this.morphs.push({ id: this.nextId++, spell: SPELL_WALL, village: -1, t0: this.tick, pts, h0: a, h1: b, delay: pts.map(() => 0), dur: pts.map(() => LAND.wall.sinkTicks), end: LAND.wall.sinkTicks, at, from: at, pct: 100 });
      }
    }
    for (let k = 0; k < this.stars.length; k++) {
      const st = this.stars[k];
      if (this.tick < st.lands) continue;
      this.stars.splice(k--, 1);
      this.host.strike(st.at, st.village);
    }
    if (this.floodPts.length) {
      if (this.tick % LAND.tide.hurtEvery === 0) this.host.floodHurt((p) => this.flooded(p), LAND.tide.hurt);
      if (this.tick % 10 === 0) {
        let w = 0;
        for (const p of this.floodPts) {
          if (this.flood[p] > this.tick) this.floodPts[w++] = p;
          else {
            this.flood[p] = 0;
            this.floodTop[p] = 0;
          }
        }
        if (w !== this.floodPts.length) this.lavaVersion++;
        this.floodPts.length = w;
      }
    }
    for (let k = 0; k < this.tides.length; k++) if (this.tides[k].until + 40 < this.tick) this.tides.splice(k--, 1);
    // Step 28: Call of Kin orbs land: the wave of light, and the Wanderers in it are called.
    for (let k = 0; k < this.orbs.length; k++) {
      const o = this.orbs[k];
      if (this.tick < o.lands) continue;
      this.orbs.splice(k--, 1);
      this.zones.push({ id: this.nextId++, spell: SPELL_CALL, village: o.village, at: o.at, r: unitsCm(LAND.call.radiusCm), t0: this.tick, until: this.tick + 20 });
      this.host.mind(SPELL_CALL, o.village, o.at);
      this.show(SPELL_CALL, o.village, o.at, LAND.call.radiusCm, LAND.call.kneelTicks);
    }
    for (let k = 0; k < this.zones.length; k++) if (this.zones[k].until <= this.tick) this.zones.splice(k--, 1);
    if (this.sun && this.tick >= this.sun.until + 30) this.sun = null;
    // Ember Rain: a stone starts falling every everyTicks onto a point of the circle (fixed by a hash); stones land.
    const E = LAND.embers;
    for (let k = 0; k < this.rains.length; k++) {
      const r = this.rains[k];
      if (this.tick >= r.until) {
        this.rains.splice(k--, 1);
        continue;
      }
      const age = this.tick - r.t0;
      if (age % E.burnEvery === 0 || age === E.igniteAt) this.host.emberBurn(r.at, r.r, r.village, age === E.igniteAt);
      if (age % E.everyTicks !== 0) continue;
      const p = r.pts[Spells.hash(this.tick, r.id) % r.pts.length];
      const g = this.host.graph;
      this.stones.push({ id: this.nextId++, at: [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]], t0: this.tick, lands: this.tick + E.fallTicks, village: r.village });
    }
    for (let k = 0; k < this.stones.length; k++) {
      const st = this.stones[k];
      if (this.tick < st.lands) continue;
      this.stones.splice(k--, 1);
      this.host.emberStone(st.at, st.village);
    }
  }

  /** A fixed integer hash (0 .. 2^31-1) of a point and a seed. */
  static hash(p: number, seed: number): number {
    let h = Math.imul(p ^ 0x5bd1e995, 0x2c1b3c6d) ^ Math.imul(seed + 0x9e37, 0x297a2d39);
    h ^= h >>> 15;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return h & 0x7fffffff;
  }

  // ---------------------------------------------------------------- step 14e: the mire
  /** Live mire on this point (now)? */
  mireAt(p: number): boolean {
    return this.mire[p] > this.tick;
  }

  /** The mire at this point swallowed someone (16b: its patch counts them; at `swallow` the whole patch dissolves). */
  spendMire(p: number): void {
    if (this.mire[p] === 0) return;
    const k = this.mirePatches.findIndex((m) => m.id === this.mireOf[p]);
    if (k < 0) {
      this.mire[p] = 0;
      this.mireOf[p] = 0;
      this.lavaVersion++;
      return;
    }
    const m = this.mirePatches[k];
    if (++m.eaten < LAND.mire.swallow) return;
    for (const q of m.pts) {
      if (this.mireOf[q] !== m.id) continue;
      this.mire[q] = 0;
      this.mireOf[q] = 0;
    }
    this.mirePatches.splice(k, 1);
    this.lavaVersion++;
  }

  /** Dried-up mire leaves the list. */
  private mireTick(): void {
    if (!this.mirePts.length || this.tick % 10 !== 0) return;
    let w = 0;
    for (const p of this.mirePts) {
      if (this.mire[p] > this.tick) this.mirePts[w++] = p;
      else {
        this.mire[p] = 0;
        this.mireOf[p] = 0;
      }
    }
    // Patches with no live mud left go.
    for (let k = this.mirePatches.length - 1; k >= 0; k--) if (!this.mirePatches[k].pts.some((q) => this.mire[q] > this.tick)) this.mirePatches.splice(k, 1);
    if (w !== this.mirePts.length) this.lavaVersion++;
    this.mirePts.length = w;
  }

  /** How much a Fire Mountain raises the ground at a distance (cm) from its centre. */
  static coneCm(dc: number): number {
    const M = LAND.mountain;
    if (dc >= M.radiusCm) return 0;
    const f = (k: number): number => {
      const x = Math.trunc(((M.radiusCm - k) * 1000) / M.radiusCm); // 1000 at the centre
      return Math.trunc((M.heightCm * (x * x + x * 1000)) / 2_000_000);
    };
    if (dc >= M.craterCm) return f(dc);
    // Inside the crater: down from the rim towards a floor craterDepth lower.
    const rim = f(M.craterCm);
    const k = Math.trunc((dc * 1000) / M.craterCm);
    return rim - Math.trunc((M.craterDepthCm * (1000 * 1000 - k * k)) / 1_000_000);
  }

  /** Step 16b: a square of grid points `half` steps each side of `centre` on its cube face (clipped at the face edge). */
  static square(g: PointGraph, centre: number, half: number): number[] {
    const f = g.face[centre], ix = g.idx[centre];
    const ci = ix % (GRID_N + 1), cj = Math.trunc(ix / (GRID_N + 1));
    const out: number[] = [];
    for (let dj = -half; dj <= half; dj++)
      for (let di = -half; di <= half; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i > GRID_N || j > GRID_N) continue;
        const p = g.idOf[f][j * (GRID_N + 1) + i];
        if (p >= 0 && !out.includes(p)) out.push(p);
      }
    return out;
  }

  /** Points within r (sphere units) of `at`, with their distances, found by a search out from `centre`. */
  static disc(g: PointGraph, centre: number, at: readonly number[], r: number): [number, number][] {
    const out: [number, number][] = [];
    const seen = new Set<number>([centre]);
    const q = [centre];
    for (let n = 0; n < q.length; n++) {
      const p = q[n];
      const d2 = g.d2(p, at);
      if (d2 > r * r) continue;
      out.push([p, isqrt(d2)]);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (!seen.has(nb)) {
          seen.add(nb);
          q.push(nb);
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- each tick
  step(tick: number): void {
    this.tick = tick;
    this.manaTick();
    const changed: number[] = [];
    const before: number[] = [];
    const ride: number[] = [];
    let final = false;
    const g = this.host.graph;
    for (let k = 0; k < this.morphs.length; k++) {
      const m = this.morphs[k];
      const t = tick - m.t0;
      const box = new Map<number, GroundEdit>();
      for (let i = 0; i < m.pts.length; i++) {
        const s = clamp(Math.trunc(((t - m.delay[i]) * 1000) / m.dur[i]), 0, 1000);
        const sPrev = clamp(Math.trunc(((t - 1 - m.delay[i]) * 1000) / m.dur[i]), 0, 1000);
        if (s === sPrev && t > 0) continue;
        const p = m.pts[i];
        const h = m.h0[i] + Math.trunc(((m.h1[i] - m.h0[i]) * smooth1000(s)) / 1000);
        const was = this.host.heightAt(p);
        if (h === was) continue;
        this.host.setHeight(p, h);
        changed.push(p);
        before.push(was);
        if (m.spell === SPELL_LEVEL || m.spell === SPELL_BRIDGE) ride.push(p);
        const f = g.face[p], ix = g.idx[p] % (GRID_N + 1), jx = Math.trunc(g.idx[p] / (GRID_N + 1));
        const b = box.get(f);
        if (!b) box.set(f, { face: f, i0: ix, j0: jx, i1: ix, j1: jx });
        else {
          b.i0 = Math.min(b.i0, ix); b.j0 = Math.min(b.j0, jx); b.i1 = Math.max(b.i1, ix); b.j1 = Math.max(b.j1, jx);
        }
      }
      for (const b of box.values()) this.edits.push(b);
      if (t >= m.end) {
        final = true;
        this.morphs.splice(k--, 1);
        this.finished.push({ id: m.id, spell: m.spell, at: m.at, tick });
        if (this.finished.length > 16) this.finished.shift();
        // The mountain done: the crater starts to pour (from the lowest point of its rim).
        if (m.spell === SPELL_MOUNTAIN) this.startPour(m);
      }
    }
    if (changed.length || final) this.host.groundChanged(changed, final, before, ride);
    this.lavaTick(tick);
    this.mireTick();
    this.bookTick();
    this.sightTick();
  }

  // ---------------------------------------------------------------- lava
  private startPour(m: Morph): void {
    const g = this.host.graph;
    const LV = LAND.lava;
    const sources = Spells.breaches(g, (p) => this.host.heightAt(p), m.at);
    // Step 158: on ground that makes it stronger it pours that much more, for that much longer (and throws more bombs).
    const volume = Math.trunc((LV.volumeCm * m.pct) / 100), last = Math.trunc((LV.pourTicks * m.pct) / 100);
    for (const source of sources) this.pours.push({ source, left: Math.trunc(volume / sources.length), until: this.tick + last, village: m.village });
    // The eruption: bombs while it pours, landing on points 22-46 m out.
    const e = this.eruptions.find((x) => x.id === m.id);
    if (e) {
      e.t0 = this.tick;
      e.until = this.tick + last;
      const centre = g.nearest(m.at, g.locate(m.at));
      const lo = unitsCm(LV.bombMinCm);
      e.ring = Spells.disc(g, centre, m.at, unitsCm(LV.bombMaxCm)).filter(([, d]) => d >= lo).map(([p]) => p).sort((a, b) => a - b);
    }
  }

  /** Step 31: the points a crater pours from: in each of 8 sectors round it, the rim point with the lowest ground just
   * outside (ties by id): lava runs down every side. */
  /** Step 32: an Earthshake's rifts: riftArms jagged arms from the middle (a fixed hash of the cast), each a walk of
   * riftStepCm steps that turns a little now and then, with a fork from its middle. Grid points in order along each arm
   * (no repeats); `arms` = where each arm (and fork) starts. */
  static rift(g: PointGraph, at: readonly number[], seed: number, pct = 100): { pts: number[]; arms: number[] } {
    const Q = LAND.quake;
    const centre = g.nearest(at, g.locate(at));
    const c = [g.pos[centre * 3], g.pos[centre * 3 + 1], g.pos[centre * 3 + 2]];
    const S = SPHERE_UNITS;
    const ax = Math.abs(c[0]) < Math.abs(c[2]) ? [S, 0, 0] : [0, 0, S];
    const e1 = [Math.trunc((c[1] * ax[2] - c[2] * ax[1]) / S), Math.trunc((c[2] * ax[0] - c[0] * ax[2]) / S), Math.trunc((c[0] * ax[1] - c[1] * ax[0]) / S)];
    const e2 = [Math.trunc((c[1] * e1[2] - c[2] * e1[1]) / S), Math.trunc((c[2] * e1[0] - c[0] * e1[2]) / S), Math.trunc((c[0] * e1[1] - c[1] * e1[0]) / S)];
    const pts: number[] = [], arms: number[] = [], seen = new Set<number>();
    const pointAt = (x: number, y: number): number => {
      const ux = unitsCm(x), uy = unitsCm(y);
      const q = [c[0] + Math.trunc((e1[0] * ux + e2[0] * uy) / S), c[1] + Math.trunc((e1[1] * ux + e2[1] * uy) / S), c[2] + Math.trunc((e1[2] * ux + e2[2] * uy) / S)];
      return g.nearest(q, centre);
    };
    const walk = (x0: number, y0: number, dir0: number, len: number, salt: number): void => {
      arms.push(pts.length);
      let x = x0, y = y0, dir = dir0;
      const n = Math.max(1, Math.trunc(len / Q.riftStepCm));
      for (let i = 0; i <= n; i++) {
        const p = i === 0 && x0 === 0 && y0 === 0 ? centre : pointAt(x, y);
        if (!seen.has(p)) {
          seen.add(p);
          pts.push(p);
        }
        const h = Spells.hash(salt * 131 + i, seed);
        if (h % 100 < 35) dir = (dir + (h % 2 ? 1 : 15)) % 16;
        const [dx, dy] = DIR16[dir];
        x += Math.trunc((dx * Q.riftStepCm) / 1000);
        y += Math.trunc((dy * Q.riftStepCm) / 1000);
      }
    };
    const base = Spells.hash(seed, 77) % 16;
    for (let a = 0; a < Q.riftArms; a++) {
      const h = Spells.hash(seed + a * 11, 91);
      const dir = (base + Math.trunc((a * 16) / Q.riftArms) + (h % 3) - 1 + 16) % 16;
      const len = Math.trunc((Q.riftLenCm * pct) / 100) - (h >>> 4) % 250;
      walk(0, 0, dir, len, a + 1);
      // A fork from about its middle, off to one side.
      const half = Math.trunc(len / 2);
      const [dx, dy] = DIR16[dir];
      walk(Math.trunc((dx * half) / 1000), Math.trunc((dy * half) / 1000), (dir + ((h >>> 9) % 2 ? 3 : 13)) % 16, Math.trunc(len * 2 / 5), a + 10);
    }
    return { pts, arms };
  }

  static breaches(g: PointGraph, H: (pt: number) => number, at: readonly number[]): number[] {
    const M = LAND.mountain;
    const centre = g.nearest(at, g.locate(at));
    const c = [g.pos[centre * 3], g.pos[centre * 3 + 1], g.pos[centre * 3 + 2]];
    const S = SPHERE_UNITS;
    // A frame on the ground at the centre (integers, about S long).
    const ax = Math.abs(c[0]) < Math.abs(c[2]) ? [S, 0, 0] : [0, 0, S];
    const e1 = [Math.trunc((c[1] * ax[2] - c[2] * ax[1]) / S), Math.trunc((c[2] * ax[0] - c[0] * ax[2]) / S), Math.trunc((c[0] * ax[1] - c[1] * ax[0]) / S)];
    const e2 = [Math.trunc((c[1] * e1[2] - c[2] * e1[1]) / S), Math.trunc((c[2] * e1[0] - c[0] * e1[2]) / S), Math.trunc((c[0] * e1[1] - c[1] * e1[0]) / S)];
    const rimIn = unitsCm(M.craterCm), rimOut = unitsCm(M.craterCm + 450);
    const best = new Array<number>(8).fill(-1), bestH = new Array<number>(8).fill(0);
    for (const [p, d] of Spells.disc(g, centre, at, rimOut)) {
      if (d < rimIn) continue;
      const o = [g.pos[p * 3] - c[0], g.pos[p * 3 + 1] - c[1], g.pos[p * 3 + 2] - c[2]];
      const x = o[0] * e1[0] + o[1] * e1[1] + o[2] * e1[2], y = o[0] * e2[0] + o[1] * e2[1] + o[2] * e2[2];
      const sec = (x >= 0 ? 0 : 4) + (y >= 0 ? 0 : 2) + (Math.abs(x) >= Math.abs(y) ? 0 : 1);
      let low = H(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (g.d2(nb, at) > d * d) low = Math.min(low, H(nb));
      }
      if (best[sec] < 0 || low < bestH[sec] || (low === bestH[sec] && p < best[sec])) {
        best[sec] = p;
        bestH[sec] = low;
      }
    }
    return best.filter((p) => p >= 0).slice(0, LAND.lava.sources);
  }

  /** The point a crater pours from: on its rim, the one with the lowest ground just outside (ties by id). */
  static breach(g: PointGraph, H: (pt: number) => number, at: readonly number[]): number {
    const M = LAND.mountain;
    const centre = g.nearest(at, g.locate(at));
    const rimIn = unitsCm(M.craterCm), rimOut = unitsCm(M.craterCm + 450);
    let best = -1, bestH = 0;
    for (const [p, d] of Spells.disc(g, centre, at, rimOut)) {
      if (d < rimIn) continue;
      // The lowest neighbour further out decides the side the lava goes down.
      let low = H(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (g.d2(nb, at) > d * d) low = Math.min(low, H(nb));
      }
      if (best < 0 || low < bestH || (low === bestH && p < best)) {
        best = p;
        bestH = low;
      }
    }
    return best;
  }

  /**
   * One flow step for a lava field: each cell over its keep passes the rest to its lowest one or two neighbours that
   * stand strictly lower (two thirds to the lowest). Moves are worked out first and applied after, so lava moves at
   * most one cell a step. Sea points (below 0) take lava but pass none on (it hardens there). Pure (the preview too).
   */
  static flow(g: PointGraph, H: (pt: number) => number, vol: Int32Array, active: number[], isNew: (p: number) => void): void {
    const keep = LAND.lava.keepCm;
    const moves: number[] = [];
    for (const p of active) {
      const extra = vol[p] - keep;
      if (extra <= 0 || H(p) < 0) continue;
      let a = -1, b = -1;
      const hp = H(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        const hn = H(nb);
        if (hn >= hp) continue;
        if (a < 0 || hn < H(a) || (hn === H(a) && nb < a)) {
          b = a;
          a = nb;
        } else if (b < 0 || hn < H(b) || (hn === H(b) && nb < b)) b = nb;
      }
      if (a < 0) continue;
      vol[p] = keep;
      if (b < 0) moves.push(a, extra);
      else {
        const two = Math.trunc((extra * 2) / 3);
        moves.push(a, two, b, extra - two);
      }
    }
    for (let k = 0; k < moves.length; k += 2) {
      const p = moves[k];
      if (vol[p] === 0) {
        active.push(p);
        isNew(p);
      }
      vol[p] += moves[k + 1];
    }
  }

  private lavaTick(tick: number): void {
    const L = this.lava;
    const LV = LAND.lava;
    const H = (p: number): number => this.host.heightAt(p);
    const g = this.host.graph;
    let changed = false;
    for (let k = 0; k < this.pours.length; k++) {
      const pour = this.pours[k];
      if (tick % LV.flowEvery !== 0) continue;
      const steps = Math.max(1, Math.trunc((pour.until - tick) / LV.flowEvery));
      const give = pour.left > 0 ? Math.min(pour.left, Math.max(LV.keepCm, Math.trunc(pour.left / steps))) : 0;
      if (give > 0) {
        pour.left -= give;
        if (L.vol[pour.source] === 0) {
          L.active.push(pour.source);
          this.newLava(pour.source, pour.village, tick);
        }
        L.vol[pour.source] += give;
        L.fed[pour.source] = tick;
      }
      if (tick >= pour.until && pour.left <= 0) this.pours.splice(k--, 1);
    }
    if (tick % LV.flowEvery === 0 && L.active.length) {
      const village = this.pours.length ? this.pours[0].village : -1;
      const hot: number[] = [];
      for (const p of L.active) if (L.heat[p] > 0) hot.push(p);
      const vol0 = new Map<number, number>();
      for (const p of hot) vol0.set(p, L.vol[p]);
      Spells.flow(g, H, L.vol, hot, (p) => this.newLava(p, village, tick));
      // Cells whose depth grew were fed this step (they stay hot); the new ones joined the active list.
      for (const p of hot) {
        if (!vol0.has(p)) {
          if (!L.active.includes(p)) L.active.push(p);
          L.fed[p] = tick;
        } else if (L.vol[p] > (vol0.get(p) as number)) L.fed[p] = tick;
      }
      changed = true;
    }
    // Cooling: a cell no longer fed cools one heat a tick; cold, it is volcanic rock (and leaves the list).
    const cooled: number[] = [];
    let w = 0;
    for (let n = 0; n < L.active.length; n++) {
      const p = L.active[n];
      if (tick - L.fed[p] > LV.coolAfter || H(p) < 0) {
        L.heat[p] = Math.max(0, L.heat[p] - (H(p) < 0 ? 20 : 1));
        if (L.heat[p] % 60 === 0) changed = true;
      }
      if (L.heat[p] === 0) {
        cooled.push(p);
        this.rock[p] = 2;
        changed = true;
        continue;
      }
      L.active[w++] = p;
    }
    L.active.length = w;
    if (cooled.length) this.host.lavaCooled(cooled);
    if (changed) this.lavaVersion++;
  }

  private newLava(p: number, village: number, tick: number): void {
    this.lava.heat[p] = LAND.lava.heat;
    this.lava.fed[p] = tick;
    this.lava.own[p] = village + 1;
    if (this.rock[p] === 0) {
      this.rock[p] = 2;
      this.rockPts.push(p);
    }
    this.host.lavaReached(p, village);
  }

  /**
   * The targeting preview: where a Fire Mountain at `at` would send its lava, on the ground as it is now plus the cone
   * (a rough fan: the same flow rule, run to the end at once).
   */
  static lavaPreview(g: PointGraph, H0: (pt: number) => number, at: readonly number[], pct = 100): number[] {
    const centre = g.nearest(at, g.locate(at));
    const cone = new Map<number, number>();
    for (const [p, d] of Spells.disc(g, centre, at, unitsCm(LAND.mountain.radiusCm))) cone.set(p, Spells.coneCm(cmOf(d)));
    const H = (p: number): number => H0(p) + (cone.get(p) ?? 0);
    const sources = Spells.breaches(g, H, at);
    if (!sources.length) return [];
    // The same pours as the real ones (a share of the volume every flow step), then the flow to its end.
    const LV = LAND.lava;
    const vol = new Int32Array(g.count);
    const active: number[] = [];
    const left = sources.map(() => Math.trunc(Math.trunc((LV.volumeCm * pct) / 100) / sources.length));
    const steps = Math.trunc(Math.trunc((LV.pourTicks * pct) / 100) / LV.flowEvery);
    for (let s = 0; s < steps + 40; s++) {
      sources.forEach((source, i) => {
        const give = left[i] > 0 ? Math.min(left[i], Math.max(LV.keepCm, Math.trunc(left[i] / Math.max(1, steps - s)))) : 0;
        if (give > 0) {
          left[i] -= give;
          if (vol[source] === 0) active.push(source);
          vol[source] += give;
        }
      });
      Spells.flow(g, H, vol, active, () => {});
    }
    return active;
  }

  checksum(mix: (v: number) => void): void {
    for (const T of this.tribes) {
      mix(T.start); mix(T.pct); mix(T.income); mix(T.carry); mix(T.unlimited ? 1 : 0);
      for (let s = 0; s < SPELL_COUNT; s++) { mix(T.stored[s]); mix(T.charges[s]); mix(T.on[s] ? 1 : 0); }
    }
    mix(this.morphs.length);
    for (const m of this.morphs) { mix(m.id); mix(m.spell); mix(m.t0); mix(m.pts.length); }
    mix(this.pours.length);
    for (const p of this.pours) { mix(p.source); mix(p.left); mix(p.until); }
    mix(this.lava.active.length);
    for (const p of this.lava.active) { mix(p); mix(this.lava.vol[p]); mix(this.lava.heat[p]); mix(this.lava.own[p]); }
    mix(this.mirePts.length);
    for (const p of this.mirePts) { mix(p); mix(this.mire[p]); mix(this.mireOf[p]); }
    mix(this.mirePatches.length);
    for (const m of this.mirePatches) { mix(m.id); mix(m.eaten); }
    mix(this.walls.length);
    for (const w of this.walls) { mix(w.until); mix(w.pts.length); }
    mix(this.floodPts.length);
    for (const p of this.floodPts) { mix(p); mix(this.flood[p]); mix(this.floodTop[p]); }
    mix(this.stars.length);
    for (const st of this.stars) { mix(st.lands); mix(st.at[0]); }
    mix(this.sun ? this.sun.until : -1);
    mix(this.rains.length);
    for (const r of this.rains) { mix(r.id); mix(r.until); }
    mix(this.orbs.length);
    for (const o of this.orbs) { mix(o.id); mix(o.lands); mix(o.at[0]); }
    mix(this.quakes.length);
    for (const q of this.quakes) { mix(q.id); mix(q.t0); mix(q.rift.length); }
    let rifts = 0;
    for (let p = 0; p < this.riftMark.length; p++) rifts += this.riftMark[p] * ((p % 997) + 1);
    mix(rifts);
    mix(this.eruptions.length);
    for (const e of this.eruptions) { mix(e.id); mix(e.t0); mix(e.until); mix(e.ring.length); }
    mix(this.bombs.length);
    for (const b of this.bombs) { mix(b.lands); mix(b.at[0]); mix(b.at[1]); mix(b.at[2]); }
    mix(this.stones.length);
    for (const st of this.stones) { mix(st.lands); mix(st.at[0]); mix(st.at[1]); }
    mix(this.zones.length);
    for (const z of this.zones) { mix(z.spell); mix(z.village); mix(z.until); mix(z.at[0]); }
    mix(this.nextId);
  }
}

/**
 * Step 31: the spells in the live game (the player's Spirit console and the rival's book), in the console's order.
 * The rest stay in the table for the Spell Workshop and the tests, but are not offered in a match.
 */
export const LIVE_SPELLS: readonly number[] = [SPELL_BOLT, SPELL_SPEAR, SPELL_EMBERS, SPELL_CALL, SPELL_WIND, SPELL_WARD, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_LEVEL, SPELL_BRIDGE, SPELL_SICK, SPELL_HUNGER, SPELL_SWARM, SPELL_VEIL, SPELL_TRANCE, SPELL_FEVER, SPELL_DRAKE, SPELL_HOST, SPELL_STEP, SPELL_GATHER];
/** Built, but not in matches until Elliott has seen each one: they join LIVE_SPELLS one at a time, in this order. */
export const COMING_SPELLS: readonly number[] = [];
