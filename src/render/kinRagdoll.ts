/**
 * Step 7c: the Kin ragdoll (drawing only; the rules decide where a body lands). Pure maths, shared with the tests.
 *
 * Verlet particles at the main joints, held together by distance links (two stiff torso blocks, the limbs, a few
 * braces that stop folding), pushed out of the ground with a radius each, with friction while touching. A soft spring
 * pulls the pelvis across the ground towards where the rules have the unit, so the body comes to rest there.
 * Bones are turned to follow the particles and placed by forward kinematics at their rest offsets: no bone ever
 * stretches, whatever the particles do.
 *
 * Space: the person's model space at the moment the ragdoll started (x left, y up, z forward, origin at the feet).
 */
import { fromTo, nlerp, qmul, qnorm, qrot, type Q4, type V3, type Skeleton } from './kinPose';

const v = {
  sub: (a: readonly number[], b: readonly number[]): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a: readonly number[], b: readonly number[]): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a: readonly number[], s: number): V3 => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a: readonly number[]): number => Math.hypot(a[0], a[1], a[2]),
  norm: (a: readonly number[]): V3 => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

/** Rotation (quaternion) of an orthonormal frame given by its x (side) and y (up) axes. */
function frameQuat(x: V3, y: V3): Q4 {
  const z = v.cross(x, y);
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: Q4;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return qnorm(q);
}
const qinv = (q: readonly number[]): Q4 => [-q[0], -q[1], -q[2], q[3]];
/** A frame from a side direction and an up direction (side made square to up). */
const frameOf = (side: V3, up: V3): Q4 => {
  const y = v.norm(up);
  const x = v.norm(v.sub(side, v.mul(y, v.dot(side, y))));
  return frameQuat(x, y);
};

/** Particle joints (bone names) and their ground radii. */
const JOINTS: [string, number][] = [
  ['root', 0.11], ['spine03', 0.12], ['neck01', 0.08], ['head', 0.1],
  ['upperarm01.L', 0.07], ['lowerarm01.L', 0.05], ['wrist.L', 0.045],
  ['upperarm01.R', 0.07], ['lowerarm01.R', 0.05], ['wrist.R', 0.045],
  ['upperleg01.L', 0.08], ['lowerleg01.L', 0.06], ['foot.L', 0.045], ['toe.L', 0.03],
  ['upperleg01.R', 0.08], ['lowerleg01.R', 0.06], ['foot.R', 0.045], ['toe.R', 0.03],
];
const J = Object.fromEntries(JOINTS.map(([n], i) => [n, i])) as Record<string, number>;
/** Stiff blocks (every pair linked) and chains. */
const BLOCKS = [
  ['root', 'spine03', 'upperleg01.L', 'upperleg01.R'],
  ['spine03', 'neck01', 'upperarm01.L', 'upperarm01.R'],
];
const CHAINS = [
  ['neck01', 'head'],
  ['upperarm01.L', 'lowerarm01.L', 'wrist.L'],
  ['upperarm01.R', 'lowerarm01.R', 'wrist.R'],
  ['upperleg01.L', 'lowerleg01.L', 'foot.L', 'toe.L'],
  ['upperleg01.R', 'lowerleg01.R', 'foot.R', 'toe.R'],
];
/** Braces: kept at least this share of their rest length apart (no folding through itself). */
const BRACES: [string, string, number][] = [
  ['root', 'neck01', 0.8], ['spine03', 'head', 0.85], ['upperarm01.L', 'head', 0.7], ['upperarm01.R', 'head', 0.7],
  ['upperarm01.L', 'wrist.L', 0.35], ['upperarm01.R', 'wrist.R', 0.35],
  ['upperleg01.L', 'foot.L', 0.45], ['upperleg01.R', 'foot.R', 0.45],
  ['lowerleg01.L', 'toe.L', 0.85], ['lowerleg01.R', 'toe.R', 0.85],
  ['lowerleg01.L', 'lowerleg01.R', 0.4], ['foot.L', 'foot.R', 0.25], ['wrist.L', 'spine03', 0.35], ['wrist.R', 'spine03', 0.35],
];

export interface Ragdoll {
  x: V3[];
  px: V3[];
  /** Links: a, b, rest length, kind (0 exact, 1 at least min share). */
  links: [number, number, number, number][];
  /** Rest frames of the two torso blocks (for turning bones). */
  restLow: Q4;
  restUp: Q4;
  t: number;
  /** Seconds the ragdoll has been nearly still. */
  still: number;
}

/** Ground height (m, model space y) under a model-space point (x, z). */
export type GroundFn = (x: number, z: number) => number;

/**
 * Starts a ragdoll from a pose (bone positions, model space) and a starting velocity (m/s), with a tumble: the head
 * end gets tumble m/s more along dir (backwards for a body thrown backwards).
 */
export function startRagdoll(sk: Skeleton, heads: readonly (readonly number[])[], pos: readonly V3[], vel: V3, tumble: number, dir: V3): Ragdoll {
  const B = sk.B;
  const x = JOINTS.map(([n]) => [...pos[B[n]]] as V3);
  const dt = 1 / 60;
  const px = x.map((p) => {
    const up = Math.max(0, p[1]) / 1.6;
    const s = v.add(vel, v.mul(dir, tumble * up));
    return v.sub(p, v.mul(s, dt));
  });
  const rest = JOINTS.map(([n]) => heads[B[n]]);
  const links: Ragdoll['links'] = [];
  const add = (a: string, b: string, kind: number, k = 1): void => {
    links.push([J[a], J[b], v.len(v.sub(rest[J[a]], rest[J[b]])) * k, kind]);
  };
  for (const bl of BLOCKS) for (let i = 0; i < bl.length; i++) for (let k = i + 1; k < bl.length; k++) add(bl[i], bl[k], 0);
  for (const ch of CHAINS) for (let i = 0; i + 1 < ch.length; i++) add(ch[i], ch[i + 1], 0);
  for (const [a, b, k] of BRACES) add(a, b, 1, k);
  return {
    x, px, links,
    restLow: frameOf(v.sub(rest[J['upperleg01.L']], rest[J['upperleg01.R']]), v.sub(rest[J.spine03], rest[J.root])),
    restUp: frameOf(v.sub(rest[J['upperarm01.L']], rest[J['upperarm01.R']]), v.sub(rest[J.neck01], rest[J.spine03])),
    t: 0,
    still: 0,
  };
}

/**
 * One step (dt s). target: where the rules have the unit (model space, on the ground), pulled with the pelvis across
 * the ground (strength 0..1 per step).
 */
export function stepRagdoll(r: Ragdoll, dt: number, ground: GroundFn, target: V3 | null, pull: number): void {
  const g = 9.8;
  r.t += dt;
  let moved = 0;
  for (let i = 0; i < r.x.length; i++) {
    const p = r.x[i], q = r.px[i];
    const vel = v.sub(p, q);
    const n = v.add(v.add(p, v.mul(vel, 0.995)), [0, -g * dt * dt, 0]);
    r.px[i] = p;
    r.x[i] = n;
    moved = Math.max(moved, v.len(vel) / dt);
  }
  if (target) {
    const d = v.sub(target, r.x[J.root]);
    const s: V3 = [d[0] * pull, 0, d[2] * pull];
    for (const p of r.x) {
      p[0] += s[0];
      p[2] += s[2];
    }
  }
  // The ground under each particle, read once per step (it moves little within one).
  const floors = r.x.map((p, i) => ground(p[0], p[2]) + JOINTS[i][1]);
  for (let it = 0; it < 8; it++) {
    for (const [a, b, L, kind] of r.links) {
      const pa = r.x[a], pb = r.x[b];
      const d = v.sub(pb, pa);
      const l = v.len(d) || 1e-6;
      if (kind === 1 && l >= L) continue;
      const k = ((l - L) / l) * 0.5;
      pa[0] += d[0] * k; pa[1] += d[1] * k; pa[2] += d[2] * k;
      pb[0] -= d[0] * k; pb[1] -= d[1] * k; pb[2] -= d[2] * k;
    }
    collide(r, floors);
  }
  r.still = moved < 0.25 ? r.still + dt : 0;
}

function collide(r: Ragdoll, floors: readonly number[]): void {
  for (let i = 0; i < r.x.length; i++) {
    const p = r.x[i];
    const floor = floors[i];
    if (p[1] < floor) {
      p[1] = floor;
      // Friction: most of the sliding goes.
      const q = r.px[i];
      q[0] += (p[0] - q[0]) * 0.6;
      q[2] += (p[2] - q[2]) * 0.6;
      if (q[1] < p[1]) q[1] = p[1] - (p[1] - q[1]) * 0.2;
    }
  }
}

/** Lying face down (the chest's front towards the ground)? */
export function faceDown(r: Ragdoll): boolean {
  const up = qrot(qmul(frameOf(v.sub(r.x[J['upperarm01.L']], r.x[J['upperarm01.R']]), v.sub(r.x[J.neck01], r.x[J.spine03])), qinv(r.restUp)), [0, 0, 1]);
  return up[1] < 0;
}

/** Yaw (about y) of the body's long axis, feet to head, in the ragdoll's space. */
export function bodyYaw(r: Ragdoll): number {
  const d = v.sub(r.x[J.neck01], r.x[J.root]);
  return Math.atan2(d[0], d[2]);
}

export const ragdollJoints = (r: Ragdoll): readonly V3[] => r.x;
export const ragdollRadius = (i: number): number => JOINTS[i][1];

/**
 * The bones of the pose the particles show (model space of the ragdoll): every bone turned to follow its particles,
 * placed at its rest offset from its parent.
 */
export function ragdollPose(r: Ragdoll, sk: Skeleton, heads: readonly (readonly number[])[]): { rot: Q4[]; pos: V3[] } {
  const B = sk.B, x = r.x, n = sk.parents.length;
  const qLow = qmul(frameOf(v.sub(x[J['upperleg01.L']], x[J['upperleg01.R']]), v.sub(x[J.spine03], x[J.root])), qinv(r.restLow));
  const qUp = qmul(frameOf(v.sub(x[J['upperarm01.L']], x[J['upperarm01.R']]), v.sub(x[J.neck01], x[J.spine03])), qinv(r.restUp));
  const rot: Q4[] = new Array(n);
  const follow = (ref: Q4, from: string, to: string): Q4 => {
    const restDir = qrot(ref, v.sub(heads[B[to]], heads[B[from]]));
    return qnorm(qmul(fromTo(v.norm(restDir), v.norm(v.sub(x[J[to]], x[J[from]]))), ref));
  };
  for (const b of ['root', 'spine05', 'spine04', 'pelvis.L', 'pelvis.R']) rot[B[b]] = qLow;
  for (const b of ['spine03', 'spine02', 'spine01', 'clavicle.L', 'clavicle.R', 'shoulder01.L', 'shoulder01.R']) rot[B[b]] = qUp;
  const neck = follow(qUp, 'neck01', 'head');
  for (const b of ['neck01', 'neck02', 'neck03', 'head']) rot[B[b]] = neck;
  for (const s of ['L', 'R']) {
    const ua = follow(qUp, `upperarm01.${s}`, `lowerarm01.${s}`);
    rot[B[`upperarm01.${s}`]] = rot[B[`upperarm02.${s}`]] = ua;
    const la = follow(ua, `lowerarm01.${s}`, `wrist.${s}`);
    rot[B[`lowerarm01.${s}`]] = rot[B[`lowerarm02.${s}`]] = rot[B[`wrist.${s}`]] = la;
    const th = follow(qLow, `upperleg01.${s}`, `lowerleg01.${s}`);
    rot[B[`upperleg01.${s}`]] = rot[B[`upperleg02.${s}`]] = th;
    const sh = follow(th, `lowerleg01.${s}`, `foot.${s}`);
    rot[B[`lowerleg01.${s}`]] = rot[B[`lowerleg02.${s}`]] = sh;
    const ft = follow(sh, `foot.${s}`, `toe.${s}`);
    rot[B[`foot.${s}`]] = rot[B[`toe.${s}`]] = ft;
  }
  return { rot, pos: fk(rot, sk, heads, x[J.root]) };
}

/** Joint positions from turns: the root at rootPos, every child at its rest offset turned by its parent. */
export function fk(rot: readonly Q4[], sk: Skeleton, heads: readonly (readonly number[])[], rootPos: readonly number[]): V3[] {
  const pos: V3[] = new Array(rot.length);
  for (let b = 0; b < rot.length; b++) {
    const pa = sk.parents[b];
    pos[b] = pa < 0 ? [rootPos[0], rootPos[1], rootPos[2]] : v.add(pos[pa], qrot(rot[pa], v.sub(heads[b], heads[pa])));
  }
  return pos;
}

/** Blend two whole poses (turns by nlerp, the root by lerp, joints by FK): lengths stay exact. */
export function mixPoses(a: { rot: Q4[]; pos: V3[] }, b: { rot: Q4[]; pos: V3[] }, w: number, sk: Skeleton, heads: readonly (readonly number[])[]): { rot: Q4[]; pos: V3[] } {
  const rot = a.rot.map((q, i) => nlerp(q, b.rot[i], w));
  const r0 = a.pos[0], r1 = b.pos[0];
  return { rot, pos: fk(rot, sk, heads, [r0[0] + (r1[0] - r0[0]) * w, r0[1] + (r1[1] - r0[1]) * w, r0[2] + (r1[2] - r0[2]) * w]) };
}

/** Turn a whole pose about y by a and move it by d (model space). */
export function movePose(pose: { rot: Q4[]; pos: V3[] }, a: number, d: readonly number[]): { rot: Q4[]; pos: V3[] } {
  const q: Q4 = [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  return { rot: pose.rot.map((r) => qnorm(qmul(q, r))), pos: pose.pos.map((p) => v.add(qrot(q, p), d)) };
}
