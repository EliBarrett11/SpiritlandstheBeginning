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
