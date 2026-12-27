/**
 * Step 194: the edge of a tribe's land as smooth closed lines. The rules know the land as points of the ground's grid
 * (Units.zone); round every patch of them runs a line half-way between the last point in and the first point out, over
 * the seams of the planet's six faces too. Its steps are rounded off and it is cut into pieces of even length.
 * Pure numbers, tested in test/borderLine190.test.ts.
 */
import { pointIndex } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';

export interface LandGraph {
  readonly pos: ArrayLike<number>;
  readonly idOf: ArrayLike<ArrayLike<number>>;
}

/** The raw loops: each a closed ring of x, y, z on the unit sphere, half-way between a point in and a point out. */
export function landLoops(g: LandGraph, inside: (p: number) => boolean): number[][] {
  const links = new Map<string, string[]>(), at = new Map<string, [number, number]>();
  const mid = (a: number, b: number): string => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!at.has(k)) at.set(k, [a, b]);
    return k;
  };
  const join = (a: string, b: string): void => {
    for (const [x, y] of [[a, b], [b, a]]) {
      const l = links.get(x);
      if (l) l.push(y);
      else links.set(x, [y]);
    }
  };
  for (const ids of Array.from(g.idOf))
    for (let j = 0; j < GRID_N; j++)
      for (let i = 0; i < GRID_N; i++) {
        const c = [ids[pointIndex(i, j)], ids[pointIndex(i + 1, j)], ids[pointIndex(i + 1, j + 1)], ids[pointIndex(i, j + 1)]];
        const on = c.map(inside), n = on.filter(Boolean).length;
        if (n === 0 || n === 4) continue;
        // The square's sides that the line crosses; two opposite corners in: a line round each.
        if (n === 2 && on[0] === on[2]) {
          for (let k = 0; k < 4; k++) if (on[k]) join(mid(c[k], c[(k + 3) % 4]), mid(c[k], c[(k + 1) % 4]));
          continue;
        }
        const x: string[] = [];
        for (let k = 0; k < 4; k++) if (on[k] !== on[(k + 1) % 4]) x.push(mid(c[k], c[(k + 1) % 4]));
        join(x[0], x[1]);
      }
  const out: number[][] = [], left = new Set(links.keys());
  for (const first of links.keys()) {
    if (!left.has(first)) continue;
    const loop: number[] = [];
    let here: string | undefined = first;
    while (here !== undefined) {
      left.delete(here);
      const [a, b] = at.get(here)!, P = g.pos;
      const x = P[a * 3] + P[b * 3], y = P[a * 3 + 1] + P[b * 3 + 1], z = P[a * 3 + 2] + P[b * 3 + 2], l = Math.hypot(x, y, z);
      loop.push(x / l, y / l, z / l);
      here = links.get(here)!.find((k) => left.has(k));
    }
    out.push(loop);
  }
  return out;
}

/** A ring averaged with its neighbours `times` over (`size` numbers a point). */
export function smoothRing(ring: readonly number[], size: number, times: number): number[] {
  let a = [...ring];
  const n = a.length / size;
  for (let t = 0; t < times; t++) {
    const b = new Array<number>(a.length);
    for (let k = 0; k < n; k++) {
      const p = ((k + n - 1) % n) * size, q = ((k + 1) % n) * size;
      for (let c = 0; c < size; c++) b[k * size + c] = a[k * size + c] * 0.5 + (a[p + c] + a[q + c]) * 0.25;
    }
    a = b;
  }
  return a;
}

/** A smooth loop of unit directions, about `step` metres apart on a sphere of radius `r`; [] for one too small to draw. */
export function smoothLoop(raw: readonly number[], r: number, step: number, least = 14): number[] {
  const s = smoothRing(raw, 3, 14), n = s.length / 3, far = [0];
  for (let k = 0; k < n; k++) {
    const a = k * 3, b = ((k + 1) % n) * 3;
    far.push(far[k] + Math.hypot(s[a] - s[b], s[a + 1] - s[b + 1], s[a + 2] - s[b + 2]) * r);
  }
  const long = far[n];
  if (long < least) return [];
  const m = Math.max(8, Math.round(long / step)), out: number[] = [];
  for (let q = 0, k = 0; q < m; q++) {
    const d = (q * long) / m;
    while (far[k + 1] < d) k++;
    const f = (d - far[k]) / Math.max(1e-9, far[k + 1] - far[k]), a = k * 3, b = ((k + 1) % n) * 3;
    const x = s[a] + (s[b] - s[a]) * f, y = s[a + 1] + (s[b + 1] - s[a + 1]) * f, z = s[a + 2] + (s[b + 2] - s[a + 2]) * f, l = Math.hypot(x, y, z);
    out.push(x / l, y / l, z / l);
  }
  return out;
}
