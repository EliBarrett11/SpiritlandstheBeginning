import { Vector3 } from 'three';

/** Village centres (lat, lon in radians). Village 0 is the red (madder) village and the Home position. */
export const VILLAGES: ReadonlyArray<{ lat: number; lon: number }> = [
  { lat: 0.35, lon: 0.4 },
  { lat: 0.55, lon: 1.05 },
  { lat: -0.05, lon: 0.95 },
  { lat: 0.05, lon: -0.2 },
];

/** Lat/lon (radians) to a unit direction. Only used to place things once, never for the camera frame. */
export function latLonToUnit(lat: number, lon: number, out = new Vector3()): Vector3 {
  const c = Math.cos(lat);
  return out.set(c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon));
}

export function villageDir(i: number, out = new Vector3()): Vector3 {
  const v = VILLAGES[i];
  return latLonToUnit(v.lat, v.lon, out);
}
