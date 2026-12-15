import { ICON_CHOP, ICON_IDLE, ICON_KIN, ICON_LIFE, ICON_MOVE, ICON_STOP, ICON_WOOD } from './icons';

/**
 * Step 9a, the player's interface: a small top bar (wood, Kin, idle Kin) and, while Kin are selected, a bottom panel
 * (how many, what they are doing, and the order buttons). Quiet edges in dark carved wood and smoked hide, warm text.
 * The bottom-left corner stays free for the minimap. The DOM is only touched when a shown value changes.
 */
export interface HudInfo {
  wood: number;
  kin: number;
  idle: number;
  /** The selected Kin, null when none. */
  sel: { total: number; chopping: number; carrying: number; moving: number; idle: number } | null;
  /** An order button waiting for a click on the ground or a tree. */
  mode: 'move' | 'chop' | null;
}

export interface HudHandlers {
  idle(): void;
  move(): void;
  chop(): void;
  stop(): void;
  life(): void;
}

const BUTTONS: [keyof HudHandlers, string, string, string, string][] = [
  ['move', 'Move', 'M', ICON_MOVE, 'Move: then click the ground (or right-click it). Shift queues the order.'],
  ['chop', 'Chop', 'C', ICON_CHOP, 'Chop: then click a tree (or right-click it). They carry the logs to the woodpile.'],
  ['stop', 'Stop', 'S', ICON_STOP, 'Stop: they stand where they are and forget their orders.'],
  ['life', 'Village life', 'H', ICON_LIFE, 'Village life: they go home to the village (a carried log is put down).'],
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
  private readonly btn = new Map<string, HTMLButtonElement>();
  private last = '';
  private lastSel = '';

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
    [k, this.kinEl] = stat(ICON_KIN, 'Kin: your people (housing comes later)');
    [this.idleBox, this.idleEl] = stat(ICON_IDLE, 'Idle Kin: click (or .) to find the next one');
    this.idleBox.classList.add('hud-click');
    this.idleBox.addEventListener('click', () => h.idle());
    this.top.append(w, k, this.idleBox);
    this.panel = document.createElement('div');
    this.panel.className = 'hud-panel hud-wood';
    this.panel.style.display = 'none';
    const head = document.createElement('div');
    head.className = 'hud-head';
    this.countEl = document.createElement('div');
    this.countEl.className = 'hud-count';
    this.doingEl = document.createElement('div');
    this.doingEl.className = 'hud-doing';
    head.append(this.countEl, this.doingEl);
    const row = document.createElement('div');
    row.className = 'hud-buttons';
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
      row.append(b);
    }
    this.panel.append(head, row);
    // Clicks on the interface never reach the land below.
    for (const el of [this.top, this.panel]) for (const t of ['pointerdown', 'pointerup', 'contextmenu'] as const) el.addEventListener(t, (e) => e.stopPropagation());
    this.root.append(this.top, this.panel);
    document.body.appendChild(this.root);
  }

  update(i: HudInfo): void {
    const key = `${i.wood}|${i.kin}|${i.idle}|${i.mode}`;
    if (key !== this.last) {
      this.last = key;
      this.woodEl.textContent = String(i.wood);
      this.kinEl.innerHTML = `${i.kin}<em> / —</em>`;
      this.idleEl.textContent = `${i.idle} idle`;
      this.idleBox.classList.toggle('hud-none', i.idle === 0);
      this.btn.get('move')!.classList.toggle('hud-on', i.mode === 'move');
      this.btn.get('chop')!.classList.toggle('hud-on', i.mode === 'chop');
    }
    const s = i.sel;
    const sk = s ? `${s.total}|${s.chopping}|${s.carrying}|${s.moving}|${s.idle}` : '';
    if (sk === this.lastSel) return;
    this.lastSel = sk;
    this.panel.style.display = s ? '' : 'none';
    if (!s) return;
    this.countEl.textContent = s.total === 1 ? '1 Kin' : `${s.total} Kin`;
    const parts: string[] = [];
    if (s.chopping) parts.push(`${s.chopping} chopping`);
    if (s.carrying) parts.push(`${s.carrying} carrying`);
    if (s.moving) parts.push(`${s.moving} moving`);
    if (s.idle) parts.push(`${s.idle} idle`);
    this.doingEl.textContent = parts.join(' · ');
  }
}
