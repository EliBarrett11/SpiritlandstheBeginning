/**
 * What a computer rival wants. Its difficulty (RIVAL in rival.ts) says how well it plays; its tribe's nature says how:
 * each tribe has a few plans of its own, and picks one for the match. A plan changes the difficulty's numbers, so an Easy
 * Lion raids early and badly, a Hard one early and well. When a plan keeps failing, it turns to the tribe's next one.
 *
 * Pure and repeatable: the plan comes from the map and a number in the match's setup (`luck`), so a saved match and every
 * player online get the same one.
 */
import { LODGE_EMBER, LODGE_SHIELD, LODGE_TRUTH } from '../sim/buildings';
import {
  SPELL_CALL, SPELL_DRAKE, SPELL_EMBERS, SPELL_FEVER, SPELL_HUNGER, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SICK, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WARD, SPELL_WIND,
} from '../sim/spells';

/** The numbers a rival plays by (rival.ts says what each does). */
export interface Tune {
  thinkTicks: number;
  firstWave: number;
  waveEvery: number;
  waveStart: number;
  waveGrow: number;
  waveMax: number;
  sites: number;
  maxHuts: number;
  armyPct: number;
  armyMax: number;
  freeHomes: number;
  prayers: number;
  heads: number;
  sky: number;
  crewAfter: number;
  sitePct: number;
  shades: number;
  shadeAt: number;
  look: readonly number[];
  lodges: readonly number[];
  mix: readonly number[];
  towers: number;
  forward: boolean;
  ferry: number;
  raids: boolean;
  nightRaids: boolean;
  charging: number;
  careful: number;
  outnumbered: number;
  train: number;
  storesAt: readonly number[];
  /** Step 251: it builds an Outpost instead of a settlement while the Storehouse that would get the goods has fewer baskets than this. */
  readonly carryBelow: number;
  /** Step 251: how far its traders go (cm of the way). */
  readonly carryCm: number;
  spells: readonly number[];
}

/** How one plan differs. Per cents are of the difficulty's own number (100: as it is); `more...` are added. */
export interface Plan {
  readonly name: string;
  readonly firstPct?: number;
  readonly everyPct?: number;
  readonly startPct?: number;
  readonly maxPct?: number;
  readonly armyPct?: number;
  /** The share of Shieldbearers, Emberthrowers and Truthsingers in its army (per cent). */
  readonly mix: readonly [number, number, number];
  readonly moreShades?: number;
  readonly shadeAtPct?: number;
  readonly moreTowers?: number;
  readonly moreSky?: number;
  /** More of its people at prayer (per cent), and one more spell charging at a time (from Normal up). */
  readonly prayers?: number;
  readonly outnumberedPct?: number;
  /** Every wave goes for a Storehouse first, every other one (the difficulty's way), or none does. */
  readonly raids?: 'all' | 'none';
  /** Its waves wait for the dark, or never do. */
  readonly night?: boolean;
  /** Between waves small bands go after the Kin out working (this often, ticks; from Normal up). */
  readonly bandsEvery?: number;
  /** Part of a wave goes ahead to another place to draw the defenders off (Hard, and Normal now and then). */
  readonly feint?: boolean;
  /** Spells it loves: it charges them sooner and more, and casts them first. */
  readonly loves: readonly number[];
  /** A plan for the start only: after this many ticks it goes on to the next. */
  readonly until?: number;
}

export interface Nature {
  readonly plans: readonly Plan[];
}

/** By tribe: Bison, Lion, Serpent, Owl (what the player is told of them: TRIBE_WAYS in src/sim/matchOptions.ts). */
export const NATURES: readonly Nature[] = [
  {
    // The hammer.
    plans: [
      { name: 'The great march', firstPct: 125, everyPct: 120, startPct: 160, maxPct: 130, armyPct: 118, mix: [85, 10, 5], raids: 'none', night: false, outnumberedPct: 130, loves: [SPELL_QUAKE, SPELL_FEVER] },
      { name: 'Siege', firstPct: 110, everyPct: 105, startPct: 130, maxPct: 115, armyPct: 110, mix: [70, 25, 5], moreTowers: 1, raids: 'none', night: false, outnumberedPct: 115, loves: [SPELL_QUAKE, SPELL_WARD, SPELL_MOUNTAIN] },
      { name: 'Early muster', firstPct: 80, startPct: 115, armyPct: 115, mix: [100, 0, 0], raids: 'none', night: false, loves: [SPELL_FEVER, SPELL_QUAKE], until: 13200 },
    ],
  },
  {
    // The raider.
    plans: [
      { name: 'Raiding season', firstPct: 70, everyPct: 70, startPct: 80, armyPct: 110, mix: [80, 20, 0], raids: 'all', bandsEvery: 2400, feint: true, outnumberedPct: 90, loves: [SPELL_FEVER, SPELL_WIND] },
      { name: 'The pride rushes', firstPct: 62, everyPct: 75, startPct: 85, armyPct: 125, mix: [100, 0, 0], night: false, outnumberedPct: 115, loves: [SPELL_FEVER, SPELL_SPEAR], until: 12000 },
      { name: 'Hunting parties', firstPct: 95, everyPct: 90, armyPct: 108, mix: [75, 20, 5], raids: 'all', bandsEvery: 1500, loves: [SPELL_FEVER, SPELL_SPEAR, SPELL_SWARM] },
    ],
  },
  {
    // The trickster: a smaller army than the others' (its Shades, nights and Truthsingers win the rest).
    plans: [
      { name: 'Whispers', firstPct: 105, armyPct: 94, mix: [70, 5, 25], moreShades: 2, shadeAtPct: 65, night: true, feint: true, loves: [SPELL_TRANCE, SPELL_VEIL, SPELL_SPEAR] },
      { name: 'Night knives', firstPct: 90, everyPct: 90, armyPct: 97, mix: [85, 0, 15], moreShades: 1, shadeAtPct: 65, raids: 'all', night: true, bandsEvery: 2700, loves: [SPELL_VEIL, SPELL_SWARM, SPELL_SICK] },
      { name: 'The open hand', firstPct: 115, startPct: 115, armyPct: 97, mix: [75, 0, 25], moreShades: 1, shadeAtPct: 80, night: true, feint: true, loves: [SPELL_CALL, SPELL_TRANCE, SPELL_SICK] },
    ],
  },
  {
    // The schemer.
    plans: [
      { name: 'The long watch', firstPct: 115, everyPct: 110, startPct: 130, armyPct: 115, mix: [80, 20, 0], moreTowers: 2, moreSky: 4, prayers: 4, outnumberedPct: 85, loves: [SPELL_DRAKE, SPELL_WARD, SPELL_SPEAR] },
      { name: 'Fire from the sky', firstPct: 105, everyPct: 105, startPct: 115, armyPct: 115, mix: [80, 20, 0], moreTowers: 1, moreSky: 2, prayers: 6, loves: [SPELL_EMBERS, SPELL_MOUNTAIN, SPELL_DRAKE] },
      { name: 'Drowned lands', firstPct: 100, everyPct: 100, startPct: 110, armyPct: 115, mix: [85, 15, 0], moreTowers: 1, prayers: 4, feint: true, loves: [SPELL_HUNGER, SPELL_SPEAR, SPELL_WIND] },
    ],
  },
];

const pct = (n: number, p = 100): number => Math.max(1, Math.trunc((n * p) / 100));

/** A difficulty's numbers changed by a plan (level: 0 Easy .. 2 Hard). */
export function planned(base: Tune, plan: Plan, level: number): Tune {
  // Its lodges, the one it uses most first; as many kinds as its difficulty runs.
  const kinds = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH].map((lodge, k) => ({ lodge, share: plan.mix[k], k })).filter((x) => x.share > 0).sort((a, b) => b.share - a.share || a.k - b.k).slice(0, base.lodges.length);
  const whole = kinds.reduce((n, x) => n + x.share, 0);
  const mix = [0, 0, 0, 0, 0];
  for (const x of kinds) mix[x.k + 1] = Math.trunc((x.share * 100) / whole);
  const spells = [...base.spells, ...(level > 0 ? plan.loves.filter((s) => !base.spells.includes(s)) : [])];
  return {
    ...base,
    firstWave: pct(base.firstWave, plan.firstPct),
    waveEvery: pct(base.waveEvery, plan.everyPct),
    waveStart: Math.max(4, pct(base.waveStart, plan.startPct)),
    waveMax: pct(base.waveMax, plan.maxPct),
    armyPct: Math.min(60, pct(base.armyPct, plan.armyPct)),
    lodges: kinds.map((x) => x.lodge),
    mix,
    shades: base.shades ? base.shades + (plan.moreShades ?? 0) : plan.moreShades ? 1 : 0,
    shadeAt: pct(base.shadeAt || 40, plan.shadeAtPct),
    towers: base.towers + (plan.moreTowers ?? 0),
    prayers: base.prayers + (plan.prayers ?? 0),
    charging: base.charging + (plan.prayers && level > 0 ? 1 : 0),
    sky: base.sky ? base.sky + (plan.moreSky ?? 0) : 0,
    outnumbered: pct(base.outnumbered, plan.outnumberedPct),
    raids: plan.raids ? plan.raids === 'all' : base.raids,
    nightRaids: base.nightRaids && plan.night !== false,
    spells,
  };
}

/** What a rival is like in this match: whose nature it has, and which of its plans it starts with. */
export interface Character {
  readonly nature: number;
  readonly plan: number;
}

/** A whole number from 0 to n - 1, mixed from two others. */
function pick(a: number, b: number, n: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 13;
  return (h >>> 0) % n;
}

/**
 * The character of the rival of a village: its tribe's own nature, or with `surprise` anyone's. `luck` is the setup's
 * number, different for every match.
 */
export function characterOf(seed: number, luck: number, village: number, surprise = false): Character {
  const key = Math.imul(seed, 7919) + luck;
  const nature = surprise ? pick(key, village + 40, NATURES.length) : village % NATURES.length;
  return { nature, plan: pick(key, village, NATURES[nature].plans.length) };
}

