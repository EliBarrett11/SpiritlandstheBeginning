import { ICON_KIN, ICON_TIME, ICON_WOOD } from './icons';

/**
 * Step 189 (Elliott 2026-12-27: "much more clear how to construct these with elegant, smart UI showing the progress and
 * details of construction of the vehicles as well"): the panel of a finished Dock or Balloon Hut. On the left the vehicle
 * itself, a ghost that fills with colour as the one furthest on is built, and what it carries and takes. On the right a
 * row for every one being made: what its maker is doing, its logs, a bar and the time left. Below: build one or three,
 * and the finished ones waiting empty. It shows what the caller worked out from the rules (yardInfo) and changes nothing.
 */

/** One vehicle being made. */
export interface YardJob {
  /** Its maker (unit id). */
  id: number;
  /** What is happening: 'On the way · 84 m', 'Building', 'Needs wood'. */
  doing: string;
  /** Waiting for something (the row turns amber). */
  wait: boolean;
  /** How far on (0..100), logs here for it, and the time left ('' when it can't be told). */
  part: number;
  logs: number;
  left: string;
}

export interface YardInfo {
  boat: boolean;
  title: string;
  /** Tribe dye. */
  dye: string;
  seats: number;
  wood: number;
  secs: number;
  /** The tribe's vehicles, and the most it can keep. */
  have: number;
  most: number;
  jobs: YardJob[];
  /** How many more can be begun now, and why none (''). */
  room: number;
  full: string;
  /** A line under the rows: where the wood comes from, or what to do next. */
  note: string;
  /** Finished ones of this kind standing empty, and the time until the first falls apart ('' none). */
  ready: number;
  fade: string;
}

const CANOE = {
  // Side view: the hull with raised ends, the mast and its three-cornered sail, the thwarts.
  body: '<path d="M8 72C20 76 26 88 40 92H120C134 88 140 76 152 72C150 94 136 106 118 106H42C24 106 10 94 8 72Z"/>',
  dye: '<path d="M78 14L78 80L122 80C116 54 100 30 78 14Z"/><path d="M30 97H130" fill="none" stroke-width="4"/>',
  line: '<path d="M8 72C20 76 26 88 40 92H120C134 88 140 76 152 72C150 94 136 106 118 106H42C24 106 10 94 8 72Z"/><path d="M75 92V10M78 14L78 80L122 80C116 54 100 30 78 14ZM48 92v-5M62 92v-5M98 92v-5M112 92v-5"/>',
  under: '<path d="M2 112c10-5 18 5 28 0s18 5 28 0 18 5 28 0 18 5 28 0 18 5 28 0 10 3 16 0"/>',
};
const BALLOON = {
  // The hide envelope with its dyed gores, the ropes and the square basket.
  body: '<path d="M80 6C108 6 126 26 126 48C126 66 108 78 98 88H62C52 78 34 66 34 48C34 26 52 6 80 6Z"/><path d="M64 98H96L93 114H67Z"/>',
  dye: '<path d="M80 6C92 16 98 32 98 48C98 66 92 78 88 88H72C68 78 62 66 62 48C62 32 68 16 80 6Z"/>',
  line: '<path d="M80 6C108 6 126 26 126 48C126 66 108 78 98 88H62C52 78 34 66 34 48C34 26 52 6 80 6ZM80 6C68 16 62 32 62 48C62 66 68 78 72 88M80 6C92 16 98 32 98 48C98 66 92 78 88 88M62 88L66 98M98 88L94 98M64 98H96L93 114H67ZM66 104H94"/>',
  under: '<path d="M44 117H116"/>',
};
/** The same drawings for a canvas (combatOverlay.ts: the vehicle floating over its building). */
type Shapes = { body: Path2D[]; dye: Path2D[]; line: Path2D[] };
const shapes: (Shapes | undefined)[] = [];
export function vehicleShapes(boat: boolean): Shapes {
  const paths = (s: string): Path2D[] => [...s.matchAll(/ d="([^"]+)"/g)].map((m) => new Path2D(m[1]));
  const v = boat ? CANOE : BALLOON;
  return (shapes[boat ? 1 : 0] ??= { body: paths(v.body), dye: paths(v.dye), line: paths(v.line) });
}
/** The parts of the picture, from the bottom up, that a vehicle `part` (0..100) done shows in colour. */
const TOP = 4, FOOT = 118;

function picture(boat: boolean, dye: string): string {
  const v = boat ? CANOE : BALLOON;
  return `<svg viewBox="0 0 160 124" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <defs><clipPath id="yard-clip"><rect x="0" width="160" height="124"/></clipPath></defs>
    <g class="yard-ghost">${v.line}</g>
    <g clip-path="url(#yard-clip)"><g fill="${boat ? '#8a5f38' : '#c9a777'}">${v.body}</g><g fill="${dye}" stroke="${dye}">${v.dye}</g><g class="yard-lines">${v.line}</g></g>
    <g class="yard-under">${v.under}</g><path class="yard-mark" d="M10 0H150"/></svg>`;
}

/** Rows for the most a yard makes at a time. */
const ROWS = 5;

export class YardPanel {
  readonly el = document.createElement('div');
  private readonly titleEl = document.createElement('div');
  private readonly pips = document.createElement('div');
  private readonly art = document.createElement('div');
  private readonly nameEl = document.createElement('div');
  private readonly facts = document.createElement('div');
  private readonly list = document.createElement('div');
  private readonly noteEl = document.createElement('div');
  private readonly rows: { el: HTMLElement; doing: HTMLElement; left: HTMLElement; logs: HTMLElement; bar: HTMLElement; id: number }[] = [];
  private readonly buildEl = document.createElement('button');
  private readonly threeEl = document.createElement('button');
  private readonly readyEl = document.createElement('button');
  private last = '';
  private look = '';

  constructor(onBuild: (count: number) => void, onCancel: (id: number) => void, onShow: () => void) {
    this.el.className = 'hud hud-panel hud-wood hut-sel yard-panel';
    this.el.style.display = 'none';
    const head = document.createElement('div');
    head.className = 'yard-head';
    this.titleEl.className = 'hud-count';
    this.pips.className = 'yard-pips';
    head.append(this.titleEl, this.pips);

    const left = document.createElement('div');
    left.className = 'yard-left';
    this.art.className = 'yard-art';
    this.nameEl.className = 'yard-name';
    this.facts.className = 'yard-facts';
    left.append(this.art, this.nameEl, this.facts);

    const right = document.createElement('div');
    right.className = 'yard-right';
    this.list.className = 'yard-list';
    for (let k = 0; k < ROWS; k++) {
      const el = document.createElement('div');
      el.className = 'yard-row';
      el.innerHTML = `<b>${k + 1}</b><span class="yard-doing"></span><span class="yard-logs"></span><span class="yard-left-t"></span><button class="yard-x" data-tip="Call it off: its Kin goes back to the village, the wood stays here">×</button><i class="yard-bar"><i></i></i>`;
      const q = (c: string): HTMLElement => el.querySelector(c) as HTMLElement;
      const row = { el, doing: q('.yard-doing'), left: q('.yard-left-t'), logs: q('.yard-logs'), bar: q('.yard-bar i'), id: 0 };
      q('.yard-x').addEventListener('click', (e) => {
        e.stopPropagation();
        if (row.id) onCancel(row.id);
      });
      this.rows.push(row);
      this.list.append(el);
    }
    this.noteEl.className = 'yard-note';
    const buttons = document.createElement('div');
    buttons.className = 'hud-buttons';
    this.buildEl.className = 'hud-btn yard-go';
    this.threeEl.className = 'hud-btn';
    this.readyEl.className = 'hud-btn yard-ready';
    this.threeEl.innerHTML = '<span class="hud-label">+3</span>';
    const press = (el: HTMLElement, fn: () => void): void => el.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    press(this.buildEl, () => onBuild(1));
    press(this.threeEl, () => onBuild(3));
    press(this.readyEl, onShow);
    buttons.append(this.buildEl, this.threeEl, this.readyEl);
    right.append(this.list, this.noteEl, buttons);

    const body = document.createElement('div');
    body.className = 'yard-body';
    body.append(left, right);
    this.el.append(head, body);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
  }

  update(i: YardInfo | null): void {
    const key = i ? JSON.stringify(i) : '';
    if (key === this.last) return;
    this.last = key;
    this.el.style.display = i ? '' : 'none';
    if (!i) return;
    const what = i.boat ? 'canoe' : 'balloon';
    const look = `${i.boat}|${i.dye}`;
    if (look !== this.look) {
      this.look = look;
      this.el.style.setProperty('--dye', i.dye);
      this.art.innerHTML = picture(i.boat, i.dye);
      this.nameEl.textContent = i.boat ? 'Canoe' : 'Balloon';
      this.facts.innerHTML = [
        [ICON_KIN, `${i.seats} seats`, `Carries ${i.seats} people ${i.boat ? 'over water' : 'over land and water'}`],
        [ICON_WOOD, `${i.wood} wood`, 'Taken from your stores; with none there, Kin cut it'],
        [ICON_TIME, `${i.secs} s`, 'The time one Kin takes to make it'],
      ].map(([icon, text, tip]) => `<span data-tip="${tip}">${icon}${text}</span>`).join('');
      this.buildEl.innerHTML = `<span class="hud-label">Build a ${what}</span><kbd>T</kbd>`;
      this.buildEl.dataset.tip = 'The nearest idle Kin comes and makes one (T). Or right-click with your own Kin';
      this.threeEl.dataset.tip = 'Three at once, each by its own Kin (Shift + T)';
    }
    this.titleEl.textContent = i.title;
    this.pips.innerHTML = `<span>${i.have} of ${i.most} vehicles</span>${Array.from({ length: i.most }, (_, k) => `<i class="${k < i.have ? 'on' : k < i.have + i.jobs.length ? 'soon' : ''}"></i>`).join('')}`;
    // The picture: the one furthest on fills from the ground up; with none in work it stands finished, dimmed.
    const lead = i.jobs[0];
    this.art.classList.toggle('yard-idle', !lead);
    const y = FOOT - ((FOOT - TOP) * (lead ? lead.part : 100)) / 100;
    this.art.querySelector('rect')!.setAttribute('y', String(y));
    this.art.querySelector('.yard-mark')!.setAttribute('transform', `translate(0 ${y})`);
    this.rows.forEach((r, k) => {
      const j = i.jobs[k];
      r.el.style.display = j ? '' : 'none';
      r.id = j ? j.id : 0;
      if (!j) return;
      r.el.classList.toggle('yard-wait', j.wait);
      r.doing.textContent = j.doing;
      r.left.textContent = j.left;
      r.logs.innerHTML = `${ICON_WOOD}${j.logs}/${i.wood}`;
      r.logs.classList.toggle('yard-ok', j.logs >= i.wood);
      r.bar.style.width = `${j.part}%`;
    });
    this.noteEl.textContent = i.note;
    this.noteEl.style.display = i.note ? '' : 'none';
    this.buildEl.disabled = this.threeEl.disabled = i.room <= 0;
    for (const b of [this.buildEl, this.threeEl]) b.classList.toggle('hud-later', i.room <= 0);
    this.buildEl.dataset.tip = i.full || 'The nearest idle Kin comes and makes one (T). Or right-click with your own Kin';
    this.readyEl.style.display = i.ready ? '' : 'none';
    this.readyEl.innerHTML = `<span class="hud-label">Show ${i.ready} ready</span>${i.fade ? `<em>${i.fade}</em>` : ''}`;
    this.readyEl.dataset.tip = `Fly to the next empty ${what}. Select people and right-click it to climb in${i.fade ? `. Left empty, the first falls apart in ${i.fade}` : ''}`;
  }
}
