import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import {
  ALIVE, DEAD, DO_CHOP, DO_FIGHT, DOWN, DROWNED, FLYING, onSphere, ORDER_ACT, REACT_BLOCK, REACT_FLINCH, UNIT_RULES, unitsFromCm, type Unit,
} from '../src/sim/units';
import { isqrt } from '../src/sim/cube';

type V = [number, number, number];
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const lerp = (a: readonly number[], b: readonly number[], t: number): V => [0, 1, 2].map((k) => Math.trunc(a[k] + (b[k] - a[k]) * t)) as V;

/**
 * A shore: a dry point L (ground over 50 cm) and a deep point D (deeper than 3 m) 12-25 m apart, near a village, with
 * the line between them going from dry, through shallow, to deep only once.
 */
function findShore(w: World): { L: V; D: V; edge: (depthCm: number) => V } {
  const u = w.units;
  const g = u.graph;
  const g0 = (p: readonly number[]): number => u.groundCm(p, g.locate(p));
  for (let v = 0; v < w.terrain.villages.length; v++) {
    const c = u.villagePos(v);
    const land: V[] = [], sea: V[] = [];
    for (let pt = 0; pt < g.count; pt++) {
      const p: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
      const d = dist(p, c);
      if (d > unitsFromCm(9000)) continue;
      const h = g0(p);
      if (h > 50) land.push(p);
      else if (h < -300) sea.push(p);
    }
    for (const D of sea)
      for (const L of land) {
        const d = dist(L, D);
        if (d < unitsFromCm(1200) || d > unitsFromCm(2500)) continue;
        // Monotone enough: once below sea level along the line, never back above it; once deep, stays deep.
        let wet = false, deep = false, ok = true;
        for (let k = 0; k <= 40 && ok; k++) {
          const h = g0(onSphere(lerp(L, D, k / 40)));
          if (h < 0) wet = true;
          else if (wet) ok = false;
          if (h < -UNIT_RULES.deepCm) deep = true;
          else if (deep) ok = false;
        }
        if (!ok) continue;
        const edge = (depthCm: number): V => {
          let a = 0, b = 1;
          for (let i = 0; i < 30; i++) {
            const m = (a + b) / 2;
            if (g0(lerp(L, D, m)) > -depthCm) a = m;
            else b = m;
          }
          return onSphere(lerp(L, D, a));
        };
        return { L: onSphere(L), D: onSphere(D), edge };
      }
  }
  throw new Error('no shore found');
}

/** Puts a unit at p (tests only). */
function put(w: World, u: Unit, p: readonly number[]): void {
  u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
  u.point = w.units.graph.locate(u.p);
}

function setup(seed = 1, n = 6): { w: World; us: Unit[]; shore: ReturnType<typeof findShore> } {
  const w = new World(seed);
  w.issue({ kind: 'spawnKin', village: 0, count: n });
  w.step();
  return { w, us: w.units.list.slice(), shore: findShore(w) };
}

describe('Water rules (step 7c)', () => {
  it('shallow water slows a unit to about 60 %', () => {
    const { w, us, shore } = setup();
    const u = us[0];
    put(w, u, shore.L);
    w.issue({ kind: 'moveUnits', ids: [u.id], target: shore.edge(60) });
    let dryTop = 0, wetTop = 0;
    for (let t = 0; t < 300; t++) {
      w.step();
      if (u.wading) wetTop = Math.max(wetTop, u.speed);
      else dryTop = Math.max(dryTop, u.speed);
    }
    console.log(`top speed dry ${dryTop}, wading ${wetTop} units/tick (${((wetTop / dryTop) * 100).toFixed(0)} %)`);
    expect(wetTop).toBeGreaterThan(0);
    expect(wetTop).toBeLessThanOrEqual(Math.ceil((UNIT_RULES.walk * UNIT_RULES.wadePct) / 100));
    expect(dryTop).toBe(UNIT_RULES.walk);
    expect(u.state).toBe(ALIVE);
  });

  it('paths never go into deep water: a unit sent out to sea stops at the edge, alive', () => {
    const { w, us, shore } = setup();
    const u = us[0];
    put(w, u, shore.L);
    w.issue({ kind: 'moveUnits', ids: [u.id], target: shore.D });
    for (let t = 0; t < 400; t++) {
      w.step();
      expect(w.units.deep(u.p, u.point)).toBe(false);
    }
    expect(u.state).toBe(ALIVE);
    expect(w.units.groundCm(u.p, u.point)).toBeLessThan(0);
  });

  it('deep water kills at once: walked into (the ground falls away), pushed in, or blasted in; the same in two worlds', () => {
    const run = (): { states: number[]; sum: number } => {
      const { w, us, shore } = setup(1, 8);
      // Walking: the ground under a standing unit drops away (a unit only walks in when the land changes under it).
      const a = us[0];
      put(w, a, shore.L);
      const g = w.units.graph;
      for (const pt of [a.point, ...Array.from({ length: g.nStart[a.point + 1] - g.nStart[a.point] }, (_, k) => g.nList[g.nStart[a.point] + k])])
        w.terrain.heights[g.face[pt]][g.idx[pt]] = -400;
      // Pushed: one at the edge of the deep, an enemy stepping into it from the shore side (step 230: its own side can't).
      const b = us[1], c = us[2];
      c.village = c.tribe = 1;
      const e = shore.edge(UNIT_RULES.deepCm - 4);
      put(w, b, e);
      put(w, c, lerp(e, shore.L, unitsFromCm(15) / dist(e, shore.L)));
      w.step();
      const states = [a.state, b.state];
      // Blasted: three on the beach, a blast on the landward side throws them into the sea.
      const rest = us.slice(3, 6);
      const beach = shore.edge(10);
      rest.forEach((u, k) => put(w, u, lerp(beach, shore.D, unitsFromCm(40 + 60 * k) / dist(beach, shore.D))));
      w.issue({ kind: 'blast', centre: lerp(beach, shore.L, unitsFromCm(250) / dist(beach, shore.L)) });
      for (let t = 0; t < UNIT_RULES.flyTicks + 2; t++) w.step();
      return { states: [...states, ...rest.map((u) => u.state)], sum: w.checksum() };
    };
    const r1 = run(), r2 = run();
    console.log('walked, pushed, blasted x3:', r1.states.map((s) => ['alive', 'flying', 'down', 'dead', 'drowned'][s]).join(', '));
    expect(r1.states[0]).toBe(DROWNED);
    expect(r1.states[1]).toBe(DROWNED);
    // At least the two thrown furthest out land in deep water.
    expect(r1.states.slice(2).filter((s) => s === DROWNED).length).toBeGreaterThanOrEqual(2);
    expect(r2).toEqual(r1);
  });

  it('the drowned are gone after drownTicks, the blasted get up, the killed lie dead then go', () => {
    const w = new World(2);
    w.issue({ kind: 'spawnKin', village: 0, count: 30, wander: true });
    for (let t = 0; t < 20; t++) w.step();
    const c = w.units.villagePos(0);
    const near = w.units.list.filter((u) => dist(u.p, c) < UNIT_RULES.blastR);
    w.issue({ kind: 'blast', centre: c });
    w.step();
    const flying = w.units.list.filter((u) => u.state === FLYING);
    expect(flying.length).toBe(near.length);
    for (let t = 0; t < UNIT_RULES.flyTicks; t++) w.step();
    const down = flying.filter((u) => u.state === DOWN).length, dead = flying.filter((u) => u.state === DEAD).length;
    console.log(`blast: ${flying.length} thrown, ${down} down, ${dead} dead`);
    // They land where the rules said: at the throw's end.
    for (const u of flying) if (u.state !== DROWNED) expect(dist(u.p, u.land)).toBeLessThan(unitsFromCm(2));
    for (let t = 0; t < UNIT_RULES.downTicks + 2; t++) w.step();
    expect(flying.filter((u) => u.state === DOWN).length).toBe(0);
    for (let t = 0; t < UNIT_RULES.deadTicks; t++) w.step();
    expect(w.units.list.length).toBe(30 - dead);
  });
});

describe('Debug actions (step 7c)', () => {
  it('chop: Kin take places round the trunk, arrive and face it', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 3 });
    w.step();
    const c = w.units.villagePos(0);
    let best = -1, bd = Infinity;
    for (let k = 0; k < w.trees.count; k++) {
      const d = dist([w.trees.pos[k * 3], w.trees.pos[k * 3 + 1], w.trees.pos[k * 3 + 2]], c);
      if (d < bd) { bd = d; best = k; }
    }
    const trunk: V = [w.trees.pos[best * 3], w.trees.pos[best * 3 + 1], w.trees.pos[best * 3 + 2]];
    const ids = w.units.list.map((u) => u.id);
    w.issue({ kind: 'act', ids, act: DO_CHOP, target: trunk, ringCm: 75 });
    for (let t = 0; t < 400; t++) w.step();
    for (const u of w.units.list) {
      expect(u.order).toBe(ORDER_ACT);
      expect(u.acting).toBe(true);
      // Within 25 cm of its place, 0.6-1.2 m from the trunk's centre.
      const cmd = (dist(u.p, trunk) * 100) / unitsFromCm(100);
      expect(cmd).toBeGreaterThan(55);
      expect(cmd).toBeLessThan(120);
    }
  });

  it('fight: partners trade swings, and each swing is blocked or flinched', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 3 });
    w.step();
    const ids = w.units.list.map((u) => u.id);
    w.issue({ kind: 'act', ids, act: DO_FIGHT, target: w.units.villagePos(0) });
    const swings = new Map<number, number>(), reacts = new Map<number, number>();
    for (let t = 0; t < 600; t++) {
      w.step();
      for (const u of w.units.list) {
        if (u.swing >= 0) swings.set(u.id * 100000 + u.swing, 1);
        if (u.react >= 0) reacts.set(u.id * 100000 + u.react, u.reactKind);
      }
    }
    console.log(`fight: ${swings.size} swings, ${reacts.size} reactions (${[...reacts.values()].filter((k) => k === REACT_BLOCK).length} blocks)`);
    expect(swings.size).toBeGreaterThan(20);
    expect([...reacts.values()].every((k) => k === REACT_BLOCK || k === REACT_FLINCH)).toBe(true);
    expect(reacts.size).toBeGreaterThan(10);
  });
});

describe('Blasts among a working crowd (step 7c)', () => {
  it('400 Kin at work, a killing blast every 4 s for a minute: nothing breaks, the dead are removed', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 400, wander: true });
    for (let t = 0; t < 30; t++) w.step();
    const c = w.units.villagePos(0);
    const ids = w.units.list.map((u) => u.id);
    [DO_CHOP, DO_FIGHT].forEach((a, n) => w.issue({ kind: 'act', ids: ids.slice(40 + n * 25, 65 + n * 25), act: a, target: c }));
    for (let t = 0; t < 600; t++) {
      if (t % 40 === 0) {
        const u = w.units.list[(t * 7) % w.units.list.length];
        w.issue({ kind: 'blast', centre: [u.p[0], u.p[1], u.p[2]] });
      }
      w.step();
    }
    expect(w.units.list.length).toBeLessThan(400);
    expect(w.units.list.length).toBeGreaterThan(300);
  });
});
