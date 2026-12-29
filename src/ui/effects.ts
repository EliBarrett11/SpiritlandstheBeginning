/**
 * Step 198: the sounds of what people do and of what happens, as plain numbers (pure, tested; sound.ts plays them,
 * src/render/happenings.ts says when). They lead: the world's own sounds lie under them, the music under both.
 *
 * Nothing here may import anything that derives from the planet's size (the title loads it; test/front103.test.ts).
 */
const db = (d: number): number => 10 ** (d / 20);

export interface Effect {
  /** How many files there are of it (never the same twice running). */
  files: number;
  gain: number;
  /** From this height it is half as loud, m (0: not a sound of the world, always as loud). */
  high: number;
  /** Not again within this long, s; and no more than this many at once. */
  gap: number;
  most: number;
}
const e = (files: number, loud: number, high: number, gap: number, most: number): Effect => ({ files, gain: db(loud), high, gap, most });

export const EFFECTS = {
  // Work.
  chop: e(4, -5, 70, 0.07, 5), hammer: e(4, -7, 65, 0.07, 5), dig: e(3, -5, 55, 0.09, 3), timber: e(2, -1, 120, 0.3, 3),
  // Feet (near ones only).
  step: e(5, -21, 14, 0.05, 5), wade: e(3, -11, 25, 0.08, 4),
  // Fights.
  cut: e(4, -4, 95, 0.05, 6), thump: e(4, -1, 90, 0.05, 6), shield: e(3, -3, 100, 0.06, 4), hew: e(3, -4, 95, 0.09, 4), body: e(3, -4, 80, 0.08, 4),
  splash: e(3, -5, 85, 0.12, 3), hurl: e(3, -8, 95, 0.07, 4), blast: e(4, 0, 150, 0.06, 5),
  // Buildings.
  raised: e(1, -3, 130, 0.5, 2), collapse: e(2, 1, 170, 0.3, 3), alight: e(1, -4, 110, 0.6, 2),
  // Spells: her call, and what comes of it.
  call: e(2, -4, 140, 0.3, 2), earth: e(2, 2, 260, 0.6, 3), settle: e(2, 2, 200, 0.4, 2), grind: e(2, 2, 240, 0.6, 2), slam: e(2, 4, 260, 0.3, 2), wings: e(2, -3, 140, 0.3, 2), choir: e(2, 1, 200, 0.5, 2), join: e(2, 0, 170, 0.4, 2), whisper: e(2, 0, 150, 0.5, 2), hush: e(2, -1, 160, 0.5, 2), growl: e(2, 0, 140, 0.25, 3), water: e(2, 0, 200, 0.6, 2), twister: e(2, 0, 220, 0.5, 2), embers: e(1, 0, 200, 0.5, 2),
  swarm: e(2, -3, 110, 0.5, 2), stir: e(2, -1, 150, 0.4, 2), sting: e(2, 2, 220, 0.4, 2),
  warbeat: e(2, 1, 180, 0.4, 2), warroar: e(2, 3, 260, 0.6, 2), wardrum: e(2, -4, 110, 0.5, 2), warlast: e(1, -4, 110, 0.5, 2), strike: e(3, 0, 170, 0.06, 4), bolt: e(2, -1, 170, 0.2, 3), spear: e(2, 3, 260, 0.2, 2), star: e(1, 1, 260, 0.5, 1), bless: e(2, -4, 140, 0.3, 2),
  curse: e(2, -2, 150, 0.3, 2), leap: e(1, -3, 140, 0.3, 2), roar: e(2, 0, 220, 1, 2), great: e(1, 2, 0, 4, 1), swayed: e(1, -9, 80, 0.4, 2),
  // The player's own hand, and news.
  click: e(2, -16, 0, 0.04, 2), pick: e(2, -9, 0, 0.08, 1), order: e(2, -7, 0, 0.1, 1), place: e(1, -5, 0, 0.1, 1),
  good: e(1, -6, 0, 2, 1), note: e(1, -6, 0, 2, 1), warn: e(2, -2, 0, 5, 1), omen: e(1, -1, 0, 5, 1), won: e(1, 0, 0, 5, 1), lost: e(1, -2, 0, 5, 1),
  // Sky Spear's cast.
  skycall: e(2, 0, 240, 0.4, 2),
  // Spirit Ward: the ring drawn, the guardian, a blow met, one held who would have been thrown, the end.
  beadring: e(2, -2, 150, 0.4, 2), guardian: e(2, 1, 200, 0.5, 2), hideknock: e(4, -2, 110, 0.06, 4), heldfast: e(2, 1, 170, 0.25, 2), unweave: e(2, -5, 100, 0.5, 2),
  // Wasting Fever: her palm, the spirit's breath, the sick, and one of them well again.
  dustblow: e(2, -4, 110, 0.4, 2), plague: e(2, 1, 200, 0.5, 2), cough: e(5, -7, 70, 0.22, 3), lastdust: e(2, -8, 70, 0.4, 2),
} satisfies Record<string, Effect>;
export type EffectName = keyof typeof EFFECTS;
export const EFFECT_NAMES = Object.keys(EFFECTS) as EffectName[];
/** The most of them at once, whatever happens. */
export const AT_ONCE = 22;

export interface Heard { gain: number; pan: number }

/**
 * How a sound of the world reaches the player: `along` m from where the camera looks, `side` of that to the right (m),
 * with the camera `altitude` m up. What is on the screen is heard, what is well off it is not; higher up, less.
 */
export function reach(name: EffectName, along: number, side: number, altitude: number): Heard {
  const E = EFFECTS[name];
  if (!E.high) return { gain: E.gain, pan: 0 };
  const full = 6 + 0.35 * altitude, gone = 25 + 1.3 * altitude + 0.35 * E.high;
  const t = Math.min(1, Math.max(0, (along - full) / (gone - full))), up = altitude / E.high;
  return { gain: (E.gain * (1 - t) ** 2) / (1 + up * up), pan: Math.max(-0.85, Math.min(0.85, side / (12 + 0.8 * altitude))) };
}
