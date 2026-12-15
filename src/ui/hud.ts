import { ICON_BUILD, ICON_CHOP, ICON_HUT, ICON_IDLE, ICON_KIN, ICON_LIFE, ICON_LODGE, ICON_LOOKOUT, ICON_MOVE, ICON_SETTINGS, ICON_SHRINE, ICON_STOP, ICON_WOOD } from './icons';

/**
 * Step 9a, the player's interface: a small top bar (wood, Kin, idle Kin) and, while Kin are selected, a bottom panel
 * (how many, what they are doing, and the order buttons). Quiet edges in dark carved wood and smoked hide, warm text.
 * The bottom-left corner stays free for the minimap. The DOM is only touched when a shown value changes.
 * Step 9b: Kin "23 / 28" (housing), the build bar (the Hut; later buildings greyed), a live portrait of the first
 * selected Kin with what they are doing, and a settings button.
 */
export interface HudInfo {
  wood: number;
  kin: number;
  /** Step 9b: room in the village's Huts. */
  housing: number;
  idle: number;
  /** The selected Kin, null when none. */
  sel: { total: number; chopping: number; carrying: number; moving: number; idle: number; building: number } | null;
  /** Step 9b: what the first selected Kin is doing (under the portrait). */
  doing: string;
  /** An order button waiting for a click on the ground or a tree. */
  mode: 'move' | 'chop' | null;
  /** Step 9b: the build bar shown without a selection (B), and a Hut plot being placed. */
  build: boolean;
  placing: boolean;
  /** Step 10a: what is being placed (0 a Hut, 4-7 a lodge). */
  placeType: number;
}

export interface HudHandlers {
  idle(): void;
  move(): void;
  chop(): void;
  stop(): void;
  life(): void;
  /** Step 9b. */
  hut(): void;
  /** Step 10a: a lodge's button (its rules type 4-7). */
  lodge(type: number): void;
  settings(): void;
}

/** Step 10a: the build bar's lodges: rules type, name, cost, tip. */
const LODGE_BTNS: [number, string, number, string][] = [
  [4, 'Shieldbearer', 8, 'Shieldbearer lodge: a tall gabled hall; trains Shieldbearers (next step). 8 wood, 3 x 3 plot.'],
  [5, 'Emberthrower', 10, 'Emberthrower lodge: a stone round house with a chimney; trains Emberthrowers (next step). 10 wood, 3 x 3 plot.'],
  [6, 'Truthsinger', 10, 'Truthsinger lodge: a painted drum-house; trains Truthsingers (next step). 10 wood, 3 x 3 plot.'],
  [7, 'Shade', 8, 'Shade lodge: a hidden pit-house, dug first; trains Shades (next step). 8 wood, 3 x 3 plot.'],
];

const BUTTONS: [Exclude<keyof HudHandlers, 'lodge'>, string, string, string, string][] = [
  ['move', 'Move', 'M', ICON_MOVE, 'Move: then click the ground (or right-click it). Shift queues the order.'],
  ['chop', 'Chop', 'C', ICON_CHOP, 'Chop: then click a tree (or right-click it). They carry the logs to the woodpile.'],
  ['stop', 'Stop', 'S', ICON_STOP, 'Stop: they stand where they are and forget their orders.'],
  ['life', 'Village life', 'H', ICON_LIFE, 'Village life: they go home to the village (a carried log is put down).'],
];

/** Step 9b: the build bar: the Hut, and the buildings still to come (greyed). Step 10a: the lodges are in. */
const LATER: [string, string][] = [
  ['Shrine', ICON_SHRINE],
  ['Lookout', ICON_LOOKOUT],
];

export class Hud {
  readonly root: HTMLElement;
  private readonly top: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly woodEl: HTMLElement;
  private readonly kinEl: HTMLElement;
  private readonly idleEl: HTMLElement;
  private readonly idleBox: HTMLElement;
  private readonly countEl: HTMLElement;
  private readonly doingEl: HTMLElement;
  private readonly oneEl: HTMLElement;
  private readonly head: HTMLElement;
  private readonly orderRow: HTMLElement;
  private readonly portraitBox: HTMLElement;
  /** Step 9b: the portrait's 2D canvas (the renderer draws the first selected Kin into it a few times a second). */
  readonly portrait: HTMLCanvasElement;
  private readonly btn = new Map<string, HTMLButtonElement>();
  private readonly hutBtn: HTMLButtonElement;
  private readonly lodgeBtns: [number, HTMLButtonElement][] = [];
  private last = '';
  private lastSel = '';
  /** Step 9b: the bottom panel is hidden while a Hut is selected (its own panel shows). */
  hidden = false;

  constructor(h: HudHandlers) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    const stat = (icon: string, tip: string): [HTMLElement, HTMLElement] => {
      const el = document.createElement('div');
      el.className = 'hud-stat';
      el.dataset.tip = tip;
      el.innerHTML = `${icon}<span></span>`;
      return [el, el.querySelector('span') as HTMLElement];
    };
    this.top = document.createElement('div');
    this.top.className = 'hud-top hud-wood';
    let w: HTMLElement, k: HTMLElement;
    [w, this.woodEl] = stat(ICON_WOOD, 'Wood: logs on your woodpile');
    [k, this.kinEl] = stat(ICON_KIN, 'Kin / room in your Huts (full Huts bring new Kin)');
    [this.idleBox, this.idleEl] = stat(ICON_IDLE, 'Idle Kin: click (or .) to find the next one');
    this.idleBox.classList.add('hud-click');
    this.idleBox.addEventListener('click', () => h.idle());
    const gear = document.createElement('div');
    gear.className = 'hud-stat hud-click hud-gear';
    gear.dataset.tip = 'Settings (Esc)';
    gear.innerHTML = ICON_SETTINGS;
    gear.addEventListener('click', () => h.settings());
    this.top.append(w, k, this.idleBox, gear);
    this.panel = document.createElement('div');
    this.panel.className = 'hud-panel hud-wood';
    this.panel.style.display = 'none';
    this.portraitBox = document.createElement('div');
    this.portraitBox.className = 'hud-portrait';
    this.portrait = document.createElement('canvas');
    this.portrait.width = 112;
    this.portrait.height = 112;
    this.portraitBox.append(this.portrait);
    const body = document.createElement('div');
    body.className = 'hud-body';
    this.head = document.createElement('div');
    this.head.className = 'hud-head';
    this.countEl = document.createElement('div');
    this.countEl.className = 'hud-count';
    this.doingEl = document.createElement('div');
    this.doingEl.className = 'hud-doing';
    this.oneEl = document.createElement('div');
    this.oneEl.className = 'hud-one';
    this.head.append(this.countEl, this.doingEl);
    this.orderRow = document.createElement('div');
    this.orderRow.className = 'hud-buttons';
    for (const [key, label, hot, icon, tip] of BUTTONS) {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.dataset.tip = tip;
      b.innerHTML = `${icon}<span class="hud-label">${label}</span><kbd>${hot}</kbd>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h[key]();
      });
      this.btn.set(key, b);
      this.orderRow.append(b);
    }
    // Step 9b: the build bar.
    const buildRow = document.createElement('div');
    buildRow.className = 'hud-buttons hud-build';
    const tag = document.createElement('span');
    tag.className = 'hud-tag';
    tag.innerHTML = `${ICON_BUILD}<kbd>B</kbd>`;
    tag.dataset.tip = 'Build (B)';
    this.hutBtn = document.createElement('button');
    this.hutBtn.className = 'hud-btn';
    this.hutBtn.dataset.tip = 'Hut: houses 4 Kin, grows to 7 and 10. Click a plot, R / wheel turns it, Shift places more.';
    this.hutBtn.innerHTML = `${ICON_HUT}<span class="hud-label">Hut</span><span class="hud-cost">${ICON_WOOD}5</span>`;
    this.hutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      h.hut();
    });
    buildRow.append(tag, this.hutBtn);
    for (const [type, name, cost, tip] of LODGE_BTNS) {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.dataset.tip = tip;
      b.dataset.lodge = String(type);
      b.innerHTML = `${ICON_LODGE}<span class="hud-label">${name}</span><span class="hud-cost">${ICON_WOOD}${cost}</span>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h.lodge(type);
      });
      this.lodgeBtns.push([type, b]);
      buildRow.append(b);
    }
    for (const [name, icon] of LATER) {
      const b = document.createElement('button');
      b.className = 'hud-btn hud-later';
      b.disabled = true;
      b.dataset.tip = `${name}: later`;
      b.innerHTML = `${icon}<span class="hud-label">${name}</span><span class="hud-soon">later</span>`;
      buildRow.append(b);
    }
    body.append(this.head, this.oneEl, this.orderRow, buildRow);
    this.panel.append(this.portraitBox, body);
    // Clicks on the interface never reach the land below.
    for (const el of [this.top, this.panel]) for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) el.addEventListener(t, (e) => e.stopPropagation());
    this.root.append(this.top, this.panel);
    document.body.appendChild(this.root);
  }

  /** Step 9b: whether the portrait is on screen (the renderer skips it otherwise). */
  get portraitShown(): boolean {
    return this.panel.style.display !== 'none' && this.portraitBox.style.display !== 'none';
  }

  update(i: HudInfo): void {
    const key = `${i.wood}|${i.kin}|${i.housing}|${i.idle}|${i.mode}|${i.placing}|${i.placeType}`;
    if (key !== this.last) {
      this.last = key;
      this.woodEl.textContent = String(i.wood);
      this.kinEl.innerHTML = `${i.kin}<em> / ${i.housing}</em>`;
      this.idleEl.textContent = `${i.idle} idle`;
      this.idleBox.classList.toggle('hud-none', i.idle === 0);
      this.btn.get('move')!.classList.toggle('hud-on', i.mode === 'move');
      this.btn.get('chop')!.classList.toggle('hud-on', i.mode === 'chop');
      this.hutBtn.classList.toggle('hud-on', i.placing && i.placeType === 0);
      for (const [t, b] of this.lodgeBtns) b.classList.toggle('hud-on', i.placing && i.placeType === t);
    }
    const s = i.sel;
    const sk = s ? `${s.total}|${s.chopping}|${s.carrying}|${s.moving}|${s.idle}|${s.building}|${i.doing}|${this.hidden}` : `${i.build}|${this.hidden}`;
    if (sk === this.lastSel) return;
    this.lastSel = sk;
    const show = !this.hidden && (!!s || i.build);
    this.panel.style.display = show ? '' : 'none';
    if (!show) return;
    this.portraitBox.style.display = s ? '' : 'none';
    this.head.style.display = s ? '' : 'none';
    this.orderRow.style.display = s ? '' : 'none';
    this.oneEl.style.display = s ? '' : 'none';
    if (!s) return;
    this.countEl.textContent = s.total === 1 ? '1 Kin' : `${s.total} Kin`;
    const parts: string[] = [];
    if (s.building) parts.push(`${s.building} building`);
    if (s.chopping) parts.push(`${s.chopping} chopping`);
    if (s.carrying) parts.push(`${s.carrying} carrying`);
    if (s.moving) parts.push(`${s.moving} moving`);
    if (s.idle) parts.push(`${s.idle} idle`);
    this.doingEl.textContent = parts.join(' · ');
    this.oneEl.textContent = i.doing;
  }
}
