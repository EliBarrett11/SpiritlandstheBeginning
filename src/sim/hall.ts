/**
 * Step 64: the Hall of the First Ones, the second ancient site (Elliott's design, 2026-12-19). Pure, integer-only.
 *
 *  - One per map, somewhere hard for every tribe to reach: an ancient ring of pillars on top of a sheer rock, 10 m
 *    above everything round it (cliffs too steep to walk). It stands far from the villages, about as far from village
 *    sites 0, 1 and 2 (opposite site 3, the last to be used). A Spiritcaller gets up by balloon, Rising Path, Spirit
 *    Step or by levelling a way.
 *  - A Spiritcaller kneels at its altar and prays for 30 s (leaving starts it over). Then she is blessed until she dies:
 *    faster (+20 %), tougher (a third less damage) and her spells reach further (+25 %).
 *  - Each tribe can be blessed there once a match.
 *
 * The rock is raised and the hall placed by units.ts (which owns the point graph and the obstacles).
 */

export const HALL_RULES = {
  /** A praying Spiritcaller's actId at the Hall (never a building id or a Watcher Head's). */
  actId: 2_000_000,
  /** Prayer needed (ticks: 30 s). */
  prayTicks: 300,
  /** How often the prayer is counted (ticks). */
  every: 5,
  /** The blessing: her speed (%), the damage she takes (%), her spells' reach (%). */
  speedPct: 120,
  hurtPct: 65,
  rangePct: 125,
  /** The rock: flat top radius, where its cliffs meet the land again, and how far its top stands above the highest
   * ground round it (cm). Placement: no tree or boulder within clearCm; searched within searchCm of its ideal spot. */
  topCm: 950,
  footCm: 1350,
  riseCm: 1000,
  /** Step 64b, the rock's shape (cm): flat out to flatCm, its edge (topCm, wandering) rounds down edgeCm; the cliff
   * drops from it to a talus of scree heaped talusUpCm against it, easing out into the land over talusCm. */
  flatCm: 800,
  edgeCm: 40,
  talusUpCm: 450,
  talusCm: 1700,
  clearCm: 1500,
  searchCm: 5000,
  /** The ring of pillars (radius, count, each pillar's radius for walking) and the altar (cm). */
  ringCm: 560,
  pillars: 8,
  pillarCm: 55,
  altarCm: 80,
  /** Where she kneels: this far in front of the altar's middle (cm); she must be within kneelCm of it to pray. */
  kneelFromCm: 190,
  kneelCm: 120,
} as const;

export interface Hall {
  /** Its grid point and sphere position (the altar's middle). */
  readonly point: number;
  readonly p: readonly [number, number, number];
  /** The rock's top height (cm). */
  readonly topH: number;
  /** Which way it faces (0..359 degrees; the renderer's, and where she kneels). */
  readonly turn: number;
  /** Per village: prayer so far (ticks), whether it has been blessed this match, the blessed Spiritcaller's id (-1). */
  readonly prayer: number[];
  readonly used: boolean[];
  readonly blessed: number[];
  /** Blessings given (village, tick), newest last (the renderer's burst). */
  readonly given: { village: number; tick: number }[];
}

export function newHall(point: number, p: readonly [number, number, number], topH: number, turn: number, villages: number): Hall {
  return {
    point, p, topH, turn,
    prayer: new Array(villages).fill(0), used: new Array(villages).fill(false), blessed: new Array(villages).fill(-1), given: [],
  };
}

/** Whether Spiritcaller `id` of village v is blessed. */
export function isBlessed(h: Hall | null, v: number, id: number): boolean {
  return !!h && v >= 0 && v < h.blessed.length && h.blessed[v] === id;
}

export function hallChecksum(h: Hall | null, mix: (v: number) => void): void {
  if (!h) return mix(-1);
  mix(h.point); mix(h.topH);
  for (let v = 0; v < h.prayer.length; v++) { mix(h.prayer[v]); mix(h.used[v] ? 1 : 0); mix(h.blessed[v]); }
  mix(h.given.length);
}
