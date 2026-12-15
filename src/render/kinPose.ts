/**
 * Kin poses from the baked animation (pure maths, no three.js; shared by the renderer, the tests and
 * `npm run units:check`).
 *
 * The bake stores per bone, per frame row, a world turn q and a shift t (a vertex moves to q v + t). Blending two
 * such transforms by mixing q and t separately does not keep bone lengths: where the two poses differ a lot (talk and
 * listen, walk and jog) each joint is pulled off its arc by a different amount, and arms stretch or shrink like
 * noodles (step 7c measured 6-723 % of rest length). So a pose is built like a skeleton is: blend only the bones' turns,
 * then place each joint from its parent at the rest-length offset (forward kinematics). Only the root keeps a position.
 * The GPU does the same in a compute pass (kin.ts, `poseCompute`).
 */

export type Q4 = [number, number, number, number];
export type V3 = [number, number, number];

export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

export const qmul = (a: readonly number[], b: readonly number[]): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export function qrot(q: readonly number[], v: readonly number[]): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
export function qnorm(q: readonly number[]): Q4 {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export function nlerp(a: readonly number[], b: readonly number[], t: number): Q4 {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qnorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
}
export function fromTo(a: readonly number[], b: readonly number[]): Q4 {
  const la = Math.hypot(a[0], a[1], a[2]), lb = Math.hypot(b[0], b[1], b[2]);
  const ax = a[0] / la, ay = a[1] / la, az = a[2] / la, bx = b[0] / lb, by = b[1] / lb, bz = b[2] / lb;
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.9999) return [1, 0, 0, 0];
  return qnorm([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx, 1 + d]);
}
export const axisAngle = (ax: readonly number[], a: number): Q4 => [ax[0] * Math.sin(a / 2), ax[1] * Math.sin(a / 2), ax[2] * Math.sin(a / 2), Math.cos(a / 2)];

/** The baked animation as floats: rows of BONES x (q xyzw, t xyz, 0), body-major (framesPerBody rows per body). */
export interface KinAnim {
  /** Float copy of the half-float animation. */
  data: Float32Array;
  framesPerBody: number;
  /** Parent of each bone (-1 for the root); parents come first. */
  parents: readonly number[];
  /** Per body, each bone's head (joint) at rest. */
  heads: readonly (readonly (readonly number[])[])[];
}

/** Bone count. */
export const boneCount = (a: KinAnim): number => a.parents.length;

/** One bone at a (fractional) row of a body: the turn (nlerp between the two frames) and the joint's position. */
export function sampleBone(a: KinAnim, body: number, row: number, b: number): { q: Q4; p: V3 } {
  const NB = a.parents.length;
  const r0 = Math.floor(row), f = row - r0;
  const r1 = Math.min(a.framesPerBody - 1, r0 + 1);
  const o0 = ((body * a.framesPerBody + r0) * NB + b) * 8, o1 = ((body * a.framesPerBody + r1) * NB + b) * 8;
  const D = a.data;
  const q0: Q4 = [D[o0], D[o0 + 1], D[o0 + 2], D[o0 + 3]], q1: Q4 = [D[o1], D[o1 + 1], D[o1 + 2], D[o1 + 3]];
  const h = a.heads[body][b];
  const p0 = qrot(q0, h), p1 = qrot(q1, h);
  return {
    q: nlerp(q0, q1, f),
    p: [p0[0] + D[o0 + 4] + (p1[0] + D[o1 + 4] - p0[0] - D[o0 + 4]) * f, p0[1] + D[o0 + 5] + (p1[1] + D[o1 + 5] - p0[1] - D[o0 + 5]) * f, p0[2] + D[o0 + 6] + (p1[2] + D[o1 + 6] - p0[2] - D[o0 + 6]) * f],
  };
}

/**
 * The pose of a body blending row A into row B by w (0 = A): every bone's turn nlerped, the root's position lerped,
 * every other joint placed from its parent at the rest offset turned by the parent. Bone lengths are the rest lengths.
 */
export function blendPose(a: KinAnim, body: number, rowA: number, rowB: number, w: number): { rot: Q4[]; pos: V3[] } {
  const H = a.heads[body];
  const rot: Q4[] = [], pos: V3[] = [];
  for (let b = 0; b < a.parents.length; b++) {
    const A = sampleBone(a, body, rowA, b);
    const B = w > 0 ? sampleBone(a, body, rowB, b) : A;
    rot.push(w > 0 ? nlerp(A.q, B.q, w) : A.q);
    const pa = a.parents[b];
    if (pa < 0) pos.push([A.p[0] + (B.p[0] - A.p[0]) * w, A.p[1] + (B.p[1] - A.p[1]) * w, A.p[2] + (B.p[2] - A.p[2]) * w]);
    else {
      const off = qrot(rot[pa], [H[b][0] - H[pa][0], H[b][1] - H[pa][1], H[b][2] - H[pa][2]]);
      pos.push([pos[pa][0] + off[0], pos[pa][1] + off[1], pos[pa][2] + off[2]]);
    }
  }
  return { rot, pos };
}

/** Each bone's length (head to its parent's head) as a ratio to rest; the root gets 1. */
export function linkRatios(heads: readonly (readonly number[])[], parents: readonly number[], pos: readonly (readonly number[])[]): number[] {
  return parents.map((pa, b) => {
    if (pa < 0) return 1;
    const r = Math.hypot(heads[b][0] - heads[pa][0], heads[b][1] - heads[pa][1], heads[b][2] - heads[pa][2]);
    const n = Math.hypot(pos[b][0] - pos[pa][0], pos[b][1] - pos[pa][1], pos[b][2] - pos[pa][2]);
    return r > 1e-6 ? n / r : 1;
  });
}

/** Today's skinning transform (q, t = joint - q head) for a pose, as the pose texture stores it. */
export function shiftOf(q: readonly number[], head: readonly number[], joint: readonly number[]): V3 {
  const h = qrot(q, head);
  return [joint[0] - h[0], joint[1] - h[1], joint[2] - h[2]];
}

// ---------------------------------------------------------------- the close-range code layers

/** A skeleton's names and subtrees, for the layers. */
export interface Skeleton {
  parents: readonly number[];
  /** Bone index by name. */
  B: Record<string, number>;
  /** Each bone with everything below it. */
  subtree: number[][];
}
export function skeleton(bones: readonly { name: string; parent: number }[]): Skeleton {
  const children: number[][] = bones.map(() => []);
  bones.forEach((b, i) => b.parent >= 0 && children[b.parent].push(i));
  const sub = (b: number): number[] => [b, ...children[b].flatMap(sub)];
  return { parents: bones.map((b) => b.parent), B: Object.fromEntries(bones.map((b, i) => [b.name, i])), subtree: bones.map((_, i) => sub(i)) };
}

/** Turn bones rigidly about a pivot (keeps every length). */
export function turnAbout(rot: Q4[], pos: V3[], bones: readonly number[], d: Q4, pivot: readonly number[]): void {
  const pv: V3 = [pivot[0], pivot[1], pivot[2]];
  for (const b of bones) {
    rot[b] = qnorm(qmul(d, rot[b]));
    const r = qrot(d, [pos[b][0] - pv[0], pos[b][1] - pv[1], pos[b][2] - pv[2]]);
    pos[b] = [pv[0] + r[0], pv[1] + r[1], pv[2] + r[2]];
  }
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The close-range layers' inputs (all off: stoop 0, swing 1, sway 0, laugh null, lean 0, ground null). */
export interface Layers {
  /** Older people: the chest forward by this (rad), the head kept level. */
  stoop: number;
  /** Arm swing as a share of the clip's (0.85..1.15), weighted by gaitW (0 standing .. 1 walking). */
  swing: number;
  gaitW: number;
  /** A listener's slow weight shift: a roll about the feet (rad). */
  sway: number;
  /** A laugh: env 0..1 over the laugh, bob the shoulders' bounce. */
  laugh: { env: number; bob: number } | null;
  /** Lean into a turn: a roll about the feet (rad). */
  lean: number;
  /** Foot IK: the drawn ground's height under a point of the body (local metres), relative to the feet; null = off. */
  ground: ((v: V3) => number) | null;
}
export const NO_LAYERS: Layers = { stoop: 0, swing: 1, gaitW: 0, sway: 0, laugh: null, lean: 0, ground: null };

/**
 * The close-range code layers on a pose, in order: stoop, arm swing, weight shift, laugh, lean, foot IK. Every one
 * turns whole subtrees rigidly (bone lengths kept); the IK reaches at most 99 % of the leg.
 */
export function applyLayers(rot: Q4[], pos: V3[], sk: Skeleton, head: readonly (readonly number[])[], L: Layers): void {
  const { B, subtree } = sk;
  const turn = (b: number, d: Q4, pivot: readonly number[]): void => turnAbout(rot, pos, subtree[b], d, pivot);
  if (L.stoop > 0) {
    turn(B.spine03, axisAngle([1, 0, 0], L.stoop), pos[B.spine03]);
    turn(B.neck02, axisAngle([1, 0, 0], -L.stoop * 0.7), pos[B.neck02]);
  }
  // Arm swing about the shoulder, fore and aft, more or less than the clip's.
  if (L.gaitW > 0 && L.swing !== 1)
    for (const sd of ['L', 'R']) {
      const sh = B[`upperarm01.${sd}`], el = B[`lowerarm01.${sd}`];
      const d = [pos[el][0] - pos[sh][0], pos[el][1] - pos[sh][1], pos[el][2] - pos[sh][2]];
      const ang = Math.atan2(d[2], -d[1]);
      turn(sh, axisAngle([1, 0, 0], -(L.swing - 1) * ang * L.gaitW), pos[sh]);
    }
  if (L.sway) turn(B.root, axisAngle([0, 0, 1], L.sway), [0, 0, 0]);
  // A laugh: the shoulders shrug up about the clavicle joints and the head bobs (step 7c: a turn, not a shift).
  if (L.laugh) {
    const { env, bob } = L.laugh;
    for (const sd of ['L', 'R']) turn(B[`clavicle.${sd}`], axisAngle([0, 0, 1], (sd === 'L' ? 1 : -1) * 0.14 * bob), pos[B[`clavicle.${sd}`]]);
    turn(B.neck02, axisAngle([1, 0, 0], -0.12 * env + 0.05 * bob), pos[B.neck02]);
  }
  if (L.lean) turn(B.root, axisAngle([0, 0, 1], L.lean), [0, 0, 0]);
  if (!L.ground) return;
  // Foot IK on the drawn ground: each foot to the ground under it (two bones, thigh and shin), the whole body lowered
  // when one foot has to reach down a slope; feet tilted to the slope while planted.
  const groundAt = L.ground;
  const sides = ['L', 'R'].map((s) => {
    const foot = B[`foot.${s}`], toe = B[`toe.${s}`];
    const dy = Math.max(-0.45, Math.min(0.45, (groundAt(pos[foot]) + groundAt(pos[toe])) / 2));
    return { s, foot, toe, dy };
  });
  const drop = Math.min(0, ...sides.map((x) => x.dy));
  if (drop < 0) for (const p of pos) p[1] += drop;
  for (const { s, foot, toe, dy } of sides) {
    const hip = B[`upperleg01.${s}`], knee = B[`lowerleg01.${s}`];
    const H = pos[hip], K = pos[knee], A = pos[foot];
    const T: V3 = [A[0], A[1] + dy - drop, A[2]];
    const a = Math.hypot(K[0] - H[0], K[1] - H[1], K[2] - H[2]);
    const bl = Math.hypot(A[0] - K[0], A[1] - K[1], A[2] - K[2]);
    const HT: V3 = [T[0] - H[0], T[1] - H[1], T[2] - H[2]];
    const d = Math.min((a + bl) * 0.99, Math.max(Math.abs(a - bl) + 1e-4, Math.hypot(...HT)));
    const ax: V3 = [HT[0] / Math.hypot(...HT), HT[1] / Math.hypot(...HT), HT[2] / Math.hypot(...HT)];
    // Keep the knee's bend plane: the knee's offset from the hip-ankle line.
    const HK: V3 = [K[0] - H[0], K[1] - H[1], K[2] - H[2]];
    const along = HK[0] * ax[0] + HK[1] * ax[1] + HK[2] * ax[2];
    let side: V3 = [HK[0] - ax[0] * along, HK[1] - ax[1] * along, HK[2] - ax[2] * along];
    const sl = Math.hypot(...side);
    side = sl > 1e-5 ? [side[0] / sl, side[1] / sl, side[2] / sl] : [0, 0, 1];
    const cosA = (a * a + d * d - bl * bl) / (2 * a * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const Kn: V3 = [H[0] + ax[0] * a * cosA + side[0] * a * sinA, H[1] + ax[1] * a * cosA + side[1] * a * sinA, H[2] + ax[2] * a * cosA + side[2] * a * sinA];
    const footRot = rot[foot], toeRot = rot[toe];
    turnAbout(rot, pos, subtree[hip], fromTo(HK, [Kn[0] - H[0], Kn[1] - H[1], Kn[2] - H[2]]), H);
    const A2 = pos[foot];
    turnAbout(rot, pos, subtree[knee], fromTo([A2[0] - Kn[0], A2[1] - Kn[1], A2[2] - Kn[2]], [H[0] + ax[0] * d - Kn[0], H[1] + ax[1] * d - Kn[1], H[2] + ax[2] * d - Kn[2]]), Kn);
    const planted = smoothstep(0.18, 0.06, pos[foot][1] - (head[foot][1] + dy));
    const ahead: V3 = [pos[foot][0], pos[foot][1], pos[foot][2] + 0.15];
    const side2: V3 = [pos[foot][0] + 0.15, pos[foot][1], pos[foot][2]];
    const gz = (groundAt(ahead) - groundAt(pos[foot])) / 0.15, gx = (groundAt(side2) - groundAt(pos[foot])) / 0.15;
    const tilt = fromTo([0, 1, 0], [-gx * planted, 1, -gz * planted]);
    rot[foot] = qnorm(qmul(tilt, footRot));
    rot[toe] = qnorm(qmul(tilt, toeRot));
    const off = qrot(rot[foot], [head[toe][0] - head[foot][0], head[toe][1] - head[foot][1], head[toe][2] - head[foot][2]]);
    pos[toe] = [pos[foot][0] + off[0], pos[foot][1] + off[1], pos[foot][2] + off[2]];
  }
}

/** Look-at and nod: the neck takes 40 % of the turn, the head the rest (yaw, pitch and nod in radians). */
export function applyLook(rot: Q4[], pos: V3[], sk: Skeleton, yaw: number, pitch: number, nod: number): void {
  const look = qmul(axisAngle([0, 1, 0], yaw), axisAngle([1, 0, 0], -pitch + nod));
  const part = (k: number): Q4 => nlerp([0, 0, 0, 1], look, k);
  turnAbout(rot, pos, sk.subtree[sk.B.neck02], part(0.4), pos[sk.B.neck02]);
  turnAbout(rot, pos, [sk.B.head], part(0.6), pos[sk.B.head]);
}

/**
 * The pre-7c blend (q and t mixed separately), kept only so the tools can show the before/after of the noodle-arm
 * fix in the viewer (`__game.kin.setLegacyBlend`). Never used in play.
 */
export function legacyBlendPose(a: KinAnim, body: number, rowA: number, rowB: number, w: number): { rot: Q4[]; pos: V3[] } {
  const NB = a.parents.length, D = a.data, H = a.heads[body];
  const at = (row: number, b: number): { q: Q4; t: V3 } => {
    const r0 = Math.floor(row), f = row - r0, r1 = Math.min(a.framesPerBody - 1, r0 + 1);
    const o0 = ((body * a.framesPerBody + r0) * NB + b) * 8, o1 = ((body * a.framesPerBody + r1) * NB + b) * 8;
    return { q: nlerp([D[o0], D[o0 + 1], D[o0 + 2], D[o0 + 3]], [D[o1], D[o1 + 1], D[o1 + 2], D[o1 + 3]], f), t: [0, 1, 2].map((i) => D[o0 + 4 + i] + (D[o1 + 4 + i] - D[o0 + 4 + i]) * f) as V3 };
  };
  const rot: Q4[] = [], pos: V3[] = [];
  for (let b = 0; b < NB; b++) {
    const A = at(rowA, b), B = at(rowB, b);
    const q = nlerp(A.q, B.q, w);
    const h = qrot(q, H[b]);
    rot.push(q);
    pos.push([h[0] + A.t[0] + (B.t[0] - A.t[0]) * w, h[1] + A.t[1] + (B.t[1] - A.t[1]) * w, h[2] + A.t[2] + (B.t[2] - A.t[2]) * w]);
  }
  return { rot, pos };
}
