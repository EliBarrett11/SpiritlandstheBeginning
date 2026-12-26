/**
 * Step 158 (Elliott): the land and the sky help certain spells. Pure, integer-only.
 *
 * - The ground a spell lands on makes it STRONG_PCT per cent as wide, long or heavy (strongOn).
 * - The sky over a Spiritcaller makes a spell charge at FAST_PCT per cent of its pace (chargesIn), and fire spells at
 *   SLOW_PCT in rain or snow (slowedIn).
 * - A Sky Spear that lands in a thunderstorm jumps to STORM_CHAIN people instead of LAND.spear.chainN.
 *
 * Every spell still works everywhere, and both sides live by the same rules.
 */
import { ASHLANDS, FROSTMOOR, GOLDGRASS, GREENWILD, GREENWOOD, MIREFEN, SALTSHORE, STONECROWN, SUNSCAR, TERRAINS } from './planetSettings';
import { SKY_ASH, SKY_NIGHT, SKY_RAIN, SKY_SAND, SKY_SNOW, SKY_STORM } from './skyKinds';
import { SPELL_COUNT, SPELL_EMBERS, SPELL_FEVER, SPELL_HOST, SPELL_HUNGER, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_RAPTOR, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WIND } from './spells';

export const STRONG_PCT = 125, FAST_PCT = 150, SLOW_PCT = 67;
export const STORM_CHAIN = 5;
/** The terrains a spell is stronger on. (Functions, not tables: spells.ts reads this file while it loads.) */
export function strongOn(spell: number): readonly number[] {
  switch (spell) {
    case SPELL_EMBERS:
    case SPELL_MOUNTAIN: return [ASHLANDS];
    case SPELL_HUNGER: return [MIREFEN, SALTSHORE];
    case SPELL_SWARM: return [GREENWILD, MIREFEN];
    case SPELL_WIND: return [SUNSCAR, GOLDGRASS];
    case SPELL_QUAKE: return [STONECROWN];
    case SPELL_VEIL: return [MIREFEN];
    case SPELL_TRANCE: return [GREENWOOD];
    case SPELL_RAPTOR: return [STONECROWN];
    case SPELL_FEVER: return [GOLDGRASS];
    case SPELL_HOST: return [FROSTMOOR];
    default: return [];
  }
}
/** The skies a spell charges faster under, and slower (SKY_ bits). */
export function chargesIn(spell: number): number {
  switch (spell) {
    case SPELL_SPEAR:
    case SPELL_FEVER: return SKY_STORM;
    case SPELL_WIND: return SKY_SAND;
    case SPELL_HUNGER:
    case SPELL_VEIL: return SKY_RAIN;
    case SPELL_EMBERS: return SKY_ASH;
    case SPELL_RAPTOR: return SKY_NIGHT;
    case SPELL_HOST: return SKY_SNOW;
    default: return 0;
  }
}
export const slowedIn = (spell: number): number => (spell === SPELL_EMBERS ? SKY_RAIN | SKY_SNOW : 0);

/** Step 159: whether that ground makes a spell last longer (or, step 165, brings more) rather than reach wider (its target circle stays as it is). */
export const lastsLonger = (spell: number): boolean => spell === SPELL_VEIL || spell === SPELL_RAPTOR || spell === SPELL_FEVER || spell === SPELL_HOST;

/** How strong a spell is on a terrain (per cent). */
export const strengthOn = (spell: number, terrain: number): number => (strongOn(spell).includes(terrain) ? STRONG_PCT : 100);

/** How fast a spell charges under a sky (per cent). */
export function chargePct(spell: number, sky: number): number {
  if (sky & chargesIn(spell)) return FAST_PCT;
  return sky & slowedIn(spell) ? SLOW_PCT : 100;
}

/** Every spell's pace under a sky. */
export const chargeRates = (sky: number): number[] => Array.from({ length: SPELL_COUNT }, (_, s) => chargePct(s, sky));


const SKY_WORDS: readonly (readonly [number, string])[] = [[SKY_STORM, 'a thunderstorm'], [SKY_SAND, 'a sandstorm'], [SKY_ASH, 'falling ash'], [SKY_RAIN, 'rain'], [SKY_SNOW, 'snow']];
/** The skies in these bits, in words. */
export const skyWords = (bits: number): string => SKY_WORDS.filter(([b]) => bits & b).map(([, w]) => w).join(' or ');

/** What a spell gains on ground that makes it stronger, in words. */
function gain(spell: number): string {
  switch (spell) {
    case SPELL_EMBERS: return '25% wider';
    case SPELL_MOUNTAIN: return '25% more lava, for longer';
    case SPELL_HUNGER: return '25% wider';
    case SPELL_SWARM:
    case SPELL_TRANCE: return '25% wider';
    case SPELL_WIND: return 'travels 25% further';
    case SPELL_QUAKE: return 'shakes 25% wider';
    case SPELL_VEIL:
    case SPELL_FEVER: return 'lasts 25% longer';
    case SPELL_RAPTOR: return 'hunts 25% longer';
    case SPELL_HOST: return 'two more warriors';
    default: return '';
  }
}

/** For the spell's card: where it is stronger and what the sky does to it ('' for a spell neither touches). */
export function natureText(spell: number): string {
  const out: string[] = [], on = strongOn(spell), fast = chargesIn(spell), slow = slowedIn(spell);
  if (on.length) out.push(`On ${on.map((t) => TERRAINS[t].name).join(' or ')}: ${gain(spell)}.`);
  if (spell === SPELL_SPEAR) out.push(`In a thunderstorm: jumps on to ${STORM_CHAIN} people.`);
  if (fast === SKY_NIGHT) out.push('Charges 50% faster while it is night where your Spiritcaller stands.');
  else if (fast) out.push(`Charges 50% faster with ${skyWords(fast)} over your Spiritcaller${slow ? `, a third slower in ${skyWords(slow)}` : ''}.`);
  return out.join(' ');
}

/** For the target circle: what this spell gains where it is aimed ('' for nothing). */
export function aimText(spell: number, terrain: number, sky: number): string {
  if (spell === SPELL_SPEAR) return sky & SKY_STORM ? `Thunderstorm: jumps to ${STORM_CHAIN} people` : '';
  return strengthOn(spell, terrain) > 100 ? `${TERRAINS[terrain].name}: ${gain(spell)}` : '';
}
