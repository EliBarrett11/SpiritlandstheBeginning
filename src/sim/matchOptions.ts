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
