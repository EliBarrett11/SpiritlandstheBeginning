/** Step 10b test helpers: a match-start village with finished lodges. */
import { World } from '../src/sim/world';
import { LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, type Building } from '../src/sim/buildings';
import { ALIVE, KIN, ROLE_EMBER, ROLE_KIN, unitsFromCm } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';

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

/** The perf-10b scene in the rules alone (400 units, 80 warriors, lodges training, Emberthrowers on dummies); step 12a reuses it. */
export function scene10b(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  const nv = w.terrain.villages.length;
  const others = Math.max(1, nv - 1);
  for (let v = 1; v <= others; v++) w.issue({ kind: 'spawnKin', village: v % nv, count: Math.trunc(268 / others) + (v <= 268 % others ? 1 : 0), wander: true });
  for (let v = 0; v < Math.min(4, nv); v++) w.issue({ kind: 'spawnCaller', village: v });
  w.step();
  w.issue({ kind: 'setupVillage', village: 0, huts: 8, kin: 0, wood: 0 });
  w.issue({ kind: 'spawnKin', village: 0, count: 120, wander: true });
  w.step();
  w.woods.addStart(w.units.piles[0]!.id, 0, 80);
  for (let k = 0; k < 10; k++) w.step();
  const lodges = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE].map((t) => finishedLodge(w, t));
  const c = w.terrain.villages[0];
  const own = w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.role === ROLE_KIN);
  const centre = w.units.villagePos(0);
  const d2 = (p: readonly number[]) => (p[0] - centre[0]) ** 2 + (p[1] - centre[1]) ** 2 + (p[2] - centre[2]) ** 2;
  own.sort((a, b) => d2(a.p) - d2(b.p) || a.id - b.id);
  // 80 warriors from the Kin furthest out.
  const far = own.slice(-80).map((u) => u.id);
  for (let r = 1; r <= 4; r++) w.issue({ kind: 'train', ids: far.slice((r - 1) * 20, r * 20), role: r });
  // 10 choppers on the nearest trees.
  const near = own.slice(0, own.length - 80).map((u) => u.id);
  const trees: number[] = [];
  for (let t = 0; t < w.trees.count && trees.length < 10; t++) {
    if (!w.woods.hasWork(t)) continue;
    if (w.trees.face[t] !== c.face || Math.abs(w.trees.i[t] - c.i) > 25 || Math.abs(w.trees.j[t] - c.j) > 25) continue;
    trees.push(t);
  }
  trees.forEach((t, i) => w.issue({ kind: 'chop', ids: [near[12 + i]], tree: t }));
  w.step();
  // 6 dummies 26 m from the village centre (3 m apart), the Emberthrowers on them; the lines full.
  const at = w.units.villagePos(0);
  const m = unitsFromCm(100);
  for (let k = 0; k < 6; k++) {
    const q = [at[0] + (k - 2.5) * 3 * m, at[1] + 26 * m, at[2]];
    const n = Math.hypot(q[0], q[1], q[2]);
    w.issue({ kind: 'placeDummy', target: [Math.round((q[0] / n) * SPHERE_UNITS), Math.round((q[1] / n) * SPHERE_UNITS), Math.round((q[2] / n) * SPHERE_UNITS)], dummy: 0 });
  }
  w.step();
  const ember = w.units.list.filter((u) => u.role === ROLE_EMBER && u.village === 0).map((u) => u.id);
  ember.forEach((id, k) => {
    const d = w.units.dummies[k % Math.max(1, w.units.dummies.length)];
    if (d) w.issue({ kind: 'attack', ids: [id], dummy: d.id });
  });
  for (const b of lodges) w.issue({ kind: 'trainCall', lodge: b.id, count: 5 });
  w.step();
  return w;
}

export const topUp = (w: World): void => {
  for (const q of w.units.lodgeQ.values()) if (q.ids.length < 5) w.issue({ kind: 'trainCall', lodge: q.lodge, count: 5 - q.ids.length });
};

