import { expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { STOREHOUSE } from '../src/sim/buildings';
import { pointIndex } from '../src/sim/cube';
import { hutTargets } from '../src/render/hutGame';

it('step 178: a building at an outpost shows its own tribe, also where another tribe\'s village is nearer', () => {
  const w = new World(1), U = w.units, G = U.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 4, wood: 40 });
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.step();
  const unit = (p: readonly number[]): number[] => { const l = Math.hypot(p[0], p[1], p[2]); return p.map((x) => x / l); };
  const dirs = w.terrain.villages.map((_, v) => unit(U.villagePos(v)));
  const nearest = (d: number[]): number => dirs.map((v, k) => [v[0] * d[0] + v[1] * d[1] + v[2] * d[2], k]).sort((a, b) => b[0] - a[0])[0][1];
  let placed = false;
  for (let p = 0; p < G.count && !placed; p += 7) {
    if (nearest(unit([G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]])) === 1) continue;
    const face = G.face[p], i = G.idx[p] % N1, j = Math.trunc(G.idx[p] / N1);
    if (G.idOf[face][pointIndex(i, j)] !== p || U.canPlaceHut(1, face, i, j, 0, STOREHOUSE) !== 'ok') continue;
    w.issue({ kind: 'placeHut', village: 1, face, i, j, facing: 0, ids: [], type: STOREHOUSE });
    w.step();
    placed = true;
  }
  const b = w.buildings.list[w.buildings.list.length - 1];
  expect([b.type, b.village]).toEqual([STOREHOUSE, 1]);
  const t = hutTargets(w, dirs, 0).find((x) => x.key === b.id)!;
  expect(nearest([...t.dir])).not.toBe(1);
  expect(t.tribe).toBe(1);
}, 60000);
