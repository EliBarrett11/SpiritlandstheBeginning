import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED } from '../src/sim/terrain';
import { GRID_N } from '../src/sim/planetConstants';
import { HeightField, R, cubeToDir, dirToFace, detailAt, type FaceST } from '../src/render/terrainMath';
import {
  HeightBounds, MAX_LEVEL, P, VERTS, buildChunk, buildIndices, makeChunk, morphFactor, morphRange, sizeM, SPLIT, selectChunks,
  type Chunk,
} from '../src/render/terrainLod';
import { Rng } from '../src/sim/rng';
import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import { CameraRig, MAX_ALTITUDE } from '../src/render/cameraRig';

const terrain = generateTerrain(DEFAULT_SEED);
const hf = new HeightField(terrain);
const bounds = new HeightBounds(hf);

/** Deterministic pseudo-random numbers for the tests. */
const rng = new Rng(99);
const rand = (): number => rng.nextU32() / 4294967296;

describe('render terrain maths', () => {
  it('dirToFace inverts cubeToDir', () => {
    const d = [0, 0, 0];
    const out: FaceST = { face: 0, s: 0, t: 0 };
    for (let k = 0; k < 2000; k++) {
      const f = k % 6;
      const s = rand() * GRID_N;
      const t = rand() * GRID_N;
      cubeToDir(f, s, t, d);
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 6);
      dirToFace(d[0], d[1], d[2], out);
      expect(out.face).toBe(f);
      expect(out.s).toBeCloseTo(s, 4);
      expect(out.t).toBeCloseTo(t, 4);
    }
  });

  it('render detail stays under 30 cm', () => {
    let worst = 0;
    for (let k = 0; k < 20000; k++) {
      const x = rand() - 0.5, y = rand() - 0.5, z = rand() - 0.5;
      const l = Math.hypot(x, y, z);
      worst = Math.max(worst, Math.abs(detailAt(x / l, y / l, z / l)));
    }
    expect(worst).toBeLessThan(0.3);
  });

  it('smooth height passes through the game grid (except smoothed cliff steps) and is continuous across face edges', () => {
    const cell = ((Math.PI / 2) * R) / GRID_N;
    const H = (f: number, i: number, j: number): number => terrain.heightAt(f, i, j) / 100;
    let checked = 0;
    for (let k = 0; k < 400; k++) {
      const f = k % 6;
      const i = Math.floor(rand() * (GRID_N + 1));
      const j = Math.floor(rand() * (GRID_N + 1));
      const edge = i === 0 || j === 0 || i === GRID_N || j === GRID_N;
      if (!edge) {
        const g = Math.max(Math.abs(H(f, i + 1, j) - H(f, i - 1, j)), Math.abs(H(f, i, j + 1) - H(f, i, j - 1))) / (2 * cell);
        if (g >= 0.5) {
          // Render-only cliff smoothing: moved toward the local average, never far.
          expect(Math.abs(hf.smooth(f, i, j) - H(f, i, j))).toBeLessThan(4);
          continue;
        }
      }
      expect(hf.smooth(f, i, j)).toBeCloseTo(H(f, i, j), 4);
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
    // Points just either side of every face edge: heights from the two faces agree closely.
    const d = [0, 0, 0];
    const st: FaceST = { face: 0, s: 0, t: 0 };
    let worst = 0;
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 300; k++) {
        const along = rand() * GRID_N;
        const edge = k % 4;
        const s = edge === 0 ? 0 : edge === 1 ? GRID_N : along;
        const t = edge === 2 ? 0 : edge === 3 ? GRID_N : along;
        cubeToDir(f, s, t, d);
        const a = hf.smooth(f, s, t);
        // The same point seen from the neighbouring face (nudge the direction across the edge).
        const n = [d[0], d[1], d[2]];
        const c = [0, 0, 0];
        cubeToDir(f, GRID_N / 2, GRID_N / 2, c);
        for (let q = 0; q < 3; q++) n[q] -= c[q] * 1e-7;
        dirToFace(n[0] + (d[0] - c[0]) * 1e-6, n[1] + (d[1] - c[1]) * 1e-6, n[2] + (d[2] - c[2]) * 1e-6, st);
        if (st.face === f) continue;
        worst = Math.max(worst, Math.abs(hf.smooth(st.face, st.s, st.t) - a));
      }
    }
    expect(worst).toBeLessThan(0.02);
  });
});

/** Ray from the planet centre along d against one mesh triangle; returns the distance or null. */
function rayTri(d: number[], a: number[], b: number[], c: number[]): number | null {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tv = [-a[0], -a[1], -a[2]];
  const u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
}

describe('terrain mesh', () => {
  const index = buildIndices();

  it('groundHeight matches the finest drawn mesh within 5 cm at 1,000 points', () => {
    let worst = 0;
    const d = [0, 0, 0];
    const fine = GRID_N / 2 ** MAX_LEVEL;
    let cf = 0;
    let cx0 = 0;
    let cy0 = 0;
    for (let k = 0; k < 1000; k++) {
      // 20 random finest chunks (every 50th point picks a new one; edges and corners of faces included), 50 points in each.
      if (k % 50 === 0) {
        cf = k % 6;
        cx0 = k === 0 ? 0 : k === 50 ? GRID_N - fine : Math.floor(rand() * 2 ** MAX_LEVEL) * fine;
        cy0 = k === 0 ? 0 : k === 50 ? GRID_N - fine : Math.floor(rand() * 2 ** MAX_LEVEL) * fine;
      }
      const f = cf;
      const s = cx0 + rand() * fine;
      const t = cy0 + rand() * fine;
      const x0 = cx0;
      const y0 = cy0;
      const chunk = chunkCache(f, x0, y0);
      cubeToDir(f, s, t, d);
      // Which quad of the chunk: intersect its two triangles.
      const qa = Math.min(P - 1, Math.floor(((s - x0) / fine) * P));
      const qb = Math.min(P - 1, Math.floor(((t - y0) / fine) * P));
      let hit: number | null = null;
      for (let dq = -1; dq <= 1 && hit === null; dq++)
        for (let ea = -1; ea <= 1 && hit === null; ea++) {
          const a0 = Math.max(0, Math.min(P - 1, qa + ea));
          const b0 = Math.max(0, Math.min(P - 1, qb + dq));
          const tri = 6 * (b0 * P + a0);
          for (let tt = 0; tt < 2 && hit === null; tt++) {
            const vs = [0, 1, 2].map((m) => {
              const vi = index[tri + tt * 3 + m];
              return [chunk.position[vi * 3], chunk.position[vi * 3 + 1], chunk.position[vi * 3 + 2]];
            });
            hit = rayTri(d, vs[0], vs[1], vs[2]);
          }
        }
      expect(hit).not.toBeNull();
      const meshH = (hit as number) - R;
      const g = hf.groundDir(d[0], d[1], d[2]);
      worst = Math.max(worst, Math.abs(meshH - g));
    }
    expect(worst).toBeLessThan(0.05);
  });

  it('no cracks: a fully morphed fine chunk edge lies exactly on its coarser neighbour', () => {
    // Two neighbouring chunks on face 4: a coarse one (level 2) and the fine level-3 chunks next to its right edge.
    const level = 2;
    const size = GRID_N / 2 ** level;
    const coarse = buildChunk(hf, 4, level, size, size);
    const fineA = buildChunk(hf, 4, level + 1, 2 * size, size);
    const fineB = buildChunk(hf, 4, level + 1, 2 * size, size * 1.5);
    let worst = 0;
    for (const [fine, offset] of [[fineA, 0], [fineB, P / 2]] as const) {
      for (let k = 0; k <= P; k++) {
        // Fine left edge (a = 0), row k, fully morphed (coarse shape).
        const fi = k * (P + 1);
        const fp = [0, 1, 2].map((c) => fine.coarsePos[fi * 3 + c]);
        // Coarse right edge (a = P): rows offset + k / 2 (exact vertex) or the midpoint of two.
        const row = offset + k / 2;
        const r0 = Math.floor(row);
        const r1 = Math.ceil(row);
        const cp = [0, 1, 2].map(
          (c) => 0.5 * (coarse.position[(r0 * (P + 1) + P) * 3 + c] + coarse.position[(r1 * (P + 1) + P) * 3 + c]),
        );
        worst = Math.max(worst, Math.hypot(fp[0] - cp[0], fp[1] - cp[1], fp[2] - cp[2]));
      }
    }
    expect(size).toBe(GRID_N / 4);
    expect(worst).toBeLessThan(1e-3);
  });

  it('no cracks across a face edge: neighbouring chunks share their edge vertices', () => {
    // Face 4 (+Z) right edge (s = N) meets face 0 (+X) left edge (s = 0), same t direction.
    const s3 = GRID_N / 8;
    const a = buildChunk(hf, 4, 3, GRID_N - s3, 2 * s3);
    const b = buildChunk(hf, 0, 3, 0, 2 * s3);
    let worst = 0;
    for (let k = 0; k <= P; k++) {
      const ia = k * (P + 1) + P;
      const ib = k * (P + 1);
      const pa = [0, 1, 2].map((c) => a.position[ia * 3 + c]);
      const pb = [0, 1, 2].map((c) => b.position[ib * 3 + c]);
      worst = Math.max(worst, Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]));
    }
    expect(worst).toBeLessThan(1e-3);
  });

  it('the morph reaches the coarse shape before the parent takes over, and is off where finer chunks touch', () => {
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const [, end] = morphRange(level);
      // The parent stops splitting when the camera is SPLIT x its size away: by then the child is fully morphed.
      expect(end).toBeLessThanOrEqual(SPLIT * sizeM(level - 1) + 1e-9);
      expect(morphFactor(level, SPLIT * sizeM(level - 1))).toBe(1);
      // Where this level borders a finer level (closer than its own split distance) it is not morphing.
      if (level < MAX_LEVEL) expect(morphFactor(level, SPLIT * sizeM(level))).toBe(0);
    }
  });

  it('chunk vertices stay inside their bounding sphere', () => {
    for (const [f, l, x, y] of [[0, 0, 0, 0], [2, 2, GRID_N / 4, GRID_N / 2], [4, 4, (GRID_N / 16) * 7, (GRID_N / 16) * 3]] as const) {
      const c = makeChunk(bounds, f, l, x, y);
      const m = buildChunk(hf, f, l, x, y);
      for (let k = 0; k < VERTS; k++) {
        const dx = m.position[k * 3] - c.cx, dy = m.position[k * 3 + 1] - c.cy, dz = m.position[k * 3 + 2] - c.cz;
        expect(Math.hypot(dx, dy, dz)).toBeLessThanOrEqual(c.radius);
      }
    }
  });

  it('stays under 1.5 M triangles and 200 draw calls at every zoom and heading over village 0', () => {
    const roots = [0, 1, 2, 3, 4, 5].map((f) => makeChunk(bounds, f, 0, 0, 0));
    const d = [0, 0, 0];
    const v = terrain.villages[0];
    cubeToDir(v.face, v.i, v.j, d);
    const rig = new CameraRig(2560 / 1440, (dir) => Math.max(0, hf.groundDir(dir.x, dir.y, dir.z)));
    const frustum = new Frustum();
    const m = new Matrix4();
    const sphere = new Sphere();
    let most = 0;
    for (const alt of [10, 30, 60, 120, 200, 400, MAX_ALTITUDE]) {
      for (const heading of [0, 90, 180, 270]) {
        rig.setView(new Vector3(d[0], d[1], d[2]), alt, heading);
        const cam = rig.camera;
        frustum.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        const built = new Set<string>();
        let drawn: Chunk[] = [];
        for (let it = 0; it < 8; it++) {
          const req: Chunk[] = [];
          drawn = [];
          selectChunks(roots, bounds, {
            ex: cam.position.x, ey: cam.position.y, ez: cam.position.z,
            inFrustum: (c) => frustum.intersectsSphere(sphere.set(new Vector3(c.cx, c.cy, c.cz), c.radius)),
            ready: (c) => c.level === 0 || built.has(c.key),
            request: (c) => req.push(c),
            draw: (c) => drawn.push(c),
          });
          if (!req.length) break;
          req.forEach((c) => built.add(c.key));
        }
        most = Math.max(most, drawn.length);
      }
    }
    // Terrain chunks plus the other draws (sky, sea, stand-ins, output pass) and room for later steps.
    expect(most + 4).toBeLessThan(200);
    expect(most * (P * P * 2 + 8 * P) + 70_000).toBeLessThan(1_500_000);
  });
});

const chunks = new Map<string, ReturnType<typeof buildChunk>>();
function chunkCache(f: number, x0: number, y0: number): ReturnType<typeof buildChunk> {
  const key = `${f}/${x0}/${y0}`;
  let c = chunks.get(key);
  if (!c) chunks.set(key, (c = buildChunk(hf, f, MAX_LEVEL, x0, y0)));
  return c;
}
