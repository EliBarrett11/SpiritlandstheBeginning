import { describe, expect, it } from 'vitest';
import { World, type Command } from '../src/sim/world';
import { JOB_CUT, ORDER_CHOP, ORDER_MOVE, ORDER_WANDER, type Unit } from '../src/sim/units';
import { ECONOMY, PATHING } from '../src/sim/economy';
import { T_FALLEN, T_FULL, T_SAPLING, T_STUMP } from '../src/sim/wood';
import { WOODPILE } from '../src/sim/buildings';
import { pointIndex } from '../src/sim/cube';

/** The full tree nearest village v's centre (and the next ones out), by distance. */
function treesNear(w: World, v: number, n: number): number[] {
  const c = w.units.villagePos(v);
  const out: [number, number][] = [];
  for (let t = 0; t < w.trees.count; t++) {
    const d = (w.trees.pos[t * 3] - c[0]) ** 2 + (w.trees.pos[t * 3 + 1] - c[1]) ** 2 + (w.trees.pos[t * 3 + 2] - c[2]) ** 2;
    out.push([d, t]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, n).map(([, t]) => t);
}

const kinOf = (w: World, ids: number[]): Unit[] => w.units.list.filter((u) => ids.includes(u.id));
const carried = (w: World): number => w.units.list.reduce((a, u) => a + (u.log ? 1 : 0), 0);
const onPiles = (w: World): number => [...w.woods.pile.values()].reduce((a, b) => a + b, 0);

describe('Step 9a: commands, chopping and wood', () => {
  it('every village has one woodpile in the rules, next to its centre', () => {
    const w = new World(1);
    const piles = w.buildings.list.filter((b) => b.type === WOODPILE);
    expect(piles.length).toBe(w.terrain.villages.length);
    w.step();
    for (let v = 0; v < w.terrain.villages.length; v++) expect(w.units.piles[v]).not.toBeNull();
  });

  it('commands go through the queue with the input delay', () => {
    const w = new World(2);
    w.issue({ kind: 'spawnKin', village: 0, count: 6, wander: true });
    w.step();
    const ids = w.units.list.map((u) => u.id);
    const tree = treesNear(w, 0, 1)[0];
    const q = w.issue({ kind: 'chop', ids, tree });
    expect(q.tick).toBe(w.tick + 1);
    // Not applied until its tick.
    expect(kinOf(w, ids).every((u) => u.order === ORDER_WANDER)).toBe(true);
    w.step();
    expect(kinOf(w, ids).every((u) => u.order === ORDER_CHOP)).toBe(true);
  });

  it('a recorded command list replayed gives the same checksum at every tick', () => {
    const script: { at: number; cmd: (w: World) => Command }[] = [];
    const record = (seed: number): number[] => {
      const w = new World(seed);
      const sums: number[] = [];
      w.issue({ kind: 'spawnKin', village: 0, count: 50, wander: true });
      for (let t = 0; t < 900; t++) {
        for (const s of script) if (s.at === t) w.issue(s.cmd(w));
        w.step();
        sums.push(w.checksum());
      }
      return sums;
    };
    const ids = Array.from({ length: 20 }, (_, k) => k + 1);
    script.push({ at: 5, cmd: (w) => ({ kind: 'chop', ids: ids.slice(0, 12), tree: treesNear(w, 0, 1)[0] }) });
    script.push({ at: 8, cmd: (w) => ({ kind: 'moveUnits', ids: ids.slice(12), target: w.units.villagePos(0) }) });
    script.push({ at: 9, cmd: (w) => ({ kind: 'chop', ids: ids.slice(12), tree: treesNear(w, 0, 6)[5], queue: true }) });
    script.push({ at: 400, cmd: () => ({ kind: 'wander', ids: ids.slice(0, 3), on: true }) });
    script.push({ at: 420, cmd: () => ({ kind: 'stop', ids: ids.slice(3, 5) }) });
    const a = record(4), b = record(4);
    expect(b).toEqual(a);
  });

  it('wood is conserved (cut = carried + on the woodpile + on the ground); at most 2 Kin per tree', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 60, wander: true });
    w.step();
    const ids = w.units.list.slice(0, 30).map((u) => u.id);
    w.issue({ kind: 'chop', ids, tree: treesNear(w, 0, 1)[0] });
    let worstPerTree = 0;
    let fell = 0;
    for (let t = 0; t < 2400; t++) {
      // Some are sent back to village life while carrying (their logs go on the ground), and then sent again.
      if (t === 700) w.issue({ kind: 'wander', ids: ids.slice(0, 10), on: true });
      if (t === 900) w.issue({ kind: 'chop', ids: ids.slice(0, 10), tree: treesNear(w, 0, 3)[2] });
      w.step();
      expect(w.woods.cutTotal).toBe(carried(w) + onPiles(w) + w.woods.ground.length);
      const per = new Map<number, number>();
      for (const u of w.units.list) if (u.order === ORDER_CHOP && u.job === JOB_CUT) per.set(u.tree, (per.get(u.tree) ?? 0) + 1);
      for (const n of per.values()) worstPerTree = Math.max(worstPerTree, n);
      for (const tr of w.woods.active) expect(w.woods.choppers(tr)).toBeLessThanOrEqual(2);
      fell = Math.max(fell, w.woods.active.filter((tr) => w.woods.state[tr] !== T_FULL).length);
    }
    console.log(`30 Kin, 4 min: ${w.woods.cutTotal} logs cut, ${onPiles(w)} on the woodpile, ${carried(w)} carried, ${w.woods.ground.length} on the ground; ${fell} trees down; most at one tree ${worstPerTree}; worst path tick ${w.units.paths.worstTick} points`);
    expect(w.woods.cutTotal).toBeGreaterThan(20);
    expect(onPiles(w)).toBeGreaterThan(10);
    expect(w.woods.wood[0]).toBe(onPiles(w));
    expect(worstPerTree).toBeLessThanOrEqual(2);
    expect(w.units.paths.worstTick).toBeLessThanOrEqual(PATHING.budget);
  });

  it("a tree gives 4 logs, then a stump; a sapling after 2 minutes; a full tree again after 6", () => {
    const w = new World(3);
    w.issue({ kind: 'spawnKin', village: 0, count: 2 });
    w.step();
    const tree = treesNear(w, 0, 1)[0];
    w.issue({ kind: 'chop', ids: w.units.list.map((u) => u.id), tree });
    let stumpAt = -1, saplingAt = -1, fullAt = -1, fellAt = -1;
    const logsSeen: number[] = [];
    for (let t = 0; t < 7000 && fullAt < 0; t++) {
      w.step();
      const s = w.woods.state[tree];
      if (s === T_FALLEN && fellAt < 0) fellAt = w.tick;
      if (logsSeen[logsSeen.length - 1] !== w.woods.logs[tree]) logsSeen.push(w.woods.logs[tree]);
      if (s === T_STUMP && stumpAt < 0) stumpAt = w.tick;
      if (s === T_SAPLING && saplingAt < 0) saplingAt = w.tick;
      if (stumpAt >= 0 && s === T_FULL && fullAt < 0) fullAt = w.tick;
    }
    console.log(`felled at tick ${fellAt}, stump at ${stumpAt}, sapling at ${saplingAt}, full at ${fullAt}; logs ${logsSeen.join(' ')}`);
    expect(logsSeen).toEqual([4, 3, 2, 1, 0, 4]);
    expect(fellAt).toBeGreaterThan(0);
    expect(saplingAt - stumpAt).toBe(ECONOMY.saplingTicks);
    expect(fullAt - stumpAt).toBe(ECONOMY.regrowTicks);
  });

  it('a group order spreads 2 per tree', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 12, wander: true });
    w.step();
    const ids = w.units.list.map((u) => u.id);
    w.issue({ kind: 'chop', ids, tree: treesNear(w, 0, 1)[0] });
    w.step();
    const per = new Map<number, number>();
    for (const u of kinOf(w, ids)) if (u.order === ORDER_CHOP) per.set(u.tree, (per.get(u.tree) ?? 0) + 1);
    console.log(`12 Kin on ${per.size} trees: ${[...per.values()].join(' ')}`);
    expect(per.size).toBe(6);
    for (const n of per.values()) expect(n).toBe(2);
  });

  it('paths never enter deep water and never cross a building footprint', () => {
    const w = new World(1);
    // Huts round the village too.
    w.issue({ kind: 'spawnKin', village: 0, count: 1 });
    w.step();
    const P = w.units.paths;
    const g = w.units.graph;
    // Step 10b: a footprint's inside points (corners of three or four of its cells) are never on a path, and no step
    // cuts across one of its cells or runs between two of them (its outer corners are walkable: walkways between
    // buildings work).
    const footprint = new Set<number>();
    const cells = new Set<string>();
    for (const b of w.buildings.list) for (let k = 0; k < b.cells.length; k += 2) cells.add(`${b.face}:${b.cells[k]}:${b.cells[k + 1]}`);
    const has = (f: number, i: number, j: number): boolean => cells.has(`${f}:${i}:${j}`);
    for (const b of w.buildings.list)
      for (let k = 0; k < b.cells.length; k += 2)
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const i = b.cells[k] + di, j = b.cells[k + 1] + dj;
          if ((has(b.face, i, j) ? 1 : 0) + (has(b.face, i - 1, j) ? 1 : 0) + (has(b.face, i, j - 1) ? 1 : 0) + (has(b.face, i - 1, j - 1) ? 1 : 0) >= 3)
            footprint.add(g.idOf[b.face][pointIndex(i, j)]);
        }
    const N1 = g.idOf[0].length === 0 ? 0 : Math.round(Math.sqrt(g.idOf[0].length));
    const cuts = (a: number, c: number): boolean => {
      if (g.face[a] !== g.face[c]) return false;
      const f = g.face[a];
      const ai = g.idx[a] % N1, aj = Math.trunc(g.idx[a] / N1), ci = g.idx[c] % N1, cj = Math.trunc(g.idx[c] / N1);
      const mi = Math.min(ai, ci), mj = Math.min(aj, cj);
      if (ai !== ci && aj !== cj) return has(f, mi, mj);
      return aj === cj ? has(f, mi, aj - 1) && has(f, mi, aj) : has(f, ai - 1, mj) && has(f, ai, mj);
    };
    // Paths from round every village to its woodpile and to points across the planet.
    let checked = 0, deepSeen = 0, crossed = 0;
    for (let v = 0; v < w.terrain.villages.length; v++) {
      const pile = w.units.piles[v];
      if (!pile) continue;
      const goal = g.locate(pile.drop);
      const starts: number[] = [];
      for (let k = 0; k < 40; k++) starts.push((goal * 7919 + k * 104729 + v * 31) % g.count);
      const s = P.request(goal, starts, 60000);
      while (!s.done) P.step();
      for (const st of starts) {
        const path = s.pathFrom(st);
        if (!path) continue;
        checked++;
        const inner = path.slice(0, -1);
        for (const p of inner) {
          if (w.terrain.heights[g.face[p]][g.idx[p]] < -PATHING.deepCm) deepSeen++;
          if (footprint.has(p)) crossed++;
        }
        for (let k = 0; k + 1 < path.length; k++) if (cuts(path[k], path[k + 1])) crossed++;
      }
      P.release(s);
    }
    console.log(`${checked} paths checked: ${deepSeen} deep-water points, ${crossed} footprint points`);
    expect(checked).toBeGreaterThan(40);
    expect(deepSeen).toBe(0);
    expect(crossed).toBe(0);
  });

  it('a group move arrives by path; Shift queues a chop after it', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 8, wander: true });
    w.step();
    const ids = w.units.list.map((u) => u.id);
    const tree = treesNear(w, 0, 1)[0];
    w.issue({ kind: 'moveUnits', ids, target: w.units.villagePos(0) });
    w.issue({ kind: 'chop', ids, tree, queue: true });
    w.step();
    w.step();
    expect(kinOf(w, ids).every((u) => u.order === ORDER_MOVE && u.queue.length === 1)).toBe(true);
    for (let t = 0; t < 600; t++) w.step();
    expect(kinOf(w, ids).filter((u) => u.order === ORDER_CHOP).length).toBeGreaterThan(4);
  });

  it('rules cost per tick: 400 Kin, 40 of them chopping and carrying', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 400, wander: true });
    w.step();
    const ids = w.units.list.slice(0, 40).map((u) => u.id);
    w.issue({ kind: 'chop', ids, tree: treesNear(w, 0, 1)[0] });
    for (let t = 0; t < 300; t++) w.step();
    const t0 = performance.now();
    let worst = 0;
    for (let t = 0; t < 600; t++) {
      const a = performance.now();
      w.step();
      worst = Math.max(worst, performance.now() - a);
    }
    const ms = (performance.now() - t0) / 600;
    console.log(`400 Kin, 40 chopping: ${ms.toFixed(2)} ms per tick (worst ${worst.toFixed(2)}), ${w.woods.cutTotal} logs cut, worst path tick ${w.units.paths.worstTick} points, ${w.units.paths.searches} searches`);
    // 6 ms is for the speed-test PC (it runs ~1.8 ms); a shared CI runner (CI set, the deploy build) is ~4x slower, so
    // there only a loose bound catches a gross regression (step 10a).
    expect(ms).toBeLessThan(process.env.CI ? 16 : 6);
  });
});
