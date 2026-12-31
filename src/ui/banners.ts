/**
 * Step 194 (Elliott 2026-12-27): the unit banners along the bottom right of the screen, planted from the bottom edge: one
 * for each kind of unit the tribe has, Elliott's painted figure rising out of a carved frame. How many there are, how
 * many of them have nothing to do, and how many are chosen. A click chooses the nearest idle one, the next click one
 * more, Shift + click all of them. Two stones choose whether the whole planet or only the screen is counted. First of
 * them stands your Spiritcaller's (it replaced her live portrait): what she does, or the time until she is back.
 * Step 265 (Elliott): always a left-click. The number, on its own stone at the bottom left of the banner, chooses the
 * nearest one whatever they are doing; anywhere else on the banner, the nearest idle one.
 */
import { glossHtml, named } from './names';
export interface BannerRow { count: number; idle: number; chosen: number }
/** What your Spiritcaller's banner says; `backIn`: seconds until she is back while she is gone (-1: not on the way). */
export interface CallerRow { alive: boolean; backIn: number; doing: string; chosen: boolean }
export type BannerScope = 'planet' | 'screen';

const KINDS = [['kin', 'Kin'], ['shield', 'Shieldbearers'], ['ember', 'Emberthrowers'], ['singer', 'Truthsingers'], ['shade', 'Shades']] as const;
/** The tribes' pictures, dyes and bead colours, by tribe (Bison, Lion, Serpent, Owl). */
export const TRIBE_ART = ['bison', 'lion', 'serpent', 'owl'] as const;
const DYES = ['#b5342a', '#2f5fb8', '#2f7a42', '#b98318'];
const BEADS = ['none', 'hue-rotate(218deg) saturate(.8)', 'hue-rotate(135deg) saturate(.7)', 'hue-rotate(42deg) saturate(1.1) brightness(1.25)'];

/** The player's tribe's dye and beads, for the whole page. */
export function wearTribe(tribe: number): void {
  const s = document.documentElement.style;
  s.setProperty('--dye', DYES[tribe & 3]);
  s.setProperty('--beads', BEADS[tribe & 3]);
}

export class UnitBanners {
  readonly el = document.createElement('div');
  scope: BannerScope = 'planet';
  private readonly rows: { el: HTMLButtonElement; count: HTMLElement; idle: HTMLElement; img: HTMLImageElement }[] = [];
  private readonly stones: HTMLButtonElement[] = [];
  private last = '';
  private lastCaller = '';
  private readonly her: { el: HTMLButtonElement; big: HTMLElement; small: HTMLElement; img: HTMLImageElement };
  /** Her banner clicked: chooses her; again, or a double-click: the camera flies to her. `shift`: chosen together with the others. */
  onCaller: (double: boolean, shift: boolean) => void = () => {};

  constructor(onTap: (role: number, all: boolean, anyone: boolean) => void, onScope: () => void) {
    this.el.className = 'lk unit-banners';
    const box = document.createElement('div');
    box.className = 'sc2';
    const stone = (name: string, tip: string, tap: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'stone';
      b.textContent = name;
      b.title = tip;
      b.addEventListener('click', () => {
        b.blur();
        tap();
        this.last = '';
        onScope();
      });
      box.append(b);
      return b;
    };
    for (const [scope, name, tip] of [['planet', 'Whole planet', 'The banners count everyone you have'], ['screen', 'On screen', 'The banners count and choose only those in view']] as const)
      this.stones.push(stone(name, tip, () => { this.scope = scope; }));
    this.el.append(box);
    const plant = (kind: string, name: string, title: string): HTMLButtonElement => {
      const el = document.createElement('button');
      el.className = `uc uc-${kind}`;
      el.title = named(title);
      el.innerHTML = `<span class="fr"></span><span class="pn"></span><span class="fg"><img alt="" draggable="false"></span><span class="pl"><span class="nm2 sc">${named(name)}${glossHtml(name.replace(/s$/, ''))}</span><span class="rw"><span class="ct num"></span><span class="id num"></span></span></span><span class="bd"></span>`;
      el.style.display = 'none';
      this.el.append(el);
      return el;
    };
    const she = plant('caller', 'Spiritcaller', 'Your Spiritcaller (F4). Click: choose her. Click again: fly to her. Shift + click: choose her together with the others');
    she.insertAdjacentHTML('beforeend', '<i class="plume a"></i><i class="plume b"></i>');
    this.her = { el: she, big: she.querySelector('.ct') as HTMLElement, small: she.querySelector('.id') as HTMLElement, img: she.querySelector('img') as HTMLImageElement };
    let wait = 0;
    she.addEventListener('click', (e) => {
      she.blur();
      // (The second click of a double-click is the double-click's.)
      if (performance.now() - wait < 300) return;
      wait = performance.now();
      this.onCaller(false, e.shiftKey);
    });
    she.addEventListener('dblclick', (e) => { if (!e.shiftKey) this.onCaller(true, false); });
    KINDS.forEach(([kind, name], role) => {
      const el = plant(kind, name, `${name}. Click: the nearest idle one. Click again: one more. Shift + click: every idle one`);
      const count = el.querySelector('.ct') as HTMLElement;
      count.title = named(`All your ${name}. Click the number: the nearest one, busy or idle. Click again: one more. Shift + click: all of them`);
      el.addEventListener('click', (e) => {
        el.blur();
        onTap(role, e.shiftKey, count.contains(e.target as Node));
      });
      const q = (c: string): HTMLElement => el.querySelector(c) as HTMLElement;
      this.rows.push({ el, count, idle: q('.id'), img: q('img') as HTMLImageElement });
    });
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.append(this.el);
  }

  /** Your Spiritcaller's banner; null: the tribe has none in this match. */
  caller(tribe: number, c: CallerRow | null): void {
    const s = c ? Math.max(0, Math.ceil(c.backIn)) : 0, key = c ? `${tribe}|${c.alive}|${s}|${c.doing}|${c.chosen}` : '';
    if (key === this.lastCaller) return;
    this.lastCaller = key;
    const { el, big, small, img } = this.her;
    el.style.display = c ? '' : 'none';
    if (!c) return;
    const src = `${import.meta.env.BASE_URL}ui/look/${TRIBE_ART[tribe & 3]}_caller.webp`;
    if (img.getAttribute('src') !== src) img.src = src;
    el.classList.toggle('sel', c.chosen);
    el.classList.toggle('gone', !c.alive);
    big.textContent = c.alive || c.backIn < 0 ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    small.textContent = c.alive ? named(c.doing) : c.backIn < 0 ? 'gone' : 'returns';
    el.setAttribute('aria-label', named(`Spiritcaller: ${c.alive ? c.doing : 'gone'}`));
  }

  update(tribe: number, rows: readonly BannerRow[], owned: readonly number[]): void {
    const key = `${tribe}|${this.scope}|${owned.map((n) => n > 0)}|${rows.map((r) => `${r.count},${r.idle},${r.chosen}`).join('|')}`;
    if (key === this.last) return;
    this.last = key;
    this.stones[0].classList.toggle('on', this.scope === 'planet');
    this.stones[1].classList.toggle('on', this.scope === 'screen');
    this.stones[0].parentElement!.style.display = owned.some((n) => n > 0) ? '' : 'none';
    this.rows.forEach((b, role) => {
      // (A kind stays planted while the tribe has any, though none may be in view.)
      const r = rows[role], has = owned[role] > 0;
      b.el.style.display = has ? '' : 'none';
      if (!has) return;
      const src = `${import.meta.env.BASE_URL}ui/look/${TRIBE_ART[tribe & 3]}_${KINDS[role][0]}.webp`;
      if (b.img.getAttribute('src') !== src) b.img.src = src;
      b.count.textContent = String(r.count);
      b.count.classList.toggle('many', r.count > 99);
      b.idle.textContent = r.chosen ? `${r.chosen} chosen` : r.idle ? `${r.idle} idle` : r.count ? 'busy' : 'none here';
      b.idle.classList.toggle('none', !r.idle && !r.chosen);
      b.el.classList.toggle('sel', r.chosen > 0);
      b.el.setAttribute('aria-label', named(`${KINDS[role][1]}: ${r.count}, ${r.idle} idle, ${r.chosen} chosen`));
    });
  }
}
