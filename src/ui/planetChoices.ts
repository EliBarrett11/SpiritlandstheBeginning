/**
 * Step 180: the planets the match setup offers: the presets in groups, a Random planet with a character of its own (two
 * to four terrains that suit each other, step 264: on land of any shape), and a planet's terrains in words. These only choose settings, which a planet
 * code carries whole: they live outside src/sim so that a new preset neither ends saves nor parts online players.
 * No DOM (used by tests).
 */
import {
  ASHLANDS, CLASSIC, cleanSettings, EMBERLEAF, FROSTMOOR, GOLDGRASS, GREENWILD, GREENWOOD, LAND_SHAPES, LANDMARK_LEVELS, MIREFEN, MIX_MAX, MOUNTAIN_LEVELS,
  PLANET_PRESETS, SALTSHORE, sameSettings, STONECROWN, SUNSCAR, TERRAINS, WATER_LEVELS, type PlanetSettings,
} from '../sim/planetSettings';

export interface Preset { name: string; tip: string; settings: PlanetSettings }

/** What each terrain is, in a word (by terrain id). */
/** What each terrain is, in a plain word. */
export const PLAIN = ['woods', 'desert', 'jungle', 'savanna', 'tundra', 'swamp', 'volcanic', 'autumn woods', 'highlands', 'beaches'];

/** A mix from the shares of the terrains named. */
const mixOf = (shares: readonly (readonly [terrain: number, share: number])[]): number[] => {
  const mix = TERRAINS.map(() => 0);
  for (const [k, x] of shares) mix[k] = x;
  return mix;
};

const old = (name: string): Preset => PLANET_PRESETS.find((p) => p.name === name)!;

export const PRESET_GROUPS: readonly { name: string; presets: readonly Preset[] }[] = [
  { name: 'One terrain', presets: [{ ...old('Classic'), tip: 'Green woods, hills and a mild sea.' }, ...['Dune World', 'Wild Green', 'Golden Plains', 'Ice Age', 'Mire Lands', 'Fire World', 'Autumn Woods', 'Stone Heights'].map(old)] },
  {
    name: 'Mixed terrains',
    presets: [
      old('Golden Coast'),
      { name: 'Tropics', tip: 'Deep jungle ringed with sandy beaches and warm, shallow sea.', settings: { ...CLASSIC, mix: mixOf([[GREENWILD, 10], [SALTSHORE, 10]]), water: 3 } },
      old('Sun and Sand'),
      { name: 'Badlands', tip: 'Dry, high country: red desert, open savanna and stony highlands.', settings: { ...CLASSIC, mix: mixOf([[SUNSCAR, 5], [GOLDGRASS, 4], [STONECROWN, 4]]), water: 1, mountains: 3 } },
      { name: 'Fire and Ice', tip: 'Black lava fields against snow and frozen lakes, half and half.', settings: { ...CLASSIC, mix: mixOf([[FROSTMOOR, 5], [ASHLANDS, 5]]), mountains: 3 } },
      { name: 'Four Seasons', tip: 'Spring woods, summer savanna, autumn woods and winter tundra.', settings: { ...CLASSIC, mix: mixOf([[GREENWOOD, 5], [GOLDGRASS, 5], [EMBERLEAF, 5], [FROSTMOOR, 5]]) } },
      { ...old('Balanced'), tip: 'Woods, desert, jungle, savanna and tundra in even shares.' },
      { name: 'All Ten', tip: 'Every terrain on one planet, in even shares.', settings: { ...CLASSIC, mix: TERRAINS.map(() => 5) } },
    ],
  },
];

/** The preset with these settings, if there is one, whatever the land's shape (step 264: any terrain goes with any shape). */
export const presetOf = (s: PlanetSettings): Preset | undefined => PRESET_GROUPS.flatMap((g) => g.presets).find((p) => sameSettings({ ...p.settings, shape: s.shape }, s));
/** A planet's name: what its terrain is called and, unless it is as it falls, its land: "Ice Age, Four Islands". */
export const withShape = (name: string, s: PlanetSettings): string => (s.shape ? `${name}, ${LAND_SHAPES[s.shape].name}` : name);

/** The pairs of terrains that look right side by side (each pair once). */
const SUITED: readonly (readonly [number, readonly number[]])[] = [
  [GREENWOOD, [GREENWILD, GOLDGRASS, FROSTMOOR, MIREFEN, EMBERLEAF, STONECROWN, SALTSHORE]],
  [SUNSCAR, [GOLDGRASS, ASHLANDS, STONECROWN, SALTSHORE]],
  [GREENWILD, [GOLDGRASS, MIREFEN, ASHLANDS, SALTSHORE]],
  [GOLDGRASS, [ASHLANDS, EMBERLEAF, STONECROWN, SALTSHORE]],
  [FROSTMOOR, [MIREFEN, ASHLANDS, EMBERLEAF, STONECROWN]],
  [MIREFEN, [EMBERLEAF, SALTSHORE]],
  [ASHLANDS, [STONECROWN, SALTSHORE]],
  [EMBERLEAF, [STONECROWN]],
];
export const suits = (a: number, b: number): boolean => SUITED.some(([k, with_]) => (k === a && with_.includes(b)) || (k === b && with_.includes(a)));

/** A random planet: one leading terrain and one to three more, all suited to each other. `pickInt(n)` gives 0 .. n - 1. */
export function randomPlanet(pickInt: (n: number) => number): PlanetSettings {
  // (Saltshore is only the coast, so it never leads.)
  const lead = pickInt(SALTSHORE);
  const on = [lead];
  for (let want = 2 + pickInt(3); on.length < want;) {
    const fits = TERRAINS.map((_, k) => k).filter((k) => !on.includes(k) && on.every((o) => suits(o, k)));
    if (!fits.length) break;
    on.push(fits[pickInt(fits.length)]);
  }
  const mix = mixOf(on.map((k) => [k, k === lead ? MIX_MAX - pickInt(3) : 4 + pickInt(4)] as const));
  // Beaches need a sea; a desert without them is a dry planet.
  const water = mix[SALTSHORE] > 0 ? 2 + pickInt(3) : mix[SUNSCAR] > 0 ? pickInt(3) : pickInt(WATER_LEVELS.length);
  return cleanSettings({ mix, water, mountains: pickInt(MOUNTAIN_LEVELS.length), landmarks: 1 + pickInt(LANDMARK_LEVELS.length - 1), mixedStarts: false, shape: pickInt(LAND_SHAPES.length) });
}

/** The planet's terrains, the largest share first. */
const terrainsOf = (s: PlanetSettings): number[] => s.mix.map((_, k) => k).filter((k) => s.mix[k] > 0).sort((a, b) => s.mix[b] - s.mix[a] || a - b);
export const terrainNames = (s: PlanetSettings): string[] => terrainsOf(s).map((k) => TERRAINS[k].name);
/** Facts in a row; lines break only after a dot. */
const row = (facts: readonly string[]): string => facts.map((f) => f.replaceAll(' ', '\u00a0')).join('\u00a0· ');
/** "Frostmoor (tundra) · Ashlands (volcanic)". */
export const terrainLine = (s: PlanetSettings): string => row(terrainsOf(s).map((k) => `${TERRAINS[k].name} (${PLAIN[k]})`));
/** "Water: Normal · Mountains: High · Landmarks: Few". */
export const landLine = (s: PlanetSettings): string => row([`Water: ${WATER_LEVELS[s.water]}`, `Mountains: ${MOUNTAIN_LEVELS[s.mountains]}`, `Landmarks: ${LANDMARK_LEVELS[s.landmarks]}`]);

/** The file name of a preset's small globe (public/ui/planets, made by tools/planet-globes.mjs). */
export const globeOf = (name: string): string => `${name.toLowerCase().replaceAll(' ', '-')}.webp`;
/** The file name of a land shape's small picture (the whole planet laid flat; made with the globes). */
export const shapePicture = (shape: number): string => `shape-${globeOf(LAND_SHAPES[shape].name)}`;
