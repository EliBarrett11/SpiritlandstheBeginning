/**
 * Step 197: what the player hears of the world and of the music, as plain numbers (pure, tested; sound.ts plays it).
 *
 * Two quiet layers under the game's own sounds. The WORLD: beds that go on (wind, water, rain, fire, insects) and calls
 * now and then (birds, frogs, waves, thunder), by what is where the camera looks. The MUSIC: long low tones, a few notes
 * of flute, a far drum, then a short rest; no beat, no tune, and no two passages alike. It is the same for
 * everyone and does not follow the game.
 *
 * Nothing here may import anything that derives from the planet's size (the title loads it; test/front103.test.ts).
 */

/** A thing with a place: how near it is (0 out of hearing .. 1 beside you) and on which side (-1 left .. 1 right). */
export interface Near { near: number; pan: number }

/** What is where the camera looks. The terrains are shares of the ground (they add up to 1 at most). */
export interface Place {
  /** The camera's height above the ground, m. */
  altitude: number;
  /** 0 night .. 1 day. */
  day: number;
  rain: number;
  /** Snow, sand or ash in the air. */
  drift: number;
  storm: number;
  /** Lightning is drawn: each flash then brings its own thunder. */
  flashes: boolean;
  plain: number; jungle: number; savanna: number; desert: number; tundra: number; mire: number; ember: number; stone: number; ash: number;
  sea: Near;
  river: Near;
  fall: Near;
  fire: Near;
}

const NONE: Near = { near: 0, pan: 0 };
/** The title and the setup: a quiet day on the plains. */
export const TITLE: Place = {
  altitude: 30, day: 1, rain: 0, drift: 0, storm: 0, flashes: true, plain: 1, jungle: 0, savanna: 0, desert: 0, tundra: 0, mire: 0, ember: 0, stone: 0, ash: 0,
  sea: NONE, river: NONE, fall: NONE, fire: NONE,
};

export type Bed = 'breeze' | 'gust' | 'leaves' | 'sea' | 'river' | 'fall' | 'rain' | 'fire' | 'crickets' | 'cicadas';
export type Call = 'wave' | 'songbird' | 'junglebird' | 'gull' | 'hawk' | 'owl' | 'frog' | 'thunder';

const db = (d: number): number => 10 ** (d / 20);
const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/** How loud each bed is at its fullest (every file is equally loud: art/sound/make_sounds.py). */
export const BED_GAIN: Record<Bed, number> = {
  breeze: db(-5), gust: db(-5), leaves: db(-14), sea: db(-7), river: db(-6), fall: db(-3), rain: db(-5), fire: db(-7), crickets: db(-14), cicadas: db(-19),
};
/** The calls: how many files, seconds between two where they are at home, and how loud. */
export const CALLS: Record<Call, { files: number; everyS: number; gain: number }> = {
  wave: { files: 5, everyS: 5, gain: db(-2) },
  songbird: { files: 9, everyS: 3.2, gain: db(-9) },
  junglebird: { files: 5, everyS: 6, gain: db(-10) },
  gull: { files: 3, everyS: 15, gain: db(-13) },
  hawk: { files: 2, everyS: 45, gain: db(-12) },
  owl: { files: 2, everyS: 38, gain: db(-10) },
  frog: { files: 3, everyS: 4.5, gain: db(-13) },
  thunder: { files: 3, everyS: 20, gain: db(1) },
};
export const BEDS = Object.keys(BED_GAIN) as Bed[];
export const CALL_KINDS = Object.keys(CALLS) as Call[];

/** How well the ground is heard from this high up: all of it to 45 m, nothing from 260 m. */
export function hear(altitude: number): number {
  const t = clamp(Math.log(altitude / 45) / Math.log(260 / 45));
  return 1 - t * t * (3 - 2 * t);
}

/** How full each bed is (0 .. 1). */
export function beds(p: Place): Record<Bed, number> {
  const near = hear(p.altitude), night = 1 - p.day, dry = 1 - clamp(p.rain + p.drift + p.storm);
  const wind = clamp(0.9 * p.storm + 0.6 * p.drift + 0.25 * p.rain + 0.4 * p.stone + 0.3 * p.savanna + 0.3 * p.tundra + 0.2 * p.desert + 0.35 * (1 - near));
  const inland = 1 - 0.7 * p.sea.near;
  return {
    breeze: (0.7 + 0.3 * p.day) * (1 - 0.35 * p.sea.near) * (1 - 0.4 * wind),
    gust: wind * wind + 0.25 * wind,
    leaves: near * inland * (0.45 + 0.55 * wind) * clamp(0.7 * p.plain + p.jungle + p.ember + 0.6 * p.savanna + 0.6 * p.mire),
    sea: near * p.sea.near,
    river: near * p.river.near,
    fall: near * p.fall.near,
    rain: clamp(p.rain) * (0.3 + 0.7 * near),
    fire: near * p.fire.near,
    crickets: near * inland * night * dry * clamp(p.plain + p.savanna + p.ember + 0.6 * p.jungle + 0.5 * p.mire + 0.4 * p.desert),
    cicadas: near * inland * p.day * dry * clamp(p.jungle + 0.6 * p.savanna + 0.4 * p.desert),
  };
}

/** How often each call comes (0 never .. 1 as often as CALLS says). */
export function calls(p: Place): Record<Call, number> {
  const near = hear(p.altitude), night = 1 - p.day, dry = 1 - clamp(p.rain + p.drift + p.storm), day = near * p.day * dry, inland = 1 - 0.75 * p.sea.near;
  return {
    wave: near * p.sea.near,
    songbird: day * inland * clamp(p.plain + 0.8 * p.ember + 0.4 * p.savanna + 0.3 * p.mire + 0.25 * p.stone),
    junglebird: day * inland * p.jungle,
    gull: day * p.sea.near,
    hawk: near * p.day * (1 - p.storm) * clamp(p.stone + 0.6 * p.savanna + 0.6 * p.desert + 0.4 * p.tundra),
    owl: near * night * dry * clamp(p.plain + p.ember),
    frog: near * night * clamp(p.mire + 0.6 * p.jungle + 0.5 * p.river.near),
    thunder: p.flashes ? 0 : p.storm,
  };
}

/** One sound of the music: a file, when (s after the passage begins), its pitch as a playing speed, loudness and side. */
export interface Note { at: number; file: string; rate: number; gain: number; pan: number }
export interface Passage { notes: Note[]; lengthS: number; restS: number }

/** The long tones there are (note numbers); others are one of these played a little faster or slower. */
export const TONES = [38, 43, 48, 53, 60, 67] as const;
export const FLUTES = 10, DRUMS = 2;
/** The low pairs a passage moves between, and the notes that colour each: all from one scale, so the flute fits over any. */
const GROUNDS = [
  { low: [38, 45], colour: [62, 65, 60, 69] },
  { low: [36, 43], colour: [60, 64, 67] },
  { low: [41, 48], colour: [62, 65, 69] },
] as const;
/** The tones a ground lasts before the next comes in under it, s. */
const STEP_S = 22;

export function toneFor(note: number): { file: string; rate: number } {
  const from = TONES.reduce((a, b) => (Math.abs(b - note) < Math.abs(a - note) ? b : a));
  return { file: `tone${from}`, rate: 2 ** ((note - from) / 12) };
}

/** The next stretch of music and the quiet after it. `rand`: 0 .. 1; `heard`: the flute phrases played last (kept up to date here). */
export function passage(rand: () => number, heard: number[] = []): Passage {
  const pick = <T>(a: readonly T[]): T => a[Math.min(a.length - 1, Math.floor(rand() * a.length))];
  const notes: Note[] = [], steps = 3 + Math.floor(rand() * 3);
  const long = (note: number, at: number, gain: number, pan: number): void => { notes.push({ ...toneFor(note), at, gain, pan }); };
  let ground: (typeof GROUNDS)[number] = GROUNDS[0]; // (home first, home last)
  for (let k = 0; k < steps; k++) {
    const at = k * STEP_S + rand() * 3;
    if (k) ground = k === steps - 1 ? GROUNDS[0] : pick(GROUNDS);
    long(ground.low[0], at, 1, 0);
    long(ground.low[1], at + 2 + rand() * 6, 0.6, -0.2 + rand() * 0.4);
    // (These two carry it: the wind and the sea hide the low tones.)
    long(pick(ground.colour), at + 4 + rand() * 4, 0.6, -0.5 + rand() * 0.4);
    long(pick(ground.colour), at + 13 + rand() * 5, 0.45, 0.1 + rand() * 0.4);
    if (rand() < 0.9) {
      const fresh = Array.from({ length: FLUTES }, (_, i) => i + 1).filter((i) => !heard.includes(i));
      const f = pick(fresh);
      heard.push(f);
      if (heard.length > 5) heard.shift();
      notes.push({ file: `flute${f}`, at: at + 8 + rand() * 7, rate: 1, gain: 0.7 + rand() * 0.25, pan: -0.45 + rand() * 0.9 });
    }
    if (rand() < 0.35) {
      const d = at + 4 + rand() * 12, file = `drum${1 + Math.floor(rand() * DRUMS)}`;
      notes.push({ file, at: d, rate: 1, gain: 0.7, pan: 0.1 });
      if (rand() < 0.4) notes.push({ file, at: d + 1.1 + rand() * 0.3, rate: 0.98, gain: 0.4, pan: 0.1 });
    }
  }
  notes.sort((a, b) => a.at - b.at);
  return { notes, lengthS: (steps - 1) * STEP_S + 48, restS: 10 + rand() * 15 };
}

/** The gain for a slider (0 .. 100): quieter steps low down, as ears expect. 70 is as in the demo Elliott chose. */
export const sliderGain = (v: number): number => (Math.max(0, Math.min(100, v)) / 70) ** 2;
/** The music under the world at the same slider setting. */
export const MUSIC_GAIN = db(-7);
