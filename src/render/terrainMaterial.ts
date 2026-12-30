import * as THREE from 'three/webgpu';
import {
  abs, attribute, bitXor, cross, cubeTexture, shiftRight, uint, cameraPosition, clamp, dFdx, dFdy, dot, exp2, float, floor, fract, int, length, max, mix,
  normalGeometry, normalize, positionGeometry, positionWorld, pow, select, sin, smoothstep, sqrt, texture,
  transformNormalToView, vec2, vec3, vec4, Fn, If,
} from 'three/tsl';
import { seaTime } from './sea';
import { ABSORB, LAKE_DEEP, LAKE_SHALLOW, WATER_DEEP, WATER_SHALLOW, WATER_TONE_DEPTH } from './seaLook';
import { MAT, materialWeights, snowWeight, type Ops } from './groundRules';
import { FACE_SIZE_M, MORPH_START, SPLIT } from './terrainLod';
import { R } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { volcanic } from './volcanic';
import { inlandWater } from './lakeGround';
import { ASH_DUST, DUST, fallAt, grassWave, rainRings, roughSea, streams, trail, uGreySky, uMood } from './weather';
import { shareNode } from './weatherKinds';
import { fenMist, fenMistU, terrainKinds, washWet } from './terrainKinds';
import { swellGround, swellLift } from './swell';
import { biteGround } from './hungerGround';
import { pathGround } from './pathGround';
import { quakeGround } from './quakeGround';
import { fixedArray, uniform } from './sharedUniforms';

/** Step 12a: texture layers of the volcanic ground (after the boulder stone, layer 8). */
export const LAYER_LAVA = 9;
export const LAYER_CRUST = 10;
export const LAYER_BASALT = 11;
/** Step 67: river pebbles (beds and fords) and wet bank rock (art/raw/t9). */
export const LAYER_RIVERBED = 12;
export const LAYER_WETROCK = 13;
const LAYERS = 14;
/** Step 79 (Sunscar, art/raw/t10): the desert's layers, appended after the ground's 14 only on a planet with desert. */
export const LAYER_DUNESAND = 14;
export const LAYER_GRAVEL = 15;
export const LAYER_CLAYPAN = 16;
export const LAYER_SALT = 17;
export const LAYER_SANDSTONE = 18;
const DESERT_LAYERS = 19;
/**
 * Step 82 (Greenwild, art/raw/t11): the jungle's five layers, appended after the desert's when both are on the planet
 * (after the ground's 14 otherwise): leaf litter, moss loam, red mud, swamp mud, mossy rock (offsets from its base).
 */
const J_ROCK = 4;
const JUNGLE_COUNT = 5;
/**
 * Step 84 (Goldgrass, art/raw/t12): the savanna's five layers, after the jungle's (or the desert's, or the ground's 14):
 * dry grass, red earth, cracked mud, granite, burnt grass (offsets from its base).
 */
const S_ROCK = 3;
const SAVANNA_COUNT = 5;
const SAVANNA_ROTATION = [1.15, 2.4, 0.7, 0, 1.9];
const SAVANNA_NORMAL = [1.0, 0.9, 0.9, 0.7, 0.9];
/**
 * Step 86 (Frostmoor, art/raw/t13): the tundra's five layers, after the savanna's (or whatever comes before): snow, ice
 * crust, lake ice, moss, frost rock (offsets from its base).
 */
const T_ROCK = 4;
const TUNDRA_COUNT = 5;
const TUNDRA_ROTATION = [0.6, 1.7, 0, 2.3, 0.9];
const TUNDRA_NORMAL = [0.8, 0.9, 0.5, 1.0, 1.0];
/**
 * Step 90 (Mirefen, art/raw/t14): the swamp's five layers, after the tundra's (or whatever comes before): peat, mud,
 * duckweed, bog moss, root mud (offsets from its base). It has no rock of its own: its rock and cliffs keep the green
 * land's.
 */
const MIRE_COUNT = 5;
/** Step 92: the Ashlands' layers (basalt, ash, cinder, lava crust, sulphur), after the swamp's. */
const ASH_COUNT = 5;
const ASH_ROTATION = [1.2, 0.45, 2.4, 1.75, 0.95];
const ASH_NORMAL = [1.0, 0.8, 1.0, 1.0, 0.8];
const A_LAVACRUST = 3;
/** Step 94: Emberleaf's layers (red leaves, gold leaves, autumn grass, leaf mud, mossy rock), after the Ashlands'. */
const EMBER_COUNT = 5;
const EMBER_ROTATION = [0.8, 2.05, 1.4, 0.25, 2.6];
const EMBER_NORMAL = [1.0, 1.0, 0.7, 0.9, 1.0];
/** Step 94: Emberleaf water: amber shallows; its streams and pools stained like weak tea, but clear. */
const EMBER_SHALLOW = vec3(0.1, 0.085, 0.045);
const EMBER_TARN = vec3(0.95, 0.66, 0.32);
/** Step 96: Stonecrown's layers (grey granite, scree, heather mat, mountain grass, gravel path), after Emberleaf's. */
const C_GRANITE = 0;
const C_SCREE = 1;
const STONE_COUNT = 5;
const STONE_ROTATION = [0, 1.3, 2.2, 0.55, 1.85];
const STONE_NORMAL = [1.0, 1.0, 0.8, 0.7, 0.8];
/** Step 96: Stonecrown water: cold steel-blue shallows; its lakes milky glacier blue (rock flour hanging in the water). */
const STONE_SHALLOW = vec3(0.045, 0.085, 0.1);
const STONE_TARN = vec3(0.13, 0.33, 0.38);
/** Step 98: Saltshore's layers (pale rippled sand, firm damp sand, tideline, shore rock, planted sand), after Stonecrown's. */
const SALT_COUNT = 5;
const SALT_ROTATION = [0, 0.8, 2.1, 0.45, 1.6];
const SALT_NORMAL = [0.8, 0.7, 0.9, 1.0, 0.8];
/** Step 98: Saltshore water: bright clear turquoise over pale sand. */
const SALT_BED = vec3(0.5, 0.42, 0.3);
const SALT_SHALLOW = vec3(0.035, 0.255, 0.26);
/** Step 92: Ashlands water: dark slate sea shallows; the warm pools milky blue-green. */
const ASH_SHALLOW = vec3(0.022, 0.03, 0.034);
const ASH_POOL = vec3(0.16, 0.36, 0.34);
/** Step 92: the lava crust's cracks: their own orange, burning. */
const ASH_GLOW = vec3(2.2, 0.75, 0.18);
const MIRE_ROTATION = [0.35, 2.15, 1.05, 2.7, 1.5];
const MIRE_NORMAL = [1.0, 1.0, 0.6, 0.9, 1.0];
/** Black peat water of the fen's shallows (linear), and its tint on hill lakes. */
const MIRE_SHALLOW = vec3(0.028, 0.026, 0.012);
const MIRE_TARN = vec3(0.34, 0.33, 0.2);
/** Snow line of the Frostmoor (m): the rules' TUNDRA_RULES.snowCm. */
const TUNDRA_SNOW_M = 12.5;
/** Cold dark green-blue of tundra shallows (linear). */
const TUNDRA_SHALLOW = vec3(0.05, 0.1, 0.11);
/** Muddy olive-brown of savanna shallows and waterholes (linear), and the waterholes' tint. */
const SAVANNA_SHALLOW = vec3(0.16, 0.13, 0.06);
const SAVANNA_TARN = vec3(0.7, 0.6, 0.4);
/** Tea-brown of jungle shallows and lagoons (linear), and the jungle tarn's tint. */
const JUNGLE_SHALLOW = vec3(0.13, 0.085, 0.03);
const JUNGLE_TARN = vec3(0.62, 0.5, 0.3);
/** Turquoise of shallow desert seas and the jade of oasis water (linear), mixed into the water tones on Sunscar. */
const DESERT_SHALLOW = vec3(0.05, 0.42, 0.4);
const OASIS_TINT = vec3(0.55, 0.95, 0.72);

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose; the graph is checked when built. */
type N = any;

/**
 * The game camera's position, for the level-of-detail morph. Not the built-in camera position: shadow and
 * depth passes draw the terrain from other cameras and must morph it exactly as the main view does.
 */
export const morphEye = uniform(new THREE.Vector3());
/** 1 = cliff walls drawn with level strata, ledge shading and wet streaks (step 5b); 0 = off (speed checks). */
export const uCliffs = uniform(1);
/** Step 77: the chunks' split distance factor (lodSplit.k in terrainLod.ts; the morph must end where chunks split). */
export const uSplit = uniform(SPLIT);

/** The placement rules as shader maths. */
const tslOps: Ops<N> = {
  k: (v) => float(v),
  ss: (a, b, x) => smoothstep(a, b, x),
  mul: (a, b) => a.mul(b),
  inv: (a) => float(1).sub(a),
  max: (a, b) => max(a, b),
};

const SNOW = vec3(0.81, 0.8, 0.78); // linear of #e9e8e4
const SEA_FLOOR = vec3(0.046, 0.06, 0.042); // linear of the old muddy sea-floor tone
const SEABED_SAND = vec3(0.4, 0.35, 0.26); // pale sea sand on the flat seabed (turns turquoise under water)
/** Fixed rotation per material (radians), so no two materials share a grid direction. */
const ROTATION = [0.61, 2.03, 1.17, 2.71, 0.37, 1.83, 0, 2.37, 1.1, 0.4, 1.4, 2.2, 0.9, 1.6, 0.25, 1.35, 2.55, 0.75, 0]; // cliff (6): turned per pixel so its strata stay level
/** Normal map strength per material (the maps are baked at full strength; this trims them in the shader). */
const NORMAL_STRENGTH = [1.0, 1.0, 1.0, 0.9, 0.8, 1.0, 0.7, 1.0, 1.0, 0.9, 1.0, 1.0, 1.0, 0.9, 0.9, 1.0, 0.9, 0.8, 0.6];
/** Step 82: the jungle layers' (mossy rock 0: its strata stay level like the cliff's). */
const JUNGLE_ROTATION = [0.55, 1.95, 2.85, 1.25, 0];
const JUNGLE_NORMAL = [1.0, 0.9, 0.9, 0.85, 0.6];
/** Step 12a: glow of fresh lava (linear, times the texture's own colour) and of a crust's cracks as it cools. */
const LAVA_HOT = vec3(1.0, 0.42, 0.08);
const LAVA_COOL = vec3(0.7, 0.07, 0.01);

/** Cheap hash noise (much cheaper than gradient noise; these only steer large, soft variation). */
const hash2 = (v: N): N => fract(sin(dot(v, vec2(127.1, 311.7))).mul(43758.5453));
const hash3 = (v: N): N => fract(sin(dot(v, vec3(127.1, 311.7, 74.7))).mul(43758.5453));
/**
 * Exact integer hash (0..1) of a whole number j and a salt. The tile offsets must come out bit-identical wherever
 * the same placement is sampled: a sin() hash amplifies tiny rounding differences between the inlined copies of
 * the sampling code into visibly different offsets, which showed as dotted lines where one copy hands over to
 * another (band edges and projection-axis swaps; step 4b).
 */
function cellHash(j: N, salt: number): N {
  let x: N = uint(int(j).add(int(salt)));
  x = x.mul(uint(1664525)).add(uint(1013904223));
  x = bitXor(x, shiftRight(x, uint(16))).mul(uint(73244475));
  x = bitXor(x, shiftRight(x, uint(16))).mul(uint(73244475));
  x = bitXor(x, shiftRight(x, uint(16)));
  return float(x).mul(1 / 4294967296);
}
/** 2D value noise, 0..1. */
function noise2(p: N): N {
  const i: N = floor(p).toVar();
  const f = fract(p);
  const u: N = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const a = hash2(i);
  const b = hash2(i.add(vec2(1, 0)));
  const c = hash2(i.add(vec2(0, 1)));
  const d = hash2(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
/** 3D value noise, 0..1. */
function noise3(p: N): N {
  const i: N = floor(p).toVar();
  const f = fract(p);
  const u: N = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const h = (x: number, y: number, z: number): N => hash3(i.add(vec3(x, y, z)));
  const x0 = mix(mix(h(0, 0, 0), h(1, 0, 0), u.x), mix(h(0, 1, 0), h(1, 1, 0), u.x), u.y);
  const x1 = mix(mix(h(0, 0, 1), h(1, 0, 1), u.x), mix(h(0, 1, 1), h(1, 1, 1), u.x), u.y);
  return mix(x0, x1, u.z);
}

/** (Real functions in the shader: nested noise written out in full made the builder's work, and its memory, explode.) */
const meltNoise: N = Fn(([q]: N[]) => noise3(q)).setLayout({ name: 'meltNoise', type: 'float', inputs: [{ name: 'q', type: 'vec3' }] });
/**
 * Step 256: a Fire Mountain's lava runs downhill: dark plates of skin that drift, fold and crack over the melt, slower and
 * darker as it cools, until only thin red lines are left in black rock. at: the place; n, u: the ground's own way up and
 * the planet's; h: heat; t: seconds. Its glow, and how pale the skin is.
 */
const TRY: N = ((globalThis as Record<string, unknown>).__lava ??= uniform(new THREE.Vector4(0.75, 0.015, 0.36, 0.045)));
const meltAt: N = Fn(([at, n, u, h, t, TK]: N[]) => {
  const down: N = n.sub(u.mul(dot(n, u))).toVar(), steep: N = length(down).toVar(), way: N = down.div(steep.max(0.002)).toVar();
  const speed: N = steep.mul(4.2).add(0.3).mul(smoothstep(0.35, 0.95, h)).toVar(), a: N = fract(t.div(3)).toVar(), b: N = fract(a.add(0.5)).toVar();
  const skin = (k: N, from: number): N => { const q: N = at.sub(way.mul(speed.mul(k).mul(3))).add(from).toVar(), n1: N = meltNoise(q.mul(TK.z)).toVar(), n2: N = meltNoise(q.mul(TK.z.mul(3)).add(n1.mul(1.5))).toVar(); return vec2(n1.sub(0.5).add(n2.sub(0.5).mul(0.55)), n2).toVar(); };
  const s1: N = skin(a, 0), s2: N = skin(b, 37), s: N = mix(s1, s2, abs(a.mul(2).sub(1))).toVar();
  const young: N = smoothstep(0.62, 0.99, h).toVar(), wide: N = young.mul(TK.w).add(h.mul(0.035)).add(0.012).toVar();
  const vein: N = smoothstep(wide, wide.mul(0.12), abs(s.x)).toVar(), pool: N = smoothstep(0.2, 0.42, s.x).mul(young).toVar();
  const g: N = max(vein, pool.mul(0.85)).mul(h.mul(0.75).add(0.25)).mul(smoothstep(0.015, 0.12, h)).toVar();
  const c: N = mix(mix(vec3(0.36, 0.008, 0.0006), vec3(0.95, 0.075, 0.004), smoothstep(0.05, 0.6, g)), vec3(1, 0.3, 0.03), smoothstep(0.75, 1.1, g)).toVar();
  return vec4(c.mul(g).mul(g.mul(0.75).add(0.42)).mul(TK.x).add(vec3(1, 0.06, 0.004).mul(TK.y).mul(young)), s.y);
}).setLayout({ name: 'meltAt', type: 'vec4', inputs: [{ name: 'at', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'u', type: 'vec3' }, { name: 'h', type: 'float' }, { name: 't', type: 'float' }, { name: 'TK', type: 'vec4' }] });

/**
 * Per-material constants, looked up by a (dynamic) material index from a small constant array in the shader. (Until
 * step 5b this was a chain of selects at every use; with 8 materials the ground shader then took Chrome ~9-20 s to
 * compile. A uniform array compiled fast but cost several ms of CPU a frame, re-sent for every chunk and pass.)
 */
function table(rows: number[][], name: string): (idx: N) => N {
  const arr = fixedArray(rows.map((v) => new THREE.Vector4(v[0], v[1] ?? 0, v[2] ?? 0, v[3] ?? 0)), 'vec4');
  void name;
  return (idx: N): N => arr.element(idx);
}

/** Plane coordinates (a, b) for projection axis 0 (x), 1 (y) or 2 (z). */
function planeOf(axis: N, p: N): N {
  return select(axis.equal(int(0)), p.yz, select(axis.equal(int(1)), p.zx, p.xy));
}
/** Builds a world vector from (a, b) in the plane of `axis` and c along the axis. */
function fromPlane(axis: N, a: N, b: N, c: N): N {
  return select(axis.equal(int(0)), vec3(c, a, b), select(axis.equal(int(1)), vec3(b, c, a), vec3(a, b, c)));
}
function comp(axis: N, v: N): N {
  return select(axis.equal(int(0)), v.x, select(axis.equal(int(1)), v.y, v.z));
}

/**
 * The ground material: six photographed materials in texture arrays, placed by the rules in groundRules.ts.
 *
 * Per pixel: the two strongest materials are sampled with biplanar projection (the two best world axes of the
 * surface normal, so cliffs get proper rock instead of stretched smears), with explicit gradients so the
 * projection switch never upsets mip selection. Each material is warped by low-frequency noise and rotated
 * so its tile never lines up into a visible grid, then blended by height (stones poke through sand, grass
 * fills the hollows of earth). Far away each material fades to its average colour, so distant ground is calm
 * instead of shimmering. Large-scale tone noise gives the ground variation at a scale no tile can repeat.
 */
/**
 * Step 37: 'lite' is the Lowest graphics preset's ground (weak graphics chips): each material's colour texture sampled
 * once (one projection plane, one placement, no warp, no normal or surface maps), no shallow-water wobble, beach run-up
 * or cliff streaks. About 2 texture reads a pixel instead of 24. 'plain' (speed checks) uses each material's average.
 */
export type GroundMode = 'full' | 'lite' | 'plain';

export function makeTerrainMaterial(tex: TerrainTextures, groundCube: THREE.CubeTexture, mode: GroundMode | boolean = 'full'): THREE.MeshStandardNodeMaterial {
  if (typeof mode === 'boolean') mode = mode ? 'full' : 'plain';
  const textured = mode !== 'plain';
  const lite = mode === 'lite';
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  mat.name = mode === 'full' ? 'terrain' : mode === 'lite' ? 'terrain (lite)' : 'terrain (untextured)';
  const mats = tex.manifest.materials;
  // Per material: (1 / tile, cos turn, sin turn, normal strength), (fade start, fade end, average roughness, cliff
  // flag) and the average colour. Texture detail fades to the material's average late (step 3: the mid zoom looked
  // flat when it went at 16-48 tiles).
  // Step 12a: every texture layer has a row (the boulder stone, layer 8, is never chosen here).
  // Step 79: the desert's five layers too, when they were loaded (a planet with Sunscar).
  const kinds = terrainKinds();
  const desertOn = !!kinds?.hasDesert && mats.length >= DESERT_LAYERS;
  // Step 82: the jungle's layers follow the desert's (or the ground's 14).
  const jBase = desertOn ? DESERT_LAYERS : LAYERS;
  const jungleOn = !!kinds?.hasJungle && mats.length >= jBase + JUNGLE_COUNT;
  // Step 84: the savanna's after the jungle's.
  const sBase = jungleOn ? jBase + JUNGLE_COUNT : jBase;
  const savannaOn = !!kinds?.hasSavanna && mats.length >= sBase + SAVANNA_COUNT;
  // Step 86: the tundra's after the savanna's.
  const tBase = savannaOn ? sBase + SAVANNA_COUNT : sBase;
  const tundraOn = !!kinds?.hasTundra && mats.length >= tBase + TUNDRA_COUNT;
  // Step 90: the swamp's after the tundra's.
  const mBase = tundraOn ? tBase + TUNDRA_COUNT : tBase;
  const mireOn = !!kinds?.hasMire && mats.length >= mBase + MIRE_COUNT;
  // Step 92: the Ashlands' after the swamp's.
  const aBase = mireOn ? mBase + MIRE_COUNT : mBase;
  const ashOn = !!kinds?.hasAsh && mats.length >= aBase + ASH_COUNT;
  // Step 94: Emberleaf's after the Ashlands'.
  const eBase = ashOn ? aBase + ASH_COUNT : aBase;
  const emberOn = !!kinds?.hasEmber && mats.length >= eBase + EMBER_COUNT;
  // Step 96: Stonecrown's after Emberleaf's.
  const cBase = emberOn ? eBase + EMBER_COUNT : eBase;
  const stoneOn = !!kinds?.hasStone && mats.length >= cBase + STONE_COUNT;
  // Step 98: Saltshore's after Stonecrown's.
  const bBase = stoneOn ? cBase + STONE_COUNT : cBase;
  const saltOn = !!kinds?.hasSalt && mats.length >= bBase + SALT_COUNT;
  const ids = Array.from({ length: Math.min(saltOn ? bBase + SALT_COUNT : stoneOn ? cBase + STONE_COUNT : emberOn ? eBase + EMBER_COUNT : ashOn ? aBase + ASH_COUNT : mireOn ? mBase + MIRE_COUNT : tundraOn ? tBase + TUNDRA_COUNT : savannaOn ? sBase + SAVANNA_COUNT : jungleOn ? jBase + JUNGLE_COUNT : desertOn ? DESERT_LAYERS : LAYERS, mats.length) }, (_, i) => i);
  // (Rotation and normal strength by layer; the jungle's and savanna's own after whatever comes before them.)
  const rotOf = (i: number): number => (saltOn && i >= bBase ? SALT_ROTATION[i - bBase] : stoneOn && i >= cBase ? STONE_ROTATION[i - cBase] : emberOn && i >= eBase ? EMBER_ROTATION[i - eBase] : ashOn && i >= aBase ? ASH_ROTATION[i - aBase] : mireOn && i >= mBase ? MIRE_ROTATION[i - mBase] : tundraOn && i >= tBase ? TUNDRA_ROTATION[i - tBase] : savannaOn && i >= sBase ? SAVANNA_ROTATION[i - sBase] : jungleOn && i >= jBase ? JUNGLE_ROTATION[i - jBase] : ROTATION[i]);
  const nsOf = (i: number): number => (saltOn && i >= bBase ? SALT_NORMAL[i - bBase] : stoneOn && i >= cBase ? STONE_NORMAL[i - cBase] : emberOn && i >= eBase ? EMBER_NORMAL[i - eBase] : ashOn && i >= aBase ? ASH_NORMAL[i - aBase] : mireOn && i >= mBase ? MIRE_NORMAL[i - mBase] : tundraOn && i >= tBase ? TUNDRA_NORMAL[i - tBase] : savannaOn && i >= sBase ? SAVANNA_NORMAL[i - sBase] : jungleOn && i >= jBase ? JUNGLE_NORMAL[i - jBase] : NORMAL_STRENGTH[i]);
  const strata = (i: number): boolean => i === MAT.cliff || (desertOn && i === LAYER_SANDSTONE) || (jungleOn && i === jBase + J_ROCK);
  const tabA = table(ids.map((i) => [1 / mats[i].tileM, Math.cos(rotOf(i)), Math.sin(rotOf(i)), nsOf(i)]), 'matA');
  const tabB = table(ids.map((i) => [mats[i].tileM * 40, mats[i].tileM * 130, mats[i].avgRoughness, strata(i) ? 1 : 0]), 'matB');
  const tabC = table(ids.map((i) => mats[i].avgLinear), 'matC');

  // ---- vertex: morph towards the parent chunk's shape with distance (CDLOD). end = SPLIT x parent size.
  const aux = attribute('aux', 'vec4');
  const end = uSplit.mul(FACE_SIZE_M * 2).mul(exp2(aux.x.negate()));
  const start = end.mul(MORPH_START);
  const vdist = length(positionGeometry.sub(morphEye));
  const k = vdist.sub(start).div(end.sub(start)).clamp(0, 1);
  // (Level Ground's swells lift the drawn ground as they roll through it.)
  mat.positionNode = Fn(() => {
    const at: N = mix(positionGeometry, attribute('coarsePos', 'vec3'), k).toVar();
    return at.add(normalize(at).mul(swellLift(at)));
  })();
  // The terrain group sits at the origin with no transform, so local = world.
  const nGeom = normalize(mix(normalGeometry, attribute('coarseNormal', 'vec3'), k).toVarying('vMorphNormal'));

  // ---- fragment
  const p = positionWorld;
  const up = normalize(p);
  // Height above the water here: the sea, or a hill lake's own level in its area (step 65).
  const inland = inlandWater()?.sample(up) ?? { shift: float(0), area: float(0), river: float(0), banks: float(0) };
  const h = length(p).sub(R).sub(inland.shift).toVar('gh');
  const c = dot(nGeom, up).toVar('gc'); // cos(slope)
  const grassVar = aux.y;
  // Village earth edge, frayed (step 3): small-scale noise pushes the soft mask in and out, so the edge breaks
  // into lobes and fingers, and grass tufts survive in a band just inside it. The texture height blend below
  // then decides the last few centimetres.
  const fray = noise3(p.mul(1 / 2.3)).sub(0.5).mul(0.55).add(noise3(p.mul(1 / 0.8)).sub(0.5).mul(0.3));
  const tufts = smoothstep(0.66, 0.8, noise3(p.mul(1 / 1.1).add(vec3(7.1, 3.3, 9.7)))).mul(float(1).sub(smoothstep(0.55, 0.95, aux.w)));
  const vFrayed = smoothstep(0.32, 0.62, aux.w.add(fray)).mul(float(1).sub(tufts.mul(0.85))).toVar('vill');
  // Wet line: the waterline wanders by +-12 cm along the beach (h jitter for the wet/dry rule only).
  const shoreJitter = noise3(p.mul(1 / 3.1)).sub(0.5).mul(0.42).add(noise3(p.mul(1 / 0.9)).sub(0.5).mul(0.12));
  // Broad slope (over ~7 m, from the ground cube): rock needs the ground to be steep at that scale too, so a short
  // bank of a few metres reads as earth or grass instead of a pale rock patch (step 4b).
  const gCube = cubeTexture(groundCube, p).toVar('gCube');
  const steepBroad = gCube.g;
  const lake = max(gCube.b, inland.area); // 1 in and around enclosed lakes (no waves there), hill lakes and rivers too
  const cBroad = float(1).div(sqrt(steepBroad.mul(steepBroad).add(1)));
  const wBase = materialWeights(tslOps, h.add(shoreJitter), c, aux.z, vFrayed, cBroad);
  // Wet band is mostly damp sand (darker, smoother, slightly glossy); the pebbly wet-sand texture only in patches.
  const pebbles = smoothstep(0.62, 0.8, noise3(p.mul(1 / 1.6).add(vec3(1.7, 8.2, 4.4)))).toVar('pebbles');
  const wetW = wBase[MAT.wetsand].toVar('wetRaw');
  wBase[MAT.sand] = wBase[MAT.sand].add(wetW.mul(float(1).sub(pebbles)));
  wBase[MAT.wetsand] = wetW.mul(pebbles);
  // Step 12a: volcanic ground from the rules (red: volcanic rock, green: lava heat): lava while hot, a cooling crust,
  // then black basalt. It replaces whatever was there.
  const volc = cubeTexture(volcanic.cube, p).toVar('volc');
  const heat = volc.g.toVar('heat');
  const lavaW = smoothstep(0.6, 0.82, heat).toVar('lavaW');
  const crustW = smoothstep(0.02, 0.2, heat).mul(float(1).sub(lavaW)).toVar('crustW');
  const basaltW = max(volc.r.sub(lavaW).sub(crustW), 0).toVar('basaltW');
  const volcAll = clamp(lavaW.add(crustW).add(basaltW), 0, 1).toVar('volcAll');
  // Step 67: rivers. Their beds and fords are river pebbles (under the water and at its edge); their steep banks wet,
  // mossy rock. Volcanic ground still wins over both.
  const hasRiver = ids.length >= LAYERS;
  // Step 79: Sunscar (the terrain map's red channel), its border wobbled by noise so it never follows the grid.
  // (Step 89: over a ramp ~48 m wide, with a 22 m octave too, so the border breaks into patches over 30-50 m; the
  // Lowest preset skips that octave to keep its ground as cheap as before.)
  const kindAt = kinds?.sample(up) ?? null;
  let desert: N = float(0);
  if (desertOn && kindAt) {
    const dRaw = kindAt.desert;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(2.3, 5.1, 8.7).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(2.3, 5.1, 8.7))).sub(0.5)).add(noise3(p.mul(1 / 2.6)).sub(0.5).mul(0.4));
    desert = smoothstep(0.3, 0.7, dRaw.add(wob.mul(dRaw.mul(float(1).sub(dRaw)).mul(3)))).toVar('desert');
  }
  // Step 82: Greenwild (green channel), wobbled the same way.
  let jungle: N = float(0);
  if (jungleOn && kindAt) {
    const jRaw = kindAt.jungle;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(6.1, 0.7, 3.3).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(6.1, 0.7, 3.3))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(1.9, 2.8, 7.4))).sub(0.5).mul(0.4));
    jungle = smoothstep(0.3, 0.7, jRaw.add(wob.mul(jRaw.mul(float(1).sub(jRaw)).mul(3)))).toVar('jungle');
  }
  // Step 84: Goldgrass (blue channel), wobbled the same way.
  let savanna: N = float(0);
  if (savannaOn && kindAt) {
    const sRaw = kindAt.savanna;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(3.7, 8.2, 5.4).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(3.7, 8.2, 5.4))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(4.6, 0.9, 6.1))).sub(0.5).mul(0.4));
    savanna = smoothstep(0.3, 0.7, sRaw.add(wob.mul(sRaw.mul(float(1).sub(sRaw)).mul(3)))).toVar('savanna');
  }
  // Step 86: Frostmoor (alpha channel), wobbled the same way.
  let tundra: N = float(0);
  if (tundraOn && kindAt) {
    const tRaw = kindAt.tundra;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(7.2, 4.4, 1.1).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(7.2, 4.4, 1.1))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(3.8, 6.3, 9.2))).sub(0.5).mul(0.4));
    tundra = smoothstep(0.3, 0.7, tRaw.add(wob.mul(tRaw.mul(float(1).sub(tRaw)).mul(3)))).toVar('tundra');
  }
  // Step 90: Mirefen (the second group's red channel), wobbled the same way.
  let fen: N = float(0);
  if (mireOn && kindAt) {
    const mRaw = kindAt.mire;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(5.9, 2.6, 7.7).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(5.9, 2.6, 7.7))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(8.1, 1.5, 4.2))).sub(0.5).mul(0.4));
    fen = smoothstep(0.3, 0.7, mRaw.add(wob.mul(mRaw.mul(float(1).sub(mRaw)).mul(3)))).toVar('fen');
  }
  // Step 92: the Ashlands (the second group's green channel), wobbled the same way.
  let ashW: N = float(0);
  if (ashOn && kindAt) {
    const aRaw = kindAt.ash;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(1.4, 6.8, 3.9).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(1.4, 6.8, 3.9))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(5.2, 3.1, 8.8))).sub(0.5).mul(0.4));
    ashW = smoothstep(0.3, 0.7, aRaw.add(wob.mul(aRaw.mul(float(1).sub(aRaw)).mul(3)))).toVar('ashW');
  }
  // Step 94: Emberleaf (the second group's blue channel), wobbled the same way.
  let emberW: N = float(0);
  if (emberOn && kindAt) {
    const eRaw = kindAt.ember;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(3.7, 8.2, 1.6).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(3.7, 8.2, 1.6))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(0.9, 6.3, 2.4))).sub(0.5).mul(0.4));
    emberW = smoothstep(0.3, 0.7, eRaw.add(wob.mul(eRaw.mul(float(1).sub(eRaw)).mul(3)))).toVar('emberW');
  }
  // Step 96: Stonecrown (the second group's alpha channel), wobbled the same way.
  let stoneW: N = float(0);
  if (stoneOn && kindAt) {
    const cRaw = kindAt.stone;
    const wob = (lite ? float(0) : noise3(p.mul(1 / 22).add(vec3(8.4, 1.9, 6.2).mul(1.7))).sub(0.5).mul(1.3)).add(noise3(p.mul(1 / 9).add(vec3(8.4, 1.9, 6.2))).sub(0.5)).add(noise3(p.mul(1 / 2.6).add(vec3(2.5, 7.1, 4.8))).sub(0.5).mul(0.4));
    stoneW = smoothstep(0.3, 0.7, cRaw.add(wob.mul(cRaw.mul(float(1).sub(cRaw)).mul(3)))).toVar('stoneW');
  }
  // Step 98: Saltshore (the third group's red channel), wobbled at a finer scale: the strip is narrow.
  let saltW: N = float(0);
  const salty = saltOn && kinds ? kinds.sampleSalt(up) : null;
  if (salty) {
    const bRaw = salty.salt;
    const wob = noise3(p.mul(1 / 8).add(vec3(2.9, 5.3, 9.4))).sub(0.5).add(noise3(p.mul(1 / 2.4).add(vec3(6.6, 1.8, 3.5))).sub(0.5).mul(0.6)).add(noise3(p.mul(1 / 0.8).add(vec3(1.7, 4.4, 2.8))).sub(0.5).mul(0.25));
    saltW = smoothstep(0.3, 0.7, bRaw.add(wob.mul(bRaw.mul(float(1).sub(bRaw)).mul(4.2)))).toVar('saltW');
  }
  const bedW = hasRiver ? inland.river.mul(inland.area).mul(float(1).sub(smoothstep(0.15, 0.45, h.add(shoreJitter.mul(0.4))))).toVar('riverBedW') : float(0);
  const bankW = hasRiver
    ? inland.banks.mul(smoothstep(0.94, 0.82, c)).mul(float(1).sub(bedW)).toVar('wetRockW')
    : float(0);
  const riverAll = clamp(bedW.add(bankW), 0, 1).mul(float(1).sub(volcAll));
  const keep = float(1).sub(volcAll).mul(float(1).sub(riverAll));
  const w: N[] = wBase.map((x, i) => x.mul(keep).toVar(`w${i}`));
  if (ids.length >= 12) w.push(float(0), lavaW.mul(1.2), crustW.mul(1.2), basaltW.mul(1.2));
  if (hasRiver) w.push(bedW.mul(float(1).sub(volcAll)).mul(1.3), bankW.mul(float(1).sub(volcAll)).mul(1.3));
  if (desertOn) {
    // Step 79: the desert's ground in place of the green land's. Meadow and forest floor become dune sand in broad
    // fields, with gravel pavement and cracked claypan between them; bare earth (slopes, village floors) claypan;
    // scree gravel; rock and cliffs red sandstone (level strata). Salt crusts the flattest low pans near the sea.
    // Beaches, river beds and volcanic ground keep their own.
    const flat = w[MAT.grass].add(w[MAT.forest]);
    // (Wide ramps and two scales of noise: narrow ones drew round, hard-edged patches like a cow's hide.)
    const dunes = smoothstep(0.36, 0.66, noise3(p.mul(1 / 37).add(vec3(4.1, 9.3, 1.7))).mul(0.75).add(noise3(p.mul(1 / 9)).mul(0.25))).toVar('dunes');
    const clayN = smoothstep(0.5, 0.78, noise3(p.mul(1 / 21).add(vec3(7.7, 1.2, 3.9))).mul(0.7).add(noise3(p.mul(1 / 5.5).add(vec3(1.1, 4.2, 0.3))).mul(0.3)));
    const rest = flat.mul(float(1).sub(dunes));
    const saltM = smoothstep(0.965, 0.99, c).mul(float(1).sub(smoothstep(1.2, 3.5, h))).mul(smoothstep(0.5, 0.64, noise3(p.mul(1 / 17).add(vec3(3.3, 6.6, 2.2))))).toVar('saltM');
    const clay = rest.mul(clayN).add(w[MAT.earth]);
    const gravel = rest.mul(float(1).sub(clayN)).add(w[MAT.scree]);
    const dIn = desert.mul(float(1).sub(volcAll));
    const dOut = float(1).sub(desert);
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(dOut);
    w.push(
      flat.mul(dunes).mul(dIn),
      gravel.mul(float(1).sub(saltM)).mul(dIn),
      clay.mul(float(1).sub(saltM)).mul(dIn),
      clay.add(gravel).mul(saltM).mul(dIn).mul(1.2),
      wBase[MAT.rock].add(wBase[MAT.cliff]).mul(keep).mul(dIn),
    );
  }
  if (jungleOn) {
    // Step 82: the jungle's ground in place of the green land's. The forest floor is leaf litter; open ground moss loam
    // and litter in drifts; bare earth (slopes, trails, village floors) red mud; the shore and the swamps black swamp
    // mud, under the shallow water too; rock, cliffs, scree and the stone towers mossy rock. Volcanic ground and river
    // beds keep their own.
    const jIn = jungle.mul(float(1).sub(volcAll));
    const jOut = float(1).sub(jungle);
    const swampM = smoothstep(1.6, 0.4, h).mul(smoothstep(-1.4, -0.6, h)).toVar('swampM');
    const mossN = smoothstep(0.42, 0.7, noise3(p.mul(1 / 23).add(vec3(5.5, 2.2, 8.1))).mul(0.7).add(noise3(p.mul(1 / 6).add(vec3(0.4, 3.9, 1.6))).mul(0.3)));
    // Bare slopes are only partly red mud: drifts of leaf litter break the red up.
    const redN = smoothstep(0.38, 0.62, noise3(p.mul(1 / 15).add(vec3(2.7, 7.3, 4.4))));
    const forest = w[MAT.forest];
    const meadow = w[MAT.grass];
    const earth = w[MAT.earth];
    const rocky = w[MAT.rock].add(w[MAT.cliff]).add(w[MAT.scree]);
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    const dry = float(1).sub(swampM);
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(jOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(jungle.mul(swampM)));
    while (w.length < jBase) w.push(float(0));
    w.push(
      forest.add(meadow.mul(float(1).sub(mossN))).add(earth.mul(float(1).sub(redN))).mul(dry).mul(jIn),
      meadow.mul(mossN).mul(dry).mul(jIn),
      earth.mul(redN).mul(dry).mul(jIn),
      forest.add(meadow).add(earth).add(shore).mul(swampM).mul(jIn).mul(1.2),
      rocky.mul(jIn),
    );
  }
  if (savannaOn) {
    // Step 84: the savanna's ground in place of the green land's. Meadow and forest floor are dry grass, with drifts of
    // bare red earth and old fire scars (burnt grass) in patches; bare earth (slopes, tracks, village floors) red earth;
    // the shore and the waterholes' trampled hollows cracked mud; rock, cliffs, scree and the outcrops granite. Volcanic
    // ground and river beds keep their own.
    const sIn = savanna.mul(float(1).sub(volcAll));
    const sOut = float(1).sub(savanna);
    const flat = w[MAT.grass].add(w[MAT.forest]);
    const bareN = smoothstep(0.62, 0.8, noise3(p.mul(1 / 19).add(vec3(8.3, 1.4, 6.6))).mul(0.7).add(noise3(p.mul(1 / 5).add(vec3(2.2, 7.1, 0.5))).mul(0.3)));
    const burnN = smoothstep(0.6, 0.72, noise3(p.mul(1 / 41).add(vec3(1.3, 5.7, 9.9))).mul(0.8).add(noise3(p.mul(1 / 7).add(vec3(6.4, 3.3, 2.8))).mul(0.2))).toVar('burnN');
    // Waterholes: in a lake's area, low ground (a metre or two above its water) is cracked trampled mud.
    const holeM = inland.area.mul(float(1).sub(inland.river)).mul(smoothstep(2.2, 0.6, h)).toVar('holeM');
    const earth = w[MAT.earth];
    const rocky = w[MAT.rock].add(w[MAT.cliff]).add(w[MAT.scree]);
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    const notHole = float(1).sub(holeM);
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(sOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(savanna.mul(0.85)));
    while (w.length < sBase) w.push(float(0));
    w.push(
      flat.mul(float(1).sub(bareN)).mul(float(1).sub(burnN)).mul(notHole).mul(sIn),
      earth.add(flat.mul(bareN).mul(float(1).sub(burnN))).mul(notHole).mul(sIn),
      flat.add(earth).add(shore).mul(holeM).add(shore.mul(0.85)).mul(sIn).mul(1.2),
      rocky.mul(sIn),
      flat.mul(burnN).mul(notHole).mul(sIn),
    );
  }
  if (tundraOn) {
    // Step 86: the tundra's ground in place of the green land's. Meadow and forest floor are moss and lichen moor below
    // the snow line (TUNDRA_SNOW_M, the rules' snow) and snow above it; bare earth (slopes, village floors) and the
    // shore wind-scoured ice crust; the shallow edges of the frozen lakes lake ice; rock, cliffs, scree and the frost
    // ridges frost rock. Volcanic ground and river beds keep their own.
    const tIn = tundra.mul(float(1).sub(volcAll));
    const tOut = float(1).sub(tundra);
    const flat = w[MAT.grass].add(w[MAT.forest]);
    const earth = w[MAT.earth];
    const rocky = w[MAT.rock].add(w[MAT.cliff]).add(w[MAT.scree]);
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    // A ragged snow line (drifts reach down the hollows, bare moor pokes up on knolls): +-2 m of noise.
    const jit = noise3(p.mul(1 / 17).add(vec3(2.4, 8.8, 5.1))).sub(0.5).mul(3.2).add(noise3(p.mul(1 / 4.5)).sub(0.5).mul(0.9));
    const snowM = smoothstep(TUNDRA_SNOW_M - 0.4, TUNDRA_SNOW_M + 0.4, h.add(jit)).toVar('tSnowM');
    // A lake's shallow edge (under and just above its ice) reads as ice.
    const iceM = inland.area.mul(smoothstep(0.35, -0.05, h)).toVar('tIceM');
    const notIce = float(1).sub(iceM);
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(tOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(tundra.mul(0.8)));
    while (w.length < tBase) w.push(float(0));
    w.push(
      flat.add(earth.mul(0.5)).mul(snowM).mul(notIce).mul(tIn).mul(1.1),
      earth.mul(float(1).sub(snowM.mul(0.5))).add(shore.mul(0.8)).mul(notIce).mul(tIn),
      flat.add(earth).add(shore).add(rocky).mul(iceM).mul(tIn).mul(1.3),
      flat.mul(float(1).sub(snowM)).mul(notIce).mul(tIn),
      rocky.mul(notIce).mul(tIn),
    );
  }
  if (mireOn) {
    // Step 90: the swamp's ground in place of the green land's. Low, wet flats (the fen's shallows and the ground a metre
    // or so above them) are black peat with slick mud in drifts, and the pools' floors are duckweed seen through the dark
    // water; higher meadow is bog moss with peat between; the woods' floor root mud; bare earth (slopes, tracks, village
    // floors) and the shore mud. Rock, cliffs, volcanic ground and river beds keep their own.
    const mIn = fen.mul(float(1).sub(volcAll));
    const mOut = float(1).sub(fen);
    const flat = w[MAT.grass];
    const forest = w[MAT.forest];
    const earth = w[MAT.earth];
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    // (Loose scree on the fen's gentle banks read as pale gravel: in a swamp it is mud.)
    const scree = w[MAT.scree];
    const lowM = smoothstep(1.4, 0.3, h).toVar('fenLow');
    const poolM = smoothstep(0.05, -0.25, h).toVar('fenPool');
    const mudN = smoothstep(0.45, 0.68, noise3(p.mul(1 / 13).add(vec3(3.6, 9.1, 2.4))).mul(0.7).add(noise3(p.mul(1 / 3.5).add(vec3(0.8, 5.5, 7.3))).mul(0.3)));
    const peatN = smoothstep(0.52, 0.74, noise3(p.mul(1 / 17).add(vec3(9.4, 4.1, 0.6))).mul(0.75).add(noise3(p.mul(1 / 4.5)).mul(0.25)));
    const dryM = float(1).sub(lowM);
    for (const m of [MAT.grass, MAT.earth, MAT.forest, MAT.scree]) w[m] = w[m].mul(mOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(fen.mul(0.9)));
    while (w.length < mBase) w.push(float(0));
    const wet = flat.add(forest).add(earth).add(shore).mul(lowM).mul(float(1).sub(poolM));
    w.push(
      wet.mul(float(1).sub(mudN)).add(flat.mul(dryM).mul(peatN)).mul(mIn),
      wet.mul(mudN).add(earth.mul(dryM)).add(shore.mul(dryM).mul(0.9)).add(scree).mul(mIn),
      flat.add(forest).add(earth).add(shore).mul(poolM).mul(mIn).mul(1.3),
      flat.mul(dryM).mul(float(1).sub(peatN)).mul(mIn),
      forest.mul(dryM).mul(mIn),
    );
  }

  if (ashOn) {
    // Step 92: the Ashlands' ground in place of the green land's. Open ground is grey ash with old black basalt flows
    // breaking through in broad tongues, and in their middles patches of cracked lava crust still glowing; the woods'
    // floor ash; bare earth (slopes, tracks, village floors), the shore, scree and the rocky slopes of the cinder cones loose
    // cinders (a black-and-rust beach); cliffs black basalt; yellow sulphur crusts round the warm pools. Volcanic ground and river beds keep
    // their own.
    const aIn = ashW.mul(float(1).sub(volcAll));
    const aOut = float(1).sub(ashW);
    const flat = w[MAT.grass].add(w[MAT.forest]);
    const earth = w[MAT.earth];
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    const flowN = noise3(p.mul(1 / 27).add(vec3(6.6, 2.9, 4.8))).mul(0.75).add(noise3(p.mul(1 / 7).add(vec3(3.1, 8.4, 0.2))).mul(0.25)).toVar('ashFlowN');
    const basaltM = smoothstep(0.5, 0.64, flowN).toVar('ashBasaltM');
    const crustM = smoothstep(0.66, 0.74, flowN).toVar('ashCrustM');
    // (Cliffs are black basalt; rocky slopes, scree and the cinder cones' flanks mostly loose red-black cinders.)
    const cliff = w[MAT.cliff].add(w[MAT.rock].mul(basaltM));
    const loose = w[MAT.rock].mul(float(1).sub(basaltM)).add(w[MAT.scree]);
    // Sulphur: a ring of crust round the warm pools (a hill lake's low shore) and a few scattered patches.
    const sulN = noise3(p.mul(1 / 3.2).add(vec3(9.2, 0.6, 5.5)));
    const sulM = max(inland.area.mul(float(1).sub(inland.river)).mul(smoothstep(0.7, 0.1, h)).mul(smoothstep(0.35, 0.55, sulN)), smoothstep(0.9, 0.95, noise3(p.mul(1 / 4).add(vec3(2.2, 7.6, 1.5)))).mul(smoothstep(0.4, 0.6, sulN)).mul(0.45)).toVar('ashSulM');
    const open = float(1).sub(sulM);
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(aOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(ashW.mul(0.9)));
    while (w.length < aBase) w.push(float(0));
    w.push(
      flat.mul(basaltM).mul(float(1).sub(crustM)).add(cliff).mul(open).mul(aIn),
      flat.mul(float(1).sub(basaltM)).mul(open).mul(aIn),
      earth.add(shore.mul(0.9)).add(loose).mul(open).mul(aIn),
      flat.mul(crustM).mul(open).mul(aIn).mul(1.2),
      flat.add(earth).add(shore).mul(sulM).mul(aIn),
    );
  }

  if (emberOn) {
    // Step 94: Emberleaf's ground in place of the green land's. The woods' floor is a deep carpet of fallen leaves, red
    // in some stretches and gold over dark earth in others; the open ground faded autumn grass, with leaves blown into
    // drifts across it; tracks, slopes and village floors trodden leaf mud; rock, cliffs and scree mossy grey stone.
    // Beaches keep their sand, with mud and leaves worked into it.
    const eIn = emberW.mul(float(1).sub(volcAll));
    const eOut = float(1).sub(emberW);
    const grass = w[MAT.grass], woods = w[MAT.forest];
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    const redN = noise3(p.mul(1 / 19).add(vec3(2.8, 5.1, 9.4))).mul(0.7).add(noise3(p.mul(1 / 5).add(vec3(7.7, 0.8, 3.3))).mul(0.3)).toVar('emberRedN');
    const fine = noise3(p.mul(1 / 0.9).add(vec3(5.2, 1.4, 8.8))).sub(0.5).toVar('emberFine');
    const redM = smoothstep(0.36, 0.62, redN.add(fine.mul(0.16))).toVar('emberRedM');
    // (Wide, ragged edges: the leaves thin out through the grass blade by blade.)
    const driftM = smoothstep(0.42, 0.74, noise3(p.mul(1 / 8).add(vec3(4.4, 9.6, 1.2))).mul(0.65).add(noise3(p.mul(1 / 2.2).add(vec3(1.9, 3.8, 6.5))).mul(0.35)).add(fine.mul(0.22)).add(woods.mul(0.3))).mul(0.95).toVar('emberDriftM');
    const leaves = woods.add(grass.mul(driftM));
    const stone = w[MAT.rock].add(w[MAT.cliff]).add(w[MAT.scree]);
    const earth = w[MAT.earth];
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(eOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(emberW.mul(0.5)));
    while (w.length < eBase) w.push(float(0));
    w.push(
      leaves.mul(redM).mul(eIn),
      leaves.mul(float(1).sub(redM)).mul(eIn),
      grass.mul(float(1).sub(driftM)).mul(eIn),
      earth.add(shore.mul(0.5)).mul(eIn),
      stone.mul(eIn),
    );
  }

  if (stoneOn) {
    // Step 96: Stonecrown's ground in place of the green land's. The terraces' tops are pale wind-combed mountain grass
    // with wide drifts of heather, and bald granite slabs breaking through; moderate slopes run with loose scree (the
    // rules' slow ground), gathered under the walls; steep ground and cliffs bare grey granite; tracks and village floors
    // trodden gravel; the shore shingle.
    const cIn = stoneW.mul(float(1).sub(volcAll));
    const cOut = float(1).sub(stoneW);
    const flat = w[MAT.grass].add(w[MAT.forest]);
    const earth = w[MAT.earth];
    const shore = w[MAT.sand].add(w[MAT.wetsand]);
    const wall = w[MAT.rock].add(w[MAT.cliff]);
    const fine = noise3(p.mul(1 / 0.9).add(vec3(1.2, 6.4, 3.8))).sub(0.5).toVar('stoneFine');
    const heathN = noise3(p.mul(1 / 24).add(vec3(5.8, 3.1, 0.4))).mul(0.65).add(noise3(p.mul(1 / 6).add(vec3(2.9, 8.8, 4.1))).mul(0.35)).toVar('stoneHeathN');
    const heathM = smoothstep(0.42, 0.6, heathN.add(fine.mul(0.16)).add(w[MAT.forest].mul(0.1))).toVar('stoneHeathM');
    const slabM = smoothstep(0.7, 0.86, noise3(p.mul(1 / 7).add(vec3(7.3, 0.9, 5.6))).mul(0.7).add(noise3(p.mul(1 / 2.1).add(vec3(0.6, 4.7, 9.9))).mul(0.3)).add(fine.mul(0.24))).toVar('stoneSlabM');
    // Loose stone by slope (a ragged edge), thinning into the grass below it.
    const slope = smoothstep(0.965, 0.925, c.add(fine.mul(0.03)).add(noise3(p.mul(1 / 5).add(vec3(3.4, 2.2, 7.7))).sub(0.5).mul(0.05))).toVar('stoneSlope');
    const soft = flat.mul(float(1).sub(slope));
    const green = soft.mul(float(1).sub(slabM));
    for (const m of [MAT.grass, MAT.earth, MAT.rock, MAT.forest, MAT.cliff, MAT.scree]) w[m] = w[m].mul(cOut);
    for (const m of [MAT.sand, MAT.wetsand]) w[m] = w[m].mul(float(1).sub(stoneW.mul(0.85)));
    while (w.length < cBase) w.push(float(0));
    // (Where the slope is steeper still the scree gives way to the wall: wBase's rock and cliff.)
    const scree = wBase[MAT.scree].mul(keep).add(flat.mul(slope)).add(earth.mul(slope));
    w.push(
      wall.add(soft.mul(slabM)).mul(cIn),
      scree.add(shore.mul(0.35)).mul(cIn),
      green.mul(heathM).mul(cIn),
      green.mul(float(1).sub(heathM)).mul(cIn),
      earth.mul(float(1).sub(slope)).add(shore.mul(0.5)).mul(cIn),
    );
  }

  // Step 98: Saltshore's ground in place of everything but lava and rivers. From the water up: firm damp sand (the rules'
  // quick ground), a broken line of shells and seaweed where the last tide stood, then pale rippled sand over the open
  // beach and the dunes; behind the dunes creeping plants knit the sand together. Rock shelves at the ends of the
  // beaches, and wherever it is steep. Under the sea it is all pale sand.
  let saltSand: N = float(0);
  if (salty) {
    const bIn = saltW.mul(float(1).sub(volcAll)).mul(float(1).sub(riverAll));
    const fine = noise3(p.mul(1 / 0.7).add(vec3(3.9, 0.8, 7.2))).sub(0.5).toVar('saltFine');
    const patch = noise3(p.mul(1 / 4.6).add(vec3(8.2, 3.7, 1.1))).toVar('saltPatch');
    const hj = h.add(shoreJitter.mul(0.55)).toVar('saltH');
    const steepR = smoothstep(0.87, 0.76, c.add(fine.mul(0.05)));
    const rockM = clamp(max(smoothstep(0.42, 0.62, salty.rock.add(patch.sub(0.5).mul(0.7)).add(fine.mul(0.2))).mul(smoothstep(-1.2, -0.3, h)), steepR), 0, 1).toVar('saltRockM');
    const wetM = smoothstep(-0.12, 0.0, h);
    const firm = float(1).sub(smoothstep(0.42, 0.62, hj)).mul(wetM);
    const tide = smoothstep(0.5, 0.62, hj).mul(float(1).sub(smoothstep(0.74, 0.95, hj))).mul(smoothstep(0.36, 0.56, patch.add(fine.mul(0.3))));
    const mat5 = clamp(salty.back.mul(1.5).add(patch.sub(0.5).mul(1.1)).add(fine.mul(0.25)).sub(0.12), 0, 1).mul(smoothstep(1.3, 1.9, h));
    const matM = smoothstep(0.3, 0.6, mat5).toVar('saltMatM');
    const sandM = float(1).sub(rockM);
    const bOut = float(1).sub(saltW);
    const keepL = [LAYER_LAVA, LAYER_CRUST, LAYER_BASALT, LAYER_BASALT + 1, LAYER_BASALT + 2];
    for (let q = 0; q < w.length; q++) if (!keepL.includes(q)) w[q] = w[q].mul(bOut);
    while (w.length < bBase) w.push(float(0));
    const dryS = float(1).sub(firm).mul(float(1).sub(tide));
    w.push(
      sandM.mul(dryS).mul(float(1).sub(matM)).mul(bIn),
      sandM.mul(firm).mul(bIn),
      sandM.mul(tide).mul(bIn),
      rockM.mul(bIn),
      sandM.mul(dryS).mul(matM).mul(bIn),
    );
    saltSand = sandM.mul(bIn).toVar('saltSand');
  }

  // Two strongest materials, one step per material in order. (As a chain of selects each step was written out again
  // inside the next one's branches, so the shader's size grew with the square of the number of materials: 3 MB of code
  // on a planet with all ten terrains.)
  const top: N = (Fn as N)(() => {
    const a = w[0].toVar(), b = float(-1).toVar();
    const ia = float(0).toVar(), ib = float(0).toVar();
    for (let i = 1; i < w.length; i++) {
      const wi = w[i].toVar();
      (If as N)(wi.greaterThan(a), () => {
        b.assign(a);
        ib.assign(ia);
        a.assign(wi);
        ia.assign(i);
      }).ElseIf(wi.greaterThan(b), () => {
        b.assign(wi);
        ib.assign(i);
      });
    }
    return vec4(a, ia, b, ib);
  })().toVar('topMats');
  const w1: N = top.x;
  const i1: N = int(top.y.add(0.5)).toVar();
  const w2: N = top.z;
  const i2: N = int(top.w.add(0.5)).toVar();

  // Biplanar axes from the geometric normal: major and median components.
  const an = abs(nGeom);
  const major = select(an.x.greaterThan(an.y).and(an.x.greaterThan(an.z)), int(0), select(an.y.greaterThan(an.z), int(1), int(2))).toVar();
  const minor = select(an.x.lessThan(an.y).and(an.x.lessThan(an.z)), int(0), select(an.y.lessThan(an.z), int(1), int(2)));
  const median = int(3).sub(major).sub(minor).toVar();
  let bw: N = vec2(comp(major, an), comp(median, an));
  bw = pow(clamp(bw.sub(0.5773).div(1 - 0.5773), 0.0001, 1), vec2(4));
  bw = bw.div(bw.x.add(bw.y)).toVar('bw');

  const dist = length(p.sub(cameraPosition)).toVar('gdist');
  const dpdx = dFdx(p);
  const dpdy = dFdy(p);
  // Low-frequency warp (in metres) breaks up the tile grid: a 2D noise in each projection plane's own coordinates.
  const warpOf = (axis: N): N => {
    const q = planeOf(axis, p).mul(1 / 19);
    return vec2(noise2(q), noise2(q.add(vec2(17.3, 41.9)))).sub(0.5).mul(2.6);
  };
  // Under shallow water the seabed wobbles a little (refraction through the moving surface).
  const wob = float(1).sub(smoothstep(-0.25, 0.02, h)).mul(smoothstep(-5, -2.5, h)).mul(float(1).sub(smoothstep(15, 60, dist)));
  const wobT = seaTime.mul(0.9);
  const wobble = vec2(noise3(p.mul(0.7).add(vec3(wobT, 0, wobT.mul(0.6)))), noise3(p.mul(0.7).add(vec3(5.3, wobT, 2.1)))).sub(0.5).mul(wob.mul(0.09));
  const warpMajor = lite ? vec2(0, 0) : warpOf(major).add(wobble).toVar('warpA');
  const warpMedian = lite ? vec2(0, 0) : warpOf(median).add(wobble).toVar('warpB');

  interface Sample {
    col: N;
    nrm: N; // world-space perturbation (added to the geometric normal)
    rough: N;
    height: N;
  }
  /** One material sampled on one projection plane. */
  /**
   * One material on one projection plane. Two samples of the tile, each turned by a random quarter turn and
   * shifted by a random offset chosen per noise band, are blended along a ~6 m noise field (height-aware, so the
   * seam follows the texture's own relief). No tile ever meets a copy of itself in the same orientation.
   */
  const samplePlane = (idx: N, axis: N, warp: N): Sample => {
    const ta = tabA(idx).toVar();
    const s = ta.x;
    // Cliff strata follow "up": the texture's v is the height above sea (so the horizontal layers of t3_cliff run
    // level around every wall) and u the plane axis nearest to level, turned by a fixed quarter so the normal map
    // agrees. (Step 5b, first try: turning v onto the per-pixel up smeared the texture, because the angle changes
    // across the planet and the plane coordinates are ~200 m from the centre.)
    // (Written as arithmetic on a 0/1 cliff flag, not as branches on the material: the branches made Chrome take
    // ~20 s to compile the ground shader on the first frame, against ~5 s without.)
    const cf = tabB(idx).w.mul(uCliffs);
    const upP = planeOf(axis, up);
    const alongY = abs(upP.y).greaterThanEqual(abs(upP.x));
    const sY = select(upP.y.greaterThanEqual(0), float(1), float(-1));
    const sX = select(upP.x.greaterThanEqual(0), float(1), float(-1));
    const cr = mix(ta.y, select(alongY, sY, float(0)), cf);
    const sr = mix(ta.z, select(alongY, float(0), sX), cf);
    const rot = (v: N): N => vec2(v.x.mul(cr).sub(v.y.mul(sr)), v.x.mul(sr).add(v.y.mul(cr)));
    const flip = (v: N): N => vec2(v.x, v.y.negate()); // texture rows run down; the maps assume v up
    // Step 12a: fresh lava creeps (its texture drifts slowly).
    const ab = planeOf(axis, p).add(warp).add(select(idx.equal(int(LAYER_LAVA)), vec2(seaTime.mul(0.055), seaTime.mul(0.021)), vec2(0)));
    const withH = (v: N, hv: N): N => vec2(v.x, mix(v.y, hv, cf));
    const base = withH(rot(ab), h).mul(s);
    const gbx = withH(rot(planeOf(axis, dpdx)), dot(dpdx, up)).mul(s);
    const gby = withH(rot(planeOf(axis, dpdy)), dot(dpdy, up)).mul(s);
    // Bands ~2.5 m wide with a soft ~2 m blend between the two placements (step 3: a 0.5 m, crack-following blend
    // read as dark dashed contour lines on the RTX).
    // Two layers of placements, the second offset by half a band. Each layer's weight is exactly zero where its own
    // placement number steps, so no step is ever visible (step 4b: the old scheme switched A for B exactly at the
    // band edge and relied on both sides sampling identically, which left dotted contour lines at mid zoom).
    const band = noise2(ab.mul(1 / 6)).mul(2.5).toVar();
    const cellA = floor(band);
    const cellB = floor(band.add(0.5));
    const fA = band.sub(cellA);
    const wA = float(1).sub(abs(fA.mul(2).sub(1))).toVar(); // 1 mid-band A, 0 where A steps (B is mid-band there)
    const one = (j: N) => {
      // Random quarter turns, but only half turns for the cliff (a quarter turn would stand its strata upright).
      const q = j.mod(4).sub(j.mod(2).mul(cf));
      // Quarter turn by q (and its inverse for the normal).
      const turn = (v: N): N =>
        select(q.lessThan(0.5), v, select(q.lessThan(1.5), vec2(v.y.negate(), v.x), select(q.lessThan(2.5), v.negate(), vec2(v.y, v.x.negate()))));
      const unturn = (v: N): N =>
        select(q.lessThan(0.5), v, select(q.lessThan(1.5), vec2(v.y, v.x.negate()), select(q.lessThan(2.5), v.negate(), vec2(v.y.negate(), v.x))));
      const off = vec2(cellHash(j, 7919), cellHash(j, 104729));
      const uv = flip(turn(base).add(off));
      const gx = flip(turn(gbx));
      const gy = flip(turn(gby));
      const col = texture(tex.colour, uv).grad(gx, gy).depth(idx).rgb;
      const nx = texture(tex.normal, uv).grad(gx, gy).depth(idx).rg.mul(2).sub(1);
      const sf = texture(tex.surface, uv).grad(gx, gy).depth(idx).rg;
      return { col, t: unturn(nx), rough: sf.x, height: sf.y };
    };
    if (lite) {
      // One placement, colour only (flat, average roughness, mid height).
      const off = vec2(cellHash(cellA.mul(2), 7919), cellHash(cellA.mul(2), 104729));
      const col = texture(tex.colour, flip(base.add(off))).grad(flip(gbx), flip(gby)).depth(idx).rgb;
      return { col, nrm: vec3(0), rough: tabB(idx).z, height: float(0.5) };
    }
    const A = one(cellA.mul(2));
    const B = one(cellB.mul(2).add(1));
    // k = share of B: 1 where A steps, 0 where B steps; in between a height-aware blend (the height bias is zero at
    // both steps, so they stay hidden).
    const both = wA.mul(float(1).sub(wA)).mul(4);
    const k = clamp(float(0.5).sub(wA).mul(1.4).add(B.height.sub(A.height).mul(0.45).mul(both)).add(0.5), 0, 1).toVar();
    // Tangent normal xy is -grad(height) in the rotated (u, v-up) frame; rotate back into the plane's (a, b).
    const t = mix(A.t, B.t, k).mul(ta.w);
    const pa = t.x.mul(cr).add(t.y.mul(sr));
    const pb = t.x.mul(sr).negate().add(t.y.mul(cr));
    return {
      col: mix(A.col, B.col, k),
      nrm: fromPlane(axis, pa, pb, float(0)),
      rough: mix(A.rough, B.rough, k),
      height: mix(A.height, B.height, k),
    };
  };
  const sampleMat = (idx: N): Sample => {
    // Untextured variant (speed check only: measures what the textures cost): each material's average.
    const tb2 = tabB(idx);
    if (!textured) return { col: tabC(idx).xyz, nrm: vec3(0), rough: tb2.z, height: float(0.5) };
    const a = samplePlane(idx, major, warpMajor);
    if (lite) {
      const fadeL = smoothstep(tb2.x, tb2.y, dist);
      return { col: mix(a.col, tabC(idx).xyz, fadeL), nrm: vec3(0), rough: tb2.z, height: float(0.5) };
    }
    const b = samplePlane(idx, median, warpMedian);
    // Distance fade to the material's average (and flat, and its average roughness).
    const fade = smoothstep(tb2.x, tb2.y, dist);
    const near = float(1).sub(fade);
    return {
      col: mix(a.col.mul(bw.x).add(b.col.mul(bw.y)), tabC(idx).xyz, fade),
      nrm: a.nrm.mul(bw.x).add(b.nrm.mul(bw.y)).mul(near),
      rough: mix(a.rough.mul(bw.x).add(b.rough.mul(bw.y)), tb2.z, fade),
      height: mix(a.height.mul(bw.x).add(b.height.mul(bw.y)), float(0.5), fade),
    };
  };
  const A = sampleMat(i1);
  const B = sampleMat(i2);

  // Height blend: the material whose texture stands higher wins near the boundary.
  const t = w2.div(w1.add(w2).max(1e-4));
  const ha = A.height.add(float(1).sub(t));
  const hb = B.height.add(t);
  const m = max(ha, hb).sub(0.22);
  const ba = max(ha.sub(m), 0);
  const bb = max(hb.sub(m), 0);
  const tb = bb.div(ba.add(bb).max(1e-4)).toVar('tb');

  let col: N = mix(A.col, B.col, tb);
  // Step 12a: the glow. Lava: its bright channels (low in the height map) shine; the crust: its cracks, fading from
  // orange to dark red to nothing as it cools.
  const shareOf = (layer: number): N => select(i1.equal(int(layer)), float(1).sub(tb), float(0)).add(select(i2.equal(int(layer)), tb, float(0)));
  const lavaShare = shareOf(LAYER_LAVA);
  const crustShare = shareOf(LAYER_CRUST);
  const hLow = float(1).sub(mix(A.height, B.height, tb));
  const glowCol = mix(LAVA_COOL, LAVA_HOT, smoothstep(0.15, 0.9, heat));
  const pulse = noise3(p.mul(0.35).add(vec3(seaTime.mul(0.15), 0, seaTime.mul(0.11)))).mul(0.5).add(0.75);
  // Times the texture's own colour, so the crust plates stay dark and only the channels burn (no white-out).
  const glow = col.mul(glowCol).mul(lavaShare.mul(smoothstep(0.3, 0.85, hLow).mul(2.6).add(0.25)).mul(pulse)
    .add(crustShare.mul(smoothstep(0.55, 0.9, hLow)).mul(heat.mul(4)))).toVar('lavaGlow');
  // Step 256: a Fire Mountain's lava (meltAt).
  const melt: N = Fn(() => {
    const o: N = vec4(0).toVar();
    If(heat.greaterThan(0.015), () => { o.assign(meltAt(p, nGeom, up, heat, seaTime, TRY)); });
    return o;
  })().toVar('melt');
  const melted: N = smoothstep(0.015, 0.1, heat).toVar('melted');
  col = mix(col, vec3(0.017, 0.015, 0.014).mul(melt.w.mul(1.5).add(0.45)), melted.mul(0.9));
  mat.emissiveNode = mix(glow, melt.xyz, melted);
  // Step 92: the Ashlands' lava crust burns in its cracks (where the texture is orange), slowly breathing.
  const ashGlow: N = ashOn
    ? col.mul(ASH_GLOW).mul(shareOf(aBase + A_LAVACRUST)).mul(smoothstep(0.06, 0.3, col.r.sub(col.b.mul(1.6)))).mul(noise3(p.mul(0.22).add(vec3(seaTime.mul(0.07), 0, seaTime.mul(0.05)))).mul(0.6).add(0.6)).toVar('ashGlow')
    : float(0);
  if (ashOn) mat.emissiveNode = (mat.emissiveNode as N).add(ashGlow);
  let pert: N = mix(A.nrm, B.nrm, tb);
  let rough: N = mix(A.rough, B.rough, tb);

  // Cliff walls (step 5b): height-based shading from t3_cliff's height map, so ledges catch the light and the
  // recesses under them go dark; and a few dark wet streaks running down the wall. Lighter grey-brown overall.
  const cliffShare = select(i1.equal(int(MAT.cliff)), float(1).sub(tb), float(0)).add(select(i2.equal(int(MAT.cliff)), tb, float(0)))
    .add(desertOn ? shareOf(LAYER_SANDSTONE).mul(0.6) : float(0)).add(jungleOn ? shareOf(jBase + J_ROCK).mul(0.6) : float(0)).add(savannaOn ? shareOf(sBase + S_ROCK).mul(0.5) : float(0)).add(tundraOn ? shareOf(tBase + T_ROCK).mul(0.6) : float(0)).add(stoneOn ? shareOf(cBase + C_GRANITE).mul(0.5) : float(0)).mul(uCliffs).toVar('cliffShare');
  const hMix = mix(A.height, B.height, tb);
  col = col.mul(mix(float(1), hMix.mul(0.45).add(0.95), cliffShare));
  const side = normalize(cross(up, nGeom).add(vec3(1e-5, 0, 0)));
  const streak = lite ? float(0) : smoothstep(0.58, 0.82, noise2(vec2(dot(p, side).mul(0.7), h.mul(0.05)))).mul(smoothstep(0.3, 0.7, noise2(vec2(dot(p, side).mul(0.11), h.mul(0.13).add(5.1)))));
  col = col.mul(mix(float(1), float(0.78), streak.mul(cliffShare)));
  // Scree reads paler than the T1 rock: bring it down to the cliff's tone.
  const screeShare = select(i1.equal(int(MAT.scree)), float(1).sub(tb), float(0)).add(select(i2.equal(int(MAT.scree)), tb, float(0)));
  col = col.mul(mix(float(1), float(0.72), screeShare));
  rough = mix(rough, rough.mul(0.75), streak.mul(cliffShare));

  // Step 96: the granite is weathered: darker grey in uneven blotches, nearly black where water runs down the walls, a
  // faint rust and lichen tint. The loose stone is a tone darker too (pale stone reads as snow in full sun).
  if (stoneOn) {
    const gShare = shareOf(cBase + C_GRANITE).toVar('graniteShare');
    const blot = noise3(p.mul(1 / 3.7).add(vec3(4.2, 1.9, 7.1))).mul(0.6).add(noise3(p.mul(1 / 1.1).add(vec3(8.8, 3.3, 0.7))).mul(0.4));
    const tone = smoothstep(0.3, 0.7, blot).mul(0.34).add(0.42);
    const tint = mix(vec3(0.96, 1.0, 0.9), vec3(1.06, 0.98, 0.9), smoothstep(0.4, 0.62, noise3(p.mul(1 / 5.3).add(vec3(1.1, 9.2, 3.6)))));
    col = col.mul(mix(vec3(1), tint.mul(tone).mul(mix(float(1), float(0.6), streak)), gShare));
    col = col.mul(mix(float(1), float(0.66), shareOf(cBase + C_SCREE)));
  }

  // Step 12a: basalt reads near black; the crust darkens as it cools.
  col = col.mul(mix(float(1), float(0.55), shareOf(LAYER_BASALT))).mul(mix(float(1), float(0.6), crustShare.mul(float(1).sub(heat))));
  // Large-scale tone and colour variation (40-200 m), at scales no tile can repeat.
  const macro = noise3(p.mul(1 / 47)).add(noise3(p.mul(1 / 13)).mul(0.45)).sub(0.72).mul(1.6);
  col = col.mul(float(1).add(macro.mul(0.11)));
  // Macro layer (step 3) for the mid zoom: 8-25 m patches of tone and hue, strongest where the texture detail
  // has faded, so the ground never reads as one flat colour from 100-400 m.
  const far = smoothstep(25, 160, dist);
  const m1 = noise3(p.mul(1 / 9).add(vec3(3.1, 7.7, 1.9))).sub(0.5);
  const m2 = noise3(p.mul(1 / 23).add(vec3(11.3, 2.2, 5.6))).sub(0.5);
  col = col.mul(float(1).add(m1.mul(0.16).add(m2.mul(0.2)).mul(far.mul(0.6).add(0.4))));
  col = col.mul(mix(vec3(1), vec3(1.06, 1.0, 0.9), m2.add(0.5).mul(far).mul(0.7)));
  // Damp sand: darker and smoother where the wet band left the sand texture.
  // Run-up: each wave wets the sand a little higher up the beach, which then dries back from the top. The
  // rhythm drifts along the beach so the whole coast does not breathe at once.
  const runPh = fract(seaTime.div(7.5).add(noise3(p.mul(1 / 21)).mul(2.2)));
  const runTop = float(0.1).add(float(0.38).mul(smoothstep(0, 0.18, runPh)).mul(float(1).sub(smoothstep(0.18, 1, runPh).mul(0.85))));
  const runWet = lite ? float(0) : float(1).sub(smoothstep(runTop.sub(0.06), runTop.add(0.04), h.add(shoreJitter.mul(0.3)))).mul(smoothstep(-0.1, 0.05, h))
    .mul(w[MAT.sand].add(w[MAT.wetsand])).mul(smoothstep(0.9, 0.97, c)).mul(float(1).sub(lake));
  // (Step 98: Saltshore's sand darkens under its own wash and glistens for a while after it.)
  const saltWet = salty && !lite ? saltSand.mul(float(1).sub(smoothstep(-0.02, 0.07, h.sub(washWet(p)).add(shoreJitter.mul(0.12))))).mul(smoothstep(-0.25, -0.02, h)).mul(float(1).sub(lake)).toVar('saltWet') : float(0);
  const damp0 = max(wetW.mul(float(1).sub(pebbles)).mul(w[MAT.sand]), runWet.mul(0.75));
  const damp = max(damp0, saltWet.mul(0.8)).toVar('damp');
  col = col.mul(mix(float(1), float(0.68), damp));
  rough = mix(rough, float(0.35), damp);
  const veg = w[0].add(w[5]); // grass + forest floor
  const dry = smoothstep(0.62, 1.0, grassVar).mul(veg).mul(0.5);
  const lush = float(1).sub(smoothstep(0.0, 0.35, grassVar)).mul(veg).mul(0.4);
  col = col.mul(mix(vec3(1), vec3(1.14, 1.02, 0.78), dry)).mul(mix(vec3(1), vec3(0.88, 1.02, 0.9), lush));

  // Snow above the snow line: keeps its colour, with a gentle bump from the ground beneath.
  const snowW = snowWeight(tslOps, h.add(grassVar.sub(0.5).mul(1.5)), c).mul(float(1).sub(desert)).mul(float(1).sub(jungle)).mul(float(1).sub(savanna)).mul(float(1).sub(tundra)).mul(float(1).sub(fen)).toVar('snow');
  col = mix(col, SNOW, snowW);
  pert = pert.mul(float(1).sub(snowW.mul(0.65)));
  rough = mix(rough, float(0.62), snowW);

  // Step 14e: Sinking Mire (blue of the volcanic map): black-brown wet mud with a glossy sheen and darker pools.
  const mireW = smoothstep(0.05, 0.6, volc.b).toVar('mire');
  const pools = smoothstep(0.45, 0.7, noise3(p.mul(1 / 1.3).add(vec3(3.1, 0.7, 5.3))));
  col = mix(col, mix(vec3(0.075, 0.06, 0.04), vec3(0.035, 0.032, 0.022), pools), mireW);
  rough = mix(rough, mix(float(0.3), float(0.12), pools), mireW);
  pert = pert.mul(float(1).sub(mireW.mul(0.75)));

  // Seabed: pale sand on the flats, muddy on slopes, darker in deep water.
  const bedFlat = smoothstep(0.86, 0.95, c);
  // (Not in rivers: their beds keep their own river pebbles.)
  // (Step 90: not in the fen either: its pools keep their duckweed and peat.)
  const bed = float(1).sub(smoothstep(-1.4, -0.4, h)).mul(float(1).sub(inland.river)).mul(float(1).sub(fen));
  // (Step 92: the Ashlands' seabed is black volcanic sand and grit.)
  const bedSand = ashOn ? mix(SEABED_SAND, vec3(0.045, 0.043, 0.04), ashW) : SEABED_SAND;
  col = mix(col, mix(ashOn ? mix(SEA_FLOOR, vec3(0.03, 0.03, 0.03), ashW) : SEA_FLOOR, bedSand, bedFlat), bed);
  // (Step 98: the beach's sand, warmed towards gold.)
  if (salty) col = mix(col, col.mul(vec3(1.16, 1.02, 0.8)), saltSand);
  // (Step 98: Saltshore's is clean pale sand all the way down.)
  if (salty) col = mix(col, SALT_BED, saltW.mul(float(1).sub(inland.river)).mul(smoothstep(-0.12, -0.5, h)).mul(0.85));
  // Under water: light crosses the water down to the ground and back up to the eye (bent towards straight
  // down at the surface), losing red first; the water's own colour fills in what was absorbed (seaLook.ts).
  const wd = max(h.negate(), 0);
  const view = normalize(cameraPosition.sub(p));
  const cv = clamp(dot(view, up), 0, 1);
  const cRefr = sqrt(float(1).sub(float(1).sub(cv.mul(cv)).div(1.77)));
  // (River water is clear and runs over a shallow-looking pebble bed: half the absorbing path.)
  const path = wd.mul(float(1).add(float(1).div(cRefr))).mul(float(1).sub(inland.river.mul(0.5)));
  let trans: N = vec3(
    exp2(path.mul(-ABSORB[0] / Math.LN2)),
    exp2(path.mul(-ABSORB[1] / Math.LN2)),
    exp2(path.mul(-ABSORB[2] / Math.LN2)),
  );
  // Step 94: Emberleaf's streams and pools are stained by leaves: they swallow blue first and red last, so depth turns
  // them amber instead of teal.
  const emberFresh = emberOn ? emberW.mul(inland.area) : float(0);
  if (emberOn) trans = mix(trans, trans.zyx, emberFresh);
  const toneT = smoothstep(WATER_TONE_DEPTH[0], WATER_TONE_DEPTH[1], wd);
  // (Step 79: desert seas are turquoise in the shallows.)
  // (Step 82: jungle shallows and swamps are tea-brown.)
  const seaShallow0 = desertOn ? mix(vec3(...WATER_SHALLOW), DESERT_SHALLOW, desert) : vec3(...WATER_SHALLOW);
  const seaShallow1 = jungleOn ? mix(seaShallow0, JUNGLE_SHALLOW, jungle) : seaShallow0;
  // (Step 84: savanna shallows a muddy olive.)
  const seaShallow2 = savannaOn ? mix(seaShallow1, SAVANNA_SHALLOW, savanna.mul(0.6)) : seaShallow1;
  // (Step 86: tundra shallows a cold dark green-blue.)
  const seaShallow3 = tundraOn ? mix(seaShallow2, TUNDRA_SHALLOW, tundra.mul(0.6)) : seaShallow2;
  // (Step 90: the fen's water black peat.)
  const seaShallow4 = mireOn ? mix(seaShallow3, MIRE_SHALLOW, fen) : seaShallow3;
  // (Step 92: the Ashlands' sea dark slate.)
  const seaShallow5 = ashOn ? mix(seaShallow4, ASH_SHALLOW, ashW) : seaShallow4;
  // (Step 94: Emberleaf's shallows a little amber.)
  const seaShallow6 = emberOn ? mix(seaShallow5, EMBER_SHALLOW, emberW.mul(0.6)) : seaShallow5;
  // (Step 96: Stonecrown's cold steel blue.)
  const seaShallow7 = stoneOn ? mix(seaShallow6, STONE_SHALLOW, stoneW.mul(0.8)) : seaShallow6;
  // (Step 98: Saltshore's bright turquoise.)
  const seaShallow = salty ? mix(seaShallow7, SALT_SHALLOW, saltW) : seaShallow7;
  const tone0 = mix(mix(seaShallow, vec3(...WATER_DEEP), toneT), mix(vec3(...LAKE_SHALLOW), vec3(...LAKE_DEEP), toneT), lake);
  const tone = emberOn ? mix(tone0, mix(vec3(0.13, 0.066, 0.016), vec3(0.05, 0.022, 0.005), toneT), emberFresh) : tone0;
  col = col.mul(trans).add(tone.mul(vec3(1).sub(trans)));
  // Fresh-water lakes: peaty, a little greener and darker than the sea over the same bed.
  col = col.mul(mix(vec3(1), vec3(0.74, 0.88, 0.7), lake.mul(float(1).sub(smoothstep(-0.3, 0.0, h)))));
  // Step 65: hill lakes are peaty tarns: browner, greener and darker than the sea, a dark bed fading in from the shore.
  // (Rivers are clear running water: their pebbles show through, only lightly tinted.)
  const tarn = inland.area.mul(float(1).sub(smoothstep(-0.25, 0.0, h))).mul(float(1).sub(inland.river.mul(0.6)));
  // (Step 79: in the desert, clear jade oasis water instead.)
  const tarnTint = mix(vec3(0.62, 0.66, 0.46), vec3(0.4, 0.46, 0.34), smoothstep(-0.6, -2.5, h));
  const tarnTint2 = desertOn ? mix(tarnTint, OASIS_TINT, desert) : tarnTint;
  const tarnTint3 = jungleOn ? mix(tarnTint2, JUNGLE_TARN, jungle) : tarnTint2;
  const tarnTint4 = savannaOn ? mix(tarnTint3, SAVANNA_TARN, savanna) : tarnTint3;
  const tarnTint5 = mireOn ? mix(tarnTint4, MIRE_TARN, fen) : tarnTint4;
  // (Step 94: Emberleaf's streams and pools clear amber.)
  col = col.mul(mix(vec3(1), emberOn ? mix(tarnTint5, EMBER_TARN, emberW) : tarnTint5, tarn));
  // (Step 92: the Ashlands' warm pools are milky blue-green: the bed fades into a pale mineral cloud.)
  if (ashOn) col = mix(col, ASH_POOL, tarn.mul(ashW).mul(smoothstep(-0.05, -0.6, h).mul(0.75).add(0.15)));
  // (Step 96: Stonecrown's lakes are milky glacier blue: the bed is lost within half a metre. Its streams stay clear.)
  if (stoneOn) col = mix(col, STONE_TARN, tarn.mul(stoneW).mul(float(1).sub(inland.river.mul(0.75))).mul(smoothstep(-0.03, -0.5, h).mul(0.8).add(0.12)));
  // Wet ground under water has no shine of its own (the water surface does the reflecting).
  rough = mix(rough, float(1), float(1).sub(smoothstep(-0.15, 0.0, h)));

  // Mild grade toward the style bible's earthy palette: a touch of desaturation.
  const lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, 0.9);

  // Step 90: the fen's low mist over the swamp's low ground: the ground's own colour gives way to the mist's (lit as
  // it is, so it glows softly in shade too).
  if (mireOn) {
    const fm = fenMist(p, h, dist).mul(fen).toVar('fenMist');
    col = col.mul(float(1).sub(fm));
    mat.emissiveNode = (mat.emissiveNode as N).add(fenMistU.colour.mul(fm));
  }
  // Step 101: rain (Greenwood's weather): the ground turns dark and shiny, water stands in small puddles where it is
  // level, and both dry behind the front. (Worked out, not looked up: this shader has no texture to spare.)
  let nWet: N = nGeom.add(pert);
  if (!lite) {
    // Step 109: by the terrain: rain, settling snow or blowing sand.
    const share = shareNode(kindAt, h);
    const left = trail(p).toVar('weatherLeft'), falls = fallAt(p).toVar('weatherFalls');
    const shore = smoothstep(0.0, 0.3, h);
    const wet = left.x.mul(share.rain).mul(shore).toVar('wet');
    const level = smoothstep(0.985, 0.998, dot(nGeom, up));
    const pool = smoothstep(0.7, 0.76, noise3(p.mul(0.8)).mul(0.65).add(noise3(p.mul(2.3)).mul(0.35)).add(wet.mul(0.06))).mul(level).mul(smoothstep(0.45, 0.8, wet)).toVar('puddle');
    let seen: N = col.mul(mix(float(1), float(0.6), wet)).mul(mix(float(1), float(0.62), pool));
    // Snow settles as a thin dusting, patchy and thinner on slopes: the ground still shows through (deep snow is whole).
    const snowy = left.y.mul(ashOn ? share.snow.add(share.ash) : share.snow).mul(smoothstep(0.02, 0.15, h));
    const patch = noise3(p.mul(0.55)).mul(0.6).add(noise3(p.mul(2.1)).mul(0.4));
    const dust = smoothstep(0.38, 0.74, snowy.mul(0.4).add(patch.mul(0.62)).sub(0.1)).mul(smoothstep(0, 0.25, snowy)).mul(smoothstep(0.6, 0.88, c)).mul(0.6).toVar('dusting');
    // (Step 110: on the Ashlands it is ash.)
    seen = mix(seen, ashOn ? mix(vec3(...DUST), vec3(...ASH_DUST), share.ash.div(share.ash.add(share.snow).add(1e-3))) : vec3(...DUST), dust);
    // Goldgrass: slow waves of light through the grass.
    if (savannaOn) seen = seen.mul(float(1).add(grassWave(p, seaTime).sub(uMood.mul(0.37)).mul(0.17).mul(savanna).mul(w[sBase]).mul(shore)));
    // Sand streams over Sunscar under a front; a little snow drifts over Frostmoor's always, and more under one.
    const near = smoothstep(190, 90, dist);
    const running = (k: N, speed: number): N => Fn(() => { const v = float(0).toVar(); If(k.greaterThan(0.01), () => { v.assign(streams(p, seaTime, speed).mul(k)); }); return v; })();
    if (desertOn) seen = mix(seen, seen.mul(0.5).add(vec3(0.34, 0.215, 0.115)), running(roughSea(p).mul(share.sand).mul(shore).mul(near), 8).mul(0.42));
    if (tundraOn) seen = mix(seen, vec3(0.86, 0.88, 0.92), running(max(falls, uMood.mul(0.15)).mul(tundra).mul(shore).mul(near), 3.2).mul(0.6));
    mat.colorNode = seen;
    rough = mix(mix(mix(rough, float(0.42), wet.mul(0.8)), float(0.09), pool), float(0.7), dust);
    // (It mirrors the grey sky, most at a low angle.)
    const low = float(1).sub(clamp(dot(normalize(cameraPosition.sub(p)), up), 0, 1));
    mat.emissiveNode = uGreySky.mul(pool).mul(pow(low, float(3)).mul(0.5).add(0.04)).add(mat.emissiveNode ?? vec3(0));
    nWet = mix(nWet, nGeom.add(rainRings(p, seaTime).mul(falls).mul(smoothstep(45, 15, dist)).mul(0.25)), pool);
  } else mat.colorNode = col;
  mat.roughnessNode = rough.clamp(0.08, 1);
  // Level Ground: fresh earth on the swells' crests, light in the turf's seams, the pattern pressed in after.
  const sw = swellGround(p);
  mat.colorNode = mix(mat.colorNode as N, sw.earth, sw.soil).mul(float(1).sub(sw.dark)).mul(float(1).sub(sw.light.clamp(0, 1).mul(0.7)));
  mat.emissiveNode = ((mat.emissiveNode as N) ?? vec3(0)).add(sw.glow.mul(sw.light));
  // Rising Path: the light that runs ahead of it, then its fresh stone, the seams cooling in it and the signs along its edges.
  const pg = pathGround(p);
  mat.colorNode = mix(mat.colorNode as N, pg.colour, pg.stone).mul(pg.light.clamp(0, 1).mul(0.85).oneMinus());
  mat.emissiveNode = (mat.emissiveNode as N).add(pg.glow.mul(pg.light));
  mat.roughnessNode = mix(mat.roughnessNode as N, mix(float(0.86), float(0.3), pg.wet), pg.stone);
  // Sea's Hunger: the wet shape under the turf, the cracks that well up, the torn earth going down.
  const bg = biteGround(p);
  mat.colorNode = mix(mat.colorNode as N, bg.earth, bg.soil).mul(bg.wet.mul(0.5).oneMinus()).mul(bg.light.clamp(0, 1).mul(0.6).oneMinus());
  mat.emissiveNode = (mat.emissiveNode as N).add(bg.glow.mul(bg.light));
  mat.roughnessNode = mix(mat.roughnessNode as N, float(0.32), bg.wet.mul(0.85));
  // Earthshake: broken earth between the plates, cracks past them, the heat down in the rifts.
  const qg = quakeGround(p);
  mat.colorNode = mix(mat.colorNode as N, qg.earth, qg.soil).mul(qg.light.clamp(0, 1).mul(0.7).oneMinus());
  mat.emissiveNode = (mat.emissiveNode as N).add(qg.glow.mul(qg.light));
  mat.roughnessNode = mix(mat.roughnessNode as N, float(0.95), qg.soil);
  const nFinal = normalize(mix(nWet, up, pg.stone.mul(0.35)).add(sw.lean).add(pg.lean).add(bg.lean).add(qg.lean));
  mat.normalNode = transformNormalToView(nFinal).normalize();
  return mat;
}
