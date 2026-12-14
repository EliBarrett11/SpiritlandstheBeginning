import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED, MIN_HEIGHT_CM, MAX_HEIGHT_CM, VILLAGE_DIAMETER_M, VILLAGE_SPACING_M, type Terrain } from '../src/sim/terrain';
import { GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { FACES, copiesOf, cubePos, isqrt, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { cubeToDir } from '../src/render/terrainMath';

/** Every distinct cube position that lies on more than one face, with all its copies. */
function sharedPoints(): { face: number; i: number; j: number }[][] {
  const out: { face: number; i: number; j: number }[][] = [];
  const seen = new Set<string>();
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j <= GRID_N; j++) {
      for (let i = 0; i <= GRID_N; i++) {
        if (i !== 0 && i !== GRID_N && j !== 0 && j !== GRID_N) continue;
        const p = cubePos(f, i, j);
        const key = p.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(copiesOf(p));
      }
    }
  }
  return out;
}

/** Position (metres) of a grid point on the sea-level sphere. */
function pos(f: number, i: number, j: number): number[] {
  const d = [0, 0, 0];
  cubeToDir(f, i, j, d);
  return d.map((x) => x * PLANET_RADIUS_M);
}

/** Every grid point (any face) within r metres of c. */
function near(c: number[], r: number): { face: number; i: number; j: number }[] {
  const out: { face: number; i: number; j: number }[] = [];
  const d = [0, 0, 0];
  for (let f = 0; f < 6; f++)
    for (let j = 0; j <= GRID_N; j++)
      for (let i = 0; i <= GRID_N; i++) {
        cubeToDir(f, i, j, d);
        if (Math.hypot(d[0] * PLANET_RADIUS_M - c[0], d[1] * PLANET_RADIUS_M - c[1], d[2] * PLANET_RADIUS_M - c[2]) <= r) out.push({ face: f, i, j });
      }
  return out;
}

const cache = new Map<number, Terrain>();
const terrain = (seed: number): Terrain => {
  let t = cache.get(seed);
  if (!t) cache.set(seed, (t = generateTerrain(seed)));
  return t;
};

describe('cube grid maths', () => {
  it('isqrt is exact', () => {
    for (const x of [0, 1, 2, 3, 4, 15, 16, 17, 99, 100, 101, 2 ** 31 - 1, 25769803776, 2 ** 52 + 12345]) {
      const r = isqrt(x);
      expect(r * r).toBeLessThanOrEqual(x);
      expect((r + 1) * (r + 1)).toBeGreaterThan(x);
    }
  });

  it('every face basis is right-handed (u x v = n)', () => {
    for (const { n, u, v } of FACES) {
      expect([u[1] * v[2] - u[2] * v[1] + 0, u[2] * v[0] - u[0] * v[2] + 0, u[0] * v[1] - u[1] * v[0] + 0]).toEqual([...n]);
    }
  });

  it('edges have 2 copies, corners 3; 12 edges x (GRID_N - 1) + 8 corners shared points', () => {
    const shared = sharedPoints();
    expect(shared.filter((c) => c.length === 2).length).toBe(12 * (GRID_N - 1));
    expect(shared.filter((c) => c.length === 3).length).toBe(8);
    expect(shared.every((c) => c.length >= 2)).toBe(true);
  });

  it('integer spherify lies on a sphere and matches the drawn (float) mapping', () => {
    const d = [0, 0, 0];
    for (let f = 0; f < 6; f++) {
      for (const [i, j] of [[0, 0], [GRID_N / 2, GRID_N / 2], [37, 57], [GRID_N, 3], [GRID_N, GRID_N]]) {
        const s = spherifyInt(cubePos(f, i, j));
        const r = Math.hypot(s[0], s[1], s[2]);
        expect((Math.abs(r - SPHERE_UNITS) / SPHERE_UNITS) * PLANET_RADIUS_M).toBeLessThan(0.005); // < 5 mm
        cubeToDir(f, i, j, d);
        // Within 7 mm of the drawn position (1e-5 of the radius on the 700 m planet, where this was written).
        for (let c = 0; c < 3; c++) expect(Math.abs(s[c] / SPHERE_UNITS - d[c]) * PLANET_RADIUS_M).toBeLessThan(0.007);
      }
    }
  });
});

describe('terrain generation', () => {
  it('the same seed gives the same height checksum; different seeds differ', () => {
    const a = generateTerrain(DEFAULT_SEED).checksum();
    expect(terrain(DEFAULT_SEED).checksum()).toBe(a);
    expect(terrain(2).checksum()).not.toBe(a);
    expect(terrain(3).checksum()).not.toBe(terrain(2).checksum());
  });

  it('the same seed gives the same world: heights, village sites and sea level', () => {
    const a = generateTerrain(DEFAULT_SEED);
    const b = generateTerrain(DEFAULT_SEED);
    expect(b.checksum()).toBe(a.checksum());
    expect(b.villages).toEqual(a.villages);
    expect(generateTerrain(2).villages).not.toEqual(a.villages);
  });

  // Step 5r: peaks of about 45-60 m on the 200 m planet (over 50 m was the 700 m planet's).
  it('heights are int32 centimetres within -40 m .. +60 m, with peaks over 45 m', () => {
    const t = terrain(DEFAULT_SEED);
    let lo = Infinity;
    let hi = -Infinity;
    for (const a of t.heights) {
      expect(a).toBeInstanceOf(Int32Array);
      for (const h of a) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    expect(lo).toBeGreaterThanOrEqual(MIN_HEIGHT_CM);
    expect(hi).toBeLessThanOrEqual(MAX_HEIGHT_CM);
    expect(hi).toBeGreaterThan(4500);
    expect(lo).toBeLessThan(-3000);
  });

  it('shared edge and corner points are identical on every face', () => {
    const t = terrain(DEFAULT_SEED);
    for (const copies of sharedPoints()) {
      const h = copies.map((c) => t.heightAt(c.face, c.i, c.j));
      expect(new Set(h).size).toBe(1);
    }
  });

  it('setHeight keeps shared copies identical (and changes the checksum)', () => {
    const t = generateTerrain(5);
    const before = t.checksum();
    // A corner, an edge point and an interior point, written through different faces.
    const corner = { face: 2, i: 0, j: 0 };
    const edge = { face: 4, i: GRID_N, j: 77 };
    const inner = { face: 1, i: 100, j: 100 };
    t.setHeight(corner, 1234);
    t.setHeight(edge, -567);
    t.setHeight(inner, 890);
    for (const [p, h] of [[corner, 1234], [edge, -567], [inner, 890]] as const) {
      const copies = copiesOf(cubePos(p.face, p.i, p.j));
      expect(copies.length).toBe(p === corner ? 3 : p === edge ? 2 : 1);
      for (const c of copies) expect(t.heightAt(c.face, c.i, c.j)).toBe(h);
    }
    for (const copies of sharedPoints()) {
      expect(new Set(copies.map((c) => t.heightAt(c.face, c.i, c.j))).size).toBe(1);
    }
    expect(t.checksum()).not.toBe(before);
  });

  it.each([DEFAULT_SEED, 1, 2, 4, 5, 6])('land is 45-55%% of the planet (seed %i)', (seed) => {
    const info = terrain(seed).info();
    expect(info.landPer10k).toBeGreaterThanOrEqual(4500);
    expect(info.landPer10k).toBeLessThanOrEqual(5500);
  });

  it.each([DEFAULT_SEED, 1, 2])('4 villages on land, 6-15 m high, no slope over 10 degrees across the whole site (seed %i)', (seed) => {
    const t = terrain(seed);
    expect(t.villages.length).toBe(4);
    for (const v of t.villages) {
      const c = pos(v.face, v.i, v.j);
      let worst = 0;
      let count = 0;
      // Every grid point within the site's radius (on any face), and the slope to its grid neighbours on the same face.
      for (const p of near(c, VILLAGE_DIAMETER_M / 2)) {
        count++;
        const h = t.heightAt(p.face, p.i, p.j);
        expect(h).toBeGreaterThanOrEqual(600);
        expect(h).toBeLessThanOrEqual(1500);
        const a = pos(p.face, p.i, p.j);
        for (const [ni, nj] of [[p.i + 1, p.j], [p.i, p.j + 1], [p.i - 1, p.j], [p.i, p.j - 1]]) {
          if (ni < 0 || nj < 0 || ni > GRID_N || nj > GRID_N) continue;
          const q = pos(p.face, ni, nj);
          const run = Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]);
          const rise = Math.abs(t.heightAt(p.face, ni, nj) - h) / 100;
          worst = Math.max(worst, (Math.atan2(rise, run) * 180) / Math.PI);
        }
      }
      // Nearly every grid point of the disc (3 m cells) was checked.
      expect(count).toBeGreaterThan(0.8 * (Math.PI * (VILLAGE_DIAMETER_M / 2) ** 2) / ((Math.PI / 2) * PLANET_RADIUS_M / GRID_N) ** 2);
      expect(worst).toBeLessThan(10);
    }
  });

  // The headland ring scales with the site (90 and 150 m around the old 120 m villages).
  const VS = VILLAGE_DIAMETER_M / 120;
  it('village 0 is a headland: sea between 68 and 113 m on one side', () => {
    const t = terrain(DEFAULT_SEED);
    const v = t.villages[0];
    const c = pos(v.face, v.i, v.j);
    let sea = 0;
    let n = 0;
    for (const p of near(c, 150 * VS)) {
      const q = pos(p.face, p.i, p.j);
      if (Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < 90 * VS) continue;
      n++;
      if (t.heightAt(p.face, p.i, p.j) < 0) sea++;
    }
    expect(sea / n).toBeGreaterThan(0.1);
    expect(sea / n).toBeLessThan(0.7);
  });

  it.each([DEFAULT_SEED, 1, 2, 4, 5])('every pair of villages is 340-420 m apart along the surface (seed %i)', (seed) => {
    const t = terrain(seed);
    const dirs = t.villages.map((v) => pos(v.face, v.i, v.j).map((x) => x / PLANET_RADIUS_M));
    for (let a = 0; a < dirs.length; a++)
      for (let b = a + 1; b < dirs.length; b++) {
        const dot = dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1] + dirs[a][2] * dirs[b][2];
        const arc = Math.acos(Math.min(1, dot)) * PLANET_RADIUS_M;
        expect(arc).toBeGreaterThanOrEqual(VILLAGE_SPACING_M[0]);
        expect(arc).toBeLessThanOrEqual(VILLAGE_SPACING_M[1]);
      }
  });

});
