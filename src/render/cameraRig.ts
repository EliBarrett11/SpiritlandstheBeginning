import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { surfaceHeight as defaultGroundHeight, PLANET_RADIUS, type GroundHeightFn } from './planet';

/**
 * The game camera's maths, with no DOM so it can be unit tested.
 *
 * The rig is a tangent frame on the planet stored as one quaternion:
 *   local +Y = surface up at the focus point (the point at the centre of the screen),
 *   local -Z = heading (the way the camera faces across the land), local +X = right.
 * Moving, turning and grabbing are rotations of that frame about the planet centre,
 * so there is no latitude/longitude, no pole flip and no "north" drift.
 */

/** Vertical field of view: 35 deg "cinematic close-up" (step 1b). */
export const FOV_DEG = 35;
/** Closest zoom: eye height above the ground at the focus, metres. */
export const MIN_ALTITUDE = 10;
/** Farthest zoom: the whole planet fills this fraction of the screen height. */
export const PLANET_FILL = 0.85;
/**
 * Tilt from straight down at the closest zoom, degrees. 62 on the 200 m planet: the horizon dips about 18 deg
 * from 10 m up, so the 67 used on the 700 m planet showed 20% sky; 62 gives about 8.5% (7.9% before) and a Kin
 * about 1/8.4 of the screen height.
 */
export const CLOSE_TILT_DEG = 62;
/** The close-up flattening has eased down to this tilt by KNEE_ALTITUDE. */
export const KNEE_TILT_DEG = 50;
export const KNEE_ALTITUDE = 60;
/** The view never goes above this, degrees from straight down (curve + right-drag offset). */
export const MAX_TILT_DEG = 70;
/** Right-drag may push the tilt this far either side of the curve, degrees. */
export const TILT_OFFSET_MAX_DEG = 10;
/** The eye never gets closer to the ground than this, metres. */
export const MIN_CLEARANCE = 3;

/** Farthest altitude: planet silhouette (half-angle asin(R/D)) fills PLANET_FILL of the vertical FOV. */
export const MAX_ALTITUDE = (() => {
  const half = MathUtils.degToRad(FOV_DEG / 2);
  const alpha = Math.atan(PLANET_FILL * Math.tan(half));
  return PLANET_RADIUS / Math.sin(alpha) - PLANET_RADIUS;
})();

/** How far past the horizon a 60 m peak still shows, plus a margin (metres). */
const PEAK_REACH = Math.sqrt((PLANET_RADIUS + 60) ** 2 - PLANET_RADIUS ** 2) + 10;

const LOG_MIN = Math.log(MIN_ALTITUDE);
const LOG_MAX = Math.log(MAX_ALTITUDE);

export function clampAltitude(alt: number): number {
  return MathUtils.clamp(alt, MIN_ALTITUDE, MAX_ALTITUDE);
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Tilt from straight down (degrees) for an altitude. One smooth, monotonic curve in log-altitude:
 *  - closest (10 m): CLOSE_TILT_DEG, the cinematic close-up with a sliver of horizon,
 *  - eases down to KNEE_TILT_DEG by KNEE_ALTITUDE (60 m),
 *  - then turns smoothly to 0 (looking at the planet centre) at the farthest zoom.
 * Both pieces are smoothsteps with zero slope at their ends, so the joins have no kinks.
 */
export function tiltForAltitude(alt: number): number {
  const u = (Math.log(clampAltitude(alt)) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  const uKnee = (Math.log(KNEE_ALTITUDE) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  const closeUp = (CLOSE_TILT_DEG - KNEE_TILT_DEG) * (1 - smoothstep(0, uKnee, u));
  const turn = KNEE_TILT_DEG * (1 - smoothstep(uKnee, 1, u));
  return closeUp + turn;
}

/**
 * Exact critically damped spring step for one scalar, frame-rate independent.
 * x = current - target, v = velocity. Returns the new [x, v].
 */
export function dampStep(x: number, v: number, omega: number, dt: number): [number, number] {
  const e = Math.exp(-omega * dt);
  const t = (v + omega * x) * dt;
  return [(x + t) * e, (v - omega * t) * e];
}

const OMEGA_MOVE = 12; // 1/s: frame easing (move, turn); ~0.25 s to settle
const OMEGA_FLY = 3.5; // 1/s: Home flights, slower so the trip reads
const OMEGA_ZOOM = 10;
const OMEGA_TILT = 10;

const Y = new Vector3(0, 1, 0);
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _q1 = new Quaternion();
const _q2 = new Quaternion();
const _m = new Matrix4();

export interface Anchor {
  /** Screen point, normalised device coords (-1..1, y up). */
  ndcX: number;
  ndcY: number;
  /** World ground point that must stay under it. */
  point: Vector3;
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  readonly groundHeight: GroundHeightFn;

  // Target state (input writes here) and current state (eases towards target).
  readonly target = { q: new Quaternion(), logAlt: Math.log(120), tiltOffset: 0 };
  readonly current = { q: new Quaternion(), logAlt: Math.log(120), tiltOffset: 0 };
  private readonly rotVel = new Vector3(); // rotation-vector velocity, rad/s (world)
  private altVel = 0;
  private tiltVel = 0;
  private flying = false;

  /** While set, the ground point stays under the screen point (grab-drag, zoom-to-cursor). */
  anchor: Anchor | null = null;

  // Derived each pose(): read-only for callers.
  readonly eye = new Vector3();
  readonly focus = new Vector3();
  readonly up = new Vector3();
  readonly forward = new Vector3();
  readonly right = new Vector3();
  tiltDeg = 0;

  /** What the eye keeps MIN_CLEARANCE above: the ground plus tree crowns (defaults to the ground alone in tests). */
  readonly clearanceHeight: GroundHeightFn;

  constructor(aspect = 16 / 9, ground: GroundHeightFn = defaultGroundHeight, clearance: GroundHeightFn | null = null) {
    this.groundHeight = ground;
    this.clearanceHeight = clearance ?? ground;
    this.camera = new PerspectiveCamera(FOV_DEG, aspect, 1, 10000);
    this.pose();
  }

  get altitude(): number {
    return Math.exp(this.current.logAlt);
  }
  get targetAltitude(): number {
    return Math.exp(this.target.logAlt);
  }

  // ---------------------------------------------------------------- input (writes target)

  /** Multiply the target altitude by exp(steps). Non-finite input is ignored. */
  zoomBy(steps: number): void {
    if (!Number.isFinite(steps)) return;
    this.setTargetAltitude(Math.exp(this.target.logAlt + steps));
    this.target.tiltOffset = 0; // tilt eases back to the curve when you zoom
  }

  setTargetAltitude(alt: number): void {
    if (!Number.isFinite(alt)) return;
    this.target.logAlt = Math.log(clampAltitude(alt));
  }

  /** Turn around the focus (positive = turn left, counter-clockwise seen from above). */
  rotateBy(rad: number): void {
    if (!Number.isFinite(rad)) return;
    this.flying = false;
    this.target.q.multiply(_q1.setFromAxisAngle(Y, rad)).normalize();
  }

  tiltBy(deg: number): void {
    if (!Number.isFinite(deg)) return;
    this.target.tiltOffset = MathUtils.clamp(this.target.tiltOffset + deg, -TILT_OFFSET_MAX_DEG, TILT_OFFSET_MAX_DEG);
  }

  /** Move across the land by metres along the heading (forward) and to the right. */
  moveBy(rightM: number, forwardM: number): void {
    if (!Number.isFinite(rightM) || !Number.isFinite(forwardM)) return;
    const dist = Math.hypot(rightM, forwardM);
    if (dist === 0) return;
    this.flying = false;
    const r = PLANET_RADIUS + this.groundHeight(_v3.copy(Y).applyQuaternion(this.target.q));
    // Local move direction m = (right, 0, -forward); axis = Y x m rotates up towards m.
    const axis = _v1.set(-forwardM, 0, -rightM).normalize();
    this.target.q.multiply(_q1.setFromAxisAngle(axis, dist / r)).normalize();
  }

  /** Ground distance across the screen height at the focus: movement speed scales with this. */
  screenGroundSpan(): number {
    const d = this.altitude / Math.cos(MathUtils.degToRad(this.tiltDeg));
    return 2 * d * Math.tan(MathUtils.degToRad(FOV_DEG / 2));
  }

  /** Step 102: how many flights were asked for (a flight ends the camera's following). */
  flights = 0;

  /** Step 102: keeps the focus on something that moves: like a flight, but the tilt and the zoom stay yours. */
  track(dir: Vector3): void {
    const up = _v1.copy(Y).applyQuaternion(this.target.q);
    _q1.setFromUnitVectors(up, _v2.copy(dir).normalize());
    this.target.q.premultiply(_q1).normalize();
  }

  /** Fly smoothly so the focus ends at dir (heading carried along, no spin). */
  flyTo(dir: Vector3, altitude?: number): void {
    this.flights++;
    const up = _v1.copy(Y).applyQuaternion(this.target.q);
    _q1.setFromUnitVectors(up, _v2.copy(dir).normalize());
    this.target.q.premultiply(_q1).normalize();
    if (altitude !== undefined) this.setTargetAltitude(altitude);
    this.target.tiltOffset = 0;
    this.flying = true;
    this.anchor = null;
  }

  /** Jump (no easing) to a view: focus direction, altitude, heading in degrees clockwise from north. */
  setView(dir: Vector3, altitude: number, headingDeg = 0): void {
    const up = _v1.copy(dir).normalize();
    // North = world +Y projected onto the tangent plane (world +Z at the poles). Only used here, once.
    const ref = Math.abs(up.y) > 0.999 ? _v2.set(0, 0, -Math.sign(up.y)) : _v2.set(0, 1, 0);
    const north = ref.addScaledVector(up, -ref.dot(up)).normalize();
    const fwd = _v3.copy(north).applyAxisAngle(up, -MathUtils.degToRad(headingDeg)).normalize();
    const right = new Vector3().crossVectors(fwd, up).normalize();
    const back = fwd.clone().negate();
    this.target.q.setFromRotationMatrix(_m.makeBasis(right, up, back)).normalize();
    this.setTargetAltitude(altitude);
    this.target.tiltOffset = 0;
    this.snap();
  }

  /** Make current equal target with no velocity. */
  snap(): void {
    this.current.q.copy(this.target.q);
    this.current.logAlt = this.target.logAlt;
    this.current.tiltOffset = this.target.tiltOffset;
    this.rotVel.set(0, 0, 0);
    this.altVel = 0;
    this.tiltVel = 0;
    this.flying = false;
    this.pose();
  }

  /** True while still easing. */
  get moving(): boolean {
    return (
      this.rotVel.lengthSq() > 1e-10 ||
      Math.abs(this.altVel) > 1e-5 ||
      Math.abs(this.current.logAlt - this.target.logAlt) > 1e-5 ||
      Math.abs(this.current.tiltOffset - this.target.tiltOffset) > 1e-4 ||
      this.current.q.angleTo(this.target.q) > 1e-6
    );
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number): void {
    if (!(dt > 0)) {
      this.pose();
      this.applyAnchor();
      return;
    }
    dt = Math.min(dt, 0.1);

    // Orientation: x = rotation vector of current * target^-1 (world), eased to zero.
    const dq = _q1.copy(this.current.q).multiply(_q2.copy(this.target.q).invert());
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const w = Math.min(1, dq.w);
    const angle = 2 * Math.acos(w);
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    const x = s > 1e-9 ? _v1.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(angle) : _v1.set(0, 0, 0);
    if (this.flying && angle < 1e-3) this.flying = false;
    const omega = this.flying ? OMEGA_FLY : OMEGA_MOVE;
    const v = this.rotVel;
    const nx = dampStep(x.x, v.x, omega, dt);
    const ny = dampStep(x.y, v.y, omega, dt);
    const nz = dampStep(x.z, v.z, omega, dt);
    v.set(nx[1], ny[1], nz[1]);
    x.set(nx[0], ny[0], nz[0]);
    const xl = x.length();
    if (xl > 1e-12) _q2.setFromAxisAngle(x.divideScalar(xl), xl);
    else _q2.identity();
    this.current.q.copy(_q2).multiply(this.target.q).normalize();

    const a = dampStep(this.current.logAlt - this.target.logAlt, this.altVel, OMEGA_ZOOM, dt);
    this.current.logAlt = this.target.logAlt + a[0];
    this.altVel = a[1];
    const t = dampStep(this.current.tiltOffset - this.target.tiltOffset, this.tiltVel, OMEGA_TILT, dt);
    this.current.tiltOffset = this.target.tiltOffset + t[0];
    this.tiltVel = t[1];

    this.pose();
    this.applyAnchor();
  }

  /**
   * Keep anchor.point under the anchor's screen point by rotating the whole rig
   * (current and target) rigidly about the planet centre. Exact on a sphere.
   */
  applyAnchor(): void {
    const an = this.anchor;
    if (!an) return;
    const hit = this.ndcToGround(an.ndcX, an.ndcY, _v2);
    if (!hit) return;
    _q1.setFromUnitVectors(hit.normalize(), _v3.copy(an.point).normalize());
    this.current.q.premultiply(_q1).normalize();
    this.target.q.premultiply(_q1).normalize();
    this.rotVel.applyQuaternion(_q1);
    this.pose();
  }

  /** Where the focus was last, how high the ground was there, and how much of that a spell has sunk under a still camera (m). */
  private readonly restAt = new Vector3();
  private restH = 0;
  private sunk = 0;

  /**
   * The height the camera stands on at the focus. Where the land sinks away under a camera that is not moving
   * (Sea's Hunger), it comes down only part of the way, so that it looks over the rim into the hole, and the rest as it is moved or zoomed in.
   */
  private held(up: Vector3, alt: number): number {
    const h = this.groundHeight(up), moved = this.restAt.distanceTo(up) * PLANET_RADIUS;
    this.sunk = moved < 0.02 ? Math.max(0, this.sunk + this.restH - h) : this.sunk * Math.exp(-moved / 10);
    this.sunk = Math.min(this.sunk, alt);
    this.restAt.copy(up);
    this.restH = h;
    return h + this.sunk * 0.5;
  }

  /** Compute eye, frame and camera matrices from the current state. */
  pose(): void {
    const q = this.current.q;
    const up = this.up.copy(Y).applyQuaternion(q);
    const fwd = this.forward.set(0, 0, -1).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
    const alt = Math.exp(this.current.logAlt);
    this.focus.copy(up).multiplyScalar(PLANET_RADIUS + this.held(up, alt));

    this.tiltDeg = MathUtils.clamp(tiltForAltitude(alt) + this.current.tiltOffset, 0, MAX_TILT_DEG);
    const tilt = MathUtils.degToRad(this.tiltDeg);
    const d = alt / Math.cos(tilt);
    const eye = this.eye.copy(this.focus).addScaledVector(up, d * Math.cos(tilt)).addScaledVector(fwd, -d * Math.sin(tilt));

    // Ground clearance: push the eye straight up if it is too close to the ground (or a tree crown) below it.
    const eyeR = eye.length();
    const eyeDir = _v1.copy(eye).divideScalar(eyeR);
    const minR = PLANET_RADIUS + this.clearanceHeight(eyeDir) + MIN_CLEARANCE;
    if (eyeR < minR) eye.copy(eyeDir).multiplyScalar(minR);

    // Camera basis: back = eye - focus, right = rig right (always perpendicular), up = back x right.
    const cam = this.camera;
    const back = _v2.subVectors(eye, this.focus).normalize();
    const xAxis = _v3.copy(this.right).addScaledVector(back, -this.right.dot(back)).normalize();
    const yAxis = new Vector3().crossVectors(back, xAxis);
    cam.position.copy(eye);
    cam.quaternion.setFromRotationMatrix(_m.makeBasis(xAxis, yAxis, back));
    cam.up.copy(yAxis);

    // Near/far scale with height so the depth ratio stays small at every zoom (24-bit depth is plenty).
    // Far always reaches past the horizon (tangent distance) with margin, so the close-up horizon is never clipped.
    const r = eye.length();
    const height = r - (PLANET_RADIUS + this.groundHeight(_v1.copy(eye).divideScalar(r)));
    cam.near = MathUtils.clamp(height * 0.25, 0.1, 1000);
    const horizon = Math.sqrt(Math.max(0, r * r - PLANET_RADIUS * PLANET_RADIUS));
    // A 60 m peak beyond the horizon is visible up to sqrt((R + 60)^2 - R^2) past it (166 m at R = 200), plus 10 m.
    cam.far = horizon + PEAK_REACH;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  /** Eye height above the ground directly below it. */
  eyeClearance(): number {
    const r = this.eye.length();
    return r - (PLANET_RADIUS + this.groundHeight(_v1.copy(this.eye).divideScalar(r)));
  }

  /**
   * Ray from a screen point (NDC) to the ground: ray vs sphere of radius R + groundHeight,
   * refined a few times so it follows terrain once groundHeight is not flat. Null if it misses.
   */
  ndcToGround(ndcX: number, ndcY: number, out = new Vector3()): Vector3 | null {
    const cam = this.camera;
    const o = cam.position;
    const dir = out.set(ndcX, ndcY, 0.5).unproject(cam).sub(o).normalize();
    const dx = dir.x, dy = dir.y, dz = dir.z;
    let radius = PLANET_RADIUS + this.groundHeight(_v3.copy(o).normalize());
    let t = -1;
    for (let i = 0; i < 4; i++) {
      const b = o.x * dx + o.y * dy + o.z * dz;
      const c = o.lengthSq() - radius * radius;
      const disc = b * b - c;
      if (disc < 0) return null;
      t = -b - Math.sqrt(disc);
      if (t < 0) t = -b + Math.sqrt(disc);
      if (t < 0) return null;
      _v3.set(o.x + dx * t, o.y + dy * t, o.z + dz * t).normalize();
      const next = PLANET_RADIUS + this.groundHeight(_v3);
      if (Math.abs(next - radius) < 0.01) break;
      radius = next;
    }
    return out.set(o.x + dx * t, o.y + dy * t, o.z + dz * t);
  }
}
