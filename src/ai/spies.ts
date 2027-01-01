/**
 * Step 154: how a computer rival uses its Shades. The second one it trains guards home undisguised (from a Watch Tower there if one is
 * free), so it unmasks its foes' Shades. The others spy: disguised as the foe's Kin they walk its waves' land route,
 * keep a lookout on the way and mark warriors they see, steal what its lodges, stores and Spirit Circle tell, and (from Ruthless up)
 * set one building alight before they leave (step 234: still in disguise). Unmasked, they run for home and rest before the next trip. Everything goes
 * through the same commands as a player's; where there is no way over land they keep a lookout at home.
 */
import { DESTROYED, HUT, isStore, PROGRESS_FULL, TOWER, LODGE_SHADE, LODGE_SHIELD, type Building } from '../sim/buildings';
import { ALIVE, isWarrior, ORDER_ATTACK, ORDER_GUARD, unitsFromCm, type Unit } from '../sim/units';
import { SCOUT, SECRET_ARMY, SECRET_SPELLS, SECRET_STORES, secretOf } from '../sim/scouting';
import type { World } from '../sim';

type V3 = [number, number, number];
type V = readonly number[];

/** Ticks. */
const REST = 1200;
const WATCH = 250;
const LEG_MOST = 450;
const STEAL_MOST = 300;
const VISIT_MOST = 1200;
/** cm. */
const NEAR_STOP = 800;
const HOME = 3000;
const IN_VILLAGE = 4500;
const GUARD_TOWER = 4500;

const OUT = 0, LOOK = 1, INSIDE = 2, BACK = 3;
interface Trip {
  stage: number;
  foe: number;
  route: V3[];
  stop: number;
  /** When this stage or leg began, and when it got to the village. */
  at: number;
  came: number;
  /** The building it is stealing from or lighting (0 none), those that did not work, and whether it has watched on the way. */
  target: number;
  failed: number[];
  watched: boolean;
  /** Legs in a row it could not finish in time (a stop it can't stand on: it goes on to the next). */
  late: number;
  lit: boolean;
}

export interface SpyHost {
  readonly world: World;
  readonly village: number;
  readonly foe: number;
  findRoute(from?: V, goal?: V): V3[];
  enemiesIn(at: V | null, rCm: number): Unit[];
  pos(b: Building): V3;
}

const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
const within = (a: V, b: V, cm: number): boolean => d2(a, b) <= unitsFromCm(cm) * unitsFromCm(cm);

export class Spies {
  private readonly trips = new Map<number, Trip>();
  private readonly restUntil = new Map<number, number>();
  /** Trips begun, secrets taken and fires lit (tests, the duel tool). */
  readonly log = { trips: 0, secrets: 0, fires: 0, marks: 0 };

  constructor(private readonly host: SpyHost, private readonly fires: boolean) {}

  step(shades: readonly Unit[]): void {
    const w = this.host.world;
    for (const id of this.trips.keys()) if (!shades.some((u) => u.id === id)) this.trips.delete(id);
    const list = [...shades].filter((u) => !u.inside && !u.listen).sort((a, b) => a.id - b.id);
    list.forEach((u, k) => {
      if (k === 1 && !this.trips.has(u.id)) this.guard(u);
      else this.spy(u, w.tick);
    });
  }

  private go(u: Unit, target: V): void {
    this.host.world.issue({ kind: 'moveUnits', ids: [u.id], target: [target[0], target[1], target[2]] });
  }

  private wear(u: Unit, tribe: number): void {
    if (u.disguisedAs !== tribe) this.host.world.issue({ kind: 'disguise', id: u.id, tribe });
  }

  private guard(u: Unit): void {
    this.wear(u, -1);
    if (u.order === ORDER_GUARD || u.order === ORDER_ATTACK || u.foeU) return;
    const { world: w, village } = this.host, home = w.units.villagePos(village);
    const tower = w.buildings.list.find((b) => b.type === TOWER && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && w.units.villageOfSite(b) === village && within(this.host.pos(b), home, GUARD_TOWER) && !w.units.list.some((x) => x.tower === b.id));
    if (tower) w.issue({ kind: 'postTower', ids: [u.id], tower: tower.id });
    else w.issue({ kind: 'guard', ids: [u.id], target: [home[0], home[1], home[2]] });
  }

  private spy(u: Unit, T: number): void {
    const H = this.host, w = H.world, home = w.units.villagePos(H.village);
    const t = this.trips.get(u.id);
    if (!t) {
      if (T < (this.restUntil.get(u.id) ?? 0) || u.foeU || u.hp * 5 < w.units.hpMax(u) * 4) return;
      const route = within(u.p, home, HOME * 2) ? H.findRoute(u.p) : [];
      if (route.length) {
        this.trips.set(u.id, { stage: OUT, foe: H.foe, route, stop: 0, at: T, came: -1, target: 0, failed: [], watched: false, late: 0, lit: false });
        this.log.trips++;
        this.wear(u, H.foe % 4);
        this.go(u, route[0]);
      } else {
        // No way over there on foot: it watches at home.
        this.restUntil.set(u.id, T + REST);
        if (!u.lookout) w.issue({ kind: 'lookout', ids: [u.id], on: true });
      }
      return;
    }
    // Unmasked, badly hurt, or its foe is out: home.
    if (t.stage !== BACK && (u.disguisedAs < 0 && T - t.at > 5 || u.hp * 2 < w.units.hpMax(u) || t.foe !== H.foe)) return this.leave(u, t, T);
    if (t.stage === OUT) this.travel(u, t, T);
    else if (t.stage === LOOK) this.watch(u, t, T);
    else if (t.stage === INSIDE) this.visit(u, t, T);
    else {
      if (within(u.p, home, HOME) || T - t.at > 3 * LEG_MOST * (t.route.length + 1)) {
        this.trips.delete(u.id);
        this.restUntil.set(u.id, T + REST);
        this.wear(u, -1);
        return;
      }
      while (t.stop > 0 && within(u.p, t.route[t.stop], NEAR_STOP * 2)) t.stop--;
      if (!u.walking && !u.path && !u.pend) this.go(u, t.stop > 0 ? t.route[t.stop] : home);
    }
  }

  private leave(u: Unit, t: Trip, T: number): void {
    t.stage = BACK;
    t.at = T;
    // The nearest stop of its way here, then back along it.
    let best = 0;
    t.route.forEach((p, k) => { if (d2(p, u.p) < d2(t.route[best], u.p)) best = k; });
    t.stop = Math.max(0, best - 1);
    this.go(u, t.route[t.stop]);
  }

  private travel(u: Unit, t: Trip, T: number): void {
    const H = this.host, w = H.world, there = w.units.villagePos(t.foe);
    if (within(u.p, there, IN_VILLAGE)) {
      t.stage = INSIDE;
      t.at = t.came = T;
      return;
    }
    const next = t.stop + 1 < t.route.length ? t.route[t.stop + 1] : there;
    const reached = within(u.p, t.route[t.stop], NEAR_STOP) || d2(u.p, next) < d2(t.route[t.stop], next);
    if (reached || T - t.at > LEG_MOST) {
      t.late = reached ? 0 : t.late + 1;
      if (t.late > 2) return this.leave(u, t, T);
      // Once on the way, the last stop outside the village: a while on lookout.
      if (reached && !t.watched && t.stop >= t.route.length - 3) {
        t.watched = true;
        t.stage = LOOK;
        t.at = T;
        w.issue({ kind: 'lookout', ids: [u.id], on: true });
        return;
      }
      t.stop++;
      t.at = T;
      this.go(u, t.stop < t.route.length ? t.route[t.stop] : there);
      if (t.stop >= t.route.length) t.stop = t.route.length - 1;
    } else if (!u.walking && !u.path && !u.pend) this.go(u, t.route[t.stop]);
  }

  private watch(u: Unit, t: Trip, T: number): void {
    const w = this.host.world;
    if (u.lookT >= SCOUT.settleTicks && !w.units.marks.some((m) => m.by === u.id)) {
      const foes = this.host.enemiesIn(u.p, SCOUT.markLookoutCm).filter((x) => isWarrior(x) && x.tribe === t.foe % 4);
      if (foes.length >= 2) {
        foes.sort((a, b) => d2(a.p, u.p) - d2(b.p, u.p) || a.id - b.id);
        w.issue({ kind: 'mark', ids: [u.id], unit: foes[0].id });
        this.log.marks++;
      }
    }
    if (T - t.at < WATCH) return;
    t.stage = OUT;
    t.at = T;
    this.go(u, t.route[t.stop]);
  }

  private visit(u: Unit, t: Trip, T: number): void {
    const H = this.host, w = H.world, U = w.units, tribe = u.tribe;
    const knows = (kind: number): boolean => U.secrets.some((k) => k.tribe === tribe && k.of === t.foe && k.kind === kind && k.until - T > SCOUT.secretTicks / 2);
    if (t.target) {
      const b = w.buildings.byId(t.target);
      if (t.lit) {
        if (b && b.state !== DESTROYED && !b.fire && T - t.at < STEAL_MOST) return;
        if (b?.fire) this.log.fires++;
        return this.leave(u, t, T);
      }
      const done = !!b && knows(secretOf(b.type));
      if (!done && b && T - t.at < STEAL_MOST) return;
      if (done) this.log.secrets++;
      else t.failed.push(t.target);
      t.target = 0;
    }
    if (T - t.came > VISIT_MOST) return this.leave(u, t, T);
    const near = w.buildings.list
      .filter((b) => b.state !== DESTROYED && U.villageOfSite(b) === t.foe && !t.failed.includes(b.id) && within(H.pos(b), u.p, 7000))
      .sort((a, b) => d2(H.pos(a), u.p) - d2(H.pos(b), u.p) || a.id - b.id);
    const next = near.find((b) => U.stealable(u, b) && !knows(secretOf(b.type)));
    if (next) {
      t.target = next.id;
      t.at = T;
      w.issue({ kind: 'steal', ids: [u.id], building: next.id });
      return;
    }
    // All it could learn: Ruthless lights a building nobody armed stands by.
    const prize = this.fires && [SECRET_ARMY, SECRET_SPELLS, SECRET_STORES].some(knows)
      ? near.find((b) => (b.type === HUT || isStore(b.type) || (b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE)) && b.progress >= PROGRESS_FULL && !b.fire && !H.enemiesIn(H.pos(b), 1500).some((x) => x.state === ALIVE && isWarrior(x)))
      : undefined;
    if (!prize) return this.leave(u, t, T);
    t.target = prize.id;
    t.lit = true;
    t.at = T;
    w.issue({ kind: 'setFire', id: u.id, building: prize.id });
  }
}
