import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { ao as aoRaw } from 'three/addons/tsl/display/GTAONode.js';
import { denoise as denoiseRaw } from 'three/addons/tsl/display/DenoiseNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const ao = aoRaw as any;
const denoise = denoiseRaw as any;
const { builtinAOContext, convertToTexture, cubeTexture, dot, float, getViewPosition, length, mix, pass, screenUV, sin, smoothstep, time, uniform, vec2, vec3, vec4 } = TSL as any;

/**
 * Step 8: the grade for the time of day, one row per moment, blended by the sun's height where the camera looks
 * (sin of its elevation): golden hour, sunset, blue hour, night. Exposure eases towards the row's (slow adaptation).
 * shadows / highs: tints; sat: saturation; gamma: contrast about mid grey; bloom: bloom strength.
 */
export interface GradeRow { mu: number; exposure: number; shadows: [number, number, number]; highs: [number, number, number]; sat: number; gamma: number; bloom: number }
export const GRADE_TABLE: GradeRow[] = [
  { mu: -0.3, exposure: 1.8, shadows: [0.78, 0.95, 1.32], highs: [1.16, 1.0, 0.8], sat: 1.02, gamma: 1.06, bloom: 0.55 },
  { mu: -0.12, exposure: 1.85, shadows: [0.8, 0.95, 1.28], highs: [1.16, 1.0, 0.8], sat: 1.05, gamma: 1.06, bloom: 0.5 },
  { mu: -0.04, exposure: 2.2, shadows: [0.84, 0.95, 1.2], highs: [1.2, 0.99, 0.76], sat: 1.12, gamma: 1.08, bloom: 0.45 },
  { mu: 0.02, exposure: 2.7, shadows: [0.88, 0.95, 1.12], highs: [1.3, 0.98, 0.64], sat: 1.24, gamma: 1.1, bloom: 0.45 },
  { mu: 0.12, exposure: 3.0, shadows: [0.9, 0.97, 1.08], highs: [1.22, 1.0, 0.72], sat: 1.18, gamma: 1.1, bloom: 0.45 },
  { mu: 0.35, exposure: 3.2, shadows: [0.92, 0.99, 1.06], highs: [1.12, 1.01, 0.82], sat: 1.12, gamma: 1.1, bloom: 0.45 },
];

/** The table's row for a sun height (smoothly blended between rows). */
export function gradeAt(mu: number): GradeRow {
  const T = GRADE_TABLE;
  if (mu <= T[0].mu) return T[0];
  if (mu >= T[T.length - 1].mu) return T[T.length - 1];
  let k = 0;
  while (mu > T[k + 1].mu) k++;
  const a = T[k], b = T[k + 1];
  let t = (mu - a.mu) / (b.mu - a.mu);
  t = t * t * (3 - 2 * t);
  const l = (x: number, y: number): number => x + (y - x) * t;
  const l3 = (x: number[], y: number[]): [number, number, number] => [l(x[0], y[0]), l(x[1], y[1]), l(x[2], y[2])];
  return { mu, exposure: l(a.exposure, b.exposure), shadows: l3(a.shadows, b.shadows), highs: l3(a.highs, b.highs), sat: l(a.sat, b.sat), gamma: l(a.gamma, b.gamma), bloom: l(a.bloom, b.bloom) };
}

/** The grade's live values (main.ts sets them each frame from gradeAt). */
/**
 * Step 8: heat shimmer over the nearest campfire (close zoom only): screen position of the air above the flames
 * (uv), its radius (uv, vertical) and strength. A wobble of the picture there, nothing else.
 */
export const shimmerU = {
  at: uniform(new THREE.Vector2(0.5, 0.5)),
  radius: uniform(0.05),
  strength: uniform(0),
  aspect: uniform(16 / 9),
};

export const gradeU = {
  shadows: uniform(new THREE.Vector3(0.92, 0.99, 1.06)),
  highs: uniform(new THREE.Vector3(1.12, 1.01, 0.82)),
  sat: uniform(1.12),
  gamma: uniform(1.1),
};

/**
 * Step 14c: the fog of war over the picture. Each pixel's ground point (from the depth prepass) looks up the fog map:
 * seen now as it is; explored but not seen now darker and greyer; never seen almost black. The sky is left alone.
 * `on` 0 switches it off (the viewers, ?fog=0).
 */
export const fogU = {
  on: uniform(0),
  projInv: uniform(new THREE.Matrix4()),
  camWorld: uniform(new THREE.Matrix4()),
};

export interface Effects {
  ao: boolean;
  bloom: boolean;
  grade: boolean;
}

/**
 * The frame, pass by pass:
 *  1. Depth prepass (no colour, no MSAA): what ambient occlusion reads.
 *  2. Ambient occlusion (GTAO) at half resolution, then denoised. Its radius follows the zoom.
 *  3. The scene, 4x MSAA, with the AO applied to ambient (sky) light only, not to sunlight.
 *  4. Bloom on genuinely bright things only (sun disc, sun glints on wet sand): high threshold.
 *  5. Colour grade in linear light (warm highlights, slightly cool shadows, a touch less saturation),
 *     then AgX tone mapping with the exposure for the time of day, then sRGB.
 */
export class PostChain {
  readonly pipeline: THREE.RenderPipeline;
  private readonly prePass: N;
  private readonly mainCamera: THREE.PerspectiveCamera;
  private readonly preCamera: THREE.PerspectiveCamera;
  private readonly scenePass: N;
  private readonly aoNode: N;
  private readonly aoTexture: N;
  private readonly bloomNode: N;
  private readonly depthNode: N;
  private fogCube: THREE.CubeTexture | null = null;
  /** Step 8: the bloom (strength and threshold set per time of day). */
  bloom: N;
  readonly effects: Effects = { ao: true, bloom: true, grade: true };
  /** The main view's render target (draws into it, or into the canvas, count as the main view). */
  get mainTarget(): THREE.RenderTarget | null {
    return this.scenePass.renderTarget ?? null;
  }

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.pipeline = new THREE.RenderPipeline(renderer);

    // The prepass has its own copy of the camera that sees only layer 0 (solid things; cut-out cards are on layer 1).
    // A separate camera also keeps its render list apart from the scene pass's (it renders nested inside it).
    this.mainCamera = camera;
    this.preCamera = camera.clone();
    this.preCamera.layers.set(0);
    this.prePass = pass(scene, this.preCamera, { samples: 0 });
    const depthOnly = new THREE.MeshBasicNodeMaterial();
    depthOnly.colorWrite = false;
    this.prePass.overrideMaterial = depthOnly;
    const depth = this.prePass.getTextureNode('depth');
    this.depthNode = depth;

    this.aoNode = ao(depth, null, this.preCamera);
    this.aoNode.resolutionScale = 0.5;
    this.aoNode.samples.value = 12;
    this.aoNode.distanceExponent.value = 1.2;
    this.aoNode.thickness.value = 1.5;
    this.aoNode.scale.value = 1.0;
    // Denoised at half resolution too (a texture of its own, so the scene can sample it per pixel).
    this.aoTexture = convertToTexture(denoise(this.aoNode.getTextureNode(), depth, null, this.preCamera));
    this.aoTexture.setResolutionScale(0.5);

    this.scenePass = pass(scene, camera);
    const color = this.scenePass.getTextureNode('output');
    // Threshold in scene units (before exposure): lit ground is about 1-2, the sun disc 60, glints 5-20.
    this.bloomNode = bloom(color, 0.35, 0.45, 4.0);
    // Step 8: the threshold follows the exposure at night (fires and the spirit glow feed it softly).
    this.bloom = this.bloomNode;
    this.apply();
  }

  /** Step 14c: the fog map to darken the picture by (null: none). */
  setFog(cube: THREE.CubeTexture | null): void {
    this.fogCube = cube;
    this.apply();
  }

  /** Ambient occlusion radius in metres (call per frame with the camera height). */
  setAoRadius(m: number): void {
    this.aoNode.radius.value = m;
  }

  /** Switches effects on or off (the speed check measures what each costs). */
  setEffects(e: Partial<Effects>): void {
    Object.assign(this.effects, e);
    this.apply();
  }

  private apply(): void {
    const { effects } = this;
    this.scenePass.contextNode = effects.ao ? builtinAOContext(this.aoTexture.sample(screenUV).r) : null;
    const raw = this.scenePass.getTextureNode('output');
    // Heat shimmer: the picture wobbles in a tall oval above the campfire (rising, fading towards its edge).
    const d = screenUV.sub(shimmerU.at).mul(vec2(shimmerU.aspect, 0.55));
    const m = smoothstep(shimmerU.radius, shimmerU.radius.mul(0.3), length(d)).mul(shimmerU.strength);
    const t = time.mul(6.0);
    const off = vec2(sin(screenUV.y.mul(160).sub(t.mul(1.7))).mul(0.6).add(sin(screenUV.y.mul(95).add(screenUV.x.mul(60)).sub(t))), sin(screenUV.x.mul(120).sub(t.mul(1.3)))).mul(m).mul(0.0012);
    let color: N = raw.sample(screenUV.add(off));
    let bloomK: N = float(1);
    if (this.fogCube) {
      const dz = this.depthNode.sample(screenUV).r;
      const vp = getViewPosition(screenUV, dz, fogU.projInv);
      const wp = fogU.camWorld.mul(vec4(vp, 1)).xyz;
      const f = cubeTexture(this.fogCube, wp).r;
      const seen = smoothstep(0.62, 0.95, f);
      const known = smoothstep(0.08, 0.4, f);
      const rgb = color.rgb;
      const lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      const dim = mix(vec3(lum), rgb, 0.4).mul(0.42);
      const fogged = mix(rgb.mul(0.045), mix(dim, rgb, seen), known);
      const sky = smoothstep(0.99995, 1.0, dz);
      const k = fogU.on.mul(float(1).sub(sky));
      color = vec4(mix(rgb, fogged, k), color.a);
      // Bloom from fires in the fog is dimmed the same way (no glow gives away what you cannot see).
      bloomK = mix(float(1), mix(float(0.045), mix(float(0.42), float(1), seen), known), k);
    }
    const withBloom: N = effects.bloom ? color.add(this.bloomNode.mul(bloomK)) : color;
    this.pipeline.outputNode = effects.grade ? grade(withBloom) : withBloom;
    this.pipeline.needsUpdate = true;
  }

  render(): void {
    this.preCamera.copy(this.mainCamera, false);
    this.preCamera.layers.set(0);
    if (this.fogCube) {
      fogU.projInv.value.copy(this.mainCamera.projectionMatrixInverse);
      fogU.camWorld.value.copy(this.mainCamera.matrixWorld);
    }
    this.pipeline.render();
  }
}

/**
 * The colour grade, in linear light before tone mapping: towards the style bible's warm, earthy key art.
 * Highlights lean warm, shadows lean a little cool, and saturation comes down slightly.
 */
function grade(c: N): N {
  const rgb = c.rgb;
  const lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  const shadows = float(1).sub(smoothstep(0.02, 0.3, lum));
  const highs = smoothstep(0.25, 2.0, lum);
  // Cool, slightly teal shadows; golden light (style bible r1-1, r1-2). Step 8: by time of day (gradeU).
  let g: N = rgb.mul(mix(vec3(1), gradeU.shadows, shadows));
  g = g.mul(mix(vec3(1), gradeU.highs, highs));
  // A little richer colour and contrast (before the tone curve, in linear light: a gentle power about mid grey).
  const l2 = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l2), g, gradeU.sat);
  g = g.max(0).div(0.18).pow(vec3(gradeU.gamma)).mul(0.18);
  return vec4(g, 1);
}
