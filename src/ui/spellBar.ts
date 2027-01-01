/**
 * The spells' part of the left panel (Elliott approved the look on 2026-12-27; she herself stands among the unit
 * banners, banners.ts): the living orb of spirit light and the mana made a minute, with where it goes: the one place mana is shown.
 * Below, every live spell as a carved stone in the order of what it costs, so all are seen at once. Its glyph is cut
 * into the stone: spirit light rises in the cut as the next charge builds, gold when no more fit; beads for the charges
 * ready; a stone that charges is pressed in. Click (or its key: 1 to 0, then Shift + 1 to 0) aims it, or switches its
 * charging on when it has none; the small flame in its corner, or a right-click, switches charging on and off.
 * The DOM is touched only when a shown value changes.
 */
import { glossHtml, named } from './names';
import { natureText } from '../sim/spellNature';
import { isGreat, LIVE_SPELLS, MANA, SPELLS, Spells, type TribeMagic } from '../sim/spells';
import { ic, ICON_MANA, ICON_PRAY } from './icons';
import { sideCard } from './sideCard';

/** Step 194: the spells as the panel lists them: by mana, the cheapest first. */
export const SPELL_ORDER: readonly number[] = [...LIVE_SPELLS].sort((a, b) => SPELLS[a].cost - SPELLS[b].cost || LIVE_SPELLS.indexOf(a) - LIVE_SPELLS.indexOf(b));
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
/** Their keys: the number row (step 50), then Shift and the number row. */
export const SPELL_KEYS: readonly string[] = [...DIGITS.map((d) => `Digit${d}`), ...DIGITS.map((d) => `Shift+Digit${d}`)];
/** The entry in SPELL_KEYS that a key press means. */
export const spellKey = (code: string, shift: boolean): string => (shift && /^Digit\d$/.test(code) ? `Shift+${code}` : code);
const KEY_LABEL = [...DIGITS, ...DIGITS.map((d) => `⇧${d}`)];

/** Step 208: the mana a minute that nothing can take now, when it is a tenth or more of what is made (in tens, 0 none). */
export const spare = (T: TribeMagic): number => (T.lost * 6000 >= T.income ? Math.floor((T.lost * 600) / 10_000) * 10 : 0);
/** Step 135: whether mana made now is lost. */
export const manaLost = (T: TribeMagic): boolean => !T.unlimited && T.income > 0 && ((!T.charging && !T.training) || spare(T) > 0);
/** Step 278: `wait` seconds until the great spells charge: whether one is switched on and nothing else takes mana. */
const held = (T: TribeMagic, wait: number): boolean => wait > 0 && !T.unlimited && !T.charging && !T.training && T.on.some((on, s) => on && isGreat(s) && T.charges[s] < SPELLS[s].max);
/** Step 135: where the mana goes now, in a few words. */
export function manaUse(T: TribeMagic, wait = 0): string {
  const n = (k: number, one: string): string => `${k} ${one}${k > 1 ? 's' : ''}`;
  const spells = n(T.charging, 'spell'), lodges = n(T.training, 'lodge');
  // Step 208: what is on takes no more than its top speed.
  if (!T.unlimited && (T.charging || T.training) && spare(T) > 0) return `${spare(T)} lost: charge more`;
  if (T.charging && T.training) return `To ${spells} and ${lodges}`;
  if (T.charging || T.training) return `All to ${T.charging ? spells : lodges}`;
  if (held(T, wait)) return `Wasted: big spells charge in ${mins(wait)}`;
  const start = T.start >= 1000 ? `. ${Math.floor(T.start / 1000)} waiting` : '';
  return T.unlimited ? 'Unlimited' : `Wasted: charge a spell or train${start}`;
}

/** Step 194: who makes the mana (on hover). */
function manaTip(T: TribeMagic): string {
  // Step 208: each one's share of the tribe's spirit is its share of the mana that spirit makes.
  const f = T.from, out: string[] = [], all = Spells.spirit(f), springs = (f.springs ?? 0) * MANA.springMilli, mana = Spells.income(f) - f.caller * MANA.callerMilli - springs;
  const part = (points: number, what: string): void => {
    const m = all ? Math.round((mana * points) / all / 1000) : 0;
    if (m) out.push(`${m} from ${what}`);
  };
  if (f.caller) out.push(`${MANA.callerMilli / 1000} from your Spiritcaller`);
  if (springs) out.push(`${springs / 1000} from ${f.springs === 1 ? 'a Spirit Spring' : `${f.springs} Spirit Springs`}`);
  part(MANA.pray * f.praying, `${f.praying} Kin at prayer`);
  part(MANA.busy * (f.working + f.resting) + (MANA.busy / 2) * f.homeless + MANA.idle * f.idle, `the daily life of ${f.working + f.resting + f.homeless + f.idle} Kin`);
  part(f.light, 'the light of your homes');
  part(MANA.warMove * f.warMoving + MANA.idle * f.warIdle, `${f.warMoving + f.warIdle} warriors`);
  return `Mana a minute: ${out.join(', ') || 'none'}. ${prayTip(T)}`;
}

/** Step 208: what one more Kin at prayer (from daily life) would add a minute, in words. */
export function prayTip(T: TribeMagic): string {
  const f = T.from, more = Math.round((Spells.income({ ...f, praying: f.praying + 1, working: Math.max(0, f.working - 1) }) - Spells.income(f)) / 1000);
  return `Kin pray at your Spirit Circle by themselves. Right-click it with more and they stay: one more would add about ${more} a minute.`;
}

/** Each live spell's glyph (40 x 40, stroked) and its paint. */
export const GLYPHS: Readonly<Record<string, { d: string; hue: 'spirit' | 'ember' | 'gold' }>> = {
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
  // Step 259: the hills pressed down to one flat shelf; a causeway climbing from the waves to high land; the ground split in two.
  'Level Ground': { hue: 'gold', d: 'M3 20 L8 13 L12 20 H28 L32 13 L37 20 M20 3 V13 M16 9.5 L20 13.5 L24 9.5 M3 27 H37 M8 33 H32' },
  'Rising Path': { hue: 'spirit', d: 'M3 28 L25 9 H37 M13 28 L28 16 H37 M3 28 H13 M31 16 V27 M37 16 V27 M8 14 L15 8 M9.6 7.4 L15.4 7.6 L15 13.4 M3 35 Q8 31 13 35 T23 35 T33 35 T38 34' },
  Earthshake: { hue: 'ember', d: 'M3 14 H15 L19 20 L14 26 L19 37 M37 14 H23 L27 20 L22 26 L26 37 M8 9 L6 4 M20 9 V3 M32 9 L34 4 M3 21 H10 M30 21 H37 M4 28 H9 M31 28 H36' },
  'Fire Mountain': { hue: 'ember', d: 'M3 36 L15 17 L19 20 L23 17 L37 36 Z M16 15 Q13 9 17 6 M23 15 Q26 9 23 3 M19 12 Q21 9 19 6' },
};
const FALLBACK = { hue: 'spirit' as const, d: 'M20 6 a14 14 0 1 0 0.01 0' };

/** Step 62: a spell's glyph path (40 x 40) by its name (the Watcher Heads' signs draw it too). */
export function spellGlyph(name: string): string {
  return (GLYPHS[name] ?? FALLBACK).d;
}

/** A soft round glow (drawn once), stamped in the orb. */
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

export interface SpellBarHandlers {
  /** A stone clicked (or its key): aim it. */
  pick(spell: number): void;
  /** Charging on or off. */
  toggle(spell: number): void;
}

interface Slab { readonly s: number; readonly k: number; readonly el: HTMLElement; readonly light: SVGElement; readonly beads: HTMLElement[]; readonly pace: HTMLElement; readonly time: HTMLElement; charges: number; last: string }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.append(e);
  return e;
};
const HUES = { spirit: '#8ff4dc', gold: '#ffd27a' };
/** Minutes and seconds (4:07). */
const mins = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const clock = (s: number): string => (s < 100 ? `${s} s` : mins(s));

export class SpellBar {
  /** The mana orb. */
  readonly spirit = el('div', 'spirit-top');
  /** The spell stones. */
  readonly el = el('div', 'spell-stones');
  /** Ready charges over all live spells (the Spells tab's badge). */
  ready = 0;
  private readonly slabs: Slab[] = [];
  private readonly orb: HTMLCanvasElement;
  private readonly orbCtx: CanvasRenderingContext2D;
  private readonly incomeEl: HTMLElement;
  private readonly useEl: HTMLElement;
  private readonly glowHot = glowSprite('230,255,252', 24);
  private lastWell = '';
  /** Step 208: how many Kin are at prayer. */
  private readonly prayEl: HTMLElement;
  private readonly prayRow: HTMLElement;
  private lastPray = '';
  /** Step 158: how fast each spell charges under the sky over her (per cent). */
  private rate: readonly number[] = [];
  /** Step 278: seconds until the great spells start charging. */
  private wait = 0;
  private hover = -1;
  private level = 0;
  private income = 0;
  private t = 0;
  private lastNow = 0;
  private readonly still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly h: SpellBarHandlers) {
    const well = el('div', 'spirit-mana', this.spirit);
    this.orb = el('canvas', 'mana-orb', well);
    this.orb.width = this.orb.height = 160;
    this.orbCtx = this.orb.getContext('2d') as CanvasRenderingContext2D;
    const words = el('div', 'mana-words', well);
    this.incomeEl = el('div', 'num mana-in', words);
    this.useEl = el('div', 'mana-use', words);
    this.prayRow = el('div', 'mana-pray', words);
    this.prayEl = el('span', 'pray-n', this.prayRow);
    SPELL_ORDER.forEach((s, k) => this.slabs.push(this.slab(s, k)));
    this.el.addEventListener('pointerleave', () => this.showCard(-1));
  }

  private slab(s: number, k: number): Slab {
    const S = SPELLS[s], d = (GLYPHS[S.name] ?? FALLBACK).d;
    const e = el('button', 'slab stone', this.el);
    e.setAttribute('aria-label', named(`${S.name}, ${S.cost} mana (${KEY_LABEL[k]})`));
    e.innerHTML = `<span class="key">${KEY_LABEL[k]}</span><span class="chg">${ic(ICON_MANA, 17)}</span>
      <span class="gl"><svg class="ct1" viewBox="0 0 40 40"><path d="${d}"/></svg><svg class="ct2" viewBox="0 0 40 40"><path d="${d}"/></svg><svg class="ct3" viewBox="0 0 40 40"><path d="${d}"/></svg><svg class="in" viewBox="0 0 40 40"><path d="${d}"/></svg></span>
      <span class="n">${named(S.name)}${glossHtml(S.name)}</span><span class="cost num">${ic(ICON_MANA, 15)}${S.cost}<em class="pace"></em></span><span class="beads">${'<i class="bead"></i>'.repeat(S.max)}<em class="left num"></em></span>`;
    e.addEventListener('click', () => {
      e.blur();
      this.h.pick(s);
    });
    e.querySelector('.chg')!.addEventListener('click', (ev) => {
      ev.stopPropagation();
      e.blur();
      this.h.toggle(s);
    });
    e.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      this.h.toggle(s);
    });
    e.addEventListener('pointerenter', () => this.showCard(k));
    return { s, k, el: e, light: e.querySelector('.in')!, beads: [...e.querySelectorAll<HTMLElement>('.bead')], pace: e.querySelector('.pace')!, time: e.querySelector('.left')!, charges: -1, last: '' };
  }

  /** The hover card: what the spell costs, reaches and does, and the land and sky that help it (step 158). */
  private showCard(k: number): void {
    this.hover = k;
    if (k < 0) return sideCard.hide(this);
    const s = SPELL_ORDER[k], S = SPELLS[s], words = natureText(s), pace = this.rate[s] ?? 100;
    sideCard.show(this, this.slabs[k].el, S.name, KEY_LABEL[k], [
      [`${S.cost}`, 'mana each'], [`${S.max}`, S.max === 1 ? 'held ready' : 'held ready at most'], [`${S.rangeCm / 100} m`, 'range'], [`${(S.castTicks / 10).toFixed(1)} s`, 'to cast'],
    ], S.effect, [this.wait > 0 && isGreat(s) ? ['bad', `It starts charging ${MANA.greatFromTick / 600} minutes into the match, for every tribe.`] : null, words ? ['good', words] : null, pace > 100 ? ['good', 'The sky helps it: charging faster now.'] : pace < 100 ? ['bad', 'The sky hinders it: charging slower now.'] : null, ['how', `At its fastest a charge takes ${S.pace < 100 ? `${S.pace} seconds` : S.pace % 60 ? clock(S.pace) : `${S.pace / 60} minutes`}, however much mana you make.`], ['how', 'Click to aim, then click the ground. The flame, or a right-click, switches its charging on and off.']]);
  }

  /** The live spell under a key (index into SPELL_KEYS), or -1. */
  spellAt(key: number): number {
    return SPELL_ORDER[key] ?? -1;
  }

  /** Step 296: the spell whose stone shines, for a hint (-1 none). */
  lead(s: number): void {
    if (s === this.led) return;
    this.led = s;
    for (const t of this.slabs) t.el.classList.toggle('glow', t.s === s);
  }
  private led = -1;

  /** Kept for the tools (the spell book's pages are gone: every live spell shows). */
  open(_page: number): void {}

  /** Per frame: the tribe's magic, and the spell being aimed (-1 none). */
  update(T: TribeMagic, aiming: number, praying = 0, wait = 0): void {
    const opened = this.wait > 0 && wait === 0;
    this.wait = wait;
    if (opened && this.hover >= 0) this.showCard(this.hover);
    const pk = String(praying);
    if (pk !== this.lastPray) {
      this.lastPray = pk;
      this.prayEl.innerHTML = `${ic(ICON_PRAY, 18)}<b class="num">${praying}</b> pray`;
    }
    if (T.rate !== this.rate) {
      this.rate = T.rate;
      if (this.hover >= 0) this.showCard(this.hover);
    }
    const f = T.from, wk = `${T.income}|${Object.values(f).join()}|${T.charging}|${T.training}|${T.start}|${T.unlimited}|${spare(T)}|${held(T, wait) ? wait : 0}`;
    if (wk !== this.lastWell) {
      this.lastWell = wk;
      this.incomeEl.innerHTML = `+${Math.round(T.income / 1000)} <small>a minute</small>`;
      this.useEl.textContent = named(manaUse(T, wait));
      this.useEl.classList.toggle('lost', manaLost(T));
      this.useEl.title = this.incomeEl.title = named(manaTip(T));
      this.prayEl.title = named(prayTip(T));
    }
    let ready = 0;
    for (const t of this.slabs) {
      const S = SPELLS[t.s], pace = T.rate[t.s], share = T.gain[t.s] * 600, c = T.charges[t.s], full = c >= S.max;
      ready += c;
      const on = T.on[t.s] && !full, pct = full ? 100 : Math.min(100, Math.floor((T.stored[t.s] / (S.cost * 1000)) * 100));
      const secs = on && share > 0 ? Math.ceil(((S.cost * 1000 - T.stored[t.s]) * 60) / share) : 0;
      // Step 278: a great spell's stone counts down to when it can charge.
      const until = wait > 0 && isGreat(t.s) && !full && !T.unlimited ? wait : 0;
      const key = `${until}|${c}|${pct}|${T.on[t.s]}|${full}|${aiming === t.s}|${secs}|${pace}`;
      if (key === t.last) continue;
      t.last = key;
      t.light.style.clipPath = `inset(${full ? -20 : pct ? 100 - pct : 130}% -10px -10px -10px)`;
      t.light.style.color = t.light.style.stroke = full ? HUES.gold : HUES.spirit;
      t.beads.forEach((b, k) => b.classList.toggle('on', k < c));
      if (t.charges >= 0 && c > t.charges) {
        t.el.classList.remove('pop');
        void t.el.offsetWidth;
        t.el.classList.add('pop');
      }
      t.charges = c;
      t.el.classList.toggle('on', on && !until);
      t.el.classList.toggle('held', until > 0);
      t.el.classList.toggle('full', full);
      t.el.classList.toggle('ready', c > 0);
      t.el.classList.toggle('charge', T.on[t.s]);
      t.el.classList.toggle('aim', aiming === t.s);
      t.pace.textContent = pace === 100 ? '' : pace > 100 ? `+${pace - 100}%` : `−${100 - pace}%`;
      t.pace.classList.toggle('slow', pace < 100);
      t.time.textContent = until ? `in ${mins(until)}` : secs ? clock(secs) : '';
    }
    this.ready = ready;
    const now = performance.now(), dt = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0.016;
    this.lastNow = now;
    this.t += this.still ? 0 : dt;
    this.level += (Math.min(1, T.income / 1_000_000) - this.level) * Math.min(1, dt * 2);
    this.income += (T.income / 150_000 - this.income) * Math.min(1, dt * 2);
    this.drawOrb();
  }

  /** A living orb of spirit light; it grows with the mana made and churns with it. */
  private drawOrb(): void {
    const g = this.orbCtx, W = this.orb.width, t = this.t, dpr = 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    const cx = W / 2, cy = W / 2, r = W * (0.27 + 0.07 * this.level) * (1 + 0.03 * Math.sin(t * 2.1));
    g.globalCompositeOperation = 'lighter';
    // The halo.
    const halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, W / 2);
    halo.addColorStop(0, `rgba(79,220,200,${0.35 + 0.15 * this.level})`);
    halo.addColorStop(1, 'rgba(79,220,200,0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(cx, cy, W / 2, 0, Math.PI * 2);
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
}
