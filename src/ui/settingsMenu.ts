import { UI_SIZES } from './fit';
import { soundRows } from './sound';
import { saveSettings, settings } from './settings';
import { GATHER_ENOUGH, GATHER_NAMES, STOCK_BOTH } from '../sim/food';

/** Step 102: the work slider's steps: the share (per cent) of working Kin that stock the Storehouses. */
const WOOD_SHARES: readonly [number, string][] = [[STOCK_BOTH, 'both stores kept full'], [0, 'building first'], [25, 'a quarter on wood'], [50, 'half on wood'], [75, 'mostly wood']];

/**
 * Step 9b: the settings menu (Esc when nothing is selected, or the stone by the map): Kin work on their own (step 12b,
 * in place of 9b's Busy village; on by default; a rule of the match, so it goes to the rules as a command), edge scrolling, and full screen (which also holds the
 * keyboard, so Ctrl+1-9 reach the game).
 */
export class SettingsMenu {
  readonly el = document.createElement('div');
  private readonly busy: HTMLInputElement;
  private readonly edge: HTMLInputElement;
  /** Step 102: the wood share (0 .. 4) and how many Kin stay free. */
  private readonly wood = document.createElement('input');
  /** Step 144: how much food they gather (the rules' GATHER_*). */
  private readonly food = document.createElement('input');
  private readonly foodText = document.createElement('b');
  private readonly free = document.createElement('input');
  private readonly woodText = document.createElement('b');
  private readonly freeText = document.createElement('b');
  /** Step 18: the Graphics section goes here (graphicsMenu.ts). */
  readonly graphicsSlot = document.createElement('div');

  constructor(h: { busy(on: boolean): void; plan(woodPct: number, keepFree: number, food: number): void; edge(on: boolean): void; seeThrough(on: boolean): void; tribeRings(on: boolean): void; size(): void; controls(): void; fullscreen(): void }, edgeOn: boolean) {
    this.el.className = 'hud hud-wood settings-menu';
    this.el.style.display = 'none';
    const title = document.createElement('div');
    title.className = 'hud-count';
    title.textContent = 'Settings';
    const check = (label: string, tip: string, on: boolean, fn: (v: boolean) => void): HTMLInputElement => {
      const l = document.createElement('label');
      l.className = 'set-row';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.checked = on;
      i.addEventListener('change', () => fn(i.checked));
      const s = document.createElement('span');
      s.innerHTML = `${label}<small>${tip}</small>`;
      l.append(i, s);
      this.el.append(l);
      return i;
    };
    this.el.append(title);
    this.busy = check('Kin work on their own', 'Idle Kin build and repair, fetch wood to sites that need it, and chop for a site when no wood is free.', true, (v) => h.busy(v));
    // Step 102: what the Kin do on their own: a slider from building only to mostly wood, and how many stay free.
    const slide = (i: HTMLInputElement, label: string, tip: string, max: number, out: HTMLElement): void => {
      const l = document.createElement('label');
      l.className = 'set-row set-slide';
      i.type = 'range';
      i.min = '0';
      i.max = String(max);
      i.value = '0';
      const s = document.createElement('span');
      s.innerHTML = `${label}: <small>${tip}</small>`;
      s.insertBefore(out, s.querySelector('small'));
      s.append(i);
      l.append(s);
      i.addEventListener('input', () => {
        this.planText();
        h.plan(WOOD_SHARES[Number(this.wood.value)][0], Number(this.free.value), Number(this.food.value));
      });
      i.addEventListener('change', () => i.blur()); // the keys go back to the game
      this.el.append(l);
    };
    slide(this.wood, 'Kin work', 'Left: they build first, then fill whichever store is lower, food or wood. Next: they build, and chop only for what is being built. Right: more of them chop for your Storehouses first.', WOOD_SHARES.length - 1, this.woodText);
    slide(this.food, 'Food', 'Left: they gather none on their own. Middle: enough that nobody goes hungry. Right: as much as keeps everyone well fed.', GATHER_NAMES.length - 1, this.foodText);
    this.food.value = String(GATHER_ENOUGH);
    slide(this.free, 'Kept free', 'This many Kin never take work on their own, so they are ready for your orders.', 20, this.freeText);
    this.planText();
    check('See people through cover', 'A line in the tribe\'s colour round people behind trees, buildings and hills. Only those you can see anyway.', settings.seeThrough, (v) => {
      settings.seeThrough = v;
      saveSettings();
      h.seeThrough(v);
    });
    check('Tribe rings under people', 'A thin ring in the tribe\'s colour on the ground under everyone you can see. Off unless you want it.', settings.tribeRings, (v) => {
      settings.tribeRings = v;
      saveSettings();
      h.tribeRings(v);
    });
    check('Lightning in storms', 'Thunderstorms flash and throw lightning. Off: they are only dark, wet and windy.', settings.lightning, (v) => {
      settings.lightning = v;
      saveSettings();
    });
    this.edge = check('Edge scrolling', 'The view moves when the mouse is at the screen edge.', edgeOn, (v) => {
      settings.edgeScroll = v;
      saveSettings();
      h.edge(v);
    });
    // Step 194: how large everything on the screen is drawn (it always fits the window).
    const size = document.createElement('label'), si = document.createElement('input'), st = document.createElement('b'), ss = document.createElement('span');
    size.className = 'set-row set-slide';
    Object.assign(si, { type: 'range', min: String(UI_SIZES.min), max: String(UI_SIZES.max), step: String(UI_SIZES.step) });
    si.value = String(settings.uiSize);
    const told = (): void => { st.textContent = `${si.value}% `; };
    told();
    ss.innerHTML = 'Size of the panels: <small>The left panel, the map, the banners and what floats over buildings. They never grow past the window.</small>';
    ss.insertBefore(st, ss.querySelector('small'));
    ss.append(si);
    size.append(ss);
    si.addEventListener('input', told);
    // (Drawn anew once it is let go: the menu itself changes size with it.)
    si.addEventListener('change', () => {
      settings.uiSize = Number(si.value);
      saveSettings();
      h.size();
      si.blur();
    });
    this.el.append(size);
    soundRows(this.el);
    this.el.append(this.graphicsSlot);
    const fs = document.createElement('button');
    fs.className = 'hud-btn';
    fs.innerHTML = '<span class="hud-label">Full screen</span><kbd>F11</kbd>';
    fs.dataset.tip = 'Full screen holds the keyboard: Ctrl+1-9 (groups) reach the game. In a window, use Alt+1-9.';
    fs.addEventListener('click', () => h.fullscreen());
    const keys = document.createElement('button');
    keys.className = 'hud-btn';
    keys.innerHTML = '<span class="hud-label">Controls</span><kbd>F9</kbd>';
    keys.addEventListener('click', () => h.controls());
    const close = document.createElement('button');
    close.className = 'hud-btn';
    close.innerHTML = '<span class="hud-label">Close</span><kbd>Esc</kbd>';
    close.addEventListener('click', () => this.show(false));
    const row = document.createElement('div');
    row.className = 'hud-buttons';
    row.append(keys, fs, close);
    this.el.append(row);
    // Step 13a: credits for the people and their motion.
    const credits = document.createElement('div');
    credits.className = 'settings-credits';
    credits.innerHTML =
      'People made with MetaHuman Creator (Epic Games).<br>' +
      'Motion: 100STYLE (Ian Mason, Sebastian Starke, Taku Komura; CC BY 4.0) and the CMU Graphics Lab Motion Capture ' +
      'Database (mocap.cs.cmu.edu; created with funding from NSF EIA-0196217).';
    this.el.append(credits);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
  }

  get open(): boolean {
    return this.el.style.display !== 'none';
  }

  show(on: boolean): void {
    this.el.style.display = on ? '' : 'none';
  }

  private planText(): void {
    this.woodText.textContent = `${WOOD_SHARES[Number(this.wood.value)][1]} `;
    this.foodText.textContent = `${GATHER_NAMES[Number(this.food.value)].toLowerCase()} `;
    const n = Number(this.free.value);
    this.freeText.textContent = n ? `${n} Kin ` : 'none ';
  }

  /** Step 102: the rules' values (after a match is resumed). */
  setPlan(woodPct: number, keepFree: number, food: number): void {
    this.food.value = String(food);
    this.wood.value = String(Math.max(0, WOOD_SHARES.findIndex((w) => w[0] === woodPct)));
    this.free.value = String(keepFree);
    this.planText();
  }

  /** The rules' value (e.g. after a replay). */
  setBusy(on: boolean): void {
    this.busy.checked = on;
  }

  setEdge(on: boolean): void {
    this.edge.checked = on;
  }
}
