/**
 * Step 12a: the spell bar, at the bottom while your Spiritcaller is selected. One button a spell (Q W E R), with its
 * U2 icon, charge pips, a ring that fills as the next charge builds, and a charging mark (right-click switches
 * charging on or off). The tooltip gives cost, range and what it does. Icons: public/ui/spells (tools/spellIcons.mjs).
 */
import { SPELLS, SPELL_COUNT, SPELL_NAMES, type TribeMagic } from '../sim/spells';

export const SPELL_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO'] as const;
const KEY_LABEL = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O'];
/** The icons' places in the U2 atlas (3 x 3, reading order): the land spells 0-3, then (step 14e) Earthshake 7 and
 * Sinking Mire 8, and (step 15c) Spirit Bolt 4, Stinging Swarm 5, Whirlwind 6. */
const ICON = [0, 1, 2, 3, 7, 8, 4, 5, 6];
const ATLAS = 'ui/spells/spells-64.png';
const EFFECT = [
  'Raises a walkable path 3 cells wide from her side to the target, up to 30 m, across water if need be. Smooth slopes at the ends.',
  'Flattens a disc about 12 m across the middle to its middle height, with a soft edge. Makes room for Huts on a slope.',
  'The sea eats a round bite about 10 m across, from the middle out: deep water, a beach at the edge. Buildings on it are wrecked; those standing in it drown.',
  'A volcano grows, about 15 m tall and 20 m round, with a crater. Lava runs downhill for about 40 s, burning trees and buildings, then cools to black rock.',
  'The ground shakes and cracks about 28 m across: lumps and steps up to 1.6 m. Buildings on it are wrecked, trees topple, and everyone near is knocked off their feet.',
  'A patch of sucking mud about 14 m across, for 3 minutes. Anyone who steps on it is swallowed, and that bit of mud is spent. Friend or foe.',
  'A bolt of spirit fire: where it lands, everyone within 3 m is hurt and thrown, and buildings are scorched. Quick and cheap.',
  'A cloud of stinging insects over a spot 13 m across for 12 s. Everyone in it is stung over and over; Kin run from it.',
  'A whirlwind that travels on from the target, away from her, for 12 s: it throws people, tears up trees and batters buildings.',
];

export interface SpellBarHandlers {
  pick(spell: number): void;
  toggle(spell: number): void;
}

export class SpellBar {
  readonly el: HTMLElement;
  private readonly btns: { b: HTMLButtonElement; pips: HTMLElement; ring: SVGCircleElement; mark: HTMLElement }[] = [];
  private last = '';

  constructor(h: SpellBarHandlers) {
    this.el = document.createElement('div');
    this.el.className = 'hud spell-bar hud-wood';
    this.el.style.display = 'none';
    const title = document.createElement('div');
    title.className = 'spell-title';
    title.textContent = 'Spiritcaller';
    this.el.append(title);
    const row = document.createElement('div');
    row.className = 'spell-row';
    for (let s = 0; s < SPELL_COUNT; s++) {
      const S = SPELLS[s];
      const b = document.createElement('button');
      b.className = 'spell-btn';
      b.dataset.tip = `${SPELL_NAMES[s]} (${KEY_LABEL[s]}): ${S.cost} mana a charge, up to ${S.max}. Range ${S.rangeCm / 100} m. ${EFFECT[s]} Right-click: charging on or off.`;
      const icon = document.createElement('div');
      icon.className = 'spell-icon';
      icon.style.backgroundImage = `url(${ATLAS})`;
      icon.style.backgroundPosition = `${(ICON[s] % 3) * 50}% ${Math.floor(ICON[s] / 3) * 50}%`;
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
      kbd.textContent = KEY_LABEL[s];
      b.append(icon, svg, pips, mark, kbd);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h.pick(s);
      });
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        h.toggle(s);
      });
      this.btns.push({ b, pips, ring, mark });
      row.append(b);
    }
    this.el.append(row);
    for (const t of ['pointerdown', 'pointerup', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
  }

  show(on: boolean): void {
    this.el.style.display = on ? '' : 'none';
  }

  /** The tribe's charges, stored mana and switches; the spell being aimed (-1 none). */
  update(T: TribeMagic, aiming: number): void {
    const key = `${T.charges.join(',')}|${T.stored.map((v) => Math.floor(v / 2000)).join(',')}|${T.on.join(',')}|${aiming}`;
    if (key === this.last) return;
    this.last = key;
    this.btns.forEach(({ b, pips, ring, mark }, s) => {
      const S = SPELLS[s];
      const full = T.charges[s] >= S.max;
      [...pips.children].forEach((p, k) => p.classList.toggle('on', k < T.charges[s]));
      const f = full ? 100 : Math.min(100, (T.stored[s] / (S.cost * 1000)) * 100);
      ring.setAttribute('stroke-dasharray', `${f.toFixed(1)} 100`);
      mark.classList.toggle('on', T.on[s]);
      b.classList.toggle('spell-empty', T.charges[s] === 0);
      b.classList.toggle('hud-on', aiming === s);
    });
  }
}
