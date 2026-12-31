/**
 * Spell book batch 6: a banner across the top of the screen for the great spells: while the Last Gathering runs,
 * its winner when it ends (for 8 s), the time a tribe has left to finish a Storehouse (step 276), and the Swallowed Sun's darkness with its time left.
 */
import { named } from './names';
import type { World } from '../sim';
import { TRIBE_NAMES } from '../render/buildings';

export class GreatBanner {
  readonly el: HTMLElement;
  private text = '';

  constructor(private readonly world: World, private readonly me: () => number = () => -1, private readonly nameOf: (village: number) => string = (v) => `The ${TRIBE_NAMES[v % 4]} tribe`) {
    this.el = document.createElement('div');
    this.el.className = 'hud great-banner';
    this.el.style.display = 'none';
  }

  update(): void {
    const U = this.world.units;
    const T = this.world.tick;
    const parts: string[] = [];
    const G = U.gathering;
    if (G && G.winner === -1) parts.push('The Last Gathering: the last tribe standing in the ring wins');
    else if (G && T - G.ended < 80) parts.push(G.winner >= 0 ? `${TRIBE_NAMES[G.winner] ?? 'A'} tribe wins the Last Gathering` : 'The Last Gathering: no one is left');
    // Step 276: yours first.
    const M = this.world.match, me = this.me();
    for (const v of [...M.sides].sort((a, b) => Number(b === me) - Number(a === me))) {
      const left = M.timeLeft(v, T);
      if (left < 0) continue;
      const s = Math.ceil(left / 10), clock = `${Math.trunc(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      parts.push(v === me ? `Finish a new Storehouse within ${clock} or lose` : `${this.nameOf(v)} has no Storehouse: out in ${clock}`);
    }
    const sun = U.spells.sun;
    if (sun && T < sun.until) parts.push(`The sun is swallowed (${TRIBE_NAMES[sun.village % 4]}): ${Math.ceil((sun.until - T) / 10)} s`);
    const text = parts.join(' · ');
    if (text === this.text) return;
    this.text = text;
    this.el.textContent = named(text);
    this.el.style.display = text ? '' : 'none';
  }
}
