/** The building viewer's controls (?view=building): size, stage, damage, fire, ruin, tribe, facing, time of day. */
export interface HutViewState {
  /** Step 8: which building the camera shows (0 the Hut, 1 village 0's Campfire, 2 its Spirit Circle; step 10a: 4-7 the lodges, the rules' types). */
  building: number;
  size: number;
  /** 0..1 build progress; 1 = finished. */
  progress: number;
  damage: number;
  fire: number;
  /** Seconds since destroyed, or -1. */
  ruin: number;
  tribe: number;
  facing: number;
  hour: number;
  use: number;
  /** 1: grown from the size below (as in the game: the old Hut comes down inside the new one); 0: built new. */
  grown: number;
}

const STAGES = ['plot', 'footings', 'frame', 'walls', 'roof', 'finished'];
const STARTS = [0, 0.001, 0.2, 0.5, 0.75, 1];

export class BuildingPanel {
  readonly el = document.createElement('div');
  readonly state: HutViewState;
  private readonly vals = new Map<string, HTMLElement>();

  constructor(initial: HutViewState, private readonly onChange: (s: HutViewState, key: keyof HutViewState) => void) {
    this.state = { ...initial };
    this.el.className = 'hut-panel';
    this.el.innerHTML = '<div class="h-title">Building viewer</div>';
    this.select('building', 'Building', ['Hut', 'Campfire', 'Spirit Circle', '-', 'Shieldbearer lodge', 'Emberthrower lodge', 'Truthsinger lodge', 'Shade lodge']);
    this.slider('size', 'Size', 0, 2, 1, (v) => ['small', 'medium', 'large'][v]);
    this.slider('progress', 'Build', 0, 1, 0.005, (v) => {
      let k = 0;
      for (let s = 0; s < STARTS.length; s++) if (v >= STARTS[s]) k = s;
      return v >= 1 ? 'finished' : `${STAGES[k]} ${Math.round(v * 100)}%`;
    });
    this.slider('damage', 'Damage', 0, 3, 1, (v) => String(v));
    this.slider('fire', 'Fire', 0, 1, 0.01, (v) => v.toFixed(2));
    this.slider('ruin', 'Ruin (s)', -1, 60, 0.5, (v) => (v < 0 ? 'no' : v.toFixed(0)));
    this.slider('use', 'In use', 0, 1, 0.05, (v) => v.toFixed(2));
    this.select('grown', 'Built from', ['a bare plot', 'the size below']);
    this.select('tribe', 'Tribe', ['Bison (red)', 'Heron (indigo)', 'Serpent (green)', 'Owl (saffron)']);
    this.select('facing', 'Facing', ['+i', '+i +j', '+j', '-i +j', '-i', '-i -j', '-j', '+i -j']);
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

  private slider(key: keyof HutViewState, label: string, min: number, max: number, step: number, fmt: (v: number) => string): void {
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

  private select(key: keyof HutViewState, label: string, options: string[]): void {
    const s = document.createElement('select');
    options.forEach((o, k) => {
      const op = new Option(o, String(k));
      op.disabled = o === '-';
      s.add(op);
    });
    s.value = String(this.state[key]);
    s.dataset.key = key;
    this.row(label, s, key);
    s.addEventListener('change', () => {
      this.state[key] = Number(s.value);
      this.onChange(this.state, key);
    });
  }

  /** Tools: set values without the mouse (screenshots); updates the inputs too. */
  set(v: Partial<HutViewState>): void {
    for (const [k, val] of Object.entries(v) as [keyof HutViewState, number][]) {
      this.state[k] = val;
      const input = this.el.querySelector(`[data-key="${k}"]`) as HTMLInputElement | HTMLSelectElement | null;
      if (input) {
        input.value = String(val);
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      }
    }
  }
}
