/**
 * Planet settings (terrain types update, step P1; Elliott approved 2026-12-20): what the match setup's Planet panel
 * chooses, and the game rules read when they shape the planet. Pure and integer-only.
 *
 *  - mix: how much of each terrain type, 0..10 per type (a share, not a count). Only built types count.
 *  - water: Dry, Less, Normal, More, Lots (0..4): how much of the planet is sea.
 *  - mountains: Flat, Low, Normal, High, Huge (0..4): how tall the mountain ranges stand.
 *  - landmarks: Off, Few, Normal, Many (0..3): how many natural landmarks.
 *  - mixedStarts: every tribe starts in the same terrain (false) or in a different one (true).
 *  - shape: the shape of the land (step 264, LAND_SHAPES): it goes with any terrains, water and mountains.
 *
 * CLASSIC is the planet as it was before this update: generateTerrain(seed, CLASSIC) gives exactly the old planet.
 * A planet code ("1-2220-a00000000") holds the seed and the settings, to replay or share a planet.
 */

/** The terrain types, in id order (ids are stored in the terrain map and planet codes: never reorder). */
export const TERRAINS = [
  { key: 'greenwood', name: 'Greenwood', built: true },
  { key: 'sunscar', name: 'Sunscar', built: true },
  { key: 'greenwild', name: 'Greenwild', built: true },
  { key: 'goldgrass', name: 'Goldgrass', built: true },
  { key: 'frostmoor', name: 'Frostmoor', built: true },
  { key: 'mirefen', name: 'Mirefen', built: true },
  { key: 'ashlands', name: 'Ashlands', built: true },
  { key: 'emberleaf', name: 'Emberleaf', built: true },
  { key: 'stonecrown', name: 'Stonecrown', built: true },
  { key: 'saltshore', name: 'Saltshore', built: true },
] as const;
export const TERRAIN_COUNT = TERRAINS.length;
export const GREENWOOD = 0;
/** Step 79: the red desert. */
export const SUNSCAR = 1;
/** Step 82: the jungle. */
export const GREENWILD = 2;
/** Step 84: the savanna. */
export const GOLDGRASS = 3;
/** Step 86: the tundra. */
export const FROSTMOOR = 4;
/** Step 90 (wave 2): the swamp. */
export const MIREFEN = 5;
/** Step 92: volcanic land. */
export const ASHLANDS = 6;
/** Step 94: autumn woods. */
export const EMBERLEAF = 7;
/** Step 96: rocky highlands. */
export const STONECROWN = 8;
/** Step 98: sandy beaches: a strip along the coast (src/sim/shore.ts), never a patch of its own. */
export const SALTSHORE = 9;

export const WATER_LEVELS = ['Dry', 'Less', 'Normal', 'More', 'Lots'] as const;
export const MOUNTAIN_LEVELS = ['Flat', 'Low', 'Normal', 'High', 'Huge'] as const;
export const LANDMARK_LEVELS = ['Off', 'Few', 'Normal', 'Many'] as const;
/** The most of one terrain a slider gives. */
export const MIX_MAX = 10;

export interface PlanetSettings {
  readonly mix: readonly number[];
  readonly water: number;
  readonly mountains: number;
  readonly landmarks: number;
  readonly mixedStarts: boolean;
  readonly shape: number;
}

/**
 * Step 264 (Elliott): the shapes of the land, in id order (ids are in planet codes: never reorder, add at the end).
 * Shape 0 is the land as the map's number alone makes it. How each is made: src/sim/landShape.ts.
 */
export const LAND_SHAPES = [
  { name: 'Natural', tip: 'Coasts and hills as they fall: every map its own.' },
  { name: 'Great Land', tip: 'One vast land and a single long ocean.' },
  { name: 'Two Continents', tip: 'Two great lands, two tribes on each, and a sea between them.' },
  { name: 'Four Islands', tip: 'Every tribe has a large island to itself.' },
  { name: 'Many Islands', tip: 'Small islands scattered over a wide sea.' },
  { name: 'Lagoon Isles', tip: 'An island for every tribe, and rings of land round calm lagoons between them.' },
  { name: 'Crossroads', tip: 'Land ways join every tribe to every other, with four seas between.' },
  { name: 'Winding Ring', tip: 'One long land winds round the planet, past every tribe.' },
  { name: 'Narrow Lands', tip: 'Long, thin strips of land that split and join.' },
  { name: 'Fjords', tip: 'Broad land cut through by long arms of the sea.' },
  { name: 'Lake Country', tip: 'Wide land full of lakes, hardly any open sea.' },
  { name: 'High Peaks', tip: 'Huge mountains over most of the land.' },
  { name: 'Mountain Walls', tip: 'A mountain range between every two tribes, with passes through it.' },
  { name: 'Stepped Land', tip: 'Cliffs and terraces nearly everywhere, with ramps between them.' },
  { name: 'Gentle Hills', tip: 'Low, open, rolling land without mountains or cliffs.' },
] as const;

export const CLASSIC: PlanetSettings = { mix: [MIX_MAX, 0, 0, 0, 0, 0, 0, 0, 0, 0], water: 2, mountains: 2, landmarks: 2, mixedStarts: false, shape: 0 };

/** Ready-made terrains (only those whose terrains are built are offered); the land's shape is chosen apart (LAND_SHAPES). */
export const PLANET_PRESETS: readonly { name: string; tip: string; settings: PlanetSettings }[] = [
  { name: 'Classic', tip: 'The planet as it has always been.', settings: CLASSIC },
  // Step 79: the first planets with desert.
  // (Step 89: all five terrains in even shares; it was woods and desert half and half when only those were built.)
  { name: 'Balanced', tip: 'All five terrains in even shares: woods, desert, jungle, savanna and tundra.', settings: { ...CLASSIC, mix: [2, 2, 2, 2, 2, 0, 0, 0, 0, 0] } },
  { name: 'Sun and Sand', tip: 'Green woods and red desert, half and half.', settings: { ...CLASSIC, mix: [5, 5, 0, 0, 0, 0, 0, 0, 0, 0] } },
  { name: 'Dune World', tip: 'Red desert everywhere: dunes, mesas and rare oases.', settings: { ...CLASSIC, mix: [0, 10, 0, 0, 0, 0, 0, 0, 0, 0], water: 1 } },
  // Step 82: the jungle.
  { name: 'Wild Green', tip: 'Deep jungle: stone towers, swamps and tea-brown water.', settings: { ...CLASSIC, mix: [0, 0, 10, 0, 0, 0, 0, 0, 0, 0], water: 3 } },
  // Step 84: the savanna.
  { name: 'Golden Plains', tip: 'Open savanna: rolling grass, granite outcrops and waterholes.', settings: { ...CLASSIC, mix: [0, 0, 0, 10, 0, 0, 0, 0, 0, 0], water: 1 } },
  // Step 86: the tundra.
  { name: 'Ice Age', tip: 'Cold moorland: snowfields, frost-split ridges and frozen lakes.', settings: { ...CLASSIC, mix: [0, 0, 0, 0, 10, 0, 0, 0, 0, 0], water: 3 } },
  // Step 90: the swamp.
  { name: 'Mire Lands', tip: 'Misty swamp: wide black-water shallows, mud islands, willows and reeds.', settings: { ...CLASSIC, mix: [0, 0, 0, 0, 0, 10, 0, 0, 0, 0], water: 2 } },
  // Step 92: volcanic land.
  { name: 'Fire World', tip: 'Volcanic land: black lava fields, cinder cones and steaming vents.', settings: { ...CLASSIC, mix: [0, 0, 0, 0, 0, 0, 10, 0, 0, 0], water: 2 } },
  // Step 94: autumn woods.
  { name: 'Autumn Woods', tip: 'Old woodland in full autumn: red and gold trees, deep leaf drifts and amber streams.', settings: { ...CLASSIC, mix: [0, 0, 0, 0, 0, 0, 0, 10, 0, 0], water: 2 } },
  // Step 96: rocky highlands.
  { name: 'Stone Heights', tip: 'Windswept highlands: granite cliffs, terraces of heather and ice-blue tarns.', settings: { ...CLASSIC, mix: [0, 0, 0, 0, 0, 0, 0, 0, 10, 0], water: 2 } },
  // Step 98: sandy beaches round green woods.
  { name: 'Golden Coast', tip: 'Green woods ringed with sandy beaches: dunes, palms and clear turquoise shallows.', settings: { ...CLASSIC, mix: [10, 0, 0, 0, 0, 0, 0, 0, 0, 10], water: 3 } },
];

const clampI = (x: number, lo: number, hi: number): number => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.trunc(x))) : lo);

/** The settings made safe: every value in range, unbuilt terrains at 0 (unless allowed), at least one terrain. */
export function cleanSettings(s: Partial<PlanetSettings>, allowUnbuilt = false): PlanetSettings {
  const mix = TERRAINS.map((t, k) => (t.built || allowUnbuilt ? clampI(s.mix?.[k] ?? 0, 0, MIX_MAX) : 0));
  // (Saltshore is only the coast: the land behind it needs a terrain of its own.)
  if (!mix.some((x, k) => x > 0 && k !== SALTSHORE)) mix[GREENWOOD] = MIX_MAX;
  return {
    mix,
    water: clampI(s.water ?? CLASSIC.water, 0, WATER_LEVELS.length - 1),
    mountains: clampI(s.mountains ?? CLASSIC.mountains, 0, MOUNTAIN_LEVELS.length - 1),
    landmarks: clampI(s.landmarks ?? CLASSIC.landmarks, 0, LANDMARK_LEVELS.length - 1),
    mixedStarts: !!s.mixedStarts,
    shape: clampI(s.shape ?? 0, 0, LAND_SHAPES.length - 1),
  };
}

export function sameSettings(a: PlanetSettings, b: PlanetSettings): boolean {
  return a.water === b.water && a.mountains === b.mountains && a.landmarks === b.landmarks && a.mixedStarts === b.mixedStarts && a.shape === b.shape && a.mix.every((x, k) => x === (b.mix[k] ?? 0));
}

/** True when the settings give the planet as it was before this update (no terrain map needed, landmarks as ever). */
export function isClassic(s: PlanetSettings): boolean {
  return sameSettings(cleanSettings(s), CLASSIC);
}

/** The settings part of a planet code: water, mountains, landmarks, starts, the land's shape if it has one (base 36), then one base-36 digit per terrain. */
export function settingsCode(s: PlanetSettings): string {
  return `${s.water}${s.mountains}${s.landmarks}${s.mixedStarts ? 1 : 0}${s.shape ? s.shape.toString(36) : ''}-${s.mix.map((x) => x.toString(36)).join('')}`;
}

/** A planet code: "seed-settings" ("1-2220-a00000000"); a classic planet is just its seed. */
export function planetCode(seed: number, s: PlanetSettings): string {
  return isClassic(s) ? String(seed) : `${seed}-${settingsCode(s)}`;
}

/** Reads a planet code (or the settings part of one); null when it is not one. */
export function parsePlanetCode(code: string): { seed: number | null; settings: PlanetSettings } | null {
  const parts = code.trim().toLowerCase().split('-').filter((p) => p !== '');
  let seed: number | null = null;
  if (parts.length === 0) return null;
  if (parts.length === 1 || parts.length === 3) {
    if (!/^\d{1,6}$/.test(parts[0])) return null;
    seed = Number(parts.shift());
  }
  if (parts.length === 0) return { seed, settings: CLASSIC };
  if (parts.length !== 2 || !/^[0-9]{4}[0-9a-z]?$/.test(parts[0]) || !/^[0-9a-z]{1,10}$/.test(parts[1])) return null;
  const d = parts[0].split('').map((c) => parseInt(c, 36));
  const mix = parts[1].split('').map((c) => parseInt(c, 36));
  return { seed, settings: cleanSettings({ water: d[0], mountains: d[1], landmarks: d[2], mixedStarts: d[3] === 1, shape: d[4] ?? 0, mix }) };
}

/**
 * Landmark counts by the Landmarks setting (percent of the usual count: Off none, Few half, Many one and a half).
 * `base` is the usual count on this planet.
 */
export function landmarkCount(s: PlanetSettings, base: number): number {
  return Math.floor((base * [0, 50, 100, 150][s.landmarks]) / 100);
}

/** The large carved landmarks (Broken Crown, Riven Gorge, Steaming Springs, Drowned Hollow) are made at Normal and Many. */
export const bigLandmarks = (s: PlanetSettings): boolean => s.landmarks >= 2;

/** Sea level as the percentile of the continent field below it (55 = the classic planet, about half land). */
export const seaPercentile = (s: Pick<PlanetSettings, 'water'>): number => [40, 48, 55, 62, 70][s.water];

/** How tall the mountains stand, percent of the classic planet's. */
export const mountainPercent = (s: Pick<PlanetSettings, 'mountains'>): number => [0, 55, 100, 135, 170][s.mountains];
