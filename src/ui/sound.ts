/**
 * Step 197: plays the world's sounds and the music (soundscape.ts says what) through the browser's sound engine.
 * Files (public/sound, made by art/sound/make_sounds.py) are fetched when they are first needed. Never touches the rules.
 *
 * Nothing here may import anything that derives from the planet's size (the title loads it; test/front103.test.ts).
 */
import { named } from './names';
import { AT_ONCE, EFFECT_NAMES, type EffectName, EFFECTS, type Heard, THROUGH } from './effects';
import { saveSettings, settings } from './settings';
import { ANSWER_GAIN, TRIBE_PITCH, UNDER_WORD, VOICE_FILES, type Word, WORD_GAIN, WORD_TAKES } from './voices';
import { BED_GAIN, BEDS, type Bed, beds, CALL_KINDS, CALLS, type Call, calls, MUSIC_GAIN, type Near, passage, type Place, sliderGain, TITLE } from './soundscape';

/** One run of a bed fades into the next over this long, s. */
const SEAM_S = 4;
/** How soon the world follows the camera (s), and how far ahead the sounds are set (s). */
const FOLLOW_S = 1.2, AHEAD_S = 1.5;
/** The dulling filter when nothing is dulled, Hz (over all that is heard). */
const CLEAR_HZ = 20000;

interface Line { out: GainNode; src: AudioBufferSourceNode }
interface BedVoice { out: GainNode; side: StereoPannerNode; level: number; next: [number, number]; playing: Set<AudioBufferSourceNode>; quietSince: number }

class Sound {
  private ctx: AudioContext | null = null;
  private world!: GainNode;
  private music!: GainNode;
  private doings!: GainNode;
  /** Step 258: all of it but the voices goes through `rest`, which a great moment hushes and dulls; what makes the moment does not. */
  private rest!: GainNode;
  private muffle!: BiquadFilterNode;
  private moment!: GainNode;
  /** Step 214: the voices, and what is being said now: one answer and one of her words at most. */
  private speech!: GainNode;
  private readonly saying: { answer: Line | null; word: Line | null } = { answer: null, word: null };
  private lastTake = 0;
  /** Step 198: the effects sounding now, when each last began and which of its files that was; files still to fetch ahead. */
  private readonly going = new Map<EffectName, number>();
  private together = 0;
  private readonly lastEffect = new Map<EffectName, { at: number; n: number }>();
  private ahead: string[] = [];
  private readonly buffers = new Map<string, AudioBuffer | 'coming'>();
  private readonly failed = new Map<string, { at: number; times: number }>();
  private readonly voices = new Map<Bed, BedVoice>();
  private readonly lastCall = new Map<Call, number[]>();
  private place: Place = TITLE;
  private timer = 0;
  private nextWave = 0;
  /** How lively each kind is just now (0 .. 1): birds sing a while, then leave it for a while. Changes on its own. */
  private readonly moods = new Map<Call | Bed, { until: number; level: number }>();
  private rise: Float32Array | null = null;
  private fallCurve: Float32Array | null = null;
  /** The music: what is still to be set of this passage, when it began, when the next one begins (the engine's clock). */
  private todo: ReturnType<typeof passage>['notes'] = [];
  private began = 0;
  private nextPassage = 2;
  private readonly heard: number[] = [];
  private last = 0;
  /** For the tools: what was started, newest last. */
  private readonly log: string[] = [];

  /** From the title or the match's start (safe to call twice). Tools (Playwright) hear nothing unless ?sound=1. */
  start(): void {
    const q = new URLSearchParams(location.search), ask = q.get('sound') ?? q.get('music');
    if (this.timer || ask === '0' || (navigator.webdriver && ask !== '1')) return;
    this.timer = window.setInterval(() => this.step(), 250);
    // Chrome lets a page make sound only once it has been clicked or a key pressed.
    const wake = (): void => { this.awake(); if (this.ctx?.state === 'running') for (const t of ['pointerdown', 'keydown']) window.removeEventListener(t, wake, true); };
    for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, wake, true);
    document.addEventListener('visibilitychange', () => this.awake());
    // Step 198: every button of the title, the panels and the menus.
    document.addEventListener('click', (e) => { if ((e.target as Element | null)?.closest?.('button, [role="button"], input[type="checkbox"]')) this.effect('click'); }, true);
    this.ahead = ['click1', 'click2'];
  }

  /** Step 198: a match begins: its effects are fetched ahead, a few at a time, so the first blow is heard. */
  ready(): void {
    // (Step 213: what the player's own hand does first: it is wanted at once.)
    const hand: EffectName[] = ['pick', 'go', 'fight', 'work', 'place'];
    // (Step 214: then the voices of a match's first people, and the rest of the voices last.)
    const first = VOICE_FILES.filter((f) => /^(kin|shaman)/.test(f)), voice = (f: string): string => `voice/${f}`;
    const files = (names: readonly EffectName[]): string[] => names.flatMap((k) => Array.from({ length: EFFECTS[k].files }, (_, i) => `${k}${i + 1}`));
    this.ahead = [...files(hand), ...first.map(voice), ...files(EFFECT_NAMES.filter((k) => !hand.includes(k))), ...VOICE_FILES.filter((f) => !first.includes(f)).map(voice)];
  }

  /** Step 198: something was done or happened. Too many at once, or one too soon after the last, are left out. */
  effect(name: EffectName, heard: Heard = { gain: EFFECTS[name].gain, pan: 0 }): boolean {
    if (!this.on || settings.effectLevel <= 0 || heard.gain < 0.008) return false;
    const c = this.ctx!, E = EFFECTS[name], now = c.currentTime, was = this.lastEffect.get(name), n0 = this.going.get(name) ?? 0;
    if ((was && now - was.at < E.gap) || n0 >= E.most || (this.together >= AT_ONCE && E.high)) return false;
    let n = 1 + Math.floor(Math.random() * E.files);
    if (n === was?.n) n = 1 + (n % E.files);
    const b = this.get(`${name}${n}`);
    if (!b) return false;
    this.lastEffect.set(name, { at: now, n });
    this.going.set(name, n0 + 1);
    this.together++;
    // (Things that fall in the same tick do not sound as one.)
    const soon = E.high ? Math.random() * 0.04 : 0, vary = E.high ? 0.93 + Math.random() * 0.14 : 1;
    this.play(b, THROUGH.has(name) ? this.moment : this.doings, now + soon, heard.gain * (E.high ? 0.8 + Math.random() * 0.3 : 1), heard.pan, vary)
      .addEventListener('ended', () => { this.going.set(name, this.going.get(name)! - 1); this.together--; });
    this.note(`${name}${n}`);
    return true;
  }

  /** Step 214: one of your people answers (a line of voices.ts). A new answer ends the one before it. */
  answer(line: string): boolean {
    const word = this.saying.word;
    return this.say('answer', `voice/${line}`, { gain: ANSWER_GAIN * (word ? UNDER_WORD : 1), pan: 0 }, 1);
  }

  /**
   * Step 214: a Spiritcaller calls a spell's word, heard from where she stands. Your own is heard over a rival's; a
   * rival's waits for nobody (left out while another word sounds). False: the word is not here (yet).
   */
  word(what: Word, heard: Heard, tribe: number, own: boolean): boolean {
    if (this.saying.word && !own) return true;
    this.lastTake = (this.lastTake + 1) % WORD_TAKES;
    return this.say('word', `voice/word-${what}${this.lastTake + 1}`, { gain: heard.gain * WORD_GAIN, pan: heard.pan }, TRIBE_PITCH[tribe % 4]);
  }

  private say(as: 'answer' | 'word', file: string, heard: Heard, rate: number): boolean {
    if (!this.on || settings.voiceLevel <= 0) return false;
    const c = this.ctx!, now = c.currentTime, b = this.get(file);
    if (!b) return false;
    if (heard.gain < 0.008) return true;
    const was = this.saying[as];
    if (was) { was.out.gain.setTargetAtTime(0, now, 0.03); was.src.stop(now + 0.15); }
    const out = c.createGain();
    out.connect(this.speech);
    const line: Line = { out, src: this.play(b, out, now, heard.gain, heard.pan, rate) };
    this.saying[as] = line;
    line.src.addEventListener('ended', () => { out.disconnect(); if (this.saying[as] === line) this.saying[as] = null; });
    this.note(file);
    return true;
  }

  /** What is where the camera looks; a few times a second is enough. */
  set(p: Place): void { this.place = p; }

  /** A flash of lightning: its thunder follows. */
  flash(): void {
    if (this.on && this.place.storm > 0.1) this.call('thunder', 0.7 + Math.random() * 2.5, this.place.storm);
  }

  /** The settings changed. */
  apply(): void {
    this.awake();
    if (!this.ctx) return;
    this.world.gain.setTargetAtTime(settings.sound ? sliderGain(settings.worldLevel) : 0, this.ctx.currentTime, 0.05);
    for (const g of [this.doings, this.moment]) g.gain.setTargetAtTime(settings.sound ? sliderGain(settings.effectLevel) : 0, this.ctx.currentTime, 0.05);
    this.speech.gain.setTargetAtTime(settings.sound ? sliderGain(settings.voiceLevel) : 0, this.ctx.currentTime, 0.05);
    this.music.gain.setTargetAtTime(settings.sound ? sliderGain(settings.musicLevel) * MUSIC_GAIN : 0, this.ctx.currentTime, 0.05);
  }

  /** For the tools. */
  get info(): { state: string; beds: Record<string, number>; files: string[]; log: string[]; musicIn: number; peak: number } {
    const b: Record<string, number> = {};
    for (const [k, v] of this.voices) if (v.level > 0.001) b[k] = Math.round(v.level * 1000) / 1000;
    return { state: this.ctx?.state ?? 'none', beds: b, files: [...this.buffers.keys()], log: [...this.log], musicIn: this.ctx ? this.nextPassage - this.ctx.currentTime : -1, peak: this.peak() };
  }

  private meter: AnalyserNode | null = null;
  private peak(): number {
    if (!this.meter) return 0;
    const a = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(a);
    return a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  }

  private get on(): boolean { return !!this.ctx && this.ctx.state === 'running' && settings.sound; }

  /** Runs while the sound is on and the page can be seen; else everything holds where it is. */
  private awake(): void {
    const want = settings.sound && !document.hidden;
    if (!this.timer) return;
    if (!this.ctx) {
      if (!want) return;
      const c = this.ctx = new AudioContext();
      const guard = c.createDynamicsCompressor(); // (only what would be too loud is held back)
      guard.threshold.value = -6;
      guard.ratio.value = 12;
      guard.connect(c.destination);
      this.meter = c.createAnalyser();
      this.meter.fftSize = 8192;
      guard.connect(this.meter);
      this.world = c.createGain();
      this.music = c.createGain();
      this.doings = c.createGain();
      this.moment = c.createGain();
      this.doings.gain.value = this.moment.gain.value = sliderGain(settings.effectLevel);
      this.moment.connect(guard);
      this.muffle = c.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = CLEAR_HZ;
      this.rest = c.createGain();
      this.rest.connect(this.muffle).connect(guard);
      this.doings.connect(this.rest);
      this.speech = c.createGain();
      this.speech.gain.value = sliderGain(settings.voiceLevel);
      this.speech.connect(guard);
      this.world.gain.value = sliderGain(settings.worldLevel);
      this.music.gain.value = sliderGain(settings.musicLevel) * MUSIC_GAIN;
      this.world.connect(this.rest);
      this.music.connect(this.rest);
      this.rise = Float32Array.from({ length: 33 }, (_, i) => Math.sin((i / 32) * Math.PI / 2));
      this.fallCurve = Float32Array.from(this.rise).reverse();
    }
    if (want && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    else if (!want && this.ctx.state === 'running') void this.ctx.suspend();
  }

  /** The sound if it is here; else it is asked for (again only after a while, if it did not come). */
  private get(name: string): AudioBuffer | null {
    const b = this.buffers.get(name), c = this.ctx!;
    if (b) return b === 'coming' ? null : b;
    const f = this.failed.get(name);
    if (f && performance.now() - f.at < 30000 * f.times) return null;
    this.buffers.set(name, 'coming');
    fetch(`${import.meta.env.BASE_URL}sound/${name}.mp3`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then((a) => c.decodeAudioData(a))
      .then((d) => { this.buffers.set(name, d); })
      .catch(() => { this.buffers.delete(name); this.failed.set(name, { at: performance.now(), times: (f?.times ?? 0) + 1 }); });
    return null;
  }

  /** Starts a sound: at a time of the engine's clock, on a side, louder or softer, faster or slower. */
  private play(b: AudioBuffer, to: AudioNode, when: number, gain: number, pan: number, rate = 1): AudioBufferSourceNode {
    const c = this.ctx!, s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    s.buffer = b;
    s.playbackRate.value = rate;
    g.gain.value = gain;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(g).connect(p).connect(to);
    s.addEventListener('ended', () => { p.disconnect(); });
    s.start(when);
    return s;
  }

  private note(what: string): void {
    this.log.push(what);
    if (this.log.length > 60) this.log.shift();
  }

  private step(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime, dt = Math.min(1, now - this.last);
    this.last = now;
    if (settings.effectLevel > 0 || settings.voiceLevel > 0) for (const f of this.ahead.splice(0, 4)) this.get(f);
    if (settings.worldLevel > 0) { this.stepBeds(now); this.stepCalls(now, dt); }
    this.stepMusic(now);
  }

  private hushed = 0;
  /** The world's own sounds hold their breath (0..1). */
  quieten(k: number): void {
    if (!this.ctx || Math.abs(k - this.hushed) < 0.01) return;
    this.hushed = k;
    this.world.gain.setTargetAtTime(settings.sound ? sliderGain(settings.worldLevel) * (1 - 0.85 * k) : 0, this.ctx.currentTime, 0.3);
  }

  /** Step 258: nearly all goes still for this long (s) and comes back; k: how far (0..1). */
  hush(forS: number, k = 1): void {
    if (!this.ctx) return;
    const g = this.rest.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(1 - 0.94 * k, now, 0.03);
    g.setTargetAtTime(1, now + forS, 0.35);
  }

  /** Step 258: as if heard under water, for this long (s). */
  dull(forS: number): void {
    if (!this.ctx) return;
    const f = this.muffle.frequency, now = this.ctx.currentTime;
    f.cancelScheduledValues(now);
    f.setTargetAtTime(380, now, 0.12);
    f.setTargetAtTime(CLEAR_HZ, now + forS, 0.9);
  }

  private mood(k: Call | Bed, now: number, low: number, quiet: number): number {
    let m = this.moods.get(k);
    if (!m || now > m.until) this.moods.set(k, (m = { until: now + 12 + Math.random() * 30, level: Math.random() < quiet ? 0 : low + (1 - low) * Math.random() }));
    return m.level;
  }

  private stepBeds(now: number): void {
    const c = this.ctx!, want = beds(this.place);
    for (const k of BEDS) {
      let v = this.voices.get(k);
      const level = want[k] < 0.01 ? 0 : want[k] * BED_GAIN[k] * this.mood(k, now, 0.55, 0);
      if (!v) {
        if (!level || !this.get(k)) continue;
        const out = c.createGain(), side = c.createStereoPanner();
        out.gain.value = 0;
        out.connect(side).connect(this.world);
        v = { out, side, level: 0, next: [now, now], playing: new Set(), quietSince: 0 };
        this.voices.set(k, v);
      }
      if (Math.abs(level - v.level) > 0.002 || (level === 0) !== (v.level === 0)) v.out.gain.setTargetAtTime(level, now, FOLLOW_S);
      if (level) v.quietSince = 0;
      else if (v.level) v.quietSince = now;
      v.level = level;
      const at = (this.place as unknown as Record<string, Near | number>)[k];
      if (typeof at === 'object') v.side.pan.setTargetAtTime(at.pan * 0.7, now, FOLLOW_S);
      if (!level) {
        // (Nothing left to hear: its runs stop, and begin anew when it is wanted again.)
        if (v.playing.size && now - v.quietSince > FOLLOW_S * 6) for (const s of v.playing) s.stop();
        if (!v.playing.size) v.next = [now, now];
        continue;
      }
      const b = this.get(k);
      if (b) for (const ear of [0, 1] as const) this.run(v, b, ear, now);
    }
  }

  /** The next run of a bed for one ear, faded over the end of the last. The two ears hear different parts of it: wide. */
  private run(v: BedVoice, b: AudioBuffer, ear: 0 | 1, now: number): void {
    if (v.next[ear] > now + AHEAD_S) return;
    const c = this.ctx!;
    const when = Math.max(now + 0.02, v.next[ear]), from = Math.random() * b.duration * 0.45, long = b.duration - from;
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    s.buffer = b;
    p.pan.value = ear ? 0.75 : -0.75;
    s.connect(g).connect(p).connect(v.out);
    g.gain.setValueCurveAtTime(this.rise!, when, SEAM_S);
    g.gain.setValueCurveAtTime(this.fallCurve!, when + long - SEAM_S, SEAM_S - 0.01);
    s.start(when, from);
    v.playing.add(s);
    s.addEventListener('ended', () => { v.playing.delete(s); p.disconnect(); });
    v.next[ear] = when + long - SEAM_S;
  }

  private stepCalls(now: number, dt: number): void {
    const rate = calls(this.place);
    for (const k of CALL_KINDS) {
      if (rate[k] < 0.02) continue;
      if (k === 'wave') {
        // (Waves roll in one after another, never two at once from nowhere.)
        if (now < this.nextWave) continue;
        if (this.call(k, 0, rate[k])) this.nextWave = now + CALLS.wave.everyS * (0.8 + Math.random() * 0.5);
      } else if (Math.random() < (dt * rate[k] * this.mood(k, now, 0.4, 0.35) * 1.5) / CALLS[k].everyS) this.call(k, 0, 1);
    }
  }

  /** One of a kind's sounds, never the same twice running, near or far off. */
  private call(k: Call, inS: number, size: number): boolean {
    const c = this.ctx!, { files, gain } = CALLS[k], was = this.lastCall.get(k) ?? [];
    // (None of the last few again: with many files, a long while passes before one comes back.)
    const fresh = Array.from({ length: files }, (_, i) => i + 1).filter((i) => !was.includes(i)), n = fresh[Math.floor(Math.random() * fresh.length)];
    const b = this.get(`${k}${n}`);
    if (!b) return false;
    this.lastCall.set(k, [...was, n].slice(-Math.floor(files * 0.6)));
    const far = k === 'wave' ? 0.6 + 0.4 * Math.random() : k === 'thunder' ? 0.5 + 0.5 * Math.random() : (0.2 + 0.8 * Math.random()) ** 1.5;
    const pan = k === 'wave' || k === 'gull' ? this.place.sea.pan * 0.6 + (Math.random() - 0.5) * 0.7 : (Math.random() - 0.5) * 1.8;
    this.play(b, this.world, c.currentTime + 0.05 + inS, gain * far * size, pan, 0.88 + Math.random() * 0.22);
    this.note(`${k}${n}`);
    return true;
  }

  private stepMusic(now: number): void {
    if (!this.todo.length && now >= this.nextPassage && settings.musicLevel > 0) {
      const p = passage(Math.random, this.heard);
      // (Everything it needs is here before it begins.)
      this.todo = p.notes;
      this.began = now + (this.nextPassage > 2 ? 0.5 : 2.5);
      this.nextPassage = this.began + p.lengthS + p.restS;
      this.note(`passage of ${p.notes.length}, then ${Math.round(p.restS)} s of quiet`);
    }
    // (The first piece waits for its instruments, 10 s at most.)
    for (const n of new Set(this.todo.map((x) => x.file))) this.get(n);
    if (this.todo.length && now < 14 && this.began > now && this.todo.some((n) => !(this.buffers.get(n.file) instanceof AudioBuffer))) { this.began += 0.25; this.nextPassage += 0.25; return; }
    while (this.todo.length && this.began + this.todo[0].at < now + AHEAD_S) {
      const n = this.todo.shift()!, b = this.get(n.file);
      // (A sound that is still on its way is left out: the music has gaps anyway.)
      if (!b) continue;
      const at = Math.max(now, this.began + n.at);
      if (n.file.startsWith('tone')) {
        // A tone is two, a hair apart, one to each side.
        this.play(b, this.music, at, n.gain * 0.75, n.pan - 0.55, n.rate * 1.0009);
        this.play(b, this.music, at + 0.35, n.gain * 0.75, n.pan + 0.55, n.rate * 0.9991);
      } else this.play(b, this.music, at, n.gain * 1.5, n.pan, n.rate);
      this.note(n.file);
    }
  }
}

export const sound = new Sound();

/** The sound's rows for the title's and the game's Settings: on or off, the world and the music. */
export function soundRows(parent: HTMLElement): void {
  const on = document.createElement('label');
  on.className = 'set-row';
  on.innerHTML = '<input type="checkbox"><span>Sound<small>All of the game\'s sound.</small></span>';
  const tick = on.querySelector('input')!;
  tick.checked = settings.sound;
  const slides: HTMLInputElement[] = [];
  const slider = (key: 'effectLevel' | 'voiceLevel' | 'worldLevel' | 'musicLevel', name: string, says: string): HTMLLabelElement => {
    const l = document.createElement('label');
    l.className = 'set-row set-slide';
    l.innerHTML = `<span>${name}: <b></b><small>${named(says)}</small><input type="range" min="0" max="100" step="5" data-sound="${key}" style="width: 100%"></span>`;
    const i = l.querySelector('input')!, t = l.querySelector('b')!;
    i.value = String(settings[key]);
    i.disabled = !tick.checked;
    const show = (): void => { t.textContent = i.value === '0' ? 'off ' : `${i.value}% `; };
    show();
    i.addEventListener('input', () => { settings[key] = Number(i.value); saveSettings(); sound.apply(); show(); });
    i.addEventListener('change', () => i.blur()); // the keys go back to the game
    slides.push(i);
    return l;
  };
  const doings = slider('effectLevel', 'Actions and events', 'Work, fights, spells, news and buttons.');
  const voices = slider('voiceLevel', 'Voices', 'The Spiritcaller\'s spell words, and your people answering you.');
  const world = slider('worldLevel', 'The world', 'Wind, water, animals, rain and fire, by where you look.');
  const music = slider('musicLevel', 'Music', 'Thumb piano, hand drums, voices and flute.');
  tick.addEventListener('change', () => {
    settings.sound = tick.checked;
    saveSettings();
    sound.apply();
    for (const i of slides) i.disabled = !tick.checked;
  });
  parent.append(on, doings, voices, world, music);
}
