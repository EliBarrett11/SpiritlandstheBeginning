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
}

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
  const strength = (f.strength / 100) * smooth(0, WEATHER.buildTicks, age) * smooth(WEATHER.lifeTicks, WEATHER.lifeTicks - WEATHER.buildTicks, age);
  return { dir: [p[0] / l, p[1] / l, p[2] / l], radiusM: f.radiusM, strength };
}

/** How deep inside a front a direction lies: 1 at its centre, 0 at its rim, below 0 outside. */
export function depthIn(f: FrontNow, dir: readonly number[]): number {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const c = Math.cos(f.radiusM / PLANET_RADIUS_M);
  return ((dir[0] * f.dir[0] + dir[1] * f.dir[1] + dir[2] * f.dir[2]) / l - c) / (1 - c);
}

/** The depths between which the cloud thickens from nothing to whole. */
export const CLOUD_RIM = [0, 0.5] as const;

/** Cloud cover at a direction, 0..1 (the heaviest front there; without the ragged edge the shader draws). */
export function coverAt(fronts: readonly FrontNow[], dir: readonly number[]): number {
  let c = 0;
  for (const f of fronts) c = Math.max(c, smooth(CLOUD_RIM[0], CLOUD_RIM[1], depthIn(f, dir)) * f.strength);
  return c;
}

export type SkyState = 'clear' | 'gathering' | 'overcast' | 'clearing';

/** The sky in a word, from the cover now and a little later. */
export function skyState(now: number, soon: number): SkyState {
  if (now >= 0.5) return 'overcast';
  if (now < 0.06 && soon < 0.06) return 'clear';
  return soon >= now ? 'gathering' : 'clearing';
}
