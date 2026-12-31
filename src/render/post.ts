import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { ao as aoRaw } from 'three/addons/tsl/display/GTAONode.js';
import { denoise as denoiseRaw } from 'three/addons/tsl/display/DenoiseNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { Atmosphere } from './atmosphereGpu';
import { cloudNode } from './clouds';
import { auroraU } from './aurora';
import { curtainU } from './rainCurtain';
import { sandU } from './sandWall';
import { pictureBend } from './blast';
import { dusked } from './eclipse';
import { pictureDepth } from './pictureDepth';
import { fogPicture, fogU, setCardFog } from './fogTint';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const ao = aoRaw as any;
const denoise = denoiseRaw as any;
const { builtinAOContext, convertToTexture, cubeTexture, dot, float, getViewPosition, length, max, mix, mrt, output, pass, screenSize, screenUV, sin, smoothstep, time, uniform, vec2, vec3, vec4 } = TSL as any;

/**
 * Step 22: the hover outline. Materials of people and buildings write 1 into the scene pass's 'outline' target on the
 * pixels of the thing under the cursor (their mrtNode, see outlineMask); everything else writes 0. The post chain draws
 * a line round the edge of that mask in this colour (linear, before tone mapping; main sets it per frame).
 */
export const outlineU = {
  color: uniform(new THREE.Vector3(1, 1, 1)),
  on: uniform(0),
  /** Line width, px. */
  width: uniform(2),
};
/** A material's outline mask output: flag (0 or 1, a node) where this fragment belongs to the hovered thing. */
export function outlineMask(flag: N): N {
  return mrt({ outline: vec4(flag, 0, 0, 1) });
}

/**
 * Step 8: the grade for the time of day, one row per moment, blended by the sun's height where the camera looks
 * (sin of its elevation): golden hour, sunset, blue hour, night. Exposure eases towards the row's (slow adaptation).
 * moonlit (step 153): how far dark things turn to moonlight's blue (grass by night is not green to the eye); firelight and
 * the reds of cloth and paint keep their colour. shadows / highs: tints; sat: saturation; gamma: contrast about mid grey; bloom: bloom strength.
 */
export interface GradeRow { mu: number; exposure: number; shadows: [number, number, number]; highs: [number, number, number]; sat: number; gamma: number; bloom: number; moonlit: number }
export const GRADE_TABLE: GradeRow[] = [
  // Step 21: moonlit nights: a little brighter, bluer shadows; fire-lit highlights stay warm so torches read.
  // Step 153: midnight blue, not black: the shadows lean further to blue and the contrast is softer.
  { mu: -0.3, exposure: 2.15, shadows: [0.68, 0.9, 1.5], highs: [1.12, 1.0, 0.84], sat: 0.95, gamma: 1, bloom: 0.6, moonlit: 0.4 },
  { mu: -0.12, exposure: 2.15, shadows: [0.7, 0.91, 1.46], highs: [1.14, 1.0, 0.82], sat: 0.98, gamma: 1.01, bloom: 0.55, moonlit: 0.38 },
  { mu: -0.04, exposure: 2.2, shadows: [0.84, 0.95, 1.2], highs: [1.2, 0.99, 0.76], sat: 1.12, gamma: 1.08, bloom: 0.45, moonlit: 0.2 },
  { mu: 0.02, exposure: 2.7, shadows: [0.88, 0.95, 1.12], highs: [1.3, 0.98, 0.64], sat: 1.24, gamma: 1.1, bloom: 0.45, moonlit: 0 },
  { mu: 0.12, exposure: 3.0, shadows: [0.9, 0.97, 1.08], highs: [1.22, 1.0, 0.72], sat: 1.18, gamma: 1.1, bloom: 0.45, moonlit: 0 },
  { mu: 0.35, exposure: 3.2, shadows: [0.92, 0.99, 1.06], highs: [1.12, 1.01, 0.82], sat: 1.12, gamma: 1.1, bloom: 0.45, moonlit: 0 },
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
  return { mu, exposure: l(a.exposure, b.exposure), shadows: l3(a.shadows, b.shadows), highs: l3(a.highs, b.highs), sat: l(a.sat, b.sat), gamma: l(a.gamma, b.gamma), bloom: l(a.bloom, b.bloom), moonlit: l(a.moonlit, b.moonlit) };
}

/** The grade's live values (main.ts sets them each frame from gradeAt). */
/**
 * Step 8: heat shimmer over the nearest campfire (close zoom only): screen position of the air above the flames
 * (uv), its radius (uv, vertical) and strength. A wobble of the picture there, nothing else.
 */
/**
 * Step 81: desert heat haze: on Sunscar ground by day the far land wobbles a little (beyond ~45 m, not the sky).
 * main.ts sets the strength (0 elsewhere, at night and from high up).
 */
export const heatU = { strength: uniform(0) };
/**
 * Step 83: jungle mist: over Greenwild the air is thick and wet, so the land beyond ~12 m fades into a soft mist
 * (thicker at dawn, dusk and night). main.ts sets the strength (0 elsewhere and from high up) and the mist's colour.
 */
export const jungleMistU = { strength: uniform(0), colour: uniform(new THREE.Color(0.6, 0.66, 0.62)) };

/** Step 101: in the rain the far land fades into grey (beyond `from` metres; the land looked at stays clear). main.ts sets both. */
export const rainMistU = { strength: uniform(0), from: uniform(40), reach: uniform(200), colour: uniform(new THREE.Color(0.5, 0.53, 0.56)) };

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
  moonlit: uniform(0),
  moonBlue: uniform(new THREE.Vector3(0.52, 0.94, 2.0)),
};

/**
 * Step 14c: the fog of war over the picture. Each pixel's ground point (from the depth prepass) looks up the fog map:
 * seen now as it is; explored but not seen now darker and greyer; never seen (step 219) only the shape of the land. The sky is left alone.
 * `on` 0 switches it off (the viewers, ?fog=0).
 */
export { fogU };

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
  /** Step 219: the ground's heights (sea.ts), for the shape of land never seen. */
  private fogHeights: THREE.CubeTexture | null = null;
  /** Step 101: the weather's clouds, drawn small. */
  private clouds: N | null = null;
  /** Step 102: the people's outlines laid over the clouds. */
  private overClouds: N | null = null;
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
    pictureDepth.node = depth;

    this.aoNode = ao(depth, null, this.preCamera);
    this.aoNode.resolutionScale = 0.5;
    this.aoNode.samples.value = 12;
    this.aoNode.distanceExponent.value = 1.2;
    this.aoNode.thickness.value = 1.5;
    this.aoNode.scale.value = 1.0;
    // Denoised at half resolution too (a texture of its own, so the scene can sample it per pixel).
    this.aoTexture = convertToTexture(denoise(this.aoNode.getTextureNode(), depth, null, this.preCamera));
    this.aoTexture.setResolutionScale(0.5);
    setUpOnce(this.aoNode, () => this.aoNode.getTextureNode());
    setUpOnce(this.aoTexture, (b) => THREE.TextureNode.prototype.setup.call(this.aoTexture, b));

    this.scenePass = pass(scene, camera);
    // (Transparent things write alpha 0 there, so smoke or sparks in front never cut the mask.)
    const sceneMrt = mrt({ output, outline: vec4(0, 0, 0, 0) });
    sceneMrt.setBlendMode('outline', new THREE.BlendMode(THREE.MaterialBlending));
    this.scenePass.setMRT(sceneMrt);
    this.scenePass.getTexture('outline').type = THREE.UnsignedByteType;
    const color = this.scenePass.getTextureNode('output');
    // Threshold in scene units (before exposure): lit ground is about 1-2, the sun disc 60, glints 5-20.
    this.bloomNode = bloom(color, 0.35, 0.45, 4.0);
    // Step 8: the threshold follows the exposure at night (fires and the spirit glow feed it softly).
    this.bloom = this.bloomNode;
    this.apply();
  }

  /** Step 14c: the fog map to darken the picture by (null: none). */
  setFog(cube: THREE.CubeTexture | null, heights: THREE.CubeTexture | null = null): void {
    this.fogCube = cube;
    this.fogHeights = heights;
    setCardFog(cube);
    this.apply();
  }

  /** Step 101: draws the weather's clouds from now on (matches with weather; clouds.ts cloudU switches them per frame). */
  addClouds(atmo: Atmosphere, people: THREE.Scene, heights: THREE.CubeTexture): void {
    if (this.clouds) return;
    this.clouds = convertToTexture(cloudNode(this.depthNode, atmo, heights));
    this.clouds.setResolutionScale(0.4);
    this.overClouds = pass(people, this.mainCamera, { samples: 0 });
    this.overClouds.setResolutionScale(0.6);
    this.apply();
  }

  /** Step 37: the depth prepass's resolution (0.5 on the Lowest preset, where only the fog of war reads it). */
  setPrepassScale(k: number): void {
    if (this.prePass.getResolutionScale() !== k) this.prePass.setResolutionScale(k);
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
    // Step 81: desert heat haze over the far land.
    const hdz = this.depthNode.sample(screenUV).r;
    const hd = length(getViewPosition(screenUV, hdz, fogU.projInv));
    const hm = smoothstep(45, 120, hd).mul(float(1).sub(smoothstep(0.99995, 1.0, hdz))).mul(heatU.strength);
    const hoff = vec2(sin(screenUV.y.mul(420).sub(t.mul(0.37))).add(sin(screenUV.y.mul(250).add(screenUV.x.mul(70)).sub(t.mul(0.23)))), sin(screenUV.x.mul(300).sub(t.mul(0.3))).mul(0.4)).mul(hm).mul(0.0007);
    // A spell's front bends the air as it runs over the ground (blast.ts).
    const boff = pictureBend(fogU.camWorld.mul(vec4(getViewPosition(screenUV, hdz, fogU.projInv), 1)).xyz, screenUV);
    let color: N = raw.sample(screenUV.add(off).add(hoff).add(boff));
    // (The dark under Shadow Host's black moon: eclipse.ts.)
    color = vec4(dusked(color.rgb, fogU.camWorld.mul(vec4(getViewPosition(screenUV, hdz, fogU.projInv), 1)).xyz), color.a);
    // Step 83: jungle mist over the land (not the sky), deepening with distance.
    const mm = smoothstep(20, 220, hd).mul(float(1).sub(smoothstep(0.99995, 1.0, hdz))).mul(jungleMistU.strength);
    color = vec4(mix(color.rgb, jungleMistU.colour, mm), color.a);
    // Step 101: rain in the distance.
    const rm = smoothstep(rainMistU.from, rainMistU.from.add(rainMistU.reach), hd).mul(float(1).sub(smoothstep(0.99995, 1.0, hdz))).mul(rainMistU.strength);
    color = vec4(mix(color.rgb, rainMistU.colour, rm), color.a);
    let bloomK: N = float(1);
    if (this.fogCube && this.fogHeights) {
      const dz = this.depthNode.sample(screenUV).r;
      const vp = getViewPosition(screenUV, dz, fogU.projInv);
      const wp = fogU.camWorld.mul(vec4(vp, 1)).xyz;
      const f = cubeTexture(this.fogCube, wp).r;
      const sky = smoothstep(0.99995, 1.0, dz);
      const fl = fogPicture(color.rgb, f, wp, sky, this.scenePass.getTextureNode('outline').sample(screenUV), this.fogHeights).toVar();
      color = vec4(fl.rgb, color.a);
      // Bloom from fires in the fog is dimmed the same way (no glow gives away what you cannot see).
      bloomK = fl.a;
    }
    // Step 101: the clouds, over everything (the fog of war too: a front can be seen coming).
    if (this.clouds) {
      // (Step 281: in a wall of sand, under northern lights and in curtains of rain, the small picture's grain is smoothed over: four looks, a texel apart. Else one place.)
      const s = sandU.what.x.add(auroraU.what.z).add(curtainU.what.x).greaterThan(0.01).select(1, 0), px1 = vec2(s, s).div(screenSize.mul(0.4)).toVar();
      let c: N = vec4(0);
      for (const [x, y] of [[-0.9, -0.3], [0.3, -0.9], [0.9, 0.3], [-0.3, 0.9]]) c = c.add(this.clouds.sample(screenUV.add(px1.mul(vec2(x, y)))).mul(0.25));
      c = c.toVar();
      color = vec4(color.rgb.mul(float(1).sub(c.a)).add(c.rgb), color.a);
      bloomK = bloomK.mul(float(1).sub(c.a));
      // Step 102: the people under a cloud, as far as the cloud hides them (seeThrough.ts; already times its alpha).
      const p = this.overClouds.getTextureNode('output').sample(screenUV);
      color = vec4(color.rgb.mul(float(1).sub(p.a.mul(c.a))).add(p.rgb.mul(c.a)), color.a);
    }
    const withBloom: N = effects.bloom ? color.add(this.bloomNode.mul(bloomK)) : color;
    const graded: N = effects.grade ? grade(withBloom) : withBloom;
    // Step 22: the hover outline: outside the hovered shape, within `width` px of it (8 taps, a soft outer edge).
    const mask = this.scenePass.getTextureNode('outline');
    const px = vec2(outlineU.width, outlineU.width).div(screenSize);
    const inside = mask.sample(screenUV).r;
    let near: N = float(0), far: N = float(0);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
      near = max(near, mask.sample(screenUV.add(px.mul(vec2(x, y)))).r);
      far = max(far, mask.sample(screenUV.add(px.mul(vec2(x, y)).mul(1.8))).r);
    }
    const edge = max(near, far.mul(0.45)).mul(float(1).sub(inside)).mul(outlineU.on);
    this.pipeline.outputNode = vec4(mix(graded.rgb, outlineU.color, edge), 1);
    this.pipeline.needsUpdate = true;
  }

  /**
   * Builds the pipelines of everything visible in the scene for this chain's own passes (their render targets, MSAA,
   * outline mask and ambient shade), as render() will ask for them. Nothing of it is drawn.
   */
  async compile(renderer: THREE.WebGPURenderer): Promise<void> {
    await this.scenePass.compileAsync(renderer);
    const { scene, overrideMaterial } = this.prePass;
    const was = scene.overrideMaterial;
    scene.overrideMaterial = overrideMaterial;
    // (Everything is listed before the first wait, so the scene has its own materials back at once.)
    const done = this.prePass.compileAsync(renderer);
    scene.overrideMaterial = was;
    await done;
  }

  render(): void {
    this.preCamera.copy(this.mainCamera, false);
    this.preCamera.layers.set(0);
    // (The inverse projection is also the heat haze's, so both are kept up to date with or without fog.)
    fogU.projInv.value.copy(this.mainCamera.projectionMatrixInverse);
    fogU.camWorld.value.copy(this.mainCamera.matrixWorld);
    this.pipeline.render();
  }
}

/**
 * Step 267: three.js makes the soft shading's own shaders again each time any lit thing's shader is built, since it reads
 * the shading (a third of a second in the middle of a spell). They never differ, so the first ones are kept.
 */
function setUpOnce(node: N, again: (builder: unknown) => unknown): void {
  const first = node.setup;
  let done = false;
  node.setup = (builder: unknown): unknown => {
    if (done) return again(builder);
    done = true;
    return first.call(node, builder);
  };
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
  // Step 153: by night, dark things turn blue in the moonlight, except where they are redder than green (firelight, red cloth).
  const cool = float(1).sub(smoothstep(0.8, 1.8, rgb.r.div(rgb.g.max(1e-4))));
  const lit: N = mix(rgb, gradeU.moonBlue.mul(lum), shadows.mul(cool).mul(gradeU.moonlit));
  let g: N = lit.mul(mix(vec3(1), gradeU.shadows, shadows));
  g = g.mul(mix(vec3(1), gradeU.highs, highs));
  // A little richer colour and contrast (before the tone curve, in linear light: a gentle power about mid grey).
  const l2 = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l2), g, gradeU.sat);
  g = g.max(0).div(0.18).pow(vec3(gradeU.gamma)).mul(0.18);
  return vec4(g, 1);
}
