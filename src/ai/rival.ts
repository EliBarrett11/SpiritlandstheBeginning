/**
 * Step 15a: the computer rival. It plays a village through the same commands a player issues (world.issue), so a
 * match with it replays and stays in lockstep like any other. Pure and deterministic like the rules: integers only,
 * no randomness, no clocks (test/rival15a.test.ts checks the folder like the sim's purity test).
 *
 * It plays fair: it knows the map (where the villages are, as any player does) but picks its targets only from what
 * its tribe sees now (World.vision), and its Spiritcaller casts only at what it sees.
 *
 * Each "think" (every thinkTicks, a different tick for each village) it:
 *  1. keeps its Spiritcaller's spells charging and a few Kin praying;
 *  2. places the next building of its plan when fewer than `sites` are being built (a Hut when the village is nearly
 *     full, otherwise the next lodge, then a Watch Tower on the side facing its foe, then more Huts);
 *  3. trains warriors at its finished lodges until about armyPct of its people are warriors (by the plan's mix);
 *  4. defends: warriors go at enemies seen near the village;
 *  5. attacks in waves: once the wave time has come and enough warriors stand at home, they attack-move to the foe's
 *     village, and its Spiritcaller follows; there they set on the buildings they see;
 *  6. casts: Earthshake on enemy buildings it sees, Sinking Mire under enemy warriors near it, never on its own people.
 */
import type { World } from '../sim/world';
import { isqrt, pointIndex } from '../sim/cube';
import { CIRCLE, DESTROYED, HUT, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, nearestFacing, PROGRESS_FULL, TOWER, WOODPILE, type Building } from '../sim/buildings';
import { COMBAT } from '../sim/economy';
import { ALIVE, CALLER, DO_PRAY, isWarrior, KIN, ORDER_ACT, ORDER_AMOVE, ORDER_ATTACK, ORDER_CAST, ORDER_GUARD, ORDER_NONE, ORDER_TRAIN, ORDER_WANDER, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER, onSphere, unitsFromCm, type Unit } from '../sim/units';
import { LAND, SPELL_MIRE, SPELL_QUAKE, SPELLS, unitsCm } from '../sim/spells';
import { VISION } from '../sim/vision';

export const EASY = 0;
export const NORMAL = 1;
export const HARD = 2;
export const LEVEL_NAMES = ['Easy', 'Normal', 'Hard'] as const;

/** The tuning per difficulty. Times in ticks (10 a second). */
export const RIVAL = [
  { thinkTicks: 30, firstWave: 7200, waveEvery: 3600, waveStart: 4, waveGrow: 2, waveMax: 20, sites: 1, maxHuts: 8, armyPct: 25, prayers: 2, lodges: [LODGE_SHIELD], mix: [0, 100, 0, 0, 0], tower: false, spells: [SPELL_MIRE] },
  { thinkTicks: 20, firstWave: 4800, waveEvery: 3000, waveStart: 6, waveGrow: 2, waveMax: 20, sites: 2, maxHuts: 12, armyPct: 35, prayers: 3, lodges: [LODGE_SHIELD, LODGE_EMBER], mix: [0, 60, 40, 0, 0], tower: true, spells: [SPELL_MIRE, SPELL_QUAKE] },
  { thinkTicks: 10, firstWave: 3000, waveEvery: 2400, waveStart: 8, waveGrow: 2, waveMax: 24, sites: 2, maxHuts: 16, armyPct: 45, prayers: 4, lodges: [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH], mix: [0, 45, 40, 15, 0], tower: true, spells: [SPELL_MIRE, SPELL_QUAKE] },
] as const;

/** Which lodge trains which role. */
const LODGE_OF_ROLE = [-1, LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE];
/** Enemies within this of the village centre are met (cm). */
const DEFEND_CM = 4500;
/** Warriors within this of their own village centre count as at home (cm). */
const HOME_CM = 4000;
/** A wave marches in legs this long (cm), within the paths' search reach. */
const LEG_CM = 8000;
/** Ways round when a leg got nowhere: sideways by this many DETOUR_CM. */
const DETOURS = [0, 1, -1, 2, -2];
const DETOUR_CM = 3000;
/** Route stops every this many grid points (about 3 m each: about 60 m). */
const ROUTE_STEP = 20;
/** A route step may not climb more than this between neighbouring points (cm: about 35 degrees over 3 m). */
const ROUTE_CLIMB_CM = 210;
/** Water deeper than this is not on a route (cm below sea level, the paths' wading limit). */
const ROUTE_DEEP_CM = -90;
/** Kin always kept working (not sent to train). */
const KEEP_KIN = 6;

type V = readonly [number, number, number] | readonly number[];
const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);

/** What a rival did, for the runner and the tests. */
export interface RivalLog {
  placed: number[];
  trained: number;
  waves: number;
  casts: number[];
  defends: number;
  /** Attacks on enemy buildings ordered. */
  raids: number;
  /** Legs of a march ordered. */
  legs: number;
}

export class Rival {
  readonly tune: (typeof RIVAL)[number];
  readonly log: RivalLog = { placed: [], trained: 0, waves: 0, casts: [0, 0, 0, 0, 0, 0], defends: 0, raids: 0, legs: 0 };
  private nextWave: number;
  private waveSize: number;
  /** Ids of the warriors on the current wave. */
  private readonly onWave = new Set<number>();
  private started = false;
  /** The wave's way round (an index into DETOURS) and its lead's distance to the target at the last leg (units). */
  private detour = 0;
  private legDist = 0;
  /** The wave's land route to the foe (sphere positions about ROUTE_STEP points apart) and the next stop on it. */
  private route: [number, number, number][] = [];
  private stop = 0;
  /** Each wave member's position at the last think (stalled: moved less than a metre). */
  private readonly lastPos = new Map<number, number>();
  /** Cost of the last route search (points visited), for the runner. */
  routePoints = 0;
  /** Round-robin start for the placing search (spreads the village). */
  private spin = 0;

  constructor(private readonly world: World, readonly village: number, readonly level: number, readonly foe: number) {
    this.tune = RIVAL[Math.max(EASY, Math.min(HARD, level))];
    this.nextWave = this.tune.firstWave;
    this.waveSize = this.tune.waveStart;
  }

  get tribe(): number {
    return this.village % VISION.tribes;
  }

  /** Call once a tick, before world.step(): thinks on its own ticks. */
  step(): void {
    const w = this.world;
    if ((w.tick + this.village * 7) % this.tune.thinkTicks !== 0) return;
    if (!this.started) {
      this.started = true;
      for (const s of this.tune.spells) w.issue({ kind: 'spellCharge', village: this.village, spell: s, on: true });
    }
    const mine = this.people();
    this.pray(mine);
    this.build(mine);
    this.train(mine);
    const defending = this.defend(mine);
    if (!defending) this.attack(mine);
    this.cast(mine);
  }

  // ---------------------------------------------------------------- what it has
  private people(): { kin: Unit[]; warriors: Unit[]; caller: Unit | null } {
    const kin: Unit[] = [], warriors: Unit[] = [];
    let caller: Unit | null = null;
    for (const u of this.world.units.list) {
      if (u.village !== this.village || u.state !== ALIVE) continue;
      if (u.type === CALLER) caller = u;
      else if (u.type === KIN && isWarrior(u)) warriors.push(u);
      else if (u.type === KIN && u.role === ROLE_KIN) kin.push(u);
    }
    return { kin, warriors, caller };
  }

  private ownBuildings(): Building[] {
    const U = this.world.units;
    return this.world.buildings.list.filter((b) => b.state !== DESTROYED && U.villageOfSite(b) === this.village);
  }

  /** The point of a building's plot corner (for sight and distances). */
  private pointOf(b: Building): number {
    return this.world.units.graph.idOf[b.face][pointIndex(b.i, b.j)];
  }

  private posOf(p: number): [number, number, number] {
    const g = this.world.units.graph;
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  // ---------------------------------------------------------------- 1. prayers
  private pray(m: { kin: Unit[] }): void {
    const praying = m.kin.filter((u) => u.order === ORDER_ACT && u.act === DO_PRAY).length;
    const want = Math.min(this.tune.prayers, Math.max(0, m.kin.length - KEEP_KIN));
    if (praying >= want) return;
    const idle = m.kin.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log).sort((a, b) => a.id - b.id);
    const ids = idle.slice(0, want - praying).map((u) => u.id);
    if (ids.length) this.world.issue({ kind: 'pray', ids });
  }

  // ---------------------------------------------------------------- 2. building
  private build(m: { kin: Unit[] }): void {
    const U = this.world.units;
    const own = this.ownBuildings();
    const sites = own.filter((b) => b.progress < PROGRESS_FULL && (b.type === HUT || (b.type >= LODGE_SHIELD && b.type <= TOWER))).length;
    if (sites >= this.tune.sites || m.kin.length < 4) return;
    const count = (t: number): number => own.filter((b) => b.type === t).length;
    const huts = count(HUT);
    const v = this.village;
    let type = -1;
    if (U.population[v] >= U.housing[v] - 1 && huts < this.tune.maxHuts) type = HUT;
    else {
      for (const t of this.tune.lodges) if (count(t) === 0) { type = t; break; }
      if (type < 0 && this.tune.tower && count(TOWER) === 0 && huts >= 4) type = TOWER;
      if (type < 0 && huts < this.tune.maxHuts && U.population[v] >= U.housing[v] - 3) type = HUT;
    }
    if (type < 0) return;
    const spot = this.findPlot(type);
    if (!spot) return;
    this.world.issue({ kind: 'placeHut', village: v, face: spot.face, i: spot.i, j: spot.j, facing: spot.facing, ids: [], type });
    this.log.placed.push(type);
  }

  /**
   * A plot for a building of this type: round the village centre in square rings (Huts close in, lodges further out,
   * a tower on the side facing the foe), the first that the rules allow. At most 600 tries a think.
   */
  findPlot(type: number): { face: number; i: number; j: number; facing: number } | null {
    const U = this.world.units;
    const c = this.world.terrain.villages[this.village];
    const r0 = type === HUT ? 5 : type === TOWER ? 9 : 7;
    const r1 = type === TOWER ? 15 : 22;
    const foe = U.villagePos(this.foe);
    const g = U.graph;
    let tries = 0;
    let best: { face: number; i: number; j: number; facing: number } | null = null;
    let bestD = 0;
    this.spin = (this.spin + 3) % 4;
    for (let ring = r0; ring <= r1; ring++) {
      for (let a = 0; a < 8 * ring; a++) {
        const side = (Math.trunc(a / (2 * ring)) + this.spin) % 4, k = a % (2 * ring);
        const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
        // Every other cell only (plots need room between them anyway).
        if ((di + dj) & 1) continue;
        const pi = c.i + di, pj = c.j + dj;
        if (pi < 1 || pj < 1 || pi >= 255 || pj >= 255) continue;
        if (++tries > 600) return best;
        const facing = nearestFacing(-di, -dj);
        if (U.canPlaceHut(this.village, c.face, pi, pj, facing, type) !== 'ok') continue;
        const spot = { face: c.face, i: pi, j: pj, facing };
        if (type !== TOWER) return spot;
        const p = g.idOf[c.face][pointIndex(pi, pj)];
        const dd = d2(this.posOf(p), foe);
        if (!best || dd < bestD) {
          best = spot;
          bestD = dd;
        }
      }
      if (best) return best;
    }
    return best;
  }

  // ---------------------------------------------------------------- 3. training
  private train(m: { kin: Unit[]; warriors: Unit[] }): void {
    const w = this.world;
    const own = this.ownBuildings();
    const training = m.kin.filter((u) => u.order === ORDER_TRAIN).length;
    const people = m.kin.length + m.warriors.length;
    const want = Math.trunc((people * this.tune.armyPct) / 100);
    if (m.warriors.length + training >= want || m.kin.length - training <= KEEP_KIN || training >= 2) return;
    // The role furthest below its share of the mix, that has a finished lodge.
    let pick = -1, gap = 0;
    for (let r = ROLE_SHIELD; r <= ROLE_SHADE; r++) {
      if (!this.tune.mix[r]) continue;
      const lodge = own.find((b) => b.type === LODGE_OF_ROLE[r] && b.progress >= PROGRESS_FULL);
      if (!lodge) continue;
      const have = m.warriors.filter((u) => u.role === r).length;
      const g = Math.trunc(((m.warriors.length + 1) * this.tune.mix[r]) / 100) - have;
      if (pick < 0 || g > gap) {
        pick = r;
        gap = g;
      }
    }
    if (pick < 0) return;
    const lodge = own.find((b) => b.type === LODGE_OF_ROLE[pick] && b.progress >= PROGRESS_FULL)!;
    w.issue({ kind: 'trainCall', lodge: lodge.id, count: 1 });
    this.log.trained++;
  }

  // ---------------------------------------------------------------- 4. defending
  /** Enemies it sees now within r (cm) of a point: people of other tribes (not Wanderers). */
  private enemiesNear(at: V, rCm: number): Unit[] {
    const V2 = this.world.vision;
    const r = unitsFromCm(rCm);
    const out: Unit[] = [];
    for (const u of this.world.units.list) {
      if (u.state !== ALIVE || u.tribe === this.tribe || u.role === ROLE_WANDERER || u.point < 0) continue;
      if (u.role === ROLE_SHADE && u.disguisedAs >= 0) continue; // a disguised Shade looks like one of theirs
      if (d2(u.p, at) > r * r || !V2.sees(this.tribe, u.point)) continue;
      out.push(u);
    }
    return out;
  }

  private defend(m: { warriors: Unit[] }): boolean {
    const home = this.world.units.villagePos(this.village);
    const foes = this.enemiesNear(home, DEFEND_CM).filter((u) => u.type === CALLER || isWarrior(u));
    if (!foes.length) return false;
    // Everyone at home goes at the nearest of them (a wave out stays out).
    const ids = m.warriors.filter((u) => !this.onWave.has(u.id) && u.order !== ORDER_ATTACK && !u.foeU && !u.foeB).map((u) => u.id);
    if (!ids.length) return true;
    foes.sort((a, b) => d2(a.p, home) - d2(b.p, home) || a.id - b.id);
    this.world.issue({ kind: 'attackMove', ids, target: [foes[0].p[0], foes[0].p[1], foes[0].p[2]] });
    this.log.defends++;
    return true;
  }

  // ---------------------------------------------------------------- 5. waves
  private attack(m: { warriors: Unit[]; caller: Unit | null }): void {
    const w = this.world;
    const U = w.units;
    for (const id of [...this.onWave]) {
      const u = U.byId(id);
      if (!u || u.state !== ALIVE) this.onWave.delete(id);
    }
    const home = U.villagePos(this.village);
    const target = U.villagePos(this.foe);
    // A wave out there. Searches give up beyond about 150 m (units then walk straight and stop at a steep hill or walk
    // into deep water), so a wave marches along its land route (see route()) stop by stop, about 60 m at a time.
    if (this.onWave.size) {
      const wave = [...this.onWave].map((id) => U.byId(id)!);
      const fighting = (u: Unit): boolean => !!u.foeU || !!u.foeB || !!u.fireB || u.order === ORDER_ATTACK || u.order === ORDER_CAST;
      // Stalled: not fighting and either standing or walking without getting anywhere since the last think.
      const m1 = unitsFromCm(100);
      const idle = wave.filter((u) => {
        const was = this.lastPos.get(u.id);
        const moved = was === undefined || d2(u.p, this.posOfUnitKey(was)) > m1 * m1;
        return !fighting(u) && (u.order === ORDER_NONE || u.order === ORDER_AMOVE) && (!(u.walking || u.path || u.pend) || !moved);
      }).sort((a, b) => a.id - b.id);
      for (const u of wave) this.lastPos.set(u.id, u.point);
      if (idle.length) {
        const ids = idle.map((u) => u.id);
        const lead = idle[0].p;
        const there = d2(lead, target) <= unitsFromCm(2500) ** 2;
        const b = this.nearestSeenBuilding(lead, 4000);
        const fighters = idle.filter((u) => isWarrior(u)).map((u) => u.id);
        if (b && fighters.length) {
          w.issue({ kind: 'attack', ids: fighters, building: b.id });
          this.log.raids++;
        } else if (!there) {
          // The next stop on the route ahead of the lead (stops it has passed are skipped).
          while (this.stop < this.route.length - 1 && d2(lead, this.route[this.stop]) < unitsFromCm(2000) ** 2) this.stop++;
          const goal = this.stop < this.route.length ? this.route[this.stop] : target;
          const dist = isqrt(d2(lead, goal));
          if (this.legDist > 0 && dist > this.legDist - unitsFromCm(300)) this.detour = (this.detour + 1) % DETOURS.length;
          else this.detour = 0;
          this.legDist = dist;
          w.issue({ kind: 'attackMove', ids, target: this.waypoint(lead, goal, DETOURS[this.detour]) });
          this.log.legs++;
        } else {
          // Nothing left to see there: home again.
          w.issue({ kind: 'moveUnits', ids, target: [home[0], home[1], home[2]] });
          for (const u of idle) this.onWave.delete(u.id);
          this.legDist = 0;
        }
      }
    }
    if (w.tick < this.nextWave) return;
    const hr = unitsFromCm(HOME_CM);
    const ready = m.warriors.filter((u) => !this.onWave.has(u.id) && d2(u.p, home) < hr * hr && u.order !== ORDER_ATTACK && !u.foeU && !u.foeB);
    if (ready.length < this.waveSize) return;
    ready.sort((a, b) => a.id - b.id);
    const ids = ready.map((u) => u.id);
    this.detour = 0;
    this.legDist = 0;
    this.route = this.findRoute();
    this.stop = 0;
    this.lastPos.clear();
    w.issue({ kind: 'attackMove', ids, target: this.route.length ? this.route[0] : [target[0], target[1], target[2]] });
    for (const id of ids) this.onWave.add(id);
    // The Spiritcaller goes along (a little behind: she casts when she sees them).
    const c = m.caller;
    if (c && c.order !== ORDER_CAST) this.onWave.add(c.id);
    this.log.waves++;
    this.nextWave = w.tick + this.tune.waveEvery;
    this.waveSize = Math.min(this.tune.waveMax, this.waveSize + this.tune.waveGrow);
  }

  /**
   * A point LEG_CM from `from` towards `to` (or `to` if nearer), moved sideways by `side` x DETOUR_CM (a way round),
   * on the sphere.
   */
  waypoint(from: V, to: V, side: number): [number, number, number] {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const L = isqrt(dx * dx + dy * dy + dz * dz);
    const leg = unitsCm(LEG_CM);
    if (L <= leg && side === 0) return [to[0], to[1], to[2]];
    const k = Math.min(L, leg);
    let q = [from[0] + Math.trunc((dx * k) / Math.max(1, L)), from[1] + Math.trunc((dy * k) / Math.max(1, L)), from[2] + Math.trunc((dz * k) / Math.max(1, L))];
    if (side) {
      // Sideways: from x (to - from), scaled to DETOUR_CM.
      const sx = from[1] * dz - from[2] * dy, sy = from[2] * dx - from[0] * dz, sz = from[0] * dy - from[1] * dx;
      const sl = Math.max(1, isqrt(sx * sx + sy * sy + sz * sz));
      const off = unitsCm(DETOUR_CM) * side;
      q = [q[0] + Math.trunc((sx * off) / sl), q[1] + Math.trunc((sy * off) / sl), q[2] + Math.trunc((sz * off) / sl)];
    }
    return onSphere(q);
  }

  private posOfUnitKey(p: number): [number, number, number] {
    return this.posOf(p);
  }

  /**
   * A land route from home to the foe's village: a breadth-first search over the grid points from the foe's centre,
   * through ground no deeper than the paths wade and no steeper than they climb, until it reaches home; then every
   * ROUTE_STEP-th point back. Empty if there is none (an island apart): then the wave goes straight.
   */
  findRoute(): [number, number, number][] {
    const U = this.world.units;
    const g = U.graph;
    const H = this.world.terrain.heights;
    const h = (p: number): number => H[g.face[p]][g.idx[p]];
    const from = g.nearest(U.villagePos(this.foe), g.locate(U.villagePos(this.foe)));
    const to = g.nearest(U.villagePos(this.village), g.locate(U.villagePos(this.village)));
    const parent = new Int32Array(g.count).fill(-1);
    const q = new Int32Array(g.count);
    let head = 0, tail = 0;
    q[tail++] = from;
    parent[from] = from;
    let found = false;
    while (head < tail) {
      const p = q[head++];
      if (p === to) {
        found = true;
        break;
      }
      const hp = h(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (parent[n] >= 0) continue;
        const hn = h(n);
        if (hn < ROUTE_DEEP_CM || Math.abs(hn - hp) > ROUTE_CLIMB_CM) continue;
        parent[n] = p;
        q[tail++] = n;
      }
    }
    this.routePoints = tail;
    if (!found) return [];
    const out: [number, number, number][] = [];
    let n = 0;
    for (let p = parent[to]; p !== from; p = parent[p]) if (++n % ROUTE_STEP === 0) out.push(this.posOf(p));
    out.push(this.posOf(from));
    return out;
  }

  /** The nearest enemy building (standing) whose plot its tribe sees now, within r (cm), or null. */
  private nearestSeenBuilding(at: V, rCm: number): Building | null {
    const U = this.world.units;
    const r = unitsFromCm(rCm);
    let best: Building | null = null, bd = 0;
    for (const b of this.world.buildings.list) {
      // (Not the Spirit Circle, nor what cannot be hit: woodpiles, bare plots.)
      if (b.state === DESTROYED || b.type === CIRCLE || b.type === WOODPILE || b.progress <= 0 || !((COMBAT.buildingHp[b.type] ?? 0) > 0)) continue;
      const v = U.villageOfSite(b);
      if (v < 0 || v % VISION.tribes === this.tribe) continue;
      const p = this.pointOf(b);
      if (!this.world.vision.sees(this.tribe, p)) continue;
      const dd = d2(this.posOf(p), at);
      if (dd > r * r) continue;
      if (!best || dd < bd || (dd === bd && b.id < best.id)) {
        best = b;
        bd = dd;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- 6. spells
  private cast(m: { warriors: Unit[]; kin: Unit[]; caller: Unit | null }): void {
    const c = m.caller;
    const w = this.world;
    if (!c || c.order === ORDER_CAST) return;
    const T = w.units.spells.tribes[this.village];
    if (!T) return;
    const own = [...m.warriors, ...m.kin, c];
    const clear = (at: V, rCm: number): boolean => {
      const r = unitsFromCm(rCm + 300);
      return !own.some((u) => d2(u.p, at) < r * r);
    };
    // Sinking Mire under a knot of enemy warriors (three or more within 6 m) near her.
    if (T.charges[SPELL_MIRE] > 0) {
      const foes = this.enemiesNear(c.p, SPELLS[SPELL_MIRE].rangeCm + 1000).filter((u) => isWarrior(u));
      const r6 = unitsFromCm(600);
      for (const f of foes) {
        const knot = foes.filter((o) => d2(o.p, f.p) < r6 * r6);
        if (knot.length < 3 || !clear(f.p, LAND.mire.radiusCm)) continue;
        w.issue({ kind: 'cast', id: c.id, spell: SPELL_MIRE, target: [f.p[0], f.p[1], f.p[2]] });
        this.log.casts[SPELL_MIRE]++;
        return;
      }
    }
    // Earthshake on an enemy building she sees, with none of hers in the shaking.
    if (T.charges[SPELL_QUAKE] > 0) {
      const b = this.nearestSeenBuilding(c.p, SPELLS[SPELL_QUAKE].rangeCm + 1000);
      if (b) {
        const at = this.posOf(this.pointOf(b));
        if (clear(at, LAND.quake.knockCm) && !this.ownBuildings().some((o) => d2(this.posOf(this.pointOf(o)), at) < unitsFromCm(LAND.quake.radiusCm + 500) ** 2)) {
          w.issue({ kind: 'cast', id: c.id, spell: SPELL_QUAKE, target: at });
          this.log.casts[SPELL_QUAKE]++;
          return;
        }
      }
    }
    void ORDER_GUARD; void ORDER_AMOVE; void ROLE_EMBER; void ROLE_SINGER;
  }
}
