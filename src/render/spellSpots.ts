/**
 * Step 12a, tools only (shots, videos, the speed run): places near a village that show each land spell well. Reads
 * the rules' heights; returns unit directions.
 *  - bridge: from a beach point (where she stands) across 15-26 m of water to land;
 *  - level: a slope (3 m or more of fall inside 12 m) clear of buildings;
 *  - hunger: a shore point (land, the sea within 12 m), clear of buildings;
 *  - mountain: open land 40-60 m out, clear of buildings by 26 m.
 */
import type { World } from '../sim/world';
import { SPHERE_UNITS } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';

type D = [number, number, number];

export function spellSpots(world: World, v: number, villageDir: readonly number[]): { bridge: { from: D; to: D } | null; level: D | null; hunger: D | null; mountain: D | null } {
  void v;
  const g = world.units.graph;
  const H = (p: number): number => world.terrain.heights[g.face[p]][g.idx[p]];
  const dir = (p: number): D => {
    const l = Math.hypot(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]);
    return [g.pos[p * 3] / l, g.pos[p * 3 + 1] / l, g.pos[p * 3 + 2] / l];
  };
  const M = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 200;
  const c = villageDir;
  const near: number[] = [];
  for (let p = 0; p < g.count; p++) {
    const m = M(dir(p), c);
    if (m > 12 && m < 120) near.push(p);
  }
  const blds = world.buildings.list.map((b) => {
    const id = g.idOf[b.face][b.cells[1] * (GRID_N + 1) + b.cells[0]];
    return dir(id);
  });
  const clear = (d: readonly number[], m: number): boolean => blds.every((b) => M(b, d) > m);
  const around = (p: number, rM: number): number[] => {
    const d = dir(p);
    return near.filter((q) => M(dir(q), d) <= rM);
  };
  const out: ReturnType<typeof spellSpots> = { bridge: null, level: null, hunger: null, mountain: null };
  near.sort((a, b) => M(dir(a), c) - M(dir(b), c) || a - b);
  // The bridge: beach point A, land B 15-26 m away, water between.
  for (const a of near) {
    if (out.bridge) break;
    if (H(a) < 30 || H(a) > 300 || !clear(dir(a), 10) || M(dir(a), c) > 90) continue;
    const A = dir(a);
    for (const b of near) {
      const B = dir(b);
      const m = M(A, B);
      if (m < 14 || m > 27 || H(b) < 30 || H(b) > 400) continue;
      let wet = 0;
      for (let k = 2; k <= 8; k++) {
        const t = k / 10;
        const P = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
        const l = Math.hypot(P[0], P[1], P[2]);
        const q = g.nearest([Math.round((P[0] / l) * SPHERE_UNITS), Math.round((P[1] / l) * SPHERE_UNITS), Math.round((P[2] / l) * SPHERE_UNITS)], g.locate([Math.round((P[0] / l) * SPHERE_UNITS), Math.round((P[1] / l) * SPHERE_UNITS), Math.round((P[2] / l) * SPHERE_UNITS)]));
        if (H(q) < -80) wet++;
      }
      if (wet >= 4) {
        out.bridge = { from: A, to: B };
        break;
      }
    }
  }
  for (const p of near) {
    const d = dir(p);
    const m = M(d, c);
    if (!out.level && m > 20 && H(p) > 150 && clear(d, 20)) {
      const r = around(p, 12).map(H);
      if (Math.min(...r) > 60 && Math.max(...r) - Math.min(...r) > 300) out.level = d;
    }
    if (!out.hunger && m > 22 && H(p) > 40 && H(p) < 250 && clear(d, 18)) {
      const r = around(p, 12).map(H);
      if (Math.min(...r) < -150) out.hunger = d;
    }
    if (!out.mountain && m > 40 && m < 70 && H(p) > 150 && clear(d, 26)) {
      const r = around(p, 20).map(H);
      if (Math.min(...r) > 20) out.mountain = d;
    }
  }
  return out;
}
