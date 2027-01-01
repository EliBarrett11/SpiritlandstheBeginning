import { namedHtml } from './names';
import { UI_SIZES } from './fit';
import { soundRows } from './sound';
import { saveSettings, settings } from './settings';

/** Step 272: the switch for English names, here and in the title's settings (`changed`: what to do then). Its own words stay English. */
export function plainNamesRow(changed: () => void): HTMLElement {
  const l = document.createElement('label');
  l.className = 'set-row';
  l.innerHTML = '<input type="checkbox"><span>Plain names<small>English names, such as Shieldbearer and Hut, in place of the game\'s own. Changes when the game is next loaded.</small></span>';
  const i = l.querySelector('input')!;
  i.checked = settings.plainNames;
  i.addEventListener('change', () => { settings.plainNames = i.checked; saveSettings(); changed(); });
  return l;
}

const hintBoxes: HTMLInputElement[] = [];
/** Step 297: hints on or off, from the boxes here or from a hint's own button. */
export function switchHints(on: boolean): void {
  settings.hints = on;
  saveSettings();
  for (const b of hintBoxes) b.checked = on;
}

/** Step 296: the hints for new players, here and in the title's settings. */
export function hintsRow(): HTMLElement {
  const l = document.createElement('label');
  l.className = 'set-row';
  l.innerHTML = '<input type="checkbox"><span>Hints<small>Short words in the world on what to do next, in every match. Each goes once you have done it.</small></span>';
  const i = l.querySelector('input')!;
  i.checked = settings.hints;
  i.addEventListener('change', () => switchHints(i.checked));
  hintBoxes.push(i);
  return l;
}

/**
 * Step 9b: the settings menu (Esc when nothing is selected, or the stone by the map): Kin work on their own (step 12b,
 * in place of 9b's Busy village; on by default; a rule of the match, so it goes to the rules as a command), edge scrolling, and full screen (which also holds the
 * keyboard, so Ctrl+1-9 reach the game).
 */
export class SettingsMenu {
  readonly el = document.createElement('div');
  private readonly busy: HTMLInputElement;
  private readonly edge: HTMLInputElement;
  /** Step 18: the Graphics section goes here (graphicsMenu.ts). */
  readonly graphicsSlot = document.createElement('div');

  constructor(h: { busy(on: boolean): void; edge(on: boolean): void; seeThrough(on: boolean): void; tribeRings(on: boolean): void; size(): void; controls(): void; fullscreen(): void }, edgeOn: boolean) {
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
      s.innerHTML = namedHtml(`${label}<small>${tip}</small>`);
      l.append(i, s);
      this.el.append(l);
      return i;
    };
    this.el.append(title);
    this.busy = check('Kin work on their own', 'Kin work your Storehouses and trade routes, build and repair, and cut wood. The rest pray at your Spirit Circle by day, ready for your orders.', true, (v) => h.busy(v));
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
    this.el.append(hintsRow(), plainNamesRow(() => {}));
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

  /** The rules' value (e.g. after a replay). */
  setBusy(on: boolean): void {
    this.busy.checked = on;
  }

  setEdge(on: boolean): void {
    this.edge.checked = on;
  }
}
