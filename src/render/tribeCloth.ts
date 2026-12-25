/**
 * Step 108: the dyed cloths that show a person's tribe from above: a shoulder cloth cut out of the body's own surface
 * (so it bends with the shoulders and never needs fitting) and a headband fitted round the head and hair. Both are plain
 * geometry in person space (metres, Y up, facing +Z, the rest pose) with the bodies' skin columns, coloured by the
 * outfit's 'cloth' cell. They stay useful when the clothes are remade: they depend only on the body.
 */
import * as THREE from 'three/webgpu';

interface Vert { p: THREE.Vector3; n: THREE.Vector3; w: Map<number, number>; uv?: [number, number] }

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
    U.push(...(v.uv ?? uv(v.p)));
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

/** How a band `high` tall sits round the head and hair, its lower edge `below` the top of the head: its height there, its
 *  middle, and how far out it runs at each of its sides (from the front, round by the left). */
function fitBand(around: THREE.BufferGeometry[], below: number, high: number, out: number): { y0: number; cx: number; cz: number; r: number[] } {
  let top = -Infinity;
  const head = around[0].attributes.position;
  for (let i = 0; i < head.count; i++) top = Math.max(top, head.getY(i));
  const y0 = top - below, y1 = y0 + high;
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
  r = r.map((v, k) => (v * 2 + r[(k + 1) % S] + r[(k + S - 1) % S]) / 4 + out);
  return { y0, cx, cz, r };
}

/** A headband round the head and hair (rest pose), rigid on the head's column. painted: its picture runs once round it. */
export function headband(around: THREE.BufferGeometry[], headCol: number, painted = false): THREE.BufferGeometry {
  const S = BAND.sides, { y0, cx, cz, r } = fitBand(around, BAND.below, BAND.high, BAND.out), y1 = y0 + BAND.high;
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

/** The Emberthrowers' crowns: a band, and spikes [turn from the front (degrees), length, lean outward]; how far they curve back
 *  up and in, and how thick they are. The Bison's horns; the Lion's claws, fewer and greater, curving in at the top. */
const CROWN = {
  below: 0.092, high: 0.046, out: 0.007, curl: 0.32, thick: 1,
  spikes: [[0, 0.175, 0.1], [23, 0.145, 0.3], [47, 0.125, 0.5], [72, 0.1, 0.75], [99, 0.085, 0.95], [130, 0.075, 0.9], [162, 0.07, 0.8]],
};
const CLAWS: typeof CROWN = { ...CROWN, curl: 0.62, thick: 1.5, spikes: [[0, 0.155, 0.12], [27, 0.19, 0.75], [58, 0.14, 1.15], [90, 0.09, 1.5]] };

/** The crown of horns (or claws) round the head and hair: the band (its picture once round it) and the spikes, rigid on the head's column. */
export function crown(around: THREE.BufferGeometry[], headCol: number, fine: boolean, claws = false): { band: THREE.BufferGeometry; spikes: THREE.BufferGeometry } {
  const K = claws ? CLAWS : CROWN;
  const S = BAND.sides, { y0, cx, cz, r } = fitBand(around, CROWN.below, CROWN.high, CROWN.out);
  const w = new Map([[headCol, 1]]);
  const radius = (a: number): number => { const k = (((a / (Math.PI * 2)) * S) % S + S) % S, i = Math.floor(k); return r[i] + (r[(i + 1) % S] - r[i]) * (k - i); };
  const quad = (t: Vert[][], a: Vert, b: Vert, c: Vert, d: Vert): void => { t.push([a, b, c], [a, c, d]); };
  // The band is a flattened roll: thicker in the middle than at its edges.
  const rows = fine ? 4 : 2, bt: Vert[][] = [], st: Vert[][] = [];
  const at = (k: number, i: number): Vert => {
    const a = (k / S) * Math.PI * 2, v = i / rows, round = Math.sin(v * Math.PI), d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), q = r[k % S] + 0.008 * round;
    return { p: new THREE.Vector3(cx + d.x * q, y0 + v * CROWN.high + d.z * 0.012, cz + d.z * q), n: d.clone().setY((v - 0.5) * 1.2).normalize(), w, uv: [((k / S) * 2) % 2 > 1 || k === S ? 2 - (k / S) * 2 : (k / S) * 2, 1 - v] };
  };
  for (let k = 0; k < S; k++) for (let i = 0; i < rows; i++) quad(bt, at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1));
  const sides = fine ? 8 : 4, rings = fine ? 6 : 2;
  for (const [deg, len, lean] of K.spikes) for (const s of deg ? [-1, 1] : [1]) {
    const a = (s * deg * Math.PI) / 180, out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), side = new THREE.Vector3(out.z, 0, -out.x);
    // Every spike leans outward and curls back up; those beside the middle one also fan out sideways.
    const fan = new THREE.Vector3(Math.sign(a) * Math.min(1, Math.abs(a)), 0, 0).multiplyScalar(lean * 0.35).addScaledVector(out, lean * 0.55);
    const foot = out.clone().multiplyScalar(radius(a) + 0.002).add(new THREE.Vector3(cx, y0 + CROWN.high * 0.45 + out.z * 0.012, cz));
    const mid = (t: number): THREE.Vector3 => foot.clone().addScaledVector(fan, len * (t - K.curl * t * t)).add(new THREE.Vector3(0, len * (0.82 * t + 0.18 * t * t), 0));
    const ring = (i: number): Vert[] => {
      const t = i / rings, c = mid(t), along = mid(t + 0.02).sub(mid(t - 0.02)).normalize(), e1 = side.clone().addScaledVector(along, -side.dot(along)).normalize(), e2 = along.clone().cross(e1);
      const wide = K.thick * (0.0075 + 0.045 * len) * (1 - t ** 1.6) + 0.0006;
      return Array.from({ length: sides + 1 }, (_, j) => {
        const b = (j / sides) * Math.PI * 2, n = e1.clone().multiplyScalar(Math.cos(b)).addScaledVector(e2, Math.sin(b));
        return { p: c.clone().addScaledVector(n, wide), n, w, uv: [0.02 + 0.96 * Math.abs(((j / sides) * 2 + 0.5) % 2 - 1), 0.99 - 0.98 * t] as [number, number] };
      });
    };
    for (let i = 0; i < rings; i++) { const p = ring(i), q = ring(i + 1); for (let j = 0; j < sides; j++) quad(st, p[j], p[j + 1], q[j + 1], q[j]); }
  }
  const none = (): [number, number] => [0, 0];
  return { band: build(bt, none), spikes: build(st, none) };
}

/** The Owl Shieldbearer's headdress: a wide band of hide with an eye at the brow (its picture `aspect` times as long as the
 *  band is high, there, then mirrored on round the back), and at each temple an ear tuft: a fan of feathers cupped like an owl's. */
const OWL = { below: 0.092, high: 0.054, out: 0.005, aspect: 5.95, tuft: 0.215, wide: 0.145, turn: 62 };
export function owlHeaddress(around: THREE.BufferGeometry[], headCol: number, fine: boolean): { band: THREE.BufferGeometry; tufts: THREE.BufferGeometry } {
  const S = BAND.sides, { y0, cx, cz, r } = fitBand(around, OWL.below, OWL.high, OWL.out), w = new Map([[headCol, 1]]);
  const bt: Vert[][] = [], tt: Vert[][] = [];
  const quad = (t: Vert[][], a: Vert, b: Vert, c: Vert, d: Vert): void => { t.push([a, b, c], [a, c, d]); };
  const mean = r.reduce((a, b) => a + b, 0) / S, turns = (mean * Math.PI * 2) / (OWL.high * OWL.aspect);
  const at = (k: number, v: number): Vert => {
    const a = (k / S) * Math.PI * 2, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), q = r[((k % S) + S) % S];
    // (From the brow's middle; past the picture's end it runs back and forth over its plain part: one eye only.)
    const far = Math.abs(k / S) * turns, x = 0.5 + Math.sign(k) * (far < 0.5 ? far : 0.5 - Math.abs(((far - 0.5) % 0.7) - (far - 0.5 > 0.35 ? 0.7 : 0)));
    return { p: new THREE.Vector3(cx + d.x * q, y0 + v * OWL.high + d.z * 0.012, cz + d.z * q), n: d, w, uv: [x, 0.99 - 0.98 * v] };
  };
  for (let k = -S / 2; k < S / 2; k++) quad(bt, at(k, 0), at(k + 1, 0), at(k + 1, 1), at(k, 1));
  const rows = fine ? 6 : 1, cols = fine ? 6 : 2;
  for (const s of [-1, 1]) {
    const a = (s * OWL.turn * Math.PI) / 180, out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), i = Math.round((a / (Math.PI * 2)) * S + S) % S;
    const root = new THREE.Vector3(cx, y0 + OWL.high * 0.35, cz).addScaledVector(out, r[i] + 0.004);
    // Standing up and a little outward and back; `face` is where its hollow looks: forward and out.
    const up = new THREE.Vector3(s * 0.3, 1, -0.22).normalize(), face = new THREE.Vector3(s * 0.42, 0, 1).normalize();
    const side = up.clone().cross(face).normalize(), n0 = side.clone().cross(up).normalize();
    const p = (u: number, v: number): Vert => {
      const x = (u - 0.5) * OWL.wide, cup = 9 * x * x, back = -0.03 * v * v;
      return { p: root.clone().addScaledVector(up, v * OWL.tuft).addScaledVector(side, x * (1 - 0.8 * Math.min(1, Math.abs(x) * 3))).addScaledVector(n0, cup + back), n: n0.clone().addScaledVector(side, -x * 9).normalize(), w, uv: [0.01 + 0.98 * u, 0.99 - 0.98 * v] };
    };
    for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) quad(tt, p(k / cols, j / rows), p((k + 1) / cols, j / rows), p((k + 1) / cols, (j + 1) / rows), p(k / cols, (j + 1) / rows));
  }
  const none = (): [number, number] => [0, 0];
  return { band: build(bt, none), tufts: build(tt, none) };
}
