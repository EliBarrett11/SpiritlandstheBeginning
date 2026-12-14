import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { ao as aoRaw } from 'three/addons/tsl/display/GTAONode.js';
import { denoise as denoiseRaw } from 'three/addons/tsl/display/DenoiseNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const ao = aoRaw as any;
const denoise = denoiseRaw as any;
const { builtinAOContext, convertToTexture, dot, float, mix, pass, screenUV, smoothstep, vec3, vec4 } = TSL as any;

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
  private readonly graded: N;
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
    const c: N = color.add(this.bloomNode);
    this.graded = grade(c);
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
    const color = this.scenePass.getTextureNode('output');
    const withBloom: N = effects.bloom ? color.add(this.bloomNode) : color;
    this.pipeline.outputNode = effects.grade ? (effects.bloom ? this.graded : grade(withBloom)) : withBloom;
    this.pipeline.needsUpdate = true;
  }

  render(): void {
    this.preCamera.copy(this.mainCamera, false);
    this.preCamera.layers.set(0);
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
  // Cool, slightly teal shadows; golden light (style bible r1-1, r1-2).
  let g: N = rgb.mul(mix(vec3(1), vec3(0.92, 0.99, 1.06), shadows));
  g = g.mul(mix(vec3(1), vec3(1.12, 1.01, 0.82), highs));
  // A little richer colour and contrast (before the tone curve, in linear light: a gentle power about mid grey).
  const l2 = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l2), g, 1.12);
  g = g.max(0).div(0.18).pow(vec3(1.1)).mul(0.18);
  return vec4(g, 1);
}
