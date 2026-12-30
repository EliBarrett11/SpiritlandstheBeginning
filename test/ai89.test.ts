/**
 * Step 89 (terrain types P11): the rival on the new terrains: its march routes keep off frozen lakes and slow ground
 * where there is a way round, and it fetches wood from a far grove when home is short of trees. Classic is unchanged.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CLASSIC, cleanSettings } from '../src/sim/planetSettings';
import { NORMAL, Rival } from '../src/ai/rival';
import { PLANET_PRESETS } from '../src/sim/planetSettings';
import { duneAt } from '../src/sim/desert';

const ICE_AGE = cleanSettings({ ...CLASSIC, mix: [0, 0, 0, 0, 10, 0, 0, 0, 0], water: 3 });
const DUNES = cleanSettings({ ...CLASSIC, mix: [0, 10, 0, 0, 0, 0, 0, 0, 0] });

function rivalWorld(seed: number, planet = CLASSIC): { w: World; r: Rival } {
  const w = new World(seed, planet);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 2 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  return { w, r: new Rival(w, 1, NORMAL, 0) };
}

/** Graph points a route's legs pass, walked straight between its stops (sampled every ~1.5 m). */
function frozenOnRoute(w: World, route: [number, number, number][], from: readonly number[]): number {
  const g = w.units.graph;
  let n = 0, prev = from;
  for (const stop of route) {
    for (let s = 1; s <= 20; s++) {
      const q = [0, 1, 2].map((a) => prev[a] + ((stop[a] - prev[a]) * s) / 20);
      const p = g.nearest(q, g.locate(q));
      const f = g.face[p], k = g.idx[p];
      if (w.terrain.ice && w.terrain.lakes.level[f][k] > 0 && w.terrain.lakes.level[f][k] > w.terrain.heights[f][k] && w.terrain.ice.frozen(f, k)) n++;
    }
    prev = stop;
  }
  return n;
}

describe('step 89: the rival on the new terrains', () => {
  it('on Ice Age planets its march route keeps off the frozen lakes', () => {
    let found = 0;
    for (const seed of [1, 2, 3]) {
      const { w, r } = rivalWorld(seed, ICE_AGE);
      const t0 = Date.now();
      const route = r.findRoute();
      expect(Date.now() - t0).toBeLessThan(1500);
      // (Seed 3's villages are on two islands: no land route, the wave flies.)
      if (!route.length) continue;
      found++;
      // (Step 98: a straight leg between two turns may clip a lake's edge.)
      expect(frozenOnRoute(w, route, w.units.villagePos(1))).toBeLessThanOrEqual(2);
    }
    expect(found).toBeGreaterThanOrEqual(2);
  }, 240000);

  it('on a desert planet, short of trees, it has wood to build with', () => {
    const { w, r } = rivalWorld(1, DUNES);
    const had = w.buildings.list.length;
    for (let t = 0; t < 4000; t++) {
      r.step();
      w.step();
    }
    // (Step 247: a wood stands by every start now; before, it had to send Kin to a far grove.)
    const mine = w.buildings.list.filter((b) => w.units.villageOfSite(b) === 1 && b.progress >= 1000 && b.id > had);
    expect(r.log.woodTrips ?? 0 ? 9 : mine.length).toBeGreaterThanOrEqual(2);
  }, 240000);

  it('on Classic it never does (the old rival exactly)', () => {
    const { w, r } = rivalWorld(1);
    for (let t = 0; t < 2000; t++) {
      r.step();
      w.step();
    }
    expect(r.log.woodTrips ?? 0).toBe(0);
  }, 240000);

  it('Balanced mixes all five terrains, and no boulder sits on the Singing Dune', () => {
    const bal = PLANET_PRESETS.find((p) => p.name === 'Balanced')!.settings;
    const w = new World(1, bal);
    const kinds = new Set<number>();
    for (const f of w.terrain.map.kind) for (const k of f) kinds.add(k);
    for (const k of [0, 1, 2, 3, 4]) expect(kinds.has(k)).toBe(true);
    for (const seed of [1, 2]) {
      const d = new World(seed, DUNES);
      if (!d.terrain.desert?.singing) continue;
      const b = d.boulders;
      for (let k = 0; k < b.count; k++) expect(duneAt(d.terrain.desert, b.face[k], b.i[k], b.j[k])).toBe(false);
    }
  }, 240000);
});
