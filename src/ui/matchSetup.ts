/**
 * Step 103: the match setup's choices as plain data: what they are, and how they are read from and written to the page's
 * address (so Restart, Leave, a saved match and a shared link all keep them). No DOM and no world: used by the setup
 * screen (before the game loads), by main.ts and by tests. May not import anything that derives from the planet's size
 * (see src/sim/matchOptions.ts).
 */
import { BUILD } from '../sim/economy';
import { DEFAULT_SEED, WEATHER_CALM, WILD_NORMAL } from '../sim/matchOptions';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { CLASSIC, isClassic, parsePlanetCode, settingsCode, type PlanetSettings } from '../sim/planetSettings';

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): number[] => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Metres round the planet between two directions (on this planet, or one of radius r). */
export const arcM = (a: readonly number[], b: readonly number[], r = PLANET_RADIUS_M): number => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * r;

export const SPEEDS = [1, 2, 4] as const;
/** Step 18: the choices made on the setup screen before a match. */
export interface MatchSetup {
  /** The map (the planet's seed). */
  seed: number;
  /** The rival's difficulty, 0 Easy .. 2 Hard. */
  level: number;
  /** How the rivals play: 0 each tribe its own way, 1 any tribe any way. */
  ways: number;
  /** A number drawn for each match: which of their plans the rivals pick (0: none drawn). */
  luck: number;
  /** The rival's village (0 .. 3, not yours) when there is one rival. */
  rival: number;
  /** Step 43: your tribe (village) 0 Bison, 1 Lion, 2 Serpent, 3 Owl. */
  tribe: number;
  /** Step 43: how many computer rivals (1 .. 3; 2 or 3 is a free-for-all against the nearest sites). */
  ais: number;
  /** Step 43: each tribe's population limit (50, 100, 150 or 200). */
  pop: number;
  /** Step 80: wild men in the world: 0 None, 1 Few, 2 Normal, 3 Many. */
  wild: number;
  /** Step 100: the weather: 0 Off, 1 Calm, 2 Wild. */
  weather: number;
  fog: boolean;
  /** 0 Standard start, 1 Large (START_SIZES). */
  start: number;
  /** Game speed at the start (1, 2 or 4). */
  speed: number;
  /** Terrain types update (P1): the Planet panel's settings (water, mountains, landmarks, the terrain mix). */
  planet: PlanetSettings;
}

export const START_SIZES = [
  { name: 'Standard', kin: 16, huts: 4, wood: 5 },
  { name: 'Large', kin: 24, huts: 6, wood: 20 },
] as const;
/** Step 43: the population limits on offer (people per tribe). */
export const POP_LIMITS = [50, 100, 150, 200] as const;
/** Step 196: the limit a new match starts from: larger tribes with one rival, 100 with more. */
export const defaultPop = (ais: number): number => (ais > 1 ? BUILD.popCap : 150);
/** Villages other than yours, nearest first. */
export function byDistanceFrom(villages: readonly (readonly number[])[], tribe: number): number[] {
  return villages.map((_, k) => k).filter((k) => k !== tribe).sort((a, b) => arcM(villages[tribe], villages[a]) - arcM(villages[tribe], villages[b]));
}
/** Step 43: the rival villages for a setup: the chosen one when there is one rival, else the nearest sites. */
export function rivalsOf(villages: readonly (readonly number[])[], c: Pick<MatchSetup, 'tribe' | 'ais' | 'rival'>): number[] {
  const order = byDistanceFrom(villages, c.tribe);
  if (c.ais <= 1) return [order.includes(c.rival) ? c.rival : order[0]];
  return order.slice(0, Math.min(c.ais, order.length));
}
/** A number for a new match (MatchSetup.luck). */
export const newLuck = (): number => 1 + Math.floor(Math.random() * 999999);
const LEVEL_PARAM = ['easy', 'normal', 'hard'];

/** The choices in an address. The rival is -1 when the address names none (the setup then takes the first other village). */
export function readSetup(q: URLSearchParams): MatchSetup {
  const oneOf = (key: string, allowed: readonly number[], other: number): number => {
    const v = q.get(key);
    return v !== null && allowed.includes(Number(v)) ? Number(v) : other;
  };
  const tribe = oneOf('tribe', [0, 1, 2, 3], 0);
  const rival = oneOf('rival', [0, 1, 2, 3], -1);
  return {
    seed: q.get('seed') === null ? DEFAULT_SEED : Number(q.get('seed')) | 0,
    level: LEVEL_PARAM.includes(q.get('ai') ?? '') ? LEVEL_PARAM.indexOf(q.get('ai')!) : 1,
    ways: q.get('ways') === 'any' ? 1 : 0,
    luck: Math.max(0, Number(q.get('luck')) | 0),
    rival: rival === tribe ? -1 : rival,
    tribe,
    ais: oneOf('ais', [2, 3], 1),
    pop: oneOf('pop', POP_LIMITS, defaultPop(oneOf('ais', [2, 3], 1))),
    wild: oneOf('wild', [0, 1, 2, 3], WILD_NORMAL),
    weather: oneOf('weather', [0, 1, 2], WEATHER_CALM),
    fog: q.get('fog') !== '0',
    start: q.get('village') === 'large' ? 1 : 0,
    speed: oneOf('speed', SPEEDS, 1),
    planet: parsePlanetCode(q.get('land') ?? '')?.settings ?? CLASSIC,
  };
}

/**
 * The address for these choices (`start`: straight into the match, else back at the title). Other parameters stay.
 * Tools' ?rivals= list fixes the sides: tribe and rivals are then left as they are.
 */
export function setupUrl(href: string, c: MatchSetup, start: boolean): string {
  const u = new URL(href);
  const put = (key: string, value: string | number, isDefault: boolean): void => {
    if (isDefault) u.searchParams.delete(key); else u.searchParams.set(key, String(value));
  };
  put('seed', c.seed, false);
  put('ai', LEVEL_PARAM[c.level], false);
  put('ways', 'any', c.ways === 0);
  put('luck', c.luck, c.luck === 0);
  if (u.searchParams.get('rivals') === null) {
    put('tribe', c.tribe, c.tribe === 0);
    put('ais', c.ais, c.ais <= 1);
    put('rival', c.rival, c.ais > 1 || c.rival < 0);
  }
  put('pop', c.pop, false);
  put('wild', c.wild, c.wild === WILD_NORMAL);
  put('weather', c.weather, c.weather === WEATHER_CALM);
  put('fog', 0, c.fog);
  put('village', 'large', c.start === 0);
  put('speed', c.speed, c.speed === 1);
  put('land', settingsCode(c.planet), isClassic(c.planet));
  u.searchParams.delete('title');
  put('start', 'match', !start);
  return u.toString();
}
