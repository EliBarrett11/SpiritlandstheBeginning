/**
 * Step 15b: the match's screens: the pause menu (Resume, game speed, Restart, Leave to the title), the end screen
 * (Victory / Defeat / Draw, the match time and each side's tally), and a small chip at the top right (pause, speed, the
 * Spiritcaller's return). Carved dark wood and smoked hide like the rest of the interface; the DOM is touched only when
 * something shown changes. (Step 103: the title and the match setup come before the game loads: src/ui/front.ts.)
 */
import { HISTORY_EVERY, type SideTally } from '../sim/match';
import { openControls } from './controlsPage';
import { SPEEDS } from './matchSetup';

/** Step 102: the tribes' colours, light enough to read on dark wood (Bison, Lion, Serpent, Owl). */
const TRIBE_LINE = ['#e8664f', '#8aa0ff', '#62c47a', '#f2bd45'] as const;

export interface MatchScreenHandlers {
  pause(on: boolean): void;
  speed(x: number): void;
  restart(): void;
  /** Keeps the match first where it can be kept (step 102: Continue on the title picks it up). */
  leave(): void;
}

/** Step 160: an online match: nobody can stop or speed it up alone. */
export interface OnlineScreens {
  /** Pause for everyone, and how often I still may. */
  pauseAll(): void;
  pausesLeft(): number;
  /** Back to the lobby with everyone, once the match is over. */
  lobby(): void;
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
  /** Step 160: others still play on (online, with more than two tribes). */
  goesOn?: boolean;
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

const LEAVE = 'Leave the match';

export class MatchScreens {
  private readonly pauseEl: HTMLElement;
  private readonly endEl: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly chipSpeed: HTMLElement;
  private readonly chipNote: HTMLElement;
  private readonly speedBtns: HTMLButtonElement[] = [];
  private lastChip = '';
  private readonly saveNote: HTMLElement;
  private readonly pauseAll: HTMLButtonElement;
  private readonly leaveBtn: HTMLButtonElement;
  paused = false;
  speedX = 1;

  constructor(private readonly h: MatchScreenHandlers, private readonly online: OnlineScreens | null = null) {
    // ---- pause
    this.pauseEl = el('div', 'match-screen match-pause');
    const pb = el('div', 'match-box hud-wood');
    pb.append(el('div', 'match-head', online ? 'Online match' : 'Paused'));
    if (online) pb.append(el('div', 'match-sub', 'The match goes on behind this menu.'));
    const resume = el('button', 'match-btn match-go', online ? 'Back to the match' : 'Resume') as HTMLButtonElement;
    resume.addEventListener('click', () => this.setPaused(false));
    pb.append(resume);
    this.pauseAll = el('button', 'match-btn', '') as HTMLButtonElement;
    this.pauseAll.addEventListener('click', () => { this.setPaused(false); this.online?.pauseAll(); });
    if (!online) pb.append(el('div', 'match-label', 'Game speed'));
    const sr = el('div', 'match-row');
    for (const x of SPEEDS) {
      const b = el('button', 'match-btn', `${x}×`) as HTMLButtonElement;
      b.addEventListener('click', () => this.setSpeed(x));
      this.speedBtns.push(b);
      sr.append(b);
    }
    if (!online) pb.append(sr);
    const again = el('button', 'match-btn', 'Restart') as HTMLButtonElement;
    again.addEventListener('click', () => this.h.restart());
    // Step 102: leaving keeps the match for Continue on the title.
    const leave = el('button', 'match-btn', online ? LEAVE : 'Save and leave') as HTMLButtonElement;
    leave.addEventListener('click', () => {
      // (Online there is no way back in: asked twice.)
      if (online && leave.textContent === LEAVE) leave.textContent = 'Really leave?'; else this.h.leave();
    });
    this.leaveBtn = leave;
    const keys = el('button', 'match-btn', 'Controls') as HTMLButtonElement;
    keys.addEventListener('click', () => openControls());
    const r2 = el('div', 'match-row');
    if (online) r2.append(this.pauseAll, keys, leave); else r2.append(leave, keys, again);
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
    pauseBtn.dataset.tip = online ? 'Match menu (F10)' : 'Pause (F10)';
    if (online) pauseBtn.textContent = '☰';
    pauseBtn.addEventListener('click', () => this.setPaused(!this.paused));
    this.chipSpeed = el('button', 'match-chip-btn', '1×');
    this.chipSpeed.dataset.tip = 'Game speed (− and =)';
    this.chipSpeed.addEventListener('click', () => this.setSpeed(SPEEDS[(SPEEDS.indexOf(this.speedX as 1) + 1) % SPEEDS.length]));
    this.chipNote = el('span', 'match-chip-note', '');
    if (online) this.chip.append(pauseBtn, this.chipNote); else this.chip.append(pauseBtn, this.chipSpeed, this.chipNote);
    this.chip.style.display = 'none';

    for (const e of [this.pauseEl, this.endEl, this.chip]) {
      for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) e.addEventListener(t, (ev) => ev.stopPropagation());
      document.body.append(e);
    }
    this.markSpeed();
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || this.endEl.style.display !== 'none') return;
      if (e.code === 'F10' || e.code === 'Pause') {
        e.preventDefault();
        this.setPaused(!this.paused);
      } else if (this.online) return;
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(this.speedX as 1) - 1)]);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(this.speedX as 1) + 1)]);
    });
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
    if (on && this.online) {
      const n = this.online.pausesLeft();
      this.pauseAll.textContent = `Pause for everyone (${n} left)`;
      this.pauseAll.disabled = n < 1;
      this.leaveBtn.textContent = LEAVE;
      this.saveNote.textContent = 'A pause lasts up to a minute. If you leave, the computer plays your tribe on and you cannot come back.';
    }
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
    const s = `${clockOf(ticks)}${note ? ` · ${note}` : ''}${this.paused && !this.online ? ' · paused' : ''}`;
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
    box.append(el('div', 'match-sub', info.result === 'win' ? ((info.rivals ?? 1) > 1 ? 'The rival tribes are gone from the land.' : 'The rival tribe is gone from the land.') : info.result === 'lose' ? (info.goesOn ? 'Your village is gone. The others play on.' : 'Your village is gone.') : 'No one is left.'));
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
    const watch = el('button', 'match-btn', info.goesOn ? 'Keep watching' : 'Keep looking') as HTMLButtonElement;
    watch.addEventListener('click', () => { e.style.display = 'none'; e.dataset.closed = '1'; });
    const leave = el('button', 'match-btn', 'Leave to the title') as HTMLButtonElement;
    leave.addEventListener('click', () => this.h.leave());
    if (this.online && info.goesOn) r.append(watch, leave);
    else if (this.online) {
      const lobby = el('button', 'match-btn match-go', 'Back to the lobby') as HTMLButtonElement;
      lobby.addEventListener('click', () => this.online!.lobby());
      r.append(lobby, watch, leave);
    } else r.append(again, watch, leave);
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
