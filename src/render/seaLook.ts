/**
 * The sea's look as plain numbers (no Three.js), shared by the shaders and the tests: the wave sets, how water
 * colours the ground below it, and where foam goes. Waves are graphics only; the game rules never see them.
 */

const ss = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Gravity for the wave speeds (deep-water dispersion: c = sqrt(g / k)). */
const G = 9.81;

export interface WaveSet {
  /** Direction of travel in world space (unit), for the wave group it belongs to. */
  dir: readonly [number, number, number];
  /** Wavelength (m), height from mean to crest (m), Gerstner steepness (0..1), phase offset (rad). */
  length: number;
  amp: number;
  steep: number;
  phase: number;
}

/**
 * Two groups of swell, so the sphere has no dead spot: a world-space plane wave has no slope where its
 * direction points straight up out of the sea (and rings around that point). Group A travels roughly along
 * world X, group B roughly along world Z; each fades out near its own poles (weights in waveGroupWeights).
 * Wind: the main set of each group, plus two sets about 25-40 degrees either side.
 */
const dirXZ = (deg: number, axis: 'x' | 'z'): [number, number, number] => {
  const r = (deg * Math.PI) / 180;
  // Group A: in the plane of world X and Y (direction mostly +X); group B: in the plane of Z and Y.
  return axis === 'x' ? [Math.cos(r), Math.sin(r), 0] : [0, Math.sin(r), Math.cos(r)];
};
export const WAVE_GROUPS: readonly (readonly WaveSet[])[] = [
  [
    { dir: dirXZ(0, 'x'), length: 21, amp: 0.13, steep: 0.55, phase: 0 },
    { dir: dirXZ(32, 'x'), length: 13, amp: 0.07, steep: 0.5, phase: 1.7 },
    { dir: dirXZ(-27, 'x'), length: 9, amp: 0.045, steep: 0.45, phase: 4.1 },
  ],
  [
    { dir: dirXZ(0, 'z'), length: 19, amp: 0.12, steep: 0.55, phase: 2.3 },
    { dir: dirXZ(-35, 'z'), length: 12, amp: 0.065, steep: 0.5, phase: 5.2 },
    { dir: dirXZ(24, 'z'), length: 8, amp: 0.04, steep: 0.45, phase: 0.6 },
  ],
];

export const waveK = (w: WaveSet): number => (2 * Math.PI) / w.length;
export const waveOmega = (w: WaveSet): number => Math.sqrt(G * waveK(w));

/** Group weights at unit up direction n (sum 1): each group fades where its waves would run up out of the sea. */
export function waveGroupWeights(nx: number, ny: number, nz: number): [number, number] {
  void ny;
  // Squared, so a group is nearly gone before its side sets' own dead spots (25-35 degrees off its axis).
  const a = (1 - nx * nx) ** 2;
  const b = (1 - nz * nz) ** 2;
  const s = Math.max(1e-6, a + b);
  return [a / s, b / s];
}

/** Highest the surface can rise above sea level (m): all crests of the stronger group lined up. */
export const MAX_WAVE_HEIGHT = Math.max(...WAVE_GROUPS.map((g) => g.reduce((a, w) => a + w.amp, 0)));

/** Surface height (m) at world point p (on the sea sphere) and time t (s): the vertical part of the waves. */
export function waveHeight(p: readonly [number, number, number], t: number): number {
  const len = Math.hypot(p[0], p[1], p[2]);
  const [wa, wb] = waveGroupWeights(p[0] / len, p[1] / len, p[2] / len);
  let h = 0;
  WAVE_GROUPS.forEach((g, gi) => {
    const wgt = gi === 0 ? wa : wb;
    for (const w of g) {
      const th = waveK(w) * (w.dir[0] * p[0] + w.dir[1] * p[1] + w.dir[2] * p[2]) - waveOmega(w) * t + w.phase;
      h += wgt * w.amp * Math.sin(th);
    }
  });
  return h;
}

// ---------------------------------------------------------------- water colour

/**
 * Light absorbed per metre of water (red, green, blue): red goes first, so sand under 1-4 m of water turns
 * turquoise, and deep water keeps only the water's own colour. Slightly turbid coastal water, not a pool.
 */
export const ABSORB: readonly [number, number, number] = [0.45, 0.075, 0.06];
/**
 * Colour light scattered back out of the water body takes (linear; the slate blue #3e5a6b family, a little
 * greener near shore). Deep water ends up this colour, lit by the sun and sky like the ground.
 */
export const WATER_DEEP: readonly [number, number, number] = [0.024, 0.052, 0.078];
/** The same near shore, over pale sand: the turquoise of the style bible's shallows (linear). */
export const WATER_SHALLOW: readonly [number, number, number] = [0.03, 0.15, 0.165];
/** Enclosed fresh-water lakes: a little greener and darker than the sea (deep, then shallow; linear). */
export const LAKE_DEEP: readonly [number, number, number] = [0.02, 0.046, 0.042];
export const LAKE_SHALLOW: readonly [number, number, number] = [0.03, 0.115, 0.095];
/** Depths (m) over which the water's own colour turns from the shallow to the deep tone. */
export const WATER_TONE_DEPTH: readonly [number, number] = [1.5, 7];
/** The water's own colour at depth d (m). */
export function waterTone(d: number): [number, number, number] {
  const k = ss(WATER_TONE_DEPTH[0], WATER_TONE_DEPTH[1], d);
  return [0, 1, 2].map((i) => WATER_SHALLOW[i] + (WATER_DEEP[i] - WATER_SHALLOW[i]) * k) as [number, number, number];
}
/** Depth below which the ground is not drawn (terrain chunks under it are culled): the water is opaque by then. */
export const SEABED_CULL_M = -10;
/** The water body becomes fully opaque between these depths (m), well before the seabed stops being drawn. */
export const OPAQUE_DEPTH: readonly [number, number] = [6.5, 9.5];

/** Fraction of light (per channel) that crosses `path` metres of water. */
export function waterTransmittance(path: number): [number, number, number] {
  return [Math.exp(-ABSORB[0] * path), Math.exp(-ABSORB[1] * path), Math.exp(-ABSORB[2] * path)];
}

/**
 * Albedo of ground seen through `depth` m of water, looking straight down: the ground's own colour, absorbed on
 * the way down and back up, plus the water body's colour filling in what was absorbed.
 */
export function seenThroughWater(ground: readonly [number, number, number], depth: number): [number, number, number] {
  const t = waterTransmittance(2 * Math.max(0, depth));
  const tone = waterTone(depth);
  return [0, 1, 2].map((i) => ground[i] * t[i] + tone[i] * (1 - t[i])) as [number, number, number];
}

// ---------------------------------------------------------------- foam

/** Foam only within this depth (m); the shore line itself is always a little foamy (within FOAM_EDGE_M). */
export const FOAM_DEPTH_M = 1.6;
export const FOAM_EDGE_M = 0.07;
/** Spacing of the wash lines across the shallows (m of depth per wave), and how fast they come in (rad/s). */
export const FOAM_LINE_DEPTH = 0.55;
export const FOAM_SPEED = 1.25;


/**
 * Beach foam (0..1) at water depth `depth` (m) and wash phase `phase` (rad, grows with time): lines that come in
 * towards the shore and fade as they reach it and as the water deepens; densest in the shallowest band.
 */
export function foamAmount(depth: number, phase: number): number {
  if (depth <= 0) return 0;
  const shallow = 1 - ss(0, FOAM_DEPTH_M, depth);
  const edge = 1 - ss(0.0, FOAM_EDGE_M, depth); // thin line of foam at the water's edge
  const line = Math.pow(0.5 + 0.5 * Math.sin(phase + (depth / FOAM_LINE_DEPTH) * Math.PI * 2), 6);
  return Math.min(1, edge * 0.6 + line * shallow * shallow) * ss(0, 0.02, depth);
}
