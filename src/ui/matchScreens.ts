/**
 * Step 15b: the match's screens. The title (step 18: the match setup: map with a planet preview, rival, fog, start, speed; Begin), the pause menu (Resume,
 * game speed, Restart, Leave to the title), the end screen (Victory / Defeat / Draw, the match time and each side's
 * tally), and a small chip at the top right (pause, speed, the Spiritcaller's return). Carved dark wood and smoked
 * hide like the rest of the interface; the DOM is touched only when something shown changes.
 */
import type { SideTally } from '../sim/match';
import { groundColour } from './minimapMath';

type V = number[];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Metres round the planet between two directions. */
export const arcM = (a: readonly number[], b: readonly number[]): number => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * RADIUS_M;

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
  /** The rival's village (1 .. 3). */
  rival: number;
  fog: boolean;
  /** 0 Standard start (12 Kin, 3 Huts, 5 wood), 1 Large (20 Kin, 5 Huts, 20 wood). */
  start: number;
  /** Game speed at the start (1, 2 or 4). */
  speed: number;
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
const MAP_MAX = 9999;
/** The preview's size (CSS px) and pixel grid. */
const PREVIEW = 232;
const PREVIEW_RES = 150;
/** Planet radius (m) and Kin walking pace (m/s), for the distances shown. */
const RADIUS_M = 200;
const KIN_MS = 2.5;

export interface MatchScreenHandlers {
  /** Begin with these choices (the page may reload for a different map, village, fog or start). */
  begin(setup: MatchSetup): void;
  /** The map for a seed (cached by the caller or not; called once per shown seed). */
  mapOf(seed: number): SetupMap;
  pause(on: boolean): void;
  speed(x: number): void;
  restart(): void;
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
  private setup: MatchSetup = { seed: 1, level: 1, rival: 1, fog: true, start: 0, speed: 1 };
  /** The rival's place by distance (0 nearest), kept when the map changes. */
  private rivalRank = 0;
  private readonly maps = new Map<number, SetupMap>();
  private readonly refresh: (() => void)[] = [];
  private previewCanvas!: HTMLCanvasElement;
  private mapInfo!: HTMLElement;
  private seedLabel!: HTMLElement;
  private drawTimer = 0;
  private lastChip = '';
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
    const leave = el('button', 'match-btn', 'Leave to the title') as HTMLButtonElement;
    leave.addEventListener('click', () => this.h.leave());
    const r2 = el('div', 'match-row');
    r2.append(again, leave);
    pb.append(r2);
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
    const m = this.map(setup.seed);
    this.rivalRank = Math.max(0, this.byDistance(m).indexOf(setup.rival));
    this.refreshAll();
    this.title.style.display = '';
  }

  private map(seed: number): SetupMap {
    let m = this.maps.get(seed);
    if (!m) {
      m = this.h.mapOf(seed);
      if (this.maps.size > 8) this.maps.delete(this.maps.keys().next().value as number);
      this.maps.set(seed, m);
    }
    return m;
  }

  /** Villages 1..n ordered nearest first (from yours, village 0). */
  private byDistance(m: SetupMap): number[] {
    const v = m.villages;
    return v.map((_, k) => k).slice(1).sort((a, b) => arcM(v[0], v[a]) - arcM(v[0], v[b]));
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
    this.refresh.push(() => {
      const m = this.map(this.setup.seed);
      const order = this.byDistance(m);
      this.setup.rival = order[Math.min(this.rivalRank, order.length - 1)] ?? 1;
      this.seedLabel.textContent = `Map ${this.setup.seed}`;
      const d = arcM(m.villages[0], m.villages[this.setup.rival]);
      this.mapInfo.textContent = `${Math.round(m.land * 100)}% land · rival ${Math.round(d)} m away, about ${Math.max(1, Math.round(d / KIN_MS / 60))} min on foot · planet ${RADIUS_M * 2} m across`;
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
    choice('Your rival', LEVELS, LEVEL_TIP, () => this.setup.level, (k) => (this.setup.level = k));
    choice('Rival village', ['Near', 'Middle', 'Far'], ['The closest of the other village sites: early fights.', 'The middle village site.', 'The farthest village site: more time to grow.'], () => this.rivalRank, (k) => (this.rivalRank = k));
    choice('Fog of war', ['On', 'Off'], ['You see only what your people and towers see.', 'The whole planet is in view.'], () => (this.setup.fog ? 0 : 1), (k) => (this.setup.fog = k === 0));
    choice('Starting village', START_SIZES.map((x) => x.name), START_SIZES.map((x) => `${x.kin} Kin, ${x.huts} Huts, ${x.wood} wood, for both tribes.`), () => this.setup.start, (k) => (this.setup.start = k));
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
    box.append(el('div', 'match-hint', 'Grow your village, train warriors, and drive the rival tribe from the land. F10 pauses; − and = change the game speed.'));
    return box;
  }

  /**
   * The whole planet as one disc centred on your village, the rival straight up: distance from the centre is the angle
   * round the planet (the far side is the rim). Land and sea shaded by height, the village sites as marks.
   */
  private drawPreview(m: SetupMap): void {
    const ctx = this.previewCanvas.getContext('2d')!;
    const R = PREVIEW_RES;
    const c = unit(m.villages[0]);
    const rv = unit(m.villages[this.setup.rival] ?? m.villages[1]);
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
      const x = ((k ? (cx / t) * a : 0) + 1) * 0.5 * R, y = (1 - (k ? (cy / t) * a : 0)) * 0.5 * R;
      const you = k === 0, foe = k === this.setup.rival;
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
      ['Buildings raised', (t) => t.built],
      ['Buildings lost', (t) => t.razed],
    ];
    for (const [label, f] of rows) {
      const tr = document.createElement('tr');
      tr.append(el('td', '', label));
      for (const t of info.tallies) tr.append(el('td', 'num', String(f(t))));
      table.append(tr);
    }
    box.append(table);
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

  /** The end screen was shown once (closed with Keep looking or still open). */
  get ended(): boolean {
    return this.endEl.childElementCount > 0;
  }
}
