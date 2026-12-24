import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { WEATHER } from '../sim/weather';
import { CLOUD_RIM, DRY_M, RAIN_CORE, RAIN_DEPTH, type FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, clamp, dot, float, floor, fract, length, max, mix, normalize, positionWorld, sin, smoothstep, sqrt, step, uniform, vec3 } = TSL as any;

/**
 * Step 100 (weather step 1): what a front does to the light and the wind, for every shader.
 *
 * Each front is worked out from a few plain uniforms, not a texture: the lights of every material read it, and the
 * people's skin already uses all 16 textures a shader may have. (Plain uniforms rather than a uniform array, which
 * would take one of the few buffers a shader may bind.)
 *
 * Per front: xyz and w such that dot(up, xyz) + w is 1 at its centre and 0 at its rim (weatherLook.ts depthIn), and
 * its strength.
 */
const fronts = Array.from({ length: WEATHER.most }, () => ({
  disc: uniform(new THREE.Vector4(0, 0, 0, -10)),
  /** Step 101: x strength, y gaps in the cloud, z rain falling, w how wet the land gets. */
  what: uniform(new THREE.Vector4()),
  /** The way it travels and the direction across it (times the planet's radius: metres); w: its rain's radius, 1 if it rains. */
  way: uniform(new THREE.Vector4()),
  side: uniform(new THREE.Vector4()),
}));
/** Step 101: the grey sky a puddle mirrors under a front (radiance). */
export const uGreySky = uniform(new THREE.Color(0.4, 0.43, 0.47));
/** The wind (unit). */
export const uWindDir = uniform(new THREE.Vector3(1, 0, 0));
/** How far the ragged cloud edges have drifted (m, world). */
const uDrift = uniform(new THREE.Vector3());
/** Cloud over the camera while it is below the cloud (0..1): greys the sky and hides the sun, moon and stars. */
export const uOvercast = uniform(0);

/** Broken cloud: -1..1, features of roughly 10 to 40 m. */
function ragged(p: N): N {
  const q = p.sub(uDrift);
  const a = sin(q.x.mul(0.11).add(sin(q.y.mul(0.07)).mul(1.7))).mul(sin(q.z.mul(0.12).add(sin(q.x.mul(0.05)).mul(2.1)))).add(sin(q.y.mul(0.1).add(q.z.mul(0.04))).mul(0.5));
  const b = sin(q.x.mul(0.31).add(q.y.mul(0.23))).mul(sin(q.z.mul(0.29).sub(q.y.mul(0.19)).add(1.3)));
  return a.mul(0.55).add(b.mul(0.2));
}

/** Cloud cover (0..1) over a world position. */
export function cloudCover(p: N): N {
  const up = normalize(p);
  const rag = ragged(p);
  const edge = rag.mul(0.28);
  // Step 101: showers: holes in the cloud where the sun breaks through.
  const hole = smoothstep(0.12, 0.42, rag);
  let c: N = float(0);
  for (const f of fronts) c = max(c, smoothstep(CLOUD_RIM[0], CLOUD_RIM[1], dot(up, f.disc.xyz).add(f.disc.w).add(edge)).mul(f.what.x).mul(float(1).sub(hole.mul(f.what.y))));
  return c;
}

/** The cover over the point being lit (one shared node, so a material works it out once for all its lights). */
const coverHere: N = cloudCover(positionWorld);

/** Sunlight left under full cloud (dim and cool), moonlight, and the light of the sky itself. */
const SUN_LEFT = [0.16, 0.19, 0.24] as const;
const MOON_LEFT = 0.6;
const SKY_LEFT = [0.6, 0.65, 0.74] as const;

/** What the cloud leaves of the sunlight, the moonlight and the skylight at the point being lit (factors). */
export const sunShade = (): N => mix(vec3(1), vec3(...SUN_LEFT), coverHere);
export const moonShade = (): N => mix(vec3(1), vec3(MOON_LEFT), coverHere);
export const skyShade = (): N => mix(vec3(1), vec3(...SKY_LEFT), coverHere);

/** How much harder the wind blows at a world position (1 = as on a clear day): it rises ahead of the cloud. */
export function windBoost(p: N): N {
  const up = normalize(p);
  let w: N = float(0);
  for (const f of fronts) w = max(w, smoothstep(-0.7, 0.4, dot(up, f.disc.xyz).add(f.disc.w)).mul(f.what.x));
  return w.mul(1.4).add(1);
}

/** Step 101: rain falling at a world position, 0..1. */
export function rainAt(p: N): N {
  const up = normalize(p);
  let r: N = float(0);
  for (const f of fronts) r = max(r, smoothstep(RAIN_DEPTH[0], RAIN_DEPTH[1], dot(up, f.disc.xyz).add(f.disc.w)).mul(f.what.z));
  return r;
}

/** Step 101: rough water under a front, 0..1 (rain or not). */
export function roughSea(p: N): N {
  const up = normalize(p);
  let r: N = float(0);
  for (const f of fronts) r = max(r, smoothstep(-0.15, 0.6, dot(up, f.disc.xyz).add(f.disc.w)).mul(f.what.x));
  return r;
}

/** Step 101: how wet the rain has left things at a world position (weatherLook.ts wetAt), 0..1. */
export function wetTrail(p: N): N {
  const up = normalize(p);
  let w: N = float(0);
  for (const f of fronts) {
    const r = f.way.w, x = dot(up, f.way.xyz), y = dot(up, f.side.xyz);
    const half = sqrt(max(r.mul(r).sub(y.mul(y)), 0));
    const come = smoothstep(half.sub(12), half, x).oneMinus();
    const dry = clamp(x.add(half).add(DRY_M).div(DRY_M), 0, 1);
    const across = smoothstep(r.mul(0.85), r.add(0.01), abs(y)).oneMinus();
    // (disc: the near side of the planet only.)
    w = max(w, come.mul(dry).mul(across).mul(f.what.w).mul(step(0, dot(up, f.disc.xyz))));
  }
  return w;
}
const wetHere: N = wetTrail(positionWorld);
/** Wet things: darker and shinier (`k`: how much of it this material takes). */
export const wetColour = (c: N, k = 0.3): N => c.mul(float(1).sub(wetHere.mul(k)));
export const wetRough = (r: N, to = 0.38): N => mix(r, float(to), wetHere.mul(0.75));

/**
 * Step 101: rain rings on water or wet ground: the slope (world vector) they give the surface. One drop at a time in
 * each cell of a lattice, its ring growing and fading; `time` in seconds.
 */
export function rainRings(p: N, time: N): N {
  const ring = (size: number, shift: number): N => {
    const q = p.div(size).add(shift);
    const cell = floor(q);
    const h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
    const t = time.mul(1.3).add(h.mul(17));
    const age = fract(t);
    // A new place for every drop.
    const g = fract(sin(dot(cell, vec3(39.346, 11.135, 83.155)).add(floor(t).mul(7.13))).mul(vec3(24634.6, 15731.7, 7892.2)));
    const d = fract(q).sub(g.mul(0.4).add(0.3));
    const r = length(d);
    const front = r.sub(age.mul(0.3));
    const wave = sin(front.mul(42)).mul(smoothstep(0.075, 0.0, abs(front))).mul(age.oneMinus());
    return d.div(max(r, 1e-3)).mul(wave);
  };
  return ring(0.55, 0).add(ring(0.8, 3.7));
}

/** Per frame: the fronts now, the wind (unit) and the time (s). */
export function setFronts(now: readonly FrontNow[], wind: THREE.Vector3, timeS: number): void {
  for (let k = 0; k < fronts.length; k++) {
    const f = now[k], u = fronts[k];
    if (!f || (f.strength <= 0 && f.wet <= 0)) {
      u.disc.value.set(0, 0, 0, -10);
      u.what.value.set(0, 0, 0, 0);
      u.way.value.set(0, 0, 0, 0);
      u.side.value.set(0, 0, 0, 0);
      continue;
    }
    const c = Math.cos(f.radiusM / PLANET_RADIUS_M), i = 1 / (1 - c);
    u.disc.value.set(f.dir[0] * i, f.dir[1] * i, f.dir[2] * i, -c * i);
    u.what.value.set(f.strength, f.gaps, f.rain * smooth01((f.strength - 0.3) / 0.4), f.wet * f.rain);
    const R = PLANET_RADIUS_M, [a, b] = [f.way, f.dir];
    u.way.value.set(a[0] * R, a[1] * R, a[2] * R, f.radiusM * RAIN_CORE);
    u.side.value.set((a[1] * b[2] - a[2] * b[1]) * R, (a[2] * b[0] - a[0] * b[2]) * R, (a[0] * b[1] - a[1] * b[0]) * R, 0);
  }
  uWindDir.value.copy(wind);
  uDrift.value.copy(wind).multiplyScalar(timeS * 1.6);
}

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
