/**
 * Step 9b: placing and building Huts by Kin, wood to sites, housing, births, growth and the Busy village option.
 */
import { describe, expect, it } from 'vitest';
import { World, type Command } from '../src/sim/world';
import { FINISHED, HUT, PROGRESS_FULL, SIZE_MEDIUM, type Building } from '../src/sim/buildings';
import { ALIVE, KIN, ORDER_BUILD, ORDER_CHOP, ORDER_HAUL, ORDER_NONE, ORDER_WANDER } from '../src/sim/units';
import { BUILD } from '../src/sim/economy';
import { T_FULL, T_GONE } from '../src/sim/wood';

const onPiles = (w: World): number => [...w.woods.pile.values()].reduce((a, b) => a + b, 0);
const carried = (w: World): number => w.units.list.reduce((a, u) => a + (u.log ? 1 : 0), 0);
const onSites = (w: World): number => w.buildings.list.reduce((a, b) => a + b.siteWood + b.woodUsed, 0);
/** Wood is conserved: cut + start = carried + on sites (lying and used) + on woodpiles + built into finished sizes + on the ground. */
function woodBalance(w: World): [number, number] {
  const W = w.woods;
  return [W.cutTotal + W.startWood, carried(w) + onSites(w) + onPiles(w) + W.builtIn + W.ground.length];
}
const mine = (w: World, v = 0) => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);
const huts = (w: World, v = 0): Building[] => w.buildings.list.filter((b) => b.type === HUT && w.units.villageOfSite(b) === v);

/** The match start for village 0 (two ticks so it has run). */
function matchWorld(seed = 1, kin = 12, wood = 5, hutCount = 3): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: hutCount, kin, wood });
  // Step 12b: these check the 9b / 10a rules themselves, with Kin working on their own switched off.
  w.issue({ kind: 'setBusy', village: 0, on: false });
  w.step();
  w.step();
  return w;
}

/** A spot for a Hut plot in village v's area (ring by ring out from the centre), facing the centre; avoid: plots with trees. */
function spot(w: World, v = 0, from = 5, noTrees = true, skip = 0): { face: number; i: number; j: number; facing: number } {
  const c = w.terrain.villages[v];
  let n = 0;
  for (let r = from; r < 24; r++)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const facing = (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
        if (w.units.canPlaceHut(v, c.face, c.i + di, c.j + dj, facing) !== 'ok') continue;
        if (noTrees && w.buildings.check(c.face, c.i + di, c.j + dj, facing).result !== 'ok') continue;
        if (n++ < skip) continue;
        return { face: c.face, i: c.i + di, j: c.j + dj, facing };
      }
  throw new Error('no spot');
}

function placeAndRun(w: World, ids: number[], ticks: number, s = spot(w)): Building {
  const before = w.buildings.list.length;
  w.issue({ kind: 'placeHut', village: 0, ...s, ids });
  w.step();
  const b = w.buildings.list[before];
  expect(b).toBeDefined();
  for (let t = 0; t < ticks && b.progress < PROGRESS_FULL; t++) w.step();
  return b;
}

describe('Step 9b: placing Huts', () => {
  it('placement checks slope, water, the village area, overlap and the walkway', () => {
    const w = matchWorld();
    const c = w.terrain.villages[0];
    const reasons = new Set<string>();
    // Around village 0 (and well beyond it) every reason turns up.
    for (let di = -40; di <= 40; di += 1)
      for (let dj = -40; dj <= 40; dj += 1) {
        const i = c.i + di, j = c.j + dj;
        if (i < 3 || j < 3 || i > 125 || j > 125) continue;
        reasons.add(w.units.canPlaceHut(0, c.face, i, j, 0));
      }
    for (const r of ['ok', 'area', 'occupied', 'walkway']) expect(reasons.has(r), r).toBe(true);
    expect(reasons.has('steep') || reasons.has('level'), 'steep').toBe(true);
    // Water: somewhere on the planet the shore refuses a plot.
    let water = false;
    for (let f = 0; f < 6 && !water; f++)
      for (let i = 4; i < 124 && !water; i += 3)
        for (let j = 4; j < 124 && !water; j += 3) if (w.buildings.check(f, i, j, 0, true).result === 'water') water = true;
    expect(water).toBe(true);
    // On an existing Hut: occupied; one cell off its side: the walkway rule.
    const h = huts(w)[0];
    expect(w.units.canPlaceHut(0, h.face, h.i, h.j, h.facing)).toBe('occupied');
    // A plot in another village's area is refused for village 0.
    const c1 = w.terrain.villages[1];
    expect(w.units.canPlaceHut(0, c1.face, c1.i + 6, c1.j, 0)).not.toBe('ok');
    // A refused plot is not placed.
    const n = w.buildings.list.length;
    w.issue({ kind: 'placeHut', village: 0, face: h.face, i: h.i, j: h.j, facing: h.facing, ids: [] });
    w.step();
    expect(w.buildings.list.length).toBe(n);
  });

  it('a small Hut needs 5 wood: with 4 it waits at the roof; the fifth log finishes it', () => {
    const w = matchWorld(1, 12, 4);
    const ids = mine(w).slice(0, 3).map((u) => u.id);
    const b = placeAndRun(w, ids, 3000);
    expect(b.progress).toBeLessThan(PROGRESS_FULL);
    expect(b.woodUsed).toBe(4);
    expect(b.progress).toBe(749);
    // One more log on the woodpile: they fetch it and finish.
    const pile = w.units.piles[0]!;
    w.woods.addStart(pile.id, 0, 1);
    for (let t = 0; t < 2000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.state).toBe(FINISHED);
    expect(b.woodUsed).toBe(BUILD.hutWood[0]);
    // The builders went back to village life.
    for (const u of w.units.list.filter((x) => ids.includes(x.id))) expect(u.order === ORDER_WANDER || u.order === ORDER_NONE).toBe(true);
  });

  it('one Kin builds a small Hut in about 40 s of work; four (the most, step 12b) are about 3.25 times as fast', () => {
    const time = (n: number): number => {
      const w = matchWorld(3, 12, 20);
      const ids = mine(w).slice(0, n).map((u) => u.id);
      const b = placeAndRun(w, ids, 4000);
      expect(b.state).toBe(FINISHED);
      return b.work / BUILD.crewRate[1];
    };
    // Work ticks done: the same total for any crew (the rate per builder falls off).
    expect(Math.abs(time(1) - BUILD.workTicks[0])).toBeLessThan(2);
    expect(BUILD.crewRate[4] / BUILD.crewRate[1]).toBe(3.25);
  });

  it('trees on a plot are felled first, their logs go to the site, and the stumps are dug out', () => {
    const w = matchWorld(1, 12, 0);
    // (Step 16b: the old wide area, out to the trees; territory is tested in match16b.)
    w.issue({ kind: 'openLand', village: 0, on: true });
    w.step();
    const c = w.terrain.villages[0];
    let s: { face: number; i: number; j: number; facing: number } | null = null;
    for (let r = 6; r < 22 && !s; r++)
      for (let di = -r; di <= r && !s; di++)
        for (const dj of [-r, r]) {
          const ok = w.units.canPlaceHut(0, c.face, c.i + di, c.j + dj, 0) === 'ok';
          if (ok && w.buildings.check(c.face, c.i + di, c.j + dj, 0).result === 'tree') {
            s = { face: c.face, i: c.i + di, j: c.j + dj, facing: 0 };
            break;
          }
        }
    expect(s).not.toBeNull();
    const ids = mine(w).slice(0, 4).map((u) => u.id);
    w.issue({ kind: 'placeHut', village: 0, ...s!, ids });
    w.step();
    const b = w.buildings.list[w.buildings.list.length - 1];
    const marked = [...b.trees];
    expect(marked.length).toBeGreaterThan(0);
    for (let t = 0; t < 4000 && b.levelWork === 0; t++) {
      w.step();
      const [a, z] = woodBalance(w);
      expect(z).toBe(a);
    }
    for (const t of marked) expect(w.woods.state[t]).toBe(T_GONE);
    // The logs went to the site (5 at most; the rest to the woodpile).
    expect(b.siteWood + b.woodUsed + b.incoming).toBeGreaterThan(0);
    // (A tree is 4 logs; a Hut needs 5: one more on the woodpile.)
    w.woods.addStart(w.units.piles[0]!.id, 0, 5);
    for (let t = 0; t < 4000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.state).toBe(FINISHED);
  });

  it('cancel: the delivered wood is carried back to the woodpile; the Kin go back to village life', () => {
    // No Huts at the start (so the wood coming back doesn't go into one growing).
    const w = matchWorld(1, 12, 5, 0);
    const ids = mine(w).slice(0, 3).map((u) => u.id);
    const b = placeAndRun(w, ids, 700);
    expect(b.progress).toBeGreaterThan(0);
    expect(b.progress).toBeLessThan(PROGRESS_FULL);
    const id = b.id;
    w.issue({ kind: 'cancelSite', id });
    w.step();
    expect(w.buildings.byId(id)).toBeUndefined();
    expect(w.units.list.some((u) => u.order === ORDER_HAUL)).toBe(true);
    for (let t = 0; t < 3000; t++) {
      w.step();
      const [a, z] = woodBalance(w);
      expect(z).toBe(a);
    }
    // Step 64h: the Old Giant's dropped logs lie by its roots until someone fetches them.
    expect(w.woods.ground.filter((g) => !w.woods.oldDrops.includes(g.id)).length).toBe(0);
    expect(w.woods.wood[0]).toBe(5);
    for (const u of w.units.list.filter((x) => ids.includes(x.id))) expect(u.order === ORDER_WANDER || u.order === ORDER_NONE).toBe(true);
  });
});

describe('Step 9b: housing, births and growth', () => {
  it('no Kin lives in two Huts and no Hut is over capacity; births stop below housing + 2 and at the cap', () => {
    const w = matchWorld(1, 12, 0);
    for (let t = 0; t < 3000; t++) {
      w.step();
      if (t % 50 || t < 20) continue;
      const count = new Map<number, number>();
      for (const u of mine(w)) if (u.homeId) count.set(u.homeId, (count.get(u.homeId) ?? 0) + 1);
      for (const b of huts(w)) expect(count.get(b.id) ?? 0).toBeLessThanOrEqual(w.units.capOf(b));
      expect(mine(w).length).toBeLessThanOrEqual(w.units.housing[0] + BUILD.birthSlack);
    }
    // 3 small Huts (12) and no wood to grow: 12 + 2 Kin, no more.
    expect(mine(w).length).toBe(12 + BUILD.birthSlack);
    // A big village at the cap: no births.
    const w2 = matchWorld(1, 100, 0, 30);
    expect(w2.units.list.length).toBe(100);
    for (let t = 0; t < 1200; t++) w2.step();
    expect(mine(w2).length).toBe(BUILD.popCap);
  });

  it('after the Huts grow (none full any more), births go on until housing + 2', () => {
    // Every start Hut grows to medium: 21 places, 15 Kin spread over three Huts with room.
    // Step 39: 20 minutes (births are slower).
    const w = matchWorld(1, 12, 30);
    for (let t = 0; t < 12000; t++) w.step();
    expect(huts(w).every((b) => b.size >= SIZE_MEDIUM)).toBe(true);
    expect(mine(w).length).toBe(w.units.housing[0] + BUILD.birthSlack);
  });

  it('a birth: the new Kin steps out of a full Hut\'s door, every 2 min 40 s for a small Hut (step 39)', () => {
    const w = matchWorld(1, 12, 0);
    for (let t = 0; t < BUILD.birthTicks[0] + 100 && !w.units.births.length; t++) w.step();
    expect(w.units.births.length).toBeGreaterThan(0);
    const birth = w.units.births[0];
    const u = w.units.byId(birth.id)!;
    expect(u.born).toBeGreaterThan(0);
    const b = w.buildings.byId(birth.hut)!;
    const door = w.units.info(b).door;
    expect(Math.hypot(u.p[0] - door[0], u.p[1] - door[1], u.p[2] - door[2])).toBeLessThan(1722 * 3);
    // The first births come one small Hut's birth time after the start (the Huts are full from the start).
    expect(birth.tick).toBeGreaterThanOrEqual(BUILD.birthTicks[0] - 10);
    expect(birth.tick).toBeLessThanOrEqual(BUILD.birthTicks[0] + 20);
  });

  it('growth needs the full time and the wood: small to medium only with 4 logs on the woodpile', () => {
    const w = matchWorld(1, 12, 0, 3);
    for (let t = 0; t < 1500; t++) w.step();
    // Full for over 60 s, but no wood: no growth.
    expect(huts(w).every((b) => b.size === 0 && b.fromSize < 0)).toBe(true);
    const pile = w.units.piles[0]!;
    w.woods.addStart(pile.id, 0, 4);
    for (let t = 0; t < 20; t++) w.step();
    const growing = huts(w).filter((b) => b.fromSize >= 0);
    expect(growing.length).toBe(1);
    // Its residents build it (they fetch the wood); it ends medium, with 7 places.
    const g = growing[0];
    expect(w.units.list.some((u) => u.order === ORDER_BUILD && u.site === g.id && u.homeId === g.id)).toBe(true);
    for (let t = 0; t < 3000 && g.fromSize >= 0; t++) w.step();
    expect(g.size).toBe(SIZE_MEDIUM);
    expect(g.state).toBe(FINISHED);
    expect(w.units.capOf(g)).toBe(BUILD.houses[1]);
    // A Hut just finished is not full long enough to grow again at once.
    expect(g.fullSince === -1 || w.tick - g.fullSince < BUILD.growFullTicks[1]).toBe(true);
  });

  it('Kin work on their own off: idle Kin never work on their own; on: they build the plot and chop for it when there is no wood', () => {
    const run = (busy: boolean): { built: number; chopped: number; b: Building; most: number } => {
      const w = matchWorld(1, 12, 0, 0);
      if (busy) w.issue({ kind: 'setBusy', village: 0, on: true });
      w.issue({ kind: 'placeHut', village: 0, ...spot(w), ids: [mine(w)[0].id] });
      w.step();
      // The one builder is sent away: the plot has nobody.
      w.issue({ kind: 'wander', ids: [mine(w)[0].id], on: true });
      let built = 0, chopped = 0, most = 0;
      for (let t = 0; t < 1500; t++) {
        w.step();
        // Step 10b: at 3.3 m/s the Hut is finished and starts growing within the run, so keep the most progress seen.
        most = Math.max(most, w.buildings.list[w.buildings.list.length - 1].progress);
        for (const u of mine(w)) {
          if (u.order === ORDER_BUILD) built++;
          if (u.order === ORDER_CHOP || u.forSite) chopped++;
        }
      }
      return { built, chopped, b: w.buildings.list[w.buildings.list.length - 1], most };
    };
    const off = run(false);
    expect(off.built).toBe(0);
    expect(off.chopped).toBe(0);
    const on = run(true);
    expect(on.built).toBeGreaterThan(0);
    expect(on.chopped).toBeGreaterThan(0);
    expect(on.most).toBeGreaterThan(0);
  });

  it('a recorded command list replayed gives the same checksums', () => {
    const record = (): number[] => {
      const w = new World(5);
      const sums: number[] = [];
      w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
      w.issue({ kind: 'spawnKin', village: 1, count: 40, wander: true });
      for (let t = 0; t < 1500; t++) {
        if (t === 5) w.issue({ kind: 'placeHut', village: 0, ...spot(w), ids: [] });
        if (t === 8) w.issue({ kind: 'chop', ids: mine(w).slice(5, 9).map((u) => u.id), tree: nearestTree(w) });
        if (t === 300) w.issue({ kind: 'setBusy', village: 0, on: true });
        if (t === 600) w.issue({ kind: 'placeHut', village: 0, ...spot(w, 0, 5, true, 2), ids: [] });
        if (t === 900) {
          const s = w.buildings.list[w.buildings.list.length - 1];
          w.issue({ kind: 'cancelSite', id: s.id });
        }
        w.step();
        sums.push(w.checksum());
      }
      return sums;
    };
    expect(record()).toEqual(record());
  });
});

function nearestTree(w: World): number {
  const c = w.units.villagePos(0);
  let best = -1, bd = Infinity;
  for (let t = 0; t < w.trees.count; t++) {
    if (w.woods.state[t] !== T_FULL) continue;
    const d = (w.trees.pos[t * 3] - c[0]) ** 2 + (w.trees.pos[t * 3 + 1] - c[1]) ** 2 + (w.trees.pos[t * 3 + 2] - c[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/** The scripted player of the economy test: keeps 6 Kin chopping, and puts down a new plot when housing runs short. */
export function economyRun(seed: number, maxTicks: number, each?: (w: World, t: number) => void): { w: World; reached: number; curve: { min: number; kin: number; housing: number; wood: number }[] } {
  const w = matchWorld(seed);
  const choppers = 6;
  const curve: { min: number; kin: number; housing: number; wood: number }[] = [];
  let reached = -1;
  for (let t = 0; t < maxTicks; t++) {
    if (t % 50 === 0) {
      const my = mine(w);
      const chopping = my.filter((u) => u.order === ORDER_CHOP).length;
      const idle = my.filter((u) => (u.order === ORDER_WANDER || u.order === ORDER_NONE) && !u.log && u.homeId);
      if (chopping < choppers && idle.length) {
        const tree = nearestTree(w);
        if (tree >= 0) w.issue({ kind: 'chop', ids: idle.slice(0, choppers - chopping).map((u) => u.id), tree });
      }
      const open = huts(w).filter((b) => b.kin && b.progress < PROGRESS_FULL && b.fromSize < 0).length;
      if (open < 1 && w.units.housing[0] - w.units.population[0] < 4 && t > 10) w.issue({ kind: 'placeHut', village: 0, ...spot(w), ids: [] } as Command);
    }
    each?.(w, t);
    w.step();
    if (t % 600 === 0) curve.push({ min: t / 600, kin: mine(w).length, housing: w.units.housing[0], wood: w.woods.wood[0] });
    if (reached < 0 && mine(w).length >= 40) reached = t;
    if (reached >= 0 && t > reached + 600) break;
  }
  return { w, reached, curve };
}

describe('Step 9b: the economy', () => {
  it('from the match start, a scripted player reaches 40 Kin in under 22 minutes of game time (step 39: slower births; about 18); wood is conserved', () => {
    let worst = 0;
    const { reached, curve } = economyRun(1, 22 * 600, (w, t) => {
      if (t % 25) return;
      const [a, z] = woodBalance(w);
      worst = Math.max(worst, Math.abs(a - z));
    });
    console.info('[economy] 40 Kin at', (reached / 600).toFixed(2), 'min; curve', JSON.stringify(curve));
    expect(worst).toBe(0);
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(22 * 600);
  });
});

describe('step 9b: the ground redo round a levelled plot', () => {
  it('re-reading one region gives the same height field as a full rebuild', async () => {
    const { HeightField } = await import('../src/render/terrainMath');
    const w = matchWorld(3, 12, 5, 0);
    const hfA = new HeightField(w.terrain);
    const hfB = new HeightField(w.terrain);
    const c = w.terrain.villages[0];
    let p: Building | string = 'none';
    for (let d = 6; d < 20 && typeof p === 'string'; d++)
      for (const [di, dj] of [[d, 0], [0, d], [-d, 0], [0, -d], [d, d], [-d, -d]])
        if (typeof p === 'string' && w.buildings.check(c.face, c.i + di, c.j + dj, 0, true).result === 'ok') p = w.buildings.placeSite(c.face, c.i + di, c.j + dj, 0, 0);
    expect(typeof p).not.toBe('string');
    const b = p as Building;
    for (let s = 1; s <= BUILD.levelSteps; s++) w.buildings.levelSite(b, s);
    const e = w.buildings.edits[w.buildings.edits.length - 1];
    hfA.rebuild(w.terrain, w.buildings.plotPoints);
    hfB.rebuildRegion(w.terrain, w.buildings.plotPoints, e.face, e.i0, e.j0, e.i1, e.j1);
    let worst = 0, worstSteep = 0;
    for (let k = 0; k < hfA.h[e.face].length; k++) {
      worst = Math.max(worst, Math.abs(hfA.h[e.face][k] - hfB.h[e.face][k]));
      worstSteep = Math.max(worstSteep, Math.abs(hfA.steep[e.face][k] - hfB.steep[e.face][k]));
    }
    expect(worst).toBeLessThan(1e-4);
    expect(worstSteep).toBeLessThan(1e-4);
  });
});
