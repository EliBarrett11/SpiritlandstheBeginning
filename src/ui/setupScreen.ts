/**
 * The new match window (step 18; new in step 221, design approved by Elliott 2026-12-29). The planet stands on the left; the
 * first page beside it has only the main choices (tribe, rivals, what one starts with), and two further pages the rest:
 * More options and Change planet. Step 103: it runs before the game is loaded, over the title's painting; the planets are
 * shaped in a worker (setupWorker.ts). May not import anything that derives from the planet's size (src/sim/matchOptions.ts).
 */
import { glossOf, named } from './names';
import './setup.css';
import { LEVEL_NAMES, LEVEL_WORDS, TRIBE_NAMES, WEATHER_CALM, WEATHER_LEVEL_NAMES, WILD_LEVEL_NAMES, WILD_NORMAL } from '../sim/matchOptions';
import { planetFor } from '../sim/planetConstants';
import {
  cleanSettings, LAND_SHAPES, LANDMARK_LEVELS, MIX_MAX, MOUNTAIN_LEVELS, parsePlanetCode, planetCode, SALTSHORE, TERRAINS,
  WATER_LEVELS, type PlanetSettings,
} from '../sim/planetSettings';
import { globeOf, PLAIN, PRESET_GROUPS, presetOf, randomPlanet, shapePicture, terrainLine, withShape } from './planetChoices';
import { arcM, byDistanceFrom, defaultPop, newLuck, POP_LIMITS, rivalsOf, SPEEDS, START_SIZES, type MatchSetup } from './matchSetup';
import { onDisc, PREVIEW_RES, previewFrame } from './setupPreview';
import type { MapAsk, MapReply } from './setupWorker';

const MAP_MAX = 9999;
/** Kin pace on orders (m/s, step 38), for the times shown. */
const KIN_MS = 3.3;
/** Each tribe's colour here, and its Spiritcaller's picture. */
const TRIBE_COLOURS = ['#a5382b', '#3f57a8', '#2f7a45', '#cf9230'];
const START_WORDS = ['16 Kin, a Storehouse and logs for three Huts.', '16 Kin, a Storehouse and 2 Huts.', '24 Kin, a Storehouse and 4 Huts.'];

/** A shaped map: the village centres (unit directions). */
interface SetupMap { villages: number[][] }
type Page = 'main' | 'more' | 'planet';
/** One of the finer choices: its words, its names, what it is now, what is normal, and how to change it. */
interface Option { label: string; what: string; names: readonly string[]; get(): number; normal(): number; set(k: number): void; shown?(): boolean }

const file = (path: string): string => `${import.meta.env.BASE_URL}ui/${path}`;
const el = (tag: string, cls: string, ...inside: (Node | string)[]): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...inside.map((x) => (typeof x === 'string' ? named(x) : x)));
  return e;
};
/** A button. `key` finds it again after the page is drawn anew, so it keeps the keyboard's focus. */
const button = (key: string, cls: string, fn: () => void, ...inside: (Node | string)[]): HTMLButtonElement => {
  const b = el('button', cls, ...inside) as HTMLButtonElement;
  b.type = 'button';
  b.dataset.key = key;
  b.addEventListener('click', fn);
  return b;
};
const picked = (b: HTMLButtonElement, on: boolean): HTMLButtonElement => {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  return b;
};
const picture = (src: string): HTMLImageElement => {
  const i = document.createElement('img');
  i.src = src;
  i.alt = '';
  return i;
};

/** The little drawings of the three starts. */
const hut = (x: number, y: number, s: number): string => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cy="1" rx="17" ry="3" fill="#0a0502" opacity=".6"/><path d="M-15 0Q-14-15 0-21Q14-15 15 0Z" fill="#8a6335"/><path d="M0-21Q14-15 15 0H4Q8-12 0-21Z" fill="#5c3f20"/><path d="M-4 0v-8q4-5 8 0v8Z" fill="#ffb85a"/></g>`;
const circle = (s: number): string => `<g transform="translate(100 52) scale(${s})"><ellipse rx="34" ry="8" fill="#0a0502" opacity=".55"/>${[[-28, -2, 16], [-17, -6, 20], [0, -7, 25], [17, -6, 20], [28, -2, 16]].map(([a, b, h]) => `<path d="M${a - 4} ${b}l1.5 ${-h}l4 -2l2.5 3l1 ${h - 1}Z" fill="#8d8a80"/><path d="M${a + 1} ${b}l.5 ${-h - 2}l2 3l1 ${h - 1}Z" fill="#5d5a53"/>`).join('')}<path d="M-5 3q-4-8 5-17q8 9 4 17Z" fill="#4fdcc8"/><path d="M-2 3q-2-5 2-10q4 5 2 10Z" fill="#e6fff8"/></g>`;
const START_PICTURES = [
  `${circle(1)}<g transform="translate(158 53)"><path d="M-15 0h30M-10-6h20M-5-12h10" stroke="#8a6335" stroke-width="6" stroke-linecap="round"/></g>`,
  circle(0.7) + hut(34, 54, 0.95) + hut(64, 40, 0.7) + hut(138, 40, 0.7) + hut(168, 54, 0.95),
  circle(0.6) + hut(20, 55, 1) + hut(48, 40, 0.75) + hut(72, 31, 0.5) + hut(130, 31, 0.5) + hut(154, 40, 0.75) + hut(182, 55, 1),
];

export class SetupScreen {
  readonly el = el('div', 'ns-screen');
  private setup: MatchSetup;
  private page: Page = 'main';
  /** The planet page's sliders are open. */
  private custom: boolean;
  /** The planet as it is now came from Surprise me. */
  private rolled = false;
  /** The rival's place by distance (0 nearest), kept when the map changes; null until the first map is in. */
  private rivalRank: number | null = null;
  private readonly box = el('div', 'ns');
  private readonly disc = el('div', 'ns-disc');
  private readonly canvas = document.createElement('canvas');
  private readonly planetName = el('div', 'ns-name sc');
  private readonly facts = el('div', 'ns-facts');
  private readonly landButtons = el('div', 'ns-row');
  private readonly side = el('section', '');
  private readonly foot = el('div', 'ns-foot');
  private readonly options: readonly Option[];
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
    this.custom = !presetOf(setup.planet);
    this.options = this.buildOptions();
    this.worker.onmessage = (e: MessageEvent<MapReply>) => {
      this.waiting.get(e.data.id)?.ok(e.data);
      this.waiting.delete(e.data.id);
    };
    this.worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.no(new Error(e.message || 'the planet preview failed'));
      this.waiting.clear();
    };
    this.canvas.width = this.canvas.height = PREVIEW_RES;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'The whole planet, with where each tribe starts');
    this.disc.append(this.canvas);
    this.box.append(el('div', 'ns-in',
      el('h1', '', this.online ? 'Match settings' : 'New match'),
      el('div', 'ns-cols', el('section', 'ns-land', this.disc, this.planetName, this.facts, this.landButtons), this.side),
      this.foot));
    this.el.append(this.box);
    window.addEventListener('resize', this.fit);
    this.draw();
    void this.showMap();
  }

  /** Stops the worker (its planets go with it). */
  dispose(): void {
    clearTimeout(this.drawTimer);
    window.removeEventListener('resize', this.fit);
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

  /** Back to the first page (Escape, Enter); false when it is there already. */
  home(): boolean {
    if (this.page === 'main') return false;
    this.open('main');
    return true;
  }

  /** As large as the window has room for, the tall planet page a little smaller (a narrow window scrolls instead). */
  private readonly fit = (): void => {
    const z = innerWidth < 980 ? 1 : Math.max(0.6, Math.min(1.7, innerWidth / 1200, innerHeight / 800));
    this.box.style.setProperty('zoom', z.toFixed(3));
    const tall = this.box.getBoundingClientRect().height, room = innerHeight - 24;
    if (innerWidth >= 980 && tall > room) this.box.style.setProperty('zoom', Math.max(0.6, (z * room) / tall).toFixed(3));
  };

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
      m = this.ask({ seed, planet }).then((r) => ({ villages: r.villages! }));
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
      // The first map: the address's rival, or the nearest.
      this.rivalRank = Math.max(0, order.indexOf(this.setup.rival));
    }
    this.setup.rival = order[Math.min(this.rivalRank, order.length - 1)] ?? order[0];
  }

  /** The planet's picture and facts, for the choices as they are now (a newer call wins). */
  private async showMap(): Promise<void> {
    const turn = ++this.shown, { seed, planet, tribe } = this.setup;
    const known = presetOf(planet);
    this.planetName.textContent = withShape(known?.name ?? (this.rolled ? 'Surprise planet' : 'Your own planet'), planet);
    const about = `${known?.tip ?? `${terrainLine(planet)}.`}${planet.shape ? ` ${LAND_SHAPES[planet.shape].tip}` : ''}`;
    this.facts.replaceChildren(about, el('br', ''), `Map ${seed}`);
    try {
      const m = await this.map();
      if (turn !== this.shown) return;
      const firstMap = this.rivalRank === null;
      this.pickRival(m);
      if (firstMap) this.draw(); // the rival's distance is known now
      const foes = this.foes(m), near = m.villages[foes[0]];
      const r = await this.ask({ seed, planet, yours: m.villages[tribe], rival: near });
      if (turn !== this.shown) return;
      // Step 44: the planet grows with the tribes (the match loads at that size; the preview keeps this one's shape).
      const min = Math.max(1, Math.round(arcM(m.villages[tribe], near, planetFor(foes.length + 1).radiusM) / KIN_MS / 60));
      this.facts.replaceChildren(about, el('br', ''), `Map ${seed}. ${foes.length > 1 ? 'Nearest rival' : 'Your rival'}: about ${min} min away.`);
      this.canvas.getContext('2d')!.putImageData(new ImageData(r.px!, PREVIEW_RES, PREVIEW_RES), 0, 0);
      this.drawPins(m, foes);
      this.disc.classList.remove('wait');
    } catch (e) {
      if (turn !== this.shown) return;
      console.warn('[setup]', e);
      this.facts.replaceChildren(about, el('br', ''), 'No picture of this map. You can still begin.');
    }
  }

  /** Where the tribes playing start, in their colours. */
  private drawPins(m: SetupMap, foes: readonly number[]): void {
    const frame = previewFrame(m.villages[this.setup.tribe], m.villages[foes[0]]);
    for (const p of this.disc.querySelectorAll('.ns-pin')) p.remove();
    for (const v of [this.setup.tribe, ...foes]) {
      const you = v === this.setup.tribe, at = you ? { x: 0, y: 0 } : onDisc(frame, m.villages[v]);
      const pin = el('div', you ? 'ns-pin you' : 'ns-pin', el('b', '', you ? 'You' : TRIBE_NAMES[v]));
      pin.style.cssText = `--c:${TRIBE_COLOURS[v]};left:${50 + 50 * at.x}%;top:${50 - 50 * at.y}%`;
      this.disc.append(pin);
    }
  }

  /** A choice was made: everything drawn anew. `land`: the picture changes too (shaping takes a third of a second, so maps flicked past are skipped). */
  private changed(land: boolean): void {
    this.draw();
    if (!land) return;
    this.shown++; // (an older picture still on its way comes too late)
    this.disc.classList.add('wait');
    clearTimeout(this.drawTimer);
    this.drawTimer = window.setTimeout(() => { void this.showMap(); }, 120);
  }

  private open(page: Page): void {
    this.page = page;
    this.draw();
  }

  private draw(): void {
    const key = (document.activeElement as HTMLElement | null)?.dataset?.key;
    this.landButtons.replaceChildren(
      button('map', 'ns-b', () => { this.setup.seed = 1 + Math.floor(Math.random() * MAP_MAX); this.changed(true); }, 'Another map'),
      picked(button('planet', 'ns-b', () => this.open(this.page === 'planet' ? 'main' : 'planet'), 'Change planet'), this.page === 'planet'));
    this.side.replaceChildren(this.page === 'main' ? this.mainPage() : this.page === 'more' ? this.morePage() : this.planetPage());
    this.drawFoot();
    this.fit();
    if (key) this.box.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  private drawFoot(): void {
    if (this.page !== 'main') {
      this.foot.replaceChildren(el('span', 'ns-sum'), button('done', 'ns-b ns-go', () => this.open('main'), 'Done'));
      return;
    }
    const odd = this.options.filter((o) => (o.shown?.() ?? true) && o.get() !== o.normal()).map((o) => `${o.label}: ${o.names[o.get()]}`);
    this.foot.replaceChildren(
      ...(this.online ? [] : [button('more', 'ns-b', () => this.open('more'), 'More options')]),
      el('span', 'ns-sum', this.online ? '' : odd.length ? odd.join(' · ') : 'All normal'),
      button('back', 'ns-b', () => this.h.back(), 'Back'),
      button('go', 'ns-b ns-go', () => { void this.begin(); }, this.online ? 'Use these settings' : 'Begin'));
  }

  /** A row of buttons of which one is on. */
  private row(key: string, names: readonly string[], on: number, set: (k: number) => void): HTMLElement {
    return el('div', 'ns-row', ...names.map((name, k) => picked(button(`${key}${k}`, 'ns-b', () => set(k), name), k === on)));
  }

  private mainPage(): HTMLElement {
    const s = this.setup, page = el('div', 'ns-page');
    if (!this.online) {
      page.append(el('h2', '', 'Your tribe'), el('div', 'ns-tribes', ...TRIBE_NAMES.map((name, k) => {
        const b = picked(button(`tribe${k}`, 'ns-tribe', () => { s.tribe = k; this.changed(true); }, picture(file(`look/${name.toLowerCase()}_caller.webp`)), el('span', 'sc', name, ...(glossOf(name) ? [el('small', 'gloss', glossOf(name))] : []))), s.tribe === k);
        b.style.setProperty('--c', TRIBE_COLOURS[k]);
        return b;
      })));
      page.append(el('div', 'ns-pair',
        el('div', '', el('h2', '', 'Rivals'), this.row('ais', ['1', '2', '3'], s.ais - 1, (k) => {
          if (s.pop === defaultPop(s.ais)) s.pop = defaultPop(k + 1);
          s.ais = k + 1;
          this.changed(true);
        })),
        el('div', '', el('h2', '', 'How strong'), this.row('level', LEVEL_NAMES, s.level, (k) => { s.level = k; this.changed(false); }), el('p', 'ns-sub ns-level', LEVEL_WORDS[s.level]))));
    }
    page.append(el('h2', this.online ? '' : 'gap', 'Start with'), el('div', 'ns-starts', ...START_SIZES.map((x, k) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 200 60');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = START_PICTURES[k];
      return picked(button(`start${k}`, 'ns-start', () => { s.start = k; this.changed(false); }, svg, el('b', '', x.name), el('small', '', START_WORDS[k])), s.start === k);
    })));
    // (Online the lobby has the rest of this page, so the finer choices fit here.)
    if (this.online) page.append(...this.optionRows());
    return page;
  }

  private buildOptions(): Option[] {
    const s = (): MatchSetup => this.setup, speeds: readonly number[] = this.online ? SPEEDS.slice(0, 2) : SPEEDS;
    return [
      { label: 'Population limit', what: 'The most people each tribe can have.', names: POP_LIMITS.map(String), get: () => Math.max(0, POP_LIMITS.indexOf(s().pop as 100)), normal: () => POP_LIMITS.indexOf(defaultPop(s().ais) as 100), set: (k) => (s().pop = POP_LIMITS[k]) },
      { label: 'Game speed', what: this.online ? 'The same for every player.' : 'You can change it during the match too.', names: speeds.map((x) => `${x}×`), get: () => Math.max(0, speeds.indexOf(s().speed)), normal: () => 0, set: (k) => (s().speed = speeds[k]) },
      { label: 'Fog of war', what: 'You see only what your people and towers see.', names: ['On', 'Off'], get: () => (s().fog ? 0 : 1), normal: () => 0, set: (k) => (s().fog = k === 0) },
      { label: 'Wild men', what: 'Grey Wanderers you can call to your tribe.', names: WILD_LEVEL_NAMES, get: () => s().wild, normal: () => WILD_NORMAL, set: (k) => (s().wild = k) },
      { label: 'Weather', what: 'Cloud, wind and storms crossing the planet.', names: WEATHER_LEVEL_NAMES, get: () => s().weather, normal: () => WEATHER_CALM, set: (k) => (s().weather = k) },
      { label: 'Rival plans', what: 'Each computer tribe plays its own way, or any may play any way.', names: ['Their own', 'Surprise me'], get: () => s().ways, normal: () => 0, set: (k) => (s().ways = k) },
      // With two or three rivals they take the nearest sites: nothing to pick.
      { label: 'Rival distance', what: 'How far away your one rival starts.', names: ['Near', 'Middle', 'Far'], get: () => this.rivalRank ?? 0, normal: () => 0, set: (k) => (this.rivalRank = k), shown: () => !this.online && s().ais === 1 },
    ];
  }

  private optionRows(): HTMLElement[] {
    return this.options.filter((o) => o.shown?.() ?? true).map((o) => el('div', 'ns-opt',
      el('div', '', el('b', '', o.label), el('small', '', o.what)),
      this.row(o.label, o.names, o.get(), (k) => { o.set(k); this.changed(o.label === 'Rival distance'); })));
  }

  private morePage(): HTMLElement {
    const reset = button('reset', 'ns-b', () => { for (const o of this.options) if (o.shown?.() ?? true) o.set(o.normal()); this.changed(true); }, 'Set all to normal');
    return el('div', 'ns-page', el('div', 'ns-head', el('h2', '', 'More options'), reset), ...this.optionRows());
  }

  /**
   * Terrain types update (P1): ready-made terrains, a surprise, or how much of everything; and the planet's code.
   * Step 264 (Elliott): the shape of the land is chosen beside the terrain, and each keeps the other.
   */
  private planetPage(): HTMLElement {
    const s = this.setup, pickInt = (n: number): number => Math.floor(Math.random() * n);
    const page = el('div', 'ns-page');
    const tile = (key: string, src: string, name: string, on: boolean, fn: () => void): HTMLButtonElement =>
      picked(button(key, 'ns-planet', () => { fn(); this.changed(true); }, picture(file(`planets/${src}`)), el('span', '', name)), on);
    page.append(el('div', 'ns-head', el('h2', '', 'Terrain'), el('div', 'ns-row',
      button('surprise', 'ns-b', () => { s.planet = randomPlanet(pickInt); s.seed = 1 + pickInt(MAP_MAX); this.rolled = true; this.changed(true); }, 'Surprise me'),
      picked(button('ready', 'ns-b', () => { this.custom = false; this.changed(false); }, 'Ready-made'), !this.custom),
      picked(button('own', 'ns-b', () => { this.custom = true; this.changed(false); }, 'Make your own'), this.custom))));
    if (this.custom) page.append(...this.sliders());
    else page.append(el('div', 'ns-planets', ...PRESET_GROUPS.flatMap((g) => g.presets).map((p) =>
      tile(`p-${p.name}`, globeOf(p.name), p.name, presetOf(s.planet) === p, () => { s.planet = { ...p.settings, shape: s.planet.shape }; }))));
    page.append(el('h2', 'ns-shape', 'Shape of the land'), el('div', 'ns-planets', ...LAND_SHAPES.map((x, k) =>
      tile(`s-${k}`, shapePicture(k), x.name, s.planet.shape === k, () => { s.planet = { ...s.planet, shape: k }; }))));
    page.append(this.codeRow());
    return page;
  }

  private sliders(): HTMLElement[] {
    const s = this.setup;
    const set = (p: Partial<PlanetSettings>): void => { s.planet = cleanSettings({ ...s.planet, ...p }); this.rolled = false; this.changed(true); };
    const slider = (key: string, name: string, word: string, max: number, names: readonly string[] | null, now: number, to: (x: number) => void): HTMLElement => {
      const input = document.createElement('input'), say = (x: number): string => (names ? names[x] : String(x)), val = el('span', '', say(now));
      Object.assign(input, { type: 'range', min: '0', max: String(max), step: '1' });
      input.value = String(now);
      input.dataset.key = key;
      input.addEventListener('input', () => { val.textContent = say(Number(input.value)); });
      input.addEventListener('change', () => to(Number(input.value)));
      return el('label', 'ns-slider', el('span', '', `${name} `, el('small', '', word)), input, val);
    };
    const mix = TERRAINS.flatMap((t, k) => (t.built ? [slider(`mix${k}`, t.name, PLAIN[k], MIX_MAX, null, s.planet.mix[k], (x) => set({ mix: s.planet.mix.map((o, j) => (j === k ? x : o)) }))] : []));
    const out = [el('div', 'ns-sliders', ...mix), el('p', 'ns-sub', 'The whole planet'), el('div', 'ns-sliders',
      slider('water', 'Water', '', WATER_LEVELS.length - 1, WATER_LEVELS, s.planet.water, (x) => set({ water: x })),
      slider('mountains', 'Mountains', '', MOUNTAIN_LEVELS.length - 1, MOUNTAIN_LEVELS, s.planet.mountains, (x) => set({ mountains: x })),
      slider('landmarks', 'Landmarks', '', LANDMARK_LEVELS.length - 1, LANDMARK_LEVELS, s.planet.landmarks, (x) => set({ landmarks: x })))];
    // (Step 98: Saltshore is only the coast: nobody starts in it.)
    if (s.planet.mix.filter((x, k) => x > 0 && k !== SALTSHORE).length > 1) out.push(el('div', 'ns-opt',
      el('div', '', el('b', '', 'Starting terrain'), el('small', '', 'The same for every tribe is the fairest.')),
      this.row('starts', ['Same for all', 'Mixed'], s.planet.mixedStarts ? 1 : 0, (k) => set({ mixedStarts: k === 1 }))));
    return out;
  }

  /** The planet code (the seed and settings in one): copy it, or paste one to load that planet. */
  private codeRow(): HTMLElement {
    const s = this.setup, code = document.createElement('input');
    code.dataset.key = 'code';
    code.id = 'planet-code';
    code.spellcheck = false;
    code.value = planetCode(s.seed, s.planet);
    const load = (): void => {
      if (code.value === planetCode(s.seed, s.planet)) return;
      const got = parsePlanetCode(code.value);
      code.classList.toggle('bad', !got);
      if (!got) return;
      s.planet = got.settings;
      if (got.seed !== null) s.seed = got.seed;
      this.custom = !presetOf(got.settings);
      this.rolled = false;
      this.changed(true);
    };
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') load(); if (e.key !== 'Escape') e.stopPropagation(); });
    code.addEventListener('change', load);
    const copy = button('copy', 'ns-b', () => { void navigator.clipboard?.writeText(code.value); copy.textContent = 'Copied'; window.setTimeout(() => (copy.textContent = 'Copy'), 1200); }, 'Copy');
    const name = el('label', '', 'Planet code');
    (name as HTMLLabelElement).htmlFor = code.id;
    return el('div', 'ns-code', name, code, copy, el('span', '', 'Share it, or paste one here.'));
  }
}
