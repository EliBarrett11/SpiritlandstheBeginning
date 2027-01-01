/**
 * Step 103: the match setup's plain values (names, defaults), kept apart from the rules that use them: the title and the
 * setup screen run before the planet's size is known, so they may not load any module that derives from it
 * (planetConstants.ts; test/front103.test.ts checks this). Nothing may be imported here.
 */

/** Default planet seed (chosen for a good-looking headland at village 0). */
export const DEFAULT_SEED = 1;

/** The tribes by village (0 .. 3). */
export const TRIBE_NAMES = ['Bison', 'Lion', 'Serpent', 'Owl'] as const;

/** What the match setup says of how each tribe plays when a computer leads it (src/ai/nature.ts). */
export const TRIBE_WAYS = [
  'Bison build up, then march with a great army',
  'Lions raid early and often',
  'Serpents send Shades and come by night',
  'Owls sit behind their towers and save for terrible spells',
] as const;

/**
 * Step 298 (Elliott): the computer tribes' difficulty, weakest first: the names shown, what the address calls them, and the line
 * that says what to expect. How each plays: RIVAL in src/ai/rival.ts. Only the last has an advantage (WRATH_GIFT).
 */
export const LEVEL_NAMES = ['Gentle', 'Easy', 'Normal', 'Hard', 'Ruthless', "Spirit's Wrath"] as const;
export const LEVEL_KEYS = ['gentle', 'easy', 'normal', 'hard', 'ruthless', 'wrath'] as const;
export const LEVEL_WORDS = [
  'Comes late, in small bands, and is slow to react.',
  'Grows slowly and knows only a few spells.',
  'A fair fight.',
  'Larger armies, more often, and more spells.',
  'Wastes little and knows nearly every spell. No advantages.',
  'Ruthless, but with more Kin and logs, and faster Mana.',
] as const;
export const LEVEL_NORMAL = 2;
export const LEVEL_WRATH = 5;
/** What a tribe of Spirit's Wrath has over the others: more Kin and logs at the start, and its mana (per cent of what others make). */
export const WRATH_GIFT = { kin: 10, wood: 15, manaPct: 150 } as const;

/** Wild men amounts. */
export const WILD_NONE = 0;
export const WILD_FEW = 1;
export const WILD_NORMAL = 2;
export const WILD_MANY = 3;
export const WILD_LEVEL_NAMES = ['None', 'Few', 'Normal', 'Many'] as const;

/** Weather amounts. */
export const WEATHER_OFF = 0;
export const WEATHER_CALM = 1;
export const WEATHER_WILD = 2;
export const WEATHER_LEVEL_NAMES = ['Off', 'Calm', 'Wild'] as const;
