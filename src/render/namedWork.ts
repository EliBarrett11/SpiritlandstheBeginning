/**
 * Step 273: the work the player gives that has a name to be learned (a building placed or helped with, people sent to
 * train, a canoe or balloon to be made), and which Kin took it on: they say the name (nameLine in src/ui/voices.ts). Reads the world only.
 */
import { isYard, LODGE_SHIELD } from '../sim/buildings';
import { ALIVE, isWarrior, KIN, ORDER_BUILD } from '../sim/units';
import type { Command, World } from '../sim/world';
import { BUILDING_KEYS, type Name, UNIT_KEYS, VESSEL_KEYS } from '../ui/voices';

/** Ticks the rules may take to do what was ordered; after that it was refused, and nobody says anything. */
const SOON = 20;

interface Asked { readonly name: Name; readonly ids: readonly number[]; readonly until: number; readonly taken: () => number[] | null }

export class NamedWork {
  private asked: Asked | null = null;

  constructor(private readonly world: World, private readonly village: number) {}

  /** The player gave an order (before the rules have it). True: it has a name, so they do not answer in the usual way. */
  gave(cmd: Command): boolean {
    const U = this.world.units, B = this.world.buildings;
    const ask = (name: Name | null | undefined, ids: readonly number[], taken: () => number[] | null): boolean => {
      if (!name) return false;
      this.asked = { name, ids: ids.filter((id) => this.isKin(id)), until: this.world.tick + SOON, taken };
      return true;
    };
    const kin = (is: (u: (typeof U.list)[number]) => boolean): number[] => U.list.filter((u) => u.village === this.village && is(u)).map((u) => u.id);
    switch (cmd.kind) {
      case 'placeHut': {
        const type = cmd.type ?? 0, was = new Set(B.list.map((b) => b.id));
        return ask(BUILDING_KEYS[type], cmd.ids, () => {
          const b = B.list.find((x) => x.village === this.village && x.type === type && !was.has(x.id));
          return b ? kin((u) => u.order === ORDER_BUILD && u.site === b.id) : null;
        });
      }
      case 'build': {
        const b = B.byId(cmd.site);
        return ask(b && BUILDING_KEYS[b.type], cmd.ids, () => []);
      }
      case 'trainAt':
      case 'trainCall': {
        const b = B.byId(cmd.lodge), line = (): readonly number[] => U.queueOf(cmd.lodge)?.ids ?? [], was = new Set(line());
        return ask(b && UNIT_KEYS[b.type - LODGE_SHIELD + 1], cmd.kind === 'trainAt' ? cmd.ids : [], () => {
          const now = line().filter((id) => !was.has(id));
          return now.length || cmd.kind === 'trainAt' ? now : null;
        });
      }
      case 'craft':
      case 'yardCall': {
        const b = B.byId(cmd.building), was = new Set(kin((u) => u.craft === cmd.building));
        return ask(b && isYard(b.type) ? VESSEL_KEYS[BUILDING_KEYS[b.type] === 'dock' ? 0 : 1] : null, cmd.kind === 'craft' ? cmd.ids : [], () => {
          const now = kin((u) => u.craft === cmd.building && !was.has(u.id));
          return now.length || cmd.kind === 'craft' ? now : null;
        });
      }
      default: return false;
    }
  }

  /** Each frame: work that has just been taken on: its name, and those who may say it. */
  taken(): { name: Name; ids: number[] } | null {
    const a = this.asked;
    if (!a) return null;
    const found = a.taken();
    if (!found) {
      if (this.world.tick > a.until) this.asked = null;
      return null;
    }
    this.asked = null;
    // (Those the player sent speak; with nobody chosen, those the rules sent.)
    const sent = a.ids.filter((id) => this.isKin(id));
    return { name: a.name, ids: sent.length ? sent : found };
  }

  private isKin(id: number): boolean {
    const u = this.world.units.byId(id);
    return !!u && u.village === this.village && u.type === KIN && u.state === ALIVE && !isWarrior(u);
  }
}
