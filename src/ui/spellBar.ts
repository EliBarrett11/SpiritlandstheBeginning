/**
 * Step 31: the Spirit console (replaces the step-12a spell bar). Two parts that live in the bottom console:
 *
 * - The spirit slot, always shown: her medallion (her mask on a disc in the tribe's colour, a health ring round it;
 *   grey with a countdown while she is gone). Click selects her, a second click or a double-click flies the camera to
 *   her (F4 does the same). Beside it the mana well: a carved gourd whose spirit liquid is the reserve (up to 200),
 *   an inflow stream as thick as the income, "+X/s" and where it comes from. A spout leads into the tray's channel.
 * - The spell tray (the console's Spells tab): the live spells as carved stone tablets. A channel runs from the
 *   well's spout along the top, and a lit stream drops into every spell that is charging, as thick as its share.
 *   Each tablet: its painted glyph in a ring that fills as the next charge builds, beads for its charges (a bead pops
 *   in with a flash when a charge completes), its share ("+1.7/s · 12s"), and a strip along the bottom that switches
 *   charging on or off. Click the tablet (or its key, Q W E R T Y U) to aim; a spell with no charge that is switched
 *   off is switched on instead. Right-click a tablet also switches charging. Hovering shows the spell's card.
 *
 * Only the live spells (LIVE_SPELLS) are shown. The DOM is touched only when a shown value changes.
 */
import { LIVE_SPELLS, SPELLS, type TribeMagic } from '../sim/spells';

export const SPELL_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU'] as const;
const KEY_LABEL = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U'];
const NS = 'http://www.w3.org/2000/svg';

/** Each live spell's glyph (40 x 40, stroked) and its paint. */
const GLYPHS: Readonly<Record<string, { d: string; hue: 'spirit' | 'ember' | 'gold' }>> = {
  'Spirit Bolt': { hue: 'spirit', d: 'M3 9 Q10 3 16 11 T30 20 M3 20 Q10 14 16 22 T30 20 M3 31 Q10 25 16 33 T30 20 M30 20 H37' },
  'Sky Spear': { hue: 'spirit', d: 'M23 3 L11 22 H20 L15 37 L30 16 H21 L26 3 Z' },
  'Ember Rain': { hue: 'ember', d: 'M5 10 Q20 1 35 10 M10 16 L7 23 M19 16 L16 25 M28 16 L25 23 M12 28 L9 35 M22 29 L19 38 M31 27 L28 34' },
  'Call of Kin': { hue: 'gold', d: 'M15 15 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 M20 2 V6 M9 6 L12 9 M31 6 L28 9 M4 15 H8 M32 15 H36 M10 37 Q20 20 30 37' },
  Whirlwind: { hue: 'spirit', d: 'M5 6 H35 M8 12 H32 M11 18 H29 M14 24 H26 M16 30 H24 M19 30 Q18 36 24 37' },
  'Spirit Ward': { hue: 'spirit', d: 'M20 3 L33 8 V18 C33 27 27 33 20 36 C13 33 7 27 7 18 V8 Z M14 19 L18 23 L26 14' },
  'Fire Mountain': { hue: 'ember', d: 'M3 36 L15 17 L19 20 L23 17 L37 36 Z M16 15 Q13 9 17 6 M23 15 Q26 9 23 3 M19 12 Q21 9 19 6' },
};
const FALLBACK = { hue: 'spirit' as const, d: 'M20 6 a14 14 0 1 0 0.01 0' };

/** The channel's drawing units: 1 em = 100 (tablets 6 em wide, 0.4 em apart). */
const PITCH = 640;
const HALF = 300;

export interface SpellBarHandlers {
  /** A tablet clicked (or its key): aim it. */
  pick(spell: number): void;
  /** Charging on or off. */
  toggle(spell: number): void;
  /** Her medallion: a click (selects her; again: the camera flies to her) or a double-click. */
  her(double: boolean): void;
}

/** What the medallion shows. */
export interface HerInfo {
  alive: boolean;
  /** Health 0..1. */
  hp: number;
  /** Seconds until she is back (-1: not on the way). */
  backIn: number;
  selected: boolean;
}

interface Tablet {
  readonly s: number;
  readonly el: HTMLElement;
  readonly face: HTMLButtonElement;
  readonly strip: HTMLButtonElement;
  readonly ring: SVGCircleElement;
  readonly beads: HTMLElement[];
  readonly share: HTMLElement;
  readonly drop: SVGPathElement;
  charges: number;
  last: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.append(e);
  return e;
};
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.append(e);
  return e;
};

export class SpellBar {
  /** The spirit slot (medallion, well and spout): the console's second slot. */
  readonly spirit: HTMLElement;
  /** The spell tray (channel and tablets): the console's Spells tab. */
  readonly el: HTMLElement;
  /** The hover card (sits above the tray). */
  readonly card: HTMLElement;
  /** Ready charges over all live spells (the Spells tab's badge). */
  ready = 0;
  private readonly tablets: Tablet[] = [];
  private readonly mainLit: SVGPathElement;
  private readonly spout: HTMLElement;
  private readonly inflow: SVGPathElement;
  private readonly liquid: SVGRectElement;
  private readonly incomeEl: HTMLElement;
  private readonly fromEl: HTMLElement;
  private readonly storeEl: HTMLElement;
  private readonly medal: HTMLButtonElement;
  private readonly health: SVGCircleElement;
  private readonly backEl: HTMLElement;
  private readonly herName: HTMLElement;
  private lastWell = '';
  private lastHer = '';
  private lastFlow = '';
  private hover = -1;

  constructor(private readonly h: SpellBarHandlers, dye: string) {
    // ---------------------------------------------------------------- the spirit slot
    this.spirit = el('div', 'spirit-slot');
    const medalBox = el('div', 'spirit-medalbox', this.spirit);
    this.medal = el('button', 'spirit-medal', medalBox);
    this.medal.setAttribute('aria-label', 'Your Spiritcaller: click to select her (F4), again or double-click to fly to her');
    this.medal.dataset.tip = 'Your Spiritcaller (F4): click selects her, click again or double-click flies to her';
    const m = svg('svg', { viewBox: '0 0 140 140', 'aria-hidden': 'true' }, this.medal);
    svg('circle', { cx: 70, cy: 70, r: 67, fill: '#3d3630', stroke: '#16110d', 'stroke-width': 3 }, m);
    svg('circle', { cx: 70, cy: 70, r: 63, fill: 'none', stroke: '#6b5a48', 'stroke-width': 1.5, 'stroke-dasharray': '3 5' }, m);
    svg('circle', { cx: 70, cy: 70, r: 57, fill: 'none', stroke: '#14100c', 'stroke-width': 8 }, m);
    this.health = svg('circle', { cx: 70, cy: 70, r: 57, fill: 'none', stroke: '#7fc463', 'stroke-width': 7, 'stroke-linecap': 'round', pathLength: 100, 'stroke-dasharray': '100 100', transform: 'rotate(-90 70 70)', class: 'spirit-health' }, m);
    svg('circle', { cx: 70, cy: 70, r: 50, fill: dye, stroke: '#8a7360', 'stroke-width': 2 }, m);
    svg('circle', { cx: 70, cy: 70, r: 50, fill: 'url(#spirit-shade)' }, m);
    const defs = svg('defs', {}, m);
    const rg = svg('radialGradient', { id: 'spirit-shade', cx: '50%', cy: '35%', r: '65%' }, defs);
    svg('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': 0.18 }, rg);
    svg('stop', { offset: '1', 'stop-color': '#000000', 'stop-opacity': 0.45 }, rg);
    svg('path', { d: 'M70 21 V30 M45 27 L50 35 M95 27 L90 35 M29 45 L37 50 M111 45 L103 50 M24 68 H34 M116 68 H106 M30 92 L38 87 M110 92 L102 87', stroke: '#e3b65a', 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none' }, m);
    svg('path', { d: 'M70 33 C88 33 96 48 95 64 C94 84 82 100 70 105 C58 100 46 84 45 64 C44 48 52 33 70 33 Z', fill: '#e8dcc4', stroke: '#1a1410', 'stroke-width': 2 }, m);
    svg('path', { d: 'M53 62 Q61 54 67 63 Q60 67 53 62 Z M87 62 Q79 54 73 63 Q80 67 87 62 Z', fill: '#120e0b' }, m);
    svg('path', { d: 'M70 39 L66 47 L70 52 L74 47 Z', fill: dye }, m);
    svg('path', { d: 'M51 76 L60 74 M89 76 L80 74 M61 89 Q70 93 79 89 M56 82 L58 90 M84 82 L82 90', stroke: dye, 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }, m);
    this.backEl = el('div', 'spirit-back', this.medal);
    this.herName = el('div', 'spirit-name', medalBox);
    this.herName.textContent = 'Spiritcaller';
    let clickT: ReturnType<typeof setTimeout> | null = null;
    this.medal.addEventListener('click', (e) => {
      e.stopPropagation();
      if (clickT) return;
      this.h.her(false);
      clickT = setTimeout(() => (clickT = null), 300);
    });
    this.medal.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.h.her(true);
    });

    const well = el('div', 'spirit-well', this.spirit);
    well.dataset.tip = 'Mana: the well holds up to 200 when nothing is charging; switched-on spells share the income';
    const w = svg('svg', { viewBox: '0 0 100 124', 'aria-hidden': 'true', class: 'spirit-gourd' }, well);
    const wd = svg('defs', {}, w);
    const gourd = 'M44 20 C44 32 16 40 13 70 C10 100 27 119 50 120 C73 119 90 100 87 70 C84 40 56 32 56 20 Z';
    const clip = svg('clipPath', { id: 'spirit-gourd' }, wd);
    svg('path', { d: gourd }, clip);
    const lg = svg('linearGradient', { id: 'spirit-mana', x1: 0, y1: 0, x2: 0, y2: 1 }, wd);
    svg('stop', { offset: '0', 'stop-color': '#a8fff2' }, lg);
    svg('stop', { offset: '0.35', 'stop-color': '#4fdcc8' }, lg);
    svg('stop', { offset: '1', 'stop-color': '#0b6e68' }, lg);
    this.inflow = svg('path', { d: 'M50 0 V24', stroke: '#8ff4dc', 'stroke-width': 3, 'stroke-linecap': 'round', class: 'spirit-fall' }, w);
    svg('path', { d: gourd, fill: '#120d0a' }, w);
    this.liquid = svg('rect', { x: 0, y: 120, width: 100, height: 124, fill: 'url(#spirit-mana)', 'clip-path': 'url(#spirit-gourd)', class: 'spirit-liquid' }, w);
    svg('path', { d: 'M20 78 Q50 70 80 78 M18 96 Q50 88 82 96', stroke: '#000', 'stroke-opacity': 0.25, 'stroke-width': 1.5, fill: 'none' }, w);
    svg('path', { d: gourd, fill: 'none', stroke: '#8a6a4e', 'stroke-width': 3.5 }, w);
    svg('path', { d: 'M24 52 Q34 44 42 44', stroke: '#e8cfa6', 'stroke-opacity': 0.35, 'stroke-width': 2.5, fill: 'none', 'stroke-linecap': 'round' }, w);
    svg('path', { d: 'M40 18 H60', stroke: '#8a6a4e', 'stroke-width': 5, 'stroke-linecap': 'round' }, w);
    const txt = el('div', 'spirit-welltext', well);
    this.incomeEl = el('div', 'spirit-income', txt);
    this.fromEl = el('div', 'spirit-from', txt);
    this.storeEl = el('div', 'spirit-store', txt);
    this.spout = el('div', 'spirit-spout', this.spirit);

    // ---------------------------------------------------------------- the spell tray
    this.el = el('div', 'spell-tray');
    const n = LIVE_SPELLS.length;
    const wide = n * PITCH - 40;
    const ch = svg('svg', { viewBox: `0 0 ${wide} 80`, class: 'spell-channel', 'aria-hidden': 'true' }, this.el);
    (ch as SVGSVGElement).style.width = `${wide / 100}em`;
    svg('path', { d: `M0 22 H${wide - 20}`, class: 'spell-groove' }, ch);
    for (let k = 0; k < n; k++) svg('path', { d: `M${k * PITCH + HALF} 22 V80`, class: 'spell-groove spell-groove-drop' }, ch);
    this.mainLit = svg('path', { d: 'M0 22 H0', class: 'spell-flow' }, ch);
    const row = el('div', 'spell-row', this.el);
    LIVE_SPELLS.forEach((s, k) => {
      const drop = svg('path', { d: `M${k * PITCH + HALF} 22 V80`, class: 'spell-flow spell-drop' }, ch);
      this.tablets.push(this.tablet(s, k, row, drop));
    });
    this.card = el('div', 'spell-card', this.el);
    this.card.style.display = 'none';
    for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) {
      this.spirit.addEventListener(t, (e) => e.stopPropagation());
      this.el.addEventListener(t, (e) => e.stopPropagation());
    }
  }

  private tablet(s: number, k: number, row: HTMLElement, drop: SVGPathElement): Tablet {
    const S = SPELLS[s];
    const g = GLYPHS[S.name] ?? FALLBACK;
    const box = el('div', `spell-tablet hue-${g.hue}`, row);
    const face = el('button', 'spell-face', box);
    face.setAttribute('aria-label', `${S.name} (${KEY_LABEL[k]})`);
    const kbd = el('kbd', '', face);
    kbd.textContent = KEY_LABEL[k] ?? '';
    const ic = svg('svg', { viewBox: '0 0 72 72', class: 'spell-glyph', 'aria-hidden': 'true' }, face);
    svg('circle', { cx: 36, cy: 36, r: 31, class: 'spell-disc' }, ic);
    svg('circle', { cx: 36, cy: 36, r: 31, class: 'spell-ringbg' }, ic);
    const ring = svg('circle', { cx: 36, cy: 36, r: 31, pathLength: 100, class: 'spell-ring', transform: 'rotate(-90 36 36)' }, ic);
    const gl = svg('g', { transform: 'translate(16 16)' }, ic);
    svg('path', { d: g.d, class: 'spell-mark' }, gl);
    const name = el('div', 'spell-name', face);
    name.textContent = S.name;
    const beadRow = el('div', 'spell-beads', face);
    const beads: HTMLElement[] = [];
    for (let b = 0; b < S.max; b++) beads.push(el('i', '', beadRow));
    const share = el('div', 'spell-share', face);
    const strip = el('button', 'spell-strip', box);
    face.addEventListener('click', (e) => {
      e.stopPropagation();
      this.h.pick(s);
    });
    strip.addEventListener('click', (e) => {
      e.stopPropagation();
      this.h.toggle(s);
    });
    box.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.h.toggle(s);
    });
    box.addEventListener('pointerenter', () => this.showCard(k));
    box.addEventListener('pointerleave', () => {
      if (this.hover === k) this.showCard(-1);
    });
    return { s, el: box, face, strip, ring, beads, share, drop, charges: -1, last: '' };
  }

  private showCard(k: number): void {
    this.hover = k;
    if (k < 0) {
      this.card.style.display = 'none';
      return;
    }
    const S = SPELLS[LIVE_SPELLS[k]];
    this.card.innerHTML = '';
    const head = el('div', 'spell-card-head', this.card);
    head.textContent = S.name;
    const key = el('kbd', '', head);
    key.textContent = KEY_LABEL[k] ?? '';
    const facts = el('div', 'spell-card-facts', this.card);
    facts.innerHTML = `<span><b>${S.cost}</b> mana a charge</span><span>holds <b>${S.max}</b></span><span>range <b>${S.rangeCm / 100} m</b></span>`;
    el('div', 'spell-card-text', this.card).textContent = S.effect;
    el('div', 'spell-card-how', this.card).textContent = 'Click: aim, then click the ground. The strip or a right-click: charging on or off.';
    this.card.style.display = '';
    const t = this.tablets[k].el;
    this.card.style.left = `${t.offsetLeft + t.offsetWidth / 2}px`;
  }

  /** The live spell under a key (index into SPELL_KEYS), or -1. */
  spellAt(key: number): number {
    return LIVE_SPELLS[key] ?? -1;
  }

  /** Kept for the tools (the spell book's pages are gone: every live spell is on the tray). */
  open(_page: number): void {}
  turn(_dir: number): void {}
  show(_on: boolean): void {}

  /** Per frame: the tribe's magic, the spell being aimed (-1 none), and her state. */
  update(T: TribeMagic, aiming: number, her: HerInfo): void {
    // The medallion.
    const hk = `${her.alive}|${Math.round(her.hp * 50)}|${Math.ceil(her.backIn)}|${her.selected}`;
    if (hk !== this.lastHer) {
      this.lastHer = hk;
      this.medal.classList.toggle('gone', !her.alive);
      this.medal.classList.toggle('picked', her.selected);
      const hp = her.alive ? Math.max(0, Math.min(1, her.hp)) : 0;
      this.health.setAttribute('stroke-dasharray', `${(hp * 100).toFixed(1)} 100`);
      this.health.setAttribute('stroke', hp > 0.6 ? '#7fc463' : hp > 0.3 ? '#e0b84a' : '#d8503a');
      const secs = Math.max(0, Math.ceil(her.backIn));
      this.backEl.textContent = her.alive ? '' : her.backIn >= 0 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '';
      this.herName.textContent = her.alive ? 'Spiritcaller' : her.backIn >= 0 ? 'Returning' : 'Gone';
    }
    // Who is charging, and each one's share.
    let charging = 0;
    for (const s of LIVE_SPELLS) if (T.on[s] && T.charges[s] < SPELLS[s].max) charging++;
    const share = charging ? T.income / charging : 0;
    // The well.
    const wk = `${Math.floor(T.reserve / 1000)}|${T.income}|${T.kin}|${T.praying}|${T.dancing}|${charging}`;
    if (wk !== this.lastWell) {
      this.lastWell = wk;
      const level = Math.min(1, T.reserve / 200_000);
      // A thin glow always sits in the bottom: the income passing through.
      const fill = 0.12 + 0.88 * level;
      this.liquid.setAttribute('y', (120 - fill * 98).toFixed(1));
      this.inflow.setAttribute('stroke-width', (1.5 + Math.min(7, T.income / 1000)).toFixed(1));
      this.incomeEl.innerHTML = `+${(T.income / 1000).toFixed(1)}<em>/s</em>`;
      const from = [`${T.kin} Kin`];
      if (T.praying) from.push(`${T.praying} praying`);
      if (T.dancing) from.push(`${T.dancing} dancing`);
      this.fromEl.textContent = from.join(' · ');
      this.storeEl.textContent = charging ? `${charging} charging · ${Math.floor(T.reserve / 1000)} kept` : `well ${Math.floor(T.reserve / 1000)} / 200`;
    }
    // The channel.
    let lastOn = -1;
    LIVE_SPELLS.forEach((s, k) => {
      if (T.on[s] && T.charges[s] < SPELLS[s].max) lastOn = k;
    });
    const fk = `${lastOn}|${charging}`;
    if (fk !== this.lastFlow) {
      this.lastFlow = fk;
      this.mainLit.setAttribute('d', lastOn >= 0 ? `M0 22 H${lastOn * PITCH + HALF}` : 'M0 22 H0');
      this.spout.classList.toggle('on', lastOn >= 0);
    }
    // The tablets.
    let ready = 0;
    for (const t of this.tablets) {
      const S = SPELLS[t.s];
      const c = T.charges[t.s];
      ready += c;
      const full = c >= S.max;
      const on = T.on[t.s] || T.unlimited;
      const active = T.on[t.s] && !full;
      const pct = full ? 100 : Math.min(100, Math.floor((T.stored[t.s] / (S.cost * 1000)) * 100));
      const secs = active && share > 0 ? Math.ceil((S.cost * 1000 - T.stored[t.s]) / share) : 0;
      const key = `${c}|${pct}|${on}|${active}|${aiming === t.s}|${secs}|${charging}`;
      if (key === t.last) continue;
      t.last = key;
      t.ring.setAttribute('stroke-dasharray', `${pct} 100`);
      t.beads.forEach((b, k) => b.classList.toggle('on', k < c));
      if (t.charges >= 0 && c > t.charges) {
        const b = t.beads[c - 1];
        for (const x of [t.el, b]) {
          x.classList.remove('pop');
          void x.offsetWidth;
          x.classList.add('pop');
        }
      }
      t.charges = c;
      t.el.classList.toggle('on', on);
      t.el.classList.toggle('full', full);
      t.el.classList.toggle('lit', c > 0);
      t.el.classList.toggle('aim', aiming === t.s);
      t.drop.classList.toggle('on', active);
      t.drop.style.strokeWidth = active ? String(Math.round(14 + Math.min(26, (share / 1000) * 8))) : '';
      t.share.textContent = full ? 'Ready' : active ? `+${(share / 1000).toFixed(1)}/s · ${secs}s` : c > 0 ? `${c} ready` : 'Resting';
      t.strip.textContent = T.unlimited ? 'Unlimited' : T.on[t.s] ? (full ? 'Full' : 'Charging') : 'Switch on';
      t.strip.dataset.state = T.on[t.s] ? 'on' : 'off';
    }
    this.ready = ready;
  }
}
