/**
 * Step 157: night in the rules. Pure, integer-only, deterministic.
 *
 * The sun circles the planet about one fixed axis, one day and night in NIGHT.dayTicks, so night travels round the
 * planet: it can be dark at one village and broad day at another. The drawing takes the axis and the length of the day
 * from here (render/timeOfDay.ts), so what looks dark is dark.
 *
 * In the dark (only in matches that ask for it: startMatch night):
 *  - people and buildings see less far (NIGHT.sightPct); Shades keep all their sight, and Watch Towers nearly all;
 *  - lit door torches, braziers and Campfires show their tribe the ground in their light. Enemies put torches out by
 *    coming close (torches.ts), which opens a dark way in until one of the tribe's Kin passes and lights them again;
 *  - Kin carry lanterns, and a lantern is seen from much further than a person in the dark (Vision.redo).
 * Nobody is stronger or weaker in a fight: the night's advantage is surprise.
 */
import { isqrt, SPHERE_UNITS } from './cube';

export const NIGHT = {
  /** One day and night: 10 minutes at 10 ticks a second (step 19: 5). */
  dayTicks: 6000,
  /** The hour at village 0 when a match begins. */
  startHour: 8,
  /** Night fades in between these heights of the sun (sin of its elevation, thousandths), as the night's light does. */
  fromMil: 60,
  fullMil: -160,
  /** From this many per cent of night on it counts as dark (lanterns, the rivals' plans, the notice). */
  darkPct: 50,
  /** What is left of sight in full night, per cent. */
  sightPct: 60,
  towerPct: 85,
  circlePct: 50,
  /** Other buildings: little but their own doorstep; their torches do the rest. In a region lit by a Campfire they see much further. */
  buildingPct: 25,
  litM: 24,
  /** How far the light of a door torch, a path brazier and a Campfire shows its tribe the ground, metres. */
  torchM: 12,
  brazierM: 14,
  fireM: 14,
  /** A lantern in the dark is seen from this far (m) by people, from towerGlowM by Watch Towers; and what its light shows round it. */
  glowM: 30,
  towerGlowM: 45,
  glowRingM: 4,
} as const;

type V3 = readonly [number, number, number];
const SCALE = 1 << 14;

/** sin of a half turn's part x of n (0..n), times SCALE (Bhaskara's formula: within 0.2 %). */
function halfSin(x: number, n: number): number {
  const q = x * (n - x);
  return Math.trunc((16 * q * SCALE) / (5 * n * n - 4 * q));
}
/** sin of a full turn's part t of n (n even), times SCALE. */
export function turnSin(t: number, n: number): number {
  const a = ((t % n) + n) % n, h = n / 2;
  return a < h ? halfSin(a, h) : -halfSin(a - h, h);
}

const dot = (a: V3 | readonly number[], b: V3 | readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function onSphere(v: V3): V3 {
  const l = Math.max(1, isqrt(dot(v, v)));
  return [Math.trunc((v[0] * SPHERE_UNITS) / l), Math.trunc((v[1] * SPHERE_UNITS) / l), Math.trunc((v[2] * SPHERE_UNITS) / l)];
}

/**
 * The turning axis for these villages: of all the grid's points, the one every village lies furthest from (as near the
 * axis's equator as can be), so each gets a full day and night. Village 0 lies on its north side.
 */
export function nightAxis(villages: readonly V3[], pos: Int32Array, count: number): V3 {
  let best = 0, bestScore = Infinity;
  for (let k = 0; k < count; k++) {
    const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
    if (y < 0) continue;
    let worst = 0;
    for (const v of villages) worst = Math.max(worst, Math.abs(x * v[0] + y * v[1] + z * v[2]));
    if (worst < bestScore) {
      bestScore = worst;
      best = k;
    }
  }
  const p: V3 = [pos[best * 3], pos[best * 3 + 1], pos[best * 3 + 2]];
  return dot(p, villages[0]) < 0 ? [-p[0], -p[1], -p[2]] : p;
}

export class Night {
  /** Whether the dark changes sight in this match. */
  on = false;
  /** The turning axis (radius SPHERE_UNITS). */
  readonly axis: V3;
  /** Under the noon sun on village 0's meridian, and east there. */
  private readonly noon: V3;
  private readonly east: V3;
  private sunTick = -1;
  private sunNow: V3 = [0, 0, 0];

  constructor(villages: readonly V3[], pos: Int32Array, count: number) {
    this.axis = nightAxis(villages, pos, count);
    const P = this.axis, h = villages[0], k = Math.trunc(dot(P, h) / SPHERE_UNITS);
    this.noon = onSphere([h[0] - Math.trunc((P[0] * k) / SPHERE_UNITS), h[1] - Math.trunc((P[1] * k) / SPHERE_UNITS), h[2] - Math.trunc((P[2] * k) / SPHERE_UNITS)]);
    const e = this.noon, c = (a: number, b: number): number => Math.trunc((P[a] * e[b] - P[b] * e[a]) / SPHERE_UNITS);
    this.east = onSphere([c(1, 2), c(2, 0), c(0, 1)]);
  }

  /** The direction to the sun on a tick (radius about SPHERE_UNITS). */
  sun(tick: number): V3 {
    if (tick === this.sunTick) return this.sunNow;
    const n = NIGHT.dayTicks;
    // The hour angle: 0 at noon on village 0's meridian.
    const t = tick + Math.trunc(((NIGHT.startHour - 12) * n) / 24);
    const s = turnSin(t, n), c = turnSin(t + n / 4, n);
    const at = (k: number): number => Math.trunc((this.noon[k] * c - this.east[k] * s) / SCALE);
    this.sunTick = tick;
    return (this.sunNow = [at(0), at(1), at(2)]);
  }

  /** How much it is night at a place on a tick, per cent: 0 by day, 100 in full night (whether or not the match uses it). */
  darkAt(p: readonly number[], tick: number): number {
    const mil = Math.trunc((dot(this.sun(tick), p) / SPHERE_UNITS) * 1000 / SPHERE_UNITS);
    return Math.max(0, Math.min(100, Math.trunc(((NIGHT.fromMil - mil) * 100) / (NIGHT.fromMil - NIGHT.fullMil))));
  }

  /** The same, 0 in a match without night. */
  at(p: readonly number[], tick: number): number {
    return this.on ? this.darkAt(p, tick) : 0;
  }

  checksum(mix: (v: number) => void): void {
    if (this.on) mix(0x157);
  }
}

/** A sight distance (m) in a place `dark` per cent night, for something that keeps `pct` per cent of it in full night. */
export function nightSight(sightM: number, pct: number, dark: number): number {
  return dark ? Math.trunc((sightM * (10000 - (100 - pct) * dark)) / 10000) : sightM;
}
