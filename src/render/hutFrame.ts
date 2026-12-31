import type { World } from '../sim';
import { byJoin, FACING_DIRS, HEALTH_FULL, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, PROGRESS_FULL, STOREHOUSE, type Building } from '../sim/buildings';
import { rng } from './hutKit';
import { STORE_HALF } from './storeKit';
import { gridToDir } from './terrainMath';

/**
 * World frame of a building (pure maths, no GPU): the footprint centre's direction (unit) and the door's direction
 * (unit, along the ground). The kit's local frame is x = up x door, y = up, z = door.
 */
export function hutFrame(b: Pick<Building, 'face' | 'cx16' | 'cy16' | 'facing'>): { dir: number[]; fwd: number[] } {
  const s = b.cx16 / 16, t = b.cy16 / 16;
  const d = [0, 0, 0], e = [0, 0, 0];
  gridToDir(b.face, s, t, d);
  const [fi, fj] = FACING_DIRS[b.facing];
  // Step 242: by a join of the planet's faces the grid bends: the mean of both sides (as Units.siteFrame).
  const join = byJoin(s, t), a = [0, 0, 0], m = join ? 2 : 0.25;
  gridToDir(b.face, s + fi * m, t + fj * m, e);
  if (join) gridToDir(b.face, s - fi * m, t - fj * m, a);
  const from = join ? a : d;
  const f = [e[0] - from[0], e[1] - from[1], e[2] - from[2]];
  const up = f[0] * d[0] + f[1] * d[1] + f[2] * d[2];
  const fw = [f[0] - d[0] * up, f[1] - d[1] * up, f[2] - d[2] * up];
  const l = Math.hypot(fw[0], fw[1], fw[2]);
  return { dir: d, fwd: fw.map((v) => v / l) };
}

/** The kit is laid out for a plot of x +-3 m across and z +-6 m along the door axis. */
export const KIT_HALF_X = 3;
export const KIT_HALF_Z = 6;

/**
 * How much to stretch a Hut's ground plan (across, along) so it fills its levelled plot exactly: cells on the cube
 * sphere are not all the same size (about 2.3 to 3.3 m), so a fixed plan would hang over the plot's edge on small
 * cells. Heights are never scaled (the door stays 1.8 m tall).
 */
export function hutScale(b: Pick<Building, 'face' | 'cx16' | 'cy16' | 'facing' | 'cells'>, radius: number): number[] {
  const fr = hutFrame(b);
  const u = fr.dir, z = fr.fwd;
  const x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
  let hx = 0, hz = 0;
  const d = [0, 0, 0];
  for (let c = 0; c < b.cells.length; c += 2)
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      gridToDir(b.face, b.cells[c] + di, b.cells[c + 1] + dj, d);
      const v = [d[0] - u[0], d[1] - u[1], d[2] - u[2]];
      hx = Math.max(hx, Math.abs((v[0] * x[0] + v[1] * x[1] + v[2] * x[2]) * radius));
      hz = Math.max(hz, Math.abs((v[0] * z[0] + v[1] * z[1] + v[2] * z[2]) * radius));
    }
  // A diagonal plot is a staircase: its corners are not level ground, so it uses the narrower of the two.
  const diag = (b.facing & 1) === 1;
  const sx = hx / KIT_HALF_X, sz = hz / KIT_HALF_Z;
  const k = (v: number): number => Math.min(1.2, Math.max(0.75, v));
  return diag ? [k(Math.min(sx, sz) * 0.8), k(Math.min(sx, sz) * 0.8)] : [k(sx), k(sz)];
}

/**
 * Step 10a: a lodge's plan stretch: the lodge kit is drawn for a 9 x 9 m plot (3 x 3 cells); scaled the same both
 * ways (round lodges stay round) to the plot's narrower half-width, clamped like a Hut's.
 */
export const LODGE_HALF = 4.5;
export function lodgeScale(b: Pick<Building, 'face' | 'cx16' | 'cy16' | 'facing' | 'cells'> & { type?: number }, radius: number): number[] {
  const fr = hutFrame(b);
  const u = fr.dir, z = fr.fwd;
  const x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
  let hx = 0, hz = 0;
  const d = [0, 0, 0];
  for (let c = 0; c < b.cells.length; c += 2)
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      gridToDir(b.face, b.cells[c] + di, b.cells[c + 1] + dj, d);
      const v = [d[0] - u[0], d[1] - u[1], d[2] - u[2]];
      hx = Math.max(hx, Math.abs((v[0] * x[0] + v[1] * x[1] + v[2] * x[2]) * radius));
      hz = Math.max(hz, Math.abs((v[0] * z[0] + v[1] * z[1] + v[2] * z[2]) * radius));
    }
  // A diagonal plot is a square turned 45 degrees: its inscribed square is the half-diagonal / sqrt 2.
  const half = (b.facing & 1) === 1 ? Math.min(hx, hz) * 0.7071 : Math.min(hx, hz);
  // Step 50 (Elliott): the big lodges fill their 4 x 4-cell plots (k up to 4/3) and grow taller above the door (the
  // third value: the height stretch over LODGE_DOOR_TOP; the door stays one person tall). The Shade's pit-house is
  // drawn the size of a small Hut, on a small Hut's plot.
  if (b.type === LODGE_SHADE) return (b.facing & 1) === 1 ? [0.6, 0.6, 1] : [0.66, 0.66, 1];
  // A Storehouse is drawn for its 5 x 5 cells.
  if (b.type === STOREHOUSE) { const k = Math.min(1.15, Math.max(0.75, half / STORE_HALF)); return [k, k]; }
  if (b.type === undefined || b.type < LODGE_SHIELD || b.type > LODGE_TRUTH) {
    const k0 = Math.min(1.2, Math.max(0.75, half / LODGE_HALF));
    return [k0, k0];
  }
  const k = Math.min(1.34, Math.max(0.75, half / LODGE_HALF));
  return [k, k, Math.max(1, k)];
}

/** Step 50: lodge parts above this height (m, local) are stretched up by the plot's height stretch (scale[2]). */
export const LODGE_DOOR_TOP = 2.1;
/** A local height after the lodge's height stretch (k = scale[2], 1 for everything else). */
export function stretchY(y: number, k = 1): number {
  return y <= LODGE_DOOR_TOP ? y : LODGE_DOOR_TOP + (y - LODGE_DOOR_TOP) * k;
}

/** A local kit point (x, y, z) of a building on its plot, to world (planet centre at the origin). */
export function hutToWorld(frame: { dir: number[]; fwd: number[] }, levelM: number, radius: number, p: readonly number[], scale: readonly number[] = [1, 1]): number[] {
  const u = frame.dir, z = frame.fwd;
  const x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
  const px = p[0] * scale[0], pz = p[2] * scale[1];
  // The plan bends with the planet: the plot is level on the sphere, not on a flat plane (9 cm drop 6 m out).
  const h = radius + levelM + stretchY(p[1], scale[2] ?? 1) - (px * px + pz * pz) / (2 * radius);
  return [0, 1, 2].map((k) => u[k] * h + x[k] * px + z[k] * pz);
}

/** A spot near village `v` where a Hut fits with any of the eight facings (for the viewer). */
export function findHutSpot(world: World, v: number, types: readonly number[] = [0]): { face: number; i: number; j: number } {
  const c = world.terrain.villages[v];
  for (let ring = 2; ring < 30; ring++)
    for (let a = 0; a < 16; a++) {
      const i = c.i + Math.round(Math.cos((a / 16) * Math.PI * 2) * ring);
      const j = c.j + Math.round(Math.sin((a / 16) * Math.PI * 2) * ring);
      let ok = true;
      for (let f = 0; f < 8 && ok; f++) for (const t of types) ok = ok && world.buildings.check(c.face, i, j, f, false, t).result === 'ok';
      if (ok) return { face: c.face, i, j };
    }
  return { face: c.face, i: c.i, j: c.j };
}

/**
 * Debug spawn: `count` Huts in mixed sizes and stages around the villages (spread evenly), through the command
 * queue. Spots are checked against the rules and kept apart from each other so every plot is accepted.
 */
export function spawnHuts(world: World, count: number, seed = 61): number {
  const r = rng(seed);
  const vs = world.terrain.villages;
  const chosen: { face: number; i: number; j: number }[] = [];
  let issued = 0;
  for (let k = 0; k < count; k++) {
    const v = vs[k % vs.length];
    for (let tries = 0; tries < 600; tries++) {
      const ring = 3 + Math.floor(r() * 10) + Math.floor(tries / 40);
      const ang = r() * Math.PI * 2;
      const i = v.i + Math.round(Math.cos(ang) * ring);
      const j = v.j + Math.round(Math.sin(ang) * ring);
      if (chosen.some((c) => c.face === v.face && Math.max(Math.abs(c.i - i), Math.abs(c.j - j)) < 6)) continue;
      // Door towards the village centre (roughly), the nearest of the eight directions.
      const toC = Math.atan2(v.j - j, v.i - i);
      const facing = ((Math.round(toC / (Math.PI / 4)) % 8) + 8) % 8;
      if (world.buildings.check(v.face, i, j, facing).result !== 'ok') continue;
      chosen.push({ face: v.face, i, j });
      // Mixed: about half finished (all three sizes), the rest at every stage, a few damaged.
      const roll = r();
      const size = roll < 0.4 ? 0 : roll < 0.7 ? 1 : 2;
      const finished = r() < 0.55;
      const progress = finished ? PROGRESS_FULL : Math.floor(r() * 990);
      const health = r() < 0.15 ? HEALTH_FULL - 250 * (1 + Math.floor(r() * 3)) : HEALTH_FULL;
      world.issue({ kind: 'place', face: v.face, i, j, facing, size, progress, health });
      issued++;
      break;
    }
  }
  return issued;
}
