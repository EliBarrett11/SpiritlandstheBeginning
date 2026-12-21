import { PRESETS, PRESET_NAMES, PRESET_ORDER, RENDER_SCALES, presetOf, type Graphics, type Preset, type ShadowQuality } from './graphics';

/**
 * Step 18: the Graphics section of the settings menu: Low / Medium / High / Ultra, and each setting on its own
 * (picking one by hand makes the mix "Custom"). Changes apply at once, except anti-aliasing and the shadow cascades,
 * which show a Reload button.
 */
export class GraphicsMenu {
  readonly el = document.createElement('div');
  private readonly presetBtns = new Map<Preset, HTMLButtonElement>();
  private readonly custom = document.createElement('span');
  private readonly scale: HTMLSelectElement;
  private readonly shadows: HTMLSelectElement;
  private readonly grass: HTMLSelectElement;
  private readonly aa: HTMLInputElement;
  private readonly ao: HTMLInputElement;
  private readonly glow: HTMLInputElement;
  private readonly fire: HTMLInputElement;
  private readonly simple: HTMLInputElement;
  private readonly reload = document.createElement('div');
  private g: Graphics;

  constructor(
    parent: HTMLElement,
    start: Graphics,
    private readonly h: { change(g: Graphics): void; needsReload(g: Graphics): boolean },
  ) {
    this.g = { ...start };
    this.el.className = 'gfx';
    const title = document.createElement('div');
    title.className = 'hud-count';
    title.textContent = 'Graphics';
    this.custom.style.cssText = 'font-size:0.8em;opacity:0.7;margin-left:0.6em';
    title.append(this.custom);
    const row = document.createElement('div');
    row.className = 'gfx-presets';
    for (const p of PRESET_ORDER) {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.innerHTML = `<span class="hud-label">${PRESET_NAMES[p]}</span>`;
      b.dataset.tip = TIPS[p];
      b.addEventListener('click', () => this.set({ ...PRESETS[p] }));
      this.presetBtns.set(p, b);
      row.append(b);
    }
    this.el.append(title, row);

    const pick = (label: string, tip: string, opts: [string, string][], fn: (v: string) => void): HTMLSelectElement => {
      const l = document.createElement('label');
      l.className = 'gfx-pick';
      l.dataset.tip = tip;
      const s = document.createElement('select');
      for (const [v, t] of opts) s.add(new Option(t, v));
      s.addEventListener('change', () => fn(s.value));
      const span = document.createElement('span');
      span.textContent = label;
      l.append(span, s);
      this.el.append(l);
      return s;
    };
    const check = (label: string, tip: string, fn: (v: boolean) => void): HTMLInputElement => {
      const l = document.createElement('label');
      l.className = 'set-row';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.addEventListener('change', () => fn(i.checked));
      const s = document.createElement('span');
      s.innerHTML = `${label}<small>${tip}</small>`;
      l.append(i, s);
      this.el.append(l);
      return i;
    };
    this.scale = pick('Resolution', 'How many pixels are drawn. Lower is much faster on a weak graphics chip; the screen\'s text stays sharp.',
      RENDER_SCALES.map((v) => [String(v), `${Math.round(v * 100)}%`]), (v) => this.set({ ...this.g, renderScale: Number(v) }));
    this.shadows = pick('Shadows', 'Shadows from the sun and moon. Off is the biggest saving after resolution.',
      [['off', 'Off'], ['low', 'Low'], ['high', 'High']], (v) => this.set({ ...this.g, shadows: v as ShadowQuality }));
    this.grass = pick('Grass', 'Grass and small plants.', [['0', 'Off'], ['0.35', 'Low'], ['0.6', 'Medium'], ['1', 'Full']],
      (v) => this.set({ ...this.g, grass: Number(v) }));
    this.aa = check('Smooth edges', 'Anti-aliasing (4x MSAA). Needs a reload.', (v) => this.set({ ...this.g, antialias: v }));
    this.ao = check('Ambient shadows', 'Soft shade in corners, under roofs and between people.', (v) => this.set({ ...this.g, ambientShadows: v }));
    this.glow = check('Glow', 'Glow round the sun, fires and spirit light.', (v) => this.set({ ...this.g, glow: v }));
    this.simple = check('Simple ground and people', 'A lighter ground shader and fewer people in full detail. Much faster on weak graphics chips.', (v) => this.set({ ...this.g, simple: v }));
    this.fire = check('Campfire shadows', 'Real shadows from the nearest campfire at night.', (v) => this.set({ ...this.g, fireShadows: v }));
    this.reload.className = 'gfx-reload';
    const rb = document.createElement('button');
    rb.className = 'hud-btn';
    rb.innerHTML = '<span class="hud-label">Reload now</span>';
    rb.addEventListener('click', () => location.reload());
    const rt = document.createElement('span');
    rt.textContent = 'Smooth edges, shadow quality and texture size change after a reload.';
    this.reload.append(rt, rb);
    this.el.append(this.reload);
    parent.append(this.el);
    this.show();
  }

  /** The settings now (e.g. after the slow-start check lowered them). */
  update(g: Graphics): void {
    this.g = { ...g };
    this.show();
  }

  private set(g: Graphics): void {
    this.g = g;
    this.h.change(g);
    this.show();
  }

  private show(): void {
    const g = this.g;
    const p = presetOf(g);
    for (const [k, b] of this.presetBtns) b.classList.toggle('on', k === p);
    this.custom.textContent = p ? '' : 'Custom';
    this.scale.value = String(g.renderScale);
    this.shadows.value = g.shadows;
    this.grass.value = String(g.grass);
    this.aa.checked = g.antialias;
    this.ao.checked = g.ambientShadows;
    this.glow.checked = g.glow;
    this.fire.checked = g.fireShadows;
    this.simple.checked = !!g.simple;
    this.reload.style.display = this.h.needsReload(g) ? '' : 'none';
  }
}

const TIPS: Record<Preset, string> = {
  lowest: 'For the weakest laptops: half the pixels, simple ground, fewer people in full detail, no shadows or grass.',
  low: 'For laptops and built-in graphics chips: fewer pixels, no shadows, no grass.',
  medium: 'Lighter shadows, less grass, no ambient shadows.',
  high: 'Full picture at screen resolution, a little less grass.',
  ultra: 'Everything on (the speed-test PC\'s picture).',
};

/** A short note at the top of the screen (the game picked or lowered the graphics). Fades after 8 s. */
export function graphicsNote(text: string): void {
  const n = document.createElement('div');
  n.className = 'gfx-note';
  n.textContent = text;
  document.body.append(n);
  setTimeout(() => (n.style.opacity = '0'), 8000);
  setTimeout(() => n.remove(), 8800);
}
