/**
 * Step 214: the voices, as plain numbers (pure, tested; sound.ts plays them): the Spiritcaller calls a word for each spell
 * as she casts it, and your people answer when you select them or give them an order, in the game's own spirit language.
 * Files: public/sound/voice, made by a voice model from written descriptions (no recordings of anyone).
 *
 * Nothing here may import anything that derives from the planet's size (the title loads it; test/front103.test.ts).
 */
export type Said = 'pick' | 'order' | 'attack';
/** What each kind says: how many lines for being selected, ordered and told to attack (by role: ROLE_KIN .. ROLE_SHADE). */
export const LINES: readonly { readonly who: string; readonly pick: number; readonly order: number; readonly attack: number }[] = [
  { who: 'kin', pick: 3, order: 3, attack: 2 }, { who: 'shield', pick: 2, order: 2, attack: 2 }, { who: 'ember', pick: 2, order: 2, attack: 2 },
  { who: 'singer', pick: 2, order: 2, attack: 1 }, { who: 'shade', pick: 2, order: 2, attack: 1 },
];
export const CALLER_LINES = { who: 'shaman', pick: 2, order: 2, attack: 1 } as const;
/** Voices of each sex for each kind: a person keeps the same one for life. */
export const VOICES_EACH = 2;
/** Each spell's word is there this many times, so that it does not sound the same each cast. */
export const WORD_TAKES = 2;

/** Loudness: an answer; her word (from how high above it is half as loud, as `call` in effects.ts); under her word, answers are softer. */
export const ANSWER_GAIN = 0.55, WORD_GAIN = 1.4, UNDER_WORD = 0.5;
/** Each tribe's Spiritcaller is a little higher or lower than the others, by the tribe. */
export const TRIBE_PITCH = [1, 0.94, 1.06, 0.9] as const;

/** The orders that are fights, and those nobody answers: her spells (she calls their word) and what is no order to people. */
const FIGHT = new Set(['attack', 'attackMove', 'setFire']);
const SILENT = new Set(['cast', 'reveal', 'disguise', 'spellCharge', 'trainCall', 'cancelTrain', 'repeatTrain', 'rally', 'towerCall', 'towerOut', 'sail', 'land']);
export const orderSaid = (kind: string): Said | null => (SILENT.has(kind) ? null : FIGHT.has(kind) ? 'attack' : 'order');

export interface Speaker { readonly id: number; readonly role: number; readonly caller: boolean; readonly man: boolean }
/** The file of a line (without its folder and .mp3), or null for one who does not speak (a Wanderer). */
export function lineOf(s: Speaker, said: Said, n: number): string | null {
  const L = s.caller ? CALLER_LINES : LINES[s.role];
  if (!L) return null;
  const voice = s.caller ? L.who : `${L.who}-${s.man ? 'm' : 'w'}${1 + (s.id % VOICES_EACH)}`;
  return `${voice}-${said}${1 + (n % L[said])}`;
}

/** Seconds between two answers of the same sort; each answer lately (within LATELY s) adds MORE, up to MOST. */
const GAP = 1.8, MORE = 1.1, MOST = 9, LATELY = 14;
/**
 * Who answers and when: one for the whole group, never the same line twice running, and less and less often while the
 * player keeps clicking, so that a big army does not become tiring.
 */
export class Answers {
  private readonly times: number[] = [];
  private readonly last: Record<'pick' | 'order', number> = { pick: -1e9, order: -1e9 };
  private was = '';

  constructor(private readonly random: () => number = Math.random) {}

  next(people: readonly Speaker[], said: Said, now: number): string | null {
    const able = people.filter((p) => lineOf(p, said, 0));
    if (!able.length) return null;
    while (this.times.length && now - this.times[0] > LATELY) this.times.shift();
    const sort = said === 'pick' ? 'pick' : 'order';
    if (now - this.last[sort] < Math.min(MOST, GAP + MORE * Math.max(0, this.times.length - 1))) return null;
    // (An order may answer over the end of its own selection; a selection never over an order.)
    if (sort === 'pick' && now - this.last.order < 1) return null;
    const s = able[Math.floor(this.random() * able.length)], n = Math.floor(this.random() * 6);
    let line = lineOf(s, said, n)!;
    if (line === this.was) line = lineOf(s, said, n + 1)!;
    this.was = line;
    this.last[sort] = now;
    this.times.push(now);
    return line;
  }
}

/** The Spiritcaller's words, by file: Tek, Vairak, Vaikeshu, Mirulay, Weowesh, Goruba, Keshadomba, Dododom, Hessadom, Lunando, Gheshle, Lungro, Zizikee, Fulumey, Onalena, Hargara, Nukavrai, Nukmirura, Eeyan, and Eya miru ona. */
export const WORDS = ['bolt', 'spear', 'embers', 'call', 'wind', 'ward', 'mountain', 'quake', 'level', 'bridge', 'sick', 'hunger', 'swarm', 'veil', 'trance', 'fever', 'drake', 'host', 'step', 'gather'] as const;
export type Word = (typeof WORDS)[number];

const said = (['pick', 'order', 'attack'] as const);
const count = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
/** Every voice file (public/sound/voice/<name>.mp3). */
export const VOICE_FILES: readonly string[] = [
  ...WORDS.flatMap((w) => count(WORD_TAKES).map((n) => `word-${w}${n}`)),
  ...said.flatMap((s) => count(CALLER_LINES[s]).map((n) => `${CALLER_LINES.who}-${s}${n}`)),
  ...LINES.flatMap((L) => ['m', 'w'].flatMap((sex) => count(VOICES_EACH).flatMap((v) => said.flatMap((s) => count(L[s]).map((n) => `${L.who}-${sex}${v}-${s}${n}`))))),
];
