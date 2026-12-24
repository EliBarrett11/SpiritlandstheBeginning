import * as THREE from 'three/webgpu';

/**
 * Step 78: animals modelled in code as one smooth skin. A body is a set of soft shapes (round cones and ellipsoids,
 * each on a bone) blended together like clay (smooth union of their distance fields); the surface is meshed once at
 * load (surface nets) with normals from the field, painted by a colour rule and weighted to the bones (smoothly at the
 * joints), so a skinned animal bends at its knees and neck without gaps.
 */

export type Prim =
  | { kind: 'cone'; bone: number; a: readonly number[]; b: readonly number[]; ra: number; rb: number; k?: number }
  | { kind: 'ell'; bone: number; c: readonly number[]; r: readonly number[]; rot?: readonly number[]; k?: number };

interface Ready {
  bone: number;
  k: number;
  d: (x: number, y: number, z: number) => number;
  /** Where it is and how far it reaches (reach()). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly slope: number;
  readonly size: number;
}

/** Signed distance to a round cone from a (radius ra) to b (radius rb). */
function roundCone(a: readonly number[], b: readonly number[], r1: number, r2: number): (x: number, y: number, z: number) => number {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (px, py, pz) => {
    const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
    const y = pax * bax + pay * bay + paz * baz;
    const z = y - l2;
    const xx = pax * l2 - bax * y, xy = pay * l2 - bay * y, xz = paz * l2 - baz * y;
    const x2 = xx * xx + xy * xy + xz * xz;
    const y2 = y * y * l2;
    const z2 = z * z * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
  };
}

/** Approximate signed distance to an ellipsoid (centre c, radii r, optional Euler rotation rot). */
function ellipsoid(c: readonly number[], r: readonly number[], rot?: readonly number[]): (x: number, y: number, z: number) => number {
  const inv = new THREE.Matrix3();
  if (rot) inv.setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]))).transpose();
  const e = inv.elements;
  return (px, py, pz) => {
    let x = px - c[0], y = py - c[1], z = pz - c[2];
    if (rot) {
      const X = e[0] * x + e[3] * y + e[6] * z, Y = e[1] * x + e[4] * y + e[7] * z, Z = e[2] * x + e[5] * y + e[8] * z;
      x = X;
      y = Y;
      z = Z;
    }
    const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
    const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
    return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };
}

/** Moves primitives given in a bone's own frame into the model (rest pose) frame. */
export function toModel(p: Prim, m: THREE.Matrix4): Prim {
  const t = (v: readonly number[]): number[] => new THREE.Vector3(v[0], v[1], v[2]).applyMatrix4(m).toArray();
  if (p.kind === 'cone') return { ...p, a: t(p.a), b: t(p.b) };
  // (An ellipsoid's rotation: the bone's rest rotation, then its own.)
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  if (p.rot) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rot[0], p.rot[1], p.rot[2])));
  const e = new THREE.Euler().setFromQuaternion(q);
  return { ...p, c: t(p.c), rot: [e.x, e.y, e.z] };
}

/**
 * A shape's middle and size, such that a point more than slope * t + size from the middle is more than t (0 or more) from the shape
 * (as roundCone() and ellipsoid() measure it; the ellipsoid's measure falls short along its thin axes, hence the slope).
 */
function reach(p: Prim): { x: number; y: number; z: number; slope: number; size: number } {
  if (p.kind === 'cone') {
    const [x, y, z] = [0, 1, 2].map((i) => (p.a[i] + p.b[i]) / 2);
    return { x, y, z, slope: 1, size: Math.hypot(p.a[0] - x, p.a[1] - y, p.a[2] - z) + Math.max(p.ra, p.rb) };
  }
  const most = Math.max(...p.r);
  return { x: p.c[0], y: p.c[1], z: p.c[2], slope: most / Math.min(...p.r), size: most };
}

export interface SdfOptions {
  /** Cell size, metres. */
  readonly cell: number;
  /** Default blend distance (metres) between shapes. */
  readonly k: number;
  /** Bone count (for skin weights; 0: no weights). */
  readonly bones: number;
  /** Colour of a surface point (model rest pose) given the bone it belongs to most. */
  readonly paint: (x: number, y: number, z: number, bone: number) => THREE.Color;
  /** How far (metres) a joint's weights blend. */
  readonly blend?: number;
}

/** Meshes the smooth union of the shapes. */
export function sdfGeometry(prims: readonly Prim[], o: SdfOptions): THREE.BufferGeometry {
  const ready: Ready[] = prims.map((p) => ({
    bone: p.bone,
    k: p.k ?? o.k,
    d: p.kind === 'cone' ? roundCone(p.a, p.b, p.ra, p.rb) : ellipsoid(p.c, p.r, p.rot),
    ...reach(p),
  }));
  const field = (x: number, y: number, z: number): number => {
    let d = Infinity;
    for (const r of ready) {
      if (d !== Infinity) {
        // Step 107: too far off to change anything (see reach()): the same answer without working it out.
        const far = r.slope * Math.max(0, d + r.k) + r.size + 1e-6;
        const dx = x - r.x, dy = y - r.y, dz = z - r.z;
        if (dx * dx + dy * dy + dz * dz > far * far) continue;
      }
      const e = r.d(x, y, z);
      if (d === Infinity) d = e;
      else {
        const k = r.k;
        const h = Math.max(k - Math.abs(d - e), 0) / k;
        d = Math.min(d, e) - h * h * k * 0.25;
      }
    }
    return d;
  };
  // Bounds: every shape's box, padded.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    const pts = p.kind === 'cone' ? [[...p.a, p.ra], [...p.b, p.rb]] : [[...p.c, Math.max(...p.r)]];
    for (const q of pts)
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], q[i] - q[3]);
        hi[i] = Math.max(hi[i], q[i] + q[3]);
      }
  }
  const c = o.cell;
  for (let i = 0; i < 3; i++) {
    lo[i] -= 2 * c;
    hi[i] += 2 * c;
  }
  const nx = Math.ceil((hi[0] - lo[0]) / c) + 1, ny = Math.ceil((hi[1] - lo[1]) / c) + 1, nz = Math.ceil((hi[2] - lo[2]) / c) + 1;
  const val = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  // Narrow band: a coarse pass first (every 4th point); a fine point is only worked out where its nearest coarse
  // point is close to the surface (the field changes no faster than the distance moved).
  const C = 4;
  const cx = Math.ceil(nx / C) + 1, cy = Math.ceil(ny / C) + 1, cz = Math.ceil(nz / C) + 1;
  const coarse = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++)
    for (let j = 0; j < cy; j++)
      for (let i = 0; i < cx; i++) coarse[(k * cy + j) * cx + i] = field(lo[0] + i * C * c, lo[1] + j * C * c, lo[2] + k * C * c);
  const band = C * c * 1.2;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const q = coarse[(Math.round(k / C) * cy + Math.round(j / C)) * cx + Math.round(i / C)];
        val[at(i, j, k)] = Math.abs(q) > band ? q : field(lo[0] + i * c, lo[1] + j * c, lo[2] + k * c);
      }

  // Surface nets: one vertex per cell the surface crosses (the mean of its edge crossings) ...
  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cellAt = (i: number, j: number, k: number): number => (k * (ny - 1) + j) * (nx - 1) + i;
  const pos: number[] = [];
  const EDGES = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n & 1, (n >> 1) & 1, (n >> 2) & 1]);
  const corner = (n: number): number[] => CORNERS[n];
  // (Each corner's place in the grid, from the cell's own.)
  const STEP = CORNERS.map((q) => at(q[0], q[1], q[2]));
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        const here = at(i, j, k);
        for (let n = 0; n < 8; n++) {
          cv[n] = val[here + STEP[n]];
          if (cv[n] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0, sy = 0, sz = 0, m = 0;
        for (const [a, b] of EDGES) {
          if (cv[a] < 0 === cv[b] < 0) continue;
          const t = cv[a] / (cv[a] - cv[b]);
          const qa = corner(a), qb = corner(b);
          sx += qa[0] + (qb[0] - qa[0]) * t;
          sy += qa[1] + (qb[1] - qa[1]) * t;
          sz += qa[2] + (qb[2] - qa[2]) * t;
          m++;
        }
        vid[cellAt(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / m) * c, lo[1] + (j + sy / m) * c, lo[2] + (k + sz / m) * c);
      }
  // ... and a quad for every grid edge the surface crosses, joining the four cells round it.
  const idx: number[] = [];
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = val[at(i, j, k)];
        for (let axis = 0; axis < 3; axis++) {
          const v1 = axis === 0 ? val[at(i + 1, j, k)] : axis === 1 ? val[at(i, j + 1, k)] : val[at(i, j, k + 1)];
          if (v0 < 0 === v1 < 0) continue;
          // The four cells sharing this edge.
          let q: number[];
          if (axis === 0) q = [cellAt(i, j - 1, k - 1), cellAt(i, j, k - 1), cellAt(i, j, k), cellAt(i, j - 1, k)];
          else if (axis === 1) q = [cellAt(i - 1, j, k - 1), cellAt(i - 1, j, k), cellAt(i, j, k), cellAt(i, j, k - 1)];
          else q = [cellAt(i - 1, j - 1, k), cellAt(i, j - 1, k), cellAt(i, j, k), cellAt(i - 1, j, k)];
          const v = q.map((n) => vid[n]);
          if (v.some((n) => n < 0)) continue;
          if (v0 < 0) idx.push(v[0], v[1], v[2], v[0], v[2], v[3]);
          else idx.push(v[0], v[2], v[1], v[0], v[3], v[2]);
        }
      }

  const n = pos.length / 3;
  const nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const e = c * 0.5;
  const blend = o.blend ?? 0.03;
  const per = new Float32Array(Math.max(1, o.bones));
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e);
    const gl = Math.hypot(gx, gy, gz) || 1;
    gx /= gl;
    gy /= gl;
    gz /= gl;
    nor[v * 3] = gx;
    nor[v * 3 + 1] = gy;
    nor[v * 3 + 2] = gz;
    // Bone weights: each shape by how close the point is to it.
    per.fill(0);
    let best = 0, bestD = Infinity;
    for (const r of ready) {
      const d = r.d(x, y, z);
      if (d < bestD) {
        bestD = d;
        best = r.bone;
      }
      per[r.bone] += Math.exp(-Math.max(0, d) / blend);
    }
    const order = Array.from(per.keys()).sort((a, b) => per[b] - per[a]).slice(0, 4);
    let sum = 0;
    for (const b of order) sum += per[b];
    order.forEach((b, s) => {
      si[v * 4 + s] = b;
      sw[v * 4 + s] = sum > 0 ? per[b] / sum : s === 0 ? 1 : 0;
    });
    const cc = o.paint(x, y, z, best);
    col[v * 3] = cc.r;
    col[v * 3 + 1] = cc.g;
    col[v * 3 + 2] = cc.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (o.bones > 0) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  }
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
