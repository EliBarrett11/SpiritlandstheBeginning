/**
 * Step 8: the day clock in the rules. One integer: the time of day at home in game seconds (0..DAY_S-1), and how
 * many game seconds pass per 10 Hz tick (0 = the clock stands still). The renderer's sun, moon and stars follow it;
 * the debug keys set it through a command. Pure and integer-only.
 *
 * The times below are for home's day (latitude 42, the equinox: sunrise 6:00, sunset 18:00). The sun is about 5
 * degrees above the horizon at 17:33 (it sinks about 11 degrees an hour there), so dusk starts at 17:35.
 */
export const DAY_S = 86400;
export const HOUR_S = 3600;
/** One full day in 8 real minutes (the T key): 18 game seconds per tick. */
export const RATE_DAY = 18;
/** "Evening into night": 16:30 to 23:00 in about 90 real seconds: 26 game seconds per tick. */
export const RATE_EVENING = 26;

export const CLOCK = {
  /** The scene starts in the late afternoon (the key art's light). */
  start: 16 * HOUR_S + 30 * 60,
  /** Dusk (the sun below about 5 degrees): Kin start for the Campfire over the next 40 minutes. */
  dusk: 17 * HOUR_S + 35 * 60,
  duskSpread: 40 * 60,
  /** Kin away from the fire start home from 21:30 (over 75 minutes); those at the fire from 22:00 (over an hour). */
  homeOthers: 21 * HOUR_S + 30 * 60,
  homeOthersSpread: 75 * 60,
  homeFire: 22 * HOUR_S,
  homeFireSpread: 60 * 60,
  /** Morning: Kin come out of their Huts between 6:00 and 7:00. */
  dawn: 6 * HOUR_S,
  dawnSpread: 60 * 60,
  /** Hut lights: lit from 17:45; two in three go out one by one between 22:00 and 23:45, the rest burn all night. */
  lightsOn: 17 * HOUR_S + 45 * 60,
  lightsOutFrom: 22 * HOUR_S,
  lightsOutSpread: 105 * 60,
  lightsOff: 6 * HOUR_S + 15 * 60,
} as const;

/** Seconds since midnight from hours and minutes (both integers). */
export const hm = (h: number, m = 0): number => h * HOUR_S + m * 60;

/**
 * Whether time `s` lies in the evening window [from, to) that may wrap past midnight. All the evening's windows run
 * from some time in the afternoon or evening to some time before the next noon, so they are measured from noon.
 */
export function inWindow(s: number, from: number, to: number): boolean {
  const n = (x: number): number => (x - 12 * HOUR_S + DAY_S) % DAY_S;
  return n(s) >= n(from) && n(s) < n(to);
}

/** A small integer hash (for per-person and per-Hut times that stay the same every run). */
export function hash32(x: number, salt: number): number {
  let h = Math.imul((x ^ salt) | 0, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Whether a Hut's light is on at time s (its id seeds when it goes out). Not every Hut is lit (about 1 in 8 stays
 * dark), two in three of the lit ones go out between 22:00 and 23:45, and the rest burn till morning.
 */
export function hutLit(id: number, s: number): boolean {
  const h = hash32(id, 0x51ed);
  if (h % 8 === 0) return false;
  if (!inWindow(s, CLOCK.lightsOn, CLOCK.lightsOff)) return false;
  if (h % 3 === 0) return true;
  const out = CLOCK.lightsOutFrom + (hash32(id, 0x0f17) % CLOCK.lightsOutSpread);
  return !inWindow(s, out, CLOCK.lightsOff);
}

export class DayClock {
  /** Game seconds since midnight. */
  s: number = CLOCK.start;
  /** Game seconds per tick (0: stands still). */
  rate = 0;

  set(s: number, rate: number): void {
    this.s = ((s | 0) % DAY_S + DAY_S) % DAY_S;
    this.rate = Math.max(0, Math.min(3600, rate | 0));
  }

  step(): void {
    this.s = (this.s + this.rate) % DAY_S;
  }
}
