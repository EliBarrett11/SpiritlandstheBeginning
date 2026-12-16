/**
 * Step 12a: the spell bar, at the bottom while your Spiritcaller is selected. One button a spell, with its U2 icon
 * (or a drawn mark until its icon is made), charge pips, a ring that fills as the next charge builds, and a charging
 * mark (right-click switches charging on or off). The tooltip gives cost, range and what it does.
 * Icons: public/ui/spells (tools/spellIcons.mjs).
 *
 * Spell book: the spells are on pages (SPELL_PAGES, tabs above the buttons). The open page's spells take the keys
 * Q W E R T Y; Tab turns to the next page (Shift+Tab back), or click a tab. Only spells that are in the book
 * (SpellInfo.ready) are shown; an empty page has no tab.
 */
import { SPELLS, SPELL_COUNT, SPELL_PAGES, type TribeMagic } from '../sim/spells';

export const SPELL_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY'] as const;
const KEY_LABEL = ['Q', 'W', 'E', 'R', 'T', 'Y'];
const ATLAS = 'ui/spells/spells-64.png';

/** The spells on each page, in table order (only spells in the book). */
export function spellPages(): number[][] {
  const pages: number[][] = SPELL_PAGES.map(() => []);
  for (let s = 0; s < SPELL_COUNT; s++) if (SPELLS[s].ready) pages[SPELLS[s].page].push(s);
  return pages;
}

export interface SpellBarHandlers {
  pick(spell: number): void;
  toggle(spell: number): void;
}

interface Btn {
  readonly s: number;
  readonly b: HTMLButtonElement;
  readonly pips: HTMLElement;
  readonly ring: SVGCircleElement;
  readonly mark: HTMLElement;
  readonly kbd: HTMLElement;
}

export class SpellBar {
  readonly el: HTMLElement;
  /** The spells on each page (pages with none are skipped by the tabs). */
  readonly pages: number[][];
  /** The open page (an index into SPELL_PAGES). */
  page = 0;
  private readonly btns: Btn[] = [];
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly row: HTMLElement;
  private last = '';

  constructor(private readonly h: SpellBarHandlers) {
    this.pages = spellPages();
    this.page = Math.max(0, this.pages.findIndex((p) => p.length > 0));
    this.el = document.createElement('div');
    this.el.className = 'hud spell-bar hud-wood';
    this.el.style.display = 'none';
    const head = document.createElement('div');
    head.className = 'spell-head';
    const title = document.createElement('div');
    title.className = 'spell-title';
    title.textContent = 'Spiritcaller';
    const tabs = document.createElement('div');
    tabs.className = 'spell-tabs';
    SPELL_PAGES.forEach((name, k) => {
      const t = document.createElement('button');
      t.className = 'spell-tab';
      t.textContent = name;
      t.dataset.tip = `${name} (Tab turns the page)`;
      t.style.display = this.pages[k].length ? '' : 'none';
      t.addEventListener('click', (e) => {
        e.stopPropagation();
        this.open(k);
      });
      this.tabs.push(t);
      tabs.append(t);
    });
    head.append(title, tabs);
    this.el.append(head);
    this.row = document.createElement('div');
    this.row.className = 'spell-row';
    for (let s = 0; s < SPELL_COUNT; s++) if (SPELLS[s].ready) this.btns.push(this.button(s));
    this.el.append(this.row);
    for (const t of ['pointerdown', 'pointerup', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    this.open(this.page);
  }

  private button(s: number): Btn {
    const S = SPELLS[s];
    const b = document.createElement('button');
    b.className = 'spell-btn';
    const icon = document.createElement('div');
    icon.className = 'spell-icon';
    if (S.icon >= 0) {
      icon.style.backgroundImage = `url(${ATLAS})`;
      icon.style.backgroundPosition = `${(S.icon % 3) * 50}% ${Math.floor(S.icon / 3) * 50}%`;
    } else {
      icon.classList.add('spell-icon-drawn');
      icon.textContent = S.mark;
    }
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    svg.setAttribute('class', 'spell-ring');
    const ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('cx', '20');
    ring.setAttribute('cy', '20');
    ring.setAttribute('r', '18');
    ring.setAttribute('pathLength', '100');
    svg.append(ring);
    const pips = document.createElement('div');
    pips.className = 'spell-pips';
    for (let k = 0; k < S.max; k++) pips.append(document.createElement('i'));
    const mark = document.createElement('div');
    mark.className = 'spell-mark';
    mark.textContent = '✦';
    const kbd = document.createElement('kbd');
    const name = document.createElement('div');
    name.className = 'spell-name';
    name.textContent = S.name;
    b.append(icon, svg, pips, mark, kbd, name);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.h.pick(s);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.h.toggle(s);
    });
    return { s, b, pips, ring, mark, kbd };
  }

  /** Opens a page: its spells fill the row and take the keys. */
  open(page: number): void {
    if (!this.pages[page]?.length) return;
    this.page = page;
    this.row.replaceChildren();
    this.pages[page].forEach((s, k) => {
      const btn = this.btns.find((x) => x.s === s)!;
      const S = SPELLS[s];
      btn.kbd.textContent = KEY_LABEL[k] ?? '';
      btn.b.dataset.tip = `${S.name} (${KEY_LABEL[k] ?? '-'}): ${S.cost} mana a charge, up to ${S.max}. Range ${S.rangeCm / 100} m. ${S.effect} Right-click: charging on or off.`;
      this.row.append(btn.b);
    });
    this.tabs.forEach((t, k) => t.classList.toggle('hud-on', k === page));
    this.last = '';
  }

  /** The next (or previous) page with spells on it. */
  turn(dir: number): void {
    const n = SPELL_PAGES.length;
    for (let k = 1; k <= n; k++) {
      const p = (((this.page + dir * k) % n) + n) % n;
      if (this.pages[p].length) {
        this.open(p);
        return;
      }
    }
  }

  /** The spell under a key (index into SPELL_KEYS) on the open page, or -1. */
  spellAt(key: number): number {
    return this.pages[this.page]?.[key] ?? -1;
  }

  show(on: boolean): void {
    this.el.style.display = on ? '' : 'none';
  }

  /** The tribe's charges, stored mana and switches; the spell being aimed (-1 none). */
  update(T: TribeMagic, aiming: number): void {
    const key = `${this.page}|${T.charges.join(',')}|${T.stored.map((v) => Math.floor(v / 2000)).join(',')}|${T.on.join(',')}|${aiming}|${T.unlimited}`;
    if (key === this.last) return;
    this.last = key;
    for (const { s, b, pips, ring, mark } of this.btns) {
      const S = SPELLS[s];
      const full = T.charges[s] >= S.max;
      [...pips.children].forEach((p, k) => p.classList.toggle('on', k < T.charges[s]));
      const f = full ? 100 : Math.min(100, (T.stored[s] / (S.cost * 1000)) * 100);
      ring.setAttribute('stroke-dasharray', `${f.toFixed(1)} 100`);
      mark.classList.toggle('on', T.on[s] || T.unlimited);
      b.classList.toggle('spell-empty', T.charges[s] === 0);
      b.classList.toggle('hud-on', aiming === s);
    }
  }
}
