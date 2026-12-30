import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HERD } from '../src/sim/economy';
import { PROGRESS_FULL, STOREHOUSE } from '../src/sim/buildings';
import { HERD_ID } from '../src/sim/food';
import { HERD_KINDS, Herds, type Herd } from '../src/sim/herds';
import { ALIVE, JOB_WAIT, KIN, ORDER_GATHER, unitsFromCm, type Unit } from '../src/sim/units';

/** Step 146: herds and hunting. */
function match(seed: number, villages = [0, 1], kin = 12, food = 1): World {
  const w = new World(seed);
  for (const v of villages) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin, wood: 40 });
  w.issue({ kind: 'startMatch', villages, food });
  w.step();
  return w;
}
const run = (w: World, n: number, every?: () => void): void => { for (let k = 0; k < n; k++) { w.step(); every?.(); } };
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const kin = (w: World, v = 0): Unit[] => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);

/** A finished Storehouse of village 0 as near as it may stand to a herd (12 m or more off it). */
function storeBy(w: World, h: Herd): void {
  const G = w.units.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
  const cand: [number, number][] = [];
  for (let p = 0; p < G.count; p++) {
    const d = dist([G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]], h.p);
    if (d >= unitsFromCm(1200) && d <= unitsFromCm(3600)) cand.push([d, p]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  const at = cand.map(([, p]) => ({ face: G.face[p], i: G.idx[p] % N1, j: Math.trunc(G.idx[p] / N1) })).find((s) => w.units.canPlaceHut(0, s.face, s.i, s.j, 0, STOREHOUSE) === 'ok')!;
  w.issue({ kind: 'placeHut', village: 0, ...at, facing: 0, ids: [], type: STOREHOUSE });
  w.step();
  w.issue({ kind: 'advance', id: w.buildings.list[w.buildings.list.length - 1].id, amount: PROGRESS_FULL });
  run(w, 2);
}
/** Kin of village 0 stood near a herd, with a Storehouse by it and nobody gathering of their own mind. */
function camp(seed: number, n: number): { w: World; h: Herd; us: Unit[] } {
  const w = match(seed), h = w.units.food.herds.list[0];
  w.issue({ kind: 'setBusy', village: 0, on: false });
  storeBy(w, h);
  const us = kin(w).slice(0, n);
  // (Stood by the animals, their old walks forgotten.)
  us.forEach((u, k) => {
    for (let a = 0; a < 3; a++) u.target[a] = u.p[a] = h.beasts[k].p[a];
    u.path = null;
    u.point = h.beasts[k].point;
    u.walking = false;
  });
  return { w, h, us };
}

describe('step 146: herds', () => {
  it('on 12 maps there are two, on land, on terrains that have them, at like distances from both sides', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const w = match(seed), H = w.units.food.herds;
      const c = [0, 1].map((v) => w.units.villagePos(v));
      expect(H.list.length, `seed ${seed}`).toBe(HERD.herds[0]);
      // (Step 251: by the way on foot.)
      const G = w.units.graph, foot = c.map((q) => w.units.paths.walkFrom(G.nearest(q, G.locate(q))));
      for (const h of H.list) {
        expect(HERD_KINDS[h.terrain]).toBeDefined();
        expect(h.beasts.length).toBe(HERD.max);
        expect(new Set(h.places).size).toBe(HERD.places);
        const d = foot.map((f) => f[h.places[0]]), far = Math.max(...d), near = Math.min(...d);
        expect(near).toBeGreaterThan(HERD.minCm * 0.95);
        // (Chosen within 0.28; easing the slopes there shifts the way a little.)
        expect((far - near) / far, `seed ${seed}`).toBeLessThan(0.35);
      }
    }
  });

  it('there are none without food in the match', () => {
    expect(match(1, [0, 1], 12, 0).units.food.herds.list.length).toBe(0);
  });

  it('they graze, walk on together to their next place, and never stand in the sea', () => {
    const w = match(3), h = w.units.food.herds.list[0];
    const first = [...h.p], at = h.at;
    let apart = 0;
    run(w, HERD.grazeTicks * 3, () => {
      expect(h.beasts.length).toBe(HERD.max);
      for (const b of h.beasts) {
        apart = Math.max(apart, dist(b.p, h.p));
        expect(b.wet).toBe(0);
      }
    });
    expect(h.at).not.toBe(at);
    expect(dist(first, h.p)).toBeGreaterThan(unitsFromCm(1500));
    expect(apart).toBeLessThan(unitsFromCm(2000));
  });

  it('four Kin bring one down together, the rest run, and all its baskets reach the Storehouse', () => {
    const { w, h, us } = camp(2, 6), F = w.units.food, at = h.at;
    w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: HERD_ID + h.id });
    w.step();
    expect(us.map((u) => u.order)).toEqual(us.map(() => ORDER_GATHER));
    expect(h.hunters.length).toBe(HERD.hunters);
    expect(us.filter((u) => u.job === JOB_WAIT).length).toBe(2);
    let ticks = 0;
    while (!Herds.meat(h) && ticks < 400) { w.step(); ticks++; }
    expect(Herds.live(h)).toBe(HERD.max - 1);
    expect(Herds.meat(h)).toBe(HERD.baskets);
    expect(h.at).not.toBe(at);
    let most = 0;
    for (let k = 0; k < 750 && F.picked[0] < HERD.baskets; k++) w.step();
    expect(F.picked[0]).toBe(HERD.baskets);
    run(w, 200, () => { most = Math.max(most, w.units.foodOf(0)); expect(h.hunters.length).toBeLessThanOrEqual(HERD.hunters); });
    expect(most).toBeGreaterThanOrEqual(HERD.baskets - 2);
  });

  it('a herd of two or more grows back; one hunted out is followed by a smaller new one', () => {
    const w = match(4), [a, b] = w.units.food.herds.list;
    a.beasts.splice(3);
    b.beasts.splice(0);
    run(w, HERD.breedTicks + 1);
    expect(Herds.live(a)).toBe(4);
    expect(Herds.live(b)).toBe(0);
    run(w, HERD.newTicks - HERD.breedTicks);
    expect(Herds.live(b)).toBe(HERD.newSize);
  });

  it('Kin with a Storehouse near hunt of their own accord, but leave enough alive', () => {
    const { w, h, us } = camp(2, 8), F = w.units.food;
    F.groves.length = 0;
    w.issue({ kind: 'setBusy', village: 0, on: true });
    let hunted = false, least: number = HERD.max;
    run(w, 3000, () => { hunted ||= us.some((u) => !!w.units.huntOf(u) && u.self === 1); least = Math.min(least, Herds.live(h)); });
    expect(hunted).toBe(true);
    expect(F.picked[0]).toBeGreaterThan(0);
    expect(least).toBeGreaterThanOrEqual(HERD.keep);
  });

  it('the same commands give the same hunt', () => {
    const play = (): number => {
      const { w, h, us } = camp(5, 4);
      w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: HERD_ID + h.id });
      run(w, 600);
      expect(w.units.food.picked[0]).toBeGreaterThan(0);
      return w.checksum();
    };
    expect(play()).toBe(play());
  });
});
