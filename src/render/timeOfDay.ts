/**
 * Time of day: where the sun, moon and stars are, as seen from the home village (village 0).
 *
 * The planet turns about one fixed axis. Home sits at latitude 42 degrees, at the equinox (the sun rises at
 * 6:00 due east and sets at 18:00 due west). DEFAULT_HOUR puts the sun 38 degrees up in the south-west, the
 * afternoon light of the key art. One game day is DAY_SECONDS of real time when the day cycle runs.
 * Plain numbers (no Three.js), so the tests can check it.
 */
export const HOME_LATITUDE_DEG = 42;
/** 14:15: the sun 38 degrees above home's horizon, from the south-west. */
export const DEFAULT_HOUR = 14.25;
/** A full day of the day cycle (T key), seconds. */
export const DAY_SECONDS = 8 * 60;

export type V3 = [number, number, number];

/** Home's local frame: east, north, up (unit vectors in world space). North points at world +Y's side. */
export function homeFrame(home: V3): { east: V3; north: V3; up: V3 } {
  const l = Math.hypot(home[0], home[1], home[2]);
  const up: V3 = [home[0] / l, home[1] / l, home[2] / l];
  let ref: V3 = Math.abs(up[1]) > 0.999 ? [0, 0, -Math.sign(up[1])] : [0, 1, 0];
  const d = ref[0] * up[0] + ref[1] * up[1] + ref[2] * up[2];
  ref = [ref[0] - d * up[0], ref[1] - d * up[1], ref[2] - d * up[2]];
  const nl = Math.hypot(ref[0], ref[1], ref[2]);
  const north: V3 = [ref[0] / nl, ref[1] / nl, ref[2] / nl];
  // east = north x up
  const east: V3 = [
    north[1] * up[2] - north[2] * up[1],
    north[2] * up[0] - north[0] * up[2],
    north[0] * up[1] - north[1] * up[0],
  ];
  return { east, north, up };
}

/** Direction (world) of a body with declination dec (radians) at local hour angle H (radians, 0 = noon). */
function skyDir(home: V3, H: number, dec: number): V3 {
  const { east, north, up } = homeFrame(home);
  const lat = (HOME_LATITUDE_DEG * Math.PI) / 180;
  const e = -Math.cos(dec) * Math.sin(H);
  const n = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H);
  const u = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  return [
    east[0] * e + north[0] * n + up[0] * u,
    east[1] * e + north[1] * n + up[1] * u,
    east[2] * e + north[2] * n + up[2] * u,
  ];
}

const hourAngle = (hours: number): number => ((hours - 12) / 24) * Math.PI * 2;

/** Unit direction towards the sun at this hour (0-24) of home's day. */
export function sunDirection(home: V3, hours: number): V3 {
  return skyDir(home, hourAngle(hours), 0);
}

/** Unit direction towards the moon: roughly opposite the sun (nearly full), a little behind it and lower. */
export function moonDirection(home: V3, hours: number): V3 {
  return skyDir(home, hourAngle(hours) + Math.PI - 0.45, (-8 * Math.PI) / 180);
}

/** The planet's turning axis (world), pointing at home's celestial pole. */
export function poleAxis(home: V3): V3 {
  const { north, up } = homeFrame(home);
  const lat = (HOME_LATITUDE_DEG * Math.PI) / 180;
  return [
    north[0] * Math.cos(lat) + up[0] * Math.sin(lat),
    north[1] * Math.cos(lat) + up[1] * Math.sin(lat),
    north[2] * Math.cos(lat) + up[2] * Math.sin(lat),
  ];
}

/** How far the stars have turned about the pole at this hour, radians. */
export function starAngle(hours: number): number {
  return hourAngle(hours);
}

/** Elevation (degrees) of a direction above home's horizon. */
export function elevationDeg(home: V3, dir: V3): number {
  const { up } = homeFrame(home);
  const s = dir[0] * up[0] + dir[1] * up[1] + dir[2] * up[2];
  return (Math.asin(Math.max(-1, Math.min(1, s))) * 180) / Math.PI;
}

/** Azimuth (degrees clockwise from north) of a direction in home's sky. */
export function azimuthDeg(home: V3, dir: V3): number {
  const { east, north } = homeFrame(home);
  const e = dir[0] * east[0] + dir[1] * east[1] + dir[2] * east[2];
  const n = dir[0] * north[0] + dir[1] * north[1] + dir[2] * north[2];
  return ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360;
}

/** Wraps an hour into 0..24. */
export function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

// ---------------------------------------------------------------- step 19: the running day of a match
/** One day and night of a match: 5 real minutes at 1x (3000 rules ticks). */
export const MATCH_DAY_TICKS = 3000;
/** Home's hour when a match begins (morning: the first dusk comes after about two minutes). */
export const MATCH_START_HOUR = 8;

/**
 * The sky's frame for a match: the planet's turning axis (pole), the direction under the noon sun on home's meridian
 * (e0) and east there (P x e0). The axis is chosen so every village site lies as near the equator as possible, so
 * each gets a full day and night (the poles, far from any village, only see long dusks).
 */
export interface SkyFrame {
  pole: V3;
  e0: V3;
  east: V3;
}

const dot3 = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (a: readonly number[]): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross3 = (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The match's sky frame from the village directions (village 0 is home). Same villages, same frame. */
export function matchSkyFrame(villages: readonly (readonly number[])[]): SkyFrame {
  const vs = villages.map(norm3);
  const home = vs[0];
  // Candidate axes on a Fibonacci sphere (one hemisphere is enough: an axis and its opposite are the same turning).
  let best: V3 = [0, 1, 0], bestScore = Infinity;
  const n = 4000, ga = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < n; k++) {
    const y = 1 - (k + 0.5) / n;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const p: V3 = [Math.cos(ga * k) * r, y, Math.sin(ga * k) * r];
    let worst = 0;
    for (const v of vs) worst = Math.max(worst, Math.abs(dot3(p, v)));
    // Ties go to the axis nearest world up (a steadier, more familiar sky).
    const score = worst - 1e-4 * y;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  // North is the side of the axis home leans to (or +Y-ward when home sits on the equator).
  const pole = dot3(best, home) < -1e-6 ? ([-best[0], -best[1], -best[2]] as V3) : best;
  const d = dot3(home, pole);
  const e0 = norm3([home[0] - pole[0] * d, home[1] - pole[1] * d, home[2] - pole[2] * d]);
  return { pole, e0, east: cross3(pole, e0) };
}

/** Sun direction at home's hour h (declination 0: the equinox all year). */
export function frameSun(F: SkyFrame, hours: number): V3 {
  const H = hourAngle(hours);
  const c = Math.cos(H), s = Math.sin(H);
  return [F.e0[0] * c - F.east[0] * s, F.e0[1] * c - F.east[1] * s, F.e0[2] * c - F.east[2] * s];
}

/** Moon direction: across the sky from the sun (nearly full), a little behind and south, as at home before. */
export function frameMoon(F: SkyFrame, hours: number): V3 {
  const H = hourAngle(hours) + Math.PI - 0.45, dec = (-8 * Math.PI) / 180;
  const c = Math.cos(H) * Math.cos(dec), s = Math.sin(H) * Math.cos(dec), z = Math.sin(dec);
  return [F.e0[0] * c - F.east[0] * s + F.pole[0] * z, F.e0[1] * c - F.east[1] * s + F.pole[1] * z, F.e0[2] * c - F.east[2] * s + F.pole[2] * z];
}

/**
 * Local solar hour (0-24) at a place, given where the sun is: noon under the sun, later to its east. Works for any
 * sun direction about the frame's pole.
 */
export function localHour(F: SkyFrame, sun: readonly number[], place: readonly number[]): number {
  const P = F.pole;
  const sp = dot3(sun, P), pp = dot3(place, P);
  const s: V3 = [sun[0] - P[0] * sp, sun[1] - P[1] * sp, sun[2] - P[2] * sp];
  const f: V3 = [place[0] - P[0] * pp, place[1] - P[1] * pp, place[2] - P[2] * pp];
  const ang = Math.atan2(dot3(P, cross3(s, f)), dot3(s, f));
  return wrapHour(12 + (ang / (Math.PI * 2)) * 24);
}

export type DayPart = 'day' | 'dusk' | 'night' | 'dawn';

/** Day, dusk, night or dawn at a place from the sun's height there (dusk and dawn: sun within about 6 degrees). */
export function dayPart(sun: readonly number[], place: readonly number[], hour: number): DayPart {
  const sinEl = dot3(sun, norm3(place));
  if (sinEl > 0.1) return 'day';
  if (sinEl < -0.1) return 'night';
  return hour < 12 ? 'dawn' : 'dusk';
}

/** Home's hour at rules tick t (plus the part-tick alpha) of a match. */
export function matchHour(tick: number, alpha = 0, shiftH = 0): number {
  return wrapHour(MATCH_START_HOUR + shiftH + ((tick + alpha) / MATCH_DAY_TICKS) * 24);
}
