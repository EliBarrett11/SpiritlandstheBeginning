/** Step 238: canoes with five aboard sent to cliffs (and to gentle shores): who drowns, how far they come. Args: seeds, tries a seed. */
import { matchWorld } from '../test/train10b.helpers';
import { BOAT } from '../src/sim/vessels';
import { DEAD, DROWNED, ROLE_SHIELD } from '../src/sim/units';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SPHERE_UNITS } from '../src/sim/cube';
const seeds = (process.argv[2] ?? '4').split(',').map(Number), tries = Number(process.argv[3] ?? 8);
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
for (const seed of seeds) {
  const w = matchWorld(seed, 4, 0, 0), U = w.units, VS = U.vessels, g = U.graph;
  const H = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
  const cliff: number[] = [], gentle: number[] = [];
  for (let p = 0; p < g.count; p++) {
    if (H(p) < 20) continue;
    let by = false;
    for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (VS.floats(g.nList[k])) by = true;
    if (by) (H(p) > 250 ? cliff : gentle).push(p);
  }
  for (const [name, set] of [['cliff', cliff], ['gentle', gentle]] as const) {
    let out = 0, stay = 0, drowned = 0, dead = 0, stuck = 0, ms = 0;
    const far: number[] = [];
    for (let n = 0; n < tries && set.length; n++) {
      const p = set[Math.floor(((n + 0.5) * set.length) / tries)];
      // From open water 20 to 60 steps out.
      let left = 400;
      const way = VS.search(VS.floatNear(p), (q) => VS.floats(q) && --left <= 0, (q) => VS.floats(q), 20000);
      if (!way?.length) continue;
      w.issue({ kind: 'spawnVessel', village: 0, vkind: BOAT, at: VS.posOf(way[way.length - 1]) as never });
      w.step();
      const v = VS.list[VS.list.length - 1], had = new Set(U.list.map((u) => u.id));
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 5, at: U.villagePos(0) });
      w.step();
      const us = U.list.filter((u) => !had.has(u.id));
      us.forEach((u, k) => (U as never as { seat(a: unknown, b: unknown, k: number): void }).seat(u, v, k));
      const t = performance.now();
      w.issue({ kind: 'sail', village: 0, vessel: v.id, target: VS.posOf(p) });
      w.step();
      ms = Math.max(ms, performance.now() - t);
      let k = 0;
      for (; k < 3000 && v.target; k++) w.step();
      if (v.target) stuck++;
      if (VS.aboard(v)) stay++; else out++;
      far.push(Math.round(m(v.p, VS.posOf(p))));
      for (k = 0; k < 400; k++) w.step();
      for (const u of us) { if (u.state === DROWNED || !U.byId(u.id)) drowned++; else if (u.state === DEAD) dead++; }
      for (const u of us) if (U.byId(u.id)) (U as never as { list: unknown[] }).list.splice(U.list.indexOf(u), 1);
      VS.wreck(v, w.tick);
      w.step();
    }
    console.log(`seed ${seed} ${name} (${set.length} points): landed ${out}, stayed aboard ${stay}, stuck ${stuck}; drowned ${drowned}, dead ${dead} of ${(out + stay) * 5}; order ms ${ms.toFixed(1)}; m from the click ${far.join(',')}`);
  }
}
