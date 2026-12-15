/**
 * Step 12b: Kin know what to do. Part 0 is Elliott's case, written before the change (it failed on the 12a rules):
 * 3 Huts and a Shieldbearer lodge with 5 wood, 6 Kin told to chop, then no more orders: everything must finish within
 * 6 game minutes. Part 3: the village's work list, reservations, builder maximums, repair, player orders, the safety net.
 */
import { describe, expect, it } from 'vitest';
import { World, type Command } from '../src/sim/world';
import { DEFAULT_SEED } from '../src/sim/terrain';
import { FINISHED, HEALTH_FULL, HUT, LODGE_SHIELD, PROGRESS_FULL, type Building } from '../src/sim/buildings';
import { ALIVE, JOB_FETCH, JOB_GROUND, KIN, ORDER_BUILD, isWarrior, type Unit } from '../src/sim/units';
import { lodgeSpot } from './train10b.helpers';

const MIN = 600;
const kinOf = (w: World): Unit[] => w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE && !isWarrior(u));
const onPiles = (w: World): number => [...w.woods.pile.values()].reduce((a, b) => a + b, 0);
/** cut + start = carried + on sites (lying and used) + on woodpiles + built in + on the ground. */
function woodBalance(w: World): [number, number] {
  const W = w.woods;
  const carried = w.units.list.reduce((a, u) => a + (u.log ? 1 : 0), 0);
  const sites = w.buildings.list.reduce((a, b) => a + b.siteWood + b.woodUsed, 0);
  return [W.cutTotal + W.startWood, carried + sites + onPiles(w) + W.builtIn + W.ground.length];
}

/** The match start, with the commands kept so a run can be replayed. */
class Run {
  readonly w: World;
  readonly log: { t: number; cmd: Command }[] = [];
  constructor(seed: number, wood: number, readonly kin = 12) {
    this.w = new World(seed);
    this.cmd({ kind: 'setupVillage', village: 0, huts: 3, kin, wood });
    this.w.step();
    this.w.step();
  }
  cmd(c: Command): void {
    this.log.push({ t: this.w.tick, cmd: c });
    this.w.issue(c);
  }
  /** Places a site of type for village 0 (with no Kin selected) and returns it. */
  place(type: number, skip = 0): Building {
    const before = this.w.buildings.list.length;
    this.cmd({ kind: 'placeHut', village: 0, ...lodgeSpot(this.w, type, 0, skip), ids: [], type });
    this.w.step();
    const b = this.w.buildings.list[before];
    if (!b || b.type !== type) throw new Error('not placed');
    return b;
  }
}

/** The tree nearest p with room and standing, as a player would click. */
function treeNear(w: World, p: readonly number[], minD = 0): number {
  let best = -1, bd = Infinity;
  for (let k = 0; k < w.trees.count; k++) {
    if (!w.woods.room(k) || w.woods.state[k] !== 0) continue;
    const d = (w.trees.pos[k * 3] - p[0]) ** 2 + (w.trees.pos[k * 3 + 1] - p[1]) ** 2 + (w.trees.pos[k * 3 + 2] - p[2]) ** 2;
    if (d < minD * minD) continue;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/**
 * Invariants, every tick: wood conserved; no site over-supplied (on it + used + on the way <= needed); woodpile
 * fetchers never more than its logs; no loose log claimed twice; builders never over a site's maximum.
 */
function check(w: World, sites: Building[], waits: Map<number, number>): void {
  const U = w.units;
  const [a, b] = woodBalance(w);
  if (a !== b) throw new Error(`wood not conserved at tick ${w.tick}: ${a} vs ${b}`);
  for (const s of w.buildings.list) {
    if (U.siteOpen(s) && s.woodUsed + s.siteWood + s.incoming > s.woodNeed) throw new Error(`site ${s.id} over-supplied at ${w.tick}: used ${s.woodUsed} on ${s.siteWood} coming ${s.incoming} of ${s.woodNeed}; ` + U.list.filter((u) => u.dest === s.id || u.forSite === s.id || u.site === s.id).map((u) => `${u.id} o${u.order} j${u.job} log${u.log} dest${u.dest} for${u.forSite} site${u.site} car${u.carrier}`).join(' | '));
    if ((U.siteOpen(s) || U.repairable(s)) && U.crewOf(s.id) > U.maxCrew(s)) throw new Error(`site ${s.id} has ${U.crewOf(s.id)} builders (most ${U.maxCrew(s)})`);
  }
  const pile = U.piles[0];
  const fetchers = U.list.filter((u) => u.village === 0 && u.order === ORDER_BUILD && u.job === JOB_FETCH).length;
  if (pile && fetchers > (w.woods.pile.get(pile.id) ?? 0)) throw new Error(`${fetchers} fetchers for ${w.woods.pile.get(pile.id)} logs at ${w.tick}`);
  const claims = new Set<number>();
  for (const u of U.list) {
    if (u.job !== JOB_GROUND || !u.groundId) continue;
    if (claims.has(u.groundId)) throw new Error(`log ${u.groundId} fetched twice`);
    claims.add(u.groundId);
  }
  // Safety net: a site that needs wood while free wood lies on the woodpile gets a fetcher within 10 s.
  for (const s of sites) {
    const waiting = U.needOf(s) > 0 && U.pileFree(0) > 0;
    const t = waiting ? (waits.get(s.id) ?? 0) + 1 : 0;
    waits.set(s.id, t);
    if (t > 100) throw new Error(`site ${s.id} waited over 10 s for a fetcher with ${U.pileFree(0)} free logs (tick ${w.tick})`);
  }
}

/** Part 0: Elliott's case. */
function elliottsCase(seed: number): { r: Run; sites: Building[]; doneAt: number } {
  const r = new Run(seed, 5);
  const w = r.w;
  const sites = [r.place(HUT, 0), r.place(HUT, 3), r.place(HUT, 6), r.place(LODGE_SHIELD, 0)];
  const pile = w.units.piles[0]!;
  const waits = new Map<number, number>();
  // The builders use up the wood.
  for (let t = 0; t < 3000 && (w.woods.pile.get(pile.id) ?? 0) > 0; t++) {
    w.step();
    check(w, sites, waits);
  }
  for (let t = 0; t < 100; t++) w.step();
  const ids = kinOf(w).sort((a, b) => a.id - b.id).slice(0, 6).map((u) => u.id);
  r.cmd({ kind: 'chop', ids, tree: treeNear(w, pile.drop) });
  let doneAt = -1;
  for (let t = 1; t <= 6 * MIN; t++) {
    w.step();
    check(w, sites, waits);
    if (doneAt < 0 && sites.every((b) => b.progress >= PROGRESS_FULL)) doneAt = t;
  }
  return { r, sites, doneAt };
}

describe('step 12b: Kin know what to do', () => {
  it('Part 0, Elliott\'s case: 3 Huts and a Shieldbearer lodge on 5 wood, 6 Kin told to chop, no more orders: all finish within 6 minutes', () => {
    for (const seed of [1, 2]) {
      const { doneAt } = elliottsCase(seed);
      console.info(`Elliott's case, seed ${seed}: all four finished ${(doneAt / 10).toFixed(0)} s after the chop order`);
      expect(doneAt).toBeGreaterThan(0);
    }
  });

  it('no orders at all: 0 wood, 2 Huts placed: they are built by chopping within 6 minutes; wood conserved, nothing over-delivered', () => {
    const r = new Run(3, 0);
    const sites = [r.place(HUT, 0), r.place(HUT, 4)];
    const waits = new Map<number, number>();
    let doneAt = -1;
    for (let t = 1; t <= 6 * MIN && doneAt < 0; t++) {
      r.w.step();
      check(r.w, sites, waits);
      if (sites.every((b) => b.progress >= PROGRESS_FULL)) doneAt = t;
    }
    console.info(`No orders, 0 wood: both Huts finished at ${(doneAt / 10).toFixed(0)} s`);
    expect(doneAt).toBeGreaterThan(0);
  });

  it('the game\'s default seed: 3 Huts and a Shieldbearer lodge on 5 wood, no orders at all: all finish within 8 minutes', () => {
    const r = new Run(DEFAULT_SEED, 5);
    const sites = [r.place(HUT, 0), r.place(HUT, 3), r.place(HUT, 6), r.place(LODGE_SHIELD, 0)];
    const waits = new Map<number, number>();
    let doneAt = -1;
    for (let t = 1; t <= 8 * MIN && doneAt < 0; t++) {
      r.w.step();
      check(r.w, sites, waits);
      if (sites.every((b) => b.progress >= PROGRESS_FULL)) doneAt = t;
    }
    console.info(`Default seed, no orders: all four finished at ${(doneAt / 10).toFixed(0)} s`);
    expect(doneAt).toBeGreaterThan(0);
  });

  it('builder maximums: 30 idle Kin, 3 small Huts with all their wood: exactly 12 take jobs; with the switch off, none do', () => {
    for (const on of [true, false]) {
      const r = new Run(4, 0, 30);
      if (!on) r.cmd({ kind: 'setBusy', village: 0, on: false });
      r.w.step();
      const sites = [r.place(HUT, 0), r.place(HUT, 4), r.place(HUT, 8)];
      // All the wood is there (no fetching to do; a log already on its way is counted).
      for (const b of sites) {
        const add = b.woodNeed - b.woodUsed - b.siteWood - b.incoming;
        b.siteWood += add;
        r.w.woods.startWood += add;
      }
      let most = 0;
      for (let t = 0; t < 60; t++) {
        r.w.step();
        check(r.w, sites, new Map());
        most = Math.max(most, kinOf(r.w).filter((u) => u.self).length);
      }
      const working = sites.reduce((a, b) => a + r.w.units.crewOf(b.id), 0);
      const self = kinOf(r.w).filter((u) => u.self).length;
      console.info(`switch ${on ? 'on' : 'off'}: ${working} building (${self} on their own)`);
      if (on) expect(working).toBe(12);
      else {
        expect(most).toBe(0);
        expect(working).toBe(9); // only the 3 sent by each placement
      }
    }
  });

  it('repair: a damaged Hut is mended with wood fetched from the woodpile, 1 log per 100 health', () => {
    const r = new Run(5, 10);
    for (let t = 0; t < 30; t++) r.w.step();
    const hut = r.w.buildings.list.find((b) => b.type === HUT && b.progress >= PROGRESS_FULL)!;
    r.cmd({ kind: 'damage', id: hut.id });
    r.cmd({ kind: 'damage', id: hut.id });
    r.w.step();
    expect(hut.health).toBe(HEALTH_FULL - 500);
    const before = onPiles(r.w);
    for (let t = 0; t < 2 * MIN && hut.health < HEALTH_FULL; t++) {
      r.w.step();
      check(r.w, [], new Map());
    }
    expect(hut.health).toBe(HEALTH_FULL);
    expect(hut.state).toBe(FINISHED);
    expect(before - onPiles(r.w)).toBe(5);
  });

  it('a Hut damaged while it grows finishes into a repair with no more than half its builders', () => {
    const r = new Run(8, 30, 20);
    for (let t = 0; t < 30; t++) r.w.step();
    const hut = r.w.buildings.list.find((b) => b.type === HUT && b.progress >= PROGRESS_FULL)!;
    // The rules' own growth start (as a full Hut that has waited does), with the wood on the woodpile.
    r.w.buildings.startGrowth(hut);
    r.w.step();
    r.cmd({ kind: 'damage', id: hut.id });
    let most = 0;
    for (let t = 0; t < 3 * MIN && (hut.progress < PROGRESS_FULL || hut.health < HEALTH_FULL); t++) {
      r.w.step();
      check(r.w, [], new Map());
      if (r.w.units.repairable(hut)) most = Math.max(most, r.w.units.list.filter((u) => u.order === ORDER_BUILD && u.site === hut.id && !u.carrier).length);
    }
    expect(hut.health).toBe(HEALTH_FULL);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(r.w.units.maxCrew(hut));
  });

  it('player orders win: an ordered chopper\'s logs go to the needy site nearest its tree, however far', () => {
    const r = new Run(6, 0);
    r.cmd({ kind: 'setBusy', village: 0, on: false });
    r.w.step();
    const b = r.place(HUT, 0);
    const c = r.w.units.villagePos(0);
    const far = treeNear(r.w, c, farUnits(r.w));
    const cutter = kinOf(r.w).filter((u) => u.order !== ORDER_BUILD)[0];
    r.cmd({ kind: 'chop', ids: [cutter.id], tree: far });
    let got = false;
    for (let k = 0; k < 4 * MIN && !got; k++) {
      r.w.step();
      check(r.w, [], new Map());
      got = b.siteWood + b.woodUsed > 0;
    }
    expect(got).toBe(true);
    expect(onPiles(r.w)).toBe(0);
  });

  it('a recorded run (Elliott\'s case) replayed gives the same checksums', () => {
    const record = (): number[] => {
      const r = new Run(7, 5);
      const sums: number[] = [];
      r.place(HUT, 0);
      r.place(LODGE_SHIELD, 0);
      for (let t = 0; t < 2 * MIN; t++) {
        if (t === 400) r.cmd({ kind: 'chop', ids: kinOf(r.w).slice(0, 4).map((u) => u.id), tree: treeNear(r.w, r.w.units.villagePos(0)) });
        if (t === 700) r.cmd({ kind: 'damage', id: r.w.buildings.list.find((b) => b.type === HUT && b.progress >= PROGRESS_FULL)!.id });
        r.w.step();
        sums.push(r.w.checksum());
      }
      return sums;
    };
    expect(record()).toEqual(record());
  });
});

/** 45 m in sphere units (the old 40 m limit, and then some). */
function farUnits(w: World): number {
  const c = w.units.villagePos(0);
  const r = Math.hypot(c[0], c[1], c[2]);
  return Math.round((r * 45) / 200);
}
