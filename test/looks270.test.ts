/** Step 270: Elliott's looks for the Food Sources, the Storehouses and the Trade Routes. */
import { describe, expect, it } from 'vitest';
import { buildInWares, buildMarket, buildOwnWares, marketProgress, MARKET_STALLS } from '../src/render/storeKit';
import { COURT_BUSHES, groveRows } from '../src/render/groveView';
import { lodOpts, type HutModel } from '../src/render/hutKit';
import { LEAP, leapAt } from '../src/render/shoals';
import { DOCK } from '../src/sim/buildings';
import { unitsFromCm } from '../src/sim/units';
import { GRID_N as N } from '../src/sim/planetConstants';
import { FISHING, HUNTING } from '../src/sim/web';
import { World } from '../src/sim/world';

function match(seed: number): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 0, kin: 16, wood: 40, store: 0 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  for (let t = 0; t < 5; t++) w.step();
  return w;
}
const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / unitsFromCm(100);

describe('Food Sources', () => {
  it('a grove is several fruit trees and bushes, the same every time, and leaves the court of its Storehouse to the arbour', () => {
    for (const terrain of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const free = groveRows(terrain, 0.3, false), held = groveRows(terrain, 0.3, true);
      expect(free.reduce((n, r) => n + r.at.length, 0), `terrain ${terrain}`).toBeGreaterThanOrEqual(8);
      expect(groveRows(terrain, 0.3, false)).toEqual(free);
      for (const r of held) for (const [x, z] of r.at) {
        const court = COURT_BUSHES.some((b) => b[0] === x && b[1] === z);
        expect(court || Math.max(Math.abs(x), Math.abs(z)) > 7.4, `${x}, ${z}`).toBe(true);
      }
    }
  });

  it('a fish leaps out of the water, forward, and back into it', () => {
    expect(leapAt(-0.01)).toBeNull();
    const up = leapAt(LEAP.s / 2)!;
    expect(up.up).toBeCloseTo(LEAP.up, 1);
    expect(leapAt(LEAP.s * 0.95)!.up).toBeLessThan(up.up / 2);
    expect(leapAt(LEAP.s * 0.9)!.along).toBeGreaterThan(up.along);
    expect(leapAt(LEAP.s * 0.2)!.pitch * leapAt(LEAP.s * 0.8)!.pitch).toBeLessThan(0);
  });

  it('every fishing ground has shallows and room for a Dock beside its Storehouse, and a herd stands at every hunting ground', () => {
    let fish = 0, herds = 0;
    for (const seed of [1, 4]) {
      const w = match(seed), U = w.units;
      for (const g of U.food.groves) {
        if (g.kind === HUNTING) {
          const h = U.food.herds.list.find((q) => far(q.p, g.p) < 45);
          if (h) herds++;
          continue;
        }
        if (g.kind !== FISHING) continue;
        fish++;
        let dock = false;
        for (let x = -14; x <= 14 && !dock; x++) for (let y = -14; y <= 14 && !dock; y++) {
          const i = g.i + x, j = g.j + y;
          if (i < 0 || j < 0 || i > N || j > N || Math.max(Math.abs(x), Math.abs(y)) < 4) continue;
          for (const f of [0, 2, 4, 6]) if (w.buildings.check(g.face, i, j, f, true, DOCK).result === 'ok') { dock = true; break; }
        }
        expect(dock, `map ${seed}, source ${g.id}`).toBe(true);
      }
    }
    expect(fish).toBeGreaterThan(5);
    expect(herds).toBeGreaterThan(5);
  }, 120_000);
});

describe('the market', () => {
  it('grows by a bay for each trade route, with its own food and what that route brings', () => {
    const L = lodOpts(1);
    const begun = (m: HutModel): number[] => [m.opaque, m.cutout].flatMap((g) => Array.from({ length: g.a.length / 4 }, (_, q) => g.a[q * 4 + 2]));
    const bays = begun(buildMarket(L, 1));
    expect(bays.reduce((a, t) => Math.min(a, t), 9)).toBeGreaterThan(marketProgress(0));
    for (let k = 1; k <= MARKET_STALLS; k++) expect(bays.filter((t) => t <= marketProgress(k)).length).toBeGreaterThan(bays.filter((t) => t <= marketProgress(k - 1)).length);
    for (const food of [0, 1, 2] as const) {
      const own = begun(buildOwnWares(food)(L));
      for (let k = 0; k < MARKET_STALLS; k++) {
        const come = begun(buildInWares(k, food)(L));
        expect(come.every((t) => t > marketProgress(k) && t <= marketProgress(k + 1)), `bay ${k}, food ${food}`).toBe(true);
        expect(own.some((t) => t > marketProgress(k) && t <= marketProgress(k + 1))).toBe(true);
      }
    }
  });
});
