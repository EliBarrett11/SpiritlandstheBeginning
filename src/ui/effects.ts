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
  chop: e(4, -3, 70, 0.07, 5), hammer: e(4, -5, 65, 0.07, 5), dig: e(3, -1, 55, 0.09, 3), timber: e(2, -1, 120, 0.3, 3),
  split: e(3, -5, 70, 0.07, 4), beam: e(2, -7, 45, 0.6, 2), hunt: e(3, -5, 70, 0.08, 3), douse: e(3, -8, 80, 0.08, 4), doused: e(1, -9, 90, 0.6, 2), stone: e(3, -6, 80, 0.07, 4),
  // Step 215: quiet work, close by.
  pluck: e(3, -11, 35, 0.12, 3), carve: e(2, -11, 35, 0.15, 2), logdown: e(3, -8, 50, 0.1, 3), basket: e(2, -11, 35, 0.12, 2), hollow: e(3, -9, 45, 0.15, 2), hide: e(2, -9, 45, 0.2, 2),
  // Canoes and balloons.
  paddle: e(3, -11, 45, 0.15, 3), beach: e(1, -8, 70, 0.6, 2), burner: e(2, -5, 90, 0.6, 2), settle: e(1, -7, 80, 0.6, 2), aboard: e(2, -8, 55, 0.15, 3), wreckcanoe: e(1, -2, 120, 0.5, 2), wreckballoon: e(1, -2, 120, 0.5, 2),
  // Their life at home.
  spar: e(4, -11, 40, 0.12, 3), born: e(2, -7, 75, 2.5, 1), grown: e(1, -6, 90, 0.5, 2), hidein: e(1, -7, 70, 0.4, 2), hideout: e(1, -9, 60, 0.6, 2),
  prayer: e(2, -11, 45, 2, 2), dance: e(2, -9, 60, 2, 1), camp: e(2, -11, 45, 5, 1), greet: e(1, -6, 80, 0.5, 2), hooves: e(1, -2, 110, 2, 2), chant: e(2, -5, 110, 2, 2),
  // Feet (near ones only).
  step: e(5, -21, 14, 0.05, 5), wade: e(3, -11, 25, 0.08, 4),
  // Fights.
  cut: e(4, -5, 95, 0.05, 6), thump: e(4, -1, 90, 0.05, 6), shield: e(3, -3, 100, 0.06, 4), hew: e(3, 0, 110, 0.09, 5), body: e(3, -3, 80, 0.08, 4),
  bash: e(2, 0, 100, 0.08, 3), punch: e(4, -6, 85, 0.05, 5), burnhand: e(3, -4, 90, 0.07, 4), staff: e(3, -2, 110, 0.1, 2), whump: e(3, -2, 120, 0.06, 5),
  splash: e(3, -5, 85, 0.12, 3), hurl: e(3, -8, 95, 0.07, 4), blast: e(4, 0, 150, 0.06, 5),
  // Buildings.
  raised: e(1, -3, 130, 0.5, 2), collapse: e(2, 3, 190, 0.3, 3), giveway: e(2, 0, 140, 0.2, 3), creak: e(3, -5, 90, 0.5, 2), alight: e(1, -4, 110, 0.6, 2),
  burning: e(2, -6, 90, 0.5, 3), storm: e(2, -1, 120, 0.4, 2), thrown: e(2, -2, 110, 0.3, 2), flint: e(1, -10, 45, 0.5, 1),
  // Spells: her call, and what comes of it.
  call: e(2, -4, 140, 0.3, 2), earth: e(2, 2, 260, 0.6, 3), bedded: e(2, 2, 200, 0.4, 2), grind: e(2, 2, 240, 0.6, 2), slam: e(2, 4, 260, 0.3, 2), wings: e(2, -3, 140, 0.3, 2), choir: e(2, 1, 200, 0.5, 2), join: e(2, 0, 170, 0.4, 2), whisper: e(2, 0, 150, 0.5, 2), hush: e(2, -1, 160, 0.5, 2), growl: e(2, 0, 140, 0.25, 3), water: e(2, 0, 200, 0.6, 2), twister: e(2, 0, 220, 0.5, 2), embers: e(1, 0, 200, 0.5, 2),
  swarm: e(2, -3, 110, 0.5, 2), stir: e(2, -1, 150, 0.4, 2), sting: e(2, 2, 220, 0.4, 2),
  warbeat: e(2, 1, 180, 0.4, 2), warroar: e(2, 3, 260, 0.6, 2), wardrum: e(2, -4, 110, 0.5, 2), warlast: e(1, -4, 110, 0.5, 2), strike: e(3, 0, 170, 0.06, 4), bolt: e(2, -1, 170, 0.2, 3), spear: e(2, 3, 260, 0.2, 2), star: e(1, 1, 260, 0.5, 1), bless: e(2, -4, 140, 0.3, 2),
  // Sky Spear's cast.
  skycall: e(2, 0, 240, 0.4, 2),
  // Spirit Ward: the ring drawn, the guardian, a blow met, one held who would have been thrown, the end.
  beadring: e(2, -2, 150, 0.4, 2), guardian: e(2, 1, 200, 0.5, 2), hideknock: e(4, -2, 110, 0.06, 4), heldfast: e(2, 1, 170, 0.25, 2), unweave: e(2, -5, 100, 0.5, 2),
  // Wasting Fever: her palm, the spirit's breath, the sick, and one of them well again.
  dustblow: e(2, -4, 110, 0.4, 2), plague: e(2, 1, 200, 0.5, 2), cough: e(5, -7, 70, 0.22, 3), lastdust: e(2, -8, 70, 0.4, 2),
  // Spirit Step: still water and those who drop through it; then the river beneath, and up out of it again.
  stillpool: e(2, -3, 130, 0.4, 2), upwater: e(2, 0, 180, 0.4, 2),
  // Whirlwind: it comes, a home torn at, and all it carried coming down.
  windrise: e(2, 1, 220, 0.5, 2), windtear: e(3, -1, 130, 0.3, 3), windfall: e(2, -2, 150, 0.5, 2),
  // Sea's Hunger: what answers her from below, the bite, and the whirlpool until it lies still.
  deepcall: e(2, 0, 200, 0.4, 2), seabite: e(2, 4, 280, 0.6, 2), seaswirl: e(2, -1, 180, 0.6, 2),
  // Trance Song: her hum, the great moth's wings, and a moth letting go.
  mothsong: e(2, -1, 150, 0.4, 2), mothwings: e(2, 0, 190, 0.5, 2), mothwake: e(2, -8, 80, 0.4, 2),
  // Shadow Host: the breath and the rumble, the climb out of the pool, and one struck.
  darkbreath: e(2, 0, 190, 0.4, 2), hostclimb: e(2, 0, 190, 0.5, 2), emptycloak: e(3, -4, 100, 0.12, 3),
  hearthbreath: e(2, 1, 220, 0.4, 2), coalburst: e(4, 0, 220, 0.12, 3), ashfall: e(1, -5, 150, 0.5, 2),
  // Night Drake: the dark torn open, its voice, wings, breath and bite, its fall, and the dark drawn shut.
  firecrack: e(2, 2, 240, 0.4, 2), landbirth: e(1, 4, 320, 0.6, 2), skyblast: e(1, 7, 420, 0.6, 2), fireroar: e(2, 3, 300, 0.6, 2), rockcool: e(1, -1, 180, 0.6, 2),
  // Last Gathering: the call, everyone torn away, the stones, the wall of fire, the end.
  skypull: e(2, 2, 240, 0.4, 2), tornaway: e(1, 4, 0, 0.6, 1), stonerise: e(1, 4, 320, 0.6, 1), ringfire: e(2, -2, 170, 0.6, 2), lightburst: e(1, 6, 420, 0.6, 1),
  nighttear: e(2, 3, 260, 0.6, 2), drakeroar: e(2, 1, 240, 1, 2), drakewings: e(2, -3, 140, 0.5, 2), drakefire: e(2, 3, 230, 0.3, 2), drakebite: e(2, 2, 200, 0.3, 2), drakefall: e(1, 4, 280, 0.6, 2), nightshut: e(1, 0, 220, 0.6, 2),
  deepgroan: e(2, 1, 220, 0.4, 2), landbreak: e(2, 3, 260, 0.5, 2), riftopen: e(2, 4, 280, 0.6, 2),
  curse: e(2, -2, 150, 0.3, 2), leap: e(1, -3, 140, 0.3, 2), roar: e(2, 0, 220, 1, 2), great: e(1, 2, 0, 4, 1), swayed: e(1, -2, 90, 0.4, 2), swoop: e(1, 1, 220, 0.6, 2),
  // The player's own hand, and news.
  click: e(2, -16, 0, 0.04, 2), pick: e(2, -14, 0, 0.08, 1), go: e(2, -9, 0, 0.1, 1), fight: e(2, -11, 0, 0.1, 1), work: e(2, -9, 0, 0.1, 1), place: e(1, -6, 0, 0.1, 1), nope: e(1, -4, 0, 0.25, 1), charged: e(1, -17, 0, 1.5, 1), greatready: e(1, -9, 0, 2, 1),
  // News, each to be known without reading it (step 213). Horns are for an attack (warn) and for victory alone.
  good: e(1, -11, 0, 2, 1), note: e(1, -6, 0, 2, 1), warn: e(2, -2, 0, 5, 1), siege: e(2, -1, 0, 5, 1), omen: e(1, 0, 0, 5, 1),
  // Step 258: a Spiritcaller's end: her staff, her spirit (heard from far), a slayer's drum and horn, and the horn of a death nobody of yours saw; the light of her return.
  staffbreak: e(2, 3, 260, 0.5, 2), spiritout: e(2, 3, 420, 0.8, 2), triumph: e(1, 0, 0, 2, 1), farhorn: e(1, -5, 0, 3, 1), descend: e(1, 0, 260, 1, 2),
  herfall: e(1, 0, 0, 2, 1), herback: e(1, -2, 0, 2, 1), shehere: e(1, -2, 0, 5, 1),
  homesfull: e(1, -9, 0, 2, 1), bowl: e(1, -8, 0, 2, 1), fed: e(1, -6, 0, 2, 1), dusk: e(1, -4, 0, 5, 1), arms: e(1, -6, 0, 1, 1), craft: e(1, -3, 0, 1, 1), skycrack: e(2, -3, 0, 2, 1), hatch: e(1, -3, 0, 5, 1), won: e(1, 0, 0, 5, 1), lost: e(1, -2, 0, 5, 1),
} satisfies Record<string, Effect>;
export type EffectName = keyof typeof EFFECTS;
/** Step 258: these are heard through the hush of the moment, which holds all else back (sound.ts). */
export const THROUGH: ReadonlySet<EffectName> = new Set<EffectName>(['staffbreak', 'spiritout', 'triumph', 'herfall', 'farhorn']);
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

/** Step 213: what the player's own orders sound like, the most telling first (one click can give several). */
export const ORDER_SOUNDS = ['fight', 'work', 'go'] as const;
export type OrderSound = (typeof ORDER_SOUNDS)[number];
const BY_ORDER: Readonly<Record<string, OrderSound>> = Object.fromEntries([
  ['fight', 'attack attackMove setFire mark steal'], ['work', 'chop gather build repair craft crack pray worship hallPray trainAt sendHome'],
  ['go', 'moveUnits guard patrol postTower towerOut enterHut leaveHut board land sail holdGround stop wander rally autoScout'],
].flatMap(([s, kinds]) => kinds.split(' ').map((k) => [k, s as OrderSound])));
export const orderSound = (kind: string): OrderSound | undefined => BY_ORDER[kind];
