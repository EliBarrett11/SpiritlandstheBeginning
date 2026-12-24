/**
 * Step 15b: the match's screens. The title (step 18: the match setup: map with a planet preview, rival, fog, start, speed; Begin), the pause menu (Resume,
 * game speed, Restart, Leave to the title), the end screen (Victory / Defeat / Draw, the match time and each side's
 * tally), and a small chip at the top right (pause, speed, the Spiritcaller's return). Carved dark wood and smoked
 * hide like the rest of the interface; the DOM is touched only when something shown changes.
 */
import { HISTORY_EVERY, type SideTally } from '../sim/match';
import { openControls } from './controlsPage';
import { resumeUrl, savedInfo } from './saveSlot';
import { groundColour } from './minimapMath';
import { WILD_LEVEL_NAMES, WILD_NORMAL } from '../sim/wild';
import { WEATHER_CALM, WEATHER_LEVEL_NAMES } from '../sim/weather';
import { TRIBE_NAMES } from '../render/buildings';
import { PLANET_RADIUS_M, planetFor } from '../sim/planetConstants';
import {
  CLASSIC, cleanSettings, LANDMARK_LEVELS, MIX_MAX, MOUNTAIN_LEVELS, parsePlanetCode, PLANET_PRESETS, planetCode, SALTSHORE, sameSettings, TERRAINS,
  WATER_LEVELS, type PlanetSettings,
} from '../sim/planetSettings';

type V = number[];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Metres round the planet between two directions (on this planet, or one of radius r). */
export const arcM = (a: readonly number[], b: readonly number[], r = PLANET_RADIUS_M): number => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * r;

export const SPEEDS = [1, 2, 4] as const;
const LEVELS = ['Easy', 'Normal', 'Hard'] as const;
const LEVEL_TIP = [
  'A slow rival: one lodge, small raids from about 12 minutes.',
  'A fair rival: two lodges, a Watch Tower, raids from about 8 minutes, spells.',
  'A hard rival: three lodges, more warriors, raids from about 5 minutes.',
];

/** Step 18: the choices made on the setup screen before a match. */
export interface MatchSetup {
  /** The map (the planet's seed). */
  seed: number;
  /** The rival's difficulty, 0 Easy .. 2 Hard. */
  level: number;
  /** The rival's village (0 .. 3, not yours) when there is one rival. */
  rival: number;
  /** Step 43: your tribe (village) 0 Bison, 1 Lion, 2 Serpent, 3 Owl. */
  tribe: number;
  /** Step 43: how many computer rivals (1 .. 3; 2 or 3 is a free-for-all against the nearest sites). */
  ais: number;
  /** Step 43: each tribe's population limit (50, 100, 150 or 200). */
  pop: number;
  /** Step 80: wild men in the world: 0 None, 1 Few, 2 Normal, 3 Many. */
  wild: number;
  /** Step 100: the weather: 0 Off, 1 Calm, 2 Wild. */
  weather: number;
  fog: boolean;
  /** 0 Standard start (12 Kin, 3 Huts, 5 wood), 1 Large (20 Kin, 5 Huts, 20 wood). */
  start: number;
  /** Game speed at the start (1, 2 or 4). */
  speed: number;
  /** Terrain types update (P1): the Planet panel's settings (water, mountains, landmarks, the terrain mix). */
  planet: PlanetSettings;
}

/** A map for the preview: ground height (metres) in a direction, and the village centres (unit directions). */
export interface SetupMap {
  ground(x: number, y: number, z: number): number;
  villages: readonly (readonly number[])[];
  /** Share of the planet above the sea, 0..1. */
  land: number;
}

export const START_SIZES = [
  { name: 'Standard', kin: 12, huts: 3, wood: 5 },
  { name: 'Large', kin: 20, huts: 5, wood: 20 },
] as const;
/** Step 102: the tribes' colours, light enough to read on dark wood (Bison, Lion, Serpent, Owl). */
const TRIBE_LINE = ['#e8664f', '#8aa0ff', '#62c47a', '#f2bd45'] as const;
const MAP_MAX = 9999;
/** Step 43: the population limits on offer (people per tribe). */
export const POP_LIMITS = [50, 100, 150, 200] as const;
const TRIBE_TIP = [
  'The Bison clan: red, horned mask, a crown of red feathers.',
  'The Lion clan: indigo, carved stone lion mask and mane.',
  'The Serpent clan: green, snake mask and cobra hood.',
  'The Owl clan: saffron, barn-owl mask and a great feather halo.',
];

/** Villages other than yours, nearest first. */
export function byDistanceFrom(villages: readonly (readonly number[])[], tribe: number): number[] {
  return villages.map((_, k) => k).filter((k) => k !== tribe).sort((a, b) => arcM(villages[tribe], villages[a]) - arcM(villages[tribe], villages[b]));
}
/** Step 43: the rival villages for a setup: the chosen one when there is one rival, else the nearest sites. */
export function rivalsOf(villages: readonly (readonly number[])[], c: Pick<MatchSetup, 'tribe' | 'ais' | 'rival'>): number[] {
  const order = byDistanceFrom(villages, c.tribe);
  if (c.ais <= 1) return [order.includes(c.rival) ? c.rival : order[0]];
  return order.slice(0, Math.min(c.ais, order.length));
}
/** The preview's size (CSS px) and pixel grid. */
const PREVIEW = 232;
const PREVIEW_RES = 150;
/** Kin pace on orders (m/s, step 38), for the times shown. */
const KIN_MS = 3.3;

export interface MatchScreenHandlers {
  /** Begin with these choices (the page may reload for a different map, village, fog or start). */
  begin(setup: MatchSetup): void;
  /** The map for a seed and planet settings (cached by the caller or not; called once per shown planet). */
  mapOf(seed: number, planet: PlanetSettings): SetupMap;
  pause(on: boolean): void;
  speed(x: number): void;
  restart(): void;
  /** Keeps the match first where it can be kept (step 102: Continue on the title picks it up). */
  leave(): void;
}

export interface EndInfo {
  /** 'win', 'lose' or 'draw' for you. */
  result: 'win' | 'lose' | 'draw';
  ticks: number;
  /** Your tally first, then the rivals'. */
  names: string[];
  /** Step 40: how many rivals there were (1 when left out). */
  rivals?: number;
  tallies: SideTally[];
  /** Step 102: each side's tribe (0 Bison .. 3 Owl), for the graph's colours. */
  tribes: number[];
}

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** m:ss or h:mm:ss of rules ticks (10 a second). */
export function clockOf(ticks: number): string {
  const s = Math.floor(ticks / 10);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(ss)}` : `${m}:${two(ss)}`;
}

export class MatchScreens {
  private readonly title: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly endEl: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly chipSpeed: HTMLElement;
  private readonly chipNote: HTMLElement;
  private readonly speedBtns: HTMLButtonElement[] = [];
  private setup: MatchSetup = { seed: 1, level: 1, rival: 1, fog: true, start: 0, speed: 1, tribe: 0, ais: 1, pop: 100, wild: WILD_NORMAL, weather: WEATHER_CALM, planet: CLASSIC };
  /** The Planet panel's mode: 0 Random, 1 Preset, 2 Custom. */
  private planetMode = 1;
  /** The rival's place by distance (0 nearest), kept when the map changes. */
  private rivalRank = 0;
  private readonly maps = new Map<string, SetupMap>();
  private readonly refresh: (() => void)[] = [];
  private previewCanvas!: HTMLCanvasElement;
  private mapInfo!: HTMLElement;
  private seedLabel!: HTMLElement;
  private drawTimer = 0;
  private lastChip = '';
  private readonly saveNote: HTMLElement;
  paused = false;
  speedX = 1;

  constructor(private readonly h: MatchScreenHandlers) {
    // ---- title: the match setup (step 18)
    this.title = el('div', 'match-screen match-title');
    this.title.append(this.buildSetup());
    this.title.style.display = 'none';

    // ---- pause
    this.pauseEl = el('div', 'match-screen match-pause');
    const pb = el('div', 'match-box hud-wood');
    pb.append(el('div', 'match-head', 'Paused'));
    const resume = el('button', 'match-btn match-go', 'Resume') as HTMLButtonElement;
    resume.addEventListener('click', () => this.setPaused(false));
    pb.append(resume);
    pb.append(el('div', 'match-label', 'Game speed'));
    const sr = el('div', 'match-row');
    for (const x of SPEEDS) {
      const b = el('button', 'match-btn', `${x}×`) as HTMLButtonElement;
      b.addEventListener('click', () => this.setSpeed(x));
      this.speedBtns.push(b);
      sr.append(b);
    }
    pb.append(sr);
    const again = el('button', 'match-btn', 'Restart') as HTMLButtonElement;
    again.addEventListener('click', () => this.h.restart());
    // Step 102: leaving keeps the match for Continue on the title.
    const leave = el('button', 'match-btn', 'Save and leave') as HTMLButtonElement;
    leave.addEventListener('click', () => this.h.leave());
    const keys = el('button', 'match-btn', 'Controls') as HTMLButtonElement;
    keys.addEventListener('click', () => openControls());
    const r2 = el('div', 'match-row');
    r2.append(leave, keys, again);
    pb.append(r2);
    this.saveNote = el('div', 'match-hint', '');
    pb.append(this.saveNote);
    this.pauseEl.append(pb);
    this.pauseEl.style.display = 'none';

    // ---- end
    this.endEl = el('div', 'match-screen match-end');
    this.endEl.style.display = 'none';

    // ---- chip
    this.chip = el('div', 'hud hud-wood match-chip');
    const pauseBtn = el('button', 'match-chip-btn', '❚❚') as HTMLButtonElement;
    pauseBtn.dataset.tip = 'Pause (F10)';
    pauseBtn.addEventListener('click', () => this.setPaused(!this.paused));
    this.chipSpeed = el('button', 'match-chip-btn', '1×');
    this.chipSpeed.dataset.tip = 'Game speed (− and =)';
    this.chipSpeed.addEventListener('click', () => this.setSpeed(SPEEDS[(SPEEDS.indexOf(this.speedX as 1) + 1) % SPEEDS.length]));
    this.chipNote = el('span', 'match-chip-note', '');
    this.chip.append(pauseBtn, this.chipSpeed, this.chipNote);
    this.chip.style.display = 'none';

    for (const e of [this.title, this.pauseEl, this.endEl, this.chip]) {
      for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) e.addEventListener(t, (ev) => ev.stopPropagation());
      document.body.append(e);
    }
    this.markSpeed();
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || this.title.style.display !== 'none' || this.endEl.style.display !== 'none') return;
      if (e.code === 'F10' || e.code === 'Pause') {
        e.preventDefault();
        this.setPaused(!this.paused);
      } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(this.speedX as 1) - 1)]);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(this.speedX as 1) + 1)]);
    });
  }

  /** Shows the setup screen with these choices picked (the rules wait until Begin). */
  showTitle(setup: MatchSetup): void {
    this.setup = { ...setup };
    this.planetMode = PLANET_PRESETS.some((p) => sameSettings(p.settings, setup.planet)) ? 1 : 2;
    const m = this.map(setup.seed);
    this.rivalRank = Math.max(0, this.byDistance(m).indexOf(setup.rival));
    this.refreshAll();
    this.title.style.display = '';
  }

  private map(seed: number): SetupMap {
    const key = planetCode(seed, this.setup.planet);
    let m = this.maps.get(key);
    if (!m) {
      m = this.h.mapOf(seed, this.setup.planet);
      if (this.maps.size > 8) this.maps.delete(this.maps.keys().next().value as string);
      this.maps.set(key, m);
    }
    return m;
  }

  /** The other villages ordered nearest first (from yours). */
  private byDistance(m: SetupMap): number[] {
    return byDistanceFrom(m.villages, this.setup.tribe);
  }

  private refreshAll(): void {
    for (const f of this.refresh) f();
  }

  /** The setup box: a planet preview on the left, the choices on the right, Begin below. */
  private buildSetup(): HTMLElement {
    const box = el('div', 'match-box match-setup hud-wood');
    box.append(el('div', 'match-name', 'Spiritlands'), el('div', 'match-sub', 'The Beginning'));
    const cols = el('div', 'setup-cols');
    // Left: the map.
    const left = el('div', 'setup-map');
    left.append(el('div', 'match-label', 'The land'));
    this.previewCanvas = document.createElement('canvas');
    this.previewCanvas.className = 'setup-preview';
    this.previewCanvas.width = this.previewCanvas.height = PREVIEW_RES;
    this.previewCanvas.style.width = this.previewCanvas.style.height = `${PREVIEW}px`;
    left.append(this.previewCanvas);
    const pick = el('div', 'match-row setup-seed');
    const prev = el('button', 'match-btn', '◀') as HTMLButtonElement;
    prev.dataset.tip = 'The map before';
    this.seedLabel = el('span', 'setup-seed-name', '');
    const next = el('button', 'match-btn', '▶') as HTMLButtonElement;
    next.dataset.tip = 'The next map';
    const rnd = el('button', 'match-btn', 'Random') as HTMLButtonElement;
    rnd.dataset.tip = 'Any of 9,999 maps';
    const setSeed = (seed: number): void => {
      this.setup.seed = ((seed - 1 + MAP_MAX) % MAP_MAX) + 1;
      this.seedLabel.textContent = `Map ${this.setup.seed}`;
      this.mapInfo.textContent = 'Shaping the land…';
      // The land takes a moment to shape (a third of a second): let the label change first, and skip maps flicked past.
      clearTimeout(this.drawTimer);
      this.drawTimer = window.setTimeout(() => this.refreshAll(), 120);
    };
    prev.addEventListener('click', () => setSeed(this.setup.seed - 1));
    next.addEventListener('click', () => setSeed(this.setup.seed + 1));
    rnd.addEventListener('click', () => setSeed(1 + Math.floor(Math.random() * MAP_MAX)));
    pick.append(prev, this.seedLabel, next, rnd);
    left.append(pick);
    this.mapInfo = el('div', 'setup-info', '');
    left.append(this.mapInfo);
    left.append(this.buildPlanetPanel(setSeed));
    this.refresh.push(() => {
      const m = this.map(this.setup.seed);
      const order = this.byDistance(m);
      this.setup.rival = order[Math.min(this.rivalRank, order.length - 1)] ?? order[0];
      this.seedLabel.textContent = `Map ${this.setup.seed}`;
      const near = rivalsOf(m.villages, this.setup)[0];
      // Step 44: the planet grows with the tribes (the match loads at that size; the preview keeps this one's shape).
      const radius = planetFor(this.setup.ais + 1).radiusM;
      const d = arcM(m.villages[this.setup.tribe], m.villages[near], radius);
      const who = this.setup.ais > 1 ? `${this.setup.ais} rivals, the nearest` : 'rival';
      this.mapInfo.textContent = `${Math.round(m.land * 100)}% land · ${who} ${Math.round(d)} m away, about ${Math.max(1, Math.round(d / KIN_MS / 60))} min on foot · planet ${radius * 2} m across`;
      this.drawPreview(m);
    });
    cols.append(left);

    // Right: the choices.
    const right = el('div', 'setup-opts');
    const choice = (label: string, names: readonly string[], tips: readonly string[], get: () => number, set: (k: number) => void): HTMLElement => {
      right.append(el('div', 'match-label', label));
      const row = el('div', 'match-row');
      const bs = names.map((name, k) => {
        const b = el('button', 'match-btn', name) as HTMLButtonElement;
        if (tips[k]) b.dataset.tip = tips[k];
        b.addEventListener('click', () => { set(k); this.refreshAll(); });
        row.append(b);
        return b;
      });
      this.refresh.push(() => bs.forEach((b, k) => b.classList.toggle('on', k === get())));
      right.append(row);
      return row;
    };
    choice('Your tribe', TRIBE_NAMES, TRIBE_TIP, () => this.setup.tribe, (k) => (this.setup.tribe = k));
    choice('Rivals', ['1', '2', '3'], ['One computer rival.', 'Two computer rivals: every tribe for itself.', 'Three computer rivals: all four tribes, every tribe for itself.'], () => this.setup.ais - 1, (k) => (this.setup.ais = k + 1));
    choice('Rival strength', LEVELS, LEVEL_TIP, () => this.setup.level, (k) => (this.setup.level = k));
    const whereRow = choice('Rival village', ['Near', 'Middle', 'Far'], ['The closest of the other village sites: early fights.', 'The middle village site.', 'The farthest village site: more time to grow.'], () => this.rivalRank, (k) => (this.rivalRank = k));
    const whereLabel = whereRow.previousElementSibling as HTMLElement;
    // With two or three rivals they take the nearest sites: no village to pick.
    this.refresh.push(() => { for (const e of [whereLabel, whereRow]) e.style.display = this.setup.ais > 1 ? 'none' : ''; });
    choice('Population limit', POP_LIMITS.map(String), POP_LIMITS.map((n) => `At most ${n} people in each tribe.`), () => Math.max(0, POP_LIMITS.indexOf(this.setup.pop as 100)), (k) => (this.setup.pop = POP_LIMITS[k]));
    choice('Wild men', WILD_LEVEL_NAMES, ['No wild men.', 'A few small bands of grey wild men roam the land: call them with Call of Kin.', 'Small bands of grey wild men roam the land and drift towards whoever has fewest people: call them with Call of Kin.', 'Many bands of wild men roam the land.'], () => this.setup.wild, (k) => (this.setup.wild = k));
    choice('Weather', WEATHER_LEVEL_NAMES, ['Always clear skies.', 'Cloud fronts drift over the planet now and then, bringing shade and wind. Every village gets the same share.', 'Twice as many fronts.'], () => this.setup.weather, (k) => (this.setup.weather = k));
    choice('Fog of war', ['On', 'Off'], ['You see only what your people and towers see.', 'The whole planet is in view.'], () => (this.setup.fog ? 0 : 1), (k) => (this.setup.fog = k === 0));
    choice('Starting village', START_SIZES.map((x) => x.name), START_SIZES.map((x) => `${x.kin} Kin, ${x.huts} Huts, ${x.wood} wood, for every tribe.`), () => this.setup.start, (k) => (this.setup.start = k));
    choice('Game speed', SPEEDS.map((x) => `${x}×`), ['', '', ''], () => Math.max(0, SPEEDS.indexOf(this.setup.speed as 1)), (k) => (this.setup.speed = SPEEDS[k]));
    cols.append(right);
    box.append(cols);

    const go = el('button', 'match-btn match-go', 'Begin') as HTMLButtonElement;
    go.dataset.tip = 'Enter';
    const begin = (): void => {
      this.title.style.display = 'none';
      this.setSpeed(this.setup.speed);
      this.h.begin({ ...this.setup });
    };
    go.addEventListener('click', begin);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.titleShown) { e.preventDefault(); begin(); }
    });
    box.append(go);
    // Step 102: the match left unfinished, and the controls page.
    const more = el('div', 'match-row');
    const saved = savedInfo();
    if (saved) {
      const cont = el('button', 'match-btn', `Continue your match (${clockOf(saved.ticks)})`) as HTMLButtonElement;
      cont.dataset.tip = `${TRIBE_NAMES[saved.tribe]} on map ${saved.seed}, ${saved.rivals} ${saved.rivals === 1 ? 'rival' : 'rivals'}, ${LEVELS[saved.level]}. Saved ${new Date(saved.at).toLocaleString()}.`;
      cont.addEventListener('click', () => { const u = resumeUrl(); if (u) location.href = u; });
      more.append(cont);
    }
    const keys = el('button', 'match-btn', 'Controls') as HTMLButtonElement;
    keys.dataset.tip = 'Every key and mouse control (F9)';
    keys.addEventListener('click', () => openControls());
    more.append(keys);
    box.append(more);
    box.append(el('div', 'match-hint', 'Grow your village, train warriors, and drive the rival tribes from the land. F10 pauses; − and = change the game speed.'));
    return box;
  }

  /**
   * Terrain types update (P1): the Planet panel under the map. Random (a new planet each press), Preset (ready-made
   * planets) or Custom (how much of each terrain, water, mountains, landmarks, the starting terrain), and the planet
   * code (the seed and settings in one; paste one to load it).
   */
  private buildPlanetPanel(setSeed: (seed: number) => void): HTMLElement {
    const box = el('div', 'setup-planet');
    box.append(el('div', 'match-label', 'Planet'));
    const redraw = (): void => {
      this.mapInfo.textContent = 'Shaping the land…';
      clearTimeout(this.drawTimer);
      this.drawTimer = window.setTimeout(() => this.refreshAll(), 120);
    };
    const setPlanet = (p: Partial<PlanetSettings>): void => {
      this.setup.planet = cleanSettings({ ...this.setup.planet, ...p });
      redraw();
    };
    const pickInt = (n: number): number => Math.floor(Math.random() * n);
    const roll = (): void => {
      const built = TERRAINS.map((t) => t.built);
      const mix = built.map((b) => (b ? 1 + pickInt(MIX_MAX) : 0));
      this.setup.planet = cleanSettings({ mix, water: pickInt(WATER_LEVELS.length), mountains: pickInt(MOUNTAIN_LEVELS.length), landmarks: 1 + pickInt(LANDMARK_LEVELS.length - 1), mixedStarts: false });
      setSeed(1 + pickInt(MAP_MAX));
    };
    // Modes.
    const modes = el('div', 'match-row');
    const modeNames = ['Random', 'Preset', 'Custom'];
    const modeTips = ['A new planet each press: any map, any mix.', 'Ready-made planets.', 'Set how much of each terrain, water, mountains and landmarks.'];
    const modeBtns = modeNames.map((name, k) => {
      const b = el('button', 'match-btn', name) as HTMLButtonElement;
      b.dataset.tip = modeTips[k];
      b.addEventListener('click', () => {
        this.planetMode = k;
        if (k === 0) roll();
        this.refreshAll();
      });
      modes.append(b);
      return b;
    });
    box.append(modes);
    // Presets.
    const presets = el('div', 'match-row setup-presets');
    const presetBtns = PLANET_PRESETS.map((p) => {
      const b = el('button', 'match-btn', p.name) as HTMLButtonElement;
      b.dataset.tip = p.tip;
      b.addEventListener('click', () => setPlanet(p.settings));
      presets.append(b);
      return b;
    });
    box.append(presets);
    // Custom.
    const custom = el('div', 'setup-custom');
    const sliderRow = (label: string, tip: string, max: number, names: readonly string[] | null, get: () => number, set: (x: number) => void): (() => void) => {
      const row = el('label', 'setup-slider');
      row.dataset.tip = tip;
      const name = el('span', 'setup-slider-name', label);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = String(max);
      input.step = '1';
      const val = el('span', 'setup-slider-val', '');
      input.addEventListener('input', () => { val.textContent = names ? names[Number(input.value)] : input.value; });
      input.addEventListener('change', () => set(Number(input.value)));
      row.append(name, input, val);
      custom.append(row);
      return () => { input.value = String(get()); val.textContent = names ? names[get()] : String(get()); };
    };
    const syncs: (() => void)[] = [];
    custom.append(el('div', 'setup-sub', 'Terrain'));
    // (A slider per built terrain once there are two to mix; until then only the note.)
    const mixable = TERRAINS.filter((t) => t.built).length > 1;
    TERRAINS.forEach((t, k) => {
      if (!t.built || !mixable) return;
      syncs.push(sliderRow(t.name, `How much ${t.name} the planet has.`, MIX_MAX, null, () => this.setup.planet.mix[k], (x) => {
        const mix = [...this.setup.planet.mix];
        mix[k] = x;
        setPlanet({ mix });
      }));
    });
    const soon = TERRAINS.filter((t) => !t.built).map((t) => t.name);
    custom.append(el('div', 'setup-soon', `Greenwood for now. Coming with the next updates: ${soon.join(', ')}.`));
    custom.append(el('div', 'setup-sub', 'The whole planet'));
    syncs.push(sliderRow('Water', 'How much of the planet is sea.', WATER_LEVELS.length - 1, WATER_LEVELS, () => this.setup.planet.water, (x) => setPlanet({ water: x })));
    syncs.push(sliderRow('Mountains', 'How tall the mountain ranges stand.', MOUNTAIN_LEVELS.length - 1, MOUNTAIN_LEVELS, () => this.setup.planet.mountains, (x) => setPlanet({ mountains: x })));
    syncs.push(sliderRow('Landmarks', 'How many natural landmarks: rocks, giant trees, craters, gorges.', LANDMARK_LEVELS.length - 1, LANDMARK_LEVELS, () => this.setup.planet.landmarks, (x) => setPlanet({ landmarks: x })));
    const starts = el('div', 'match-row');
    const startBtns = ['Same for all', 'Mixed'].map((name, k) => {
      const b = el('button', 'match-btn', name) as HTMLButtonElement;
      b.dataset.tip = k ? 'Each tribe starts in a different terrain.' : 'Every tribe starts in the same terrain (the fairest).';
      b.addEventListener('click', () => setPlanet({ mixedStarts: k === 1 }));
      starts.append(b);
      return b;
    });
    const startsLabel = el('div', 'setup-sub', 'Starting terrain');
    custom.append(startsLabel, starts);
    box.append(custom);
    // The planet code.
    const codeRow = el('div', 'match-row setup-code');
    const code = document.createElement('input');
    code.className = 'setup-code-input';
    code.spellcheck = false;
    code.dataset.tip = 'This planet\'s code: paste one and press Enter to load that planet.';
    const copy = el('button', 'match-btn', 'Copy') as HTMLButtonElement;
    copy.addEventListener('click', () => { void navigator.clipboard?.writeText(code.value); copy.textContent = 'Copied'; window.setTimeout(() => (copy.textContent = 'Copy'), 1200); });
    const load = (): void => {
      const got = parsePlanetCode(code.value);
      if (!got) { code.classList.add('bad'); return; }
      code.classList.remove('bad');
      this.setup.planet = got.settings;
      this.planetMode = PLANET_PRESETS.some((p) => sameSettings(p.settings, got.settings)) ? 1 : 2;
      if (got.seed !== null) setSeed(got.seed); else redraw();
    };
    code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') load(); });
    code.addEventListener('change', load);
    codeRow.append(el('span', 'setup-code-name', 'Planet code'), code, copy);
    box.append(codeRow);

    this.refresh.push(() => {
      const p = this.setup.planet;
      modeBtns.forEach((b, k) => b.classList.toggle('on', k === this.planetMode));
      presets.style.display = this.planetMode === 1 ? '' : 'none';
      custom.style.display = this.planetMode === 2 ? '' : 'none';
      presetBtns.forEach((b, k) => b.classList.toggle('on', sameSettings(PLANET_PRESETS[k].settings, p)));
      for (const f of syncs) f();
      // (Step 98: Saltshore is only the coast: nobody starts in it.)
      const several = p.mix.filter((x, k) => x > 0 && k !== SALTSHORE).length > 1;
      startsLabel.style.display = starts.style.display = several ? '' : 'none';
      startBtns.forEach((b, k) => b.classList.toggle('on', (k === 1) === p.mixedStarts));
      if (document.activeElement !== code) code.value = planetCode(this.setup.seed, p);
      code.classList.remove('bad');
    });
    return box;
  }

  /**
   * The whole planet as one disc centred on your village, the rival straight up: distance from the centre is the angle
   * round the planet (the far side is the rim). Land and sea shaded by height, the village sites as marks.
   */
  private drawPreview(m: SetupMap): void {
    const ctx = this.previewCanvas.getContext('2d')!;
    const R = PREVIEW_RES;
    const foes = rivalsOf(m.villages, this.setup);
    const c = unit(m.villages[this.setup.tribe]);
    const rv = unit(m.villages[foes[0]]);
    let f = sub(rv, scale(c, dot(rv, c)));
    if (Math.hypot(f[0], f[1], f[2]) < 1e-6) f = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    f = unit(f);
    const r = cross(f, c);
    const img = ctx.createImageData(R, R);
    const dirAt = (x: number, y: number): number[] | null => {
      const rr = Math.hypot(x, y);
      if (rr > 1) return null;
      const a = rr * Math.PI, s = Math.sin(a), co = Math.cos(a);
      const ux = rr > 1e-9 ? x / rr : 0, uy = rr > 1e-9 ? y / rr : 0;
      return [0, 1, 2].map((k) => c[k] * co + (r[k] * ux + f[k] * uy) * s);
    };
    for (let py = 0; py < R; py++)
      for (let px = 0; px < R; px++) {
        const x = ((px + 0.5) / R) * 2 - 1, y = 1 - ((py + 0.5) / R) * 2;
        const d = dirAt(x, y);
        const o = (py * R + px) * 4;
        if (!d) { img.data[o + 3] = 0; continue; }
        const h = m.ground(d[0], d[1], d[2]);
        const d2 = dirAt(x + 1.5 / R, y + 1.5 / R);
        const h2 = d2 ? m.ground(d2[0], d2[1], d2[2]) : h;
        const shade = Math.max(0.6, Math.min(1.35, 1 + (h - h2) * 0.08));
        const col = groundColour(h, shade);
        // The far side darkens a little towards the rim.
        const rim = 1 - 0.35 * Math.max(0, Math.hypot(x, y) - 0.6) / 0.4;
        img.data[o] = ((col >> 16) & 255) * rim;
        img.data[o + 1] = ((col >> 8) & 255) * rim;
        img.data[o + 2] = (col & 255) * rim;
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    // Village marks: yours gold in the middle, the rival red, the other sites pale.
    m.villages.forEach((v, k) => {
      const u = unit(v);
      const cz = dot(u, c), cx = dot(u, r), cy = dot(u, f);
      const a = Math.acos(Math.max(-1, Math.min(1, cz))) / Math.PI, t = Math.hypot(cx, cy) || 1;
      const you = k === this.setup.tribe, foe = foes.includes(k);
      const x = ((!you ? (cx / t) * a : 0) + 1) * 0.5 * R, y = (1 - (!you ? (cy / t) * a : 0)) * 0.5 * R;
      ctx.beginPath();
      ctx.arc(x, y, you || foe ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = you ? '#f2c94c' : foe ? '#d9483b' : 'rgba(234, 214, 174, 0.55)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(20, 12, 7, 0.9)';
      ctx.stroke();
      if (you || foe) {
        ctx.font = '600 11px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f3e2bd';
        ctx.strokeStyle = 'rgba(10, 6, 3, 0.85)';
        ctx.lineWidth = 3;
        const label = you ? 'You' : 'Rival';
        ctx.strokeText(label, x, y - 9);
        ctx.fillText(label, x, y - 9);
      }
    });
  }

  get titleShown(): boolean {
    return this.title.style.display !== 'none';
  }

  get endShown(): boolean {
    return this.endEl.style.display !== 'none';
  }

  /** The chip at the top right (shown once the match runs). */
  showChip(on: boolean): void {
    this.chip.style.display = on ? '' : 'none';
  }

  /** Step 102: a line in the pause menu about the save. */
  setSaveNote(text: string): void {
    this.saveNote.textContent = text;
  }

  setPaused(on: boolean): void {
    this.paused = on;
    this.pauseEl.style.display = on ? '' : 'none';
    this.h.pause(on);
    this.lastChip = '';
  }

  setSpeed(x: number): void {
    this.speedX = x;
    this.markSpeed();
    this.h.speed(x);
    this.lastChip = '';
  }

  private markSpeed(): void {
    this.speedBtns.forEach((b, k) => b.classList.toggle('on', SPEEDS[k] === this.speedX));
    this.chipSpeed.textContent = `${this.speedX}×`;
  }

  /** Per frame: the match clock and a note (her return), only when they change. */
  update(ticks: number, note: string): void {
    const s = `${clockOf(ticks)}${note ? ` · ${note}` : ''}${this.paused ? ' · paused' : ''}`;
    if (s === this.lastChip) return;
    this.lastChip = s;
    this.chipNote.textContent = s;
  }

  /** The end screen. */
  showEnd(info: EndInfo): void {
    const e = this.endEl;
    e.replaceChildren();
    const box = el('div', 'match-box hud-wood');
    box.append(el('div', `match-head match-${info.result}`, info.result === 'win' ? 'Victory' : info.result === 'lose' ? 'Defeat' : 'Draw'));
    box.append(el('div', 'match-sub', info.result === 'win' ? ((info.rivals ?? 1) > 1 ? 'The rival tribes are gone from the land.' : 'The rival tribe is gone from the land.') : info.result === 'lose' ? 'Your village is gone.' : 'No one is left.'));
    box.append(el('div', 'match-label', `Match time ${clockOf(info.ticks)}`));
    const table = el('table', 'match-table');
    const head = document.createElement('tr');
    head.append(el('th', '', ''));
    for (const n of info.names) head.append(el('th', '', n));
    table.append(head);
    const rows: [string, (t: SideTally) => number][] = [
      ['Most people at once', (t) => t.peak],
      ['Warriors trained', (t) => t.trained],
      ['People lost', (t) => t.lost],
      ['Enemies beaten in fights', (t) => t.kills],
      ['Buildings raised', (t) => t.built],
      ['Buildings lost', (t) => t.razed],
      ['Logs cut', (t) => t.logs],
      ['Spells cast', (t) => t.casts],
    ];
    for (const [label, f] of rows) {
      const tr = document.createElement('tr');
      tr.append(el('td', '', label));
      for (const t of info.tallies) tr.append(el('td', 'num', String(f(t))));
      table.append(tr);
    }
    box.append(table);
    if (info.tallies[0]?.history.length > 1) box.append(this.graph(info));
    const r = el('div', 'match-row');
    const again = el('button', 'match-btn match-go', 'Play again') as HTMLButtonElement;
    again.addEventListener('click', () => this.h.restart());
    const watch = el('button', 'match-btn', 'Keep looking') as HTMLButtonElement;
    watch.addEventListener('click', () => { e.style.display = 'none'; e.dataset.closed = '1'; });
    const leave = el('button', 'match-btn', 'Leave to the title') as HTMLButtonElement;
    leave.addEventListener('click', () => this.h.leave());
    r.append(again, watch, leave);
    box.append(r);
    e.append(box);
    e.style.display = '';
  }

  /** Step 102: how many people (or warriors) each side had over the match, a line per side in its tribe's colour. */
  private graph(info: EndInfo): HTMLElement {
    const W = 460, H = 130, L = 30, B = 18, T = 8;
    const out = el('div', '');
    const pick = el('div', 'match-row');
    const plot = el('div', '');
    const draw = (of: (t: SideTally) => number[]): void => {
      const series = info.tallies.map(of);
      const n = Math.max(...series.map((s) => s.length));
      const top = Math.max(10, Math.ceil(Math.max(...series.flat()) / 10) * 10);
      const x = (k: number): number => L + (k / Math.max(1, n - 1)) * (W - L - 6);
      const y = (v: number): number => T + (1 - v / top) * (H - T - B);
      const grid = [0, top / 2, top].map((v) => `<line x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(234,214,174,.16)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
      // (The first note is taken 30 s in.)
      const ends = `<text x="${L}" y="${H - 3}">${clockOf(HISTORY_EVERY)}</text><text x="${W - 6}" y="${H - 3}" text-anchor="end">${clockOf(n * HISTORY_EVERY)}</text>`;
      const lines = series.map((s, k) => `<polyline fill="none" stroke="${TRIBE_LINE[info.tribes[k] % 4]}" stroke-width="${k ? 2 : 3}" stroke-linejoin="round" points="${s.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`).reverse().join('');
      plot.innerHTML = `<svg class="match-graph" viewBox="0 0 ${W} ${H}" font-size="11" fill="#ead6ae">${grid}${ends}${lines}</svg>`;
    };
    const kinds: [string, (t: SideTally) => number[]][] = [['People over time', (t) => t.history], ['Warriors over time', (t) => t.army]];
    const btns = kinds.map(([name, of], k) => {
      const b = el('button', 'match-btn', name) as HTMLButtonElement;
      b.addEventListener('click', () => { btns.forEach((o, j) => o.classList.toggle('on', j === k)); draw(of); });
      pick.append(b);
      return b;
    });
    btns[0].classList.add('on');
    draw(kinds[0][1]);
    const legend = el('div', 'match-legend');
    info.names.forEach((name, k) => {
      const s = el('span', '');
      const i = document.createElement('i');
      i.style.background = TRIBE_LINE[info.tribes[k] % 4];
      s.append(i, name);
      legend.append(s);
    });
    out.append(pick, plot, legend);
    return out;
  }

  /** The end screen was shown once (closed with Keep looking or still open). */
  get ended(): boolean {
    return this.endEl.childElementCount > 0;
  }
}
