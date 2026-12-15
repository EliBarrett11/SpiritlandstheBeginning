import { ICON_BIRTH, ICON_BUILD, ICON_HUT, ICON_KIN, ICON_WOOD } from './icons';

/** Step 9b: what the selected Hut's panel shows (worked out by the input from the rules). */
export interface HutInfo {
  title: string;
  /** Building / lived in / growing, with the stage. */
  state: string;
  residents: number;
  cap: number;
  /** The next birth, or why there is none. */
  birth: string;
  /** Growth: how long full, or what it waits for. */
  growth: string;
  /** Wood on site / used / needed, '' when finished. */
  wood: string;
  needsWood: boolean;
  builders: number;
  /** Delete cancels it (a plot or unfinished Hut). */
  canCancel: boolean;
  /** Step 10a: set for a warrior lodge: what it trains, and whether it is finished (the Train button, greyed). */
  lodge?: { trains: string; ready: boolean };
}

/** Step 9b: the selected Hut's panel (bottom, in place of the Kin panel): size, residents, births, growth, wood. */
export class HutPanel {
  readonly el = document.createElement('div');
  private readonly rows = new Map<string, HTMLElement>();
  private readonly titleEl = document.createElement('div');
  private readonly needEl = document.createElement('div');
  private readonly cancelEl = document.createElement('button');
  private readonly trainEl = document.createElement('button');
  private last = '';

  constructor(onCancel: () => void) {
    this.el.className = 'hud hud-panel hud-wood hut-sel';
    this.el.style.display = 'none';
    this.titleEl.className = 'hud-count';
    const head = document.createElement('div');
    head.className = 'hud-head';
    this.needEl.className = 'hut-need';
    this.needEl.innerHTML = `${ICON_WOOD}<span>needs wood</span>`;
    head.append(this.titleEl, this.needEl);
    this.el.append(head);
    const row = (key: string, icon: string, tip: string): void => {
      const r = document.createElement('div');
      r.className = 'hut-row';
      r.dataset.tip = tip;
      r.innerHTML = `${icon}<span></span>`;
      this.rows.set(key, r.querySelector('span') as HTMLElement);
      this.el.append(r);
    };
    row('state', ICON_HUT, 'What the Hut is doing');
    row('res', ICON_KIN, 'Residents / room');
    row('birth', ICON_BIRTH, 'A full Hut brings a new Kin now and then (while the tribe has room)');
    row('growth', ICON_BUILD, 'A Hut full for long enough grows (with wood from the woodpile)');
    row('wood', ICON_WOOD, 'Logs on the site / built in / needed');
    row('trains', ICON_KIN, 'What this lodge trains');
    // Step 10a: a lodge's Train button: greyed until the training comes (the next step).
    this.trainEl.className = 'hud-btn hud-later hut-train';
    this.trainEl.disabled = true;
    this.trainEl.dataset.tip = 'Training warriors comes in the next step';
    this.trainEl.innerHTML = '<span class="hud-label">Train</span><span class="hud-soon">next step</span>';
    this.el.append(this.trainEl);
    this.cancelEl.className = 'hud-btn hut-cancel';
    this.cancelEl.innerHTML = '<span class="hud-label">Cancel</span><kbd>Del</kbd>';
    this.cancelEl.dataset.tip = 'Cancel: the wood goes back to the woodpile, the Kin to village life';
    this.cancelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      onCancel();
    });
    this.el.append(this.cancelEl);
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
  }

  update(i: HutInfo | null): void {
    const key = i ? JSON.stringify(i) : '';
    if (key === this.last) return;
    this.last = key;
    this.el.style.display = i ? '' : 'none';
    if (!i) return;
    this.titleEl.textContent = i.title;
    this.needEl.style.display = i.needsWood ? '' : 'none';
    this.rows.get('state')!.textContent = i.builders ? `${i.state} · ${i.builders} building` : i.state;
    this.rows.get('res')!.textContent = `${i.residents} of ${i.cap}`;
    this.rows.get('birth')!.textContent = i.birth;
    this.rows.get('growth')!.textContent = i.growth;
    this.rows.get('trains')!.textContent = i.lodge?.trains ?? '';
    // A lodge has no residents, births or growth; a Hut trains nobody.
    for (const k of ['res', 'birth', 'growth']) this.rows.get(k)!.parentElement!.style.display = i.lodge ? 'none' : '';
    this.rows.get('trains')!.parentElement!.style.display = i.lodge ? '' : 'none';
    this.trainEl.style.display = i.lodge ? '' : 'none';
    const w = this.rows.get('wood')!;
    w.textContent = i.wood;
    w.parentElement!.style.display = i.wood ? '' : 'none';
    this.cancelEl.style.display = i.canCancel ? '' : 'none';
  }
}
