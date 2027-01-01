/**
 * Step 100 (weather step 1): the fronts as they look right now. Plain numbers (no Three.js), so the tests, the minimap
 * and the badge share it with the shaders (weather.ts).
 */
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { WEATHER, type Front } from '../sim/weather';

export interface FrontNow {
  /** Unit direction of its centre. */
  dir: [number, number, number];
  radiusM: number;
  /** 0 (not there) .. 1 (at its heaviest). */
  strength: number;
  /** Step 101: the way it travels (unit, tangent at its centre), and how wet it leaves the land (1; dries at its end). */
  way: [number, number, number];
  wet: number;
  /** How much of the land under it gets rain (0..1), and how broken its cloud is (sun through the gaps, 0..1). */
  rain: number;
  gaps: number;
  /** Step 109: how thick its cloud is (0..1; thin over desert), and how much of what falls where the camera looks is snow (0..1). */
  cloud: number;
  snow: number;
  /** Step 156: how much of a thunderstorm it is now (0 none .. 1). */
  storm: number;
  /** Step 281: how much of a rare event it is now (0 none .. 1), and how much of the land under it is Sunscar's sand (0..1). */
  rare: number;
  sand: number;
  /** Step 285: how much of the northern lights it brings now (0..1; aurora.ts northOf). */
  north: number;
  /** The Ashlands' ash storm: how much of one it is now (0..1). */
  soot: number;
  /** Frostmoor's blizzard: how much of one it is now (0..1; by night it is northern lights instead). */
  white: number;
  /** Greenwild's monsoon: how much of one it is now (0..1). */
  pour: number;
  /** Goldgrass's dry lightning: how much of it there is now (0..1). */
  dry: number;
  /** Mirefen's ghost fog: how much of it there is now (0..1). */
  ghost: number;
  /** Emberleaf's leaf gale: how much of one it is now (0..1). */
  gale: number;
  /** Stonecrown's hailstorm: how much of one it is now (0..1). */
  hail: number;
  /** The sea squall (Saltshore and the open sea): how much of one it is now (0..1). */
  squall: number;
}

/** The part of a front's radius that rains, and how far behind it the land has dried (m: about 2 minutes at 1 m/s). */
export const RAIN_CORE = 0.8;
export const DRY_M = 110;
/** Step 109: snow lies longer (about 3 minutes), and takes this long to settle as the front comes over (m). */
export const MELT_M = 170, SNOW_LEAD_M = 50;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A front at a tick (fractions welcome): its centre, gliding between the points of its way, and how heavy it is. */
export function frontAt(f: Front, tick: number): FrontNow {
  const age = Math.min(WEATHER.lifeTicks, Math.max(0, tick - f.startTick));
  const s = (age / WEATHER.lifeTicks) * (f.way.length - 1);
  const k = Math.min(f.way.length - 2, Math.floor(s)), t = s - k;
  const a = f.way[k], b = f.way[k + 1];
  const p = [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * t);
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  // (Step 156: a thunderstorm always grows to full strength.)
  const life = smooth(0, WEATHER.buildTicks, age) * smooth(WEATHER.lifeTicks, WEATHER.lifeTicks - WEATHER.buildTicks, age);
  const strength = (f.storm ? 1 : f.strength / 100) * life;
  const dir: [number, number, number] = [p[0] / l, p[1] / l, p[2] / l];
  const wet = smooth(0, WEATHER.buildTicks, age) * smooth(WEATHER.lifeTicks, WEATHER.lifeTicks - 900, age);
  return { dir, radiusM: f.radiusM, strength, way: tangent([b[0] - a[0], b[1] - a[1], b[2] - a[2]], dir), wet, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: f.storm ? life : 0, rare: f.rare ? life : 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0 };
}

/** v as a unit direction along the ground at `up`. */
export function tangent(v: readonly number[], up: readonly number[]): [number, number, number] {
  const k = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
  const t = [v[0] - up[0] * k, v[1] - up[1] * k, v[2] - up[2] * k];
  const l = Math.hypot(t[0], t[1], t[2]) || 1;
  return [t[0] / l, t[1] / l, t[2] / l];
}

/**
 * Step 101: how wet (0..1) rain has left the ground at a direction: quickly wet as the rain comes over, then drying
 * behind it. Worked out from where the front is and the way it came (it travels at a steady pace), so nothing has to be
 * remembered. The shader's version is weather.ts wetTrail.
 */
export function wetAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  return left(fronts, dir, 12, DRY_M, (f) => f.rain);
}

/** Step 109: how much snow lies at a direction (0..1), the same way. */
export function snowAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  return left(fronts, dir, SNOW_LEAD_M, MELT_M, (f) => f.snow);
}

/** Metres through the planet (its flat distance) to metres over the ground, near enough up to a quarter of the way round. */
const arc = (x: number): number => { const q = (x / PLANET_RADIUS_M) ** 2; return x * (1 + q * (1 / 6 + q * 0.075)); };

function left(fronts: readonly FrontNow[], dir: readonly number[], lead: number, gone: number, share: (f: FrontNow) => number): number {
  let w = 0;
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  for (const f of fronts) {
    const side = cross(f.way, f.dir);
    const along = (a: readonly number[]): number => ((dir[0] * a[0] + dir[1] * a[1] + dir[2] * a[2]) / l) * PLANET_RADIUS_M;
    if (along(f.dir) < 0) continue;
    const r = f.radiusM * RAIN_CORE, x = arc(along(f.way)), y = along(side);
    const half = Math.sqrt(Math.max(0, r * r - y * y));
    w = Math.max(w, smooth(half, half - lead, x) * Math.min(1, Math.max(0, (x + half + gone) / gone)) * smooth(r, r * 0.85, Math.abs(y)) * f.wet * share(f));
  }
  return w;
}

const cross = (a: readonly number[], b: readonly number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rain falling at a direction, 0..1. */
export function rainAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  return fallAt(fronts, dir) * (fronts[0]?.rain ?? 0);
}

/** Step 109: how much falls there, whatever it is (the shader's: weather.ts fallAt). */
export function fallAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  let r = 0;
  for (const f of fronts) r = Math.max(r, smooth(RAIN_DEPTH[0], RAIN_DEPTH[1], depthIn(f, dir)) * smooth(0.3, 0.7, f.strength));
  return r;
}
export const RAIN_DEPTH = [0.2, 0.55] as const;

/** How deep inside a front a direction lies: 1 at its centre, 0 at its rim, below 0 outside. */
export function depthIn(f: FrontNow, dir: readonly number[]): number {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const c = Math.cos(f.radiusM / PLANET_RADIUS_M);
  return ((dir[0] * f.dir[0] + dir[1] * f.dir[1] + dir[2] * f.dir[2]) / l - c) / (1 - c);
}

/** Step 156: how much of a thunderstorm stands over a direction, 0..1 (inside its rain, so the badge and what is seen agree). */
export function stormAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  let s = 0;
  for (const f of fronts) if (f.storm > 0) s = Math.max(s, smooth(RAIN_DEPTH[0], RAIN_DEPTH[1], depthIn(f, dir)) * smooth(0.3, 0.7, f.storm));
  return s;
}

/** Step 281: how much of a wall of sand (and the orange light in it) is over a direction, 0..1. */
export function wallAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  let s = 0;
  for (const f of fronts) if (f.rare * f.sand > 0) s = Math.max(s, smooth(WALL_DEPTH[0], WALL_DEPTH[1], depthIn(f, dir)) * smooth(0.1, 0.7, f.rare) * smooth(0.1, 0.5, f.sand));
  return s;
}
/** How much of an ash storm (or a blizzard, a monsoon, dry lightning, ghost fog, a leaf gale, a hailstorm, a squall) is over a direction, 0..1 (inside what falls from it, so the badge and what is seen agree). */
const under = (fronts: readonly FrontNow[], dir: readonly number[], much: 'soot' | 'white' | 'pour' | 'dry' | 'ghost' | 'gale' | 'hail' | 'squall'): number => {
  let s = 0;
  for (const f of fronts) if (f[much] > 0) s = Math.max(s, smooth(RAIN_DEPTH[0], RAIN_DEPTH[1], depthIn(f, dir)) * smooth(0.2, 0.7, f[much]));
  return s;
};
export const sootAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'soot');
export const whiteAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'white');
export const pourAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'pour');
export const dryAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'dry');
export const ghostAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'ghost');
export const galeAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'gale');
export const hailAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'hail');
export const squallAt = (fronts: readonly FrontNow[], dir: readonly number[]): number => under(fronts, dir, 'squall');
export const WALL_DEPTH = [0, 0.45] as const;

/** The depths between which the cloud thickens from nothing to whole. */
export const CLOUD_RIM = [0, 0.5] as const;

/** Cloud cover at a direction, 0..1 (the heaviest front there; without the ragged edge the shader draws). */
export function coverAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  let c = 0;
  for (const f of fronts) c = Math.max(c, smooth(CLOUD_RIM[0], CLOUD_RIM[1], depthIn(f, dir)) * f.strength * f.cloud);
  return c;
}

export type SkyState = 'clear' | 'gathering' | 'overcast' | 'clearing' | 'rain' | 'snow' | 'sand' | 'wind' | 'drizzle' | 'ash' | 'leaves' | 'peaks' | 'storm' | 'wall' | 'lights' | 'ashstorm' | 'blizzard' | 'monsoon' | 'drystorm' | 'ghostfog' | 'leafgale' | 'hailstorm' | 'squall';

/** The sky in a word, from the cover now and a little later. */
export function skyState(now: number, soon: number): SkyState {
  if (now >= 0.5) return 'overcast';
  if (now < 0.06 && soon < 0.06) return 'clear';
  return soon >= now ? 'gathering' : 'clearing';
}
