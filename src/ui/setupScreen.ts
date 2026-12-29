/**
 * The match setup (step 18; the Planet panel: terrain types P1): the map with a planet preview, tribe, rivals, fog, start
 * and the rest, then Begin. Step 103: it runs before the game is loaded, over the title's painting; the planets are shaped
 * in a worker (setupWorker.ts). May not import anything that derives from the planet's size (src/sim/matchOptions.ts).
 */
import { TRIBE_NAMES, TRIBE_WAYS, WEATHER_LEVEL_NAMES, WILD_LEVEL_NAMES } from '../sim/matchOptions';
import { planetFor } from '../sim/planetConstants';
import {
  cleanSettings, LANDMARK_LEVELS, MIX_MAX, MOUNTAIN_LEVELS, parsePlanetCode, planetCode, SALTSHORE, sameSettings, TERRAINS,
  WATER_LEVELS, type PlanetSettings,
} from '../sim/planetSettings';
import { landLine, PRESET_GROUPS, presetOf, randomPlanet, terrainLine } from './planetChoices';
import { arcM, byDistanceFrom, defaultPop, newLuck, POP_LIMITS, rivalsOf, SPEEDS, START_SIZES, type MatchSetup } from './matchSetup';
import { onDisc, PREVIEW_RES, previewFrame } from './setupPreview';
import type { MapAsk, MapReply } from './setupWorker';

const LEVELS = ['Easy', 'Normal', 'Hard'] as const;
const LEVEL_TIP = [
  'A slow rival: one lodge, small raids from about 12 minutes.',
  'A fair rival: two lodges, a Watch Tower, raids from about 8 minutes, spells.',
  'A hard rival: three lodges, more warriors, raids from about 5 minutes.',
];

const MAP_MAX = 9999;
const TRIBE_TIP = [
  'The Bison clan: red, horned mask, a crown of red feathers.',
  'The Lion clan: indigo, carved stone lion mask and mane.',
  'The Serpent clan: green, snake mask and cobra hood.',
  'The Owl clan: saffron, barn-owl mask and a great feather halo.',
];

/** The preview's size (CSS px) and pixel grid. */
const PREVIEW = 232;
/** Kin pace on orders (m/s, step 38), for the times shown. */
const KIN_MS = 3.3;

/** A shaped map: the village centres (unit directions) and the share of the planet above the sea, 0..1. */
interface SetupMap { villages: number[][]; land: number }

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class SetupScreen {
  readonly el = el('div', 'match-screen match-title');
  private setup: MatchSetup;
  /** The Planet panel's mode: 0 Random, 1 Preset, 2 Custom. */
  private planetMode: number;
  /** The rival's place by distance (0 nearest), kept when the map changes; null until the first map is in. */
  private rivalRank: number | null = null;
  private readonly refresh: (() => void)[] = [];
  private previewCanvas!: HTMLCanvasElement;
  private mapInfo!: HTMLElement;
  private seedLabel!: HTMLElement;
  private drawTimer = 0;
  private readonly worker = new Worker(new URL('./setupWorker.ts', import.meta.url), { type: 'module', name: 'planet-preview' });
  private readonly waiting = new Map<number, { ok: (m: MapReply) => void; no: (e: Error) => void }>();
  private asks = 0;
  /** The maps' villages by planet code. */
  private readonly maps = new Map<string, Promise<SetupMap>>();
  private shown = 0;
  private begun = false;

  /** Step 160: `online` are the other tribes' villages in an online lobby: the lobby has the tribes and players, this screen the rest. */
  constructor(setup: MatchSetup, private readonly h: { begin(setup: MatchSetup): void; back(): void }, private readonly online: readonly number[] | null = null) {
    this.setup = { ...setup };
    this.planetMode = presetOf(setup.planet) ? 1 : 2;
    this.worker.onmessage = (e: MessageEvent<MapReply>) => {
      this.waiting.get(e.data.id)?.ok(e.data);
      this.waiting.delete(e.data.id);
    };
    this.worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.no(new Error(e.message || 'the planet preview failed'));
      this.waiting.clear();
    };
    this.el.append(this.buildSetup());
    this.refreshAll();
  }

  /** Stops the worker (its planets go with it). */
  dispose(): void {
    clearTimeout(this.drawTimer);
    this.worker.terminate();
    this.el.remove();
  }

  /** Begin with these choices (once the map is shaped: the rival's village depends on it). */
  async begin(): Promise<void> {
    if (this.begun) return;
    this.begun = true;
    try {
      const m = await this.map();
      this.pickRival(m);
    } catch (e) {
      console.warn('[setup]', e); // the match itself shapes the planet again
    }
    this.h.begin({ ...this.setup, luck: newLuck() });
  }

  private ask(a: Omit<MapAsk, 'id'>): Promise<MapReply> {
    const id = ++this.asks;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.worker.postMessage({ id, ...a } satisfies MapAsk);
    });
  }

  private map(): Promise<SetupMap> {
    const { seed, planet } = this.setup;
    const key = planetCode(seed, planet);
    let m = this.maps.get(key);
    if (!m) {
      m = this.ask({ seed, planet }).then((r) => ({ villages: r.villages!, land: r.land! }));
      m.catch(() => this.maps.delete(key));
      this.maps.set(key, m);
    }
    return m;
  }

  /** The rivals' villages, nearest first where that matters. */
  private foes(m: SetupMap): number[] {
    if (!this.online) return rivalsOf(m.villages, this.setup);
    const order = byDistanceFrom(m.villages, this.setup.tribe), on = order.filter((v) => this.online!.includes(v));
    return on.length ? on : [order[0]];
  }

  /** The chosen rival village on this map, from its place by distance. */
  private pickRival(m: SetupMap): void {
    const order = byDistanceFrom(m.villages, this.setup.tribe);
    if (this.rivalRank === null) {
      // The first map: the address's rival, or the first village that is not yours.
      const first = order.includes(this.setup.rival) ? this.setup.rival : Math.min(...order);
      this.rivalRank = order.indexOf(first);
    }
    this.setup.rival = order[Math.min(this.rivalRank, order.length - 1)] ?? order[0];
  }

  /** The map's name, facts and picture, for the choices as they are now (a newer call wins). */
  private async showMap(): Promise<void> {
    const turn = ++this.shown;
    this.seedLabel.textContent = `Map ${this.setup.seed}`;
    try {
      const m = await this.map();
      if (turn !== this.shown) return;
      const firstMap = this.rivalRank === null;
      this.pickRival(m);
      if (firstMap) { this.refreshAll(); return; } // the Near / Middle / Far buttons know their place now
      const { seed, planet, tribe } = this.setup;
      const foes = this.foes(m), near = m.villages[foes[0]];
      // Step 44: the planet grows with the tribes (the match loads at that size; the preview keeps this one's shape).
      const radius = planetFor(foes.length + 1).radiusM;
      const d = arcM(m.villages[tribe], near, radius);
      const who = foes.length > 1 ? `${foes.length} rivals, the nearest` : 'rival';
      this.mapInfo.textContent = `${Math.round(m.land * 100)}% land · ${who} ${Math.round(d)} m away, about ${Math.max(1, Math.round(d / KIN_MS / 60))} min on foot · planet ${radius * 2} m across`;
      const r = await this.ask({ seed, planet, yours: m.villages[tribe], rival: near });
      if (turn === this.shown) this.drawPreview(m, r.px!);
    } catch (e) {
      if (turn !== this.shown) return;
      console.warn('[setup]', e);
      this.mapInfo.textContent = 'No preview of this map. You can still begin.';
    }
  }

  private refreshAll(): void {
    for (const f of this.refresh) f();
  }

  /** The setup box: a planet preview on the left, the choices on the right, Begin below. */
  private buildSetup(): HTMLElement {
    const box = el('div', 'match-box match-setup hud-wood');
    box.append(el('div', 'match-head', this.online ? 'Match settings' : 'Match setup'));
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
    const rnd = el('button', 'match-btn', 'New map') as HTMLButtonElement;
    rnd.dataset.tip = 'Any of 9,999 maps: other land, the same kind of planet.';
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
    const terrains = el('div', 'setup-terrains'), shape = el('div', 'setup-info');
    left.append(terrains, shape);
    this.refresh.push(() => {
      terrains.textContent = terrainLine(this.setup.planet);
      shape.textContent = landLine(this.setup.planet);
    });
    left.append(this.buildPlanetPanel(setSeed));
    this.refresh.push(() => { void this.showMap(); });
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
    if (!this.online) {
      choice('Your tribe', TRIBE_NAMES, TRIBE_TIP, () => this.setup.tribe, (k) => (this.setup.tribe = k));
      choice('Rivals', ['1', '2', '3'], ['One computer rival.', 'Two computer rivals: every tribe for itself.', 'Three computer rivals: all four tribes, every tribe for itself.'], () => this.setup.ais - 1, (k) => {
        if (this.setup.pop === defaultPop(this.setup.ais)) this.setup.pop = defaultPop(k + 1);
        this.setup.ais = k + 1;
      });
      choice('Rival strength', LEVELS, LEVEL_TIP, () => this.setup.level, (k) => (this.setup.level = k));
      const whereRow = choice('Rival village', ['Near', 'Middle', 'Far'], ['The closest of the other village sites: early fights.', 'The middle village site.', 'The farthest village site: more time to grow.'], () => this.rivalRank ?? -1, (k) => (this.rivalRank = k));
      const whereLabel = whereRow.previousElementSibling as HTMLElement;
      // With two or three rivals they take the nearest sites: no village to pick.
      this.refresh.push(() => { for (const e of [whereLabel, whereRow]) e.style.display = this.setup.ais > 1 ? 'none' : ''; });
    }
    choice('Rival ways', ['Their own', 'Surprise me'], [`Each tribe plays its own way, with a few plans to pick from: ${TRIBE_WAYS.join('; ')}.`, 'Any tribe may play any way: you find out when you meet them.'], () => this.setup.ways, (k) => (this.setup.ways = k));
    choice('Population limit', POP_LIMITS.map(String), POP_LIMITS.map((n) => `At most ${n} people in each tribe.`), () => Math.max(0, POP_LIMITS.indexOf(this.setup.pop as 100)), (k) => (this.setup.pop = POP_LIMITS[k]));
    choice('Wild men', WILD_LEVEL_NAMES, ['No wild men.', 'Two camps of grey Wanderers near every village, and a large band between the tribes. Every tribe starts with one Call of Kin.', 'Three camps of grey Wanderers near every village, large bands between the tribes, and new ones coming. Every tribe starts with one Call of Kin.', 'Four camps near every village and many large bands between the tribes. Every tribe starts with one Call of Kin.'], () => this.setup.wild, (k) => (this.setup.wild = k));
    choice('Weather', WEATHER_LEVEL_NAMES, ['Always clear skies.', 'Cloud fronts drift over the planet now and then, bringing shade and wind. Every village gets the same share.', 'Twice as many fronts.'], () => this.setup.weather, (k) => (this.setup.weather = k));
    choice('Fog of war', ['On', 'Off'], ['You see only what your people and towers see.', 'The whole planet is in view.'], () => (this.setup.fog ? 0 : 1), (k) => (this.setup.fog = k === 0));
    choice('Starting village', START_SIZES.map((x) => x.name), START_SIZES.map((x) => `${x.kin} Kin, ${x.huts} Huts, ${x.wood} wood, for every tribe.`), () => this.setup.start, (k) => (this.setup.start = k));
    const speeds = this.online ? SPEEDS.slice(0, 2) : SPEEDS;
    choice('Game speed', speeds.map((x) => `${x}×`), ['', '', ''], () => Math.max(0, speeds.indexOf(this.setup.speed as 1)), (k) => (this.setup.speed = speeds[k]));
    cols.append(right);
    box.append(cols);

    const go = el('button', 'match-btn match-go', this.online ? 'Use these settings' : 'Begin') as HTMLButtonElement;
    if (!this.online) go.dataset.tip = 'Enter';
    go.addEventListener('click', () => { void this.begin(); });
    const back = el('button', 'match-btn', 'Back') as HTMLButtonElement;
    back.dataset.tip = 'Esc';
    back.addEventListener('click', () => this.h.back());
    const last = el('div', 'match-row setup-last');
    last.append(back, go);
    box.append(last);
    if (!this.online) box.append(el('div', 'match-hint', 'Grow your village, train warriors, and drive the rival tribes from the land. F10 pauses; − and = change the game speed.'));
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
      this.setup.planet = randomPlanet(pickInt);
      setSeed(1 + pickInt(MAP_MAX));
    };
    // Modes.
    const modes = el('div', 'match-row');
    const modeNames = ['Random', 'Preset', 'Custom'];
    const modeTips = ['A new planet each press: another map, with two to four terrains that suit each other.', 'Ready-made planets.', 'Set how much of each terrain, water, mountains and landmarks.'];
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
    const presets = el('div', 'setup-presets');
    const presetBtns = PRESET_GROUPS.flatMap((g) => {
      const row = el('div', 'match-row');
      presets.append(el('div', 'setup-sub', g.name), row);
      return g.presets.map((p) => {
        const b = el('button', 'match-btn', p.name) as HTMLButtonElement;
        b.dataset.tip = p.tip;
        b.addEventListener('click', () => setPlanet(p.settings));
        row.append(b);
        return { b, p };
      });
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
    TERRAINS.forEach((t, k) => {
      if (!t.built) return;
      syncs.push(sliderRow(t.name, `How much ${t.name} the planet has.`, MIX_MAX, null, () => this.setup.planet.mix[k], (x) => {
        const mix = [...this.setup.planet.mix];
        mix[k] = x;
        setPlanet({ mix });
      }));
    });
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
      this.planetMode = presetOf(got.settings) ? 1 : 2;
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
      presetBtns.forEach((x) => x.b.classList.toggle('on', sameSettings(x.p.settings, p)));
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

  /** The planet's picture (its pixels from the worker) with the village sites: yours gold in the middle, rivals red, the others pale. */
  private drawPreview(m: SetupMap, px: Uint8ClampedArray<ArrayBuffer>): void {
    const ctx = this.previewCanvas.getContext('2d')!;
    const R = PREVIEW_RES;
    const foes = this.foes(m);
    const frame = previewFrame(m.villages[this.setup.tribe], m.villages[foes[0]]);
    ctx.putImageData(new ImageData(px, R, R), 0, 0);
    m.villages.forEach((v, k) => {
      const at = onDisc(frame, v);
      const you = k === this.setup.tribe, foe = foes.includes(k);
      const x = ((you ? 0 : at.x) + 1) * 0.5 * R, y = (1 - (you ? 0 : at.y)) * 0.5 * R;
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
}
