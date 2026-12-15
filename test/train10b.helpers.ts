/** Step 10b test helpers: a match-start village with finished lodges. */
import { World } from '../src/sim/world';
import type { Building } from '../src/sim/buildings';
import { ALIVE, KIN } from '../src/sim/units';

export function matchWorld(seed = 1, kin = 12, wood = 30, huts = 3): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts, kin, wood });
  w.step();
  w.step();
  return w;
}

/** A spot for a lodge (type) in village v's area, ring by ring out from the centre. */
export function lodgeSpot(w: World, type: number, v = 0, skip = 0): { face: number; i: number; j: number; facing: number } {
  const c = w.terrain.villages[v];
  let n = 0;
  for (let r = 5; r < 26; r++)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const f = (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
        if (w.units.canPlaceHut(v, c.face, c.i + di, c.j + dj, f, type) !== 'ok') continue;
        if (w.buildings.check(c.face, c.i + di, c.j + dj, f, false, type).result !== 'ok') continue;
        if (n++ < skip) continue;
        return { face: c.face, i: c.i + di, j: c.j + dj, facing: f };
      }
  throw new Error('no spot');
}

/** A finished lodge of village v (placed straight away, as the tools do). */
export function finishedLodge(w: World, type: number, v = 0): Building {
  const s = lodgeSpot(w, type, v);
  const before = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type });
  w.step();
  const b = w.buildings.list[before];
  if (!b || b.type !== type) throw new Error('lodge not placed');
  b.village = v;
  return b;
}

export const mine = (w: World, v = 0) => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);
