/**
 * The Starwyrm's body (step 300): a sky serpent of our own, some 28 m long with two pairs of wings. Its back follows the
 * way its head flew, so it pours through the air like water: one skin laid afresh each frame over that path, with a sail
 * down its back, flukes at its tail and wings of skin on long rays. Its head (a carved mask with branching antlers and
 * a star in its brow) and its jaw are fixed shapes that ride in front. Shapes only; look and flight: wyrmFx.ts. Nothing
 * here may depend on the planet's size.
 */
import * as THREE from 'three/webgpu';
import { BONE, Build, EYE, FLESH, HIDE, SKIN } from './drakeModel';

/** What else a vertex may be made of (dI.w; the rest as the drake's): the star in its brow, its antlers. */
export const STAR = 5, HORN = 6;
/** The skins (dI.z): the wings 0 (front pair) and 1, the sail 2, the flukes 3, its cheeks' frills 4. */
export const SAIL = 2, FLUKE = 3, FRILL = 4;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

/** How long it is from the back of its head to its tail's tip (m), and its rings. */
export const LONG = 27;
const RINGS = 118, SIDES = 22;
/** How far down the body each ring is: closer together at the neck, where it bends most. */
const ringAt = (i: number): number => { const f = i / (RINGS - 1); return LONG * (0.72 * f + 0.28 * f * f); };
/** Half widths across and up, at s m from the head. */
const GIRTH: readonly (readonly [number, number, number])[] = [
  [0, 0.3, 0.33], [0.9, 0.27, 0.31], [2.2, 0.33, 0.38], [3.6, 0.5, 0.58], [5, 0.72, 0.8], [6.6, 0.74, 0.82], [8.6, 0.6, 0.68], [10.2, 0.64, 0.7], [13, 0.55, 0.6], [17, 0.4, 0.44], [21.5, 0.24, 0.27], [25, 0.11, 0.13], [27, 0.03, 0.03],
];
function girth(s: number): [number, number] {
  let i = 0;
  while (i < GIRTH.length - 2 && s > GIRTH[i + 1][0]) i++;
  const a = GIRTH[i], b = GIRTH[i + 1], t = smooth(0, 1, (s - a[0]) / (b[0] - a[0]));
  return [mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/** One pair of wings: where on the body (m from the head), how large, and how it beats this frame. */
export interface WingPose { at: number; size: number; /** The beat's phase, how strong it is, how high the wings are held, folded back 0..1. */ ph: number; amp: number; up: number; fold: number }
export interface WyrmPose {
  /** The body's line at s m from the head (relative to the root), and which way its back is there. */
  line: (s: number, x: THREE.Vector3, up: THREE.Vector3) => void;
  wings: [WingPose, WingPose];
  /** Seconds, for what ripples in the wind. */
  t: number;
}

/** A wing laid flat (x out, z forward from its root): shoulder, elbow, wrist, then the tips of its rays from the leading one back. */
const ARM = [[0, 0.1], [1.5, -0.25], [2.9, 0.75]] as const;
const TIPS = [[8.9, 0.1], [8.5, -1.9], [7.5, -3.5], [6.2, -4.5], [4.9, -4.9], [3.5, -4.7], [2.2, -4.2]] as const;
const RAYS = TIPS.length, ACROSS = 5, ALONG = 12, ARM_U = 12, ARM_V = 7, ROOT_BACK = -2.9;

export class WyrmHide {
  readonly geometry = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  private P: Float32Array;
  private readonly inf: number[] = [];
  private readonly idx: number[] = [];
  private laid = false;
  private at = 0;
  private readonly c = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly t = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly r = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly u = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly bend = new Float32Array(2 * 41);
  private readonly o = V(0, 0, 0);
  private readonly d = V(0, 0, 0);

  constructor() {
    this.P = new Float32Array(3 * 16000);
    const w = { at: 5.6, size: 1, ph: 0, amp: 0.4, up: 0, fold: 0 };
    this.pose({ line: (s, x, up) => { x.set(0, 0, -s); up.set(0, 1, 0); }, wings: [w, { ...w, at: 10, size: 0.6 }], t: 0 });
    this.laid = true;
    this.pos = new THREE.BufferAttribute(this.P.slice(0, this.at * 3), 3);
    this.P = this.pos.array as Float32Array;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.P.length), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('dI', new THREE.Float32BufferAttribute(this.inf, 4));
    this.geometry.setIndex(this.idx);
    this.normals();
  }

  private readonly ends = [0, 0, 0, 0];
  /** Where a wing's tip is (0, 1 the front pair, left and right; 2, 3 the second), from the root. */
  tip(k: 0 | 1 | 2 | 3, out: THREE.Vector3): THREE.Vector3 { return out.fromArray(this.P, this.ends[k] * 3); }

  private put(x: number, y: number, z: number, around: number, along: number, tone: number, kind: number): number {
    const o = this.at++ * 3;
    this.P[o] = x; this.P[o + 1] = y; this.P[o + 2] = z;
    if (!this.laid) this.inf.push(around, along, tone, kind);
    return this.at - 1;
  }
  private quad(a: number, b: number, c: number, d: number): void {
    if (!this.laid) this.idx.push(a, b, c, c, b, d);
  }

  pose(q: WyrmPose): void {
    this.at = 0;
    this.body(q);
    for (const k of [0, 1] as const) for (const side of [-1, 1]) this.wing(q, k, side);
    if (!this.laid) return;
    this.pos.needsUpdate = true;
    this.normals();
  }

  /** As the drake's: three's own sums straight on the arrays. */
  private normals(): void {
    const at = this.geometry.getAttribute('normal') as THREE.BufferAttribute, idx = this.geometry.index!.array, P = this.P, N = at.array as Float32Array;
    N.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const cx = P[c] - P[b], cy = P[c + 1] - P[b + 1], cz = P[c + 2] - P[b + 2], ax = P[a] - P[b], ay = P[a + 1] - P[b + 1], az = P[a + 2] - P[b + 2];
      const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
      N[a] += x; N[a + 1] += y; N[a + 2] += z;
      N[b] += x; N[b + 1] += y; N[b + 2] += z;
      N[c] += x; N[c + 1] += y; N[c + 2] += z;
    }
    for (let i = 0; i < N.length; i += 3) {
      const l = Math.sqrt(N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2]) || 1;
      N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
    }
    at.needsUpdate = true;
  }

  private body(q: WyrmPose): void {
    const { c, t, r, u } = this;
    for (let i = 0; i < RINGS; i++) q.line(ringAt(i), c[i], u[i]);
    const first = this.at;
    for (let i = 0; i < RINGS; i++) {
      // (Toward the head.)
      t[i].copy(c[Math.max(0, i - 1)]).sub(c[Math.min(RINGS - 1, i + 1)]).normalize();
      r[i].copy(u[i]).cross(t[i]).normalize();
      u[i].copy(t[i]).cross(r[i]);
      const s = ringAt(i), [rx, ry] = girth(s), shoulder = Math.exp(-(((s - 5.7) / 1) ** 2)) + 0.6 * Math.exp(-(((s - 10.2) / 0.8) ** 2));
      for (let k = 0; k <= SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, side = Math.abs(Math.sin(a)), m = 1 + 0.16 * shoulder * side * Math.max(0, Math.cos(a) + 0.5), sn = Math.sin(a) * m, cs = Math.cos(a) * m;
        // (A ridge along the back; flat beneath.)
        const y = cs > 0 ? cs * (1 + 0.16 * cs ** 8) : cs * 0.86;
        this.put(c[i].x + r[i].x * sn * rx + u[i].x * y * ry, c[i].y + r[i].y * sn * rx + u[i].y * y * ry, c[i].z + r[i].z * sn * rx + u[i].z * y * ry, k / SIDES, s, Math.max(rx, ry), HIDE);
      }
      if (i) for (let k = 0; k < SIDES; k++) {
        const o = first + (i - 1) * (SIDES + 1);
        this.quad(o + k, o + k + SIDES + 1, o + k + 1, o + k + SIDES + 2);
      }
    }
    // The sail down its back, and the flukes at its tail: strips of skin on rays, blown back.
    this.strip(q, 0.6, LONG, 0, (s) => 0.95 * smooth(0.5, 2.4, s) * (1 - 0.55 * smooth(3.5, 5, s) * (1 - smooth(6.5, 9, s))) * (1 - 0.6 * smooth(14, 21, s)) + 0.1, 0.8, SAIL, 3);
    for (const a of [0.0, 2.0, -2.0]) this.strip(q, 21.2, LONG + 0.01, a, (s) => 2.5 * smooth(21, 25.6, s) * (1 - 0.35 * smooth(25.6, 27, s)) + 0.02, 1.9, FLUKE, 4);
  }

  /** A strip of skin that stands on the body from s0 to s1, turned `a` from its back: `high` m tall, swept back. */
  private strip(q: WyrmPose, s0: number, s1: number, a: number, high: (s: number) => number, sweep: number, tone: number, rows: number): void {
    const { c, t, r, u, d } = this, ca = Math.cos(a), sa = Math.sin(a);
    let last = -1;
    for (let i = 0; i < RINGS; i++) {
      const s = ringAt(i);
      if (s < s0 || s > s1) continue;
      const [rx, ry] = girth(s), h = high(s), from = this.at, base = 0.92 * mix(rx, ry, Math.abs(ca));
      d.copy(u[i]).multiplyScalar(ca).addScaledVector(r[i], sa);
      for (let j = 0; j <= rows; j++) {
        const v = j / rows, y = base + h * v, back = h * sweep * v * v, wave = 0.16 * h * v * Math.sin(s * 1.5 - q.t * 7 + a), e = a ? u[i] : r[i];
        this.put(c[i].x + d.x * y - t[i].x * back + e.x * wave, c[i].y + d.y * y - t[i].y * back + e.y * wave, c[i].z + d.z * y - t[i].z * back + e.z * wave, s * 1.7, v, tone, SKIN);
      }
      if (last >= 0) for (let j = 0; j < rows; j++) this.quad(last + j, last + j + 1, from + j, from + j + 1);
      last = from;
    }
  }

  private wing(q: WyrmPose, which: 0 | 1, sx: number): void {
    const w = q.wings[which], S = w.size, B = this.bend, N = 40, dx = 9.4 / N, o = this.o;
    let i0 = 0;
    while (i0 < RINGS - 2 && ringAt(i0 + 1) < w.at) i0++;
    const T = this.t[i0], U = this.u[i0], X = this.r[i0], [rx, ry] = girth(w.at);
    o.copy(this.c[i0]).addScaledVector(U, ry * 0.42);
    // The beat runs out along the wing: the tip follows the arm, and the skin behind follows the rays.
    let bx = 0, by = 0;
    const angle = (x: number): number => w.up * (1 - 0.35 * smooth(3, 9, x)) + w.amp * Math.sin(w.ph - x * 0.3) * (0.75 + 0.5 * smooth(1.5, 7, x));
    for (let i = 0; i <= N; i++) { B[i * 2] = bx; B[i * 2 + 1] = by; const a = angle(i * dx); bx += Math.cos(a) * dx; by += Math.sin(a) * dx; }
    const fold = w.fold, cf = Math.cos(fold * 1.1), sf = Math.sin(fold * 1.1), thin = 1 - 0.25 * fold;
    const at = (x0: number, z0: number, up: number, around: number, along: number, kind: number, tone: number = which): number => {
      // Folded, all of it swings back about the shoulder.
      const x = Math.max(0, x0 * cf + z0 * sf * smooth(0, 1.5, x0)) * thin, z = z0 * cf - x0 * sf, g = Math.min(N - 1e-3, x / dx), i = Math.floor(g), e = g - i;
      const out = (rx * 0.55 + mix(B[i * 2], B[i * 2 + 2], e)) * S + (1 - S) * rx * 0.55, lag = -0.085 * Math.max(0, -z0) * w.amp * 2.2 * Math.cos(w.ph - x * 0.3 - 0.5) * smooth(0, 3, x0);
      const y = (mix(B[i * 2 + 1], B[i * 2 + 3], e) + up + lag) * S, f = z * S;
      return this.put(o.x + X.x * out * sx + U.x * y + T.x * f, o.y + X.y * out * sx + U.y * y + T.y * f, o.z + X.z * out * sx + U.z * y + T.z * f, around, along, tone, kind);
    };
    const W = ARM[2], flip = (a: number, b: number, c: number, d: number): void => (sx > 0 ? this.quad(a, c, b, d) : this.quad(a, b, c, d));
    const ray = (k: number, v: number): [number, number] => {
      const F = TIPS[k], ex = F[0] - W[0], ez = F[1] - W[1], bow = Math.sin(v * Math.PI) * 0.1 * (1 - 0.12 * k);
      return [W[0] + ex * v - ez * bow, W[1] + ez * v + ex * bow];
    };
    const belly = 0.34 * (0.5 - w.amp * Math.cos(w.ph - 0.8));
    for (let k = 0; k < RAYS - 1; k++) {
      const first = this.at;
      for (let i = 0; i <= ACROSS; i++) for (let j = 0; j <= ALONG; j++) {
        const g = i / ACROSS, arch = Math.sin(g * Math.PI), v = (j / ALONG) * (1 - 0.13 * arch), a = ray(k, v), b = ray(k + 1, v);
        at(mix(a[0], b[0], g), mix(a[1], b[1], g), belly * arch * Math.sin(Math.min(1, v * 1.1) * Math.PI), k + g, v / (1 - 0.13 * arch), SKIN);
        if (i && j) { const p = first + i * (ALONG + 1) + j; flip(p - ALONG - 2, p - ALONG - 1, p - 1, p); }
      }
    }
    const top = (g: number): [number, number] => (g < 0.5 ? [mix(ARM[0][0], ARM[1][0], g * 2), mix(ARM[0][1], ARM[1][1], g * 2)] : [mix(ARM[1][0], W[0], g * 2 - 1), mix(ARM[1][1], W[1], g * 2 - 1)]);
    {
      // From the arm back to the body and the last ray.
      const first = this.at, e = ray(RAYS - 1, 1);
      for (let i = 0; i <= ARM_U; i++) for (let j = 0; j <= ARM_V; j++) {
        const g = i / ARM_U, v = j / ARM_V, a = top(g), arch = Math.sin(g * Math.PI), l = ray(RAYS - 1, v), h = smooth(0.55, 1, g);
        const ox = mix(a[0], mix(0, e[0], g), v), oz = mix(a[1], mix(ROOT_BACK, e[1], g) + 0.5 * arch, v);
        at(mix(ox, l[0], h), mix(oz, l[1], h), belly * arch * Math.sin(v * Math.PI), RAYS + 1 - 2 * g, v, SKIN);
        if (i && j) { const p = first + i * (ARM_V + 1) + j; flip(p - 1, p, p - ARM_V - 2, p - ARM_V - 1); }
      }
    }
    const tube = (R: number, sides: number, line: (v: number) => [number, number], rad: (v: number) => number, len: number, kind: number): void => {
      const first = this.at;
      for (let i = 0; i < R; i++) {
        const v = i / (R - 1), p = line(v), n = line(Math.min(1, v + 0.02)), m = line(Math.max(0, v - 0.02)), tx = n[0] - m[0], tz = n[1] - m[1], l = Math.hypot(tx, tz) || 1, R0 = rad(v);
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2, s = Math.sin(a) * R0;
          at(p[0] - (tz / l) * s, p[1] + (tx / l) * s, Math.cos(a) * R0, k / sides, v * len, kind, 0.2);
        }
        if (i) for (let k = 0; k < sides; k++) { const b = first + (i - 1) * sides, k2 = (k + 1) % sides; flip(b + k, b + k2, b + k + sides, b + k2 + sides); }
      }
    };
    tube(13, 9, top, (v) => 0.3 - 0.17 * v + 0.05 * Math.sin(v * 2 * Math.PI) ** 2, 3.4, HIDE);
    for (let k = 0; k < RAYS; k++) {
      tube(ALONG + 1, 5, (v) => ray(k, v), (v) => (0.1 - 0.008 * k) * (1 - v) ** 0.75 + 0.012, 5, HORN);
      if (!k) this.ends[which * 2 + (sx > 0 ? 1 : 0)] = this.at - 1;
    }
    tube(5, 6, (v) => [W[0] + 0.12 * v * v, W[1] + 0.75 * v], (v) => 0.1 * (1 - v) + 0.004, 0.6, HORN);
  }
}

/** Where the jaw turns, the middle of its bite, and the star in its brow, in the head's space (the head faces +z, its neck joins at the origin). */
export const WJAW = V(0, -0.14, 0.34), WBITE = V(0, -0.2, 1.75), BROW = V(0, 0.42, 0.78);

/** A line through points, bent smoothly, with its thickness: for antlers and spines. */
function curved(p: readonly THREE.Vector3[], rad: readonly number[], n: number): [THREE.Vector3[], number[]] {
  const c = new THREE.CatmullRomCurve3(p as THREE.Vector3[]), at = Array.from({ length: n }, (_, i) => i / (n - 1));
  return [at.map((k) => c.getPoint(k)), at.map((k) => { const x = k * (rad.length - 1), i = Math.min(rad.length - 2, Math.floor(x)); return mix(rad[i], rad[i + 1], x - i); })];
}

/** The head: a long carved mask, smooth and narrow; three-tined antlers swept back; a star set in its brow; frills at its cheeks. */
function skull(): THREE.BufferGeometry {
  const B = new Build();
  const ring = (z: number, y: number, rx: number, ry: number): { c: THREE.Vector3; rx: number; ry: number; t: THREE.Vector3 } => ({ c: V(0, y, z), rx, ry, t: V(0, 0, 1) });
  const flat = (a: number): number => (Math.cos(a) < -0.3 ? 0.3 / -Math.cos(a) : 1) * (1 - 0.1 * Math.sin(a * 2) ** 2);
  B.loft([ring(-0.35, -0.02, 0.29, 0.3), ring(-0.1, 0.04, 0.36, 0.37), ring(0.2, 0.09, 0.43, 0.42), ring(0.5, 0.11, 0.45, 0.41), ring(0.78, 0.1, 0.4, 0.34), ring(1.05, 0.05, 0.3, 0.25), ring(1.4, 0, 0.235, 0.2), ring(1.8, -0.04, 0.215, 0.185), ring(2.15, -0.06, 0.225, 0.19), ring(2.38, -0.08, 0.19, 0.15), ring(2.52, -0.12, 0.1, 0.08), ring(2.56, -0.14, 0.01, 0.01)], 24, BONE, 0.8, flat);
  B.loft([ring(0.3, -0.08, 0.26, 0.03), ring(1.2, -0.1, 0.18, 0.03), ring(2.3, -0.12, 0.13, 0.02)], 8, FLESH, 0.4);
  // The star: a cut stone in a raised setting.
  B.loft([0.14, 0.2, 0.25].map((h, i) => ({ c: V(0, 0.18 + h * 0.95, 0.78 - 0.02 * i), rx: 0.2 - 0.03 * i, ry: 0.27 - 0.03 * i, t: V(0, 1, 0.12) })), 12, HORN, 0.9);
  B.loft([ring(0.52, 0.42, 0.002, 0.002), ring(0.64, 0.43, 0.085, 0.075), ring(0.78, 0.43, 0.12, 0.1), ring(0.92, 0.41, 0.085, 0.075), ring(1.06, 0.38, 0.002, 0.002)], 6, STAR, 1);
  for (const s of [-1, 1]) {
    // Brow: a long ridge over the eye that runs on into the antler.
    B.tube([V(s * 0.13, 0.16, 1.42), V(s * 0.27, 0.27, 1.08), V(s * 0.41, 0.31, 0.72), V(s * 0.43, 0.32, 0.34), V(s * 0.34, 0.32, 0.02)], [0.03, 0.065, 0.1, 0.1, 0.05], BONE, 0.95, 9);
    B.tube([V(s * 0.25, 0.14, 1.12), V(s * 0.355, 0.155, 0.95), V(s * 0.42, 0.15, 0.78), V(s * 0.43, 0.14, 0.66)], [0.015, 0.07, 0.065, 0.01], EYE, 1, 9);
    // Antlers: a long beam swept back and up, its tines along the top.
    const beam = [V(s * 0.27, 0.34, 0.3), V(s * 0.46, 0.66, -0.06), V(s * 0.72, 0.98, -0.62), V(s * 0.92, 1.2, -1.32), V(s * 0.96, 1.42, -2.05), V(s * 0.84, 1.72, -2.7)];
    const grow = (p: readonly THREE.Vector3[], rad: readonly number[], sides: number): void => { const [a, b] = curved(p, rad, p.length * 4); B.tube(a, b, HORN, 0.5, sides); };
    grow(beam, [0.13, 0.115, 0.095, 0.075, 0.05, 0.004], 10);
    grow([beam[1], V(s * 0.5, 1.0, 0.1), V(s * 0.46, 1.32, 0.14)], [0.085, 0.055, 0.004], 8);
    grow([beam[2], V(s * 0.8, 1.38, -0.5), V(s * 0.76, 1.82, -0.56)], [0.075, 0.05, 0.004], 8);
    grow([beam[3], V(s * 1.06, 1.58, -1.28), V(s * 1.04, 2.0, -1.42)], [0.06, 0.04, 0.004], 8);
    grow([beam[3], V(s * 1.24, 1.2, -1.6), V(s * 1.5, 1.28, -1.98)], [0.06, 0.04, 0.004], 8);
    // Spines behind the jaw, the frill's rays; the skin between them.
    const root = V(s * 0.38, 0.0, 0.1), ends = [V(s * 0.95, 0.62, -0.75), V(s * 1.28, 0.28, -0.95), V(s * 1.36, -0.14, -0.98), V(s * 1.18, -0.54, -0.86), V(s * 0.8, -0.82, -0.62)];
    for (const e of ends) grow([root, root.clone().lerp(e, 0.5).add(V(s * 0.1, 0, 0.1)), e], [0.05, 0.035, 0.004], 6);
    for (let k = 0; k < ends.length - 1; k++) B.skin(6, 6, (g, v) => {
      const a = (e: THREE.Vector3): THREE.Vector3 => { const h = V(0, 0, 0), m = root.clone().lerp(e, 0.5).add(V(s * 0.1, 0, 0.1)); return h.addScaledVector(root, (1 - v) ** 2).addScaledVector(m.multiplyScalar(2).addScaledVector(root, -0.5).addScaledVector(e, -0.5), 2 * v * (1 - v)).addScaledVector(e, v * v); };
      const cup = 1 - 0.16 * Math.sin(g * Math.PI) * v;
      return a(ends[k]).lerp(a(ends[k + 1]), g).sub(root).multiplyScalar(cup).add(root);
    }, k, FRILL, SKIN);
    // Nostril, cheek ridge, teeth.
    B.tube([V(s * 0.07, 0.11, 1.95), V(s * 0.13, 0.15, 2.18), V(s * 0.13, 0.06, 2.36)], [0.02, 0.05, 0.012], BONE, 0.9, 7);
    B.tube([V(s * 0.3, -0.06, 1.1), V(s * 0.43, -0.08, 0.7), V(s * 0.44, -0.08, 0.3), V(s * 0.36, -0.1, -0.05)], [0.03, 0.07, 0.08, 0.03], BONE, 0.9, 8);
    for (let i = 0; i < 12; i++) {
      const z = 2.36 - i * 0.13, l = i === 1 ? 0.4 : i === 4 ? 0.27 : 0.11 + 0.06 * ((i * 7) % 3) / 2, x = s * (i ? 0.185 + 0.006 * i : 0.1);
      B.tube([V(x, -0.07, z), V(x * 1.03, -0.09 - l * 0.55, z - 0.01), V(x * 0.97, -0.09 - l, z - 0.06)], [0.038, 0.027, 0.002], BONE, 1.2, 6);
    }
  }
  return B.done();
}

function jaw(): THREE.BufferGeometry {
  const B = new Build();
  const ring = (z: number, y: number, rx: number, ry: number): { c: THREE.Vector3; rx: number; ry: number; t: THREE.Vector3 } => ({ c: V(0, y, z), rx, ry, t: V(0, 0, 1) });
  const flat = (a: number): number => (Math.cos(a) > 0.35 ? 0.35 / Math.cos(a) : 1);
  B.loft([ring(-0.12, -0.02, 0.28, 0.14), ring(0.2, -0.06, 0.34, 0.2), ring(0.6, -0.08, 0.27, 0.16), ring(1.1, -0.06, 0.19, 0.12), ring(1.6, -0.04, 0.18, 0.11), ring(1.92, -0.03, 0.12, 0.08), ring(2.0, -0.03, 0.01, 0.01)], 18, BONE, 0.7, flat);
  B.loft([ring(0, 0, 0.22, 0.03), ring(0.8, 0, 0.17, 0.03), ring(1.8, 0, 0.1, 0.02)], 8, FLESH, 0.4);
  B.tube([V(0, 0.03, 0.1), V(0, 0.08, 0.6), V(0, 0.06, 1.1), V(0, 0.09, 1.55)], [0.11, 0.1, 0.07, 0.01], FLESH, 0.9, 8, 0.45);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 11; i++) {
      const z = 1.86 - i * 0.13, l = i === 1 ? 0.3 : 0.1 + 0.06 * ((i * 5) % 3) / 2, x = s * (i ? 0.15 + 0.008 * i : 0.075);
      B.tube([V(x, -0.03, z), V(x * 1.04, l * 0.5, z - 0.01), V(x, l, z - 0.05)], [0.034, 0.024, 0.002], BONE, 1.2, 6);
    }
    B.tube([V(s * 0.25, -0.12, 0.25), V(s * 0.34, -0.3, 0.02), V(s * 0.37, -0.44, -0.3)], [0.06, 0.04, 0.003], HORN, 0.5, 6);
  }
  for (let i = 0; i < 3; i++) B.tube([V(0, -0.12, 1.55 - i * 0.4), V(0, -0.34 + 0.05 * i, 1.45 - i * 0.4), V(0, -0.5 + 0.07 * i, 1.2 - i * 0.4)], [0.05, 0.034, 0.003], HORN, 0.5, 6);
  return B.done();
}

export interface WyrmShapes { skull: THREE.BufferGeometry; jaw: THREE.BufferGeometry }
export const wyrmShapes = (): WyrmShapes => ({ skull: skull(), jaw: jaw() });
