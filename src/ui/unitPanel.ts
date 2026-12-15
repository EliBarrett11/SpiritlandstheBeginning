/**
 * The unit viewer's controls (?view=unit): who (body, skin, hair, beard, tribe), what they do (clip, speed, carrying),
 * how it is drawn (IK, detail level), the camera (turn, distance, height) and the time of day.
 */
export interface UnitViewState {
  /** Step 7d: 0 a Kin, 1 the Spiritcaller, 2 the Spiritcaller with her four masks on turntables. */
  unit: number;
  /** The Spiritcaller's action (index into her action list; 0 none). */
  act: number;
  body: number;
  skin: number;
  hair: number;
  hairTone: number;
  beard: number;
  tribe: number;
  /** Index into the clip list (0 = automatic from the speed). */
  clip: number;
  speed: number;
  carry: number;
  ik: number;
  /** 0 automatic, 1..3 detail level 0..2, 4 stand-in. */
  lod: number;
  /** Which way the person faces (degrees from north). */
  facing: number;
  /** Camera: turn round the person (degrees), distance (m), eye height (m). */
  yaw: number;
  dist: number;
  height: number;
  hour: number;
  /** 0 flat ground near the village, 1 a slope. */
  spot: number;
}

export class UnitPanel {
  readonly el = document.createElement('div');
  readonly state: UnitViewState;
  private readonly vals = new Map<string, HTMLElement>();

  constructor(initial: UnitViewState, clips: string[], hairStyles: readonly string[], callerActs: readonly string[], private readonly onChange: (s: UnitViewState, key: keyof UnitViewState) => void) {
    this.state = { ...initial };
    this.el.className = 'hut-panel';
    this.el.innerHTML = '<div class="h-title">Unit viewer</div>';
    this.select('unit', 'Unit', ['Kin', 'Spiritcaller', 'Spiritcaller + masks']);
    this.select('act', 'Her action', ['none', ...callerActs]);
    this.select('body', 'Body', ['man A (26)', 'man B (38)', 'man C (53)', 'man D (20)', 'woman A (24)', 'woman B (36)', 'woman C (49)', 'woman D (19)']);
    this.slider('skin', 'Skin', 0, 4, 0.05, (v) => v.toFixed(2));
    this.select('hair', 'Hair', hairStyles.map((h) => h), 1);
    this.slider('hairTone', 'Hair colour', 0, 3, 0.05, (v) => ['black', 'dark brown', 'brown', 'grey'][Math.round(v)]);
    this.select('beard', 'Beard', ['none', 'short', 'full']);
    this.select('tribe', 'Tribe', ['Bison (red)', 'Heron (indigo)', 'Serpent (green)', 'Owl (saffron)']);
    this.select('clip', 'Clip', ['automatic (speed)', ...clips]);
    this.slider('speed', 'Speed m/s', 0, 4.5, 0.05, (v) => v.toFixed(2));
    this.select('carry', 'Carrying', ['no', 'logs']);
    this.select('ik', 'Close layers (IK)', ['off', 'on']);
    this.select('lod', 'Detail', ['automatic', 'close', 'mid', 'far', 'stand-in']);
    this.slider('facing', 'Facing', -180, 180, 5, (v) => `${v.toFixed(0)}°`);
    this.slider('yaw', 'Turn', -180, 180, 1, (v) => `${v.toFixed(0)}°`);
    this.slider('dist', 'Distance', 1.2, 60, 0.1, (v) => `${v.toFixed(1)} m`);
    this.slider('height', 'Eye height', 0.2, 20, 0.05, (v) => `${v.toFixed(2)} m`);
    this.select('spot', 'Ground', ['flat', 'slope']);
    this.slider('hour', 'Time', 0, 24, 0.25, (v) => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`);
    document.body.appendChild(this.el);
  }

  private row(label: string, input: HTMLElement, key: string): void {
    const l = document.createElement('label');
    const s = document.createElement('span');
    s.textContent = label;
    const v = document.createElement('span');
    v.className = 'h-val';
    l.append(s, input, v);
    this.vals.set(key, v);
    this.el.appendChild(l);
  }

  private slider(key: keyof UnitViewState, label: string, min: number, max: number, step: number, fmt: (v: number) => string): void {
    const i = document.createElement('input');
    i.type = 'range';
    i.min = String(min);
    i.max = String(max);
    i.step = String(step);
    i.value = String(this.state[key]);
    i.dataset.key = key;
    this.row(label, i, key);
    const show = (): void => {
      this.vals.get(key)!.textContent = fmt(Number(i.value));
    };
    show();
    i.addEventListener('input', () => {
      this.state[key] = Number(i.value);
      show();
      this.onChange(this.state, key);
    });
  }

  private select(key: keyof UnitViewState, label: string, options: string[], first = 0): void {
    const s = document.createElement('select');
    options.forEach((o, k) => s.add(new Option(o, String(k + first))));
    s.value = String(this.state[key]);
    s.dataset.key = key;
    this.row(label, s, key);
    s.addEventListener('change', () => {
      this.state[key] = Number(s.value);
      this.onChange(this.state, key);
    });
  }

  /** Tools: set values without the mouse (screenshots); updates the inputs too. */
  set(v: Partial<UnitViewState>): void {
    for (const [k, val] of Object.entries(v) as [keyof UnitViewState, number][]) {
      this.state[k] = val;
      const input = this.el.querySelector(`[data-key="${k}"]`) as HTMLInputElement | HTMLSelectElement | null;
      if (input) {
        input.value = String(val);
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      }
    }
  }
}
