/**
 * The Night Drake's body (step 170): a dragon of our own, facing +z, y up, about 15 m across the wings and 12 m long:
 * two legs, wings of skin stretched on long fingers, a neck that reaches and a tail that trails, plates along its back,
 * and a face like a carved bone mask with swept horns. The hide (body, neck, tail, wings) is one mesh laid afresh each
 * frame over a spine and two sets of wing bones, so it bends as one piece; the head, jaw and legs are fixed shapes that
 * ride on it. The shapes only; its look and flight: drakeFx.ts. Nothing here may depend on the planet's size.
 */
import * as THREE from 'three/webgpu';

/** What a vertex is made of (dI.w). */
export const HIDE = 0, BONE = 1, EYE = 2, SKIN = 3, FLESH = 4, PLATE = 5;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, t: number): number => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };

/** How it holds itself this frame. */
export interface DrakePose {
  /** The head: where it is and the way it points, in the body's space. */
  head: THREE.Vector3;
  face: THREE.Vector3;
  /** The wings: the arm's angle up, the hand's on top of it, folded 0..1, bellied by the air (m, + up). Left and right. */
  arm: [number, number];
  hand: [number, number];
  fold: number;
  belly: number;
  /** The tail: sideways and up bends (radians over its length), and its wave. */
  swing: number;
  lift: number;
  wave: number;
}

const SIDES = 28, TAIL = 24, BODY = 11, NECK = 16, RINGS = TAIL + BODY + NECK - 2, PLATES = 30;
/** Half widths across and up along the spine: s from the tail's tip (0) through the hips (1), the chest (2), to the head (3). */
const GIRTH: readonly (readonly [number, number, number])[] = [
  [0, 0.025, 0.025], [0.35, 0.1, 0.11], [0.7, 0.2, 0.22], [1, 0.36, 0.38], [1.3, 0.47, 0.5], [1.6, 0.6, 0.68], [1.85, 0.6, 0.72], [2, 0.5, 0.58], [2.25, 0.34, 0.4], [2.6, 0.25, 0.29], [3, 0.22, 0.24],
];
function girth(s: number): [number, number] {
  let i = 0;
  while (i < GIRTH.length - 2 && s > GIRTH[i + 1][0]) i++;
  const a = GIRTH[i], b = GIRTH[i + 1], t = smooth(0, 1, (s - a[0]) / (b[0] - a[0]));
  return [mix(a[1], b[1], t), mix(a[2], b[2], t)];
}
/** Muscle: how much further out the body stands at s along it and a round it (0 the back): shoulders, haunches, breast. */
const muscle = (s: number, a: number): number => {
  const bell = (x: number, m: number, w: number): number => Math.exp(-(((x - m) / w) ** 2)), r = Math.abs(a > Math.PI ? a - Math.PI * 2 : a);
  return 1 + 0.17 * bell(s, 1.78, 0.17) * bell(r, 0.95, 0.42) + 0.2 * bell(s, 1.06, 0.16) * bell(r, 1.75, 0.6) + 0.12 * bell(s, 1.8, 0.2) * bell(r, 2.75, 0.5) - 0.13 * bell(s, 1.36, 0.14) * bell(r, 1.9, 0.7);
};
const HIPS = V(0, 0, -1.35), CHEST = V(0, 0.2, 1.25);
const TAIL_M = 5.6;

/** A wing laid flat (x out, z forward from the shoulder): shoulder, elbow, wrist, four fingertips, where the skin meets the body; spread, and folded. */
const SPREAD = [[0, 0], [1.55, -0.6], [3.1, 0.45], [7.3, -1.15], [6.5, -3.1], [5.0, -4.2], [3.2, -4.5], [0, -2.9]] as const;
const FOLDED = [[0, 0], [0.95, -1.0], [1.5, 0.55], [2.5, -4.6], [2.05, -4.75], [1.6, -4.6], [1.15, -4.2], [0, -2.9]] as const;
const SHOULDER = V(0.48, 0.42, 0.95);
/** (The bones' rings stand where the skin's own rows do, so the skin never shows through them.) */
const ACROSS = 7, ALONG = 10, ARM_U = 14, ARM_V = 8, FINGER_R = ALONG + 1, FINGER_S = 6, ARM_R = ARM_U + 1, ARM_S = 9;

export class DrakeHide {
  readonly geometry = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  private readonly P: Float32Array;
  private readonly inf: number[] = [];
  private readonly idx: number[] = [];
  private n = 0;
  /** The first pose lays down what each vertex is; after that only places change. */
  private laid = false;
  private at = 0;
  private readonly c = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly t = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly r = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly u = Array.from({ length: RINGS }, () => V(0, 0, 0));
  private readonly a = V(0, 0, 0);
  private readonly b = V(0, 0, 0);
  private readonly d = V(0, 0, 0);
  private readonly bend = new Float32Array(3 * 49);

  constructor() {
    this.P = new Float32Array(3 * 8000);
    this.pose({ head: V(0, 0.8, 4.1), face: V(0, -0.1, 1), arm: [0.1, 0.1], hand: [0, 0], fold: 0, belly: 0.2, swing: 0, lift: 0, wave: 0 });
    this.laid = true;
    this.pos = new THREE.BufferAttribute(this.P.slice(0, this.n * 3), 3);
    this.P = this.pos.array as Float32Array;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('dI', new THREE.Float32BufferAttribute(this.inf, 4));
    this.geometry.setIndex(this.idx);
  }

  private put(x: number, y: number, z: number, around: number, along: number, tone: number, kind: number): number {
    const o = this.at++ * 3;
    this.P[o] = x; this.P[o + 1] = y; this.P[o + 2] = z;
    if (!this.laid) this.inf.push(around, along, tone, kind);
    return this.at - 1;
  }
  private quad(a: number, b: number, c: number, d: number): void {
    if (!this.laid) this.idx.push(a, b, c, c, b, d);
  }

  /** Lays the hide over a pose. */
  pose(q: DrakePose): void {
    this.at = 0;
    this.spine(q);
    this.wing(q, 0);
    this.wing(q, 1);
    this.n = this.at;
    if (!this.laid) return;
    this.pos.needsUpdate = true;
    this.normals();
  }

  /** Three's computeVertexNormals, the same sums straight on the arrays (it is run every frame: some ten times faster). */
  private normals(): void {
    const at = this.geometry.getAttribute('normal') as THREE.BufferAttribute, idx = this.geometry.index!.array;
    const P = this.P, N = at.array as Float32Array;
    N.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const cx = P[c] - P[b], cy = P[c + 1] - P[b + 1], cz = P[c + 2] - P[b + 2];
      const ax = P[a] - P[b], ay = P[a + 1] - P[b + 1], az = P[a + 2] - P[b + 2];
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

  private spine(q: DrakePose): void {
    const { c, t, r, u } = this;
    // The tail, from the hips back: each piece bends on from the last.
    const seg = TAIL_M / (TAIL - 1), dir = this.a.set(0, -0.1, -1).normalize();
    c[TAIL - 1].copy(HIPS);
    let yaw = 0, pitch = 0.05;
    for (let i = TAIL - 2; i >= 0; i--) {
      const f = 1 - i / (TAIL - 1);
      yaw += (q.swing * (0.4 + 1.2 * f) + 0.32 * f * Math.sin(q.wave * 0.7 - f * 4.2)) / (TAIL - 1);
      pitch += (q.lift + 0.75 * f * Math.sin(q.wave - f * 4.6)) / (TAIL - 1);
      dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      c[i].copy(c[i + 1]).addScaledVector(dir, seg);
    }
    for (let i = 1; i < BODY; i++) {
      const f = i / (BODY - 1);
      c[TAIL - 1 + i].copy(HIPS).lerp(CHEST, f);
      c[TAIL - 1 + i].y += 0.1 * Math.sin(f * Math.PI);
    }
    // The neck: out of the chest and up, then over to the head.
    const k0 = TAIL + BODY - 2, reach = c[k0].distanceTo(q.head) * 0.45;
    const p1 = this.a.copy(c[k0]).add(this.d.set(0, 0.42, 0.9).multiplyScalar(reach)), p2 = this.b.copy(q.head).addScaledVector(q.face, -reach);
    for (let i = 1; i < NECK; i++) {
      const f = i / (NECK - 1), g = 1 - f;
      c[k0 + i].set(0, 0, 0).addScaledVector(c[k0], g * g * g).addScaledVector(p1, 3 * g * g * f).addScaledVector(p2, 3 * g * f * f).addScaledVector(q.head, f * f * f);
    }
    let along = 0;
    const first = this.at;
    for (let i = 0; i < RINGS; i++) {
      t[i].copy(c[Math.min(RINGS - 1, i + 1)]).sub(c[Math.max(0, i - 1)]).normalize();
      r[i].set(0, 1, 0).cross(t[i]).normalize();
      u[i].copy(t[i]).cross(r[i]);
      if (i) along += c[i].distanceTo(c[i - 1]);
      const s = i < TAIL ? i / (TAIL - 1) : i <= k0 ? 1 + (i - TAIL + 1) / (BODY - 1) : 2 + (i - k0) / (NECK - 1);
      const [rx, ry] = girth(s);
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, big = muscle(s, a), sn = Math.sin(a) * big, cs = Math.cos(a) * big;
        // (A little sharp along the back, broad beneath.)
        const y = cs > 0 ? cs * (1 + 0.1 * cs ** 6) : cs * 0.92;
        this.put(c[i].x + r[i].x * sn * rx + u[i].x * y * ry, c[i].y + r[i].y * sn * rx + u[i].y * y * ry, c[i].z + r[i].z * sn * rx + u[i].z * y * ry, Math.abs(a > Math.PI ? a - Math.PI * 2 : a) / Math.PI, along, s / 3, HIDE);
      }
      if (i) for (let k = 0; k < SIDES; k++) {
        const o = first + (i - 1) * SIDES, k2 = (k + 1) % SIDES;
        this.quad(o + k, o + k2, o + k + SIDES, o + k2 + SIDES);
      }
    }
    // Plates down its back, largest over the shoulders; a blade at the tail's end.
    for (let p = 0; p < PLATES; p++) {
      const f = 0.06 + (p / (PLATES - 1)) * 0.9, x = f * (RINGS - 1), i = Math.min(RINGS - 2, Math.floor(x)), g = x - i;
      const s = (i < TAIL ? i / (TAIL - 1) : i <= k0 ? 1 + (i - TAIL + 1) / (BODY - 1) : 2 + (i - k0) / (NECK - 1));
      const ry = girth(s)[1], h = (0.14 + 0.34 * smooth(0.1, 1.6, s) * (1 - 0.62 * smooth(1.9, 3, s))) * (p % 2 ? 0.82 : 1), w = h * 0.62;
      const o = this.a.copy(c[i]).lerp(c[i + 1], g).addScaledVector(u[i], ry * 0.98), T = t[i], U = u[i], S = r[i];
      this.blade(o, T, U, S, h, w);
    }
    for (const side of [-1, 1]) this.blade(this.a.copy(c[1]), t[1], this.d.copy(r[1]).multiplyScalar(side), u[1], 0.42, 0.42);
  }

  /** One plate: a swept blade standing on o. */
  private blade(o: THREE.Vector3, T: THREE.Vector3, U: THREE.Vector3, S: THREE.Vector3, h: number, w: number): void {
    const pt = (t: number, y: number, s: number, v: number): number => this.put(o.x + T.x * t + U.x * y + S.x * s, o.y + T.y * t + U.y * y + S.y * s, o.z + T.z * t + U.z * y + S.z * s, 0.5, v, 0.5, PLATE);
    const tip = (s: number): number => pt(-w * 0.95, h, s, 1);
    for (const s of [-1, 1]) {
      const a = pt(w * 0.5, -0.05, 0, 0), m = pt(-w * 0.05, 0, s * 0.055, 0), b = pt(-w * 0.55, -0.05, 0, 0), t = tip(0);
      if (!this.laid) {
        if (s > 0) this.idx.push(a, t, m, m, t, b);
        else this.idx.push(a, m, t, m, b, t);
      }
    }
  }

  private wing(q: DrakePose, w: 0 | 1): void {
    const sx = w ? 1 : -1, arm = q.arm[w], hand = q.hand[w], f = q.fold;
    const L = SPREAD.map((p, i) => [mix(p[0], FOLDED[i][0], f), mix(p[1], FOLDED[i][1], f)] as const);
    // How far out and up a point x metres along the wing comes, as it bends at the wrist.
    const N = 48, B = this.bend, dx = 7.6 / N, wr = L[2][0];
    let X = 0, Y = 0;
    for (let i = 0; i <= N; i++) {
      const x = i * dx, a = arm + hand * smooth(wr - 0.8, wr + 1.9, x);
      B[i * 3] = X; B[i * 3 + 1] = Y; B[i * 3 + 2] = a;
      X += Math.cos(a) * dx; Y += Math.sin(a) * dx;
    }
    const at = (x: number, z: number, up: number, around: number, along: number, tone: number, kind: number): number => {
      const g = Math.max(0, Math.min(N - 1e-3, x / dx)), i = Math.floor(g), e = g - i, a = B[i * 3 + 2];
      const bx = mix(B[i * 3], B[i * 3 + 3], e) + (x < 0 ? x : 0), by = mix(B[i * 3 + 1], B[i * 3 + 4], e);
      return this.put(sx * (SHOULDER.x + bx - Math.sin(a) * up), SHOULDER.y + by + Math.cos(a) * up - 0.05 * Math.max(0, -z) * smooth(2, 0, x), SHOULDER.z + z, around, along, tone, kind);
    };
    const W = L[2];
    /** Along finger k (0 leading): bowed a little forward. */
    const finger = (k: number, v: number): [number, number] => {
      const F = L[3 + k], bx = F[0] - W[0], bz = F[1] - W[1], bow = Math.sin(v * Math.PI) * 0.075 * (1 - 0.25 * k);
      return [W[0] + bx * v - bz * bow * 0.6, W[1] + bz * v + bx * bow + 0.25 * bow];
    };
    const flip = (a: number, b: number, c: number, d: number): void => (w ? this.quad(a, c, b, d) : this.quad(a, b, c, d));
    // Skin between the fingers, scalloped along its trailing edge.
    for (let k = 0; k < 3; k++) {
      const first = this.at;
      for (let i = 0; i <= ACROSS; i++) for (let j = 0; j <= ALONG; j++) {
        const g = i / ACROSS, arch = Math.sin(g * Math.PI), v = (j / ALONG) * (1 - 0.2 * arch), a = finger(k, v), b = finger(k + 1, v);
        at(mix(a[0], b[0], g), mix(a[1], b[1], g), q.belly * arch * Math.sin(Math.min(1, v * 1.1) * Math.PI) * 0.9, g, v, k + 0.5, SKIN);
        if (i && j) {
          const o = first + i * (ALONG + 1) + j;
          flip(o - ALONG - 2, o - ALONG - 1, o - 1, o);
        }
      }
    }
    // And from the arm back to the body and the last finger.
    const top = (g: number): [number, number] => (g < 0.5 ? [mix(L[0][0], L[1][0], g * 2), mix(L[0][1], L[1][1], g * 2)] : [mix(L[1][0], W[0], g * 2 - 1), mix(L[1][1], W[1], g * 2 - 1)]);
    {
      const first = this.at;
      for (let i = 0; i <= ARM_U; i++) for (let j = 0; j <= ARM_V; j++) {
        const g = i / ARM_U, v = j / ARM_V, a = top(g), e = finger(3, 1), arch = Math.sin(g * Math.PI);
        // (Its outer edge is the last finger itself.)
        const l = finger(3, v), bx = mix(L[7][0] - 0.12, e[0], g), bz = mix(L[7][1], e[1], g) + 0.75 * arch;
        const ox = mix(a[0], bx, v), oz = mix(a[1], bz, v), h = smooth(0.6, 1, g);
        at(mix(ox, l[0], h), mix(oz, l[1], h), q.belly * arch * Math.sin(v * Math.PI) * 1.1, g, v, 3.5, SKIN);
        if (i && j) {
          const o = first + i * (ARM_V + 1) + j;
          flip(o - 1, o, o - ARM_V - 2, o - ARM_V - 1);
        }
      }
    }
    // The small skin before the elbow.
    {
      const first = this.at;
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 3; j++) {
        const g = i / 8, v = j / 3, a = top(g), fx = mix(0, W[0], g), fz = mix(0.12, W[1], g) - 0.22 * Math.sin(g * Math.PI);
        at(mix(fx, a[0], v), mix(fz, a[1], v), 0.05 * Math.sin(v * Math.PI), g, v, 4.5, SKIN);
        if (i && j) {
          const o = first + i * 4 + j;
          flip(o - 1, o, o - 5, o - 4);
        }
      }
    }
    // The bones: the arm, thick with muscle; the fingers; a claw at the wrist.
    const tube = (R: number, S: number, line: (v: number) => [number, number], rad: (v: number) => number, tone: number, kind: number, len: number): void => {
      const first = this.at;
      for (let i = 0; i < R; i++) {
        const v = i / (R - 1), p = line(v), n = line(Math.min(1, v + 0.02)), o = line(Math.max(0, v - 0.02)), tx = n[0] - o[0], tz = n[1] - o[1], l = Math.hypot(tx, tz) || 1, r = rad(v);
        for (let k = 0; k < S; k++) {
          const a = (k / S) * Math.PI * 2, s = Math.sin(a) * r;
          at(p[0] - (tz / l) * s, p[1] + (tx / l) * s, Math.cos(a) * r, Math.abs(a > Math.PI ? a - Math.PI * 2 : a) / Math.PI, v * len, tone, kind);
        }
        if (i) for (let k = 0; k < S; k++) {
          const b = first + (i - 1) * S, k2 = (k + 1) % S;
          flip(b + k, b + k2, b + k + S, b + k2 + S);
        }
      }
    };
    tube(ARM_R, ARM_S, top, (v) => 0.27 - 0.17 * v + 0.07 * Math.sin(v * 2 * Math.PI) ** 2 * (1 - v), 0.2, HIDE, 3.6);
    for (let k = 0; k < 4; k++) tube(FINGER_R, FINGER_S, (v) => finger(k, v), (v) => (0.085 - 0.012 * k) * (1 - v) ** 0.7 + 0.012, 0.15, HIDE, 4);
    tube(5, 6, (v) => [W[0] + 0.02 + 0.1 * v * v, W[1] + 0.52 * v], (v) => 0.075 * (1 - v) + 0.004, 0.3, BONE, 0.5);
  }
}

/** Fixed parts, built once. */
export class Build {
  private readonly pos: number[] = [];
  private readonly inf: number[] = [];
  private readonly idx: number[] = [];
  private get n(): number { return this.pos.length / 3; }

  /** Rings joined into a skin: each ring from a point, half widths, and a shape for the angle. */
  loft(rings: readonly { c: THREE.Vector3; rx: number; ry: number; t?: THREE.Vector3 }[], sides: number, kind: number, tone: number, shape: (a: number, i: number) => number = () => 1): void {
    const first = this.n;
    let along = 0;
    rings.forEach((g, i) => {
      const t = g.t ?? rings[Math.min(rings.length - 1, i + 1)].c.clone().sub(rings[Math.max(0, i - 1)].c).normalize();
      const r = Math.abs(t.y) > 0.95 ? V(1, 0, 0) : V(0, 1, 0).cross(t).normalize(), u = t.clone().cross(r);
      if (i) along += g.c.distanceTo(rings[i - 1].c);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, m = shape(a, i), p = g.c.clone().addScaledVector(r, Math.sin(a) * g.rx * m).addScaledVector(u, Math.cos(a) * g.ry * m);
        this.pos.push(p.x, p.y, p.z);
        this.inf.push(Math.abs(a > Math.PI ? a - Math.PI * 2 : a) / Math.PI, along, tone, kind);
        if (i) {
          const o = first + (i - 1) * sides, k2 = (k + 1) % sides;
          this.idx.push(o + k, o + k2, o + k + sides, o + k + sides, o + k2, o + k2 + sides);
        }
      }
    });
  }

  /** A tapering tube through points. */
  tube(pts: readonly THREE.Vector3[], radii: readonly number[], kind: number, tone: number, sides = 8, flat = 1): void {
    this.loft(pts.map((c, i) => ({ c, rx: radii[i], ry: radii[i] * flat })), sides, kind, tone);
  }

  /** A piece of skin, nu by nv: where it is at (u, v), which one between its rays it is (around runs k..k+1). */
  skin(nu: number, nv: number, at: (u: number, v: number) => THREE.Vector3, k: number, tone: number, kind: number): void {
    const first = this.n;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const p = at(i / nu, j / nv);
      this.pos.push(p.x, p.y, p.z);
      this.inf.push(k + i / nu, j / nv, tone, kind);
      if (i && j) { const o = first + i * (nv + 1) + j; this.idx.push(o - nv - 2, o - nv - 1, o - 1, o - 1, o - nv - 1, o); }
    }
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('dI', new THREE.Float32BufferAttribute(this.inf, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** Where the lower jaw turns, and the middle of its bite, in the head's space. */
export const JAW = V(0, -0.1, 0.12), BITE = V(0, -0.16, 1.05);

/** The skull: a bone mask over a dark head; horns, brow, nose spike, upper teeth, eyes. */
function skull(): THREE.BufferGeometry {
  const B = new Build();
  const ring = (z: number, y: number, rx: number, ry: number): { c: THREE.Vector3; rx: number; ry: number; t: THREE.Vector3 } => ({ c: V(0, y, z), rx, ry, t: V(0, 0, 1) });
  // Flat beneath (the roof of the mouth), high over the brow, a long snout with flared nostrils.
  const flat = (a: number): number => (Math.cos(a) < -0.3 ? 0.3 / -Math.cos(a) : 1) * (1 - 0.1 * Math.sin(a * 2) ** 2);
  B.loft([ring(-0.3, 0.02, 0.2, 0.2), ring(-0.1, 0.05, 0.27, 0.27), ring(0.15, 0.08, 0.32, 0.32), ring(0.4, 0.09, 0.32, 0.31), ring(0.58, 0.06, 0.27, 0.25), ring(0.8, 0.02, 0.215, 0.185), ring(1.05, 0, 0.185, 0.155), ring(1.3, 0, 0.185, 0.16), ring(1.46, -0.01, 0.17, 0.15), ring(1.57, -0.03, 0.11, 0.09), ring(1.6, -0.04, 0.01, 0.01)], 20, BONE, 0.8, flat);
  // The roof of the mouth.
  B.loft([ring(0.1, -0.06, 0.2, 0.03), ring(0.7, -0.05, 0.16, 0.03), ring(1.4, -0.06, 0.12, 0.02)], 8, FLESH, 0.4);
  for (const s of [-1, 1]) {
    // Brow ridge, hanging over the eye.
    B.tube([V(s * 0.12, 0.2, 0.86), V(s * 0.24, 0.27, 0.62), V(s * 0.33, 0.27, 0.36), V(s * 0.34, 0.22, 0.1)], [0.03, 0.07, 0.085, 0.03], BONE, 0.95, 8);
    B.tube([V(s * 0.2, 0.12, 0.6), V(s * 0.262, 0.12, 0.54), V(s * 0.292, 0.118, 0.5)], [0.02, 0.062, 0.012], EYE, 1, 9);
    // The great horns, back and up and out, then in at the tips; smaller ones beneath.
    B.tube([V(s * 0.2, 0.26, 0.12), V(s * 0.32, 0.46, -0.2), V(s * 0.46, 0.6, -0.62), V(s * 0.52, 0.72, -1.08), V(s * 0.44, 0.9, -1.5), V(s * 0.3, 1.1, -1.78)], [0.125, 0.115, 0.095, 0.07, 0.04, 0.004], BONE, 0.35, 9);
    B.tube([V(s * 0.28, 0.1, 0.02), V(s * 0.44, 0.14, -0.28), V(s * 0.56, 0.12, -0.62), V(s * 0.58, 0.18, -0.9)], [0.075, 0.065, 0.04, 0.003], BONE, 0.35, 8);
    B.tube([V(s * 0.27, -0.03, 0.12), V(s * 0.4, -0.08, -0.1), V(s * 0.46, -0.12, -0.36)], [0.055, 0.04, 0.003], BONE, 0.45, 7);
    // Nostril ridge, and the upper teeth: long fangs in front.
    B.tube([V(s * 0.05, 0.13, 1.2), V(s * 0.1, 0.17, 1.38), V(s * 0.11, 0.1, 1.5)], [0.02, 0.045, 0.012], BONE, 0.9, 7);
    for (let i = 0; i < 9; i++) {
      const z = 1.47 - i * 0.115, l = i === 1 ? 0.3 : i === 4 ? 0.2 : 0.1 + 0.05 * ((i * 7) % 3) / 2, x = s * (i ? 0.155 + 0.012 * i : 0.08);
      B.tube([V(x, -0.03, z), V(x * 1.03, -0.05 - l * 0.55, z - 0.01), V(x * 0.98, -0.05 - l, z - 0.045)], [0.034, 0.024, 0.002], BONE, 1.15, 6);
    }
  }
  B.tube([V(0, 0.13, 1.2), V(0, 0.28, 1.17), V(0, 0.42, 1.06)], [0.06, 0.04, 0.003], BONE, 0.45, 7);
  for (let i = 0; i < 4; i++) B.tube([V(0, 0.34 - 0.03 * i, 0.3 - i * 0.2), V(0, 0.48 - 0.02 * i, 0.16 - i * 0.2), V(0, 0.56, -0.04 - i * 0.2)], [0.05, 0.035, 0.003], BONE, 0.4, 6);
  return B.done();
}

/** The lower jaw, from where it turns (JAW): bone beneath, flesh and a tongue within, its teeth. */
function jaw(): THREE.BufferGeometry {
  const B = new Build();
  const ring = (z: number, y: number, rx: number, ry: number): { c: THREE.Vector3; rx: number; ry: number; t: THREE.Vector3 } => ({ c: V(0, y, z), rx, ry, t: V(0, 0, 1) });
  const flat = (a: number): number => (Math.cos(a) > 0.35 ? 0.35 / Math.cos(a) : 1);
  B.loft([ring(-0.08, -0.03, 0.2, 0.1), ring(0.15, -0.06, 0.27, 0.15), ring(0.45, -0.07, 0.22, 0.12), ring(0.8, -0.06, 0.165, 0.095), ring(1.1, -0.04, 0.15, 0.085), ring(1.28, -0.03, 0.1, 0.06), ring(1.33, -0.03, 0.01, 0.01)], 16, BONE, 0.7, flat);
  B.loft([ring(0, -0.01, 0.17, 0.03), ring(0.5, -0.01, 0.15, 0.03), ring(1.15, -0.005, 0.09, 0.02)], 8, FLESH, 0.4);
  B.tube([V(0, 0.02, 0.05), V(0, 0.05, 0.4), V(0, 0.045, 0.75), V(0, 0.06, 1.02)], [0.09, 0.085, 0.06, 0.01], FLESH, 0.9, 8, 0.45);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const z = 1.24 - i * 0.12, l = i === 1 ? 0.22 : 0.09 + 0.05 * ((i * 5) % 3) / 2, x = s * (i ? 0.13 + 0.011 * i : 0.065);
      B.tube([V(x, -0.03, z), V(x * 1.04, l * 0.5, z - 0.01), V(x, l, z - 0.04)], [0.03, 0.021, 0.002], BONE, 1.15, 6);
    }
    B.tube([V(s * 0.2, -0.1, 0.2), V(s * 0.27, -0.22, 0.05), V(s * 0.29, -0.3, -0.16)], [0.05, 0.035, 0.003], BONE, 0.4, 6);
  }
  B.tube([V(0, -0.1, 1.12), V(0, -0.24, 1.08), V(0, -0.36, 0.96)], [0.045, 0.03, 0.003], BONE, 0.4, 6);
  return B.done();
}

/** One leg from the hip, hanging down -y: thigh, shank, foot with three toes before and one behind, great claws. */
function leg(side: number): THREE.BufferGeometry {
  const B = new Build();
  B.tube([V(0, 0.25, 0), V(side * 0.04, 0, 0.04), V(side * 0.07, -0.4, 0.1), V(side * 0.06, -0.85, 0.05), V(side * 0.05, -1.0, 0)], [0.24, 0.36, 0.31, 0.17, 0.13], HIDE, 0.45, 12);
  B.tube([V(side * 0.05, -0.92, 0.02), V(side * 0.05, -1.25, -0.2), V(side * 0.05, -1.65, -0.38), V(side * 0.05, -1.82, -0.36)], [0.14, 0.12, 0.08, 0.09], HIDE, 0.2, 10);
  for (const [a, l] of [[-0.5, 0.5], [0.05, 0.6], [0.6, 0.5], [3.14, 0.34]]) {
    const dx = Math.sin(a), dz = Math.cos(a), at = (r: number, y: number): THREE.Vector3 => V(side * 0.05 + dx * r, y, -0.36 + dz * r);
    B.tube([at(0, -1.8), at(l * 0.4, -1.86), at(l * 0.75, -1.88), at(l, -1.94)], [0.085, 0.075, 0.065, 0.055], HIDE, 0.2, 8);
    B.tube([at(l * 0.94, -1.92), at(l + 0.14, -1.98), at(l + 0.22, -2.13), at(l + 0.18, -2.27)], [0.055, 0.05, 0.03, 0.002], BONE, 0.3, 7);
  }
  return B.done();
}

export const HIP = V(0.4, -0.12, -1.0);
export interface DrakeShapes { skull: THREE.BufferGeometry; jaw: THREE.BufferGeometry; legL: THREE.BufferGeometry; legR: THREE.BufferGeometry }
export function drakeShapes(): DrakeShapes {
  return { skull: skull(), jaw: jaw(), legL: leg(-1), legR: leg(1) };
}
