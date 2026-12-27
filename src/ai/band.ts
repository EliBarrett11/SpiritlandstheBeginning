/**
 * A few warriors a rival sends apart from its waves: a band that goes after the Kin working away from its foe's village, or a
 * feint that shows itself in one place while the wave comes from another. It goes there, strikes what it finds, runs from
 * more than it can take, and comes home.
 */
import type { Building } from '../sim/buildings';
import { ALIVE, CALLER, isWarrior, ORDER_ATTACK, unitsFromCm, type Unit } from '../sim/units';
import type { World } from '../sim/world';

type V3 = [number, number, number];
type V = readonly number[];

export const BAND = {
  /** Reached (cm), how long it may take over a stop on the way (ticks), how long it stays, and the longest it is out. */
  thereCm: 1500,
  stopTicks: 600,
  stayTicks: 450,
  outTicks: 3600,
  /** It goes for people within this (cm), and for buildings when there is nobody. */
  peopleCm: 4500,
  buildingCm: 3000,
} as const;

export interface BandHost {
  readonly world: World;
  readonly village: number;
  enemiesIn(at: V | null, rCm: number): Unit[];
  buildingNear(at: V, rCm: number): Building | null;
}

const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
const within = (a: V, b: V, cm: number): boolean => d2(a, b) <= unitsFromCm(cm) * unitsFromCm(cm);

export class Band {
  ids: number[] = [];
  private route: V3[] = [];
  private stop = 0;
  private stopAt = 0;
  private began = 0;
  private came = -1;
  /** Bands sent (tests, the duel tool). */
  sent = 0;

  constructor(private readonly host: BandHost) {}

  has(id: number): boolean {
    return this.ids.includes(id);
  }

  begin(ids: readonly number[], route: V3[]): void {
    const w = this.host.world;
    this.ids = [...ids];
    this.route = route;
    this.stop = 0;
    this.stopAt = this.began = w.tick;
    this.came = -1;
    this.sent++;
    w.issue({ kind: 'attackMove', ids: this.ids, target: route[0] });
  }

  home(): void {
    const w = this.host.world, home = w.units.villagePos(this.host.village);
    if (this.ids.length) w.issue({ kind: 'moveUnits', ids: this.ids, target: [home[0], home[1], home[2]] });
    this.ids = [];
  }

  step(): void {
    const w = this.host.world, U = w.units;
    if (!this.ids.length) return;
    this.ids = this.ids.filter((id) => {
      const u = U.byId(id);
      return !!u && u.state === ALIVE && u.village === this.host.village && isWarrior(u);
    });
    if (!this.ids.length) return;
    const us = this.ids.map((id) => U.byId(id)!), lead = us[0];
    const seen = this.host.enemiesIn(lead.p, BAND.peopleCm);
    const armed = seen.filter((u) => (isWarrior(u) || u.type === CALLER) && within(u.p, lead.p, 3000)).length;
    if (armed > us.length || w.tick - this.began > BAND.outTicks || (this.came >= 0 && w.tick - this.came > BAND.stayTicks && !seen.length)) return this.home();
    const free = us.filter((u) => !u.foeU && !u.foeB && !u.fireB && u.order !== ORDER_ATTACK);
    if (!free.length) return;
    const ids = free.map((u) => u.id);
    // The easy ones first.
    const prey = seen.sort((a, b) => (isWarrior(a) ? 1 : 0) - (isWarrior(b) ? 1 : 0) || d2(a.p, lead.p) - d2(b.p, lead.p) || a.id - b.id)[0];
    if (prey) return void w.issue({ kind: 'attackMove', ids, target: [prey.p[0], prey.p[1], prey.p[2]] });
    if (free.length < us.length) return;
    const last = this.route.length - 1, to = this.route[this.stop];
    let sent = false;
    if (within(lead.p, to, BAND.thereCm) || w.tick - this.stopAt > BAND.stopTicks) {
      if (this.stop >= last) {
        if (this.came < 0) this.came = w.tick;
        const b = this.host.buildingNear(lead.p, BAND.buildingCm);
        if (b) w.issue({ kind: 'attack', ids, building: b.id });
        return;
      }
      this.stop++;
      this.stopAt = w.tick;
      sent = true;
    }
    const go = sent ? ids : free.filter((u) => !(u.walking || u.path || u.pend)).map((u) => u.id);
    const at = this.route[this.stop];
    if (go.length) w.issue({ kind: 'attackMove', ids: go, target: [at[0], at[1], at[2]] });
  }
}
