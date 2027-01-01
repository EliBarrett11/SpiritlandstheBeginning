/**
 * How a computer rival finishes a match it has won. Once a wave has stood in its foe's village and sees nobody left there,
 * its warriors split into parties and look for the last people where a player would: where some were last seen, the
 * foe's Storehouses, the Sky Stone, the Watcher Heads and the groves, the likeliest first. A party goes for anyone and
 * any building it sees on the way, and the hunt is off when a party meets a real army again.
 */
import { isqrt } from '../sim/cube';
import type { Building } from '../sim/buildings';
import { CALLER, inFight, isWarrior, ORDER_ATTACK, ORDER_CAST, unitsFromCm, type Unit } from '../sim/units';
import type { World } from '../sim/world';

type V3 = [number, number, number];
type V = readonly number[];

export const HUNT = {
  /** The fewest warriors in a party, and the most parties. */
  party: 5,
  parties: 4,
  /** A party has reached a place this near it (cm), and gives up on one stop of the way after this long (ticks). */
  thereCm: 1500,
  stopTicks: 600,
  /** How far from its middle a party goes for people, and for buildings (cm). */
  peopleCm: 6000,
  buildingCm: 5000,
  /** A place looked at is left alone for this long (ticks), unless every place has been. */
  againTicks: 2400,
  /** It breaks off when this many armed enemies near a party also outnumber it. */
  armyBack: 5,
} as const;

/** A place to look: its key, where, and how likely it is (its distance counts for this many per cent). */
interface Spot {
  key: number;
  p: V3;
  pct: number;
}

interface Party {
  ids: number[];
  spot: Spot | null;
  route: V3[];
  stop: number;
  at: number;
}

export interface HuntHost {
  readonly world: World;
  readonly village: number;
  readonly foe: number;
  /** Where people of its foe were last seen, by id. */
  readonly known: ReadonlyMap<number, { p: V3; at: number }>;
  /** Its foe's Storehouses it knows of. */
  stores(): V3[];
  findRoute(from?: V, goal?: V): V3[];
  enemiesIn(at: V | null, rCm: number): Unit[];
  buildingNear(at: V, rCm: number): Building | null;
}

const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
const within = (a: V, b: V, cm: number): boolean => d2(a, b) <= unitsFromCm(cm) * unitsFromCm(cm);
const fighting = (u: Unit): boolean => !!u.foeU || !!u.foeB || !!u.fireB || u.order === ORDER_ATTACK || u.order === ORDER_CAST;

export class Hunt {
  private parties: Party[] = [];
  /** When each place was last looked at. */
  private readonly looked = new Map<number, number>();
  /** Hunts begun, places looked at (tests, the duel tool). */
  readonly log = { hunts: 0, places: 0 };
  on = false;

  constructor(private readonly host: HuntHost) {}

  has(id: number): boolean {
    return this.parties.some((p) => p.ids.includes(id));
  }

  /** Everyone out hunting. */
  ids(): number[] {
    return this.parties.flatMap((p) => p.ids);
  }

  /** The first party (its Spiritcaller goes with it). */
  first(): readonly number[] {
    return this.parties[0]?.ids ?? [];
  }

  begin(ids: readonly number[]): void {
    this.on = true;
    this.looked.clear();
    this.log.hunts++;
    this.parties = [];
    this.join(ids);
  }

  /** More warriors for the hunt, in parties of their own. */
  join(ids: readonly number[]): void {
    const n = Math.max(1, Math.min(HUNT.parties - this.parties.length, Math.trunc(ids.length / HUNT.party)));
    const list = [...ids].sort((a, b) => a - b);
    const size = Math.ceil(list.length / n);
    for (let k = 0; k < list.length; k += size) this.parties.push({ ids: list.slice(k, k + size), spot: null, route: [], stop: 0, at: this.host.world.tick });
  }

  get room(): boolean {
    return this.parties.length < HUNT.parties;
  }

  end(): void {
    this.on = false;
    this.parties = [];
  }

  /** One think; false when a party met more than it can take (the hunt is then off). */
  step(): boolean {
    const w = this.host.world, U = w.units;
    for (const party of [...this.parties]) {
      party.ids = party.ids.filter((id) => {
        const u = U.byId(id);
        return !!u && inFight(u) && u.village === this.host.village && isWarrior(u);
      });
      if (!party.ids.length) {
        this.parties.splice(this.parties.indexOf(party), 1);
        continue;
      }
      const us = party.ids.map((id) => U.byId(id)!);
      // (A party goes by the one in its middle, so nobody's place falls in the sea between two shores.)
      const mid = middleOne(us);
      const seen = this.host.enemiesIn(mid.p, HUNT.peopleCm).sort((a, b) => d2(a.p, mid.p) - d2(b.p, mid.p) || a.id - b.id);
      const armed = seen.filter((u) => isWarrior(u) || u.type === CALLER).length;
      if (armed >= HUNT.armyBack && armed > us.length) return false;
      const free = us.filter((u) => !fighting(u));
      if (!free.length) continue;
      const ids = free.map((u) => u.id);
      const standing = free.filter((u) => !(u.walking || u.path || u.pend)).map((u) => u.id);
      if (seen.length) {
        w.issue({ kind: 'attackMove', ids, target: [seen[0].p[0], seen[0].p[1], seen[0].p[2]] });
        party.spot = null;
        continue;
      }
      if (free.length < us.length) continue;
      const b = this.host.buildingNear(mid.p, HUNT.buildingCm);
      if (b) {
        w.issue({ kind: 'attack', ids, building: b.id });
        party.spot = null;
        continue;
      }
      this.search(party, mid.p, ids, standing);
    }
    return true;
  }

  private search(party: Party, mid: V, ids: number[], standing: number[]): void {
    const w = this.host.world;
    let sent = false;
    if (party.spot && within(mid, party.spot.p, HUNT.thereCm)) this.done(party);
    if (!party.spot) {
      // (At most a few places a think: each asks for a way there.)
      for (let k = 0; k < 3 && !party.spot; k++) {
        const spot = this.next(party, mid);
        if (!spot) return;
        const route = this.host.findRoute(mid, spot.p);
        if (route.length) Object.assign(party, { spot, route, stop: 0, at: w.tick });
        else this.looked.set(spot.key, w.tick);
      }
      if (!party.spot) return;
      sent = true;
    }
    const stop = party.route[party.stop];
    if (within(mid, stop, HUNT.thereCm) || w.tick - party.at > HUNT.stopTicks) {
      if (party.stop >= party.route.length - 1) return this.done(party);
      party.stop++;
      party.at = w.tick;
      sent = true;
    }
    const to = party.route[party.stop];
    const go = sent ? ids : standing;
    if (go.length) w.issue({ kind: 'attackMove', ids: go, target: [to[0], to[1], to[2]] });
  }

  private done(party: Party): void {
    if (party.spot) {
      this.looked.set(party.spot.key, this.host.world.tick);
      this.log.places++;
    }
    party.spot = null;
  }

  /** The likeliest place nobody is looking at: near the party, near its foe's village, people seen there. */
  private next(party: Party, mid: V): Spot | null {
    const { world: w, foe } = this.host, U = w.units;
    const home = U.villagePos(foe);
    const list: Spot[] = [{ key: -1, p: [home[0], home[1], home[2]], pct: 100 }];
    for (const [id, k] of this.host.known) list.push({ key: id, p: k.p, pct: 40 });
    // (The Storehouses first: without them its foe is out.)
    this.host.stores().forEach((p, k) => list.push({ key: -100 - k, p, pct: 30 }));
    if (U.sky && U.sky.hatchedAt < 0) list.push({ key: -2, p: [U.sky.p[0], U.sky.p[1], U.sky.p[2]], pct: 60 });
    for (const h of U.heads.list) list.push({ key: -1000 - h.id, p: [h.p[0], h.p[1], h.p[2]], pct: 90 });
    if (U.food.on) for (const g of U.food.groves) list.push({ key: -10000 - g.id, p: [g.p[0], g.p[1], g.p[2]], pct: 100 });
    const taken = new Set(this.parties.flatMap((p) => (p !== party && p.spot ? [p.spot.key] : [])));
    const cost = (s: Spot): number => Math.trunc(((isqrt(d2(s.p, mid)) + Math.trunc(isqrt(d2(s.p, home)) / 2)) * s.pct) / 100);
    const free = list.filter((s) => !taken.has(s.key));
    const fresh = free.filter((s) => w.tick - (this.looked.get(s.key) ?? -HUNT.againTicks) >= HUNT.againTicks);
    // Everywhere looked at: it starts again.
    if (!fresh.length) this.looked.clear();
    return (fresh.length ? fresh : free).map((s) => ({ s, c: cost(s) })).sort((a, b) => a.c - b.c || a.s.key - b.s.key)[0]?.s ?? null;
  }
}

/** Of some people, the one nearest their mean place. */
function middleOne(us: readonly Unit[]): Unit {
  const m = [0, 1, 2].map((k) => Math.trunc(us.reduce((n, u) => n + u.p[k], 0) / us.length));
  return [...us].sort((a, b) => d2(a.p, m) - d2(b.p, m) || a.id - b.id)[0];
}
