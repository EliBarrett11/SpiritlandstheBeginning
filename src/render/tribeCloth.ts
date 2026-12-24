/**
 * Step 108: the dyed cloths that show a person's tribe from above: a shoulder cloth cut out of the body's own surface
 * (so it bends with the shoulders and never needs fitting) and a headband fitted round the head and hair. Both are plain
 * geometry in person space (metres, Y up, facing +Z, the rest pose) with the bodies' skin columns, coloured by the
 * outfit's 'cloth' cell. They stay useful when the clothes are remade: they depend only on the body.
 */
import * as THREE from 'three/webgpu';

interface Vert { p: THREE.Vector3; n: THREE.Vector3; w: Map<number, number> }

function read(g: THREE.BufferGeometry, i: number): Vert {
  const w = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const c = g.attributes.pI.getComponent(i, k), v = g.attributes.pW.getComponent(i, k);
    if (v > 0) w.set(c, (w.get(c) ?? 0) + v);
  }
  return { p: new THREE.Vector3().fromBufferAttribute(g.attributes.position, i), n: new THREE.Vector3().fromBufferAttribute(g.attributes.normal, i), w };
}
function between(a: Vert, b: Vert, t: number): Vert {
  const w = new Map<number, number>();
  for (const [c, v] of a.w) w.set(c, v * (1 - t));
  for (const [c, v] of b.w) w.set(c, (w.get(c) ?? 0) + v * t);
  return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), w };
}
/** The part of a polygon where f >= 0. */
function clip(poly: Vert[], f: (p: THREE.Vector3) => number): Vert[] {
  const out: Vert[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const fa = f(a.p), fb = f(b.p);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) out.push(between(a, b, fa / (fa - fb)));
  });
  return out;
}

function build(tris: Vert[][], uv: (p: THREE.Vector3) => [number, number]): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], W: number[] = [];
  for (const t of tris) for (const v of t) {
    P.push(v.p.x, v.p.y, v.p.z);
    N.push(v.n.x, v.n.y, v.n.z);
    U.push(...uv(v.p));
    // The four strongest bones, adding up to 1.
    const top = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let k = 0; k < 4; k++) { I.push(top[k]?.[0] ?? 0); W.push((top[k]?.[1] ?? 0) / sum); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('pI', new THREE.Float32BufferAttribute(I, 4));
  g.setAttribute('pW', new THREE.Float32BufferAttribute(W, 4));
  return g;
}

/** The shoulder cloth's shape: how far below the top of the neck it hangs, its point's extra, how close to the neck. */
const SHAWL = { drop: 0.08, point: 0.12, pointHalf: 0.19, neck: 0.075, out: 0.02, flare: 0.02 };

/** Cloth spans the body's hollows instead of following them: each point moves out to its neighbours' average (5 cm). */
function drape(g: THREE.BufferGeometry): void {
  const P = g.attributes.position, N = g.attributes.normal, R2 = 0.055 * 0.055;
  const p = Float32Array.from(P.array), n = Float32Array.from(N.array), c = P.count;
  for (let i = 0; i < c; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2];
    let sx = 0, sy = 0, sz = 0, mx = 0, my = 0, mz = 0, w = 0;
    for (let k = 0; k < c * 3; k += 3) {
      const dx = p[k] - x, dy = p[k + 1] - y, dz = p[k + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d > R2 || n[k] * nx + n[k + 1] * ny + n[k + 2] * nz < 0) continue;
      const f = 1 - d / R2;
      sx += dx * f; sy += dy * f; sz += dz * f; w += f;
      mx += n[k] * f; my += n[k + 1] * f; mz += n[k + 2] * f;
    }
    const out = Math.max(0, (sx * nx + sy * ny + sz * nz) / w) * 1.6, l = Math.hypot(mx, my, mz) || 1;
    P.setXYZ(i, x + nx * out, y + ny * out, z + nz * out);
    N.setXYZ(i, mx / l, my / l, mz / l);
  }
}

/** A shoulder cloth from the body mesh (triangles, not indexed): over the shoulders, down to a point front and back. */
export function shawl(body: THREE.BufferGeometry): THREE.BufferGeometry {
  // The neck's middle: the body mesh's top ring.
  const pos = body.attributes.position;
  let top = -Infinity;
  for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
  let nz = 0, m = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > top - 0.03) { nz += pos.getZ(i); m++; }
  nz /= Math.max(1, m);
  const edge = (p: THREE.Vector3): number => p.y - (top - SHAWL.drop - SHAWL.point * Math.max(0, 1 - Math.abs(p.x) / SHAWL.pointHalf));
  const neck = (p: THREE.Vector3): number => Math.hypot(p.x, p.z - nz) - SHAWL.neck;
  const tris: Vert[][] = [];
  const idx = body.index;
  const count = idx ? idx.count : pos.count;
  for (let i = 0; i < count; i += 3) {
    const t = [0, 1, 2].map((k) => read(body, idx ? idx.getX(i + k) : i + k));
    const poly = clip(clip(t, edge), neck);
    for (let k = 1; k + 1 < poly.length; k++) tris.push([poly[0], poly[k], poly[k + 1]]);
  }
  const g = build(tris, (p) => [(Math.atan2(p.x, p.z) / (Math.PI * 2)) * 4, p.y / 0.3]);
  drape(g);
  // Lifted off the body and what is worn under it, a little more towards its hem.
  const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    const o = SHAWL.out + SHAWL.flare * Math.min(1, Math.max(0, (top - P.getY(i)) / (SHAWL.drop + SHAWL.point)));
    P.setXYZ(i, P.getX(i) + N.getX(i) * o, P.getY(i) + N.getY(i) * o, P.getZ(i) + N.getZ(i) * o);
  }
  return g;
}

/** The headband: heights above the brow relative to the top of the head (m), and two short tails at the back. */
const BAND = { below: 0.082, high: 0.042, out: 0.003, sides: 28, tail: 0.2 };

/** A headband round the head and hair (rest pose), rigid on the head's column. painted: its picture runs once round it. */
export function headband(around: THREE.BufferGeometry[], headCol: number, painted = false): THREE.BufferGeometry {
  let top = -Infinity;
  const head = around[0].attributes.position;
  for (let i = 0; i < head.count; i++) top = Math.max(top, head.getY(i));
  const y0 = top - BAND.below, y1 = y0 + BAND.high;
  let cx = 0, cz = 0, n = 0;
  for (let i = 0; i < head.count; i++) if (head.getY(i) > y0 && head.getY(i) < y1) { cx += head.getX(i); cz += head.getZ(i); n++; }
  cx /= Math.max(1, n); cz /= Math.max(1, n);
  const S = BAND.sides, rad = new Array<number>(S).fill(0.06);
  for (const g of around) {
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      if (P.getY(i) < y0 - 0.01 || P.getY(i) > y1 + 0.01) continue;
      const x = P.getX(i) - cx, z = P.getZ(i) - cz;
      const k = Math.round((Math.atan2(x, z) / (Math.PI * 2)) * S + S) % S;
      rad[k] = Math.max(rad[k], Math.min(0.14, Math.hypot(x, z)));
    }
  }
  // Pulled tight: each side no further in than its neighbours' line, then smoothed.
  let r = rad.map((v, k) => Math.max(v, (rad[(k + 1) % S] + rad[(k + S - 1) % S]) / 2));
  r = r.map((v, k) => (v * 2 + r[(k + 1) % S] + r[(k + S - 1) % S]) / 4 + BAND.out);
  const w = new Map([[headCol, 1]]);
  const at = (k: number, y: number, o = 0): Vert => {
    const a = (k / S) * Math.PI * 2, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), q = r[((k % S) + S) % S] + o;
    // It sits a little higher at the brow than at the back.
    return { p: new THREE.Vector3(cx + d.x * q, y + d.z * 0.012, cz + d.z * q), n: d, w };
  };
  const tris: Vert[][] = [];
  const quad = (a: Vert, b: Vert, c: Vert, d: Vert): void => { tris.push([a, b, c], [a, c, d]); };
  for (let k = 0; k < S; k++) quad(at(k, y0), at(k + 1, y0), at(k + 1, y1), at(k, y1));
  // The knot's two tails hang down the back of the head.
  const back = S / 2;
  for (const [s, len] of [[-1, BAND.tail], [1, BAND.tail * 0.8]]) {
    const v = (x: number, y: number, o: number): Vert => ({ p: new THREE.Vector3(cx + x, y, cz - r[back] - o), n: new THREE.Vector3(0, 0.2, -1).normalize(), w });
    quad(v(s * 0.004, y1 - 0.01, 0.006), v(s * 0.034, y1 - 0.01, 0.006), v(s * 0.05, y0 - len * 0.5, 0.03), v(s * 0.018, y0 - len * 0.5, 0.03));
    quad(v(s * 0.018, y0 - len * 0.5, 0.03), v(s * 0.05, y0 - len * 0.5, 0.03), v(s * 0.062, y0 - len, 0.026), v(s * 0.03, y0 - len, 0.026));
  }
  if (painted) return build(tris, (p) => {
    // (The tails hang from the knot: a strip that is plain in every band.)
    const y = y1 + 0.012 * Math.cos(Math.atan2(p.x - cx, p.z - cz)) - p.y;
    if (y > BAND.high + 0.004) return [0.088 + 0.02 * Math.min(1, y / BAND.tail), 0.62 + 3 * Math.min(0.08, Math.abs(p.x - cx))];
    return [0.5 - Math.atan2(p.x - cx, p.z - cz) / (Math.PI * 2), 0.03 + 0.94 * Math.min(1, Math.max(0, y / BAND.high))];
  });
  return build(tris, (p) => [(Math.atan2(p.x - cx, p.z - cz) / (Math.PI * 2)) * 4, p.y / 0.15]);
}
