import * as THREE from 'three/webgpu';
import { getFile } from './getFile';
import {
  abs, attribute, batchColor, cameraPosition, cameraViewMatrix, clamp, cross, dot, float, floor, Fn, fract, fwidth,
  interleavedGradientNoise, length, log2, max, mix, normalize, positionGeometry, positionLocal, positionWorld, pow,
  screenCoordinate, select, sin, smoothstep, sqrt, texture, transformNormalToView, uniformArray, uv, varying,
  vec2, vec3, vec4, atan, asin, int, mod, min,
} from 'three/tsl';
import type { TreeList } from '../sim/trees';
import { GIANT, isElder, OLD_GIANT, SALTPALM, TREE_VARIANTS, WINDPINE } from '../sim/trees';
import { decodeBC1, decodeBC3, decodeBC5 } from './bcDecode';
import { PLANET_RADIUS } from './planet';
import { seaTime } from './sea';
import { sunShade, windBoost } from './weather';
import { leafMask } from './fogTint';
import { cubeToDir, dirToFace, type FaceST } from './terrainMath';
import { GRID_N } from '../sim/planetConstants';
import {
  buildAll, speciesSet, impostorBandColumns, IMPOSTOR_AZIMUTHS, IMPOSTOR_ELEVATIONS, IMPOSTOR_VIEWS, impostorLayout, impostorViewDir,
  treeScale, buildElder, ELDER, type CardInfo, type TreePart, type TreeShape,
} from './treeShapes';
import { fixedArray, uniform } from './sharedUniforms';
import { whirlPull } from './blast';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Trees (step 5a): every tree in the rules' list, drawn at three levels of detail.
 *  - Near (< NEAR_END m): full meshes, bark tubes and needle / leaf cards.
 *  - Mid (to MID_END m): simplified meshes, fewer and larger cards.
 *  - Far: impostors, one camera-facing card per tree from an atlas of views baked at load.
 * Levels cross-fade with a screen dither (no popping). Near and mid trees are two BatchedMeshes (bark, leaves)
 * whose instance slots are rewritten only when the camera has moved REBUILD_M; impostors are one instanced draw
 * for all trees, culled per tree in the vertex shader (far side of the planet, too near). Per frame the CPU only
 * sets a few uniforms.
 */
export const NEAR_END = 50;
export const NEAR_FADE = 12;
export const MID_END = 150;
export const MID_FADE = 30;
/** Step 77: where the mid level ends in use (MID_END; 90 m on the Lowest graphics preset, impostors beyond). */
export const uMidEnd = uniform(MID_END);
let midEndNow = MID_END;
const REBUILD_M = 6;
/** Rules cells per spatial bucket (about 39 m). */
// Step 44: 8 x 8 buckets per face on every planet size (13 cells each on the 200 m planet).
const BUCKETS = 8;
const BUCKET_CELLS = GRID_N / BUCKETS;
/** Trees sit this far into the ground (the root flare reaches 0.8 m below the origin, for slopes). */
const SINK_M = 0.12;
/** Spell book: seconds a Wildwood tree takes to grow to full size. */
const GROW_S = 2.5;
/** Wind: the same world direction the sea's ripples drift (src/render/sea.ts). */
export const WIND = new THREE.Vector3(0.55, 0.12, 0.4).normalize();
/**
 * Step 9a: trees drawn on their own (felled, falling, lying, stumps, saplings): instance slots after the normal ones,
 * two per tree (near and mid detail). Each has a row in uSpec, found from its batch colour's alpha (2 + row; normal
 * trees have alpha 1): x clip (keep local y above x; below -x if negative; 0 none), y wind (0..1), z the trimmed
 * side's angle in the tree's local x-z, w the local height above which that side's branches are trimmed (1e4 none).
 */
export const SPECIALS = 256;
const uSpec = uniformArray(Array.from({ length: SPECIALS }, () => new THREE.Vector4(0, 1, 0, 1e4)), 'vec4');
export interface TreeSpecial {
  /** Tree index. */
  k: number;
  m: THREE.Matrix4;
  clip: number;
  wind: number;
  trimA: number;
  trimY: number;
}

/** The special row of this instance (or -1), and what it keeps: clip, trimmed side. */
const specOf = (): N => uSpec.element(int(max((batchColor as N).a.sub(2).add(0.5), float(0))));
/** Wind multiplier: 1 for normal trees. */
const specWind = (): N => select(batchColor.a.greaterThan(1.5), specOf().y, float(1));
/** Whether this fragment is kept (clip and trim), from the local (shape) position. */
const specKeep = (lp: N): N => {
  const sp = specOf();
  const isSpec = batchColor.a.greaterThan(1.5);
  const clipOk: N = select(sp.x.greaterThan(0), lp.y.greaterThan(sp.x), select(sp.x.lessThan(0), lp.y.lessThan(sp.x.negate()), lp.y.greaterThan(-100)));
  const side = dot(vec2(lp.x, lp.z), vec2(sp.z.cos(), sp.z.sin()));
  const trimmed = side.greaterThan(0.3).and(lp.y.greaterThan(sp.w));
  return isSpec.not().or(clipOk.and(trimmed.not()));
};

/** Foliage and impostors draw on this layer, which the depth prepass (ambient occlusion) skips: cards are cut-outs. */
export const CUTOUT_LAYER = 1;

export interface TreeManifest {
  barkSize: number;
  cardSize: number;
  barks: { name: string; layer: number; tileM: number; avgLinear: number[] }[];
  cards: { species: string; layer: number; aspect: number; attach: [number, number]; coverage: number; avgLinear: number[] }[];
  files: Record<'barkColour' | 'barkNormal' | 'barkSurface' | 'foliageColour' | 'foliageNormal', {
    file: string; format: 'bc1' | 'bc3' | 'bc5'; size: number; layers: number; bytes: number;
    levels: { size: number; offset: number; bytesPerLayer: number }[];
  }>;
}

interface TreeTextures {
  manifest: TreeManifest;
  barkColour: THREE.Texture;
  barkNormal: THREE.Texture;
  barkSurface: THREE.Texture;
  foliageColour: THREE.Texture;
  foliageNormal: THREE.Texture;
}

/**
 * Loads the tree arrays. Step 81: on a planet with desert the desert trees' set (trees-desert.json: fan palm and
 * ironthorn barks, palm fronds and thorn sprays) is appended after the pine and birch layers (barks 2-3, cards 8-15).
 */
async function loadTreeTextures(renderer: THREE.WebGPURenderer, software: boolean, desert = false, jungle = false, savanna = false, tundra = false, mire = false, ash = false, ember = false, stone = false, salt = false): Promise<TreeTextures> {
  const base = `${import.meta.env.BASE_URL}textures/`;
  // Step 83: the jungle's set (trees-jungle.json) comes after the desert's, which a jungle planet loads too (the layer
  // numbers stay the same on every planet).
  // Step 85: the savanna's after the jungle's (a savanna planet loads both before it, for the same reason).
  // Step 86: the tundra's last (a tundra planet loads every set before it).
  // Step 90: the swamp's after the tundra's (a swamp planet loads every set before it).
  // Step 92: the Ashlands' after the swamp's (an Ashlands planet loads every set before it).
  // Step 94: Emberleaf's after the Ashlands' (an Emberleaf planet loads every set before it).
  // Step 96: Stonecrown's after Emberleaf's (a Stonecrown planet loads every set before it).
  // Step 98: Saltshore's after Stonecrown's (a Saltshore planet loads every set before it).
  const sets = salt ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra', 'trees-mire', 'trees-ash', 'trees-ember', 'trees-stone', 'trees-salt'] : stone ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra', 'trees-mire', 'trees-ash', 'trees-ember', 'trees-stone'] : ember ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra', 'trees-mire', 'trees-ash', 'trees-ember'] : ash ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra', 'trees-mire', 'trees-ash'] : mire ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra', 'trees-mire'] : tundra ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna', 'trees-tundra'] : savanna ? ['trees', 'trees-desert', 'trees-jungle', 'trees-savanna'] : jungle ? ['trees', 'trees-desert', 'trees-jungle'] : desert ? ['trees', 'trees-desert'] : ['trees'];
  const parts = await Promise.all(sets.map(async (n) => (await (await getFile(`${base}${n}.json`)).json()) as TreeManifest));
  const manifest: TreeManifest = { ...parts[0], barks: [], cards: [] };
  let nb = 0, nc = 0;
  for (const m of parts) {
    for (const b of m.barks) manifest.barks.push({ ...b, layer: b.layer + nb });
    for (const c of m.cards) manifest.cards.push({ ...c, layer: c.layer + nc });
    nb += m.files.barkColour.layers;
    nc += m.files.foliageColour.layers;
  }
  const bc = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true && renderer.hasFeature('texture-compression-bc');
  const load = async (key: keyof TreeManifest['files'], srgb: boolean, wrap: boolean): Promise<THREE.Texture> => {
    const datas = await Promise.all(parts.map(async (m) => new Uint8Array(await (await getFile(`${base}${m.files[key].file}`)).arrayBuffer())));
    const info = parts[0].files[key];
    const layers = parts.reduce((a, m) => a + m.files[key].layers, 0);
    /** One level's blocks for every layer, the sets one after another. */
    const levelData = (lvl: number): Uint8Array => {
      const pieces = parts.map((m, q) => {
        const l = m.files[key].levels[lvl];
        return datas[q].subarray(l.offset, l.offset + l.bytesPerLayer * m.files[key].layers);
      });
      if (pieces.length === 1) return pieces[0];
      const out = new Uint8Array(pieces.reduce((a, b) => a + b.length, 0));
      let at = 0;
      for (const piece of pieces) { out.set(piece, at); at += piece.length; }
      return out;
    };
    let tex: THREE.Texture;
    if (bc) {
      const mipmaps = info.levels.map((l, q) => ({ data: levelData(q), width: l.size, height: l.size }));
      const format = info.format === 'bc1' ? THREE.RGBA_S3TC_DXT1_Format : info.format === 'bc3' ? THREE.RGBA_S3TC_DXT5_Format : THREE.RED_GREEN_RGTC2_Format;
      tex = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], info.size, info.size, layers, format);
    } else {
      const l = info.levels[0];
      const data = levelData(0);
      const out = new Uint8Array(l.size * l.size * 4 * layers);
      for (let i = 0; i < layers; i++) {
        const src = data.subarray(i * l.bytesPerLayer, (i + 1) * l.bytesPerLayer);
        const dst = out.subarray(i * l.size * l.size * 4, (i + 1) * l.size * l.size * 4);
        if (info.format === 'bc1') decodeBC1(src, l.size, l.size, dst);
        else if (info.format === 'bc3') decodeBC3(src, l.size, l.size, dst);
        else decodeBC5(src, l.size, l.size, dst);
      }
      tex = new THREE.DataArrayTexture(out, l.size, l.size, layers);
      tex.generateMipmaps = true;
    }
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = software ? 1 : 4;
    tex.needsUpdate = true;
    tex.name = `trees-${key}`;
    return tex;
  };
  const [barkColour, barkNormal, barkSurface, foliageColour, foliageNormal] = await Promise.all([
    load('barkColour', true, true), load('barkNormal', false, true), load('barkSurface', false, true),
    load('foliageColour', true, false), load('foliageNormal', false, false),
  ]);
  return { manifest, barkColour, barkNormal, barkSurface, foliageColour, foliageNormal };
}

function partGeometry(part: TreePart, species: number, lod: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2));
  g.setAttribute('wind', new THREE.BufferAttribute(part.wind, 4));
  g.setAttribute('extra', new THREE.BufferAttribute(part.extra, 2));
  const n = part.positions.length / 3;
  const info = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    info[i * 2] = species;
    info[i * 2 + 1] = lod;
  }
  g.setAttribute('info', new THREE.BufferAttribute(info, 2));
  g.setIndex(new THREE.BufferAttribute(part.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Shared uniforms. */
const uEye = uniform(new THREE.Vector3());
export const uWind = uniform(WIND.clone());
const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
const uSunCol = uniform(new THREE.Color(1, 1, 1));

/** Dither value in [0, 1) per pixel (also per shadow-map texel). */
const dither = (): N => interleavedGradientNoise(screenCoordinate.xy);

/** How visible each level is at a distance: near, mid; the impostor gets the rest. */
const nearAmount = (d: N): N => float(1).sub(smoothstep(NEAR_END - NEAR_FADE, NEAR_END, d));
const midAmount = (d: N): N => float(1).sub(smoothstep(uMidEnd.sub(MID_FADE), uMidEnd, d));

/** Visible for this level at this pixel (complementary dither between levels: no gaps, no doubles). */
const lodVisible = (lod: N, d: N): N => {
  const t = dither();
  const a = nearAmount(d);
  const b = midAmount(d);
  // (Step 95: level 2, the Crimson Elder: drawn whole at any distance.)
  return lod.greaterThan(1.5).or(select(lod.lessThan(0.5), t.lessThan(a), t.greaterThanEqual(a).and(t.lessThan(b))));
};

/**
 * In the shadow maps only near meshes and impostors cast (a mid tree's impostor shadow is as good as its mesh's at
 * that range, and far cheaper): near meshes fade out over the near band, impostors fade in.
 */
const nearShadowVisible = (lod: N, d: N): N => lod.greaterThan(1.5).or(dither().lessThan(nearAmount(d)));
const collapseMid = (lod: N, p: N): N => select(lod.greaterThan(0.5).and(lod.lessThan(1.5)), vec3(0), p);

/** Per-tree phase from its tint (each tree's tint is random). */
const treePhase = (): N => fract(dot(batchColor.rgb, vec3(97.31, 13.7, 51.1)));

/** Gusts travel with the wind: big slow swells times a faster ripple, 0.25 .. 1. */
export const gustAt = (p: N): N => {
  const x = dot(p, uWind);
  const big = sin(x.mul(0.021).sub(seaTime.mul(0.55))).mul(0.5).add(0.5);
  const small = sin(x.mul(0.083).sub(seaTime.mul(1.7)).add(p.y.mul(0.05))).mul(0.5).add(0.5);
  // Step 100: stronger under a weather front, and just ahead of it.
  return float(0.25).add(big.mul(0.55)).add(small.mul(0.2)).mul(windBoost(p));
};

/** A per-species constant (index = species, as src/sim/trees.ts numbers them). */
const bySpecies = (species: N, v: number[]): N => {
  let out: N = float(v[v.length - 1]);
  for (let k = v.length - 2; k >= 0; k--) out = select(species.lessThan(k + 0.5), float(v[k]), out);
  return out;
};

/**
 * Vertex wind (world space, after the batch transform): whole-tree sway (slow), branch sway (medium),
 * flutter (fast, tiny; cards only). Birches move about twice as much as pines.
 */
const windOffset = (p: N, w: N, species: N, leaves: boolean): N => {
  const up: N = normalize(p);
  const wdir: N = normalize(uWind.sub(up.mul(dot(up, uWind))));
  const side = cross(up, wdir);
  const phase = treePhase();
  const t = seaTime;
  const gust = gustAt(p);
  // Per species (pine, birch, palm, ironthorn, snag; step 83: crowntree, tree fern, reed-cane, paddle-leaf, mangrove):
  // birches, palms and reed-cane springy, ironthorns, snags, Crowntrees and mangroves barely move.
  // (Step 85: parasol tree, bottle tree, yellowbark.)
  const amp = bySpecies(species, [1, 1.9, 1.6, 0.55, 0.55, 0.6, 1.1, 2.2, 1.7, 0.65, 0.7, 0.3, 1.5, 0.8, 1.6, 1.1, 1.5, 0.25, 0.6, 0.15, 0.9, 0.7, 1.3, 0.7, 0.9, 0.8, 1.4, 0.4, 1.7, 1.6, 0.6]);
  const height = bySpecies(species, [16, 11, 9, 6, 6, 24, 5, 8, 4, 7, 8, 12, 10, 15, 4.5, 11, 10, 6, 15, 6, 11, 7, 10, 13, 16, 8, 6.5, 3, 9, 13, 4.5]);
  // Whole tree: lean with the gust plus a slow sway (period ~5 s), a little sideways.
  const sway = gust.mul(0.6).add(sin(t.mul(1.25).add(phase.mul(6.283))).mul(0.4).mul(gust.add(0.3)));
  const swaySide = sin(t.mul(0.9).add(phase.mul(11.0))).mul(0.25).mul(gust);
  let off: N = wdir.mul(sway).add(side.mul(swaySide)).mul(w.x.mul(height).mul(0.014).mul(amp));
  // Branches: medium, per branch phase.
  const bp = w.w.mul(6.283).add(phase.mul(3.1));
  const bs = sin(t.mul(2.3).add(bp)).mul(0.6).add(sin(t.mul(3.7).add(bp.mul(1.7))).mul(0.4));
  off = off.add(wdir.mul(bs.mul(0.5).add(gust.mul(0.5))).add(up.mul(bs.mul(0.4))).mul(w.y.mul(0.09).mul(amp).mul(gust.add(0.4))));
  // A Whirlwind near by: it leans in toward it and strains (blast.ts).
  off = off.add(whirlPull(p).mul(w.x.mul(height).mul(0.075).mul(amp.mul(0.35).add(0.65)).add(w.y.mul(0.35))));
  if (leaves) {
    // Flutter: tiny, fast, different for every card corner.
    const fp = dot(positionGeometry, vec3(7.1, 3.3, 5.7));
    const fl = sin(t.mul(9.0).add(fp)).mul(sin(t.mul(6.1).add(fp.mul(1.3))));
    off = off.add(normalize(cross(up, vec3(0.3, 0.9, 0.2)).add(up)).mul(fl.mul(w.z).mul(0.03).mul(amp).mul(gust.add(0.3))));
  }
  return off;
};

/** Step 90: the swamp's cards are photographed pale: willow curtains deepened to a shaded green, the moss greyed down. */
/** Step 94: Emberleaf's leaves (layers 80 on) a little deeper than photographed; the scarlet ones toned down the most. */
/** Step 96: Stonecrown's (layers 92 on): needles deep and cool, the Cragberry's leaves a plainer green. */
/** Step 98: Saltshore's (layers 104 on): fronds a little deeper, the Sighwood's needles a dusky grey-green, big green leaves. */
const swampTint = (layer: N): N => select(layer.greaterThanEqual(int(112)), vec3(0.72, 0.78, 0.62), select(layer.greaterThanEqual(int(108)), vec3(0.6, 0.66, 0.6), select(layer.greaterThanEqual(int(104)), vec3(0.8, 0.8, 0.7), swampTint2(layer))));
const swampTint2 = (layer: N): N => select(layer.greaterThanEqual(int(100)), vec3(0.72, 0.82, 0.8), select(layer.greaterThanEqual(int(96)), vec3(0.72, 0.68, 0.6), select(layer.greaterThanEqual(int(92)), vec3(0.62, 0.7, 0.58), swampTint1(layer))));
const swampTint1 = (layer: N): N => select(layer.greaterThanEqual(int(84)), vec3(0.72, 0.63, 0.45), select(layer.greaterThanEqual(int(80)), vec3(0.52, 0.5, 0.2), swampTint0(layer)));
const swampTint0 = (layer: N): N => select(layer.greaterThanEqual(int(68)), vec3(0.62, 0.64, 0.58), select(layer.greaterThanEqual(int(64)), vec3(0.6, 0.74, 0.46), vec3(1)));

/** Sun light through the leaves (seen against the sun): warm glow at the forest edge, mostly at low sun. */
const translucency = (albedo: N, outer: N): N => {
  const v: N = normalize(cameraPosition.sub(positionWorld));
  const back = max(dot(v, uSunDir.negate()), 0);
  const up = normalize(positionWorld);
  const sunUp = smoothstep(-0.05, 0.1, dot(up, uSunDir));
  return albedo.mul(uSunCol).mul(sunShade()).mul(pow(back, float(3)).mul(0.45).add(0.04)).mul(outer.mul(outer)).mul(sunUp);
};

/** Pine bark is reddish-orange up the tree and grey-brown low down; birch gets darker and rougher at the foot. */
const barkTint = (c: N, species: N, h: N): N => {
  const lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  const pineUpper = c.mul(vec3(2.1, 1.25, 0.8));
  const pineLower = mix(c, vec3(lum).mul(vec3(1.05, 0.92, 0.8)), 0.65).mul(0.9);
  const pine = mix(pineLower, pineUpper, smoothstep(0.32, 0.6, h));
  const birch = mix(c.mul(vec3(0.42, 0.4, 0.38)), c, smoothstep(0.03, 0.12, h));
  // Step 81: the fan palm's fibre as photographed; the ironthorn a little darker; a snag sun-bleached silver-grey.
  const palm = c.mul(0.95);
  const thorn = c.mul(vec3(0.8, 0.66, 0.52));
  const snag = mix(vec3(lum), c, 0.25).mul(1.35).add(0.025);
  // Step 83: the jungle's barks as photographed (a little darker under the canopy).
  // Step 85: the savanna's too (the yellowbark's photo is a vivid lime: toned down).
  const jungle = c.mul(bySpecies(species, [1, 1, 1, 1, 1, 0.92, 0.9, 0.85, 0.9, 0.88, 0.85, 0.95, 0.8, 0.9, 0.9, 0.95, 0.85, 0.9, 0.85, 0.35, 0.85, 0.95, 0.85, 0.85, 0.8, 0.85, 0.9, 0.95, 0.72, 0.85, 0.72]));
  return select(species.lessThan(0.5), pine, select(species.lessThan(1.5), birch, select(species.lessThan(2.5), palm, select(species.lessThan(3.5), thorn, select(species.lessThan(4.5), snag, jungle)))));
};
/** Bark layer per species (the snag uses the ironthorn's bark; step 83: the jungle's five follow, layers 4-8; step 85:
 * the savanna's three, 9-11). */
const barkLayer = (species: N): N => int(select(species.lessThan(4.5), min(species, float(3)), species.sub(1)).add(0.5));

function barkMaterial(tx: TreeTextures): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  const info = attribute('info', 'vec2');
  const wind = attribute('wind', 'vec4');
  const extra = attribute('extra', 'vec2');
  mat.positionNode = Fn(() => positionLocal.add(windOffset(positionLocal, wind, info.x, false).mul(specWind())))();
  mat.castShadowPositionNode = Fn(() => collapseMid(info.y, positionLocal.add(windOffset(positionLocal, wind, info.x, false).mul(specWind()))))();
  const lp = varying(positionGeometry);
  const layer = barkLayer(info.x);
  const c = texture(tx.barkColour, uv()).depth(layer);
  const ao = varying(extra.x);
  const h = varying(extra.y);
  mat.colorNode = vec4(barkTint(c.rgb, varying(info.x), h).mul(ao), 1);
  const nm = texture(tx.barkNormal, uv()).depth(layer);
  const nxy = nm.xy.mul(2).sub(1);
  const nz = sqrt(max(float(1).sub(dot(nxy, nxy)), 0));
  // Bark normal map in tangent space (the tangent frame comes from the uv derivatives).
  mat.normalNode = (normalMapNode(vec3(nxy, nz).mul(0.5).add(0.5)) as N);
  mat.roughnessNode = texture(tx.barkSurface, uv()).depth(layer).x.mul(0.25).add(0.72);
  mat.metalness = 0;
  // Level-of-detail cross-fade.
  const dist = length(uEye.sub(positionWorld));
  mat.maskNode = lodVisible(varying(info.y), dist).and(specKeep(lp));
  mat.maskShadowNode = nearShadowVisible(varying(info.y), dist).and(specKeep(lp));
  mat.name = 'tree-bark';
  return mat;
}

/** three/tsl normalMap, imported lazily to keep the import list readable. */
import { normalMap as normalMapNode } from 'three/tsl';

/**
 * Step 98: the Sighwood's needles are finer than a pixel a little way off. Where they blur together the cut varies from
 * pixel to pixel, so the sprays thin out to a soft haze there instead of clumping into solid blots.
 */
const fineAlpha = (layer: N, a: N): N =>
  select(layer.greaterThanEqual(int(108)).and(layer.lessThan(int(112))), clamp(a.mul(0.5).div(mix(float(0.16), float(0.8), interleavedGradientNoise(screenCoordinate.xy))), 0, 1), a);

function leafMaterial(tx: TreeTextures): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  const info = attribute('info', 'vec2');
  const wind = attribute('wind', 'vec4');
  const extra = attribute('extra', 'vec2');
  mat.positionNode = Fn(() => positionLocal.add(windOffset(positionLocal, wind, info.x, true).mul(specWind())))();
  mat.castShadowPositionNode = Fn(() => collapseMid(info.y, positionLocal.add(windOffset(positionLocal, wind, info.x, true).mul(specWind()))))();
  const lp = varying(positionGeometry);
  const layer = int(varying(extra.y).add(0.5));
  const c = texture(tx.foliageColour, uv()).depth(layer);
  const ao = varying(extra.x);
  const albedo = c.rgb.mul(swampTint(layer)).mul(ao.mul(0.85).add(0.15));
  const dist = length(uEye.sub(positionWorld));
  // (The batch colour multiplies in; its alpha is the special row, divided back out here.)
  mat.colorNode = vec4(albedo, fineAlpha(layer, c.a).div(batchColor.a));
  // Step 14c, 219: leaves tell the post pass their own place in the fog of war (they are not in the depth prepass).
  mat.mrtNode = leafMask(positionWorld);
  mat.maskNode = lodVisible(varying(info.y), dist).and(specKeep(lp));
  mat.maskShadowNode = nearShadowVisible(varying(info.y), dist).and(specKeep(lp));
  mat.alphaTest = 0.5;
  mat.alphaToCoverage = true;
  mat.side = THREE.DoubleSide;
  // Bent normals (outward from the crown), never flipped for back faces: the crown is lit as a volume.
  const n = normalize(varying(attribute('normal', 'vec3')));
  mat.normalNode = transformNormalToView(n);
  mat.roughness = 0.82;
  mat.metalness = 0;
  mat.emissiveNode = translucency(albedo.mul(batchColor.rgb), ao);
  mat.name = 'tree-leaves';
  return mat;
}

/** Impostor atlas: albedo (with the crown's darkening baked in) and normals in the tree's frame. */
interface Atlas {
  colour: THREE.RenderTarget;
  normal: THREE.RenderTarget;
  /** Per column: centre height, radius (m, before the tree's own scale). */
  bounds: THREE.Vector4[];
}

function bakeAtlas(renderer: THREE.WebGPURenderer, tx: TreeTextures, shapes: TreeShape[]): Atlas {
  const nSp = shapes.length / TREE_VARIANTS;
  const layout = impostorLayout(speciesSet(nSp === 31 ? 30 : nSp === 28 ? 27 : nSp === 25 ? 24 : nSp === 22 ? 21 : nSp === 19 ? 18 : nSp === 16 ? 15 : nSp === 13 ? 12 : nSp === 10 ? 9 : nSp === 5 ? 4 : 2));
  const mk = (srgb: boolean): THREE.RenderTarget => {
    const rt = new THREE.RenderTarget(layout.width, layout.height, {
      type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true,
    });
    rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    rt.texture.name = srgb ? 'impostor-colour' : 'impostor-normal';
    return rt;
  };
  const colour = mk(true);
  const normal = mk(false);

  const info = attribute('info', 'vec2');
  const extra = attribute('extra', 'vec2');
  const avg = tx.manifest.barks.map((b) => vec3(...(b.avgLinear as [number, number, number])));
  const barkC = avg.length > 2
    ? select(info.x.lessThan(0.5), avg[0], select(info.x.lessThan(1.5), avg[1], select(info.x.lessThan(2.5), avg[2], avg[3])))
    : select(info.x.greaterThan(0.5), avg[1], avg[0]);
  const barkCol = new THREE.MeshBasicNodeMaterial();
  barkCol.colorNode = vec4(barkTint(barkC, info.x, extra.y).mul(extra.x), 1);
  const leafCol = new THREE.MeshBasicNodeMaterial();
  const fc = texture(tx.foliageColour, uv()).depth(int(extra.y.add(0.5)));
  leafCol.colorNode = vec4(fc.rgb.mul(swampTint(int(extra.y.add(0.5)))).mul(extra.x.mul(0.85).add(0.15)), fineAlpha(int(extra.y.add(0.5)), fc.a));
  leafCol.alphaTest = 0.5;
  leafCol.side = THREE.DoubleSide;
  const nrm = vec4(normalize(attribute('normal', 'vec3')).mul(0.5).add(0.5), 1);
  const barkNrm = new THREE.MeshBasicNodeMaterial();
  barkNrm.colorNode = nrm;
  const leafNrm = new THREE.MeshBasicNodeMaterial();
  leafNrm.colorNode = vec4(nrm.xyz, fineAlpha(int(extra.y.add(0.5)), fc.a));
  leafNrm.alphaTest = 0.5;
  leafNrm.side = THREE.DoubleSide;

  const scene = new THREE.Scene();
  const items = shapes.map((s, c) => {
    const k = 1 / s.radius;
    const bark = new THREE.Mesh(partGeometry(s.bark, s.species, 0), barkCol);
    const leaves = new THREE.Mesh(partGeometry(s.leaves, s.species, 0), leafCol);
    const g = new THREE.Group();
    g.add(bark, leaves);
    g.scale.setScalar(k);
    scene.add(g);
    return { g, bark, leaves, centreY: s.centreY * k, column: c % layout.columns, band: Math.floor(c / layout.columns) };
  });
  const cam = new THREE.OrthographicCamera(-layout.columns, layout.columns, 1, -1, 0.1, 200);
  const right = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  const prevClear = new THREE.Color();
  renderer.getClearColor(prevClear);
  const prevAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  for (const [rt, pass] of [[colour, 0], [normal, 1]] as const) {
    for (const it of items) {
      it.bark.material = pass === 0 ? barkCol : barkNrm;
      it.leaves.material = pass === 0 ? leafCol : leafNrm;
    }
    renderer.setRenderTarget(rt);
    renderer.autoClear = false;
    rt.viewport.set(0, 0, layout.width, layout.height);
    renderer.clear();
    for (let band = 0; band < layout.bands; band++)
    for (let row = 0; row < IMPOSTOR_VIEWS; row++) {
      for (const it of items) it.g.visible = it.band === band;
      const d = impostorViewDir(row);
      const top = row === IMPOSTOR_VIEWS - 1;
      cam.up.set(0, top ? 0 : 1, top ? -1 : 0);
      cam.position.set(d[0] * 100, d[1] * 100, d[2] * 100);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld(true);
      right.setFromMatrixColumn(cam.matrixWorld, 0);
      upV.setFromMatrixColumn(cam.matrixWorld, 1);
      for (const it of items) {
        // Centre of the tree on the camera axis, shifted along the image's right to its column.
        it.g.position.copy(right).multiplyScalar(2 * it.column + 1 - layout.columns).addScaledVector(new THREE.Vector3(0, 1, 0), -it.centreY);
        it.g.updateMatrixWorld(true);
      }
      rt.viewport.set(0, (band * IMPOSTOR_VIEWS + row) * layout.cell, layout.width, layout.cell);
      renderer.render(scene, cam);
    }
  }
  rt0Reset(colour, normal, layout.width, layout.height);
  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAuto;
  renderer.setClearColor(prevClear, prevAlpha);
  for (const it of items) {
    it.bark.geometry.dispose();
    it.leaves.geometry.dispose();
  }
  for (const m of [barkCol, leafCol, barkNrm, leafNrm]) m.dispose();
  return { colour, normal, bounds: shapes.map((s) => new THREE.Vector4(s.centreY, s.radius, s.height, 0)) };
}

function rt0Reset(a: THREE.RenderTarget, b: THREE.RenderTarget, w: number, h: number): void {
  a.viewport.set(0, 0, w, h);
  b.viewport.set(0, 0, w, h);
}

function impostorMaterial(atlas: Atlas, cols: number): THREE.MeshStandardNodeMaterial {
  const perBand = Math.min(cols, impostorBandColumns(cols));
  const bands = Math.ceil(cols / perBand);
  const mat = new THREE.MeshStandardNodeMaterial();
  const iPos = attribute('iPos', 'vec3');
  const iData = attribute('iData', 'vec4'); // yaw, scale, column, tint
  const bounds = fixedArray(atlas.bounds, 'vec4');
  const col = int(iData.z.add(0.5));
  const b: N = bounds.element(col);

  const vAtlasA = varying(vec2(0), 'vAtlasA');
  const vAtlasB = varying(vec2(0), 'vAtlasB');
  const vBlend = varying(float(0), 'vBlend');
  const vX = varying(vec3(0), 'vX');
  const vY = varying(vec3(0), 'vY');
  const vZ = varying(vec3(0), 'vZ');
  const vDist = varying(float(0), 'vDist');
  const vTint = varying(float(1), 'vTint');

  const billboard = (shadow: boolean): N => Fn(() => {
    const P = iPos;
    const Y = normalize(P);
    const ref = select(abs(Y.y).lessThan(0.99), vec3(0, 1, 0), vec3(1, 0, 0));
    const tx = normalize(cross(ref, Y));
    const tz = cross(tx, Y);
    const yaw = iData.x;
    const X = tx.mul(yaw.cos()).add(tz.mul(yaw.sin()));
    const Z = cross(X, Y);
    const s = iData.y;
    const centre = P.add(Y.mul(b.x.mul(s)));
    const toCam = normalize(cameraPosition.sub(centre));
    // View direction in the tree frame -> atlas rows.
    const lx = dot(toCam, X);
    const ly = dot(toCam, Y);
    const lz = dot(toCam, Z);
    const el = asin(clamp(ly, -1, 1));
    const az = atan(lz, lx);
    const f = fract(az.div(6.2831853)).mul(IMPOSTOR_AZIMUTHS);
    const i0 = floor(f);
    const i1 = mod(i0.add(1), IMPOSTOR_AZIMUTHS);
    const band = select(el.lessThan((IMPOSTOR_ELEVATIONS[0] + IMPOSTOR_ELEVATIONS[1]) / 2), float(0), select(el.lessThan((IMPOSTOR_ELEVATIONS[1] + Math.PI / 2) / 2), float(1), float(2)));
    const top = band.greaterThan(1.5);
    const rowA = select(top, float(IMPOSTOR_VIEWS - 1), band.mul(IMPOSTOR_AZIMUTHS).add(i0));
    const rowB = select(top, float(IMPOSTOR_VIEWS - 1), band.mul(IMPOSTOR_AZIMUTHS).add(i1));
    vBlend.assign(select(top, float(0), fract(f)));
    // Quad facing the camera: image up is the tree's up (or -Z from straight above), as baked.
    const upRef = select(top, Z.negate(), Y);
    const right = normalize(cross(upRef, toCam));
    const qUp = cross(toCam, right);
    const q = positionGeometry.xy; // -1..1
    const r = b.y.mul(s);
    const world = centre.add(right.mul(q.x.mul(r))).add(qUp.mul(q.y.mul(r)));
    // Atlas uv (render-target rows run top-down: the top of the quad is the top of the cell).
    const cellUV = vec2(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5));
    // Step 83: wide atlases wrap into bands of IMPOSTOR_BAND_COLUMNS columns.
    const bandI = floor(iData.z.add(0.5).div(perBand));
    const cIn = iData.z.sub(bandI.mul(perBand));
    const rows0 = bandI.mul(IMPOSTOR_VIEWS);
    vAtlasA.assign(vec2(cIn.add(cellUV.x).div(perBand), rows0.add(rowA).add(cellUV.y).div(IMPOSTOR_VIEWS * bands)));
    vAtlasB.assign(vec2(cIn.add(cellUV.x).div(perBand), rows0.add(rowB).add(cellUV.y).div(IMPOSTOR_VIEWS * bands)));
    vX.assign(X);
    vY.assign(Y);
    vZ.assign(Z);
    vTint.assign(iData.w);
    // Culling: inside the mid range (meshes draw those), or over the horizon from the eye.
    const dist = length(uEye.sub(P));
    vDist.assign(dist);
    const overHorizon = dot(P, uEye).lessThan(dot(P, P).sub(float(PLANET_RADIUS).mul(40)));
    const hide = dist.lessThan(shadow ? float(NEAR_END - NEAR_FADE - 2) : uMidEnd.sub(MID_FADE + 2)).or(overHorizon);
    return select(hide, vec3(0), world);
  })();
  mat.positionNode = billboard(false);
  mat.castShadowPositionNode = billboard(true);

  const cA = texture(atlas.colour.texture, vAtlasA);
  const cB = texture(atlas.colour.texture, vAtlasB);
  const c = mix(cA, cB, vBlend);
  const nA = texture(atlas.normal.texture, vAtlasA);
  const nB = texture(atlas.normal.texture, vAtlasB);
  const nn = mix(nA, nB, vBlend);
  // Mip level of the atlas here: thin crowns would fade out with distance as alpha averages down; boost it.
  const texel = max(fwidth(vAtlasA.x).mul(atlas.colour.width), fwidth(vAtlasA.y).mul(atlas.colour.height));
  const lod = max(log2(max(texel, 1e-4)), 0);
  const a = min(c.a.mul(float(1).add(lod.mul(0.45))), 1);
  const albedo = c.rgb.div(max(c.a, 0.02)).mul(vTint);
  mat.colorNode = vec4(albedo, a);
  mat.mrtNode = leafMask(positionWorld);
  mat.maskNode = dither().greaterThanEqual(midAmount(vDist));
  mat.maskShadowNode = dither().greaterThanEqual(nearAmount(vDist));
  mat.alphaTest = 0.5;
  mat.alphaToCoverage = true;
  const nt = nn.xyz.div(max(nn.a, 0.02)).mul(2).sub(1);
  const nw = normalize(vX.mul(nt.x).add(vY.mul(nt.y)).add(vZ.mul(nt.z)));
  mat.normalNode = transformNormalToView(nw);
  mat.roughness = 0.85;
  mat.metalness = 0;
  mat.emissiveNode = translucency(albedo, float(0.8));
  mat.side = THREE.DoubleSide;
  mat.name = 'tree-impostor';
  void cameraViewMatrix;
  return mat;
}

/** Tree data placed in the world (metres), from the rules' tree list. */
interface Placed {
  count: number;
  /** Origin (m) per tree. */
  pos: Float32Array;
  /** Instance matrix per tree (16 floats). */
  matrix: Float32Array;
  /** Geometry index per tree (species * 12 + variant). */
  shape: Uint16Array;
  scale: Float32Array;
  tint: Float32Array;
  ground: Float32Array;
  /** Trees sorted by bucket; bucketStart[b]..bucketStart[b+1]. */
  order: Uint32Array;
  bucketStart: Uint32Array;
  bucketCentre: Float32Array;
}

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();
const _fs: FaceST = { face: 0, s: 0, t: 0 };

function hashU(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function bucketOf(face: number, i: number, j: number): number {
  const bi = Math.min(BUCKETS - 1, Math.max(0, Math.floor(i / BUCKET_CELLS)));
  const bj = Math.min(BUCKETS - 1, Math.max(0, Math.floor(j / BUCKET_CELLS)));
  return (face * BUCKETS + bj) * BUCKETS + bi;
}

/** Step 98: the distance to the coast per grid point (cm, land positive; src/sim/shore.ts), for the Saltpalms' lean. */
let coast: Int32Array | null = null;
const _fst: FaceST = { face: 0, s: 0, t: 0 };
/** The way to the sea from direction y (a unit vector along the ground), or null where it is not known. */
function seaward(y: THREE.Vector3): THREE.Vector3 | null {
  if (!coast) return null;
  const S = GRID_N + 1, f = dirToFace(y.x, y.y, y.z, _fst);
  const i = Math.min(GRID_N - 2, Math.max(2, Math.round(f.s))), j = Math.min(GRID_N - 2, Math.max(2, Math.round(f.t)));
  const at = (a: number, b: number): number => Math.max(-6000, Math.min(6000, coast![f.face * S * S + b * S + a]));
  const di = at(i - 2, j) - at(i + 2, j), dj = at(i, j - 2) - at(i, j + 2);
  if (di === 0 && dj === 0) return null;
  const l = Math.hypot(di, dj), a = [0, 0, 0], b = [0, 0, 0];
  cubeToDir(f.face, i, j, a);
  cubeToDir(f.face, i + (di / l) * 2, j + (dj / l) * 2, b);
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return d.addScaledVector(y, -d.dot(y)).normalize();
}

/**
 * A tree's turn about its up axis: from its index, so every client draws the same. Step 96: a Windpine's crown streams
 * the way the wind blows (its shape's +x), give or take a little.
 */
function treeYaw(k: number, sp: number, y: THREE.Vector3): number {
  const h = hashU(k * 7 + 3);
  if (sp !== WINDPINE && sp !== SALTPALM) return h * Math.PI * 2;
  const tx = new THREE.Vector3(Math.abs(y.y) < 0.99 ? 0 : 1, Math.abs(y.y) < 0.99 ? 1 : 0, 0).cross(y).normalize();
  const tz = new THREE.Vector3().crossVectors(tx, y);
  // Step 98: a Saltpalm leans out to sea, give or take.
  if (sp === SALTPALM) {
    const out = seaward(y);
    return out ? Math.atan2(out.dot(tz), out.dot(tx)) + (h - 0.5) * 1.3 : h * Math.PI * 2;
  }
  return Math.atan2(WIND.dot(tz), WIND.dot(tx)) + (h - 0.5) * 0.7;
}

function placeTrees(list: TreeList, ground: (x: number, y: number, z: number) => number, shapeHeight: Float32Array): Placed {
  const n = list.count;
  const pos = new Float32Array(n * 3);
  const matrix = new Float32Array(n * 16);
  // (Step 94: 16 bits: species 21 up number past 255, and wrapped round to pines and birches in 8.)
  const shape = new Uint16Array(n);
  const scale = new Float32Array(n);
  const tint = new Float32Array(n * 3);
  const gr = new Float32Array(n);
  const nb = 6 * BUCKETS * BUCKETS;
  const counts = new Uint32Array(nb + 1);
  const bucket = new Uint32Array(n);
  for (let k = 0; k < n; k++) {
    const dx = list.pos[k * 3], dy = list.pos[k * 3 + 1], dz = list.pos[k * 3 + 2];
    const l = Math.hypot(dx, dy, dz);
    _y.set(dx / l, dy / l, dz / l);
    const h = ground(_y.x, _y.y, _y.z);
    gr[k] = h;
    const r = PLANET_RADIUS + h - SINK_M;
    pos[k * 3] = _y.x * r;
    pos[k * 3 + 1] = _y.y * r;
    pos[k * 3 + 2] = _y.z * r;
    const sp = list.species[k];
    shape[k] = sp * TREE_VARIANTS + list.variant[k];
    // Step 64b: a fallen giant was twice the size of any other tree; step 64h: the Old Giant about 40 m tall.
    const s = treeScale(sp, list.size[k], shapeHeight[shape[k]]) * (list.giant?.[k] ? GIANT.scalePm / 1000 : k === list.old ? OLD_GIANT.scalePm / 1000 : 1);
    scale[k] = s;
    const yaw = treeYaw(k, sp, _y);
    // Frame: Y up, X and Z in the tangent plane, turned by yaw (the impostor shader builds the same frame).
    const ref = Math.abs(_y.y) < 0.99 ? _x.set(0, 1, 0) : _x.set(1, 0, 0);
    const tx = _z.crossVectors(ref, _y).normalize();
    const tz = new THREE.Vector3().crossVectors(tx, _y);
    const X = tx.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(tz, Math.sin(yaw));
    const Z = new THREE.Vector3().crossVectors(X, _y);
    // Step 64h: the Old Giant is broad as well as tall (an old pine spreads: trunk and crown 1.5 times wider).
    const wide = k === list.old ? OLD_GIANT.widePm / 1000 : 1;
    _m.makeBasis(X.multiplyScalar(s * wide), _p.copy(_y).multiplyScalar(s), Z.multiplyScalar(s * wide));
    _m.setPosition(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    _m.toArray(matrix, k * 16);
    // Small colour differences between trees (healthier, yellower, darker).
    const v = hashU(k * 13 + 1);
    const w = hashU(k * 29 + 5);
    tint[k * 3] = 0.9 + 0.2 * v;
    tint[k * 3 + 1] = 0.92 + 0.14 * w;
    tint[k * 3 + 2] = 0.88 + 0.18 * hashU(k * 31 + 9);
    const b = bucketOf(list.face[k], list.i[k], list.j[k]);
    bucket[k] = b;
    counts[b + 1]++;
  }
  for (let b = 0; b < nb; b++) counts[b + 1] += counts[b];
  const fill = counts.slice(0, nb);
  const order = new Uint32Array(n);
  for (let k = 0; k < n; k++) order[fill[bucket[k]]++] = k;
  const bucketCentre = new Float32Array(nb * 3);
  for (let b = 0; b < nb; b++) {
    let sx = 0, sy = 0, sz = 0;
    for (let q = counts[b]; q < counts[b + 1]; q++) {
      const k = order[q];
      sx += pos[k * 3];
      sy += pos[k * 3 + 1];
      sz += pos[k * 3 + 2];
    }
    const c = Math.max(1, counts[b + 1] - counts[b]);
    bucketCentre[b * 3] = sx / c;
    bucketCentre[b * 3 + 1] = sy / c;
    bucketCentre[b * 3 + 2] = sz / c;
  }
  return { count: n, pos, matrix, shape, scale, tint, ground: gr, order, bucketStart: counts, bucketCentre };
}

export class TreeView {
  readonly group = new THREE.Group();
  readonly shapes: TreeShape[][];
  readonly counts: number[];
  private readonly placed: Placed;
  private readonly bark: THREE.BatchedMesh;
  private readonly leaves: THREE.BatchedMesh;
  readonly impostors: THREE.Mesh;
  private readonly geomIds: number[][] = [[], []]; // per LOD: shape -> geometry id (same in bark and leaves)
  private readonly capacity: number;
  private used = 0;
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  /** Near and mid trees drawn as meshes after the last rebuild. */
  nearCount = 0;
  midCount = 0;
  rebuilds = 0;
  readonly atlas: Atlas;
  /** Tree top (m above its base) and crown radius (m) per shape, before scale. */
  private readonly shapeTop: Float32Array;
  private readonly shapeCrownR: Float32Array;
  private readonly groundFn: (x: number, y: number, z: number) => number;
  /** Step 9a: trees not drawn the normal way (felled: drawn as specials), and whether the lists need redoing. */
  private readonly hiddenT: Uint8Array;
  private dirty = false;
  private specN = 0;
  private readonly specWas = new Float32Array(SPECIALS * 17);
  /** Step 95: the Crimson Elder (its index in the list, or -1) and its geometry, drawn at every distance. */
  private elder = -1;
  private elderGeom = 0;
  private elderWhole: TreeShape | null = null;
  /** Step 182: the trees drawn on their own now (setSpecials). */
  private specials: readonly TreeSpecial[] = [];
  private readonly _v4 = new THREE.Vector4();

  private constructor(tx: TreeTextures, renderer: THREE.WebGPURenderer, list: TreeList, ground: (x: number, y: number, z: number) => number) {
    const cards: CardInfo[] = tx.manifest.cards.map((c) => ({ layer: c.layer, aspect: c.aspect, attach: c.attach }));
    const set = speciesSet(tx.manifest.barks.length);
    this.shapes = [buildAll(0, cards, set), buildAll(1, cards, set)];
    this.counts = [...list.perSpecies];
    this.groundFn = ground;
    this.shapeTop = Float32Array.from(this.shapes[0].map((s) => s.height));
    this.placed = placeTrees(list, ground, this.shapeTop);
    this.hiddenT = new Uint8Array(list.count);
    const elder = isElder(list) ? this.elderShape(list.old, cards) : null;
    this.elderWhole = elder;
    this.shapeCrownR = Float32Array.from(this.shapes[0].map((s) => s.crownR * 0.8));

    // Near and mid: one BatchedMesh for bark, one for leaves, with every shape at both levels as geometries.
    this.capacity = 9000;
    let bv = 0, bi = 0, lv = 0, li = 0;
    for (const lod of this.shapes)
      for (const s of lod) {
        bv += s.bark.positions.length / 3;
        bi += s.bark.index.length;
        lv += s.leaves.positions.length / 3;
        li += s.leaves.index.length;
      }
    if (elder) {
      bv += elder.bark.positions.length / 3;
      bi += elder.bark.index.length;
      lv += elder.leaves.positions.length / 3;
      li += elder.leaves.index.length;
    }
    this.bark = new THREE.BatchedMesh(this.capacity + SPECIALS * 2, bv, bi, barkMaterial(tx));
    this.leaves = new THREE.BatchedMesh(this.capacity + SPECIALS * 2, lv, li, leafMaterial(tx));
    for (let lod = 0; lod < 2; lod++)
      for (const s of this.shapes[lod]) {
        const a = this.bark.addGeometry(partGeometry(s.bark, s.species, lod));
        const b = this.leaves.addGeometry(partGeometry(s.leaves, s.species, lod));
        if (a !== b) throw new Error('tree geometry ids differ');
        this.geomIds[lod].push(a);
      }
    if (elder) {
      this.elderGeom = this.bark.addGeometry(partGeometry(elder.bark, elder.species, 2));
      this.leaves.addGeometry(partGeometry(elder.leaves, elder.species, 2));
    }
    for (const m of [this.bark, this.leaves]) {
      m.perObjectFrustumCulled = false;
      m.sortObjects = false;
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      for (let i = 0; i < this.capacity + SPECIALS * 2; i++) {
        const id = m.addInstance(this.geomIds[0][0]);
        m.setVisibleAt(id, false);
      }
      this.group.add(m);
    }
    this.bark.name = 'trees-bark';
    this.leaves.name = 'trees-leaves';
    this.leaves.layers.set(CUTOUT_LAYER);

    // Far: impostors for every tree.
    this.atlas = bakeAtlas(renderer, tx, this.shapes[0]);
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    quad.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    const p = this.placed;
    const iData = new Float32Array(p.count * 4);
    for (let k = 0; k < p.count; k++) {
      iData[k * 4] = treeYaw(k, Math.floor(p.shape[k] / TREE_VARIANTS), _y.set(p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]).normalize());
      iData[k * 4 + 1] = k === this.elder ? 0 : p.scale[k]; // (step 95: the Crimson Elder has no impostor)
      iData[k * 4 + 2] = p.shape[k];
      iData[k * 4 + 3] = (p.tint[k * 3] + p.tint[k * 3 + 1] + p.tint[k * 3 + 2]) / 3;
    }
    quad.setAttribute('iPos', new THREE.InstancedBufferAttribute(p.pos, 3));
    quad.setAttribute('iData', new THREE.InstancedBufferAttribute(iData, 4));
    quad.instanceCount = p.count;
    this.impostors = new THREE.Mesh(quad, impostorMaterial(this.atlas, this.shapes[0].length));
    this.impostors.frustumCulled = false;
    this.impostors.castShadow = true;
    this.impostors.receiveShadow = true;
    this.impostors.layers.set(CUTOUT_LAYER);
    this.impostors.name = 'trees-impostors';
    this.group.add(this.impostors);
    // Spell book: spare places (Wildwood) are not drawn until a tree grows there.
    this.wildFrom = list.count - list.wild;
    for (let k = this.wildFrom; k < list.count; k++) {
      this.hiddenT[k] = 1;
      iData[k * 4 + 1] = 0;
    }
  }

  /** Spell book: the first spare place; wild trees drawn now (they are not in the position buckets); growing ones. */
  private readonly wildFrom: number;
  private readonly wildOn = new Set<number>();
  private readonly growing = new Map<number, number>();

  /**
   * Spell book, Wildwood: a tree grew in spare place k (its spot is in the rules' list now): placed on the ground as
   * the planted trees are, and drawn from now on, growing to full size over GROW_S.
   */
  wild(k: number, list: TreeList, nowS: number): void {
    if (k < this.wildFrom || k >= list.count) return;
    const p = this.placed;
    const dx = list.pos[k * 3], dy = list.pos[k * 3 + 1], dz = list.pos[k * 3 + 2];
    const l = Math.hypot(dx, dy, dz);
    _y.set(dx / l, dy / l, dz / l);
    const h = this.groundFn(_y.x, _y.y, _y.z);
    p.ground[k] = h;
    const r = PLANET_RADIUS + h - SINK_M;
    p.pos[k * 3] = _y.x * r; p.pos[k * 3 + 1] = _y.y * r; p.pos[k * 3 + 2] = _y.z * r;
    const sp = list.species[k];
    p.shape[k] = sp * TREE_VARIANTS + list.variant[k];
    p.scale[k] = treeScale(sp, list.size[k], this.shapeTop[p.shape[k]]);
    this.wildMatrix(k, 0.05);
    const a = this.impostors.geometry.getAttribute('iPos') as THREE.InstancedBufferAttribute;
    const d = this.impostors.geometry.getAttribute('iData') as THREE.InstancedBufferAttribute;
    (d.array as Float32Array)[k * 4 + 2] = p.shape[k];
    a.needsUpdate = true;
    this.wildOn.add(k);
    this.growing.set(k, nowS);
    this.hiddenT[k] = 1;
    this.setHidden(k, false);
  }

  /** A wild tree's matrix at a fraction of its scale (its turn as the planted trees', from its index). */
  private wildMatrix(k: number, f: number): void {
    const p = this.placed;
    const s = p.scale[k] * f;
    _y.set(p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]).normalize();
    const yaw = treeYaw(k, Math.floor(p.shape[k] / TREE_VARIANTS), _y);
    const ref = Math.abs(_y.y) < 0.99 ? _x.set(0, 1, 0) : _x.set(1, 0, 0);
    const tx = _z.crossVectors(ref, _y).normalize();
    const tz = new THREE.Vector3().crossVectors(tx, _y);
    const X = tx.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(tz, Math.sin(yaw));
    const Z = new THREE.Vector3().crossVectors(X, _y);
    _m.makeBasis(X.multiplyScalar(s), _p.copy(_y).multiplyScalar(s), Z.multiplyScalar(s));
    _m.setPosition(p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]);
    _m.toArray(p.matrix, k * 16);
    const d = this.impostors.geometry.getAttribute('iData') as THREE.InstancedBufferAttribute;
    if (!this.hiddenT[k]) (d.array as Float32Array)[k * 4 + 1] = s;
    (d.array as Float32Array)[k * 4] = yaw;
    d.needsUpdate = true;
  }

  /** Spell book: wild trees growing to full size (per frame; nowS in seconds). */
  growWild(nowS: number): void {
    if (!this.growing.size) return;
    for (const [k, t0] of this.growing) {
      const f = Math.min(1, (nowS - t0) / GROW_S);
      // Fast at first, settling: a spring-like ease out.
      const e = 1 - Math.pow(1 - f, 3);
      this.wildMatrix(k, Math.max(0.05, e));
      if (f >= 1) this.growing.delete(k);
    }
    this.dirty = true;
  }

  static async create(renderer: THREE.WebGPURenderer, list: TreeList, ground: (x: number, y: number, z: number) => number, software = false, desert = false, jungle = false, savanna = false, tundra = false, mire = false, ash = false, ember = false, stone = false, salt = false, coastCm: Int32Array | null = null): Promise<TreeView> {
    const tx = await loadTreeTextures(renderer, software, desert, jungle, savanna, tundra, mire, ash, ember, stone, salt);
    coast = coastCm;
    return new TreeView(tx, renderer, list, ground);
  }

  /** Per frame: uniforms; rewrites the near / mid instance lists when the camera has moved REBUILD_M. */
  update(camera: THREE.Camera, sunDir: THREE.Vector3, sunColour: THREE.Color): void {
    uEye.value.copy(camera.position);
    uSunDir.value.copy(sunDir);
    uSunCol.value.copy(sunColour);
    if (this.dirty || camera.position.distanceToSquared(this.last) > REBUILD_M * REBUILD_M) this.rebuild(camera.position);
    this.dirty = false;
  }

  /** Step 9a: takes a tree out of (or back into) the normal drawing: near, mid and impostor. */
  setHidden(k: number, on: boolean): void {
    this.hide(k, on ? this.hiddenT[k] | 1 : this.hiddenT[k] & ~1);
  }

  /** Step 219: a tree where the player has never looked is not drawn at all, felled or not. */
  setUnknown(k: number, on: boolean): void {
    this.hide(k, on ? this.hiddenT[k] | 2 : this.hiddenT[k] & ~2);
  }

  private hide(k: number, flags: number): void {
    const was = this.hiddenT[k], on = flags > 0;
    this.hiddenT[k] = flags;
    if (was > 0 === on || k === this.elder) return void (this.dirty = true);
    const a = this.impostors.geometry.getAttribute('iData') as THREE.InstancedBufferAttribute;
    (a.array as Float32Array)[k * 4 + 1] = on ? 0 : this.placed.scale[k];
    a.needsUpdate = true;
    this.dirty = true;
  }

  /** Step 12a: trees near a spot (world, metres) stand on the ground as it is now (a land spell moved it). */
  reground(x: number, y: number, z: number, radius: number): number {
    const p = this.placed;
    const list = this.around(x, y, z, radius, []);
    if (!list.length) return 0;
    const a = this.impostors.geometry.getAttribute('iPos') as THREE.InstancedBufferAttribute;
    for (const k of list) {
      const l = Math.hypot(p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]);
      const dx = p.pos[k * 3] / l, dy = p.pos[k * 3 + 1] / l, dz = p.pos[k * 3 + 2] / l;
      const h = this.groundFn(dx, dy, dz);
      p.ground[k] = h;
      const r = PLANET_RADIUS + h - SINK_M;
      p.pos[k * 3] = dx * r; p.pos[k * 3 + 1] = dy * r; p.pos[k * 3 + 2] = dz * r;
      p.matrix[k * 16 + 12] = dx * r; p.matrix[k * 16 + 13] = dy * r; p.matrix[k * 16 + 14] = dz * r;
    }
    a.needsUpdate = true;
    this.dirty = true;
    return list.length;
  }

  /** Step 9a: the tree's placed matrix (base on the ground, its turn and scale). */
  placedMatrix(k: number, out: THREE.Matrix4): THREE.Matrix4 {
    return out.fromArray(this.placed.matrix, k * 16);
  }

  /**
   * Step 182: how a tree is drawn now: its shape (the simpler level: enough for a line round it), where it stands or
   * lies, and, felled, what is left of it (null: nothing to draw).
   */
  drawnOf(k: number): { shape: TreeShape; m: THREE.Matrix4; spec: TreeSpecial | null } | null {
    const p = this.placed;
    if (k < 0 || k >= p.count) return null;
    const shape = k === this.elder && this.elderWhole ? this.elderWhole : this.shapes[1][p.shape[k]];
    if (!this.hiddenT[k]) return { shape, m: this.placedMatrix(k, new THREE.Matrix4()), spec: null };
    // (Its stump, clip below 0, is drawn on its own beside the fallen trunk.)
    const spec = this.specials.find((s) => s.k === k && s.clip >= 0);
    return spec ? { shape, m: spec.m, spec } : null;
  }

  /** Step 9a: a tree's top (m, before its scale) and its scale. */
  shapeInfo(k: number): { top: number; scale: number; tint: number[] } {
    const p = this.placed;
    return { top: this.shapeTop[p.shape[k]], scale: p.scale[k], tint: [p.tint[k * 3], p.tint[k * 3 + 1], p.tint[k * 3 + 2]] };
  }

  /** Step 9a: draws these trees on their own (up to SPECIALS), each with its matrix, clip, trim and wind. */
  setSpecials(list: readonly TreeSpecial[]): void {
    const n = Math.min(SPECIALS, list.length);
    const p = this.placed;
    this.specials = list;
    for (let i = 0; i < n; i++) {
      const sp = list[i];
      const k = sp.k;
      this._v4.set(p.tint[k * 3], p.tint[k * 3 + 1], p.tint[k * 3 + 2], 2 + i);
      (uSpec.array[i] as THREE.Vector4).set(sp.clip, sp.wind, sp.trimA, sp.trimY);
      // (One that has not moved is left as it is: any change sends every tree's place to the graphics card again.)
      if (i < this.specN && !this.specMoved(i, k, sp.m)) continue;
      for (let lod = 0; lod < 2; lod++) {
        const slot = this.capacity + i * 2 + lod;
        for (const m of [this.bark, this.leaves]) {
          m.setGeometryIdAt(slot, this.geomIds[lod][p.shape[k]]);
          m.setMatrixAt(slot, sp.m);
          m.setColorAt(slot, this._v4 as unknown as THREE.Color);
          m.setVisibleAt(slot, true);
        }
      }
    }
    for (let i = n; i < this.specN; i++)
      for (let lod = 0; lod < 2; lod++)
        for (const m of [this.bark, this.leaves]) m.setVisibleAt(this.capacity + i * 2 + lod, false);
    this.specN = n;
  }

  /** Whether special i is another tree, or somewhere else, than when it was last written (and notes it). */
  private specMoved(i: number, k: number, m: THREE.Matrix4): boolean {
    const was = this.specWas, o = i * 17, e = m.elements;
    let moved = was[o] !== k;
    was[o] = k;
    for (let j = 0; j < 16; j++) {
      const v = Math.fround(e[j]);
      if (was[o + 1 + j] !== v) {
        was[o + 1 + j] = v;
        moved = true;
      }
    }
    return moved;
  }

  /** Step 77: where the mid level ends (MID_END, or 90 m on the Lowest preset: impostors beyond); redone next frame. */
  setMidEnd(m: number): void {
    if (m === midEndNow) return;
    midEndNow = m;
    uMidEnd.value = m;
    this.last.set(1e9, 1e9, 1e9);
  }

  private rebuild(eye: THREE.Vector3): void {
    this.last.copy(eye);
    this.rebuilds++;
    const p = this.placed;
    const margin = REBUILD_M + 2;
    const reach = midEndNow + margin;
    const nb = p.bucketStart.length - 1;
    // Gather (geometry, tree) pairs per level, grouped by geometry so instances of one shape are consecutive.
    const perGeom: number[][] = Array.from({ length: this.geomIds[0].length * 2 }, () => []);
    let near = 0, mid = 0;
    for (let b = 0; b < nb; b++) {
      const s0 = p.bucketStart[b], s1 = p.bucketStart[b + 1];
      if (s0 === s1) continue;
      const dx = p.bucketCentre[b * 3] - eye.x, dy = p.bucketCentre[b * 3 + 1] - eye.y, dz = p.bucketCentre[b * 3 + 2] - eye.z;
      if (dx * dx + dy * dy + dz * dz > (reach + 45) ** 2) continue;
      for (let q = s0; q < s1; q++) {
        const k = p.order[q];
        if (this.hiddenT[k] || k >= this.wildFrom || k === this.elder) continue;
        const ex = p.pos[k * 3] - eye.x, ey = p.pos[k * 3 + 1] - eye.y, ez = p.pos[k * 3 + 2] - eye.z;
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (d < NEAR_END + margin) {
          perGeom[p.shape[k]].push(k);
          near++;
        }
        if (d > NEAR_END - NEAR_FADE - margin && d < reach) {
          perGeom[this.geomIds[0].length + p.shape[k]].push(k);
          mid++;
        }
      }
    }
    // Spell book: wild trees (Wildwood) are in no bucket: each checked on its own.
    for (const k of this.wildOn) {
      if (this.hiddenT[k]) continue;
      const ex = p.pos[k * 3] - eye.x, ey = p.pos[k * 3 + 1] - eye.y, ez = p.pos[k * 3 + 2] - eye.z;
      const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (d < NEAR_END + margin) {
        perGeom[p.shape[k]].push(k);
        near++;
      }
      if (d > NEAR_END - NEAR_FADE - margin && d < reach) {
        perGeom[this.geomIds[0].length + p.shape[k]].push(k);
        mid++;
      }
    }
    let slot = 0;
    for (let g = 0; g < perGeom.length && slot < this.capacity; g++) {
      const lod = g < this.geomIds[0].length ? 0 : 1;
      const geom = this.geomIds[lod][g % this.geomIds[0].length];
      for (const k of perGeom[g]) {
        if (slot >= this.capacity) break;
        _m.fromArray(p.matrix, k * 16);
        _c.setRGB(p.tint[k * 3], p.tint[k * 3 + 1], p.tint[k * 3 + 2]);
        for (const m of [this.bark, this.leaves]) {
          m.setGeometryIdAt(slot, geom);
          m.setMatrixAt(slot, _m);
          m.setColorAt(slot, _c);
          m.setVisibleAt(slot, true);
        }
        slot++;
      }
    }
    // Step 95: the Crimson Elder, at any distance.
    if (this.elder >= 0 && !(this.hiddenT[this.elder] & 2) && slot < this.capacity) {
      _m.fromArray(p.matrix, this.elder * 16);
      _c.setRGB(0.86, 0.72, 0.9);
      for (const m of [this.bark, this.leaves]) {
        m.setGeometryIdAt(slot, this.elderGeom);
        m.setMatrixAt(slot, _m);
        m.setColorAt(slot, _c);
        m.setVisibleAt(slot, true);
      }
      slot++;
    }
    for (let i = slot; i < this.used; i++) {
      this.bark.setVisibleAt(i, false);
      this.leaves.setVisibleAt(i, false);
    }
    this.used = slot;
    this.nearCount = near;
    this.midCount = mid;
  }

  /** Step 95: the Crimson Elder's own shape, in metres (its place in the list keeps the scale that gives its height). */
  private elderShape(k: number, cards: CardInfo[]): TreeShape {
    const p = this.placed;
    this.elder = k;
    p.scale[k] = ELDER.height / this.shapeTop[p.shape[k]];
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    _m.fromArray(p.matrix, k * 16).extractBasis(X, Y, Z);
    X.normalize(); Y.normalize(); Z.normalize();
    const at = new THREE.Vector3(p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]);
    _m.makeBasis(X, Y, Z).setPosition(at);
    _m.toArray(p.matrix, k * 16);
    const q = new THREE.Vector3(), base = at.length();
    return buildElder(cards, (x, z) => {
      q.copy(at).addScaledVector(X, x).addScaledVector(Z, z).normalize();
      const r = PLANET_RADIUS + this.groundFn(q.x, q.y, q.z);
      // (The height along the trunk's own up: the planet curves away under the roots.)
      return r * q.dot(Y) - base;
    });
  }

  /**
   * Canopy top at a unit direction (m above sea level), or -Infinity: for the camera, which keeps its clearance
   * over crowns. Smooth at crown edges, so the camera rises gently.
   */
  canopyHeight(x: number, y: number, z: number): number {
    const p = this.placed;
    dirToFace(x, y, z, _fs);
    const bi = Math.floor(_fs.s / BUCKET_CELLS);
    const bj = Math.floor(_fs.t / BUCKET_CELLS);
    let best = -Infinity;
    const R = PLANET_RADIUS;
    for (let oj = -1; oj <= 1; oj++)
      for (let oi = -1; oi <= 1; oi++) {
        const ci = bi + oi, cj = bj + oj;
        if (ci < 0 || cj < 0 || ci >= BUCKETS || cj >= BUCKETS) continue;
        const b = (_fs.face * BUCKETS + cj) * BUCKETS + ci;
        for (let q = p.bucketStart[b]; q < p.bucketStart[b + 1]; q++) {
          const k = p.order[q];
          if (this.hiddenT[k] & 2) continue; // (Step 219: the camera must not rise over trees nobody has found.)
          const r = R + p.ground[k];
          const dx = p.pos[k * 3] / r - x, dy = p.pos[k * 3 + 1] / r - y, dz = p.pos[k * 3 + 2] / r - z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * R;
          const cr = this.shapeCrownR[p.shape[k]] * p.scale[k];
          if (d > cr + 3) continue;
          const w = d < cr ? 1 : 1 - (d - cr) / 3;
          const top = p.ground[k] + this.shapeTop[p.shape[k]] * p.scale[k] * (w * w * (3 - 2 * w));
          if (top > best) best = top;
        }
      }
    return best;
  }

  /** True if a trunk stands within `r` metres of a unit direction (stand-ins walk around trunks). */
  trunkNear(x: number, y: number, z: number, r = 0.7): boolean {
    const p = this.placed;
    dirToFace(x, y, z, _fs);
    const b = bucketOf(_fs.face, _fs.s, _fs.t);
    const R = PLANET_RADIUS;
    for (let q = p.bucketStart[b]; q < p.bucketStart[b + 1]; q++) {
      const k = p.order[q];
      const rr = R + p.ground[k];
      const dx = p.pos[k * 3] / rr - x, dy = p.pos[k * 3 + 1] / rr - y, dz = p.pos[k * 3 + 2] / rr - z;
      if ((dx * dx + dy * dy + dz * dz) * R * R < r * r) return true;
    }
    return false;
  }

  /** Trees (indices) within r metres of a point (m), from the bucket grid. */
  private around(px: number, py: number, pz: number, r: number, out: number[]): number[] {
    out.length = 0;
    const p = this.placed;
    const l = Math.hypot(px, py, pz);
    dirToFace(px / l, py / l, pz / l, _fs);
    const bi = Math.floor(_fs.s / BUCKET_CELLS), bj = Math.floor(_fs.t / BUCKET_CELLS);
    for (let oj = -1; oj <= 1; oj++)
      for (let oi = -1; oi <= 1; oi++) {
        const ci = bi + oi, cj = bj + oj;
        if (ci < 0 || cj < 0 || ci >= BUCKETS || cj >= BUCKETS) continue;
        const b = (_fs.face * BUCKETS + cj) * BUCKETS + ci;
        for (let q = p.bucketStart[b]; q < p.bucketStart[b + 1]; q++) {
          const k = p.order[q];
          const dx = p.pos[k * 3] - px, dy = p.pos[k * 3 + 1] - py, dz = p.pos[k * 3 + 2] - pz;
          if (dx * dx + dy * dy + dz * dz < r * r) out.push(k);
        }
      }
    return out;
  }

  /**
   * Tools (screenshots): the forest edge or birch grove nearest a direction. Returns where to stand (a unit direction
   * on open ground outside the trees, 'stand') and what to face ('tree').
   *  - 'edge': a pine forest edge seen from open ground ~22 m out.
   *  - 'grove': a group of birches seen from ~30 m out.
   */
  findSpot(kind: 'edge' | 'grove', near: number[], facing: number[] | null = null): { stand: number[]; tree: number[] } | null {
    const p = this.placed;
    const nb: number[] = [];
    let best: { stand: number[]; tree: number[] } | null = null;
    let bestD = Infinity;
    const out = kind === 'edge' ? 22 : 30;
    for (let k = 0; k < p.count; k++) {
      const px = p.pos[k * 3], py = p.pos[k * 3 + 1], pz = p.pos[k * 3 + 2];
      const l = Math.hypot(px, py, pz);
      const dn = (px / l - near[0]) ** 2 + (py / l - near[1]) ** 2 + (pz / l - near[2]) ** 2;
      if (dn >= bestD) continue;
      const birch = p.shape[k] >= TREE_VARIANTS;
      if (kind === 'grove' && !birch) continue;
      this.around(px, py, pz, 18, nb);
      const same = nb.filter((j) => (p.shape[j] >= TREE_VARIANTS) === birch).length;
      if (kind === 'edge' ? nb.length < 12 : same < 6) continue;
      let cx = 0, cy = 0, cz = 0;
      for (const j of nb) {
        cx += p.pos[j * 3];
        cy += p.pos[j * 3 + 1];
        cz += p.pos[j * 3 + 2];
      }
      let ox = px - cx / nb.length, oy = py - cy / nb.length, oz = pz - cz / nb.length;
      // Level: only the part along the ground (a tree up a slope from its neighbours must not point the stand up).
      const ur = (ox * px + oy * py + oz * pz) / (l * l);
      ox -= px * ur;
      oy -= py * ur;
      oz -= pz * ur;
      const ol = Math.hypot(ox, oy, oz);
      if (ol < 3) continue;
      // Facing: the trees must lie in this direction from where the camera stands (e.g. towards a low sun).
      if (facing && -(ox * facing[0] + oy * facing[1] + oz * facing[2]) / ol < 0.6) continue;
      const sx = px + (ox / ol) * out, sy = py + (oy / ol) * out, sz = pz + (oz / ol) * out;
      if (this.around(sx, sy, sz, out * 0.7, nb).length > 0) continue;
      // Open ground behind the stand too, where the camera's eye is (about 25 m further back at the closest zoom).
      const bx = sx + (ox / ol) * 25, by = sy + (oy / ol) * 25, bz = sz + (oz / ol) * 25;
      if (this.around(bx, by, bz, 16, nb).length > 0) continue;
      const sl = Math.hypot(sx, sy, sz);
      // Fairly level and dry all the way back to where the eye is: the ground every 5 m from the tree out to 50 m
      // behind the stand within 3 m of the tree's ground (no hill between the camera and the trees).
      let level = true;
      for (let m = 5; m <= out + 50 && level; m += 5) {
        const qx = px + (ox / ol) * m, qy = py + (oy / ol) * m, qz = pz + (oz / ol) * m;
        const ql = Math.hypot(qx, qy, qz);
        const g = this.groundFn(qx / ql, qy / ql, qz / ql);
        level = Math.abs(g - p.ground[k]) <= 3 && g > 1;
      }
      if (!level) continue;
      bestD = dn;
      best = { stand: [sx / sl, sy / sl, sz / sl], tree: [px / l, py / l, pz / l] };
    }
    return best;
  }

  /** Tools: tree base positions (m) and shapes, e.g. to find a forest edge for screenshots. */
  treeAt(k: number): { pos: number[]; shape: number; scale: number } {
    const p = this.placed;
    return { pos: [p.pos[k * 3], p.pos[k * 3 + 1], p.pos[k * 3 + 2]], shape: p.shape[k], scale: p.scale[k] };
  }
  get total(): number {
    return this.placed.count;
  }
}
