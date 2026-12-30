/**
 * Step 10b, Part 5: the AI-free match check. From the match start (3 small Huts, 12 Kin, 5 wood), a script plays the
 * village the way a player would without any enemy: Busy village on, a few Kin kept chopping, a Hut plot placed
 * whenever the Huts are nearly full, one lodge of each kind built, and 5 of each warrior trained while the village
 * keeps growing. It must reach 20 warriors and 40 Kin within 35 minutes of game time (20 before step 39's slower births; about 30 now). The curve (Kin, warriors and
 * wood each minute) is printed for the build log.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HUT, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, PROGRESS_FULL } from '../src/sim/buildings';
import { ALIVE, KIN, ORDER_CHOP, ORDER_TRAIN, ORDER_WANDER, isWarrior } from '../src/sim/units';
import { WAR } from '../src/sim/economy';
import { lodgeSpot } from './train10b.helpers';

const LODGES = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE];
const MINUTES = 35;

/** The scripted match: returns the curve, one row a minute: [minute, Kin, warriors, wood]. */
export function playMatch(seed: number): { rows: number[][]; reached: number; w: World } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setBusy', village: 0, on: true });
  w.step();
  const U = w.units;
  const rows: number[][] = [];
  let reached = -1;
  const sites = (type: number) => w.buildings.list.filter((b) => b.type === type && U.villageOfSite(b) === 0);
  let hutSkip = 0;
  for (let t = 1; t <= MINUTES * 600; t++) {
    if (t % 50 === 0) {
      const kin = U.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE && !isWarrior(u));
      // Step 254: homes grow by the player's click: any full one, whenever there is wood for it.
      if (sites(HUT).length >= 6) for (const b of sites(HUT)) if (!U.growBar(b) && (U.residents.get(b.id) ?? 0) >= U.capOf(b)) { w.issue({ kind: 'growHome', home: b.id }); break; }
      // The lodges (once the first Hut plot is under way: one at a time, in order).
      if (t >= 300) {
        const missing = LODGES.find((type) => !sites(type).length);
        const building = LODGES.some((type) => sites(type).some((b) => b.progress < PROGRESS_FULL));
        if (missing !== undefined && !building) {
          try {
            w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, missing), ids: [], type: missing });
          } catch { /* no spot this time */ }
        }
      }
      // A Hut plot whenever the Huts are nearly full and none is being built.
      const open = sites(HUT).some((b) => U.siteOpen(b));
      if (!open && U.population[0] >= U.housing[0] - 4) {
        for (let tries = 0; tries < 6; tries++) {
          try {
            w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, HUT, 0, hutSkip), ids: [], type: HUT });
            break;
          } catch {
            hutSkip = 0;
          }
        }
      }
      // A few Kin kept chopping (a third of the village, at most 8).
      const chopping = kin.filter((u) => u.order === ORDER_CHOP).length;
      const want = Math.min(8, Math.trunc(kin.length / 3));
      if (chopping < want) {
        const idle = kin.filter((u) => u.order === ORDER_WANDER && !u.moveIn).slice(0, want - chopping);
        const pile = U.piles[0];
        if (idle.length && pile) {
          let best = -1, bd = Infinity;
          for (let k = 0; k < w.trees.count; k++) {
            if (!w.woods.room(k) || w.woods.state[k] !== 0) continue;
            const d = (w.trees.pos[k * 3] - pile.drop[0]) ** 2 + (w.trees.pos[k * 3 + 1] - pile.drop[1]) ** 2 + (w.trees.pos[k * 3 + 2] - pile.drop[2]) ** 2;
            if (d < bd) {
              bd = d;
              best = k;
            }
          }
          if (best >= 0) w.issue({ kind: 'chop', ids: idle.map((u) => u.id), tree: best });
        }
      }
      // Training: 5 of each, one waiting at a time, while the village keeps at least 14 Kin.
      for (const type of LODGES) {
        const b = sites(type).find((x) => U.lodgeReady(x));
        if (!b) continue;
        const role = type - LODGE_SHIELD + 1;
        const done = U.list.filter((u) => u.village === 0 && u.role === role && u.state === ALIVE).length;
        const q = U.queueOf(b.id);
        const inLine = q ? q.ids.length : 0;
        if (done + inLine < 5 && inLine < 2 && kin.length - kin.filter((u) => u.order === ORDER_TRAIN).length > 14) w.issue({ kind: 'trainCall', lodge: b.id });
      }
    }
    w.step();
    if (t % 600 === 0) {
      const war = U.warCounts(0)[0];
      rows.push([t / 600, U.kinPop[0], war, w.woods.wood[0]]);
      if (reached < 0 && war >= 20 && U.kinPop[0] >= 40) reached = t / 600;
    }
  }
  return { rows, reached, w };
}

describe('Step 10b: the AI-free match check', () => {
  it('reaches 20 warriors and 40 Kin within 35 minutes of game time', () => {
    const { rows, reached, w } = playMatch(1);
    console.log(`minute | Kin | warriors | wood\n${rows.map((r) => r.join(' | ')).join('\n')}\nreached at minute ${reached}; by type ${w.units.warCounts(0).slice(1).join(' / ')}; training mana ${WAR.trainMana.join('/')}`);
    expect(reached, 'minute both were reached').toBeGreaterThan(0);
    expect(reached).toBeLessThanOrEqual(MINUTES);
    expect(w.units.warCounts(0).slice(1)).toEqual([5, 5, 5, 5]);
  }, 240_000);
});
