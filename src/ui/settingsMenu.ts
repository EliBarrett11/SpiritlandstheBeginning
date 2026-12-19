import { saveSettings, settings } from './settings';

/**
 * Step 9b: the settings menu (Esc when nothing is selected, or the top bar's disc): Kin work on their own (step 12b,
 * in place of 9b's Busy village; on by default; a rule of the match, so it goes to the rules as a command), edge scrolling, and full screen (which also holds the
 * keyboard, so Ctrl+1-9 reach the game).
 */
export class SettingsMenu {
  readonly el = document.createElement('div');
  private readonly busy: HTMLInputElement;
  private readonly edge: HTMLInputElement;
  /** Step 18: the Graphics section goes here (graphicsMenu.ts). */
  readonly graphicsSlot = document.createElement('div');

  constructor(h: { busy(on: boolean): void; edge(on: boolean): void; fullscreen(): void }, edgeOn: boolean) {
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
    this.edge = check('Edge scrolling', 'The view moves when the mouse is at the screen edge.', edgeOn, (v) => {
      settings.edgeScroll = v;
      saveSettings();
      h.edge(v);
    });
    this.el.append(this.graphicsSlot);
    const fs = document.createElement('button');
    fs.className = 'hud-btn';
    fs.innerHTML = '<span class="hud-label">Full screen</span><kbd>F11</kbd>';
    fs.dataset.tip = 'Full screen holds the keyboard: Ctrl+1-9 (groups) reach the game. In a window, use Alt+1-9.';
    fs.addEventListener('click', () => h.fullscreen());
    const close = document.createElement('button');
    close.className = 'hud-btn';
    close.innerHTML = '<span class="hud-label">Close</span><kbd>Esc</kbd>';
    close.addEventListener('click', () => this.show(false));
    const row = document.createElement('div');
    row.className = 'hud-buttons';
    row.append(fs, close);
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

  /** The rules' value (e.g. after a replay). */
  setBusy(on: boolean): void {
    this.busy.checked = on;
  }

  setEdge(on: boolean): void {
    this.edge.checked = on;
  }
}
