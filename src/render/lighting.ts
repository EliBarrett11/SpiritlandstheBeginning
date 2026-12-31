import * as THREE from 'three/webgpu';
import { cameraPosition, cameraViewMatrix, clamp, dot, float, normalWorld, positionWorld, pow, reflectVector, smoothstep, vec3 } from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Atmosphere } from './atmosphereGpu';
import { PLANET_RADIUS } from './planet';
import { auroraLight } from './aurora';
import { flashLight, moonShade, nightUnderCloud, skyShade, sunShade } from './weather';
import { uniform } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/** The atmosphere the light nodes read (set once at boot, before the first frame is built). */
let atmo: Atmosphere | null = null;
export function useAtmosphere(a: Atmosphere): void {
  atmo = a;
}

/**
 * A directional light whose colour is filtered by the air at every lit point: golden where the sun is low,
 * gone on the night side. `worldDir` is the unit direction towards the light, in world space.
 */
export class SkyBodyLight extends THREE.DirectionalLight {
  readonly worldDir = new THREE.Vector3(0, 1, 0);
  /** Extra tint on top of the air's filtering (cool blue for the moon). */
  readonly tint = new THREE.Color(1, 1, 1);
  /** Step 100: the moon (the clouds of a weather front dim it less than the sun). */
  isMoon = false;
}

/** A light's shader values, made once: every lit material reads the same ones. */
function once<T>(cache: WeakMap<object, T>, light: object, make: () => T): T {
  let v = cache.get(light);
  if (!v) cache.set(light, (v = make()));
  return v;
}
const bodyU = new WeakMap<object, { dir: N; tint: N }>(), skyU = new WeakMap<object, Record<'sun' | 'moon' | 'moonScale' | 'floor' | 'fill' | 'nightFill' | 'nightFigures' | 'nightRim', N>>();

class SkyBodyLightNode extends THREE.DirectionalLightNode {
  static get type(): string {
    return 'SkyBodyLightNode';
  }
  override setupDirect(): { lightDirection: N; lightColor: N } {
    const light = this.light as SkyBodyLight;
    const { dir, tint } = once(bodyU, light, () => ({ dir: uniform(light.worldDir), tint: uniform(light.tint) }));
    const trans = atmo ? atmo.transmittanceAt(positionWorld, dir) : vec3(1);
    const lightColor = (this as unknown as { colorNode: N }).colorNode.mul(trans).mul(tint).mul(light.isMoon ? moonShade() : sunShade());
    // The lighting model wants the direction in view space.
    const lightDirection = cameraViewMatrix.transformDirection(dir);
    return { lightDirection, lightColor };
  }
}
SkyBodyLight.registerNode(SkyBodyLightNode as unknown as typeof THREE.DirectionalLightNode);

/**
 * Ambient light from the sky (and a little from the ground), for every point on the planet: blue-ish from
 * above, warmer from the sun's side, fading through dusk to the moon's faint sky at night. Also a cheap sky
 * reflection for shiny surfaces (wet sand). Ambient occlusion applies to both.
 */
export class SkyLight extends THREE.AmbientLight {
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  readonly moonDir = new THREE.Vector3(0, -1, 0);
  /** Moon sky light relative to the sun's (step 21: a little more, so night shapes read). */
  moonScale = 0.045;
  /**
   * Fill strength of the sky light (1 = physical). Below 1 for the style bible's deeper, cooler shadows
   * against warm sunlit ground.
   */
  fill = 0.6;
  /** A floor so the darkest night is still readable (deep blue). */
  readonly nightFloor = new THREE.Color(0.015, 0.023, 0.05); // step 8 / step 21: moonlit blue, so the night reads (r2-2)
  /**
   * Step 153: midnight blue. Extra soft light over the night side only (nightAt), a little stronger on ground that faces
   * the sky, so the player always sees the land, the people and the buildings. The day is untouched.
   */
  readonly nightFill = new THREE.Color(0.085, 0.14, 0.3);
  /** Step 153: how much more of it people and buildings get (times their userData.nightRim). */
  nightFigures = 1.6;
  /**
   * Step 21: a cool moonlit rim on people, buildings and posts at night (materials with userData.nightRim), so
   * their outlines stand out from the dark ground. Fades in only where the sun is down at that point.
   */
  readonly nightRim = new THREE.Color(0.1, 0.16, 0.32);
}

/** Step 153: how much it is night at a world position, given the sun's direction: 0 by day, 1 once the sun is well down. */
export function nightAt(p: N, sun: N): N {
  return smoothstep(NIGHT_FROM, NIGHT_FULL, dot(p.normalize(), sun));
}
/** The same, in plain numbers (sin of the sun's height at the place). */
export const NIGHT_FROM = 0.06, NIGHT_FULL = -0.16;

class SkyLightNode extends THREE.AnalyticLightNode<THREE.AmbientLight> {
  static get type(): string {
    return 'SkyLightNode';
  }
  override setup(builder: N): null {
    if (!atmo) return null;
    const light = this.light as unknown as SkyLight;
    const { sun, moon, moonScale, floor, fill, nightFill, nightFigures, nightRim } = once(skyU, light, () => ({
      sun: uniform(light.sunDir), moon: uniform(light.moonDir), moonScale: uniform(light.moonScale), floor: uniform(light.nightFloor),
      fill: uniform(light.fill), nightFill: uniform(light.nightFill), nightFigures: uniform(light.nightFigures), nightRim: uniform(light.nightRim),
    }));
    const n = normalWorld;
    const p = positionWorld;
    const irr = atmo
      .skyIrradiance(p, n, sun)
      .add(atmo.skyIrradiance(p, n, moon).mul(moonScale).mul(vec3(0.7, 0.82, 1.15)))
      .mul(fill)
      .mul(skyShade()) // step 100: under a weather front (never below the night's floor)
      .add(floor)
      .add(flashLight(p)) // step 156: lightning
      .add(auroraLight(p)) // step 285: the northern lights' glow
      .add(nightFill.mul(nightUnderCloud()).mul(nightAt(p, sun)).mul(dot(n, p.normalize()).mul(0.3).add(0.7)));
    builder.context.irradiance.addAssign(irr);
    if (builder.material?.userData?.nightRim) {
      // Step 21: the moonlit rim: grazing the silhouette (as the camera sees it), only on the night side.
      const v = cameraPosition.sub(p).normalize();
      const edge = pow(float(1).sub(clamp(dot(n, v), 0, 1)), 2.5);
      const dark = clamp(float(0.06).sub(dot(p.normalize(), sun)).div(0.16), 0, 1);
      const rimK = float(builder.material.userData.nightRim);
      // Step 153: and a little more of the night's soft light, so people and buildings stand out from the land.
      builder.context.irradiance.addAssign(nightFill.mul(nightUnderCloud()).mul(nightAt(p, sun)).mul(rimK).mul(nightFigures));
      builder.context.irradiance.addAssign(nightRim.mul(edge.mul(dark).mul(rimK).mul(1.6)));
    }
    // The sea reflects the real sky itself (sea.ts).
    if (builder.material?.userData?.ownSkyReflection) return null;
    // Specular: the sky's average radiance in the reflected direction (irradiance / pi), a cheap stand-in.
    const r = reflectVector; // world space
    const rad = atmo.skyIrradiance(p, r, sun).add(atmo.skyIrradiance(p, r, moon).mul(moonScale)).mul(fill).mul(skyShade()).add(floor).mul(1 / Math.PI);
    builder.context.radiance.addAssign(rad);
    return null;
  }
}
SkyLight.registerNode(SkyLightNode as unknown as typeof THREE.AmbientLightNode);

/**
 * Cascaded shadow maps for the sun: three 2048 cascades around the camera, soft-filtered, fading into each
 * other. Their reach follows the zoom (maxFar), so at the far zoom the last cascade covers the visible planet
 * and hills still cast long shadows at low sun. Cascades snap to whole shadow texels, so edges do not swim.
 */
export function setupSunShadows(sun: SkyBodyLight, quality: 'low' | 'high' = 'high'): CSMShadowNode {
  sun.castShadow = true;
  const sh = sun.shadow;
  // Step 18: the Low shadow setting (weak graphics chips): two 1024 cascades in place of three 2048.
  const size = quality === 'low' ? 1024 : 2048;
  sh.mapSize.set(size, size);
  // Depth range from the planet's size: the light camera starts a planet radius towards the sun (lightMargin) and
  // reaches across the planet and the widest cascade (3.4 R: 680 m at 200 m radius, 2,400 m at 700 m).
  sh.camera.near = 1;
  sh.camera.far = 3.4 * PLANET_RADIUS;
  sh.bias = -0.05 / sh.camera.far; // 5 cm of depth on the first cascade (CSM scales it per cascade)
  sh.normalBias = 0.06; // metres along the normal: stops acne on slopes without lifting shadows off feet
  sh.radius = 2;
  const csm = new CSMShadowNode(sun, { cascades: quality === 'low' ? 2 : 3, maxFar: 2 * PLANET_RADIUS, mode: 'practical', lightMargin: PLANET_RADIUS });
  csm.fade = true;
  sh.shadowNode = csm;
  return csm;
}

/**
 * Normal bias per cascade in shadow texels: a fixed bias that suits the sharp first cascade leaves the coarse
 * far ones covered in acne when the sun is low (flat ground at a 3° sun changes depth ~19 texels per texel).
 * Call after csm.updateFrustums().
 */
export function scaleShadowBias(csm: CSMShadowNode, sunElevationSin: number): void {
  // 1.2 texels with the sun high; up to ~9 texels as it nears the horizon (checked at a 3° sunset on the RTX).
  const low = 1 - Math.min(1, Math.max(0, sunElevationSin) / 0.3);
  const texels = 1.2 + 10 * low * low;
  for (const l of csm.lights) {
    const cam = l.shadow!.camera as THREE.OrthographicCamera;
    const texel = (cam.right - cam.left) / l.shadow!.mapSize.width;
    l.shadow!.normalBias = Math.max(0.04, texel * texels);
  }
}
