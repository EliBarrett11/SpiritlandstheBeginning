/**
 * Step 188: one person's fall, from the blow until they stand again (drawing only; tumble.ts has the body's physics).
 * Everyone falls this way, the Spiritcaller too.
 *
 * The rules decide where a body lands, the same for every player online. The fall is led there from its first moment
 * (where()), so it comes to rest on that very spot and the person gets up from there: nobody slides back to their feet.
 */
import * as THREE from 'three/webgpu';
import { ALIVE, DOWN, FLYING } from '../sim/units';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { clipSeconds, frameAt } from './peopleClips';
import type { PeopleAssets, Sex } from './people';
import { clipPose, movePose, risePose, startTumble, stepTumble, tumblePose, upFor, TUMBLE_STEP, type Tumble } from './tumble';

const R = PLANET_RADIUS_M;
/** Seconds a knocked-over person takes to get up, and how long of it goes on after the rules have them standing. */
export const RISE_S = 1.1;
export const RISE_OVER_S = 0.25;
/** The get-up's clip and where in it they are crouched, about to stand (s). */
const RISE_CLIP = 'knocked-down';
const RISE_FROM_S = 0.93;
/** How strongly the body is led along its way (of its distance, a step). */
const LEAD = 0.15;
/** Steps in one frame at most (a long frame falls a little slower). */
const MAX_STEPS = 5;

export type FallWhy = 'thrown' | 'dies' | 'shaken';
export interface Fall {
  t: Tumble;
  /** The frame it began in: the person's turn and feet. */
  q: THREE.Quaternion;
  feet: THREE.Vector3;
  /** The hips' way along the ground in that frame (m, x and z): from where they were to where the rules land them, and the seconds of the flight. */
  at: [number, number];
  to: [number, number];
  flyS: number;
  led: boolean;
  acc: number;
  /** Getting up, but not this frame's turn: drawn as last frame. */
  held: boolean;
  riseT: number;
  /** The body as it lies (in the frame it began in), and whether it moved since that was worked out. */
  lying: Float32Array;
  moved: boolean;
  /** The pose drawn last (in the frame it was drawn in), and that frame: a body at rest is not worked out again. */
  pose: Float32Array;
  drawnQ: THREE.Quaternion;
  drawnFeet: THREE.Vector3;
}

/** What starts a fall. */
export interface FallStart {
  why: FallWhy;
  /** The pose they are in (their own frame), the frame's turn and feet, their size. */
  pose: Float32Array;
  q: THREE.Quaternion;
  feet: THREE.Vector3;
  scale: number;
  /** The throw: where to (a direction from the planet's middle), its seconds, and whether a spell flung them high. */
  land: THREE.Vector3;
  flyS: number;
  wind: boolean;
  /** Killed where they stand: onto the front, and how fast they were going. */
  front: boolean;
  speed: number;
  /** Step 258: which way the last blow drove them (world, about 1 long; longer: harder). Left out: by `front` alone. */
  blow?: THREE.Vector3 | null;
  /** How far over the ground they are thrown from (a tower, a balloon), m. */
  high: number;
  /** Step 207: in a long robe, which holds the legs together. */
  robe?: boolean;
  /** -1..1 for each k. */
  rnd: (k: number) => number;
}

/**
 * Step 257: whether someone who has just died must be thrown down afresh. On their feet: yes. Lying or in the air: they
 * stay as they fall. But killed while getting up (about one in ten in a battle), the get-up went on to its end and the
 * dead stood there until they faded.
 */
export const fallsAgain = (was: number, f: { readonly riseT: number } | null): boolean => was === ALIVE || (was !== FLYING && !f) || (!!f && f.riseT > 0);

/** Step 258: which way a blow from someone at `from` drives one at `dir` (directions from the planet's middle), this hard; null: nobody struck. */
export function drivenBy(from: THREE.Vector3 | undefined, dir: THREE.Vector3, hard: number): THREE.Vector3 | null {
  if (!from) return null;
  const away = dir.clone().sub(from);
  away.addScaledVector(dir, -away.dot(dir));
  return away.lengthSq() < 1e-14 ? null : away.setLength(hard);
}

/** How far along its way (0..1) a thrown body is at time t of a flight of T: in the air for three quarters of it, then sliding out. */
export function where(t: number, T: number): number {
  const s = T > 0 ? t / T : 2;
  if (s <= 0.75) return s;
  const x = Math.min(0.5, s - 0.75);
  return 0.75 + x - x * x;
}

const qi = new THREE.Quaternion(), v3 = new THREE.Vector3();

export function startFall(a: PeopleAssets, sex: Sex, s: FallStart): Fall {
  const S = a.sexes[sex], r = s.rnd;
  qi.copy(s.q).invert();
  let vel: number[], tip: number[], spin: number, topple: Tumble['topple'] = null;
  let to: [number, number] = [0, 0], T = 0;
  if (s.why === 'thrown') {
    T = s.flyS || 0.7;
    v3.copy(s.land).multiplyScalar(R).sub(s.feet).divideScalar(s.scale).applyQuaternion(qi);
    to = [v3.x, v3.z];
    const far = Math.hypot(v3.x, v3.z), speed = far / T;
    const dx = far > 1e-3 ? v3.x / far : 0, dz = far > 1e-3 ? v3.z / far : -1;
    // Hit at the chest (the legs trail), or now and then low (the legs are swept from under them; never the Shaman's: she goes over backwards).
    const over = s.wind ? 6 * (r(1) > 0 ? 1 : -1) : (s.scale > 1.4 ? 0.95 : r(1) > -0.6 ? 1 : -0.7) * (1.6 + 0.35 * speed + 0.5 * r(2));
    // Down again after three quarters of the throw, then sliding the rest.
    const air = T * (s.wind ? 0.95 : 0.75), up = upFor(air, 0.85 + s.high / s.scale);
    vel = [v3.x / T, s.high > 1 ? Math.max(-14, up) : Math.max(1.3, up), v3.z / T];
    tip = [dx * over, 0, dz * over];
    spin = (s.wind ? 5 : 2.2) * r(3);
  } else if (s.why === 'shaken') {
    const w = r(1) * Math.PI;
    vel = [Math.sin(w) * 0.6, 0.8, Math.cos(w) * 0.6];
    tip = [Math.sin(w) * 1.4, 0, Math.cos(w) * 1.4];
    spin = 1.5 * r(3);
  } else {
    // Killed where they stand: away from the blow, keeping some of the speed they had.
    const hit = s.blow ? v3.copy(s.blow).applyQuaternion(qi) : null, hard = hit ? Math.min(2, Math.hypot(hit.x, hit.z)) : 0;
    const w = hard > 0.2 ? Math.atan2(hit!.x, hit!.z) + r(1) * 0.25 : (s.front ? 0 : Math.PI) + r(1) * 0.6, k = hard > 0.2 ? 1.5 * hard : s.front ? 0.5 : 0.9;
    vel = [Math.sin(w) * k, hard > 0.2 ? 0.35 + 0.6 * hard : 0.3, Math.cos(w) * k + Math.min(3, s.speed) * (hard > 0.2 ? 0.35 : 0.7)];
    tip = [Math.sin(w) * (1.1 + 0.4 * r(2)), 0, Math.cos(w) * (1.1 + 0.4 * r(2))];
    spin = 1.6 * r(3);
    topple = { x: Math.sin(w) * 4, z: Math.cos(w) * 4, hold: 1 + 0.5 * r(4) };
  }
  const t = startTumble(S.rig, s.pose, vel, tip, spin, r, s.robe);
  t.topple = topple;
  return {
    t, q: s.q.clone(), feet: s.feet.clone(), at: [t.x[0], t.x[2]], to, flyS: T, led: s.why !== 'dies', acc: 0, held: false, riseT: 0,
    lying: new Float32Array(S.cols * 8), moved: true, pose: Float32Array.from(s.pose), drawnQ: new THREE.Quaternion(), drawnFeet: new THREE.Vector3(),
  };
}

/**
 * One frame of a fall. feet: where the rules have them now; left: seconds they still lie there. ground: the drawn
 * ground's height over a direction (m). fine: the ground under every joint (near the camera), else one slope for the
 * whole body. wait: not this frame (in a crowd they take turns; the time is saved up). False: they stand again, the fall is over.
 */
export function stepFall(f: Fall, dt: number, state: number, left: number, speed: number, feet: THREE.Vector3, scale: number, ground: (x: number, y: number, z: number) => number, fine: boolean, wait = false): boolean {
  const t = f.t;
  // Getting up: begun so as to end RISE_OVER_S after the rules have them on their feet; walking off cuts it short.
  if (f.riseT > 0 || state === ALIVE || (state === DOWN && left <= RISE_S - RISE_OVER_S)) f.riseT += dt;
  if (state === ALIVE && (f.riseT >= RISE_S || (speed > 0.6 && f.riseT > RISE_S - 0.13))) return false;
  f.held = wait && f.riseT > dt;
  if (f.riseT > 0 || (state !== FLYING && t.still >= 0.5)) return true;
  f.acc = Math.min(f.acc + dt, MAX_STEPS * TUMBLE_STEP);
  if (wait || f.acc < TUMBLE_STEP) return true;
  qi.copy(f.q).invert();
  const height = (x: number, z: number): number => {
    v3.set(x * scale, 0, z * scale).applyQuaternion(f.q).add(f.feet).normalize();
    const h = ground(v3.x, v3.y, v3.z);
    return v3.multiplyScalar(R + h).sub(f.feet).applyQuaternion(qi).y / scale;
  };
  // Once they are down, the rules' own place for them (the same spot, unless a wall or a bank stopped them short).
  if (state === DOWN && t.t > f.flyS + 0.25) {
    v3.copy(feet).sub(f.feet).applyQuaternion(qi).divideScalar(scale);
    f.to[0] = v3.x;
    f.to[1] = v3.z;
  }
  let under = height;
  if (!fine) {
    const x0 = t.x[0], z0 = t.x[2], h0 = height(x0, z0), sx = (height(x0 + 0.5, z0) - h0) * 2, sz = (height(x0, z0 + 0.5) - h0) * 2;
    under = (x, z) => h0 + (x - x0) * sx + (z - z0) * sz;
  }
  while (f.acc >= TUMBLE_STEP) {
    f.acc -= TUMBLE_STEP;
    const k = where(t.t + TUMBLE_STEP, f.flyS);
    AIM[0] = f.at[0] + (f.to[0] - f.at[0]) * k;
    AIM[1] = f.at[1] + (f.to[1] - f.at[1]) * k;
    stepTumble(t, under, f.led ? AIM : null, LEAD);
  }
  f.moved = true;
  return true;
}
const AIM: [number, number] = [0, 0];

/** The pose to draw in the person's own frame (q, feet) this frame, eased into the get-up. */
export function drawFall(f: Fall, a: PeopleAssets, sex: Sex, q: THREE.Quaternion, feet: THREE.Vector3, scale: number, guard = ''): Float32Array {
  if (f.held) return f.pose;
  if (!f.moved && f.riseT <= 0 && q.equals(f.drawnQ) && feet.equals(f.drawnFeet)) return f.pose;
  f.drawnQ.copy(q);
  f.drawnFeet.copy(feet);
  const S = a.sexes[sex], n = S.cols * 8, data = a.boneTex.image.data as Float32Array, base = a.rowBase[sex];
  if (f.moved) tumblePose(f.t, S.rig, f.lying);
  f.moved = false;
  const lying = f.lying;
  const D = qi.copy(q).invert(), off = v3.copy(f.feet).sub(feet).applyQuaternion(D);
  D.multiply(f.q);
  const turn = [D.x, D.y, D.z, D.w], move = [off.x, off.y, off.z];
  if (f.riseT <= 0) return movePose(lying, turn, move, scale, f.pose);
  const now = movePose(lying, turn, move, scale, B.subarray(0, n));
  const C = S.file.clips[RISE_CLIP];
  const [f0, f1, k] = frameAt(C, RISE_FROM_S + Math.max(0, f.riseT - (RISE_S - (clipSeconds(C) - RISE_FROM_S))), true);
  const row = (i: number): number => (base + S.start[RISE_CLIP] + i) * n;
  const up = clipPose(data, S.cols, row(f0), row(f1), k, row(f0), row(f1), k, 0, A.subarray(0, n));
  // The clip has rolled away from where it began: back over the person's own feet.
  const hips = S.rig.at.pelvis * 8, end = row(C.frames - 1) + hips, stand = (base + S.start.idle) * n + hips;
  const dx = data[stand + 4] - data[end + 4], dz = data[stand + 6] - data[end + 6];
  for (let o = 0; o < n; o += 8) {
    up[o + 4] += dx;
    up[o + 6] += dz;
  }
  // Step 207: in a fight they come up into their guard, not to a stand with the arms hanging.
  let to = up;
  const gw = Math.min(1, Math.max(0, f.riseT / RISE_S - 0.62) / 0.36);
  if (gw > 0 && guard && S.start[guard] !== undefined) {
    const g = (base + S.start[guard]) * n;
    to = risePose(S.rig, up, clipPose(data, S.cols, g, g, 0, g, g, 0, 0, G.subarray(0, n)), gw * gw * (3 - 2 * gw), H.subarray(0, n));
  }
  const w = Math.min(1, Math.max(0, f.riseT / (RISE_S * 0.75)));
  return risePose(S.rig, now, to, w * w * (3 - 2 * w), f.pose);
}
const A = new Float32Array(64 * 8), B = new Float32Array(64 * 8), G = new Float32Array(64 * 8), H = new Float32Array(64 * 8);

/** The pose between two clips as last drawn, or standing (nobody drew them last frame). */
export function poseOf(a: PeopleAssets, sex: Sex, L: { a: string; at: number; ah: boolean; b: string; bt: number; bh: boolean; w: number } | null): Float32Array {
  const S = a.sexes[sex], n = S.cols * 8, base = a.rowBase[sex], data = a.boneTex.image.data as Float32Array;
  const l = L ?? { a: 'idle', at: 0, ah: false, b: 'idle', bt: 0, bh: false, w: 0 };
  const row = (c: string, k: number): number => (base + S.start[c] + k) * n;
  const x = frameAt(S.file.clips[l.a], l.at, l.ah), y = frameAt(S.file.clips[l.b], l.bt, l.bh);
  return clipPose(data, S.cols, row(l.a, x[0]), row(l.a, x[1]), x[2], row(l.b, y[0]), row(l.b, y[1]), y[2], l.w);
}
