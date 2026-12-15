/**
 * The animation viewer's controls (?view=unit): pick a unit (every trained role, both sexes, the Spiritcaller) and
 * one of its animations, replay or loop it, slow it down, and look at it in a village scene. Under "Look, camera and
 * light": body details, tribe, detail level, the orbit camera and the time of day.
 */
export interface UnitViewState {
  /** Step 7d: 0 a Kin (any role), 1 the Spiritcaller, 2 the Spiritcaller with her four masks on turntables. */
  unit: number;
  /** The Kin's trained role (ROLE_*: 0 Kin, 1 Shieldbearer, 2 Emberthrower, 3 Truthsinger, 4 Shade, 5 Wanderer). */
  role: number;
  /** The animation: 'move:stand|walk|run|sneak', 'act:<role action>', 'clip:<motion clip>' or 'caller:<her action>'. */
  anim: string;
  /** One-off actions replay by themselves (1) or play once (0). */
  loop: number;
  /** Walking and running: on the spot (0) or round a 4 m circle (1). */
  path: number;
  /** Playback speed of the person (1 normal). */
  rate: number;
  /** Legacy: the Spiritcaller's action (index into her action list; 0 none). Tools only. */
  act: number;
  body: number;
  skin: number;
  hair: number;
  hairTone: number;
  beard: number;
  tribe: number;
  /** Legacy: index into the clip list (0 = automatic from the speed). Tools only; anim wins when set. */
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

/** The units in the picker: [label, unit, role]. */
export const VIEWER_UNITS: [string, number, number][] = [
  ['Kin', 0, 0],
  ['Shieldbearer', 0, 1],
  ['Emberthrower', 0, 2],
  ['Truthsinger', 0, 3],
  ['Shade', 0, 4],
  ['Wanderer', 0, 5],
  ['Spiritcaller', 1, 0],
  ['Spiritcaller + masks', 2, 0],
];

/** Plain words for the role actions and the Spiritcaller's actions (the code names stay as the values). */
const ACT_LABELS: Record<string, string> = {
  guard: 'guard stance (held)', thrust: 'spear thrust', overhead: 'overhead strike', block: 'shield block', shove: 'shield shove', hurt: 'hit (flinch)',
  flame: 'fire in the palms (on/off)', throw: 'throw a fireball', reignite: 'relight the fire', swipe: 'fire swipe',
  chant: 'chant (held; near Kin sit)', push: 'push (point)',
  sneak: 'sneak walk', club: 'club strike', 'set-fire': 'set a fire',
  drink: 'kneel and drink', look: 'look around', startle: 'startle',
  'cast-small': 'cast (small)', 'cast-big': 'cast (big)', channel: 'channel (held)', appear: 'appear', prayer: 'prayer (held)',
  strike: 'staff strike', flinch: 'flinch', 'knock-back': 'knocked back', 'get-up-back': 'get up', die: 'die',
  'turn-left': 'turn left', 'turn-right': 'turn right',
};

export interface PanelLists {
  /** Every Kin motion clip. */
  clips: string[];
  hairStyles: readonly string[];
  /** The Spiritcaller's actions. */
  callerActs: readonly string[];
  /** Each role's actions (ROLE_* to names). */
  roleActs: Record<number, string[]>;
}

export class UnitPanel {
  readonly el = document.createElement('div');
  readonly state: UnitViewState;
  private readonly vals = new Map<string, HTMLElement>();
  private readonly fmts = new Map<string, (v: number) => string>();
  private readonly unitSel = document.createElement('select');
  private readonly sexSel = document.createElement('select');
  private readonly personSel = document.createElement('select');
  private readonly animSel = document.createElement('select');
  private readonly sexRow: HTMLElement;
  private readonly personRow: HTMLElement;
  private readonly more = document.createElement('details');
  /** Pressed "Play again" (main reads and clears it). */
  replay = false;

  constructor(initial: UnitViewState, private readonly lists: PanelLists, private readonly onChange: (s: UnitViewState, key: keyof UnitViewState) => void, scene: string, onScene: (s: string) => void) {
    this.state = { ...initial };
    this.el.className = 'hut-panel anim-panel';
    this.el.innerHTML = '<div class="h-title">Animation viewer</div>';

    VIEWER_UNITS.forEach(([label], k) => this.unitSel.add(new Option(label, String(k))));
    this.row('Unit', this.unitSel, 'unitPick', this.el);
    this.unitSel.addEventListener('change', () => {
      const [, unit, role] = VIEWER_UNITS[Number(this.unitSel.value)];
      this.state.unit = unit;
      this.state.role = role;
      this.fillAnims();
      this.state.anim = this.animSel.value;
      this.syncSex();
      this.onChange(this.state, 'unit');
    });
    this.sexSel.add(new Option('man', '0'));
    this.sexSel.add(new Option('woman', '1'));
    this.sexRow = this.row('Sex', this.sexSel, 'sex', this.el);
    ['A (26)', 'B (38)', 'C (53)', 'D (20)'].forEach((l, k) => this.personSel.add(new Option(l, String(k))));
    this.personRow = this.row('Person', this.personSel, 'person', this.el);
    const body = (): void => {
      this.state.body = Number(this.sexSel.value) * 4 + Number(this.personSel.value);
      this.relabelPeople();
      this.onChange(this.state, 'body');
    };
    this.sexSel.addEventListener('change', body);
    this.personSel.addEventListener('change', body);

    this.row('Animation', this.animSel, 'anim', this.el);
    this.animSel.addEventListener('change', () => {
      this.state.anim = this.animSel.value;
      this.onChange(this.state, 'anim');
    });
    const buttons = document.createElement('div');
    buttons.className = 'a-buttons';
    const again = document.createElement('button');
    again.textContent = '▶ Play again';
    again.addEventListener('click', () => {
      this.replay = true;
    });
    const step = (d: number): void => {
      const n = this.animSel.options.length;
      this.animSel.selectedIndex = (this.animSel.selectedIndex + d + n) % n;
      this.state.anim = this.animSel.value;
      this.onChange(this.state, 'anim');
    };
    const prev = document.createElement('button');
    prev.textContent = '◀';
    prev.title = 'Previous animation';
    prev.addEventListener('click', () => step(-1));
    const next = document.createElement('button');
    next.textContent = '▶▶';
    next.title = 'Next animation';
    next.addEventListener('click', () => step(1));
    buttons.append(prev, again, next);
    this.el.appendChild(buttons);
    this.select('loop', 'Repeat', ['play once', 'loop'], 0, this.el);
    this.select('path', 'Walk / run', ['on the spot', 'round a circle'], 0, this.el);
    this.slider('rate', 'Play speed', 0.1, 1, 0.05, (v) => `${Math.round(v * 100)} %`, this.el);
    const sceneSel = document.createElement('select');
    sceneSel.add(new Option('village (Huts, Kin about)', 'village'));
    sceneSel.add(new Option('empty ground', 'empty'));
    sceneSel.value = scene;
    sceneSel.addEventListener('change', () => onScene(sceneSel.value));
    this.row('Scene', sceneSel, 'scene', this.el);
    const hint = document.createElement('div');
    hint.className = 'a-hint';
    hint.textContent = 'Drag to turn round, wheel to zoom, right-drag to raise or lower the eye.';
    this.el.appendChild(hint);

    // Everything else, folded away.
    this.more.innerHTML = '<summary>Look, camera and light</summary>';
    const m = this.more;
    this.slider('skin', 'Skin', 0, 4, 0.05, (v) => v.toFixed(2), m);
    this.select('hair', 'Hair', lists.hairStyles.map((h) => h), 1, m);
    this.slider('hairTone', 'Hair colour', 0, 3, 0.05, (v) => ['black', 'dark brown', 'brown', 'grey'][Math.round(v)], m);
    this.select('beard', 'Beard', ['none', 'short', 'full'], 0, m);
    this.select('tribe', 'Tribe', ['Bison (red)', 'Heron (indigo)', 'Serpent (green)', 'Owl (saffron)'], 0, m);
    this.select('carry', 'Carrying', ['no', 'logs'], 0, m);
    this.select('ik', 'Foot IK', ['off', 'on'], 0, m);
    this.select('lod', 'Detail', ['automatic', 'close', 'mid', 'far', 'stand-in'], 0, m);
    this.slider('facing', 'Facing', -180, 180, 5, (v) => `${v.toFixed(0)}°`, m);
    this.slider('yaw', 'Turn', -180, 180, 1, (v) => `${v.toFixed(0)}°`, m);
    this.slider('dist', 'Distance', 1.2, 60, 0.1, (v) => `${v.toFixed(1)} m`, m);
    this.slider('height', 'Eye height', 0.2, 20, 0.05, (v) => `${v.toFixed(2)} m`, m);
    this.select('spot', 'Ground', ['flat', 'slope'], 0, m);
    this.slider('hour', 'Time', 0, 24, 0.25, (v) => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`, m);
    this.el.appendChild(m);

    this.unitSel.value = String(Math.max(0, VIEWER_UNITS.findIndex(([, u, r]) => u === this.state.unit && (u > 0 || r === this.state.role))));
    this.fillAnims();
    if (![...this.animSel.options].some((o) => o.value === this.state.anim)) this.state.anim = this.animSel.value;
    this.animSel.value = this.state.anim;
    this.syncSex();
    document.body.appendChild(this.el);
  }

  /** The animation list for the unit picked: moving, its actions, then every motion clip (Kin) or her actions. */
  private fillAnims(): void {
    const s = this.animSel;
    s.innerHTML = '';
    const group = (label: string, items: [string, string][]): void => {
      if (!items.length) return;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const [value, text] of items) g.appendChild(new Option(text, value));
      s.appendChild(g);
    };
    const moving: [string, string][] = [['move:stand', 'stand (idle)'], ['move:walk', 'walk'], ['move:run', 'run']];
    if (this.state.unit > 0) {
      group('Moving', moving);
      group('Spiritcaller actions', this.lists.callerActs.map((a) => [`caller:${a}`, ACT_LABELS[a] ?? a]));
      return;
    }
    const role = this.state.role;
    const acts = (this.lists.roleActs[role] ?? []).filter((a) => a !== 'sneak');
    if (role === 4) moving.push(['move:sneak', 'sneak walk']);
    group('Moving', moving);
    group(`${VIEWER_UNITS.find(([, u, r]) => u === 0 && r === role)?.[0] ?? 'Kin'} actions`, acts.map((a) => [`act:${a}`, ACT_LABELS[a] ?? a]));
    group('Every motion clip', this.lists.clips.map((c) => [`clip:${c}`, c]));
  }

  private syncSex(): void {
    const caller = this.state.unit > 0;
    this.sexRow.style.display = this.personRow.style.display = caller ? 'none' : '';
    this.sexSel.value = String(this.state.body >= 4 ? 1 : 0);
    this.personSel.value = String(this.state.body % 4);
    this.relabelPeople();
  }

  private relabelPeople(): void {
    const ages = this.state.body >= 4 ? ['24', '36', '49', '19'] : ['26', '38', '53', '20'];
    [...this.personSel.options].forEach((o, k) => (o.text = `${'ABCD'[k]} (${ages[k]})`));
  }

  private row(label: string, input: HTMLElement, key: string, parent: HTMLElement): HTMLElement {
    const l = document.createElement('label');
    const s = document.createElement('span');
    s.textContent = label;
    const v = document.createElement('span');
    v.className = 'h-val';
    l.append(s, input, v);
    this.vals.set(key, v);
    parent.appendChild(l);
    return l;
  }

  private slider(key: keyof UnitViewState, label: string, min: number, max: number, step: number, fmt: (v: number) => string, parent: HTMLElement): void {
    const i = document.createElement('input');
    i.type = 'range';
    i.min = String(min);
    i.max = String(max);
    i.step = String(step);
    i.value = String(this.state[key]);
    i.dataset.key = key;
    this.row(label, i, key, parent);
    this.fmts.set(key, fmt);
    this.show(key, Number(i.value));
    i.addEventListener('input', () => {
      (this.state[key] as number) = Number(i.value);
      this.show(key, Number(i.value));
      this.onChange(this.state, key);
    });
  }

  private show(key: string, v: number): void {
    const f = this.fmts.get(key);
    if (f) this.vals.get(key)!.textContent = f(v);
  }

  private select(key: keyof UnitViewState, label: string, options: string[], first: number, parent: HTMLElement): void {
    const s = document.createElement('select');
    options.forEach((o, k) => s.add(new Option(o, String(k + first))));
    s.value = String(this.state[key]);
    s.dataset.key = key;
    this.row(label, s, key, parent);
    s.addEventListener('change', () => {
      (this.state[key] as number) = Number(s.value);
      this.onChange(this.state, key);
    });
  }

  /** The camera moved by the mouse: show the new values on the sliders (no change event). */
  showCamera(): void {
    for (const k of ['yaw', 'dist', 'height'] as const) {
      const i = this.el.querySelector(`[data-key="${k}"]`) as HTMLInputElement | null;
      if (i) i.value = String(this.state[k]);
      this.show(k, this.state[k]);
    }
  }

  /** Tools: set values without the mouse (screenshots); updates the inputs too. */
  set(v: Partial<UnitViewState>): void {
    for (const [k, val] of Object.entries(v) as [keyof UnitViewState, number | string][]) {
      (this.state as unknown as Record<string, number | string>)[k] = val;
      if (k === 'unit' || k === 'role') {
        this.unitSel.value = String(Math.max(0, VIEWER_UNITS.findIndex(([, u, r]) => u === this.state.unit && (u > 0 || r === this.state.role))));
        this.fillAnims();
        if (![...this.animSel.options].some((o) => o.value === this.state.anim)) this.state.anim = this.animSel.value;
        this.animSel.value = this.state.anim;
        this.syncSex();
        this.onChange(this.state, k);
        continue;
      }
      if (k === 'anim') {
        this.animSel.value = String(val);
        this.onChange(this.state, k);
        continue;
      }
      if (k === 'body') {
        this.syncSex();
        this.onChange(this.state, k);
        continue;
      }
      const input = this.el.querySelector(`[data-key="${k}"]`) as HTMLInputElement | HTMLSelectElement | null;
      if (input) {
        input.value = String(val);
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      } else this.onChange(this.state, k);
    }
  }
}
