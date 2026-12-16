/**
 * Step 15b: the match's screens. The title (the game's name, the rival's difficulty, Begin), the pause menu (Resume,
 * game speed, Restart, Leave to the title), the end screen (Victory / Defeat / Draw, the match time and each side's
 * tally), and a small chip at the top right (pause, speed, the Spiritcaller's return). Carved dark wood and smoked
 * hide like the rest of the interface; the DOM is touched only when something shown changes.
 */
import type { SideTally } from '../sim/match';

export const SPEEDS = [1, 2, 4] as const;
const LEVELS = ['Easy', 'Normal', 'Hard'] as const;
const LEVEL_TIP = [
  'A slow rival: one lodge, small raids from about 12 minutes.',
  'A fair rival: two lodges, a Watch Tower, raids from about 8 minutes, spells.',
  'A hard rival: three lodges, more warriors, raids from about 5 minutes.',
];

export interface MatchScreenHandlers {
  begin(level: number): void;
  pause(on: boolean): void;
  speed(x: number): void;
  restart(): void;
  leave(): void;
}

export interface EndInfo {
  /** 'win', 'lose' or 'draw' for you. */
  result: 'win' | 'lose' | 'draw';
  ticks: number;
  /** Your tally first, then the rival's. */
  names: string[];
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
  private level = 1;
  private lastChip = '';
  paused = false;
  speedX = 1;

  constructor(private readonly h: MatchScreenHandlers) {
    // ---- title
    this.title = el('div', 'match-screen match-title');
    const box = el('div', 'match-box hud-wood');
    box.append(el('div', 'match-name', 'Spiritlands'), el('div', 'match-sub', 'The Beginning'));
    box.append(el('div', 'match-label', 'Your rival'));
    const row = el('div', 'match-row');
    const lv: HTMLButtonElement[] = [];
    LEVELS.forEach((name, k) => {
      const b = el('button', 'match-btn', name) as HTMLButtonElement;
      b.dataset.tip = LEVEL_TIP[k];
      b.addEventListener('click', () => {
        this.level = k;
        lv.forEach((x, j) => x.classList.toggle('on', j === k));
      });
      lv.push(b);
      row.append(b);
    });
    lv[this.level].classList.add('on');
    box.append(row);
    const go = el('button', 'match-btn match-go', 'Begin') as HTMLButtonElement;
    go.addEventListener('click', () => {
      this.title.style.display = 'none';
      this.h.begin(this.level);
    });
    box.append(go);
    box.append(el('div', 'match-hint', 'Grow your village, train warriors, and drive the rival tribe from the land. F10 pauses; − and = change the game speed.'));
    this.title.append(box);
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

  /** Shows the title (the rules wait until Begin). */
  showTitle(level: number): void {
    this.level = level;
    this.title.style.display = '';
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
    box.append(el('div', 'match-sub', info.result === 'win' ? 'The rival tribe is gone from the land.' : info.result === 'lose' ? 'Your village is gone.' : 'No one is left.'));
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
