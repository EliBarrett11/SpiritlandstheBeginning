import { GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PATHING } from '../src/sim/economy';
import type { World } from '../src/sim/world';

/** Metres walked from each village centre to the nearest place a Dock can stand (Infinity where there is none). */
export function dockWalks(w: World): { walk: number; spots: number; at: number }[] {
  const g = w.units.graph, S = GRID_N + 1;
  const cm = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
  const fits = (p: number): boolean => {
    const i = g.idx[p] % S, j = Math.floor(g.idx[p] / S);
    return cm(p) < 250 && cm(p) > -160 && [0, 2, 4, 6].some((f) => (w.units as unknown as { buildings: { checkDock(f: number, i: number, j: number, d: number): { result: string } } }).buildings.checkDock(g.face[p], i, j, f).result === 'ok');
  };
  return w.terrain.villages.map((v) => {
    /** The straight way there in metres, where it can be walked (units cut corners; the graph's steps cannot). */
    const from = g.idOf[v.face][v.j * S + v.i];
    const straight = (p: number): number => {
      const A = [0, 1, 2].map((q) => g.pos[from * 3 + q]), B = [0, 1, 2].map((q) => g.pos[p * 3 + q]);
      const m = (Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) / SPHERE_UNITS) * PLANET_RADIUS_M;
      const n = Math.ceil(m / 1.5);
      let last = from;
      for (let q = 1; q <= n; q++) {
        const at = A.map((a, k) => a + ((B[k] - a) * q) / n), l = Math.hypot(at[0], at[1], at[2]);
        const next = g.nearest([0, 1, 2].map((k) => Math.round((at[k] * SPHERE_UNITS) / l)) as [number, number, number], last);
        if (cm(next) < -PATHING.deepCm || w.units.paths.blocked[next]) return Infinity;
        if (next !== last) {
          const run = (Math.hypot(...[0, 1, 2].map((k) => g.pos[next * 3 + k] - g.pos[last * 3 + k])) / SPHERE_UNITS) * PLANET_RADIUS_M;
          if ((Math.abs(cm(next) - cm(last)) * 10) / run > PATHING.maxGradePerMille) return Infinity;
        }
        last = next;
      }
      return 2 * PLANET_RADIUS_M * Math.asin(m / (2 * PLANET_RADIUS_M));
    };
    const dist = new Float64Array(g.count).fill(Infinity);
    // Buckets of half a metre.
    dist[from] = 0;
    const buckets: number[][] = [[from]];
    let walk = Infinity, spots = 0, at = -1;
    for (let b = 0; b < buckets.length && b < 500; b++) {
      for (const p of buckets[b] ?? []) {
        if (Math.floor(dist[p] * 2) !== b) continue;
        if (fits(p)) { spots++; const d = Math.min(dist[p], straight(p)); if (d < walk) { walk = d; at = p; } }
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
          const nb = g.nList[k];
          if (cm(nb) < -PATHING.deepCm || w.units.paths.blocked[nb]) continue;
          const run = (Math.hypot(g.pos[p * 3] - g.pos[nb * 3], g.pos[p * 3 + 1] - g.pos[nb * 3 + 1], g.pos[p * 3 + 2] - g.pos[nb * 3 + 2]) / SPHERE_UNITS) * PLANET_RADIUS_M;
          if ((Math.abs(cm(nb) - cm(p)) * 10) / run > PATHING.maxGradePerMille) continue;
          const d = dist[p] + run;
          if (d >= dist[nb] - 1e-6) continue;
          dist[nb] = d;
          (buckets[Math.floor(d * 2)] ??= []).push(nb);
        }
      }
    }
    return { walk, spots, at };
  });
}
