import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { WEATHER } from '../sim/weather';
import { CLOUD_RIM, type FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { dot, float, max, mix, normalize, positionWorld, sin, smoothstep, uniform, vec3 } = TSL as any;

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
const fronts = Array.from({ length: WEATHER.most }, () => ({ disc: uniform(new THREE.Vector4(0, 0, 0, -10)), strength: uniform(0) }));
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
  const edge = ragged(p).mul(0.28);
  let c: N = float(0);
  for (const f of fronts) c = max(c, smoothstep(CLOUD_RIM[0], CLOUD_RIM[1], dot(up, f.disc.xyz).add(f.disc.w).add(edge)).mul(f.strength));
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
  for (const f of fronts) w = max(w, smoothstep(-0.7, 0.4, dot(up, f.disc.xyz).add(f.disc.w)).mul(f.strength));
  return w.mul(1.4).add(1);
}

/** Per frame: the fronts now, the wind (unit) and the time (s). */
export function setFronts(now: readonly FrontNow[], wind: THREE.Vector3, timeS: number): void {
  for (let k = 0; k < fronts.length; k++) {
    const f = now[k], u = fronts[k];
    if (!f || f.strength <= 0) {
      u.disc.value.set(0, 0, 0, -10);
      u.strength.value = 0;
      continue;
    }
    const c = Math.cos(f.radiusM / PLANET_RADIUS_M), i = 1 / (1 - c);
    u.disc.value.set(f.dir[0] * i, f.dir[1] * i, f.dir[2] * i, -c * i);
    u.strength.value = f.strength;
  }
  uDrift.value.copy(wind).multiplyScalar(timeS * 1.6);
}
