import { PLANET_RADIUS_M } from './planetConstants';
import { hash3 } from './noise';
import { isqrt, SPHERE_UNITS, type Vec3i } from './cube';

/**
 * The forest mask in integer form: the same formula the ground shader's forest floor uses
 * (render/groundRules.ts forestMask, float), computed in 16.16 fixed point from integer sphere positions.
 * Patches of 50-200 m, kept clear of the villages (fading out VILLAGE_CLEAR_M to VILLAGE_CLEAR_FADE_M from each
 * centre). Integers only.
 */
export const FX = 65536;

/**
 * Forest and trees stay this far from a village centre (metres), fading in fully by the second value. 70 and
 * 110 m around the old 120 m villages; scaled with the 90 m villages.
 */
export const VILLAGE_CLEAR_M = 55;
export const VILLAGE_CLEAR_FADE_M = 86;

/** 16.16 fixed-point position along one axis of a noise of `scaleM` metres, plus an offset in cells. */
function fxCoord(s: number, scaleM: number, offset: number): number {
  return Math.floor((s * FX * PLANET_RADIUS_M) / (SPHERE_UNITS * scaleM)) + Math.round(offset * FX);
}

const fade = (t: number): number => Math.floor((t * t * (3 * FX - 2 * t)) / (FX * FX));
const lerp = (a: number, b: number, t: number): number => a + Math.floor(((b - a) * t) / FX);
/** Lattice value in fixed point, about -0.5..0.5 (the float version's hash, seed 0). */
const lat = (x: number, y: number, z: number): number => Math.floor(hash3(x, y, z, 0) / 65536) - 32768;

/** Smooth 3D value noise in fixed point (about -FX/2..FX/2) at fixed-point coordinates. */
export function valueNoiseFx(X: number, Y: number, Z: number): number {
  const ix = Math.floor(X / FX);
  const iy = Math.floor(Y / FX);
  const iz = Math.floor(Z / FX);
  const fx = fade(X - ix * FX);
  const fy = fade(Y - iy * FX);
  const fz = fade(Z - iz * FX);
  const x00 = lerp(lat(ix, iy, iz), lat(ix + 1, iy, iz), fx);
  const x10 = lerp(lat(ix, iy + 1, iz), lat(ix + 1, iy + 1, iz), fx);
  const x01 = lerp(lat(ix, iy, iz + 1), lat(ix + 1, iy, iz + 1), fx);
  const x11 = lerp(lat(ix, iy + 1, iz + 1), lat(ix + 1, iy + 1, iz + 1), fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/** Value noise of `scaleM` metres at integer sphere position s, with per-axis offsets in cells. */
export function noiseAt(s: Vec3i, scaleM: number, ox = 0, oy = 0, oz = 0): number {
  return valueNoiseFx(fxCoord(s[0], scaleM, ox), fxCoord(s[1], scaleM, oy), fxCoord(s[2], scaleM, oz));
}

/** Fixed-point smoothstep: 0 at e0, FX at e1. */
export function smoothFx(e0: number, e1: number, x: number): number {
  const t = Math.min(FX, Math.max(0, Math.floor(((x - e0) * FX) / (e1 - e0))));
  return Math.floor((t * t * (3 * FX - 2 * t)) / (FX * FX));
}

/** Sphere units per metre. */
export const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const units = (metres: number): number => Math.round(metres * UNITS_PER_M);

/** Forest-floor threshold (the ground shader's FOREST_THRESHOLD = 0.08, ramp 0.07), fixed point. */
const T0 = Math.round(0.08 * FX);
const T1 = Math.round(0.15 * FX);

/**
 * Forest mask (0..FX) at integer sphere position s, given the village centres (integer sphere positions).
 * Matches render/groundRules.ts forestMask to about 1/1000.
 */
export function forestMaskFx(s: Vec3i, villages: readonly Vec3i[]): number {
  const n = noiseAt(s, 130, 31.7, 0, 0) + Math.floor(noiseAt(s, 55, 0, 9.1, 0) / 2) + Math.floor(noiseAt(s, 23, 0, 0, 4.4) / 4);
  let m = smoothFx(T0, T1, n);
  for (const v of villages) {
    const dx = s[0] - v[0], dy = s[1] - v[1], dz = s[2] - v[2];
    const d = isqrt(dx * dx + dy * dy + dz * dz);
    m = Math.floor((m * smoothFx(units(VILLAGE_CLEAR_M), units(VILLAGE_CLEAR_FADE_M), d)) / FX);
  }
  return m;
}
