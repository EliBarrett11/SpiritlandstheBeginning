/**
 * The atmosphere: one physically based single-scattering model (Rayleigh + Mie) for the sky, the haze over
 * distant ground and the sun's colour. This file is the CPU side (plain numbers, no Three.js): the constants,
 * the transmittance lookup table, the sky light fit and a reference sky ray march for the tests. The GPU side
 * (atmosphereGpu.ts) reads the same constants and tables.
 *
 * The planet is tiny (200 m), so the numbers are chosen for the look, not copied from Earth. The look was tuned
 * on the 700 m planet (air 40 m deep per scale height); on any other size every length of the air scales with the
 * radius (AIR) and every scattering coefficient inversely, so each ray at a given angle crosses the same optical
 * depth: the sky, the sunset and the rim from space look as they did. Haze over the ground is turned down
 * separately (aerialScale) so it stays subtle up close; it also scales with AIR, so haze per metre of distance
 * is unchanged.
 */
import { PLANET_RADIUS_M } from '../sim/planetConstants';

/** Air lengths relative to the 700 m planet the look was tuned on (0.286 at 200 m). */
const AIR = PLANET_RADIUS_M / 700;

export const ATMO = {
  /** Ground (sea level) radius and top of the atmosphere, metres. */
  bottom: PLANET_RADIUS_M,
  top: PLANET_RADIUS_M + 200 * AIR,
  /** Rayleigh scattering per metre at sea level (red, green, blue) and scale height (m). */
  rayleigh: [1.51e-3 / AIR, 3.51e-3 / AIR, 8.6e-3 / AIR] as const,
  rayleighH: 40 * AIR,
  /** Mie (haze) scattering per metre at sea level, extinction = scattering x 1.11, scale height, asymmetry. */
  mie: 9e-3 / AIR,
  mieExt: 1.11,
  mieH: 9 * AIR,
  mieG: 0.78,
  /** Weak ozone-like absorption (per metre, at the Rayleigh density): keeps the twilight zenith blue. */
  ozone: [0.18e-3 / AIR, 0.5e-3 / AIR, 0.02e-3 / AIR] as const,
  /** Sun irradiance at the top of the atmosphere (scene units: the old sun was 3.0 at 38 degrees). */
  sunIntensity: 4.2,
  /** Angular radius of the sun disc, radians (drawn a bit larger than the real sun so it reads at 35 deg FOV). */
  sunRadius: 0.0095,
  /**
   * Light scattered more than once is not marched; this factor stands in for it (single scattering alone gives
   * a sky about a third as bright as Earth's relative to the sun, and too-dark shadows).
   */
  multiScatter: 1.5,
  /** Albedo of the ground that bounces sunlight back up into shadows (earthy, low). */
  groundAlbedo: [0.11, 0.095, 0.07] as const,
  /** Haze on geometry: the path length through the air is multiplied by this (1 = physical). */
  aerialScale: 0.18 * AIR,
} as const;

/** Transmittance table size: x = cos(view zenith) from -1 to 1, y = height from the ground to the top. */
export const T_W = 256;
export const T_H = 64;

export type Vec3 = [number, number, number];

/** Extinction coefficients (per metre) at height h above sea level. */
export function extinctionAt(h: number, out: Vec3): Vec3 {
  const dr = Math.exp(-Math.max(h, 0) / ATMO.rayleighH);
  const dm = Math.exp(-Math.max(h, 0) / ATMO.mieH);
  for (let k = 0; k < 3; k++) out[k] = (ATMO.rayleigh[k] + ATMO.ozone[k]) * dr + ATMO.mie * ATMO.mieExt * dm;
  return out;
}

/** Distance along a ray from radius r with cos(zenith) mu to the sphere of radius rs (exit point), or -1. */
export function rayToSphere(r: number, mu: number, rs: number, far = true): number {
  const b = r * mu;
  const c = r * r - rs * rs;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t = far ? -b + s : -b - s;
  return t >= 0 ? t : -1;
}

/** True if a ray from radius r with cos(zenith) mu hits the ground sphere. */
export function hitsGround(r: number, mu: number): boolean {
  return mu < 0 && r * r * (mu * mu - 1) + ATMO.bottom * ATMO.bottom >= 0;
}

/** Transmittance from radius r along cos(zenith) mu to the top of the atmosphere (0 if the ground is in the way). */
export function transmittanceMarch(r: number, mu: number, steps = 64, out: Vec3 = [0, 0, 0]): Vec3 {
  if (hitsGround(r, mu)) {
    out[0] = out[1] = out[2] = 0;
    return out;
  }
  const len = Math.max(0, rayToSphere(r, mu, ATMO.top));
  const dt = len / steps;
  const tau: Vec3 = [0, 0, 0];
  const e: Vec3 = [0, 0, 0];
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * dt;
    const ri = Math.sqrt(r * r + t * t + 2 * r * t * mu);
    extinctionAt(ri - ATMO.bottom, e);
    for (let k = 0; k < 3; k++) tau[k] += e[k] * dt;
  }
  for (let k = 0; k < 3; k++) out[k] = Math.exp(-tau[k]);
  return out;
}

/** Table coordinates: u = mu (cos zenith) from -1..1, v = height 0..top (square-root spacing, finer near the ground). */
export function transmittanceUV(r: number, mu: number): [number, number] {
  const hn = Math.min(Math.max((r - ATMO.bottom) / (ATMO.top - ATMO.bottom), 0), 1);
  return [mu * 0.5 + 0.5, Math.sqrt(hn)];
}

/** Builds the transmittance table (RGBA float, alpha 1), T_W x T_H. */
export function buildTransmittanceTable(): Float32Array {
  const data = new Float32Array(T_W * T_H * 4);
  const t: Vec3 = [0, 0, 0];
  for (let y = 0; y < T_H; y++) {
    const v = (y + 0.5) / T_H;
    const r = ATMO.bottom + v * v * (ATMO.top - ATMO.bottom);
    for (let x = 0; x < T_W; x++) {
      const mu = ((x + 0.5) / T_W) * 2 - 1;
      transmittanceMarch(r, mu, 48, t);
      const o = (y * T_W + x) * 4;
      data[o] = t[0];
      data[o + 1] = t[1];
      data[o + 2] = t[2];
      data[o + 3] = 1;
    }
  }
  return data;
}

/** Bilinear lookup in a transmittance table built by buildTransmittanceTable. */
export function sampleTransmittance(table: Float32Array, r: number, mu: number, out: Vec3): Vec3 {
  const [u, v] = transmittanceUV(r, mu);
  const fx = Math.min(Math.max(u * T_W - 0.5, 0), T_W - 1.001);
  const fy = Math.min(Math.max(v * T_H - 0.5, 0), T_H - 1.001);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const ax = fx - x0;
  const ay = fy - y0;
  for (let k = 0; k < 3; k++) {
    const a = table[(y0 * T_W + x0) * 4 + k];
    const b = table[(y0 * T_W + x0 + 1) * 4 + k];
    const c = table[((y0 + 1) * T_W + x0) * 4 + k];
    const d = table[((y0 + 1) * T_W + x0 + 1) * 4 + k];
    out[k] = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
  }
  return out;
}

export function rayleighPhase(c: number): number {
  return (3 / (16 * Math.PI)) * (1 + c * c);
}
/** Cornette-Shanks phase function (Mie). */
export function miePhase(c: number, g = ATMO.mieG): number {
  const g2 = g * g;
  return ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + c * c))) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * c, 1.5));
}

/**
 * Single-scattered sky radiance seen from position p (metres from the planet centre) along unit direction d,
 * with the sun along unit direction s (irradiance ATMO.sunIntensity). Reference version for the CPU (tests and
 * the sky light fit); the GPU runs the same sum.
 */
export function skyRadiance(table: Float32Array, p: Vec3, d: Vec3, s: Vec3, steps = 32, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = out[1] = out[2] = 0;
  const r = Math.hypot(p[0], p[1], p[2]);
  const mu = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / r;
  let len = rayToSphere(r, mu, ATMO.top);
  if (len < 0) return out;
  const ground = hitsGround(r, mu) ? rayToSphere(r, mu, ATMO.bottom, false) : -1;
  if (ground >= 0) len = ground;
  // Start where the ray enters the atmosphere, if it starts outside.
  let t0 = 0;
  if (r > ATMO.top) t0 = rayToSphere(r, mu, ATMO.top, false);
  const dt = (len - t0) / steps;
  const cosT = d[0] * s[0] + d[1] * s[1] + d[2] * s[2];
  const pr = rayleighPhase(cosT);
  const pm = miePhase(cosT);
  const tauV: Vec3 = [0, 0, 0];
  const e: Vec3 = [0, 0, 0];
  const ts: Vec3 = [0, 0, 0];
  for (let i = 0; i < steps; i++) {
    const t = t0 + (i + 0.5) * dt;
    const x = p[0] + d[0] * t, y = p[1] + d[1] * t, z = p[2] + d[2] * t;
    const ri = Math.hypot(x, y, z);
    const h = ri - ATMO.bottom;
    extinctionAt(h, e);
    for (let k = 0; k < 3; k++) tauV[k] += e[k] * dt * (i === 0 ? 0.5 : 1);
    const mus = (x * s[0] + y * s[1] + z * s[2]) / ri;
    sampleTransmittance(table, ri, mus, ts);
    const dr = Math.exp(-Math.max(h, 0) / ATMO.rayleighH);
    const dm = Math.exp(-Math.max(h, 0) / ATMO.mieH);
    for (let k = 0; k < 3; k++) {
      const scat = ATMO.rayleigh[k] * dr * pr + ATMO.mie * dm * pm;
      out[k] += Math.exp(-tauV[k]) * ts[k] * scat * dt;
    }
    for (let k = 0; k < 3; k++) tauV[k] += e[k] * dt * 0.5;
  }
  for (let k = 0; k < 3; k++) out[k] *= ATMO.sunIntensity * ATMO.multiScatter;
  return out;
}

/**
 * Sky light (ambient) fit: for a point on the ground with the sun at cos(zenith) mu_s, the irradiance on a
 * surface with unit normal n is  A + B (n . up) + C (n . sunFlat), where sunFlat is the sun's horizontal
 * direction. A, B, C are found by integrating the single-scattered sky over the sphere (first-order spherical
 * harmonics, clamped-cosine convolution), at SKY_N sun angles. The table holds A, B, C as RGB triples.
 */
export const SKY_N = 64;
export function buildSkyLightTable(table: Float32Array): Float32Array {
  const out = new Float32Array(SKY_N * 4 * 3); // per row: A rgb, B rgb, C rgb (stored as 3 RGBA texels)
  const NT = 16; // zenith samples (whole sphere)
  const NP = 24; // azimuth samples
  const p: Vec3 = [0, ATMO.bottom + 1, 0];
  const d: Vec3 = [0, 0, 0];
  const L: Vec3 = [0, 0, 0];
  for (let row = 0; row < SKY_N; row++) {
    const mus = (row / (SKY_N - 1)) * 2 - 1;
    const s: Vec3 = [Math.sqrt(Math.max(0, 1 - mus * mus)), mus, 0];
    // SH L0 and L1 (y = up, x = sun-flat) projections.
    const c0: Vec3 = [0, 0, 0];
    const cy: Vec3 = [0, 0, 0];
    const cx: Vec3 = [0, 0, 0];
    for (let it = 0; it < NT; it++) {
      const ct = 1 - ((it + 0.5) / NT) * 2; // cos(theta) from 1 to -1, uniform in solid angle
      const st = Math.sqrt(1 - ct * ct);
      for (let ip = 0; ip < NP; ip++) {
        const ph = ((ip + 0.5) / NP) * Math.PI * 2;
        d[0] = st * Math.cos(ph);
        d[1] = ct;
        d[2] = st * Math.sin(ph);
        skyRadiance(table, p, d, s, 16, L);
        // Ground-bounced light from below: a dim, earthy albedo lit by the sun.
        if (ct < 0) {
          const ts: Vec3 = [0, 0, 0];
          sampleTransmittance(table, ATMO.bottom, mus, ts);
          for (let k = 0; k < 3; k++) L[k] = (ATMO.groundAlbedo[k] / Math.PI) * ATMO.sunIntensity * ts[k] * Math.max(mus, 0);
        }
        const w = (4 * Math.PI) / (NT * NP);
        for (let k = 0; k < 3; k++) {
          c0[k] += L[k] * w * 0.282095;
          cy[k] += L[k] * w * 0.488603 * d[1];
          cx[k] += L[k] * w * 0.488603 * d[0];
        }
      }
    }
    // Irradiance E(n) = pi * c0 * 0.282095 + (2 pi / 3) * 0.488603 * (c1 . n)
    for (let k = 0; k < 3; k++) {
      out[row * 12 + k] = Math.PI * 0.282095 * c0[k];
      out[row * 12 + 4 + k] = ((2 * Math.PI) / 3) * 0.488603 * cy[k];
      out[row * 12 + 8 + k] = ((2 * Math.PI) / 3) * 0.488603 * cx[k];
    }
    out[row * 12 + 3] = out[row * 12 + 7] = out[row * 12 + 11] = 1;
  }
  return out;
}
