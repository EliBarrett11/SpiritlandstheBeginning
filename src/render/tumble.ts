/**
 * Step 150: ragdolls for the people (drawing only; the rules decide where a body lands and when it is up again).
 *
 * A body is 18 heavy points at the main joints, held together by links, falling under gravity onto the drawn ground.
 * Everything is measured from the pose the person had when they were hit, so the first frame of the fall is exactly the
 * pose before it, and a hand keeps its grip. Bones follow the points and hang from each other at their own lengths:
 * none ever stretches. Getting up eases every joint from how the body lies into the clip.
 *
 * Space: the person's own at the moment of the fall (x left, y up, z forward, origin at the feet, metres).
 * Poses are flat arrays of 8 floats a bone, as in the bone texture: turn from rest (x, y, z, w), joint (x, y, z), -.
 */

/** The skeleton: how each column hangs on another (-1: the pelvis), parents first in `order`. */
export interface TumbleRig {
  cols: number;
  parents: readonly number[];
  order: readonly number[];
  /** Column of each named bone. */
  at: Readonly<Record<string, number>>;
}

/** Points: the joint, the radius that touches the ground (m), how light it is (1 = a limb). */
const POINTS: readonly (readonly [string, number, number])[] = [
  ['pelvis', 0.12, 0.4], ['spine_03', 0.13, 0.4], ['neck_01', 0.08, 0.6], ['skull', 0.11, 0.8],
  ['upperarm_l', 0.08, 0.7], ['lowerarm_l', 0.05, 1], ['hand_l', 0.045, 1.1],
  ['upperarm_r', 0.08, 0.7], ['lowerarm_r', 0.05, 1], ['hand_r', 0.045, 1.1],
  ['thigh_l', 0.1, 0.5], ['calf_l', 0.065, 0.8], ['foot_l', 0.05, 1], ['ball_l', 0.035, 1.1],
  ['thigh_r', 0.1, 0.5], ['calf_r', 0.065, 0.8], ['foot_r', 0.05, 1], ['ball_r', 0.035, 1.1],
];
const N = POINTS.length;
const I = Object.fromEntries(POINTS.map(([n], i) => [n, i])) as Record<string, number>;
/** How far above the head's joint (the base of the skull) its point sits, m. */
const SKULL_M = 0.12;

/** Links that keep their length: two stiff blocks (hips, chest) and the limbs. */
const LINKS: readonly (readonly [string, string])[] = [
  ['pelvis', 'spine_03'], ['pelvis', 'thigh_l'], ['pelvis', 'thigh_r'], ['spine_03', 'thigh_l'], ['spine_03', 'thigh_r'], ['thigh_l', 'thigh_r'],
  ['spine_03', 'neck_01'], ['spine_03', 'upperarm_l'], ['spine_03', 'upperarm_r'], ['neck_01', 'upperarm_l'], ['neck_01', 'upperarm_r'], ['upperarm_l', 'upperarm_r'],
  ['neck_01', 'skull'],
  ['upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'hand_l'], ['upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'hand_r'],
  ['thigh_l', 'calf_l'], ['calf_l', 'foot_l'], ['foot_l', 'ball_l'], ['thigh_r', 'calf_r'], ['calf_r', 'foot_r'], ['foot_r', 'ball_r'],
];
/** Pairs kept at least this far apart (m): the spine, neck and joints can't fold through the body. */
const APART: readonly (readonly [string, string, number])[] = [
  ['pelvis', 'neck_01', 0.4], ['spine_03', 'skull', 0.27], ['upperarm_l', 'skull', 0.2], ['upperarm_r', 'skull', 0.2],
  // Shoulders and hips twist against each other only so far.
  ['upperarm_l', 'thigh_l', 0.36], ['upperarm_r', 'thigh_r', 0.36], ['upperarm_l', 'thigh_r', 0.42], ['upperarm_r', 'thigh_l', 0.42],
  ['upperarm_l', 'hand_l', 0.2], ['upperarm_r', 'hand_r', 0.2],
  ['thigh_l', 'foot_l', 0.36], ['thigh_r', 'foot_r', 0.36], ['calf_l', 'ball_l', 0.38], ['calf_r', 'ball_r', 0.38],
  ['calf_l', 'calf_r', 0.13], ['foot_l', 'foot_r', 0.11],
  ['hand_l', 'spine_03', 0.2], ['hand_r', 'spine_03', 0.2], ['hand_l', 'pelvis', 0.17], ['hand_r', 'pelvis', 0.17],
  ['lowerarm_l', 'spine_03', 0.17], ['lowerarm_r', 'spine_03', 0.17], ['calf_l', 'spine_03', 0.25], ['calf_r', 'spine_03', 0.25],
];
const LA = LINKS.map(([a]) => I[a]), LB = LINKS.map(([, b]) => I[b]);
const AA = APART.map(([a]) => I[a]), AB = APART.map(([, b]) => I[b]), AD = APART.map(([, , d]) => d);
const LIGHT = POINTS.map(([, , w]) => w);
const RADIUS = POINTS.map(([, r]) => r);
export const tumbleRadius = (i: number): number => RADIUS[i];

/** Seconds of one step. */
export const TUMBLE_STEP = 1 / 60;
const GRAVITY = 9.8;
/** How much of its speed along the ground a touching point keeps each step. */
const SLIDE = 0.87;
/** How much of its speed a joint keeps against the whole body's each step (muscle: limbs don't whip about). */
const LIMB = 0.985;

type A = Float64Array;

/** Ground height (m) under a point (x, z) of the body's space. */
export type TumbleGround = (x: number, z: number) => number;

export interface Tumble {
  x: A;
  px: A;
  /** Link lengths. */
  len: A;
  /** The pose it began from (8 floats a bone). */
  start: Float32Array;
  /** The points at the start, and the hips' and chest's frames then. */
  x0: A;
  low0: number[];
  up0: number[];
  /** Seconds since it began, and nearly still. */
  t: number;
  still: number;
  /** Someone killed on their feet topples: the way they go (x, z, m/s2 at the head) and how long the legs hold (s). */
  topple: { x: number; z: number; hold: number } | null;
  /** Hip to ankle at the start (left, right). */
  leg: [number, number];
  /** Step 198: how far knees and feet may part (m; nobody lands in the splits, and a robe holds the legs closer), and how far apart they began. */
  part: readonly [number, number];
  part0: readonly [number, number];
}

// ---- small vector and quaternion maths on plain arrays
type Q = number[];
const qmul = (a: ArrayLike<number>, b: ArrayLike<number>): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const conj = (q: ArrayLike<number>): Q => [-q[0], -q[1], -q[2], q[3]];
const rot = (q: ArrayLike<number>, x: number, y: number, z: number): number[] => {
  const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x);
  return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx];
};
const unit = (v: number[]): number[] => {
  // (Written out for three and four numbers: every joint of every falling body comes through here.)
  if (v.length === 3) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  const l = Math.hypot(v[0], v[1], v[2], v[3]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l, v[3] / l];
};
const slerpish = (a: ArrayLike<number>, b: ArrayLike<number>, w: number): Q => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -w : w;
  const u = 1 - w;
  return unit([a[0] * u + b[0] * s, a[1] * u + b[1] * s, a[2] * u + b[2] * s, a[3] * u + b[3] * s]);
};
/** The shortest turn taking direction a to b (unit). */
const between = (a: number[], b: number[]): Q => {
  const w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (w < 1e-4) return Math.abs(a[0]) < 0.9 ? unit([0, a[2], -a[1], 0]) : unit([-a[2], 0, a[0], 0]);
  return unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], w]);
};
const diff = (x: A, a: number, b: number): number[] => [x[b * 3] - x[a * 3], x[b * 3 + 1] - x[a * 3 + 1], x[b * 3 + 2] - x[a * 3 + 2]];
/** The turn of a block given by its side (right to left) and up directions. */
function frame(side: number[], up: number[]): Q {
  const y = unit(up);
  const d = side[0] * y[0] + side[1] * y[1] + side[2] * y[2];
  const x = unit([side[0] - y[0] * d, side[1] - y[1] * d, side[2] - y[2] * d]);
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const tr = x[0] + y[1] + z[2];
  if (tr > 0) return unit([y[2] - z[1], z[0] - x[2], x[1] - y[0], tr + 1]);
  if (x[0] > y[1] && x[0] > z[2]) return unit([1 + x[0] - y[1] - z[2], x[1] + y[0], x[2] + z[0], y[2] - z[1]]);
  if (y[1] > z[2]) return unit([x[1] + y[0], 1 + y[1] - x[0] - z[2], y[2] + z[1], z[0] - x[2]]);
  return unit([x[2] + z[0], y[2] + z[1], 1 + z[2] - x[0] - y[1], x[1] - y[0]]);
}
const lowOf = (x: A): Q => frame(diff(x, I.thigh_r, I.thigh_l), diff(x, I.pelvis, I.spine_03));
const upOf = (x: A): Q => frame(diff(x, I.upperarm_r, I.upperarm_l), diff(x, I.spine_03, I.neck_01));

/** How the bones hang together, from the clips' bones and their parents (by name). */
export function tumbleRig(bones: readonly string[], parentOf: (bone: string) => string | null): TumbleRig {
  const at = Object.fromEntries(bones.map((b, i) => [b, i]));
  const parents = bones.map((b) => {
    const p = parentOf(b);
    return p === null ? -1 : at[p];
  });
  const order: number[] = [], done = new Set<number>([-1]);
  while (order.length < bones.length) {
    const n = order.length;
    parents.forEach((p, i) => { if (!done.has(i) && done.has(p)) { done.add(i); order.push(i); } });
    if (order.length === n) throw new Error('tumble: bones without a root');
  }
  return { cols: bones.length, parents, order, at };
}

/** The pose between two clips, each between two frames, as the bone pass blends them (offsets into data, in floats). */
export function clipPose(data: Float32Array, cols: number, a0: number, a1: number, fa: number, b0: number, b1: number, fb: number, w: number, out = new Float32Array(cols * 8)): Float32Array {
  for (let c = 0; c < cols; c++) {
    const o = c * 8;
    const side = (r0: number, r1: number, f: number): Q => slerpish(data.subarray(r0 + o, r0 + o + 4), data.subarray(r1 + o, r1 + o + 4), f);
    const q = w <= 0 ? side(a0, a1, fa) : slerpish(side(a0, a1, fa), side(b0, b1, fb), w);
    for (let k = 0; k < 4; k++) out[o + k] = q[k];
    for (let k = 4; k < 7; k++) out[o + k] = (data[a0 + o + k] * (1 - fa) + data[a1 + o + k] * fa) * (1 - w) + (data[b0 + o + k] * (1 - fb) + data[b1 + o + k] * fb) * w;
  }
  return out;
}

/**
 * Starts a fall from a pose with a speed (m/s). tip: how much faster (m/s) the head goes than the hips along the same
 * way (negative: the legs are swept out). spin: a turn about the up axis (rad/s). flail: a number -1..1 for each k.
 */
export function startTumble(rig: TumbleRig, pose: Float32Array, vel: readonly number[], tip: readonly number[], spin: number, flail: (k: number) => number = () => 0, robe = false): Tumble {
  const x = new Float64Array(N * 3), px = new Float64Array(N * 3);
  POINTS.forEach(([name], i) => {
    const o = rig.at[name === 'skull' ? 'head' : name] * 8;
    const up = name === 'skull' ? rot(pose.subarray(o, o + 4), 0, SKULL_M, 0) : [0, 0, 0];
    for (let k = 0; k < 3; k++) x[i * 3 + k] = pose[o + 4 + k] + up[k];
  });
  const [hx, hy, hz] = x;
  for (let i = 0; i < N; i++) {
    const o = i * 3, up = (x[o + 1] - hy) / 0.6;
    // The hands, knees and feet are thrown about, each its own way.
    const loose = LIGHT[i] >= 0.8 ? 1.3 * LIGHT[i] : 0;
    const v = [vel[0] + loose * flail(i * 3 + 10) + tip[0] * up + spin * (x[o + 2] - hz), vel[1] + loose * flail(i * 3 + 11), vel[2] + loose * flail(i * 3 + 12) + tip[2] * up - spin * (x[o] - hx)];
    for (let k = 0; k < 3; k++) px[o + k] = x[o + k] - v[k] * TUMBLE_STEP;
  }
  const len = Float64Array.from(LINKS, (_, l) => Math.hypot(...diff(x, LA[l], LB[l])));
  return { x, px, len, start: pose.slice(), x0: x.slice(), low0: lowOf(x), up0: upOf(x), t: 0, still: 0, topple: null, leg: [Math.hypot(...diff(x, I.thigh_l, I.foot_l)), Math.hypot(...diff(x, I.thigh_r, I.foot_r))],
    part: robe ? [0.32, 0.42] : [0.52, 0.8], part0: [Math.hypot(...diff(x, I.calf_l, I.calf_r)), Math.hypot(...diff(x, I.foot_l, I.foot_r))] };
}

/**
 * One step. target: where the rules have the unit (x, z), or null; pull: how strongly the body drifts there (0..1 a
 * step, of its distance).
 */
export function stepTumble(r: Tumble, ground: TumbleGround, target: readonly [number, number] | null, pull: number): void {
  const { x, px } = r;
  r.t += TUMBLE_STEP;
  // The whole body's speed, which each limb's own speed fades towards.
  let mx = 0, my = 0, mz = 0, mass = 0, fast = 0;
  for (let i = 0; i < N; i++) {
    const o = i * 3, m = 1 / LIGHT[i];
    mx += (x[o] - px[o]) * m; my += (x[o + 1] - px[o + 1]) * m; mz += (x[o + 2] - px[o + 2]) * m;
    mass += m;
  }
  mx /= mass; my /= mass; mz /= mass;
  const dx = target ? (target[0] - x[0]) * pull : 0, dz = target ? (target[1] - x[2]) * pull : 0;
  for (let i = 0; i < N; i++) {
    const o = i * 3;
    const vx = mx + (x[o] - px[o] - mx) * LIMB, vy = my + (x[o + 1] - px[o + 1] - my) * LIMB, vz = mz + (x[o + 2] - px[o + 2] - mz) * LIMB;
    fast = Math.max(fast, Math.hypot(vx, vy, vz) / TUMBLE_STEP);
    // (The drift moves the point and where it was: it adds no speed.)
    px[o] = x[o] + dx; px[o + 1] = x[o + 1]; px[o + 2] = x[o + 2] + dz;
    x[o] += vx + dx; x[o + 1] += vy - GRAVITY * TUMBLE_STEP * TUMBLE_STEP; x[o + 2] += vz + dz;
  }
  r.still = fast < 0.3 ? r.still + TUMBLE_STEP : 0;
  // The ground under each point, read once a step.
  for (let i = 0; i < N; i++) FLOOR[i] = ground(x[i * 3], x[i * 3 + 2]) + RADIUS[i];
  hinges(r);
  // Toppling: the legs give way little by little, and the body goes over until it lies (nobody ends up sitting).
  let legs = 0;
  const T = r.topple;
  if (T) {
    legs = 0.96 - 0.5 * Math.max(0, Math.min(1, (r.t - T.hold * 0.4) / T.hold));
    const upright = r.t > 2.5 ? 0 : (x[I.neck_01 * 3 + 1] - x[1]) / 0.5;
    if (upright > 0.25) for (const i of TRUNK) {
      const k = Math.min(1, Math.max(0, (x[i * 3 + 1] - FLOOR[i]) / 0.6)) * TUMBLE_STEP * TUMBLE_STEP;
      x[i * 3] += T.x * k;
      x[i * 3 + 2] += T.z * k;
    }
  }
  // (From however wide a stride they fell in, drawn in over half a second.)
  const wide = Math.max(0, 1 - r.t / 0.5), knees = Math.max(r.part[0], r.part0[0] * wide), feet = Math.max(r.part[1], r.part0[1] * wide);
  for (let it = 0; it < 8; it++) {
    push(x, I.calf_l, I.calf_r, knees, false, true);
    push(x, I.foot_l, I.foot_r, feet, false, true);
    for (let l = 0; l < LA.length; l++) push(x, LA[l], LB[l], r.len[l], false);
    for (let l = 0; l < AA.length; l++) push(x, AA[l], AB[l], AD[l], true);
    if (legs > 0.47) {
      push(x, I.thigh_l, I.foot_l, r.leg[0] * legs, true);
      push(x, I.thigh_r, I.foot_r, r.leg[1] * legs, true);
    }
    for (let i = 0; i < N; i++) if (x[i * 3 + 1] < FLOOR[i]) x[i * 3 + 1] = FLOOR[i];
  }
  // Touching the ground: it slides on a little, and hardly bounces.
  for (let i = 0; i < N; i++) {
    const o = i * 3;
    if (x[o + 1] > FLOOR[i] + 0.004) continue;
    px[o] = x[o] - (x[o] - px[o]) * SLIDE;
    px[o + 2] = x[o + 2] - (x[o + 2] - px[o + 2]) * SLIDE;
    const vy = x[o + 1] - px[o + 1];
    px[o + 1] = x[o + 1] - (vy > 0 ? Math.min(vy, 0.5 * TUMBLE_STEP) : vy * 0.2);
  }
}
const FLOOR = new Float64Array(N);
const TRUNK = [I.neck_01, I.skull, I.upperarm_l, I.upperarm_r, I.spine_03];

/** Moves two points to their distance (min: only when closer; max: only when further), the lighter one more. */
function push(x: A, a: number, b: number, d: number, min: boolean, max = false): void {
  const i = a * 3, j = b * 3;
  const dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2];
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  if ((min && l >= d) || (max && l <= d)) return;
  const k = (l - d) / (l * (LIGHT[a] + LIGHT[b])), ka = k * LIGHT[a], kb = k * LIGHT[b];
  x[i] += dx * ka; x[i + 1] += dy * ka; x[i + 2] += dz * ka;
  x[j] -= dx * kb; x[j + 1] -= dy * kb; x[j + 2] -= dz * kb;
}

const HINGES: readonly (readonly [string, string, string, number])[] = [
  ['thigh_l', 'calf_l', 'foot_l', 1], ['thigh_r', 'calf_r', 'foot_r', 1], ['upperarm_l', 'lowerarm_l', 'hand_l', -1], ['upperarm_r', 'lowerarm_r', 'hand_r', -1],
];
/** Knees bend only forwards and elbows only backwards: a joint on the wrong side of its limb is put back. */
function hinges(r: Tumble): void {
  const x = r.x;
  const low = lowOf(x), up = upOf(x);
  for (const [a, b, c, way] of HINGES) {
    const i = I[a], j = I[b], k = I[c];
    const body = way > 0 ? low : up;
    const upper = unit(diff(x, i, j));
    // The way the joint should point: the body's front (knee) or back (elbow), carried round with the upper bone.
    const down = rot(body, 0, -1, 0), front = rot(body, 0, 0, way);
    const t = between(down, upper), f = rot(t, front[0], front[1], front[2]);
    const line = diff(x, i, k), off = diff(x, i, j);
    const L2 = line[0] ** 2 + line[1] ** 2 + line[2] ** 2 || 1e-6;
    const s = (off[0] * line[0] + off[1] * line[1] + off[2] * line[2]) / L2;
    const d = (off[0] - line[0] * s) * f[0] + (off[1] - line[1] * s) * f[1] + (off[2] - line[2] * s) * f[2];
    if (d >= 0.005) continue;
    const m = (0.005 - d) * 0.5;
    for (let q = 0; q < 3; q++) {
      x[j * 3 + q] += f[q] * m;
      x[i * 3 + q] -= f[q] * m * 0.3;
      x[k * 3 + q] -= f[q] * m * 0.7;
    }
  }
}

/** Which points turn each bone: the block or limb it belongs to. */
const LIMBS: readonly (readonly [string, string, string, string])[] = ['l', 'r'].flatMap((s) => [
  ['upperarm_' + s, 'up', 'upperarm_' + s, 'lowerarm_' + s] as const,
  ['lowerarm_' + s, 'upperarm_' + s, 'lowerarm_' + s, 'hand_' + s] as const,
  ['thigh_' + s, 'low', 'thigh_' + s, 'calf_' + s] as const,
  ['calf_' + s, 'thigh_' + s, 'calf_' + s, 'foot_' + s] as const,
  ['foot_' + s, 'calf_' + s, 'foot_' + s, 'ball_' + s] as const,
]);

/** The pose the points show: each bone turned from how it was at the start, hung on its parent at its own length. */
export function tumblePose(r: Tumble, rig: TumbleRig, out: Float32Array): Float32Array {
  const { x, x0, start } = r;
  const low = qmul(lowOf(x), conj(r.low0)), up = qmul(upOf(x), conj(r.up0));
  const turn: Record<string, Q> = { low, up };
  const follow = (ref: Q, a: number, b: number): Q => {
    const d = unit(diff(x0, a, b));
    return unit(qmul(between(rot(ref, d[0], d[1], d[2]), unit(diff(x, a, b))), ref));
  };
  for (const [bone, parent, a, b] of LIMBS) turn[bone] = follow(turn[parent], I[a], I[b]);
  const head = follow(up, I.neck_01, I.skull);
  const own: (Q | undefined)[] = [];
  const set = (b: string, q: Q): void => { if (rig.at[b] !== undefined) own[rig.at[b]] = q; };
  for (const k in turn) if (k !== 'low' && k !== 'up') set(k, turn[k]);
  set('pelvis', low);
  set('spine_01', slerpish(low, up, 0.25));
  set('spine_02', slerpish(low, up, 0.6));
  set('spine_03', up);
  set('neck_01', slerpish(up, head, 0.5));
  set('neck_02', slerpish(up, head, 0.8));
  set('head', head);
  for (const c of rig.order) {
    const o = c * 8, p = rig.parents[c];
    // A bone with no points of its own (a finger, a collar bone) moves as one with its parent.
    const q = own[c] ?? own[p]!;
    own[c] = q;
    const w = unit(qmul(q, start.subarray(o, o + 4)));
    for (let k = 0; k < 4; k++) out[o + k] = w[k];
    if (p < 0) for (let k = 0; k < 3; k++) out[o + 4 + k] = x[I.pelvis * 3 + k];
    else {
      const e = p * 8, v = rot(own[p]!, start[o + 4] - start[e + 4], start[o + 5] - start[e + 5], start[o + 6] - start[e + 6]);
      for (let k = 0; k < 3; k++) out[o + 4 + k] = out[e + 4 + k] + v[k];
    }
    out[o + 7] = 0;
  }
  return out;
}

/** The same pose seen from another frame: turned by q, then moved by d. */
export function movePose(pose: Float32Array, q: ArrayLike<number>, d: readonly number[], scale: number, out: Float32Array): Float32Array {
  for (let o = 0; o < pose.length; o += 8) {
    const w = qmul(q, pose.subarray(o, o + 4)), v = rot(q, pose[o + 4], pose[o + 5], pose[o + 6]);
    for (let k = 0; k < 4; k++) out[o + k] = w[k];
    for (let k = 0; k < 3; k++) out[o + 4 + k] = v[k] + d[k] / scale;
    out[o + 7] = 0;
  }
  return out;
}

/**
 * Getting up: from how the body lies (a) into a clip's pose (b), joint by joint (each against its parent), the hips
 * leading. Nothing goes under the ground (y 0) on the way.
 */
export function risePose(rig: TumbleRig, a: Float32Array, b: Float32Array, w: number, out: Float32Array): Float32Array {
  if (w >= 1) {
    out.set(b);
    return out;
  }
  let lowest = 0;
  for (const c of rig.order) {
    const o = c * 8, p = rig.parents[c], e = p * 8;
    let q: Q;
    if (p < 0) {
      q = slerpish(a.subarray(o, o + 4), b.subarray(o, o + 4), w);
      for (let k = 4; k < 7; k++) out[o + k] = a[o + k] * (1 - w) + b[o + k] * w;
    } else {
      const la = qmul(conj(a.subarray(e, e + 4)), a.subarray(o, o + 4)), lb = qmul(conj(b.subarray(e, e + 4)), b.subarray(o, o + 4));
      const pq = out.subarray(e, e + 4);
      q = unit(qmul(pq, slerpish(la, lb, w)));
      const t = conj(b.subarray(e, e + 4)), hang = rot(t, b[o + 4] - b[e + 4], b[o + 5] - b[e + 5], b[o + 6] - b[e + 6]);
      const v = rot(pq, hang[0], hang[1], hang[2]);
      for (let k = 0; k < 3; k++) out[o + 4 + k] = out[e + 4 + k] + v[k];
    }
    for (let k = 0; k < 4; k++) out[o + k] = q[k];
    out[o + 7] = 0;
    lowest = Math.min(lowest, out[o + 5] - Math.min(0.02, b[o + 5]));
  }
  if (lowest < 0) for (let o = 5; o < out.length; o += 8) out[o] -= lowest;
  return out;
}

/** Where the body ends up pointing: the yaw (rad, about up, 0 = forward) from hips to head. */
export function tumbleYaw(r: Tumble): number {
  const d = diff(r.x, I.pelvis, I.neck_01);
  return Math.atan2(d[0], d[2]);
}
export const tumblePoints = (r: Tumble): A => r.x;
/** The upward speed (m/s) that brings the hips (h m up) to the ground after t seconds. */
export const upFor = (t: number, h = 0.85): number => (GRAVITY * t) / 2 - h / t;
/** Step 198: struck where they lie: the trunk is knocked that way (m/s, the body's space), the limbs after it. */
export function nudgeTumble(r: Tumble, v: readonly number[]): void {
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) r.px[i * 3 + k] -= v[k] * (LIGHT[i] < 0.7 ? 1 : 0.35) * TUMBLE_STEP;
  r.still = 0;
}
