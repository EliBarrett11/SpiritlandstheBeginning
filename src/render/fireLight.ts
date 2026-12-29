import * as THREE from 'three/webgpu';
import { If, Loop, diffuseColor, dot, float, int, max, normalView, positionView, positionViewDirection, pow, roughness, vec3 } from 'three/tsl';
import { uniform, uniformArray } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/**
 * Step 8: the shared fire light. Every small light in the world (campfires, Hut doors, the Emberthrower's palms and
 * fireballs, the Shade's ground fires, the Spirit Circle, the Spiritcaller's spirit light) goes into one list; each
 * frame the CPU keeps the 32 nearest that can light what is on screen and writes them to one GPU buffer (view-space
 * position and range, colour). One light node, reached by every lit material, adds them all in a loop: a soft
 * wrapped diffuse, a small specular glint (wet sand, the sea) and a warm rim on skin and hide.
 *
 * Falloff: (1 - (d/r)^4)^2 / (d^2 + 1): physically close to 1/d^2 near the fire and exactly zero at the range r.
 */
export const MAX_FIRE_LIGHTS = 32;

export interface FireSource {
  /** World position (m). */
  x: number;
  y: number;
  z: number;
  /** Linear colour times intensity (at 1 m). */
  r: number;
  g: number;
  b: number;
  /** Range (m): the light is exactly zero beyond it. */
  range: number;
  /** Flicker amount 0..1 (0 = steady) and its seed (each fire flickers its own way). */
  flicker: number;
  seed: number;
}

/** The falloff the shader uses (also for tests): 0 at and beyond the range. */
export function fireFalloff(d: number, range: number): number {
  const q = d / range;
  if (q >= 1) return 0;
  const s = 1 - q * q * q * q;
  return (s * s) / (d * d + 1);
}

/** Flicker from three noise rates (smooth value noise in time), 1 +- amount. */
export function flickerAt(t: number, seed: number, amount: number): number {
  const n = (x: number): number => {
    const i = Math.floor(x), f = x - i;
    const h = (k: number): number => {
      const s = Math.sin((k + seed * 13.17) * 127.1) * 43758.5453;
      return s - Math.floor(s);
    };
    const u = f * f * (3 - 2 * f);
    return h(i) * (1 - u) + h(i + 1) * u;
  };
  const v = n(t * 2.1) * 0.5 + n(t * 5.3 + 7) * 0.3 + n(t * 11.7 + 3) * 0.2;
  return 1 + (v - 0.5) * 2 * amount;
}

export class FireLights extends THREE.AmbientLight {
  /** View-space position (xyz) and range (w) of each light in use. */
  readonly posRange: THREE.Vector4[] = Array.from({ length: MAX_FIRE_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 1));
  /** Colour times intensity (rgb). */
  readonly colour: THREE.Vector4[] = Array.from({ length: MAX_FIRE_LIGHTS }, () => new THREE.Vector4());
  readonly used_ = { value: 0 };
  /** Step 21: most lights used per frame (the Low graphics preset uses fewer: each costs every lit pixel). */
  limit = MAX_FIRE_LIGHTS;
  /** Strength of the warm rim on materials that ask for it (userData.fireRim). */
  rim = 0.6;
  /** Stats for the overlay. */
  stats = { candidates: 0, used: 0, culled: 0 };
  private readonly v = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private order: number[] = [];

  constructor() {
    super(0xffffff, 1);
    this.name = 'fire-lights';
  }

  /**
   * Picks the lights for this frame: drops those whose sphere of light is off screen or too far to matter, keeps the
   * 32 nearest to the camera, flickers them, and writes them in view space.
   */
  update(camera: THREE.PerspectiveCamera, sources: readonly FireSource[], t: number, maxDist = 220): void {
    camera.updateMatrixWorld();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m, camera.coordinateSystem);
    const cam = camera.position;
    const keep: number[] = [];
    const dist: number[] = [];
    for (let k = 0; k < sources.length; k++) {
      const s = sources[k];
      const d = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z);
      if (d - s.range > maxDist) continue;
      this.sphere.center.set(s.x, s.y, s.z);
      this.sphere.radius = s.range;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      keep.push(k);
      dist[k] = d;
    }
    keep.sort((a, b) => dist[a] - dist[b]);
    const n = Math.min(this.limit, MAX_FIRE_LIGHTS, keep.length);
    this.order = keep.slice(0, n);
    const view = camera.matrixWorldInverse;
    for (let i = 0; i < n; i++) {
      const s = sources[this.order[i]];
      const f = s.flicker ? flickerAt(t, s.seed, s.flicker) : 1;
      this.v.set(s.x, s.y, s.z).applyMatrix4(view);
      this.posRange[i].set(this.v.x, this.v.y, this.v.z, s.range);
      this.colour[i].set(s.r * f, s.g * f, s.b * f, 0);
    }
    this.used_.value = n;
    this.stats = { candidates: sources.length, used: n, culled: sources.length - n };
  }

  /** The sources used this frame (indices into the last list), nearest first. */
  used(): readonly number[] {
    return this.order;
  }
}

/** The lists as the shaders read them, made once: every lit material reads the same ones. */
const listU = new WeakMap<object, { P: N; C: N; count: N }>();

class FireLightsNode extends THREE.AnalyticLightNode<THREE.AmbientLight> {
  static get type(): string {
    return 'FireLightsNode';
  }
  override setup(builder: N): null {
    const light = this.light as unknown as FireLights;
    const ud = builder.material?.userData ?? {};
    // Only lit surfaces (standard and physical materials); unlit ones (smoke, particles, the sky) do their own.
    if (ud.noFireLight || !builder.material?.isMeshStandardNodeMaterial) return null;
    let u = listU.get(light);
    if (!u) listU.set(light, (u = {
      P: uniformArray(light.posRange, 'vec4'),
      C: uniformArray(light.colour, 'vec4'),
      count: uniform(light.used_.value, 'int').onRenderUpdate(() => light.used_.value),
    }));
    const { P, C, count } = u;
    const rimK = ud.fireRim ? float(light.rim * ud.fireRim) : null;
    const nV = normalView;
    const pV = positionView;
    const vV = positionViewDirection;
    const rough = roughness;
    const diffuse = vec3(0).toVar();
    const spec = vec3(0).toVar();
    // Shininess from roughness (Blinn-Phong): wet sand and the sea glint, dry earth barely.
    const shin = float(2).div(max(rough.mul(rough).mul(rough).mul(rough), 0.002)).sub(2).clamp(1, 2048); // (at 0, pow(0, 0) is no number: black patches on rough cloth turned from the light)
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const pr = P.element(i);
      const L = pr.xyz.sub(pV);
      const d2 = dot(L, L);
      const q = d2.div(pr.w.mul(pr.w));
      // Most pixels are out of range of most lights (a Hut door reaches ~6 m): skip the rest of the work for them.
      If(q.lessThan(1), () => {
      const s = float(1).sub(q.mul(q));
      const att = s.mul(s).div(d2.add(1));
      const l = L.mul(d2.max(1e-6).inverseSqrt());
      const ndl = dot(nV, l);
      // Wrapped diffuse: fire light reaches a little round the side (soft, never a hard terminator).
      const wrap = ndl.add(0.3).div(1.3).max(0);
      const c = C.element(i).xyz.mul(att);
      diffuse.addAssign(c.mul(wrap));
      const h = l.add(vV).normalize();
      const sp = pow(dot(nV, h).clamp(1e-4, 1), shin).mul(shin.add(8).mul(1 / (8 * Math.PI))).mul(ndl.max(0)).mul(0.04);
      spec.addAssign(c.mul(sp));
      if (rimK) {
        // Warm rim: light grazing the silhouette from behind (skin and hide lit by the fire beyond them).
        const back = dot(l, vV).negate().add(0.35).max(0);
        const edge = pow(float(1).sub(dot(nV, vV).clamp(0, 1)), 3);
        diffuse.addAssign(c.mul(back.mul(edge).mul(rimK)));
      }
      });
    });
    const ctx = builder.context;
    ctx.reflectedLight.directDiffuse.addAssign(diffuse.mul(diffuseColor.rgb).mul(1 / Math.PI));
    ctx.reflectedLight.directSpecular.addAssign(spec);
    return null;
  }
}
FireLights.registerNode(FireLightsNode as unknown as typeof THREE.AmbientLightNode);

/** Layer of the objects that cast the campfire's shadow (nearby buildings and people). */
export const FIRE_SHADOW_LAYER = 3;

/**
 * Step 8: real shadows from one campfire, the nearest within reach of the camera (~55 m): a point light with a
 * small cube shadow map (512, 16 m far) over the casters on FIRE_SHADOW_LAYER. That fire is lit by this light, not
 * the shared list (the list's copy is taken out); the two cross-fade as the camera moves away, so nothing pops.
 * castShadow stays on all the time (turning it off and on rebuilds every lit shader); far away or by day the map
 * stops updating and the light goes dark.
 */
export class FireShadow {
  readonly light = new THREE.PointLight(0xffffff, 0, 14, 2);
  /** Weight of the shadowed light (0 = the list carries the fire, 1 = this light does). */
  weight = 0;
  /** Index (into the source list) of the fire this light stands for this frame, or -1. */
  index = -1;
  /** Per-frame flag for the budget overlay. */
  on = false;
  /** A flash that has the light to itself while it lasts (Sky Spear's strike): its shadows reach over the whole hillside. */
  flash: FireSource | null = null;

  constructor(mapSize = 512, readonly reach = 55) {
    const l = this.light;
    l.name = 'campfire-shadow-light';
    l.castShadow = true;
    l.shadow.mapSize.set(mapSize, mapSize);
    l.shadow.camera.near = 0.25;
    l.shadow.camera.far = 16;
    l.shadow.bias = -0.002;
    l.shadow.normalBias = 0.03;
    l.shadow.radius = 2;
    l.shadow.camera.layers.mask = 1 << FIRE_SHADOW_LAYER;
    l.shadow.autoUpdate = false;
  }

  /**
   * Takes the nearest campfire (`fires`: indices into `sources`) to the camera, within reach, and
   * moves the light there; fades its weight from full at reach - 20 m to zero at reach. Scales the list's copy by
   * 1 - weight. t: time (s) for the flicker.
   */
  update(target: THREE.Vector3, sources: FireSource[], fires: readonly number[], t: number): void {
    if (this.flash) {
      const s = this.flash, l = this.light, peak = Math.max(s.r, s.g, s.b, 1e-6);
      this.weight = 0;
      this.index = -1;
      this.on = l.shadow.autoUpdate = true;
      l.color.setRGB(s.r / peak, s.g / peak, s.b / peak);
      l.intensity = peak;
      l.distance = l.shadow.camera.far = s.range;
      l.position.set(s.x, s.y, s.z);
      return;
    }
    let best = -1, bd = Infinity;
    for (const k of fires) {
      const s = sources[k];
      const d = Math.hypot(s.x - target.x, s.y - target.y, s.z - target.z);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    const w = best < 0 ? 0 : Math.min(1, Math.max(0, (this.reach - bd) / 20));
    this.weight = w;
    this.index = w > 0 ? best : -1;
    this.on = w > 0;
    const l = this.light;
    l.shadow.autoUpdate = w > 0;
    if (w <= 0) {
      l.intensity = 0;
      return;
    }
    const s = sources[best];
    const f = flickerAt(t, s.seed, s.flicker);
    const peak = Math.max(s.r, s.g, s.b);
    l.color.setRGB(s.r / peak, s.g / peak, s.b / peak);
    // three's point light: intensity in candela, falloff 1/d^2 cut off at distance (like the list's, near enough).
    l.intensity = peak * f * w;
    l.distance = s.range;
    l.position.set(s.x, s.y, s.z);
    l.shadow.camera.far = Math.max(4, s.range);
    // The shared list keeps the rest of this fire's light.
    s.r *= 1 - w;
    s.g *= 1 - w;
    s.b *= 1 - w;
  }
}
