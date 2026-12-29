/**
 * Step 197: what the player hears of the world and of the music, as plain numbers (pure, tested; sound.ts plays it).
 *
 * Two quiet layers under the game's own sounds. The WORLD: beds that go on (wind, water, rain, fire, insects) and calls
 * now and then (birds, frogs, waves, thunder), by what is where the camera looks. The MUSIC: thumb piano, balafon, hand
 * drums, a shaker, humming voices and a flute in a bright five-note scale, easy and unhurried, with a breath between two
 * pieces; no two alike. It is the same for everyone and does not follow the game.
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
  breeze: db(-5), gust: db(-5), leaves: db(-19), sea: db(-7), river: db(-6), fall: db(-3), rain: db(-9), fire: db(-14), crickets: db(-20), cicadas: db(-25),
};
/** The calls: how many files, seconds between two where they are at home, and how loud. */
export const CALLS: Record<Call, { files: number; everyS: number; gain: number }> = {
  wave: { files: 8, everyS: 7, gain: db(-4) },
  songbird: { files: 18, everyS: 7, gain: db(-12) },
  junglebird: { files: 8, everyS: 10, gain: db(-13) },
  gull: { files: 3, everyS: 22, gain: db(-15) },
  hawk: { files: 2, everyS: 45, gain: db(-12) },
  owl: { files: 2, everyS: 38, gain: db(-10) },
  frog: { files: 3, everyS: 11, gain: db(-16) },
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

/** The notes each instrument was made at; others are the nearest of these played a little faster or slower. */
export const NOTES = { tone: [50, 57, 62], hum: [52, 57, 62, 67], balafon: [43, 48, 53, 58, 63], kalimba: [62, 67, 72, 77, 82] } as const;
export type Voice = keyof typeof NOTES;
export const FLUTES = 12, HITS = { doum: 3, tap: 3, shaker: 3 } as const;
/** The chords, all of D's bright five-note scale: their root, and the notes of the pad and the voices over it. */
const HOME = { root: 50, pad: [57, 62], sing: [62, 66, 69] }, UP = { root: 43, pad: [59, 62], sing: [62, 67, 71] };
const OVER = { root: 45, pad: [57, 64], sing: [64, 69, 73] }, SOFT = { root: 47, pad: [59, 62], sing: [62, 66, 71] };
const WAYS = [[HOME, UP, HOME, OVER], [HOME, SOFT, UP, OVER], [UP, HOME, UP, HOME], [HOME, OVER, UP, HOME]] as const;
const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81] as const;

export function toneFor(voice: Voice, note: number): { file: string; rate: number } {
  const from = (NOTES[voice] as readonly number[]).reduce((a, b) => (Math.abs(b - note) < Math.abs(a - note) ? b : a));
  return { file: `${voice}${from}`, rate: 2 ** ((note - from) / 12) };
}

/**
 * The next piece of music and the short breath after it: a turn of four chords gone round three to five times, a small
 * tune on the thumb piano that is varied as it comes back, and the others joining and leaving round by round. Its key,
 * pace, tune and players are drawn anew each time. `rand`: 0 .. 1; `heard`: the flute phrases played last (kept here).
 */
export function passage(rand: () => number, heard: number[] = []): Passage {
  const pick = <T>(a: readonly T[]): T => a[Math.min(a.length - 1, Math.floor(rand() * a.length))];
  const notes: Note[] = [], way = pick(WAYS), key = pick([-3, -2, 0, 0, 2]), beat = 60 / (66 + rand() * 14), bar = beat * 4, rounds = 3 + Math.floor(rand() * 3);
  const add = (file: string, at: number, gain: number, pan: number, rate = 1): void => {
    // (Hands are never quite together, nor two strokes alike.)
    notes.push({ file, at: Math.max(0, at + (rand() - 0.5) * 0.035), rate, gain: gain * (0.8 + 0.4 * rand()), pan });
  };
  const play = (voice: Voice, note: number, at: number, gain: number, pan: number): void => { const t = toneFor(voice, note + key); add(t.file, at, gain, pan, t.rate); };
  // The tune: which of a bar's eight places sound, and a walk up and down the scale over them.
  const places = pick([[0, 2, 3, 5, 6], [0, 1, 3, 4, 6], [0, 3, 4, 6, 7], [0, 2, 4, 5], [0, 3, 6]]), other = pick([[0, 3, 5], [0, 2, 4, 7], [1, 3, 4, 6], [0, 4]]);
  let step = 2 + Math.floor(rand() * 3);
  const walk = (n: number): number[] => Array.from({ length: n }, () => { step = Math.max(0, Math.min(SCALE.length - 1, step + pick([-2, -1, 1, 1, 2]))); return step; });
  const tune = [walk(places.length), walk(other.length)];
  const lead = rand() < 0.75 ? 'kalimba' : 'balafon', drums = rand() < 0.8, shakes = rand() < 0.5, sings = rand() < 0.65;
  for (let r = 0; r < rounds; r++) {
    const last = r === rounds - 1, full = r > 0 && !last;
    for (let b = 0; b < 4; b++) {
      const at = (r * 4 + b) * bar, chord = way[b], odd = b % 2;
      play('tone', chord.pad[0], at, 0.34, -0.3);
      play('tone', chord.pad[1], at + beat * 0.5, 0.28, 0.3);
      (odd ? other : places).forEach((p, i) => {
        if (r && rand() < 0.18) return; // (a note left out, another moved: the tune comes back, never the same)
        const k = tune[odd][i] + (rand() < 0.15 ? pick([-1, 1]) : 0), n = SCALE[Math.max(0, Math.min(SCALE.length - 1, k))];
        play(lead, lead === 'balafon' ? n - 12 : n, at + (p * beat) / 2, p ? 0.6 : 0.75, -0.25 + rand() * 0.15);
      });
      if (r && !(last && b === 3)) { // the balafon under it
        play('balafon', chord.root, at, 0.62, 0.3);
        if (rand() < 0.75) play('balafon', chord.root + 7, at + beat * 1.5, 0.4, 0.34);
        if (rand() < 0.5) play('balafon', chord.root + 12, at + beat * 3, 0.36, 0.3);
      }
      if (drums && full) {
        add(`doum${1 + Math.floor(rand() * HITS.doum)}`, at, 0.62, 0.1);
        if (rand() < 0.6) add(`doum${1 + Math.floor(rand() * HITS.doum)}`, at + beat * 2.5, 0.42, 0.1);
        for (const p of pick([[1.5, 3], [1, 2, 3.5], [1.5, 3, 3.5]])) add(`tap${1 + Math.floor(rand() * HITS.tap)}`, at + beat * p, 0.26, 0.2);
      }
      if (shakes && full) for (let p = 0; p < 4; p++) add(`shaker${1 + Math.floor(rand() * HITS.shaker)}`, at + beat * (p + 0.5), 0.1 + 0.05 * (p % 2), -0.4);
      if (sings && r && b % 2 === 0) { play('hum', chord.sing[0], at, 0.42, -0.15); play('hum', chord.sing[1], at + beat, 0.34, 0.2); }
    }
    if (rand() < (r ? 0.85 : 0.4)) {
      const fresh = Array.from({ length: FLUTES }, (_, i) => i + 1).filter((i) => !heard.includes(i)), f = pick(fresh);
      heard.push(f);
      if (heard.length > 6) heard.shift();
      notes.push({ file: `flute${f}`, at: (r * 4 + pick([0, 1, 2])) * bar + beat, rate: 2 ** (key / 12), gain: 0.5 + rand() * 0.15, pan: 0.15 + rand() * 0.3 });
    }
  }
  const end = rounds * 4 * bar; // (home again, and let it ring)
  play('tone', 50, end, 0.34, -0.3); play('tone', 57, end + 0.1, 0.3, 0.3); play('kalimba', 62, end, 0.7, -0.2); play('kalimba', 69, end + beat / 2, 0.55, -0.15); play('kalimba', 74, end + beat, 0.5, -0.1);
  notes.sort((a, b) => a.at - b.at);
  return { notes, lengthS: end + 6, restS: 2 + rand() * 4 };
}

/** The gain for a slider (0 .. 100): quieter steps low down, as ears expect. 70 is as in the demo Elliott chose. */
export const sliderGain = (v: number): number => (Math.max(0, Math.min(100, v)) / 70) ** 2;
/** The music under the world at the same slider setting. */
export const MUSIC_GAIN = db(-6);
