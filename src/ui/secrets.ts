/**
 * Step 154: what your Shades have stolen, as small cards beside the minimap: a tribe's warriors by kind, its food and
 * wood, or its spells ready to cast, kept up to date while the secret lasts, with the time left. Reads the rules only.
 */
import { named } from './names';
import type { World } from '../sim';
import { SECRET_ARMY, SECRET_STORES, type Secret } from '../sim/scouting';
import { LIVE_SPELLS, SPELLS } from '../sim/spells';
import { TRIBE_NAMES } from '../sim/matchOptions';

const KINDS = [['Shieldbearer', 'Shieldbearers'], ['Emberthrower', 'Emberthrowers'], ['Truthsinger', 'Truthsingers'], ['Shade', 'Shades']] as const;
const TITLES = ['army', 'stores', 'spells'] as const;

export const secretTitle = (k: Secret): string => `${TRIBE_NAMES[k.of % 4]} ${TITLES[k.kind]}`;

export function secretLines(w: World, k: Secret): string[] {
  const U = w.units;
  if (k.kind === SECRET_ARMY) {
    const n = U.warCounts(k.of);
    const out = KINDS.flatMap(([one, many], r) => (n[r + 1] ? [`${n[r + 1]} ${n[r + 1] === 1 ? one : many}`] : []));
    return out.length ? out : ['No warriors'];
  }
  if (k.kind === SECRET_STORES) {
    // Wood is the only stockpile; its Storehouses tell how large it can grow.
    const h = U.hutsAll(k.of), n = U.storehouses(k.of);
    return U.food.on ? [`${U.woods.wood[k.of]} wood`, `${n} ${n === 1 ? 'Storehouse' : 'Storehouses'}`, `${h.n} of ${h.of} Huts`] : [`${U.woods.wood[k.of]} wood`];
  }
  const T = U.spells.tribes[k.of];
  const out = LIVE_SPELLS.flatMap((s) => (T && T.charges[s] > 0 ? [T.charges[s] > 1 ? `${SPELLS[s].name} x${T.charges[s]}` : SPELLS[s].name] : []));
  return out.length ? out : ['No spells ready'];
}

export class SecretCards {
  readonly el = document.createElement('div');
  private last = '';

  constructor(private readonly world: World, private readonly dyes: readonly string[]) {
    this.el.className = 'secret-cards';
    document.body.appendChild(this.el);
  }

  update(tribe: number): void {
    const w = this.world;
    const mine = w.units.secrets.filter((k) => k.tribe === tribe).sort((a, b) => a.of - b.of || a.kind - b.kind);
    const cards = mine.map((k) => {
      const s = Math.max(0, Math.ceil((k.until - w.tick) / 10));
      return { title: secretTitle(k), lines: secretLines(w, k), left: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, dye: this.dyes[k.of % 4] };
    });
    const key = JSON.stringify(cards);
    if (key === this.last) return;
    this.last = key;
    this.el.replaceChildren(...cards.map((c) => {
      const el = document.createElement('div'), head = document.createElement('div'), b = document.createElement('b'), t = document.createElement('span');
      el.className = 'secret-card';
      el.style.borderLeftColor = c.dye;
      b.textContent = named(c.title);
      t.textContent = c.left;
      head.append(b, t);
      el.append(head, ...c.lines.map((l) => Object.assign(document.createElement('p'), { textContent: named(l) })));
      return el;
    }));
  }
}
