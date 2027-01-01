/**
 * Step 234 (Elliott 2026-12-29): Shades in disguise: a fire lit from behind, slipping away among the people near by, the
 * flight to a safe place when unmasked, Shades up on Watch Towers, and (step 267) rivals that look for them.
 */
import { describe, expect, it } from 'vitest';
import { GENTLE, RUTHLESS, Rival } from '../src/ai/rival';
import { idleSpies, nextLook } from '../src/ui/disguise';
import { shadeLook } from '../src/render/peopleClips';
import { HUT, LODGE_SHIELD, TOWER, type Building } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SECRET_ARMY, SPY } from '../src/sim/scouting';
import { ALIVE, ORDER_MOVE, ORDER_NONE, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { lodgeSpot } from './train10b.helpers';

type V = [number, number, number];
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
function from(p: readonly number[], eastM: number, northM: number): V {
  const n = p.map((x) => x / SPHERE_UNITS), l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const q = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M), L = Math.hypot(...q);
  return q.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const run = (w: World, n: number, each?: () => void): void => { for (let k = 0; k < n; k++) { w.step(); each?.(); } };
function army(w: World, village: number, role: number, count: number, p: V): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village, role, count, at: p });
  w.step();
  return w.units.list.filter((u) => !had.has(u.id));
}
function put(w: World, type: number, village: number): Building {
  const n = w.buildings.list.length;
  w.issue({ kind: 'place', ...lodgeSpot(w, type, village), progress: 1000, type });
  w.step();
  const b = w.buildings.list[n];
  b.village = village;
  return b;
}
function village(seed = 3): { w: World; hut: Building } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 10, wood: 10 });
  run(w, 2);
  return { w, hut: w.buildings.list.find((b) => b.type === HUT && b.village === 1)! };
}
/** Whether p lies on the far side of a building from its door. */
const behind = (w: World, b: Building, p: readonly number[]): boolean => {
  const I = w.units.info(b), d = I.door.map((x, k) => x - I.c[k]);
  return d.reduce((s, x, k) => s + x * (p[k] - I.c[k]), 0) < 0;
};
const spyAt = (w: World, p: V, as = 1): Unit => {
  const s = army(w, 0, ROLE_SHADE, 1, p)[0];
  w.issue({ kind: 'disguise', id: s.id, tribe: as });
  w.step();
  return s;
};

describe('Step 234: the disguise', () => {
  it('is a Kin of the other tribe to everyone', () => {
    expect(shadeLook({ role: ROLE_SHADE, tribe: 0, disguisedAs: 1 })).toEqual({ role: ROLE_KIN, tribe: 1 });
  });

  it('lights a home from behind, from whichever side it comes, keeps the disguise and stands about near by', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { w, hut } = village(seed);
      const door = w.units.info(hut).door, c = w.units.info(hut).c;
      {
        const s = spyAt(w, from(door, 5, 5));
        w.issue({ kind: 'setFire', id: s.id, building: hut.id });
        let where: number[] | null = null;
        let lit = false; // (Its people may have put it out and mended it by the end.)
        run(w, 600, () => { lit ||= hut.fire > 0; if (!where && s.work > 5) where = [...s.p]; });
        expect(lit, `seed ${seed}`).toBe(true);
        expect(where && behind(w, hut, where), `seed ${seed}`).toBe(true);
        expect(s.disguisedAs).toBe(1);
        expect([s.state, s.order, s.hurt]).toEqual([ALIVE, ORDER_NONE, -1]);
        expect(m(s.p, c)).toBeGreaterThan(11);
        expect(m(s.p, c)).toBeLessThan(33);
      }
    }
  });

  it('learns what a lodge can tell as it lights it', () => {
    const { w } = village();
    const lodge = put(w, LODGE_SHIELD, 1);
    const s = spyAt(w, from(w.units.info(lodge).door, 4, 4));
    w.issue({ kind: 'setFire', id: s.id, building: lodge.id });
    run(w, 400);
    expect(lodge.fire > 0 || lodge.health < 1000).toBe(true);
    expect(w.units.secrets).toMatchObject([{ tribe: 0, of: 1, kind: SECRET_ARMY }]);
  });
});

describe('Step 234: the faces over a chosen Shade', () => {
  it('are for your own idle Shades among those chosen; the look worn already comes off', () => {
    const w = new World(3), v = w.units.villagePos(0);
    const [a, b] = army(w, 0, ROLE_SHADE, 2, from(v, 40, 0)), shield = army(w, 0, ROLE_SHIELD, 1, from(v, 44, 0))[0], theirs = army(w, 1, ROLE_SHADE, 1, from(v, 40, 60))[0];
    const all = new Set([a.id, b.id, shield.id, theirs.id]), of = (s: Set<number>): number[] => idleSpies(w.units.list, s, 0, (u) => w.units.mayDisguise(u)).map((u) => u.id);
    expect(of(all)).toEqual([a.id, b.id]);
    expect(of(new Set([shield.id]))).toEqual([]);
    w.issue({ kind: 'moveUnits', ids: [a.id], target: from(v, 60, 0) });
    run(w, 3);
    expect(of(all)).toEqual([b.id]);
    expect(nextLook([a, b], 1)).toBe(1);
    w.issue({ kind: 'disguise', id: a.id, tribe: 1 });
    w.step();
    expect(a.disguisedAs).toBe(1); // at once, also on the way
    expect(nextLook([a, b], 1)).toBe(1);
    expect(nextLook([a], 1)).toBe(-1);
    expect(nextLook([a], 2)).toBe(2);
  });
});

describe('Step 234: unmasked', () => {
  it('runs to a safe place, hides there, and can be disguised again', () => {
    for (const seed of [1, 2, 3, 5]) {
      const { w } = village(seed), v = w.units.villagePos(1);
      const s = spyAt(w, from(v, 8, 8));
      w.issue({ kind: 'reveal', id: s.id });
      w.step();
      expect(s.disguisedAs).toBe(-1);
      expect(s.order).toBe(ORDER_MOVE);
      w.issue({ kind: 'disguise', id: s.id, tribe: 1 });
      w.step();
      expect(s.disguisedAs).toBe(-1);
      run(w, 1500);
      expect(s.state, `seed ${seed}`).toBe(ALIVE);
      expect([s.bolt, s.order, s.lookout], `seed ${seed}`).toEqual([0, ORDER_NONE, true]);
      for (const b of w.buildings.list) if (w.units.villageOfSite(b) === 1) expect(m(s.p, w.units.info(b).c)).toBeGreaterThan(40);
      w.issue({ kind: 'disguise', id: s.id, tribe: 1 });
      w.step();
      expect(s.disguisedAs).toBe(1);
    }
  });

  it('an order from its player ends the flight', () => {
    const { w } = village(), s = spyAt(w, from(w.units.villagePos(1), 8, 8));
    w.issue({ kind: 'reveal', id: s.id });
    run(w, 5);
    w.issue({ kind: 'stop', ids: [s.id] });
    run(w, 30);
    expect([s.bolt, s.lookout]).toEqual([0, false]);
  });

  it('by a Shade on a Watch Tower as far as the tower sees; a Shieldbearer up there sees nothing odd', () => {
    for (const role of [ROLE_SHIELD, ROLE_SHADE]) {
      const { w } = village();
      const tower = put(w, TOWER, 1), door = w.units.info(tower).door;
      const guard = army(w, 1, role, 1, from(door, 2, 2))[0];
      w.issue({ kind: 'postTower', ids: [guard.id], tower: tower.id });
      run(w, 120);
      expect(guard.onTower).toBe(true);
      const near = spyAt(w, from(guard.p, 36, 0)), far = spyAt(w, from(guard.p, 52, 0));
      run(w, 10);
      expect(near.disguisedAs).toBe(role === ROLE_SHADE ? -1 : 1);
      expect(far.disguisedAs).toBe(1);
    }
  });
});

/** How many of `n` Shades a rival has picked out by the end, doing `what`. */
function spotted(level: number, n: number, ticks: number, as: number, what: (w: World, s: Unit, hut: Building) => void): number {
  let found = 0;
  for (let k = 0; k < n; k++) {
    const { w, hut } = village(1 + (k % 4)), r = new Rival(w, 1, level, 0);
    if (k >= 4) run(w, k); // (another time, another chance)
    const s = spyAt(w, from(w.units.info(hut).door, 5, 5), as);
    what(w, s, hut);
    for (let t = 0; t < ticks && s.revealed < 0; t++) {
      r.step();
      w.step();
    }
    if (s.revealed >= 0) found++;
  }
  return found;
}

describe('Step 267: rivals spot Shades as a player would', () => {
  it('most of those who light their homes, on Hard; fewer on Easy', () => {
    const light = (w: World, s: Unit, hut: Building): void => { w.issue({ kind: 'setFire', id: s.id, building: hut.id }); };
    const hard = spotted(RUTHLESS, 12, 400, 1, light), easy = spotted(GENTLE, 12, 400, 1, light);
    console.log('by a fire: Hard', hard, 'Easy', easy, 'of 12');
    expect(hard).toBeGreaterThanOrEqual(8);
    expect(easy).toBeLessThan(hard);
  }, 120000);

  it('one that hangs about among their homes sooner or later; one in a third tribe\'s clothes soon', () => {
    const nothing = (): void => {};
    const short = spotted(RUTHLESS, 12, 100, 1, nothing), long = spotted(RUTHLESS, 12, 1800, 1, nothing), stranger = spotted(RUTHLESS, 12, 400, 2, nothing);
    console.log('strolling: 10 s', short, '3 min', long, '; a stranger, 40 s', stranger, 'of 12');
    expect(short).toBeLessThan(6);
    expect(long).toBeGreaterThanOrEqual(8);
    expect(stranger).toBeGreaterThanOrEqual(7);
  }, 120000);

  it('never one they cannot see', () => {
    expect(spotted(RUTHLESS, 4, 900, 2, (w) => { w.vision.sees = () => false; })).toBe(0);
  }, 60000);
});

describe('Step 267: a Shade\'s fire', () => {
  it('burns only the building it was sent to; another fire on it spreads as before', () => {
    for (const lone of [true, false]) {
      let caught = 0;
      for (const seed of [1, 2, 3]) {
        const { w, hut } = village(seed);
        w.issue({ kind: 'burn', id: hut.id, ...(lone ? { lone } : {}) } as never);
        // A neighbour wall to wall with it.
        const I = w.units.info(hut), near = w.buildings.list.find((b) => b !== hut && b.type === HUT)!;
        const real = w.units.info.bind(w.units);
        w.units.info = (b: Building) => (b === near ? { ...real(b), c: from(I.c, 7, 0) } : real(b)) as ReturnType<typeof real>;
        run(w, 250);
        if (near.fire > 0 || near.health === 0) caught++;
      }
      expect(caught > 0, lone ? 'alone' : 'spreading').toBe(!lone);
    }
  });

  it('from an order leaves every other building whole', () => {
    const { w, hut } = village(), s = spyAt(w, from(w.units.info(hut).door, 5, 5));
    w.issue({ kind: 'setFire', id: s.id, building: hut.id });
    let lit = false;
    run(w, 900, () => {
      lit ||= hut.fire > 0 && hut.lone;
      for (const b of w.buildings.list) if (b !== hut) expect(b.fire).toBe(0);
    });
    expect(lit).toBe(true);
    expect([s.disguisedAs, s.fireB]).toEqual([1, 0]);
  });
});

it('Step 234: the same commands give the same world', () => {
  const go = (): number => {
    const { w, hut } = village(), s = spyAt(w, from(w.units.info(hut).door, 5, 5));
    w.issue({ kind: 'setFire', id: s.id, building: hut.id });
    run(w, 200);
    w.issue({ kind: 'reveal', id: s.id });
    run(w, SPY.shakenTicks + 100);
    return w.checksum();
  };
  expect(go()).toBe(go());
});
