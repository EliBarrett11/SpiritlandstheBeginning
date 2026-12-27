/**
 * Step 31: the Spirit console (replaces the step-12a spell bar). Two parts that live in the bottom console:
 *
 * - The spirit slot, always shown: her medallion (her mask on a disc in the tribe's colour, a health ring round it;
 *   grey with a countdown while she is gone). Click selects her, a second click or a double-click flies the camera to
 *   her (F4 does the same). Beside it the mana well: a carved gourd whose spirit liquid is the mana made,
 *   an inflow stream as thick as the income, "+X/s" and where it comes from. A spout leads into the tray's channel.
 * - The spell tray (the console's Spells tab): the live spells as carved stone tablets. A channel runs from the
 *   well's spout along the top, and a lit stream drops into every spell that is charging, as thick as its share.
 *   Each tablet: its painted glyph in a ring that fills as the next charge builds, beads for its charges (a bead pops
 *   in with a flash when a charge completes), its share ("+1.7/s · 12s"), and a strip along the bottom that switches
 *   charging on or off. Click the tablet (or its key, Q W E R T Y U) to aim; a spell with no charge that is switched
 *   off is switched on instead. Right-click a tablet also switches charging. Hovering shows the spell's card.
 *
 * Only the live spells (LIVE_SPELLS) are shown. The DOM is touched only when a shown value changes.
 *
 * Step 33 (Elliott's notes on v32): the medallion shows her live (src/render/herCam.ts draws into herCanvas); the
 * mana is a living orb of spirit light over a stone pool, growing with the mana made; the channel is gone: flowing
 * trails of magic (a 2D canvas over the console, `trails`) arc from the orb into each charging spell; the tablets
 * are stone keys that press in when switched on and breathe while charging.
 *
 * Step 34 (Elliott's notes on v33): it all moves to a stone column down the left side (the Hud's `column`): her
 * medallion at the top, the orb and its pool under it, the Spells / Build tabs, then the spell slabs two by two with a
 * carved channel between them. The mana pours from the pool down the channel and turns into each charging slab. Each
 * slab sits in a socket: switched off it stands proud of the stone; switched on it is pushed deep into it, light
 * leaking round its seams.
 */
import { natureText } from '../sim/spellNature';
import { LIVE_SPELLS, SPELLS, Spells, type TribeMagic } from '../sim/spells';

/** Step 50 (Elliott): the spells sit on the number row 1-0, a hotbar beside WASD (they were Q to P). */
// (Step 59: the 11th spell, Wasting Fever, on I; step 60: the 12th, Sea's Hunger, on O; step 61: the 13th, Stinging Swarm, on J.
// Step 159: from Mist Veil on, Shift and the number row.)
export const SPELL_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'KeyI', 'KeyO', 'KeyJ', 'Shift+Digit1', 'Shift+Digit2', 'Shift+Digit3', 'Shift+Digit4', 'Shift+Digit5', 'Shift+Digit6', 'Shift+Digit7'] as const;
/** The entry in SPELL_KEYS that a key press means. */
export const spellKey = (code: string, shift: boolean): string => (shift && /^Digit[1-7]$/.test(code) ? `Shift+${code}` : code);
const KEY_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'I', 'O', 'J', '⇧1', '⇧2', '⇧3', '⇧4', '⇧5', '⇧6', '⇧7'];
const NS = 'http://www.w3.org/2000/svg';

/** Step 135: whether the mana made now is lost (nothing charging or training). */
export const manaLost = (T: TribeMagic): boolean => !T.unlimited && T.income > 0 && !T.charging && !T.training;
/** Step 135: where the mana goes now, in a few words. */
export function manaUse(T: TribeMagic): string {
  const n = (k: number, one: string): string => `${k} ${one}${k > 1 ? 's' : ''}`;
  const spells = n(T.charging, 'spell'), lodges = n(T.training, 'lodge');
  if (T.charging && T.training) return `Half to ${spells}, half to ${lodges}`;
  if (T.charging || T.training) return `All to ${T.charging ? spells : lodges}`;
  const start = T.start >= 1000 ? `. ${Math.floor(T.start / 1000)} waiting` : '';
  return T.unlimited ? 'Unlimited' : `Wasted: charge a spell or train${start}`;
}

/** Each live spell's glyph (40 x 40, stroked) and its paint. */
const GLYPHS: Readonly<Record<string, { d: string; hue: 'spirit' | 'ember' | 'gold' }>> = {
  'Spirit Bolt': { hue: 'spirit', d: 'M3 9 Q10 3 16 11 T30 20 M3 20 Q10 14 16 22 T30 20 M3 31 Q10 25 16 33 T30 20 M30 20 H37' },
  'Sky Spear': { hue: 'spirit', d: 'M23 3 L11 22 H20 L15 37 L30 16 H21 L26 3 Z' },
  'Ember Rain': { hue: 'ember', d: 'M5 10 Q20 1 35 10 M10 16 L7 23 M19 16 L16 25 M28 16 L25 23 M12 28 L9 35 M22 29 L19 38 M31 27 L28 34' },
  'Call of Kin': { hue: 'gold', d: 'M15 15 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 M20 2 V6 M9 6 L12 9 M31 6 L28 9 M4 15 H8 M32 15 H36 M10 37 Q20 20 30 37' },
  Whirlwind: { hue: 'spirit', d: 'M5 6 H35 M8 12 H32 M11 18 H29 M14 24 H26 M16 30 H24 M19 30 Q18 36 24 37' },
  'Spirit Ward': { hue: 'spirit', d: 'M20 3 L33 8 V18 C33 27 27 33 20 36 C13 33 7 27 7 18 V8 Z M14 19 L18 23 L26 14' },
  "Sea's Hunger": { hue: 'spirit', d: 'M3 14 H37 M3 14 L10 21 L16 18 L22 24 L28 19 L37 25 M6 30 Q12 26 18 30 T30 30 T38 30 M4 36 Q10 32 16 36 T28 36 T38 36' },
  'Stinging Swarm': { hue: 'ember', d: 'M8 12 L10 13 M15 8 L17 9 M22 11 L24 12 M29 7 L31 8 M12 19 L14 20 M19 17 L21 18 M26 19 L28 20 M33 15 L35 16 M10 26 L12 27 M17 25 L19 26 M24 27 L26 28 M31 24 L33 25 M15 32 L17 33 M22 34 L24 35 M4 20 Q2 14 6 9 M36 28 Q39 33 35 37' },
  'Wasting Fever': { hue: 'gold', d: 'M6 25 Q6 19 12 19 Q13 12 20 13 Q26 8 30 15 Q36 16 35 22 Q35 27 30 27 H10 Q6 27 6 25 Z M9 33 L10 34 M16 35 L17 36 M23 33 L24 34 M30 35 L31 36' },
  'Last Gathering': { hue: 'ember', d: 'M5 27 L6 14 L9 12.6 L10.6 26 M12.6 20 L13.6 8 L17 7 L17.6 19 M22.4 19 L23 7 L26.4 8 L27.4 20 M29.4 26 L31 12.6 L34 14 L35 27 M4 29 Q20 40 36 29 M8 27.5 Q20 19 32 27.5 M20 24.4 L21.2 27.6 L24.4 28.2 L21.6 29.8 L20 33 L18.4 29.8 L15.6 28.2 L18.8 27.6 Z' },
  'Spirit Step': { hue: 'spirit', d: 'M10 21 a2.6 2.8 0 1 0 0.1 0 M6 34 L7 30 Q8 27 10 27 Q12 27 13 30 L14 34 M30 21 a2.6 2.8 0 1 0 0.1 0 M26 34 L27 30 Q28 27 30 27 Q32 27 33 30 L34 34 M10 17 Q12 6 20 6 Q28 6 29.5 16 M25.5 13 L29.6 17 L33 12.6 M3 37 Q10 34.6 17 37 M23 37 Q30 34.6 37 37' },
  'Shadow Host': { hue: 'spirit', d: 'M20 7 a3.2 3.4 0 1 0 0.1 0 M13 32 L14 19 Q15 15 20 15 Q25 15 26 19 L27 32 M9 13 a2.4 2.6 0 1 0 0.1 0 M4 32 L5 22 Q6 19 9 19 Q11 19 12 21 M31 13 a2.4 2.6 0 1 0 0.1 0 M36 32 L35 22 Q34 19 31 19 Q29 19 28 21 M2 36 Q7 33 12 36 T22 36 T32 36 T39 35 M30 10 L34 4' },
  'War Fever': { hue: 'ember', d: 'M13 34 L13 22 Q10 21 10 17 L10 12 Q10 10 12 10 Q14 10 14 12 L14 10 Q14 8 16.5 8 Q19 8 19 10 L19 9.5 Q19 7.5 21.5 7.5 Q24 7.5 24 9.5 L24 11 Q24 9.5 26 9.5 Q28.5 9.5 28.5 12 L28.5 19 Q28.5 23 26 24.5 L26 34 M10 17 Q17 14 21 17 M20 2 L20 5 M8 4 L10 7 M32 4 L30 7 M3 13 L6 14 M37 13 L34 14' },
  'Night Drake': { hue: 'ember', d: 'M3 12 Q8 4 18 5 Q13 8 13.5 12 Q19 10 25 13.5 L37 18.5 L36.5 21.5 L32 21 L31 24 L28.5 20.8 L26.5 23.5 L24.5 20.8 Q21 22 22 24.5 L27 25.5 L28 23.8 L29.5 26.2 L33 27 L31 30 L21 30.5 Q15 30 13 25 Q8 27 6 37 M13.5 12 Q8 13 3 19 Q8 18 10.5 19 M20.5 15.5 L25 17.5 M18 30 Q16 33 17 37' },
  'Trance Song': { hue: 'spirit', d: 'M14 15 a6 6.5 0 1 0 12 0 a6 6.5 0 1 0 -12 0 M9 36 Q10 25 20 25 Q30 25 31 36 M17 14.5 Q18 13 19 14.5 M21 14.5 Q22 13 23 14.5 M8 14 Q9 5 20 5 Q33 5 33 15 Q33 23 22 22.5 M4 17 Q5 24 13 26 M36 9 Q39 17 35 25' },
  'Mist Veil': { hue: 'spirit', d: 'M16 10 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0 M12 22 Q13 16 20 16 Q27 16 28 22 M3 23 Q8 19 13 23 T23 23 T33 23 T38 22 M6 29 Q12 25 18 29 T29 29 T35 28 M3 35 Q9 31 15 35 T27 35 T37 34' },
  'Fire Mountain': { hue: 'ember', d: 'M3 36 L15 17 L19 20 L23 17 L37 36 Z M16 15 Q13 9 17 6 M23 15 Q26 9 23 3 M19 12 Q21 9 19 6' },
};
const FALLBACK = { hue: 'spirit' as const, d: 'M20 6 a14 14 0 1 0 0.01 0' };

/** Step 62: a spell's glyph path (40 x 40) by its name (the Watcher Heads' signs draw it too). */
export function spellGlyph(name: string): string {
  return (GLYPHS[name] ?? FALLBACK).d;
}

/** A soft round glow (drawn once), stamped along the trails and in the orb. */
function glowSprite(rgb: string, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  r.addColorStop(0, `rgba(${rgb},1)`);
  r.addColorStop(0.25, `rgba(${rgb},0.55)`);
  r.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, size, size);
  return c;
}

interface Mote { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }
interface Trail { s: number; k: number; p: number[]; phase: number; width: number; on: number; f: number }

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
  readonly pace: HTMLElement;
  share: HTMLElement;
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
  /** The spirit slot (medallion and mana orb): the console's second slot. */
  readonly spirit: HTMLElement;
  /** The spell tray (the tablets): the console's Spells tab. */
  readonly el: HTMLElement;
  /** The hover card (sits above the tray). */
  readonly card: HTMLElement;
  /** Step 33: the medallion's live picture of her (HerCam draws into it). */
  readonly herCanvas: HTMLCanvasElement;
  /** Step 33: the magic trails, a canvas laid over the whole console (the Hud places it). */
  readonly trails: HTMLCanvasElement;
  /** Ready charges over all live spells (the Spells tab's badge). */
  ready = 0;
  private readonly tablets: Tablet[] = [];
  private readonly orb: HTMLCanvasElement;
  private readonly orbCtx: CanvasRenderingContext2D;
  private readonly trailCtx: CanvasRenderingContext2D;
  private readonly incomeEl: HTMLElement;
  private readonly fromEl: HTMLElement;
  private readonly storeEl: HTMLElement;
  private readonly medal: HTMLButtonElement;
  private readonly health: SVGCircleElement;
  private readonly backEl: HTMLElement;
  private readonly herName: HTMLElement;
  private readonly glow = glowSprite('143,244,220');
  private readonly glowHot = glowSprite('230,255,252', 24);
  private readonly glowGold = glowSprite('242,196,107');
  private lastWell = '';
  private lastHer = '';
  private hover = -1;
  /** Step 158: how fast each spell charges under the sky over her (per cent). */
  private rate: readonly number[] = [];
  // The orb's state (smoothed), the motes rising from the pool, the trails and their geometry.
  private level = 0;
  private income = 0;
  private t = 0;
  private lastNow = 0;
  private readonly motes: Mote[] = [];
  private readonly bursts: Mote[] = [];
  private readonly trailList: Trail[] = [];
  private geomAt = 0;
  private orbAt = { x: 0, y: 0, r: 0, pool: 0 };
  private readonly still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly h: SpellBarHandlers, dye: string) {
    // ---------------------------------------------------------------- the spirit slot
    this.spirit = el('div', 'spirit-slot');
    // Step 33: the stone the tablets and tabs are carved from (public/ui/stone.jpg, from the T1 rock art).
    document.documentElement.style.setProperty('--ui-stone', 'url(ui/stone.jpg)');
    const medalBox = el('div', 'spirit-medalbox', this.spirit);
    this.medal = el('button', 'spirit-medal', medalBox);
    this.medal.setAttribute('aria-label', 'Your Spiritcaller: click to select her (F4), again or double-click to fly to her');
    this.medal.dataset.tip = 'Your Spiritcaller (F4): click selects her, click again or double-click flies to her';
    const m = svg('svg', { viewBox: '0 0 140 140', 'aria-hidden': 'true' }, this.medal);
    const defs = svg('defs', {}, m);
    const rg = svg('radialGradient', { id: 'spirit-shade', cx: '50%', cy: '35%', r: '65%' }, defs);
    svg('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': 0.18 }, rg);
    svg('stop', { offset: '1', 'stop-color': '#000000', 'stop-opacity': 0.45 }, rg);
    const stone = svg('radialGradient', { id: 'spirit-rim', cx: '45%', cy: '35%', r: '70%' }, defs);
    svg('stop', { offset: '0.7', 'stop-color': '#6b625a' }, stone);
    svg('stop', { offset: '0.9', 'stop-color': '#3a332d' }, stone);
    svg('stop', { offset: '1', 'stop-color': '#1a1511' }, stone);
    svg('circle', { cx: 70, cy: 70, r: 68, fill: 'url(#spirit-rim)', stroke: '#0e0a08', 'stroke-width': 2 }, m);
    // Carved notches round the rim.
    let notches = '';
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, c = Math.cos(a), s2 = Math.sin(a);
      notches += `M${(70 + c * 61).toFixed(1)} ${(70 + s2 * 61).toFixed(1)} L${(70 + c * 66).toFixed(1)} ${(70 + s2 * 66).toFixed(1)} `;
    }
    svg('path', { d: notches, stroke: '#16110d', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.7 }, m);
    svg('circle', { cx: 70, cy: 70, r: 56, fill: 'none', stroke: '#100c09', 'stroke-width': 8 }, m);
    this.health = svg('circle', { cx: 70, cy: 70, r: 56, fill: 'none', stroke: '#7fc463', 'stroke-width': 6, 'stroke-linecap': 'round', pathLength: 100, 'stroke-dasharray': '100 100', transform: 'rotate(-90 70 70)', class: 'spirit-health' }, m);
    svg('circle', { cx: 70, cy: 70, r: 50, fill: dye, stroke: '#8a7360', 'stroke-width': 2 }, m);
    svg('circle', { cx: 70, cy: 70, r: 50, fill: 'url(#spirit-shade)' }, m);
    const mask = svg('g', { class: 'spirit-mask' }, m);
    svg('path', { d: 'M70 21 V30 M45 27 L50 35 M95 27 L90 35 M29 45 L37 50 M111 45 L103 50 M24 68 H34 M116 68 H106 M30 92 L38 87 M110 92 L102 87', stroke: '#e3b65a', 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none' }, mask);
    svg('path', { d: 'M70 33 C88 33 96 48 95 64 C94 84 82 100 70 105 C58 100 46 84 45 64 C44 48 52 33 70 33 Z', fill: '#e8dcc4', stroke: '#1a1410', 'stroke-width': 2 }, mask);
    svg('path', { d: 'M53 62 Q61 54 67 63 Q60 67 53 62 Z M87 62 Q79 54 73 63 Q80 67 87 62 Z', fill: '#120e0b' }, mask);
    svg('path', { d: 'M70 39 L66 47 L70 52 L74 47 Z', fill: dye }, mask);
    svg('path', { d: 'M51 76 L60 74 M89 76 L80 74 M61 89 Q70 93 79 89 M56 82 L58 90 M84 82 L82 90', stroke: dye, 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }, mask);
    this.herCanvas = el('canvas', 'spirit-live', this.medal);
    el('div', 'spirit-glass', this.medal);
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
    well.dataset.tip = 'Mana your people make a minute: most from Kin working or resting in Huts. Half goes to the spells charging and half to the lodges training; with neither it goes to waste';
    this.incomeEl = el('div', 'spirit-income', well);
    this.orb = el('canvas', 'spirit-orb', well);
    this.orbCtx = this.orb.getContext('2d') as CanvasRenderingContext2D;
    const txt = el('div', 'spirit-welltext', well);
    this.fromEl = el('div', 'spirit-from', txt);
    this.storeEl = el('div', 'spirit-store', txt);

    // ---------------------------------------------------------------- the spell tray
    this.el = el('div', 'spell-tray');
    const row = el('div', 'spell-row', this.el);
    LIVE_SPELLS.forEach((s, k) => this.tablets.push(this.tablet(s, k, row)));
    this.card = el('div', 'spell-card', this.el);
    this.card.style.display = 'none';
    this.trails = document.createElement('canvas');
    this.trails.className = 'spell-trails';
    this.trailCtx = this.trails.getContext('2d') as CanvasRenderingContext2D;
    for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) {
      this.spirit.addEventListener(t, (e) => e.stopPropagation());
      this.el.addEventListener(t, (e) => e.stopPropagation());
    }
  }

  private tablet(s: number, k: number, row: HTMLElement): Tablet {
    const S = SPELLS[s];
    const g = GLYPHS[S.name] ?? FALLBACK;
    const box = el('div', `spell-tablet hue-${g.hue}`, row);
    const slab = el('div', 'spell-slab', box);
    const face = el('button', 'spell-face', slab);
    face.setAttribute('aria-label', `${S.name} (${KEY_LABEL[k]})`);
    const kbd = el('kbd', '', face);
    kbd.textContent = KEY_LABEL[k] ?? '';
    const ic = svg('svg', { viewBox: '0 0 72 72', class: 'spell-glyph', 'aria-hidden': 'true' }, face);
    svg('circle', { cx: 36, cy: 36, r: 31, class: 'spell-disc' }, ic);
    svg('circle', { cx: 36, cy: 36, r: 31, class: 'spell-ringbg' }, ic);
    const ring = svg('circle', { cx: 36, cy: 36, r: 31, pathLength: 100, class: 'spell-ring', transform: 'rotate(-90 36 36)' }, ic);
    const gl = svg('g', { transform: 'translate(16 16)' }, ic);
    svg('path', { d: g.d, class: 'spell-mark spell-mark-cut' }, gl);
    svg('path', { d: g.d, class: 'spell-mark' }, gl);
    const name = el('div', 'spell-name', face);
    name.textContent = S.name;
    const beadRow = el('div', 'spell-beads', face);
    const beads: HTMLElement[] = [];
    for (let b = 0; b < S.max; b++) beads.push(el('i', '', beadRow));
    // Step 158: what the sky does to its charging now (+50%, -33%).
    const pace = el('b', 'spell-pace', face);
    const share = el('div', 'spell-share', face);
    const strip = el('button', 'spell-strip', slab);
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
    return { s, el: box, face, strip, ring, beads, pace, share, charges: -1, last: '' };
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
    // Step 158: the land and the sky that help it (and, when they do now, that they do).
    const words = natureText(LIVE_SPELLS[k]);
    if (words) el('div', 'spell-card-nature', this.card).textContent = words;
    const pace = this.rate[LIVE_SPELLS[k]] ?? 100;
    if (pace !== 100) el('div', `spell-card-now${pace < 100 ? ' slow' : ''}`, this.card).textContent = pace > 100 ? 'Charging 50% faster now.' : 'Charging a third slower now.';
    el('div', 'spell-card-how', this.card).textContent = 'Click: aim, then click the ground. The strip or a right-click: charging on or off.';
    this.card.style.display = '';
    // Step 34: beside the column, level with the slab.
    const t = this.tablets[k].el;
    this.card.style.top = `${Math.max(0, t.offsetTop - 8)}px`;
  }

  /** The live spell under a key (index into SPELL_KEYS), or -1. */
  spellAt(key: number): number {
    return LIVE_SPELLS[key] ?? -1;
  }

  /** Kept for the tools (the spell book's pages are gone: every live spell is on the tray). */
  open(_page: number): void {}
  turn(_dir: number): void {}
  show(_on: boolean): void {}

  /** Step 33: the live picture is ready (else her painted mask shows). */
  setLive(on: boolean): void {
    if (this.medal.classList.contains('live') !== on) this.medal.classList.toggle('live', on);
  }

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
    // Each charging spell's share (milli-mana a minute; step 135: half the mana goes to lodges training).
    const each = Spells.shares(T).spell;
    if (T.rate !== this.rate) {
      this.rate = T.rate;
      if (this.hover >= 0) this.showCard(this.hover);
    }
    // The orb's words.
    const f = T.from;
    const wk = `${T.income}|${f.working}|${f.resting}|${f.idle}|${f.warMoving + f.warIdle}|${T.charging}|${T.training}|${T.start}`;
    if (wk !== this.lastWell) {
      this.lastWell = wk;
      this.incomeEl.innerHTML = `+${Math.round(T.income / 1000)}<em>/min</em>`;
      const from: string[] = [];
      if (f.working) from.push(`${f.working} working`);
      if (f.resting) from.push(`${f.resting} resting`);
      if (f.idle) from.push(`${f.idle} idle`);
      if (f.warMoving + f.warIdle) from.push(`${f.warMoving + f.warIdle} warriors`);
      this.fromEl.textContent = from.join(' · ');
      this.storeEl.textContent = manaUse(T);
      this.storeEl.classList.toggle('lost', manaLost(T));
    }
    // The tablets.
    let ready = 0;
    for (const t of this.tablets) {
      const S = SPELLS[t.s];
      const pace = T.rate[t.s], share = (each * pace) / 100;
      const c = T.charges[t.s];
      ready += c;
      const full = c >= S.max;
      const on = T.on[t.s] || T.unlimited;
      const active = T.on[t.s] && !full;
      const pct = full ? 100 : Math.min(100, Math.floor((T.stored[t.s] / (S.cost * 1000)) * 100));
      const secs = active && share > 0 ? Math.ceil(((S.cost * 1000 - T.stored[t.s]) * 60) / share) : 0;
      const key = `${c}|${pct}|${on}|${active}|${aiming === t.s}|${secs}|${Math.round(share / 1000)}|${pace}`;
      const tr = this.trailFor(t, active, share);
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
        if (tr && tr.p.length) this.burst(tr.p[6], tr.p[7], full);
      }
      t.charges = c;
      t.el.classList.toggle('on', on);
      t.el.classList.toggle('active', active);
      t.el.classList.toggle('full', full);
      t.el.classList.toggle('lit', c > 0);
      t.pace.textContent = pace === 100 ? '' : pace > 100 ? `+${pace - 100}%` : `−${100 - pace}%`;
      t.el.classList.toggle('blessed', pace > 100);
      t.el.classList.toggle('hindered', pace < 100);
      t.el.classList.toggle('aim', aiming === t.s);
      t.share.textContent = full ? 'Ready' : active ? `+${Math.round(share / 1000)}/min · ${secs < 100 ? `${secs}s` : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}` : c > 0 ? `${c} ready` : 'Resting';
      t.strip.textContent = T.unlimited ? 'Unlimited' : T.on[t.s] ? (full ? 'Full' : 'Charging') : 'Switch on';
      t.strip.dataset.state = T.on[t.s] ? 'on' : 'off';
    }
    this.ready = ready;
    // The living parts: the orb and the trails (every frame).
    const now = performance.now();
    const dt = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0.016;
    this.lastNow = now;
    this.t += this.still ? 0 : dt;
    const target = Math.min(1, T.income / 1_500_000);
    this.level += (target - this.level) * Math.min(1, dt * 2);
    this.income += (T.income / 240_000 - this.income) * Math.min(1, dt * 2);
    this.drawOrb(dt);
    this.drawTrails(dt);
  }

  /** The trail into a tablet (made the first time it charges); its strength eases in and out. */
  private trailFor(t: Tablet, active: boolean, share: number): Trail | null {
    let tr = this.trailList.find((x) => x.s === t.s);
    if (!tr) {
      if (!active) return null;
      tr = { s: t.s, k: this.tablets.indexOf(t), p: [], phase: Math.random(), width: 0, on: 0, f: 0 };
      this.trailList.push(tr);
      this.geomAt = 0;
    }
    tr.width = active ? 1 + Math.min(3, share / 240_000) : tr.width;
    tr.on = active ? 1 : 0;
    return tr;
  }

  /** Sparks where a charge lands. */
  private burst(x: number, y: number, gold: boolean): void {
    for (let k = 0; k < 18; k++) {
      const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 70;
      this.bursts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0, max: 0.5 + Math.random() * 0.4, size: gold ? -1 : 1 });
    }
  }

  /** The canvases whose size is up to date, and the pixel ratio it was worked out for (0: has to be looked at again). */
  private readonly sized = new Map<Element, number>();
  private readonly resized = new ResizeObserver((list) => { for (const e of list) this.sized.set(e.target, 0); });

  private sizeCanvas(c: HTMLCanvasElement): number {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // (Asking the page for a size makes it work out its whole layout there and then: only after one has changed.)
    const known = this.sized.get(c);
    if (known === undefined) this.resized.observe(c);
    else if (known === dpr) return dpr;
    this.sized.set(c, dpr);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (w > 0 && h > 0 && (c.width !== w || c.height !== h)) {
      c.width = w;
      c.height = h;
      this.geomAt = 0;
    }
    return dpr;
  }

  /** A living orb of spirit light over a stone pool; it grows with the mana gathered and churns with the income. */
  private drawOrb(dt: number): void {
    const c = this.orb, g = this.orbCtx;
    const dpr = this.sizeCanvas(c);
    const W = c.width, H = c.height;
    if (!W || !H) return;
    const t = this.t;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.42;
    const base = Math.min(W, H * 0.8);
    const r = base * (0.25 + 0.15 * this.level) * (1 + 0.035 * Math.sin(t * 2.1));
    this.orbAt = { x: cx / dpr, y: cy / dpr, r: r / dpr, pool: this.orbAt.pool };
    // The pool: a carved stone basin, its water lit from the orb above.
    const py = H * 0.86, prx = Math.min(W * 0.44, base * 0.62), pry = H * 0.085;
    this.orbAt.pool = py / dpr;
    g.fillStyle = '#1b1612';
    g.beginPath();
    g.ellipse(cx, py + pry * 0.35, prx * 1.06, pry * 1.5, 0, 0, Math.PI * 2);
    g.fill();
    const pg = g.createRadialGradient(cx, py, 0, cx, py, prx);
    pg.addColorStop(0, `rgba(170,255,245,${0.55 + 0.3 * this.level})`);
    pg.addColorStop(0.45, 'rgba(40,170,160,0.75)');
    pg.addColorStop(1, 'rgba(6,40,40,0.95)');
    g.fillStyle = pg;
    g.beginPath();
    g.ellipse(cx, py, prx, pry, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#5a4f45';
    g.lineWidth = 2 * dpr;
    g.stroke();
    // Ripples on the pool.
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 2; k++) {
      const f = (t * 0.5 + k * 0.5) % 1;
      g.strokeStyle = `rgba(160,255,240,${0.35 * (1 - f)})`;
      g.lineWidth = dpr;
      g.beginPath();
      g.ellipse(cx, py, prx * (0.15 + 0.8 * f), pry * (0.15 + 0.8 * f), 0, 0, Math.PI * 2);
      g.stroke();
    }
    // The column of light from pool to orb.
    const col = g.createLinearGradient(0, cy, 0, py);
    col.addColorStop(0, 'rgba(143,244,220,0.5)');
    col.addColorStop(1, 'rgba(143,244,220,0.05)');
    g.fillStyle = col;
    const cw = r * (0.25 + 0.1 * Math.sin(t * 3));
    g.fillRect(cx - cw / 2, cy, cw, py - cy);
    // Motes rising from the pool into the orb (more with more income).
    const want = Math.min(40, 6 + this.income * 2.5);
    if (!this.still && this.motes.length < want && Math.random() < dt * (4 + this.income * 1.5))
      this.motes.push({ x: cx + (Math.random() - 0.5) * prx * 1.4, y: py, vx: 0, vy: -(18 + Math.random() * 22) * dpr, life: 0, max: 1.6 + Math.random(), size: (0.8 + Math.random() * 1.2) * dpr });
    for (let k = this.motes.length - 1; k >= 0; k--) {
      const mo = this.motes[k];
      mo.life += dt;
      mo.x += (cx - mo.x) * Math.min(1, dt * 1.2);
      mo.y += mo.vy * dt;
      if (mo.life > mo.max || mo.y < cy) {
        this.motes.splice(k, 1);
        continue;
      }
      const a = Math.sin((mo.life / mo.max) * Math.PI);
      g.globalAlpha = a;
      const s = mo.size * 5;
      g.drawImage(this.glow, mo.x - s / 2, mo.y - s / 2, s, s);
    }
    g.globalAlpha = 1;
    // The halo.
    const halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2.3);
    halo.addColorStop(0, `rgba(79,220,200,${0.35 + 0.15 * this.level})`);
    halo.addColorStop(1, 'rgba(79,220,200,0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(cx, cy, r * 2.3, 0, Math.PI * 2);
    g.fill();
    // The orb's body.
    g.globalCompositeOperation = 'source-over';
    const body = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r);
    body.addColorStop(0, '#f2fffd');
    body.addColorStop(0.3, '#7ff0dd');
    body.addColorStop(0.75, '#138a80');
    body.addColorStop(1, '#063c3a');
    g.fillStyle = body;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    // Swirls of spirit inside it, turning both ways, faster with more income.
    g.save();
    g.beginPath();
    g.arc(cx, cy, r * 0.97, 0, Math.PI * 2);
    g.clip();
    g.globalCompositeOperation = 'lighter';
    const spin = 0.5 + this.income * 0.06;
    for (let k = 0; k < 5; k++) {
      const a = t * spin * (0.7 + k * 0.23) * (k % 2 ? -1 : 1) + k * 1.3;
      g.strokeStyle = `rgba(210,255,250,${0.16 + 0.05 * (k % 3)})`;
      g.lineWidth = r * (0.07 + 0.02 * (k % 2));
      g.beginPath();
      g.ellipse(cx, cy, r * (0.85 - k * 0.08), r * (0.32 + 0.05 * k), a, a * 0.3, a * 0.3 + 2.2);
      g.stroke();
    }
    const core = r * (0.55 + 0.1 * Math.sin(t * 3.3));
    g.globalAlpha = 0.8;
    g.drawImage(this.glowHot, cx - core, cy - core, core * 2, core * 2);
    g.globalAlpha = 1;
    g.restore();
    // The rim's glint.
    g.strokeStyle = 'rgba(220,255,250,0.55)';
    g.lineWidth = Math.max(1, dpr);
    g.beginPath();
    g.arc(cx, cy, r, Math.PI * 1.1, Math.PI * 1.6);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  }

  /**
   * Each trail's curve (canvas pixels), step 34: out of the pool under the orb, straight down the channel between
   * the slabs, then turning into the inner edge of the slab it feeds (into the top of a slab that sits on the channel).
   */
  private layoutTrails(dpr: number): void {
    const box = this.trails.getBoundingClientRect();
    const ob = this.orb.getBoundingClientRect();
    if (!ob.width) {
      for (const tr of this.trailList) tr.p = [];
      return;
    }
    const cx = (ob.left - box.left + ob.width / 2) * dpr, sy = (ob.top - box.top + this.orbAt.pool) * dpr;
    for (const tr of this.trailList) {
      const tb = this.tablets[tr.k].el.getBoundingClientRect();
      if (!tb.width) {
        tr.p = [];
        continue;
      }
      const tcx = (tb.left - box.left + tb.width / 2) * dpr;
      if (Math.abs(tcx - cx) < 6 * dpr) {
        const ey = (tb.top - box.top + 2) * dpr;
        tr.p = [cx, sy, cx, sy + (ey - sy) * 0.4, cx, sy + (ey - sy) * 0.75, cx, ey];
        continue;
      }
      const ex = ((tcx < cx ? tb.right - 6 : tb.left + 6) - box.left) * dpr, ey = (tb.top - box.top + tb.height * 0.34) * dpr;
      tr.p = [cx, sy, cx, sy + (ey - sy) * 0.55, cx, ey, ex, ey];
    }
  }

  /** Flowing trails of spirit from the orb into every charging spell, with sparks that drift off them. */
  private drawTrails(dt: number): void {
    const c = this.trails, g = this.trailCtx;
    const dpr = this.sizeCanvas(c);
    const W = c.width, H = c.height;
    if (!W || !H) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    if (--this.geomAt <= 0) {
      this.layoutTrails(dpr);
      this.geomAt = 20;
    }
    g.globalCompositeOperation = 'lighter';
    const t = this.t;
    const pt = (p: number[], u: number, out: number[]): number[] => {
      const v = 1 - u;
      const a = v * v * v, b = 3 * v * v * u, cc = 3 * v * u * u, d = u * u * u;
      out[0] = a * p[0] + b * p[2] + cc * p[4] + d * p[6];
      out[1] = a * p[1] + b * p[3] + cc * p[5] + d * p[7];
      // The tangent, for the wobble sideways.
      const tx = 3 * v * v * (p[2] - p[0]) + 6 * v * u * (p[4] - p[2]) + 3 * u * u * (p[6] - p[4]);
      const ty = 3 * v * v * (p[3] - p[1]) + 6 * v * u * (p[5] - p[3]) + 3 * u * u * (p[7] - p[5]);
      const l = Math.hypot(tx, ty) || 1;
      out[2] = -ty / l;
      out[3] = tx / l;
      return out;
    };
    const q = [0, 0, 0, 0];
    for (const tr of this.trailList) {
      if (!tr.p.length) continue;
      // Fade in and out.
      tr.f += (tr.on - tr.f) * Math.min(1, dt * 3);
      const f = tr.f;
      if (f < 0.02) continue;
      tr.phase = (tr.phase + dt * (0.32 + 0.05 * tr.width)) % 1;
      const p = tr.p;
      // Two twisting strands of light round the curve, breathing.
      for (let strand = 0; strand < 2; strand++) {
        g.beginPath();
        for (let i = 0; i <= 40; i++) {
          const u = i / 40;
          pt(p, u, q);
          const w = Math.sin(u * 14 - t * 5 + strand * Math.PI) * (2 + 2.5 * Math.sin(u * Math.PI)) * dpr;
          const x = q[0] + q[2] * w, y = q[1] + q[3] * w;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.strokeStyle = `rgba(143,244,220,${(0.38 + 0.1 * Math.sin(t * 2 + strand)) * f})`;
        g.lineWidth = (1 + tr.width * 0.5) * dpr;
        g.stroke();
      }
      // A soft wide glow under them.
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7]);
      g.strokeStyle = `rgba(79,220,200,${0.2 * f})`;
      g.lineWidth = (6 + tr.width * 2) * dpr;
      g.stroke();
      // Pulses of mana travelling along it, each with a tail.
      const n = 5 + Math.round(tr.width * 2);
      for (let k = 0; k < n; k++) {
        const u0 = (tr.phase + k / n) % 1;
        for (let tail = 0; tail < 5; tail++) {
          const u = u0 - tail * 0.012;
          if (u < 0) continue;
          pt(p, u, q);
          const w = Math.sin(u * 14 - t * 5 + k) * 2.5 * dpr;
          const s = (tail ? 7 - tail : 10) * dpr * (0.8 + tr.width * 0.15);
          g.globalAlpha = f * (tail ? 0.5 - tail * 0.09 : 1) * Math.min(1, u * 8, (1 - u) * 8 + 0.3);
          g.drawImage(tail ? this.glow : this.glowHot, q[0] + q[2] * w - s / 2, q[1] + q[3] * w - s / 2, s, s);
        }
      }
      // Sparks drifting off it now and then.
      if (!this.still && Math.random() < dt * 6 * f) {
        pt(p, Math.random(), q);
        this.bursts.push({ x: q[0], y: q[1], vx: q[2] * 12 * (Math.random() - 0.5), vy: -8 - Math.random() * 10, life: 0, max: 0.7, size: 0.5 });
      }
      // Where it lands: a soft splash of light on the tablet's top.
      const pulse = 0.6 + 0.4 * Math.sin(t * 4 + tr.k);
      const s = 26 * dpr * pulse;
      g.globalAlpha = 0.55 * f;
      g.drawImage(this.glow, p[6] - s / 2, p[7] - s / 2, s, s);
      g.globalAlpha = 1;
    }
    // Sparks (and charge bursts: gold for a spell now full).
    for (let k = this.bursts.length - 1; k >= 0; k--) {
      const b = this.bursts[k];
      b.life += dt;
      if (b.life > b.max) {
        this.bursts.splice(k, 1);
        continue;
      }
      b.x += b.vx * dt * dpr;
      b.y += b.vy * dt * dpr;
      b.vy += 60 * dt;
      const a = 1 - b.life / b.max;
      const s = (b.size < 0 ? 9 : b.size * 9) * dpr;
      g.globalAlpha = a;
      g.drawImage(b.size < 0 ? this.glowGold : this.glow, b.x - s / 2, b.y - s / 2, s, s);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
}
