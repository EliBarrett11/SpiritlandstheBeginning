/**
 * Step 192: background music. Ten tracks (public/music, made for this game): a theme for each tribe, dawn, day, night,
 * chanting, battle and a big one for a won match. Only the track that plays is fetched, as it plays, so the game starts as fast
 * as before. It runs from the title on (the same page), and never touches the rules.
 *
 * pickTrack (pure, tested) says what should play; Music fades between two <audio> elements. Nothing here may import
 * anything that derives from the planet's size (the title loads it; test/front103.test.ts).
 */
import { saveSettings, settings } from './settings';

export type Track = 'bison' | 'lion' | 'serpent' | 'owl' | 'dawn' | 'day' | 'night' | 'chant' | 'battle' | 'triumph';
export const TRACKS: readonly Track[] = ['bison', 'lion', 'serpent', 'owl', 'dawn', 'day', 'night', 'chant', 'battle', 'triumph'];
const THEMES: readonly Track[] = ['bison', 'lion', 'serpent', 'owl'];

export interface MusicScene {
  /** Your tribe, 0 .. 3. */
  tribe: number;
  /** In a match (else the title and setup). */
  match: boolean;
  part: 'dawn' | 'day' | 'dusk' | 'night';
  /** People in a fight that the player is in or is watching (see fightSize). */
  fight: number;
  /** The camera is at your Spirit Circle. */
  circle: boolean;
  /** The match's clock, s. */
  seconds: number;
  end: 'win' | 'lose' | null;
}

export const MUSIC = {
  /** So many people fighting start the battle track; it stays until fewer than `calm` have fought for `calmS`. */
  fight: 8, calm: 3, calmS: 14,
  /** Fades, s: into a battle or the end, and between calm tracks. Quiet between two calm tracks, s. */
  fastS: 2.5, slowS: 6, restS: 20,
  /** A calm track plays at least this long before the time of day changes it, s. */
  holdS: 50,
  /** From here on (s) the big track is one of the day's. */
  lateS: 1200,
} as const;

/** The calm tracks for a scene, in turn. */
export function calmTracks(s: MusicScene): Track[] {
  const own = THEMES[s.tribe] ?? 'bison';
  if (!s.match) return [own];
  if (s.part === 'dawn') return ['dawn', own];
  if (s.part === 'day') return s.seconds >= MUSIC.lateS ? ['day', own, 'triumph'] : ['day', own];
  return ['night', 'chant'];
}

/** What plays next: `last` is the calm track that played before (null: the match begins, with your tribe's own theme). */
export function pickTrack(s: MusicScene, battle: boolean, last: Track | null): Track {
  if (s.end) return s.end === 'win' ? 'triumph' : 'chant';
  if (battle) return 'battle';
  if (s.match && last === null) return THEMES[s.tribe] ?? 'bison';
  if (s.circle && s.match && last !== 'chant') return 'chant';
  const list = calmTracks(s);
  return list[(last ? list.indexOf(last) + 1 : 0) % list.length];
}

/** Whether the battle track should play, from the fight's size now and when it was last a fight worth the name (s). */
export function battleNow(was: boolean, fight: number, now: number, lastFight: number): boolean {
  return fight >= MUSIC.fight || (was && (fight >= MUSIC.calm || now - lastFight < MUSIC.calmS));
}

/** The loudness (0 .. 1) for the slider (0 .. 100): quieter steps low down, as ears expect. */
export const loudness = (volume: number): number => (Math.max(0, Math.min(100, volume)) / 100) ** 2;

interface Deck { el: HTMLAudioElement; track: Track; level: number; target: number; fadeS: number }

class Music {
  private decks: Deck[] = [];
  private scene: MusicScene = { tribe: 0, match: false, part: 'day', fight: 0, circle: false, seconds: 0, end: null };
  private now: Track | null = null;
  private lastCalm: Track | null = null;
  private battle = false;
  private lastFight = -1e9;
  private startedAt = 0;
  private restUntil = 0;
  private failures = 0;
  private timer = 0;
  private lastStep = 0;
  private waiting = false;

  /** From the title or the match's start (safe to call twice). Tools (Playwright) hear nothing unless ?music=1. */
  start(tribe: number): void {
    this.scene.tribe = tribe;
    const ask = new URLSearchParams(location.search).get('music');
    if (this.timer || ask === '0' || (navigator.webdriver && ask !== '1')) return;
    this.lastStep = performance.now() / 1000;
    this.timer = window.setInterval(() => this.step(), 100);
    document.addEventListener('visibilitychange', () => this.sound());
  }

  /** What goes on in the game; a few times a second is enough. */
  set(s: Partial<MusicScene>): void {
    const began = s.match && !this.scene.match;
    Object.assign(this.scene, s);
    if (began) {
      this.lastCalm = null;
      // (The title already plays the theme: it carries on through the loading screen.)
      if (this.now === THEMES[this.scene.tribe]) this.lastCalm = this.now;
    }
  }

  /** The settings: on or off, and how loud (0 .. 100). Applies at once. */
  apply(): void {
    this.sound();
  }

  /** For the tools: what plays now. */
  get info(): { track: Track | null; battle: boolean; decks: { track: Track; level: number; at: number; paused: boolean }[] } {
    return { track: this.now, battle: this.battle, decks: this.decks.map((d) => ({ track: d.track, level: d.level, at: d.el.currentTime, paused: d.el.paused })) };
  }

  private get audible(): boolean {
    return settings.music && settings.musicVolume > 0 && !document.hidden;
  }

  private sound(): void {
    for (const d of this.decks) {
      d.el.volume = loudness(settings.musicVolume) * d.level;
      if (!this.audible) d.el.pause();
      else if (d.el.paused && !d.el.ended && d.target > 0) this.play(d.el);
    }
  }

  /** Chrome lets a page make sound only once it has been clicked or a key pressed: then it starts. */
  private play(el: HTMLAudioElement): void {
    el.play().catch((e: unknown) => {
      if ((e as DOMException)?.name !== 'NotAllowedError' || this.waiting) return;
      this.waiting = true;
      const go = (): void => {
        this.waiting = false;
        for (const t of ['pointerdown', 'keydown']) window.removeEventListener(t, go, true);
        this.sound();
      };
      for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, go, true);
    });
  }

  private change(t: Track | null, fadeS: number, now: number): void {
    for (const d of this.decks) { d.target = 0; d.fadeS = fadeS; }
    this.now = t;
    if (!t) return;
    if (t !== 'battle' && !this.scene.end) this.lastCalm = t;
    this.startedAt = now;
    const el = new Audio(`${import.meta.env.BASE_URL}music/${t}.mp3`);
    // (A won or lost match, a battle and the title go round; calm tracks give way to the next.)
    el.loop = t === 'battle' || !this.scene.match;
    el.volume = 0;
    const d: Deck = { el, track: t, level: 0, target: 1, fadeS: this.decks.length ? fadeS : 1.5 };
    el.addEventListener('playing', () => { this.failures = 0; });
    el.addEventListener('error', () => this.ended(d, true));
    el.addEventListener('ended', () => this.ended(d, false));
    this.decks.push(d);
    if (this.audible) this.play(el);
  }

  private ended(d: Deck, failed: boolean): void {
    this.decks = this.decks.filter((x) => x !== d);
    if (d.target === 0 || this.now !== d.track) return;
    // (A track that does not come is not asked for again at once: the game goes on without it.)
    if (failed) this.failures++;
    this.now = null;
    this.restUntil = performance.now() / 1000 + (failed ? 30 * this.failures : MUSIC.restS);
  }

  private step(): void {
    const now = performance.now() / 1000, dt = Math.min(1, now - this.lastStep);
    this.lastStep = now;
    if (!this.audible) return;
    const s = this.scene;
    for (const d of this.decks) d.level = d.target > d.level ? Math.min(d.target, d.level + dt / d.fadeS) : Math.max(d.target, d.level - dt / d.fadeS);
    for (const d of this.decks) if (d.target === 0 && d.level === 0) { d.el.pause(); d.el.removeAttribute('src'); }
    this.decks = this.decks.filter((d) => d.target > 0 || d.level > 0);
    this.sound();
    if (this.waiting) return;
    if (s.fight >= MUSIC.calm) this.lastFight = now;
    this.battle = s.match && !s.end && battleNow(this.battle, s.fight, now, this.lastFight);
    const want = pickTrack(s, this.battle, this.lastCalm);
    if (s.end || this.battle) {
      if (this.now !== want && (this.now !== null || !s.end || this.lastCalm !== want) && !(this.failures && now < this.restUntil)) {
        if (s.end) this.lastCalm = want;
        this.change(want, MUSIC.fastS, now);
      }
    } else if (this.now === 'battle') {
      // After a fight: a quiet moment, then the time of day's.
      this.change(null, MUSIC.slowS, now);
      this.restUntil = now + MUSIC.slowS;
    } else if (this.now === null) {
      if (now >= this.restUntil) this.change(want, MUSIC.slowS, now);
    } else {
      // The title follows the tribe picked; in a match a calm track gives way when the time of day has moved on.
      const fits = calmTracks(s).includes(this.now) || (s.match && (THEMES.includes(this.now) || (s.circle && this.now === 'chant')));
      if (!fits && (!s.match || now - this.startedAt > MUSIC.holdS)) this.change(want, s.match ? MUSIC.slowS : MUSIC.fastS, now);
    }
  }
}

export const music = new Music();

/** The two settings, for whatever screen shows them (0 .. 100). */
export const musicSettings = {
  get on(): boolean { return settings.music; },
  get volume(): number { return settings.musicVolume; },
  set(v: { on?: boolean; volume?: number }): void {
    if (v.on !== undefined) settings.music = v.on;
    if (v.volume !== undefined) settings.musicVolume = Math.max(0, Math.min(100, Math.round(v.volume)));
    saveSettings();
    music.apply();
  },
};

/** The Music switch and slider: two rows for the title's and the game's Settings. */
export function musicRows(parent: HTMLElement): void {
  const on = document.createElement('label');
  on.className = 'set-row';
  on.innerHTML = '<input type="checkbox"><span>Music<small>Follows your tribe, the time of day and the fighting.</small></span>';
  const tick = on.querySelector('input')!;
  tick.checked = musicSettings.on;
  const vol = document.createElement('label');
  vol.className = 'set-row set-slide';
  vol.innerHTML = '<span>Music volume: <b></b><input type="range" min="0" max="100" step="5"></span>';
  const slide = vol.querySelector('input')!, text = vol.querySelector('b')!;
  slide.value = String(musicSettings.volume);
  const show = (): void => { text.textContent = `${slide.value}%`; slide.disabled = !tick.checked; };
  tick.addEventListener('change', () => { musicSettings.set({ on: tick.checked }); show(); });
  slide.addEventListener('input', () => { musicSettings.set({ volume: Number(slide.value) }); show(); });
  slide.addEventListener('change', () => slide.blur()); // the keys go back to the game
  show();
  parent.append(on, vol);
}
